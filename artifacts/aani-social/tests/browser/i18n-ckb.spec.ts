import { expect, test } from '@playwright/test';

/**
 * اختبارات المتصفح للغة: العربية افتراضية RTL، اختيار کوردی يضبط lang=ckb
 * وdir=rtl ويبقى بعد إعادة التحميل، الإنجليزية ltr، والعودة إلى العربية.
 * الصفحة harness حقيقية تستدعي وحدة i18n نفسها بلا شبكة ولا حساب.
 */
test('العربية افتراضية ثم کوردی ثم English والعودة للعربية', async ({ page }) => {
  await page.goto('/i18n-test.html');

  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('current-language')).toHaveText('ar');
  await expect(page.getByTestId('nav-feed')).toHaveText('الرئيسية');
  await expect(page.getByTestId('error-message')).toHaveText('تعذر الاتصال بالشبكة. تحقق من اتصالك وحاول مرة أخرى.');

  // اختيار کوردی: فوري بلا Reload، RTL، والحروف الكردية ظاهرة.
  await page.locator('[data-lang="ckb"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ckb');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('current-language')).toHaveText('ckb');
  await expect(page.getByTestId('nav-feed')).toHaveText('سەرەکی');
  await expect(page.getByTestId('language-title')).toHaveText('زمان');
  await expect(page.getByTestId('font-note')).toContainText('24');
  expect(await page.evaluate(() => window.localStorage.getItem('aani-language'))).toBe('ckb');

  // إعادة التحميل: الكردية تبقى.
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ckb');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('nav-feed')).toHaveText('سەرەکی');

  // النصوص الطويلة لا تخرج عن الشاشة.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  // الإنجليزية LTR.
  await page.locator('[data-lang="en"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByTestId('nav-feed')).toHaveText('Home');

  // العودة إلى العربية RTL.
  await page.locator('[data-lang="ar"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('nav-feed')).toHaveText('الرئيسية');
});
