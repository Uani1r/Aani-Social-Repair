import { maskIdentifier } from './diagnostics.security';
import { inspectWorkerSource } from './diagnostics.service-worker';
import type { EvidenceItem, Snapshot, StageResult, StageStatus } from './diagnostics.types';

/**
 * تحويل اللقطة (بيانات حقيقية مجمّعة) إلى مراحل بحالات صريحة.
 *
 * قواعد ثابتة: الدليل أولاً، ولا SUCCESS بلا دليل، وكل سبب توقف يُشرح
 * بالعربية مع الإشارة إلى ما لم يمكن فحصه.
 */

function stage(
  id: StageResult['id'],
  status: StageStatus,
  detail: string,
  evidence: EvidenceItem[] = [],
  at: string | null = null,
): StageResult {
  return { id, status, detail, evidence, at };
}

function nowIso(now: number): string {
  return new Date(now).toISOString();
}

/** المراحل المحلية: ما يمكن إثباته من هذا الجهاز قبل أي إرسال. */
export function collectLocalStages(snapshot: Snapshot, now: number = Date.now()): StageResult[] {
  const at = nowIso(now);
  const stages: StageResult[] = [];
  const { platform, capabilities, serviceWorker, firebase, devices, outbox, permission } = snapshot;

  stages.push(snapshot.user.signedIn
    ? stage('supabase-connection', 'SUCCESS', 'الجلسة نشطة والاتصال بقاعدة البيانات متاح.', [
      { label: 'الحساب', value: snapshot.user.userIdPrefix || '—' },
    ], at)
    : stage('supabase-connection', 'FAILED', 'لا جلسة نشطة: أكثر مراحل الفحص تحتاج حساباً مسجّلاً.', [], at));

  if (permission === 'granted') {
    stages.push(stage('permission', 'SUCCESS', 'إذن الإشعارات ممنوح لهذا المتصفح.', [], at));
  } else if (permission === 'denied') {
    stages.push(stage('permission', 'FAILED', 'إذن الإشعارات مرفوض: لا يمكن عرض أي إشعار حتى يُسمح به.', [], at));
  } else if (permission === 'default') {
    stages.push(stage('permission', 'WARNING', 'لم يُطلب الإذن بعد، فلا يوجد إشعار مسموح.', [], at));
  } else {
    stages.push(stage('permission', 'UNSUPPORTED', 'هذا المتصفح لا يوفّر واجهة الإشعارات.', [], at));
  }

  if (!capabilities.notificationApi || !capabilities.serviceWorker) {
    stages.push(stage('capabilities', 'FAILED', 'المتصفح لا يدعم واجهة أو عاملاً لازماً لإشعارات الويب.', [
      { label: 'Notification', value: capabilities.notificationApi ? 'مدعوم' : 'غير مدعوم' },
      { label: 'Service Worker', value: capabilities.serviceWorker ? 'مدعوم' : 'غير مدعوم' },
    ], at));
  } else if (!capabilities.pushManager) {
    stages.push(stage('capabilities', 'WARNING', 'لا توجد واجهة PushManager: مسار الاشتراك المباشر غير متاح.', [
      { label: 'PushManager', value: 'غير مدعوم' },
    ], at));
  } else if (!capabilities.indexedDb) {
    stages.push(stage('capabilities', 'WARNING', 'IndexedDB غير متاح: لا يمكن تسجيل وصول Push أثناء إغلاق التطبيق.', [], at));
  } else {
    stages.push(stage('capabilities', 'SUCCESS', 'واجهات الإشعارات وعامل الخدمة وPush متاحة.', [
      { label: 'Firebase Messaging', value: capabilities.firebaseMessagingSupport === null ? 'لم يُحدد' : capabilities.firebaseMessagingSupport ? 'مدعوم' : 'غير مدعوم' },
    ], at));
  }

  if (platform.platform === 'ios') {
    if (!platform.pwaInstalled) {
      stages.push(stage('pwa-install', 'FAILED', 'على iPhone/iPad لا يعمل Web Push قبل التثبيت على الشاشة الرئيسية والفتح من الأيقونة.', [
        { label: 'الإصدار', value: platform.os },
        { label: 'وضع العرض', value: platform.displayMode },
      ], at));
    } else {
      stages.push(stage('pwa-install', 'SUCCESS', 'التطبيق مثبت ويعمل بوضع standalone على iOS.', [
        { label: 'وضع العرض', value: platform.displayMode },
      ], at));
    }
  } else if (platform.platform === 'android') {
    stages.push(platform.pwaInstalled
      ? stage('pwa-install', 'SUCCESS', 'التطبيق مثبت ويعمل بوضع standalone على Android.', [], at)
      : stage('pwa-install', 'WARNING', 'التطبيق يعمل في المتصفح على Android: Push يعمل عادة، لكن التثبيت يضمن السلوك الأفضل.', [], at));
  } else {
    stages.push(stage('pwa-install', 'NOT_TESTED', 'التثبيت ليس شرطاً لإشعارات الويب على هذا النظام.', [], at));
  }

  if (!serviceWorker.supported) {
    stages.push(stage('service-worker', 'FAILED', 'المتصفح لا يدعم عوامل الخدمة: لا استقبال Push.', [], at));
  } else if (!serviceWorker.messagingWorkerRegistered) {
    stages.push(stage('service-worker', 'FAILED', 'لا تسجيل لعامل الخدمة على /firebase-messaging-sw.js.', [
      { label: 'التسجيلات', value: String(serviceWorker.registrations.length) },
    ], at));
  } else if (!serviceWorker.registrations.some(registration => registration.state === 'active')) {
    stages.push(stage('service-worker', 'WARNING', 'عامل الخدمة مسجّل لكنه ليس في حالة active بعد.', [
      { label: 'الحالة', value: serviceWorker.registrations.map(registration => registration.state).join(', ') },
    ], at));
  } else if (serviceWorker.pingOk === false) {
    stages.push(stage('service-worker', 'WARNING', 'عامل الخدمة مسجّل ونشط، لكنه لم يردّ على رسالة التشخيص (نسخة منشورة قديمة؟).', [
      { label: 'النطاق', value: serviceWorker.activeScope || '—' },
      { label: 'الرد', value: serviceWorker.pingDetail },
    ], at));
  } else {
    stages.push(stage('service-worker', 'SUCCESS', 'عامل الخدمة مسجّل ونشط ويستجيب للرسائل.', [
      { label: 'النطاق', value: serviceWorker.activeScope || '—' },
    ], at));
  }

  if (serviceWorker.fetchError && !serviceWorker.messagingWorkerSource) {
    stages.push(stage('sw-source', 'NOT_TESTED', 'تعذر جلب ملف عامل الخدمة المنشور للنص.', [
      { label: 'الخطأ', value: serviceWorker.fetchError },
    ], at));
  } else if (!serviceWorker.messagingWorkerSource) {
    stages.push(stage('sw-source', 'NOT_TESTED', 'لم يُقرأ ملف عامل الخدمة.', [], at));
  } else {
    const inspection = inspectWorkerSource(serviceWorker.messagingWorkerSource);
    stages.push(inspection.ok
      ? stage('sw-source', 'SUCCESS', 'ملف العامل المنشور يحمل منع التكرار وحارس التكرار وجسر التشخيص.', [
        { label: 'الحجم', value: `${(serviceWorker.messagingWorkerSource ?? '').length} محرف` },
      ], at)
      : stage('sw-source', 'WARNING', 'ملف العامل المنشور لا يحمل ما تتوقعه الأداة: نسخة قديمة أو ناقصة.', [
        { label: 'ناقص', value: inspection.missing.join(' | ') },
      ], at));
  }

  if (!firebase.configured) {
    stages.push(stage('firebase-config', 'FAILED', 'إعدادات Firebase العامة ناقصة في البناء المنشور: لا يمكن إصدار رمز.', [
      { label: 'ناقص', value: firebase.missingKeys.length ? firebase.missingKeys.join(', ') : 'مشروع Firebase مرفوض' },
    ], at));
  } else {
    stages.push(stage('firebase-config', 'SUCCESS', 'إعدادات Firebase العامة مكتملة.', [
      { label: 'المشروع', value: firebase.projectId || '—' },
    ], at));
  }

  stages.push(firebase.hasVapidKey
    ? stage('vapid-key', 'SUCCESS', 'مفتاح VAPID العام مضبوط.', [], at)
    : stage('vapid-key', 'FAILED', 'مفتاح VAPID العام غير مضبوط: لا رمز FCM ولا Push.', [], at));

  if (!firebase.sdkLoaded) {
    stages.push(stage('messaging-init', firebase.configured ? 'NOT_TESTED' : 'FAILED',
      firebase.configured ? 'لم تُهيّأ Messaging لأن الإذن أو عامل الخدمة غير جاهز.' : 'لا تُهيّأ Messaging بإعدادات ناقصة.',
      [], at));
  } else {
    stages.push(firebase.supported === true
      ? stage('messaging-init', 'SUCCESS', 'تم تحميل Firebase Messaging وتهيئته.', [], at)
      : stage('messaging-init', 'UNSUPPORTED', 'Firebase Messaging غير مدعوم في هذا المتصفح.', [], at));
  }

  if (firebase.token.ok) {
    stages.push(stage('fcm-token', 'SUCCESS', 'صدر رمز FCM لهذا الجهاز.', [
      { label: 'طول الرمز', value: String(firebase.token.length) },
    ], at));
  } else if (firebase.token.length > 0) {
    stages.push(stage('fcm-token', 'WARNING', 'صدر رمز لكنه لا يطابق الشكل المتوقع.', [
      { label: 'الطول', value: String(firebase.token.length) },
    ], at));
  } else {
    stages.push(stage('fcm-token', firebase.token.error ? 'FAILED' : 'NOT_TESTED',
      firebase.token.error || 'لم يُطلب رمز في هذا الفحص.',
      [], at));
  }

  if (!devices.supported) {
    stages.push(stage('device-registration', 'NOT_TESTED', devices.detail || 'تعذر فحص الأجهزة.', [], at));
  } else if (devices.activeCount === 0) {
    stages.push(stage('device-registration', 'FAILED', 'لا جهاز نشطاً مسجّلاً لهذا الحساب في device_tokens.', [
      { label: 'الصفوف', value: String(devices.rows.length) },
    ], at));
  } else if (!snapshot.installationIdPrefix) {
    stages.push(stage('device-registration', 'WARNING', 'توجد أجهزة نشطة، لكن هذا التثبيت بلا معرّف محلي فلا يمكن مطابقته.', [
      { label: 'الأنشطة', value: String(devices.activeCount) },
    ], at));
  } else if (!devices.currentInstallationRegistered) {
    stages.push(stage('device-registration', 'FAILED', 'أجهزة الحساب موجودة، لكن هذا التثبيت تحديداً غير مسجّل: لن يصل إشعاره.', [
      { label: 'التثبيت', value: snapshot.installationIdPrefix },
      { label: 'الأنشطة', value: String(devices.activeCount) },
    ], at));
  } else {
    stages.push(stage('device-registration', 'SUCCESS', 'هذا التثبيت مسجّل ونشط في device_tokens.', [
      { label: 'التثبيت', value: snapshot.installationIdPrefix },
      { label: 'آخر نشاط', value: devices.rows.find(row => row.installationIdPrefix === snapshot.installationIdPrefix)?.lastSeenAt ?? '—' },
    ], at));
  }

  stages.push(devices.duplicateInstallations === 0
    ? stage('device-duplicates', devices.supported ? 'SUCCESS' : 'NOT_TESTED',
      devices.supported ? 'لا تكرار لتسجيل التثبيت نفسه.' : 'لا قراءة للأجهزة.', [], at)
    : stage('device-duplicates', 'WARNING', 'يوجد تكرار في تسجيل التثبيت نفسه — قد يصل الإشعار أكثر من مرة.', [
      { label: 'التكرار', value: String(devices.duplicateInstallations) },
    ], at));

  stages.push(outbox.supported
    ? stage('outbox-access', 'SUCCESS', 'قراءة مهام الإرسال متاحة عبر دالة الأداة الخادمية.', [], at)
    : stage('outbox-access', 'UNSUPPORTED', outbox.detail, [], at));

  if (outbox.supported) {
    const pending = outbox.counts.pending ?? 0;
    const processing = outbox.counts.processing ?? 0;
    const failed = outbox.counts.failed ?? 0;
    const sent = outbox.counts.sent ?? 0;
    const total = pending + processing + failed + sent;
    const details = [
      { label: 'pending', value: String(pending) },
      { label: 'processing', value: String(processing) },
      { label: 'sent', value: String(sent) },
      { label: 'failed', value: String(failed) },
    ];
    if (total === 0) stages.push(stage('outbox-states', 'WARNING', 'لا مهام إشعار لهذا الحساب: لا شيء يُقاس.', details, at));
    else if (failed > 0) stages.push(stage('outbox-states', 'FAILED', 'توجد مهام فاشلة في الـOutbox: الإرسال توقف عند سبب مسجّل.', details, at));
    else if (pending > 0) stages.push(stage('outbox-states', 'WARNING', 'توجد مهام لم تُعالج بعد: العامل قد لا يعمل.', details, at));
    else stages.push(stage('outbox-states', 'SUCCESS', 'كل المهام عولجت بنجاح.', details, at));
  } else {
    stages.push(stage('outbox-states', 'UNSUPPORTED', 'حالات المهام غير مقروءة من الواجهة قبل نشر دالة الأداة.', [], at));
  }

  if (!outbox.supported) {
    stages.push(stage('push-worker', 'UNSUPPORTED', 'لا دليل على العامل من الواجهة قبل نشر دالة الأداة.', [], at));
  } else if (outbox.recent.some(task => task.status === 'sent')) {
    stages.push(stage('push-worker', 'SUCCESS', 'العامل أنهى مهاماً بنجاح (status = sent).', [
      { label: 'آخر مهمة', value: outbox.recent[0]?.status ?? '—' },
    ], at));
  } else if (outbox.recent.some(task => task.status === 'processing')) {
    stages.push(stage('push-worker', 'UNCONFIRMED', 'مهمة قيد المعالجة الآن: العامل يعمل لكن الإنهاء لم يُلاحظ.', [
      { label: 'المحاولات', value: String(outbox.recent[0]?.attempts ?? 0) },
    ], at));
  } else {
    stages.push(stage('push-worker', 'UNCONFIRMED', 'لا مهام أنهِيت بعد: لا يمكن الجزم بأن العامل يعمل.', [], at));
  }

  stages.push(outbox.cron.available
    ? (outbox.cron.lastRun
      ? stage('cron', 'SUCCESS', 'الجدولة موجودة ولها تشغيل مسجّل.', [
        { label: 'آخر تشغيل', value: outbox.cron.lastRun },
      ], at)
      : stage('cron', 'WARNING', 'الجدولة معرّفة لكن لا تشغيل مسجّل: لا عامل يعمل دورياً.', [{
        label: 'التفصيل', value: outbox.cron.detail,
      }], at))
    : stage('cron', 'UNSUPPORTED', outbox.cron.detail, [], at));

  if (snapshot.installationIdPrefix) {
    const registration = stages.find(item => item.id === 'device-registration');
    if (registration) {
      registration.evidence = [
        ...registration.evidence,
        { label: 'التثبيت', value: maskIdentifier(snapshot.installationIdPrefix) },
      ];
    }
  }

  return stages;
}
