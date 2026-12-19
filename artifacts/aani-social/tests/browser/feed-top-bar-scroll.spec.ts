import { expect, test, type Page } from '@playwright/test';

// ============================================================================
// إخفاء الشريط العلوي الموحّد وشريط القصص في الصفحة الرئيسية.
//
// يُشغّل هذا الاختبار الـShell الحقيقي وUnifiedTopBar الحقيقي وStoriesBar
// الحقيقي (بالبوابة إلى #unified-stories-slot) فوق قائمة منشورات وهمية طويلة،
// فيتحقق من سلوك التمرير الفعلي لا من الشكل وحده:
//   1. عند فتح الرئيسية: الشريطان ظاهران والمساحة التعويضية بارتفاعها.
//   2. تمرير قصير للأسفل: يختفيان معاً في الحركة نفسها (القصص خارج الشاشة).
//   3. مواصلة التمرير: لا يظهر أي منهما فوق المنشورات.
//   4. التمرير للأعلى دون الوصول للبداية: يبقيان مخفيين.
//   5. العودة إلى بداية القائمة: يظهران كاملين وتعود المساحة بلا قفزة.
//   6. لا فراغ فارغ فوق المنشورات ولا قفزة: المساحة تنهار والشريط يختفي
//      معاً، وأول منشور يغطي أعلى الشاشة بعد الاختفاء.
//   7. حاوية تمرير مستقلة (scroll=container): المستمع يتبع تمريرها لا النافذة.
//   8. إضافة منشورات أثناء الإخفاء: موضع التمرير لا يضيع والشريطان لا يعودان.
//   9. شريط القصص لا يُفكّ ولا يُعاد تركيب عنصره عند الإخفاء والظهور.
//  10. سحب التحديث من الأعلى ما زال يعمل ولا يتعارض مع التمرير.
//
// لا Supabase ولا شبكة: vite.test.config يستبدل src/lib/supabase ببديل غير
// مهيأ، وStoriesBar لا يجلب بيانات (supabaseConfigured = false).
// ============================================================================

const TOP_BAR = '.unified-top-bar';
const STORIES_STRIP = '.unified-story-strip';
const SPACER = '.unified-top-bar-spacer';
const BOTTOM_NAV = 'nav.mobile-nav';
const HEADER = '.unified-top-header';
const FEED_SCROLL_CONTAINER = '#feed-scroll-container';

type FeedState = {
  pathname: string;
  hidden: boolean;
  barTop: number;
  barBottom: number;
  stripTop: number;
  stripBottom: number;
  spacerHeight: number;
  scrollTop: number;
  containerScrollTop: number | null;
  postTop: number;
  postBottom: number;
  bottomNavHidden: boolean;
  bottomNavTop: number;
  storiesNodeSame: boolean;
};

async function readState(page: Page): Promise<FeedState> {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('.unified-top-bar');
    const strip = document.querySelector<HTMLElement>('.unified-story-strip');
    const spacer = document.querySelector<HTMLElement>('.unified-top-bar-spacer');
    const post = document.querySelector<HTMLElement>('[data-feed-post="0"]');
    const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
    const container = document.querySelector<HTMLElement>('#feed-scroll-container');
    if (!bar || !strip || !spacer || !post || !nav) {
      throw new Error('harness elements are not mounted');
    }
    const barRect = bar.getBoundingClientRect();
    const stripRect = strip.getBoundingClientRect();
    const postRect = post.getBoundingClientRect();
    const navRect = nav.getBoundingClientRect();
    const previousStories = (window as unknown as {
      __feedStoriesNode?: Element | null;
    }).__feedStoriesNode ?? null;
    return {
      pathname: window.location.pathname,
      hidden: bar.classList.contains('is-hidden'),
      barTop: barRect.top,
      barBottom: barRect.bottom,
      stripTop: stripRect.top,
      stripBottom: stripRect.bottom,
      spacerHeight: Number.parseFloat(window.getComputedStyle(spacer).height) || 0,
      scrollTop: Math.max(
        window.scrollY || 0,
        document.scrollingElement?.scrollTop || 0,
        document.documentElement.scrollTop || 0,
        document.body.scrollTop || 0,
      ),
      containerScrollTop: container ? container.scrollTop : null,
      postTop: postRect.top,
      postBottom: postRect.bottom,
      bottomNavHidden: nav.classList.contains('is-hidden'),
      bottomNavTop: navRect.top,
      storiesNodeSame: previousStories === null || previousStories === strip,
    };
  });
}

async function openHarness(page: Page, query = ''): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto(`/feed-scroll-test.html${query}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(
    () => page.evaluate(() => window.location.pathname),
    { timeout: 30_000 },
  ).toBe('/feed');
  await expect(page.locator(TOP_BAR)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(`${TOP_BAR} ${STORIES_STRIP}`)).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await readState(page)).spacerHeight, { timeout: 5_000 })
    .toBeGreaterThanOrEqual(180);
  // يحفظ عنصر شريط القصص نفسه للمقارنة بعد الإخفاء والظهور (لا إعادة تركيب).
  await page.evaluate(() => {
    (window as unknown as { __feedStoriesNode?: Element | null }).__feedStoriesNode =
      document.querySelector('.unified-story-strip');
  });
}

async function scrollWindowTo(page: Page, top: number): Promise<void> {
  await page.evaluate(value => {
    window.scrollTo(0, value);
  }, top);
}

async function scrollContainerTo(page: Page, top: number): Promise<void> {
  await page.evaluate(value => {
    const container = document.querySelector<HTMLElement>('#feed-scroll-container');
    if (!container) throw new Error('feed scroll container is missing');
    container.scrollTop = value;
  }, top);
}

async function expectHidden(page: Page): Promise<void> {
  await expect.poll(async () => (await readState(page)).hidden, {
    timeout: 4_000,
    intervals: [25, 50, 100],
  }).toBe(true);
  // شريط القصص يختفي كلياً في الحركة نفسها (أسفل حده أعلى الشاشة).
  await expect.poll(async () => (await readState(page)).stripBottom, {
    timeout: 4_000,
    intervals: [25, 50, 100],
  }).toBeLessThanOrEqual(1);
  // المساحة التعويضية تنهار (لا فراغ فارغ فوق المنشورات).
  await expect.poll(async () => (await readState(page)).spacerHeight, {
    timeout: 4_000,
    intervals: [25, 50, 100],
  }).toBeLessThanOrEqual(1);
}

async function expectVisible(page: Page): Promise<void> {
  await expect.poll(async () => (await readState(page)).hidden, {
    timeout: 4_000,
    intervals: [25, 50, 100],
  }).toBe(false);
  await expect.poll(async () => (await readState(page)).stripTop, {
    timeout: 4_000,
    intervals: [25, 50, 100],
  }).toBeGreaterThanOrEqual(-1);
  await expect.poll(async () => (await readState(page)).spacerHeight, {
    timeout: 4_000,
    intervals: [25, 50, 100],
  }).toBeGreaterThanOrEqual(180);
}

test.describe('الرئيسية: الشريط العلوي وشريط القصص يختفيان معاً ولا يعودان إلا في الأعلى', () => {
  test('فتح الرئيسية ثم تمرير قصير ثم مواصلة ثم رجوع للبداية', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));

    await openHarness(page);
    const initial = await readState(page);
    expect(initial.hidden).toBe(false);
    expect(initial.stripTop).toBeGreaterThanOrEqual(0);
    expect(initial.spacerHeight).toBeGreaterThanOrEqual(180);
    // شريط التنقل السفلي موجود في الرئيسية.
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();

    // تمرير قصير للأسفل (24px): الشريط والقصص يختفيان معاً.
    await scrollWindowTo(page, 24);
    await expectHidden(page);
    const shortScroll = await readState(page);
    // الموضع لم يُصفَّر (لا قفزة ارتساء), وأول منشور يغطي أعلى الشاشة (لا فراغ).
    expect(Math.abs(shortScroll.scrollTop - 24)).toBeLessThanOrEqual(1);
    expect(shortScroll.postTop).toBeLessThanOrEqual(1);
    expect(shortScroll.postBottom).toBeGreaterThan(100);

    // مواصلة التمرير: لا يظهر أي منهما فوق المنشورات.
    await scrollWindowTo(page, 900);
    await expectHidden(page);
    const deep = await readState(page);
    expect(deep.stripBottom).toBeLessThanOrEqual(1);
    expect(deep.barBottom).toBeLessThanOrEqual(1);

    // التمرير للأعلى دون الوصول للبداية: يبقيان مخفيين.
    await scrollWindowTo(page, 320);
    await page.waitForTimeout(180);
    await expectHidden(page);

    // قريب من الأعلى لكن فوق العتبة: ما زالا مخفيين.
    await scrollWindowTo(page, 12);
    await page.waitForTimeout(120);
    await expectHidden(page);

    // العودة إلى بداية القائمة: يظهران كاملين وتعود المساحة.
    await scrollWindowTo(page, 0);
    await expectVisible(page);
    const back = await readState(page);
    // المنشور الأول يعود أسفل الشريط (لا تراكب ولا قفزة).
    expect(back.postTop).toBeGreaterThanOrEqual(back.spacerHeight - 2);
    expect(back.barBottom).toBeLessThanOrEqual(back.postTop + 12);
    // شريط القصص نفسه بقي مركّباً (لا إعادة تركيب ولا فقدان بيانات).
    expect(back.storiesNodeSame).toBe(true);
    // شريط التنقل السفلي ما زال في مكانه أسفل الشاشة.
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('التمرير البطيء خطوة بخطوة ثم السريع: السلوك نفسه', async ({ page }) => {
    await openHarness(page);

    // بطيء للأسفل: خطوات صغيرة متتالية.
    for (const top of [4, 8, 12, 16, 20]) {
      await scrollWindowTo(page, top);
      await page.waitForTimeout(30);
    }
    await expectHidden(page);

    // بطيء للأعلى دون بداية القائمة: يبقيان مخفيين.
    for (const top of [260, 220, 180, 140]) {
      await scrollWindowTo(page, top);
      await page.waitForTimeout(30);
    }
    await expectHidden(page);

    // سريع للأعلى إلى البداية: يعودان.
    await scrollWindowTo(page, 0);
    await expectVisible(page);

    // سريع للأسفل ثم سريع للأعلى للبداية.
    await scrollWindowTo(page, 1400);
    await expectHidden(page);
    await scrollWindowTo(page, 0);
    await expectVisible(page);

    const state = await readState(page);
    expect(state.storiesNodeSame).toBe(true);
  });

  test('حاوية تمرير مستقلة داخل المحتوى: المستمع يتبعها لا window.scrollY', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));

    await openHarness(page, '?scroll=container');
    await expect(page.locator(FEED_SCROLL_CONTAINER)).toHaveCount(1);
    const initial = await readState(page);
    expect(initial.hidden).toBe(false);
    expect(initial.scrollTop).toBe(0);

    // تمرير الحاوية المستقلة للأسفل: يختفيان رغم أن النافذة ما زالت في الصفر.
    await scrollContainerTo(page, 40);
    await expectHidden(page);
    const hiddenInContainer = await readState(page);
    expect(hiddenInContainer.scrollTop).toBe(0);
    expect(hiddenInContainer.containerScrollTop).toBeCloseTo(40, 0);

    // مواصلة التمرير داخل الحاوية: لا يظهران.
    await scrollContainerTo(page, 700);
    await expectHidden(page);

    // التمرير للأعلى داخل الحاوية دون البداية: يبقيان مخفيين.
    await scrollContainerTo(page, 200);
    await page.waitForTimeout(180);
    await expectHidden(page);

    // العودة إلى بداية الحاوية: يظهران كاملين.
    await scrollContainerTo(page, 0);
    await expectVisible(page);
    const back = await readState(page);
    expect(back.containerScrollTop).toBe(0);
    expect(back.storiesNodeSame).toBe(true);

    expect(errors).toEqual([]);
  });

  test('تحميل منشورات أثناء الإخفاء: لا يضيع موضع التمرير ولا يعود الشريطان', async ({ page }) => {
    await openHarness(page);
    await scrollWindowTo(page, 640);
    await expectHidden(page);
    const before = await readState(page);
    expect(Math.abs(before.scrollTop - 640)).toBeLessThanOrEqual(1);

    // منشورات جديدة تُضاف (تحميل المزيد) أثناء الإخفاء.
    await page.evaluate(() => {
      const list = document.querySelector('#feed-posts');
      if (!list) throw new Error('feed posts are missing');
      for (let index = 0; index < 4; index += 1) {
        const post = document.createElement('article');
        post.className = 'post-card';
        post.setAttribute('data-feed-post-extra', String(index));
        post.style.height = '420px';
        post.textContent = `منشور إضافي ${index + 1}`;
        list.appendChild(post);
      }
    });
    await page.waitForTimeout(200);

    const after = await readState(page);
    // موضع التمرير لم يتغير ولا عاد الشريط بفعل إضافة المنشورات.
    expect(Math.abs(after.scrollTop - before.scrollTop)).toBeLessThanOrEqual(1);
    expect(after.hidden).toBe(true);
    expect(after.storiesNodeSame).toBe(true);

    // العودة للأعلى: يظهران وشريط القصص هو العنصر نفسه.
    await scrollWindowTo(page, 0);
    await expectVisible(page);
    expect((await readState(page)).storiesNodeSame).toBe(true);
  });

  test('سحب التحديث من الأعلى يعمل ولا يتعارض مع التمرير', async ({ page }) => {
    await openHarness(page);

    const dispatch = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>('.unified-top-header');
      const bar = document.querySelector<HTMLElement>('.unified-top-bar');
      if (!header || !bar) return 'missing';
      if (typeof window.TouchEvent !== 'function') return 'no-touchevent';
      const headerRect = header.getBoundingClientRect();
      const barRect = bar.getBoundingClientRect();
      const x = barRect.left + barRect.width / 2;
      const startY = headerRect.bottom - 2;
      const makeTouch = (clientY: number): Touch => {
        if (typeof Touch === 'function') {
          return new Touch({ identifier: 1, target: header, clientX: x, clientY });
        }
        return { identifier: 1, target: header, clientX: x, clientY } as unknown as Touch;
      };
      const fire = (type: string, clientY: number, active: boolean) => {
        const touch = makeTouch(clientY);
        const touches = active ? [touch] : [];
        header.dispatchEvent(new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: [touch],
        }));
      };
      try {
        fire('touchstart', startY, true);
        fire('touchmove', startY + 80, true);
        fire('touchend', startY + 80, false);
        return 'dispatched';
      } catch (error) {
        return `error:${error instanceof Error ? error.message : String(error)}`;
      }
    });
    test.skip(dispatch !== 'dispatched', `synthetic touch unavailable: ${dispatch}`);

    await expect.poll(
      () => page.evaluate(() => (window as unknown as {
        __feedScrollHarness?: { refreshes?: number };
      }).__feedScrollHarness?.refreshes ?? 0),
      { timeout: 5_000 },
    ).toBeGreaterThanOrEqual(1);

    // بعد التحديث في الأعلى يبقى الشريطان ظاهرين.
    const state = await readState(page);
    expect(state.hidden).toBe(false);
    expect(state.spacerHeight).toBeGreaterThanOrEqual(180);
  });
});
