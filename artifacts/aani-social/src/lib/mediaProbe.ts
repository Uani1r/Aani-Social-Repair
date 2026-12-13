/**
 * تشخيص عرض وسائط الآخرين — بلا أسرار، وبشروط طلب الصورة نفسها.
 *
 * المشكلة المرصودة: صور الحساب الحالي والمنشورات التي ينشرها تُعرض وتبقى، بينما
 * صور الملفات والأغلفة والمنشورات التي ينشرها آخرون لا تُعرض داخل التطبيق.
 *
 * قواعد صارمة تمنع تشخيصاً مضللاً:
 *   1. الطلب **بنفس شروط الصورة**: `mode: 'no-cors'` و`credentials: 'include'`
 *      (وضع `<img>` بلا `crossorigin`). لذلك لا يفشل بسبب CORS إطلاقاً، ولا
 *      يغيّر المصادقة/الكوكيز مقارنة بالصورة الأصلية.
 *   2. في `no-cors` الاستجابة **opaque**: الحالة والترويسات مخفية. لذلك لا
 *      يُدّعى رمز حالة أبداً: `statusReadable = false` والنتيجة
 *      `cors_or_opaque` (الطلب وصل الشبكة والاستجابة موجودة، والمتصفح يخفيها).
 *      رفض الطلب في `no-cors` فشل شبكة/DNS/TLS فعلي ⇒ `network`، ولا يُصنَّف
 *      CORS أبداً لأنه لا يفشل في هذا الوضع.
 *   3. المنطقة المحلية (`blob:`/`data:`) لا تُطلب، والمسار النسبي بلا مضيف لا
 *      يُطلب من المتصفح ⇒ `not_fetchable`.
 *   4. الجسم لا يُقرأ (يُلغى فوراً)، والتوقيع/التوكن لا يُسجَّلان: المضيف
 *      والمسار بعد حذف كل استعلام.
 *   5. طلب واحد لكل رابط فاشل في الجلسة، وحلقة ذاكرة محدودة (40 صفاً)، تُقرأ
 *      من `window.__aaniMediaProbes()`.
 *
 * كيف يُحصل على رمز الحالة الحقيقي على Android WebView (JS لا يستطيع):
 *   `chrome://inspect` على حاسوب متصل بالجهاز ← Remote Target ← صفحة التطبيق ←
 *   Network: يُظهر رمز الحالة ونوع المحتوى والحجم وترويسات الطلب لطلب الصورة
 *   الحقيقي (لا لطلب التشخيص). هذا هو الدليل الموثوق الوحيد للرمز على الجهاز،
 *   ويكمل التشخيص بدل أن يدّعي معرفته.
 */

import { describeMediaSource, type MediaSourceKind } from '@/lib/mediaAccess';

/** نتائج التشخيص: كل واحدة تقول ما عُرف فعلاً وما خُفي. */
export type MediaProbeOutcome =
  /** استجابة مقروءة بنوع محتوى صورة. */
  | 'ok'
  /** استجابة مقروءة برمز ≥ 400 (رفض/غياب) — الحالة معروفة. */
  | 'http'
  /** استجابة 2xx بنوع محتوى ليس صورة (صفحة خطأ/تسجيل دخول). */
  | 'not_image'
  /** opaque: وصلت الاستجابة والمتصفح يخفي الحالة — لا يُدّعى رمز. */
  | 'cors_or_opaque'
  /** فشل شبكة/DNS/TLS: لا استجابة إطلاقاً (وليس CORS). */
  | 'network'
  /** تجاوزت المهلة أو أُحبِط الطلب. */
  | 'timeout'
  /** مسار نسبي بلا مضيف: لا يُطلب من المتصفح. */
  | 'not_fetchable';

/** صف تشخيص واحد — كل حقل منه آمن للنشر في سجل أو تقرير. */
export interface MediaProbeEntry {
  kind: MediaSourceKind;
  /** المضيف وحده، أو '' للمسار النسبي. */
  host: string;
  /** المسار بلا استعلام ولا جزء ولا توكن توقيع. */
  path: string;
  /** رمز HTTP إن كان مقروءاً، وإلا null (opaque أو فشل شبكة). */
  status: number | null;
  /** هل قرأ المتصفح الرمز فعلاً؟ false تعني «لا ندّعي معرفة الحالة». */
  statusReadable: boolean;
  contentType: string | null;
  bytes: number | null;
  outcome: MediaProbeOutcome;
}

/** أقصى عدد صفوف محفوظة: تشخيص لا سجل نمو لا نهائي. */
const PROBE_BUFFER_LIMIT = 40;
/** مهلة الطلب: التشخيص لا يعلّق الواجهة. */
const PROBE_TIMEOUT_MS = 8_000;

const probeBuffer: MediaProbeEntry[] = [];
const probedOnce = new Set<string>();

/** مضيف ومسار فقط: يُحذف الاستعلام كله (وفيه التوقيع) والجزء وبيانات الاعتماد. */
export function sanitizeMediaUrlForLog(
  raw: string | null | undefined,
): { host: string; path: string } {
  if (typeof raw !== 'string') return { host: '', path: '' };
  const value = raw.trim();
  if (!value) return { host: '', path: '' };
  // معاينة محلية: لا مضيف ولا مسار يُسجلان (قد يحمل blob معرّفاً محلياً).
  if (/^(?:blob:|data:)/i.test(value)) return { host: '', path: 'local-preview' };
  try {
    const parsed = new URL(value);
    return {
      host: parsed.hostname.toLowerCase(),
      path: parsed.pathname.replace(/\/{2,}/g, '/'),
    };
  } catch {
    return { host: '', path: value.split('?')[0].split('#')[0] };
  }
}

/**
 * تصنيف نتيجة الطلب بلا تخمين: `statusReadable` هي الفاصل بين «عرفنا الرمز»
 * و«أخفاه المتصفح». الاستجابة opaque تُصنَّف `cors_or_opaque` ورمزها يبقى null،
 * والرفض في وضع no-cors فشل شبكة حقيقي لا CORS.
 */
export function classifyProbeResult(input: {
  statusReadable: boolean;
  status: number | null;
  contentType: string | null;
  responseType?: string | null;
  aborted?: boolean;
}): MediaProbeOutcome {
  if (input.aborted) return 'timeout';
  if (!input.statusReadable || input.status === null) {
    const type = (input.responseType ?? '').toLowerCase();
    return type === 'opaque' || type === 'opaqueredirect' ? 'cors_or_opaque' : 'network';
  }
  if (input.status >= 400) return 'http';
  if (input.status >= 200 && input.status < 300) {
    return /^image\//i.test(input.contentType ?? '') ? 'ok' : 'not_image';
  }
  return 'http';
}

/**
 * يطلب الرابط مرة واحدة بشروط الصورة نفسها ويسجّل ما أمكن معرفته.
 * `fetchImpl` و`timeoutMs` قابلان للحقن، فتُختبر كل الحالات بلا شبكة حقيقية.
 */
export async function probeMediaUrl(
  raw: string | null | undefined,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<MediaProbeEntry | null> {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const value = raw.trim();
  const kind = describeMediaSource(value);
  // المعاينة المحلية ليست طلباً: لا تُفحص ولا تُسجل.
  if (kind === 'local') return null;

  const { host, path } = sanitizeMediaUrlForLog(value);
  const target = /^(?:https?:)?\/\//i.test(value)
    ? value.replace(/^\/\//, 'https://')
    : null;

  const base: MediaProbeEntry = {
    kind,
    host,
    path,
    status: null,
    statusReadable: false,
    contentType: null,
    bytes: null,
    outcome: 'network',
  };

  // مسار تخزين بلا مضيف: لا يمكن طلبه من المتصفح؛ يُعلن ذلك بدل نسبة فشل شبكة.
  if (!target) return { ...base, outcome: 'not_fetchable' };

  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) return { ...base, outcome: 'network' };

  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    // نفس شروط <img> بلا crossorigin: no-cors + credentials include.
    const response = await fetchImpl(target, {
      method: 'GET',
      mode: 'no-cors',
      credentials: 'include',
      cache: 'no-store',
      signal: controller?.signal,
    });
    const responseType = String((response as { type?: unknown }).type ?? '');
    // opaque: الرمز والترويسات مخفية — لا يُدّعى أي منهما.
    if (responseType === 'opaque' || responseType === 'opaqueredirect') {
      try {
        await response.body?.cancel();
      } catch {
        // جسم غير قابل للإلغاء: لا يؤثر في نتيجة التشخيص.
      }
      return {
        ...base,
        outcome: classifyProbeResult({
          statusReadable: false,
          status: null,
          contentType: null,
          responseType,
        }),
      };
    }
    // استجابة مقروءة (basic/cors/default): تُقرأ الحالة والنوع والحجم فقط.
    const lengthHeader = response.headers.get('content-length');
    const bytes = lengthHeader && /^\d+$/.test(lengthHeader) ? Number(lengthHeader) : null;
    try {
      await response.body?.cancel();
    } catch {
      // الجسم لا يُقرأ أبداً؛ الإلغاء تحسين فقط.
    }
    const contentType = response.headers.get('content-type');
    const statusReadable = typeof response.status === 'number' && response.status > 0;
    return {
      ...base,
      status: statusReadable ? response.status : null,
      statusReadable,
      contentType,
      bytes,
      outcome: classifyProbeResult({
        statusReadable,
        status: statusReadable ? response.status : null,
        contentType,
        responseType,
      }),
    };
  } catch (error) {
    const aborted = (error as { name?: string } | null)?.name === 'AbortError';
    return {
      ...base,
      outcome: classifyProbeResult({
        statusReadable: false,
        status: null,
        contentType: null,
        aborted,
      }),
    };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/** يضيف صفاً إلى الحلقة المحدودة ويُبقي الأحدث وحده. */
export function recordMediaProbe(entry: MediaProbeEntry): void {
  probeBuffer.push(entry);
  if (probeBuffer.length > PROBE_BUFFER_LIMIT) {
    probeBuffer.splice(0, probeBuffer.length - PROBE_BUFFER_LIMIT);
  }
  exposeProbes();
}

/** القراءة من الحلقة (نسخة، لا المرجع نفسه). */
export function readMediaProbes(): MediaProbeEntry[] {
  return probeBuffer.map(entry => ({ ...entry }));
}

export function clearMediaProbes(): void {
  probeBuffer.length = 0;
  probedOnce.clear();
  exposeProbes();
}

/**
 * يُعرّض الحلقة على `window.__aaniMediaProbes()` في التشغيل، فتُقرأ من تشخيص
 * التطبيق على الجهاز بلا سجل مطوّر. لا تُعرّض شيئاً خارج المتصفح.
 */
function exposeProbes(): void {
  if (typeof window === 'undefined') return;
  try {
    (window as unknown as { __aaniMediaProbes?: () => MediaProbeEntry[] }).__aaniMediaProbes =
      readMediaProbes;
  } catch {
    // نافذة مقفلة/اختبار: لا شيء يُعرَّض.
  }
}

/**
 * تشخيص فشل صورة واحدة: طلب واحد فقط لكل قيمة في الجلسة، ثم تسجيل آمن.
 * لا يرمي ولا ينتظر في مسار العرض — فشل الصورة يبقى فشلاً معروضاً كما هو.
 */
export function probeMediaFailureOnce(raw: string | null | undefined): void {
  if (typeof raw !== 'string' || !raw.trim()) return;
  const key = raw.trim();
  if (probedOnce.has(key)) return;
  probedOnce.add(key);
  void probeMediaUrl(key).then(entry => {
    if (!entry) return;
    recordMediaProbe(entry);
    // سجل واحد لكل رابط فاشل: النتيجة والمضيف والمسار — بلا توقيع ولا رمز.
    console.warn('[media] فشل تحميل صورة', entry);
  });
}
