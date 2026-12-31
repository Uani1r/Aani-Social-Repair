/**
 * محوّل محادثات الدعم الإنتاجي (SupportChatAdapter).
 *
 * كل عملية تذهب إلى خادم الدعم الحقيقي (/api/support/*) بهوية الجلسة الحالية:
 * Cookie الزائر HttpOnly يُرسل تلقائياً (credentials: include)، والمستخدم
 * المسجّل يُرسل رمز Supabase في ترويسة Authorization. لا localStorage ولا
 * بيانات تجريبية ولا مصدر محلي للمحادثات.
 */

import { apiUrl } from '@/lib/apiBase';
import { supabase } from '@/lib/supabase';
import { validateSupportFile } from './validation';
import type {
  SupportAttachment,
  SupportMessage,
  SupportSendResult,
  SupportSessionResult,
  SupportThread,
} from './types';

export interface SupportChatAdapter {
  loadOrCreateThread(): Promise<SupportSessionResult>;
  loadMessages(): Promise<SupportSessionResult>;
  sendMessage(input: {
    threadId: string;
    body: string;
    idempotencyKey: string;
    attachmentId?: string | null;
  }): Promise<SupportSendResult>;
  uploadAttachment(threadId: string, file: File): Promise<SupportAttachment>;
  getAttachmentUrl(attachmentId: string): Promise<{ url: string; expiresIn: number }>;
  subscribeToThread(
    thread: SupportThread,
    onSignal: (payload: unknown) => void,
  ): SupportSubscriptionHandle;
  linkGuestThreadToUser(): Promise<SupportSessionResult>;
  closeGuestSession(): Promise<void>;
}

export interface SupportSubscriptionHandle {
  unsubscribe: () => void;
}

export type SupportAdapterDeps = {
  fetchImpl?: typeof fetch;
  getAccessToken?: () => Promise<string | null>;
  resolveUrl?: (path: string) => string;
  channelFactory?: (topic: string) => SupportRealtimeChannelLike;
  setRealtimeAuth?: (token: string | null) => Promise<void> | void;
};

type SupportRealtimeChannelLike = {
  on?: (...args: unknown[]) => SupportRealtimeChannelLike;
  subscribe?: (callback?: (status: string) => void) => SupportRealtimeChannelLike;
  unsubscribe?: () => unknown;
};

class SupportApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'SupportApiError';
    this.status = status;
  }
}

async function readResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || data?.success !== true) {
    const message = typeof data?.error === 'string' && data.error
      ? data.error
      : `تعذّر الاتصال بخادم الدعم (${response.status}).`;
    throw new SupportApiError(message, response.status);
  }
  return data as unknown as T;
}

export function createSupportChatAdapter(deps: SupportAdapterDeps = {}): SupportChatAdapter {
  const fetchImpl = deps.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const resolveUrl = deps.resolveUrl ?? ((path: string) => apiUrl(path));
  const getAccessToken = deps.getAccessToken ?? (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      return data.session?.access_token ?? null;
    } catch {
      return null;
    }
  });
  const channelFactory = deps.channelFactory ?? ((topic: string) => (
    supabase.channel(topic, {
      config: { private: true, broadcast: { ack: true, self: false } },
    }) as unknown as SupportRealtimeChannelLike
  ));
  const setRealtimeAuth = deps.setRealtimeAuth ?? (async (token: string | null) => {
    const realtime = (supabase as unknown as { realtime?: { setAuth?: (value: string | null) => Promise<void> | void } }).realtime;
    if (realtime && typeof realtime.setAuth === 'function' && token) {
      await realtime.setAuth(token);
    }
  });

  const authHeaders = async (): Promise<Record<string, string>> => {
    const token = await getAccessToken();
    return token ? { authorization: `Bearer ${token}` } : {};
  };

  const requestJson = async <T>(
    path: string,
    init: RequestInit = {},
  ): Promise<T> => {
    const response = await fetchImpl(resolveUrl(path), {
      ...init,
      credentials: 'include',
      headers: {
        ...(init.body && !(init.body instanceof Uint8Array) && !(typeof Blob !== 'undefined' && init.body instanceof Blob)
          ? { 'content-type': 'application/json' }
          : {}),
        ...(await authHeaders()),
        ...(init.headers || {}),
      },
    });
    return readResponse<T>(response);
  };

  const sessionPaths = ['/api/support/session', '/api/support/thread'];

  return {
    async loadOrCreateThread() {
      return requestJson<SupportSessionResult>(sessionPaths[0], {
        method: 'POST',
        body: JSON.stringify({}),
      });
    },

    async loadMessages() {
      return requestJson<SupportSessionResult>(sessionPaths[1], { method: 'GET' });
    },

    async sendMessage(input) {
      const payload: Record<string, unknown> = {
        threadId: input.threadId,
        body: input.body,
        idempotencyKey: input.idempotencyKey,
        attachmentId: input.attachmentId ?? null,
      };
      const result = await requestJson<{ success: true; duplicate?: boolean; message: SupportMessage }>(
        '/api/support/messages',
        { method: 'POST', body: JSON.stringify(payload) },
      );
      return {
        ok: true,
        duplicate: result.duplicate === true,
        message: result.message,
      };
    },

    async uploadAttachment(threadId, file) {
      const validation = validateSupportFile({ name: file.name, type: file.type, size: file.size });
      if (!validation.ok) throw new SupportApiError(validation.error, 400);
      const bytes = await file.arrayBuffer();
      const response = await fetchImpl(resolveUrl('/api/support/attachments'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          ...(await authHeaders()),
          'content-type': validation.mimeType,
          'x-aani-thread-id': threadId,
          'x-aani-file-name': encodeURIComponent(file.name),
        },
        body: bytes,
      });
      const result = await readResponse<{ success: true; attachment: SupportAttachment }>(response);
      return result.attachment;
    },

    async getAttachmentUrl(attachmentId) {
      const result = await requestJson<{ success: true; url: string; expiresIn: number }>(
        `/api/support/attachments/${encodeURIComponent(attachmentId)}/url`,
        { method: 'GET' },
      );
      return { url: result.url, expiresIn: result.expiresIn };
    },

    subscribeToThread(thread, onSignal) {
      let closed = false;
      let channel: SupportRealtimeChannelLike | null = null;
      void (async () => {
        try {
          await setRealtimeAuth(await getAccessToken());
        } catch {
          // فشل ضبط مصادقة Realtime لا يمنع الاشتراك بالقناة الخاصة بالرمز.
        }
        if (closed) return;
        channel = channelFactory(thread.channelTopic);
        channel.on?.('broadcast', { event: 'support-message' }, (message: unknown) => {
          const payload = (message as { payload?: unknown })?.payload ?? message;
          onSignal(payload);
        });
        channel.on?.('broadcast', { event: 'support-thread-updated' }, (message: unknown) => {
          const payload = (message as { payload?: unknown })?.payload ?? message;
          onSignal(payload);
        });
        channel.subscribe?.();
      })();
      return {
        unsubscribe: () => {
          closed = true;
          const current = channel;
          channel = null;
          if (current) {
            try {
              current.unsubscribe?.();
            } catch {
              // إزالة اشتراك مكررة آمنة.
            }
          }
        },
      };
    },

    async linkGuestThreadToUser() {
      return requestJson<SupportSessionResult>('/api/support/link', {
        method: 'POST',
        body: JSON.stringify({}),
      });
    },

    async closeGuestSession() {
      await requestJson<{ success: true }>('/api/support/close-guest-session', {
        method: 'POST',
        body: JSON.stringify({}),
      });
    },
  };
}

export const supportChatAdapter = createSupportChatAdapter();
