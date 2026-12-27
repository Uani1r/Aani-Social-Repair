import { expect, test } from '@playwright/test';

import {
  buildShellFixture,
  cardsOf,
  dismissTwoAndScroll,
  expectSuggestionsRestored,
  installSuggestionsShellFixture,
  loadAllSuggestions,
  openNotificationsFromShell,
  openShell,
  openSuggestionProfile,
  openSuggestionsTab,
  seedPreviousRoute,
  suggestionCalls,
  swipeBackFromProfile,
} from './suggestionsShellFixture';

// ============================================================================
// Real Shell integration for restoring the «الاقتراحات» list after visiting a
// profile opened from a suggestion card. The Shell is the real app component
// (top bar bell, overlay-back stack, edge swipe, restore event listener) and
// NotificationsModal is the real component; no Shell logic is re-written here.
// ============================================================================

test('الرجوع من ملف شخصي يعيد قائمة الاقتراحات نفسها بالقائمة والترتيب والتمرير والمسارات', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(`${error.name}: ${error.message}`));
  await installSuggestionsShellFixture(page);
  await openShell(page);
  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);
  await loadAllSuggestions(page);
  expect((await suggestionCalls(page)).map(call => call.offset)).toEqual([0, 20]);
  const { texts, scrollTop } = await dismissTwoAndScroll(page);

  const visitedCard = await openSuggestionProfile(page, 5);
  expect(visitedCard).toContain('حساب مقترح');
  const historyLengthOnProfile = await page.evaluate(() => window.history.length);

  // زر رجوع المتصفح/الهاتف: القائمة نفسها تعود وليست الرئيسية وحدها.
  await page.goBack();
  await expectSuggestionsRestored(page, texts, scrollTop);
  expect((await suggestionCalls(page)).map(call => call.offset)).toEqual([0, 20]);
  expect(await page.evaluate(() => window.history.length)).toBe(historyLengthOnProfile);
  await expect(page.getByTestId('profile-route')).toHaveCount(0);

  // زيارة ثانية (تكرار): السحب من الحافة اليمنى يعيد السياق نفسه مرة أخرى.
  await openSuggestionProfile(page, 9);
  await swipeBackFromProfile(page);
  await expectSuggestionsRestored(page, texts, scrollTop);
  expect((await suggestionCalls(page)).map(call => call.offset)).toEqual([0, 20]);
  await expect(page.getByTestId('feed-route')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('فتح حساب من تبويب الإشعارات الآخر لا يتغير: الرجوع لا يفتح الاقتراحات', async ({ page }) => {
  await installSuggestionsShellFixture(page, buildShellFixture());
  await openShell(page);
  await openNotificationsFromShell(page);
  const notification = cardsOf(page).first();
  await expect(notification).toBeVisible();
  await expect(notification).toContainText('متابع تجريبي');

  await notification.locator('button').first().click();
  await expect(page.getByTestId('profile-route')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.goBack();
  await expect(page.getByTestId('feed-route')).toBeVisible();
  await page.waitForTimeout(350);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('profile-route')).toHaveCount(0);
});

test('إغلاق X بعد الاستعادة يغلق فقط ولا يرجع لصفحة سابقة ولا يعيد فتح النافذة', async ({ page }) => {
  await installSuggestionsShellFixture(page);
  await openShell(page);
  await seedPreviousRoute(page, '/feed', '/before');
  await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/before');

  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);
  await loadAllSuggestions(page);
  const { texts, scrollTop } = await dismissTwoAndScroll(page);
  await openSuggestionProfile(page, 2);

  await page.goBack();
  await expectSuggestionsRestored(page, texts, scrollTop);
  await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/before');

  const beforeClose = await page.evaluate(() => {
    const holder = window as unknown as { __aaniPopstateCount?: number };
    holder.__aaniPopstateCount = 0;
    window.addEventListener('popstate', () => {
      holder.__aaniPopstateCount = (holder.__aaniPopstateCount ?? 0) + 1;
    });
    return {
      path: window.location.pathname,
      state: JSON.stringify(window.history.state ?? null),
      length: window.history.length,
    };
  });

  await page.getByRole('button', { name: 'إغلاق الإشعارات' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForTimeout(350);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('feed-route')).toBeVisible();
  const afterClose = await page.evaluate(() => {
    const holder = window as unknown as { __aaniPopstateCount?: number };
    return {
      popstate: holder.__aaniPopstateCount ?? 0,
      path: window.location.pathname,
      state: JSON.stringify(window.history.state ?? null),
      length: window.history.length,
    };
  });
  expect(afterClose).toEqual({ ...beforeClose, popstate: 0 });
});

test('الفتح اليدوي: الرجوع الطبيعي وزر X يغلقان النافذة ويبقيان على المسار', async ({ page }) => {
  await installSuggestionsShellFixture(page);
  await openShell(page);
  await seedPreviousRoute(page, '/feed', '/before');
  await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/before');

  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/before');
  await expect(page.getByTestId('profile-route')).toHaveCount(0);

  await openNotificationsFromShell(page);
  await page.getByRole('button', { name: 'إغلاق الإشعارات' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForTimeout(350);
  await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/before');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // القائمة نفسها في الفتح اليدوي تُغلق بزر X دون استعادة أو فتح جديد.
  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);
  await openSuggestionProfile(page, 0);
  await swipeBackFromProfile(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'الاقتراحات' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'إغلاق الإشعارات' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForTimeout(350);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
