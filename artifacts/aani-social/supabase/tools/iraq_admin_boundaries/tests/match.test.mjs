import assert from 'node:assert/strict';
import test from 'node:test';

import { collectHalabja, matchBoundaries } from '../match.mjs';
import { ADM1_PATH, ADM2_PATH, readFeatures, snapshot } from './support.mjs';

const governorateFeatures = readFeatures(ADM1_PATH, 'governorate');
const districtFeatures = readFeatures(ADM2_PATH, 'district');
const database = snapshot();

function match(overrides = {}) {
  return matchBoundaries({
    governorateFeatures,
    districtFeatures,
    governorates: database.governorates,
    districts: database.districts,
    subDistricts: database.subDistricts,
    ...overrides,
  });
}

test('المطابقة: 18 محافظة و6 أقضية، مع التباس واحد ونقص واحد واستثناء واحد', () => {
  const result = match();
  assert.equal(result.updates.governorates, 18);
  assert.equal(result.updates.districts, 6);

  assert.equal(result.governorates.unmatched.length, 0);
  assert.equal(result.governorates.ambiguous.length, 0);
  assert.equal(result.governorates.excluded.length, 0);

  assert.equal(result.districts.ambiguous.length, 1);
  assert.equal(result.districts.ambiguous[0].nameAr, 'الرمادي');
  assert.equal(result.districts.ambiguous[0].reason, 'name-ambiguous');
  assert.equal(result.districts.ambiguous[0].candidates.length, 2);

  assert.equal(result.districts.excluded.length, 1);
  assert.equal(result.districts.excluded[0].nameAr, 'حلبجة');
  assert.equal(result.districts.excluded[0].reason, 'halabja-excluded');

  assert.equal(result.districts.unmatched.length, 1);
  assert.equal(result.districts.unmatched[0].nameAr, 'قضاء لا يوجد');
  assert.equal(result.districts.unmatched[0].reason, 'no-name-match');
  assert.equal(result.districts.unmatched[0].parent.nameAr, 'كربلاء');
});

test('المطابقة: كل قضاء مطابق يخص محافظته الأم، والمحافظات الـ18 كلها', () => {
  const result = match();
  const governorateIds = new Set(result.governorates.matched.map((entry) => entry.row.id));
  for (const entry of result.districts.matched) {
    assert.equal(governorateIds.has(entry.row.governorate_id), true, entry.nameAr);
  }
  const expected = new Set(database.governorates.map((row) => row.id));
  expected.delete('10000000-0000-4000-8000-000000000007');
  assert.deepEqual(governorateIds, expected);
});

test('حلبجة: تُجمع للاستثناء ولا تُطابق أبداً', () => {
  const halabja = collectHalabja(database);
  assert.deepEqual(halabja.governorateIds, ['10000000-0000-4000-8000-000000000007']);
  assert.deepEqual(halabja.districtIds, ['20000000-0000-4000-8000-000000000005']);
  assert.deepEqual(halabja.subDistrictIds, ['30000000-0000-4000-8000-000000000002']);

  const result = match();
  const matched = [...result.governorates.matched, ...result.districts.matched].map((entry) => entry.row.id);
  for (const id of [...halabja.governorateIds, ...halabja.districtIds]) {
    assert.equal(matched.includes(id), false, id);
  }
});

test('التكرار مرفوض: معلمان لسجل واحد لا يُنفَّذان', () => {
  const duplicate = { ...governorateFeatures[7] };
  const result = match({ governorateFeatures: [governorateFeatures[7], duplicate], districtFeatures: [] });
  assert.equal(result.updates.governorates, 0);
  assert.equal(result.governorates.ambiguous.length, 2);
  for (const entry of result.governorates.ambiguous) {
    assert.equal(entry.reason, 'row-matched-twice');
  }
  assert.ok(result.blockers.length >= 2);
});

test('التبعية: قضاء بلا محافظة أم مطابقة لا يُطابق', () => {
  const khidhir = districtFeatures.find((feature) => feature.properties.adm2_name1 === 'الخضر');
  const result = match({
    governorateFeatures: governorateFeatures.filter((feature) => feature.properties.adm1_name1 !== 'المثنى'),
    districtFeatures: [khidhir],
  });
  assert.equal(result.updates.districts, 0);
  assert.equal(result.districts.unmatched.length, 1);
  assert.equal(result.districts.unmatched[0].reason, 'parent-unmatched');
});
