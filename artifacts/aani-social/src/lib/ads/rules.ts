/**
 * قواعد الإعلانات العادية — وحدة نقية بلا شبكة وبلا قاعدة (قابلة للاختبار).
 *
 * - الإدراج يُحسب هنا من إعدادات الخادم وحدها: لا رقم ثابت في الكود.
 * - لا إعلان إذا: المفتاح العام مغلق، أو الموضع مغلق، أو بلغ المستخدم السقف
 *   اليومي، أو لم يبق عنصر عادي بعد موضع الإدراج.
 * - الإعلان لا يكون أول عنصر ولا آخر عنصر، ويُحترم الفاصل الأدنى بين إعلانين.
 */

import {
  AD_PLACEMENTS,
  AD_RESERVATION_TTL_MS,
  AD_VIEWABLE_TIMEOUT_MS,
  type AdNoAdReason,
  type AdPlacement,
  type AdPlacementSettings,
  type AdResult,
  type AdsSettings,
} from './types';

const PLACEMENT_SET: ReadonlySet<string> = new Set<string>(AD_PLACEMENTS);

const DISABLED_PLACEMENT = (placement: AdPlacement): AdPlacementSettings => ({
  placement,
  enabled: false,
  maxPerDay: 0,
  insertAfterItems: 3,
  minIntervalItems: 2,
  usedToday: 0,
});

function readCount(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  const rounded = Math.trunc(parsed);
  if (rounded < min || rounded > max) return fallback;
  return rounded;
}

/**
 * يقرأ رد `aani_ads_client_config`. أي حقل ناقص أو نوع خاطئ → null (fail-closed):
 * فتصبح كل المواضع مغلقة ولا يُعرض إعلان.
 */
export function parseAdsSettings(payload: unknown): AdsSettings | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  if (record.ok !== true) return null;
  if (typeof record.global_enabled !== 'boolean') return null;

  const rawPlacements = record.placements;
  const placements = {} as Record<AdPlacement, AdPlacementSettings>;
  for (const placement of AD_PLACEMENTS) {
    const raw =
      rawPlacements && typeof rawPlacements === 'object'
        ? (rawPlacements as Record<string, unknown>)[placement]
        : null;
    if (!raw || typeof raw !== 'object') {
      placements[placement] = DISABLED_PLACEMENT(placement);
      continue;
    }
    const entry = raw as Record<string, unknown>;
    placements[placement] = {
      placement,
      enabled: entry.enabled === true,
      maxPerDay: readCount(entry.max_ads_per_user_per_day, 0, 50, 0),
      insertAfterItems: readCount(entry.insert_after_items, 1, 50, 3),
      minIntervalItems: readCount(entry.min_interval_items, 1, 50, 2),
      usedToday: readCount(entry.used_today, 0, 50, 0),
    };
  }

  return { globalEnabled: record.global_enabled === true, placements };
}

/** إعدادات الموضع الفعّالة، أو null إذا كان مغلقاً بالمفتاح العام أو بالموضع. */
export function activePlacementSettings(
  settings: AdsSettings | null | undefined,
  placement: AdPlacement,
): AdPlacementSettings | null {
  if (!settings || !settings.globalEnabled) return null;
  const entry = settings.placements[placement];
  if (!entry || !PLACEMENT_SET.has(entry.placement) || !entry.enabled) return null;
  return entry;
}

/** كم إعلاناً بقي للمستخدم اليوم في هذا الموضع (0 إذا كان مغلقاً). */
export function remainingToday(
  settings: AdsSettings | null | undefined,
  placement: AdPlacement,
): number {
  const entry = activePlacementSettings(settings, placement);
  if (!entry) return 0;
  return Math.max(0, entry.maxPerDay - entry.usedToday);
}

export interface AdSlotPlanInput {
  settings: AdsSettings | null | undefined;
  placement: AdPlacement;
  /** عدد العناصر العادية المحمّلة الآن (منشورات/ريلز/قصص). */
  itemCount: number;
}

/**
 * مواضع الإدراج: فهرس العنصر العادي الذي يُعرض الإعلان بعده (0-based).
 * القائمة الناتجة حتمية ومحصورة بالسقف المتبقي اليوم.
 */
export function planAdSlots({
  settings,
  placement,
  itemCount,
}: AdSlotPlanInput): number[] {
  const entry = activePlacementSettings(settings, placement);
  if (!entry) return [];
  const total = Math.max(0, Math.trunc(itemCount));
  const remaining = Math.max(0, entry.maxPerDay - entry.usedToday);
  if (remaining === 0) return [];

  // لا إعلان قبل العنصر الأول ولا بعده بلا عنصر: نحتاج عنصراً عادياً بعده.
  const first = entry.insertAfterItems - 1;
  if (first < 0 || first >= total - 1) return [];

  const step = Math.max(entry.insertAfterItems, entry.minIntervalItems);
  const slots: number[] = [];
  let cursor = first;
  while (cursor < total - 1 && slots.length < remaining) {
    slots.push(cursor);
    cursor += step;
  }
  return slots;
}

/** مفتاح ثابت للعنصر الإعلاني: لا يتكرر عند إعادة رسم القائمة نفسها. */
export function adSlotKey(placement: AdPlacement, index: number, usedToday: number): string {
  return `ad:${placement}:${index}:${usedToday}`;
}

/**
 * فهرس الشريحة الحالية في Reels من موضع التمرير.
 *
 * يعتمد عدد عناصر التسلسل الفعلي (الريلز والإعلانات معاً) لا عدد الريلز وحده:
 * تثبيت الحد على عدد الريلز يمنع الوصول إلى آخر الشرائح بعد إدراج الإعلانات.
 */
export function reelActiveIndex(input: {
  scrollTop: number;
  slideHeight: number;
  itemCount: number;
}): number {
  const count = Math.max(0, Math.trunc(input.itemCount));
  if (count === 0) return 0;
  const height = input.slideHeight > 0 ? input.slideHeight : 1;
  const raw = Math.round(input.scrollTop / height);
  return Math.min(count - 1, Math.max(0, raw));
}

/**
 * بوّابة طلب إعلان القصص: طلب واحد لكل فتح للعارض.
 *
 * إعادة الرسم تُنتج مرجع `onDone` جديداً في كل مرة، فربط الطلب به يعيد تنفيذه
 * ويطلب إعلاناً ثانياً. البوّابة تفصل الطلب عن مراجع إعادة الرسم: أول نداء
 * يسمح، وما بعده يُرفض حتى `reset` (فتح جديد).
 */
export function createStoryAdRequestGate(): {
  shouldRequest: () => boolean;
  hasRequested: () => boolean;
  reset: () => void;
} {
  let requested = false;
  return {
    shouldRequest(): boolean {
      if (requested) return false;
      requested = true;
      return true;
    },
    hasRequested(): boolean {
      return requested;
    },
    reset(): void {
      requested = false;
    },
  };
}


/**
 * نتيجة الحجز على السقف اليومي: حجز مسبق بمهلة قصيرة (لا استهلاك قبل الظهور).
 */
export type AdReservation =
  | { allowed: true; impressionId: string }
  | { allowed: false; reason: AdNoAdReason };

export interface ReservedAdFlow {
  /** حجز مكان في السقف اليومي (خادمي، ذرّي، بمهلة دقيقتين). */
  reserve: () => Promise<AdReservation>;
  /** عرض الإعلان فعلياً. */
  show: () => Promise<AdResult>;
  /** تثبيت الظهور بعد أن وقع فعلاً. */
  confirm: (impressionId: string) => Promise<boolean>;
  /** تحرير الحجز عند عدم ظهور أي إعلان. */
  cancel: (impressionId: string) => Promise<boolean>;
}

export interface ReservedAdFlowOptions {
  /** إلغاء الطلب: إلغاء تركيب المكوّن أو تغيّر الموضع/الإعدادات. */
  signal?: AbortSignal;
  /** مهلة انتظار الظهور الفعلي بعد العرض (`AD_VIEWABLE_TIMEOUT_MS`). */
  viewableTimeoutMs?: number;
  /** مؤقّت قابل للحقن (اختبار المهلة). */
  schedule?: (callback: () => void, ms: number) => number;
  cancelSchedule?: (id: number) => void;
  /** ساعة قابلة للحقن (اختبار انتهاء الحجز). */
  now?: () => number;
}

function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

/** يحرّر الحجز بأمان: فشل التحرير لا يمنع إكمال المسار (الحجز ينتهي بمهلته). */
async function releaseReservation(
  flow: ReservedAdFlow,
  impressionId: string,
): Promise<boolean> {
  try {
    return await flow.cancel(impressionId);
  } catch {
    return false;
  }
}

/** يثبّت الظهور بأمان: فشل التثبيت لا يقلب ظهوراً وقع إلى فشل. */
async function confirmImpression(
  flow: ReservedAdFlow,
  impressionId: string,
): Promise<boolean> {
  try {
    return await flow.confirm(impressionId);
  } catch {
    return false;
  }
}

/**
 * حجز ثم عرض ثم تثبيت — لا تُستهلك الحصة اليومية إلا بظهور فعلي مثبَّت.
 *
 * - رفض الحجز (السقف أو الإعداد) → لا عرض إطلاقاً.
 * - ظهور إعلان → تثبيت الظهور: نجاح التثبيت وحده يعتمد النجاح، وفشلُه أو
 *   رفضُه (حجز منتهٍ/غير صالح/غير مملوك) يعيد `none` ويحرّر الحجز — fail-closed.
 * - لا مخزون/حجب/فشل/مهلة → تحرير الحجز فلا تُحسب على المستخدم.
 * - إلغاء قبل بدء الطلب أو بين الحجز والعرض → لا عرض ولا تثبيت، وتحرير الحجز.
 * - إلغاء أثناء العرض: إن كانت حاوية الإعلان أُزيلت فلا تثبيت ويُحرَّر الحجز،
 *   وإن كان الإعلان ملء الشاشة (أصلي) عرض نفسه فعلاً فيُثبَّت ظهوره.
 * - أي استثناء من الحجز/العرض → `error` بلا رفض غير معالَج، مع تحرير آمن.
 *
 * التحرير والتثبيت لا يُطلقان وعداً مرفوضاً أبداً، فالحجز ينتهي بمهلته
 * (دقيقتان) حتى لو فشل التحرير، ولا يتوقف تحميل المحتوى على أي منهما.
 */
export async function runReservedAdFlow(
  flow: ReservedAdFlow,
  options: ReservedAdFlowOptions = {},
): Promise<AdResult> {
  const signal = options.signal;
  const clock = options.now ?? Date.now;
  // أُلغي قبل أي شبكة: لا حجز ولا عرض.
  if (isAborted(signal)) return { kind: 'none', reason: 'cancelled' };

  let reservation: AdReservation;
  try {
    reservation = await flow.reserve();
  } catch {
    return { kind: 'none', reason: 'error' };
  }
  if (!reservation.allowed) {
    return { kind: 'none', reason: reservation.reason };
  }
  if (!reservation.impressionId) {
    // بلا معرّف حجز لا يمكن تثبيت الظهور ولا تحريره → لا عرض (fail-closed).
    return { kind: 'none', reason: 'error' };
  }

  const impressionId = reservation.impressionId;
  // لحظة الحجز: انتهاء صلاحيته (دقيقتان) يمنع أي تثبيت ظهور بعده.
  const reservedAtMs = clock();

  // أُلغي بين الحجز والعرض: لا عرض ولا تثبيت، والحجز يُحرَّر فوراً.
  if (isAborted(signal)) {
    await releaseReservation(flow, impressionId);
    return { kind: 'none', reason: 'cancelled' };
  }

  let result: AdResult;
  try {
    result = await flow.show();
  } catch {
    // العرض رمى استثناءً: لم يقع ظهور → تحرير آمن.
    await releaseReservation(flow, impressionId);
    return { kind: 'none', reason: 'error' };
  }

  if (result.kind === 'ad') {
    // الإعلان ظهر فعلاً، لكن إلغاء الطلب أثناء العرض يعني أن حاوية الإعلان
    // (في التدفق) أُزيلت مع تركيب المكوّن: ظهورها لم يعد قائماً، فلا يُثبَّت
    // ظهور لم يره المستخدم، ويُحرَّر الحجز بدلاً منه.
    // إعلان ملء الشاشة (أصلي) استثناء: عرض نفسه فوق التطبيق فعلاً بعد بدء
    // استدعاء SDK واكتماله، فيُثبَّت ظهوره ولو أُلغي الطلب أثناءه. إعلان بدأ
    // استدعاؤه ولم يكتمل (أو أُلغي قبل بدئه) لا يُثبَّت ظهوره.
    const completedFullscreen = result.fullscreen === true
      || (result.showStarted === true && result.showCompleted === true);
    if (isAborted(signal) && !completedFullscreen) {
      await releaseReservation(flow, impressionId);
      return { kind: 'none', reason: 'cancelled' };
    }
    // التثبيت شرط اعتماد الظهور: فشلُه أو رفضُه (حجز منتهٍ أو غير صالح أو
    // غير مملوك) يعني أن الخادم لم يثبّت ظهوراً، فلا يُعاد نجاح إعلان ولا
    // يُبقى الظهور معتمداً — النتيجة `none` (fail-closed).
    if (result.viewable) {
      // إعلان الويب: العرض ليس ظهوراً. `viewable` يُحل عند `impressionViewable`
      // وحده، والتثبيت يقع بعده فقط. لا يُنتظر هنا فلا يتعلق عرض المحتوى به.
      // مهلة الظهور مستقلة عن مهلة تحميل الإعلان، وإلغاء التركيب أو انتهاء
      // صلاحية الحجز يحرّر الحجز بلا تثبيت ظهور لم يره المستخدم.
      const schedule = options.schedule
        ?? ((callback: () => void, ms: number) => globalThis.setTimeout(callback, ms) as unknown as number);
      const cancelSchedule = options.cancelSchedule
        ?? ((id: number) => globalThis.clearTimeout(id));
      const waitTimeout = options.viewableTimeoutMs ?? AD_VIEWABLE_TIMEOUT_MS;
      let finished = false;
      let timer: number | null = null;
      let reportOutcome: ((seen: boolean) => void) | null = null;
      // نتيجة الظهور للواجهة: true فقط بعد تثبيت خادمي ناجح قبل المهلة.
      // false تعني: مهلة/إلغاء/انتهاء صلاحية/فشل تثبيت — تُسقط البطاقة.
      const viewed = new Promise<boolean>((resolve) => {
        reportOutcome = resolve;
      });
      const report = (seen: boolean) => {
        const settle = reportOutcome;
        reportOutcome = null;
        settle?.(seen);
      };
      const clearTimer = () => {
        if (timer === null) return;
        cancelSchedule(timer);
        timer = null;
      };
      const releaseNow = async () => {
        if (finished) return;
        finished = true;
        clearTimer();
        signal?.removeEventListener('abort', onAbort);
        await releaseReservation(flow, impressionId);
        // لا ظهور محتسب: الواجهة تُسقط البطاقة ولا تنتظر ظهوراً لن يقع.
        report(false);
      };
      function onAbort() {
        void releaseNow();
      }
      if (isAborted(signal)) {
        await releaseNow();
        return { ...result, viewable: viewed };
      }
      signal?.addEventListener('abort', onAbort, { once: true });
      // مهلة الظهور: لا تثبيت بلا `impressionViewable` قبلها، وتحرير واحد.
      timer = schedule(() => {
        void releaseNow();
      }, waitTimeout);
      void result.viewable.then(
        async (seen) => {
          // مزوّد قديم يُحل الوعد بلا قيمة (Promise<void>) = ظهور. الفشل
          // الصريح `false` وحده يعني عدم ظهور (إزالة/إلغاء/لا مخزون).
          if (seen === false) {
            await releaseNow();
            return;
          }
          if (finished) return;
          finished = true;
          clearTimer();
          signal?.removeEventListener('abort', onAbort);
          if (isAborted(signal)) {
            await releaseReservation(flow, impressionId);
            report(false);
            return;
          }
          // انتهت صلاحية الحجز قبل الظهور: لا تثبيت، ويُحرَّر الحجز.
          if (clock() - reservedAtMs >= AD_RESERVATION_TTL_MS) {
            await releaseReservation(flow, impressionId);
            report(false);
            return;
          }
          if (await confirmImpression(flow, impressionId)) {
            report(true);
            return;
          }
          await releaseReservation(flow, impressionId);
          report(false);
        },
        async () => {
          await releaseNow();
        },
      );
      return { ...result, viewable: viewed };
    }
    if (await confirmImpression(flow, impressionId)) return result;
    // محاولة تحرير الحجز: ليست نجاحاً، وفشلها لا يُغيّر النتيجة (المهلة
    // تُنهي الحجز وحده).
    await releaseReservation(flow, impressionId);
    return { kind: 'none', reason: 'error' };
  }

  // لا ظهور: يُحرَّر الحجز، وفشل التحرير لا يمنع إكمال المسار.
  await releaseReservation(flow, impressionId);
  return result;
}


// ——— طلب كسول لموضع إعلاني واحد ———

/** حالة طلب موضع إعلاني واحد داخل تركيب واحد. */
export type AdSlotState = 'idle' | 'requested' | 'ad' | 'none';

export interface AdSlotController {
  /**
   * يحجز الحق في بدء طلب الموضع. يعيد true مرة واحدة فقط لكل موضع:
   * الطلب البعيد لم يبدأ، والمرئي يبدأ مرة، والمقرَّر لا يُعاد طلبه أبداً.
   */
  claim(key: string): boolean;
  /** يثبّت نتيجة الموضع بعد انتهاء طلبه (ظهر إعلان أو لا). */
  settle(key: string, outcome: 'ad' | 'none'): void;
  stateOf(key: string): AdSlotState;
  /** هل حُسم الموضع؟ (لا طلب آخر بعده). */
  decided(key: string): boolean;
}

/**
 * مُمتلك طلبات الإعلانات لتركيب واحد: طلب واحد لكل موضع، وقرار واحد لا يُعاد.
 *
 * لا يعرف الشبكة ولا الزمن؛ الغرض منه منع الطلبات المكررة عند إعادة الرسم
 * والتمرير والتنقل، ومنع إعادة طلب موضع فشل أو أُلغي، فلا تتضاعف الطلبات
 * ولا تُستهلك حجوزات بلا عرض.
 */
export function createAdSlotController(): AdSlotController {
  const states = new Map<string, AdSlotState>();
  const stateOf = (key: string): AdSlotState => states.get(key) ?? 'idle';
  return {
    claim(key: string): boolean {
      if (stateOf(key) !== 'idle') return false;
      states.set(key, 'requested');
      return true;
    },
    settle(key: string, outcome: 'ad' | 'none'): void {
      states.set(key, outcome);
    },
    stateOf,
    decided(key: string): boolean {
      const state = stateOf(key);
      return state === 'ad' || state === 'none';
    },
  };
}

// ——— تسلسل Reels المختلط (ريل/إعلان) ———

export type AdSequenceItem<Post> =
  | { kind: 'reel'; post: Post }
  | { kind: 'ad'; key: string };

export interface ReelsSequenceInput<Post> {
  posts: Post[];
  /** فهارس المنشورات التي يُدرج إعلان بعدها (0-based). */
  adSlots: number[];
  /** مفتاح ثابت لموضع الإعلان. */
  adKeyForSlot: (index: number) => string;
  /** مواضع إعلان بلا إعلان فعلي: تُسقَط فلا تبقى شريحة سوداء فارغة. */
  droppedAdKeys?: ReadonlySet<string>;
}

/**
 * يبني تسلسل Reels: كل ريل يتبعه إعلان إن كان موضعه مخططاً ولم يُسقط.
 *
 * - ترتيب الريلز كما هو، ولا يُحذف ريل أو منشور بسبب إعلان.
 * - الإعلان يُسقط إذا لم يظهر (فشل/مهلة/لا مخزون/إلغاء)، فلا شريحة فارغة.
 * - النتيجة تُستخدم في الرسم وفي حساب فهرس التمرير معاً، فلا ينفصل الاثنان.
 */
export function buildReelsSequence<Post>(input: ReelsSequenceInput<Post>): AdSequenceItem<Post>[] {
  const dropped = input.droppedAdKeys ?? new Set<string>();
  const slots = new Set(input.adSlots);
  const sequence: AdSequenceItem<Post>[] = [];
  input.posts.forEach((post, index) => {
    sequence.push({ kind: 'reel', post });
    if (!slots.has(index)) return;
    const key = input.adKeyForSlot(index);
    if (dropped.has(key)) return;
    sequence.push({ kind: 'ad', key });
  });
  return sequence;
}

/**
 * فهرس الريل الظاهر بعد تغيّر التسلسل (إسقاط إعلان لم يظهر).
 *
 * يُثبَّت على الفيديو نفسه بمعرّفه، فلا يقفز التمرير إلى ريل آخر ولا يضيع
 * مكان المستخدم عند إسقاط شريحة إعلان.
 */
export function reelsIndexForPost<Post extends { id: string }>(
  sequence: AdSequenceItem<Post>[],
  postId: string | null | undefined,
): number {
  if (!postId) return 0;
  const index = sequence.findIndex(
    (item) => item.kind === 'reel' && item.post.id === postId,
  );
  return index < 0 ? 0 : index;
}

/**
 * فهرس الريل نفسه بعد تغيّر التسلسل: وصول إعدادات الإعلانات (إدراج مواضع)
 * أو إسقاط شريحة إعلان لم تظهر.
 *
 * - يُعاد الضبط بمعرّف الريل لا برقم الفهرس، فلا يقفز التمرير إلى ريل آخر.
 * - بلا معرّف سابق (أول رسم) أو بمعرّف لم يعد في التسلسل: الفهرس الحالي
 *   كما هو، فلا يُقفز المستخدم إلى أول ريل ولا يتحرك بلا سبب.
 */
export function reelsAnchorIndex<Post extends { id: string }>(
  sequence: AdSequenceItem<Post>[],
  anchorPostId: string | null | undefined,
  currentIndex: number,
): number {
  if (!anchorPostId) return currentIndex;
  const index = sequence.findIndex(
    (item) => item.kind === 'reel' && item.post.id === anchorPostId,
  );
  return index < 0 ? currentIndex : index;
}

/**
 * الريل التالي بعد موضع في التسلسل: يُستخدم عند فشل إعلان هو الشريحة الظاهرة،
 * فيُثبَّت المعرّف على الريل التالي قبل إسقاط الإعلان (لا على الريل السابق).
 *
 * يعيد null إن لم يبق ريل تالٍ: يبقى الموضع الحالي كما هو بلا قفز.
 */
export function nextReelIdAfter<Post extends { id: string }>(
  sequence: AdSequenceItem<Post>[],
  index: number,
): string | null {
  if (!Number.isFinite(index) || index < 0) return null;
  for (let next = index + 1; next < sequence.length; next += 1) {
    const item = sequence[next];
    if (item.kind === 'reel') return item.post.id;
  }
  return null;
}

// ——— إعلان القصص: الفاصل الأدنى ———

export interface StoryAdDueInput {
  settings: AdsSettings | null | undefined;
  /** مجموعات المستخدمين المفتوحة منذ آخر إعلان (تُصفَّر بعد كل إعلان). */
  groupsSinceAd: number;
}

/**
 * هل يُعرض إعلان قصص الآن بين مجموعتي مستخدمين؟
 *
 * - المفتاح العام والموضع والسقف اليومي من الخادم: أي إغلاق → لا إعلان.
 * - الفاصل = `max(insertAfterItems, minIntervalItems)`: لا يكفي
 *   `insertAfterItems` إذا كان أصغر من الحد الأدنى، فلا يتقارب إعلانان.
 * - الإعلان بين مجموعات المستخدمين دائماً، لا داخل شرائح القصة نفسها.
 */
export function storyAdDue(input: StoryAdDueInput): boolean {
  const entry = activePlacementSettings(input.settings, 'stories');
  if (!entry) return false;
  if (remainingToday(input.settings, 'stories') <= 0) return false;
  const gap = Math.max(entry.insertAfterItems, entry.minIntervalItems);
  const groups = Math.max(0, Math.trunc(input.groupsSinceAd));
  return groups > 0 && groups >= gap;
}



// ——— قرار بطاقة إعلان واحدة قبل أي طلب ———

/**
 * قرار بطاقة إعلان: تُطلب، أو لا تظهر فلا تبقى شريحة فارغة في التسلسل.
 *
 * `reason: null` تعني أن الإعدادات لم تصل بعد: لا قرار ولا إبلاغ، فوصولها
 * لاحقاً يجب أن يبدأ الطلب (لا تُحسم البطاقة لمجرد أنها لم تُطلب بعد).
 */
export type AdSlotDecision =
  | { canRequest: true }
  | { canRequest: false; reason: AdNoAdReason | null };

/**
 * يقرّر مصير بطاقة إعلان قبل الشبكة، بنفس ترتيب `requestAd` تماماً.
 *
 * - الإعدادات لم تصل → لا قرار (reason = null).
 * - المفتاح العام مغلق → global_disabled. الموضع مغلق → placement_disabled.
 * - لا مزوّد/وحدة لهذا الموضع → no_provider (ويشمل `unsupported` الأصلي:
 *   الموضع غير المربوط في هذه النسخة لا وحدة له).
 *
 * الغرض: كل بطاقة لا يمكن أن تُعرض تُبلَّغ للمكوّن الأب كـ«لا إعلان»، فتُسقط
 * Reels شريحتها وحدها بدل أن تبقى شريحة سوداء فارغة.
 */
export function adSlotDecision(input: {
  settings: AdsSettings | null | undefined;
  placement: AdPlacement;
  /** هل يملك المزوّد وحدة صالحة لهذا الموضع؟ (`hasUnitFor`) */
  hasUnit: boolean;
}): AdSlotDecision {
  if (!input.settings) return { canRequest: false, reason: null };
  if (!input.settings.globalEnabled) {
    return { canRequest: false, reason: 'global_disabled' };
  }
  if (!activePlacementSettings(input.settings, input.placement)) {
    return { canRequest: false, reason: 'placement_disabled' };
  }
  if (!input.hasUnit) return { canRequest: false, reason: 'no_provider' };
  return { canRequest: true };
}
