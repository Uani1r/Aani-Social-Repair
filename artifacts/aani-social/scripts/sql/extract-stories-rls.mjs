// Extracts the actual latest story visibility functions and active policies
// for public.stories from supabase/migrations and prints them as executable SQL.
//
// Tests run this output instead of maintaining hand-written copies in a harness,
// so a migration change that touches RLS/visibility is exercised immediately.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(scriptDir, '..', '..');
const migrationsDir = join(appRoot, 'supabase', 'migrations');

const FUNCTION_NAMES = [
  'aani_is_mutual_follow',
  'aani_can_view_story',
  'aani_can_reshare_story',
  'aani_story_exists',
  'aani_story_chain_hidden_from_user',
  'aani_account_is_hidden',
  'aani_account_content_hidden',
];

const REQUIRED_FUNCTIONS = [
  'aani_can_view_story',
  'aani_can_reshare_story',
  'aani_story_chain_hidden_from_user',
  'aani_account_is_hidden',
  'aani_account_content_hidden',
];

const REQUIRED_POLICIES = [
  'aani_stories_select_visible',
  'aani_stories_followers_guard',
  'aani_stories_insert_own',
  'aani_stories_story_hides_guard',
  'aani_suspended_author_read_guard',
];

const FUNCTION_PRIVILEGES = new Map([
  ['aani_is_mutual_follow', { signature: 'public.aani_is_mutual_follow(uuid, uuid)', grantees: 'authenticated, service_role' }],
  ['aani_can_view_story', { signature: 'public.aani_can_view_story(uuid, uuid)', grantees: 'authenticated, service_role' }],
  ['aani_can_reshare_story', { signature: 'public.aani_can_reshare_story(uuid, uuid, text, text)', grantees: 'authenticated, service_role' }],
  ['aani_story_exists', { signature: 'public.aani_story_exists(uuid)', grantees: 'authenticated, service_role' }],
  ['aani_story_chain_hidden_from_user', { signature: 'public.aani_story_chain_hidden_from_user(uuid, uuid)', grantees: 'authenticated, service_role' }],
  ['aani_account_content_hidden', { signature: 'public.aani_account_content_hidden(uuid)', grantees: 'authenticated' }],
]);

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizePolicyName(name) {
  return name.replace(/^"|"$/g, '').toLowerCase();
}

const migrationFiles = readdirSync(migrationsDir)
  .filter((file) => /^\d{14}_.*\.sql$/.test(file))
  .sort();

if (migrationFiles.length === 0) {
  throw new Error(`No migrations found in ${migrationsDir}`);
}

/** @type {Map<string, { sql: string; file: string }>} */
const latestFunctions = new Map();
/** @type {Map<string, { name: string; sql: string; file: string }>} */
const activePolicies = new Map();
/**
 * مساعد داخلي غير مكشوف (aani_internal) تستدعيه سياسة قصة، وجدول سجله الصغير:
 * يُستخرجان من الترحيل نفسه كما يُستخرج أي تعريف آخر، فلا تبقى نسخة يدوية في
 * الـharness. يُطبَّقان قبل السياسات.
 *
 * قد يعرّف المشروع أكثر من دالة في aani_internal (مثل مساعد قراءة جلسة المكالمة)،
 * فلا يُطبَّق في الـharness إلا ما تستدعيه سياسة قصة فعلية من السياسات المستخرجة.
 */
const hiddenHelperFunctions = new Map();
let hiddenHelperFunction = null;
let hiddenHelperTable = null;

for (const file of migrationFiles) {
  const sqlText = readFileSync(join(migrationsDir, file), 'utf8');

  const functionHeader = /^[ \t]*create\s+or\s+replace\s+function\s+public\.([a-z0-9_]+)\s*\(/gim;
  let headerMatch;
  while ((headerMatch = functionHeader.exec(sqlText)) !== null) {
    const name = headerMatch[1];
    if (!FUNCTION_NAMES.includes(name)) continue;
    const start = headerMatch.index;
    const afterHeader = sqlText.slice(start + headerMatch[0].length);
    const tagMatch = /\bas\s+(\$[A-Za-z0-9_]*\$)/i.exec(afterHeader);
    if (!tagMatch) {
      throw new Error(`Function ${name} in ${file} has no dollar-quoted body`);
    }
    const tag = tagMatch[1];
    const bodyStart = start + headerMatch[0].length + tagMatch.index + tagMatch[0].length;
    const closeMatch = new RegExp(`${escapeRegExp(tag)}\\s*;`).exec(sqlText.slice(bodyStart));
    if (!closeMatch) {
      throw new Error(`Function ${name} in ${file} has an unterminated body`);
    }
    const end = bodyStart + closeMatch.index + closeMatch[0].length;
    latestFunctions.set(name, { sql: sqlText.slice(start, end).trim(), file });
  }

  /** @type {Array<{ index: number; kind: 'drop' | 'create'; name: string; sql?: string }>} */
  const policyEvents = [];
  // المساعد الداخلي (aani_internal) الذي تستدعيه سياسة قصة، وجدول سجله.
  const hiddenFunctionHeader = /^[ \t]*create\s+or\s+replace\s+function\s+aani_internal\.([a-z0-9_]+)\s*\(/gim;
  let hiddenHeaderMatch;
  while ((hiddenHeaderMatch = hiddenFunctionHeader.exec(sqlText)) !== null) {
    const name = hiddenHeaderMatch[1];
    const start = hiddenHeaderMatch.index;
    const afterHeader = sqlText.slice(start + hiddenHeaderMatch[0].length);
    const tagMatch = /\bas\s+(\$[A-Za-z0-9_]*\$)/i.exec(afterHeader);
    if (!tagMatch) {
      throw new Error(`Function aani_internal.${name} in ${file} has no dollar-quoted body`);
    }
    const tag = tagMatch[1];
    const bodyStart = start + hiddenHeaderMatch[0].length + tagMatch.index + tagMatch[0].length;
    const closeMatch = new RegExp(`${escapeRegExp(tag)}\\s*;`).exec(sqlText.slice(bodyStart));
    if (!closeMatch) {
      throw new Error(`Function aani_internal.${name} in ${file} has an unterminated body`);
    }
    const end = bodyStart + closeMatch.index + closeMatch[0].length;
    hiddenHelperFunctions.set(name, {
      name: `aani_internal.${name}`,
      sql: sqlText.slice(start, end).trim(),
      file,
    });
  }

  const hiddenTableHeader = /^[ \t]*create\s+table\s+if\s+not\s+exists\s+public\.aani_hidden_accounts\s*\(/im;
  const hiddenTableMatch = hiddenTableHeader.exec(sqlText);
  if (hiddenTableMatch) {
    const tableEnd = sqlText.indexOf('\n);', hiddenTableMatch.index);
    if (tableEnd < 0) {
      throw new Error(`Table public.aani_hidden_accounts in ${file} has no terminating );`);
    }
    hiddenHelperTable = {
      name: 'public.aani_hidden_accounts',
      sql: sqlText.slice(hiddenTableMatch.index, tableEnd + 3).trim(),
      file,
    };
  }

  const dropPolicy = /^[ \t]*drop\s+policy\s+(?:if\s+exists\s+)?("[^"]+"|[a-zA-Z_][a-zA-Z0-9_]*)\s+on\s+public\.stories\s*;/gim;
  let dropMatch;
  while ((dropMatch = dropPolicy.exec(sqlText)) !== null) {
    policyEvents.push({
      index: dropMatch.index,
      kind: 'drop',
      name: dropMatch[1],
    });
  }
  const createPolicy = /^[ \t]*create\s+policy\s+("[^"]+"|[a-zA-Z_][a-zA-Z0-9_]*)\s+on\s+public\.stories\b/gim;
  let createMatch;
  while ((createMatch = createPolicy.exec(sqlText)) !== null) {
    const statementStart = createMatch.index;
    const semicolon = sqlText.indexOf(';', statementStart + createMatch[0].length);
    if (semicolon < 0) {
      throw new Error(`Policy ${createMatch[1]} in ${file} has no terminating semicolon`);
    }
    policyEvents.push({
      index: statementStart,
      kind: 'create',
      name: createMatch[1],
      sql: sqlText.slice(statementStart, semicolon + 1).trim(),
    });
  }
  policyEvents.sort((left, right) => left.index - right.index);
  for (const event of policyEvents) {
    const key = normalizePolicyName(event.name);
    if (event.kind === 'drop') {
      activePolicies.delete(key);
    } else {
      activePolicies.set(key, { name: event.name, sql: event.sql, file });
    }
  }
}

for (const name of REQUIRED_FUNCTIONS) {
  if (!latestFunctions.has(name)) {
    throw new Error(`Required function public.${name} was not found in migrations`);
  }
}
for (const name of REQUIRED_POLICIES) {
  if (!activePolicies.has(name)) {
    throw new Error(`Required active policy ${name} on public.stories was not found in migrations`);
  }
}

const lines = [
  '-- GENERATED FILE — do not edit by hand.',
  '-- Extracted from supabase/migrations by scripts/sql/extract-stories-rls.mjs',
  '-- Every function/policy below is the latest active definition in the project migrations.',
  'begin;',
  '',
];

for (const name of FUNCTION_NAMES) {
  const definition = latestFunctions.get(name);
  if (!definition) continue;
  lines.push(`-- Function public.${name} — from ${definition.file}`);
  lines.push(definition.sql);
  lines.push('');
  if (name === 'aani_account_is_hidden') {
    lines.push('revoke all on function public.aani_account_is_hidden(uuid) from public, anon, authenticated;');
  } else if (FUNCTION_PRIVILEGES.has(name)) {
    const { signature, grantees } = FUNCTION_PRIVILEGES.get(name);
    lines.push(`revoke all on function ${signature} from public, anon;`);
    lines.push(`grant execute on function ${signature} to ${grantees};`);
  }
  lines.push('');
}

const sortedPolicies = [...activePolicies.values()].sort((left, right) => left.name.localeCompare(right.name));

// سياسة قصة تستدعي المساعد الداخلي غير المكشوف (aani_internal) ⇒ يُطبَّق المخطط
// والمساعد وجدول سجله الصغير في الـharness قبل السياسات، من الترحيل نفسه.
const usesHiddenHelper = sortedPolicies.some((policy) => policy.sql.includes('aani_internal.'));
if (usesHiddenHelper) {
  const referencedHelpers = [...hiddenHelperFunctions.values()].filter((helper) =>
    sortedPolicies.some((policy) => policy.sql.includes(`${helper.name}(`)),
  );
  if (referencedHelpers.length === 1) {
    [hiddenHelperFunction] = referencedHelpers;
  }
  if (!hiddenHelperFunction || !hiddenHelperTable) {
    throw new Error(
      'a story policy calls aani_internal but its helper function or registry table was not found in migrations',
    );
  }
  lines.push('-- Hidden-account helper schema, function and registry (used by a story policy)');
  lines.push('create schema if not exists aani_internal;');
  lines.push('revoke all on schema aani_internal from public;');
  lines.push('grant usage on schema aani_internal to authenticated;');
  lines.push('grant usage on schema aani_internal to anon;');
  lines.push(`-- Table ${hiddenHelperTable.name} — from ${hiddenHelperTable.file}`);
  lines.push(hiddenHelperTable.sql);
  lines.push('alter table public.aani_hidden_accounts enable row level security;');
  lines.push(`-- Function ${hiddenHelperFunction.name} — from ${hiddenHelperFunction.file}`);
  lines.push(hiddenHelperFunction.sql);
  lines.push(
    `revoke all on function ${hiddenHelperFunction.name}(uuid) from public, anon, authenticated;`,
  );
  lines.push(`grant execute on function ${hiddenHelperFunction.name}(uuid) to authenticated, anon;`);
  lines.push('');
}

for (const policy of sortedPolicies) {
  lines.push(`-- Policy ${policy.name} on public.stories — from ${policy.file}`);
  lines.push(`drop policy if exists ${policy.name} on public.stories;`);
  lines.push(policy.sql);
  lines.push('');
}

lines.push("notify pgrst, 'reload schema';");
lines.push('commit;');
lines.push('');

process.stdout.write(`${lines.join('\n')}\n`);

process.stderr.write(
  `Extracted ${latestFunctions.size} functions and ${sortedPolicies.length} active policies from ${migrationFiles.length} migrations\n`,
);
for (const [name, definition] of latestFunctions) {
  process.stderr.write(`  function public.${name} <- ${definition.file}\n`);
}
for (const policy of sortedPolicies) {
  process.stderr.write(`  policy ${policy.name} <- ${policy.file}\n`);
}
