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
  createWorkerRunId,
  fcmMessageByteLength,
  isWebPushRegistration,
  notificationDestination,
  runPushOutboxBatch,
  taskAgeMs,
  trustedAvatarUrl,
  type DeliveryCompletion,
  type DeliveryRow,
  type DeviceTokenRow,
  type DispatchAuthorization,
  type DispatchAuthorizationRequest,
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
  /** قفل العامل كما في aani_claim_notification_outbox: locked_by/locked_at. */
  lockedBy: string | null;
  lockedAt: number | null;
};

type FakeDelivery = DeliveryRow & {
  attempts: number;
  lastError: string | null;
  providerMessageId: string | null;
  sentAt: number | null;
  dispatchAuthorizedAt: number | null;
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
  /** الحسابات المخفية إدارياً كما تقرأها البوابة من الجداول. */
  hiddenUsers: Set<string>;
  /** حالة جلسات المكالمات: غياب المعرّف = جلسة نشطة. */
  endedCalls: Set<string>;
  /** نداءات بوابة التفويض كما وصلت إلى الخادم. */
  authorizeCalls: DispatchAuthorizationRequest[];
  /** نداءات تجهيز التسليمات. */
  ensureCalls: string[];
  /** هويات العامل كما وصلت إلى claim. */
  claimCalls: string[];
};

type FakeHooks = {
  afterClaim?: () => void | Promise<void>;
  beforeEnsure?: () => void | Promise<void>;
  afterEnsure?: () => void | Promise<void>;
  afterListPending?: () => void | Promise<void>;
  beforeAuthorize?: (request: DispatchAuthorizationRequest) => void | Promise<void>;
};

type FakeHarness = {
  state: FakeState;
  deps: PushOutboxDeps;
  enqueue: (id: string, eventType: string, payload?: Record<string, unknown>) => void;
  advanceSeconds: (seconds: number) => void;
  /** يحجب حساباً إدارياً: لا تفويض لأي مكالمة يكون طرفاً فيها. */
  hideUser: (userId: string) => void;
  /** يُنهي جلسة مكالمة كما تفعل معاملة الإخفاء. */
  endCall: (callId: string) => void;
  /**
   * إلغاء الخادم لمهام المكالمات التي يخصّ حساباً مخفياً: حالة failed، بلا
   * مالك للقفل، وتسليماته pending تصبح failed (كما في aani_admin_hide_account).
   */
  cancelCallTasksFor: (userId: string) => void;
  /** صف تسليم واحد أو تسليمات مهمة بأكملها كأن الخادم ألغاها. */
  cancelDelivery: (deliveryId: string) => void;
};

/** نافذة قفل العامل الفعلية (aani_claim_notification_outbox: دقيقتان). */
const LOCK_TTL_MS = 2 * 60 * 1000;

function createFake(options: {
  devices: Array<{
    id: string;
    token: string;
    platform?: string;
    provider?: string;
    metadata?: Record<string, unknown>;
  }>;
  send: (device: DeviceTokenRow) => SendOutcome;
  /** يجاوز سلوك البوابة الافتراضي (محاكاة خطأ شبكة أو رد غير مفهوم). */
  authorize?: (
    request: DispatchAuthorizationRequest,
  ) => DispatchAuthorization | Promise<DispatchAuthorization>;
  hooks?: FakeHooks;
}): FakeHarness {
  const hooks = options.hooks || {};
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
    hiddenUsers: new Set<string>(),
    endedCalls: new Set<string>(),
    authorizeCalls: [],
    ensureCalls: [],
    claimCalls: [],
  };

  const pendingOf = (outboxId: string): FakeDelivery[] =>
    state.deliveries.filter(item => item.outbox_id === outboxId);

  const taskOf = (outboxId: string): FakeTask | undefined =>
    state.tasks.find(item => item.id === outboxId);

  /** هل قفل العامل صالح الآن (كما تفحصه الدوال في القاعدة)؟ */
  const lockIsValid = (task: FakeTask): boolean =>
    task.status === "claimed"
    && Boolean(task.lockedBy)
    && task.lockedAt !== null
    && state.now - task.lockedAt < LOCK_TTL_MS;

  const cancelTask = (task: FakeTask): void => {
    task.status = "failed";
    task.lockedBy = null;
    task.lockedAt = null;
    for (const delivery of state.deliveries) {
      if (delivery.outbox_id !== task.id || delivery.status !== "pending") continue;
      delivery.status = "failed";
      delivery.lastError = "hidden_account";
      delivery.dispatchAuthorizedAt = null;
    }
  };

  const deps: PushOutboxDeps = {
    async claim(worker, limit): Promise<OutboxTask[]> {
      state.claimCalls.push(worker);
      // كما في aani_claim_notification_outbox: المهام pending، والمهام processing
      // التي انتهت نافذة قفلها تُعاد حجزها لعامل آخر (locked_by يتغيّر).
      const claimable = state.tasks
        .filter(task => (task.status === "pending" && task.availableAt <= state.now)
          || (task.status === "claimed"
            && task.lockedAt !== null
            && state.now - task.lockedAt >= LOCK_TTL_MS))
        .slice(0, Math.max(0, limit));
      for (const task of claimable) {
        task.status = "claimed";
        task.attempts += 1;
        task.lockedBy = worker;
        task.lockedAt = state.now;
      }
      await hooks.afterClaim?.();
      return claimable.map(task => ({
        id: task.id,
        recipient_user_id: task.recipient_user_id,
        event_type: task.event_type,
        payload: task.payload,
        attempts: task.attempts,
      }));
    },
    async ensureDeliveries(outboxId): Promise<DeliveryRow[]> {
      await hooks.beforeEnsure?.();
      state.ensureCalls.push(outboxId);
      const task = taskOf(outboxId);
      // لا إنشاء إلا لمهمة ما زالت processing بقفل عامل صالح (كما في القاعدة).
      if (task && lockIsValid(task)) {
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
            dispatchAuthorizedAt: null,
          });
        }
      }
      await hooks.afterEnsure?.();
      return pendingOf(outboxId);
    },
    async listPendingDeliveries(outboxId): Promise<DeliveryRow[]> {
      const pending = pendingOf(outboxId)
        .filter(item => item.status === "pending")
        .map(item => ({
          id: item.id,
          outbox_id: item.outbox_id,
          device_token_id: item.device_token_id,
          status: item.status,
        }));
      await hooks.afterListPending?.();
      return pending;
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
    async authorizeDispatch(request): Promise<DispatchAuthorization> {
      state.authorizeCalls.push(request);
      await hooks.beforeAuthorize?.(request);
      const task = taskOf(request.outboxId);
      if (!task) return { allowed: false, reason: "task_not_found" };
      if (task.status !== "claimed") {
        return { allowed: false, reason: "task_not_processing" };
      }
      if (task.lockedBy !== request.worker) return { allowed: false, reason: "worker_mismatch" };
      if (!lockIsValid(task)) return { allowed: false, reason: "lock_expired" };
      const delivery = state.deliveries.find(item => item.id === request.deliveryId);
      if (!delivery) return { allowed: false, reason: "delivery_not_found" };
      if (delivery.outbox_id !== task.id) return { allowed: false, reason: "delivery_not_for_task" };
      if (delivery.status !== "pending") return { allowed: false, reason: "delivery_not_pending" };
      const device = state.devices.find(item => item.id === delivery.device_token_id);
      if (!device) return { allowed: false, reason: "device_missing" };
      if (device.revoked) return { allowed: false, reason: "device_revoked" };
      if (task.event_type === "call") {
        const senderId = String(task.payload.sender_id || "");
        const recipientId = String(task.payload.recipient_id || "");
        if (state.hiddenUsers.has(senderId) || state.hiddenUsers.has(recipientId)) {
          return { allowed: false, reason: "party_hidden" };
        }
        const callId = String(task.payload.call_id || "");
        if (!callId) return { allowed: false, reason: "call_missing" };
        if (state.endedCalls.has(callId)) return { allowed: false, reason: "call_not_active" };
      }
      if (options.authorize) {
        const result = await options.authorize(request);
        if (!result || result.allowed !== true) {
          return { allowed: false, reason: result?.reason || "dispatch_authorization_failed" };
        }
      }
      if (delivery.dispatchAuthorizedAt !== null
        && state.now - delivery.dispatchAuthorizedAt < LOCK_TTL_MS) {
        return { allowed: false, reason: "already_dispatched" };
      }
      delivery.dispatchAuthorizedAt = state.now;
      return { allowed: true, reason: "" };
    },
    async send(device, message): Promise<SendOutcome> {
      state.sendCalls.push({ deviceId: device.id, message });
      return options.send(device);
    },
    async completeDelivery(completion): Promise<void> {
      state.deliveryCompletions.push(completion);
      const delivery = state.deliveries.find(item => item.id === completion.id);
      if (!delivery) return;
      const task = taskOf(delivery.outbox_id);
      // كما في القاعدة: لا إنهاء لصف لم يعد pending، ولا لمهمة ليست processing،
      // ولا لعامل لا يملك القفل الحالي الصالح، ولا لإرسال فعلي بلا تفويض سابق.
      if (delivery.status !== "pending") return;
      if (!task || !lockIsValid(task)) return;
      if (task.lockedBy !== completion.worker) return;
      const deviceMissingSkip = completion.status === "skipped" && completion.error === "device_missing";
      if (!deviceMissingSkip && delivery.dispatchAuthorizedAt === null) return;
      delivery.status = completion.status;
      delivery.attempts += 1;
      delivery.lastError = completion.status === "sent" ? null : completion.error || null;
      delivery.providerMessageId = completion.providerMessageId || delivery.providerMessageId;
      delivery.sentAt = completion.status === "sent" ? state.now : null;
      // العودة إلى pending تُصفّر علامة التفويض كما في القاعدة.
      if (completion.status === "pending") delivery.dispatchAuthorizedAt = null;
      if (completion.revokeToken) {
        const device = state.devices.find(item => item.id === delivery.device_token_id);
        if (device) device.revoked = true;
      }
    },
    async completeOutbox(completion): Promise<void> {
      state.outboxCompletions.push(completion);
      const task = state.tasks.find(item => item.id === completion.id);
      if (!task) return;
      // كما في القاعدة: لا إنهاء لمهمة لم تعد processing أو فقدت قفل عاملها.
      if (!lockIsValid(task)) return;
      if (task.lockedBy !== completion.worker) return;
      if (completion.status === "sent") {
        task.status = "sent";
        task.lockedBy = null;
        task.lockedAt = null;
        return;
      }
      if ((completion.retryDelaySeconds || 0) > 0) {
        task.status = "pending";
        task.lockedBy = null;
        task.lockedAt = null;
        task.availableAt = state.now + (completion.retryDelaySeconds || 0) * 1000;
        return;
      }
      task.status = "failed";
      task.lockedBy = null;
      task.lockedAt = null;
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
        lockedBy: null,
        lockedAt: null,
      });
    },
    advanceSeconds(seconds) {
      state.now += seconds * 1000;
    },
    hideUser(userId) {
      state.hiddenUsers.add(userId);
    },
    endCall(callId) {
      state.endedCalls.add(callId);
    },
    cancelCallTasksFor(userId) {
      for (const task of state.tasks) {
        if (task.event_type !== "call") continue;
        const senderId = String(task.payload.sender_id || "");
        const recipientId = String(task.payload.recipient_id || "");
        if (senderId === userId || recipientId === userId) cancelTask(task);
      }
    },
    cancelDelivery(deliveryId) {
      const delivery = state.deliveries.find(item => item.id === deliveryId);
      if (!delivery) return;
      delivery.status = "failed";
      delivery.lastError = "hidden_account";
      delivery.dispatchAuthorizedAt = null;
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

// ============================================================================
// 3) بوابة التفويض الخادمية وسباق الإخفاء مع Push المكالمات
// ============================================================================

const CALL_PAYLOAD = {
  type: "call",
  call_id: "call-race-1",
  sender_id: "user-caller",
  recipient_id: RECIPIENT,
  mode: "audio",
};
const CALL_TOKEN = "fcm-token-web-call";

function callFake(
  options: {
    authorize?: (
      request: DispatchAuthorizationRequest,
    ) => DispatchAuthorization | Promise<DispatchAuthorization>;
    hooks?: FakeHooks;
    token?: string;
  } = {},
): FakeHarness {
  return createFake({
    devices: [{ id: "device-web", token: options.token || CALL_TOKEN }],
    send: delivered,
    authorize: options.authorize,
    hooks: options.hooks,
  });
}

Deno.test("إخفاء الحساب بعد الحجز وقبل ensure: لا تسليمات ولا إرسال", async () => {
  let fake: FakeHarness;
  fake = callFake({
    hooks: {
      beforeEnsure: () => {
        fake.hideUser("user-caller");
        fake.endCall("call-race-1");
        fake.cancelCallTasksFor("user-caller");
      },
    },
  });
  fake.enqueue("outbox-call-1", "call", CALL_PAYLOAD);

  await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(fake.state.ensureCalls.length, 1, "ensure ran once");
  assertEqual(fake.state.deliveries.length, 0, "no delivery row is created for a cancelled task");
  assertEqual(fake.state.sendCalls.length, 0, "no FCM send happened");
  assertEqual(fake.state.tasks[0].status, "failed", "the cancellation stands; the worker cannot revive it");
  assert(
    fake.state.deliveryCompletions.length === 0,
    "no delivery completion is attempted for a cancelled task",
  );
});

Deno.test("ensure قبل الإخفاء ثم إخفاء قبل قراءة pending: لا إرسال", async () => {
  let fake: FakeHarness;
  fake = callFake({
    hooks: {
      afterEnsure: () => {
        fake.hideUser("user-caller");
        fake.cancelCallTasksFor("user-caller");
      },
    },
  });
  fake.enqueue("outbox-call-2", "call", CALL_PAYLOAD);

  await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(fake.state.deliveries.length, 1, "the delivery existed before the hide");
  assertEqual(fake.state.deliveries[0].status, "failed", "the hide cancels the pending delivery");
  assertEqual(fake.state.sendCalls.length, 0, "the old pending list must not reach FCM");
  assertEqual(fake.state.authorizeCalls.length, 0, "nothing was left pending to authorize");
});

Deno.test("قائمة pending قديمة ثم إخفاء ثم بوابة التفويض: ترفض البوابة ولا إرسال", async () => {
  let fake: FakeHarness;
  fake = callFake({
    hooks: {
      afterListPending: () => {
        fake.hideUser("user-caller");
        fake.endCall("call-race-1");
        fake.cancelCallTasksFor("user-caller");
      },
    },
  });
  fake.enqueue("outbox-call-3", "call", CALL_PAYLOAD);

  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(fake.state.authorizeCalls.length, 1, "the gateway is called for the stale pending row");
  assertEqual(fake.state.sendCalls.length, 0, "a denied row is never sent");
  assertEqual(summary.sent, 0, "the batch reports no send");
  assertEqual(summary.completed, 0, "a denied task is not completed by the old worker");
  assertEqual(fake.state.outboxCompletions.length, 0, "no completion that could revive the cancelled task");
  assertEqual(fake.state.tasks[0].status, "failed", "the database state decided by the hide stands");
  const denial = fake.state.logs.find(entry => entry.event === "dispatch_denied");
  assert(denial !== undefined, "the denial is logged with a safe reason");
  assertEqual(denial?.reason, "task_not_processing", "the reason is a short code, not account data");
});

Deno.test("فشل بوابة التفويض بخطأ شبكة أو رد غير صالح = رفض لا سماح", async () => {
  const throwing = callFake({
    authorize: () => {
      throw new Error("network down");
    },
  });
  throwing.enqueue("outbox-call-4", "call", CALL_PAYLOAD);
  await runPushOutboxBatch(throwing.deps, "worker-1", 10);
  assertEqual(throwing.state.sendCalls.length, 0, "a throwing gateway never allows a send");
  assertEqual(throwing.state.tasks[0].status, "claimed", "the task stays for a safe retry");
  assertEqual(throwing.state.outboxCompletions.length, 0, "no completion without authorization");

  const malformed = callFake({
    authorize: () => ({ allowed: false, reason: "dispatch_invalid_response" }),
  });
  malformed.enqueue("outbox-call-5", "call", CALL_PAYLOAD);
  await runPushOutboxBatch(malformed.deps, "worker-1", 10);
  assertEqual(malformed.state.sendCalls.length, 0, "an invalid gateway response is a denial");
  const denial = malformed.state.logs.find(entry => entry.event === "dispatch_denied");
  assertEqual(denial?.reason, "dispatch_invalid_response", "the safe reason is logged");
});

Deno.test("إخفاء المتصل يمنع إرسال مكالمة جديدة", async () => {
  const fake = callFake();
  fake.enqueue("outbox-call-caller-hidden", "call", CALL_PAYLOAD);
  fake.hideUser("user-caller");

  await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(fake.state.sendCalls.length, 0, "no push for a hidden caller");
  const denial = fake.state.logs.find(entry => entry.event === "dispatch_denied");
  assertEqual(denial?.reason, "party_hidden", "the gateway names the hidden party rule");
});

Deno.test("إخفاء المستلم يمنع إرسال مكالمة جديدة", async () => {
  const fake = callFake();
  fake.enqueue("outbox-call-recipient-hidden", "call", CALL_PAYLOAD);
  fake.hideUser(RECIPIENT);

  await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(fake.state.sendCalls.length, 0, "no push for a hidden recipient");
  assertEqual(fake.state.deliveries[0].status, "pending", "the delivery is untouched");
});

Deno.test("جلسة مكالمة انتهت قبل التفويض لا ترسل Push", async () => {
  const fake = callFake();
  fake.enqueue("outbox-call-ended", "call", CALL_PAYLOAD);
  fake.endCall("call-race-1");

  await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(fake.state.sendCalls.length, 0, "an ended session is never pushed");
  const denial = fake.state.logs.find(entry => entry.event === "dispatch_denied");
  assertEqual(denial?.reason, "call_not_active", "the gateway reports the inactive session");
});

Deno.test("مكالمة صالحة بين حسابين غير مخفيين تستمر في الإرسال", async () => {
  const fake = callFake();
  fake.enqueue("outbox-call-valid", "call", CALL_PAYLOAD);

  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(summary.sent, 1, "a valid call is sent once");
  assertEqual(fake.state.sendCalls.length, 1, "exactly one FCM send");
  assertEqual(fake.state.authorizeCalls.length, 1, "the gateway authorized the row");
  assertEqual(fake.state.deliveries[0].status, "sent", "the delivery is sent");
  assertEqual(fake.state.tasks[0].status, "sent", "the task is completed");
  const data = fake.state.sendCalls[0].message.data as Record<string, string>;
  assertEqual(data.call_id, "call-race-1", "the payload is unchanged");
});

Deno.test("إشعار عادي غير متعلق بالمكالمات يظل يعمل عبر البوابة", async () => {
  const fake = callFake();
  fake.enqueue("outbox-notif-1", "notification", {
    type: "follow",
    notification_id: "notification-1",
    actor_id: "user-a",
  });

  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(summary.sent, 1, "a normal notification is sent");
  assertEqual(fake.state.authorizeCalls.length, 1, "normal notifications also pass the gateway");
  assertEqual(fake.state.sendCalls.length, 1, "one send");
  assertEqual(
    (fake.state.sendCalls[0].message.data as Record<string, string>).body,
    "بدأ بمتابعتك",
    "the action text is unchanged",
  );
});

Deno.test("إشعار إدارة عام يظل يعمل عبر البوابة", async () => {
  const fake = callFake();
  fake.enqueue("outbox-broadcast-1", "admin_broadcast", {
    type: "admin_broadcast",
    notification_id: "broadcast-1",
    broadcast_title: "إعلان",
    broadcast_body: "نص الإعلان الكامل",
  });

  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(summary.sent, 1, "an admin broadcast is sent");
  assertEqual(fake.state.authorizeCalls.length, 1, "the broadcast passed the gateway");
  const data = fake.state.sendCalls[0].message.data as Record<string, string>;
  assertEqual(data.body, "نص الإعلان الكامل", "the full broadcast text travels unchanged");
});

Deno.test("إخفاء حساب لا يلغي إشعارات عادية لمستخدمين آخرين", async () => {
  let fake: FakeHarness;
  fake = callFake({
    hooks: {
      afterClaim: () => {
        // الإخفاء حدث بعد حجز الدفعة: يُلغي مهام المكالمات فقط.
        fake.hideUser("user-caller");
        fake.endCall("call-race-1");
        fake.cancelCallTasksFor("user-caller");
      },
    },
  });
  fake.enqueue("outbox-call-mixed", "call", CALL_PAYLOAD);
  fake.enqueue("outbox-notif-mixed", "notification", {
    type: "follow",
    notification_id: "notification-mixed",
    actor_id: "user-b",
  });

  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 1);

  assertEqual(fake.state.authorizeCalls.length, 0, "the cancelled call task is not authorized");

  // إعادة تشغيل الدفعة لباقي المهام: الإشعار العادي لا يتأثر بالإخفاء.
  fake.advanceSeconds(0);
  const second = await runPushOutboxBatch(fake.deps, "worker-2", 10);

  assert(summary.claimed === 1 && second.claimed === 1, "each task is claimed once");
  assertEqual(fake.state.sendCalls.length, 1, "only the normal notification is sent");
  assertEqual(fake.state.deliveries.filter(item => item.outbox_id === "outbox-call-mixed").length, 0,
    "the hidden call gets no delivery");
  const notifDelivery = fake.state.deliveries.find(item => item.outbox_id === "outbox-notif-mixed");
  assertEqual(notifDelivery?.status, "sent", "the other user's notification is delivered");
  assertEqual(
    fake.state.tasks.find(task => task.id === "outbox-notif-mixed")?.status,
    "sent",
    "the other user's task completes",
  );
});

Deno.test("استدعاء complete قديم لا يعيد صفاً ألغاه الخادم إلى sent", async () => {
  let fake: FakeHarness;
  let deliveryId = "";
  fake = callFake({
    hooks: {
      afterListPending: () => {
        const delivery = fake.state.deliveries[0];
        deliveryId = delivery.id;
        fake.cancelDelivery(delivery.id);
      },
    },
  });
  fake.enqueue("outbox-call-cancelled", "call", CALL_PAYLOAD);

  await runPushOutboxBatch(fake.deps, "worker-1", 10);
  assertEqual(fake.state.sendCalls.length, 0, "the cancelled delivery was not sent");

  // عامل قديم يحاول إنهاء الصف الذي ألغاه الخادم.
  await fake.deps.completeDelivery({ id: deliveryId, worker: "worker-1", status: "sent" });
  await fake.deps.completeDelivery({ id: deliveryId, worker: "worker-1", status: "pending" });

  assertEqual(fake.state.deliveries[0].status, "failed", "the cancelled delivery stays failed");
  assertEqual(fake.state.deliveries[0].lastError, "hidden_account", "the cancellation reason stays");
});

Deno.test("استدعاء complete قديم لا يعيد مهمة ألغيت إلى sent أو pending", async () => {
  let fake: FakeHarness;
  fake = callFake({
    hooks: {
      afterListPending: () => {
        fake.hideUser("user-caller");
        fake.cancelCallTasksFor("user-caller");
      },
    },
  });
  fake.enqueue("outbox-call-cancelled-task", "call", CALL_PAYLOAD);

  await runPushOutboxBatch(fake.deps, "worker-1", 10);

  await fake.deps.completeOutbox({ id: "outbox-call-cancelled-task", status: "sent", worker: "worker-1" });
  await fake.deps.completeOutbox({
    id: "outbox-call-cancelled-task",
    status: "failed",
    worker: "worker-1",
    retryDelaySeconds: 60,
  });

  assertEqual(fake.state.tasks[0].status, "failed", "the cancelled task never returns to sent or pending");
  assertEqual(fake.state.sendCalls.length, 0, "no send happened");
});

Deno.test("عامل فقد القفل لا يستطيع الإرسال ولا الإكمال", async () => {
  let fake: FakeHarness;
  fake = callFake({
    hooks: {
      afterClaim: () => {
        // عامل آخر استولى على المهمة بعد انتهاء القفل.
        fake.state.tasks[0].lockedBy = "worker-2";
      },
    },
  });
  fake.enqueue("outbox-call-lost-lock", "call", CALL_PAYLOAD);

  const summary = await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(fake.state.authorizeCalls.length, 1, "the gateway is still consulted");
  assertEqual(fake.state.sendCalls.length, 0, "a worker without the lock never sends");
  assertEqual(summary.completed, 0, "and never completes the task");
  const denial = fake.state.logs.find(entry => entry.event === "dispatch_denied");
  assertEqual(denial?.reason, "worker_mismatch", "the gateway names the lost lock");
  assertEqual(fake.state.tasks[0].lockedBy, "worker-2", "the new owner keeps the lock");
});

Deno.test("عامل آخر استولى على المهمة لا يتأثر بمحاولة العامل القديم", async () => {
  let fake: FakeHarness;
  fake = callFake({
    hooks: {
      afterClaim: () => {
        fake.state.tasks[0].lockedBy = "worker-2";
      },
    },
  });
  fake.enqueue("outbox-call-new-owner", "call", CALL_PAYLOAD);

  await runPushOutboxBatch(fake.deps, "worker-1", 10);
  await fake.deps.completeOutbox({ id: "outbox-call-new-owner", status: "sent", worker: "worker-1" });
  assertEqual(fake.state.tasks[0].status, "claimed", "the stale worker cannot finish the new owner's task");

  await fake.deps.completeOutbox({ id: "outbox-call-new-owner", status: "sent", worker: "worker-2" });
  assertEqual(fake.state.tasks[0].status, "sent", "the current owner can still finish it");
});

Deno.test("فشل إرسال عادي قابل لإعادة المحاولة يظل يعمل وفق backoff", async () => {
  let outcome: SendOutcome = { ok: false, status: 503, retryable: true, error: "transient" };
  const fake = createFake({
    devices: [{ id: "device-web", token: MESSAGE_TOKEN }],
    send: () => outcome,
  });
  fake.enqueue("outbox-retry", "notification", { type: "like", notification_id: "notification-retry" });

  const first = await runPushOutboxBatch(fake.deps, "worker-1", 10);
  assertEqual(first.failed, 1, "the transient failure is counted");
  assertEqual(fake.state.deliveries[0].status, "pending", "the delivery stays retryable");
  assertEqual(fake.state.outboxCompletions[0].retryDelaySeconds, backoffSeconds(1), "the backoff is unchanged");
  assertEqual(fake.state.tasks[0].status, "pending", "the task waits for the delay");

  outcome = { ok: true, status: 200, providerMessageId: "projects/aani-social/messages/retry" };
  fake.advanceSeconds(backoffSeconds(1));
  const second = await runPushOutboxBatch(fake.deps, "worker-2", 10);
  assertEqual(second.sent, 1, "the retry reaches the device");
  assertEqual(fake.state.sendCalls.length, 2, "one send per attempt, no duplicates");
  assertEqual(fake.state.authorizeCalls.length, 2, "each attempt is authorized once");
  assertEqual(fake.state.tasks[0].status, "sent", "the retry completion works as before");
});

Deno.test("لا مضاعفة إرسال نتيجة إعادة محاولة أو تفويض متزامن", async () => {
  const fake = createFake({
    devices: [{ id: "device-web", token: MESSAGE_TOKEN }, { id: "device-android", token: "fcm-token-android" }],
    send: delivered,
  });
  fake.enqueue("outbox-two-devices", "message", { message_id: "message-2", sender_id: "user-a" });

  await runPushOutboxBatch(fake.deps, "worker-1", 10);

  assertEqual(fake.state.sendCalls.length, 2, "one send per device");
  assertEqual(fake.state.authorizeCalls.length, 2, "one authorization per delivery row");
  assertEqual(new Set(fake.state.authorizeCalls.map(call => call.deliveryId)).size, 2,
    "each delivery is authorized on its own");

  // إعادة تشغيل العامل لا ترسل ثانية (المهمة أُنهيت).
  const again = await runPushOutboxBatch(fake.deps, "worker-2", 10);
  assertEqual(again.claimed, 0, "a finished task is not claimed again");
  assertEqual(fake.state.sendCalls.length, 2, "no duplicate send on re-run");

  // تفويض متزامن لصف أُرسل: البوابة ترفضه.
  const stale = fake.state.deliveries[0];
  const verdict = await fake.deps.authorizeDispatch({
    outboxId: "outbox-two-devices",
    deliveryId: stale.id,
    worker: "worker-2",
  });
  assertEqual(verdict.allowed, false, "a stale concurrent authorization is refused");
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

// ============================================================================
// 4) هوية تشغيل العامل الفريدة وملكية القفل عند الإنهاء
// ============================================================================

Deno.test("هوية تشغيل العامل: بادئة + UUID فريد، وترفض الفارغ وغير الصالح", () => {
  const fixed = createWorkerRunId(
    "push-outbox-edge",
    () => "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
  );
  assertEqual(
    fixed,
    "push-outbox-edge:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    "the identity is the prefix plus the run UUID",
  );
  assert(
    createWorkerRunId("push-outbox-edge") !== createWorkerRunId("push-outbox-edge"),
    "two runs with the same prefix get different identities",
  );

  let threw = false;
  try {
    createWorkerRunId("push-outbox-edge", () => {
      throw new Error("no randomness");
    });
  } catch {
    threw = true;
  }
  assert(threw, "a failed UUID generation surfaces instead of reusing a name");

  for (const [prefix, generator] of [
    ["", () => "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"],
    ["   ", () => "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"],
    ["push-outbox-edge", () => "not-a-uuid"],
    ["push-outbox-edge", () => ""],
  ] as const) {
    let invalid = false;
    try {
      createWorkerRunId(prefix, generator);
    } catch {
      invalid = true;
    }
    assert(invalid, "an empty prefix or an invalid UUID is rejected");
  }
});

Deno.test("عامل قديم بعد إعادة حجز المهمة لا ينهي تسليم المالك الجديد", async () => {
  const fake = callFake();
  fake.enqueue("outbox-call-reclaim", "call", CALL_PAYLOAD);
  const workerA = "push-outbox-edge:11111111-1111-4111-8111-111111111111";
  const workerB = "push-outbox-edge:22222222-2222-4222-8222-222222222222";

  const claimedA = await fake.deps.claim(workerA, 10);
  assertEqual(claimedA.length, 1, "run A claims the task under its own identity");
  assertEqual(fake.state.tasks[0].lockedBy, workerA, "the lock records run A's identity");
  const deliveries = await fake.deps.ensureDeliveries("outbox-call-reclaim");
  const deliveryId = deliveries[0].id;
  const authA = await fake.deps.authorizeDispatch({
    outboxId: "outbox-call-reclaim",
    deliveryId,
    worker: workerA,
  });
  assertEqual(authA.allowed, true, "run A is authorized before its lock expires");

  // نافذة القفل تنتهي فيعيد التشغيل B (بادئة واحدة، UUID آخر) الحجز.
  fake.advanceSeconds(121);
  const claimedB = await fake.deps.claim(workerB, 10);
  assertEqual(claimedB.length, 1, "run B re-claims the expired task");
  assertEqual(fake.state.tasks[0].status, "claimed", "the task stays processing");
  assertEqual(fake.state.tasks[0].lockedBy, workerB, "run B now owns the lock");

  // العامل القديم A يحاول الإنهاء: القفل صالح لكنه ليس مالكه.
  await fake.deps.completeDelivery({
    id: deliveryId,
    worker: workerA,
    status: "sent",
    providerMessageId: "projects/x/messages/old",
  });
  const delivery = fake.state.deliveries[0];
  assertEqual(delivery.status, "pending", "run A must not change the delivery status");
  assertEqual(delivery.attempts, 0, "run A must not touch the attempts");
  assertEqual(delivery.sentAt, null, "run A must not mark the delivery as sent");
  assertEqual(delivery.providerMessageId, null, "run A must not write a provider id");

  // المالك B يفاوض ويكمل وحده.
  const authB = await fake.deps.authorizeDispatch({
    outboxId: "outbox-call-reclaim",
    deliveryId,
    worker: workerB,
  });
  assertEqual(authB.allowed, true, "run B is authorized as the current lock owner");
  await fake.deps.completeDelivery({
    id: deliveryId,
    worker: workerB,
    status: "sent",
    providerMessageId: "projects/x/messages/new",
  });
  assertEqual(delivery.status, "sent", "run B completes the delivery");
  assertEqual(delivery.attempts, 1, "the completion is counted once");
  assertEqual(delivery.providerMessageId, "projects/x/messages/new", "run B writes its provider id");
});

Deno.test("قفل صالح مملوك لعامل آخر وقفل منتهٍ يرفضان إنهاء التسليم", async () => {
  const fake = callFake();
  fake.enqueue("outbox-call-owner-check", "call", CALL_PAYLOAD);
  const owner = "push-outbox-edge:33333333-3333-4333-8333-333333333333";
  const other = "push-outbox-edge:44444444-4444-4444-8444-444444444444";
  await fake.deps.claim(owner, 10);
  const deliveries = await fake.deps.ensureDeliveries("outbox-call-owner-check");
  const deliveryId = deliveries[0].id;
  const auth = await fake.deps.authorizeDispatch({
    outboxId: "outbox-call-owner-check",
    deliveryId,
    worker: owner,
  });
  assertEqual(auth.allowed, true, "the owner is authorized while the lock is valid");

  // القفل صالح زمنياً لكنه مملوك لعامل آخر.
  assertEqual(fake.state.tasks[0].lockedBy, owner, "the lock belongs to the owner");
  await fake.deps.completeDelivery({ id: deliveryId, worker: other, status: "sent" });
  const delivery = fake.state.deliveries[0];
  assertEqual(delivery.status, "pending", "a foreign worker cannot complete a valid lock");
  assertEqual(delivery.attempts, 0, "the delivery stays untouched");

  // القفل نفسه صار منتهياً: المالك القديم أيضاً لا ينهي.
  fake.advanceSeconds(125);
  await fake.deps.completeDelivery({ id: deliveryId, worker: owner, status: "sent" });
  assertEqual(delivery.status, "pending", "an expired lock cannot complete the delivery");
  assertEqual(delivery.attempts, 0, "the expired completion leaves the delivery untouched");
});

Deno.test("device_missing skip: يكتمل بلا تفويض للمالك فقط", async () => {
  const fake = callFake();
  fake.enqueue("outbox-call-missing-device", "call", CALL_PAYLOAD);
  const owner = "push-outbox-edge:55555555-5555-4555-8555-555555555555";
  const stale = "push-outbox-edge:66666666-6666-4666-8666-666666666666";
  await fake.deps.claim(owner, 10);
  const deliveries = await fake.deps.ensureDeliveries("outbox-call-missing-device");
  const deliveryId = deliveries[0].id;
  const delivery = fake.state.deliveries[0];
  assertEqual(delivery.dispatchAuthorizedAt, null, "no dispatch authorization was issued");

  // عامل أجنبي لا ينهي ولا يغيّر الصف.
  await fake.deps.completeDelivery({
    id: deliveryId,
    worker: stale,
    status: "skipped",
    error: "device_missing",
  });
  assertEqual(delivery.status, "pending", "a foreign worker cannot skip the delivery");
  assertEqual(delivery.attempts, 0, "the refused skip leaves the delivery untouched");

  // المالك بقفل صالح ينهي skipped/device_missing بلا علامة تفويض.
  await fake.deps.completeDelivery({
    id: deliveryId,
    worker: owner,
    status: "skipped",
    error: "device_missing",
  });
  assertEqual(delivery.status, "skipped", "the owner completes the device_missing skip");
  assertEqual(delivery.lastError, "device_missing", "the skip reason is recorded");
  assertEqual(delivery.attempts, 1, "the skip is counted once");

  // سبب skipped آخر (invalid_token) يظل مشروطاً بالتفويض.
  const second = callFake();
  second.enqueue("outbox-call-invalid-token", "call", CALL_PAYLOAD);
  await second.deps.claim(owner, 10);
  const secondDelivery = (await second.deps.ensureDeliveries("outbox-call-invalid-token"))[0];
  await second.deps.completeDelivery({
    id: secondDelivery.id,
    worker: owner,
    status: "skipped",
    error: "invalid_token",
  });
  assertEqual(
    second.state.deliveries[0].status,
    "pending",
    "a skipped invalid_token needs a prior dispatch authorization",
  );
  const secondAuth = await second.deps.authorizeDispatch({
    outboxId: "outbox-call-invalid-token",
    deliveryId: secondDelivery.id,
    worker: owner,
  });
  assertEqual(secondAuth.allowed, true, "the owner is authorized");
  await second.deps.completeDelivery({
    id: secondDelivery.id,
    worker: owner,
    status: "skipped",
    error: "invalid_token",
  });
  assertEqual(second.state.deliveries[0].status, "skipped", "the authorized invalid_token skip completes");
});

Deno.test("تشغيلان HTTP متزامنان بالبادئة نفسها لهما هويتان فريدتان ثابتتان في كل نداءاتهما", async () => {
  const first = callFake();
  const second = callFake();
  first.enqueue("outbox-handler-run-1", "call", CALL_PAYLOAD);
  second.enqueue("outbox-handler-run-2", "call", CALL_PAYLOAD);
  const options = { secret: "worker-secret", worker: "push-outbox-edge", limit: 10 };
  const firstHandler = createPushOutboxHandler(first.deps, options);
  const secondHandler = createPushOutboxHandler(second.deps, options);
  const request = () => new Request("https://edge.test/push-outbox", {
    method: "POST",
    headers: {
      "x-push-worker-secret": "worker-secret",
      // اسم عامل يرسله العميل لا يُستعمل: الهوية تولّدها الدالة وحدها.
      "x-push-worker-name": "attacker-chosen-worker",
    },
  });

  const [firstResponse, secondResponse] = await Promise.all([firstHandler(request()), secondHandler(request())]);
  assertEqual(firstResponse.status, 200, "the first run succeeds");
  assertEqual(secondResponse.status, 200, "the second run succeeds");

  const identityOf = (fake: FakeHarness): string => {
    assertEqual(fake.state.claimCalls.length, 1, "one claim per run");
    assertEqual(fake.state.authorizeCalls.length, 1, "one authorization per run");
    assertEqual(fake.state.deliveryCompletions.length, 1, "one delivery completion per run");
    assertEqual(fake.state.outboxCompletions.length, 1, "one outbox completion per run");
    const claimed = fake.state.claimCalls[0];
    assertEqual(fake.state.authorizeCalls[0].worker, claimed, "authorization uses the claiming identity");
    assertEqual(
      fake.state.deliveryCompletions[0].worker,
      claimed,
      "the delivery completion uses the claiming identity",
    );
    assertEqual(fake.state.outboxCompletions[0].worker, claimed, "the outbox completion uses the claiming identity");
    assert(/^push-outbox-edge:[0-9a-f-]{36}$/i.test(claimed), `the identity is prefix + UUID, got ${claimed}`);
    assert(!claimed.includes("attacker"), "the client-chosen worker name is ignored");
    assertEqual(fake.state.deliveries[0].status, "sent", "the run completes its own delivery");
    return claimed;
  };

  const firstIdentity = identityOf(first);
  const secondIdentity = identityOf(second);
  assert(firstIdentity !== secondIdentity, "two concurrent runs with the same prefix get different identities");
  assertEqual(first.state.tasks[0].status, "sent", "the first run completes its task");
  assertEqual(second.state.tasks[0].status, "sent", "the second run completes its task");
});

Deno.test("تعذّر إنشاء هوية العامل الفريدة يوقف الطلب بلا حجز أي مهمة", async () => {
  const fake = callFake();
  fake.enqueue("outbox-handler-no-identity", "call", CALL_PAYLOAD);
  // بادئة فارغة = هوية غير صالحة: لا claim ولا تفويض ولا إرسال.
  const handler = createPushOutboxHandler(fake.deps, { secret: "worker-secret", worker: "", limit: 10 });
  const response = await handler(new Request("https://edge.test/push-outbox", {
    method: "POST",
    headers: { "x-push-worker-secret": "worker-secret" },
  }));
  assertEqual(response.status, 503, "the request fails closed when no identity can be built");
  assertEqual(fake.state.claimCalls.length, 0, "no task is claimed without a unique worker identity");
  assertEqual(fake.state.authorizeCalls.length, 0, "nothing is authorized");
  assertEqual(fake.state.sendCalls.length, 0, "nothing is sent");
  assertEqual(fake.state.tasks[0].status, "pending", "the task stays untouched for a later run");
});

Deno.test("critical handler failures log fixed messages without sensitive details", async () => {
  const secret = "worker-secret";
  const sensitive = "secret-token-value";
  const originalConsoleError = console.error;
  const calls: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    calls.push(args);
  };

  try {
    const identityFake = callFake();
    identityFake.enqueue("outbox-identity", "notification", { notification_id: "notification-1", type: "like" });
    const identityHandler = createPushOutboxHandler(identityFake.deps, {
      secret,
      worker: "",
      limit: 10,
    });
    const identityResponse = await identityHandler(
      new Request("https://edge.test/push-outbox", {
        method: "POST",
        headers: { "x-push-worker-secret": secret },
      }),
    );
    assertEqual(identityResponse.status, 503, "identity failure stays closed");

    const batchFake = callFake();
    batchFake.deps.claim = async () => {
      throw new Error(sensitive);
    };
    const batchHandler = createPushOutboxHandler(batchFake.deps, {
      secret,
      worker: "worker-1",
      limit: 10,
    });
    const batchResponse = await batchHandler(
      new Request("https://edge.test/push-outbox", {
        method: "POST",
        headers: { "x-push-worker-secret": secret },
      }),
    );
    assertEqual(batchResponse.status, 500, "batch failure returns a generic error");
  } finally {
    console.error = originalConsoleError;
  }

  const messages = calls.map((call) => String(call[0]));
  assert(
    messages.includes("[push-outbox] critical worker identity failure"),
    "identity failure is logged with the fixed message",
  );
  assert(
    messages.includes("[push-outbox] critical batch execution failure"),
    "batch failure is logged with the fixed message",
  );
  assert(
    calls.every((call) => call.length === 1),
    "critical logs do not include error objects or extra details",
  );
  assert(
    !JSON.stringify(calls).includes(sensitive),
    "critical logs do not expose thrown error details",
  );
});
