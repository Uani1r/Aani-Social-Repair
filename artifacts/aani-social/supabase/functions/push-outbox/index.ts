// عامل إرسال notification_outbox إلى أجهزة المستلم عبر FCM HTTP v1.
//
// يُشغَّل بجدولة (Cron) أو يدوياً POST بترويسة x-push-worker-secret.
// يستخدم مفاتيح الخادم فقط: SUPABASE_URL وSUPABASE_SERVICE_ROLE_KEY
// وFIREBASE_SERVICE_ACCOUNT — لا أسرار في العميل ولا في السجلات.
//
// لا يُسجَّل أي رمز جهاز أو سر أو نص رسالة: السجلات تحمل معرّفات وأرقاماً فقط.

import {
  classifyFcmResult,
  createPushOutboxHandler,
  DISPATCH_AUTH_INVALID,
  type ActorProfile,
  type DeliveryRow,
  type DeviceTokenRow,
  type DispatchAuthorization,
  type OutboxTask,
  type PushOutboxDeps,
  type SendOutcome,
} from '../_shared/pushOutbox.ts';
import { FORBIDDEN_FIREBASE_PROJECT, resolveFirebaseProjectId } from '../_shared/fcmProject.ts';
import {
  apnsPayloadFromFcmMessage,
  resolveApnsConfig,
  sendApnsPush,
  type ApnsConfigResolution,
} from '../_shared/apnsPush.ts';

const REQUEST_TIMEOUT_MS = 10_000;
const TASK_LIMIT = 10;

type ServiceAccount = {
  project_id?: unknown;
  client_email?: unknown;
  private_key?: unknown;
  token_uri?: unknown;
};

const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const encodeBase64Url = (value: string | Uint8Array): string => {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

function readServiceAccount(): ServiceAccount {
  const raw = Deno.env.get('FIREBASE_SERVICE_ACCOUNT') || Deno.env.get('FCM_SERVICE_ACCOUNT_JSON') || '';
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT is missing');
  const parsed = JSON.parse(raw) as ServiceAccount;
  if (!asText(parsed.project_id) || !asText(parsed.client_email) || !asText(parsed.private_key)) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT is incomplete');
  }
  if (asText(parsed.project_id) === FORBIDDEN_FIREBASE_PROJECT) {
    throw new Error('the legacy Firebase project is not allowed');
  }
  return parsed;
}

/**
 * معرّف مشروع FCM: من حساب الخدمة، ولا يُنشأ ولا يُخمَّن.
 * إن ضُبط `FIREBASE_PROJECT_ID` تحقّقنا من مطابقته تماماً لـ`project_id`،
 * وأي اختلاف يُوقف العامل قبل الإرسال بخطأ يحمل رمزاً فقط (بلا أي قيمة).
 */
function firebaseProjectId(account: ServiceAccount): string {
  return resolveFirebaseProjectId(account.project_id, Deno.env.get('FIREBASE_PROJECT_ID'));
}

let cachedAccessToken: { token: string; expiresAt: number } | null = null;

async function googleAccessToken(account: ServiceAccount): Promise<string> {
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) return cachedAccessToken.token;

  const clientEmail = asText(account.client_email);
  const tokenUri = asText(account.token_uri) || 'https://oauth2.googleapis.com/token';
  const privateKeyPem = asText(account.private_key)
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  const privateKeyBytes = Uint8Array.from(atob(privateKeyPem), character => character.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    'pkcs8',
    privateKeyBytes,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  const issuedAt = Math.floor(Date.now() / 1000);
  const header = encodeBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = encodeBase64Url(JSON.stringify({
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: tokenUri,
    iat: issuedAt,
    exp: issuedAt + 3600,
  }));
  const unsigned = `${header}.${claims}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const assertion = `${unsigned}.${encodeBase64Url(new Uint8Array(signature))}`;

  const response = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const body = (await response.json().catch(() => ({}))) as { access_token?: unknown; expires_in?: unknown };
  const token = asText(body.access_token);
  if (!response.ok || !token) throw new Error('Google OAuth token exchange failed');

  cachedAccessToken = {
    token,
    expiresAt: Date.now() + (Number(body.expires_in) || 3600) * 1000,
  };
  return token;
}

async function sendFcmMessage(
  projectId: string,
  account: ServiceAccount,
  message: Record<string, unknown>,
): Promise<SendOutcome> {
  const accessToken = await googleAccessToken(account);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ message }),
        signal: controller.signal,
      },
    );
    const body = await response.text().catch(() => '');
    return classifyFcmResult(response.status, body);
  } catch {
    // لا يُسجَّل نص الخطأ الشبكي هنا (قد يحمل تفاصيل الاتصال).
    return { ok: false, status: 0, retryable: true, error: 'transport' };
  } finally {
    clearTimeout(timer);
  }
}

type SupabaseConfig = { url: string; serviceRoleKey: string };

function requireSupabaseConfig(): SupabaseConfig {
  const url = asText(Deno.env.get('SUPABASE_URL'));
  const serviceRoleKey = asText(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  if (!url || !serviceRoleKey) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
  return { url: url.replace(/\/+$/, ''), serviceRoleKey };
}

async function restRequest(
  config: SupabaseConfig,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${config.url}/rest/v1${path}`, {
      method: init.method || 'GET',
      headers: {
        apikey: config.serviceRoleKey,
        authorization: `Bearer ${config.serviceRoleKey}`,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`supabase_request_failed:${response.status}`);
    if (response.status === 204) return null;
    return await response.json().catch(() => null);
  } finally {
    clearTimeout(timer);
  }
}

function asArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object') : [];
}

/**
 * نطاقات صور صاحب الحدث الموثوقة، من البيئة فقط:
 *   * R2_PUBLIC_URL / VITE_R2_PUBLIC_URL: نطاق تخزين الوسائط العام.
 *   * مضيف SUPABASE_URL: صور Storage.
 *   * PUSH_AVATAR_HOSTS: قائمة إضافية مفصولة بفواصل.
 * قيمة غير https أو غير صالحة تُهمل، وبلا أي نطاق لا تُرسل صورة أصلاً.
 */
function trustedAvatarHosts(): string[] {
  const hosts = new Set<string>();
  const add = (raw: string): void => {
    const value = asText(raw);
    if (!/^https:\/\//i.test(value)) return;
    try {
      hosts.add(new URL(value).hostname.toLowerCase());
    } catch {
      /* نطاق غير صالح: يُهمل */
    }
  };
  add(Deno.env.get('R2_PUBLIC_URL') || '');
  add(Deno.env.get('VITE_R2_PUBLIC_URL') || '');
  add(Deno.env.get('SUPABASE_URL') || '');
  for (const host of asText(Deno.env.get('PUSH_AVATAR_HOSTS')).split(',')) {
    const value = host.trim().toLowerCase();
    if (value) hosts.add(value);
  }
  return [...hosts];
}

function createSupabaseDeps(config: SupabaseConfig, send: PushOutboxDeps['send']): PushOutboxDeps {
  // ذاكرة هوية صاحب الحدث لعمر النداء الواحد فقط: حدثان لنفس الفاعل في دفعة
  // واحدة يقرآن صفاً واحداً. لا تُسجَّل الأسماء ولا الصور في أي سجل.
  const actorCache = new Map<string, ActorProfile | null>();
  return {
    async claim(worker, limit): Promise<OutboxTask[]> {
      const rows = asArray(await restRequest(config, '/rpc/aani_claim_notification_outbox', {
        method: 'POST',
        body: { p_worker: worker, p_limit: limit },
      }));
      return rows.flatMap((row): OutboxTask[] => {
        const id = asText(row.id);
        const recipient = asText(row.recipient_user_id);
        if (!id || !recipient) return [];
        const payload = row.payload && typeof row.payload === 'object' ? row.payload as Record<string, unknown> : {};
        return [{
          id,
          recipient_user_id: recipient,
          event_type: asText(row.event_type),
          payload,
          attempts: Number(row.attempts) || 1,
          // وقت إنشاء المهمة لقياس تأخر العامل وحده (بلا محتوى).
          createdAtMs: Number.isFinite(Date.parse(asText(row.created_at))) ? Date.parse(asText(row.created_at)) : undefined,
        }];
      });
    },
    async ensureDeliveries(outboxId): Promise<DeliveryRow[]> {
      const rows = asArray(await restRequest(config, '/rpc/aani_ensure_notification_deliveries', {
        method: 'POST',
        body: { p_outbox_id: outboxId },
      }));
      return rows.flatMap((row): DeliveryRow[] => {
        const id = asText(row.id);
        const deviceTokenId = asText(row.device_token_id);
        if (!id || !deviceTokenId) return [];
        return [{ id, outbox_id: asText(row.outbox_id) || outboxId, device_token_id: deviceTokenId, status: asText(row.status) }];
      });
    },
    async listPendingDeliveries(outboxId): Promise<DeliveryRow[]> {
      const query = `/notification_outbox_deliveries?outbox_id=eq.${encodeURIComponent(outboxId)}&status=eq.pending&select=id,outbox_id,device_token_id,status`;
      return asArray(await restRequest(config, query)).flatMap((row): DeliveryRow[] => {
        const id = asText(row.id);
        const deviceTokenId = asText(row.device_token_id);
        if (!id || !deviceTokenId) return [];
        return [{ id, outbox_id: outboxId, device_token_id: deviceTokenId, status: asText(row.status) }];
      });
    },
    async loadDevices(deviceIds): Promise<DeviceTokenRow[]> {
      if (deviceIds.length === 0) return [];
      const list = deviceIds.map(id => `"${id}"`).join(',');
      const query = `/device_tokens?id=in.(${encodeURIComponent(list)})&revoked_at=is.null&select=id,token,platform,provider,metadata`;
      return asArray(await restRequest(config, query)).flatMap((row): DeviceTokenRow[] => {
        const id = asText(row.id);
        const token = asText(row.token);
        if (!id || !token) return [];
        // metadata تُقرأ لتحديد نوع التسجيل (Web Push أو أصلي) فقط، ولا تُسجَّل.
        const metadata = row.metadata && typeof row.metadata === 'object'
          ? row.metadata as Record<string, unknown>
          : {};
        return [{ id, token, platform: asText(row.platform), provider: asText(row.provider), metadata }];
      });
    },
    async loadActor(actorId: string): Promise<ActorProfile | null> {
      if (!actorId) return null;
      const cached = actorCache.get(actorId);
      if (cached !== undefined) return cached;

      // أقل ما يكفي للعرض، بأعمدة profiles الفعلية وحدها:
      // display_name ثم full_name ثم username، وصورة الملف إن وُجدت.
      // القراءة بصلاحيات الخادم (service_role)، ولا تُوسّع صلاحيات العميل.
      const query = `/profiles?id=eq.${encodeURIComponent(actorId)}`
        + '&select=id,display_name,full_name,username,avatar_url&limit=1';
      const rows = asArray(await restRequest(config, query));
      const row = rows[0] || {};
      const id = asText(row.id);
      if (!id) {
        actorCache.set(actorId, null);
        return null;
      }
      const actor: ActorProfile = {
        id,
        name: asText(row.display_name) || asText(row.full_name) || asText(row.username),
        avatarUrl: asText(row.avatar_url),
      };
      actorCache.set(actorId, actor);
      return actor;
    },
    send,
    // بوابة التفويض الخادمية: تُستدعى لكل صف تسليم قبل الإرسال. أي خطأ شبكة أو
    // رد غير مفهوم يُرمى فيُعامل كرفض (لا سماح). لا تُسجَّل أي بيانات حساب هنا.
    async authorizeDispatch(request): Promise<DispatchAuthorization> {
      const result = await restRequest(config, '/rpc/aani_authorize_push_dispatch', {
        method: 'POST',
        body: {
          p_outbox_id: request.outboxId,
          p_delivery_id: request.deliveryId,
          p_worker: request.worker,
        },
      });
      if (!result || typeof result !== 'object' || Array.isArray(result)) {
        // ردّ غير مفهوم: رفض، لا سماح.
        return { allowed: false, reason: DISPATCH_AUTH_INVALID };
      }
      const row = result as Record<string, unknown>;
      return { allowed: row.allowed === true, reason: asText(row.reason) };
    },
    // صورة الفاعل تُرسل فقط إذا كان رابطها https على نطاق تخزين موثوق.
    avatarHosts: trustedAvatarHosts(),
    // حفظ تجزئة رمز إثبات التسليم لهذا (رسالة، جهاز): التجزئة وحدها تُحفظ،
    // والرمز الخام يذهب في حمولة الإشعار. بلا صف محفوظ لا يُرسل رمز.
    async issueDeliveryToken(request): Promise<boolean> {
      const result = await restRequest(config, '/rpc/aani_issue_message_delivery_token', {
        method: 'POST',
        body: {
          p_message_id: request.messageId,
          p_device_token_id: request.deviceTokenId,
          p_token_hash: request.tokenHash,
          p_ttl_seconds: request.ttlSeconds,
        },
      });
      return typeof result === 'string' && result.length > 0;
    },
    async completeDelivery(completion): Promise<void> {
      await restRequest(config, '/rpc/aani_complete_notification_delivery', {
        method: 'POST',
        body: {
          p_delivery_id: completion.id,
          p_worker: completion.worker,
          p_status: completion.status,
          p_error: completion.error ?? null,
          p_provider_message_id: completion.providerMessageId ?? null,
          p_revoke_token: completion.revokeToken === true,
        },
      });
    },
    async completeOutbox(completion): Promise<void> {
      await restRequest(config, '/rpc/aani_complete_notification_outbox', {
        method: 'POST',
        body: {
          p_id: completion.id,
          p_status: completion.status,
          p_worker: completion.worker,
          p_error: completion.error ?? null,
          p_provider_message_id: completion.providerMessageId ?? null,
          p_retry_delay_seconds: completion.retryDelaySeconds ?? 0,
        },
      });
    },
    log(_entry) {
      // Production: disable routine outbox logs.
      // Keep the injected hook available for deterministic unit tests.
    },
  };
}

const account = readServiceAccount();
const projectId = firebaseProjectId(account);
const config = requireSupabaseConfig();
const secret = asText(Deno.env.get('PUSH_WORKER_SECRET'));
// بادئة تعريفية فقط: createPushOutboxHandler يلحق بها UUID فريداً لكل طلب HTTP.
const worker = asText(Deno.env.get('PUSH_WORKER_NAME')) || 'push-outbox-edge';
let cachedApnsResolution: ApnsConfigResolution | undefined;

function apnsResolution(): ApnsConfigResolution {
  if (cachedApnsResolution === undefined) {
    cachedApnsResolution = resolveApnsConfig(name => Deno.env.get(name));
  }
  return cachedApnsResolution;
}

/**
 * إرسال حسب الجهاز:
 *   * fcm (Web Push أو Android أصلي): FCM HTTP v1.
 *   * apns / pushkit (iOS أصلي): APNs مباشرة عبر HTTP/2؛ VoIP عبر PushKit
 *     لموضوع <bundle>.voip ولأحداث المكالمة وحدها.
 * بلا إعداد APNs على الخادم يُعاد فشل مؤقت واضح (apns_unconfigured) فلا
 * يُعلن الإرسال نجاحاً ولا يُسجَّل تسليم وهمي.
 */
async function sendToDevice(device: DeviceTokenRow, message: Record<string, unknown>): Promise<SendOutcome> {
  const provider = asText(device.provider).toLowerCase();
  if (provider === 'apns' || provider === 'pushkit') {
    const data = (message.data && typeof message.data === 'object' ? message.data : {}) as Record<string, unknown>;
    const eventType = asText(data.event_type).toLowerCase();
    // تسجيل PushKit مخصص لمكالمات VoIP؛ غيره لا يُرسل إلى موضوع .voip.
    if (provider === 'pushkit' && eventType !== 'call') {
      return { ok: true, status: 200 };
    }
    const resolution = apnsResolution();
    if (!resolution.config) {
      return { ok: false, status: 503, retryable: true, error: resolution.error };
    }
    return await sendApnsPush(resolution.config, device, apnsPayloadFromFcmMessage(message, device));
  }
  return await sendFcmMessage(projectId, account, message);
}

const handler = createPushOutboxHandler(
  createSupabaseDeps(config, sendToDevice),
  { secret, worker, limit: TASK_LIMIT },
);

Deno.serve(handler);
