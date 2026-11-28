import { supabase } from '@/lib/supabase';
import { DEVICE_INSTALLATION_STORAGE_KEY } from '@/lib/deviceTokens';
import { DIAGNOSTICS_TEST_FUNCTION } from './diagnostics.config';
import { probeFirebaseMessaging, readFirebaseClientConfig } from './diagnostics.firebase';
import {
  describeBrowser,
  describeOs,
  detectPlatform,
  readCapabilities,
  readPermissionState,
} from './diagnostics.permissions';
import { maskIdentifier, safeErrorMessage } from './diagnostics.security';
import { requestWorkerDisplayTest, readServiceWorkerSnapshot } from './diagnostics.service-worker';
import { appendHistory, pruneSwEvents, readSwEvents } from './diagnostics.storage';
import { persistReport, readDeviceSnapshot, readOutboxSnapshot } from './diagnostics.supabase';
import { toHistoryEntry } from './diagnostics.report';
import type {
  DiagnosticAdapters,
  DiagnosticReport,
  FirebaseSnapshot,
  PlatformInfo,
  PushSendResult,
  Snapshot,
} from './diagnostics.types';

/**
 * التكاملات الحقيقية مع المتصفح وFirebase وSupabase.
 *
 * هذه هي الطبقة الوحيدة التي تلمس بيئة التشغيل؛ المحرك والمصنّف والتقارير
 * تتلقى نتائجها كبيانات، فيمكن اختبارها كلها بلا متصفح.
 *
 * كل دالة هنا محمية: الفشل يُعاد كحالة، ولا يُرمى استثناء إلى التطبيق.
 */

function readInstallationId(): string {
  try {
    if (typeof window === 'undefined') return '';
    const value = window.localStorage.getItem(DEVICE_INSTALLATION_STORAGE_KEY);
    return typeof value === 'string' ? value.trim() : '';
  } catch {
    return '';
  }
}

function readInstallationIdPrefix(): string {
  return maskIdentifier(readInstallationId());
}

function readPlatformInfo(): PlatformInfo {
  const userAgent = typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
    ? navigator.userAgent.slice(0, 180)
    : '';
  const maxTouchPoints = typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number'
    ? navigator.maxTouchPoints
    : 0;
  const platform = detectPlatform(userAgent, maxTouchPoints);
  const browser = describeBrowser(userAgent, platform);
  const standaloneByNavigator = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { standalone?: unknown }).standalone === true
    : false;
  const standaloneByMedia = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(display-mode: standalone)').matches
    : false;
  const pwaInstalled = standaloneByNavigator || standaloneByMedia;
  return {
    platform,
    os: describeOs(userAgent, platform),
    browser: browser.name,
    browserVersion: browser.version,
    pwaInstalled,
    displayMode: pwaInstalled ? 'standalone' : 'browser',
    secureContext: typeof window !== 'undefined' && window.isSecureContext === true,
    maxTouchPoints,
    language: typeof navigator !== 'undefined' && typeof navigator.language === 'string' ? navigator.language : '',
    userAgent,
  };
}

async function findMessagingRegistration(): Promise<ServiceWorkerRegistration | null> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
    const registrations = await navigator.serviceWorker.getRegistrations();
    return registrations.find(registration => {
      const url = registration.active?.scriptURL || registration.waiting?.scriptURL || registration.installing?.scriptURL || '';
      return url.includes('/firebase-messaging-sw.js');
    }) ?? null;
  } catch {
    return null;
  }
}

async function readSnapshot(): Promise<Snapshot> {
  const platform = readPlatformInfo();
  const permission = readPermissionState(
    typeof Notification !== 'undefined' ? Notification.permission : undefined,
  );
  const serviceWorker = await readServiceWorkerSnapshot();
  const capabilities = readCapabilities({
    hasNotificationApi: typeof window !== 'undefined' && 'Notification' in window,
    hasServiceWorker: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    hasPushManager: typeof window !== 'undefined' && 'PushManager' in window,
    hasIndexedDb: typeof indexedDB !== 'undefined',
    firebaseMessagingSupport: null,
  });

  const registration = await findMessagingRegistration();
  const config = readFirebaseClientConfig();
  // لا يُطلب رمز FCM إلا بشرطيه الفعليين: إذن ممنوح وعامل خدمة مسجّل.
  const firebase: FirebaseSnapshot = permission === 'granted' && registration
    ? await probeFirebaseMessaging({ config, registration })
    : {
      configured: Boolean(config.apiKey && config.projectId && config.messagingSenderId && config.appId && config.vapidKey),
      missingKeys: [],
      projectId: config.projectId,
      hasVapidKey: Boolean(config.vapidKey),
      sdkLoaded: false,
      supported: null,
      token: { ok: false, length: 0, plausible: false, error: 'لم يُجرَّب: الإذن أو عامل الخدمة غير جاهز.' },
    };
  capabilities.firebaseMessagingSupport = firebase.supported;

  let signedIn = false;
  let userId = '';
  try {
    const session = await supabase.auth.getUser();
    signedIn = Boolean(session.data.user?.id);
    userId = session.data.user?.id ?? '';
  } catch {
    signedIn = false;
  }

  const devices = signedIn
    ? await readDeviceSnapshot(userId)
    : { supported: false, detail: 'لا جلسة نشطة: تعذر فحص الأجهزة.', rows: [], activeCount: 0, duplicateInstallations: 0, currentInstallationRegistered: false };
  const outbox = signedIn
    ? await readOutboxSnapshot(userId)
    : { supported: false, detail: 'لا جلسة نشطة: تعذر فحص المهام.', counts: {}, recent: [], cron: { available: false, detail: 'لا جلسة.', lastRun: null } };

  const installationIdPrefix = readInstallationIdPrefix();
  return {
    platform,
    permission,
    capabilities,
    serviceWorker,
    firebase,
    devices: {
      ...devices,
      currentInstallationRegistered: Boolean(installationIdPrefix)
        && devices.rows.some(row => row.installationIdPrefix === installationIdPrefix && !row.revokedAt),
    },
    outbox,
    user: { signedIn, userIdPrefix: maskIdentifier(userId) },
    installationIdPrefix,
  };
}

/** يقرأ رمز الخروج من خطأ دالة Edge غير المنشورة (404). */
function isMissingFunctionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { context?: { status?: unknown }; message?: unknown };
  if (candidate.context && typeof candidate.context === 'object') {
    const status = (candidate.context as { status?: unknown }).status;
    if (status === 404) return true;
  }
  const message = typeof candidate.message === 'string' ? candidate.message : '';
  return /not found|404|failed to send a request/i.test(message);
}

function sendDiagnosticPush(diagnosticId: string): Promise<PushSendResult> {
  return (async (): Promise<PushSendResult> => {
    const empty: PushSendResult = {
      attempted: true,
      ok: false,
      unsupported: false,
      detail: '',
      taskId: null,
      taskStatus: null,
      deliveryCount: 0,
      error: '',
    };
    try {
      const { data, error } = await supabase.functions.invoke(DIAGNOSTICS_TEST_FUNCTION, {
        // installation_id يحدّد جهاز الاختبار المصرح به؛ الدالة تتحقق أن الصف
        // يخصّ المستدعي، ولا ترسل إلى جهاز حساب آخر.
        body: { diagnostic_id: diagnosticId, installation_id: readInstallationId() },
      });
      if (error) {
        const unsupported = isMissingFunctionError(error);
        return {
          ...empty,
          unsupported,
          detail: unsupported
            ? 'دالة الاختبار الخادمية غير منشورة: لا يمكن إنشاء إشعار اختباري حقيقي من الواجهة.'
            : `رفض الخادم طلب الاختبار: ${safeErrorMessage(error)}`,
          error: safeErrorMessage(error),
        };
      }
      const payload = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
      const mode: PushSendResult['mode'] = payload.mode === 'outbox' ? 'outbox' : payload.mode === 'direct' ? 'direct' : 'none';
      const taskId = typeof payload.outbox_id === 'string'
        ? payload.outbox_id
        : typeof payload.provider_message_id === 'string' ? payload.provider_message_id : null;
      const taskStatus = typeof payload.status === 'string' ? payload.status : null;
      const deliveryCount = typeof payload.delivery_count === 'number'
        ? payload.delivery_count
        : payload.carries_diag_id === true ? 1 : 0;
      const deviceConfirmed = payload.device_matched === true;
      const note = typeof payload.note === 'string' ? payload.note : '';
      return {
        ...empty,
        ok: payload.ok === true,
        mode,
        deviceConfirmed,
        detail: payload.ok === true
          ? (note || (mode === 'direct'
            ? 'أرسلت الدالة الاختيارية إشعاراً مباشراً إلى الجهاز المصرح به.'
            : 'أنشأ الخادم مهمة إشعار اختبارية، والعامل لا يمرّر معرّف التشخيص.'))
          : (note || 'لم تُؤكد الدالة إرسال الإشعار.'),
        taskId,
        taskStatus,
        deliveryCount,
        error: payload.ok === true ? '' : (typeof payload.error === 'string' ? payload.error : ''),
      };
    } catch (error) {
      const unsupported = isMissingFunctionError(error);
      return {
        ...empty,
        unsupported,
        detail: unsupported
          ? 'دالة الاختبار الخادمية غير منشورة: لا يمكن إنشاء مهمة إشعار حقيقية من الواجهة.'
          : `تعذر طلب الاختبار: ${safeErrorMessage(error)}`,
        error: safeErrorMessage(error),
      };
    }
  })();
}

/** ينظّف أحداث الاختبار القديمة قبل كل فحص — احتفاظ محدد. */
async function persist(report: DiagnosticReport): Promise<{ stored: 'local' | 'none'; detail: string }> {
  try {
    appendHistory(toHistoryEntry(report));
  } catch {
    /* السجل المحلي اختياري */
  }
  const central = await persistReport(report);
  return { stored: central.stored, detail: central.detail };
}

export function createDefaultAdapters(): DiagnosticAdapters {
  return {
    now: () => Date.now(),
    readSnapshot,
    readWorkerEvents: async diagnosticId => {
      void pruneSwEvents();
      return readSwEvents(diagnosticId);
    },
    runDisplayTest: requestWorkerDisplayTest,
    sendPush: sendDiagnosticPush,
    persist,
  };
}
