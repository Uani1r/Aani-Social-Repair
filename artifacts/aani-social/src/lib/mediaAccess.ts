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
 *   - ImageKit عند VITE_IMAGEKIT_SIGNED_URLS=true: الرابط الموقّع وحده. لا رجوع
 *     إلى الرابط العام إطلاقاً — فشل التوقيع (بلا جلسة، 401، 403، انقطاع)
 *     يعني null: لا يُطلب الملف ولا يُعرض. عند إطفاء المتغير يعمل الرابط العام
 *     كما كان، فالتفعيل وحده يقلب السلوك إلى «الفشل مغلق».
 *   - مسار تخزين أو رابط Supabase: رابط موقّع فقط. bucket الوسائط خاص
 *     (20271210000000)، فرابط /object/public/ القديم لا يُخدم أصلاً؛ وفشل
 *     التوقيع يعني null: لا يُعرض رابط عام ولا يُطلب الملف بلا صلاحية.
 *   - blob:/data:/أي مضيف آخر: يُعاد كما هو بلا أي طلب شبكة.
 */

import { useEffect, useState } from 'react';

import { storageBucket, supabase, supabaseConfigured } from '@/lib/supabase';
import { resolveApiUrl } from '@/lib/apiBase';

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

/** انتظار المهلة القصيرة قبل إعادة المحاولة (لا يمنع الواجهة). */
function waitBeforeRetry(ms: number): Promise<void> {
  return new Promise<void>(resolve => {
    setTimeout(resolve, ms);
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
/** مسارات فشل توقيعها مؤخراً → الوقت الذي ينتهي فيه التهدئة (ms). */
const signFailures = new Map<string, number>();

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
 * يطلب من الخادم رابط ImageKit موقّعاً. الخادم يتحقق من الجلسة ومن حق المشاهد
 * في المحتوى (aani_can_read_media_object) قبل التوقيع بالمفتاح الخاص.
 *
 * عند التفعيل: **لا رجوع إلى الرابط العام**. أي فشل (بلا جلسة، 401، 403،
 * شبكة، استجابة بلا رابط) يُعيد null فلا يُطلب الملف من ImageKit إطلاقاً،
 * ولا يُكشف وجود ملف خاص. النتيجة السلبية تُحفظ 30 ثانية لتفادي تكرار الطلب.
 */
async function signImageKitUrl(raw: string): Promise<string | null> {
  const path = parseImageKitPath(raw);
  if (!path) return raw;
  if (!IMAGEKIT_SIGNING_ENABLED) return raw;
  if (!supabaseConfigured) return null;

  const key = `imagekit:${path}`;
  const cached = readCached(key);
  if (cached) return cached;

  const failedUntil = signFailures.get(key);
  if (failedUntil !== undefined && Date.now() < failedUntil) return null;

  const pending = pendingImageKitRequests.get(key);
  if (pending) return pending;

  const request = (async (): Promise<string | null> => {
    // بلا جلسة لا يوجد توقيع: فشل مغلق لا رابط عام.
    let accessToken = '';
    try {
      const { data: session } = await supabase.auth.getSession();
      accessToken = session.session?.access_token ?? '';
    } catch {
      accessToken = '';
    }
    if (!accessToken) return null;

    // العنوان من مصدر واحد (apiBase): نسبي على الويب (يوجّهه Netlify/وسيط
    // التطوير)، ومطلق على الأجهزة. بلا عنوان صالح على الجهاز: فشل مغلق
    // (null) بدل طلب إلى https://localhost/api.
    const target = resolveApiUrl(
      `/api/media/imagekit-sign?path=${encodeURIComponent(path)}`,
    );
    if (!target.ok) {
      console.warn('[media] عنوان خدمة الـAPI غير مضبوط لهذا البناء', {
        problem: target.problem,
      });
      signFailures.set(key, Date.now() + SIGN_FAILURE_BACKOFF_MS);
      return null;
    }

    // الفشل المؤقت يُعاد تلقائياً (بدء بارد للـAPI على Android)، وفشل
    // الصلاحية يُحفظ 30 ثانية بلا إعادة.
    for (let attempt = 0; ; attempt += 1) {
      let status: number | null = null;
      try {
        const response = await fetch(target.url, {
          headers: { authorization: `Bearer ${accessToken}` },
        });
        status = response.status;
        if (response.ok) {
          const payload = await response.json().catch(() => null) as {
            url?: unknown;
            expire?: unknown;
          } | null;
          if (typeof payload?.url === 'string' && payload.url) {
            const expiresAt = typeof payload.expire === 'number' ? payload.expire * 1000 : null;
            signFailures.delete(key);
            urlCache.set(key, { url: payload.url, expiresAt });
            return payload.url;
          }
          // استجابة بلا رابط: فشل مؤقت (بدء بارد قد يردّ بلا جسم).
          console.warn('[media] استجابة توقيع ImageKit بلا رابط', { status, path });
        } else {
          // تشخيص بلا أسرار: المسار القادم من الرابط المخزّن وحالة HTTP فقط.
          console.warn('[media] تعذر توقيع رابط ImageKit', { status, path });
        }
      } catch (error) {
        status = null;
        console.warn('[media] فشل طلب توقيع ImageKit', {
          path,
          error: error instanceof Error ? error.message : 'unknown',
        });
      }

      const plan = mediaSignRetryPlan(status, attempt);
      if (plan.action === 'retry') {
        await waitBeforeRetry(plan.delayMs);
        continue;
      }
      signFailures.set(key, Date.now() + plan.backoffMs);
      return null;
    }
  })().finally(() => {
    pendingImageKitRequests.delete(key);
  });

  pendingImageKitRequests.set(key, request);
  return request;
}

/**
 * رابط قابل للعرض لقيمة وسائط مخزّنة.
 * يُعيد القيمة كما هي لغير مسارات التخزين، وnull للقيم الفارغة — وnull أيضاً
 * لوسيط ImageKit تعذّر توقيعه عند تفعيل التوقيع الإلزامي.
 */
export async function resolveMediaUrl(raw: string | null | undefined): Promise<string | null> {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;

  // ImageKit: عند التفعيل الرابط الموقّع وحده، وإلا الرابط كما هو.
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

  const request = (async (): Promise<string | null> => {
    for (let attempt = 0; ; attempt += 1) {
      let failureMessage = '';
      try {
        const { data, error } = await supabase.storage
          .from(ref.bucket)
          .createSignedUrl(ref.path, SIGNED_URL_TTL_SECONDS);

        if (!error && data?.signedUrl) {
          urlCache.set(key, {
            url: data.signedUrl,
            expiresAt: Date.now() + SIGNED_URL_TTL_SECONDS * 1000,
          });
          return data.signedUrl;
        }
        failureMessage = error?.message ?? 'signed url missing';
      } catch (error) {
        // فشل التوقيع: لا رجوع إلى رابط عام — الـbucket خاص والرابط العام ميت.
        failureMessage = error instanceof Error ? error.message : 'unknown';
      }

      // خطأ شبكة عابر على Android يُعاد مرة واحدة بعد مهلة قصيرة؛ وخطأ
      // الصلاحية أو غياب الصف لا يُعاد (لا فائدة من تكراره).
      const transient = /network|fetch|timeout|aborted|connection/i.test(failureMessage);
      if (transient && attempt === 0) {
        await waitBeforeRetry(SIGN_RETRY_DELAYS_MS[0]);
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
    pendingRequests.delete(key);
  }
}

/**
 * نسخة متزامنة: تُعيد الرابط الموقّع إن كان في الذاكرة.
 * لوسائط ImageKit عند تفعيل التوقيع: تُعيد null بدل الرابط العام إن لم يكن
 * الموقّع جاهزاً — لا يُطلب الملف من ImageKit بلا توقيع في أي لحظة.
 */
export function resolveMediaUrlSync(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  const imageKitPath = parseImageKitPath(value);
  if (imageKitPath) {
    if (!IMAGEKIT_SIGNING_ENABLED) return value;
    return readCached(`imagekit:${imageKitPath}`);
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
  const [resolved, setResolved] = useState<string | null>(() => resolveMediaUrlSync(raw));
  const [settled, setSettled] = useState<boolean>(() => resolveMediaUrlSync(raw) !== null);

  useEffect(() => {
    let active = true;
    const immediate = resolveMediaUrlSync(raw);
    setResolved(immediate);
    setSettled(immediate !== null);
    void resolveMediaUrl(raw).then(url => {
      if (!active) return;
      // null يعني فشل التوقيع: يُثبَّت null ولا يُستبدل بالرابط العام، وتُعلن
      // الحالة فشلاً صريحاً بدل بكسل شفاف يوهم بالنجاح.
      setResolved(url);
      setSettled(true);
    });
    return () => {
      active = false;
    };
  }, [raw, nonce]);

  return { url: resolved, settled };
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
    signFailures.delete(key);
    urlCache.delete(key);
    pendingImageKitRequests.delete(key);
    return;
  }

  const ref = parseStorageRef(value);
  if (!ref) return;
  const key = cacheKeyOf(ref.bucket, ref.path);
  urlCache.delete(key);
  pendingRequests.delete(key);
}

