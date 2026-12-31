// مسارات محادثات الدعم: الزائر والمستخدم والإدارة.
//
// * الزائر يُعرَّف برمز عشوائي قوي (256 bit) يُرسل في Cookie من نوع HttpOnly
//   وSecure (SameSite=None عند https) ولا يُخزَّن في القاعدة إلا بصمته SHA-256.
// * المستخدم المسجّل يُتحقق من جلسة Supabase (Bearer) في كل عملية.
// * كل قرار ملكية يُفحص في الخادم قبل قراءة/كتابة أي محادثة.
// * الإدارة تتطلب admin.support_chats.manage خادمياً عبر aani_admin_has_permission.

import { Router, type NextFunction, type Request, type Response } from "express";
import express from "express";
import { timingSafeEqual } from "node:crypto";

import { logger } from "../lib/logger";
import { rateLimited } from "./mediaCleanup";
import { runSupportCleanupCycle } from "../lib/supportCleanup";
import {
  SUPPORT_MAX_FILE_BYTES,
  clearGuestCookie,
  createGuestIdentity,
  createSupportSignedUrl,
  deleteSupportObjects,
  fetchAttachmentRow,
  fetchThreadRow,
  findGuestIdentity,
  generateGuestToken,
  hashGuestToken,
  insertRow,
  isThreadActive,
  loadThreadMessages,
  newAttachmentPath,
  readBearerToken,
  readGuestToken,
  readSupportConfig,
  setGuestCookie,
  supportPlatform,
  supportRpc,
  supportRpcAsUser,
  threadOwnedByGuest,
  threadOwnedByUser,
  threadView,
  touchGuestIdentity,
  uploadSupportObject,
  validateSupportAttachment,
  verifyUserToken,
  type SupportAttachmentRow,
  type SupportClientPlatform,
  type SupportThreadRow,
} from "../lib/supportDb";
import type { SupabaseAdminConfig } from "../lib/supabaseAdmin";

const router = Router();

type UserActor = { kind: "user"; userId: string; userToken: string };
type GuestActor = { kind: "guest"; identityId: string; tokenHash: string };
type Actor = UserActor | GuestActor;

type RpcThread = {
  id: string;
  userId?: string | null;
  guestIdentityId?: string | null;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  status: string;
  createdVia?: string;
  channelTopic: string;
  linked?: boolean;
};

type SafeError = Error & { code?: string; status?: number };

function fail(res: Response, status: number, error: string): Response {
  return res.status(status).json({ success: false, error });
}

function errorStatus(error: unknown): number {
  const code = (error as SafeError)?.code;
  if (code === "42501") return 403;
  if (code === "P0002") return 404;
  if (code === "22023") return 400;
  const status = (error as SafeError)?.status;
  if (typeof status === "number" && status >= 400 && status < 600) return status;
  return 500;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "تعذّر تنفيذ العملية.";
}

function isUuid(value: unknown): value is string {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function paramString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readPlatform(req: Request): SupportClientPlatform {
  const bodyValue = req.body && typeof req.body === "object"
    ? (req.body as Record<string, unknown>).platform
    : undefined;
  return supportPlatform(bodyValue ?? req.header("x-aani-platform"));
}

async function resolveActor(
  config: SupabaseAdminConfig,
  req: Request,
): Promise<Actor | null> {
  const accessToken = readBearerToken(req);
  if (accessToken) {
    const userId = await verifyUserToken(config, accessToken);
    if (userId) return { kind: "user", userId, userToken: accessToken };
  }
  const token = readGuestToken(req);
  if (!token) return null;
  const tokenHash = hashGuestToken(token);
  const identity = await findGuestIdentity(config, tokenHash);
  if (!identity || identity.revoked_at) return null;
  return { kind: "guest", identityId: identity.id, tokenHash };
}

async function ensureActorThread(
  config: SupabaseAdminConfig,
  actor: Actor,
  platform: SupportClientPlatform,
): Promise<RpcThread> {
  if (actor.kind === "user") {
    return supportRpc<RpcThread>(config, "aani_support_ensure_thread", {
      p_user_id: actor.userId,
      p_guest_identity_id: null,
      p_created_via: "account",
    });
  }
  return supportRpc<RpcThread>(config, "aani_support_ensure_thread", {
    p_user_id: null,
    p_guest_identity_id: actor.identityId,
    p_created_via: platform,
  });
}

async function verifyThreadOwnership(
  config: SupabaseAdminConfig,
  actor: Actor,
  threadId: string,
): Promise<SupportThreadRow | null> {
  if (!isUuid(threadId)) return null;
  const thread = await fetchThreadRow(config, threadId);
  if (!thread || !isThreadActive(thread)) return null;
  if (actor.kind === "user") {
    return threadOwnedByUser(thread, actor.userId) ? thread : null;
  }
  return threadOwnedByGuest(thread, actor.identityId) ? thread : null;
}

async function threadPayload(
  config: SupabaseAdminConfig,
  thread: RpcThread,
  extra: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const row = await fetchThreadRow(config, thread.id);
  if (!row) throw new Error("Support thread was not found after creation.");
  const view = threadView(row);
  const messages = await loadThreadMessages(config, row.id);
  return {
    success: true,
    ...extra,
    thread: view,
    messages,
  };
}

const requireConfig = (res: Response): SupabaseAdminConfig | null => {
  const config = readSupportConfig();
  if (!config) {
    fail(res, 503, "خدمة الدعم غير مهيأة: قاعدة البيانات غير مضبوطة.");
    return null;
  }
  return config;
};

function actorBucketKey(actor: Actor): string {
  return actor.kind === "user" ? `user:${actor.userId}` : `guest:${actor.identityId}`;
}

// ——— إنشاء/جلب جلسة الدعم (زائر أو حساب) ———
router.post("/support/session", (req: Request, res: Response) => {
  void (async () => {
    if (rateLimited("support:session", 120)) {
      return fail(res, 429, "طلبات جلسة كثيرة؛ حاول لاحقاً.");
    }
    const config = requireConfig(res);
    if (!config) return;
    const platform = readPlatform(req);
    const userToken = readBearerToken(req);
    const userId = userToken ? await verifyUserToken(config, userToken) : null;
    const guestToken = readGuestToken(req);

    if (userId) {
      let result: RpcThread;
      let linked = false;
      if (guestToken) {
        const tokenHash = hashGuestToken(guestToken);
        try {
          result = await supportRpc<RpcThread>(config, "aani_support_link_guest", {
            p_token_hash: tokenHash,
            p_user_id: userId,
          });
          linked = result.linked === true;
          clearGuestCookie(req, res);
        } catch (error) {
          if ((error as SafeError).code === "42501") {
            // رمز زائر مرتبط بحساب آخر: لا يُستخدم لمحادثة هذا الحساب.
            clearGuestCookie(req, res);
            result = await ensureActorThread(config, { kind: "user", userId, userToken }, platform);
          } else {
            throw error;
          }
        }
      } else {
        result = await ensureActorThread(config, { kind: "user", userId, userToken }, platform);
      }
      return res.status(200).json(await threadPayload(config, result, {
        actor: { kind: "account", userId },
        linked,
      }));
    }

    // زائر غير مسجّل: تحقق من الرمز أو أنشئ هوية جديدة برمز قوي.
    let token = guestToken;
    let identityId: string | null = null;
    if (token) {
      const existing = await findGuestIdentity(config, hashGuestToken(token));
      if (existing && !existing.revoked_at) {
        identityId = existing.id;
        await touchGuestIdentity(config, existing.id);
      }
    }
    if (!identityId) {
      token = generateGuestToken();
      const created = await createGuestIdentity(config, hashGuestToken(token), platform);
      identityId = created.id;
      setGuestCookie(req, res, token);
    } else if (token) {
      setGuestCookie(req, res, token);
    }

    const result = await supportRpc<RpcThread>(config, "aani_support_ensure_thread", {
      p_user_id: null,
      p_guest_identity_id: identityId,
      p_created_via: platform,
    });
    return res.status(200).json(await threadPayload(config, result, {
      actor: { kind: "guest" },
    }));
  })().catch((error) => {
    logger.error({ err: error }, "Support session failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
});

// ——— جلب المحادثة الحالية ———
router.get("/support/thread", (req: Request, res: Response) => {
  void (async () => {
    const config = requireConfig(res);
    if (!config) return;
    const actor = await resolveActor(config, req);
    if (!actor) return fail(res, 401, "جلسة الدعم غير موجودة.");
    if (rateLimited(`support:thread:${actorBucketKey(actor)}`, 120)) {
      return fail(res, 429, "طلبات كثيرة؛ حاول لاحقاً.");
    }
    const thread = await ensureActorThread(config, actor, readPlatform(req));
    return res.status(200).json(await threadPayload(config, thread, {
      actor: actor.kind === "user" ? { kind: "account", userId: actor.userId } : { kind: "guest" },
    }));
  })().catch((error) => {
    logger.error({ err: error }, "Support thread load failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
});

// ——— إرسال رسالة مستخدم/زائر (بلا أي رد آلي) ———
router.post("/support/messages", (req: Request, res: Response) => {
  void (async () => {
    const config = requireConfig(res);
    if (!config) return;
    const actor = await resolveActor(config, req);
    if (!actor) return fail(res, 401, "جلسة الدعم غير موجودة.");
    if (rateLimited(`support:messages:${actorBucketKey(actor)}`, 60)) {
      return fail(res, 429, "رسائل كثيرة في وقت قصير؛ حاول لاحقاً.");
    }

    const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
    const threadId = typeof body.threadId === "string" ? body.threadId : "";
    const text = typeof body.body === "string" ? body.body.trim() : "";
    const idempotencyKey = typeof body.idempotencyKey === "string" && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 200)
      : null;
    const attachmentId = body.attachmentId === null || body.attachmentId === undefined
      ? null
      : body.attachmentId;
    if (attachmentId !== null && !isUuid(attachmentId)) {
      return fail(res, 400, "معرّف المرفق غير صالح.");
    }
    if (text.length > 5000) return fail(res, 400, "الرسالة أطول من الحد المسموح.");
    if (!text && !attachmentId) return fail(res, 400, "اكتب نصاً أو أرفق ملفاً.");

    const thread = await verifyThreadOwnership(config, actor, threadId);
    if (!thread) return fail(res, 404, "المحادثة غير موجودة أو لا تملكها.");

    const result = await supportRpc<{ id: string; createdAt: string; duplicate: boolean }>(
      config,
      "aani_support_post_user_message",
      {
        p_thread_id: thread.id,
        p_body: text,
        p_idempotency_key: idempotencyKey,
        p_attachment_id: attachmentId,
      },
    );

    let attachment: SupportAttachmentRow | null = null;
    if (attachmentId) attachment = await fetchAttachmentRow(config, attachmentId);

    return res.status(200).json({
      success: true,
      duplicate: result.duplicate === true,
      message: {
        id: result.id,
        senderType: "user",
        body: text,
        createdAt: result.createdAt,
        idempotencyKey,
        attachment: attachment
          ? {
              id: attachment.id,
              fileName: attachment.file_name,
              mimeType: attachment.mime_type,
              fileSize: attachment.file_size,
            }
          : null,
      },
    });
  })().catch((error) => {
    logger.error({ err: error }, "Support message send failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
});

// ——— رفع مرفق (صور/مستندات) بعد التحقق الكامل من النوع والحجم والمحتوى ———
//
// التحقق من الإعدادات والهوية والملكية والنشاط يجري في Middleware سابق
// لـexpress.raw، فلا يُقرأ جسم الطلب من طالب غير مصادق أو لمحادثة لا يملكها.
type SupportUploadContext = {
  config: SupabaseAdminConfig;
  actor: Actor;
  thread: SupportThreadRow;
};

const UPLOAD_CONTEXT_LOCAL = "aaniSupportUploadContext";

function readUploadContext(res: Response): SupportUploadContext | null {
  const value = res.locals[UPLOAD_CONTEXT_LOCAL] as SupportUploadContext | undefined;
  return value ?? null;
}

function supportUploadPreflight(req: Request, res: Response, next: NextFunction): void {
  void (async (): Promise<void> => {
    const config = requireConfig(res);
    if (!config) return;
    const actor = await resolveActor(config, req);
    if (!actor) {
      fail(res, 401, "جلسة الدعم غير موجودة.");
      return;
    }
    const threadId = req.header("x-aani-thread-id") || "";
    const thread = await verifyThreadOwnership(config, actor, threadId);
    if (!thread) {
      fail(res, 404, "المحادثة غير موجودة أو لا تملكها.");
      return;
    }
    if (rateLimited(`support:upload:${actorBucketKey(actor)}`, 20)) {
      fail(res, 429, "طلبات رفع كثيرة؛ حاول لاحقاً.");
      return;
    }
    const context: SupportUploadContext = { config, actor, thread };
    res.locals[UPLOAD_CONTEXT_LOCAL] = context;
    next();
  })().catch((error) => {
    logger.error({ err: error }, "Support upload preflight failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
}

const rawUploadParser = express.raw({ type: () => true, limit: SUPPORT_MAX_FILE_BYTES });

function parseSupportUploadBody(req: Request, res: Response, next: NextFunction): void {
  rawUploadParser(req, res, (error: unknown): void => {
    if (!error) {
      next();
      return;
    }
    const status = (error as { status?: number }).status;
    const type = (error as { type?: string }).type;
    if (status === 413 || type === "entity.too.large") {
      fail(res, 413, "حجم الملف يتجاوز 5MB.");
      return;
    }
    logger.warn({ err: error }, "Support upload body parse failed");
    fail(res, 400, "تعذّر قراءة الملف.");
  });
}

router.post(
  "/support/attachments",
  supportUploadPreflight,
  parseSupportUploadBody,
  (req: Request, res: Response) => {
    void (async () => {
      const context = readUploadContext(res);
      if (!context) return fail(res, 500, "تعذّر تجهيز جلسة الرفع.");
      const { config, thread } = context;

      const rawName = req.header("x-aani-file-name") || "";
      let fileName = "";
      try {
        fileName = decodeURIComponent(rawName);
      } catch {
        fileName = rawName;
      }
      const mimeType = req.header("content-type") || "";
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (bytes.length === 0) return fail(res, 400, "الملف فارغ.");
      if (bytes.length > SUPPORT_MAX_FILE_BYTES) {
        return fail(res, 413, "حجم الملف يتجاوز 5MB.");
      }
      const check = validateSupportAttachment({
        fileName,
        mimeType,
        size: bytes.length,
        bytes,
      });
      if (!check.ok) return fail(res, 400, check.error);

      const storagePath = newAttachmentPath(thread.id, fileName);
      await uploadSupportObject(config, storagePath, bytes, check.mimeType);
      let row: SupportAttachmentRow;
      try {
        row = await insertRow<SupportAttachmentRow>(config, "support_attachments", {
          thread_id: thread.id,
          storage_path: storagePath,
          file_name: fileName.slice(0, 255),
          mime_type: check.mimeType,
          file_size: bytes.length,
        });
      } catch (error) {
        // فشل إدخال السجل بعد الرفع: محاولة حذف الملف المرفوع دائماً.
        try {
          await deleteSupportObjects(config, [storagePath]);
        } catch (cleanupError) {
          logger.warn({ err: cleanupError, storagePath }, "Support uploaded object cleanup failed");
        }
        throw error;
      }

      return res.status(201).json({
        success: true,
        attachment: {
          id: row.id,
          fileName: row.file_name,
          mimeType: row.mime_type,
          fileSize: row.file_size,
          createdAt: row.created_at,
        },
      });
    })().catch((error) => {
      logger.error({ err: error }, "Support attachment upload failed");
      if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
    });
  },
);

// ——— رابط موقّع قصير العمر لمرفق يملكه صاحب الجلسة ———
router.get("/support/attachments/:attachmentId/url", (req: Request, res: Response) => {
  void (async () => {
    const config = requireConfig(res);
    if (!config) return;
    const actor = await resolveActor(config, req);
    if (!actor) return fail(res, 401, "جلسة الدعم غير موجودة.");
    if (rateLimited(`support:attachment-url:${actorBucketKey(actor)}`, 60)) {
      return fail(res, 429, "طلبات كثيرة؛ حاول لاحقاً.");
    }
    const attachmentId = paramString(req.params.attachmentId);
    if (!isUuid(attachmentId)) return fail(res, 400, "معرّف المرفق غير صالح.");
    const attachment = await fetchAttachmentRow(config, attachmentId);
    if (!attachment) return fail(res, 404, "المرفق غير موجود.");
    const thread = await verifyThreadOwnership(config, actor, attachment.thread_id);
    if (!thread) return fail(res, 403, "لا تملك هذا المرفق.");
    const expiresIn = 300;
    const url = await createSupportSignedUrl(config, attachment.storage_path, expiresIn);
    return res.status(200).json({
      success: true,
      url,
      expiresIn,
      attachment: {
        id: attachment.id,
        fileName: attachment.file_name,
        mimeType: attachment.mime_type,
        fileSize: attachment.file_size,
      },
    });
  })().catch((error) => {
    logger.error({ err: error }, "Support attachment sign failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
});

// ——— ربط محادثة الزائر بالحساب صراحةً (نفس مسار الدمج الذرّي) ———
router.post("/support/link", (req: Request, res: Response) => {
  void (async () => {
    const config = requireConfig(res);
    if (!config) return;
    const userToken = readBearerToken(req);
    const userId = userToken ? await verifyUserToken(config, userToken) : null;
    if (!userId) return fail(res, 401, "جلسة الحساب غير صالحة.");
    const guestToken = readGuestToken(req);
    if (!guestToken) {
      const result = await ensureActorThread(config, { kind: "user", userId, userToken }, readPlatform(req));
      return res.status(200).json(await threadPayload(config, result, { actor: { kind: "account", userId }, linked: false }));
    }
    const result = await supportRpc<RpcThread>(config, "aani_support_link_guest", {
      p_token_hash: hashGuestToken(guestToken),
      p_user_id: userId,
    });
    clearGuestCookie(req, res);
    return res.status(200).json(await threadPayload(config, result, {
      actor: { kind: "account", userId },
      linked: true,
    }));
  })().catch((error) => {
    logger.error({ err: error }, "Support guest link failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
});

// ——— إنهاء جلسة الزائر (تسجيل الخروج/مغادرة) وإبطال الرمز ———
router.post("/support/close-guest-session", (req: Request, res: Response) => {
  void (async () => {
    const config = requireConfig(res);
    if (!config) return;
    const token = readGuestToken(req);
    if (token) {
      try {
        await supportRpc(config, "aani_support_revoke_guest", {
          p_token_hash: hashGuestToken(token),
        });
      } catch (error) {
        logger.warn({ err: error }, "Revoking guest support token failed");
      }
    }
    clearGuestCookie(req, res);
    return res.status(200).json({ success: true });
  })().catch((error) => {
    logger.error({ err: error }, "Support guest session close failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
});

// ——— مسارات الإدارة: الجلسة + الصلاحية الخادمية ———
async function requireSupportAdmin(
  config: SupabaseAdminConfig,
  req: Request,
): Promise<{ userId: string; userToken: string } | null> {
  const userToken = readBearerToken(req);
  if (!userToken) return null;
  const userId = await verifyUserToken(config, userToken);
  if (!userId) return null;
  const allowed = await supportRpcAsUser<boolean>(config, userToken, "aani_admin_has_permission", {
    p_permission: "admin.support_chats.manage",
  });
  if (allowed !== true) return null;
  return { userId, userToken };
}

router.get("/support/admin/threads", (req: Request, res: Response) => {
  void (async () => {
    const config = requireConfig(res);
    if (!config) return;
    const admin = await requireSupportAdmin(config, req);
    if (!admin) return fail(res, 403, "تتطلب هذه العملية صلاحية إدارة محادثات الدعم.");
    const status = typeof req.query.status === "string" && req.query.status.trim()
      ? req.query.status.trim()
      : null;
    const limit = Number(req.query.limit || 50);
    const offset = Number(req.query.offset || 0);
    const data = await supportRpcAsUser(config, admin.userToken, "aani_admin_support_threads", {
      p_status: status,
      p_limit: Number.isFinite(limit) ? Math.trunc(limit) : 50,
      p_offset: Number.isFinite(offset) ? Math.trunc(offset) : 0,
    });
    return res.status(200).json({ success: true, data });
  })().catch((error) => {
    logger.error({ err: error }, "Support admin list failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
});

router.get("/support/admin/threads/:threadId", (req: Request, res: Response) => {
  void (async () => {
    const config = requireConfig(res);
    if (!config) return;
    const admin = await requireSupportAdmin(config, req);
    if (!admin) return fail(res, 403, "تتطلب هذه العملية صلاحية إدارة محادثات الدعم.");
    const threadId = paramString(req.params.threadId);
    if (!isUuid(threadId)) return fail(res, 400, "معرّف المحادثة غير صالح.");
    const data = await supportRpcAsUser(config, admin.userToken, "aani_admin_support_thread", {
      p_thread_id: threadId,
    });
    return res.status(200).json({ success: true, data });
  })().catch((error) => {
    logger.error({ err: error }, "Support admin thread failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
});

router.post("/support/admin/threads/:threadId/reply", (req: Request, res: Response) => {
  void (async () => {
    const config = requireConfig(res);
    if (!config) return;
    const admin = await requireSupportAdmin(config, req);
    if (!admin) return fail(res, 403, "تتطلب هذه العملية صلاحية إدارة محادثات الدعم.");
    const threadId = paramString(req.params.threadId);
    const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
    const text = typeof body.body === "string" ? body.body.trim() : "";
    const key = typeof body.idempotencyKey === "string" && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 200)
      : null;
    if (!isUuid(threadId)) return fail(res, 400, "معرّف المحادثة غير صالح.");
    if (!text) return fail(res, 400, "نص الرد مطلوب.");
    const data = await supportRpcAsUser(config, admin.userToken, "aani_admin_support_reply", {
      p_thread_id: threadId,
      p_body: text,
      p_idempotency_key: key,
    });
    return res.status(200).json({ success: true, data });
  })().catch((error) => {
    logger.error({ err: error }, "Support admin reply failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
});

router.patch("/support/admin/threads/:threadId/status", (req: Request, res: Response) => {
  void (async () => {
    const config = requireConfig(res);
    if (!config) return;
    const admin = await requireSupportAdmin(config, req);
    if (!admin) return fail(res, 403, "تتطلب هذه العملية صلاحية إدارة محادثات الدعم.");
    const threadId = paramString(req.params.threadId);
    const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
    const status = typeof body.status === "string" ? body.status : "";
    if (!isUuid(threadId)) return fail(res, 400, "معرّف المحادثة غير صالح.");
    if (!["open", "pending", "closed"].includes(status)) return fail(res, 400, "حالة المحادثة غير صالحة.");
    const data = await supportRpcAsUser(config, admin.userToken, "aani_admin_support_set_status", {
      p_thread_id: threadId,
      p_status: status,
    });
    return res.status(200).json({ success: true, data });
  })().catch((error) => {
    logger.error({ err: error }, "Support admin status failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
});

router.get("/support/admin/attachments/:attachmentId/url", (req: Request, res: Response) => {
  void (async () => {
    const config = requireConfig(res);
    if (!config) return;
    const admin = await requireSupportAdmin(config, req);
    if (!admin) return fail(res, 403, "تتطلب هذه العملية صلاحية إدارة محادثات الدعم.");
    const attachmentId = paramString(req.params.attachmentId);
    if (!isUuid(attachmentId)) return fail(res, 400, "معرّف المرفق غير صالح.");
    const meta = await supportRpcAsUser<{ storagePath?: string; fileName?: string; mimeType?: string; fileSize?: number }>(
      config,
      admin.userToken,
      "aani_admin_support_attachment",
      { p_attachment_id: attachmentId },
    );
    if (!meta?.storagePath) return fail(res, 404, "المرفق غير موجود.");
    const expiresIn = 300;
    const url = await createSupportSignedUrl(config, meta.storagePath, expiresIn);
    return res.status(200).json({
      success: true,
      url,
      expiresIn,
      attachment: {
        id: attachmentId,
        fileName: meta.fileName,
        mimeType: meta.mimeType,
        fileSize: meta.fileSize,
      },
    });
  })().catch((error) => {
    logger.error({ err: error }, "Support admin attachment sign failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
});

// ——— تنظيف المنتهية (صفوف القاعدة + حذف الملفات الفعلية عبر outbox) ———
function readCleanupSecret(): string | undefined {
  const secret = (process.env["AANI_SUPPORT_CLEANUP_SECRET"] || process.env["AANI_MEDIA_CLEANUP_SECRET"] || "").trim();
  return secret || undefined;
}

function isValidSecret(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

router.post("/support/purge-expired", (req: Request, res: Response) => {
  void (async () => {
    if (!isValidSecret(req.header("x-aani-cleanup-secret"), readCleanupSecret())) {
      return fail(res, 403, "Internal cleanup secret is required.");
    }
    const config = requireConfig(res);
    if (!config) return;
    const result = await runSupportCleanupCycle(config);
    return res.status(200).json({
      success: result.success,
      cleanup: result.cleanup,
      outbox: result.outbox,
      files: {
        deleted: result.outbox.processed,
        failed: result.outbox.failed,
        errors: result.outbox.errors,
      },
    });
  })().catch((error) => {
    logger.error({ err: error }, "Support purge expired failed");
    if (!res.headersSent) fail(res, errorStatus(error), errorMessage(error));
  });
});

export default router;
