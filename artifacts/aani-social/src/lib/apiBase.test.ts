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
 *  6. وسم غائب = العنوان المؤكَّد نفسه في runtime وبوابة الإقلاع (من وسم
 *     البناء `aani-api-base-default`)، والوسم الحاضر الفارغ أو غير الصالح =
 *     رفض صريح بلا عنوان بديل (متمايزان).
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

import {
  API_BASE_DEFAULT_META_NAME,
  API_BASE_META_NAME,
  API_BASE_PROBLEM_ATTRIBUTE,
  API_BASE_URL_ENV,
  API_HEALTH_PATH,
  ApiBaseError,
  DEFAULT_API_BASE_URL,
  apiBaseMetaForBuild,
  apiBaseProblem,
  apiUrl,
  describeApiBaseProblem,
  needsAbsoluteApiBase,
  normalizeApiBaseUrl,
  resolveApiBase,
  resolveApiBaseFromMeta,
  resolveApiUrl,
  type ApiBaseMeta,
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


/**
 * مصدر بوابة الإقلاع: تُشغَّل فعلاً في sandbox (بلا DOM حقيقي ولا شبكة)،
 * فيُقارن قرارها بقرار runtime على القيمة نفسها.
 */
const bootGuardSource = read('../public/boot-guard.js');

interface BootElement {
  style: Record<string, unknown>;
  textContent: string;
  tagName: string;
  children: BootElement[];
  parentNode: BootElement | null;
  setAttribute: (name: string, value: string) => void;
  getAttribute: (name: string) => string | null;
  appendChild: (child: BootElement) => BootElement;
  addEventListener: () => void;
  removeChild: (child: BootElement) => void;
}

function bootElement(attributes: Record<string, string> = {}): BootElement {
  const values: Record<string, string> = { ...attributes };
  const element: BootElement = {
    style: {},
    textContent: '',
    tagName: values.tag ?? 'div',
    children: [],
    parentNode: null,
    setAttribute(name: string, value: string) {
      values[name] = value;
    },
    getAttribute(name: string) {
      return Object.prototype.hasOwnProperty.call(values, name) ? values[name]! : null;
    },
    appendChild(child: BootElement) {
      child.parentNode = element;
      element.children.push(child);
      return child;
    },
    addEventListener() {
      // لا حاجة لمستمعات في هذه الحالة: البطاقة تُبنى عند #root فارغ.
    },
    removeChild(child: BootElement) {
      const index = element.children.indexOf(child);
      if (index >= 0) element.children.splice(index, 1);
      child.parentNode = null;
    },
  };
  return element;
}

/** يشغّل boot-guard الفعلي على وسم معطى ويعيد قراره (طلب أم لا، وأي عنوان). */
async function runBootGuard(options: {
  native: boolean;
  meta?: { content: string; problem?: string | null } | null;
  /** وسم العنوان المؤكَّد الذي يكتبه البناء دائماً (يُقرأ عند غياب الوسم). */
  defaultMeta?: { content: string } | null;
}): Promise<{ requested: boolean; url: string; message: string }> {
  const created: BootElement[] = [];
  const timers: Array<() => void> = [];
  const fetched: string[] = [];

  let meta: BootElement | null = null;
  if (options.meta) {
    const attributes: Record<string, string> = { content: options.meta.content };
    if (options.meta.problem) {
      attributes[API_BASE_PROBLEM_ATTRIBUTE] = options.meta.problem;
    }
    meta = bootElement(attributes);
  }
  let defaultMeta: BootElement | null = null;
  if (options.defaultMeta) {
    defaultMeta = bootElement({ content: options.defaultMeta.content });
  }

  const documentStub = {
    readyState: 'complete',
    body: bootElement(),
    getElementById: (id: string) => (id === 'root' ? { childElementCount: 0 } : null),
    querySelector: (selector: string) => {
      if (selector === `meta[name="${API_BASE_META_NAME}"]`) return meta;
      if (selector === `meta[name="${API_BASE_DEFAULT_META_NAME}"]`) return defaultMeta;
      return null;
    },
    createElement: (tagName: string) => {
      const element = bootElement({ tag: tagName });
      created.push(element);
      return element;
    },
  };
  const windowStub = {
    location: { href: 'https://localhost/', origin: 'https://localhost' },
    addEventListener() {
      // لا حاجة: المكوّن يُبنى عند #root فارغ بلا أخطاء مسجلة.
    },
    setTimeout(callback: () => void) {
      timers.push(callback);
      return timers.length;
    },
    clearTimeout() {
      // المؤقّتات في هذا الاختبار لا تعمل تلقائياً.
    },
    Capacitor: {
      isNativePlatform: () => options.native,
      getPlatform: () => (options.native ? 'android' : 'web'),
    },
  };

  runInNewContext(
    bootGuardSource,
    {
      window: windowStub,
      document: documentStub,
      URL,
      AbortController,
      console: { log: () => undefined, warn: () => undefined, error: () => undefined },
      fetch: (url: string) => {
        fetched.push(String(url));
        return Promise.resolve({ status: 200 });
      },
    },
    { timeout: 2000 },
  );

  // `schedule` سجّل فحص #root عبر window.setTimeout: يُشغَّل مرة واحدة هنا.
  const check = timers.shift();
  check?.();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));

  const healthLine = created.find((element) => (
    element.textContent.startsWith('الخادم الخلفي /api/health:')
  ));
  return {
    requested: fetched.length > 0,
    url: fetched[0] ?? '',
    message: healthLine?.textContent ?? '',
  };
}

test('سياسة واحدة للقيمة المضبوطة: Vite وboot-guard وruntime', async () => {
  const config = read('../vite.config.ts');
  // Vite يستخدم دالة apiBase المشتركة، ولا نسخة تحقق ثانية ولا fallback محلياً.
  assert.equal(config.includes('apiBaseMetaForBuild'), true, 'Vite بلا السياسة المشتركة');
  assert.equal(config.includes('from \'./src/lib/apiBase\''), true);
  assert.equal(config.includes(API_BASE_PROBLEM_ATTRIBUTE), true);
  assert.equal(
    config.includes('normalizeApiProxyTarget(rawApiBaseUrl)'),
    false,
    'Vite يستبدل القيمة غير الصالحة بعنوان بديل',
  );
  // بوابة الإقلاع تقرأ السبب نفسه من الوسم.
  assert.equal(bootGuardSource.includes(API_BASE_PROBLEM_ATTRIBUTE), true);
  // والبناء يكتب وسم العنوان المؤكَّد دائماً (يقرأه boot-guard عند الغياب)،
  // والبوابة تقرؤه ولا تحمل عنواناً مطلقاً مكتوباً بنفسها.
  assert.equal(
    config.includes(`name="${API_BASE_DEFAULT_META_NAME}"`),
    true,
    'البناء لا يكتب وسم العنوان المؤكَّد',
  );
  assert.equal(config.includes('DEFAULT_API_BASE_URL'), true);
  assert.equal(
    bootGuardSource.includes(`meta[name="${API_BASE_DEFAULT_META_NAME}"]`),
    true,
  );
  assert.equal(bootGuardSource.includes(DEFAULT_API_BASE_URL), false);

  // 1) بلا قيمة: العنوان المؤكَّد في المسارات الثلاثة.
  const missing = apiBaseMetaForBuild(undefined);
  assert.deepEqual(missing, { content: DEFAULT_API_BASE_URL, problem: null });
  assert.deepEqual(apiBaseMetaForBuild(''), missing);
  assert.deepEqual(apiBaseMetaForBuild('   '), missing);
  assert.deepEqual(
    resolveApiBaseFromMeta(missing),
    { base: DEFAULT_API_BASE_URL, problem: null },
  );
  assert.equal(resolveApiBaseFromMeta(missing).base, DEFAULT_API_BASE_URL);

  const runtimeMissing = resolveApiUrl('/api/health', {
    platform: 'android',
    configured: '',
  });
  assert.equal(runtimeMissing.ok, true);
  const bootMissing = await runBootGuard({ native: true, meta: missing });
  assert.equal(bootMissing.requested, true);
  assert.equal(bootMissing.url, runtimeMissing.ok ? runtimeMissing.url : '');
  assert.equal(bootMissing.url, `${DEFAULT_API_BASE_URL}/api/health`);

  // 2) قيمة صالحة: هي نفسها في المسارات الثلاثة.
  const valid = apiBaseMetaForBuild('https://api.example.com/');
  assert.deepEqual(valid, { content: 'https://api.example.com', problem: null });
  assert.deepEqual(
    resolveApiBaseFromMeta(valid),
    { base: 'https://api.example.com', problem: null },
  );
  assert.equal(resolveApiBaseFromMeta(valid).base, 'https://api.example.com');

  const runtimeValid = resolveApiUrl('/api/health', {
    platform: 'android',
    configured: 'https://api.example.com/',
  });
  assert.equal(runtimeValid.ok, true);
  const bootValid = await runBootGuard({ native: true, meta: valid });
  assert.equal(bootValid.requested, true);
  assert.equal(bootValid.url, runtimeValid.ok ? runtimeValid.url : '');
  assert.equal(bootValid.url, 'https://api.example.com/api/health');

  // الويب يبقى نسبياً في الاثنين (بلا عنوان مطلق).
  assert.deepEqual(
    resolveApiUrl('/api/health', { platform: 'web', configured: 'https://api.example.com/' }),
    { ok: true, url: '/api/health' },
  );
  const bootWeb = await runBootGuard({ native: false, meta: valid });
  assert.equal(bootWeb.url, '/api/health');
});

test('قيمة غير صالحة: رفض صريح بلا fallback في Vite وboot-guard وruntime', async () => {
  for (const [invalid, problem] of [
    ['http://api.example.com', 'not_https'],
    ['api.example.com', 'invalid_url'],
  ] as const) {
    const meta = apiBaseMetaForBuild(invalid);
    // Vite يكتب سبب الرفض وحده — لا العنوان المؤكَّد بدلاً منها.
    assert.deepEqual(meta, { content: '', problem }, `${invalid}: fallback في الوسم`);

    // runtime يرفض ولا يستبدل.
    assert.deepEqual(resolveApiBaseFromMeta(meta), {
      base: '',
      problem,
    });
    assert.deepEqual(
      resolveApiUrl('/api/health', { platform: 'android', configured: invalid }),
      { ok: false, problem },
    );
    assert.throws(
      () => apiUrl('/api/health', { platform: 'android', configured: invalid }),
      (error: unknown) => error instanceof ApiBaseError && error.problem === problem,
    );

    // boot-guard يرفض الفحص نفسه — لا طلب إلى عنوان بديل.
    const boot = await runBootGuard({ native: true, meta });
    assert.equal(boot.requested, false, `${invalid}: فحص الإقلاع استخدم عنواناً بديلاً`);
    assert.match(boot.message, /غير صالح/);
    assert.match(boot.message, new RegExp(problem));
  }
});

/**
 * قرار runtime على الوسم نفسه: عنوان الفحص المتوقَّع، أو '' عند الرفض.
 * كل حالة تُقارن بقرار بوابة الإقلاع، فلا سياسة ثانية ولا عنوانان.
 */
function metaHealthUrl(meta: ApiBaseMeta | null): string {
  const resolution = resolveApiBaseFromMeta(meta);
  return resolution.problem ? '' : `${resolution.base}${API_HEALTH_PATH}`;
}

/**
 * وسم العنوان المؤكَّد كما يكتبه البناء: `DEFAULT_API_BASE_URL` من apiBase.ts
 * عبر vite.config.ts. البوابة تقرؤه عند غياب وسم `aani-api-base`، فلا عنوان
 * مطلق مكتوب في public/boot-guard.js.
 */
const BUILD_DEFAULT_META = { content: DEFAULT_API_BASE_URL };

test('وسم غائب: العنوان المؤكَّد نفسه في runtime وبوابة الإقلاع', async () => {
  // الوسم قد يغيب (وسم أُزيل أو صفحة بلا الوسم). سياسة runtime: «لا قيمة =
  // العنوان المؤكَّد»، وبوابة الإقلاع تقرأ العنوان المؤكَّد من وسم البناء نفسه
  // — لا رفض ولا عنوان مخترع ولا مسار نسبي على الأجهزة.
  assert.deepEqual(
    resolveApiBaseFromMeta(null),
    { base: DEFAULT_API_BASE_URL, problem: null },
  );
  assert.equal(metaHealthUrl(null), `${DEFAULT_API_BASE_URL}${API_HEALTH_PATH}`);

  const runtime = resolveApiUrl('/api/health', { platform: 'android', configured: '' });
  assert.equal(runtime.ok, true);
  const boot = await runBootGuard({
    native: true,
    meta: null,
    defaultMeta: BUILD_DEFAULT_META,
  });
  assert.equal(boot.requested, true, 'وسم غائب لم يفحص العنوان المؤكَّد');
  assert.equal(boot.url, runtime.ok ? runtime.url : '');
  assert.equal(boot.url, `${DEFAULT_API_BASE_URL}${API_HEALTH_PATH}`);
  assert.equal(boot.url.includes('localhost'), false);
  assert.equal(boot.message.includes('غير صالح'), false);
});

test('وسم حاضر فارغ: رفض صريح ومميَّز عن الغياب (لا عنوان بديل)', async () => {
  // الفارغ الحاضر ليس غياباً: runtime يرفضه (invalid_url)، وبوابة الإقلاع
  // ترفضه أيضاً بلا فحص — ولا تستعمل العنوان المؤكَّد مكانه ولو كان وسمه حاضراً.
  const empty: ApiBaseMeta = { content: '', problem: null };
  assert.deepEqual(
    resolveApiBaseFromMeta(empty),
    { base: '', problem: 'invalid_url' },
  );
  assert.equal(metaHealthUrl(empty), '');
  // الغياب يعطي العنوان المؤكَّد — فالقراران مختلفان فعلاً.
  assert.notEqual(metaHealthUrl(null), metaHealthUrl(empty));

  const boot = await runBootGuard({
    native: true,
    meta: { content: '' },
    defaultMeta: BUILD_DEFAULT_META,
  });
  assert.equal(boot.requested, false, 'الوسم الفارغ استعمل عنواناً بديلاً');
  assert.equal(boot.url, metaHealthUrl(empty));
  assert.match(boot.message, /غير صالح/);
  assert.match(boot.message, /invalid_url/);
  assert.equal(boot.message.includes(DEFAULT_API_BASE_URL), false);
});

test('كل حالة: قرار بوابة الإقلاع = قرار runtime (غياب/صالح/فارغ/غير صالح)', async () => {
  const cases: Array<{
    name: string;
    meta: ApiBaseMeta | null;
    bootMeta: { content: string; problem?: string | null } | null;
  }> = [
    {
      name: 'غياب',
      meta: null,
      bootMeta: null,
    },
    {
      name: 'صالح',
      meta: apiBaseMetaForBuild('https://api.example.com/'),
      bootMeta: apiBaseMetaForBuild('https://api.example.com/'),
    },
    {
      name: 'فارغ حاضر',
      meta: { content: '', problem: null },
      bootMeta: { content: '' },
    },
    {
      name: 'http غير صالح',
      meta: apiBaseMetaForBuild('http://api.example.com'),
      bootMeta: apiBaseMetaForBuild('http://api.example.com'),
    },
    {
      name: 'بلا مضيف غير صالح',
      meta: apiBaseMetaForBuild('api.example.com'),
      bootMeta: apiBaseMetaForBuild('api.example.com'),
    },
  ];

  for (const entry of cases) {
    const boot = await runBootGuard({
      native: true,
      meta: entry.bootMeta,
      defaultMeta: BUILD_DEFAULT_META,
    });
    // العنوان الذي طلبه فحص الإقلاع = العنوان الذي يقوله قرار runtime نفسه.
    assert.equal(boot.url, metaHealthUrl(entry.meta), `${entry.name}: عنوان مختلف`);
    assert.equal(
      boot.requested,
      metaHealthUrl(entry.meta) !== '',
      `${entry.name}: فحص بلا عنوان أو عنوان بلا فحص`,
    );
    // الحالة النهائية الرسالة: لا عنوان بديل عند الرفض.
    if (!boot.requested) assert.match(boot.message, /غير صالح/);
  }

  // والويب يبقى نسبياً في كل الحالات (بلا عنوان مطلق).
  const web = await runBootGuard({ native: false, meta: null });
  assert.equal(web.url, API_HEALTH_PATH);
});

test('بلا أي وسم (بناء أقدم من الوسمين): رفض صريح بلا عنوان مخترع', async () => {
  // هذا البناء لا يحمل العنوان المؤكَّد في أي وسم، فلا عنوان مؤكَّد يُفحص:
  // رفض صريح (meta_missing) بدل اختراع عنوان أو فحص عنوان لن يستعمله التطبيق.
  const boot = await runBootGuard({ native: true, meta: null, defaultMeta: null });
  assert.equal(boot.requested, false, 'فحص بلا عنوان مؤكَّد');
  assert.match(boot.message, /غير صالح/);
  assert.match(boot.message, /meta_missing/);
});
