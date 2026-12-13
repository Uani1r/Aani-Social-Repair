/**
 * تشخيص عرض وسائط الآخرين — بلا أسرار، وبلا ادّعاء نتيجة لا تُعرف.
 *
 * المشكلة المرصودة: صور الحساب الحالي والمنشورات التي ينشرها تُعرض وتبقى، بينما
 * صور الملفات والأغلفة والمنشورات التي ينشرها آخرون لا تُعرض داخل التطبيق.
 *
 * حدود التشخيص قبل أي نتيجة (تُقرأ مع كل صف):
 *   - `fetch` **ليس** طلب `<img>` نفسه. يتقاربان (no-cors + credentials
 *     include) لكن الصورة تُحمَّل بذاكرة المتصفح وبمعالجة الصور في المحرّك، ولا
 *     يمرّ `fetch` فيها. لذلك نتيجة التشخيص لا تُستخدم وحدها للحكم على سبب فشل
 *     الصورة، والمرجع عند الحاجة إلى رمز الحالة وترويسات الطلب هو **طلب الصورة
 *     الحقيقي** في Network عبر `chrome://inspect` على Android WebView:
 *     حاسوب متصل بالجهاز ← Remote Target ← صفحة التطبيق ← Network.
 *   - لا تُغيَّر شروط تحميل الصور أو المصادقة لأجل أن ينجح التشخيص: يقرأ
 *     التشخيص شروط الصورة كما هي، ويُسجَّل فشله كما هو.
 *
 * قواعد التصنيف:
 *   1. الطلب بنفس شروط الصورة: `mode: 'no-cors'` و`credentials: 'include'`
 *      و`cache: 'no-store'` (طلب طازج لا نسخة الصورة من الذاكرة). في no-cors
 *      لا يفشل الطلب بسبب CORS، فالاستجابة إمّا opaque أو مقروءة.
 *   2. استجابة opaque: الحالة والترويسات مخفية ⇒ `cors_or_opaque` مع
 *      `statusReadable=false` و`status=null`؛ لا يُدّعى رمز.
 *   3. رفض fetch لا يُصنَّف «شبكة مؤكدة»: قد يكون CSP أو سياسة محتوى/شبكة
 *      تمنع الطلب أو انقطاعاً حقيقياً، ولا يُميّزها JS ⇒
 *      `blocked_or_unreachable` وحده، بلا نسبة السبب إلى DNS/TLS/الشبكة.
 *   4. المهلة (`AbortError`) تُصنَّف `timeout` مستقلة.
 *   5. المسار النسبي يُحلّ على عنوان التطبيق الحالي (`window.location.href`)
 *      بـ`new URL(value, base)`، ويُطلب مطلقاً. `blob:`/`data:` والمخططات غير
 *      المدعومة لا تُطلب ⇒ `unsupported`.
 *   6. الجسم لا يُقرأ (يُلغى)، والتوقيع/التوكن لا يُسجَّلان، وطلب واحد لكل
 *      رابط فاشل، وحلقة ذاكرة محدودة (40) تُقرأ من `window.__aaniMediaProbes()`.
 */

import { describeMediaSource, type MediaSourceKind } from '@/lib/mediaAccess';

/** نتائج التشخيص: كل واحدة تقول ما عُرف فعلاً وما لم يُعرف. */
export type MediaProbeOutcome =
  /** استجابة مقروءة بنوع محتوى صورة. */
  | 'ok'
  /** استجابة مقروءة برمز ≥ 400 (رفض/غياب) — الحالة معروفة. */
  | 'http'
  /** استجابة 2xx بنوع محتوى ليس صورة (صفحة خطأ/تسجيل دخول). */
  | 'not_image'
  /** opaque: وصلت الاستجابة والمتصفح يخفي الحالة — لا يُدّعى رمز. */
  | 'cors_or_opaque'
  /** رفض الطلب: CSP أو سياسة أو شبكة — لا يمكن التمييز بينها من JS. */
  | 'blocked_or_unreachable'
  /** تجاوزت المهلة أو أُحبِط الطلب. */
  | 'timeout'
  /** مخطط غير مدعوم (`blob:`/`data:`/غير http) أو مسار بلا عنوان أساس. */
  | 'unsupported';

/** صف تشخيص واحد — كل حقل منه آمن للنشر في سجل أو تقرير. */
export interface MediaProbeEntry {
  kind: MediaSourceKind;
  /** المضيف وحده، أو '' إن لم يُحلّ العنوان. */
  host: string;
  /** المسار بلا استعلام ولا جزء ولا توكن توقيع. */
  path: string;
  /** رمز HTTP إن كان مقروءاً فعلاً، وإلا null. */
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
 * عنوان الطلب: مطلق أو نسبي يُحلّ على عنوان التطبيق، أو غير مدعوم.
 * لا يُطلب `blob:`/`data:`، ولا مخطط آخر غير http/https.
 */
export function resolveProbeTarget(
  raw: string | null | undefined,
  baseUrl?: string | null,
): { kind: 'absolute' | 'relative' | 'unsupported'; url: string | null } {
  if (typeof raw !== 'string') return { kind: 'unsupported', url: null };
  const value = raw.trim();
  if (!value) return { kind: 'unsupported', url: null };
  if (/^(?:blob:|data:)/i.test(value)) return { kind: 'unsupported', url: null };
  // مطلق http(s)، ومنه `//host/path` الذي يُكمَل بـhttps.
  if (/^https?:\/\//i.test(value)) return { kind: 'absolute', url: value };
  if (/^\/\//.test(value)) return { kind: 'absolute', url: `https:${value}` };
  // مخطط آخر (ftp:/file:/chrome-extension:…) لا يُطلب من المتصفح هنا.
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return { kind: 'unsupported', url: null };
  const base = typeof baseUrl === 'string' ? baseUrl.trim() : '';
  if (!base) return { kind: 'relative', url: null };
  try {
    const resolved = new URL(value, base);
    if (!/^https?:$/i.test(resolved.protocol)) return { kind: 'unsupported', url: null };
    return { kind: 'relative', url: resolved.toString() };
  } catch {
    return { kind: 'relative', url: null };
  }
}

/**
 * تصنيف النتيجة بلا تخمين:
 *   - رفض بلا استجابة ليس «شبكة مؤكدة»: `blocked_or_unreachable`.
 *   - opaque ليست رفضاً: `cors_or_opaque` بلا رمز.
 *   - الرمز يُقرأ فقط إذا كان مقروءاً فعلاً.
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
    return type === 'opaque' || type === 'opaqueredirect' ? 'cors_or_opaque' : 'blocked_or_unreachable';
  }
  if (input.status >= 400) return 'http';
  if (input.status >= 200 && input.status < 300) {
    return /^image\//i.test(input.contentType ?? '') ? 'ok' : 'not_image';
  }
  return 'http';
}

/**
 * يطلب قيمة وسائط مرة واحدة بشروط الصورة ويسجّل ما أمكن معرفته فقط.
 * `fetchImpl` و`baseUrl` و`timeoutMs` قابلة للحقن، فتُختبر كل الحالات بلا شبكة.
 */
export async function probeMediaUrl(
  raw: string | null | undefined,
  options: {
    fetchImpl?: typeof fetch;
    baseUrl?: string | null;
    timeoutMs?: number;
  } = {},
): Promise<MediaProbeEntry | null> {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const value = raw.trim();
  const kind = describeMediaSource(value);
  // المعاينة المحلية ليست طلباً: لا تُفحص ولا تُسجل.
  if (kind === 'local') return null;

  const baseUrl = options.baseUrl
    ?? (typeof window !== 'undefined' ? window.location?.href ?? null : null);
  const target = resolveProbeTarget(value, baseUrl);
  const { host, path } = sanitizeMediaUrlForLog(target.url ?? value);

  const base: MediaProbeEntry = {
    kind,
    host,
    path,
    status: null,
    statusReadable: false,
    contentType: null,
    bytes: null,
    outcome: 'unsupported',
  };

  // مخطط غير مدعوم أو مسار نسبي بلا أساس: لا طلب ولا نسبة فشل شبكة.
  if (!target.url) return base;

  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) return { ...base, outcome: 'blocked_or_unreachable' };

  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    // أقرب ما يمكن إلى <img> بلا crossorigin: no-cors + credentials include.
    // لا يعادل طلب الصورة تماماً (لا ذاكرة صور ولا مسار معالجة الصور).
    const response = await fetchImpl(target.url, {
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
    // استجابة مقروءة: تُقرأ الحالة والنوع والحجم فقط، ولا يُقرأ الجسم.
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
    // لا يُنسب الرفض إلى DNS/TLS/الشبكة: قد يكون CSP أو سياسة محتوى.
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
 * `options` للاختبار وحده (حقن fetch أو أساس نسبي)؛ الافتراضي بلا تغيير.
 */
export function probeMediaFailureOnce(
  raw: string | null | undefined,
  options: { fetchImpl?: typeof fetch; baseUrl?: string | null } = {},
): void {
  if (typeof raw !== 'string' || !raw.trim()) return;
  const key = raw.trim();
  if (probedOnce.has(key)) return;
  probedOnce.add(key);
  void probeMediaUrl(key, options).then(entry => {
    if (!entry) return;
    recordMediaProbe(entry);
    // سجل واحد لكل رابط فاشل: النتيجة والمضيف والمسار — بلا توقيع ولا رمز.
    console.warn('[media] فشل تحميل صورة', entry);
  });
}
