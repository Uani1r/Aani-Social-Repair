import assert from 'node:assert/strict';
import test from 'node:test';

import { NOTIFICATION_ACTIONS, notificationActionFor } from './notificationCopy';

/**
 * تغطية الأنواع الفعلية في البطاقة داخل التطبيق، وتطابق الأفعال مع Push،
 * وعدم استخدام العبارات العامة القديمة كنص للبطاقة.
 */

const TYPES = [
  'message',
  'call',
  'like',
  'post_like',
  'story_like',
  'comment',
  'reply',
  'mention',
  'repost',
  'follow',
  'new_follower',
  'followed',
  'started_following',
  'follow_request',
  'follow_accepted',
  'story_reply',
  'story_mention',
  'story_view',
];

test('كل نوع إشعار فعلي له فعل مطابق لصياغة Push', () => {
  const expected: Record<string, string> = {
    message: 'أرسل إليك رسالة',
    call: 'اتصل بك',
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

  for (const type of TYPES) {
    assert.equal(notificationActionFor(type), expected[type], `${type}: الفعل الصحيح`);
    assert.equal(NOTIFICATION_ACTIONS[type], expected[type], `${type}: الخريطة تطابق الصياغة`);
  }
});

test('لا عبارات عامة قديمة كنص للبطاقة', () => {
  const banned = ['تفاعل جديد', 'تعليق جديد', 'متابع جديد', 'إشعار جديد', 'لديك'];
  for (const type of TYPES) {
    const action = notificationActionFor(type);
    for (const phrase of banned) {
      assert(!action.includes(phrase), `${type}: لا «${phrase}» في نص البطاقة`);
    }
  }
});

test('القصص والرسائل والمكالمات لا تتغير صياغتها خطأً', () => {
  assert.equal(notificationActionFor('like', { contentKind: 'story' }), 'أعجب بقصتك');
  assert.equal(notificationActionFor('reply', { contentKind: 'story' }), 'رد على قصتك');
  assert.equal(notificationActionFor('like', { hasComment: true }), 'أعجب بتعليقك');
  assert.equal(
    notificationActionFor('message', { contentKind: 'story' }),
    'أرسل إليك رسالة',
    'نوع الرسالة لا يتحول إلى فعل قصة',
  );
  assert.equal(notificationActionFor('call', { contentKind: 'story' }), 'اتصل بك');
});

test('نوع غير معروف: نص احتياطي لا ينسب فعلاً', () => {
  assert.equal(notificationActionFor('system'), 'نشاط جديد على حسابك');
  assert.equal(notificationActionFor(''), 'نشاط جديد على حسابك');
});
