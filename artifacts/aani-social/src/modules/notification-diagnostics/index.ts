/**
 * واجهة وحدة «فحص نظام الإشعارات».
 *
 * كل ما يُستهلك من خارج المجلد يخرج من هنا فقط، فيمكن حذف الوحدة بإزالة
 * مجلدها وإزالة تكاملاتها الاختيارية (راجع REMOVAL.md).
 */

export type {
  CapabilityInput,
  Confidence,
  CauseArea,
  DeviceSnapshot,
  DeviceTokenRow,
  DiagnosticAdapters,
  DiagnosticCause,
  DiagnosticReport,
  EvidenceItem,
  FirebaseSnapshot,
  FixScope,
  HistoryEntry,
  OutboxSnapshot,
  OutboxTaskSummary,
  PermissionState,
  PlatformInfo,
  PushJourney,
  PushSendResult,
  ReportVerdict,
  ServiceWorkerSnapshot,
  Snapshot,
  StageId,
  StageResult,
  StageStatus,
  SwEvent,
  SwEventStage,
} from './diagnostics.types';

export {
  DIAGNOSTICS_FLAG_ENV,
  DIAGNOSTICS_ROUTE_PATH,
  DIAGNOSTICS_RETENTION_DAYS,
  DIAGNOSTICS_TABLES,
  JOURNEY_STAGE_ORDER,
  LOCAL_STAGE_ORDER,
  STAGE_LABELS,
  STAGE_ORDER,
  STATUS_LABELS,
  isNotificationDiagnosticsEnabled,
  readDiagnosticsFlag,
} from './diagnostics.config';

export { createDefaultAdapters } from './diagnostics.adapters';
export { classifyCauses } from './diagnostics.causes';
export { collectLocalStages } from './diagnostics.collector';
export {
  buildDiagnosticNotification,
  createDiagnosticId,
  journeyStages,
  runDisplayTestJourney,
  runPushJourney,
} from './diagnostics.push';
export {
  causeAreaLabel,
  causeConfidenceLabel,
  fixScopeLabel,
  formatDateTime,
  formatDuration,
  recommendationsFrom,
  reportToJson,
  reportToText,
  stageLabel,
  statusLabel,
  toHistoryEntry,
  verdictLabel,
} from './diagnostics.report';
export {
  createReportId,
  locateBreakpoint,
  resolveVerdict,
  runNotificationDiagnostics,
  type RunMode,
  type RunOptions,
} from './diagnostics.engine';
export {
  canReadCentralReports,
  countRedactions,
  countReportRedactions,
  maskIdentifier,
  safeErrorMessage,
  scrubSecrets,
  truncateText,
} from './diagnostics.security';
export {
  describeBrowser,
  describeOs,
  detectPlatform,
  evaluateIosReadiness,
  parseIosVersion,
  readCapabilities,
  readPermissionState,
} from './diagnostics.permissions';
export { isMissingObjectError, isPermissionError, buildRunInsertRow, verifyDiagnosticAdmin } from './diagnostics.supabase';
export {
  isPlausibleFcmToken,
  readFirebaseClientConfig,
  validateFirebaseClientConfig,
} from './diagnostics.firebase';
export { inspectWorkerSource, sendMessageToWorker, SW_SOURCE_MARKERS } from './diagnostics.service-worker';
export {
  appendHistory,
  clearHistory,
  openDiagnosticDb,
  pruneHistory,
  pruneSwEvents,
  readHistory,
  readSwEvents,
} from './diagnostics.storage';

export { default as NotificationDiagnostics } from './NotificationDiagnostics';
export { default as NotificationDiagnosticsPage } from './NotificationDiagnosticsPage';
