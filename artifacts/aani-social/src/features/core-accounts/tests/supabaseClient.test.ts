import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as sharedSupabase } from '@/lib/supabase';
import { getCoreAccountsSupabaseClient, setCoreAccountsSupabaseClient } from '../services/supabase';

const SOURCE_PATH = path.resolve(process.cwd(), 'src/features/core-accounts/services/supabase.ts');

test('العميل المشترك هو البديل عند غياب عميل مخصص', () => {
  setCoreAccountsSupabaseClient(null);
  assert.equal(getCoreAccountsSupabaseClient(), sharedSupabase);
});

test('العميل المخصص له الأولوية على العميل المشترك', () => {
  const custom = {} as SupabaseClient;
  setCoreAccountsSupabaseClient(custom);
  assert.equal(getCoreAccountsSupabaseClient(), custom);
  setCoreAccountsSupabaseClient(null);
});

test('وحدة الحسابات الأساسية تستورد العميل المشترك استيراداً ثابتاً', () => {
  const source = readFileSync(SOURCE_PATH, 'utf8');
  assert.match(source, /import\s*\{\s*supabase\s+as\s+sharedSupabase\s*\}\s*from\s*'@\/lib\/supabase'/);
  assert.ok(
    !/require\s*\(\s*['"`][^'"`]*supabase/.test(source),
    'core-accounts supabase.ts must not load the client dynamically',
  );
});
