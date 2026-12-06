import assert from 'node:assert/strict';
import test from 'node:test';

import { buildImportSql } from '../buildSql.mjs';
import { matchBoundaries } from '../match.mjs';
import { ADM1_PATH, ADM2_PATH, readFeatures, snapshot } from './support.mjs';

const governorateFeatures = readFeatures(ADM1_PATH, 'governorate');
const districtFeatures = readFeatures(ADM2_PATH, 'district');
const database = snapshot();
const result = matchBoundaries({
  governorateFeatures,
  districtFeatures,
  governorates: database.governorates,
  districts: database.districts,
  subDistricts: database.subDistricts,
});

const built = buildImportSql({ result, governorateFeatures, districtFeatures });

test('الاستيراد: 18 تحديث محافظة و6 تحديث قضاء، والمعاملة واحدة', () => {
  assert.equal(built.counts.governorates, 18);
  assert.equal(built.counts.districts, 6);
  assert.equal((built.sql.match(/^ {2}update public\.iq_governorates$/gm) ?? []).length, 18);
  assert.equal((built.sql.match(/^ {2}update public\.iq_districts$/gm) ?? []).length, 6);
  assert.ok(built.sql.startsWith('-- '));
  assert.ok(built.sql.includes('\nbegin;'));
  assert.ok(built.sql.includes('\ncommit;'));
});

test('الاستيراد يكتب boundary فقط: لا إدخال ولا حذف ولا تعديل بنية', () => {
  const forbidden = [
    /insert\s+into/i,
    /delete\s+from/i,
    /truncate/i,
    /drop\s+table/i,
    /alter\s+table/i,
    /set\s+name_/i,
    /set\s+governorate_id/i,
    /update public\.iq_sub_districts/i,
  ];
  for (const pattern of forbidden) {
    assert.equal(pattern.test(built.sql), false, `ممنوع في الاستيراد: ${pattern}`);
  }
  // كل تحديث يكتب العمود boundary وحده في SET.
  const sets = [...built.sql.matchAll(/\n\s+set ([^\n]+)/g)].map((match) => match[1].trim());
  assert.equal(sets.length, 24);
  for (const clause of sets) {
    assert.match(clause, /^boundary = st_setsrid\(st_multi\(st_geomfromgeojson\(\$aani_geo\$/);
  }
});

test('الاستيراد مقيّد بالمعرّف والاسم، والقضاء بمحافظته الأم', () => {
  for (const entry of result.governorates.matched) {
    assert.ok(built.sql.includes(`where id = '${entry.row.id}'::uuid`), entry.row.id);
    assert.ok(built.sql.includes(`and name_ar = '${entry.row.name_ar}'`), entry.row.name_ar);
  }
  for (const entry of result.districts.matched) {
    assert.ok(
      built.sql.includes(`and governorate_id = '${entry.row.governorate_id}'::uuid`),
      entry.row.governorate_id,
    );
  }
  assert.ok(built.sql.includes('st_srid(boundary) <> 4326'));
  assert.ok(built.sql.includes("geometrytype(boundary) <> 'MULTIPOLYGON'"));
  assert.ok(built.sql.includes('not st_isvalid(boundary)'));
});

test('كل تحديث يتطلب صفاً واحداً بالضبط وإلا تُلغى المعاملة', () => {
  // 18 محافظة + 6 أقضية: بعد كل update قراءة عدد الصفوف المتأثرة.
  assert.equal((built.sql.match(/get diagnostics v_rows = row_count;/g) ?? []).length, 24);
  assert.equal((built.sql.match(/if v_rows <> 1 then/g) ?? []).length, 24);
  assert.equal((built.sql.match(/raise exception 'boundary import: governorate /g) ?? []).length, 18);
  assert.equal((built.sql.match(/raise exception 'boundary import: district /g) ?? []).length, 6);
  // كل تحديث يتبعه الفحص مباشرة: صفر صفوف لا يمرّ أبداً.
  const guarded = built.sql.match(
    /\n {2}update public\.(?:iq_governorates|iq_districts)\n[\s\S]*?;\n {2}get diagnostics v_rows = row_count;\n {2}if v_rows <> 1 then\n {4}raise exception 'boundary import: (?:governorate|district) [^']*', '[^']*', v_rows;\n {2}end if;/g,
  );
  assert.equal((guarded ?? []).length, 24, 'كل تحديث يتبعه الفحص مباشرة');
  // الفحص يرفض أي عدد غير 1، لا صفراً ولا أكثر من واحد.
  assert.equal(built.sql.includes('v_rows < 1'), false);
  assert.equal(built.sql.includes('v_rows > 1'), false);
  // كل التحديثات والفحوص والمعاملة الواحدة في كتلة do واحدة قبل commit.
  assert.equal((built.sql.match(/^begin;$/gm) ?? []).length, 1);
  assert.equal((built.sql.match(/^commit;$/gm) ?? []).length, 1);
  assert.ok(built.sql.indexOf('if v_rows <> 1 then') < built.sql.indexOf('\ncommit;'));
});

test('الاستيراد لا يمسّ حلبجة ولا السجلات الملتبسة', () => {
  const halabjaIds = [
    '10000000-0000-4000-8000-000000000007',
    '20000000-0000-4000-8000-000000000005',
  ];
  for (const id of halabjaIds) {
    assert.equal(built.sql.includes(id), false, `حلبجة يجب ألا تُذكر: ${id}`);
  }
  for (const entry of result.districts.ambiguous) {
    for (const row of entry.candidates) {
      assert.equal(built.sql.includes(row.id), false, `الملتبس يجب ألا يُستورد: ${row.id}`);
    }
  }
  for (const entry of result.districts.unmatched) {
    assert.equal(built.sql.includes(`and name_ar = '${entry.nameAr}'`), false, entry.nameAr);
  }
});

test('الاستيراد حتمي: التوليد مرتين يعطي النص نفسه', () => {
  const again = buildImportSql({ result, governorateFeatures, districtFeatures });
  assert.equal(again.sql, built.sql);
});
