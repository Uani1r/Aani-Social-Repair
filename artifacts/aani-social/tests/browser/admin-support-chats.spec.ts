import { expect, test, type Page } from '@playwright/test';

// قسم «طلبات الدعم» على صفحة harness الحقيقية (SupportChatsSection الحقيقي)
// بعميل Supabase محقون: لا شبكة ولا مشروع Supabase. يُختبر بصلاحية ممنوحة
// وبصلاحية غير ممنوحة دون أي حساب إنتاجي، ومسار المحادثة والرد والمرفقات
// وتحديث Realtime وحماية الصلاحية.

test.use({ reducedMotion: 'reduce' });

const HARNESS = '[data-testid="support-admin-harness"]';
const SIGNED_IMAGE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function openSupportSection(page: Page, dataset: 'support-chats' | 'support-chats-denied', query = ''): Promise<void> {
  await page.goto(`/admin-panel-test.html?dataset=${dataset}${query}`);
  await expect(page.locator(HARNESS)).toBeVisible();
}

async function installAttachmentRoute(page: Page): Promise<string[]> {
  const authHeaders: string[] = [];
  await page.route('**/api/support/admin/attachments/*/url', async (route) => {
    const authorization = route.request().headers()['authorization'] || '';
    authHeaders.push(authorization);
    if (authorization !== 'Bearer admin-test-token') {
      return route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: 'تتطلب هذه العملية صلاحية إدارة محادثات الدعم.' }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        url: SIGNED_IMAGE,
        expiresIn: 300,
        attachment: { id: 'support-attachment-1', fileName: 'screenshot.png', mimeType: 'image/png', fileSize: 2048 },
      }),
    });
  });
  return authHeaders;
}

test('صلاحية ممنوحة: قائمة الطلبات تفتح المحادثة، والرد يظهر كرسالة دعم، والمرفق محمي، وRealtime يحدّث الرسائل', async ({ page }) => {
  const attachmentAuth = await installAttachmentRoute(page);
  await openSupportSection(page, 'support-chats');

  // قائمة بسيطة: اسم المستخدم أو زائر + آخر رسالة + تاريخ آخر نشاط + الحالة.
  const row = page.getByTestId('support-admin-thread-row').first();
  await expect(row).toBeVisible();
  await expect(row).toContainText('زائر');
  await expect(row).toContainText('أحتاج مساعدة في الحساب');
  await expect(row).toContainText('بانتظار الدعم');
  await expect(page.getByText(/رسائل الدعم تظهر للمستخدم/)).toHaveCount(0);

  await row.click();

  // المحادثة تُفتح داخل اللوحة مباشرة مع زر عودة واضح، وبلا شروح أسفلها.
  const conversation = page.getByTestId('support-admin-conversation');
  await expect(conversation).toBeVisible();
  await expect(conversation.getByTestId('support-admin-back')).toHaveText('العودة إلى طلبات الدعم');
  const messages = conversation.getByTestId('support-admin-messages');
  await expect(messages.getByText('أحتاج مساعدة في الحساب')).toBeVisible();
  await expect(conversation.getByText(/بيانات المحادثة/)).toHaveCount(0);
  await expect(conversation.getByText(/رسائل الدعم تظهر للمستخدم/)).toHaveCount(0);

  // المرفق يُجلب عبر مسار الإدارة المحمي برمز الجلسة (لا رابط عام مكشوف).
  const attachmentImage = conversation.getByTestId('support-admin-attachment-image');
  await expect(attachmentImage).toBeVisible();
  expect(attachmentAuth.length).toBeGreaterThan(0);
  expect(attachmentAuth.every((value) => value === 'Bearer admin-test-token')).toBe(true);
  await expect(attachmentImage).toHaveAttribute('src', SIGNED_IMAGE);

  const replyInput = conversation.getByLabel('نص رد الدعم');
  await expect(replyInput).toBeVisible();
  await replyInput.fill('تم الرد من الدعم');

  // النقر المزدوج لا يرسل إلا مرة واحدة (حارس إرسال + مفتاح idempotency).
  const callsBefore = await page.evaluate(() => (
    (window as unknown as { __aaniRpcCalls?: Array<{ name: string }> }).__aaniRpcCalls ?? []
  ).filter((call) => call.name === 'aani_admin_support_reply').length);
  await page.getByTestId('support-admin-send').evaluate((element) => {
    const button = element as HTMLButtonElement;
    button.click();
    button.click();
  });
  const supportMessage = conversation.locator('[data-testid="support-admin-message"][data-sender="support"]');
  await conversation.getByTestId('support-admin-refresh').click();
  await expect(supportMessage.filter({ hasText: 'تم الرد من الدعم' })).toHaveCount(1);
  await expect(supportMessage.first()).toContainText('الدعم');
  await expect(supportMessage.first()).not.toContainText('admin');
  await expect(replyInput).toHaveValue('');
  const replyCalls = await page.evaluate(() => (
    (window as unknown as { __aaniRpcCalls?: Array<{ name: string; params?: Record<string, unknown> }> }).__aaniRpcCalls ?? []
  ).filter((call) => call.name === 'aani_admin_support_reply'));
  expect(replyCalls.length - callsBefore).toBe(1);

  // وصول الحدث لا يحدّث المحادثة تلقائياً.
  const detailsBefore = await page.evaluate(() => (
    (window as unknown as { __aaniRpcCalls?: Array<{ name: string }> }).__aaniRpcCalls ?? []
  ).filter((call) => call.name === 'aani_admin_support_thread').length);

  await page.evaluate(() => {
    (
      window as unknown as { __aaniSupportAdminPushUserMessage?: (body: string) => string }
    ).__aaniSupportAdminPushUserMessage?.('رسالة جديدة من المستخدم');
  });

  await expect(messages.getByText('رسالة جديدة من المستخدم')).toHaveCount(0);

  const detailsAfterRealtime = await page.evaluate(() => (
    (window as unknown as { __aaniRpcCalls?: Array<{ name: string }> }).__aaniRpcCalls ?? []
  ).filter((call) => call.name === 'aani_admin_support_thread').length);

  expect(detailsAfterRealtime).toBe(detailsBefore);

  // لا تظهر الرسالة إلا بعد الضغط على تحديث المحادثة.
  await conversation.getByTestId('support-admin-refresh').click();
  await expect(messages.getByText('رسالة جديدة من المستخدم')).toBeVisible();

  await expect.poll(async () => (
    await page.evaluate(() => (
      (window as unknown as { __aaniRpcCalls?: Array<{ name: string }> }).__aaniRpcCalls ?? []
    ).filter((call) => call.name === 'aani_admin_support_thread').length)
  )).toBe(detailsBefore + 1);

  // تغيير الحالة ثم العودة إلى قائمة الطلبات.
  await conversation.getByRole('button', { name: 'إغلاق', exact: true }).click();
  await expect(conversation.getByText('مغلقة').first()).toBeVisible();
  await conversation.getByTestId('support-admin-back').click();
  await expect(page.getByTestId('support-admin-list')).toBeVisible();
  await page.getByTestId('support-admin-list').getByRole('button', { name: /تحديث/ }).click();
  await expect(page.getByTestId('support-admin-thread-row').first()).toContainText('رسالة جديدة من المستخدم');
});

test('إعادة المحاولة بعد فشل الرد تستخدم المفتاح نفسه فلا تتكرر الرسالة', async ({ page }) => {
  await installAttachmentRoute(page);
  await openSupportSection(page, 'support-chats', '&support-reply-fail=1');
  await page.getByTestId('support-admin-thread-row').first().click();

  const conversation = page.getByTestId('support-admin-conversation');
  const replyInput = conversation.getByLabel('نص رد الدعم');
  await replyInput.fill('رد بعد إعادة المحاولة');
  await page.getByTestId('support-admin-send').click();
  await expect(conversation.getByText('تعذّر إرسال الرد الآن.')).toBeVisible();
  await expect(replyInput).toHaveValue('رد بعد إعادة المحاولة');

  await page.getByTestId('support-admin-send').click();
  const supportMessages = conversation.locator('[data-testid="support-admin-message"][data-sender="support"]');
  await expect(supportMessages.filter({ hasText: 'رد بعد إعادة المحاولة' })).toHaveCount(1);

  const keys = await page.evaluate(() => (
    (window as unknown as { __aaniRpcCalls?: Array<{ name: string; params?: Record<string, unknown> }> }).__aaniRpcCalls ?? []
  ).filter((call) => call.name === 'aani_admin_support_reply').map((call) => String(call.params?.p_idempotency_key ?? '')));
  expect(keys.length).toBe(2);
  expect(keys[0]).not.toBe('');
  expect(keys[0]).toBe(keys[1]);
});

test('صلاحية غير ممنوحة: يظهر حاجز عدم الصلاحية ولا تُستدعى القائمة ولا المرفقات', async ({ page }) => {
  const attachmentAuth = await installAttachmentRoute(page);
  await openSupportSection(page, 'support-chats-denied');
  await expect(page.getByText(/لا تملك صلاحية إدارة طلبات الدعم/)).toBeVisible();
  await expect(page.getByLabel('نص رد الدعم')).toHaveCount(0);
  await expect(page.getByTestId('support-admin-thread-row')).toHaveCount(0);
  const listCalls = await page.evaluate(() => (
    (window as unknown as { __aaniRpcCalls?: Array<{ name: string }> }).__aaniRpcCalls ?? []
  ).filter((call) => call.name === 'aani_admin_support_threads').length);
  expect(listCalls).toBe(0);
  expect(attachmentAuth).toEqual([]);
});
