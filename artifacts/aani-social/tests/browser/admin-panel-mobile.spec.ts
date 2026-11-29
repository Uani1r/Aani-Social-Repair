import { expect, test, type Page } from '@playwright/test';

// لوحة الإدارة على الهاتف: يُشغَّل اختبار الواجهة على صفحة harness حقيقية
// (ConsoleShell + ConsoleSheet/ConsoleModal الحقيقية + ShellBottomNav الحقيقي)
// بعميل Supabase محقون، فلا شبكة ولا مشروع Supabase. يحاكي الاختبار مناطق أمان
// iOS عبر متغيّرات CSS التي يستخدمها الهيكل والنوافذ.

const NAV = '.mobile-nav';
const CLOSE = '[data-testid="console-close"]';
const BACK = '[data-testid="console-back"]';
const SHEET = '[data-testid="console-sheet"]';
const SHEET_BODY = '[data-testid="console-sheet-body"]';
const SHEET_OVERLAY = '[data-testid="console-sheet-overlay"]';
const LOCATION = '[data-testid="location"]';
const MENU_OPEN = '[data-testid="account-options-open"]';
const MENU_ITEM = '[data-testid^="account-menu-"]';
const SECTION_ACCOUNTS = '[data-testid="console-section-accounts"]';
const SECTION_APPEALS = '[data-testid="console-section-appeals"]';

const MENU_ORDER = [
  'account-menu-suspend',
  'account-menu-verify',
  'account-menu-details',
  'account-menu-delete',
];

/** يفتح صفحة الاختبار ويضمن أنها على مسار اللوحة الحقيقي. */
async function openPanel(page: Page, query = ''): Promise<void> {
  await page.goto(`/admin-panel-test.html${query}`);
  await expect(page.locator(CLOSE)).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/panel$/);
}

/** يفتح قسم الحسابات ثم قائمة ⋯ للصف الأول. */
async function openAccountMenu(page: Page): Promise<void> {
  await page.locator(SECTION_ACCOUNTS).click();
  await expect(page.locator(BACK)).toBeVisible();
  await page.locator(MENU_OPEN).click();
  await expect(page.locator(SHEET)).toBeVisible();
}

for (const viewport of [
  { width: 390, height: 844, name: '390×844' },
  { width: 428, height: 926, name: '428×926' },
]) {
  test.describe(`هاتف ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('لا يظهر شريط التنقل السفلي في لوحة الإدارة', async ({ page }) => {
      await openPanel(page);
      await expect(page.locator(NAV)).toHaveCount(0);
      // تحكّم: نفس الصفحة خارج اللوحة تعرض الشريط.
      await page.goto('/admin-panel-test.html?path=/feed');
      await expect(page.locator(NAV)).toHaveCount(1);
    });

    test('زر الإغلاق في القائمة وفي القسم الفرعي، وزر الرجوع في القسم وحده', async ({ page }) => {
      await openPanel(page);
      await expect(page.locator(CLOSE)).toBeVisible();
      await expect(page.locator(BACK)).toHaveCount(0);

      // X أعلى اليسار في القائمة (النصف الأيسر من الشاشة).
      const closeBox = await page.locator(CLOSE).boundingBox();
      expect(closeBox).not.toBeNull();
      expect(closeBox!.x).toBeLessThan(viewport.width / 2);
      expect(closeBox!.y).toBeLessThan(120);

      await page.locator(SECTION_ACCOUNTS).click();
      await expect(page.locator(BACK)).toBeVisible();
      await expect(page.locator(CLOSE)).toBeVisible();

      const backBox = await page.locator(BACK).boundingBox();
      const closeInSection = await page.locator(CLOSE).boundingBox();
      expect(backBox).not.toBeNull();
      expect(closeInSection).not.toBeNull();
      // رجوع أعلى اليمين، إغلاق أعلى اليسار، وفي الصف نفسه.
      expect(backBox!.x).toBeGreaterThan(closeInSection!.x);
      expect(Math.abs(backBox!.y - closeInSection!.y)).toBeLessThan(12);
    });

    test('زر الإغلاق يعيد إلى /profile', async ({ page }) => {
      await openPanel(page);
      await page.locator(CLOSE).click();
      await expect(page.locator(LOCATION)).toHaveAttribute('data-location', '/profile');
    });

    test('زر الإغلاق من قسم فرعي يعيد إلى /profile أيضاً', async ({ page }) => {
      await openPanel(page);
      await page.locator(SECTION_ACCOUNTS).click();
      await expect(page.locator(BACK)).toBeVisible();
      await page.locator(CLOSE).click();
      await expect(page.locator(LOCATION)).toHaveAttribute('data-location', '/profile');
    });

    test('زر الرجوع يعيد إلى قائمة الأقسام دون مغادرة اللوحة', async ({ page }) => {
      await openPanel(page);
      await page.locator(SECTION_ACCOUNTS).click();
      await expect(page.locator(BACK)).toBeVisible();
      await page.locator(BACK).click();
      await expect(page.locator(SECTION_ACCOUNTS)).toBeVisible();
      await expect(page.locator(BACK)).toHaveCount(0);
      await expect(page).toHaveURL(/\/admin\/panel$/);
      await expect(page.locator(LOCATION)).toHaveAttribute('data-location', '/admin/panel');
    });

    test('فتح الأقسام وإغلاقها لا يكرّر خطوات السجل', async ({ page }) => {
      await openPanel(page);
      const before = await page.evaluate(() => window.history.length);

      // كل فتح يضيف خطوة واحدة فقط.
      await page.locator(SECTION_ACCOUNTS).click();
      expect(await page.evaluate(() => window.history.length)).toBe(before + 1);

      // الرجوع يستهلك الخطوة: لا يزيد الطول ولا ينقص.
      await page.locator(BACK).click();
      await expect(page.locator(SECTION_ACCOUNTS)).toBeVisible();
      // انتظار اكتمال رجوع المتصفح نفسه (نهاية الخطوة) قبل الفتح التالي.
      await expect.poll(async () => page.evaluate(() => window.history.state)).toBeNull();
      expect(await page.evaluate(() => window.history.length)).toBe(before + 1);

      await page.locator(SECTION_APPEALS).click();
      expect(await page.evaluate(() => window.history.length)).toBe(before + 2);
      await page.locator(BACK).click();
      await expect(page.locator(SECTION_APPEALS)).toBeVisible();
      expect(await page.evaluate(() => window.history.length)).toBe(before + 2);

      await expect(page).toHaveURL(/\/admin\/panel$/);
      await expect(page.locator(LOCATION)).toHaveAttribute('data-location', '/admin/panel');
    });

    test('زر الرجوع في المتصفح/الهاتف يعيد إلى القائمة ويبقي اللوحة', async ({ page }) => {
      await openPanel(page);
      await page.locator(SECTION_ACCOUNTS).click();
      await expect(page.locator(BACK)).toBeVisible();
      await page.goBack();
      await expect(page.locator(SECTION_ACCOUNTS)).toBeVisible();
      await expect(page.locator(BACK)).toHaveCount(0);
      await expect(page).toHaveURL(/\/admin\/panel$/);
    });

    test('ورقة الخيارات تُعرض كاملة في بوابة إلى body', async ({ page }) => {
      await openPanel(page);
      await openAccountMenu(page);

      // البوابة: الورقة خارج شجرة حاويات الصفحة (body ← portal ← overlay).
      const portalParentIsBody = await page
        .locator(SHEET_OVERLAY)
        .evaluate((el) => el.parentElement?.parentElement === document.body);
      expect(portalParentIsBody).toBe(true);

      const zIndex = await page
        .locator(SHEET_OVERLAY)
        .evaluate((el) => Number(getComputedStyle(el.parentElement as HTMLElement).zIndex));
      expect(zIndex).toBeGreaterThan(1000);

      const sheetBox = await page.locator(SHEET).boundingBox();
      expect(sheetBox).not.toBeNull();
      // الورقة داخل الشاشة أفقياً وعمودياً (لا تتجاوز الارتفاع الفعلي).
      expect(sheetBox!.x).toBeGreaterThanOrEqual(0);
      expect(sheetBox!.x + sheetBox!.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(sheetBox!.y + sheetBox!.height).toBeLessThanOrEqual(viewport.height + 1);
      expect(sheetBox!.height).toBeLessThanOrEqual(viewport.height);
    });

    test('الخيارات الأربعة بهذا الترتيب، والتوثيق والحذف معطّلان بسبب واضح', async ({ page }) => {
      await openPanel(page);
      await openAccountMenu(page);

      const ids = await page
        .locator(MENU_ITEM)
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')));
      expect(ids).toEqual(MENU_ORDER);

      const labels = await page
        .locator('[data-testid^="account-label-"]')
        .evaluateAll((nodes) => nodes.map((node) => (node.textContent ?? '').trim()));
      expect(labels).toEqual([
        'تعطيل الحساب',
        'توثيق الحساب',
        'عرض بيانات المستخدم',
        'حذف الحساب نهائياً',
      ]);

      await expect(page.locator('[data-testid="account-menu-verify"]')).toBeDisabled();
      await expect(page.locator('[data-testid="account-menu-delete"]')).toBeDisabled();
      await expect(page.locator('[data-testid="account-menu-suspend"]')).toBeEnabled();
      await expect(page.locator('[data-testid="account-menu-details"]')).toBeEnabled();

      // سبب التعطيل ظاهر تحت كل خيار معطّل، ولا يُخفى.
      await expect(page.locator('[data-testid="account-menu-verify"]')).toContainText('لا يوجد عمود توثيق');
      await expect(page.locator('[data-testid="account-menu-delete"]')).toContainText('لا توجد سياسة احتفاظ');
    });

    test('الإغلاق بالنقر خارج النافذة وبزر X وبـEscape', async ({ page }) => {
      await openPanel(page);

      // النقر داخل الورقة لا يغلقها.
      await openAccountMenu(page);
      await page.locator(SHEET).locator('h2').click();
      await expect(page.locator(SHEET)).toBeVisible();

      // النقر خارج الورقة (أعلى الشاشة) يغلقها.
      await page.mouse.click(Math.round(viewport.width / 2), 12);
      await expect(page.locator(SHEET)).toHaveCount(0);

      // زر X داخل الورقة يغلقها.
      await openAccountMenu(page);
      await page.locator(SHEET).locator('button[aria-label="إغلاق"]').click();
      await expect(page.locator(SHEET)).toHaveCount(0);

      // Escape يغلقها.
      await openAccountMenu(page);
      await page.keyboard.press('Escape');
      await expect(page.locator(SHEET)).toHaveCount(0);
    });

    test('مناطق أمان iOS: الورقة تحترم المسافة السفلية والعلوية', async ({ page }) => {
      await openPanel(page);
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--aani-admin-safe-top', '47px');
        document.documentElement.style.setProperty('--aani-admin-safe-bottom', '34px');
      });
      await openAccountMenu(page);

      const paddingBottom = await page
        .locator(SHEET)
        .evaluate((el) => Number.parseFloat(getComputedStyle(el).paddingBottom));
      expect(paddingBottom).toBeGreaterThanOrEqual(34);

      const sheetBox = await page.locator(SHEET).boundingBox();
      expect(sheetBox).not.toBeNull();
      expect(sheetBox!.y).toBeGreaterThanOrEqual(47 - 1);
    });
  });
}

// شاشة قصيرة: جسم النافذة يُمرَّر حتى آخر خيار مع بقاء العنوان وزر الإغلاق ظاهرين.
test.describe('شاشة قصيرة 390×480', () => {
  test.use({ viewport: { width: 390, height: 480 } });

  test('يمكن تمرير محتوى النافذة حتى آخر خيار', async ({ page }) => {
    await openPanel(page);
    await openAccountMenu(page);

    const metrics = await page.locator(SHEET_BODY).evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

    const titleBefore = await page.locator('[data-testid="console-sheet"] h2').boundingBox();
    await page.locator('[data-testid="account-menu-delete"]').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-testid="account-menu-delete"]')).toBeInViewport();

    const titleAfter = await page.locator('[data-testid="console-sheet"] h2').boundingBox();
    expect(titleBefore).not.toBeNull();
    expect(titleAfter).not.toBeNull();
    // العنوان ثابت فوق الجسم أثناء التمرير.
    expect(Math.abs(titleBefore!.y - titleAfter!.y)).toBeLessThan(1);
    await expect(page.locator(SHEET).locator('button[aria-label="إغلاق"]')).toBeVisible();
  });
});

// سطح المكتب: نفس النافذة تعمل بعرض كبير.
test.describe('سطح المكتب 1280×800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('النافذة تظهر والخيارات مرتبة', async ({ page }) => {
    await openPanel(page);
    await expect(page.locator(NAV)).toHaveCount(0);
    await openAccountMenu(page);
    const ids = await page
      .locator(MENU_ITEM)
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')));
    expect(ids).toEqual(MENU_ORDER);
    const sheetBox = await page.locator(SHEET).boundingBox();
    expect(sheetBox).not.toBeNull();
    expect(sheetBox!.width).toBeLessThanOrEqual(720);
  });
});
