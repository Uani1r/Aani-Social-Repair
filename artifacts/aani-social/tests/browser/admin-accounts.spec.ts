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



test.describe('تبديل التعطيل والتوثيق من الزر نفسه 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  const rowByName = (page: Page, name: string) =>
    page.locator(`[data-testid="account-row"][data-name="${name}"]`);

  test('تعطيل ثم إلغاء التعطيل: المسمّى والشارة والعدد من الخادم', async ({ page }) => {
    await openAccounts(page);

    // «Account 25» أحدث حساب (الصفحة 1) وغير معطّل في بيانات الخادم.
    const row = rowByName(page, 'Account 25');
    await expect(row).toBeVisible();
    await expect(row).not.toContainText('معطّل');

    await row.locator(MENU_OPEN).click();
    await expect(page.locator('[data-testid="account-label-suspend"]')).toHaveText('تعطيل الحساب');
    await page.locator('[data-testid="account-menu-suspend"]').click();

    // السبب والمدة اختياريان: زر التأكيد متاح بلا إدخال.
    const modal = page.locator(MODAL);
    await expect(modal).toBeVisible();
    await expect(modal.locator('textarea')).toHaveCount(1);
    const confirmSuspend = modal.getByRole('button', { name: 'تأكيد التعطيل' });
    await expect(confirmSuspend).toBeEnabled();
    await confirmSuspend.click();

    // الحالة الفعلية من الخادم: الصف معطّل، وتصفية «معطّل» فيها حسابان.
    await expect(modal).toHaveCount(0);
    await expect(row).toContainText('معطّل');
    await page.locator('[data-testid="account-filter-suspended"]').click();
    await expect.poll(async () => totalCount(page)).toBe(2);
    await expect(rowByName(page, 'Account 25')).toBeVisible();

    // الزر نفسه صار «إلغاء التعطيل»، والتأكيد صغير بلا سبب مكتوب.
    await rowByName(page, 'Account 25').locator(MENU_OPEN).click();
    await expect(page.locator('[data-testid="account-label-suspend"]')).toHaveText('إلغاء التعطيل');
    await page.locator('[data-testid="account-menu-suspend"]').click();
    const confirm = page.locator('[data-testid="console-confirm"]');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText('هل تريد إلغاء تعطيل هذا الحساب؟');
    await expect(confirm.locator('textarea')).toHaveCount(0);
    await page.locator('[data-testid="confirm-accept"]').click();

    // الخادم أعاد حساباً معطّلاً واحداً، والصف غادر التصفية.
    await expect(confirm).toHaveCount(0);
    await expect.poll(async () => totalCount(page)).toBe(1);
    await expect(rowByName(page, 'Account 25')).toHaveCount(0);
    // والزر في «الكل» عاد «تعطيل الحساب».
    await page.locator('[data-testid="account-filter-all"]').click();
    const restored = rowByName(page, 'Account 25');
    await expect(restored).toBeVisible();
    await expect(restored).not.toContainText('معطّل');
    await restored.locator(MENU_OPEN).click();
    await expect(page.locator('[data-testid="account-label-suspend"]')).toHaveText('تعطيل الحساب');
  });

  test('تعطيل بسبب ومدة مُدخلين ثم إلغاؤه', async ({ page }) => {
    await openAccounts(page);

    // «Item 24» (الاسم الكامل للحساب 24 في بيانات الخادم) على الصفحة 1.
    const row = rowByName(page, 'Item 24');
    await expect(row).toBeVisible();
    await row.locator(MENU_OPEN).click();
    await page.locator('[data-testid="account-menu-suspend"]').click();

    const modal = page.locator(MODAL);
    await modal.locator('textarea').fill('مخالفة قواعد النشر');
    await modal.locator('input[type="datetime-local"]').fill('2027-01-01T12:00');
    await modal.getByRole('button', { name: 'تأكيد التعطيل' }).click();

    await expect(modal).toHaveCount(0);
    await expect(row).toContainText('معطّل');

    await page.locator('[data-testid="account-filter-suspended"]').click();
    await expect.poll(async () => totalCount(page)).toBe(2);

    await rowByName(page, 'Item 24').locator(MENU_OPEN).click();
    await expect(page.locator('[data-testid="account-label-suspend"]')).toHaveText('إلغاء التعطيل');
    await page.locator('[data-testid="account-menu-suspend"]').click();
    await page.locator('[data-testid="confirm-accept"]').click();

    await expect.poll(async () => totalCount(page)).toBe(1);
    await expect(rowByName(page, 'Item 24')).toHaveCount(0);
  });

  test('التوثيق وإلغاؤه: المسمّى والشارة من is_verified', async ({ page }) => {
    await openAccounts(page);

    // «Item 24» غير موثّق (n > 21) في بيانات الخادم.
    const row = rowByName(page, 'Item 24');
    await expect(row).toBeVisible();
    await expect(row.locator('[data-testid="verified-badge"]')).toHaveCount(0);

    await row.locator(MENU_OPEN).click();
    await expect(page.locator('[data-testid="account-label-verify"]')).toHaveText('توثيق الحساب');
    await page.locator('[data-testid="account-menu-verify"]').click();
    await expect(page.locator('[data-testid="console-confirm"]')).toContainText('هل تريد توثيق هذا الحساب؟');
    await page.locator('[data-testid="confirm-accept"]').click();

    // الحالة من الخادم: الشارة ظهرت، والمسمّى صار إلغاء التوثيق.
    await expect(row.locator('[data-testid="verified-badge"]')).toHaveCount(1);
    await row.locator(MENU_OPEN).click();
    await expect(page.locator('[data-testid="account-label-verify"]')).toHaveText('إلغاء توثيق الحساب');
    await page.locator('[data-testid="account-menu-verify"]').click();
    await expect(page.locator('[data-testid="console-confirm"]')).toContainText('هل تريد إلغاء توثيق هذا الحساب؟');
    await page.locator('[data-testid="confirm-accept"]').click();

    await expect(row.locator('[data-testid="verified-badge"]')).toHaveCount(0);
    await row.locator(MENU_OPEN).click();
    await expect(page.locator('[data-testid="account-label-verify"]')).toHaveText('توثيق الحساب');
  });
});


test.describe('شارة التوثيق في تفاصيل الحساب 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('تظهر في العنوان وبجانب الاسم عند is_verified وتختفي عند false', async ({ page }) => {
    await openAccounts(page);

    const modal = page.locator(MODAL);
    const title = modal.locator('[data-testid="account-details-title"]');
    const detailsName = modal.locator('[data-testid="account-details-name"]');

    // «Account 21»: is_verified = true في بيانات الخادم.
    const verifiedRow = page.locator(`${ROWS}[data-name="Account 21"]`);
    await expect(verifiedRow).toBeVisible();
    await verifiedRow.locator('.aani-console-row__name').click();
    await expect(modal).toBeVisible();
    await expect(title.locator('[data-testid="verified-badge"]')).toHaveCount(1);
    await expect(detailsName.locator('[data-testid="verified-badge"]')).toHaveCount(1);
    await expect(title).toHaveCSS('column-gap', '4px');
    await expect(detailsName).toHaveCSS('column-gap', '4px');

    // «Item 24»: is_verified = false في بيانات الخادم.
    await modal.getByRole('button', { name: 'رجوع' }).click();
    await expect(modal).toHaveCount(0);
    const unverifiedRow = page.locator(`${ROWS}[data-name="Item 24"]`);
    await expect(unverifiedRow).toBeVisible();
    await unverifiedRow.locator('.aani-console-row__name').click();
    await expect(modal).toBeVisible();
    await expect(title.locator('[data-testid="verified-badge"]')).toHaveCount(0);
    await expect(detailsName.locator('[data-testid="verified-badge"]')).toHaveCount(0);
    await expect(modal).toContainText('غير موثّق');
  });
});

// نافذة تأكيد وسام الوردة تُفتح من **داخل** تفاصيل الحساب (لا من قائمة ⋯ التي
// تُغلق قبل التأكيد)، فكانت طبقتها المضمّنة (60) تحت بوابة النافذة
// (2147483000): تُركَّب ولا تُرى. هذا الاختبار يقيس الطبقة المحسوبة في الصفحة
// ونقطة النقر نفسها، ثم مساري الإلغاء والتأكيد على الخادم المحقون.
test.describe('تأكيد وسام الوردة فوق تفاصيل الحساب 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  const TOGGLE = '[data-testid="account-rose-badge-toggle"]';
  const CONFIRM = '[data-testid="console-confirm"]';
  const CONFIRM_OVERLAY = '[data-testid="confirm-overlay"]';
  const ACCEPT = '[data-testid="confirm-accept"]';
  const CANCEL = '[data-testid="confirm-cancel"]';

  /** نداءات المنح والسحب وحدها من سجل نداءات الخادم في صفحة الاختبار. */
  async function roseRpcNames(page: Page): Promise<string[]> {
    return page.evaluate(() => {
      const calls =
        (window as unknown as { __aaniRpcCalls?: Array<{ name: string }> }).__aaniRpcCalls ?? [];
      return calls
        .map((call) => call.name)
        .filter(
          (name) =>
            name === 'aani_admin_grant_rose_badge' || name === 'aani_admin_revoke_rose_badge',
        );
    });
  }

  /** الطبقة المحسوبة للعنصر نفسه. */
  async function layerOf(page: Page, selector: string): Promise<number> {
    return page.locator(selector).evaluate((node) => Number(getComputedStyle(node).zIndex));
  }

  /** الطبقة المحسوبة لبوابة النافذة التي يتبعها العنصر. */
  async function portalLayerOf(page: Page, selector: string): Promise<number> {
    return page.locator(selector).evaluate((node) => {
      const portal = node.closest('.aani-console-portal');
      return portal ? Number(getComputedStyle(portal).zIndex) : 0;
    });
  }

  test('التأكيد فوق التفاصيل: الإلغاء بلا نداء، والتأكيد يعرض حالة الخادم', async ({ page }) => {
    await openAccounts(page);

    // التفاصيل تُفتح بالنقر على اسم الصف («Account 25» أحدث حساب، بلا وسام).
    const row = page.locator('[data-testid="account-row"][data-name="Account 25"]');
    await expect(row).toBeVisible();
    await row.locator('.aani-console-row__name').click();

    const details = page.locator(MODAL);
    await expect(details).toBeVisible();
    const toggle = page.locator(TOGGLE);
    await expect(toggle).toBeEnabled();
    await expect(toggle).toHaveText('منح وردة');

    // الإلغاء: التأكيد ظاهر فوق التفاصيل بطبقة أعلى، وفيه زرّا تأكيد وإلغاء.
    const beforeCancel = await roseRpcNames(page);
    await toggle.click();
    const confirm = page.locator(CONFIRM);
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText('هل تريد منح وسام الوردة لهذا الحساب؟');
    await expect(page.locator(ACCEPT)).toBeVisible();
    await expect(page.locator(CANCEL)).toBeVisible();
    expect(await layerOf(page, CONFIRM_OVERLAY)).toBeGreaterThan(
      await portalLayerOf(page, MODAL),
    );
    // والطبقة وحدها لا تكفي: وسط زر التأكيد يستقبل النقر لا خلفية التفاصيل تحته.
    await expect
      .poll(async () =>
        page.locator(ACCEPT).evaluate((node) => {
          const rect = node.getBoundingClientRect();
          const top = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
          return Boolean(top && node.contains(top));
        }),
      )
      .toBe(true);

    await page.locator(CANCEL).click();
    await expect(confirm).toHaveCount(0);
    await expect(details).toBeVisible();
    expect(await roseRpcNames(page)).toEqual(beforeCancel);

    // التأكيد: إجراء المنح الخادمي مرة واحدة، ثم الحالة التي أعادها الخادم.
    await toggle.click();
    await expect(confirm).toBeVisible();
    await page.locator(ACCEPT).click();
    await expect(confirm).toHaveCount(0);
    await expect.poll(async () => roseRpcNames(page)).toEqual(['aani_admin_grant_rose_badge']);
    await expect(details.getByText('مملوك', { exact: true })).toBeVisible();
    await expect(toggle).toHaveText('سحب الوردة');

    // والسحب من الزر نفسه: التأكيد نفسه، والحالة تعود من الخادم.
    await toggle.click();
    await expect(confirm).toContainText('هل تريد سحب وسام الوردة من هذا الحساب؟');
    await page.locator(ACCEPT).click();
    await expect
      .poll(async () => roseRpcNames(page))
      .toEqual(['aani_admin_grant_rose_badge', 'aani_admin_revoke_rose_badge']);
    await expect(details.getByText('غير مملوك', { exact: true })).toBeVisible();
    await expect(toggle).toHaveText('منح وردة');
  });
});
