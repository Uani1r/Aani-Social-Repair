import { Router, type Request, type Response } from "express";

/**
 * مسارات Webhook القديمة للإشعارات — **متقاعدة (HTTP 410)**.
 *
 * سبب الإيقاف: مسار الإرسال المعتمد الوحيد أصبح `notification_outbox` ← عامل
 * `push-outbox` (بيانات data-only، صف تسليم لكل جهاز، منع تكرار دائم). هذه
 * المسارات كانت ترسل عبر FCM من الخادم مباشرة، فتعارضت مع المسار المعتمد
 * (إشعار مزدوج، ونص بصياغة قديمة، ورمز جهاز واحد من `profiles.fcm_token`).
 *
 * القواعد هنا:
 *   * كل طريقة (GET/POST/…) وكل مسار قديم تردّ 410 مع رمز
 *     `PUSH_ENDPOINT_RETIRED`، فلا يظهر 404 ولا 200 مضلِّل.
 *   * لا استدعاء لمزوّد الإشعارات إطلاقاً في هذا الملف أو في أي مسار مركَّب
 *     منه: لا مكتبة إرسال ولا نقطة نهاية خارجية.
 *   * القوائم أدناه للتوثيق والسجل فقط: تُطبع عند الإقلاع كمسارات **متقاعدة**.
 */

export const PUSH_ENDPOINT_RETIRED = "PUSH_ENDPOINT_RETIRED";

/** المسارات القديمة تحت `/api` (يُركَّب هذا الراوتر على `/api`). */
export const LEGACY_PUSH_API_PATHS: readonly string[] = [
  "/send-push-notification",
  "/push-webhook",
  "/webhook",
  "/webhook/push",
  "/push-notification",
  "/notifications/webhook",
];

/** المسارات القديمة على جذر الخادم (كانت تُعلَن Webhook نشطة). */
export const LEGACY_PUSH_ROOT_PATHS: readonly string[] = [
  "/webhook",
  "/webhook/push",
  "/push-webhook",
  "/push-notification",
  "/notifications/webhook",
];

/** القائمة الكاملة للتوثيق والسجل: كلها متقاعدة، ولا واحدة منها نشطة. */
export const PUSH_WEBHOOK_PATHS: readonly string[] = [
  "/api/send-push-notification",
  "/api/push-webhook",
  "/api/webhook",
  "/api/webhook/push",
  "/api/push-notification",
  "/api/notifications/webhook",
  "/webhook",
  "/webhook/push",
  "/push-webhook",
  "/push-notification",
  "/notifications/webhook",
];

/** ردّ واحد لكل مسار قديم: 410 ورمز صريح، بلا أي إرسال. */
export function retiredPushResponse(res: Response): Response {
  return res.status(410).json({
    success: false,
    error: PUSH_ENDPOINT_RETIRED,
    code: PUSH_ENDPOINT_RETIRED,
    retired: true,
    message:
      "Push webhook endpoints are retired. The only delivery path is notification_outbox + push-outbox.",
  });
}

/** معالج المسار المتقاعد: لا يقرأ الجسم ولا يتحقق من سرّ ولا يرسل FCM. */
export function handleRetiredPushEndpoint(_req: Request, res: Response): void {
  retiredPushResponse(res);
}

const router = Router();
for (const path of LEGACY_PUSH_API_PATHS) router.all(path, handleRetiredPushEndpoint);

export default router;
