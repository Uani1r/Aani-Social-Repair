import { DIAGNOSTICS_RETENTION_DAYS, STAGE_ORDER } from './diagnostics.config';
import { createDefaultAdapters } from './diagnostics.adapters';
import { classifyCauses } from './diagnostics.causes';
import { collectLocalStages } from './diagnostics.collector';
import { journeyStages, runDisplayTestJourney, runPushJourney } from './diagnostics.push';
import { recommendationsFrom } from './diagnostics.report';
import { countReportRedactions, safeErrorMessage } from './diagnostics.security';
import type {
  DiagnosticAdapters,
  DiagnosticReport,
  PushJourney,
  ReportVerdict,
  Snapshot,
  StageId,
  StageResult,
} from './diagnostics.types';

/**
 * محرك الفحص: يجمع المراحل، يشغّل الرحلة عند الطلب، يصنّف الأسباب، ويخرج
 * بتقرير واحد. لا يرمي استثناء إلى الواجهة: أي فشل غير متوقع يصبح تقريراً
 * بحالة فشل صريحة.
 */

export type RunMode = 'check' | 'display-test' | 'push-test';

export type RunOptions = {
  mode?: RunMode;
  adapters?: DiagnosticAdapters;
};

function emptySnapshot(): Snapshot {
  return {
    platform: {
      platform: 'web',
      os: 'غير معروف',
      browser: 'غير معروف',
      browserVersion: '',
      pwaInstalled: false,
      displayMode: 'unknown',
      secureContext: false,
      maxTouchPoints: 0,
      language: '',
      userAgent: '',
    },
    permission: 'unsupported',
    capabilities: {
      notificationApi: false,
      serviceWorker: false,
      pushManager: false,
      indexedDb: false,
      firebaseMessagingSupport: null,
    },
    serviceWorker: {
      supported: false,
      registrations: [],
      messagingWorkerRegistered: false,
      activeScope: '',
      messagingWorkerSource: null,
      fetchError: '',
      pingOk: null,
      pingDetail: 'لم يُفحص.',
    },
    firebase: {
      configured: false,
      missingKeys: [],
      projectId: '',
      hasVapidKey: false,
      sdkLoaded: false,
      supported: null,
      token: { ok: false, length: 0, plausible: false, error: 'لم يُفحص.' },
    },
    devices: {
      supported: false,
      detail: 'لم يُفحص.',
      rows: [],
      activeCount: 0,
      duplicateInstallations: 0,
      currentInstallationRegistered: false,
    },
    outbox: {
      supported: false,
      detail: 'لم يُفحص.',
      counts: {},
      recent: [],
      cron: { available: false, detail: 'لم يُفحص.', lastRun: null },
    },
    user: { signedIn: false, userIdPrefix: '' },
    installationIdPrefix: '',
  };
}

export function createReportId(nowMs: number, random: () => number = Math.random): string {
  const stamp = Math.max(0, Math.floor(nowMs)).toString(36);
  const raw = Math.floor(random() * 0x100000).toString(36);
  return `nd-${stamp}-${raw.padStart(4, '0')}`;
}

/**
 * الحكم من الحالات:
 *   * أي مرحلة FAILED → FAIL.
 *   * مرحلة لم تُختبر أو غير مدعومة أو بانتظار الجهاز → INCONCLUSIVE.
 *   * خلاف ذلك → PASS (وتُبقى التحذيرات ظاهرة كتحذيرات لا كفشل).
 */
export function resolveVerdict(stages: StageResult[]): ReportVerdict {
  if (stages.some(stage => stage.status === 'FAILED')) return 'FAIL';
  const incomplete = stages.some(stage =>
    stage.status === 'NOT_TESTED'
    || stage.status === 'UNSUPPORTED'
    || stage.status === 'WAITING_FOR_DEVICE'
    || stage.status === 'UNCONFIRMED');
  return incomplete ? 'INCONCLUSIVE' : 'PASS';
}

/** آخر مرحلة ناجحة وأول مرحلة غير مكتملة بحسب ترتيب المراحل. */
export function locateBreakpoint(stages: StageResult[]): { lastSuccess: StageId | null; firstFailure: StageId | null } {
  let lastSuccess: StageId | null = null;
  let firstFailure: StageId | null = null;
  for (const id of STAGE_ORDER) {
    const stage = stages.find(candidate => candidate.id === id);
    if (!stage) continue;
    if (stage.status === 'SUCCESS') lastSuccess = id;
    else if (stage.status !== 'WARNING' && firstFailure === null) firstFailure = id;
  }
  return { lastSuccess, firstFailure };
}

function buildReport(input: {
  id: string;
  diagnosticId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  snapshot: Snapshot;
  stages: StageResult[];
  journey: PushJourney | null;
  storage: 'local' | 'none';
}): DiagnosticReport {
  const causes = classifyCauses(input.snapshot, input.stages);
  const breakpoint = locateBreakpoint(input.stages);
  const report: DiagnosticReport = {
    id: input.id,
    diagnosticId: input.diagnosticId,
    startedAt: input.startedAt,
    finishedAt: input.finishedAt,
    durationMs: input.durationMs,
    verdict: resolveVerdict(input.stages),
    platform: input.snapshot.platform,
    permission: input.snapshot.permission,
    capabilities: input.snapshot.capabilities,
    serviceWorker: input.snapshot.serviceWorker,
    firebase: input.snapshot.firebase,
    devices: input.snapshot.devices,
    outbox: input.snapshot.outbox,
    journey: input.journey,
    stages: input.stages,
    causes,
    lastSuccess: breakpoint.lastSuccess,
    firstFailure: breakpoint.firstFailure,
    recommendations: recommendationsFrom(causes),
    notes: [
      'قبول Firebase للطلب لا يثبت وصول الإشعار ولا ظهوره على الجهاز.',
      'التطبيق المغلق: الدليل الوحيد المقبول هو حدث يسجّله عامل الخدمة في IndexedDB.',
      `السجل المحلي والأحداث تُحذف تلقائياً بعد ${DIAGNOSTICS_RETENTION_DAYS} يوماً.`,
    ],
    storage: input.storage,
    redactions: 0,
  };
  report.redactions = countReportRedactions(report);
  return report;
}

/**
 * الفحص الكامل. `mode`:
 *   * check: كل ما يمكن إثباته محلياً (بلا إرسال).
 *   * display-test: مع اختبار عرض محلي داخل عامل الخدمة.
 *   * push-test: مع مهمة إشعار حقيقية عبر دالة الاختبار (إن كانت منشورة).
 */
export async function runNotificationDiagnostics(options: RunOptions = {}): Promise<DiagnosticReport> {
  const adapters = options.adapters ?? createDefaultAdapters();
  const mode: RunMode = options.mode ?? 'check';
  const startedAtMs = adapters.now();
  const id = createReportId(startedAtMs);
  const diagnosticId = mode === 'check' ? '' : `${id}-push`;

  let snapshot: Snapshot;
  try {
    snapshot = await adapters.readSnapshot();
  } catch (error) {
    const fallback = emptySnapshot();
    const stages = collectLocalStages(fallback, startedAtMs);
    stages.unshift({
      id: 'supabase-connection',
      status: 'FAILED',
      detail: `تعذر جمع بيانات الفحص: ${safeErrorMessage(error)}`,
      evidence: [],
      at: new Date(startedAtMs).toISOString(),
    });
    return buildReport({
      id,
      diagnosticId,
      startedAt: new Date(startedAtMs).toISOString(),
      finishedAt: new Date(adapters.now()).toISOString(),
      durationMs: Math.max(0, adapters.now() - startedAtMs),
      snapshot: fallback,
      stages,
      journey: null,
      storage: 'none',
    });
  }

  const stages = collectLocalStages(snapshot, startedAtMs);
  let journey: PushJourney | null = null;

  if (mode === 'display-test') {
    try {
      journey = await runDisplayTestJourney(adapters, diagnosticId);
    } catch (error) {
      journey = {
        diagnosticId,
        requestedAt: new Date(adapters.now()).toISOString(),
        send: {
          attempted: false,
          ok: false,
          unsupported: false,
          detail: 'لم يُطلب إرسال.',
          taskId: null,
          taskStatus: null,
          deliveryCount: 0,
          error: '',
        },
        events: [],
        waitedMs: 0,
        displayTest: { attempted: true, ok: false, detail: safeErrorMessage(error) },
      };
    }
  } else if (mode === 'push-test') {
    try {
      journey = await runPushJourney(adapters, diagnosticId);
    } catch (error) {
      journey = {
        diagnosticId,
        requestedAt: new Date(adapters.now()).toISOString(),
        send: {
          attempted: true,
          ok: false,
          unsupported: false,
          detail: `تعذر تنفيذ الرحلة: ${safeErrorMessage(error)}`,
          taskId: null,
          taskStatus: null,
          deliveryCount: 0,
          error: safeErrorMessage(error),
        },
        events: [],
        waitedMs: 0,
        displayTest: { attempted: false, ok: false, detail: 'لم يُجرَّ اختبار عرض محلي.' },
      };
    }
  }

  if (journey) stages.push(...journeyStages(journey, snapshot));

  const finishedAtMs = adapters.now();
  const report = buildReport({
    id,
    diagnosticId,
    startedAt: new Date(startedAtMs).toISOString(),
    finishedAt: new Date(finishedAtMs).toISOString(),
    durationMs: Math.max(0, finishedAtMs - startedAtMs),
    snapshot,
    stages,
    journey,
    storage: 'none',
  });

  try {
    const persisted = await adapters.persist(report);
    report.storage = persisted.stored === 'local' ? 'local' : 'none';
    // تفصيل الحفظ يُعرض كما هو: رفض RLS أو غياب الجدول لا يُخفى.
    report.notes.push(`التخزين المركزي: ${persisted.detail}`);
  } catch (error) {
    report.storage = 'none';
    report.notes.push(`التخزين المركزي: تعذر الحفظ (${safeErrorMessage(error)}).`);
  }
  return report;
}
