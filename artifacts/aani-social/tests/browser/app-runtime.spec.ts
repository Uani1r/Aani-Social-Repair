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

const FEED_ACTIVE = 'section[data-keepalive-page="feed"][data-keepalive-active="true"]';
const ACTIVE_SECTIONS = 'section[data-keepalive-active="true"]';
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
 * لقطة DOM وCSS لقسم Keep-Alive عند فشل الرؤية: أي صندوق فعلي له ولمحتواه،
 * وأي خصائص تجعله مخفياً (display/visibility/position/ارتفاع)، ومعها المسار
 * الحالي وحالة شريط التبويبات وكل الأقسام المركّبة ونص الحاجز إن ظهر.
 *
 * الغرض تشخيصي فقط: تُطبع في سجل CI وتُرفق برسالة الفشل، ولا تُستخدم لإخفاء
 * الفشل أو تخفيف الشرط. سبب إضافة المسار والشريط: فشل WebKit مرة بمهلة رؤية
 * بلا سبب ظاهر، والفرق بين «لم يحدث تنقّل» و«الشريط اختفى» يظهر من هنا وحده.
 */
async function keepAliveSectionDiagnostics(page: Page, pageId: string) {
  return page.evaluate(id => {
    type Box = { top: number; bottom: number; left: number; right: number; width: number; height: number };
    const boxOf = (element: Element | null): Box | null => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        width: rect.width,
        height: rect.height,
      };
    };
    const section = document.querySelector(`section[data-keepalive-page="${id}"]`);
    const style = section ? getComputedStyle(section) : null;
    const child = section ? (section.firstElementChild as HTMLElement | null) : null;
    const childStyle = child ? getComputedStyle(child) : null;
    const nav = document.querySelector('nav.mobile-nav');
    return {
      url: `${window.location.pathname}${window.location.search}`,
      found: Boolean(section),
      active: section ? section.getAttribute('data-keepalive-active') : null,
      ariaHidden: section ? section.getAttribute('aria-hidden') : null,
      display: style ? style.display : null,
      visibility: style ? style.visibility : null,
      position: style ? style.position : null,
      opacity: style ? style.opacity : null,
      minHeight: style ? style.minHeight : null,
      width: boxOf(section)?.width ?? null,
      height: boxOf(section)?.height ?? null,
      childClass: child ? String(child.className) : null,
      childDisplay: childStyle ? childStyle.display : null,
      childPosition: childStyle ? childStyle.position : null,
      childBox: boxOf(child),
      navBox: boxOf(nav),
      bodyClass: document.body.className,
      sections: Array.from(document.querySelectorAll('section[data-keepalive-page]')).map(element => ({
        page: element.getAttribute('data-keepalive-page'),
        active: element.getAttribute('data-keepalive-active'),
        error: Boolean(element.querySelector('[data-keepalive-error]')),
      })),
      rootText: (document.getElementById('root')?.textContent ?? '').slice(0, 300),
    };
  }, pageId);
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

async function waitForFeed(page: Page): Promise<void> {
  const feed = page.locator(FEED_ACTIVE);
  try {
    await expect(feed).toBeVisible({ timeout: 30_000 });
  } catch (error) {
    // تشخيص عند الفشل: أي بوابة ظهرت وأي قسم نشط (يُطبع في سجل CI).
    const snapshot = await page.evaluate(() => ({
      url: `${window.location.pathname}${window.location.search}`,
      rootText: (document.getElementById('root')?.textContent ?? '').slice(0, 500),
      sections: Array.from(document.querySelectorAll('section[data-keepalive-page]')).map(section => ({
        page: section.getAttribute('data-keepalive-page'),
        active: section.getAttribute('data-keepalive-active'),
        failed: Boolean(section.querySelector('[data-keepalive-error]')),
      })),
    }));
    console.log('APP RUNTIME DIAGNOSTIC', JSON.stringify(snapshot));
    throw error;
  }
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
    await expect(page.locator('section[data-keepalive-page]')).toHaveCount(0);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('جلسة محمّلة: القشرة والخلاصة تُعرضان بعد تحميل الملف', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    const consoleErrors = collectConsoleErrors(page);
    await openHarness(page, '/feed', '?auth=user');

    await waitForFeed(page);
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    await expect(page.locator(ACTIVE_SECTIONS)).toHaveCount(1);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
    // حلقة تحديث الحالة (مثل lastParams) تظهر هنا صريحة، لا تُخفى.
    expect(updateLoopErrors(consoleErrors)).toEqual([]);
  });

  test('ريلز ثم العودة للخلاصة: قسم واحد نشط ونفس عقدة الصفحة', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    const consoleErrors = collectConsoleErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    await page.evaluate(() => {
      (window as unknown as { __feedNode?: Element | null }).__feedNode =
        document.querySelector('section[data-keepalive-page="feed"]');
    });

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

    const reelsActive = page.locator('section[data-keepalive-page="reels"][data-keepalive-active="true"]');
    try {
      // الشرط يبقى كما هو: القسم النشط يجب أن يكون مرئياً فعلاً لا فقط نشطاً.
      await expect(reelsActive).toBeVisible({ timeout: 30_000 });
    } catch (error) {
      // التشخيص يُطبع في السجل ويُرفق برسالة الفشل: الرسالة وحدها هي ما يظهر
      // في ملخص المهمة، فيصل التشخيص كاملاً بلا قراءة سجل بعيد.
      const snapshot = await keepAliveSectionDiagnostics(page, 'reels');
      console.log('REELS DIAGNOSTIC', JSON.stringify(snapshot));
      throw new Error(
        `REELS DIAGNOSTIC ${JSON.stringify(snapshot)}\n${error instanceof Error ? error.message : String(error)}`,
      );
    }
    await expect(page.locator(ACTIVE_SECTIONS)).toHaveCount(1);
    await expect(page.locator('section[data-keepalive-page="feed"]'))
      .toHaveAttribute('data-keepalive-active', 'false');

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

    const sameNode = await page.evaluate(() => {
      const feed = document.querySelector('section[data-keepalive-page="feed"]');
      return (window as unknown as { __feedNode?: Element | null }).__feedNode === feed;
    });
    expect(sameNode).toBe(true);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
    expect(updateLoopErrors(consoleErrors)).toEqual([]);
  });

  test('البحث والملف الشخصي ثم الخلاصة: صفحة واحدة نشطة في كل خطوة', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    await navigate(page, '/search');
    await expect(page.locator('section[data-keepalive-page="search"][data-keepalive-active="true"]'))
      .toBeVisible({ timeout: 30_000 });
    await expect(page.locator(ACTIVE_SECTIONS)).toHaveCount(1);

    await navigate(page, '/profile');
    await expect(page.locator('section[data-keepalive-page="profile"][data-keepalive-active="true"]'))
      .toBeVisible({ timeout: 30_000 });
    await expect(page.locator(ACTIVE_SECTIONS)).toHaveCount(1);

    await navigate(page, '/feed');
    await waitForFeed(page);
    await expect(page.locator(ACTIVE_SECTIONS)).toHaveCount(1);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('الرسائل ثم الخلاصة: قسمان فقط، والخلاصة تعود نشطة', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    await navigate(page, '/messages');
    await expect(page.locator('section[data-keepalive-page="messages"][data-keepalive-active="true"]'))
      .toBeVisible({ timeout: 30_000 });
    await expect(page.locator(ACTIVE_SECTIONS)).toHaveCount(1);

    await navigate(page, '/feed');
    await waitForFeed(page);
    await expect(page.locator('section[data-keepalive-page="messages"]'))
      .toHaveAttribute('data-keepalive-active', 'false');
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
    await expect(page.locator('section[data-keepalive-page]')).toHaveCount(0);
    await expect(page.locator('.loading-screen')).toHaveCount(0);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('تبديل الحساب دون إعادة تحميل: الصفحات تُركَّب من جديد', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    await page.evaluate(() => {
      (window as unknown as { __feedNode?: Element | null }).__feedNode =
        document.querySelector('section[data-keepalive-page="feed"]');
    });

    await page.locator('#test-sign-in-b').click();

    // القشرة تحمل key={user.id}، فتُفك شجرة الحساب الأول وتُركَّب شجرة الثاني.
    await page.waitForFunction(() => {
      const feed = document.querySelector('section[data-keepalive-page="feed"]');
      const previous = (window as unknown as { __feedNode?: Element | null }).__feedNode;
      return Boolean(feed) && feed !== previous
        && feed?.getAttribute('data-keepalive-active') === 'true';
    }, { timeout: 30_000 });

    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    await expect(page.locator(ACTIVE_SECTIONS)).toHaveCount(1);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('فشل تحميل الملف: شاشة خطأ خادمية لا حاجز أخطاء', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openHarness(page, '/feed', '?auth=user&profile=fail');

    await expect(page.getByText(/تعذر تحميل ملفك الشخصي/)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(BOTTOM_NAV)).toHaveCount(0);
    await expect(page.locator('section[data-keepalive-page]')).toHaveCount(0);
    await expectNoGlobalCrash(page);
    expect(hookErrors(pageErrors)).toEqual([]);
  });

  test('المسار الديناميكي يحتفظ بمعرّفه بعد مغادرته (لا params فارغة)', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    const consoleErrors = collectConsoleErrors(page);
    await openHarness(page, '/feed', '?auth=user');
    await waitForFeed(page);

    await navigate(page, '/profile/target-user');
    const targetPage = 'section[data-keepalive-page="/profile/target-user"]';
    await expect(page.locator(`${targetPage}[data-keepalive-active="true"]`))
      .toBeVisible({ timeout: 30_000 });

    // مغادرة المسار: الصفحة تبقى مركّبة بهويّتها، لا تُمرَّر إليها params فارغة.
    await navigate(page, '/feed');
    await waitForFeed(page);
    await expect(page.locator(targetPage)).toHaveAttribute('data-keepalive-active', 'false');
    await expect(page.locator('section[data-keepalive-page="/profile/undefined"]')).toHaveCount(0);

    // العودة إلى المسار نفسه تُظهر نفس القسم بهويّته.
    await navigate(page, '/profile/target-user');
    await expect(page.locator(`${targetPage}[data-keepalive-active="true"]`))
      .toBeVisible({ timeout: 30_000 });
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
