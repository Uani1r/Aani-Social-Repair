/**
 * اختبارات «زوار الملف» (واجهة + خدمة + ترحيل) وروابط الملفات الشخصية في
 * التعليقات والإعجابات — منطق خالص ومصادر، بلا شبكة ولا قاعدة حقيقية.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  mergeVisitors,
  parseProfileVisitorsPage,
  formatVisitorLastVisit,
  PROFILE_VISITORS_PERMISSION,
  type ProfileVisitor,
} from '../service';
import {
  ADMIN_PERMISSION_BY_KEY,
  adminCanDelegatePermission,
  adminDefaultPermissions,
  adminHasPermission,
  adminIsDelegable,
  adminIsPermissionLockedToCapability,
} from '../../admin-panel/permissions/catalog';
import { PERMISSION_SECTIONS } from '../../admin-panel/console/format';

const SERVICE_SOURCE = readFileSync(new URL('../service.ts', import.meta.url), 'utf8');
const SCREEN_SOURCE = readFileSync(new URL('../ProfileVisitorsScreen.tsx', import.meta.url), 'utf8');
const PROFILE_SOURCE = readFileSync(new URL('../../../pages/ProfilePage.tsx', import.meta.url), 'utf8');
const APP_SOURCE = readFileSync(new URL('../../../App.tsx', import.meta.url), 'utf8');
const COMMENT_ITEM_SOURCE = readFileSync(new URL('../../../components/CommentItem.tsx', import.meta.url), 'utf8');
const COMMENTS_LIST_SOURCE = readFileSync(new URL('../../../components/comments/CommentsList.tsx', import.meta.url), 'utf8');
const COMMENTS_DRAWER_SOURCE = readFileSync(new URL('../../../components/CommentsDrawer.tsx', import.meta.url), 'utf8');
const LIKES_SOURCE = readFileSync(new URL('../../../components/LikesListSheet.tsx', import.meta.url), 'utf8');
const MIGRATION_SOURCE = readFileSync(
  new URL('../../../../supabase/migrations/20280207000000_profile_visitors.sql', import.meta.url),
  'utf8',
);

const validRow = {
  userId: 'u-1',
  username: 'visitor',
  fullName: 'زائر',
  displayName: null,
  avatarUrl: null,
  isPrivate: false,
  isVerified: false,
  lastVisitedAt: '2026-02-01T10:20:30.123456+00:00',
  visitCount: 2,
  isFollowing: true,
  followsMe: false,
  requestPending: false,
};

test('محلّل صفحة الزوار يقبل الشكل الصحيح ويرفض غير الصالح (fail-closed)', () => {
  const parsed = parseProfileVisitorsPage({ ok: true, total: 1, limit: 30, offset: 0, rows: [validRow] });
  assert.ok(parsed);
  assert.equal(parsed?.total, 1);
  assert.equal(parsed?.rows[0]?.userId, 'u-1');
  assert.equal(parsed?.rows[0]?.isFollowing, true);

  assert.equal(parseProfileVisitorsPage({ ok: false, error: 'x', rows: [] }), null);
  assert.equal(parseProfileVisitorsPage({ ok: true, total: -1, limit: 30, offset: 0, rows: [] }), null);
  assert.equal(parseProfileVisitorsPage({ ok: true, total: 1, limit: 30, offset: 0, rows: [{ ...validRow, userId: '' }] }), null);
  assert.equal(parseProfileVisitorsPage({ ok: true, total: 1, limit: 30, offset: 0, rows: [{ ...validRow, lastVisitedAt: 'not-a-date' }] }), null);
  assert.equal(parseProfileVisitorsPage(null), null);
});

test('دمج الصفحات يمنع تكرار الزوار ويحافظ على ترتيب الخادم (الأحدث أولاً)', () => {
  const first: ProfileVisitor = { ...validRow, userId: 'u-2', lastVisitedAt: '2026-02-02T00:00:00Z' };
  const second: ProfileVisitor = { ...validRow, userId: 'u-1', lastVisitedAt: '2026-02-01T00:00:00Z' };
  const duplicate: ProfileVisitor = { ...validRow, userId: 'u-2', lastVisitedAt: '2026-02-03T00:00:00Z' };
  const merged = mergeVisitors([first, second], [duplicate, { ...validRow, userId: 'u-3' }]);
  assert.deepEqual(merged.map(visitor => visitor.userId), ['u-2', 'u-1', 'u-3']);
});

test('عرض وقت الزيارة محلياً بالعربية مع الحفاظ على التوقيت الأصلي في dateTime', () => {
  const iso = '2026-02-01T10:20:30.123456+00:00';
  const text = formatVisitorLastVisit(iso);
  assert.notEqual(text, 'غير متاح');
  assert.ok(text.length > 0);
  assert.equal(formatVisitorLastVisit('bad-date'), 'غير متاح');
  assert.match(SCREEN_SOURCE, /<time[\s\S]*dateTime=\{visitor\.lastVisitedAt\}/);
  assert.match(SCREEN_SOURCE, /formatVisitorLastVisit\(visitor\.lastVisitedAt\)/);
});

test('الشاشة كاملة مستقلة: عنوان، حالات تحميل/فراغ/خطأ، صفحات، زر رجوع', () => {
  assert.match(SCREEN_SOURCE, /زوار الملف/);
  assert.match(SCREEN_SOURCE, /ListSkeleton/);
  assert.match(SCREEN_SOURCE, /profile-visitors-empty/);
  assert.match(SCREEN_SOURCE, /profile-visitors-retry/);
  assert.match(SCREEN_SOURCE, /إعادة المحاولة/);
  assert.match(SCREEN_SOURCE, /تحميل المزيد/);
  assert.match(SCREEN_SOURCE, /goBackOrPush\('\/profile'\)/);
  assert.match(SCREEN_SOURCE, /overflow-y-auto/);
  assert.match(SCREEN_SOURCE, /mergeVisitors\(/);
  // ليست نافذة ولا Bottom Sheet: لا بوابة createPortal ولا overlay نافذة.
  assert.equal(/createPortal/.test(SCREEN_SOURCE), false);
  // زر المتابعة هو FollowButton القائم، لا زر موازٍ.
  assert.match(SCREEN_SOURCE, /import FollowButton from '@\/components\/FollowButton'/);
  assert.match(SCREEN_SOURCE, /<FollowButton/);
  // الضغط على الصورة/الاسم يفتح الملف الشخصي، وزر المتابعة خارج الرابط.
  assert.match(SCREEN_SOURCE, /const profileHref = `\/profile\/\$\{encodeURIComponent\(visitor\.userId\)\}`;/);
  assert.match(SCREEN_SOURCE, /<Link[\s\S]*?href=\{profileHref\}[\s\S]*?className="absolute inset-0 z-0 cursor-pointer rounded-xl"/);
  const linkAt = SCREEN_SOURCE.indexOf('<Link');
  const linkEnd = SCREEN_SOURCE.indexOf('/>', linkAt);
  const followAt = SCREEN_SOURCE.indexOf('<FollowButton');
  assert.ok(linkEnd > 0 && followAt > linkEnd, 'زر المتابعة يجب أن يكون خارج رابط الملف الشخصي');
});

test('المسار مسجّل قبل /profile/:userId حتى لا يعترضه معرّف الحساب', () => {
  const visitorsRoute = APP_SOURCE.indexOf('path="/profile/visitors"');
  const userRoute = APP_SOURCE.indexOf('path="/profile/:userId"');
  assert.ok(visitorsRoute > 0, 'مسار زوار الملف غير مسجّل');
  assert.ok(userRoute > visitorsRoute, 'مسار الزوار يجب أن يسبق مسار معرّف الحساب');
});

test('زر زوار الملف في الملف الشخصي يظهر لصاحب الحساب فقط وبعد تحقق خادمي (fail-closed)', () => {
  const entry = PROFILE_SOURCE.indexOf('data-testid="profile-visitors-entry"');
  const editRow = PROFILE_SOURCE.indexOf('onClick={startProfileEditing}');
  assert.ok(entry > 0, 'زر زوار الملف غير موجود');
  assert.ok(entry < editRow, 'زر زوار الملف يجب أن يكون فوق زر تعديل الملف الشخصي');
  const block = PROFILE_SOURCE.slice(Math.max(0, entry - 600), entry + 400);
  assert.match(block, /own && profileVisitorsAllowed/);
  assert.match(block, /href="\/profile\/visitors"/);
  assert.match(block, /profile-settings-row profile-settings-link/);
  assert.match(PROFILE_SOURCE, /hasProfileVisitorsPermission\(\)/);
  assert.match(PROFILE_SOURCE, /setProfileVisitorsAllowed\(false\)/);
  assert.match(PROFILE_SOURCE, /recordProfileVisit\(activeUserId\)/);
  assert.match(PROFILE_SOURCE, /person\.id !== activeUserId/);
  assert.match(PROFILE_SOURCE, /blockRelationship === 'blocked_by'/);
  // لا نافذة منبثقة: التنقل إلى مسار كامل.
  assert.ok(PROFILE_SOURCE.includes('href="/profile/visitors"'));
});

test('تسجيل الزيارة لا يرسل هوية الزائر من العميل ولا يحدث للملف الذاتي', () => {
  assert.match(SERVICE_SOURCE, /p_profile_owner_id: profileOwnerId/);
  assert.equal(/visitor_id/.test(SERVICE_SOURCE), false, 'العميل لا يرسل visitor_id');
  assert.match(SERVICE_SOURCE, /PROFILE_VISITORS_PERMISSION = 'profile\.visitors\.read'/);
  assert.match(MIGRATION_SOURCE, /profile_owner_id <> visitor_id/);
  assert.match(MIGRATION_SOURCE, /primary key \(profile_owner_id, visitor_id\)/);
  assert.match(MIGRATION_SOURCE, /on conflict \(profile_owner_id, visitor_id\) do update/);
  assert.match(MIGRATION_SOURCE, /last_visited_at = now\(\)/);
  assert.match(MIGRATION_SOURCE, /visit_count = public\.profile_visits\.visit_count \+ 1/);
});

test('ترحيل الزوار: RLS، منع قراءة زوار الآخرين، منع الانتحال، احترام الحظر', () => {
  assert.match(MIGRATION_SOURCE, /alter table public\.profile_visits enable row level security/);
  assert.match(MIGRATION_SOURCE, /revoke all on table public\.profile_visits from public, anon, authenticated/);
  assert.match(MIGRATION_SOURCE, /grant select on table public\.profile_visits to authenticated/);
  assert.match(MIGRATION_SOURCE, /profile_owner_id = auth\.uid\(\)/);
  assert.match(MIGRATION_SOURCE, /_aani_profile_visitors_allowed\(\)/);
  assert.match(MIGRATION_SOURCE, /not public\.aani_profile_blocked_for_viewer\(visitor_id\)/);
  // الزيارة تُسجَّل بهوية الجلسة وحدها.
  assert.match(MIGRATION_SOURCE, /v_visitor uuid := auth\.uid\(\)/);
  assert.match(MIGRATION_SOURCE, /if p_profile_owner_id = v_visitor then/);
  assert.match(MIGRATION_SOURCE, /if public\.aani_blocks_exist\(p_profile_owner_id, v_visitor\) then/);
  // قائمة الزوار لصاحب الجلسة وحده، مرتّبة بالأحدث، ومقيّدة بالحظر.
  assert.match(MIGRATION_SOURCE, /where v\.profile_owner_id = v_uid/);
  assert.match(MIGRATION_SOURCE, /order by e\.last_visited_at desc, e\.visitor_id asc/);
  assert.match(MIGRATION_SOURCE, /and not public\.aani_profile_blocked_for_viewer\(v\.visitor_id\)/);
  assert.match(MIGRATION_SOURCE, /if not public\._aani_profile_visitors_allowed\(\) then/);
  // لا تُمنح الدوال لـanon.
  assert.match(MIGRATION_SOURCE, /revoke all on function public\.aani_record_profile_visit\(uuid\) from public, anon/);
  assert.match(MIGRATION_SOURCE, /revoke all on function public\.aani_profile_visitors\(integer, integer\) from public, anon/);
});

test('الصلاحية مستقلة: اختيارية، قابلة للتفويض لحساب عادي، ولا تفتح لوحة الإدارة', () => {
  const definition = ADMIN_PERMISSION_BY_KEY.get(PROFILE_VISITORS_PERMISSION);
  assert.ok(definition, 'المفتاح غير موجود في كتالوج الصلاحيات');
  assert.equal(definition?.optIn, true, 'يجب أن تكون اختيارية لا تُمنح افتراضياً');
  assert.equal(adminIsDelegable(PROFILE_VISITORS_PERMISSION), true);
  assert.equal(adminHasPermission('admin', PROFILE_VISITORS_PERMISSION), false, 'غير ممنوحة افتراضياً للحساب الإداري');
  assert.equal(adminHasPermission('none', PROFILE_VISITORS_PERMISSION), false, 'غير ممنوحة افتراضياً للجميع');
  assert.equal(adminDefaultPermissions('admin').has(PROFILE_VISITORS_PERMISSION), false);
  assert.equal(adminIsPermissionLockedToCapability('none', PROFILE_VISITORS_PERMISSION), false);
  assert.equal(adminCanDelegatePermission('admin', 'none', PROFILE_VISITORS_PERMISSION).allowed, true);
  assert.equal(adminCanDelegatePermission('financial', 'none', PROFILE_VISITORS_PERMISSION).allowed, false);
  const section = PERMISSION_SECTIONS.find(item => item.id === 'profile-visitors');
  assert.ok(section, 'قسم الصلاحية غير معروض في اللوحة');
  assert.deepEqual(section?.permissions, [PROFILE_VISITORS_PERMISSION]);
  assert.notEqual(section?.delegable, false);
  // لا تُعدّ وصولاً للوحة، ومنحها لا يتطلب أن يملكها المفوّض.
  assert.match(MIGRATION_SOURCE, /where p\.permission <> 'profile\.visitors\.read'/);
  assert.match(MIGRATION_SOURCE, /p_permission not in \('admin\.gifts\.grant', 'profile\.visitors\.read'\)/);
});

test('التعليقات: فتح الملف الشخصي من الصورة والاسم وزر متابعة للأخرى دون تداخل', () => {
  assert.match(COMMENT_ITEM_SOURCE, /onOpenProfile/);
  assert.match(COMMENT_ITEM_SOURCE, /onClick=\{onOpenProfile \? \(\) => onOpenProfile\(comment\.user_id\) : undefined\}/);
  assert.match(COMMENT_ITEM_SOURCE, /<FollowButton/);
  assert.match(COMMENT_ITEM_SOURCE, /comment\.user_id !== currentUserId && followInfo/);
  // زر المتابعة لا يفتح الملف: FollowButton يوقف انتشار النقر بنفسه.
  assert.match(readFileSync(new URL('../../../components/FollowButton.tsx', import.meta.url), 'utf8'), /event\.stopPropagation\(\)/);
  // الردود المتداخلة تستلم خريطة حالات المتابعة كاملة مثل التعليق الرئيسي.
  assert.match(COMMENT_ITEM_SOURCE, /onOpenProfile=\{onOpenProfile\}/);
  assert.match(COMMENT_ITEM_SOURCE, /commentFollowInfo=\{commentFollowInfo\}/);
  // كل تعليق ورد يقرأ حالة صاحبه بـcomment.user_id، ولا يرث حالة التعليق الأب.
  assert.match(COMMENT_ITEM_SOURCE, /const followInfo = commentFollowInfo\?\.\[comment\.user_id\] \?\? null;/);
  assert.equal(/followInfo=\{followInfo\}/.test(COMMENT_ITEM_SOURCE), false, 'الردود لا ترث حالة التعليق الأب');
  // شارة التوثيق ومسافتها لم تتغير.
  assert.match(COMMENT_ITEM_SOURCE, /verified=\{author\?\.is_verified === true\}/);
  assert.match(COMMENT_ITEM_SOURCE, /badgeGapPx=\{IDENTITY_BADGE_GAP_PX\}/);
  // القائمة تمرّر الخريطة إلى كل تعليق.
  assert.match(COMMENTS_LIST_SOURCE, /onOpenProfile=\{onOpenProfile\}/);
  assert.match(COMMENTS_LIST_SOURCE, /commentFollowInfo=\{commentFollowInfo\}/);
  // الدرج يحمّل العلاقة الحقيقية ويفتح الملف بعد تحرير مدخل الرجوع.
  assert.match(COMMENTS_DRAWER_SOURCE, /releaseOverlayBackForNavigation\(\)/);
  assert.match(COMMENTS_DRAWER_SOURCE, /navigateTo\(`\/profile\/\$\{encodeURIComponent\(userId\)\}`\)/);
  assert.match(COMMENTS_DRAWER_SOURCE, /from\('follow_requests'\)/);
  assert.match(COMMENTS_DRAWER_SOURCE, /setFollowState\(userId,/);
});

test('اختبار المتصفح يمرّر بيانات التفاعلات إلى __aaniInteractionsFixture والزوار إلى __aaniProfileVisitorsFixture', () => {
  const APP_CLIENT_SOURCE = readFileSync(new URL('../../../test/appRuntimeClient.ts', import.meta.url), 'utf8');
  const SPEC_SOURCE = readFileSync(
    new URL('../../../../tests/browser/profile-visitors-and-social.spec.ts', import.meta.url),
    'utf8',
  );
  // العميل الوهمي يقرأ من البياناتين: التفاعلات (التعليقات/الإعجابات/المتابعة) والزوار.
  assert.match(APP_CLIENT_SOURCE, /__aaniInteractionsFixture/);
  assert.match(APP_CLIENT_SOURCE, /__aaniProfileVisitorsFixture/);
  assert.match(APP_CLIENT_SOURCE, /case 'comments': return interactionsFixture\.comments/);
  assert.match(APP_CLIENT_SOURCE, /case 'likes': return interactionsFixture\.likes/);
  assert.match(APP_CLIENT_SOURCE, /case 'follows': return interactionsFixture\.follows/);
  // الاختبار يزرع البياناتين في window قبل تحميل الصفحة، ولا يصطنع نجاحاً.
  assert.match(SPEC_SOURCE, /__aaniInteractionsFixture/);
  assert.match(SPEC_SOURCE, /__aaniProfileVisitorsFixture/);
  assert.match(SPEC_SOURCE, /page\.addInitScript\(/);
  assert.equal(/test\.skip|test\.fixme|test\.only/.test(SPEC_SOURCE), false);
});

test('الإعجابات: الصورة والاسم والمساحة التعريفية رابط واحد، والمتابعة مستقلة، وبلا تكرار', () => {
  assert.match(LIKES_SOURCE, /const profileHref = `\/profile\/\$\{encodeURIComponent\(user\.id\)\}`;/);
  assert.match(LIKES_SOURCE, /<Link[\s\S]*?href=\{profileHref\}[\s\S]*?className="absolute inset-0 z-0 cursor-pointer rounded-xl"/);
  assert.match(LIKES_SOURCE, /<Avatar profile=\{user\.profile\} \/>/);
  assert.match(LIKES_SOURCE, /user-identity-name-row/);
  assert.match(LIKES_SOURCE, /<FitSingleLineName/);
  assert.match(LIKES_SOURCE, /<VerifiedBadge \/>/);
  assert.match(LIKES_SOURCE, /user-identity-badge/);
  assert.match(LIKES_SOURCE, /new Set\(/);
  assert.match(LIKES_SOURCE, /releaseOverlayBackForNavigation\(\)/);
  const linkAt = LIKES_SOURCE.indexOf('<Link');
  const linkEnd = LIKES_SOURCE.indexOf('/>', linkAt);
  const followAt = LIKES_SOURCE.indexOf('<FollowButton');
  assert.ok(linkEnd > 0 && followAt > linkEnd, 'زر المتابعة يجب أن يكون خارج رابط الملف الشخصي');
});
