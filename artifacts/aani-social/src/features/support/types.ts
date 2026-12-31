/**
 * أنواع نظام محادثات الدعم في الواجهة — تطابق عقد الخادم في
 * artifacts/api-server/src/routes/support.ts ولا تخترع حقولاً.
 */

export type SupportSenderType = 'user' | 'support' | 'system';

export interface SupportAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  createdAt?: string;
}

export interface SupportMessage {
  id: string;
  senderType: SupportSenderType;
  body: string;
  createdAt: string;
  idempotencyKey?: string | null;
  attachment?: SupportAttachment | null;
}

export interface SupportThread {
  id: string;
  status: 'open' | 'pending' | 'closed' | string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  createdVia?: string;
  channelTopic: string;
}

export interface SupportActor {
  kind: 'guest' | 'account';
  userId?: string;
}

export interface SupportSessionResult {
  success: boolean;
  actor: SupportActor;
  thread: SupportThread;
  messages: SupportMessage[];
  linked?: boolean;
}

export interface SupportSendResult {
  ok: boolean;
  duplicate?: boolean;
  message: SupportMessage;
}

export type SupportRealtimePayload = {
  threadId?: string;
  messageId?: string;
  senderType?: SupportSenderType;
  body?: string;
  attachmentId?: string | null;
  createdAt?: string;
  event?: string;
};

export interface SupportAdminRequester {
  kind: 'guest' | 'account';
  userId: string | null;
  fullName: string | null;
  username: string | null;
  avatarUrl: string | null;
}

export interface SupportAdminThreadSummary {
  id: string;
  status: string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  createdVia: string;
  messageCount: number;
  lastMessage: string | null;
  waitingForSupport: boolean;
  requester: SupportAdminRequester;
}

export interface SupportAdminThreadDetails {
  id: string;
  status: string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  createdVia: string;
  requester: SupportAdminRequester;
  messages: SupportMessage[];
}
