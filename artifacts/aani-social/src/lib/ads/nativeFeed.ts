/**
 * إعلان Native داخل تدفق Feed وشريحة Reels على Android/iOS عبر `NativeAdFeed`
 * في `@capacitor-community/admob@8.5.1` (موثَّق رسمياً في docs/native-ads.md).
 *
 * - الإضافة ترسم أصول الإعلان داخل SDK جوجل (NativeAdView) فوق WebView،
 *   والتكامل عنصر عادي يُمرَّر إلى `attach(slotKey, element)`.
 * - قالب Medium يدعم الفيديو (Small لا يدعمه ويفشل تحميله) — نستخدم Medium.
 * - هذا الإصدار لا يدعم virtual scroll: لذلك لا تُعاد شرائح مفكوكة ولا تُطلب
 *   إعلانات لعناصر مُعادة الاستخدام. الشريحة الواحدة في الريلز عنصر ثابت
 *   الارتفاع داخل جذر تمرير عمودي واحد، و`androidScrollSnapshot` على Android
 *   يجعل السحب الذي يبدأ فوق الإعلان يُسلَّم إلى WebView فلا يتوقف التمرير.
 * - مدير واحد لكل شاشة (الإضافة تسمح بمديرين): كل بطاقة تُرفق عنصرها
 *   بمفتاح شريحة ثابت وفريد، ولا يُنشأ مدير لكل بطاقة.
 * - إعلانات الإضافة تمضي فوق كل نوافذ التطبيق، فلا بد من pause عند فتح
 *   نافذة/قائمة تغطي الإعلان وresume عند إغلاقها (يُدار ذلك هنا).
 * - الظهور لا يُؤكَّد عند الإنشاء ولا عند الإرفاق: `nativeAdImpression`
 *   (NativeAdPluginEvents.AdImpression في 8.5.1) هو حدث الظهور الموثّق
 *   الوحيد، و`nativeAdPaid` حدث إيراد لا ظهور، و`nativeAdFailedToLoad`
 *   فشل تحميل يُخفي البطاقة ويحرّر حجزها.
 * - **الإلغاء صريح لا مشتق من التحميل**: الشريحة تُلغى بـ`cancel` (أو بالفصل)
 *   فتتجاهل `dispatch` ظهورها وإيرادها المتأخرين، بلا فصل العنصر وبلا تحرير
 *   مقعد الطابور. وانتهاء التحميل الطبيعي ليس إلغاءً: أحداث الشريحة النشطة
 *   بعده تُمرَّر، لأن الظهور الموثّق يصل غالباً بعد `nativeAdLoaded`.
 * - **الإلغاء يسبق الإرفاق**: لكل مفتاح جيل إلغاء يُقرأ قبل أول انتظار في
 *   `attach`، ويُفحص بعد `ensureReady` وبعد انتظار تحميل سابق وبعد `pause`
 *   وقبل الإرفاق. فإلغاء أثناء تعليق أي منها لا يبدأ طلب إعلان ولا يعيد
 *   تنشيط إعلان أُلغي، وإرفاق جديد بعد الإلغاء يقرأ جيلاً أحدث فيعمل عادياً.
 * - **تجهيز محدود**: `ensureReady` و`pause` تُحدّان بـ
 *   `NATIVE_FEED_PREPARE_TIMEOUT_MS`، وانتظار تحميل سابق محدود بمهلة التحميل
 *   نفسها — فلا يبقى مقعد الطابور محجوزاً بلا نهاية إن لم تُحسم عملية لا يعطي
 *   الجسر إلغاءً لها، ولا تتوقف بقية الإعلانات بعدها.
 * - **إنشاء محدود**: `api.create` نفسه يُحدّ بمهلة التجهيز نفسها؛ عند المهلة
 *   يبقى مقعد الجلسة محجوزاً (قد يُنشئ الطلب المتأخر مقبضاً يملكه)، ولا يُنشأ
 *   بديل لنفس التدفق قبل حسم الطلب وتنظيف مقبضه المحتمل عبر مسار retirement،
 *   ولا يُعرَض المقبض المتأخر على صاحبه ولا تُستدعى عليه عملية عادية.
 * - **التدمير ينتظر التجهيز الجاري**: `destroy` يُعلن أولاً فلا تسجيل مستمع
 *   ولا إرفاق ولا تحميل ولا فصل ولا إعادة تحميل بعده، ثم ينتظر نهايات التجهيز
 *   والإخفاء والإرفاق والتحميل والفصل وإعادة التحميل بحدّ. ولا يهدم المقبض ما
 *   دامت أيٌّ منها تستخدمه: كل عملية تنتهي تعيد تقييم التدمير، فيُهدم مرة
 *   واحدة بعد نهايتها كلها. وتسجيل مستمع اكتمل بعد الطلب يُزيل نفسه ولا يدخل
 *   قائمة سبق إفراغها، فلا يتسرّب مستمع ولا يُستدعى `handle.destroy()` على
 *   مقبض ما زال مستخدماً.
 * - `invalidateLayout` يُمرَّر إلى الإضافة بعد تغيّر تخطيط يقوده التطبيق
 *   (تبديل الشريحة الظاهرة) فيُعاد القياس بلا إعادة إنشاء ولا طلب ثانٍ.
 * - مهلة تحميل آمنة (`NATIVE_FEED_LOAD_TIMEOUT_MS`): إن لم يصل نهاية تحميل
 *   (`nativeAdLoaded`/`nativeAdFailedToLoad`) تُحسم الشريحة بفشل مرة واحدة،
 *   فينتهي وعدها ويُحرَّر مقعد الطابور، فلا يعلق إعلان تالٍ على تحميل ميت.
 * - الحجز يقع في مسار الواجهة بعد قبول مقعد الطابور (`NativeAdFrame`/`ReelAdSlide`)،
 *   فلا تحجز فتحة تنتظر مقعد الطابور، وتُجدَّد صلاحيته (دقيقتان) قبل انتهائها
 *   بهامش آمن، وتبقى صلاحية مخزون Google (ساعة) منفصلة عنه.
 */

import { sanitizeAdDiagnosticText } from './adDiagnosticSanitize';
import { AD_RESERVATION_TTL_MS } from './types';

/**
 * يستخرج سياق خطأ منقّى للتسجيل: لا يُسجَّل كائن error الخام، وتبقى أسماء
 * المفاتيح ظاهرة مع حجب قيمها الحساسة عبر المنقّي الموحّد.
 */
function describeNativeFeedLogError(error: unknown): string {
  const sanitize = (value: unknown, maxLength = 300): string => (
    sanitizeAdDiagnosticText(value, maxLength) ?? ''
  );
  if (typeof error === 'string') {
    return sanitize(error) || '[محجوب]';
  }
  if (error instanceof Error) {
    const name = sanitize(error.name, 40) || 'Error';
    const message = sanitize(error.message);
    return message ? `${name}: ${message}` : name;
  }
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const code = record.code !== undefined ? sanitize(String(record.code), 40) : '';
    const domain = typeof record.domain === 'string' ? sanitize(record.domain, 120) : '';
    const messageValue = record.message ?? record.errorMessage;
    const message = typeof messageValue === 'string'
      ? sanitize(messageValue)
      : messageValue instanceof Error
        ? sanitize(messageValue.message)
        : '';
    const parts: string[] = [];
    if (code) parts.push(`code=${code}`);
    if (domain) parts.push(`domain=${domain}`);
    if (message) parts.push(`message=${message}`);
    if (parts.length > 0) return parts.join(' ');
    try {
      return sanitize(JSON.stringify(error)) || '[محجوب]';
    } catch {
      return '[محجوب]';
    }
  }
  if (error !== undefined && error !== null) {
    return sanitize(String(error)) || '[محجوب]';
  }
  return '[محجوب]';
}

/**
 * حجز الظهور وربطه بدورة حياة Native Feed: حجز قبل الإنشاء، وتأكيد واحد عند
 * حدث الظهور الموثّق، وتحرير عند الفشل أو الإزالة بلا ظهور.
 */
export type NativeFeedReservation =
  | { allowed: true; impressionId: string }
  | { allowed: false; reason: string };

export interface NativeFeedRenewalTimer {
  set: (run: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

/** مؤقت الإنتاج لتجديد حجز الظهور قبل انتهاء صلاحيته (دقيقتان). */
export const nativeFeedReservationTimer: NativeFeedRenewalTimer = {
  set: (run, ms) => globalThis.setTimeout(run, ms),
  clear: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** هامش التجديد قبل انتهاء حجز الظهور (30 ثانية من دقيقتين). */
export const AD_RESERVATION_RENEW_BEFORE_MS = 30_000;

export interface NativeFeedImpressionDeps {
  reserve: () => Promise<NativeFeedReservation>;
  confirm: (impressionId: string) => Promise<boolean>;
  cancel: (impressionId: string) => Promise<boolean>;
  /** ساعة قابلة للحقن (اختبار انتهاء الصلاحية). */
  now?: () => number;
  /** مؤقت التجديد الآمن قبل انتهاء الحجز؛ غيابه = بلا تجديد تلقائي (الاختبارات القديمة). */
  timer?: NativeFeedRenewalTimer;
  /** صلاحية الحجز بالمللي ثانية (اختبار)؛ الافتراضي دقيقتان. */
  ttlMs?: number;
  /** التجديد قبل انتهاء الصلاحية بالمللي ثانية (اختبار)؛ الافتراضي 30 ثانية. */
  renewBeforeMs?: number;
  /** تجديد الحجز عند الظهور إن انتهى (Feed)؛ غيابه = لا تأكيد بعد انتهاء الحجز. */
  renewOnImpression?: boolean;
}

/** مهلة الحجز في الخادم: دقيقتان في `aani_ads_reserve_impression`. */

export interface NativeFeedImpressionTracker {
  /** يحجز مكاناً في السقف اليومي؛ لا إعلان إن رُفض الحجز. */
  start(): Promise<NativeFeedReservation>;
  /** يؤكد الظهور مرة واحدة بعد `nativeAdImpression` فقط. */
  impression(): Promise<void>;
  /** يحرّر الحجز إن لم يقع ظهور (فشل/إزالة/إلغاء). */
  cancel(): Promise<void>;
  /** يجدّد الحجز قبل انتهاء صلاحيته بلا تأكيد ظهور. */
  renew(): Promise<boolean>;
  confirmed(): boolean;
}

/**
 * متتبع ظهور Native Feed — نقي بلا SDK ولا شبكة (يُختبر بدوال محقونة).
 *
 * - لا تأكيد بلا حدث ظهور، ولا تأكيد مرتين لنفس الحجز، ولا تحرير بعد تأكيد.
 * - تكرار حدث الظهور لا يزيد التأكيد، وفشل التأكيد لا يتحول إلى ظهور موثّق.
 * - التحرير مرة واحدة فقط لكل حجز، وبعد التأكيد لا معنى له فلا يُرسل.
 * - إزالة البطاقة أثناء الحجز: يُحرَّر الحجز بعد وصوله، فلا يبقى حجز معلّقاً
 *   حتى انتهاء مدته، ولا تأكيد بعد ذلك.
 * - **صلاحية الحجز (دقيقتان) منفصلة عن دورة تجهيز إعلان Google (ساعة)**:
 *   التجديد يقع قبل انتهاء الحجز بهامش آمن؛ وعند الظهور إن انتهى الحجز (Feed)
 *   يُجدَّد ثم يُؤكَّد المؤكد الجديد مرة واحدة. وإن رُفض التجديد أو تعذّر فلا
 *   تأكيد بلا حجز صالح — لا ظهور محتسب دون تأكيد خادمي صالح.
 */
export function createNativeFeedImpressionTracker(
  deps: NativeFeedImpressionDeps,
): NativeFeedImpressionTracker {
  let reservation: NativeFeedReservation | null = null;
  let starting: Promise<NativeFeedReservation> | null = null;
  let renewal: Promise<boolean> | null = null;
  let impressionTask: Promise<void> | null = null;
  let confirmedFlag = false;
  let confirmAttempted = false;
  /** تأكيد ظهر جارٍ: نتيجته هي المرجع، فلا يُرسل تحرير متعارض معه. */
  let confirmPending = false;
  let cancelRequested = false;
  let reservedAt = 0;
  let renewalHandle: unknown = null;
  let renewalScheduled = false;
  const releasedIds = new Set<string>();
  const now = deps.now ?? Date.now;
  const ttlMs = Number.isFinite(deps.ttlMs)
    ? Math.max(1, Math.trunc(deps.ttlMs as number))
    : AD_RESERVATION_TTL_MS;
  const renewBeforeMs = Number.isFinite(deps.renewBeforeMs)
    ? Math.max(0, Math.min(ttlMs - 1, Math.trunc(deps.renewBeforeMs as number)))
    : Math.max(0, Math.min(AD_RESERVATION_RENEW_BEFORE_MS, Math.floor(ttlMs / 2)));

  /** هل انتهت صلاحية الحجز (مهلة الخادم)؟ بعدها لا تأكيد إلا بتجديد صالح. */
  const expired = (): boolean => (
    reservedAt > 0 && now() - reservedAt >= ttlMs
  );

  const clearRenewal = (): void => {
    if (!renewalScheduled) return;
    renewalScheduled = false;
    const handle = renewalHandle;
    renewalHandle = null;
    if (handle === null || !deps.timer) return;
    try {
      deps.timer.clear(handle);
    } catch {
      // فشل إلغاء المؤقّت لا يمسّ الحجز.
    }
  };

  const scheduleRenewal = (): void => {
    clearRenewal();
    if (!deps.timer || !reservation?.allowed) return;
    if (confirmedFlag || confirmAttempted || cancelRequested) return;
    const delay = Math.max(1, ttlMs - renewBeforeMs);
    renewalHandle = deps.timer.set(() => {
      renewalScheduled = false;
      renewalHandle = null;
      void renewNow();
    }, delay);
    renewalScheduled = true;
  };

  /** يحرّر حجزاً واحداً بمعرّفه مرة واحدة فقط، ولا يرمي. */
  async function releaseId(impressionId: string): Promise<void> {
    if (!impressionId || releasedIds.has(impressionId)) return;
    releasedIds.add(impressionId);
    try {
      await deps.cancel(impressionId);
    } catch {
      // فشل التحرير يترك الحجز ينتهي بمدته (دقيقتان) ولا يُحتسب ظهوراً.
    }
  }

  /** يحرّر الحجز الحالي إن وُجد ولم يُثبَّت ولم يكن تأكيد جارٍ. */
  async function releaseCurrent(): Promise<void> {
    const current = reservation;
    if (!current || !current.allowed) return;
    if (confirmPending || confirmedFlag) return;
    await releaseId(current.impressionId);
  }

  /**
   * تجديد آمن: يحرّر الحجز القديم ثم يحجز جديداً قبل انتهاء الصلاحية. لا
   * تأكيد هنا؛ وإن جاء إلغاء أثناء الانتظار يُحرَّر الجديد ولا يُثبَّت ظهور.
   */
  function renewNow(): Promise<boolean> {
    if (confirmedFlag || confirmAttempted || cancelRequested || confirmPending) {
      return Promise.resolve(false);
    }
    if (renewal) return renewal;
    let task!: Promise<boolean>;
    task = (async (): Promise<boolean> => {
      if (starting) {
        try {
          await starting;
        } catch {
          return false;
        }
      }
      if (confirmedFlag || confirmAttempted || cancelRequested) return false;
      if (!reservation?.allowed) return false;
      const current = reservation;
      clearRenewal();
      await releaseId(current.impressionId);
      if (confirmedFlag || confirmAttempted || cancelRequested) return false;
      let fresh: NativeFeedReservation;
      try {
        fresh = await deps.reserve();
      } catch {
        fresh = { allowed: false, reason: 'error' };
      }
      reservation = fresh;
      if (confirmedFlag || confirmAttempted || cancelRequested) {
        if (fresh.allowed) await releaseId(fresh.impressionId);
        return false;
      }
      if (!fresh.allowed) {
        clearRenewal();
        return false;
      }
      reservedAt = now();
      scheduleRenewal();
      return true;
    })().finally(() => {
      if (renewal === task) renewal = null;
    });
    renewal = task;
    return task;
  }

  async function runImpression(): Promise<void> {
    if (confirmedFlag || confirmAttempted || cancelRequested) return;
    if (starting) {
      try {
        await starting;
      } catch {
        return;
      }
    }
    if (renewal) {
      try {
        await renewal;
      } catch {
        // فشل التجديد لا يُثبّت ظهوراً.
      }
    }
    if (confirmedFlag || confirmAttempted || cancelRequested) return;
    if (!reservation || !reservation.allowed) return;
    if (expired()) {
      if (!deps.renewOnImpression) {
        await releaseCurrent();
        return;
      }
      // انتهى الحجز قبل الظهور (تطبيق في الخلفية مثلاً): يُجدَّد الآن، ولا
      // يُثبَّت ظهور إلا بحجز صالح؛ وإن رُفض التجديد فلا تأكيد.
      const renewed = await renewNow();
      if (!renewed || confirmedFlag || confirmAttempted || cancelRequested) return;
    }
    if (!reservation || !reservation.allowed) return;
    if (expired()) {
      await releaseCurrent();
      return;
    }
    confirmAttempted = true;
    confirmPending = true;
    clearRenewal();
    const impressionId = reservation.impressionId;
    let confirmed = false;
    try {
      confirmed = await deps.confirm(impressionId);
    } catch {
      // فشل التأكيد لا يُعلن ظهوراً: يُحرَّر الحجز بعده مرة واحدة.
      confirmed = false;
    } finally {
      // انتهى طلب التأكيد: يُسمح بالتحرير بعده فقط، ونتيجته هي المرجع.
      confirmPending = false;
    }
    if (confirmed) {
      confirmedFlag = true;
      return;
    }
    // رفض الخادم (حجز منتهٍ/غير مملوك/شبكة) أو فشل: تحرير واحد لا انتظار.
    await releaseCurrent();
  }

  return {
    start() {
      if (reservation) return Promise.resolve(reservation);
      if (starting) return starting;
      starting = deps.reserve()
        .catch((): NativeFeedReservation => ({ allowed: false, reason: 'error' }))
        .then(async (result) => {
          reservation = result;
          starting = null;
          if (result.allowed) {
            reservedAt = now();
            // أُزيلت البطاقة أثناء الحجز: يُحرَّر ما وصل الآن، ولا إعلان.
            if (cancelRequested) await releaseCurrent();
            else scheduleRenewal();
          }
          return result;
        });
      return starting;
    },
    impression() {
      if (impressionTask) return impressionTask;
      impressionTask = runImpression().finally(() => {
        impressionTask = null;
      });
      return impressionTask;
    },
    async cancel() {
      // يُسجَّل الطلب أولاً: إزالة البطاقة أثناء الحجز/التجديد تُحرَّر عند وصوله.
      cancelRequested = true;
      clearRenewal();
      await releaseCurrent();
    },
    renew() {
      return renewNow();
    },
    confirmed() {
      return confirmedFlag;
    },
  };
}

export interface NativeFeedPaidEvent {
  valueMicros?: number;
  currencyCode?: string;
}

/**
 * حدث ظهور Native موثّق (NativeAdPluginEvents.AdImpression = ‏'nativeAdImpression'
 * في 8.5.1): يحمل feedId وslotKey معرّف الشريحة المنطقي.
 */
export interface NativeFeedImpressionEvent {
  feedId?: unknown;
  slotKey?: unknown;
}

export interface NativeFeedHandle {
  remove(): Promise<void>;
}

export interface NativeFeedSessionHandle {
  attach?(slotKey: string, element: unknown): Promise<void> | void;
  detach?(element: unknown): Promise<void> | void;
  /** `NativeAdFeed.reload`: explicitly starts the SDK load for a nearby slot. */
  reload?(slotKey: string): Promise<void> | void;
  addListener?(
    event: string,
    listener: (event: unknown) => void,
  ): Promise<NativeFeedHandle>;
  pause?(): Promise<void>;
  resume?(): void;
  /** إعادة قياس بعد تغيّر تخطيط يقوده التطبيق (بلا طلب إعلان جديد). */
  invalidateLayout?(): Promise<void>;
  destroy(): Promise<void>;
}

/** مستطيل منطقة العرض المتاحة للإعلان (بكسل CSS). */
export interface NativeFeedVisibleArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * خيارات إنشاء `NativeAdFeed` للموضع: لقطة التمرير على Android وحده، وبلا
 * `visibleArea`.
 *
 * الإضافة 8.5.1 تحسب في `dist/esm/native-ads/native-ad-feed.js`:
 *   `androidScrollSnapshot: options.androidScrollSnapshot && !options.visibleArea`
 * فتمرير الاثنين معاً يُبطل اللقطة صامتاً. لذلك:
 *   - Feed (`NativeAdFrame`) بلا `visibleArea`: لقطة على Android وحده، وiOS بلا
 *     لقطة (لا تغيير على iOS).
 *   - Reels (`ReelAdSlide`) يمرّر `visibleArea` للقصّ على نافذة العرض: يبقى عَلَم
 *     اللقطة في `createOptions` كما هو، لكن الإضافة 8.5.1 تعطّله لأن `visibleArea`
 *     موجود. هذا حدّ في الإضافة 8.5.1 لا في التطبيق، ولا يُدَّعى أن الاثنين
 *     يعملان معاً في هذا الإصدار.
 */
export function nativeFeedCreateOptions(
  platform: 'android' | 'ios' | null,
  hasVisibleArea: boolean,
): { androidScrollSnapshot: true } | undefined {
  return platform === 'android' && !hasVisibleArea
    ? { androidScrollSnapshot: true }
    : undefined;
}

export interface NativeFeedApi {
  /** `NativeAdFeed.create` من الإضافة (Medium template في القالب). */
  create(options: {
    feedId: string;
    adId: string;
    template: unknown;
    style?: Record<string, unknown>;
    /** Android وحده: صورة مؤقتة أثناء التمرير حتى يتوقف. */
    androidScrollSnapshot?: boolean;
    /** منطقة العرض المتاحة؛ تُقرأ عند كل تحديث موضع. */
    visibleArea?: () => NativeFeedVisibleArea;
  }): Promise<NativeFeedSessionHandle>;
  /** `NativeAdTemplate.Medium` (المقاس 320px ويدعم الفيديو). */
  mediumTemplate: unknown;
  /**
   * `NativeAdTemplate.Small` (المقاس 120px) لموضع داخل نافذة (بانر الشعبية)؛
   * غيابه يعني Medium وحده، فلا يُمرَّر قالب غير موجود.
   */
  smallTemplate?: unknown;
}

export type NativeFeedReason = 'unsupported' | 'no_provider' | 'error';

/** حالة فشل التحميل الأصلي: مهلة، أو حدث/خطأ SDK، أو إلغاء. */
export type NativeFeedFailureState = 'timeout' | 'sdk' | 'cancelled';

/** تفاصيل فشل الشريحة (تشخيصية فقط؛ بلا أثر في دورة الإعلان). */
export interface NativeFeedLoadFailure {
  state: NativeFeedFailureState;
  /** الحدث/الاستثناء الأصلي من SDK أو الجسر إن وُجد. */
  error?: unknown;
  /** العملية الحقيقية التي فشلت أو انتهت مهلتها (تشخيص فقط). */
  operation?: 'ready' | 'pause' | 'attach' | 'reload' | 'load' | 'create';
  /** هل العملية الأصلية ما زالت معلّقة بعد انتهاء المهلة؟ */
  nativePending?: boolean;
  /** هل وصل حدث التحميل (nativeAdLoaded/nativeAdFailedToLoad)؟ */
  loadEventReceived?: boolean;
  /** نتيجة العملية: timeout أو rejected. */
  result?: 'timeout' | 'rejected';
  /** وقت البدء والمدة المنقضية عند توفرها. */
  startedAt?: number;
  elapsedMs?: number;
}

/** معالجات شريحة واحدة: تُنسب إليها الأحداث بعد التحقق من هويتها. */
export type NativeFeedLoadOutcome = 'loaded' | 'failed';

export interface NativeFeedSlotHandlers {
  onImpression?: (event: NativeFeedImpressionEvent) => void;
  onPaid?: (event: NativeFeedPaidEvent) => void;
  /** فشل تحميل هذه الشريحة: يستقبل حدث SDK الأصلي (payload). */
  onFailed?: (event?: unknown) => void;
  /** نهاية طلب SDK الفعلي، حتى لو فُصل العنصر قبل الحدث (مع تفاصيل الفشل). */
  onLoadSettled?: (outcome: NativeFeedLoadOutcome, failure?: NativeFeedLoadFailure) => void;
}

export interface NativeFeedManager {
  readonly feedId: string;
  /**
   * يسجّل المستمعات الأساسية مرة واحدة. يعيد false إذا فشل تسجيل
   * `nativeAdImpression` أو `nativeAdFailedToLoad`، فلا يُرفق إعلان ولا تظهر
   * بطاقة، ويُعاد الإنشاء عند المحاولة التالية.
   */
  ready(): Promise<boolean>;
  /**
   * يرفق عنصر شريحة بمفتاح ثابت وفريد. يعيد false إذا تعذّرالرفق أو فشل
   * تسجيل المستمعات (فلا إعلان ولا بطاقة فارغة).
   */
  attach(
    slotKey: string,
    element: unknown,
    handlers?: NativeFeedSlotHandlers,
  ): Promise<boolean>;
  detach(slotKey: string): Promise<void>;
  /**
   * يُلغي الشريحة: أحداث الظهور/الإيراد المتأخرة منها لا تُبلَّغ، ولا يُفصل
   * العنصر ولا يُحرَّر مقعد الطابور (العملية الأصلية قد تكون جارية). آمن ومتكرر.
   */
  cancel(slotKey: string): void;
  /** يبدأ طلب SDK لهذا الموضع صراحةً، ويعيد false عند تعذّر بدء التحميل. */
  reload(slotKey: string): Promise<boolean>;
  /**
   * يوقف الإعلان وينتظر اكتمال الإخفاء. يعيد false إذا فشل `handle.pause()`،
   * فلا يُعدّ الإيقاف ناجحاً ويُمنع الإرفاق والاستئناف حتى تنجح محاولة تالية.
   */
  pause(): Promise<boolean>;
  /**
   * يستأنف إن كان موقوفاً ونجح إيقافه، ولا يستأنف قبل اكتمال إخفاء جارٍ أو
   * بعد فشله أو مع نافذة مفتوحة. يعيد true فقط إذا وقع الاستئناف الآن؛
   * وإلا false (الطلب مؤجَّل حتى ينتهي الإخفاء الجاري).
   */
  resume(): boolean;
  /** هل فشل الإيقاف فمنع الاستئناف (حالة آمنة: لا إعلان فوق نافذة)؟ */
  blocked(): boolean;
  /** تغيّر تغطية النوافذ: إيقاف متزامن/استئناف مرة واحدة لكل تحوّل. */
  markOverlay(open: boolean): void;
  /**
   * يعيد القياس بعد تغيّر تخطيط يقوده التطبيق (تبديل الشريحة الظاهرة). يعيد
   * true فقط إذا وقع القياس؛ ولا يطلب إعلاناً جديداً ولا يمسّ الحجز.
   */
  invalidateLayout(): Promise<boolean>;
  destroy(): Promise<void>;
  /** عدد الشرائح المرفقة (تشخيص واختبار). */
  attached(): number;
  /** تفاصيل آخر فشل لهذه الشريحة إن وُجدت (تشخيص محلي فقط). */
  failure(slotKey: string): NativeFeedLoadFailure | null;
  /** خطأ إنشاء/تهيئة المدير الأصلي إن وُجد (تسجيل المستمعات أو إيقاف الإنشاء). */
  initializationError?(): unknown;
  /** يعلّم فشل التهيئة/حجرها: لا عملية جديدة تُقبل عليه حتى انتهاء تنظيفه. */
  quarantine?(): void;
}

/** تنظيف لا يرمي: فشل detach/remove/destroy لا يُسقط التخلص من الموارد. */
async function quietly(run: () => Promise<void> | void): Promise<void> {
  try {
    await run();
  } catch {
    // التنظيف فشل: لا شيء يُعاد، والموارد تبقى مسؤولية الإضافة.
  }
}

/** هوية الحدث: تدفق + شريحة معاً. غياب أحدهما = حدث غير موثوق. */
function readEventIdentity(
  event: unknown,
): { feedId: string; slotKey: string } | null {
  if (!event || typeof event !== 'object') return null;
  const record = event as { feedId?: unknown; slotKey?: unknown };
  const feedId = typeof record.feedId === 'string' ? record.feedId.trim() : '';
  const slotKey = typeof record.slotKey === 'string' ? record.slotKey.trim() : '';
  if (!feedId || !slotKey) return null;
  return { feedId, slotKey };
}

/** عناصر الإيراد من الحدث (بلا افتراض شكل الحدث). */
function readPaidEvent(event: unknown): NativeFeedPaidEvent {
  if (!event || typeof event !== 'object') return {};
  const record = event as { valueMicros?: unknown; currencyCode?: unknown };
  return {
    valueMicros: typeof record.valueMicros === 'number' ? record.valueMicros : undefined,
    currencyCode: typeof record.currencyCode === 'string' ? record.currencyCode : undefined,
  };
}

/** شبكة تغطية الإعلان: تُحقن في الاختبارات بدل مراقب الصفحة. */
export interface NativeFeedOverlayState {
  /** هل توجد نافذة/قائمة تغطي الإعلان الآن؟ */
  open(): boolean;
  /** يُشترك في تغيّر الحالة؛ يعيد دالة إلغاء الاشتراك. */
  watch?(listener: (open: boolean) => void): () => void;
}

/**
 * مدير إعلانات تدفق واحد — نقي: يُنشأ حول مقبض جلسة مُحقون.
 *
 * - مستمعو الإضافة يُسجَّلون مرة واحدة للمدير، وتُزال كلها عند destroy.
 * - فشل تسجيل `nativeAdImpression` أو `nativeAdFailedToLoad` يجعل المدير
 *   غير صالح: لا إرفاق ولا بطاقة، وتُزال المستمعات الجزئية ويُدمَّر المقبض
 *   (فيُعاد الإنشاء عند المحاولة التالية). `nativeAdPaid` اختياري.
 * - حدث أي شريحة لا يمسّ شريحة أخرى: يُتحقق من feedId وslotKey معاً.
 * - pause/resume يُمرَّران للإضافة مرة واحدة لكل تحوّل، وفتح نافذة/قائمة
 *   يوقف العرض قبل الإرفاق ويبقى موقوفاً حتى إغلاق آخر نافذة.
 * - سباق الإغلاق أثناء الإخفاء: إغلاق آخر نافذة و`handle.pause()` جارٍ لا
 *   يستدعي `handle.resume()` قبل اكتماله؛ يُؤجَّل الطلب ثم تُقرأ حالة النوافذ
 *   من جديد، فلا استئناف مبكر ولا استئناف مكرر.
 */
/**
 * مهلة تحميل إعلان Native: إن لم يصل حدث نهاية التحميل (`nativeAdLoaded` أو
 * `nativeAdFailedToLoad`) تُحسم الشريحة بفشل، فيُحرَّر مقعد الطابور ولا يبقى
 * تحميل معلّق يمنع الإعلانات التالية. وهي أقصر من صلاحية حجز الظهور في الخادم
 * (دقيقتان)، فلا يظهر إعلان بحجز منتهٍ.
 */
export const NATIVE_FEED_LOAD_TIMEOUT_MS = 10_000;

/**
 * صلاحية مخزون Google Native: الإعلان الأصلي المحمَّل غير المستهلك ينتهي بعد
 * ساعة (سياسة Google Native Ads)، فيُنظَّف ويُعاد تجهيزه قبل أن يصل المستخدم.
 */
export const AD_NATIVE_INVENTORY_VALIDITY_MS = 60 * 60 * 1000;

/**
 * مهلة تجهيز الشريحة قبل الإرفاق: تسجيل المستمعين (`ensureReady`) وانتظار
 * `handle.pause()`.
 *
 * الإضافة لا تعطي إلغاءً لهذه الخطوات، فإن لم تُحسم بقيت مهمة الطابور محجوزة
 * بلا نهاية فتوقفت الإعلانات التالية كلها. انتهاء المهلة = لا إرفاق في هذه
 * المحاولة، والعملية المتأخرة تُهمل ولا تبدأ طلب إعلان بعد الإلغاء.
 */
export const NATIVE_FEED_PREPARE_TIMEOUT_MS = 4_000;

type InitialOperationResult = 'success' | 'failed' | 'timeout';

/**
 * ينتظر عملية التهيئة الأولية بحدّ `prepareTimeoutMs` نفسه، ويعيد نتيجتها
 * المحكومة للطلب الأول، والعملية الأصلية تبقى متتبَّعة بعد المهلة.
 */
function waitInitialOperation(
  operation: Promise<boolean>,
  timeoutMs: number,
): Promise<InitialOperationResult> {
  if (!(timeoutMs > 0)) {
    return operation.then(
      (ok) => (ok ? 'success' : 'failed'),
      () => 'failed',
    );
  }
  return new Promise<InitialOperationResult>((resolve) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (result: InitialOperationResult): void => {
      if (done) return;
      done = true;
      if (timer !== null) clearTimeout(timer);
      resolve(result);
    };
    timer = setTimeout(() => finish('timeout'), timeoutMs);
    void operation.then(
      (ok) => finish(ok ? 'success' : 'failed'),
      () => finish('failed'),
    );
  });
}

type HandleCreationResult =
  | { status: 'success'; handle: NativeFeedSessionHandle }
  | { status: 'failed'; error: unknown }
  | { status: 'timeout' };

/**
 * يحدّ انتظار `api.create` نفسه بمهلة التجهيز نفسها، ويعيد نتيجته المحكومة
 * للطلب الأول مع الحفاظ على خطأ الرفض، والعملية الأصلية تبقى متتبَّعة بعد المهلة.
 */
function waitHandleCreation(
  operation: Promise<NativeFeedSessionHandle>,
  timeoutMs: number,
): Promise<HandleCreationResult> {
  if (!(timeoutMs > 0)) {
    return operation.then(
      (handle): HandleCreationResult => ({ status: 'success', handle }),
      (error): HandleCreationResult => ({ status: 'failed', error }),
    );
  }
  return new Promise<HandleCreationResult>((resolve) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (result: HandleCreationResult): void => {
      if (done) return;
      done = true;
      if (timer !== null) clearTimeout(timer);
      resolve(result);
    };
    timer = setTimeout(() => finish({ status: 'timeout' }), timeoutMs);
    void operation.then(
      (handle) => finish({ status: 'success', handle }),
      (error) => finish({ status: 'failed', error }),
    );
  });
}

function nativeFeedInitializationTimeoutError(
  operation: 'create' | 'ready' | 'pause',
): Error {
  return new Error(`native feed initialization timed out during ${operation}`);
}

/**
 * حد SDK للإضافة 8.5.1: مديران NativeAdFeed نشطان معاً على الأكثر
 * (`MAX_ACTIVE_FEEDS = 2` في `native-ad-feed.ts` و`NativeAdFeedSessions.kt`).
 * التطبيق له ثلاثة تدفقات (Feed وReels والشعبية)، فلا يُنشأ الثالث قبل أن ينتهي
 * `destroy()` لمدير سابق فعلاً — الحدّ داخل الإضافة لا يُغيّر هنا، بل ننتظر مقعداً.
 */
export const MAX_ACTIVE_NATIVE_FEED_SESSIONS = 2;
let activeFeedSessions = 0;
const feedSessionWaiters: Array<() => void> = [];

/** يحجز مقعد جلسة نشطة بعد انتظار انتهاء Destroy لمدير سابق فعلاً. */
async function acquireFeedSessionSlot(): Promise<void> {
  while (activeFeedSessions >= MAX_ACTIVE_NATIVE_FEED_SESSIONS) {
    await new Promise<void>((resolve) => feedSessionWaiters.push(resolve));
  }
  activeFeedSessions += 1;
}

/** يحرّر مقعد جلسة واحدة ويوقظ منتظراً واحداً (الناجي يعيد فحص الحدّ). */
function releaseFeedSessionSlot(): void {
  if (activeFeedSessions <= 0) return;
  activeFeedSessions -= 1;
  const wake = feedSessionWaiters.shift();
  wake?.();
}

/**
 * يعدّ الجلسة نشطة من نجاح `api.create` حتى نجاح `destroy()` فعلاً (لا عند
 * طلب الإغلاق ولا عند رفض `raw.destroy()`)، فلا يُنشأ تدفق ثالث فوق حدّ
 * الإضافة دون إثبات تحرير المورد الأصلي.
 */
function wrapFeedSessionHandle(raw: NativeFeedSessionHandle): NativeFeedSessionHandle {
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    releaseFeedSessionSlot();
  };
  return {
    attach: raw.attach ? (slotKey, element) => raw.attach!(slotKey, element) : undefined,
    detach: raw.detach ? (element) => raw.detach!(element) : undefined,
    reload: raw.reload ? (slotKey) => raw.reload!(slotKey) : undefined,
    addListener: raw.addListener
      ? (event, listener) => raw.addListener!(event, listener)
      : undefined,
    pause: raw.pause ? () => raw.pause!() : undefined,
    resume: raw.resume ? () => raw.resume!() : undefined,
    invalidateLayout: raw.invalidateLayout
      ? () => raw.invalidateLayout!()
      : undefined,
    destroy: async () => {
      // المقعد لا يُحرَّر إلا بعد نجاح raw.destroy() فعلاً: رفض التدمير يبقيه
      // محجوزاً (ولا finally هنا)، فلا يُنشأ تدفق ثالث بلا إثبات تحرير المورد.
      if (released) return;
      await raw.destroy();
      release();
    },
  };
}

export function createNativeFeedManager(input: {
  feedId: string;
  handle: NativeFeedSessionHandle;
  /** مهلة التحميل بالمللي ثانية؛ الافتراضي `NATIVE_FEED_LOAD_TIMEOUT_MS`. */
  loadTimeoutMs?: number;
  /** مهلة التجهيز قبل الإرفاق؛ الافتراضي `NATIVE_FEED_PREPARE_TIMEOUT_MS`. */
  prepareTimeoutMs?: number;
}): NativeFeedManager {
  const feedId = input.feedId.trim();
  const handle = input.handle;
  const loadTimeoutMs = Number.isFinite(input.loadTimeoutMs)
    ? Math.max(0, Math.trunc(input.loadTimeoutMs as number))
    : NATIVE_FEED_LOAD_TIMEOUT_MS;
  const prepareTimeoutMs = Number.isFinite(input.prepareTimeoutMs)
    ? Math.max(0, Math.trunc(input.prepareTimeoutMs as number))
    : NATIVE_FEED_PREPARE_TIMEOUT_MS;
  const slots = new Map<string, {
    element: unknown;
    handlers: NativeFeedSlotHandlers;
    /** ملغاة: لا ظهور ولا إيراد من أثر SDK بعد نهاية دورة الإعلان. */
    active: boolean;
  }>();
  /** تفاصيل آخر فشل لكل مفتاح (تُقرأ للتشخيص وحده، ولا تغيّر دورة الإعلان). */
  const failures = new Map<string, NativeFeedLoadFailure>();
  const pendingLoads = new Map<string, {
    promise: Promise<NativeFeedLoadOutcome>;
    settle: (outcome: NativeFeedLoadOutcome) => void;
    onLoadSettled: (
      outcome: NativeFeedLoadOutcome,
      failure?: NativeFeedLoadFailure,
    ) => void;
    /** مهلة التحميل: تُنهي الانتظار بفشل آمن فلا يبقى مقعد الطابور محجوزاً. */
    timeout: ReturnType<typeof setTimeout> | null;
    startedAt: number;
  }>();
  const listeners: NativeFeedHandle[] = [];
  /**
   * جيل الإلغاء لكل مفتاح شريحة.
   *
   * `cancel` (و`detach`) يرفعه، فأي إرفاق بدأ قبل الإلغاء لا يُكمل ولا يبدأ طلب
   * SDK بعده — حتى لو كان ينتظر `ensureReady` أو `pause` وقت الإلغاء، وحتى لو
   * لم تُنشأ شريحته بعد. وإرفاق جديد بعد الإلغاء يقرأ جيلاً أحدث فيعمل عادياً.
   */
  const cancelGeneration = new Map<string, number>();
  const generationOf = (key: string): number => cancelGeneration.get(key) ?? 0;
  const invalidate = (key: string): void => {
    cancelGeneration.set(key, generationOf(key) + 1);
  };
  /**
   * إرفاق جارٍ لكل مفتاح، وفصل وقع أثناءه: إرفاق متأخر لشريحة أُزيلت يُفصل
   * فوراً، فلا يبقى إعلان بعد إزالة عنصره.
   */
  const attachingKeys = new Set<string>();
  const removedWhileAttaching = new Set<string>();
  /** هل أُلغيت المحاولة منذ بدئها (أو أُدمّر المدير)؟ */
  const cancelledSince = (key: string, generation: number): boolean => (
    destroyed || generationOf(key) !== generation
  );
  /**
   * يحدّ انتظار التجهيز: انتهاؤه = لا إرفاق في هذه المحاولة. العملية المتأخرة
   * تُهمل (نتيجتها لا تسمح بإرفاق)، فلا يبقى مقعد الطابور محجوزاً بلا نهاية.
   */
  const bounded = <T>(
    work: Promise<T>,
    fallback: T,
    onTimeout?: () => void,
  ): Promise<T> => {
    if (!(prepareTimeoutMs > 0)) return work;
    return new Promise<T>((resolve) => {
      let done = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (value: T): void => {
        if (done) return;
        done = true;
        if (timer !== null) clearTimeout(timer);
        resolve(value);
      };
      timer = setTimeout(() => {
        // انتهت مهلة التجهيز: يُسجَّل السبب (مهلة) قبل تسوية الانتظار بفشل.
        onTimeout?.();
        finish(fallback);
      }, prepareTimeoutMs);
      void work.then(finish, () => finish(fallback));
    });
  };
  /** يُعاد تقييم التدمير عند نهاية أي عملية أصلية؛ يُوصل بعد تعريفه. */
  let nativeIdle = (): void => undefined;
  const settleLoad = (
    slotKey: string,
    outcome: NativeFeedLoadOutcome,
    failure?: NativeFeedLoadFailure,
  ): void => {
    const pending = pendingLoads.get(slotKey);
    if (!pending) return;
    pendingLoads.delete(slotKey);
    if (pending.timeout !== null) clearTimeout(pending.timeout);
    const details = failure ?? failures.get(slotKey);
    try {
      pending.onLoadSettled(outcome, details);
    } finally {
      pending.settle(outcome);
      nativeIdle();
    }
  };
  /**
   * مهلة تحميل آمنة: إن لم يصل `nativeAdLoaded` ولا `nativeAdFailedToLoad`
   * تُحسم الشريحة بفشل، فينتهي وعدها ويُحرَّر مقعد الطابور، فلا تعلق
   * الإعلانات التالية على تحميل لم يكتمل أبداً.
   */
  const timeoutLoad = (slotKey: string): void => {
    const pending = pendingLoads.get(slotKey);
    const elapsedMs = pending ? Math.max(0, Date.now() - pending.startedAt) : loadTimeoutMs;
    const failure: NativeFeedLoadFailure = {
      state: 'timeout',
      operation: 'load',
      nativePending: true,
      loadEventReceived: false,
      result: 'timeout',
      ...(pending ? { startedAt: pending.startedAt, elapsedMs } : { elapsedMs }),
    };
    failures.set(slotKey, failure);
    settleLoad(slotKey, 'failed', failure);
  };
  let readyState: 'idle' | 'ready' | 'failed' = 'idle';
  let readyPromise: Promise<boolean> | null = null;
  /** خطأ التهيئة الأصلي (تسجيل المستمعات أو إيقاف الإنشاء) للتشخيص فقط. */
  let initError: unknown;
  let destroyed = false;
  /** فشل تهيئة/حجر: لا عمليات جديدة على المدير ولا إعادة استخدامه. */
  let quarantined = false;
  /** نجح `handle.destroy()` فعلاً: المقعد لا يُحرَّر قبله، والفشل قابل لإعادة المحاولة. */
  let handleDestroyed = false;
  let handleDestroyAttempt: Promise<void> | null = null;
  /** محاولة التدمير الجارية: نداء متزامن يشاركها، وبعد فشلها تُعاد المحاولة. */
  let destroyTask: Promise<void> | null = null;
  /**
   * عمليات إرفاق أصلية بدأت وما زالت جارية: مهلة التحميل قد تنتهي قبل
   * `handle.attach`، فلا يكفي انتهاء `loaded` دليلاً على انتهاء الإرفاق.
   * التدمير ينتظرها، ولا يُترك إرفاق متأخر شريحة معلّقة بعد الإغلاق.
   */
  const pendingAttaches = new Set<Promise<unknown>>();
  let paused = false;
  let pauseAttempt: Promise<boolean> | null = null;
  /** فشل إخفاء الإعلان: يمنع الاستئناف والإرفاق حتى تنجح محاولة تالية. */
  let pauseFailed = false;
  /** تمّ الإخفاء فعلاً في هذه النوبة: لا استدعاء pause مكرر بلا تحوّل. */
  let pauseDone = false;
  /** آخر حالة معروفة للنوافذ المغطية: مصدر الحقيقة بعد انتهاء الإخفاء. */
  let overlayOpen = false;
  /**
   * طُلب استئناف أثناء إخفاء جارٍ: لا يُستدعى `handle.resume()` قبل اكتماله،
   * ويُعاد فحص حالة النوافذ عند اكتماله (فتُلغى الحاجة إن بقيت نافذة مفتوحة).
   */
  let resumeDeferred = false;

  const dispatch = (
    event: unknown,
    kind: 'impression' | 'paid' | 'failed' | 'loaded',
  ): void => {
    const identity = readEventIdentity(event);
    if (!identity) return;
    // تدفق آخر أو شريحة غير مرفقة: لا تُعالج ولا تُوكَّل لبطاقة أخرى.
    if (identity.feedId !== feedId) return;
    const slot = slots.get(identity.slotKey);
    if (kind === 'loaded') {
      settleLoad(identity.slotKey, 'loaded');
      return;
    }
    if (kind === 'failed') {
      const failure: NativeFeedLoadFailure = {
        state: 'sdk',
        error: event,
        operation: 'load',
        nativePending: false,
        loadEventReceived: true,
        result: 'rejected',
      };
      failures.set(identity.slotKey, failure);
      try {
        slot?.handlers.onFailed?.(event);
      } finally {
        settleLoad(identity.slotKey, 'failed', failure);
      }
      return;
    }
    if (!slot) return;
    // شريحة ملغاة (أُغلقت دورة الإعلان أو انتهى حدّها أو أُزيل عنصرها): لا
    // ظهور ولا إيراد منها بعد الآن، فلا يُحتسب ظهور لدورة انتهت. أما الشريحة
    // النشطة فأحداثها تُمرَّر حتى بعد نهاية التحميل الطبيعي — انتهاء التحميل
    // ليس إلغاءً، والظهور الموثّق يصل غالباً بعده.
    if (!slot.active) return;
    if (kind === 'impression') {
      slot.handlers.onImpression?.({
        feedId: identity.feedId,
        slotKey: identity.slotKey,
      });
      return;
    }
    slot.handlers.onPaid?.(readPaidEvent(event));
  };

  /**
   * عمليات تجهيز جارية (`ensureReady` وتسجيل المستمعات، و`pause`).
   *
   * الإضافة لا تعطي إلغاءً لها، فالتدمير ينتظرها ولا يهدم المقبض تحتها. وتسجيل
   * مستمع اكتمل بعد طلب التدمير يُزيل نفسه ولا يدخل قائمة سبق إفراغها، فلا
   * يتسرّب مستمع ولا يُستدعى `handle.destroy()` على مقبض ما زال مستخدماً.
   */
  const preparing = new Set<Promise<unknown>>();
  /**
   * عمليات أصلية على المقبض نفسه: `handle.detach` (المباشر وفصل الإرفاق الملغى)
   * و`handle.reload`. تُتبَّع مستقلة عن `preparing` و`pendingAttaches`
   * و`pendingLoads`: انتهاء مهلة تحميل لا يعني انتهاء `reload`، ومهلة التجهيز
   * لا تعني انتهاء `detach`، فلا يُهدم المقبض وعملية منها ما زالت جارية.
   */
  const nativeOps = new Set<Promise<unknown>>();
  /**
   * هل عملية أصلية ما زالت تستخدم المقبض؟ التجهيز (`ensureReady`/`pause`)
   * والإرفاق والتحميل والفصل وإعادة التحميل كلها عمليات لا يعطي الجسر إلغاءً
   * لها، فلا يُهدم المقبض تحتها ولو انتهت واحدة منها.
   */
  const nativeBusy = (): boolean => (
    preparing.size > 0
    || pendingAttaches.size > 0
    || pendingLoads.size > 0
    || nativeOps.size > 0
  );
  /** منتظرو نهاية العمليات الأصلية الجارية (طلب destroy ينتظر نجاحها). */
  const idleWaiters = new Set<() => void>();
  const waitNativeIdle = (): Promise<void> => {
    if (!nativeBusy()) return Promise.resolve();
    return new Promise<void>((resolve) => {
      idleWaiters.add(resolve);
    });
  };
  /** ينهي انتظار destroy عند نهاية آخر عملية أصلية على المقبض. */
  const settleNativeIdle = (): void => {
    if (nativeBusy()) return;
    for (const resolve of [...idleWaiters]) {
      idleWaiters.delete(resolve);
      resolve();
    }
  };
  /** يهدم المقبض مرة واحدة؛ فشل `destroy` يُبقي المقعد محجوزاً وقابلاً لإعادة المحاولة. */
  const destroyHandle = (): Promise<void> => {
    if (handleDestroyed) return Promise.resolve();
    if (handleDestroyAttempt) return handleDestroyAttempt;
    let attempt!: Promise<void>;
    attempt = handle.destroy().then(
      () => {
        handleDestroyed = true;
      },
    ).finally(() => {
      if (handleDestroyAttempt === attempt) handleDestroyAttempt = null;
    });
    handleDestroyAttempt = attempt;
    return attempt;
  };
  // كل نهاية عملية أصلية (تجهيز، إخفاء، إرفاق، تحميل، فصل، إعادة تحميل) تعيد
  // تقييم نهاية الانتظار.
  nativeIdle = settleNativeIdle;
  /** يتتبّع عملية `detach`/`reload` أصلية: تُنتظر عند التدمير وحتى الخطأ. */
  const trackNative = <T>(work: Promise<T>): Promise<T> => {
    const tracked: Promise<T> = work.then(
      (value) => {
        nativeOps.delete(tracked);
        nativeIdle();
        return value;
      },
      (error) => {
        nativeOps.delete(tracked);
        nativeIdle();
        throw error;
      },
    );
    nativeOps.add(tracked);
    return tracked;
  };
  /** يتتبّع عملية تجهيز: تُنتظر عند التدمير ولا تُترك بلا أثر. */
  const trackPrepare = <T>(work: Promise<T>): Promise<T> => {
    const tracked: Promise<T> = work.then(
      (value) => {
        preparing.delete(tracked);
        nativeIdle();
        return value;
      },
      (error) => {
        preparing.delete(tracked);
        nativeIdle();
        throw error;
      },
    );
    preparing.add(tracked);
    return tracked;
  };

  /** يسجّل المستمعات مرة واحدة؛ فشل مستمع أساسي = مدير غير صالح. */
  const ensureReady = (): Promise<boolean> => {
    if (destroyed || quarantined) return Promise.resolve(false);
    if (readyState === 'ready') return Promise.resolve(true);
    if (readyState === 'failed') return Promise.resolve(false);
    if (readyPromise) return readyPromise;
    readyPromise = trackPrepare((async (): Promise<boolean> => {
      if (destroyed) return false;
      if (!handle.addListener) {
        readyState = 'failed';
        return false;
      }
      const addListener = handle.addListener.bind(handle);
      /** مستمعات هذه المحاولة وحدها: تُزال كلها إن مات المدير أو فشل التسجيل. */
      const registered: NativeFeedHandle[] = [];
      const forget = async (listener: NativeFeedHandle): Promise<void> => {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
        await quietly(() => listener.remove());
      };
      const register = async (
        event: string,
        kind: 'impression' | 'paid' | 'failed' | 'loaded',
      ): Promise<boolean> => {
        // لا تسجيل جديد بعد التدمير: لا مستمع يُضاف إلى مقبض ميت.
        if (destroyed) return false;
        let listener: NativeFeedHandle;
        try {
          listener = await addListener(event, (payload) => {
            dispatch(payload, kind);
          });
        } catch (error) {
          if (!destroyed) initError = error;
          return false;
        }
        // اكتمل التسجيل بعد طلب التدمير: يُزال فوراً ولا يُعتمد ولا يُضاف إلى
        // قائمة التنظيف (سبق إفراغها)، فلا يتسرّب مستمع بعد موت المدير.
        if (destroyed) {
          await quietly(() => listener.remove());
          return false;
        }
        registered.push(listener);
        listeners.push(listener);
        return true;
      };
      // المستمعان الأساسيان: بلا أحدهما لا احتساب ولا إخفاء عند الفشل.
      const impressionOk = await register('nativeAdImpression', 'impression');
      const failedOk = await register('nativeAdFailedToLoad', 'failed');
      const loadedOk = await register('nativeAdLoaded', 'loaded');
      if (!impressionOk || !failedOk || !loadedOk || destroyed) {
        // تنظيف جزئي أو تدمير أثناء التسجيل: لا مستمع يبقى من هذه المحاولة.
        const mine = registered.splice(0, registered.length);
        for (const listener of mine) await forget(listener);
        readyState = 'failed';
        return false;
      }
      // الإيراد اختياري: فشله لا يمسّ الظهور.
      await register('nativeAdPaid', 'paid');
      if (destroyed) return false;
      readyState = 'ready';
      return true;
    })());
    return readyPromise;
  };

  /**
   * يوقف الإعلان وينتظر اكتمال الإخفاء. يعيد false إذا رفض handle.pause():
   * لا يُعدّ الإيقاف ناجحاً، ويُمنع الإرفاق والاستئناف حتى تنجح محاولة تالية.
   * الخطأ لا يُبتلع صامتاً: يُسجَّل سطر آمن بلا محتوى حساس.
   */
  const pauseNow = (): Promise<boolean> => {
    if (destroyed) return Promise.resolve(false);
    if (pauseAttempt) return pauseAttempt;
    // موقوف فعلاً ونجح إخفاؤه: لا استدعاء مكرر بلا تحوّل (نفس الإيقاف).
    if (paused && !pauseFailed && pauseDone) return Promise.resolve(true);
    paused = true;
    pauseAttempt = trackPrepare((async (): Promise<boolean> => {
      try {
        await handle.pause?.();
        // مدير مُدمَّر أثناء الإخفاء: لا حالة حجب ولا استئناف بعده.
        if (destroyed) return false;
        pauseFailed = false;
        pauseDone = true;
        return true;
      } catch (error) {
        // مدير مُدمَّر أثناء المحاولة: لا معنى لحالة حجب بعده.
        if (!destroyed) {
          initError = error;
          pauseFailed = true;
          pauseDone = false;
          try {
            console.warn('[ads] native feed pause failed', describeNativeFeedLogError(error));
          } catch {
            // حتى تعذّر التسجيل لا يُعدّ الإيقاف ناجحاً.
          }
        }
        return false;
      } finally {
        // المحاولة انتهت: يُسمح بمحاولة تالية (الفشل يبقى في pauseFailed)،
        // ويُفصل أي استئناف كان ينتظر اكتمال هذا الإخفاء (لا استئناف بعد
        // التدمير: `settleDeferredResume` يتجاهله).
        pauseAttempt = null;
        settleDeferredResume();
      }
    })());
    return pauseAttempt;
  };

  /**
   * يستأنف مرة واحدة فقط إن كان موقوفاً، ولا يستأنف أبداً قبل معالجة فشل
   * الإخفاء (فلا يظهر إعلان فوق نافذة). يعيد true إذا صار غير موقوف.
   */
  const resumeNow = (): boolean => {
    if (destroyed) return false;
    // حالة آمنة: لا استئناف بعد فشل pause، ولا استئناف بعد فشل resume.
    if (pauseFailed) return false;
    if (!paused) return true;
    try {
      handle.resume?.();
    } catch (error) {
      // فشل الاستئناف: يبقى الإعلان موقوفاً (لا حالة متناقضة) ويُسجَّل الفشل.
      paused = true;
      pauseFailed = true;
      pauseDone = false;
      try {
        console.warn('[ads] native feed resume failed', describeNativeFeedLogError(error));
      } catch {
        // تعذّر التسجيل لا يغيّر الحالة الآمنة.
      }
      return false;
    }
    paused = false;
    pauseFailed = false;
    pauseDone = false;
    return true;
  };

  /**
   * يفصل استئنافاً مؤجلاً بعد انتهاء الإخفاء: لا استئناف قبل اكتمال
   * `handle.pause()`، ولا استئناف إن فُتحت نافذة أخرى أثناء الانتظار، ولا
   * استئناف بعد فشل الإخفاء (يبقى مؤجلاً حتى تنجح محاولة تالية).
   */
  const settleDeferredResume = (): void => {
    if (destroyed || !resumeDeferred) return;
    // إخفاء جديد بدأ: يبقى مؤجلاً حتى ينتهي هو أيضاً.
    if (pauseAttempt) return;
    if (overlayOpen) {
      // نافذة مفتوحة الآن: لا استئناف (فلا يظهر إعلان فوقها).
      resumeDeferred = false;
      return;
    }
    // فشل الإخفاء: تبقى الحالة المحجوبة، ويبقى الطلب مؤجلاً لمحاولة تالية.
    if (pauseFailed) return;
    resumeDeferred = false;
    resumeNow();
  };

  /**
   * يطلب استئنافاً آمناً. يعيد true فقط إذا وقع الاستئناف الآن؛ وأثناء إخفاء
   * جارٍ يُؤجَّل الطلب (false) ويُعاد فحص الحالة عند اكتمال الإخفاء، فلا
   * يُرتَّب resume قبل pause على الإضافة.
   */
  const requestResume = (): boolean => {
    if (destroyed) return false;
    if (pauseAttempt) {
      // إخفاء قيد التنفيذ: ينتظر اكتماله قبل أي resume.
      resumeDeferred = true;
      return false;
    }
    resumeDeferred = false;
    // نافذة مفتوحة الآن: لا استئناف.
    if (overlayOpen) return false;
    return resumeNow();
  };

  return {
    feedId,
    ready: ensureReady,
    async attach(slotKey, element, handlers = {}) {
      const key = slotKey.trim();
      if (destroyed || quarantined || !feedId || !key) return false;
      // جيل الإلغاء يُقرأ قبل أول انتظار: إلغاء أثناء `ensureReady` أو `pause`
      // يُبطل هذه المحاولة، فلا يبدأ طلب إعلان بعد نهاية دورة الإعلان.
      const generation = generationOf(key);
      failures.delete(key);
      // تسجيل المستمعات لا يُلغى من الجسر: يُنتظر بحدّ، فلا يبقى مقعد الطابور
      // محجوزاً بلا نهاية إن لم يُحسم.
      const ready = await bounded(ensureReady(), false, () => {
        failures.set(key, {
          state: 'timeout',
          operation: 'ready',
          nativePending: true,
          loadEventReceived: false,
          result: 'timeout',
        });
      });
      if (!ready || cancelledSince(key, generation)) {
        // فشل تسجيل المستمعات (بلا مهلة): خطأ SDK بلا رمز أصلي، لا «لا مخزون».
        if (!ready && !cancelledSince(key, generation) && !failures.has(key)) {
          failures.set(key, {
            state: 'sdk',
            operation: 'ready',
            nativePending: false,
            loadEventReceived: false,
            result: 'rejected',
          });
        }
        return false;
      }
      // لا يُعاد استخدام مفتاح شريحة حتى ينتهي تحميله السابق فعلياً. وهذا
      // الانتظار محدود أصلاً بمهلة التحميل (`NATIVE_FEED_LOAD_TIMEOUT_MS`)، فلا
      // يبقى معلّقاً بلا نهاية، ولا تبدأ شريحة ثانية بمفتاح التحميل نفسه.
      const previousLoad = pendingLoads.get(key);
      if (previousLoad) await previousLoad.promise;
      if (cancelledSince(key, generation)) return false;
      // نافذة مفتوحة أو إخفاء جارٍ/فاشل: يُنتظر اكتمال الإيقاف قبل الإرفاق،
      // فلا يظهر إعلان فوق نافذة، ولا يُرفق إعلان بعد فشل الإخفاء. وإخفاء
      // معلّق يُحدّ أيضاً، فلا يجمّد بقية الإعلانات.
      if (overlayOpen || paused || pauseFailed) {
        const pausedOk = await bounded(pauseNow(), false, () => {
          failures.set(key, {
            state: 'timeout',
            operation: 'pause',
            nativePending: true,
            loadEventReceived: false,
            result: 'timeout',
          });
        });
        if (!pausedOk || cancelledSince(key, generation)) {
          if (!pausedOk && !cancelledSince(key, generation) && !failures.has(key)) {
            failures.set(key, {
              state: 'sdk',
              operation: 'pause',
              nativePending: false,
              loadEventReceived: false,
              result: 'rejected',
            });
          }
          return false;
        }
      }
      // آخر فحص قبل الإرفاق: لا عنصر يُرفق ولا SDK يبدأ طلباً بعد الإلغاء.
      if (cancelledSince(key, generation)) return false;
      // فصل قديم لا يمسّ إرفاقاً جديداً: العلامة تُقرأ لمحاولة واحدة.
      removedWhileAttaching.delete(key);
      slots.set(key, { element, handlers, active: true });
      if (handlers.onLoadSettled) {
        let settle!: (outcome: NativeFeedLoadOutcome) => void;
        const promise = new Promise<NativeFeedLoadOutcome>((resolve) => {
          settle = resolve;
        });
        const timeout = setTimeout(() => timeoutLoad(key), loadTimeoutMs);
        pendingLoads.set(key, {
          promise,
          settle,
          onLoadSettled: handlers.onLoadSettled,
          timeout,
          startedAt: Date.now(),
        });
      }
      if (handle.attach) {
        // الإرفاق الأصلي قد يتأخر بعد انتهاء مهلة التحميل: يُتتبَّع حتى ينتهي،
        // فلا يُعتبر انتهاؤه من انتهاء التحميل، ولا يُدمَّر المدير تحته.
        attachingKeys.add(key);
        const attaching = (async (): Promise<void> => {
          await handle.attach?.(key, element);
        })();
        pendingAttaches.add(attaching);
        /** فشل الإرفاق نفسه: لا عملية أخرى على المقبض بعده، فتُقيَّم نهايته هنا. */
        let attachFailed = false;
        let attachError: unknown;
        try {
          await attaching;
        } catch (error) {
          attachFailed = true;
          attachError = error;
          const failure: NativeFeedLoadFailure = {
            state: 'sdk',
            error,
            operation: 'attach',
            nativePending: false,
            loadEventReceived: false,
            result: 'rejected',
          };
          failures.set(key, failure);
          slots.delete(key);
          settleLoad(key, 'failed', failure);
          return false;
        } finally {
          pendingAttaches.delete(attaching);
          attachingKeys.delete(key);
          if (attachFailed) nativeIdle();
        }
        // أُغلق المدير أو أُلغيت الشريحة أو أُزيلت أثناء الإرفاق: لا تبقى
        // شريحة معلّقة على الإضافة، ولا يُعاد إنشاؤها بوصول الإرفاق المتأخر.
        if (
          cancelledSince(key, generation)
          || removedWhileAttaching.has(key)
          || slots.get(key)?.element !== element
        ) {
          removedWhileAttaching.delete(key);
          slots.delete(key);
          // الفصل أولاً: لا يُهدم المقبض قبل آخر استدعاء عليه (`settleLoad`
          // نفسه قد يُهدم المقبض إن لم تبقَ عملية أخرى). والفصل عملية أصلية
          // مُتتبَّعة: التدمير ينتظر انتهاءه.
          await trackNative(quietly(() => handle.detach?.(element)));
          // انتظار التحميل ينتهي فوراً: لا وعد معلّق ولا مؤقت يعيش بعد الإلغاء.
          settleLoad(key, 'failed', { state: 'cancelled' });
          nativeIdle();
          return false;
        }
      } else if (cancelledSince(key, generation)) {
        // بلا مقبض إرفاق: لا شيء يُفصل، والشريحة تُزال فلا أحداث بعد الإلغاء.
        slots.delete(key);
        settleLoad(key, 'failed', { state: 'cancelled' });
        nativeIdle();
        return false;
      }
      nativeIdle();
      return true;
    },
    async detach(slotKey) {
      const key = slotKey.trim();
      if (!key) return;
      // إرفاق جارٍ لهذا المفتاح: يُعلَّم فلا يبقى إعلان بعد فصل عنصره، وإرفاق
      // جديد لاحق لا يتأثر بفصل قديم (العلامة تُقرأ لمحاولة واحدة).
      if (attachingKeys.has(key)) removedWhileAttaching.add(key);
      const slot = slots.get(key);
      if (!slot) return;
      // ملغاة قبل الحذف: لا حدث متأخر لبطاقة أُزيلت يُبلَّغ.
      slot.active = false;
      slots.delete(key);
      // التحميل الجاري لا يُحرَّر هنا: مقعده يبقى حتى حدث النهاية أو المهلة،
      // فلا يبدأ تحميل ثالث فوق سقف التزامن لمجرد إزالة العنصر. والفصل نفسه
      // عملية أصلية: التدمير ينتظر انتهاءه.
      if (handle.detach) await trackNative(quietly(() => handle.detach?.(slot.element)));
    },
    cancel(slotKey) {
      const key = slotKey.trim();
      if (!key) return;
      // إلغاء صريح بلا فصل: يُبطل إرفاقاً جارياً لهذا المفتاح حتى لو لم تُنشأ
      // شريحته بعد (ينتظر `ensureReady`/`pause`)، فلا يبدأ طلب SDK متأخر بعد
      // نهاية دورة الإعلان، ويسكت أحداث الشريحة القائمة. آمن ومتكرر، ولا شيء
      // بعده بعد التدمير.
      invalidate(key);
      const slot = slots.get(key);
      if (!slot) return;
      slot.active = false;
    },
    async reload(slotKey) {
      const key = slotKey.trim();
      if (destroyed || quarantined || !slots.has(key)) return false;
      // اكتمل التحميل التلقائي أثناء الإرفاق: لا نُصدر طلباً ثانياً.
      if (!pendingLoads.has(key)) return true;
      if (!handle.reload) {
        settleLoad(key, 'failed', {
          state: 'sdk',
          operation: 'reload',
          nativePending: false,
          loadEventReceived: false,
          result: 'rejected',
        });
        return false;
      }
      try {
        // إعادة التحميل عملية أصلية مستقلة: انتهاء مهلة `pendingLoads` ليس
        // نهايتها، فالتدمير ينتظرها هي ولا يُهدم المقبض تحتها.
        await trackNative(Promise.resolve(handle.reload(key)));
        return true;
      } catch (error) {
        const failure: NativeFeedLoadFailure = {
          state: 'sdk',
          error,
          operation: 'reload',
          nativePending: false,
          loadEventReceived: false,
          result: 'rejected',
        };
        failures.set(key, failure);
        settleLoad(key, 'failed', failure);
        return false;
      }
    },
    pause() {
      if (destroyed || quarantined) return Promise.resolve(false);
      return pauseNow();
    },
    resume() {
      if (destroyed || quarantined) return false;
      // إخفاء جارٍ أو نافذة مفتوحة: لا استئناف الآن (يُؤجَّل عند الأول).
      return requestResume();
    },
    blocked() {
      return pauseFailed;
    },
    markOverlay(open: boolean) {
      if (destroyed || quarantined) return;
      overlayOpen = open;
      if (open) {
        // نافذة مفتوحة: يُلغى أي استئناف مؤجل ويُطلب الإخفاء فوراً.
        resumeDeferred = false;
        void pauseNow();
        return;
      }
      // إغلاق آخر نافذة: لا استئناف قبل اكتمال إخفاء جارٍ (يُؤجَّل ويُعاد
      // فحص حالة النوافذ عند اكتماله)، فترتيب pause ثم resume مضمون.
      requestResume();
    },
    async invalidateLayout() {
      // مدير مُدمَّر أو إضافة بلا إعادة قياس: لا شيء يُعاد قياسه.
      if (destroyed || quarantined) return false;
      const invalidate = handle.invalidateLayout;
      if (!invalidate) return false;
      try {
        // إعادة القياس عملية أصلية أيضاً: تُنتظر عند التدمير ولا يُهدم المقبض
        // تحتها، ونهايتها تعيد تقييم التدمير المؤجَّل.
        await trackPrepare(invalidate.call(handle));
        return true;
      } catch (error) {
        // فشل إعادة القياس لا يُسقط الإعلان ولا يغيّر حجزه.
        try {
          console.warn('[ads] native feed invalidateLayout failed', describeNativeFeedLogError(error));
        } catch {
          // حتى تعذّر التسجيل لا يتغيّر شيء.
        }
        return false;
      }
    },
    async destroy() {
      if (destroyTask) return destroyTask;
      let task!: Promise<void>;
      task = (async () => {
        if (destroyed) {
          // محاولة تالية بعد فشل تدمير المقبض: يُعاد `raw.destroy()` وحده حتى
          // ينجح فيُحرَّر المقعد مرة واحدة، ولا يُعاد تنظيف المدير.
          await waitNativeIdle();
          await destroyHandle();
          return;
        }
        // يُعلن أولاً: لا تسجيل مستمع ولا إرفاق ولا تحميل جديد بعده، وكل تسجيل
        // يكتمل بعد الآن يُزيل نفسه (في `register`).
        destroyed = true;
        // التحميل الذي بدأه الطابور والإرفاق الأصلي والتجهيز (`ensureReady`/
        // `pause`) تُنتظر نتائجها قبل التنظيف، فلا يُهدم المقبض تحت عملية جارية.
        const inFlight = [
          ...[...pendingLoads.values()].map((pending) => pending.promise),
          ...pendingAttaches,
          ...preparing,
          ...nativeOps,
        ];
        const all = Promise.all(inFlight);
        // الجسر لا يعطي إلغاءً لهذه العمليات: يُنهى الانتظار بحدّ التجهيز نفسه،
        // فلا يتعلّق التدمير أبداً. والقرار بعد ذلك على كل العمليات الجارية لا
        // على واحدة منها: لا يُهدم المقبض ما دام أي منها يستخدمه.
        if (inFlight.length > 0) await bounded(all.then(() => true), false);
        slots.clear();
        failures.clear();
        // لا جيل إلغاء ولا إرفاق بعد التدمير.
        cancelGeneration.clear();
        attachingKeys.clear();
        removedWhileAttaching.clear();
        paused = false;
        pauseAttempt = null;
        // التدمير لا يُلغي حقيقة فشل سابق، لكن لا مقبض بعده فلا معنى للحالة.
        pauseFailed = false;
        pauseDone = false;
        overlayOpen = false;
        resumeDeferred = false;
        for (const listener of listeners) await quietly(() => listener.remove());
        listeners.length = 0;
        // عملية أصلية ما زالت تستخدم المقبض: لا يُهدم تحتها، ولا يُعدّ التدمير
        // ناجحاً ولا يُحذف المدير حتى تنتهي كلها ثم ينجح `raw.destroy()` فعلاً.
        await waitNativeIdle();
        // رفض destroy المقبض ينتقل إلى المستدعي: المقعد لم يُحرَّر بعد ويبقى
        // محجوزاً حتى نجاح محاولة تالية، فلا يُعدّ المورد محرراً بالخطأ.
        await destroyHandle();
      })().finally(() => {
        if (destroyTask === task) destroyTask = null;
      });
      destroyTask = task;
      return task;
    },
    attached() {
      return slots.size;
    },
    failure(slotKey) {
      const key = slotKey.trim();
      if (!key) return null;
      const failure = failures.get(key);
      return failure ? { ...failure } : null;
    },
    initializationError() {
      return initError;
    },
    quarantine() {
      quarantined = true;
    },
  };
}

// ——— مدير واحد لكل تدفق على الشاشة + إيقاف عند النوافذ المغطية ———

type ManagerCreation =
  | { ok: true; manager: NativeFeedManager; unwatch: () => void }
  | { ok: false; reason: NativeFeedReason; error?: unknown };

interface FeedManagerEntry {
  manager: NativeFeedManager;
  users: number;
  unwatch: () => void;
  /**
   * تدمير المدير بعد انتهاء مراجعه: يبقى في الخريطة حتى نجاح `destroy()` فعلاً،
   * فلا يُحذف ولا يُعتبر مقعده محرراً عند رفض التدمير، وتبقى إعادة المحاولة
   * متاحة عبر دورة release/acquire الحقيقية.
   */
  retirement: {
    failed: boolean;
    task: Promise<void> | null;
  } | null;
}

/** إنشاء جارٍ لكل تدفق: كل الطلبات المتزامنة تنتظر الوعد نفسه. */
interface PendingManager {
  promise: Promise<ManagerCreation>;
  users: number;
}

const feedManagers = new Map<string, FeedManagerEntry>();
const pendingManagers = new Map<string, PendingManager>();
/**
 * إنشاء أصلي تجاوز مهلة التجهيز لكل تدفق: بوابته تُنتظر قبل أي بديل لنفس
 * التدفق، فلا يُنشأ مدير ثانٍ والمقعد محجوز لعملية قد تُنشئ مقبضاً متأخراً.
 */
const pendingHandleCreations = new Map<string, Promise<void>>();
/** تدمير جارٍ لمدير لا يُحسب مقعده محرَّراً إلا بعد انتهائه فعلاً. */
const pendingFeedDestroys = new Set<Promise<void>>();
let overlayObserver: MutationObserver | null = null;

/**
 * مستمع تغطية واحدة: كل مستمع له استثناؤه، فإعلان نافذة الشعبية لا يُوقفه
 * فتحُ نافذته هو، ويُوقفه فتح نافذة أخرى فوقها (السجل).
 */
interface OverlayListenerEntry {
  /** عناصر تُستثنى (نافذة تحمل إعلانها داخلها). */
  ignore: string;
  /** آخر حالة أُبلغ عنها، فلا إبلاغ بلا تحوّل. */
  open: boolean;
  notify: (open: boolean) => void;
}

const overlayListeners = new Set<OverlayListenerEntry>();

/** أي نافذة/قائمة تغطي الإعلان (Radix dialog/sheet/menu/listbox). */
const OVERLAY_SELECTOR = [
  '[role="dialog"]:not([aria-modal="false"]):not([data-state="closed"])',
  '[role="alertdialog"]:not([aria-modal="false"]):not([data-state="closed"])',
  '[role="menu"]:not([data-state="closed"])',
  '[role="listbox"]:not([data-state="closed"])',
].join(',');

/**
 * هل هذا العنصر نافذة/قائمة مفتوحة فعلاً؟
 *
 * - `dialog`/`alertdialog` بـ`aria-modal="false"` مغلق ولو بقي في DOM (قائمة
 *   النشر المغلقة كانت تُحسب نافذة مفتوحة دائماً).
 * - عنصر أو أي سلف بـ`aria-hidden="true"` مخفي، فلا يُعدّ نافذة مفتوحة.
 * - `data-state="closed"` (Radix) مغلق.
 */
export function isOpenOverlayElement(element: Element): boolean {
  const role = element.getAttribute('role');
  if ((role === 'dialog' || role === 'alertdialog')
    && element.getAttribute('aria-modal') === 'false') {
    return false;
  }
  if (element.getAttribute('data-state') === 'closed') return false;
  let node: Element | null = element;
  while (node) {
    if (node.getAttribute('aria-hidden') === 'true') return false;
    node = node.parentElement;
  }
  return true;
}

/**
 * هل توجد نافذة/قائمة تغطي الإعلان الآن؟ `ignore` يستثني نافذة بعينها
 * (النافذة التي تحمل الإعلان داخلها) فلا تُوقف إعلانها هي.
 */
function hasOpenOverlay(ignore = ''): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const matches = document.querySelectorAll(OVERLAY_SELECTOR);
    for (const element of Array.from(matches)) {
      if (ignore && element.matches(ignore)) continue;
      if (isOpenOverlayElement(element)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function applyOverlayState(): void {
  for (const entry of [...overlayListeners]) {
    const open = hasOpenOverlay(entry.ignore);
    if (open === entry.open) continue;
    entry.open = open;
    try {
      entry.notify(open);
    } catch {
      // فشل مستمع تغطية لا يمنع بقية المدراء من الإيقاف/الاستئناف.
    }
  }
}

function startOverlayWatch(): void {
  if (overlayObserver || typeof document === 'undefined') return;
  if (typeof MutationObserver === 'undefined') return;
  overlayObserver = new MutationObserver(() => applyOverlayState());
  overlayObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-hidden', 'aria-modal', 'data-state', 'role'],
  });
}

function stopOverlayWatch(): void {
  overlayObserver?.disconnect();
  overlayObserver = null;
}

/**
 * مصدر تغطية النوافذ لمكوّن واحد، مع استثناء اختياري: نافذة وسم الشعبية تحمل
 * إعلانها داخل عنصرها، فتُستثنى من إيقاف مديرها هي وحدها — ويبقى إيقافه عند
 * فتح أي نافذة أخرى فوقها (سجل الشعبية).
 */
export function createDocumentOverlayState(ignore?: string): NativeFeedOverlayState {
  const filter = typeof ignore === 'string' ? ignore.trim() : '';
  return {
    open: () => hasOpenOverlay(filter),
    watch: (listener) => {
      const entry: OverlayListenerEntry = {
        ignore: filter,
        open: hasOpenOverlay(filter),
        notify: listener,
      };
      overlayListeners.add(entry);
      startOverlayWatch();
      return () => {
        overlayListeners.delete(entry);
        if (overlayListeners.size === 0) stopOverlayWatch();
      };
    },
  };
}

/** مراقب الصفحة الافتراضي: مصدر واحد لكل المدراء. */
const documentOverlay: NativeFeedOverlayState = createDocumentOverlayState();

/** يسجّل فشل تدمير المدير بلا تغيير حالة الحجز ولا المورد. */
function logFeedDestroyFailure(error: unknown): void {
  try {
    console.warn('[ads] native feed manager destroy failed', describeNativeFeedLogError(error));
  } catch {
    // تعذّر التسجيل لا يغيّر بقاء المقعد محجوزاً.
  }
}

/**
 * يحجر مديراً فشلت تهيئته الأولية (مهلة ready/pause) حتى تنتهي العملية الأصلية
 * الجارية فعلاً، ثم يدمّره عبر مسار retirement نفسه.
 *
 * - لا يُدمَّر المدير ولا يُحرَّر مقعده قبل نهاية العملية الأصلية ونجاح تنظيفه.
 * - يبقى مرجعه في `feedManagers` بحالة فشل، فلا يُعاد استخدامه ولا يُنشأ بديل
 *   فوق موارده/مقعده قبل انتهاء التنظيف.
 * - فشل التنظيف يبقي المدخل للسماح بإعادة المحاولة وفق السياسة القائمة.
 */
function quarantineManager(
  feedId: string,
  manager: NativeFeedManager,
  operation: Promise<unknown>,
): void {
  const retirement = { failed: true, task: null as Promise<void> | null };
  const entry: FeedManagerEntry = {
    manager,
    users: 0,
    unwatch: () => undefined,
    retirement,
  };
  feedManagers.set(feedId, entry);
  let task!: Promise<void>;
  task = operation.then(
    () => manager.destroy(),
    () => manager.destroy(),
  ).then(
    () => {
      retirement.failed = false;
      if (feedManagers.get(feedId) === entry) feedManagers.delete(feedId);
      if (overlayListeners.size === 0) stopOverlayWatch();
    },
    (error) => {
      retirement.failed = true;
      throw error;
    },
  ).finally(() => {
    if (retirement.task === task) retirement.task = null;
    pendingFeedDestroys.delete(task);
  });
  retirement.task = task;
  pendingFeedDestroys.add(task);
  void task.catch(logFeedDestroyFailure);
}

/**
 * يتابع إنشاء `api.create` الذي تجاوز مهلة التجهيز حتى يُحسم:
 *
 * - لا يُحرَّر مقعد الجلسة عند المهلة: الطلب المتأخر قد يُنشئ مقبضاً يملكه.
 * - نجاحه المتأخر: لا يُعرَض المقبض لصاحبه ولا تُستدعى عليه عملية عادية، بل
 *   يُنشأ له مدير داخلي محجور ويُدمَّر عبر مسار retirement نفسه؛ ولا يُحرَّر
 *   المقعد إلا بعد نجاح تدمير المقبض (في غلاف الجلسة)، وفشل التدمير يُبقي
 *   مدخله في `feedManagers` لإعادة المحاولة القائمة عبر `retryFailedRetirements`.
 * - رفضه المتأخر: لم يُنشأ مقبض، فيُحرَّر المقعد مرة واحدة هنا.
 * - بوابته تمنع إنشاء بديل لنفس التدفق قبل حسمه وتنظيف مقبضه المحتمل.
 */
function trackLateHandleCreation(
  feedId: string,
  operation: Promise<NativeFeedSessionHandle>,
): void {
  let releaseGate!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  pendingHandleCreations.set(feedId, gate);
  const finish = (): void => {
    if (pendingHandleCreations.get(feedId) === gate) {
      pendingHandleCreations.delete(feedId);
    }
    releaseGate();
  };
  void operation.then(
    async (rawHandle) => {
      // لا يُعرَض المقبض لصاحبه ولا عملية عادية عليه: مدير داخلي محجور فقط.
      const handle = wrapFeedSessionHandle(rawHandle);
      const manager = createNativeFeedManager({ feedId, handle });
      manager.quarantine?.();
      const entry: FeedManagerEntry = {
        manager,
        users: 0,
        unwatch: () => undefined,
        retirement: { failed: true, task: null },
      };
      feedManagers.set(feedId, entry);
      try {
        // انتظار محاولة التدمير يضمن ألا تُفتح البوابة قبل انتهائها؛ فشلها
        // يُبقي المدخل لإعادة المحاولة القائمة قبل إنشاء أي بديل.
        await startRetirement(feedId, entry);
      } catch (error) {
        logFeedDestroyFailure(error);
      }
    },
    () => {
      // رفض الطلب المتأخر: لم يُنشأ مقبض، فيُحرَّر المقعد المحجوز مرة واحدة.
      releaseFeedSessionSlot();
    },
  ).then(finish, finish);
}

/**
 * يبدأ أو يعيد محاولة تدمير مدير بقي في `feedManagers` بعد انتهاء مراجعه.
 *
 * - لا يُحذف المدير من `feedManagers` ولا يُعتبر مقعده محرراً إلا بعد نجاح
 *   `manager.destroy()` (الذي لا يُحرِّر مقعد الجلسة بدوره إلا بعد نجاح
 *   `raw.destroy()`).
 * - فشل التدمير يبقي المدخل وحالته (`failed = true`) في الخريطة، فلا يُفقد
 *   مرجع المدير ولا إمكانية إعادة المحاولة في دورة release/acquire التالية.
 * - نداء متزامن يشارك المحاولة الجارية، وبعد فشلها تبدأ محاولة تالية.
 */
function startRetirement(feedId: string, entry: FeedManagerEntry): Promise<void> {
  const retirement = entry.retirement;
  if (!retirement) return Promise.resolve();
  if (retirement.task) return retirement.task;
  let task!: Promise<void>;
  task = entry.manager.destroy().then(
    () => {
      retirement.failed = false;
      // لا يُحذف إلا المدخل نفسه وبعد نجاح التدمير فعلاً.
      if (feedManagers.get(feedId) === entry) feedManagers.delete(feedId);
      if (overlayListeners.size === 0) stopOverlayWatch();
    },
    (error) => {
      retirement.failed = true;
      throw error;
    },
  ).finally(() => {
    if (retirement.task === task) retirement.task = null;
    pendingFeedDestroys.delete(task);
  });
  retirement.task = task;
  pendingFeedDestroys.add(task);
  return task;
}

/**
 * يحفظ مرجع مدير فشل تنظيفه أثناء الإنشاء (فشل `ready` أو `pause` ثم فشل
 * `destroy`)، فلا يبقى مقعد الجلسة محجوزاً بلا مسار إعادة محاولة.
 *
 * يدخل في آلية `retirement` نفسها: يبقى في `feedManagers` بحالة فشل حتى نجاح
 * `raw.destroy()` فعلاً، ويعاد تدميره عند طلب التدفق نفسه أو أي تدفق جديد.
 */
function retainFailedManager(feedId: string, manager: NativeFeedManager): void {
  feedManagers.set(feedId, {
    manager,
    users: 0,
    unwatch: () => undefined,
    retirement: { failed: true, task: null },
  });
}

/** يعيد محاولة تدمير أي مدير فشل تدميره (لا يُنشئ مديراً بديلاً بنفسه). */
async function retryFailedRetirements(): Promise<void> {
  const attempts: Promise<void>[] = [];
  for (const [feedId, entry] of [...feedManagers]) {
    const retirement = entry.retirement;
    if (!retirement || retirement.failed === false || retirement.task) continue;
    attempts.push(startRetirement(feedId, entry));
  }
  if (attempts.length > 0) await Promise.all(attempts);
}

async function releaseManager(feedId: string): Promise<void> {
  const entry = feedManagers.get(feedId);
  if (!entry) return;
  // سبق أن بدأ تدمير هذا المدير: المحاولة التالية تعيد/تنتظر تدميره ولا
  // تنقص عدّاد المراجع ثانية.
  if (entry.retirement) {
    await startRetirement(feedId, entry);
    return;
  }
  // العدّاد لا ينزل تحت الصفر: تحرير زائد لا يؤثر في مستهلك آخر.
  entry.users = Math.max(0, entry.users - 1);
  if (entry.users > 0) return;
  entry.retirement = { failed: false, task: null };
  entry.unwatch();
  if (overlayListeners.size === 0) stopOverlayWatch();
  // لا يُحذف المدير من `feedManagers` هنا: يبقى مرجعه وحالته حتى نجاح
  // `manager.destroy()` فعلاً، فلا يُعتبر المورد محرراً عند الفشل.
  await startRetirement(feedId, entry);
}

/**
 * مرجع تحرير واحد لكل مستهلك: أول استدعاء فقط ينقص عدّاد المراجع، وتكراره
 * لا ينقص عدّاد غيره، بل يعيد محاولة تدمير المدير نفسه إن فشل تدميره — فلا
 * تُفقد إعادة المحاولة ولا يُنشأ مورد ثالث.
 */
function createRelease(feedId: string, manager: NativeFeedManager): () => void {
  let released = false;
  return () => {
    if (!released) {
      released = true;
      void releaseManager(feedId).catch(logFeedDestroyFailure);
      return;
    }
    const entry = feedManagers.get(feedId);
    if (!entry || entry.manager !== manager || !entry.retirement) return;
    // تكرار release بعد فشل destroy: يعيد المحاولة على المدير نفسه بدل
    // تجاهل التحرير، ولا يمسّ مديراً جديداً لنفس التدفق.
    void startRetirement(feedId, entry).catch(logFeedDestroyFailure);
  };
}

/**
 * ينشئ المدير مرة واحدة: مقبض + مستمعات أساسية + إيقاف إن كانت نافذة مفتوحة.
 * أي فشل يُدمّر ما أُنشئ ويعيد `error` (فيمكن إعادة المحاولة).
 */
async function createManagerOnce(input: {
  api: NativeFeedApi | null;
  unitId: string;
  feedId: string;
  overlay: NativeFeedOverlayState;
  /**
   * خيارات إنشاء إضافية للموضع (لقطة تمرير Android ومنطقة العرض والقالب).
   * `template` يُختار بالموضع: Small (120px) داخل نافذة الشعبية، وغيابه = Medium.
   */
  createOptions?: {
    androidScrollSnapshot?: boolean;
    visibleArea?: () => NativeFeedVisibleArea;
    template?: unknown;
  };
  /** مهلة التحميل بالمللي ثانية؛ تمرَّر إلى المدير (تُحقن في الاختبار). */
  loadTimeoutMs?: number;
  /** مهلة التجهيز قبل الإرفاق؛ تمرَّر إلى المدير (تُحقن في الاختبار). */
  prepareTimeoutMs?: number;
}): Promise<ManagerCreation> {
  if (!input.api) return { ok: false, reason: 'unsupported' };
  const prepareTimeoutMs = Number.isFinite(input.prepareTimeoutMs)
    ? Math.max(0, Math.trunc(input.prepareTimeoutMs as number))
    : NATIVE_FEED_PREPARE_TIMEOUT_MS;
  // إنشاء أصلي سابق تجاوز مهلة التجهيز لنفس التدفق: يُنتظر حسمه وتنظيف مقبضه
  // المحتمل قبل أي بديل، فلا يُنشأ مدير ثانٍ فوق مورد لم يُثبت تحريره.
  const pendingCreation = pendingHandleCreations.get(input.feedId);
  if (pendingCreation) await pendingCreation;
  // مدير سابق لنفس التدفق ما زال يتدمّر أو فشل تدميره: يُنتظر نجاح التدمير
  // (وتُعاد محاولته إن فشل) قبل إنشاء بديل، فلا يُنشأ مدير ثانٍ لنفس التدفق
  // فوق مورد لم يُثبت تحريره.
  const retiring = feedManagers.get(input.feedId);
  if (retiring?.retirement) {
    try {
      await startRetirement(input.feedId, retiring);
    } catch (error) {
      return { ok: false, reason: 'error', error };
    }
  }
  // محاولة إعادة محاولة تدمير أي مدير آخر فشل تدميره قبل انتظار مقعد الجلسة
  // أو إنشاء بديل، فلا يبقى الطالب الجديد معلّقاً ولا يُنشأ مدير قبل نجاح
  // التدمير.
  try {
    await retryFailedRetirements();
  } catch (error) {
    return { ok: false, reason: 'error', error };
  }
  // لا يُنشأ تدفق ثالث فوق حدّ الإضافة: ننتظر انتهاء destroy لمدير سابق فعلاً.
  await acquireFeedSessionSlot();
  const { template, ...createOptions } = input.createOptions ?? {};
  let createOperation: Promise<NativeFeedSessionHandle>;
  try {
    createOperation = input.api.create({
      feedId: input.feedId,
      adId: input.unitId.trim(),
      template: template ?? input.api.mediumTemplate,
      ...createOptions,
    });
  } catch (error) {
    releaseFeedSessionSlot();
    // خطأ إنشاء المدير الأصلي يُحفظ كما هو للتشخيص (لا يُسقَط إلى خطأ بلا تفاصيل).
    return { ok: false, reason: 'error', error };
  }
  // الإنشاء الأصلي محدود بمهلة التجهيز نفسها: قد لا يعطي الجسر إلغاءً له، وعند
  // المهلة قد يُنشئ مقبضاً متأخراً يملك مقعد الجلسة المحجوز.
  const created = await waitHandleCreation(createOperation, prepareTimeoutMs);
  if (created.status === 'timeout') {
    // لا يُحرَّر المقعد هنا ولا يُنشأ بديل لنفس التدفق قبل حسم الطلب المتأخر
    // وتنظيف مقبضه المحتمل عبر retirement.
    trackLateHandleCreation(input.feedId, createOperation);
    return {
      ok: false,
      reason: 'error',
      error: nativeFeedInitializationTimeoutError('create'),
    };
  }
  if (created.status === 'failed') {
    // رفض الإنشاء: لم يُنشأ مقبض، فيُحرَّر مقعد الجلسة مرة واحدة هنا.
    releaseFeedSessionSlot();
    // خطأ إنشاء المدير الأصلي يُحفظ كما هو للتشخيص (لا يُسقَط إلى خطأ بلا تفاصيل).
    return { ok: false, reason: 'error', error: created.error };
  }
  const handle = wrapFeedSessionHandle(created.handle);

  const manager = createNativeFeedManager({
    feedId: input.feedId,
    handle,
    loadTimeoutMs: input.loadTimeoutMs,
    prepareTimeoutMs,
  });
  // لا مدير صالح بلا مستمعَي الظهور والفشل: يُدمَّر المقبض كله.
  // الانتظار محكوم بمهلة التجهيز نفسها؛ عند المهلة يبقى المدير محجوراً حتى
  // تنتهي العملية الأصلية ثم يُدمَّر عبر مسار retirement الآمن.
  const readyOperation = manager.ready();
  const readyResult = await waitInitialOperation(readyOperation, prepareTimeoutMs);
  if (readyResult !== 'success') {
    manager.quarantine?.();
    if (readyResult === 'timeout') {
      quarantineManager(input.feedId, manager, readyOperation);
      return {
        ok: false,
        reason: 'error',
        error: nativeFeedInitializationTimeoutError('ready'),
      };
    }
    const error = manager.initializationError?.();
    try {
      await manager.destroy();
    } catch (destroyError) {
      // فشل تنظيف المدير قبل تسجيله: يُحفظ مرجعه في سجل retirement فلا
      // يبقى مقعد الجلسة محجوزاً بلا مسار إعادة محاولة.
      retainFailedManager(input.feedId, manager);
      throw destroyError;
    }
    return error !== undefined
      ? { ok: false, reason: 'error', error }
      : { ok: false, reason: 'error' };
  }

  // نافذة مفتوحة عند الإنشاء: يُنتظر اكتمال الإيقاف قبل أي إرفاق، وفشله
  // يجعل الإنشاء فاشلاً (يُدمَّر المقبض) فلا إعلان فوق نافذة مفتوحة.
  if (input.overlay.open()) {
    const pauseOperation = manager.pause();
    const pauseResult = await waitInitialOperation(pauseOperation, prepareTimeoutMs);
    if (pauseResult !== 'success') {
      manager.quarantine?.();
      if (pauseResult === 'timeout') {
        quarantineManager(input.feedId, manager, pauseOperation);
        return {
          ok: false,
          reason: 'error',
          error: nativeFeedInitializationTimeoutError('pause'),
        };
      }
      const error = manager.initializationError?.();
      try {
        await manager.destroy();
      } catch (destroyError) {
        // فشل تنظيف المدير قبل تسجيله: يُحفظ مرجعه في سجل retirement.
        retainFailedManager(input.feedId, manager);
        throw destroyError;
      }
      return error !== undefined
        ? { ok: false, reason: 'error', error }
        : { ok: false, reason: 'error' };
    }
  }

  const unwatch = input.overlay.watch?.((open) => manager.markOverlay(open)) ?? (() => undefined);
  return { ok: true, manager, unwatch };
}

export type OpenNativeFeedManagerResult =
  | { ok: true; manager: NativeFeedManager; release: () => void }
  | { ok: false; reason: NativeFeedReason; error?: unknown };

/**
 * يحصل على مدير التدفق المشترك لهذه الشاشة (يُنشأ مرة واحدة لكل feedId).
 *
 * - بلا واجهة إضافة (الويب) → unsupported، وبلا وحدة → no_provider.
 * - **إنشاء واحد لكل تدفق**: وعد الإنشاء يُخزَّن قبل أول await، وكل الطلبات
 *   المتزامنة تنتظر الوعد نفسه وتتشارك المدير نفسه. فشل الإنشاء يُزيل الوعد
 *   من الخريطة فتُعاد المحاولة بإنشاء جديد.
 * - كل طلب يزيد عدّاد المراجع مرة واحدة، و`release` ينقصه مرة واحدة؛ يُدمَّر
 *   المدير مع آخر مرجع فقط.
 */
export async function acquireNativeFeedManager(input: {
  api: NativeFeedApi | null;
  unitId: string;
  feedId: string;
  /** مصدر تغطية النوافذ (يُحقن في الاختبارات). */
  overlay?: NativeFeedOverlayState;
  /**
   * خيارات إنشاء الموضع: `androidScrollSnapshot` يجعل السحب الذي يبدأ فوق
   * الإعلان يُسلَّم إلى WebView (شريحة الريلز)، و`visibleArea` يقصّ الإعلان على
   * منطقة العرض بين الشريط العلوي وشريط التنقّل.
   */
  createOptions?: {
    androidScrollSnapshot?: boolean;
    visibleArea?: () => NativeFeedVisibleArea;
    /** القالب المطلوب لهذا الموضع (Small داخل نافذة الشعبية)؛ غيابه = Medium. */
    template?: unknown;
  };
  /** مهلة التحميل بالمللي ثانية (اختبار)؛ الافتراضي `NATIVE_FEED_LOAD_TIMEOUT_MS`. */
  loadTimeoutMs?: number;
  /** مهلة التجهيز قبل الإرفاق (اختبار)؛ الافتراضي `NATIVE_FEED_PREPARE_TIMEOUT_MS`. */
  prepareTimeoutMs?: number;
}): Promise<OpenNativeFeedManagerResult> {
  if (!input.api) return { ok: false, reason: 'unsupported' };
  const unitId = input.unitId.trim();
  if (!unitId) return { ok: false, reason: 'no_provider' };
  const feedId = input.feedId.trim();
  if (!feedId) return { ok: false, reason: 'error' };

  const overlay = input.overlay ?? documentOverlay;

  const existing = feedManagers.get(feedId);
  // مدير نشط فقط: مدير في طور التدمير أو فشل تدميره لا يُعاد لمستهلك جديد؛
  // طلب التدفق نفسه يمرّ بمسار الإنشاء الذي يعيد/ينتظر تدميره أولاً.
  if (existing && !existing.retirement) {
    existing.users += 1;
    return {
      ok: true,
      manager: existing.manager,
      release: createRelease(feedId, existing.manager),
    };
  }

  let pending = pendingManagers.get(feedId);
  if (!pending) {
    const slot: PendingManager = {
      users: 0,
      promise: Promise.resolve({ ok: false, reason: 'error' }),
    };
    pendingManagers.set(feedId, slot);
    slot.promise = createManagerOnce({ ...input, unitId, feedId, overlay })
      .catch((error): ManagerCreation => ({ ok: false, reason: 'error', error }))
      .then(async (result): Promise<ManagerCreation> => {
        // الوعد يُزال بعد الحسم: نجاح يترك المدير في الخريطة، وفشل يسمح بإعادة
        // المحاولة بإنشاء جديد.
        const stillPending = pendingManagers.get(feedId) === slot;
        if (stillPending) pendingManagers.delete(feedId);
        if (!result.ok) return result;
        if (!stillPending) {
          // أُلغي الانتظار (تنظيف اختبار): يُدمَّر المدير ولا يُترك بلا مرجع.
          result.unwatch();
          await result.manager.destroy();
          return { ok: false, reason: 'error' };
        }
        feedManagers.set(feedId, {
          manager: result.manager,
          users: slot.users,
          unwatch: result.unwatch,
          retirement: null,
        });
        return result;
      });
    pending = slot;
  }
  // يُحجز المرجع قبل الانتظار: كل طلب يملك مرجعاً واحداً بغض النظر عن ترتيب
  // اكتمال الإنشاء.
  pending.users += 1;

  const creation = await pending.promise;
  if (!creation.ok) {
    return creation.error !== undefined
      ? { ok: false, reason: creation.reason, error: creation.error }
      : { ok: false, reason: creation.reason };
  }
  const entry = feedManagers.get(feedId);
  if (!entry || entry.manager !== creation.manager || entry.retirement) {
    return { ok: false, reason: 'error' };
  }
  return {
    ok: true,
    manager: entry.manager,
    release: createRelease(feedId, entry.manager),
  };
}

/** للاختبار: يُدمّر كل المديرين المشتركين (لا يُستدعى في الإنتاج). */
export async function destroyNativeFeedManagers(): Promise<void> {
  const managers = [...feedManagers.values()];
  const releases = [...pendingFeedDestroys];
  feedManagers.clear();
  pendingManagers.clear();
  stopOverlayWatch();
  overlayListeners.clear();
  for (const entry of managers) {
    entry.unwatch();
    // يشمل مديراً فشل تدميره: محاولة تالية هنا للتنظيف وحده.
    await quietly(() => entry.manager.destroy());
  }
  await Promise.allSettled(releases);
}
