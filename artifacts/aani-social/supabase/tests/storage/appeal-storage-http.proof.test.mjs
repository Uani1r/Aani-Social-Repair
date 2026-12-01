#!/usr/bin/env node
/**
 * اختبار سكربت إثبات Storage HTTP — بلا أي اتصال وبلا أسرار.
 *
 * يثبت ما لا يظهر إلا في تشغيل حقيقي على قاعدة معزولة:
 *   * معرّف تشغيل عشوائي فريد، وبريد فريد لكل حساب فيه، فلا إعادة استخدام
 *     لحساب من تشغيل سابق،
 *   * حارس الملكية: لا يُحذف مسار تخزين خارج مجلد أحد مستخدمي التشغيل،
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
  PROOF_PASSWORD,
  buildRunContext,
  isOwnedStoragePath,
  newRunId,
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

// 5) البيئة والحارس: لا هدف من سطر الأوامر، ولا إنتاج ----------------------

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
  'the script reads no target from the command line',
  !/process\.argv\[[2-9]\]/.test(source) && !/process\.argv\.slice|process\.argv\.length > 2/.test(source),
);
check(
  'the script never mentions the production project ref',
  !/auqqqwfjxrxizlmeweka/.test(source),
);

// 6) لا يطبع مفتاحاً ولا كلمة مرور -----------------------------------------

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
