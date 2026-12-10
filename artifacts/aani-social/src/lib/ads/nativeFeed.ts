/**
 * إعلان Native داخل تدفق Feed على Android/iOS عبر `NativeAdFeed` في
 * `@capacitor-community/admob@8.5.1` (موثَّق رسمياً في docs/native-ads.md).
 *
 * - الإضافة ترسم أصول الإعلان داخل SDK جوجل (NativeAdView) فوق WebView،
 *   والتكامل عنصر عادي يُمرَّر إلى `attach(slotKey, element)`.
 * - قالب Medium يدعم الفيديو (Small لا يدعمه ويفشل تحميله) — نستخدم Medium.
 * - هذا الإصدار يدعم تدفق التمرير فقط ولا يدعم virtual scroll: لذلك
 *   Feed وحده، وReels (pager بملء الشاشة) يبقى `unsupported`.
 * - مدير واحد لكل شاشة (الإضافة تسمح بمديرين)، ويُدمَّر مع الشاشة مع
 *   detach وإزالة مستمعي الدفع والظهور: لا تسرّب موارد.
 * - بلا وحدة إعلان → `no_provider`، وفشل الإنشاء → `error` بلا إعلان وهمي.
 * - الظهور لا يُؤكَّد عند الإنشاء ولا عند الإرفاق: `nativeAdImpression`
 *   (NativeAdPluginEvents.AdImpression في 8.5.1) هو حدث الظهور الموثّق
 *   الوحيد، و`nativeAdPaid` حدث إيراد لا ظهور فلا يُترجم إلى ظهور.
 */

/**
 * حجز الظهور وربطه بدورة حياة Native Feed: حجز قبل الإنشاء، وتأكيد واحد عند
 * حدث الظهور الموثّق، وتحرير عند الفشل أو الإزالة بلا ظهور.
 */
export type NativeFeedReservation =
  | { allowed: true; impressionId: string }
  | { allowed: false; reason: string };

export interface NativeFeedImpressionDeps {
  reserve: () => Promise<NativeFeedReservation>;
  confirm: (impressionId: string) => Promise<boolean>;
  cancel: (impressionId: string) => Promise<boolean>;
}

export interface NativeFeedImpressionTracker {
  /** يحجز مكاناً في السقف اليومي؛ لا إعلان إن رُفض الحجز. */
  start(): Promise<NativeFeedReservation>;
  /** يؤكد الظهور مرة واحدة بعد `nativeAdImpression` فقط. */
  impression(): Promise<void>;
  /** يحرّر الحجز إن لم يقع ظهور (فشل/إزالة/إلغاء). */
  cancel(): Promise<void>;
  confirmed(): boolean;
}

/**
 * متتبع ظهور Native Feed — نقي بلا SDK ولا شبكة (يُختبر بدوال محقونة).
 *
 * - لا تأكيد بلا حدث ظهور، ولا تأكيد مرتين لنفس الحجز، ولا تحرير بعد تأكيد.
 * - تكرار حدث الظهور لا يزيد التأكيد، وفشل التأكيد لا يتحول إلى ظهور موثّق.
 * - التحرير مرة واحدة فقط، وبعد التأكيد لا معنى له فلا يُرسل.
 * - إزالة البطاقة أثناء الحجز: يُحرَّر الحجز **بعد** وصوله، فلا يبقى حجز
 *   معلّقاً حتى انتهاء مدته، ولا تأكيد بعد ذلك.
 */
export function createNativeFeedImpressionTracker(
  deps: NativeFeedImpressionDeps,
): NativeFeedImpressionTracker {
  let reservation: NativeFeedReservation | null = null;
  let starting: Promise<NativeFeedReservation> | null = null;
  let confirmedFlag = false;
  let confirmAttempted = false;
  let cancelAttempted = false;
  let cancelRequested = false;

  /** يحرّر الحجز مرة واحدة إن وُجد ولم يُثبَّت (بعد التأكيد لا يُرسل). */
  async function release(): Promise<void> {
    if (!reservation || !reservation.allowed) return;
    if (confirmedFlag || cancelAttempted) return;
    cancelAttempted = true;
    try {
      await deps.cancel(reservation.impressionId);
    } catch {
      // فشل التحرير يترك الحجز ينتهي بمدته (دقيقتان) ولا يُحتسب ظهوراً.
    }
  }

  return {
    start() {
      if (reservation) return Promise.resolve(reservation);
      if (starting) return starting;
      starting = deps.reserve()
        .catch((): NativeFeedReservation => ({ allowed: false, reason: 'error' }))
        .then(async (result) => {
          reservation = result;
          // أُزيلت البطاقة أثناء الحجز: يُحرَّر ما وصل الآن، ولا إعلان.
          if (cancelRequested) await release();
          return result;
        });
      return starting;
    },
    async impression() {
      if (!reservation || !reservation.allowed) return;
      // بعد تحرير الحجز (فشل/إزالة) أو طلبه لا ظهور: الصف لم يبق ليُثبَّت.
      if (confirmedFlag || confirmAttempted || cancelAttempted || cancelRequested) {
        return;
      }
      confirmAttempted = true;
      try {
        const confirmed = await deps.confirm(reservation.impressionId);
        if (confirmed) confirmedFlag = true;
      } catch {
        // فشل التأكيد لا يُعلن ظهوراً: الصف يبقى حجزاً حتى انتهاء مدته.
      }
    },
    async cancel() {
      // يُسجَّل الطلب أولاً: إزالة البطاقة أثناء الحجز تُحرَّر عند وصوله.
      cancelRequested = true;
      await release();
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

export interface NativeFeedPaidHandle {
  remove(): Promise<void>;
}

export interface NativeFeedSessionHandle {
  attach?(slotKey: string, element: unknown): Promise<void> | void;
  detach?(element: unknown): Promise<void> | void;
  addListener?(
    event: string,
    listener: (event: NativeFeedPaidEvent) => void,
  ): Promise<NativeFeedPaidHandle>;
  pause?(): Promise<void>;
  resume?(): void;
  destroy(): Promise<void>;
}

export interface NativeFeedApi {
  /** `NativeAdFeed.create` من الإضافة (Medium template في القالب). */
  create(options: {
    feedId: string;
    adId: string;
    template: unknown;
    style?: Record<string, unknown>;
  }): Promise<NativeFeedSessionHandle>;
  /** `NativeAdTemplate.Medium` (المقاس 320px ويدعم الفيديو). */
  mediumTemplate: unknown;
}

/**
 * حدث ظهور Native موثّق (NativeAdPluginEvents.AdImpression = ‏'nativeAdImpression'
 * في 8.5.1): يحمل `feedId` و`slotKey` معرّف الشريحة المنطقي.
 */
export interface NativeFeedImpressionEvent {
  feedId?: unknown;
  slotKey?: unknown;
}

export type NativeFeedReason = 'unsupported' | 'no_provider' | 'error';

export interface NativeFeedSession {
  slotKey: string;
  pause(): Promise<void>;
  resume(): void;
  destroy(): Promise<void>;
}

export interface OpenNativeFeedInput {
  /** واجهة الإضافة، أو null على الويب/عند فشل الاستيراد. */
  api: NativeFeedApi | null;
  /** معرّف وحدة Native Ad من البيئة (فارغ = لا طلب). */
  unitId: string;
  /** معرّف ثابت للتدفق (لا يتغيّر بين إعادة التركيب). */
  feedId: string;
  /** مفتاح منطقي ثابت للشريحة (لا فهرس القائمة). */
  slotKey: string;
  /** العنصر الذي يرسم فوقه الإعلان. */
  element: unknown;
  /** حدث الدفع من SDK جوجل: يُسجَّل فقط، ولا يمنح شيئاً بذاته. */
  onPaid?: (event: NativeFeedPaidEvent) => void;
  /**
   * حدث الظهور الموثّق من SDK جوجل (`nativeAdImpression`): هو وحده يسمح
   * بتأكيد الظهور الخادمي — لا الإنشاء ولا الإرفاق ولا `nativeAdPaid`.
   */
  onImpression?: (event: NativeFeedImpressionEvent) => void;
}

export type OpenNativeFeedResult =
  | { ok: true; session: NativeFeedSession }
  | { ok: false; reason: NativeFeedReason };

/** تنظيف لا يرمي: فشل detach/remove/destroy لا يُسقط التخلص من الموارد. */
async function quietly(run: () => Promise<void> | void): Promise<void> {
  try {
    await run();
  } catch {
    // التنظيف فشل: لا شيء يُعاد، والموارد تبقى مسؤولية الإضافة.
  }
}

/** مفتاح الشريحة ومعرّف التدفق من حدث SDK (بلا افتراض شكل الحدث). */
function readImpressionIdentity(
  event: unknown,
): { feedId: string; slotKey: string } | null {
  if (!event || typeof event !== 'object') return null;
  const record = event as { feedId?: unknown; slotKey?: unknown };
  const feedId = typeof record.feedId === 'string' ? record.feedId.trim() : '';
  const slotKey = typeof record.slotKey === 'string' ? record.slotKey.trim() : '';
  // بلا التدفق والشريحة معاً لا هوية: الحدث غير موثوق.
  if (!feedId || !slotKey) return null;
  return { feedId, slotKey };
}

/**
 * يفتح جلسة Native لتدفق واحد ويعيد دورة حياتها.
 *
 * - الويب أو غياب واجهة الإضافة → `unsupported` (بلا عنصر فارغ).
 * - بلا وحدة إعلان → `no_provider` (لا طلب ولا إعلان وهمي).
 * - فشل `create` (لا مخزون/حجب/شبكة) → `error`، ولا شريحة إعلان.
 * - `destroy()` مرة واحدة: detach ثم إزالة مستمع الدفع ثم destroy، وفشل
 *   أيٍّ منها لا يرمي ولا يعيد المحاولة.
 */
export async function openNativeFeed(
  input: OpenNativeFeedInput,
): Promise<OpenNativeFeedResult> {
  if (!input.api) return { ok: false, reason: 'unsupported' };
  const unitId = input.unitId.trim();
  if (!unitId) return { ok: false, reason: 'no_provider' };
  const feedId = input.feedId.trim();
  const slotKey = input.slotKey.trim();
  if (!feedId || !slotKey) return { ok: false, reason: 'error' };

  let handle: NativeFeedSessionHandle;
  try {
    handle = await input.api.create({
      feedId,
      adId: unitId,
      template: input.api.mediumTemplate,
    });
  } catch {
    return { ok: false, reason: 'error' };
  }

  // المستمعان باسميهما الموثّقين في 8.5.1: `nativeAdImpression` للظهور
  // و`nativeAdPaid` للإيراد (لا يُترجم إلى ظهور). فشل تسجيل أي مستمع لا
  // يمنع الإعلان لكنه لا يُخترع حدثاً بديلاً.
  const listeners: NativeFeedPaidHandle[] = [];
  if (handle.addListener) {
    if (input.onImpression) {
      try {
        const listener = await handle.addListener('nativeAdImpression', (event) => {
          // الحدث يجب أن يحمل التدفق والشريحة معاً؛ غياب أحدهما أو مخالفته
          // لشريحة هذه البطاقة أو لتدفقها = حدث غير موثوق فلا يُحتسب.
          const identity = readImpressionIdentity(event);
          if (!identity) return;
          if (identity.feedId !== feedId || identity.slotKey !== slotKey) return;
          input.onImpression?.({ feedId: identity.feedId, slotKey: identity.slotKey });
        });
        listeners.push(listener);
      } catch {
        // بلا مستمع ظهور لا تأكيد خادمي: البطاقة تُعرض ولا تُحتسب ظهوراً.
      }
    }
    if (input.onPaid) {
      try {
        const listener = await handle.addListener('nativeAdPaid', (event) => {
          input.onPaid?.(event);
        });
        listeners.push(listener);
      } catch {
        // حدث الإيراد للتشخيص فقط: غيابه لا يغيّر مسار الظهور.
      }
    }
  }

  if (handle.attach) {
    try {
      await handle.attach(slotKey, input.element);
    } catch {
      // تعذّر الإرفاق: تُدمَّر الجلسة ولا تُترك نصف مفتوحة، والحجز يُحرَّر.
      for (const listener of listeners) await quietly(() => listener.remove());
      await quietly(() => handle.destroy());
      return { ok: false, reason: 'error' };
    }
  }

  let destroyed = false;
  return {
    ok: true,
    session: {
      slotKey,
      async pause() {
        await quietly(() => handle.pause?.());
      },
      resume() {
        handle.resume?.();
      },
      async destroy() {
        if (destroyed) return;
        destroyed = true;
        if (handle.detach) await quietly(() => handle.detach?.(input.element));
        // إزالة كل مستمع مرة واحدة: لا تسرّب ولا حدث بعد التدمير.
        for (const listener of listeners) await quietly(() => listener.remove());
        await quietly(() => handle.destroy());
      },
    },
  };
}
