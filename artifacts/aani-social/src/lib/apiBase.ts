/**
 * عنوان خدمة الـAPI — مصدر واحد لكل منصة.
 *
 * - الويب وNetlify: يبقى المسار نسبياً (`/api/...`) كما هو اليوم، ويوجّهه
 *   `public/_redirects` إلى خدمة الـAPI (`netlifyApiProxy.ts`) أو وسيط Vite في
 *   التطوير. لا عنوان مطلق هنا، فلا كسر للـproxy ولا لسلوك Netlify.
 * - Android/iOS: الـWebView أصله `https://localhost`، فالمسار النسبي `fetch`
 *   يذهب إلى الـWebView نفسه ولا خادم API هناك (خطأ Release APK الموثّق).
 *   لذلك يُبنى عنوان مطلق من `VITE_API_BASE_URL` على الأجهزة وحدها.
 * - القيمة لا تُخترع: عند غياب `VITE_API_BASE_URL` يُستخدم العنوان المؤكَّد
 *   المذكور في `netlifyApiProxy.ts` (`DEFAULT_API_PROXY_TARGET`)، وإن كانت
 *   القيمة المضبوطة غير صالحة (http أو بلا مضيف) يُعلن خطأ تشخيصي صريح بدل
 *   فشل صامت — ولا يُستبدل الخطأ بعنوان آخر بلا إبلاغ.
 * - البناء (`vite.config.ts`) وبوابة الإقلاع (`public/boot-guard.js`) تستعملان
 *   السياسة نفسها: غياب القيمة = العنوان المؤكَّد، والقيمة غير الصالحة = رفض
 *   بلا fallback (`apiBaseMetaForBuild`)، فلا ينجح فحص الإقلاع ثم تفشل الطلبات.
 *   وسم غائب (بناء قديم أو وسم أُزيل) = العنوان المؤكَّد في البوابة أيضاً:
 *   تقرؤه من وسم `aani-api-base-default` الذي يكتبه البناء من
 *   `DEFAULT_API_BASE_URL`، فلا عنوان مطلق مكتوب في `public/boot-guard.js`
 *   (يمنعه apiEndpoints.test.ts). والوسم الحاضر الفارغ يُرفض ولا يُعدّ غياباً،
 *   كما في `resolveApiBaseFromMeta`.
 * - الوحدة نقية (بلا React ولا حزمة Capacitor): المنصة تُقرأ من كائن
 *   `window.Capacitor` الذي يحقنه التشغيل (نفس ما يقرأه public/boot-guard.js)،
 *   أو تُحقن في الاختبار — فلا اعتماد على `@capacitor/core` في مسار بلا WebView.
 */

import { DEFAULT_API_PROXY_TARGET } from './netlifyApiProxy';

/** متغير البناء العام لعنوان خدمة الـAPI (قيمة عامة لا سرّ). */
export const API_BASE_URL_ENV = 'VITE_API_BASE_URL';

/** العنوان المؤكَّد من مالك النشر — نفس عنوان توجيه Netlify، لا عنوان ثانٍ. */
export const DEFAULT_API_BASE_URL = DEFAULT_API_PROXY_TARGET;

/** اسم وسم index.html الذي يقرأه public/boot-guard.js (ملف عادي بلا Vite). */
export const API_BASE_META_NAME = 'aani-api-base';

/**
 * وسم العنوان المؤكَّد الذي يكتبه البناء دائماً: يقرأه public/boot-guard.js عند
 * غياب `API_BASE_META_NAME`، فتكون سياسة الغياب نفسها في البوابة وruntime.
 * العنوان نفسه `DEFAULT_API_BASE_URL`، فلا عنوان مطلق مكتوب في البوابة.
 */
export const API_BASE_DEFAULT_META_NAME = 'aani-api-base-default';

/** مسار فحص صحة الخدمة على كل منصة. */
export const API_HEALTH_PATH = '/api/health';

export type ApiBaseProblem = 'not_https' | 'invalid_url';

/** المنصات التي تحتاج عنواناً مطلقاً: WebView أصله localhost. */
export function needsAbsoluteApiBase(platform: string): boolean {
  return platform === 'android' || platform === 'ios';
}

/**
 * يطبّع عنوان خدمة الـAPI: https فقط، بلا مسافات ولا شرطة مائلة أخيرة ولا
 * استعلام. أي قيمة أخرى تُرفض ('').
 */
export function normalizeApiBaseUrl(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  if (!value) return '';
  return /^https:\/\/[a-z0-9.-]+(?::\d{1,5})?(?:\/[A-Za-z0-9._~%+-]+)*$/i.test(value)
    ? value
    : '';
}

/** سبب رفض القيمة المضبوطة، أو null إن كانت صالحة أو غائبة. */
export function apiBaseProblem(raw: unknown): ApiBaseProblem | null {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return null;
  if (/^http:\/\//i.test(value)) return 'not_https';
  return normalizeApiBaseUrl(value) ? null : 'invalid_url';
}

/** سمة سبب الرفض في وسم boot-guard (كلمة حالة، لا سرّ ولا عنوان). */
export const API_BASE_PROBLEM_ATTRIBUTE = 'data-problem';

/**
 * الوسم الذي يُحقنه البناء وتقرأه public/boot-guard.js.
 *
 * `content` القاعدة نفسها، و`problem` سبب رفض `VITE_API_BASE_URL`. الويب لا
 * يستعمل هذا الوسم (المسار النسبي كما هو)، والأجهزة تقرأ منه.
 */
export interface ApiBaseMeta {
  /** القاعدة المكتوبة في الوسم: المؤكَّدة عند الغياب، والصالحة عند الضبط. */
  content: string;
  /** سبب رفض القيمة المضبوطة، أو null (غائبة أو صالحة). */
  problem: ApiBaseProblem | null;
}

/**
 * وسم boot-guard من قيمة `VITE_API_BASE_URL` — سياسة واحدة مع runtime:
 * - غياب القيمة: العنوان المؤكَّد (نفس `resolveApiBase`).
 * - قيمة صالحة: هي نفسها.
 * - قيمة غير صالحة: **لا fallback**؛ يُكتب سبب الرفض وحده في الوسم، فيرفض
 *   فحص الإقلاع ما سيرفضه runtime، ولا يفحص عنواناً لن يستعمله التطبيق.
 */
export function apiBaseMetaForBuild(configured: unknown): ApiBaseMeta {
  const problem = apiBaseProblem(configured);
  if (problem) return { content: '', problem };
  return { content: resolveApiBase(configured).base, problem: null };
}

/**
 * قرار فحص الإقلاع: القاعدة وسبب الرفض وحدهما — الوسم لا يحمل علم «مضبوطة»
 * الذي يحمله runtime (`configured`)، فلا يُدّعى تمييزٌ لا وجود له في الوسم.
 */
export interface ApiBaseMetaResolution {
  /** القاعدة المستخدمة، أو '' عند الرفض. */
  base: string;
  /** سبب رفض القيمة المضبوطة، أو null. */
  problem: ApiBaseProblem | null;
}

/**
 * قرار الإقلاع من الوسم نفسه — نفس سياسة runtime: الغياب = العنوان المؤكَّد،
 * والقيمة غير الصالحة = رفض بلا fallback.
 */
export function resolveApiBaseFromMeta(
  meta: ApiBaseMeta | null,
): ApiBaseMetaResolution {
  if (!meta) return { base: DEFAULT_API_BASE_URL, problem: null };
  if (meta.problem) return { base: '', problem: meta.problem };
  const content = typeof meta.content === 'string' ? meta.content.trim() : '';
  if (!content) return { base: '', problem: 'invalid_url' };
  const resolution = resolveApiBase(content);
  return { base: resolution.base, problem: resolution.problem };
}

export interface ApiBaseResolution {
  /** القاعدة المستخدمة، أو '' عند رفض القيمة المضبوطة. */
  base: string;
  /** سبب رفض القيمة المضبوطة، أو null. */
  problem: ApiBaseProblem | null;
  /** هل جاءت القاعدة من VITE_API_BASE_URL (لا من العنوان المؤكَّد)؟ */
  configured: boolean;
}

/**
 * القاعدة الفعلية: قيمة صالحة من البيئة، وإلا العنوان المؤكَّد، وإلا خطأ صريح
 * (قيمة مضبوطة غير صالحة — لا تُستبدل بصمت).
 */
export function resolveApiBase(configured: unknown): ApiBaseResolution {
  const problem = apiBaseProblem(configured);
  if (problem) return { base: '', problem, configured: true };
  const normalized = normalizeApiBaseUrl(configured);
  if (normalized) return { base: normalized, problem: null, configured: true };
  return { base: DEFAULT_API_BASE_URL, problem: null, configured: false };
}

export type ApiUrlResolution =
  | { ok: true; url: string }
  | { ok: false; problem: ApiBaseProblem };

export interface ApiUrlInput {
  /** منصة Capacitor؛ تُقرأ تلقائياً إن غابت (يُحقن في الاختبار). */
  platform?: string;
  /** قيمة VITE_API_BASE_URL؛ تُقرأ من import.meta.env إن غابت. */
  configured?: unknown;
}

/** ما يحقنه تشغيل Capacitor في الـWebView (وغائبه على الويب). */
interface CapacitorRuntime {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

function currentPlatform(): string {
  try {
    const capacitor = (globalThis as { Capacitor?: CapacitorRuntime }).Capacitor;
    if (capacitor && typeof capacitor.isNativePlatform === 'function'
      && capacitor.isNativePlatform() === true) {
      const platform = typeof capacitor.getPlatform === 'function'
        ? capacitor.getPlatform()
        : 'web';
      return typeof platform === 'string' ? platform : 'web';
    }
  } catch {
    // بيئة بلا تشغيل Capacitor (اختبار/بناء): الويب هو الافتراضي.
  }
  return 'web';
}

function configuredApiBase(): unknown {
  try {
    return (import.meta.env as unknown as Record<string, unknown>)[API_BASE_URL_ENV];
  } catch {
    return '';
  }
}

/** يوحّد المسار: يبدأ بشرطة مائلة واحدة ويحفظ الاستعلام كما هو. */
function normalizeApiPath(path: string): string {
  const value = typeof path === 'string' ? path.trim() : '';
  if (!value) return '/';
  return value.startsWith('/') ? value : `/${value}`;
}

/**
 * عنوان الطلب: نسبي على الويب (كما هو اليوم)، ومطلق على الأجهزة.
 *
 * `ok: false` تعني أن القيمة المضبوطة غير صالحة: لا طلب إلى https://localhost
 * ولا عنوان مخترع بديل.
 */
export function resolveApiUrl(
  path: string,
  input: ApiUrlInput = {},
): ApiUrlResolution {
  const target = normalizeApiPath(path);
  const platform = input.platform ?? currentPlatform();
  // الويب (ووسيط التطوير/Netlify): السلوك الحالي كما هو، بلا عنوان مطلق.
  if (!needsAbsoluteApiBase(platform)) return { ok: true, url: target };

  const base = resolveApiBase(
    input.configured === undefined ? configuredApiBase() : input.configured,
  );
  if (base.problem) return { ok: false, problem: base.problem };
  return { ok: true, url: `${base.base}${target}` };
}

/** رسالة عربية صريحة لخطأ عنوان الـAPI — تُعرض للمستخدم لا تُخفى. */
export function describeApiBaseProblem(problem: ApiBaseProblem): string {
  const reason = problem === 'not_https'
    ? 'العنوان ليس https'
    : 'العنوان غير صالح (بلا مضيف صالح)';
  return `عنوان خدمة الـAPI غير مضبوط لهذا البناء: ${reason}. `
    + `اضبط ${API_BASE_URL_ENV} على عنوان خدمة الـAPI (https فقط، بلا شرطة مائلة أخيرة)، `
    + 'أو أعد بناء التطبيق بالعنوان المؤكَّد.';
}

/** خطأ عنوان الـAPI: يوقف الطلب برسالة واضحة بدل فشل صامت. */
export class ApiBaseError extends Error {
  readonly problem: ApiBaseProblem;

  constructor(problem: ApiBaseProblem) {
    super(describeApiBaseProblem(problem));
    this.name = 'ApiBaseError';
    this.problem = problem;
  }
}

/**
 * يبني العنوان أو يرمي `ApiBaseError` برسالته العربية الواضحة.
 *
 * على الويب يعيد المسار النسبي نفسه، فلا كسر للـproxy ولا لسلوك Netlify.
 */
export function apiUrl(path: string, input: ApiUrlInput = {}): string {
  const resolution = resolveApiUrl(path, input);
  if (resolution.ok) return resolution.url;
  throw new ApiBaseError(resolution.problem);
}
