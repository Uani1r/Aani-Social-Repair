/**
 * زر «عرض العنصر المبلّغ عنه» — التسمية والنوع والفتح (بلا React ولا متصفح).
 *
 * يُثبت:
 *   * تسمية الزر لكل نوع Actually: منشور كتابي/صور، فيديو، ريلز، ستوري، ملف
 *     شخصي، وتعليق — والتسمية الافتراضية لنوع غير معروف.
 *   * استخدام المعرّف الأصلي والمصدر الصحيح، ولا يُخلط معرّف منشور بمعرّف قصة
 *     أو حساب.
 *   * العنصر المحذوف أو غير المتاح (قصة خارج الجمهور، هدف غير موثوق) لا يُفتح،
 *     وتظهر رسالة واضحة.
 *   * حمولة الفتح تحمل هوية العنصر فقط، ولا تُقبل حمولة ناقصة أو غير معروفة.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { AdminReportDetails, AdminReportRow } from '../console/types';
import {
  AANI_OPEN_REPORT_TARGET_EVENT,
  REPORT_TARGET_UNAVAILABLE,
  canOpenReportTarget,
  openReportTarget,
  parseReportTargetOpenDetail,
  reportTargetActionLabel,
  reportTargetItem,
  type ReportTargetOpenDetail,
} from '../console/reportTarget';

const POST_ID = '90000000-0000-4000-8000-000000000001';
const STORY_ID = '9a000000-0000-4000-8000-000000000001';
const COMMENT_ID = 'c0000000-0000-4000-8000-000000000001';
const ACCOUNT_ID = 'a0000000-0000-4000-8000-000000000002';

function detailsOf(overrides: {
  source: string;
  kind: string;
  contentId: string | null;
  contentAvailable?: boolean;
  targetAvailable?: boolean;
  preview?: Record<string, unknown> | null;
  comment?: { id: string; post_id: string | null };
}): AdminReportDetails {
  return {
    source: overrides.source,
    kind: overrides.kind,
    report: {
      id: 'r-1',
      source: overrides.source,
      kind: overrides.kind,
      reason: 'محتوى مخالف',
      details: '',
      status: 'pending',
      created_at: '2026-12-01T10:00:00.000Z',
      resolved_at: null,
      resolution: null,
      resolution_note: null,
    },
    reporter: {
      id: ACCOUNT_ID,
      username: 'user1',
      full_name: null,
      avatar_url: null,
      available: true,
      href: null,
    },
    target: {
      id: ACCOUNT_ID,
      username: 'user2',
      full_name: null,
      avatar_url: null,
      available: overrides.targetAvailable ?? true,
      source: 'reported',
      preview: null,
      href: null,
    },
    content: {
      id: overrides.contentId,
      available: overrides.contentAvailable ?? true,
      excerpt: null,
      preview: (overrides.preview ?? null) as AdminReportDetails['content']['preview'],
    },
    allowed_actions: ['delete_content', 'suspend_account', 'reject'],
    history: [],
    ...(overrides.comment ? { comment: overrides.comment } : {}),
  } as unknown as AdminReportDetails;
}

const textPost = detailsOf({
  source: 'reports',
  kind: 'post',
  contentId: POST_ID,
  preview: { available: true, type: 'post', post_type: 'text' },
});

const photoPost = detailsOf({
  source: 'reports',
  kind: 'post',
  contentId: POST_ID,
  preview: { available: true, type: 'post', post_type: 'photo', media_url: 'https://cdn.test/p.png' },
});

const videoPost = detailsOf({
  source: 'reports',
  kind: 'post',
  contentId: POST_ID,
  preview: { available: true, type: 'post', post_type: 'video', destination: 'feed' },
});

const reelPost = detailsOf({
  source: 'reports',
  kind: 'reel',
  contentId: POST_ID,
  preview: { available: true, type: 'reel', post_type: 'reel', destination: 'reels' },
});

const story = detailsOf({
  source: 'story_reports',
  kind: 'story',
  contentId: STORY_ID,
  preview: { available: true, type: 'story' },
});

const hiddenStory = detailsOf({
  source: 'story_reports',
  kind: 'story',
  contentId: STORY_ID,
  preview: { available: false, type: 'story', reason: 'القصة خارج جمهورك المسموح' },
});

const account = detailsOf({
  source: 'user_reports',
  kind: 'account',
  contentId: null,
  preview: { available: true, type: 'account' },
});

const comment = detailsOf({
  source: 'comment_reports',
  kind: 'comment',
  contentId: POST_ID,
  preview: null,
  comment: { id: COMMENT_ID, post_id: POST_ID },
});

const deletedPost = detailsOf({
  source: 'reports',
  kind: 'post',
  contentId: null,
  contentAvailable: false,
  preview: null,
});

test('تسمية الزر تغيّر نصها بحسب نوع العنصر الفعلي', () => {
  assert.equal(reportTargetActionLabel(reportTargetItem(textPost)), 'عرض المنشور');
  assert.equal(reportTargetActionLabel(reportTargetItem(photoPost)), 'عرض المنشور');
  assert.equal(reportTargetActionLabel(reportTargetItem(videoPost)), 'عرض الريل');
  assert.equal(reportTargetActionLabel(reportTargetItem(reelPost)), 'عرض الريل');
  assert.equal(reportTargetActionLabel(reportTargetItem(story)), 'عرض الستوري');
  assert.equal(reportTargetActionLabel(reportTargetItem(account)), 'عرض الملف الشخصي');
  assert.equal(reportTargetActionLabel(reportTargetItem(comment)), 'عرض التعليق');
  assert.equal(reportTargetActionLabel(null), 'عرض العنصر');
});

test('الفتح يستخدم المعرّف الأصلي والمصدر الصحيح لكل نوع', () => {
  const text = reportTargetItem(textPost);
  assert.equal(text.kind, 'post');
  assert.equal(text.id, POST_ID);
  assert.equal(text.ownerId, null);
  assert.equal(text.commentId, null);

  const video = reportTargetItem(videoPost);
  assert.equal(video.kind, 'post');
  assert.equal(video.labelKind, 'reel');
  assert.equal(video.id, POST_ID);

  const reel = reportTargetItem(reelPost);
  assert.equal(reel.kind, 'reel');
  assert.equal(reel.id, POST_ID);

  const storyItem = reportTargetItem(story);
  assert.equal(storyItem.kind, 'story');
  assert.equal(storyItem.id, STORY_ID);
  assert.equal(storyItem.ownerId, ACCOUNT_ID);
  assert.equal(storyItem.id === POST_ID, false, 'لا يُخلط معرّف القصة بمعرّف المنشور');

  const accountItem = reportTargetItem(account);
  assert.equal(accountItem.kind, 'account');
  assert.equal(accountItem.id, ACCOUNT_ID);
  assert.equal(accountItem.id === POST_ID, false, 'لا يُخلط معرّف الحساب بمعرّف المنشور');

  const commentItem = reportTargetItem(comment);
  assert.equal(commentItem.kind, 'comment');
  assert.equal(commentItem.commentId, COMMENT_ID);
  assert.equal(commentItem.postId, POST_ID);
  assert.equal(commentItem.id, COMMENT_ID);
  assert.equal(commentItem.id === POST_ID, false, 'التعليق غير صفحة المنشور');
});

test('العنصر المحذوف أو غير المتاح لا يُفتح وتظهر رسالة واضحة', () => {
  const deleted = reportTargetItem(deletedPost);
  assert.equal(deleted.available, false);
  assert.equal(deleted.unavailableReason, REPORT_TARGET_UNAVAILABLE);
  assert.equal(canOpenReportTarget(deleted), false);
  assert.equal(reportTargetActionLabel(deleted), 'عرض المنشور');
  let dispatched = 0;
  const opened = openReportTarget(deleted, () => {
    dispatched += 1;
  });
  assert.equal(opened, false);
  assert.equal(dispatched, 0, 'لا حدث للعنصر غير المتاح');

  const hidden = reportTargetItem(hiddenStory);
  assert.equal(hidden.available, false);
  assert.match(hidden.unavailableReason ?? '', /خارج جمهورك/);
  assert.equal(canOpenReportTarget(hidden), false);

  const untrustedAccount = reportTargetItem(
    detailsOf({ source: 'user_reports', kind: 'account', contentId: null, targetAvailable: false }),
  );
  assert.equal(untrustedAccount.available, false);
  assert.equal(canOpenReportTarget(untrustedAccount), false);
});

test('الفتح يُطلق حدثاً واحداً بهوية العنصر فقط', () => {
  const sent: Array<{ event: string; detail: ReportTargetOpenDetail }> = [];
  const item = reportTargetItem(story);
  const opened = openReportTarget(item, (event, detail) => {
    sent.push({ event, detail });
  });

  assert.equal(opened, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].event, AANI_OPEN_REPORT_TARGET_EVENT);
  assert.equal(sent[0].detail.kind, 'story');
  assert.equal(sent[0].detail.id, STORY_ID);
  assert.equal(sent[0].detail.ownerId, ACCOUNT_ID);
  assert.equal(sent[0].detail.postId, null);

  assert.equal(parseReportTargetOpenDetail(sent[0].detail)?.id, STORY_ID);
});

test('حمولة الفتح الناقصة أو المجهولة لا تُقبل', () => {
  assert.equal(parseReportTargetOpenDetail(null), null);
  assert.equal(parseReportTargetOpenDetail({ kind: 'post', id: '  ' }), null);
  assert.equal(parseReportTargetOpenDetail({ kind: 'unknown', id: POST_ID }), null);
  assert.equal(parseReportTargetOpenDetail({ kind: 'story', id: STORY_ID }), null, 'ستوري بلا صاحب');
  assert.equal(parseReportTargetOpenDetail({ kind: 'comment', id: COMMENT_ID, postId: POST_ID }), null, 'تعليق بلا معرّف تعليق');
  assert.deepEqual(parseReportTargetOpenDetail({ kind: 'post', id: POST_ID, extra: 'x' }), {
    kind: 'post',
    id: POST_ID,
    postId: null,
    commentId: null,
    ownerId: null,
  });
});

test('صفّ البلاغ وحده يكفي حين لا تُقرأ التفاصيل بعد', () => {
  const row = {
    source: 'story_reports',
    kind: 'story',
    id: 'r-2',
    reason: 'قصة مخالفة',
    details: '',
    status: 'pending',
    created_at: '2026-12-01T10:00:00.000Z',
    resolved_at: null,
    resolution: null,
    resolution_note: '',
    reporter_username: 'user1',
    reporter_full_name: null,
    reporter_avatar_url: null,
    target_user_id: ACCOUNT_ID,
    target_source: 'content_owner',
    target_available: true,
    target_username: 'user2',
    target_full_name: null,
    target_avatar_url: null,
    target_excerpt: null,
    target_content_id: STORY_ID,
    content_available: true,
  } as AdminReportRow;

  const item = reportTargetItem(null, row);
  assert.equal(item.kind, 'story');
  assert.equal(item.id, STORY_ID);
  assert.equal(item.ownerId, ACCOUNT_ID);
  assert.equal(canOpenReportTarget(item), true);
});
