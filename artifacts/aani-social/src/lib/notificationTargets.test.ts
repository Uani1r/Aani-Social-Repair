import assert from 'node:assert/strict';
import test from 'node:test';

import { realtimeNotificationRoute, type RealtimeNotificationInput } from './notificationTargets';

/**
 * وجهات الإشعار داخل التطبيق لكل الأنواع الـ18، بنفس مسارات Push:
 * القصة تُفتح قصةً لا منشوراً، والإشارة في القصة تُفتح قصة من أشار،
 * وإعجاب التعليق يفتح التعليق نفسه.
 */

const ACTOR = 'actor-1';
const USER = 'user-1';

const route = (input: RealtimeNotificationInput) => realtimeNotificationRoute(input);

test('الرسائل والمكالمات تفتح المحادثة مع صاحب الحدث', () => {
  for (const type of ['message', 'new_message', 'call', 'incoming_call']) {
    assert.deepEqual(
      route({ type, actorId: ACTOR, userId: USER }),
      { kind: 'messages', actorId: ACTOR },
      `${type}: المحادثة`,
    );
  }
  assert.deepEqual(route({ type: 'message' }), { kind: 'none' }, 'بلا صاحب حدث لا وجهة');
});

test('المتابعة وكل مرادفاتها وقبول الطلب تفتح ملف صاحب الحدث', () => {
  for (const type of ['follow', 'new_follower', 'followed', 'started_following', 'follow_accepted']) {
    assert.deepEqual(
      route({ type, actorId: ACTOR, userId: USER }),
      { kind: 'profile', actorId: ACTOR },
      `${type}: ملف الفاعل`,
    );
  }
  assert.deepEqual(
    route({ type: 'follow_request', actorId: ACTOR }),
    { kind: 'followRequests' },
    'طلب المتابعة يفتح قائمة الطلبات',
  );
});

test('الإعجاب وإعادة النشر والإشارة داخل منشور تفتح المنشور', () => {
  for (const type of ['like', 'post_like', 'repost']) {
    assert.deepEqual(
      route({ type, referenceId: 'post-1', actorId: ACTOR, userId: USER }),
      { kind: 'post', postId: 'post-1' },
      `${type}: المنشور`,
    );
  }
  assert.deepEqual(
    route({ type: 'mention', referenceId: 'post-1', actorId: ACTOR, userId: USER }),
    { kind: 'post', postId: 'post-1' },
    'إشارة داخل منشور',
  );
});

test('التعليق والرد يفتحان التعليق داخل منشوره', () => {
  assert.deepEqual(
    route({ type: 'comment', referenceId: 'post-1', commentId: 'comment-1' }),
    { kind: 'comments', postId: 'post-1', commentId: 'comment-1' },
    'تعليق: المنشور وتعليقه',
  );
  assert.deepEqual(
    route({ type: 'reply', referenceId: 'post-1', commentId: 'comment-2' }),
    { kind: 'comments', postId: 'post-1', commentId: 'comment-2' },
    'رد: التعليق نفسه',
  );
  // تعليق بلا منشور معروف: الواجهة تستخرج المنشور من التعليق، لا يُخترع مسار.
  assert.deepEqual(
    route({ type: 'comment', commentId: 'comment-3' }),
    { kind: 'comments', postId: '', commentId: 'comment-3' },
    'تعليق بلا post_id يبقى تعليقاً',
  );
});

test('إعجاب التعليق يفتح التعليق لا المنشور فقط', () => {
  assert.deepEqual(
    route({ type: 'like', referenceId: 'post-1', commentId: 'comment-1', contentKind: 'photo' }),
    { kind: 'comments', postId: 'post-1', commentId: 'comment-1' },
    'إعجاب بتعليق',
  );
});

test('القصص تُفتح قصصاً لا منشورات: الرد والإعجاب والمشاهدة لصاحب الإشعار', () => {
  for (const type of ['story_like', 'story_reply', 'story_view']) {
    assert.deepEqual(
      route({ type, referenceId: 'story-1', actorId: ACTOR, userId: USER }),
      { kind: 'story', storyId: 'story-1', ownerId: USER },
      `${type}: قصة صاحب الإشعار`,
    );
  }
  // النوع القديم يحمل القصة في content_kind.
  for (const type of ['like', 'reply']) {
    assert.deepEqual(
      route({ type, contentKind: 'story', referenceId: 'story-1', actorId: ACTOR, userId: USER }),
      { kind: 'story', storyId: 'story-1', ownerId: USER },
      `${type} + content_kind=story: قصة صاحب الإشعار`,
    );
  }
});

test('الإشارة في القصة تُفتح قصة من أشار لا قصة صاحب الإشعار', () => {
  assert.deepEqual(
    route({ type: 'story_mention', referenceId: 'story-2', actorId: ACTOR, userId: USER }),
    { kind: 'story', storyId: 'story-2', ownerId: ACTOR },
    'story_mention: قصة الفاعل',
  );
  assert.deepEqual(
    route({ type: 'mention', contentKind: 'story', referenceId: 'story-2', actorId: ACTOR, userId: USER }),
    { kind: 'story', storyId: 'story-2', ownerId: ACTOR },
    'mention القديم + content_kind=story: قصة الفاعل',
  );
});

test('القصة بلا معرّف أو بلا صاحب لا تُفتح قصةً مخترعة', () => {
  assert.deepEqual(
    route({ type: 'story_like', userId: USER }),
    { kind: 'none' },
    'قصة بلا معرّف: لا وجهة',
  );
  assert.deepEqual(
    route({ type: 'story_view', referenceId: 'story-1' }),
    { kind: 'none' },
    'بلا صاحب إشعار لا قصة تُفتح',
  );
});

test('نوع غير معروف أو معرّفات ناقصة: لا وجهة ولا مسار مخترع', () => {
  assert.deepEqual(route({ type: 'system', referenceId: 'post-1' }), { kind: 'post', postId: 'post-1' });
  assert.deepEqual(route({ type: 'system' }), { kind: 'none' });
  assert.deepEqual(route({}), { kind: 'none' });
  assert.deepEqual(route({ type: 'like' }), { kind: 'none' }, 'إعجاب بلا منشور');
});
