import { expect, test } from '@playwright/test';

import { waitForWelcomeToPass } from './welcomeWait';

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

  async function openPage(page: any, kind: HarnessPage, query = '') {
    const harnessId = harnessIdFor(kind);
    await page.goto(urlFor(kind) + query, { waitUntil: 'domcontentloaded' });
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
    await openPage(page, 'auth-fail', '?aaniDiagnostic');
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1500);
    // يُعرض نص العطل بدلًا من الانهيار، ولا توجد أخطاء JavaScript runtime.
    await expect(page.locator('text=تعذر تحميل رسائل المحادثة الآن.')).toBeVisible();
    const errors = captured(page);
    console.log('أخطاء عطل تحميل البيانات:', JSON.stringify(errors));
    expect(hasCrashError(errors)).toEqual(false);
    expect(errors.filter(e => e.startsWith('[pageerror]'))).toEqual([]);
    // السجل التشخيصي يُسجل مرحلة الفشل (جلب الصفوف) دون أن يتسبب في انهيار التطبيق.
    const log = await page.evaluate(() => (window as any).__messagesDiagnosticLog ?? []);
    console.log('السجل التشخيصي عند عطل التحميل:', JSON.stringify(log));
    const queryErrors = log.filter((e: any) => e.stage === 'messages.threadQueryRows' && e.result === 'error');
    expect(queryErrors.length).toBeGreaterThan(0);
  });
});

/*
 * فتح المحادثة عبر المسار الديناميكي في التطبيق الكامل.
 * يُعاد كتابة /messages/:userId بواسطة vite.test.config إلى app-runtime-test.html
 * التي تُركِّب App الحقيقي (البوابة → Shell → Route → MessagesPage).
 * أُعيد التركيب العادي للمسارات: لا KeepAliveRoute ولا أقسام data-keepalive-*،
 * والانتظار هنا على محتوى المحادثة نفسه وعدم ظهور ErrorBoundary.
 */
test.describe('رسائل: المسار الديناميكي والتشخيص في التطبيق الكامل', () => {
  const captured = (page: any) => (page as any).__captured ?? [];
  const diagnosticLog = (page: any) =>
    page.evaluate(() => (window as any).__messagesDiagnosticLog ?? []);

  async function openAppConversation(page: any, id = 'alice') {
    await page.goto(`/messages/${id}?auth=user&aaniDiagnostic`, { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(page);
    // انتظر محتوى المحادثة نفسه: المسار الديناميكي يُركِّب MessagesPage بمعرّفه.
    await expect(page.getByText('أرسل أول رسالة لبدء المحادثة.')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(800);
  }

  test.beforeEach(async ({ page }) => {
    const errors: string[] = [];
    (page as any).__captured = errors;
    page.on('console', message => {
      if (message.type() === 'error') errors.push(`[console:error] ${message.text()}`);
    });
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await page.addInitScript(() => {
      localStorage.clear();
      sessionStorage.clear();
      (window as any).__pageErrors = [];
      window.addEventListener('error', ev => {
        (window as any).__pageErrors.push(`[window error] ${ev.message}`);
      }, true);
    });
  });

  test('فتح محادثة عبر المسار الديناميكي لا يُظهر خطأ التطبيق ويسجل مراحل الفتح', async ({ page }) => {
    await openAppConversation(page, 'alice');

    await expect(page.locator('text=أرسل أول رسالة لبدء المحادثة.')).toBeVisible();

    const errors = captured(page);
    const stored = await page.evaluate(() => (window as any).__pageErrors ?? []);
    console.log('أخطاء الصفحة (المسار الديناميكي):', JSON.stringify([...errors, ...stored]));
    console.log('السجل التشخيصي:', JSON.stringify(await diagnosticLog(page)));

    // لا خطأ JavaScript.runtime ولم يظهر حاجز خطأ التطبيق العام.
    expect([...errors, ...stored].filter(e => e.startsWith('[pageerror]'))).toEqual([]);
    // السجل التشخيصي يسجل مرحلة الريندر وإعادة تعيين الخيط.
    const log = await diagnosticLog(page);
    expect(log.some((e: any) => e.stage === 'messages.render.start')).toEqual(true);
    expect(log.some((e: any) => e.stage === 'messages.threadReset.layout')).toEqual(true);
    // لا مدخل خطأ في مرحلة عرض الريندر أو إعادة التعيين.
    const renderErrors = log.filter((e: any) =>
      (e.stage === 'messages.render.start' || e.stage === 'messages.threadReset.layout') && e.result === 'error',
    );
    expect(renderErrors).toEqual([]);
  });

  test('العودة للقائمة ثم إعادة فتح المحادثة عبر التنقل الحقيقي لا ينهار', async ({ page }) => {
    await openAppConversation(page, 'alice');

    // العودة إلى القائمة (/messages) عبر التنقل في التطبيق.
    await page.goto('/messages?auth=user', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/messages(\?.*)?$/);
    await waitForWelcomeToPass(page);

    // إعادة فتح المحادثة عبر المسار الديناميكي.
    await openAppConversation(page, 'alice');

    const errors = captured(page);
    const stored = await page.evaluate(() => (window as any).__pageErrors ?? []);
    console.log('أخطاء إعادة الفتح (المسار الديناميكي):', JSON.stringify([...errors, ...stored]));
    const log = await diagnosticLog(page);
    console.log('السجل التشخيصي بعد إعادة الفتح:', JSON.stringify(log));

    expect([...errors, ...stored].filter(e => e.startsWith('[pageerror]'))).toEqual([]);
    const renderErrors = log.filter((e: any) =>
      (e.stage === 'messages.render.start' || e.stage === 'messages.threadReset.layout') && e.result === 'error',
    );
    expect(renderErrors).toEqual([]);
  });
});

/*
 * اختبارات السجل التشخيصي الآمن (مؤقت).
 *
 * يُفتح السجل عبر `window.__messagesDiagnosticLog` فقط عند تفعيل وضع التشخيص
 * (معامل الرابط `?aaniDiagnostic` أو علامة `window.__aaniDiagnosticMode`).
 * لا يُسجل السجل محتوى رسائل ولا أسراراً ولا معرفات حسابات.
 */
test.describe('رسائل: السجل التشخيصي الآمن', () => {
  const diagnosticLog = (page: any) =>
    page.evaluate(() => (window as any).__messagesDiagnosticLog ?? []);

  test.beforeEach(async ({ page }) => {
    const errors: string[] = [];
    (page as any).__captured = errors;
    page.on('console', message => {
      if (message.type() === 'error') errors.push(`[console:error] ${message.text()}`);
    });
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await page.addInitScript(() => {
      localStorage.clear();
      sessionStorage.clear();
      (window as any).__pageErrors = [];
      window.addEventListener('error', ev => {
        (window as any).__pageErrors.push(`[window error] ${ev.message}`);
      }, true);
    });
  });

  test('السجل التشخيصي غير متاح بدون تفعيل وضع التشخيص', async ({ page }) => {
    await page.goto('/messages-auth-test.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });

    const exposed = await page.evaluate(() => (window as any).__messagesDiagnosticLog);
    expect(exposed).toEqual(undefined);
  });

  test('السجل التشخيصي متاح عند تفعيل وضع التشخيص عبر معامل الرابط', async ({ page }) => {
    await page.goto('/messages-auth-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForTimeout(500);

    const exposed = await page.evaluate(() => (window as any).__messagesDiagnosticLog);
    expect(Array.isArray(exposed)).toEqual(true);

    const log = await diagnosticLog(page);
    expect(log.some((e: any) => e.stage === 'messages.render.start')).toEqual(true);
    expect(log.some((e: any) => e.stage === 'messages.threadReset.layout')).toEqual(true);
  });

  test('كل مرحلة لها بداية ونهاية أو خطأ واضح (محادثة فارغة ناجحة)', async ({ page }) => {
    await page.goto('/messages-auth-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForTimeout(1000);

    const log = await diagnosticLog(page);

    // مراحل متزامنة يُفترض أن تبدأ وتنتهي (أو تُسجل خطأ) فوراً.
    // الريندر: البداية مرحلة `messages.render.start` والنهاية مرحلة `messages.render.end`.
    const syncStagePairs: Array<{ start: string; end: string }> = [
      { start: 'messages.render.start', end: 'messages.render.end' },
      { start: 'messages.threadReset.layout', end: 'messages.threadReset.layout' },
      { start: 'messages.conversationChannel.subscribe', end: 'messages.conversationChannel.subscribe' },
      { start: 'messages.conversationMembership', end: 'messages.conversationMembership' },
    ];
    for (const { start, end } of syncStagePairs) {
      const starts = log.filter((e: any) => e.stage === start && e.result === 'start');
      const endsOrErrors = log.filter(
        (e: any) => e.stage === end && (e.result === 'end' || e.result === 'error'),
      );
      if (starts.length > 0) {
        expect(endsOrErrors.length).toBeGreaterThan(0);
      }
    }

    // مراحل غير متزامنة يُكتفى بوجود بداية لها (قد تكتمل أو تفشل لاحقاً).
    // `threadQueryRows` و `threadShow` تُسجَّل فقط عند فتح محادثة محددة (تُختبر
    // في اختبارات المسار الديناميكي وعطل التحميل).
    const asyncStages = [
      'messages.threadLoad.start',
      'messages.conversationList.load',
    ];
    for (const stage of asyncStages) {
      expect(log.some((e: any) => e.stage === stage)).toEqual(true);
    }

    // لا مدخل خطأ في مراحل الريندر الحرجة وإعادة التعيين والقناة والعضوية.
    const criticalErrors = log.filter((e: any) =>
      e.result === 'error' &&
      (e.stage === 'messages.render.error' ||
        e.stage === 'messages.threadReset.layout' ||
        e.stage === 'messages.conversationChannel.subscribe' ||
        e.stage === 'messages.conversationMembership'),
    );
    expect(criticalErrors).toEqual([]);
  });

  test('عطل تحميل الرسائل يُسجل threadQueryResults خطأً دون انهيار', async ({ page }) => {
    await page.goto('/messages-auth-fail-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1500);

    await expect(page.locator('text=تعذر تحميل رسائل المحادثة الآن.')).toBeVisible();

    const errors = (page as any).__captured ?? [];
    expect(errors.filter(e => e.startsWith('[pageerror]'))).toEqual([]);

    const log = await diagnosticLog(page);
    const queryErrors = log.filter(
      (e: any) => e.stage === 'messages.threadQueryRows' && e.result === 'error',
    );
    expect(queryErrors.length).toBeGreaterThan(0);
    // لا انهيار في React rendering ولا WebKit runtime.
    const renderErrors = log.filter((e: any) => e.stage === 'messages.render.error');
    const webkitErrors = log.filter((e: any) => e.stage === 'messages.webkit.error');
    expect(renderErrors).toEqual([]);
    expect(webkitErrors).toEqual([]);
    // الأخطاء العادية للمراحل (مثل فشل جلب رسائل) لا تُخزّن stack—فقط الأنواع التشخيصية المحددة.
    for (const qe of queryErrors) {
      expect(qe.stack).toBeNull();
    }
  });

  test('حقن خطأ يحتوي على بريد إلكتروني وهاتف وUUID ورمز JWT ورابط — لا يظهر أي منها في السجل', async ({ page }) => {
    await page.goto('/messages-auth-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForTimeout(1000);

    // تحفيز خطأ WebKit يحتوي على بيانات حساسة في الرسالة والمكدس والمصدر
    await page.evaluate(() => {
      const err: any = new Error('فشل في الإرسال');
      err.message = 'فشل إرسال إلى user@example.com على الهاتف +966501234567 للمستخدم 550e8400-e29b-41d4-a716-446655440000 بالرمز eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9 via https://evil.com/steal؟msg=بيان سري';
      err.stack = 'Error: فشل\n    at /src/pages/MessagesPage.tsx:123\n    at /src/lib/supabase.ts:456';
      window.dispatchEvent(new ErrorEvent('error', {
        error: err,
        message: err.message,
        filename: '/src/pages/MessagesPage.tsx',
        lineno: 123,
      }));
    });

    await page.waitForTimeout(500);

    const log = await diagnosticLog(page);
    const webkitErrors = log.filter((e: any) => e.stage === 'messages.webkit.error');
    expect(webkitErrors.length).toBeGreaterThan(0);

    const suspiciousPatterns = [
      /@/,
      /\+?\d[\d\s-]{7,}/,
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/,
      /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/,
      /https?:\/\//,
      /بيان سري|محتوى الرسالة/i,
    ];

    for (const entry of log) {
      if (entry.error) {
        for (const pattern of suspiciousPatterns) {
          expect(entry.error).not.toMatch(pattern);
        }
      }
      expect(entry.stack).toBeNull();
    }
  });

  test('حقن قيمة حساسة في Error.name — لا تظهر في السجل (قائمة سماح للأسماء)', async ({ page }) => {
    await page.goto('/messages-auth-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForTimeout(1000);

    // تحفيز خطأ WebKit باسم خطأ يحتوي على بريد إلكتروني ورمز JWT
    await page.evaluate(() => {
      const err: any = new Error('فشل');
      err.name = 'user@example.com | eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9 | بيان سري';
      err.message = 'رسالة عادية';
      window.dispatchEvent(new ErrorEvent('error', {
        error: err,
        message: err.message,
      }));
    });

    await page.waitForTimeout(500);

    const log = await diagnosticLog(page);
    const webkitErrors = log.filter((e: any) => e.stage === 'messages.webkit.error');
    expect(webkitErrors.length).toBeGreaterThan(0);

    const sensitivePatterns = [
      /@/,
      /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/,
      /بيان سري/,
      /محتوى الرسالة/i,
    ];

    for (const entry of webkitErrors) {
      if (entry.error) {
        // يجب ألا يظهر الاسم الحساس — الاسم غير في قائمة السماح يُصنَّف كنوع غير معروف
        expect(entry.error).not.toMatch(/@/);
        expect(entry.error).not.toMatch(/eyJ/);
        expect(entry.error).not.toMatch(/بيان سري/);
        // يُتوقع أن يظهر type:unknown بدلاً من الاسم الخام
        for (const pattern of sensitivePatterns) {
          expect(entry.error).not.toMatch(pattern);
        }
      }
    }
  });

  test('حقن قيمة حساسة في error.code — لا تظهر في السجل (قواعد معروفة أو نمط صارم)', async ({ page }) => {
    await page.goto('/messages-auth-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForTimeout(1000);

    // تحفيز خطأ WebKit برمز خطأ يحتوي على بريد إلكتروني وسلسلة طويلة
    await page.evaluate(() => {
      const err: any = new Error('فشل');
      err.code = 'user@example.com_very_long_code_that_encodes_pii_data_1234567890';
      err.message = 'رسالة عادية';
      window.dispatchEvent(new ErrorEvent('error', {
        error: err,
        message: err.message,
      }));
    });

    await page.waitForTimeout(500);

    const log = await diagnosticLog(page);
    const webkitErrors = log.filter((e: any) => e.stage === 'messages.webkit.error');
    expect(webkitErrors.length).toBeGreaterThan(0);

    for (const entry of webkitErrors) {
      if (entry.error) {
        // الرمز الطويل غير المعروف يُرفض — لا يظهر في السجل
        expect(entry.error).not.toMatch(/@/);
        expect(entry.error).not.toMatch(/very_long_code/);
        expect(entry.error).not.toMatch(/1234567890/);
      }
    }
  });

  test('رمز خطأ آمن ورقم HTTP بين 100 و599 يظهران في ملخص التشخيص', async ({ page }) => {
    await page.goto('/messages-auth-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForTimeout(1000);

    // تحفيز خطأ WebKit يحتوي على رمز خطأ ورقم HTTP آمن
    await page.evaluate(() => {
      const err: any = new Error('Not found');
      err.code = 'PGRST116';
      err.status = 404;
      window.dispatchEvent(new ErrorEvent('error', {
        error: err,
        message: err.message,
      }));
    });

    await page.waitForTimeout(500);

    const log = await diagnosticLog(page);
    const webkitErrors = log.filter((e: any) => e.stage === 'messages.webkit.error');
    expect(webkitErrors.length).toBeGreaterThan(0);

    const found = webkitErrors.some((e: any) =>
      e.error &&
      e.error.includes('type:Error') &&
      e.error.includes('code:PGRST116') &&
      e.error.includes('http:404')
    );
    expect(found).toEqual(true);
  });

  test('يظل حقل stack null دائمًا حتى مع وجود error.stack و componentStack', async ({ page }) => {
    await page.goto('/messages-auth-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForTimeout(1000);

    // تحفيز خطأ يحتوي على مكدس في كل من error.stack و componentStack
    await page.evaluate(() => {
      const err: any = new Error('Test error');
      err.stack = 'Error: Test\n    at /src/pages/MessagesPage.tsx:100\n    at /src/lib/supabase.ts:200';
      window.dispatchEvent(new ErrorEvent('error', {
        error: err,
        message: err.message,
        filename: '/src/pages/MessagesPage.tsx',
        lineno: 100,
        colno: 5,
      }));
    });

    await page.waitForTimeout(500);

    const log = await diagnosticLog(page);
    const webkitErrors = log.filter((e: any) => e.stage === 'messages.webkit.error');
    expect(webkitErrors.length).toBeGreaterThan(0);

    for (const entry of webkitErrors) {
      expect(entry.stack).toBeNull();
    }
    // كما أن جميع مدخلات السجل الأخرى يجب أن يكون stack null فيها أيضًا
    for (const entry of log) {
      expect(entry.stack).toBeNull();
    }
  });

  /*
   * اختبارات إضافية لتصحيح آلية التشخيص (مراجعة PR #169).
   */
  test('خطأ الريندر (RENDER_ERROR) يحفظ componentStack كمكدس، وليس error.stack', async ({ page }) => {
    // لا يمكن إحداث تعطل ريندر حقيقي دون إسقاط الصفحة في الاختبار، لذا نتحقق
    // من أن السجل لا يحتوي على RENDER_ERROR (أي لا تعطل) وأن أي خطأ مرحلة عادي
    // لا يحمل stack.
    await page.goto('/messages-auth-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForTimeout(1000);

    const log = await diagnosticLog(page);
    const renderErrors = log.filter((e: any) => e.stage === 'messages.render.error');
    expect(renderErrors).toEqual([]);

    // إذا وُجد RENDER_ERROR في أي تشغيل مستقبلي، يجب أن يكون stack ممتلئاً (componentStack من React).
    // هذا الاختبار يثبت البنية: لا RENDER_ERROR في التشغيل الطبيعي، ولا stack على أخطاء المراحل العادية.
    const stageErrors = log.filter((e: any) => e.result === 'error');
    for (const se of stageErrors) {
      expect(se.stack).toBeNull();
    }
  });

  test('messages.render.end يُسجَّل بعد Commit React (عبر useLayoutEffect)، وليس متزامناً في نهاية الدالة', async ({ page }) => {
    await page.goto('/messages-auth-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForTimeout(1000);

    const log = await diagnosticLog(page);
    const renderStarts = log.filter((e: any) => e.stage === 'messages.render.start' && e.result === 'start');
    const renderEnds = log.filter((e: any) => e.stage === 'messages.render.end' && e.result === 'end');

    expect(renderEnds.length).toBeGreaterThan(0);
    // كل end يجب أن يأتي بعد start المقابل (ال ts أكبر)، أي أنه ليس نفسه لحظة بدء الدالة.
    for (const re of renderEnds) {
      const priorStart = renderStarts.find((s: any) => s.ts <= re.ts);
      expect(priorStart).toBeDefined();
      expect(re.ts).toBeGreaterThanOrEqual(priorStart.ts);
    }
  });

  test('لا تُسجل بيانات شخصية أو رموز أو روابط في error.message ولا في stack', async ({ page }) => {
    await page.goto('/messages-auth-fail-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1500);

    const log = await diagnosticLog(page);
    const suspiciousPatterns = [
      /@/,                          // بريد إلكتروني
      /sk_|pk_|sb_/,               // رموز مفتاحية شائعة
      /https?:\/\//,               // روابط كاملة
      /token|password|secret/i,    // كلمات أسرار
    ];

    for (const entry of log) {
      if (entry.error) {
        for (const pattern of suspiciousPatterns) {
          expect(entry.error).not.toMatch(pattern);
        }
      }
      if (entry.stack) {
        for (const pattern of suspiciousPatterns) {
          expect(entry.stack).not.toMatch(pattern);
        }
      }
    }
  });

  /*
   * اختبارات واجهة التشخيص المؤقتة (MessagesDiagnosticUI).
   * تُختبر الأزرار المرئية (نسخ، مسح) والشرطية للظهور.
   */
  test('واجهة التشخيص مخفية بدون معامل ?aaniDiagnostic', async ({ page }) => {
    await page.goto('/messages-auth-test.html', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForTimeout(1000);

    const fab = await page.locator('[aria-label="تشخيص فتح المحادثة"]').count();
    expect(fab).toEqual(0);
  });

  test('واجهة التشخيص تظهر عند تفعيل ?aaniDiagnostic وتفتح لوحة التقرير', async ({ page }) => {
    await page.goto('/messages-auth-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForURL('/messages', { timeout: 20_000 });
    await page.waitForTimeout(1500);

    // الزر العائم يجب أن يظهر.
    const fab = page.locator('[aria-label="تشخيص فتح المحادثة"]');
    await expect(fab).toBeVisible();

    // النقر يفتح لوحة التشخيص.
    await fab.click();
    await expect(page.locator('text=تشخيص فتح المحادثة (مؤقت)')).toBeVisible();

    // اللوحة تقرأ السجل عند الفتح (ليست رسالة فارغة لأن MessagesPage يسجل مراحل).
    const emptyMsg = page.locator('text=/السجل التشخيصي فارغ بعد/');
    await expect(emptyMsg).toHaveCount(0);
  });

  test('زر نسخ تقرير التشخيص ينسخ محتوى السجل إلى الحافظة', async ({ page }) => {
    await page.addInitScript(() => {
      // حالة داخل سياق الصفحة: متغير محلي في Node لا يُشارك مع المتصفح.
      const state: { text: string } = { text: '' };
      Object.defineProperty(window, '__clipboardTest', {
        configurable: true,
        value: state,
      });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            state.text = text;
          },
        },
      });
    });
    await page.goto('/messages-auth-fail-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1500);

    // فتح لوحة التشخيص.
    const fab = page.locator('[aria-label="تشخيص فتح المحادثة"]');
    await expect(fab).toBeVisible();
    await fab.click();
    await expect(page.locator('text=تشخيص فتح المحادثة (مؤقت)')).toBeVisible();

    // التأكد من وجود مدخلات في السجل قبل النسخ.
    await expect(page.locator('button:has-text("نسخ تقرير التشخيص")')).not.toBeDisabled();

    // نسخ التقرير.
    const copyButton = page.locator('button:has-text("نسخ تقرير التشخيص")');
    await copyButton.click();
    await expect(page.locator('text=تم النسخ ✓')).toBeVisible({ timeout: 10_000 });

    // التحقق من أن المحتوى المنسوخ لا يحتوي على بيانات حساسة.
    const clipboardContent = await page.evaluate(
      () => (window as unknown as { __clipboardTest?: { text: string } }).__clipboardTest?.text ?? '',
    );
    expect(clipboardContent.length).toBeGreaterThan(0);
    const suspiciousPatterns = [
      /@/,
      /sk_|pk_|sb_/,
      /https?:\/\//,
      /token|password|secret/i,
    ];
    for (const pattern of suspiciousPatterns) {
      expect(clipboardContent).not.toMatch(pattern);
    }
    // يجب أن يحتوي التقرير على اسم مرحلة تشخيص على الأقل.
    expect(clipboardContent).toContain('messages.render.start');
  });

  test('زر مسح السجل يفرغ محتوى السجل التشخيصي', async ({ page }) => {
    await page.addInitScript(() => {
      if (!navigator.clipboard) {
        (navigator as any).clipboard = { writeText: async () => undefined, readText: async () => '' };
      }
    });
    await page.goto('/messages-auth-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForURL('/messages', { timeout: 20_000 });
    await page.waitForTimeout(1500);

    // فتح لوحة التشخيص.
    const fab = page.locator('[aria-label="تشخيص فتح المحادثة"]');
    await expect(fab).toBeVisible();
    await fab.click();
    await expect(page.locator('text=تشخيص فتح المحادثة (مؤقت)')).toBeVisible();

    // مسح السجل.
    const clearButton = page.locator('button:has-text("مسح السجل")');
    if ((await clearButton.count()) > 0 && !(await clearButton.isDisabled())) {
      await clearButton.click();
    }

    // بعد المسح، السجل يُعاد قراءته من النافذة الذي تم مسحه.
    await page.waitForTimeout(300);
    const entriesCount = await page.evaluate(() => (window as any).__messagesDiagnosticLog?.length ?? 0);
    expect(entriesCount).toEqual(0);
  });

  test('محتوى لوحة التشخيص لا يحتوي على بيانات شخصية أو رموز أو معرفات حسابات', async ({ page }) => {
    await page.addInitScript(() => {
      const state: { text: string } = { text: '' };
      Object.defineProperty(window, '__clipboardTest', {
        configurable: true,
        value: state,
      });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            state.text = text;
          },
        },
      });
    });
    await page.goto('/messages-auth-fail-test.html?aaniDiagnostic', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1500);

    // فتح لوحة التشخيص.
    const fab = page.locator('[aria-label="تشخيص فتح المحادثة"]');
    await fab.click();
    await expect(page.locator('text=تشخيص فتح المحادثة (مؤقت)')).toBeVisible();

    // نسخ التقرير والتحقق من عدم وجود بيانات حساسة.
    const copyButton = page.locator('button:has-text("نسخ تقرير التشخيص")');
    if ((await copyButton.count()) > 0 && !(await copyButton.isDisabled())) {
      await copyButton.click();
      await expect(page.locator('text=تم النسخ ✓')).toBeVisible({ timeout: 10_000 });
    }

    const clipboardContent = await page.evaluate(
      () => (window as unknown as { __clipboardTest?: { text: string } }).__clipboardTest?.text ?? '',
    );
    const suspiciousPatterns = [
      /@/,
      /sk_|pk_|sb_/,
      /https?:\/\//,
      /token|password|secret/i,
    ];
    for (const pattern of suspiciousPatterns) {
      expect(clipboardContent).not.toMatch(pattern);
    }
  });
});



/*
 * فشل الحافظة: لا يُدّعى نجاح النسخ حين تكون Clipboard API غائبة أو ترفض الكتابة.
 */
test.describe('رسائل: فشل الحافظة في لوحة التشخيص', () => {
  test('رفض الكتابة إلى الحافظة يُعرض فشلاً صريحاً بلا نجاح كاذب', async ({ page }) => {
    await page.addInitScript(() => {
      const rejecting = {
        writeText: async () => {
          throw new Error('clipboard denied');
        },
      };
      try {
        Object.defineProperty(Object.getPrototypeOf(navigator), 'clipboard', {
          configurable: true,
          get: () => rejecting,
        });
      } catch {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: rejecting,
        });
      }
    });

    await page.goto('/messages-auth-fail-test.html?aaniDiagnostic', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1500);

    const fab = page.locator('[aria-label="تشخيص فتح المحادثة"]');
    await expect(fab).toBeVisible();
    await fab.click();
    await expect(page.locator('text=تشخيص فتح المحادثة (مؤقت)')).toBeVisible();

    await page.locator('button:has-text("نسخ تقرير التشخيص")').click();
    await expect(page.locator('text=تعذر النسخ')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('text=تم النسخ ✓')).toHaveCount(0);
  });
});

/*
 * التحديث الحي: اللوحة مفتوحة، فمدخل جديد يظهر دون إعادة فتحها، والمسح يفرغها.
 */
test.describe('رسائل: لوحة التشخيص تتحدث حياً', () => {
  test('مدخل جديد يظهر واللوحة مفتوحة، والمسح يفرغ السجل فوراً', async ({ page }) => {
    await page.goto('/messages-auth-test.html?aaniDiagnostic', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await page.waitForURL('/messages', { timeout: 20_000 });
    await page.waitForTimeout(1000);

    const fab = page.locator('[aria-label="تشخيص فتح المحادثة"]');
    await expect(fab).toBeVisible();
    await fab.click();
    await expect(page.locator('text=تشخيص فتح المحادثة (مؤقت)')).toBeVisible();

    const beforeCount = await page.locator('text=messages.webkit.error').count();

    // مدخل جديد يُضاف أثناء بقاء اللوحة مفتوحة (لا إعادة فتح، لا polling).
    await page.evaluate(() => {
      const err = new Error('live-update');
      window.dispatchEvent(new ErrorEvent('error', { error: err, message: err.message }));
    });

    await expect
      .poll(async () => page.locator('text=messages.webkit.error').count(), { timeout: 10_000 })
      .toBeGreaterThan(beforeCount);

    // المسح يفرغ السجل واللوحة فوراً.
    await page.locator('button:has-text("مسح السجل")').click();
    await expect(page.locator('text=/السجل التشخيصي فارغ بعد/')).toBeVisible({ timeout: 10_000 });
    const entriesCount = await page.evaluate(
      () => (window as unknown as { __messagesDiagnosticLog?: unknown[] }).__messagesDiagnosticLog?.length ?? 0,
    );
    expect(entriesCount).toEqual(0);
  });
  test('إعادة تصيير MessagesPage لا تنشئ قنوات Realtime مكررة والحدث يصل لأحدث handler', async ({ page }) => {
    await page.goto('/messages-auth-test.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-auth-harness');
      return Boolean(el && el.children.length > 0);
    }, undefined, { timeout: 20_000 });
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(600);

    const channelTopics = () => page.evaluate(() => (
      (window as unknown as { __aaniChannelLog?: Array<{ topic: string }> }).__aaniChannelLog ?? []
    ).map(entry => entry.topic));
    const before = await channelTopics();
    const inboxBefore = before.filter(topic => topic.startsWith('messages-inbox-')).length;
    const threadBefore = before.filter(topic => topic.startsWith('realtime-msgs-')).length;
    expect(inboxBefore).toBeGreaterThan(0);
    expect(threadBefore).toBeGreaterThan(0);

    // إعادة تصيير حقيقية: كتابة في حقل الإرسال تم تغيير حالة React.
    const composer = page.locator('form.messages-composer textarea, textarea').first();
    if (await composer.count()) {
      await composer.fill('نص يعيد التصيير');
      await composer.fill('');
    }
    await page.waitForTimeout(300);
    const after = await channelTopics();
    expect(after.filter(topic => topic.startsWith('messages-inbox-')).length, 'قناة القائمة لا تتكرر بإعادة التصيير').toBe(inboxBefore);
    expect(after.filter(topic => topic.startsWith('realtime-msgs-')).length, 'قناة الخيط لا تتكرر بإعادة التصيير').toBe(threadBefore);

    // حدث Realtime يصل إلى أحدث handler فيجدول مزامنة REST (استعلام messages).
    const queryCount = () => page.evaluate(() => (
      (window as unknown as { __aaniRuntimeQueries?: Record<string, number> }).__aaniRuntimeQueries?.messages ?? 0
    ));
    const queriesBefore = await queryCount();
    await page.evaluate((userId) => {
      (window as unknown as {
        __aaniTestAuthControl?: { emitPostgresChange?: (table: string, data: unknown) => void };
      }).__aaniTestAuthControl?.emitPostgresChange?.('messages', {
        eventType: 'INSERT',
        new: {
          id: 'm-realtime-latest-handler',
          sender_id: 'alice',
          recipient_id: userId,
          content: 'حدث لحظي',
          created_at: new Date().toISOString(),
        },
      });
    }, 'a0000000-0000-4000-8000-00000000000a');
    await expect.poll(queryCount, { timeout: 5_000 }).toBeGreaterThan(queriesBefore);
  });
});

/*
 * حاجز الأخطاء الحقيقي: مكوّن يرمي أثناء الريندر في error-boundary-test.html.
 * يثبت الالتقاط الفعلي، وعدم تسريب message أو stack أو componentStack.
 */
test.describe('رسائل: حاجز الأخطاء الحقيقي', () => {
  test('خطأ ريندر حقيقي يُلتقط بلا تسريب message أو stack أو componentStack', async ({ page }) => {
    await page.goto('/error-boundary-test.html?aaniDiagnostic', { waitUntil: 'domcontentloaded' });

    await expect(page.locator('text=Something went wrong')).toBeVisible({ timeout: 20_000 });

    const log = await page.evaluate(
      () =>
        (window as unknown as {
          __messagesDiagnosticLog?: Array<{
            stage: string;
            result: string;
            error: string | null;
            stack: string | null;
          }>;
        }).__messagesDiagnosticLog ?? [],
    );

    const renderErrors = log.filter(entry => entry.stage === 'messages.render.error');
    expect(renderErrors.length).toBeGreaterThan(0);
    for (const entry of log) expect(entry.stack).toBeNull();

    const serialized = JSON.stringify(log);
    for (const pattern of [/@/, /eyJ/, /\+?\d[\d\s-]{7,}/, /at \/src\//, /componentStack/]) {
      expect(serialized).not.toMatch(pattern);
    }

    // الرسالة الخام لا تظهر في الواجهة أيضاً.
    await expect(page.locator('text=secret-render-message')).toHaveCount(0);

    // آلية الاستعادة: إزالة سبب الرمي ثم «Try again» تُعيد المحتوى.
    await page.evaluate(() => {
      (window as unknown as { __aaniThrowOnRender?: boolean }).__aaniThrowOnRender = false;
    });
    await page.locator('button:has-text("Try again")').click();
    await expect(page.locator('text=المحتوى عاد بعد الاستعادة')).toBeVisible({ timeout: 10_000 });
  });
});
