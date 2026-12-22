import { expect, test, type Page } from '@playwright/test';

// ============================================================================
// الرئيسية: الشريط العلوي الموحّد وشريط القصص في التدفق الطبيعي للصفحة.
//
// يُشغّل هذا الاختبار الـShell الحقيقي وUnifiedTopBar الحقيقي في وضع
// naturalFlow وStoriesBar الحقيقي (بالبوابة إلى #unified-stories-slot) فوق
// قائمة منشورات وهمية طويلة، فيتحقق من السلوك الفعلي:
//   1. الشريط والقصص جزء من التدفق الطبيعي: ليس fixed ولا فوق المنشورات.
//   2. لا is-hidden ولا مساحة تعويضية (unified-top-bar-spacer) في الرئيسية.
//   3. موضعهما يتغير مع scrollTop بنفس مقدار حركة القائمة (تدريجياً ومتصلًا).
//   4. عند توقف التمرير يتوقفان في موضعهما (لا مؤقت ولا حركة مستقلة).
//   5. عند العودة إلى الأعلى يعودان تدريجياً بلا قفزة.
//   6. لا فراغ ولا تداخل بين الشريط وأول منشور.
//   7. القصص تبقى مركّبة (العنصر نفسه) وتعمل.
//   8. سحب التحديث من الأعلى ما زال يعمل.
//
// لا Supabase ولا شبكة: vite.test.config يستبدل src/lib/supabase ببديل
// في الذاكرة، وصفحة الاختبار تهيّئ جلسة وهمية بلا أي مشروع حقيقي.
// ============================================================================

const TOP_BAR = '.unified-top-bar';
const STORIES_STRIP = '.unified-story-strip';
const BOTTOM_NAV = 'nav.mobile-nav';

type FeedState = {
  pathname: string;
  hiddenClass: boolean;
  naturalFlowClass: boolean;
  barPosition: string;
  barTransform: string;
  barTransitionDuration: string;
  barTop: number;
  barBottom: number;
  barHeight: number;
  stripTop: number;
  stripBottom: number;
  spacerCount: number;
  scrollTop: number;
  postTop: number;
  postBottom: number;
  storiesInBar: boolean;
  storiesSlotInBar: boolean;
  storiesNodeSame: boolean;
  storiesItemCount: number;
};

async function readState(page: Page): Promise<FeedState> {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('.unified-top-bar');
    const strip = document.querySelector<HTMLElement>('.unified-story-strip');
    const post = document.querySelector<HTMLElement>('[data-feed-post="0"]');
    if (!bar || !strip || !post) {
      throw new Error('harness elements are not mounted');
    }
    const style = window.getComputedStyle(bar);
    const barRect = bar.getBoundingClientRect();
    const stripRect = strip.getBoundingClientRect();
    const postRect = post.getBoundingClientRect();
    const slot = document.getElementById('unified-stories-slot');
    const previousStories = (window as unknown as {
      __feedStoriesNode?: Element | null;
    }).__feedStoriesNode ?? null;
    return {
      pathname: window.location.pathname,
      hiddenClass: bar.classList.contains('is-hidden'),
      naturalFlowClass: bar.classList.contains('natural-flow'),
      barPosition: style.position,
      barTransform: style.transform,
      barTransitionDuration: style.transitionDuration,
      barTop: barRect.top,
      barBottom: barRect.bottom,
      barHeight: barRect.height,
      stripTop: stripRect.top,
      stripBottom: stripRect.bottom,
      spacerCount: document.querySelectorAll('.unified-top-bar-spacer').length,
      scrollTop: Math.max(
        window.scrollY || 0,
        document.scrollingElement?.scrollTop || 0,
        document.documentElement.scrollTop || 0,
        document.body.scrollTop || 0,
      ),
      postTop: postRect.top,
      postBottom: postRect.bottom,
      storiesInBar: bar.contains(strip),
      storiesSlotInBar: Boolean(slot && bar.contains(slot)),
      storiesNodeSame: previousStories === null || previousStories === strip,
      storiesItemCount: strip.querySelectorAll('.unified-story-item').length,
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
  // يحفظ عنصر شريط القصص نفسه للمقارنة بعد التمرير (لا إعادة تركيب).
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

/** الشريط السفلي: مخفي الصنف، ظاهر العقود، ولا يمنع النقر أثناء الانتقال. */
async function readBottomNav(page: Page) {
  return page.evaluate(() => {
    const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
    if (!nav) throw new Error('bottom nav is not mounted');
    const style = window.getComputedStyle(nav);
    const rect = nav.getBoundingClientRect();
    return {
      hidden: nav.classList.contains('is-hidden'),
      pointerEvents: style.pointerEvents,
      transitionDuration: style.transitionDuration,
      visible: rect.bottom > 0 && rect.top < window.innerHeight,
      scrollTop: Math.max(
        window.scrollY || 0,
        document.scrollingElement?.scrollTop || 0,
        document.documentElement.scrollTop || 0,
        document.body.scrollTop || 0,
      ),
    };
  });
}

async function dispatchTouchSequence(
  page: Page,
  moves: Array<{ type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel'; y: number }>,
  targetSelector = 'body',
): Promise<string> {
  return page.evaluate(({ steps, selector }) => {
    const target = document.querySelector<HTMLElement>(selector) ?? document.body;
    const makeTouch = (clientY: number): Touch => {
      if (typeof Touch === 'function') {
        return new Touch({ identifier: 1, target, clientX: 80, clientY });
      }
      return { identifier: 1, target, clientX: 80, clientY } as unknown as Touch;
    };
    try {
      for (const step of steps) {
        const visible = step.type !== 'touchend' && step.type !== 'touchcancel';
        const touch = makeTouch(step.y);
        const touches = visible ? [touch] : [];
        target.dispatchEvent(new TouchEvent(step.type, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: [touch],
        }));
      }
      return 'dispatched';
    } catch (error) {
      return `error:${error instanceof Error ? error.message : String(error)}`;
    }
  }, { steps: moves, selector: targetSelector });
}

async function expectAtScroll(page: Page, expectedTop: number): Promise<FeedState> {
  await expect.poll(async () => {
    const state = await readState(page);
    return Math.abs(state.barTop + state.scrollTop);
  }, { timeout: 4_000, intervals: [25, 50, 100] }).toBeLessThanOrEqual(2);
  const state = await readState(page);
  expect(Math.abs(state.scrollTop - expectedTop)).toBeLessThanOrEqual(2);
  return state;
}

test.describe('الرئيسية: الشريط والقصص في التدفق الطبيعي', () => {
  test('يتحركان مع التمرير تدريجياً ويتوقفان معه ويعودان إلى الأعلى بلا قفزة', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));

    await openHarness(page);
    // WebKit قد يُركّب صنف natural-flow قبل تطبيق قاعدة CSS في أول قراءة؛
    // ننتظر استقرار الموضع النسبي ثم نتحقق من بقية القيم.
    await expect.poll(async () => (await readState(page)).barPosition, {
      timeout: 4_000,
      intervals: [25, 50, 100],
    }).toBe('relative');
    const initial = await readState(page);
    // التدفق الطبيعي: ليس fixed ولا transform ولا انتقال برمجي ولا is-hidden.
    expect(initial.hiddenClass).toBe(false);
    expect(initial.naturalFlowClass).toBe(true);
    expect(initial.barPosition).toBe('relative');
    expect(initial.barTransform).toBe('none');
    expect(initial.barTransitionDuration).toBe('0s');
    // لا مساحة تعويضية في الرئيسية (الشريط نفسه في التدفق).
    expect(initial.spacerCount).toBe(0);
    // الشريط والقصص داخل التدفق، والقصص مركّبة وتعمل.
    expect(initial.storiesInBar).toBe(true);
    expect(initial.storiesSlotInBar).toBe(true);
    expect(initial.storiesItemCount).toBeGreaterThan(0);
    expect(initial.stripTop).toBeGreaterThanOrEqual(0);
    // أول منشور يبدأ بعد الشريط مباشرة: لا فراغ ولا تداخل.
    expect(initial.postTop).toBeGreaterThanOrEqual(initial.barBottom - 1);
    expect(initial.postTop - initial.barBottom).toBeLessThanOrEqual(2);
    const firstPostTop = initial.postTop;
    const initialStripTop = initial.stripTop;
    expect(initial.scrollTop).toBe(0);

    // تحرك تدريجي متصل: كل خطوة يتحرك الشريط والقصص بمقدار حركة القائمة نفسها.
    for (const top of [20, 60, 140, 260, 420]) {
      await scrollWindowTo(page, top);
      const state = await expectAtScroll(page, top);
      expect(state.hiddenClass).toBe(false);
      expect(state.barTop).toBeCloseTo(-top, 0);
      expect(initialStripTop - state.stripTop).toBeCloseTo(top, 0);
      expect(firstPostTop - state.postTop).toBeCloseTo(top, 0);
      // يبقيان داخل التدفق بلا مساحة تعويضية ولا قفزة.
      expect(state.spacerCount).toBe(0);
      expect(state.storiesInBar).toBe(true);
      expect(state.storiesNodeSame).toBe(true);
    }

    // توقف التمرير: يتوقفان في موضعهما (لا مؤقت ولا حركة مستقلة).
    const stopped = await readState(page);
    await page.waitForTimeout(280);
    const afterStop = await readState(page);
    expect(afterStop.scrollTop).toBeCloseTo(stopped.scrollTop, 0);
    expect(afterStop.barTop).toBeCloseTo(stopped.barTop, 0);
    expect(afterStop.stripTop).toBeCloseTo(stopped.stripTop, 0);
    expect(afterStop.hiddenClass).toBe(false);

    // العودة للأعلى تدريجياً: الشريط والقصص يعودان مع القائمة بلا قفزة.
    for (const top of [260, 120, 40, 0]) {
      await scrollWindowTo(page, top);
      const state = await expectAtScroll(page, top);
      expect(state.hiddenClass).toBe(false);
      expect(state.barTop).toBeCloseTo(-top, 0);
      expect(state.storiesNodeSame).toBe(true);
    }
    const back = await readState(page);
    // عند الأعلى: أول منشور يعود أسفل الشريط مباشرة (لا فراغ ولا تداخل).
    expect(back.barTop).toBeCloseTo(0, 0);
    expect(back.postTop).toBeCloseTo(firstPostTop, 0);
    expect(back.postTop).toBeGreaterThanOrEqual(back.barBottom - 1);
    expect(back.postTop - back.barBottom).toBeLessThanOrEqual(2);
    expect(back.storiesNodeSame).toBe(true);
    // شريط التنقل السفلي موجود في الرئيسية.
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('سحب التحديث من الأعلى يعمل ولا يتعارض مع التدفق الطبيعي', async ({ page }) => {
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

    // بعد التحديث في الأعلى: الشريط والقصص في التدفق الطبيعي بلا قفزة ولا فراغ.
    const state = await readState(page);
    expect(state.hiddenClass).toBe(false);
    expect(state.barPosition).toBe('relative');
    expect(state.spacerCount).toBe(0);
    expect(state.barTop).toBeCloseTo(-state.scrollTop, 0);
    expect(state.postTop).toBeGreaterThanOrEqual(state.barBottom - 1);
    expect(state.postTop - state.barBottom).toBeLessThanOrEqual(2);
  });

  test('الشريط السفلي في الرئيسية: يختفي بأول حركة للأسفل ويظهر بأول حركة للأعلى', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    expect((await readBottomNav(page)).hidden).toBe(false);

    // أي حركة للأسفل (تمرير محتوى لأسفل) تُخفيه فوراً وبلا حاجة للوصول لأعلى.
    await scrollWindowTo(page, 120);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    await scrollWindowTo(page, 240);
    await page.waitForTimeout(150);
    expect((await readBottomNav(page)).hidden, 'يبقى مخفياً أثناء الاستمرار للأسفل').toBe(true);

    // أول حركة للأعلى (ولو قصيرة جداً) تُظهره من أي موضع لا من الأعلى فقط.
    await scrollWindowTo(page, 234);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await scrollWindowTo(page, 180);
    await page.waitForTimeout(150);
    expect((await readBottomNav(page)).hidden, 'يبقى ظاهراً أثناء الاستمرار للأعلى').toBe(false);

    // انعكاس الاتجاه للأسفل يُخفيه فوراً مرة أخرى.
    await scrollWindowTo(page, 186);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    await scrollWindowTo(page, 260);
    await page.waitForTimeout(150);
    expect((await readBottomNav(page)).hidden).toBe(true);

    // الوصول إلى أعلى الصفحة يُظهره.
    await scrollWindowTo(page, 0);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);

    // الشريط العلوي في الرئيسية يبقى في تدفقه الطبيعي بلا تغيير.
    const topState = await readState(page);
    expect(topState.naturalFlowClass).toBe(true);
    expect(topState.hiddenClass).toBe(false);
    expect(topState.spacerCount).toBe(0);

    // قابل للنقر أثناء انتقال الإخفاء (pointer-events ليس none).
    await scrollWindowTo(page, 200);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    const hiddenNav = await readBottomNav(page);
    expect(hiddenNav.pointerEvents, 'قابل للنقر أثناء الانتقال').not.toBe('none');
    expect(hiddenNav.transitionDuration, 'انتقال خفيف لا صفر').not.toBe('0s');
    expect(errors).toEqual([]);
  });

  test('لمس الرئيسية: حركة قصيرة تكفي، والانعكاس فوري، وبلا قفزة في التمرير', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await scrollWindowTo(page, 300);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    const before = (await readBottomNav(page)).scrollTop;

    // حركة إصبع قصيرة جداً للأسفل من أي موضع تُظهر الشريط، والاستمرار يبقيه ظاهراً.
    const shown = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 220 },
      { type: 'touchmove', y: 221 },
    ]);
    test.skip(shown !== 'dispatched', `synthetic touch unavailable: ${shown}`);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await dispatchTouchSequence(page, [
      { type: 'touchmove', y: 280 },
      { type: 'touchmove', y: 330 },
      { type: 'touchend', y: 330 },
    ]);
    expect((await readBottomNav(page)).hidden, 'يبقى ظاهراً أثناء الاستمرار للأسفل').toBe(false);

    // حركة صاعدة واحدة تُخفيه، والاستمرار للأعلى يبقيه مخفياً.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 297 },
      { type: 'touchmove', y: 250 },
      { type: 'touchmove', y: 200 },
      { type: 'touchend', y: 200 },
    ]);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);

    // انعكاس الاتجاه إلى الأسفل يُظهره فوراً.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 204 },
      { type: 'touchmove', y: 240 },
      { type: 'touchend', y: 240 },
    ]);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    // إظهار/إخفاء الشريط لا يغيّر موضع تمرير الصفحة.
    expect((await readBottomNav(page)).scrollTop, 'بلا قفزة في التمرير').toBeCloseTo(before, 0);

    // نافذة/قائمة مفتوحة تمنع معالجة الإيماءة.
    await page.evaluate(() => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      dialog.id = 'bottom-nav-blocking-dialog';
      document.body.appendChild(dialog);
    });
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 250 },
      { type: 'touchend', y: 250 },
    ]);
    expect((await readBottomNav(page)).hidden, 'النافذة تمنع الإخفاء').toBe(false);
    await scrollWindowTo(page, 360);
    expect((await readBottomNav(page)).hidden, 'النافذة تمنع التمرير من تغيير الحالة').toBe(false);
    await page.evaluate(() => document.getElementById('bottom-nav-blocking-dialog')?.remove());
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 280 },
      { type: 'touchend', y: 280 },
    ]);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    expect(errors).toEqual([]);
  });

  test('الشريط السفلي في الرئيسية: تمرير حقيقي قصير من المنتصف وظل الزخم واللمس', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await scrollWindowTo(page, 300);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);

    // انخفاض scrollTop بمقدار 1px فقط من منتصف المحتوى يُظهره فوراً.
    await scrollWindowTo(page, 299);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await scrollWindowTo(page, 320);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);

    // أحداث scroll الناتجة عن اللمسة نفسها لا تلغي قرار touchmove.
    const shown = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 220 },
      { type: 'touchmove', y: 221 },
    ]);
    test.skip(shown !== 'dispatched', `synthetic touch unavailable: ${shown}`);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await scrollWindowTo(page, 340);
    await page.waitForTimeout(80);
    expect((await readBottomNav(page)).hidden, 'scroll اللمسة نفسها لا يخفي').toBe(false);

    // رفع الإصبع ثم زخم معاكس قصير لا يعيد الإخفاء خلافاً لاتجاه المستخدم.
    await dispatchTouchSequence(page, [{ type: 'touchend', y: 221 }]);
    await scrollWindowTo(page, 350);
    await page.waitForTimeout(60);
    expect((await readBottomNav(page)).hidden, 'الزخم المعاكس لا يخفي').toBe(false);

    // بعد انقضاء نافذة الزخم يعمل انعكاس التمرير الحقيقي.
    await page.waitForTimeout(220);
    await scrollWindowTo(page, 370);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    expect(errors).toEqual([]);
  });

  test('الشريط السفلي داخل عارض ريلز الرئيسية: الحاوية الحقيقية ليست حواراً مانعاً', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page, '?viewer=1');
    const viewer = page.locator('.feed-reel-viewer');
    await expect(viewer).toBeVisible();
    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.feed-reel-viewer');
      if (container) container.style.scrollSnapType = 'none';
    });
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    expect((await readBottomNav(page)).hidden).toBe(false);

    const readViewer = () => page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
      const container = document.querySelector<HTMLElement>('.feed-reel-viewer');
      if (!nav || !container) throw new Error('viewer or bottom nav is not mounted');
      return {
        hidden: nav.classList.contains('is-hidden'),
        scrollTop: container.scrollTop,
      };
    });
    const setViewerScroll = (top: number) => page.evaluate((value) => {
      const container = document.querySelector<HTMLElement>('.feed-reel-viewer');
      if (!container) throw new Error('feed reel viewer is not mounted');
      container.scrollTop = value;
    }, top);

    // أول تمرير في العارض يهيّئ خط الأساس عند تبدّل المصدر من window إلى
    // .feed-reel-viewer؛ نحرّك بعده حركة فعلية ثانية كي يظهر أثر الاتجاه يقيناً.
    await setViewerScroll(100);
    await page.waitForTimeout(60);
    await setViewerScroll(300);
    await expect.poll(async () => (await readViewer()).hidden, { timeout: 4_000 }).toBe(true);
    const before = await readViewer();
    const shown = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 220 },
      { type: 'touchmove', y: 221 },
    ], '.feed-reel-viewer');
    test.skip(shown !== 'dispatched', `synthetic touch unavailable: ${shown}`);
    await expect.poll(async () => (await readViewer()).hidden, { timeout: 4_000 }).toBe(false);
    expect((await readViewer()).scrollTop, 'إظهار الشريط لا يحرّك عارض الريلز')
      .toBeCloseTo(before.scrollTop, 0);
    await dispatchTouchSequence(page, [{ type: 'touchend', y: 221 }], '.feed-reel-viewer');
    await page.waitForTimeout(220);

    await setViewerScroll(320);
    await expect.poll(async () => (await readViewer()).hidden, { timeout: 4_000 }).toBe(true);
    await page.waitForTimeout(150);
    await setViewerScroll(319);
    await expect.poll(async () => (await readViewer()).hidden, { timeout: 4_000 }).toBe(false);

    // حوار حقيقي فوق العارض يمنع المعالجة، وليس العارض نفسه.
    await page.evaluate(() => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      dialog.id = 'feed-viewer-blocking-dialog';
      document.body.appendChild(dialog);
    });
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 250 },
      { type: 'touchend', y: 250 },
    ], '.feed-reel-viewer');
    expect((await readViewer()).hidden, 'الحوار الحقيقي يمنع الإخفاء').toBe(false);
    await page.evaluate(() => document.getElementById('feed-viewer-blocking-dialog')?.remove());
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 280 },
      { type: 'touchend', y: 280 },
    ], '.feed-reel-viewer');
    await expect.poll(async () => (await readViewer()).hidden, { timeout: 4_000 }).toBe(true);
    expect(errors).toEqual([]);
  });

  test('عارض ريلز الرئيسية على منشور غير الأول: الفتح لا يخفي الشريط والاتجاه الفعلي يتحكم', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    // المصدر يبدأ window ثم يصبح .feed-reel-viewer عند فتح العارض على المنشور الثالث.
    await openHarness(page, '?viewer=1&initialIndex=2');
    await expect(page.locator('.feed-reel-viewer')).toBeVisible();
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.feed-reel-viewer');
      if (container) container.style.scrollSnapType = 'none';
    });

    const readViewer = () => page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
      const container = document.querySelector<HTMLElement>('.feed-reel-viewer');
      if (!nav || !container) throw new Error('viewer or bottom nav is not mounted');
      return {
        hidden: nav.classList.contains('is-hidden'),
        scrollTop: container.scrollTop,
        clientHeight: container.clientHeight,
        renderedIds: Array.from(container.querySelectorAll<HTMLVideoElement>('video[data-aani-video-id]'))
          .map(video => video.getAttribute('data-aani-video-id')),
        windowScrollTop: Math.max(
          window.scrollY || 0,
          document.scrollingElement?.scrollTop || 0,
          document.documentElement.scrollTop || 0,
          document.body.scrollTop || 0,
        ),
      };
    });
    const setViewerScroll = (top: number) => page.evaluate((value) => {
      const container = document.querySelector<HTMLElement>('.feed-reel-viewer');
      if (!container) throw new Error('feed reel viewer is not mounted');
      container.scrollTop = value;
    }, top);

    // الموضع الابتدائي للعارض على initialIndex = 2 (المنشور الثالث).
    await expect.poll(async () => {
      const state = await readViewer();
      return state.clientHeight > 0 && state.scrollTop > 0;
    }, { timeout: 10_000 }).toBe(true);
    const initial = await readViewer();
    expect(initial.scrollTop).toBeCloseTo(initial.clientHeight * 2, 0);
    expect(initial.renderedIds).toEqual([
      'feed-viewer-reel-2',
      'feed-viewer-reel-3',
      'feed-viewer-reel-4',
    ]);
    // تبدّل المصدر من window إلى .feed-reel-viewer يهيّئ خط الأساس بالموضع
    // الابتدائي، فلا يُفسَّر فتح المنشور الثالث كحركة إخفاء.
    await page.waitForTimeout(140);
    const settled = await readViewer();
    expect(settled.scrollTop).toBeCloseTo(initial.scrollTop, 0);
    expect(settled.hidden, 'فتح العارض على منشور غير الأول لا يخفي الشريط').toBe(false);
    expect(settled.windowScrollTop, 'الشريط السفلي لا يحرّك نافذة الرئيسية').toBe(0);

    // حركة تمرير فعلية للأعلى (زيادة scrollTop) تُخفي الشريط، والاستمرار يبقيه مخفياً.
    await setViewerScroll(initial.scrollTop + 60);
    await expect.poll(async () => (await readViewer()).hidden, { timeout: 4_000 }).toBe(true);
    await setViewerScroll(initial.scrollTop + 120);
    await page.waitForTimeout(150);
    expect((await readViewer()).hidden, 'يبقى مخفياً أثناء الاستمرار للأعلى').toBe(true);

    // حركة تمرير فعلية للأسفل بمقدار 1px تُظهر الشريط فوراً.
    await setViewerScroll(initial.scrollTop + 119);
    await expect.poll(async () => (await readViewer()).hidden, { timeout: 4_000 }).toBe(false);
    expect((await readViewer()).renderedIds).toEqual([
      'feed-viewer-reel-2',
      'feed-viewer-reel-3',
      'feed-viewer-reel-4',
    ]);

    // حركة إصبع فعلية للأعلى (~scrollUp) تُخفيه، ثم حركة للأسفل تُظهره ويثبت.
    const shown = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 320 },
      { type: 'touchmove', y: 318 },
    ], '.feed-reel-viewer');
    test.skip(shown !== 'dispatched', `synthetic touch unavailable: ${shown}`);
    await expect.poll(async () => (await readViewer()).hidden, { timeout: 4_000 }).toBe(true);
    await dispatchTouchSequence(page, [
      { type: 'touchmove', y: 200 },
      { type: 'touchend', y: 200 },
    ], '.feed-reel-viewer');
    await page.waitForTimeout(150);
    expect((await readViewer()).hidden, 'يبقى مخفياً أثناء الاستمرار للأعلى').toBe(true);

    const beforeShow = await readViewer();
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ], '.feed-reel-viewer');
    await expect.poll(async () => (await readViewer()).hidden, { timeout: 4_000 }).toBe(false);
    await dispatchTouchSequence(page, [
      { type: 'touchmove', y: 290 },
      { type: 'touchend', y: 290 },
    ], '.feed-reel-viewer');
    await page.waitForTimeout(150);
    const afterShow = await readViewer();
    expect(afterShow.hidden, 'يظهر الشريط فوراً ويثبت').toBe(false);
    // معالجة الشريط لا تغيّر activeIndex (الشرائح المركّبة) ولا موضع تمرير العارض أو النافذة.
    expect(afterShow.renderedIds).toEqual([
      'feed-viewer-reel-2',
      'feed-viewer-reel-3',
      'feed-viewer-reel-4',
    ]);
    expect(afterShow.scrollTop, 'معالجة الشريط لا تنقل العارض').toBeCloseTo(beforeShow.scrollTop, 0);
    expect(afterShow.windowScrollTop).toBe(0);
    expect(errors).toEqual([]);
  });
});
