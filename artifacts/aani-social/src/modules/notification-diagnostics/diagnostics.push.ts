import { DIAGNOSTICS_TIMINGS } from './diagnostics.config';
import { safeErrorMessage } from './diagnostics.security';
import type {
  DiagnosticAdapters,
  EvidenceItem,
  PushJourney,
  PushSendResult,
  Snapshot,
  StageResult,
  SwEvent,
} from './diagnostics.types';

/**
 * رحلة الإشعار: معرّف فريد، ثم اختبار حقيقي (أو محلي) مع تسجيل كل مرحلة.
 *
 * ما لا تفعله هذه الوحدة: لا تدّعي مراقبة الجهاز لحظة إغلاقه بلا قناة حقيقية.
 * الدليل الوحيد المقبول لوصول Push هو حدث `push_received` سجّله عامل الخدمة
 * في IndexedDB. غيابه يبقى NOT_TESTED أو WAITING_FOR_DEVICE.
 */

const emptySend = (detail: string): PushSendResult => ({
  attempted: false,
  ok: false,
  unsupported: false,
  detail,
  taskId: null,
  taskStatus: null,
  deliveryCount: 0,
  error: '',
});

export function createDiagnosticId(nowMs: number, random: () => number = Math.random): string {
  const stamp = Math.max(0, Math.floor(nowMs)).toString(36);
  const raw = Math.floor(random() * 0x100000).toString(36);
  return `diag-${stamp}-${raw.padStart(4, '0')}`;
}

/** حمولة الإشعار الاختباري: بلا أي محتوى خاص ولا معرّفات مستخدمين. */
export function buildDiagnosticNotification(diagnosticId: string): {
  title: string;
  body: string;
  data: Record<string, string>;
} {
  return {
    title: 'اختبار إشعارات آني',
    body: 'إشعار تشخيصي بلا محتوى خاص.',
    data: {
      diag_id: diagnosticId,
      notification_id: diagnosticId,
      type: 'diagnostic',
      url: `/admin/notification-diagnostics?diag=${encodeURIComponent(diagnosticId)}`,
    },
  };
}

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, Math.max(0, ms));
  });
}

/** يقرأ أحداث الرحلة، ويتابع حتى يظهر حدث أو تنتهي المهلة. */
async function waitForEvents(
  adapters: DiagnosticAdapters,
  diagnosticId: string,
): Promise<{ events: SwEvent[]; waitedMs: number }> {
  const startedAt = adapters.now();
  let events: SwEvent[] = [];
  try {
    events = await adapters.readWorkerEvents(diagnosticId);
  } catch {
    events = [];
  }
  while (events.length === 0 && adapters.now() - startedAt < DIAGNOSTICS_TIMINGS.pushWaitMs) {
    await sleep(DIAGNOSTICS_TIMINGS.pushWaitMs <= DIAGNOSTICS_TIMINGS.pushPollMs
      ? DIAGNOSTICS_TIMINGS.pushWaitMs
      : DIAGNOSTICS_TIMINGS.pushPollMs);
    try {
      events = await adapters.readWorkerEvents(diagnosticId);
    } catch {
      events = [];
    }
  }
  return { events, waitedMs: Math.max(0, adapters.now() - startedAt) };
}

/** اختبار Push حقيقي: يطلب من الخادم إنشاء مهمة، ثم ينتظر دليل الوصول. */
export async function runPushJourney(
  adapters: DiagnosticAdapters,
  diagnosticId: string,
): Promise<PushJourney> {
  const requestedAt = new Date(adapters.now()).toISOString();
  let send: PushSendResult;
  try {
    send = await adapters.sendPush(diagnosticId);
  } catch (error) {
    send = { ...emptySend(`تعذر طلب الاختبار: ${safeErrorMessage(error)}`), attempted: true };
  }

  // بلا مهمة أنشأها الخادم لا يوجد ما ننتظره: لا ادعاء وصول بلا إرسال.
  if (!send.ok) {
    return {
      diagnosticId,
      requestedAt,
      send,
      events: [],
      waitedMs: 0,
      displayTest: { attempted: false, ok: false, detail: 'لم يُجرَّ اختبار عرض محلي.' },
    };
  }

  const { events, waitedMs } = await waitForEvents(adapters, diagnosticId);
  return {
    diagnosticId,
    requestedAt,
    send,
    events,
    waitedMs,
    displayTest: { attempted: false, ok: false, detail: 'لم يُجرَّ اختبار عرض محلي.' },
  };
}

/**
 * اختبار عرض محلي: يطلب من عامل الخدمة عرض إشعار اختباري.
 * يُثبت تنفيذ showNotification والوسم، ولا يُثبت أي وصول من Firebase.
 */
export async function runDisplayTestJourney(
  adapters: DiagnosticAdapters,
  diagnosticId: string,
): Promise<PushJourney> {
  const requestedAt = new Date(adapters.now()).toISOString();
  let displayTest = { attempted: true, ok: false, detail: 'لم يُنفَّذ الاختبار.' };
  try {
    const result = await adapters.runDisplayTest(diagnosticId);
    displayTest = { attempted: true, ok: result.ok === true, detail: result.detail };
  } catch (error) {
    displayTest = { attempted: true, ok: false, detail: `تعذر الاختبار المحلي: ${safeErrorMessage(error)}` };
  }
  const { events, waitedMs } = await waitForEvents(adapters, diagnosticId);
  return {
    diagnosticId,
    requestedAt,
    send: {
      ...emptySend('اختبار محلي داخل عامل الخدمة: لا يمر عبر Firebase ولا يثبت وصول Push.'),
      attempted: false,
    },
    events,
    waitedMs,
    displayTest,
  };
}

function eventOf(events: SwEvent[], stage: SwEvent['stage']): SwEvent | null {
  return events.find(event => event.stage === stage) ?? null;
}

function isoAt(event: SwEvent | null): string | null {
  if (!event || !Number.isFinite(event.at)) return null;
  return new Date(event.at).toISOString();
}

function evidenceFor(event: SwEvent | null): EvidenceItem[] {
  if (!event) return [];
  return [
    { label: 'الوقت', value: isoAt(event) ?? '—' },
    { label: 'الوسم', value: event.tag || '—' },
    { label: 'التفصيل', value: event.detail || '—' },
  ];
}

/** يحوّل الرحلة إلى مراحل صريحة، مع منع أي نجاح بلا دليل. */
export function journeyStages(journey: PushJourney, snapshot: Snapshot): StageResult[] {
  const stages: StageResult[] = [];
  const pushReceived = eventOf(journey.events, 'push_received');
  const shown = eventOf(journey.events, 'notification_shown');
  const showFailed = eventOf(journey.events, 'notification_show_failed');
  const clicked = eventOf(journey.events, 'notification_clicked');

  const attempted = journey.send.attempted || journey.displayTest.attempted;
  stages.push(attempted
    ? {
      id: 'event-created',
      status: 'SUCCESS',
      detail: `أُنشئ حدث اختباري بمعرّف ${journey.diagnosticId}.`,
      evidence: [{ label: 'المعرّف', value: journey.diagnosticId }],
      at: journey.requestedAt,
    }
    : {
      id: 'event-created',
      status: 'NOT_TESTED',
      detail: 'لم يُنشأ حدث اختباري في هذه الجولة.',
      evidence: [],
      at: null,
    });

  // العثور على الجهاز المستهدف: يُقاس من الأجهزة المسجّلة، لا من رفض Firebase.
  stages.push(snapshot.devices.activeCount > 0
    ? {
      id: 'device-found',
      status: 'SUCCESS',
      detail: `وُجد ${snapshot.devices.activeCount} جهازاً نشطاً يمكن الإرسال إليه.`,
      evidence: [{ label: 'الأجهزة النشطة', value: String(snapshot.devices.activeCount) }],
      at: null,
    }
    : {
      id: 'device-found',
      status: 'FAILED',
      detail: 'لا جهاز نشطاً مسجّلاً: العامل لا يجد جهازاً للإرسال.',
      evidence: [{ label: 'الأجهزة النشطة', value: '0' }],
      at: null,
    });

  if (!journey.send.attempted) {
    const detail = 'لم تُطلب مهمة إشعار من الخادم في هذه الجولة.';
    for (const id of ['outbox-task', 'outbox-stored', 'worker-claim', 'firebase-request', 'firebase-response'] as const) {
      stages.push({ id, status: 'NOT_TESTED', detail, evidence: [], at: null });
    }
  } else if (journey.send.unsupported) {
    const detail = 'دالة الاختبار الخادمية غير منشورة: لا مسار لإنشاء مهمة إشعار اختبارية.';
    for (const id of ['outbox-task', 'outbox-stored', 'worker-claim', 'firebase-request', 'firebase-response'] as const) {
      stages.push({ id, status: 'UNSUPPORTED', detail, evidence: [], at: null });
    }
  } else if (!journey.send.ok && journey.send.mode !== 'direct') {
    const detail = `فشل إنشاء المهمة: ${journey.send.error || journey.send.detail}`;
    stages.push({ id: 'outbox-task', status: 'FAILED', detail, evidence: [], at: null });
    for (const id of ['outbox-stored', 'worker-claim', 'firebase-request', 'firebase-response'] as const) {
      stages.push({ id, status: 'NOT_TESTED', detail: 'توقفت الرحلة قبل هذه المرحلة.', evidence: [], at: null });
    }
  } else if (journey.send.mode === 'direct') {
    // إرسال مباشر إلى جهاز واحد مصرح به: لا Outbox ولا التقاط عامل هنا.
    for (const id of ['outbox-task', 'outbox-stored', 'worker-claim'] as const) {
      stages.push({
        id,
        status: 'NOT_TESTED',
        detail: 'اختبار مباشر إلى الجهاز المصرح به: لا يمر عبر notification_outbox.',
        evidence: [],
        at: null,
      });
    }
    const directStatus = journey.send.taskStatus ?? '';
    if (directStatus === 'sent') {
      stages.push({
        id: 'firebase-request',
        status: 'SUCCESS',
        detail: 'أرسلت الدالة الاختيارية الطلب إلى Firebase لجهاز واحد مصرح به.',
        evidence: [
          { label: 'المرجع', value: journey.send.taskId ?? '—' },
          { label: 'الجهاز مصرّح', value: journey.send.deviceConfirmed ? 'نعم' : 'غير مؤكد' },
        ],
        at: journey.requestedAt,
      });
      stages.push({
        id: 'firebase-response',
        status: 'SUCCESS',
        detail: 'قبل Firebase الطلب (قبول الطلب لا يعني وصول الإشعار ولا ظهوره).',
        evidence: [{ label: 'الحالة', value: 'sent' }],
        at: journey.requestedAt,
      });
    } else if (directStatus === 'failed') {
      stages.push({
        id: 'firebase-request',
        status: 'FAILED',
        detail: `رفض مسار الاختبار الإرسال: ${journey.send.error || 'بلا رسالة'}`,
        evidence: [],
        at: null,
      });
      stages.push({
        id: 'firebase-response',
        status: 'FAILED',
        detail: `رفض Firebase الطلب: ${journey.send.error || 'بلا رسالة'}`,
        evidence: [{ label: 'الحالة', value: 'failed' }],
        at: null,
      });
    } else {
      stages.push({
        id: 'firebase-request',
        status: 'NOT_TESTED',
        detail: 'لا حالة إرسال مؤكدة من الدالة الاختيارية.',
        evidence: [],
        at: null,
      });
      stages.push({
        id: 'firebase-response',
        status: 'NOT_TESTED',
        detail: 'لا استجابة Firebase مسجّلة.',
        evidence: [],
        at: null,
      });
    }
  } else {
    stages.push({
      id: 'outbox-task',
      status: 'SUCCESS',
      detail: 'أنشأ الخادم مهمة إشعار اختبارية.',
      evidence: journey.send.taskId ? [{ label: 'المهمة', value: journey.send.taskId }] : [],
      at: journey.requestedAt,
    });
    stages.push({
      id: 'outbox-stored',
      status: 'SUCCESS',
      detail: 'المهمة محفوظة في notification_outbox.',
      evidence: [{ label: 'الحالة', value: journey.send.taskStatus ?? 'pending' }],
      at: journey.requestedAt,
    });

    const taskStatus = journey.send.taskStatus ?? '';
    const claimed = taskStatus === 'processing' || taskStatus === 'sent' || taskStatus === 'failed';
    stages.push(claimed
      ? {
        id: 'worker-claim',
        status: 'SUCCESS',
        detail: 'التقط العامل المهمة (تغيّرت حالتها من pending).',
        evidence: [{ label: 'الحالة', value: taskStatus }],
        at: journey.requestedAt,
      }
      : {
        id: 'worker-claim',
        status: 'WAITING_FOR_DEVICE',
        detail: 'المهمة ما زالت pending: العامل لم يلتقطها في زمن الفحص.',
        evidence: [{ label: 'الحالة', value: taskStatus || 'pending' }],
        at: null,
      });

    if (taskStatus === 'sent') {
      stages.push({
        id: 'firebase-request',
        status: 'SUCCESS',
        detail: 'أرسل العامل الطلب إلى Firebase.',
        evidence: [{ label: 'المهام', value: String(journey.send.deliveryCount) }],
        at: journey.requestedAt,
      });
      stages.push({
        id: 'firebase-response',
        status: 'SUCCESS',
        detail: 'Firebase قبل الطلب (قبول الطلب لا يعني وصول الإشعار).',
        evidence: [{ label: 'الحالة', value: 'sent' }],
        at: journey.requestedAt,
      });
    } else if (taskStatus === 'failed') {
      stages.push({
        id: 'firebase-request',
        status: 'FAILED',
        detail: 'توقف الإرسال قبل نجاح الطلب.',
        evidence: [],
        at: null,
      });
      stages.push({
        id: 'firebase-response',
        status: 'FAILED',
        detail: `فشل الإرسال بسبب مسجّل في المهمة: ${journey.send.error || 'بلا رسالة'}`,
        evidence: [{ label: 'الحالة', value: 'failed' }],
        at: null,
      });
    } else {
      stages.push({
        id: 'firebase-request',
        status: 'WAITING_FOR_DEVICE',
        detail: 'لم يصل الإرسال بعد: المهمة لم تُنهَ.',
        evidence: [],
        at: null,
      });
      stages.push({
        id: 'firebase-response',
        status: 'NOT_TESTED',
        detail: 'لا استجابة Firebase بعد.',
        evidence: [],
        at: null,
      });
    }
  }

  if (pushReceived) {
    stages.push({
      id: 'push-received',
      status: 'SUCCESS',
      detail: 'سجّل عامل الخدمة استقبال حدث Push.',
      evidence: evidenceFor(pushReceived),
      at: isoAt(pushReceived),
    });
  } else if (journey.displayTest.attempted) {
    stages.push({
      id: 'push-received',
      status: 'NOT_TESTED',
      detail: 'الاختبار المحلي لا يمر عبر Firebase: وصول Push الحقيقي لم يُختبر.',
      evidence: [{ label: 'التفصيل', value: journey.displayTest.detail }],
      at: null,
    });
  } else if (journey.send.ok) {
    stages.push({
      id: 'push-received',
      status: 'WAITING_FOR_DEVICE',
      detail: 'لم يصل دليل استقبال Push خلال المهلة. قد يكون التطبيق مغلقاً أو الاشتراك غير صالح.',
      evidence: [{ label: 'الانتظار', value: `${Math.round(journey.waitedMs / 1000)} ثانية` }],
      at: null,
    });
  } else {
    stages.push({
      id: 'push-received',
      status: 'NOT_TESTED',
      detail: 'لم تُرسل مهمة، فلا شيء يُنتظر.',
      evidence: [],
      at: null,
    });
  }

  if (shown) {
    stages.push({
      id: 'notification-shown',
      status: 'SUCCESS',
      detail: 'نفّذ عامل الخدمة showNotification.',
      evidence: evidenceFor(shown),
      at: isoAt(shown),
    });
  } else if (showFailed) {
    stages.push({
      id: 'notification-shown',
      status: 'FAILED',
      detail: 'فشل تنفيذ showNotification داخل عامل الخدمة.',
      evidence: evidenceFor(showFailed),
      at: isoAt(showFailed),
    });
  } else if (journey.displayTest.attempted && journey.displayTest.ok) {
    stages.push({
      id: 'notification-shown',
      status: 'SUCCESS',
      detail: 'نفّذ العامل العرض في اختبار محلي (بلا Firebase).',
      evidence: [{ label: 'التفصيل', value: journey.displayTest.detail }],
      at: null,
    });
  } else {
    stages.push({
      id: 'notification-shown',
      status: 'NOT_TESTED',
      detail: journey.displayTest.attempted
        ? `لم يُثبت العرض: ${journey.displayTest.detail}`
        : 'لم يُسجَّل أي تنفيذ لعرض الإشعار.',
      evidence: [],
      at: null,
    });
  }

  stages.push(clicked
    ? {
      id: 'notification-clicked',
      status: 'SUCCESS',
      detail: 'سُجّل الضغط على الإشعار وفتح المسار.',
      evidence: evidenceFor(clicked),
      at: isoAt(clicked),
    }
    : {
      id: 'notification-clicked',
      status: 'NOT_TESTED',
      detail: 'لم يُضغط الإشعار بعد: فتح المسار غير مثبت.',
      evidence: [],
      at: null,
    });

  if (snapshot.platform.platform === 'ios' && !snapshot.platform.pwaInstalled) {
    const blocked = stages.find(stage => stage.id === 'push-received');
    if (blocked && blocked.status === 'WAITING_FOR_DEVICE') {
      blocked.status = 'UNSUPPORTED';
      blocked.detail = 'على iOS بلا تثبيت لا يوجد Push خارج التطبيق: الحالة غير قابلة للاختبار هنا.';
    }
  }

  return stages;
}
