#!/usr/bin/env node
/**
 * أداة استيراد حدود OCHA/HDX للعراق (ADM1 + ADM2) — سطر أوامر واحد.
 *
 *   node run.mjs \
 *     --adm1 supabase/data/iraq_admin_boundaries/irq_admin1.geojson \
 *     --adm2 supabase/data/iraq_admin_boundaries/irq_admin2.geojson \
 *     --governorates /tmp/gov.json --districts /tmp/dist.json \
 *     --sub-districts /tmp/sub.json \
 *     --out /tmp/iraq-admin-boundaries
 *
 * المخرجات: report.json و report.md (تقرير ما قبل التنفيذ) و import.sql
 * (ملف الاستيراد القابل للمراجعة). لا يمس أي قاعدة بيانات ولا شبكة: يقرأ
 * ملفات فقط ويكتب المخرجات في --out.
 *
 * `--require-clean` يوقف التنفيذ (exit 1) عند أي التباس أو تكرار، ولا يكتب
 * ملف الاستيراد. وبدونه يُكتب الاستيراد للسجلات المؤكدة وحدها، ويُعلن
 * الالتباس في التقرير ولا يُنفَّذ.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { buildReport, renderMarkdown } from './audit.mjs';
import { buildImportSql } from './buildSql.mjs';
import { GeometryError, assertWgs84, readGeometry } from './geometry.mjs';
import { matchBoundaries } from './match.mjs';

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(2);
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--require-clean') {
      args.requireClean = true;
      continue;
    }
    if (!token.startsWith('--')) fail(`وسيط غير معروف: ${token}`);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) fail(`قيمة مفقودة للوسيط ${token}`);
    args[token.slice(2).replace(/-([a-z])/g, (_, char) => char.toUpperCase())] = value;
    index += 1;
  }
  return args;
}

function readJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`تعذر قراءة ${label} (${path}): ${error.message}`);
    return null;
  }
}

function readFeatures(path, label) {
  const root = readJson(path, label);
  if (root?.type !== 'FeatureCollection' || !Array.isArray(root.features)) {
    fail(`${label}: ليس FeatureCollection`);
  }
  assertWgs84(root, label);
  return root.features;
}

function readRows(path, label) {
  const rows = readJson(path, label);
  if (!Array.isArray(rows)) fail(`${label}: المتوقع مصفوفة صفوف JSON`);
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || typeof row.name_ar !== 'string') {
      fail(`${label}: صف بلا id/name_ar`);
    }
  }
  return rows;
}

/**
 * يفحص هندسة كل معلم ويستبعد غير الصالح (بلا تبسيط ولا استبدال بمركز).
 * يعيد المعالم المقبولة وأسباب الرفض.
 */
function prepareFeatures(features, level) {
  const accepted = [];
  const rejected = [];
  for (const feature of features) {
    const properties = feature?.properties ?? {};
    const name = level === 'governorate' ? properties.adm1_name1 ?? properties.adm1_name : properties.adm2_name1 ?? properties.adm2_name;
    try {
      const geometry = readGeometry(feature, `${level}:${name ?? 'بدون اسم'}`);
      accepted.push({ ...feature, geometry });
    } catch (error) {
      if (!(error instanceof GeometryError)) throw error;
      rejected.push({ level, name: String(name ?? ''), reason: error.message });
    }
  }
  return { accepted, rejected };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  for (const key of ['adm1', 'adm2', 'governorates', 'districts', 'out']) {
    if (!args[key]) fail(`الوسيط --${key} مطلوب`);
  }

  const adm1 = prepareFeatures(readFeatures(args.adm1, 'ADM1'), 'governorate');
  const adm2 = prepareFeatures(readFeatures(args.adm2, 'ADM2'), 'district');
  const governorates = readRows(args.governorates, 'iq_governorates');
  const districts = readRows(args.districts, 'iq_districts');
  const subDistricts = args.subDistricts
    ? readRows(args.subDistricts, 'iq_sub_districts')
    : [];

  const result = matchBoundaries({
    governorateFeatures: adm1.accepted,
    districtFeatures: adm2.accepted,
    governorates,
    districts,
    subDistricts,
  });

  const geometry = {
    checked: adm1.accepted.length + adm2.accepted.length,
    accepted: adm1.accepted.length + adm2.accepted.length,
    rejected: [...adm1.rejected, ...adm2.rejected],
  };
  if (geometry.rejected.length > 0) {
    result.blockers.push(
      ...geometry.rejected.map((entry) => ({ level: entry.level, nameAr: entry.name, reason: entry.reason, rows: [] })),
    );
  }

  const { sql, counts } = buildImportSql({
    result,
    governorateFeatures: adm1.accepted,
    districtFeatures: adm2.accepted,
  });

  const report = buildReport({
    dataset: {
      adm1Features: adm1.accepted.length,
      adm2Features: adm2.accepted.length,
      files: { adm1: args.adm1, adm2: args.adm2 },
    },
    result,
    geometry,
    database: {
      governorates: governorates.length,
      districts: districts.length,
      subDistricts: subDistricts.length,
    },
  });

  const blocked = result.blockers.length > 0;
  if (args.requireClean && blocked) {
    console.error(`BLOCKED: ${result.blockers.length} حالة التباس — لا استيراد في وضع --require-clean`);
    mkdirSync(dirname(`${args.out}.report.json`), { recursive: true });
    writeFileSync(`${args.out}.report.json`, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    process.exit(1);
  }

  mkdirSync(dirname(join(args.out, 'report.json')), { recursive: true });
  writeFileSync(join(args.out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  writeFileSync(join(args.out, 'report.md'), `${renderMarkdown(report)}\n`, 'utf8');
  writeFileSync(join(args.out, 'import.sql'), sql, 'utf8');

  console.log(
    [
      `governorates: matched ${counts.governorates}/${result.governorates.unmatched.length + counts.governorates + result.governorates.ambiguous.length + result.governorates.excluded.length}`,
      `districts: matched ${counts.districts}`,
      `unmatched: ${result.governorates.unmatched.length + result.districts.unmatched.length}`,
      `ambiguous: ${result.governorates.ambiguous.length + result.districts.ambiguous.length}`,
      `excluded: ${result.governorates.excluded.length + result.districts.excluded.length}`,
      `blockers: ${result.blockers.length}`,
      `verdict: ${report.verdict}`,
      `out: ${args.out}`,
    ].join('\n'),
  );
}

main();
