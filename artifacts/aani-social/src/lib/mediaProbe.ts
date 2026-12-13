/**
 * تشخيص عرض وسائط الآخرين — بلا أسرار وبلا تغيير سلوك العرض.
 *
 * المشكلة المرصودة: صور الحساب الحالي والمنشورات التي ينشرها تظهر وتبقى، بينما
 * صور الملفات والأغلفة والمنشورات التي ينشرها آخرون لا تظهر داخل التطبيق.
 * الفرق البيّن «صورتي مقابل صور غيري» يحتاج دليلاً من الطلب نفسه لا تخميناً:
 * هل الرابط ImageKit عام أو تخزين يحتاج توقيعاً؟ هل الخدمة تردّ 403 (Restricted
 * access) أو 404 أو نوع محتوى غير صورة؟
 *
 * هذه الوحدة تُنتج ذلك الدليل فقط:
 *   - `sanitizeMediaUrlForLog`: المضيف والمسار وحدهما — لا استعلام ولا توقيع
 *     (`ik-s`, `ik-t`, `token`) ولا جزء ولا مستخدم/كلمة مرور.
 *   - `probeMediaUrl`: طلب واحد بلا ذاكرة (`cache: 'no-store'`) مع مهلة، يُسجّل
 *     الحالة ونوع المحتوى وحجمه — **لا يُخزَّن الجسم ولا يُقرأ**.
 *   - `probeMediaFailureOnce`: دالة الواجهة عند فشل `<img>`: طلب واحد لكل رابط
 *     في الجلسة (منع تكرار لا نهائي)، ثم تسجيل صف في حلقة ذاكرة محدودة.
 *   - `readMediaProbes` — تُقرأ من `window.__aaniMediaProbes` في التشغيل.
 *
 * لا تُغيّر أي صلاحية ولا تُصلح شيئاً: التشخيص وحده.
 */

import { describeMediaSource, type MediaSourceKind } from '@/lib/mediaAccess';

/** صف تشخيص واحد — كل حقل منه آمن للنشر في سجل أو تقرير. */
export interface MediaProbeEntry {
  kind: MediaSourceKind;
  /** المضيف وحده (`ik.imagekit.io` أو `x.supabase.co`)، أو '' للمسار النسبي. */
  host: string;
  /** المسار بلا استعلام ولا جزء ولا توكن توقيع. */
  path: string;
  /** حالة HTTP، أو null عند فشل الشبكة قبل أي استجابة. */
  status: number | null;
  /** نوع المحتوى كما أعاده الخادم (بلا جسم). */
  contentType: string | null;
  /** طول الاستجابة بالبايتات إن أُعلن، وإلا null. */
  bytes: number | null;
  /** سبب الفشل المختصر: 'http' أو 'not_image' أو 'network' أو 'timeout'. */
  error: string | null;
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
    // مسار تخزين بلا مضيف (bucket/path): يُحفظ كما هو بلا استعلام.
    return { host: '', path: value.split('?')[0].split('#')[0] };
  }
}

/**
 * تصنيف نتيجة الطلب: هل هي صورة سليمة أم سبب فشل؟
 * `200` بنوع محتوى صورة = سليمة؛ `200` بنوع آخر (HTML صفحة خطأ أو صفحة
 * تسجيل دخول) = ليست صورة؛ `401/403/404` = رفض/غياب؛ `null` = شبكة.
 */
export function classifyProbeResult(
  entry: Pick<MediaProbeEntry, 'status' | 'contentType' | 'error'>,
): 'ok' | 'http' | 'not_image' | 'network' | 'timeout' {
  if (entry.error === 'timeout') return 'timeout';
  if (entry.error === 'network' || entry.status === null) return 'network';
  if (entry.status >= 400) return 'http';
  if (entry.status >= 200 && entry.status < 300) {
    return /^image\//i.test(entry.contentType ?? '') ? 'ok' : 'not_image';
  }
  return 'http';
}

/**
 * يطلب الرابط مرة واحدة بلا ذاكرة ويسجّل الحالة والنوع والحجم — بلا قراءة الجسم.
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
  // مسار تخزين بلا مضيف لا يمكن طلبه من المتصفح: يُسجل التصنيف وحده.
  if (!target) {
    return { kind, host, path, status: null, contentType: null, bytes: null, error: 'network' };
  }

  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) {
    return { kind, host, path, status: null, contentType: null, bytes: null, error: 'network' };
  }

  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetchImpl(target, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      signal: controller?.signal,
    });
    const lengthHeader = response.headers.get('content-length');
    const bytes = lengthHeader && /^\d+$/.test(lengthHeader) ? Number(lengthHeader) : null;
    // الجسم لا يُقرأ: تُلغى القراءة حتى لا يُحمَّل الملف في الذاكرة.
    try {
      await response.body?.cancel();
    } catch {
      // جسم غير قابل للإلغاء: يُترك للمتصفح ولا يؤثر في التشخيص.
    }
    const entry: MediaProbeEntry = {
      kind,
      host,
      path,
      status: response.status,
      contentType: response.headers.get('content-type'),
      bytes,
      error: response.status >= 400 ? 'http' : null,
    };
    if (classifyProbeResult(entry) === 'not_image') entry.error = 'not_image';
    return entry;
  } catch (error) {
    const aborted = (error as { name?: string } | null)?.name === 'AbortError';
    return {
      kind,
      host,
      path,
      status: null,
      contentType: null,
      bytes: null,
      error: aborted ? 'timeout' : 'network',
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
    // سجل واحد لكل رابط فاشل: تصنيف ومضيف ومسار وحالة ونوع — بلا توقيع.
    console.warn('[media] فشل تحميل صورة', entry);
  });
}
