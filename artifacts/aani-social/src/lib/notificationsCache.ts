/**
 * كاش إشعارات داخل الذاكرة فقط، مفصول حسب معرّف المستخدم.
 *
 * لا يُكتب شيء في localStorage أو أي تخزين دائم. المفتاح هو currentUserId،
 * فلا تتسرّب إشعارات حساب إلى حساب آخر عند تبديل الحساب. النسخة القديمة تبقى
 * للعرض الفوري ثم تُحدَّث بهدوء (fresh=false) بعد انقضاء المدة القصيرة.
 */

export const NOTIFICATIONS_CACHE_TTL_MS = 30_000;

type CacheableNotification = {
  id: string;
  created_at: string;
  is_read?: boolean;
};

type CacheEntry = {
  userId: string;
  items: CacheableNotification[];
  offset: number;
  hasMore: boolean;
  updatedAt: number;
};

const cacheByUser = new Map<string, CacheEntry>();

export type NotificationsCacheRead<T extends CacheableNotification> = {
  items: T[];
  offset: number;
  hasMore: boolean;
  /** true إذا كانت النسخة أحدث من المدة المحددة، فلا حاجة لتحديث هادئ. */
  fresh: boolean;
};

/** قراءة نسخة الحساب وحده. تُعيد null لغياب الحساب أو غياب نسخته. */
export function readNotificationsCache<T extends CacheableNotification>(
  userId: string,
  now = Date.now(),
): NotificationsCacheRead<T> | null {
  if (!userId) return null;
  const entry = cacheByUser.get(userId);
  if (!entry || entry.userId !== userId) return null;
  return {
    items: entry.items.slice() as T[],
    offset: entry.offset,
    hasMore: entry.hasMore,
    fresh: now - entry.updatedAt < NOTIFICATIONS_CACHE_TTL_MS,
  };
}

/** تخزين نسخة الحساب في الذاكرة فقط. */
export function writeNotificationsCache<T extends CacheableNotification>(
  userId: string,
  snapshot: { items: T[]; offset: number; hasMore: boolean },
  now = Date.now(),
): void {
  if (!userId) return;
  cacheByUser.set(userId, {
    userId,
    items: snapshot.items.slice(),
    offset: snapshot.offset,
    hasMore: snapshot.hasMore,
    updatedAt: now,
  });
}

/** إزالة كاش حساب واحد أو الكاش كله. */
export function clearNotificationsCache(userId?: string): void {
  if (typeof userId === 'string') {
    cacheByUser.delete(userId);
    return;
  }
  cacheByUser.clear();
}

function sortByNewest<T extends CacheableNotification>(items: T[]): T[] {
  return items.sort((left, right) => (
    (Date.parse(right.created_at) || 0) - (Date.parse(left.created_at) || 0)
    || right.id.localeCompare(left.id)
  ));
}

/** إدراج إشعار جديد بلا تكرار مع الحفاظ على الترتيب. */
export function mergeNotificationInsert<T extends CacheableNotification>(items: T[], inserted: T): T[] {
  if (!inserted || typeof inserted.id !== 'string' || !inserted.id) return items;
  if (items.some(item => item.id === inserted.id)) return items;
  return sortByNewest([...items, inserted]);
}

/** تحديث حالة القراءة لعنصر واحد مع الحفاظ على الترتيب والترقيم. */
export function applyNotificationReadUpdate<T extends CacheableNotification>(
  items: T[],
  id: string,
  isRead: boolean,
): T[] {
  let changed = false;
  const next = items.map(item => {
    if (item.id !== id || item.is_read === isRead) return item;
    changed = true;
    return { ...item, is_read: isRead };
  });
  return changed ? next : items;
}

/**
 * تجميع أحداث Realtime المتقاربة في تحديث واحد: عدة نداءات schedule خلال
 * المهلة تُنتج flush واحداً فقط. cancel يلغي المؤقت فلا تحديث بعد مغادرة الشاشة.
 */
export function createNotificationRealtimeBatcher(
  flush: () => void,
  delayMs = 150,
): {
  schedule: () => void;
  cancel: () => void;
  hasPending: () => boolean;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending = false;
  return {
    schedule() {
      pending = true;
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        if (!pending) return;
        pending = false;
        flush();
      }, delayMs);
    },
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending = false;
    },
    hasPending() {
      return pending;
    },
  };
}
