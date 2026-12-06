/**
 * بناء ملف استيراد SQL قابل للمراجعة من نتيجة المطابقة.
 *
 * الملف يكتب عمود `boundary` وحده في iq_governorates و iq_districts:
 * لا إدخال صفوف، ولا حذف، ولا تعديل أسماء أو معرفات أو علاقات، ولا مساس
 * بأي جدول آخر. كل تحديث مقيّد بالمعرّف والاسم (وللقضاء بمحافظته الأم)،
 * وفشل أي قيد يوقف المعاملة كلها بدل استيراد جزئي صامت.
 */

import { multiPolygonGeoJSON } from './geometry.mjs';

const TAG = '$aani_geo$';

function quote(value) {
  return String(value).replace(/'/g, "''");
}

function sorted(entries) {
  return [...entries].sort((left, right) => {
    const a = left.row?.id ?? '';
    const b = right.row?.id ?? '';
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function geometryText(feature, level, index) {
  const coordinates = feature?.geometry?.coordinates;
  if (!coordinates) {
    throw new Error(`لا هندسة للمعلم ${level} رقم ${index}`);
  }
  const text = multiPolygonGeoJSON(coordinates);
  if (text.includes(TAG)) {
    throw new Error(`نص الهندسة يحتوي على علامة الاقتباس ${TAG}`);
  }
  return text;
}

/** يبني نص ملف الاستيراد. يعيد {sql, counts}. */
export function buildImportSql({ result, governorateFeatures, districtFeatures }) {
  const governorates = sorted(result.governorates.matched);
  const districts = sorted(result.districts.matched);
  const governorateIds = governorates.map((entry) => entry.row.id);
  const districtIds = districts.map((entry) => entry.row.id);

  const lines = [];
  lines.push('-- =====================================================================');
  lines.push('-- استيراد حدود OCHA/HDX (ADM1 + ADM2) إلى آني — محدَّد آلياً للمراجعة');
  lines.push('-- =====================================================================');
  lines.push('-- هذا الملف يكتب عمود boundary وحده، ولا يُطبق تلقائياً من أي مكان.');
  lines.push('-- المصدر: irq_admin_boundaries.geojson (ADM1 + ADM2؛ ADM3 غير مستورد).');
  lines.push('-- الشرط المسبق: تطبيق 20280106000000 (أعمدة boundary) وتثبيت PostGIS.');
  lines.push(`-- المحافظات المحدَّثة: ${governorates.length}، والأقضية المحدَّثة: ${districts.length}.`);
  lines.push('-- حلبجة مستثناة: لا صف لحلبجة في هذا الملف إطلاقاً.');
  lines.push('-- آمن لإعادة التطبيق: القيمة نفسها تُكتب، والفحص الختامي لا يتطلب تغييراً.');
  lines.push('-- =====================================================================');
  lines.push('');
  lines.push('begin;');
  lines.push('');

  lines.push('-- 0) الشرط المسبق: العمودان موجودان (وإلا فلا استيراد).');
  lines.push('do $$');
  lines.push('begin');
  lines.push("  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'iq_governorates' and column_name = 'boundary')");
  lines.push("     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'iq_districts' and column_name = 'boundary') then");
  lines.push("    raise exception 'prerequisite: apply 20280106000000 (boundary columns) and install PostGIS before the boundary import';");
  lines.push('  end if;');
  lines.push('end');
  lines.push('$$;');
  lines.push('');

  lines.push('-- 1) التحديثات: كل صف مرة واحدة بالضبط، وإلا تُلغى المعاملة كلها.');
  lines.push('--    أي شرط WHERE لا يطابق صفاً (تغيّر اسم أو معرّف أو محافظة أم بعد');
  lines.push('--    اللقطة) يُرفض فوراً بـGET DIAGNOSTICS، فلا يبقى استيراد جزئي،');
  lines.push('--    ولا ينجح الفحص الختامي بسبب boundary قديم صالح.');
  lines.push('do $$');
  lines.push('declare');
  lines.push('  v_rows integer;');
  lines.push('begin');

  if (governorates.length > 0) {
    lines.push('');
    lines.push(`  -- المحافظات (${governorates.length}) — MultiPolygon SRID 4326 من ADM1.`);
    for (const entry of governorates) {
      const feature = governorateFeatures[entry.featureIndex];
      lines.push('  update public.iq_governorates');
      lines.push(`     set boundary = st_setsrid(st_multi(st_geomfromgeojson(${TAG}${geometryText(feature, 'governorate', entry.featureIndex)}${TAG})), 4326)`);
      lines.push(`   where id = '${entry.row.id}'::uuid`);
      lines.push(`     and name_ar = '${quote(entry.row.name_ar)}';`);
      lines.push('  get diagnostics v_rows = row_count;');
      lines.push('  if v_rows <> 1 then');
      lines.push(`    raise exception 'boundary import: governorate % affected % rows, expected exactly 1 — the snapshot no longer matches the database', '${quote(entry.row.name_ar)}', v_rows;`);
      lines.push('  end if;');
      lines.push('');
    }
  }

  if (districts.length > 0) {
    lines.push(`  -- الأقضية (${districts.length}) — MultiPolygon SRID 4326 من ADM2.`);
    lines.push('  -- كل تحديث مقيّد بمعرّف القضاء واسمه ومحافظته الأم المطابقة.');
    for (const entry of districts) {
      const feature = districtFeatures[entry.featureIndex];
      lines.push('  update public.iq_districts');
      lines.push(`     set boundary = st_setsrid(st_multi(st_geomfromgeojson(${TAG}${geometryText(feature, 'district', entry.featureIndex)}${TAG})), 4326)`);
      lines.push(`   where id = '${entry.row.id}'::uuid`);
      lines.push(`     and name_ar = '${quote(entry.row.name_ar)}'`);
      lines.push(`     and governorate_id = '${entry.row.governorate_id}'::uuid;`);
      lines.push('  get diagnostics v_rows = row_count;');
      lines.push('  if v_rows <> 1 then');
      lines.push(`    raise exception 'boundary import: district % affected % rows, expected exactly 1 — the snapshot no longer matches the database', '${quote(entry.row.name_ar)}', v_rows;`);
      lines.push('  end if;');
      lines.push('');
    }
  }

  lines.push('end');
  lines.push('$$;');
  lines.push('');
  lines.push('-- 2) فحص ختامي: كل صف مستهدف أخذ حدوداً صالحة، وإلا تُلغى المعاملة.');
  lines.push('do $$');
  lines.push('declare');
  lines.push('  v_gov_bad integer;');
  lines.push('  v_dist_bad integer;');
  lines.push('begin');
  if (governorateIds.length > 0) {
    lines.push(`  select count(*) into v_gov_bad from public.iq_governorates`);
    lines.push(`   where id = any (array[${governorateIds.map((id) => `'${id}'::uuid`).join(', ')}])`);
    lines.push("     and (boundary is null or st_srid(boundary) <> 4326 or geometrytype(boundary) <> 'MULTIPOLYGON' or not st_isvalid(boundary));");
    lines.push('  if v_gov_bad <> 0 then');
    lines.push(`    raise exception 'boundary import: % governorate rows are not a valid MultiPolygon 4326', v_gov_bad;`);
    lines.push('  end if;');
  }
  if (districtIds.length > 0) {
    lines.push('');
    lines.push(`  select count(*) into v_dist_bad from public.iq_districts`);
    lines.push(`   where id = any (array[${districtIds.map((id) => `'${id}'::uuid`).join(', ')}])`);
    lines.push("     and (boundary is null or st_srid(boundary) <> 4326 or geometrytype(boundary) <> 'MULTIPOLYGON' or not st_isvalid(boundary));");
    lines.push('  if v_dist_bad <> 0 then');
    lines.push(`    raise exception 'boundary import: % district rows are not a valid MultiPolygon 4326', v_dist_bad;`);
    lines.push('  end if;');
  }
  lines.push('end');
  lines.push('$$;');
  lines.push('');
  lines.push('commit;');
  lines.push('');

  const sql = lines.join('\n');
  if (/\b(insert into|delete from|truncate|drop table|alter table)\b/i.test(sql)) {
    throw new Error('ملف الاستيراد يجب ألا يُدخل أو يحذف أو يعدّل بنية الجداول');
  }
  return {
    sql,
    counts: { governorates: governorates.length, districts: districts.length },
  };
}
