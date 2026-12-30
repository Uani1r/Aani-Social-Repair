import { expect, test, type Page } from '@playwright/test';

import { waitForWelcomeToPass } from './welcomeWait';

// ============================================================================
// اختبارات اللغة على التطبيق الحقيقي (لا صفحة harness):
// يُركَّب App الحقيقي مع جلسته الوهمية (app-runtime-test.html عبر /feed?auth=user)
// وتُبدَّل اللغة من شاشة الإعدادات الفعلية (الملف الشخصي ← الإعدادات ← اللغة):
// العربية افتراضية RTL ثم کوردی فوراً بلا إعادة تحميل ثم تبقى بعد إعادة التحميل،
// ثم English فتصبح LTR، ثم العودة إلى العربية. ويُchecked التنقل بين الصفحات
// والنصوص الطويلة بالحروف الكردية بلا خروج عن الشاشة. لا شبكة ولا سر.
// ============================================================================

const PROFILE_MORE_LABEL = 'المزيد من خيارات الملف الشخصي';

/*
 * هذه الاختبارات لا تبدّل الجلسة، فلا تحتاج شريط أدوات الاختبار المثبّت في
 * الزاوية العليا (app-runtime-controls)؛ إخفاؤه يمنعه من الاعتراض على زر إغلاق
 * الإعدادات في التطبيق الحقيقي، بلا force click وبلا تغيير في التطبيق نفسه.
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __aaniHideSessionControls?: boolean }).__aaniHideSessionControls = true;
  });
});

async function waitForAppReady(page: Page): Promise<void> {
  await waitForWelcomeToPass(page);
  await page.locator('main.main-content').waitFor({ state: 'visible', timeout: 30_000 });
}

/** يفتح شاشة الإعدادات من الملف الشخصي ثم شاشة اللغة. */
async function openLanguageScreen(page: Page, languageRowLabel: string): Promise<void> {
  await page.locator('nav.mobile-nav a').last().click();
  await page.getByRole('button', { name: PROFILE_MORE_LABEL }).click({ timeout: 20_000 });
  await page.getByRole('button', { name: languageRowLabel, exact: true }).click();
  await expect(page.getByRole('radiogroup')).toBeVisible();
}

async function closeSettingsOverlay(page: Page): Promise<void> {
  const close = page.getByRole('button', { name: /^(إغلاق الإعدادات|داخستنی ڕێکخستنەکان|Close settings)$/ });
  if (await close.count()) await close.first().click();
}

test('التطبيق الحقيقي: العربية ثم کوردی ثم English والعودة مع بقاء الاختيار بعد إعادة التحميل', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(`${error.name}: ${error.message}`));

  await page.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
  await waitForAppReady(page);

  // 1) العربية هي الافتراضية: lang=ar وdir=rtl وشريط التنقل عربي.
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('nav.mobile-nav')).toContainText('الرئيسية');

  // 2) تبديل إلى کوردی من شاشة الإعدادات الحقيقية: فوري وبلا إعادة تحميل.
  await page.evaluate(() => { (window as unknown as { __aaniNoReload?: boolean }).__aaniNoReload = true; });
  await openLanguageScreen(page, 'اللغة');
  await page.getByRole('radio', { name: /کوردی/ }).click();

  await expect(page.locator('html')).toHaveAttribute('lang', 'ckb');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  expect(await page.evaluate(() => (window as unknown as { __aaniNoReload?: boolean }).__aaniNoReload)).toBe(true);
  expect(await page.evaluate(() => window.localStorage.getItem('aani-language'))).toBe('ckb');

  // شاشة الإعدادات نفسها صارت كردية (عنوان «اللغة» صار «زمان»).
  await expect(page.getByRole('radiogroup')).toHaveAttribute('aria-label', 'زمان');
  await closeSettingsOverlay(page);

  // 3) التنقل بين الصفحات بالكردية: الرئيسية ثم البحث (بعنوانه ونصّه الكردي).
  await expect(page.locator('nav.mobile-nav')).toContainText('سەرەکی');
  await page.locator('nav.mobile-nav a').nth(2).click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole('heading', { name: 'گەڕان', level: 1 })).toBeVisible();
  const searchInput = page.getByRole('textbox').first();
  await expect(searchInput).toHaveAttribute('placeholder', 'گەڕان بۆ ناو یان ناوی بەکارهێنەر...');

  // النصوص الكردية الطويلة لا تخرج عن الشاشة.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  // 4) إعادة التحميل: الكردية تبقى. تُعاد تحميل الصفحة كاملةً من عنوان يحمل
  // جلسة الاختبار (?auth=user)؛ عنوان /search بعد التنقل لا يحملها فيظهر باب
  // الدخول بدل التطبيق، وهذا لا علاقة له باللغة.
  await page.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
  await waitForAppReady(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ckb');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('nav.mobile-nav')).toContainText('سەرەکی');

  // 5) English: اتجاه LTR ونصوص إنجليزية.
  await openLanguageScreen(page, 'زمان');
  await page.getByRole('radio', { name: /English/ }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  expect(await page.evaluate(() => window.localStorage.getItem('aani-language'))).toBe('en');
  await closeSettingsOverlay(page);
  await expect(page.locator('nav.mobile-nav')).toContainText('Home');

  // 6) العودة إلى العربية.
  await openLanguageScreen(page, 'Language');
  await page.getByRole('radio', { name: /العربية/ }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  expect(await page.evaluate(() => window.localStorage.getItem('aani-language'))).toBe('ar');
  await closeSettingsOverlay(page);
  await expect(page.locator('nav.mobile-nav')).toContainText('الرئيسية');

  expect(pageErrors).toEqual([]);
});

test('التطبيق الحقيقي: بيانات المستخدم (الاسم واسم المستخدم) لا تُترجم في الواجهة', async ({ page }) => {
  await page.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
  await waitForAppReady(page);

  // الاسم المعروض في شريط التنقل العلوي أو الملف يأتي من الحساب الوهمي كما هو.
  const before = await page.locator('body').innerText();
  const username = before.match(/@[A-Za-z0-9_.]+/)?.[0] ?? '';

  await openLanguageScreen(page, 'اللغة');
  await page.getByRole('radio', { name: /کوردی/ }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ckb');
  await closeSettingsOverlay(page);

  if (username) {
    // اسم المستخدم اللاتيني يبقى كما هو بعد تبديل اللغة (محتوى مستخدم لا يُترجم).
    await page.locator('nav.mobile-nav a').last().click();
    await expect(page.locator('body')).toContainText(username);
  }
});
