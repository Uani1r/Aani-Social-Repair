import { Router, type IRouter } from "express";
import healthRouter from "./health";
import imagekitAuthRouter from "./imagekitAuth";
import imagekitSignRouter from "./imagekitSign";
import feedDiagnosticsRouter from "./feedDiagnostics";
import mediaCleanupRouter from "./mediaCleanup";
import mediaProcessingRouter from "./mediaProcessing";
import mediaUploadRouter from "./mediaUpload";
import mediaVoiceRouter from "./mediaVoice";
import pushNotificationsRouter from "./pushNotifications";
import r2UploadRouter from "./r2Upload";
import supportRouter from "./support";

const router: IRouter = Router();

router.use(healthRouter);
router.use(imagekitAuthRouter);
router.use(imagekitSignRouter);
router.use(feedDiagnosticsRouter);
router.use(mediaCleanupRouter);
router.use(mediaProcessingRouter);
router.use(mediaUploadRouter);
router.use(mediaVoiceRouter);
router.use(pushNotificationsRouter);
router.use(r2UploadRouter);
router.use(supportRouter);

/**
 * ملاحظة مهمة:
 * تفاعلات المنشورات (الإعجاب، التعليقات، إعادة النشر، المشاركة، الحفظ) لم تعد
 * تُدار من هذا الخادم. أصبح العميل يكتبها ويقرأها مباشرة من قاعدة البيانات
 * (Supabase) عبر `src/lib/interactions.ts`، والعدادات تُحدَّث بمُشغّلات (triggers)
 * داخل قاعدة البيانات، لذلك لا يوجد أي تخزين وهمي في الذاكرة بعد الآن.
 *
 * المسارات القديمة `/api/posts/:id/{interactions,comments,like,bookmark,share}`
 * كانت تحفظ الحالة في الذاكرة فقط (وتفقدها عند إعادة تشغيل الخادم)، وقد أُزيلت
 * نهائياً حتى لا يعود أي عميل إلى استخدامها بالخطأ.
 */

export default router;
