import { expect, test, type Page } from '@playwright/test';

import { NAMES_FIXTURE } from '../../src/test/appRuntimeClient';

test.describe('رسائل: التنقل بين القائمة والمحادثة (بدون دوامة)', () => {
  test.beforeEach(async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', message => {
      if (message.type() === 'error') consoleErrors.push(`[console:${message.type()}] ${message.text()}`);
    });
    page.on('pageerror', error => consoleErrors.push(`[pageerror] ${error.name}: ${error.message}`));

    await page.addInitScript(() => {
      localStorage.clear();
      sessionStorage.clear();
      (window as any).__messagesNavLog = [];
      (window as any).__pageErrors = [];
      window.addEventListener('error', ev => {
        (window as any).__pageErrors.push(`[window error] ${ev.message}`);
      }, true);
    });
    await page.goto('/messages-navigation-test.html', { waitUntil: 'domcontentloaded' });

    // Wait for the harness to mount (children rendered inside #messages-nav-harness).
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-nav-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });

    // Surface any mount/runtime errors captured in the page.
    const errors = await page.evaluate(() => {
      const stored: string[] = (window as any).__pageErrors ?? [];
      return stored;
    });
    if (errors.length) {
      throw new Error(`Page errors during mount:\n${errors.join('\n')}`);
    }
    // Stash captured console/page errors for the test to inspect.
    (page as any).__capturedErrors = consoleErrors;
  });

  const currentUrl = async (page: any) => page.evaluate(() => window.location.pathname);
  const historyLength = async (page: any) => page.evaluate(() => window.history.length);
  const navLog = (page: any) => page.evaluate(() => (window as any).__messagesNavLog ?? []);

  test('القائمة ← محادثة ← زر الرجوع: يعود للقائمة دون حلقة ولا سجل متراكم', async ({ page }) => {
    // 1. في قائمة الرسائل
    await expect(page.locator('#enter-conversation-alice')).toBeVisible();
    await expect(await currentUrl(page)).toBe('/messages');
    const lenAfterList = await historyLength(page);

    // 2. دخول محادثة أليس
    await page.locator('#enter-conversation-alice').click();
    await expect(await currentUrl(page)).toBe('/messages/alice');
    const lenAfterEnter = await historyLength(page);
    expect(lenAfterEnter).toBeGreaterThan(lenAfterList); // دخول يسجل انتقالاً واحداً

    // 3. الضغط على زر الرجوع الحقيقي داخل المحادثة
    await page.locator('[aria-label="العودة إلى قائمة الرسائل"]').click();
    await expect(await currentUrl(page)).toBe('/messages');
    // لا يضيف سجلاً جديداً: طول السجل لا يزداد
    expect(await historyLength(page)).toBe(lenAfterEnter);

    // لا حلقة: العودتان متطابقتان والقائمة مفعلة
    await expect(page.locator('#enter-conversation-alice')).toBeVisible();
    await expect(page.locator('#enter-conversation-bob')).toBeVisible();
  });

  test('القائمة ← محادثة ← زر الرجوع ← سحب رجوع: لا تكرار ولا حلقة', async ({ page }) => {
    await page.locator('#enter-conversation-alice').click();
    await expect(await currentUrl(page)).toBe('/messages/alice');

    // زر الرجوع
    await page.locator('[aria-label="العودة إلى قائمة الرسائل"]').click();
    await expect(await currentUrl(page)).toBe('/messages');
    const len = await historyLength(page);

    // سحب رجوع (popstate) عبر history.back() — لا ينبغي أن يعيدنا إلى محادثة (لا حلقة)
    await page.evaluate(() => window.history.back());
    await page.waitForTimeout(200);
    // قد نreturn إلى صفحة ما قبل التطبيق، وهو مقبول؛ الأهم ألا نكن في محادثة
    await expect(await currentUrl(page)).not.toMatch(/\/messages\//);
    expect(await historyLength(page)).toBe(len);
  });

  test('مغادرة التطبيق ثم فتح رابط محادثة مباشر والرجوع: لا صفحة خارجية ولا حلقة', async ({ page }) => {
    // 1. قائمة الرسائل
    await expect(await currentUrl(page)).toBe('/messages');
    const lenList = await historyLength(page);

    // 2. مغادرة التطبيق إلى /feed
    await page.locator('#leave-to-feed').click();
    await expect(await currentUrl(page)).toBe('/feed');

    // 3. فتح رابط محادثة مباشر في التبويب نفسه (/messages/bob)
    await page.locator('#open-direct-link-bob').click();
    await expect(await currentUrl(page)).toBe