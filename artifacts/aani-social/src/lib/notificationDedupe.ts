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

/** سجل الحجز: المفتاح، الوقت، الحالة، ومعرّف المحاولة المالكة. */
export type DedupeRecord = { key: string; at: number; state: DedupeState; token?: string };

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

/** مخزن دائم ذرّي يُحقن: الصفحة وعامل الخدمة يملكان التخزين نفسه.
 *
 * `claim` عملية واحدة داخل معاملة readwrite واحدة: تقرأ السجل، تحدد انتهاء
 * صلاحيته، تحذفه إن انتهى، ثم تضيف حجزاً جديداً بمعرّف محاولة — فلا يوجد
 * read ثم release ثم add في معاملات منفصلة يمكن أن يتسلل بينها مسار آخر.
 *
 * `prune` أيضاً معاملة readwrite واحدة، ولا يحذف إلا صفاً ما زال مطابقاً
 * للقطة القراءة (نفس at وstate وtoken)، فلا يُحذف حجز أحدث حُلّ محل صف قديم.
 */
export type DedupeStore = {
  /** حجز ذرّي: true إذا حُجز لهذه المحاولة، وfalse إن كان الحدث صالحاً لغيره. */
  claim: (record: { key: string; at: number; token: string }, options: { ttlMs: number; claimTtlMs: number }) => Promise<boolean>;
  /** تأكيد الحجز بعد نجاح العرض، بشرط أن المحاولة ما زالت مالكة. */
  confirm: (key: string, token: string, at: number) => Promise<void>;
  /** تحرير الحجز عند الفشل، بشرط الملكية نفسها. */
  release: (key: string, token: string) => Promise<void>;
  /** تقليم المخزن (عمر + أحدث `limit` حسب الوقت). */
  prune: (options: { now: number; ttlMs: number; limit: number; claimTtlMs: number }) => Promise<void>;
};

/** معرّف محاولة فريد لكل حجز: لا يؤكد أو يحرر إلا مالك المحاولة. */
function createAttemptToken(): string {
  try {
    const cryptoApi = typeof globalThis !== 'undefined' ? (globalThis.crypto as Crypto | undefined) : undefined;
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  } catch {
    /* يُستخدم البديل */
  }
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * حارس الحدث: حجز ذرّي قبل العرض، تأكيد بعد النجاح، تحرير بعد الفشل — كلها
 * بمعرّف محاولة، فلا يؤثر مسار قديم على حجز أحدث. أي فشل في المخزن يُعامل
 * «لا نمنع».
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
    /** حجز ذرّي: يعيد معرّف المحاولة، أو null إن كان الحدث معروضاً/محجوزاً. */
    async claim(key: string): Promise<string | null> {
      if (!key) return null;
      const token = createAttemptToken();
      const at = now();
      try {
        const claimed = await deps.store.claim({ key, at, token }, { ttlMs, claimTtlMs });
        if (!claimed) return null;
        void prune(at);
        return token;
      } catch {
        // فشل التخزين: لا نمنع، ونعطي محاولة حرّة بلا ملكية مخزَّنة.
        return `free-${token}`;
      }
    },

    /** بعد نجاح العرض فقط: الحجز يصبح «معروضاً» إن كانت المحاولة ما زالت مالكة. */
    async confirm(key: string, token: string): Promise<void> {
      if (!key || !token) return;
      try {
        await deps.store.confirm(key, token, now());
      } catch {
        /* لا يُفشل الإشعار بسبب تعذر التأكيد */
      }
    },

    /** فشل العرض: يُحرَّر الحجز إن كانت المحاولة ما زالت مالكة. */
    async release(key: string, token: string): Promise<void> {
      if (!key || !token) return;
      try {
        await deps.store.release(key, token);
      } catch {
        /* لا شيء */
      }
    },
  };
}

/**
 * هل يُحذف الصف الحالي ضمن التقليم؟
 * لا يُحذف إلا إذا كان ما زال **نفس** الصف الذي قرأته القطة (at وstate
 * وtoken)، وكان خارج قائمة الاحتفاظ — فحجز أحدث على المفتاح نفسه ينجو.
 */
export function shouldPruneRecord(
  snapshot: DedupeRecord,
  current: DedupeRecord | null | undefined,
  keep: ReadonlySet<string>,
): boolean {
  if (!current) return false;
  if (current.at !== snapshot.at) return false;
  if (current.state !== snapshot.state) return false;
  if ((current.token || '') !== (snapshot.token || '')) return false;
  return !keep.has(current.key);
}

/** يخطط للحذف من لقطة قراءة ونسخة حيّة، بنفس شرط الملكية أعلاه. */
export function planDedupeDeletions(
  snapshot: readonly DedupeRecord[],
  live: readonly DedupeRecord[],
  now: number,
  ttlMs: number = DEDUPE_TTL_MS,
  limit: number = DEDUPE_LIMIT,
  claimTtlMs: number = DEDUPE_CLAIM_TTL_MS,
): string[] {
  const keep = new Set(
    pruneDedupeRecords(snapshot, now, ttlMs, limit, claimTtlMs).map(record => record.key),
  );
  const liveByKey = new Map(live.map(record => [record.key, record]));
  return snapshot
    .filter(record => shouldPruneRecord(record, liveByKey.get(record.key), keep))
    .map(record => record.key);
}

export type DedupeGuard = ReturnType<typeof createDedupeGuard>;


/**
 * مخزن IndexedDB (المتصفح). الصفحة وعامل الخدمة على الأصل نفسه يتشاركان
 * قاعدة واحدة، فالحجز المكتوب من مسار يمنع المسار الآخر من عرض الحدث نفسه.
 * كل عملية هنا معاملة واحدة، والحجز يقرأ ويقرر ويحذف المنتهي ويضيف في
 * المعاملة نفسها (ذرّي)، ولا يعتمد على read ثم write منفصلين.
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

  type Work = (store: IDBObjectStore) => void;

  const run = async <T>(mode: IDBTransactionMode, work: Work, read: () => T): Promise<T> => {
    const database = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(storeName, mode);
        let settled = false;
        const settle = (value: T | null, error?: unknown): void => {
          if (settled) return;
          settled = true;
          try {
            database.close();
          } catch {
            /* لا شيء */
          }
          if (error !== undefined) reject(error);
          else resolve((value === null ? read() : value) as T);
        };
        transaction.oncomplete = () => settle(read());
        transaction.onerror = () => settle(null, transaction.error || new Error('dedupe_tx_failed'));
        transaction.onabort = () => settle(null, transaction.error || new Error('dedupe_tx_aborted'));
        try {
          work(transaction.objectStore(storeName));
        } catch (error) {
          settle(null, error);
        }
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
    claim(record, options) {
      let outcome = false;
      return run<boolean>('readwrite', store => {
        const get = store.get(record.key);
        get.onsuccess = () => {
          const existing = get.result as DedupeRecord | undefined;
          if (isDuplicateRecord(existing || null, record.at, options)) {
            outcome = false;
            return;
          }
          // الحجز المنتهي يُستبدل داخل المعاملة نفسها.
          try {
            store.delete(record.key);
          } catch {
            /* يُضاف من جديد */
          }
          try {
            const added = store.add({ key: record.key, at: record.at, state: 'claim', token: record.token });
            added.onsuccess = () => { outcome = true; };
            added.onerror = event => {
              try {
                event.preventDefault();
                event.stopPropagation();
              } catch {
                /* لا شيء */
              }
              outcome = false;
            };
          } catch {
            outcome = false;
          }
        };
        get.onerror = () => { outcome = false; };
      }, () => outcome);
    },
    async confirm(key, token, at) {
      await run<void>('readwrite', store => {
        const get = store.get(key);
        get.onsuccess = () => {
          const existing = get.result as DedupeRecord | undefined;
          if (!existing || existing.token !== token) return;
          try {
            store.put({ key, at, state: 'shown', token });
          } catch {
            /* لا شيء */
          }
        };
      }, () => undefined);
    },
    async release(key, token) {
      await run<void>('readwrite', store => {
        const get = store.get(key);
        get.onsuccess = () => {
          const existing = get.result as DedupeRecord | undefined;
          if (!existing || existing.token !== token) return;
          try {
            store.delete(key);
          } catch {
            /* لا شيء */
          }
        };
      }, () => undefined);
    },
    async prune(options) {
      // معاملة readwrite واحدة: قراءة اللقطة، ثم إعادة قراءة كل صف قبل حذفه
      // والتحقق من أنه ما زال نفسه (at/state/token). لا يتسلل حجز جديد بين
      // القراءة والحذف، ولا يُحذف حجز أحدث على المفتاح نفسه.
      await run<void>('readwrite', store => {
        const snapshot: DedupeRecord[] = [];
        const cursorRequest = store.openCursor();
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (cursor) {
            snapshot.push(cursor.value as DedupeRecord);
            cursor.continue();
            return;
          }

          const keep = new Set(
            pruneDedupeRecords(snapshot, options.now, options.ttlMs, options.limit, options.claimTtlMs)
              .map(record => record.key),
          );
          for (const record of snapshot) {
            if (keep.has(record.key)) continue;
            const fresh = store.get(record.key);
            fresh.onsuccess = () => {
              const current = fresh.result as DedupeRecord | undefined;
              if (shouldPruneRecord(record, current, keep)) {
                try {
                  store.delete(record.key);
                } catch {
                  /* لا شيء */
                }
              }
            };
          }
        };
      }, () => undefined);
    },
  };
}

