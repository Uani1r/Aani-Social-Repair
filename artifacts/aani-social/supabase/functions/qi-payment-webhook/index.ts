// استقبال إشعار الدفع من Qi — نقطة نهاية خارجية (بلا JWT مستخدم).
//
// الوضع الحالي، بصراحة: لا وثائق Qi بعد، لذلك:
//   - لا نخترع حقول الإشعار ولا ترويسات التوقيع ولا خوارزميته.
//   - التحقق (`verifyQiWebhookRequest`) يرفض كل إشعار. لا نتحقق من توقيع
//     بخوارزمية مخترعة، لأن ذلك يفتح باب منح وهمي.
//   - لذلك كل إشعار يُردّ بـ 400، ولا يتغيّر أي طلب ولا رصيد ولا استحقاق،
//     ولا يقع أي نداء خارجي.
//
// عندما تصبح الوثائق متاحة: يُستبدل التحقق بالخوارزمية الموثّقة، وتُمرّر
// الحمولة إلى المحوّل الرسمي، ثم إلى processQiPaymentEvent (تحقق المعاملة
// عند المزوّد، منع التكرار، ثم منح واحد). المنطق جاهز ومُختبر في
// `_shared/qiPurchases.ts`، والمسار غير مفعّل بعد.

import {
  parseQiWebhookPayload,
  QI_WEBHOOK_UNVERIFIED_MESSAGE,
  readQiConfiguration,
  verifyQiWebhookRequest,
} from "../_shared/qi.ts";

export const QI_WEBHOOK_FUNCTION = "qi-payment-webhook";

type Deps = {
  fetchImpl: typeof fetch;
  env: (name: string) => string | undefined;
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export function createQiPaymentWebhookHandler(deps: Deps): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed." }, 405);
    }

    // يُقرأ الجسم كما هو، لكن لا تُوثّق ولا تُقرأ حقوله قبل وثائق Qi.
    const rawBody = await request.text();

    const verification = verifyQiWebhookRequest({
      configuration: readQiConfiguration(deps.env),
      rawBody,
      headers: request.headers,
    });
    if (!verification.verified) {
      // لا كتابة في القاعدة ولا نداء خارجي: الإشعار مرفوض كما هو.
      return jsonResponse(
        {
          ok: false,
          code: verification.code,
          error: QI_WEBHOOK_UNVERIFIED_MESSAGE,
        },
        400,
      );
    }

    // لا يُوصل إلى هنا اليوم. المسار بعد التحقق:
    //   parseQiWebhookPayload → processQiPaymentEvent → تأكيد خادمي واحد.
    const event = parseQiWebhookPayload(rawBody);
    if (!event) {
      return jsonResponse({ ok: false, error: QI_WEBHOOK_UNVERIFIED_MESSAGE }, 400);
    }
    return jsonResponse({ ok: false, error: QI_WEBHOOK_UNVERIFIED_MESSAGE }, 400);
  };
}
