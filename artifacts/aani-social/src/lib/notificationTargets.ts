/**
 * وجهة الإشعار الوارد من Realtime (In-App) — دالة نقية واحدة لكل الأنواع.
 *
 * الهدف: ألا ينفتح الإشعار نفسه في مكانين مختلفين بين Push وبطاقة التطبيق.
 * المسارات هي مسارات التطبيق الفعلية، وهي نفسها التي يبنيها عامل الإرسال
 * (`pushOutbox.notificationDestination`):
 *
 *   * رسالة / مكالمة → المحادثة: `/messages/<actor>`
 *   * متابعة (وكل مرادفاتها، ومنها قبول الطلب) → ملف صاحب الحدث
 *   * طلب متابعة → قائمة الطلبات
 *   * قصة (إعجاب/رد/مشاهدة) → قصة **صاحب الإشعار**، وإشارة في قصة → قصة
 *     **من أشار** (`actor`) — كما في Push
 *   * تعليق أو رد أو إعجاب بتعليق → المنشور وتعليقه
 *   * إعجاب/إعادة نشر/إشارة داخل منشور → المنشور
 *
 * القاعدة هنا لا تفتح شيئاً بنفسها: تُرجع وصفاً (`NotificationRoute`) والواجهة
 * تنفّذه، فتبقى قابلة للاختبار بلا DOM ولا قاعدة بيانات.
 */

export type RealtimeNotificationInput = {
  type?: string | null;
  actorId?: string | null;
  userId?: string | null;
  contentKind?: string | null;
  referenceId?: string | null;
  entityId?: string | null;
  commentId?: string | null;
  postId?: string | null;
};

export type NotificationRoute =
  | { kind: 'profile'; actorId: string }
  | { kind: 'followRequests' }
  | { kind: 'messages'; actorId: string }
  | { kind: 'story'; storyId: string; ownerId: string }
  /** `postId` فارغ يعني أن الواجهة تستخرجه من التعليق نفسه قبل الفتح. */
  | { kind: 'comments'; postId: string; commentId: string }
  | { kind: 'post'; postId: string }
  | { kind: 'none' };

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** أنواع المتابعة كما في Shell.tsx وpushOutbox.ts. */
const FOLLOW_TYPES = new Set(['follow', 'new_follower', 'followed', 'started_following', 'follow_accepted']);

/** أنواع الرسائل والمكالمات: لا تتغير وجهتها مع content_kind. */
const MESSAGE_TYPES = new Set(['message', 'new_message', 'call', 'incoming_call']);

/** أنواع القصص الصريحة: صاحبها صاحب الإشعار إلا الإشارة فلمن أشار. */
const STORY_TYPES = new Set(['story_like', 'story_reply', 'story_view', 'story_mention']);

/** الأنواع القديمة التي تحمل القصة في content_kind لا في النوع. */
const STORY_LEGACY_TYPES = new Set(['like', 'post_like', 'reply', 'mention', 'story']);

/** النوع نفسه مفتاح القرار؛ أي معرّف ينقص يعني وجهة ناقصة لا تخميناً. */
export function realtimeNotificationRoute(input: RealtimeNotificationInput): NotificationRoute {
  const type = text(input.type).toLowerCase();
  const actorId = text(input.actorId);
  const userId = text(input.userId);
  const commentId = text(input.commentId);
  const referenceId = text(input.referenceId);
  const entityId = text(input.entityId);
  const postId = text(input.postId);
  const contentKind = text(input.contentKind).toLowerCase();

  // 1) المتابعة وطلبها.
  if (FOLLOW_TYPES.has(type) && actorId) return { kind: 'profile', actorId };
  if (type === 'follow_request') return { kind: 'followRequests' };

  // 2) الرسائل والمكالمات.
  if (MESSAGE_TYPES.has(type) && actorId) return { kind: 'messages', actorId };

  // 3) القصص: تُفتح القصة لا منشوراً. النوع الصريح لا يحتاج content_kind،
  //    والقديم (like/reply/mention) يحتاج content_kind = 'story'.
  const explicitStory = STORY_TYPES.has(type);
  const legacyStory = contentKind === 'story' && STORY_LEGACY_TYPES.has(type);
  if (explicitStory || legacyStory) {
    const storyId = referenceId || entityId;
    const ownerId = type === 'story_mention' || type === 'mention' ? actorId : userId;
    if (storyId && ownerId) return { kind: 'story', storyId, ownerId };
    // نوع قصة بلا معرّف أو بلا صاحب: لا وجهة. لا يُفتح معرّف القصة منشوراً.
    return { kind: 'none' };
  }

  // 4) التعليقات: التعليق نفسه (ومنه الإعجاب بتعليق، يحمل comment_id).
  if (commentId) {
    return { kind: 'comments', postId: postId || referenceId || entityId, commentId };
  }

  // 5) المنشور: إعجاب، إعادة نشر، إشارة، أو تعليق بلا معرّف تعليق.
  const targetPostId = postId || referenceId || entityId;
  if (targetPostId) return { kind: 'post', postId: targetPostId };

  // بلا معرّف كافٍ: لا تُخترع وجهة.
  return { kind: 'none' };
}
