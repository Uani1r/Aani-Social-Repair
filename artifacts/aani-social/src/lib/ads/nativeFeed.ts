/**
 * إعلان Native داخل تدفق Feed على Android/iOS عبر `NativeAdFeed` في
 * `@capacitor-community/admob@8.5.1` (موثَّق رسمياً في docs/native-ads.md).
 *
 * - الإضافة ترسم أصول الإعلان داخل SDK جوجل (NativeAdView) فوق WebView،
 *   والتكامل عنصر عادي يُمرَّر إلى `attach(slotKey, element)`.
 * - قالب Medium يدعم الفيديو (Small لا يدعمه ويفشل تحميله) — نستخدم Medium.
 * - هذا الإصدار يدعم تدفق التمرير فقط ولا يدعم virtual scroll: لذلك
 *   Feed وحده، وReels (pager بملء الشاشة) يبقى `unsupported`.
 * - مدير واحد لكل شاشة Feed (الإضافة تسمح بمديرين): كل بطاقة تُرفق عنصرها
 *   بمفتاح شريحة ثابت وفريد، ولا يُنشأ مدير لكل بطاقة.
 * - إعلانات الإضافة تمضي فوق كل نوافذ التطبيق، فلا بد من pause عند فتح
 *   نافذة/قائمة تغطي الإعلان وresume عند إغلاقها (يُدار ذلك هنا).
 * - الظهور لا يُؤكَّد عند الإنشاء ولا عند الإرفاق: `nativeAdImpression`
 *   (NativeAdPluginEvents.AdImpression في 8.5.1) هو حدث الظهور الموثّق
 *   الوحيد، و`nativeAdPaid` حدث إيراد لا ظهور، و`nativeAdFailedToLoad`
 *   فشل تحميل يُخفي البطاقة ويحرّر حجزها.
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
 * - إزالة البطاقة أثناء الحجز: يُحرَّر الحجز بعد وصوله، فلا يبقى حجز معلّقاً
 *   حتى انتهاء مدته، ولا تأكيد بعد ذلك.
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
  addListener?(
    event: string,
    listener: (event: unknown) => void,
  ): Promise<NativeFeedHandle>;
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

export type NativeFeedReason = 'unsupported' | 'no_provider' | 'error';

/** معالجات شريحة واحدة: تُنسب إليها الأحداث بعد التحقق من هويتها. */
export interface NativeFeedSlotHandlers {
  onImpression?: (event: NativeFeedImpressionEvent) => void;
  onPaid?: (event: NativeFeedPaidEvent) => void;
  /** فشل تحميل هذه الشريحة: تُخفى البطاقة ويُحرَّر حجزها. */
  onFailed?: () => void;
}

export interface NativeFeedManager {
  readonly feedId: string;
  /**
   * يرفق عنصر شريحة بمفتاح ثابت وفريد. يعيد false إذا تعذّر الرفق
   * (فلا إعلان ولا بطاقة فارغة).
   */
  attach(
    slotKey: string,
    element: unknown,
    handlers?: NativeFeedSlotHandlers,
  ): Promise<boolean>;
  detach(slotKey: string): Promise<void>;
  pause(): Promise<void>;
  resume(): void;
  destroy(): Promise<void>;
  /** عدد الشرائح المرفقة (تشخيص واختبار). */
  attached(): number;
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

/**
 * مدير إعلانات تدفق واحد — نقي: يُنشأ حول مقبض جلسة مُحقون.
 *
 * - مستمعو الإضافة يُسجَّلون مرة واحدة للمدير، وتُزال كلها عند destroy.
 * - حدث أي شريحة لا يمسّ شريحة أخرى: يُتحقق من feedId وslotKey معاً.
 * - فشل التحميل (nativeAdFailedToLoad) يُبلَّغ لشريحته وحدها.
 * - pause/resume يُمرَّران للإضافة، وفتح أي نافذة/قائمة يوقف العرض.
 */
export function createNativeFeedManager(input: {
  feedId: string;
  handle: NativeFeedSessionHandle;
}): NativeFeedManager {
  const feedId = input.feedId.trim();
  const handle = input.handle;
  const slots = new Map<string, {
    element: unknown;
    handlers: NativeFeedSlotHandlers;
  }>();
  const listeners: NativeFeedHandle[] = [];
  let listening: Promise<void> | null = null;
  let destroyed = false;

  const dispatch = (
    event: unknown,
    kind: 'impression' | 'paid' | 'failed',
  ): void => {
    const identity = readEventIdentity(event);
    if (!identity) return;
    // تدفق آخر أو شريحة غير مرفقة: لا تُعالج ولا تُوكَّل لبطاقة أخرى.
    if (identity.feedId !== feedId) return;
    const slot = slots.get(identity.slotKey);
    if (!slot) return;
    if (kind === 'impression') {
      slot.handlers.onImpression?.({
        feedId: identity.feedId,
        slotKey: identity.slotKey,
      });
      return;
    }
    if (kind === 'failed') {
      slot.handlers.onFailed?.();
      return;
    }
    slot.handlers.onPaid?.(readPaidEvent(event));
  };

  const ensureListeners = (): Promise<void> => {
    if (listening) return listening;
    listening = (async () => {
      if (!handle.addListener) return;
      const addListener = handle.addListener.bind(handle);
      const register = async (
        event: string,
        kind: 'impression' | 'paid' | 'failed',
      ): Promise<void> => {
        try {
          listeners.push(await addListener(event, (payload) => {
            dispatch(payload, kind);
          }));
        } catch {
          // فشل تسجيل مستمع لا يمنع الإعلان ولا يُخترع حدث بديل.
        }
      };
      await register('nativeAdImpression', 'impression');
      await register('nativeAdFailedToLoad', 'failed');
      await register('nativeAdPaid', 'paid');
    })();
    return listening;
  };

  return {
    feedId,
    async attach(slotKey, element, handlers = {}) {
      const key = slotKey.trim();
      if (destroyed || !feedId || !key) return false;
      await ensureListeners();
      if (destroyed) return false;
      slots.set(key, { element, handlers });
      if (handle.attach) {
        try {
          await handle.attach(key, element);
        } catch {
          slots.delete(key);
          return false;
        }
      }
      return true;
    },
    async detach(slotKey) {
      const key = slotKey.trim();
      const slot = slots.get(key);
      if (!slot) return;
      slots.delete(key);
      if (handle.detach) await quietly(() => handle.detach?.(slot.element));
    },
    async pause() {
      if (destroyed || slots.size === 0) return;
      await quietly(() => handle.pause?.());
    },
    resume() {
      if (destroyed || slots.size === 0) return;
      try {
        handle.resume?.();
      } catch {
        // فشل الاستئناف لا يرمي: الإضافة تُعيد العرض عند تحديثها التالي.
      }
    },
    async destroy() {
      if (destroyed) return;
      destroyed = true;
      slots.clear();
      for (const listener of listeners) await quietly(() => listener.remove());
      listeners.length = 0;
      await quietly(() => handle.destroy());
    },
    attached() {
      return slots.size;
    },
  };
}

// ——— مدير واحد لكل تدفق على الشاشة + إيقاف عند النوافذ المغطية ———

interface FeedManagerEntry {
  manager: NativeFeedManager;
  users: number;
}

const feedManagers = new Map<string, FeedManagerEntry>();
let overlayObserver: MutationObserver | null = null;
let overlayOpen = false;

/** أي نافذة/قائمة تغطي الإعلان (Radix dialog/sheet/menu/listbox). */
const OVERLAY_SELECTOR = [
  '[role="dialog"]:not([aria-hidden="true"]):not([data-state="closed"])',
  '[role="alertdialog"]:not([aria-hidden="true"]):not([data-state="closed"])',
  '[role="menu"]:not([data-state="closed"])',
  '[role="listbox"]:not([data-state="closed"])',
].join(',');

function hasOpenOverlay(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    return Boolean(document.querySelector(OVERLAY_SELECTOR));
  } catch {
    return false;
  }
}

function applyOverlayState(): void {
  const open = hasOpenOverlay();
  if (open === overlayOpen) return;
  overlayOpen = open;
  for (const entry of feedManagers.values()) {
    if (open) {
      void entry.manager.pause().catch(() => undefined);
    } else {
      entry.manager.resume();
    }
  }
}

function startOverlayWatch(): void {
  if (overlayObserver || typeof document === 'undefined') return;
  if (typeof MutationObserver === 'undefined') return;
  overlayOpen = hasOpenOverlay();
  overlayObserver = new MutationObserver(() => applyOverlayState());
  overlayObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-hidden', 'data-state', 'role'],
  });
}

function stopOverlayWatch(): void {
  overlayObserver?.disconnect();
  overlayObserver = null;
  overlayOpen = false;
}

async function releaseManager(feedId: string): Promise<void> {
  const entry = feedManagers.get(feedId);
  if (!entry) return;
  entry.users -= 1;
  if (entry.users > 0) return;
  feedManagers.delete(feedId);
  if (feedManagers.size === 0) stopOverlayWatch();
  await entry.manager.destroy();
}

export type OpenNativeFeedManagerResult =
  | { ok: true; manager: NativeFeedManager; release: () => void }
  | { ok: false; reason: NativeFeedReason };

/**
 * يحصل على مدير التدفق المشترك لهذه الشاشة (يُنشأ مرة واحدة لكل feedId).
 *
 * - بلا واجهة إضافة (الويب) → unsupported، وبلا وحدة → no_provider.
 * - كل بطاقة تستدعي release مرة واحدة عند إزالتها؛ يُدمَّر المدير مع آخر
 *   بطاقة فقط، فلا مدير لكل بطاقة ولا مدير متروك.
 */
export async function acquireNativeFeedManager(input: {
  api: NativeFeedApi | null;
  unitId: string;
  feedId: string;
}): Promise<OpenNativeFeedManagerResult> {
  if (!input.api) return { ok: false, reason: 'unsupported' };
  const unitId = input.unitId.trim();
  if (!unitId) return { ok: false, reason: 'no_provider' };
  const feedId = input.feedId.trim();
  if (!feedId) return { ok: false, reason: 'error' };

  const existing = feedManagers.get(feedId);
  if (existing) {
    existing.users += 1;
    return {
      ok: true,
      manager: existing.manager,
      release: () => void releaseManager(feedId),
    };
  }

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

  const manager = createNativeFeedManager({ feedId, handle });
  feedManagers.set(feedId, { manager, users: 1 });
  startOverlayWatch();
  return {
    ok: true,
    manager,
    release: () => void releaseManager(feedId),
  };
}

/** للاختبار: يُدمّر كل المديرين المشتركين (لا يُستدعى في الإنتاج). */
export async function destroyNativeFeedManagers(): Promise<void> {
  const managers = [...feedManagers.values()];
  feedManagers.clear();
  stopOverlayWatch();
  for (const entry of managers) await quietly(() => entry.manager.destroy());
}
