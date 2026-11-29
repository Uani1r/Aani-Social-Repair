// اختبار Deno لسلوك حجز الإشعار في عامل الخدمة:
//   * الوعد لا يُحسم قبل اكتمال معاملة IndexedDB، ولا يُعرض شيء قبلها.
//   * رفض الحجز (الحدث معروض أو محجوز) يعيد null ولا يُستبدل بمعرّف محاولة.
//   * الحجز المخزَّن — لا خريطة الذاكرة — هو ما يمنع عرضاً ثانياً، ولهذا
//     يُنشأ في الاختبار **سياق عامل خدمة ثانٍ** بقاعدة البيانات نفسها وذاكرة
//     recentlyShown جديدة تماماً.
//   * فشل المعاملة لا يسجّل بصمة، وفشل showNotification يحرّر الحجز فوراً.
//   * محاولة قديمة لا تؤكد حجزاً أحدث حلّ محلّها.
//
// يُشغَّل بلا متصفح وبلا شبكة: يُقرأ ملف العامل ويُنفَّذ في نطاق وهمي مع
// IndexedDB مزيفة نتحكم في اكتمال معاملاتها، وساعة وهمية (`Date`) لاختبار
// انتهاء صلاحية الحجز. لا مشروع Supabase ولا Firebase.

type FakeRecord = { key: string; at: number; state: string; token?: string };

/** تحقق عادي: `void` لا `asserts`، فلا يضغط TypeScript نوع القيمة بعد الفحص. */
function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

type FakeRequest = {
  result?: unknown;
  onsuccess: (() => void) | null;
  onerror: ((event: unknown) => void) | null;
};

type FakeTransaction = {
  complete: () => void;
  abort: () => void;
};

const later = (work: () => void): void => {
  queueMicrotask(work);
};

/** IndexedDB مزيفة: معاملات مؤجلة نكملها أو نفشلها من الاختبار. */
function createFakeIdb() {
  const base = new Map<string, FakeRecord>();
  const pending: FakeTransaction[] = [];

  const request = (): FakeRequest => ({ onsuccess: null, onerror: null });

  const open = (_name: string, _version?: number) => {
    const openRequest = request() as FakeRequest & {
      onupgradeneeded?: (() => void) | null;
      onblocked?: (() => void) | null;
    };
    const db = {
      objectStoreNames: { contains: () => true },
      createObjectStore: () => undefined,
      close: () => undefined,
      transaction: (_store: string, _mode: string) => {
        const buffer = new Map<string, FakeRecord | undefined>();
        const read = (key: string): FakeRecord | undefined => (
          buffer.has(key) ? buffer.get(key) : base.get(key)
        );
        const transaction: FakeTransaction & {
          oncomplete: (() => void) | null;
          onerror: (() => void) | null;
          onabort: (() => void) | null;
          objectStore: () => Record<string, unknown>;
        } = {
          oncomplete: null,
          onerror: null,
          onabort: null,
          complete() {
            for (const [key, value] of buffer) {
              if (value === undefined) base.delete(key);
              else base.set(key, value);
            }
            transaction.oncomplete?.();
          },
          abort() {
            transaction.onabort?.();
          },
          objectStore: () => ({
            get(key: string) {
              const req = request();
              req.result = read(key);
              later(() => req.onsuccess?.());
              return req;
            },
            add(record: FakeRecord) {
              const req = request();
              if (read(record.key)) {
                later(() => req.onerror?.({ preventDefault() {}, stopPropagation() {} }));
              } else {
                buffer.set(record.key, record);
                later(() => req.onsuccess?.());
              }
              return req;
            },
            put(record: FakeRecord) {
              const req = request();
              buffer.set(record.key, record);
              later(() => req.onsuccess?.());
              return req;
            },
            delete(key: string) {
              const req = request();
              buffer.set(key, undefined);
              later(() => req.onsuccess?.());
              return req;
            },
            getAll() {
              const req = request();
              const merged = new Map(base);
              for (const [key, value] of buffer) {
                if (value === undefined) merged.delete(key);
                else merged.set(key, value);
              }
              req.result = [...merged.values()];
              later(() => req.onsuccess?.());
              return req;
            },
          }),
        };
        pending.push(transaction);
        return transaction;
      },
    };
    later(() => {
      openRequest.result = db;
      openRequest.onsuccess?.();
    });
    return openRequest;
  };

  return {
    indexedDB: { open },
    base,
    pending,
    /** يكمل أول معاملة معلّقة؛ يعيد false إن لم تبق معاملة. */
    completeNext(): boolean {
      const transaction = pending.shift();
      if (!transaction) return false;
      transaction.complete();
      return true;
    },
    completeAll(): void {
      pending.splice(0).forEach(transaction => transaction.complete());
    },
    failAll(): void {
      pending.splice(0).forEach(transaction => transaction.abort());
    },
  };
}

type FakeIdb = ReturnType<typeof createFakeIdb>;

type WorkerOptions = {
  /** عرض الإشعار: افتراضياً ينجح فوراً. */
  show?: () => Promise<void>;
  /** ساعة العامل (`Date.now` بديلاً) لاختبار مهل الحجز. */
  now?: () => number;
};

type ServiceWorkerContext = {
  handler: (payload: unknown) => Promise<unknown>;
  shown: string[];
  listeners: string[];
  idb: FakeIdb;
};

/**
 * ينفّذ ملف العامل في نطاق وهمي. كل نداء = **سياق عامل خدمة جديد**: خريطة
 * recentlyShown جديدة و`self` جديد، وقاعدة IndexedDB التي تمرَّر (مشتركة إن
 * أردنا اختبار البصمة الدائمة عبر سياقين).
 */
async function loadWorker(
  shared: FakeIdb = createFakeIdb(),
  options: WorkerOptions = {},
): Promise<ServiceWorkerContext> {
  const source = await Deno.readTextFile(
    new URL("../../../public/firebase-messaging-sw.js", import.meta.url),
  );
  const shown: string[] = [];
  const listeners: string[] = [];
  // البديل يرمي: يُستبدل بالمعالج الحقيقي عند تسجيل العامل، ويظهر فشله صريحاً
  // إن لم يُسجَّل شيء بدل نداء قيمة غير قابلة للنداء.
  let handler: (payload: unknown) => Promise<unknown> = async () => {
    throw new Error("onBackgroundMessage is not registered");
  };
  let registered = false;
  const show = options.show ?? (() => Promise.resolve());
  const clock = options.now ?? (() => Date.now());

  const selfStub = {
    // إعداد Firebase في معاملات الرابط: بدونه لا يسجّل العامل معالج الخلفية.
    // `origin` يلزم لحلّ وجهات الإشعار داخل أصل التطبيق.
    location: {
      origin: "https://aani.test",
      href: "https://aani.test/firebase-messaging-sw.js?apiKey=test-key&projectId=aani-test&messagingSenderId=1&appId=1:1:web:1",
    },
    registration: {
      showNotification: (title: string) => {
        shown.push(title);
        return show();
      },
    },
    addEventListener: (type: string) => {
      listeners.push(type);
    },
    clients: { matchAll: async () => [], openWindow: async () => undefined },
  };

  const firebaseStub = {
    initializeApp: () => undefined,
    messaging: () => ({
      onBackgroundMessage: (next: (payload: unknown) => Promise<unknown>) => {
        handler = next;
        registered = true;
      },
    }),
  };

  // `Date` وسيط يظلّل الساعة العامة داخل العامل وحده، فلا يتأثر Deno.
  const factory = new Function(
    "self",
    "importScripts",
    "firebase",
    "indexedDB",
    "console",
    "Date",
    source,
  );
  factory(selfStub, () => undefined, firebaseStub, shared.indexedDB, console, { now: () => clock() });

  assert(registered, "the worker registers an onBackgroundMessage handler");
  return {
    handler,
    shown,
    listeners,
    idb: shared,
  };
}

const payload = {
  data: {
    event_id: "event-1",
    title: "سارة",
    body: "أرسل إليك رسالة",
    url: "/messages/sender-1",
  },
};

const KEY = "aani-event-1";

const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/** يكمل المعاملات المعلّقة ثم يترك الطلبات تُنفَّذ، حتى لا يبقى شيء معلّقاً. */
async function flush(idb: FakeIdb): Promise<void> {
  for (let round = 0; round < 8; round += 1) {
    idb.completeAll();
    await wait(5);
    if (idb.pending.length === 0) return;
  }
}

/** يسلّم الحدث للعامل ويكمل معاملاته حتى ينتهي الوعد. */
async function deliver(
  worker: ServiceWorkerContext,
  event: unknown = payload,
  mode: "complete" | "fail" = "complete",
): Promise<void> {
  const handled = worker.handler(event);
  const timer = setInterval(() => {
    if (mode === "complete") worker.idb.completeAll();
    else worker.idb.failAll();
  }, 0);
  try {
    await handled;
  } finally {
    clearInterval(timer);
  }
}

Deno.test("الوعد لا يُحسم قبل اكتمال معاملة الحجز ولا عرض قبلها", async () => {
  const worker = await loadWorker();
  let settled = false;
  const handled = worker.handler(payload).then(value => {
    settled = true;
    return value;
  });

  await wait(5);
  assert(!settled, "the handler must not resolve before the claim transaction completes");
  assert(worker.shown.length === 0, "no notification may be shown before the claim commits");

  const timer = setInterval(() => worker.idb.completeAll(), 0);
  try {
    await handled;
  } finally {
    clearInterval(timer);
  }

  assert(settled, "the handler resolves once the transactions complete");
  assert(worker.shown.length === 1, "one notification after the claim and confirmation commit");
  assert(worker.idb.base.get(KEY)?.state === "shown", "the claim is confirmed only after the display");

  // الحدث نفسه مرة أخرى في السياق نفسه: لا عرض ثانٍ.
  await deliver(worker);
  assert(worker.shown.length === 1, "a committed claim blocks a second display in the same worker");
});

Deno.test("الحجز المعروض يمنع سياق عامل جديد بلا ذاكرة مشتركة", async () => {
  const shared = createFakeIdb();
  const first = await loadWorker(shared);
  await deliver(first);
  assert(first.shown.length === 1, "the first context shows the event once");
  assert(shared.base.get(KEY)?.state === "shown", "the confirmed claim is stored in the shared database");

  // سياق عامل خدمة ثانٍ: recentlyShown فارغة تماماً، وقاعدة البيانات نفسها.
  const second = await loadWorker(shared);
  await deliver(second);
  assert(
    second.shown.length === 0,
    "the persistent claim — not the memory map — blocks the second context",
  );
  assert(shared.base.get(KEY)?.state === "shown", "a duplicate does not touch the confirmed claim");
});

Deno.test("فشل معاملة الحجز لا يسجّل بصمة ويسمح لسياق جديد بإعادة العرض", async () => {
  const shared = createFakeIdb();
  const first = await loadWorker(shared);
  await deliver(first, payload, "fail");
  assert(first.shown.length === 1, "a failed claim still shows once (fail-open)");
  assert(shared.base.get(KEY) === undefined, "a failed transaction records nothing");

  const second = await loadWorker(shared);
  await deliver(second);
  assert(second.shown.length === 1, "a new context delivers the event again");
});

Deno.test("فشل العرض يحرّر الحجز فوراً بدل احتجازه دقيقة كاملة", async () => {
  const shared = createFakeIdb();
  let failing = true;
  const worker = await loadWorker(shared, {
    show: () => (failing ? Promise.reject(new Error("show failed")) : Promise.resolve()),
  });

  await deliver(worker).catch(() => undefined);
  await flush(shared);
  assert(worker.shown.length === 1, "the display was attempted once");
  assert(shared.base.get(KEY) === undefined, "the claim is released after a failed display");

  // نفس السياق: الذاكرة (60 ثانية) يجب ألا تحجب إعادة المحاولة.
  failing = false;
  await deliver(worker);
  assert(worker.shown.length === 2, "the retry is immediate, not after the 60s memory window");
  assert(shared.base.get(KEY)?.state === "shown", "the successful retry confirms the claim");
});

Deno.test("محاولة قديمة لا تؤكد حجزاً أحدث حلّ محلّها", async () => {
  const shared = createFakeIdb();
  let clock = 1_000_000;
  let releaseFirstShow: () => void = () => undefined;
  const firstShow = new Promise<void>(resolve => {
    releaseFirstShow = resolve;
  });

  // 1) المحاولة الأولى تحجز بنجاح، وعرضها ما زال معلّقاً (بلا تأكيد بعد).
  const first = await loadWorker(shared, { now: () => clock, show: () => firstShow });
  const firstHandled = first.handler(payload);
  await wait(5);
  assert(shared.completeNext(), "the first claim transaction exists");
  await wait(5);
  assert(first.shown.length === 1, "the first attempt displays once");
  assert(shared.base.get(KEY)?.state === "claim", "the first claim is stored, not confirmed");

  // 2) بعد انتهاء مهلة الحجز (30 ثانية) يحجز سياق جديد المفتاح نفسه ويؤكد.
  clock += 31_000;
  const second = await loadWorker(shared, { now: () => clock });
  const secondHandled = second.handler(payload);
  await wait(5);
  await flush(shared);
  assert(shared.base.get(KEY)?.state === "shown", "the newer attempt confirms the claim");
  const confirmedAt = shared.base.get(KEY)?.at;

  // 3) تأكيد المحاولة القديمة يصل متأخراً: لا يكتب فوق الحجز الأحدث.
  releaseFirstShow();
  clock += 5_000;
  await flush(shared);
  const afterStale = shared.base.get(KEY);
  assert(afterStale?.state === "shown", "the stale attempt does not remove the newer claim");
  assert(afterStale?.at === confirmedAt, "the stale attempt does not overwrite the newer record");

  await Promise.all([firstHandled.catch(() => undefined), secondHandled.catch(() => undefined)]);
});

Deno.test("معالج الضغط يُسجَّل قبل استيراد مكتبات Firebase", async () => {
  const worker = await loadWorker();
  assert(worker.listeners[0] === "notificationclick", "notificationclick is registered first");
  assert(worker.listeners.includes("message"), "the diagnostics message listener is still registered");
});
