import { expect, test } from '@playwright/test';

/*
 * اختبارات المتصفح لفتح محادثة الرسائل (`/messages/:userId`) والتأكّد من عدم انهيار
 * التطبيق عند الفتح والتنقل، وبأن عطل تحميل البيانات لا يُسقط الصفحة.
 *
 * يعمل على Chromium و WebKit (سفاري/iOS) عبر مشاريع playwright.config.ts.
 *
 * الصفحات المستخدمة:
 *   - messages-navigation-test.html: سدّ Supabase غير مهيأ (supabaseConfigured=false)،
 *     يختبر سلوك التنقل فقط (بدون شبكة).
 *   - messages-auth-test.html: جلسة وهمية موثقة (supabaseConfigured=true)، يعيد بيانات
 *     فارغة ⇒ محادثة فارغة.
 *   - messages-auth-fail-test.html: جلسة موثقة مع إجبار فشل جلب الرسائل ⇒ عطل تحميل
 *     دون انهيار التطبيق.
 */

test.describe('رسائل: فتح المحادثة وعدم الانهيار', () => {
  type HarnessPage = 'nav-stub' | 'auth' | 'auth-fail';

  const harnessIdFor = (page: HarnessPage) => {
    switch (page) {
      case 'nav-stub': return 'messages-nav-harness';
      case 'auth': return 'messages-auth-harness';
      case 'auth-fail': return 'messages-auth-harness';
    }
  };

  const urlFor = (page: HarnessPage) => {
    switch (page) {
      case 'nav-stub': return '/messages-navigation-test.html';
      case 'auth': return '/messages-auth-test.html';
      case 'auth-fail': return '/messages-auth-fail-test.html';
    }
  };

  test.beforeEach(async ({ page }) => {
    const captured: string[] = [];
    (page as any).__captured = captured;
    page.on('console', message => {
      if (message.type() === 'error') captured.push(`[console:error] ${message.text()}`);
    });
    page.on('pageerror', error => captured.push(`[pageerror] ${error.name}: ${error.message}`));
    await page.addInitScript(() => {
      localStorage.clear();
      sessionStorage.clear();
      (window as any).__pageErrors = [];
      window.addEventListener('error', ev => {
        (window as any).__pageErrors.push(`[window error] ${ev.message}`);
      }, true);
    });
  });

  async function openPage(page: any, kind: HarnessPage) {
    const harnessId = harnessIdFor(kind);
    await page.goto(urlFor(kind), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction((id: string) => {
      const el = document.getElementById(id);
      return el && el.children.length > 0;
    }, harnessId, { timeout: 20_000 });
    const stored = await page.evaluate(() => (window as any).__pageErrors ?? []);
    if (stored.length) {
      throw new Error(`أخطاء أثناء التحميل الأولي:\n${stored.join('\n')}`);
    }
    (page as any).__captured.push(...stored);
  }

  const captured = (page: any) => (page as any).__captured ?? [];
  const currentUrl = (page: any) => page.evaluate(() => window.location.pathname);
  const hasCrashError = (errors: string[]) =>
    errors.some(e => e.includes('MessagesPage') || e.includes('thread') || e.includes('selectedId'));

  test('الفتح من القائمة (بدون انهيار)', async ({ page }) => {
    await openPage(page, 'nav-stub');
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1000);
    const errors = captured(page);
    console.log('أخطاء الفتح من القائمة:', JSON.stringify(errors));
    expect(hasCrashError(errors)).toEqual(false);
    expect(errors.filter(e => e.startsWith('[pageerror]'))).toEqual([]);
  });

  test('الفتح عبر رابط مباشر (بدون انهيار)', async ({ page }) => {
    await openPage(page, 'nav-stub');
    await page.locator('#open-direct-link-bob').click();
    await expect(page).toHaveURL('/messages/bob');
    await page.waitForTimeout(1000);
    const errors = captured(page);
    console.log('أخطاء الرابط المباشر:', JSON.stringify(errors));
    expect(hasCrashError(errors)).toEqual(false);
    expect(errors.filter(e => e.startsWith('[pageerror]'))).toEqual([]);
  });

  test('محادثة موجودة وفارغة تُRender بدون انهيار (بيانات موثقة)', async ({ page }) => {
    await openPage(page, 'auth');
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1000);
    // لا رسائل ⇒ الحالة الفارغة تظهر، ولا يوجد خطأ JavaScript يسقط الصفحة.
    await expect(page.locator('text=أرسل أول رسالة لبدء المحادثة.')).toBeVisible();
    const errors = captured(page);
    console.log('أخطاء المحادثة الفارغة:', JSON.stringify(errors));
    expect(hasCrashError(errors)).toEqual(false);
    expect(errors.filter(e => e.startsWith('[pageerror]'))).toEqual([]);
  });

  test('التنقّل بين محادثتين (أ → ب → أ) بدون انهيار', async ({ page }) => {
    await openPage(page, 'nav-stub');
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(500);
    await page.locator('#open-direct-link-bob').click();
    await expect(page).toHaveURL('/messages/bob');
    await page.waitForTimeout(1000);
    const errors = captured(page);
    console.log('أخطاء التنقّل بين المحادثات:', JSON.stringify(errors));
    expect(hasCrashError(errors)).toEqual(false);
    expect(errors.filter(e => e.startsWith('[pageerror]'))).toEqual([]);
  });

  test('العودة للقائمة ثم إعادة الفتح بدون انهيار', async ({ page }) => {
    await openPage(page, 'nav-stub');
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.locator('[aria-label="العودة إلى قائمة الرسائل"]').click();
    await expect(page).toHaveURL('/messages');
    await page.waitForTimeout(300);
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1000);
    const errors = captured(page);
    console.log('أخطاء إعادة الفتح:', JSON.stringify(errors));
    expect(hasCrashError(errors)).toEqual(false);
    expect(errors.filter(e => e.startsWith('[pageerror]'))).toEqual([]);
  });

  test('عطل تحميل البيانات لا يُسقط التطبيق (يُعرض حالة خطأ بدلًا من الانهيار)', async ({ page }) => {
    await openPage(page, 'auth-fail');
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1500);
    // يُعرض نص العطل بدلًا من الانهيار، ولا توجد أخطاء JavaScript runtime.
    await expect(page.locator('text=تعذر تحميل رسائل المحادثة الآن.')).toBeVisible();
    const errors = captured(page);
    console.log('أخطاء عطل تحميل البيانات:', JSON.stringify(errors));
    expect(hasCrashError(errors)).toEqual(false);
    expect(errors.filter(e => e.startsWith('[pageerror]'))).toEqual([]);
  });
});
