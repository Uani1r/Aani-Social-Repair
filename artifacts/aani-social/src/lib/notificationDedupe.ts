/**
 * منع تكرار الإشعار: معرّف حدث ثابت، وحجز ذرّي دائم بين الصفحة وعامل الخدمة.
 *
 * الحارس في الذاكرة لا يكفي: يُفقد عند إعادة التحميل أو إعادة تشغيل العامل.
 * هنا المفتاح هو **معرّف الحدث الحقيقي** (لا النوع وحده)، والحجز مرحلتان:
 *
 *   1. `claim(key)` حجز ذرّي **قبل** العرض: إضافة مفتاح واحد في معاملة
 *      IndexedDB واحدة (add يفشل إن كان المفتاح موجوداً)، فلا يحجز مساران
 *      الحدث نفسه في وقت واحد.
 *   2. `confirm(key)` بعد نجاح `showNotification` فقط: يحوّل الحجز إلى
 *      «معروض».
 *   3. `release(key)` عند فشل العرض: يحذف الحجز، فيُعاد الحدث في المرة القادمة.
 *
 * الحجز القديم (claim) يُعتبر مكرراً داخل نافذة قصيرة فقط، فإن مات المسار
 * أثناء العرض عاد الحدث بعد انتهاء النافذة بدل ضياعه.
 *
 * التقليم يحتفظ بأحدث 500 بصمة **حسب الوقت** ويسقط ما انتهى عمره.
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

/** مدة صلاحية الحجز قبل تأكيد العرض: بعدها يُعاد الحدث بدل ضياعه. */
export const DEDUPE_CLAIM_TTL_MS = 30_000;

export type DedupeState = 'claim' | 'shown';

export type DedupeRecord = { key: string; at: number; state: DedupeState };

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

/** هل البصمة المحفوظة تمنع العرض الآن؟ (معروض داخل العمر، أو حجز حديث). */
export function isDuplicateRecord(
  record: DedupeRecord | null | undefined,
  now: number,
  options: { ttlMs?: number; claimTtlMs?: number } = {},
): boolean {
  if (!record) return false;
  const at = Number(record.at);
  if (!Number.isFinite(at) || at <= 0) return false;
  const ttlMs = options.ttlMs ?? DEDUPE_TTL_MS;
  const claimTtlMs = options.claimTtlMs ?? DEDUPE_CLAIM_TTL_MS;
  if (now - at < 0) return true;
  if (record.state === 'claim') return now - at <= claimTtlMs;
  return now - at <= ttlMs;
}

/**
 * التقليم: إسقاط المنتهي (باستثناء الحجوزات الحديثة)، ثم الاحتفاظ بأحدث
 * `limit` بصمة **حسب الوقت**.
 */
export function pruneDedupeRecords(
  records: readonly DedupeRecord[],
  now: number,
  ttlMs: number = DEDUPE_TTL_MS,
  limit: number = DEDUPE_LIMIT,
  claimTtlMs: number = DEDUPE_CLAIM_TTL_MS,
): DedupeRecord[] {
  const alive = records.filter(record => {
    const at = Number(record.at);
    if (!Number.isFinite(at) || at <= 0) return false;
    const window = record.state === 'claim' ? claimTtlMs : ttlMs;
    return now - at <= window;
  });
  return alive
    .sort((left, right) => right.at - left.at)
    .slice(0, Math.max(0, limit));
}

/** مخزن دائم ذرّي يُحقن: الصفحة وعامل الخدمة يملكان التخزين نفسه. */
export type DedupeStore = {
  /** يقرأ البصمة، أو null. */
  read: (key: string) => Promise<DedupeRecord | null>;
  /** إضافة ذرّية: true إذا أُضيف، وfalse إذا كان المفتاح موجوداً. */
  add: (record: DedupeRecord) => Promise<boolean>;
  /** تحويل حجز إلى «معروض». */
  confirm: (key: string, at: number) => Promise<void>;
  /** حذف حجز فاشل حتى يُعاد الحدث. */
  release: (key: string) => Promise<void>;
  /** تقليم المخزن (عمر + أحدث `limit`). */
  prune: (options: { now: number; ttlMs: number; limit: number; claimTtlMs: number }) => Promise<void>;
};

/**
 * حارس الحدث: حجز ذرّي قبل العرض، تأكيد بعد النجاح، تحرير بعد الفشل.
 * أي فشل في المخزن يُعامل «لا نمنع» (لا يُسقط إشعاراً بسبب خطأ تخزين).
 */
export function createDedupeGuard(deps: {
  store: DedupeStore;
  now?: () => number;
  ttlMs?: number;
  limit?: number;
  claimTtlMs?: number;
}) {
  const now = deps.now ?? (() => Date.now());
  const ttlMs = deps.ttlMs ?? DEDUPE_TTL_MS;
  const limit = deps.limit ?? DEDUPE_LIMIT;
  const claimTtlMs = deps.claimTtlMs ?? DEDUPE_CLAIM_TTL_MS;

  const prune = async (at: number): Promise<void> => {
    try {
      await deps.store.prune({ now: at, ttlMs, limit, claimTtlMs });
    } catch {
      /* التقليم ليس شرطاً للعرض */
    }
  };

  return {
    /** حجز ذرّي: false إن كان الحدث معروضاً أو محجوزاً الآن. */
    async claim(key: string): Promise<boolean> {
      if (!key) return true;
      const at = now();
      try {
        const existing = await deps.store.read(key);
        if (isDuplicateRecord(existing, at, { ttlMs, claimTtlMs })) return false;
        // الحجز القديم المنتهي يُحذف ثم يُضاف من جديد (ذرّية الإضافة).
        if (existing) await deps.store.release(key);
        const added = await deps.store.add({ key, at, state: 'claim' });
        void prune(at);
        return added;
      } catch {
        return true;
      }
    },

    /** بعد نجاح العرض فقط: الحجز يصبح «معروضاً». */
    async confirm(key: string): Promise<void> {
      if (!key) return;
      try {
        await deps.store.confirm(key, now());
      } catch {
        /* لا يُفشل الإشعار بسبب تعذر التأكيد */
      }
    },

    /** فشل العرض: يُحرَّر الحجز ليُعاد الحدث في المحاولة القادمة. */
    async release(key: string): Promise<void> {
      if (!key) return;
      try {
        await deps.store.release(key);
      } catch {
        /* لا شيء */
      }
    },
  };
}

/**
 * مخزن IndexedDB (المتصفح). الصفحة وعامل الخدمة على الأصل نفسه يتشاركان
 * قاعدة واحدة، فالحجز المكتوب من مسار يمنع المسار الآخر من عرض الحدث نفسه.
 * `add` ذرّي: معاملة واحدة ترمي ConstraintError إن كان المفتاح موجوداً.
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
        database.createObjectStore(storeName, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('dedupe_open_failed'));
    request.onblocked = () => reject(new Error('dedupe_open_blocked'));
  });

  type Work<T> = (store: IDBObjectStore, resolve: (value: T) => void, reject: (error: unknown) => void) => void;

  const run = async <T>(mode: IDBTransactionMode, work: Work<T>): Promise<T> => {
    const database = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(storeName, mode);
        let settled = false;
        const finish = (): void => {
          if (settled) return;
          settled = true;
          try {
            database.close();
          } catch {
            /* لا شيء */
          }
        };
        transaction.oncomplete = finish;
        transaction.onerror = () => {
          finish();
          reject(transaction.error || new Error('dedupe_tx_failed'));
        };
        transaction.onabort = () => {
          finish();
          reject(transaction.error || new Error('dedupe_tx_aborted'));
        };
        work(transaction.objectStore(storeName), value => {
          finish();
          resolve(value);
        }, error => {
          finish();
          reject(error);
        });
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
    read(key) {
      return run<DedupeRecord | null>('readonly', (store, resolve, reject) => {
        const request = store.get(key);
        request.onsuccess = () => {
          const value = request.result as DedupeRecord | undefined;
          resolve(value && typeof value.key === 'string' ? value : null);
        };
        request.onerror = () => reject(request.error);
      });
    },
    add(record) {
      return run<boolean>('readwrite', (store, resolve) => {
        try {
          const request = store.add(record);
          request.onsuccess = () => resolve(true);
          request.onerror = event => {
            // وجود المفتاح ليس خطأً: مسار آخر حجز الحدث.
            event.preventDefault();
            event.stopPropagation();
            resolve(false);
          };
        } catch {
          resolve(false);
        }
      });
    },
    async confirm(key, at) {
      await run<void>('readwrite', (store, resolve) => {
        const request = store.put({ key, at, state: 'shown' } as DedupeRecord);
        request.onsuccess = () => resolve();
        request.onerror = () => resolve();
      });
    },
    async release(key) {
      await run<void>('readwrite', (store, resolve) => {
        const request = store.delete(key);
        request.onsuccess = () => resolve();
        request.onerror = () => resolve();
      });
    },
    async prune(options) {
      const records = await run<DedupeRecord[]>('readonly', (store, resolve, reject) => {
        const request = store.getAll();
        request.onsuccess = () => resolve((request.result || []) as DedupeRecord[]);
        request.onerror = () => reject(request.error);
      });
      const keep = new Set(pruneDedupeRecords(records, options.now, options.ttlMs, options.limit, options.claimTtlMs).map(record => record.key));
      const stale = records.filter(record => !keep.has(record.key));
      if (stale.length === 0) return;
      await run<void>('readwrite', (store, resolve) => {
        for (const record of stale) store.delete(record.key);
        resolve();
      });
    },
  };
}
