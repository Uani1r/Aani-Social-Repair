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
const RETENTION_MIGRATION_SOURCE = readFileSync(
  new URL('../../../../supabase/migrations/20280208000000_profile_visitors_retention.sql', import.meta.url),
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

  // الرد الفارغ من الخادم: limit = total = 0 صالح ويُعرض كحالة فراغ.
  const empty = parseProfileVisitorsPage({ ok: true, total: 0, limit: 0, offset: 0, rows: [] });
  assert.ok(empty);
  assert.equal(empty?.total, 0);
  assert.equal(empty?.rows.length, 0);
});

test('استجابة واحدة تعيد أكثر من 30 زائراً كاملةً دون تقطيع ودون طلب ثانٍ', () => {
  const rows = Array.from({ length: 32 }, (_, index) => ({
    ...validRow,
    userId: `u-${index + 1}`,
    lastVisitedAt: new Date(Date.UTC(2026, 1, 2, 10, 0, 0) - index * 60_000).toISOString(),
  }));
  const parsed = parseProfileVisitorsPage({ ok: true, total: rows.length, limit: rows.length, offset: 0, rows });
  assert.ok(parsed);
  assert.equal(parsed?.total, 32);
  assert.equal(parsed?.rows.length, 32);
  assert.equal(parsed?.limit, 32);
  assert.equal(parsed?.offset, 0);
  // لا تكرار في visitorId.
  assert.equal(new Set(parsed?.rows.map(visitor => visitor.userId)).size, 32);
  // ترتيب الخادم محفوظ: الأحدث أولاً.
  assert.equal(parsed?.rows[0]?.userId, 'u-1');
  assert.equal(parsed?.rows[31]?.userId, 'u-32');
  // الخادم يعيد كل الصفوف دون تقطيع.
  assert.match(RETENTION_MIGRATION_SOURCE, /jsonb_agg\(/);
  assert.equal(/row_number\(\)|filter \(where|v_offset|v_limit/.test(RETENTION_MIGRATION_SOURCE), false, 'لا تقطيع بـoffset/limit');
  assert.match(RETENTION_MIGRATION_SOURCE, /'limit', v_total/);
  assert.match(RETENTION_MIGRATION_SOURCE, /'offset', 0/);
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

test('الشاشة كاملة مستقلة: عنوان، حالات تحميل/فراغ/خطأ، جميع الزوار بلا تحميل المزيد، زر رجوع', () => {
  assert.match(SCREEN_SOURCE, /زوار الملف/);
  assert.match(SCREEN_SOURCE, /ListSkeleton/);
  assert.match(SCREEN_SOURCE, /profile-visitors-empty/);
  assert.match(SCREEN_SOURCE, /profile-visitors-retry/);
  assert.match(SCREEN_SOURCE, /إعادة المحاولة/);
  assert.match(SCREEN_SOURCE, /profile-visitors-total/);
  assert.match(SCREEN_SOURCE, /goBackOrPush\('\/profile'\)/);
  assert.match(SCREEN_SOURCE, /overflow-y-auto/);
  // استدعاء واحد يعيد جميع الزوار من الخادم، ولا زر «تحميل المزيد» ولا منطق صفحات.
  assert.equal((SCREEN_SOURCE.match(/fetchProfileVisitorsPage\(/g) ?? []).length, 1);
  assert.match(SCREEN_SOURCE, /fetchProfileVisitorsPage\(PROFILE_VISITORS_PAGE_SIZE, 0\)/);
  assert.equal(/loadMore|loadingMore|hasMore|profile-visitors-load-more|تحميل المزيد/.test(SCREEN_SOURCE), false);
  // الصفوف تُعرض كما أعادها الخادم (بلا تكرار) بمفتاح userId.
  assert.match(SCREEN_SOURCE, /setVisitors\(result\.data\.rows\)/);
  assert.match(SCREEN_SOURCE, /key=\{visitor\.userId\}/);
  // ليست نافذة ولا Bottom Sheet: لا بوابة createPortal ولا overlay نافذة.
  assert.equal(/createPortal/.test(SCREEN_SOURCE), false);
  // زر المتابعة هو FollowButton القائم، لا زر موازٍ.
  assert.match(SCREEN_SOURCE, /import FollowButton from '@\/components\/FollowButton'/);
  assert.match(SCREEN_SOURCE, /<FollowButton/);
  // الضغط على الصورة/الاسم يفتح الملف الشخصي، وزر المتابعة خارج الرابط.
  assert.match(SCREEN_SOURCE, /<Link[\s\S]*href=\{`\/profile\/\$\{encodeURIComponent\(visitor\.userId\)\}`\}/);
  const linkEnd = SCREEN_SOURCE.indexOf('</Link>');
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
  // الزيارة المتكررة تحدّث last_visited_at وحده: لا زيادة visit_count ولا تغيير created_at.
  assert.match(MIGRATION_SOURCE, /on conflict \(profile_owner_id, visitor_id\) do update\s+set last_visited_at = now\(\)/);
  assert.equal(/visit_count = public\.profile_visits\.visit_count \+ 1/.test(MIGRATION_SOURCE), false, 'لا زيادة لعداد الزيارات عند التكرار');
  assert.equal(/created_at\s*=/.test(MIGRATION_SOURCE.slice(MIGRATION_SOURCE.indexOf('on conflict (profile_owner_id, visitor_id) do update'))), false, 'created_at لا يتغير عند العودة');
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

test('سياسة الاحتفاظ: تظهر زيارة آخر 7 أيام فقط، وتعود الزيارة الجديدة إلى الأعلى', () => {
  // ترحيل مستقل قابل لإعادة التطبيق بنفس التوقيع ونوع الإرجاع وصلاحيات EXECUTE.
  assert.match(RETENTION_MIGRATION_SOURCE, /begin;/);
  assert.match(RETENTION_MIGRATION_SOURCE, /commit;/);
  assert.match(RETENTION_MIGRATION_SOURCE, /create or replace function public\.aani_profile_visitors\(\s*p_limit integer,\s*p_offset integer\s*\)/);
  assert.match(RETENTION_MIGRATION_SOURCE, /returns jsonb/);
  assert.match(RETENTION_MIGRATION_SOURCE, /revoke all on function public\.aani_profile_visitors\(integer, integer\) from public, anon/);
  assert.match(RETENTION_MIGRATION_SOURCE, /grant execute on function public\.aani_profile_visitors\(integer, integer\) to authenticated/);
  // حد السبعة أيام محسوب من now() لا من تاريخ ثابت.
  assert.match(RETENTION_MIGRATION_SOURCE, /v\.last_visited_at >= now\(\) - interval '7 days'/);
  // القراءة لصاحب الجلسة وحده، بلا زيارة ذاتية، وبفحص الحظر والرؤية.
  assert.match(RETENTION_MIGRATION_SOURCE, /v\.profile_owner_id = v_uid/);
  assert.match(RETENTION_MIGRATION_SOURCE, /v\.visitor_id <> v_uid/);
  assert.match(RETENTION_MIGRATION_SOURCE, /and not public\.aani_profile_blocked_for_viewer\(v\.visitor_id\)/);
  assert.match(RETENTION_MIGRATION_SOURCE, /and public\.aani_account_profile_visible\(v\.visitor_id\)/);
  assert.match(RETENTION_MIGRATION_SOURCE, /if not public\._aani_profile_visitors_allowed\(\) then/);
  // جميع الزوار المؤهلين في استجابة واحدة بالأحدث أولاً، ومصفوفة فارغة عند غيابهم.
  assert.match(RETENTION_MIGRATION_SOURCE, /order by e\.last_visited_at desc, e\.visitor_id asc/);
  assert.match(RETENTION_MIGRATION_SOURCE, /'\[\]'::jsonb/);
  assert.match(RETENTION_MIGRATION_SOURCE, /'total', v_total/);
  // الزيارة الجديدة تجعل last_visited_at = now() فتعود الزيارة إلى أعلى القائمة بلا صف ثانٍ.
  assert.match(MIGRATION_SOURCE, /set last_visited_at = now\(\)/);
  assert.match(MIGRATION_SOURCE, /primary key \(profile_owner_id, visitor_id\)/);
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
  // لا تُعدّ وصولاً للوحة (لا profile.visitors.read وحدها ولا admin.gifts.grant وحدها)،
  // ومنحها لا يتطلب أن يملكها المفوّض.
  assert.match(
    MIGRATION_SOURCE,
    /where p\.permission not in \(\s*'profile\.visitors\.read',\s*'admin\.gifts\.grant'\s*\)/,
  );
  assert.equal(/where p\.permission <> 'profile\.visitors\.read'/.test(MIGRATION_SOURCE), false, 'الشرط القديم أُزيل');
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
  // استجابة الزوار الوهمية تعيد جميع الصفوف دون تقطيع.
  assert.match(APP_CLIENT_SOURCE, /data: \{ ok: true, total: all\.length, limit: all\.length, offset: 0, rows: all \}/);
  assert.match(APP_CLIENT_SOURCE, /case 'comments': return interactionsFixture\.comments/);
  assert.match(APP_CLIENT_SOURCE, /case 'likes': return interactionsFixture\.likes/);
  assert.match(APP_CLIENT_SOURCE, /case 'follows': return interactionsFixture\.follows/);
  // الاختبار يزرع البياناتين في window قبل تحميل الصفحة، ولا يصطنع نجاحاً.
  assert.match(SPEC_SOURCE, /__aaniInteractionsFixture/);
  assert.match(SPEC_SOURCE, /__aaniProfileVisitorsFixture/);
  assert.match(SPEC_SOURCE, /page\.addInitScript\(/);
  assert.match(SPEC_SOURCE, /Array\.from\(\{ length: 32 \}/);
  assert.match(SPEC_SOURCE, /toHaveCount\(32\)/);
  assert.equal(/profile-visitors-load-more'\)\.click/.test(SPEC_SOURCE), false, 'لا زر تحميل المزيد في المتصفح');
  assert.equal(/test\.skip|test\.fixme|test\.only/.test(SPEC_SOURCE), false);
});

test('الإعجابات: الصورة والاسم والمساحة التعريفية رابط واحد، والمتابعة مستقلة، وبلا تكرار', () => {
  assert.match(LIKES_SOURCE, /<Link[\s\S]*href=\{`\/profile\/\$\{encodeURIComponent\(user\.id\)\}`\}/);
  assert.match(LIKES_SOURCE, /<Avatar profile=\{user\.profile\} \/>/);
  assert.match(LIKES_SOURCE, /user-identity-name-row/);
  assert.match(LIKES_SOURCE, /<FitSingleLineName/);
  assert.match(LIKES_SOURCE, /<VerifiedBadge \/>/);
  assert.match(LIKES_SOURCE, /user-identity-badge/);
  assert.match(LIKES_SOURCE, /new Set\(/);
  assert.match(LIKES_SOURCE, /releaseOverlayBackForNavigation\(\)/);
  const linkEnd = LIKES_SOURCE.indexOf('</Link>');
  const followAt = LIKES_SOURCE.indexOf('<FollowButton');
  assert.ok(linkEnd > 0 && followAt > linkEnd, 'زر المتابعة يجب أن يكون خارج رابط الملف الشخصي');
});
