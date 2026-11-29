/**
 * منع تكرار الإشعار: معرّف حدث ثابت، وبصمة دائمة لا تُفقد عند إعادة التشغيل.
 *
 * الحارس في الذاكرة (pushForeground.ts وfirebase-messaging-sw.js) لا يكفي:
 * يُفقد عند إعادة تحميل الصفحة أو إعادة تشغيل عامل الخدمة، فيظهر الحدث نفسه
 * مرة أخرى. هنا المفتاح هو **معرّف الحدث الحقيقي** (لا النوع وحده)، والبصمة
 * تُخزَّن في مخزن دائم (IndexedDB في المتصفح) مع تقليم بسقف عمر وسقف عدد.
 *
 * الملف نقي: لا يلمس المتصفح، ويُحقن المخزن والوقت، فتُختبر السياسة وحدها.
 */

/** أسماء المخزن الدائم: نفسها في الصفحة وعامل الخدمة (مخزن واحد للمتصفح). */
export const DEDUPE_DB_NAME = 'aani-notifications';
export const DEDUPE_DB_VERSION = 1;
export const DEDUPE_STORE_NAME = 'shown';

/** عمر البصمة وسقف عددها: يمنع نمواً بلا حدّ في تخزين المتصفح. */
export const DEDUPE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const DEDUPE_LIMIT = 500;

export type DedupeData = Record<string, unknown> | undefined | null;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * معرّف الحدث الحقيقي: event_id من العامل، ثم معرّفات الحدث نفسها.
 * بلا معرّف حدث يعود '' — وعندها لا يُستخدم النوع مفتاحاً وحده.
 */
export function eventIdFromData(data: DedupeData): string {
  const source = data && typeof data === 'object' ? data : {};
  return text(source.event_id)
    || text(source.notification_id)
    || text(source.message_id)
    || text(source.call_id);
}

/** وسم/مفتاح الإشعار من معرّف الحدث، ووسم بديل صريح عند غيابه. */
export function dedupeKeyFor(data: DedupeData): string {
  const eventId = eventIdFromData(data);
  if (eventId) return `aani-${eventId}`;
  const source = data && typeof data === 'object' ? data : {};
  const type = text(source.type) || text(source.event_type) || 'notification';
  const reference = text(source.reference_id) || 'general';
  return `aani-${type}:${reference}`;
}

/** هل البصمة المحفوظة تمنع العرض الآن؟ (نفس النافذة الزمنية للمخزن). */
export function isDuplicateRecord(
  record: { at?: unknown } | null | undefined,
  now: number,
  ttlMs: number = DEDUPE_TTL_MS,
): boolean {
  if (!record) return false;
  const at = Number(record.at);
  if (!Number.isFinite(at) || at <= 0) return false;
  return now - at <= ttlMs;
}

/**
 * تقليم البصمات: إسقاط ما انتهى عمره، ثم الأقدم حتى السقف.
 * يعيد السجلات التي تبقى (بلا تحوير المدخل).
 */
export function pruneDedupeRecords(
  records: readonly { eventId: string; at: number }[],
  now: number,
  ttlMs: number = DEDUPE_TTL_MS,
  limit: number = DEDUPE_LIMIT,
): Array<{ eventId: string; at: number }> {
  const alive = records
    .filter(record => Number.isFinite(record.at) && now - record.at <= ttlMs)
    .sort((left, right) => right.at - left.at);
  return alive.slice(0, Math.max(0, limit));
}

/** مخزن دائم يُحقن: قراءة وقت البصمة، كتابتها، وتقليم المخزن. */
export type DedupeStore = {
  read: (key: string) => Promise<number | null>;
  write: (key: string, at: number) => Promise<void>;
  prune: (options: { now: number; ttlMs: number; limit: number }) => Promise<void>;
};

/**
 * حجز حدث واحد للعرض: يعيد true لأول مرة فقط، وfalse إن عُرض الحدث نفسه
 * داخل نافذة العمر. أي فشل في المخزن يُعيد true (لا يُسقط إشعاراً بسبب خطأ
 * تخزين)، ويبقى حارس الذاكرة في المسار نفسه.
 */
export function createDedupeClaim(deps: {
  store: DedupeStore;
  now?: () => number;
  ttlMs?: number;
  limit?: number;
}) {
  const now = deps.now ?? (() => Date.now());
  const ttlMs = deps.ttlMs ?? DEDUPE_TTL_MS;
  const limit = deps.limit ?? DEDUPE_LIMIT;

  return async function claim(key: string): Promise<boolean> {
    if (!key) return true;
    const at = now();
    try {
      const previous = await deps.store.read(key);
      if (isDuplicateRecord(previous === null ? null : { at: previous }, at, ttlMs)) return false;
      await deps.store.write(key, at);
      await deps.store.prune({ now: at, ttlMs, limit });
      return true;
    } catch {
      return true;
    }
  };
}

/**
 * مخزن دائم في المتصفح (IndexedDB). الصفحة وعامل الخدمة على الأصل نفسه
 * يتشاركان قاعدة واحدة، فالبصمة المكتوبة من مسار العرض الأول تمنع المسار
 * الثاني من عرض الحدث نفسه.
 */
export function createIndexedDbDedupeStore(
  factory: IDBFactory,
  databaseName: string = DEDUPE_DB_NAME,
  storeName: string = DEDUPE_STORE_NAME,
): DedupeStore {
  const open = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
    const request = factory.open(databaseName, DEDUPE_DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(storeName)) {
        database.createObjectStore(storeName, { keyPath: 'eventId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('dedupe_open_failed'));
    request.onblocked = () => reject(new Error('dedupe_open_blocked'));
  });

  const withStore = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest | null): Promise<T> => {
    const database = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(storeName, mode);
        let result: unknown = null;
        const request = work(transaction.objectStore(storeName));
        if (request) request.onsuccess = () => { result = request.result; };
        transaction.oncomplete = () => resolve(result as T);
        transaction.onerror = () => reject(transaction.error || new Error('dedupe_tx_failed'));
        transaction.onabort = () => reject(transaction.error || new Error('dedupe_tx_aborted'));
      });
    } finally {
      try {
        database.close();
      } catch {
        /* لا شيء */
      }
    }
  };

  return {
    async read(key: string): Promise<number | null> {
      const record = await withStore<{ at?: unknown } | null>('readonly', store => store.get(key));
      const at = Number(record && record.at);
      return Number.isFinite(at) && at > 0 ? at : null;
    },
    async write(key: string, at: number): Promise<void> {
      await withStore('readwrite', store => store.put({ eventId: key, at }));
    },
    async prune(options): Promise<void> {
      await withStore('readwrite', store => {
        const cursorRequest = store.openCursor();
        let seen = 0;
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (!cursor) return;
          seen += 1;
          const record = cursor.value || {};
          const at = Number(record.at) || 0;
          if (options.now - at > options.ttlMs || seen > options.limit) cursor.delete();
          cursor.continue();
        };
        return null;
      });
    },
  };
}
