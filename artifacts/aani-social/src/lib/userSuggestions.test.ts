/**
 * اختبارات مركزة لتبويب «الاقتراحات» في شاشة الإشعارات.
 *
 * ما يُثبت فعلياً هنا:
 *   - عقود المصادر: التبويب الخامس، شريط التمرير الأفقي، الحالات المستقلة،
 *     التحميل عند اختيار التبويب وحده، بطاقة الاقتراح، وعدم لمس الإشعارات.
 *   - عقود الترحيل: دالة RPC واحدة بهوية auth.uid()، استبعادات الحظر
 *     والتعطيل والمتابعة والطلب المعلق، الدمج 2:1، والترتيب الثابت.
 *   - دوال العميل النقية: البذرة، الدمج بلا تكرار، التخطي، وحالة المتابعة.
 *
 * لا يُشغَّل هنا SQL على قاعدة (لا وصول لبيئة اختبار من هذه البيئة).
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { reportFollowSuccess } from './followSuccess.ts';
import { isSuggestionsRequestCurrent } from './userSuggestionsCore.ts';
import {
  createSuggestionSeed,
  filterDismissedSuggestions,
  isSuggestionResolved,
  mergeSuggestionPages,
  suggestionReasonLabel,
  type UserSuggestion,
} from './userSuggestionsCore.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

const MODAL = read('../components/NotificationsModal.tsx');
const CARD = read('../components/UserSuggestionCard.tsx');
const CLIENT = read('./userSuggestions.ts');
const MIGRATION = read('../../supabase/migrations/20280116000000_aani_user_suggestions.sql');

const suggestion = (id: string): UserSuggestion => ({
  id,
  username: `user_${id}`,
  full_name: `مستخدم ${id}`,
  display_name: '',
  avatar_url: null,
  is_verified: false,
  is_private: false,
  follows_me: false,
  mutual_count: 0,
  reason: 'discovery',
  reason_name: null,
});

test('التبويب الخامس «الاقتراحات» يأتي بعد المتابعات، والشريط قابل للتمرير الأفقي', () => {
  assert.match(MODAL, /type NotificationFilter = 'all' \| 'likes' \| 'comments' \| 'follows' \| 'suggestions' \| 'none';/);
  const follows = MODAL.indexOf("{ id: 'follows', labelKey: 'notifications.tabs.follows' }");
  const suggestions = MODAL.indexOf("{ id: 'suggestions', labelKey: 'notifications.tabs.suggestions' }");
  assert.ok(follows > 0, 'تبويب المتابعات موجود');
  assert.ok(suggestions > follows, 'تبويب الاقتراحات بعد المتابعات');
  assert.equal(MODAL.includes("{ id: 'suggestions', labelKey: 'notifications.tabs.suggestions' },"), true);

  const tablist = MODAL.slice(MODAL.indexOf('role="tablist"'), MODAL.indexOf('FILTER_TABS.map'));
  assert.match(tablist, /flex shrink-0 flex-nowrap gap-1/);
  // لا تمرير أفقي: التبويبات الخمسة متساوية العرض.
  assert.equal(tablist.includes('overflow-x-auto'), false);
  assert.equal(tablist.includes('overscroll-x-contain'), false);
  const buttons = MODAL.slice(MODAL.indexOf('FILTER_TABS.map'), MODAL.indexOf('</div>', MODAL.indexOf('FILTER_TABS.map')));
  assert.match(buttons, /flex-1/);
  assert.match(buttons, /basis-0/);
  assert.match(buttons, /min-w-0/);
  assert.equal(buttons.includes('shrink-0'), false);
  assert.match(MODAL, /min-h-9 flex-1 basis-0 min-w-0 whitespace-nowrap rounded-full px-3\.5/);
});

test('حالات الاقتراحات مستقلة عن الإشعارات، وتحميلها عند اختيار التبويب فقط', () => {
  for (const stateName of [
    'suggestions', 'suggestionsLoading', 'suggestionsLoadingMore',
    'suggestionsError', 'suggestionsHasMore', 'dismissedSuggestionIds',
  ]) {
    assert.match(MODAL, new RegExp(`const \\[${stateName}, set`), `الحالة المستقلة ${stateName}`);
  }
  assert.match(MODAL, /const SUGGESTIONS_PAGE_SIZE = 20;/);
  assert.match(MODAL, /suggestionsSeedRef\.current = createSuggestionSeed\(\);/);
  assert.match(MODAL, /if \(!isOpen \|\| activeFilter !== 'suggestions'\) return;/);
  assert.match(MODAL, /suggestionsRequestedRef\.current = true;/, 'لا إعادة تحميل عند العودة للتبويب');
  assert.match(MODAL, /offset,\n\s*seed: suggestionsSeedRef\.current,/, 'البذرة ثابتة لكل صفحات الجلسة');
  assert.match(MODAL, /suggestionsOffsetRef\.current = replace \? rows\.length/, 'ترقيم مستقل عن الإشعارات');
  // خطأ الاقتراحات منفصل عن خطأ الإشعارات.
  assert.equal(/setError\([^)]*suggestionsError/.test(MODAL), false);
  assert.equal(/setSuggestionsError\([^)]*setError/.test(MODAL), false);
  // بيانات الإشعارات لا تُمسّ عند تبديل التبويب: لا setItems داخل مسار الاقتراحات.
  const suggestionsBlock = MODAL.slice(MODAL.indexOf('loadSuggestionsPage = useCallback'), MODAL.indexOf('const visibleItems'));
  assert.equal(suggestionsBlock.includes('setItems'), false, 'لا تغيير لقائمة الإشعارات');
  assert.equal(suggestionsBlock.includes('supabase.channel'), false, 'لا تغيير لمنطق Realtime');
});

test('تبويب الاقتراحات يعرض بطاقاته وحالاته وحدها بلا بطاقات إشعارات', () => {
  assert.match(MODAL, /activeFilter === 'suggestions' \? \(/);
  const branch = MODAL.slice(
    MODAL.indexOf("activeFilter === 'suggestions' ? ("),
    MODAL.indexOf('          ) : (', MODAL.indexOf("activeFilter === 'suggestions' ? (")),
  );
  assert.match(branch, /<ListSkeleton count=\{5\}/, 'هيكل تحميل المطابق للبطاقات');
  assert.match(branch, /t\('notifications\.suggestionsEmpty'\)/, 'حالة الفراغ');
  assert.match(branch, /t\('notifications\.suggestionsLoadError', \{ error: suggestionsError \}\)/, 'حالة الخطأ');
  assert.match(branch, /loadSuggestionsPage\(0, true\)/, 'إعادة المحاولة');
  assert.match(branch, /<UserSuggestionCard/, 'بطاقة الاقتراح');
  assert.match(branch, /suggestionsLoadingMore && <ListSkeleton count=\{2\}/, 'هيكل تحميل المزيد');
  assert.match(branch, /!suggestionsHasMore &&/, 'نهاية القائمة');
  assert.equal(branch.includes('PushNotificationsControl'), false, 'لا عناصر إشعارات في تبويب الاقتراحات');
  assert.equal(branch.includes('visibleItems.map'), false, 'لا بطاقات إشعارات في تبويب الاقتراحات');
  assert.equal(branch.includes('NotificationsSkeleton'), false, 'لا هيكل إشعارات في تبويب الاقتراحات');
  // الإشعارات ومنطقها في الفرع الآخر كما هي.
  const other = MODAL.slice(MODAL.indexOf('          ) : (', MODAL.indexOf("activeFilter === 'suggestions' ? (")));
  assert.match(other, /visibleItems\.map\(renderCard\)/);
  assert.match(other, /ref=\{sentinelRef\}/);
});

test('«تحميل المزيد» في الاقتراحات لا يشغّل تحميل الإشعارات، والعكس صحيح', () => {
  const scrollStart = MODAL.indexOf('onScroll={event =>');
  const onScroll = MODAL.slice(scrollStart, scrollStart + 900);
  assert.match(onScroll, /if \(activeFilter === 'suggestions'\) \{/);
  assert.match(onScroll, /loadSuggestionsPage\(suggestionsOffsetRef\.current, false\)/);
  assert.match(onScroll, /loadMoreRef\.current\?\.\(\)/);
  // مراقب الإشعارات لا يعمل داخل تبويب الاقتراحات.
  assert.match(MODAL, /if \(!isOpen \|\| activeFilter === 'suggestions' \|\| !hasMore \|\| loading \|\| loadingMore \|\| error\) return undefined;/);
});

test('بطاقة الاقتراح: صورة موقّعة، اسم في سطر واحد، @اسم، سبب، متابعة وتخطٍّ', () => {
  assert.match(CARD, /import \{ forgetMediaFailure, useMediaUrlState \} from '@\/lib\/mediaAccess';/);
  assert.match(CARD, /import FitSingleLineName from '@\/components\/FitSingleLineName';/);
  assert.match(CARD, /import FollowButton from '@\/components\/FollowButton';/);
  assert.match(CARD, /<img\b/);
  assert.match(CARD, /src=\{resolvedAvatarUrl \?\? undefined\}/);
  assert.match(CARD, /<FitSingleLineName/);
  assert.match(CARD, /@\{username\}/, 'اسم المستخدم مسبوقاً بـ@');
  assert.match(CARD, /suggestionReasonLabel\(user\)/, 'سبب الاقتراح');
  assert.match(CARD, /targetUserId=\{user\.id\}/);
  assert.match(CARD, /currentUserId=\{currentUserId\}/);
  assert.match(CARD, /isPrivate=\{user\.is_private\}/);
  assert.match(CARD, /followsMe=\{user\.follows_me\}/);
  assert.match(CARD, /aria-label="تخطي الاقتراح"/);
  assert.match(CARD, /onDismiss\(user\.id\)/);
  // فتح الملف الشخصي عبر رد المستضيف، والأزرار لا تفتحه.
  // لا role="button" ولا أزرار متداخلة: منطقة الملف زر، والمتابعة/التخطي أخوات.
  const articleTag = CARD.slice(CARD.indexOf('<article'), CARD.indexOf('</article>') + '</article>'.length);
  assert.equal(articleTag.includes('role="button"'), false, 'لا article بدور زر');
  assert.equal(articleTag.includes('tabIndex'), false, 'لا tabIndex يدوي');
  assert.equal(articleTag.includes('onKeyDown'), false, 'لا إدخال مفاتيح يدوي');
  assert.match(CARD, /<article className="[^"]*"\s*>/, 'article حاوية فقط');
  assert.match(CARD, /<button\s*\n\s*type="button"\s*\n\s*onClick=\{\(\) => onOpenProfile\(user\.id\)\}/, 'زر حقيقي لفتح الملف');
  assert.match(CARD, /aria-label=\{name \? `فتح ملف \$\{name\}` : 'فتح ملف المستخدم'\}/);
  assert.match(CARD, /focus-visible:ring-2 focus-visible:ring-\[#e6a17b\]/, 'تركيز مرئي');
  // زر الملف يُغلق قبل أزرار المتابعة والتخطي — لا تداخل.
  const profileBtnEnd = CARD.indexOf('</button>');
  const followStart = CARD.indexOf('<FollowButton');
  const dismissStart = CARD.indexOf('aria-label="تخطي الاقتراح"');
  assert.ok(profileBtnEnd > 0 && followStart > profileBtnEnd, 'المتابعة خارج زر الملف');
  assert.ok(dismissStart > followStart, 'التخطي خارج زر الملف');
  assert.match(MODAL, /onOpenProfile=\{openSuggestionProfile\}/);
  assert.match(MODAL, /setLocation\(`\/profile\/\$\{encodeURIComponent\(userId\)\}`\)/);
});

test('إزالة البطاقة بعد تأكيد النجاح وحده، لا عبر حالة followState المتفائلة', () => {
  // البطاقة لا تراقب followState: الإخفاء من onFollowSuccess فقط.
  assert.equal(CARD.includes('subscribeToFollowState'), false, 'لا اشتراك مستقل في followState');
  assert.equal(CARD.includes('getFollowState'), false, 'لا قراءة لحالة المتابعة');
  assert.equal(CARD.includes('useFollowState'), false, 'لا مراقبة جانبية لحالة المتابعة');
  assert.match(CARD, /onFollowSuccess=\{\(\) => onResolved\(user\.id\)\}/, 'الإزالة عبر callback النجاح');
  assert.match(MODAL, /onResolved=\{dismissSuggestion\}/);
  assert.match(MODAL, /const next = new Set\(previous\);\s*\n\s*next\.add\(userId\);/);
  assert.equal(isSuggestionResolved({ following: true, requestSent: false }), true, 'متابعة مؤكدة');
  assert.equal(isSuggestionResolved({ following: false, requestSent: true }), true, 'طلب متابعة مُرسل');
  assert.equal(isSuggestionResolved({ following: false, requestSent: false }), false, 'لا شيء بعد');
  // isSuggestionResolved ما زالت متاحة للمنطق المشترك خارج البطاقة.
  assert.equal(typeof isSuggestionResolved, 'function');
  // الدمج لا يعيد المرشح نفسه بين الصفحات.
  const merged = mergeSuggestionPages([suggestion('a'), suggestion('b')], [suggestion('b'), suggestion('c')]);
  assert.deepEqual(merged.map(item => item.id), ['a', 'b', 'c']);
  assert.deepEqual(filterDismissedSuggestions(merged, new Set(['b'])).map(item => item.id), ['a', 'c']);
  assert.match(MODAL, /filterDismissedSuggestions\(suggestions, dismissedSuggestionIds\)/);
});

test('callback النجاح لا يُستدعى عند فشل الطلب، ويُستدعى مع 23505', () => {
  let calls = 0;
  const onFollowSuccess = () => { calls += 1; };

  // فشل حقيقي من Supabase: لا بلاغ نجاح.
  assert.equal(reportFollowSuccess({ code: '42501' }, { following: true, requestSent: false }, onFollowSuccess), false);
  assert.equal(reportFollowSuccess({ code: '50000' }, { following: false, requestSent: true }, onFollowSuccess), false);
  assert.equal(calls, 0, 'لا استدعاء عند الفشل');

  // نجاح فعلي، و23505 يعني السجل موجود = نجاح.
  assert.equal(reportFollowSuccess(null, { following: true, requestSent: false }, onFollowSuccess), true);
  assert.equal(calls, 1);
  assert.equal(reportFollowSuccess({ code: '23505' }, { following: false, requestSent: true }, onFollowSuccess), true);
  assert.equal(calls, 2);
});

test('FollowButton ينادي onFollowSuccess بعد الكتابة فقط، ولا يناديه لبقية الأزرار', () => {
  const BUTTON = read('../components/FollowButton.tsx');
  assert.match(BUTTON, /onFollowSuccess\?: \(result: FollowSuccessResult\) => void;/, 'الخاصية الاختيارية');

  const publicInsert = BUTTON.indexOf("await supabase.from('follows').insert({");
  const privateInsert = BUTTON.indexOf("await supabase.from('follow_requests').insert({");
  const publicReport = BUTTON.indexOf("reportFollowSuccess(error, { following: true, requestSent: false }");
  const privateReport = BUTTON.indexOf("reportFollowSuccess(error, { following: false, requestSent: true }");
  assert.ok(publicInsert > 0 && privateInsert > 0, 'الكتابتان موجودتان');
  assert.ok(publicReport > publicInsert, 'بلاغ المتابعة العامة بعد الإدراج');
  assert.ok(privateReport > privateInsert, 'بلاغ طلب الحساب الخاص بعد الإدراج');

  // لا بلاغ في مسار التراجع عن التحديث التفاؤلي ولا عند إلغاء المتابعة/الطلب.
  const catchBlock = BUTTON.slice(BUTTON.indexOf('} catch {'), BUTTON.indexOf('} finally {'));
  assert.equal(catchBlock.includes('onFollowSuccess'), false, 'لا بلاغ عند الفشل');
  const unfollowBlock = BUTTON.slice(BUTTON.indexOf("if (following) {"), BUTTON.indexOf("} else if (requestSent) {"));
  assert.equal(unfollowBlock.includes('onFollowSuccess'), false, 'سلوك إلغاء المتابعة كما هو');
});

test('إكمال طلب اقتراحات قديم بعد جلسة جديدة لا يغيّر بيانات الجلسة الجديدة ولا حالة التحميل', () => {
  // محاكاة لدورة loadSuggestionsPage: جلسة + رقم طلب + علامة تحميل.
  let sessionRef = 0;
  let requestRef = 0;
  let loadingRef = false;
  let loadingUi = false;
  let data: string[] = [];

  const begin = () => {
    const ticket = { session: sessionRef, request: ++requestRef };
    const isCurrent = () => isSuggestionsRequestCurrent(ticket, {
      session: sessionRef,
      request: requestRef,
    });
    loadingRef = true;
    loadingUi = true;
    return {
      complete(rows: string[]) {
        if (!isCurrent()) return;
        data = rows;
      },
      fail() {
        if (!isCurrent()) return;
        data = ['error'];
      },
      finallySide() {
        if (!isCurrent()) return;
        loadingRef = false;
        loadingUi = false;
      },
    };
  };

  // جلسة 1: طلب بطيء لم يكتمل بعد.
  const stale = begin();

  // فُتحت الشاشة من جديد: جلسة جديدة تُسقط حق الطلب القديم.
  sessionRef += 1;
  requestRef += 1;
  loadingRef = false;
  loadingUi = false;
  data = [];

  const fresh = begin();
  fresh.complete(['new-1']);

  // الطلب القديم يصل متأخراً بنتيجة جلسة قديمة.
  stale.complete(['old-1', 'old-2']);
  stale.fail();
  stale.finallySide();

  assert.deepEqual(data, ['new-1'], 'بيانات الجلسة الجديدة كما هي');
  assert.equal(loadingRef, true, 'علامة تحميل الطلب الجديد لم تُحرّر');
  assert.equal(loadingUi, true, 'حالة التحميل في الواجهة كما هي');

  // الطلب الجديد وحده يحرّر الحالة عند اكتماله.
  fresh.finallySide();
  assert.equal(loadingRef, false);
  assert.equal(loadingUi, false);
  assert.deepEqual(data, ['new-1']);
});

test('loadSuggestionsPage يستخدم معرف طلب ويحرس الحالة وفي finally', () => {
  const start = MODAL.indexOf('const loadSuggestionsPage');
  const body = MODAL.slice(start, MODAL.indexOf('}, []);', start));
  assert.match(body, /session: suggestionsSessionRef\.current,\s*\n\s*request: \+\+suggestionsRequestRef\.current,/, 'رقم طلب لكل جلب');
  assert.match(body, /const isCurrent = \(\) => isSuggestionsRequestCurrent\(ticket, \{/);
  const guardCount = body.match(/if \(!isCurrent\(\)\) return;/g)?.length ?? 0;
  assert.ok(guardCount >= 2, 'حرس قبل تعديل البيانات وقبل الخطأ');
  assert.equal(body.includes('session !== suggestionsSessionRef.current'), false, 'لا فحص جلسة وحده');
  const finallyBlock = body.slice(body.indexOf('} finally {'));
  assert.match(finallyBlock, /if \(isCurrent\(\)\) \{\s*\n\s*suggestionsLoadingRef\.current = false;/, 'finally محروس');
  // جلسة جديدة تُسقط حق الطلب القديم فوراً.
  const resetBlock = MODAL.slice(MODAL.indexOf('suggestionsSessionRef.current += 1;'), MODAL.indexOf('suggestionsSeedRef.current = createSuggestionSeed();'));
  assert.match(resetBlock, /suggestionsRequestRef\.current \+= 1;/);
});

test('البذرة جديدة لكل جلسة وتُثبَّت داخل الجلسة، وسبب الاقتراح نص واضح', () => {
  const first = createSuggestionSeed(1_700_000_000_000);
  const second = createSuggestionSeed(1_700_000_000_001);
  assert.notEqual(first, second);
  assert.match(first, /^[a-z0-9]+-[a-z0-9]+$/);
  assert.equal(suggestionReasonLabel({ reason: 'mutual', reason_name: null }), 'لديكم أصدقاء مشتركون');
  assert.equal(suggestionReasonLabel({ reason: 'follower_connection', reason_name: null }), 'يتابعه شخص من دائرتك');
  assert.equal(suggestionReasonLabel({ reason: 'discovery', reason_name: null }), 'حساب مقترح لك');
  assert.equal(suggestionReasonLabel({ reason: 'discovery', reason_name: 'نص القاعدة' }), 'نص القاعدة');
});

test('العميل يستدعي RPC واحدة ويرفع الخطأ بدل قائمة فارغة', () => {
  assert.match(CLIENT, /supabase\.rpc\(USER_SUGGESTIONS_RPC, \{/);
  assert.match(CLIENT, /p_limit: limit/);
  assert.match(CLIENT, /p_offset: offset/);
  assert.match(CLIENT, /p_seed: seed/);
  assert.match(CLIENT, /if \(error\) throw new Error\(error\.message \|\| 'تعذر تحميل الاقتراحات\.'\);/);
  assert.equal(/\.from\('profiles'\)/.test(CLIENT), false, 'لا استعلام جداول من المتصفح');
});

test('الترحيل: دالة واحدة بهوية auth.uid() وبلا هوية من الوسائط', () => {
  const signature = MIGRATION.slice(0, MIGRATION.indexOf('language plpgsql'));
  for (const column of [
    'id uuid', 'username text', 'full_name text', 'display_name text', 'avatar_url text',
    'is_private boolean', 'follows_me boolean', 'mutual_count integer',
    'reason text', 'reason_name text',
  ]) {
    assert.ok(signature.includes(column), `العمود ${column}`);
  }
  assert.match(MIGRATION, /public\.aani_get_user_suggestions\(\s*p_limit integer default 20,\s*p_offset integer default 0,\s*p_seed text default ''\s*\)/);
  assert.match(MIGRATION, /v_user_id uuid := auth\.uid\(\);/);
  assert.match(MIGRATION, /raise exception 'Authentication is required' using errcode = '42501';/);
  assert.equal(/p_user_id/.test(MIGRATION), false, 'لا معرّف مستخدم من الوسائط');
});

test('الترحيل يستبعد الحساب الحالي والمعطّل والمتابَع والطلب المعلق والحظر بالاتجاهين', () => {
  assert.match(MIGRATION, /p\.id <> v_user_id/);
  assert.match(MIGRATION, /and p\.is_deactivated = false/);
  assert.match(MIGRATION, /from public\.follows as existing\s*\n\s*where existing\.follower_id = v_user_id\s*\n\s*and existing\.following_id = p\.id/);
  assert.match(MIGRATION, /from public\.follow_requests as pending\s*\n\s*where pending\.requester_id = v_user_id\s*\n\s*and pending\.recipient_id = p\.id/);
  // الحظر: العمودان معاً في الاتجاهين، بلا COALESCE.
  assert.match(MIGRATION, /b\.blocker_id = v_user_id\s*\n\s*and \(\s*\n\s*b\.blocked_id = p\.id\s*\n\s*or b\.blocked_user_id = p\.id/);
  assert.match(MIGRATION, /b\.blocker_id = p\.id\s*\n\s*and \(\s*\n\s*b\.blocked_id = v_user_id\s*\n\s*or b\.blocked_user_id = v_user_id/);
  assert.equal(/coalesce\(b\.blocked/i.test(MIGRATION), false, 'لا COALESCE يُسقط أحد العمودين');
  // لا استبعاد للحساب الخاص لمجرد أنه خاص.
  assert.equal(/and not p\.is_private/.test(MIGRATION), false);
});

test('الترحيل: Social ثم Discovery بدمج 2:1 وترتيب ثابت قبل LIMIT/OFFSET', () => {
  // الروابط: أصدقاء الأصدقاء وصلة المتابعين، وعدّ DISTINCT.
  assert.match(MIGRATION, /friend_of_friend as \(\s*\n\s*select\s*\n\s*graph\.following_id as candidate_id,\s*\n\s*graph\.follower_id as via_id\s*\n\s*from my_following as mine\s*\n\s*join public\.follows as graph\s*\n\s*on graph\.follower_id = mine\.user_id/);
  assert.match(MIGRATION, /follower_connection as \(\s*\n\s*select\s*\n\s*graph\.following_id as candidate_id,\s*\n\s*graph\.follower_id as via_id\s*\n\s*from my_followers as mine/);
  assert.match(MIGRATION, /count\(distinct link\.via_id\)::integer as mutual_count/);
  assert.match(MIGRATION, /from friend_of_friend as link\s*\n\s*union\s*\n\s*select link\.candidate_id, link\.via_id\s*\n\s*from follower_connection as link/, 'اتحاد بلا تكرار للرابط');
  // Social تنازلياً حسب mutual_count، وDiscovery بترتيب مشتق من seed.
  assert.match(MIGRATION, /order by\s*\n\s*counts\.mutual_count desc,\s*\n\s*md5\(v_user_id::text \|\| eligible\.id::text \|\| v_seed\)/);
  assert.match(MIGRATION, /discovery_ranked as \([\s\S]*md5\(v_user_id::text \|\| eligible\.id::text \|\| v_seed\)/);
  // الدمج 2:1: عنصران Social ثم Discovery واحد لكل دورة.
  assert.match(MIGRATION, /\(ranked\.rn - 1\) \/ 2 as bucket,/);
  assert.match(MIGRATION, /0::integer as side,/);
  assert.match(MIGRATION, /\(ranked\.rn - 1\) % 2 as slot/);
  assert.match(MIGRATION, /ranked\.rn - 1 as bucket,\s*\n\s*1::integer as side,/);
  assert.match(MIGRATION, /order by mixed\.bucket, mixed\.side, mixed\.slot, mixed\.id/);
  assert.match(MIGRATION, /row_number\(\) over \(\s*\n\s*order by mixed\.bucket, mixed\.side, mixed\.slot, mixed\.id\s*\n\s*\) as position/);
  assert.match(MIGRATION, /order by ordered\.position\s*\n\s*limit v_limit\s*\n\s*offset v_offset;/);
  // أسباب الاقتراح.
  assert.match(MIGRATION, /when 'mutual' then 'لديكم أصدقاء مشتركون'/);
  assert.match(MIGRATION, /when 'follower_connection' then 'يتابعه شخص من دائرتك'/);
  assert.match(MIGRATION, /else 'حساب مقترح لك'/);
});

test('الترحيل: SECURITY DEFINER مقيد، وسحب EXECUTE من PUBLIC وanon', () => {
  assert.match(MIGRATION, /security definer/);
  assert.match(MIGRATION, /set search_path = ''/);
  assert.match(MIGRATION, /revoke all on function public\.aani_get_user_suggestions\(integer, integer, text\) from public;/);
  assert.match(MIGRATION, /revoke all on function public\.aani_get_user_suggestions\(integer, integer, text\) from anon;/);
  assert.match(MIGRATION, /grant execute on function public\.aani_get_user_suggestions\(integer, integer, text\) to authenticated;/);
  // لا مخرجات لبيانات الحظر أو قوائم المتابعة الخامة.
  const returnsStart = MIGRATION.lastIndexOf('returns table (');
  const returns = MIGRATION.slice(returnsStart, MIGRATION.indexOf('language plpgsql', returnsStart));
  assert.equal(/blocker_id|blocked_id|blocked_user_id|follower_id|following_id|via_id/.test(returns), false, 'مخرجات محددة فقط');
});

test('الترحيل لا يضيف فهارس مكررة ولا يطبَّق تلقائياً', () => {
  assert.equal(/create (unique )?index/i.test(MIGRATION), false, 'لا فهارس جديدة بلا دليل EXPLAIN');
  assert.equal(/explain \(analyze, buffers\)\s*\n\s*select/i.test(MIGRATION), false, 'التحقق اليدوي معلَّق لا منفَّذ');
  // الملف داخل المستودع وحده: لا اتصال قاعدة ولا نشر من التطبيق.
  assert.equal(/insert into|update public\.|delete from/i.test(MIGRATION), false, 'لا كتابة بيانات');
});

test('بطاقة الاقتراح: UUID مع/بلا شرطات يُخفى من الاسم و@username، ومعرّف الحساب موحد', () => {
  assert.match(CARD, /UUID_HEX32_PATTERN = \/\^\[0-9a-f\]\{32\}\$\/i;/);
  assert.match(CARD, /normalizeId = \(value: string\) => value\.trim\(\)\.toLowerCase\(\)\.replace\(\/-\/g, ''\);/);
  assert.match(CARD, /normalizedAccountId = normalizeId\(accountId\);/);
  assert.match(CARD, /nameIsUuidOrAccount/);
  assert.match(CARD, /usernameIsUuidOrAccount/);
  assert.match(CARD, /normalizeId\(computedName\) === normalizedAccountId/);
  assert.match(CARD, /normalizeId\(rawUsername\) === normalizedAccountId/);
  // UUID الحساب دون شرطات (32 hex) يُعتبر UUID.
  assert.match(CARD, /UUID_HEX32_PATTERN\.test\(v\)/);
});

test('بطاقة الاقتراح تعرض شارة التوثيق من is_verified فقط', () => {
  assert.match(CARD, /import VerifiedBadge from '@\/components\/VerifiedBadge';/);
  assert.match(CARD, /user\.is_verified === true \? 'user-identity-name-row-badge-inline'/);
  assert.match(CARD, /keepBadgeInline=\{user\.is_verified === true\}/);
  assert.match(CARD, /user\.is_verified === true \? \(\s*\n\s*<span className="user-identity-badge">/);
  const core = read('./userSuggestionsCore.ts');
  assert.match(core, /is_verified: boolean;/);
  const added = read('../../supabase/migrations/20280201000001_aani_user_suggestions_add_verified.sql');
  assert.match(added, /is_verified boolean/);
  assert.match(added, /coalesce\(p\.is_verified, false\) as is_verified/);
  assert.match(added, /ordered\.is_verified/);
});

test('بطاقة الاقتراح: الصورة تستخدم مسار صور الحسابات المعتمد ويعود البديل عند الفشل', () => {
  // نفس مسار Avatar/ProfilePage: useMediaUrlState + forgetMediaFailure ومحاولة ثانية.
  assert.match(CARD, /const avatarUrl = typeof user\.avatar_url === 'string' \? user\.avatar_url\.trim\(\) : '';/);
  assert.match(CARD, /const \{ url: resolvedAvatarUrl, settled \} = useMediaUrlState\(avatarUrl \|\| null, avatarRetryCount\);/);
  assert.match(CARD, /if \(avatarRetryCount === 0\) \{/);
  assert.match(CARD, /forgetMediaFailure\(avatarUrl\);/);
  assert.match(CARD, /setAvatarRetryCount\(value => value \+ 1\);/);
  assert.match(CARD, /setAvatarFailed\(true\);/);
  assert.match(CARD, /data-aani-media-state="ready"/);
  assert.equal(CARD.includes('<DefaultAvatar'), true, 'البديل الافتراضي الموحد باقٍ');
  // لا يستخدم SignedImage ذات منطق إعادة المحاولة المزدوج ولا <img> لرابط خام
  // قبل التوقيع: src هو resolvedAvatarUrl وحده.
  assert.equal(CARD.includes('SignedImage'), false);
  assert.match(CARD, /src=\{resolvedAvatarUrl \?\? undefined\}/);
});

test('الرجوع من ملف شخصي فُتح من بطاقة اقتراح يستعيد سياق الاقتراحات نفسه', () => {
  const shell = read('../components/shell/Shell.tsx');
  const controls = read('../components/shell/ShellOverlayControls.tsx');
  // السياق يُحفظ في الذاكرة لكل حساب قبل مغادرة الشاشة نحو الملف الشخصي.
  assert.match(MODAL, /const suggestionsSessionByUser = new Map<string, SuggestionsSessionState>\(\);/);
  assert.match(MODAL, /suggestionsSessionByUser\.set\(currentUserId, \{/);
  assert.match(MODAL, /aaniOverlayRestore: \{ type: 'notifications-suggestions', scrollTop \}/);
  assert.match(MODAL, /saveSuggestionsSession\(scrollTop\);\s*\n\s*if \(suggestionsRequestedRef\.current\)/);
  // فتح الملف من بقية التبويبات لا يكتب سياق استعادة.
  const navigate = MODAL.slice(MODAL.indexOf('const navigateToProfile'), MODAL.indexOf('const openSuggestionProfile'));
  assert.equal(navigate.includes('aaniOverlayRestore'), false);
  // الاستعادة: التبويب نفسه، القائمة المحفوظة، بلا جلب صفحة أولى جديدة، والتمرير نفسه.
  assert.match(MODAL, /if \(!restoreSuggestionsSession \|\| restoreSuggestionsRef\.current\) return;/);
  assert.match(MODAL, /setActiveFilter\('suggestions'\);/);
  assert.match(MODAL, /suggestionsRequestedRef\.current = true;\s*\n\s*setSuggestions\(saved\.suggestions\);/);
  assert.match(MODAL, /list\.scrollTop = restoreScrollTarget;/);
  // الفتح اليدوي الجديد (أو إغلاق X) يبدأ جلسة جديدة ولا يستهلك سياقاً قديماً.
  assert.match(MODAL, /if \(restoreSuggestionsSession\) return undefined;/);
  assert.match(MODAL, /suggestionsSessionByUser\.delete\(currentUserId\);/);
  // إعادة الفتح من سياق محفوظ (اقتراحات أو إشعارات) تستبدل مدخل التاريخ بدل دفعه.
  assert.match(MODAL, /replaceHistory: restoreSuggestionsSession === true \|\| restoreNotificationsSession === true,/);
  // احتياط WebView: الرجوع من مسار الملف الشخصي يعيد الفتح حتى لو فُقد
  // aaniOverlayRestore من history.state، دون أن يتغير فتح بقية التبويبات.
  assert.match(MODAL, /let pendingSuggestionRestore = false;/);
  assert.match(MODAL, /if \(stateRestore\) return;/);
  assert.match(MODAL, /if \(window\.location\.pathname\.startsWith\('\/profile'\)\) return;/);
  assert.match(MODAL, /pendingSuggestionRestore = false;/);
  assert.match(MODAL, /navigateToProfile\(userId, true\);/);
  // المسار المتزامن يعكس نتائج forgetMediaFailure فوراً (بلا إعادة طلب الرابط الفاشل).
  const mediaAccess = read('./mediaAccess.ts');
  assert.match(mediaAccess, /if \(state\.key !== key\) \{/);
  assert.match(mediaAccess, /signatureState === 'valid' \|\| signatureState === 'video' \|\| signatureState === 'missing'/);
  // النافذة المستعادة بـreplaceHistory لم تدفع مدخل تاريخ جديداً، فإغلاق X
  // برمجياً لا يستدعي history.back() ولا يستهلك المدخل السابق.
  const overlayBack = read('./overlayBack.ts');
  assert.match(overlayBack, /pushedHistoryEntry: !options\?\.replaceHistory/);
  assert.match(overlayBack, /if \(!entry\.closedByBack && entry\.pushedHistoryEntry\)/);
  // Shell يعيد الفتح من حدث الاستعادة، ويمرّر العلم إلى النافذة.
  assert.match(shell, /if \(detail\?\.type === 'notifications-suggestions'\) \{/);
  assert.match(shell, /setRestoreNotificationsSuggestions\(true\);/);
  assert.match(shell, /restoreNotificationsSuggestions=\{restoreNotificationsSuggestions\}/);
  assert.match(controls, /restoreSuggestionsSession=\{restoreNotificationsSuggestions\}/);
});
