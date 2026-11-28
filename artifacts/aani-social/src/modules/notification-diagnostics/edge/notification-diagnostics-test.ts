/**
 * Aani Notification Diagnostics — دالة Edge اختيارية لاختبار Push حقيقي.
 *
 * **غير منشورة.** هذا ملف مصدري اختياري داخل مجلد الأداة؛ لا يُنشر تلقائياً
 * ولا يعمل ما دام غير منشور. لنشره لاحقاً (بعد مراجعة مستقلة):
 *
 *   mkdir -p supabase/functions/notification-diagnostics-test
 *   cp src/modules/notification-diagnostics/edge/notification-diagnostics-test.ts \
 *      supabase/functions/notification-diagnostics-test/index.ts
 *   supabase functions deploy notification-diagnostics-test
 *
 * حماية الصلاحية:
 *   1. يلزم رمز جلسة موثق (Bearer user JWT)، ويُقرأ المستخدم من /auth/v1/user.
 *   2. يلزم أن يكون المستخدم مسؤول الأداة: aani_notification_diagnostics_is_admin()
 *      تُستدعى بجلسة المستخدم نفسه (لا بصلاحية الخدمة).
 *   3. الإرسال لا يتجاوز جهاز الاختبار المصرح به: صف device_tokens يخصّ المستدعي،
 *      غير ملغى، ومزوّده fcm. جهاز غيره = 403 بلا إرسال.
 *   4. لا يُعيد الرمز ولا حساب الخدمة ولا أي سرّ في أي استجابة أو سجل.
 *
 * المسارات:
 *   * mode = 'direct' (الافتراضي): إرسال FCM مباشر إلى الجهاز المصرح به مع
 *     data.diag_id، فيستطيع عامل الخدمة ربط الاستقبال بالتشغيل الصحيح.
 *     قبول FCM هنا لا يثبت وصول الإشعار ولا ظهوره.
 *   * mode = 'outbox': إنشاء مهمة في notification_outbox وصفوف تسليم لها.
 *     العامل الحالي لا يمرّر diag_id في حمولة FCM، فتُعاد carries_diag_id=false
 *     بصراحة ولا تُنسب أي نتيجة استقبال إلى هذا التشغيل.
 */

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

const json = (body: Record<string, unknown>, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const b64url = (value: string | Uint8Array): string => {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

type ServiceAccount = { project_id?: string; client_email?: string; private_key?: string; token_uri?: string };

async function googleAccessToken(account: ServiceAccount): Promise<string> {
  if (!account.client_email || !account.private_key || !account.token_uri) {
    throw new Error('FCM service account is missing required fields.');
  }
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: account.token_uri,
    iat: issuedAt,
    exp: issuedAt + 3600,
  }));
  const unsigned = `${header}.${claims}`;
  const pem = account.private_key.replace(/\\n/g, '\n').replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  const keyBytes = Uint8Array.from(atob(pem), character => character.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', keyBytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const assertion = `${unsigned}.${b64url(new Uint8Array(signature))}`;
  const response = await fetch(account.token_uri, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const body = await response.json().catch(() => ({})) as { access_token?: string };
  if (!response.ok || !body.access_token) throw new Error('Google OAuth token exchange failed.');
  return body.access_token;
}

type RestOptions = { method?: string; body?: unknown; prefer?: string };

async function rest(baseUrl: string, apiKey: string, path: string, options: RestOptions = {}): Promise<Response> {
  // مفتاح الخدمة يُستخدم داخل هذه الدالة وحدها. PostgREST يتطلب ترويسة apikey
  // وترويسة التفويض معاً: بلا `Authorization: Bearer` يُعامل الطلب كمستخدم
  // مجهول فتُطبَّق RLS ويُرفض الإدراج/القراءة بصلاحية الخدمة.
  const headers: Record<string, string> = {
    apikey: apiKey,
    authorization: `Bearer ${apiKey}`,
    'content-type': 'application/json',
  };
  if (options.prefer) headers.prefer = options.prefer;
  return fetch(new URL(path, baseUrl), {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

Deno.serve(async request => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const serviceAccountJson = Deno.env.get('FIREBASE_SERVICE_ACCOUNT') || Deno.env.get('FCM_SERVICE_ACCOUNT_JSON') || '';
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json({ error: 'Supabase configuration is missing on the server.' }, 500);
  }

  const authorization = request.headers.get('authorization') || '';
  const jwt = authorization.toLowerCase().startsWith('bearer ') ? authorization.slice(7).trim() : '';
  if (!jwt) return json({ error: 'Unauthorized' }, 401);

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'Invalid JSON body.' }, 400);
  }
  const diagnosticId = asText(body.diagnostic_id);
  if (!diagnosticId || diagnosticId.length > 120) return json({ error: 'diagnostic_id is required.' }, 400);
  const mode = asText(body.mode) === 'outbox' ? 'outbox' : 'direct';
  const deviceId = asText(body.device_token_id);
  const installationId = asText(body.installation_id);

  // 1. المستخدم من رمز الجلسة نفسه (لا من جسم الطلب).
  const userResponse = await fetch(new URL('/auth/v1/user', supabaseUrl), {
    headers: { apikey: anonKey, authorization: `Bearer ${jwt}` },
  });
  if (!userResponse.ok) return json({ error: 'Unauthorized' }, 401);
  const user = await userResponse.json().catch(() => ({})) as { id?: string };
  const userId = asText(user.id);
  if (!userId) return json({ error: 'Unauthorized' }, 401);

  // 2. صلاحية المسؤول تُحسم بالجلسة نفسها.
  const adminResponse = await fetch(new URL('/rest/v1/rpc/aani_notification_diagnostics_is_admin', supabaseUrl), {
    method: 'POST',
    headers: { apikey: anonKey, authorization: `Bearer ${jwt}`, 'content-type': 'application/json' },
    body: '{}',
  });
  const isAdmin = adminResponse.ok ? (await adminResponse.json().catch(() => false)) === true : false;
  if (!isAdmin) return json({ error: 'Forbidden: diagnostics admin required.' }, 403);

  // 3. الجهاز المصرح به: صف واحد يخصّ المستدعي وحده.
  const filter = deviceId
    ? `id=eq.${encodeURIComponent(deviceId)}`
    : installationId
      ? `installation_id=eq.${encodeURIComponent(installationId)}`
      : '';
  if (!filter) return json({ error: 'device_token_id or installation_id is required.' }, 400);
  const deviceResponse = await rest(
    supabaseUrl,
    serviceKey,
    `/rest/v1/device_tokens?select=id,token,platform,user_id,revoked_at&${filter}`,
  );
  if (!deviceResponse.ok) return json({ error: 'Could not read the device.' }, 502);
  const devices = await deviceResponse.json().catch(() => []) as Array<Record<string, unknown>>;
  const device = devices.find(candidate => asText(candidate.user_id) === userId && !candidate.revoked_at);
  if (!device) return json({ error: 'Forbidden: the device does not belong to this account.' }, 403);
  const token = asText(device.token);
  if (!token) return json({ error: 'The device has no usable token.' }, 409);

  if (mode === 'outbox') {
    // مسار Outbox: مهمة حقيقية، لكن العامل لا يمرّر diag_id في حمولة FCM.
    const taskResponse = await rest(supabaseUrl, serviceKey, '/rest/v1/notification_outbox', {
      method: 'POST',
      prefer: 'return=representation',
      body: [{
        recipient_user_id: userId,
        event_type: 'notification',
        payload: {
          type: 'diagnostic',
          diagnostic_id: diagnosticId,
          notification_id: diagnosticId,
        },
        dedupe_key: `diagnostic:${diagnosticId}`,
      }],
    });
    if (!taskResponse.ok) return json({ error: 'Could not create the outbox task.' }, 502);
    const tasks = await taskResponse.json().catch(() => []) as Array<Record<string, unknown>>;
    const task = tasks[0] ?? {};
    return json({
      ok: Boolean(asText(task.id)),
      mode: 'outbox',
      diagnostic_id: diagnosticId,
      device_matched: true,
      outbox_id: asText(task.id) || null,
      status: asText(task.status) || 'pending',
      carries_diag_id: false,
      note: 'العامل يبني حمولة FCM من حقول معروفة ولا يمرّر diagnostic_id: لا تُنسب أي نتيجة استقبال إلى هذا التشغيل.',
    });
  }

  if (!serviceAccountJson) return json({ error: 'FCM service account is missing on the server.' }, 500);
  let account: ServiceAccount;
  try {
    account = JSON.parse(serviceAccountJson) as ServiceAccount;
  } catch {
    return json({ error: 'FCM service account is not valid JSON.' }, 500);
  }
  if (!account.project_id) return json({ error: 'FCM service account is missing project_id.' }, 500);

  // 4. إرسال FCM مباشر إلى الجهاز المصرح به وحده، مع معرّف التشخيص.
  let accessToken = '';
  try {
    accessToken = await googleAccessToken(account);
  } catch {
    return json({ error: 'Could not obtain a Google access token.' }, 502);
  }

  const fcmResponse = await fetch(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: 'اختبار إشعارات آني', body: 'إشعار تشخيصي بلا محتوى خاص.' },
          data: {
            diag_id: diagnosticId,
            notification_id: diagnosticId,
            type: 'diagnostic',
            title: 'اختبار إشعارات آني',
            body: 'إشعار تشخيصي بلا محتوى خاص.',
            url: `/admin/notification-diagnostics?diag=${encodeURIComponent(diagnosticId)}`,
          },
          android: { priority: 'high' },
          webpush: { headers: { Urgency: 'high' } },
        },
      }),
    },
  );
  const fcmText = await fcmResponse.text().catch(() => '');
  const providerMessageId = /"name"\s*:\s*"([^"]+)"/.exec(fcmText || '')?.[1] ?? '';
  return json({
    ok: fcmResponse.ok,
    mode: 'direct',
    diagnostic_id: diagnosticId,
    device_matched: true,
    status: fcmResponse.ok ? 'sent' : 'failed',
    provider_message_id: providerMessageId || null,
    carries_diag_id: true,
    note: fcmResponse.ok
      ? 'قبل FCM الطلب. الوصول والظهور يحتاج حدثاً من عامل الخدمة، ولا يُدَّعى هنا.'
      : `رفض FCM الطلب (HTTP ${fcmResponse.status}).`,
  }, fcmResponse.ok ? 200 : 502);
});
