import { expect, test, type Page } from '@playwright/test';

// قسم «اليوزرات» على صفحة harness حقيقية (ConsoleShell + UsernamesSection
// الحقيقيان) بعميل Supabase محقون: لا شبكة ولا مشروع Supabase. «الخادم» هنا
// adminUsernamesFixture بنفس عقد RPC، فما تعرضه الواجهة يُقارَن بما يعيده
// «الخادم» نفسه بعد كل إجراء.

test.use({ reducedMotion: 'reduce' });

const SECTION = '[data-testid="console-section-usernames"]';
const CLOSE = '[data-testid="console-close"]';
const ROWS = '[data-testid="usernames-row"]';
const USERNAMES = '[data-testid="usernames-row-username"]';
const TOTAL = '[data-testid="usernames-total"]';
const GRANTED = '[data-testid="usernames-granted"]';
const AVAILABLE = '[data-testid="usernames-available"]';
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
  await page.locator(SECTION).click();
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

  test('يعرض 36 اسماً فقط بالترتيب a-z ثم 0-9 مع عدّاداتها والممنوح', async ({ page }) => {
    await openUsernames(page);

    expect(await visibleUsernames(page)).toEqual(EXPECTED_ORDER.map((name) => `@${name}`));
    await expect(page.locator(TOTAL)).toHaveText(arabicNumber(36));
    await expect(page.locator(GRANTED)).toHaveText(arabicNumber(1));
    await expect(page.locator(AVAILABLE)).toHaveText(arabicNumber(35));

    // 'a' ممنوح: شارة «اليوزر ممنوح» واسم المالك بدلاً من زر المنح.
    const grantedRow = page.locator(ROWS).first();
    await expect(grantedRow.locator('[data-testid="usernames-row-granted"]')).toHaveText('اليوزر ممنوح');
    await expect(grantedRow.locator('[data-testid="usernames-row-owner"]')).toContainText('@a');
    await expect(page.locator('[data-testid="usernames-grant-a"]')).toHaveCount(0);

    // زر المنح يظهر للأسماء غير الممنوحة.
    await expect(page.locator('[data-testid="usernames-grant-b"]')).toBeVisible();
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
    const bRow = page.locator(ROWS).nth(1);
    await expect(bRow.locator('[data-testid="usernames-row-granted"]')).toHaveText('اليوزر ممنوح');
    await expect(bRow.locator('[data-testid="usernames-row-owner"]')).toContainText('@target_one');
    await expect(page.locator(GRANTED)).toHaveText(arabicNumber(2));
    await expect(page.locator(AVAILABLE)).toHaveText(arabicNumber(34));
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

  test('حجز يوزر جديد: نجاح، إفراغ الحقل، تعدد الحجوزات، ورفض المكرر', async ({ page }) => {
    await openUsernames(page);

    await page.locator(RESERVE_INPUT).fill('manualone');
    await page.locator(RESERVE_SUBMIT).click();
    await expect(page.locator(RESERVE_MESSAGE)).toHaveText('تم حجز اليوزر @manualone بنجاح.');
    await expect(page.locator(RESERVE_INPUT)).toHaveValue('');
    // القائمة أُعيدت قراءتها من الخادم (36 اسماً فقط، لا حجوزات يدوية).
    await expect(page.locator(ROWS)).toHaveCount(36);

    // حجز ثانٍ متتابع بلا حد.
    await page.locator(RESERVE_INPUT).fill('manualtwo');
    await page.locator(RESERVE_SUBMIT).click();
    await expect(page.locator(RESERVE_MESSAGE)).toHaveText('تم حجز اليوزر @manualtwo بنجاح.');

    // المكرر مرفوض برسالة واضحة.
    await page.locator(RESERVE_INPUT).fill('manualone');
    await page.locator(RESERVE_SUBMIT).click();
    await expect(page.locator(RESERVE_MESSAGE)).toHaveAttribute('data-failed', '1');
    await expect(page.locator(RESERVE_MESSAGE)).toContainText('اسم المستخدم هذا مستخدم بالفعل');
    // الإدخال لم يُفرَّغ عند الرفض.
    await expect(page.locator(RESERVE_INPUT)).toHaveValue('manualone');

    // اسم مميز يُرفض من مسار الحجز اليدوي (مخصص للمنح).
    await page.locator(RESERVE_INPUT).fill('c');
    await page.locator(RESERVE_SUBMIT).click();
    await expect(page.locator(RESERVE_MESSAGE)).toContainText('هذا الاسم من الأسماء المميزة.');
  });

  test('رفض غير المخوّل: القسم معطّل بلا صلاحية admin.users.manage', async ({ page }) => {
    await page.goto('/admin-panel-test.html?dataset=usernames&usernames-denied=1');
    await expect(page.locator(CLOSE)).toBeVisible();
    await expect(page.locator(SECTION)).toBeDisabled();
    await expect(page.locator(SECTION)).toContainText('بلا صلاحية');
  });
});
