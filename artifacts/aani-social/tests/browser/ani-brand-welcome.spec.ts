import { expect, test, type Page } from '@playwright/test';

// ============================================================================
// شعار Ani الكامل في الهيدر وشاشة التشغيل والترحيب المتحركة (App الحقيقي).
//
// يُثبت هذا الملف:
//   1) تسلسل الحركة: قبعة A ← رسم A معكوساً من (256,272) ← n ← i (الساق قبل
//      النقطة) ← التثبيت والترحيب ← التلاشي، بأزمنة CSP من aaniWelcomeTimeline.
//   2) ظهور شاشة الترحيب مرة واحدة لكل تشغيل بارد، ثم اختفاؤها وعدم عودتها
//      بإعادة التصيير أو تبديل الجلسة أو التنقل.
//   3) البوابات الأربع: مسجل ومكتمل، غير مسجل، إكمال ناقص، فشل تحميل الملف —
//      لا تتجاوزها الشاشة ولا تحل محل شاشة الانتظار/الخطأ.
//   4) تمركز شعار الهيدر الحقيقي في RTL وLTR على شاشة ضيقة وواسعة، وعدم
//      تداخله مع الأزرار، وبقاء أحجام الأزرار كما هي.
//   5) احترام prefers-reduced-motion: الشعار كاملاً فوراً دون رسم متتابع.
//
// البيانات وهمية بالكامل: app-runtime-test.html وsupabaseStub بلا شبكة ولا سر.
// ============================================================================

const WELCOME = '.aani-welcome';
const WELCOME_A = '.aani-welcome-a';
const WELCOME_N = '.aani-welcome-n';
const WELCOME_I_STEM = '.aani-welcome-i-stem';
const WELCOME_I_DOT = '.aani-welcome-i-dot';
const WELCOME_CAP = '.aani-welcome-cap';
const WELCOME_GREETING = '.aani-welcome-greeting';
const WELCOME_MARK = '.aani-welcome-mark';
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
    // نفسه (تنظيف الأثر التابع لـleaving)، فتبقى .aani-welcome في DOM للأبد.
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

  test('البوابات: غير مسجل يظهر الدخول، والملف الناقص يظهر الإكمال، والفشل يظهر الخطأ — بلا تجاوز', async ({ page }) => {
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
  });

  test('الهيدر: تمركز الشعار الحقيقي في RTL وLTR على عرضين، بلا تداخل وحجم الأزرار كما هو', async ({ page }) => {
    await openColdStart(page, '/feed', '?auth=user');
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(APP_CONTENT)).toBeVisible({ timeout: 15_000 });

    for (const width of [320, 390]) {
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

        // الارتفاع ضمن 30–34px (30 عند 320px) والعرض تلقائي حسب النسبة.
        expect(measured.wordmark.height).toBeGreaterThanOrEqual(29.5);
        expect(measured.wordmark.height).toBeLessThanOrEqual(34.5);
        expect(measured.wordmark.width).toBeGreaterThan(measured.wordmark.height);

        // المركز الحقيقي للهيدر: ±1.5px في الاتجاهين وعلى العرضين.
        const offset = Math.abs(measured.wordmark.centerX - measured.header.centerX);
        expect(offset, `انحراف مركز الشعار ${offset.toFixed(2)}px (${direction}, ${width}px)`).toBeLessThanOrEqual(1.5);

        // لا تداخل مع الأزرار، والأزرار كما هي (36×36 و32×32).
        expect(overlaps(measured.wordmark, measured.nearby)).toBe(false);
        expect(overlaps(measured.wordmark, measured.actions)).toBe(false);
        expect(overlaps(measured.wordmark, measured.buttons.bell)).toBe(false);
        expect(overlaps(measured.wordmark, measured.buttons.add)).toBe(false);
        expect(measured.nearby?.width).toBe(36);
        expect(measured.nearby?.height).toBe(36);
        expect(measured.buttons.add?.width).toBe(36);
        expect(measured.buttons.add?.height).toBe(36);
        expect(measured.buttons.bell?.width).toBe(32);
        expect(measured.buttons.bell?.height).toBe(32);
      }
    }
  });
});

test.describe('شاشة الترحيب مع prefers-reduced-motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('الشعار كاملاً فوراً بلا رسم متتابع، ثم انتقال قصير', async ({ page }) => {
    const startedAt = Date.now();
    await openColdStart(page, '/feed', '?auth=user');
    await expect(page.locator(WELCOME)).toHaveCount(1, { timeout: 10_000 });

    // لا حركة رسم متتابعة: animation-name = none وdashoffset = 0 والشعار ظاهر.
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

    // انتقال قصير: تختفي قبل الحد الأدنى العادي (1.75s) ثم تظهر الرئيسية.
    await expect(page.locator(WELCOME)).toHaveCount(0, { timeout: 5_000 });
    await expect(page.locator(APP_CONTENT)).toBeVisible({ timeout: 15_000 });
    expect(Date.now() - startedAt).toBeLessThan(6_000);
  });
});
