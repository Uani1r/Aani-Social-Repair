import { expect, test, type Page, type Route } from '@playwright/test';
import { waitForWelcomeToPass } from './welcomeWait';

/**
 * اختبار متصفح شاشة محادثة الدعم (واجهة حقيقية + خادم محاكى عبر اعتراض
 * الشبكة): فتح الزائر بلا حساب، ترحيب واحد، إرسال بلا رد آلي، حفظ النص عند
 * الفشل وإعادة المحاولة، المرفقات ومعاينتها، اتجاه شريط الكتابة LTR، وعدم
 * وجود مؤشر كتابة وهمي أو أزرار إيموجي.
 */

const THREAD_ID = '51000000-0000-4000-8000-000000000001';
const WELCOME_BODY = 'أهلاً بك في أني\n\nشكراً لتواصلك معنا. ستبقى هذه المحادثة محفوظة تلقائياً لمتابعة رسائلك، يرجى الانتظار لحين الرد من قبل الدعم.';

type StoredMessage = {
  id: string;
  senderType: 'user' | 'support' | 'system';
  body: string;
  createdAt: string;
  idempotencyKey?: string | null;
  attachment?: { id: string; fileName: string; mimeType: string; fileSize: number } | null;
};

async function installSupportRoutes(page: Page, options: { failFirstSend?: boolean } = {}) {
  const messages: StoredMessage[] = [{
    id: 'm-welcome',
    senderType: 'system',
    body: WELCOME_BODY,
    createdAt: '2026-01-01T10:00:00.000Z',
    idempotencyKey: 'welcome',
    attachment: null,
  }];
  let sendAttempts = 0;
  let uploads = 0;

  const thread = {
    id: THREAD_ID,
    status: 'open',
    createdAt: '2026-01-01T10:00:00.000Z',
    lastActivityAt: '2026-01-01T10:00:00.000Z',
    expiresAt: '2099-01-08T10:00:00.000Z',
    createdVia: 'web',
    channelTopic: `support:${THREAD_ID}:secretsecretsecretsecretsecretsecretsecret`,
  };
  const sessionPayload = () => ({
    success: true,
    actor: { kind: 'guest' },
    thread,
    messages,
  });

  await page.route('**/api/support/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();

    if (url.pathname === '/api/support/session' || url.pathname === '/api/support/thread') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sessionPayload()) });
    }
    if (url.pathname === '/api/support/link' || url.pathname === '/api/support/close-guest-session') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sessionPayload()) });
    }
    if (url.pathname === '/api/support/messages' && method === 'POST') {
      sendAttempts += 1;
      if (options.failFirstSend && sendAttempts === 1) {
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'تعذّر إرسال الرسالة الآن.' }) });
      }
      const body = request.postDataJSON() as { body?: string; attachmentId?: string | null; idempotencyKey?: string };
      const attachment = body.attachmentId
        ? { id: body.attachmentId, fileName: 'image.png', mimeType: 'image/png', fileSize: 4 }
        : null;
      const message: StoredMessage = {
        id: `m-user-${messages.length}`,
        senderType: 'user',
        body: body.body || '',
        createdAt: '2026-01-01T10:01:00.000Z',
        idempotencyKey: body.idempotencyKey || null,
        attachment,
      };
      messages.push(message);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, duplicate: false, message }) });
    }
    if (url.pathname === '/api/support/attachments' && method === 'POST') {
      uploads += 1;
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          attachment: { id: `att-${uploads}`, fileName: 'image.png', mimeType: 'image/png', fileSize: 4 },
        }),
      });
    }
    if (url.pathname.startsWith('/api/support/attachments/') && url.pathname.endsWith('/url')) {
      const id = url.pathname.split('/')[4];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          url: `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3V6AAAAABJRU5ErkJggg==`,
          expiresIn: 300,
          attachment: { id, fileName: 'image.png', mimeType: 'image/png', fileSize: 4 },
        }),
      });
    }
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'not-found' }) });
  });

  return { messages, getSendAttempts: () => sendAttempts };
}

test('الزائر يفتح /support بلا حساب: ترحيب واحد ولا رد آلي وشريط كتابة LTR', async ({ page }) => {
  await installSupportRoutes(page);
  await page.goto('/support', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);

  const screen = page.getByTestId('support-chat-page');
  await expect(screen).toBeVisible({ timeout: 15_000 });
  await expect(screen).toHaveAttribute('data-actor', 'guest');
  await expect(page.getByRole('heading', { name: /محادثة الدعم/ })).toHaveCount(0);

  const body = page.getByTestId('support-chat-messages');
  await expect(body.getByText('أهلاً بك في أني')).toHaveCount(1);
  await expect(body.getByText(/شكراً لتواصلك معنا/)).toHaveCount(1);

  // شريط الكتابة LTR وترتيبه: المرفقات ← الحقل ← الإرسال في أقصى اليمين.
  const composer = page.getByTestId('support-chat-composer');
  const direction = await composer.evaluate((el) => getComputedStyle(el).direction);
  expect(direction).toBe('ltr');
  const boxes = await Promise.all([
    page.getByTestId('support-chat-attach').boundingBox(),
    page.getByTestId('support-chat-input').boundingBox(),
    page.getByTestId('support-chat-send').boundingBox(),
  ]);
  expect(boxes[0]!.x).toBeLessThan(boxes[1]!.x);
  expect(boxes[1]!.x).toBeLessThan(boxes[2]!.x);
  const inputDir = await page.getByTestId('support-chat-input').evaluate((el) => getComputedStyle(el).direction);
  expect(inputDir).toBe('rtl');

  // لا أزرار إيموجي/ملصقات.
  await expect(screen.locator('button[aria-label*="إيموجي"], button[aria-label*="ملصق"]')).toHaveCount(0);

  await page.getByTestId('support-chat-input').fill('مرحباً، أحتاج مساعدة');
  await page.getByTestId('support-chat-send').click();
  await expect(body.getByText('مرحباً، أحتاج مساعدة')).toHaveCount(1);
  // لا رد آلي ولا مؤشر كتابة وهمي: لا رسالة support جديدة.
  await expect(body.locator('.aani-support-chat__row--support')).toHaveCount(0);
  await expect(page.getByText(/يكتب الآن|مؤشر الكتابة/)).toHaveCount(0);

  // إعادة التحميل لا تكرر الترحيب.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.getByTestId('support-chat-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('support-chat-messages').getByText('أهلاً بك في أني')).toHaveCount(1);
});

test('فشل الإرسال يحفظ النص ويعرض إعادة المحاولة ثم ينجح', async ({ page }) => {
  const state = await installSupportRoutes(page, { failFirstSend: true });
  await page.goto('/support', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.getByTestId('support-chat-page')).toBeVisible({ timeout: 15_000 });

  const input = page.getByTestId('support-chat-input');
  await input.fill('رسالة يجب ألا تضيع');
  await page.getByTestId('support-chat-send').click();

  const error = page.getByTestId('support-chat-send-error');
  await expect(error).toBeVisible();
  await expect(error).toContainText('تعذّر إرسال الرسالة');
  await expect(input).toHaveValue('رسالة يجب ألا تضيع');

  await error.getByRole('button', { name: 'إعادة المحاولة' }).click();
  await expect(page.getByTestId('support-chat-send-error')).toHaveCount(0);
  await expect(page.getByTestId('support-chat-messages').getByText('رسالة يجب ألا تضيع')).toHaveCount(1);
  await expect(input).toHaveValue('');
  expect(state.getSendAttempts()).toBe(2);
});

test('رفع صورة: معاينة قبل الإرسال، إزالتها، ثم إرسالها كمرفق صورة', async ({ page }) => {
  const state = await installSupportRoutes(page);
  await page.goto('/support', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.getByTestId('support-chat-page')).toBeVisible({ timeout: 15_000 });

  const fileInput = page.getByTestId('support-chat-file-input');
  await fileInput.setInputFiles({
    name: 'image.png',
    mimeType: 'image/png',
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  });
  const preview = page.getByTestId('support-chat-attachment-preview');
  await expect(preview).toBeVisible();
  await expect(preview.getByText('image.png')).toBeVisible();

  // الإزالة قبل الإرسال تُلغي المرفق.
  await preview.getByRole('button', { name: 'إزالة' }).click();
  await expect(preview).toHaveCount(0);

  await fileInput.setInputFiles({
    name: 'image.png',
    mimeType: 'image/png',
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  });
  await expect(page.getByTestId('support-chat-attachment-preview')).toBeVisible();
  await page.getByTestId('support-chat-send').click();

  await expect(page.getByTestId('support-chat-messages').getByText('image.png').first()).toBeVisible({ timeout: 15_000 });
  expect(state.messages.some((message) => message.attachment?.id === 'att-1')).toBe(true);

  // عارض الصور يفتح عند النقر على الصورة المرسلة.
  const image = page.locator('.aani-support-chat__attachment-image').first();
  await expect(image).toBeVisible();
  await image.click();
  await expect(page.getByTestId('support-chat-image-viewer')).toBeVisible();
  await page.getByRole('button', { name: 'إغلاق المعاينة' }).click();
  await expect(page.getByTestId('support-chat-image-viewer')).toHaveCount(0);
});

test('رفض الملفات غير المسموحة (ZIP وHTML) قبل الرفع', async ({ page }) => {
  await installSupportRoutes(page);
  await page.goto('/support', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.getByTestId('support-chat-page')).toBeVisible({ timeout: 15_000 });

  const fileInput = page.getByTestId('support-chat-file-input');
  await fileInput.setInputFiles({
    name: 'archive.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  });
  await expect(page.getByTestId('support-chat-send-error')).toContainText('نوع الملف غير مسموح');

  await fileInput.setInputFiles({
    name: 'page.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<html></html>'),
  });
  await expect(page.getByTestId('support-chat-send-error')).toContainText('نوع الملف غير مسموح');
  await expect(page.getByTestId('support-chat-attachment-preview')).toHaveCount(0);
});
