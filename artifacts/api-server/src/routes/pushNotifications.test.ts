import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import express from "express";

import pushNotificationsRouter, {
  LEGACY_PUSH_ROOT_PATHS,
  PUSH_ENDPOINT_RETIRED,
  PUSH_WEBHOOK_PATHS,
  handleRetiredPushEndpoint,
} from "./pushNotifications";

/**
 * المسارات القديمة لإرسال الإشعارات متقاعدة:
 *   * كل مسار وكل طريقة تردّ 410 مع رمز PUSH_ENDPOINT_RETIRED.
 *   * لا مسار يستدعي FCM: لا `lib/fcm` ولا `messages:send` في الوحدة أو في
 *     تسجيل الخادم.
 *   * الشيفرة لا تُعلن أي Webhook نشط عند الإقلاع.
 *
 * الاختبار يشغّل تطبيق Express حقيقياً على منفذ عابر ويستدعي المسارات فعلياً.
 */

const ROUTES_DIR = fileURLToPath(new URL(".", import.meta.url));
const SRC_DIR = join(ROUTES_DIR, "..");

async function withRetiredServer(run: (base: string) => Promise<void>): Promise<void> {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));
  app.use("/api", pushNotificationsRouter);
  app.all([...LEGACY_PUSH_ROOT_PATHS], handleRetiredPushEndpoint);
  app.post("/", handleRetiredPushEndpoint);

  const server = app.listen(0);
  await new Promise<void>((resolve) => {
    server.once("listening", () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
}

test("كل مسار قديم يردّ 410 برمز PUSH_ENDPOINT_RETIRED", async () => {
  assert(PUSH_WEBHOOK_PATHS.length >= 11, "the retired list keeps every legacy path");

  await withRetiredServer(async (base) => {
    for (const path of PUSH_WEBHOOK_PATHS) {
      for (const method of ["GET", "POST"] as const) {
        const response = await fetch(`${base}${path}`, {
          method,
          headers: { "content-type": "application/json" },
          body: method === "POST" ? JSON.stringify({ type: "INSERT", table: "notifications" }) : undefined,
        });
        assert.equal(response.status, 410, `${method} ${path}: 410`);
        const body = (await response.json()) as { success?: unknown; error?: unknown; code?: unknown };
        assert.equal(body.success, false, `${method} ${path}: not a success`);
        assert.equal(body.error, PUSH_ENDPOINT_RETIRED, `${method} ${path}: the error code is explicit`);
        assert.equal(body.code, PUSH_ENDPOINT_RETIRED, `${method} ${path}: the code field matches`);
      }
    }
  });
});

test("جذر الخادم POST متقاعد أيضاً ولا يعيد 200", async () => {
  await withRetiredServer(async (base) => {
    const response = await fetch(`${base}/`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(response.status, 410, "the root webhook POST is retired");
    const body = (await response.json()) as { code?: unknown };
    assert.equal(body.code, PUSH_ENDPOINT_RETIRED);
  });
});

test("لا مسار قديم يستدعي FCM في المصدر", () => {
  const routes = readFileSync(join(ROUTES_DIR, "pushNotifications.ts"), "utf8");
  for (const forbidden of ["sendFcmMessage", "messages:send", "lib/fcm", "readServiceAccount", "processPushNotificationPayload", "PUSH_WEBHOOK_SECRET"]) {
    assert(!routes.includes(forbidden), `the retired routes must not reference ${forbidden}`);
  }
  assert(routes.includes(PUSH_ENDPOINT_RETIRED), "the retired code is the only answer");

  const app = readFileSync(join(SRC_DIR, "app.ts"), "utf8");
  assert(app.includes("handleRetiredPushEndpoint"), "the server registers the retired handler");
  assert(!app.includes("handlePushWebhook"), "the retired webhook handler is gone");
  assert(!app.includes("Push webhook endpoint is live"), "no path answers as a live webhook");

  const entry = readFileSync(join(SRC_DIR, "index.ts"), "utf8");
  assert(!entry.includes("primaryWebhookUrl"), "the startup log no longer advertises a webhook URL");
  assert(!entry.includes("webhook endpoints ready"), "the startup log no longer reports ready webhooks");
  assert(entry.includes("retiredPaths"), "the startup log reports the retired paths instead");
});
