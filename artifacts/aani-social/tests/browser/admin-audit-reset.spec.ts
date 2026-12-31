import { expect, test, type Page } from '@playwright/test';

// قسم «سجلات التدقيق» على صفحة harness الحقيقية (AuditSection الحقيقي) بعميل
// Supabase محقون: لا شبكة ولا قاعدة بيانات. يُختبر زر إعادة التعيين بصلاحية
// ممنوحة/غير ممنوحة، نافذة التأكيد والإلغاء، الطلب الواحد، النجاح، ورفض الخادم.

test.use({ reducedMotion: 'reduce' });

const HARNESS = '[data-testid="audit-harness"]';
const RESET_OPEN = '[data-testid="audit-reset-open"]';
const CONFIRM = '[data-testid="console-confirm"]';
const CONFIRM_MESSAGE = '[data-testid="confirm-message"]';
const CONFIRM_ERROR = '[data-testid="confirm-error"]';
const CONFIRM_ACCEPT = '[data-testid="confirm-accept"]';
const CONFIRM_CANCEL = '[data-testid="confirm-cancel"]';
const ROW = '.aani-console-timeline__item';
const SEARCH = 'input[aria-label="بحث سجلات التدقيق"]';

const CONFIRM_TEXT =
  'هل أنت متأكد من إعادة تعيين سجلات التدقيق بالكامل؟ سيُحذف سجل التدقيق الإداري نهائياً ولا يمكن التراجع عن ذلك. لن تتأثر بيانات المستخدمين أو المنشورات أو الرسائل أو البلاغات أو بقية بيانات التطبيق.';

type RpcCall = { name: string; params: Record<string, unknown> };

async function openAudit(page: Page, query = ''): Promise<void> {
  await page.goto(`/admin-panel-test.html?dataset=audit${query}`);
  await expect(page.locator(HARNESS)).toBeVisible();
}

async function readResetCalls(page: Page): Promise<RpcCall[]> {
  return page.evaluate(() => {
    const calls = (
      window as unknown as { __aaniRpcCalls?: Array<{ name: string; params: Record<string, unknown> }> }
    ).__aaniRpcCalls ?? [];
    return calls
      .filter((call) => call.name === 'aani_admin_reset_audit_log')
      .map((call) => ({ name: call.name, params: call.params }));
  });
}

test('زر إعادة تعيين السجلات يظهر بجانب تحديث للمخوّل', async ({ page }) => {
  await openAudit(page);
  await expect(page.locator(ROW)).toHaveCount(2);

  const pagination = page.locator('.aani-console-pagination');
  const refresh = pagination.getByRole('button', { name: 'تحديث' });
  const reset = page.getByTestId('audit-reset-open');

  await expect(refresh).toBeVisible();
  await expect(reset).toBeVisible();
  await expect(reset).toHaveText('إعادة تعيين السجلات');
  await expect(reset).toHaveClass(/aani-console-button--danger/);
  expect(await pagination.getByTestId('audit-reset-open').count()).toBe(1);
});

test('فتح نافذة التأكيد يعرض النص الحرفي وزرّي التأكيد والإلغاء', async ({ page }) => {
  await openAudit(page);
  await page.getByTestId('audit-reset-open').click();

  await expect(page.locator(CONFIRM)).toBeVisible();
  await expect(page.locator(CONFIRM_MESSAGE)).toHaveText(CONFIRM_TEXT);
  await expect(page.locator(CONFIRM_ACCEPT)).toHaveText('إعادة التعيين');
  await expect(page.locator(CONFIRM_CANCEL)).toHaveText('إلغاء');
});

test('الإلغاء يغلق النافذة بلا RPC ولا حذف', async ({ page }) => {
  await openAudit(page);
  await expect(page.locator(ROW)).toHaveCount(2);

  await page.getByTestId('audit-reset-open').click();
  await expect(page.locator(CONFIRM)).toBeVisible();
  await page.locator(CONFIRM_CANCEL).click();

  await expect(page.locator(CONFIRM)).toHaveCount(0);
  expect(await readResetCalls(page)).toHaveLength(0);
  await expect(page.locator(ROW)).toHaveCount(2);
});

test('التأكيد يستدعي RPC مرة واحدة فقط بلا وسائط', async ({ page }) => {
  await openAudit(page);
  await page.getByTestId('audit-reset-open').click();
  await page.locator(CONFIRM_ACCEPT).click();

  await expect.poll(async () => (await readResetCalls(page)).length).toBe(1);
  const calls = await readResetCalls(page);
  expect(calls).toEqual([{ name: 'aani_admin_reset_audit_log', params: {} }]);
});

test('النجاح يفرغ القائمة ويعرض رسالة نجاح بالعدد ويعيد البحث والفلتر للافتراضي', async ({ page }) => {
  await openAudit(page);
  await expect(page.locator(ROW)).toHaveCount(2);

  // حالة غير افتراضية قبل إعادة التعيين: بحث وفلتر.
  await page.locator(SEARCH).fill('verify');
  await page.getByRole('tab', { name: 'الصلاحيات' }).click();
  await expect(page.locator(ROW)).toHaveCount(1);

  await page.getByTestId('audit-reset-open').click();
  await page.locator(CONFIRM_ACCEPT).click();

  await expect(page.locator(CONFIRM)).toHaveCount(0);
  await expect(page.getByText(/تمت إعادة تعيين سجلات التدقيق/)).toBeVisible();
  await expect(page.getByText(/حُذف 2 سجل/)).toBeVisible();
  await expect(page.locator(ROW)).toHaveCount(0);
  await expect(page.getByText('لا سجلات مطابقة.')).toBeVisible();
  await expect(page.locator(SEARCH)).toHaveValue('');
  await expect(page.getByRole('tab', { name: 'الكل' })).toHaveAttribute('aria-selected', 'true');
});

test('رفض الخادم يعرض الخطأ داخل النافذة ولا يغلقها ولا يفرغ القائمة', async ({ page }) => {
  await openAudit(page, '&audit-reset-fail=1');
  await expect(page.locator(ROW)).toHaveCount(2);

  await page.getByTestId('audit-reset-open').click();
  await page.locator(CONFIRM_ACCEPT).click();

  await expect(page.locator(CONFIRM)).toBeVisible();
  await expect(page.locator(CONFIRM_ERROR)).toBeVisible();
  await expect(page.locator(CONFIRM_ERROR)).toContainText('تعذّر إعادة تعيين سجلات التدقيق');
  await expect(page.locator(ROW)).toHaveCount(2);
  await expect(page.getByText(/تمت إعادة تعيين سجلات التدقيق/)).toHaveCount(0);
  expect(await readResetCalls(page)).toHaveLength(1);
});

test('إخفاء زر إعادة التعيين عند غياب admin.audit.read', async ({ page }) => {
  await openAudit(page, '-denied');
  await expect(page.getByText(/لا تملك صلاحية قراءة السجل/)).toBeVisible();
  await expect(page.locator(RESET_OPEN)).toHaveCount(0);
});

test('النقر المزدوج على التأكيد يرسل طلب حذف واحداً فقط', async ({ page }) => {
  await openAudit(page);
  await expect(page.locator(ROW)).toHaveCount(2);

  await page.getByTestId('audit-reset-open').click();
  await page.locator(CONFIRM_ACCEPT).evaluate((element) => {
    const button = element as HTMLButtonElement;
    button.click();
    button.click();
  });

  await expect.poll(async () => (await readResetCalls(page)).length).toBe(1);
  await expect(page.locator(ROW)).toHaveCount(0);
  expect(await readResetCalls(page)).toHaveLength(1);
});

test('Escape يغلق النافذة بلا RPC ولا حذف', async ({ page }) => {
  await openAudit(page);
  await expect(page.locator(ROW)).toHaveCount(2);

  await page.getByTestId('audit-reset-open').click();
  await expect(page.locator(CONFIRM)).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(page.locator(CONFIRM)).toHaveCount(0);
  expect(await readResetCalls(page)).toHaveLength(0);
  await expect(page.locator(ROW)).toHaveCount(2);
});

test('النقر خارج النافذة على الخلفية يغلقها بلا RPC ولا حذف', async ({ page }) => {
  await openAudit(page);
  await expect(page.locator(ROW)).toHaveCount(2);

  await page.getByTestId('audit-reset-open').click();
  await expect(page.locator(CONFIRM)).toBeVisible();
  await page.locator('[data-testid="confirm-overlay"]').click({ position: { x: 4, y: 4 } });

  await expect(page.locator(CONFIRM)).toHaveCount(0);
  expect(await readResetCalls(page)).toHaveLength(0);
  await expect(page.locator(ROW)).toHaveCount(2);
});

test('أثناء انتظار الخادم يُعطَّل الزرّان ولا يُرسل طلب ثانٍ ثم ينجح بعد اكتمال الاستجابة', async ({ page }) => {
  await openAudit(page, '&audit-reset-delay=1');
  await expect(page.locator(ROW)).toHaveCount(2);

  await page.getByTestId('audit-reset-open').click();
  await page.locator(CONFIRM_ACCEPT).click();

  const startedCount = () => page.evaluate(() => {
    const control = (window as unknown as {
      __aaniAuditReset?: { started: number; pending: number };
    }).__aaniAuditReset;
    return control?.started ?? 0;
  });
  await expect.poll(startedCount).toBe(1);
  await expect(page.locator(CONFIRM_ACCEPT)).toBeDisabled();
  await expect(page.locator(CONFIRM_CANCEL)).toBeDisabled();
  await expect(page.locator(CONFIRM)).toBeVisible();

  // نقر إضافي وEscape أثناء الانتظار: لا طلب ثانٍ ولا إغلاق.
  await page.locator(CONFIRM_ACCEPT).evaluate((element) => {
    const button = element as HTMLButtonElement;
    button.click();
    button.click();
  });
  await page.keyboard.press('Escape');
  await expect(page.locator(CONFIRM)).toBeVisible();
  expect(await startedCount()).toBe(1);
  await expect(page.locator(CONFIRM_CANCEL)).toBeDisabled();

  await page.evaluate(() => {
    (
      window as unknown as { __aaniAuditResetRelease?: () => void }
    ).__aaniAuditResetRelease?.();
  });

  await expect(page.locator(CONFIRM)).toHaveCount(0);
  await expect(page.getByText(/حُذف 2 سجل/)).toBeVisible();
  await expect(page.locator(ROW)).toHaveCount(0);
  expect(await readResetCalls(page)).toHaveLength(1);
});

test('السجل الفارغ: رسالة أن السجل كان فارغاً بالفعل بلا عدد محذوف موجب', async ({ page }) => {
  await openAudit(page, '&audit-empty=1');
  await expect(page.getByText('لا سجلات مطابقة.')).toBeVisible();
  await expect(page.locator(ROW)).toHaveCount(0);

  await page.getByTestId('audit-reset-open').click();
  await page.locator(CONFIRM_ACCEPT).click();

  await expect(page.locator(CONFIRM)).toHaveCount(0);
  await expect(page.getByText(/السجل كان فارغاً بالفعل ولم يُحذف أي سجل/)).toBeVisible();
  const bodyText = await page.locator('body').innerText();
  expect(bodyText).not.toMatch(/حُذف \d+ سجل/);
  await expect(page.locator(ROW)).toHaveCount(0);
  expect(await readResetCalls(page)).toHaveLength(1);
});
