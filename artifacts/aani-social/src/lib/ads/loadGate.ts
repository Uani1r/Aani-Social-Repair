/**
 * حدّ زمني شامل لطلب إعلان — نقي بلا SDK ولا React.
 *
 * مهلة تحميل SDK (`NATIVE_FEED_LOAD_TIMEOUT_MS`) تبدأ عند الإرفاق وحده، فلا
 * تغطي ما قبله: الموافقة (UMP/ATT)، واستيراد الإضافة، وإنشاء المدير، وحجز
 * الظهور، وانتظار مقعد الطابور. هذا الحدّ يغطي تلك المراحل كلها، فلا يبقى طلب
 * معلّقاً إلى الأبد إن لم يصل أي حدث.
 *
 * - يبدأ مرة واحدة وينتهي مرة واحدة: انتهاؤه يستدعي `onExpire` مرة واحدة فقط.
 * - `clear` بعد الانتهاء لا يمسّ شيئاً، والانتهاء بعد `clear` لا يقع.
 * - المؤقت قابل للحقن، فيُختبر بلا انتظار حقيقي.
 */

/** الحدّ الافتراضي: 20 ثانية تغطي ما قبل تحميل SDK بهامش آمن. */
export const AD_REQUEST_DEADLINE_MS = 20_000;

/**
 * حدّ تجهيز إعلان أصلي (`prepareInterstitial` للقصص): عملية SDK نفسها، لا
 * الطلب الخارجي وحده. الجسر لا يعطي إلغاءً لـ`prepareInterstitial`، فالحدّ ينهي
 * **الانتظار** فقط ويترك مقعد العملية محجوزاً حتى تنتهي فعلاً — فلا تجهيز معلّق
 * بلا نهاية، ولا تحميل ثانٍ فوق عملية ما زالت تعمل.
 */
export const AD_NATIVE_PREPARE_DEADLINE_MS = 15_000;

export interface AdDeadline {
  /** يبدأ العدّ مرة واحدة؛ النداء الثاني لا يمدّده. */
  start: () => void;
  /** يلغي العدّ؛ لا انتهاء بعده. */
  clear: () => void;
  /** هل انتهى الحدّ فعلاً (استُدعي `onExpire`)؟ */
  expired: () => boolean;
  /** هل العدّ جارٍ الآن (بدأ ولم ينته ولم يُلغَ)؟ */
  running: () => boolean;
}

/** مؤقت قابل للحقن: الإنتاج يستخدم `globalThis`، والاختبار مؤقتاً وهمياً. */
export interface AdDeadlineTimer {
  set: (run: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

const defaultTimer: AdDeadlineTimer = {
  set: (run, ms) => globalThis.setTimeout(run, ms),
  clear: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createAdDeadline(input: {
  ms?: number;
  onExpire: () => void;
  timer?: AdDeadlineTimer;
}): AdDeadline {
  const ms = Number.isFinite(input.ms)
    ? Math.max(1, Math.trunc(input.ms as number))
    : AD_REQUEST_DEADLINE_MS;
  const timer = input.timer ?? defaultTimer;
  let handle: unknown = null;
  let started = false;
  let expired = false;
  let cleared = false;

  return {
    start(): void {
      if (started || cleared || expired) return;
      started = true;
      handle = timer.set(() => {
        handle = null;
        if (cleared || expired) return;
        expired = true;
        try {
          input.onExpire();
        } catch {
          // انتهاء الحدّ لا يرمي: الطلب يُنهى بأي حال.
        }
      }, ms);
    },
    clear(): void {
      cleared = true;
      if (handle === null) return;
      const current = handle;
      handle = null;
      timer.clear(current);
    },
    expired(): boolean {
      return expired;
    },
    running(): boolean {
      return started && !expired && !cleared;
    },
  };
}
