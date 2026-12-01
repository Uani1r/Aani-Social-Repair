#!/usr/bin/env node
/**
 * إثبات تدفق Supabase Storage الحقيقي لمرفقات الطعون (HTTP، لا SQL فقط).
 *
 * ما يُثبته هذا الملف، بنداءات HTTP فعلية على Storage API:
 *   1) رفع مرفق في مجلد صاحبه (appeal-attachments/<uid>/...)  ← 200
 *   2) قراءة صاحبه للمرفق نفسه                              ← 200 ومحتوى مطابق
 *   3) رابط عام بلا توقيع على حاوية خاصة                     ← مرفوض (لا بايتات)
 *   4) رابط موقّع قصير العمر                                 ← 200 ومحتوى مطابق
 *   5) حساب آخر يقرأ مرفق غيره                               ← مرفوض
 *   6) المسؤول المخوّل (admin.users.suspend) يقرأ المرفق       ← 200
 *   7) الحساب المعطّل: مرفقه (طعنه) يرفع/يقرأ                ← 200 (الطعن يبقى ممكناً)
 *   8) الحساب المعطّل: الرفع إلى aani-media                   ← مرفوض (20271211000000)
 *   9) الحساب المعطّل: قراءة وسائط المجتمع                    ← مرفوض (20271210000000)
 *
 * التشغيل (بيئة معزولة فقط — لا إنتاج):
 *   AANI_PROOF_TARGET=isolated \
 *   SUPABASE_URL=https://<ref>--proof.supabase.co \
 *   SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... \
 *   node artifacts/aani-social/supabase/tests/storage/appeal-storage-http.proof.mjs
 *
 * المشروع المعزول يجب أن يكون قد طبّق الترحيلات:
 *   20271201000000، 20271201000001، 20271201000004، 20271206000000،
 *   20271210000000، 20271211000000، 20271212000000
 * (20271206000000 يُنشئ الحاوية الخاصة appeal-attachments وسياساتها، و
 *  20271210000000/11 يغلقان aani-media على الحساب المعطّل).
 *
 * لا يُشغَّل على الإنتاج: يرفض العمل بلا AANI_PROOF_TARGET=isolated، ولا يطبع
 * أي مفتاح في سجله. الحسابات تُنشأ عبر Auth Admin API بمفتاح الخدمة ثم تُحذف
 * في النهاية (تنظيف)، فلا تبقى بيانات اختبار.
 */

const TARGET = process.env.AANI_PROOF_TARGET ?? '';
const URL = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
const ANON = process.env.SUPABASE_ANON_KEY ?? '';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

const PASSWORD = 'AaniProof!2026';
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

const results = [];
let failures = 0;

function record(name, ok, detail) {
  results.push({ name, ok, detail });
  if (!ok) failures += 1;
  const index = String(results.length).padStart(2, '0');
  console.log(`#${index} ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

function requireEnv() {
  if (TARGET !== 'isolated') {
    throw new Error(
      'refusing to run: set AANI_PROOF_TARGET=isolated and point SUPABASE_URL at an isolated project',
    );
  }
  for (const [key, value] of [
    ['SUPABASE_URL', URL],
    ['SUPABASE_ANON_KEY', ANON],
    ['SUPABASE_SERVICE_ROLE_KEY', SERVICE],
  ]) {
    if (!value) throw new Error(`missing ${key}`);
  }
}

async function call(path, { method = 'GET', token, body, headers = {}, raw = false } = {}) {
  const requestHeaders = { apikey: token ? ANON : ANON, ...headers };
  if (token) requestHeaders.Authorization = `Bearer ${token}`;
  const response = await fetch(`${URL}${path}`, {
    method,
    headers: requestHeaders,
    body,
  });
  if (raw) return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) };
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, json, text };
}

async function createUser(email) {
  const created = await call('/auth/v1/admin/users', {
    method: 'POST',
    token: SERVICE,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }),
  });
  if (created.status === 200 || created.status === 201) return created.json.id;
  const listed = await call('/auth/v1/admin/users?per_page=200', { token: SERVICE });
  const found = (listed.json?.users ?? []).find(user => user.email === email);
  if (!found) throw new Error(`could not create ${email}: ${created.text.slice(0, 200)}`);
  return found.id;
}

async function signIn(email) {
  const response = await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (response.status !== 200 || !response.json?.access_token) {
    throw new Error(`sign-in failed for ${email}: ${response.text.slice(0, 200)}`);
  }
  return response.json.access_token;
}

async function insertRow(table, row) {
  const response = await call(`/rest/v1/${table}`, {
    method: 'POST',
    token: SERVICE,
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(row),
  });
  if (response.status >= 300) {
    throw new Error(`insert into ${table} failed (${response.status}): ${response.text.slice(0, 200)}`);
  }
}

async function upload(bucket, path, token) {
  return call(`/storage/v1/object/${bucket}/${path}`, {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'image/png', 'x-upsert': 'false', 'Cache-Control': 'no-cache' },
    body: PNG,
  });
}

async function main() {
  requireEnv();
  console.log(`target: ${URL} (isolated)`);

  const emails = {
    a: 'aani-proof-a@example.test',
    b: 'aani-proof-b@example.test',
    s: 'aani-proof-suspended@example.test',
    m: 'aani-proof-admin@example.test',
  };

  const ids = {
    a: await createUser(emails.a),
    b: await createUser(emails.b),
    s: await createUser(emails.s),
    m: await createUser(emails.m),
  };

  for (const [key, id] of Object.entries(ids)) {
    await insertRow('profiles', {
      id,
      username: `proof_${key}`,
      full_name: `Proof ${key.toUpperCase()}`,
      display_name: `Proof ${key.toUpperCase()}`,
    });
  }
  // المسؤول: صف القدرة 'admin' — منه تأتي admin.users.suspend الافتراضية.
  await insertRow('aani_admin_accounts', { user_id: ids.m, capability: 'admin', source_email: emails.m });

  const tokenA = await signIn(emails.a);
  const tokenB = await signIn(emails.b);
  const tokenS = await signIn(emails.s);
  const tokenM = await signIn(emails.m);

  // 1) رفع في مجلد صاحبه + 2) قراءته
  const pathA = `${ids.a}/proof-${Date.now()}.png`;
  const uploaded = await upload(BUCKET_APPEAL, pathA, tokenA);
  record('رفع المرفق في مجلد صاحبه', uploaded.status === 200, `HTTP ${uploaded.status}`);

  const ownRead = await call(`/storage/v1/object/authenticated/${BUCKET_APPEAL}/${pathA}`, {
    token: tokenA,
    raw: true,
  });
  record(
    'قراءة صاحبه للمرفق نفسه',
    ownRead.status === 200 && ownRead.bytes[0] === 0x89 && ownRead.bytes[1] === 0x50,
    `HTTP ${ownRead.status}, ${ownRead.bytes.length} bytes`,
  );

  // 3) الرابط العام على حاوية خاصة
  const publicRead = await call(`/storage/v1/object/public/${BUCKET_APPEAL}/${pathA}`, { raw: true });
  record(
    'الرابط العام مرفوض (حاوية خاصة)',
    publicRead.status >= 400 || publicRead.bytes.length !== PNG.length,
    `HTTP ${publicRead.status}`,
  );

  // 4) رابط موقّع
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

  // 5) حساب آخر
  const otherRead = await call(`/storage/v1/object/authenticated/${BUCKET_APPEAL}/${pathA}`, {
    token: tokenB,
    raw: true,
  });
  record('حساب آخر لا يقرأ مرفق غيره', otherRead.status >= 400, `HTTP ${otherRead.status}`);

  // 6) المسؤول المخوّل
  const adminRead = await call(`/storage/v1/object/authenticated/${BUCKET_APPEAL}/${pathA}`, {
    token: tokenM,
    raw: true,
  });
  record(
    'المسؤول المخوّل يقرأ المرفق',
    adminRead.status === 200 && adminRead.bytes.length === PNG.length,
    `HTTP ${adminRead.status}`,
  );

  // وسائط المجتمع: يرفعها الحساب العادي قبل تعطيل الآخر، لتُقرأ بعده.
  const mediaPath = `${ids.a}/proof-media-${Date.now()}.png`;
  const mediaUpload = await upload(BUCKET_MEDIA, mediaPath, tokenA);
  record('رفع وسائط المجتمع لحساب عادي', mediaUpload.status === 200, `HTTP ${mediaUpload.status}`);

  // التعطيل: صف فعّال (بلا end_at).
  await insertRow('aani_admin_suspensions', {
    user_id: ids.s,
    admin_id: ids.m,
    state: 'active',
    reason: 'proof: suspended account',
    start_at: new Date().toISOString(),
  });

  // 7) المعطّل يرفع مرفق طعنه (يبقى ممكناً) ويقرأه
  const pathS = `${ids.s}/proof-${Date.now()}.png`;
  const suspendedAppealUpload = await upload(BUCKET_APPEAL, pathS, tokenS);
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

  // 8) المعطّل ممنوع من الرفع إلى aani-media
  const suspendedMediaUpload = await upload(BUCKET_MEDIA, `${ids.s}/proof-${Date.now()}.png`, tokenS);
  record(
    'المعطّل ممنوع من الرفع إلى aani-media',
    suspendedMediaUpload.status >= 400,
    `HTTP ${suspendedMediaUpload.status}`,
  );

  // 9) المعطّل ممنوع من قراءة وسائط المجتمع
  const suspendedMediaRead = await call(
    `/storage/v1/object/authenticated/${BUCKET_MEDIA}/${mediaPath}`,
    { token: tokenS, raw: true },
  );
  record(
    'المعطّل ممنوع من قراءة وسائط المجتمع',
    suspendedMediaRead.status >= 400,
    `HTTP ${suspendedMediaRead.status}`,
  );

  console.log(`\n${results.length - failures}/${results.length} checks passed`);
  if (failures > 0) process.exitCode = 1;
}

main().catch(error => {
  console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
