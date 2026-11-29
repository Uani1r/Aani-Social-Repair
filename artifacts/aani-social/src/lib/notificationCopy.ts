/**
 * صياغة فعل الإشعار داخل التطبيق — مطابقة لصياغة Push حرفياً.
 *
 * مصدر واحد للأفعال: نفس الجملة التي يراها المستخدم في إشعار النظام تُعرض في
 * البطاقة داخل التطبيق، فلا تختلف الصياغتان. لا عبارات عامة مثل «تفاعل جديد»
 * أو «تعليق جديد» أو «متابع جديد» بوصفها نص البطاقة.
 */

/** الأفعال المعتمدة — نفس نصوص pushOutbox.ts (ACTOR_ACTIONS). */
export const NOTIFICATION_ACTIONS: Record<string, string> = {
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
  message: 'أرسل إليك رسالة',
  new_message: 'أرسل إليك رسالة',
  call: 'اتصل بك',
  incoming_call: 'اتصل بك',
};

/** أنواع الرسائل والمكالمات: لا تتغير صياغتها مع content_kind. */
const MESSAGE_CALL_TYPES = new Set(['message', 'new_message', 'call', 'incoming_call']);

/**
 * فعل الإشعار لنوعه الحقيقي. `content_kind` يخصّ القصص فقط: إعجاب/رد على قصة
 * يُصاغان كما في Push. نوع غير معروف: نص احتياطي لا ينسب فعلاً.
 */
export function notificationActionFor(
  type: string,
  options: { contentKind?: string | null; hasComment?: boolean } = {},
): string {
  const normalized = typeof type === 'string' ? type.trim().toLowerCase() : '';
  const isStory = typeof options.contentKind === 'string' && options.contentKind === 'story';

  if (!MESSAGE_CALL_TYPES.has(normalized) && isStory) {
    if (normalized === 'like' || normalized === 'post_like') return NOTIFICATION_ACTIONS.story_like;
    if (normalized === 'reply') return NOTIFICATION_ACTIONS.story_reply;
  }
  // إعجاب التعليق حدث مستقل في notifications: النوع `like` مع `comment_id`
  // غير فارغ. نصه هنا مطابق لنص Push بعد تمرير `comment_id` في حمولة Outbox
  // (20270316000000_push_outbox_comment_like.sql، غير مطبَّق بعد).
  if (normalized === 'like' && options.hasComment === true) return 'أعجب بتعليقك';

  return NOTIFICATION_ACTIONS[normalized] || 'نشاط جديد على حسابك';
}
