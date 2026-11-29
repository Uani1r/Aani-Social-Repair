import { expect, test, type Locator, type Page } from '@playwright/test';

// لوحة الإدارة على الهاتف: يُشغَّل اختبار الواجهة على صفحة harness حقيقية
// (ConsoleShell + ConsoleSheet/ConsoleModal الحقيقية + ShellBottomNav الحقيقي)
// بعميل Supabase محقون، فلا شبكة ولا مشروع Supabase. يحاكي الاختبار مناطق أمان
// iOS عبر متغيّرات CSS التي يستخدمها الهيكل والنوافذ.
//
// الحركة معطّلة (prefers-reduced-motion: reduce) حتى تُقاس الورقة في مكانها
// النهائي لا أثناء انزلاقها، وحتى لا يتحرك ما يُفترض أن يبقى ثابتاً.

test.use({ reducedMotion: 'reduce' });

const NAV = '.mobile-nav';
const CLOSE = '[data-testid="console-close"]';
const BACK = '[data-testid="console-back"]';
const SHEET = '[data-testid="console-sheet"]';
const SHEET_BODY = '[data-testid="console-sheet-body"]';
const SHEET_OVERLAY = '[data-testid="console-sheet-overlay"]';
const SHEET_CLOSE = 'button[aria-label="إغلاق"]';
const SHEET_TITLE = '[data-testid="console-sheet"] h2';
const LOCATION = '[data-testid="location"]';
const MENU_OPEN = '[data-testid="account-options-open"]';
const MENU_ITEM = '[data-testid^="account-menu-"]';
const MENU_DELETE = '[data-testid="account-menu-delete"]';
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

/** ينتظر انتهاء أي حركة على العنصر قبل قياسه (الورقة تنزلق من الأسفل). */
async function settled(target: Locator): Promise<void> {
  await target.evaluate(async (el) => {
    const animations = el.getAnimations();
    await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)));
  });
}

/** يفتح قسماً من قائمة الأقسام. */
async function enterSection(page: Page, testId: string): Promise<void> {
  await page.locator(testId).click();
  await expect(page.locator(BACK)).toBeVisible();
}

/** يفتح قائمة ⋯ للصف الأول؛ يعمل داخل القسم نفسه بعد إغلاق الورقة. */
async function openMenu(page: Page): Promise<void> {
  await page.locator(MENU_OPEN).click();
  await expect(page.locator(SHEET)).toBeVisible();
  await settled(page.locator(SHEET));
}

/** يدخل قسم الحسابات ثم يفتح قائمة ⋯ من قائمة الأقسام. */
async function openAccountMenu(page: Page): Promise<void> {
  await enterSection(page, SECTION_ACCOUNTS);
  await openMenu(page);
}

/** ينتظر اكتمال خطوة رجوع المتصفح نفسها: لا حالة قسم، والقائمة معروضة. */
async function waitBackSettled(page: Page): Promise<void> {
  await expect.poll(async () => page.evaluate(() => window.history.state)).toBeNull();
  await expect(page.locator(BACK)).toHaveCount(0);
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

    test('فتح القسم يضيف خطوة سجل واحدة والرجوع يستهلكها', async ({ page }) => {
      await openPanel(page);
      const before = await page.evaluate(() => window.history.length);

      await enterSection(page, SECTION_ACCOUNTS);
      expect(await page.evaluate(() => window.history.length)).toBe(before + 1);

      await page.locator(BACK).click();
      await waitBackSettled(page);
      // الرجوع يستهلك الخطوة: الطول لا يزيد ولا ينقص.
      expect(await page.evaluate(() => window.history.length)).toBe(before + 1);

      await expect(page).toHaveURL(/\/admin\/panel$/);
      await expect(page.locator(LOCATION)).toHaveAttribute('data-location', '/admin/panel');
    });

    test('إعادة فتح الأقسام بعد الرجوع لا تكدّس خطوات سجل', async ({ page }) => {
      await openPanel(page);
      const before = await page.evaluate(() => window.history.length);

      // فتح/رجوع متكرّر: كل فتح يستبدل الخطوة الأمامية بدل تكديس خطوة جديدة،
      // والطول يبقى قبل+1 بعد كل دورة.
      for (const section of [SECTION_ACCOUNTS, SECTION_ACCOUNTS, SECTION_APPEALS]) {
        await enterSection(page, section);
        expect(await page.evaluate(() => window.history.length)).toBe(before + 1);
        await page.locator(BACK).click();
        await waitBackSettled(page);
        expect(await page.evaluate(() => window.history.length)).toBe(before + 1);
      }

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

    test('الورقة تُركَّب في بوابة إلى body فوق كل عناصر التطبيق', async ({ page }) => {
      await openPanel(page);
      await openAccountMenu(page);

      const portal = await page.locator(SHEET_OVERLAY).evaluate((el) => {
        const container = el.parentElement as HTMLElement | null;
        return {
          mountedUnderBody: container?.parentElement === document.body,
          insideAppRoot: el.closest('#root') !== null,
          zIndex: container ? Number(getComputedStyle(container).zIndex) : 0,
        };
      });
      expect(portal.mountedUnderBody, 'الورقة تُركَّب تحت body مباشرة').toBe(true);
      expect(portal.insideAppRoot, 'الورقة خارج شجرة التطبيق فلا تقصّها حاوية').toBe(false);
      expect(portal.zIndex, 'طبقة الورقة أعلى من كل العناصر العائمة').toBeGreaterThan(1000);
    });

    test('الورقة لا تتجاوز الشاشة أفقياً ولا عمودياً', async ({ page }) => {
      await openPanel(page);
      await openAccountMenu(page);

      const sheetBox = await page.locator(SHEET).boundingBox();
      expect(sheetBox).not.toBeNull();
      expect(sheetBox!.x, 'لا تخرج من الحافة اليمنى أو اليسرى').toBeGreaterThanOrEqual(0);
      expect(sheetBox!.x + sheetBox!.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(sheetBox!.y, 'لا تخرج من أعلى الشاشة').toBeGreaterThanOrEqual(0);
      expect(sheetBox!.y + sheetBox!.height).toBeLessThanOrEqual(viewport.height + 1);

      // المحتوى كله ظاهر على هذا الارتفاع: لا حاجة لتمرير.
      const body = await page.locator(SHEET_BODY).evaluate((el) => ({
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      }));
      expect(body.scrollHeight, 'الخيارات الأربعة ظاهرة بلا تمرير').toBeLessThanOrEqual(
        body.clientHeight + 1,
      );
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

    test('النقر داخل الورقة لا يغلقها', async ({ page }) => {
      await openPanel(page);
      await openAccountMenu(page);
      await page.locator(SHEET_TITLE).click();
      await expect(page.locator(SHEET)).toBeVisible();
    });

    test('النقر خارج الورقة يغلقها', async ({ page }) => {
      await openPanel(page);
      await openAccountMenu(page);
      // أعلى الشاشة: فوق الورقة وخارجها تماماً.
      await page.mouse.click(Math.round(viewport.width / 2), 12);
      await expect(page.locator(SHEET)).toHaveCount(0);
    });

    test('زر X داخل الورقة يغلقها', async ({ page }) => {
      await openPanel(page);
      await openAccountMenu(page);
      await page.locator(SHEET).locator(SHEET_CLOSE).click();
      await expect(page.locator(SHEET)).toHaveCount(0);
    });

    test('Escape يغلق الورقة', async ({ page }) => {
      await openPanel(page);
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
test.describe('شاشة قصيرة 390×280', () => {
  test.use({ viewport: { width: 390, height: 280 } });

  test('يمكن تمرير محتوى النافذة حتى آخر خيار', async ({ page }) => {
    await openPanel(page);
    await openAccountMenu(page);

    const metrics = await page.locator(SHEET_BODY).evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    expect(metrics.scrollHeight, 'جسم الورقة أطول من ارتفاعه فيُمرَّر').toBeGreaterThan(
      metrics.clientHeight,
    );

    const titleBefore = await page.locator(SHEET_TITLE).boundingBox();
    const closeBefore = await page.locator(SHEET).locator(SHEET_CLOSE).boundingBox();
    expect(titleBefore).not.toBeNull();
    expect(closeBefore).not.toBeNull();

    await page.locator(MENU_DELETE).scrollIntoViewIfNeeded();
    await expect(page.locator(MENU_DELETE)).toBeInViewport();

    const titleAfter = await page.locator(SHEET_TITLE).boundingBox();
    const closeAfter = await page.locator(SHEET).locator(SHEET_CLOSE).boundingBox();
    expect(titleAfter).not.toBeNull();
    expect(closeAfter).not.toBeNull();
    // العنوان وزر الإغلاق خارج الجسم المُمرَّر، فلا يتحركان مع التمرير.
    expect(Math.abs(titleBefore!.y - titleAfter!.y), 'العنوان ثابت').toBeLessThan(1);
    expect(Math.abs(closeBefore!.y - closeAfter!.y), 'زر الإغلاق ثابت').toBeLessThan(1);
    await expect(page.locator(SHEET).locator(SHEET_CLOSE)).toBeVisible();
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
