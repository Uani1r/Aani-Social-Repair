import { expect, test, type Page } from '@playwright/test';

// قسم «محادثات الدعم» على صفحة harness الحقيقية (SupportChatsSection الحقيقي)
// بعميل Supabase محقون: لا شبكة ولا مشروع Supabase. يُختبر بصلاحية ممنوحة
// وبصلاحية غير ممنوحة دون أي حساب إنتاجي.

test.use({ reducedMotion: 'reduce' });

const HARNESS = '[data-testid="support-admin-harness"]';

async function openSupportSection(page: Page, dataset: 'support-chats' | 'support-chats-denied'): Promise<void> {
  await page.goto(`/admin-panel-test.html?dataset=${dataset}`);
  await expect(page.locator(HARNESS)).toBeVisible();
}

test('صلاحية ممنوحة: تظهر قائمة محادثات الدعم ويمكن فتحها والرد وتغيير الحالة', async ({ page }) => {
  await openSupportSection(page, 'support-chats');

  const row = page.getByRole('button', { name: /أحتاج مساعدة في الحساب/ });
  await expect(row).toBeVisible();
  await row.click();

  const modal = page.getByTestId('console-modal');
  await expect(modal).toBeVisible();
  const replyInput = modal.getByLabel('نص رد الدعم');
  await expect(replyInput).toBeVisible();
  await expect(modal.getByText('أحتاج مساعدة في الحساب')).toBeVisible();

  await replyInput.fill('تم الرد من الدعم');
  await modal.getByRole('button', { name: 'إرسال الرد' }).click();
  await expect(modal.getByText('تم الرد من الدعم')).toBeVisible({ timeout: 10_000 });

  const callsBefore = await page.evaluate(() => (
    (window as unknown as { __aaniRpcCalls?: Array<{ name: string }> }).__aaniRpcCalls ?? []
  ).filter((call) => call.name === 'aani_admin_support_set_status').length);
  await modal.getByRole('button', { name: 'إغلاق', exact: true }).click();
  await expect.poll(async () => (
    await page.evaluate(() => (
      (window as unknown as { __aaniRpcCalls?: Array<{ name: string }> }).__aaniRpcCalls ?? []
    ).filter((call) => call.name === 'aani_admin_support_set_status').length)
  )).toBeGreaterThan(callsBefore);
  await expect(modal.getByText('مغلقة').first()).toBeVisible();
});

test('صلاحية غير ممنوحة: يظهر حاجز عدم الصلاحية ولا تُستدعى قائمة المحادثات', async ({ page }) => {
  await openSupportSection(page, 'support-chats-denied');
  await expect(page.getByText(/لا تملك صلاحية إدارة محادثات الدعم/)).toBeVisible();
  await expect(page.getByLabel('نص رد الدعم')).toHaveCount(0);
  const listCalls = await page.evaluate(() => (
    (window as unknown as { __aaniRpcCalls?: Array<{ name: string }> }).__aaniRpcCalls ?? []
  ).filter((call) => call.name === 'aani_admin_support_threads').length);
  expect(listCalls).toBe(0);
});
