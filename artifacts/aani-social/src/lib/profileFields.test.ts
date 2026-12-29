import assert from 'node:assert/strict';
import test from 'node:test';

import { supabase as sharedSupabase } from '@/lib/supabase';
import { fetchConditionalProfileFields, type ConditionalProfileFieldsResult } from './profileFields';
import { mergeLoadedProfile } from './profileLoad';

type RpcReply = { data: unknown; error: unknown | null };
type RpcImpl = (name: string, params: unknown) => Promise<RpcReply>;

async function fetchWithRpc(impl: RpcImpl): Promise<ConditionalProfileFieldsResult> {
  const target = sharedSupabase as unknown as { rpc: unknown };
  const original = target.rpc;
  target.rpc = async (name: string, params: unknown) => {
    assert.equal(name, 'aani_public_profile');
    return impl(name, params);
  };
  try {
    return await fetchConditionalProfileFields('u1');
  } finally {
    target.rpc = original;
  }
}

const USER_ID = 'u1';

function fullRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    city: 'Baghdad',
    location: 'Baghdad',
    birth_date: '1990-01-01',
    job: 'Engineer',
    website: 'https://a.example',
    phone_number: '07701234567',
    founder_number: 5,
    ...overrides,
  };
}

test('استجابة كاملة بقيم فعلية تُقبل', async () => {
  const result = await fetchWithRpc(async () => ({ data: [fullRow()], error: null }));
  assert.deepEqual(result, {
    ok: true,
    fields: {
      city: 'Baghdad',
      location: 'Baghdad',
      birth_date: '1990-01-01',
      job: 'Engineer',
      website: 'https://a.example',
      phone_number: '07701234567',
      founder_number: 5,
    },
  });
});

test('استجابة كاملة بقيم null مشروعة تُقبل', async () => {
  const result = await fetchWithRpc(async () => ({
    data: [{
      city: null,
      location: null,
      birth_date: null,
      job: null,
      website: null,
      phone_number: null,
      founder_number: null,
    }],
    error: null,
  }));
  assert.ok(result.ok, 'القيم الفارغة الصريحة قراءة ناجحة');
  if (result.ok) {
    assert.equal(result.fields.website, null);
    assert.equal(result.fields.phone_number, null);
    assert.equal(result.fields.founder_number, null);
  }
});

for (const missingKey of ['city', 'location', 'birth_date', 'job', 'website', 'phone_number', 'founder_number']) {
  test(`غياب الحقل ${missingKey} يُرفض كفشل قراءة`, async () => {
    const row = fullRow();
    delete row[missingKey];
    const result = await fetchWithRpc(async () => ({ data: [row], error: null }));
    assert.equal(result.ok, false);
  });
}

test('استجابة قديمة لا تحتوي الحقول الجديدة تُرفض ولا تصبح حقولاً فارغة', async () => {
  const result = await fetchWithRpc(async () => ({
    data: [{ city: 'Baghdad', location: 'Baghdad', birth_date: null, job: null }],
    error: null,
  }));
  assert.equal(result.ok, false);
});

for (const [key, value] of [
  ['city', 123],
  ['location', true],
  ['birth_date', 19900101],
  ['job', {}],
  ['website', ['https://a.example']],
  ['phone_number', 7701234567],
  ['founder_number', '5'],
  ['founder_number', 1.5],
  ['founder_number', -1],
  ['founder_number', Number.MAX_SAFE_INTEGER + 1],
] as Array<[string, unknown]>) {
  test(`نوع غير صحيح في ${key} = ${JSON.stringify(value)} يُرفض`, async () => {
    const result = await fetchWithRpc(async () => ({
      data: [fullRow({ [key]: value })],
      error: null,
    }));
    assert.equal(result.ok, false);
  });
}

test('استجابة فارغة أو أكثر من صف أو نوع صف خاطئ تُرفض', async () => {
  assert.equal((await fetchWithRpc(async () => ({ data: [], error: null }))).ok, false);
  assert.equal((await fetchWithRpc(async () => ({ data: null, error: null }))).ok, false);
  assert.equal((await fetchWithRpc(async () => ({ data: [fullRow(), fullRow()], error: null }))).ok, false);
  assert.equal((await fetchWithRpc(async () => ({ data: 'row', error: null }))).ok, false);
});

test('فشل القراءة لا يكتب null فوق القيم السابقة عند حفظ حقل آخر', async () => {
  const failed = await fetchWithRpc(async () => ({
    data: null,
    error: { message: 'rpc failed', code: 'PGRST301' },
  }));
  assert.equal(failed.ok, false);

  // الدمج بالفشل لا يمس القيم المعروفة (الحفظ الفعلي مغطى باختبار المتصفح).
  const merged = mergeLoadedProfile(
    { id: USER_ID, username: 'u1', website: 'https://old.example', phone_number: '07700000000' },
    failed,
    null,
  );
  assert.ok(merged);
  assert.equal(merged.website, 'https://old.example');
  assert.equal(merged.phone_number, '07700000000');

  // فشل بسبب حقل ناقص لا يمرر website/phone_number فارغين.
  const row = fullRow();
  delete row.website;
  const incomplete = await fetchWithRpc(async () => ({ data: [row], error: null }));
  assert.equal(incomplete.ok, false);
  const kept = mergeLoadedProfile(
    { id: USER_ID, username: 'u1', website: 'https://old.example', phone_number: '07700000000' },
    incomplete,
    null,
  );
  assert.ok(kept);
  assert.equal(kept.website, 'https://old.example');
  assert.equal(kept.phone_number, '07700000000');
});
