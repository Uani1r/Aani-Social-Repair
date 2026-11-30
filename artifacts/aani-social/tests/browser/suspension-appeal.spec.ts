import { Buffer } from 'node:buffer';

import { expect, test, type Page } from '@playwright/test';

// The harness runs the real SuspensionScreen with a custom Supabase client
// injected: storage uploads and RPC calls are recorded in the page and answered
// locally, so these tests prove the real screen path with no network.
const PHONE_ID = 'a0000000-0000-4000-8000-000000000004';
const screen = (page: Page) => page.locator('[data-testid="suspension-screen"]');
const png = (name = 'photo.png') => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
});

const uploads = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __appealUploads?: string[] }).__appealUploads ?? [],
  );
const calls = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __appealCalls?: Array<{ name: string; params: Record<string, unknown> }> })
        .__appealCalls ?? [],
  );

test.describe('حساب معطّل — عرض الهاتف 390px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('صفحة الحالة: الاسم والسبب الحقيقي وزر طلب المراجعة بلا مهلة وهمية', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html');
    await expect(screen(page)).toHaveAttribute('data-page', 'status');
    await expect(page.getByTestId('suspension-account-name')).toHaveText('المستخدم الرابع');
    await expect(page.getByTestId('suspension-reason-text')).toHaveText('إساءة متكررة في النشر');
    await expect(page.getByTestId('suspension-appeal-button')).toBeVisible();
    await expect(page.getByTestId('suspension-signout')).toBeVisible();

    const text = await screen(page).innerText();
    // لا تُعرض مهلة مراجعة لم تُطبَّق فعلياً في النظام.
    expect(text).not.toContain('30 يوماً');
    expect(text).not.toContain('30 يوم');
    expect(text).toContain('لم تُحذف');

    // لا تمرير أفقي على عرض الهاتف.
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(fits).toBe(true);
  });

  test('صفحة الطلب: النص والأخطاء والمرفق والمعاينة والإرسال الحقيقي', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html');
    await page.getByTestId('suspension-appeal-button').click();
    await expect(screen(page)).toHaveAttribute('data-page', 'form');
    await expect(page.getByTestId('suspension-back')).toBeVisible();

    // نص أقل من 5 أحرف: الإرسال معطّل.
    await page.getByTestId('suspension-reason').fill('أ ب ج');
    await expect(page.getByTestId('suspension-submit')).toBeDisabled();

    // ملف غير صورة: خطأ عربي ظاهر ولا معاينة.
    await page.getByTestId('suspension-file-input').setInputFiles({
      name: 'note.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not an image'),
    });
    await expect(page.getByTestId('suspension-error')).toContainText('PNG');
    await expect(page.getByTestId('suspension-preview')).toHaveCount(0);

    // صورة أكبر من 10 ميجابايت: مرفوضة.
    await page.getByTestId('suspension-file-input').setInputFiles({
      name: 'big.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
    });
    await expect(page.getByTestId('suspension-error')).toContainText('10');

    // صورة صالحة: معاينة، وإزالة، ثم رفع وإرسال فعلي إلى الخادم.
    await page.getByTestId('suspension-file-input').setInputFiles(png());
    await expect(page.getByTestId('suspension-preview')).toBeVisible();
    await page.getByTestId('suspension-remove-file').click();
    await expect(page.getByTestId('suspension-preview')).toHaveCount(0);
    await page.getByTestId('suspension-file-input').setInputFiles(png('support.png'));

    await page.getByTestId('suspension-reason').fill('سبب اعتراض واضح على التعطيل');
    await expect(page.getByTestId('suspension-submit')).toBeEnabled();
    await page.getByTestId('suspension-submit').click();

    await expect(screen(page)).toHaveAttribute('data-page', 'pending');
    await expect(page.getByTestId('suspension-pending')).toContainText('قيد المراجعة');

    const paths = await uploads(page);
    expect(paths).toHaveLength(1);
    // المسار: مجلد صاحب الجلسة وحده ثم اسم عشوائي بامتداد الصورة.
    expect(paths[0].startsWith(`${PHONE_ID}/`)).toBe(true);
    expect(paths[0]).toMatch(/\.png$/);

    const recorded = await calls(page);
    expect(recorded.map((call) => call.name)).toEqual(['aani_admin_submit_appeal']);
    expect(recorded[0].params).toMatchObject({
      p_reason: 'سبب اعتراض واضح على التعطيل',
      p_attachment_path: paths[0],
    });
    // العميل لا يحدّد التعطيل ولا صاحبه.
    expect(recorded[0].params).not.toHaveProperty('p_suspension_id');
    expect(recorded[0].params).not.toHaveProperty('p_user_id');
  });

  test('صفحة قيد المراجعة: الشارة والتاريخ ومنع طلب جديد', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html?state=pending');
    await expect(screen(page)).toHaveAttribute('data-page', 'pending');
    await expect(page.getByTestId('suspension-pending')).toContainText('قيد المراجعة');
    await expect(screen(page)).toContainText('استُلم طلبك');
    await expect(screen(page)).toContainText('لا يمكن إرسال طلب جديد');
  });

  test('نتيجة الرفض: السبب المكتوب والتعطيل المستمر', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html?state=rejected');
    await expect(screen(page)).toHaveAttribute('data-page', 'result');
    await expect(page.getByTestId('suspension-result')).toHaveAttribute('data-status', 'rejected');
    await expect(page.getByTestId('suspension-result')).toContainText('تم رفض طلب المراجعة');
    await expect(page.getByTestId('suspension-result-message')).toHaveText('مخالفة سياسة النشر');
  });

  test('نتيجة القبول: إعادة الحساب إلى حالته الطبيعية', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html?state=accepted');
    await expect(screen(page)).toHaveAttribute('data-page', 'result');
    await expect(page.getByTestId('suspension-result')).toHaveAttribute('data-status', 'accepted');
    await expect(page.getByTestId('suspension-result')).toContainText('تم قبول طلب المراجعة');
  });
});

test.describe('حساب معطّل — عرض سطح المكتب', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('الصفحة تبقى بنفس الهوية البصرية ومتمركزة على الشاشة الكبيرة', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html');
    await expect(screen(page)).toBeVisible();
    await expect(page.getByTestId('suspension-reason-text')).toHaveText('إساءة متكررة في النشر');

    const panel = await page.locator('.aani-susp__panel').boundingBox();
    expect(panel).not.toBeNull();
    expect(panel!.width).toBeLessThanOrEqual(560);

    const background = await screen(page).evaluate(
      (element) => window.getComputedStyle(element).backgroundColor,
    );
    expect(background).toBe('rgb(0, 0, 0)');
  });
});
