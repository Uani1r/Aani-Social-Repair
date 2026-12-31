// خادم نظام محادثات الدعم: وصول موثوق (service_role) إلى جداول الدعم
// وتخزين المرفقات. كل قرار ملكية/انتهاء صلاحية يُحسم هنا أو في دوال القاعدة،
// ولا يُثق بأي thread_id أو هوية يرسلها العميل دون التحقق.

import { createHash, randomBytes, randomUUID } from "node:crypto";

import { readSupabaseAdminConfig, type SupabaseAdminConfig } from "./supabaseAdmin";
import { restRequest } from "./mediaDb";
import type { Request, Response } from "express";

export const SUPPORT_BUCKET = "support-attachments";
export const SUPPORT_RETENTION_DAYS = 7;
export const SUPPORT_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const SUPPORT_GUEST_COOKIE = "aani_support_guest";
export const SUPPORT_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export type SupportClientPlatform = "web" | "android" | "ios";

export type SupportAttachmentRow = {
  id: string;
  thread_id: string;
  message_id: string | null;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  created_at: string;
};

export type SupportThreadRow = {
  id: string;
  user_id: string | null;
  guest_identity_id: string | null;
  created_at: string;
  last_activity_at: string;
  expires_at: string;
  status: string;
  welcome_created_at: string | null;
  merged_into: string | null;
  created_via: string;
  closed_at: string | null;
  channel_secret: string;
};

export type SupportMessageRow = {
  id: string;
  thread_id: string;
  sender_type: "user" | "support" | "system";
  body: string;
  created_at: string;
  idempotency_key: string | null;
  attachment_id: string | null;
};

export type SupportGuestIdentityRow = {
  id: string;
  token_hash: string;
  revoked_at: string | null;
  linked_user_id: string | null;
  platform: string;
};

export type SupportThreadView = {
  id: string;
  status: string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  createdVia: string;
  channelTopic: string;
};

export type SupportMessageView = {
  id: string;
  senderType: "user" | "support" | "system";
  body: string;
  createdAt: string;
  idempotencyKey: string | null;
  attachment: {
    id: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
  } | null;
};

export function readSupportConfig(): SupabaseAdminConfig | null {
  return readSupabaseAdminConfig();
}

export function supportPlatform(value: unknown): SupportClientPlatform {
  return value === "android" || value === "ios" ? value : "web";
}

export function generateGuestToken(): string {
  // 256 bit عشوائي (32 بايت) بترميز base64url.
  return randomBytes(32).toString("base64url");
}

export function hashGuestToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function parseCookies(req: Request): Record<string, string> {
  const raw = req.header("cookie") || "";
  const result: Record<string, string> = {};
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(value);
    } catch {
      result[key] = value;
    }
  }
  return result;
}

export function readGuestToken(req: Request): string {
  const token = parseCookies(req)[SUPPORT_GUEST_COOKIE] || "";
  return /^[A-Za-z0-9_-]{32,}$/.test(token) ? token : "";
}

export function setGuestCookie(req: Request, res: Response, token: string): void {
  const secure = req.secure || req.header("x-forwarded-proto") === "https";
  const parts = [
    `${SUPPORT_GUEST_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${SUPPORT_COOKIE_MAX_AGE_SECONDS}`,
    `SameSite=${secure ? "None" : "Lax"}`,
  ];
  if (secure) parts.push("Secure");
  appendSetCookie(res, parts.join("; "));
}

export function clearGuestCookie(req: Request, res: Response): void {
  const secure = req.secure || req.header("x-forwarded-proto") === "https";
  const parts = [
    `${SUPPORT_GUEST_COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "Max-Age=0",
    `SameSite=${secure ? "None" : "Lax"}`,
  ];
  if (secure) parts.push("Secure");
  appendSetCookie(res, parts.join("; "));
}

function appendSetCookie(res: Response, cookie: string): void {
  const existing = res.getHeader("Set-Cookie");
  if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing.map(String), cookie]);
  } else if (typeof existing === "string" && existing) {
    res.setHeader("Set-Cookie", [existing, cookie]);
  } else {
    res.setHeader("Set-Cookie", cookie);
  }
}

export function readBearerToken(req: Request): string {
  const authorization = req.header("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || "";
}

export async function verifyUserToken(
  config: SupabaseAdminConfig,
  accessToken: string,
): Promise<string | null> {
  if (!accessToken) return null;
  try {
    const response = await fetch(new URL("/auth/v1/user", config.url), {
      headers: {
        apikey: config.serviceRoleKey,
        authorization: `Bearer ${accessToken}`,
      },
    });
    if (!response.ok) return null;
    const user = (await response.json().catch(() => null)) as { id?: unknown } | null;
    return typeof user?.id === "string" && user.id ? user.id : null;
  } catch {
    return null;
  }
}

export async function supportRpc<T = unknown>(
  config: SupabaseAdminConfig,
  name: string,
  body: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(new URL(`/rest/v1/rpc/${name}`, config.url), {
    method: "POST",
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await response.text().catch(() => "");
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const record = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    const message = typeof record.message === "string"
      ? record.message
      : typeof record.error === "string" ? record.error : `HTTP ${response.status}`;
    const code = typeof record.code === "string" ? record.code : undefined;
    const error = new Error(message) as Error & { code?: string; status?: number };
    error.code = code;
    error.status = response.status;
    throw error;
  }
  return data as T;
}

export async function supportRpcAsUser<T = unknown>(
  config: SupabaseAdminConfig,
  userToken: string,
  name: string,
  body: Record<string, unknown>,
): Promise<T> {
  const apiKey = (process.env["SUPABASE_ANON_KEY"] || process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || config.serviceRoleKey).trim();
  const response = await fetch(new URL(`/rest/v1/rpc/${name}`, config.url), {
    method: "POST",
    headers: {
      apikey: apiKey,
      authorization: `Bearer ${userToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await response.text().catch(() => "");
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const record = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    const message = typeof record.message === "string"
      ? record.message
      : typeof record.error === "string" ? record.error : `HTTP ${response.status}`;
    const error = new Error(message) as Error & { code?: string; status?: number };
    error.code = typeof record.code === "string" ? record.code : undefined;
    error.status = response.status;
    throw error;
  }
  return data as T;
}

export async function selectRows<T>(
  config: SupabaseAdminConfig,
  table: string,
  params: Record<string, string>,
): Promise<T[]> {
  const result = await restRequest(config, "GET", table, params);
  if (!result.ok) {
    const message = result.data && typeof result.data === "object"
      ? String((result.data as Record<string, unknown>).message || (result.data as Record<string, unknown>).error || result.errorText)
      : result.errorText;
    throw new Error(message || `Failed to read ${table}: HTTP ${result.status}`);
  }
  return Array.isArray(result.data) ? (result.data as T[]) : [];
}

export async function insertRow<T>(
  config: SupabaseAdminConfig,
  table: string,
  body: Record<string, unknown>,
): Promise<T> {
  const url = new URL(`/rest/v1/${table}`, config.url);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
      "content-type": "application/json",
      prefer: "return=representation",
    },
    body: JSON.stringify(body),
  });
  const text = await response.text().catch(() => "");
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const message = data && typeof data === "object"
      ? String((data as Record<string, unknown>).message || (data as Record<string, unknown>).error || text)
      : text;
    const error = new Error(message || `Failed to insert ${table}: HTTP ${response.status}`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  const row = Array.isArray(data) ? data[0] : data;
  return row as T;
}

export async function updateRows(
  config: SupabaseAdminConfig,
  table: string,
  params: Record<string, string>,
  body: Record<string, unknown>,
): Promise<void> {
  const result = await restRequest(config, "PATCH", table, params, body);
  if (!result.ok) {
    throw new Error(result.errorText || `Failed to update ${table}: HTTP ${result.status}`);
  }
}

/**
 * تحديث يثبت أن الصفوف المستهدفة تغيّرت فعلاً: يطلب return=representation
 * ويعيد الصفوف المحدَّثة، ويرمي إن كانت الاستجابة بلا صفوف. المستدعي يقارن
 * الصفوف بالمرشحات (مثل id وclaim_token) قبل اعتبار التحديث ناجحاً.
 */
export async function updateRowsReturning(
  config: SupabaseAdminConfig,
  table: string,
  params: Record<string, string>,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>[]> {
  const url = new URL(`/rest/v1/${table}`, config.url);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const response = await fetch(url, {
    method: "PATCH",
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
      "content-type": "application/json",
      prefer: "return=representation",
    },
    body: JSON.stringify(body),
  });
  const text = await response.text().catch(() => "");
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const message = data && typeof data === "object"
      ? String((data as Record<string, unknown>).message || (data as Record<string, unknown>).error || text)
      : text;
    throw new Error(message || `Failed to update ${table}: HTTP ${response.status}`);
  }
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error(`Update ${table} matched no rows.`);
  }
  return data as Record<string, unknown>[];
}

export async function findGuestIdentity(
  config: SupabaseAdminConfig,
  tokenHash: string,
): Promise<SupportGuestIdentityRow | null> {
  const rows = await selectRows<SupportGuestIdentityRow>(config, "support_guest_identities", {
    select: "id,token_hash,revoked_at,linked_user_id,platform",
    token_hash: `eq.${tokenHash}`,
    limit: "1",
  });
  return rows[0] ?? null;
}

export async function createGuestIdentity(
  config: SupabaseAdminConfig,
  tokenHash: string,
  platform: SupportClientPlatform,
): Promise<SupportGuestIdentityRow> {
  return insertRow<SupportGuestIdentityRow>(config, "support_guest_identities", {
    token_hash: tokenHash,
    platform,
    last_seen_at: new Date().toISOString(),
  });
}

export async function touchGuestIdentity(config: SupabaseAdminConfig, identityId: string): Promise<void> {
  await updateRows(config, "support_guest_identities", { id: `eq.${identityId}` }, {
    last_seen_at: new Date().toISOString(),
  }).catch(() => undefined);
}

export async function fetchThreadRow(
  config: SupabaseAdminConfig,
  threadId: string,
): Promise<SupportThreadRow | null> {
  const rows = await selectRows<SupportThreadRow>(config, "support_threads", {
    select: "*",
    id: `eq.${threadId}`,
    limit: "1",
  });
  return rows[0] ?? null;
}

export function threadView(thread: SupportThreadRow): SupportThreadView {
  return {
    id: thread.id,
    status: thread.status,
    createdAt: thread.created_at,
    lastActivityAt: thread.last_activity_at,
    expiresAt: thread.expires_at,
    createdVia: thread.created_via,
    channelTopic: `support:${thread.id}:${thread.channel_secret}`,
  };
}

export async function loadThreadMessages(
  config: SupabaseAdminConfig,
  threadId: string,
): Promise<SupportMessageView[]> {
  const messages = await selectRows<SupportMessageRow>(config, "support_messages", {
    select: "id,thread_id,sender_type,body,created_at,idempotency_key,attachment_id",
    thread_id: `eq.${threadId}`,
    order: "created_at.asc,id.asc",
    limit: "500",
  });
  if (messages.length === 0) return [];
  const attachments = await selectRows<SupportAttachmentRow>(config, "support_attachments", {
    select: "id,thread_id,message_id,storage_path,file_name,mime_type,file_size,created_at",
    thread_id: `eq.${threadId}`,
  });
  const byId = new Map(attachments.map((attachment) => [attachment.id, attachment]));
  return messages.map((message) => {
    const attachment = message.attachment_id ? byId.get(message.attachment_id) : null;
    return {
      id: message.id,
      senderType: message.sender_type,
      body: message.body,
      createdAt: message.created_at,
      idempotencyKey: message.idempotency_key,
      attachment: attachment
        ? {
            id: attachment.id,
            fileName: attachment.file_name,
            mimeType: attachment.mime_type,
            fileSize: attachment.file_size,
          }
        : null,
    };
  });
}

export async function fetchAttachmentRow(
  config: SupabaseAdminConfig,
  attachmentId: string,
): Promise<SupportAttachmentRow | null> {
  const rows = await selectRows<SupportAttachmentRow>(config, "support_attachments", {
    select: "id,thread_id,message_id,storage_path,file_name,mime_type,file_size,created_at",
    id: `eq.${attachmentId}`,
    limit: "1",
  });
  return rows[0] ?? null;
}

export function isThreadActive(thread: SupportThreadRow): boolean {
  return thread.merged_into === null && thread.closed_at === null && Date.parse(thread.expires_at) > Date.now();
}

export function threadOwnedByGuest(thread: SupportThreadRow, identityId: string): boolean {
  return thread.user_id === null && thread.guest_identity_id === identityId;
}

export function threadOwnedByUser(thread: SupportThreadRow, userId: string): boolean {
  return thread.user_id === userId;
}

// ——— التحقق من المرفقات ———

const MIME_EXTENSIONS: Record<string, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "application/pdf": ["pdf"],
  "application/msword": ["doc"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "text/plain": ["txt"],
  "application/vnd.ms-excel": ["xls"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
  "text/csv": ["csv"],
};

const ALLOWED_EXTENSIONS = new Set(Object.values(MIME_EXTENSIONS).flat());

export type AttachmentCheckInput = {
  fileName: string;
  mimeType: string;
  size: number;
  bytes: Buffer;
};

export type AttachmentCheckResult = { ok: true; extension: string; mimeType: string } | { ok: false; error: string };

function startsWith(bytes: Buffer, signature: number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((value, index) => bytes[index] === value);
}

function looksLikeMarkup(bytes: Buffer): boolean {
  const head = bytes.subarray(0, 512).toString("utf8").replace(/^\uFEFF/, "").trimStart().toLowerCase();
  return head.startsWith("<!doctype html")
    || head.startsWith("<html")
    || head.startsWith("<script")
    || head.startsWith("<?php")
    || head.startsWith("<svg")
    || head.includes("<script");
}

export function validateSupportAttachment(input: AttachmentCheckInput): AttachmentCheckResult {
  const fileName = String(input.fileName || "").trim();
  const mimeType = String(input.mimeType || "").split(";")[0]?.trim().toLowerCase() || "";
  const size = Number(input.size);
  if (!fileName || fileName.length > 255 || /[\\/]/.test(fileName)) {
    return { ok: false, error: "اسم الملف غير صالح." };
  }
  const dot = fileName.lastIndexOf(".");
  const extension = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "";
  if (!extension || !ALLOWED_EXTENSIONS.has(extension)) {
    return { ok: false, error: "نوع الملف غير مسموح؛ الأنواع المسموحة: JPEG وPNG وWebP وPDF وDOC وDOCX وTXT وXLS وXLSX وCSV." };
  }
  if (extension === "zip") {
    return { ok: false, error: "ملفات ZIP غير مسموحة." };
  }
  const allowedForMime = MIME_EXTENSIONS[mimeType];
  if (!allowedForMime || !allowedForMime.includes(extension)) {
    return { ok: false, error: "نوع MIME لا يطابق امتداد الملف." };
  }
  if (!Number.isFinite(size) || size <= 0 || size > SUPPORT_MAX_FILE_BYTES) {
    return { ok: false, error: "حجم الملف يتجاوز 5MB أو أنه فارغ." };
  }
  if (!input.bytes || input.bytes.length !== size) {
    return { ok: false, error: "محتوى الملف غير متطابق مع الحجم." };
  }
  const bytes = input.bytes;
  let validSignature = false;
  switch (extension) {
    case "jpg":
    case "jpeg":
      validSignature = startsWith(bytes, [0xff, 0xd8, 0xff]);
      break;
    case "png":
      validSignature = startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      break;
    case "webp":
      validSignature = bytes.length >= 12
        && bytes.subarray(0, 4).toString("ascii") === "RIFF"
        && bytes.subarray(8, 12).toString("ascii") === "WEBP";
      break;
    case "pdf":
      validSignature = bytes.subarray(0, 5).toString("ascii") === "%PDF-";
      break;
    case "doc":
    case "xls":
      validSignature = startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
      break;
    case "docx":
    case "xlsx":
      validSignature = startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]);
      if (validSignature) {
        const text = bytes.toString("latin1");
        validSignature = extension === "docx"
          ? text.includes("word/")
          : text.includes("xl/");
      }
      break;
    case "txt":
    case "csv":
      validSignature = !bytes.includes(0)
        && bytes.subarray(0, 3).toString("hex") !== "efbbbf"
        && !looksLikeMarkup(bytes);
      break;
    default:
      validSignature = false;
  }
  if (!validSignature) {
    return { ok: false, error: "محتوى الملف لا يطابق الامتداد أو نوع MIME المعلن." };
  }
  return { ok: true, extension, mimeType };
}

export function safeStorageFileName(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  const base = dot >= 0 ? fileName.slice(0, dot) : fileName;
  const extension = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : "";
  const safeBase = base
    .normalize("NFKC")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "file";
  return `${safeBase}.${extension}`;
}

// ——— تخزين المرفقات (Supabase Storage عبر REST بمفتاح الخدمة) ———

function storageObjectUrl(config: SupabaseAdminConfig, path: string): string {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${config.url.replace(/\/+$/, "")}/storage/v1/object/${SUPPORT_BUCKET}/${encoded}`;
}

export async function uploadSupportObject(
  config: SupabaseAdminConfig,
  path: string,
  bytes: Buffer,
  mimeType: string,
): Promise<void> {
  const response = await fetch(storageObjectUrl(config, path), {
    method: "POST",
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
      "content-type": mimeType,
      "x-upsert": "false",
    },
    body: new Uint8Array(bytes),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(text || `Storage upload failed: HTTP ${response.status}`);
  }
}

export async function createSupportSignedUrl(
  config: SupabaseAdminConfig,
  path: string,
  expiresInSeconds = 300,
): Promise<string> {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(
    `${config.url.replace(/\/+$/, "")}/storage/v1/object/sign/${SUPPORT_BUCKET}/${encoded}`,
    {
      method: "POST",
      headers: {
        apikey: config.serviceRoleKey,
        authorization: `Bearer ${config.serviceRoleKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ expiresIn: expiresInSeconds }),
    },
  );
  const data = (await response.json().catch(() => null)) as { signedURL?: unknown; signedUrl?: unknown } | null;
  if (!response.ok) {
    throw new Error(`Storage sign failed: HTTP ${response.status}`);
  }
  const signed = typeof data?.signedURL === "string" ? data.signedURL : typeof data?.signedUrl === "string" ? data.signedUrl : "";
  if (!signed) throw new Error("Storage sign returned no URL");
  if (/^https?:\/\//i.test(signed)) return signed;
  return `${config.url.replace(/\/+$/, "")}/storage/v1${signed.startsWith("/") ? "" : "/"}${signed}`;
}

export type SupportObjectDeleteResult = {
  ok: boolean;
  status: number;
  error?: string;
};

export async function deleteSupportObject(
  config: SupabaseAdminConfig,
  path: string,
): Promise<SupportObjectDeleteResult> {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  try {
    const response = await fetch(
      `${config.url.replace(/\/+$/, "")}/storage/v1/object/${SUPPORT_BUCKET}/${encoded}`,
      {
        method: "DELETE",
        headers: {
          apikey: config.serviceRoleKey,
          authorization: `Bearer ${config.serviceRoleKey}`,
        },
      },
    );
    // 404 يعني أن الملف محذوف مسبقاً: نجاح idempotent.
    if (response.ok || response.status === 404) return { ok: true, status: response.status };
    return { ok: false, status: response.status, error: `storage-delete-http-${response.status}` };
  } catch {
    return { ok: false, status: 0, error: "storage-delete-network-error" };
  }
}

export async function deleteSupportObjects(
  config: SupabaseAdminConfig,
  paths: string[],
): Promise<{ deleted: number; failed: string[] }> {
  const failed: string[] = [];
  let deleted = 0;
  for (const path of paths) {
    const result = await deleteSupportObject(config, path);
    if (result.ok) deleted += 1;
    else failed.push(path);
  }
  return { deleted, failed };
}

export function newAttachmentPath(threadId: string, fileName: string): string {
  const safe = safeStorageFileName(fileName);
  return `${threadId}/${randomUUID()}/${safe}`;
}
