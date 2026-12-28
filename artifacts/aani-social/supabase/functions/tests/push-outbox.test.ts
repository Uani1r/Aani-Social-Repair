// اختبارات Deno لعامل إرسال notification_outbox إلى أجهزة FCM.
//
// تُشغَّل بـ: deno test --allow-read tests/push-outbox.test.ts
// بلا شبكة ولا مشروع Supabase ولا Firebase: كل قراءة وكتابة وإرسال تمر عبر
// قوالب وهمية، ونتحقق من: الإرسال إلى كل جهاز نشط، حجز مهمة واحدة لعامل
// واحد، إعادة المحاولة للفشل المؤقت وحده، إلغاء الرمز غير الصالح، عدم إعادة
// الإرسال إلى جهاز نجح، حمولة بلا نص رسالة، وسجل بلا رموز.

import {
  FCM_MESSAGE_MAX_BYTES,
  MAX_NO_DEVICE_ATTEMPTS,
  NO_ACTIVE_DEVICES,
  backoffSeconds,
  buildFcmMessage,
  classifyFcmResult,
  createPushOutboxHandler,
  fcmMessageByteLength,
  isWebPushRegistration,
  notificationDestination,
  runPushOutboxBatch,
  taskAgeMs,
  trustedAvatarUrl,
  type DeliveryCompletion,
  type DeliveryRow,
  type DeviceTokenRow,
  type LogEntry,
  type OutboxCompletion,
  type OutboxTask,
  type PushOutboxDeps,
  type SendOutcome,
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

type FakeTask = {
  id: string;
  recipient_user_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  attempts: number;
  status: "pending" | "claimed" | "sent" | "failed";
  availableAt: number;
};

type FakeDelivery = DeliveryRow & {
  attempts: number;
  lastError: string | null;
  providerMessageId: string | null;
  sentAt: number | null;
};

type FakeDevice = DeviceTokenRow & { revoked: boolean };

type FakeState = {
  now: number;
  tasks: FakeTask[];
  deliveries: FakeDelivery[];
  devices: FakeDevice[];
  sendCalls: Array<{ deviceId: string; message: Record<string, unknown> }>;
  deliveryCompletions: DeliveryCompletion[];
  outboxCompletions: OutboxCompletion[];
  logs: LogEntry[];
};

type FakeHarness = {
  state: FakeState;
  deps: PushOutboxDeps;
  enqueue: (id: string, eventType: string, payload?: Record<string, unknown>) => void;
  advanceSeconds: (seconds: number) => void;
};

function createFake(options: {
  devices: Array<{
    id: string;
    token: string;
    platform?: string;
    provider?: string;
    metadata?: Record<string, unknown>;
  }>;
  send: (device: DeviceTokenRow) => SendOutcome;
}): FakeHarness {
  const state: FakeState = {
    now: 1_700_000_000_000,
    tasks: [],
    deliveries: [],
    devices: options.devices.map(device => ({
      id: device.id,
      token: device.token,
      platform: device.platform || "web",
      provider: device.provider || "fcm",
      // مثل العميل الفعلي: تسجيل FCM من Firebase JS SDK (Web Push) ما لم يُحدد surface.
      metadata: device.metadata || { app: "aani-social", surface: "web" },
      revoked: false,
    })),
    sendCalls: [],
    deliveryCompletions: [],
    outboxCompletions: [],
    logs: [],
  };

  const pendingOf = (outboxId: string): FakeDelivery[] =>
    state.deliveries.filter(item => item.outbox_id === outboxId);

  const deps: PushOutboxDeps = {
    async claim(worker, limit): Promise<OutboxTask[]> {
      const claimable = state.tasks
        .filter(task => task.status === "pending" && task.availableAt <= state.now)
        .slice(0, Math.max(0, limit));
      for (const task of claimable) {
        task.status = "claimed";
        task.attempts += 1;
      }
      return claimable.map(task => ({
        id: task.id,
        recipient_user_id: task.recipient_user_id,
        event_type: task.event_type,
        payload: task.payload,
        attempts: task.attempts,
      }));
    },
    async ensureDeliveries(outboxId): Promise<DeliveryRow[]> {
      for (const device of state.devices) {
        if (device.revoked) continue;
        const existing = state.deliveries.find(
          item => item.outbox_id === outboxId && item.device_token_id === device.id,
        );
        if (existing) continue;
        state.deliveries.push({
          id: `delivery-${outboxId}-${device.id}`,
          outbox_id: outboxId,
          device_token_id: device.id,
          status: "pending",
          attempts: 0,
          lastError: null,
          providerMessageId: null,
          sentAt: null,
        });
      }
      return pendingOf(outboxId);
    },
    async listPendingDeliveries(outboxId): Promise<DeliveryRow[]> {
      return pendingOf(outboxId)
        .filter(item => item.status === "pending")
        .map(item => ({
          id: item.id,
          outbox_id: item.outbox_id,
          device_token_id: item.device_token_id,
          status: item.status,
        }));
    },
    async loadDevices(deviceIds): Promise<DeviceTokenRow[]> {
      return state.devices
        .filter(device => !device.revoked && deviceIds.includes(device.id))
        .map(device => ({
          id: device.id,
          token: device.token,
          platform: device.platform,
          provider: device.provider,
          metadata: device.metadata,
        }));
    },
    async send(device, message): Promise<SendOutcome> {
      state.sendCalls.push({ deviceId: device.id, message });
      return options.send(device);
    },
    async completeDelivery(completion): Promise<void> {
      state.deliveryCompletions.push(completion);
      const delivery = state.deliveries.find(item => item.id === completion.id);
      if (!delivery) return;
      delivery.status = completion.status;
      delivery.attempts += 1;
      delivery.lastError = completion.status === "sent" ? null : completion.error || null;
      delivery.providerMessageId = completion.providerMessageId || delivery.providerMessageId;
      delivery.sentAt = completion.status === "sent" ? state.now : null;
      if (completion.revokeToken) {
        const device = state.devices.find(item => item.id === delivery.device_token_id);
        if (device) device.revoked = true;
      }
    },
    async completeOutbox(completion): Promise<void> {
      state.outboxCompletions.push(completion);
      const task = state.tasks.find(item => item.id === completion.id);
      if (!task) return;
      if (completion.status === "sent") {
        task.status = "sent";
        return;
      }
      if ((completion.retryDelaySeconds || 0) > 0) {
        task.status = "pending";
        task.availableAt = state.now + (completion.retryDelaySeconds || 0) * 1000;
        return;
      }
      task.status = "failed";
    },
    log(entry): void {
      state.logs.push(entry);
    },
  };

  return {
    state,
    deps,
    enqueue(id, eventType, payload) {
      state.tasks.push({
        id,
        recipient_user_id: RECIPIENT,
        event_type: eventType,
        payload: payload || {},
        attempts: 0,
        status: "pending",
        availableAt: state.now,
      });
    },
    advanceSeconds(seconds) {
      state.now += seconds * 1000;
    },
  };
}

const delivered = (device: DeviceTokenRow): SendOutcome => ({
  ok: true,
  status: 200,
  providerMessageId: `projects/aani-social/messages/${device.id}`,
});

const MESSAGE_TOKEN = "fcm-token-web-very-secret";
const MESSAGE_BODY = "نص رسالة خاص جداً";

Deno.test("an event reaches every active device of the recipient", async () => {
  const fake = createFake({
    devices: [{ id: "device-web", token: MESSAGE_TOKEN }, { id: "device-android", token: "fcm-token-android" }],
    send: delivered,
  });
  fake.enqueue("outbox-1", "message", { message_id: "message-1", sender_id: "user-a", content: MESSAGE_BODY });

  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(summary, { claimed: 1, sent: 2, skipped: 0, failed: 0, rescheduled: 0, completed: 1 }, "both devices must be sent to");
  assertEqual(
    fake.state.sendCalls.map(call => call.deviceId),
    ["device-web", "device-android"],
    "each active device must get the event once",
  );
  assertEqual(
    fake.state.deliveries.map(item => item.status),
    ["sent", "sent"],
    "both deliveries must end as sent",
  );
  assertEqual(fake.state.outboxCompletions.length, 1, "the task must be completed once");
  assertEqual(fake.state.outboxCompletions[0].status, "sent", "a task whose devices all succeeded is sent");
  assert(!fake.state.outboxCompletions[0].retryDelaySeconds, "a sent task needs no retry delay");
});

Deno.test("a second worker claims nothing once the first claimed the task", async () => {
  const fake = createFake({ devices: [{ id: "device-web", token: MESSAGE_TOKEN }], send: delivered });
  fake.enqueue("outbox-1", "notification", { notification_id: "notification-1", type: "like" });

  const first = await runPushOutboxBatch(fake.deps, "worker-1", 10);
  const second = await runPushOutboxBatch(fake.deps, "worker-2", 10);

  assertEqual(first.claimed, 1, "the first worker claims the task");
  assertEqual(second.claimed, 0, "the second worker must claim nothing");
  assertEqual(fake.state.sendCalls.length, 1, "the event is sent once, not twice");
});

Deno.test("a transient failure keeps only that device retryable", async () => {
  let androidOutcome: SendOutcome = { ok: false, status: 503, retryable: true, error: "transient" };
  const fake = createFake({
    devices: [
      { id: "device-web", token: MESSAGE_TOKEN },
      { id: "device-android", token: "fcm-token-android", platform: "android" },
    ],
    send: device => (device.platform === "android" ? androidOutcome : delivered(device)),
  });
  fake.enqueue("outbox-1", "message", { message_id: "message-1", sender_id: "user-a" });

  const first = await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(first.sent, 1, "the reachable device must be sent to");
  assertEqual(first.failed, 1, "the unreachable device must be counted as failed");
  const android = fake.state.deliveries.find(item => item.device_token_id === "device-android");
  assert(android !== undefined, "the android device has a delivery");
  assertEqual(android.status, "pending", "a transient failure stays pending");
  assertEqual(android.lastError, "transient", "the retry keeps a short reason code");
  assertEqual(
    fake.state.outboxCompletions[0].status,
    "failed",
    "a task with a failed device is not complete",
  );
  assertEqual(
    fake.state.outboxCompletions[0].retryDelaySeconds,
    backoffSeconds(1),
    "the retry is delayed by the backoff",
  );

  // المحاولة القادمة بعد التأخير.
  androidOutcome = { ok: true, status: 200, providerMessageId: "projects/aani-social/messages/2" };
  fake.advanceSeconds(backoffSeconds(1));
  const retry = await runPushOutboxBatch(fake.deps, "worker-2", 10);

  assertEqual(retry.claimed, 1, "the delayed task is claimable again");
  assertEqual(retry.sent, 1, "the retry sends to the device that failed only");
  assertEqual(
    fake.state.sendCalls.map(call => call.deviceId),
    ["device-web", "device-android", "device-android"],
    "a device that already succeeded is never sent to again",
  );
  assertEqual(fake.state.outboxCompletions[1].status, "sent", "the task completes once every device succeeded");
});

Deno.test("an invalid token is revoked, skipped and never retried", async () => {
  const fake = createFake({
    devices: [{ id: "device-web", token: MESSAGE_TOKEN }],
    send: () => ({ ok: false, status: 404, invalidToken: true, error: "unregistered" }),
  });
  fake.enqueue("outbox-1", "notification", { notification_id: "notification-1", type: "follow" });

  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(summary.skipped, 1, "an invalid token is skipped");
  assertEqual(summary.failed, 0, "an invalid token is not a failure");
  assertEqual(fake.state.deliveryCompletions[0].status, "skipped", "the delivery ends as skipped");
  assertEqual(fake.state.deliveryCompletions[0].revokeToken, true, "the device token is revoked");
  const device = fake.state.devices[0];
  assert(device.revoked, "the device token must be marked revoked");
  assertEqual(fake.state.outboxCompletions[0].status, "sent", "a task with no failures is complete");

  fake.advanceSeconds(3600);
  const later = await runPushOutboxBatch(fake.deps, "worker-2", 10);
  assertEqual(later.claimed, 0, "a finished task is not claimed again");
  assertEqual(fake.state.sendCalls.length, 1, "an invalid token is not retried");
});

Deno.test("a permanent rejection fails the delivery without a retry", async () => {
  const fake = createFake({
    devices: [{ id: "device-web", token: MESSAGE_TOKEN }],
    send: () => ({ ok: false, status: 403, error: "rejected" }),
  });
  fake.enqueue("outbox-1", "call", { call_id: "call-1", message_id: "message-1", mode: "audio" });

  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(summary.failed, 1, "a rejected send is a failure");
  assertEqual(fake.state.deliveryCompletions[0].status, "failed", "a permanent failure ends the delivery");
  assertEqual(fake.state.outboxCompletions[0].status, "failed", "the task is marked failed");
  assertEqual(
    fake.state.outboxCompletions[0].retryDelaySeconds,
    0,
    "a permanent failure schedules no retry",
  );
  assertEqual(fake.state.outboxCompletions[0].error, "permanent", "a permanent failure is recorded as such");

  fake.advanceSeconds(3600);
  const later = await runPushOutboxBatch(fake.deps, "worker-2", 10);
  assertEqual(later.claimed, 0, "a permanently failed task is not claimed again");
  assertEqual(fake.state.sendCalls.length, 1, "a permanent failure is not retried");
});

Deno.test("a recipient without an active device is rescheduled, never marked sent", async () => {
  const fake = createFake({ devices: [], send: delivered });
  fake.enqueue("outbox-1", "message", { message_id: "message-1", sender_id: "user-a" });

  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(summary.sent, 0, "there is no device to send to");
  assertEqual(summary.rescheduled, 1, "a task without any delivery row is rescheduled");
  assertEqual(fake.state.sendCalls.length, 0, "nothing is sent without a device");
  assertEqual(fake.state.deliveries.length, 0, "no delivery row is created without an active device");

  // الإصلاح: بلا صفوف تسليم لا يوجد دليل، فلا تُصنَّف المهمة sent.
  assertEqual(fake.state.outboxCompletions[0].status, "failed", "a task with no delivery proof is never sent");
  assertEqual(fake.state.outboxCompletions[0].error, NO_ACTIVE_DEVICES, "the reason names the missing devices");
  assertEqual(
    fake.state.outboxCompletions[0].retryDelaySeconds,
    backoffSeconds(1),
    "the retry uses the existing backoff policy",
  );
  assertEqual(fake.state.tasks[0].status, "pending", "the task waits for the next attempt");
  assertEqual(fake.state.logs[0].reason, NO_ACTIVE_DEVICES, "the log records the reason");
  assertEqual(fake.state.logs[0].devices, 0, "the log records that no device was targeted");
});

Deno.test("a rescheduled task is delivered once a device becomes active", async () => {
  const fake = createFake({ devices: [], send: delivered });
  fake.enqueue("outbox-1", "message", { message_id: "message-1", sender_id: "user-a" });

  const first = await runPushOutboxBatch(fake.deps, "worker-1", 10);
  assertEqual(first.rescheduled, 1, "the first attempt has no device");

  // يسجّل المستخدم جهازاً بعد إعادة الجدولة.
  fake.state.devices.push({
    id: "device-web",
    token: MESSAGE_TOKEN,
    platform: "web",
    provider: "fcm",
    revoked: false,
  });
  fake.advanceSeconds(backoffSeconds(1));

  const second = await runPushOutboxBatch(fake.deps, "worker-2", 10);

  assertEqual(second.claimed, 1, "the delayed task is claimable again");
  assertEqual(second.sent, 1, "the notification reaches the new device");
  assertEqual(second.rescheduled, 0, "the second attempt is not rescheduled");
  assertEqual(fake.state.sendCalls.length, 1, "the notification is sent exactly once");
  assertEqual(fake.state.outboxCompletions[1].status, "sent", "the task completes with real delivery rows");
});

Deno.test("a task with completed deliveries is sent, with no duplicate send", async () => {
  const fake = createFake({ devices: [{ id: "device-web", token: MESSAGE_TOKEN }], send: delivered });
  fake.enqueue("outbox-1", "notification", { notification_id: "notification-1", type: "like" });

  const first = await runPushOutboxBatch(fake.deps, "worker-1", 10);
  assertEqual(first.sent, 1, "the delivery row is sent");
  assertEqual(fake.state.outboxCompletions[0].status, "sent", "a completed delivery is evidence");

  // إعادة المعالجة لا تجد المهمة (أُنهيت) ولا ترسل مرة ثانية.
  fake.advanceSeconds(3600);
  const second = await runPushOutboxBatch(fake.deps, "worker-2", 10);
  assertEqual(second.claimed, 0, "a finished task is never claimed again");
  assertEqual(fake.state.sendCalls.length, 1, "no duplicate delivery on re-processing");
  assertEqual(fake.state.deliveries.length, 1, "one delivery row per device");
});

Deno.test("a task without devices fails permanently after the attempt ceiling", async () => {
  const fake = createFake({ devices: [], send: delivered });
  fake.enqueue("outbox-1", "message", { message_id: "message-1", sender_id: "user-a" });

  for (let attempt = 1; attempt <= MAX_NO_DEVICE_ATTEMPTS; attempt += 1) {
    const summary = await runPushOutboxBatch(fake.deps, `worker-${attempt}`, 10);
    assertEqual(summary.claimed, 1, `attempt ${attempt} claims the task`);
    assertEqual(
      summary.rescheduled,
      attempt < MAX_NO_DEVICE_ATTEMPTS ? 1 : 0,
      `attempt ${attempt} reschedules below the ceiling only`,
    );
    fake.advanceSeconds(backoffSeconds(attempt));
  }

  const completions = fake.state.outboxCompletions;
  assertEqual(completions.length, MAX_NO_DEVICE_ATTEMPTS, "one completion per attempt");
  assert(
    completions.every(completion => completion.status !== "sent"),
    "a task without any delivery row is never marked sent",
  );
  assertEqual(completions[completions.length - 1].error, NO_ACTIVE_DEVICES, "the final reason is explicit");
  assertEqual(
    completions[completions.length - 1].retryDelaySeconds,
    0,
    "the ceiling stops the retries instead of looping forever",
  );
  assertEqual(fake.state.tasks[0].status, "failed", "the task ends as failed, not delivered");

  const later = await runPushOutboxBatch(fake.deps, "worker-final", 10);
  assertEqual(later.claimed, 0, "a failed task is not claimed again");
  assertEqual(fake.state.sendCalls.length, 0, "nothing was ever sent");
});

Deno.test("classifies FCM responses as success, invalid token, retryable or rejected", () => {
  const ok = classifyFcmResult(200, '{"name":"projects/aani-social/messages/9"}');
  assert(ok.ok, "a 200 response is a success");
  assertEqual(ok.providerMessageId, "projects/aani-social/messages/9", "the message name is kept");

  assert(classifyFcmResult(404, '{"error":{"status":"NOT_FOUND"}}').invalidToken === true, "404 is an invalid token");
  assert(
    classifyFcmResult(400, '{"error":{"details":[{"errorCode":"INVALID_ARGUMENT"}]}}').invalidToken === true,
    "an invalid argument for a registration token is an invalid token",
  );
  assert(classifyFcmResult(429, '{"error":{"status":"RESOURCE_EXHAUSTED"}}').retryable === true, "429 is retryable");
  assert(classifyFcmResult(503, "").retryable === true, "5xx is retryable");
  assert(classifyFcmResult(408, "").retryable === true, "a timeout is retryable");

  const rejected = classifyFcmResult(403, '{"error":{"status":"PERMISSION_DENIED"}}');
  assert(!rejected.ok && !rejected.retryable && !rejected.invalidToken, "403 is a permanent rejection");
  assert(rejected.error === "rejected", "a permanent rejection keeps a reason code only");
  assert(!JSON.stringify(rejected).includes("PERMISSION_DENIED"), "the provider body is never passed on");
});

Deno.test("the push payload carries ids and types only", () => {
  const message = buildFcmMessage(
    {
      id: "outbox-1",
      recipient_user_id: RECIPIENT,
      event_type: "message",
      payload: { message_id: "message-1", sender_id: "user-a", content: MESSAGE_BODY },
    },
    { id: "device-web", token: MESSAGE_TOKEN, platform: "web", provider: "fcm" },
  );

  const serialised = JSON.stringify(message);
  assert(!serialised.includes(MESSAGE_BODY), "a message body must never travel in a push");
  assert(!serialised.includes("content"), "the payload has no content field");
  // Web Push: بلا `notification` علوي، فالعرض من عامل الخدمة وحده.
  assert(message.notification === undefined, "a web push message carries no notification block");
  const data = message.data as Record<string, string>;
  assertEqual(data.type, "message", "a message push is typed as a message");
  assertEqual(data.message_id, "message-1", "the message id travels for the app to open it");
  assertEqual(data.sender_id, "user-a", "the sender id travels");
  assertEqual(data.title, "آني", "بلا هوية: عنوان التطبيق لا نص عام");
  assertEqual(data.body, "أرسل إليك رسالة", "النص فعل مباشر");

  const call = buildFcmMessage(
    {
      id: "outbox-2",
      recipient_user_id: RECIPIENT,
      event_type: "call",
      payload: { call_id: "call-1", message_id: "message-2", mode: "audio", content: MESSAGE_BODY },
    },
    { id: "device-web", token: MESSAGE_TOKEN, platform: "web", provider: "fcm" },
  );
  assert(!JSON.stringify(call).includes(MESSAGE_BODY), "a call push carries no content");
  const callData = call.data as Record<string, string>;
  assertEqual(callData.call_id, "call-1", "the call id travels");
  assertEqual(callData.title, "آني", "بلا هوية: عنوان التطبيق");

  const like = buildFcmMessage(
    {
      id: "outbox-3",
      recipient_user_id: RECIPIENT,
      event_type: "notification",
      payload: { type: "like", notification_id: "notification-1", reference_id: "post-1" },
    },
    { id: "device-web", token: MESSAGE_TOKEN, platform: "web", provider: "fcm" },
  );
  const likeData = like.data as Record<string, string>;
  assertEqual(likeData.type, "like", "a social push carries its type");
  assertEqual(likeData.notification_id, "notification-1", "the notification id travels");
  assertEqual(likeData.reference_id, "post-1", "the reference id travels");
  assertEqual(likeData.title, "آني", "بلا هوية: عنوان التطبيق");
  assertEqual(likeData.body, "أعجب بمنشورك", "النص فعل مباشر لكل نوع");
});

Deno.test("the backoff grows and stays within an hour", () => {
  assertEqual(backoffSeconds(1), 60, "the first retry waits a minute");
  assertEqual(backoffSeconds(2), 120, "the second retry doubles");
  assertEqual(backoffSeconds(3), 240, "the third retry doubles again");
  assertEqual(backoffSeconds(20), 3600, "the backoff is capped at an hour");
  assertEqual(backoffSeconds(0), 60, "an unknown attempt count starts at a minute");
});

Deno.test("the worker refuses anything but a signed POST", async () => {
  const fake = createFake({ devices: [{ id: "device-web", token: MESSAGE_TOKEN }], send: delivered });
  fake.enqueue("outbox-1", "notification", { notification_id: "notification-1", type: "like" });
  const handler = createPushOutboxHandler(fake.deps, { secret: "worker-secret", worker: "worker-1", limit: 10 });

  const wrongMethod = await handler(new Request("https://example.test/push-outbox", { method: "GET" }));
  assertEqual(wrongMethod.status, 405, "a GET must be refused");

  const noSecret = await handler(new Request("https://example.test/push-outbox", { method: "POST" }));
  assertEqual(noSecret.status, 401, "a request without the worker secret is refused");

  const wrongSecret = await handler(
    new Request("https://example.test/push-outbox", {
      method: "POST",
      headers: { "x-push-worker-secret": "not-the-secret" },
    }),
  );
  assertEqual(wrongSecret.status, 401, "a wrong worker secret is refused");
  assertEqual(fake.state.sendCalls.length, 0, "no device is written to without the secret");

  const missingSecret = createPushOutboxHandler(fake.deps, { secret: "", worker: "worker-1", limit: 10 });
  const unconfigured = await missingSecret(new Request("https://example.test/push-outbox", { method: "POST" }));
  assertEqual(unconfigured.status, 503, "an unconfigured worker secret fails closed");

  const ok = await handler(
    new Request("https://example.test/push-outbox", {
      method: "POST",
      headers: { "x-push-worker-secret": "worker-secret" },
    }),
  );
  assertEqual(ok.status, 200, "the signed POST runs one batch");
  const body = await ok.json() as Record<string, unknown>;
  assertEqual(body.sent, 1, "the body reports what was sent");
  assertEqual(body.ok, true, "the body reports success");
  assert(!JSON.stringify(body).includes(MESSAGE_TOKEN), "the response never carries a device token");
  assert(!JSON.stringify(fake.state.logs).includes(MESSAGE_TOKEN), "no log entry carries a device token");
  assert(!JSON.stringify(fake.state.logs).includes("not-the-secret"), "no log entry carries the worker secret");
  assert(fake.state.logs.length === 1, "one summary entry per task");
  assertEqual(
    Object.keys(fake.state.logs[0]).sort(),
    [
      "devices",
      "pending",
      "reason",
      "rescheduled",
      "event",
      "event_type",
      "failed",
      "sent",
      "skipped",
      "task_age_ms",
      "task_id",
    ].sort(),
    "a log entry keeps ids, counts and delays only",
  );
});


const WEB_DEVICE: DeviceTokenRow = {
  id: "device-web",
  token: MESSAGE_TOKEN,
  platform: "web",
  provider: "fcm",
  metadata: { app: "aani-social", surface: "web" },
};

/** تسجيل أصلي (تطبيق منصّة): يحتفظ بحمولة notification. */
const NATIVE_DEVICE: DeviceTokenRow = {
  id: "device-native",
  token: "fcm-token-native",
  platform: "android",
  provider: "fcm",
  metadata: { app: "aani-social", surface: "native" },
};

function outboxTask(eventType: string, payload: Record<string, unknown>): OutboxTask {
  return { id: "outbox-1", recipient_user_id: RECIPIENT, event_type: eventType, payload };
}

Deno.test("كل إشعار يفتح مساراً فعلياً من مسارات التطبيق", () => {
  const urls = {
    message: notificationDestination(outboxTask("message", { message_id: "message-1", sender_id: "sender-1" })),
    call: notificationDestination(outboxTask("call", { call_id: "call-1", sender_id: "sender-1" })),
    callWithoutId: notificationDestination(outboxTask("call", { sender_id: "sender-1" })),
    messageWithoutSender: notificationDestination(outboxTask("message", { message_id: "message-1" })),
    follow: notificationDestination(outboxTask("notification", { type: "follow", actor_id: "actor-1" })),
    followRequest: notificationDestination(outboxTask("notification", { type: "follow_request" })),
    comment: notificationDestination(outboxTask("notification", { type: "comment", reference_id: "post-1" })),
    reply: notificationDestination(outboxTask("notification", { type: "reply", reference_id: "post-1" })),
    like: notificationDestination(outboxTask("notification", { type: "like", reference_id: "post-1" })),
    repost: notificationDestination(outboxTask("notification", { type: "repost", reference_id: "post-1" })),
    storyLike: notificationDestination(outboxTask("notification", { type: "story_like", reference_id: "story-1" })),
    storyMention: notificationDestination(outboxTask("notification", {
      type: "story_mention",
      reference_id: "story-1",
      actor_id: "actor-1",
    })),
    unknown: notificationDestination(outboxTask("notification", { type: "system" })),
    commentWithoutPost: notificationDestination(outboxTask("notification", { type: "comment" })),
  };

  assertEqual(urls.message, "/messages/sender-1", "a message opens its conversation");
  assertEqual(
    urls.call,
    "/messages/sender-1?openCall=1&callerId=sender-1&callId=call-1",
    "a call opens the conversation with the incoming-call query",
  );
  assertEqual(
    urls.callWithoutId,
    "/messages/sender-1?openCall=1&callerId=sender-1",
    "a call without an id still opens the conversation",
  );
  assertEqual(urls.messageWithoutSender, "/feed", "a message without a sender falls back to the feed");
  assertEqual(urls.follow, "/profile/actor-1", "a follow opens the actor profile");
  assertEqual(urls.followRequest, "/feed?openFollowRequests=1", "a follow request opens the request list");
  assertEqual(urls.comment, "/post/post-1?showComments=1", "a comment opens the post comments");
  assertEqual(urls.reply, "/post/post-1?showComments=1", "a reply opens the post comments");
  assertEqual(urls.like, "/post/post-1", "a like opens its post");
  assertEqual(urls.repost, "/post/post-1", "a repost opens its post");
  assertEqual(
    urls.storyLike,
    `/feed?openStoryId=story-1&openStoryOwner=${RECIPIENT}`,
    "a story like opens the recipient story",
  );
  assertEqual(
    urls.storyMention,
    "/feed?openStoryId=story-1&openStoryOwner=actor-1",
    "a story mention opens the actor story",
  );
  assertEqual(urls.unknown, "/feed", "an unknown type falls back to the feed");
  assertEqual(urls.commentWithoutPost, "/feed", "a comment without a post falls back to the feed");
});

Deno.test("حمولة FCM تحمل حقول العرض التي يقرأها عامل الخدمة", () => {
  const tasks = [
    outboxTask("message", { message_id: "message-1", sender_id: "sender-1" }),
    outboxTask("call", { call_id: "call-1", sender_id: "sender-1", mode: "audio" }),
    outboxTask("notification", { type: "like", notification_id: "notification-1", reference_id: "post-1" }),
  ];

  for (const task of tasks) {
    const message = buildFcmMessage(task, WEB_DEVICE);
    const data = message.data as Record<string, string>;

    assert(data.title.length > 0, "data.title must be present");
    assert(data.body.length > 0, "data.body must be present");
    assertEqual(data.url, notificationDestination(task), "data.url is the app destination");
    assert(data.url.startsWith("/"), "a destination is an in-app path");
    // Web Push: بلا `notification` علوي، فلا عرض تلقائي من SDK يتكرر مع
    // العرض اليدوي في عامل الخدمة.
    assert(message.notification === undefined, "a web push message is data-only");
  }

  // التسجيل الأصلي على Android: data-only عالية الأولوية كي تستيقظ خدمة FCM
  // الأصلية وتؤكد التسليم وتعرض الإشعار وتعالج المكالمة.
  const native = buildFcmMessage(
    outboxTask("message", { message_id: "message-1", sender_id: "sender-1" }),
    NATIVE_DEVICE,
  );
  const nativeShown = (native.data as Record<string, string>);
  assert(native.notification === undefined, "a native Android registration is data-only");
  assertEqual(nativeShown.body, "أرسل إليك رسالة", "the data body is present for the native service");
  assertEqual(
    (native.android as Record<string, string>).priority,
    "high",
    "the Android message is high priority",
  );
});

Deno.test("عامل الخدمة يقرأ نفس حقول العرض ويرفض العناوين الخارجية", async () => {
  const serviceWorker = await Deno.readTextFile(
    new URL("../../../public/firebase-messaging-sw.js", import.meta.url),
  );

  const titleLine = /const title = [^\n]+/.exec(serviceWorker)?.[0] || "";
  const bodyLine = /const body = [^\n]+/.exec(serviceWorker)?.[0] || "";
  const targetLine = /const target = [^\n]+/.exec(serviceWorker)?.[0] || "";

  assert(serviceWorker.includes("payload.data"), "the handler reads payload.data");
  assert(serviceWorker.includes("payload.notification"), "the handler reads payload.notification as a fallback");
  assert(
    titleLine.includes("data.title") && titleLine.includes("fallback.title"),
    "the title comes from data first and notification second",
  );
  assert(
    bodyLine.includes("data.body") && bodyLine.includes("fallback.body"),
    "the body comes from data first and notification second",
  );
  assert(targetLine.includes("data.url"), "the click target comes from data.url");

  // كل حقل عرض يبنيه العامل يقرأه عامل الخدمة.
  for (const key of ["title", "body", "url", "notification_id"]) {
    assert(serviceWorker.includes(`data.${key}`), `the service worker must read data.${key}`);
  }

  // منع الروابط الخارجية بقي كما هو.
  assert(
    serviceWorker.includes("target.origin === self.location.origin"),
    "only same-origin targets are accepted",
  );
  assert(/new URL\('\/feed', self\.location\.origin\)/.test(serviceWorker), "an external target falls back to /feed");

  // منع الإشعار المكرر: وسم ثابت لكل حدث + حارس بصمة قصير العمر + بصمة دائمة.
  assert(serviceWorker.includes("const tag = notificationId"), "the notification tag is derived once");
  assert(serviceWorker.includes("renotify: false"), "a repeated event replaces its notification instead of re-alerting");
  assert(serviceWorker.includes("takeOnce"), "a short-lived dedupe guard exists");
  assert(serviceWorker.includes("if (!takeOnce(tag, memoryAt))"), "a duplicate event is not shown twice");
  assert(serviceWorker.includes("RECENT_TTL_MS"), "the dedupe window is bounded");
  assert(serviceWorker.includes("RECENT_LIMIT"), "the dedupe memory is bounded");
  assert(
    serviceWorker.includes("`aani-${firstText(data.type, data.event_type) || 'event'}:${firstText(data.reference_id, data.message_id, data.call_id) || 'general'}`"),
    "a stable fallback tag exists when the event has no id",
  );

  // البصمة الدائمة: تُقرأ من IndexedDB، فتبقى بعد إعادة تشغيل عامل الخدمة.
  assert(serviceWorker.includes("await takeOncePersistent(tag)"), "the persistent guard runs per event");
  assert(serviceWorker.includes("indexedDB"), "the persistent guard uses IndexedDB");
  assert(serviceWorker.includes("AANI_DEDUPE_DB"), "the dedupe database has a name");
  assert(serviceWorker.includes("AANI_DEDUPE_TTL_MS"), "persistent records expire");
  assert(serviceWorker.includes("AANI_DEDUPE_LIMIT"), "persistent records are capped");
  assert(
    serviceWorker.includes("firstText(data.event_id, data.notification_id, data.message_id, data.call_id)"),
    "the event id is the key, not the notification type alone",
  );

  // العنوان الاحتياطي اسم التطبيق فقط، بلا عبارة عامة ولا اسم التطبيق في النص.
  assert(serviceWorker.includes("const title = firstText(data.title, fallback.title) || 'آني';"), "the fallback title is the app name");
  assert(!serviceWorker.includes("إشعار جديد من آني"), "no generic fallback title");
});

Deno.test("عامل الخدمة ينتظر تأكيد الحجز أو تحريره قبل إنهاء Push", async () => {
  const serviceWorker = await Deno.readTextFile(
    new URL("../../../public/firebase-messaging-sw.js", import.meta.url),
  );

  // الحجز يعيد معرّف محاولة، والتأكيد/التحرير يمرّانه معه (ملكية الحجز).
  assert(serviceWorker.includes("const attempt = await takeOncePersistent(tag);"), "the claim returns an attempt token");
  assert(serviceWorker.includes("if (!attempt) return undefined;"), "a duplicate claim ends the event");
  assert(serviceWorker.includes("confirmPersistentEvent(tag, attempt)"), "the success confirms with its own token");
  assert(serviceWorker.includes("releasePersistentEvent(tag, attempt)"), "a failure releases with its own token");
  assert(serviceWorker.includes("record && record.token === token"), "only the owning attempt may confirm or release");

  // لا ينتهي المعالج قبل نتيجة العرض والحجز، حتى بلا diag_id.
  assert(!serviceWorker.includes("if (!diagnosticId) return shown;"), "no early return before the claim settles");
  assert(
    serviceWorker.includes("return Promise.all([receivedRecorded, shown, confirmed, recorded])"),
    "the handler awaits the display, the claim confirmation and the diagnostic record",
  );

  // التسجيل التشخيصي يبقى محروساً بالمعرّف ومُنتظراً.
  assert(serviceWorker.includes("const receivedRecorded = diagnosticId"), "the diagnostic receive stays guarded");
  assert(serviceWorker.includes("const recorded = diagnosticId"), "the diagnostic result stays guarded");
});

Deno.test("بصمة منع التكرار واحدة في الصفحة وعامل الخدمة", async () => {
  const serviceWorker = await Deno.readTextFile(
    new URL("../../../public/firebase-messaging-sw.js", import.meta.url),
  );
  const pageModule = await Deno.readTextFile(
    new URL("../../../src/lib/notificationDedupe.ts", import.meta.url),
  );

  // المخزن نفسه: اسم قاعدة واسم مخزن ومفتاح واحد، فالحجز المكتوب في أحد
  // المسارين يمنع الآخر من عرض الحدث نفسه.
  assert(serviceWorker.includes("'aani-notifications'"), "the service worker uses the shared database name");
  assert(pageModule.includes("'aani-notifications'"), "the page uses the same database name");
  assert(serviceWorker.includes("'shown'"), "the service worker uses the shared store name");
  assert(pageModule.includes("'shown'"), "the page uses the same store name");
  assert(serviceWorker.includes("keyPath: 'key'"), "the service worker keys records by key");
  assert(pageModule.includes("keyPath: 'key'"), "the page keys records by key");

  // الحجز ثنائي المرحلة في الجانبين: claim قبل العرض، confirm بعده، release عند الفشل.
  for (const [name, source] of [['service worker', serviceWorker], ['page', pageModule]] as const) {
    assert(source.includes("'claim'"), `${name}: a claim state exists`);
    assert(source.includes("'shown'"), `${name}: a shown state exists`);
    assert(/confirm/i.test(source), `${name}: the claim is confirmed after showing`);
    assert(/release/i.test(source), `${name}: a failed show is released`);
  }

  // القيم المشتركة نفسها: العمر، السقف، ومدة الحجز.
  for (const [name, source] of [['service worker', serviceWorker], ['page', pageModule]] as const) {
    assert(source.includes("7 * 24 * 60 * 60 * 1000"), `${name}: the same fingerprint lifetime`);
    assert(source.includes("500"), `${name}: the same fingerprint cap`);
    assert(source.includes("30_000"), `${name}: the same claim lifetime`);
  }

  // التقليم يحتفظ بأحدث 500 حسب الوقت في الجانبين.
  assert(
    serviceWorker.includes("Number(right.at) || 0) - (Number(left.at) || 0)"),
    "the service worker prunes by newest time",
  );
  assert(
    pageModule.includes("right.at - left.at"),
    "the page prunes by newest time",
  );
});


Deno.test("أيقونة إشعار عامل الخدمة شعار آني الأبيض الشفاف وبلا badge", async () => {
  const serviceWorker = await Deno.readTextFile(
    new URL("../../../public/firebase-messaging-sw.js", import.meta.url),
  );

  // الأيقونة: شعار آني الرسمي الأبيض بخلفية شفافة — لا صورة التطبيق الملوّنة،
  // ولا مربع اللون البرتقالي القديم، ولا صورة صاحب الحدث في موضع الأيقونة.
  assert(
    serviceWorker.includes("icon: '/icons/aani-notification.png'"),
    "the notification icon is the transparent white logo (PNG)",
  );
  assert(!serviceWorker.includes("'/icons/icon-192.png'"), "the app tile is not the notification icon");
  assert(!serviceWorker.includes("'/favicon.svg'"), "the colour tile is not an icon");
  // لا badge: صورة ملوّنة في شريط حالة Android تُرسم مربعاً مصمتاً.
  assert(!/\bbadge\s*:/.test(serviceWorker), "no badge icon is declared");

  // صورة صاحب الحدث تُعرض صورةً كبيرة عند توفرها فقط، لا أيقونةَ تطبيق.
  assert(serviceWorker.includes("data.actor_avatar"), "the actor avatar is read from the payload");
  assert(!/icon:\s*actorAvatar/.test(serviceWorker), "the actor avatar is never the app icon");

  // الملف نفسه: SVG حقيقي، بلا مستطيل خلفية، أبيض فقط.
  const svg = await Deno.readTextFile(
    new URL("../../../public/icons/aani-notification.svg", import.meta.url),
  );
  assert(svg.includes("<svg"), "the notification icon is a real svg");
  assert(!/<rect/.test(svg), "the notification icon has no filled background");
  assert(!/<g /.test(svg), "the notification icon has no frame or transform");
  const colours = Array.from(svg.matchAll(/(#[0-9A-Fa-f]{6})/g), match => match[1].toUpperCase());
  assert(colours.length > 0, "the notification icon declares its colour");
  for (const colour of colours) {
    assertEqual(colour, "#FFFFFF", "the notification icon is white only");
  }
});

Deno.test("كل نوع إشعار يحمل اسم صاحب الحدث والفعل الصحيح وبلا UUID", () => {
  const actor = { id: "actor-1", name: "سارة", avatarUrl: "https://cdn.example/avatar.png" };
  const cases: Array<[string, Record<string, unknown>, string]> = [
    ["message", { message_id: "m-1", sender_id: "actor-1" }, "أرسل إليك رسالة"],
    ["call", { call_id: "c-1", sender_id: "actor-1" }, "اتصل بك"],
    ["notification", { type: "like", notification_id: "n-1" }, "أعجب بمنشورك"],
    ["notification", { type: "post_like", notification_id: "n-1" }, "أعجب بمنشورك"],
    ["notification", { type: "story_like", notification_id: "n-1" }, "أعجب بقصتك"],
    ["notification", { type: "comment", notification_id: "n-1" }, "علّق على منشورك"],
    ["notification", { type: "reply", notification_id: "n-1" }, "رد على تعليقك"],
    ["notification", { type: "mention", notification_id: "n-1" }, "أشار إليك"],
    ["notification", { type: "repost", notification_id: "n-1" }, "أعاد نشر منشورك"],
    ["notification", { type: "follow", notification_id: "n-1" }, "بدأ بمتابعتك"],
    ["notification", { type: "new_follower", notification_id: "n-1" }, "بدأ بمتابعتك"],
    ["notification", { type: "followed", notification_id: "n-1" }, "بدأ بمتابعتك"],
    ["notification", { type: "started_following", notification_id: "n-1" }, "بدأ بمتابعتك"],
    ["notification", { type: "follow_request", notification_id: "n-1" }, "أرسل إليك طلب متابعة"],
    ["notification", { type: "follow_accepted", notification_id: "n-1" }, "وافق على طلب متابعتك"],
    ["notification", { type: "story_reply", notification_id: "n-1" }, "رد على قصتك"],
    ["notification", { type: "story_mention", notification_id: "n-1" }, "أشار إليك في قصته"],
    ["notification", { type: "story_view", notification_id: "n-1" }, "شاهد قصتك"],
  ];

  for (const [eventType, payload, body] of cases) {
    const message = buildFcmMessage(outboxTask(eventType, payload), WEB_DEVICE, actor, {
      avatarHosts: ["cdn.example"],
    });
    const data = message.data as Record<string, string>;

    assert(message.notification === undefined, `${body}: Web Push بلا notification علوي`);
    assertEqual(data.title, "سارة", `${body}: العنوان اسم صاحب الحدث`);
    assertEqual(data.body, body, `${body}: النص يصف الفعل الحقيقي`);
    assertEqual(data.actor_name, "سارة", `${body}: اسم صاحب الحدث في البيانات`);
    assertEqual(data.actor_avatar, actor.avatarUrl, `${body}: صورة صاحب الحدث على نطاق موثوق`);
    assert(!data.title.includes("actor-1"), `${body}: لا UUID بدل الاسم في العنوان`);
    assert(!data.body.includes("actor-1"), `${body}: لا UUID بدل الاسم في النص`);
    assert(data.title.length > 0 && data.body.length > 0, `${body}: لا نص فارغ`);
    // لا نصوص عامة ولا مقدمات ولا تكرار عبارة قديمة.
    assert(!data.body.includes("لديك"), `${body}: لا «لديك» في النص`);
    assert(!data.body.includes("جديدة"), `${body}: لا «جديدة» في النص`);
    assert(!data.body.includes("آنِي") && !data.body.includes("آني"), `${body}: لا اسم التطبيق في النص`);
    assert(!data.title.includes("آنِي") && !data.title.includes("آني"), `${body}: لا اسم التطبيق في العنوان`);
  }
});

Deno.test("نوع غير معروف أو بلا هوية: نص احتياطي لا ينسب فعلاً", () => {
  const actor = { id: "actor-1", name: "سارة", avatarUrl: "" };
  const unknown = buildFcmMessage(
    outboxTask("notification", { type: "system", notification_id: "n-1" }),
    WEB_DEVICE,
    actor,
  );
  const unknownShown = unknown.data as Record<string, string>;
  assertEqual(unknownShown.title, "سارة", "الاسم يبقى الظاهر حتى للنوع غير المعروف");
  assertEqual(unknownShown.body, "نشاط جديد على حسابك", "نص احتياطي لا يدّعي فعلاً");

  const anonymous = buildFcmMessage(
    outboxTask("notification", { type: "like", notification_id: "n-2" }),
    WEB_DEVICE,
    null,
  );
  const anonymousShown = anonymous.data as Record<string, string>;
  assertEqual(anonymousShown.title, "آني", "بلا اسم: عنوان التطبيق لا «إشعار جديد»");
  assertEqual(anonymousShown.body, "أعجب بمنشورك", "الفعل نفسه بلا نسبة إلى شخص");
});

Deno.test("هوية صاحب الحدث تُحمَّل من الخادم مرة لكل مهمة", async () => {
  const fake = createFake({ devices: [{ id: "device-web", token: MESSAGE_TOKEN }], send: delivered });
  fake.enqueue("outbox-1", "message", { message_id: "message-1", sender_id: "sender-1" });

  const loaded: string[] = [];
  const deps: PushOutboxDeps = {
    ...fake.deps,
    async loadActor(actorId) {
      loaded.push(actorId);
      return { id: actorId, name: "سارة", avatarUrl: "https://cdn.example/avatar.png" };
    },
  };

  await runPushOutboxBatch(deps, "worker-1", 10);

  assertEqual(loaded, ["sender-1"], "sender_id هو من يُحمَّل للرسائل");
  const message = fake.state.sendCalls[0].message;
  const shown = message.data as Record<string, string>;
  assertEqual(shown.title, "سارة", "العنوان اسم المرسل بعد التحميل");
  assertEqual(shown.body, "أرسل إليك رسالة", "النص يصف الفعل");

  // فشل تحميل الهوية لا يُفشل المهمة ولا يُظهر UUID.
  const failing = createFake({ devices: [{ id: "device-web", token: MESSAGE_TOKEN }], send: delivered });
  failing.enqueue("outbox-2", "message", { message_id: "message-2", sender_id: "sender-2" });
  const summary = await runPushOutboxBatch({
    ...failing.deps,
    async loadActor() {
      throw new Error("lookup failed");
    },
  }, "worker-1", 10);
  assertEqual(summary.sent, 1, "الإرسال يكمل بالنص الاحتياطي");
  const fallbackTitle = (failing.state.sendCalls[0].message.data as Record<string, string>).title;
  const fallbackBody = (failing.state.sendCalls[0].message.data as Record<string, string>).body;
  assertEqual(fallbackTitle, "آني", "بلا هوية يعود عنوان التطبيق لا UUID ولا «إشعار جديد»");
  assertEqual(fallbackBody, "أرسل إليك رسالة", "النص فعل مباشر بلا مقدمات");
});

Deno.test("لا نص رسالة ولا محتوى مكالمة في الحمولة أو الوجهة", () => {
  const secret = "نص رسالة خاص جداً";
  const message = buildFcmMessage(
    outboxTask("message", { message_id: "message-1", sender_id: "sender-1", content: secret }),
    WEB_DEVICE,
  );
  const call = buildFcmMessage(
    outboxTask("call", { call_id: "call-1", sender_id: "sender-1", mode: "audio", content: secret }),
    WEB_DEVICE,
  );

  for (const payload of [message, call]) {
    const serialised = JSON.stringify(payload);
    assert(!serialised.includes(secret), "no message content may travel in a push");
    assert(!serialised.includes("content"), "a push carries no content field");
    const data = payload.data as Record<string, string>;
    assert(!data.url.includes(secret), "the destination carries no content");
    assertEqual(data.body.includes(secret), false, "the body is generic");
  }

  assertEqual((message.data as Record<string, string>).url, "/messages/sender-1", "a message push opens the chat");
  assert(
    (call.data as Record<string, string>).url.startsWith("/messages/sender-1?openCall=1"),
    "a call push opens the chat with the call query",
  );
});


Deno.test("عمر المهمة يقيس تأخر العامل وحده من وقت الإنشاء", () => {
  const task: OutboxTask = {
    id: "task-age",
    recipient_user_id: RECIPIENT,
    event_type: "message",
    payload: {},
    createdAtMs: 1_000,
  };

  // من إنشاء المهمة إلى بدء معالجتها: هذا ما يقيسه السجل، ولا يقيس FCM.
  assertEqual(taskAgeMs(task, 4_000), 3_000, "the task age is the time from creation to processing");
  // بلا وقت إنشاء لا رقم: لا يُخترع تأخير.
  assertEqual(taskAgeMs({ ...task, createdAtMs: undefined }, 4_000), null, "no creation time is no age");
  assertEqual(taskAgeMs({ ...task, createdAtMs: 0 }, 4_000), null, "a zero creation time is no age");
  assertEqual(taskAgeMs({ ...task, createdAtMs: Number.NaN }, 4_000), null, "an invalid creation time is no age");
  // لا عمر سالب إن اختلفت الساعات.
  assertEqual(taskAgeMs(task, 500), 0, "the age never goes negative");
});


Deno.test("نوع التسجيل: Web Push يعرضه العامل، والأصلي يعرضه النظام", () => {
  // FCM من Firebase JS SDK (هذا العميل) = Web Push: عامل الخدمة هو من يعرض.
  assert(isWebPushRegistration({ provider: "fcm", metadata: { surface: "web" } }), "fcm/surface=web هو Web Push");
  assert(isWebPushRegistration({ provider: "fcm" }), "fcm بلا وسائط = Web Push");
  assert(
    isWebPushRegistration({ provider: "fcm", metadata: { surface: "web" } }),
    "منصة android/ios وحدها لا تجعله تسجيلاً أصلياً",
  );
  // السطح الأصلي والمزوّدان الأصليان ليسا Web Push.
  assert(!isWebPushRegistration({ provider: "fcm", metadata: { surface: "native" } }), "سطح native أصلي");
  assert(!isWebPushRegistration({ provider: "apns", metadata: { surface: "web" } }), "APNs أصلي");
  assert(!isWebPushRegistration({ provider: "pushkit" }), "PushKit أصلي");
});

Deno.test("Web Push بلا notification علوي والتسجيل الأصلي يحتفظ به", () => {
  const task = outboxTask("notification", { type: "like", notification_id: "n-1", reference_id: "post-1" });

  const web = buildFcmMessage(task, WEB_DEVICE, { id: "actor-1", name: "سارة", avatarUrl: "" });
  assert(web.notification === undefined, "Web Push: حمولة data-only");
  assertEqual((web.data as Record<string, string>).title, "سارة", "العنوان محفوظ في data");

  const nativeFcm = buildFcmMessage(task, {
    ...WEB_DEVICE,
    id: "device-native",
    metadata: { surface: "native" },
  });
  assert(nativeFcm.notification !== undefined, "سطح native يحتفظ بحمولة العرض");

  const apns = buildFcmMessage(task, { id: "device-ios", token: "apns-token", platform: "ios", provider: "apns" });
  assert(apns.notification !== undefined, "تسجيل APNs يحتفظ بالحمولة");
  const apnsPayload = apns.apns as { payload?: { aps?: Record<string, unknown> } };
  assertEqual(apnsPayload?.payload?.aps?.["mutable-content"], 1, "APNs يشغّل امتداد خدمة الإشعارات");
  const pushkit = buildFcmMessage(task, { id: "device-voip", token: "voip-token", platform: "ios", provider: "pushkit" });
  assert(pushkit.notification !== undefined, "تسجيل PushKit يحتفظ بالحمولة");
});

Deno.test("صورة صاحب الحدث لا تُرسل إلا من نطاق تخزين موثوق", () => {
  const task = outboxTask("notification", { type: "like", notification_id: "n-1", reference_id: "post-1" });
  const avatarFor = (avatarUrl: string, hosts?: string[]): unknown => {
    const message = buildFcmMessage(
      task,
      WEB_DEVICE,
      { id: "actor-1", name: "سارة", avatarUrl },
      hosts ? { avatarHosts: hosts } : {},
    );
    return (message.data as Record<string, string>).actor_avatar;
  };

  assertEqual(
    avatarFor("https://cdn.example/avatar.png", ["cdn.example"]),
    "https://cdn.example/avatar.png",
    "نطاق موثوق",
  );
  assertEqual(
    avatarFor("https://media.cdn.example/a.png", ["cdn.example"]),
    "https://media.cdn.example/a.png",
    "نطاق فرعي موثوق",
  );
  assertEqual(avatarFor("https://evil.example/avatar.png", ["cdn.example"]), undefined, "نطاق غير موثوق لا يُرسل");
  assertEqual(avatarFor("http://cdn.example/avatar.png", ["cdn.example"]), undefined, "http مرفوض");
  assertEqual(avatarFor("https://cdn.example/avatar.png"), undefined, "بلا نطاقات موثوقة لا صورة");
  assertEqual(avatarFor("javascript:alert(1)", ["cdn.example"]), undefined, "مخطط غير مدعوم");
  assertEqual(
    avatarFor("https://user:pass@cdn.example/a.png", ["cdn.example"]),
    undefined,
    "بيانات دخول في الرابط مرفوضة",
  );
  assertEqual(trustedAvatarUrl("", ["cdn.example"]), "", "بلا رابط لا صورة");

  // الصورة المرفوضة لا تحل مكان الهوية: الحقل يغيب ولا يُرسل رابط بديل.
  const rejected = buildFcmMessage(
    task,
    WEB_DEVICE,
    { id: "actor-1", name: "سارة", avatarUrl: "https://evil.example/a.png" },
    { avatarHosts: ["cdn.example"] },
  );
  assert(!("actor_avatar" in (rejected.data as Record<string, string>)), "الحقل يغيب عند الرفض");
  assertEqual((rejected.data as Record<string, string>).title, "سارة", "الاسم يبقى هوية الإشعار");
});

Deno.test("إعجاب التعليق: نص واحد ووجهة واحدة في Push والبطاقة", () => {
  const task = outboxTask("notification", {
    type: "like",
    notification_id: "n-1",
    reference_id: "post-1",
    comment_id: "comment-1",
  });
  const message = buildFcmMessage(task, WEB_DEVICE, { id: "actor-1", name: "سارة", avatarUrl: "" });
  const data = message.data as Record<string, string>;
  assertEqual(data.body, "أعجب بتعليقك", "نص إعجاب التعليق مطابق للبطاقة");
  assertEqual(data.comment_id, "comment-1", "معرّف التعليق يسافر للوجهة");
  assertEqual(notificationDestination(task), "/post/post-1", "الوجهة منشور التعليق");

  const postLike = buildFcmMessage(
    outboxTask("notification", { type: "like", notification_id: "n-2", reference_id: "post-1" }),
    WEB_DEVICE,
  );
  const postData = postLike.data as Record<string, string>;
  assertEqual(postData.body, "أعجب بمنشورك", "إعجاب المنشور يبقى كما هو");
  assert(!("comment_id" in postData), "لا معرّف تعليق مخترع");
});

Deno.test("عامل الخدمة يحرّر الحجز ووسم الذاكرة بعد فشل العرض", async () => {
  const serviceWorker = await Deno.readTextFile(
    new URL("../../../public/firebase-messaging-sw.js", import.meta.url),
  );

  assert(serviceWorker.includes("const memoryAt = Date.now();"), "the memory marker keeps its own time");
  assert(serviceWorker.includes("releaseOnce(tag, memoryAt)"), "a failed display releases the memory marker");
  assert(serviceWorker.includes("function releaseOnce(key, at)"), "the release checks ownership");
  assert(
    serviceWorker.includes("if (recentlyShown.get(key) === at) recentlyShown.delete(key);"),
    "only the owning marker is cleared",
  );

  // رفض الحجز (null) لا يُستبدل بقيمة fail-open.
  assert(serviceWorker.includes("let hasStoredResult = false;"), "the result flag is explicit");
  assert(
    serviceWorker.includes("settle(hasStoredResult ? stored : onFail)"),
    "a null result settles as null, not as fail-open",
  );
  assert(
    !serviceWorker.includes("stored === null || stored === undefined ? onFail"),
    "the old null fallback is gone",
  );
});

Deno.test("معالج الضغط يُسجَّل قبل استيراد مكتبات Firebase", async () => {
  const serviceWorker = await Deno.readTextFile(
    new URL("../../../public/firebase-messaging-sw.js", import.meta.url),
  );

  const clickAt = serviceWorker.indexOf("self.addEventListener('notificationclick'");
  const importsAt = serviceWorker.indexOf("importScripts(");
  assert(clickAt > -1, "the click handler is registered");
  assert(importsAt > -1, "the firebase scripts are imported");
  assert(clickAt < importsAt, "notificationclick is registered before importScripts");
  assertEqual(
    serviceWorker.split("self.addEventListener('notificationclick'").length - 1,
    1,
    "one click handler only",
  );
});


Deno.test("دالة الإرسال القديمة متقاعدة: 410 دائماً وبلا FCM", async () => {
  const source = await Deno.readTextFile(
    new URL("../send-push-notification/index.ts", import.meta.url),
  );

  assert(source.includes("PUSH_ENDPOINT_RETIRED"), "the retired code is the only answer");
  assert(source.includes("410"), "it answers 410");
  assert(!source.includes("messages:send"), "no FCM send call");
  assert(!source.includes("FIREBASE_SERVICE_ACCOUNT"), "no service account is read");
  assert(!source.includes("PUSH_WEBHOOK_SECRET"), "no webhook secret is read");
  assert(!source.includes("showNotification"), "no display logic");
  assert(source.includes("Deno.serve"), "it still answers any request with the retired response");
});

Deno.test("إشعار الإدارة العام: العنوان والنص الكاملان والنوع ووجهة /feed ضمن حد FCM", () => {
  const message = "إشعار إداري عام\n" + "ا".repeat(200) + "😀".repeat(180);
  const task = outboxTask("notification", {
    type: "admin_broadcast",
    notification_id: "notification-admin-1",
    broadcast_title: "اني | Ani",
    broadcast_body: message,
  });

  assertEqual(notificationDestination(task), "/feed", "الإشعار الإداري يفتح الرئيسية");

  const longTokenDevice: DeviceTokenRow = {
    ...WEB_DEVICE,
    id: "device-long-token",
    token: "t".repeat(240),
  };
  const nativeLongTokenDevice: DeviceTokenRow = {
    ...NATIVE_DEVICE,
    id: "device-native-long-token",
    token: "t".repeat(240),
  };

  const web = buildFcmMessage(task, WEB_DEVICE);
  const data = web.data as Record<string, string>;
  assertEqual(data.title, "اني | Ani", "العنوان الثابت");
  assertEqual(data.body, message, "النص الكامل بلا قص");
  assertEqual(data.type, "admin_broadcast", "النوع admin_broadcast");
  assertEqual(data.url, "/feed", "وجهة الضغط /feed");
  assertEqual(data.notification_id, "notification-admin-1", "معرّف السجل الحقيقي");
  assert(web.notification === undefined, "Web Push data-only بلا إشعار مكرر");
  assert(fcmMessageByteLength(web) <= FCM_MESSAGE_MAX_BYTES, "حمولة Web ضمن 4096 بايت");
  assert(
    fcmMessageByteLength(buildFcmMessage(task, longTokenDevice)) <= FCM_MESSAGE_MAX_BYTES,
    "حمولة Web مع رمز طويل ضمن 4096 بايت",
  );

  const native = buildFcmMessage(task, NATIVE_DEVICE);
  const nativeShown = native.notification as Record<string, string>;
  assertEqual(nativeShown.title, "اني | Ani", "عنوان native");
  assertEqual(nativeShown.body, message, "نص native الكامل");
  assert(fcmMessageByteLength(native) <= FCM_MESSAGE_MAX_BYTES, "حمولة native ضمن 4096 بايت");
  assert(
    fcmMessageByteLength(buildFcmMessage(task, nativeLongTokenDevice)) <= FCM_MESSAGE_MAX_BYTES,
    "حمولة native مع رمز طويل ضمن 4096 بايت",
  );

  const like = buildFcmMessage(
    outboxTask("notification", { type: "like", notification_id: "n-like", reference_id: "post-1" }),
    WEB_DEVICE,
  );
  const likeData = like.data as Record<string, string>;
  assertEqual(likeData.body, "أعجب بمنشورك", "الأنواع الأخرى لم تتغير");
  assertEqual(likeData.url, "/post/post-1", "وجهة الإعجاب لم تتغير");
});

Deno.test("مسار العامل: إشعار إداري ضمن حد FCM يرسل النص الكامل للويب وNative", async () => {
  const message = "إشعار عربي متعدد الأسطر\n" + "ا".repeat(120) + " 😀✅";
  const webToken = "secret-web-token-123";
  const nativeToken = "secret-native-token-456";
  const fake = createFake({
    devices: [
      { id: "device-web", token: webToken },
      {
        id: "device-native",
        token: nativeToken,
        platform: "android",
        metadata: { app: "aani-social", surface: "native" },
      },
    ],
    send: delivered,
  });
  fake.enqueue("outbox-admin-in-limit", "notification", {
    type: "admin_broadcast",
    notification_id: "notification-admin-in-limit",
    broadcast_title: "اني | Ani",
    broadcast_body: message,
  });

  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 10);
  assertEqual(summary.sent, 2, "Web وNative يرسلان ضمن الحد");
  assertEqual(fake.state.sendCalls.length, 2, "لا حذف لأي إرسال ضمن الحد");
  const webCall = fake.state.sendCalls.find(call => call.deviceId === "device-web");
  const nativeCall = fake.state.sendCalls.find(call => call.deviceId === "device-native");
  assert(webCall !== undefined && nativeCall !== undefined, "استدعاء لكل جهاز");
  assertEqual((webCall.message.data as Record<string, string>).body, message, "نص Web الكامل دون قص");
  assert(webCall.message.notification === undefined, "Web يبقى data-only");
  assertEqual((nativeCall.message.data as Record<string, string>).body, message, "نص Native الكامل دون قص");
  assertEqual(
    (nativeCall.message.notification as Record<string, string>).body,
    message,
    "نص notification الكامل للـNative",
  );
  const logs = JSON.stringify(fake.state.logs);
  assert(!logs.includes(message), "لا يسجّل نص الإشعار");
  assert(!logs.includes(webToken) && !logs.includes(nativeToken), "لا يسجّل رموز الأجهزة");
});

Deno.test("مسار العامل: رمز طويل يجعل حمولة إشعار الإدارة فوق 4096 فيمنع الإرسال نهائياً", async () => {
  const message = "رسالة إدارية";
  const fake = createFake({
    devices: [
      { id: "device-web", token: "w".repeat(4300) },
      {
        id: "device-native",
        token: "n".repeat(4300),
        platform: "android",
        metadata: { app: "aani-social", surface: "native" },
      },
    ],
    send: delivered,
  });
  fake.enqueue("outbox-admin-too-large", "notification", {
    type: "admin_broadcast",
    notification_id: "notification-admin-too-large",
    broadcast_title: "اني | Ani",
    broadcast_body: message,
  });

  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 10);
  assertEqual(summary.sent, 0, "لا إرسال عند تجاوز الحد");
  assertEqual(summary.failed, 2, "فشل الجهازان");
  assertEqual(fake.state.sendCalls.length, 0, "deps.send لا يُستدعى مطلقاً");
  assert(
    fake.state.deliveries.every(item => item.status === "failed" && item.lastError === "payload_too_large"),
    "فشل التسليم نهائي برمز payload_too_large",
  );
  assertEqual(fake.state.outboxCompletions[0].status, "failed", "المهمة فاشلة");
  assertEqual(fake.state.outboxCompletions[0].error, "payload_too_large", "سبب المهمة واضح");
  assertEqual(fake.state.outboxCompletions[0].retryDelaySeconds, 0, "بلا إعادة محاولة");
  assertEqual(fake.state.tasks[0].status, "failed", "لا تبقى المهمة pending");
  const logs = JSON.stringify(fake.state.logs);
  assert(!logs.includes(message), "لا يسجّل نص الإشعار");
  assert(!logs.includes("w".repeat(4300)) && !logs.includes("n".repeat(4300)), "لا يسجّل رموز الأجهزة");
});

Deno.test("حد FCM يطبق على admin_broadcast فقط: الإعجاب برمز طويل يبقى مرسلاً", async () => {
  const fake = createFake({
    devices: [{ id: "device-web", token: "l".repeat(4300) }],
    send: delivered,
  });
  fake.enqueue("outbox-like-long-token", "notification", {
    type: "like",
    notification_id: "notification-like-long-token",
    reference_id: "post-1",
  });
  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 10);
  assertEqual(summary.sent, 1, "الإشعار الاجتماعي لا يُمنع بسبب الحجم");
  assertEqual(fake.state.sendCalls.length, 1, "يُرسل رغم تجاوز 4096");
  assert(
    fcmMessageByteLength(fake.state.sendCalls[0].message) > FCM_MESSAGE_MAX_BYTES,
    "الحمولة الفعلية أكبر من 4096",
  );
  assertEqual(
    (fake.state.sendCalls[0].message.data as Record<string, string>).body,
    "أعجب بمنشورك",
    "نص الإعجاب لم يتغير",
  );
});

Deno.test("مسارات إرسال الخادم القديمة متقاعدة بلا FCM", async () => {
  const routes = await Deno.readTextFile(
    new URL("../../../../api-server/src/routes/pushNotifications.ts", import.meta.url),
  );
  assert(routes.includes("PUSH_ENDPOINT_RETIRED"), "the retired code is defined on the server");
  assert(!routes.includes("sendFcmMessage"), "the retired routes never send FCM");
  assert(!routes.includes("messages:send"), "no FCM endpoint is called");
  assert(!routes.includes("lib/fcm"), "the FCM helper is not imported");

  const app = await Deno.readTextFile(
    new URL("../../../../api-server/src/app.ts", import.meta.url),
  );
  assert(app.includes("handleRetiredPushEndpoint"), "the server registers the retired handler");
  assert(!app.includes("handlePushWebhook"), "the active webhook handler is gone");
  assert(!app.includes("endpoint is live"), "no path answers as a live webhook");
});
