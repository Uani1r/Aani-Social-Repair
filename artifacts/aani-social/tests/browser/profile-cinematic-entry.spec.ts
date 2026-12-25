import { expect, test, type Page } from '@playwright/test';

import { waitForWelcomeToPass } from './welcomeWait';

// إثبات حركة الدخول السينمائية (Profile Cinematic Entry):
//   - الحساب غير الممنوح يحتفظ بالواجهة الأصلية بلا أي حركة.
//   - الحساب الممنوح: الجذر يحمل data-profile-cinematic-root="active"، والاسم
//     وشارة التوثيق وكل المعلومات تشترك في نفس animation-delay ونفس
//     animation-duration عبر الكلاس الموحّد .profile-info-reveal.
//   - فشل قراءة الاستحقاق = الواجهة الأصلية بلا حركة.
//   - القياسات بعد انتهاء الحركة تطابق قياسات الواجهة الأصلية (الغلاف 135px،
//     الصورة 92px، دوائر أبرز القصص 68px بمسافة 16px)، ولا تتغيّر بالتمرير.
//   - prefers-reduced-motion يلغي الحركة كلها.
//   - الحركة تعمل مرة واحدة ولا تُعاد عند تحديث البيانات.

const ROOT_ACTIVE = '[data-profile-cinematic-root="active"]';
const OVERLAY = '[data-pce-overlay="true"]';
const COVER = '[data-rose-stage] > div:first-of-type';
const AVATAR = '.profile-story-ring';
const USERNAME = '.profile-header-username';
const HIGHLIGHTS_ROW = '#openModalBtn';
const INFO_REVEAL = '.profile-info-reveal';
const TABS = '[aria-label="تبويبات الملف الشخصي"]';
const TOTAL_MS = 3800;

type Rect = { top: number; left: number; right: number; bottom: number; width: number; height: number };

type Fixture = 'granted' | 'denied' | 'error';

function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
  return errors;
}

async function openProfile(page: Page, fixture: Fixture): Promise<void> {
  await page.addInitScript((value) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    (window as unknown as { __aaniCinematicEntryFixture?: string }).__aaniCinematicEntryFixture = value;
  }, fixture);
  await page.goto('/profile?auth=user', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator(COVER)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(AVATAR)).toBeVisible({ timeout: 30_000 });
}

/** قياسات العناصر الأساسية كما يراها المستخدم (بلا أي اعتماد على الحركة). */
async function measure(page: Page) {
  return page.evaluate(({ cover, avatar, highlights, tabs }) => {
    const rectOf = (element: Element | null): Rect | null => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
    };
    const circles = Array.from(
      document.querySelectorAll<HTMLElement>(`${highlights}, ${highlights} ~ *`),
    )
      .map(element => rectOf(element.firstElementChild))
      .filter((rect): rect is Rect => rect !== null);
    return {
      cover: rectOf(document.querySelector(cover)),
      avatar: rectOf(document.querySelector(avatar)),
      circles,
      tabs: rectOf(document.querySelector(tabs)),
      scrollHeight: (document.scrollingElement ?? document.documentElement).scrollHeight,
    };
  }, { cover: COVER, avatar: AVATAR, highlights: HIGHLIGHTS_ROW, tabs: TABS });
}

/** أنماط الحركة المحسوبة لكل عنصر يحمل الكلاس الموحّد. */
async function infoRevealTimings(page: Page) {
  return page.evaluate((selector) => Array.from(document.querySelectorAll<HTMLElement>(selector)).map((element) => {
    const style = getComputedStyle(element);
    return {
      name: style.animationName,
      duration: style.animationDuration,
      delay: style.animationDelay,
      fill: style.animationFillMode,
      iterations: style.animationIterationCount,
    };
  }), INFO_REVEAL);
}

const NAV = 'nav.mobile-nav';
const NAV_ATTR = 'nav.mobile-nav[data-profile-cinematic-nav="active"]';

/**
 * مطابقة المسار المرسوم فعلياً في SVG مع حدود العناصر الحقيقية.
 * تُقرأ إحداثيات المسار داخل SVG وتُحوَّل إلى إحداثيات الشاشة بـgetScreenCTM،
 * ثم تُقارن بحدود صورة الغلاف الفعلية والإطار الدائري للصورة الشخصية.
 */
async function readDrawingAlignment(page: Page) {
  return page.evaluate(() => {
    const coverContainer = document.querySelector<HTMLElement>('[data-rose-stage] > div:first-of-type');
    const coverTarget = coverContainer?.querySelector<HTMLElement>('img') ?? coverContainer;
    const avatarTarget = document.querySelector<HTMLElement>('.profile-story-ring');
    const drawnCover = document.querySelector<SVGRectElement>('.pce-draw--cover');
    const drawnAvatar = document.querySelector<SVGCircleElement>('.pce-draw--avatar');
    if (!coverTarget || !avatarTarget || !drawnCover || !drawnAvatar) return null;
    const toScreen = (element: SVGGraphicsElement, x: number, y: number) => {
      const matrix = element.getScreenCTM();
      if (!matrix) return null;
      return { x: matrix.a * x + matrix.c * y + matrix.e, y: matrix.b * x + matrix.d * y + matrix.f };
    };
    const coverBox = coverTarget.getBoundingClientRect();
    const coverP1 = toScreen(
      drawnCover,
      Number(drawnCover.getAttribute('x')),
      Number(drawnCover.getAttribute('y')),
    );
    const coverP2 = toScreen(
      drawnCover,
      Number(drawnCover.getAttribute('x')) + Number(drawnCover.getAttribute('width')),
      Number(drawnCover.getAttribute('y')) + Number(drawnCover.getAttribute('height')),
    );
    const avatarMatrix = drawnAvatar.getScreenCTM();
    const avatarCenter = toScreen(
      drawnAvatar,
      Number(drawnAvatar.getAttribute('cx')),
      Number(drawnAvatar.getAttribute('cy')),
    );
    if (!coverP1 || !coverP2 || !avatarMatrix || !avatarCenter) return null;
    const avatarRadius = Number(drawnAvatar.getAttribute('r')) * Math.hypot(avatarMatrix.a, avatarMatrix.b);
    const avatarBox = avatarTarget.getBoundingClientRect();
    const drawnCoverBox = {
      left: coverP1.x,
      top: coverP1.y,
      right: coverP2.x,
      bottom: coverP2.y,
    };
    const drawnAvatarBox = {
      left: avatarCenter.x - avatarRadius,
      top: avatarCenter.y - avatarRadius,
      right: avatarCenter.x + avatarRadius,
      bottom: avatarCenter.y + avatarRadius,
    };
    const delta = (a: { left: number; top: number; right: number; bottom: number },
      b: { left: number; top: number; right: number; bottom: number }) => Math.max(
      Math.abs(a.left - b.left),
      Math.abs(a.top - b.top),
      Math.abs(a.right - b.right),
      Math.abs(a.bottom - b.bottom),
    );
    return {
      coverDelta: delta(drawnCoverBox, coverBox),
      avatarDelta: delta(drawnAvatarBox, avatarBox),
      drawnCoverBox,
      drawnAvatarBox,
      coverBox: { left: coverBox.left, top: coverBox.top, right: coverBox.right, bottom: coverBox.bottom },
      avatarBox: { left: avatarBox.left, top: avatarBox.top, right: avatarBox.right, bottom: avatarBox.bottom },
    };
  });
}

/** حالة شريط التنقل السفلي: سمته، حركته المحسوبة، وقياسه. */
async function readNav(page: Page) {
  return page.evaluate((selector) => {
    const nav = document.querySelector<HTMLElement>(selector);
    if (!nav) return null;
    const style = getComputedStyle(nav);
    const rect = nav.getBoundingClientRect();
    return {
      marked: nav.getAttribute('data-profile-cinematic-nav'),
      name: style.animationName,
      duration: style.animationDuration,
      delay: style.animationDelay,
      transform: style.transform,
      opacity: style.opacity,
      rect: {
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
    };
  }, NAV);
}

test.describe('Profile Cinematic Entry', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('الحساب غير الممنوح يحتفظ بالواجهة الأصلية بلا أي حركة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, 'denied');
    await expect(page.locator(ROOT_ACTIVE)).toHaveCount(0);
    await expect(page.locator(OVERLAY)).toHaveCount(0);
    const username = await page.locator(USERNAME).first().evaluate(element => ({
      name: getComputedStyle(element).animationName,
    }));
    expect(username.name, 'اسم المستخدم بلا حركة').toBe('none');
    const timings = await infoRevealTimings(page);
    expect(timings.length, 'الكلاس الموحّد موجود في الواجهة').toBeGreaterThan(0);
    for (const timing of timings) {
      expect(timing.name, 'بلا استحقاق: لا حركة على المعلومات').toBe('none');
    }
    expect(errors).toEqual([]);
  });

  test('فشل قراءة الاستحقاق يعرض الواجهة الأصلية دون أنيميشن', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, 'error');
    await page.waitForTimeout(600);
    await expect(page.locator(ROOT_ACTIVE)).toHaveCount(0);
    await expect(page.locator(OVERLAY)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('الحساب الممنوح: الاسم والشارة وكل المعلومات بنفس التوقيت والمدة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, 'granted');
    await expect(page.locator(ROOT_ACTIVE)).toHaveCount(1, { timeout: 10_000 });

    const timings = await infoRevealTimings(page);
    expect(timings.length, 'عدة عناصر تحمل الكلاس الموحّد').toBeGreaterThanOrEqual(3);
    const durations = new Set(timings.map(timing => timing.duration));
    const delays = new Set(timings.map(timing => timing.delay));
    const names = new Set(timings.map(timing => timing.name));
    expect([...durations].length, 'مدة واحدة للجميع').toBe(1);
    expect([...delays].length, 'تأخير واحد للجميع').toBe(1);
    expect([...names], 'نفس الإطار المفتاحي').toEqual(['pce-info-reveal']);
    expect(timings.every(timing => timing.iterations === '1'), 'مرة واحدة بلا تكرار').toBe(true);

    // طبقة رسم الحدود تظهر ثم تُزال وحدها بعد انتهاء الحركة.
    await expect(page.locator(OVERLAY)).toHaveCount(0, { timeout: TOTAL_MS + 4_000 });
    expect(errors).toEqual([]);
  });

  test('القياسات بعد الحركة تطابق الواجهة الأصلية ولا تتغيّر بالتمرير', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, 'denied');
    const baseline = await measure(page);

    // المعطى الثاني يُسجَّل بعد الأول فيُطبَّق بعده (نفس الصفحة، تنقّل جديد).
    await openProfile(page, 'granted');
    await expect(page.locator(ROOT_ACTIVE)).toHaveCount(1, { timeout: 10_000 });
    await page.waitForTimeout(TOTAL_MS + 600);

    const after = await measure(page);
    expect(baseline.cover!.height, 'ارتفاع الغلاف 135px').toBeCloseTo(135, 0);
    expect(after.cover!.height, 'ارتفاع الغلاف بعد الحركة كما هو').toBeCloseTo(baseline.cover!.height, 0);
    expect(after.cover!.top, 'موضع الغلاف كما هو').toBeCloseTo(baseline.cover!.top, 0);
    expect(after.avatar!.width, 'قطر الصورة 92px').toBeCloseTo(92, 0);
    expect(after.avatar!.width, 'الصورة كما هي بعد الحركة').toBeCloseTo(baseline.avatar!.width, 0);
    expect(after.avatar!.height, 'الصورة كما هي بعد الحركة').toBeCloseTo(baseline.avatar!.height, 0);
    expect(after.tabs!.top, 'شريط التبويبات في موضعه').toBeCloseTo(baseline.tabs!.top, 0);
    expect(after.scrollHeight, 'ارتفاع الصفحة بلا تغيير').toBe(baseline.scrollHeight);
    expect(after.circles.length, 'دوائر أبرز القصص كما هي').toBe(baseline.circles.length);
    for (let index = 0; index < after.circles.length; index += 1) {
      expect(after.circles[index].width, 'قطر دائرة أبرز القصص 68px').toBeCloseTo(68, 0);
      expect(after.circles[index].width, 'دائرة القصة كما هي')
        .toBeCloseTo(baseline.circles[index].width, 0);
      expect(after.circles[index].left, 'موضع دائرة القصة كما هو')
        .toBeCloseTo(baseline.circles[index].left, 0);
    }
    if (after.circles.length > 1) {
      expect(
        Math.round(Math.abs(after.circles[1].left - after.circles[0].right)),
        'المسافة بين دائرتي أبرز القصص 16px',
      ).toBe(16);
    }

    // التمرير لا يحرّك شيئاً: المواضع النسبية للغلاف والصورة ثابتة.
    await page.evaluate(() => window.scrollTo(0, 240));
    await page.waitForTimeout(120);
    const scrolled = await measure(page);
    expect(scrolled.cover!.height, 'ارتفاع الغلاف ثابت أثناء التمرير')
      .toBeCloseTo(after.cover!.height, 0);
    expect(scrolled.avatar!.width, 'قطر الصورة ثابت أثناء التمرير')
      .toBeCloseTo(after.avatar!.width, 0);
    expect(scrolled.scrollHeight, 'ارتفاع الصفحة ثابت أثناء التمرير').toBe(after.scrollHeight);
    expect(errors).toEqual([]);
  });

  test('ShellBottomNav يظهر في المرحلة الخامسة داخل الملف الشخصي فقط', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, 'granted');
    await expect(page.locator(ROOT_ACTIVE)).toHaveCount(1, { timeout: 10_000 });

    // داخل صفحة الملف المستحقة: الشريط موسوم بدخوله المرحلة الخامسة بحركة
    // fade-in بسيطة (opacity وحدها) بنفس توقيت ومدة بقية الصفحة.
    await expect.poll(async () => (await readNav(page))?.marked ?? null, { timeout: 5_000 })
      .toBe('active');
    const during = await readNav(page);
    expect(during, 'شريط التنقل السفلي مرسوم').not.toBeNull();
    expect(during!.name, 'fade-in الشريط في المرحلة الخامسة').toBe('pce-fade-in');
    expect(during!.duration, 'مدة الحركة 0.3s').toBe('0.3s');
    expect(during!.delay, 'تأخير المرحلة الخامسة 3.5s').toBe('3.5s');
    expect(during!.transform, 'بلا transform على الشريط (لا تغيير في تصميمه)').toBe('none');
    expect(during!.rect.bottom, 'الشريط في أسفل الشاشة كما هو')
      .toBeCloseTo(844, 0);
    expect(during!.rect.width, 'عرض الشريط كما هو (min(92vw, 26rem))')
      .toBeCloseTo(Math.min(390 * 0.92, 416), 0);

    // بعد انتهاء الحركة يُرفع الوسم ويعود الشريط عنصره الطبيعي بلا أي أثر.
    await expect.poll(async () => (await readNav(page))?.marked ?? null, { timeout: TOTAL_MS + 5_000 })
      .toBeNull();
    const settled = await readNav(page);
    expect(settled!.name, 'بعد الحركة: لا حركة على الشريط').toBe('none');
    expect(settled!.opacity, 'ظاهر بالكامل').toBe('1');
    expect(settled!.rect.top, 'موضع الشريط لم يتغيّر').toBeCloseTo(during!.rect.top, 0);
    expect(settled!.rect.height, 'ارتفاع الشريط لم يتغيّر').toBeCloseTo(during!.rect.height, 0);
    expect(settled!.rect.left, 'محاذاة الشريط لم تتغيّر').toBeCloseTo(during!.rect.left, 0);
    expect(errors).toEqual([]);
  });

  test('شريط التنقل بلا حركة لغير المستحق وفي بقية الصفحات', async ({ page }) => {
    const errors = collectPageErrors(page);
    // حساب غير ممنوح داخل صفحة الملف.
    await openProfile(page, 'denied');
    await page.waitForTimeout(400);
    const denied = await readNav(page);
    expect(denied, 'الشريط مرسوم').not.toBeNull();
    expect(denied!.marked, 'لا وسم بلا استحقاق').toBeNull();
    expect(denied!.name, 'لا حركة على الشريط بلا استحقاق').toBe('none');

    // صفحة أخرى (الرئيسية) بحساب ممنوح: لا حركة على الشريط خارج صفحة الملف.
    await page.addInitScript(() => {
      (window as unknown as { __aaniCinematicEntryFixture?: string }).__aaniCinematicEntryFixture = 'granted';
    });
    await page.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(page);
    await expect(page.locator(NAV)).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    const other = await readNav(page);
    expect(other, 'الشريط في الرئيسية').not.toBeNull();
    expect(other!.marked, 'لا وسم لشريط التنقل خارج صفحة الملف').toBeNull();
    expect(other!.name, 'لا حركة على الشريط في الرئيسية').toBe('none');
    expect(await page.locator(NAV_ATTR).count(), 'لا عنصر موسوم في الرئيسية').toBe(0);
    expect(errors).toEqual([]);
  });

  test('لا تُعاد الحركة عند تحديث بيانات الحساب، والطبقة لا تبقى', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, 'granted');
    await expect(page.locator(ROOT_ACTIVE)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(OVERLAY)).toHaveCount(0, { timeout: TOTAL_MS + 4_000 });

    // لقطة حالة كل حركة على عناصر الكشف: الحالة وزمن البدء. الحركة المكتملة
    // تبقى مُدرجة (fill-mode: both) بحالة finished وبزمن بدء ثابت، فلا يُعاد
    // تشغيلها ما لم يُستحدث زمن بدء جديد.
    const snapshot = () => page.evaluate((selector) => Array.from(
      document.querySelectorAll<HTMLElement>(selector),
    ).map(element => element.getAnimations().map(animation => (
      `${animation.playState}:${Math.round(Number(animation.startTime))}`
    ))), INFO_REVEAL);

    const before = await snapshot();
    expect(before.length, 'عناصر الكشف موجودة').toBeGreaterThan(0);
    for (const states of before) {
      expect(states.every(state => state.startsWith('finished:')), 'الحركة انتهت ولا تعمل')
        .toBe(true);
    }

    // تحديث بيانات الصفحة (تمرير + عودة للأعلى) لا يعيد تشغيل الحركة: نفس
    // الحركات بنفس زمن البدء تماماً.
    await page.evaluate(() => window.scrollTo(0, 120));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    expect(await snapshot(), 'لا إعادة تشغيل للحركة').toEqual(before);
    await expect(page.locator(OVERLAY)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('مسار الرسم يطابق حدود الغلاف والصورة الشخصية عند أعلى الصفحة وأثناء التمرير', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, 'granted');
    await expect(page.locator(ROOT_ACTIVE)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(OVERLAY)).toHaveCount(1, { timeout: 5_000 });
    await expect(page.locator('.pce-draw--cover')).toHaveCount(1, { timeout: 5_000 });
    await expect(page.locator('.pce-draw--avatar')).toHaveCount(1, { timeout: 5_000 });

    // أعلى الصفحة: المستطيل المرسوم يطابق حدود صورة الغلاف الفعلية (135px)،
    // والدائرة المرسومة تطابق الإطار الدائري الخارجي للصورة الشخصية (92px).
    const coverHeight = await page.locator(COVER).evaluate(element => element.getBoundingClientRect().height);
    expect(coverHeight, 'الغلاف الفعلي ارتفاعه 135px').toBeCloseTo(135, 0);
    const top = await readDrawingAlignment(page);
    expect(top, 'المسارات المرسومة موجودة').not.toBeNull();
    expect(top!.coverDelta, 'مسار الغلاف يطابق حدود الغلاف بالبكسل').toBeLessThanOrEqual(1.5);
    expect(top!.avatarDelta, 'مسار الصورة الشخصية يطابق حدود الإطار بالبكسل').toBeLessThanOrEqual(1.5);

    // أثناء التمرير: تُقاس الحدود الحية فتبقى المسارات مطابقة للعنصرين وملتصقة
    // بهما بعد تحركهما، بلا انزياح تراكمي من تعويض scrollY.
    await page.evaluate(() => window.scrollTo(0, 180));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 2_000 }).toBeGreaterThan(150);
    await expect.poll(async () => {
      const current = await readDrawingAlignment(page);
      if (!current) return Number.POSITIVE_INFINITY;
      return Math.max(current.coverDelta, current.avatarDelta);
    }, { timeout: 2_000 }).toBeLessThanOrEqual(1.5);
    const scrolled = await readDrawingAlignment(page);
    expect(scrolled, 'المسارات ما زالت مرسومة أثناء التمرير').not.toBeNull();
    expect(scrolled!.coverBox.top, 'الغلاف تحرّك فعلاً مع التمرير')
      .toBeLessThan(top!.coverBox.top - 100);
    expect(scrolled!.avatarBox.top, 'الصورة الشخصية تحرّكت مع التمرير')
      .toBeLessThan(top!.avatarBox.top - 100);
    expect(errors).toEqual([]);
  });
});

test.describe('Profile Cinematic Entry — تقليل الحركة', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

  test('prefers-reduced-motion يلغي الحركة ويُبقي القياسات كما هي', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, 'granted');
    await page.waitForTimeout(600);
    await expect(page.locator(ROOT_ACTIVE)).toHaveCount(0);
    await expect(page.locator(OVERLAY)).toHaveCount(0);
    const boxes = await measure(page);
    expect(boxes.cover!.height).toBeCloseTo(135, 0);
    expect(boxes.avatar!.width).toBeCloseTo(92, 0);
    const timings = await infoRevealTimings(page);
    for (const timing of timings) {
      expect(timing.name, 'بلا حركة مع تقليل الحركة').toBe('none');
    }
    const nav = await readNav(page);
    expect(nav?.marked ?? null, 'لا وسم لشريط التنقل مع تقليل الحركة').toBeNull();
    expect(nav?.name ?? 'none', 'لا حركة على شريط التنقل مع تقليل الحركة').toBe('none');
    expect(errors).toEqual([]);
  });
});
