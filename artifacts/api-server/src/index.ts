import path from "path";
import { existsSync } from "node:fs";
import express from "express";
import app from "./app";
import { logger } from "./lib/logger";
import { PUSH_ENDPOINT_RETIRED, PUSH_WEBHOOK_PATHS } from "./routes/pushNotifications";
import { classifyStaticRequest } from "./lib/spaFallback";
import { readAdminConfig, runExpiredRecordsCleanup, sweepOrphanUploads } from "./lib/mediaDb";
import { processDeletionJobs } from "./lib/mediaDeletionWorker";
import { runSupportCleanupCycle } from "./lib/supportCleanup";
import { imageKitConfigured } from "./lib/imagekitAdmin";

// شبكة أمان للعملية كاملة: أي رفض وعد أو استثناء غير متوقع (من عامل الصيانة
// أو غيره) يُسجَّل ويُبتلع بدل إسقاط الخادم وتعطيل كل المستخدمين. الحماية
// الأساسية تبقى try/catch داخل كل دورة، وهذه طبقة أخيرة فقط.
process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "Unhandled promise rejection — process kept alive");
});
process.on("uncaughtException", (error) => {
  logger.error({ err: error }, "Uncaught exception — process kept alive");
});

// تحديد مسار ملفات الواجهة الثابتة: يعمل من جذر المستودع (تشغيل التطوير/النشر)
// ومن حاوية الإنتاج (Dockerfile ينسخ dist/public إلى جذر العمل).
const publicPath =
  [path.resolve(process.cwd(), "dist/public"), path.resolve(process.cwd(), "artifacts/aani-social/dist/public")]
    .find((candidate) => existsSync(path.join(candidate, "index.html")))
    ?? path.resolve(process.cwd(), "dist/public");

// خدمة ملفات الـ CSS والـ JS المجمعة
app.use(express.static(publicPath));

// خدمة Render هي Web Service (Docker) لا Static Site، فلا يكفي rewrite في لوحة
// Render: توجيه SPA يقع هنا. التصنيف في lib/spaFallback:
//   * /api/* → JSON 404، فلا يصل HTML مكان واجهة برمجية أبداً.
//   * طلب ملف له امتداد وغير موجود → 404 صريح، لا HTML مكان JS/CSS/خط.
//   * غير GET/HEAD → 405 مع Allow.
//   * أي مسار آخر → index.html، فتعمل المسارات المباشرة وتحديث الصفحة
//     و/auth/callback. (في Express 5 لا يصح النمط "*" في المسارات.)
app.use((req, res) => {
  const route = classifyStaticRequest(req.path, req.method);
  if (route === "api") {
    res.status(404).json({ success: false, error: "المسار غير موجود" });
    return;
  }
  if (route === "method_not_allowed") {
    res.setHeader("Allow", "GET, HEAD");
    res.status(405).type("text/plain").end("Method Not Allowed");
    return;
  }
  if (route === "static") {
    res.status(404).type("text/plain").end("Not Found");
    return;
  }
  res.sendFile(path.join(publicPath, "index.html"));
});

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // المسارات القديمة **متقاعدة**: تُطبع مرة واحدة كإعلان إيقاف صريح، لا كإعلان
  // Webhook نشط. مسار الإرسال المعتمد الوحيد: notification_outbox ← push-outbox.
  console.log("=".repeat(64));
  console.log(`🔕 مسارات Webhook القديمة للإشعارات متقاعدة (410 ${PUSH_ENDPOINT_RETIRED}):`);
  for (const webhookPath of PUSH_WEBHOOK_PATHS) {
    console.log(`   RETIRED ${webhookPath}`);
  }
  console.log("   مسار الإرسال المعتمد الوحيد: notification_outbox ← push-outbox");
  console.log("=".repeat(64));

  logger.warn(
    { retiredPaths: PUSH_WEBHOOK_PATHS, code: PUSH_ENDPOINT_RETIRED },
    "Push webhook endpoints are retired (410)",
  );

  startMediaMaintenanceScheduler();
});

// دورة صيانة مستقلة تماماً عن دخول المستخدمين:
// 1) RPC تنظيف سجلات قاعدة البيانات (قصص منتهية/مشاهدات/إشعارات قديمة)
// 2) Worker طابور الحذف المؤجل (ملفات ImageKit بعد فحص المراجع)
// قفل Worker + قفل استشاري داخل RPC يمنعان التزامن، والدُفعات محدودة.
const MEDIA_MAINTENANCE_INTERVAL_MS = 6 * 60 * 60 * 1000;

function runMaintenanceCycle(): void {
  const cycle = (async () => {
    // حماية شاملة: أي خطأ غير متوقع في الدورة (قاعدة بيانات/شبكة/تحليل)
    // يُسجل ويُترك للدورة القادمة — لا يُسقط عملية الخادم أبداً.
    try {
      const config = readAdminConfig();
      if (!config) {
        logger.warn("Media maintenance skipped: Supabase admin config missing");
        return;
      }
      try {
        const cleanup = await runExpiredRecordsCleanup(config);
        logger.info({ cleanup }, "Scheduled expired-records cleanup finished");
      } catch (error) {
        logger.error({ err: error }, "Scheduled expired-records cleanup failed");
      }
      try {
        const stats = await processDeletionJobs(config);
        logger.info({ stats }, "Media deletion worker cycle finished");
      } catch (error) {
        logger.error({ err: error }, "Media deletion worker cycle failed");
      }
      try {
        // كنس الملفات المرفوعة بلا مرجع (فترة سماح 48 ساعة + فحص مراجع صارم)
        const sweep = await sweepOrphanUploads(config, { graceHours: 48, batchSize: 50 });
        logger.info({ sweep }, "Orphan upload sweep finished");
      } catch (error) {
        logger.error({ err: error }, "Orphan upload sweep failed");
      }
      try {
        // صيانة الدعم: تنظيف المنتهية + حذف مرفقات Storage الفعلية عبر Outbox
        // بمعالج بحجز ذرّي؛ تعمل في الدورة الدورية نفسها (كل 6 ساعات).
        const support = await runSupportCleanupCycle(config);
        logger.info({ support }, "Scheduled support cleanup cycle finished");
      } catch (error) {
        logger.error({ err: error }, "Scheduled support cleanup cycle failed");
      }
    } catch (error) {
      logger.error({ err: error }, "Media maintenance cycle failed; next cycle will retry");
    }
  })();

  // الدورة تُطلق بلا انتظار من مؤقّت، فيجب امتصاص رفضها هنا صراحةً:
  // رفض غير معالج واحد كافٍ لإسقاط عملية Node.js وإسقاط الخدمة كلها.
  void cycle.catch((error) => {
    logger.error({ err: error }, "Media maintenance cycle rejected unexpectedly");
  });
}

function startMediaMaintenanceScheduler(): void {
  // مفتاح إيقاف تشغيلي: ضع AANI_MEDIA_MAINTENANCE_DISABLED=true لإيقاف
  // دورات الصيانة كلياً (حذف ImageKit + كنس اليتامى + تنظيف السجلات) دون
  // نشر كود — للاستخدام اليدوي الآمن عند الحاجة فقط. الافتراضي: مفعّل.
  const disabled = ["1", "true", "yes"].includes(
    (process.env["AANI_MEDIA_MAINTENANCE_DISABLED"] || "").trim().toLowerCase(),
  );
  if (disabled) {
    logger.warn("Media maintenance scheduler is DISABLED via AANI_MEDIA_MAINTENANCE_DISABLED — no automatic deletion will run");
    return;
  }

  if (!imageKitConfigured()) {
    // الفحص مرتين بالداخل: حتى لو لم يُضبط المفتاح الآن، Worker يعيد جدولة
    // المهام بدل الحذف (requeue) — لا حذف يقع على شك أبداً
    logger.warn("IMAGEKIT_PRIVATE_KEY is not set — deletion worker will requeue jobs until it is configured");
  }

  // دورة أولى بعد 30 ثانية من الإقلاع ثم كل 6 ساعات.
  // التفعيل يشترط فقط: ترحيلات 22-25 مطبقة في Supabase (Triggers الطابور
  // تسجل الوسائط عند حذف منشور/قصة/حساب أو استبدال أفاتار/غلاف) + مفاتيح
  // الخدمة مضبوطة. الحماية المفعّلة: قفل استشاري داخل RPC + حجز ذري
  // SKIP LOCKED + قفل عملية واحدة + فحص مراجع حية صارم (Fail Closed) —
  // أي شك في المراجع يعيد المهمة إلى pending ولا يُحذف أي ملف مستخدم.
  // مؤقّت الدورة لا يدع أي استثناء متزامن يهرب إلى حلقة الأحداث
  const scheduledCycle = () => {
    try {
      runMaintenanceCycle();
    } catch (error) {
      logger.error({ err: error }, "Media maintenance scheduler tick failed");
    }
  };

  setTimeout(scheduledCycle, 30_000);
  setInterval(scheduledCycle, MEDIA_MAINTENANCE_INTERVAL_MS);
  logger.info(
    { intervalMs: MEDIA_MAINTENANCE_INTERVAL_MS, firstCycleInMs: 30_000 },
    "Media maintenance scheduler ACTIVE: expired-records cleanup + deletion worker + orphan sweep",
  );
}
