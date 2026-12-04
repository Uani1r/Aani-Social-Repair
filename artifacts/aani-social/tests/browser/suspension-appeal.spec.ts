import { Buffer } from 'node:buffer';

import { expect, test, type Page } from '@playwright/test';

// The harness runs the real SuspensionScreen (real form, real validation, real
// storage upload and RPC wrappers) with a custom Supabase client injected: the
// page records what is uploaded and called and answers locally. Nothing reaches
// Supabase. Pages, colours and sizes follow the approved visual reference.
const PHONE_ID = 'a0000000-0000-4000-8000-000000000004';
const screen = (page: Page) => page.locator('[data-testid="suspension-screen"]');
const png = () => ({
  name: 'photo.png',
  mimeType: 'image/png',
  buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
});
const pdf = () => ({
  name: 'report.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n%\xd8\xa7\xd9\x86\xd9\x8a\n', 'latin1'),
});

const uploads = (page: Page) =>
  page.evaluate(() => (window as unknown as { __appealUploads?: string[] }).__appealUploads ?? []);
const calls = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __appealCalls?: Array<{ name: string; params: Record<string, unknown> }> })
        .__appealCalls ?? [],
  );

async function fillValidAppeal(page: Page) {
  await page.getByTestId('suspension-appeal-button').click();
  await expect(screen(page)).toHaveAttribute('data-page', 'form');
  await page.getByTestId('suspension-reason').fill('سبب اعتراض واضح على التعطيل');
  await page.getByTestId('suspension-file-input').setInputFiles(png());
  await expect(page.getByTestId('suspension-preview')).toBeVisible();
}

test.describe('الحساب المعطّل — iPhone 390px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('صفحة الحالة: الهوية والسبب الحقيقي وزر طلب المراجعة', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html');
    await expect(screen(page)).toHaveAttribute('data-page', 'status');
    await expect(page.getByTestId('suspension-account-name')).toHaveText('المستخدم الرابع');
    await expect(page.getByTestId('suspension-account-handle')).toHaveText('@user4');
    await expect(page.getByTestId('suspension-title')).toHaveText('تم تعليق حسابك');
    await expect(page.getByTestId('suspension-reason')).toHaveText('إساءة متكررة في النشر');
    await expect(page.getByTestId('suspension-appeal-button')).toHaveText('طلب مراجعة');
    await expect(page.getByTestId('suspension-signout')).toBeVisible();

    // المهلة من قاعدة البيانات وحدها: لا تُعرض 30 يوماً بلا سياسة مطبقة.
    const deadline = await page.getByTestId('suspension-deadline').innerText();
    expect(deadline).not.toContain('30 يوم');

    // صورة الحساب بنمط المرجع: دائرية 100px بإطار أبيض على الهاتف.
    const avatar = page.locator('.aani-susp__avatar');
    const size = await avatar.evaluate((element) => window.getComputedStyle(element).width);
    expect(size).toBe('100px');
    const border = await avatar.evaluate((element) => window.getComputedStyle(element).borderTopWidth);
    expect(border).toBe('3px');

    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(fits).toBe(true);
  });

  test('صفحة الطعن: النص والمرفق والأخطاء داخل الواجهة', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html');
    await page.getByTestId('suspension-appeal-button').click();
    await expect(screen(page)).toHaveAttribute('data-page', 'form');
    await expect(page.getByTestId('suspension-back')).toBeVisible();
    await expect(page.getByTestId('suspension-dropzone')).toContainText('أضف صورة');

    // بلا نص ولا مرفق: خطأان داخليان ولا طلب يُرسل.
    await page.getByTestId('suspension-submit').click();
    await expect(page.getByTestId('suspension-reason-error')).toContainText('5');
    await expect(page.getByTestId('suspension-file-error')).toContainText('مستند');
    expect(await uploads(page)).toHaveLength(0);

    // ملف غير صورة: رسالة الأنواع المسموحة.
    await page.getByTestId('suspension-file-input').setInputFiles({
      name: 'note.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not an image'),
    });
    await expect(page.getByTestId('suspension-file-error')).toContainText('PNG');

    // أكبر من 10 ميجابايت: مرفوض.
    await page.getByTestId('suspension-file-input').setInputFiles({
      name: 'big.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
    });
    await expect(page.getByTestId('suspension-file-error')).toContainText('10');

    // صورة صالحة: معاينة ثم إزالة ثم استبدال.
    await page.getByTestId('suspension-file-input').setInputFiles(png());
    await expect(page.getByTestId('suspension-preview')).toBeVisible();
    await expect(page.getByTestId('suspension-preview')).toContainText('photo.png');
    await page.getByTestId('suspension-remove-file').click();
    await expect(page.getByTestId('suspension-preview')).toHaveCount(0);
    await page.getByTestId('suspension-file-input').setInputFiles(png());

    await page.getByTestId('suspension-reason').fill('سبب اعتراض واضح على التعطيل');

    // الإرسال: رفع إلى مجلد صاحب الجلسة ثم RPC الخادمي ثم صفحة قيد المراجعة.
    await page.getByTestId('suspension-submit').click();
    await expect(screen(page)).toHaveAttribute('data-page', 'pending', { timeout: 15_000 });
    await expect(page.getByTestId('suspension-pending')).toContainText('قيد المراجعة');
    await expect(page.getByTestId('suspension-toast')).toHaveAttribute('data-visible', 'true');
    await expect(page.getByTestId('suspension-toast')).toContainText('تم استلام طلب المراجعة');

    const paths = await uploads(page);
    expect(paths).toHaveLength(1);
    expect(paths[0].startsWith(`${PHONE_ID}/`)).toBe(true);
    expect(paths[0]).toMatch(/\.png$/);

    const recorded = await calls(page);
    expect(recorded.map((call) => call.name)).toEqual(['aani_admin_submit_appeal']);
    expect(recorded[0].params).toMatchObject({
      p_reason: 'سبب اعتراض واضح على التعطيل',
      p_attachment_path: paths[0],
    });
    expect(recorded[0].params).not.toHaveProperty('p_suspension_id');
    expect(recorded[0].params).not.toHaveProperty('p_user_id');
  });

  test('مستند PDF: يُرفع ويُقدَّم بالمسار نفسه ويُعرض باسمه', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html');
    await page.getByTestId('suspension-appeal-button').click();
    await page.getByTestId('suspension-reason').fill('سبب اعتراض واضح مع مستند داعم');
    await page.getByTestId('suspension-file-input').setInputFiles(pdf());

    // مستند: لا معاينة صورة، ويُعرض اسمه.
    await expect(page.getByTestId('suspension-preview')).toBeVisible();
    await expect(page.getByTestId('suspension-preview-name')).toContainText('report.pdf');
    await expect(page.getByTestId('suspension-preview').locator('img')).toHaveCount(0);

    await page.getByTestId('suspension-submit').click();
    await expect(screen(page)).toHaveAttribute('data-page', 'pending', { timeout: 15_000 });

    const paths = await uploads(page);
    expect(paths).toHaveLength(1);
    expect(paths[0].startsWith(`${PHONE_ID}/`)).toBe(true);
    expect(paths[0]).toMatch(/\.pdf$/);

    const recorded = await calls(page);
    expect(recorded.map((call) => call.name)).toEqual(['aani_admin_submit_appeal']);
    expect(recorded[0].params).toMatchObject({ p_attachment_path: paths[0] });
  });

  test('حالة التحميل أثناء الإرسال ثم النجاح', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html?slow=1');
    await fillValidAppeal(page);
    await page.getByTestId('suspension-submit').click();
    await expect(page.getByTestId('suspension-submit')).toBeDisabled();
    await expect(page.getByTestId('suspension-submit')).toHaveText('جارٍ الإرسال...');
    await expect(screen(page)).toHaveAttribute('data-page', 'pending', { timeout: 15_000 });
  });

  test('حالة الخطأ: رفض الخادم يظهر بالعربية ويبقي الطلب مفتوحاً', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html?rpc=error');
    await fillValidAppeal(page);
    await page.getByTestId('suspension-submit').click();
    await expect(page.getByTestId('suspension-server-error')).toContainText('تعذّر تنفيذ الطلب');
    await expect(screen(page)).toHaveAttribute('data-page', 'form');
  });

  test('صفحة قيد المراجعة: الشارة والتاريخ ومنع طلب جديد', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html?state=pending');
    await expect(screen(page)).toHaveAttribute('data-page', 'pending');
    await expect(page.getByTestId('suspension-pending')).toContainText('قيد المراجعة');
    await expect(page.getByTestId('suspension-pending')).toContainText('تم استلام طلب المراجعة');
    await expect(page.getByTestId('suspension-pending')).toContainText('لا يمكنك إرسال طلب مراجعة جديد');
    await expect(page.getByTestId('suspension-pending-meta')).toBeVisible();

    // النقطة النابضة كما في المرجع.
    const animation = await page
      .locator('.aani-susp__dot')
      .evaluate((element) => window.getComputedStyle(element).animationName);
    expect(animation).toBe('aani-susp-pulse');

    // الحالة تبقى بعد Refresh (من الخادم لا من محلي).
    await page.reload();
    await expect(screen(page)).toHaveAttribute('data-page', 'pending');
  });

  test('رفض الطعن يعيد صفحة التعطيل الأصلية ويسمح بطعن جديد', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html?state=rejected');

    // الرفض لا يلغي التعطيل: صفحة الحالة الأصلية تعود بالسبب وزر الطلب.
    await expect(screen(page)).toHaveAttribute('data-page', 'status');
    await expect(page.getByTestId('suspension-title')).toHaveText('تم تعليق حسابك');
    await expect(page.getByTestId('suspension-reason')).toHaveText('إساءة متكررة في النشر');
    await expect(page.getByTestId('suspension-appeal-button')).toHaveText('طلب مراجعة');
    await expect(page.getByTestId('suspension-appeal-button')).toHaveAttribute('data-pending', 'false');
    await expect(page.getByTestId('suspension-signout')).toBeVisible();

    // طعن جديد بعد رفض السابق: النموذج ثم الرفع ثم الطلب الخادمي.
    await page.getByTestId('suspension-appeal-button').click();
    await expect(screen(page)).toHaveAttribute('data-page', 'form');
    await page.getByTestId('suspension-reason').fill('رفض سابق غير مبرر وأطلب مراجعة جديدة');
    await page.getByTestId('suspension-file-input').setInputFiles(png());
    await page.getByTestId('suspension-submit').click();
    await expect(screen(page)).toHaveAttribute('data-page', 'pending', { timeout: 15_000 });

    const paths = await uploads(page);
    expect(paths).toHaveLength(1);
    const recorded = await calls(page);
    expect(recorded.map((call) => call.name)).toEqual(['aani_admin_submit_appeal']);
    expect(recorded[0].params).toMatchObject({ p_attachment_path: paths[0] });
  });

  test('نتيجة القبول: إعادة الحساب إلى حالته الطبيعية', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html?state=accepted');
    await expect(screen(page)).toHaveAttribute('data-page', 'result');
    await expect(page.getByTestId('suspension-result')).toHaveAttribute('data-status', 'accepted');
    await expect(page.getByTestId('suspension-result-title')).toHaveText('تم قبول طلب المراجعة');
    await expect(page.getByTestId('suspension-result')).toContainText('يُفتح التطبيق تلقائياً');
  });
});

test.describe('الحساب المعطّل — سطح المكتب', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('نفس الهوية البصرية ومتمركزة على الشاشة الكبيرة', async ({ page }) => {
    await page.goto('/suspension-appeal-test.html');
    await expect(screen(page)).toBeVisible();

    const background = await screen(page).evaluate(
      (element) => window.getComputedStyle(element).backgroundColor,
    );
    expect(background).toBe('rgb(0, 0, 0)');

    // الصورة 118px بإطار أبيض 3px، والاسم 27px كما في المرجع.
    const avatar = page.locator('.aani-susp__avatar');
    expect(await avatar.evaluate((element) => window.getComputedStyle(element).width)).toBe('118px');
    expect(
      await avatar.evaluate((element) => window.getComputedStyle(element).borderTopWidth),
    ).toBe('3px');
    expect(
      await page
        .getByTestId('suspension-account-name')
        .evaluate((element) => window.getComputedStyle(element).fontSize),
    ).toBe('27px');

    const view = await page.locator('.aani-susp__view').boundingBox();
    expect(view).not.toBeNull();
    expect(view!.width).toBeLessThanOrEqual(520);

    // الزر الأبيض الدائري بنص أسود.
    const button = page.getByTestId('suspension-appeal-button');
    expect(await button.evaluate((element) => window.getComputedStyle(element).backgroundColor)).toBe(
      'rgb(255, 255, 255)',
    );
    expect(await button.evaluate((element) => window.getComputedStyle(element).color)).toBe(
      'rgb(0, 0, 0)',
    );
    expect(
      await button.evaluate((element) => window.getComputedStyle(element).borderTopLeftRadius),
    ).toBe('50px');
  });
});



// ——— تجهيز الصورة: الإرسال أثناء الضغط وتبديل الملفات السريع ———
// السباق كان يسمح بإرسال ملف اختيار سابق، أو باستبدال معاينة الأحدث بنتيجة
// اختيار قديم. الاختبار يحسم التوقيت بنفسه عبر تجهيز محقون في الـharness
// (window.__appealPrepareDelay / __appealPrepareDelays بالاسم)، فيُفتح المساران
// في كل تشغيل، لا بالحظ. الرفع وRPC نفس المسار الحقيقي (Supabase محقون).
const preparing = (page: Page) => page.getByTestId('suspension-preparing');
const submitButton = (page: Page) => page.getByTestId('suspension-submit');
const previewName = (page: Page) => page.getByTestId('suspension-preview-name');
const uploadedDetails = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __appealUploadDetails?: Array<{ path: string; name: string; size: number; type: string }>;
        }
      ).__appealUploadDetails ?? [],
  );
const namedPng = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
});

async function openAppealForm(page: Page): Promise<void> {
  await page.goto('/suspension-appeal-test.html');
  await page.getByTestId('suspension-appeal-button').click();
  await expect(screen(page)).toHaveAttribute('data-page', 'form');
  await page.getByTestId('suspension-reason').fill('سبب اعتراض واضح على التعطيل');
}

async function setPrepareDelay(page: Page, delay: number): Promise<void> {
  await page.evaluate((value) => {
    (window as unknown as { __appealPrepareDelay?: number }).__appealPrepareDelay = value;
  }, delay);
}

async function setPrepareDelays(page: Page, delays: Record<string, number>): Promise<void> {
  await page.evaluate((value) => {
    (window as unknown as { __appealPrepareDelays?: Record<string, number> }).__appealPrepareDelays =
      value;
  }, delays);
}

test.describe('تجهيز الصورة — سباق الاختيار والضغط', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('الإرسال أثناء الضغط: حالة واضحة وزر معطّل ولا طلب', async ({ page }) => {
    await openAppealForm(page);
    await setPrepareDelay(page, 1200);
    await page.getByTestId('suspension-file-input').setInputFiles(namedPng('photo.png'));

    // 1) حالة واضحة أثناء التجهيز، ولا معاينة ولا ملف جاهز.
    await expect(preparing(page)).toBeVisible();
    await expect(preparing(page)).toHaveAttribute('role', 'status');
    await expect(preparing(page)).toContainText('جارٍ تجهيز الصورة');
    await expect(page.getByTestId('suspension-preview')).toHaveCount(0);

    // 2) زر الإرسال معطّل حتى ينتهي الضغط والتحقق.
    await expect(submitButton(page)).toBeDisabled();
    await expect(submitButton(page)).toHaveText('جارٍ التجهيز...');

    // محاولة إرسال حقيقية أثناء التجهيز (Ctrl+Enter): لا رفع ولا استدعاء
    // ولا خطأ «أرفق ملفاً» يظهر قبل أن يصبح الملف جاهزاً.
    await page.getByTestId('suspension-reason').focus();
    await page.keyboard.press('Control+Enter');
    expect(await uploads(page)).toHaveLength(0);
    expect(await calls(page)).toHaveLength(0);
    await expect(page.getByTestId('suspension-file-error')).toHaveCount(0);
    await expect(screen(page)).toHaveAttribute('data-page', 'form');

    // بعد انتهاء التجهيز: الملف جاهز والزر متاح والإرسال يعمل.
    await expect(previewName(page)).toHaveText('photo.png', { timeout: 10_000 });
    await expect(preparing(page)).toHaveCount(0);
    await expect(submitButton(page)).toHaveText('إرسال الطلب');
    await expect(submitButton(page)).toBeEnabled();

    await submitButton(page).click();
    await expect(screen(page)).toHaveAttribute('data-page', 'pending', { timeout: 15_000 });
    expect(await uploads(page)).toHaveLength(1);
  });

  test('تبديل الملفات بسرعة: الأحدث وحده يفوز ولا يُرسل السابق', async ({ page }) => {
    await openAppealForm(page);
    // الاختيار الأول بطيء والثاني سريع: نتيجته تصل بعد الأحدث.
    await setPrepareDelays(page, { 'first.png': 1200, 'second.png': 250 });

    await page.getByTestId('suspension-file-input').setInputFiles(namedPng('first.png'));
    await expect(preparing(page)).toBeVisible();
    await page.getByTestId('suspension-file-input').setInputFiles(namedPng('second.png'));

    await expect(previewName(page)).toHaveText('second.png', { timeout: 10_000 });
    // 4) نتيجة الاختيار الأول تصل الآن: لا تستبدل اختياراً أحدث.
    await page.waitForTimeout(1400);
    await expect(previewName(page)).toHaveText('second.png');
    await expect(preparing(page)).toHaveCount(0);
    await expect(page.getByTestId('suspension-file-error')).toHaveCount(0);

    await submitButton(page).click();
    await expect(screen(page)).toHaveAttribute('data-page', 'pending', { timeout: 15_000 });
    const details = await uploadedDetails(page);
    expect(details).toHaveLength(1);
    expect(details[0].name).toBe('second.png');
    const recorded = await calls(page);
    expect(recorded.map((call) => call.name)).toEqual(['aani_admin_submit_appeal']);
    expect(recorded[0].params).toMatchObject({ p_attachment_path: details[0].path });
  });

  test('اختيار بديل بعد الجاهزية: الملف السابق لا يُرسل', async ({ page }) => {
    await openAppealForm(page);
    await page.getByTestId('suspension-file-input').setInputFiles(namedPng('first.png'));
    await expect(previewName(page)).toHaveText('first.png');
    await expect(submitButton(page)).toBeEnabled();

    // 3) اختيار ملف بديل: الملف السابق يُمحى فوراً ولا يُرسل.
    await setPrepareDelay(page, 1200);
    await page.getByTestId('suspension-file-input').setInputFiles(namedPng('second.png'));
    await expect(preparing(page)).toBeVisible();
    await expect(page.getByTestId('suspension-preview')).toHaveCount(0);
    await expect(submitButton(page)).toBeDisabled();

    await page.getByTestId('suspension-reason').focus();
    await page.keyboard.press('Control+Enter');
    expect(await uploads(page)).toHaveLength(0);
    expect(await calls(page)).toHaveLength(0);
    await expect(screen(page)).toHaveAttribute('data-page', 'form');

    await expect(previewName(page)).toHaveText('second.png', { timeout: 10_000 });
    await submitButton(page).click();
    await expect(screen(page)).toHaveAttribute('data-page', 'pending', { timeout: 15_000 });
    const details = await uploadedDetails(page);
    expect(details).toHaveLength(1);
    expect(details[0].name).toBe('second.png');
  });
});
