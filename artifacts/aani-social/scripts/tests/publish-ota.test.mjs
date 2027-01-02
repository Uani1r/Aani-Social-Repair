// اختبارات سكربت نشر OTA وبنية ZIP (بلا شبكة ولا Supabase ولا أسرار):
//   * قبول/رفض الإصدارات ومقارنة SemVer 2.0.0 (prerelease رقمياً).
//   * بيانات latest.json المطلوبة.
//   * إنشاء ZIP فعلي عبر Capgo CLI الرسمي بنفس أمر النشر، والتحقق من
//     checksum SHA-256 ومن وجود index.html في جذر الحزمة.
//   * ترتيب النشر الآمن: latest.json لا يتغير عند فشل الرفع أو التحقق،
//     ويتغير بعد نجاحهما فقط، وبلا كشف مفتاح الخدمة في المخرجات والأخطاء.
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
  buildZipArgs,
  bumpPatch,
  compareVersions,
  parseCapgoZipResult,
  parseVersion,
  publishOta,
  resolveNextVersion,
  sha256Hex,
  verifyBundleZip,
} from '../publish-ota.mjs';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const semverCases = JSON.parse(
  readFileSync(path.join(appRoot, 'scripts', 'tests', 'semver-cases.json'), 'utf8'),
);
const SECRET = 'sb_secret_test_service_role_key_value_1234567890';
const BASE = 'https://test.supabase.co';

test('SemVer: beta.10 أحدث من beta.2 وalpha أقدم من beta والمستقر أحدث من prerelease', () => {
  assert.equal(compareVersions('1.0.0-beta.10', '1.0.0-beta.2'), 1);
  assert.equal(compareVersions('1.0.0-beta.2', '1.0.0-beta.10'), -1);
  assert.equal(compareVersions('1.0.0-alpha', '1.0.0-beta'), -1);
  assert.equal(compareVersions('1.0.0', '1.0.0-beta.10'), 1);
  assert.equal(compareVersions('1.0.0+git.1', '1.0.0+git.2'), 0);
});

test('SemVer: نتائج المقارنة تطابق الحالات المشتركة بين السكربت والدالة', () => {
  for (const { a, b, expected } of semverCases) {
    assert.equal(compareVersions(a, b), expected, `${a} vs ${b}`);
    assert.equal(compareVersions(b, a), expected === 0 ? 0 : -expected, `${b} vs ${a}`);
  }
});

test('الإصدار: صالح/غير صالح ورفع patch ورفض المكرر والأقدم', () => {
  assert.ok(parseVersion('1.2.3'));
  assert.ok(parseVersion('1.2.3-beta.1+build.7'));
  assert.equal(parseVersion('1.2'), null);
  assert.equal(parseVersion('01.2.3'), null);
  assert.equal(parseVersion('v1.2.3'), null);
  assert.equal(parseVersion('1.2.3-01'), null);
  assert.equal(parseVersion(''), null);

  assert.equal(bumpPatch('1.2.3'), '1.2.4');
  assert.equal(bumpPatch('1.2.3-beta.1'), '1.2.4');

  assert.equal(resolveNextVersion(null, undefined), '1.0.0');
  assert.equal(resolveNextVersion('1.0.0', undefined), '1.0.1');
  assert.equal(resolveNextVersion('1.0.0', '1.2.0'), '1.2.0');
  assert.equal(resolveNextVersion('1.0.0-beta.2', '1.0.0-beta.10'), '1.0.0-beta.10');
  assert.equal(resolveNextVersion('1.0.0-beta.10', '1.0.0'), '1.0.0');
  assert.throws(() => resolveNextVersion('1.0.0', '1.0.0'), /not newer|duplicate/i);
  assert.throws(() => resolveNextVersion('1.0.0', '1.0.0-beta.10'), /not newer|duplicate/i);
  assert.throws(() => resolveNextVersion('1.0.0-beta.10', '1.0.0-beta.2'), /not newer|duplicate/i);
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

test('ZIP: نفس أمر Capgo CLI الرسمي ينتج حزمة فيها index.html وchecksum مطابق', () => {
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'aani-ota-fixture-'));
  const zipPath = path.join(fixture, 'bundle.zip');
  try {
    const dist = path.join(fixture, 'dist');
    mkdirSync(path.join(dist, 'assets'), { recursive: true });
    writeFileSync(
      path.join(dist, 'index.html'),
      '<!doctype html><html><body><script src="/assets/app.js"></script></body></html>',
    );
    // فحص الكود في Capgo CLI يتحقق من استدعاء notifyAppReady()، تماماً كما في
    // بناء التطبيق الفعلي، فيُجرَّب الأمر نفسه المستخدم في سكربت النشر بلا
    // أي خيار إضافي.
    writeFileSync(
      path.join(dist, 'assets', 'app.js'),
      'CapacitorUpdater.notifyAppReady(); console.log("ota");',
    );

    const args = buildZipArgs(APP_ID, dist, zipPath, '1.0.0');
    assert.ok(!args.includes('--no-code-check'));
    const result = spawnSync('pnpm', args, {
      cwd: appRoot,
      encoding: 'utf8',
      env: { ...process.env, CI: '1' },
    });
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

function createPublishFetch({
  currentLatest = null,
  bundleNames = [],
  failBundleUpload = false,
  failHead = false,
} = {}) {
  const calls = [];
  let uploadedBundleSize = 0;
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    const headers = init.headers ?? {};
    const parsedUrl = new URL(url);
    const record = { method, url, headers, body: init.body };
    calls.push(record);

    if (method === 'GET' && parsedUrl.pathname.endsWith('/aani-ota/latest.json')) {
      if (currentLatest === null) {
        return new Response(JSON.stringify({ error: 'not_found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(currentLatest), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (method === 'POST' && parsedUrl.pathname.endsWith('/object/list/aani-ota')) {
      return new Response(
        JSON.stringify(bundleNames.map((name) => ({ name: `bundles/${name}` }))),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (method === 'POST' && parsedUrl.pathname.includes('/object/aani-ota/bundles/')) {
      if (failBundleUpload) return new Response('upload failed', { status: 500 });
      uploadedBundleSize = init.body.byteLength;
      return new Response(JSON.stringify({ Key: 'bundles/bundle.zip' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (method === 'HEAD' && parsedUrl.pathname.includes('/object/public/aani-ota/bundles/')) {
      if (failHead) return new Response(null, { status: 404 });
      return new Response(null, {
        status: 200,
        headers: { 'content-length': String(uploadedBundleSize) },
      });
    }
    if (method === 'POST' && parsedUrl.pathname.endsWith('/object/aani-ota/latest.json')) {
      return new Response(JSON.stringify({ Key: 'latest.json' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };
  return { fetchImpl, calls };
}

function publishOptions(overrides = {}) {
  const zipBuffer = Buffer.from('fake-ota-zip-bytes');
  const cleanup = { called: 0 };
  return {
    base: BASE,
    serviceKey: SECRET,
    requestedVersion: '1.0.1',
    now: () => 1700000000000,
    verifyRetryDelayMs: 0,
    prepareBundle: async () => ({
      zipBuffer,
      checksum: sha256Hex(zipBuffer),
      cleanup: () => {
        cleanup.called += 1;
      },
    }),
    ...overrides,
    cleanup,
    zipBuffer,
  };
}

test('النشر: نجاح الرفع والتحقق يحدّث latest.json بعدهما فقط وبلا كشف المفتاح', async () => {
  const { fetchImpl, calls } = createPublishFetch({
    currentLatest: {
      version: '1.0.0',
      url: `${BASE}/storage/v1/object/public/aani-ota/bundles/1.0.0-1.zip`,
      checksum: 'a'.repeat(64),
      createdAt: '2027-01-01T00:00:00.000Z',
      appId: APP_ID,
    },
    bundleNames: [],
  });
  const logs = [];
  const options = publishOptions({
    fetchImpl,
    log: (line) => logs.push(line),
  });

  const result = await publishOta(options);

  assert.equal(result.version, '1.0.1');
  assert.equal(options.cleanup.called, 1);

  const methods = calls.map((call) => `${call.method} ${new URL(call.url).pathname}`);
  const bundleUploadIndex = methods.findIndex((line) =>
    line.startsWith('POST /storage/v1/object/aani-ota/bundles/'));
  const headIndex = methods.findIndex((line) =>
    line.startsWith('HEAD /storage/v1/object/public/aani-ota/bundles/'));
  const latestUploadIndex = methods.findIndex(
    (line) => line === 'POST /storage/v1/object/aani-ota/latest.json',
  );
  assert.ok(bundleUploadIndex > 0);
  assert.ok(headIndex > bundleUploadIndex);
  assert.ok(latestUploadIndex > headIndex);

  const bundleCall = calls[bundleUploadIndex];
  const headCall = calls[headIndex];
  assert.equal(bundleCall.headers['x-upsert'], 'false');
  assert.equal(bundleCall.headers.apikey, SECRET);
  assert.equal(headCall.method, 'HEAD');
  const latestCall = calls[latestUploadIndex];
  assert.equal(latestCall.headers['x-upsert'], 'true');
  const latest = JSON.parse(latestCall.body);
  assert.deepEqual(Object.keys(latest).sort(), [
    'appId',
    'checksum',
    'createdAt',
    'url',
    'version',
  ]);
  assert.deepEqual(latest, {
    version: '1.0.1',
    url: `${BASE}/storage/v1/object/public/aani-ota/bundles/1.0.1-1700000000000.zip`,
    checksum: sha256Hex(options.zipBuffer),
    createdAt: '2023-11-14T22:13:20.000Z',
    appId: APP_ID,
  });

  assert.ok(!logs.join('\n').includes(SECRET));
  assert.ok(!JSON.stringify(result).includes(SECRET));
});

test('النشر: فشل رفع ZIP يُبقي latest.json بلا تغيير وبلا كشف المفتاح', async () => {
  const { fetchImpl, calls } = createPublishFetch({
    currentLatest: {
      version: '1.0.0',
      url: `${BASE}/storage/v1/object/public/aani-ota/bundles/1.0.0-1.zip`,
      checksum: 'a'.repeat(64),
      createdAt: '2027-01-01T00:00:00.000Z',
      appId: APP_ID,
    },
    failBundleUpload: true,
  });
  const logs = [];
  const options = publishOptions({ fetchImpl, log: (line) => logs.push(line) });

  await assert.rejects(
    () => publishOta(options),
    (error) => {
      assert.match(error.message, /Uploading bundles\/1\.0\.1-.* failed with HTTP 500/);
      assert.ok(!error.message.includes(SECRET));
      return true;
    },
  );

  assert.ok(!calls.some((call) =>
    call.method === 'POST' && call.url.endsWith('/object/aani-ota/latest.json')));
  assert.ok(!calls.some((call) => call.method === 'HEAD'));
  assert.equal(options.cleanup.called, 1);
  assert.ok(!logs.join('\n').includes(SECRET));
});

test('النشر: فشل التحقق من تنزيل ZIP يُبقي latest.json بلا تغيير وبلا كشف المفتاح', async () => {
  const { fetchImpl, calls } = createPublishFetch({
    currentLatest: {
      version: '1.0.0',
      url: `${BASE}/storage/v1/object/public/aani-ota/bundles/1.0.0-1.zip`,
      checksum: 'a'.repeat(64),
      createdAt: '2027-01-01T00:00:00.000Z',
      appId: APP_ID,
    },
    failHead: true,
  });
  const logs = [];
  const options = publishOptions({ fetchImpl, log: (line) => logs.push(line) });

  await assert.rejects(
    () => publishOta(options),
    (error) => {
      assert.match(error.message, /not publicly readable \(HTTP 404\)/);
      assert.ok(!error.message.includes(SECRET));
      return true;
    },
  );

  assert.ok(!calls.some((call) =>
    call.method === 'POST' && call.url.endsWith('/object/aani-ota/latest.json')));
  assert.equal(calls.filter((call) => call.method === 'HEAD').length, 3);
  assert.equal(options.cleanup.called, 1);
  assert.ok(!logs.join('\n').includes(SECRET));
});

test('النشر: يرفض الإصدار المكرر أو الموجود مسبقاً في الحاوية قبل البناء', async () => {
  let prepared = 0;
  const prepareBundle = async () => {
    prepared += 1;
    throw new Error('should not prepare');
  };

  const duplicateCurrent = createPublishFetch({
    currentLatest: {
      version: '1.0.1',
      url: `${BASE}/storage/v1/object/public/aani-ota/bundles/1.0.1-1.zip`,
      checksum: 'a'.repeat(64),
      createdAt: '2027-01-01T00:00:00.000Z',
      appId: APP_ID,
    },
  });
  await assert.rejects(
    () => publishOta(publishOptions({
      fetchImpl: duplicateCurrent.fetchImpl,
      prepareBundle,
      requestedVersion: '1.0.1',
    })),
    /not newer|duplicate/i,
  );
  assert.equal(prepared, 0);
  assert.ok(!duplicateCurrent.calls.some((call) => call.method === 'HEAD'));

  const preexistingBundle = createPublishFetch({
    currentLatest: {
      version: '1.0.1',
      url: `${BASE}/storage/v1/object/public/aani-ota/bundles/1.0.1-1.zip`,
      checksum: 'a'.repeat(64),
      createdAt: '2027-01-01T00:00:00.000Z',
      appId: APP_ID,
    },
    bundleNames: ['1.0.2-123.zip'],
  });
  await assert.rejects(
    () => publishOta(publishOptions({
      fetchImpl: preexistingBundle.fetchImpl,
      prepareBundle,
      requestedVersion: '1.0.2',
    })),
    /already has an uploaded bundle/i,
  );
  assert.equal(prepared, 0);
  const preexistingMethods = preexistingBundle.calls.map((call) => call.method);
  assert.ok(!preexistingMethods.includes('HEAD'));
  assert.ok(!preexistingBundle.calls.some((call) =>
    call.method === 'POST' && call.url.includes('/object/aani-ota/')));
});
