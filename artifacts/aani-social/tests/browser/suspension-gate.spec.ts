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

test('فشل التحقق يبقي البوابة مغلقة (fail-closed) بخطأ حقيقي', async ({ page }) => {
  await page.goto('/suspension-gate-test.html?mode=fail');
  await expect(gate(page)).toHaveAttribute('data-gate', 'verification_error');
  await expect(gate(page)).toHaveAttribute('data-error', 'تعذّر الاتصال بالخادم');
});
