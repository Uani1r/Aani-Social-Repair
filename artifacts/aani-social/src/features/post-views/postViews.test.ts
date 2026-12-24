/**
 * اختبارات وحدة لمنطق مشاهدات المنشورات:
 * - أهلية المنشور (أصلي لصاحب الملف، بلا إعادة نشر/مشاركة).
 * - منع مشاهدة صاحب المنشور واحتساب مشاهدة الزائر المسموح له.
 * - شرط الظهور (50%) ومدة الانتظار (ثانية واحدة).
 * - عدم تكرار التسجيل للحساب نفسه على المنشور نفسه، وعدم إرسال طلبات متزامنة.
 * - عدم تحديث العدد إلا بعد نجاح التسجيل في قاعدة البيانات.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  POST_VIEW_DWELL_MS,
  POST_VIEW_MIN_RATIO,
  canRecordPostView,
  createPostViewTracker,
  isEligibleProfilePost,
  isPostVisibleEnough,
} from './services/postViews';

const OWNER = 'owner-1';
const VISITOR = 'viewer-1';

const originalPost = { id: 'post-1', user_id: OWNER, reposter_id: null };
const repostedPost = { id: 'post-2', user_id: 'other-1', reposter_id: OWNER };
const selfRepost = { id: 'post-3', user_id: OWNER, reposter_id: OWNER };
const otherPost = { id: 'post-4', user_id: 'other-1', reposter_id: null };

function createFakeTimers() {
  let nextId = 1;
  const pending = new Map<number, { callback: () => void; ms: number }>();
  return {
    api: {
      set: (callback: () => void, ms: number) => {
        const id = nextId++;
        pending.set(id, { callback, ms });
        return id;
      },
      clear: (handle: unknown) => {
        pending.delete(handle as number);
      },
    },
    advanceAll() {
      for (const [id, entry] of [...pending]) {
        pending.delete(id);
        entry.callback();
      }
    },
    pendingMs: () => [...pending.values()].map(entry => entry.ms),
    size: () => pending.size,
  };
}

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

test('المنشور الأصلي لصاحب الملف فقط هو المؤهّل للعدّاد', () => {
  assert.equal(isEligibleProfilePost(originalPost, OWNER), true);
  assert.equal(isEligibleProfilePost(repostedPost, OWNER), false);
  assert.equal(isEligibleProfilePost(selfRepost, OWNER), false);
  assert.equal(isEligibleProfilePost(otherPost, OWNER), false);
  assert.equal(isEligibleProfilePost(originalPost, null), false);
  assert.equal(isEligibleProfilePost(originalPost, undefined), false);
});

test('صاحب المنشور لا تُحتسب مشاهدته والزائر المسموح له تُحتسب', () => {
  assert.equal(canRecordPostView(originalPost, OWNER, OWNER), false);
  assert.equal(canRecordPostView(originalPost, VISITOR, OWNER), true);
  assert.equal(canRecordPostView(originalPost, null, OWNER), false);
  assert.equal(canRecordPostView(originalPost, undefined, OWNER), false);
  // إعادة النشر أو منشور حساب آخر لا يُسجَّل حتى لو كان المشاهد زائراً.
  assert.equal(canRecordPostView(repostedPost, VISITOR, OWNER), false);
  assert.equal(canRecordPostView(otherPost, VISITOR, OWNER), false);
});

test('شرط الظهور: 50% على الأقل ومتقاطع فقط', () => {
  assert.equal(POST_VIEW_MIN_RATIO, 0.5);
  assert.equal(isPostVisibleEnough({ isIntersecting: true, intersectionRatio: 0.5 }), true);
  assert.equal(isPostVisibleEnough({ isIntersecting: true, intersectionRatio: 0.75 }), true);
  assert.equal(isPostVisibleEnough({ isIntersecting: true, intersectionRatio: 0.49 }), false);
  assert.equal(isPostVisibleEnough({ isIntersecting: false, intersectionRatio: 1 }), false);
});

test('لا تُسجَّل المشاهدة قبل انتهاء ثانية الظهور، وتُسجَّل بعدها مرة واحدة', async () => {
  const timers = createFakeTimers();
  const requests: string[] = [];
  const recorded: Array<{ postId: string; viewCount?: number }> = [];
  const tracker = createPostViewTracker({
    canRecord: () => true,
    requestRecord: async postId => {
      requests.push(postId);
      return { ok: true, viewCount: 8 };
    },
    onRecorded: (postId, viewCount) => recorded.push({ postId, viewCount }),
    timers: timers.api,
  });

  tracker.updateVisibility(originalPost.id, { isIntersecting: true, intersectionRatio: 0.6 });
  assert.deepEqual(timers.pendingMs(), [POST_VIEW_DWELL_MS]);
  assert.equal(requests.length, 0, 'لا طلب قبل انتهاء المدة');

  // تحديثات ظهور متكررة أثناء الانتظار لا تكرر المؤقت.
  tracker.updateVisibility(originalPost.id, { isIntersecting: true, intersectionRatio: 0.9 });
  assert.equal(timers.size(), 1);

  timers.advanceAll();
  await flush();

  assert.deepEqual(requests, [originalPost.id]);
  assert.deepEqual(recorded, [{ postId: originalPost.id, viewCount: 8 }]);
  assert.equal(tracker.isRecorded(originalPost.id), true);

  // زيارة جديدة للمنشور نفسه لا تكرر التسجيل.
  tracker.updateVisibility(originalPost.id, { isIntersecting: true, intersectionRatio: 1 });
  assert.equal(timers.size(), 0);
  timers.advanceAll();
  await flush();
  assert.deepEqual(requests, [originalPost.id]);
});

test('الخروج من شرط الظهور قبل ثانية يلغي التسجيل', async () => {
  const timers = createFakeTimers();
  const requests: string[] = [];
  const tracker = createPostViewTracker({
    canRecord: () => true,
    requestRecord: async postId => {
      requests.push(postId);
      return { ok: true, viewCount: 1 };
    },
    timers: timers.api,
  });

  tracker.updateVisibility('post-1', { isIntersecting: true, intersectionRatio: 0.8 });
  assert.equal(tracker.hasPendingTimer('post-1'), true);
  tracker.updateVisibility('post-1', { isIntersecting: true, intersectionRatio: 0.4 });
  assert.equal(tracker.hasPendingTimer('post-1'), false);
  timers.advanceAll();
  await flush();
  assert.deepEqual(requests, []);

  // ثم يعود للظهور فيُسجَّل لاحقاً.
  tracker.updateVisibility('post-1', { isIntersecting: true, intersectionRatio: 0.5 });
  timers.advanceAll();
  await flush();
  assert.deepEqual(requests, ['post-1']);
});

test('صاحب المنشور لا يُسجَّل له شيء ولو تحقق الظهور', async () => {
  const timers = createFakeTimers();
  const requests: string[] = [];
  const tracker = createPostViewTracker({
    canRecord: postId => canRecordPostView(originalPost, OWNER, OWNER) && postId === originalPost.id,
    requestRecord: async postId => {
      requests.push(postId);
      return { ok: true, viewCount: 1 };
    },
    timers: timers.api,
  });

  tracker.updateVisibility(originalPost.id, { isIntersecting: true, intersectionRatio: 1 });
  assert.equal(tracker.hasPendingTimer(originalPost.id), false);
  timers.advanceAll();
  await flush();
  assert.deepEqual(requests, []);
  assert.equal(tracker.isRecorded(originalPost.id), false);
});

test('فشل التسجيل لا يزيد العدد ولا يمنع إعادة المحاولة، والتزامن لا يكرر الطلب', async () => {
  const timers = createFakeTimers();
  let attempts = 0;
  let resolveFirst: ((value: { ok: boolean; viewCount?: number }) => void) | null = null;
  const recorded: Array<{ postId: string; viewCount?: number }> = [];
  const tracker = createPostViewTracker({
    canRecord: () => true,
    requestRecord: postId => {
      attempts += 1;
      if (attempts === 1) {
        return new Promise(resolve => {
          resolveFirst = resolve;
        });
      }
      return Promise.resolve({ ok: true, viewCount: 2 });
    },
    onRecorded: (postId, viewCount) => recorded.push({ postId, viewCount }),
    timers: timers.api,
  });

  // طلب أول متزامن: مؤقت واحد ثم طلب واحد أثناء التنفيذ.
  tracker.updateVisibility('post-1', { isIntersecting: true, intersectionRatio: 1 });
  timers.advanceAll();
  tracker.updateVisibility('post-1', { isIntersecting: true, intersectionRatio: 1 });
  assert.equal(timers.size(), 0, 'لا مؤقت ثانٍ أثناء الطلب الجاري');
  assert.equal(attempts, 1);

  // فشل الطلب الأول: لا تحديث للعدد ولا اعتبار المنشور مسجَّلاً.
  resolveFirst!({ ok: false });
  await flush();
  assert.deepEqual(recorded, []);
  assert.equal(tracker.isRecorded('post-1'), false);

  // إعادة المحاولة تنجح وتُبلّغ بالعدد الحقيقي مرة واحدة.
  tracker.updateVisibility('post-1', { isIntersecting: true, intersectionRatio: 1 });
  assert.equal(tracker.hasPendingTimer('post-1'), true);
  timers.advanceAll();
  await flush();
  assert.equal(attempts, 2);
  assert.deepEqual(recorded, [{ postId: 'post-1', viewCount: 2 }]);
  assert.equal(tracker.isRecorded('post-1'), true);
});
