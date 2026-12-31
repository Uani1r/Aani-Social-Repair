import { expect, test, type Page, type Route } from '@playwright/test';
import { waitForWelcomeToPass } from './welcomeWait';

/**
 * اختبار متصفح شاشة محادثة الدعم (واجهة حقيقية + خادم محاكى عبر اعتراض
 * الشبكة): فتح الزائر بلا حساب، ترحيب واحد، إرسال بلا رد آلي، حفظ النص عند
 * الفشل وإعادة المحاولة، المرفقات ومعاينتها، اتجاه شريط الكتابة LTR، اتجاه
 * الفقاعات (المستخدم يميناً والدعم والنظام يساراً)، فتحها للمستخدم المسجل،
 * وعدم تسرب رسائل جلسة الزائر إلى حساب آخر.
 */

const GUEST_THREAD_ID = '51000000-0000-4000-8000-000000000001';
const ACCOUNT_THREAD_ID = '51000000-0000-4000-8000-000000000002';
const WELCOME_BODY = 'أهلاً بك في أني\n\nشكراً لتواصلك معنا. ستبقى هذه المحادثة محفوظة تلقائياً لمتابعة رسائلك، يرجى الانتظار لحين الرد من قبل الدعم.';

type StoredMessage = {
  id: string;
  senderType: 'user' | 'support' | 'system';
  body: string;
  createdAt: string;
  idempotencyKey?: string | null;
  attachment?: { id: string; fileName: string; mimeType: string; fileSize: number } | null;
};

async function installSupportRoutes(
  page: Page,
  options: { failFirstSend?: boolean; initialSupportMessage?: boolean; accountMessages?: string[] } = {},
) {
  const guestMessages: StoredMessage[] = [{
    id: 'm-welcome',
    senderType: 'system',
    body: WELCOME_BODY,
    createdAt: '2026-01-01T10:00:00.000Z',
    idempotencyKey: 'welcome',
    attachment: null,
  }];
  if (options.initialSupportMessage) {
    guestMessages.push({
      id: 'm-support',
      senderType: 'support',
      body: 'رد من فريق الدعم',
      createdAt: '2026-01-01T10:00:30.000Z',
      idempotencyKey: null,
      attachment: null,
    });
    guestMessages.push({
      id: 'm-user-initial',
      senderType: 'user',
      body: 'رسالة المستخدم للاختبار',
      createdAt: '2026-01-01T10:01:00.000Z',
      idempotencyKey: null,
      attachment: null,
    });
  }
  const accountMessages: StoredMessage[] = [{
    id: 'm-account-welcome',
    senderType: 'system',
    body: WELCOME_BODY,
    createdAt: '2026-01-01T10:00:00.000Z',
    idempotencyKey: 'welcome',
    attachment: null,
  }, ...(options.accountMessages ?? ['رسالة الحساب ب']).map((body, index) => ({
    id: `m-account-${index}`,
    senderType: 'user' as const,
    body,
    createdAt: '2026-01-01T10:02:00.000Z',
    idempotencyKey: null,
    attachment: null,
  }))];
  let sendAttempts = 0;
  let uploads = 0;
  let linkCalls = 0;
  const guestAuthHeaders: string[] = [];

  const threadFor = (account: boolean) => ({
    id: account ? ACCOUNT_THREAD_ID : GUEST_THREAD_ID,
    status: 'open',
    createdAt: '2026-01-01T10:00:00.000Z',
    lastActivityAt: '2026-01-01T10:00:00.000Z',
    expiresAt: '2099-01-08T10:00:00.000Z',
    createdVia: account ? 'account' : 'web',
    channelTopic: `support:${account ? ACCOUNT_THREAD_ID : GUEST_THREAD_ID}:secretsecretsecretsecretsecretsecretsecret`,
  });
  const sessionPayload = (account: boolean) => ({
    success: true,
    actor: account ? { kind: 'account', userId: 'a0000000-0000-4000-8000-00000000000a' } : { kind: 'guest' },
    thread: threadFor(account),
    messages: account ? accountMessages : guestMessages,
  });

  await page.route('**/api/support/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const authorization = request.headers()['authorization'] || '';
    const isAccount = authorization.startsWith('Bearer ');
    if (isAccount) guestAuthHeaders.push(authorization);

    if (url.pathname === '/api/support/session' || url.pathname === '/api/support/thread') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sessionPayload(isAccount)) });
    }
    if (url.pathname === '/api/support/link') {
      linkCalls += 1;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sessionPayload(true)) });
    }
    if (url.pathname === '/api/support/close-guest-session') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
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
      const target = isAccount ? accountMessages : guestMessages;
      const message: StoredMessage = {
        id: `m-${isAccount ? 'account' : 'user'}-${target.length}`,
        senderType: 'user',
        body: body.body || '',
        createdAt: '2026-01-01T10:03:00.000Z',
        idempotencyKey: body.idempotencyKey || null,
        attachment,
      };
      target.push(message);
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

  return {
    guestMessages,
    accountMessages,
    getSendAttempts: () => sendAttempts,
    getLinkCalls: () => linkCalls,
    getAuthHeaders: () => guestAuthHeaders,
  };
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

test('اتجاه الفقاعات: رسالة المستخدم يميناً ورسالتا الدعم والنظام يساراً (قياس getBoundingClientRect)', async ({ page }) => {
  await installSupportRoutes(page, { initialSupportMessage: true });
  await page.goto('/support', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.getByTestId('support-chat-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('support-chat-messages').getByText('رد من فريق الدعم')).toHaveCount(1);
  await expect(page.getByTestId('support-chat-messages').getByText('رسالة المستخدم للاختبار')).toHaveCount(1);

  const metrics = await page.evaluate(() => {
    const bodyEl = document.querySelector('[data-testid="support-chat-messages"]');
    const userEl = document.querySelector('.aani-support-chat__row--user .aani-support-chat__bubble');
    const supportEl = document.querySelector('.aani-support-chat__row--support .aani-support-chat__bubble');
    const systemEl = document.querySelector('.aani-support-chat__row--system .aani-support-chat__bubble');
    if (!bodyEl || !userEl || !supportEl || !systemEl) throw new Error('support bubbles are missing');
    const rect = (el: Element) => {
      const box = el.getBoundingClientRect();
      return { left: box.left, right: box.right, center: box.left + box.width / 2, width: box.width };
    };
    return {
      body: rect(bodyEl),
      user: rect(userEl),
      support: rect(supportEl),
      system: rect(systemEl),
      containerDirection: getComputedStyle(bodyEl.closest('.aani-support-chat')!).direction,
    };
  });

  expect(metrics.containerDirection).toBe('rtl');
  const middle = metrics.body.left + metrics.body.width / 2;
  // رسالة المستخدم على اليمين.
  expect(metrics.user.center).toBeGreaterThan(middle);
  expect(metrics.user.right).toBeGreaterThan(metrics.body.right - 30);
  // رسالة الدعم والترحيب/النظام على اليسار.
  expect(metrics.support.center).toBeLessThan(middle);
  expect(metrics.system.center).toBeLessThan(middle);
  expect(Math.abs(metrics.support.left - metrics.body.left)).toBeLessThanOrEqual(30);
  expect(Math.abs(metrics.system.left - metrics.body.left)).toBeLessThanOrEqual(30);
  // لا تداخل أفقي بين اليسار واليمين.
  expect(metrics.user.left).toBeGreaterThan(metrics.support.right - 1);
});

test('المستخدم المسجل يفتح شاشة الدعم بهوية حسابه (Authorization) لا كهوية زائر', async ({ page }) => {
  const state = await installSupportRoutes(page, { accountMessages: ['رسالة الحساب أ'] });
  await page.goto('/support?auth=user', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  const screen = page.getByTestId('support-chat-page');
  await expect(screen).toBeVisible({ timeout: 15_000 });
  await expect(screen).toHaveAttribute('data-actor', 'account');
  const body = page.getByTestId('support-chat-messages');
  await expect(body.getByText('رسالة الحساب أ')).toHaveCount(1);
  expect(state.getAuthHeaders().some((value) => value.startsWith('Bearer '))).toBe(true);

  await page.getByTestId('support-chat-input').fill('رسالة من الحساب');
  await page.getByTestId('support-chat-send').click();
  await expect(body.getByText('رسالة من الحساب')).toHaveCount(1);
  expect(state.accountMessages.some((message) => message.body === 'رسالة من الحساب')).toBe(true);
  expect(state.guestMessages.some((message) => message.body === 'رسالة من الحساب')).toBe(false);
});

test('جلسة الزائر لا تتسرب إلى حساب آخر عند تسجيل الدخول', async ({ page }) => {
  const state = await installSupportRoutes(page, { accountMessages: ['رسالة الحساب ب'] });
  // يبدأ العميل بلا جلسة (زائر) مع إبقاء زر تبديل الحساب متاحاً.
  await page.goto('/support?auth=user&guest=1', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  const screen = page.getByTestId('support-chat-page');
  await expect(screen).toBeVisible({ timeout: 15_000 });
  await expect(screen).toHaveAttribute('data-actor', 'guest');

  const body = page.getByTestId('support-chat-messages');
  await page.getByTestId('support-chat-input').fill('سر جلسة الزائر');
  await page.getByTestId('support-chat-send').click();
  await expect(body.getByText('سر جلسة الزائر')).toHaveCount(1);

  // تسجيل الدخول بحساب آخر: يربط الزائر بالحساب ويسأل الخادم جلسة الحساب.
  await page.locator('#test-sign-in-b').click();
  await expect(screen).toHaveAttribute('data-actor', 'account', { timeout: 15_000 });
  await expect(body.getByText('رسالة الحساب ب')).toHaveCount(1);
  await expect(body.getByText('سر جلسة الزائر')).toHaveCount(0);
  expect(state.getLinkCalls()).toBe(1);
  expect(state.getAuthHeaders().some((value) => value.startsWith('Bearer '))).toBe(true);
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

  await expect(page.locator('.aani-support-chat__attachment-image').first()).toBeVisible({ timeout: 15_000 });
  expect(state.guestMessages.some((message) => message.attachment?.id === 'att-1')).toBe(true);

  // عارض الصور يفتح عند النقر على الصورة المرسلة.
  const image = page.locator('.aani-support-chat__attachment-image').first();
  await image.click();
  await expect(page.getByTestId('support-chat-image-viewer')).toBeVisible();
  await page.getByRole('button', { name: 'إغلاق المعاينة' }).click();
  await expect(page.getByTestId('support-chat-image-viewer')).toHaveCount(0);
});

test('الرد من الإدارة يصل إلى المستخدم عبر Realtime ويظهر كرسالة دعم ويحدّث الرسائل', async ({ page }) => {
  const state = await installSupportRoutes(page);
  // جلسة زائر مع عميل التشغيل المحقون حتى تعمل قناة Realtime المحاكاة بلا شبكة.
  await page.goto('/support?auth=user&guest=1', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  const screen = page.getByTestId('support-chat-page');
  await expect(screen).toBeVisible({ timeout: 15_000 });
  await expect(screen).toHaveAttribute('data-actor', 'guest');
  const body = page.getByTestId('support-chat-messages');
  await expect(body.getByText('أهلاً بك في أني')).toHaveCount(1);

  const topic = `support:${GUEST_THREAD_ID}:secretsecretsecretsecretsecretsecretsecret`;
  await expect.poll(async () => page.evaluate((t) => {
    const log = (window as unknown as { __aaniChannelLog?: Array<{ topic: string }> }).__aaniChannelLog ?? [];
    return log.some((entry) => entry.topic === t);
  }, topic)).toBe(true);

  // الخادم حفظ رد الإدارة (aani_admin_support_reply يكتب sender_type='support') ثم بثّه على قناة المحادثة الخاصة.
  state.guestMessages.push({
    id: 'm-support-reply',
    senderType: 'support',
    body: 'رد الدعم على رسالتك',
    createdAt: '2026-01-01T10:05:00.000Z',
    idempotencyKey: null,
    attachment: null,
  });
  await page.evaluate(({ threadId, topic: channelTopic }) => {
    (
      window as unknown as { __aaniSupportEmitBroadcast?: (topic: string, event: string, payload: unknown) => void }
    ).__aaniSupportEmitBroadcast?.(channelTopic, 'support-message', {
      threadId,
      messageId: 'm-support-reply',
      senderType: 'support',
      body: 'رد الدعم على رسالتك',
      createdAt: '2026-01-01T10:05:00.000Z',
    });
  }, { threadId: GUEST_THREAD_ID, topic });

  await expect(body.getByText('رد الدعم على رسالتك')).toHaveCount(1);
  await expect(body.locator('.aani-support-chat__row--support')).toHaveCount(1);
  await expect(body.getByText('رد الدعم على رسالتك')).toBeVisible();
  // الرسالة تظهر من «الدعم» فقط دون كشف اسم أي موظف إداري.
  await expect(body.getByText(/الموظف|admin|مشرف/)).toHaveCount(0);
});

test('زر «تواصل مع الدعم» في شاشة تسجيل الدخول يفتح محادثة الدعم للزائر', async ({ page }) => {
  await installSupportRoutes(page);
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);

  await page.getByRole('button', { name: 'تواصل مع الدعم' }).click();
  await expect(page).toHaveURL(/\/support$/);
  await waitForWelcomeToPass(page);

  const screen = page.getByTestId('support-chat-page');
  await expect(screen).toBeVisible({ timeout: 15_000 });
  await expect(screen).toHaveAttribute('data-actor', 'guest');
  await expect(page.getByTestId('support-chat-messages').getByText('أهلاً بك في أني')).toHaveCount(1);
});

test('شاشة تسجيل الدخول لا تعرض «جديد هنا؟» ولا رابط «إنشاء حساب»', async ({ page }) => {
  await installSupportRoutes(page);
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);

  await expect(page.getByRole('button', { name: 'تواصل مع الدعم' })).toBeVisible();
  await expect(page.getByText('جديد هنا؟')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'إنشاء حساب' })).toHaveCount(0);
});

test('التسجيل الاحتياطي: حقل المعرف بلا placeholder ولا أمثلة مع بقاء التسمية', async ({ page }) => {
  await installSupportRoutes(page);
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);

  await page.getByRole('button', { name: 'التسجيل الاحتياطي' }).click();
  const identifier = page.locator('#fallback-identifier');
  await expect(identifier).toBeVisible();
  expect(await identifier.getAttribute('placeholder')).toBeNull();
  await expect(identifier).toHaveValue('');
  await expect(page.locator('label[for="fallback-identifier"]')).toHaveText(
    'رقم الهاتف أو اسم المستخدم أو البريد الإلكتروني',
  );
  const bodyText = await page.locator('body').innerText();
  expect(bodyText).not.toContain('07701234567');
  expect(bodyText).not.toContain('username');
  expect(bodyText).not.toContain('email@example.com');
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
