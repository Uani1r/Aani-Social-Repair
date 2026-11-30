import { expect, test, type Page } from '@playwright/test';

import {
  ADMIN_ACCOUNTS_PAGE_SIZE,
  adminAccountsNameKey,
  adminAccountsPage,
  createAdminAccountsFixture,
  type AdminAccountsFilter,
  type AdminAccountsSort,
  type AdminAccountsQuery,
} from '../../src/test/adminAccountsFixture';

// تفاعل قسم الحسابات على صفحة harness حقيقية (ConsoleShell + AccountsSection
// الحقيقيان) بعميل Supabase محقون: لا شبكة ولا مشروع Supabase. «الخادم» هنا
// adminAccountsFixture بنفس منطق `aani_admin_list_users`، فما تعرضه الواجهة
// يُقارَن بما يعيده الخادم نفسه — لا بتوقّع مكتوب في الاختبار وحده.

test.use({ reducedMotion: 'reduce' });

const SECTION_ACCOUNTS = '[data-testid="console-section-accounts"]';
const CLOSE = '[data-testid="console-close"]';
const SEARCH = 'input[aria-label="بحث الحسابات"]';
const ROWS = '[data-testid="account-row"]';
const TOTAL = '[data-testid="accounts-total"]';
const PAGE_LABEL = '[data-testid="pagination-label"]';
const MENU_OPEN = '[data-testid="account-options-open"]';
const MENU_VERIFY = '[data-testid="account-menu-verify"]';
const MODAL = '[data-testid="console-modal"]';
const EMPTY = '.aani-console-empty';

const FIXTURE = createAdminAccountsFixture();

function expectedNames(query: AdminAccountsQuery): string[] {
  return adminAccountsPage(FIXTURE, query).rows.map(adminAccountsNameKey);
}

/** يفتح صفحة الاختبار ببيانات 25 حساباً ويدخل قسم الحسابات. */
async function openAccounts(page: Page): Promise<void> {
  await page.goto('/admin-panel-test.html?dataset=accounts');
  await expect(page.locator(CLOSE)).toBeVisible();
  await page.locator(SECTION_ACCOUNTS).click();
  await expect(page.locator(ROWS).first()).toBeVisible();
}

/** الأسماء المعروضة بالترتيب — من `data-name` لا من نص قد يتغيّر تنسيقه. */
async function visibleNames(page: Page): Promise<string[]> {
  return page
    .locator(ROWS)
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-name') ?? ''));
}

async function totalCount(page: Page): Promise<number> {
  return Number(await page.locator(TOTAL).getAttribute('data-total'));
}

test.describe('قسم الحسابات 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('البحث بالبريد واسم المستخدم والاسم يعرض نتيجة الخادم', async ({ page }) => {
    await openAccounts(page);
    await expect.poll(async () => totalCount(page)).toBe(FIXTURE.length);

    const cases: Array<{ term: string; query: AdminAccountsQuery }> = [
      { term: 'account.21@example.com', query: { search: 'account.21@example.com' } },
      { term: 'user_05', query: { search: 'user_05' } },
      { term: 'Account 21', query: { search: 'Account 21' } },
    ];

    for (const item of cases) {
      await page.locator(SEARCH).fill(item.term);
      const expected = adminAccountsPage(FIXTURE, item.query);
      await expect
        .poll(async () => totalCount(page), { message: `total بعد «${item.term}»` })
        .toBe(expected.total);
      await expect
        .poll(async () => visibleNames(page), { message: `أسماء بعد «${item.term}»` })
        .toEqual(expected.rows.map(adminAccountsNameKey));
    }

    // لا نتيجة: حالة فراغ صريحة، لا صفوف قديمة تبقى.
    await page.locator(SEARCH).fill('nonexistent-account');
    await expect.poll(async () => page.locator(ROWS).count()).toBe(0);
    await expect(page.locator(EMPTY)).toContainText('لا حسابات مطابقة');
  });

  test('التصفية تعرض كل حالة كما يعيدها الخادم', async ({ page }) => {
    await openAccounts(page);

    const filters: AdminAccountsFilter[] = ['verified', 'unverified', 'suspended', 'deactivated'];
    for (const filter of filters) {
      await page.locator(`[data-testid="account-filter-${filter}"]`).click();
      const expected = adminAccountsPage(FIXTURE, { filter });
      await expect.poll(async () => totalCount(page)).toBe(expected.total);
      await expect
        .poll(async () => page.locator(ROWS).count())
        .toBe(Math.min(expected.total, ADMIN_ACCOUNTS_PAGE_SIZE));
      expect(await visibleNames(page), `تصفية ${filter}`).toEqual(
        expected.rows.map(adminAccountsNameKey),
      );
    }

    // العودة إلى «الكل» تستعيد العدد الكامل.
    await page.locator('[data-testid="account-filter-all"]').click();
    await expect.poll(async () => totalCount(page)).toBe(FIXTURE.length);
  });

  test('الترتيب بالأحدث والأقدم والاسم يطابق ترتيب الخادم', async ({ page }) => {
    await openAccounts(page);

    const sorts: AdminAccountsSort[] = ['oldest', 'name', 'newest'];
    for (const sort of sorts) {
      await page.locator(`[data-testid="account-sort-${sort}"]`).click();
      const expected = adminAccountsPage(FIXTURE, { sort });
      await expect
        .poll(async () => page.locator(ROWS).count())
        .toBe(expected.rows.length);
      expect(await visibleNames(page), `ترتيب ${sort}`).toEqual(
        expected.rows.map(adminAccountsNameKey),
      );
    }
  });

  test('التنقل بين الصفحات يعرض صفحة الخادم نفسها', async ({ page }) => {
    await openAccounts(page);

    await expect(page.locator(PAGE_LABEL)).toHaveAttribute('data-page', '1');
    await expect(page.locator(PAGE_LABEL)).toHaveAttribute('data-pages', '2');
    await expect(page.locator(ROWS)).toHaveCount(ADMIN_ACCOUNTS_PAGE_SIZE);
    expect(await visibleNames(page)).toEqual(expectedNames({ offset: 0 }));

    await page.getByRole('button', { name: 'التالي' }).click();
    await expect(page.locator(PAGE_LABEL)).toHaveAttribute('data-page', '2');
    await expect.poll(async () => page.locator(ROWS).count()).toBe(
      FIXTURE.length - ADMIN_ACCOUNTS_PAGE_SIZE,
    );
    expect(await visibleNames(page)).toEqual(expectedNames({ offset: ADMIN_ACCOUNTS_PAGE_SIZE }));

    await page.getByRole('button', { name: 'السابق' }).click();
    await expect(page.locator(PAGE_LABEL)).toHaveAttribute('data-page', '1');
    await expect(page.locator(ROWS)).toHaveCount(ADMIN_ACCOUNTS_PAGE_SIZE);
  });
});

test.describe('تقلّص النتائج بعد إجراء إداري 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('إلغاء توثيق آخر صف في الصفحة الأخيرة يقصّ الصفحة بدل «لا حسابات»', async ({ page }) => {
    await openAccounts(page);

    // تصفية «موثّق»: 21 حساباً على صفحتين، والصفحة الثانية فيها صف واحد.
    await page.locator('[data-testid="account-filter-verified"]').click();
    await expect.poll(async () => totalCount(page)).toBe(21);
    await expect(page.locator(PAGE_LABEL)).toHaveAttribute('data-pages', '2');

    await page.getByRole('button', { name: 'التالي' }).click();
    await expect(page.locator(PAGE_LABEL)).toHaveAttribute('data-page', '2');
    await expect.poll(async () => page.locator(ROWS).count()).toBe(1);
    expect(await visibleNames(page)).toEqual(expectedNames({ filter: 'verified', offset: 20 }));

    // إجراء إداري حقيقي عبر نافذة التأكيد الصغيرة (بلا سبب مكتوب).
    await page.locator(MENU_OPEN).click();
    await page.locator(MENU_VERIFY).click();
    const confirm = page.locator('[data-testid="console-confirm"]');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText('هل تريد إلغاء توثيق هذا الحساب؟');
    await expect(confirm.locator('textarea')).toHaveCount(0);
    await page.locator('[data-testid="confirm-accept"]').click();

    // الخادم أعاد 20 موثّقاً: صفحة واحدة، فلا شريط صفحات ولا حالة فراغ كاذبة.
    await expect.poll(async () => totalCount(page)).toBe(20);
    await expect.poll(async () => page.locator(ROWS).count()).toBe(ADMIN_ACCOUNTS_PAGE_SIZE);
    await expect(page.locator(PAGE_LABEL)).toHaveCount(0);
    await expect(page.locator(EMPTY)).toHaveCount(0);
  });
});
