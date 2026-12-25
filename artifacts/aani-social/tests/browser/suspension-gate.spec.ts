import { expect, test, type Page } from '@playwright/test';

// The harness runs the real useMySuspension hook, the real suspension gate and
// the real admin-panel client wrapper, with a custom client injected. That client
// records the RPC it receives, so this spec proves the app sends
// aani_admin_my_suspension once a session user id exists — with no network.
const gate = (page: Page) => page.locator('[data-testid="suspension-gate"]');

test('بعد توفر جلسة يرسل التطبيق aani_admin_my_suspension مرة واحدة', async ({ page }) => {
  await page.goto('/suspension-gate-test.html');
  await expect(gate(page)).toHaveAttribute('data-gate', 'none');
  await expect(gate(page)).toHaveAttribute('data-rpc', 'aani_admin_my_suspension');
  await expect(gate(page)).toHaveAttribute('data-calls', '1');
});

test('مستخدم غير معطّل يجتاز البوابة عبر العميل المخصص', async ({ page }) => {
  await page.goto('/suspension-gate-test.html');
  await expect(gate(page)).toHaveAttribute('data-state', 'not_suspended');
  await expect(gate(page)).toHaveAttribute('data-error', '');
  const calls = await page.evaluate(
    () => (window as unknown as { __suspensionRpcCalls?: string[] }).__suspensionRpcCalls ?? [],
  );
  expect(calls).toEqual(['aani_admin_my_suspension']);
});

test('الحساب الإداري المعطّل لا يتجاوز البوابة', async ({ page }) => {
  await page.goto('/suspension-gate-test.html?mode=suspended');
  await expect(gate(page)).toHaveAttribute('data-account', 'admin');
  await expect(gate(page)).toHaveAttribute('data-gate', 'suspended');
});

test('فشل التحقق بسبب الشبكة لا يعرض شاشة حظر ويبقي الحالة error', async ({ page }) => {
  await page.goto('/suspension-gate-test.html?mode=fail');
  await expect(gate(page)).toHaveAttribute('data-gate', 'none');
  await expect(gate(page)).toHaveAttribute('data-state', 'error');
  await expect(gate(page)).toHaveAttribute('data-error', 'تعذّر الاتصال بالخادم');
});

test('رفض TypeError: Load failed يُلتقط بلا وعد غير معالج ولا تعليق للتحميل', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(`${error.name}: ${error.message}`));
  await page.goto('/suspension-gate-test.html?mode=throw');
  await expect(gate(page)).toHaveAttribute('data-gate', 'none');
  await expect(gate(page)).toHaveAttribute('data-state', 'error');
  await expect(gate(page)).toHaveAttribute('data-error', 'Load failed');
  await page.waitForTimeout(200);
  const unhandled = await page.evaluate(
    () => (window as unknown as { __suspensionUnhandled?: string[] }).__suspensionUnhandled ?? [],
  );
  expect(unhandled).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('عودة الاتصال تعيد التحقق وتُحدّث الحالة من الخادم', async ({ page }) => {
  await page.goto('/suspension-gate-test.html?mode=recover');
  await expect(gate(page)).toHaveAttribute('data-gate', 'none');
  await expect(gate(page)).toHaveAttribute('data-state', 'error');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(gate(page)).toHaveAttribute('data-calls', '2', { timeout: 5000 });
  await expect(gate(page)).toHaveAttribute('data-state', 'not_suspended');
  await expect(gate(page)).toHaveAttribute('data-error', '');
  await expect(gate(page)).toHaveAttribute('data-gate', 'none');
});


test('تبديل الحساب دون تسجيل خروج يعيد التحقق، ونتيجة الحساب السابق المتأخرة تُهمَل', async ({ page }) => {
  await page.goto('/suspension-gate-test.html?mode=switch');
  // طلبان: A (متأخر 400ms) ثم B — والنتيجة المعروضة هي نتيجة B وحدها.
  await expect(gate(page)).toHaveAttribute('data-calls', '2', { timeout: 15000 });
  await expect(gate(page)).toHaveAttribute('data-user', 'a0000000-0000-4000-8000-000000000004');
  await expect(gate(page)).toHaveAttribute('data-gate', 'suspended');
  // بعد وصول نتيجة A المتأخرة تبقى البوابة على نتيجة B (لا تطمسها).
  await page.waitForTimeout(700);
  await expect(gate(page)).toHaveAttribute('data-gate', 'suspended');
  await expect(gate(page)).toHaveAttribute('data-state', 'suspended');
  await expect(gate(page)).toHaveAttribute('data-error', '');
});

test('تسجيل الخروج أثناء التحقق يمنع نتيجة الطلب القديم من تحديث البوابة', async ({ page }) => {
  await page.goto('/suspension-gate-test.html?mode=signout');
  await expect(gate(page)).toHaveAttribute('data-user', '');
  await expect(gate(page)).toHaveAttribute('data-gate', 'none');
  // نتيجة الحساب السابق تصل بعد الخروج (400ms) ولا تغيّر الحالة ولا تُظهر خطأً.
  await page.waitForTimeout(700);
  await expect(gate(page)).toHaveAttribute('data-gate', 'none');
  await expect(gate(page)).toHaveAttribute('data-state', 'not_suspended');
  await expect(gate(page)).toHaveAttribute('data-error', '');
});
