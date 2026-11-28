import {
  DIAGNOSTICS_MESSAGE_DISPLAY_TEST,
  DIAGNOSTICS_MESSAGE_PING,
  DIAGNOSTICS_MESSAGE_PONG,
  DIAGNOSTICS_SW_PATH,
  DIAGNOSTICS_TIMINGS,
} from './diagnostics.config';
import { safeErrorMessage } from './diagnostics.security';
import type { ServiceWorkerSnapshot } from './diagnostics.types';

/**
 * فحص عامل الخدمة: التسجيل والنطاق والحالة، وملف firebase-messaging-sw.js
 * كما يُخدَم فعلياً، ثم اختبار حيّ: هل يردّ العامل على رسالة تشخيص؟
 *
 * لا نكتفي بوجود الملف: ملف قديم منشور لا يحتوي جسر التشخيص لا يردّ، وهذا
 * نفسه دليل على أن النسخة المنشورة ليست نسخة المستودع.
 */

type WorkerLike = {
  scriptURL?: string;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

function workerScriptUrl(registration: ServiceWorkerRegistration): string {
  return registration.active?.scriptURL || registration.waiting?.scriptURL || registration.installing?.scriptURL || '';
}

function registrationState(registration: ServiceWorkerRegistration): string {
  if (registration.active) return 'active';
  if (registration.waiting) return 'waiting';
  if (registration.installing) return 'installing';
  return 'inactive';
}

/** يرسل رسالة إلى عامل الخدمة وينتظر ردّه، وبانتهاء المهلة يعيد null. */
export function sendMessageToWorker(
  worker: WorkerLike,
  message: unknown,
  timeoutMs: number,
): Promise<Record<string, unknown> | null> {
  return new Promise(resolve => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (value: Record<string, unknown> | null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(value);
    };
    try {
      if (typeof MessageChannel === 'undefined') {
        finish(null);
        return;
      }
      const channel = new MessageChannel();
      channel.port1.onmessage = event => {
        const data = event.data;
        finish(data && typeof data === 'object' ? (data as Record<string, unknown>) : null);
      };
      timer = setTimeout(() => finish(null), timeoutMs);
      worker.postMessage(message, [channel.port2]);
    } catch {
      finish(null);
    }
  });
}

/**
 * أحداث التشخيص التي يجب أن يحتويها ملف العامل المنشور.
 * لا تُقيَّد بقيمة الأيقونة: تغيير الأيقونة شأن مسار الإشعارات الأساسي،
 * والأداة تفحص ما تعتمد عليه وحدها.
 */
export const SW_SOURCE_MARKERS: Array<{ label: string; needle: string }> = [
  { label: 'منع تكرار الإشعار', needle: 'renotify: false' },
  { label: 'حارس التكرار', needle: 'takeOnce' },
  { label: 'جسر التشخيص', needle: 'aaniDiagnosticEvent' },
];

/** فحص ساكن لملف العامل المنشور: هل يحمل ما يتوقعه المستودع؟ */
export function inspectWorkerSource(source: string | null): { ok: boolean; missing: string[]; present: string[] } {
  if (!source) return { ok: false, missing: SW_SOURCE_MARKERS.map(marker => marker.label), present: [] };
  const missing: string[] = [];
  const present: string[] = [];
  for (const marker of SW_SOURCE_MARKERS) {
    if (source.includes(marker.needle)) present.push(marker.label);
    else missing.push(marker.label);
  }
  return { ok: missing.length === 0, missing, present };
}

export async function readServiceWorkerSnapshot(): Promise<ServiceWorkerSnapshot> {
  const supported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const snapshot: ServiceWorkerSnapshot = {
    supported,
    registrations: [],
    messagingWorkerRegistered: false,
    activeScope: '',
    messagingWorkerSource: null,
    fetchError: '',
    pingOk: null,
    pingDetail: 'لم يُجرَّب الاتصال بعامل الخدمة.',
  };
  if (!supported) return snapshot;

  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    snapshot.registrations = registrations.map(registration => ({
      scope: registration.scope,
      scriptUrl: workerScriptUrl(registration),
      state: registrationState(registration),
      updateViaCache: String(registration.updateViaCache || 'unknown'),
    }));
    const messagingRegistration = registrations.find(registration => workerScriptUrl(registration).includes(DIAGNOSTICS_SW_PATH));
    snapshot.messagingWorkerRegistered = Boolean(messagingRegistration);
    snapshot.activeScope = messagingRegistration ? messagingRegistration.scope : '';
  } catch (error) {
    snapshot.fetchError = `تعذر قراءة التسجيلات: ${safeErrorMessage(error)}`;
  }

  try {
    const response = await fetch(DIAGNOSTICS_SW_PATH, { cache: 'no-store' });
    if (!response.ok) {
      snapshot.fetchError = snapshot.fetchError || `تعذر جلب ملف العامل: HTTP ${response.status}`;
    } else {
      snapshot.messagingWorkerSource = await response.text();
    }
  } catch (error) {
    snapshot.fetchError = snapshot.fetchError || `تعذر جلب ملف العامل: ${safeErrorMessage(error)}`;
  }

  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    const messagingRegistration = registrations.find(registration => workerScriptUrl(registration).includes(DIAGNOSTICS_SW_PATH));
    const worker = messagingRegistration
      ? (messagingRegistration.active || messagingRegistration.waiting || messagingRegistration.installing)
      : null;
    if (!worker) {
      snapshot.pingOk = false;
      snapshot.pingDetail = 'لا عامل خدمة مسجّلاً للمسار المطلوب.';
    } else {
      const reply = await sendMessageToWorker(worker, { type: DIAGNOSTICS_MESSAGE_PING }, DIAGNOSTICS_TIMINGS.pingMs);
      if (reply && reply.type === DIAGNOSTICS_MESSAGE_PONG) {
        snapshot.pingOk = true;
        snapshot.pingDetail = 'ردّ عامل الخدمة على رسالة التشخيص.';
      } else {
        snapshot.pingOk = false;
        snapshot.pingDetail = 'لم يردّ عامل الخدمة: النسخة المنشورة قد لا تحمل جسر التشخيص بعد.';
      }
    }
  } catch (error) {
    snapshot.pingOk = false;
    snapshot.pingDetail = `تعذر اختبار العامل: ${safeErrorMessage(error)}`;
  }

  return snapshot;
}

/**
 * اختبار عرض محلي: يُطلب من عامل الخدمة عرض إشعار اختباري.
 * هذا يفحص showNotification والوسم، ولا يفحص وصول Push من Firebase إطلاقاً.
 */
export async function requestWorkerDisplayTest(diagnosticId: string): Promise<{ ok: boolean; detail: string }> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { ok: false, detail: 'المتصفح لا يدعم عامل الخدمة.' };
  }
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    const messagingRegistration = registrations.find(registration => workerScriptUrl(registration).includes(DIAGNOSTICS_SW_PATH));
    const worker = messagingRegistration
      ? (messagingRegistration.active || messagingRegistration.waiting || messagingRegistration.installing)
      : null;
    if (!worker) return { ok: false, detail: 'لا عامل خدمة مسجّلاً للمسار المطلوب: لا عرض اختباري.' };

    const reply = await sendMessageToWorker(
      worker,
      { type: DIAGNOSTICS_MESSAGE_DISPLAY_TEST, diagnosticId },
      DIAGNOSTICS_TIMINGS.displayTestMs,
    );
    if (reply && reply.ok === true) {
      return { ok: true, detail: 'عامل الخدمة نفّذ showNotification وأعلن النتيجة.' };
    }
    if (reply && typeof reply.error === 'string' && reply.error) {
      return { ok: false, detail: `رفض عامل الخدمة العرض: ${safeErrorMessage(reply.error)}` };
    }
    return { ok: false, detail: 'لم يعُد عامل الخدمة بأي نتيجة خلال المهلة.' };
  } catch (error) {
    return { ok: false, detail: `تعذر تنفيذ العرض الاختباري: ${safeErrorMessage(error)}` };
  }
}
