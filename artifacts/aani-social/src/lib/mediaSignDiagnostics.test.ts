/**
 * تشخيص توقيع ImageKit الآمن (Debug وحده) — اختبارات تثبت:
 *  1. التصنيف: بلا جلسة، 401، 403، 404/PGRST202 (دالة ناقصة)، 503 (إعداد
 *     ImageKit ناقص)، مهلة/فشل شبكة، وردّ 200 بقياس صورة فاشل.
 *  2. الحقول الآمنة وحدها: لا رمز جلسة ولا مفتاح ولا رابط كامل ولا query
 *     params ولا مسار ملف — مضيف خدمة الـAPI وحده.
 *  3. مسار `signImageKitUrl` الفعلي (بجلسة وfetch مزيفتين): رابط منتهٍ، نجاح
 *     توقيع، 401/403، 404/PGRST202، 503 بلا إعداد ImageKit، بلا جلسة،
 *     مهلة/شبكة، وفشل عنصر `<img>` بعد نجاح الموقّع (200).
 *  4. الفشل في غير الصارم يعيد الرابط المخزَّن (وقد يكون منتهياً) والتشخيص
 *     يبيّن ذلك ولا يوسّع السلوك الإنتاجي.
 *  5. `resolveApiUrl` على Android (مطلق) مقابل الويب (نسبي) في مسار التوقيع.
 *  6. `mediaProbe` ليس دليل تحميل: فشل عنصر `<img>` الفعلي يُبلَّغ في
 *     `SignedMedia`/`Avatar` مع بقاء الفحص المستقل.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { build, createServer } from 'vite';

import { DEFAULT_API_BASE_URL, resolveApiUrl } from '@/lib/apiBase';
import {
  isStableMediaSignFailure,
  normalizeMediaSignServerCode,
  readSafeServerErrorCode as readSafeOperationalCode,
} from '@/lib/mediaSignOperational';
import {
  clearMediaSignFacts,
  classifyMediaSignerOutcome,
  createMediaSignDiagnostic,
  formatMediaSignDiagnostic,
  lastMediaSignFacts,
  logMediaSignDiagnostic,
  logMediaSignWarning,
  mediaSignFactsKey,
  readSafeServerErrorCode,
  apiHostForDiagnostic,
  rememberMediaSignFacts,
  reportSignedImageLoadError,
} from '@/lib/mediaSignDiagnostics';
import * as releaseDiagnostics from '@/lib/mediaSignDiagnosticsRelease';
import {
  forgetMediaFailure,
  imageKitSignatureState,
  resolveMediaUrl,
} from '@/lib/mediaAccess';
import { supabase } from '@/lib/supabase';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const readSource = (relative: string): string => readFileSync(`${APP_ROOT}${relative}`, 'utf8');

const NOW = 1_700_000_000_000;
const IMAGE = 'https://ik.imagekit.io/anisocial/aani/u1/photo.png';
const SIG = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0';
const EXPIRED_RAW = `${IMAGE}?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`;
const SIGNED_URL = `${IMAGE}?ik-t=4102444800&ik-s=${SIG}`;

const flag = globalThis as { __MEDIA_SIGN_DIAGNOSTICS__?: boolean };

function withDiagnostics<T>(run: () => T): T {
  const previous = flag.__MEDIA_SIGN_DIAGNOSTICS__;
  flag.__MEDIA_SIGN_DIAGNOSTICS__ = true;
  try {
    return run();
  } finally {
    flag.__MEDIA_SIGN_DIAGNOSTICS__ = previous;
  }
}

async function withDiagnosticsAsync<T>(run: () => Promise<T>): Promise<T> {
  const previous = flag.__MEDIA_SIGN_DIAGNOSTICS__;
  flag.__MEDIA_SIGN_DIAGNOSTICS__ = true;
  try {
    return await run();
  } finally {
    flag.__MEDIA_SIGN_DIAGNOSTICS__ = previous;
    clearMediaSignFacts();
  }
}

/** يركّب جلسة وfetch مزيفتين ويعيد كل شيء كما كان بعد الاختبار. */
function stubSignPath(handlers: {
  getSession?: () => unknown;
  refreshSession?: () => unknown;
  fetch?: (url: string) => Promise<unknown>;
}) {
  const calls: string[] = [];
  const warnings: string[] = [];
  const auth = supabase.auth as unknown as Record<string, unknown>;
  const originalGetSession = auth.getSession;
  const originalRefreshSession = auth.refreshSession;
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  if (handlers.getSession) auth.getSession = handlers.getSession;
  if (handlers.refreshSession) auth.refreshSession = handlers.refreshSession;
  if (handlers.fetch) {
    globalThis.fetch = (async (input: unknown) => {
      calls.push(String(input));
      return handlers.fetch!(String(input));
    }) as unknown as typeof fetch;
  }
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(arg => String(arg)).join(' '));
  };
  return {
    calls,
    warnings,
    diagnostics: () => warnings.filter(line => line.includes('[media][imagekit-sign]')),
    restore: () => {
      globalThis.fetch = originalFetch;
      auth.getSession = originalGetSession;
      auth.refreshSession = originalRefreshSession;
      console.warn = originalWarn;
    },
  };
}

test('تصنيف أسباب فشل التوقيع آمن ومتميّز', () => {
  assert.equal(classifyMediaSignerOutcome({ status: 401 }), 'unauthorized');
  assert.equal(classifyMediaSignerOutcome({ status: 403 }), 'forbidden');
  // 404 مع PGRST202: دالة البوابة غير مثبَّتة في المخطط.
  assert.equal(
    classifyMediaSignerOutcome({ status: 404, serverErrorCode: 'PGRST202' }),
    'missing_rpc',
  );
  // 404 عادي بلا PGRST202: مسار الموقّع نفسه غير موجود — ليس غياب RPC.
  assert.equal(classifyMediaSignerOutcome({ status: 404 }), 'signer_route_not_found');
  assert.equal(
    classifyMediaSignerOutcome({ status: 404, serverErrorCode: 'not_found' }),
    'signer_route_not_found',
  );
  // كود API الآمن لغياب البوابة يصنَّف غياب RPC لا رفض صلاحية عادي.
  assert.equal(
    classifyMediaSignerOutcome({ status: 503, serverErrorCode: 'media_access_gate_missing' }),
    'missing_rpc',
  );
  assert.equal(
    classifyMediaSignerOutcome({ status: 503, serverErrorCode: 'media_access_gate_unavailable' }),
    'service_unavailable',
  );
  // 503 مع إعداد ImageKit ناقص، و503 بلا كود معروف: خدمة غير متاحة.
  assert.equal(
    classifyMediaSignerOutcome({ status: 503, serverErrorCode: 'imagekit_not_configured' }),
    'imagekit_not_configured',
  );
  assert.equal(
    classifyMediaSignerOutcome({ status: 503, serverErrorCode: 'supabase_not_configured' }),
    'supabase_not_configured',
  );
  assert.equal(classifyMediaSignerOutcome({ status: 503 }), 'service_unavailable');
  // مهلة/شبكة: حالة HTTP غائبة.
  assert.equal(
    classifyMediaSignerOutcome({ status: null, transport: 'timeout' }),
    'timeout_or_network',
  );
  assert.equal(
    classifyMediaSignerOutcome({ status: null, transport: 'network' }),
    'timeout_or_network',
  );
  // 200 بلا رابط: الموقّع ردّ نجاحاً بلا رابط.
  assert.equal(classifyMediaSignerOutcome({ status: 200 }), 'signer_invalid_response');
});

test('بصمة حقائق التوقيع المؤقتة: بلا رابط ولا توقيع ولا مسار', () => {
  const key = mediaSignFactsKey(EXPIRED_RAW);
  assert.equal(mediaSignFactsKey(EXPIRED_RAW), key);
  assert.notEqual(mediaSignFactsKey(`${EXPIRED_RAW}x`), key);
  assert.equal(key.startsWith('sf-'), true);
  assert.equal(key.includes('http'), false, 'الرابط في المفتاح');
  assert.equal(key.includes('/anisocial/'), false, 'المسار في المفتاح');
  assert.equal(key.includes('ik-t'), false);
  assert.equal(key.includes('ik-s'), false);
  assert.equal(key.includes(SIG), false, 'التوقيع في المفتاح');
  assert.equal(mediaSignFactsKey(null), '');
  assert.equal(mediaSignFactsKey('   '), '');
});

test('حقائق التوقيع تُربط بفشل الصورة بلا حفظ الرابط في الحقائق ولا تسجيله', () => {
  const facts = {
    sessionPresent: true,
    accessTokenPresent: true,
    apiHost: 'api.example.com',
    signerStatus: 200,
    serverErrorCode: null,
    linkState: 'expired' as const,
    fallbackReturned: false,
    signerSucceeded: true,
  };
  withDiagnostics(() => {
    try {
      rememberMediaSignFacts(EXPIRED_RAW, facts);
      assert.deepEqual(lastMediaSignFacts(EXPIRED_RAW), facts);
      assert.equal(lastMediaSignFacts(`${EXPIRED_RAW}x`), null);
      const stored = JSON.stringify(lastMediaSignFacts(EXPIRED_RAW));
      assert.equal(stored.includes('http'), false);
      assert.equal(stored.includes('ik-s'), false);
      assert.equal(stored.includes('ik-t'), false);
      assert.equal(stored.includes('secret'), false);
    } finally {
      clearMediaSignFacts();
    }
  });
});

test('Debug: تحذير المسار يُسجَّل بعلامة البناء فقط وبلا رابط أو رمز', () => {
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(arg => String(arg)).join(' '));
  };
  const previous = flag.__MEDIA_SIGN_DIAGNOSTICS__;
  try {
    flag.__MEDIA_SIGN_DIAGNOSTICS__ = false;
    logMediaSignWarning('[media] تعذر توقيع رابط ImageKit', {
      status: 503,
      serverErrorCode: 'imagekit_not_configured',
      transport: 'network',
      problem: 'not_https',
      // مفتاح غير مسموح لا يُسجَّل (النوع يمنعه أصلاً).
      ...({ path: '/private/token' } as Record<string, unknown>),
    });
    assert.deepEqual(warnings, [], 'سجل بلا علامة البناء');

    flag.__MEDIA_SIGN_DIAGNOSTICS__ = true;
    logMediaSignWarning('[media] تعذر توقيع رابط ImageKit', {
      status: 503,
      serverErrorCode: 'imagekit_not_configured',
      transport: 'network',
      problem: 'not_https',
    });
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].includes('status=503'), true);
    assert.equal(warnings[0].includes('serverErrorCode=imagekit_not_configured'), true);
    assert.equal(warnings[0].includes('transport=network'), true);
    assert.equal(warnings[0].includes('problem=not_https'), true);
    assert.equal(warnings[0].includes('/private/'), false);
  } finally {
    flag.__MEDIA_SIGN_DIAGNOSTICS__ = previous;
    console.warn = originalWarn;
  }
});

test('Release: وحدة التشخيص لا تسجّل أي سجل', () => {
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(arg => String(arg)).join(' '));
  };
  try {
    releaseDiagnostics.logMediaSignDiagnostic({
      stage: 'signer',
      outcome: 'unauthorized',
      sessionPresent: true,
      accessTokenPresent: true,
      apiHost: 'api.example.com',
      signerStatus: 401,
      serverErrorCode: 'auth_required',
      linkState: 'expired',
      fallbackReturned: true,
      signerSucceeded: false,
      transport: null,
      imageLoadFailed: false,
      at: 1,
    });
    releaseDiagnostics.logMediaSignWarning('[media] تعذر توقيع رابط ImageKit', {
      status: 503,
      serverErrorCode: 'imagekit_not_configured',
    });
    releaseDiagnostics.reportSignedImageLoadError(EXPIRED_RAW, 'expired');
    assert.equal(releaseDiagnostics.mediaSignFactsKey(EXPIRED_RAW), '');
    assert.equal(releaseDiagnostics.readMediaSignDiagnosticsFlag(), false);
    assert.deepEqual(warnings, [], 'Release أنتج سجلاً من وحدة التشخيص');
  } finally {
    console.warn = originalWarn;
  }
});

test('بلا إعداد Supabase: لا رجوع صامت — تشخيص supabase_not_configured في Debug وحده', () => {
  const source = readSource('lib/mediaAccess.ts');
  const start = source.indexOf('async function signImageKitUrl');
  const end = source.indexOf('/**\n * رابط قابل للعرض', start);
  assert.ok(start > -1 && end > start, 'لا قسم لتوقيع ImageKit');
  const section = source.slice(start, end);
  assert.equal(section.includes('if (!supabaseConfigured) {'), true);
  assert.equal(section.includes('if (!supabaseConfigured) return onFailure;'), false, 'رجوع صامت');
  assert.equal(section.includes("stage: 'config'"), true);
  assert.equal(section.includes("outcome: 'supabase_not_configured'"), true);
  assert.equal(section.includes('return failureUrl;'), true);
  assert.equal(section.includes('const failureUrl = forceVideoResign ? null : onFailure;'), true);

  withDiagnostics(() => {
    const diagnostic = createMediaSignDiagnostic({
      stage: 'config',
      outcome: 'supabase_not_configured',
      sessionPresent: false,
      accessTokenPresent: false,
      apiHost: '',
      signerStatus: null,
      serverErrorCode: null,
      linkState: 'expired',
      fallbackReturned: true,
      signerSucceeded: false,
    });
    assert.ok(diagnostic);
    const formatted = formatMediaSignDiagnostic(diagnostic!);
    assert.equal(formatted.includes('stage=config outcome=supabase_not_configured'), true);
    assert.equal(formatted.includes('session=no accessToken=no'), true);
    assert.equal(formatted.includes('link=expired'), true);
    assert.equal(formatted.includes('fallback=returned'), true);
  });

  const previous = flag.__MEDIA_SIGN_DIAGNOSTICS__;
  flag.__MEDIA_SIGN_DIAGNOSTICS__ = false;
  try {
    assert.equal(createMediaSignDiagnostic({
      stage: 'config',
      outcome: 'supabase_not_configured',
      sessionPresent: false,
      accessTokenPresent: false,
      apiHost: '',
      signerStatus: null,
      serverErrorCode: null,
      linkState: 'expired',
      fallbackReturned: true,
      signerSucceeded: false,
    }), undefined);
  } finally {
    flag.__MEDIA_SIGN_DIAGNOSTICS__ = previous;
  }
});

test('سجلات ImageKit في Debug فقط: لا console.warn مباشر في signImageKitUrl', () => {
  const source = readSource('lib/mediaAccess.ts');
  const start = source.indexOf('async function signImageKitUrl');
  const end = source.indexOf('/**\n * رابط قابل للعرض', start);
  assert.ok(start > -1 && end > start);
  const section = source.slice(start, end);
  assert.equal(section.includes('console.warn('), false, 'console.warn مباشر في مسار ImageKit');
  assert.equal(section.includes('logMediaSignWarning('), true);
  assert.equal(section.includes('logMediaSignDiagnostic('), true);
});

test('الوظائف التشغيلية مشتركة: توحيد الأكواد وتحديد الثابتة يعملان في Release أيضاً', () => {
  assert.equal(normalizeMediaSignServerCode('PGRST202'), 'PGRST202');
  assert.equal(normalizeMediaSignServerCode('pgrst202'), 'PGRST202');
  assert.equal(normalizeMediaSignServerCode('MEDIA_ACCESS_GATE_MISSING'), 'media_access_gate_missing');
  assert.equal(normalizeMediaSignServerCode('media_access_gate_missing'), 'media_access_gate_missing');
  assert.equal(normalizeMediaSignServerCode('MEDIA_ACCESS_GATE_UNAVAILABLE'), 'media_access_gate_unavailable');
  assert.equal(normalizeMediaSignServerCode('bad code/path'), null);
  assert.equal(normalizeMediaSignServerCode(null), null);
  assert.equal(
    readSafeOperationalCode({
      success: false,
      code: 'media_access_gate_missing',
      error: 'media_access_gate_missing',
    }),
    'media_access_gate_missing',
  );
  assert.equal(
    readSafeOperationalCode({
      error: 'ImageKit is not configured. Set IMAGEKIT_URL_ENDPOINT and IMAGEKIT_PRIVATE_KEY.',
    }),
    'imagekit_not_configured',
  );
  for (const code of [
    'imagekit_not_configured',
    'supabase_not_configured',
    'media_access_gate_missing',
  ]) {
    assert.equal(isStableMediaSignFailure(code), true, code);
  }
  for (const code of [
    null,
    undefined,
    '',
    'PGRST202',
    'auth_required',
    'media_not_accessible',
    'media_access_gate_unavailable',
    'signer_error',
  ]) {
    assert.equal(isStableMediaSignFailure(code), false, String(code));
  }

  // البديل Release يعيد الوظائف التشغيلية نفسها (لا null) بخلاف التشخيص.
  assert.equal(
    releaseDiagnostics.readSafeServerErrorCode({
      code: 'media_access_gate_missing',
      error: 'media_access_gate_missing',
    }),
    'media_access_gate_missing',
  );
  assert.equal(releaseDiagnostics.normalizeMediaSignServerCode('PGRST202'), 'PGRST202');
  assert.equal(releaseDiagnostics.normalizeMediaSignServerCode('MEDIA_ACCESS_GATE_MISSING'), 'media_access_gate_missing');
  assert.equal(releaseDiagnostics.isStableMediaSignFailure('imagekit_not_configured'), true);
  assert.equal(releaseDiagnostics.isStableMediaSignFailure('PGRST202'), false);

  const mediaAccessSource = readSource('lib/mediaAccess.ts');
  assert.equal(mediaAccessSource.includes("from '@/lib/mediaSignOperational'"), true);
  assert.equal(mediaAccessSource.includes('isStableMediaSignFailure(serverErrorCode)'), true);
  assert.equal(mediaAccessSource.includes('readSafeServerErrorCode(result.payload)'), true);
  assert.equal(mediaAccessSource.includes("from '@/lib/mediaSignDiagnostics'"), true);
});

/** يجمع كود حزم البناء (بلا كتابة على القرص). */
function collectBuildCode(result: unknown): string {
  const outputs = (Array.isArray(result) ? result : [result]) as Array<{
    output?: Array<{ type?: string; code?: string }>;
  }>;
  return outputs
    .flatMap(entry => entry.output ?? [])
    .filter(item => item.type === 'chunk' && typeof item.code === 'string')
    .map(item => item.code as string)
    .join('\n');
}

/** بناء التطبيق الفعلي بإعداد Vite الحقيقي (alias وdefine) مع كتابة معطلة. */
async function buildAppWithDiagnostics(enabled: boolean): Promise<string> {
  const previous = process.env.VITE_MEDIA_SIGN_DIAGNOSTICS;
  if (enabled) process.env.VITE_MEDIA_SIGN_DIAGNOSTICS = 'true';
  else delete process.env.VITE_MEDIA_SIGN_DIAGNOSTICS;
  try {
    const result = await build({
      configFile: fileURLToPath(new URL('../../vite.config.ts', import.meta.url)),
      mode: 'production',
      logLevel: 'silent',
      build: { write: false, emptyOutDir: false, minify: false, sourcemap: false },
    });
    return collectBuildCode(result);
  } finally {
    if (previous === undefined) delete process.env.VITE_MEDIA_SIGN_DIAGNOSTICS;
    else process.env.VITE_MEDIA_SIGN_DIAGNOSTICS = previous;
  }
}

test('بناء Vite الفعلي: Release alias يحفظ الوظائف التشغيلية ويزيل سجلات التشخيص', async () => {
  const releaseCode = await buildAppWithDiagnostics(false);
  const debugCode = await buildAppWithDiagnostics(true);

  for (const [name, code] of [
    ['Release', releaseCode],
    ['Debug', debugCode],
  ] as const) {
    assert.equal(code.includes('media_access_gate_missing'), true, `${name}: كود بوابة القراءة مفقود`);
    assert.equal(code.includes('imagekit_not_configured'), true, `${name}: كود إعداد ImageKit مفقود`);
    assert.equal(code.includes('supabase_not_configured'), true, `${name}: كود إعداد Supabase مفقود`);
    assert.equal(code.includes('isStableMediaSignFailure'), true, `${name}: دالة الأخطاء الثابتة مفقودة`);
  }

  assert.equal(debugCode.includes('[media][imagekit-sign]'), true, 'Debug بلا سجل تشخيص');
  assert.equal(debugCode.includes('imageLoadFailed='), true, 'Debug بلا تنسيق تشخيص');
  assert.equal(debugCode.includes('signer_route_not_found'), true, 'Debug بلا تصنيف تشخيص');
  assert.equal(releaseCode.includes('[media][imagekit-sign]'), false, 'Release يحمل سجل تشخيص');
  assert.equal(releaseCode.includes('imageLoadFailed='), false, 'Release يحمل نصوص تشخيص');
  assert.equal(releaseCode.includes('signer_route_not_found'), false, 'Release يحمل تصنيف تشخيص');
});

type LoadedDiagnostics = {
  readSafeServerErrorCode(payload: unknown): string | null;
  normalizeMediaSignServerCode(code: unknown): string | null;
  isStableMediaSignFailure(code: string | null | undefined): boolean;
  createMediaSignDiagnostic(input: unknown): unknown;
  logMediaSignDiagnostic(diagnostic: unknown): void;
  logMediaSignWarning(message: string, details?: unknown): void;
};

/** يحمّل وحدة التشخيص عبر Vite SSR بإعداد Vite الحقيقي وalias الفعلي. */
async function loadDiagnosticsThroughVite(enabled: boolean): Promise<LoadedDiagnostics> {
  const previous = process.env.VITE_MEDIA_SIGN_DIAGNOSTICS;
  if (enabled) process.env.VITE_MEDIA_SIGN_DIAGNOSTICS = 'true';
  else delete process.env.VITE_MEDIA_SIGN_DIAGNOSTICS;
  try {
    const server = await createServer({
      configFile: fileURLToPath(new URL('../../vite.config.ts', import.meta.url)),
      mode: 'production',
      logLevel: 'silent',
      appType: 'custom',
      server: { middlewareMode: true, hmr: false },
    });
    try {
      return await server.ssrLoadModule('/src/lib/mediaSignDiagnostics.ts') as LoadedDiagnostics;
    } finally {
      await server.close();
    }
  } finally {
    if (previous === undefined) delete process.env.VITE_MEDIA_SIGN_DIAGNOSTICS;
    else process.env.VITE_MEDIA_SIGN_DIAGNOSTICS = previous;
  }
}

test('Release عبر Vite alias: التشغيلية تعمل ولا يسجل التشخيص شيئاً', async () => {
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(arg => String(arg)).join(' '));
  };
  try {
    const diagnostics = await loadDiagnosticsThroughVite(false);
    assert.equal(diagnostics.readMediaSignDiagnosticsFlag?.(), false);
    assert.equal(
      diagnostics.readSafeServerErrorCode({
        success: false,
        code: 'media_access_gate_missing',
        error: 'media_access_gate_missing',
      }),
      'media_access_gate_missing',
    );
    assert.equal(
      diagnostics.readSafeServerErrorCode({ code: 'PGRST202' }),
      'PGRST202',
    );
    assert.equal(diagnostics.normalizeMediaSignServerCode('MEDIA_ACCESS_GATE_MISSING'), 'media_access_gate_missing');
    assert.equal(diagnostics.isStableMediaSignFailure('imagekit_not_configured'), true);
    assert.equal(diagnostics.isStableMediaSignFailure('supabase_not_configured'), true);
    assert.equal(diagnostics.isStableMediaSignFailure('media_access_gate_missing'), true);
    assert.equal(diagnostics.isStableMediaSignFailure('PGRST202'), false);
    assert.equal(diagnostics.isStableMediaSignFailure('media_access_gate_unavailable'), false);

    assert.equal(diagnostics.createMediaSignDiagnostic({}), undefined);
    diagnostics.logMediaSignDiagnostic({
      stage: 'signer',
      outcome: 'missing_rpc',
      sessionPresent: true,
      accessTokenPresent: true,
      apiHost: 'api.example.com',
      signerStatus: 503,
      serverErrorCode: 'media_access_gate_missing',
      linkState: 'expired',
      fallbackReturned: true,
      signerSucceeded: false,
      transport: null,
      imageLoadFailed: false,
      at: 1,
    });
    diagnostics.logMediaSignWarning('[media] تعذر توقيع رابط ImageKit', {
      status: 503,
      serverErrorCode: 'imagekit_not_configured',
    });
    assert.deepEqual(warnings, [], 'Release عبر Vite alias أنتج سجلاً تشخيصياً');
  } finally {
    console.warn = originalWarn;
  }
});

test('Debug عبر Vite alias: التشخيص مفعّل والتشغيلية تعمل', async () => {
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(arg => String(arg)).join(' '));
  };
  try {
    const diagnostics = await loadDiagnosticsThroughVite(true);
    assert.equal(
      diagnostics.readSafeServerErrorCode({
        success: false,
        code: 'media_access_gate_missing',
        error: 'media_access_gate_missing',
      }),
      'media_access_gate_missing',
    );
    assert.equal(diagnostics.isStableMediaSignFailure('media_access_gate_missing'), true);
    const created = diagnostics.createMediaSignDiagnostic({
      stage: 'config',
      outcome: 'supabase_not_configured',
      sessionPresent: false,
      accessTokenPresent: false,
      apiHost: '',
      signerStatus: null,
      serverErrorCode: null,
      linkState: 'expired',
      fallbackReturned: true,
      signerSucceeded: false,
    });
    assert.ok(created, 'Debug عبر Vite alias بلا تشخيص');
    diagnostics.logMediaSignDiagnostic(created);
    diagnostics.logMediaSignWarning('[media] تعذر توقيع رابط ImageKit', {
      status: 503,
      serverErrorCode: 'imagekit_not_configured',
    });
    assert.equal(warnings.some(line => line.includes('[media][imagekit-sign]')), true);
    assert.equal(warnings.some(line => line.includes('outcome=supabase_not_configured')), true);
  } finally {
    console.warn = originalWarn;
  }
});

test('كود الخطأ الخادمي الآمن ومضيف الـAPI وحده (بلا مسار أو استعلام)', () => {
  assert.equal(readSafeServerErrorCode({ code: 'PGRST202' }), 'PGRST202');
  // كود API الآمن لغياب البوابة (بحالة صغيرة أو كبيرة) → كوده الموحّد نفسه.
  assert.equal(
    readSafeServerErrorCode({
      success: false,
      code: 'media_access_gate_missing',
      error: 'media_access_gate_missing',
    }),
    'media_access_gate_missing',
  );
  assert.equal(
    readSafeServerErrorCode({ code: 'MEDIA_ACCESS_GATE_MISSING' }),
    'media_access_gate_missing',
  );
  assert.equal(
    readSafeServerErrorCode({
      success: false,
      code: 'media_access_gate_unavailable',
      error: 'media_access_gate_unavailable',
    }),
    'media_access_gate_unavailable',
  );
  assert.equal(
    readSafeServerErrorCode({
      error: 'ImageKit is not configured. Set IMAGEKIT_URL_ENDPOINT and IMAGEKIT_PRIVATE_KEY.',
    }),
    'imagekit_not_configured',
  );
  assert.equal(readSafeServerErrorCode({ error: 'Authentication is required.' }), 'auth_required');
  // رسالة خام فيها مسار/سر لا تُسجَّل ولا تُخترع منها كلمة مرور.
  assert.equal(readSafeServerErrorCode({ error: 'secret /u1/photo.png?token=abc' }), null);
  assert.equal(readSafeServerErrorCode('plain secret text'), null);

  assert.equal(
    apiHostForDiagnostic('https://aani-social-repair.onrender.com/api/media/imagekit-sign?path=x&token=secret'),
    'aani-social-repair.onrender.com',
  );
  // الويب يستعمل مساراً نسبياً: لا مضيف يُدَّعى.
  assert.equal(apiHostForDiagnostic('/api/media/imagekit-sign?path=x'), '');
  assert.equal(apiHostForDiagnostic(null), '');
});

test('العزل: بلا علامة البناء لا تشخيص ولا تسجيل، وبديل Release بلا نصوص', () => {
  const previous = flag.__MEDIA_SIGN_DIAGNOSTICS__;
  flag.__MEDIA_SIGN_DIAGNOSTICS__ = false;
  try {
    assert.equal(createMediaSignDiagnostic({
      stage: 'session',
      outcome: 'no_session',
      sessionPresent: false,
      accessTokenPresent: false,
      apiHost: 'api.example.com',
      signerStatus: null,
      serverErrorCode: null,
      linkState: 'expired',
      fallbackReturned: true,
      signerSucceeded: false,
    }), undefined);
    rememberMediaSignFacts(IMAGE, {
      sessionPresent: true,
      accessTokenPresent: true,
      apiHost: 'api.example.com',
      signerStatus: 200,
      serverErrorCode: null,
      linkState: 'missing',
      fallbackReturned: false,
      signerSucceeded: true,
    });
    assert.equal(lastMediaSignFacts(IMAGE), null);
  } finally {
    flag.__MEDIA_SIGN_DIAGNOSTICS__ = previous;
  }

  const source = readSource('../vite.config.ts');
  assert.equal(source.includes('VITE_MEDIA_SIGN_DIAGNOSTICS === \'true\''), true);
  assert.equal(source.includes('__MEDIA_SIGN_DIAGNOSTICS__: JSON.stringify(mediaSignDiagnostics)'), true);
  assert.equal(source.includes('mediaSignDiagnosticsRelease.ts'), true);
  // Debug APK وحده يضبط علامة البناء؛ Release وCI العام بلا العلامة.
  const debugWorkflow = readSource('../../../.github/workflows/android-debug-apk.yml');
  assert.equal(debugWorkflow.includes("VITE_MEDIA_SIGN_DIAGNOSTICS: 'true'"), true);
  const releaseWorkflow = readSource('../../../.github/workflows/android-release.yml');
  assert.equal(releaseWorkflow.includes('VITE_MEDIA_SIGN_DIAGNOSTICS'), false);
  const ciWorkflow = readSource('../../../.github/workflows/ci.yml');
  assert.equal(ciWorkflow.includes('VITE_MEDIA_SIGN_DIAGNOSTICS'), false);

  // البديل يعيد undefined ولا يسجّل ولا يحفظ حقائق.
  assert.equal(releaseDiagnostics.MEDIA_SIGN_DIAGNOSTICS_ENABLED, false);
  assert.equal(releaseDiagnostics.createMediaSignDiagnostic({
    stage: 'image',
    outcome: 'image_load_failed',
    sessionPresent: true,
    accessTokenPresent: true,
    apiHost: 'api.example.com',
    signerStatus: 200,
    serverErrorCode: null,
    linkState: 'expired',
    fallbackReturned: false,
    signerSucceeded: true,
    imageLoadFailed: true,
  }), undefined);
  releaseDiagnostics.logMediaSignDiagnostic(undefined);
});

test('سطر التشخيص آمن: حقائق مفصولة بلا رمز ولا رابط ولا استعلام', () => {
  withDiagnostics(() => {
    const diagnostic = createMediaSignDiagnostic({
      stage: 'signer',
      outcome: 'unauthorized',
      sessionPresent: true,
      accessTokenPresent: true,
      apiHost: 'api.example.com',
      signerStatus: 401,
      serverErrorCode: 'auth_required',
      linkState: 'expired',
      fallbackReturned: true,
      signerSucceeded: false,
    });
    assert.ok(diagnostic, 'التشخيص غائب مع علامة البناء');
    const formatted = formatMediaSignDiagnostic(diagnostic!);
    assert.equal(
      formatted,
      'stage=signer outcome=unauthorized session=yes accessToken=yes apiHost=api.example.com '
      + 'signerStatus=401 serverCode=auth_required link=expired fallback=returned '
      + 'signerOk=no transport=none imageLoadFailed=no',
    );
    assert.equal(formatted.includes('ik-s'), false);
    assert.equal(formatted.includes('/api/'), false);
    assert.equal(formatted.includes('token='), false);
  });
});

test('الرابط المنتهي: يُوقَّع من الخادم، والنجاح يُحفظ بلا تسجيل سجل صور', async () => {
  const raw = `${IMAGE}?ik-t=1700000001&ik-s=${SIG}`;
  assert.equal(imageKitSignatureState(raw), 'expired');
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 'secret-token-value' } }, error: null }),
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ url: SIGNED_URL, expire: 4_102_444_800 }),
    }),
  });
  try {
    await withDiagnosticsAsync(async () => {
      const resolved = await resolveMediaUrl(raw);
      assert.equal(resolved, SIGNED_URL, 'الرابط المنتهي لم يُجدَّد');
      assert.equal(stub.calls.length, 1);
      assert.equal(stub.calls[0].startsWith('/api/media/imagekit-sign?path='), true);
      // النجاح لا يسجّل سطر فشل (ولا سجل لكل صورة) لكن تُحفظ الحقائق الآمنة.
      assert.deepEqual(stub.diagnostics(), [], 'سجل نجاح في كل صورة');
      const facts = lastMediaSignFacts(raw);
      assert.ok(facts, 'حقائق النجاح لم تُحفظ');
      assert.equal(facts!.signerStatus, 200);
      assert.equal(facts!.signerSucceeded, true);
      assert.equal(facts!.sessionPresent, true);
      assert.equal(facts!.accessTokenPresent, true);
      assert.equal(facts!.apiHost, '');
      assert.equal(facts!.fallbackReturned, false);
      // لا رمز ولا رابط في الحقائق المحفوظة.
      assert.equal(JSON.stringify(facts).includes('secret-token-value'), false);
      assert.equal(JSON.stringify(facts).includes('ik-s'), false);
    });
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
    clearMediaSignFacts();
  }
});

test('بلا جلسة: يُفرَّق عن 401 ويبيّن الرابط المخزَّن المنتهي العائد', async () => {
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: null }, error: null }),
    fetch: async () => {
      throw new Error('لا طلب شبكة متوقع بلا جلسة');
    },
  });
  try {
    await withDiagnosticsAsync(async () => {
      const resolved = await resolveMediaUrl(EXPIRED_RAW);
      // غير صارم: الرابط المخزَّن (المنتهي) كما هو — السلوك الإنتاجي لم يتوسّع.
      assert.equal(resolved, EXPIRED_RAW);
      assert.equal(stub.calls.length, 0, 'طلب شبكة بلا جلسة');
      const line = stub.diagnostics()[0];
      assert.ok(line, 'لا تشخيص بلا جلسة');
      assert.equal(line.includes('stage=session outcome=no_session'), true);
      assert.equal(line.includes('session=no accessToken=no'), true);
      assert.equal(line.includes('link=expired'), true);
      assert.equal(line.includes('fallback=returned'), true);
      assert.equal(line.includes(IMAGE), false, 'رابط كامل في السجل');
      assert.equal(line.includes('ik-s'), false, 'توقيع في السجل');
    });
  } finally {
    stub.restore();
    forgetMediaFailure(EXPIRED_RAW);
    clearMediaSignFacts();
  }
});

test('الموقّع 401/403: يبيّن الحالة والكود الآمن ولا يسرّب الرمز أو الرابط', async () => {
  for (const [status, outcome] of [[401, 'unauthorized'], [403, 'forbidden']] as const) {
    const raw = `https://ik.imagekit.io/anisocial/aani/u${
      status === 401 ? '2' : '3'
    }/photo.png?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`;
    const stub = stubSignPath({
      getSession: async () => ({ data: { session: { access_token: 'secret-token-value' } }, error: null }),
      // 401/403 تُجرِّب إعادة جلسة واحدة (بلا شبكة): لا رمز جديد ⇒ يتوقف.
      refreshSession: async () => ({ data: { session: null, user: null }, error: null }),
      fetch: async () => ({
        ok: false,
        status,
        json: async () => ({ success: false, error: 'Authentication is required.' }),
      }),
    });
    try {
      await withDiagnosticsAsync(async () => {
        const resolved = await resolveMediaUrl(raw);
        assert.equal(resolved, raw, `الحالة ${status}: خارج الصارم يعود المخزَّن`);
        assert.equal(stub.calls.length, 1, `الحالة ${status}: إعادة طلب غير متوقعة`);
        const line = stub.diagnostics()[0];
        assert.ok(line, `الحالة ${status}: لا تشخيص`);
        assert.equal(line.includes('stage=signer'), true);
        assert.equal(line.includes(`outcome=${outcome}`), true);
        assert.equal(line.includes(`signerStatus=${status}`), true);
        assert.equal(line.includes('link=expired'), true);
        assert.equal(line.includes('fallback=returned'), true);
        assert.equal(line.includes('secret-token-value'), false, 'رمز الجلسة في السجل');
        assert.equal(line.includes('/api/media/imagekit-sign'), false, 'مسار الطلب في السجل');
        assert.equal(line.includes('ik-s='), false, 'query params في السجل');
        assert.equal(line.includes('/u1/'), false, 'مسار ملف في السجل');
      });
    } finally {
      stub.restore();
      forgetMediaFailure(raw);
      clearMediaSignFacts();
    }
  }
});

test('استجابة API بكود media_access_gate_missing: غياب بوابة لا 403 عام', async () => {
  const raw = `https://ik.imagekit.io/anisocial/aani/u13/photo.png?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async () => ({
      ok: false,
      status: 503,
      json: async () => ({
        success: false,
        code: 'media_access_gate_missing',
        error: 'media_access_gate_missing',
      }),
    }),
  });
  try {
    await withDiagnosticsAsync(async () => {
      const resolved = await resolveMediaUrl(raw);
      // غير صارم: الرابط المخزَّن كما هو — سلوك fallback لم يتغيّر.
      assert.equal(resolved, raw);
      // كود غياب البوابة خطأ ثابت: طلب واحد بلا إعادة محاولة.
      assert.equal(stub.calls.length, 1);
      const line = stub.diagnostics()[0];
      assert.ok(line);
      assert.equal(line.includes('outcome=missing_rpc'), true);
      assert.equal(line.includes('outcome=forbidden'), false, 'غياب البوابة صُنِّف رفض صلاحية');
      assert.equal(line.includes('signerStatus=503'), true);
      assert.equal(line.includes('serverCode=media_access_gate_missing'), true);
      assert.equal(line.includes('ik-s='), false);
      assert.equal(line.includes('/u13/'), false, 'مسار ملف في السجل');
    });
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
    clearMediaSignFacts();
  }
});

test('404/PGRST202: دالة البوابة غير مثبَّتة (لا توقيع ولا رجوع إلى رابط عام)', async () => {
  const raw = `https://ik.imagekit.io/anisocial/aani/u4/photo.png?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async () => ({
      ok: false,
      status: 404,
      json: async () => ({
        code: 'PGRST202',
        message: 'Could not find the function public.aani_can_read_media_object_gated in the schema cache',
      }),
    }),
  });
  try {
    await withDiagnosticsAsync(async () => {
      const resolved = await resolveMediaUrl(raw);
      assert.equal(resolved, raw);
      const line = stub.diagnostics()[0];
      assert.ok(line);
      assert.equal(line.includes('outcome=missing_rpc'), true);
      assert.equal(line.includes('signerStatus=404'), true);
      assert.equal(line.includes('serverCode=PGRST202'), true);
      assert.equal(line.includes('message='), false, 'رسالة خامة في السجل');
    });
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
    clearMediaSignFacts();
  }
});

test('404 عادي بلا PGRST202: مسار الموقّع غير موجود لا غياب RPC', async () => {
  const raw = `https://ik.imagekit.io/anisocial/aani/u9/photo.png?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async () => ({
      ok: false,
      status: 404,
      json: async () => ({ success: false, error: 'Not Found' }),
    }),
  });
  try {
    await withDiagnosticsAsync(async () => {
      const resolved = await resolveMediaUrl(raw);
      assert.equal(resolved, raw);
      assert.equal(stub.calls.length, 1);
      const line = stub.diagnostics()[0];
      assert.ok(line);
      assert.equal(line.includes('outcome=signer_route_not_found'), true);
      assert.equal(line.includes('outcome=missing_rpc'), false, '404 عادي صُنِّف missing_rpc');
      assert.equal(line.includes('signerStatus=404'), true);
      assert.equal(line.includes('serverCode=none'), true);
    });
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
    clearMediaSignFacts();
  }
});

test('503: إعداد ImageKit ناقص يُفرَّق عن 503 أخرى', async () => {
  const raw = `https://ik.imagekit.io/anisocial/aani/u5/photo.png?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async () => ({
      ok: false,
      status: 503,
      json: async () => ({
        success: false,
        error: 'ImageKit is not configured. Set IMAGEKIT_URL_ENDPOINT and IMAGEKIT_PRIVATE_KEY.',
      }),
    }),
  });
  try {
    await withDiagnosticsAsync(async () => {
      const resolved = await resolveMediaUrl(raw);
      assert.equal(resolved, raw);
      // إعداد ImageKit الثابت: طلب واحد بلا إعادة محاولة.
      assert.equal(stub.calls.length, 1);
      const line = stub.diagnostics()[0];
      assert.ok(line);
      assert.equal(line.includes('outcome=imagekit_not_configured'), true);
      assert.equal(line.includes('signerStatus=503'), true);
      assert.equal(line.includes('serverCode=imagekit_not_configured'), true);
    });
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
    clearMediaSignFacts();
  }
});

test('503 بلا كود إعداد ثابت: فشل مؤقت حقيقي يبقى بخطة الإعادة (3 طلبات)', async () => {
  const raw = `https://ik.imagekit.io/anisocial/aani/u10/photo.png?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async () => ({
      ok: false,
      status: 503,
      json: async () => ({ success: false }),
    }),
  });
  try {
    await withDiagnosticsAsync(async () => {
      const resolved = await resolveMediaUrl(raw);
      assert.equal(resolved, raw);
      assert.equal(stub.calls.length, 3);
      const line = stub.diagnostics()[0];
      assert.ok(line);
      assert.equal(line.includes('outcome=service_unavailable'), true);
      assert.equal(line.includes('signerStatus=503'), true);
      assert.equal(line.includes('serverCode=none'), true);
    });
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
    clearMediaSignFacts();
  }
});

test('503 supabase_not_configured: خطأ إعداد ثابت — طلب واحد بلا إعادة', async () => {
  const raw = `https://ik.imagekit.io/anisocial/aani/u11/photo.png?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async () => ({
      ok: false,
      status: 503,
      json: async () => ({
        success: false,
        error: 'Authentication service is not configured.',
      }),
    }),
  });
  try {
    await withDiagnosticsAsync(async () => {
      const resolved = await resolveMediaUrl(raw);
      assert.equal(resolved, raw);
      assert.equal(stub.calls.length, 1);
      const line = stub.diagnostics()[0];
      assert.ok(line);
      assert.equal(line.includes('outcome=supabase_not_configured'), true);
      assert.equal(line.includes('signerStatus=503'), true);
      assert.equal(line.includes('serverCode=supabase_not_configured'), true);
    });
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
    clearMediaSignFacts();
  }
});

test('مهلة/فشل شبكة: حالة HTTP غائبة والسبب مهلة أو شبكة', async () => {
  const raw = `https://ik.imagekit.io/anisocial/aani/u6/photo.png?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async () => {
      throw new TypeError('fetch failed');
    },
  });
  try {
    await withDiagnosticsAsync(async () => {
      const resolved = await resolveMediaUrl(raw);
      assert.equal(resolved, raw);
      assert.equal(stub.calls.length, 3);
      const line = stub.diagnostics()[0];
      assert.ok(line);
      assert.equal(line.includes('outcome=timeout_or_network'), true);
      assert.equal(line.includes('signerStatus=none'), true);
      assert.equal(line.includes('transport=network'), true);
      assert.equal(line.includes('fetch failed'), false, 'رسالة خامة في السجل');
    });
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
    clearMediaSignFacts();
  }
});

test('مهلة الموقّع: فشل مؤقت حقيقي يعيد المحاولة (3 طلبات) والسبب timeout', async () => {
  const raw = `https://ik.imagekit.io/anisocial/aani/u12/photo.png?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async () => {
      throw new Error('media sign request timed out after 20ms');
    },
  });
  try {
    await withDiagnosticsAsync(async () => {
      const resolved = await resolveMediaUrl(raw);
      assert.equal(resolved, raw);
      assert.equal(stub.calls.length, 3);
      const line = stub.diagnostics()[0];
      assert.ok(line);
      assert.equal(line.includes('outcome=timeout_or_network'), true);
      assert.equal(line.includes('signerStatus=none'), true);
      assert.equal(line.includes('transport=timeout'), true);
    });
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
    clearMediaSignFacts();
  }
});

test('الموقّع ردّ 200 ثم فشل عنصر <img>: يُفرَّق عن فشل الموقّع', async () => {
  const raw = `https://ik.imagekit.io/anisocial/aani/u7/photo.png?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 'secret-token-value' } }, error: null }),
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ url: SIGNED_URL, expire: 4_102_444_800 }),
    }),
  });
  try {
    await withDiagnosticsAsync(async () => {
      assert.equal(await resolveMediaUrl(raw), SIGNED_URL);
      assert.deepEqual(stub.diagnostics(), [], 'سجل فشل عند نجاح التوقيع');
      // فشل عنصر <img> الفعلي بعد نجاح الموقّع 200 (لا mediaProbe).
      const failed = reportSignedImageLoadError(raw, imageKitSignatureState(raw));
      assert.ok(failed);
      const line = stub.diagnostics()[0];
      assert.ok(line, 'لا تشخيص لفشل الصورة');
      assert.equal(line.includes('stage=image'), true);
      assert.equal(line.includes('outcome=image_load_failed'), true);
      assert.equal(line.includes('signerStatus=200'), true);
      assert.equal(line.includes('signerOk=yes'), true);
      assert.equal(line.includes('imageLoadFailed=yes'), true);
      assert.equal(line.includes('link=expired'), true);
      assert.equal(line.includes('fallback=none'), true);
      assert.equal(line.includes('secret-token-value'), false);
    });
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
    clearMediaSignFacts();
  }
});

test('resolveApiUrl: Android مطلق بلا localhost، والويب نسبي كما هو', () => {
  const web = resolveApiUrl('/api/media/imagekit-sign?path=x', {
    platform: 'web',
    configured: 'https://api.example.com',
  });
  assert.deepEqual(web, { ok: true, url: '/api/media/imagekit-sign?path=x' });
  const android = resolveApiUrl('/api/media/imagekit-sign?path=x', {
    platform: 'android',
    configured: '',
  });
  assert.equal(android.ok, true);
  if (!android.ok) return;
  assert.equal(android.url, `${DEFAULT_API_BASE_URL}/api/media/imagekit-sign?path=x`);
  assert.equal(android.url.includes('localhost'), false);
  assert.equal(apiHostForDiagnostic(android.url), 'aani-social-repair.onrender.com');
});

test('على Android: طلب التوقيع إلى مضيف الـAPI المطلق والدليل يظهر المضيف وحده', async () => {
  const raw = `https://ik.imagekit.io/anisocial/aani/u8/photo.png?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`;
  const capacitor = globalThis as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } };
  const previousCapacitor = capacitor.Capacitor;
  capacitor.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
  let requestedUrl = '';
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    refreshSession: async () => ({ data: { session: null, user: null }, error: null }),
    fetch: async url => {
      requestedUrl = url;
      return {
        ok: false,
        status: 401,
        json: async () => ({ success: false, error: 'Authentication is required.' }),
      };
    },
  });
  try {
    await withDiagnosticsAsync(async () => {
      assert.equal(await resolveMediaUrl(raw), raw);
      assert.equal(
        requestedUrl,
        `${DEFAULT_API_BASE_URL}/api/media/imagekit-sign?path=${encodeURIComponent('/anisocial/aani/u8/photo.png')}`,
      );
      const line = stub.diagnostics()[0];
      assert.ok(line);
      assert.equal(line.includes('apiHost=aani-social-repair.onrender.com'), true);
      assert.equal(line.includes('/api/media'), false, 'مسار الطلب في السجل');
    });
  } finally {
    capacitor.Capacitor = previousCapacitor;
    stub.restore();
    forgetMediaFailure(raw);
    clearMediaSignFacts();
  }
});

test('فشل عنصر <img> الفعلي يُبلَّغ في SignedMedia/Avatar مع بقاء mediaProbe مستقلاً', () => {
  const signedMedia = readSource('components/SignedMedia.tsx');
  const avatar = readSource('components/Avatar.tsx');
  assert.equal(
    signedMedia.includes('reportSignedImageLoadError(src, imageKitSignatureState(src))'),
    true,
    'SignedMedia لا يبلّغ فشل <img> الفعلي',
  );
  assert.equal(avatar.includes('reportSignedImageLoadError(profile?.avatar_url'), true);
  // الفحص المستقل باقٍ (لا يُستبدل ولا يُعدّ دليل تحميل الصورة).
  assert.equal(signedMedia.includes('probeMediaFailureOnce(src)'), true);
  assert.equal(avatar.includes('probeMediaFailureOnce(profile?.avatar_url)'), true);
  // Normal logDiagnostic requires flag at runtime.
  withDiagnostics(() => {
    const diagnostic = createMediaSignDiagnostic({
      stage: 'image',
      outcome: 'image_load_failed',
      sessionPresent: true,
      accessTokenPresent: true,
      apiHost: 'api.example.com',
      signerStatus: 200,
      serverErrorCode: null,
      linkState: 'expired',
      fallbackReturned: false,
      signerSucceeded: true,
      imageLoadFailed: true,
    });
    assert.ok(diagnostic);
    logMediaSignDiagnostic(diagnostic);
  });
});
