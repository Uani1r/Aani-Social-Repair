/**
 * بطاقة الإشعار داخل التطبيق (In-App Banner).
 *
 * منطق نقي ومنفصل عن الواجهة: دمج الإشعارات المتقاربة في بطاقة واحدة مع عدّاد
 * حقيقي، ومنع عرض الحدث نفسه مرتين، وتقليم بالعمر والسقف. لا يلمس DOM، فيُختبر
 * مباشرة، والواجهة (NotificationBanner.tsx) تقرأ منه فقط.
 *
 * منع التكرار هنا يخص **البطاقة داخل التطبيق** وحدها: لا يمنع إشعار Push ولا
 * يُستبدل بمنع التكرار الدائم في مسار Push (IndexedDB في notificationDedupe).
 */

export type BannerNotice = {
  /** معرّف الحدث: لا تُعرض البطاقة نفسها مرتين. */
  id: string;
  /** معرّف صاحب الحدث: أساس التجميع، ولا تجميع بلا معرّف. */
  actorId?: string;
  /** اسم صاحب الحدث (بلا UUID). */
  actorName: string;
  /** صورة صاحب الحساب إن كانت متاحة في هذه الواجهة. */
  actorAvatar?: string;
  /** وصف الفعل المختصر، مثل: أرسل إليك رسالة. */
  body: string;
  createdAt: number;
};

export type BannerItem = {
  /** معرّف البطاقة: معرّف أول حدث دُمج فيها. */
  id: string;
  /** كل معرّفات الأحداث في البطاقة، لمنع التكرار. */
  ids: string[];
  /** معرّف صاحب الحدث: التجميع يعتمد عليه وحده. */
  actorId: string;
  actorName: string;
  actorAvatar: string;
  body: string;
  latestAt: number;
  /** عدد الأحداث المجمّعة (عداد حقيقي، لا رقم مخترع). */
  count: number;
};

/** مدة بقاء البطاقة، وسقف عددها، ونافذة تجميع أحداث الشخص نفسه. */
export const BANNER_TTL_MS = 6_000;
export const BANNER_LIMIT = 3;
export const BANNER_GROUP_WINDOW_MS = 4_000;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** حرف أول من الاسم لأيقونة بديلة أنيقة عند غياب الصورة. */
export function bannerInitial(name: string): string {
  const letters = Array.from(text(name));
  return letters.length ? letters[0] : 'آ';
}

/**
 * دمج إشعار في قائمة البطاقات:
 *   * الحدث نفسه (نفس المعرّف) لا يُضاف مرتين.
 *   * التجميع يعتمد على **معرّف صاحب الحدث** وحده: حسابان مختلفان لا يُدمجان
 *     أبداً حتى لو تطابق اسماهما، ولا يُجمع صاحب هوية مفقودة (بلا معرّف).
 *   * السقف يُسقط الأقدم، فيبقى الأحدث ظاهراً.
 */
export function mergeBannerItems(
  items: readonly BannerItem[],
  notice: BannerNotice,
  options: { now?: number; limit?: number; windowMs?: number } = {},
): BannerItem[] {
  const id = text(notice.id);
  if (!id) return [...items];
  if (items.some(item => item.ids.includes(id))) return [...items];

  const now = Number.isFinite(options.now) ? Number(options.now) : notice.createdAt;
  const limit = Math.max(1, options.limit ?? BANNER_LIMIT);
  const windowMs = Math.max(0, options.windowMs ?? BANNER_GROUP_WINDOW_MS);
  const actorId = text(notice.actorId);
  const actorName = text(notice.actorName);
  const body = text(notice.body);

  // التجميع بمعرّف الفاعل الحقيقي فقط، داخل نافذة قصيرة.
  const groupIndex = actorId === ''
    ? -1
    : items.findIndex(item => (
      item.actorId === actorId
      && now - item.latestAt <= windowMs
    ));
  if (groupIndex >= 0) {
    const merged = [...items];
    const current = merged[groupIndex];
    merged[groupIndex] = {
      ...current,
      ids: [...current.ids, id],
      body,
      latestAt: now,
      count: current.count + 1,
      actorName: current.actorName || actorName,
      actorAvatar: text(current.actorAvatar) || text(notice.actorAvatar),
    };
    return merged;
  }

  const item: BannerItem = {
    id,
    ids: [id],
    actorId,
    actorName,
    actorAvatar: text(notice.actorAvatar),
    body,
    latestAt: now,
    count: 1,
  };
  return [item, ...items].slice(0, limit);
}

/** إسقاط البطاقات المنتهية (العمر محسوب من آخر حدث فيها). */
export function pruneBannerItems(
  items: readonly BannerItem[],
  now: number,
  ttlMs: number = BANNER_TTL_MS,
): BannerItem[] {
  return items.filter(item => now - item.latestAt < ttlMs);
}

/* ===== مخزن البطاقة: مشترك بين الواجهة ومصدر الحدث في Shell ===== */

type Listener = (items: BannerItem[]) => void;

let bannerItemsState: BannerItem[] = [];
const listeners = new Set<Listener>();
const openers = new Map<string, () => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

const emit = (): void => {
  for (const listener of listeners) listener(bannerItemsState);
};

export function bannerItems(): BannerItem[] {
  return bannerItemsState;
}

export function subscribeNotificationBanner(listener: Listener): () => void {
  listeners.add(listener);
  listener(bannerItemsState);
  return () => listeners.delete(listener);
}

function scheduleDismiss(id: string): void {
  if (typeof setTimeout !== 'function') return;
  const existing = timers.get(id);
  if (existing) clearTimeout(existing);
  timers.set(id, setTimeout(() => dismissNotificationBanner(id), BANNER_TTL_MS));
}

/**
 * عرض بطاقة لحدث واحد. `onOpen` يُحفظ للبطاقة ويُنفَّذ عند الضغط عليها
 * (الوجهة الصحيحة التي يحددها مصدر الحدث، لا بطاقة تعرف المسارات بنفسها).
 */
export function showNotificationBanner(notice: BannerNotice, onOpen?: () => void): void {
  bannerItemsState = mergeBannerItems(bannerItemsState, notice, { now: notice.createdAt });
  const card = bannerItemsState.find(item => item.ids.includes(notice.id)) || bannerItemsState[0];
  if (card && onOpen) openers.set(card.id, onOpen);
  if (card) scheduleDismiss(card.id);
  emit();
}

export function dismissNotificationBanner(id: string): void {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
  openers.delete(id);
  bannerItemsState = bannerItemsState.filter(item => item.id !== id);
  emit();
}

export function openNotificationBanner(id: string): void {
  const onOpen = openers.get(id);
  dismissNotificationBanner(id);
  if (onOpen) onOpen();
}

/** إفراغ المخزن (اختبارات أو خروج من الحساب). */
export function resetNotificationBanners(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  openers.clear();
  bannerItemsState = [];
  emit();
}
