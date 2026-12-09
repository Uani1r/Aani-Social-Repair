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
 * حجز ثم عرض ثم تثبيت — لا تُستهلك الحصة اليومية إلا بظهور فعلي.
 *
 * - رفض الحجز (السقف أو الإعداد) → لا عرض إطلاقاً.
 * - ظهور إعلان → تثبيت الظهور (وفشل التثبيت لا يُلغي ظهوراً وقع).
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
    // إعلان ملء الشاشة (أصلي) استثناء: عرض نفسه فوق التطبيق فعلاً، فيُثبَّت
    // ظهوره ولو أُلغي الطلب بعده، وفشل التثبيت لا يُحوّله إلى فشل.
    if (isAborted(signal) && result.fullscreen !== true) {
      await releaseReservation(flow, impressionId);
      return { kind: 'none', reason: 'cancelled' };
    }
    await confirmImpression(flow, impressionId);
    return result;
  }

  // لا ظهور: يُحرَّر الحجز، وفشل التحرير لا يمنع إكمال المسار.
  await releaseReservation(flow, impressionId);
  return result;
}
