/**
 * إشعارات FCM والصفحة مفتوحة.
 *
 * Firebase يسلّم حدث push إلى الصفحة (`onMessage`) ما دامت مرئية، ولا يمرّ به
 * عامل الخدمة. بلا معالج `onMessage` لا يُعرَض أي إشعار في هذه الحالة، فيبدو
 * إشعار الرسالة متأخراً أو غائباً حتى تصبح الصفحة مخفية.
 *
 * هذا الملف نقي وقابل للاختبار: لا يلمس المتصفح، ويُحقن العرض والوقت والحالة.
 *
 * نتيجة `shown` تعني شيئاً واحداً فقط: نداء العرض (`registration.showNotification`)
 * حُلّ بلا خطأ. هي **ليست** دليلاً على أن المستخدم رأى الإشعار ولا على أن النظام
 * عرضه — وضع التركيز، وإعدادات التركيز، وشاشة القفل، وتجميع التنبيهات كلها خارج
 * ما تستطيع الصفحة إثباته. لذلك تُقرأ في التقرير كـ«نجاح نداء العرض»، لا كوصول.
 */

import { dedupeKeyFor } from './notificationDedupe';

export const FOREGROUND_TTL_MS = 60_000;
export const FOREGROUND_LIMIT = 20;

/** أقل ما تُقبل به حمولة FCM: بيانات العرض و/أو notification. */
export type ForegroundPayload = {
  data?: Record<string, unknown>;
  notification?: { title?: unknown; body?: unknown } | null;
};

export type ForegroundNotification = {
  title: string;
  body: string;
  url: string;
  tag: string;
  timestamp: number;
  /** صورة صاحب الحدث عند توفرها؛ وبلا صورة يبقى شعار آني هو الهوية. */
  image?: string;
};

export type ForegroundState = {
  permission: 'granted' | 'denied' | 'default' | 'unsupported';
  visibility: string | null;
};

export type ForegroundOutcome =
  | 'shown'
  | 'skipped-hidden'
  | 'skipped-permission'
  | 'skipped-duplicate'
  | 'failed';

/**
 * الاحتياطي عند حمولة ناقصة: العنوان اسم التطبيق وحده (لا «إشعار جديد من
 * آني»)، والنص فعل عام لا يساوي العنوان ولا ينسب فعلاً لشخص.
 */
const DEFAULT_TITLE = 'آني';
const DEFAULT_BODY = 'نشاط جديد على حسابك';

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** وجهة داخلية فقط: أي أصل آخر أو رابط غير صالح يعود إلى `/feed`. */
export function foregroundUrl(raw: string, origin: string): string {
  if (!raw) return '/feed';
  try {
    const target = new URL(raw, origin);
    if (target.origin !== origin) return '/feed';
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return '/feed';
  }
}

/**
 * بصمة منع التكرار: معرّف الحدث الحقيقي (event_id ثم معرّفات الحدث نفسها)،
 * وإلا فالنوع مع مرجعه. المفتاح نفسه في الصفحة وعامل الخدمة (notificationDedupe)،
 * فالحدث الواحد لا يُعرض مرتين من مسارين.
 */
export function foregroundDedupeKey(payload: ForegroundPayload): string {
  return dedupeKeyFor(payload?.data);
}

/** هل يجوز عرض إشعار النظام من الصفحة الآن؟ */
export function shouldShowForeground(state: ForegroundState): boolean {
  return state.visibility === 'visible' && state.permission === 'granted';
}

/**
 * هل يُعاد ربط `onMessage` عند فتح التطبيق من جديد؟
 *
 * رمز FCM قد يكون محفوظاً من جلسة سابقة، لكن الربط لا يحدث إلا حين تُنفَّذ
 * `registerPushNotifications` من زر التفعيل. بلا هذا القرار يبقى إشعار الصفحة
 * المفتوحة غائباً بعد كل إعادة فتح حتى يعود المستخدم إلى شاشة الإشعارات.
 *
 * الشروط: إعداد Firebase مكتمل، والإذن ممنوح مسبقاً (لا يُطلب هنا أبداً)، وعامل
 * خدمة مسجَّل من قبل (لا يُسجَّل هنا أبداً)، ولا ربط قائم في هذه الصفحة — فلا
 * معالج مكرر ولا إشعار مزدوج.
 */
export function shouldAttachForegroundOnStartup(input: {
  configured: boolean;
  permission: ForegroundState['permission'];
  hasServiceWorkerRegistration: boolean;
  alreadyAttached: boolean;
}): boolean {
  if (input.configured !== true) return false;
  if (input.alreadyAttached !== false) return false;
  if (input.hasServiceWorkerRegistration !== true) return false;
  return input.permission === 'granted';
}

/**
 * يبني إشعار الصفحة من حمولة الحدث نفسها التي يقرأها عامل الخدمة:
 * `data` أولاً ثم `notification`، وبلا أي محتوى خاص في النص.
 */
export function buildForegroundNotification(
  payload: ForegroundPayload,
  input: { origin: string; now: number },
): ForegroundNotification {
  const data = payload?.data || {};
  const fallback = payload?.notification || {};
  const title = text(data.title) || text(fallback.title) || DEFAULT_TITLE;
  const body = text(data.body) || text(fallback.body) || DEFAULT_BODY;
  // صورة صاحب الحدث تُضاف فقط عند وجودها: بلا صورة يبقى شعار آني هو الهوية،
  // ولا يُضاف حقل `image` فارغ إلى الإشعار.
  const image = text(data.actor_avatar);
  return {
    title,
    body,
    url: foregroundUrl(text(data.url), input.origin),
    tag: foregroundDedupeKey(payload),
    timestamp: input.now,
    ...(image ? { image } : {}),
  };
}

/** حارس تكرار محدود العمر (نافذة دقيقة و20 بصمة) كما في عامل الخدمة. */
export function takeOnce(
  seen: Map<string, number>,
  key: string,
  now: number,
  ttlMs: number = FOREGROUND_TTL_MS,
  limit: number = FOREGROUND_LIMIT,
): boolean {
  for (const [storedKey, at] of seen) {
    if (now - at > ttlMs) seen.delete(storedKey);
  }
  if (seen.has(key)) return false;
  seen.set(key, now);
  while (seen.size > limit) {
    const oldest = seen.keys().next().value;
    if (oldest === undefined) break;
    seen.delete(oldest);
  }
  return true;
}

/**
 * تحرير وسم الذاكرة عند فشل العرض: يُحذف فقط إن كان الوسم هو الذي حجزته هذه
 * المحاولة (`at` نفسه)، فلا يُمسح وسم حدث آخر ولا حجز محاولة أحدث حلّ محلّه.
 */
export function releaseOnce(seen: Map<string, number>, key: string, at: number): void {
  if (seen.get(key) === at) seen.delete(key);
}

export type ForegroundGuard = {
  /** حجز ذرّي قبل العرض: يعيد معرّف المحاولة، أو null إن كان محجوزاً/معروضاً. */
  claim: (key: string) => Promise<string | null>;
  /** تأكيد بعد نجاح العرض فقط، بمعرّف المحاولة نفسه. */
  confirm: (key: string, token: string) => Promise<void>;
  /** تحرير بعد فشل العرض، بمعرّف المحاولة نفسه. */
  release: (key: string, token: string) => Promise<void>;
};

export type ForegroundDeps = {
  now: () => number;
  origin: () => string;
  state: () => ForegroundState;
  /** عرض فعلي: يعيد true فقط عندما أعلن المتصفح نجاح العرض. */
  show: (notification: ForegroundNotification) => Promise<boolean>;
  /**
   * الحارس الدائم (IndexedDB في المتصفح): حجز ذرّي قبل العرض، تأكيد بعده،
   * وتحرير عند الفشل. غيابه يترك حارس الذاكرة وحده (اختبارات).
   */
  guard?: ForegroundGuard;
};

/**
 * معالج `onMessage`: يمنع التكرار، ويحترم الإذن وحالة الصفحة، ويعيد نتيجة
 * صريحة بدل ادعاء العرض.
 */
export function createForegroundNotifier(deps: ForegroundDeps) {
  const seen = new Map<string, number>();
  return {
    async handle(payload: ForegroundPayload): Promise<ForegroundOutcome> {
      const state = deps.state();
      if (!shouldShowForeground(state)) {
        return state.permission === 'granted' ? 'skipped-hidden' : 'skipped-permission';
      }
      const now = deps.now();
      const notification = buildForegroundNotification(payload, { origin: deps.origin(), now });
      // الحجز الدائم أولاً (IndexedDB، معاملة واحدة): يمنع العرض بعد إعادة
      // التحميل وبين الصفحة وعامل الخدمة. ثم حارس الذاكرة السريع.
      let attempt: string | null = null;
      if (deps.guard) {
        try {
          attempt = await deps.guard.claim(notification.tag);
        } catch {
          attempt = `free-${now}`;
        }
        if (attempt === null) return 'skipped-duplicate';
      }
      if (!takeOnce(seen, notification.tag, now)) {
        if (deps.guard && attempt) await deps.guard.release(notification.tag, attempt);
        return 'skipped-duplicate';
      }
      try {
        const shown = await deps.show(notification);
        if (shown === true) {
          if (deps.guard && attempt) await deps.guard.confirm(notification.tag, attempt);
          return 'shown';
        }
        // فشل العرض: يُحرَّر الحجز الدائم ووسم الذاكرة معاً، فيُعاد الحدث في
        // الحدث التالي بدل احتجازه دقيقة كاملة في الخريطة.
        releaseOnce(seen, notification.tag, now);
        if (deps.guard && attempt) await deps.guard.release(notification.tag, attempt);
        return 'failed';
      } catch {
        // فشل العرض: يُحرَّر الحجز الدائم ووسم الذاكرة معاً، فيُعاد الحدث في
        // الحدث التالي بدل احتجازه دقيقة كاملة في الخريطة.
        releaseOnce(seen, notification.tag, now);
        if (deps.guard && attempt) await deps.guard.release(notification.tag, attempt);
        return 'failed';
      }
    },
  };
}
