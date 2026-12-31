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
  /** أُبطلت الصلاحية بعد حدث حظر/رفع حظر: تُعرض العناصر ثم يُحدَّث الكاش بهدوء. */
  stale: boolean;
  /** رقم جيل القراءة التلقائية الذي كُتبت هذه النسخة عنده. */
  readGeneration: number;
  /** معرّفات علّمتها القراءة التلقائية كمقروءة: لا يعيد جلب متأخر أو Realtime كتابتها false. */
  readLockedIds: Set<string>;
};

const cacheByUser = new Map<string, CacheEntry>();
const readGenerationByUser = new Map<string, number>();

/** رقم جيل القراءة التلقائية الحالي للحساب (يتغير عند كل نجاح للقراءة التلقائية). */
export function getNotificationsReadGeneration(userId: string): number {
  if (!userId) return 0;
  return readGenerationByUser.get(userId) ?? 0;
}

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
    fresh: !entry.stale && now - entry.updatedAt < NOTIFICATIONS_CACHE_TTL_MS,
  };
}

export type NotificationsCacheWriteOptions = {
  /** رقم جيل القراءة التلقائية وقت بدء الجلب: نتيجة الجلب الأقدم لا تُرجع حالة القراءة. */
  readGenerationAtStart?: number;
  /** معرّفات يُسمح بإرجاعها إلى is_read=false صراحةً (تراجع القراءة الفردية فقط). */
  releaseReadLockIds?: string[];
};

/** تخزين نسخة الحساب في الذاكرة فقط. */
export function writeNotificationsCache<T extends CacheableNotification>(
  userId: string,
  snapshot: { items: T[]; offset: number; hasMore: boolean },
  now = Date.now(),
  options: NotificationsCacheWriteOptions = {},
): void {
  if (!userId) return;
  const existing = cacheByUser.get(userId);
  const lockedIds = new Set<string>(existing?.readLockedIds ?? []);
  for (const id of options.releaseReadLockIds ?? []) lockedIds.delete(id);
  // نتيجة جلب بدأ قبل نجاح القراءة التلقائية (أو أي كتابة لا تحمل رقم جيل):
  // تحافظ على is_read=true للعناصر التي علّمتها القراءة التلقائية وحدها.
  const preserveLockedRead = existing !== undefined
    && (options.readGenerationAtStart === undefined
      || existing.readGeneration > options.readGenerationAtStart);
  const items = snapshot.items.map(item => {
    if (preserveLockedRead && item.is_read !== true && lockedIds.has(item.id)) {
      return { ...item, is_read: true };
    }
    return item;
  });
  cacheByUser.set(userId, {
    userId,
    items,
    offset: snapshot.offset,
    hasMore: snapshot.hasMore,
    updatedAt: now,
    stale: false,
    readGeneration: existing?.readGeneration ?? getNotificationsReadGeneration(userId),
    readLockedIds: lockedIds,
  });
}

/**
 * إبطال صلاحية كاش حساب واحد بلا حذف: تبقى العناصر وoffset وhasMore كما هي،
 * وتصبح fresh=false فقط في القراءة التالية ليُنفَّذ تحديث هادئ واحد.
 */
export function invalidateNotificationsCache(userId: string): void {
  if (!userId) return;
  const entry = cacheByUser.get(userId);
  if (!entry) return;
  entry.stale = true;
}

/** نسخة جديدة من العناصر بكل عنصر is_read=true، بلا تعديل المصفوفة أو العناصر الأصلية. */
export function markNotificationsReadCopy<T extends CacheableNotification>(items: T[]): T[] {
  return items.map(item => ({ ...item, is_read: true }));
}

/**
 * مزامنة كاش القراءة التلقائية: كل عناصر كاش الحساب تصبح is_read=true، مع
 * الحفاظ على offset وhasMore وupdatedAt (لا تُمدَّد صلاحية TTL بلا جلب جديد).
 * تُرجع رقم الجيل الجديد.
 */
export function markNotificationsCacheRead(userId: string): number {
  if (!userId) return 0;
  const nextGeneration = getNotificationsReadGeneration(userId) + 1;
  readGenerationByUser.set(userId, nextGeneration);
  const entry = cacheByUser.get(userId);
  if (entry) {
    const lockedIds = new Set(entry.readLockedIds);
    entry.items = entry.items.map(item => {
      lockedIds.add(item.id);
      return { ...item, is_read: true };
    });
    entry.readLockedIds = lockedIds;
    entry.readGeneration = nextGeneration;
  }
  return nextGeneration;
}

/** تحرير قفل القراءة لعنصر واحد بعد تراجع القراءة الفردية الفاشلة. */
export function releaseNotificationsCacheReadLock(userId: string, id: string): void {
  if (!userId || !id) return;
  cacheByUser.get(userId)?.readLockedIds.delete(id);
}

/** إزالة كاش حساب واحد أو الكاش كله. */
export function clearNotificationsCache(userId?: string): void {
  if (typeof userId === 'string') {
    cacheByUser.delete(userId);
    readGenerationByUser.delete(userId);
    return;
  }
  cacheByUser.clear();
  readGenerationByUser.clear();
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
