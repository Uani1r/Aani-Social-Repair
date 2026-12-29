/* ===== الضغط على الإشعار: يُسجَّل قبل استيراد مكتبات Firebase =====
 * توصية Firebase: سجّل `notificationclick` **قبل** `importScripts` لمكتبات
 * firebase-messaging، وإلا قد تستبدل المكتبة المعالج المخصص فلا يُفتح المسار.
 * الدوال المستخدمة هنا تصريحات دالة (تُرفع) وتعريفاتها في آخر الملف، فلا
 * تعتمد على ترتيب التنفيذ.
 * ===== */
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = localTarget(typeof event.notification.data?.url === 'string' ? event.notification.data.url : '/feed');
  const notificationId = typeof event.notification.data?.notification_id === 'string'
    ? event.notification.data.notification_id
    : '';
  if (notificationId) target.searchParams.set('pushNotificationId', notificationId);
  const targetUrl = target.href;

  // جسر تشخيص اختياري: يُسجّل الضغط فقط لإشعار اختباري يحمل diag_id.
  const diagnosticId = typeof event.notification.data?.diag_id === 'string' ? event.notification.data.diag_id : '';
  const clickedRecorded = diagnosticId
    ? aaniDiagnosticEvent({
      diagnosticId,
      stage: 'notification_clicked',
      at: Date.now(),
      tag: typeof event.notification.tag === 'string' ? event.notification.tag : '',
      detail: 'ضُغط الإشعار وفُتح المسار.',
    })
    : Promise.resolve();

  event.waitUntil(Promise.all([clickedRecorded, flushPendingDeliveries(), (async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      await client.focus();
      client.postMessage({ type: 'AANI_PUSH_CLICK', url: targetUrl });
      return;
    }
    await self.clients.openWindow(targetUrl);
  })()]));
});

importScripts('https://www.gstatic.com/firebasejs/13.0.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/13.0.0/firebase-messaging-compat.js');

const params = new URL(self.location.href).searchParams;
const firebaseConfig = {
  apiKey: params.get('apiKey') || '',
  authDomain: params.get('authDomain') || '',
  projectId: params.get('projectId') || '',
  messagingSenderId: params.get('messagingSenderId') || '',
  appId: params.get('appId') || '',
};

/* ===== إثبات تسليم الرسائل من الجهاز (delivery proof) =====
 * عنوان Supabase ومفتاحه العام (publishable) يأتيان في معاملات رابط العامل
 * (pushNotifications.ts)؛ لا جلسة مستخدم ولا سر خادم هنا. رمز التأكيد نفسه هو
 * الإذن: مقيد برسالة واحدة وجهاز واحد ومحدود الصلاحية، ولا يُرسل إلا مجزّأً
 * SHA-256 (aani_confirm_message_delivery لا تعرف الرمز الخام أصلاً).
 * ===== */
const supabaseBaseUrl = (params.get('supabaseUrl') || '').trim().replace(/\/+$/, '');
const supabaseAnonKey = (params.get('supabaseAnonKey') || '').trim();
const deliveryEndpoint = /^https:\/\//i.test(supabaseBaseUrl) && supabaseAnonKey
  ? `${supabaseBaseUrl}/rest/v1/rpc/aani_confirm_message_delivery`
  : '';

if (firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.messagingSenderId && firebaseConfig.appId) {
  firebase.initializeApp(firebaseConfig);
  const messaging = firebase.messaging();

  messaging.onBackgroundMessage(async payload => {
    const data = payload.data || {};
    const fallback = payload.notification || {};
    // العنوان والنص من data أولاً (يبنيها عامل الإرسال: data.title/body/url),
    // ثم payload.notification كاحتياطي. بلا هذا يظهر إشعار بعنوان افتراضي ونص فارغ.
    // العرض هنا **وحده**: عامل الإرسال يبني حمولة data-only لتسجيلات Web Push،
    // فلا يوجد عرض تلقائي من SDK يتكرر مع هذا العرض اليدوي.
    const title = firstText(data.title, fallback.title) || 'آني';
    const body = firstText(data.body, fallback.body);
    const target = localTarget(firstText(data.url) || '/feed');
    // معرّف الحدث الثابت: event_id من العامل، ثم معرّفات الحدث نفسها.
    const notificationId = firstText(data.event_id, data.notification_id, data.message_id, data.call_id);

    // وسم ثابت لكل حدث: إعادة استلام الحدث نفسه تستبدل الإشعار بدل تكديس
    // نسخة ثانية، ووسم بديل عندما لا يحمل الحدث معرّفاً.
    const tag = notificationId
      ? `aani-${notificationId}`
      : `aani-${firstText(data.type, data.event_type) || 'event'}:${firstText(data.reference_id, data.message_id, data.call_id) || 'general'}`;

    // الحجز الدائم في معاملة واحدة: يعيد معرّف المحاولة، أو null إن كان
    // الحدث معروضاً أو محجوزاً الآن.
    // وسم الذاكرة يُحجز بالوقت نفسه، فتحريره لاحقاً لا يمسّ وسم محاولة أحدث.
    const memoryAt = Date.now();
    const attempt = await takeOncePersistent(tag);
    // null يعني «معروض أو محجوز الآن» — لا يُستبدل أبداً بمعرّف محاولة.
    if (!attempt) return undefined;

    // نفس الحدث مرتين في عمر عامل الخدمة → إشعار واحد فقط (مع تحرير الحجز).
    if (!takeOnce(tag, memoryAt)) {
      await releasePersistentEvent(tag, attempt);
      return undefined;
    }

    // جسر تشخيص اختياري: يعمل فقط عندما يحمل الإشعار data.diag_id.
    // وعده يُنتظر مع معالجة الحدث، فلا ينتهي العامل قبل حفظ الاستقبال.
    const diagnosticId = firstText(data.diag_id);
    const receivedRecorded = diagnosticId
      ? aaniDiagnosticEvent({ diagnosticId, stage: 'push_received', at: Date.now(), tag, detail: 'استقبل العامل حدث Push.' })
      : Promise.resolve();

    // أيقونة الإشعار: الرمز الرسمي الأبيض وحده من الشعار 512×512 بخلفية شفافة
    // (PNG مشتقة من public/icons/aani-notification.svg) — لا صورة التطبيق
    // الملوّنة، ولا مربع برتقالي. ولا badge هنا: شريط حالة Android يرسم
    // الصور الملوّنة مربعاً مصمتاً.
    // وصورة صاحب الحدث (data.actor_avatar) تُعرض صورةً كبيرة عند توفرها فقط؛
    // وبلا صورة يبقى شعار آني هو الهوية، ولا تُستعمل صورة الشخص أيقونةَ تطبيق.
    const actorAvatar = firstText(data.actor_avatar);
    const actorName = firstText(data.actor_name);
    const options = {
      body,
      icon: '/icons/aani-notification.png',
      tag,
      renotify: false,
      data: {
        url: `${target.pathname}${target.search}${target.hash}`,
        notification_id: notificationId,
        ...(actorName ? { actor_name: actorName } : {}),
        // معرّف التشخيص يُحفظ داخل بيانات الإشعار ليقرأه معالج الضغط لاحقاً
        // ويربط الضغط بالتشغيل الصحيح. لا يُضاف لإشعار عادي بلا diag_id.
        ...(diagnosticId ? { diag_id: diagnosticId } : {}),
      },
    };
    if (actorAvatar) options.image = actorAvatar;

    const shown = self.registration.showNotification(title, options);

    // التأكيد بعد النجاح، والتحرير بعد الفشل (فيُعاد الحدث بدل ضياعه)،
    // وبمعرّف المحاولة نفسه فلا يؤثر مسار قديم على حجز أحدث.
    const confirmed = shown.then(
      () => confirmPersistentEvent(tag, attempt),
      () => {
        // فشل العرض: يُحرَّر الحجز الدائم **و** وسم الذاكرة، فيُعاد الحدث في
        // التسليم التالي بدل احتجازه دقيقة كاملة في خريطة recentlyShown.
        // التحرير بملكية المحاولة ووقتها، فلا يمسّ حجزاً أو بصمة أحدث.
        releaseOnce(tag, memoryAt);
        return releasePersistentEvent(tag, attempt);
      },
    );

    // إثبات التسليم إلى الخادم: يُستدل بوصول حدث Push إلى الجهاز **وعرض
    // الإشعار فعلاً**. فشل العرض أو غياب الرمز أو عنوان الخادم يعني عدم إثبات
    // التسليم، فلا يُسجَّل delivered_at. نجاح FCM وحده ليس دليلاً.
    const deliveryToken = firstText(data.delivery_token);
    const deliveryMessageId = firstText(data.message_id);
    const deliveryProof = firstText(data.type) === 'message' && deliveryToken && deliveryMessageId && deliveryEndpoint
      ? shown.then(
        () => aaniEnqueueDeliveryProof(deliveryToken, deliveryMessageId),
        () => undefined,
      )
      : Promise.resolve();
    // أي تأكيد معلّق من محاولة سابقة (انقطاع شبكة مثلاً) يُعاد إرساله الآن.
    const pendingDeliveryFlush = flushPendingDeliveries();

    // لا ينتهي معالج Push قبل اكتمال العرض وتأكيد الحجز، ولو بلا diag_id.
    // حفظ نتيجة العرض التشخيصي يُنتظر معه عند وجود diag_id.
    const recorded = diagnosticId
      ? shown.then(
        () => aaniDiagnosticEvent({ diagnosticId, stage: 'notification_shown', at: Date.now(), tag, detail: 'نُفِّذ showNotification.' }),
        () => aaniDiagnosticEvent({ diagnosticId, stage: 'notification_show_failed', at: Date.now(), tag, detail: 'فشل showNotification.' }),
      )
      : Promise.resolve();
    return Promise.all([receivedRecorded, shown, confirmed, recorded])
      .then(results => Promise.all([deliveryProof, pendingDeliveryFlush]).then(() => results));
  });
}

/**
 * منع الإشعار المكرر داخل عمر عامل الخدمة: بصمة قصيرة العمر (دقيقة) بعدد
 * محدود. لا تعتمد على الذاكرة وحدها لسياسة الإشعارات، لكنها تمنع نسختين
 * متتاليتين لنفس الحدث إذا أعاد المتصفح تسليم الدفعة.
 */
const recentlyShown = new Map();
const RECENT_LIMIT = 20;
const RECENT_TTL_MS = 60_000;

function takeOnce(key, at = Date.now()) {
  const now = at;
  for (const [storedKey, shownAt] of recentlyShown) {
    if (now - shownAt > RECENT_TTL_MS) recentlyShown.delete(storedKey);
  }
  if (recentlyShown.has(key)) return false;
  recentlyShown.set(key, now);
  while (recentlyShown.size > RECENT_LIMIT) {
    const oldest = recentlyShown.keys().next().value;
    recentlyShown.delete(oldest);
  }
  return true;
}

/**
 * تحرير وسم الذاكرة عند فشل العرض: يُحذف فقط إن كان الوسم ما زال الوسم
 * الذي حجزته هذه المحاولة (`at` نفسه)، فلا تُمسح بصمة حدث آخر ولا حجز محاولة
 * أحدث حلّ محلّها.
 */
function releaseOnce(key, at) {
  if (recentlyShown.get(key) === at) recentlyShown.delete(key);
}

/**
 * منع التكرار الدائم — حجز ذرّي في المخزن نفسه الذي تستخدمه الصفحة
 * (`aani-notifications` / `shown`، والمفتاح `key`، والحالة `claim` أو `shown`):
 *
 *   * `takeOncePersistent`: إضافة ذرّية واحدة (add) قبل العرض. تفشل إن كان
 *     الحدث معروضاً أو محجوزاً الآن، فلا يحجز مساران الحدث نفسه.
 *   * `confirmPersistentEvent`: بعد نجاح showNotification فقط.
 *   * `releasePersistentEvent`: عند فشل العرض، فيُعاد الحدث بدل ضياعه.
 *
 * الحجز المهجور يعود بعد 30 ثانية، والحدث المعروض يبقى 7 أيام. التقليم يحتفظ
 * بأحدث 500 بصمة حسب الوقت. أي فشل تخزين يعني «لا نمنع».
 */
const AANI_DEDUPE_DB = 'aani-notifications';
const AANI_DEDUPE_DB_VERSION = 1;
const AANI_DEDUPE_STORE = 'shown';
const AANI_DEDUPE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const AANI_DEDUPE_LIMIT = 500;
const AANI_DEDUPE_CLAIM_TTL_MS = 30_000;

function aaniAttemptToken() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    /* يُستخدم البديل */
  }
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * ينفّذ عملية على المخزن ويحسم الوعد **عند اكتمال المعاملة فقط**.
 *
 *   * `work` يحفظ نتيجته في متغيّر داخلي عبر `setResult`، ولا يحسم الوعد.
 *   * `transaction.oncomplete` يحسم بالنتيجة المحفوظة (أو `onFail` إن لم تُحفظ).
 *   * `transaction.onerror`/`onabort` يحسم بـ`onFail` (سياسة fail-open)، بلا
 *     ادّعاء نجاح الحفظ.
 *
 * فالحجز لا يسمح بعرض الإشعار قبل اكتمال معاملة الحجز، والتأكيد والتحرير
 * ينتظران اكتمال الكتابة فعلياً.
 */
function aaniDedupeRun(mode, work, onFail) {
  return new Promise(resolve => {
    // نتيجة `work` تُسجَّل صريحةً: `null` نتيجة صحيحة (رفض الحجز لأن الحدث
    // معروض أو محجوز)، وليست «لا نتيجة». لولا المؤشر لتحوّل رفض الحجز إلى
    // قيمة fail-open (معرّف محاولة) فيُعرض الحدث مرتين.
    let stored = null;
    let hasStoredResult = false;
    let settled = false;
    let db = null;
    const setResult = value => {
      stored = value;
      hasStoredResult = true;
    };
    const settle = value => {
      if (settled) return;
      settled = true;
      try {
        if (db) db.close();
      } catch {
        /* لا شيء */
      }
      resolve(value);
    };
    try {
      if (typeof indexedDB === 'undefined') {
        settle(onFail);
        return;
      }
      const request = indexedDB.open(AANI_DEDUPE_DB, AANI_DEDUPE_DB_VERSION);
      request.onupgradeneeded = () => {
        const opened = request.result;
        if (!opened.objectStoreNames.contains(AANI_DEDUPE_STORE)) {
          opened.createObjectStore(AANI_DEDUPE_STORE, { keyPath: 'key' });
        }
      };
      request.onerror = () => settle(onFail);
      request.onblocked = () => settle(onFail);
      request.onsuccess = () => {
        try {
          db = request.result;
          const transaction = db.transaction(AANI_DEDUPE_STORE, mode);
          // لا حسم قبل اكتمال المعاملة.
          transaction.oncomplete = () => settle(hasStoredResult ? stored : onFail);
          transaction.onerror = () => settle(onFail);
          transaction.onabort = () => settle(onFail);
          work(transaction.objectStore(AANI_DEDUPE_STORE), setResult);
        } catch {
          settle(onFail);
        }
      };
    } catch {
      settle(onFail);
    }
  });
}

/**
 * حجز ذرّي: قراءة السجل، تحديد انتهاء صلاحيته، حذفه إن انتهى، وإضافة حجز
 * بمعرّف محاولة — كلها في معاملة readwrite واحدة. يعيد معرّف المحاولة، أو
 * null إن كان الحدث معروضاً أو محجوزاً الآن.
 */
function takeOncePersistent(key) {
  if (!key) return Promise.resolve(null);
  const at = Date.now();
  const token = aaniAttemptToken();
  return aaniDedupeRun('readwrite', (store, finish) => {
    const get = store.get(key);
    get.onsuccess = () => {
      const record = get.result;
      const previous = record ? Number(record.at) || 0 : 0;
      const window = record && record.state === 'claim' ? AANI_DEDUPE_CLAIM_TTL_MS : AANI_DEDUPE_TTL_MS;
      const blocked = Boolean(record) && (at - previous < 0 || at - previous <= window);
      if (!blocked && record) {
        try {
          store.delete(key);
        } catch {
          /* يُضاف من جديد */
        }
      }

      let added = false;
      if (!blocked) {
        try {
          const add = store.add({ key, at, state: 'claim', token });
          add.onsuccess = () => { added = true; };
          add.onerror = event => {
            try {
              event.preventDefault();
              event.stopPropagation();
            } catch {
              /* لا شيء */
            }
          };
        } catch {
          added = false;
        }
      }

      // التقليم يحتفظ بأحدث 500 حسب الوقت. وهو داخل معاملة الحجز نفسها
      // (قاعدة واحدة متسلسلة)، ويُعيد قراءة كل صف قبل حذفه ويتحقق من أنه ما
      // زال نفسه (at/state/token) فلا يُحذف حجز أحدث على المفتاح نفسه.
      const all = store.getAll();
      all.onsuccess = () => {
        const rows = (all.result || []).slice().sort(
          (left, right) => (Number(right.at) || 0) - (Number(left.at) || 0),
        );
        rows.forEach((row, index) => {
          const rowAt = Number(row.at) || 0;
          const rowWindow = row.state === 'claim' ? AANI_DEDUPE_CLAIM_TTL_MS : AANI_DEDUPE_TTL_MS;
          if (index >= AANI_DEDUPE_LIMIT || at - rowAt > rowWindow) {
            const fresh = store.get(row.key);
            fresh.onsuccess = () => {
              const current = fresh.result;
              const unchanged = current
                && Number(current.at) === rowAt
                && current.state === row.state
                && (current.token || '') === (row.token || '');
              if (!unchanged) return;
              try {
                store.delete(row.key);
              } catch {
                /* لا شيء */
              }
            };
          }
        });
        finish(blocked ? null : (added ? token : null));
      };
      all.onerror = () => finish(blocked ? null : token);
    };
    get.onerror = () => finish(token);
  }, token).then(value => (value === null || value === undefined ? null : value));
}

/** تأكيد الحجز بعد نجاح العرض فقط، وبمعرّف المحاولة نفسه. */
function confirmPersistentEvent(key, token) {
  if (!key || !token) return Promise.resolve();
  return aaniDedupeRun('readwrite', (store, finish) => {
    const get = store.get(key);
    get.onsuccess = () => {
      const record = get.result;
      if (record && record.token === token) {
        try {
          store.put({ key, at: Date.now(), state: 'shown', token });
        } catch {
          /* لا شيء */
        }
      }
      finish(true);
    };
    get.onerror = () => finish(true);
  }, true).then(() => undefined);
}

/** تحرير الحجز عند فشل العرض، وبمعرّف المحاولة نفسه فقط. */
function releasePersistentEvent(key, token) {
  if (!key || !token) return Promise.resolve();
  return aaniDedupeRun('readwrite', (store, finish) => {
    const get = store.get(key);
    get.onsuccess = () => {
      const record = get.result;
      if (record && record.token === token) {
        try {
          store.delete(key);
        } catch {
          /* لا شيء */
        }
      }
      finish(true);
    };
    get.onerror = () => finish(true);
  }, true).then(() => undefined);
}


/** أول نص غير فارغ (بعد trim) — data أولاً ثم notification. */
function firstText(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function localTarget(path) {
  try {
    const target = new URL(path, self.location.origin);
    return target.origin === self.location.origin ? target : new URL('/feed', self.location.origin);
  } catch {
    return new URL('/feed', self.location.origin);
  }
}

// معالج `notificationclick` مسجَّل في أعلى الملف قبل استيراد مكتبات Firebase
// (انظر أول الملف): التسجيل هنا بعد importScripts قد يُستبدل بمعالج المكتبة.


/* ===== Aani Notification Diagnostics (اختياري — قابل للحذف بالكامل) =====
 * جسر تشخيص مستقل: يسجّل وصول Push وعرض الإشعار والضغط عليه في IndexedDB،
 * حتى والتطبيق مغلق. يعمل فقط عندما يحمل الإشعار data.diag_id.
 * لا يغيّر سلوك أي إشعار عادي، وأي فشل هنا يُهمل ولا يوقف العرض.
 * الحذف: امسح هذا القسم مع النداءات الثلاثة أعلاه (راجع REMOVAL.md).
 * ===== end Aani Notification Diagnostics ===== */
const AANI_DIAG_DB = 'aani-notification-diagnostics';
const AANI_DIAG_DB_VERSION = 1;
const AANI_DIAG_STORE = 'events';
const AANI_DIAG_PING = 'AANI_DIAG_PING';
const AANI_DIAG_PONG = 'AANI_DIAG_PONG';
const AANI_DIAG_DISPLAY_TEST = 'AANI_DIAG_DISPLAY_TEST';

/** يكتب حدث تشخيص في IndexedDB ويعيد وعداً يحسم بعد إتمام الكتابة أو فشلها.
 *  لا يرمي أبداً: الفشل يُحسم كنجاح صامت كي لا يوقف عرض الإشعار. */
function aaniDiagnosticEvent(entry) {
  return new Promise(resolve => {
    try {
      if (!entry || typeof entry.diagnosticId !== 'string' || !entry.diagnosticId) {
        resolve();
        return;
      }
      if (typeof indexedDB === 'undefined') {
        resolve();
        return;
      }
      const request = indexedDB.open(AANI_DIAG_DB, AANI_DIAG_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(AANI_DIAG_STORE)) {
          const store = db.createObjectStore(AANI_DIAG_STORE, { keyPath: 'id', autoIncrement: true });
          store.createIndex('diagnosticId', 'diagnosticId', { unique: false });
        }
      };
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
      request.onsuccess = () => {
        try {
          const db = request.result;
          const transaction = db.transaction(AANI_DIAG_STORE, 'readwrite');
          transaction.objectStore(AANI_DIAG_STORE).add({
            diagnosticId: entry.diagnosticId,
            stage: typeof entry.stage === 'string' ? entry.stage : 'push_received',
            at: typeof entry.at === 'number' ? entry.at : Date.now(),
            detail: typeof entry.detail === 'string' ? entry.detail.slice(0, 200) : '',
            tag: typeof entry.tag === 'string' ? entry.tag : '',
          });
          transaction.oncomplete = () => {
            try {
              db.close();
            } catch {
              /* لا شيء */
            }
            resolve();
          };
          transaction.onerror = () => {
            try {
              db.close();
            } catch {
              /* لا شيء */
            }
            resolve();
          };
          transaction.onabort = () => {
            try {
              db.close();
            } catch {
              /* لا شيء */
            }
            resolve();
          };
        } catch {
          resolve();
        }
      };
    } catch {
      resolve();
    }
  });
}

/** رسائل التشخيص من النافذة: فحص الاتصال واختبار عرض محلي. */
self.addEventListener('message', event => {
  const message = event.data;
  const port = event.ports && event.ports[0] ? event.ports[0] : null;
  if (!message || typeof message !== 'object') return;

  if (message.type === AANI_DIAG_PING) {
    if (port) port.postMessage({ type: AANI_DIAG_PONG });
    return;
  }

  if (message.type !== AANI_DIAG_DISPLAY_TEST || typeof message.diagnosticId !== 'string') return;
  const diagnosticId = message.diagnosticId;
  const tag = `aani-diag-${diagnosticId}`;
  const shown = self.registration.showNotification('اختبار إشعارات آني', {
    body: 'إشعار تشخيصي بلا محتوى خاص.',
    icon: '/icons/aani-notification.png',
    tag,
    renotify: false,
    data: {
      diag_id: diagnosticId,
      notification_id: diagnosticId,
      url: `/admin/notification-diagnostics?diag=${encodeURIComponent(diagnosticId)}`,
    },
  });
  const recorded = shown.then(
    () => aaniDiagnosticEvent({ diagnosticId, stage: 'notification_shown', at: Date.now(), tag, detail: 'عرض محلي من عامل الخدمة.' }),
    () => aaniDiagnosticEvent({ diagnosticId, stage: 'notification_show_failed', at: Date.now(), tag, detail: 'فشل العرض المحلي.' }),
  );
  const work = Promise.all([shown, recorded]).then(
    () => {
      if (port) port.postMessage({ ok: true });
    },
    () => {
      if (port) port.postMessage({ ok: false, error: 'فشل showNotification' });
    },
  );
  if (typeof event.waitUntil === 'function') event.waitUntil(work);
});

/* ===== Aani Delivery Proof (إثبات تسليم الرسائل من الجهاز) =====
 * يعمل والتطبيق مغلق تماماً: بمجرد وصول حدث Push وعرض الإشعار فعلاً يُحفظ
 * تأكيد التسليم في IndexedDB ثم يُرسل إلى aani_confirm_message_delivery.
 *
 *   * الرمز القادم في الإشعار يُجزّأ SHA-256؛ التجزئة وحدها هي ما يُحفظ ويُرسل.
 *   * كل (رسالة، جهاز) له صف واحد في الطابور (المفتاح = التجزئة)، فوصول الحدث
 *     نفسه مرتين لا ينتج تأكيدين ولا مخزنَين مكررين.
 *   * فشل الشبكة يبقي التأكيد في الطابور ويعيد المحاولة بتباعد متزايد عند
 *     أي استيقاظ لاحق للعامل (Push أو ضغط إشعار)، بسقف محاولات فلا حلقة.
 *   * فشل العرض أو غياب الرمز أو غياب عنوان الخادم = لا تأكيد إطلاقاً.
 * ===== */
const AANI_DELIVERY_DB = 'aani-delivery';
const AANI_DELIVERY_DB_VERSION = 1;
const AANI_DELIVERY_STORE = 'pending';
const AANI_DELIVERY_MAX_ATTEMPTS = 8;
const AANI_DELIVERY_BASE_DELAY_MS = 5_000;
const AANI_DELIVERY_MAX_DELAY_MS = 60 * 60 * 1000;
const AANI_DELIVERY_BATCH = 10;

/** تجزئة SHA-256 hex للرمز. عند غياب crypto.subtle تعود '' (فلا تأكيد). */
function aaniDeliveryTokenHash(token) {
  return new Promise(resolve => {
    try {
      if (typeof crypto === 'undefined' || !crypto.subtle || typeof TextEncoder === 'undefined') {
        resolve('');
        return;
      }
      crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)).then(
        digest => {
          let hex = '';
          const bytes = new Uint8Array(digest);
          for (let index = 0; index < bytes.length; index += 1) {
            hex += bytes[index].toString(16).padStart(2, '0');
          }
          resolve(hex);
        },
        () => resolve(''),
      );
    } catch {
      resolve('');
    }
  });
}

/**
 * ينفّذ عملية على مخزن التأكيدات ويحسم الوعد عند اكتمال المعاملة فقط،
 * بالقواعد نفسها المتبعة في مخزن منع التكرار: fail-open عند تعذر IndexedDB.
 */
function aaniDeliveryRun(mode, work, onFail) {
  return new Promise(resolve => {
    let stored = null;
    let hasStoredResult = false;
    let settled = false;
    let db = null;
    const setResult = value => {
      stored = value;
      hasStoredResult = true;
    };
    const settle = value => {
      if (settled) return;
      settled = true;
      try {
        if (db) db.close();
      } catch {
        /* لا شيء */
      }
      resolve(value);
    };
    try {
      if (typeof indexedDB === 'undefined') {
        settle(onFail);
        return;
      }
      const request = indexedDB.open(AANI_DELIVERY_DB, AANI_DELIVERY_DB_VERSION);
      request.onupgradeneeded = () => {
        const opened = request.result;
        if (!opened.objectStoreNames.contains(AANI_DELIVERY_STORE)) {
          opened.createObjectStore(AANI_DELIVERY_STORE, { keyPath: 'tokenHash' });
        }
      };
      request.onerror = () => settle(onFail);
      request.onblocked = () => settle(onFail);
      request.onsuccess = () => {
        try {
          db = request.result;
          const transaction = db.transaction(AANI_DELIVERY_STORE, mode);
          transaction.oncomplete = () => settle(hasStoredResult ? stored : onFail);
          transaction.onerror = () => settle(onFail);
          transaction.onabort = () => settle(onFail);
          work(transaction.objectStore(AANI_DELIVERY_STORE), setResult);
        } catch {
          settle(onFail);
        }
      };
    } catch {
      settle(onFail);
    }
  });
}

/** إرسال تأكيد واحد إلى الخادم: يعيد true فقط عند استجابة 2xx. */
function aaniPostDeliveryProof(tokenHash) {
  if (!deliveryEndpoint || !tokenHash) return Promise.resolve(false);
  return fetch(deliveryEndpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      apikey: supabaseAnonKey,
      authorization: `Bearer ${supabaseAnonKey}`,
    },
    body: JSON.stringify({ p_token_hash: tokenHash }),
  }).then(response => Boolean(response) && response.ok, () => false);
}

/** حفظ تأكيد جديد في الطابور (مرة واحدة لكل تجزئة)، ثم محاولة إرساله. */
function aaniEnqueueDeliveryProof(token, messageId) {
  if (!deliveryEndpoint) return Promise.resolve();
  return aaniDeliveryTokenHash(token).then(tokenHash => {
    if (!tokenHash) return undefined;
    return aaniDeliveryRun('readwrite', (store, finish) => {
      const get = store.get(tokenHash);
      get.onsuccess = () => {
        if (!get.result) {
          try {
            store.put({
              tokenHash,
              messageId: typeof messageId === 'string' ? messageId : '',
              at: Date.now(),
              attempts: 0,
              nextAt: 0,
            });
          } catch {
            /* لا شيء */
          }
        }
        finish(true);
      };
      get.onerror = () => finish(true);
    }, true).then(() => undefined);
  }).then(() => flushPendingDeliveries());
}

/** قراءة التأكيدات المستحقة الآن (بلا كتابة: معاملة قراءة وحدها). */
function aaniReadDueDeliveries() {
  return aaniDeliveryRun('readonly', (store, finish) => {
    const all = store.getAll();
    all.onsuccess = () => {
      const now = Date.now();
      const rows = (all.result || [])
        .filter(row => row && typeof row.tokenHash === 'string')
        .filter(row => (Number(row.nextAt) || 0) <= now)
        .slice(0, AANI_DELIVERY_BATCH);
      finish(rows);
    };
    all.onerror = () => finish([]);
  }, []);
}

/** إنهاء تأكيد بعد المحاولة: حذف عند النجاح، أو جدولة إعادة محاولة محدودة. */
function aaniSettleDeliveryProof(row, delivered) {
  return aaniDeliveryRun('readwrite', (store, finish) => {
    try {
      if (delivered) {
        store.delete(row.tokenHash);
        finish(true);
        return;
      }
      const attempts = (Number(row.attempts) || 0) + 1;
      if (attempts >= AANI_DELIVERY_MAX_ATTEMPTS) {
        store.delete(row.tokenHash);
        finish(true);
        return;
      }
      const delay = Math.min(
        AANI_DELIVERY_BASE_DELAY_MS * 2 ** (attempts - 1),
        AANI_DELIVERY_MAX_DELAY_MS,
      );
      store.put({ ...row, attempts, nextAt: Date.now() + delay });
      finish(true);
    } catch {
      finish(false);
    }
  }, false);
}

/** إرسال كل التأكيدات المستحقة تباعاً؛ لا يرمي أبداً ولا يعطّل معالج Push. */
function flushPendingDeliveries() {
  if (!deliveryEndpoint) return Promise.resolve();
  return aaniReadDueDeliveries()
    .then(rows => {
      let chain = Promise.resolve();
      (Array.isArray(rows) ? rows : []).forEach(row => {
        chain = chain
          .then(() => aaniPostDeliveryProof(row.tokenHash))
          .then(delivered => aaniSettleDeliveryProof(row, delivered));
      });
      return chain;
    })
    .catch(() => undefined);
}
