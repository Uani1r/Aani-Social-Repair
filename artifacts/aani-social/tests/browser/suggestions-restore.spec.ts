import { expect, test } from '@playwright/test';

import {
  buildShellFixture,
  cardsOf,
  dismissTwoAndScroll,
  dropOverlayRestoreOnReplaceState,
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

test('فقدان aaniOverlayRestore من history.state: الرجوع يعيد الاقتراحات عبر المسار الاحتياطي', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(`${error.name}: ${error.message}`));
  await installSuggestionsShellFixture(page);
  await dropOverlayRestoreOnReplaceState(page);
  await openShell(page);
  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);
  await loadAllSuggestions(page);
  const { texts, scrollTop } = await dismissTwoAndScroll(page);
  const callsBefore = (await suggestionCalls(page)).map(call => call.offset);

  await openSuggestionProfile(page, 5);
  // The app tried to write aaniOverlayRestore into the history entry, and the
  // simulated WebView/session restore lost it before the back navigation.
  expect(await page.evaluate(() => (
    window as unknown as { __aaniStrippedOverlayRestore?: number }
  ).__aaniStrippedOverlayRestore ?? 0)).toBeGreaterThan(0);

  await page.evaluate(() => {
    const holder = window as unknown as {
      __aaniStateLossBack?: { popstateStates: string[]; restoreEvents: Array<Record<string, unknown>> };
    };
    holder.__aaniStateLossBack = { popstateStates: [], restoreEvents: [] };
    window.addEventListener('popstate', event => {
      holder.__aaniStateLossBack!.popstateStates.push(JSON.stringify(event.state ?? null));
    });
    window.addEventListener('aani:restore-overlay', event => {
      holder.__aaniStateLossBack!.restoreEvents.push(
        ((event as CustomEvent<Record<string, unknown>>).detail ?? {}),
      );
    });
  });

  await page.goBack();
  await expectSuggestionsRestored(page, texts, scrollTop);
  // No new suggestions RPC, same loaded pages, same order/dismissals/scroll.
  expect((await suggestionCalls(page)).map(call => call.offset)).toEqual(callsBefore);
  await expect(page.getByTestId('profile-route')).toHaveCount(0);

  const signals = await page.evaluate(() => {
    const holder = window as unknown as {
      __aaniStateLossBack?: { popstateStates: string[]; restoreEvents: Array<Record<string, unknown>> };
    };
    return holder.__aaniStateLossBack ?? { popstateStates: [], restoreEvents: [] };
  });
  expect(signals.popstateStates.length).toBeGreaterThan(0);
  expect(signals.popstateStates.some(raw => raw.includes('aaniOverlayRestore'))).toBe(false);
  expect(signals.restoreEvents.length).toBeGreaterThan(0);
  expect(signals.restoreEvents[0]).toMatchObject({
    type: 'notifications-suggestions',
    scrollTop,
  });
  expect(pageErrors).toEqual([]);
});

test('الرجوع المتكرر مع فقدان aaniOverlayRestore يستعيد الاقتراحات في كل مرة', async ({ page }) => {
  await installSuggestionsShellFixture(page);
  await dropOverlayRestoreOnReplaceState(page);
  await openShell(page);
  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);
  await loadAllSuggestions(page);
  const { texts, scrollTop } = await dismissTwoAndScroll(page);
  const callsBefore = (await suggestionCalls(page)).map(call => call.offset);

  for (const index of [5, 9]) {
    await openSuggestionProfile(page, index);
    await page.goBack();
    await expectSuggestionsRestored(page, texts, scrollTop);
    expect((await suggestionCalls(page)).map(call => call.offset)).toEqual(callsBefore);
    await expect(page.getByTestId('profile-route')).toHaveCount(0);
  }
});

test('فتح حساب من تبويب الإشعارات الآخر: الرجوع يعيد الإشعارات على قسمها ولا يفتح الاقتراحات', async ({ page }) => {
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
  // الرجوع من وجهة فُتحت من إشعار يعيد شاشة الإشعارات على قسمها نفسه
  // («الكل») بلا تحويلها إلى «الاقتراحات»: سياق الاقتراحات لا يُمسّ.
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'الكل' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'الاقتراحات' })).toHaveAttribute('aria-selected', 'false');
  await expect(cardsOf(page).first()).toContainText('متابع تجريبي');
  await expect(page.getByTestId('feed-route')).toBeVisible();
  await expect(page.getByTestId('profile-route')).toHaveCount(0);
  expect(await suggestionCalls(page)).toEqual([]);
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
  await openSuggestionProfile(page, 5);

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
