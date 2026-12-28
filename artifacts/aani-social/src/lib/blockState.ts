/**
 * حالة الحظر المشتركة في الواجهة.
 *
 * المصدر هو الخادم (aani_get_blocked_user_ids / aani_get_block_state)،
 * والذاكرة هنا للتحديث الفوري فقط: بعد نجاح الحظر أو رفع الحظر نُحدّث
 * القائمة ونُطلق aani:block-changed فتُزيل الشاشات المفتوحة بيانات الطرف
 * المحظور بلا إعادة تشغيل.
 */
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { readLocalBlockedUserIds } from '@/lib/comments/localModeration';

export type BlockRelationship = 'none' | 'blocked' | 'blocked_by';

/**
 * نتيجة التحقق من الخادم: 'unknown' تعني أن حالة الحظر لم تُتحقق (فشل RPC أو
 * انقطاع الشبكة أو غياب الدالة)، وهي ليست 'none'. مسارات المكالمات تفشل مغلقة.
 */
export type BlockRelationshipState = BlockRelationship | 'unknown';

export type BlockChangedDetail = {
  actorId?: string;
  targetId: string;
  blocked: boolean;
};

export const BLOCK_CHANGED_EVENT = 'aani:block-changed';

const blockedIdsCache = new Map<string, Set<string>>();
const pendingLoads = new Map<string, Promise<Set<string>>>();

function normalizeRelationship(value: unknown): BlockRelationshipState {
  if (value === 'none' || value === 'blocked' || value === 'blocked_by') return value;
  return 'unknown';
}

export function getCachedBlockedUserIds(userId: string): Set<string> {
  return new Set(blockedIdsCache.get(userId) ?? []);
}

export async function loadBlockedUserIds(userId: string, options: { force?: boolean } = {}): Promise<Set<string>> {
  if (!userId) return new Set();
  if (!options.force && blockedIdsCache.has(userId)) {
    return new Set(blockedIdsCache.get(userId));
  }
  if (!supabaseConfigured) {
    const fallback = readLocalBlockedUserIds(userId);
    blockedIdsCache.set(userId, fallback);
    return new Set(fallback);
  }
  const inFlight = pendingLoads.get(userId);
  if (inFlight) return new Set(await inFlight);

  const load = (async () => {
    try {
      const { data, error } = await supabase.rpc('aani_get_blocked_user_ids');
      if (!error && Array.isArray(data)) {
        const ids = new Set((data as unknown[]).filter((id): id is string => typeof id === 'string' && Boolean(id)));
        blockedIdsCache.set(userId, ids);
        return new Set(ids);
      }
    } catch {
      /* الشبكة أو غياب الدالة: نرجع للقائمة المحلية */
    }
    const fallback = blockedIdsCache.get(userId) ?? readLocalBlockedUserIds(userId);
    blockedIdsCache.set(userId, new Set(fallback));
    return new Set(fallback);
  })();

  pendingLoads.set(userId, load);
  try {
    return await load;
  } finally {
    pendingLoads.delete(userId);
  }
}

export type BlockRelationshipDeps = {
  configured?: boolean;
  rpc?: (otherUserId: string) => PromiseLike<{ data?: unknown; error?: unknown }>;
};

export async function fetchBlockRelationship(
  otherUserId: string,
  deps: BlockRelationshipDeps = {},
): Promise<BlockRelationshipState> {
  if (!otherUserId) return 'unknown';
  // غياب إعداد Supabase ليس دليلاً على عدم وجود حظر: النتيجة unknown حتى يؤكد الخادم.
  const configured = deps.configured ?? supabaseConfigured;
  if (!configured) return 'unknown';
  try {
    const result = deps.rpc
      ? await deps.rpc(otherUserId)
      : await supabase.rpc('aani_get_block_state', { p_other_user_id: otherUserId });
    if (result.error) return 'unknown';
    return normalizeRelationship(result.data);
  } catch {
    return 'unknown';
  }
}

export function notifyBlockChanged(detail: BlockChangedDetail): void {
  if (!detail.targetId) return;
  if (detail.actorId) {
    const cached = blockedIdsCache.get(detail.actorId);
    if (cached) {
      if (detail.blocked) cached.add(detail.targetId);
      else cached.delete(detail.targetId);
    }
  }
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent<BlockChangedDetail>(BLOCK_CHANGED_EVENT, { detail }));
  } catch {
    /* بيئة بلا CustomEvent */
  }
}

export function subscribeBlockChanged(handler: (detail: BlockChangedDetail) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<BlockChangedDetail>).detail;
    if (!detail || typeof detail.targetId !== 'string') return;
    handler(detail);
  };
  window.addEventListener(BLOCK_CHANGED_EVENT, listener);
  return () => window.removeEventListener(BLOCK_CHANGED_EVENT, listener);
}
