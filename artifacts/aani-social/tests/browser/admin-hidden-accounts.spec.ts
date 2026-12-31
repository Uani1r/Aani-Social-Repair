import { expect, test, type Page } from '@playwright/test';

// قسم «إخفاء الحسابات» على صفحة harness الحقيقية (ConsoleShell + HiddenAccountsSection
// الحقيقيان) بعميل Supabase محقون. «الخادم» في الذاكرة بنفس عقد RPC، والحالة
// تُقرأ منه وحده: لا إخفاء تلقائي، ولا تغيير محلي عند فشل الخادم.

test.use({ reducedMotion: 'reduce' });

const SECTION_ROW = '[data-testid="console-section-hidden-accounts"]';
const SECTION = '[data-testid="hidden-accounts-section"]';
const SEARCH_INPUT = 'input[aria-label="بحث الحسابات لإخفائها"]';
const ROW_ONE = '[data-testid="hidden-account-row-b0000000-0000-4000-8000-000000000041"]';
const TOGGLE_ONE = '[data-testid="hidden-account-toggle-b0000000-0000-4000-8000-000000000041"]';
const TOGGLE_TWO = '[data-testid="hidden-account-toggle-b0000000-0000-4000-8000-000000000042"]';

async function openHiddenAccounts(page: Page, query = ''): Promise<void> {
  await page.goto(`/admin-panel-test.html?dataset=usernames${query}`);
  await page.locator(SECTION_ROW).click();
  await expect(page.locator(SECTION)).toBeVisible();
}

async function rpcCalls(page: Page, name: string): Promise<number> {
  return page.evaluate((target) => (
    ((window as unknown as { __aaniRpcCalls?: Array<{ name: string }> }).__aaniRpcCalls ?? [])
      .filter((entry) => entry.name === target).length
  ), name);
}

test.describe('قسم إخفاء الحسابات 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('قسم مستقل: بحث خادمي ثم إخفاء وإلغاء إخفاء بحالة من الخادم', async ({ page }) => {
    await openHiddenAccounts(page);
    await expect(page.locator(SECTION)).toContainText('إخفاء الحسابات');
    // لا صفوف قبل البحث: لا إخفاء تلقائي ولا قائمة افتراضية.
    await expect(page.locator('[data-testid^="hidden-account-row-"]')).toHaveCount(0);

    await page.locator(SEARCH_INPUT).fill('acct_visible');
    await expect(page.locator('[data-testid^="hidden-account-row-"]')).toHaveCount(2, { timeout: 15_000 });
    await expect(page.locator(TOGGLE_ONE)).toHaveText('إخفاء');
    await expect(page.locator(ROW_ONE)).toContainText('@acct_visible_one');
    await expect(page.locator(ROW_ONE)).not.toContainText('مخفي');

    // إخفاء: نداء واحد، ثم حالة «مخفي» وزر «إلغاء الإخفاء» من الخادم.
    const hidesBefore = await rpcCalls(page, 'aani_admin_hide_account');
    await page.locator(TOGGLE_ONE).click();
    await expect(page.locator(ROW_ONE)).toContainText('مخفي', { timeout: 15_000 });
    await expect(page.locator(TOGGLE_ONE)).toHaveText('إلغاء الإخفاء');
    expect(await rpcCalls(page, 'aani_admin_hide_account')).toBe(hidesBefore + 1);
    // الحساب الثاني لم يتأثر.
    await expect(page.locator(TOGGLE_TWO)).toHaveText('إخفاء');

    // إلغاء الإخفاء: يعود الزر «إخفاء» وتختفي حالة «مخفي».
    const unhidesBefore = await rpcCalls(page, 'aani_admin_unhide_account');
    await page.locator(TOGGLE_ONE).click();
    await expect(page.locator(TOGGLE_ONE)).toHaveText('إخفاء', { timeout: 15_000 });
    await expect(page.locator(ROW_ONE)).not.toContainText('مخفي');
    expect(await rpcCalls(page, 'aani_admin_unhide_account')).toBe(unhidesBefore + 1);
  });

  test('فشل الخادم يُظهر الخطأ ولا يغيّر الحالة في الواجهة', async ({ page }) => {
    await openHiddenAccounts(page, '&hidden-accounts-fail=1');
    await page.locator(SEARCH_INPUT).fill('acct_visible');
    await expect(page.locator(TOGGLE_ONE)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(TOGGLE_ONE)).toHaveText('إخفاء');

    await page.locator(TOGGLE_ONE).click();
    await expect(page.locator(SECTION)).toContainText('رفض الخادم', { timeout: 15_000 });
    await expect(page.locator(TOGGLE_ONE)).toHaveText('إخفاء');
    await expect(page.locator(ROW_ONE)).not.toContainText('مخفي');
  });
});
