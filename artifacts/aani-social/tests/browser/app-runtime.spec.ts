import { expect, test, type Page } from '@playwright/test';

import { APP_RUNTIME_SESSION_STORAGE_KEY } from '../../src/test/appRuntimeClient';
import { waitForWelcomeToPass } from './welcomeWait';

// ============================================================================
// اختبارات تشغيل التطبيق (لا البناء ولا الأنواع): يُركَّب `App` الحقيقي في
// المتصفح بجلستين محكومتين، ويُثبت أن التطبيق يفتح ويتنقل فعلاً.
//
// لماذا وُجدت: بعد دمج PR #156 ظهرت شاشة «Something went wrong» عند فتح
// التطبيق. السبب أن App كان يستدعي `useRoute` داخل Array.some (خطاف داخل
// callback) ثم يستدعي `useLocation` بعد شروط عودة مبكرة، فيتغيّر عدد الخطافات
// بين رسم وآخر ويرمي React «Rendered more hooks than during the previous
// render». هذه الاختبارات تُشغّل المسار نفسه: رسم الانتظار ثم رسم الدخول أو
// القشرة، فتعود المشكلة فوراً إن عاد الترتيب المكسور.
//
// البيانات وهمية بالكامل: app-runtime-test.html يضع window.__aaniTestAuth،
// وsupabaseStub يبني عميلاً في الذاكرة (appRuntimeClient.ts). لا مشروع
// Supabase، ولا شبكة، ولا سر، ولا بيانات إنتاج.
// ============================================================================

// بعد إرجاع التركيب العادي (Switch/Route بلا Keep-Alive) لا توجد أقسام
// data-keepalive-* في التطبيق: الصفحة تُفك عند مغادرتها وتُركّب عند العودة،
// والدليل على التركيب هو محتوى <main> نفسه والحالة الفارغة الموحدة.
const APP_CONTENT = 'main.main-content';
const EMPTY_STATE = '[role="status"]';
const BOTTOM_NAV = 'nav.mobile-nav';
const ACCOUNT_A_ID = 'a0000000-0000-4000-8000-00000000000a';
const ACCOUNT_A_CACHE_KEY = `aani-offline-profile:v1:${ACCOUNT_A_ID}`;

async function waitForOfflineCache(page: Page, key = ACCOUNT_A_CACHE_KEY): Promise<void> {
  await expect.poll(
    () => page.evaluate(storageKey => window.localStorage.getItem(storageKey), key),
    { timeout: 20_000 },
  ).not.toBeNull();
}

/** أخطاء الصفحة غير الملتقطة (pageerror) — لا تُخفى ولا تُرشَّح إلا بنص صريح. */
function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
  return errors;
}

/** أخطاء الكونسول تُجمع كما هي؛ تُستخدم لإثبات غياب حلقة تحديث صريحة. */
function collectConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

/** حلقة تحديث الحالة: «Maximum update depth exceeded» أو تحذيرات التحديث المتكرر. */
function updateLoopErrors(consoleErrors: string[]): string[] {
  return consoleErrors.filter(text => text.includes('Maximum update depth exceeded'));
}

/**
 * لقطة DOM عند فشل التركيب: المسار الحالي، وجود <main> ونصه، وجود شريط
 * التبويبات، ونص أي عنصر alert.
 *
 * الغرض تشخيصي فقط: تُطبع في سجل CI وتُرفق برسالة الفشل، ولا تُستخدم لإخفاء
 * الفشل أو تخفيف الشرط.
 */
async function appRuntimeDiagnostics(page: Page) {
  return page.evaluate(() => ({
    url: `${window.location.pathname}${window.location.search}`,
    mainFound: Boolean(document.querySelector('main.main-content')),
    mainText: (document.querySelector('main.main-content')?.textContent ?? '').slice(0, 400),
    navFound: Boolean(document.querySelector('nav.mobile-nav')),
    alerts: Array.from(document.querySelectorAll('[role="alert"]')).map(alert =>
      (alert.textContent ?? '').slice(0, 200)),
    rootText: (document.getElementById('root')?.textContent ?? '').slice(0, 300),
  }));
}

/**
 * شاشة الترحيب المتحركة تغطي التطبيق في التشغيل البارد (~1.93s) ثم تختفي:
 * المساعد المشترك في welcomeWait.ts ينتظر أول رسم ثم اختفاءها قبل أي نقر أو قياس.
 */
async function openHarness(page: Page, routePath = '/', search = ''): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  // يُحاكي vite.test.config مسار النشر: مسار التطبيق يُخدم بصفحة harness،
  // فيبدأ التطبيق من /feed أو / فعلاً (كما في النشر) لا من مسار ملف .html.
  await page.goto(`${routePath}${search}`, { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
}

/** تنقّل حقيقي عبر Wouter: pushState ثم popstate (كما يفعل زر الرجوع). */
async function navigate(page: Page, path: string): Promise<void> {
  await page.evaluate(nextPath => {
    window.history.pushState({}, '', nextPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

/**
 * الصفحة الداخلية مركّبة: <main> موجود وفيه حالة فارغة معروضة. الرئيسية بلا
 * منشورات في العميل الوهمي (بقية الجداول قائمة فارغة)، فالحالة الفارغة الموحدة
 * دليل تركيب الصفحة لا دليل خطأ.
 */
async function waitForFeed(page: Page): Promise<void> {
  try {
    await expect(page.locator(APP_CONTENT)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(EMPTY_STATE).first()).toBeVisible({ timeout: 30_000 });
  } catch (error) {
    // تشخيص عند الفشل: أي بوابة ظهرت وما نص <main> (يُطبع في سجل CI).
    const snapshot = await appRuntimeDiagnostics(page);
    console.log('APP RUNTIME DIAGNOSTIC', JSON.stringify(snapshot));
    throw error;
  }
}

/**
 * صفحة داخلية أخرى (بحث/ملف/رسائل/ريلز) مركّبة: محتوى <main> غير فارغ.
 *
 * `main.main-content` نفسه لا يُشترط أن يكون مرئياً: الريلز حاوية ثابتة
 * (`position: fixed`) خارج التدفق، فيبقى ارتفاع <main> صفراً هناك — الصفحة
 * مركّبة ومحتواها معروض، والصندوق صفر ليس دليل إخفاء. الدليل هنا هو وجود
 * <main> واحد ونص صفحاته (textContent) غير فارغ.
 */
async function waitForPageContent(page: Page): Promise<void> {
  await expect(page.locator(APP_CONTENT)).toHaveCount(1);
  await expect.poll(
    async () => page.locator(APP_CONTENT).evaluate(element => (element.textContent ?? '').trim().length),
    { timeout: 30_000 },
  ).toBeGreaterThan(0);
}

/** نص الحاجز العام: ظهوره يعني أن خطأً وصل إلى أعلى الشجرة. */
async function expectNoGlobalCrash(page: Page): Promise<void> {
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
}

/** أخطاء ترتيب الخطافات تحديداً: نصّها لا يظهر في الشاشة، فالفحص عليها. */
function hookErrors(pageErrors: string[]): string[] {
  return pageErrors.filter(
    message => message.includes('Rendered more hooks')
      || message.includes('Rendered fewer hooks')
      || message.includes('Maximum update depth'),
  );
}

test.describe('تشغيل التطبيق الحقيقي', () => {
  test('بلا جلسة: شاشة الدخول تظهر ولا حاجز أخطاء', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page);

    // شاشة الانتظار تختفي بعد حسم الجلسة: الدخول يظهر بدلها.
    await expect(page.locator('.loading-screen')).toHaveCount(0, { timeout: 30_000 });
    await expectNoGlobalCrash(page);
    await expect(page.locator(BOTTOM_NAV)).toHaveCount(0);
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('جلسة محمّلة: القشرة والخلاصة تُعرضان بعد تحميل الملف', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    const consoleErrors = collectConsoleErrors(page);
    await openHarness(page, '/feed', '?auth=user');

    await waitForFeed(page);
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
    // حلقة تحديث الحالة (مثل lastParams) تظهر هنا صريحة، لا تُخفى.
    expect(updateLoopErrors(consoleErrors)).toEqual([]);
  });

  test('ريلز ثم العودة للخلاصة: الشاشتان تُركَّبان وتعملان بعد التنقل', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    const consoleErrors = collectConsoleErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    // شريط التبويبات يختفي تلقائياً عند التمرير للأسفل (سلوك مقصود)، ويُعاد
    // بالتمرير إلى أعلى الصفحة. الاختبار ينقر كما ينقر المستخدم: يُعاد الشريط
    // أولاً، ثم يُتحقق أن التبويب داخل الشاشة ولا شيء يغطيه، ثم يُنقر نقراً
    // حقيقياً — بلا force.
    //
    // سبب هذا التشديد (فشل WebKit مرة، ثم فشل الاثنين عند إضافة فحص الموضع):
    // صفحة harness كانت تُبنى بلا إضافة Tailwind في vite.test.config.ts، و
    // src/index.css يستورد "tailwindcss". فلم تُولَّد أي utility: `fixed`
    // و`bottom-0` و`z-40` على شريط التبويبات لم تعمل، فبقي الشريط في التدفق
    // العادي أسفل صفحة الخلاصة الطويلة — خارج الشاشة في Chromium وWebKit معاً.
    // `force: true` كان يخفي ذلك: Playwright يمرّر العنصر إلى الشاشة ثم ينقر،
    // فينجح في Chromium ويفشل في WebKit بلا سبب ظاهر. الإصلاح الحقيقي في
    // vite.test.config.ts (إضافة tailwindcss إلى harness)، وهذه الفحوص تمنع
    // عودة الصفحة غير المنسّقة أو الشريط الخارج عن الشاشة.
    await page.evaluate(() => window.scrollTo(0, 0));
    const reelsLink = page.locator(`${BOTTOM_NAV} a[href="/reels"]`);
    await expect(reelsLink).toBeVisible({ timeout: 30_000 });
    // التبويب داخل الشاشة فعلاً، والشريط عنصر `fixed` فعلاً: الحالة الثانية
    // تمنع عودة الـharness بلا CSS (بلا Tailwind): كان الشريط يبقى في التدفق
    // العادي أسفل صفحة طويلة، فيخرج عن الشاشة في المتصفحين. وعند الفشل يطبع
    // Playwright آخر قيمة مقروءة كاملة (الصندوق، transform، classList، الموضع).
    await expect.poll(
      () => reelsLink.evaluate(link => {
        const box = link.getBoundingClientRect();
        const nav = link.closest('nav');
        const navStyle = nav ? getComputedStyle(nav) : null;
        return {
          inViewport: box.top >= 0 && box.bottom <= window.innerHeight + 1,
          navPosition: navStyle ? navStyle.position : null,
          navBottom: navStyle ? navStyle.bottom : null,
          navTransform: navStyle ? navStyle.transform : null,
          navClass: nav ? String(nav.className) : null,
          linkTransform: getComputedStyle(link).transform,
          linkBox: { top: box.top, bottom: box.bottom, height: box.height },
          viewportHeight: window.innerHeight,
          bodyClass: document.body.className,
        };
      }),
      { timeout: 10_000 },
    ).toMatchObject({ inViewport: true, navPosition: 'fixed' });

    // ولا شيء يغطيه: مركز التبويب في hit-test هو الرابط نفسه، لا طبقة صفحة.
    const hitTest = await reelsLink.evaluate(link => {
      const box = link.getBoundingClientRect();
      const point = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      const top = document.elementFromPoint(point.x, point.y) as HTMLElement | null;
      return {
        hitsLink: Boolean(top && (top === link || link.contains(top))),
        covering: top ? `${top.tagName.toLowerCase()}.${String(top.className)}` : null,
        point,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        bodyClass: document.body.className,
      };
    });
    expect(hitTest, `REELS TAB HIT TEST ${JSON.stringify(hitTest)}`).toMatchObject({ hitsLink: true });

    await reelsLink.click();
    // النقر يجب أن ينقل المسار فعلاً: فشل النقر يُشخَّص هنا لا في مهلة الرؤية.
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/reels');

    // الريلز بلا منشورات في العميل الوهمي: الحالة الفارغة دليل تركيب الشاشة،
    // فكل مسار يُركَّب عند دخوله بعد إرجاع التركيب العادي.
    await waitForPageContent(page);
    await expect(page.locator(EMPTY_STATE).first()).toBeVisible({ timeout: 30_000 });

    // العودة عبر شريط التبويبات: يجب أن يبقى ظاهراً وقابلاً للنقر على تبويب
    // الريلز، وإلا لم يبق للمستخدم طريق للخروج من الريلز. النقر هنا بلا force،
    // فأي إخفاء للشريط يفشل صراحةً بدل أن يمرّ صامتاً بلا تنقّل.
    const bottomNav = page.locator(BOTTOM_NAV);
    const feedLink = page.locator(`${BOTTOM_NAV} a[href="/feed"]`);
    await expect(bottomNav).toBeVisible();
    await expect(feedLink).toBeVisible();
    await feedLink.click();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/feed');
    await waitForFeed(page);

    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
    expect(updateLoopErrors(consoleErrors)).toEqual([]);
  });

  test('البحث والملف الشخصي ثم الخلاصة: كل شاشة تُركَّب عند دخولها', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    await navigate(page, '/search');
    await waitForPageContent(page);
    expect(new URL(page.url()).pathname).toBe('/search');

    await navigate(page, '/profile');
    await waitForPageContent(page);
    expect(new URL(page.url()).pathname).toBe('/profile');

    await navigate(page, '/feed');
    await waitForFeed(page);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('تغيير التبويب والملف الشخصي: الشريط السفلي ظاهر عند أعلى الصفحة ويبقى بعد التنقل', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();

    const expectVisibleStable = async () => {
      await expect.poll(
        () => page.locator(BOTTOM_NAV).evaluate(nav => {
          const box = nav.getBoundingClientRect();
          const style = window.getComputedStyle(nav);
          return {
            hidden: nav.classList.contains('is-hidden'),
            inViewport: box.top >= 0 && box.bottom <= window.innerHeight + 1,
            pointerEvents: style.pointerEvents,
            opacity: style.opacity,
            links: nav.querySelectorAll('a').length,
          };
        }),
        { timeout: 4_000 },
      ).toEqual({
        hidden: false,
        inViewport: true,
        pointerEvents: 'auto',
        opacity: '1',
        links: 5,
      });
    };

    const swipe = async (direction: 'up' | 'down') => {
      const result = await page.evaluate((moveDirection) => {
        if (typeof window.TouchEvent !== 'function') return 'no-touchevent';
        const target = document.body;
        const makeTouch = (clientY: number): Touch => {
          if (typeof Touch === 'function') {
            try {
              return new Touch({ identifier: 1, target, clientX: 80, clientY });
            } catch {
              // WebKit يعرّف Touch بلا مُنشئ عام: نكمل بكائن لمس ونضبط خصائص الحدث.
            }
          }
          return { identifier: 1, target, clientX: 80, clientY } as unknown as Touch;
        };
        const dispatchOne = (
          type: 'touchstart' | 'touchmove' | 'touchend',
          touch: Touch,
          active: boolean,
        ) => {
          const touches = active ? [touch] : [];
          try {
            target.dispatchEvent(new TouchEvent(type, {
              bubbles: true,
              cancelable: true,
              touches,
              targetTouches: touches,
              changedTouches: [touch],
            }));
            return;
          } catch {
            // WebKit قد يرفض كائن Touch غير أصلي في مُنشئ TouchEvent.
          }
          let event: Event;
          try {
            event = new TouchEvent(type, { bubbles: true, cancelable: true });
          } catch {
            event = new Event(type, { bubbles: true, cancelable: true });
          }
          Object.defineProperty(event, 'touches', { value: touches });
          Object.defineProperty(event, 'targetTouches', { value: touches });
          Object.defineProperty(event, 'changedTouches', { value: [touch] });
          target.dispatchEvent(event);
        };
        try {
          const startY = moveDirection === 'up' ? 300 : 200;
          const endY = moveDirection === 'up' ? 180 : 320;
          const start = makeTouch(startY);
          dispatchOne('touchstart', start, true);
          const move = makeTouch(endY);
          dispatchOne('touchmove', move, true);
          dispatchOne('touchend', move, false);
          return 'dispatched';
        } catch (error) {
          return `error:${error instanceof Error ? error.message : String(error)}`;
        }
      }, direction);
      test.skip(result !== 'dispatched', `synthetic touch unavailable: ${result}`);
      await page.waitForTimeout(80);
      await expectVisibleStable();
    };

    await expectVisibleStable();
    await swipe('up');
    await swipe('down');
    await swipe('up');

    await navigate(page, '/messages');
    await waitForPageContent(page);
    await expectVisibleStable();

    await navigate(page, '/feed');
    await waitForFeed(page);
    await expectVisibleStable();

    await navigate(page, '/profile');
    await waitForPageContent(page);
    await expectVisibleStable();

    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('الرسائل ثم الخلاصة: الشاشتان تُركَّبان بالتناوب', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    await navigate(page, '/messages');
    await waitForPageContent(page);
    expect(new URL(page.url()).pathname).toBe('/messages');

    await navigate(page, '/feed');
    await waitForFeed(page);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('تحديث الصفحة أثناء تسجيل الدخول: التطبيق يعود كما كان', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForFeed(page);
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('تسجيل الخروج: عودة إلى شاشة الدخول بلا أقسام قديمة', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    await page.locator('#test-sign-out').click();

    await expect(page.locator(BOTTOM_NAV)).toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);
    await expect(page.locator('.loading-screen')).toHaveCount(0);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('تبديل الحساب دون إعادة تحميل: القشرة والرئيسية تُركَّبان لحساب جديد', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    await page.locator('#test-sign-in-b').click();

    // القشرة تحمل key={user.id}، فتُفك شجرة الحساب الأول وتُركَّب شجرة الثاني،
    // والرئيسية تُركَّب من جديد بمحتواها (لا حالة حساب سابق).
    await expect(page.locator(BOTTOM_NAV)).toBeVisible({ timeout: 30_000 });
    await waitForFeed(page);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('فشل تحميل الملف: هيكل تحميل آمن بدل شاشة منع الدخول', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user&profile=fail');

    await expect(page.locator('[data-testid="profile-loading-skeleton"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/تعذر تحميل ملفك الشخصي/)).toHaveCount(0);
    await expect(page.locator(BOTTOM_NAV)).toHaveCount(0);
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('أول تشغيل وفشل قراءة الملف: يبقى هيكل التحميل ثم يُفتح التطبيق تلقائياً عند عودة الاتصال', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await page.addInitScript(() => {
      (window as unknown as { __aaniFailTable?: string }).__aaniFailTable = 'profiles';
    });
    await openHarness(page, '/feed', '?auth=user');

    await expect(page.locator('[data-testid="profile-loading-skeleton"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/تعذر تحميل ملفك الشخصي/)).toHaveCount(0);
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);

    await page.evaluate(() => {
      delete (window as unknown as { __aaniFailTable?: string }).__aaniFailTable;
      window.dispatchEvent(new Event('online'));
    });
    await waitForFeed(page);
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('فشل التحقق من التعطيل بسبب الشبكة لا يحجب التطبيق', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user&suspension=error');

    await waitForFeed(page);
    await expect(page.getByText('تعذّر التحقق من حالة حسابك')).toHaveCount(0);
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('إعادة تشغيل باردة دون اتصال فعلي: getSession يستعيد الجلسة من التخزين الدائم ثم معاينة آمنة للقراءة فقط', async ({ page, context }) => {
    const pageErrors = collectPageErrors(page);
    // الجلسة الأولى: تسجيل طبيعي يحفظ الجلسة في مخزن Supabase الدائم (localStorage).
    await page.goto('/feed?auth=user&persistSession=1', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(page);
    await waitForFeed(page);
    await waitForOfflineCache(page);
    const storedBeforeClose = await page.evaluate(
      key => window.localStorage.getItem(key),
      APP_RUNTIME_SESSION_STORAGE_KEY,
    );
    expect(storedBeforeClose, 'جلسة Supabase محفوظة في التخزين الدائم قبل الإغلاق').not.toBeNull();
    const storedSession = JSON.parse(storedBeforeClose ?? '{}') as {
      access_token?: string;
      refresh_token?: string;
      expires_at?: number;
      user?: { id?: string };
    };
    expect(storedSession.user?.id).toBe(ACCOUNT_A_ID);
    expect(storedSession.access_token).toBeTruthy();
    expect(storedSession.refresh_token).toBeTruthy();
    expect(Number(storedSession.expires_at), 'صلاحية الجلسة كافية لمنع تجديد الرمز أثناء الاختبار')
      .toBeGreaterThan(Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60);

    // إغلاق الصفحة بالكامل، ثم تشغيل بارد بصفحة جديدة في نفس السياق/التخزين
    // وبلا auth=user؛ لا تُنشأ جلسة من الاستعلام أو من ذاكرة العميل السابق.
    await page.close();
    const cold = await context.newPage();
    const coldErrors = collectPageErrors(cold);
    await cold.goto('/feed?coldOffline=1', { waitUntil: 'domcontentloaded' });
    await expect(cold.locator('[data-testid="cold-offline-holding"]')).toBeVisible({ timeout: 20_000 });
    expect(new URL(cold.url()).searchParams.get('auth'), 'بلا auth=user في التشغيل البارد').toBeNull();

    // قطع اتصال المتصفح فعلياً قبل بدء تركيب App.
    await context.setOffline(true);
    await expect.poll(() => cold.evaluate(() => navigator.onLine), { timeout: 10_000 }).toBe(false);

    const postReleaseRequests: string[] = [];
    const failedRequests: string[] = [];
    cold.on('request', request => postReleaseRequests.push(request.url()));
    cold.on('requestfailed', request => failedRequests.push(request.url()));
    await cold.evaluate(() => window.dispatchEvent(new Event('aani:cold-offline-go')));
    await waitForWelcomeToPass(cold);

    const preview = cold.locator('[data-testid="offline-preview"]');
    await expect(preview).toBeVisible({ timeout: 30_000 });
    // إثبات فشل قراءة profiles بسبب انقطاع الشبكة الفعلي: طلب probe حقيقي فشل.
    await expect.poll(
      () => failedRequests.some(url => url.includes('__aani_offline_probe')),
      { timeout: 10_000, message: 'طلب قراءة الملف فشل بسبب انقطاع شبكة المتصفح الفعلي' },
    ).toBe(true);
    const probeFailures = await cold.evaluate(() => (
      window as unknown as {
        __aaniProfileProbeResults?: { ok: boolean; online: boolean; errorName?: string; errorMessage?: string }[];
      }
    ).__aaniProfileProbeResults ?? []);
    expect(
      probeFailures.some(result => !result.ok && result.online === false),
      'قراءة profiles جُرّبت والمتصفح منقطع فعلاً',
    ).toBe(true);
    await expect(preview).toHaveAttribute('data-readonly', 'true');
    await expect(cold.locator('[data-testid="offline-preview-name"]')).toHaveText('Account A');
    await expect(cold.locator('[data-testid="offline-preview-username"]')).toHaveText('@account_a');
    await expect(cold.locator('[data-testid="offline-preview-badge"]')).toContainText('معاينة دون اتصال');
    await expect(cold.locator('[data-testid="offline-preview-skeleton"]')).toBeVisible();
    await expect(cold.locator('[data-testid="offline-preview-note"]')).toContainText('للقراءة فقط');

    // إثبات استعادة getSession الفعلية من مكتبة supabase-js من التخزين الدائم
    // أثناء انقطاع المتصفح ودون أي طلب شبكة.
    const restoredProof = await cold.evaluate(() => (
      window as unknown as {
        __aaniGetSessionRestored?: {
          key: string;
          userId: string;
          fromStorage: boolean;
          onlineAtRead: boolean;
          library: string;
          expiresAt: number | null;
        };
      }
    ).__aaniGetSessionRestored ?? null);
    expect(restoredProof, 'supabase-js.auth.getSession استعاد الجلسة من التخزين المحلي').toEqual({
      key: APP_RUNTIME_SESSION_STORAGE_KEY,
      userId: ACCOUNT_A_ID,
      fromStorage: true,
      onlineAtRead: false,
      library: '@supabase/supabase-js',
      expiresAt: storedSession.expires_at,
    });
    const storedDuringColdStart = await cold.evaluate(
      key => window.localStorage.getItem(key),
      APP_RUNTIME_SESSION_STORAGE_KEY,
    );
    expect(storedDuringColdStart, 'الجلسة الدائمة باقية كما هي').toBe(storedBeforeClose);
    expect(
      postReleaseRequests.filter(url => /supabase|auth\/v1/i.test(url)),
      'getSession لم يُجرِ طلب شبكة إلى Supabase/المصادقة',
    ).toEqual([]);

    // ليست القشرة الكاملة ولا أدوات الإدارة/المالية ولا أي عنصر كتابة.
    await expect(cold.locator(APP_CONTENT)).toHaveCount(0);
    await expect(cold.locator(BOTTOM_NAV)).toHaveCount(0);
    await expect(cold.locator('textarea, form, input, [contenteditable="true"]')).toHaveCount(0);
    await expect(cold.locator('a[href^="/admin"], a[href^="/core"]')).toHaveCount(0);
    await expectNoGlobalCrash(cold);
    expect(hookErrors(coldErrors)).toEqual([]);
    expect(hookErrors(pageErrors)).toEqual([]);

    // عودة الاتصال: لا تُغادر المعاينة لمجرد الحدث، بل بعد نجاح قراءة الملف
    // من الخادم فعلاً. نؤخر نجاح probe قليلاً ونثبت بقاء المعاينة أثناء الطلب.
    const probeAttemptsBeforeOnline = await cold.evaluate(() =>
      (window as unknown as { __aaniProfileProbeAttempts?: number }).__aaniProfileProbeAttempts ?? 0);
    await cold.evaluate(() => {
      (window as unknown as { __aaniProfileProbeDelayMs?: number }).__aaniProfileProbeDelayMs = 600;
    });
    await context.setOffline(false);
    await expect.poll(() => cold.evaluate(() => navigator.onLine), { timeout: 10_000 }).toBe(true);
    // حدثا online متقاربان: الثاني لا يبدأ طلب ملف ثانياً لأن المرجع أصبح loading متزامناً.
    await cold.evaluate(() => {
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('online'));
    });
    await cold.waitForTimeout(200);
    await expect(preview, 'المعاينة باقية أثناء طلب إعادة التحقق بعد عودة الاتصال').toBeVisible();
    await expect(cold.locator('[data-testid="offline-preview-name"]')).toHaveText('Account A');
    // لا واجهة كاملة قبل نجاح التحقق.
    await expect(cold.locator(APP_CONTENT)).toHaveCount(0);
    await expect(cold.locator(BOTTOM_NAV)).toHaveCount(0);
    await waitForFeed(cold);
    const probeAttemptsAfterOnline = await cold.evaluate(() =>
      (window as unknown as { __aaniProfileProbeAttempts?: number }).__aaniProfileProbeAttempts ?? 0);
    // طلب واحد فقط: قراءة الملف + قراءة الشارة = محاولتان، وليس أربعاً بسبب الحدثين.
    expect(
      probeAttemptsAfterOnline - probeAttemptsBeforeOnline,
      'حدثا online متقاربان لا يكرران طلب تحميل الملف',
    ).toBe(2);
    await expect(preview).toHaveCount(0);
    await expect(cold.locator(BOTTOM_NAV)).toBeVisible();
    await expect.poll(
      () => cold.evaluate(() => {
        const results = (window as unknown as {
          __aaniProfileProbeResults?: { ok: boolean; online: boolean }[];
        }).__aaniProfileProbeResults ?? [];
        return results.some(result => result.ok && result.online === true);
      }),
      { timeout: 10_000, message: 'قراءة الملف نجحت من الخادم بعد عودة الاتصال' },
    ).toBe(true);
  });

  test('تبديل الحساب عند فشل التحميل: لا تظهر بيانات الحساب A المحلية للحساب B', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await page.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(page);
    await waitForFeed(page);
    await waitForOfflineCache(page);

    await page.evaluate(() => {
      (window as unknown as { __aaniFailTable?: string }).__aaniFailTable = 'profiles';
    });
    await page.locator('#test-sign-in-b').click();

    await expect(page.locator('[data-testid="profile-loading-skeleton"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-testid="offline-preview"]')).toHaveCount(0);
    await expect(page.getByText('Account A')).toHaveCount(0);
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('حساب لم يكمل التسجيل لا يُفتح له التطبيق الكامل من النسخة المحلية', async ({ page, context }) => {
    const pageErrors = collectPageErrors(page);
    await page.goto('/feed?auth=user&onboarding=incomplete', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(page);
    await waitForOfflineCache(page);

    await page.close();
    const cold = await context.newPage();
    const coldErrors = collectPageErrors(cold);
    await cold.addInitScript(() => {
      (window as unknown as { __aaniFailTable?: string }).__aaniFailTable = 'profiles';
    });
    await cold.goto('/feed?auth=user&onboarding=incomplete', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(cold);

    await expect(cold.getByRole('heading', { name: /أكمل/ })).toBeVisible({ timeout: 30_000 });
    await expect(cold.locator('[data-testid="offline-preview"]')).toHaveCount(0);
    await expect(cold.locator(APP_CONTENT)).toHaveCount(0);
    await expect(cold.locator(BOTTOM_NAV)).toHaveCount(0);
    await expectNoGlobalCrash(cold);
    expect(hookErrors(coldErrors)).toEqual([]);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('النسخة المحلية لا تتجاوز MFA: تحدي مطلوب أو قراءة unavailable تمنع المعاينة', async ({ page, context }) => {
    await page.goto('/feed?auth=user&mfa=required', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(page);
    await waitForOfflineCache(page);
    await page.close();

    const required = await context.newPage();
    await required.addInitScript(() => {
      (window as unknown as { __aaniFailTable?: string }).__aaniFailTable = 'profiles';
    });
    await required.goto('/feed?auth=user&mfa=required', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(required);
    await expect(required.getByRole('heading', { name: 'التحقق بخطوتين' })).toBeVisible({ timeout: 30_000 });
    await expect(required.locator('[data-testid="offline-preview"]')).toHaveCount(0);
    await expect(required.locator(APP_CONTENT)).toHaveCount(0);
    await required.close();

    const unavailable = await context.newPage();
    await unavailable.addInitScript(() => {
      (window as unknown as { __aaniFailTable?: string }).__aaniFailTable = 'profiles';
    });
    await unavailable.goto('/feed?auth=user&mfa=error', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(unavailable);
    await expect(unavailable.getByText(/تعذر التحقق من حالة الحماية/)).toBeVisible({ timeout: 30_000 });
    await expect(unavailable.locator('[data-testid="offline-preview"]')).toHaveCount(0);
    await expect(unavailable.locator(APP_CONTENT)).toHaveCount(0);
    await unavailable.close();
  });

  test('فشل استعادة الجلسة ليس تسجيل خروج ولا دخولاً ببيانات محلية، ويعيد المحاولة بنجاح', async ({ page, context }) => {
    await page.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(page);
    await waitForFeed(page);
    await waitForOfflineCache(page);
    await page.close();

    const cold = await context.newPage();
    const coldErrors = collectPageErrors(cold);
    await cold.addInitScript(() => {
      (window as unknown as { __aaniSessionRestoreFail?: boolean }).__aaniSessionRestoreFail = true;
    });
    await cold.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(cold);

    await expect(cold.locator('[data-testid="session-restore-screen"]')).toBeVisible({ timeout: 30_000 });
    await expect(cold.locator('[data-testid="offline-preview"]')).toHaveCount(0);
    await expect(cold.getByLabel('تسجيل الدخول السريع')).toHaveCount(0);
    await expect(cold.locator(APP_CONTENT)).toHaveCount(0);

    await cold.evaluate(() => {
      delete (window as unknown as { __aaniSessionRestoreFail?: boolean }).__aaniSessionRestoreFail;
    });
    await cold.locator('[data-testid="session-restore-retry"]').click();
    await waitForFeed(cold);
    await expect(cold.locator('[data-testid="session-restore-screen"]')).toHaveCount(0);
    await expectNoGlobalCrash(cold);
    expect(hookErrors(coldErrors)).toEqual([]);
  });

  test('إغلاق التطبيق ثم تشغيله دون اتصال مع فشل استعادة الجلسة: لا يُعرض ملف محلي كدخول صامت', async ({ page, context }) => {
    await page.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(page);
    await waitForFeed(page);
    await waitForOfflineCache(page);
    await page.close();

    const cold = await context.newPage();
    await cold.addInitScript(() => {
      (window as unknown as { __aaniSessionRestoreFail?: boolean }).__aaniSessionRestoreFail = true;
    });
    await cold.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(cold);
    await expect(cold.locator('[data-testid="session-restore-screen"]')).toBeVisible({ timeout: 30_000 });
    await expect(cold.locator('[data-testid="offline-preview"]')).toHaveCount(0);
    await expect(cold.getByLabel('تسجيل الدخول السريع')).toHaveCount(0);
  });

  test('تعطيل مؤكد ثم فشل refresh بالشبكة: شاشة التعطيل تبقى ولا تظهر واجهة التطبيق', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user&suspension=suspended-then-fail');

    await expect(page.locator('[data-testid="suspension-screen"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);

    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(500);
    await expect(page.locator('[data-testid="suspension-screen"]')).toBeVisible();
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);
    await expect(page.locator(BOTTOM_NAV)).toHaveCount(0);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('تعطيل مؤكد ثم تأكيد خادمي صريح بإلغائه: يُفتح التطبيق بعد التأكيد فقط', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user&suspension=suspended-then-clear');

    await expect(page.locator('[data-testid="suspension-screen"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);

    await page.evaluate(() => {
      (window as unknown as { __aaniSuspensionRecover?: boolean }).__aaniSuspensionRecover = true;
      window.dispatchEvent(new Event('online'));
    });
    await waitForFeed(page);
    await expect(page.locator('[data-testid="suspension-screen"]')).toHaveCount(0);
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('نتيجة getSession المتأخرة لا تستبدل حدث مصادقة أحدث', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await page.addInitScript(() => {
      (window as unknown as { __aaniGetSessionRace?: { delayMs: number } }).__aaniGetSessionRace = { delayMs: 900 };
    });
    await page.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#test-sign-in-b')).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => page.evaluate(() => (
      window as unknown as { __aaniAuthListenerCount?: number }
    ).__aaniAuthListenerCount ?? 0), { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
    // حدث SIGNED_IN للحساب B يصل قبل نتيجة getSession المحتجزة للحساب A.
    await page.locator('#test-sign-in-b').click();
    await expect.poll(
      () => page.evaluate(() => (
        window as unknown as { __aaniRuntimeQueries?: { profiles?: number } }
      ).__aaniRuntimeQueries?.profiles ?? 0),
      { timeout: 5_000 },
    ).toBeGreaterThanOrEqual(1);
    const profileQueriesAfterB = await page.evaluate(() => (
      window as unknown as { __aaniRuntimeQueries?: { profiles?: number } }
    ).__aaniRuntimeQueries?.profiles ?? 0);
    await page.waitForTimeout(1_200);
    const profileQueriesLater = await page.evaluate(() => (
      window as unknown as { __aaniRuntimeQueries?: { profiles?: number } }
    ).__aaniRuntimeQueries?.profiles ?? 0);
    expect(profileQueriesLater, 'النتيجة المتأخرة لم تُعِد تحميل ملف الحساب A فوق B').toBe(profileQueriesAfterB);
    await waitForWelcomeToPass(page);
    await waitForFeed(page);
    await expect(page.locator('[data-testid="session-restore-screen"]')).toHaveCount(0);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('فشل getSession المتأخر بعد حدث مصادقة أحدث لا يسجّل فشل استعادة ولا يغيّر الواجهة', async ({ page }) => {
    const consoleErrors = collectConsoleErrors(page);
    await page.addInitScript(() => {
      (window as unknown as { __aaniGetSessionRace?: { delayMs: number; reject: boolean } })
        .__aaniGetSessionRace = { delayMs: 900, reject: true };
    });
    await page.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#test-sign-in-b')).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => page.evaluate(() => (
      window as unknown as { __aaniAuthListenerCount?: number }
    ).__aaniAuthListenerCount ?? 0), { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
    await page.locator('#test-sign-in-b').click();
    await waitForWelcomeToPass(page);
    await waitForFeed(page);
    await page.waitForTimeout(1_200);
    await expect(page.locator('[data-testid="session-restore-screen"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="offline-preview"]')).toHaveCount(0);
    expect(consoleErrors.filter(text => text.includes('تعذر استعادة جلسة المستخدم'))).toEqual([]);
    await expectNoGlobalCrash(page);
  });

  test('المسار الديناميكي يُركِّب صفحة معرّفه ثم يعود إلى الرئيسية', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    const consoleErrors = collectConsoleErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    await navigate(page, '/profile/target-user');
    await waitForPageContent(page);
    expect(new URL(page.url()).pathname).toBe('/profile/target-user');

    // مغادرة المسار: الصفحة تُفك كما تُركّبت، والرئيسية تُركَّب من جديد.
    await navigate(page, '/feed');
    await waitForFeed(page);

    // العودة إلى المسار نفسه تُركِّب صفحته بمعرّفها كاملاً لا بـ params فارغة.
    await navigate(page, '/profile/target-user');
    await waitForPageContent(page);
    expect(new URL(page.url()).pathname).toBe('/profile/target-user');
    await expectNoGlobalCrash(page);
    // الخطأ المتوقع هنا بيانات ملف غير موجودة (عميل وهمي)، لا تعطّل التطبيق.
    expect(hookErrors(pageErrors)).toEqual([]);
    expect(updateLoopErrors(consoleErrors)).toEqual([]);
  });

  test('مسار غير معروف: صفحة 404 داخل التطبيق والقشرة باقية', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    await navigate(page, '/definitely-not-a-route');

    await expect(page.getByText('الصفحة غير موجودة')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });
});
