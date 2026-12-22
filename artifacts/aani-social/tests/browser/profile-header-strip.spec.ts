import { expect, test, type Page } from '@playwright/test';

import { waitForWelcomeToPass } from './welcomeWait';

// تثبيت شريط رأس الملف الشخصي على نافذة التمرير الحقيقية: الشريط الداكن كاملاً
// (زر الخيارات ⋮، كتلة الشعار واسم المستخدم، ووسم الشعبية حين يظهر) يبقى فوق
// الشاشة أثناء تمرير صفحة الملف، مع فحص حاويات overflow الفعلية (body و#root
// و.main-content و.app-frame.is-profile) وقياس getBoundingClientRect للشريط
// والتعويض والغلاف قبل التمرير وبعده في Chromium وWebKit على عرض هاتف.

const STRIP = '.profile-header-container';
const SPACER = '.profile-header-spacer';
const COVER = '[data-rose-stage] > div:first-of-type';
const AVATAR = '.profile-story-ring';
const IDENTITY = '.profile-header-identity';
const OPTIONS = 'button[aria-label="المزيد من خيارات الملف الشخصي"]';
const POPULARITY = 'button[aria-label="وسم الشعبية"]';
const HEADER_ROW = `${STRIP} > div.relative.z-30`;
const FRAME = '.app-frame.is-profile';

type Rect = {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
};

type Snapshot = {
  scrollTop: number;
  scrollHeight: number;
  viewportHeight: number;
  viewportWidth: number;
  scrollingElement: string;
  strip: Rect & { cssTop: string; position: string; zIndex: string; background: string };
  spacer: Rect | null;
  frame: Rect | null;
  cover: Rect | null;
  avatar: Rect | null;
  identity: Rect | null;
  options: Rect | null;
  popularity: Rect | null;
  rowHitInsideStrip: boolean;
  mainOverflowX: string;
  frameOverflowX: string;
  frameOverflowY: string;
};

function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
  return errors;
}

/** يفتح التطبيق الحقيقي على صفحة الملف الشخصي بجلسة اختبار وبيانات في الذاكرة. */
async function openProfile(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto('/profile?auth=user', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator(STRIP)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(IDENTITY)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(OPTIONS)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(COVER)).toBeVisible({ timeout: 30_000 });
}

async function measure(page: Page): Promise<Snapshot> {
  return page.evaluate(({ selectors }) => {
    const rectOf = (element: Element | null): Rect | null => {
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
    const stripElement = document.querySelector<HTMLElement>(selectors.strip);
    if (!stripElement) throw new Error('profile header strip is not mounted');
    const stripStyle = getComputedStyle(stripElement);
    const stripRect = rectOf(stripElement)!;
    const row = document.querySelector<HTMLElement>(selectors.headerRow);
    const rowRect = row ? row.getBoundingClientRect() : null;
    const rowCentre = rowRect
      ? document.elementFromPoint(
        Math.round(window.innerWidth / 2),
        Math.round(rowRect.top + rowRect.height / 2),
      )
      : null;
    const frame = document.querySelector<HTMLElement>(selectors.frame);
    const main = document.querySelector<HTMLElement>('main.main-content');
    const scrollRoot = document.scrollingElement ?? document.documentElement;
    return {
      scrollTop: scrollRoot.scrollTop,
      scrollHeight: scrollRoot.scrollHeight,
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
      scrollingElement: scrollRoot.tagName.toLowerCase(),
      strip: {
        ...stripRect,
        position: stripStyle.position,
        cssTop: stripStyle.top,
        zIndex: stripStyle.zIndex,
        background: stripStyle.backgroundColor,
      },
      spacer: rectOf(document.querySelector(selectors.spacer)),
      frame: rectOf(frame),
      cover: rectOf(document.querySelector(selectors.cover)),
      avatar: rectOf(document.querySelector(selectors.avatar)),
      identity: rectOf(document.querySelector(selectors.identity)),
      options: rectOf(document.querySelector(selectors.options)),
      popularity: rectOf(document.querySelector(selectors.popularity)),
      rowHitInsideStrip: rowCentre !== null && stripElement.contains(rowCentre),
      mainOverflowX: main ? getComputedStyle(main).overflowX : '',
      frameOverflowX: frame ? getComputedStyle(frame).overflowX : '',
      frameOverflowY: frame ? getComputedStyle(frame).overflowY : '',
    };
  }, {
    selectors: {
      strip: STRIP,
      spacer: SPACER,
      frame: FRAME,
      headerRow: HEADER_ROW,
      cover: COVER,
      avatar: AVATAR,
      identity: IDENTITY,
      options: OPTIONS,
      popularity: POPULARITY,
    },
  });
}

/**
 * يمرّر نافذة الصفحة إلى الموضع المطلوب ويتحقق من حدوثه فعلاً. يُعاد النداء
 * داخل الانتظار: WebKit قد يستعيد موضع التمرير المحفوظ للمسار بعد أول نداء
 * فيعيده إلى الصفر — إعادة النداء تجعل التمرير يثبت ولا تُحتسب استعادة
 * متأخرة فشلاً في التمرير.
 */
async function scrollWindowTo(page: Page, top: number): Promise<number> {
  await expect.poll(async () => {
    await page.evaluate(value => window.scrollTo(0, value), top);
    return page.evaluate(() => (document.scrollingElement ?? document.documentElement).scrollTop);
  }, { timeout: 10_000 }).toBeGreaterThanOrEqual(Math.max(0, Math.round(top) - 2));
  return page.evaluate(() => (document.scrollingElement ?? document.documentElement).scrollTop);
}

test.describe('شريط رأس الملف الشخصي', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

  test('الشريط الداكن كاملاً يبقى ثابتاً أثناء تمرير الصفحة ولا يغيّر التخطيط', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page);

    // الموضع عند أعلى الصفحة: التعويض يشغل ارتفاع الشريط والغلاف يبدأ بعده مباشرة.
    const before = await measure(page);
    expect(before.scrollTop, 'الصفحة في أولها').toBe(0);
    expect(before.scrollingElement, 'حاوية التمرير الحقيقية هي نافذة الصفحة').toBe('html');
    expect(before.mainOverflowX, 'main-content يقصّ أفقياً').toBe('clip');
    expect(before.frameOverflowX, 'إطار صفحة الملف لا يقصّ').not.toMatch(/hidden|auto|scroll/);
    expect(before.frameOverflowY, 'إطار صفحة الملف لا ينشئ مستوعب تمرير')
      .not.toMatch(/hidden|auto|scroll/);

    // الشريط مثبت على نافذة الصفحة (لا يتأثر بانتشار overflow لأي سلف).
    expect(before.strip.position, 'التثبيت بـfixed على نافذة الصفحة').toBe('fixed');
    expect(before.strip.cssTop, 'يلتصق بأعلى النافذة').toBe('0px');
    expect(Number(before.strip.zIndex), 'فوق الغلاف والمحتوى وتحت الشريط السفلي')
      .toBeGreaterThan(20);
    expect(Number(before.strip.zIndex), 'تحت الشريط السفلي (40)').toBeLessThan(40);
    expect(before.strip.background, 'خلفية الشريط الداكنة كما هي').toBe('rgb(0, 0, 0)');
    expect(before.strip.top, 'أعلى الشريط في أعلى الصفحة').toBeCloseTo(0, 0);

    // الشريط بعرض إطار صفحة الملف نفسه ومحاذى له (600px في المنتصف).
    expect(before.frame, 'إطار صفحة الملف مرسوم').not.toBeNull();
    expect(before.strip.left, 'بداية الشريط مع بداية إطار الصفحة')
      .toBeCloseTo(before.frame!.left, 0);
    expect(before.strip.right, 'نهاية الشريط مع نهاية إطار الصفحة')
      .toBeCloseTo(before.frame!.right, 0);
    expect(before.strip.left, 'الشريط داخل الشاشة').toBeGreaterThanOrEqual(-1);
    expect(before.strip.right).toBeLessThanOrEqual(before.viewportWidth + 1);

    // التعويض في تدفق الصفحة يساوي ارتفاع الشريط بالضبط، والشريط ينتهي حيث يبدأ الغلاف.
    expect(before.spacer, 'عنصر التعويض داخل الصفحة').not.toBeNull();
    expect(before.spacer!.height, 'ارتفاع التعويض = ارتفاع الشريط').toBeCloseTo(before.strip.height, 0);
    expect(before.cover, 'الغلاف مرسوم').not.toBeNull();
    expect(before.strip.bottom, 'الشريط ينتهي حيث يبدأ الغلاف مباشرة')
      .toBeCloseTo(before.cover!.top, 0);
    expect(before.avatar, 'الصورة الشخصية مرسومة').not.toBeNull();
    expect(before.avatar!.width, 'عرض الصورة الشخصية كما هو').toBeCloseTo(92, 0);
    expect(before.avatar!.height, 'ارتفاع الصورة الشخصية كما هو').toBeCloseTo(92, 0);

    // زر الخيارات وكتلة الاسم والشعبية كلها داخل الشريط وفي الشاشة.
    expect(before.identity, 'كتلة الشعار والاسم داخل الشريط').not.toBeNull();
    expect(before.identity!.top, 'الكتلة داخل الشريط').toBeGreaterThanOrEqual(before.strip.top);
    expect(before.identity!.bottom).toBeLessThanOrEqual(before.strip.bottom);
    expect(before.options, 'زر الخيارات داخل الشريط').not.toBeNull();
    expect(before.options!.top).toBeGreaterThanOrEqual(before.strip.top);
    expect(before.options!.bottom).toBeLessThanOrEqual(before.strip.bottom);
    expect(before.options!.left, 'زر الخيارات داخل الشاشة').toBeGreaterThanOrEqual(-1);
    expect(before.options!.right).toBeLessThanOrEqual(before.viewportWidth + 1);
    const popularityPresent = before.popularity !== null;
    if (popularityPresent) {
      expect(before.popularity!.top).toBeGreaterThanOrEqual(before.strip.top);
      expect(before.popularity!.bottom).toBeLessThanOrEqual(before.strip.bottom);
    }

    // تمرير الصفحة مسافة كبيرة عبر النافذة الحقيقية.
    const maxScroll = before.scrollHeight - before.viewportHeight;
    expect(maxScroll, 'صفحة الملف أطول من الشاشة فتتمرّر').toBeGreaterThan(200);
    const target = Math.min(520, maxScroll - 10);
    const scrolledTop = await scrollWindowTo(page, target);
    expect(scrolledTop, 'التمرير حدث فعلاً على نافذة الصفحة').toBeCloseTo(target, 0);

    const after = await measure(page);
    // الشريط كاملاً ثابت عند أعلى الشاشة بنفس الارتفاع والمحاذاة والخلفية.
    expect(after.strip.top, 'الشريط يبقى عند أعلى الشاشة أثناء التمرير').toBeCloseTo(0, 0);
    expect(after.strip.height, 'ارتفاع الشريط لا يتغير').toBeCloseTo(before.strip.height, 0);
    expect(after.strip.left, 'محاذاة الشريط اليسرى لا تتغير').toBeCloseTo(before.strip.left, 0);
    expect(after.strip.right, 'محاذاة الشريط اليمنى لا تتغير').toBeCloseTo(before.strip.right, 0);
    expect(after.strip.position, 'التثبيت بـfixed أثناء التمرير').toBe('fixed');
    expect(after.strip.background, 'الخلفية الداكنة باقية أثناء التثبيت').toBe('rgb(0, 0, 0)');
    expect(after.strip.bottom - after.strip.top, 'الشريط كاملاً داخل الشاشة')
      .toBeCloseTo(before.strip.height, 0);
    expect(after.rowHitInsideStrip, 'الشريط فوق الغلاف والمحتوى أثناء مروره تحته').toBe(true);

    // زر الخيارات وكتلة الاسم والشعبية كلها داخل الشريط الثابت وفي الشاشة.
    expect(after.options, 'زر الخيارات باقٍ').not.toBeNull();
    expect(after.options!.top, 'زر الخيارات داخل الشريط الثابت')
      .toBeGreaterThanOrEqual(after.strip.top - 1);
    expect(after.options!.bottom).toBeLessThanOrEqual(after.strip.bottom + 1);
    expect(after.options!.left, 'زر الخيارات داخل الشاشة أثناء التمرير').toBeGreaterThanOrEqual(-1);
    expect(after.options!.right).toBeLessThanOrEqual(after.viewportWidth + 1);
    expect(after.identity, 'كتلة الشعار والاسم باقية').not.toBeNull();
    expect(after.identity!.top, 'الكتلة داخل الشريط الثابت')
      .toBeGreaterThanOrEqual(after.strip.top - 1);
    expect(after.identity!.bottom).toBeLessThanOrEqual(after.strip.bottom + 1);
    if (popularityPresent) {
      expect(after.popularity, 'وسم الشعبية باقٍ داخل الشريط الثابت').not.toBeNull();
      expect(after.popularity!.top).toBeGreaterThanOrEqual(after.strip.top - 1);
      expect(after.popularity!.bottom).toBeLessThanOrEqual(after.strip.bottom + 1);
    }

    // الغلاف يتحرك بمقدار التمرير نفسه بلا قفزة، والصورة الشخصية والأبعاد كما هي.
    expect(after.cover, 'الغلاف باقٍ').not.toBeNull();
    expect(before.cover!.top - after.cover!.top, 'الغلاف تحرك بمقدار التمرير نفسه بلا قفزة')
      .toBeCloseTo(scrolledTop - before.scrollTop, 0);
    expect(after.avatar!.width, 'عرض الصورة الشخصية لم يتغير').toBeCloseTo(before.avatar!.width, 0);
    expect(after.avatar!.height, 'ارتفاع الصورة الشخصية لم يتغير')
      .toBeCloseTo(before.avatar!.height, 0);
    expect(after.scrollHeight, 'لا مساحة فارغة إضافية ولا تكرار في ارتفاع الصفحة')
      .toBe(before.scrollHeight);

    // الرجوع إلى الأعلى: الشريط يعود إلى موضعه فوق الغلاف مباشرة.
    await scrollWindowTo(page, 0);
    const back = await measure(page);
    expect(back.strip.bottom, 'الشريط يعود إلى حافة الغلاف بعد الرجوع للأعلى')
      .toBeCloseTo(before.cover!.top, 0);
    expect(back.cover!.top, 'الغلاف عاد إلى موضعه الأصلي')
      .toBeCloseTo(before.cover!.top, 0);
    expect(back.scrollHeight, 'ارتفاع الصفحة ثابت في الحالتين').toBe(before.scrollHeight);
    expect(errors).toEqual([]);
  });
});
