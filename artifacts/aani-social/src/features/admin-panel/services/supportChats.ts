/**
 * خدمات قسم «محادثات الدعم» في لوحة الإدارة.
 *
 * القراءة/الرد/الحالة عبر RPC خادمية تفرض admin.support_chats.manage من
 * auth.uid()، والصلاحية والملكية تُفحص في القاعدة. روابط المرفقات الموقّعة
 * تُطلب من خادم الدعم (لا يُكشف مفتاح الخدمة للعميل).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { apiUrl } from '@/lib/apiBase';
import { supabase as sharedSupabase } from '@/lib/supabase';
import type { AdminRpcResult } from '../types';
import { getAdminPanelSupabaseClient } from './client';
import type {
  SupportAdminThreadDetails,
  SupportAdminThreadSummary,
} from '@/features/support/types';

export const SUPPORT_ADMIN_LIST_RPC = 'aani_admin_support_threads';
export const SUPPORT_ADMIN_THREAD_RPC = 'aani_admin_support_thread';
export const SUPPORT_ADMIN_REPLY_RPC = 'aani_admin_support_reply';
export const SUPPORT_ADMIN_STATUS_RPC = 'aani_admin_support_set_status';

export interface SupportAdminThreadPage {
  total: number;
  limit: number;
  offset: number;
  rows: SupportAdminThreadSummary[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null && !Array.isArray(value)
);

function asRecordArray<T>(value: unknown): T[] | null {
  if (!Array.isArray(value)) return null;
  return value as T[];
}

async function callAdminSupportRpc<T>(
  name: string,
  params: Record<string, unknown>,
  parse: (data: unknown) => T | null,
): Promise<AdminRpcResult<T>> {
  const client: SupabaseClient = getAdminPanelSupabaseClient();
  if (!client) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await client.rpc(name, params);
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    const parsed = parse(data);
    if (parsed === null) return { ok: false, error: 'نتيجة خادم غير صالحة؛ رُفضت العملية.' };
    return { ok: true, data: parsed };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'استثناء غير متوقع.' };
  }
}

function parsePage(data: unknown): SupportAdminThreadPage | null {
  if (!isRecord(data)) return null;
  const rows = asRecordArray<SupportAdminThreadSummary>(data.rows);
  if (!rows || typeof data.total !== 'number') return null;
  return {
    total: data.total,
    limit: typeof data.limit === 'number' ? data.limit : rows.length,
    offset: typeof data.offset === 'number' ? data.offset : 0,
    rows,
  };
}

export function listSupportThreads(
  status: string | null,
  limit = 50,
  offset = 0,
): Promise<AdminRpcResult<SupportAdminThreadPage>> {
  return callAdminSupportRpc(
    SUPPORT_ADMIN_LIST_RPC,
    { p_status: status, p_limit: limit, p_offset: offset },
    parsePage,
  );
}

function parseThreadDetails(data: unknown): SupportAdminThreadDetails | null {
  if (!isRecord(data) || typeof data.id !== 'string' || !Array.isArray(data.messages)) return null;
  return data as unknown as SupportAdminThreadDetails;
}

export function supportThreadDetails(threadId: string): Promise<AdminRpcResult<SupportAdminThreadDetails>> {
  return callAdminSupportRpc(SUPPORT_ADMIN_THREAD_RPC, { p_thread_id: threadId }, parseThreadDetails);
}

export function replyToSupportThread(
  threadId: string,
  body: string,
  idempotencyKey: string | null,
): Promise<AdminRpcResult<{ id: string; createdAt: string; duplicate: boolean }>> {
  return callAdminSupportRpc(
    SUPPORT_ADMIN_REPLY_RPC,
    { p_thread_id: threadId, p_body: body, p_idempotency_key: idempotencyKey },
    (data) => (isRecord(data) && typeof data.id === 'string'
      ? {
          id: data.id,
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
          duplicate: data.duplicate === true,
        }
      : null),
  );
}

export function setSupportThreadStatus(
  threadId: string,
  status: 'open' | 'pending' | 'closed',
): Promise<AdminRpcResult<{ id: string; status: string }>> {
  return callAdminSupportRpc(
    SUPPORT_ADMIN_STATUS_RPC,
    { p_thread_id: threadId, p_status: status },
    (data) => (isRecord(data) && typeof data.id === 'string' && typeof data.status === 'string'
      ? { id: data.id, status: data.status }
      : null),
  );
}

export async function supportAdminAttachmentUrl(
  attachmentId: string,
): Promise<AdminRpcResult<{ url: string; expiresIn: number }>> {
  try {
    let token: string | null = null;
    const client = getAdminPanelSupabaseClient() as unknown as {
      auth?: { getSession?: () => Promise<{ data?: { session?: { access_token?: string } } }> };
    };
    if (client?.auth?.getSession) {
      const session = await client.auth.getSession();
      token = session.data?.session?.access_token ?? null;
    }
    if (!token) {
      const session = await sharedSupabase.auth.getSession();
      token = session.data.session?.access_token ?? null;
    }
    if (!token) return { ok: false, error: 'جلسة الإدارة غير متاحة.' };
    const response = await fetch(apiUrl(`/api/support/admin/attachments/${encodeURIComponent(attachmentId)}/url`), {
      headers: { authorization: `Bearer ${token}` },
    });
    const data = await response.json().catch(() => null) as Record<string, unknown> | null;
    if (!response.ok || data?.success !== true || typeof data.url !== 'string') {
      return { ok: false, error: typeof data?.error === 'string' ? data.error : 'تعذّر تجهيز رابط المرفق.' };
    }
    return {
      ok: true,
      data: {
        url: data.url,
        expiresIn: typeof data.expiresIn === 'number' ? data.expiresIn : 300,
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'تعذّر تجهيز رابط المرفق.' };
  }
}
