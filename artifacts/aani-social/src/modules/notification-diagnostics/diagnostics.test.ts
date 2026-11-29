import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import nodeTest from 'node:test';
import { fileURLToPath } from 'node:url';

import { isNotificationDiagnosticsEnabled, readDiagnosticsFlag } from './diagnostics.config';
import { buildRunInsertRow, isPermissionError } from './diagnostics.supabase';
import { classifyCauses } from './diagnostics.causes';
import { collectLocalStages } from './diagnostics.collector';
import { locateBreakpoint, resolveVerdict, runNotificationDiagnostics } from './diagnostics.engine';
import { journeyStages } from './diagnostics.push';
import { canReadCentralReports, scrubSecrets } from './diagnostics.security';
import { inspectWorkerSource } from './diagnostics.service-worker';
import { appendHistory, pruneHistory, readHistory, type JsonStorage } from './diagnostics.storage';
import type {
  DiagnosticAdapters,
  DiagnosticCause,
  DiagnosticReport,
  Snapshot,
  StageId,
  StageResult,
  SwEvent,
} from './diagnostics.types';

/**
 * اختبارات أداة التشخيص: تُشغَّل بلا متصفح وبلا شبكة.
 *
 * كل حالة تدخل لقطة بيانات صريحة وتتحقق من أن المحرك يصل إلى السبب الصحيح
 * بالدليل، وأن كل فشل يُصنَّف في مرحلته: لا نجاح بلا دليل، ولا «تعذر الإرسال»
 * العام مكان السبب الحقيقي.
 */

const MODULE_DIR = fileURLToPath(new URL('.', import.meta.url));
const APP_DIR = join(MODULE_DIR, '..', '..', '..');
const FIXED_NOW = 1_760_000_000_000;

/**
 * غلاف رقيق حول node:test: يسجّل رسالة كل فشل في قائمة واحدة تُطبع في آخر
 * تشغيل. الفشل يُعاد رفعه كما هو (لا يُخفى)، لكن ملخّصه يظهر دائماً في نهاية
 * سجل CI، فتكون التسمية والرسالة مقروءتين حتى لو اقتُطع أول السجل.
 */
const failures: string[] = [];

function test(name: string, body: () => void | Promise<void>): void {
  nodeTest(name, async () => {
    try {
      await body();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      failures.push(`${name} → ${detail}`);
      throw error;
    }
  });
}

const baseSnapshot = (): Snapshot => ({
  platform: {
    platform: 'android',
    os: 'Android 14',
    browser: 'Chrome',
    browserVersion: '126',
    pwaInstalled: true,
    displayMode: 'standalone',
    secureContext: true,
    maxTouchPoints: 5,
    language: 'ar',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)',
  },
  permission: 'granted',
  capabilities: {
    notificationApi: true,
    serviceWorker: true,
    pushManager: true,
    indexedDb: true,
    firebaseMessagingSupport: true,
  },
  serviceWorker: {
    supported: true,
    registrations: [{ scope: 'https://aani.app/', scriptUrl: 'https://aani.app/firebase-messaging-sw.js', state: 'active', updateViaCache: 'imports' }],
    messagingWorkerRegistered: true,
    activeScope: 'https://aani.app/',
    messagingWorkerSource: "icon: '/icons/icon-192.png'\nrenotify: false\ntakeOnce(tag)\nfunction aaniDiagnosticEvent() {}\n",
    fetchError: '',
    pingOk: true,
    pingDetail: 'ردّ عامل الخدمة على رسالة التشخيص.',
  },
  firebase: {
    configured: true,
    missingKeys: [],
    projectId: 'ani-social',
    hasVapidKey: true,
    sdkLoaded: true,
    supported: true,
    token: { ok: true, length: 152, plausible: true, error: '' },
  },
  devices: {
    supported: true,
    detail: 'قراءة صفوف المستخدم.',
    rows: [{
      id: 'row-1',
      platform: 'android',
      provider: 'fcm',
      installationIdPrefix: '••••9f2c',
      deviceName: 'Android',
      lastSeenAt: '2026-11-28T12:00:00.000Z',
      revokedAt: null,
      createdAt: '2026-11-20T12:00:00.000Z',
    }],
    activeCount: 1,
    duplicateInstallations: 0,
    currentInstallationRegistered: true,
  },
  outbox: {
    supported: true,
    detail: 'قراءة عبر دالة الأداة الخادمية.',
    counts: { pending: 0, processing: 0, sent: 4, failed: 0 },
    recent: [{
      id: 'task-1',
      eventType: 'message',
      status: 'sent',
      attempts: 1,
      createdAt: '2026-11-28T12:00:00.000Z',
      availableAt: '2026-11-28T12:00:00.000Z',
      sentAt: '2026-11-28T12:00:05.000Z',
      lastError: '',
      deliveryCount: 1,
      sentDeliveries: 1,
    }],
    cron: { available: true, detail: 'مهمة جدولة معرّفة.', lastRun: '2026-11-28T12:00:00.000Z' },
  },
  user: { signedIn: true, userIdPrefix: '••••7d1a' },
  installationIdPrefix: '••••9f2c',
});

function snapshotWith(patch: {
  platform?: Partial<Snapshot['platform']>;
  permission?: Snapshot['permission'];
  capabilities?: Partial<Snapshot['capabilities']>;
  serviceWorker?: Partial<Snapshot['serviceWorker']>;
  firebase?: Partial<Snapshot['firebase']>;
  devices?: Partial<Snapshot['devices']>;
  outbox?: Partial<Snapshot['outbox']>;
  user?: Partial<Snapshot['user']>;
  installationIdPrefix?: string;
}): Snapshot {
  const base = baseSnapshot();
  return {
    platform: { ...base.platform, ...patch.platform },
    permission: patch.permission ?? base.permission,
    capabilities: { ...base.capabilities, ...patch.capabilities },
    serviceWorker: { ...base.serviceWorker, ...patch.serviceWorker },
    firebase: { ...base.firebase, ...patch.firebase },
    devices: { ...base.devices, ...patch.devices },
    outbox: { ...base.outbox, ...patch.outbox },
    user: { ...base.user, ...patch.user },
    installationIdPrefix: patch.installationIdPrefix ?? base.installationIdPrefix,
  };
}

function adaptersFor(snapshot: Snapshot, overrides: Partial<DiagnosticAdapters> = {}): DiagnosticAdapters {
  let clock = FIXED_NOW;
  const base: DiagnosticAdapters = {
    // ساعة تتقدّم بسرعة: تُنهي أي انتظار دون إبطاء الاختبار.
    now: () => {
      clock += 30_000;
      return clock;
    },
    readSnapshot: async () => snapshot,
    readWorkerEvents: async () => [],
    runDisplayTest: async () => ({ ok: false, detail: 'لم يُنفَّذ اختبار عرض.' }),
    sendPush: async () => ({
      attempted: true,
      ok: false,
      unsupported: true,
      detail: 'دالة الاختبار غير منشورة.',
      taskId: null,
      taskStatus: null,
      deliveryCount: 0,
      error: '',
    }),
    persist: async () => ({ stored: 'none', detail: 'حفظ محلي فقط.' }),
  };
  return { ...base, ...overrides };
}

const stageOf = (stages: StageResult[], id: StageId): StageResult | undefined =>
  stages.find(stage => stage.id === id);

const statusOf = (stages: StageResult[], id: StageId): string => stageOf(stages, id)?.status ?? 'MISSING';

const codes = (causes: DiagnosticCause[]): string[] => causes.map(cause => cause.code);

async function runCheck(snapshot: Snapshot): Promise<DiagnosticReport> {
  return runNotificationDiagnostics({ mode: 'check', adapters: adaptersFor(snapshot) });
}

test('إعدادات Firebase الناقصة تُصنَّف سبباً مؤكداً في مرحلتها', async () => {
  const report = await runCheck(snapshotWith({
    firebase: {
      configured: false,
      missingKeys: ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_VAPID_KEY'],
      hasVapidKey: false,
      sdkLoaded: false,
      supported: null,
      token: { ok: false, length: 0, plausible: false, error: 'لا إعدادات.' },
    },
  }));

  assert.equal(statusOf(report.stages, 'firebase-config'), 'FAILED');
  assert.equal(statusOf(report.stages, 'vapid-key'), 'FAILED');
  assert.ok(codes(report.causes).includes('firebase-config-missing'));
  const cause = report.causes.find(item => item.code === 'firebase-config-missing');
  assert.equal(cause?.confidence, 'confirmed');
  assert.equal(cause?.area, 'config');
  assert.ok((cause?.evidence ?? []).join(' ').includes('VITE_FIREBASE_API_KEY'));
  assert.equal(report.verdict, 'FAIL');
});

test('غياب مفتاح VAPID يُصنَّف سبباً مستقلاً عن إعدادات Firebase', async () => {
  const report = await runCheck(snapshotWith({
    firebase: {
      configured: true,
      missingKeys: [],
      hasVapidKey: false,
      sdkLoaded: false,
      supported: null,
      token: { ok: false, length: 0, plausible: false, error: 'مفتاح VAPID العام غير مضبوط.' },
    },
  }));

  assert.equal(statusOf(report.stages, 'vapid-key'), 'FAILED');
  assert.equal(statusOf(report.stages, 'firebase-config'), 'SUCCESS');
  assert.ok(codes(report.causes).includes('vapid-key-missing'));
});

test('رفض إذن الإشعارات يُصنَّف قبل أي كلام عن Firebase', async () => {
  const report = await runCheck(snapshotWith({ permission: 'denied' }));

  assert.equal(statusOf(report.stages, 'permission'), 'FAILED');
  const cause = report.causes.find(item => item.code === 'notification-permission-denied');
  assert.equal(cause?.confidence, 'confirmed');
  assert.equal(cause?.fixScope, 'user-action');
});

test('غياب عامل الخدمة يُصنَّف في عامله ولا يُخفى بنجاح Firebase', async () => {
  const report = await runCheck(snapshotWith({
    serviceWorker: {
      supported: true,
      registrations: [],
      messagingWorkerRegistered: false,
      activeScope: '',
      messagingWorkerSource: null,
      pingOk: false,
      pingDetail: 'لا عامل.',
    },
  }));

  assert.equal(statusOf(report.stages, 'service-worker'), 'FAILED');
  assert.ok(codes(report.causes).includes('service-worker-missing'));
  const cause = report.causes.find(item => item.code === 'service-worker-missing');
  assert.equal(cause?.file, 'public/firebase-messaging-sw.js');
});

test('فشل إصدار رمز FCM يُصنَّف بمرحلته وبرسالة Firebase المنقّاة', async () => {
  const report = await runCheck(snapshotWith({
    firebase: {
      configured: true,
      missingKeys: [],
      hasVapidKey: true,
      sdkLoaded: true,
      supported: true,
      token: { ok: false, length: 0, plausible: false, error: 'FirebaseError: permission blocked' },
    },
  }));

  assert.equal(statusOf(report.stages, 'fcm-token'), 'FAILED');
  const cause = report.causes.find(item => item.code === 'fcm-token-failed');
  assert.equal(cause?.area, 'firebase');
  assert.ok((cause?.evidence ?? []).join(' ').includes('permission blocked'));
});

test('غياب الجهاز النشط يُصنَّف في Supabase لا في Firebase', async () => {
  const report = await runCheck(snapshotWith({
    devices: {
      supported: true,
      detail: 'قراءة صفر صفوف.',
      rows: [],
      activeCount: 0,
      duplicateInstallations: 0,
      currentInstallationRegistered: false,
    },
  }));

  assert.equal(statusOf(report.stages, 'device-registration'), 'FAILED');
  const cause = report.causes.find(item => item.code === 'no-active-devices');
  assert.equal(cause?.area, 'supabase');
  assert.equal(cause?.confidence, 'confirmed');
});

test('تثبيت غير مسجّل مع وجود أجهزة أخرى يُصنَّف بسبب مختلف', async () => {
  const report = await runCheck(snapshotWith({
    devices: {
      supported: true,
      detail: 'قراءة صف',
      rows: [{
        id: 'row-9',
        platform: 'ios',
        provider: 'fcm',
        installationIdPrefix: '••••1111',
        deviceName: 'iPhone',
        lastSeenAt: '2026-11-28T12:00:00.000Z',
        revokedAt: null,
        createdAt: '2026-11-20T12:00:00.000Z',
      }],
      activeCount: 1,
      duplicateInstallations: 0,
      currentInstallationRegistered: false,
    },
  }));

  assert.ok(codes(report.causes).includes('installation-not-registered'));
  assert.ok(!codes(report.causes).includes('no-active-devices'));
});

test('تكرار تسجيل التثبيت نفسه تحذير لا فشل', async () => {
  const report = await runCheck(snapshotWith({
    devices: { ...baseSnapshot().devices, duplicateInstallations: 2 },
  }));

  assert.equal(statusOf(report.stages, 'device-duplicates'), 'WARNING');
  assert.ok(codes(report.causes).includes('duplicate-device-registration'));
  assert.notEqual(report.verdict, 'FAIL');
});

test('توقف الجدولة وتراكم المهام يُصنَّفان في الخادم', async () => {
  const report = await runCheck(snapshotWith({
    outbox: {
      supported: true,
      detail: 'قراءة عبر دالة الأداة.',
      counts: { pending: 3, processing: 0, sent: 0, failed: 0 },
      recent: [{
        id: 'task-2',
        eventType: 'notification',
        status: 'pending',
        attempts: 0,
        createdAt: '2026-11-28T12:00:00.000Z',
        availableAt: '2026-11-28T12:00:00.000Z',
        sentAt: null,
        lastError: '',
        deliveryCount: 0,
        sentDeliveries: 0,
      }],
      cron: { available: true, detail: 'مهمة معرّفة.', lastRun: null },
    },
  }));

  assert.equal(statusOf(report.stages, 'cron'), 'WARNING');
  assert.equal(statusOf(report.stages, 'outbox-states'), 'WARNING');
  assert.ok(codes(report.causes).includes('cron-not-running'));
  assert.ok(codes(report.causes).includes('outbox-pending-stuck'));
});

test('فشل إنشاء المهمة يُصنَّف في outbox-task', async () => {
  const report = await runNotificationDiagnostics({
    mode: 'push-test',
    adapters: adaptersFor(baseSnapshot(), {
      sendPush: async () => ({
        attempted: true,
        ok: false,
        unsupported: false,
        detail: 'رفض الخادم الطلب.',
        taskId: null,
        taskStatus: null,
        deliveryCount: 0,
        error: 'HTTP 500',
      }),
    }),
  });

  assert.equal(statusOf(report.stages, 'outbox-task'), 'FAILED');
  assert.equal(statusOf(report.stages, 'outbox-stored'), 'NOT_TESTED');
  assert.equal(statusOf(report.stages, 'push-received'), 'NOT_TESTED');
});

test('دالة الاختبار غير المنشورة تُعلن UNSUPPORTED لا نجاحاً', async () => {
  const report = await runNotificationDiagnostics({
    mode: 'push-test',
    adapters: adaptersFor(baseSnapshot(), {
      sendPush: async () => ({
        attempted: true,
        ok: false,
        unsupported: true,
        detail: 'دالة الاختبار غير منشورة.',
        taskId: null,
        taskStatus: null,
        deliveryCount: 0,
        error: '',
      }),
    }),
  });

  assert.equal(statusOf(report.stages, 'outbox-task'), 'UNSUPPORTED');
  assert.ok(codes(report.causes).includes('push-test-not-available'));
});

test('رفض Firebase يُصنَّف في firebase-response بالدليل', async () => {
  const report = await runNotificationDiagnostics({
    mode: 'push-test',
    adapters: adaptersFor(baseSnapshot(), {
      sendPush: async () => ({
        attempted: true,
        ok: true,
        unsupported: false,
        detail: 'أُنشئت المهمة.',
        taskId: 'task-3',
        taskStatus: 'failed',
        deliveryCount: 1,
        error: 'UNREGISTERED',
      }),
    }),
  });

  assert.equal(statusOf(report.stages, 'firebase-request'), 'FAILED');
  assert.equal(statusOf(report.stages, 'firebase-response'), 'FAILED');
  assert.ok(codes(report.causes).includes('firebase-rejected'));
  assert.ok((report.causes.find(item => item.code === 'firebase-rejected')?.evidence ?? []).join(' ').includes('UNREGISTERED'));
});

test('قبول Firebase بلا دليل وصول لا يُعتبر نجاحاً', async () => {
  const report = await runNotificationDiagnostics({
    mode: 'push-test',
    adapters: adaptersFor(baseSnapshot(), {
      sendPush: async () => ({
        attempted: true,
        ok: true,
        unsupported: false,
        detail: 'أُنشئت المهمة.',
        taskId: 'task-4',
        taskStatus: 'sent',
        deliveryCount: 1,
        error: '',
      }),
      readWorkerEvents: async () => [],
    }),
  });

  assert.equal(statusOf(report.stages, 'firebase-response'), 'SUCCESS');
  assert.equal(statusOf(report.stages, 'push-received'), 'WAITING_FOR_DEVICE');
  assert.equal(statusOf(report.stages, 'notification-shown'), 'NOT_TESTED');
  assert.ok(codes(report.causes).includes('push-not-confirmed'));
  assert.equal(report.verdict, 'INCONCLUSIVE');
});

test('وصول Push مع فشل العرض يُصنَّف في العرض لا في الوصول', async () => {
  const events: SwEvent[] = [
    { diagnosticId: 'diag-1', stage: 'push_received', at: FIXED_NOW, detail: 'وصل الحدث.', tag: 'aani-tag' },
    { diagnosticId: 'diag-1', stage: 'notification_show_failed', at: FIXED_NOW + 10, detail: 'فشل showNotification.', tag: 'aani-tag' },
  ];
  const report = await runNotificationDiagnostics({
    mode: 'push-test',
    adapters: adaptersFor(baseSnapshot(), {
      sendPush: async () => ({
        attempted: true,
        ok: true,
        unsupported: false,
        detail: 'أُنشئت المهمة.',
        taskId: 'task-5',
        taskStatus: 'sent',
        deliveryCount: 1,
        error: '',
      }),
      readWorkerEvents: async () => events,
    }),
  });

  assert.equal(statusOf(report.stages, 'push-received'), 'SUCCESS');
  assert.equal(statusOf(report.stages, 'notification-shown'), 'FAILED');
  assert.ok(codes(report.causes).includes('show-notification-failed'));
  assert.ok(!codes(report.causes).includes('push-not-confirmed'));
});

test('نجاح العرض يُسجَّل، وغياب الضغط يبقى غير مختبر', async () => {
  const events: SwEvent[] = [
    { diagnosticId: 'diag-2', stage: 'push_received', at: FIXED_NOW, detail: 'وصل الحدث.', tag: 'aani-tag' },
    { diagnosticId: 'diag-2', stage: 'notification_shown', at: FIXED_NOW + 5, detail: 'نُفّذ العرض.', tag: 'aani-tag' },
  ];
  const report = await runNotificationDiagnostics({
    mode: 'push-test',
    adapters: adaptersFor(baseSnapshot(), {
      sendPush: async () => ({
        attempted: true,
        ok: true,
        unsupported: false,
        detail: 'أُنشئت المهمة.',
        taskId: 'task-6',
        taskStatus: 'sent',
        deliveryCount: 1,
        error: '',
      }),
      readWorkerEvents: async () => events,
    }),
  });

  assert.equal(statusOf(report.stages, 'notification-shown'), 'SUCCESS');
  assert.equal(statusOf(report.stages, 'notification-clicked'), 'NOT_TESTED');
  assert.ok(codes(report.causes).includes('click-not-confirmed'));
});

test('الضغط على الإشعار يُثبت فتح المسار', async () => {
  const events: SwEvent[] = [
    { diagnosticId: 'diag-3', stage: 'push_received', at: FIXED_NOW, detail: 'وصل.', tag: 'aani-tag' },
    { diagnosticId: 'diag-3', stage: 'notification_shown', at: FIXED_NOW + 5, detail: 'عُرض.', tag: 'aani-tag' },
    { diagnosticId: 'diag-3', stage: 'notification_clicked', at: FIXED_NOW + 60, detail: 'ضُغط وفُتح.', tag: 'aani-tag' },
  ];
  const report = await runNotificationDiagnostics({
    mode: 'push-test',
    adapters: adaptersFor(baseSnapshot(), {
      sendPush: async () => ({
        attempted: true,
        ok: true,
        unsupported: false,
        detail: 'أُنشئت المهمة.',
        taskId: 'task-7',
        taskStatus: 'sent',
        deliveryCount: 1,
        error: '',
      }),
      readWorkerEvents: async () => events,
    }),
  });

  assert.equal(statusOf(report.stages, 'notification-clicked'), 'SUCCESS');
  assert.ok(!codes(report.causes).includes('click-not-confirmed'));
});

test('اختبار العرض المحلي لا يُعلن وصول Push', async () => {
  const report = await runNotificationDiagnostics({
    mode: 'display-test',
    adapters: adaptersFor(baseSnapshot(), {
      runDisplayTest: async () => ({ ok: true, detail: 'عرض محلي نُفِّذ.' }),
      readWorkerEvents: async () => [
        { diagnosticId: 'diag-4', stage: 'notification_shown', at: FIXED_NOW, detail: 'عرض محلي.', tag: 'aani-diag-diag-4' },
      ],
    }),
  });

  assert.equal(statusOf(report.stages, 'push-received'), 'NOT_TESTED');
  assert.equal(statusOf(report.stages, 'notification-shown'), 'SUCCESS');
  assert.equal(stageOf(report.stages, 'firebase-response')?.status, 'NOT_TESTED');
});

test('iOS غير مثبت: Push غير قابل للاختبار لا فاشل بلا سبب', async () => {
  const report = await runCheck(snapshotWith({
    platform: { platform: 'ios', os: 'iOS/iPadOS 17.5', browser: 'Safari (WebKit)', pwaInstalled: false, displayMode: 'browser' },
  }));

  assert.equal(statusOf(report.stages, 'pwa-install'), 'FAILED');
  assert.ok(codes(report.causes).includes('ios-not-installed'));
  assert.equal(report.causes.find(item => item.code === 'ios-not-installed')?.fixScope, 'user-action');
});

test('المرحلة لا تُكرَّر في التقرير، والساعة والنتيجة متسقتان', async () => {
  const journey = {
    diagnosticId: 'diag-5',
    requestedAt: '2026-11-28T12:00:00.000Z',
    send: {
      attempted: true,
      ok: false,
      unsupported: true,
      detail: 'غير منشورة.',
      taskId: null,
      taskStatus: null,
      deliveryCount: 0,
      error: '',
    },
    events: [
      { diagnosticId: 'diag-5', stage: 'push_received' as const, at: FIXED_NOW, detail: 'وصل.', tag: 'a' },
      { diagnosticId: 'diag-5', stage: 'push_received' as const, at: FIXED_NOW + 1, detail: 'وصل ثانياً.', tag: 'a' },
    ],
    waitedMs: 0,
    displayTest: { attempted: false, ok: false, detail: '—' },
  };
  const stages = journeyStages(journey, baseSnapshot());
  const ids = stages.map(stage => stage.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(stages.length, 10);
});

test('منع تكرار التشخيص: السجل يحتفظ بتشغيل واحد لكل معرّف ويقصّ القديم', () => {
  const memory: JsonStorage & { value: string | null } = {
    value: null,
    getItem() {
      return this.value;
    },
    setItem(_key: string, value: string) {
      this.value = value;
    },
    removeItem() {
      this.value = null;
    },
  };

  const entry = {
    id: 'nd-1',
    startedAt: new Date(FIXED_NOW).toISOString(),
    verdict: 'FAIL' as const,
    durationMs: 1200,
    diagnosticId: 'diag-1',
    firstFailure: 'permission' as StageId,
    causeCodes: ['notification-permission-denied'],
  };

  appendHistory(entry, memory, FIXED_NOW);
  appendHistory(entry, memory, FIXED_NOW);
  const history = readHistory(memory, FIXED_NOW);
  assert.equal(history.length, 1);

  const old = { ...entry, id: 'nd-old', startedAt: '2020-01-01T00:00:00.000Z' };
  const pruned = pruneHistory([old, entry], FIXED_NOW);
  assert.equal(pruned.length, 1);
  assert.equal(pruned[0].id, 'nd-1');
});

test('عزل صلاحيات التقارير: لا قراءة مركزية بلا مسؤول مثبت', () => {
  assert.equal(canReadCentralReports({ signedIn: true, adminVerified: true }), true);
  assert.equal(canReadCentralReports({ signedIn: true, adminVerified: false }), false);
  assert.equal(canReadCentralReports({ signedIn: false, adminVerified: true }), false);
});

test('التعطيل: العلم بلا قيمة يعني صفر أثر على التطبيق', () => {
  assert.equal(isNotificationDiagnosticsEnabled(undefined), false);
  assert.equal(isNotificationDiagnosticsEnabled(''), false);
  assert.equal(isNotificationDiagnosticsEnabled('false'), false);
  assert.equal(isNotificationDiagnosticsEnabled('true'), true);

  // الحالات المطلوبة كلها تُقيَّم؛ والنتيجة النهائية تتبع أسوأ حالة.
  const failed: StageResult[] = [{ id: 'permission', status: 'FAILED', detail: '', evidence: [], at: null }];
  assert.equal(resolveVerdict(failed), 'FAIL');
  const unsupported: StageResult[] = [{ id: 'outbox-access', status: 'UNSUPPORTED', detail: '', evidence: [], at: null }];
  assert.equal(resolveVerdict(unsupported), 'INCONCLUSIVE');
  const ok: StageResult[] = [
    { id: 'permission', status: 'SUCCESS', detail: '', evidence: [], at: null },
    { id: 'device-duplicates', status: 'WARNING', detail: '', evidence: [], at: null },
  ];
  assert.equal(resolveVerdict(ok), 'PASS');
  const broken = locateBreakpoint([
    { id: 'permission', status: 'SUCCESS', detail: '', evidence: [], at: null },
    { id: 'firebase-config', status: 'FAILED', detail: '', evidence: [], at: null },
    { id: 'fcm-token', status: 'NOT_TESTED', detail: '', evidence: [], at: null },
  ]);
  assert.equal(broken.lastSuccess, 'permission');
  assert.equal(broken.firstFailure, 'firebase-config');
});

test('لا أسرار في تقرير النسخ: الرموز والمفاتيح تُحذف', () => {
  const token = 'fZ9x'.repeat(40);
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXZhbHVl';
  const scrubbed = scrubSecrets(`الرمز ${token} والتوكن ${jwt} وBearer abcdefghijklmnopqrstuvwx`);
  assert.ok(!scrubbed.includes(token.slice(0, 40)));
  assert.ok(!scrubbed.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.ok(scrubbed.includes('[محذوف]'));
});

test('عامل الخدمة: جسر التشخيص محروس ولا يغيّر الإشعار العادي', () => {
  const source = readFileSync(join(APP_DIR, 'public', 'firebase-messaging-sw.js'), 'utf8');
  // الإشعار العادي كما هو: أيقونة معلنة، وسم، منع تكرار، وحارس تكرار.
  assert.ok(/icon:\s*'[^']+'/.test(source), 'الإشعار يعلن أيقونة');
  assert.ok(source.includes('renotify: false'), 'منع التكرار يبقى');
  assert.ok(source.includes('takeOnce'), 'حارس التكرار يبقى');
  assert.ok(source.includes('const shown = self.registration.showNotification'), 'النداء يعيد وعد العرض نفسه');
  // الجسر يُسجّل فقط لإشعار اختباري، وكل كتابة محروسة بالمعرّف.
  const inspection = inspectWorkerSource(source);
  assert.deepEqual(inspection.missing, [], 'ملف العامل يحمل علامات التشخيص');
  assert.ok(!source.includes('if (!diagnosticId) return shown;'), 'لا عودة قبل تأكيد الحجز ولو بلا diag_id');
  assert.ok(source.includes('const receivedRecorded = diagnosticId'), 'حفظ الاستقبال محروس بالمعرّف');
  assert.ok(source.includes('const clickedRecorded = diagnosticId'), 'حفظ الضغط محروس بالمعرّف');
  // الحجز الدائم ثنائي المرحلة: تأكيد بعد النجاح وتحرير بعد الفشل، وبمعرّف محاولة.
  assert.ok(source.includes('const confirmed = shown.then('), 'التأكيد مرتبط بوعد العرض');
  assert.ok(source.includes('confirmPersistentEvent(tag, attempt)'), 'التأكيد بعد نجاح العرض');
  assert.ok(source.includes('releasePersistentEvent(tag, attempt)'), 'التحرير بعد فشل العرض');
  assert.ok(source.includes('const attempt = await takeOncePersistent(tag);'), 'الحجز الذرّي يعيد المحاولة');
});

test('الأداة تُسلَّم مع توثيق حذف وملف SQL معزول', () => {
  assert.ok(existsSync(join(MODULE_DIR, 'REMOVAL.md')), 'REMOVAL.md مفقود');
  const sqlPath = join(MODULE_DIR, 'sql', 'notification_diagnostics.sql');
  assert.ok(existsSync(sqlPath), 'ملف SQL الخاص بالأداة مفقود');
  const sql = readFileSync(sqlPath, 'utf8');
  assert.ok(sql.includes('notification_diagnostic_runs'));
  assert.ok(sql.includes('notification_diagnostic_events'));
  assert.ok(!/drop table if exists public\.(device_tokens|notification_outbox|notification_outbox_deliveries)/i.test(sql));
});

test('المجمع يُنتج مرحلة لكل فحص محلي بلا استثناء', () => {
  const stages = collectLocalStages(baseSnapshot(), FIXED_NOW);
  const ids = stages.map(stage => stage.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(stages.filter(stage => stage.status === 'SUCCESS').length > 0, true);
  // لا مرحلة ناجحة بلا تفصيل: كل مرحلة تحمل شرحاً.
  assert.ok(stages.every(stage => stage.detail.length > 0));
});

test('المصنّف لا يُخرج سبباً واحداً عاماً عند وجود أدلة مختلفة', () => {
  const snapshot = snapshotWith({ permission: 'denied', devices: { ...baseSnapshot().devices, activeCount: 0, rows: [] } });
  const stages = collectLocalStages(snapshot, FIXED_NOW);
  const causes = classifyCauses(snapshot, stages);
  assert.ok(codes(causes).includes('notification-permission-denied'));
  assert.ok(codes(causes).includes('no-active-devices'));
  assert.ok(causes.every(cause => cause.evidence.length > 0 || cause.stage !== null));
});


test('التخزين المركزي يربط التقرير بمعرّف المستخدم الموثق بلا أسرار', () => {
  const report = {
    id: 'nd-9',
    diagnosticId: 'diag-9',
    verdict: 'PASS',
    durationMs: 12,
    startedAt: '2026-11-28T12:00:00.000Z',
    finishedAt: '2026-11-28T12:00:01.000Z',
    platform: { platform: 'web' },
    notes: [],
  } as unknown as DiagnosticReport;

  const row = buildRunInsertRow(report, 'user-1');
  assert.equal(row.user_id, 'user-1');
  const json = JSON.stringify(row);
  assert.ok(!/"(token|private_key|service_account|access_token)"\s*:/i.test(json), 'لا حقول أسرار في صف التشغيل');
});

test('رفض RLS يُصنَّف رفض صلاحية لا «جدول مفقود»', () => {
  assert.equal(isPermissionError({ code: '42501', message: 'new row violates row-level security policy' }), true);
  assert.equal(isPermissionError({ code: '403', message: 'permission denied' }), true);
  assert.equal(isPermissionError({ code: 'PGRST205', message: 'Could not find the table' }), false);
  assert.equal(isPermissionError(null), false);
});

test('وضع الفحص لا يرسل إشعاراً ولا يجرّب العرض ولا يقرأ أحداثاً', async () => {
  let sendCalls = 0;
  let displayCalls = 0;
  let eventReads = 0;
  const report = await runNotificationDiagnostics({
    mode: 'check',
    adapters: adaptersFor(baseSnapshot(), {
      sendPush: async () => {
        sendCalls += 1;
        return {
          attempted: true, ok: false, unsupported: false, detail: 'لا إرسال', taskId: null,
          taskStatus: null, deliveryCount: 0, error: '',
        };
      },
      runDisplayTest: async () => {
        displayCalls += 1;
        return { ok: false, detail: 'لا اختبار' };
      },
      readWorkerEvents: async () => {
        eventReads += 1;
        return [];
      },
    }),
  });

  assert.equal(sendCalls, 0);
  assert.equal(displayCalls, 0);
  assert.equal(eventReads, 0);
  assert.equal(report.journey, null);
});

test('اختبار مباشر: لا Outbox، وقبول Firebase لا يثبت الاستقبال', async () => {
  const report = await runNotificationDiagnostics({
    mode: 'push-test',
    adapters: adaptersFor(baseSnapshot(), {
      sendPush: async () => ({
        attempted: true,
        ok: true,
        unsupported: false,
        mode: 'direct',
        deviceConfirmed: true,
        detail: 'أُرسل مباشرة إلى الجهاز المصرح به.',
        taskId: 'projects/ani/messages/1',
        taskStatus: 'sent',
        deliveryCount: 1,
        error: '',
      }),
      readWorkerEvents: async () => [],
    }),
  });

  assert.equal(statusOf(report.stages, 'outbox-task'), 'NOT_TESTED');
  assert.equal(statusOf(report.stages, 'firebase-response'), 'SUCCESS');
  assert.equal(statusOf(report.stages, 'push-received'), 'WAITING_FOR_DEVICE');
  assert.equal(report.journey?.send.deviceConfirmed, true);
});

test('جسر عامل الخدمة: diag_id داخل بيانات الإشعار والكتابة تُنتظر', () => {
  const source = readFileSync(join(APP_DIR, 'public', 'firebase-messaging-sw.js'), 'utf8');
  assert.ok(source.includes('diag_id: diagnosticId'), 'diag_id محفوظ داخل data الإشعار');
  assert.ok(source.includes('/admin/notification-diagnostics?diag='), 'رابط التقرير محفوظ في الإشعار');
  assert.ok(
    source.includes('return Promise.all([receivedRecorded, shown, confirmed, recorded])'),
    'حفظ الاستقبال والعرض وتأكيد الحجز (أو تحريره) يُنتظر',
  );
  assert.ok(!source.includes('if (!diagnosticId) return shown;'), 'لا ينهي المعالج قبل تأكيد الحجز ولو بلا diag_id');
  assert.ok(source.includes('clickedRecorded'), 'حفظ الضغط يُنتظر مع فتح المسار');
  assert.ok(source.includes("stage: 'notification_clicked'"), 'حدث الضغط مسجّل');
});

test('تعطيل العلم لا يحمّل وحدة الأداة إطلاقاً', () => {
  const source = readFileSync(join(APP_DIR, 'src', 'App.tsx'), 'utf8');
  assert.ok(source.includes('const enabled = isNotificationDiagnosticsRouteEnabled();'), 'المسار يقرأ العلم أولاً');
  assert.ok(source.includes('if (!enabled) return undefined;'), 'لا تحميل للوحدة عند التعطيل');
  assert.ok(source.includes('if (!enabled) return null;'), 'لا عرض عند التعطيل');
  assert.equal(readDiagnosticsFlag(), false, 'العلم معطّل افتراضياً في هذه البيئة');
});


const REPO_DIR = join(APP_DIR, '..', '..');
const EDGE_FILE = join(MODULE_DIR, 'edge', 'notification-diagnostics-test.ts');

test('Dockerfile يمرّر علم الأداة إلى بناء Vite بقيمة افتراضية false', () => {
  const dockerfile = readFileSync(join(REPO_DIR, 'Dockerfile'), 'utf8');
  assert.ok(dockerfile.includes('ARG VITE_AANI_NOTIFICATION_DIAGNOSTICS=false'), 'الافتراضي false');
  const passThrough = 'VITE_AANI_NOTIFICATION_DIAGNOSTICS=$VITE_AANI_NOTIFICATION_DIAGNOSTICS';
  assert.ok(dockerfile.includes(passThrough), 'القيمة تصل إلى بيئة البناء');
  assert.ok(
    dockerfile.indexOf(passThrough) < dockerfile.indexOf('pnpm --filter @workspace/aani-social run build'),
    'التمرير قبل أمر البناء الفعلي',
  );
  assert.ok(!dockerfile.includes('VITE_AANI_NOTIFICATION_DIAGNOSTICS=true'), 'لا تفعيل مضمّن في الصورة');
  for (const kept of [
    'VITE_SUPABASE_URL',
    'VITE_SUPABASE_PUBLISHABLE_KEY',
    'VITE_IMAGEKIT_SIGNED_URLS',
    'VITE_TURNSTILE_SITE_KEY',
    'VITE_AUTH_ALLOWED_ORIGINS',
  ]) {
    assert.ok(dockerfile.includes(kept), `إعداد بناء قائم باقٍ: ${kept}`);
  }
});

test('render.yaml يعرّف العلم false ويحفظ إعدادات الخدمة الحالية', () => {
  const render = readFileSync(join(REPO_DIR, 'render.yaml'), 'utf8');
  assert.match(render, /-\s*key:\s*VITE_AANI_NOTIFICATION_DIAGNOSTICS\s*\n\s*value:\s*false/);
  assert.ok(!/VITE_AANI_NOTIFICATION_DIAGNOSTICS\s*\n\s*value:\s*true/.test(render), 'لا تفعيل في إعداد النشر');
  for (const kept of [
    'dockerfilePath: ./Dockerfile',
    'healthCheckPath: /api/health',
    'VITE_TURNSTILE_SITE_KEY',
    'VITE_AUTH_ALLOWED_ORIGINS',
    'SUPABASE_SERVICE_ROLE_KEY',
    'IMAGEKIT_PRIVATE_KEY',
  ]) {
    assert.ok(render.includes(kept), `إعداد خدمة قائم باقٍ: ${kept}`);
  }
});

test('دالة الاختبار الاختيارية: ترويسة التفويض مع apikey داخل الخادم وحده', () => {
  const edge = readFileSync(EDGE_FILE, 'utf8');
  assert.ok(edge.includes('apikey: apiKey'), 'apikey باقية');
  assert.ok(edge.includes('authorization: `Bearer ${apiKey}`'), 'Authorization: Bearer مع مفتاح الخدمة');
  assert.ok(edge.includes("Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')"), 'مفتاح الخدمة من بيئة الخادم');
  assert.ok(edge.includes("'/auth/v1/user'"), 'جلسة المستخدم تُتحقق أولاً');
  assert.ok(edge.includes('aani_notification_diagnostics_is_admin'), 'صلاحية المسؤول تُتحقق قبل الإرسال');
  assert.ok(edge.includes('the device does not belong to this account'), 'جهاز حساب آخر مرفوض');
});

test('لا مفتاح خدمة ولا سر في ملفات الواجهة ولا في مخرجات البناء', () => {
  const clientFiles = readdirSync(MODULE_DIR, { recursive: true })
    .map(entry => String(entry))
    .filter(name => /\.(ts|tsx)$/.test(name))
    .filter(name => !name.includes('edge') && !name.endsWith('.test.ts'));
  assert.ok(clientFiles.length > 10, 'قُرئت ملفات الوحدة');

  for (const name of clientFiles) {
    const text = readFileSync(join(MODULE_DIR, name), 'utf8');
    assert.ok(!text.includes('SUPABASE_SERVICE_ROLE_KEY'), `${name}: لا مفتاح خدمة في الواجهة`);
    assert.ok(!text.includes('FIREBASE_SERVICE_ACCOUNT'), `${name}: لا حساب خدمة في الواجهة`);
    assert.ok(!/\bsb_secret_[A-Za-z0-9]{20,}/.test(text), `${name}: لا مفتاح سري`);
    assert.ok(!text.includes('-----BEGIN PRIVATE KEY-----'), `${name}: لا مفتاح خاص`);
  }

  const assetsDir = join(APP_DIR, 'dist', 'public', 'assets');
  if (!existsSync(assetsDir)) return;
  for (const asset of readdirSync(assetsDir)) {
    if (!asset.endsWith('.js')) continue;
    const text = readFileSync(join(assetsDir, asset), 'utf8');
    assert.ok(!text.includes('SUPABASE_SERVICE_ROLE_KEY'), `${asset}: بناء الواجهة بلا مفتاح خدمة`);
    assert.ok(!/\bsb_secret_[A-Za-z0-9]{20,}/.test(text), `${asset}: بناء الواجهة بلا مفتاح سري`);
  }
});


// يُسجَّل آخر الملف عمداً: يعمل بعد كل الاختبارات ويطبع ملخّص الفشل في نهاية
// سجل CI (تسمية كل اختبار فاشل ورسالته) بلا إخفاء أي فشل أصلي.
nodeTest('ملخّص فشل اختبارات أداة التشخيص', () => {
  assert.equal(failures.length, 0, failures.join('\n'));
});
