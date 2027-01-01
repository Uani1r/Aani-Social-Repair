/**
 * عامل إرسال notification_outbox إلى أجهزة المستلم عبر FCM HTTP v1.
 *
 * هذا الملف نقي وقابل للاختبار: كل تعامل مع Supabase أو Firebase أو الشبكة
 * يمرّ عبر قوالب تُحقن، فلا شبكة ولا أسرار في الاختبارات.
 *
 * القواعد:
 *   * الحجز بـaani_claim_notification_outbox (FOR UPDATE SKIP LOCKED)، فلا
 *     يعالج عاملان المهمة نفسها.
 *   * لكل جهاز صف تسليم مستقل (notification_outbox_deliveries) بمفتاح فريد
 *     (outbox_id, device_token_id): إعادة المحاولة ترسل فقط لما لم ينجح بعد.
 *   * حمولة FCM تحمل معرّفات ونوعاً وحقول عرض عامة (title, body, url) فقط —
 *     لا نص رسالة ولا محتوى مكالمة ولا وسائط.
 *   * لا تُسجَّل الرموز ولا الأسرار ولا محتوى الرسائل في أي سجل.
 */

export type OutboxTask = {
  id: string;
  recipient_user_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  attempts?: number;
  /**
   * وقت إنشاء المهمة (ms). يُستخدم لقياس تأخر العامل وحده
   * (`task_age_ms`)، ولا يُسجَّل أي محتوى رسالة أو رمز.
   */
  createdAtMs?: number;
};

export type DeviceTokenRow = {
  id: string;
  token: string;
  platform: string;
  provider: string;
  /**
   * وسائط التسجيل كما كتبها العميل (`aani-social`، surface). تُقرأ لتحديد نوع
   * التسجيل فقط، ولا تُسجَّل ولا تُرسل. غيابها يعني Web Push للتسجيلات fcm،
   * لأن هذا العميل لا يسجّل FCM أصلياً (لا @capacitor/push-notifications).
   */
  metadata?: Record<string, unknown>;
};

export type DeliveryRow = {
  id: string;
  outbox_id: string;
  device_token_id: string;
  status: string;
};

export type SendOutcome = {
  ok: boolean;
  status: number;
  invalidToken?: boolean;
  retryable?: boolean;
  providerMessageId?: string;
  error?: string;
};

export type DeliveryCompletion = {
  id: string;
  /**
   * هوية تشغيل العامل الفريدة التي حجزت المهمة: شرط ملكية القفل في القاعدة.
   */
  worker: string;
  /**
   * sent: نجح الإرسال. skipped: رمز غير صالح/جهاز غائب. failed: فشل نهائي.
   * pending: فشل مؤقت — يعود للمحاولة القادمة، والأجهزة التي نجحت لا تُعاد.
   */
  status: 'sent' | 'skipped' | 'failed' | 'pending';
  error?: string;
  providerMessageId?: string;
  revokeToken?: boolean;
};

export type OutboxCompletion = {
  id: string;
  status: 'sent' | 'failed';
  worker: string;
  error?: string;
  providerMessageId?: string;
  retryDelaySeconds?: number;
};

export type LogEntry = Record<string, string | number | boolean | null>;

/**
 * صاحب الحدث كما يُحمَّل من الخادم: أقل ما يكفي لعرض الهوية.
 * name محسوب على الخادم من profiles: display_name ثم full_name ثم username.
 * لا يأتي أي اسم أو صورة من العميل، ولا يُرسل UUID بدل الاسم.
 */
export type ActorProfile = {
  id: string;
  name: string;
  avatarUrl: string;
};

/**
 * طلب بوابة التفويض الخادمية لصف تسليم واحد: معرّفات فقط. المستلم والمتصل
 * والمكالمة تقرؤها القاعدة من سجلاتها، فلا يُرسل العامل أي دليل مستقل.
 */
export type DispatchAuthorizationRequest = {
  outboxId: string;
  deliveryId: string;
  worker: string;
};

/**
 * نتيجة البوابة: allowed=true وحدها تسمح بالإرسال. reason سبب آمن قصير
 * (بلا بيانات حساب) للتسجيل.
 */
export type DispatchAuthorization = {
  allowed: boolean;
  reason?: string;
};

/**
 * أسباب رفض داخلية من جهة العامل (لا تُرسل إلى قاعدة البيانات).
 */
export const DISPATCH_AUTH_FAILED = 'dispatch_authorization_failed';
export const DISPATCH_AUTH_INVALID = 'dispatch_invalid_response';

export interface PushOutboxDeps {
  claim: (worker: string, limit: number) => Promise<OutboxTask[]>;
  ensureDeliveries: (outboxId: string) => Promise<DeliveryRow[]>;
  listPendingDeliveries: (outboxId: string) => Promise<DeliveryRow[]>;
  loadDevices: (deviceIds: string[]) => Promise<DeviceTokenRow[]>;
  /**
   * بوابة التفويض الخادمية (إلزامية): تُستدعى لكل صف تسليم على حدة بعد قراءة
   * قائمة pending وقبل الإرسال. ردّ غير مسموح، أو خطأ، أو رد غير مفهوم = رفض
   * إرسال (لا fallback يسمح بالإرسال عند غياب البوابة أو فشلها).
   */
  authorizeDispatch: (request: DispatchAuthorizationRequest) => Promise<DispatchAuthorization>;
  /**
   * يحمّل هوية صاحب الحدث بصلاحيات الخادم وحدها (service role)، اختيارياً:
   * غيابه أو فشله يعني نسخة عامة بلا اسم، لا إفشال المهمة.
   */
  loadActor?: (actorId: string) => Promise<ActorProfile | null>;

  /**
   * نطاقات تخزين الوسائط الموثوقة لصورة صاحب الحدث (R2/CDN). بلا قائمة لا
   * تُرسل أي صورة، فالحقل `data.actor_avatar` يغيب ويُعرض الحرف الأول.
   */
  avatarHosts?: readonly string[];

  send: (device: DeviceTokenRow, message: Record<string, unknown>) => Promise<SendOutcome>;
  completeDelivery: (completion: DeliveryCompletion) => Promise<void>;
  completeOutbox: (completion: OutboxCompletion) => Promise<void>;
  // Test-only observability hook. Production adapter intentionally uses a no-op.
  log: (entry: LogEntry) => void;

  /**
   * إصدار رمز إثبات تسليم لهذا (رسالة، جهاز): يُحفظ على الخادم تجزئته فقط،
   * ويُرسل الرمز الخام في حمولة الإشعار. غياب الدالة أو فشلها لا يفشل الإرسال:
   * يبقى الإرسال بلا رمز، وحينها لا يُسجَّل delivered_at لأن وصول الإشعار غير
   * مُثبت. تُستدعى لرسائل الحدث `message` وحدها.
   */
  issueDeliveryToken?: (request: DeliveryTokenRequest) => Promise<boolean>;
}

/**
 * طلب رمز إثبات التسليم: التجزئة SHA-256 hex للرمز العشوائي، مع الرسالة
 * والجهاز والمستلم ومدة الصلاحية.
 */
export type DeliveryTokenRequest = {
  messageId: string;
  recipientUserId: string;
  deviceTokenId: string;
  tokenHash: string;
  ttlSeconds: number;
};

/** مدة صلاحية رمز إثبات التسليم (7 أيام): تغطي تأخر وصول الإشعار للجهاز. */
export const DELIVERY_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

export type BatchSummary = {
  claimed: number;
  sent: number;
  skipped: number;
  failed: number;
  /** مهام لم يُرسل منها شيء لعدم وجود جهاز نشط، وأُعيدت للمحاولة القادمة. */
  rescheduled: number;
  completed: number;
};

const MAX_BATCH = 25;
const MAX_DATA_VALUE = 512;
export const FCM_MESSAGE_MAX_BYTES = 4096;

/**
 * حجم رسالة FCM الفعلية بالبايت (JSON الكامل بعد ترميزه UTF-8).
 */
export function fcmMessageByteLength(message: Record<string, unknown>): number {
  return new TextEncoder().encode(JSON.stringify({ message })).length;
}

/** هل المهمة إشعار إدارة عام؟ */
function isAdminBroadcastTask(task: OutboxTask): boolean {
  const payload = task.payload && typeof task.payload === 'object' ? task.payload : {};
  return safeText(task.event_type).toLowerCase() === 'admin_broadcast'
    || safeText(payload.type).toLowerCase() === 'admin_broadcast';
}

/**
 * سبب إعادة الجدولة عند غياب أي جهاز نشط للمستلم، وعندها لا تُصنَّف المهمة
 * sent: لا صف تسليم يعني لا دليل تسليم.
 */
export const NO_ACTIVE_DEVICES = 'no_active_devices';

/**
 * سقف محاولات غياب الجهاز: بعدها تُنهى المهمة failed بسبب واضح بدل إعادة
 * جدولة لا تنتهي. السقف متوافق مع سقف backoffSeconds نفسه (10 محاولات).
 */
export const MAX_NO_DEVICE_ATTEMPTS = 10;

/**
 * صياغة الفعل لكل نوع إشعار — بلا مقدمات ولا عبارات عامة.
 * مصدر الأنواع: triggers الإنتاج (aani_enqueue_notification_push) وأنواع
 * getNotificationTarget في التطبيق. العنوان دائماً اسم صاحب الحدث، والنص وصف
 * الفعل مباشرة. لا يُقرأ محتوى الرسائل أو التعليقات هنا، فلا مقتطف في النص.
 */
const ACTOR_ACTIONS: Record<string, string> = {
  like: 'أعجب بمنشورك',
  post_like: 'أعجب بمنشورك',
  story_like: 'أعجب بقصتك',
  comment: 'علّق على منشورك',
  reply: 'رد على تعليقك',
  mention: 'أشار إليك',
  repost: 'أعاد نشر منشورك',
  follow: 'بدأ بمتابعتك',
  new_follower: 'بدأ بمتابعتك',
  followed: 'بدأ بمتابعتك',
  started_following: 'بدأ بمتابعتك',
  follow_request: 'أرسل إليك طلب متابعة',
  follow_accepted: 'وافق على طلب متابعتك',
  story_reply: 'رد على قصتك',
  story_mention: 'أشار إليك في قصته',
  story_view: 'شاهد قصتك',
};

/** نص احتياطي لنوع غير معروف: لا ينسب فعلاً ولا يقل «لديك إشعار جديد». */
const UNKNOWN_ACTION = 'نشاط جديد على حسابك';

/** اسم التطبيق: عنوان احتياطي فقط عند غياب اسم صاحب الحدث. */
const APP_NAME = 'آني';

/** اسم صاحب الحدث للعرض: بلا UUID، وإلا فاسم احتياطي واضح. */
export function actorDisplayName(actor?: ActorProfile | null): string {
  return safeText(actor?.name);
}

/** معرّف صاحب الحدث: sender_id للرسائل والمكالمات، وactor_id للتفاعلات. */
export function actorIdForTask(task: OutboxTask): string {
  const payload = task.payload && typeof task.payload === 'object' ? task.payload : {};
  return safeText(payload.sender_id) || safeText(payload.actor_id);
}


function safeText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, MAX_DATA_VALUE);
}

/** أنواع المتابعة كما في Shell.tsx وgetNotificationTarget. */
const FOLLOW_TYPES = new Set(['follow', 'new_follower', 'followed', 'started_following', 'follow_accepted']);

/** أنواع تفاعلات القصص (تُفتح داخل عارض القصص). */
const STORY_TYPES = new Set(['story_like', 'story_reply', 'story_mention', 'story_view']);

/** أنواع تُفتح على صفحة المنشور. */
const POST_TYPES = new Set(['like', 'post_like', 'repost', 'mention']);

/**
 * وجهة النقر داخل التطبيق — مسارات التطبيق الفعلية فقط:
 *   * رسالة → /messages/<sender_id>   (Shell.tsx وNotificationsModal.tsx)
 *   * مكالمة → /messages/<sender_id>?openCall=1&callerId=…&callId=… (Shell.tsx)
 *   * متابعة → /profile/<actor_id>
 *   * طلب متابعة → /feed?openFollowRequests=1
 *   * تعليق/رد → /post/<reference_id>?showComments=1
 *   * إعجاب/إعادة نشر/إشارة → /post/<reference_id>
 *   * قصة → /feed?openStoryId=…&openStoryOwner=… (المالك: mention للفاعل،
 *     وغيرها لصاحب الإشعار — كما في getNotificationTarget)
 *   * بلا بيانات كافية → /feed
 */
export function notificationDestination(task: OutboxTask): string {
  const payload = task.payload && typeof task.payload === 'object' ? task.payload : {};
  const eventType = safeText(task.event_type);
  const type = safeText(payload.type).toLowerCase();
  const referenceId = safeText(payload.reference_id);
  const actorId = safeText(payload.actor_id);

  if (eventType === 'admin_broadcast' || type === 'admin_broadcast') return '/feed';

  if (eventType === 'message') {
    const senderId = safeText(payload.sender_id);
    return senderId ? `/messages/${encodeURIComponent(senderId)}` : '/feed';
  }

  if (eventType === 'call') {
    const senderId = safeText(payload.sender_id);
    if (!senderId) return '/feed';
    const query = new URLSearchParams({ openCall: '1', callerId: senderId });
    const callId = safeText(payload.call_id);
    if (callId) query.set('callId', callId);
    return `/messages/${encodeURIComponent(senderId)}?${query.toString()}`;
  }

  if (FOLLOW_TYPES.has(type) && actorId) return `/profile/${encodeURIComponent(actorId)}`;
  if (type === 'follow_request') return '/feed?openFollowRequests=1';

  if ((type === 'comment' || type === 'reply') && referenceId) {
    return `/post/${encodeURIComponent(referenceId)}?showComments=1`;
  }

  if (STORY_TYPES.has(type) && referenceId) {
    const ownerId = type === 'story_mention' ? actorId : safeText(task.recipient_user_id);
    if (!ownerId) return '/feed';
    const storyQuery = new URLSearchParams({ openStoryId: referenceId, openStoryOwner: ownerId });
    return `/feed?${storyQuery.toString()}`;
  }

  if (POST_TYPES.has(type) && referenceId) return `/post/${encodeURIComponent(referenceId)}`;

  return '/feed';
}

/**
 * هل هذا التسجيل Web Push (عامل الخدمة هو من يعرض الإشعار)؟
 *
 *   * `apns` / `pushkit` تسجيل أصلي: نظام التشغيل هو من يعرض.
 *   * `fcm` مع `metadata.surface = 'native'` تسجيل أصلي أيضاً (تطبيق أصلي).
 *   * كل `fcm` آخر هو Web Push: هذا العميل لا يسجّل FCM أصلياً (لا حزمة
 *     `@capacitor/push-notifications`)، وتُسجَّل الرموز عبر Firebase JS SDK
 *     مع `metadata.surface = 'web'`، والعرض في `firebase-messaging-sw.js`.
 */
export function isWebPushRegistration(
  device: Pick<DeviceTokenRow, 'provider' | 'metadata'>,
): boolean {
  if (safeText(device.provider).toLowerCase() !== 'fcm') return false;
  const metadata = device.metadata && typeof device.metadata === 'object' ? device.metadata : {};
  return safeText((metadata as Record<string, unknown>).surface).toLowerCase() !== 'native';
}

/**
 * تسجيل تطبيق Android أصلي عبر FCM: يجب أن تكون الرسالة data-only عالية
 * الأولوية كي يستيقظ FirebaseMessagingService في الخلفية/التطبيق مغلق، فيعرض
 * الإشعار ويؤكد التسليم ويعالج المكالمة الواردة. لو حملت الرسالة notification
 * علوية لعرضها النظام بلا استدعاء الخدمة، فلا دليل تسليم ولا شاشة مكالمة.
 */
export function isNativeAndroidFcmRegistration(
  device: Pick<DeviceTokenRow, 'provider' | 'metadata' | 'platform'>,
): boolean {
  if (safeText(device.provider).toLowerCase() !== 'fcm') return false;
  if (safeText(device.platform).toLowerCase() !== 'android') return false;
  const metadata = device.metadata && typeof device.metadata === 'object' ? device.metadata : {};
  return safeText((metadata as Record<string, unknown>).surface).toLowerCase() === 'native';
}

/**
 * صورة صاحب الحدث: تُرسل فقط إذا كانت **https** على نطاق تخزين موثوق
 * (`avatarHosts` من بيئة العامل)، وإلا تُهمل ويُعرض الحرف الأول في الواجهة.
 * لا تُوسَّع أي قراءة من العميل من أجل الصورة، ولا تُرسل صورة من نطاق مجهول.
 */
export function trustedAvatarUrl(raw: string, hosts: readonly string[] = []): string {
  const value = safeText(raw);
  if (!value || !/^https:\/\//i.test(value)) return '';
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:') return '';
  if (parsed.username || parsed.password) return '';
  const allowed = hosts
    .map(host => safeText(host).toLowerCase())
    .filter(host => host.length > 0);
  if (allowed.length === 0) return '';
  const hostname = parsed.hostname.toLowerCase();
  const trusted = allowed.some(host => hostname === host || hostname.endsWith(`.${host}`));
  return trusted ? value : '';
}

/** حمولة FCM: معرّفات وحقول عرض فقط، بلا أي نص رسالة أو وسائط. */
export type FcmMessageOptions = {
  /** نطاقات تخزين الوسائط الموثوقة؛ بلا قائمة لا تُرسل صورة. */
  avatarHosts?: readonly string[];
  /**
   * رمز إثبات التسليم الخاص بهذا الجهاز وهذه الرسالة (رسائل `message` فقط).
   * يُرسل في `data.delivery_token`، ويعيده الجهاز إلى الخادم بعد عرض الإشعار
   * فيُسجَّل `delivered_at`. بلا رمز لا يُسجَّل تسليم.
   */
  deliveryToken?: string;
};

function bytesToHex(bytes: Uint8Array): string {
  let result = '';
  for (const byte of bytes) result += byte.toString(16).padStart(2, '0');
  return result;
}

/**
 * رمز إثبات تسليم جديد: رمز عشوائي 256 بت (hex) وتجزئته SHA-256 hex.
 * التجزئة وحدها تُحفظ على الخادم؛ الرمز الخام يذهب إلى الجهاز في الإشعار.
 */
export async function createDeliveryToken(
  entropy?: Uint8Array,
): Promise<{ token: string; tokenHash: string }> {
  const bytes = entropy && entropy.length > 0
    ? entropy
    : crypto.getRandomValues(new Uint8Array(32));
  const token = bytesToHex(bytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return { token, tokenHash: bytesToHex(new Uint8Array(digest)) };
}

/**
 * حمولة FCM لكل جهاز حسب نوع تسجيله:
 *
 *   * **Web Push**: حمولة `data-only` بلا `notification` علوي. Firebase تعرض
 *     رسالة فيها `notification` تلقائياً حتى مع `onBackgroundMessage`، فوجودها
 *     مع العرض اليدوي في عامل الخدمة يعني إشعارين للحدث نفسه. فالعامل هو
 *     المسار الوحيد للعرض.
 *   * **تسجيل أصلي**: يبقى `notification` لأن نظام التشغيل هو من يعرضه.
 *
 * هوية الإشعار: عنوان = اسم صاحب الحدث (من الخادم)، ونص = الفعل الحقيقي.
 * صورة صاحب الحدث تذهب في `data.actor_avatar` (يعرضها عامل الخدمة صورةً
 * كبيرة)، وشعار آني الرسمي هو أيقونة الإشعار في كل الحالات — ولا تُستعمل صورة
 * الشخص في موضع أيقونة التطبيق/شريط الحالة.
 */
export function buildFcmMessage(
  task: OutboxTask,
  device: DeviceTokenRow,
  actor?: ActorProfile | null,
  options: FcmMessageOptions = {},
): Record<string, unknown> {
  const payload = task.payload && typeof task.payload === 'object' ? task.payload : {};
  const eventType = safeText(task.event_type);
  const payloadType = safeText(payload.type);
  const actorId = safeText(actor?.id) || actorIdForTask(task);
  const payloadActorName = safeText(payload.actor_name);
  const actorName = actorDisplayName(actor) || payloadActorName;
  const actorAvatar = trustedAvatarUrl(actor?.avatarUrl || '', options.avatarHosts);
  const data: Record<string, string> = {
    event_type: eventType,
    platform: safeText(device.platform),
  };

  let title = APP_NAME;
  let body = UNKNOWN_ACTION;

  if (eventType === 'admin_broadcast' || payloadType === 'admin_broadcast') {
    data.type = 'admin_broadcast';
    data.notification_id = safeText(payload.notification_id);
    // النص الإداري يُنقل كاملاً (بلا trim ولا قص إلى سقف قيم data الأخرى).
    const broadcastBody = typeof payload.broadcast_body === 'string' ? payload.broadcast_body : '';
    title = safeText(payload.broadcast_title) || 'اني | Ani';
    body = broadcastBody || UNKNOWN_ACTION;
  } else if (eventType === 'message') {
    data.type = 'message';
    data.message_id = safeText(payload.message_id);
    data.sender_id = actorId;
    // رمز إثبات التسليم لهذا الجهاز: يعيده الجهاز بعد عرض الإشعار فيُسجَّل
    // delivered_at على الخادم بلا حاجة إلى فتح التطبيق.
    const deliveryToken = safeText(options.deliveryToken);
    if (deliveryToken) data.delivery_token = deliveryToken;
    // لا مقتطف رسالة ولا «لديك رسالة جديدة»: الوصف فعل مباشر فقط، والنص لا
    // يحمل محتوى خاصاً في أي إعداد (لا توجد قراءة لنص الرسالة هنا أصلاً).
    title = actorName || APP_NAME;
    body = 'أرسل إليك رسالة';
  } else if (eventType === 'call') {
    data.type = 'call';
    data.message_id = safeText(payload.message_id);
    data.call_id = safeText(payload.call_id);
    data.mode = safeText(payload.mode);
    // معرّف المتصل مطلوب لفتح المكالمة الصحيحة على الجهاز (نفس actor_id).
    if (actorId) data.sender_id = actorId;
    title = actorName || APP_NAME;
    body = 'اتصل بك';
  } else {
    const type = payloadType;
    // إعجاب التعليق حدث مستقل في notifications: النوع `like` مع `comment_id`
    // غير فارغ ونصّه «أعجب بتعليقك». يُمرَّر معرّف التعليق في الحمولة، فتتطابق
    // الصياغة والوجهة بين Push والبطاقة داخل التطبيق.
    const commentId = safeText(payload.comment_id);
    data.type = type || 'notification';
    data.notification_id = safeText(payload.notification_id);
    data.reference_id = safeText(payload.reference_id);
    if (commentId) data.comment_id = commentId;
    title = actorName || APP_NAME;
    body = type === 'like' && commentId
      ? 'أعجب بتعليقك'
      : (ACTOR_ACTIONS[type] || UNKNOWN_ACTION);
  }

  // معرّف الحدث الثابت: أساس الوسم ومنع التكرار في الواجهة وعامل الخدمة.
  const eventId = safeText(payload.notification_id)
    || safeText(payload.message_id)
    || safeText(payload.call_id);
  if (eventId) data.event_id = eventId;
  if (actorId) data.actor_id = actorId;
  if (actorName) data.actor_name = actorName;
  if (actorAvatar) data.actor_avatar = actorAvatar;

  // حقول العرض التي يقرأها عامل الخدمة (public/firebase-messaging-sw.js):
  // بلا title/body/url في data يظهر إشعار بعنوان افتراضي ونص فارغ.
  data.title = title;
  data.body = body;
  data.url = notificationDestination(task);

  const message: Record<string, unknown> = {
    token: device.token,
    data,
    android: { priority: 'high' },
    webpush: { headers: { Urgency: eventType === 'call' ? 'high' : 'normal' } },
  };
  // عرض واحد لكل حدث:
  //   * Web Push يستقبل data-only فيعرضه عامل الخدمة وحده.
  //   * تطبيق Android الأصلي: الرسائل والمكالمات data-only عالية الأولوية كي
  //     تستيقظ خدمة FCM الأصلية في الخلفية/التطبيق مغلق (عرض + إثبات تسليم +
  //     معالجة المكالمة). بقية الأحداث تبقى notification كما كانت.
  //   * بقية التسجيلات الأصلية تحتفظ بحمولة notification لأن نظامها هو من يعرضها.
  const nativeAndroidDataOnly = isNativeAndroidFcmRegistration(device)
    && (eventType === 'message' || eventType === 'call');
  if (!isWebPushRegistration(device) && !nativeAndroidDataOnly) {
    message.notification = { title, body };
  }
  if (safeText(device.provider).toLowerCase() === 'apns') {
    // APNs عبر FCM: mutable-content لتشغيل Notification Service Extension التي
    // تؤكد التسليم والتطبيق مغلق، وصوت وأولوية عالية للإشعارات والمكالمات.
    message.apns = {
      headers: {
        'apns-priority': '10',
        'apns-push-type': 'alert',
      },
      payload: {
        aps: {
          'mutable-content': 1,
          sound: 'default',
          ...(eventType === 'call' ? { 'interruption-level': 'time-sensitive' } : {}),
        },
      },
    };
  }
  return message;
}

/** تصنيف رد FCM: نجاح، رمز غير صالح، أو فشل قابل لإعادة المحاولة. */
export function classifyFcmResult(status: number, body: string): SendOutcome {
  const text = typeof body === 'string' ? body.toLowerCase() : '';
  if (status >= 200 && status < 300) {
    const match = /"name"\s*:\s*"([^"]+)"/.exec(body || '');
    return { ok: true, status, providerMessageId: match ? match[1] : undefined };
  }
  if (status === 404 || text.includes('unregistered')) {
    return { ok: false, status, invalidToken: true, error: 'unregistered' };
  }
  if (status === 400 && (text.includes('invalid_argument') || text.includes('registration token'))) {
    return { ok: false, status, invalidToken: true, error: 'invalid_token' };
  }
  if (status === 408 || status === 429 || status >= 500) {
    return { ok: false, status, retryable: true, error: 'transient' };
  }
  return { ok: false, status, error: 'rejected' };
}

/** Backoff للمهمة: 60s ثم 120s ثم 240s… بحد أقصى ساعة. */
export function backoffSeconds(attempts: number): number {
  const attempt = Math.max(1, Math.min(Number(attempts) || 1, 10));
  return Math.min(60 * 2 ** (attempt - 1), 3600);
}

/**
 * عمر المهمة عند بدء معالجتها (ms): من createdAtMs إلى `now`.
 * يقيس تأخر العامل وحده (قاعدة البيانات + الانتظار)، ولا يقيس FCM ولا الجهاز.
 * بلا وقت إنشاء معروف يعيد null — لا يُخترع رقم.
 */
export function taskAgeMs(task: OutboxTask, now: number = Date.now()): number | null {
  const created = Number(task?.createdAtMs);
  if (!Number.isFinite(created) || created <= 0) return null;
  return Math.max(0, now - created);
}

function clampLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return 10;
  return Math.min(Math.floor(limit), MAX_BATCH);
}

/**
 * بوابة التفويض لكل صف تسليم: أي خطأ أو ردّ غير مفهوم أو غير مسموح = رفض.
 * لا fallback: بلا ردّ allowed=true صريح لا يُستدعى الإرسال.
 */
async function authorizeDelivery(
  deps: PushOutboxDeps,
  worker: string,
  outboxId: string,
  deliveryId: string,
): Promise<{ allowed: boolean; reason: string }> {
  try {
    const result = await deps.authorizeDispatch({ outboxId, deliveryId, worker });
    if (result && typeof result === 'object' && result.allowed === true) {
      return { allowed: true, reason: '' };
    }
    const reason = result && typeof result === 'object' ? safeText(result.reason) : '';
    return { allowed: false, reason: reason || DISPATCH_AUTH_FAILED };
  } catch {
    return { allowed: false, reason: DISPATCH_AUTH_FAILED };
  }
}

/**
 * معالجة دفعة واحدة: حجز، ضمان صفوف التسليم لكل جهاز نشط، إرسال لما لم ينجح
 * بعد فقط، ثم إنهاء المهمة والدفعة.
 */
export async function runPushOutboxBatch(
  deps: PushOutboxDeps,
  worker: string,
  limit = 10,
): Promise<BatchSummary> {
  const summary: BatchSummary = { claimed: 0, sent: 0, skipped: 0, failed: 0, rescheduled: 0, completed: 0 };
  const workerName = safeText(worker);
  if (!workerName) throw new Error('push-outbox: worker name is required');

  const tasks = await deps.claim(workerName, clampLimit(limit));
  summary.claimed = tasks.length;

  for (const task of tasks) {
    // صفوف التسليم هي دليل التسليم: تُنشأ لكل جهاز نشط للمستلم.
    const deliveries = await deps.ensureDeliveries(task.id);
    const pending = await deps.listPendingDeliveries(task.id);
    const attempts = Math.max(1, Number(task.attempts) || 1);

    // لا صف تسليم = لا جهاز نشط: لا إرسال ولا دليل، فلا تُصنَّف المهمة sent.
    if (deliveries.length === 0) {
      const exhausted = attempts >= MAX_NO_DEVICE_ATTEMPTS;
      await deps.completeOutbox({
        id: task.id,
        status: 'failed',
        worker: workerName,
        error: NO_ACTIVE_DEVICES,
        // السياسة نفسها: تأخير المهمة، ثم فشل نهائي بسبب واضح عند السقف.
        retryDelaySeconds: exhausted ? 0 : backoffSeconds(attempts),
      });
      if (!exhausted) summary.rescheduled += 1;
      summary.completed += 1;
      deps.log({
        event: 'outbox_task',
        task_id: task.id,
        event_type: safeText(task.event_type),
        devices: 0,
        pending: 0,
        sent: 0,
        skipped: 0,
        failed: 0,
        rescheduled: exhausted ? 0 : 1,
        reason: NO_ACTIVE_DEVICES,
      });
      continue;
    }

    const deviceIds = Array.from(new Set(pending.map(delivery => delivery.device_token_id)));
    const devices = deviceIds.length ? await deps.loadDevices(deviceIds) : [];
    const deviceById = new Map(devices.map(device => [device.id, device]));

    // هوية صاحب الحدث: تُقرأ مرة لكل مهمة بصلاحيات الخادم. فشلها لا يُفشل
    // المهمة: يُرسل عندها النص الاحتياطي بلا اسم.
    const actorId = actorIdForTask(task);
    let actor: ActorProfile | null = null;
    if (actorId && deps.loadActor) {
      try {
        actor = await deps.loadActor(actorId);
      } catch {
        actor = null;
      }
    }

    let sentForTask = 0;
    let skippedForTask = 0;
    let failedForTask = 0;
    let deniedForTask = 0;
    let retryable = false;
    let terminalError: string | null = null;
    let providerMessageId: string | undefined;

    for (const delivery of pending) {
      const device = deviceById.get(delivery.device_token_id);
      if (!device) {
        await deps.completeDelivery({
          id: delivery.id,
          worker: workerName,
          status: 'skipped',
          error: 'device_missing',
        });
        skippedForTask += 1;
        continue;
      }

      // بوابة التفويض الخادمية: المرجع النهائي لكل إرسال. قائمة pending قد تكون
      // قديمة (إخفاء الحساب أو إلغاء المهمة بعد قراءتها)، فلا تكفي وحدها.
      const authorization = await authorizeDelivery(deps, workerName, task.id, delivery.id);
      if (!authorization.allowed) {
        // رفض: لا إرسال لهذا الجهاز، ولا إعادة محاولة للصف في هذه الدورة،
        // ولا completeDelivery/completeOutbox قد يعيدان حالة قررها الخادم.
        deniedForTask += 1;
        deps.log({
          event: 'dispatch_denied',
          task_id: task.id,
          delivery_id: delivery.id,
          event_type: safeText(task.event_type),
          reason: authorization.reason,
        });
        continue;
      }

      // رمز إثبات التسليم: يُصدر لكل (رسالة، جهاز) قبل الإرسال. فشل الإصدار
      // لا يفشل الإرسال، لكنه يعني أن هذا الجهاز لن يستطيع إثبات التسليم.
      let deliveryToken: string | undefined;
      const messageId = safeText(task.payload?.message_id);
      if (safeText(task.event_type) === 'message' && messageId && deps.issueDeliveryToken) {
        try {
          const created = await createDeliveryToken();
          const issued = await deps.issueDeliveryToken({
            messageId,
            recipientUserId: task.recipient_user_id,
            deviceTokenId: device.id,
            tokenHash: created.tokenHash,
            ttlSeconds: DELIVERY_TOKEN_TTL_SECONDS,
          });
          if (issued) deliveryToken = created.token;
        } catch {
          deliveryToken = undefined;
        }
      }

      // بناء الرسالة مرة واحدة قبل الإرسال؛ القياس والفحص على نفس الكائن المرسل.
      const message = buildFcmMessage(task, device, actor, { avatarHosts: deps.avatarHosts, deliveryToken });
      if (isAdminBroadcastTask(task) && fcmMessageByteLength(message) > FCM_MESSAGE_MAX_BYTES) {
        failedForTask += 1;
        terminalError = terminalError || 'payload_too_large';
        await deps.completeDelivery({
          id: delivery.id,
          worker: workerName,
          status: 'failed',
          error: 'payload_too_large',
        });
        continue;
      }

      let outcome: SendOutcome;
      try {
        outcome = await deps.send(device, message);
      } catch {
        outcome = { ok: false, status: 0, retryable: true, error: 'transport' };
      }

      if (outcome.ok) {
        sentForTask += 1;
        providerMessageId = providerMessageId || outcome.providerMessageId;
        await deps.completeDelivery({
          id: delivery.id,
          worker: workerName,
          status: 'sent',
          providerMessageId: outcome.providerMessageId,
        });
        continue;
      }

      if (outcome.invalidToken) {
        skippedForTask += 1;
        await deps.completeDelivery({
          id: delivery.id,
          worker: workerName,
          status: 'skipped',
          error: 'invalid_token',
          revokeToken: true,
        });
        continue;
      }

      failedForTask += 1;
      if (outcome.retryable) retryable = true;
      // الفشل المؤقت يبقى pending ليُعاد إرساله في المحاولة القادمة، بينما
      // الأجهزة التي نجحت (sent) لا تدخل في قائمة pending ولا تُعاد.
      await deps.completeDelivery({
        id: delivery.id,
        worker: workerName,
        status: outcome.retryable ? 'pending' : 'failed',
        error: outcome.error || 'send_failed',
      });
    }

    summary.sent += sentForTask;
    summary.skipped += skippedForTask;
    summary.failed += failedForTask;

    // رفض التفويض: تُترك المهمة وفق الحالة التي قررتها قاعدة البيانات. لا
    // completeOutbox هنا، فلا يُنهى أو يُعاد إحياء مهمة ألغاها الإخفاء، ولا
    // تُعلَن مهمة ناجحة بلا دليل إرسال. المهمة الصالحة يُعيد حجزها العامل
    // التالي بعد انتهاء نافذة القفل.
    if (deniedForTask > 0) {
      deps.log({
        event: 'outbox_task',
        task_id: task.id,
        event_type: safeText(task.event_type),
        devices: deliveries.length,
        pending: pending.length,
        sent: sentForTask,
        skipped: skippedForTask,
        failed: failedForTask,
        denied: deniedForTask,
        rescheduled: 0,
        reason: 'dispatch_denied',
        task_age_ms: taskAgeMs(task),
      });
      continue;
    }

    // صف تسليم واحد على الأقل مضمون هنا: sent فقط عندما لا يوجد فشل،
    // والدليل هو صف تسليم منتهٍ (sent أو skipped) لا مجرد غياب الفشل.
    const hasRetry = retryable && failedForTask > 0;
    const allDone = failedForTask === 0;
    await deps.completeOutbox({
      id: task.id,
      status: allDone ? 'sent' : 'failed',
      worker: workerName,
      error: allDone ? undefined : (hasRetry ? 'transient' : (terminalError || 'permanent')),
      providerMessageId,
      retryDelaySeconds: hasRetry ? backoffSeconds(attempts) : 0,
    });
    summary.completed += 1;

    // سجل بلا رموز ولا محتوى: معرّفات وأرقام فقط، مع عمر المهمة لقياس
    // تأخر العامل وحده (من إنشائها إلى معالجتها).
    deps.log({
      event: 'outbox_task',
      task_id: task.id,
      event_type: safeText(task.event_type),
      devices: deliveries.length,
      pending: pending.length,
      sent: sentForTask,
      skipped: skippedForTask,
      failed: failedForTask,
      rescheduled: 0,
      reason: null,
      task_age_ms: taskAgeMs(task),
    });
  }

  return summary;
}

export function constantTimeEquals(left: string, right: string): boolean {
  if (!left || !right || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

export type PushOutboxHandlerOptions = {
  secret: string;
  /** بادئة تعريفية فقط (PUSH_WORKER_NAME)؛ لكل طلب تُلحق بها هوية UUID فريدة. */
  worker: string;
  limit?: number;
};

const jsonResponse = (body: Record<string, unknown>, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

const WORKER_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * هوية تشغيل العامل: البادئة التعريفية ثم UUID فريد لكل طلب HTTP مقبول، مثل
 * `push-outbox-edge:8f14e45f-...`. تشغيلان متزامنان بالبادئة نفسها يظهران في
 * القاعدة بهويتين مختلفتين، فملكية القفل تخصّ التشغيل لا اسم البادئة.
 * يفشل (يرمي) إذا تعذّر إنشاء معرّف فريد صالح، فلا يُحجز أي عمل بهوية ناقصة.
 */
export function createWorkerRunId(
  prefix: string,
  generate: () => string = () => crypto.randomUUID(),
): string {
  const base = safeText(prefix);
  if (!base) throw new Error('push-outbox: worker prefix is required');
  const unique = safeText(generate());
  if (!WORKER_UUID_PATTERN.test(unique)) {
    throw new Error('push-outbox: worker run identity is invalid');
  }
  return `${base}:${unique}`;
}

/** معالج HTTP: POST + سرّ العامل، ثم دفعة كهوية تشغيل فريدة. لا كشف للأسرار. */
export function createPushOutboxHandler(
  deps: PushOutboxDeps,
  options: PushOutboxHandlerOptions,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405);
    if (!options.secret) return jsonResponse({ ok: false, error: 'worker_secret_missing' }, 503);

    const provided = request.headers.get('x-push-worker-secret') || '';
    if (!constantTimeEquals(provided, options.secret)) {
      return jsonResponse({ ok: false, error: 'unauthorized' }, 401);
    }

    // الهوية الفريدة تُنشأ بعد التحقق من السر وقبل أي حجز: تعذّر إنشائها يوقف
    // الطلب بلا claim ولا تفويض ولا إرسال.
    let runWorker: string;
    try {
      runWorker = createWorkerRunId(options.worker);
    } catch {
      console.error('[push-outbox] critical worker identity failure');
      return jsonResponse({ ok: false, error: 'worker_identity_failed' }, 503);
    }

    try {
      const summary = await runPushOutboxBatch(deps, runWorker, options.limit ?? 10);
      return jsonResponse({ ok: true, ...summary });
    } catch {
      console.error('[push-outbox] critical batch execution failure');
      return jsonResponse({ ok: false, error: 'worker_failed' }, 500);
    }
  };
}
