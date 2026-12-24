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

  test('لا تُعاد الحركة عند تحديث بيانات الحساب، والطبقة لا تبقى', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, 'granted');
    await expect(page.locator(ROOT_ACTIVE)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(OVERLAY)).toHaveCount(0, { timeout: TOTAL_MS + 4_000 });

    const startTimes = await page.evaluate((selector) => Array.from(
      document.querySelectorAll<HTMLElement>(selector),
    ).map(element => String(element.getAnimations()[0]?.startTime ?? 'settled')), INFO_REVEAL);
    expect(startTimes.every(value => value === 'settled'), 'الحركة انتهت ولا تعمل').toBe(true);

    // تحديث بيانات الصفحة (تمرير + عودة للأعلى) لا يعيد تشغيل الحركة.
    await page.evaluate(() => window.scrollTo(0, 120));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    const afterRefresh = await page.evaluate((selector) => Array.from(
      document.querySelectorAll<HTMLElement>(selector),
    ).map(element => String(element.getAnimations()[0]?.startTime ?? 'settled')), INFO_REVEAL);
    expect(afterRefresh.every(value => value === 'settled'), 'لا إعادة تشغيل').toBe(true);
    await expect(page.locator(OVERLAY)).toHaveCount(0);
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
    expect(errors).toEqual([]);
  });
});
