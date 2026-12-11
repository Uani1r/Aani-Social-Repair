/**
 * عقد مسارات خدمة الـAPI: العنوان الافتراضي والمسارات التي يستدعيها التطبيق
 * مقابل المسارات المسجَّلة فعلاً في الخادم داخل المستودع (`artifacts/api-server`).
 *
 * يثبت:
 *  1. العنوان الافتراضي https فقط، وهو العنوان المؤكَّد في المستودع
 *     (`https://aani-social-repair.onrender.com`)، بلا شرطة مائلة أخيرة.
 *  2. كل مسار `/api/...` يستدعيه التطبيق مسجَّل في راوتر الخادم: لا مسار
 *     مخترع في العميل ولا مسار منسي في الخادم.
 *  3. الخادم يركّب راوتر الـ`/api` كاملاً، ومسار `/api/health` على التطبيق.
 *  4. لا عنوان مطلق مكتوب في ملفات العميل: كلها تمرّ من `apiBase.ts`.
 *
 * لا شبكة ولا أسرار هنا: قراءة ملفات المستودع فقط.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { DEFAULT_API_BASE_URL } from './apiBase';

/** جذر تطبيق الواجهة: artifacts/aani-social */
const APP_ROOT = new URL('../..', import.meta.url);
/** جذر خدمة الـAPI: artifacts/api-server/src (شقيقة aani-social داخل artifacts) */
const API_SERVER_ROOT = new URL('../api-server/src/', APP_ROOT);

const readApp = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, APP_ROOT)), 'utf8');
const readServer = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, API_SERVER_ROOT)), 'utf8');

/**
 * المسار في العميل ← ملف الخادم الذي يسجّله ← نص التسجيل ← ملف العميل
 * الذي يستدعيه. لا يُضاف مسار بلا طرفين.
 */
const ENDPOINTS: ReadonlyArray<{
  path: string;
  serverFile: string;
  serverRoute: string;
  clientFile: string;
  clientCall: string;
}> = [
  {
    path: '/api/health',
    serverFile: 'app.ts',
    serverRoute: 'app.get("/api/health"',
    clientFile: 'src/components/shell/Shell.tsx',
    clientCall: "'/api/health'",
  },
  {
    path: '/api/media/imagekit-auth',
    serverFile: 'routes/imagekitAuth.ts',
    serverRoute: '"/media/imagekit-auth"',
    clientFile: 'src/lib/storyUpload.ts',
    clientCall: "'/api/media/imagekit-auth'",
  },
  {
    path: '/api/media/imagekit-sign',
    serverFile: 'routes/imagekitSign.ts',
    serverRoute: '"/media/imagekit-sign"',
    clientFile: 'src/lib/mediaAccess.ts',
    clientCall: '/api/media/imagekit-sign',
  },
  {
    path: '/api/media/upload',
    serverFile: 'routes/mediaUpload.ts',
    serverRoute: '"/media/upload"',
    clientFile: 'src/lib/storyUpload.ts',
    clientCall: "'/api/media/upload'",
  },
  {
    path: '/api/media/upload-ledger',
    serverFile: 'routes/mediaCleanup.ts',
    serverRoute: '"/media/upload-ledger"',
    clientFile: 'src/lib/uploadLedgerQueue.ts',
    clientCall: "'/api/media/upload-ledger'",
  },
  {
    path: '/api/media/voice',
    serverFile: 'routes/mediaVoice.ts',
    serverRoute: '"/media/voice"',
    clientFile: 'src/lib/messagesVoiceServer.ts',
    clientCall: "'/api/media/voice'",
  },
  {
    path: '/api/media/process',
    serverFile: 'routes/mediaProcessing.ts',
    serverRoute: '"/media/process"',
    clientFile: 'src/components/shell/Shell.tsx',
    clientCall: "'/api/media/process'",
  },
  {
    path: '/api/media/{id}/status',
    serverFile: 'routes/mediaProcessing.ts',
    serverRoute: '"/media/:mediaAssetId/status"',
    clientFile: 'src/components/shell/Shell.tsx',
    clientCall: '/api/media/${encodeURIComponent(mediaAssetId)}/status',
  },
  {
    path: '/api/feed-diagnostics',
    serverFile: 'routes/feedDiagnostics.ts',
    serverRoute: '"/feed-diagnostics"',
    clientFile: 'src/hooks/usePosts.ts',
    clientCall: "'/api/feed-diagnostics'",
  },
];

test('العنوان الافتراضي https والعنوان المؤكد نفسه بلا شرطة أخيرة', () => {
  assert.equal(DEFAULT_API_BASE_URL, 'https://aani-social-repair.onrender.com');
  assert.equal(DEFAULT_API_BASE_URL.startsWith('https://'), true, 'العنوان ليس https');
  assert.equal(/\/$/.test(DEFAULT_API_BASE_URL), false, 'شرطة مائلة أخيرة');
  // وفارغ القيمة يستخدمه: apiBase.test.ts يثبت ذلك.
  const base = readApp('src/lib/apiBase.ts');
  assert.equal(base.includes('DEFAULT_API_BASE_URL = DEFAULT_API_PROXY_TARGET'), true);
});

test('كل مسار يستدعيه التطبيق مسجّل في راوتر الخادم', () => {
  for (const endpoint of ENDPOINTS) {
    const server = readServer(endpoint.serverFile);
    assert.equal(
      server.includes(endpoint.serverRoute),
      true,
      `${endpoint.path}: الخادم لا يسجّل ${endpoint.serverRoute} في ${endpoint.serverFile}`,
    );
  }
});

test('كل مسار مسجّل يُستدعى من العميل عبر apiBase', () => {
  for (const endpoint of ENDPOINTS) {
    const client = readApp(endpoint.clientFile);
    assert.equal(
      client.includes(endpoint.clientCall),
      true,
      `${endpoint.path}: ${endpoint.clientFile} لا يستدعيه`,
    );
  }
});

test('الخادم يركّب راوتر /api كاملاً', () => {
  const app = readServer('app.ts');
  const router = readServer('routes/index.ts');

  assert.equal(app.includes('app.use("/api", router)'), true);
  // كل راوتر مسجَّل في الفهرس ما عدا health (يُسجَّل مباشرة في app.ts).
  for (const module of [
    'imagekitAuthRouter',
    'imagekitSignRouter',
    'feedDiagnosticsRouter',
    'mediaCleanupRouter',
    'mediaProcessingRouter',
    'mediaUploadRouter',
    'mediaVoiceRouter',
  ]) {
    assert.equal(router.includes(`router.use(${module})`), true, `${module} غير مركّب`);
  }
});

test('لا عنوان مطلق مكتوب في ملفات العميل — apiBase وحده يبنيه', () => {
  for (const file of [
    'src/lib/storyUpload.ts',
    'src/lib/uploadLedgerQueue.ts',
    'src/lib/mediaAccess.ts',
    'src/lib/messagesVoiceServer.ts',
    'src/lib/mediaDiagnostics.ts',
    'src/hooks/usePosts.ts',
    'src/components/shell/Shell.tsx',
    'public/boot-guard.js',
  ]) {
    const source = readApp(file);
    assert.equal(
      source.includes('aani-social-repair.onrender.com'),
      false,
      `${file}: عنوان الإنتاج مكتوب في العميل`,
    );
  }
});
