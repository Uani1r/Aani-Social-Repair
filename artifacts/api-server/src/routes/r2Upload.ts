import { Router, type Request, type Response } from "express";
import crypto from "node:crypto";

import { logger } from "../lib/logger";
import { createSignedPutUrl, readR2Config } from "../lib/r2";
import { readSupabaseAdminConfig } from "../lib/supabaseAdmin";

const router = Router();

const SIGNED_PUT_TTL_SECONDS = 300;
/** قيمة إرشادية في الاستجابة فقط؛ R2 لا يفرض حداً فعلياً على حجم PUT الموقّع. */
const ADVISORY_MAX_BYTES = 100 * 1024 * 1024;

type AllowedCategory = "posts" | "stories" | "avatars" | "covers";

const IMAGE_EXTENSIONS: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

const VIDEO_EXTENSIONS: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

/** الفئات التي يُسمح فيها برفع الفيديو؛ الصور مسموحة للفئات الأربع. */
const VIDEO_ALLOWED_CATEGORIES: ReadonlySet<AllowedCategory> = new Set(["posts", "stories"]);

const ALLOWED_MIME_TYPES: Record<AllowedCategory, Set<string>> = {
  posts: new Set([...Object.values(IMAGE_EXTENSIONS), ...Object.values(VIDEO_EXTENSIONS)]),
  stories: new Set([...Object.values(IMAGE_EXTENSIONS), ...Object.values(VIDEO_EXTENSIONS)]),
  avatars: new Set(Object.values(IMAGE_EXTENSIONS)),
  covers: new Set(Object.values(IMAGE_EXTENSIONS)),
};

const ALLOWED_EXTENSIONS: Record<AllowedCategory, Record<string, string>> = {
  posts: { ...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS },
  stories: { ...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS },
  avatars: { ...IMAGE_EXTENSIONS },
  covers: { ...IMAGE_EXTENSIONS },
};

const CLIENT_STORAGE_FIELDS = ["bucket", "objectKey", "key", "path", "storagePath", "objectPath", "userId", "user_id"];

function readBearerToken(req: Request): string {
  const authorization = req.header("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || "";
}

async function getAuthenticatedUserId(
  config: { url: string; serviceRoleKey: string },
  accessToken: string,
): Promise<string | null> {
  const response = await fetch(new URL("/auth/v1/user", config.url), {
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${accessToken}`,
    },
  });
  if (!response.ok) return null;
  const user = await response.json().catch(() => null) as { id?: unknown } | null;
  return typeof user?.id === "string" && user.id ? user.id : null;
}

type SuspensionCheck =
  | { status: "verified"; suspended: boolean }
  | { status: "unverified"; reason: string };

async function checkCallerSuspension(
  config: { url: string; serviceRoleKey: string },
  accessToken: string,
): Promise<SuspensionCheck> {
  try {
    const response = await fetch(new URL("/rest/v1/rpc/aani_current_account_suspended", config.url), {
      method: "POST",
      headers: {
        apikey: config.serviceRoleKey,
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: "{}",
    });
    if (!response.ok) {
      logger.warn({ status: response.status }, "R2 upload auth: the suspension check was refused");
      return { status: "unverified", reason: `http_${response.status}` };
    }
    const body: unknown = await response.json().catch(() => null);
    if (typeof body !== "boolean") {
      logger.warn({ bodyType: typeof body }, "R2 upload auth: the suspension check returned an invalid body");
      return { status: "unverified", reason: "invalid_body" };
    }
    return { status: "verified", suspended: body };
  } catch (error) {
    logger.error({ err: error }, "R2 upload auth: the suspension check could not be reached");
    return { status: "unverified", reason: "unreachable" };
  }
}

function hasClientStorageField(body: Record<string, unknown>): boolean {
  return CLIENT_STORAGE_FIELDS.some((field) => {
    if (!Object.prototype.hasOwnProperty.call(body, field)) return false;
    const value = body[field];
    return value !== undefined && value !== null && value !== "";
  });
}

function readExtension(body: Record<string, unknown>): string {
  if (typeof body["extension"] === "string" && body["extension"].trim()) {
    return body["extension"].trim().toLowerCase().replace(/^\./, "");
  }
  const rawName = typeof body["fileName"] === "string"
    ? body["fileName"]
    : typeof body["filename"] === "string"
      ? body["filename"]
      : "";
  const baseName = rawName.split(/[\\/]/).pop() || "";
  const dotIndex = baseName.lastIndexOf(".");
  return dotIndex >= 0 ? baseName.slice(dotIndex + 1).toLowerCase() : "";
}

type UploadRequest = {
  category: AllowedCategory;
  mimeType: string;
  extension: string;
};

function parseUploadRequest(body: unknown): { ok: true; value: UploadRequest } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "A JSON object describing category, mimeType and extension is required." };
  }
  const record = body as Record<string, unknown>;
  if (hasClientStorageField(record)) {
    return {
      ok: false,
      error: "bucket, objectKey, userId and storage paths are generated by the server and must not be sent.",
    };
  }
  const rawCategory = typeof record["category"] === "string" ? record["category"].trim().toLowerCase() : "";
  if (rawCategory !== "posts" && rawCategory !== "stories" && rawCategory !== "avatars" && rawCategory !== "covers") {
    return { ok: false, error: "Only posts, stories, avatars and covers uploads are allowed." };
  }
  const category: AllowedCategory = rawCategory;
  const rawMime = typeof record["mimeType"] === "string"
    ? record["mimeType"]
    : typeof record["contentType"] === "string"
      ? record["contentType"]
      : "";
  const mimeType = rawMime.trim().toLowerCase();
  if (!ALLOWED_MIME_TYPES[category].has(mimeType)) {
    return {
      ok: false,
      error: mimeType.startsWith("video/")
        ? "Video uploads are only allowed for posts and stories."
        : "Unsupported media MIME type.",
    };
  }
  if (mimeType.startsWith("video/") && !VIDEO_ALLOWED_CATEGORIES.has(category)) {
    return { ok: false, error: "Video uploads are only allowed for posts and stories." };
  }
  const extension = readExtension(record);
  if (!/^[a-z0-9]{1,8}$/.test(extension) || !Object.prototype.hasOwnProperty.call(ALLOWED_EXTENSIONS[category], extension)) {
    return { ok: false, error: "Unsupported media file extension." };
  }
  if (ALLOWED_EXTENSIONS[category][extension] !== mimeType) {
    return { ok: false, error: "The file extension does not match the MIME type." };
  }
  return { ok: true, value: { category, mimeType, extension } };
}

// POST /media/r2-upload-auth
// يصدر رابط PUT موقّعاً قصير الصلاحية إلى الحاوية العامة فقط؛ الحاوية والاسم من الخادم.
router.post("/media/r2-upload-auth", (req: Request, res: Response) => {
  void (async () => {
    const supabaseConfig = readSupabaseAdminConfig();
    if (!supabaseConfig) {
      return res.status(503).json({ success: false, error: "Authentication service is not configured." });
    }

    const accessToken = readBearerToken(req);
    if (!accessToken) return res.status(401).json({ success: false, error: "Authentication is required." });

    try {
      const userId = await getAuthenticatedUserId(supabaseConfig, accessToken);
      if (!userId) return res.status(401).json({ success: false, error: "The session is invalid or expired." });

      const suspension = await checkCallerSuspension(supabaseConfig, accessToken);
      if (suspension.status === "unverified") {
        logger.warn({ reason: suspension.reason }, "R2 upload auth deferred: the suspension check could not be verified");
        return res.status(503).json({
          success: false,
          error: "Could not verify the account suspension state. Try again.",
        });
      }
      if (suspension.suspended) {
        logger.warn("R2 upload auth refused: the caller account is suspended");
        return res.status(403).json({
          success: false,
          error: "Account is suspended; uploading media is not allowed.",
        });
      }

      const parsed = parseUploadRequest(req.body);
      if (!parsed.ok) {
        return res.status(400).json({ success: false, error: parsed.error });
      }

      const r2 = readR2Config();
      if (!r2) {
        return res.status(503).json({
          success: false,
          error: "Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_BUCKET and R2_PUBLIC_URL.",
        });
      }

      const { category, mimeType, extension } = parsed.value;
      const objectKey = `public/${category}/${userId}/${crypto.randomUUID()}.${extension}`;
      const signed = await createSignedPutUrl(r2, {
        objectKey,
        contentType: mimeType,
        expiresIn: SIGNED_PUT_TTL_SECONDS,
      });

      logger.info(
        { category, contentType: mimeType, expiresIn: signed.expiresIn },
        "R2 upload URL signed",
      );

      return res
        .status(200)
        .set({ "Cache-Control": "no-store, no-cache, must-revalidate" })
        .json({
          success: true,
          uploadUrl: signed.url,
          url: signed.url,
          method: signed.method,
          headers: signed.headers,
          objectKey: signed.objectKey,
          contentType: signed.contentType,
          publicUrl: signed.publicUrl,
          expiresIn: signed.expiresIn,
          expiresAt: signed.expiresAt,
          maxBytes: ADVISORY_MAX_BYTES,
        });
    } catch (error) {
      logger.error({ err: error }, "R2 upload URL signing failed");
      if (!res.headersSent) {
        return res.status(500).json({ success: false, error: "Could not sign the R2 upload URL." });
      }
      return undefined;
    }
  })().catch((error) => {
    logger.error({ err: error }, "R2 upload auth request failed unexpectedly");
    if (!res.headersSent) res.status(500).json({ success: false, error: "Could not sign the R2 upload URL." });
  });
});

export default router;
