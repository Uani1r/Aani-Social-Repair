// اختبار Deno لإثبات تسليم الرسائل من المصدر إلى الجهاز:
//
//   1) عامل الإرسال (push-outbox): يُصدر رمز تأكيد لكل (رسالة، جهاز) ويحفظ
//      تجزئته فقط ويحمل الرمز في حمولة الإشعار؛ وبلا إصدار لا رمز في الحمولة.
//   2) عامل الخدمة (firebase-messaging-sw.js) يُنفَّذ في نطاق وهمي بلا متصفح
//      وبلا شبكة:
//        * Push والتطبيق مغلق ⇒ تأكيد واحد إلى الخادم بتجزئة الرمز.
//        * Push مكرر للحدث نفسه ⇒ تأكيد واحد فقط.
//        * فشل الطلب ⇒ يبقى التأكيد في الطابور ويُعاد عند الاستيقاظ التالي.
//        * فشل عرض الإشعار ⇒ لا تأكيد (لا يُسجَّل تسليم غير مُثبت).
//        * بلا رمز أو لحدث ليس رسالة ⇒ لا تأكيد.
//
// يُشغَّل بـ: deno test --allow-read tests/push-delivery-proof.test.ts

import {
  buildFcmMessage,
  createDeliveryToken,
  runPushOutboxBatch,
  type DeliveryRow,
  type DeliveryTokenRequest,
  type DeviceTokenRow,
  type OutboxTask,
  type PushOutboxDeps,
} from "../_shared/pushOutbox.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEqual(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const RECIPIENT = "b0000000-0000-0000-0000-00000000000b";
const SENDER = "a0000000-0000-0000-0000-00000000000a";

function bytesToHex(bytes: Uint8Array): string {
  let result = "";
  for (const byte of bytes) result += byte.toString(16).padStart(2, "0");
  return result;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

// ============================================================================
// 1) عامل الإرسال: رمز إثبات التسليم
// ============================================================================

type WorkerCapture = {
  messages: Record<string, unknown>[];
  tokenRequests: DeliveryTokenRequest[];
  issued: boolean;
  withDep: boolean;
};

async function runWorkerForMessage(options: { issued?: boolean; withDep?: boolean } = {}): Promise<WorkerCapture> {
  const capture: WorkerCapture = {
    messages: [],
    tokenRequests: [],
    issued: options.issued !== false,
    withDep: options.withDep !== false,
  };
  const task: OutboxTask = {
    id: "t0000000-0000-0000-0000-000000000001",
    recipient_user_id: RECIPIENT,
    event_type: "message",
    payload: { type: "message", message_id: "m0000000-0000-0000-0000-000000000001", sender_id: SENDER },
  };
  const delivery: DeliveryRow = {
    id: "d0000000-0000-0000-0000-000000000001",
    outbox_id: task.id,
    device_token_id: "dev00000-0000-0000-0000-000000000001",
    status: "pending",
  };
  const device: DeviceTokenRow = {
    id: "dev00000-0000-0000-0000-000000000001",
    token: "fcm-token-1",
    platform: "web",
    provider: "fcm",
    metadata: { surface: "web" },
  };

  const deps: PushOutboxDeps = {
    claim: async () => [task],
    ensureDeliveries: async () => [delivery],
    listPendingDeliveries: async () => [delivery],
    loadDevices: async () => [device],
    authorizeDispatch: async () => ({ allowed: true, reason: "" }),
    send: async (_device, message) => {
      capture.messages.push(message);
      return { ok: true, status: 200, providerMessageId: "projects/x/messages/1" };
    },
    completeDelivery: async () => undefined,
    completeOutbox: async () => undefined,
    log: () => undefined,
  };
  if (capture.withDep) {
    deps.issueDeliveryToken = async request => {
      capture.tokenRequests.push(request);
      return capture.issued;
    };
  }

  await runPushOutboxBatch(deps, "test-worker", 1);
  return capture;
}

Deno.test("رسالة: يُصدر العامل رمز تأكيد لكل جهاز ويحمل الرمز في الحمولة", async () => {
  const capture = await runWorkerForMessage();

  assertEqual(capture.messages.length, 1, "the message is sent to the device");
  const data = (capture.messages[0].data || {}) as Record<string, string>;
  const token = data.delivery_token || "";
  assert(/^[0-9a-f]{64}$/.test(token), "the payload carries a 64-hex delivery token");

  assertEqual(capture.tokenRequests.length, 1, "one token is issued per (message, device)");
  const request = capture.tokenRequests[0];
  assertEqual(request.messageId, "m0000000-0000-0000-0000-000000000001", "the token is bound to the message");
  assertEqual(request.recipientUserId, RECIPIENT, "the token is bound to the recipient");
  assertEqual(request.deviceTokenId, "dev00000-0000-0000-0000-000000000001", "the token is bound to the device");
  // الخادم يحفظ التجزئة فقط؛ الجهاز يحمل الرمز الخام.
  assertEqual(request.tokenHash, await sha256Hex(token), "the stored hash matches the delivered token");
});

Deno.test("رسالة: بلا إصدار ناجح لا رمز في الحمولة (فلا تسليم غير مُثبت)", async () => {
  const refused = await runWorkerForMessage({ issued: false });
  const refusedData = (refused.messages[0].data || {}) as Record<string, string>;
  assertEqual(refusedData.delivery_token, undefined, "no token when the server refused to issue one");

  const noDep = await runWorkerForMessage({ withDep: false });
  const noDepData = (noDep.messages[0].data || {}) as Record<string, string>;
  assertEqual(noDepData.delivery_token, undefined, "no token when the worker cannot issue one");
  assertEqual(noDepData.message_id, "m0000000-0000-0000-0000-000000000001", "the message id is still sent");
});

Deno.test("حدث ليس رسالة: لا رمز تسليم ولا طلب إصدار", async () => {
  const requests: DeliveryTokenRequest[] = [];
  const sent: Record<string, unknown>[] = [];
  const task: OutboxTask = {
    id: "t0000000-0000-0000-0000-000000000002",
    recipient_user_id: RECIPIENT,
    event_type: "call",
    payload: { type: "call", call_id: "call-1", sender_id: SENDER, mode: "audio" },
  };
  const delivery: DeliveryRow = {
    id: "d0000000-0000-0000-0000-000000000002",
    outbox_id: task.id,
    device_token_id: "dev00000-0000-0000-0000-000000000001",
    status: "pending",
  };
  const device: DeviceTokenRow = {
    id: "dev00000-0000-0000-0000-000000000001",
    token: "fcm-token-1",
    platform: "web",
    provider: "fcm",
    metadata: { surface: "web" },
  };
  await runPushOutboxBatch({
    claim: async () => [task],
    ensureDeliveries: async () => [delivery],
    listPendingDeliveries: async () => [delivery],
    loadDevices: async () => [device],
    authorizeDispatch: async () => ({ allowed: true, reason: "" }),
    send: async (_device, message) => {
      sent.push(message);
      return { ok: true, status: 200 };
    },
    completeDelivery: async () => undefined,
    completeOutbox: async () => undefined,
    log: () => undefined,
    issueDeliveryToken: async request => {
      requests.push(request);
      return true;
    },
  }, "test-worker", 1);

  assertEqual(requests.length, 0, "calls do not need a delivery token");
  const data = (sent[0].data || {}) as Record<string, string>;
  assertEqual(data.delivery_token, undefined, "no delivery token on a call payload");
  assertEqual(data.call_id, "call-1", "the call id still travels to the device");
});

Deno.test("createDeliveryToken: رمز عشوائي وتجزئة SHA-256 مطابقة", async () => {
  const first = await createDeliveryToken();
  const second = await createDeliveryToken();
  assert(/^[0-9a-f]{64}$/.test(first.token), "the token is 256-bit hex");
  assert(first.token !== second.token, "two tokens differ");
  assertEqual(first.tokenHash, await sha256Hex(first.token), "the hash matches the token");
  assertEqual(first.tokenHash.length, 64, "the hash is SHA-256 hex");
});

// ============================================================================
// 2) عامل الخدمة: التأكيد من الجهاز والتطبيق مغلق
// ============================================================================

type FakeRecord = { key?: string; tokenHash?: string; [name: string]: unknown };

function recordKey(record: FakeRecord): string {
  return String(record.key ?? record.tokenHash ?? "");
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

/** IndexedDB مزيفة بمعاملات مؤجلة يكملها الاختبار (كما في push-sw-dedupe). */
function createFakeIdb() {
  const base = new Map<string, FakeRecord>();
  const pending: FakeTransaction[] = [];
  const request = (): FakeRequest => ({ onsuccess: null, onerror: null });

  const open = () => {
    const openRequest = request() as FakeRequest & {
      onupgradeneeded?: (() => void) | null;
      onblocked?: (() => void) | null;
    };
    const db = {
      objectStoreNames: { contains: () => true },
      createObjectStore: () => undefined,
      close: () => undefined,
      transaction: () => {
        const buffer = new Map<string, FakeRecord | undefined>();
        const read = (key: string): FakeRecord | undefined => (
          buffer.has(key) ? buffer.get(key) : base.get(key)
        );
        const transaction = {
          oncomplete: null as (() => void) | null,
          onerror: null as (() => void) | null,
          onabort: null as (() => void) | null,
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
              const key = recordKey(record);
              if (read(key)) {
                later(() => req.onerror?.({ preventDefault() {}, stopPropagation() {} }));
              } else {
                buffer.set(key, record);
                later(() => req.onsuccess?.());
              }
              return req;
            },
            put(record: FakeRecord) {
              const req = request();
              buffer.set(recordKey(record), record);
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
    completeAll(): void {
      pending.splice(0).forEach(transaction => transaction.complete());
    },
    failAll(): void {
      pending.splice(0).forEach(transaction => transaction.abort());
    },
  };
}

type FakeIdb = ReturnType<typeof createFakeIdb>;

type FetchCall = { url: string; init: { headers: Record<string, string>; body: string } };

type WorkerOptions = {
  show?: () => Promise<void>;
  now?: () => number;
  successfulFetch?: () => boolean;
};

type ServiceWorkerContext = {
  handler: (payload: unknown) => Promise<unknown>;
  fetchCalls: FetchCall[];
  idb: FakeIdb;
};

const SW_PARAMS = "apiKey=test-key&projectId=aani-test&messagingSenderId=1&appId=1:1:web:1"
  + "&supabaseUrl=https://project.test&supabaseAnonKey=anon-key";

async function loadWorker(
  shared: FakeIdb = createFakeIdb(),
  options: WorkerOptions = {},
): Promise<ServiceWorkerContext> {
  const source = await Deno.readTextFile(
    new URL("../../../public/firebase-messaging-sw.js", import.meta.url),
  );
  const fetchCalls: FetchCall[] = [];
  let handler: (payload: unknown) => Promise<unknown> = async () => {
    throw new Error("onBackgroundMessage is not registered");
  };
  let registered = false;
  const show = options.show ?? (() => Promise.resolve());
  const clock = options.now ?? (() => Date.now());
  const successfulFetch = options.successfulFetch ?? (() => true);

  const selfStub = {
    location: { origin: "https://aani.test", href: `https://aani.test/firebase-messaging-sw.js?${SW_PARAMS}` },
    registration: { showNotification: () => show() },
    addEventListener: () => undefined,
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

  const fetchStub = (url: string, init: { headers: Record<string, string>; body: string }) => {
    fetchCalls.push({ url, init });
    const ok = successfulFetch();
    return Promise.resolve({ ok, status: ok ? 200 : 503 });
  };

  const factory = new Function(
    "self",
    "importScripts",
    "firebase",
    "indexedDB",
    "console",
    "Date",
    "fetch",
    source,
  );
  factory(
    selfStub,
    () => undefined,
    firebaseStub,
    shared.indexedDB,
    console,
    { now: () => clock() },
    fetchStub,
  );

  assert(registered, "the worker registers an onBackgroundMessage handler");
  return { handler, fetchCalls, idb: shared };
}

function messagePayload(token: string, overrides: Record<string, unknown> = {}) {
  return {
    data: {
      type: "message",
      event_id: "message-m1",
      message_id: "m1",
      title: "سارة",
      body: "أرسل إليك رسالة",
      url: "/messages/sender-1",
      delivery_token: token,
      ...overrides,
    },
  };
}

/** يسلّم الحدث للعامل ويكمل معاملاته حتى ينتهي الوعد. */
async function deliver(
  worker: ServiceWorkerContext,
  payload: unknown,
  mode: "complete" | "fail" = "complete",
): Promise<void> {
  const handled = worker.handler(payload);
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

Deno.test("Push والتطبيق مغلق ⇒ تأكيد تسليم واحد بتجزئة الرمز إلى الخادم", async () => {
  const worker = await loadWorker();
  const token = "a".repeat(64);

  await deliver(worker, messagePayload(token));

  assertEqual(worker.fetchCalls.length, 1, "exactly one confirmation request is sent");
  const call = worker.fetchCalls[0];
  assertEqual(call.url, "https://project.test/rest/v1/rpc/aani_confirm_message_delivery", "the confirmation endpoint");
  assertEqual(call.init.headers.apikey, "anon-key", "the public key identifies the project, no session");
  assertEqual(call.init.headers.authorization, "Bearer anon-key", "no user session is needed");
  const body = JSON.parse(call.init.body) as { p_token_hash?: string };
  assertEqual(body.p_token_hash, await sha256Hex(token), "only the token hash is sent, never the raw token");
  // بعد النجاح لا يبقى شيء في الطابور.
  assertEqual(
    [...worker.idb.base.values()].filter(record => record.tokenHash === body.p_token_hash).length,
    0,
    "a delivered confirmation leaves the queue",
  );
});

Deno.test("Push مكرر للحدث نفسه ⇒ لا تأكيد ثانٍ ولا صف ثانٍ", async () => {
  const worker = await loadWorker();
  const token = "b".repeat(64);
  const payload = messagePayload(token);

  await deliver(worker, payload);
  await deliver(worker, payload);
  await deliver(worker, payload);

  assertEqual(worker.fetchCalls.length, 1, "the same event confirms delivery once");
});

Deno.test("فشل التأكيد ⇒ يبقى في الطابور ويُعاد عند الاستيقاظ التالي للعامل", async () => {
  const shared = createFakeIdb();
  let failing = true;
  const first = await loadWorker(shared, {
    now: () => 1_000,
    successfulFetch: () => !failing,
  });
  const token = "c".repeat(64);

  await deliver(first, messagePayload(token, { event_id: "message-m-retry" }));
  assertEqual(first.fetchCalls.length, 1, "one attempt while the server is failing");
  const pendingAfterFailure = [...shared.base.values()].filter(record => typeof record.tokenHash === "string");
  assertEqual(pendingAfterFailure.length, 1, "the failed confirmation stays queued");
  assertEqual(pendingAfterFailure[0].attempts, 1, "the attempt is counted");

  // استيقاظ لاحق بعد انقضاء التباعد: يُرسل التأكيد المعلّق.
  failing = false;
  const second = await loadWorker(shared, { now: () => 60_000 });
  await deliver(second, messagePayload("d".repeat(64), { event_id: "message-m-next" }));

  const confirmedHashes = second.fetchCalls.map(call => {
    const body = JSON.parse(call.init.body) as { p_token_hash?: string };
    return body.p_token_hash;
  });
  assert(
    confirmedHashes.includes(await sha256Hex(token)),
    "the previously failed confirmation is retried on the next wake",
  );
  assert(
    confirmedHashes.includes(await sha256Hex("d".repeat(64))),
    "the new confirmation is sent as well",
  );
  assertEqual(
    [...shared.base.values()].filter(record => typeof record.tokenHash === "string").length,
    0,
    "the queue is empty after the retries succeed",
  );
});

Deno.test("فشل عرض الإشعار ⇒ لا تأكيد تسليم", async () => {
  const worker = await loadWorker(createFakeIdb(), {
    show: () => Promise.reject(new Error("show failed")),
  });

  let failed = false;
  try {
    await deliver(worker, messagePayload("e".repeat(64)));
  } catch {
    failed = true;
  }

  assert(failed, "the showNotification failure surfaces from the handler");
  assertEqual(worker.fetchCalls.length, 0, "no proof of delivery without a shown notification");
  assertEqual(
    [...worker.idb.base.values()].filter(record => typeof record.tokenHash === "string").length,
    0,
    "nothing is queued for confirmation",
  );
});

Deno.test("بلا رمز أو لحدث ليس رسالة ⇒ لا تأكيد", async () => {
  const worker = await loadWorker();

  await deliver(worker, messagePayload("", { event_id: "message-no-token" }));
  await deliver(worker, messagePayload("f".repeat(64), { event_id: "notif-1", type: "like", message_id: "" }));
  await deliver(worker, messagePayload("g".repeat(64), { event_id: "call-1", type: "call" }));

  assertEqual(worker.fetchCalls.length, 0, "no confirmation without a message delivery token");
});

Deno.test("بلا عنوان خادم في رابط العامل ⇒ لا تأكيد ولا فشل", async () => {
  const shared = createFakeIdb();
  const source = await Deno.readTextFile(
    new URL("../../../public/firebase-messaging-sw.js", import.meta.url),
  );
  let handler: (payload: unknown) => Promise<unknown> = async () => undefined;
  let fetchCalls = 0;
  const selfStub = {
    location: {
      origin: "https://aani.test",
      href: "https://aani.test/firebase-messaging-sw.js?apiKey=test-key&projectId=aani-test&messagingSenderId=1&appId=1:1:web:1",
    },
    registration: { showNotification: () => Promise.resolve() },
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
  const factory = new Function("self", "importScripts", "firebase", "indexedDB", "console", "Date", "fetch", source);
  factory(
    selfStub,
    () => undefined,
    firebaseStub,
    shared.indexedDB,
    console,
    { now: () => Date.now() },
    () => {
      fetchCalls += 1;
      return Promise.resolve({ ok: true, status: 200 });
    },
  );

  const handled = handler(messagePayload("h".repeat(64), { event_id: "message-no-endpoint" }));
  const timer = setInterval(() => shared.completeAll(), 0);
  try {
    await handled;
  } finally {
    clearInterval(timer);
  }
  assertEqual(fetchCalls, 0, "without a configured endpoint nothing is requested");
});

// مرجع ساكن لعقد الحمولة: الرسالة تحمل message_id (لا شيء آخر يكفي للتأكيد).
Deno.test("حمولة الرسالة تحمل message_id اللازم لربط التأكيد بالرسالة", () => {
  const message = buildFcmMessage(
    {
      id: "t1",
      recipient_user_id: RECIPIENT,
      event_type: "message",
      payload: { message_id: "m1", sender_id: SENDER },
    },
    { id: "d1", token: "tok", platform: "web", provider: "fcm", metadata: { surface: "web" } },
    { id: SENDER, name: "سارة", avatarUrl: "" },
    { deliveryToken: "i".repeat(64) },
  );
  const data = (message.data || {}) as Record<string, string>;
  assertEqual(data.message_id, "m1", "message_id is present");
  assertEqual(data.delivery_token, "i".repeat(64), "the device-bound token is present");
});

// تسجيل Android أصلي: الحمولة data-only عالية الأولوية (الخدمة الأصلية تعرض).
Deno.test("Android أصلي: رسالة data-only عالية الأولوية بدل notification علوية", () => {
  const message = buildFcmMessage(
    {
      id: "t-native",
      recipient_user_id: RECIPIENT,
      event_type: "message",
      payload: { message_id: "m-native", sender_id: SENDER },
    },
    { id: "d-android", token: "tok-android", platform: "android", provider: "fcm", metadata: { surface: "native" } },
    { id: SENDER, name: "سارة", avatarUrl: "" },
    { deliveryToken: "k".repeat(64) },
  );
  assert(message.notification === undefined, "لا notification علوية لتسجيل Android الأصلي");
  assertEqual((message.android as Record<string, string>).priority, "high", "أولوية عالية");
  const data = (message.data || {}) as Record<string, string>;
  assertEqual(data.delivery_token, "k".repeat(64), "الرمز يصل إلى الخدمة الأصلية");
  assertEqual(data.message_id, "m-native", "message_id يصل");
});

// حدث مكالمة من outbox: كل الحقول التي تحتاجها الخدمة الأصلية وPushKit موجودة،
// وتُستعمل actor_name من حمولة الخادم حتى لو تعذّر تحميل ملف صاحب المكالمة.
Deno.test("حدث مكالمة: call_id وsender_id وmode وactor_name تصل إلى الجهاز", () => {
  const task: OutboxTask = {
    id: "t-call",
    recipient_user_id: RECIPIENT,
    event_type: "call",
    payload: {
      call_id: "call-12345678",
      sender_id: SENDER,
      mode: "video",
      actor_name: "سارة",
    },
  };
  const androidNative = buildFcmMessage(
    task,
    { id: "d-android", token: "tok-android", platform: "android", provider: "fcm", metadata: { surface: "native" } },
    null,
  );
  assert(androidNative.notification === undefined, "مكالمة Android أصلية بلا notification علوية");
  assertEqual((androidNative.android as Record<string, string>).priority, "high", "أولوية عالية للمكالمة");
  const data = (androidNative.data || {}) as Record<string, string>;
  assertEqual(data.type, "call", "نوع الحدث call");
  assertEqual(data.call_id, "call-12345678", "call_id يصل");
  assertEqual(data.sender_id, SENDER, "sender_id يصل من الحمولة");
  assertEqual(data.mode, "video", "mode يصل");
  assertEqual(data.actor_name, "سارة", "actor_name يصل من حمولة الخادم");
  assertEqual(data.title, "سارة", "العنوان هو اسم المتصل");
  assertEqual(data.url, `/messages/${SENDER}?openCall=1&callerId=${SENDER}&callId=call-12345678`, "وجهة فتح المكالمة");

  const pushkit = buildFcmMessage(
    task,
    { id: "d-voip", token: "voip-token", platform: "ios", provider: "pushkit", metadata: { surface: "native" } },
    null,
  );
  const voipData = (pushkit.data || {}) as Record<string, string>;
  assertEqual(voipData.call_id, "call-12345678", "PushKit يستقبل call_id");
  assertEqual(voipData.sender_id, SENDER, "PushKit يستقبل sender_id");
  assertEqual(voipData.mode, "video", "PushKit يستقبل mode");
  assertEqual(voipData.actor_name, "سارة", "PushKit يستقبل actor_name");
});
