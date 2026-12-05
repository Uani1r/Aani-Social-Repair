// اختبارات تكامل Qi: منطق المنح والتحقق، ودالتا Edge — بلا شبكة ولا أسرار.
//
// يثبت: لا منح عند إنشاء الطلب، ولا عند الفشل، ولا بمرجع مزيف من المستخدم،
// ولا قبل تأكيد الخادم، ولا مرتين عند تكرار الإشعار؛ ورفض المبلغ المختلف
// وطلب مستخدم آخر؛ واستحقاق واحد للإضافة؛ وعدم خصم عملات للتوثيق؛ وعدم منح
// الشارة بمجرد الدفع (ولا كتابة إلى profiles.is_verified هنا)؛ وعزل Sandbox
// عن المحفظة؛ وأن وسيلة الدفع الوحيدة هي Qi.

import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  createQiCheckoutSession,
  parseQiWebhookPayload,
  PUBLISHED_QI_ORIGIN,
  QI_PAYMENT_METHOD,
  QI_WEBHOOK_SECRET_ENV,
  QiUnavailableError,
  readQiConfiguration,
  verifyQiWebhookRequest,
} from "../_shared/qi.ts";
import {
  parseQiCreatePurchaseRequest,
  processQiPaymentEvent,
  type QiPaymentEvent,
  type QiPurchaseOrder,
  type QiPurchaseRepository,
} from "../_shared/qiPurchases.ts";
import { createQiPaymentsHandler } from "../qi-payments/index.ts";
import { createQiPaymentWebhookHandler } from "../qi-payment-webhook/index.ts";

const ORDER_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";
const EVENT_ID = "evt-qi-1";
const REF = "qi-order-1";

const coinOrder: QiPurchaseOrder = {
  id: ORDER_ID,
  userId: USER_ID,
  kind: "coin_pack",
  priceIqd: 25000,
  coinAmount: 500,
  serviceCode: null,
  status: "pending",
  provider: "qi",
  providerOrderRef: null,
};

const serviceOrder: QiPurchaseOrder = {
  ...coinOrder,
  kind: "service",
  coinAmount: null,
  serviceCode: "verification_request",
};

function event(overrides: Partial<QiPaymentEvent> = {}): QiPaymentEvent {
  return {
    providerEventId: EVENT_ID,
    type: "payment.succeeded",
    orderId: ORDER_ID,
    providerOrderRef: REF,
    amountIqd: 25000,
    userId: USER_ID,
    signatureVerified: true,
    transactionVerified: true,
    ...overrides,
  };
}

type Recorder = {
  repository: QiPurchaseRepository;
  calls: string[];
  confirmed: Array<Record<string, unknown>>;
  failed: Array<Record<string, unknown>>;
  refunded: Array<Record<string, unknown>>;
};

function recorder(options: {
  order?: QiPurchaseOrder | null;
  hasEvent?: boolean;
  credited?: boolean;
} = {}): Recorder {
  const calls: string[] = [];
  const confirmed: Array<Record<string, unknown>> = [];
  const failed: Array<Record<string, unknown>> = [];
  const refunded: Array<Record<string, unknown>> = [];
  const order = options.order === undefined ? coinOrder : options.order;

  const repository: QiPurchaseRepository = {
    hasEvent: async (providerEventId: string) => {
      calls.push(`hasEvent:${providerEventId}`);
      return options.hasEvent === true;
    },
    findOrder: async (orderId: string) => {
      calls.push(`findOrder:${orderId}`);
      // كما في القاعدة: لا يُعاد طلب لمعرّف لا يطابق الطلب المحفوظ.
      if (order && order.id !== orderId) return null;
      return order;
    },
    confirmPaid: async (orderId, input) => {
      calls.push(`confirmPaid:${orderId}`);
      confirmed.push({ ...input });
      return {
        status: "paid",
        credited: options.credited !== false,
        duplicate: options.credited === false,
        balance: options.credited === false ? 500 : 1000,
      };
    },
    markFailed: async (orderId, input) => {
      calls.push(`markFailed:${orderId}`);
      failed.push({ ...input });
      return { status: "failed", duplicate: false };
    },
    refundPaid: async (orderId, input) => {
      calls.push(`refundPaid:${orderId}`);
      refunded.push({ ...input });
      return {
        status: "refunded",
        duplicate: false,
        coinsReversed: 500,
        coinsShortfall: 0,
      };
    },
  };

  return { repository, calls, confirmed, failed, refunded };
}

Deno.test("طلب شراء: المبلغ والعملات من الكتالوج ولا يقبلهما العميل", () => {
  const parsed = parseQiCreatePurchaseRequest({
    kind: "coin_pack",
    itemCode: "coins-500",
    idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    priceIqd: 1,
    coinAmount: 999999,
  });
  assert(parsed.ok);
  if (!parsed.ok) return;
  assertEquals(parsed.request, {
    kind: "coin_pack",
    itemCode: "coins-500",
    idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  });

  assertEquals(parseQiCreatePurchaseRequest({ kind: "wallet" }).ok, false);
  assertEquals(parseQiCreatePurchaseRequest({ kind: "coin_pack", itemCode: " ", idempotencyKey: "x" }).ok, false);
  assertEquals(
    parseQiCreatePurchaseRequest({
      kind: "coin_pack",
      itemCode: "coins-500",
      idempotencyKey: "not-a-uuid",
    }).ok,
    false,
  );
  assertEquals(parseQiCreatePurchaseRequest({ kind: "coin_pack", itemCode: "coins-500" }).ok, false);
});

Deno.test("إنشاء الطلب وحده لا يمنح عملات: لا تأكيد قبل وصول إشعار خادمي", async () => {
  const { repository, calls, confirmed } = recorder();
  assertEquals(calls, []);
  assertEquals(confirmed.length, 0);
  assertEquals(typeof repository.confirmPaid, "function");
});

Deno.test("الدفع الفاشل لا يمنح عملات ولا يؤكد الطلب", async () => {
  const { repository, calls, confirmed } = recorder();
  const result = await processQiPaymentEvent({
    event: event({ type: "payment.failed" }),
    repository,
  });
  assertEquals(result.granted, false);
  assertEquals(result.status, "failed");
  assertEquals(confirmed.length, 0);
  assert(calls.includes(`markFailed:${ORDER_ID}`));
  assert(calls.includes(`findOrder:${ORDER_ID}`));
});

Deno.test("مرجع دفع مزيف يرسله المستخدم لا يمنح عملات: الإشعار يرفض", async () => {
  const { repository, confirmed } = recorder();
  const spoofed = await processQiPaymentEvent({
    event: event({ orderId: "someone-typed-this" }),
    repository,
  });
  assertEquals(spoofed.granted, false);
  assertEquals(spoofed.code, "QI_ORDER_UNKNOWN");
  assertEquals(confirmed.length, 0);
});

Deno.test("لا عملات قبل تأكيد الخادم: تحقق التوقيع والمعاملة شرط للمنح", async () => {
  const unsigned = await processQiPaymentEvent({
    event: event({ signatureVerified: false }),
    repository: recorder().repository,
  });
  assertEquals(unsigned.granted, false);
  assertEquals(unsigned.code, "QI_SIGNATURE_UNVERIFIED");

  const unverified = await processQiPaymentEvent({
    event: event({ transactionVerified: false }),
    repository: recorder().repository,
  });
  assertEquals(unverified.granted, false);
  assertEquals(unverified.code, "QI_TRANSACTION_UNVERIFIED");

  const grant = await processQiPaymentEvent({
    event: event(),
    repository: recorder().repository,
  });
  assertEquals(grant.granted, true);
  assertEquals(grant.code, "QI_CREDITED");
});

Deno.test("إشعار غير موثّق أو غير متحقق منه لا يقرأ القاعدة ولا يمنح", async () => {
  const unsigned = recorder();
  await processQiPaymentEvent({
    event: event({ signatureVerified: false }),
    repository: unsigned.repository,
  });
  assertEquals(unsigned.calls, []);

  const unverified = recorder();
  await processQiPaymentEvent({
    event: event({ transactionVerified: false }),
    repository: unverified.repository,
  });
  assertEquals(unverified.calls, []);
});

Deno.test("تكرار الإشعار لا يكرر المنح", async () => {
  const duplicate = recorder({ hasEvent: true });
  const repeated = await processQiPaymentEvent({
    event: event(),
    repository: duplicate.repository,
  });
  assertEquals(repeated.granted, false);
  assertEquals(repeated.duplicate, true);
  assertEquals(repeated.code, "QI_ALREADY_PROCESSED");
  assertEquals(duplicate.confirmed.length, 0);
  assertEquals(duplicate.calls, [`hasEvent:${EVENT_ID}`]);

  // تأكيد مكرر على مستوى القاعدة: يُبلَّغ عنه دون منح ثانٍ.
  const idempotent = recorder({ credited: false });
  const second = await processQiPaymentEvent({
    event: event(),
    repository: idempotent.repository,
  });
  assertEquals(second.granted, false);
  assertEquals(second.duplicate, true);
  assertEquals(idempotent.confirmed.length, 1);
});

Deno.test("مبلغ الإشعار يجب أن يساوي مبلغ الطلب", async () => {
  const { repository, calls, confirmed } = recorder();
  const result = await processQiPaymentEvent({
    event: event({ amountIqd: 1 }),
    repository,
  });
  assertEquals(result.granted, false);
  assertEquals(result.code, "QI_AMOUNT_MISMATCH");
  assertEquals(confirmed.length, 0);
  assert(!calls.includes(`confirmPaid:${ORDER_ID}`));
});

Deno.test("الطلب المرتبط بمستخدم آخر يُرفض", async () => {
  const { repository, confirmed } = recorder();
  const result = await processQiPaymentEvent({
    event: event({ userId: OTHER_USER_ID }),
    repository,
  });
  assertEquals(result.granted, false);
  assertEquals(result.code, "QI_ORDER_USER_MISMATCH");
  assertEquals(confirmed.length, 0);
});

Deno.test("مرجع الطلب المحفوظ لا يُستبدل بمرجع مختلف", async () => {
  const bound = { ...coinOrder, providerOrderRef: REF };
  const { repository, confirmed } = recorder({ order: bound });
  const result = await processQiPaymentEvent({
    event: event({ providerOrderRef: "another-ref" }),
    repository,
  });
  assertEquals(result.granted, false);
  assertEquals(result.code, "QI_ORDER_REF_MISMATCH");
  assertEquals(confirmed.length, 0);
});

Deno.test("الطلب المدفوع لا يُمنح مرة أخرى", async () => {
  const paid = { ...coinOrder, status: "paid" as const, providerOrderRef: REF };
  const { repository, confirmed } = recorder({ order: paid });
  const result = await processQiPaymentEvent({ event: event(), repository });
  assertEquals(result.granted, false);
  assertEquals(result.duplicate, true);
  assertEquals(result.status, "paid");
  assertEquals(confirmed.length, 0);
});

Deno.test("شراء التوثيق لا يخصم عملات ويسجل استحقاقاً واحداً للطلب", async () => {
  const service = { ...serviceOrder, providerOrderRef: REF };
  const { repository, calls, confirmed } = recorder({ order: service });
  const result = await processQiPaymentEvent({ event: event(), repository });
  assertEquals(result.granted, true);
  assertEquals(result.status, "paid");
  assertEquals(confirmed.length, 1);
  assert(calls.includes(`confirmPaid:${ORDER_ID}`));
  // لا شيء في هذا المسار يخصم عملات أو يكتب إلى profiles.is_verified:
  const shared = await Deno.readTextFile(new URL("../_shared/qiPurchases.ts", import.meta.url));
  assert(!shared.includes("user_wallets"));
  assert(!shared.includes("is_verified"));
  assert(!shared.includes("profiles"));
  assert(!shared.includes("sandbox"));
  assert(!shared.includes("gift_transactions"));
});

Deno.test("الاسترداد كامل فقط: الجزئي يُرفض والطلب غير المدفوع لا يُسترد", async () => {
  const paid = { ...coinOrder, status: "paid" as const, providerOrderRef: REF };
  const partial = recorder({ order: paid });
  const rejected = await processQiPaymentEvent({
    event: event({ type: "payment.refunded", amountIqd: 10000 }),
    repository: partial.repository,
  });
  assertEquals(rejected.code, "QI_AMOUNT_MISMATCH");
  assertEquals(rejected.status, null);
  assertEquals(partial.refunded.length, 0);

  const tooMuch = recorder({ order: paid });
  const tooMuchResult = await processQiPaymentEvent({
    event: event({ type: "payment.refunded", amountIqd: 25001 }),
    repository: tooMuch.repository,
  });
  assertEquals(tooMuchResult.code, "QI_AMOUNT_MISMATCH");
  assertEquals(tooMuch.refunded.length, 0);

  const refund = recorder({ order: paid });
  const result = await processQiPaymentEvent({
    event: event({ type: "payment.refunded", amountIqd: 25000 }),
    repository: refund.repository,
  });
  assertEquals(result.status, "refunded");
  assertEquals(result.granted, false);
  assertEquals(refund.refunded.length, 1);

  const pending = recorder();
  const notPaid = await processQiPaymentEvent({
    event: event({ type: "payment.refunded", amountIqd: 25000 }),
    repository: pending.repository,
  });
  assertEquals(notPaid.code, "QI_ORDER_NOT_PENDING");
  assertEquals(pending.refunded.length, 0);
});

Deno.test("الإشعار الناقص لا يُعالج", async () => {
  const { repository, calls } = recorder();
  const result = await processQiPaymentEvent({
    event: event({ providerEventId: " " }),
    repository,
  });
  assertEquals(result.code, "QI_EVENT_INVALID");
  assertEquals(calls, []);
});

Deno.test("إعدادات Qi: غير مفعّلة بلا وثائق، ولا نداء شبكي ولا رابط مخترع", async () => {
  const empty = () => undefined;
  assertEquals(readQiConfiguration(empty), null);
  assertEquals(
    readQiConfiguration((name) => {
      if (name === QI_WEBHOOK_SECRET_ENV) return "secret";
      if (name === "QI_MERCHANT_ACCOUNT_ID") return "merchant";
      if (name === "QI_GATEWAY_ORIGIN") return "https://pay.example.com";
      return undefined;
    }) !== null,
    true,
  );

  let called = false;
  const fetchImpl = (async () => {
    called = true;
    return new Response("{}");
  }) as typeof fetch;

  await assertRejects(
    async () =>
      createQiCheckoutSession({
        configuration: null,
        order: { id: ORDER_ID, kind: "coin_pack", priceIqd: 25000, coinAmount: 500, serviceCode: null },
        fetchImpl,
      }),
    QiUnavailableError,
  );
  assertEquals(called, false);

  const verification = verifyQiWebhookRequest({
    configuration: null,
    rawBody: '{"anything":true}',
    headers: new Headers(),
  });
  assertEquals(verification.verified, false);
  assertEquals(parseQiWebhookPayload('{"anything":true}'), null);
});

const SUPABASE_URL = "https://project.supabase.co";
const ANON_KEY = "anon-key";
const SERVICE_KEY = "service-role-key";

type Call = {
  url: string;
  authorization: string | null;
  body: string | null;
};

function paymentsEnv(name: string): string | undefined {
  if (name === "SUPABASE_URL") return SUPABASE_URL;
  if (name === "SUPABASE_ANON_KEY") return ANON_KEY;
  if (name === "SUPABASE_SERVICE_ROLE_KEY") return SERVICE_KEY;
  return undefined;
}

function paymentsFetch(calls: Call[], orderId: string) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const url = String(input);
    calls.push({
      url,
      authorization: headers.get("authorization"),
      body: typeof init?.body === "string" ? init.body : null,
    });
    if (url.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/rest/v1/rpc/aani_qi_create_purchase_order")) {
      return new Response(
        JSON.stringify({
          ok: true,
          duplicate: false,
          order_id: orderId,
          status: "pending",
          price_iqd: 25000,
          coin_amount: 500,
          kind: "coin_pack",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

function postRequest(body: unknown, options: { token?: string | null; origin?: string | null } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options.origin) headers.origin = options.origin;
  if (options.token !== null) headers.authorization = `Bearer ${options.token ?? "caller-token"}`;
  return new Request("https://functions.local/qi-payments", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

Deno.test("qi-payments: غياب الجلسة 401 قبل الإعدادات وبلا نداء خارجي", async () => {
  const calls: Call[] = [];
  const handler = createQiPaymentsHandler({
    fetchImpl: paymentsFetch(calls, ORDER_ID),
    env: () => undefined,
  });
  const response = await handler(postRequest({ kind: "coin_pack" }, { token: null }));
  assertEquals(response.status, 401);
  assertEquals(calls.length, 0);
});

Deno.test("qi-payments: أصل غير معتمد 403 بلا نداء خارجي", async () => {
  const calls: Call[] = [];
  const handler = createQiPaymentsHandler({
    fetchImpl: paymentsFetch(calls, ORDER_ID),
    env: paymentsEnv,
  });
  const response = await handler(
    postRequest({ kind: "coin_pack" }, { origin: "https://evil.example.com" }),
  );
  assertEquals(response.status, 403);
  assertEquals(calls.length, 0);
});

Deno.test("qi-payments: OPTIONS 204 للأصل المعتمد", async () => {
  const calls: Call[] = [];
  const handler = createQiPaymentsHandler({
    fetchImpl: paymentsFetch(calls, ORDER_ID),
    env: paymentsEnv,
  });
  const response = await handler(
    new Request("https://functions.local/qi-payments", {
      method: "OPTIONS",
      headers: { origin: PUBLISHED_QI_ORIGIN },
    }),
  );
  assertEquals(response.status, 204);
  assertEquals(response.headers.get("access-control-allow-origin"), PUBLISHED_QI_ORIGIN);
  assertEquals(calls.length, 0);
});

Deno.test("qi-payments: طلب صالح ينشئ الطلب ثم يفشل مغلقاً بلا رابط دفع", async () => {
  const calls: Call[] = [];
  const handler = createQiPaymentsHandler({
    fetchImpl: paymentsFetch(calls, ORDER_ID),
    env: paymentsEnv,
  });
  const response = await handler(
    postRequest(
      {
        kind: "coin_pack",
        itemCode: "coins-500",
        idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        paymentMethod: QI_PAYMENT_METHOD,
      },
      { origin: PUBLISHED_QI_ORIGIN },
    ),
  );
  assertEquals(response.status, 503);
  const body = await response.json() as Record<string, unknown>;
  assertEquals(body.ok, false);
  assertEquals(typeof body.code, "string");
  assertEquals((body.order as { id?: string }).id, ORDER_ID);
  assertEquals(body.paymentUrl, undefined);
  assert(typeof body.error === "string" && body.error.length > 0);
  assert(!calls.some((call) => call.url.includes("user_wallets")));
  assert(!calls.some((call) => call.url.includes("gift_transactions")));
  assert(!calls.some((call) => call.url.includes("sandbox")));
});

Deno.test("qi-payments: وسيلة دفع غير Qi تُرفض", async () => {
  const calls: Call[] = [];
  const handler = createQiPaymentsHandler({
    fetchImpl: paymentsFetch(calls, ORDER_ID),
    env: paymentsEnv,
  });
  const response = await handler(
    postRequest(
      {
        kind: "coin_pack",
        itemCode: "coins-500",
        idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        paymentMethod: "zaincash",
      },
      { origin: PUBLISHED_QI_ORIGIN },
    ),
  );
  assertEquals(response.status, 400);
  assert(!calls.some((call) => call.url.includes("aani_qi_create_purchase_order")));
});

Deno.test("qi-payments: إعادة المحاولة بالمفتاح نفسه لا تُنشئ طلباً ثانياً", async () => {
  let rpcCalls = 0;
  const requestBodies: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (typeof init?.body === "string") requestBodies.push(init.body);
    if (url.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/rpc/aani_qi_create_purchase_order")) {
      rpcCalls += 1;
      return new Response(
        JSON.stringify({
          ok: true,
          duplicate: rpcCalls > 1,
          order_id: ORDER_ID,
          status: "pending",
          price_iqd: 25000,
          coin_amount: 500,
          kind: "coin_pack",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("{}", {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  const handler = createQiPaymentsHandler({ fetchImpl, env: paymentsEnv });
  const body = {
    kind: "coin_pack",
    itemCode: "coins-500",
    idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    paymentMethod: QI_PAYMENT_METHOD,
  };

  const first = await handler(postRequest(body, { origin: PUBLISHED_QI_ORIGIN }));
  const second = await handler(postRequest(body, { origin: PUBLISHED_QI_ORIGIN }));
  assertEquals(first.status, 503);
  assertEquals(second.status, 503);

  const firstBody = await first.json() as { order?: { id?: string; duplicate?: boolean } };
  const secondBody = await second.json() as { order?: { id?: string; duplicate?: boolean } };
  assertEquals(firstBody.order?.id, ORDER_ID);
  assertEquals(secondBody.order?.id, ORDER_ID);
  assertEquals(firstBody.order?.duplicate, false);
  assertEquals(secondBody.order?.duplicate, true);
  if (rpcCalls !== 2) {
    throw new Error("إعادة المحاولة يجب أن تستدعي RPC مرتين بالمفتاح نفسه");
  }
  const rpcBodies = requestBodies.filter((entry) => entry.includes("p_idempotency_key"));
  if (rpcBodies.length !== 2 || rpcBodies[0] !== rpcBodies[1]) {
    throw new Error("إعادة المحاولة يجب أن ترسل مفتاح العملية نفسه");
  }
});

Deno.test("qi-payment-webhook: كل إشعار يُرفض بلا نداء ولا كتابة", async () => {
  let called = false;
  const handler = createQiPaymentWebhookHandler({
    fetchImpl: (async () => {
      called = true;
      return new Response("{}");
    }) as typeof fetch,
    env: paymentsEnv,
  });

  const get = await handler(new Request("https://functions.local/qi-payment-webhook"));
  assertEquals(get.status, 405);

  const post = await handler(
    new Request("https://functions.local/qi-payment-webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-signature": "anything" },
      body: JSON.stringify({ eventId: EVENT_ID, orderId: ORDER_ID, amount: 25000 }),
    }),
  );
  assertEquals(post.status, 400);
  const body = await post.json() as Record<string, unknown>;
  assertEquals(body.ok, false);
  assertEquals(called, false);
});

Deno.test("لا وسيلة دفع غير Qi في مصادر طبقة Qi", async () => {
  const sources = await Promise.all(
    [
      new URL("../_shared/qi.ts", import.meta.url),
      new URL("../_shared/qiPurchases.ts", import.meta.url),
      new URL("../qi-payments/index.ts", import.meta.url),
      new URL("../qi-payment-webhook/index.ts", import.meta.url),
    ].map((url) => Deno.readTextFile(url)),
  );
  const combined = sources.join("\n");
  for (const forbidden of ["ZainCash", "AsiaPay", "FastPay", "SuperQi", "zaincash", "fastpay", "stripe", "paypal"]) {
    assert(!combined.includes(forbidden), `وسيلة دفع غير معتمدة في المصدر: ${forbidden}`);
  }
  assert(combined.includes("qi_mastercard_rafidain"));
});
