import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as sharedSupabase } from '@/lib/supabase';
import { getAdminPanelSupabaseClient, setAdminPanelSupabaseClient } from '../services/client';

const SRC_DIR = path.resolve(process.cwd(), 'src');

function listSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listSourceFiles(full));
      continue;
    }
    if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) files.push(full);
  }
  return files;
}

function readSource(relativePath: string): string {
  return readFileSync(path.join(SRC_DIR, relativePath), 'utf8');
}

test('العميل المشترك من @/lib/supabase هو البديل عند غياب عميل مخصص', () => {
  setAdminPanelSupabaseClient(null);
  assert.equal(getAdminPanelSupabaseClient(), sharedSupabase);
});

test('العميل المخصص له الأولوية على العميل المشترك', () => {
  const custom = {} as SupabaseClient;
  setAdminPanelSupabaseClient(custom);
  assert.equal(getAdminPanelSupabaseClient(), custom);
  setAdminPanelSupabaseClient(null);
});

test('إعادة الضبط (null) تُعيد العميل المشترك', () => {
  const custom = {} as SupabaseClient;
  setAdminPanelSupabaseClient(custom);
  setAdminPanelSupabaseClient(null);
  assert.equal(getAdminPanelSupabaseClient(), sharedSupabase);
});

test('عميل اللوحة يُحمَّل باستيراد ESM ثابت لا بتحميل ديناميكي', () => {
  const source = readSource('features/admin-panel/services/client.ts');
  assert.match(source, /import\s*\{\s*supabase\s+as\s+sharedSupabase\s*\}\s*from\s*'@\/lib\/supabase'/);
});

test('عميل الحسابات الأساسية يُحمَّل باستيراد ESM ثابت لا بتحميل ديناميكي', () => {
  const source = readSource('features/core-accounts/services/supabase.ts');
  assert.match(source, /import\s*\{\s*supabase\s+as\s+sharedSupabase\s*\}\s*from\s*'@\/lib\/supabase'/);
});

test('لا تحميل ديناميكي لعميل Supabase في أي مسار واجهة متصفح', () => {
  // التحميل الديناميكي غير متاح في حزمة ESM للمتصفح، وكان يعود null فيُعرض
  // «تهيئة العميل غير متاحة» لكل مستخدم مصادق رغم وجود العميل المشترك.
  const dynamicSupabaseLoad = /require\s*\(\s*['"`][^'"`]*supabase/i;
  const offenders = listSourceFiles(SRC_DIR)
    .filter((file) => dynamicSupabaseLoad.test(readFileSync(file, 'utf8')))
    .map((file) => path.relative(SRC_DIR, file));
  assert.deepEqual(offenders, []);
});

test('لا دورة استيراد: العميل المشترك لا يستورد أي وحدة من features/', () => {
  const source = readSource('lib/supabase.ts');
  assert.ok(
    !/from\s+['"][^'"]*features\//.test(source),
    'lib/supabase must not import features/ (the dependency goes one way)',
  );
});
