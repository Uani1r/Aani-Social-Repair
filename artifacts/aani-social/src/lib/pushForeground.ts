/**
 * FCM والصفحة مفتوحة — قرار العرض الوحيد.
 *
 * القاعدة:
 *   * **الصفحة ظاهرة** → البطاقة الداخلية وحدها (Realtime في Shell). لا يُعرض
 *     إشعار نظام من مسار `onMessage`، فلا يظهر الحدث مرتين ولا يُلمس مخزن منع
 *     التكرار (حجز بلا تأكيد كان يحجب عرض عامل الخدمة للحدث نفسه).
 *   * **التطبيق في الخلفية أو مغلق** → إشعار النظام من عامل الخدمة
 *     (`public/firebase-messaging-sw.js`) عبر حمولة data-only.
 *
 * هذا الملف نقي وقابل للاختبار: لا يلمس المتصفح، ويُحقن الوقت والحالة. و`show`
 * يبقى في نوع الوسائط **للتأكيد في الاختبار** أنه لا يُستدعى أبداً من هنا.
 */

import { dedupeKeyFor } from './notificationDedupe';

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

/**
 * نتيجة معالجة حدث والصفحة مفتوحة:
 *   * `in-app`: الصفحة ظاهرة ⇒ العرض من البطاقة الداخلية وحدها.
 *   * `skipped-hidden`: الإذن ممنوح لكن الصفحة غير مرئية (يتولاها عامل الخدمة).
 *   * `skipped-permission`: لا إذن ⇒ لا عرض في أي مسار.
 */
export type ForegroundOutcome = 'in-app' | 'skipped-hidden' | 'skipped-permission';

/** الاحتياطي عند حمولة ناقصة: اسم التطبيق، وفعل عام لا يساوي العنوان. */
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
 * بصمة الحدث: معرّف الحدث الحقيقي (event_id ثم معرّفات الحدث نفسها)، وإلا
 * فالنوع مع مرجعه. المفتاح نفسه في الصفحة وعامل الخدمة (notificationDedupe).
 */
export function foregroundDedupeKey(payload: ForegroundPayload): string {
  return dedupeKeyFor(payload?.data);
}

/** هل الصفحة ظاهرة والإذن ممنوح الآن؟ */
export function shouldShowForeground(state: ForegroundState): boolean {
  return state.visibility === 'visible' && state.permission === 'granted';
}

/**
 * هل يُعاد ربط `onMessage` عند فتح التطبيق من جديد؟
 *
 * الشروط: إعداد Firebase مكتمل، والإذن ممنوح مسبقاً (لا يُطلب هنا أبداً)، وعامل
 * خدمة مسجَّل من قبل (لا يُسجَّل هنا أبداً)، ولا ربط قائم في هذه الصفحة — فلا
 * معالج مكرر.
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
 * يبني وصف الإشعار من حمولة الحدث نفسها التي يقرأها عامل الخدمة:
 * `data` أولاً ثم `notification`، وبلا أي محتوى خاص في النص.
 *
 * لا يُستدعى للعرض هنا (البطاقة الداخلية هي العرض)، بل يوثّق عقد الحمولة
 * ويُستخدم في الاختبارات وفي التشخيص.
 */
export function buildForegroundNotification(
  payload: ForegroundPayload,
  input: { origin: string; now: number },
): ForegroundNotification {
  const data = payload?.data || {};
  const fallback = payload?.notification || {};
  const title = text(data.title) || text(fallback.title) || DEFAULT_TITLE;
  const body = text(data.body) || text(fallback.body) || DEFAULT_BODY;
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

export type ForegroundDeps = {
  state: () => ForegroundState;
  /**
   * عرض إشعار نظام — **لا يُستدعى من هذا المسار**. يبقى في النوع ليؤكد
   * الاختبار أن الصفحة الظاهرة لا تعرض إشعار نظام، فلا ازدواج مع البطاقة.
   */
  show?: (notification: ForegroundNotification) => Promise<boolean>;
};

/**
 * معالج `onMessage`: يقرأ حالة الصفحة ويعيد نتيجة صريحة، ولا يعرض إشعار نظام.
 * الصفحة الظاهرة ⇒ `in-app` (البطاقة الداخلية)، وغير المرئية ⇒ `skipped-hidden`
 * ليتولاها عامل الخدمة.
 */
export function createForegroundNotifier(deps: ForegroundDeps) {
  return {
    async handle(_payload: ForegroundPayload): Promise<ForegroundOutcome> {
      const state = deps.state();
      if (state.permission !== 'granted') return 'skipped-permission';
      if (!shouldShowForeground(state)) return 'skipped-hidden';
      // الصفحة ظاهرة: البطاقة الداخلية وحدها. لا `showNotification` هنا.
      return 'in-app';
    },
  };
}
