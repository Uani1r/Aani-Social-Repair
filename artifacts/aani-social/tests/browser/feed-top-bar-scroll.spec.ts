import { expect, test, type Page } from '@playwright/test';

import {
  clearRealTouchLog,
  installRealTouchProbe,
  openCdpTouch,
  readRealTouchLog,
} from './realTouchProbe';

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
const PAGE_SCROLLER = '#root';
const IDENTITY_TRANSFORM = /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/;
const HIDDEN_TRANSFORM = /^matrix\(0\.95, 0, 0, 0\.95,/;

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
    const pageScroller = document.getElementById('root');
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
        pageScroller?.scrollTop || 0,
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
  // مهلة استقرار مصدر التمرير عند فتح الصفحة قبل أي تمرير برمجي في الاختبار.
  await page.waitForTimeout(400);
}

async function navigateHarness(page: Page, nextPath: string): Promise<void> {
  await page.evaluate((targetPath) => {
    (window as unknown as {
      __feedScrollHarness?: { navigate?: (value: string) => void };
    }).__feedScrollHarness?.navigate?.(targetPath);
  }, nextPath);
  await expect.poll(
    () => page.evaluate(() => window.location.pathname),
    { timeout: 10_000 },
  ).toBe(nextPath);
}

async function scrollPageTo(page: Page, top: number): Promise<void> {
  // الرئيسية تُمرَّر عبر #root الفعلي (overflow-x: hidden عليه يجعل overflow-y
  // محسوباً auto، و.app-frame ذو ارتفاع ثابت والمحتوى يفيض داخله). ننتظر حدث
  // scroll الحقيقي على #root وإطارين بعد تطبيق الموضع حتى لا تندمج خطوتان
  // متتاليتان في حدث واحد (WebKit) فتختلّ عتبة الـ8px.
  await page.evaluate(({ selector, value }) => new Promise<void>((resolve, reject) => {
    const scroller = document.querySelector<HTMLElement>(selector);
    if (!(scroller instanceof HTMLElement)) {
      reject(new Error(`page scroller ${selector} is not mounted`));
      return;
    }
    if (scroller.scrollHeight <= scroller.clientHeight) {
      reject(new Error(`page scroller ${selector} is not scrollable`));
      return;
    }
    if (Math.abs(scroller.scrollTop - value) <= 1) {
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      scroller.removeEventListener('scroll', onScroll);
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
    };
    const onScroll = (event: Event) => {
      if (event.target !== scroller) return;
      if (Math.abs(scroller.scrollTop - value) <= 1) finish();
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    scroller.scrollTop = value;
    window.setTimeout(finish, 500);
  }), { selector: PAGE_SCROLLER, value: top });
}

/** الشريط السفلي: ثابت ظاهر بلا is-hidden، وقابل للنقر، وقياساته الهندسية. */
async function readBottomNav(page: Page) {
  return page.evaluate(() => {
    const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
    if (!nav) throw new Error('bottom nav is not mounted');
    const style = window.getComputedStyle(nav);
    const rect = nav.getBoundingClientRect();
    const links = Array.from(nav.querySelectorAll<HTMLElement>('a'));
    return {
      hidden: nav.classList.contains('is-hidden'),
      pointerEvents: style.pointerEvents,
      opacity: style.opacity,
      transform: style.transform,
      transitionDuration: style.transitionDuration,
      transitionProperty: style.transitionProperty,
      transitionTimingFunction: style.transitionTimingFunction,
      willChange: style.willChange,
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      bodyClass: document.body.className,
      visible: rect.bottom > 0 && rect.top < window.innerHeight,
      layoutWidth: nav.offsetWidth,
      layoutHeight: nav.offsetHeight,
      rect: { x: rect.x, y: rect.y, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height },
      linksCount: links.length,
      linkRects: links.map(link => {
        const box = link.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom, left: box.left, right: box.right };
      }),
      scrollTop: Math.max(
        window.scrollY || 0,
        document.scrollingElement?.scrollTop || 0,
        document.documentElement.scrollTop || 0,
        document.body.scrollTop || 0,
        document.getElementById('root')?.scrollTop || 0,
      ),
    };
  });
}

async function dispatchTouchSequence(
  page: Page,
  moves: Array<{ type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel'; y: number; x?: number }>,
  targetSelector = 'body',
): Promise<string> {
  return page.evaluate(({ steps, selector }) => {
    const target = document.querySelector<HTMLElement>(selector) ?? document.body;
    const makeTouch = (clientY: number, clientX: number): Touch => {
      if (typeof Touch === 'function') {
        try {
          return new Touch({ identifier: 1, target, clientX, clientY });
        } catch {
          // WebKit يعرّف Touch بلا مُنشئ عام: نكمل بكائن لمس ثم نضبط خصائص الحدث.
        }
      }
      return { identifier: 1, target, clientX, clientY } as unknown as Touch;
    };
    const dispatchOne = (type: string, clientY: number, clientX: number, visible: boolean) => {
      const touch = makeTouch(clientY, clientX);
      const touches = visible ? [touch] : [];
      try {
        target.dispatchEvent(new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: [touch],
        }));
        return;
      } catch {
        // WebKit قد يرفض كائن Touch غير أصلي في مُنشئ TouchEvent: نبني الحدث
        // ونضبط قوائم اللمس عليه مباشرة، فيصل بالترتيب نفسه إلى المستمعين.
      }
      let event: Event;
      try {
        event = new TouchEvent(type, { bubbles: true, cancelable: true });
      } catch {
        event = new Event(type, { bubbles: true, cancelable: true });
      }
      Object.defineProperty(event, 'touches', { value: touches });
      Object.defineProperty(event, 'targetTouches', { value: touches });
      Object.defineProperty(event, 'changedTouches', { value: [touch] });
      target.dispatchEvent(event);
    };
    try {
      for (const step of steps) {
        const visible = step.type !== 'touchend' && step.type !== 'touchcancel';
        dispatchOne(step.type, step.y, step.x ?? 80, visible);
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
      await scrollPageTo(page, top);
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
      await scrollPageTo(page, top);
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

  test('الشريط السفلي في الرئيسية يظهر عند الأعلى ويختفي لأسفل ويظهر لأعلى وفق العتبات', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    const initialNav = await readBottomNav(page);
    expect(initialNav.hidden).toBe(false);
    expect(initialNav.linksCount).toBe(5);
    expect(initialNav.pointerEvents).not.toBe('none');
    expect(initialNav.transform).toMatch(IDENTITY_TRANSFORM);
    expect(initialNav.opacity).toBe('1');
    // القيم المرجعية الحرفية للحركة.
    expect(initialNav.transitionDuration).toBe('0.48s, 0.408s');
    expect(initialNav.transitionProperty).toBe('transform, opacity');
    expect(initialNav.transitionTimingFunction).toBe('cubic-bezier(0.22, 1, 0.36, 1), ease');
    expect(initialNav.willChange).toBe('transform, opacity');

    const expectShown = async (label: string) => {
      await expect.poll(
        async () => {
          const nav = await readBottomNav(page);
          return {
            hidden: nav.hidden,
            visible: nav.visible,
            opacity: nav.opacity,
            pointerEvents: nav.pointerEvents,
            transform: nav.transform,
            linksCount: nav.linksCount,
            layoutWidth: nav.layoutWidth,
            layoutHeight: nav.layoutHeight,
          };
        },
        { timeout: 5_000 },
      ).toEqual({
        hidden: false,
        visible: true,
        opacity: '1',
        pointerEvents: 'auto',
        transform: expect.stringMatching(IDENTITY_TRANSFORM),
        linksCount: 5,
        layoutWidth: initialNav.layoutWidth,
        layoutHeight: initialNav.layoutHeight,
      });
      const nav = await readBottomNav(page);
      expect(nav.rect.width, `${label}: العرض ثابت`).toBeCloseTo(initialNav.rect.width, 1);
      expect(nav.rect.height, `${label}: الارتفاع ثابت`).toBeCloseTo(initialNav.rect.height, 1);
      expect(nav.rect.x, `${label}: الموضع الأفقي ثابت`).toBeCloseTo(initialNav.rect.x, 1);
      expect(nav.rect.y, `${label}: الموضع الرأسي ثابت`).toBeCloseTo(initialNav.rect.y, 1);
      return nav;
    };

    const expectHidden = async (label: string) => {
      await expect.poll(
        async () => {
          const nav = await readBottomNav(page);
          return {
            hidden: nav.hidden,
            visible: nav.visible,
            opacity: nav.opacity,
            pointerEvents: nav.pointerEvents,
            transform: nav.transform,
            linksCount: nav.linksCount,
            layoutWidth: nav.layoutWidth,
            layoutHeight: nav.layoutHeight,
          };
        },
        { timeout: 5_000 },
      ).toEqual({
        hidden: true,
        visible: false,
        opacity: '0',
        pointerEvents: 'none',
        transform: expect.stringMatching(HIDDEN_TRANSFORM),
        linksCount: 5,
        layoutWidth: initialNav.layoutWidth,
        layoutHeight: initialNav.layoutHeight,
      });
      return readBottomNav(page);
    };

    // ضمن أول 40px يبقى ظاهراً حتى لو تحرّك أكثر من 8px.
    await scrollPageTo(page, 39);
    await expectShown('ضمن أول 40px');

    // بعد تجاوز 40px: حركة أقل من 8px لا تخفيه.
    await scrollPageTo(page, 45);
    await page.waitForTimeout(100);
    await expectShown('حركة أقل من 8px بعد 40px');

    // حركة لأسفل تتجاوز 8px بعد 40px تخفيه.
    await scrollPageTo(page, 55);
    await expectHidden('تمرير لأسفل أكثر من 8px');

    // حركة لأعلى أقل من 8px لا تعيده (لا يزال مخفياً).
    await scrollPageTo(page, 50);
    await page.waitForTimeout(100);
    await expectHidden('حركة أقل من 8px لأعلى');

    // العودة إلى أقل من 40px تُظهره.
    await scrollPageTo(page, 30);
    await expectShown('العودة إلى أقل من 40px');

    // عند 45px يختفي، ثم 39px (<40) يُظهره فوراً دون انتظار عتبة 8px.
    await scrollPageTo(page, 45);
    await expectHidden('إخفاء عند 45px');
    await scrollPageTo(page, 39);
    await expectShown('أقل من 40px يظهر دون انتظار 8px');

    // التمرير للأعلى بأكثر من 8px يعيده.
    await scrollPageTo(page, 300);
    await expectHidden('الإخفاء عند 300px');
    await scrollPageTo(page, 280);
    await expectShown('التمرير لأعلى أكثر من 8px يعيده');

    // الشريط العلوي في الرئيسية بقي في تدفقه الطبيعي بلا تغيير.
    const topState = await readState(page);
    expect(topState.naturalFlowClass).toBe(true);
    expect(topState.hiddenClass).toBe(false);
    expect(topState.spacerCount).toBe(0);

    // العودة إلى الأعلى تُظهر الشريط السفلي بلا أخطاء.
    await scrollPageTo(page, 0);
    await expectShown('العودة إلى أعلى الصفحة');
    expect(errors).toEqual([]);
  });

  test('الشريط السفلي داخل عارض ريلز الرئيسية يبقى ظاهراً وثابتاً أثناء التمرير', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page, '?viewer=1');
    await expect(page.locator('.feed-reel-viewer')).toBeVisible();
    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.feed-reel-viewer');
      if (container) container.style.scrollSnapType = 'none';
    });
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    const initialNav = await readBottomNav(page);
    expect(initialNav.hidden).toBe(false);

    const readViewer = () => page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
      const container = document.querySelector<HTMLElement>('.feed-reel-viewer');
      if (!nav || !container) throw new Error('viewer or bottom nav is not mounted');
      const rect = nav.getBoundingClientRect();
      return {
        hidden: nav.classList.contains('is-hidden'),
        scrollTop: container.scrollTop,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      };
    });
    const setViewerScroll = (top: number) => page.evaluate((value) => {
      const container = document.querySelector<HTMLElement>('.feed-reel-viewer');
      if (!container) throw new Error('feed reel viewer is not mounted');
      container.scrollTop = value;
    }, top);

    for (const top of [100, 300, 180]) {
      await setViewerScroll(top);
      await page.waitForTimeout(80);
      const state = await readViewer();
      expect(state.hidden, `تمرير العارض إلى ${top}: بلا is-hidden`).toBe(false);
      expect(state.rect.x).toBeCloseTo(initialNav.rect.x, 1);
      expect(state.rect.y).toBeCloseTo(initialNav.rect.y, 1);
      expect(state.rect.width).toBeCloseTo(initialNav.rect.width, 1);
      expect(state.rect.height).toBeCloseTo(initialNav.rect.height, 1);
    }

    // اللمس والزخم في العارض لا يخفيان الشريط ولا يحرّكان تمرير العارض.
    const before = await readViewer();
    const dispatched = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 240 },
      { type: 'touchend', y: 240 },
    ], '.feed-reel-viewer');
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    const afterTouch = await readViewer();
    expect(afterTouch.hidden).toBe(false);
    expect(afterTouch.scrollTop).toBeCloseTo(before.scrollTop, 0);
    await setViewerScroll(before.scrollTop + 40);
    await page.waitForTimeout(80);
    expect((await readViewer()).hidden).toBe(false);
    expect(errors).toEqual([]);
  });

  test('الشريط السفلي يبقى ثابتاً في الواجهات الغامرة وتحديث DOM والتنقل', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    const initialNav = await readBottomNav(page);
    expect(initialNav.hidden).toBe(false);

    // تحديث DOM لا يغيّر الشريط.
    await page.evaluate(() => {
      const extra = document.createElement('div');
      extra.id = 'nav-mutation-probe';
      document.body.appendChild(extra);
    });
    await page.waitForTimeout(80);
    expect((await readBottomNav(page)).hidden).toBe(false);
    await page.evaluate(() => document.getElementById('nav-mutation-probe')?.remove());

    // شاشة غامرة (قصة): لا قاعدة إخفاء للشريط السفلي بعد الآن.
    await page.evaluate(() => document.body.classList.add('aani-immersive'));
    await page.waitForTimeout(60);
    const immersive = await readBottomNav(page);
    expect(immersive.hidden, 'الواجهة الغامرة لا تضيف is-hidden').toBe(false);
    expect(immersive.opacity).toBe('1');
    expect(immersive.transform).toMatch(IDENTITY_TRANSFORM);
    expect(immersive.pointerEvents).not.toBe('none');
    expect(immersive.rect.y).toBeCloseTo(initialNav.rect.y, 1);
    await page.evaluate(() => document.body.classList.remove('aani-immersive'));

    // التنقل بين الرئيسية والريلز لا يضيف is-hidden ويبقي الشريط في موضعه.
    await navigateHarness(page, '/reels');
    await page.waitForTimeout(400);
    expect((await readBottomNav(page)).hidden).toBe(false);
    expect((await readBottomNav(page)).rect.y).toBeCloseTo(initialNav.rect.y, 1);
    await navigateHarness(page, '/feed');
    await page.waitForTimeout(400);
    const back = await readBottomNav(page);
    expect(back.hidden).toBe(false);
    expect(back.rect.y).toBeCloseTo(initialNav.rect.y, 1);
    expect(back.pointerEvents).not.toBe('none');
    // بعد التنقل ما زال مستمع التمرير واحداً وفعالاً: إخفاء ثم إظهار بلا أخطاء.
    await scrollPageTo(page, 240);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(true);
    await scrollPageTo(page, 220);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(false);
    await scrollPageTo(page, 0);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(false);
    expect(errors).toEqual([]);
  });

  test('الانتقال بين الرئيسية والريلز يعيد تهيئة مصدر التمرير بلا قفزة خاطئة', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);

    const setReelsScroll = (top: number) => page.evaluate((value) => {
      const container = document.querySelector<HTMLElement>('.reels-container[data-reels-page-scroller="true"]');
      if (!container) throw new Error('reels page container is not mounted');
      container.scrollTop = value;
    }, top);

    // في الرئيسية: النزول إلى 200 يخفي الشريط.
    await scrollPageTo(page, 200);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(true);

    // إلى الريلز: خط الأساس من حاوية الريلز (0)، فنزول 80 يبقي الإخفاء
    // (خط أساس قديم 200 كان سيعطي دلتا سالبة ويظهره خطأً).
    await navigateHarness(page, '/reels');
    await page.waitForTimeout(150);
    await expect(page.locator('.reels-container[data-reels-page-scroller="true"]')).toBeVisible();
    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.reels-container[data-reels-page-scroller="true"]');
      if (container) container.style.scrollSnapType = 'none';
    });
    await setReelsScroll(80);
    await page.waitForTimeout(100);
    expect((await readBottomNav(page)).hidden, 'نزول الريلز من خط أساس جديد يبقي الشريط مخفياً').toBe(true);
    await setReelsScroll(70);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(false);

    await setReelsScroll(300);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(true);

    // العودة إلى الرئيسية: خط الأساس من تمرير المستند الحالي، فنزول 60 إلى 260
    // يخفي (خط أساس الريلز القديم 300 كان سيعطي دلتا سالبة ويظهره خطأً).
    await navigateHarness(page, '/feed');
    await page.waitForTimeout(150);
    await scrollPageTo(page, 260);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(true);
    await scrollPageTo(page, 240);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(false);
    expect(errors).toEqual([]);
  });

  test('لا تتراكم مستمعات scroll عند التنقل ولا يبقى مستمع حاوية الريلز السابقة', async ({ page }) => {
    await page.addInitScript(() => {
      const counts = new WeakMap<EventTarget, Record<string, number>>();
      const keyFor = (type: string, options?: boolean | AddEventListenerOptions) => {
        const capture = typeof options === 'boolean' ? options : Boolean(options && options.capture);
        return `${type}:${capture}`;
      };
      const originalAdd = EventTarget.prototype.addEventListener;
      const originalRemove = EventTarget.prototype.removeEventListener;
      const bump = (target: EventTarget, key: string, delta: number) => {
        let map = counts.get(target);
        if (!map) {
          map = {};
          counts.set(target, map);
        }
        map[key] = (map[key] || 0) + delta;
      };
      EventTarget.prototype.addEventListener = function (
        this: EventTarget,
        type: string,
        listener: EventListenerOrEventListenerObject | null,
        options?: boolean | AddEventListenerOptions,
      ) {
        if (type === 'scroll') bump(this, keyFor(type, options), 1);
        return originalAdd.call(this, type, listener, options);
      };
      EventTarget.prototype.removeEventListener = function (
        this: EventTarget,
        type: string,
        listener: EventListenerOrEventListenerObject | null,
        options?: boolean | AddEventListenerOptions,
      ) {
        if (type === 'scroll') bump(this, keyFor(type, options), -1);
        return originalRemove.call(this, type, listener, options);
      };
      (window as unknown as { __scrollListenerCount?: (target: EventTarget) => number })
        .__scrollListenerCount = (target: EventTarget) => {
          const map = counts.get(target);
          if (!map) return 0;
          return Object.entries(map)
            .filter(([key]) => key.startsWith('scroll:'))
            .reduce((sum, [, value]) => sum + value, 0);
        };
      (window as unknown as {
        __scrollListenerKeyCount?: (target: EventTarget, type: string, capture: boolean) => number;
      }).__scrollListenerKeyCount = (target: EventTarget, type: string, capture: boolean) => {
        const map = counts.get(target);
        return map ? map[`${type}:${capture}`] || 0 : 0;
      };
    });

    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);

    const readCounts = () => page.evaluate(() => {
      const get = (window as unknown as { __scrollListenerCount?: (target: EventTarget) => number })
        .__scrollListenerCount;
      const getKey = (window as unknown as {
        __scrollListenerKeyCount?: (target: EventTarget, type: string, capture: boolean) => number;
      }).__scrollListenerKeyCount;
      const container = document.querySelector<HTMLElement>('.reels-container[data-reels-page-scroller="true"]');
      const root = document.getElementById('root');
      const oldContainer = (window as unknown as { __trackedReelsContainer?: Element | null })
        .__trackedReelsContainer ?? null;
      return {
        window: get ? get(window) : -1,
        document: get ? get(document) : -1,
        documentCapture: getKey ? getKey(document, 'scroll', true) : -1,
        windowBubble: getKey ? getKey(window, 'scroll', false) : -1,
        root: root && get ? get(root) : null,
        container: container && get ? get(container) : null,
        oldContainer: oldContainer && get ? get(oldContainer) : null,
      };
    });

    const baseline = await readCounts();
    expect(baseline.window).toBeGreaterThan(0);
    expect(baseline.documentCapture, 'مستمع document في مرحلة capture موجود').toBeGreaterThanOrEqual(1);
    expect(baseline.windowBubble, 'مستمع window السلبي موجود إلى جانبه').toBeGreaterThanOrEqual(1);
    expect(baseline.root, 'مستمع scroll على #root موجود').toBeGreaterThan(1);

    for (let round = 0; round < 3; round += 1) {
      await navigateHarness(page, '/reels');
      await page.waitForTimeout(120);
      const onReels = await readCounts();
      expect(onReels.container, `الدورة ${round + 1}: مستمع واحد على حاوية الريلز`).toBe(1);
      expect(
        onReels.root,
        `الدورة ${round + 1}: أُزيل مستمع #root الذي ربطه Shell عند الانتقال إلى الريلز`,
      ).toBe(baseline.root - 1);
      await page.evaluate(() => {
        (window as unknown as { __trackedReelsContainer?: Element | null }).__trackedReelsContainer =
          document.querySelector('.reels-container[data-reels-page-scroller="true"]');
      });

      await navigateHarness(page, '/feed');
      await page.waitForTimeout(120);
      const backOnFeed = await readCounts();
      expect(backOnFeed.window, `الدورة ${round + 1}: لا تراكم على window`).toBe(baseline.window);
      expect(backOnFeed.document, `الدورة ${round + 1}: لا تراكم على document`).toBe(baseline.document);
      expect(backOnFeed.documentCapture, `الدورة ${round + 1}: مستمع document capture واحد`).toBe(baseline.documentCapture);
      expect(backOnFeed.root, `الدورة ${round + 1}: مستمع #root يعود واحداً بلا تراكم`).toBe(baseline.root);
      expect(backOnFeed.oldContainer, `الدورة ${round + 1}: أُزيل مستمع حاوية الريلز السابقة`).toBe(0);
    }
    expect(errors).toEqual([]);
  });

  test('الرئيسية تقرأ موضع التمرير من #root حتى لو أعاد window.scrollY الصفر', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await page.evaluate(() => {
      Object.defineProperty(window, 'scrollY', { configurable: true, get: () => 0 });
      Object.defineProperty(window, 'pageYOffset', { configurable: true, get: () => 0 });
    });

    await scrollPageTo(page, 200);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(true);
    await scrollPageTo(page, 170);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(false);
    expect(errors).toEqual([]);
  });

  test('الرئيسية: مستمع scroll مباشر على #root وتجاهل العناصر الداخلية بلا اهتزاز', async ({ page, browserName }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await page.addInitScript(() => {
      const originalAdd = EventTarget.prototype.addEventListener;
      const registrations: Array<{ target: string; capture: boolean; passive: boolean }> = [];
      const targetName = (target: EventTarget) => {
        if (target === window) return 'window';
        if (target === document) return 'document';
        if (target instanceof Element) return target.id ? `#${target.id}` : target.tagName.toLowerCase();
        return 'other';
      };
      EventTarget.prototype.addEventListener = function (
        this: EventTarget,
        type: string,
        listener: EventListenerOrEventListenerObject | null,
        options?: boolean | AddEventListenerOptions,
      ) {
        if (type === 'scroll') {
          registrations.push({
            target: targetName(this),
            capture: typeof options === 'boolean' ? options : Boolean(options && options.capture),
            passive: typeof options === 'object' && options !== null ? Boolean(options.passive) : false,
          });
        }
        return originalAdd.call(this, type, listener, options);
      };
      (window as unknown as {
        __shellScrollRegistrations?: Array<{ target: string; capture: boolean; passive: boolean }>;
      }).__shellScrollRegistrations = registrations;
    });
    await openHarness(page);
    const registrations = await page.evaluate(() => (
      (window as unknown as {
        __shellScrollRegistrations?: Array<{ target: string; capture: boolean; passive: boolean }>;
      }).__shellScrollRegistrations ?? []
    ));
    expect(
      registrations.some(item => item.target === 'document' && item.capture && item.passive),
      'مستمع document في مرحلة capture سلبي',
    ).toBe(true);
    expect(
      registrations.some(item => item.target === 'window' && !item.capture && item.passive),
      'مستمع window السلبي إلى جانبه',
    ).toBe(true);
    expect(
      registrations.some(item => item.target === '#root' && !item.capture && item.passive),
      'مستمع مباشر على حاوية التمرير الفعلية (#root) كما في حاوية الريلز',
    ).toBe(true);

    await installRealTouchProbe(page);
    await page.evaluate(() => {
      const inner = document.createElement('div');
      inner.id = 'unrelated-inner-scroller';
      Object.assign(inner.style, {
        position: 'fixed',
        left: '0',
        top: '0',
        width: '80px',
        height: '80px',
        overflow: 'auto',
        zIndex: '9999',
        background: '#333',
      });
      for (let index = 0; index < 20; index += 1) {
        const row = document.createElement('div');
        row.style.height = '40px';
        row.textContent = `صف ${index + 1}`;
        inner.appendChild(row);
      }
      document.body.appendChild(inner);
      inner.scrollTop = 300;
    });
    await page.waitForTimeout(150);
    expect((await readBottomNav(page)).hidden, 'تمرير عنصر داخلي غير مرتبط لا يخفي الشريط').toBe(false);

    await page.evaluate(() => {
      (window as unknown as { __navClassMutations?: number }).__navClassMutations = 0;
      const nav = document.querySelector('nav.mobile-nav');
      if (!nav) throw new Error('bottom nav is not mounted');
      new MutationObserver(() => {
        const host = window as unknown as { __navClassMutations?: number };
        host.__navClassMutations = (host.__navClassMutations ?? 0) + 1;
      }).observe(nav, { attributes: true, attributeFilter: ['class'] });
    });

    await page.evaluate(() => {
      (window as unknown as { __homeScrollTargets?: string[] }).__homeScrollTargets = [];
      document.addEventListener('scroll', event => {
        const host = window as unknown as { __homeScrollTargets?: string[] };
        const target = event.target;
        const label = target === window
          ? 'window'
          : target === document
            ? 'document'
            : target instanceof Element
              ? (target.id ? `#${target.id}` : target.tagName.toLowerCase())
              : 'other';
        host.__homeScrollTargets?.push(label);
      }, { capture: true, passive: true });
    });
    await clearRealTouchLog(page);
    await scrollPageTo(page, 220);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(true);
    await page.waitForTimeout(200);
    const rootScrollTargets = await page.evaluate(() => (
      (window as unknown as { __homeScrollTargets?: string[] }).__homeScrollTargets ?? []
    ));
    expect(rootScrollTargets.length, 'وصل حدث scroll فعلي من مصدر تمرير الرئيسية').toBeGreaterThan(0);
    expect(
      rootScrollTargets.every(target => target === '#root'),
      `هدف حدث scroll هو #root وحده لا المستند ولا عنصر داخلي (${browserName})`,
    ).toBe(true);
    const downLog = (await readRealTouchLog(page)).filter(entry => entry.kind === 'scroll');
    expect(downLog.length).toBeGreaterThan(0);
    expect(downLog.every(entry => entry.trusted), 'أحداث التمرير حقيقية وموثوقة').toBe(true);
    const mutationsAfterDown = await page.evaluate(() => (
      (window as unknown as { __navClassMutations?: number }).__navClassMutations ?? 0
    ));
    expect(mutationsAfterDown, 'الحدث الواحد يغيّر حالة الشريط مرة واحدة بلا اهتزاز').toBe(1);

    // تمرير عنصر داخلي أثناء إخفاء الشريط لا يعيده ولا يُغيِّر حالته.
    await page.evaluate(() => {
      const inner = document.getElementById('unrelated-inner-scroller');
      if (inner) inner.scrollTop = 120;
    });
    await page.waitForTimeout(150);
    expect((await readBottomNav(page)).hidden, 'تمرير عنصر داخلي أثناء الإخفاء لا يُظهر الشريط').toBe(true);

    await clearRealTouchLog(page);
    await scrollPageTo(page, 190);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(false);
    await page.waitForTimeout(200);
    const mutationsAfterUp = await page.evaluate(() => (
      (window as unknown as { __navClassMutations?: number }).__navClassMutations ?? 0
    ));
    expect(mutationsAfterUp, 'الرجوع لأعلى يعيد الشريط بلا تكرار أو تذبذب').toBe(2);
    expect(errors).toEqual([]);
  });

});

// ============================================================================
// الشريط السفلي: قياسات الهاتف 390px واللمس الحقيقي والعجلة الحقيقية.
// يظهر عند أعلى الصفحة ويختفي/يظهر وفق عتبات التمرير، والتمرير الأصلي باقٍ.
// ============================================================================
test.describe('الشريط السفلي الثابت: قياسات هاتف 390px', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('الفقاعة: الارتفاع المصغّر من الأعلى وصف العناصر في مكانه وحركة الإخفاء والإظهار', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);

    const readGeometry = () => page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
      if (!nav) throw new Error('bottom nav is not mounted');
      const navStyle = getComputedStyle(nav);
      const navRect = nav.getBoundingClientRect();
      const links = Array.from(nav.querySelectorAll<HTMLElement>('a'));
      const firstIcon = links[0]?.querySelector<SVGElement>('svg');
      const firstLabel = links[0]?.querySelector<HTMLElement>('span:last-child');
      const iconBox = firstIcon?.getBoundingClientRect() ?? null;
      const labelStyle = firstLabel ? getComputedStyle(firstLabel) : null;
      const linkRects = links.map(link => {
        const rect = link.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
      });
      return {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        hidden: nav.classList.contains('is-hidden'),
        nav: {
          left: navRect.left,
          right: navRect.right,
          top: navRect.top,
          bottom: navRect.bottom,
          width: navRect.width,
          height: navRect.height,
        },
        layout: {
          width: nav.offsetWidth,
          height: nav.offsetHeight,
        },
        style: {
          position: navStyle.position,
          paddingTop: navStyle.paddingTop,
          paddingBottom: navStyle.paddingBottom,
          borderTopWidth: navStyle.borderTopWidth,
          borderBottomWidth: navStyle.borderBottomWidth,
          borderRadius: navStyle.borderTopLeftRadius,
          pointerEvents: navStyle.pointerEvents,
          transform: navStyle.transform,
          opacity: navStyle.opacity,
          transitionDuration: navStyle.transitionDuration,
          transitionProperty: navStyle.transitionProperty,
          transitionTimingFunction: navStyle.transitionTimingFunction,
          willChange: navStyle.willChange,
        },
        linksCount: links.length,
        labels: links.map(link => (link.querySelector('span:last-child')?.textContent ?? '').trim()),
        hrefs: links.map(link => link.getAttribute('href')),
        linkRects,
        icon: iconBox ? { width: iconBox.width, height: iconBox.height } : null,
        labelFontSize: labelStyle?.fontSize ?? null,
        firstLinkGapBelow: navRect.bottom - (linkRects[0]?.bottom ?? navRect.bottom),
        firstLinkGapAbove: (linkRects[0]?.top ?? navRect.bottom) - navRect.top,
      };
    });

    const geometry = await readGeometry();
    expect(geometry.viewport).toEqual({ width: 390, height: 844 });
    expect(geometry.hidden).toBe(false);
    // الشريط بعرض min(92vw, 26rem) = 358.8px، والحافة السفلية ملتصقة بأسفل الشاشة.
    expect(geometry.nav.width).toBeCloseTo(358.8, 1);
    expect(geometry.nav.bottom).toBeCloseTo(844, 1);
    expect(geometry.nav.left).toBeCloseTo((390 - 358.8) / 2, 1);
    // الحشوة العلوية والسفلية 4px والحد 1px: ارتفاع مضغوط مع إبقاء الحافة السفلية.
    expect(geometry.style.position).toBe('fixed');
    expect(parseFloat(geometry.style.paddingTop)).toBeCloseTo(4, 1);
    expect(parseFloat(geometry.style.paddingBottom)).toBeCloseTo(4, 1);
    expect(parseFloat(geometry.style.borderTopWidth)).toBeCloseTo(1, 1);
    expect(parseFloat(geometry.style.borderBottomWidth)).toBeCloseTo(1, 1);
    expect(geometry.style.pointerEvents).not.toBe('none');
    expect(geometry.style.opacity).toBe('1');
    expect(geometry.style.transform).toMatch(IDENTITY_TRANSFORM);
    expect(geometry.style.transitionDuration).toBe('0.48s, 0.408s');
    expect(geometry.style.transitionProperty).toBe('transform, opacity');
    expect(geometry.style.transitionTimingFunction).toBe('cubic-bezier(0.22, 1, 0.36, 1), ease');
    expect(geometry.style.willChange).toBe('transform, opacity');
    // صف العناصر الخمسة كما هو: الترتيب والتسميات والأيقونة 19px والخط 10px.
    expect(geometry.linksCount).toBe(5);
    expect(geometry.labels).toEqual(['الرئيسية', 'ريلز', 'البحث', 'الرسائل', 'ملفي']);
    expect(geometry.hrefs).toEqual(['/feed', '/reels', '/search', '/messages', '/profile']);
    expect(geometry.icon).not.toBeNull();
    expect(geometry.icon!.width).toBeCloseTo(19, 1);
    expect(geometry.icon!.height).toBeCloseTo(19, 1);
    expect(parseFloat(geometry.labelFontSize ?? '0')).toBeCloseTo(10, 1);
    // المساحة الفارغة أسفل العناصر صارت 5px (حد 1 + حشوة 4) بدل 9px سابقاً.
    expect(geometry.firstLinkGapBelow).toBeCloseTo(5, 1);
    expect(geometry.firstLinkGapAbove).toBeCloseTo(5, 1);
    // ارتفاع الفقاعة المرئي ثابت ومضغوط ومطابق لمحتوى الصف والحشوتين والحدين.
    const linkHeight = geometry.linkRects[0].bottom - geometry.linkRects[0].top;
    expect(geometry.nav.height).toBeCloseTo(linkHeight + 5 + 5, 1);
    expect(geometry.nav.height).toBeLessThanOrEqual(62);
    // الصف داخل الفقاعة كما هو: خمسة عناصر كلها داخل الحدود وبلا تغيير في العرض.
    expect(geometry.linkRects.every(rect => rect.left >= geometry.nav.left - 0.5)).toBe(true);
    expect(geometry.linkRects.every(rect => rect.right <= geometry.nav.right + 0.5)).toBe(true);
    expect(geometry.linkRects[0].top).toBeCloseTo(geometry.nav.bottom - 5 - linkHeight, 1);
    expect(geometry.layout.width).toBeCloseTo(358.8, 0);
    expect(geometry.layout.height).toBeCloseTo(geometry.nav.height, 0);
    expect(errors).toEqual([]);
  });

  test('النقر على روابط الشريط يعمل والشريط يخفي ويظهر بتمرير الريلز', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    const before = await readBottomNav(page);
    expect(before.hidden).toBe(false);

    const reelsLink = page.locator(`${BOTTOM_NAV} a[href="/reels"]`);
    await reelsLink.click();
    await expect.poll(() => page.evaluate(() => window.location.pathname), { timeout: 10_000 })
      .toBe('/reels');
    await expect(page.locator('.reels-container')).toBeVisible();
    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (container) container.style.scrollSnapType = 'none';
    });
    const setReelsScroll = (top: number) => page.evaluate((value) => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (!container) throw new Error('reels container is not mounted');
      container.scrollTop = value;
    }, top);
    await setReelsScroll(200);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(true);
    await setReelsScroll(140);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(false);
    await expect.poll(async () => (await readBottomNav(page)).transform, { timeout: 4_000 })
      .toMatch(IDENTITY_TRANSFORM);
    const inReels = await readBottomNav(page);
    expect(inReels.rect.y).toBeCloseTo(before.rect.y, 1);
    expect(inReels.pointerEvents).not.toBe('none');

    const feedLink = page.locator(`${BOTTOM_NAV} a[href="/feed"]`);
    await feedLink.click();
    await expect.poll(() => page.evaluate(() => window.location.pathname), { timeout: 10_000 })
      .toBe('/feed');
    await page.waitForTimeout(120);
    const back = await readBottomNav(page);
    expect(back.hidden).toBe(false);
    expect(back.rect.y).toBeCloseTo(before.rect.y, 1);
    expect(errors).toEqual([]);
  });

  test('#root هو حاوية تمرير الرئيسية الفعلية والشريط يتبع scrollTop الخاص به', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);

    const layout = await page.evaluate(() => {
      const root = document.getElementById('root');
      if (!(root instanceof HTMLElement)) throw new Error('#root is not mounted');
      return {
        scrollHeight: root.scrollHeight,
        clientHeight: root.clientHeight,
        overflowY: window.getComputedStyle(root).overflowY,
        rootScrollTop: root.scrollTop,
        windowScrollY: window.scrollY,
        htmlScrollTop: document.documentElement.scrollTop,
        bodyScrollTop: document.body.scrollTop,
      };
    });
    expect(layout.scrollHeight).toBeGreaterThan(layout.clientHeight);
    expect(layout.overflowY).toMatch(/^(auto|scroll)$/);
    expect(layout.rootScrollTop).toBe(0);
    expect(layout.windowScrollY).toBe(0);
    expect(layout.htmlScrollTop).toBe(0);
    expect(layout.bodyScrollTop).toBe(0);

    const readPositions = () => page.evaluate(() => {
      const root = document.getElementById('root');
      if (!(root instanceof HTMLElement)) throw new Error('#root is not mounted');
      return {
        root: root.scrollTop,
        window: window.scrollY,
        html: document.documentElement.scrollTop,
        body: document.body.scrollTop,
        scrollingElement: document.scrollingElement?.scrollTop ?? -1,
      };
    });
    const expectNavShown = async (label: string) => {
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 })
        .toBe(false);
      expect((await readBottomNav(page)).hidden, label).toBe(false);
    };
    const expectNavHidden = async (label: string) => {
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 })
        .toBe(true);
      expect((await readBottomNav(page)).hidden, label).toBe(true);
    };

    await expectNavShown('في الأعلى يبقى الشريط ظاهراً');
    await page.evaluate(() => {
      const host = window as unknown as {
        __rootScrollEvents?: number;
        __homeScrollTargets?: string[];
      };
      host.__rootScrollEvents = 0;
      host.__homeScrollTargets = [];
      document.addEventListener('scroll', event => {
        const target = event.target;
        if (target === document.getElementById('root')) host.__rootScrollEvents = (host.__rootScrollEvents ?? 0) + 1;
        const label = target === window
          ? 'window'
          : target === document
            ? 'document'
            : target instanceof Element
              ? (target.id ? `#${target.id}` : target.tagName.toLowerCase())
              : 'other';
        host.__homeScrollTargets?.push(label);
      }, { capture: true, passive: true });
    });

    // تمرير عنصر داخلي مستقل لا يحرّك #root ولا يخفي الشريط.
    await page.evaluate(() => {
      const inner = document.createElement('div');
      inner.id = 'independent-inner-scroller';
      Object.assign(inner.style, {
        position: 'fixed',
        left: '0',
        top: '0',
        width: '80px',
        height: '80px',
        overflow: 'auto',
        zIndex: '9999',
        background: '#333',
      });
      for (let index = 0; index < 20; index += 1) {
        const row = document.createElement('div');
        row.style.height = '40px';
        row.textContent = `صف ${index + 1}`;
        inner.appendChild(row);
      }
      document.body.appendChild(inner);
      inner.scrollTop = 300;
    });
    await page.waitForTimeout(150);
    await expectNavShown('تمرير عنصر داخلي مستقل لا يخفي الشريط');
    const afterInner = await readPositions();
    expect(afterInner.root).toBe(0);
    expect(afterInner.window).toBe(0);
    expect(afterInner.html).toBe(0);
    expect(afterInner.body).toBe(0);
    expect(await page.evaluate(() => (
      (window as unknown as { __rootScrollEvents?: number }).__rootScrollEvents ?? -1
    ))).toBe(0);

    // نبدأ تسجيل أهداف أحداث scroll قبل تمرير #root نفسه.
    await page.evaluate(() => {
      const host = window as unknown as {
        __rootScrollEvents?: number;
        __homeScrollTargets?: string[];
      };
      host.__rootScrollEvents = 0;
      host.__homeScrollTargets = [];
    });

    await scrollPageTo(page, 39);
    await expectNavShown('ضمن أول 40px يبقى ظاهراً');
    let positions = await readPositions();
    expect(positions.root).toBe(39);
    expect(positions.window).toBe(0);
    expect(positions.html).toBe(0);
    expect(positions.body).toBe(0);
    expect(positions.scrollingElement).toBe(0);

    await scrollPageTo(page, 55);
    await expectNavHidden('زيادة #root أكثر من 8px بعد تجاوز 40px تخفي الشريط');
    positions = await readPositions();
    expect(positions.root).toBe(55);
    expect(positions.window).toBe(0);
    expect(positions.html).toBe(0);
    expect(positions.body).toBe(0);
    expect(positions.scrollingElement).toBe(0);

    const rootEvents = await page.evaluate(() => {
      const host = window as unknown as {
        __rootScrollEvents?: number;
        __homeScrollTargets?: string[];
      };
      return {
        count: host.__rootScrollEvents ?? 0,
        targets: host.__homeScrollTargets ?? [],
      };
    });
    expect(rootEvents.count, 'وصل حدث scroll وهدفه #root').toBeGreaterThan(0);
    expect(rootEvents.targets.length).toBeGreaterThan(0);
    expect(rootEvents.targets.every(target => target === '#root'), 'كل أحداث تمرير الصفحة هدفها #root').toBe(true);

    // حركة لأعلى أقل من 8px لا تعيده.
    await scrollPageTo(page, 50);
    await page.waitForTimeout(100);
    await expectNavHidden('حركة أقل من 8px لأعلى لا تعيد الشريط');

    // العودة إلى أقل من 40px تُظهره.
    await scrollPageTo(page, 30);
    await expectNavShown('العودة إلى أقل من 40px تُظهر الشريط');
    positions = await readPositions();
    expect(positions.window).toBe(0);
    expect(positions.html).toBe(0);
    expect(positions.body).toBe(0);

    // إخفاء عند 45 من خط أساس 30، ثم النزول 6px فقط إلى 39: يظهر فوراً رغم أن الحركة أقل من 8px.
    await scrollPageTo(page, 45);
    await expectNavHidden('الإخفاء عند 45px');
    await scrollPageTo(page, 39);
    await expectNavShown('أقل من 40px يُظهر الشريط فوراً دون انتظار عتبة 8px');

    // تقليل #root بأكثر من 8px بعد 40px يعيد الشريط.
    await scrollPageTo(page, 80);
    await expectNavHidden('الإخفاء عند 80px');
    await scrollPageTo(page, 70);
    await expectNavShown('تقليل #root بأكثر من 8px يعيد الشريط');
    positions = await readPositions();
    expect(positions.root).toBe(70);
    expect(positions.window).toBe(0);
    expect(positions.html).toBe(0);
    expect(positions.body).toBe(0);

    await scrollPageTo(page, 0);
    await expectNavShown('العودة إلى أعلى #root تُظهر الشريط');
    expect(errors).toEqual([]);
  });

  test('اللمس الحقيقي والعجلة في الرئيسية: التمرير الأصلي يعمل والشريط يتبع تمرير #root', async ({ page, browserName }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await installRealTouchProbe(page);
    const initial = await readBottomNav(page);
    expect(initial.hidden).toBe(false);

    const readHomeScrollTop = () => page.evaluate(() => {
      const root = document.getElementById('root');
      if (!(root instanceof HTMLElement)) throw new Error('#root is not mounted');
      return root.scrollTop;
    });

    const expectNavShown = async () => {
      await expect.poll(async () => {
        const nav = await readBottomNav(page);
        return {
          hidden: nav.hidden,
          transform: nav.transform,
          opacity: nav.opacity,
          pointerEvents: nav.pointerEvents,
        };
      }, { timeout: 5_000 }).toEqual({
        hidden: false,
        transform: expect.stringMatching(IDENTITY_TRANSFORM),
        opacity: '1',
        pointerEvents: 'auto',
      });
    };

    // العجلة الحقيقية (Chromium): التمرير الأصلي للصفحة يعمل، فيختفي الشريط لأسفل ويعود لأعلى.
    if (browserName === 'chromium') {
      await waitForScrollQuiet(page);
      const beforeDown = await readNativeScrollOffset(page);
      await clearRealTouchLog(page);
      await page.mouse.move(195, 320);
      await page.mouse.wheel(0, 240);
      await page.waitForTimeout(150);
      await waitForScrollQuiet(page);
      const afterDown = await readNativeScrollOffset(page);
      if (afterDown > beforeDown + 8) {
        const downLog = await readRealTouchLog(page);
        expect(downLog.some(entry => entry.kind === 'wheel' && entry.trusted),
          'حدث wheel حقيقي موثوق').toBe(true);
      }
      const rootDown = await readHomeScrollTop();
      if (rootDown >= 40) {
        await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(true);
      } else {
        expect((await readBottomNav(page)).hidden, 'بلا تمرير #root يبقى الشريط ظاهراً').toBe(false);
      }

      await page.mouse.wheel(0, -10000);
      await page.waitForTimeout(200);
      await waitForScrollQuiet(page);
      const afterUp = await readHomeScrollTop();
      if (afterUp < rootDown - 8) {
        await expectNavShown();
        const afterWheel = await readBottomNav(page);
        expect(afterWheel.rect.y).toBeCloseTo(initial.rect.y, 1);
        expect(afterWheel.pointerEvents).not.toBe('none');
      }

      // إعادة #root إلى أعلاها قبل اختبار اللمس الحقيقي.
      await scrollPageTo(page, 0);
      await expectNavShown();
    }

    // لمس حقيقي (CDP في Chromium): السحب يمرّر المحتوى، والشريط يتبع تمرير #root.
    if (browserName === 'chromium') {
      const touch = await openCdpTouch(page);
      try {
        const beforeTouch = await readHomeScrollTop();
        await clearRealTouchLog(page);
        await touch.start(195, 520);
        for (const y of [490, 450, 400, 340, 280]) {
          await touch.move(195, y);
          await page.waitForTimeout(25);
        }
        await touch.end();
        await page.waitForTimeout(150);
        await waitForScrollQuiet(page);
        const upLog = await readRealTouchLog(page);
        expect(upLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
          'لمس السحب موثوق').toBe(true);
        const afterUpOffset = await readHomeScrollTop();
        if (afterUpOffset > beforeTouch + 8 && afterUpOffset >= 40) {
          await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 5_000 }).toBe(true);
        }

        await clearRealTouchLog(page);
        await touch.start(195, 220);
        for (const y of [250, 290, 340, 400]) {
          await touch.move(195, y);
          await page.waitForTimeout(25);
        }
        await touch.end();
        await page.waitForTimeout(150);
        await waitForScrollQuiet(page);
        const downLog = await readRealTouchLog(page);
        expect(downLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
          'لمس السحب للأسفل موثوق').toBe(true);
        const afterDownOffset = await readHomeScrollTop();
        if (afterDownOffset < afterUpOffset - 8) {
          await expectNavShown();
          const afterDownTouch = await readBottomNav(page);
          expect(afterDownTouch.rect.y).toBeCloseTo(initial.rect.y, 1);
          expect(afterDownTouch.pointerEvents).not.toBe('none');
        }
      } finally {
        await touch.detach();
      }
    }
    expect(errors).toEqual([]);
  });

  async function readNativeScrollOffset(page: Page): Promise<number> {
    return page.evaluate(() => {
      let top = Math.max(
        window.scrollY || 0,
        document.scrollingElement?.scrollTop || 0,
        document.documentElement.scrollTop || 0,
        document.body.scrollTop || 0,
      );
      for (const element of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
        if (element.scrollTop > top) top = element.scrollTop;
      }
      return top;
    });
  }

  async function waitForScrollQuiet(page: Page): Promise<void> {
    await expect.poll(async () => {
      const before = Math.round(await readNativeScrollOffset(page));
      await page.waitForTimeout(120);
      const after = Math.round(await readNativeScrollOffset(page));
      return before === after;
    }, { timeout: 6_000, intervals: [120, 120, 120] }).toBe(true);
  }
});

