import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ADM1_PATH, ADM2_PATH, snapshot } from './support.mjs';

const RUN = new URL('../run.mjs', import.meta.url).pathname;

function workdir() {
  const dir = mkdtempSync(join(tmpdir(), 'iraq-admin-boundaries-'));
  const database = snapshot();
  writeFileSync(join(dir, 'governorates.json'), JSON.stringify(database.governorates), 'utf8');
  writeFileSync(join(dir, 'districts.json'), JSON.stringify(database.districts), 'utf8');
  writeFileSync(join(dir, 'sub-districts.json'), JSON.stringify(database.subDistricts), 'utf8');
  return dir;
}

function run(dir, extra = []) {
  return spawnSync(
    process.execPath,
    [
      RUN,
      '--adm1', ADM1_PATH.pathname,
      '--adm2', ADM2_PATH.pathname,
      '--governorates', join(dir, 'governorates.json'),
      '--districts', join(dir, 'districts.json'),
      '--sub-districts', join(dir, 'sub-districts.json'),
      '--out', join(dir, 'out'),
      ...extra,
    ],
    { encoding: 'utf8' },
  );
}

test('التشغيل الكامل: تقرير وملف استيراد بأعداد 18/6 والحكم blocked', () => {
  const dir = workdir();
  const result = run(dir);
  assert.equal(result.status, 0, result.stderr);

  const report = JSON.parse(readFileSync(join(dir, 'out', 'report.json'), 'utf8'));
  assert.equal(report.governorates.matched, 18);
  assert.equal(report.districts.matched, 6);
  assert.equal(report.governorates.unmatched.length, 0);
  assert.equal(report.districts.ambiguous.length, 1);
  assert.equal(report.districts.unmatched.length, 1);
  assert.equal(report.districts.excluded.length, 1);
  assert.equal(report.updates.governorates, 18);
  assert.equal(report.updates.districts, 6);
  assert.equal(report.verdict, 'blocked');
  assert.equal(report.halabja.excluded, true);
  assert.deepEqual(report.halabja.governorateIds, ['10000000-0000-4000-8000-000000000007']);
  assert.equal(report.database.governorates, 19);
  assert.equal(report.database.districts, 9);
  assert.equal(report.database.subDistricts, 2);
  assert.equal(report.compliance.crs, 'WGS84 / EPSG:4326');
  assert.equal(report.compliance.centrePointsUsedAsBoundaries, false);

  const markdown = readFileSync(join(dir, 'out', 'report.md'), 'utf8');
  assert.ok(markdown.includes('# تقرير استيراد حدود OCHA/HDX — آني'));
  assert.ok(markdown.includes('حلبجة'));
  assert.ok(markdown.includes('ملتبسة'));

  const sql = readFileSync(join(dir, 'out', 'import.sql'), 'utf8');
  assert.equal(sql.includes('update public.iq_governorates'), true);
  assert.equal(sql.includes('delete from'), false);
  assert.equal(sql.includes('insert into'), false);
});

test('--require-clean يمنع التنفيذ عند الالتباس ولا يكتب import.sql', () => {
  const dir = workdir();
  const result = run(dir, ['--require-clean']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /BLOCKED/);
  assert.equal(existsSync(join(dir, 'strict', 'import.sql')), false);
  assert.equal(existsSync(join(dir, 'strict.report.json')), true);
});

test('وسيط ناقص يُفشل التشغيل برسالة صريحة', () => {
  const dir = workdir();
  const result = spawnSync(process.execPath, [RUN, '--adm1', ADM1_PATH.pathname], { encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /FAIL/);
  assert.equal(existsSync(join(dir, 'out', 'import.sql')), false);
});
