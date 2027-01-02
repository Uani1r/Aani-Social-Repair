// اختبارات سكربت نشر OTA وبنية ZIP (بلا شبكة ولا Supabase ولا أسرار):
//   * قبول/رفض الإصدارات ورفع patch ورفض المكرر/الأقدم.
//   * بيانات latest.json المطلوبة.
//   * إنشاء ZIP فعلي عبر Capgo CLI الرسمي، والتحقق من checksum SHA-256
//     ومن وجود index.html في جذر الحزمة.
//
// يُشغَّل بـ: pnpm --filter @workspace/aani-social test:ota

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  APP_ID,
  buildLatestPayload,
  bumpPatch,
  parseCapgoZipResult,
  parseVersion,
  resolveNextVersion,
  sha256Hex,
  verifyBundleZip,
} from '../publish-ota.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('الإصدار: صالح/غير صالح ورفع patch ورفض المكرر والأقدم', () => {
  assert.ok(parseVersion('1.2.3'));
  assert.ok(parseVersion('1.2.3-beta.1+build.7'));
  assert.equal(parseVersion('1.2'), null);
  assert.equal(parseVersion('01.2.3'), null);
  assert.equal(parseVersion('v1.2.3'), null);
  assert.equal(parseVersion(''), null);

  assert.equal(bumpPatch('1.2.3'), '1.2.4');
  assert.equal(bumpPatch('1.2.3-beta.1'), '1.2.4');

  assert.equal(resolveNextVersion(null, undefined), '1.0.0');
  assert.equal(resolveNextVersion('1.0.0', undefined), '1.0.1');
  assert.equal(resolveNextVersion('1.0.0', '1.2.0'), '1.2.0');
  assert.throws(() => resolveNextVersion('1.0.0', '1.0.0'), /not newer|duplicate/i);
  assert.throws(() => resolveNextVersion('1.2.0', '1.1.9'), /not newer|duplicate/i);
  assert.throws(() => resolveNextVersion('1.0.0', '1.0'), /Invalid version/i);
  assert.throws(() => resolveNextVersion('bad', '1.0.1'), /invalid/i);
});

test('latest.json: الحقول المطلوبة فقط', () => {
  const payload = buildLatestPayload({
    version: '1.0.1',
    url: 'https://example.supabase.co/storage/v1/object/public/aani-ota/bundles/1.0.1-1.zip',
    checksum: 'a'.repeat(64),
    createdAt: '2027-01-02T00:00:00.000Z',
  });
  assert.deepEqual(payload, {
    version: '1.0.1',
    url: 'https://example.supabase.co/storage/v1/object/public/aani-ota/bundles/1.0.1-1.zip',
    checksum: 'a'.repeat(64),
    createdAt: '2027-01-02T00:00:00.000Z',
    appId: APP_ID,
  });
});

test('ZIP: Capgo CLI الرسمي ينتج حزمة فيها index.html وchecksum مطابق', () => {
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'aani-ota-fixture-'));
  const zipPath = path.join(fixture, 'bundle.zip');
  try {
    const dist = path.join(fixture, 'dist');
    mkdirSync(path.join(dist, 'assets'), { recursive: true });
    writeFileSync(
      path.join(dist, 'index.html'),
      '<!doctype html><html><body><script src="/assets/app.js"></script></body></html>',
    );
    writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log("ota");');

    const result = spawnSync(
      'pnpm',
      [
        'exec',
        'capgo',
        'bundle',
        'zip',
        APP_ID,
        '--path',
        dist,
        '--bundle',
        '1.0.0',
        '--name',
        zipPath,
        '--json',
        '--no-code-check',
      ],
      { cwd: appRoot, encoding: 'utf8', env: { ...process.env, CI: '1' } },
    );
    assert.equal(
      result.status,
      0,
      `Capgo CLI zip failed: ${result.stderr}\n${result.stdout}`,
    );

    const parsed = parseCapgoZipResult(result.stdout, '1.0.0');
    const zipBuffer = readFileSync(zipPath);
    assert.equal(parsed.checksum, sha256Hex(zipBuffer));

    const entries = verifyBundleZip(zipBuffer);
    assert.ok(entries.includes('index.html'));
    assert.ok(entries.includes('assets/app.js'));

    assert.throws(() => verifyBundleZip(Buffer.from('not a zip')), /ZIP/);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
