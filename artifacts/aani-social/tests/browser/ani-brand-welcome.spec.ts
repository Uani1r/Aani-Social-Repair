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

/** يحوّل مدة CSS المحسوبة (s أو ms) إلى ثوانٍ للمقارنة بين المتصفحات. */
function durationSeconds(value: string | null | undefined): number {
  if (!value) return Number.NaN;
  if (value.endsWith('ms')) return Number.parseFloat(value) / 1000;
  if (value.endsWith('s')) return Number.parseFloat(value);
  return Number.NaN;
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
  // تجميد الزمن عند لحظة مستقبلية بعيدة بما يكفي (الساعة تسير بالزمن الحقيقي
  // أثناء التحميل، فتجميدها عند now+1 يخفق بـ«الماضي» في WebKit). أي مؤقّت
  // يستحق أثناء القفزة يخصّ النسخة الأولى التي تُستبدل فوراً بإعادة التركيب.
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 5000);
  await clickControl(page, 'welcome-remount');
  await expect(page.locator(WELCOME)).toHaveCount(1);
  await expect(page.locator('#welcome-mounted')).toHaveAttribute('data-mounted', 'true');
  await expect(page.locator('#welcome-ready-state')).toHaveAttribute('data-ready', ready ? 'true' : 'false');
  await expect(page.locator(WELCOME)).toHaveAttribute('data-aani-welcome', 'animating');
  await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '0');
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

/**
 * ينتظر عودة الشفافية إلى 1 بعد إلغاء التلاشي: إزالة is-leaving تُعيد اللون
 * عبر انتقال CSS بالزمن الحقيقي (المتغيّر نفسه 180ms) — فتُقرأ القيمة بعد
 * اكتمال الانتقال (poll قصير) لا في منتصفه.
 */
async function expectOpacityBackToOne(page: Page): Promise<void> {
  await expect.poll(async () => Number.parseFloat((await expectWelcomeStyle(page))?.opacity ?? '0'), {
    timeout: 3_000,
  }).toBe(1);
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
      // زر قابل للتركيز: أزرار المزوّدين معطّلة في البديل غير المهيأ (بلا
      // supabaseConfigured)، فأول زر معطّل لا يصلح كمجسّ للتركيز.
      const button = underlay?.querySelector<HTMLElement>('button:not([disabled])') ?? null;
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
        overscrollX: welcomeStyle?.overscrollBehaviorX ?? null,
        overscrollY: welcomeStyle?.overscrollBehaviorY ?? null,
        touchAction: welcomeStyle?.touchAction ?? null,
        sameParent: Boolean(welcome && underlay && welcome.parentElement === underlay.parentElement),
        underlayInert: Boolean(underlay?.hasAttribute('inert')),
        underlayAriaHidden: underlay?.getAttribute('aria-hidden') ?? null,
        underlayMaxZ,
        bodyOverflow: document.body.style.overflow,
        centerElement: centerElement
          ? `${centerElement.tagName.toLowerCase()}${centerElement.getAttribute('class') ? `.${centerElement.getAttribute('class')}` : ''}`
          : null,
        centerOnWelcome: Boolean(centerElement && welcome && (centerElement === welcome || welcome.contains(centerElement))),
        buttonFound: Boolean(button),
        focusableUnderInert: focusable,
      };
    }, {
      welcome: WELCOME,
      underlay: UNDERLAY,
      greeting: WELCOME_GREETING,
    });

    // تُجمع كل الفحوص في قائمة أخطاء واحدة تُطبع كاملة عند أي إخفاق (تشخيص
    // دقيق: أي شرط فشل وقيمته الفعلية) بدل إخفاق أول شرط فقط.
    const failures: string[] = [];
    const check = (name: string, condition: boolean, actual: unknown) => {
      if (!condition) failures.push(`${name} → ${JSON.stringify(actual)}`);
    };

    // دور دلالي معلَن: status مع polite وatomic، والنص مرة واحدة (الشعار زخرفي).
    check('role=status', during.role === 'status', during.role);
    check('aria-live=polite', during.ariaLive === 'polite', during.ariaLive);
    check('aria-atomic=true', during.ariaAtomic === 'true', during.ariaAtomic);
    check('greeting text', during.greeting === 'أهلاً بك في آني', during.greeting);
    check('wordmark decorative role', during.wordmarkRole === 'presentation', during.wordmarkRole);
    check('wordmark aria-hidden', during.wordmarkHidden === 'true', during.wordmarkHidden);
    check('wordmark has no aria-label', during.wordmarkLabel === null, during.wordmarkLabel);

    // أعلى من كل طبقات التطبيق: 12000 فوق أعلى z-index داخل المحتوى، وبلا سلف
    // يحاصرها في Stacking Context (الطبقة والحاوية شقيقان في الشاشة الجذرية).
    check('welcome z-index 12000', during.zIndex === '12000', during.zIndex);
    check('above every underlay z-index', during.underlayMaxZ < 12000, during.underlayMaxZ);
    check('overlay and underlay share a parent', during.sameParent, during.sameParent);
    check('overlay covers the viewport centre', during.centerOnWelcome, during.centerElement);
    check(
      'overscroll-behavior contain',
      during.overscroll === 'contain' || (during.overscrollX === 'contain' && during.overscrollY === 'contain'),
      { shorthand: during.overscroll, x: during.overscrollX, y: during.overscrollY },
    );
    check('touch-action none', during.touchAction === 'none', during.touchAction);

    // المحتوى خلفها inert + aria-hidden، لا يفوز بالتركيز ولا يصل إليه Tab،
    // والتمرير مقفل خلفها.
    check('underlay inert', during.underlayInert, during.underlayInert);
    check('underlay aria-hidden', during.underlayAriaHidden === 'true', during.underlayAriaHidden);
    check('body scroll locked', during.bodyOverflow === 'hidden', during.bodyOverflow);
    check('underlay has a content button', during.buttonFound, during.buttonFound);
    // Tab عدة مرات: لا يصل التركيز إلى المحتوى inert خلف الشاشة، ولا الشاشة
    // مصيدة تركيز (التركيز يبقى ينتقل خارجها/يبقى في مكانه).
    let tabbedInside = false;
    const focusTrail: Array<string | null> = [];
    for (let step = 0; step < 4; step += 1) {
      await page.keyboard.press('Tab');
      const active = await page.evaluate((selector: string) => {
        const element = document.activeElement;
        return {
          inside: Boolean(element?.closest(selector)),
          active: element
            ? `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}`
            : null,
        };
      }, UNDERLAY);
      tabbedInside = tabbedInside || active.inside;
      focusTrail.push(active.active);
    }
    check('Tab never reaches the inert content', tabbedInside === false, focusTrail);
    expect(failures, 'فحوص الوصولية والطبقات أثناء ظهور الشاشة').toEqual([]);

    // بعد إزالة الشاشة: يعود المحتوى قابلاً للتفعيل والتركيز بلا inert أو aria-hidden.
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    const after = await page.evaluate((selectors: Record<string, string>) => {
      const underlay = document.querySelector<HTMLElement>(selectors.underlay);
      const button = underlay?.querySelector<HTMLElement>('button:not([disabled])') ?? null;
      let focusable = false;
      if (button) {
        button.focus();
        focusable = document.activeElement === button;
      }
      return {
        underlayInert: Boolean(underlay?.hasAttribute('inert')),
        underlayAriaHidden: underlay?.getAttribute('aria-hidden') ?? null,
        bodyOverflow: document.body.style.overflow,
        bodyOverscroll: document.body.style.overscrollBehavior,
        buttonFound: Boolean(button),
        activeAfterFocus: document.activeElement
          ? `${document.activeElement.tagName.toLowerCase()}${document.activeElement.id ? `#${document.activeElement.id}` : ''}`
          : null,
        focusableAfter: focusable,
      };
    }, { underlay: UNDERLAY });
    const afterFailures: string[] = [];
    if (after.underlayInert) afterFailures.push('underlay inert لم يُزل');
    if (after.underlayAriaHidden !== null) afterFailures.push(`underlay aria-hidden=${after.underlayAriaHidden}`);
    if (after.bodyOverflow === 'hidden') afterFailures.push('body overflow ما زال hidden');
    if (after.bodyOverscroll === 'none') afterFailures.push('body overscrollBehavior ما زال none');
    if (!after.focusableAfter) afterFailures.push('زر المحتوى لا يقبل التركيز بعد إزالة الشاشة');
    expect(afterFailures, JSON.stringify(after)).toEqual([]);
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
    expect(durationSeconds(leavingStyle?.transitionDuration), String(leavingStyle?.transitionDuration)).toBeCloseTo(0.18, 5);
    expect(leavingStyle?.fade).toBe('180ms');
    expect(leavingStyle?.leaving).toBe(true);

    // بعد 100ms من التلاشي (لم يكتمل 180ms): سحب الجاهزية.
    await page.clock.runFor(100);
    await expectPhase(page, 'leaving');
    await clickControl(page, 'welcome-ready-false');
    await expectPhase(page, 'holding');
    const heldStyle = await expectWelcomeStyle(page);
    expect(heldStyle?.leaving).toBe(false);
    await expectOpacityBackToOne(page);
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '0');

    // انتظار أطول من مدة التلاشي السابقة: الشاشة لا تختفي ولا onFinished.
    await page.clock.runFor(600);
    await expectPhase(page, 'holding');
    expect((await expectWelcomeStyle(page))?.leaving).toBe(false);
    await expectOpacityBackToOne(page);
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
    // زمني: الشاشة قد تختفي قبل أن يقرأها الاختبار). يُعاد الالتقاط كل إطار
    // حتى تُطبَّق أنماط index.css المحقونة.
    await page.addInitScript(() => {
      const readSnapshot = () => {
        const holder = window as unknown as { __aaniWelcomeSnapshot?: Record<string, unknown> };
        if (holder.__aaniWelcomeSnapshot) return true;
        const welcome = document.querySelector<HTMLElement>('.aani-welcome');
        if (!welcome) return false;
        // لا تُقرأ القيم قبل تطبيق قاعدة `.aani-welcome` المحقونة (display: flex).
        if (getComputedStyle(welcome).display !== 'flex') return false;
        const readOne = (selector: string) => {
          const element = welcome.querySelector<SVGElement>(selector);
          if (!element) return null;
          const style = getComputedStyle(element);
          return { name: style.animationName, dashoffset: style.strokeDashoffset, opacity: style.opacity };
        };
        const transition = getComputedStyle(welcome);
        holder.__aaniWelcomeSnapshot = {
          a: readOne('.aani-welcome-a'),
          n: readOne('.aani-welcome-n'),
          stem: readOne('.aani-welcome-i-stem'),
          cap: readOne('.aani-welcome-cap'),
          dot: readOne('.aani-welcome-i-dot'),
          greeting: readOne('.aani-welcome-greeting'),
          transitionDuration: transition.transitionDuration,
          transitionProperty: transition.transitionProperty,
          fade: welcome.style.getPropertyValue('--aani-welcome-fade'),
        };
        return true;
      };
      let pending = false;
      let attempts = 0;
      const capture = () => {
        // إطاران بعد ظهور الشاشة ثم قراءة واحدة بعد تطبيق الأنماط المحقونة:
        // WebKit قد يُظهر العنصر قبل تطبيق الورقة، فقراءته فوراً تعطي القيم
        // الافتراضية (transitionProperty: all / transitionDuration: 0s). ننتظر
        // حتى تُطبَّق قاعدة `.aani-welcome` (display: flex) ثم نلتقط.
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            pending = false;
            attempts += 1;
            if (!readSnapshot() && attempts < 300) capture();
          });
        });
      };
      const schedule = () => {
        if (pending) return;
        const holder = window as unknown as { __aaniWelcomeSnapshot?: unknown };
        if (holder.__aaniWelcomeSnapshot) return;
        pending = true;
        capture();
      };
      const observer = new MutationObserver(schedule);
      // ابدأ المراقبة فوراً على المستند (قبل DOMContentLoaded): مع تقليل الحركة
      // تكون حياة الشاشة قصيرة (250ms + 80ms) وقد تُركَّب وتُزال قبل وصول حدث
      // DOMContentLoaded في WebKit، فلا تُلتقط الحالة إطلاقاً.
      observer.observe(document, { childList: true, subtree: true });
      schedule();
      document.addEventListener('DOMContentLoaded', schedule);
    });
    const startedAt = Date.now();
    await openColdStart(page, '/feed', '?auth=user');
    await expect.poll(() => page.evaluate(() => (
      window as unknown as { __aaniWelcomeSnapshot?: unknown }
    ).__aaniWelcomeSnapshot !== undefined), { timeout: 15_000 }).toBe(true);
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
          transitionProperty?: string;
          fade?: string;
        };
      }
    ).__aaniWelcomeSnapshot ?? null);
    if (!snapshot) {
      const state = await page.evaluate(() => ({
        welcomeNow: document.querySelectorAll('.aani-welcome').length,
        rootChild: (document.getElementById('root')?.firstElementChild?.className ?? '').slice(0, 80),
        bodyStart: (document.body.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
      }));
      expect(snapshot, JSON.stringify(state)).not.toBeNull();
      return;
    }

    // كل الفحوص في رسالة واحدة تُظهر الحالة كاملة عند أي إخفاق.
    const failures: string[] = [];
    const check = (name: string, condition: boolean, actual: unknown) => {
      if (!condition) failures.push(`${name} → ${JSON.stringify(actual)}`);
    };
    check('a animation none', snapshot.a?.name === 'none', snapshot.a?.name);
    check('n animation none', snapshot.n?.name === 'none', snapshot.n?.name);
    check('stem animation none', snapshot.stem?.name === 'none', snapshot.stem?.name);
    check('a dashoffset 0', Number.parseFloat(snapshot.a?.dashoffset ?? '1') === 0, snapshot.a?.dashoffset);
    check('n dashoffset 0', Number.parseFloat(snapshot.n?.dashoffset ?? '1') === 0, snapshot.n?.dashoffset);
    check('stem dashoffset 0', Number.parseFloat(snapshot.stem?.dashoffset ?? '1') === 0, snapshot.stem?.dashoffset);
    check('cap animation none', snapshot.cap?.name === 'none', snapshot.cap?.name);
    check('dot animation none', snapshot.dot?.name === 'none', snapshot.dot?.name);
    check('dot opacity 1', Number.parseFloat(snapshot.dot?.opacity ?? '0') === 1, snapshot.dot?.opacity);
    check('greeting animation none', snapshot.greeting?.name === 'none', snapshot.greeting?.name);
    check('greeting opacity 1', Number.parseFloat(snapshot.greeting?.opacity ?? '0') === 1, snapshot.greeting?.opacity);
    // المدة المختصرة نفسها في CSS والمتغيّر (80ms) لا Override مستقل.
    check(
      'transition duration 0.08s',
      Math.abs(durationSeconds(snapshot.transitionDuration) - 0.08) < 0.00001,
      { duration: snapshot.transitionDuration, property: snapshot.transitionProperty },
    );
    check('fade variable 80ms', snapshot.fade === '80ms', snapshot.fade);
    expect(failures, JSON.stringify(snapshot)).toEqual([]);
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
    expect(durationSeconds(leavingStyle?.transitionDuration), String(leavingStyle?.transitionDuration)).toBeCloseTo(0.08, 5);
    expect(leavingStyle?.fade).toBe('80ms');

    // 79ms: ما زالت ظاهرة؛ 1ms: اكتمل التلاشي وأُزيلت.
    await page.clock.runFor(79);
    await expect(page.locator(WELCOME)).toHaveCount(1);
    await page.clock.runFor(1);
    await expect(page.locator(WELCOME)).toHaveCount(0);
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '1');

    // سحب الجاهزية أثناء التلاشي المختصر (80ms) ثم إعادتها: تلاشٍ جديد كامل.
    // إعادة التركيب تبدأ عدّاد onFinished من صفر (تركيب جديد).
    await clickControl(page, 'welcome-remount');
    await expectPhase(page, 'animating');
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '0');
    await page.clock.runFor(250);
    await expectPhase(page, 'leaving');
    await page.clock.runFor(40);
    await clickControl(page, 'welcome-ready-false');
    await expectPhase(page, 'holding');
    await expectOpacityBackToOne(page);
    await page.clock.runFor(400);
    await expectPhase(page, 'holding');
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '0');
    await clickControl(page, 'welcome-ready-true');
    await expectPhase(page, 'leaving');
    await page.clock.runFor(79);
    await expect(page.locator(WELCOME)).toHaveCount(1);
    await page.clock.runFor(1);
    await expect(page.locator(WELCOME)).toHaveCount(0);
    await expect(page.locator('#welcome-finish-count')).toHaveAttribute('data-count', '1');
  });
});

/**
 * بوابات التطبيق مع شاشة الترحيب: كل مرحلة تُفحص على اللقطة الفعلية للصفحة
 * (بلا استثناء عند أول إخفاق) وتُجمع نتائجها في رسالة واحدة تُظهر اللقطة
 * كاملة — فيُعرف بالضبط أي بوابة أخفقت وما كانت حال الصفحة.
 */
test.describe('بوابات التطبيق مع شاشة الترحيب', () => {
  type GateSnapshot = {
    url: string;
    welcome: number;
    phase: string | null;
    ariaLive: string | null;
    main: number;
    nav: number;
    headings: string[];
    login: number;
    suspension: number;
    hasProfileError: boolean;
    profileSkeleton: number;
    hasSuspensionError: boolean;
    body: string;
  };

  async function gateSnapshot(page: Page): Promise<GateSnapshot> {
    return page.evaluate(() => {
      const text = document.body.textContent ?? '';
      return {
        url: `${window.location.pathname}${window.location.search}`,
        welcome: document.querySelectorAll('.aani-welcome').length,
        phase: document.querySelector('.aani-welcome')?.getAttribute('data-aani-welcome') ?? null,
        ariaLive: document.querySelector('.aani-welcome')?.getAttribute('aria-live') ?? null,
        main: document.querySelectorAll('main.main-content').length,
        nav: document.querySelectorAll('nav.mobile-nav').length,
        headings: Array.from(document.querySelectorAll('h1'))
          .map(heading => (heading.textContent ?? '').replace(/\s+/g, ' ').trim())
          .slice(0, 6),
        login: document.querySelectorAll('[aria-label="تسجيل الدخول السريع"]').length,
        suspension: document.querySelectorAll('[data-testid="suspension-screen"]').length,
        hasProfileError: text.includes('تعذر تحميل ملفك الشخصي'),
        profileSkeleton: document.querySelectorAll('[data-testid="profile-loading-skeleton"]').length,
        hasSuspensionError: text.includes('تعذّر التحقق من حالة حسابك'),
        body: text.replace(/\s+/g, ' ').trim().slice(0, 200),
      };
    });
  }

  /** ينتظر تحقق الشرط على اللقطة الفعلية ويعيد اللقطة الأولى والأخيرة. */
  async function waitForGateState(
    page: Page,
    predicate: (snapshot: GateSnapshot) => boolean,
    timeoutMs = 15_000,
  ): Promise<{ ok: boolean; first: GateSnapshot; last: GateSnapshot }> {
    const startedAt = Date.now();
    const first = await gateSnapshot(page);
    let last = first;
    while (!predicate(last) && Date.now() - startedAt < timeoutMs) {
      await page.waitForTimeout(150);
      last = await gateSnapshot(page);
    }
    return { ok: predicate(last), first, last };
  }

  test('البوابات: لا تتجاوز شاشة الترحيب أي بوابة — دخول، إكمال، خطأ، MFA، تعطيل', async ({ page }) => {
    const failures: string[] = [];

    const runStage = async (
      name: string,
      path: string,
      search: string,
      predicate: (snapshot: GateSnapshot) => boolean,
    ): Promise<void> => {
      await openColdStart(page, path, search);
      const result = await waitForGateState(page, predicate);
      if (!result.ok) {
        failures.push(`${name}: first=${JSON.stringify(result.first)} last=${JSON.stringify(result.last)}`);
      }
    };

    // 1) غير مسجل: شاشة الدخول بعد شاشة الترحيب (المسار / يعرض بوابة الدخول).
    // بلا auth=user وبلا بحث (الوسيط الافتراضي هو '?auth=user').
    await runStage('غير مسجل', '/', '', snapshot => (
      snapshot.welcome === 0
      && snapshot.login >= 1
      && snapshot.main === 0
      && snapshot.nav === 0
    ));

    // 2) حساب جديد لم يكمل التسجيل: شاشة الإكمال بعد شاشة الترحيب.
    await runStage('إكمال ناقص', '/feed', '?auth=user&onboarding=incomplete', snapshot => (
      snapshot.welcome === 0
      && snapshot.headings.includes('أكمل ملفك')
      && snapshot.main === 0
    ));

    // 3) فشل تحميل الملف الشخصي: هيكل تحميل آمن بعد شاشة الترحيب (لا شاشة منع).
    await runStage('فشل الملف', '/feed', '?auth=user&profile=fail', snapshot => (
      snapshot.welcome === 0
      && snapshot.profileSkeleton >= 1
      && snapshot.main === 0
    ));

    // 4) MFA مطلوب (aal1 مع عامل مؤكد): شاشة التحقق بخطوتين بعد الترحيب، بلا قشرة.
    await runStage('MFA مطلوب', '/feed', '?auth=user&mfa=required', snapshot => (
      snapshot.welcome === 0
      && snapshot.headings.includes('التحقق بخطوتين')
      && snapshot.main === 0
      && snapshot.nav === 0
    ));

    // 5) MFA معلّق (بوابة لم تُحسم): الشاشة تبقى ظاهرة في حالة holding ولا
    // تظهر القشرة ولا شاشة التحقق — لا تتجاوز البوابة ولا تنتظر لأجلها فقط.
    await runStage('MFA معلّق', '/feed', '?auth=user&mfa=pending', snapshot => (
      snapshot.welcome === 1
      && snapshot.phase === 'holding'
      && snapshot.ariaLive === 'polite'
      && snapshot.main === 0
      && !snapshot.headings.includes('التحقق بخطوتين')
    ));

    // 6) تحقق التعطيل معلّق: لا يؤخر واجهات التطبيق؛ تنتهي شاشة الترحيب وتظهر القشرة.
    await runStage('التعطيل معلّق', '/feed', '?auth=user&suspension=pending', snapshot => (
      snapshot.welcome === 0
      && snapshot.main >= 1
      && snapshot.suspension === 0
    ));

    // 7) حساب معلّق مؤكَّد من الخادم: شاشة التعطيل بعد الترحيب، بلا قشرة.
    await runStage('حساب معلّق', '/feed', '?auth=user&suspension=suspended', snapshot => (
      snapshot.welcome === 0
      && snapshot.suspension >= 1
      && snapshot.main === 0
      && snapshot.nav === 0
    ));

    // 8) فشل التحقق من التعطيل بسبب الشبكة: لا يعرض شاشة حظر؛ التطبيق يفتح.
    await runStage('فشل التحقق من التعطيل', '/feed', '?auth=user&suspension=error', snapshot => (
      snapshot.welcome === 0
      && !snapshot.hasSuspensionError
      && snapshot.main >= 1
      && snapshot.suspension === 0
    ));

    expect(failures, JSON.stringify(failures)).toEqual([]);
  });

  test('تبديل الحساب مع MFA: لا تُعتمد موافقة الحساب السابق قبل حسم الحساب الجديد', async ({ page }) => {
    // الحساب A: MFA مسموح (allowed) — التطبيق يعمل بعد انتهاء الترحيب.
    await openColdStart(page, '/feed', '?auth=user&mfa=switch');
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toBeVisible({ timeout: 15_000 });

    // تبديل إلى الحساب B وطلبه معلّق: لا تبقى قشرة A معروضة (allowed قديمة)،
    // وتظهر شاشة الانتظار، ولا تعود شاشة الترحيب (مرة واحدة لكل تشغيل بارد).
    await page.locator('#test-sign-in-b').click();
    const failures: string[] = [];
    const deadline = Date.now() + 10_000;
    let last = await gateSnapshot(page);
    const switched = (snapshot: GateSnapshot) => (
      snapshot.welcome === 0
      && snapshot.main === 0
      && snapshot.phase === null
    );
    while (!switched(last) && Date.now() < deadline) {
      await page.waitForTimeout(150);
      last = await gateSnapshot(page);
    }
    if (!switched(last)) {
      failures.push(`بعد تبديل الحساب: ${JSON.stringify(last)}`);
    }
    // تبقى بلا قشرة حتى بعد الانتظار (لا تُفتح بمرور الوقت ولا تُعفى من البوابة).
    await page.waitForTimeout(600);
    const later = await gateSnapshot(page);
    if (later.welcome !== 0 || later.main !== 0) {
      failures.push(`بعد الانتظار: ${JSON.stringify(later)}`);
    }
    expect(failures, JSON.stringify(failures)).toEqual([]);
  });
});
