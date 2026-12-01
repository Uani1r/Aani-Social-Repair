#!/usr/bin/env node
/**
 * اختبار سكربت إثبات Storage HTTP — بلا أي اتصال وبلا أسرار.
 *
 * يثبت ما لا يظهر إلا في تشغيل حقيقي على قاعدة معزولة:
 *   * معرّف تشغيل عشوائي فريد، وبريد فريد لكل حساب فيه، فلا إعادة استخدام
 *     لحساب من تشغيل سابق،
 *   * حارس الملكية: لا يُحذف مسار تخزين خارج مجلد أحد مستخدمي التشغيل،
 *   * نجاح الإنشاء بلا `id`: يُعتمد الحساب ببريده الفريد وحده بعد إثبات أنه
 *     أُنشئ الآن، ويُرفض حساب قديم أو بلا معرّف أو بلا وقت إنشاء أو قائمة غير
 *     مقروءة أو مقطوعة،
 *   * ترتيب التنظيف الملزم (التخزين، ثم الصفوف، ثم حسابات Auth) في الثابت
 *     وفي نص السكربت نفسه، ومعه: هدف التشغيل من البيئة فقط، وحارس
 *     AANI_PROOF_TARGET=isolated، وألا يطبع أي سطر مفتاحاً أو كلمة مرور.
 *
 * يُشغَّل في CI داخل مهمة Storage proof project guard (بلا أسرار).
 * أي حالة لا تطابق المتوقع تُفشل السكربت.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  CLEANUP_ORDER,
  LOOKUP_CLOCK_SKEW_MS,
  PROOF_PASSWORD,
  accountId,
  buildRunContext,
  findRunAccount,
  isOwnedStoragePath,
  isRunEmail,
  newRunId,
  resolveCreatedAccount,
} from './appeal-storage-http.proof.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const sourcePath = join(here, 'appeal-storage-http.proof.mjs');
const source = readFileSync(sourcePath, 'utf8');

let failures = 0;
let total = 0;

function check(label, condition, detail = '') {
  total += 1;
  if (condition) {
    console.log(`PASS  ${label}`);
    return;
  }
  failures += 1;
  console.log(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
}

// 1) معرّف التشغيل: عشوائي، والصيغة التي يعتمدها مسار التخزين -------------

const runIds = Array.from({ length: 256 }, () => newRunId());

check(
  'run id is 16 lowercase hex characters (usable in a storage path)',
  runIds.every(id => /^[0-9a-f]{16}$/.test(id)),
  runIds.find(id => !/^[0-9a-f]{16}$/.test(id)) ?? '',
);
check('run ids never repeat', new Set(runIds).size === runIds.length);
check('run id stays inside [A-Za-z0-9._-] as the storage policies require', runIds.every(id => /^[A-Za-z0-9._-]{1,120}$/.test(id)));

// 2) بريد فريد لكل حساب في التشغيل، ولا تقاطع بين تشغيلين -------------------

const keys = ['a', 'b', 's', 'm'];
const first = buildRunContext(runIds[0]);
const second = buildRunContext(runIds[1]);

check(
  'the run context carries its run id',
  first.runId === runIds[0] && second.runId === runIds[1],
);
check(
  'every account has a distinct email',
  keys.every(key => keys.filter(other => first.emails[key] === first.emails[other]).length === 1),
);
check(
  'every email contains the run id, so two runs never collide',
  keys.every(key => first.emails[key].includes(first.runId) && second.emails[key].includes(second.runId)),
);
check(
  'no email of one run appears in another run',
  keys.every(key => !second.emails[key].includes(first.runId)) &&
    keys.every(key => !first.emails[key].includes(second.runId)),
);
check(
  'emails are static addresses the admin API accepts',
  keys.every(key => /^[a-z0-9][a-z0-9._-]*@example\.test$/.test(first.emails[key])),
);

// 3) حارس الملكية قبل أي حذف ------------------------------------------------

const owners = ['11111111-aaaa-bbbb-cccc-dddddddddddd', '22222222-aaaa-bbbb-cccc-dddddddddddd'];

check('owns: a file directly in the folder of a run user', isOwnedStoragePath(`${owners[0]}/proof-abc.png`, owners));
check('owns: a file nested deeper under that folder', isOwnedStoragePath(`${owners[1]}/nested/proof-abc.png`, owners));
check(
  'refuses: a folder of an account this run did not create',
  !isOwnedStoragePath(`${owners[0]}/proof.png`, owners.slice(1)),
);
check('refuses: a path with no owner segment', !isOwnedStoragePath('/proof-abc.png', owners));
check('refuses: an empty path', !isOwnedStoragePath('', owners));
check('refuses: a non-string path', !isOwnedStoragePath(undefined, owners));
check(
  'refuses: an owner list that is not an array',
  !isOwnedStoragePath(`${owners[0]}/proof.png`, owners[0]),
);
check('refuses: an empty owner list', !isOwnedStoragePath(`${owners[0]}/proof.png`, []));

// 4) ترتيب التنظيف: في الثابت وفي نص السكربت نفسه --------------------------

check(
  'the cleanup order constant is storage, then rows, then auth accounts',
  CLEANUP_ORDER.length === 3 &&
    CLEANUP_ORDER[0] === 'storage' &&
    CLEANUP_ORDER[1] === 'rows' &&
    CLEANUP_ORDER[2] === 'auth-users',
  CLEANUP_ORDER.join(' → '),
);

const positions = {
  storage: source.indexOf('removeObject(object.bucket, object.path)'),
  rows: source.indexOf("'aani_admin_suspensions'"),
  users: source.indexOf('removeAccount(user.id)'),
};
check(
  'the script removes storage before rows before auth accounts',
  positions.storage > -1 &&
    positions.storage < positions.rows &&
    positions.rows < positions.users,
  `storage@${positions.storage}, rows@${positions.rows}, users@${positions.users}`,
);
check(
  'the script runs every cleanup step even when one fails',
  /async function cleanupStep/.test(source) && /catch \(error\)/.test(source),
);
check(
  'the script always runs cleanup, whether the run passed or failed',
  /finally \{/.test(source) && /await cleanup\(created\)/.test(source),
);

// 5) الإنشاء بلا id: إثبات الملكية قبل التتبع، وإيقاف بلا حذف عند فشلها ------

const startedAt = Date.parse('2026-05-01T10:00:00.000Z');
const runEmail = first.emails.a;
const otherEmail = second.emails.a;
const knownId = 'a1b2c3d4-0000-4000-8000-000000000001';

const runAccount = { id: knownId, email: runEmail, created_at: '2026-05-01T10:00:05.000Z' };
const lookupWith = (users, extra = {}) => ({
  users,
  status: 200,
  readable: true,
  complete: true,
  ...extra,
});
const decide = overrides =>
  resolveCreatedAccount({
    status: 201,
    body: { email: runEmail },
    lookup: lookupWith([runAccount]),
    email: runEmail,
    runId: first.runId,
    notBefore: startedAt,
    ...overrides,
  });

const direct = resolveCreatedAccount({
  status: 201,
  body: { id: knownId, email: runEmail },
  email: runEmail,
  runId: first.runId,
  notBefore: startedAt,
});
check(
  'create with an id: adopted directly, and no account list is read',
  direct.ok === true && direct.id === knownId && direct.adopted === false,
);

const adopted = decide();
check(
  'create without an id: the account of this run is adopted by its unique email',
  adopted.ok === true && adopted.id === knownId && adopted.adopted === true,
);

const reused = decide({
  lookup: lookupWith([{ ...runAccount, created_at: '2026-05-01T09:00:00.000Z' }]),
});
check(
  'create without an id: an account created before this run is refused (no reuse)',
  reused.ok === false && reused.reason === 'created-before-this-run',
);

const skewed = decide({
  lookup: lookupWith([{ ...runAccount, created_at: '2026-05-01T09:59:30.000Z' }]),
});
check(
  'create without an id: a creation time inside the clock skew still counts',
  skewed.ok === true && skewed.id === knownId && skewed.adopted === true,
);

const foreign = decide({ lookup: lookupWith([{ ...runAccount, email: otherEmail }]) });
check(
  "create without an id: another run's email is never adopted",
  foreign.ok === false && foreign.reason === 'no-account-with-this-run-email',
);

const emptyList = decide({ lookup: lookupWith([]) });
check(
  'create without an id: no account with the run email means no ownership',
  emptyList.ok === false && emptyList.reason === 'no-account-with-this-run-email',
);

const unreadable = decide({ lookup: { users: [], status: 500, readable: false, complete: false } });
check(
  'create without an id: an unreadable account list proves nothing',
  unreadable.ok === false && unreadable.reason.startsWith('user-list-unreadable'),
);

const truncated = decide({
  lookup: lookupWith([{ ...runAccount, email: otherEmail }], { complete: false }),
});
check(
  'create without an id: a truncated list is not evidence of absence',
  truncated.ok === false && truncated.reason === 'user-list-truncated',
);

const idless = decide({
  lookup: lookupWith([{ email: runEmail, created_at: '2026-05-01T10:00:05.000Z' }]),
});
check(
  'create without an id: an account without an id is not adopted',
  idless.ok === false && idless.reason === 'account-without-id',
);

const undated = decide({ lookup: lookupWith([{ id: knownId, email: runEmail }]) });
const unparsable = decide({
  lookup: lookupWith([{ id: knownId, email: runEmail, created_at: 'not a date' }]),
});
check(
  'create without an id: an unknown creation time is not adopted',
  undated.ok === false &&
    undated.reason === 'created-at-unknown' &&
    unparsable.ok === false &&
    unparsable.reason === 'created-at-unknown',
);

const ambiguous = decide({
  lookup: lookupWith([runAccount, { ...runAccount, id: 'another-id' }]),
});
check(
  'create without an id: two accounts with the same run email are never adopted',
  ambiguous.ok === false && ambiguous.reason === 'ambiguous-accounts-with-this-run-email',
);

const failedCreate = decide({ status: 422 });
check(
  'a failed create adopts nothing, even when the run email exists',
  failedCreate.ok === false && failedCreate.reason === 'create-failed',
);

const noStart = decide({ notBefore: undefined });
check(
  'create without an id: no run start time means ownership cannot be proven',
  noStart.ok === false && noStart.reason === 'run-start-unknown',
);

check(
  "only this run's emails may be searched for",
  isRunEmail(runEmail, first.runId) === true &&
    isRunEmail(otherEmail, first.runId) === false &&
    isRunEmail(undefined, first.runId) === false,
);
check(
  'the clock skew tolerance is a positive number of milliseconds',
  Number.isFinite(LOOKUP_CLOCK_SKEW_MS) && LOOKUP_CLOCK_SKEW_MS > 0,
);
check(
  'an account id must be a non-blank string',
  accountId({ id: knownId }) === knownId &&
    accountId({ id: '   ' }) === null &&
    accountId({}) === null &&
    accountId(null) === null,
);
check(
  'the account finder compares the email exactly, not by prefix',
  findRunAccount(
    [
      {
        id: knownId,
        email: `aani-proof-${first.runId}-a-extra@example.test`,
        created_at: '2026-05-01T10:00:05.000Z',
      },
    ],
    { email: runEmail, runId: first.runId, notBefore: startedAt },
  ).reason === 'no-account-with-this-run-email',
);

// 6) البيئة والحارس: لا هدف من سطر الأوامر، ولا إنتاج ----------------------

check(
  'the isolated-target guard is enforced before any request',
  /process\.env\.AANI_PROOF_TARGET \?\? ''/.test(source) && /!== 'isolated'/.test(source),
);
check(
  'the script checks ownership of every storage path before deleting it',
  /isOwnedStoragePath\(object\.path, created\.userIds\)/.test(source),
);
check(
  'a failed account creation fails the run instead of reusing an old account',
  /not reusing an existing account/.test(source),
);
check(
  "the script resolves a missing id from this run's email before tracking anything",
  /resolveCreatedAccount\(/.test(source) && /lookupRunAccounts\(email\)/.test(source),
);
check(
  'the account list is read only when the create response carries no id',
  /!accountId\(response\.json\)/.test(source),
);
check(
  'the id is registered for cleanup right after ownership is proven',
  /registerCreatedUser\(created, \{ key, email, id: resolved\.id \}\)/.test(source),
);
check(
  'without proof of ownership the run stops and nothing is deleted',
  /ownership not proven, nothing deleted/.test(source) && /needs manual removal/.test(source),
);
check(
  'the script reads no target from the command line',
  !/process\.argv\[[2-9]\]/.test(source) && !/process\.argv\.slice|process\.argv\.length > 2/.test(source),
);
check(
  'the script never mentions the production project ref',
  !/auqqqwfjxrxizlmeweka/.test(source),
);

// 7) لا يطبع مفتاحاً ولا كلمة مرور -----------------------------------------

const outputLinePattern = /console\.(log|error|warn)|process\.stdout|process\.stderr|record\(/;
const secretPattern = /PROOF_PASSWORD|serviceKey|serviceKey\b|anonKey|SERVICE_ROLE_KEY|ANON_KEY/i;
const outputLines = source
  .split('\n')
  .map((line, index) => ({ line, index: index + 1 }))
  .filter(({ line }) => outputLinePattern.test(line));
const leaking = outputLines.filter(({ line }) => secretPattern.test(line));

check(
  'no output line prints the password or a key',
  leaking.length === 0,
  leaking.map(({ index }) => `line ${index}`).join(', '),
);
check(
  'the password literal appears only as the exported constant',
  source.split('\n').filter(line => line.includes(PROOF_PASSWORD)).length === 1,
  source
    .split('\n')
    .map((line, index) => (line.includes(PROOF_PASSWORD) ? index + 1 : 0))
    .filter(Boolean)
    .join(', '),
);

// ---------------------------------------------------------------------------

console.log(`\n${total - failures}/${total} assertion(s) passed`);
if (failures > 0) process.exitCode = 1;
