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

const CONFIRM = '[data-testid="console-confirm"]';
const CONFIRM_MESSAGE = '[data-testid="confirm-message"]';
const CONFIRM_ERROR = '[data-testid="confirm-error"]';
const CONFIRM_ACCEPT = '[data-testid="confirm-accept"]';
const CONFIRM_CANCEL = '[data-testid="confirm-cancel"]';
const VERIFIED_BADGE = '[data-testid="verified-badge"]';
const ACCOUNT_ROW_ID = 'a0000000-0000-4000-8000-000000000004';

type FixtureCall = { name: string; params: Record<string, unknown> };

/** كل نداء RPC أرسله العميل المحقون في الصفحة (اسم + وسائط). */
async function readRpcCalls(page: Page): Promise<FixtureCall[]> {
  return page.evaluate(() => {
    const source = (window as unknown as { __aaniRpcCalls?: Array<{ name: string; params: Record<string, unknown> }> })
      .__aaniRpcCalls ?? [];
    return source.map((call) => ({ name: call.name, params: call.params }));
  });
}

const isVerificationCall = (call: FixtureCall): boolean =>
  call.name === 'aani_admin_verify_user' || call.name === 'aani_admin_unverify_user';

/** ألوان عنصر كما تُحسب فعلياً (خلفية ونص وحد). */
async function computedColors(
  page: Page,
  selector: string,
): Promise<{ background: string; color: string; borderTop: string }> {
  return page.locator(selector).evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      background: style.backgroundColor,
      color: style.color,
      borderTop: style.borderTopColor,
    };
  });
}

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

    test('الخيارات الأربعة بهذا الترتيب وكلها مفعّلة', async ({ page }) => {
      await openPanel(page);
      await openAccountMenu(page);

      const ids = await page
        .locator(MENU_ITEM)
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')));
      expect(ids).toEqual(MENU_ORDER);

      const labels = await page
        .locator('[data-testid^="account-label-"]')
        .evaluateAll((nodes) => nodes.map((node) => (node.textContent ?? '').trim()));
      // الحساب في الـharness غير موثّق، فيظهر مسمّى التوثيق لا إلغاءه.
      expect(labels).toEqual([
        'تعطيل الحساب',
        'توثيق الحساب',
        'عرض بيانات المستخدم',
        'حذف الحساب نهائياً',
      ]);

      // كل خيار مفعّل ويفتح نافذته الخادمية، ولا سبب تعطيل ظاهر.
      for (const id of MENU_ORDER) {
        await expect(page.locator(`[data-testid="${id}"]`)).toBeEnabled();
      }
      await expect(page.locator('.aani-console-sheet__hint')).toHaveCount(0);
    });

    test('نافذة التوثيق تأكيد صغير بلا سبب وبزرّين فقط', async ({ page }) => {
      await openPanel(page);
      await openAccountMenu(page);
      await page.locator('[data-testid="account-menu-verify"]').click();

      const dialog = page.locator(CONFIRM);
      await expect(dialog).toBeVisible();
      await expect(page.locator(CONFIRM_MESSAGE)).toHaveText('هل تريد توثيق هذا الحساب؟');
      // لا شاشة كاملة، ولا حقل سبب، ولا منطقة كتابة.
      await expect(page.locator('[data-testid="console-modal"]')).toHaveCount(0);
      await expect(dialog.locator('textarea, input')).toHaveCount(0);
      await expect(dialog).not.toContainText('السبب');

      // زرّان فقط: تأكيد وإلغاء.
      await expect(dialog.locator('button')).toHaveCount(2);
      await expect(page.locator(CONFIRM_ACCEPT)).toHaveText('تأكيد التوثيق');
      await expect(page.locator(CONFIRM_CANCEL)).toHaveText('إلغاء');
    });

    test('الإلغاء يغلق بلا نداء، والتأكيد يرسل السبب الافتراضي ويُظهر الشارة', async ({ page }) => {
      await openPanel(page);
      await enterSection(page, SECTION_ACCOUNTS);
      await expect(page.locator(VERIFIED_BADGE)).toHaveCount(0);

      // إلغاء: لا نداء توثيق، ولا شارة.
      await openMenu(page);
      await page.locator('[data-testid="account-menu-verify"]').click();
      await page.locator(CONFIRM_CANCEL).click();
      await expect(page.locator(CONFIRM)).toHaveCount(0);
      expect((await readRpcCalls(page)).filter(isVerificationCall)).toEqual([]);
      await expect(page.locator(VERIFIED_BADGE)).toHaveCount(0);

      // تأكيد: نداء واحد بالسبب الثابت 'قرار إداري'، ثم شارة واحدة.
      await openMenu(page);
      await expect(page.locator('[data-testid="account-label-verify"]')).toHaveText('توثيق الحساب');
      await page.locator('[data-testid="account-menu-verify"]').click();
      await expect(page.locator(CONFIRM_ACCEPT)).toHaveText('تأكيد التوثيق');
      await page.locator(CONFIRM_ACCEPT).click();

      await expect(page.locator(VERIFIED_BADGE)).toHaveCount(1);
      const calls = (await readRpcCalls(page)).filter(isVerificationCall);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toEqual({
        name: 'aani_admin_verify_user',
        params: { p_user_id: ACCOUNT_ROW_ID, p_reason: 'قرار إداري' },
      });
    });

    test('إلغاء التوثيق يزيل الشارة ويرسل السبب الافتراضي', async ({ page }) => {
      await openPanel(page, '?verified=1');
      await enterSection(page, SECTION_ACCOUNTS);
      await expect(page.locator(VERIFIED_BADGE)).toHaveCount(1);

      await openMenu(page);
      await page.locator('[data-testid="account-menu-verify"]').click();
      await expect(page.locator(CONFIRM_MESSAGE)).toHaveText('هل تريد إلغاء توثيق هذا الحساب؟');
      await expect(page.locator(CONFIRM_ACCEPT)).toHaveText('تأكيد إلغاء التوثيق');
      await page.locator(CONFIRM_ACCEPT).click();

      await expect(page.locator(VERIFIED_BADGE)).toHaveCount(0);
      const calls = (await readRpcCalls(page)).filter(isVerificationCall);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toEqual({
        name: 'aani_admin_unverify_user',
        params: { p_user_id: ACCOUNT_ROW_ID, p_reason: 'قرار إداري' },
      });
    });

    test('فشل الخادم يبقي النافذة مفتوحة ويعرض رسالة مفهومة', async ({ page }) => {
      await openPanel(page, '?verify-fail=1');
      await enterSection(page, SECTION_ACCOUNTS);
      await openMenu(page);
      await page.locator('[data-testid="account-menu-verify"]').click();
      await page.locator(CONFIRM_ACCEPT).click();

      await expect(page.locator(CONFIRM)).toBeVisible();
      await expect(page.locator(CONFIRM_ERROR)).toBeVisible();
      await expect(page.locator(CONFIRM_ERROR)).toContainText('تعذّر');
      await expect(page.locator(VERIFIED_BADGE)).toHaveCount(0);
    });

    test('النقر المزدوج على التأكيد لا ينتج عمليتين', async ({ page }) => {
      await openPanel(page);
      await enterSection(page, SECTION_ACCOUNTS);
      await openMenu(page);
      await page.locator('[data-testid="account-menu-verify"]').click();

      // نقرتان في نفس الدورة: حماية in-flight تمنع النداء الثاني.
      await page.locator(CONFIRM_ACCEPT).evaluate((el) => {
        (el as HTMLButtonElement).click();
        (el as HTMLButtonElement).click();
      });

      await expect(page.locator(VERIFIED_BADGE)).toHaveCount(1);
      expect((await readRpcCalls(page)).filter(isVerificationCall)).toHaveLength(1);
    });

    test('Escape يغلق نافذة التأكيد بلا تنفيذ', async ({ page }) => {
      await openPanel(page);
      await openAccountMenu(page);
      await page.locator('[data-testid="account-menu-verify"]').click();
      await expect(page.locator(CONFIRM)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator(CONFIRM)).toHaveCount(0);
      expect((await readRpcCalls(page)).filter(isVerificationCall)).toEqual([]);
    });

    test('نافذة الحذف تطلب عبارة التأكيد الحرفية قبل الإرسال', async ({ page }) => {
      await openPanel(page);
      await openAccountMenu(page);
      await page.locator('[data-testid="account-menu-delete"]').click();
      const modal = page.locator('[data-testid="console-modal"]');
      await expect(modal).toBeVisible();
      const confirm = modal.locator('button', { hasText: 'تأكيد الحذف النهائي' });
      await expect(confirm).toBeDisabled();
      await modal.locator('input').first().fill('DELETE_ACCOUNT');
      await expect(confirm).toBeEnabled();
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

    test('مناطق أمان iOS مطبّقة على الورقة بعد نقلها إلى body (getComputedStyle)', async ({ page }) => {
      await openPanel(page);
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--aani-admin-safe-top', '47px');
        document.documentElement.style.setProperty('--aani-admin-safe-bottom', '34px');
      });
      await openAccountMenu(page);

      const sheet = await page.locator(SHEET).evaluate((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return {
          outsideAppRoot: el.closest('#root') === null,
          safeTop: style.getPropertyValue('--aani-admin-safe-top').trim(),
          safeBottom: style.getPropertyValue('--aani-admin-safe-bottom').trim(),
          paddingBottom: Number.parseFloat(style.paddingBottom),
          maxHeight: Number.parseFloat(style.maxHeight),
          rawMaxHeight: style.maxHeight,
          top: rect.top,
        };
      });

      // الورقة بوابة إلى body: ليست داخل .aani-console-root، فالقيم تُقرأ منها مباشرة.
      expect(sheet.outsideAppRoot, 'الورقة في بوابة تحت body').toBe(true);
      // المتغيرات تصل فعلاً إلى عنصر الورقة، لا مجرد معرّفة في ملف CSS.
      expect(sheet.safeTop, '--aani-admin-safe-top يصل إلى الورقة').toBe('47px');
      expect(sheet.safeBottom, '--aani-admin-safe-bottom يصل إلى الورقة').toBe('34px');
      // padding-bottom = max(34px, 12px)
      expect(sheet.paddingBottom, 'المسافة السفلية من المنطقة الآمنة').toBeGreaterThanOrEqual(34);
      // max-height = 100dvh - max(47px, 12px)
      expect(sheet.maxHeight, `max-height المحسوب: ${sheet.rawMaxHeight}`).toBeCloseTo(
        viewport.height - 47,
        0,
      );
      expect(sheet.maxHeight, 'الورقة أقصر من الشاشة بمقدار المنطقة الآمنة').toBeLessThan(
        viewport.height,
      );
      expect(sheet.top, 'الورقة لا تدخل المنطقة الآمنة العليا').toBeGreaterThanOrEqual(47 - 1);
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

  test('مناطق الأمان 47/34 تحدد ارتفاع الورقة ومسافتها السفلية فعلياً', async ({ page }) => {
    await openPanel(page);
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--aani-admin-safe-top', '47px');
      document.documentElement.style.setProperty('--aani-admin-safe-bottom', '34px');
    });
    await openAccountMenu(page);

    const sheet = await page.locator(SHEET).evaluate((el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const body = el.querySelector('[data-testid="console-sheet-body"]') as HTMLElement | null;
      const bodyRect = body?.getBoundingClientRect() ?? null;
      return {
        height: rect.height,
        top: rect.top,
        bottom: rect.bottom,
        paddingBottom: Number.parseFloat(style.paddingBottom),
        // المسافة بين أسفل الجسم وأسفل الورقة (المسافة الآمنة + حدّ 1px).
        bodyGap: bodyRect ? rect.bottom - bodyRect.bottom : -1,
      };
    });

    // المحتوى أطول من المساحة، فالمقاس الظاهر هو max-height نفسه: 280 - 47.
    expect(sheet.height, 'ارتفاع الورقة = 100dvh - safe-top').toBeCloseTo(280 - 47, 0);
    expect(sheet.top, 'أعلى الورقة عند حد المنطقة الآمنة العليا').toBeCloseTo(47, 0);
    expect(sheet.bottom, 'الورقة تلتصق بأسفل الشاشة').toBeCloseTo(280, 0);
    // padding-bottom = max(34px, 12px) مطبّق على الورقة فعلاً.
    expect(sheet.paddingBottom, 'المسافة السفلية 34px').toBeCloseTo(34, 0);
    // الجسم يقف فوق المسافة السفلية (34px + الحدّ 1px) ولا يدخلها.
    expect(sheet.bodyGap, 'الجسم لا يدخل المنطقة الآمنة السفلية').toBeGreaterThanOrEqual(34);
    expect(sheet.bodyGap, 'الجسم لا يدخل المنطقة الآمنة السفلية').toBeLessThanOrEqual(35.5);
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


// شارة التوثيق في صف الحساب: من is_verified الحقيقي وحده.
test.describe('شارة التوثيق 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('لا شارة للحساب غير الموثّق، وشارة واحدة له مع «إلغاء توثيق الحساب»', async ({ page }) => {
    // is_verified = false: لا شارة، والمسمّى «توثيق الحساب».
    await openPanel(page);
    await enterSection(page, SECTION_ACCOUNTS);
    await expect(page.locator('[data-testid="verified-badge"]')).toHaveCount(0);
    await openMenu(page);
    await expect(page.locator('[data-testid="account-label-verify"]')).toHaveText('توثيق الحساب');

    // is_verified = true: شارة واحدة، والمسمّى «إلغاء توثيق الحساب».
    await page.goto('/admin-panel-test.html?verified=1');
    await expect(page.locator(CLOSE)).toBeVisible();
    await enterSection(page, SECTION_ACCOUNTS);
    await expect(page.locator('[data-testid="verified-badge"]')).toHaveCount(1);
    await openMenu(page);
    await expect(page.locator('[data-testid="account-label-verify"]')).toHaveText('إلغاء توثيق الحساب');
  });
});


// ألوان نافذة تأكيد التوثيق: أسود/أبيض فقط، وتُقرأ من computed styles
// على الهاتف وسطح المكتب (لا من نص CSS).
for (const viewport of [
  { width: 390, height: 844, name: '390×844' },
  { width: 1280, height: 800, name: '1280×800' },
]) {
  test.describe(`ألوان نافذة التأكيد ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('خلفية النافذة والنص والتأكيد والإلغاء بالهوية المطلوبة', async ({ page }) => {
      await openPanel(page);
      await openAccountMenu(page);
      await page.locator('[data-testid="account-menu-verify"]').click();
      await expect(page.locator(CONFIRM)).toBeVisible();

      const dialog = await computedColors(page, CONFIRM);
      expect(dialog.background, 'خلفية النافذة #0A0A0A').toBe('rgb(10, 10, 10)');
      expect(dialog.color, 'نص النافذة #FFFFFF').toBe('rgb(255, 255, 255)');
      expect(dialog.borderTop, 'حد النافذة #333333').toBe('rgb(51, 51, 51)');

      const accept = await computedColors(page, CONFIRM_ACCEPT);
      expect(accept.background, 'خلفية التأكيد #FFFFFF').toBe('rgb(255, 255, 255)');
      expect(accept.color, 'نص التأكيد #0A0A0A').toBe('rgb(10, 10, 10)');

      const cancel = await computedColors(page, CONFIRM_CANCEL);
      expect(cancel.background, 'خلفية الإلغاء #151515').toBe('rgb(21, 21, 21)');
      expect(cancel.color, 'نص الإلغاء #FFFFFF').toBe('rgb(255, 255, 255)');
      expect(cancel.borderTop, 'حد الإلغاء #333333').toBe('rgb(51, 51, 51)');
    });
  });
}



// ——— الطعون: أزرار القرار في نهاية محتوى مراجعة الطعن ———
const APPEAL_THREAD_ROW = '[data-testid="appeal-thread-row"]';
const APPEAL_DECISION = '[data-testid="appeal-decision-actions"]';
const APPEAL_ACCEPT = '[data-testid="appeal-accept"]';
const APPEAL_REJECT = '[data-testid="appeal-reject"]';
const APPEAL_NOTE = '[aria-label="ملاحظة القرار"]';
const APPEAL_COMPOSER = '.aani-console-composer';

/** يفتح قسم الطعون الحقيقي (عميل محقون) ومحادثة الطعن الوحيدة. */
async function openAppealThread(page: Page): Promise<void> {
  await page.goto('/admin-panel-test.html?dataset=appeals');
  await expect(page.locator(APPEAL_THREAD_ROW)).toBeVisible();
  await page.locator(APPEAL_THREAD_ROW).click();
  await expect(page.locator(APPEAL_DECISION)).toBeVisible();
}

test.describe('أزرار قرار الطعن 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('في نهاية المحتوى: القبول متاح والرفض بملاحظة، والقرار من الخادم', async ({ page }) => {
    await openAppealThread(page);

    // الموضع: كتلة القرار بعد محادثة الطعن ومربع الرد (أسفل المحتوى).
    const decisionBox = await page.locator(APPEAL_DECISION).boundingBox();
    const composerBox = await page.locator(APPEAL_COMPOSER).boundingBox();
    expect(decisionBox).not.toBeNull();
    expect(composerBox).not.toBeNull();
    expect(decisionBox!.y).toBeGreaterThan(composerBox!.y);

    await expect(page.locator(APPEAL_ACCEPT)).toBeEnabled();
    await expect(page.locator(APPEAL_REJECT)).toBeDisabled();

    await page.locator(APPEAL_NOTE).fill('مخالفة سياسة النشر');
    await expect(page.locator(APPEAL_REJECT)).toBeEnabled();
    await page.locator(APPEAL_REJECT).click();

    // القرار من الخادم: الصف يعيد «مرفوض»، والطعن محسوم فلا أزرار قرار جديدة.
    await expect(page.locator(APPEAL_THREAD_ROW)).toContainText('مرفوض');
    await expect(page.locator(APPEAL_DECISION)).toHaveCount(0);
  });
});



// ——— مرفقات الطعن: تحت الشرح، عرض الصورة داخل التطبيق، ولا رابط مُسرَّب ———
// الرفع والقراءة عبر RPC للمسؤول المخوّل، والرابط الموقّع قصير الصلاحية يُنشأ
// من التخزين المحقون (data URL) فلا شبكة. الاختبار يثبت أن الزر أسفل شرح
// الطعن، وأن الصورة تُفتح وتُغلق داخل التطبيق بلا تبويب جديد وبلا رابط معروض.
const EXPLANATION = '[data-testid="appeal-explanation"]';
const ATTACHMENT = '[data-testid="appeal-attachment-open"]';
const ATTACHMENT_ERROR = '[data-testid="appeal-attachment-error"]';
const VIEWER = '[data-testid="appeal-image-viewer"]';
const VIEWER_IMAGE = '[data-testid="appeal-image"]';
const VIEWER_CLOSE = '[data-testid="appeal-image-close"]';
const VIEWER_ZOOM_IN = '[data-testid="appeal-image-zoom-in"]';
const VIEWER_ZOOM_OUT = '[data-testid="appeal-image-zoom-out"]';

/** المسارات التي طُلب لها رابط موقّع (لا الرابط نفسه) من عميل التخزين المحقون. */
const signedPaths = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __aaniSignedUrls?: string[] }).__aaniSignedUrls ?? [],
  );

/** يفتح قسم الطعون الحقيقي ومحادثة الطعن الوحيدة. */
async function openAttachmentsThread(page: Page, query = ''): Promise<void> {
  await page.goto(`/admin-panel-test.html?dataset=appeals${query}`);
  await expect(page.locator(APPEAL_THREAD_ROW)).toBeVisible();
  await page.locator(APPEAL_THREAD_ROW).click();
  await expect(page.locator(APPEAL_DECISION)).toBeVisible();
}

test.describe('مرفقات الطعن 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('زر عرض الصورة تحت الشرح، ويُفتح ويُغلق بلا تبويب ولا رابط', async ({ page }) => {
    await openAttachmentsThread(page);

    // 1) الزر تحت شرح الطعن (السبب والملاحظات) وداخل محادثة الطعن.
    const explanation = await page.locator(EXPLANATION).boundingBox();
    const button = await page.locator(ATTACHMENT).first().boundingBox();
    expect(explanation).not.toBeNull();
    expect(button).not.toBeNull();
    expect(button!.y).toBeGreaterThan(explanation!.y + explanation!.height - 1);
    await expect(page.locator('.aani-console-chat').locator(ATTACHMENT).first()).toBeVisible();
    // 2) صورة ⇒ «عرض الصورة».
    await expect(page.locator(ATTACHMENT).first()).toHaveText('عرض الصورة');

    // 3) الفتح داخل التطبيق: لا تبويب جديد.
    let popupOpened = false;
    page.on('popup', () => {
      popupOpened = true;
    });
    const pagesBefore = page.context().pages().length;
    await page.locator(ATTACHMENT).first().click();
    await expect(page.locator(VIEWER)).toBeVisible();
    await expect(page.locator(VIEWER_IMAGE)).toBeVisible();
    expect(popupOpened).toBe(false);
    expect(page.context().pages().length).toBe(pagesBefore);

    // 5) الرابط الموقّع نفسه طُلب لمسار المرفق (لا رابط عام)، ولا يُعرض نصاً.
    expect(await signedPaths(page)).toEqual(['a0000000-0000-4000-8000-000000000001/photo.png']);
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('base64');
    expect(bodyText).not.toContain('appeal-attachments');
    expect(await page.locator('a[href*="appeal-attachments"]').count()).toBe(0);

    // تكبير ثم إغلاق بالزر.
    await expect(page.locator(VIEWER_ZOOM_OUT)).toBeDisabled();
    await page.locator(VIEWER_ZOOM_IN).click();
    await expect(page.locator(VIEWER_IMAGE)).toHaveAttribute('data-zoom', '1.5');
    await page.locator(VIEWER_CLOSE).click();
    await expect(page.locator(VIEWER)).toHaveCount(0);
  });

  test('إغلاق بـEscape، والمرفق الثاني مستند باسم «عرض المرفق»', async ({ page }) => {
    await openAttachmentsThread(page, '&attachments=multi');

    // 7) تعدد المرفقات: صورة ومستند، لكل واحد زرّه ونصّه.
    await expect(page.locator(ATTACHMENT)).toHaveCount(2);
    await expect(page.locator(ATTACHMENT).nth(0)).toHaveText('عرض الصورة');
    // 6) المستند يبقى بعرض مناسب باسم «عرض المرفق».
    await expect(page.locator(ATTACHMENT).nth(1)).toHaveText('عرض المرفق');

    await page.locator(ATTACHMENT).nth(0).click();
    await expect(page.locator(VIEWER)).toBeVisible();
    // 7) الإغلاق بـEscape كما بزر الإغلاق.
    await page.keyboard.press('Escape');
    await expect(page.locator(VIEWER)).toHaveCount(0);
  });

  test('حالة التجهيز أثناء إنشاء الرابط الموقّع', async ({ page }) => {
    await openAttachmentsThread(page, '&signed=slow');
    await page.locator(ATTACHMENT).first().click();

    // 7) حالة تحميل ظاهرة: الزر معطّل ونصّه يدل على التجهيز.
    await expect(page.locator(ATTACHMENT).first()).toHaveText('جارٍ تجهيز العرض…');
    await expect(page.locator(ATTACHMENT).first()).toBeDisabled();
    await expect(page.locator(VIEWER_IMAGE)).toBeVisible({ timeout: 10_000 });
  });

  test('فشل الرابط الموقّع: خطأ ظاهر ولا نافذة عرض ولا رابط', async ({ page }) => {
    await openAttachmentsThread(page, '&signed=fail');
    await page.locator(ATTACHMENT).first().click();

    await expect(page.locator(ATTACHMENT_ERROR)).toBeVisible();
    await expect(page.locator(ATTACHMENT_ERROR)).toContainText('تعذّر عرض المرفق');
    await expect(page.locator(VIEWER)).toHaveCount(0);
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('base64');
  });
});



// ——— البلاغات: أزرار القرار أسفل النافذة لا أعلاها ———
const REPORT_ROW = '.aani-console-rowlist li button';
const REPORT_MODAL_ACTIONS = '.aani-console-modal__actions';
const REPORT_ACTIONS = '[data-testid="report-decision-actions"]';
const REPORT_ACCEPT = '[data-testid="report-accept"]';
const REPORT_REJECT = '[data-testid="report-reject"]';

test.describe('قرار البلاغ 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('القرار أسفل النافذة بعد السبب، ويبقى معطّلاً بلا سبب مكتوب', async ({ page }) => {
    await page.goto('/admin-panel-test.html?dataset=reports');
    await expect(page.locator(REPORT_ROW).first()).toBeVisible();
    await page.locator(REPORT_ROW).first().click();

    const modal = page.locator('[data-testid="console-modal"]');
    await expect(modal).toBeVisible();

    // لا أزرار في رأس النافذة (actions prop): القرار في جسمها فقط.
    await expect(page.locator(REPORT_MODAL_ACTIONS)).toHaveCount(0);
    const actions = modal.locator(REPORT_ACTIONS);
    await expect(actions).toBeVisible();

    // الموضع: بعد سبب القرار لا قبله ولا أعلى النافذة.
    const note = modal.locator('textarea');
    const noteBox = await note.boundingBox();
    const actionsBox = await actions.boundingBox();
    expect(noteBox).not.toBeNull();
    expect(actionsBox).not.toBeNull();
    expect(actionsBox!.y).toBeGreaterThan(noteBox!.y + noteBox!.height - 1);

    // السبب إلزامي: الزرّان معطّلان حتى يُكتب.
    await expect(page.locator(REPORT_ACCEPT)).toBeDisabled();
    await expect(page.locator(REPORT_REJECT)).toBeDisabled();
    await note.fill('مخالفة قواعد النشر');
    await expect(page.locator(REPORT_ACCEPT)).toBeEnabled();
    await expect(page.locator(REPORT_REJECT)).toBeEnabled();
  });
});



// ——— زر «عرض العنصر المبلّغ عنه»: يفتح العنصر الأصلي داخل التطبيق ———
const TARGET_BUTTON = '[data-testid="report-open-target"]';
const TARGET_BLOCK = '[data-testid="report-open-target-block"]';
const TARGET_UNAVAILABLE = 'العنصر المبلّغ عنه لم يعد متاحاً';
const TARGET_MODAL = '[data-testid="console-modal"]';
const TARGET_POST_ID = '90000000-0000-4000-8000-000000000001';
const TARGET_STORY_ID = '9a000000-0000-4000-8000-000000000001';
const TARGET_COMMENT_ID = 'c0000000-0000-4000-8000-000000000001';
const TARGET_OWNER_ID = 'a0000000-0000-4000-8000-000000000002';

async function openReportDetails(page: Page, target?: string) {
  const suffix = target ? `&target=${target}` : '';
  await page.goto(`/admin-panel-test.html?dataset=reports${suffix}`);
  await expect(page.locator(REPORT_ROW).first()).toBeVisible();
  await page.locator(REPORT_ROW).first().click();
  await expect(page.locator(TARGET_MODAL)).toBeVisible();
}

async function openedTargets(page: Page): Promise<Array<Record<string, unknown>>> {
  return page.evaluate(
    () =>
      ((window as unknown as { __aaniReportTargetOpens?: Array<Record<string, unknown>> }).__aaniReportTargetOpens ?? []),
  );
}

test.describe('عرض العنصر المبلّغ عنه 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('منشور كتابي: «عرض المنشور» يفتح المنشور نفسه', async ({ page }) => {
    await openReportDetails(page);
    const button = page.locator(TARGET_BUTTON);
    await expect(button).toBeVisible();
    await expect(button).toHaveText('عرض المنشور');
    await expect(button).toBeEnabled();
    const modal = page.locator(TARGET_MODAL);
    expect(await modal.evaluate(el => getComputedStyle(el).direction)).toBe('rtl');

    await button.click();
    const opens = await openedTargets(page);
    expect(opens).toHaveLength(1);
    expect(opens[0]).toMatchObject({ kind: 'post', id: TARGET_POST_ID, postId: TARGET_POST_ID });
    expect(opens[0].ownerId).toBeNull();
    expect(opens[0].commentId).toBeNull();
  });

  test('منشور صور: التسمية نفسها والمعرّف نفسه', async ({ page }) => {
    await openReportDetails(page, 'photo');
    const button = page.locator(TARGET_BUTTON);
    await expect(button).toHaveText('عرض المنشور');
    await button.click();
    const opens = await openedTargets(page);
    expect(opens[0]).toMatchObject({ kind: 'post', id: TARGET_POST_ID });
  });

  test('فيديو: «عرض الريل» ويفتح المنشور بوسائطه', async ({ page }) => {
    await openReportDetails(page, 'video');
    const button = page.locator(TARGET_BUTTON);
    await expect(button).toHaveText('عرض الريل');
    await button.click();
    const opens = await openedTargets(page);
    expect(opens[0]).toMatchObject({ kind: 'post', id: TARGET_POST_ID });
  });

  test('ريلز: «عرض الريل» ويفتح عارض الريلز بمعرّف الريل', async ({ page }) => {
    await openReportDetails(page, 'reel');
    const button = page.locator(TARGET_BUTTON);
    await expect(button).toHaveText('عرض الريل');
    await button.click();
    const opens = await openedTargets(page);
    expect(opens[0]).toMatchObject({ kind: 'reel', id: TARGET_POST_ID });
  });

  test('ستوري: «عرض الستوري» ويفتح العارض بصاحبها لا بمعرّف المنشور', async ({ page }) => {
    await openReportDetails(page, 'story');
    const button = page.locator(TARGET_BUTTON);
    await expect(button).toHaveText('عرض الستوري');
    await button.click();
    const opens = await openedTargets(page);
    expect(opens[0]).toMatchObject({ kind: 'story', id: TARGET_STORY_ID, ownerId: TARGET_OWNER_ID });
    expect(opens[0].id).not.toBe(TARGET_POST_ID);
  });

  test('ملف شخصي: «عرض الملف الشخصي» بمعرّف الحساب', async ({ page }) => {
    await openReportDetails(page, 'account');
    const button = page.locator(TARGET_BUTTON);
    await expect(button).toHaveText('عرض الملف الشخصي');
    await button.click();
    const opens = await openedTargets(page);
    expect(opens[0]).toMatchObject({ kind: 'account', id: TARGET_OWNER_ID });
    expect(opens[0].id).not.toBe(TARGET_POST_ID);
  });

  test('تعليق: «عرض التعليق» يفتح المنشور والتعليق المحدد', async ({ page }) => {
    await openReportDetails(page, 'comment');
    const button = page.locator(TARGET_BUTTON);
    await expect(button).toHaveText('عرض التعليق');
    // بلاغ التعليق في القائمة مصدره comment_reports، وقراراته لم تتغيّر: لا أزرار.
    await expect(page.locator(REPORT_ACTIONS)).toHaveCount(0);
    await expect(page.locator(TARGET_MODAL)).toContainText('قرارات بلاغات التعليقات غير مدعومة');
    await button.click();
    const opens = await openedTargets(page);
    expect(opens[0]).toMatchObject({ kind: 'comment', id: TARGET_COMMENT_ID, postId: TARGET_POST_ID, commentId: TARGET_COMMENT_ID });
    expect(opens[0].id).not.toBe(TARGET_POST_ID);
  });

  test('العنصر المحذوف: لا فتح ورسالة واضحة', async ({ page }) => {
    await openReportDetails(page, 'deleted');
    const block = page.locator(TARGET_BLOCK);
    await expect(block).toContainText(TARGET_UNAVAILABLE);
    const button = page.locator(TARGET_BUTTON);
    await expect(button).toBeDisabled();
    await button.click({ force: true }).catch(() => undefined);
    expect(await openedTargets(page)).toHaveLength(0);

    // القرارات الثلاثة باقية: تعذّر العرض لا يمنع المراجعة أو القرار.
    await expect(page.locator(REPORT_ACCEPT)).toBeVisible();
    await expect(page.locator(REPORT_ACCEPT)).toBeDisabled();
    const note = page.locator(TARGET_MODAL).locator('textarea');
    await note.fill('مخالفة قواعد النشر');
    await expect(page.locator(REPORT_ACCEPT)).toBeEnabled();
    await expect(page.locator(REPORT_REJECT)).toBeEnabled();
  });

  test('ستوري خارج الجمهور: لا فتح ويُشرح السبب', async ({ page }) => {
    await openReportDetails(page, 'story-hidden');
    await expect(page.locator(TARGET_BLOCK)).toContainText('خارج جمهورك');
    await expect(page.locator(TARGET_BUTTON)).toBeDisabled();
    expect(await openedTargets(page)).toHaveLength(0);
  });

  test('الفتح لا يمسّ أزرار القرار ولا يسجّل قراراً', async ({ page }) => {
    await openReportDetails(page, 'reel');
    await page.locator(TARGET_BUTTON).click();
    const calls = await page.evaluate(
      () => ((window as unknown as { __aaniRpcCalls?: Array<{ name: string }> }).__aaniRpcCalls ?? []).map(call => call.name),
    );
    expect(calls.filter(name => name === 'aani_admin_decide_report')).toHaveLength(0);
  });
});

// ——— إدارة الإعلانات: أربع بطاقات فقط، تعطيل التبعية للتحكم العام، وحفظ/قراءة حقيقيان ———
const ADS_SECTION_ENTRY = '[data-testid="console-section-ads"]';
const ADS_CARDS = '[data-testid^="ads-card-"]';

async function openAdsSection(page: Page, query = ''): Promise<void> {
  await openPanel(page, query);
  await page.locator(ADS_SECTION_ENTRY).click();
  await expect(page.locator('[data-testid="ads-card-global"]')).toBeVisible();
  await expect(page.locator('[data-testid="ads-card-home_feed"]')).toBeVisible();
  await expect(page.locator('[data-testid="ads-card-reels"]')).toBeVisible();
  await expect(page.locator('[data-testid="ads-card-stories"]')).toBeVisible();
}

test.describe('إدارة الإعلانات 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('أربع بطاقات فقط بالترتيب الثابت: التحكم العام ثم home_feed ثم reels ثم stories', async ({ page }) => {
    await openAdsSection(page);

    const titles = await page.locator('.aani-console-card__title').evaluateAll(
      nodes => nodes.map(node => (node.textContent ?? '').trim()),
    );
    expect(titles).toEqual([
      'التحكم العام',
      'إعلانات الواجهة الرئيسية',
      'إعلانات الريلز (Reels)',
      'إعلانات القصة (Stories)',
    ]);

    const cards = await page.locator(ADS_CARDS).evaluateAll(
      nodes => nodes.map(node => node.getAttribute('data-testid')),
    );
    expect(cards).toEqual([
      'ads-card-global',
      'ads-card-home_feed',
      'ads-card-reels',
      'ads-card-stories',
    ]);

    const section = page.locator('.aani-console-section');
    await expect(section).not.toContainText('حالة النظام لكل موضع');
    await expect(section).not.toContainText('مكافأة الويب');
    await expect(section).not.toContainText('مكافأة الأجهزة');
    await expect(section).not.toContainText('بانر الشعبية');
    await expect(section).not.toContainText('AdMob');
    await expect(section).not.toContainText('GAM');
    await expect(section.locator('.aani-console-pill')).toHaveCount(0);
    await expect(section.locator('.aani-console-notice')).toHaveCount(0);
    await expect(page.locator('[data-testid^="ads-max-"]')).toHaveCount(3);
    await expect(page.locator('[data-testid^="ads-after-"]')).toHaveCount(3);
    await expect(page.locator('[data-testid^="ads-interval-"]')).toHaveCount(3);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, 'لا تجاوز أفقي على شاشة الهاتف').toBeLessThanOrEqual(1);
  });

  test('إيقاف التحكم العام يعطّل البطاقات الثلاث ويحفظ القيم ويعيدها عند التشغيل', async ({ page }) => {
    await openAdsSection(page);

    const globalSwitch = page.locator('[data-testid="ads-global-enabled"] [role="switch"]');
    const storiesSwitch = page.locator('[data-testid="ads-enabled-stories"] [role="switch"]');
    await expect(globalSwitch).toHaveAttribute('aria-checked', 'true');

    // قيم ومسودة قبل الإيقاف: يجب ألا تُفقد عند التعطيل.
    await page.locator('[data-testid="ads-max-home_feed"]').fill('9');
    await page.locator('[data-testid="ads-interval-reels"]').fill('8');
    await storiesSwitch.click();
    await expect(storiesSwitch).toHaveAttribute('aria-checked', 'false');

    await globalSwitch.click();
    await expect(globalSwitch).toHaveAttribute('aria-checked', 'false');

    for (const placement of ['home_feed', 'reels', 'stories']) {
      await expect(page.locator(`[data-testid="ads-enabled-${placement}"] [role="switch"]`)).toBeDisabled();
      await expect(page.locator(`[data-testid="ads-max-${placement}"]`)).toBeDisabled();
      await expect(page.locator(`[data-testid="ads-after-${placement}"]`)).toBeDisabled();
      await expect(page.locator(`[data-testid="ads-interval-${placement}"]`)).toBeDisabled();
      const opacity = await page.locator(`[data-testid="ads-card-${placement}"]`).evaluate(
        element => Number.parseFloat(getComputedStyle(element).opacity),
      );
      expect(opacity, `خفض شفافية بطاقة ${placement}`).toBeLessThan(1);
    }
    await expect(page.getByRole('button', { name: 'حفظ إعدادات الإعلانات' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'إعادة القراءة' })).toBeEnabled();

    await globalSwitch.click();
    await expect(globalSwitch).toHaveAttribute('aria-checked', 'true');
    for (const placement of ['home_feed', 'reels', 'stories']) {
      await expect(page.locator(`[data-testid="ads-enabled-${placement}"] [role="switch"]`)).toBeEnabled();
      await expect(page.locator(`[data-testid="ads-max-${placement}"]`)).toBeEnabled();
      await expect(page.locator(`[data-testid="ads-after-${placement}"]`)).toBeEnabled();
      await expect(page.locator(`[data-testid="ads-interval-${placement}"]`)).toBeEnabled();
      const opacity = await page.locator(`[data-testid="ads-card-${placement}"]`).evaluate(
        element => Number.parseFloat(getComputedStyle(element).opacity),
      );
      expect(opacity, `عودة شفافية بطاقة ${placement}`).toBeCloseTo(1, 2);
    }
    await expect(page.locator('[data-testid="ads-max-home_feed"]')).toHaveValue('9');
    await expect(page.locator('[data-testid="ads-interval-reels"]')).toHaveValue('8');
    await expect(storiesSwitch).toHaveAttribute('aria-checked', 'false');
  });

  test('يرسل القيم الصحيحة إلى RPC ويعيد قراءة القيم الفعلية بعد الحفظ', async ({ page }) => {
    await openAdsSection(page);

    await page.locator('[data-testid="ads-max-home_feed"]').fill('11');
    await page.locator('[data-testid="ads-after-reels"]').fill('7');
    await page.locator('[data-testid="ads-interval-stories"]').fill('9');
    await page.locator('[data-testid="ads-enabled-reels"] [role="switch"]').click();

    await page.getByRole('button', { name: 'حفظ إعدادات الإعلانات' }).click();
    await expect(page.locator('.aani-console-result')).toContainText('حُفظت الإعدادات وأُعيدت قراءتها من الخادم');

    const calls = await readRpcCalls(page);
    expect(calls.filter(call => call.name === 'aani_admin_ads_settings').length).toBeGreaterThanOrEqual(1);
    const updates = calls.filter(call => call.name === 'aani_admin_ads_update_settings');
    expect(updates).toHaveLength(1);
    expect(updates[0].params.p_global_enabled).toBe(true);
    const placements = updates[0].params.p_placements as Array<Record<string, unknown>>;
    expect(placements.map(item => item.placement)).toEqual(['home_feed', 'reels', 'stories']);
    expect(placements[0]).toMatchObject({
      placement: 'home_feed',
      enabled: true,
      max_ads_per_user_per_day: 11,
      insert_after_items: 4,
      min_interval_items: 2,
    });
    expect(placements[1]).toMatchObject({
      placement: 'reels',
      enabled: true,
      max_ads_per_user_per_day: 2,
      insert_after_items: 7,
      min_interval_items: 2,
    });
    expect(placements[2]).toMatchObject({
      placement: 'stories',
      enabled: true,
      max_ads_per_user_per_day: 4,
      insert_after_items: 6,
      min_interval_items: 9,
    });

    // الواجهة تعرض ما أعاده الخادم بعد الحفظ.
    await expect(page.locator('[data-testid="ads-max-home_feed"]')).toHaveValue('11');
    await expect(page.locator('[data-testid="ads-interval-stories"]')).toHaveValue('9');

    // إعادة القراءة تجلب القيم الفعلية من الخادم مرة أخرى وتبقى كما حفظت.
    await page.getByRole('button', { name: 'إعادة القراءة' }).click();
    await expect.poll(async () => (
      (await readRpcCalls(page)).filter(call => call.name === 'aani_admin_ads_settings').length
    )).toBeGreaterThanOrEqual(2);
    await expect(page.locator('[data-testid="ads-max-home_feed"]')).toHaveValue('11');
    await expect(page.locator('[data-testid="ads-after-reels"]')).toHaveValue('7');
    await expect(page.locator('[data-testid="ads-interval-stories"]')).toHaveValue('9');
  });

  test('فشل الحفظ يعرض رسالة الخطأ ولا يعرض نجاحاً وهمياً', async ({ page }) => {
    await openAdsSection(page, '?ads-save-fail=1');

    await page.locator('[data-testid="ads-max-home_feed"]').fill('12');
    await page.getByRole('button', { name: 'حفظ إعدادات الإعلانات' }).click();

    await expect(page.locator('.aani-console-notice')).toContainText('تعذّر حفظ إعدادات الإعلانات.');
    await expect(page.locator('.aani-console-result')).toHaveCount(0);
  });
});


// ——— مكتبة الأصوات: بحث بالعنوان/الصاحب، معاينة، ملف شخصي، وحذف بتأكيد ———
const SOUNDS_SECTION = '[data-testid="console-section-sounds"]';
const SOUND_ROWS = '[data-testid="sound-row"]';
const SOUND_PREVIEW = '[data-testid="sound-preview-toggle"]';
const SOUND_OPTIONS = '[data-testid="sound-options-open"]';
const SOUND_SEARCH = 'input[aria-label="بحث مكتبة الأصوات"]';

test.describe('مكتبة الأصوات 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('القسم يظهر ويبحث بالعنوان واسم الصاحب ويعاين الصوت', async ({ page }) => {
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = () => Promise.resolve();
      HTMLMediaElement.prototype.pause = () => undefined;
    });
    await openPanel(page, '?dataset=sounds');
    await enterSection(page, SOUNDS_SECTION);
    const rows = page.locator(SOUND_ROWS);
    await expect(rows).toHaveCount(2, { timeout: 15_000 });

    await page.locator(SOUND_SEARCH).fill('هادئة');
    await expect(rows).toHaveCount(1, { timeout: 15_000 });
    await expect(rows.first()).toContainText('موسيقى هادئة للمساء');

    await page.locator(SOUND_SEARCH).fill('محمد عباس');
    await expect(rows).toHaveCount(1, { timeout: 15_000 });
    await expect(rows.first()).toContainText('الصوت الأصلي - محمد عباس');
    await expect(page.locator('[data-testid="sound-row-owner"]').first()).toContainText('محمد عباس');

    const preview = rows.first().locator(SOUND_PREVIEW);
    await preview.click();
    await expect(preview).toHaveAttribute('aria-pressed', 'true');
    await preview.click();
    await expect(preview).toHaveAttribute('aria-pressed', 'false');
  });

  test('قائمة ⋮ ثلاثة خيارات: عرض الملف الشخصي وتغيير الاسم وحذف الصوت، والملف ينتقل للمسار الحالي', async ({ page }) => {
    await openPanel(page, '?dataset=sounds');
    await enterSection(page, SOUNDS_SECTION);
    await expect(page.locator(SOUND_ROWS)).toHaveCount(2, { timeout: 15_000 });
    await page.locator(SOUND_OPTIONS).first().click();
    await expect(page.locator(SHEET)).toBeVisible();
    const items = page.locator('[data-testid^="sound-menu-"]');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toHaveText('عرض الملف الشخصي');
    await expect(items.nth(1)).toHaveText('تغيير الاسم');
    await expect(items.nth(2)).toHaveText('حذف الصوت');
    await page.locator('[data-testid="sound-menu-profile"]').click();
    await expect(page.locator(LOCATION)).toHaveAttribute('data-location', '/profile/a0000000-0000-4000-8000-000000000001');
    await expect(page.locator(SHEET)).toHaveCount(0);
  });

  test('تغيير الاسم يحفظ في الخادم ويحدّث القائمة والبحث مع بقاء المعرف والصاحب والوسائط', async ({ page }) => {
    await openPanel(page, '?dataset=sounds');
    await enterSection(page, SOUNDS_SECTION);
    const rows = page.locator(SOUND_ROWS);
    await expect(rows).toHaveCount(2, { timeout: 15_000 });
    await page.locator(SOUND_OPTIONS).first().click();
    await page.locator('[data-testid="sound-menu-rename"]').click();
    await expect(page.locator(SHEET)).toBeVisible();
    await expect(page.locator(SHEET_TITLE)).toHaveText('تغيير اسم الصوت');
    const input = page.locator('[data-testid="sound-rename-input"]');
    await expect(input).toHaveValue('الصوت الأصلي - محمد عباس');

    const callsBefore = await readRpcCalls(page);
    const renamesBefore = callsBefore.filter((call) => call.name === 'aani_admin_rename_sound').length;
    await input.fill('أغنية جديدة');
    await page.locator('[data-testid="sound-rename-save"]').click();
    await expect(page.locator(SHEET)).toHaveCount(0, { timeout: 15_000 });
    await expect(rows.filter({ hasText: 'أغنية جديدة' })).toHaveCount(1, { timeout: 15_000 });
    const renamedRow = rows.filter({ hasText: 'أغنية جديدة' });
    await expect(renamedRow).toHaveAttribute('data-sound-id', 'snd00000-0000-4000-8000-000000000001');
    await expect(renamedRow.locator('[data-testid="sound-row-owner"]')).toContainText('محمد عباس');
    await expect(renamedRow.locator(SOUND_PREVIEW)).toBeEnabled();
    await expect(page.locator('.aani-console-result', { hasText: 'تم تغيير اسم الصوت' })).toContainText('أغنية جديدة');

    const callsAfter = await readRpcCalls(page);
    const renames = callsAfter.filter((call) => call.name === 'aani_admin_rename_sound');
    expect(renames.length).toBe(renamesBefore + 1);
    expect(renames[renames.length - 1].params).toEqual({
      p_sound_id: 'snd00000-0000-4000-8000-000000000001',
      p_new_title: 'أغنية جديدة',
    });
    const lists = callsAfter.filter((call) => call.name === 'aani_admin_list_sounds');
    expect(lists.length).toBeGreaterThanOrEqual(2);

    // البحث يعرض الاسم الجديد من الخادم بعد إعادة التحميل، والاسم القديم لم يعد يطابق.
    await page.locator(SOUND_SEARCH).fill('أغنية جديدة');
    await expect(rows).toHaveCount(1, { timeout: 15_000 });
    await expect(rows.first()).toContainText('أغنية جديدة');
    await page.locator(SOUND_SEARCH).fill('الصوت الأصلي - محمد عباس');
    await expect(rows).toHaveCount(0, { timeout: 15_000 });
  });

  test('تغيير الاسم: رفض الفارغ والمسافات والطويل بلا نداء خادم', async ({ page }) => {
    await openPanel(page, '?dataset=sounds');
    await enterSection(page, SOUNDS_SECTION);
    await expect(page.locator(SOUND_ROWS)).toHaveCount(2, { timeout: 15_000 });
    await page.locator(SOUND_OPTIONS).first().click();
    await page.locator('[data-testid="sound-menu-rename"]').click();
    const input = page.locator('[data-testid="sound-rename-input"]');
    const save = page.locator('[data-testid="sound-rename-save"]');
    const callsBefore = (await readRpcCalls(page)).filter((call) => call.name === 'aani_admin_rename_sound').length;

    await input.fill('   ');
    await save.click();
    await expect(page.locator('[data-testid="sound-rename-error"]')).toContainText('أدخل اسماً للصوت');
    await expect(page.locator(SHEET)).toBeVisible();
    expect((await readRpcCalls(page)).filter((call) => call.name === 'aani_admin_rename_sound').length).toBe(callsBefore);

    await input.fill('ا'.repeat(121));
    await save.click();
    await expect(page.locator('[data-testid="sound-rename-error"]')).toContainText('الحد الأقصى 120');
    expect((await readRpcCalls(page)).filter((call) => call.name === 'aani_admin_rename_sound').length).toBe(callsBefore);

    await page.locator('[data-testid="sound-rename-cancel"]').click();
    await expect(page.locator(SHEET)).toHaveCount(0);
    await expect(page.locator(SOUND_ROWS).first()).toContainText('الصوت الأصلي - محمد عباس');
  });

  test('فشل الخادم في تغيير الاسم يبقي النافذة والقائمة ويعرض الخطأ، والنقر المزدوج لا ينتج نداءين', async ({ page }) => {
    await openPanel(page, '?dataset=sounds&sounds-rename-fail=1');
    await enterSection(page, SOUNDS_SECTION);
    await expect(page.locator(SOUND_ROWS)).toHaveCount(2, { timeout: 15_000 });
    await page.locator(SOUND_OPTIONS).first().click();
    await page.locator('[data-testid="sound-menu-rename"]').click();
    await page.locator('[data-testid="sound-rename-input"]').fill('اسم يفشل');
    await page.locator('[data-testid="sound-rename-save"]').evaluate((el) => {
      (el as HTMLButtonElement).click();
      (el as HTMLButtonElement).click();
    });
    await expect(page.locator('[data-testid="sound-rename-error"]')).toContainText('تعذّر حفظ اسم الصوت', { timeout: 15_000 });
    await expect(page.locator(SHEET)).toBeVisible();
    await expect(page.locator(SOUND_ROWS)).toHaveCount(2);
    await expect(page.locator(SOUND_ROWS).first()).toContainText('الصوت الأصلي - محمد عباس');
    const renames = (await readRpcCalls(page)).filter((call) => call.name === 'aani_admin_rename_sound');
    expect(renames).toHaveLength(1);
  });

  test('نافذة تأكيد الحذف ثم الحذف من الخادم وتحديث القائمة بعده فقط', async ({ page }) => {
    await openPanel(page, '?dataset=sounds');
    await enterSection(page, SOUNDS_SECTION);
    await expect(page.locator(SOUND_ROWS)).toHaveCount(2, { timeout: 15_000 });
    await page.locator(SOUND_OPTIONS).first().click();
    await page.locator('[data-testid="sound-menu-delete"]').click();
    await expect(page.locator(CONFIRM)).toBeVisible();
    await expect(page.locator(CONFIRM_MESSAGE)).toContainText('هل تريد حذف هذا الصوت من المكتبة؟');
    await expect(page.locator(CONFIRM_MESSAGE)).toContainText('الصوت الأصلي - محمد عباس');
    const beforeCalls = await readRpcCalls(page);
    expect(beforeCalls.some((call) => call.name === 'aani_admin_delete_sound')).toBe(false);
    await page.locator(CONFIRM_ACCEPT).click();
    await expect(page.locator(CONFIRM)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(SOUND_ROWS)).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator(SOUND_ROWS).first()).toContainText('موسيقى هادئة للمساء');
    const calls = await readRpcCalls(page);
    const deletes = calls.filter((call) => call.name === 'aani_admin_delete_sound');
    expect(deletes).toHaveLength(1);
    expect(deletes[0].params).toEqual({ p_sound_id: 'snd00000-0000-4000-8000-000000000001' });
    const lists = calls.filter((call) => call.name === 'aani_admin_list_sounds');
    expect(lists.length).toBeGreaterThanOrEqual(2);
  });

  test('فشل الخادم في الحذف يبقي الصوت في القائمة ويعرض الخطأ', async ({ page }) => {
    await openPanel(page, '?dataset=sounds&sounds-delete-fail=1');
    await enterSection(page, SOUNDS_SECTION);
    await expect(page.locator(SOUND_ROWS)).toHaveCount(2, { timeout: 15_000 });
    await page.locator(SOUND_OPTIONS).first().click();
    await page.locator('[data-testid="sound-menu-delete"]').click();
    await page.locator(CONFIRM_ACCEPT).click();
    await expect(page.locator(CONFIRM_ERROR)).toContainText('تعذّر حذف الصوت', { timeout: 15_000 });
    await expect(page.locator(SOUND_ROWS)).toHaveCount(2);
    await expect(page.locator(CONFIRM)).toBeVisible();
  });

  test('بلا صلاحية admin.content.moderate لا تُعرض المكتبة ولا يمكن الحذف', async ({ page }) => {
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = () => Promise.resolve();
      HTMLMediaElement.prototype.pause = () => undefined;
    });
    await page.goto('/admin-panel-test.html?dataset=sounds-denied');
    await expect(page.locator('[data-testid="sounds-denied-harness"]')).toContainText('admin.content.moderate');
    await expect(page.locator(SOUND_ROWS)).toHaveCount(0);
    await expect(page.locator(SOUND_OPTIONS)).toHaveCount(0);
    const calls = await readRpcCalls(page);
    expect(calls.some((call) => call.name === 'aani_admin_delete_sound')).toBe(false);
  });
});
