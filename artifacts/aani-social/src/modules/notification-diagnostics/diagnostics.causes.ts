import type { DiagnosticCause, Snapshot, StageResult } from './diagnostics.types';

/**
 * محرك تصنيف الأسباب: لا يعرض سجلاً طويلاً، بل يربط كل مشكلة بالمرحلة التي
 * وقعت فيها وبالدليل الذي أثبتها وبدرجة الثقة.
 *
 * قاعدة صريحة: لا نجاح لـFirebase يعني وصولاً، ولا وصول Push يعني عرضاً.
 */

function findStage(stages: StageResult[], id: StageResult['id']): StageResult | null {
  return stages.find(stage => stage.id === id) ?? null;
}

function statusOf(stages: StageResult[], id: StageResult['id']): StageResult['status'] | null {
  return findStage(stages, id)?.status ?? null;
}

const SW_FILE = 'public/firebase-messaging-sw.js';
const ENV_FILE = '.env.example';
const SQL_FILE = 'src/modules/notification-diagnostics/sql/notification_diagnostics.sql';

export function classifyCauses(snapshot: Snapshot, stages: StageResult[]): DiagnosticCause[] {
  const causes: DiagnosticCause[] = [];

  if (statusOf(stages, 'supabase-connection') === 'FAILED') {
    causes.push({
      code: 'not-signed-in',
      title: 'لا جلسة نشطة',
      detail: 'الفحص جرى قبل تسجيل الدخول، فمعظم مراحل الأجهزة والمهام غير قابلة للقياس.',
      stage: 'supabase-connection',
      confidence: 'confirmed',
      area: 'client',
      file: null,
      evidence: ['مرحلة الاتصال بالجلسة: FAILED'],
      fix: 'سجّل الدخول بحساب مسؤول معتمد ثم أعد الفحص.',
      fixScope: 'user-action',
    });
  }

  const permission = snapshot.permission;
  if (permission === 'denied') {
    causes.push({
      code: 'notification-permission-denied',
      title: 'إذن الإشعارات مرفوض',
      detail: 'المتصفح يرفض عرض الإشعارات لهذا الموقع، فلا يمكن أن يظهر أي إشعار.',
      stage: 'permission',
      confidence: 'confirmed',
      area: 'user',
      file: null,
      evidence: ['Notification.permission = denied'],
      fix: 'من إعدادات المتصفح: اسمح بالإشعارات لهذا الموقع ثم أعد الفحص.',
      fixScope: 'user-action',
    });
  } else if (permission === 'default') {
    causes.push({
      code: 'notification-permission-missing',
      title: 'الإذن لم يُطلب بعد',
      detail: 'لا يوجد إشعار مسموح قبل منح الإذن؛ التسجيل قد ينجح بلا صلاحية عرض.',
      stage: 'permission',
      confidence: 'confirmed',
      area: 'user',
      file: null,
      evidence: ['Notification.permission = default'],
      fix: 'فعّل الإشعارات من واجهة التطبيق (على iOS بعد التثبيت فقط).',
      fixScope: 'user-action',
    });
  }

  if (statusOf(stages, 'capabilities') === 'FAILED') {
    causes.push({
      code: 'platform-unsupported',
      title: 'المتصفح لا يدعم إشعارات الويب',
      detail: 'لا Notification أو لا Service Worker: لا مسار لاستقبال Push أو عرضه.',
      stage: 'capabilities',
      confidence: 'confirmed',
      area: 'device',
      file: null,
      evidence: [
        `Notification: ${snapshot.capabilities.notificationApi ? 'مدعوم' : 'غير مدعوم'}`,
        `Service Worker: ${snapshot.capabilities.serviceWorker ? 'مدعوم' : 'غير مدعوم'}`,
      ],
      fix: 'استخدم متصفحاً حديثاً (Chrome/Edge/Safari 16.4+)، أو ثبّت التطبيق على iPhone.',
      fixScope: 'user-action',
    });
  }

  if (statusOf(stages, 'pwa-install') === 'FAILED' && snapshot.platform.platform === 'ios') {
    causes.push({
      code: 'ios-not-installed',
      title: 'التطبيق غير مثبت على iPhone/iPad',
      detail: 'Web Push على iOS لا يعمل قبل «إضافة إلى الشاشة الرئيسية» والفتح من الأيقونة.',
      stage: 'pwa-install',
      confidence: 'confirmed',
      area: 'device',
      file: null,
      evidence: [`displayMode = ${snapshot.platform.displayMode}`, `OS = ${snapshot.platform.os}`],
      fix: 'Safari ← مشاركة ← إضافة إلى الشاشة الرئيسية، ثم افتح آني من الأيقونة وأعد الفحص.',
      fixScope: 'user-action',
    });
  }

  if (statusOf(stages, 'service-worker') === 'FAILED') {
    causes.push({
      code: 'service-worker-missing',
      title: 'عامل الخدمة غير مسجّل',
      detail: 'بلا عامل خدمة مسجّل على /firebase-messaging-sw.js لا يوجد من يستقبل Push في الخلفية.',
      stage: 'service-worker',
      confidence: 'confirmed',
      area: 'client',
      file: SW_FILE,
      evidence: [`التسجيلات = ${snapshot.serviceWorker.registrations.length}`],
      fix: 'أعد تفعيل الإشعارات من واجهة التطبيق؛ إن استمر الفشل فافحص مسار التسجيل ونطاقه.',
      fixScope: 'code',
    });
  }

  if (statusOf(stages, 'service-worker') === 'WARNING' && snapshot.serviceWorker.pingOk === false) {
    causes.push({
      code: 'service-worker-version-mismatch',
      title: 'عامل الخدمة المنشور لا يحمل جسر التشخيص',
      detail: 'التسجيل قائم لكن العامل لم يردّ على رسالة التشخيص، فالنسخة المنشورة أقدم من المستودع.',
      stage: 'service-worker',
      confidence: 'confirmed',
      area: 'server',
      file: SW_FILE,
      evidence: [snapshot.serviceWorker.pingDetail],
      fix: 'أعد نشر الواجهة (أو حدّث عامل الخدمة) ثم أعد الفحص.',
      fixScope: 'configuration',
    });
  }

  if (statusOf(stages, 'sw-source') === 'WARNING') {
    const source = findStage(stages, 'sw-source');
    causes.push({
      code: 'service-worker-source-mismatch',
      title: 'ملف عامل الخدمة المنشور لا يطابق المتوقع',
      detail: 'ملف العامل المنشور لا يحمل الأيقونة أو منع التكرار المتوقع، فقد تظهر الإشعارات بمربع فارغ أو مكررة.',
      stage: 'sw-source',
      confidence: 'likely',
      area: 'server',
      file: SW_FILE,
      evidence: (source?.evidence ?? []).map(item => `${item.label}: ${item.value}`),
      fix: 'تأكد أن النشر الأخير يحمل نسخة المستودع من public/firebase-messaging-sw.js.',
      fixScope: 'configuration',
    });
  }

  if (statusOf(stages, 'firebase-config') === 'FAILED') {
    causes.push({
      code: 'firebase-config-missing',
      title: 'إعدادات Firebase غير مضمّنة في البناء',
      detail: 'قيم إعداد تطبيق الويب ناقصة في الحزمة المنشورة، فلا يمكن تهيئة Messaging ولا إصدار رمز.',
      stage: 'firebase-config',
      confidence: 'confirmed',
      area: 'config',
      file: ENV_FILE,
      evidence: snapshot.firebase.missingKeys.length
        ? [`ناقص: ${snapshot.firebase.missingKeys.join(', ')}`]
        : ['مشروع Firebase مرفوض (المشروع القديم)'],
      fix: 'اضبط VITE_FIREBASE_* في بيئة البناء (Netlify/Render) ثم أعد النشر.',
      fixScope: 'configuration',
    });
  }

  if (statusOf(stages, 'vapid-key') === 'FAILED') {
    causes.push({
      code: 'vapid-key-missing',
      title: 'مفتاح VAPID غير مضبوط',
      detail: 'بدون مفتاح VAPID لا يصدر Firebase رمزاً، ولا يوجد اشتراك Push لهذا الجهاز.',
      stage: 'vapid-key',
      confidence: 'confirmed',
      area: 'config',
      file: ENV_FILE,
      evidence: ['VITE_FIREBASE_VAPID_KEY فارغ'],
      fix: 'أضف مفتاح VAPID العام من Firebase Console إلى متغيرات البناء ثم أعد النشر.',
      fixScope: 'configuration',
    });
  }

  if (statusOf(stages, 'fcm-token') === 'FAILED') {
    causes.push({
      code: 'fcm-token-failed',
      title: 'تعذر إصدار رمز FCM',
      detail: 'طلب الرمز فشل، فلا يوجد عنوان لهذا الجهاز في Firebase.',
      stage: 'fcm-token',
      confidence: 'confirmed',
      area: 'firebase',
      file: null,
      evidence: [snapshot.firebase.token.error || 'بلا رسالة من Firebase'],
      fix: 'راجع إعدادات Firebase وVAPID، وتأكد أن إشعارات Service Worker مسموحة.',
      fixScope: 'configuration',
    });
  }

  if (statusOf(stages, 'device-registration') === 'FAILED') {
    const noDevices = snapshot.devices.activeCount === 0;
    causes.push({
      code: noDevices ? 'no-active-devices' : 'installation-not-registered',
      title: noDevices ? 'لا أجهزة نشطة للمستلم' : 'هذا التثبيت غير مسجّل',
      detail: noDevices
        ? 'لا صف نشط في device_tokens للحساب: العامل لن يجد جهازاً يرسل إليه، وقد تبقى المهمة بلا تسليم.'
        : 'أجهزة الحساب مسجّلة، لكن معرّف هذا التثبيت غير موجود: إشعار هذا الجهاز لن يصل.',
      stage: 'device-registration',
      confidence: 'confirmed',
      area: 'supabase',
      file: null,
      evidence: [
        `الأجهزة النشطة = ${snapshot.devices.activeCount}`,
        `معرّف التثبيت = ${snapshot.installationIdPrefix || 'غير محفوظ محلياً'}`,
      ],
      fix: 'افتح واجهة الإشعارات في التطبيق واضغط التفعيل ليُسجَّل الجهاز (aani_register_device_token).',
      fixScope: 'user-action',
    });
  }

  if (statusOf(stages, 'device-duplicates') === 'WARNING') {
    causes.push({
      code: 'duplicate-device-registration',
      title: 'تسجيل مكرر للتثبيت نفسه',
      detail: 'أكثر من صف نشط للمعرّف نفسه: قد يصل الإشعار مرتين على الجهاز نفسه.',
      stage: 'device-duplicates',
      confidence: 'confirmed',
      area: 'supabase',
      file: null,
      evidence: [`عدد التكرار = ${snapshot.devices.duplicateInstallations}`],
      fix: 'راجع صفوف device_tokens لهذا الحساب وألغِ الزائد عبر aani_revoke_device_token.',
      fixScope: 'configuration',
    });
  }

  if (statusOf(stages, 'outbox-access') === 'UNSUPPORTED') {
    causes.push({
      code: 'outbox-not-observable',
      title: 'مهام الإرسال غير مقروءة من الواجهة',
      detail: 'notification_outbox بلا أي سياسة RLS للمستخدم؛ قراءتها تحتاج دالة الأداة الخادمية غير المنشورة بعد.',
      stage: 'outbox-access',
      confidence: 'confirmed',
      area: 'supabase',
      file: SQL_FILE,
      evidence: [snapshot.outbox.detail || 'الدالة غير موجودة'],
      fix: 'طبّق ملف SQL الأداة (بعد المراجعة) لتصبح المهام والأجهزة والجدولة مقروءة للمسؤول.',
      fixScope: 'configuration',
    });
  }

  if (statusOf(stages, 'outbox-states') === 'FAILED') {
    causes.push({
      code: 'outbox-failed-tasks',
      title: 'مهام إشعار فاشلة في الـOutbox',
      detail: 'العامل سجّل فشلاً نهائياً لمهمة: السبب مكتوب في last_error للصف.',
      stage: 'outbox-states',
      confidence: 'confirmed',
      area: 'server',
      file: null,
      evidence: snapshot.outbox.recent
        .filter(task => task.status === 'failed')
        .map(task => `${task.eventType}: ${task.lastError || 'بلا رسالة'}`),
      fix: 'اقرأ last_error للمهمة الفاشلة: قد يكون رمزاً غير صالح أو رفضاً من Firebase أو خطأ شبكة.',
      fixScope: 'external',
    });
  }

  if (statusOf(stages, 'outbox-states') === 'WARNING' && (snapshot.outbox.counts.pending ?? 0) > 0) {
    causes.push({
      code: 'outbox-pending-stuck',
      title: 'مهام لم تُعالج بعد',
      detail: 'توجد مهام pending: العامل إما لا يعمل، أو لم يحن وقتها، أو توقفت الجدولة.',
      stage: 'outbox-states',
      confidence: 'likely',
      area: 'server',
      file: null,
      evidence: [`pending = ${snapshot.outbox.counts.pending ?? 0}`],
      fix: 'تحقق من cron التشغيل ومن نشر push-outbox ثم شغّل العامل يدوياً مرة.',
      fixScope: 'external',
    });
  }

  if (statusOf(stages, 'cron') === 'WARNING') {
    causes.push({
      code: 'cron-not-running',
      title: 'الجدولة لا تعمل',
      detail: 'الجدولة معرّفة لكن لا تشغيل مسجّل لها، فالمهام تنتظر إلى ما لا نهاية.',
      stage: 'cron',
      confidence: 'likely',
      area: 'supabase',
      file: null,
      evidence: [snapshot.outbox.cron.detail || 'لا تشغيل مسجّل'],
      fix: 'أعد جدولة عامل الإرسال (pg_cron) أو استخدم مُشغّلاً خارجياً.',
      fixScope: 'configuration',
    });
  }

  if (statusOf(stages, 'push-worker') === 'UNCONFIRMED') {
    causes.push({
      code: 'push-worker-unconfirmed',
      title: 'عامل الإرسال غير مثبت',
      detail: 'لا مهمة أنهِيت بنجاح مسجّلة، فلا دليل على أن العامل يعمل أو أن الجدولة تستدعيه.',
      stage: 'push-worker',
      confidence: 'unresolved',
      area: 'server',
      file: 'supabase/functions/push-outbox/index.ts',
      evidence: [`المهام المقروءة = ${snapshot.outbox.recent.length}`],
      fix: 'أنشئ إشعاراً حقيقياً أو استخدم اختبار Push، ثم راجع status المهمة.',
      fixScope: 'external',
    });
  }

  if (statusOf(stages, 'firebase-response') === 'FAILED') {
    causes.push({
      code: 'firebase-rejected',
      title: 'Firebase رفض الطلب',
      detail: 'استجابة Firebase فاشلة للمهمة: الإرسال توقف قبل أي احتمال وصول.',
      stage: 'firebase-response',
      confidence: 'confirmed',
      area: 'firebase',
      file: 'supabase/functions/_shared/pushOutbox.ts',
      evidence: [findStage(stages, 'firebase-response')?.detail ?? ''],
      fix: 'اقرأ رمز خطأ Firebase في المهمة: رمز غير صالح، مشروع خاطئ، أو حساب خدمة ناقص.',
      fixScope: 'configuration',
    });
  }

  if (statusOf(stages, 'firebase-response') === 'SUCCESS' && statusOf(stages, 'push-received') !== 'SUCCESS') {
    causes.push({
      code: 'push-not-confirmed',
      title: 'Firebase قبل الطلب، ثم لا دليل على وصول Push',
      detail: 'قبول Firebase يعني قبول الطلب فقط: لا يثبت وصول الحدث إلى عامل الخدمة ولا عرض الإشعار.',
      stage: 'push-received',
      confidence: 'unresolved',
      area: 'firebase',
      file: null,
      evidence: [
        'استجابة Firebase = success',
        `استقبال Push = ${statusOf(stages, 'push-received') ?? 'NOT_TESTED'}`,
      ],
      fix: 'افحص وصول الحدث: عامل خدمة قديم، اشتراك Push منتهٍ، أو رمز أُلغي. لا تعتبر INFO من Firebase نجاحاً.',
      fixScope: 'external',
    });
  }

  if (statusOf(stages, 'notification-shown') === 'FAILED') {
    causes.push({
      code: 'show-notification-failed',
      title: 'وصل Push لكن العرض فشل',
      detail: 'الحدث وصل إلى عامل الخدمة، وفشل تنفيذ showNotification: لا إشعار مرئي.',
      stage: 'notification-shown',
      confidence: 'confirmed',
      area: 'client',
      file: SW_FILE,
      evidence: [(findStage(stages, 'notification-shown')?.evidence ?? []).map(item => item.value).join(' | ')],
      fix: 'افحص إذن الإشعارات داخل العامل وبيانات showNotification (أيقونة/وسم).',
      fixScope: 'code',
    });
  }

  if (statusOf(stages, 'notification-clicked') === 'NOT_TESTED' && statusOf(stages, 'notification-shown') === 'SUCCESS') {
    causes.push({
      code: 'click-not-confirmed',
      title: 'فتح التطبيق بعد الضغط لم يُختبر',
      detail: 'العرض نجح، لكن فتح المسار بعد الضغط يحتاج ضغطاً فعلياً على الإشعار.',
      stage: 'notification-clicked',
      confidence: 'unresolved',
      area: 'device',
      file: null,
      evidence: ['لم يُسجَّل حدث notification_clicked'],
      fix: 'اضغط الإشعار نفسه ثم أعد الفحص: يُسجَّل notification_clicked وفتح المسار.',
      fixScope: 'user-action',
    });
  }

  if (statusOf(stages, 'push-received') === 'WAITING_FOR_DEVICE') {
    causes.push({
      code: 'push-waiting-for-device',
      title: 'بانتظار دليل من الجهاز',
      detail: 'لا قناة لتأكيد لحظة وصول Push، ولن يُدَّعى الوصول بلا حدث مسجّل من عامل الخدمة.',
      stage: 'push-received',
      confidence: 'unresolved',
      area: 'device',
      file: null,
      evidence: ['لم يُسجَّل حدث push_received خلال المهلة'],
      fix: 'أعد الفحص بعد وصول إشعار حقيقي، أو استخدم اختبار Push مع دالة الاختبار المنشورة.',
      fixScope: 'external',
    });
  }

  if (statusOf(stages, 'outbox-task') === 'UNSUPPORTED') {
    causes.push({
      code: 'push-test-not-available',
      title: 'مسار الاختبار الحقيقي غير منشور',
      detail: 'لا دالة اختبار خادمية منشورة، فلا يمكن إنشاء مهمة إشعار اختبارية مقيّدة من الواجهة.',
      stage: 'outbox-task',
      confidence: 'confirmed',
      area: 'server',
      file: 'supabase/functions/notification-diagnostics-test/index.ts',
      evidence: ['دالة الاختبار غير منشورة'],
      fix: 'أضف دالة الاختبار الخادمية (موجودة في مصدر الأداة) بعد مراجعة صلاحياتها، ثم حدّث الصفحة.',
      fixScope: 'external',
    });
  }

  return causes;
}
