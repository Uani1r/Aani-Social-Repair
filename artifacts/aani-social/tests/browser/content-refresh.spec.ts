import { expect, test, type Page } from '@playwright/test';

import { waitForWelcomeToPass } from './welcomeWait';

// ============================================================================
// مؤشر التحديث الموحّد: شعار Ani المتحرك الصغير بدل الدوائر الوردية القديمة.
//
// يُشغَّل التطبيق الحقيقي (App → Shell → الصفحات) بجلسة وهمية في الذاكرة
// (app-runtime-test.html مع ?auth=user)، بلا شبكة ولا سر. السحب للتحديث يبدأ
// فعلاً جلباً من الجداول، فيُحتجز داخل الدورة عبر waitUntil (كما تحتجز الصفحات
// جلبها) لإثبات أن المؤشر يظهر أثناء الجلب الفعلي وحده ويختفي بانتهائه.
//
// ما يثبته هذا الملف (القبول الإلزامي):
//   1) الرئيسية بالسحب: السحب على المنشورات لا يحدّث المحتوى.
//   2) الرئيسية: السحب من منطقة التحديث في الشريط العلوي (والشريط والقصص ظاهران)
//      يحدّث مرة واحدة بشعار Ani المتحرك ولا دائرة وردية.
//   3) الرئيسية بالضغط المزدوج على أيقونتها: المؤشر أثناء التحديث.
//   4) الريلز بالضغط المزدوج: المؤشر أثناء التحديث.
//   5) الريلز بالسحب عند أول ريل وعند ريل متقدم: لا تحديث.
//   6) البحث بالسحب: إعادة البحث نفسه بالمصطلح الحالي مع بقاء النتائج والسجل.
//   7) الملف الشخصي بالسحب: إعادة جلب البيانات والمنشورات.
//   8) منتصف المحتوى (Feed/Reels/Profile): السحب للأسفل لا يحدث تحديثاً.
//   9) الضغط المزدوج يعمل من أي شاشة، والمفرد لا يحدّث، والمهلة لا تتداخل.
//  10) الرئيسية تعود إلى أعلى الصفحة بعد اكتمال التحديث وتُصفَّر ذاكرتها وحدها.
//  11) الهيدر المخفي يبقى مخفياً والمؤشر يظهر وحده قرب أعلى الشاشة.
//  12) المؤشر طبقة مستقلة: القصص والمحتوى والشريط السفلي لا تتحرك.
//  13) لا تحديث بالسحب الأفقي ولا باللمس على زر أو حقل، والمائل لا يكرر الطلب.
//  14) المؤشر يختفي بعد نجاح التحديث وبعد فشله ولا يبقى معلقاً.
//  15) لا تبقى دوائر تحميل قديمة (refresh-zone/refresh-logo/spinner-circle).
//  16) الخيارات: Chromium (محرّك WebView على Android) وWebKit (iOS)، مع
//      prefers-reduced-motion.
// ============================================================================

const BOTTOM_NAV = 'nav.mobile-nav';
const PAGE_SCROLLER = '#root';
const TOP_BAR = '.unified-top-bar';
const TOP_HEADER = '.unified-top-header';
const INDICATOR = '.aani-refresh-indicator';
const STORY_STRIP = '.unified-story-strip';
const STORY_ITEM = '.unified-story-item';
const HEADER_LOGO = '.unified-top-header .unified-wordmark-logo';
const HEADER_CONTROLS = '.unified-nearby-button, .unified-actions-section button, .unified-profile-section';
const PROFILE_STRIP = '.profile-header-container';
const OLD_INDICATORS = '.refresh-zone, .refresh-icon-wrapper, .refresh-logo, .spinner-circle, .refresh-zone.loading';
const SEARCH_INPUT = 'input[aria-label="ابحث عن الاسم أو اسم المستخدم"]';
const ACCOUNT_A_ID = 'a0000000-0000-4000-8000-00000000000a';

type QueryCounts = Record<string, number>;

/** صف منشور وهمي للرئيسية: يجعل الصفحة طويلة قابلة للتمرير في اختبار المنتصف. */
function feedRow(index: number) {
  return {
    id: `refresh-content-post-${index}`,
    user_id: 'feed-author',
    content: `منشور الرئيسية ${index}`,
    post_metadata: [],
    media_url: null,
    media_urls: [],
    type: 'text',
    destination: 'feed',
    visibility: 'public',
    created_at: `2026-12-01T00:00:${String(index % 60).padStart(2, '0')}.000Z`,
    likes_count: 0,
    comments_count: 0,
    reposts_count: 0,
    shares_count: 0,
    hide_likes: false,
    hide_comments: false,
    comment_privacy: 'public',
  };
}

function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
  return errors;
}

/** يفتح التطبيق الحقيقي على مسار مع جلسة وهمية وينتظر انتهاء شاشة الترحيب. */
async function openApp(
  page: Page,
  route: string,
  options: { feedPosts?: number } = {},
): Promise<void> {
  if (options.feedPosts) {
    await page.addInitScript((rows) => {
      (window as unknown as { __aaniFeedFixture?: unknown }).__aaniFeedFixture = rows;
    }, Array.from({ length: options.feedPosts }, (_, index) => feedRow(index + 1)));
  }
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  const url = route.includes('?') ? `${route}&auth=user` : `${route}?auth=user`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
  // الصفحة ركّبت محتواها فعلاً (الريلز حاوية ثابتة فارغة الارتفاع في التدفق).
  await expect.poll(
    () => page.locator('main.main-content').evaluate(element => (element.textContent ?? '').trim().length),
    { timeout: 30_000 },
  ).toBeGreaterThan(0);
}

/** مستمع اختباري واحد لحدث التحديث: يعدّ الأحداث ويحتجز الدورة عند الطلب. */
async function installRefreshGate(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window as unknown as {
      __aaniRefreshEvents?: number;
      __aaniHoldRefresh?: boolean;
      __aaniRejectRefresh?: boolean;
      __aaniRefreshGate?: { release: () => void; reject: (reason?: unknown) => void } | null;
    };
    state.__aaniRefreshEvents = 0;
    state.__aaniHoldRefresh = false;
    state.__aaniRejectRefresh = false;
    state.__aaniRefreshGate = null;
    window.addEventListener('aani:content-refresh', (event) => {
      state.__aaniRefreshEvents = (state.__aaniRefreshEvents ?? 0) + 1;
      if (state.__aaniHoldRefresh !== true) return;
      let release!: () => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<void>((resolve, rej) => {
        release = resolve;
        reject = rej;
      });
      state.__aaniRefreshGate = { release, reject };
      const detail = (event as CustomEvent<{ waitUntil?: (request: Promise<unknown>) => void }>).detail;
      if (typeof detail?.waitUntil === 'function') detail.waitUntil(promise);
    });
  });
}

/** يحتجز دورة التحديث القادمة حتى تحريرها (نجاحاً) أو رفضها (فشلاً). */
async function holdRefresh(page: Page, options: { reject?: boolean } = {}): Promise<void> {
  await page.evaluate((reject) => {
    const state = window as unknown as {
      __aaniHoldRefresh?: boolean;
      __aaniRejectRefresh?: boolean;
      __aaniRefreshGate?: unknown;
    };
    state.__aaniRefreshGate = null;
    state.__aaniHoldRefresh = true;
    state.__aaniRejectRefresh = reject === true;
  }, options.reject === true);
}

/** يُنهي الدورة المحتجزة: نجاح الجلب (release) أو فشله (reject) — فيختفي المؤشر. */
async function releaseRefresh(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window as unknown as {
      __aaniHoldRefresh?: boolean;
      __aaniRejectRefresh?: boolean;
      __aaniRefreshGate?: { release: () => void; reject: (reason?: unknown) => void } | null;
    };
    state.__aaniHoldRefresh = false;
    const gate = state.__aaniRefreshGate ?? null;
    const reject = state.__aaniRejectRefresh === true;
    state.__aaniRejectRefresh = false;
    state.__aaniRefreshGate = null;
    if (!gate) return;
    if (reject) gate.reject(new Error('test: refresh failed'));
    else gate.release();
  });
}

async function refreshEvents(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __aaniRefreshEvents?: number }).__aaniRefreshEvents ?? 0);
}

async function queryCounts(page: Page): Promise<QueryCounts> {
  return page.evaluate(() => (window as unknown as {
    __aaniRuntimeQueries?: Record<string, number>;
  }).__aaniRuntimeQueries ?? {});
}

async function setNextQueryFailure(page: Page, table: string): Promise<void> {
  await page.evaluate((name) => {
    (window as unknown as { __aaniFailNextQuery?: string }).__aaniFailNextQuery = name;
  }, table);
}

type PullBox = {
  targetSelector: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  steps: number;
  scrollToTopAfterStart?: boolean;
};

/** لمسة سحب كاملة (start → move × n → end) على عنصر بعينه. */
async function touchDrag(page: Page, box: PullBox): Promise<string> {
  return page.evaluate(({ targetSelector, from, to, steps, scrollToTopAfterStart }) => {
    const target = document.querySelector<HTMLElement>(targetSelector);
    if (!target) return 'missing';
    if (typeof window.TouchEvent !== 'function') return 'no-touchevent';
    const makeTouch = (clientX: number, clientY: number): Touch => {
      try {
        if (typeof Touch === 'function') return new Touch({ identifier: 1, target, clientX, clientY });
      } catch {
        // كائن عادي بالحقول نفسها (WebKit حيث لا يُنشأ Touch مباشرة).
      }
      return { identifier: 1, target, clientX, clientY } as unknown as Touch;
    };
    const makeEvent = (type: string, clientX: number, clientY: number, active: boolean): Event => {
      const touch = makeTouch(clientX, clientY);
      const touches = active ? [touch] : [];
      try {
        return new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: [touch],
        });
      } catch {
        // حدث عادي بحقول اللمس نفسها: مستمعو React والنافذة يقرؤون touches.
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', { value: touches });
        Object.defineProperty(event, 'targetTouches', { value: touches });
        Object.defineProperty(event, 'changedTouches', { value: [touch] });
        return event;
      }
    };
    const fire = (type: string, clientX: number, clientY: number, active: boolean) => {
      target.dispatchEvent(makeEvent(type, clientX, clientY, active));
    };
    try {
      fire('touchstart', from.x, from.y, true);
      if (scrollToTopAfterStart) window.scrollTo(0, 0);
      for (let index = 1; index <= steps; index += 1) {
        const ratio = index / steps;
        fire('touchmove', from.x + (to.x - from.x) * ratio, from.y + (to.y - from.y) * ratio, true);
      }
      fire('touchend', to.x, to.y, false);
      return 'dispatched';
    } catch (error) {
      return `error:${error instanceof Error ? error.message : String(error)}`;
    }
  }, box);
}

/** سحب عمودي للأسفل من أعلى الصفحة (أو من موضع التمرير الحالي عند resetScroll: false). */
async function pullDown(
  page: Page,
  selector: string,
  options: {
    fromX?: number;
    toX?: number;
    fromY?: number;
    toY?: number;
    resetScroll?: boolean;
    scrollToTopAfterStart?: boolean;
  } = {},
): Promise<string> {
  if (options.resetScroll !== false) await page.evaluate(() => window.scrollTo(0, 0));
  return touchDrag(page, {
    targetSelector: selector,
    from: { x: options.fromX ?? 90, y: options.fromY ?? 140 },
    to: { x: options.toX ?? 90, y: options.toY ?? 280 },
    steps: 6,
    scrollToTopAfterStart: options.scrollToTopAfterStart === true,
  });
}

/** قياس هندسة الشريط العلوي داخل نافذة العرض (boundingClientRect). */
async function readTopBarGeometry(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('.unified-top-bar');
    if (!bar) return null;
    const rect = bar.getBoundingClientRect();
    return {
      top: rect.top,
      bottom: rect.bottom,
      height: rect.height,
      viewportHeight: window.innerHeight,
      scrollY: window.scrollY,
    };
  });
}

/** تمرير الصفحة إلى موضع يكون فيه الشريط العلوي مختفياً تماماً خارج نافذة العرض. */
async function hideTopBarByScroll(page: Page, extraPx = 80): Promise<void> {
  const height = await page.evaluate(
    () => document.querySelector<HTMLElement>('.unified-top-bar')?.getBoundingClientRect().height ?? 0,
  );
  await page.evaluate(top => window.scrollTo(0, top), Math.ceil(height) + extraPx);
  await expect.poll(
    async () => {
      const geometry = await readTopBarGeometry(page);
      return Boolean(geometry && geometry.bottom <= 0 && geometry.scrollY > 0);
    },
    { timeout: 5_000 },
  ).toBe(true);
}

/** تمرير الصفحة إلى موضع يكون فيه جزء من الشريط العلوي ظاهراً فقط (وباقي الصفحة مُمرَّر). */
async function showTopBarPartiallyByScroll(page: Page, visiblePx = 36): Promise<void> {
  const height = await page.evaluate(
    () => document.querySelector<HTMLElement>('.unified-top-bar')?.getBoundingClientRect().height ?? 0,
  );
  await page.evaluate(top => window.scrollTo(0, top), Math.max(1, Math.ceil(height) - visiblePx));
  await expect.poll(
    async () => {
      const geometry = await readTopBarGeometry(page);
      return Boolean(geometry && geometry.top < 0 && geometry.bottom > 0 && geometry.scrollY > 2);
    },
    { timeout: 5_000 },
  ).toBe(true);
}

/** حركة إصبع للأعلى تُخفي الهيدر — من أحداث Shell الحقيقية. */
async function swipeUp(page: Page): Promise<string> {
  return touchDrag(page, {
    targetSelector: 'body',
    from: { x: 90, y: 420 },
    to: { x: 90, y: 180 },
    steps: 6,
  });
}

/** الشريط السفلي ظاهر عند أعلى الصفحة/بعد التمرير للأعلى. */
async function expectBottomNavVisible(page: Page): Promise<void> {
  await expect.poll(
    () => page.locator(BOTTOM_NAV).evaluate(nav => {
      const rect = nav.getBoundingClientRect();
      const style = getComputedStyle(nav);
      return {
        hidden: nav.classList.contains('is-hidden'),
        visible: rect.bottom > 0 && rect.top < window.innerHeight,
        pointerEvents: style.pointerEvents,
        opacity: style.opacity,
      };
    }),
    { timeout: 5_000 },
  ).toEqual({
    hidden: false,
    visible: true,
    pointerEvents: 'auto',
    opacity: '1',
  });
}

/** الشريط السفلي يختفي بعد تمرير لأسفل يتجاوز 40px وعتبة 8px. */
async function expectBottomNavHidden(page: Page): Promise<void> {
  await expect.poll(
    () => page.locator(BOTTOM_NAV).evaluate(nav => {
      const style = getComputedStyle(nav);
      return {
        hidden: nav.classList.contains('is-hidden'),
        pointerEvents: style.pointerEvents,
        opacity: style.opacity,
      };
    }),
    { timeout: 5_000 },
  ).toEqual({
    hidden: true,
    pointerEvents: 'none',
    opacity: '0',
  });
}

/** يعدّ مرات إعادة تركيب شعار Ani داخل المؤشر خلال المدة (تكرار الرسم الهادئ). */
async function countWordmarkCycles(page: Page, windowMs: number): Promise<number> {
  return page.evaluate(({ selector, duration }) => new Promise<number>((resolve) => {
    const host = document.querySelector(selector);
    if (!host) {
      resolve(-1);
      return;
    }
    let count = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of Array.from(record.addedNodes)) {
          if (node.nodeType === 1 && node.tagName.toLowerCase() === 'svg') count += 1;
        }
      }
    });
    observer.observe(host, { childList: true });
    window.setTimeout(() => {
      observer.disconnect();
      resolve(count);
    }, duration);
  }), { selector: INDICATOR, duration: windowMs });
}

async function expectIndicatorHidden(page: Page): Promise<void> {
  await expect(page.locator(INDICATOR)).toHaveCount(0, { timeout: 15_000 });
}

/** الهيدر المخفي يخرج من الشاشة فعلاً (لا يبقى ظاهراً ولا يعود مع المؤشر). */
async function expectHiddenTopBar(page: Page): Promise<void> {
  await expect.poll(
    () => page.locator(TOP_BAR).evaluate(bar => bar.getBoundingClientRect().bottom),
    { timeout: 5_000 },
  ).toBeLessThanOrEqual(1);
  await expect(page.locator(TOP_BAR)).toHaveClass(/is-hidden/);
}

/** المؤشر ظاهر وحده: شعار Ani المتحرك بلا خلفية ولا دائرة ولا إطار ولا اعتراض لمس. */
async function expectIndicatorVisible(page: Page): Promise<void> {
  const indicator = page.locator(INDICATOR);
  await expect(indicator).toBeVisible({ timeout: 10_000 });
  await expect(indicator).toHaveAttribute('role', 'status');
  await expect(indicator).toHaveAttribute('aria-live', 'polite');
  await expect(indicator).toHaveAttribute('aria-label', 'جارٍ تحديث المحتوى');
  await expect(indicator.locator('svg[data-aani-wordmark="welcome"]')).toHaveCount(1);
  await expect(indicator.locator('.animate-spin')).toHaveCount(0);
  await expect(page.locator(OLD_INDICATORS)).toHaveCount(0);

  const style = await indicator.evaluate((element) => {
    const computed = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const mark = element.querySelector('svg')?.getBoundingClientRect() ?? null;
    return {
      position: computed.position,
      pointerEvents: computed.pointerEvents,
      background: computed.backgroundColor,
      border: computed.borderTopWidth,
      radius: computed.borderTopLeftRadius,
      top: box.top,
      width: box.width,
      mark: mark ? { width: mark.width, height: mark.height } : null,
      parentClass: String(element.parentElement?.className ?? ''),
    };
  });
  expect(style.position, 'طبقة ثابتة خارج تدفق الصفحات').toBe('fixed');
  expect(style.pointerEvents, 'لا تعترض اللمس ولا التمرير').toBe('none');
  expect(style.background, 'بلا خلفية سوداء').toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
  expect(Number.parseFloat(style.border), 'بلا إطار').toBe(0);
  expect(Number.parseFloat(style.radius), 'بلا دائرة').toBe(0);
  expect(style.parentClass, 'طبقة مستقلة في جذر الإطار').toContain('app-frame');
  expect(style.mark, 'الشعار مرسوم').not.toBeNull();
  expect(style.mark!.width, 'شعار صغير جداً').toBeGreaterThan(24);
  expect(style.mark!.width, 'شعار صغير جداً').toBeLessThanOrEqual(56);
  expect(style.mark!.height, 'شعار صغير جداً').toBeLessThanOrEqual(56);
}

/** مستطيل مقيس لعنصر ظاهر (أو null إن لم يُرسم). */
type MeasuredBox = {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
};

/** هل يتقاطع مستطيلان فعلياً على الشاشة؟ (تقاطع صفري بإطار فرعي لا يُحتسب) */
function rectsOverlap(a: MeasuredBox, b: MeasuredBox): boolean {
  return a.left < b.right - 0.5
    && a.right > b.left + 0.5
    && a.top < b.bottom - 0.5
    && a.bottom > b.top + 0.5;
}

/** تمرير حاوية الرئيسية الفعلية (#root) إلى موضع محدّد — لا window.scrollTo. */
async function scrollRootTo(page: Page, top: number): Promise<void> {
  await page.evaluate(({ selector, value }) => {
    const root = document.querySelector<HTMLElement>(selector);
    if (!(root instanceof HTMLElement)) throw new Error('#root is not mounted');
    root.scrollTo({ left: 0, top: value, behavior: 'auto' });
    if (Math.abs(root.scrollTop - value) > 1) root.scrollTop = value;
  }, { selector: PAGE_SCROLLER, value: top });
}

/** موضع التمرير الفعلي لحاوية الرئيسية #root. */
async function readRootScrollTop(page: Page): Promise<number> {
  return page.evaluate((selector) => {
    const root = document.querySelector<HTMLElement>(selector);
    return root ? root.scrollTop : -1;
  }, PAGE_SCROLLER);
}

/** هل العنصر ظاهر بالكامل داخل نافذة العرض (أعلاه وأسفله داخل الشاشة)؟ */
async function readFullyVisible(page: Page, selector: string) {
  return page.evaluate((target) => {
    const element = document.querySelector<HTMLElement>(target);
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      width: rect.width,
      height: rect.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
  }, selector);
}

/** قياس موضع المؤشر فعلياً: شعار Ani في الهيدر وصف الهيدر وشريط القصص والأزرار
 *  وشريط رأس الملف الشخصي والشريط السفلي. */
async function readIndicatorPosition(page: Page) {
  return page.evaluate(({
    indicatorSelector,
    storiesSelector,
    itemsSelector,
    headerSelector,
    logoSelector,
    controlsSelector,
    profileStripSelector,
    navSelector,
  }) => {
    const indicator = document.querySelector<HTMLElement>(indicatorSelector);
    if (!indicator) return null;
    const measure = (element: Element | null): MeasuredBox | null => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        width: rect.width,
        height: rect.height,
        cx: rect.left + rect.width / 2,
        cy: rect.top + rect.height / 2,
      };
    };
    const boxesOf = (selector: string): MeasuredBox[] => Array.from(document.querySelectorAll<HTMLElement>(selector))
      .map(element => measure(element))
      .filter((box): box is MeasuredBox => box !== null);
    const box = measure(indicator);
    if (!box) return null;
    const storyItems = boxesOf(itemsSelector);
    return {
      anchor: indicator.getAttribute('data-aani-refresh-anchor'),
      box,
      stories: measure(document.querySelector(storiesSelector)),
      header: measure(document.querySelector(headerSelector)),
      logo: measure(document.querySelector(logoSelector)),
      storyItems,
      buttons: boxesOf(controlsSelector),
      profileStrip: measure(document.querySelector(profileStripSelector)),
      nav: measure(document.querySelector(navSelector)),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      storyItemsBottom: storyItems.length > 0
        ? Math.max(...storyItems.map(item => item.bottom))
        : null,
    };
  }, {
    indicatorSelector: INDICATOR,
    storiesSelector: STORY_STRIP,
    itemsSelector: STORY_ITEM,
    headerSelector: TOP_HEADER,
    logoSelector: HEADER_LOGO,
    controlsSelector: HEADER_CONTROLS,
    profileStripSelector: PROFILE_STRIP,
    navSelector: BOTTOM_NAV,
  });
}

/** قياسات مستقرة للتخطيط: لا ارتفاع يُضاف ولا حركة للقصص أو المحتوى أو الشريط السفلي. */
async function readLayout(page: Page) {
  return page.evaluate(({ topBarSelector, navSelector, storiesSelector }) => {
    const rect = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return { top: Math.round(box.top), bottom: Math.round(box.bottom), height: Math.round(box.height) };
    };
    const main = document.querySelector<HTMLElement>('main.main-content');
    return {
      frameHeight: document.querySelector<HTMLElement>('.app-frame')?.getBoundingClientRect().height ?? null,
      mainHeight: main ? main.getBoundingClientRect().height : null,
      mainScrollHeight: main ? main.scrollHeight : null,
      documentScrollHeight: document.documentElement.scrollHeight,
      topBar: rect(topBarSelector),
      storiesSlot: rect('#unified-stories-slot'),
      storiesStrip: rect(storiesSelector),
      firstContent: rect('.new-view > *'),
      bottomNav: rect(navSelector),
      scrollY: window.scrollY,
    };
  }, { topBarSelector: TOP_BAR, navSelector: BOTTOM_NAV, storiesSelector: STORY_STRIP });
}

/** إرسال لمسة واحدة (start/move/end) على الشريط العلوي لتغذية مستمعي Shell. */
async function dispatchPullTouch(page: Page, type: 'touchstart' | 'touchmove' | 'touchend', y: number): Promise<void> {
  await page.evaluate(({ eventType, clientY }) => {
    const target = document.querySelector<HTMLElement>('.unified-top-bar');
    if (!target) throw new Error('missing top bar');
    const makeTouch = (): Touch => {
      try {
        if (typeof Touch === 'function') return new Touch({ identifier: 1, target, clientX: 180, clientY });
      } catch {
        // WebKit: كائن بالحقول نفسها.
      }
      return { identifier: 1, target, clientX: 180, clientY } as unknown as Touch;
    };
    const touch = makeTouch();
    const active = eventType !== 'touchend';
    const touches = active ? [touch] : [];
    let event: Event;
    try {
      event = new TouchEvent(eventType, {
        bubbles: true,
        cancelable: true,
        touches,
        targetTouches: touches,
        changedTouches: [touch],
      });
    } catch {
      event = new Event(eventType, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: touches });
      Object.defineProperty(event, 'targetTouches', { value: touches });
      Object.defineProperty(event, 'changedTouches', { value: [touch] });
    }
    target.dispatchEvent(event);
  }, { eventType: type, clientY: y });
}

type RefreshGeometrySample = {
  logoTop: number | null;
  logoBottom: number | null;
  indicatorTop: number | null;
  indicatorBottom: number | null;
  gap: number | null;
  storiesTop: number | null;
  storiesBottom: number | null;
  firstPostTop: number | null;
  refreshing: boolean;
  scrollerId: string | null;
  scrollerScrollTop: number | null;
  windowScrollY: number;
  visualViewportOffsetTop: number;
};

/** لقطة قياس واحدة لموضع الشعار والمؤشر والقصص وأول منشور ومصدر التمرير. */
async function readRefreshGeometry(page: Page): Promise<RefreshGeometrySample> {
  return page.evaluate(() => {
    const rectOf = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    };
    const logo = rectOf('.unified-top-header .unified-wordmark-logo');
    const indicator = rectOf('.aani-refresh-indicator');
    const stories = rectOf('.unified-story-strip');
    const post = rectOf('.post-card');
    const root = document.getElementById('root');
    return {
      logoTop: logo?.top ?? null,
      logoBottom: logo?.bottom ?? null,
      indicatorTop: indicator?.top ?? null,
      indicatorBottom: indicator?.bottom ?? null,
      gap: logo && indicator ? indicator.top - logo.bottom : null,
      storiesTop: stories?.top ?? null,
      storiesBottom: stories?.bottom ?? null,
      firstPostTop: post?.top ?? null,
      refreshing: Boolean(indicator),
      scrollerId: root ? root.id : null,
      scrollerScrollTop: root ? root.scrollTop : null,
      windowScrollY: window.scrollY,
      visualViewportOffsetTop: window.visualViewport?.offsetTop ?? 0,
    };
  });
}

/** انتظار عودة المسافة إلى 6px (±1.5) بعد تغيّر موضع الهيدر/الشعار دون حدث scroll. */
async function expectIndicatorGap6(page: Page): Promise<number> {
  await expect.poll(
    async () => {
      const sample = await readRefreshGeometry(page);
      return sample.gap === null ? null : Math.abs(sample.gap - 6);
    },
    { timeout: 5_000 },
  ).toBeLessThanOrEqual(1.5);
  return (await readRefreshGeometry(page)).gap ?? -1;
}

test.describe('مؤشر تحديث Ani الموحّد', () => {
  test('الرئيسية: السحب على منشورات المحتوى عند أعلى الصفحة يحدّث المحتوى من أي منطقة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 4 });
    await expect(page.locator('.new-view .posts-list')).toBeVisible({ timeout: 30_000 });
    const firstPost = page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ });
    await expect(firstPost).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);
    const eventsAfterLoad = await refreshEvents(page);

    // السحب على بطاقة منشور عند أعلى الصفحة: يبدأ تحديثاً واحداً.
    await holdRefresh(page);
    const fromPost = await pullDown(page, '.post-card');
    test.skip(fromPost !== 'dispatched', `synthetic touch unavailable: ${fromPost}`);
    await releaseRefresh(page);
    await page.waitForTimeout(300);
    expect(await refreshEvents(page), 'السحب على منشور يبدأ تحديثاً').toBe(eventsAfterLoad + 1);
    await expect(page.locator(INDICATOR)).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY), 'التمرير الطبيعي باقٍ عند الأعلى').toBe(0);

    // ومنطقة المحتوى نفسها أيضاً: تحديث آخر عند أعلى الصفحة.
    await holdRefresh(page);
    const fromContent = await pullDown(page, '.new-view');
    test.skip(fromContent !== 'dispatched', `synthetic touch unavailable: ${fromContent}`);
    await releaseRefresh(page);
    await page.waitForTimeout(300);
    expect(await refreshEvents(page), 'السحب على منطقة المحتوى يبدأ تحديثاً').toBe(eventsAfterLoad + 2);
    await expect(page.locator(INDICATOR)).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY), 'التمرير الطبيعي باقٍ').toBe(0);
    expect(errors).toEqual([]);
  });

  test('الرئيسية: السحب من منطقة التحديث في الشريط العلوي عند ظهور الشريط والقصص يحدّث مرة واحدة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed');
    await expect(page.locator(TOP_BAR)).toBeVisible();
    await expect(page.locator(STORY_STRIP)).toBeVisible();
    await installRefreshGate(page);
    await expect(page.locator(OLD_INDICATORS)).toHaveCount(0);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    const before = await queryCounts(page);
    await holdRefresh(page);
    const dispatched = await pullDown(page, TOP_BAR);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);

    await expectIndicatorVisible(page);
    // الهيدر ظاهر في الرئيسية (تدفق طبيعي): المؤشر يُقاس من شعار Ani نفسه
    // ويظهر مباشرة أسفله — لا أسفل شريط القصص ولا في منطقة المنشورات.
    await expect(page.locator(INDICATOR)).toHaveClass(/is-below-header/);
    await expect.poll(
      async () => (await readIndicatorPosition(page))?.anchor ?? null,
      { timeout: 5_000 },
    ).toBe('logo');
    const below = await readIndicatorPosition(page);
    expect(below, 'المؤشر وشعار Ani موجودان').not.toBeNull();
    expect(below!.logo, 'شعار Ani مرسوم في الهيدر').not.toBeNull();
    expect(below!.logo!.height, 'شعار Ani له ارتفاع مرئي').toBeGreaterThan(0);
    const logoGap = below!.box.top - below!.logo!.bottom;
    expect(logoGap, 'المؤشر أسفل نهاية شعار Ani مباشرة').toBeGreaterThanOrEqual(3);
    expect(logoGap, 'مسافة بصرية صغيرة أسفل الشعار').toBeLessThanOrEqual(9);
    // في منتصف الشاشة أفقياً وعلى محور الشعار نفسه.
    expect(Math.abs(below!.box.cx - below!.viewportWidth / 2), 'في منتصف الشاشة أفقياً')
      .toBeLessThanOrEqual(2);
    expect(Math.abs(below!.box.cx - below!.logo!.cx), 'على محور شعار Ani').toBeLessThanOrEqual(3);
    // ليس أسفل شريط القصص: أعلاه يقع فوق نهاية الشريط.
    expect(below!.stories, 'شريط القصص مرسوم في الرئيسية').not.toBeNull();
    expect(below!.stories!.height, 'شريط القصص له ارتفاع مرئي').toBeGreaterThan(0);
    expect(below!.box.top, 'المؤشر ليس أسفل شريط القصص').toBeLessThan(below!.stories!.bottom);
    // لا يغطي أزرار الهيدر ولا شعاره ولا عناصر القصص.
    expect(below!.buttons.length, 'أزرار الهيدر مرسومة').toBeGreaterThan(0);
    for (const button of below!.buttons) {
      expect(rectsOverlap(below!.box, button), 'المؤشر لا يغطي أزرار الهيدر').toBe(false);
    }
    for (const item of below!.storyItems) {
      expect(rectsOverlap(below!.box, item), 'المؤشر لا يغطي القصص').toBe(false);
    }

    // الرسم يتكرر بهدوء أثناء التحديث الطويل (إعادة تركيب الشعار بمؤقّت الدورة)
    // والمؤشر لا يختفي بمؤقّت شكلي والجلب ما زال جارياً.
    const cycles = await countWordmarkCycles(page, 2600);
    expect(cycles, 'الرسم أُعيد بالتسلسل نفسه أثناء التحديث').toBeGreaterThanOrEqual(1);
    await expectIndicatorVisible(page);

    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(await refreshEvents(page), 'طلب تحديث واحد لا يتكرر').toBe(1);
    const after = await queryCounts(page);
    expect(after.posts ?? 0, 'الرئيسية أعادت جلب المنشورات').toBeGreaterThanOrEqual((before.posts ?? 0) + 1);
    expect(await page.evaluate(() => window.scrollY), 'يبقى عند أعلى الصفحة').toBe(0);
    expect(errors).toEqual([]);
  });

  test('الرئيسية: الضغط المفرد على أيقونتها النشطة من موضع تمرير متقدم يعيدها إلى الأعلى ويحدّث مرة واحدة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 14 });
    await expect(page.locator('.new-view .posts-list')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    // موضع تمرير متقدم فعلاً في الرئيسية.
    await page.evaluate(() => window.scrollTo(0, 320));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 })
      .toBeGreaterThan(0);
    // الشريط السفلي يختفي عند التمرير لأسفل ثم يعود عند التمرير للأعلى ليبقى قابلاً للنقر.
    await expectBottomNavHidden(page);
    await page.evaluate(() => window.scrollTo(0, 300));
    await expectBottomNavVisible(page);
    const scrollBeforeTap = await page.evaluate(() => window.scrollY);
    expect(scrollBeforeTap, 'الصفحة مُمرَّرة بعيداً عن أعلاها قبل الضغط').toBeGreaterThan(0);

    // ضغطة واحدة على الأيقونة النشطة، ثم انتظار مهلة 450ms كاملة.
    await holdRefresh(page);
    await page.locator(`${BOTTOM_NAV} a[href="/feed"]`).click();
    await page.waitForTimeout(600);

    expect(await refreshEvents(page), 'الضغط المفرد نفّذ طلب تحديث واحداً فقط').toBe(1);
    await expectIndicatorVisible(page);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(await refreshEvents(page), 'لا طلب ثانٍ بعد اكتمال التحديث').toBe(1);

    // العودة إلى أعلى الصفحة وظهور الشريط العلوي والقصص كاملين.
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
    await expect(page.locator(TOP_BAR)).toBeVisible();
    await expect(page.locator(STORY_STRIP)).toBeVisible();

    // موضع التمرير القديم لا يُستعاد بعد التحديث.
    await page.waitForTimeout(600);
    expect(await refreshEvents(page), 'الضغط المفرد لا يكرر الطلب').toBe(1);
    expect(await page.evaluate(() => window.scrollY), 'لا استعادة لموضع التمرير القديم').toBe(0);
    const feedStorage = await page.evaluate(
      key => window.sessionStorage.getItem(key),
      `aani:feed-scroll:${ACCOUNT_A_ID}`,
    );
    expect(Number(feedStorage ?? 0), 'موضع تمرير الرئيسية المحفوظ صُفّر').toBe(0);
    expect(errors).toEqual([]);
  });

  test('الرئيسية: الضغط المزدوج على أيقونتها يحدّث مرة واحدة ويعيد التمرير إلى أعلى الصفحة بعد اكتمال التحديث', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 14 });
    await expect(page.locator('.new-view .posts-list')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    // الضغط مرة واحدة على الأيقونة النشطة: تحديث بضغطة واحدة وعودة إلى أعلى
    // الصفحة، بلا تغيير في موضع التمرير بعد التحديث (لا موضع قديم مستعاد).
    await page.evaluate(() => window.scrollTo(0, 320));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 })
      .toBeGreaterThan(0);
    // الشريط السفلي يختفي لأسفل ثم يعود لأعلى ليبقى قابلاً للنقر.
    await expectBottomNavHidden(page);
    await page.evaluate(() => window.scrollTo(0, 300));
    await expectBottomNavVisible(page);
    await holdRefresh(page);
    await page.locator(`${BOTTOM_NAV} a[href="/feed"]`).click();
    // طلب واحد لا اثنان: الضغطة المفردة وحدها تبدأ التحديث (المؤقّت 450ms).
    await expect.poll(() => refreshEvents(page), { timeout: 5_000 }).toBe(1);
    await expectIndicatorVisible(page);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(await refreshEvents(page), 'الضغط المفرد طلب تحديثاً واحداً').toBe(1);
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
    await expect(page.locator(TOP_BAR)).toBeVisible();
    await expect(page.locator(STORY_STRIP)).toBeVisible();

    // ثم من منتصف المنشورات عبر حاوية التمرير الفعلية #root: الضغط المزدوج
    // يعيد #root إلى بدايتها ويحدّث مرة واحدة.
    await scrollRootTo(page, 320);
    await expect.poll(() => readRootScrollTop(page), { timeout: 5_000 })
      .toBeGreaterThan(0);
    await expectBottomNavHidden(page);
    await scrollRootTo(page, 300);
    await expectBottomNavVisible(page);

    const before = await queryCounts(page);
    await holdRefresh(page);
    await page.locator(`${BOTTOM_NAV} a[href="/feed"]`).dblclick();
    await expectIndicatorVisible(page);
    await expect(page.locator(INDICATOR)).toHaveClass(/is-below-header/);
    // الضغطة الأولى بدأت التحديث فوراً (يُقفل الطلب), والثانية ألغت مؤقّت
    // الضغط المفرد: الجلب التالي هو نفسه المعلّق — لا طلب ثانٍ للضغطة الواحدة.
    const held = await page.evaluate(() => Boolean((window as unknown as {
      __aaniRefreshGate?: unknown;
    }).__aaniRefreshGate));
    expect(held, 'الضغط المزدوج: دورة واحدة معلّقة لا اثنتان').toBe(true);
    const requestsBeforeRelease = await refreshEvents(page);

    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    // الضغطة الثانية (المنتهية) لا تبدأ طلباً ثانياً بعد إلغاء المؤقّت.
    await page.waitForTimeout(600);
    const requestsAfterDblclick = await refreshEvents(page);
    expect(requestsAfterDblclick, 'الضغطة الثانية ألغت مؤقّت المفردة فلا طلب ثانٍ').toBe(requestsBeforeRelease);
    const after = await queryCounts(page);
    expect(after.posts ?? 0, 'الرئيسية أعادت جلب المنشورات').toBeGreaterThanOrEqual((before.posts ?? 0) + 1);
    // بعد اكتمال التحديث: #root تعود إلى أعلاها فعلياً ويظهر الشريط والقصص كاملين.
    await expect.poll(() => readRootScrollTop(page), { timeout: 5_000 }).toBe(0);
    await expect(page.locator(TOP_BAR)).toBeVisible();
    await expect(page.locator(STORY_STRIP)).toBeVisible();
    const feedStorage = await page.evaluate(
      key => window.sessionStorage.getItem(key),
      `aani:feed-scroll:${ACCOUNT_A_ID}`,
    );
    expect(Number(feedStorage ?? 0), 'موضع تمرير الرئيسية المحفوظ صُفّر').toBe(0);

    // ذاكرة المسار لا تعيد موضع الرئيسية السابق، وذاكرة الصفحات الأخرى باقية.
    await expectBottomNavVisible(page);
    await page.locator(`${BOTTOM_NAV} a[href="/profile"]`).click();
    const profileScreen = page.locator('.profile-screen');
    await expect(profileScreen).toBeVisible({ timeout: 30_000 });
    await expect(profileScreen.locator('h1').first()).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => window.scrollTo(0, 260));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 })
      .toBeGreaterThan(0);
    await expectBottomNavHidden(page);
    // الشريط السفلي يعود ظاهراً عند التمرير للأعلى (300 ← 240) والملف ما زال مُمرَّراً.
    await page.evaluate(() => window.scrollTo(0, 240));
    await expectBottomNavVisible(page);
    await page.locator(`${BOTTOM_NAV} a[href="/feed"]`).click();
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.scrollY), 'العودة إلى الرئيسية تبدأ من أعلاها ولا تستعيد الموضع القديم').toBe(0);
    await expectBottomNavVisible(page);
    await page.locator(`${BOTTOM_NAV} a[href="/profile"]`).click();
    await expect(profileScreen).toBeVisible({ timeout: 30_000 });
    // ذاكرة المسار تستعيد موضع الملف السابق عند العودة إليه (لا التحويل ولا
    // إبقاء تمرير الصفحة الرئيسية): ننتظر وصول الموضع المستعاد بدل فرض تمرير
    // جديد بعد إرجاعه، فلا يمحو الاختبار نفسه ذاكرة استعادة المسار التي يُثبتها.
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('الريلز: الضغط المزدوج يُظهر المؤشر أثناء التحديث', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/reels');
    await installRefreshGate(page);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    await holdRefresh(page);
    await page.locator(`${BOTTOM_NAV} a[href="/reels"]`).dblclick();
    await expectIndicatorVisible(page);
    // الهيدر ظاهر في الريلز (لم يُخفَ) فالمؤشر تحته، وبلا شريط قصص فمرجعه صف الهيدر.
    await expect(page.locator(INDICATOR)).toHaveClass(/is-below-header/);
    await expect(page.locator(STORY_STRIP)).toHaveCount(0);
    await expect.poll(
      async () => (await readIndicatorPosition(page))?.anchor ?? null,
      { timeout: 5_000 },
    ).toBe('header');
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(await refreshEvents(page), 'الضغط المزدوج طلب تحديثاً واحداً').toBe(1);
    expect(errors).toEqual([]);
  });

  test('الضغط المفرد على أيقونة الرئيسية أو الريلز ينفّذ التنقل المعتاد ولا يحدّث المحتوى', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 4 });
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);

    // مفرد من الرئيسية إلى الريلز: تنقل معتاد بلا تحديث.
    await page.locator(`${BOTTOM_NAV} a[href="/reels"]`).click();
    await expect(page.locator('.reels-container')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    expect(await refreshEvents(page), 'المفرد إلى الريلز لا يبدأ تحديثاً').toBe(0);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    // مفرد من الريلز إلى الرئيسية: تنقل معتاد بلا تحديث.
    await page.locator(`${BOTTOM_NAV} a[href="/feed"]`).click();
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    expect(await refreshEvents(page), 'المفرد إلى الرئيسية لا يبدأ تحديثاً').toBe(0);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    // مفرد على الأيقونة النشطة نفسها: لا تحديث.
    await page.locator(`${BOTTOM_NAV} a[href="/reels"]`).click();
    await expect(page.locator('.reels-container')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    await page.locator(`${BOTTOM_NAV} a[href="/reels"]`).click();
    await page.waitForTimeout(600);
    expect(await refreshEvents(page), 'المفرد على الريلز النشطة لا يبدأ تحديثاً').toBe(0);
    await expect(page.locator(INDICATOR)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('الضغط المزدوج على أيقونة من شاشة أخرى يحدّث محتواها مرة واحدة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/profile');
    const profileScreen = page.locator('.profile-screen');
    await expect(profileScreen).toBeVisible({ timeout: 30_000 });
    await expect(profileScreen.locator('h1').first()).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);

    // من الملف الشخصي: الضغط المزدوج على الرئيسية يفتحها ويحدّثها مرة واحدة.
    const beforeFeed = await queryCounts(page);
    await holdRefresh(page);
    await page.locator(`${BOTTOM_NAV} a[href="/feed"]`).dblclick();
    await expectIndicatorVisible(page);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    await expect(page.locator(TOP_BAR)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(STORY_STRIP)).toBeVisible({ timeout: 30_000 });
    expect(await refreshEvents(page), 'المزدوج من شاشة أخرى طلب تحديثاً واحداً').toBe(1);
    const afterFeed = await queryCounts(page);
    expect(afterFeed.posts ?? 0, 'الرئيسية أعادت جلب المنشورات من شاشة أخرى').toBeGreaterThanOrEqual((beforeFeed.posts ?? 0) + 1);
    expect(await page.evaluate(() => window.scrollY), 'الرئيسية في أعلاها').toBe(0);

    // ومن الرئيسية إلى الملف ثم المزدوج على الريلز: يفتحها ويحدّثها مرة واحدة.
    await page.locator(`${BOTTOM_NAV} a[href="/profile"]`).click();
    await expect(profileScreen).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    const beforeReels = await queryCounts(page);
    await holdRefresh(page);
    await page.locator(`${BOTTOM_NAV} a[href="/reels"]`).dblclick();
    await expectIndicatorVisible(page);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    await expect(page.locator('.reels-container')).toBeVisible({ timeout: 30_000 });
    expect(await refreshEvents(page), 'المزدوج على الريلز من شاشة أخرى طلب تحديثاً واحداً').toBe(2);
    const afterReels = await queryCounts(page);
    expect(afterReels.posts ?? 0, 'الريلز أعادت جلب المنشورات من شاشة أخرى').toBeGreaterThanOrEqual((beforeReels.posts ?? 0) + 1);
    expect(errors).toEqual([]);
  });

  test('مهلة الضغط المزدوج لا تتداخل بين أيقونتي الرئيسية والريلز', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed');
    await expect(page.locator(TOP_BAR)).toBeVisible();
    await installRefreshGate(page);

    // مفرد على الرئيسية ثم مفرد على الريلز داخل المهلة: تنقل معتاد بلا تحديث.
    await page.locator(`${BOTTOM_NAV} a[href="/feed"]`).click();
    await page.locator(`${BOTTOM_NAV} a[href="/reels"]`).click();
    await expect(page.locator('.reels-container')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    expect(await refreshEvents(page), 'الضغطتان المفردتان لا تتحولان إلى تحديث').toBe(0);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    // مفرد على الريلز ثم مفرد على الرئيسية داخل المهلة: تنقل معتاد بلا تحديث.
    await page.locator(`${BOTTOM_NAV} a[href="/reels"]`).click();
    await page.locator(`${BOTTOM_NAV} a[href="/feed"]`).click();
    await expect(page.locator(TOP_BAR)).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    expect(await refreshEvents(page), 'المفردتان المتعاقبتان لا تبدأ تحديثاً').toBe(0);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    // وبعد انقضاء المهلة، المزدوج على الرئيسية يعمل مرة واحدة.
    await holdRefresh(page);
    await page.locator(`${BOTTOM_NAV} a[href="/feed"]`).dblclick();
    await expectIndicatorVisible(page);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(await refreshEvents(page), 'المزدوج بعد انقضاء المهلة يطلب تحديثاً واحداً').toBe(1);
    expect(errors).toEqual([]);
  });

  test('الريلز: السحب عند أول ريل وعند ريل متقدم لا يحدّث المحتوى', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/reels?reels=1');
    const container = page.locator('.reels-container');
    await expect(container).toBeVisible({ timeout: 30_000 });
    await expect.poll(
      () => container.evaluate(element => element.children.length),
      { timeout: 20_000 },
    ).toBeGreaterThanOrEqual(2);
    await expect.poll(
      () => container.evaluate(element => element.scrollHeight > element.clientHeight),
      { timeout: 20_000 },
    ).toBe(true);
    await installRefreshGate(page);
    const eventsAfterLoad = await refreshEvents(page);

    // عند أول ريل (scrollTop = 0): السحب لا يبدأ تحديثاً ولا مؤشراً.
    await holdRefresh(page);
    const firstReel = await pullDown(page, '.reels-container', { fromY: 200, toY: 380 });
    test.skip(firstReel !== 'dispatched', `synthetic touch unavailable: ${firstReel}`);
    await page.waitForTimeout(300);
    expect(await refreshEvents(page), 'السحب عند أول ريل لا يبدأ تحديثاً').toBe(eventsAfterLoad);
    await expect(page.locator(INDICATOR)).toHaveCount(0);
    expect(await container.evaluate(element => element.scrollTop), 'موضع أول ريل كما هو').toBe(0);
    await releaseRefresh(page);

    // الانتقال إلى ريل متقدم: scrollTop > 0 فالسحب للأسفل تمرير طبيعي بلا تحديث.
    await container.evaluate((element) => {
      element.scrollTop = element.clientHeight;
    });
    await expect.poll(
      () => container.evaluate(element => element.scrollTop),
      { timeout: 10_000 },
    ).toBeGreaterThan(0);
    await holdRefresh(page);
    const advanced = await pullDown(page, '.reels-container', {
      fromY: 200,
      toY: 380,
      resetScroll: false,
    });
    test.skip(advanced !== 'dispatched', `synthetic touch unavailable: ${advanced}`);
    await page.waitForTimeout(300);
    expect(await refreshEvents(page), 'السحب عند ريل متقدم لا يبدأ تحديثاً').toBe(eventsAfterLoad);
    await expect(page.locator(INDICATOR)).toHaveCount(0);
    // التمرير الطبيعي لم يُعطَّل: الحاوية ما زالت قابلة للتمرير وموضعها لم يُصفَّر.
    expect(await container.evaluate(element => element.scrollTop), 'موضع الريل المتقدم باقٍ').toBeGreaterThan(0);
    await releaseRefresh(page);
    expect(errors).toEqual([]);
  });

  test('الرئيسية: الشريط العلوي مختفٍ + السحب من منتصف المنشورات لا يحدث المحتوى', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 14 });
    await expect(page.locator('.new-view .posts-list')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);
    const eventsAfterLoad = await refreshEvents(page);

    // الشريط العلوي مختفٍ فعلياً خارج نافذة العرض: السحب من منتصف المنشورات
    // تمرير طبيعي بلا تحديث، حتى لو كانت الصفحة مُمرَّرة بعيداً.
    await hideTopBarByScroll(page);
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await holdRefresh(page);
    const dispatched = await pullDown(page, '.new-view .post-card', { resetScroll: false, fromY: 300, toY: 460 });
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await page.waitForTimeout(300);
    expect(await refreshEvents(page), 'الشريط مختفٍ: السحب من منتصف Feed لا يبدأ تحديثاً').toBe(eventsAfterLoad);
    await expect(page.locator(INDICATOR)).toHaveCount(0);
    // التمرير الطبيعي محفوظ: الموضع لم يُصفَّر ولم يُمنع.
    expect(await page.evaluate(() => window.scrollY), 'موضع Feed منتصف المنشورات باقٍ').toBe(scrollBefore);
    expect(errors).toEqual([]);
  });

  test('الرئيسية: الشريط العلوي مختفٍ + السحب رجوعاً نحو منشور سابق لا يحدث المحتوى', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 14 });
    await expect(page.locator('.new-view .posts-list')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);
    const eventsAfterLoad = await refreshEvents(page);

    // تمرير أعمق: الشريط مختفٍ، والسحب للأسفل يعود نحو منشور سابق بلا تحديث.
    await hideTopBarByScroll(page, 220);
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await holdRefresh(page);
    const dispatched = await touchDrag(page, {
      targetSelector: '.new-view .post-card',
      from: { x: 180, y: 300 },
      to: { x: 180, y: 470 },
      steps: 6,
    });
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await page.waitForTimeout(300);
    expect(await refreshEvents(page), 'الشريط مختفٍ: الرجوع نحو منشور سابق لا يبدأ تحديثاً').toBe(eventsAfterLoad);
    await expect(page.locator(INDICATOR)).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY), 'موضع التمرير باقٍ').toBe(scrollBefore);
    expect(errors).toEqual([]);
  });

  test('الملف الشخصي: السحب من منتصف الملف لا يحدث المحتوى', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/profile');
    const screen = page.locator('.profile-screen');
    await expect(screen).toBeVisible({ timeout: 30_000 });
    await expect(screen.locator('h1').first()).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);
    const eventsAfterLoad = await refreshEvents(page);

    await page.evaluate(() => window.scrollTo(0, 250));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 })
      .toBeGreaterThan(0);
    await holdRefresh(page);
    const dispatched = await pullDown(page, '.profile-screen', { resetScroll: false });
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await page.waitForTimeout(300);
    expect(await refreshEvents(page), 'السحب من منتصف الملف لا يبدأ تحديثاً').toBe(eventsAfterLoad);
    await expect(page.locator(INDICATOR)).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY), 'موضع الملف الشخصي باقٍ').toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('الرئيسية: الشريط مختفٍ عند بداية اللمسة ثم يظهر أثناء السحب لا يحدث المحتوى', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 14 });
    await expect(page.locator('.new-view .posts-list')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);
    const eventsAfterLoad = await refreshEvents(page);

    // نبدأ اللمسة والشريط مختفٍ تماماً، ثم تعود الصفحة إلى الأعلى داخل الإيماءة
    // نفسها فيظهر الشريط قبل رفع الإصبع: الشرط يُفحص عند بداية اللمسة وحدها.
    await hideTopBarByScroll(page);
    const hiddenAtStart = await readTopBarGeometry(page);
    expect(hiddenAtStart, 'الشريط مختفٍ قبل بداية اللمسة').not.toBeNull();
    expect(hiddenAtStart!.bottom, 'الشريط خارج نافذة العرض عند بداية اللمسة').toBeLessThanOrEqual(0);
    await holdRefresh(page);
    const dispatched = await pullDown(page, '.new-view .post-card', {
      resetScroll: false,
      fromY: 300,
      toY: 470,
      scrollToTopAfterStart: true,
    });
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    expect(await page.evaluate(() => window.scrollY), 'الإيماءة انتهت والصفحة في أعلاها').toBe(0);
    const shownDuring = await readTopBarGeometry(page);
    expect(shownDuring, 'الشريط ظهر أثناء الإيماءة').not.toBeNull();
    expect(shownDuring!.bottom, 'جزء من الشريط صار داخل نافذة العرض').toBeGreaterThan(0);
    await page.waitForTimeout(300);
    expect(await refreshEvents(page), 'الشريط كان مختفياً عند البداية فلا تحديث').toBe(eventsAfterLoad);
    await expect(page.locator(INDICATOR)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('الرئيسية: الشريط ظاهر جزئياً + السحب من منتصف الشاشة يحدّث مرة واحدة ويعيد إلى الأعلى بدفعة جديدة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 14 });
    await expect(page.locator('.new-view .posts-list')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);
    const before = await queryCounts(page);

    // دفعة جديدة من المصدر: يجب أن تُطبَّق على المحتوى بعد اكتمال دورة التحديث.
    await page.evaluate((rows) => {
      (window as unknown as { __aaniFeedFixture?: unknown }).__aaniFeedFixture = rows;
    }, [feedRow(99)]);

    // الشريط ظاهر بجزء منه فقط، والصفحة مُمرَّرة أكثر من 2px.
    await showTopBarPartiallyByScroll(page);
    const geometry = await readTopBarGeometry(page);
    expect(geometry, 'الشريط العلوي مرسوم').not.toBeNull();
    expect(geometry!.top, 'أعلى الشريط خارج الشاشة').toBeLessThan(0);
    expect(geometry!.bottom, 'جزء من الشريط ظاهر داخل الشاشة').toBeGreaterThan(0);
    expect(geometry!.scrollY, 'الصفحة مُمرَّرة أكثر من 2px').toBeGreaterThan(2);

    await holdRefresh(page);
    const scrollBefore = await page.evaluate(() => window.scrollY);
    expect(scrollBefore, 'الصفحة بعيدة عن أعلاها قبل الإيماءة').toBeGreaterThan(2);
    const dispatched = await touchDrag(page, {
      targetSelector: '.new-view .post-card',
      from: { x: 180, y: 300 },
      to: { x: 180, y: 460 },
      steps: 6,
    });
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await expect.poll(() => refreshEvents(page), { timeout: 5_000 }).toBe(1);
    await expectIndicatorVisible(page);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(await refreshEvents(page), 'السحب مع ظهور جزئي للشريط طلب تحديثاً واحداً').toBe(1);

    // بعد اكتمال الجلب: المحتوى الجديد مطبّق، والعودة إلى أعلى الخلاصة والشريط
    // والقصص ظاهران، وموضع التمرير القديم لا يُستعاد.
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
    await expect(page.locator(TOP_BAR)).toBeVisible();
    await expect(page.locator(STORY_STRIP)).toBeVisible();
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 99$/ })).toBeVisible({ timeout: 15_000 });
    const after = await queryCounts(page);
    expect(after.posts ?? 0, 'الخلاصة أعادت الجلب من المصدر').toBeGreaterThan((before.posts ?? 0) + 1);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.scrollY), 'موضع التمرير القديم لم يُستعد').toBe(0);
    const feedStorage = await page.evaluate(
      key => window.sessionStorage.getItem(key),
      `aani:feed-scroll:${ACCOUNT_A_ID}`,
    );
    expect(Number(feedStorage ?? 0), 'ذاكرة موضع تمرير الخلاصة صُفّرت').toBe(0);
    expect(errors).toEqual([]);
  });

  test('السحب المائل من منطقة تحديث الهيدر يطلب تحديثاً واحداً فقط', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed');
    await installRefreshGate(page);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    // إيماءة مائلة من منطقة تحديث الهيدر: Δx كبير لكن Δy يكفي نصف المحور ⇒ تحديث واحد.
    await holdRefresh(page);
    const diagonal = await pullDown(page, TOP_BAR, {
      fromX: 40,
      toX: 160,
      fromY: 60,
      toY: 240,
    });
    test.skip(diagonal !== 'dispatched', `synthetic touch unavailable: ${diagonal}`);
    await expectIndicatorVisible(page);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(await refreshEvents(page), 'الإيماءة المائلة طلبت تحديثاً واحداً لا اثنين').toBe(1);
    expect(errors).toEqual([]);
  });

  test('البحث: السحب يعيد البحث نفسه بالمصطلح الحالي ويحفظ النتائج والسجل', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/search');
    await installRefreshGate(page);

    const input = page.locator(SEARCH_INPUT);
    await input.fill('account_a');
    const result = page.locator('.new-view a[href^="/profile/"]').first();
    await expect(result).toBeVisible({ timeout: 15_000 });
    const historyKey = `aani_search_history_${ACCOUNT_A_ID}`;
    const historyBefore = await page.evaluate(key => window.localStorage.getItem(key), historyKey);
    const before = await queryCounts(page);

    await holdRefresh(page);
    const dispatched = await pullDown(page, '.new-view');
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await expectIndicatorVisible(page);
    await expect(page.locator(INDICATOR)).toHaveClass(/is-below-header/);
    await expect(page.locator(STORY_STRIP)).toHaveCount(0);
    await expect.poll(
      async () => (await readIndicatorPosition(page))?.anchor ?? null,
      { timeout: 5_000 },
    ).toBe('header');
    const searchPosition = await readIndicatorPosition(page);
    expect(searchPosition!.header, 'صف الهيدر مرسوم في البحث').not.toBeNull();
    expect(
      searchPosition!.box.top - searchPosition!.header!.bottom,
      'المؤشر أسفل صف الهيدر بلا شريط قصص',
    ).toBeGreaterThanOrEqual(4);
    expect(
      searchPosition!.box.top - searchPosition!.header!.bottom,
      'المسافة البصرية 6px أسفل صف الهيدر',
    ).toBeLessThanOrEqual(8);
    // الحالة محفوظة أثناء التحديث: المصطلح كما هو (لا يُمسح ولا يتغير).
    await expect(input).toHaveValue('account_a');

    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(await refreshEvents(page)).toBe(1);
    const after = await queryCounts(page);
    expect(after.profiles ?? 0, 'البحث أعاد الاستعلام على الحسابات').toBeGreaterThanOrEqual((before.profiles ?? 0) + 1);
    await expect(input).toHaveValue('account_a');
    await expect(result).toBeVisible();
    const historyAfter = await page.evaluate(key => window.localStorage.getItem(key), historyKey);
    expect(historyAfter, 'سجل البحث كما هو').toBe(historyBefore);
    expect(errors).toEqual([]);
  });

  test('الملف الشخصي: السحب يعيد جلب البيانات والمنشورات ويُظهر المؤشر بلا هيدر', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/profile');
    await installRefreshGate(page);
    const screen = page.locator('.profile-screen');
    await expect(screen).toBeVisible({ timeout: 30_000 });
    await expect(screen.locator('h1').first()).toBeVisible({ timeout: 30_000 });
    // الهيدر لا يُعرض في الملف الشخصي أصلاً.
    await expect(page.locator(TOP_BAR)).toHaveCount(0);
    const before = await queryCounts(page);

    await holdRefresh(page);
    const dispatched = await pullDown(page, '.profile-screen');
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await expectIndicatorVisible(page);
    // بلا هيدر: المؤشر وحده قرب أعلى مساحة العرض لا تحته.
    await expect(page.locator(INDICATOR)).not.toHaveClass(/is-below-header/);
    await expect(page.locator(TOP_BAR)).toHaveCount(0);
    await expect(page.locator(INDICATOR)).toHaveAttribute('data-aani-refresh-anchor', 'top');
    // المؤشر أسفل شريط رأس الملف الثابت مباشرة: لا يغطي الشريط ولا أزراره ولا كتلة
    // الشعار واسم المستخدم، ولا يلامس الشريط السفلي ولا إيماءاته.
    const profilePosition = await readIndicatorPosition(page);
    expect(profilePosition, 'المؤشر وشريط الملف مرسومان').not.toBeNull();
    expect(profilePosition!.profileStrip, 'شريط رأس الملف مرسوم').not.toBeNull();
    const strip = profilePosition!.profileStrip!;
    expect(
      profilePosition!.box.top - strip.bottom,
      'المؤشر أسفل نهاية شريط رأس الملف مباشرة',
    ).toBeGreaterThanOrEqual(4);
    expect(
      profilePosition!.box.top - strip.bottom,
      'مسافة بصرية صغيرة 6px أسفل الشريط',
    ).toBeLessThanOrEqual(8);
    expect(
      rectsOverlap(profilePosition!.box, strip),
      'المؤشر لا يغطي شريط رأس الملف ولا أزراره',
    ).toBe(false);
    expect(profilePosition!.box.left, 'المؤشر داخل الشاشة أفقياً').toBeGreaterThanOrEqual(0);
    expect(profilePosition!.box.right, 'المؤشر داخل الشاشة أفقياً')
      .toBeLessThanOrEqual(profilePosition!.viewportWidth + 1);
    expect(profilePosition!.nav, 'الشريط السفلي مرسوم').not.toBeNull();
    expect(
      rectsOverlap(profilePosition!.box, profilePosition!.nav!),
      'المؤشر لا يلامس الشريط السفلي ولا إيماءاته',
    ).toBe(false);
    expect(profilePosition!.nav!.bottom, 'الشريط السفلي كما هو أسفل الشاشة')
      .toBeCloseTo(profilePosition!.viewportHeight, 0);
    // الشريط الداكن كاملاً باقٍ ظاهراً وبأزراره أثناء التحديث.
    await expect(page.locator(PROFILE_STRIP)).toBeVisible();
    await expect(page.locator('.profile-header-identity')).toBeVisible();
    await expect(page.locator('button[aria-label="المزيد من خيارات الملف الشخصي"]')).toBeVisible();

    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(await refreshEvents(page)).toBe(1);
    const after = await queryCounts(page);
    expect(after.profiles ?? 0, 'بيانات الملف الشخصي أُعيد جلبها').toBeGreaterThanOrEqual((before.profiles ?? 0) + 1);
    expect(after.posts ?? 0, 'منشورات الملف الشخصي أُعيد جلبها').toBeGreaterThanOrEqual((before.posts ?? 0) + 1);
    // الصفحة لم تُعد التهيئة ولم تُفتح نافذة تحرير.
    await expect(screen).toBeVisible();
    await expect(page.locator('.profile-edit-overlay')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('الهيدر المخفي يبقى مخفياً والمؤشر يظهر وحده قرب أعلى الشاشة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/reels');
    await installRefreshGate(page);

    await holdRefresh(page);
    await page.locator(`${BOTTOM_NAV} a[href="/reels"]`).dblclick();
    await expectIndicatorVisible(page);
    await expect(page.locator(INDICATOR)).toHaveClass(/is-below-header/);

    // المستخدم يُخفي الهيدر بإصبع للأعلى أثناء التحديث: المؤشر ينتقل وحده قرب
    // الأعلى، والهيدر يبقى مخفياً فلا تعيده دورة المؤشر.
    const dispatched = await swipeUp(page);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await expect(page.locator(TOP_BAR)).toHaveClass(/is-hidden/);
    await expect(page.locator(INDICATOR)).not.toHaveClass(/is-below-header/);
    await expect(page.locator(INDICATOR)).toHaveAttribute('data-aani-refresh-anchor', 'top');
    await expectIndicatorVisible(page);
    // الهيدر المخفي يخرج من الشاشة (حركة is-hidden مدتها 300ms) ولا يعود.
    await expectHiddenTopBar(page);
    const position = await page.evaluate(({ barSelector, indicatorSelector }) => {
      const bar = document.querySelector<HTMLElement>(barSelector);
      const indicator = document.querySelector<HTMLElement>(indicatorSelector);
      if (!bar || !indicator) return null;
      return {
        barHidden: bar.classList.contains('is-hidden'),
        indicatorTop: indicator.getBoundingClientRect().top,
      };
    }, { barSelector: TOP_BAR, indicatorSelector: INDICATOR });
    expect(position, 'الهيدر والمؤشر موجودان').not.toBeNull();
    expect(position!.barHidden, 'الهيدر المخفي لا يظهر بسبب المؤشر').toBe(true);
    expect(position!.indicatorTop, 'المؤشر قرب أعلى مساحة العرض').toBeLessThan(40);

    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    // وبعد انتهاء التحديث يبقى الهيدر مخفياً كما كان.
    await expect(page.locator(TOP_BAR)).toHaveClass(/is-hidden/);
    await expectHiddenTopBar(page);
    expect(errors).toEqual([]);
  });

  test('موضع المؤشر عند اختلاف ارتفاع الهيدر ومساحة الأمان', async ({ page }) => {
    const errors = collectPageErrors(page);
    const safeTopPx = 34;
    const tallerHeader = (headerSelector: string) => page.evaluate(({ selector, safeTop }) => {
      document.documentElement.style.setProperty('--aani-refresh-safe-top', safeTop);
      const header = document.querySelector<HTMLElement>(selector);
      if (header) header.style.paddingTop = '54px';
      window.scrollTo(0, 0);
    }, { selector: headerSelector, safeTop: `${safeTopPx}px` });

    // 1) الرئيسية: هيدر أعلى + مساحة أمان — الموضع يبقى أسفل نهاية شريط القصص.
    await openApp(page, '/feed');
    await installRefreshGate(page);
    await tallerHeader(TOP_HEADER);
    await holdRefresh(page);
    const feedPull = await pullDown(page, TOP_BAR);
    test.skip(feedPull !== 'dispatched', `synthetic touch unavailable: ${feedPull}`);
    await expectIndicatorVisible(page);
    await expect.poll(
      async () => (await readIndicatorPosition(page))?.anchor ?? null,
      { timeout: 5_000 },
    ).toBe('logo');
    const feed = await readIndicatorPosition(page);
    expect(feed!.stories, 'شريط القصص مرسوم').not.toBeNull();
    expect(feed!.header, 'صف الهيدر مرسوم').not.toBeNull();
    expect(feed!.logo, 'شعار Ani مرسوم').not.toBeNull();
    // الهيدر صار أعلى فعلاً، والشعار انتقل معه: المؤشر يتبعه لا رقمًا ثابتًا.
    expect(feed!.header!.bottom, 'الهيدر الأعلى أطول من المعتاد').toBeGreaterThan(90);
    expect(feed!.logo!.bottom, 'شعار Ani تحرّك مع الهيدر الأعلى').toBeGreaterThan(70);
    expect(feed!.box.top - feed!.logo!.bottom, 'المؤشر أسفل الشعار رغم الهيدر الأعلى').toBeGreaterThanOrEqual(3);
    expect(feed!.box.top - feed!.logo!.bottom, 'مسافة بصرية صغيرة أسفل الشعار').toBeLessThanOrEqual(9);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);

    // 2) البحث: بلا شريط قصص، هيدر أعلى + مساحة الأمان → المؤشر أسفل صف الهيدر.
    await page.evaluate(() => {
      window.history.pushState({}, '', '/search?auth=user');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const input = page.locator(SEARCH_INPUT);
    await expect(input).toBeVisible({ timeout: 15_000 });
    await tallerHeader(TOP_HEADER);
    await input.fill('account_a');
    await expect(page.locator('.new-view a[href^="/profile/"]').first()).toBeVisible({ timeout: 15_000 });
    await holdRefresh(page);
    const searchPull = await pullDown(page, '.new-view');
    test.skip(searchPull !== 'dispatched', `synthetic touch unavailable: ${searchPull}`);
    await expectIndicatorVisible(page);
    await expect.poll(
      async () => (await readIndicatorPosition(page))?.anchor ?? null,
      { timeout: 5_000 },
    ).toBe('header');
    const search = await readIndicatorPosition(page);
    expect(await page.locator(STORY_STRIP).count(), 'لا شريط قصص في البحث').toBe(0);
    expect(search!.header, 'صف الهيدر مرسوم في البحث').not.toBeNull();
    expect(search!.header!.bottom, 'الهيدر الأعلى أطول من المعتاد').toBeGreaterThan(90);
    expect(search!.box.top - search!.header!.bottom, 'المؤشر أسفل صف الهيدر').toBeGreaterThanOrEqual(4);
    expect(search!.box.top - search!.header!.bottom, 'المسافة البصرية 6px').toBeLessThanOrEqual(8);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);

    // 3) الريلز والهيدر مخفي: قرب الأعلى مع مساحة الأمان (34 + 12 = 46px).
    await page.evaluate(() => {
      window.history.pushState({}, '', '/reels?auth=user');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.locator('.reels-container')).toBeVisible({ timeout: 15_000 });
    await holdRefresh(page);
    await page.locator(`${BOTTOM_NAV} a[href="/reels"]`).dblclick();
    await expectIndicatorVisible(page);
    const swipe = await swipeUp(page);
    test.skip(swipe !== 'dispatched', `synthetic touch unavailable: ${swipe}`);
    await expect(page.locator(TOP_BAR)).toHaveClass(/is-hidden/);
    await expectHiddenTopBar(page);
    await expect(page.locator(INDICATOR)).toHaveAttribute('data-aani-refresh-anchor', 'top');
    const hiddenTop = await page.locator(INDICATOR).evaluate(element => element.getBoundingClientRect().top);
    expect(hiddenTop, 'قرب الأعلى مع مساحة أمان 34px').toBeGreaterThanOrEqual(safeTopPx + 10);
    expect(hiddenTop, 'قرب الأعلى مع مساحة أمان 34px').toBeLessThanOrEqual(safeTopPx + 14);
    await expect(page.locator(TOP_BAR)).toHaveClass(/is-hidden/);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);

    // 4) الملف الشخصي: بلا هيدر ولا شريط قصص، والمؤشر وحده قرب الأعلى.
    await page.evaluate(() => {
      window.history.pushState({}, '', '/profile?auth=user');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const screen = page.locator('.profile-screen');
    await expect(screen).toBeVisible({ timeout: 30_000 });
    await expect(screen.locator('h1').first()).toBeVisible({ timeout: 30_000 });
    await holdRefresh(page);
    const profilePull = await pullDown(page, '.profile-screen');
    test.skip(profilePull !== 'dispatched', `synthetic touch unavailable: ${profilePull}`);
    await expectIndicatorVisible(page);
    await expect(page.locator(INDICATOR)).toHaveAttribute('data-aani-refresh-anchor', 'top');
    expect(await page.locator(TOP_BAR).count(), 'لا هيدر في الملف الشخصي').toBe(0);
    // مع اختلاف مساحة الأمان أيضاً: المؤشر أسفل شريط رأس الملف مباشرة ولا يغطيه.
    const profilePosition = await readIndicatorPosition(page);
    expect(profilePosition, 'المؤشر وشريط الملف مرسومان').not.toBeNull();
    expect(profilePosition!.profileStrip, 'شريط رأس الملف مرسوم').not.toBeNull();
    const profileStrip = profilePosition!.profileStrip!;
    expect(
      profilePosition!.box.top - profileStrip.bottom,
      'المؤشر أسفل الشريط مباشرة مع اختلاف مساحة الأمان',
    ).toBeGreaterThanOrEqual(4);
    expect(
      profilePosition!.box.top - profileStrip.bottom,
      'المؤشر أسفل الشريط مباشرة مع اختلاف مساحة الأمان',
    ).toBeLessThanOrEqual(8);
    expect(
      rectsOverlap(profilePosition!.box, profileStrip),
      'المؤشر لا يغطي شريط رأس الملف مع اختلاف مساحة الأمان',
    ).toBe(false);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(errors).toEqual([]);
  });

  test('المؤشر طبقة مستقلة: القصص والمحتوى والشريط السفلي لا تتحرك', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed');
    await installRefreshGate(page);
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();

    const before = await readLayout(page);
    await holdRefresh(page);
    const dispatched = await pullDown(page, TOP_BAR);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await expectIndicatorVisible(page);
    const during = await readLayout(page);

    expect(during.scrollY, 'لا تمرير للصفحة بسبب المؤشر').toBe(0);
    expect(during.frameHeight, 'الإطار لا يتغير').toBe(before.frameHeight);
    expect(during.mainHeight, 'المحتوى لا يتحرك بسبب المؤشر').toBe(before.mainHeight);
    expect(during.mainScrollHeight, 'لا ارتفاع يُضاف في التدفق').toBe(before.mainScrollHeight);
    expect(during.documentScrollHeight, 'لا ارتفاع يُضاف للصفحة').toBe(before.documentScrollHeight);
    expect(during.topBar).toEqual(before.topBar);
    expect(during.storiesSlot).toEqual(before.storiesSlot);
    expect(during.storiesStrip, 'ارتفاع شريط القصص وموضعه لا يتغيران').toEqual(before.storiesStrip);
    expect(during.firstContent, 'موضع المحتوى (المنشورات) لا يتغير').toEqual(before.firstContent);
    expect(during.bottomNav).toEqual(before.bottomNav);
    // الشريط السفلي ما زال ظاهراً وقابلاً للنقر أثناء المؤشر.
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();

    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    const after = await readLayout(page);
    expect(after.mainHeight).toBe(before.mainHeight);
    expect(after.documentScrollHeight).toBe(before.documentScrollHeight);
    expect(after.bottomNav).toEqual(before.bottomNav);
    expect(errors).toEqual([]);
  });

  test('لا تحديث بالسحب الأفقي ولا باللمس على زر أو حقل', async ({ page }) => {
    // زر الإضافة في الهيدر زر تفاعلي (إجراؤه افتتاح قائمة النشر) — اللمس عليه
    // لا يبدأ سحب تحديث، والتمرير من منطقة المحتوى هو الذي يبدأ التحديث.
    const errors = collectPageErrors(page);
    await openApp(page, '/feed');
    await installRefreshGate(page);
    const eventsAfterLoad = await refreshEvents(page);

    // سحب أفقي في الشريط العلوي: Δy ≥ 72 لكن المحور أفقي (Δx=280) ⇒ لا تحديث.
    const horizontal = await pullDown(page, TOP_BAR, { fromX: 40, toX: 320, fromY: 140, toY: 250 });
    test.skip(horizontal !== 'dispatched', `synthetic touch unavailable: ${horizontal}`);
    await page.waitForTimeout(400);
    expect(await refreshEvents(page), 'السحب الأفقي لا يبدأ تحديثاً').toBe(eventsAfterLoad);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    // السحب يبدأ من زر في الهيدر (زر الإضافة): لا تحديث.
    const fromButton = await pullDown(page, '.unified-add-button', { fromX: 100, fromY: 36, toY: 190 });
    test.skip(fromButton !== 'dispatched', `synthetic touch unavailable: ${fromButton}`);
    await page.waitForTimeout(400);
    expect(await refreshEvents(page), 'اللمس على زر لا يبدأ تحديثاً').toBe(eventsAfterLoad);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    // وفي البحث: اللمس داخل حقل الكتابة لا يبدأ تحديثاً (والحقل حيّ كما هو).
    await page.evaluate(() => {
      window.history.pushState({}, '', '/search?auth=user');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const input = page.locator(SEARCH_INPUT);
    await expect(input).toBeVisible({ timeout: 15_000 });
    const fromField = await pullDown(page, SEARCH_INPUT, { fromY: 60, toY: 210 });
    test.skip(fromField !== 'dispatched', `synthetic touch unavailable: ${fromField}`);
    await page.waitForTimeout(400);
    expect(await refreshEvents(page), 'اللمس داخل الحقل لا يبدأ تحديثاً').toBe(eventsAfterLoad);
    await expect(page.locator(INDICATOR)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('المؤشر يختفي بعد نجاح التحديث وبعد فشله ولا يبقى معلقاً', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/search');
    await installRefreshGate(page);
    const input = page.locator(SEARCH_INPUT);
    await input.fill('account_a');
    await expect(page.locator('.new-view a[href^="/profile/"]').first()).toBeVisible({ timeout: 15_000 });

    // فشل جلب البحث: المؤشر يظهر مع الجلب ثم يختفي بعد فشله (لا يبقى معلقاً).
    await setNextQueryFailure(page, 'profiles');
    await holdRefresh(page);
    const failedPull = await pullDown(page, '.new-view');
    test.skip(failedPull !== 'dispatched', `synthetic touch unavailable: ${failedPull}`);
    await expectIndicatorVisible(page);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    await expect(page.locator('.status-box')).toContainText('تعذر تحميل الحسابات', { timeout: 15_000 });

    // وبعد الفشل يعمل السحب من جديد ويُخفي المؤشر بعد نجاحه.
    const before = await queryCounts(page);
    await holdRefresh(page);
    const secondPull = await pullDown(page, '.new-view');
    test.skip(secondPull !== 'dispatched', `synthetic touch unavailable: ${secondPull}`);
    await expectIndicatorVisible(page);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    const after = await queryCounts(page);
    expect(after.profiles ?? 0, 'البحث أُعيد بعد الفشل').toBeGreaterThanOrEqual((before.profiles ?? 0) + 1);
    await expect(input).toHaveValue('account_a');

    // وفشل دورة التحديث نفسه (وعد waitUntil مرفوض): المؤشر يختفي أيضاً.
    await page.evaluate(() => {
      window.history.pushState({}, '', '/feed?auth=user');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.locator('.new-view')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(TOP_BAR)).toBeVisible({ timeout: 15_000 });
    await holdRefresh(page, { reject: true });
    const rejected = await pullDown(page, TOP_BAR);
    test.skip(rejected !== 'dispatched', `synthetic touch unavailable: ${rejected}`);
    await expectIndicatorVisible(page);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    // طلب لاحق بعد الفشل لا يبقى محبوساً بالطلب الفاشل.
    await holdRefresh(page);
    const afterFailure = await pullDown(page, TOP_BAR);
    test.skip(afterFailure !== 'dispatched', `synthetic touch unavailable: ${afterFailure}`);
    await expectIndicatorVisible(page);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(errors).toEqual([]);
  });

  test('لا تبقى دوائر تحميل قديمة في المسارات المشمولة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed');
    await installRefreshGate(page);
    for (const route of ['/feed', '/search', '/profile', '/reels']) {
      await page.evaluate((path) => {
        window.history.pushState({}, '', `${path}?auth=user`);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }, route);
      await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
      await expect(page.locator(OLD_INDICATORS), `${route}: لا دائرة قديمة`).toHaveCount(0);
      await expect(page.locator(INDICATOR), `${route}: لا مؤشر بلا تحديث`).toHaveCount(0);
      if (route === '/feed') {
        // الرئيسية: عنصر التحديث الوردي الدائري (Loader2) أُزيل من الصفحة.
        await expect(page.locator('.new-view .animate-spin')).toHaveCount(0);
        await expect(page.locator('.new-view .text-pink-400')).toHaveCount(0);
      }
    }
    expect(errors).toEqual([]);
  });

  test('الريلز: هيكل التحميل (Skeleton) يطابق هندسة الريل الحقيقية في مواضعها وأحجامها', async ({ page }) => {
    const errors = collectPageErrors(page);
    // أزرار الريل الحقيقية: خمس مجموعات .reel-sidebar-button (إعجاب وتعليقات
    // وإعادة نشر ومشاركة وحفظ) بدل أزرارها الداخلية.
    const REAL_ACTION_BUTTONS = '.reel-actions-float > .reel-sidebar-button';
    // تأخير جلب posts يُبقي الهيكل ظاهراً بعد انتهاء شاشة الترحيب حتى يُقاس.
    await page.addInitScript(() => {
      window.localStorage.clear();
      window.sessionStorage.clear();
      (window as unknown as { __aaniPostsDelayMs?: number }).__aaniPostsDelayMs = 8000;
    });
    await page.goto('/reels?reels=1&auth=user', { waitUntil: 'domcontentloaded' });
    await waitForWelcomeToPass(page);
    await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });

    // 1) أثناء التحميل: الهيكل مرسوم في المواضع نفسها التي ستظهر فيها العناصر الحقيقية.
    const skeleton = page.locator('.reels-container [role="status"][aria-label="جارٍ تحميل الريلز"] .reel-slide');
    await expect(skeleton).toHaveCount(1, { timeout: 15_000 });
    const skeletonBoxes = await page.evaluate(() => {
      const slide = document.querySelector<HTMLElement>(
        '.reels-container [role="status"][aria-label="جارٍ تحميل الريلز"] .reel-slide',
      );
      if (!slide) return null;
      const rectOf = (element: Element | null) => {
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height };
      };
      const actions = slide.querySelector<HTMLElement>('.reel-actions-float');
      const accountRow = slide.querySelector<HTMLElement>('.reel-account-row');
      return {
        slide: rectOf(slide),
        topBar: rectOf(slide.querySelector('.reel-top-bar')),
        topButton: rectOf(slide.querySelector('.reel-top-bar .reel-top-button, .reel-top-bar .skeleton-box')),
        actions: rectOf(actions),
        actionItems: Array.from(actions?.querySelectorAll('.reel-sidebar-button') ?? []).map(item => rectOf(item)),
        accountRow: rectOf(accountRow),
        avatar: rectOf(accountRow?.querySelector('.reel-avatar-frame') ?? null),
        nameRow: rectOf(accountRow?.querySelector('.user-identity-name-row') ?? null),
        name: rectOf(accountRow?.querySelector('.user-identity-name-row .user-identity-name') ?? null),
        badge: rectOf(accountRow?.querySelector('.user-identity-name-row .user-identity-badge') ?? null),
        badgeMark: rectOf(accountRow?.querySelector('.user-identity-name-row .user-identity-badge .skeleton-box') ?? null),
        username: rectOf(accountRow?.querySelector('.user-identity-meta .user-identity-username') ?? null),
        flowPanel: rectOf(slide.querySelector('.reel-flow-panel')),
        caption: rectOf(slide.querySelector('.reel-caption-row .reel-caption-preview')),
        timeline: rectOf(slide.querySelector('.absolute.inset-x-0.bottom-0.z-40')),
      };
    });
    test.skip(!skeletonBoxes, 'الهيكل غير مرسوم');
    expect(skeletonBoxes!.topBar, 'صف الأزرار العلوي في الهيكل').not.toBeNull();
    expect(skeletonBoxes!.topButton, 'زر علوي في الهيكل').not.toBeNull();
    expect(skeletonBoxes!.actions, 'عمود الأزرار العائمة في الهيكل').not.toBeNull();
    expect(skeletonBoxes!.actionItems.length, 'أزرار التفاعل الخمسة في الهيكل').toBe(5);
    expect(skeletonBoxes!.avatar, 'صورة الحساب في الهيكل').not.toBeNull();
    expect(skeletonBoxes!.flowPanel, 'لوحة الوصف في الهيكل').not.toBeNull();
    expect(skeletonBoxes!.caption, 'سطر الوصف في الهيكل').not.toBeNull();

    // 1-ب) صف الحساب في الهيكل: بنية PostHeaderIdentity نفسها — صورة الحساب ثم
    // صف الاسم وبجواره شارة التوثيق، ثم اسم المستخدم أسفله داخل هوية الحساب.
    const skeletonAccount = await page.evaluate(() => {
      const row = document.querySelector<HTMLElement>(
        '.reels-container [role="status"][aria-label="جارٍ تحميل الريلز"] .reel-account-row',
      );
      if (!row) return null;
      const nameRow = row.querySelector<HTMLElement>('.user-identity-name-row');
      const nameBox = nameRow?.querySelector<HTMLElement>('.user-identity-name') ?? null;
      const badge = nameRow?.querySelector<HTMLElement>('.user-identity-badge') ?? null;
      const meta = row.querySelector<HTMLElement>('.user-identity-meta');
      const username = meta?.querySelector<HTMLElement>('.user-identity-username') ?? null;
      return {
        avatar: Boolean(row.querySelector('.reel-avatar-frame')),
        name: Boolean(nameBox),
        badge: Boolean(badge),
        badgeInsideNameRow: Boolean(nameRow && badge && nameRow.contains(badge)),
        badgeNextToName: Boolean(nameBox && badge && nameBox.nextElementSibling === badge),
        username: Boolean(username),
        usernameInsideMeta: Boolean(meta && username && username.parentElement === meta),
        usernameAfterNameRow: Boolean(nameRow && username && nameRow.nextElementSibling === username),
      };
    });
    expect(skeletonAccount, 'صف الحساب مرسوم في الهيكل').not.toBeNull();
    expect(skeletonAccount!.avatar, 'هيكل صورة الحساب في صف الحساب').toBe(true);
    expect(skeletonAccount!.name, 'هيكل اسم الحساب في صف الحساب').toBe(true);
    expect(skeletonAccount!.badge, 'هيكل شارة التوثيق في صف الحساب').toBe(true);
    expect(skeletonAccount!.badgeInsideNameRow, 'شارة التوثيق داخل صف الاسم').toBe(true);
    expect(skeletonAccount!.badgeNextToName, 'شارة التوثيق ملاصقة للاسم بعده مباشرة').toBe(true);
    expect(skeletonAccount!.username, 'هيكل اسم المستخدم في صف الحساب').toBe(true);
    expect(skeletonAccount!.usernameInsideMeta, 'اسم المستخدم داخل هوية الحساب').toBe(true);
    expect(skeletonAccount!.usernameAfterNameRow, 'اسم المستخدم بعد صف الاسم في الهوية').toBe(true);
    // موضع الشارة كما في UserIdentity: بعد الاسم بفاصل 4px وفي منتصف ارتفاع سطره.
    expect(
      Math.abs((skeletonBoxes!.name!.left - skeletonBoxes!.badge!.right) - 4),
      'شارة التوثيق بعد الاسم بفاصل 4px',
    ).toBeLessThanOrEqual(1.5);
    expect(
      Math.abs(
        ((skeletonBoxes!.badge!.top + skeletonBoxes!.badge!.bottom) / 2)
        - ((skeletonBoxes!.name!.top + skeletonBoxes!.name!.bottom) / 2),
      ),
      'شارة التوثيق في منتصف ارتفاع سطر الاسم',
    ).toBeLessThanOrEqual(1.5);
    expect(skeletonBoxes!.badgeMark, 'دائرة شارة التوثيق مرسومة').not.toBeNull();
    expect(skeletonBoxes!.badgeMark!.width, 'حجم الشارة بحجم شارة VerifiedBadge (1.05em من 15px)').toBeGreaterThan(12);
    expect(skeletonBoxes!.badgeMark!.width, 'حجم الشارة بحجم شارة VerifiedBadge (1.05em من 15px)').toBeLessThanOrEqual(20);
    // اسم المستخدم أسفل صف الاسم داخل صف الحساب.
    expect(skeletonBoxes!.username!.top, 'اسم المستخدم أسفل صف الاسم').toBeGreaterThanOrEqual(skeletonBoxes!.nameRow!.bottom - 1);
    expect(skeletonBoxes!.username!.right, 'اسم المستخدم داخل صف الحساب أفقياً')
      .toBeLessThanOrEqual(skeletonBoxes!.accountRow!.right + 1);
    expect(skeletonBoxes!.username!.left, 'اسم المستخدم داخل صف الحساب أفقياً')
      .toBeGreaterThanOrEqual(skeletonBoxes!.accountRow!.left - 1);

    // 2) بعد وصول المحتوى: الريل الحقيقي في المواضع نفسها.
    await expect(skeleton, 'انتهى التحميل وحلّ الريل الحقيقي').toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator('.reels-container .reel-slide').first()).toBeVisible({ timeout: 30_000 });
    // الشريحة الحقيقية الأولى وحدها (الصفحة تركّب عدة شرائح دفعة واحدة).
    const realActions = page.locator('.reels-container .reel-slide:has(.reel-actions-float)').first()
      .locator(REAL_ACTION_BUTTONS);
    await expect.poll(
      () => realActions.count(),
      { timeout: 30_000 },
    ).toBe(5);
    const realBoxes = await page.evaluate((buttonSelector) => {
      const slides = Array.from(document.querySelectorAll<HTMLElement>('.reels-container .reel-slide'));
      const slide = slides.find(element => element.querySelector('.reel-actions-float'));
      if (!slide) return null;
      const rectOf = (element: Element | null) => {
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height };
      };
      const actions = slide.querySelector<HTMLElement>('.reel-actions-float');
      return {
        slide: rectOf(slide),
        topBar: rectOf(slide.querySelector('.reel-top-bar')),
        topButton: rectOf(slide.querySelector('.reel-top-bar .reel-top-button')),
        actions: rectOf(actions),
        // كل مجموعة تفاعل حقيقية (.reel-sidebar-button) لموضعها وحجمها.
        actionItems: Array.from(slide.querySelectorAll(buttonSelector)).map(item => rectOf(item)),
        accountRow: rectOf(slide.querySelector('.reel-account-row')),
        avatar: rectOf(slide.querySelector('.reel-avatar-frame')),
        nameRow: rectOf(slide.querySelector('.user-identity-name-row')),
        name: rectOf(slide.querySelector('.user-identity-name-row .user-identity-name')),
        username: rectOf(slide.querySelector('.user-identity-meta .user-identity-username')),
        flowPanel: rectOf(slide.querySelector('.reel-flow-panel')),
        caption: rectOf(slide.querySelector('.reel-caption-row .reel-caption-preview')),
        timeline: rectOf(slide.querySelector('.feed-video-timeline')),
      };
    }, REAL_ACTION_BUTTONS);
    expect(realBoxes, 'الريل الحقيقي مرسوم').not.toBeNull();
    expect(realBoxes!.actionItems.length, 'أزرار التفاعل الحقيقية الخمسة').toBe(5);

    const close = (a: number, b: number, tolerance = 2) => Math.abs(a - b) <= tolerance;
    const box = (value: { top: number; bottom: number; height: number; width: number } | null) =>
      value ? `t=${value.top.toFixed(1)} b=${value.bottom.toFixed(1)} h=${value.height.toFixed(1)} w=${value.width.toFixed(1)}` : 'null';
    const diagnostics = [
      `avatar sk[${box(skeletonBoxes!.avatar)}] real[${box(realBoxes!.avatar)}]`,
      `row sk[${box(skeletonBoxes!.accountRow)}] real[${box(realBoxes!.accountRow)}]`,
      `flow sk[${box(skeletonBoxes!.flowPanel)}] real[${box(realBoxes!.flowPanel)}]`,
      `nameRow sk[${box(skeletonBoxes!.nameRow)}] real[${box(realBoxes!.nameRow)}]`,
      `name sk[${box(skeletonBoxes!.name)}] real[${box(realBoxes!.name)}]`,
      `username sk[${box(skeletonBoxes!.username)}] real[${box(realBoxes!.username)}]`,
      `badge sk[${box(skeletonBoxes!.badge)}]`,
      `caption sk[${box(skeletonBoxes!.caption)}] real[${box(realBoxes!.caption)}]`,
    ].join(' | ');
    expect(close(skeletonBoxes!.slide.top, realBoxes!.slide.top), 'علو الشريحة').toBe(true);
    expect(close(skeletonBoxes!.slide.height, realBoxes!.slide.height), 'ارتفاع الشريحة').toBe(true);
    expect(close(skeletonBoxes!.actions.right, realBoxes!.actions!.right), 'حافة عمود الأزرار اليمنى').toBe(true);
    expect(close(skeletonBoxes!.actions.bottom, realBoxes!.actions!.bottom), 'أسفل عمود الأزرار').toBe(true);
    expect(close(skeletonBoxes!.actions.width, realBoxes!.actions!.width), 'عرض عمود الأزرار').toBe(true);
    for (let index = 0; index < 5; index += 1) {
      const sk = skeletonBoxes!.actionItems[index];
      const real = realBoxes!.actionItems[index];
      expect(close(sk.top, real.top), `موضع الزر ${index + 1} الرأسي`).toBe(true);
      expect(close(sk.bottom, real.bottom), `حد الزر ${index + 1} السفلي`).toBe(true);
      expect(close(sk.left, real.left), `حافة الزر ${index + 1} اليسرى`).toBe(true);
    }
    expect(close(skeletonBoxes!.avatar.width, realBoxes!.avatar!.width), 'عرض صورة الحساب').toBe(true);
    expect(close(skeletonBoxes!.avatar.height, realBoxes!.avatar!.height), 'ارتفاع صورة الحساب').toBe(true);
    expect(close(skeletonBoxes!.avatar.top, realBoxes!.avatar!.top), `موضع صورة الحساب — ${diagnostics}`).toBe(true);
    expect(close(skeletonBoxes!.accountRow.width, realBoxes!.accountRow!.width), 'عرض صف الحساب').toBe(true);
    expect(close(skeletonBoxes!.nameRow!.top, realBoxes!.nameRow!.top), `بداية صف الاسم في موضعها — ${diagnostics}`).toBe(true);
    expect(close(skeletonBoxes!.name!.top, realBoxes!.name!.top), `موضع الاسم الرأسي — ${diagnostics}`).toBe(true);
    expect(close(skeletonBoxes!.username!.top, realBoxes!.username!.top), `موضع اسم المستخدم الرأسي — ${diagnostics}`).toBe(true);
    expect(close(skeletonBoxes!.flowPanel.top, realBoxes!.flowPanel!.top), 'موضع لوحة الوصف').toBe(true);
    expect(close(skeletonBoxes!.flowPanel.height, realBoxes!.flowPanel!.height), `ارتفاع لوحة الوصف — ${diagnostics}`).toBe(true);
    expect(close(skeletonBoxes!.caption!.top, realBoxes!.caption!.top), 'موضع سطر الوصف').toBe(true);
    expect(close(skeletonBoxes!.topBar.top, realBoxes!.topBar!.top), 'موضع الشريط العلوي').toBe(true);
    expect(close(skeletonBoxes!.topBar.left, realBoxes!.topBar!.left), 'حافة الشريط العلوي').toBe(true);
    expect(close(skeletonBoxes!.topBar.right, realBoxes!.topBar!.right), 'الحافة الأخرى للشريط العلوي').toBe(true);
    expect(close(skeletonBoxes!.topButton.width, realBoxes!.topButton!.width), 'حجم الزر العلوي').toBe(true);
    expect(close(skeletonBoxes!.topButton.height, realBoxes!.topButton!.height), 'ارتفاع الزر العلوي').toBe(true);
    expect(skeletonBoxes!.timeline, 'شريط تقدم الفيديو في الهيكل').not.toBeNull();
    expect(close(skeletonBoxes!.timeline!.bottom, skeletonBoxes!.flowPanel!.top, 1), 'شريط التقدم أسفل مساحة الوسيط').toBe(true);
    expect(close(skeletonBoxes!.timeline!.height, 3, 0.5), 'سماكة شريط التقدم 3px').toBe(true);
    expect(close(skeletonBoxes!.timeline!.left, skeletonBoxes!.slide.left, 1), 'شريط التقدم بعرض الشريحة').toBe(true);
    if (realBoxes!.timeline) {
      expect(close(skeletonBoxes!.timeline!.top, realBoxes!.timeline.top), 'موضع شريط التقدم').toBe(true);
      expect(close(skeletonBoxes!.timeline!.height, realBoxes!.timeline.height), 'سماكة شريط التقدم').toBe(true);
    }
    expect(errors).toEqual([]);
  });

  test('الرئيسية: الشريط ظاهر بالكامل + السحب من أي مساحة غير تفاعلية يحدّث مرة واحدة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 4 });
    await expect(page.locator('.new-view .posts-list')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);
    const eventsAfterLoad = await refreshEvents(page);

    // السحب للتحديث من أي مساحة غير تفاعلية على الشاشة عندما يكون الشريط
    // العلوي ظاهراً بالكامل: منتصف المحتوى، يميناً، يساراً، فوق منشور، على
    // المساحة الفارغة، وعلى خلفية الشريط العلوي نفسه. المستثنى فقط الأزرار
    // والروابط والحقول والحوارات والقصص.
    const feedTargets: Array<{ name: string; selector: string; from: { x: number; y: number }; to: { x: number; y: number } }> = [
      { name: 'منتصف الشاشة', selector: '.new-view', from: { x: 180, y: 300 }, to: { x: 180, y: 440 } },
      { name: 'يمين الشاشة', selector: '.new-view', from: { x: 330, y: 300 }, to: { x: 330, y: 440 } },
      { name: 'يسار الشاشة', selector: '.new-view', from: { x: 20, y: 300 }, to: { x: 20, y: 440 } },
      { name: 'فوق منشور', selector: '.new-view .post-card', from: { x: 180, y: 320 }, to: { x: 180, y: 460 } },
      { name: 'المساحة الفارغة', selector: '.new-view', from: { x: 180, y: 560 }, to: { x: 180, y: 700 } },
      { name: 'خلفية الشريط العلوي', selector: TOP_BAR, from: { x: 180, y: 30 }, to: { x: 180, y: 190 } },
    ];
    for (const target of feedTargets) {
      // القائمة عادت بعد انتهاء التحديث السابق (كانت حالة تحميل أثناء الجلب).
      await expect(page.locator('.new-view .posts-list')).toBeVisible({ timeout: 15_000 });
      await page.evaluate(() => window.scrollTo(0, 0));
      const bar = await readTopBarGeometry(page);
      expect(bar, `${target.name}: الشريط العلوي مرسوم`).not.toBeNull();
      expect(bar!.top, `${target.name}: الشريط ظاهر بالكامل من الأعلى`).toBeGreaterThanOrEqual(-1);
      expect(bar!.bottom, `${target.name}: الشريط ظاهر بالكامل داخل الشاشة`).toBeGreaterThan(0);
      expect(bar!.bottom, `${target.name}: الشريط كامل داخل الشاشة`).toBeLessThanOrEqual(bar!.viewportHeight + 1);
      await holdRefresh(page);
      const result = await touchDrag(page, {
        targetSelector: target.selector,
        from: target.from,
        to: target.to,
        steps: 6,
      });
      test.skip(result !== 'dispatched', `synthetic touch unavailable: ${result}`);
      await expect.poll(
        () => page.evaluate(() => (window as unknown as { __aaniRefreshEvents?: number }).__aaniRefreshEvents ?? 0),
        { timeout: 5_000 },
      ).toBe(eventsAfterLoad + feedTargets.indexOf(target) + 1);
      await releaseRefresh(page);
      await expectIndicatorHidden(page);
      expect(await page.evaluate(() => window.scrollY), `${target.name}: لا تمرير بسبب الإيماءة`).toBe(0);
    }
    expect(errors).toEqual([]);
  });

  test('تعطيل التفاعل: السحب القصير والافقي لا يحدّث والأزرار والروابط تعمل بلمسة واحدة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 4 });
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);
    const eventsAfterLoad = await refreshEvents(page);

    // سحب قصير (أقل من عتبة 72px): لا تحديث.
    await holdRefresh(page);
    const short = await touchDrag(page, {
      targetSelector: '.new-view',
      from: { x: 180, y: 300 },
      to: { x: 180, y: 340 },
      steps: 4,
    });
    test.skip(short !== 'dispatched', `synthetic touch unavailable: ${short}`);
    await page.waitForTimeout(300);
    expect(await refreshEvents(page), 'السحب القصير لا يبدأ تحديثاً').toBe(eventsAfterLoad);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    // سحب أفقي (Δx كبير، Δy أقل من 0.55 من المحور): لا تحديث.
    await holdRefresh(page);
    const horizontal = await touchDrag(page, {
      targetSelector: '.new-view',
      from: { x: 20, y: 300 },
      to: { x: 300, y: 380 },
      steps: 6,
    });
    test.skip(horizontal !== 'dispatched', `synthetic touch unavailable: ${horizontal}`);
    await page.waitForTimeout(300);
    expect(await refreshEvents(page), 'السحب الأفقي لا يبدأ تحديثاً').toBe(eventsAfterLoad);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    // عنصر تفاعلي: رابط/زر داخل المحتوى يبقى يعمل بلمسة واحدة (ولا يتحول لسحب تحديث).
    const likeButton = page.locator('.post-card button[aria-label="إعجاب"], .post-card button[aria-label="إلغاء الإعجاب"]').first();
    await expect(likeButton).toBeVisible({ timeout: 15_000 });
    await likeButton.click();
    await expect(page.locator(INDICATOR)).toHaveCount(0);
    expect(await refreshEvents(page), 'الضغط على زر لا يبدأ تحديثاً').toBe(eventsAfterLoad);

    // رابط داخل المنشور: السحب الذي يبدأ منه لا يبدأ تحديثاً (منطقة تفاعلية مستثناة).
    const profileLink = page.locator('.post-card a[href^="/profile/"]').first();
    await expect(profileLink).toBeVisible({ timeout: 15_000 });
    await holdRefresh(page);
    const fromLink = await touchDrag(page, {
      targetSelector: '.post-card a[href^="/profile/"]',
      from: { x: 180, y: 300 },
      to: { x: 180, y: 460 },
      steps: 6,
    });
    test.skip(fromLink !== 'dispatched', `synthetic touch unavailable: ${fromLink}`);
    await page.waitForTimeout(300);
    expect(await refreshEvents(page), 'اللمس على رابط لا يبدأ تحديثاً').toBe(eventsAfterLoad);
    await expect(page.locator(INDICATOR)).toHaveCount(0);
    await releaseRefresh(page);
    expect(errors).toEqual([]);
  });

  test('الرئيسية: النقر المزدوج على الأيقونة يعيد #root إلى أعلى الصفحة فوراً قبل انتهاء التحديث ويظهر الهيدر والقصص كاملين', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 20 });
    await expect(page.locator('.new-view .posts-list')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    // تمرير #root الفعلي إلى موضع عميق يُخرج الهيدر وشريط القصص من الشاشة.
    await scrollRootTo(page, 900);
    await expect.poll(() => readRootScrollTop(page), { timeout: 5_000 }).toBeGreaterThan(600);
    // الرجوع بضعة بكسلات يُظهر الشريط السفلي ليبقى قابلاً للنقر، والهيدر ما زال مخفياً.
    await scrollRootTo(page, 850);
    await expectBottomNavVisible(page);
    await expect.poll(
      () => page.locator(TOP_BAR).evaluate(bar => bar.getBoundingClientRect().bottom),
      { timeout: 5_000 },
    ).toBeLessThanOrEqual(0);
    await expect.poll(
      () => page.locator(STORY_STRIP).evaluate(strip => strip.getBoundingClientRect().bottom),
      { timeout: 5_000 },
    ).toBeLessThanOrEqual(0);

    await holdRefresh(page);
    await page.locator(`${BOTTOM_NAV} a[href="/feed"]`).dblclick();
    // فوراً وقبل تحرير طلب التحديث المعلّق: #root عادت إلى أعلى حاويتها الفعلية.
    expect(await readRootScrollTop(page), '#root عند أعلى الصفحة فور النقر المزدوج').toBe(0);
    await expect.poll(async () => refreshEvents(page), { timeout: 5_000 }).toBe(1);
    await expectIndicatorVisible(page);

    // الهيدر وشريط القصص ظاهران بالكامل أثناء التحديث.
    const topBar = await readFullyVisible(page, TOP_BAR);
    expect(topBar, 'الشريط العلوي مرسوم').not.toBeNull();
    expect(topBar!.height, 'للشريط العلوي ارتفاع').toBeGreaterThan(0);
    expect(topBar!.top, 'الشريط العلوي ظاهر بالكامل من الأعلى').toBeGreaterThanOrEqual(-0.5);
    expect(topBar!.bottom, 'الشريط العلوي ظاهر بالكامل من الأسفل').toBeLessThanOrEqual(topBar!.viewportHeight + 0.5);
    const stories = await readFullyVisible(page, STORY_STRIP);
    expect(stories, 'شريط القصص مرسوم').not.toBeNull();
    expect(stories!.height, 'لشريط القصص ارتفاع').toBeGreaterThan(0);
    expect(stories!.top, 'شريط القصص ظاهر بالكامل من الأعلى').toBeGreaterThanOrEqual(-0.5);
    expect(stories!.bottom, 'شريط القصص ظاهر بالكامل من الأسفل').toBeLessThanOrEqual(stories!.viewportHeight + 0.5);

    // المؤشر أسفل شعار الهيدر، وليس فوق أول منشور أو بطاقته.
    await expect.poll(async () => (await readIndicatorPosition(page))?.anchor ?? null, { timeout: 5_000 }).toBe('logo');
    const position = await readIndicatorPosition(page);
    expect(position, 'المؤشر وشعار الهيدر مرسومان').not.toBeNull();
    expect(position!.logo, 'شعار الهيدر مرسوم').not.toBeNull();
    const logoGap = position!.box.top - position!.logo!.bottom;
    expect(logoGap, 'المؤشر أسفل شعار الهيدر بمسافة 6px').toBeGreaterThanOrEqual(4);
    expect(logoGap, 'المؤشر أسفل شعار الهيدر بمسافة 6px').toBeLessThanOrEqual(8);
    const firstPost = await readFullyVisible(page, '.post-card');
    expect(firstPost, 'أول منشور مرسوم').not.toBeNull();
    expect(position!.box.top, 'المؤشر أسفل الشعار وليس فوق أول منشور').toBeLessThan(firstPost!.top);
    const firstPostBox: MeasuredBox = {
      top: firstPost!.top,
      bottom: firstPost!.bottom,
      left: firstPost!.left,
      right: firstPost!.right,
      width: firstPost!.width,
      height: firstPost!.height,
      cx: firstPost!.left + firstPost!.width / 2,
      cy: firstPost!.top + firstPost!.height / 2,
    };
    expect(rectsOverlap(position!.box, firstPostBox), 'المؤشر لا يتداخل مع بطاقة المنشور').toBe(false);

    expect(await refreshEvents(page), 'طلب تحديث واحد فقط').toBe(1);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(await readRootScrollTop(page), '#root تبقى في أعلاها بعد انتهاء التحديث').toBe(0);
    await expect(page.locator(TOP_BAR)).toBeVisible();
    await expect(page.locator(STORY_STRIP)).toBeVisible();

    // لا يُستعاد موضع التمرير القديم بعد التحديث.
    await page.waitForTimeout(600);
    expect(await readRootScrollTop(page), 'لا استعادة لموضع التمرير القديم').toBe(0);
    expect(await refreshEvents(page), 'لا طلب تحديث ثانٍ').toBe(1);
    const feedStorage = await page.evaluate(
      key => window.sessionStorage.getItem(key),
      `aani:feed-scroll:${ACCOUNT_A_ID}`,
    );
    expect(Number(feedStorage ?? 0), 'موضع تمرير الرئيسية المحفوظ صُفّر').toBe(0);
    expect(errors).toEqual([]);
  });

  test('موضع مؤشر التحديث أثناء إعادة التحميل: 6px أسفل شعار الهيدر ولا يتداخل مع بطاقة المنشور', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 14 });
    await expect(page.locator('.new-view .posts-list')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);

    // شعار دخيل داخل بطاقة منشور: المؤشر يجب ألا يقيسه ولا يعتمد عليه.
    await page.evaluate(() => {
      const post = document.querySelector<HTMLElement>('.post-card');
      if (!post) throw new Error('missing post card');
      const decoy = document.createElement('div');
      decoy.className = 'unified-wordmark-logo refresh-decoy-logo';
      decoy.style.cssText = 'display:block;width:140px;height:32px;margin-top:64px;';
      post.appendChild(decoy);
    });

    await holdRefresh(page);
    await page.locator(`${BOTTOM_NAV} a[href="/feed"]`).dblclick();
    await expectIndicatorVisible(page);
    await expect.poll(async () => (await readIndicatorPosition(page))?.anchor ?? null, { timeout: 5_000 }).toBe('logo');
    const position = await readIndicatorPosition(page);
    expect(position, 'المؤشر وشعار الهيدر مرسومان').not.toBeNull();
    expect(position!.logo, 'شعار الهيدر مرسوم').not.toBeNull();
    const logoGap = position!.box.top - position!.logo!.bottom;
    expect(Math.abs(logoGap - 6), 'مسافة 6px أسفل شعار الهيدر').toBeLessThanOrEqual(1.5);
    expect(Math.abs(position!.box.cx - position!.logo!.cx), 'على محور شعار الهيدر').toBeLessThanOrEqual(3);

    // لا يتداخل مع بطاقة المنشور، ولا يأخذ موضع الشعار الدخيل داخلها.
    const firstPost = await readFullyVisible(page, '.post-card');
    expect(firstPost, 'بطاقة المنشور مرسومة').not.toBeNull();
    const firstPostBox: MeasuredBox = {
      top: firstPost!.top,
      bottom: firstPost!.bottom,
      left: firstPost!.left,
      right: firstPost!.right,
      width: firstPost!.width,
      height: firstPost!.height,
      cx: firstPost!.left + firstPost!.width / 2,
      cy: firstPost!.top + firstPost!.height / 2,
    };
    expect(rectsOverlap(position!.box, firstPostBox), 'المؤشر لا يتداخل مع بطاقة المنشور').toBe(false);
    const decoy = await page.locator('.refresh-decoy-logo').evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    });
    expect(position!.box.bottom, 'المؤشر فوق الشعار الدخيل').toBeLessThan(decoy.top);
    expect(Math.abs(position!.box.top - decoy.top), 'المؤشر ليس عند شعار المحتوى').toBeGreaterThan(20);

    await releaseRefresh(page);
    await expectIndicatorHidden(page);

    // تعذّر قياس شعار الهيدر (مخفي): موضع CSS الاحتياطي أعلى الشاشة مع safe-area، لا شعار المحتوى.
    await page.evaluate(() => {
      const logo = document.querySelector<HTMLElement>('.unified-top-header .unified-wordmark-logo');
      if (logo) logo.style.display = 'none';
    });
    await holdRefresh(page);
    await page.locator(`${BOTTOM_NAV} a[href="/feed"]`).dblclick();
    await expectIndicatorVisible(page);
    await expect(page.locator(INDICATOR)).toHaveAttribute('data-aani-refresh-fallback', 'top');
    await expect.poll(async () => (await readIndicatorPosition(page))?.box.top ?? null, { timeout: 5_000 }).toBeLessThan(40);
    const fallback = await readIndicatorPosition(page);
    expect(fallback, 'المؤشر في الموضع الاحتياطي').not.toBeNull();
    expect(fallback!.box.top, 'الاحتياطي أعلى الشاشة مع safe-area (12px)').toBeGreaterThanOrEqual(10);
    expect(fallback!.box.top, 'الاحتياطي أعلى الشاشة مع safe-area (12px)').toBeLessThanOrEqual(14);
    expect(fallback!.box.top, 'الاحتياطي لا يعتمد على شعار داخل المحتوى').toBeLessThan(decoy.top);
    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(errors).toEqual([]);
  });

  test('السحب التدريجي من أعلى الرئيسية: قياس كل مرحلة والمسافة 6px ثابتة تحت الشعار حتى أثناء التحديث', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed', { feedPosts: 14 });
    await expect(page.locator('.new-view .posts-list')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: /^منشور الرئيسية 1$/ })).toBeVisible({ timeout: 30_000 });
    await installRefreshGate(page);
    await expect(page.locator(INDICATOR)).toHaveCount(0);

    const measurements: Array<{ stage: string; sample: RefreshGeometrySample }> = [];
    const record = async (stage: string) => {
      const sample = await readRefreshGeometry(page);
      measurements.push({ stage, sample });
      return sample;
    };

    await holdRefresh(page);
    await dispatchPullTouch(page, 'touchstart', 140);
    const dragOffsets = [0, 8, 16, 24, 32, 40];
    const dragPositions = [160, 185, 210, 235, 260, 280];
    for (let index = 0; index < dragPositions.length; index += 1) {
      // محاكاة حركة المحتوى/الهيدر المطاطية في Safari أثناء السحب: الهيدر والقصص
      // يتحركان مع الشعار بدون حدث scroll، والمؤشر غير ظاهر بعد (contentRefreshing=false).
      await page.evaluate((offset) => {
        const bar = document.querySelector<HTMLElement>('.unified-top-bar');
        if (bar) bar.style.transform = `translate3d(0, ${offset}px, 0)`;
      }, dragOffsets[index]);
      await dispatchPullTouch(page, 'touchmove', dragPositions[index]);
      const sample = await record(`drag-${index + 1}`);
      expect(sample.refreshing, 'المؤشر لا يظهر قبل بدء التحديث الفعلي').toBe(false);
      expect(sample.indicatorTop, 'لا مؤشر أثناء السحب قبل اكتمال العتبة').toBeNull();
      expect(sample.scrollerId, 'مصدر التمرير الفعلي #root').toBe('root');
      expect(sample.scrollerScrollTop, 'السحب من أعلى #root').toBe(0);
    }

    // رفع الإصبع بعد العتبة يبدأ التحديث الفعلي والمؤشر؛ الهيدر ما زال في إزاحة السحب المطاطية.
    await dispatchPullTouch(page, 'touchend', 280);
    await expectIndicatorVisible(page);
    const duringStart = await record('refresh-start');
    expect(duringStart.refreshing, 'contentRefreshing فعّالة أثناء الجلب').toBe(true);
    expect(duringStart.gap, 'المؤشر تحت الشعار مباشرة أثناء بدء التحديث')
      .toBeGreaterThanOrEqual(4.5);
    expect(duringStart.gap, 'المؤشر تحت الشعار مباشرة أثناء بدء التحديث')
      .toBeLessThanOrEqual(7.5);
    const position = await readIndicatorPosition(page);
    expect(position, 'المؤشر وشعار الهيدر مرسومان').not.toBeNull();
    expect(position!.logo, 'شعار الهيدر مرسوم').not.toBeNull();
    expect(position!.stories, 'شريط القصص مرسوم').not.toBeNull();
    expect(position!.storyItems.length, 'عناصر القصص مرسومة').toBeGreaterThan(0);
    for (const item of position!.storyItems) {
      expect(rectsOverlap(position!.box, item), 'المؤشر لا يظهر فوق القصص أو داخلها').toBe(false);
    }
    const firstPost = await readFullyVisible(page, '.post-card');
    expect(firstPost, 'أول منشور مرسوم').not.toBeNull();
    expect(firstPost!.top, 'المؤشر لا يغطي بطاقة المنشور').toBeGreaterThan(position!.box.top);

    // عودة الارتداد المطاطي تدريجياً بدون حدث scroll: يجب أن يعاد القياس في كل إطار ويبقى 6px.
    for (const offset of [32, 24, 16, 8, 0]) {
      await page.evaluate((value) => {
        const bar = document.querySelector<HTMLElement>('.unified-top-bar');
        if (bar) bar.style.transform = value === 0 ? '' : `translate3d(0, ${value}px, 0)`;
      }, offset);
      await expectIndicatorGap6(page);
      const sample = await record(`bounce-${offset}`);
      expect(sample.refreshing, 'التحديث ما زال جارياً أثناء عودة الارتداد').toBe(true);
      expect(sample.firstPostTop, 'أول منشور مرئي').not.toBeNull();
    }
    const settled = await record('refresh-settled');
    expect(settled.gap, 'المسافة النهائية 6px').toBeGreaterThanOrEqual(4.5);
    expect(settled.gap, 'المسافة النهائية 6px').toBeLessThanOrEqual(7.5);
    expect(settled.indicatorTop, 'المؤشر تحت الشعار لا في القصص').toBeLessThan(position!.stories!.bottom);

    // إثبات أن المسارات المقاسة فعلاً مسجّلة في سجل الاختبار.
    expect(measurements.length, 'سُجّلت كل مراحل السحب والارتداد').toBe(dragPositions.length + 1 + 5 + 1);
    expect(new Set(measurements.map(item => item.sample.logoBottom)).size, 'موضع الشعار تغيّر أثناء السحب')
      .toBeGreaterThan(1);
    expect(measurements.every(item => item.sample.scrollerId === 'root'), 'كل القياسات من مصدر التمرير #root')
      .toBe(true);
    console.log('[refresh-geometry]', JSON.stringify(measurements));

    await releaseRefresh(page);
    await expectIndicatorHidden(page);
    expect(errors).toEqual([]);
  });

  test('زر «المزيد» في قائمة النشر معطّل بلا أي إجراء وزر (+) وخيارات النشر الثلاثة تعمل', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openApp(page, '/feed');
    await page.evaluate(() => {
      const state = window as unknown as { __moreComposerEvents?: number };
      state.__moreComposerEvents = 0;
      window.addEventListener('aani:open-story-composer', () => {
        state.__moreComposerEvents = (state.__moreComposerEvents ?? 0) + 1;
      });
    });

    const openPublishSheet = async () => {
      await page.locator('.unified-add-button').click();
      const sheet = page.locator('[aria-label="ماذا تريد أن تنشر؟"]');
      await expect(sheet).toBeVisible();
      return sheet;
    };

    // 1) «المزيد»: ظاهر بنفس الحجم والشكل، لكنه لا يستجيب للمس ولا للضغط ولا يغيّر أي حالة.
    let sheet = await openPublishSheet();
    const more = sheet.locator('[data-publish-option="more"]');
    await expect(more).toBeVisible();
    await expect(more).toContainText('المزيد');
    await expect(more).toBeDisabled();
    await expect(more).toHaveAttribute('aria-disabled', 'true');
    const box = await more.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    expect(box.width, 'حجم زر المزيد محفوظ').toBeGreaterThan(40);
    expect(box.height, 'حجم زر المزيد محفوظ').toBeGreaterThan(70);
    await more.dispatchEvent('pointerdown', { pointerId: 1, isPrimary: true, button: 0 });
    await more.dispatchEvent('pointerup', { pointerId: 1, isPrimary: true, button: 0 });
    await more.dispatchEvent('touchstart');
    await more.dispatchEvent('touchend');
    await more.dispatchEvent('click');
    await page.waitForTimeout(350);
    await expect(page.locator('[aria-label="ماذا تريد أن تنشر؟"]')).toHaveAttribute('aria-hidden', 'false');
    expect(await page.evaluate(() => (window as unknown as { __moreComposerEvents?: number }).__moreComposerEvents), 'onOpenMore لم يُنفَّذ')
      .toBe(0);

    // 2) زر (+) يفتح القائمة، ونشر النص يفتح نافذة الإنشاء.
    sheet = page.locator('[aria-label="ماذا تريد أن تنشر؟"]');
    await sheet.locator('[data-publish-option="text"]').click();
    await expect(page.locator('[role="dialog"][aria-label="إنشاء منشور"]')).toBeVisible({ timeout: 15_000 });
    await page.locator('[role="dialog"][aria-label="إنشاء منشور"] button[aria-label="إغلاق إنشاء المنشور"]').evaluate((element: HTMLElement) => element.click());
    await expect(page.locator('[role="dialog"][aria-label="إنشاء منشور"]')).toHaveCount(0, { timeout: 10_000 });
    // إعادة فتح التطبيق بعد إغلاق النافذة: إغلاق تراكب النشر يستعيد مدخل التاريخ،
    // فلا نعتمد على بقاء الصفحة نفسها قبل اختبار المسار التالي.
    await openApp(page, '/feed');

    // 3) نشر الصور: زر «صورة» يفتح منتقي الملفات ثم معاينة الصور.
    await openPublishSheet();
    const imageChooserPromise = page.waitForEvent('filechooser');
    await sheet.locator('[data-publish-option="image"]').click();
    const imageChooser = await imageChooserPromise;
    await imageChooser.setFiles({
      name: 'publish-option.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
    });
    await expect(page.locator('[role="dialog"][aria-label="إنشاء منشور"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('textarea[aria-label="اكتب وصفاً للمنشور"]')).toBeVisible({ timeout: 15_000 });
    await page.locator('[aria-label="إلغاء إنشاء المنشور"]').evaluate((element: HTMLElement) => element.click());
    await expect(page.locator('[role="dialog"][aria-label="إنشاء منشور"]')).toHaveCount(0, { timeout: 10_000 });
    await openApp(page, '/feed');

    // 4) نشر الفيديو: زر «فيديو» يفتح منتقي الملفات ثم معاينة الفيديو.
    await openPublishSheet();
    const videoChooserPromise = page.waitForEvent('filechooser');
    await sheet.locator('[data-publish-option="video"]').click();
    const videoChooser = await videoChooserPromise;
    await videoChooser.setFiles({
      name: 'publish-option.webm',
      mimeType: 'video/webm',
      buffer: Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    });
    await expect(page.locator('[role="dialog"][aria-label="معاينة الفيديو المختار"]')).toBeVisible({ timeout: 15_000 });
    expect(errors).toEqual([]);
  });

  test.describe('تقليل الحركة', () => {
    test('الشعار كاملاً فوراً بلا رسم متتابع ولا تكرار', async ({ page }) => {
      const errors = collectPageErrors(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openApp(page, '/feed');
      await installRefreshGate(page);

      await holdRefresh(page);
      const dispatched = await pullDown(page, TOP_BAR);
      test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
      await expectIndicatorVisible(page);

      const motion = await page.evaluate((selector) => {
        const mark = document.querySelector(`${selector} svg`);
        if (!mark) return null;
        const styleOf = (part: string) => {
          const element = mark.querySelector<SVGElement>(part);
          return element ? getComputedStyle(element) : null;
        };
        const a = styleOf('.aani-welcome-a');
        const n = styleOf('.aani-welcome-n');
        const stem = styleOf('.aani-welcome-i-stem');
        const cap = styleOf('.aani-welcome-cap');
        const dot = styleOf('.aani-welcome-i-dot');
        return {
          aAnimation: a?.animationName ?? null,
          nAnimation: n?.animationName ?? null,
          stemAnimation: stem?.animationName ?? null,
          aOffset: a?.getPropertyValue('stroke-dashoffset') ?? null,
          nOffset: n?.getPropertyValue('stroke-dashoffset') ?? null,
          stemOffset: stem?.getPropertyValue('stroke-dashoffset') ?? null,
          capOpacity: cap?.opacity ?? null,
          dotOpacity: dot?.opacity ?? null,
        };
      }, INDICATOR);
      expect(motion, 'شعار Ani داخل المؤشر').not.toBeNull();
      expect(motion!.aAnimation, 'لا رسم متتابع مع تقليل الحركة').toBe('none');
      expect(motion!.nAnimation).toBe('none');
      expect(motion!.stemAnimation).toBe('none');
      expect(Number.parseFloat(motion!.aOffset ?? '1'), 'A كامل فوراً').toBe(0);
      expect(Number.parseFloat(motion!.nOffset ?? '1'), 'n كامل فوراً').toBe(0);
      expect(Number.parseFloat(motion!.stemOffset ?? '1'), 'i كامل فوراً').toBe(0);
      expect(Number(motion!.capOpacity), 'القبعة ظاهرة').toBe(1);
      expect(Number(motion!.dotOpacity), 'النقطة ظاهرة').toBe(1);

      // لا تكرار: الشعار لا يُعاد تركيبه بينما التحديث جارٍ.
      const cycles = await countWordmarkCycles(page, 2600);
      expect(cycles, 'لا إعادة تركيب مع تقليل الحركة').toBe(0);
      await expectIndicatorVisible(page);

      await releaseRefresh(page);
      await expectIndicatorHidden(page);
      expect(errors).toEqual([]);
    });

    test('بدون تقليل الحركة: الرسم يعمل بالتسلسل نفسه', async ({ page }) => {
      const errors = collectPageErrors(page);
      await openApp(page, '/feed');
      await installRefreshGate(page);
      await holdRefresh(page);
      const dispatched = await pullDown(page, TOP_BAR);
      test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
      await expectIndicatorVisible(page);

      const animation = await page.evaluate((selector) => {
        const a = document.querySelector(`${selector} .aani-welcome-a`);
        return a ? getComputedStyle(a).animationName : null;
      }, INDICATOR);
      expect(animation, 'رسم A من تسلسل الترحيب نفسه').toBe('aani-welcome-draw');
      await releaseRefresh(page);
      await expectIndicatorHidden(page);
      expect(errors).toEqual([]);
    });
  });
});
