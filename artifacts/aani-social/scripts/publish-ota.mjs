// نشر تحديث Web OTA مستضاف ذاتياً (Supabase Storage + Edge Function):
//   1) بناء الواجهة بإعداد build الحالي.
//   2) اختيار إصدار OTA (رفع patch تلقائياً، أو --version X.Y.Z) ورفض
//      الإصدار غير الصالح أو المكرر أو الأقدم من المنشور وفق SemVer 2.0.0.
//   3) إنشاء ZIP متوافق عبر Capgo CLI الرسمي مع checksum SHA-256.
//   4) التحقق من وجود index.html في جذر الحزمة ومن تطابق checksum.
//   5) رفع ZIP باسم فريد (لا يستبدل حزماً سابقة).
//   6) التحقق من نجاح الرفع (HEAD على الرابط العام) قبل تحديث latest.json.
//   7) كتابة latest.json بعد نجاح الرفع فقط.
//
// المتغيرات من البيئة فقط: SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY.
// لا يُطبع أي مفتاح أو سر في السجلات.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const APP_ID = 'com.aani.social';
export const BUCKET = 'aani-ota';
export const LATEST_OBJECT = 'latest.json';
export const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function parseVersion(value) {
  if (typeof value !== 'string' || !SEMVER_RE.test(value)) return null;
  const [withoutBuild] = value.split('+');
  const dash = withoutBuild.indexOf('-');
  const corePart = dash === -1 ? withoutBuild : withoutBuild.slice(0, dash);
  const prerelease = dash === -1 ? null : withoutBuild.slice(dash + 1);
  const [major, minor, patch] = corePart.split('.').map(Number);
  return { major, minor, patch, prerelease, raw: value };
}

function comparePrerelease(leftPrerelease, rightPrerelease) {
  const left = leftPrerelease.split('.');
  const right = rightPrerelease.split('.');
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const leftPart = left[i];
    const rightPart = right[i];
    if (leftPart === undefined) return -1;
    if (rightPart === undefined) return 1;
    if (leftPart === rightPart) continue;
    const leftNumeric = /^\d+$/.test(leftPart);
    const rightNumeric = /^\d+$/.test(rightPart);
    if (leftNumeric && rightNumeric) {
      const leftNumber = BigInt(leftPart);
      const rightNumber = BigInt(rightPart);
      if (leftNumber !== rightNumber) return leftNumber < rightNumber ? -1 : 1;
      continue;
    }
    if (leftNumeric) return -1;
    if (rightNumeric) return 1;
    return leftPart < rightPart ? -1 : 1;
  }
  return 0;
}

export function compareVersions(a, b) {
  const left = typeof a === 'string' ? parseVersion(a) : a;
  const right = typeof b === 'string' ? parseVersion(b) : b;
  if (!left || !right) throw new Error('Invalid semver comparison');
  for (const key of ['major', 'minor', 'patch']) {
    if (left[key] !== right[key]) return left[key] < right[key] ? -1 : 1;
  }
  if (left.prerelease === right.prerelease) return 0;
  if (left.prerelease === null) return 1;
  if (right.prerelease === null) return -1;
  return comparePrerelease(left.prerelease, right.prerelease);
}

export function bumpPatch(version) {
  const parsed = parseVersion(version);
  if (!parsed) throw new Error(`Invalid version: ${version}`);
  return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
}

/**
 * يحدد الإصدار التالي: --version صريح (صالح وأحدث من الحالي)، أو رفع patch.
 * يرفض الصيغ غير الصالحة والإصدار المكرر/الأقدم.
 */
export function resolveNextVersion(currentVersion, requestedVersion) {
  if (currentVersion !== null && currentVersion !== undefined) {
    if (!parseVersion(currentVersion)) {
      throw new Error(`Current published version is invalid: ${currentVersion}`);
    }
  }
  if (requestedVersion !== undefined && requestedVersion !== null) {
    if (!parseVersion(requestedVersion)) {
      throw new Error(`Invalid version "${requestedVersion}" (expected X.Y.Z)`);
    }
    if (currentVersion && compareVersions(requestedVersion, currentVersion) <= 0) {
      throw new Error(
        `Version ${requestedVersion} is not newer than current ${currentVersion} (duplicate or older)`,
      );
    }
    return requestedVersion;
  }
  return currentVersion ? bumpPatch(currentVersion) : '1.0.0';
}

export function buildLatestPayload({ version, url, checksum, createdAt, appId = APP_ID }) {
  return { version, url, checksum, createdAt, appId };
}

export function buildZipArgs(appId, webDir, zipPath, version) {
  return [
    'exec',
    'capgo',
    'bundle',
    'zip',
    appId,
    '--path',
    webDir,
    '--bundle',
    version,
    '--name',
    zipPath,
    '--json',
  ];
}

export function parseCapgoZipResult(stdout, expectedVersion) {
  let parsed;
  try {
    parsed = JSON.parse(String(stdout).trim());
  } catch {
    throw new Error('Capgo CLI did not return valid JSON');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Capgo CLI returned an empty result');
  }
  if (parsed.app_id !== APP_ID) {
    throw new Error(`Capgo CLI app_id mismatch: ${parsed.app_id}`);
  }
  if (parsed.bundle !== expectedVersion) {
    throw new Error(`Capgo CLI bundle mismatch: ${parsed.bundle}`);
  }
  if (parsed.checksum_algorithm !== 'sha256') {
    throw new Error(`Unexpected checksum algorithm: ${parsed.checksum_algorithm}`);
  }
  const checksum = String(parsed.checksum ?? '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(checksum)) {
    throw new Error('Capgo CLI returned an invalid SHA-256 checksum');
  }
  if (typeof parsed.filename !== 'string' || parsed.filename.length === 0) {
    throw new Error('Capgo CLI result has no filename');
  }
  return { ...parsed, checksum };
}

/** يقرأ أسماء الملفات من الدليل المركزي لأي ZIP (بلا مكتبات خارجية). */
export function listZipEntries(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error('Not a ZIP archive');
  }
  let eocd = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new Error('ZIP end of central directory not found');
  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const centralDirOffset = buffer.readUInt32LE(eocd + 16);
  if (centralDirOffset === 0xffffffff || totalEntries === 0xffff) {
    throw new Error('ZIP64 archives are not supported');
  }
  const entries = [];
  let offset = centralDirOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('Invalid ZIP central directory');
    }
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > buffer.length) throw new Error('Invalid ZIP entry name');
    entries.push(buffer.toString('utf8', nameStart, nameEnd));
    offset = nameEnd + extraLength + commentLength;
  }
  return entries;
}

export function verifyBundleZip(buffer) {
  const entries = listZipEntries(buffer);
  if (!entries.includes('index.html')) {
    throw new Error('Bundle ZIP must contain index.html at its root');
  }
  for (const entry of entries) {
    if (entry.startsWith('/') || entry.split('/').includes('..')) {
      throw new Error(`Unsafe ZIP entry path: ${entry}`);
    }
  }
  return entries;
}

export function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function parseArgs(argv) {
  let version;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--version') {
      if (version !== undefined) throw new Error('--version given twice');
      version = argv[i + 1];
      if (!version || version.startsWith('--')) {
        throw new Error('--version needs a value (X.Y.Z)');
      }
      i += 1;
    } else if (arg.startsWith('--version=')) {
      if (version !== undefined) throw new Error('--version given twice');
      version = arg.slice('--version='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { version };
}

function normalizeSupabaseUrl(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error('SUPABASE_URL is required');
  }
  const base = raw.trim().replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(base);
  } catch {
    throw new Error('SUPABASE_URL is not a valid URL');
  }
  if (parsed.protocol !== 'https:' || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error('SUPABASE_URL must be an https origin without path/query');
  }
  return base;
}

function encodeObjectPath(objectPath) {
  return objectPath.split('/').map(encodeURIComponent).join('/');
}

function publicUrl(base, objectPath) {
  return `${base}/storage/v1/object/public/${BUCKET}/${encodeObjectPath(objectPath)}`;
}

function authHeaders(serviceKey) {
  return { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
}

async function readCurrentVersion(base, fetchImpl) {
  const response = await fetchImpl(publicUrl(base, LATEST_OBJECT), {
    headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    if (response.status === 400) {
      let body = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      if (body && (body.error === 'not_found' || body.error === 'NotFound')) return null;
    }
    throw new Error(`Reading current release failed with HTTP ${response.status}`);
  }
  const latest = await response.json();
  if (!latest || typeof latest.version !== 'string' || !parseVersion(latest.version)) {
    throw new Error('Current latest.json has an invalid version');
  }
  return latest.version;
}

async function listBundleObjects(base, serviceKey, fetchImpl) {
  const names = [];
  const limit = 100;
  for (let offset = 0; offset < 10000; offset += limit) {
    const response = await fetchImpl(`${base}/storage/v1/object/list/${BUCKET}`, {
      method: 'POST',
      headers: {
        ...authHeaders(serviceKey),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prefix: 'bundles/',
        limit,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      }),
    });
    if (!response.ok) {
      throw new Error(`Listing OTA objects failed with HTTP ${response.status}`);
    }
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error('Unexpected object list response');
    for (const item of page) {
      if (item && typeof item.name === 'string') {
        // Supabase Storage يعيد الاسم نسبةً إلى prefix (وقد يعيده كاملاً)؛ نوحّده.
        const name = item.name.replace(/^bundles\//, '');
        if (name) names.push(name);
      }
    }
    if (page.length < limit) break;
  }
  return names;
}

function assertVersionNotDuplicate(version, existingNames, currentVersion) {
  if (currentVersion === version) {
    throw new Error(`Version ${version} is already the published version`);
  }
  const prefix = `${version}-`;
  if (existingNames.some((name) => name.startsWith(prefix) && name.endsWith('.zip'))) {
    throw new Error(`Version ${version} already has an uploaded bundle`);
  }
}

/** بيئة العمليات الابنة بلا مفتاح الخدمة كي لا يظهر في أي سجل أو خطأ. */
function childEnv() {
  const env = { ...process.env, CI: '1' };
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  return env;
}

function runBuild() {
  const result = spawnSync('pnpm', ['run', 'build'], {
    cwd: appRoot,
    stdio: 'inherit',
    env: childEnv(),
  });
  if (result.status !== 0) {
    throw new Error(`Build failed with exit code ${result.status ?? 1}`);
  }
}

function zipWithCapgoCli(version, webDir, zipPath) {
  const result = spawnSync(
    'pnpm',
    buildZipArgs(APP_ID, webDir, zipPath, version),
    {
      cwd: appRoot,
      encoding: 'utf8',
      env: childEnv(),
    },
  );
  if (result.status !== 0) {
    const details = `${result.stderr ?? ''}\n${result.stdout ?? ''}`.trim();
    throw new Error(
      `Capgo CLI zip failed with exit code ${result.status ?? 1}${details ? `: ${details.slice(0, 500)}` : ''}`,
    );
  }
  return parseCapgoZipResult(result.stdout, version);
}

async function defaultPrepareBundle(version) {
  const webDir = path.join(appRoot, 'dist', 'public');
  runBuild();
  if (!existsSync(path.join(webDir, 'index.html'))) {
    throw new Error('Build output is missing dist/public/index.html');
  }

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'aani-ota-'));
  const cleanup = () => rmSync(tmpDir, { recursive: true, force: true });
  try {
    const tmpZip = path.join(tmpDir, `aani_${version}.zip`);
    const cliResult = zipWithCapgoCli(version, webDir, tmpZip);
    const zipBuffer = readFileSync(tmpZip);
    const checksum = sha256Hex(zipBuffer);
    if (checksum !== cliResult.checksum) {
      throw new Error('Capgo CLI checksum does not match the zip SHA-256');
    }
    verifyBundleZip(zipBuffer);
    return { zipBuffer, checksum, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

async function uploadObject(base, serviceKey, objectPath, body, contentType, upsert, fetchImpl) {
  const response = await fetchImpl(
    `${base}/storage/v1/object/${BUCKET}/${encodeObjectPath(objectPath)}`,
    {
      method: 'POST',
      headers: {
        ...authHeaders(serviceKey),
        'Content-Type': contentType,
        'cache-control': 'no-cache',
        'x-upsert': upsert ? 'true' : 'false',
      },
      body,
    },
  );
  if (!response.ok) {
    throw new Error(`Uploading ${objectPath} failed with HTTP ${response.status}`);
  }
}

async function verifyPublicObject(base, objectPath, expectedSize, fetchImpl, retryDelayMs) {
  const url = publicUrl(base, objectPath);
  let lastStatus = 0;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetchImpl(url, { method: 'HEAD', cache: 'no-store' });
    lastStatus = response.status;
    if (response.ok) {
      const length = response.headers.get('content-length');
      if (length !== null && Number(length) !== expectedSize) {
        throw new Error(`Uploaded bundle size mismatch (${length} != ${expectedSize})`);
      }
      return;
    }
    if (attempt < 2 && retryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
  throw new Error(`Uploaded bundle is not publicly readable (HTTP ${lastStatus})`);
}

/**
 * ينفّذ النشر كاملاً بترتيب آمن: لا يُحدَّث latest.json إلا بعد نجاح رفع ZIP
 * والتحقق من تنزيله العام. قابلة للاختبار بحقن fetch وprepareBundle.
 */
export async function publishOta({
  base,
  serviceKey,
  requestedVersion,
  fetchImpl = fetch,
  prepareBundle = defaultPrepareBundle,
  log = () => {},
  now = Date.now,
  verifyRetryDelayMs = 300,
}) {
  const currentVersion = await readCurrentVersion(base, fetchImpl);
  const version = resolveNextVersion(currentVersion, requestedVersion);
  const existingNames = await listBundleObjects(base, serviceKey, fetchImpl);
  assertVersionNotDuplicate(version, existingNames, currentVersion);

  const artifact = await prepareBundle(version);
  try {
    let timestamp = now();
    let objectPath = `bundles/${version}-${timestamp}.zip`;
    while (existingNames.includes(objectPath.slice('bundles/'.length))) {
      timestamp += 1;
      objectPath = `bundles/${version}-${timestamp}.zip`;
    }

    await uploadObject(
      base,
      serviceKey,
      objectPath,
      artifact.zipBuffer,
      'application/zip',
      false,
      fetchImpl,
    );
    await verifyPublicObject(
      base,
      objectPath,
      artifact.zipBuffer.byteLength,
      fetchImpl,
      verifyRetryDelayMs,
    );

    const url = publicUrl(base, objectPath);
    const latest = buildLatestPayload({
      version,
      url,
      checksum: artifact.checksum,
      createdAt: new Date(now()).toISOString(),
    });
    await uploadObject(
      base,
      serviceKey,
      LATEST_OBJECT,
      JSON.stringify(latest, null, 2),
      'application/json',
      true,
      fetchImpl,
    );

    log(`[ota] published version ${version}`);
    log(`[ota] url ${url}`);
    log(`[ota] checksum ${artifact.checksum}`);
    log(`[ota] latest.json updated`);
    return { version, url, checksum: artifact.checksum, latest };
  } finally {
    if (typeof artifact.cleanup === 'function') artifact.cleanup();
  }
}

async function main() {
  const { version: requestedVersion } = parseArgs(process.argv.slice(2));
  const base = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (typeof serviceKey !== 'string' || serviceKey.trim() === '') {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is required');
  }
  await publishOta({
    base,
    serviceKey,
    requestedVersion,
    log: console.log,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`[ota] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
