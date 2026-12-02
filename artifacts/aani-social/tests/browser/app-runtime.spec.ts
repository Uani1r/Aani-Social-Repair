import { expect, test, type Page } from '@playwright/test';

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

async function openHarness(page: Page, routePath = '/', search = ''): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  // يُحاكي vite.test.config مسار النشر: مسار التطبيق يُخدم بصفحة harness،
  // فيبدأ التطبيق من /feed أو / فعلاً (كما في النشر) لا من مسار ملف .html.
  await page.goto(`${routePath}${search}`, { waitUntil: 'domcontentloaded' });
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

/** صفحة داخلية أخرى (بحث/ملف/رسائل/ريلز) مركّبة: محتوى <main> غير فارغ. */
async function waitForPageContent(page: Page): Promise<void> {
  await expect(page.locator(APP_CONTENT)).toBeVisible({ timeout: 30_000 });
  await expect.poll(
    async () => (await page.locator(APP_CONTENT).innerText()).trim().length,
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

  test('فشل تحميل الملف: شاشة خطأ خادمية لا حاجز أخطاء', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user&profile=fail');

    await expect(page.getByText(/تعذر تحميل ملفك الشخصي/)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(BOTTOM_NAV)).toHaveCount(0);
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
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

test.describe('فشل صفحة واحدة لا يُسقط التطبيق', () => {
  test('الصفحة المنهارة تُعرض ببديلها، والصفحة السليمة تعمل', async ({ page }) => {
    await page.goto('/page-error-test.html', { waitUntil: 'domcontentloaded' });

    await page.locator('#go-healthy').click();
    await expect(page.locator('section[data-keepalive-page="probe-healthy"][data-keepalive-active="true"]'))
      .toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('صفحة سليمة')).toBeVisible();

    await page.locator('#go-crash').click();
    await expect(page.locator('section[data-keepalive-page="probe-crash"] [data-keepalive-error="true"]'))
      .toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Something went wrong')).toHaveCount(0);

    await page.locator('#go-healthy').click();
    await expect(page.locator('section[data-keepalive-page="probe-healthy"][data-keepalive-active="true"]'))
      .toBeVisible();
    await expect(page.locator('section[data-keepalive-page="probe-crash"]'))
      .toHaveAttribute('data-keepalive-active', 'false');
  });
});
