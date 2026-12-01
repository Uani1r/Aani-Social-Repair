#!/usr/bin/env node
/**
 * حارس مشروع إثبات Storage HTTP — تحقق صارم من العنوانين قبل أي اتصال.
 *
 * يقرأ من البيئة فقط، ولا يستقبل أي عنوان أو سرّ كوسيط سطر أوامر:
 *   PROOF_SUPABASE_URL       https://<ref>.supabase.co
 *   PROOF_DATABASE_URL       postgresql://…
 *   PROOF_PRODUCTION_REF     (اختياري) مشروع الإنتاج المرفوض
 *
 * التحقق على المضيف الكامل، لا على «يحتوي» أو استخراج جزئي:
 *   * عنوان API: https فقط، بلا userinfo (أي `@`)، بلا مسار، بلا استعلام أو
 *     fragment، وبلا منفذ غير الافتراضي (443 يُطبَّع إلى لا منفذ). فصيغة مثل
 *     https://ref.supabase.co:443@evil.com تُرفض لأن لها userinfo، ومضيفها evil.com.
 *   * عنوان القاعدة: postgres/postgresql، بمستخدم `postgres` للصيغة المباشرة أو
 *     `postgres.<ref>` للمجمّعة، ومنفذ 5432 أو 6543 (أو لا منفذ)، ومسار
 *     /postgres وحده، ومضيف db.<ref>.supabase.co أو <region>.pooler.supabase.com.
 *   * مشروع الإنتاج يُرفض دائماً، حتى لو تطابق العنوانان.
 *   * المرجعان يجب أن يتطابقا.
 *
 * لا تُطبع أي قطعة من العناوين: لا مضيف، ولا مستخدم، ولا كلمة مرور، ولا ref.
 * عند الرفض يُطبع رمز السبب وحده، وعند النجاح سطر واحد بلا قيم.
 */

import { pathToFileURL } from 'node:url';

export const DEFAULT_PRODUCTION_REF = 'auqqqwfjxrxizlmeweka';

const API_HOST = /^([a-z0-9]+)\.supabase\.co$/;
const DB_DIRECT_HOST = /^db\.([a-z0-9]+)\.supabase\.co$/;
const DB_POOLER_HOST = /^([a-z0-9-]+)\.pooler\.supabase\.com$/;
const DB_USER_DIRECT = /^postgres$/;
const DB_USER_POOLER = /^postgres\.([a-z0-9]+)$/;

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
}

/**
 * @returns {{ ok: true, ref: string } | { ok: false, reason: string }}
 *   رمز السبب لا يحتوي أي جزء من العناوين.
 */
export function evaluateTargets({ apiUrl, dbUrl, productionRef = DEFAULT_PRODUCTION_REF }) {
  const refuse = reason => ({ ok: false, reason });

  if (!apiUrl) return refuse('missing-api-url');
  if (!dbUrl) return refuse('missing-database-url');

  // ---- عنوان API ----
  let api;
  try {
    api = new URL(apiUrl);
  } catch {
    return refuse('api-url-invalid');
  }
  if (api.protocol !== 'https:') return refuse('api-url-not-https');
  if (api.username !== '' || api.password !== '') return refuse('api-url-has-userinfo');
  // 443 هو منفذ https الافتراضي، وWHATWG يُطبّعه إلى سلسلة فارغة.
  if (api.port !== '') return refuse('api-url-has-port');

  // المضيف قبل المسار والاستعلام: عنوان بمضيف مزيف أو شبيه يُصنَّف مضيفاً،
  // فلا يُقرأ رفضه كأنه مسار على مضيف صحيح.
  const apiMatch = API_HOST.exec(api.hostname);
  if (!apiMatch) return refuse('api-url-host-not-supabase');
  const apiRef = apiMatch[1];

  if (api.search !== '' || api.hash !== '') return refuse('api-url-has-query-or-fragment');
  if (api.pathname !== '' && api.pathname !== '/') return refuse('api-url-has-path');

  // ---- عنوان القاعدة ----
  let db;
  try {
    db = new URL(dbUrl);
  } catch {
    return refuse('database-url-invalid');
  }
  // عنوان بلا authority لا يُقبل: `new URL('postgresql://')` لا يرمي بل يعطي
  // مضيفاً فارغاً، فيُصنَّف هنا غير صالح لا «ناقص مستخدم».
  const dbAuthority = dbUrl.replace(/^[A-Za-z][A-Za-z0-9+.-]*:\/\//, '');
  if (dbAuthority === dbUrl || dbAuthority.split('/')[0] === '') {
    return refuse('database-url-invalid');
  }
  if (db.hostname === '') return refuse('database-url-invalid');
  if (db.protocol !== 'postgres:' && db.protocol !== 'postgresql:') return refuse('database-url-scheme');
  if (db.hash !== '') return refuse('database-url-has-fragment');

  // المضيف قبل المسار وقبل بيانات المستخدم: عنوان بمضيف مزيف أو عنوان يخفي
  // <ref> داخل مساره يُصنَّف مضيفاً، لا مساراً.
  const directHost = DB_DIRECT_HOST.exec(db.hostname);
  const poolerHost = DB_POOLER_HOST.exec(db.hostname);
  if (!directHost && !poolerHost) return refuse('database-url-host');

  // المسار المسموح: /postgres أو /. أي مسار آخر مرفوض.
  if (db.pathname !== '' && db.pathname !== '/' && db.pathname !== '/postgres') {
    return refuse('database-url-path');
  }

  if (db.username === '') return refuse('database-url-missing-userinfo');
  if (db.password === '') return refuse('database-url-missing-password');

  const dbUser = safeDecode(db.username);
  let dbRef;

  if (directHost) {
    if (!DB_USER_DIRECT.test(dbUser)) return refuse('database-url-user');
    if (db.port !== '' && db.port !== '5432') return refuse('database-url-port');
    dbRef = directHost[1];
  } else {
    const poolerUser = DB_USER_POOLER.exec(dbUser);
    if (!poolerUser) return refuse('database-url-user');
    if (db.port !== '' && db.port !== '5432' && db.port !== '6543') {
      return refuse('database-url-port');
    }
    dbRef = poolerUser[1];
  }

  // ---- الإنتاج والتطابق ----
  if (apiRef === productionRef || dbRef === productionRef) return refuse('production-ref');
  if (dbRef !== apiRef) return refuse('project-mismatch');

  return { ok: true, ref: apiRef };
}

async function main() {
  const result = evaluateTargets({
    apiUrl: process.env.PROOF_SUPABASE_URL ?? '',
    dbUrl: process.env.PROOF_DATABASE_URL ?? '',
    productionRef: process.env.PROOF_PRODUCTION_REF || DEFAULT_PRODUCTION_REF,
  });

  if (!result.ok) {
    // رمز السبب فقط: لا عناوين ولا مستخدمين ولا كلمات مرور.
    console.error(`refused: ${result.reason}`);
    process.exitCode = 1;
    return;
  }

  console.log('target project: verified — isolated, database and API agree, not production');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
