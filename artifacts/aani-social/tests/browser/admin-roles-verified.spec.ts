import { expect, test } from '@playwright/test';

// شارة التوثيق في قائمة قسم الأدوار والصلاحيات: المصدر الوحيد profiles.is_verified
// كما يعيده الخادم في aani_admin_search_permission_accounts.
test.use({ reducedMotion: 'reduce' });

test.describe('شارة التوثيق في قائمة الأدوار والصلاحيات 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('تظهر بجانب الحساب الموثق وتختفي عن غير الموثق', async ({ page }) => {
    await page.goto('/admin-panel-test.html?dataset=roles');
    await page.locator('[data-testid="console-section-roles"]').click();

    // «Account 21» موثّق (is_verified = true) و«Item 24» غير موثّق (false).
    const verifiedRow = page.locator(
      '[data-testid="permission-account-a0000000-0000-4000-8000-000000000021"]',
    );
    const unverifiedRow = page.locator(
      '[data-testid="permission-account-a0000000-0000-4000-8000-000000000024"]',
    );
    await expect(verifiedRow).toBeVisible();
    await expect(unverifiedRow).toBeVisible();

    await expect(verifiedRow.locator('[data-testid="verified-badge"]')).toHaveCount(1);
    await expect(verifiedRow.locator('.user-identity-name-row-badge-inline')).toHaveCSS(
      'column-gap',
      '4px',
    );
    await expect(unverifiedRow.locator('[data-testid="verified-badge"]')).toHaveCount(0);
  });
});
