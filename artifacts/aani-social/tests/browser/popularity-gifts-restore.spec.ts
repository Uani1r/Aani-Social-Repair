import { expect, test, type Page } from '@playwright/test';

import { waitForWelcomeToPass } from './welcomeWait';

// ============================================================================
// استعادة سجل الهدايا متعدد الصفحات عند الرجوع (Chromium).
//
// يثبت:
//   1) فتح سجل الهدايا.
//   2) تحميل أكثر من 20 هدية (صفحتان).
//   3) التمرير إلى موضع متقدم.
//   4) فتح ملف مُرسل.
//   5) الرجوع (متصفح) → السجل مفتوح بنفس الموضع وبنفس العناصر المحمّلة.
// ============================================================================

const CURRENT_USER_ID = 'a0000000-0000-4000-8000-00000000000a';
const SENDER_A = 'c0000000-0000-4000-8000-000000000101';
const SENDER_B = 'c0000000-0000-4000-8000-000000000102';

const LOG_DIALOG = '[role="dialog"][aria-label="سجل وسم الشعبية"]';
const LOG_ROWS = `${LOG_DIALOG} ul > li`;
const LOG_SCROLLER = `${LOG_DIALOG} .overflow-y-auto`;

const GIFTS = [
  { id: 'gift-rose', name: 'وردة', price: 5, popularity_points: 10, image_url: null, is_active: true, created_at: '2026-11-24T18:14:06.000Z' },
  { id: 'gift-heart', name: 'قلب', price: 10, popularity_points: 20, image_url: null, is_active: true, created_at: '2026-11-24T18:14:06.000Z' },
  { id: 'gift-crown', name: 'تاج', price: 25, popularity_points: 30, image_url: null, is_active: true, created_at: '2026-11-24T18:14:06.000Z' },
];

async function waitForPageContent(page: Page): Promise<void> {
  await expect(page.locator('main.main-content')).toHaveCount(1);
  await expect.poll(
    async () => page.locator('main.main-content').evaluate(element => (element.textContent ?? '').trim().length),
    { timeout: 30_000 },
  ).toBeGreaterThan(0);
}

test('استعادة سجل هدايا متعدد الصفحات عند الرجوع من ملف مُرسل', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(`${error.name}: ${error.message}`));

  await page.addInitScript(
    ({ currentUser, senderA, senderB }) => {
      window.localStorage.clear();
      window.sessionStorage.clear();
      window.__aaniTestAuth = { account: 'account-a', profileFails: false, failMessages: false };
      window.__aaniPopularityFixture = 450;
      window.__aaniGiftWalletFixture = { free_balance: 500, legacy_balance: 0, paid_balance: 0, balance: 500 };
      window.__aaniGiftsFixture = [
        { id: 'gift-rose', name: 'وردة', price: 5, popularity_points: 10, image_url: null, is_active: true, created_at: '2026-11-24T18:14:06.000Z' },
        { id: 'gift-heart', name: 'قلب', price: 10, popularity_points: 20, image_url: null, is_active: true, created_at: '2026-11-24T18:14:06.000Z' },
        { id: 'gift-crown', name: 'تاج', price: 25, popularity_points: 30, image_url: null, is_active: true, created_at: '2026-11-24T18:14:06.000Z' },
      ];
      const base = Date.UTC(2028, 0, 27, 12, 0, 0);
      const rows: any[] = [
        { id: 'tx-1', gift_id: 'gift-rose', sender_id: senderA, price_paid: 5, popularity_points: 10 },
        { id: 'tx-2', gift_id: 'gift-heart', sender_id: senderB, price_paid: 10, popularity_points: 20 },
      ];
      for (let index = 2; index < 21; index += 1) {
        rows.push({
          id: `tx-filler-${index}`,
          gift_id: 'gift-crown',
          sender_id: index % 2 === 0 ? senderA : senderB,
          price_paid: 25,
          popularity_points: 30,
        });
      }
      window.__aaniReceivedGiftsFixture = rows.map((row, index) => ({
        ...row,
        recipient_id: currentUser,
        created_at: new Date(base - index * 60 * 1000).toISOString(),
      }));
      window.__aaniGiftSendersFixture = [
        { id: senderA, username: 'sender_one', full_name: 'مرسل أول', display_name: 'مرسل أول', avatar_url: null },
        { id: senderB, username: 'sender_two', full_name: 'مرسل ثانٍ', display_name: 'مرسل ثانٍ', avatar_url: null },
      ];
    },
    { currentUser: CURRENT_USER_ID, senderA: SENDER_A, senderB: SENDER_B },
  );

  await page.goto(`/profile/${CURRENT_USER_ID}`, { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await waitForPageContent(page);

  await page.getByRole('button', { name: 'وسم الشعبية' }).click();
  await expect(page.locator('.popularity-sheet-panel')).toBeVisible();

  await page.getByRole('button', { name: 'فتح سجل وسم الشعبية' }).click();
  const logDialog = page.locator(LOG_DIALOG);
  await expect(logDialog).toBeVisible();

  // تحميل الصفحة الثانية (أكثر من 20 هدية).
  await logDialog.getByRole('button', { name: 'تحميل المزيد' }).click();
  const logRows = logDialog.locator('ul > li');
  await expect(logRows).toHaveCount(21);

  // تمرير إلى موضع متقدم.
  const scroller = logDialog.locator('div.flex-1.overflow-y-auto');
  await expect(scroller).toHaveCount(1);
  await scroller.evaluate(element => {
    element.scrollTop = 420;
  });
  const savedScrollTopBefore = await scroller.evaluate(element => element.scrollTop);
  expect(savedScrollTopBefore).toBeGreaterThan(0);

  // فتح ملف مُرسل (صف مرئي بعد التمرير) دون تمرير برمجي.
  await logRows.nth(10).locator('a').first().dispatchEvent('click');
  const savedScrollTop = savedScrollTopBefore;

  await waitForPageContent(page);

  // رجوع المتصفح.
  await page.goBack();

  // استعادة السجل بنفس الموضع والعدد.
  const restoredDialog = page.locator(LOG_DIALOG);
  await expect(restoredDialog).toBeVisible({ timeout: 30_000 });
  await expect(restoredDialog.locator('ul > li')).toHaveCount(21, { timeout: 30_000 });
  const restoredScroller = restoredDialog.locator('.overflow-y-auto').first();
  await expect.poll(
    async () => restoredScroller.evaluate(element => element.scrollTop),
    { timeout: 30_000 },
  ).toBe(savedScrollTop);

  expect(pageErrors).toEqual([]);
});