#!/usr/bin/env node
/**
 * إثبات تدفق Supabase Storage الحقيقي لمرفقات الطعون (HTTP، لا SQL فقط).
 *
 * ما يُثبته، بنداءات HTTP فعلية على Storage API (أحد عشر سطراً):
 *   #01 رفع المرفق في مجلد صاحبه → 200
 *   #02 قراءة صاحبه → 200 وبايتات مطابقة
 *   #03 رابط عام على حاوية خاصة → مرفوض
 *   #04 رابط موقّع قصير العمر → 200 بلا جلسة
 *   #05 حساب آخر → مرفوض
 *   #06 المسؤول المخوّل (admin.users.suspend) → 200
 *   #07 رفع عادي إلى aani-media (تهيئة للفحص 10) → 200
 *   #08 المعطّل يرفع مرفق طعنه → 200
 *   #09 المعطّل يقرأ مرفقه → 200
 *   #10 المعطّل يرفع إلى aani-media → مرفوض
 *   #11 المعطّل يقرأ وسائط المجتمع → مرفوض
 *
 * التشغيل (بيئة معزولة فقط — لا إنتاج):
 *   AANI_PROOF_TARGET=isolated \
 *   SUPABASE_URL=https://<ref>.supabase.co \
 *   SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... \
 *   node artifacts/aani-social/supabase/tests/storage/appeal-storage-http.proof.mjs
 *
 * التنظيف (مضمون بـtry/finally، ويعمل حتى عند فشل أي خطوة، وفشل التنظيف يُفشل
 * الاختبار): يُحذف ما أنشأه **هذا التشغيل** وحده، بالترتيب:
 *   1) ملفات التخزين (وقبلها يُتحقق أن المسار داخل مجلد أحد مستخدمي التشغيل)،
 *   2) صفوف التعطيل المؤقتة، ثم صف قدرة الإدارة، ثم صفوف profiles،
 *   3) حسابات Auth التي أنشأها التشغيل (بالـid الذي أعاده الإنشاء، لا بالبريد).
 * كل خطوة تنظيف مستقلة: فشل حذف واحد يُسجَّل فشلاً ولا يمنع بقية الخطوات، فلا
 * يبقى ملف أو حساب وراءه لأن خطوة سبقته فشلت.
 *
 * إن نجح إنشاء الحساب في Supabase ولم يحمل الردّ `id`: يُعيَّن الحساب ببريده
 * الفريد لهذا التشغيل وحده (`aani-proof-<runId>-<key>@example.test`)، ويُثبت أنه
 * أُنشئ الآن (وقت إنشائه داخل هذا التشغيل)، ثم يُسجَّل للتنظيف فوراً. وإن تعذّر
 * إثبات الملكية (لم يوجد، أو وُجد لكنه قديم، أو بلا معرّف، أو القائمة غير
 * مقروءة) توقف الاختبار بتحذير واضح **ولم يُحذف أي حساب**، ولا يُعاد استخدام
 * أي حساب موجود.
 *
 * بريد كل مستخدم يحتوي معرّف تشغيل عشوائياً (runId)، فلا تتقاطع runs ولا تُعاد
 * استخدام حسابات قديمة: إن فشل إنشاء الحساب يفشل التشغيل، ولا يُستخدم حساب
 * موجود مسبقاً أبداً. لا يُطبع أي مفتاح ولا كلمة مرور.
 */

import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

/** كلمة مرور ثابتة لحسابات الاختبار وحدها. لا تُطبع أبداً. */
export const PROOF_PASSWORD = 'AaniProof!2026';

/** ترتيب التنظيف الملزم: التخزين أولاً، ثم الصفوف، ثم حسابات Auth. */
export const CLEANUP_ORDER = ['storage', 'rows', 'auth-users'];

const BUCKET_APPEAL = 'appeal-attachments';
const BUCKET_MEDIA = 'aani-media';

const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

/** معرّف تشغيل عشوائي، يُستخدم في بريد كل حساب. */
export function newRunId() {
  return randomUUID().replace(/-/g, '').slice(0, 16);
}

/** سياق التشغيل: معرّف فريد وبريد فريد لكل حساب. */
export function buildRunContext(runId) {
  const mail = suffix => `aani-proof-${runId}-${suffix}@example.test`;
  return {
    runId,
    emails: { a: mail('a'), b: mail('b'), s: mail('s'), m: mail('m') },
  };
}

/** هل المسار داخل مجلد أحد مستخدمي هذا التشغيل؟ (حارس قبل أي حذف) */
export function isOwnedStoragePath(path, userIds) {
  if (typeof path !== 'string' || !Array.isArray(userIds)) return false;
  const [owner] = path.split('/');
  return Boolean(owner) && userIds.includes(owner);
}

/**
 * هل البريد بريد هذا التشغيل وحده (`aani-proof-<runId>-<key>@example.test`)؟
 * لا يُقبل بريد تشغيل آخر ولا بريد عام، فلا يُبحَث عن حساب ليس لنا.
 */
export function isRunEmail(email, runId) {
  if (typeof email !== 'string' || typeof runId !== 'string' || !runId) return false;
  const wanted = email.trim().toLowerCase();
  const prefix = `aani-proof-${runId.toLowerCase()}-`;
  return wanted.startsWith(prefix) && wanted.endsWith('@example.test');
}

/** معرّف الحساب من ردّ الإنشاء أو من صفّ المستخدم، أو null إن غاب. */
export function accountId(record) {
  const id = record?.id;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

/** تسامح ساعة الخادم مع ساعة المشغّل عند إثبات أن الحساب أُنشئ الآن. */
export const LOOKUP_CLOCK_SKEW_MS = 120_000;

/**
 * الحساب الذي أنشأته المحاولة الحالية، ببريده الفريد وحده، مع إثبات أنه أُنشئ
 * الآن: لا يُعاد استخدام حساب قديم، ولا يُعتمد حساب بلا معرّف أو بلا وقت إنشاء.
 */
export function findRunAccount(
  users,
  { email, runId, notBefore, clockSkewMs = LOOKUP_CLOCK_SKEW_MS } = {},
) {
  if (!Array.isArray(users)) return { ok: false, reason: 'user-list-missing' };
  if (!isRunEmail(email, runId)) return { ok: false, reason: 'email-not-a-run-email' };
  if (!Number.isFinite(notBefore)) return { ok: false, reason: 'run-start-unknown' };

  const wanted = email.trim().toLowerCase();
  const matches = users.filter(
    user => typeof user?.email === 'string' && user.email.trim().toLowerCase() === wanted,
  );

  if (matches.length === 0) return { ok: false, reason: 'no-account-with-this-run-email' };
  if (matches.length > 1) return { ok: false, reason: 'ambiguous-accounts-with-this-run-email' };

  const [account] = matches;
  const id = accountId(account);
  if (!id) return { ok: false, reason: 'account-without-id' };

  const createdAt =
    typeof account.created_at === 'string' ? Date.parse(account.created_at) : Number.NaN;
  if (!Number.isFinite(createdAt)) return { ok: false, reason: 'created-at-unknown' };
  if (createdAt < notBefore - clockSkewMs) return { ok: false, reason: 'created-before-this-run' };

  return { ok: true, id, createdAt };
}

/**
 * القرار الوحيد بعد نداء الإنشاء:
 *   * ردّ غير 2xx → فشل، ولا إعادة استخدام لأي حساب،
 *   * `id` في الردّ → يُعتمد مباشرة (adopted=false)،
 *   * نجاح بلا `id` → يُعيَّن الحساب ببريد هذا التشغيل وحده (adopted=true)؛
 *     وإن تعذّر إثبات الملكية لم يُعتمد أي معرّف ولم يُحذف شيء.
 */
export function resolveCreatedAccount({
  status,
  body,
  lookup = { users: [], status: 0, readable: false, complete: false },
  email,
  runId,
  notBefore,
  clockSkewMs,
} = {}) {
  if (status !== 200 && status !== 201) return { ok: false, reason: 'create-failed' };

  const direct = accountId(body);
  if (direct) return { ok: true, id: direct, adopted: false };

  if (lookup?.readable !== true) {
    return { ok: false, reason: `user-list-unreadable (HTTP ${lookup?.status ?? 0})` };
  }
  if (lookup.complete !== true) return { ok: false, reason: 'user-list-truncated' };

  const found = findRunAccount(lookup.users, { email, runId, notBefore, clockSkewMs });
  if (!found.ok) return { ok: false, reason: found.reason };

  return { ok: true, id: found.id, adopted: true };
}

// ---------------------------------------------------------------------------
// بيئة ومخرجات
// ---------------------------------------------------------------------------

let env = { apiUrl: '', anonKey: '', serviceKey: '' };

function requireEnv() {
  const target = process.env.AANI_PROOF_TARGET ?? '';
  if (target !== 'isolated') {
    throw new Error(
      'refusing to run: set AANI_PROOF_TARGET=isolated and point SUPABASE_URL at an isolated project',
    );
  }
  const apiUrl = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
  const anonKey = process.env.SUPABASE_ANON_KEY ?? '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const missing = [
    ['SUPABASE_URL', apiUrl],
    ['SUPABASE_ANON_KEY', anonKey],
    ['SUPABASE_SERVICE_ROLE_KEY', serviceKey],
  ].filter(([, value]) => !value);

  if (missing.length > 0) {
    throw new Error(`missing ${missing.map(([name]) => name).join(', ')}`);
  }
  env = { apiUrl, anonKey, serviceKey };
}

const results = [];

function record(name, ok, detail) {
  results.push({ name, ok, detail });
  const index = String(results.length).padStart(2, '0');
  console.log(`#${index} ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

async function call(path, { method = 'GET', token, body, headers = {}, raw = false } = {}) {
  const apikey = token && token === env.serviceKey ? env.serviceKey : env.anonKey;
  const requestHeaders = { apikey, ...headers };
  if (token) requestHeaders.Authorization = `Bearer ${token}`;

  const response = await fetch(`${env.apiUrl}${path}`, { method, headers: requestHeaders, body });
  if (raw) {
    return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) };
  }
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, json, text };
}

// ---------------------------------------------------------------------------
// إنشاء ما يتتبعه التنظيف
// ---------------------------------------------------------------------------

function newTracker(runId) {
  return { runId, users: [], userIds: [], storage: [] };
}

/** يُسجَّل الحساب للتنظيف فور إثبات هويته، بلا تكرار. */
function registerCreatedUser(created, { key, email, id }) {
  created.users.push({ key, email, id });
  if (!created.userIds.includes(id)) created.userIds.push(id);
}

const LOOKUP_PAGE_SIZE = 200;
const LOOKUP_MAX_PAGES = 25;

/**
 * البحث عن الحساب ببريده الفريد لهذا التشغيل وحده، عبر صفحات Auth Admin:
 * يتوقف عند أول صفحة تحمل البريد أو عند نهاية القائمة. `readable` يعني أن كل
 * صفحة قُرئت، و`complete` يعني أن القائمة انتهت فعلاً — فلا يُستنتج «لا يوجد
 * حساب» من قراءة فاشلة ولا من قائمة مقطوعة.
 */
async function lookupRunAccounts(email) {
  const wanted = email.trim().toLowerCase();
  const users = [];
  let status = 0;
  let readable = true;
  let complete = false;

  for (let page = 1; page <= LOOKUP_MAX_PAGES; page += 1) {
    const response = await call(
      `/auth/v1/admin/users?page=${page}&per_page=${LOOKUP_PAGE_SIZE}`,
      { token: env.serviceKey },
    );
    status = response.status;
    const pageUsers = response.json?.users;
    if (response.status !== 200 || !Array.isArray(pageUsers)) {
      readable = false;
      break;
    }
    users.push(...pageUsers);
    const found = pageUsers.some(
      user => typeof user?.email === 'string' && user.email.trim().toLowerCase() === wanted,
    );
    if (found || pageUsers.length < LOOKUP_PAGE_SIZE) {
      complete = true;
      break;
    }
  }

  return { users, status, readable, complete };
}

async function createUser(context, created, key) {
  const email = context.emails[key];
  // يبدأ التشغيل قبل النداء: لا يُعتمد حساب أُنشئ قبله (لا إعادة استخدام).
  const notBefore = Date.now();
  const response = await call('/auth/v1/admin/users', {
    method: 'POST',
    token: env.serviceKey,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PROOF_PASSWORD, email_confirm: true }),
  });

  // لا يُقرأ أي سجلّ إلا في الحالة الوحيدة التي يلزم فيها: نجاح بلا id.
  const succeeded = response.status === 200 || response.status === 201;
  const lookup =
    succeeded && !accountId(response.json)
      ? await lookupRunAccounts(email)
      : { users: [], status: 0, readable: false, complete: false };

  const resolved = resolveCreatedAccount({
    status: response.status,
    body: response.json,
    lookup,
    email,
    runId: context.runId,
    notBefore,
  });

  if (!resolved.ok) {
    // لا إعادة استخدام لأي حساب قديم: فشل الإنشاء يُفشل التشغيل.
    if (resolved.reason === 'create-failed') {
      throw new Error(
        `auth admin create failed for ${key} (HTTP ${response.status}); not reusing an existing account`,
      );
    }

    // تحذير واضح ويوقف الاختبار: لم تُثبت الملكية، فلا يُحذف حساب غير موثوق
    // ولا يُعتمد معرّفه. البريد (وحده) يُذكر ليبقى الحساب معروفاً للحذف اليدوي.
    record(
      `account created without an id (${key}) — ownership not proven, nothing deleted`,
      false,
      `${resolved.reason}; ${email} needs manual removal`,
    );
    throw new Error(
      `auth admin create returned no id for ${key} (${email}); ownership not proven (${resolved.reason}); not reusing an existing account, nothing deleted`,
    );
  }

  // يُسجَّل للتنظيف فور إثبات الهوية.
  registerCreatedUser(created, { key, email, id: resolved.id });
  if (resolved.adopted) {
    record(
      `account created without an id (${key}) — id recovered from this run's email`,
      true,
      'created during this run, tracked for cleanup',
    );
  }
  return resolved.id;
}

async function signIn(context, key) {
  const response = await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: context.emails[key], password: PROOF_PASSWORD }),
  });
  if (response.status !== 200 || !response.json?.access_token) {
    throw new Error(`sign-in failed for ${key} (HTTP ${response.status})`);
  }
  return response.json.access_token;
}

async function insertRow(table, row) {
  const response = await call(`/rest/v1/${table}`, {
    method: 'POST',
    token: env.serviceKey,
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(row),
  });
  if (response.status >= 300) {
    throw new Error(`insert into ${table} failed (HTTP ${response.status})`);
  }
}

/**
 * الرفع: يُسجَّل المسار **قبل** النداء، فإن ضاع الردّ أو فشل بعد إنشاء الملف
 * يبقى التنظيف قادراً على حذفه (والحذف يتقبّل 404 كنجاح).
 */
async function upload(created, bucket, path, token) {
  created.storage.push({ bucket, path });
  return call(`/storage/v1/object/${bucket}/${path}`, {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'image/png', 'x-upsert': 'false', 'Cache-Control': 'no-cache' },
    body: PNG,
  });
}

// ---------------------------------------------------------------------------
// التنظيف
// ---------------------------------------------------------------------------

/**
 * خطوة تنظيف واحدة: تُسجَّل دائماً، وسقوطها (رمي أو رد غير مقبول) فشلٌ لا يوقف
 * الخطوات التالية — فحذف ملف فشل لا يترك حسابات، والعكس.
 */
async function cleanupStep(label, run) {
  try {
    record(label, true, await run());
  } catch (error) {
    record(label, false, error instanceof Error ? error.message : String(error));
  }
}

/** 404 مقبول: الحذف قابل لإعادة التنفيذ، والغياب يعني أن ما أنشأناه لم يبق. */
const REMOVED = new Set([200, 201, 204, 404]);

function assertRemoved(response) {
  if (!REMOVED.has(response.status)) throw new Error(`HTTP ${response.status}`);
  return `HTTP ${response.status}`;
}

async function removeObject(bucket, path) {
  return assertRemoved(
    await call(`/storage/v1/object/${bucket}/${path}`, {
      method: 'DELETE',
      token: env.serviceKey,
    }),
  );
}

async function removeRows(table, filter) {
  return assertRemoved(
    await call(`/rest/v1/${table}?${filter}`, {
      method: 'DELETE',
      token: env.serviceKey,
      headers: { Prefer: 'return=minimal' },
    }),
  );
}

async function removeAccount(id) {
  return assertRemoved(
    await call(`/auth/v1/admin/users/${id}`, { method: 'DELETE', token: env.serviceKey }),
  );
}

async function cleanup(created) {
  if (created.storage.length === 0 && created.users.length === 0) {
    record('cleanup: nothing was created by this run', true, 'no storage objects and no accounts');
    return;
  }

  // 1) ملفات التخزين أولاً — وبحارس ملكية قبل أي حذف.
  for (const object of created.storage) {
    const label = `cleanup: storage object removed from ${object.bucket}`;
    if (!isOwnedStoragePath(object.path, created.userIds)) {
      record(label, false, 'refused: path is not under a user of this run');
      continue;
    }
    await cleanupStep(label, () => removeObject(object.bucket, object.path));
  }

  // 2) الصفوف: التعطيل، ثم قدرة الإدارة، ثم الملفات الشخصية.
  const suspended = created.users.find(user => user.key === 's');
  const admin = created.users.find(user => user.key === 'm');

  if (suspended) {
    await cleanupStep('cleanup: suspension rows of this run removed', () =>
      removeRows('aani_admin_suspensions', `user_id=eq.${suspended.id}`),
    );
  }
  if (admin) {
    await cleanupStep('cleanup: admin capability row of this run removed', () =>
      removeRows('aani_admin_accounts', `user_id=eq.${admin.id}`),
    );
  }
  for (const user of created.users) {
    await cleanupStep(`cleanup: profile row removed (${user.key})`, () =>
      removeRows('profiles', `id=eq.${user.id}`),
    );
  }

  // 3) حسابات Auth التي أنشأها هذا التشغيل وحده، بالمعرّف الذي أعاده الإنشاء.
  for (const user of created.users) {
    await cleanupStep(`cleanup: auth account removed (${user.key})`, () => removeAccount(user.id));
  }
}

// ---------------------------------------------------------------------------
// الفحوص
// ---------------------------------------------------------------------------

async function runChecks(context, created) {
  const ids = {};
  for (const key of ['a', 'b', 's', 'm']) {
    ids[key] = await createUser(context, created, key);
  }
  // أربعة حسابات ببريد خاص بهذا التشغيل وحده: لا إعادة استخدام لحساب قديم.
  // سطر معلوماتي بلا رقم فحص، فلا يغيّر ترقيم الفحوص #01…#11.
  console.log(
    `accounts created for this run (${context.runId}): ${created.users.map(user => user.key).join(', ')}`,
  );

  for (const key of ['a', 'b', 's', 'm']) {
    await insertRow('profiles', {
      id: ids[key],
      username: `proof_${context.runId.slice(0, 8)}_${key}`,
      full_name: `Proof ${key.toUpperCase()}`,
      display_name: `Proof ${key.toUpperCase()}`,
    });
  }
  await insertRow('aani_admin_accounts', {
    user_id: ids.m,
    capability: 'admin',
    source_email: context.emails.m,
  });

  const tokenA = await signIn(context, 'a');
  const tokenB = await signIn(context, 'b');
  const tokenS = await signIn(context, 's');
  const tokenM = await signIn(context, 'm');

  const pathA = `${ids.a}/proof-${context.runId}.png`;
  const uploaded = await upload(created, BUCKET_APPEAL, pathA, tokenA);
  record('رفع المرفق في مجلد صاحبه', uploaded.status === 200, `HTTP ${uploaded.status}`);

  const ownRead = await call(`/storage/v1/object/authenticated/${BUCKET_APPEAL}/${pathA}`, {
    token: tokenA,
    raw: true,
  });
  record(
    'قراءة صاحبه للمرفق نفسه',
    ownRead.status === 200 && ownRead.bytes.length === PNG.length,
    `HTTP ${ownRead.status}, ${ownRead.bytes.length} bytes`,
  );

  const publicRead = await call(`/storage/v1/object/public/${BUCKET_APPEAL}/${pathA}`, { raw: true });
  record(
    'الرابط العام مرفوض (حاوية خاصة)',
    publicRead.status >= 400 || publicRead.bytes.length !== PNG.length,
    `HTTP ${publicRead.status}`,
  );

  const signed = await call(`/storage/v1/object/sign/${BUCKET_APPEAL}/${pathA}`, {
    method: 'POST',
    token: tokenA,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 60 }),
  });
  const signedUrl = signed.json?.signedURL ?? '';
  const signedRead = signedUrl
    ? await call(`/storage/v1${signedUrl}`, { raw: true })
    : { status: 0, bytes: new Uint8Array() };
  record(
    'الرابط الموقّع يعمل بلا جلسة',
    signed.status === 200 && signedRead.status === 200 && signedRead.bytes.length === PNG.length,
    `sign HTTP ${signed.status}, fetch HTTP ${signedRead.status}`,
  );

  const otherRead = await call(`/storage/v1/object/authenticated/${BUCKET_APPEAL}/${pathA}`, {
    token: tokenB,
    raw: true,
  });
  record('حساب آخر لا يقرأ مرفق غيره', otherRead.status >= 400, `HTTP ${otherRead.status}`);

  const adminRead = await call(`/storage/v1/object/authenticated/${BUCKET_APPEAL}/${pathA}`, {
    token: tokenM,
    raw: true,
  });
  record(
    'المسؤول المخوّل يقرأ المرفق',
    adminRead.status === 200 && adminRead.bytes.length === PNG.length,
    `HTTP ${adminRead.status}`,
  );

  const mediaPath = `${ids.a}/proof-media-${context.runId}.png`;
  const mediaUpload = await upload(created, BUCKET_MEDIA, mediaPath, tokenA);
  record('رفع وسائط المجتمع لحساب عادي', mediaUpload.status === 200, `HTTP ${mediaUpload.status}`);

  await insertRow('aani_admin_suspensions', {
    user_id: ids.s,
    admin_id: ids.m,
    state: 'active',
    reason: `proof run ${context.runId}`,
    start_at: new Date().toISOString(),
  });

  const pathS = `${ids.s}/proof-${context.runId}.png`;
  const suspendedAppealUpload = await upload(created, BUCKET_APPEAL, pathS, tokenS);
  record(
    'المعطّل يرفع مرفق طعنه',
    suspendedAppealUpload.status === 200,
    `HTTP ${suspendedAppealUpload.status}`,
  );

  const suspendedAppealRead = await call(
    `/storage/v1/object/authenticated/${BUCKET_APPEAL}/${pathS}`,
    { token: tokenS, raw: true },
  );
  record(
    'المعطّل يقرأ مرفق طعنه',
    suspendedAppealRead.status === 200 && suspendedAppealRead.bytes.length === PNG.length,
    `HTTP ${suspendedAppealRead.status}`,
  );

  const suspendedMediaUpload = await upload(
    created,
    BUCKET_MEDIA,
    `${ids.s}/proof-${context.runId}.png`,
    tokenS,
  );
  record(
    'المعطّل ممنوع من الرفع إلى aani-media',
    suspendedMediaUpload.status >= 400,
    `HTTP ${suspendedMediaUpload.status}`,
  );

  const suspendedMediaRead = await call(
    `/storage/v1/object/authenticated/${BUCKET_MEDIA}/${mediaPath}`,
    { token: tokenS, raw: true },
  );
  record(
    'المعطّل ممنوع من قراءة وسائط المجتمع',
    suspendedMediaRead.status >= 400,
    `HTTP ${suspendedMediaRead.status}`,
  );
}

// ---------------------------------------------------------------------------
// التشغيل
// ---------------------------------------------------------------------------

async function main() {
  const context = buildRunContext(newRunId());
  const created = newTracker(context.runId);
  let checkError = null;

  try {
    requireEnv();
    console.log(
      `run ${context.runId}: isolated target configured from the environment (no key is printed)`,
    );
    await runChecks(context, created);
  } catch (error) {
    checkError = error;
  } finally {
    // التنظيف يعمل حتى لو فشل إنشاء حساب أو رفع ملف في منتصف الطريق، وفشل أي
    // خطوة تنظيف يُسجَّل فشلاً (ويُفشل الاختبار أدناه).
    try {
      await cleanup(created);
    } catch (error) {
      record('cleanup: completed without throwing', false, error instanceof Error ? error.message : String(error));
    }
  }

  if (checkError) {
    record('proof run completed', false, checkError instanceof Error ? checkError.message : String(checkError));
  }

  const total = results.length;
  const failed = results.filter(result => !result.ok).length;
  console.log(`\n${total - failed}/${total} step(s) passed (checks and cleanup)`);
  if (failed > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
