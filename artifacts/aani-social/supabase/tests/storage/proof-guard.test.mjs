#!/usr/bin/env node
/**
 * اختبار حارس مشروع إثبات Storage HTTP — بلا أسرار حقيقية وبلا أي اتصال.
 *
 * يُشغَّل في CI: الصيغتان المدعومتان، ورفض userinfo و@ والمنافذ والمسارات
 * والاستعلامات، ورفض مشروع الإنتاج، واختلاف المشروع، والمضيف المزيف، والعناوين
 * الفارغة، ثم فحص تشغيل الحارس من البيئة أنه لا يطبع أي جزء من العنوان.
 *
 * أي حالة لا تطابق المتوقع تُفشل السكربت.
 */

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { evaluateTargets } from './proof-guard.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const guardPath = join(here, 'proof-guard.mjs');

const ref = 'abcdefghijklmnopqrst';
const other = 'zyxwvutsrqponmlkjihg';
const prod = 'auqqqwfjxrxizlmeweka';
const pooler = 'aws-0-eu-central-1.pooler.supabase.com';
const password = 'S3cretPassw0rd';

const apiOk = `https://${ref}.supabase.co`;
const dbDirectOk = `postgresql://postgres:${password}@db.${ref}.supabase.co:5432/postgres`;
const dbPoolerOk = `postgresql://postgres.${ref}:${password}@${pooler}:6543/postgres`;

let failures = 0;
let total = 0;

function passes(expected, label, { apiUrl = apiOk, dbUrl = dbDirectOk } = {}) {
  total += 1;
  const result = evaluateTargets({ apiUrl, dbUrl, productionRef: prod });

  if (expected === 'ok') {
    if (result.ok !== true) {
      failures += 1;
      console.log(`FAIL  ${label} — expected ok, got ${result.reason}`);
      return;
    }
    console.log(`PASS  ${label}`);
    return;
  }

  if (result.ok === true || result.reason !== expected) {
    failures += 1;
    console.log(`FAIL  ${label} — expected ${expected}, got ${result.ok ? 'ok' : result.reason}`);
    return;
  }
  console.log(`PASS  ${label}`);
}

// 1) الصيغتان المدعومتان وحالات مقبولة صريحة -------------------------------
passes('ok', 'supported: direct db.<ref>.supabase.co');
passes('ok', 'supported: pooler postgres.<ref>@<region>.pooler.supabase.com', { dbUrl: dbPoolerOk });
passes('ok', 'supported: trailing slash on the API URL', { apiUrl: `${apiOk}/` });
passes('ok', 'supported: explicit :443 on the API URL', { apiUrl: `https://${ref}.supabase.co:443` });
passes('ok', 'supported: postgres:// scheme', {
  dbUrl: `postgres://postgres:${password}@db.${ref}.supabase.co:5432/postgres`,
});
passes('ok', 'supported: database URL without a port', {
  dbUrl: `postgresql://postgres:${password}@db.${ref}.supabase.co/postgres`,
});
passes('ok', 'supported: database path "/"', {
  dbUrl: `postgresql://postgres:${password}@db.${ref}.supabase.co:5432/`,
});
passes('ok', 'supported: pooler on port 5432', {
  dbUrl: `postgresql://postgres.${ref}:${password}@${pooler}:5432/postgres`,
});

// 2) userinfo و@ والمنافذ على عنوان API ---------------------------------
passes('api-url-has-userinfo', 'refused: https://<ref>.supabase.co:443@evil.com', {
  apiUrl: `https://${ref}.supabase.co:443@evil.com`,
});
passes('api-url-has-userinfo', 'refused: user@<ref>.supabase.co', {
  apiUrl: `https://user@${ref}.supabase.co`,
});
passes('api-url-has-userinfo', 'refused: user:pass@<ref>.supabase.co', {
  apiUrl: `https://user:${password}@${ref}.supabase.co`,
});
passes('api-url-has-port', 'refused: API URL on port 8443', {
  apiUrl: `https://${ref}.supabase.co:8443`,
});
passes('api-url-has-path', 'refused: API URL with a path', {
  apiUrl: `${apiOk}/storage/v1`,
});
passes('api-url-has-query-or-fragment', 'refused: API URL with a query', {
  apiUrl: `${apiOk}/?redirect=evil`,
});
passes('api-url-has-query-or-fragment', 'refused: API URL with a fragment', {
  apiUrl: `${apiOk}#evil`,
});
passes('api-url-not-https', 'refused: plain http API URL', {
  apiUrl: `http://${ref}.supabase.co`,
});

// 3) مضيف مزيف أو ملتبس -------------------------------------------------
passes('api-url-host-not-supabase', 'refused: <ref>.supabase.co as a path of another host', {
  apiUrl: `https://evil.com/${ref}.supabase.co`,
});
passes('api-url-host-not-supabase', 'refused: <ref>.supabase.co.evil.com', {
  apiUrl: `https://${ref}.supabase.co.evil.com`,
});
passes('api-url-host-not-supabase', 'refused: <ref>.supabase.co.localhost', {
  apiUrl: `https://${ref}.supabase.co.localhost`,
});
passes('api-url-host-not-supabase', 'refused: subdomain of a lookalike domain', {
  apiUrl: `https://${ref}.supabase.co.evil.test`,
});
passes('database-url-host', 'refused: database host with a lookalike suffix', {
  dbUrl: `postgresql://postgres:${password}@db.${ref}.supabase.co.evil.com:5432/postgres`,
});
passes('database-url-host', 'refused: <ref> host hidden in the database path', {
  dbUrl: `postgresql://postgres:${password}@evil.com:5432/db.${ref}.supabase.co`,
});
passes('database-url-host', 'refused: localhost database host', {
  dbUrl: `postgresql://postgres:${password}@localhost:5432/postgres`,
});

// 4) مشروع الإنتاج -------------------------------------------------------
passes('production-ref', 'refused: production ref in the API URL', {
  apiUrl: `https://${prod}.supabase.co`,
  dbUrl: `postgresql://postgres:${password}@db.${prod}.supabase.co:5432/postgres`,
});
passes('production-ref', 'refused: production ref in the database (direct)', {
  dbUrl: `postgresql://postgres:${password}@db.${prod}.supabase.co:5432/postgres`,
});
passes('production-ref', 'refused: production ref in the database (pooler)', {
  dbUrl: `postgresql://postgres.${prod}:${password}@${pooler}:6543/postgres`,
});

// 5) اختلاف المشروع -------------------------------------------------------
passes('project-mismatch', 'refused: mismatch (direct)', {
  dbUrl: `postgresql://postgres:${password}@db.${other}.supabase.co:5432/postgres`,
});
passes('project-mismatch', 'refused: mismatch (pooler)', {
  dbUrl: `postgresql://postgres.${other}:${password}@${pooler}:6543/postgres`,
});

// 6) صيغ قاعدة غير مدعومة ------------------------------------------------
passes('database-url-scheme', 'refused: mysql scheme', {
  dbUrl: `mysql://postgres:${password}@db.${ref}.supabase.co:3306/postgres`,
});
passes('database-url-missing-userinfo', 'refused: database URL without a user', {
  dbUrl: `postgresql://db.${ref}.supabase.co:5432/postgres`,
});
passes('database-url-missing-password', 'refused: database URL without a password', {
  dbUrl: `postgresql://postgres@db.${ref}.supabase.co:5432/postgres`,
});
passes('database-url-user', 'refused: direct host with a pooler-style user', {
  dbUrl: `postgresql://postgres.${ref}:${password}@db.${ref}.supabase.co:5432/postgres`,
});
passes('database-url-user', 'refused: pooler user without postgres.<ref>', {
  dbUrl: `postgresql://postgres:${password}@${pooler}:6543/postgres`,
});
passes('database-url-port', 'refused: direct host on port 6543', {
  dbUrl: `postgresql://postgres:${password}@db.${ref}.supabase.co:6543/postgres`,
});
passes('database-url-port', 'refused: pooler on port 8443', {
  dbUrl: `postgresql://postgres.${ref}:${password}@${pooler}:8443/postgres`,
});
passes('database-url-path', 'refused: database path other than /postgres', {
  dbUrl: `postgresql://postgres:${password}@db.${ref}.supabase.co:5432/other`,
});
passes('database-url-has-fragment', 'refused: database URL with a fragment', {
  dbUrl: `postgresql://postgres:${password}@db.${ref}.supabase.co:5432/postgres#frag`,
});
passes('database-url-invalid', 'refused: database URL that does not parse', {
  dbUrl: 'postgresql://',
});

// 7) عناوين فارغة أو غير صالحة ------------------------------------------
passes('missing-api-url', 'refused: empty API URL', { apiUrl: '' });
passes('missing-database-url', 'refused: empty database URL', { dbUrl: '' });
passes('api-url-invalid', 'refused: API URL that does not parse', { apiUrl: 'not a url' });

// 8) الحارس من البيئة: لا وسيط ولا طباعة أي جزء من العنوان ----------------
function runGuard(env) {
  try {
    const stdout = execFileSync(process.execPath, [guardPath], {
      env: { PATH: process.env.PATH ?? '', ...env },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, output: stdout };
  } catch (error) {
    return {
      status: error.status ?? 1,
      output: `${error.stdout ?? ''}${error.stderr ?? ''}`,
    };
  }
}

function expectGuard(env, { status, includes }, label) {
  const result = runGuard(env);
  const output = String(result.output ?? '');
  const problems = [];

  if (result.status !== status) problems.push(`exit ${result.status}, expected ${status}`);
  for (const text of includes) {
    if (!output.includes(text)) problems.push(`output must include "${text}"`);
  }
  for (const text of [password, 'supabase.co', ref, prod]) {
    if (output.includes(text)) problems.push('output must not include any part of the URLs');
  }

  total += 1;
  if (problems.length > 0) {
    failures += 1;
    console.log(`FAIL  ${label} — ${problems.join('; ')}`);
    return;
  }
  console.log(`PASS  ${label}`);
}

expectGuard(
  { PROOF_SUPABASE_URL: apiOk, PROOF_DATABASE_URL: dbDirectOk },
  { status: 0, includes: ['target project: verified'] },
  'env only: a valid isolated pair passes, and the output prints no URL part',
);

expectGuard(
  { PROOF_SUPABASE_URL: `https://${prod}.supabase.co`, PROOF_DATABASE_URL: `postgresql://postgres:${password}@db.${prod}.supabase.co:5432/postgres` },
  { status: 1, includes: ['refused: production-ref'] },
  'env only: production is refused, and the output prints no URL part',
);

expectGuard(
  { PROOF_SUPABASE_URL: apiOk, PROOF_DATABASE_URL: `postgresql://postgres:${password}@db.${other}.supabase.co:5432/postgres` },
  { status: 1, includes: ['refused: project-mismatch'] },
  'env only: a mismatch is refused, and the output prints no URL part',
);

expectGuard(
  { PROOF_SUPABASE_URL: `${apiOk}:443@evil.com`, PROOF_DATABASE_URL: dbDirectOk },
  { status: 1, includes: ['refused: api-url-has-userinfo'] },
  'env only: userinfo is refused, and the output prints no URL part',
);

expectGuard(
  { PROOF_SUPABASE_URL: '', PROOF_DATABASE_URL: dbDirectOk },
  { status: 1, includes: ['refused: missing-api-url'] },
  'env only: a missing URL is refused, and the output prints no URL part',
);

console.log(`\n${total - failures}/${total} guard case(s) passed`);
if (failures > 0) process.exitCode = 1;
