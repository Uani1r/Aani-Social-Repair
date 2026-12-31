import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';

import supportRouter from './support';
import mediaCleanupRouter, { pruneExpiredRateLimitBuckets, rateLimited, rateLimitBucketCount } from './mediaCleanup';
import { runSupportCleanupCycle, processSupportDeletionOutbox } from '../lib/supportCleanup';
import {
  SUPPORT_MAX_FILE_BYTES,
  generateGuestToken,
  hashGuestToken,
  isThreadActive,
  threadOwnedByGuest,
  threadOwnedByUser,
  validateSupportAttachment,
} from '../lib/supportDb';

const bytesOf = (...values: number[]) => Buffer.from(values);

test('رمز الزائر عشوائي قوي (256 bit) ويُخزَّن بصمته فقط', () => {
  const first = generateGuestToken();
  const second = generateGuestToken();
  assert.notEqual(first, second);
  assert.ok(first.length >= 43, `token too short: ${first.length}`);
  const hash = hashGuestToken(first);
  assert.equal(hash.length, 64);
  assert.equal(hash.includes(first), false);
  assert.notEqual(hash, hashGuestToken(second));
});

test('قبول صور ومستندات صحيحة وفق الترويسة السحرية', () => {
  const jpeg = Buffer.concat([bytesOf(0xff, 0xd8, 0xff, 0xd9), Buffer.alloc(4)]);
  assert.equal(validateSupportAttachment({ fileName: 'a.jpg', mimeType: 'image/jpeg', size: jpeg.length, bytes: jpeg }).ok, true);
  const png = Buffer.concat([bytesOf(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), Buffer.alloc(4)]);
  assert.equal(validateSupportAttachment({ fileName: 'a.png', mimeType: 'image/png', size: png.length, bytes: png }).ok, true);
  const pdf = Buffer.from('%PDF-1.4 test');
  assert.equal(validateSupportAttachment({ fileName: 'a.pdf', mimeType: 'application/pdf', size: pdf.length, bytes: pdf }).ok, true);
  const txt = Buffer.from('hello support');
  assert.equal(validateSupportAttachment({ fileName: 'a.txt', mimeType: 'text/plain', size: txt.length, bytes: txt }).ok, true);
  const csv = Buffer.from('a,b\n1,2\n');
  assert.equal(validateSupportAttachment({ fileName: 'a.csv', mimeType: 'text/csv', size: csv.length, bytes: csv }).ok, true);
  const docx = Buffer.concat([bytesOf(0x50, 0x4b, 0x03, 0x04), Buffer.from('word/document.xml')]);
  assert.equal(validateSupportAttachment({
    fileName: 'a.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    size: docx.length,
    bytes: docx,
  }).ok, true);
});

test('رفض ZIP وHTML والتنفيذية والحجم الأكبر من 5MB وعدم تطابق المحتوى', () => {
  const zipBytes = Buffer.concat([bytesOf(0x50, 0x4b, 0x03, 0x04), Buffer.from('archive')]);
  assert.equal(validateSupportAttachment({ fileName: 'a.zip', mimeType: 'application/zip', size: zipBytes.length, bytes: zipBytes }).ok, false);
  const html = Buffer.from('<!DOCTYPE html><html><script>alert(1)</script></html>');
  const htmlAsTxt = validateSupportAttachment({ fileName: 'a.txt', mimeType: 'text/plain', size: html.length, bytes: html });
  assert.equal(htmlAsTxt.ok, false);
  const htmlAsDoc = validateSupportAttachment({ fileName: 'a.pdf', mimeType: 'application/pdf', size: html.length, bytes: html });
  assert.equal(htmlAsDoc.ok, false);
  const fakePng = Buffer.from('not a png');
  assert.equal(validateSupportAttachment({ fileName: 'a.png', mimeType: 'image/png', size: fakePng.length, bytes: fakePng }).ok, false);
  const pdf = Buffer.from('%PDF-1.4');
  const big = validateSupportAttachment({ fileName: 'a.pdf', mimeType: 'application/pdf', size: 6 * 1024 * 1024, bytes: pdf });
  assert.equal(big.ok, false);
  const mismatch = validateSupportAttachment({ fileName: 'a.png', mimeType: 'application/pdf', size: pdf.length, bytes: pdf });
  assert.equal(mismatch.ok, false);
  const exe = Buffer.from('MZ');
  assert.equal(validateSupportAttachment({ fileName: 'a.exe', mimeType: 'application/octet-stream', size: exe.length, bytes: exe }).ok, false);
});

test('الملكية تُفحص على الخادم: حساب آخر أو زائر آخر لا يملك المحادثة، والمنتهية غير نشطة', () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const past = new Date(Date.now() - 60_000).toISOString();
  const accountThread = {
    id: 't1',
    user_id: 'user-a',
    guest_identity_id: null,
    created_at: past,
    last_activity_at: past,
    expires_at: future,
    status: 'open',
    welcome_created_at: null,
    merged_into: null,
    created_via: 'account',
    closed_at: null,
    channel_secret: 'secret',
  };
  const guestThread = {
    ...accountThread,
    id: 't2',
    user_id: null,
    guest_identity_id: 'guest-a',
  };
  assert.equal(threadOwnedByUser(accountThread, 'user-a'), true);
  assert.equal(threadOwnedByUser(accountThread, 'user-b'), false);
  assert.equal(threadOwnedByGuest(accountThread, 'guest-a'), false);
  assert.equal(threadOwnedByGuest(guestThread, 'guest-a'), true);
  assert.equal(threadOwnedByGuest(guestThread, 'guest-b'), false);
  assert.equal(isThreadActive(accountThread), true);
  assert.equal(isThreadActive({ ...accountThread, expires_at: past }), false);
  assert.equal(isThreadActive({ ...accountThread, merged_into: 't3' }), false);
  assert.equal(isThreadActive({ ...accountThread, closed_at: past }), false);
});

// ————————————————————————————————————————————————————————————————
// اختبارات المسارات والخادم على قاعدة Supabase محاكاة محلياً (لا شبكة خارجية)
// ————————————————————————————————————————————————————————————————

const USER_A = 'a1000000-0000-4000-8000-0000000000a1';
const USER_B = 'b2000000-0000-4000-8000-0000000000b2';
const ADMIN_ALLOWED = 'c3000000-0000-4000-8000-0000000000c3';
const ADMIN_DENIED = 'd4000000-0000-4000-8000-0000000000d4';
const ADMIN_OTHER_PERMISSION = 'e5000000-0000-4000-8000-0000000000e5';
const SERVICE_KEY = 'support-test-service-role-key';
const CLEANUP_SECRET = 'support-test-cleanup-secret';
const GUEST_TOKEN_A = `guest-token-a-${'x'.repeat(32)}`;
const GUEST_TOKEN_B = `guest-token-b-${'y'.repeat(32)}`;

type Row = Record<string, any>;

type FakeState = {
  guestIdentities: Row[];
  threads: Row[];
  messages: Row[];
  attachments: Row[];
  outbox: Row[];
  storageUploads: Array<{ path: string; bytes: number }>;
  storageDeletes: Array<{ path: string; status: number }>;
  storageDeleteStatus: Map<string, number>;
  storagePutStatus: number;
  insertAttachmentFailure: boolean;
  outboxProcessedPatchFailure: boolean;
  outboxReleasePatchFailure: boolean;
  stealOutboxClaimBeforePatch: boolean;
  supportCleanupRpcFailure: boolean;
  claimOverride: Row[] | null;
  rpcCalls: Array<{ name: string; params: Row; authorization: string }>;
  userTokens: Record<string, string>;
  permissions: Map<string, Set<string>>;
};

const state: FakeState = {
  guestIdentities: [],
  threads: [],
  messages: [],
  attachments: [],
  outbox: [],
  storageUploads: [],
  storageDeletes: [],
  storageDeleteStatus: new Map(),
  storagePutStatus: 200,
  insertAttachmentFailure: false,
  outboxProcessedPatchFailure: false,
  outboxReleasePatchFailure: false,
  stealOutboxClaimBeforePatch: false,
  supportCleanupRpcFailure: false,
  claimOverride: null,
  rpcCalls: [],
  userTokens: {
    'token-user-a': USER_A,
    'token-user-b': USER_B,
    'token-admin-allowed': ADMIN_ALLOWED,
    'token-admin-denied': ADMIN_DENIED,
    'token-admin-other': ADMIN_OTHER_PERMISSION,
  },
  permissions: new Map([
    [USER_A, new Set()],
    [USER_B, new Set()],
    [ADMIN_ALLOWED, new Set(['admin.support_chats.manage'])],
    [ADMIN_DENIED, new Set()],
    [ADMIN_OTHER_PERMISSION, new Set(['admin.users.manage'])],
  ]),
};

function resetState(): void {
  state.guestIdentities = [];
  state.threads = [];
  state.messages = [];
  state.attachments = [];
  state.outbox = [];
  state.storageUploads = [];
  state.storageDeletes = [];
  state.storageDeleteStatus = new Map();
  state.storagePutStatus = 200;
  state.insertAttachmentFailure = false;
  state.outboxProcessedPatchFailure = false;
  state.outboxReleasePatchFailure = false;
  state.stealOutboxClaimBeforePatch = false;
  state.supportCleanupRpcFailure = false;
  state.claimOverride = null;
  state.rpcCalls = [];
}

let fakeSupabase: Server;
let api: Server;
let apiBase = '';

function json(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function start(server: Server): Promise<Server> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function portOf(server: Server): number {
  return (server.address() as AddressInfo).port;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', () => resolve(Buffer.concat(chunks)));
  });
}

async function readJson(req: IncomingMessage): Promise<Row> {
  const raw = (await readBody(req)).toString('utf8');
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Row : {};
  } catch {
    return {};
  }
}

function userFromAuthorization(header: string | undefined): string | null {
  const match = String(header || '').match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  return state.userTokens[match[1].trim()] ?? null;
}

function activeThreadFor(owner: { userId?: string | null; guestIdentityId?: string | null }): Row | undefined {
  const now = Date.now();
  return state.threads.find((thread) => (
    thread.closed_at === null
    && thread.merged_into === null
    && thread.status !== 'closed'
    && Date.parse(String(thread.expires_at)) > now
    && (owner.userId
      ? thread.user_id === owner.userId
      : owner.guestIdentityId ? thread.guest_identity_id === owner.guestIdentityId : false)
  ));
}

function createThreadRow(owner: { userId?: string | null; guestIdentityId?: string | null; createdVia?: string }): Row {
  const now = new Date().toISOString();
  const row: Row = {
    id: randomUUID(),
    user_id: owner.userId ?? null,
    guest_identity_id: owner.guestIdentityId ?? null,
    created_at: now,
    last_activity_at: now,
    expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    status: 'open',
    welcome_created_at: now,
    merged_into: null,
    created_via: owner.createdVia ?? (owner.userId ? 'account' : 'web'),
    closed_at: null,
    channel_secret: 'a'.repeat(48),
  };
  state.threads.push(row);
  state.messages.push({
    id: randomUUID(),
    thread_id: row.id,
    sender_type: 'system',
    body: 'أهلاً بك في آني',
    created_at: now,
    idempotency_key: 'welcome',
    attachment_id: null,
  });
  return row;
}

function threadJson(row: Row, extra: Row = {}): Row {
  return {
    id: row.id,
    userId: row.user_id,
    guestIdentityId: row.guest_identity_id,
    createdAt: row.created_at,
    lastActivityAt: row.last_activity_at,
    expiresAt: row.expires_at,
    status: row.status,
    createdVia: row.created_via,
    welcomeCreatedAt: row.welcome_created_at,
    channelTopic: `support:${row.id}:${row.channel_secret}`,
    ...extra,
  };
}

function matchesFilters(row: Row, url: URL): boolean {
  for (const key of ['id', 'token_hash', 'thread_id', 'processed_at', 'claim_token']) {
    const filter = url.searchParams.get(key);
    if (!filter) continue;
    if (filter === 'is.null') {
      if (row[key] !== null && row[key] !== undefined) return false;
    } else if (filter.startsWith('eq.')) {
      if (String(row[key] ?? '') !== filter.slice(3)) return false;
    }
  }
  return true;
}

function tableFor(name: string): Row[] | null {
  switch (name) {
    case 'support_guest_identities': return state.guestIdentities;
    case 'support_threads': return state.threads;
    case 'support_messages': return state.messages;
    case 'support_attachments': return state.attachments;
    case 'support_attachment_deletion_outbox': return state.outbox;
    default: return null;
  }
}

function requirePermission(authorization: string | undefined, permission: string): boolean {
  const userId = userFromAuthorization(authorization);
  if (!userId) return false;
  return state.permissions.get(userId)?.has(permission) === true;
}

function handleRpc(name: string, params: Row, authorization: string | undefined): { status: number; body: unknown } {
  const authHeader = String(authorization || '');
  state.rpcCalls.push({ name, params, authorization: authHeader });

  if (name === 'aani_cleanup_expired_media_records') {
    return { status: 200, body: { stories: 0, messages: 0, notifications: 0 } };
  }

  if (name === 'aani_claim_media_deletion_jobs') {
    return { status: 200, body: [] };
  }

  if (name === 'aani_support_ensure_thread') {
    const userId = typeof params.p_user_id === 'string' ? params.p_user_id : null;
    const guestId = typeof params.p_guest_identity_id === 'string' ? params.p_guest_identity_id : null;
    const thread = activeThreadFor({ userId, guestIdentityId: guestId })
      ?? createThreadRow({ userId, guestIdentityId: guestId, createdVia: String(params.p_created_via || 'web') });
    return { status: 200, body: threadJson(thread) };
  }

  if (name === 'aani_support_post_user_message') {
    const thread = state.threads.find((row) => row.id === params.p_thread_id && row.closed_at === null && row.merged_into === null);
    if (!thread) return { status: 404, body: { code: 'P0002', message: 'thread not found' } };
    const key = typeof params.p_idempotency_key === 'string' && params.p_idempotency_key ? params.p_idempotency_key : null;
    if (key) {
      const existing = state.messages.find((row) => row.thread_id === thread.id && row.idempotency_key === key);
      if (existing) {
        return { status: 200, body: { id: existing.id, createdAt: existing.created_at, duplicate: true } };
      }
    }
    const attachmentId = typeof params.p_attachment_id === 'string' ? params.p_attachment_id : null;
    if (attachmentId) {
      const attachment = state.attachments.find((row) => row.id === attachmentId && row.thread_id === thread.id && row.message_id === null);
      if (!attachment) return { status: 403, body: { code: '42501', message: 'attachment invalid' } };
    }
    const now = new Date().toISOString();
    const message: Row = {
      id: randomUUID(),
      thread_id: thread.id,
      sender_type: 'user',
      body: String(params.p_body || ''),
      created_at: now,
      idempotency_key: key,
      attachment_id: attachmentId,
    };
    state.messages.push(message);
    thread.status = 'pending';
    thread.last_activity_at = now;
    if (attachmentId) {
      const attachment = state.attachments.find((row) => row.id === attachmentId);
      if (attachment) attachment.message_id = message.id;
    }
    return { status: 200, body: { id: message.id, createdAt: now, duplicate: false } };
  }

  if (name === 'aani_support_link_guest') {
    const userId = String(params.p_user_id || '');
    const identity = state.guestIdentities.find((row) => row.token_hash === params.p_token_hash && row.revoked_at === null);
    if (!identity) {
      const thread = activeThreadFor({ userId }) ?? createThreadRow({ userId });
      return { status: 200, body: threadJson(thread, { linked: false }) };
    }
    identity.revoked_at = new Date().toISOString();
    identity.linked_user_id = userId;
    const source = activeThreadFor({ guestIdentityId: identity.id });
    const target = activeThreadFor({ userId }) ?? createThreadRow({ userId });
    if (source && source.id !== target.id) {
      for (const message of state.messages.filter((row) => row.thread_id === source.id)) {
        const duplicate = message.idempotency_key
          ? state.messages.find((row) => row.thread_id === target.id && row.idempotency_key === message.idempotency_key)
          : undefined;
        if (duplicate) {
          state.messages = state.messages.filter((row) => row.id !== message.id);
        } else {
          message.thread_id = target.id;
        }
      }
      for (const attachment of state.attachments) {
        if (attachment.thread_id === source.id) attachment.thread_id = target.id;
      }
      source.merged_into = target.id;
      source.closed_at = new Date().toISOString();
      source.status = 'closed';
    }
    return { status: 200, body: threadJson(target, { linked: true }) };
  }

  if (name === 'aani_support_revoke_guest') {
    const identity = state.guestIdentities.find((row) => row.token_hash === params.p_token_hash && row.revoked_at === null);
    if (identity) identity.revoked_at = new Date().toISOString();
    return { status: 200, body: Boolean(identity) };
  }

  if (name === 'aani_admin_has_permission') {
    const userId = userFromAuthorization(authorization);
    const allowed = Boolean(userId && state.permissions.get(userId)?.has(String(params.p_permission || '')));
    return { status: 200, body: allowed };
  }

  if (name === 'aani_admin_support_threads') {
    if (!requirePermission(authorization, 'admin.support_chats.manage')) {
      return { status: 403, body: { code: '42501', message: 'ADMIN_PERMISSION_REQUIRED' } };
    }
    const rows = state.threads.filter((thread) => thread.merged_into === null).map((thread) => ({
      id: thread.id,
      status: thread.status,
      createdAt: thread.created_at,
      lastActivityAt: thread.last_activity_at,
      expiresAt: thread.expires_at,
      createdVia: thread.created_via,
      messageCount: state.messages.filter((message) => message.thread_id === thread.id).length,
      lastMessage: 'آخر رسالة',
      waitingForSupport: false,
      requester: { kind: thread.user_id ? 'account' : 'guest', userId: thread.user_id, fullName: null, username: null, avatarUrl: null },
    }));
    return { status: 200, body: { total: rows.length, limit: 10, offset: 0, rows } };
  }

  if (name === 'aani_admin_support_thread') {
    if (!requirePermission(authorization, 'admin.support_chats.manage')) {
      return { status: 403, body: { code: '42501', message: 'ADMIN_PERMISSION_REQUIRED' } };
    }
    const thread = state.threads.find((row) => row.id === params.p_thread_id && row.merged_into === null);
    if (!thread) return { status: 404, body: { code: 'P0002', message: 'SUPPORT_THREAD_NOT_FOUND' } };
    return {
      status: 200,
      body: {
        id: thread.id,
        status: thread.status,
        createdAt: thread.created_at,
        lastActivityAt: thread.last_activity_at,
        expiresAt: thread.expires_at,
        createdVia: thread.created_via,
        requester: { kind: thread.user_id ? 'account' : 'guest', userId: thread.user_id, fullName: null, username: null, avatarUrl: null },
        messages: state.messages
          .filter((message) => message.thread_id === thread.id)
          .map((message) => ({
            id: message.id,
            senderType: message.sender_type,
            body: message.body,
            createdAt: message.created_at,
            idempotencyKey: message.idempotency_key,
            attachment: null,
          })),
      },
    };
  }

  if (name === 'aani_admin_support_reply') {
    if (!requirePermission(authorization, 'admin.support_chats.manage')) {
      return { status: 403, body: { code: '42501', message: 'ADMIN_PERMISSION_REQUIRED' } };
    }
    const thread = state.threads.find((row) => row.id === params.p_thread_id && row.merged_into === null);
    if (!thread) return { status: 404, body: { code: 'P0002', message: 'SUPPORT_THREAD_NOT_FOUND' } };
    const key = typeof params.p_idempotency_key === 'string' && params.p_idempotency_key ? params.p_idempotency_key : null;
    if (key) {
      const existing = state.messages.find((row) => row.thread_id === thread.id && row.idempotency_key === key);
      if (existing) return { status: 200, body: { id: existing.id, createdAt: existing.created_at, duplicate: true } };
    }
    const now = new Date().toISOString();
    const message: Row = {
      id: randomUUID(),
      thread_id: thread.id,
      sender_type: 'support',
      body: String(params.p_body || ''),
      created_at: now,
      idempotency_key: key,
      attachment_id: null,
    };
    state.messages.push(message);
    thread.status = 'open';
    thread.closed_at = null;
    thread.last_activity_at = now;
    return { status: 200, body: { id: message.id, createdAt: now, duplicate: false } };
  }

  if (name === 'aani_admin_support_set_status') {
    if (!requirePermission(authorization, 'admin.support_chats.manage')) {
      return { status: 403, body: { code: '42501', message: 'ADMIN_PERMISSION_REQUIRED' } };
    }
    const thread = state.threads.find((row) => row.id === params.p_thread_id && row.merged_into === null);
    if (!thread) return { status: 404, body: { code: 'P0002', message: 'SUPPORT_THREAD_NOT_FOUND' } };
    thread.status = params.p_status;
    thread.closed_at = params.p_status === 'closed' ? new Date().toISOString() : null;
    return { status: 200, body: { id: thread.id, status: thread.status } };
  }

  if (name === 'aani_admin_support_attachment') {
    if (!requirePermission(authorization, 'admin.support_chats.manage')) {
      return { status: 403, body: { code: '42501', message: 'ADMIN_PERMISSION_REQUIRED' } };
    }
    const attachment = state.attachments.find((row) => row.id === params.p_attachment_id);
    if (!attachment) return { status: 404, body: { code: 'P0002', message: 'SUPPORT_ATTACHMENT_NOT_FOUND' } };
    return {
      status: 200,
      body: {
        id: attachment.id,
        threadId: attachment.thread_id,
        storagePath: attachment.storage_path,
        fileName: attachment.file_name,
        mimeType: attachment.mime_type,
        fileSize: attachment.file_size,
      },
    };
  }

  if (name === 'aani_support_cleanup_expired') {
    if (state.supportCleanupRpcFailure) {
      return { status: 500, body: { message: 'cleanup rpc failed' } };
    }
    const limit = Math.max(1, Number(params.p_limit || 200));
    const expired = state.threads.filter((thread) => Date.parse(String(thread.expires_at)) <= Date.now()).slice(0, limit);
    const ids = new Set(expired.map((thread) => thread.id));
    const messageCount = state.messages.filter((message) => ids.has(message.thread_id)).length;
    const attachments = state.attachments.filter((attachment) => ids.has(attachment.thread_id));
    for (const attachment of attachments) {
      state.outbox.push({
        id: randomUUID(),
        storage_path: attachment.storage_path,
        created_at: new Date().toISOString(),
        attempts: 0,
        processed_at: null,
        last_error: null,
        claim_token: null,
        claimed_at: null,
      });
    }
    state.attachments = state.attachments.filter((attachment) => !ids.has(attachment.thread_id));
    state.messages = state.messages.filter((message) => !ids.has(message.thread_id));
    state.threads = state.threads.filter((thread) => !ids.has(thread.id));
    return { status: 200, body: { threads: expired.length, messages: messageCount, attachments: attachments.length } };
  }

  if (name === 'aani_support_claim_deletion_outbox') {
    if (state.claimOverride) return { status: 200, body: state.claimOverride };
    const batch = Math.max(1, Math.min(Number(params.p_batch || 50), 200));
    const leaseMinutes = Math.max(1, Number(params.p_lease_minutes || 30));
    const cutoff = Date.now() - leaseMinutes * 60_000;
    const claimed: Row[] = [];
    for (const row of state.outbox) {
      if (claimed.length >= batch) break;
      if (row.processed_at !== null) continue;
      const leaseActive = row.claim_token && row.claimed_at && Date.parse(String(row.claimed_at)) >= cutoff;
      if (leaseActive) continue;
      row.claim_token = randomUUID();
      row.claimed_at = new Date().toISOString();
      claimed.push({
        id: row.id,
        storagePath: row.storage_path,
        attempts: row.attempts,
        claimToken: row.claim_token,
      });
    }
    return { status: 200, body: claimed };
  }

  return { status: 404, body: { message: `unknown rpc: ${name}` } };
}

async function handleFakeRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const method = req.method ?? 'GET';

  if (url.pathname === '/auth/v1/user') {
    const userId = userFromAuthorization(req.headers.authorization);
    if (!userId) return json(res, 401, { message: 'invalid session' });
    return json(res, 200, { id: userId });
  }

  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    const name = decodeURIComponent(url.pathname.slice('/rest/v1/rpc/'.length));
    const params = method === 'POST' ? await readJson(req) : {};
    const result = handleRpc(name, params, req.headers.authorization);
    return json(res, result.status, result.body);
  }

  if (url.pathname.startsWith('/rest/v1/')) {
    const tableName = url.pathname.slice('/rest/v1/'.length);
    const table = tableFor(tableName);
    if (!table) return json(res, 404, { message: `unknown table ${tableName}` });
    if (method === 'GET') {
      const rows = table.filter((row) => matchesFilters(row, url));
      const limit = Number(url.searchParams.get('limit') || rows.length);
      return json(res, 200, rows.slice(0, Number.isFinite(limit) ? limit : rows.length));
    }
    if (method === 'POST') {
      const body = await readJson(req);
      if (tableName === 'support_attachments' && state.insertAttachmentFailure) {
        return json(res, 500, { message: 'insert failed' });
      }
      const row: Row = {
        id: randomUUID(),
        created_at: new Date().toISOString(),
        ...(tableName === 'support_attachment_deletion_outbox'
          ? { attempts: 0, processed_at: null, last_error: null, claim_token: null, claimed_at: null }
          : {}),
        ...(tableName === 'support_guest_identities' ? { revoked_at: null, linked_user_id: null } : {}),
        ...body,
      };
      table.push(row);
      return json(res, 201, [row]);
    }
    if (method === 'PATCH') {
      const body = await readJson(req);
      if (tableName === 'support_attachment_deletion_outbox' && state.outboxProcessedPatchFailure
        && Object.prototype.hasOwnProperty.call(body, 'processed_at')) {
        return json(res, 500, { message: 'outbox update failed' });
      }
      if (tableName === 'support_attachment_deletion_outbox' && state.outboxReleasePatchFailure
        && Object.prototype.hasOwnProperty.call(body, 'attempts')) {
        return json(res, 500, { message: 'outbox release failed' });
      }
      if (tableName === 'support_attachment_deletion_outbox' && state.stealOutboxClaimBeforePatch) {
        const idFilter = url.searchParams.get('id');
        const claimFilter = url.searchParams.get('claim_token');
        for (const row of table) {
          if (!idFilter?.startsWith('eq.') || String(row.id) !== idFilter.slice(3)) continue;
          if (claimFilter?.startsWith('eq.') && String(row.claim_token ?? '') === claimFilter.slice(3)) {
            row.claim_token = 'other-worker-token';
          }
        }
      }
      const updated: Row[] = [];
      for (const row of table.filter((item) => matchesFilters(item, url))) {
        Object.assign(row, body);
        updated.push({ ...row });
      }
      const prefer = String(req.headers.prefer || '');
      if (prefer.includes('return=representation')) {
        return json(res, 200, updated);
      }
      res.writeHead(204);
      res.end();
      return;
    }
    if (method === 'DELETE') {
      res.writeHead(204);
      res.end();
      return;
    }
  }

  if (url.pathname.startsWith('/storage/v1/object/sign/support-attachments/')) {
    return json(res, 200, { signedURL: '/object/signed/support-test' });
  }

  if (url.pathname.startsWith('/storage/v1/object/support-attachments/')) {
    const encoded = url.pathname.slice('/storage/v1/object/support-attachments/'.length);
    const path = encoded.split('/').map(decodeURIComponent).join('/');
    if (method === 'POST' || method === 'PUT') {
      const body = await readBody(req);
      if (state.storagePutStatus >= 400) {
        return json(res, state.storagePutStatus, { message: 'upload failed' });
      }
      state.storageUploads.push({ path, bytes: body.length });
      return json(res, 200, { Key: `support-attachments/${path}` });
    }
    if (method === 'DELETE') {
      const status = state.storageDeleteStatus.get(path) ?? 200;
      state.storageDeletes.push({ path, status });
      if (status >= 400) return json(res, status, { message: 'storage delete failed' });
      res.writeHead(status);
      res.end();
      return;
    }
  }

  return json(res, 404, { message: 'not found' });
}

before(async () => {
  fakeSupabase = await start(createServer((req, res) => {
    void handleFakeRequest(req, res).catch((error) => {
      json(res, 500, { message: error instanceof Error ? error.message : 'fake server error' });
    });
  }));
  process.env['SUPABASE_URL'] = `http://127.0.0.1:${portOf(fakeSupabase)}`;
  delete process.env['VITE_SUPABASE_URL'];
  process.env['SUPABASE_SERVICE_ROLE_KEY'] = SERVICE_KEY;
  process.env['AANI_MEDIA_CLEANUP_SECRET'] = CLEANUP_SECRET;
  delete process.env['AANI_SUPPORT_CLEANUP_SECRET'];

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', supportRouter);
  app.use('/api', mediaCleanupRouter);
  api = await start(app.listen(0, '127.0.0.1') as unknown as Server);
  apiBase = `http://127.0.0.1:${portOf(api)}`;
});

beforeEach(() => {
  resetState();
});

after(async () => {
  await new Promise<void>((resolve) => api.close(() => resolve()));
  await new Promise<void>((resolve) => fakeSupabase.close(() => resolve()));
});

function seedGuest(token: string): { identityId: string; threadId: string } {
  const identityId = randomUUID();
  state.guestIdentities.push({
    id: identityId,
    token_hash: hashGuestToken(token),
    platform: 'web',
    revoked_at: null,
    linked_user_id: null,
  });
  const thread = createThreadRow({ guestIdentityId: identityId });
  return { identityId, threadId: thread.id };
}

const guestCookie = (token: string) => ({ cookie: `aani_support_guest=${token}` });

const VALID_PNG = Buffer.concat([bytesOf(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), Buffer.alloc(32)]);

function rawPost(path: string, headers: Record<string, string>, body: Buffer): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, apiBase);
    let settled = false;
    const finish = (value: { status: number; text: string }) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const request = httpRequest({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: 'POST',
      headers: { ...headers, 'content-length': String(body.length) },
    }, (response) => {
      let text = '';
      response.on('data', (chunk) => { text += String(chunk); });
      response.on('end', () => finish({ status: response.statusCode ?? 0, text }));
    });
    request.on('error', (error) => {
      if (!settled) reject(error);
    });
    request.end(body);
  });
}

test('رفع الملف: طلب غير مصادق يُرفض قبل قراءة الجسم (جسم أكبر من 5MB يعطي 401 لا 413)', async () => {
  const { threadId } = seedGuest(GUEST_TOKEN_A);
  const huge = Buffer.concat([VALID_PNG, Buffer.alloc(SUPPORT_MAX_FILE_BYTES + 1024)]);
  const result = await rawPost('/api/support/attachments', {
    'content-type': 'image/png',
    'x-aani-thread-id': threadId,
    'x-aani-file-name': 'big.png',
  }, huge);
  assert.equal(result.status, 401, result.text);
  assert.equal(state.storageUploads.length, 0);
});

test('رفع الملف: ملكية المحادثة تُفحص قبل قراءة الجسم (محادثة زائر آخر تعطي 404 لا 413)', async () => {
  seedGuest(GUEST_TOKEN_A);
  const other = seedGuest(GUEST_TOKEN_B);
  const huge = Buffer.concat([VALID_PNG, Buffer.alloc(SUPPORT_MAX_FILE_BYTES + 1024)]);
  const result = await rawPost('/api/support/attachments', {
    ...guestCookie(GUEST_TOKEN_A),
    'content-type': 'image/png',
    'x-aani-thread-id': other.threadId,
    'x-aani-file-name': 'big.png',
  }, huge);
  assert.equal(result.status, 404, result.text);
  assert.equal(state.storageUploads.length, 0);
});

test('رفع الملف: أكبر من 5MB يُرفض 413 بعد نجاح التحقق', async () => {
  const { threadId } = seedGuest(GUEST_TOKEN_A);
  const tooLarge = Buffer.concat([VALID_PNG, Buffer.alloc(SUPPORT_MAX_FILE_BYTES)]);
  assert.ok(tooLarge.length > SUPPORT_MAX_FILE_BYTES);
  const response = await fetch(`${apiBase}/api/support/attachments`, {
    method: 'POST',
    headers: {
      ...guestCookie(GUEST_TOKEN_A),
      'content-type': 'image/png',
      'x-aani-thread-id': threadId,
      'x-aani-file-name': encodeURIComponent('big.png'),
    },
    body: tooLarge,
  });
  assert.equal(response.status, 413);
  assert.equal(state.storageUploads.length, 0);
});

test('رفع الملف: الملف المزيف أو MIME غير المطابق يُرفض ولا يُرفع إلى Storage', async () => {
  const { threadId } = seedGuest(GUEST_TOKEN_A);
  const htmlAsTxt = await fetch(`${apiBase}/api/support/attachments`, {
    method: 'POST',
    headers: {
      ...guestCookie(GUEST_TOKEN_A),
      'content-type': 'text/plain',
      'x-aani-thread-id': threadId,
      'x-aani-file-name': encodeURIComponent('page.txt'),
    },
    body: Buffer.from('<!DOCTYPE html><html><script>alert(1)</script></html>'),
  });
  assert.equal(htmlAsTxt.status, 400);

  const fakePng = await fetch(`${apiBase}/api/support/attachments`, {
    method: 'POST',
    headers: {
      ...guestCookie(GUEST_TOKEN_A),
      'content-type': 'image/png',
      'x-aani-thread-id': threadId,
      'x-aani-file-name': encodeURIComponent('fake.png'),
    },
    body: Buffer.from('not a real png'),
  });
  assert.equal(fakePng.status, 400);

  const mismatch = await fetch(`${apiBase}/api/support/attachments`, {
    method: 'POST',
    headers: {
      ...guestCookie(GUEST_TOKEN_A),
      'content-type': 'application/pdf',
      'x-aani-thread-id': threadId,
      'x-aani-file-name': encodeURIComponent('photo.png'),
    },
    body: VALID_PNG,
  });
  assert.equal(mismatch.status, 400);
  assert.equal(state.storageUploads.length, 0);
});

test('رفع الملف: الصحيح ينجح، وفشل إدخال السجل بعد الرفع يحاول حذف الملف المرفوع', async () => {
  const { threadId } = seedGuest(GUEST_TOKEN_A);
  const ok = await fetch(`${apiBase}/api/support/attachments`, {
    method: 'POST',
    headers: {
      ...guestCookie(GUEST_TOKEN_A),
      'content-type': 'image/png',
      'x-aani-thread-id': threadId,
      'x-aani-file-name': encodeURIComponent('image.png'),
    },
    body: VALID_PNG,
  });
  assert.equal(ok.status, 201);
  const payload = await ok.json() as { success: boolean; attachment: Row };
  assert.equal(payload.success, true);
  assert.equal(payload.attachment.fileName, 'image.png');
  assert.equal(state.storageUploads.length, 1);
  assert.equal(state.attachments.length, 1);

  state.insertAttachmentFailure = true;
  const failed = await fetch(`${apiBase}/api/support/attachments`, {
    method: 'POST',
    headers: {
      ...guestCookie(GUEST_TOKEN_A),
      'content-type': 'image/png',
      'x-aani-thread-id': threadId,
      'x-aani-file-name': encodeURIComponent('image2.png'),
    },
    body: VALID_PNG,
  });
  assert.equal(failed.status, 500);
  assert.equal(state.storageUploads.length, 2);
  const uploadedPath = state.storageUploads[1].path;
  assert.ok(
    state.storageDeletes.some((entry) => entry.path === uploadedPath),
    'فشل الإدخال يجب أن يتبع محاولة حذف الملف المرفوع',
  );
});

test('الملكية: رسالة إلى محادثة زائر آخر تُرفض، ومرفق زائر آخر لا يُوقّع', async () => {
  const guestA = seedGuest(GUEST_TOKEN_A);
  const guestB = seedGuest(GUEST_TOKEN_B);
  const attachmentId = randomUUID();
  state.attachments.push({
    id: attachmentId,
    thread_id: guestB.threadId,
    message_id: null,
    storage_path: `${guestB.threadId}/x/file.png`,
    file_name: 'file.png',
    mime_type: 'image/png',
    file_size: 40,
    created_at: new Date().toISOString(),
  });

  const send = await fetch(`${apiBase}/api/support/messages`, {
    method: 'POST',
    headers: { ...guestCookie(GUEST_TOKEN_A), 'content-type': 'application/json' },
    body: JSON.stringify({ threadId: guestB.threadId, body: 'رسالة غريبة', idempotencyKey: 'k1' }),
  });
  assert.equal(send.status, 404);

  const sign = await fetch(`${apiBase}/api/support/attachments/${attachmentId}/url`, {
    headers: guestCookie(GUEST_TOKEN_A),
  });
  assert.equal(sign.status, 403);

  const own = await fetch(`${apiBase}/api/support/attachments/${attachmentId}/url`, {
    headers: guestCookie(GUEST_TOKEN_B),
  });
  assert.equal(own.status, 200);
  const ownBody = await own.json() as { url: string };
  assert.ok(ownBody.url.includes('/storage/v1/object/signed/support-test'));

  const sentToOther = await fetch(`${apiBase}/api/support/messages`, {
    method: 'POST',
    headers: { ...guestCookie(GUEST_TOKEN_B), 'content-type': 'application/json' },
    body: JSON.stringify({ threadId: guestA.threadId, body: 'x' }),
  });
  assert.equal(sentToOther.status, 404);
});

test('مسارات الإدارة: تتطلب admin.support_chats.manage خادمياً ولا تُمنح تلقائياً ولا من صلاحية أخرى', async () => {
  const threadId = seedGuest(GUEST_TOKEN_A).threadId;

  const noAuth = await fetch(`${apiBase}/api/support/admin/threads`);
  assert.equal(noAuth.status, 403);
  assert.equal(state.rpcCalls.some((call) => call.name === 'aani_admin_support_threads'), false);

  state.rpcCalls = [];
  const denied = await fetch(`${apiBase}/api/support/admin/threads`, {
    headers: { authorization: 'Bearer token-admin-denied' },
  });
  assert.equal(denied.status, 403);
  assert.ok(state.rpcCalls.some((call) => (
    call.name === 'aani_admin_has_permission' && call.params.p_permission === 'admin.support_chats.manage'
  )));
  assert.equal(state.rpcCalls.some((call) => call.name === 'aani_admin_support_threads'), false);

  // صلاحية لوحة أخرى لا تمنح صلاحية الدعم.
  const other = await fetch(`${apiBase}/api/support/admin/threads`, {
    headers: { authorization: 'Bearer token-admin-other' },
  });
  assert.equal(other.status, 403);

  // الرد وتفاصيل المحادثة وتغيير الحالة وروابط المرفقات تُرفض أيضاً بلا الصلاحية.
  state.rpcCalls = [];
  const deniedDetails = await fetch(`${apiBase}/api/support/admin/threads/${threadId}`, {
    headers: { authorization: 'Bearer token-admin-denied' },
  });
  assert.equal(deniedDetails.status, 403);
  const deniedReply = await fetch(`${apiBase}/api/support/admin/threads/${threadId}/reply`, {
    method: 'POST',
    headers: { authorization: 'Bearer token-admin-denied', 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'رد', idempotencyKey: 'denied-key' }),
  });
  assert.equal(deniedReply.status, 403);
  const deniedStatus = await fetch(`${apiBase}/api/support/admin/threads/${threadId}/status`, {
    method: 'PATCH',
    headers: { authorization: 'Bearer token-admin-denied', 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'closed' }),
  });
  assert.equal(deniedStatus.status, 403);
  const deniedAttachment = await fetch(`${apiBase}/api/support/admin/attachments/${randomUUID()}/url`, {
    headers: { authorization: 'Bearer token-admin-denied' },
  });
  assert.equal(deniedAttachment.status, 403);
  assert.equal(state.rpcCalls.some((call) => call.name === 'aani_admin_support_reply'), false);
  assert.equal(state.rpcCalls.some((call) => call.name === 'aani_admin_support_thread'), false);
  assert.equal(state.rpcCalls.some((call) => call.name === 'aani_admin_support_set_status'), false);
  assert.equal(state.rpcCalls.some((call) => call.name === 'aani_admin_support_attachment'), false);

  state.rpcCalls = [];
  const allowed = await fetch(`${apiBase}/api/support/admin/threads`, {
    headers: { authorization: 'Bearer token-admin-allowed' },
  });
  assert.equal(allowed.status, 200);
  const permissionCall = state.rpcCalls.find((call) => call.name === 'aani_admin_has_permission');
  assert.ok(permissionCall);
  assert.equal(permissionCall?.authorization, 'Bearer token-admin-allowed');
  assert.notEqual(permissionCall?.authorization, `Bearer ${SERVICE_KEY}`);
  assert.equal(permissionCall?.params.p_permission, 'admin.support_chats.manage');

  // الرد الإداري وتغيير الحالة وروابط المرفقات تعمل للمصرح فقط.
  const reply = await fetch(`${apiBase}/api/support/admin/threads/${threadId}/reply`, {
    method: 'POST',
    headers: { authorization: 'Bearer token-admin-allowed', 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'رد الدعم', idempotencyKey: 'admin-key-1' }),
  });
  assert.equal(reply.status, 200);
  const replyDuplicate = await fetch(`${apiBase}/api/support/admin/threads/${threadId}/reply`, {
    method: 'POST',
    headers: { authorization: 'Bearer token-admin-allowed', 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'رد الدعم', idempotencyKey: 'admin-key-1' }),
  });
  assert.equal(replyDuplicate.status, 200);
  const replyDupeBody = await replyDuplicate.json() as { data: { duplicate: boolean } };
  assert.equal(replyDupeBody.data.duplicate, true);
  assert.equal(state.messages.filter((message) => message.idempotency_key === 'admin-key-1').length, 1);

  const close = await fetch(`${apiBase}/api/support/admin/threads/${threadId}/status`, {
    method: 'PATCH',
    headers: { authorization: 'Bearer token-admin-allowed', 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'closed' }),
  });
  assert.equal(close.status, 200);
  const closedThread = state.threads.find((thread) => thread.id === threadId);
  assert.equal(closedThread?.status, 'closed');
  assert.ok(closedThread?.closed_at);

  const attachmentId = randomUUID();
  state.attachments.push({
    id: attachmentId,
    thread_id: threadId,
    message_id: null,
    storage_path: `${threadId}/a/doc.pdf`,
    file_name: 'doc.pdf',
    mime_type: 'application/pdf',
    file_size: 10,
    created_at: new Date().toISOString(),
  });
  const adminSign = await fetch(`${apiBase}/api/support/admin/attachments/${attachmentId}/url`, {
    headers: { authorization: 'Bearer token-admin-allowed' },
  });
  assert.equal(adminSign.status, 200);
  const adminDeniedSign = await fetch(`${apiBase}/api/support/admin/attachments/${attachmentId}/url`, {
    headers: { authorization: 'Bearer token-admin-denied' },
  });
  assert.equal(adminDeniedSign.status, 403);
});

test('معالج Outbox: حذف ناجح و404 يعتبران نجاحاً وتُسجَّل processed_at', async () => {
  const config = { url: `http://127.0.0.1:${portOf(fakeSupabase)}`, serviceRoleKey: SERVICE_KEY };
  state.outbox.push(
    { id: randomUUID(), storage_path: 'a/one.png', created_at: new Date().toISOString(), attempts: 0, processed_at: null, last_error: null, claim_token: null, claimed_at: null },
    { id: randomUUID(), storage_path: 'a/two.png', created_at: new Date().toISOString(), attempts: 0, processed_at: null, last_error: null, claim_token: null, claimed_at: null },
  );
  state.storageDeleteStatus.set('a/two.png', 404);

  const stats = await processSupportDeletionOutbox(config);
  assert.equal(stats.claimed, 2);
  assert.equal(stats.processed, 2);
  assert.equal(stats.failed, 0);
  assert.ok(state.outbox.every((row) => row.processed_at !== null && row.last_error === null));
});

test('معالج Outbox: فشل 500 لا يسجل processed_at ويزيد attempts ويحرر الحجز ثم تنجح إعادة المحاولة', async () => {
  const config = { url: `http://127.0.0.1:${portOf(fakeSupabase)}`, serviceRoleKey: SERVICE_KEY };
  const id = randomUUID();
  state.outbox.push({ id, storage_path: 'b/fail.png', created_at: new Date().toISOString(), attempts: 0, processed_at: null, last_error: null, claim_token: null, claimed_at: null });
  state.storageDeleteStatus.set('b/fail.png', 500);

  const first = await processSupportDeletionOutbox(config);
  assert.equal(first.processed, 0);
  assert.equal(first.failed, 1);
  const rowAfterFail = state.outbox.find((row) => row.id === id);
  assert.equal(rowAfterFail?.processed_at, null);
  assert.equal(rowAfterFail?.attempts, 1);
  assert.equal(rowAfterFail?.claim_token, null);
  assert.ok(typeof rowAfterFail?.last_error === 'string' && rowAfterFail.last_error.length > 0);
  assert.equal(String(rowAfterFail?.last_error).includes(SERVICE_KEY), false);

  state.storageDeleteStatus.set('b/fail.png', 200);
  const second = await processSupportDeletionOutbox(config);
  assert.equal(second.processed, 1);
  assert.equal(second.failed, 0);
  const rowAfterRetry = state.outbox.find((row) => row.id === id);
  assert.ok(rowAfterRetry?.processed_at);
  assert.equal(rowAfterRetry?.attempts, 1);
});

test('معالج Outbox: عاملان متزامنان لا يعالجان الصف نفسه ولا يحذفان الملف مرتين', async () => {
  const config = { url: `http://127.0.0.1:${portOf(fakeSupabase)}`, serviceRoleKey: SERVICE_KEY };
  const id = randomUUID();
  state.outbox.push({ id, storage_path: 'c/same.png', created_at: new Date().toISOString(), attempts: 0, processed_at: null, last_error: null, claim_token: null, claimed_at: null });

  const [a, b] = await Promise.all([
    processSupportDeletionOutbox(config),
    processSupportDeletionOutbox(config),
  ]);
  assert.equal(a.claimed + b.claimed, 1);
  assert.equal(a.processed + b.processed, 1);
  assert.equal(state.storageDeletes.filter((entry) => entry.path === 'c/same.png').length, 1);
  assert.ok(state.outbox.find((row) => row.id === id)?.processed_at);
});

test('معالج Outbox: فشل تحديث Outbox بعد حذف الملف لا يُعلن نجاحاً، والمحاولة التالية تؤكد 404', async () => {
  const config = { url: `http://127.0.0.1:${portOf(fakeSupabase)}`, serviceRoleKey: SERVICE_KEY };
  const id = randomUUID();
  state.outbox.push({ id, storage_path: 'd/late.png', created_at: new Date().toISOString(), attempts: 0, processed_at: null, last_error: null, claim_token: null, claimed_at: null });
  state.storageDeleteStatus.set('d/late.png', 404);
  state.outboxProcessedPatchFailure = true;

  const first = await processSupportDeletionOutbox(config);
  assert.equal(first.processed, 0);
  assert.equal(first.failed, 1);
  assert.equal(first.errors, 1);
  const row = state.outbox.find((item) => item.id === id);
  assert.equal(row?.processed_at, null);
  assert.ok(row?.claim_token);
  assert.equal(state.storageDeletes.length, 1);

  // بعد انتهاء الإيجار: الملف محذوف مسبقاً (404) فتُؤكَّد المعالجة.
  state.outboxProcessedPatchFailure = false;
  row!.claimed_at = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const second = await processSupportDeletionOutbox(config);
  assert.equal(second.processed, 1);
  assert.equal(second.failed, 0);
  assert.ok(state.outbox.find((item) => item.id === id)?.processed_at);
  assert.equal(state.storageDeletes.length, 2);
});

test('نقطة purge-expired: بلا السر الصحيح تُرفض ولا تحذف أي ملف، وبالسر الصحيح تعالج Outbox وتصرح بالفشل', async () => {
  const config = { url: `http://127.0.0.1:${portOf(fakeSupabase)}`, serviceRoleKey: SERVICE_KEY };
  state.outbox.push(
    { id: randomUUID(), storage_path: 'e/ok.png', created_at: new Date().toISOString(), attempts: 0, processed_at: null, last_error: null, claim_token: null, claimed_at: null },
    { id: randomUUID(), storage_path: 'e/bad.png', created_at: new Date().toISOString(), attempts: 0, processed_at: null, last_error: null, claim_token: null, claimed_at: null },
  );
  state.storageDeleteStatus.set('e/bad.png', 500);

  const noSecret = await fetch(`${apiBase}/api/support/purge-expired`, { method: 'POST' });
  assert.equal(noSecret.status, 403);
  assert.equal(state.storageDeletes.length, 0);
  assert.equal(state.outbox.every((row) => row.processed_at === null), true);

  const wrongSecret = await fetch(`${apiBase}/api/support/purge-expired`, {
    method: 'POST',
    headers: { 'x-aani-cleanup-secret': 'wrong-secret' },
  });
  assert.equal(wrongSecret.status, 403);
  assert.equal(state.storageDeletes.length, 0);

  const response = await fetch(`${apiBase}/api/support/purge-expired`, {
    method: 'POST',
    headers: { 'x-aani-cleanup-secret': CLEANUP_SECRET },
  });
  assert.equal(response.status, 200);
  const body = await response.json() as { success: boolean; files: { deleted: number; failed: number; errors: number } };
  assert.equal(body.files.deleted, 1);
  assert.equal(body.files.failed, 1);
  assert.equal(body.success, false, 'دورة فيها ملف فاشل لا تُعلن نجاحاً كاملاً');

  state.storageDeleteStatus.set('e/bad.png', 200);
  state.outbox.find((row) => row.storage_path === 'e/bad.png')!.claimed_at = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const cycle = await runSupportCleanupCycle(config);
  assert.equal(cycle.success, true);
  assert.equal(cycle.outbox.processed, 1);

  // المحادثات المنتهية تُنظف صفوفها وتُدرج مرفقاتها في Outbox.
  const expired = seedGuest(GUEST_TOKEN_A);
  state.threads.find((thread) => thread.id === expired.threadId)!.expires_at = new Date(Date.now() - 60_000).toISOString();
  state.attachments.push({
    id: randomUUID(),
    thread_id: expired.threadId,
    message_id: null,
    storage_path: 'expired/file.pdf',
    file_name: 'file.pdf',
    mime_type: 'application/pdf',
    file_size: 10,
    created_at: new Date().toISOString(),
  });
  const afterExpired = await runSupportCleanupCycle(config);
  assert.equal(afterExpired.success, true);
  assert.ok(state.outbox.some((row) => row.storage_path === 'expired/file.pdf' && row.processed_at !== null));
});

test('نقطة media/purge-expired تفشل 500 عند فشل دورة الدعم ولا تعلن نجاحاً كاملاً', async () => {
  const id = randomUUID();
  state.outbox.push({
    id,
    storage_path: 'media/bad-support.png',
    created_at: new Date().toISOString(),
    attempts: 0,
    processed_at: null,
    last_error: null,
    claim_token: null,
    claimed_at: null,
  });
  state.storageDeleteStatus.set('media/bad-support.png', 500);

  const response = await fetch(`${apiBase}/api/media/purge-expired`, {
    method: 'POST',
    headers: { 'x-aani-cleanup-secret': CLEANUP_SECRET },
  });
  assert.equal(response.status, 500);
  const body = await response.json() as {
    success: boolean;
    cleanup: unknown;
    workerStats: unknown;
    supportStats: { success: boolean; outbox: { failed: number; errors: number } };
  };
  assert.equal(body.success, false);
  assert.equal(typeof body.cleanup, 'object');
  assert.ok(body.cleanup !== null);
  assert.equal(typeof body.workerStats, 'object');
  assert.equal(body.supportStats.success, false);
  assert.equal(body.supportStats.outbox.failed, 1);
  const row = state.outbox.find((item) => item.id === id);
  assert.equal(row?.processed_at, null);
  assert.equal(row?.attempts, 1);
});

test('نقطة media/purge-expired: انقطاع دورة الدعم (نتيجة null) ليس نجاحاً كاذباً', async () => {
  state.supportCleanupRpcFailure = true;

  const response = await fetch(`${apiBase}/api/media/purge-expired`, {
    method: 'POST',
    headers: { 'x-aani-cleanup-secret': CLEANUP_SECRET },
  });
  assert.equal(response.status, 500);
  const body = await response.json() as {
    success: boolean;
    cleanup: unknown;
    workerStats: unknown;
    supportStats: unknown;
  };
  assert.equal(body.success, false);
  assert.ok(body.cleanup !== null && typeof body.cleanup === 'object');
  assert.ok(body.workerStats !== null && typeof body.workerStats === 'object');
  assert.equal(body.supportStats, null);
});

test('معالج Outbox: الصفوف غير الصالحة والمكررة لا تُهمل بصمت ولا تمنع معالجة الصالح', async () => {
  const config = { url: `http://127.0.0.1:${portOf(fakeSupabase)}`, serviceRoleKey: SERVICE_KEY };
  const validId = randomUUID();
  state.outbox.push({
    id: validId,
    storage_path: 'inv/valid.png',
    created_at: new Date().toISOString(),
    attempts: 0,
    processed_at: null,
    last_error: null,
    claim_token: 'tok-valid',
    claimed_at: new Date().toISOString(),
  });
  state.claimOverride = [
    { id: validId, storagePath: 'inv/valid.png', attempts: 0, claimToken: 'tok-valid' },
    { id: randomUUID(), attempts: 0, claimToken: 'tok-missing-path' },
    { id: randomUUID(), storagePath: 'inv/missing-token.png', attempts: 0 },
    { id: validId, storagePath: 'inv/duplicate.png', attempts: 0, claimToken: 'tok-duplicate' },
  ];

  const stats = await processSupportDeletionOutbox(config);
  assert.equal(stats.claimed, 4);
  assert.equal(stats.processed, 1);
  assert.equal(stats.failed, 3);
  assert.equal(stats.errors, 3);
  assert.equal(stats.claimed, stats.processed + stats.failed);
  assert.equal(state.storageDeletes.length, 1);
  assert.equal(state.storageDeletes[0].path, 'inv/valid.png');
  assert.ok(state.outbox.find((row) => row.id === validId)?.processed_at);
});

test('معالج Outbox: فقدان الحجز (عدم تطابق id + claim_token) يفشل التحديث ولا يمس صف العامل الآخر', async () => {
  const config = { url: `http://127.0.0.1:${portOf(fakeSupabase)}`, serviceRoleKey: SERVICE_KEY };
  const id = randomUUID();
  state.outbox.push({
    id,
    storage_path: 'claim/lost.png',
    created_at: new Date().toISOString(),
    attempts: 0,
    processed_at: null,
    last_error: null,
    claim_token: null,
    claimed_at: null,
  });
  state.stealOutboxClaimBeforePatch = true;

  const stats = await processSupportDeletionOutbox(config);
  assert.equal(stats.claimed, 1);
  assert.equal(stats.processed, 0);
  assert.equal(stats.failed, 1);
  assert.equal(stats.errors, 1);
  const row = state.outbox.find((item) => item.id === id);
  assert.equal(row?.processed_at, null);
  assert.equal(row?.claim_token, 'other-worker-token');
  assert.ok(row?.claimed_at, 'حجز العامل الآخر يبقى كما هو');
  assert.equal(state.storageDeletes.length, 1);
});

test('معالج Outbox: فشل تحديث attempts وتحرير الحجز ينعكس في الإحصاءات', async () => {
  const config = { url: `http://127.0.0.1:${portOf(fakeSupabase)}`, serviceRoleKey: SERVICE_KEY };
  const id = randomUUID();
  state.outbox.push({
    id,
    storage_path: 'release/fail.png',
    created_at: new Date().toISOString(),
    attempts: 0,
    processed_at: null,
    last_error: null,
    claim_token: null,
    claimed_at: null,
  });
  state.storageDeleteStatus.set('release/fail.png', 500);
  state.outboxReleasePatchFailure = true;

  const stats = await processSupportDeletionOutbox(config);
  assert.equal(stats.claimed, 1);
  assert.equal(stats.processed, 0);
  assert.equal(stats.failed, 1);
  assert.equal(stats.errors, 1);
  const row = state.outbox.find((item) => item.id === id);
  assert.equal(row?.processed_at, null);
  assert.equal(row?.attempts, 0);
  assert.ok(row?.claim_token, 'الحجز يبقى قائماً حتى انتهاء الإيجار');
});

test('حد المعدل: مفاتيح النوافذ المنتهية تُنظَّف ولا تبقى في الخريطة', async () => {
  const keyA = `test:limit:${randomUUID()}`;
  const keyB = `test:limit:${randomUUID()}`;
  assert.equal(rateLimited(keyA, 1, 20), false);
  assert.equal(rateLimited(keyA, 1, 20), true);
  assert.equal(rateLimited(keyB, 1, 20), false);
  const before = rateLimitBucketCount();
  assert.ok(before >= 2);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.ok(pruneExpiredRateLimitBuckets() >= 2);
  assert.ok(rateLimitBucketCount() < before);
});
