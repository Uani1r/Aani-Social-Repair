/**
 * وصول موحّد إلى وسائط التخزين و ImageKit: قيمة مخزّنة → رابط قابل للعرض.
 *
 * نوعان من الوسائط في هذا المشروع:
 *   1. ImageKit (كل الرفع الحالي): الرابط عام بطبيعته. توقيعه لا يفيد إلا إذا
 *      كانت الملفات مضبوطة على Restricted access أو رُفعت بـ isPrivateFile.
 *   2. Supabase Storage (الصفوف القديمة): bucket عام، فرابط /object/public/
 *      يفتح الملف لأي شخص يعرفه. الحماية تحتاج bucket خاصاً + روابط موقّعة.
 *
 * هذه الوحدة:
 *   - صور ImageKit تُعرض **برابط موقّع صالح**، والتوقيع يأتي من الخادم
 *     (`/api/media/imagekit-sign`) بعد فحص الجلسة وحق المشاهد. التوقيع المخزَّن
 *     في القاعدة (`ik-t`/`ik-s`) ينتهي بعد ساعة، فتُعرض الصورة برابط منتهٍ
 *     مكسورةً (403 من ImageKit) — لذلك:
 *       * توقيع مخزَّن سليم ⇒ يُستخدم بلا أي طلب.
 *       * توقيع مخزَّن غائب أو منتهٍ/يقارب الانتهاء ⇒ يُطلب توقيع جديد.
 *       * فشل الطلب في الوضع الصارم (`VITE_IMAGEKIT_SIGNED_URLS=true`) ⇒ null:
 *         لا يُعرض شيء ولا يُطلب الملف بلا توقيع. وخارجه ⇒ يبقى الرابط المخزَّن
 *         كما هو (أفضل جهد) فلا تتعطّل صورة كانت تعمل.
 *   - فيديو ImageKit: **لا يُوقَّع افتراضياً** — الفيديو يُخدم بلا توقيع على
 *     هذا الحساب (يُقاس بالطلب الفعلي)، فلا يُضاف طلب بلا داعي. لكن إذا فشل
 *     تحميل الفيديو فعلاً فـ`forgetMediaFailure` يطلب توقيعاً جديداً من الخادم
 *     بدل إعادة الرابط الفاشل نفسه، ثم يُستخدم الموقّع المحفوظ في الطلبات التالية.
 *   - مسار تخزين أو رابط Supabase: رابط موقّع فقط. bucket الوسائط خاص
 *     (20271210000000)، فرابط /object/public/ القديم لا يُخدم أصلاً؛ وفشل
 *     التوقيع يعني null: لا يُعرض رابط عام ولا يُطلب الملف بلا صلاحية.
 *   - blob:/data:/أي مضيف آخر: يُعاد كما هو بلا أي طلب شبكة.
 */

import { useEffect, useState } from 'react';

import { storageBucket, supabase, supabaseConfigured } from '@/lib/supabase';
import { resolveApiUrl } from '@/lib/apiBase';
import {
  apiHostForDiagnostic,
  classifyMediaSignerOutcome,
  createMediaSignDiagnostic,
  logMediaSignDiagnostic,
  logMediaSignWarning,
  rememberMediaSignFacts,
  type MediaSignOutcome,
} from '@/lib/mediaSignDiagnostics';
import {
  isStableMediaSignFailure,
  readSafeServerErrorCode,
} from '@/lib/mediaSignOperational';

/** مدة صلاحية الرابط الموقّع بالثواني. */
const SIGNED_URL_TTL_SECONDS = 60 * 60;
/** تجديد قبل الانتهاء بهامش حتى لا ينتهي الرابط أثناء العرض. */
const SIGNED_URL_REFRESH_MARGIN_MS = 5 * 60 * 1000;
/**
 * تهدئة بعد فشل الصلاحية (401/403): لا يُعاد الطلب لنفس المسار قبل انقضائها،
 * فلا تتحول صورة ممنوعة واحدة إلى سيل من 403 مع كل إعادة رسم.
 */
const SIGN_FAILURE_BACKOFF_MS = 30 * 1000;
/**
 * تهدئة بعد فشل مؤقت استُنفدت محاولاته (شبكة/مهلة/5xx): أقصر بكثير، فبدء
 * بارد واحد للخدمة لا يترك الصورة مكسورة نصف دقيقة.
 */
const TRANSIENT_FAILURE_BACKOFF_MS = 5 * 1000;
/**
 * مهلات إعادة المحاولة التلقائية للفشل المؤقت. عدد المهلات = عدد المحاولات
 * الإضافية: محاولة أولى + محاولتان (بدء بارد للـAPI يحتاج أكثر من محاولة).
 */
const SIGN_RETRY_DELAYS_MS = [400, 1500] as const;

/** خطة إعادة المحاولة بعد فشل توقيع أو تحميل رابط. */
export type MediaSignRetryPlan =
  /** فشل مؤقت ومحاولة أخرى متاحة: يُعاد بعد `delayMs`. */
  | { action: 'retry'; delayMs: number }
  /** يُتوقف ويُحفظ الفشل حتى `backoffMs` (صلاحية أو استنفاد المحاولات). */
  | { action: 'stop'; backoffMs: number };

/**
 * هل الفشل مؤقت (شبكة أو مهلة أو 408/429/5xx)؟ فشل الصلاحية (401/403 أو
 * 400 طلب غير صالح) ليس مؤقتاً ولا يُعاد.
 *
 * `null` تعني فشل شبكة بلا استجابة (Render في بدء بارد، أو انقطاع).
 */
export function isTransientMediaFailure(status: number | null | undefined): boolean {
  if (status === null || status === undefined) return true;
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

/**
 * خطة إعادة المحاولة: الفشل المؤقت يُعاد تلقائياً بمهلة قصيرة حتى تنفد
 * المهلات، ثم يُحفظ 5 ثوان؛ وفشل الصلاحية يُحفظ 30 ثانية بلا إعادة.
 * دالة نقية بلا شبكة ولا وقت حقيقي، فتُختبر مباشرة.
 */
export function mediaSignRetryPlan(
  status: number | null | undefined,
  attempt: number,
): MediaSignRetryPlan {
  const index = Number.isFinite(attempt) && attempt >= 0 ? Math.trunc(attempt) : 0;
  if (isTransientMediaFailure(status) && index < SIGN_RETRY_DELAYS_MS.length) {
    return { action: 'retry', delayMs: SIGN_RETRY_DELAYS_MS[index] };
  }
  return {
    action: 'stop',
    backoffMs: isTransientMediaFailure(status) ? TRANSIENT_FAILURE_BACKOFF_MS : SIGN_FAILURE_BACKOFF_MS,
  };
}

/** أكبر مهلة يقبلها `setTimeout` (لا مهلة أطول منها). */
const MAX_TIMER_DELAY_MS = 2_147_483_647;

/**
 * مهلة تجديد الرابط الموقّع: قبل انتهائه بهامش `leadMs`.
 * `null` تعني «لا تجديد» (رابط بلا صلاحية مثل رابط ImageKit العام أو رابط خارجي)،
 * والقيمة 0 تعني «انتهى أو قارب» فيُجدَّد الآن. دالة نقية تُختبر بلا وقت حقيقي.
 */
export function nextSignedUrlRefreshDelayMs(
  expiresAt: number | null | undefined,
  now = Date.now(),
  leadMs = SIGNED_URL_REFRESH_MARGIN_MS,
): number | null {
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return null;
  const delay = expiresAt - leadMs - now;
  if (!Number.isFinite(delay)) return null;
  return Math.min(Math.max(0, Math.trunc(delay)), MAX_TIMER_DELAY_MS);
}

/**
 * هل الرفض رفض صلاحية (401/403)؟ 404 أو 400 أو 5xx ليست رفض صلاحية،
 * فلا تُجرَّب معها إعادة الجلسة: خطأ حقيقي يُحترم ولا يُتجاوز.
 */
export function isMediaAuthorizationRefusal(status: number | null | undefined): boolean {
  return status === 401 || status === 403;
}

/**
 * هل تُجرَّب إعادة الجلسة لهذا الرفض؟ مرة واحدة فقط، وفي المحاولة الأولى
 * وحدها — فلا حلقة تجديد ولا تجديد متكرر لنفس الرابط.
 */
export function shouldRefreshSessionForRefusal(
  status: number | null | undefined,
  attempt: number,
  alreadyRefreshed: boolean,
): boolean {
  if (alreadyRefreshed) return false;
  if (!isMediaAuthorizationRefusal(status)) return false;
  return Number.isFinite(attempt) && Math.trunc(attempt) === 0;
}

/**
 * إعادة جلسة واحدة عبر آلية المشروع (`supabase.auth.refreshSession`).
 * تُعيد الرمز الجديد إن تغيّر فعلاً، وإلا '' — فتبقى الصلاحية الحقيقية مرفوضة
 * كما هي بلا محاولة ثانية ولا تجاوز.
 */
async function refreshSessionToken(previousToken: string): Promise<string> {
  try {
    const { data, error } = await supabase.auth.refreshSession();
    if (error) return '';
    const token = data.session?.access_token ?? '';
    return token && token !== previousToken ? token : '';
  } catch {
    return '';
  }
}

/** انتظار المهلة القصيرة قبل إعادة المحاولة (لا يمنع الواجهة). */
function waitBeforeRetry(ms: number): Promise<void> {
  return new Promise<void>(resolve => {
    setTimeout(resolve, ms);
  });
}

/** مهلة طلب توقيع ImageKit الواحد: أطول من استجابة معتادة، وأقصر من انتظار أبدي. */
export const IMAGEKIT_SIGN_TIMEOUT_MS = 8_000;

/**
 * مهلة طلب التوقيع قابلة للضبط في الاختبار وحده: تُقرأ عند كل محاولة، فاختبار
 * طلب معلّق فعلاً لا يحتاج انتظار 8 ثوانٍ حقيقية.
 */
export const imageKitSignTimeoutMs = { value: IMAGEKIT_SIGN_TIMEOUT_MS };

/**
 * طلب fetch بمهلة: يُلغى الطلب الفعلي عبر `AbortController` عند انتهاء المهلة،
 * ويُحلّ الوعد المنتظر بالفشل حينها حتى لو لم يستجب الخادم أبداً — فلا يبقى
 * `resolveMediaUrl` معلقاً إلى أجل غير محدد. مؤقّت المهلة يُمسح دائماً.
 */
export function fetchWithTimeout<T = Response>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  consumeResponse?: (response: Response) => T | Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const request = Promise.resolve()
    .then(() => fetch(url, { ...init, signal: controller.signal }))
    .then(response => consumeResponse ? consumeResponse(response) : response as unknown as T);
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`media sign request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  return Promise.race([request, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/** مهلة طلب رابط التخزين الموقّع الواحد: أطول من استجابة معتادة، وأقصر من انتظار أبدي. */
export const STORAGE_SIGN_TIMEOUT_MS = 8_000;

/**
 * مهلة طلب التخزين قابلة للضبط في الاختبار وحده: تُقرأ عند كل محاولة، فاختبار
 * طلب معلّق فعلاً لا يحتاج انتظار 8 ثوانٍ حقيقية.
 */
export const storageSignTimeoutMs = { value: STORAGE_SIGN_TIMEOUT_MS };

/**
 * وعد بمهلة لطلب لا يقبل `AbortController` (مثل `createSignedUrl` في Supabase
 * Storage): عند انتهاء المهلة يُرفض الوعد المنتظر بالفشل فلا يبقى `resolveMediaUrl`
 * معلقاً إلى أجل غير محدد، ونتيجة الطلب المتأخرة بعدها يتجاهلها `Promise.race`
 * فلا تكتب في `urlCache` ولا تمسّ طلباً أحدث. مؤقّت المهلة يُمسح دائماً عند
 * انتهاء المهلة أو وصول النتيجة.
 *
 * ولا يُستدعى `unref` على المؤقّت: وعد معلّق بلا أي مقبض آخر (اختبار أو أمر)
 * يُنهي عملية Node قبل انتهاء المهلة فتظهر الاختبارات «ملغاة» بدل أن تُحسم —
 * مثل مؤقّت `fetchWithTimeout` نفسه.
 */
export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/**
 * توقيع روابط ImageKit لا يُفعَّل افتراضياً: بدون Restricted access على حساب
 * ImageKit يبقى الرابط العادي صالحاً ويصبح التوقيع بلا فائدة.
 * راجع docs/PRIVATE_MEDIA_AR.md لخطوات التفعيل.
 */
const IMAGEKIT_SIGNING_ENABLED = ((): boolean => {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    return String(env?.VITE_IMAGEKIT_SIGNED_URLS || '').toLowerCase() === 'true';
  } catch {
    return false;
  }
})();

/** هل التوقيع الإلزامي مفعّل في هذه النسخة؟ (للواجهة والتشخيص) */
export function isImageKitSigningEnabled(): boolean {
  return IMAGEKIT_SIGNING_ENABLED;
}

/**
 * هل تُرفع الملفات الجديدة كخاصة (isPrivateFile)؟
 *
 * لا يُفعَّل إلا مع التوقيع الإلزامي: ملف خاص بلا توقيع في الواجهة = ملف لا
 * يُعرض أبداً. تفعيله منفرداً خطأ إعداد، لذلك يُشترط الاثنان معاً.
 */
const IMAGEKIT_PRIVATE_UPLOADS = ((): boolean => {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    return String(env?.VITE_IMAGEKIT_PRIVATE_UPLOADS || '').toLowerCase() === 'true';
  } catch {
    return false;
  }
})();

export function isImageKitPrivateUploadEnabled(): boolean {
  return IMAGEKIT_SIGNING_ENABLED && IMAGEKIT_PRIVATE_UPLOADS;
}

type CacheEntry = { url: string; expiresAt: number | null };

const urlCache = new Map<string, CacheEntry>();
const pendingRequests = new Map<string, Promise<string | null>>();
/** طلبات توقيع ImageKit الجارية، مفتاحها المسار — تمنع تكرار الطلب نفسه. */
const pendingImageKitRequests = new Map<string, Promise<string | null>>();
/**
 * مسارات ImageKit ذات توقيع مخزَّن سليم فشل تحميل صورتها: يُجبر الطلب التالي
 * على توقيع جديد من الخادم مرة واحدة، لأن إعادة الرابط الصالح نفسه لا تغيّر
 * `src` فلا يعيد المتصفح تحميل `<img>` الفاشل.
 */
const forcedImageKitResigns = new Set<string>();
/** مسارات فشل توقيعها مؤخراً → الوقت الذي ينتهي فيه التهدئة (ms). */
const signFailures = new Map<string, number>();
/** مؤقت تجديد كل رابط موقّع، مفتاحه مسار التخزين أو مسار ImageKit. */
const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();
/**
 * رقم جيل الوسائط: يتغيّر عند انتهاء رابط موقّع، أو تجديد الجلسة، أو العودة إلى
 * التطبيق. كل عرض مشترك يُعيد التقييم عند تغيّره، والنتائج القديمة لا تستبدل
 * أحدث منها لأن الطلب في الذاكرة واحد لكل مفتاح.
 */
let mediaGeneration = 0;
const generationListeners = new Set<() => void>();

function bumpMediaGeneration(): void {
  mediaGeneration += 1;
  for (const listener of [...generationListeners]) listener();
}

function clearRefreshTimer(key: string): void {
  const timer = refreshTimers.get(key);
  if (timer === undefined) return;
  clearTimeout(timer);
  refreshTimers.delete(key);
}

/**
 * يجدول تجديد رابط موقّع قبل انتهائه بهامش، مرة واحدة لكل مفتاح: المؤقت القديم
 * يُلغى أولاً فلا تجديدان لنفس الرابط. عند الحلول يُمسح المدخل ويُرفع الجيل
 * فيُعيد كل عرض مركّب طلب رابط جديداً (والرابط القديم لا يُستخدم بعد انتهائه).
 */
function scheduleSignedUrlRefresh(key: string, expiresAt: number | null): void {
  clearRefreshTimer(key);
  const delay = nextSignedUrlRefreshDelayMs(expiresAt);
  if (delay === null || typeof setTimeout !== 'function') return;
  const timer = setTimeout(() => {
    refreshTimers.delete(key);
    const entry = urlCache.get(key);
    // مدخل أحدث (رابط جديد) لا يُمسّ: التجديد لصاحب هذا الوقت وحده.
    if (!entry || entry.expiresAt !== expiresAt) return;
    urlCache.delete(key);
    bumpMediaGeneration();
  }, delay);
  // لا يُبقي المؤقت عملية Node حيّة (اختبارات أو أوامر).
  const unref = (timer as unknown as { unref?: () => void }).unref;
  if (typeof unref === 'function') unref.call(timer);
  refreshTimers.set(key, timer);
}

/**
 * يمسح الروابط الموقّعة التي انتهت أو قاربت الانتهاء وحدها، ويترك كل رابط
 * سليم ورابط غير موقّع كما هو — فلا تُعاد تحميل صور سليمة بلا حاجة.
 * يُعيد عدد ما مُسح (0 يعني لا شيء يستحق التجديد).
 */
function invalidateExpiringSignedUrls(now = Date.now()): number {
  let removed = 0;
  for (const [key, entry] of [...urlCache]) {
    if (entry.expiresAt === null) continue;
    if (entry.expiresAt - SIGNED_URL_REFRESH_MARGIN_MS > now) continue;
    urlCache.delete(key);
    clearRefreshTimer(key);
    removed += 1;
  }
  return removed;
}

/** مشتركو الجيل: كل عرض مشترك مسجّل مرة واحدة، والمستمعات تُنظَّف عند الإزالة. */
let watcherRefs = 0;
let detachWatcher: (() => void) | null = null;

/**
 * يراقب تجديد الجلسة والعودة إلى التطبيق مرة واحدة لكل التطبيق (عدّاد مراجع).
 *
 * - `TOKEN_REFRESHED` (يصل عند الاستئناف على iOS وعند تجديد الرمز): تُلغى أقفال
 *   الفشل، وتُجدَّد الروابط المنتهية وحدها، ويُرفع الجيل فيُعيد كل عرض التقييم.
 *   الروابط السليمة تبقى في الذاكرة فتُعاد كما هي بلا طلب شبكة ولا تحميل ثانٍ.
 * - `visibilitychange` عند العودة: نفس المعالجة (WebView في الخلفية يجمّد المؤقتات).
 */
function attachMediaRefreshWatcher(): () => void {
  watcherRefs += 1;
  if (!detachWatcher) {
    const cleanups: Array<() => void> = [];
    try {
      const { data } = supabase.auth.onAuthStateChange(event => {
        if (event !== 'TOKEN_REFRESHED') return;
        signFailures.clear();
        invalidateExpiringSignedUrls();
        bumpMediaGeneration();
      });
      cleanups.push(() => data.subscription.unsubscribe());
    } catch {
      // بلا مستمع مصادقة: يبقى التجديد بالمؤقت والعودة كما هو.
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      const onVisibilityChange = () => {
        if (document.visibilityState && document.visibilityState !== 'visible') return;
        invalidateExpiringSignedUrls();
        bumpMediaGeneration();
      };
      document.addEventListener('visibilitychange', onVisibilityChange);
      cleanups.push(() => document.removeEventListener('visibilitychange', onVisibilityChange));
    }
    detachWatcher = () => {
      for (const cleanup of cleanups) cleanup();
      detachWatcher = null;
    };
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    watcherRefs -= 1;
    if (watcherRefs <= 0 && detachWatcher) detachWatcher();
  };
}

/**
 * رقم جيل الوسائط في React: يتغيّر عند تجديد رابط أو جلسة أو عودة للتطبيق،
 * فتُعيد كل صور الوسائط التقييم (من الذاكرة عند سلامة الرابط).
 */
export function useMediaGeneration(): number {
  const [generation, setGeneration] = useState(mediaGeneration);
  useEffect(() => {
    let active = true;
    setGeneration(mediaGeneration);
    const release = attachMediaRefreshWatcher();
    const listener = () => {
      if (active) setGeneration(mediaGeneration);
    };
    generationListeners.add(listener);
    return () => {
      active = false;
      generationListeners.delete(listener);
      release();
    };
  }, []);
  return generation;
}

const STORAGE_PUBLIC_PATH = /\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/(.+)$/;
const IMAGEKIT_HOST = /(^|\.)ik\.imagekit\.io$/i;

/** يستخرج (bucket, path) من قيمة مخزّنة في قاعدة البيانات، أو null لغير التخزين. */
export function parseStorageRef(raw: string | null | undefined): { bucket: string; path: string } | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;

  if (/^(?:https?:)?\/\//i.test(value) || /^(?:blob:|data:)/i.test(value)) {
    const match = value.match(STORAGE_PUBLIC_PATH);
    if (!match) return null;
    try {
      return { bucket: decodeURIComponent(match[1]), path: decodeURIComponent(match[2]) };
    } catch {
      return { bucket: match[1], path: match[2] };
    }
  }

  let objectPath = value;
  const bucketPrefix = `${storageBucket}/`;
  if (objectPath.startsWith(bucketPrefix)) objectPath = objectPath.slice(bucketPrefix.length);
  objectPath = objectPath.replace(/^\/+/, '').split('?')[0].split('#')[0];
  return objectPath ? { bucket: storageBucket, path: objectPath } : null;
}

/**
 * مسار ImageKit الكامل (بلا استعلام/جزء)، مع معرّف الحساب كما في الرابط المخزّن.
 *
 *   https://ik.imagekit.io/abc/u1/a b.jpg?tr=q-auto  →  /abc/u1/a%20b.jpg
 *
 * إبقاء معرّف الحساب يجعل المقارنة مع القيمة المخزّنة في قاعدة البيانات دقيقة
 * (نفس الشكل بعد تطبيع المسار)، والخادم هو من يحذف الـendpoint قبل التوقيع.
 */
export function parseImageKitPath(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!/^https?:\/\//i.test(value)) return null;

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (!IMAGEKIT_HOST.test(parsed.hostname)) return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) return null;

  const encoded = segments.map(segment => {
    try {
      return encodeURIComponent(decodeURIComponent(segment));
    } catch {
      return encodeURIComponent(segment);
    }
  });

  return `/${encoded.join('/')}`;
}

/** امتداد ملف فيديو في مسار ImageKit: لا يُوقَّع ولا يُطلب له توقيع. */
const IMAGEKIT_VIDEO_FILE = /\.(mp4|m4v|mov|webm|mkv|avi|ogv|3gp|m2ts)$/i;

/**
 * حالة توقيع رابط ImageKit محسوبة من الرابط المخزَّن **بلا شبكة ولا طلب**:
 *
 *   - `video`   ملف فيديو: يُخدم بلا توقيع على هذا الحساب، ولا يُوقَّع أبداً.
 *   - `missing` لا توقيع صالح في الرابط: غائب، أو فارغ، أو شكله مشوّه — `ik-t`
 *               ليس عدداً موجباً آمناً أو `ik-s` ليس 40 خانة hex. **وجود `ik-t`
 *               مستقبلي وحده لا يعني توقيعاً سليماً**: توقيع ناقص أو مشوّه يُصنَّف
 *               غائباً فيدخل مسار التجديد بدل عرضه على أنه صالح (التحقق التشفيري
 *               من HMAC يبقى مسؤولية الخادم؛ هذا التصنيف شكل فقط).
 *   - `expired` التوقيعان سليمان لكنهما انتهيا أو يقاربان الانتهاء بهامش التجديد:
 *               طلبها مكسور.
 *   - `valid`   توقيعان سليمان بعيدان عن الانتهاء: يُعرض كما هو بلا طلب جديد.
 *
 * يُقرأ `ik-t`/`ik-s` من query parameters بـ`URLSearchParams` لا بفحص نصي جزئي.
 * `null` لغير روابط ImageKit (تخزين أو رابط خارجي أو محلي): لا حالة توقيع.
 */
export type ImageKitSignatureState = 'video' | 'missing' | 'expired' | 'valid';

/** شكل توقيع ImageKit: 40 خانة hex بالضبط (أحرف كبيرة أو صغيرة). */
const IMAGEKIT_SIGNATURE_HEX = /^[a-f0-9]{40}$/i;

export function imageKitSignatureState(
  raw: string | null | undefined,
  now = Date.now(),
): ImageKitSignatureState | null {
  const path = parseImageKitPath(raw);
  if (!path) return null;
  if (IMAGEKIT_VIDEO_FILE.test(path)) return 'video';

  let rawTimestamp: string | null;
  let signature: string | null;
  try {
    const params = new URL(String(raw).trim()).searchParams;
    rawTimestamp = params.get('ik-t');
    signature = params.get('ik-s');
  } catch {
    return 'missing';
  }

  // ik-t: موجود، رقمي صحيح، موجب، وضمن نطاق safe integer.
  const timestamp =
    rawTimestamp !== null && /^\d+$/.test(rawTimestamp) ? Number(rawTimestamp) : Number.NaN;
  const validTimestamp = Number.isSafeInteger(timestamp) && timestamp > 0;
  // ik-s: موجود وغير فارغ، 40 خانة hex بالضبط.
  const validSignature = typeof signature === 'string' && IMAGEKIT_SIGNATURE_HEX.test(signature);

  // أي شرط ناقص ⇒ غائب، حتى لو كان ik-t مستقبلياً.
  if (!validTimestamp || !validSignature) return 'missing';

  // بعد التحقق من الاثنين: هامش التجديد نفسه — توقيع يقارب الانتهاء لا يُستخدم
  // فلا ينتهي أثناء العرض.
  return timestamp * 1000 - SIGNED_URL_REFRESH_MARGIN_MS <= now ? 'expired' : 'valid';
}

/**
 * الرابط المخزَّن بلا توقيع مؤقت (`ik-t`/`ik-s`) مع الحفاظ على بقية الاستعلام
 * وعلى المقاطع (`#ar=` بيانات معاينة يقرأها المشغّل).
 *
 * يُستعمل عند الرفع: تخزين توقيع ينتهي بعد ساعة يجعل الصفّ مكسوراً بعدها،
 * والتوقيع يُطلب عند العرض (`resolveMediaUrl`). وغير روابط ImageKit تُعاد كما هي.
 */
export function stripImageKitSignature(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  if (!parseImageKitPath(value)) return value;

  try {
    const parsed = new URL(value);
    // بلا توقيع: القيمة كما هي حرفياً، فلا يُعاد ترميز مسار ولا يُحذف استعلام.
    if (!parsed.searchParams.has('ik-t') && !parsed.searchParams.has('ik-s')) return value;
    parsed.searchParams.delete('ik-t');
    parsed.searchParams.delete('ik-s');
    return parsed.toString();
  } catch {
    return value;
  }
}

/**
 * نوع قيمة الوسائط كما هي مخزّنة — للتشخيص وحده، بلا طلب شبكة ولا كشف سرّ:
 * لا يُعاد الرابط نفسه ولا جزء منه، بل التصنيف فقط (`empty`/`local`/
 * `imagekit`/`storage`/`external`). به يُعرف أي مسار فشل: رابط ImageKit عام
 * أو رابط تخزين يحتاج توقيعاً أو رابط معاينة محلي.
 */
export type MediaSourceKind = 'empty' | 'local' | 'imagekit' | 'storage' | 'external';

export function describeMediaSource(raw: string | null | undefined): MediaSourceKind {
  if (typeof raw !== 'string') return 'empty';
  const value = raw.trim();
  if (!value) return 'empty';
  if (/^(?:blob:|data:)/i.test(value)) return 'local';
  if (parseImageKitPath(value)) return 'imagekit';
  if (!parseStorageRef(value)) return 'external';
  // مسار تخزين صريح أو مسار داخل bucket الوسائط بلا مضيف.
  return 'storage';
}

function cacheKeyOf(bucket: string, path: string): string {
  return `${bucket}/${path}`;
}

function readCached(key: string): string | null {
  const entry = urlCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt !== null && entry.expiresAt - SIGNED_URL_REFRESH_MARGIN_MS <= Date.now()) return null;
  return entry.url;
}

/**
 * رابط ImageKit قابل للعرض لصورة.
 *
 * التوقيع المخزَّن في القاعدة ينتهي بعد ساعة من الرفع، فالصورة التي تُعرض
 * بالرابط المخزَّن تُرجع 403 من ImageKit بعدها (مُقاس بالطلب الفعلي). لذلك:
 *
 *   - توقيع مخزَّن سليم ⇒ الرابط كما هو بلا أي طلب.
 *   - توقيع غائب أو منتهٍ/يقارب الانتهاء ⇒ يُطلب من الخادم رابط موقّع جديد
 *     (`/api/media/imagekit-sign`) يتحقق فيه من الجلسة ومن حق المشاهد
 *     (`aani_can_read_media_object_gated`) قبل التوقيع بالمفتاح الخاص.
 *   - فيديو ⇒ يُعاد كما هو: الفيديو يُخدم بلا توقيع على هذا الحساب، ولا يُطلب
 *     له توقيع ولا يُنتظر.
 *   - فشل الطلب: في الوضع الصارم (`VITE_IMAGEKIT_SIGNED_URLS=true`) يُعاد
 *     null فلا يُعرض شيء ولا يُطلب الملف بلا توقيع، وخارجه يبقى الرابط المخزَّن
 *     (أفضل جهد) فلا تتعطّل صورة كانت تعمل قبل هذا التغيير.
 *   - كل محاولة بمهلة محددة (`AbortController`): خادم لا يستجيب يُلغى طلبُه
 *     ويُعامل فشلاً مؤقتاً وفق الخطة نفسها — لا انتظار أبدي، ونتيجة طلب قديم
 *     استُبدل أو أُلغي لا تكتب في `urlCache` ولا تتجاوز التهدئة.
 *
 * النتيجة السلبية تُحفظ 30 ثانية لتفادي تكرار الطلب (بدء بارد أو رفض حقيقي)،
 * وأخطاء الإعداد/البوابة الثابتة (ImageKit/Supabase/بوابة القراءة غير مثبّتين)
 * تتوقف بلا إعادة محاولة.
 */
async function signImageKitUrl(raw: string): Promise<string | null> {
  const path = parseImageKitPath(raw);
  if (!path) return raw;
  const state = imageKitSignatureState(raw);
  // فيديو: لا توقيع ولا انتظار في الحالة العادية. توقيع مخزَّن سليم: يُستخدم
  // بلا طلب. وإن فشل تحميل الفيديو فعلاً (forgetMediaFailure) يُطلب توقيع جديد
  // من الخادم مرة واحدة بدل إعادة الرابط الفاشل نفسه، ثم يُستخدم الموقّع
  // المحفوظ في الطلبات التالية.
  const key = `imagekit:${path}`;
  const forceVideoResign = state === 'video' && forcedImageKitResigns.delete(path);
  if (state === 'video' && !forceVideoResign) {
    const cachedVideo = readCached(key);
    if (cachedVideo) return cachedVideo;
    // طلب تجديد فيديو قيد الجري (بعد فشل تحميله): لا يُعاد الرابط القديم.
    const pendingVideo = pendingImageKitRequests.get(key);
    return pendingVideo ?? raw;
  }
  const forceResign = state === 'valid' && forcedImageKitResigns.delete(path);
  // توقيع صالح بلا تجديد قسري: الرابط كما هو، أو الموقّع الأحدث المحفوظ في
  // الذاكرة بعد تجديد سابق (فلا يعود رابط قديم بعد نجاح طلب توقيع).
  if (state === 'valid' && !forceResign) return readCached(key) ?? raw;
  // الفشل التالي: صارم = لا عرض، غير صارم = الرابط المخزَّن كما هو.
  const onFailure = IMAGEKIT_SIGNING_ENABLED ? null : raw;
  // فيديو فشل تحميله ثم فشل تجديد توقيعه: لا تُعَد الرابط الفاشل نفسه.
  const failureUrl = forceVideoResign ? null : onFailure;
  if (!supabaseConfigured) {
    // بلا إعداد Supabase لا توقيع: لا رجوع صامت — تشخيص آمن في Debug وحده
    // (النتيجة supabase_not_configured)، وسلوك fallback كما هو بلا تغيير.
    const target = resolveApiUrl(
      `/api/media/imagekit-sign?path=${encodeURIComponent(path)}`,
    );
    const facts = {
      sessionPresent: false,
      accessTokenPresent: false,
      apiHost: target.ok ? apiHostForDiagnostic(target.url) : '',
      signerStatus: null,
      serverErrorCode: null,
      linkState: state,
      fallbackReturned: !IMAGEKIT_SIGNING_ENABLED,
      signerSucceeded: false,
    };
    rememberMediaSignFacts(raw, facts);
    logMediaSignDiagnostic(createMediaSignDiagnostic({
      stage: 'config',
      outcome: 'supabase_not_configured',
      ...facts,
      transport: null,
      imageLoadFailed: false,
    }));
    return failureUrl;
  }

  const cached = readCached(key);
  if (cached) return cached;

  const failedUntil = signFailures.get(key);
  if (failedUntil !== undefined && Date.now() < failedUntil) return failureUrl;

  const pending = pendingImageKitRequests.get(key);
  if (pending) return pending;

  // `request` نفسه هو هوية الطلب. لا يُسمح لطلب استُبدل أن يغيّر الذاكرة،
  // التهدئة، أو الطلب الجاري، ولا أن يجدد الجلسة أو يعيد المحاولة بعد استبداله.
  let request!: Promise<string | null>;
  request = (async (): Promise<string | null> => {
    const isCurrentRequest = () => pendingImageKitRequests.get(key) === request;

    // العنوان من مصدر واحد (apiBase): نسبي على الويب (يوجّهه Netlify/وسيط
    // التطوير)، ومطلق على الأجهزة. بلا عنوان صالح على الجهاز: فشل مغلق
    // (null) بدل طلب إلى https://localhost/api.
    const target = resolveApiUrl(
      `/api/media/imagekit-sign?path=${encodeURIComponent(path)}`,
    );
    // حقائق التشخيص الآمنة (Debug وحده): لا رمز ولا رابط ولا مسار يُسجَّل.
    let sessionPresent = false;
    let accessToken = '';
    const apiHost = target.ok ? apiHostForDiagnostic(target.url) : '';
    const reportDiagnostic = (input: {
      stage: 'session' | 'api_base' | 'signer';
      outcome: MediaSignOutcome;
      signerStatus?: number | null;
      serverErrorCode?: string | null;
      transport?: 'timeout' | 'network' | null;
      signerSucceeded?: boolean;
      fallbackReturned?: boolean;
      quiet?: boolean;
    }): void => {
      const facts = {
        sessionPresent,
        accessTokenPresent: Boolean(accessToken),
        apiHost,
        signerStatus: input.signerStatus ?? null,
        serverErrorCode: input.serverErrorCode ?? null,
        linkState: state,
        fallbackReturned: input.fallbackReturned ?? !IMAGEKIT_SIGNING_ENABLED,
        signerSucceeded: input.signerSucceeded ?? false,
      };
      rememberMediaSignFacts(raw, facts);
      if (input.quiet) return;
      logMediaSignDiagnostic(createMediaSignDiagnostic({
        stage: input.stage,
        outcome: input.outcome,
        ...facts,
        transport: input.transport ?? null,
        imageLoadFailed: false,
      }));
    };

    // بلا جلسة لا يوجد توقيع: في الوضع الصارم فشل مغلق، وخارجه الرابط المخزَّن.
    try {
      const { data: session } = await supabase.auth.getSession();
      if (!isCurrentRequest()) return failureUrl;
      sessionPresent = Boolean(session.session);
      accessToken = session.session?.access_token ?? '';
    } catch {
      if (!isCurrentRequest()) return failureUrl;
      sessionPresent = false;
      accessToken = '';
    }
    if (!accessToken) {
      // بلا جلسة/رمز: يُميَّز في التشخيص، وفي غير الصارم يعود الرابط المخزَّن
      // (وقد يكون منتهياً — الحالة في linkState).
      reportDiagnostic({ stage: 'session', outcome: 'no_session' });
      return failureUrl;
    }

    /** محاولة إعادة جلسة واحدة فقط لهذا الطلب (تمنع أي حلقة تجديد). */
    let refreshedForAuth = false;

    if (!target.ok) {
      if (!isCurrentRequest()) return failureUrl;
      reportDiagnostic({ stage: 'api_base', outcome: 'api_base_invalid' });
      logMediaSignWarning('[media] عنوان خدمة الـAPI غير مضبوط لهذا البناء', {
        problem: target.problem,
      });
      signFailures.set(key, Date.now() + SIGN_FAILURE_BACKOFF_MS);
      return failureUrl;
    }

    // الفشل المؤقت يُعاد تلقائياً (بدء بارد للـAPI على Android)، وفشل
    // الصلاحية يُحفظ 30 ثانية بلا إعادة. المهلة الواحدة تشمل fetch وقراءة
    // JSON؛ الطلب المستبدل لا يُعاد ولا يكتب التهدئة.
    for (let attempt = 0; ; attempt += 1) {
      if (!isCurrentRequest()) return failureUrl;
      let status: number | null = null;
      let serverErrorCode: string | null = null;
      let transport: 'timeout' | 'network' | null = null;
      try {
        const result = await fetchWithTimeout(
          target.url,
          { headers: { authorization: `Bearer ${accessToken}` } },
          imageKitSignTimeoutMs.value,
          async response => ({
            response,
            // كود الخطأ الخادمي الآمن من الجسم (ويُقرأ في الفشل أيضاً).
            payload: typeof response.json === 'function'
              ? await response.json().catch(() => null)
              : null,
          }),
        );
        if (!isCurrentRequest()) return failureUrl;
        status = result.response.status;
        if (result.response.ok) {
          const payload = result.payload as {
            url?: unknown;
            expire?: unknown;
          } | null;
          if (typeof payload?.url === 'string' && payload.url) {
            const expiresAt = typeof payload.expire === 'number' ? payload.expire * 1000 : null;
            signFailures.delete(key);
            urlCache.set(key, { url: payload.url, expiresAt });
            scheduleSignedUrlRefresh(key, expiresAt);
            // الموقّع ردّ 200: حقائق آمنة لتمييز فشل تحميل الصورة بعده (بلا
            // سجل نجاح في كل صورة؛ السجل عند الفشل وفشل العنصر وحده).
            reportDiagnostic({
              stage: 'signer',
              outcome: 'signed',
              signerStatus: status,
              signerSucceeded: true,
              fallbackReturned: false,
              quiet: true,
            });
            return payload.url;
          }
          // استجابة بلا رابط: فشل مؤقت (بدء بارد قد يردّ بلا جسم).
          serverErrorCode = readSafeServerErrorCode(result.payload);
          logMediaSignWarning('[media] استجابة توقيع ImageKit بلا رابط', {
            status,
            serverErrorCode,
          });
        } else {
          // تشخيص بلا أسرار: حالة HTTP وكود خادمي آمن فقط (بلا مسار ولا رابط).
          serverErrorCode = readSafeServerErrorCode(result.payload);
          logMediaSignWarning('[media] تعذر توقيع رابط ImageKit', {
            status,
            serverErrorCode,
          });
        }
      } catch (error) {
        status = null;
        // المهلة تختلف عن فشل الشبكة، ولا تُسجَّل رسالة الخطأ الخامة.
        transport = error instanceof Error && /timed out/i.test(error.message)
          ? 'timeout'
          : 'network';
        logMediaSignWarning('[media] فشل طلب توقيع ImageKit', { transport });
      }

      // أي انتظار انتهى بعد استبدال الطلب لا يغيّر الجلسة أو يعيد الطلب.
      if (!isCurrentRequest()) return failureUrl;

      // رفض صلاحية (401/403): إعادة جلسة مرة واحدة ثم محاولة واحدة. إن لم يأتِ
      // رمز جديد فالفشل صلاحية حقيقية ويُحترم بلا تجاوز ولا حلقة.
      if (shouldRefreshSessionForRefusal(status, attempt, refreshedForAuth)) {
        const refreshedToken = await refreshSessionToken(accessToken);
        if (!isCurrentRequest()) return failureUrl;
        if (refreshedToken) {
          refreshedForAuth = true;
          accessToken = refreshedToken;
          continue;
        }
      }

      // أخطاء الإعداد/البوابة الثابتة (ImageKit/Supabase/بوابة القراءة) لا تُعاد
      // محاولتها ثلاث مرات: توقف فوراً؛ والمؤقت الحقيقي (مهلة/شبكة/503 بلا كود
      // إعداد ثابت) يبقى بخطة الإعادة نفسها.
      const stableConfigFailure = isStableMediaSignFailure(serverErrorCode);
      const plan = stableConfigFailure
        ? mediaSignRetryPlan(status, 2)
        : mediaSignRetryPlan(status, attempt);
      if (plan.action === 'retry') {
        await waitBeforeRetry(plan.delayMs);
        if (!isCurrentRequest()) return failureUrl;
        continue;
      }
      if (!isCurrentRequest()) return failureUrl;
      signFailures.set(key, Date.now() + plan.backoffMs);
      // تشخيص آمن: يفصل بلا جلسة/401/403/404-PGRST202/503-إعداد/مهلة-شبكة،
      // ويبيّن في غير الصارم أن الرابط المخزَّن (وقد يكون منتهياً) هو العائد.
      reportDiagnostic({
        stage: 'signer',
        outcome: classifyMediaSignerOutcome({ status, serverErrorCode, transport }),
        signerStatus: status,
        serverErrorCode,
        transport,
      });
      return failureUrl;
    }
  })().finally(() => {
    // أي محاولة توقيع انتهت (نجاحاً أو فشلاً) تستهلك طلب التجديد القسري،
    // فلا يبقى معلّماً يمنع العرض المتزامن لاحقاً بلا نهاية.
    forcedImageKitResigns.delete(path);
    // طلب قديم لا يحذف طلباً أحدث قيد الجري لنفس المسار.
    if (pendingImageKitRequests.get(key) === request) pendingImageKitRequests.delete(key);
  });

  pendingImageKitRequests.set(key, request);
  return request;
}

/**
 * رابط قابل للعرض لقيمة وسائط مخزّنة.
 * يُعيد القيمة كما هي لغير مسارات التخزين ولروابط ImageKit بتوقيع سليم، وnull
 * للقيم الفارغة — وnull أيضاً لصورة ImageKit تعذّر توقيعها في الوضع الصارم.
 */
export async function resolveMediaUrl(raw: string | null | undefined): Promise<string | null> {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;

  // ImageKit: توقيع سليم كما هو، وإلا رابط موقّع من الخادم (والفيديو كما هو).
  if (parseImageKitPath(value)) return signImageKitUrl(value);

  const ref = parseStorageRef(value);
  // ليس مسار تخزين: لا تحويل ولا طلب شبكة.
  if (!ref) return value;
  if (!supabaseConfigured) return value;

  const key = cacheKeyOf(ref.bucket, ref.path);
  const cached = readCached(key);
  if (cached) return cached;

  const pending = pendingRequests.get(key);
  if (pending) return pending;

  // `request` نفسه هو هوية الطلب، كما في مسار ImageKit: طلب استُبدل (بعد
  // `forgetMediaFailure`) لا يكتب في `urlCache`، ولا يحذف طلباً أحدث قيد الجري،
  // ولا يجدد الجلسة ولا يعيد المحاولة بعده.
  let request!: Promise<string | null>;
  request = (async (): Promise<string | null> => {
    const isCurrentRequest = () => pendingRequests.get(key) === request;

    /** محاولة إعادة جلسة واحدة فقط لهذا الطلب (تمنع أي حلقة تجديد). */
    let refreshedForAuth = false;
    for (let attempt = 0; ; attempt += 1) {
      let failureMessage = '';
      let failureStatus: number | null = null;
      try {
        // المهلة تشمل `createSignedUrl` نفسه: خادم لا يستجيب يُنهي المحاولة
        // بالفشل (فشل مؤقت يُعاد وفق الخطة نفسها) فلا يبقى `resolveMediaUrl`
        // معلقاً إلى أجل غير محدد، ونتيجة الطلب المتأخرة لا تُحفظ ولا تمسّ أحدث.
        const { data, error } = await withTimeout(
          supabase.storage
            .from(ref.bucket)
            .createSignedUrl(ref.path, SIGNED_URL_TTL_SECONDS),
          storageSignTimeoutMs.value,
          `storage sign request timeout after ${storageSignTimeoutMs.value}ms`,
        );

        // نتيجة (أو فشل) طلب استُبدل لا تكتب الذاكرة ولا حكماً على الصلاحية.
        if (!isCurrentRequest()) return null;
        if (!error && data?.signedUrl) {
          const expiresAt = Date.now() + SIGNED_URL_TTL_SECONDS * 1000;
          urlCache.set(key, { url: data.signedUrl, expiresAt });
          scheduleSignedUrlRefresh(key, expiresAt);
          return data.signedUrl;
        }
        failureMessage = error?.message ?? 'signed url missing';
        // حالة HTTP من الخطأ نفسه: يُبنى عليها قرار إعادة الجلسة وحده.
        failureStatus = (error as { status?: number } | null)?.status ?? null;
      } catch (error) {
        // فشل التوقيع: لا رجوع إلى رابط عام — الـbucket خاص والرابط العام ميت.
        failureMessage = error instanceof Error ? error.message : 'unknown';
      }

      // أي انتظار انتهى بعد استبدال الطلب لا يجدد الجلسة ولا يعيد المحاولة.
      if (!isCurrentRequest()) return null;

      // رفض صلاحية (401/403): إعادة جلسة مرة واحدة ثم محاولة واحدة. بلا رمز
      // جديد يبقى الرفض حقيقياً ويُحترم — لا تجاوز لصلاحيات ولا حلقة.
      if (shouldRefreshSessionForRefusal(failureStatus, attempt, refreshedForAuth)) {
        const refreshedToken = await refreshSessionToken('');
        if (!isCurrentRequest()) return null;
        if (refreshedToken) {
          refreshedForAuth = true;
          continue;
        }
      }

      // خطأ شبكة عابر على Android يُعاد مرة واحدة بعد مهلة قصيرة؛ وخطأ
      // الصلاحية أو غياب الصف لا يُعاد (لا فائدة من تكراره).
      const transient = /network|fetch|timeout|aborted|connection/i.test(failureMessage);
      if (transient && attempt === 0) {
        await waitBeforeRetry(SIGN_RETRY_DELAYS_MS[0]);
        if (!isCurrentRequest()) return null;
        continue;
      }

      // فشل التوقيع (بلا جلسة، أو بلا صلاحية قراءة الصف، أو حساب معطّل):
      // null يعني «لا تُعرض» بدل طلب رابط عام قديم لا يُخدم بعد تحويل الـbucket.
      console.warn('[media] تعذر توقيع رابط التخزين', { path: ref.path });
      return null;
    }
  })();

  pendingRequests.set(key, request);
  try {
    return await request;
  } finally {
    // طلب قديم لا يحذف طلباً أحدث قيد الجري لنفس المسار.
    if (pendingRequests.get(key) === request) pendingRequests.delete(key);
  }
}

/**
 * نسخة متزامنة: تُعيد أول رابط صالح من الذاكرة بلا انتظار.
 *
 * - صورة ImageKit بتوقيع مخزَّن سليم: الرابط المخزَّن نفسه (يُعرض فوراً).
 * - صورة ImageKit بتوقيع منتهٍ: لا يُعاد الرابط المنتهي (يُرجع 403)، بل
 *   الموقّع الجديد إن كان في الذاكرة وإلا null حتى يصل.
 * - صورة ImageKit بلا توقيع أو بتوقيع ناقص/مشوّه (`ik-t` بلا `ik-s` صالح):
 *   الموقّع إن كان في الذاكرة، وإلا الرابط المخزَّن (أفضل جهد) خارج الوضع
 *   الصارم — فحساب يسمح بالروابط غير الموقّعة يعرض صوره كما كان، والوضع
 *   الصارم ينتظر التوقيع ولا يعرض رابطاً غير موقّع. الحالة في التصنيف «missing»
 *   لا «valid»، والمسار غير المتزامن يطلب توقيعاً جديداً فيُستبدل الرابط عند
 *   وصوله (فالتوقيع الناقص واضح أنه يحتاج تجديداً لا يُعتبر صالحاً).
 * - فيديو ImageKit: الرابط المخزَّن كما هو (لا توقيع ولا انتظار)، إلا بعد
 *   فشل تحميله فعلاً فيُنتظر الموقّع الجديد ولا يُعاد الرابط الفاشل.
 */
export function resolveMediaUrlSync(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  const imageKitPath = parseImageKitPath(value);
  if (imageKitPath) {
    const state = imageKitSignatureState(value);
    // الموقّع المحفوظ أولاً (تجديد سابق أو مسار منتهٍ) فلا يعود رابط أقدم.
    const signed = readCached(`imagekit:${imageKitPath}`);
    if (signed) return signed;
    const forceResign = forcedImageKitResigns.has(imageKitPath);
    const resignPending = pendingImageKitRequests.has(`imagekit:${imageKitPath}`);
    if (state === 'video' && !forceResign && !resignPending) return value;
    // التجديد القسري بعد فشل تحميل صورة/فيديو موقّع: لا يُعاد الرابط الفاشل
    // نفسه، بل ينتظر الموقّع الجديد من الذاكرة (أو null حتى يصل).
    if (state === 'valid' && !forceResign) return value;
    return state === 'missing' && !IMAGEKIT_SIGNING_ENABLED && !forceResign ? value : null;
  }
  const ref = parseStorageRef(value);
  if (!ref) return value;
  // تخزين: الرابط الموقّع وحده من الذاكرة، ولا رابط عام قبل التوقيع.
  return readCached(cacheKeyOf(ref.bucket, ref.path));
}

/**
 * نسخة React للوسائط المفردة (صورة ملف، غلاف، قصة، رسالة).
 * عند تفعيل التوقيع الإلزامي تكون القيمة null حتى يصل الموقّع، وتبقى null إن
 * فشل التوقيع — فيُعرض بدل الوسيط عنصر محايد (انظر SignedImage) بدل طلب
 * الرابط العام أو كسر الصورة.
 *
 * `nonce`: يغيّر رقمه زر «إعادة المحاولة» فيُعاد الطلب بعد `forgetMediaFailure`.
 */
export function useMediaUrl(raw: string | null | undefined, nonce = 0): string | null {
  return useMediaUrlState(raw, nonce).url;
}

/**
 * حالة العرض: `pending` قبل انتهاء المحاولة، و`failed` بعد انتهائها بلا رابط،
 * و`ready` عند وصول الرابط. الفصل ضروري: العنصر الشفاف كان يُعرض في الحالتين
 * فلا يُعرف أفشل التوقيع أم أنه لم يصل بعد، ولا يمكن إظهار فشل واضح.
 */
export function mediaDisplayState(
  resolved: string | null | undefined,
  settled: boolean,
): 'ready' | 'pending' | 'failed' {
  if (resolved) return 'ready';
  return settled ? 'failed' : 'pending';
}

/**
 * نسخة React مع الحالة: `settled` تصبح true بعد انتهاء أول محاولة توقيع/تحميل،
 * فتعرض SignedImage فشلاً واضحاً بدل بكسل يُظنّ نجاحاً.
 */
export function useMediaUrlState(
  raw: string | null | undefined,
  nonce = 0,
): { url: string | null; settled: boolean } {
  // جيل الوسائط: يتغيّر عند تجديد رابط أو جلسة أو عودة للتطبيق، فيُعاد التقييم.
  // الروابط السليمة تُقرأ من الذاكرة فتبقى كما هي (لا تحميل ثانٍ بلا حاجة).
  const generation = useMediaGeneration();
  // المفتاح يمثّل كل مدخلات القراءة المتزامنة: عند تغيّره (nonce بعد
  // forgetMediaFailure مثلاً) تُقرأ الذاكرة فوراً في الرسم نفسه، فلا تُعاد
  // طباعة الرابط الفاشل القديم لعنصر <img> جديد قبل أن يصل الموقّع الجديد.
  const key = `${generation}|${nonce}|${raw ?? ''}`;
  const syncUrl = resolveMediaUrlSync(raw);
  const [state, setState] = useState<{ key: string; url: string | null; settled: boolean }>(() => ({
    key,
    url: syncUrl,
    settled: syncUrl !== null,
  }));
  let url = state.url;
  let settled = state.settled;
  if (state.key !== key) {
    url = syncUrl;
    settled = syncUrl !== null;
    // تحديث حالة مشتقّة أثناء الرسم مسموح هنا لأن الشرط يمنع الحلقة.
    setState({ key, url, settled });
  }

  useEffect(() => {
    let active = true;
    const immediate = resolveMediaUrlSync(raw);
    setState(current => (current.key === key
      ? { key, url: immediate, settled: immediate !== null }
      : current));
    void resolveMediaUrl(raw).then(resolvedUrl => {
      // نتيجة قديمة (تغيّر المصدر أو الجيل) لا تستبدل أحدث منها.
      if (!active) return;
      // null يعني فشل التوقيع: يُثبَّت null ولا يُستبدل بالرابط العام، وتُعلن
      // الحالة فشلاً صريحاً بدل بكسل شفاف يوهم بالنجاح.
      setState(current => (current.key === key
        ? { key, url: resolvedUrl, settled: true }
        : current));
    });
    return () => {
      active = false;
    };
  }, [raw, nonce, generation]);

  return { url, settled };
}

/**
 * يمحو تهدئة الفشل والذاكرة لهذا الوسيط وحده، ثم يُعاد الطلب في المحاولة
 * التالية (زر «إعادة المحاولة» في SignedImage/SignedVideo). لا يغيّر أي صلاحية:
 * الفشل المغلق يبقى مغلقاً، ويُمنح الرابط عند نجاح التوقيع وحده.
 */
export function forgetMediaFailure(raw: string | null | undefined): void {
  if (typeof raw !== 'string') return;
  const value = raw.trim();
  if (!value) return;

  const imageKitPath = parseImageKitPath(value);
  if (imageKitPath) {
    const key = `imagekit:${imageKitPath}`;
    // توقيع مخزَّن سليم زمنياً (أو فيديو لا يُوقَّع عادةً) رغم فشل التحميل:
    // الخادم لا يُعيد توقيعه تلقائياً، فيُعلَّم المسار ليُطلب توقيع جديد في
    // المحاولة التالية بدل إعادة الرابط نفسه. وكذلك الرابط بلا توقيع: بعد
    // فشل تحميله يجب ألا يعود للعرض كما هو قبل وصول الموقّع الجديد.
    const signatureState = imageKitSignatureState(value);
    if (signatureState === 'valid' || signatureState === 'video' || signatureState === 'missing') {
      forcedImageKitResigns.add(imageKitPath);
    }
    signFailures.delete(key);
    urlCache.delete(key);
    pendingImageKitRequests.delete(key);
    clearRefreshTimer(key);
    return;
  }

  const ref = parseStorageRef(value);
  if (!ref) return;
  const key = cacheKeyOf(ref.bucket, ref.path);
  urlCache.delete(key);
  pendingRequests.delete(key);
  clearRefreshTimer(key);
}

