import { expect, test, type Page } from '@playwright/test';

import {
  buildNotificationsShellFixture,
  expectNoNotificationsDialog,
  expectSuggestionsRestored,
  goBackAndExpectNotificationsRestored,
  installNotificationsShellFixture,
  listOf,
  loadAllSuggestions,
  loadMoreNotifications,
  notificationCards,
  notificationPages,
  notificationsSnapshot,
  openNotificationActorProfile,
  openNotificationCard,
  openNotifications,
  openSuggestionProfileForRestore,
  openSuggestionsTab,
  scrollNotificationsTo,
  selectNotificationsTab,
  settleNotificationsList,
  suggestionCalls,
} from './notificationsShellFixture';

// ============================================================================
// Real Shell + real NotificationsModal integration: opening an internal
// destination from a notification (profile, post, comment, reels, story,
// conversation...) and pressing back must return to the notifications screen
// itself — same tab, same list and order, same scroll position, same loaded
// pages — instead of falling back to the home page.
// The Shell, the overlay-back stack and NotificationsModal are the real app
// components; the notification rows come from the in-memory App runtime client
// (no Supabase, no network).
// ============================================================================

const ALL_TAB = 'الكل';
const LIKES_TAB = 'الإعجابات';
const COMMENTS_TAB = 'التعليقات';
const FOLLOWS_TAB = 'المتابعات';

function trackPageErrors(page: Page): string[] {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(`${error.name}: ${error.message}`));
  return pageErrors;
}

async function currentRoute(page: Page): Promise<string> {
  return page.evaluate(() => `${window.location.pathname}${window.location.search}`);
}

// 1. الكل ثم ملف شخصي ثم رجوع
test('الكل ثم ملف شخصي ثم رجوع: القسم والقائمة والتمرير تعود كما هي', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, ALL_TAB);
  await scrollNotificationsTo(page, 240);
  const snapshot = await notificationsSnapshot(page, ALL_TAB);
  expect(snapshot.texts.length).toBe(20);
  expect(snapshot.pages).toEqual([{ from: 0, to: 19 }]);

  await openNotificationActorProfile(page, 4);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');

  await goBackAndExpectNotificationsRestored(page, snapshot);
  await expect(page.getByTestId('feed-route')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

// 2. الإعجابات ثم ملف شخصي ثم رجوع
test('الإعجابات ثم ملف شخصي ثم رجوع: يبقى قسم الإعجابات ببطاقاته وتمريره', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, LIKES_TAB);
  // القسم أقصر من الشاشة فيحمّل مراقب «المزيد» الصفحة الثانية تلقائياً.
  await settleNotificationsList(page);
  await scrollNotificationsTo(page, 90);
  const snapshot = await notificationsSnapshot(page, LIKES_TAB);
  expect(snapshot.texts.length).toBeGreaterThan(0);

  // بطاقة ظاهرة كاملة في موضع التمرير المحفوظ حتى لا يغيّر النقرُ التمريرَ.
  await openNotificationActorProfile(page, 4);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');

  await goBackAndExpectNotificationsRestored(page, snapshot);
  await expect(page.getByRole('tab', { name: ALL_TAB })).toHaveAttribute('aria-selected', 'false');
  expect(pageErrors).toEqual([]);
});

// 3. التعليقات ثم ملف شخصي ثم رجوع
test('التعليقات ثم ملف شخصي ثم رجوع: يبقى قسم التعليقات ببطاقاته وتمريره', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, COMMENTS_TAB);
  await settleNotificationsList(page);
  await scrollNotificationsTo(page, 90);
  const snapshot = await notificationsSnapshot(page, COMMENTS_TAB);
  expect(snapshot.texts.length).toBeGreaterThan(0);

  await openNotificationActorProfile(page, 2);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');

  await goBackAndExpectNotificationsRestored(page, snapshot);
  expect(pageErrors).toEqual([]);
});

// 4. المتابعات ثم ملف شخصي (صورة البطاقة) ثم رجوع
test('المتابعات ثم ملف شخصي من صورة البطاقة ثم رجوع', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, FOLLOWS_TAB);
  await settleNotificationsList(page);
  const snapshot = await notificationsSnapshot(page, FOLLOWS_TAB);
  expect(snapshot.texts.length).toBeGreaterThan(0);

  await openNotificationActorProfile(page, 0);
  await expect.poll(() => currentRoute(page)).toBe('/profile/c0000000-0000-4000-8000-000000000013');

  await goBackAndExpectNotificationsRestored(page, snapshot);
  expect(pageErrors).toEqual([]);
});

// 5. الكل ثم منشور ثم رجوع
test('الكل ثم منشور ثم رجوع: لا هبوط إلى الرئيسية', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, ALL_TAB);
  await scrollNotificationsTo(page, 180);
  const snapshot = await notificationsSnapshot(page, ALL_TAB);

  // البطاقة الرابعة إعجاب بمنشور عادي: تفتح صفحة المنشور.
  await openNotificationCard(page, 3);
  await expect.poll(() => currentRoute(page)).toBe('/post/post-b');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await goBackAndExpectNotificationsRestored(page, snapshot);
  await expect.poll(() => currentRoute(page)).toBe('/feed');
  expect(pageErrors).toEqual([]);
});

// 6. الإعجابات ثم تعليق ثم رجوع
test('الإعجابات ثم تعليق ثم رجوع: يعود إلى قسم الإعجابات لا إلى الرئيسية', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, LIKES_TAB);
  await settleNotificationsList(page);
  const snapshot = await notificationsSnapshot(page, LIKES_TAB);

  // أول بطاقة في قسم الإعجابات إعجاب بتعليق: تفتح وجهة التعليق.
  await openNotificationCard(page, 0);
  await expect.poll(() => currentRoute(page)).toBe('/post/post-a?commentId=cmt-a');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await goBackAndExpectNotificationsRestored(page, snapshot);
  expect(pageErrors).toEqual([]);
});

// 7. المتابعات ثم ملف شخصي (نص البطاقة) ثم رجوع
test('المتابعات ثم ملف شخصي من نص البطاقة ثم رجوع', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, FOLLOWS_TAB);
  await settleNotificationsList(page);
  await scrollNotificationsTo(page, 60);
  const snapshot = await notificationsSnapshot(page, FOLLOWS_TAB);

  await openNotificationCard(page, 1);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await goBackAndExpectNotificationsRestored(page, snapshot);
  expect(pageErrors).toEqual([]);
});

// 8. الاحتفاظ بموضع التمرير بدقة
test('موضع التمرير يُستعاد بدقة ولا تقاوم الاستعادةُ تمريرَ المستخدم بعدها', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, ALL_TAB);
  const targetScroll = await scrollNotificationsTo(page, 520);
  expect(targetScroll).toBe(520);
  const snapshot = await notificationsSnapshot(page, ALL_TAB);
  expect(snapshot.scrollTop).toBe(520);

  // بطاقة ظاهرة كاملة في موضع التمرير المحفوظ (لا يحتاج النقر إلى تمرير القائمة).
  await openNotificationActorProfile(page, 8);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');
  await page.goBack();

  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
  await expect.poll(async () => {
    const current = await listOf(page).evaluate(element => element.scrollTop);
    return Math.abs(current - 520);
  }).toBeLessThanOrEqual(1);
  await expect(notificationCards(page)).toHaveCount(snapshot.texts.length);

  // بعد اكتمال الاستعادة: تفاعل المستخدم مع القائمة يبقى كما هو.
  await listOf(page).dispatchEvent('pointerdown');
  await listOf(page).evaluate(element => {
    element.scrollTop = 110;
  });
  await expect.poll(() => listOf(page).evaluate(element => element.scrollTop)).toBe(110);
  await page.waitForTimeout(150);
  expect(await listOf(page).evaluate(element => element.scrollTop)).toBe(110);
  expect(pageErrors).toEqual([]);
});

// 9. الاحتفاظ بالقائمة وترتيبها
test('القائمة نفسها بترتيبها تعود بعد الرجوع', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, ALL_TAB);
  const before = await notificationsSnapshot(page, ALL_TAB);
  expect(before.texts.length).toBe(20);

  await openNotificationActorProfile(page, 0);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');
  await page.goBack();

  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
  const after = await notificationsSnapshot(page, ALL_TAB);
  expect(after.texts).toEqual(before.texts);
  expect(after.texts[0]).not.toEqual(after.texts[1]);
  // الترتيب الزمني محفوظ: الأحدث أولاً كما وصل من الصفحة الأولى.
  expect(await notificationCards(page).count()).toBe(before.texts.length);
  expect(pageErrors).toEqual([]);
});

// 10. عدم إعادة تحميل الصفحة الأولى
test('الرجوع لا يعيد تحميل الصفحة الأولى ولا يطلب أي صفحة جديدة', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, ALL_TAB);
  expect(await notificationPages(page)).toEqual([{ from: 0, to: 19 }]);
  const snapshot = await notificationsSnapshot(page, ALL_TAB);

  await openNotificationActorProfile(page, 6);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');
  await goBackAndExpectNotificationsRestored(page, snapshot);
  expect(await notificationPages(page)).toEqual([{ from: 0, to: 19 }]);
  expect(pageErrors).toEqual([]);
});

// 11. استمرار تحميل المزيد من المكان الصحيح
test('تحميل المزيد يستمر بعد الاستعادة من الصفحة الثانية', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, ALL_TAB);
  const snapshot = await notificationsSnapshot(page, ALL_TAB);
  expect(snapshot.texts.length).toBe(20);

  await openNotificationActorProfile(page, 0);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');
  await goBackAndExpectNotificationsRestored(page, snapshot);
  expect(await notificationPages(page)).toEqual([{ from: 0, to: 19 }]);

  await loadMoreNotifications(page, 26);
  expect(await notificationPages(page)).toEqual([{ from: 0, to: 19 }, { from: 20, to: 39 }]);
  expect((await notificationCards(page).allInnerTexts()).slice(0, 20)).toEqual(snapshot.texts);
  expect(pageErrors).toEqual([]);
});

// 12. عدم استعادة الإشعارات عند الانتقال الجديد إلى الرئيسية
test('الانتقال الجديد إلى الرئيسية لا يستعيد الإشعارات (ولا في رجوع لاحق)', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, ALL_TAB);
  await scrollNotificationsTo(page, 200);
  await notificationsSnapshot(page, ALL_TAB);

  await openNotificationActorProfile(page, 2);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');

  // انتقال جديد (لا رجوع) إلى الرئيسية من الشريط السفلي.
  await page.locator('nav.mobile-nav a', { hasText: 'الرئيسية' }).click();
  await expect.poll(() => currentRoute(page)).toBe('/feed');
  await expectNoNotificationsDialog(page);

  // رجوع بعد ذلك إلى الملف الشخصي: لا استعادة خاطئة للإشعارات.
  await page.goBack();
  await expect(page.getByTestId('profile-route')).toBeVisible();
  await page.waitForTimeout(250);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

// 13. بدء جلسة جديدة عند الفتح اليدوي
test('الفتح اليدوي بعد الاستعادة يبدأ جلسة جديدة بلا استخدام الجلسة المحفوظة', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, ALL_TAB);
  await loadMoreNotifications(page, 26);
  const snapshot = await notificationsSnapshot(page, ALL_TAB);

  // آخر بطاقة ظاهرة في أسفل القائمة (بلا تمرير تلقائي من النقر).
  await openNotificationActorProfile(page, 25);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');
  await goBackAndExpectNotificationsRestored(page, snapshot);
  await expect(notificationCards(page)).toHaveCount(26);

  // إغلاق ثم فتح يدوي: جلب جديد للصفحة الأولى فقط.
  await page.getByRole('button', { name: 'إغلاق الإشعارات' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForTimeout(150);
  const pagesBeforeManualOpen = await notificationPages(page);

  await page.getByRole('button', { name: 'الإشعارات' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect.poll(async () => notificationCards(page).count()).toBe(20);
  expect(await notificationPages(page)).toEqual([
    ...pagesBeforeManualOpen,
    { from: 0, to: 19 },
  ]);
  expect(await listOf(page).evaluate(element => element.scrollTop)).toBe(0);
  expect(pageErrors).toEqual([]);
});

// 14. استمرار عمل استعادة الاقتراحات
test('استعادة الاقتراحات لم تتأثر: الرجوع من بطاقة اقتراح يعيد قسم الاقتراحات نفسه', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await openSuggestionsTab(page);
  await loadAllSuggestions(page);
  expect((await suggestionCalls(page)).map(call => call.offset)).toEqual([0, 20]);
  await listOf(page).evaluate(element => {
    element.scrollTop = 520;
  });
  await expect.poll(() => listOf(page).evaluate(element => element.scrollTop)).toBe(520);
  const suggestionTexts = await page.locator('.aani-notifications-list > article').allInnerTexts();

  const visitedCard = await openSuggestionProfileForRestore(page, 5);
  expect(visitedCard).toContain('حساب مقترح');
  await page.goBack();
  await expectSuggestionsRestored(page, suggestionTexts, 520);
  expect((await suggestionCalls(page)).map(call => call.offset)).toEqual([0, 20]);
  const historyLengthAfterBack = await page.evaluate(() => window.history.length);

  // إغلاق ثم فتح الإشعارات يدوياً على قسم الاقتراحات: جلب جديد للصفحة الأولى.
  await page.getByRole('button', { name: 'إغلاق الإشعارات' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'الإشعارات' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await openSuggestionsTab(page);
  await expect.poll(async () => (await suggestionCalls(page)).length).toBe(3);
  expect((await suggestionCalls(page)).at(-1)?.offset).toBe(0);
  expect(await page.evaluate(() => window.history.length)).toBeGreaterThanOrEqual(historyLengthAfterBack);
  expect(pageErrors).toEqual([]);
});

// صفوف اختبار fixture نفسها: 26 إشعاراً في المجموع (20 + 6).
test('fixture الإشعارات يحمل 26 صفاً موزعة على الأقسام', () => {
  const fixture = buildNotificationsShellFixture();
  expect(fixture.notifications).toHaveLength(26);
  const types = new Set(fixture.notifications.map(row => row.type));
  expect(types.has('like')).toBe(true);
  expect(types.has('comment')).toBe(true);
  expect(types.has('follow')).toBe(true);
});

// ---------------------------------------------------------------------------
// الوجهات الأربع الإضافية: الريلز، القصة، المحادثة، المكالمة.
// تستخدم fixture موسّعاً (30 صفاً) فيه بطاقات الوجهات الأربع أولاً (0..3)،
// ويفعّل الهارنس إظهار إشعاري المحادثة والمكالمة القديمين للاختبار وحده.
// ---------------------------------------------------------------------------

// 16. الريلز: فتح بطاقة الريلز (تبويب الإعجابات) ثم الرجوع.
test('الريلز: الرجوع من مشغّل الريلز يعيد قسم الإعجابات والقائمة والتمرير', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page, { destinations: true });
  await openNotifications(page);
  await selectNotificationsTab(page, LIKES_TAB);
  await settleNotificationsList(page);
  await scrollNotificationsTo(page, 90);
  const snapshot = await notificationsSnapshot(page, LIKES_TAB);
  expect(snapshot.texts.length).toBeGreaterThan(0);

  // البطاقة الأولى في تبويب الإعجابات هي إعجاب منشور ريلز.
  await openNotificationCard(page, 0);
  await expect.poll(() => currentRoute(page)).toBe('/reels?openReel=post-reel-1');
  await expect(page.getByTestId('reels-route')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await goBackAndExpectNotificationsRestored(page, snapshot);
  await expect(page.getByTestId('reels-route')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

// 17. القصة: فتح بطاقة إشعار القصة (تبويب الإعجابات) ثم الرجوع.
test('القصة: الرجوع من القصة يعيد قسم الإعجابات والقائمة والتمرير', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page, { destinations: true });
  await openNotifications(page);
  await selectNotificationsTab(page, LIKES_TAB);
  await settleNotificationsList(page);
  await scrollNotificationsTo(page, 90);
  const snapshot = await notificationsSnapshot(page, LIKES_TAB);
  expect(snapshot.texts.length).toBeGreaterThan(0);

  // البطاقة الثانية في تبويب الإعجابات هي إعجاب قصة.
  await openNotificationCard(page, 1);
  await expect.poll(() => currentRoute(page)).toBe('/feed');
  await expect(page.getByTestId('feed-route')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await goBackAndExpectNotificationsRestored(page, snapshot);
  await expect(page.getByTestId('feed-route')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

// 18. المحادثة: فتح بطاقة إشعار المحادثة (تبويب الكل) ثم الرجوع.
test('المحادثة: الرجوع من المحادثة يعيد قسم الكل والقائمة والترتيب والتمرير', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page, { destinations: true });
  await openNotifications(page);
  await selectNotificationsTab(page, ALL_TAB);
  const targetScroll = await scrollNotificationsTo(page, 300);
  const snapshot = await notificationsSnapshot(page, ALL_TAB);
  expect(snapshot.texts.length).toBeGreaterThan(0);
  expect(snapshot.scrollTop).toBe(targetScroll);

  // البطاقة الثالثة هي إشعار المحادثة القديم (نوع message).
  await openNotificationCard(page, 2);
  await expect.poll(() => currentRoute(page)).toBe('/messages/c0000000-0000-4000-8000-000000000013');
  await expect(page.getByTestId('messages-route')).toBeVisible();
  await expect(page.getByTestId('messages-path')).toContainText('/messages/');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await goBackAndExpectNotificationsRestored(page, snapshot);
  await expect(page.getByTestId('messages-route')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

// 19. المكالمة: فتح بطاقة إشعار المكالمة (تبويب الكل) ثم الرجوع.
test('المكالمة: الرجوع من وجهة المكالمة يعيد قسم الكل والقائمة والترتيب والتمرير', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page, { destinations: true });
  await openNotifications(page);
  await selectNotificationsTab(page, ALL_TAB);
  const targetScroll = await scrollNotificationsTo(page, 300);
  const snapshot = await notificationsSnapshot(page, ALL_TAB);
  expect(snapshot.texts.length).toBeGreaterThan(0);
  expect(snapshot.scrollTop).toBe(targetScroll);

  // البطاقة الرابعة هي إشعار المكالمة القديم (نوع call).
  await openNotificationCard(page, 3);
  await expect.poll(() => currentRoute(page)).toBe('/messages/c0000000-0000-4000-8000-000000000014');
  await expect(page.getByTestId('messages-route')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await goBackAndExpectNotificationsRestored(page, snapshot);
  await expect(page.getByTestId('messages-route')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

// 20. ربط نية الاستعادة بمعرّف المستخدم: حدث بحساب آخر لا يفتح الإشعارات.
test('نية استعادة بحساب آخر لا تفتح الإشعارات، والرجوع الحقيقي يفتحها على جلستها', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, ALL_TAB);
  await scrollNotificationsTo(page, 240);
  const snapshot = await notificationsSnapshot(page, ALL_TAB);

  await openNotificationActorProfile(page, 4);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // حدث استعادة منسوب إلى حساب آخر: يجب أن يتجاهله Shell.
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('aani:restore-overlay', {
      detail: { type: 'notifications', userId: 'a0000000-0000-4000-8000-000000000099' },
    }));
  });
  await page.waitForTimeout(250);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('profile-route')).toBeVisible();

  // الرجوع الحقيقي يحمل معرّف الحساب الصحيح في حالة المدخل فيستعيد الجلسة.
  await goBackAndExpectNotificationsRestored(page, snapshot);
  expect(pageErrors).toEqual([]);
});

// 21. الجلسة الأحدث تفوز: التنقل الثاني بعد الاستعادة يحفظ قسمه وتمريره الجديدين.
test('بعد الاستعادة، تنقّل جديد يحفظ الجلسة الأحدث ولا تعود جلسة قديمة', async ({ page }) => {
  const pageErrors = trackPageErrors(page);
  await installNotificationsShellFixture(page);
  await openNotifications(page);
  await selectNotificationsTab(page, ALL_TAB);
  await scrollNotificationsTo(page, 240);
  const first = await notificationsSnapshot(page, ALL_TAB);

  await openNotificationActorProfile(page, 4);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');
  await goBackAndExpectNotificationsRestored(page, first);

  // جلسة ثانية مختلفة القسم والتمرير.
  await selectNotificationsTab(page, FOLLOWS_TAB);
  await settleNotificationsList(page);
  const second = await notificationsSnapshot(page, FOLLOWS_TAB);
  expect(second.tab).toBe(FOLLOWS_TAB);

  await openNotificationActorProfile(page, 0);
  await expect.poll(() => currentRoute(page)).toContain('/profile/c0000000-');
  await goBackAndExpectNotificationsRestored(page, second);
  await expect(page.getByRole('tab', { name: ALL_TAB })).toHaveAttribute('aria-selected', 'false');
  expect(pageErrors).toEqual([]);
});
