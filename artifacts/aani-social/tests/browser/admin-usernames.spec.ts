import { expect, test, type Page } from '@playwright/test';

// قسم «اليوزرات» على صفحة harness حقيقية (ConsoleShell + UsernamesSection
// الحقيقيان) بعميل Supabase محقون: لا شبكة ولا مشروع Supabase. «الخادم» هنا
// adminUsernamesFixture بنفس عقد RPC، فما تعرضه الواجهة يُقارَن بما يعيده
// «الخادم» نفسه بعد كل إجراء:
//   * 36 اسماً مميزاً أولاً بترتيبها a-z ثم 0-9.
//   * الحجوزات اليدوية بعدها بترتيب created_at (mhmd موجود ابتداءً في السجل).
//   * total = 36 + الحجوزات اليدوية، وgranted/available للأسماء المميزة وحدها.

test.use({ reducedMotion: 'reduce' });

const SECTION_ROW = '[data-testid="console-section-usernames"]';
const SECTION = '[data-testid="usernames-section"]';
const CLOSE = '[data-testid="console-close"]';
const ROWS = '[data-testid="usernames-row"]';
const USERNAMES = '[data-testid="usernames-row-username"]';
const TOTAL = '[data-testid="usernames-total"]';
const GRANTED = '[data-testid="usernames-granted"]';
const AVAILABLE = '[data-testid="usernames-available"]';
const COUNTERS = '[data-testid="usernames-counters"]';
const RESERVE_INPUT = 'input[aria-label="اسم المستخدم المراد حجزه"]';
const RESERVE_SUBMIT = '[data-testid="usernames-reserve-submit"]';
const RESERVE_MESSAGE = '[data-testid="usernames-reserve-message"]';
const SECTION_MESSAGE = '[data-testid="usernames-section-message"]';
const SEARCH_INPUT = 'input[aria-label="بحث عن حساب باسم المستخدم"]';
const SEARCH_SUBMIT = '[data-testid="usernames-search-submit"]';
const CONFIRM_SUMMARY = '[data-testid="usernames-confirm-summary"]';
const CONFIRM_GRANT = '[data-testid="usernames-confirm-grant"]';

const EXPECTED_ORDER = [
  'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm',
  'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
];

const arabicNumber = (value: number): string => new Intl.NumberFormat('ar-u-nu-latn').format(value);

async function openUsernames(page: Page, query = ''): Promise<void> {
  await page.goto(`/admin-panel-test.html?dataset=usernames${query}`);
  await expect(page.locator(CLOSE)).toBeVisible();
  await page.locator(SECTION_ROW).click();
  await expect(page.locator(ROWS).first()).toBeVisible();
}

async function visibleUsernames(page: Page): Promise<string[]> {
  return page
    .locator(USERNAMES)
    .evaluateAll((nodes) => nodes.map((node) => (node.textContent ?? '').trim()));
}

async function rpcCalls(page: Page, name: string): Promise<Array<Record<string, unknown>>> {
  return page.evaluate((target) => {
    const calls = (window as unknown as {
      __aaniRpcCalls?: Array<{ name: string; params: Record<string, unknown> }>;
    }).__aaniRpcCalls ?? [];
    return calls.filter((entry) => entry.name === target).map((entry) => entry.params);
  }, name);
}

test.describe('قسم اليوزرات 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('بلا رأس داخلي ولا زر نسخ ولا شرح سفلي، والعدّادات ثلاثة في صف واحد', async ({ page }) => {
    await openUsernames(page);

    // زر النسخ والعنوان الداخلي والوصف والشرح السفلي محذوفة بالكامل.
    await expect(page.locator('[data-testid="usernames-copy-code"]')).toHaveCount(0);
    await expect(page.locator(SECTION)).not.toContainText('نسخ الكود');
    await expect(page.locator(SECTION)).not.toContainText('إدارة اليوزرات المحجوزة والمميزة ومنحها للمستخدمين.');
    await expect(page.locator(`${SECTION} h2`)).toHaveCount(0);
    await expect(page.locator(SECTION)).not.toContainText('القائمة من الخادم وحده');
    await expect(page.locator(SECTION)).not.toContainText('36 اسماً مميزاً مرتبة');

    // ثلاثة مستطيلات فقط، متساوية، في صف أفقي واحد عند 390px.
    const counters = page.locator(`${COUNTERS} > *`);
    await expect(counters).toHaveCount(3);
    const boxes = await counters.evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      }),
    );
    for (const box of boxes) {
      expect(Math.abs(box.top - boxes[0].top)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(box.bottom - boxes[0].bottom)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(box.width - boxes[0].width)).toBeLessThanOrEqual(1.5);
    }
    // ارتفاع أقل بكثير من البطاقة القديمة (14px حشو + 20px قيمة).
    expect(boxes[0].height).toBeLessThan(56);
    expect(boxes[0].left).toBeGreaterThanOrEqual(0);
    expect(boxes[2].right).toBeLessThanOrEqual(390);

    // عناوين العدّادات كاملة بلا قصّ.
    const labels = await page.locator(`${COUNTERS} .aani-console-stat__label`).evaluateAll((nodes) =>
      nodes.map((node) => ({
        text: (node.textContent ?? '').trim(),
        clipped: node.scrollWidth > node.clientWidth + 1,
      })),
    );
    expect(labels.map((entry) => entry.text)).toEqual(['إجمالي الأسماء', 'الممنوحة', 'المتاحة للمنح']);
    for (const label of labels) expect(label.clipped).toBe(false);
  });

  test('الأسماء المميزة الـ36 أولاً بالترتيب الأصلي ثم الحجوزات اليدوية ومنها mhmd', async ({ page }) => {
    await openUsernames(page);

    const names = await visibleUsernames(page);
    // 36 اسماً مميزاً أولاً بالترتيب a-z ثم 0-9.
    expect(names.slice(0, 36)).toEqual(EXPECTED_ORDER.map((name) => `@${name}`));
    // mhmd حجز يدوي قائم من سجل الاختبار ويأتي بعد الـ36.
    expect(names.slice(36)).toEqual(['@mhmd']);

    const premiumRows = page.locator(`${ROWS}[data-kind="premium"]`);
    const manualRows = page.locator(`${ROWS}[data-kind="manual_reserved"]`);
    await expect(premiumRows).toHaveCount(36);
    await expect(manualRows).toHaveCount(1);

    // العدّادات: الإجمالي 36 + 1، والممنوح/المتاح للأسماء المميزة وحدها.
    await expect(page.locator(TOTAL)).toHaveText(arabicNumber(37));
    await expect(page.locator(GRANTED)).toHaveText(arabicNumber(1));
    await expect(page.locator(AVAILABLE)).toHaveText(arabicNumber(35));

    // 'a' ممنوح: شارة «اليوزر ممنوح» واسم المالك بدلاً من زر المنح.
    const grantedRow = premiumRows.first();
    await expect(grantedRow.locator('[data-testid="usernames-row-granted"]')).toHaveText('اليوزر ممنوح');
    await expect(grantedRow.locator('[data-testid="usernames-row-owner"]')).toContainText('@a');
    await expect(page.locator('[data-testid="usernames-grant-a"]')).toHaveCount(0);

    // زر المنح يظهر للأسماء المميزة غير الممنوحة فقط.
    await expect(page.locator('[data-testid="usernames-grant-b"]')).toBeVisible();

    // الحجز اليدوي غير الممنوح له زر «منح» نفسه، وبلا شارة «ممنوح» بعد.
    const mhmdRow = manualRows.first();
    await expect(mhmdRow.locator('[data-testid="usernames-row-granted"]')).toHaveCount(0);
    await expect(mhmdRow.locator('[data-testid="usernames-row-owner"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="usernames-grant-mhmd"]')).toBeVisible();
  });

  test('منح الحجز اليدوي: نافذة المنح نفسها ثم إعادة القراءة من الخادم والعدّادات لا تتغير', async ({ page }) => {
    await openUsernames(page);

    // الحجز اليدوي غير الممنوح: زر «منح» يفتح نافذة المنح الحالية (واحدة فقط).
    await page.locator('[data-testid="usernames-grant-mhmd"]').click();
    await expect(page.locator('[data-testid="console-modal"]')).toBeVisible();
    await expect(page.locator('[data-testid="console-modal"]')).toContainText('منح اليوزر @mhmd');

    await page.locator(SEARCH_INPUT).fill('target');
    await page.locator(SEARCH_SUBMIT).click();
    await page.locator('[data-testid="usernames-owner-target_two"]').click();
    await expect(page.locator(CONFIRM_SUMMARY)).toContainText('@mhmd');
    await expect(page.locator(CONFIRM_SUMMARY)).toContainText('@target_two');

    const before = (await rpcCalls(page, 'aani_admin_grant_premium_username')).length;
    const loadsBefore = (await rpcCalls(page, 'aani_admin_premium_usernames')).length;
    await page.locator(CONFIRM_GRANT).click();
    await expect(page.locator(SECTION_MESSAGE)).toContainText('تم منح اليوزر @mhmd للحساب @target_two.');
    await expect(page.locator('[data-testid="console-modal"]')).toHaveCount(0);

    // طلب منح واحد فقط، والقائمة أُعيدت قراءتها من الخادم.
    expect((await rpcCalls(page, 'aani_admin_grant_premium_username')).length).toBe(before + 1);
    await expect.poll(async () => (await rpcCalls(page, 'aani_admin_premium_usernames')).length)
      .toBe(loadsBefore + 1);

    // الحجز الممنوح يبقى في القائمة مع المالك وبلا زر منح، والعدّادات كما هي.
    const mhmdRow = page.locator(`${ROWS}[data-kind="manual_reserved"]`).first();
    await expect(mhmdRow.locator(USERNAMES)).toHaveText('@mhmd');
    await expect(mhmdRow.locator('[data-testid="usernames-row-granted"]')).toHaveText('اليوزر ممنوح');
    await expect(mhmdRow.locator('[data-testid="usernames-row-owner"]')).toContainText('@target_two');
    await expect(page.locator('[data-testid="usernames-grant-mhmd"]')).toHaveCount(0);
    await expect(page.locator(TOTAL)).toHaveText(arabicNumber(37));
    await expect(page.locator(GRANTED)).toHaveText(arabicNumber(1));
    await expect(page.locator(AVAILABLE)).toHaveText(arabicNumber(35));
  });

  test('زر المنح أقصى اليمين واليوزر إلى يساره، بلا قلب لكتابة اليوزر', async ({ page }) => {
    await openUsernames(page);

    const row = page.locator(`${ROWS}[data-kind="premium"]`).nth(1); // @b: غير ممنوح وله زر منح.
    const grant = row.locator('[data-testid="usernames-grant-b"]');
    const username = row.locator(USERNAMES);
    await expect(grant).toBeVisible();

    // ترتيب DOM صريح: الإجراء قبل الاسم.
    const childOrder = await row.evaluate((el) =>
      Array.from(el.children).map((child) => child.className),
    );
    expect(childOrder[0]).toContain('aani-console-usernames__action');
    expect(childOrder[1]).toContain('aani-console-usernames__name');

    const rowBox = await row.boundingBox();
    const grantBox = await grant.boundingBox();
    const nameBox = await username.boundingBox();
    expect(rowBox && grantBox && nameBox).toBeTruthy();
    if (!rowBox || !grantBox || !nameBox) return;

    // في RTL: الإحداثي الأكبر يمين. الزر يمين الاسم، وحدّه الأيمن هو الأقصى في الصف.
    expect(grantBox.x).toBeGreaterThan(nameBox.x);
    expect(grantBox.x + grantBox.width).toBeGreaterThan(nameBox.x + nameBox.width);
    expect(grantBox.x + grantBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 0.5);
    expect(rowBox.x + rowBox.width - (grantBox.x + grantBox.width)).toBeLessThan(20);
    // لا تداخل: الاسم ينتهي قبل بداية الزر.
    expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(grantBox.x + 0.5);

    // اتجاه كتابة اليوزر نفسه LTR، مع محاذاة يمين ليليه الزر.
    const nameStyle = await username.evaluate((el) => {
      const style = getComputedStyle(el);
      return { direction: style.direction, textAlign: style.textAlign };
    });
    expect(nameStyle.direction).toBe('ltr');
    expect(nameStyle.textAlign).toBe('right');
    await expect(username).toHaveText('@b');
  });

  test('منح الاسم المميز: بحث خادمي بالـusername فقط ثم تأكيد ثم تحديث من الخادم', async ({ page }) => {
    await openUsernames(page);

    await page.locator('[data-testid="usernames-grant-b"]').click();
    await expect(page.locator('[data-testid="console-modal"]')).toBeVisible();

    // البحث بالـusername فقط.
    await page.locator(SEARCH_INPUT).fill('target');
    await page.locator(SEARCH_SUBMIT).click();
    await expect(page.locator('[data-testid="usernames-search-results"]')).toBeVisible();
    await expect(page.locator('[data-testid="usernames-owner-target_one"]')).toContainText('@target_one');
    await expect(page.locator('[data-testid="usernames-owner-target_two"]')).toContainText('@target_two');
    await expect(page.locator('[data-testid="usernames-search-results"]')).not.toContainText('@example');

    // اختيار الحساب ثم شاشة التأكيد التي توضح الاسم المميز والمستخدم المستهدف.
    await page.locator('[data-testid="usernames-owner-target_one"]').click();
    await expect(page.locator(CONFIRM_SUMMARY)).toContainText('@b');
    await expect(page.locator(CONFIRM_SUMMARY)).toContainText('@target_one');

    const before = (await rpcCalls(page, 'aani_admin_grant_premium_username')).length;
    await page.locator(CONFIRM_GRANT).click();
    await expect(page.locator(SECTION_MESSAGE)).toContainText('تم منح اليوزر @b للحساب @target_one.');

    // النقر المزدوج لا ينتج نداءين.
    expect((await rpcCalls(page, 'aani_admin_grant_premium_username')).length).toBe(before + 1);

    // القائمة أُعيدت قراءتها من الخادم: 'b' صار ممنوحاً ومالكه @target_one.
    const bRow = page.locator(`${ROWS}[data-kind="premium"]`).nth(1);
    await expect(bRow.locator('[data-testid="usernames-row-granted"]')).toHaveText('اليوزر ممنوح');
    await expect(bRow.locator('[data-testid="usernames-row-owner"]')).toContainText('@target_one');
    await expect(page.locator(GRANTED)).toHaveText(arabicNumber(2));
    await expect(page.locator(AVAILABLE)).toHaveText(arabicNumber(34));
    await expect(page.locator(TOTAL)).toHaveText(arabicNumber(37));
  });

  test('فشل الخادم في المنح يعرض رسالة رفض واضحة ويبقي النافذة مفتوحة', async ({ page }) => {
    await openUsernames(page, '&usernames-grant-fail=1');

    await page.locator('[data-testid="usernames-grant-b"]').click();
    await page.locator(SEARCH_INPUT).fill('target_one');
    await page.locator(SEARCH_SUBMIT).click();
    await page.locator('[data-testid="usernames-owner-target_one"]').click();
    await page.locator(CONFIRM_GRANT).click();

    await expect(page.locator('[data-testid="console-modal"]')).toContainText(
      'هذا الاسم المميز ممنوح لحساب آخر.',
    );
    // لم يتغيّر شيء في القائمة بعد الرفض.
    await expect(page.locator(GRANTED)).toHaveText(arabicNumber(1));
    await expect(page.locator('[data-testid="usernames-grant-b"]')).toBeVisible();
  });

  test('حجز اسم جديد: يظهر آخر القائمة من الخادم ويزيد الإجمالي بلا زيادة الممنوحة', async ({ page }) => {
    await openUsernames(page);
    const loadCallsBefore = (await rpcCalls(page, 'aani_admin_premium_usernames')).length;

    await page.locator(RESERVE_INPUT).fill('manualone');
    await page.locator(RESERVE_SUBMIT).click();
    await expect(page.locator(RESERVE_MESSAGE)).toHaveText('تم حجز اليوزر @manualone بنجاح.');
    await expect(page.locator(RESERVE_INPUT)).toHaveValue('');

    // القائمة أُعيدت قراءتها من الخادم بعد الحجز.
    await expect.poll(async () => (await rpcCalls(page, 'aani_admin_premium_usernames')).length)
      .toBe(loadCallsBefore + 1);

    // الاسم الجديد يظهر في آخر القائمة بعد mhmd، والإجمالي زاد واحداً.
    const names = await visibleUsernames(page);
    expect(names.slice(0, 36)).toEqual(EXPECTED_ORDER.map((name) => `@${name}`));
    expect(names.slice(36)).toEqual(['@mhmd', '@manualone']);
    await expect(page.locator(ROWS)).toHaveCount(38);
    await expect(page.locator(TOTAL)).toHaveText(arabicNumber(38));
    // الحجز اليدوي لا يزيد الممنوحة ولا ينقص المتاحة.
    await expect(page.locator(GRANTED)).toHaveText(arabicNumber(1));
    await expect(page.locator(AVAILABLE)).toHaveText(arabicNumber(35));

    const newRow = page.locator(`${ROWS}[data-kind="manual_reserved"]`).last();
    await expect(newRow.locator(USERNAMES)).toHaveText('@manualone');
    await expect(newRow.locator('[data-testid="usernames-row-granted"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="usernames-grant-manualone"]')).toBeVisible();

    // حجز ثانٍ متتابع بلا حد.
    await page.locator(RESERVE_INPUT).fill('manualtwo');
    await page.locator(RESERVE_SUBMIT).click();
    await expect(page.locator(RESERVE_MESSAGE)).toHaveText('تم حجز اليوزر @manualtwo بنجاح.');
    expect((await visibleUsernames(page)).slice(36)).toEqual(['@mhmd', '@manualone', '@manualtwo']);
    await expect(page.locator(TOTAL)).toHaveText(arabicNumber(39));
    await expect(page.locator(GRANTED)).toHaveText(arabicNumber(1));

    // المكرر مرفوض برسالة واضحة والإدخال لا يُفرَّغ.
    await page.locator(RESERVE_INPUT).fill('manualone');
    await page.locator(RESERVE_SUBMIT).click();
    await expect(page.locator(RESERVE_MESSAGE)).toHaveAttribute('data-failed', '1');
    await expect(page.locator(RESERVE_MESSAGE)).toContainText('اسم المستخدم هذا مستخدم بالفعل');
    await expect(page.locator(RESERVE_INPUT)).toHaveValue('manualone');
    // حجز mhmd القائم مرفوض أيضاً ولا يتكرر.
    await page.locator(RESERVE_INPUT).fill('mhmd');
    await page.locator(RESERVE_SUBMIT).click();
    await expect(page.locator(RESERVE_MESSAGE)).toContainText('اسم المستخدم هذا مستخدم بالفعل');
    expect((await visibleUsernames(page)).filter((name) => name === '@mhmd')).toHaveLength(1);

    // اسم مميز يُرفض من مسار الحجز اليدوي (مخصص للمنح).
    await page.locator(RESERVE_INPUT).fill('c');
    await page.locator(RESERVE_SUBMIT).click();
    await expect(page.locator(RESERVE_MESSAGE)).toContainText('هذا الاسم من الأسماء المميزة.');
  });

  test('رفض غير المخوّل: القسم معطّل بلا صلاحية admin.users.manage', async ({ page }) => {
    await page.goto('/admin-panel-test.html?dataset=usernames&usernames-denied=1');
    await expect(page.locator(CLOSE)).toBeVisible();
    await expect(page.locator(SECTION_ROW)).toBeDisabled();
    await expect(page.locator(SECTION_ROW)).toContainText('بلا صلاحية');
  });
});
