import { expect, test, type Page } from '@playwright/test';

// قسم «إخفاء المتابعين» على صفحة harness حقيقية (ConsoleShell + HideFollowListsSection
// الحقيقيان) بعميل Supabase محقون: لا شبكة ولا مشروع Supabase. «الخادم» هنا
// adminPanelHarness يحاكي البحث والحالة في الذاكرة، فلا تُعرض حالة إخفاء إلا بما
// أثبته الخادم، ولا نجاح عند رفضه.

test.use({ reducedMotion: 'reduce' });

const SECTION = '[data-testid="console-section-hide-follow-lists"]';
const CLOSE = '[data-testid="console-close"]';
const SEARCH = 'input[aria-label="بحث الحسابات"]';
const HIDE_FAIL = '?follow-lists-hide-fail=1';
const TARGET_ROW = '[data-testid="hide-follow-row-a0000000-0000-4000-8000-000000000031"]';
const PUBLIC_ROW = '[data-testid="hide-follow-row-a0000000-0000-4000-8000-000000000032"]';

async function openSection(page: Page, query = ''): Promise<void> {
  await page.goto(`/admin-panel-test.html${query}`);
  await expect(page.locator(CLOSE)).toBeVisible();
  await page.locator(SECTION).click();
  await expect(page.locator(SEARCH)).toBeVisible();
}

async function search(page: Page, term: string): Promise<void> {
  await page.locator(SEARCH).fill(term);
}

test.describe('قسم إخفاء المتابعين 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('البحث خادمي، والإخفاء يغيّر الحالة بعد إثبات الخادم، والإلغاء يعيدها', async ({ page }) => {
    await openSection(page);
    await expect(page.locator(TARGET_ROW)).toHaveCount(0);

    await search(page, 'acct');
    await expect(page.locator(TARGET_ROW)).toBeVisible();
    await expect(page.locator(PUBLIC_ROW)).toBeVisible();
    // لا حالة إخفاء افتراضية قبل أن يثبتها الخادم.
    await expect(page.locator(TARGET_ROW)).not.toContainText('مخفية');
    const hideButton = page.locator(TARGET_ROW).getByRole('button', { name: 'إخفاء متابعين' });
    await expect(hideButton).toBeVisible();

    await hideButton.click();
    await expect(page.locator(TARGET_ROW)).toContainText('مخفية');
    await expect(page.locator(TARGET_ROW).getByRole('button', { name: 'إلغاء إخفاء المتابعين' })).toBeVisible();
    await expect(page.getByText('أُخفيت قوائم المتابعين')).toBeVisible();
    // الصف الآخر بقي كما هو (لا تغيير جماعي).
    await expect(page.locator(PUBLIC_ROW)).not.toContainText('مخفية');

    await page.locator(TARGET_ROW).getByRole('button', { name: 'إلغاء إخفاء المتابعين' }).click();
    await expect(page.locator(TARGET_ROW).getByRole('button', { name: 'إخفاء متابعين' })).toBeVisible();
    await expect(page.getByText('أُلغي إخفاء المتابعين')).toBeVisible();
  });

  test('نتيجة بلا حسابات مطابقة تعرض الفراغ ولا تُبقي صفوف بحث سابق', async ({ page }) => {
    await openSection(page);
    await search(page, 'acct');
    await expect(page.locator(TARGET_ROW)).toBeVisible();

    await search(page, 'zzz_no_match');
    await expect(page.locator(TARGET_ROW)).toHaveCount(0);
    await expect(page.getByText('لا حسابات مطابقة.')).toBeVisible();
  });

  test('رفض الخادم لا يغيّر الحالة ولا يعرض نجاحاً', async ({ page }) => {
    await openSection(page, HIDE_FAIL);
    await search(page, 'acct');
    await expect(page.locator(TARGET_ROW)).toBeVisible();

    await page.locator(TARGET_ROW).getByRole('button', { name: 'إخفاء متابعين' }).click();
    await expect(page.getByText(/رفض الخادم: not authorized: admin\.users\.manage/)).toBeVisible();
    await expect(page.locator(TARGET_ROW)).not.toContainText('مخفية');
    await expect(page.locator(TARGET_ROW).getByRole('button', { name: 'إخفاء متابعين' })).toBeVisible();
    await expect(page.getByText('أُخفيت قوائم المتابعين')).toHaveCount(0);
  });
});
