/**
 * أنواع «فحص نظام الإشعارات» — وحدة تشخيص مستقلة داخل التطبيق.
 *
 * القاعدة الحاكمة: لا شيء هنا يعتمد عليه مسار الإرسال أو الاستقبال أو العرض.
 * حذف هذا المجلد يعيد التطبيق إلى حالته الأصلية (راجع REMOVAL.md).
 *
 * كل مرحلة تحمل حالة واحدة صريحة، ولا تُعلن SUCCESS إلا بدليل مسجّل في
 * `evidence`. غياب الدليل يعني NOT_TESTED أو WAITING_FOR_DEVICE لا نجاحاً.
 */

/** حالات المرحلة. `UNCONFIRMED` لما وصل دليل جزئي لا يثبت النتيجة. */
export type StageStatus =
  | 'SUCCESS'
  | 'FAILED'
  | 'WARNING'
  | 'NOT_TESTED'
  | 'UNSUPPORTED'
  | 'WAITING_FOR_DEVICE'
  | 'UNCONFIRMED';

/** مراحل الفحص المحلي لرحل الإشعار. */
export type LocalStageId =
  | 'permission'
  | 'capabilities'
  | 'pwa-install'
  | 'service-worker'
  | 'sw-source'
  | 'firebase-config'
  | 'vapid-key'
  | 'messaging-init'
  | 'fcm-token'
  | 'device-registration'
  | 'device-duplicates'
  | 'supabase-connection'
  | 'outbox-access'
  | 'outbox-states'
  | 'push-worker'
  | 'cron';

/** مراحل رحلة الإشعار من إنشائه إلى الضغط عليه. */
export type JourneyStageId =
  | 'event-created'
  | 'outbox-task'
  | 'outbox-stored'
  | 'worker-claim'
  | 'device-found'
  | 'firebase-request'
  | 'firebase-response'
  | 'push-received'
  | 'notification-shown'
  | 'notification-clicked';

export type StageId = LocalStageId | JourneyStageId;

export type EvidenceItem = { label: string; value: string };

export type StageResult = {
  id: StageId;
  status: StageStatus;
  /** شرح عربي قصير يقرأه المسؤول. */
  detail: string;
  evidence: EvidenceItem[];
  /** ISO time لوقت الملاحظة، أو null إذا لم تُلاحظ. */
  at: string | null;
};

/** درجة الثقة في سبب المشكلة. */
export type Confidence = 'confirmed' | 'likely' | 'unresolved';

/** مجال المشكلة: يوجّه المسؤول إلى من يصلحها. */
export type CauseArea = 'client' | 'config' | 'firebase' | 'supabase' | 'server' | 'device' | 'user';

/** هل الإصلاح في الكود أم إعداد خارجي أم إجراء مستخدم. */
export type FixScope = 'code' | 'configuration' | 'user-action' | 'external';

export type DiagnosticCause = {
  code: string;
  title: string;
  detail: string;
  stage: StageId | null;
  confidence: Confidence;
  area: CauseArea;
  /** الملف المسؤول عند وجود دليل عليه، وإلا null. */
  file: string | null;
  evidence: string[];
  fix: string;
  fixScope: FixScope;
};

export type PermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export type PlatformInfo = {
  platform: 'ios' | 'android' | 'web';
  os: string;
  browser: string;
  browserVersion: string;
  /** هل التطبيق مُثبَّت ويُعرض بوضع standalone؟ */
  pwaInstalled: boolean;
  displayMode: string;
  secureContext: boolean;
  maxTouchPoints: number;
  language: string;
  /** User-Agent مختصر للعرض — لا يحتوي أسراراً. */
  userAgent: string;
};

export type CapabilityInput = {
  notificationApi: boolean;
  serviceWorker: boolean;
  pushManager: boolean;
  indexedDb: boolean;
  /** نتيجة Firebase Messaging.isSupported() حين تتوفر، وإلا null. */
  firebaseMessagingSupport: boolean | null;
};

export type ServiceWorkerRegistrationInfo = {
  scope: string;
  scriptUrl: string;
  state: string;
  updateViaCache: string;
};

export type ServiceWorkerSnapshot = {
  supported: boolean;
  registrations: ServiceWorkerRegistrationInfo[];
  messagingWorkerRegistered: boolean;
  activeScope: string;
  /** نص /firebase-messaging-sw.js كما يُخدَم فعلياً (للفحص الساكن). */
  messagingWorkerSource: string | null;
  fetchError: string;
  /** نتيجة رسالة AANI_DIAG_PING إلى العامل. */
  pingOk: boolean | null;
  pingDetail: string;
};

export type FirebaseSnapshot = {
  configured: boolean;
  missingKeys: string[];
  /** معرّف المشروع العام (ليس سراً) — يُعرض للتشخيص. */
  projectId: string;
  hasVapidKey: boolean;
  sdkLoaded: boolean;
  supported: boolean | null;
  token: { ok: boolean; length: number; plausible: boolean; error: string };
};

export type DeviceTokenRow = {
  id: string;
  platform: string;
  provider: string;
  installationIdPrefix: string;
  deviceName: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
  createdAt: string | null;
};

export type DeviceSnapshot = {
  /** هل قراءة device_tokens ممكنة (جلسة + RLS)؟ */
  supported: boolean;
  detail: string;
  rows: DeviceTokenRow[];
  activeCount: number;
  /** عدد معرّفات التثبيت المكرّرة بين الصفوف النشطة. */
  duplicateInstallations: number;
  currentInstallationRegistered: boolean;
};

export type OutboxTaskSummary = {
  id: string;
  eventType: string;
  status: string;
  attempts: number;
  createdAt: string | null;
  availableAt: string | null;
  sentAt: string | null;
  lastError: string;
  deliveryCount: number;
  sentDeliveries: number;
};

export type CronSnapshot = {
  available: boolean;
  detail: string;
  lastRun: string | null;
};

export type OutboxSnapshot = {
  /** هل قراءة notification_outbox ممكنة؟ الجدول service_role فقط. */
  supported: boolean;
  detail: string;
  counts: Record<string, number>;
  recent: OutboxTaskSummary[];
  cron: CronSnapshot;
};

export type SwEventStage =
  | 'push_received'
  | 'notification_shown'
  | 'notification_show_failed'
  | 'notification_clicked';

/** حدث يسجّله عامل الخدمة في IndexedDB حتى والتطبيق مغلق. */
export type SwEvent = {
  diagnosticId: string;
  stage: SwEventStage;
  at: number;
  detail: string;
  tag: string;
};

export type PushSendResult = {
  attempted: boolean;
  ok: boolean;
  /** صحيح عندما لا يكون مسار الإرسال الاختباري منشوراً في الخادم. */
  unsupported: boolean;
  detail: string;
  taskId: string | null;
  taskStatus: string | null;
  deliveryCount: number;
  error: string;
  /**
   * مسار الاختبار: `direct` إرسال مباشر إلى جهاز المستدعي المصرح به (يحمل
   * diag_id)، `outbox` مهمة عبر notification_outbox (لا تحمل diag_id)،
   * و`none` بلا مسار. غيابها يعني `outbox` للتوافق.
   */
  mode?: 'direct' | 'outbox' | 'none';
  /** هل تأكد أن الجهاز المستهدف يخصّ المستدعي؟ */
  deviceConfirmed?: boolean;
};

export type PushJourney = {
  diagnosticId: string;
  requestedAt: string;
  send: PushSendResult;
  events: SwEvent[];
  waitedMs: number;
  displayTest: { attempted: boolean; ok: boolean; detail: string };
};

export type Snapshot = {
  platform: PlatformInfo;
  permission: PermissionState;
  capabilities: CapabilityInput;
  serviceWorker: ServiceWorkerSnapshot;
  firebase: FirebaseSnapshot;
  devices: DeviceSnapshot;
  outbox: OutboxSnapshot;
  user: { signedIn: boolean; userIdPrefix: string };
  installationIdPrefix: string;
};

export type ReportVerdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';

export type ReportStorage = 'local' | 'none';

export type DiagnosticReport = {
  id: string;
  diagnosticId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  verdict: ReportVerdict;
  platform: PlatformInfo;
  permission: PermissionState;
  capabilities: CapabilityInput;
  serviceWorker: ServiceWorkerSnapshot;
  firebase: FirebaseSnapshot;
  devices: DeviceSnapshot;
  outbox: OutboxSnapshot;
  journey: PushJourney | null;
  stages: StageResult[];
  causes: DiagnosticCause[];
  lastSuccess: StageId | null;
  firstFailure: StageId | null;
  recommendations: string[];
  notes: string[];
  storage: ReportStorage;
  redactions: number;
};

/** تكاملات اختيارية: كلها قابلة للاستبدال، فلا يعتمد المحرك على متصفح. */
export type DiagnosticAdapters = {
  now: () => number;
  readSnapshot: () => Promise<Snapshot>;
  readWorkerEvents: (diagnosticId: string) => Promise<SwEvent[]>;
  runDisplayTest: (diagnosticId: string) => Promise<{ ok: boolean; detail: string }>;
  sendPush: (diagnosticId: string) => Promise<PushSendResult>;
  persist: (report: DiagnosticReport) => Promise<{ stored: ReportStorage; detail: string }>;
};

export type HistoryEntry = {
  id: string;
  startedAt: string;
  verdict: ReportVerdict;
  durationMs: number;
  diagnosticId: string;
  firstFailure: StageId | null;
  causeCodes: string[];
};
