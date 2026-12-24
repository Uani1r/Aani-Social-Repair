/**
 * منطق ميزة إشعار الإدارة العام (Admin Broadcast Notification).
 *
 * نقي بلا واجهة ولا DOM: التحقق من النص، بناء بيانات الإشعار، قراءة صف
 * الإشعار، حفظ الإخفاء لكل مستخدم/إشعار، ومنع تكرار الإرسال.
 */

export const ADMIN_BROADCAST_TYPE = 'admin_broadcast';
export const ADMIN_BROADCAST_TITLE = 'اني | Ani';
export const ADMIN_BROADCAST_SOURCE = 'admin_panel';
/** حد آمن مطابق للخادم يضمن بقاء حمولة FCM الكاملة (Web وNative) تحت 4096 بايت. */
export const ADMIN_BROADCAST_MAX_LENGTH = 500;
export const ADMIN_BROADCAST_MAX_BYTES = 1200;
export const ADMIN_BROADCAST_LIMIT_MESSAGE = `النص يتجاوز الحد الآمن (${ADMIN_BROADCAST_MAX_LENGTH} حرف و${ADMIN_BROADCAST_MAX_BYTES} بايت).`;

export type AdminBroadcastValidation =
  | { ok: true; message: string; length: number }
  | { ok: false; error: string; length: number };

export type AdminBroadcastSendResult = {
  broadcastId: string;
  recipients: number;
};

export type AdminBroadcastNotification = {
  id: string;
  content: string;
  type: typeof ADMIN_BROADCAST_TYPE;
  createdAt: string;
  broadcastId: string;
  title: string;
};

export type AdminBroadcastStorageLike = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

const DISMISSED_STORAGE_PREFIX = 'aani:admin-broadcast:dismissed:';
const MAX_DISMISSED_IDS = 100;

export function adminBroadcastCharacterCount(value: string): number {
  return Array.from(typeof value === 'string' ? value : '').length;
}

/** عدد بايتات UTF-8 الفعلية للنص (العربية حرفان، الإيموجي 4 بايتات). */
export function adminBroadcastByteCount(value: string): number {
  const text = typeof value === 'string' ? value : '';
  return new TextEncoder().encode(text).length;
}

export function validateAdminBroadcastMessage(value: string): AdminBroadcastValidation {
  const message = typeof value === 'string' ? value : '';
  const length = adminBroadcastCharacterCount(message);
  if (message.trim().length === 0) {
    return { ok: false, error: 'اكتب نص الإشعار أولاً.', length };
  }
  if (length > ADMIN_BROADCAST_MAX_LENGTH || adminBroadcastByteCount(message) > ADMIN_BROADCAST_MAX_BYTES) {
    return {
      ok: false,
      error: ADMIN_BROADCAST_LIMIT_MESSAGE,
      length,
    };
  }
  return { ok: true, message, length };
}

export function buildAdminBroadcastNotification(input: {
  message: string;
  broadcastId: string;
  createdBy: string;
}) {
  return {
    type: ADMIN_BROADCAST_TYPE,
    content: input.message,
    is_read: false,
    metadata: {
      source: ADMIN_BROADCAST_SOURCE,
      title: ADMIN_BROADCAST_TITLE,
      broadcast_id: input.broadcastId,
      created_by: input.createdBy,
    },
  } as const;
}

export function parseAdminBroadcastRpcResult(data: unknown): AdminBroadcastSendResult | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const broadcastId = typeof record.broadcast_id === 'string' ? record.broadcast_id.trim() : '';
  const recipients = typeof record.recipients === 'number' ? record.recipients : Number.NaN;
  if (!broadcastId || !Number.isInteger(recipients) || recipients < 0) return null;
  return { broadcastId, recipients };
}

export function adminBroadcastFromRow(input: unknown): AdminBroadcastNotification | null {
  if (!input || typeof input !== 'object') return null;
  const row = input as Record<string, unknown>;
  const type = typeof row.type === 'string' ? row.type.trim().toLowerCase() : '';
  if (type !== ADMIN_BROADCAST_TYPE) return null;
  const id = typeof row.id === 'string' ? row.id : '';
  const content = typeof row.content === 'string' ? row.content : '';
  if (!id || content.trim().length === 0) return null;
  const createdAt = typeof row.created_at === 'string' ? row.created_at : '';
  const metadata = row.metadata && typeof row.metadata === 'object'
    ? row.metadata as Record<string, unknown>
    : {};
  const metadataTitle = typeof metadata.title === 'string' ? metadata.title.trim() : '';
  const metadataBroadcastId = typeof metadata.broadcast_id === 'string' ? metadata.broadcast_id : '';
  return {
    id,
    content,
    type: ADMIN_BROADCAST_TYPE,
    createdAt,
    broadcastId: metadataBroadcastId || id,
    title: metadataTitle || ADMIN_BROADCAST_TITLE,
  };
}

export function adminBroadcastDismissedKey(userId: string): string {
  return `${DISMISSED_STORAGE_PREFIX}${userId}`;
}

function defaultStorage(): AdminBroadcastStorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readDismissedAdminBroadcastIds(
  userId: string,
  storage: AdminBroadcastStorageLike | null = defaultStorage(),
): string[] {
  if (!userId || !storage) return [];
  try {
    const raw = storage.getItem(adminBroadcastDismissedKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0)));
  } catch {
    return [];
  }
}

export function isAdminBroadcastDismissed(
  userId: string,
  notificationId: string,
  storage: AdminBroadcastStorageLike | null = defaultStorage(),
): boolean {
  if (!userId || !notificationId) return false;
  return readDismissedAdminBroadcastIds(userId, storage).includes(notificationId);
}

export function dismissAdminBroadcast(
  userId: string,
  notificationId: string,
  storage: AdminBroadcastStorageLike | null = defaultStorage(),
): void {
  if (!userId || !notificationId || !storage) return;
  const current = readDismissedAdminBroadcastIds(userId, storage);
  if (current.includes(notificationId)) return;
  const next = [...current, notificationId].slice(-MAX_DISMISSED_IDS);
  try {
    storage.setItem(adminBroadcastDismissedKey(userId), JSON.stringify(next));
  } catch {
    /* التخزين المحلي غير متاح: يبقى الإخفاء لهذه الجلسة في الواجهة */
  }
}

/** حارس إرسال: يمنع نداءين متزامنين ويرجع ran=false للمحاولة الثانية. */
export function createAdminBroadcastSendGuard() {
  let inFlight = false;
  return {
    isInFlight: () => inFlight,
    async run<T>(task: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }> {
      if (inFlight) return { ran: false };
      inFlight = true;
      try {
        return { ran: true, value: await task() };
      } finally {
        inFlight = false;
      }
    },
  };
}
