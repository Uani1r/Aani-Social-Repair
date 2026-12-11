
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

// سياسة CORS واحدة لهذا الـAPI.
//
// - تعكس أصل الطلب (`origin: true`) كما كان `cors()` الافتراضي، فلا يتغيّر أي
//   عميل ويب أو Netlify، ويُقبل أصل الـWebView داخل التطبيق
//   (`https://localhost` من androidScheme=https، و`capacitor://localhost` على iOS)
//   بلا قائمة أصول يدوية قد تُنسى عند تغيير المضيف.
// - الطرق صريحة، وترويسات الطلب تُعكس من `Access-Control-Request-Headers` كما
//   هي (لا قائمة صلبة تُسقط ترويسة يحتاجها العميل: authorization وapikey
//   وx-client-info وcontent-type وx-aani-*)، فطلب OPTIONS لا يُرفض بسبب ترويسة.
// - لا أسرار ولا أصول إنتاج مخترعة هنا؛ الحماية بالمصادقة داخل كل مسار.
const CORS_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

app.use(
  cors({
    origin: true,
    methods: CORS_METHODS,
    // بلا `allowedHeaders`: يعكس cors() الترويسات المطلوبة نفسها في الرد.
    maxAge: 600,
  }),
);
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
