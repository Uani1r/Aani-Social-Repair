// اختبار Deno لسلوك حجز الإشعار في عامل الخدمة: الوعد لا يُحسم قبل اكتمال
// معاملة IndexedDB، وفشل المعاملة لا يسجّل حجزاً مؤكداً (fail-open).
//
// يُشغَّل بلا متصفح وبلا شبكة: يُقرأ ملف العامل ويُنفَّذ في نطاق وهمي مع
// IndexedDB مزيفة نتحكم في اكتمال معاملاتها. لا مشروع Supabase ولا Firebase.

type FakeRecord = { key: string; at: number; state: string; token?: string };

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

type FakeTransaction = {
  complete: () => void;
  abort: () => void;
};

type FakeRequest = {
  result?: unknown;
  onsuccess: (() => void) | null;
  onerror: ((event: unknown) => void) | null;
};

const later = (work: () => void): void => {
  queueMicrotask(work);
};

function createFakeIdb() {
  const base = new Map<string, FakeRecord>();
  const transactions: FakeTransaction[] = [];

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
        transactions.push(transaction);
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
    transactions,
    completeAll() {
      transactions.splice(0).forEach(transaction => transaction.complete());
    },
    failAll() {
      transactions.splice(0).forEach(transaction => transaction.abort());
    },
  };
}

async function loadWorker() {
  const source = await Deno.readTextFile(
    new URL("../../../public/firebase-messaging-sw.js", import.meta.url),
  );
  const fake = createFakeIdb();
  const shown: string[] = [];
  let handler: ((payload: unknown) => Promise<unknown>) | null = null;

  const selfStub = {
    location: { href: "https://aani.test/firebase-messaging-sw.js" },
    registration: {
      showNotification: (title: string) => {
        shown.push(title);
        return Promise.resolve();
      },
    },
    addEventListener: () => undefined,
    clients: { matchAll: async () => [], openWindow: async () => undefined },
  };

  const firebaseStub = {
    initializeApp: () => undefined,
    messaging: () => ({
      onBackgroundMessage: (next: (payload: unknown) => Promise<unknown>) => {
        handler = next;
      },
    }),
  };

  const factory = new Function(
    "self",
    "importScripts",
    "firebase",
    "indexedDB",
    "console",
    source,
  );
  factory(selfStub, () => undefined, firebaseStub, fake.indexedDB, console);

  assert(handler !== null, "the worker registers an onBackgroundMessage handler");
  return { ...fake, shown, handler: handler as (payload: unknown) => Promise<unknown> };
}

const payload = {
  data: {
    event_id: "event-1",
    title: "سارة",
    body: "أرسل إليك رسالة",
    url: "/messages/sender-1",
  },
};

const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

Deno.test("الوعد لا يُحسم قبل اكتمال معاملة الحجز", async () => {
  const worker = await loadWorker();
  let settled = false;
  const handled = worker.handler(payload).then(value => {
    settled = true;
    return value;
  });

  await wait(5);
  assert(settled === false, "the handler must not resolve before the claim transaction completes");
  assert(worker.shown.length === 0, "no notification may be shown before the claim commits");

  // نكمل معاملات الحجز ثم التأكيد.
  const timer = setInterval(() => worker.completeAll(), 0);
  try {
    await handled;
  } finally {
    clearInterval(timer);
  }

  assert(settled === true, "the handler resolves once the transactions complete");
  assert(worker.shown.length === 1, "one notification after the claim and confirmation commit");
  assert(worker.base.get("aani-event-1")?.state === "shown", "the claim is confirmed only after the display");

  // الحدث نفسه مرة أخرى: لا عرض ثانٍ.
  const second = worker.handler(payload);
  const timer2 = setInterval(() => worker.completeAll(), 0);
  try {
    await second;
  } finally {
    clearInterval(timer2);
  }
  assert(worker.shown.length === 1, "a committed claim blocks a second display");
});

Deno.test("فشل المعاملة لا يسجّل حجزاً مؤكداً ويسمح بإعادة العرض", async () => {
  const worker = await loadWorker();
  const handled = worker.handler(payload);
  const timer = setInterval(() => worker.failAll(), 0);
  try {
    await handled;
  } finally {
    clearInterval(timer);
  }

  assert(worker.shown.length === 1, "a failed claim still shows once (fail-open)");
  assert(
    worker.base.get("aani-event-1") === undefined,
    "a failed transaction records nothing, so no confirmed claim exists",
  );

  const second = worker.handler(payload);
  const timer2 = setInterval(() => worker.failAll(), 0);
  try {
    await second;
  } finally {
    clearInterval(timer2);
  }
  assert(worker.shown.length === 2, "nothing was committed, so the event is delivered again");
});
