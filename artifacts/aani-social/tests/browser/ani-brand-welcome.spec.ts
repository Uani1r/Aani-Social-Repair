import { expect, test, type Page } from '@playwright/test';

// ============================================================================
// شعار Ani الكامل في الهيدر وشاشة التشغيل والترحيب المتحركة (App الحقيقي).
//
// يُثبت هذا الملف:
//   1) تسلسل الحركة: قبعة A ← رسم A معكوساً من (256,272) ← n ← i (الساق قبل
//      النقطة) ← التثبيت والترحيب ← التلاشي، بأزمنة من aaniWelcomeTimeline.
//   2) دورة حياة الشاشة آلة حالة حتمية (animating/holding/leaving/finished):
//      سحب الجاهزية أثناء التلاشي يلغي المؤقّت فوراً ويعيد الشاشة كاملة،
//      وعودتها تبدأ تلاشياً جديداً كاملاً، وonFinished مرة واحدة فقط، وإزالة
//      المكوّن تُنظّف كل المؤقّتات — بزمن مُتحكَّم فيه (Playwright clock).
//   3) ظهور شاشة الترحيب مرة واحدة لكل تشغيل بارد، ثم اختفاؤها وعدم عودتها
//      بإعادة التصيير أو تبديل الجلسة أو التنقل.
//   4) البوابات: مسجل ومكتمل، غير مسجل، إكمال ناقص، فشل تحميل الملف، MFA مطلوب
//      (شاشة التحدي)، MFA معلّق (بوابة تنتظر)، تعطيل معلّق، حساب معلّق، وفشل
//      التحقق من التعطيل — لا تتجاوزها الشاشة ولا تحل محل شاشة الانتظار/الخطأ.
//   5) الهيدر: تمركز الشعار الحقيقي في RTL وLTR على العروض 320/360/375/390/
//      414/428/480، بلا تداخل مع أي زر، وبقاء أحجام الأزرار كما هي.
//   6) الوصولية: status/aria-live/aria-atomic، الشعار زخرفي، المحتوى خلف
//      الشاشة inert + aria-hidden ولا يقبل التركيز، وطبقة الشاشة أعلى كل الطبقات.
//   7) معرّف mask فريد لكل نسخة (useId): شعار الهيدر وشعار الترحيب معاً.
//   8) احترام prefers-reduced-motion: الشعار كاملاً فوراً والمدة المختصرة 80ms.
//
// البيانات وهمية بالكامل: app-runtime-test.html وsupabaseStub بلا شبكة ولا سر.
// صفحة welcome-animation-test.html (اختبار فقط) تركّب المكوّن بتحكّم مستقل في ready.
// ============================================================================

const WELCOME = '.aani-welcome';
const WELCOME_A = '.aani-welcome-a';
const WELCOME_N = '.aani-welcome-n';
const WELCOME_I_STEM = '.aani-welcome-i-stem';
const WELCOME_I_DOT = '.aani-welcome-i-dot';
const WELCOME_CAP = '.aani-welcome-cap';
const WELCOME_GREETING = '.aani-welcome-greeting';
const WELCOME_MARK = '.aani-welcome-mark';
const UNDERLAY = '.aani-app-underlay';
const HEADER = 'header.unified-top-header';
const HEADER_LOGO = '.unified-profile-section';
const HEADER_WORDMARK = '.unified-wordmark-logo';
const NEARBY = '.unified-nearby-button';
const ACTIONS = '.unified-actions-section';
const APP_CONTENT = 'main.main-content';
const BOTTOM_NAV = 'nav.mobile-nav';

async function openColdStart(page: Page, path = '/feed', search = '?auth=user'): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto(`${path}${search}`, { waitUntil: 'domcontentloaded' });
}

/** يقرأ خصائص الحركة المحسوبة لعناصر شاشة الترحيب (كما يراها المتصفح فعلاً). */
async function readAnimationState(page: Page) {
  return page.evaluate((selectors: Record<string, string>) => {
    const read = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const style = window.getComputedStyle(element);
      return {
        delay: style.animationDelay,
        duration: style.animationDuration,
        timing: style.animationTimingFunction,
        name: style.animationName,
        dashoffset: style.strokeDashoffset,
        dasharray: style.strokeDasharray,
        opacity: style.opacity,
      };
    };
    const out: Record<string, ReturnType<typeof read>> = {};
    for (const [key, selector] of Object.entries(selectors)) out[key] = read(selector);
    return out;
  }, {
    cap: WELCOME_CAP,
    a: WELCOME_A,
    n: WELCOME_N,
    stem: WELCOME_I_STEM,
    dot: WELCOME_I_DOT,
    greeting: WELCOME_GREETING,
  });
}

/** قياس تمركز الشعار في الهيدر وتداخله مع الأزرار (الشاشة الحالية). */
async function measureHeader(page: Page) {
  return page.evaluate((selectors: Record<string, string>) => {
    const box = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
        centerX: rect.left + rect.width / 2,
      };
    };
    const header = document.querySelector(selectors.header);
    const svg = header?.querySelector(selectors.wordmark);
    const svgRect = svg?.getBoundingClientRect();
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      header: box(selectors.header),
      logo: box(selectors.logo),
      nearby: box(selectors.nearby),
      actions: box(selectors.actions),
      wordmark: svgRect
        ? {
          left: svgRect.left,
          right: svgRect.right,
          top: svgRect.top,
          bottom: svgRect.bottom,
          width: svgRect.width,
          height: svgRect.height,
          centerX: svgRect.left + svgRect.width / 2,
        }
        : null,
      buttons: {
        bell: box('.unified-icon-button'),
        add: box('.unified-add-button'),
        settings: box('.unified-settings-button'),
      },
    };
  }, {
    header: HEADER,
    logo: HEADER_LOGO,
    nearby: NEARBY,
    actions: ACTIONS,
    wordmark: HEADER_WORDMARK,
  });
}

function overlaps(
  first: { left: number; right: number; top: number; bottom: number } | null,
  second: { left: number; right: number; top: number; bottom: number } | null,
): boolean {
  if (!first || !second) return false;
  return first.left < second.right - 1
    && second.left < first.right - 1
    && first.top < second.bottom - 1
    && second.top < first.bottom - 1;
}

async function clickControl(page: Page, id: string): Promise<void> {
  await page.locator(`#${id}`).evaluate((element: HTMLElement) => element.click());
}

/**
 * يفتح صفحة اختبار شاشة الترحيب بزمن متحكَّم فيه (Playwright clock):
 * يُثبّت الساعة قبل التحميل، ثم يجمّدها بعد التحميل، ثم يُعيد تركيب المكوّن
 * فتكون الحالة الأولى 'animating' وكل المؤقّتات معلّقة لا تعمل إلا بـrunFor —
 * فاختبار السحب والإرجاع والتلاشي حتمي بلا أي انتظار زمني حقيقي.
 */
async function openWelcomeHarness(page: Page, ready = true): Promise<void> {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00.000Z') });
  await page.goto(`/welcome-harness?ready=${ready ? 'true' : 'false'}`, { waitUntil: 'domcontentloaded' });
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 1);
  await clickControl(page, 'welcome-remount');
  await expect(page.locator(WELCOME)).toHaveCount(1);
  await expect(page.locator('#welcome-mounted')).toHaveAttribute('data-mounted', 'true');
  await expect(page.locator('#welcome-ready-state')).toHaveAttribute('data-ready', ready ? 'true' : 'false');
  await expect(page.locator(WELCOME)).toHaveAttribute('data-aani-welcome', 'animating');
}

async function expectPhase(page: Page, phase: string): Promise<void> {
  await expect(page.locator(WELCOME)).toHaveCount(1);
  await expect(page.locator(WELCOME)).toHaveAttribute('data-aani-welcome', phase);
}

async function expectWelcomeStyle(page: Page) {
  return page.evaluate((selector: string) => {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) return null;
    const style = getComputedStyle(element);
    return {
      opacity: style.opacity,
      transitionDuration: style.transitionDuration,
      fade: element.style.getPropertyValue('--aani-welcome-fade'),
      leaving: element.classList.contains('is-leaving'),
    };
  }, WELCOME);
}

test.describe('شعار Ani الكامل وشاشة التشغيل والترحيب', () => {
  test('التسلسل: قبعة A ثم رسم A معكوساً من (256,272) ثم n ثم i (الساق قبل النقطة)', async ({ page }) => {
    // إيقاف الحركة عند أول حالة (paused) يجعل قراءة الحالة الأولى حتمية:
    // المتصفح يطبّق حالة البداية لكل عنصر قبل بدء زمنه (fill-mode: both).
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.setAttribute('data-aani-test-pause', 'true');
        style.textContent = '.aani-welcome, .aani-welcome * { animation-play-state: paused !important; }';
        document.head.appendChild(style);
      });
    });
    await openColdStart(page, '/feed', '?auth=user');
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });

    // مسار A معكوس يبدأ من نهاية المسار المرجعي (256,272).
    const paths = await page.evaluate((selectors: Record<string, string>) => ({
      a: document.querySelector(selectors.a)?.getAttribute('d') ?? '',
      n: document.querySelector(selectors.n)?.getAttribute('d') ?? '',
      stem: document.querySelector(selectors.stem)?.getAttribute('d') ?? '',
      cap: document.querySelector(selectors.cap)?.getAttribute('d') ?? '',
      dot: document.querySelector(selectors.dot)?.getAttribute('r') ?? '',
      greeting: document.querySelector(selectors.greeting)?.textContent ?? '',
      wordmark: document.querySelector(selectors.wordmark)?.getAttribute('viewBox') ?? '',
    }), {
      a: WELCOME_A,
      n: WELCOME_N,
      stem: WELCOME_I_STEM,
      cap: WELCOME_CAP,
      dot: WELCOME_I_DOT,
      greeting: WELCOME_GREETING,
      // شعار شاشة الترحيب نفسه (لا شعار الهيدر: قد لا يكون قد رُكّب بعد في WebKit).
      wordmark: WELCOME_MARK,
    });
    expect(paths.a.startsWith('M 256 272')).toBe(true);
    expect(paths.n.startsWith('M 362 336')).toBe(true);
    expect(paths.stem.startsWith('M 472 336')).toBe(true);
    expect(paths.cap.startsWith('M 240 248')).toBe(true);
    expect(paths.dot).toBe('16');
    expect(paths.greeting).toBe('أهلاً بك في آني');
    expect(paths.wordmark).toBe('168 122 332 242');

    // أزمنة الحركة المحسوبة: الترتيب والمدد ومنحنى easeInOutCubic.
    const state = await readAnimationState(page);
    expect(state.cap?.name).toBe('aani-welcome-cap');
    expect(state.cap?.delay).toBe('0s');
    expect(state.cap?.duration).toBe('0.12s');
    expect(state.a?.name).toBe('aani-welcome-draw');
    expect(state.a?.delay).toBe('0.1s');
    expect(state.a?.duration).toBe('0.72s');
    expect(state.a?.timing).toBe('cubic-bezier(0.645, 0.045, 0.355, 1)');
    expect(state.n?.delay).toBe('0.76s');
    expect(state.n?.duration).toBe('0.4s');
    expect(state.n?.timing).toBe('cubic-bezier(0.645, 0.045, 0.355, 1)');
    expect(state.stem?.delay).toBe('1.1s');
    expect(state.stem?.duration).toBe('0.19s');
    expect(state.dot?.delay).toBe('1.3s');
    expect(state.dot?.duration).toBe('0.1s');
    expect(state.greeting?.delay).toBe('1.4s');
    expect(state.greeting?.duration).toBe('0.2s');

    // الحالة الأولى: الخطوط تُرسم بـstroke-dasharray/dashoffset؛ n وi وساق i
    // لم تبدأ بعد (dashoffset = 1)، والنقطة وعبارة الترحيب مخفيتان (opacity 0).
    expect(state.a?.dasharray).not.toBe('none');
    expect(state.n?.dasharray).not.toBe('none');
    expect(state.stem?.dasharray).not.toBe('none');
    expect(Number.parseFloat(state.a?.dashoffset ?? '0')).toBeGreaterThan(0);
    expect(Number.parseFloat(state.n?.dashoffset ?? '0')).toBe(1);
    expect(Number.parseFloat(state.stem?.dashoffset ?? '0')).toBe(1);
    expect(Number.parseFloat(state.dot?.opacity ?? '1')).toBe(0);
    expect(Number.parseFloat(state.greeting?.opacity ?? '1')).toBe(0);

    // إعادة الحركة ثم بعد انتهائها وتلاشيها: تختفي الشاشة وتظهر الوجهة الصحيحة.
    await page.evaluate(() => {
      document.querySelectorAll('style[data-aani-test-pause]').forEach(style => style.remove());
    });
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toBeVisible({ timeout: 15_000 });
  });

  test('شاشة الترحيب مرة واحدة: لا تعود بالتنقل ولا بتبديل الجلسة ولا بإعادة التصيير', async ({ page }) => {
    await openColdStart(page, '/feed', '?auth=user');
    // التشغيل البارد يعرضها ثم تُزال من DOM (لا تبقى بـopacity 0).
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toBeVisible({ timeout: 15_000 });

    // تنقّل Wouter (بلا إعادة تحميل): لا تعود الشاشة.
    await page.evaluate(() => {
      window.history.pushState({}, '', '/profile');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.locator(WELCOME)).toHaveCount(0);

    // تسجيل الخروج ثم الدخول داخل الصفحة نفسها (تحديث جلسة): لا تعود الشاشة.
    // (بعد الخروج على /profile لا يطابق المسار مسارات الدخول، فيكفي: لا <main>
    // للتطبيق ولا شريط تبويبات ولا شاشة ترحيب.)
    await page.locator('#test-sign-out').click();
    await expect(page.locator(APP_CONTENT)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(BOTTOM_NAV)).toHaveCount(0);
    await expect(page.locator(WELCOME)).toHaveCount(0);
    await page.locator('#test-sign-in-b').click();
    await expect(page.locator(APP_CONTENT)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(WELCOME)).toHaveCount(0);
  });

  test('تغيّر حالة الجلسة أثناء شاشة الترحيب: التلاشي يكتمل والشاشة تُزال من DOM', async ({ page }) => {
    // الخلل السابق: إعادة الرسم عند بدء التلاشي (is-leaving) كانت تلغي مؤقت التلاشي
    // نفسه، فتبقى .aani-welcome في DOM للأبد.
    await openColdStart(page, '/', '?auth=user');
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });

    // تسجيل الخروج فوراً أثناء عرض الشاشة: لا يعلق التلاشي ولا تبقى الطبقة،
    // ثم تظهر بوابة الدخول على المسار / (الخروج لا يتجاوز بوابات المصادقة).
    await page.locator('#test-sign-out').click();
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator('[aria-label="تسجيل الدخول السريع"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);

    // إعادة تشغيل كاملة ثم تبديل الحساب أثناء شاشة الترحيب الجديدة.
    await openColdStart(page, '/', '?auth=user');
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });
    await page.locator('#test-sign-in-b').click();
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toBeVisible({ timeout: 15_000 });
  });

  test('البوابات: لا تتجاوز شاشة الترحيب أي بوابة — دخول، إكمال، خطأ، MFA، تعطيل', async ({ page }) => {
    // 1) غير مسجل: شاشة الدخول بعد شاشة الترحيب (المسار / يعرض بوابة الدخول).
    // بلا auth=user وبلا بحث (الوسيط الافتراضي هو '?auth=user').
    await openColdStart(page, '/', '');
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator('[aria-label="تسجيل الدخول السريع"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);

    // 2) حساب جديد لم يكمل التسجيل: شاشة الإكمال بعد شاشة الترحيب.
    await openColdStart(page, '/feed', '?auth=user&onboarding=incomplete');
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'أكمل ملفك' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);

    // 3) فشل تحميل الملف الشخصي: شاشة الخطأ بعد شاشة الترحيب.
    await openColdStart(page, '/feed', '?auth=user&profile=fail');
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText(/تعذر تحميل ملفك الشخصي/)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);

    // 4) MFA مطلوب (aal1 مع عامل مؤكد): شاشة التحقق بخطوتين بعد الترحيب، بلا قشرة.
    await openColdStart(page, '/feed', '?auth=user&mfa=required');
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'التحقق بخطوتين' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);
    await expect(page.locator(BOTTOM_NAV)).toHaveCount(0);

    // 5) MFA معلّق (بوابة لم تُحسم): الشاشة تبقى ظاهرة في حالة holding ولا
    // تظهر القشرة ولا شاشة التحقق — لا تتجاوز البوابة ولا تنتظر لأجلها فقط.
    await openColdStart(page, '/feed', '?auth=user&mfa=pending');
    await expect(page.locator(`${WELCOME}[data-aani-welcome="holding"]`)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(WELCOME)).toHaveCount(1);
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'التحقق بخطوتين' })).toHaveCount(0);
    await expect(page.locator(WELCOME)).toHaveAttribute('aria-live', 'polite');

    // 6) تحقق التعطيل معلّق (بوابة تنتظر): الشاشة تبقى holding بلا قشرة ولا شاشة تعطيل.
    await openColdStart(page, '/feed', '?auth=user&suspension=pending');
    await expect(page.locator(`${WELCOME}[data-aani-welcome="holding"]`)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(WELCOME)).toHaveCount(1);
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);
    await expect(page.locator('[data-testid="suspension-screen"]')).toHaveCount(0);

    // 7) حساب معلّق مؤكَّد من الخادم: شاشة التعطيل بعد الترحيب، بلا قشرة.
    await openColdStart(page, '/feed', '?auth=user&suspension=suspended');
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator('[data-testid="suspension-screen"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);
    await expect(page.locator(BOTTOM_NAV)).toHaveCount(0);

    // 8) فشل التحقق من التعطيل: شاشة تعذّر التحقق بعد الترحيب (fail-closed).
    await openColdStart(page, '/feed', '?auth=user&suspension=error');
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText(/تعذّر التحقق من حالة حسابك/)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toHaveCount(0);
  });

  test('الهيدر: تمركز الشعار الحقيقي في RTL وLTR على كل العروض، بلا تداخل وحجم الأزرار كما هو', async ({ page }) => {
    await openColdStart(page, '/feed', '?auth=user');
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toBeVisible({ timeout: 15_000 });

    for (const width of [320, 360, 375, 390, 414, 428, 480]) {
      await page.setViewportSize({ width, height: 844 });
      for (const direction of ['rtl', 'ltr'] as const) {
        await page.evaluate((dir) => {
          const bar = document.querySelector('.unified-top-bar');
          bar?.setAttribute('dir', dir);
          document.documentElement.setAttribute('dir', dir);
        }, direction);
        // إطار واحد بعد تغيير الاتجاه/الحجم ليُطبَّق التخطيط.
        await page.evaluate(() => new Promise<void>(resolve => {
          window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
        }));

        const measured = await measureHeader(page);
        expect(measured.header, 'الهيدر مركّب').not.toBeNull();
        expect(measured.wordmark, 'شعار Ani الكامل في الهيدر').not.toBeNull();
        if (!measured.header || !measured.wordmark) continue;

        // الارتفاع ضمن 30–34px (30 عند 360px وأقل) والعرض تلقائي حسب النسبة.
        expect(measured.wordmark.height, `${direction} ${width}px`).toBeGreaterThanOrEqual(29.5);
        expect(measured.wordmark.height, `${direction} ${width}px`).toBeLessThanOrEqual(34.5);
        expect(measured.wordmark.width).toBeGreaterThan(measured.wordmark.height);
        // النسبة الهندسية محفوظة (332×242): لا قصّ ولا تمديد ولا تشويه.
        const ratio = measured.wordmark.width / measured.wordmark.height;
        expect(Math.abs(ratio - 332 / 242), `نسبة الشعار ${ratio.toFixed(3)} (${direction}, ${width}px)`).toBeLessThan(0.06);
        // الشعار داخل الشاشة والهيدر: لا خروج ولا قصّ.
        expect(measured.wordmark.left).toBeGreaterThanOrEqual(0);
        expect(measured.wordmark.right).toBeLessThanOrEqual(measured.viewport.width);
        expect(measured.wordmark.top).toBeGreaterThanOrEqual(measured.header.top - 1);
        expect(measured.wordmark.bottom).toBeLessThanOrEqual(measured.header.bottom + 1);

        // المركز الحقيقي للهيدر: ±1.5px في الاتجاهين وعلى كل عرض.
        const offset = Math.abs(measured.wordmark.centerX - measured.header.centerX);
        expect(offset, `انحراف مركز الشعار ${offset.toFixed(2)}px (${direction}, ${width}px)`).toBeLessThanOrEqual(1.5);

        // لا تداخل مع أي زر (ومنها الإعدادات عند وجودها)، والأزرار كما هي.
        expect(overlaps(measured.wordmark, measured.nearby)).toBe(false);
        expect(overlaps(measured.wordmark, measured.actions)).toBe(false);
        expect(overlaps(measured.wordmark, measured.buttons.bell)).toBe(false);
        expect(overlaps(measured.wordmark, measured.buttons.add)).toBe(false);
        expect(overlaps(measured.wordmark, measured.buttons.settings)).toBe(false);
        expect(overlaps(measured.nearby, measured.buttons.add)).toBe(false);
        expect(overlaps(measured.nearby, measured.buttons.bell)).toBe(false);
        expect(overlaps(measured.buttons.add, measured.buttons.bell)).toBe(false);
        expect(measured.nearby?.width).toBe(36);
        expect(measured.nearby?.height).toBe(36);
        expect(measured.buttons.add?.width).toBe(36);
        expect(measured.buttons.add?.height).toBe(36);
        expect(measured.buttons.bell?.width).toBe(32);
        expect(measured.buttons.bell?.height).toBe(32);
      }
    }
  });

  test('الوصولية والطبقات: status معلَن، المحتوى خلفها inert ولا ينال التركيز، وفوق كل طبقات التطبيق', async ({ page }) => {
    // غير مسجل على /: بوابة الدخول تحت الشاشة من أول لحظة (بلا انتظار جلسة).
    await openColdStart(page, '/', '');
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });

    const during = await page.evaluate((selectors: Record<string, string>) => {
      const welcome = document.querySelector<HTMLElement>(selectors.welcome);
      const underlay = document.querySelector<HTMLElement>(selectors.underlay);
      const wordmark = welcome?.querySelector<SVGElement>('.aani-welcome-mark');
      const welcomeStyle = welcome ? getComputedStyle(welcome) : null;
      const underlayMaxZ = underlay
        ? Math.max(0, ...Array.from(underlay.querySelectorAll<HTMLElement>('*'))
          .map(element => Number.parseInt(getComputedStyle(element).zIndex, 10) || 0))
        : 0;
      const centerElement = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      const button = underlay?.querySelector<HTMLElement>('button') ?? null;
      let focusable = false;
      if (button) {
        button.focus();
        focusable = document.activeElement === button;
      }
      return {
        role: welcome?.getAttribute('role') ?? null,
        ariaLive: welcome?.getAttribute('aria-live') ?? null,
        ariaAtomic: welcome?.getAttribute('aria-atomic') ?? null,
        greeting: welcome?.querySelector(selectors.greeting)?.textContent ?? '',
        wordmarkRole: wordmark?.getAttribute('role') ?? null,
        wordmarkHidden: wordmark?.getAttribute('aria-hidden') ?? null,
        wordmarkLabel: wordmark?.getAttribute('aria-label') ?? null,
        zIndex: welcomeStyle?.zIndex ?? null,
        overscroll: welcomeStyle?.overscrollBehavior ?? null,
        touchAction: welcomeStyle?.touchAction ?? null,
        sameParent: Boolean(welcome && underlay && welcome.parentElement === underlay.parentElement),
        underlayInert: Boolean(underlay?.hasAttribute('inert')),
        underlayAriaHidden: underlay?.getAttribute('aria-hidden') ?? null,
        underlayMaxZ,
        bodyOverflow: document.body.style.overflow,
        centerOnWelcome: Boolean(centerElement && welcome && (centerElement === welcome || welcome.contains(centerElement))),
        buttonFound: Boolean(button),
        focusableUnderInert: focusable,
      };
    }, {
      welcome: WELCOME,
      underlay: UNDERLAY,
      greeting: WELCOME_GREETING,
    });

    // دور دلالي معلَن: status مع polite وatomic، والنص مرة واحدة (الشعار زخرفي).
    expect(during.role).toBe('status');
    expect(during.ariaLive).toBe('polite');
    expect(during.ariaAtomic).toBe('true');
    expect(during.greeting).toBe('أهلاً بك في آني');
    expect(during.wordmarkRole).toBe('presentation');
    expect(during.wordmarkHidden).toBe('true');
    expect(during.wordmarkLabel).toBeNull();

    // أعلى من كل طبقات التطبيق: 12000 فوق أعلى z-index داخل المحتوى، وبلا سلف
    // يحاصرها في Stacking Context (الطبقة والحاوية شقيقان في الشاشة الجذرية).
    expect(during.zIndex).toBe('12000');
    expect(during.underlayMaxZ).toBeLessThan(12000);
    expect(during.sameParent).toBe(true);
    expect(during.centerOnWelcome).toBe(true);
    expect(during.overscroll).toBe('contain');
    expect(during.touchAction).toBe('none');

    // المحتوى خلفها inert + aria-hidden، لا يفوز بالتركيز ولا يصل إليه Tab،
    // والتمرير مقفل خلفها.
    expect(during.underlayInert).toBe(true);
    expect(during.underlayAriaHidden).toBe('true');
    expect(during.bodyOverflow).toBe('hidden');
    expect(during.buttonFound).toBe(true);
    expect(during.focusableUnderInert).toBe(false);
    await page.keyboard.press('Tab');
    const tabbedInside = await page.evaluate((selector: string) => Boolean(document.activeElement?.closest(selector)), UNDERLAY);
    expect(tabbedInside).toBe(false);

    // بعد إزالة الشاشة: يعود المحتوى قابلاً للتفعيل والتركيز بلا inert أو aria-hidden.
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    const after = await page.evaluate((selectors: Record<string, string>) => {
      const underlay = document.querySelector<HTMLElement>(selectors.underlay);
      const button = underlay?.querySelector<HTMLElement>('button') ?? null;
      let focusable = false;
      if (button) {
        button.focus();
        focusable = document.activeElement === button;
      }
      return {
        underlayInert: Boolean(underlay?.hasAttribute('inert')),
        underlayAriaHidden: underlay?.getAttribute('aria-hidden') ?? null,
        bodyOverflow: document.body.style.overflow,
        focusableAfter: focusable,
      };
    }, { underlay: UNDERLAY });
    expect(after.underlayInert).toBe(false);
    expect(after.underlayAriaHidden).toBeNull();
    expect(after.bodyOverflow).not.toBe('hidden');
    expect(after.focusableAfter).toBe(true);
  });
});

test.describe('آلة حالة شاشة الترحيب (زمن متحكَّم فيه — Playwright clock)', () => {
  test('سحب الجاهزية أثناء التلاشي: إلغاء المؤقّت، إزالة is-leaving، opacity=1، ثم تلاشٍ جديد كامل وonFinished مرة واحدة', async ({ page }) => {
    await openWelcomeHarness(page, true);

    // animating: لا تلاشي قبل اكتمال الحركة الدنيا (1750ms).
    await expectPhase(page, 'animating');
    expect((await expectWelcomeStyle(page))?.opacity).toBe('1');
    await page.clock.runFor(1749);
    await expectPhase(page, 'animating');
    await page.clock.runFor(1);
    await expectPhase(page, 'leaving');

    // مدة CSS المحسوبة = مدة المؤقّت (180ms)؛ المتغيّر نفسه 180ms.
    const leavingStyle = await expectWelcomeStyle(page);
    expect(leavingStyle?.transitionDuration).toBe('0.18s');
    expect(leavingStyle?.fade).toBe('180ms');
    expect(leavingStyle?.leaving).toBe(true);

    // بعد 100ms من التلاشي (لم يكتمل 180ms): سحب الجاهزية.
    await page.clock.runFor(100);
    await expectPhase(page, 'leaving');
    await clickControl(page, 'welcome-ready-false');
    await expectPhase(page, 'holding');
    const heldStyle = await expectWelcomeStyle(page);
    expect(heldStyle?.leaving).toBe(false);
    expect(heldStyle?.opacity).toBe('1');
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '0');

    // انتظار أطول من مدة التلاشي السابقة: الشاشة لا تختفي ولا onFinished.
    await page.clock.runFor(600);
    await expectPhase(page, 'holding');
    expect((await expectWelcomeStyle(page))?.leaving).toBe(false);
    expect((await expectWelcomeStyle(page))?.opacity).toBe('1');
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '0');

    // عودة الجاهزية: تلاشٍ جديد كامل (لا المؤقّت الملغى).
    await clickControl(page, 'welcome-ready-true');
    await expectPhase(page, 'leaving');
    await page.clock.runFor(179);
    await expect(page.locator(WELCOME)).toHaveCount(1);
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '0');
    await page.clock.runFor(1);
    await expect(page.locator(WELCOME)).toHaveCount(0);
    await expect(page.locator('#welcome-mounted')).toHaveAttribute('data-mounted', 'false');
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '1');

    // لا نداء ثانٍ بعد الإزالة مهما تقدّم الزمن.
    await page.clock.runFor(2000);
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '1');
  });

  test('تكرار السحب والإعادة: كل عودة تبدأ تلاشياً جديداً كاملاً وonFinished مرة واحدة', async ({ page }) => {
    await openWelcomeHarness(page, true);
    await page.clock.runFor(1750);
    await expectPhase(page, 'leaving');

    // السحب الأول بعد 40ms من التلاشي.
    await page.clock.runFor(40);
    await clickControl(page, 'welcome-ready-false');
    await expectPhase(page, 'holding');

    // انتظار طويل: لا اختفاء.
    await page.clock.runFor(900);
    await expectPhase(page, 'holding');

    // إعادة ثم سحب ثانٍ بعد 120ms من التلاشي.
    await clickControl(page, 'welcome-ready-true');
    await expectPhase(page, 'leaving');
    await page.clock.runFor(120);
    await clickControl(page, 'welcome-ready-false');
    await expectPhase(page, 'holding');
    await page.clock.runFor(400);
    await expectPhase(page, 'holding');
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '0');

    // إعادة أخيرة: يبدأ التلاشي من الصفر ويكتمل في 180ms بالضبط.
    await clickControl(page, 'welcome-ready-true');
    await expectPhase(page, 'leaving');
    await page.clock.runFor(179);
    await expect(page.locator(WELCOME)).toHaveCount(1);
    await page.clock.runFor(1);
    await expect(page.locator(WELCOME)).toHaveCount(0);
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '1');
  });

  test('ready=false قبل اكتمال الحركة: animating ثم holding، ولا تعود قبل عودة ready', async ({ page }) => {
    await openWelcomeHarness(page, false);
    await expectPhase(page, 'animating');

    // قبل 1750ms: الحركة لم تكتمل بعد، وليست holding.
    await page.clock.runFor(1749);
    await expectPhase(page, 'animating');
    await page.clock.runFor(1);
    await expectPhase(page, 'holding');
    // انتظار طويل بلا جاهزية: تبقى ظاهرة كاملة.
    await page.clock.runFor(3000);
    await expectPhase(page, 'holding');
    expect((await expectWelcomeStyle(page))?.opacity).toBe('1');
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '0');

    // عودة الجاهزية بعد اكتمال الحركة: تلاشٍ كامل ثم إزالة.
    await clickControl(page, 'welcome-ready-true');
    await expectPhase(page, 'leaving');
    await page.clock.runFor(179);
    await expect(page.locator(WELCOME)).toHaveCount(1);
    await page.clock.runFor(1);
    await expect(page.locator(WELCOME)).toHaveCount(0);
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '1');
  });

  test('إزالة المكوّن أثناء المؤقّتات: تنظيف كل المؤقّتات ولا onFinished بعد الإزالة', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(`${error.name}: ${error.message}`));

    // إزالة أثناء التسلسل (قبل اكتمال الحركة الدنيا).
    await openWelcomeHarness(page, true);
    await page.clock.runFor(500);
    await clickControl(page, 'welcome-unmount');
    await expect(page.locator(WELCOME)).toHaveCount(0);
    await expect(page.locator('#welcome-mounted')).toHaveAttribute('data-mounted', 'false');
    await page.clock.runFor(5000);
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '0');

    // إعادة التركيب ثم إزالة أثناء التلاشي (المؤقّت يعمل).
    await clickControl(page, 'welcome-remount');
    await expectPhase(page, 'animating');
    await page.clock.runFor(1750);
    await expectPhase(page, 'leaving');
    await page.clock.runFor(60);
    await clickControl(page, 'welcome-unmount');
    await expect(page.locator(WELCOME)).toHaveCount(0);
    await page.clock.runFor(4000);
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '0');
    expect(pageErrors).toEqual([]);
  });

  test('معرّفا mask فريدان: شعار الهيدر وشعار الترحيب معاً بلا تكرار ولا ربط خاطئ', async ({ page }) => {
    await openWelcomeHarness(page, true);
    const svgs = await page.evaluate(() => Array.from(document.querySelectorAll<SVGSVGElement>('svg[data-aani-wordmark]')).map(svg => {
      const mask = svg.querySelector('mask');
      const masked = svg.querySelector('g[mask]');
      return {
        kind: svg.getAttribute('data-aani-wordmark') ?? '',
        maskId: mask?.id ?? '',
        maskAttr: masked?.getAttribute('mask') ?? '',
        ownMask: Boolean(mask && svg.contains(mask)),
        duplicated: mask ? document.querySelectorAll(`[id="${mask.id}"]`).length > 1 : false,
      };
    }));
    expect(svgs).toHaveLength(2);
    expect(svgs.map(item => item.kind).sort()).toEqual(['header', 'welcome']);
    const ids = svgs.map(item => item.maskId);
    expect(ids.every(id => id.length > 0)).toBe(true);
    expect(new Set(ids).size).toBe(2);
    for (const item of svgs) {
      expect(item.ownMask).toBe(true);
      expect(item.duplicated).toBe(false);
      expect(item.maskAttr).toBe(`url(#${item.maskId})`);
    }
  });
});

test.describe('شاشة الترحيب مع prefers-reduced-motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('الشعار كاملاً فوراً بلا رسم متتابع، والمدة المختصرة 80ms في CSS والمؤقّت', async ({ page }) => {
    // التقاط أول حالة محسوبة للشاشة عند ظهورها في التطبيق الحقيقي (بلا سباق
    // زمني: الشاشة قد تختفي قبل أن يقرأها الاختبار).
    await page.addInitScript(() => {
      const capture = () => {
        const holder = window as unknown as { __aaniWelcomeSnapshot?: Record<string, unknown> };
        if (holder.__aaniWelcomeSnapshot) return;
        const welcome = document.querySelector<HTMLElement>('.aani-welcome');
        if (!welcome) return;
        const readOne = (selector: string) => {
          const element = welcome.querySelector<SVGElement>(selector);
          if (!element) return null;
          const style = getComputedStyle(element);
          return { name: style.animationName, dashoffset: style.strokeDashoffset, opacity: style.opacity };
        };
        holder.__aaniWelcomeSnapshot = {
          a: readOne('.aani-welcome-a'),
          n: readOne('.aani-welcome-n'),
          stem: readOne('.aani-welcome-i-stem'),
          cap: readOne('.aani-welcome-cap'),
          dot: readOne('.aani-welcome-i-dot'),
          greeting: readOne('.aani-welcome-greeting'),
          transitionDuration: getComputedStyle(welcome).transitionDuration,
          fade: welcome.style.getPropertyValue('--aani-welcome-fade'),
        };
      };
      const observer = new MutationObserver(capture);
      document.addEventListener('DOMContentLoaded', () => {
        observer.observe(document.documentElement, { childList: true, subtree: true });
        capture();
      });
    });
    const startedAt = Date.now();
    await openColdStart(page, '/feed', '?auth=user');
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toBeVisible({ timeout: 15_000 });

    const snapshot = await page.evaluate(() => (
      window as unknown as {
        __aaniWelcomeSnapshot?: {
          a?: { name: string; dashoffset: string } | null;
          n?: { name: string; dashoffset: string } | null;
          stem?: { name: string; dashoffset: string } | null;
          cap?: { name: string } | null;
          dot?: { name: string; opacity: string } | null;
          greeting?: { name: string; opacity: string } | null;
          transitionDuration?: string;
          fade?: string;
        };
      }
    ).__aaniWelcomeSnapshot ?? null);
    expect(snapshot, 'حالة الشاشة عند ظهورها').not.toBeNull();
    if (!snapshot) return;

    // لا حركة رسم متتابعة: animation-name = none وdashoffset = 0 والشعار ظاهر.
    expect(snapshot.a?.name).toBe('none');
    expect(snapshot.n?.name).toBe('none');
    expect(snapshot.stem?.name).toBe('none');
    expect(Number.parseFloat(snapshot.a?.dashoffset ?? '1')).toBe(0);
    expect(Number.parseFloat(snapshot.n?.dashoffset ?? '1')).toBe(0);
    expect(Number.parseFloat(snapshot.stem?.dashoffset ?? '1')).toBe(0);
    expect(snapshot.cap?.name).toBe('none');
    expect(snapshot.dot?.name).toBe('none');
    expect(Number.parseFloat(snapshot.dot?.opacity ?? '0')).toBe(1);
    expect(snapshot.greeting?.name).toBe('none');
    expect(Number.parseFloat(snapshot.greeting?.opacity ?? '0')).toBe(1);
    // المدة المختصرة نفسها في CSS والمتغيّر (80ms) لا Override مستقل.
    expect(snapshot.transitionDuration).toBe('0.08s');
    expect(snapshot.fade).toBe('80ms');
    // انتقال قصير: التطبيق يفتح بعدها بلا تعليق.
    expect(Date.now() - startedAt).toBeLessThan(8_000);
  });

  test('بزمن متحكَّم فيه: تسلسل 250ms وتلاشي 80ms بالضبط، وسحب الجاهزية يلغي وتعيد', async ({ page }) => {
    await openWelcomeHarness(page, true);

    // الحالة الأولى: لا رسم متتابع — الشعار كاملاً فوراً.
    const state = await readAnimationState(page);
    expect(state.a?.name).toBe('none');
    expect(state.n?.name).toBe('none');
    expect(state.stem?.name).toBe('none');
    expect(Number.parseFloat(state.a?.dashoffset ?? '1')).toBe(0);
    expect(Number.parseFloat(state.n?.dashoffset ?? '1')).toBe(0);
    expect(Number.parseFloat(state.stem?.dashoffset ?? '1')).toBe(0);
    expect(state.cap?.name).toBe('none');
    expect(state.dot?.name).toBe('none');
    expect(Number.parseFloat(state.dot?.opacity ?? '0')).toBe(1);
    expect(state.greeting?.name).toBe('none');
    expect(Number.parseFloat(state.greeting?.opacity ?? '0')).toBe(1);

    // الحد الأدنى للحركة المختصرة 250ms (لا 1750ms).
    await page.clock.runFor(249);
    await expectPhase(page, 'animating');
    await page.clock.runFor(1);
    await expectPhase(page, 'leaving');
    const leavingStyle = await expectWelcomeStyle(page);
    expect(leavingStyle?.transitionDuration).toBe('0.08s');
    expect(leavingStyle?.fade).toBe('80ms');

    // 79ms: ما زالت ظاهرة؛ 1ms: اكتمل التلاشي وأُزيلت.
    await page.clock.runFor(79);
    await expect(page.locator(WELCOME)).toHaveCount(1);
    await page.clock.runFor(1);
    await expect(page.locator(WELCOME)).toHaveCount(0);
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '1');

    // سحب الجاهزية أثناء التلاشي المختصر (80ms) ثم إعادتها: تلاشٍ جديد كامل.
    await clickControl(page, 'welcome-remount');
    await expectPhase(page, 'animating');
    await page.clock.runFor(250);
    await expectPhase(page, 'leaving');
    await page.clock.runFor(40);
    await clickControl(page, 'welcome-ready-false');
    await expectPhase(page, 'holding');
    expect((await expectWelcomeStyle(page))?.opacity).toBe('1');
    await page.clock.runFor(400);
    await expectPhase(page, 'holding');
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '1');
    await clickControl(page, 'welcome-ready-true');
    await expectPhase(page, 'leaving');
    await page.clock.runFor(79);
    await expect(page.locator(WELCOME)).toHaveCount(1);
    await page.clock.runFor(1);
    await expect(page.locator(WELCOME)).toHaveCount(0);
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '2');
  });
});
