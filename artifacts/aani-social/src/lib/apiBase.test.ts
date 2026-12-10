/**
 * اختبار عنوان خدمة الـAPI على الويب وAndroid — نقي بلا شبكة.
 *
 * يثبت:
 *  1. الويب وNetlify يحتفظان بسلوكهما: المسار النسبي `(/api/...)` كما هو،
 *     وقاعدة `/api/*` في `_redirects` لم تُمس (netlifyApiProxy.test.ts).
 *  2. Android وiOS لا يرسلان `/api` إلى `https://localhost`: العنوان مطلق
 *     مبني على المنصة الفعلية.
 *  3. غياب `VITE_API_BASE_URL` يستخدم العنوان المؤكَّد في المستودع، لا عنواناً
 *     مخترعاً.
 *  4. القيمة المضبوطة غير الصالحة (http أو بلا مضيف) تعطي خطأ تشخيصياً واضحاً
 *     بدل فشل صامت.
 *  5. كل طلبات `/api` في التطبيق تمرّ من المصدر الواحد (apiBase)،
 *     وpublic/boot-guard.js يقرأ العنوان من وسم index.html بلا مسار نسبي
 *     على الأجهزة.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  API_BASE_META_NAME,
  API_BASE_URL_ENV,
  ApiBaseError,
  DEFAULT_API_BASE_URL,
  apiBaseProblem,
  apiUrl,
  describeApiBaseProblem,
  needsAbsoluteApiBase,
  normalizeApiBaseUrl,
  resolveApiBase,
  resolveApiUrl,
} from './apiBase';

const srcRoot = new URL('..', import.meta.url);
const read = (relativePath: string): string =>
  readFileSync(fileURLToPath(new URL(relativePath, srcRoot)), 'utf8');

/** كل ملفات التطبيق التي تطلب /api (لا الاختبارات ولا التوثيق). */
const API_CALLERS = [
  './lib/storyUpload.ts',
  './lib/uploadLedgerQueue.ts',
  './lib/mediaAccess.ts',
  './lib/messagesVoiceServer.ts',
  './lib/mediaDiagnostics.ts',
  './hooks/usePosts.ts',
  './components/shell/Shell.tsx',
];

test('اسم المتغير والوسم والعنوان المؤكد مطابقة لما في إعداد البناء', () => {
  assert.equal(API_BASE_URL_ENV, 'VITE_API_BASE_URL');
  assert.equal(API_BASE_META_NAME, 'aani-api-base');
  // العنوان المؤكَّد هو نفسه عنوان توجيه Netlify في المستودع.
  assert.equal(DEFAULT_API_BASE_URL, 'https://aani-social-repair.onrender.com');

  const config = read('../vite.config.ts');
  assert.equal(config.includes('VITE_API_BASE_URL'), true);
  assert.equal(config.includes(`name="${API_BASE_META_NAME}"`), true);
  assert.equal(config.includes('transformIndexHtml'), true);
  // وبوابة boot-guard تقرأ الوسم نفسه بلا مسار نسبي مكتوب.
  const bootGuard = read('../public/boot-guard.js');
  assert.equal(bootGuard.includes(`meta[name="${API_BASE_META_NAME}"]`), true);
  assert.equal(/fetch\(\s*'\/api\//.test(bootGuard), false);
});

test('تطبيع العنوان: https فقط وبلا شرطة مائلة أخيرة', () => {
  assert.equal(normalizeApiBaseUrl('https://api.example.com'), 'https://api.example.com');
  assert.equal(
    normalizeApiBaseUrl('  https://api.example.com/  '),
    'https://api.example.com',
  );
  assert.equal(
    normalizeApiBaseUrl('https://api.example.com/backend/'),
    'https://api.example.com/backend',
  );
  assert.equal(normalizeApiBaseUrl('https://api.example.com:8443'), 'https://api.example.com:8443');
  for (const invalid of ['http://api.example.com', 'api.example.com', '/api', 'https://', '']) {
    assert.equal(normalizeApiBaseUrl(invalid), '', `قيمة غير صالحة قُبلت: ${invalid}`);
  }
});

test('سبب رفض القيمة المضبوطة صريح', () => {
  assert.equal(apiBaseProblem('http://api.example.com'), 'not_https');
  assert.equal(apiBaseProblem('api.example.com'), 'invalid_url');
  // الغياب ليس خطأ: يُستخدم العنوان المؤكَّد.
  assert.equal(apiBaseProblem(''), null);
  assert.equal(apiBaseProblem(undefined), null);
  assert.equal(apiBaseProblem('https://api.example.com/'), null);
  assert.match(describeApiBaseProblem('not_https'), /VITE_API_BASE_URL/);
  assert.match(describeApiBaseProblem('invalid_url'), /غير مضبوط/);
});

test('بلا قيمة صالحة يُستخدم العنوان المؤكَّد، والقيمة الصالحة تتقدم', () => {
  assert.deepEqual(resolveApiBase(''), {
    base: DEFAULT_API_BASE_URL,
    problem: null,
    configured: false,
  });
  assert.deepEqual(resolveApiBase('https://api.example.com/'), {
    base: 'https://api.example.com',
    problem: null,
    configured: true,
  });
  // قيمة مضبوطة غير صالحة لا تُستبدل بصمت: خطأ صريح.
  assert.deepEqual(resolveApiBase('http://api.example.com'), {
    base: '',
    problem: 'not_https',
    configured: true,
  });
});

test('الويب يحتفظ بالمسار النسبي كما هو اليوم', () => {
  assert.equal(needsAbsoluteApiBase('web'), false);
  assert.deepEqual(
    resolveApiUrl('/api/health', { platform: 'web', configured: 'https://api.example.com' }),
    { ok: true, url: '/api/health' },
  );
  // مسار بلا شرطة مائلة أولى يُطبَّع، والاستعلام يبقى كما هو.
  assert.deepEqual(
    resolveApiUrl('api/media/imagekit-sign?path=a%2Fb', {
      platform: 'web',
      configured: '',
    }),
    { ok: true, url: '/api/media/imagekit-sign?path=a%2Fb' },
  );
});

test('Android وiOS: عنوان مطلق، ولا /api إلى localhost', () => {
  assert.equal(needsAbsoluteApiBase('android'), true);
  assert.equal(needsAbsoluteApiBase('ios'), true);

  for (const platform of ['android', 'ios'] as const) {
    const withDefault = resolveApiUrl('/api/health', { platform, configured: '' });
    assert.equal(withDefault.ok, true);
    if (!withDefault.ok) return;
    assert.equal(withDefault.url, `${DEFAULT_API_BASE_URL}/api/health`);
    assert.equal(withDefault.url.includes('localhost'), false, `${platform}: localhost`);

    const withConfigured = resolveApiUrl('/api/media/voice', {
      platform,
      configured: 'https://api.example.com/',
    });
    assert.equal(withConfigured.ok, true);
    if (!withConfigured.ok) return;
    assert.equal(withConfigured.url, 'https://api.example.com/api/media/voice');
  }
});

test('قيمة غير صالحة على الأجهزة: خطأ واضح لا فشل صامت', () => {
  const resolution = resolveApiUrl('/api/health', {
    platform: 'android',
    configured: 'http://api.example.com',
  });
  assert.deepEqual(resolution, { ok: false, problem: 'not_https' });

  assert.throws(
    () => apiUrl('/api/health', { platform: 'android', configured: 'http://api.example.com' }),
    (error: unknown) => error instanceof ApiBaseError
      && error.problem === 'not_https'
      && /VITE_API_BASE_URL/.test(error.message),
  );
});

test('كل طلبات /api في التطبيق تمرّ من المصدر الواحد', () => {
  for (const relativePath of API_CALLERS) {
    const source = read(relativePath);
    // لا مسار نسبي مكتوب مباشرة في fetch: كان يذهب إلى https://localhost/api
    // داخل تطبيق Android ولا خادم API هناك.
    assert.equal(
      /fetch\(\s*['"`]\/api\//.test(source),
      false,
      `${relativePath}: طلب /api نسبي مباشر`,
    );
    assert.equal(
      source.includes('apiUrl(') || source.includes('resolveApiUrl('),
      true,
      `${relativePath}: لا يستخدم مصدر العنوان الموحّد`,
    );
  }
});
