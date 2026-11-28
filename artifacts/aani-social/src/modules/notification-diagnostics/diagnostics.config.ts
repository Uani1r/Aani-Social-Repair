import type { JourneyStageId, LocalStageId, StageId } from './diagnostics.types';

/**
 * إعدادات الأداة: علم التشغيل، المسار، أسماء الموارد، والمهلات الزمنية.
 * كل ما هنا خاص بالأداة ولا يُقرأ من التطبيق الأساسي.
 */

/** متغير Vite الذي يُفعّل الأداة. بلا قيمة = معطّلة تماماً. */
export const DIAGNOSTICS_FLAG_ENV = 'VITE_AANI_NOTIFICATION_DIAGNOSTICS';

export const DIAGNOSTICS_ROUTE_PATH = '/admin/notification-diagnostics';

/** بادئة كل مفاتيح التخزين المحلي الخاصة بالأداة. */
export const DIAGNOSTICS_STORAGE_PREFIX = 'aani_notification_diagnostics';
export const DIAGNOSTICS_HISTORY_KEY = `${DIAGNOSTICS_STORAGE_PREFIX}:history`;
export const DIAGNOSTICS_HISTORY_LIMIT = 10;
export const DIAGNOSTICS_RETENTION_DAYS = 7;

/** قاعدة IndexedDB التي يكتب فيها عامل الخدمة نتائج الاختبار. */
export const DIAGNOSTICS_DB_NAME = 'aani-notification-diagnostics';
export const DIAGNOSTICS_DB_VERSION = 1;
export const DIAGNOSTICS_DB_STORE = 'events';
export const DIAGNOSTICS_DB_INDEX = 'diagnosticId';

/** رسائل نافذة↔عامل الخدمة الخاصة بالأداة وحدها. */
export const DIAGNOSTICS_MESSAGE_DISPLAY_TEST = 'AANI_DIAG_DISPLAY_TEST';
export const DIAGNOSTICS_MESSAGE_PING = 'AANI_DIAG_PING';
export const DIAGNOSTICS_MESSAGE_PONG = 'AANI_DIAG_PONG';

export const DIAGNOSTICS_SW_PATH = '/firebase-messaging-sw.js';

/** دالة Edge اختيارية للاختبار الحقيقي — لا تُنشر في هذه المهمة. */
export const DIAGNOSTICS_TEST_FUNCTION = 'notification-diagnostics-test';

/** موارد Supabase الخاصة بالأداة (تُنشأ بملف SQL داخل المجلد فقط). */
export const DIAGNOSTICS_TABLES = {
  runs: 'notification_diagnostic_runs',
  events: 'notification_diagnostic_events',
} as const;

export const DIAGNOSTICS_RPC = {
  adminOwn: 'aani_notification_diagnostics_is_admin',
  /** قراءة إحصاءات الأجهزة — للأداة وحدها. */
  devices: 'aani_notification_diagnostics_device_summary',
  outbox: 'aani_notification_diagnostics_outbox_summary',
  cron: 'aani_notification_diagnostics_cron_status',
  prune: 'aani_notification_diagnostics_prune',
  /** تكامل اختياري مع فحص المؤسس الموجود — قراءة فقط. */
  founderFallback: 'aani_sandbox_is_founder',
} as const;

/** مهلات الفحص. لا ننتظر أكثر من ذلك، ولا نعلن نجاحاً بانتهاء المهلة. */
export const DIAGNOSTICS_TIMINGS = {
  pingMs: 2500,
  displayTestMs: 5000,
  pushWaitMs: 25000,
  pushPollMs: 1500,
};

export const LOCAL_STAGE_ORDER: LocalStageId[] = [
  'supabase-connection',
  'permission',
  'capabilities',
  'pwa-install',
  'service-worker',
  'sw-source',
  'firebase-config',
  'vapid-key',
  'messaging-init',
  'fcm-token',
  'device-registration',
  'device-duplicates',
  'outbox-access',
  'outbox-states',
  'push-worker',
  'cron',
];

export const JOURNEY_STAGE_ORDER: JourneyStageId[] = [
  'event-created',
  'outbox-task',
  'outbox-stored',
  'worker-claim',
  'device-found',
  'firebase-request',
  'firebase-response',
  'push-received',
  'notification-shown',
  'notification-clicked',
];

export const STAGE_ORDER: StageId[] = [...LOCAL_STAGE_ORDER, ...JOURNEY_STAGE_ORDER];

export const STAGE_LABELS: Record<StageId, string> = {
  'supabase-connection': 'الاتصال بـSupabase والجلسة',
  permission: 'إذن الإشعارات',
  capabilities: 'دعم المتصفح والواجهات',
  'pwa-install': 'تثبيت التطبيق (PWA)',
  'service-worker': 'تسجيل عامل الخدمة',
  'sw-source': 'سلامة ملف firebase-messaging-sw.js',
  'firebase-config': 'إعدادات Firebase العامة',
  'vapid-key': 'مفتاح VAPID العام',
  'messaging-init': 'تهيئة Firebase Messaging',
  'fcm-token': 'الحصول على رمز FCM',
  'device-registration': 'حفظ الجهاز في device_tokens',
  'device-duplicates': 'تكرار تسجيل الجهاز',
  'outbox-access': 'قراءة notification_outbox',
  'outbox-states': 'حالات مهام الإرسال',
  'push-worker': 'عامل الإرسال (push-outbox)',
  cron: 'الجدولة (Cron)',
  'event-created': 'إنشاء حدث اختباري',
  'outbox-task': 'إنشاء مهمة إشعار',
  'outbox-stored': 'حفظ المهمة في Outbox',
  'worker-claim': 'التقاط المهمة بواسطة العامل',
  'device-found': 'العثور على الجهاز المستهدف',
  'firebase-request': 'إرسال الطلب إلى Firebase',
  'firebase-response': 'استجابة Firebase',
  'push-received': 'استقبال Push في عامل الخدمة',
  'notification-shown': 'تنفيذ عرض الإشعار',
  'notification-clicked': 'فتح التطبيق بعد الضغط',
};

export const STATUS_LABELS: Record<string, string> = {
  SUCCESS: 'ناجح',
  FAILED: 'فاشل',
  WARNING: 'تحذير',
  NOT_TESTED: 'لم يُختبر',
  UNSUPPORTED: 'غير مدعوم',
  WAITING_FOR_DEVICE: 'بانتظار الجهاز',
  UNCONFIRMED: 'غير مؤكد',
};

export const VERDICT_LABELS: Record<string, string> = {
  PASS: 'سليم',
  FAIL: 'فيه خلل',
  INCONCLUSIVE: 'غير محسوم',
};

export const CONFIDENCE_LABELS: Record<string, string> = {
  confirmed: 'مؤكد',
  likely: 'مرجح',
  unresolved: 'غير محسوم',
};

export const AREA_LABELS: Record<string, string> = {
  client: 'الواجهة/العميل',
  config: 'إعدادات البناء',
  firebase: 'Firebase',
  supabase: 'Supabase',
  server: 'الخادم/العامل',
  device: 'الجهاز/النظام',
  user: 'إجراء المستخدم',
};

export const FIX_SCOPE_LABELS: Record<string, string> = {
  code: 'إصلاح في الكود',
  configuration: 'إعداد خارجي',
  'user-action': 'إجراء من المستخدم',
  external: 'تدخل خارجي',
};

/** هل قيمة العلم تُشغّل الأداة؟ الصيغ المقبولة صريحة ومحدودة. */
export function isNotificationDiagnosticsEnabled(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const normalized = value.trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'on' || normalized === 'yes';
}

/** يقرأ العلم من بيئة Vite. أي فشل يعني «معطّلة» (فشل مغلق). */
export function readDiagnosticsFlag(): boolean {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    return isNotificationDiagnosticsEnabled(env?.[DIAGNOSTICS_FLAG_ENV]);
  } catch {
    return false;
  }
}
