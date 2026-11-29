
import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import pushNotificationsRouter, { LEGACY_PUSH_ROOT_PATHS, handleRetiredPushEndpoint } from "./routes/pushNotifications";
import { logger } from "./lib/logger";
import { SERVER_BUILD_VERSION } from "./lib/mediaDiagnostics";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
  }),
);

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.status(200).json({ success: true, status: "ok", serverBuildVersion: SERVER_BUILD_VERSION });
});

app.use("/api", router);

// مسارات Webhook القديمة على جذر الخادم — **متقاعدة**: تردّ 410 مع رمز
// PUSH_ENDPOINT_RETIRED ولا تصل إلى FCM إطلاقاً. مسار الإرسال الوحيد هو
// notification_outbox ← push-outbox.
app.all([...LEGACY_PUSH_ROOT_PATHS], handleRetiredPushEndpoint);
app.post("/", handleRetiredPushEndpoint);

// معالجة JSON غير الصالح
app.use(
  (
    err: any,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (res.headersSent) return next(err);

    if (err?.type === "entity.parse.failed") {
      return res.status(400).json({
        success: false,
        error: "صيغة البيانات المرسلة غير صحيحة",
      });
    }

    logger.error({ err }, "API error");

    return res.status(500).json({
      success: false,
      error: "حدث خطأ داخلي في الخادم",
    });
  },
);

export default app;
