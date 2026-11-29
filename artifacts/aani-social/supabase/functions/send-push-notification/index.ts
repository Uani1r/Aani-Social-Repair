// دالة Edge قديمة لإرسال Push من Webhook إشعارات — **متقاعدة**.
//
// سبب الإيقاف: مسار الإرسال المعتمد الوحيد صار `notification_outbox` ← عامل
// `push-outbox` (حمولة data-only، صف تسليم لكل جهاز نشط، منع تكرار دائم، وصياغة
// موحدة). هذه الدالة كانت تُرسل FCM مباشرة من سرّ الويب هوك، فتعارضت مع المسار
// المعتمد وأدت إلى إشعار مزدوج ونص بصياغة قديمة.
//
// هذه الدالة **غير منشورة في الإنتاج**. إن أُعيد نشرها بالخطأ فكل طلب يردّ 410
// مع رمز PUSH_ENDPOINT_RETIRED: لا قراءة جسم، ولا أسرار، ولا أي نداء FCM.

const PUSH_ENDPOINT_RETIRED = "PUSH_ENDPOINT_RETIRED";

Deno.serve(() => new Response(
  JSON.stringify({
    success: false,
    error: PUSH_ENDPOINT_RETIRED,
    code: PUSH_ENDPOINT_RETIRED,
    retired: true,
    message:
      "The legacy send-push-notification function is retired. The only delivery path is notification_outbox + push-outbox.",
  }),
  {
    status: 410,
    headers: { "content-type": "application/json; charset=utf-8" },
  },
));
