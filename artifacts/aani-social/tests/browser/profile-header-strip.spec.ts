import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { waitForWelcomeToPass } from './welcomeWait';

// إثبات شريط رأس الملف الشخصي: الشريط الداكن كاملاً (زر الخيارات ⋮، كتلة
// الشعار واسم المستخدم، ووسم الشعبية) مثبت على نافذة الصفحة أثناء التمرير،
// وكتلة الشعار بترتيب LTR (شعار AaniBrandLogo الرسمي ← فاصل عمودي ← اسم
// المستخدم) بلا كبسولة ولا خلفية ولا إطار ولا ظل، بلا تثبيت قديم للاسم ولا
// تلوين تمرير، مع اسم طويل ومساحة أمان ومؤشر تحديث وشريط سفلي بلا تقاطع،
// وبنفس ارتفاع الصفحة وأبعاد الغلاف والصورة الشخصية. القياسات ولقطتان
// (أعلى الصفحة وبعد تمرير كبير) تُحفظ في profile-strip-proof لكل متصفح.

const STRIP = '.profile-header-container';
const SPACER = '.profile-header-spacer';
const COVER = '[data-rose-stage] > div:first-of-type';
const AVATAR = '.profile-story-ring';
const IDENTITY = '.profile-header-identity';
const LOGO = '.profile-header-logo';
const SEPARATOR = '.profile-header-identity-separator';
const USERNAME = '.profile-header-username';
const OPTIONS = 'button[aria-label="المزيد من خيارات الملف الشخصي"]';
const POPULARITY = 'button[aria-label="وسم الشعبية"]';
const HEADER_ROW = `${STRIP} > div.relative.z-30`;
const FRAME = '.app-frame.is-profile';
const NAV = 'nav.mobile-nav';
const INDICATOR = '.aani-refresh-indicator';
const EVIDENCE_DIR = path.resolve('profile-strip-proof');

const LONG_USERNAME = 'aani_profile_very_long_username';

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
  stripPaddingTop: string;
  spacer: Rect | null;
  frame: Rect | null;
  row: Rect | null;
  cover: Rect | null;
  avatar: Rect | null;
  identity: Rect | null;
  options: Rect | null;
  popularity: Rect | null;
  popularityText: string;
  nav: Rect | null;
  rowHitInsideStrip: boolean;
  mainOverflowX: string;
  frameOverflowX: string;
  frameOverflowY: string;
  legacyWrappers: number;
  legacyTexts: number;
};

type BlockSnapshot = Snapshot & {
  logo: Rect | null;
  /** الرمز الأبيض الظاهر فعلاً (حدود المسارين مع عرض الخط)، بإحداثيات النافذة. */
  logoGlyph: Rect | null;
  separator: Rect | null;
  username: Rect | null;
  usernameText: string;
  usernameClasses: string[];
  afterContent: string;
  usernameScrollWidth: number;
  usernameClientWidth: number;
  identityStyle: Record<string, string>;
  logoStyle: Record<string, string>;
  separatorStyle: Record<string, string>;
  usernameStyle: Record<string, string>;
  logoMark: {
    role: string;
    ariaLabel: string;
    fullBackgroundRect: boolean;
    stroke: string;
    viewBox: string;
  };
};

type ProfileFixture = { username?: string; popularity?: number };

function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
  return errors;
}

/** يفتح التطبيق الحقيقي على صفحة الملف الشخصي بجلسة اختبار وبيانات في الذاكرة. */
async function openProfile(page: Page, fixture: ProfileFixture = {}): Promise<void> {
  await page.addInitScript((values) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    const holder = window as unknown as {
      __aaniProfileUsernameFixture?: string;
      __aaniPopularityFixture?: number;
    };
    if (typeof values.username === 'string') {
      holder.__aaniProfileUsernameFixture = values.username;
    }
    if (typeof values.popularity === 'number') {
      holder.__aaniPopularityFixture = values.popularity;
    }
  }, { username: fixture.username, popularity: fixture.popularity });
  await page.goto('/profile?auth=user', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator(STRIP)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(IDENTITY)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(OPTIONS)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(COVER)).toBeVisible({ timeout: 30_000 });
}

/**
 * قراءة مشتركة للقياسات مع حقول الكتلة التفصيلية. عند تمرير scrollTo يتم التمرير
 * والقياس في التقييم نفسه (بينهما إطارا عرض فقط) فلا تفصل بينهما استعادة تمرير
 * متأخرة من التطبيق، فتبقى اللقطة متسقة: قيمة التمرير وما ظهر على الشاشة معها.
 */
async function measureBlock(page: Page, scrollTo: number | null = null): Promise<BlockSnapshot> {
  return page.evaluate(async ({ selectors, target }) => {
    if (target !== null) {
      window.scrollTo(0, target);
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
      });
    }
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
    const styleOf = (element: Element | null, pseudo?: string): Record<string, string> => {
      if (!element) return {};
      const computed = getComputedStyle(element, pseudo);
      return {
        direction: computed.direction,
        transform: computed.transform,
        display: computed.display,
        alignItems: computed.alignItems,
        columnGap: computed.columnGap,
        gap: computed.gap,
        background: computed.backgroundColor,
        borderTopWidth: computed.borderTopWidth,
        borderTopStyle: computed.borderTopStyle,
        borderRadius: computed.borderRadius,
        boxShadow: computed.boxShadow,
        paddingTop: computed.paddingTop,
        paddingLeft: computed.paddingLeft,
        paddingRight: computed.paddingRight,
        paddingBottom: computed.paddingBottom,
        height: computed.height,
        width: computed.width,
        minWidth: computed.minWidth,
        flexShrink: computed.flexShrink,
        fontSize: computed.fontSize,
        color: computed.color,
        fontWeight: computed.fontWeight,
        letterSpacing: computed.letterSpacing,
        lineHeight: computed.lineHeight,
        textShadow: computed.textShadow,
        whiteSpace: computed.whiteSpace,
        overflow: computed.overflow,
        textOverflow: computed.textOverflow,
        content: computed.content,
      };
    };
    const stripElement = document.querySelector<HTMLElement>(selectors.strip);
    if (!stripElement) throw new Error('profile header strip is not mounted');
    const stripStyle = getComputedStyle(stripElement);
    const stripRect = rectOf(stripElement)!;
    const row = document.querySelector<HTMLElement>(selectors.headerRow);
    const rowRect = row ? rectOf(row) : null;
    const rowCentre = rowRect
      ? document.elementFromPoint(
        Math.round(window.innerWidth / 2),
        Math.round(rowRect.top + rowRect.height / 2),
      )
      : null;
    const frame = document.querySelector<HTMLElement>(selectors.frame);
    const main = document.querySelector<HTMLElement>('main.main-content');
    const scrollRoot = document.scrollingElement ?? document.documentElement;
    const logoElement = document.querySelector<SVGSVGElement>(selectors.logo);
    const usernameElement = document.querySelector<HTMLElement>(selectors.username);
    const popularityElement = document.querySelector<HTMLElement>(selectors.popularity);
    const logoRect = rectOf(logoElement);
    const logoPaths = Array.from(logoElement?.querySelectorAll('path') ?? []);
    const logoRects = Array.from(logoElement?.querySelectorAll('rect') ?? []);
    // قياس هندسي للرمز الأبيض الظاهر: حدود المسارات البيضاء (fill/stroke ظاهر)
    // مع نصف عرض الخط، ثم تحويل إحداثيات viewBox إلى إحداثيات الشاشة، وتقصّها عند
    // حدود إطار SVG — ليست قياساً للبكسلات المضيئة ولا تحليل صور Canvas.
    const measureLogoGlyph = (svg: SVGSVGElement | null): Rect | null => {
      if (!svg) return null;
      const viewBox = svg.viewBox.baseVal;
      const rect = svg.getBoundingClientRect();
      if (
        viewBox.width <= 0 ||
        viewBox.height <= 0 ||
        rect.width <= 0 ||
        rect.height <= 0
      ) {
        return null;
      }
      const paths = Array.from(
        svg.querySelectorAll<SVGGraphicsElement>('path'),
      ).filter((path) => {
        const fill = path.getAttribute('fill');
        const stroke = path.getAttribute('stroke');
        return (
          (fill && fill !== 'none' && fill !== 'transparent') ||
          (stroke && stroke !== 'none' && stroke !== 'transparent')
        );
      });
      if (paths.length === 0) return null;
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const path of paths) {
        const box = path.getBBox();
        const strokeWidth = Number.parseFloat(
          path.getAttribute('stroke-width') ?? '0',
        ) || 0;
        const grow = strokeWidth / 2;
        minX = Math.min(minX, box.x - grow);
        minY = Math.min(minY, box.y - grow);
        maxX = Math.max(maxX, box.x + box.width + grow);
        maxY = Math.max(maxY, box.y + box.height + grow);
      }
      if (
        !Number.isFinite(minX) ||
        !Number.isFinite(minY) ||
        !Number.isFinite(maxX) ||
        !Number.isFinite(maxY)
      ) {
        return null;
      }
      // preserveAspectRatio الافتراضي هو xMidYMid meet.
      const scale = Math.min(
        rect.width / viewBox.width,
        rect.height / viewBox.height,
      );
      const offsetX =
        rect.left +
        (rect.width - viewBox.width * scale) / 2;
      const offsetY =
        rect.top +
        (rect.height - viewBox.height * scale) / 2;
      const left =
        offsetX + (minX - viewBox.x) * scale;
      const top =
        offsetY + (minY - viewBox.y) * scale;
      const right =
        offsetX + (maxX - viewBox.x) * scale;
      const bottom =
        offsetY + (maxY - viewBox.y) * scale;
      // حدود الرسم لا يجوز أن تتجاوز مساحة عرض SVG.
      const clippedLeft = Math.max(left, rect.left);
      const clippedTop = Math.max(top, rect.top);
      const clippedRight = Math.min(right, rect.right);
      const clippedBottom = Math.min(bottom, rect.bottom);
      if (
        clippedRight <= clippedLeft ||
        clippedBottom <= clippedTop
      ) {
        return null;
      }
      return {
        left: clippedLeft,
        top: clippedTop,
        right: clippedRight,
        bottom: clippedBottom,
        width: clippedRight - clippedLeft,
        height: clippedBottom - clippedTop,
      };
    };
    const logoGlyph = measureLogoGlyph(logoElement);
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
      stripPaddingTop: stripStyle.paddingTop,
      spacer: rectOf(document.querySelector(selectors.spacer)),
      frame: rectOf(frame),
      row: rowRect,
      cover: rectOf(document.querySelector(selectors.cover)),
      avatar: rectOf(document.querySelector(selectors.avatar)),
      identity: rectOf(document.querySelector(selectors.identity)),
      logo: logoRect,
      logoGlyph,
      separator: rectOf(document.querySelector(selectors.separator)),
      username: rectOf(usernameElement),
      usernameText: (usernameElement?.textContent ?? '').trim(),
      usernameClasses: Array.from(usernameElement?.classList ?? []),
      afterContent: usernameElement ? getComputedStyle(usernameElement, '::after').content : '',
      usernameScrollWidth: usernameElement?.scrollWidth ?? 0,
      usernameClientWidth: usernameElement?.clientWidth ?? 0,
      options: rectOf(document.querySelector(selectors.options)),
      popularity: rectOf(popularityElement),
      popularityText: (popularityElement?.textContent ?? '').trim(),
      nav: rectOf(document.querySelector(selectors.nav)),
      rowHitInsideStrip: rowCentre !== null && stripElement.contains(rowCentre),
      mainOverflowX: main ? getComputedStyle(main).overflowX : '',
      frameOverflowX: frame ? getComputedStyle(frame).overflowX : '',
      frameOverflowY: frame ? getComputedStyle(frame).overflowY : '',
      legacyWrappers: document.querySelectorAll('.sticky-username-wrapper').length,
      legacyTexts: document.querySelectorAll('.username-text, [data-username], #usernameWrapper').length,
      identityStyle: styleOf(document.querySelector(selectors.identity)),
      logoStyle: {
        ...styleOf(logoElement),
        height: logoRect ? String(logoRect.height) : '',
      },
      separatorStyle: styleOf(document.querySelector(selectors.separator)),
      usernameStyle: styleOf(usernameElement),
      logoMark: {
        role: logoElement?.getAttribute('role') ?? '',
        ariaLabel: logoElement?.getAttribute('aria-label') ?? '',
        fullBackgroundRect: logoRects.some(rect => rect.getAttribute('width') === '512'),
        stroke: logoPaths[0]?.getAttribute('stroke') ?? '',
        viewBox: logoElement?.getAttribute('viewBox') ?? '',
      },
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
      logo: LOGO,
      separator: SEPARATOR,
      username: USERNAME,
      options: OPTIONS,
      popularity: POPULARITY,
      nav: NAV,
    },
    target: scrollTo,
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

/**
 * لقطة متمرّرة: التمرير والقياس في تقييم واحد (measureBlock)، ويُعاد التمرير
 * داخل الانتظار حتى تثبت اللقطة على تمرير حقيقي فلا تسبقها استعادة تمرير
 * متأخرة من التطبيق فتظهر الصفحة في أعلاها بينما نتوقعها متمرّرة.
 */
async function scrolledBlock(page: Page, target: number): Promise<BlockSnapshot> {
  let snapshot = await measureBlock(page, target);
  await expect.poll(async () => {
    snapshot = await measureBlock(page, target);
    return snapshot.scrollTop;
  }, { timeout: 10_000 }).toBeGreaterThanOrEqual(Math.max(0, Math.round(target) - 2));
  return snapshot;
}

/** يمرّر الصفحة مسافة كبيرة فعلاً عبر النافذة الحقيقية ويعيد لقطة التمرير. */
async function scrollLarge(page: Page, snapshot: BlockSnapshot): Promise<BlockSnapshot> {
  const maxScroll = snapshot.scrollHeight - snapshot.viewportHeight;
  expect(maxScroll, 'صفحة الملف أطول من الشاشة فتتمرّر').toBeGreaterThan(200);
  const target = Math.min(520, maxScroll - 10);
  const scrolled = await scrolledBlock(page, target);
  expect(scrolled.scrollTop, 'التمرير حدث فعلاً على نافذة الصفحة').toBeCloseTo(target, 0);
  return scrolled;
}

/** لمسة سحب للتحديث على صفحة الملف (start → move × 6 → end). */
async function pullProfile(page: Page): Promise<string> {
  await page.evaluate(() => window.scrollTo(0, 0));
  return page.evaluate(() => {
    const target = document.querySelector<HTMLElement>('.profile-screen');
    if (!target) return 'missing';
    if (typeof window.TouchEvent !== 'function') return 'no-touchevent';
    const fromX = 90;
    const fromY = 140;
    const toY = 280;
    const makeTouch = (clientY: number): Touch => {
      try {
        if (typeof Touch === 'function') return new Touch({ identifier: 1, target, clientX: fromX, clientY });
      } catch {
        // كائن عادي بالحقول نفسها (WebKit حيث لا يُنشأ Touch مباشرة).
      }
      return { identifier: 1, target, clientX: fromX, clientY } as unknown as Touch;
    };
    const fire = (type: string, clientY: number, active: boolean) => {
      const touch = makeTouch(clientY);
      const touches = active ? [touch] : [];
      let event: Event;
      try {
        event = new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: [touch],
        });
      } catch {
        event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', { value: touches });
        Object.defineProperty(event, 'targetTouches', { value: touches });
        Object.defineProperty(event, 'changedTouches', { value: [touch] });
      }
      target.dispatchEvent(event);
    };
    try {
      fire('touchstart', fromY, true);
      for (let step = 1; step <= 6; step += 1) {
        fire('touchmove', fromY + ((toY - fromY) * step) / 6, true);
      }
      fire('touchend', toY, false);
      return 'dispatched';
    } catch (error) {
      return `error:${error instanceof Error ? error.message : String(error)}`;
    }
  });
}

/** يحتجز دورة تحديث واحدة حتى تُحرَّر: يسجّل جلباً فعلياً فيؤدي المؤشر ظاهراً. */
async function holdRefresh(page: Page): Promise<void> {
  await page.evaluate(() => {
    const holder = window as unknown as { __releaseProfileRefresh?: () => void };
    window.addEventListener('aani:content-refresh', (event) => {
      const detail = (event as CustomEvent<{ waitUntil?: (request: Promise<unknown>) => void }>).detail;
      const pending = new Promise<void>((resolve) => {
        holder.__releaseProfileRefresh = resolve;
      });
      if (typeof detail?.waitUntil === 'function') detail.waitUntil(pending);
    }, { once: true });
  });
}

async function releaseRefresh(page: Page): Promise<void> {
  await page.evaluate(() => {
    const holder = window as unknown as { __releaseProfileRefresh?: () => void };
    holder.__releaseProfileRefresh?.();
    holder.__releaseProfileRefresh = undefined;
  });
}

/** يحفظ القياسات واللقطتين لكل متصفح في مجلد الإثبات (يُرفع كـartifact في CI). */
async function saveEvidence(
  page: Page,
  browserName: string,
  stage: string,
  measurements: Record<string, unknown>,
): Promise<void> {
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  await page.screenshot({ path: path.join(EVIDENCE_DIR, `profile-strip-${stage}-${browserName}.png`) });
  writeFileSync(
    path.join(EVIDENCE_DIR, `profile-strip-${stage}-${browserName}.json`),
    JSON.stringify(measurements, null, 2),
  );
}

/** القياسات الموجزة التي تُطبع في سجل CI وتُرفق بتقرير PR. */
function evidenceSummary(snapshot: BlockSnapshot, scrollTop: number) {
  return {
    scrollTop,
    scrollHeight: snapshot.scrollHeight,
    viewportHeight: snapshot.viewportHeight,
    strip: snapshot.strip,
    spacer: snapshot.spacer,
    cover: snapshot.cover,
    avatar: snapshot.avatar,
    identity: snapshot.identity,
    logo: snapshot.logo,
    logoGlyph: snapshot.logoGlyph,
    logoMark: snapshot.logoMark,
    separator: snapshot.separator,
    username: snapshot.username,
    logoStyle: snapshot.logoStyle,
    separatorStyle: snapshot.separatorStyle,
    usernameStyle: snapshot.usernameStyle,
    options: snapshot.options,
    popularity: snapshot.popularity,
  };
}

test.describe('شريط رأس الملف الشخصي', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

  test('الشريط الداكن كاملاً يبقى ثابتاً أثناء التمرير بلا تغيير التخطيط', async ({ page }) => {
    const errors = collectPageErrors(page);
    const browserName = test.info().project.name;
    await openProfile(page, { popularity: 4321 });

    // الموضع عند أعلى الصفحة: التعويض يشغل ارتفاع الشريط والغلاف يبدأ بعده مباشرة.
    const before = await measureBlock(page);
    expect(before.scrollTop, 'الصفحة في أولها').toBe(0);
    expect(before.scrollingElement, 'حاوية التمرير الحقيقية هي نافذة الصفحة').toBe('html');
    expect(before.mainOverflowX, 'main-content يقصّ أفقياً').toBe('clip');
    expect(before.frameOverflowX, 'إطار صفحة الملف لا يقصّ').not.toMatch(/hidden|auto|scroll/);
    expect(before.frameOverflowY, 'إطار صفحة الملف لا ينشئ مستوعب تمرير')
      .not.toMatch(/hidden|auto|scroll/);

    // لا تثبيت قديم للاسم وحده ولا نص مكرر: لا عنصر منفصل في الصفحة.
    expect(before.legacyWrappers, 'لا .sticky-username-wrapper').toBe(0);
    expect(before.legacyTexts, 'لا .username-text ولا data-username ولا #usernameWrapper').toBe(0);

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
    expect(before.cover!.height, 'ارتفاع الغلاف كما هو').toBeCloseTo(135, 0);
    expect(before.strip.bottom, 'الشريط ينتهي حيث يبدأ الغلاف مباشرة')
      .toBeCloseTo(before.cover!.top, 0);
    expect(before.avatar, 'الصورة الشخصية مرسومة').not.toBeNull();
    expect(before.avatar!.width, 'عرض الصورة الشخصية كما هو').toBeCloseTo(92, 0);
    expect(before.avatar!.height, 'ارتفاع الصورة الشخصية كما هو').toBeCloseTo(92, 0);

    // الاسم أعلى حافة الغلاف بلا تداخل معها.
    expect(before.username, 'اسم المستخدم مرسوم').not.toBeNull();
    expect(before.username!.bottom, 'الاسم أعلى حافة الغلاف').toBeLessThanOrEqual(before.cover!.top);

    // زر الخيارات وكتلة الاسم والشعبية كلها داخل الشريط وفي الشاشة.
    expect(before.identity, 'كتلة الشعار والاسم داخل الشريط').not.toBeNull();
    expect(before.identity!.top, 'الكتلة داخل الشريط').toBeGreaterThanOrEqual(before.strip.top);
    expect(before.identity!.bottom).toBeLessThanOrEqual(before.strip.bottom);
    expect(before.options, 'زر الخيارات داخل الشريط').not.toBeNull();
    expect(before.options!.top).toBeGreaterThanOrEqual(before.strip.top);
    expect(before.options!.bottom).toBeLessThanOrEqual(before.strip.bottom);
    expect(before.options!.left, 'زر الخيارات داخل الشاشة').toBeGreaterThanOrEqual(-1);
    expect(before.options!.right).toBeLessThanOrEqual(before.viewportWidth + 1);
    expect(before.popularity, 'وسم الشعبية مرسوم بالرقم الاختباري').not.toBeNull();
    expect(before.popularityText, 'قيمة الشعبية كما أرسلها الخادم').toContain('4.3K');
    expect(before.popularity!.top).toBeGreaterThanOrEqual(before.strip.top);
    expect(before.popularity!.bottom).toBeLessThanOrEqual(before.strip.bottom);

    await saveEvidence(page, browserName, 'top', {
      before: evidenceSummary(before, before.scrollTop),
    });

    // تمرير الصفحة مسافة كبيرة عبر النافذة الحقيقية (التمرير والقياس في لقطة واحدة).
    const after = await scrollLarge(page, before);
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
    expect(after.popularity, 'وسم الشعبية باقٍ داخل الشريط الثابت').not.toBeNull();
    expect(after.popularity!.top).toBeGreaterThanOrEqual(after.strip.top - 1);
    expect(after.popularity!.bottom).toBeLessThanOrEqual(after.strip.bottom + 1);
    expect(after.popularityText, 'قيمة الشعبية باقية كما هي').toBe(before.popularityText);
    expect(after.spacer, 'التعويض باقٍ في التدفق').not.toBeNull();
    expect(after.spacer!.height, 'ارتفاع التعويض ثابت').toBeCloseTo(before.spacer!.height, 0);

    // لا تلوين تمرير ولا نص مكرر للاسم: اللون والظل و::after كما كانت.
    expect(after.usernameClasses, 'لا صنف scrolled على الاسم').not.toContain('scrolled');
    expect(after.usernameStyle.color, 'لون الاسم ثابت أثناء التمرير')
      .toBe(before.usernameStyle.color);
    expect(after.usernameStyle.color, 'لون الاسم #F1F1F1').toBe('rgb(241, 241, 241)');
    expect(after.usernameStyle.textShadow, 'بلا ظل على الاسم').toBe('none');
    expect(after.afterContent, 'لا نص مكرر عبر ::after').toBe('none');
    expect(after.legacyWrappers, 'لا عنصر تثبيت منفصل للاسم أثناء التمرير').toBe(0);

    // الغلاف يتحرك بمقدار التمرير نفسه بلا قفزة، والصورة الشخصية والأبعاد كما هي.
    expect(after.cover, 'الغلاف باقٍ').not.toBeNull();
    expect(before.cover!.top - after.cover!.top, 'الغلاف تحرك بمقدار التمرير نفسه بلا قفزة')
      .toBeCloseTo(after.scrollTop - before.scrollTop, 0);
    expect(after.cover!.height, 'ارتفاع الغلاف لم يتغير').toBeCloseTo(before.cover!.height, 0);
    expect(after.avatar!.width, 'عرض الصورة الشخصية لم يتغير').toBeCloseTo(before.avatar!.width, 0);
    expect(after.avatar!.height, 'ارتفاع الصورة الشخصية لم يتغير')
      .toBeCloseTo(before.avatar!.height, 0);
    expect(after.scrollHeight, 'لا مساحة فارغة إضافية ولا تكرار في ارتفاع الصفحة')
      .toBe(before.scrollHeight);

    await saveEvidence(page, browserName, 'scrolled', {
      before: evidenceSummary(before, before.scrollTop),
      after: evidenceSummary(after, after.scrollTop),
    });
    console.log('[profile-strip-proof]', JSON.stringify({
      browser: browserName,
      before: evidenceSummary(before, before.scrollTop),
      after: evidenceSummary(after, after.scrollTop),
    }));

    // الرجوع إلى الأعلى: الشريط يعود إلى موضعه فوق الغلاف مباشرة.
    await scrollWindowTo(page, 0);
    const back = await measureBlock(page);
    expect(back.strip.bottom, 'الشريط يعود إلى حافة الغلاف بعد الرجوع للأعلى')
      .toBeCloseTo(before.cover!.top, 0);
    expect(back.cover!.top, 'الغلاف عاد إلى موضعه الأصلي')
      .toBeCloseTo(before.cover!.top, 0);
    expect(back.scrollHeight, 'ارتفاع الصفحة ثابت في الحالتين').toBe(before.scrollHeight);
    expect(errors).toEqual([]);
  });

  test('الكتلة: شعار AaniBrandLogo ثم فاصل عمودي ثم اسم المستخدم بترتيب LTR بلا كبسولة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, { popularity: 1234 });
    const block = await measureBlock(page);

    // العناصر الثلاثة موجودة ومرسومة داخل الشريط.
    expect(block.identity, 'الكتلة مرسومة').not.toBeNull();
    expect(block.logo, 'الشعار مرسوم').not.toBeNull();
    expect(block.separator, 'الفاصل العمودي مرسوم').not.toBeNull();
    expect(block.username, 'اسم المستخدم مرسوم').not.toBeNull();

    // ترتيب DOM الفعلي: الشعار ← الفاصل ← الاسم.
    const order = await page.evaluate(({ identity, logo, separator, username }) => {
      const block = document.querySelector(identity);
      if (!block) return [];
      return Array.from(block.children).map((child) => (
        child.matches(logo)
          ? 'logo'
          : child.matches(separator)
            ? 'separator'
            : child.matches(username)
              ? 'username'
              : child.tagName.toLowerCase()
      ));
    }, { identity: IDENTITY, logo: LOGO, separator: SEPARATOR, username: USERNAME });
    expect(order, 'ترتيب العناصر في DOM: الشعار ثم الفاصل ثم الاسم')
      .toEqual(['logo', 'separator', 'username']);

    // الترتيب الأفقي LTR: الشعار يساراً فالفاصل فاسم المستخدم يميناً.
    expect(block.identityStyle.direction, 'اتجاه الكتلة LTR').toBe('ltr');
    expect(block.identityStyle.display, 'الكتلة flex').toBe('flex');
    expect(block.identityStyle.alignItems, 'محاذاة عمودية في الوسط').toBe('center');
    expect(block.identityStyle.columnGap, 'لا gap موحّد: المسافتان مستقلتان').toBe('0px');
    expect(block.identityStyle.transform, 'الكتلة الثلاثية وحدها تقترب 2px من الغلاف')
      .toBe('matrix(1, 0, 0, 1, 0, 2)');
    expect(block.logo!.right, 'الشعار قبل الفاصل').toBeLessThanOrEqual(block.separator!.left + 0.5);
    expect(block.separator!.left - block.logo!.right, 'Gap 1 بين الشعار والفاصل 1px')
      .toBeCloseTo(1, 0);
    // إطار القصّ 176 130 160 244 يترك 4 وحدات (≈0.46px) بعد طرف الرمز الأبيض
    // عن يمين صندوق الشعار، فالمسافة المرئية بين الرمز الظاهر والفاصل ≈1.46px.
    expect(block.logoGlyph!.right, 'الرمز الظاهر داخل صندوق الشعار')
      .toBeLessThanOrEqual(block.logo!.right + 0.01);
    const visibleGap = block.separator!.left - block.logoGlyph!.right;
    expect(visibleGap, 'المسافة المرئية بين الرمز الأبيض والفاصل 1px + هامش القصّ')
      .toBeGreaterThan(1);
    expect(visibleGap, 'إطار القصّ يزيل الفراغ الكبير بعد الرمز').toBeLessThan(2);
    expect(block.separator!.right, 'الفاصل قبل الاسم').toBeLessThanOrEqual(block.username!.left + 0.5);
    expect(block.username!.left - block.separator!.right, 'Gap 2 بين الفاصل والاسم 8px')
      .toBeCloseTo(8, 0);
    expect(block.logo!.left, 'الشعار في أقصى يسار الكتلة')
      .toBeGreaterThanOrEqual(block.identity!.left - 0.5);
    expect(block.username!.right, 'الاسم في أقصى يمين الكتلة')
      .toBeLessThanOrEqual(block.identity!.right + 0.5);

    // الشعار الرسمي AaniBrandLogo: svg بدور img واسمه، رمزه أبيض وخلفية شفافة،
    // وبإطار قصّ حول الرمز وحده (176 130 160 244) فلا يُحسب الفراغ المحيط رمزاً.
    expect(block.logoMark.role, 'الشعار صورة بدور img').toBe('img');
    expect(block.logoMark.ariaLabel, 'اسم الشعار الرسمي').toBe('آني - Aani');
    expect(block.logoMark.viewBox, 'إطار قصّ حول الرمز في شريط الملف').toBe('176 130 160 244');
    expect(block.logoMark.stroke, 'رمز الشعار أبيض').toBe('#FFFFFF');
    expect(block.logoMark.fullBackgroundRect, 'بلا خلفية سوداء كاملة حول الشعار').toBe(false);
    expect(block.logoStyle.background, 'خلفية الشعار شفافة').toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    expect(block.logo!.height, 'صندوق الشعار 28px (الرمز الظاهر نحو 25px)').toBeCloseTo(28, 0);
    // الرمز الأبيض الظاهر (هندسة المسارين مع نصف عرض الخط) يساوي ارتفاع الفاصل.
    expect(block.logoGlyph, 'الرمز الأبيض الظاهر مرسوم').not.toBeNull();
    expect(block.logoGlyph!.height, 'ارتفاع الرمز الظاهر = ارتفاع الفاصل 25px')
      .toBeCloseTo(block.separator!.height, 0);
    expect(block.logoGlyph!.height, 'ارتفاع الرمز الظاهر 25px').toBeCloseTo(25, 0);
    expect(block.logoGlyph!.height, 'الرمز الظاهر أكبر من 22.3px السابقة').toBeGreaterThan(24);
    expect(block.logoGlyph!.top, 'الرمز الظاهر داخل صندوق الشعار')
      .toBeGreaterThanOrEqual(block.logo!.top);
    expect(block.logoGlyph!.bottom, 'الرمز الظاهر داخل صندوق الشعار')
      .toBeLessThanOrEqual(block.logo!.bottom + 0.01);
    expect(block.logoGlyph!.left, 'الرمز الظاهر داخل صندوق الشعار')
      .toBeGreaterThanOrEqual(block.logo!.left);
    expect(block.logoGlyph!.height, 'الرمز أعلى من عرضه (218×152 وحدة)')
      .toBeGreaterThan(block.logoGlyph!.width);

    // الفاصل: 1×25 بلون rgba(255,255,255,0.25) بلا انكماش.
    expect(block.separator!.width, 'عرض الفاصل 1px').toBeCloseTo(1, 1);
    expect(block.separator!.height, 'ارتفاع الفاصل 25px').toBeCloseTo(25, 0);
    expect(block.separatorStyle.background, 'لون الفاصل rgba(255,255,255,0.25)')
      .toBe('rgba(255, 255, 255, 0.25)');
    expect(block.separatorStyle.flexShrink, 'الفاصل بلا انكماش').toBe('0');

    // الاسم: القيم المطلوبة بلا ظل ولا خلفية ولا إطار.
    expect(block.usernameStyle.color, 'لون الاسم #F1F1F1').toBe('rgb(241, 241, 241)');
    expect(block.usernameStyle.fontSize, 'حجم خط الاسم 16px').toBe('16px');
    expect(block.usernameStyle.fontWeight, 'وزن الاسم 600').toBe('600');
    expect(block.usernameStyle.letterSpacing, 'تباعد الأحرف 0.3px').toBe('0.3px');
    expect(block.usernameStyle.textShadow, 'بلا ظل على الاسم').toBe('none');
    expect(block.usernameStyle.whiteSpace, 'الاسم سطر واحد').toBe('nowrap');
    expect(block.usernameStyle.textOverflow, 'الاسم الطويل يُقصّ بنقاط').toBe('ellipsis');
    expect(block.usernameStyle.minWidth, 'الاسم يقبل الانضغاط').toBe('0px');
    expect(block.afterContent, 'لا نص مكرر عبر ::after').toBe('none');

    // بلا كبسولة ولا خلفية ولا إطار ولا ظل على الكتلة أو الشعار أو الاسم.
    for (const [label, style] of [
      ['الكتلة', block.identityStyle],
      ['الشعار', block.logoStyle],
      ['الاسم', block.usernameStyle],
    ] as const) {
      expect(style.background, `${label}: بلا خلفية مستقلة`)
        .toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
      expect(Number.parseFloat(style.borderTopWidth), `${label}: بلا إطار`).toBe(0);
      expect(Number.parseFloat(style.borderRadius), `${label}: بلا كبسولة`).toBe(0);
      expect(style.boxShadow, `${label}: بلا ظل`).toBe('none');
    }
    for (const value of [
      block.identityStyle.paddingTop,
      block.identityStyle.paddingLeft,
      block.identityStyle.paddingRight,
      block.identityStyle.paddingBottom,
    ]) {
      expect(Number.parseFloat(value), 'الكتلة بلا حشوة').toBe(0);
    }

    // الكتلة كاملاً داخل الشريط، والشريط فوق الغلاف.
    expect(block.identity!.top, 'الكتلة داخل الشريط').toBeGreaterThanOrEqual(block.strip.top);
    expect(block.identity!.bottom).toBeLessThanOrEqual(block.strip.bottom);
    expect(block.username!.bottom, 'الاسم أعلى حافة الغلاف').toBeLessThanOrEqual(block.cover!.top);
    // الكتلة الثلاثية وحدها تقترب 2px نحو الغلاف: مركزها أدنى من مركز الصف بـ2px،
    // والصف والشريط والغلاف والأزرار ووسم الشعبية لا تتحرك ولا تداخل مع الغلاف.
    expect(block.row, 'صف الشريط مرسوم').not.toBeNull();
    const rowCentre = (block.row!.top + block.row!.bottom) / 2;
    const identityCentre = (block.identity!.top + block.identity!.bottom) / 2;
    expect(identityCentre - rowCentre, 'الكتلة تقترب 2px من الغلاف داخل الصف')
      .toBeCloseTo(2, 0);
    expect(block.strip.bottom, 'الشريط ينتهي حيث يبدأ الغلاف بلا تغيير')
      .toBeCloseTo(block.cover!.top, 0);
    expect(block.cover!.top - block.identity!.bottom, 'بعد الكتلة عن الغلاف ≈10px بلا تداخل')
      .toBeGreaterThan(8);
    expect(block.legacyWrappers, 'لا .sticky-username-wrapper').toBe(0);
    expect(block.legacyTexts, 'لا .username-text ولا data-username').toBe(0);
    expect(errors).toEqual([]);
  });

  test('قياسات HEAD النهائية للشريط: إطار القصّ والرمز الظاهر والمسافات والإزاحة', async ({ page }) => {
    const errors = collectPageErrors(page);
    const browserName = test.info().project.name;
    const headSha = process.env.GITHUB_SHA ?? '';
    await openProfile(page, { popularity: 1234 });
    const head = await measureBlock(page);

    // HEAD: إطار قصّ 176 130 160 244 وارتفاع 28px ⇒ رمز ظاهر ≈25px مساوياً
    // لارتفاع الفاصل، ومسافة 1px للفاصل و8px للاسم، والكتلة أدنى بـ2px.
    expect(head.logoMark.viewBox, 'إطار قصّ حول الرمز').toBe('176 130 160 244');
    expect(head.logo!.height, 'صندوق الشعار 28px').toBeCloseTo(28, 0);
    expect(head.logoGlyph, 'الرمز الأبيض الظاهر مرسوم').not.toBeNull();
    expect(head.logoGlyph!.height, 'الرمز الظاهر ≈ ارتفاع الفاصل 25px')
      .toBeCloseTo(head.separator!.height, 0);
    expect(head.logoGlyph!.height, 'الرمز الظاهر 25px').toBeCloseTo(25, 0);
    expect(head.separator!.height, 'ارتفاع الفاصل 25px').toBeCloseTo(25, 0);
    expect(head.separator!.width, 'عرض الفاصل 1px').toBeCloseTo(1, 1);
    expect(head.separator!.left - head.logo!.right, 'الشعار ← الفاصل 1px')
      .toBeCloseTo(1, 0);
    expect(head.username!.left - head.separator!.right, 'الفاصل ← الاسم 8px')
      .toBeCloseTo(8, 0);
    expect(head.usernameStyle.fontSize, 'حجم خط الاسم 16px').toBe('16px');
    expect(head.identityStyle.transform, 'الكتلة 2px نحو الغلاف')
      .toBe('matrix(1, 0, 0, 1, 0, 2)');
    const rowCentre = (head.row!.top + head.row!.bottom) / 2;
    const identityCentre = (head.identity!.top + head.identity!.bottom) / 2;
    expect(identityCentre - rowCentre, 'إزاحة الكتلة 2px داخل الصف')
      .toBeCloseTo(2, 0);
    expect(head.identity!.bottom, 'الكتلة لا تتداخل مع الغلاف')
      .toBeLessThanOrEqual(head.cover!.top);

    // الرسم المرئي لا يتجاوز حدود SVG ولا ينقص بسبب إطار القصّ: الرمز يملأ
    // الإطار (218 من 244 وحدة) فلا بد أن يقارب ارتفاع الصندوق 28px.
    expect(head.logoGlyph!.left, 'الرسم لا يتجاوز حدود SVG يساراً')
      .toBeGreaterThanOrEqual(head.logo!.left);
    expect(head.logoGlyph!.right, 'الرسم لا يتجاوز حدود SVG يميناً')
      .toBeLessThanOrEqual(head.logo!.right + 0.01);
    expect(head.logoGlyph!.top, 'الرسم لا يتجاوز حدود SVG أعلى')
      .toBeGreaterThanOrEqual(head.logo!.top);
    expect(head.logoGlyph!.bottom, 'الرسم لا يتجاوز حدود SVG أسفل')
      .toBeLessThanOrEqual(head.logo!.bottom + 0.01);
    expect(head.logoGlyph!.height, 'الرسم لا ينقص بسبب إطار القصّ (≈25 من 28)')
      .toBeGreaterThan(head.logo!.height - 3.5);

    await saveEvidence(page, browserName, 'head', {
      sha: headSha,
      head: evidenceSummary(head, head.scrollTop),
    });
    expect(errors).toEqual([]);
  });

  test('ثبات بقية الرأس: تغيير تنسيق الكتلة داخل الاختبار لا يحرّك الصف ولا الشريط ولا الغلاف ولا الأزرار', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, { popularity: 1234 });
    const head = await measureBlock(page);
    // مقارنة داخل الاختبار نفسه (ليست لقطة تاريخية من نسخة سابقة): تُطبَّق
    // أنماط مضمّنة مؤقّتة تعيد الكتلة الثلاثية إلى تنسيق آخر، وتُقاس بقية
    // عناصر الرأس — الصف والشريط والغلاف والأزرار والشعبية والتعويض ومساحة
    // الأمان — فلا يجوز أن تتحرك بسبب تنسيق الكتلة.
    await page.evaluate(({ selectors }) => {
      const logo = document.querySelector<SVGSVGElement>(selectors.logo);
      const separator = document.querySelector<HTMLElement>(selectors.separator);
      const identity = document.querySelector<HTMLElement>(selectors.identity);
      if (!logo || !separator || !identity) throw new Error('profile strip is not mounted');
      logo.setAttribute('viewBox', '0 0 512 512');
      logo.style.height = '25px';
      separator.style.marginLeft = '2px';
      identity.style.transform = 'none';
    }, { selectors: { logo: LOGO, separator: SEPARATOR, identity: IDENTITY } });
    const styled = await measureBlock(page);

    expect(styled.row!.top, 'موضع الصف لا يتغير').toBeCloseTo(head.row!.top, 0);
    expect(styled.row!.height, 'ارتفاع الصف لا يتغير').toBeCloseTo(head.row!.height, 0);
    expect(styled.strip.top, 'موضع الشريط لا يتغير').toBeCloseTo(head.strip.top, 0);
    expect(styled.strip.height, 'ارتفاع الشريط لا يتغير').toBeCloseTo(head.strip.height, 0);
    expect(styled.cover!.top, 'موضع الغلاف لا يتغير').toBeCloseTo(head.cover!.top, 0);
    expect(styled.options!.top, 'موضع زر الخيارات لا يتغير')
      .toBeCloseTo(head.options!.top, 0);
    expect(styled.popularity!.top, 'موضع وسم الشعبية لا يتغير')
      .toBeCloseTo(head.popularity!.top, 0);
    expect(styled.spacer!.height, 'ارتفاع التعويض لا يتغير')
      .toBeCloseTo(head.spacer!.height, 0);
    expect(styled.stripPaddingTop, 'مساحة الأمان لا تتغير').toBe(head.stripPaddingTop);
    // الكتلة الثلاثية وحدها هي التي تغيّرت.
    expect(head.identityStyle.transform, 'الكتلة في HEAD').toBe('matrix(1, 0, 0, 1, 0, 2)');
    expect(styled.identityStyle.transform, 'الكتلة في الأنماط المضمّنة').toBe('none');
    expect(styled.identityStyle.transform).not.toBe(head.identityStyle.transform);
    expect(errors).toEqual([]);
  });

  test('عروض الشاشة 320 و360 و390 و430: بلا overflow أفقي ولا انكماش ولا تداخل وارتفاع الشريط ثابت', async ({ page }) => {
    const errors = collectPageErrors(page);
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await openProfile(page, { username: LONG_USERNAME, popularity: 4321 });
      const snapshot = await measureBlock(page);
      const overflowX = await page.evaluate(() => (
        (document.scrollingElement ?? document.documentElement).scrollWidth - window.innerWidth
      ));
      expect(overflowX, `${width}: لا overflow أفقي`).toBeLessThanOrEqual(1);
      expect(snapshot.strip.left, `${width}: الشريط داخل الشاشة يساراً`)
        .toBeGreaterThanOrEqual(-1);
      expect(snapshot.strip.right, `${width}: الشريط داخل الشاشة يميناً`)
        .toBeLessThanOrEqual(snapshot.viewportWidth + 1);
      // الشعار والفاصل لا ينكمشان: flex-shrink: 0 والأبعاد كما هي.
      expect(snapshot.logoStyle.flexShrink, `${width}: الشعار بلا انكماش`).toBe('0');
      expect(snapshot.separatorStyle.flexShrink, `${width}: الفاصل بلا انكماش`).toBe('0');
      expect(snapshot.logo!.height, `${width}: ارتفاع الشعار 28px`).toBeCloseTo(28, 0);
      expect(snapshot.logo!.width, `${width}: عرض الشعار من النسبة 160:244`)
        .toBeCloseTo((28 * 160) / 244, 0);
      expect(snapshot.separator!.width, `${width}: عرض الفاصل 1px`).toBeCloseTo(1, 1);
      expect(snapshot.separator!.height, `${width}: ارتفاع الفاصل 25px`)
        .toBeCloseTo(25, 0);
      expect(snapshot.logoGlyph, `${width}: الرمز الأبيض الظاهر مرسوم`).not.toBeNull();
      expect(snapshot.logoGlyph!.height, `${width}: الرمز الظاهر 25px`)
        .toBeCloseTo(25, 0);
      // الاسم يقتطع عند الحاجة، ولا يتجاوز الكتلة ولا يدفع الزر أو الشعبية.
      expect(snapshot.usernameStyle.textOverflow, `${width}: قصّ الاسم بنقاط`)
        .toBe('ellipsis');
      expect(snapshot.usernameStyle.whiteSpace, `${width}: الاسم سطر واحد`).toBe('nowrap');
      expect(snapshot.username!.left, `${width}: الاسم داخل الكتلة`)
        .toBeGreaterThanOrEqual(snapshot.identity!.left - 0.5);
      expect(snapshot.username!.right, `${width}: الاسم داخل الكتلة`)
        .toBeLessThanOrEqual(snapshot.identity!.right + 0.5);
      expect(snapshot.identity!.left, `${width}: الكتلة لا تتقاطع مع زر الخيارات`)
        .toBeGreaterThanOrEqual(snapshot.options!.right - 0.5);
      expect(snapshot.identity!.right, `${width}: الكتلة لا تتقاطع مع الشعبية`)
        .toBeLessThanOrEqual(snapshot.popularity!.left + 0.5);
      expect(snapshot.options!.left, `${width}: زر الخيارات داخل الشريط`)
        .toBeGreaterThanOrEqual(snapshot.strip.left);
      expect(snapshot.popularity!.right, `${width}: وسم الشعبية داخل الشريط`)
        .toBeLessThanOrEqual(snapshot.strip.right + 0.5);
      // ارتفاع الشريط ثابت في كل العروض.
      expect(snapshot.strip.height, `${width}: ارتفاع الشريط ثابت`).toBeCloseTo(53, 0);
      expect(snapshot.identity!.bottom, `${width}: الكتلة لا تتداخل مع الغلاف`)
        .toBeLessThanOrEqual(snapshot.cover!.top);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    expect(errors).toEqual([]);
  });

  test('بلا اسم مستخدم: الشعار يظهر ولا يظهر الفاصل ولا عنصر الاسم بلا أخطاء', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, { username: '', popularity: 1234 });
    const snapshot = await measureBlock(page);
    await expect(page.locator(LOGO)).toBeVisible();
    expect(snapshot.logoGlyph, 'الرمز الأبيض الظاهر مرسوم').not.toBeNull();
    expect(snapshot.logoGlyph!.height, 'الرمز الظاهر 25px').toBeCloseTo(25, 0);
    expect(snapshot.separator, 'الفاصل لا يظهر بلا اسم').toBeNull();
    expect(snapshot.username, 'عنصر الاسم لا يظهر بلا اسم').toBeNull();
    expect(snapshot.identity, 'الكتلة مرسومة بالشعار وحده').not.toBeNull();
    expect(snapshot.identity!.left, 'الكتلة لا تتقاطع مع زر الخيارات')
      .toBeGreaterThanOrEqual(snapshot.options!.right - 0.5);
    expect(snapshot.identity!.right, 'الكتلة لا تتقاطع مع وسم الشعبية')
      .toBeLessThanOrEqual(snapshot.popularity!.left + 0.5);
    expect(snapshot.identity!.bottom, 'الكتلة لا تتداخل مع الغلاف')
      .toBeLessThanOrEqual(snapshot.cover!.top);
    expect(errors).toEqual([]);
  });

  test('اسم المستخدم الطويل يُقصّ داخل الشريط ولا يدفع زر الخيارات أو الشعبية', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, { username: LONG_USERNAME, popularity: 9876 });
    await expect(page.locator(USERNAME)).toHaveText(LONG_USERNAME, { timeout: 15_000 });
    const block = await measureBlock(page);

    expect(block.usernameText, 'الاسم الطويل هو المعروض').toBe(LONG_USERNAME);
    expect(block.username, 'الاسم مرسوم').not.toBeNull();
    expect(block.options, 'زر الخيارات مرسوم').not.toBeNull();
    expect(block.popularity, 'وسم الشعبية مرسوم').not.toBeNull();

    // يُقصّ الاسم الطويل بـellipsis (المحتوى أعرض من الصندوق المعروض).
    expect(block.usernameStyle.textOverflow, 'قصّ بنقاط').toBe('ellipsis');
    expect(block.usernameStyle.whiteSpace, 'سطر واحد').toBe('nowrap');
    expect(block.usernameScrollWidth, 'الاسم أطول من المساحة المتاحة')
      .toBeGreaterThan(block.usernameClientWidth);

    // لا يتجاوز الاسم الشريط ولا يدفع الأزرار خارجه أو خارج الشاشة. الصف RTL:
    // زر الخيارات يساراً ← الكتلة في الوسط ← وسم الشعبية يميناً.
    expect(block.identity!.left, 'الكتلة لا تتقاطع مع زر الخيارات')
      .toBeGreaterThanOrEqual(block.options!.right - 0.5);
    expect(block.identity!.right, 'الكتلة لا تتقاطع مع وسم الشعبية')
      .toBeLessThanOrEqual(block.popularity!.left + 0.5);
    expect(block.username!.right, 'الاسم داخل الكتلة')
      .toBeLessThanOrEqual(block.identity!.right + 0.5);
    expect(block.username!.left, 'الاسم لا يخرج من يسار الكتلة')
      .toBeGreaterThanOrEqual(block.identity!.left - 0.5);
    expect(block.identity!.left, 'الكتلة تبدأ داخل الشريط')
      .toBeGreaterThanOrEqual(block.strip.left - 0.5);
    expect(block.options!.left, 'زر الخيارات داخل الشريط').toBeGreaterThanOrEqual(block.strip.left);
    expect(block.options!.right, 'زر الخيارات داخل الشاشة')
      .toBeLessThanOrEqual(block.viewportWidth + 1);
    expect(block.options!.top, 'زر الخيارات داخل الشريط').toBeGreaterThanOrEqual(block.strip.top);
    expect(block.options!.bottom).toBeLessThanOrEqual(block.strip.bottom);
    expect(block.popularity!.left, 'وسم الشعبية داخل الشاشة').toBeGreaterThanOrEqual(-1);
    expect(block.popularity!.right, 'وسم الشعبية داخل الشريط يميناً')
      .toBeLessThanOrEqual(block.strip.right + 0.5);
    expect(block.popularity!.left, 'وسم الشعبية بعد الكتلة')
      .toBeGreaterThanOrEqual(block.identity!.right - 0.5);
    expect(block.popularity!.top, 'وسم الشعبية داخل الشريط').toBeGreaterThanOrEqual(block.strip.top);
    expect(block.popularity!.bottom).toBeLessThanOrEqual(block.strip.bottom);
    expect(block.strip.height, 'ارتفاع الشريط لا يتغير بالاسم الطويل').toBeCloseTo(53, 0);
    expect(block.strip.bottom, 'الشريط ينتهي حيث يبدأ الغلاف بالاسم الطويل')
      .toBeCloseTo(block.cover!.top, 0);
    expect(errors).toEqual([]);
  });

  test('مساحة الأمان العلوية محفوظة: الصف تحت الشريط والتعويض والغلاف كما هما', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, { popularity: 4321 });
    const safeTop = 34;
    const before = await measureBlock(page);

    // محاكاة مساحة أمان علوية حقيقية بمتغيّر الشريط نفسه (كما يفعل الجهاز).
    await page.evaluate(({ frame, safeTopPx }) => {
      const element = document.querySelector<HTMLElement>(frame);
      if (!element) throw new Error('profile frame is not mounted');
      element.style.setProperty('--profile-header-safe-top', `${safeTopPx}px`);
    }, { frame: FRAME, safeTopPx: safeTop });
    await expect.poll(
      () => page.locator(STRIP).evaluate(element => getComputedStyle(element).paddingTop),
      { timeout: 5_000 },
    ).toBe(`${safeTop}px`);

    const safe = await measureBlock(page);
    // البطانة العلوية بلغت مساحة الأمان والصف كله يبدأ بعدها.
    expect(safe.stripPaddingTop, 'بطانة الشريط العلوية = مساحة الأمان').toBe(`${safeTop}px`);
    expect(safe.strip.height, 'ارتفاع الشريط = مساحة الأمان + الفاصل + الصف')
      .toBeCloseTo(before.strip.height + safeTop, 0);
    expect(safe.identity!.top, 'كتلة الشعار والاسم تحت مساحة الأمان')
      .toBeGreaterThanOrEqual(safe.strip.top + safeTop);
    expect(safe.options!.top, 'زر الخيارات تحت مساحة الأمان')
      .toBeGreaterThanOrEqual(safe.strip.top + safeTop);
    expect(safe.popularity!.top, 'وسم الشعبية تحت مساحة الأمان')
      .toBeGreaterThanOrEqual(safe.strip.top + safeTop);
    expect(safe.spacer, 'التعويض في التدفق').not.toBeNull();
    expect(safe.spacer!.height, 'التعويض يساوي ارتفاع الشريط مع مساحة الأمان')
      .toBeCloseTo(safe.strip.height, 0);
    expect(safe.cover!.top, 'الغلاف يبدأ حيث ينتهي الشريط مع مساحة الأمان')
      .toBeCloseTo(safe.strip.bottom, 0);

    // الشريط يبقى مثبتاً أثناء التمرير مع مساحة الأمان، والغلاف يتحرك بلا قفزة.
    const scrolled = await scrollLarge(page, safe);
    expect(scrolled.strip.top, 'الشريط يبقى عند أعلى الشاشة').toBeCloseTo(0, 0);
    expect(scrolled.strip.height, 'ارتفاع الشريط ثابت مع مساحة الأمان')
      .toBeCloseTo(safe.strip.height, 0);
    expect(safe.cover!.top - scrolled.cover!.top, 'الغلاف تحرك بمقدار التمرير')
      .toBeCloseTo(scrolled.scrollTop - safe.scrollTop, 0);
    expect(scrolled.scrollHeight, 'ارتفاع الصفحة ثابت').toBe(safe.scrollHeight);
    expect(scrolled.identity!.top, 'الكتلة تبقى تحت مساحة الأمان أثناء التمرير')
      .toBeGreaterThanOrEqual(scrolled.strip.top + safeTop);
    expect(errors).toEqual([]);
  });

  test('لا يتقاطع الشريط مع مؤشر التحديث ولا مع الشريط السفلي ولا إيماءاته', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openProfile(page, { popularity: 4321 });
    const before = await measureBlock(page);
    expect(before.nav, 'الشريط السفلي مرسوم').not.toBeNull();
    expect(before.nav!.bottom, 'الشريط السفلي عند أسفل الشاشة')
      .toBeCloseTo(before.viewportHeight, 0);
    expect(before.strip.bottom, 'الشريط أعلى الشريط السفلي').toBeLessThan(before.nav!.top);

    await holdRefresh(page);
    const pulled = await pullProfile(page);
    test.skip(pulled !== 'dispatched', `synthetic touch unavailable: ${pulled}`);
    await expect(page.locator(INDICATOR)).toBeVisible({ timeout: 10_000 });

    const during = await measureBlock(page);
    const indicatorBox = await page.locator(INDICATOR).evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
    });
    const overlaps = (a: { top: number; bottom: number; left: number; right: number }, b: Rect) => (
      a.left < b.right - 0.5
      && a.right > b.left + 0.5
      && a.top < b.bottom - 0.5
      && a.bottom > b.top + 0.5
    );

    // المؤشر أسفل الشريط مباشرة: لا يغطي الشريط ولا أزراره ولا كتلة الاسم.
    expect(indicatorBox.top - during.strip.bottom, 'المؤشر أسفل نهاية الشريط مباشرة')
      .toBeGreaterThanOrEqual(4);
    expect(indicatorBox.top - during.strip.bottom, 'مسافة بصرية صغيرة 6px')
      .toBeLessThanOrEqual(8);
    expect(overlaps(indicatorBox, during.strip), 'المؤشر لا يغطي الشريط ولا أزراره').toBe(false);
    expect(overlaps(indicatorBox, during.identity!), 'المؤشر لا يقع فوق كتلة الشعار والاسم')
      .toBe(false);
    expect(overlaps(indicatorBox, during.options!), 'المؤشر لا يغطي زر الخيارات').toBe(false);
    expect(overlaps(indicatorBox, during.popularity!), 'المؤشر لا يغطي وسم الشعبية').toBe(false);
    expect(overlaps(indicatorBox, during.nav!), 'المؤشر لا يلامس الشريط السفلي').toBe(false);
    expect(overlaps({
      top: during.strip.top,
      bottom: during.strip.bottom,
      left: during.strip.left,
      right: during.strip.right,
    }, during.nav!), 'الشريط لا يلامس الشريط السفلي').toBe(false);

    // الشريط السفلي يبقى ظاهراً وقابلاً للنقر (المؤشر طبقة pointer-events: none).
    await expect(page.locator(NAV)).toBeVisible();
    const navHit = await page.evaluate((selector) => {
      const nav = document.querySelector<HTMLElement>(selector);
      if (!nav) return null;
      const rect = nav.getBoundingClientRect();
      const hit = document.elementFromPoint(
        Math.round(rect.left + rect.width / 2),
        Math.round(rect.top + Math.min(rect.height / 2, 24)),
      );
      return hit !== null && nav.contains(hit);
    }, NAV);
    expect(navHit, 'الشريط السفلي غير محجوب أثناء التحديث').toBe(true);
    expect(during.strip.top, 'الشريط ثابت أثناء التحديث').toBeCloseTo(0, 0);

    await saveEvidence(page, test.info().project.name, 'refresh', {
      indicator: indicatorBox,
      strip: during.strip,
      identity: during.identity,
      options: during.options,
      popularity: during.popularity,
      nav: during.nav,
    });

    await releaseRefresh(page);
    await expect(page.locator(INDICATOR)).toHaveCount(0, { timeout: 15_000 });
    expect(errors).toEqual([]);
  });
});
