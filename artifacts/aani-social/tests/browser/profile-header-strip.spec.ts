import { expect, test } from '@playwright/test';

test('profile header strip clips', async ({ page }) => {
  await page.goto('/profile?auth=user');
  const strip = page.locator('[data-testid="profile-header-strip"]');
  await expect(strip).toHaveCSS('overflow', 'hidden');
});
