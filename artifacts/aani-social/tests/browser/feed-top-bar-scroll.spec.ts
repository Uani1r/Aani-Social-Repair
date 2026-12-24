import { expect, test, type Page } from '@playwright/test';

import {
  clearRealTouchLog,
  installRealTouchProbe,
  openCdpTouch,
  readRealTouchLog,
  type CdpTouch,
  type RealTouchLogEntry,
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
  // مهلة استقرار مصدر التمرير عند فتح الصفحة قبل أي تمرير برمجي في الاختبار.
  await page.waitForTimeout(400);
}

async function openFeedViewer(page: Page, index: number): Promise<void> {
  await page.evaluate((viewerIndex) => {
    (window as unknown as {
      __feedScrollHarness?: { openViewer?: (value: number) => void };
    }).__feedScrollHarness?.openViewer?.(viewerIndex);
  }, index);
  await expect(page.locator('.feed-reel-viewer')).toBeVisible({ timeout: 10_000 });
}

async function closeFeedViewer(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as {
      __feedScrollHarness?: { closeViewer?: () => void };
    }).__feedScrollHarness?.closeViewer?.();
  });
  await expect(page.locator('.feed-reel-viewer')).toHaveCount(0, { timeout: 10_000 });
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

async function readFeedViewer(page: Page) {
  return page.evaluate(() => {
    const container = document.querySelector<HTMLElement>('.feed-reel-viewer');
    if (!container) throw new Error('feed reel viewer is not mounted');
    return {
      scrollTop: container.scrollTop,
      clientHeight: container.clientHeight,
      renderedIds: Array.from(container.querySelectorAll<HTMLVideoElement>('video[data-aani-video-id]'))
        .map(video => video.getAttribute('data-aani-video-id')),
    };
  });
}

async function installListenerCounter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const active: Array<{
      target: string;
      type: string;
      capture: boolean;
      listener: EventListenerOrEventListenerObject;
    }> = [];
    const targetName = (target: EventTarget) => (
      target === window ? 'window' : target === document ? 'document' : ''
    );
    const captureOf = (options?: boolean | AddEventListenerOptions | EventListenerOptions) => (
      typeof options === 'boolean' ? options : Boolean(options?.capture)
    );
    const originalAdd = EventTarget.prototype.addEventListener;
    const originalRemove = EventTarget.prototype.removeEventListener;
    EventTarget.prototype.addEventListener = function (
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ) {
      const name = targetName(this);
      if (
        name
        && listener
        && /^(touchstart|touchmove|touchend|touchcancel|scroll|wheel|resize)$/.test(type)
      ) {
        const capture = captureOf(options);
        if (!active.some(entry => (
          entry.target === name
          && entry.type === type
          && entry.capture === capture
          && entry.listener === listener
        ))) {
          active.push({ target: name, type, capture, listener });
        }
      }
      return originalAdd.call(this, type, listener, options);
    } as EventTarget['addEventListener'];
    EventTarget.prototype.removeEventListener = function (
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | EventListenerOptions,
    ) {
      const name = targetName(this);
      if (name && listener) {
        const capture = captureOf(options);
        const index = active.findIndex(entry => (
          entry.target === name
          && entry.type === type
          && entry.capture === capture
          && entry.listener === listener
        ));
        if (index >= 0) active.splice(index, 1);
      }
      return originalRemove.call(this, type, listener, options);
    } as EventTarget['removeEventListener'];
    (window as unknown as {
      __bottomNavListenerCounts?: () => Record<string, number>;
    }).__bottomNavListenerCounts = () => {
      const counts: Record<string, number> = {};
      for (const entry of active) {
        const key = `${entry.target}:${entry.type}:${entry.capture ? 'capture' : 'bubble'}`;
        counts[key] = (counts[key] ?? 0) + 1;
      }
      return counts;
    };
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
      transitionProperty: style.transitionProperty,
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      bodyClass: document.body.className,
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

async function readBottomNavDiag(page: Page) {
  return page.evaluate(() => {
    const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
    const describe = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      return {
        id: element.id,
        className: element.className,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        client: { width: element.clientWidth, height: element.clientHeight },
        scroll: { top: element.scrollTop, height: element.scrollHeight },
        style: {
          display: style.display,
          visibility: style.visibility,
          opacity: style.opacity,
          pointerEvents: style.pointerEvents,
        },
      };
    };
    return {
      hidden: nav?.classList.contains('is-hidden') ?? null,
      bodyClass: document.body.className,
      scrollY: window.scrollY,
      dialogs: Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).map(describe),
      menus: Array.from(document.querySelectorAll<HTMLElement>('[role="menu"], [role="listbox"]')).map(describe),
      containers: Array.from(document.querySelectorAll<HTMLElement>('.reels-container')).map(describe),
      events: (window as unknown as { __bottomNavTestLog?: unknown[] }).__bottomNavTestLog ?? [],
    };
  });
}

async function waitForBottomNavHidden(page: Page, expected: boolean, label: string): Promise<void> {
  const deadline = Date.now() + 4_000;
  let hidden = !expected;
  while (Date.now() < deadline) {
    hidden = await page.evaluate(() => (
      document.querySelector<HTMLElement>('nav.mobile-nav')?.classList.contains('is-hidden') ?? false
    ));
    if (hidden === expected) return;
    await page.waitForTimeout(50);
  }
  const diag = await readBottomNavDiag(page);
  throw new Error(`${label}: expected hidden=${expected}, got ${hidden}: ${JSON.stringify(diag)}`);
}

async function recordBottomNavEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const log: unknown[] = [];
    (window as unknown as { __bottomNavTestLog?: unknown[] }).__bottomNavTestLog = log;
    const record = (event: Event) => {
      const touch = (event as TouchEvent).touches?.[0];
      log.push({
        type: event.type,
        y: touch ? touch.clientY : null,
        count: (event as TouchEvent).touches?.length ?? 0,
      });
    };
    document.addEventListener('touchstart', record, true);
    document.addEventListener('touchmove', record, true);
    document.addEventListener('touchend', record, true);
    document.addEventListener('touchcancel', record, true);
    const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
    if (nav) {
      new MutationObserver(() => {
        log.push({ type: 'class', value: nav.className });
      }).observe(nav, { attributes: true, attributeFilter: ['class'] });
    }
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
    expect(hiddenNav.hidden, 'يبقى مخفياً').toBe(true);
    expect(hiddenNav.pointerEvents, 'قابل للنقر أثناء الانتقال').not.toBe('none');
    // CSS يعطّل الانتقال عمداً مع prefers-reduced-motion؛ WebKit قد يأتي من النظام
    // بتقليل الحركة فيكون "0s" هو الصحيح، وبلا تقليل يبقى الانتقال الخفيف مطلوباً.
    if (hiddenNav.reducedMotion) {
      expect(
        hiddenNav.transitionDuration,
        `بلا انتقال مع تقليل الحركة ${JSON.stringify(hiddenNav)}`,
      ).toBe('0s');
    } else {
      expect(
        hiddenNav.transitionDuration,
        `انتقال خفيف لا صفر ${JSON.stringify(hiddenNav)}`,
      ).not.toBe('0s');
    }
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

    // إيماءة قصيرة للأسفل من أي موضع تُظهر الشريط، والاستمرار يبقيه ظاهراً.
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

    // إيماءة صاعدة جديدة تُخفيه، والاستمرار للأعلى يبقيه مخفياً.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchmove', y: 250 },
      { type: 'touchmove', y: 200 },
      { type: 'touchend', y: 200 },
    ]);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);

    // إيماءة جديدة للأسفل تُظهره فوراً.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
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
      // حوار حقيقي مرئي: له أبعاد فعلية (الحوار بلا أبعاد لا يُعدّ طبقة مانعة).
      dialog.style.cssText = 'position:fixed;top:0;left:0;width:120px;height:120px;';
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

    // حركة scroll صاعدة أثناء اللمسة تعكس الاتجاه وتُخفي الشريط فوراً.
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

    // رفع الإصبع ثم زخم معاكس قصير لا يعيد الإخفاء خلافاً لاتجاه الإيماءة.
    await dispatchTouchSequence(page, [{ type: 'touchend', y: 221 }]);
    await scrollWindowTo(page, 350);
    await page.waitForTimeout(60);
    expect((await readBottomNav(page)).hidden, 'الزخم المعاكس لا يخفي').toBe(false);

    // إيماءة صاعدة جديدة تعمل فوراً بلا انتظار أي مهلة زخم.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchend', y: 288 },
    ]);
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

    // زخم التمرير بعد رفع الإصبع لا يقلب قرار الإيماءة.
    await setViewerScroll(340);
    await page.waitForTimeout(80);
    expect((await readViewer()).hidden, 'زخم ما بعد الرفع لا يُخفي').toBe(false);
    const beforeHide = await readViewer();

    // إيماءة صاعدة جديدة تُخفي فوراً.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 280 },
      { type: 'touchend', y: 280 },
    ], '.feed-reel-viewer');
    await expect.poll(async () => (await readViewer()).hidden, { timeout: 4_000 }).toBe(true);
    expect((await readViewer()).scrollTop, 'منطق الشريط لا يحرّك عارض الريلز').toBeCloseTo(beforeHide.scrollTop, 0);

    // إيماءة هابطة جديدة بعده تُظهر فوراً.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ], '.feed-reel-viewer');
    await expect.poll(async () => (await readViewer()).hidden, { timeout: 4_000 }).toBe(false);
    await dispatchTouchSequence(page, [{ type: 'touchend', y: 201 }], '.feed-reel-viewer');

    // حوار حقيقي فوق العارض يمنع المعالجة، وليس العارض نفسه.
    await page.evaluate(() => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      // حوار حقيقي مرئي: له أبعاد فعلية (الحوار بلا أبعاد لا يُعدّ طبقة مانعة).
      dialog.style.cssText = 'position:fixed;top:0;left:0;width:120px;height:120px;';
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
    await page.waitForTimeout(400);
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

    // إيماءة إصبع صاعدة جديدة تُخفيه، ثم إيماءة هابطة تُظهره ويثبت.
    const shown = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 320 },
      { type: 'touchmove', y: 308 },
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

  test('آلة الشريط السفلي في Feed: إيماءة كاملة للأسفل تُظهره من المنتصف وتناوب كامل بلا فقدان استجابة', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    expect((await readBottomNav(page)).hidden, 'عند فتح الصفحة يكون الشريط ظاهراً').toBe(false);

    // منتصف المحتوى: التمرير لأسفل المحتوى يخفي الشريط.
    await scrollWindowTo(page, 500);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    const scrollBefore = (await readBottomNav(page)).scrollTop;
    const target = '[data-feed-post="3"]';

    // اهتزاز صاعد صغير يُبقي الشريط مخفياً (لكنه يُخفيه فوراً لو كان ظاهراً).
    const dispatched = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 400 },
      { type: 'touchmove', y: 396 },
    ], target);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    expect((await readBottomNav(page)).hidden, 'ما دون العتبة لا يُظهر').toBe(true);

    // إيماءة صاعدة كاملة تُخفيه (وهو مخفي أصلاً)، والاستمرار للأعلى يبقيه مخفياً.
    await dispatchTouchSequence(page, [
      { type: 'touchmove', y: 388 },
      { type: 'touchmove', y: 320 },
      { type: 'touchend', y: 320 },
    ], target);
    expect((await readBottomNav(page)).hidden, 'الإصبع للأعلى يُخفيه').toBe(true);

    // إيماءة هابطة جديدة: 12px تكفي للإظهار الفوري.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await dispatchTouchSequence(page, [
      { type: 'touchmove', y: 300 },
      { type: 'touchend', y: 300 },
    ], target);
    expect((await readBottomNav(page)).hidden, 'يبقى ظاهراً أثناء الاستمرار للأسفل').toBe(false);

    // إخفاء/إظهار متناوب عشر مرات بإيماءات جديدة، بلا فقدان أي استجابة.
    for (let round = 1; round <= 10; round += 1) {
      await dispatchTouchSequence(page, [
        { type: 'touchstart', y: 300 },
        { type: 'touchmove', y: 288 },
      ], target);
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
        .toBe(true);
      await dispatchTouchSequence(page, [
        { type: 'touchmove', y: 240 },
        { type: 'touchend', y: 240 },
      ], target);
      expect((await readBottomNav(page)).hidden, `دورة ${round}: يبقى مخفياً`).toBe(true);

      await dispatchTouchSequence(page, [
        { type: 'touchstart', y: 200 },
        { type: 'touchmove', y: 201 },
      ], target);
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
        .toBe(false);
      await dispatchTouchSequence(page, [
        { type: 'touchmove', y: 260 },
        { type: 'touchend', y: 260 },
      ], target);
      expect((await readBottomNav(page)).hidden, `دورة ${round}: يبقى ظاهراً`).toBe(false);
    }

    // إيماءة هابطة طويلة مع انعكاسات صغيرة داخلها: كل انعكاس يقلب الشريط فوراً
    // (للأعلى إخفاء، وللأسفل إظهار) بلا قفل يمنع الانعكاس أثناء اللمسة.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ], target);
    expect((await readBottomNav(page)).hidden, 'بداية الإيماءة الطويلة للأسفل تُظهر').toBe(false);
    for (const [y, expected] of [
      [205, false],
      [214, false],
      [199, true],
      [230, false],
      [222, true],
      [260, false],
      [250, true],
      [300, false],
    ] as const) {
      await dispatchTouchSequence(page, [{ type: 'touchmove', y }], target);
      await page.waitForTimeout(20);
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
        .toBe(expected);
    }
    await dispatchTouchSequence(page, [{ type: 'touchend', y: 300 }], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);

    // منطق الشريط لا يغيّر موضع تمرير الصفحة.
    const scrollAfter = (await readBottomNav(page)).scrollTop;
    expect(scrollAfter, 'منطق الشريط لا يغيّر scrollTop').toBeCloseTo(scrollBefore, 0);
    expect(errors).toEqual([]);
  });

  test('الشريط السفلي في Feed: المائلة القصيرة تُظهر، وتحديث DOM وتبدّل المصدر لا يلغيان إيماءة جارية', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await scrollWindowTo(page, 400);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    const target = '[data-feed-post="3"]';

    // إيماءة مائلة: حركة أفقية كبيرة مع حركة رأسية 1px فقط ⇒ الشريط يُظهر.
    const diagonal = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300, x: 40 },
      { type: 'touchmove', y: 301, x: 200 },
    ], target);
    test.skip(diagonal !== 'dispatched', `synthetic touch unavailable: ${diagonal}`);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await dispatchTouchSequence(page, [
      { type: 'touchmove', y: 220, x: 200 },
      { type: 'touchend', y: 220, x: 200 },
    ], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);

    // إيماءة صاعدة جديدة (6px) تُخفيه كما كان.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 294 },
      { type: 'touchend', y: 294 },
    ], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);

    // إيماءة هابطة 1px ثم تحديث DOM أثناءها لا يُلغيها؛ والانعكاس للأعلى يُخفي فوراً.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await page.evaluate(() => {
      const extra = document.createElement('div');
      extra.id = 'nav-mutation-probe';
      document.body.appendChild(extra);
    });
    await page.waitForTimeout(80);
    await dispatchTouchSequence(page, [{ type: 'touchmove', y: 120 }], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    await page.evaluate(() => document.getElementById('nav-mutation-probe')?.remove());
    await dispatchTouchSequence(page, [{ type: 'touchend', y: 120 }], target);

    // إيماءة هابطة جديدة ثم تبدّل المصدر (فتح عارض الريلز) أثناءها لا يُلغيها؛
    // والانعكاس للأعلى بعد التبدل يُخفي فوراً.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await openFeedViewer(page, 0);
    await page.waitForTimeout(150);
    await dispatchTouchSequence(page, [{ type: 'touchmove', y: 100 }], '.feed-reel-viewer');
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    await dispatchTouchSequence(page, [{ type: 'touchend', y: 100 }], '.feed-reel-viewer');
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    expect(errors).toEqual([]);
  });

  test('الزخم بعد رفع الإصبع لا يقلب الحالة: لمسة جديدة تعمل فوراً', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    const target = '[data-feed-post="3"]';
    await scrollWindowTo(page, 400);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);

    // إيماءة صاعدة كاملة تُخفيه ثم رفع الإصبع يدخل حالة الزخم.
    const dispatched = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchend', y: 288 },
    ], target);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    expect((await readBottomNav(page)).hidden).toBe(true);

    // زخم التمرير بعد رفع الإصبع لا يُظهر الشريط.
    await scrollWindowTo(page, 500);
    await page.waitForTimeout(80);
    expect((await readBottomNav(page)).hidden, 'زخم ما بعد الرفع لا يُظهر').toBe(true);

    // فوراً بلا انتظار: لمسة هابطة جديدة تُظهر الشريط رغم الزخم السابق.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await dispatchTouchSequence(page, [{ type: 'touchend', y: 201 }], target);

    // فوراً بلا انتظار: لمسة صاعدة جديدة تُخفيه رغم الزخم السابق.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
    ], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    await dispatchTouchSequence(page, [{ type: 'touchend', y: 288 }], target);
    expect(errors).toEqual([]);
  });

  test('تبدّل مصدر التمرير بين نافذة Feed وعارض الريلز لا يقلب الشريط تلقائياً', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await scrollWindowTo(page, 420);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    const feedScroll = (await readBottomNav(page)).scrollTop;

    // تبدّل window ← .feed-reel-viewer على المنشور الثالث: لا إظهار ولا إخفاء تلقائي.
    await openFeedViewer(page, 2);
    await expect.poll(async () => (await readFeedViewer(page)).scrollTop, { timeout: 10_000 })
      .toBeGreaterThan(0);
    await page.waitForTimeout(400);
    const viewer = await readFeedViewer(page);
    expect(viewer.scrollTop).toBeCloseTo(viewer.clientHeight * 2, 0);
    expect(viewer.renderedIds).toEqual([
      'feed-viewer-reel-2',
      'feed-viewer-reel-3',
      'feed-viewer-reel-4',
    ]);
    expect((await readBottomNav(page)).hidden, 'فتح العارض على منشور غير الأول لا يُظهر تلقائياً')
      .toBe(true);

    // الإصبع على العارض: للأسفل يُظهر فوراً، وللأعلى يُخفي، بلا تغيير activeIndex أو scrollTop.
    const canvas = '.feed-reel-viewer';
    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.feed-reel-viewer');
      if (container) container.style.scrollSnapType = 'none';
    });
    await recordBottomNavEvents(page);
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 301 },
    ], canvas);
    await waitForBottomNavHidden(page, false, 'عارض الريلز: أول حركة للأسفل تُظهر الشريط');
    const viewerAfterShow = await readFeedViewer(page);
    expect(viewerAfterShow.renderedIds).toEqual(viewer.renderedIds);
    expect(viewerAfterShow.scrollTop).toBeCloseTo(viewer.scrollTop, 0);
    await dispatchTouchSequence(page, [{ type: 'touchend', y: 301 }], canvas);
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchend', y: 288 },
    ], canvas);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);

    // إغلاق العارض: المصدر يعود window بخط أساس موضعه الحقيقي، فلا يتغير شيء من تلقاء نفسه.
    await closeFeedViewer(page);
    await page.waitForTimeout(100);
    expect((await readBottomNav(page)).hidden, 'إغلاق العارض لا يُظهر تلقائياً').toBe(true);
    expect((await readBottomNav(page)).scrollTop, 'موضع Feed لم يتغير بفتح العارض وإغلاقه')
      .toBeCloseTo(feedScroll, 0);

    // أول إيماءة هابطة على نافذة Feed بعد العودة تُظهر فوراً.
    const target = '[data-feed-post="4"]';
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await dispatchTouchSequence(page, [
      { type: 'touchmove', y: 260 },
      { type: 'touchend', y: 260 },
    ], target);
    expect((await readBottomNav(page)).hidden, 'يبقى ظاهراً بعد العودة للرئيسية').toBe(false);
    expect((await readBottomNav(page)).scrollTop).toBeCloseTo(feedScroll, 0);
    expect(errors).toEqual([]);
  });

  test('touchcancel ثم حركة جديدة في الاتجاه المعاكس تعمل فوراً', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    const target = '[data-feed-post="3"]';
    await scrollWindowTo(page, 400);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);

    const dispatched = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
      { type: 'touchcancel', y: 201 },
    ], target);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);

    // بعد touchcancel: إيماءة جديدة للأعلى تُخفيه فوراً بلا زخم يحجبها.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
    ], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    await dispatchTouchSequence(page, [{ type: 'touchend', y: 288 }], target);

    // ومن مخفي: إيماءة صاعدة ملغاة ثم إيماءة جديدة للأسفل تُظهره فوراً.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchcancel', y: 288 },
    ], target);
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    expect(errors).toEqual([]);
  });

  test('القوائم والنوافذ وشاشات القصص الغامرة تحمي الشريط السفلي بلا تغيير حالته', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    const target = '[data-feed-post="3"]';
    await scrollWindowTo(page, 400);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);

    // قائمة role=menu مفتوحة تمنع قرار الشريط.
    await page.evaluate(() => {
      const menu = document.createElement('div');
      menu.setAttribute('role', 'menu');
      // قائمة حقيقية مرئية: لها أبعاد فعلية (القائمة بلا أبعاد ليست طبقة مانعة).
      menu.style.cssText = 'position:fixed;top:0;left:0;width:120px;height:120px;';
      menu.id = 'bottom-nav-harness-menu';
      document.body.appendChild(menu);
    });
    const dispatched = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ], target);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await page.waitForTimeout(60);
    expect((await readBottomNav(page)).hidden, 'القائمة المفتوحة تمنع الإظهار').toBe(true);
    await page.evaluate(() => document.getElementById('bottom-nav-harness-menu')?.remove());

    // بعد الإغلاق تعمل الإيماءة فوراً.
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ], target);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await dispatchTouchSequence(page, [{ type: 'touchend', y: 201 }], target);

    // شاشة غامرة (قصة): CSS يخفي الشريط بلا تغيير حالته الداخلية ولا قرار جديد.
    await page.evaluate(() => document.body.classList.add('aani-immersive'));
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 250 },
      { type: 'touchend', y: 250 },
    ], target);
    await page.waitForTimeout(60);
    const immersiveNav = await page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
      const style = nav ? window.getComputedStyle(nav) : null;
      return {
        hiddenClass: nav?.classList.contains('is-hidden') ?? null,
        pointerEvents: style?.pointerEvents ?? null,
        opacity: style?.opacity ?? null,
      };
    });
    expect(immersiveNav.hiddenClass, 'القصة الغامرة لا تغيّر is-hidden').toBe(false);
    expect(immersiveNav.pointerEvents).toBe('none');
    expect(immersiveNav.opacity).toBe('0');
    await page.evaluate(() => document.body.classList.remove('aani-immersive'));
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    expect(errors).toEqual([]);
  });

  test('التنقل بين Feed وReels يبقي السلوك موحداً ومصدر .reels-container يعمل', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await scrollWindowTo(page, 400);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);

    await navigateHarness(page, '/reels');
    await page.waitForTimeout(400);
    await expect(page.locator('.reels-container')).toBeVisible();
    expect((await readBottomNav(page)).hidden, 'فتح Reels يبدأ الشريط ظاهراً').toBe(false);

    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (!container) return;
      // عزل اتجاه الشريط عن الالتصاق التلقائي بالشرائح في الاختبار.
      container.style.scrollSnapType = 'none';
      container.scrollTop = 200;
    });
    await waitForBottomNavHidden(page, true, 'Reels: تمرير الحاوية للأسفل يُخفي');
    const containerScroll = await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      return container ? container.scrollTop : -1;
    });

    await recordBottomNavEvents(page);
    const dispatched = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 301 },
    ], '.reels-container');
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await waitForBottomNavHidden(page, false, 'Reels: أول حركة للأسفل تُظهر');
    const afterDown = await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      return container ? container.scrollTop : -1;
    });
    expect(afterDown, 'منطق الشريط لا يحرّك .reels-container').toBeCloseTo(containerScroll, 0);

    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchend', y: 288 },
    ], '.reels-container');
    await waitForBottomNavHidden(page, true, 'Reels: عكس الاتجاه للأعلى يُخفي');

    await navigateHarness(page, '/feed');
    await page.waitForTimeout(400);
    expect((await readBottomNav(page)).hidden, 'العودة إلى Feed تبدأ الشريط ظاهراً').toBe(false);
    const feedTarget = '[data-feed-post="4"]';
    await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
    ], feedTarget);
    await waitForBottomNavHidden(page, true, 'Feed: إيماءة للأعلى بعد العودة تُخفي');
    expect(errors).toEqual([]);
  });

  test('الزخم بعد رفع الإصبع: انخفاض scrollTop 1px يعكس الاتجاه ويُظهر الشريط في Feed وReels', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await scrollWindowTo(page, 300);
    await waitForBottomNavHidden(page, true, 'Feed: تمرير للأسفل يُخفي');

    // إيماءة صاعدة كاملة تُخفي الشريط ثم رفع الإصبع ينقل الآلة إلى الزخم.
    const feedDispatched = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchend', y: 288 },
    ]);
    test.skip(feedDispatched !== 'dispatched', `synthetic touch unavailable: ${feedDispatched}`);
    // عودة المنشور السابق: انخفاض scrollTop بمقدار 1px بعد انتهاء اللمس.
    await scrollWindowTo(page, 299);
    await waitForBottomNavHidden(page, false, 'Feed: انخفاض scrollTop 1px في الزخم يُظهر الشريط');

    await navigateHarness(page, '/reels');
    await page.waitForTimeout(400);
    await expect(page.locator('.reels-container')).toBeVisible();
    expect(
      await page.evaluate(() => {
        const container = document.querySelector<HTMLElement>('.reels-container');
        return container ? getComputedStyle(container).scrollSnapType : null;
      }),
      'scroll-snap-type: y mandatory محفوظ في الريلز',
    ).toContain('y mandatory');

    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (!container) return;
      // عزل اتجاه الشريط عن الالتصاق التلقائي أثناء الاختبار فقط.
      container.style.scrollSnapType = 'none';
      container.scrollTop = 200;
    });
    await waitForBottomNavHidden(page, true, 'Reels: تمرير الحاوية للأسفل يُخفي');

    const reelsDispatched = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchend', y: 288 },
    ], '.reels-container');
    test.skip(reelsDispatched !== 'dispatched', `synthetic touch unavailable: ${reelsDispatched}`);
    // عودة المنشور السابق: انخفاض scrollTop بمقدار 1px في مصدر .reels-container.
    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (container) container.scrollTop -= 1;
    });
    await waitForBottomNavHidden(page, false, 'Reels: انخفاض scrollTop 1px في الزخم يُظهر الشريط');
    expect(errors).toEqual([]);
  });

  test('الانعكاس المتكرر 1px داخل اللمسة نفسها يقلب الشريط فوراً في Feed وReels', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);

    const reversals = async (targetSelector: string, label: string) => {
      const start = await dispatchTouchSequence(page, [
        { type: 'touchstart', y: 300 },
      ], targetSelector);
      test.skip(start !== 'dispatched', `synthetic touch unavailable: ${start}`);
      const steps: Array<[number, boolean]> = [
        [299, true],
        [300, false],
        [299, true],
        [300, false],
        [298, true],
        [299, false],
        [298, true],
        [299, false],
      ];
      for (const [y, expected] of steps) {
        const move = await dispatchTouchSequence(page, [{ type: 'touchmove', y }], targetSelector);
        expect(move, `${label}: إرسال touchmove`).toBe('dispatched');
        await expect.poll(
          async () => (await readBottomNav(page)).hidden,
          { timeout: 4_000 },
        ).toBe(expected);
      }
      await dispatchTouchSequence(page, [{ type: 'touchend', y: 299 }], targetSelector);
    };

    await reversals('body', 'Feed');
    await navigateHarness(page, '/reels');
    await page.waitForTimeout(400);
    await expect(page.locator('.reels-container')).toBeVisible();
    await reversals('.reels-container', 'Reels');
    expect(errors).toEqual([]);
  });

  test('التنقل المتكرر لا يكرر مستمعي اللمس والتمرير ولا يسبب أخطاء', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await installListenerCounter(page);
    await openHarness(page);
    const readCounts = () => page.evaluate(() => (
      (window as unknown as { __bottomNavListenerCounts?: () => Record<string, number> })
        .__bottomNavListenerCounts?.() ?? {}
    ));
    const before = await readCounts();
    expect(Object.keys(before).length, 'عدّاد المستمعين يعمل').toBeGreaterThan(0);

    for (let cycle = 1; cycle <= 3; cycle += 1) {
      await navigateHarness(page, '/reels');
      await page.waitForTimeout(100);
      await navigateHarness(page, '/feed');
      await page.waitForTimeout(100);
      expect(errors, `دورة ${cycle}: بلا أخطاء`).toEqual([]);
    }
    const after = await readCounts();
    expect(after, 'لا مستمعين مكررين بعد التنقل المتكرر').toEqual(before);
    await page.waitForTimeout(400);

    await scrollWindowTo(page, 300);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    const dispatched = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ], '[data-feed-post="3"]');
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    expect(await readCounts(), 'المستمعات ثابتة بعد الاستخدام').toEqual(before);
    expect(errors).toEqual([]);
  });
});

// ============================================================================
// إثبات اللمس الحقيقي للشريط السفلي في الرئيسية.
//
// لا نرسل TouchEvent مصطنعاً: كل إيماءة هنا لمس حقيقي من المتصفح عبر CDP
// (isTrusted = true) يمرّ بمسار التمرير الأصلي بلا preventDefault، مع تسجيل
// تسلسل الأحداث ومصدر التمرير وحالة الشريط في كل خطوة. نجرّب من منتصف
// المنشورات لا من أعلى الصفحة فقط: قصيرة، طويلة بطيئة، سريعة، مائلة، انعكاس
// للأسفل بعد صعود ابتدائي، تناوب متكرر، وتغيير القرار فوراً عند كل انعكاس.
// WebKit لا يوفّر سحب لمس عبر CDP، فيُثبت فيه العجلة الحقيقية أدناه.
// ============================================================================
test.describe('الرئيسية: اللمس الحقيقي للشريط السفلي (CDP)', () => {
  // سياق لمس حقيقي كالجهاز: hasTouch + isMobile + viewport هاتف، مثل اختبار
  // أداء الريلز، حتى يُنتج Input.dispatchTouchEvent تمريراً أصلياً فعلاً.
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  const TOUCH_X = 195;
  // حركات الإصبع الحقيقية التي يسلّمها المتصفح للصفحة: touchmove بعد تجاوز منطقة
  // slop، وpointermove (pointerType='touch') داخل slop — Chromium يكتم touchmove
  // داخل منطقة slop ما لم يُستهلك touchstart، فالإصبع الصغير يصل عبر pointermove.
  const browserMoves = (log: RealTouchLogEntry[]) => log.filter(entry => (
    (entry.kind === 'touch' && entry.type === 'touchmove')
    || (entry.kind === 'pointer' && entry.type === 'pointermove')
  ));

  async function prepareFeedHidden(page: Page, touch: CdpTouch): Promise<void> {
    // تمرير برمجي إلى منتصف المحتوى ثم صاعدة حقيقية قصيرة تُخفي الشريط؛
    // الإيماءة التالية تبدأ بـtouchStart فتصفّر قرار الإيماءة السابقة.
    await page.evaluate(() => window.scrollTo(0, 360));
    await touch.start(TOUCH_X, 520);
    await touch.move(TOUCH_X, 512);
    await touch.move(TOUCH_X, 504);
    await touch.move(TOUCH_X, 496);
    await touch.end();
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    await page.waitForTimeout(150);
  }

  test('اللمس الحقيقي في Feed: قصيرة وطويلة وسريعة ومائلة للأسفل تُظهر فوراً من منتصف المحتوى', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'WebKit لا يوفّر CDP لسحب اللمس؛ يُثبت فيه اختبار العجلة الحقيقية');
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await installRealTouchProbe(page);
    const touch = await openCdpTouch(page);
    const summary: Record<string, unknown> = {};
    try {
      // 1) حركة قصيرة جداً للأسفل (1–2px) من منتصف المنشورات: تُظهر فوراً.
      await prepareFeedHidden(page, touch);
      await clearRealTouchLog(page);
      await touch.start(TOUCH_X, 300);
      await touch.move(TOUCH_X, 301);
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 2_000 })
        .toBe(false);
      await touch.move(TOUCH_X, 302);
      await touch.end();
      await page.waitForTimeout(120);
      expect((await readBottomNav(page)).hidden, 'القصيرة للأسفل تبقيه ظاهراً بعد الرفع').toBe(false);
      const shortLog = await readRealTouchLog(page);
      expect(
        browserMoves(shortLog).length,
        'وصلت حركات إصبع حقيقية من المتصفح (touchmove أو pointermove)',
      ).toBeGreaterThanOrEqual(2);
      expect(
        shortLog.filter(entry => entry.kind === 'touch' || entry.kind === 'pointer')
          .every(entry => entry.trusted),
        'أحداث اللمس موثوقة (isTrusted)',
      ).toBe(true);
      expect(
        shortLog.some(entry => entry.kind === 'nav' && entry.hidden === false),
        'تسجيل انتقال الشريط من مخفي إلى ظاهر',
      ).toBe(true);
      summary.shortDown = {
        moves: browserMoves(shortLog).length,
        trustedTouches: shortLog.filter(entry => (
          (entry.kind === 'touch' || entry.kind === 'pointer') && entry.trusted
        )).length,
        navHidden: false,
      };

      // 2) حركة طويلة بطيئة للأسفل: تظهر بأول حركة وتبقى ظاهرة بلا اهتزاز.
      await prepareFeedHidden(page, touch);
      await clearRealTouchLog(page);
      await touch.start(TOUCH_X, 220);
      await touch.move(TOUCH_X, 240);
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 2_000 })
        .toBe(false);
      for (const y of [270, 310, 360, 420, 490, 560]) {
        await touch.move(TOUCH_X, y);
        await page.waitForTimeout(30);
        expect((await readBottomNav(page)).hidden, `طويلة بطيئة عند y=${y} تبقيه ظاهراً`).toBe(false);
      }
      await touch.end();
      await page.waitForTimeout(200);
      const afterLong = await readBottomNav(page);
      expect(afterLong.hidden, 'الطويلة للأسفل تبقيه ظاهراً بعد الرفع').toBe(false);
      const longLog = await readRealTouchLog(page);
      // CDP touch في Chromium قد يُرسل اللمس الحقيقي بلا تمرير أصلي في
      // headless؛ نتحقق أن أحداث اللمس موثوقة، وأن أي scroll موثوق، ونسجّل
      // التسلسل. التمرير الأصلي يثبته اختبار العجلة الحقيقية أدناه.
      expect(
        longLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
        'أحداث اللمس في السحب الطويل موثوقة',
      ).toBe(true);
      expect(
        longLog.filter(entry => entry.kind === 'scroll').every(entry => entry.trusted),
        'أحداث scroll (إن وُجدت) موثوقة',
      ).toBe(true);
      expect(
        longLog.some(entry => entry.kind === 'nav' && entry.hidden === false),
        'تسجيل انتقال الشريط إلى ظاهر أثناء السحب الطويل',
      ).toBe(true);
      summary.longSlowDown = {
        touchEvents: longLog.filter(entry => entry.kind === 'touch').length,
        scrollEvents: longLog.filter(entry => entry.kind === 'scroll').length,
      };

      // 3) حركة سريعة للأسفل: تُظهر فوراً وتبقى ظاهرة بلا فقدان استجابة.
      await prepareFeedHidden(page, touch);
      await clearRealTouchLog(page);
      await touch.start(TOUCH_X, 200);
      for (const y of [215, 235, 260, 290, 325, 360]) {
        await touch.move(TOUCH_X, y);
      }
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 2_000 })
        .toBe(false);
      await touch.end();
      await page.waitForTimeout(250);
      const afterFast = await readBottomNav(page);
      expect(afterFast.hidden, 'السريعة للأسفل تبقيه ظاهراً بعد الرفع').toBe(false);
      summary.fastDown = { visible: !afterFast.hidden };

      // 4) حركة مائلة للأسفل: أفقي كبير مع رأسي 1–3px فقط ⇒ تُظهر فوراً.
      await prepareFeedHidden(page, touch);
      await clearRealTouchLog(page);
      await touch.start(40, 300);
      await touch.move(130, 301);
      await touch.move(240, 302);
      await touch.move(350, 303);
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 2_000 })
        .toBe(false);
      await touch.end();
      await page.waitForTimeout(120);
      expect((await readBottomNav(page)).hidden, 'المائلة للأسفل تبقيه ظاهراً').toBe(false);
      const diagonalLog = await readRealTouchLog(page);
      const diagonalMoves = browserMoves(diagonalLog);
      expect(diagonalMoves.length).toBeGreaterThanOrEqual(3);
      const deltaX = (diagonalMoves.at(-1)?.x ?? 0) - (diagonalMoves[0]?.x ?? 0);
      const deltaY = (diagonalMoves.at(-1)?.y ?? 0) - (diagonalMoves[0]?.y ?? 0);
      expect(deltaX, 'الحركة الأفقية كبيرة').toBeGreaterThan(200);
      expect(deltaY, 'الحركة الرأسية للأسفل صغيرة لكنها موجبة').toBeGreaterThan(0);
      expect(deltaY).toBeLessThanOrEqual(3);
      expect(diagonalMoves.every(entry => entry.trusted), 'لمس المائلة موثوق').toBe(true);
      summary.diagonalDown = { deltaX, deltaY };

      test.info().annotations.push({
        type: 'real-touch-feed',
        description: JSON.stringify(summary),
      });
      expect(errors).toEqual([]);
    } finally {
      await touch.detach();
    }
  });

  test('اللمس الحقيقي في Feed: الانعكاس للأسفل داخل الإيماءة يُظهر فوراً والانعكاس للأعلى يُخفي والتناوب يستجيب', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'WebKit لا يوفّر CDP لسحب اللمس؛ يُثبت فيه اختبار العجلة الحقيقية');
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await installRealTouchProbe(page);
    const touch = await openCdpTouch(page);
    const summary: Record<string, unknown> = {};
    try {
      // هابطة مخفية، ثم صعود ابتدائي 20px يبقيها مخفية، ثم انعكاس للأسفل 1px
      // يُظهرها عند الانعكاس نفسه لا بعد تجاوز نقطة البداية.
      await prepareFeedHidden(page, touch);
      await clearRealTouchLog(page);
      await touch.start(TOUCH_X, 300);
      await touch.move(TOUCH_X, 290);
      await touch.move(TOUCH_X, 280);
      expect((await readBottomNav(page)).hidden, 'الصعود الابتدائي 20px يبقيها مخفية').toBe(true);
      await touch.move(TOUCH_X, 281);
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 2_000 })
        .toBe(false);
      // الاستمرار للأعلى داخل الإيماءة نفسها بعد الظهور يُخفيه فوراً.
      for (const y of [270, 250, 220, 180]) {
        await touch.move(TOUCH_X, y);
        await page.waitForTimeout(20);
        await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 2_000 })
          .toBe(true);
      }
      // رفع الإصبع ثم استمرار الصعود في الزخم يبقي الشريط مخفياً.
      await touch.end();
      await page.waitForTimeout(250);
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 2_000 })
        .toBe(true);
      const reversalLog = await readRealTouchLog(page);
      expect(reversalLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
        'لمس الانعكاس موثوق').toBe(true);
      expect(reversalLog.some(entry => entry.kind === 'nav' && entry.hidden === false),
        'تسجيل الظهور عند الانعكاس').toBe(true);
      expect(reversalLog.filter(entry => entry.kind === 'scroll').every(entry => entry.trusted),
        'أحداث scroll (إن وُجدت) موثوقة أثناء الانعكاس').toBe(true);
      summary.reversal = {
        showedOnReversal: true,
        reversedUpHides: true,
        scrollEvents: reversalLog.filter(entry => entry.kind === 'scroll').length,
      };

      // تناوب متكرر: كل صاعدة جديدة تُخفيه وكل هابطة جديدة تُظهره بلا فقدان استجابة.
      for (let round = 1; round <= 4; round += 1) {
        await touch.start(TOUCH_X, 420);
        await touch.move(TOUCH_X, 410);
        await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 2_000 })
          .toBe(true);
        await touch.move(TOUCH_X, 380);
        await touch.end();
        await page.waitForTimeout(60);
        expect((await readBottomNav(page)).hidden, `دورة ${round}: الصاعدة تُخفيه`).toBe(true);

        await touch.start(TOUCH_X, 300);
        await touch.move(TOUCH_X, 301);
        await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 2_000 })
          .toBe(false);
        await touch.move(TOUCH_X, 360);
        await touch.end();
        await page.waitForTimeout(60);
        expect((await readBottomNav(page)).hidden, `دورة ${round}: الهابطة تُظهره`).toBe(false);
      }
      summary.alternatingRounds = 4;
      test.info().annotations.push({
        type: 'real-touch-feed-reversal',
        description: JSON.stringify(summary),
      });
      expect(errors).toEqual([]);
    } finally {
      await touch.detach();
    }
  });

  test('عارض ريلز الرئيسية: اللمس الحقيقي يظهر بالانعكاس للأسفل ثم يُخفي بالانعكاس للأعلى', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'WebKit لا يوفّر CDP لسحب اللمس؛ يُثبت فيه اختبار العجلة الحقيقية');
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page, '?viewer=1');
    await expect(page.locator('.feed-reel-viewer')).toBeVisible({ timeout: 30_000 });
    // نترك المصدر .feed-reel-viewer وscroll-snap الأصلي كما هما.
    await installRealTouchProbe(page);
    const touch = await openCdpTouch(page);
    try {
      // 1) صاعدة حقيقية داخل العارض: تُخفي الشريط وتُنتج scroll أصلياً من العارض.
      // نُكمل الإيماءة لأكثر من نصف الشريحة حتى يستقر الـsnap على الشريحة
      // التالية (حركة صاعدة) فلا يقلب ارتداد الالتصاق قرار الإخفاء.
      await clearRealTouchLog(page);
      await touch.start(TOUCH_X, 460);
      for (const y of [430, 390, 340, 280, 220, 160, 90, 20]) {
        await touch.move(TOUCH_X, y);
        await page.waitForTimeout(20);
      }
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 3_000 })
        .toBe(true);
      await touch.end();
      await page.waitForTimeout(300);
      expect((await readBottomNav(page)).hidden, 'الصاعدة في العارض تُخفيه').toBe(true);
      const upLog = await readRealTouchLog(page);
      expect(upLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
        'لمس العارض موثوق').toBe(true);
      expect(
        upLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
        'أحداث لمس العارض موثوقة',
      ).toBe(true);
      expect(
        upLog.filter(entry => entry.kind === 'scroll').every(entry => entry.trusted),
        'أحداث scroll من العارض (إن وُجدت) موثوقة',
      ).toBe(true);
      await expect(page.locator('.feed-reel-viewer')).toBeVisible();

      // 2) انعكاس للأسفل داخل إيماءة جديدة: صعود 12px ثم هبوط 1px ⇒ يظهر فوراً.
      await clearRealTouchLog(page);
      await touch.start(TOUCH_X, 300);
      await touch.move(TOUCH_X, 288);
      expect((await readBottomNav(page)).hidden, 'صعود 12px في العارض يبقيها مخفية').toBe(true);
      await touch.move(TOUCH_X, 289);
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 2_000 })
        .toBe(false);
      for (const y of [260, 220, 180]) {
        await touch.move(TOUCH_X, y);
        await page.waitForTimeout(20);
        await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 2_000 })
          .toBe(true);
      }
      await touch.end();

      // 3) إيماءة صاعدة جديدة تُخفيه فوراً. (قد يعيد ارتداد الـsnap للأسفل
      // إظهاره بعد رفع الإصبع وفق قاعدة أي حركة هابطة تُظهر، فلا نقيّد الحالة
      // هنا؛ المطلوب أن تتابع الإيماءة الجديدة الاتجاه من الإصبع وحده.)
      await touch.start(TOUCH_X, 420);
      await touch.move(TOUCH_X, 410);
      await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 2_000 })
        .toBe(true);
      await touch.end();
      expect(errors).toEqual([]);
    } finally {
      await touch.detach();
    }
  });
});

test.describe('الرئيسية: عجلة الفأرة الحقيقية (Chromium وWebKit)', () => {
  const WHEEL_X = 640;

  async function readNativeScrollOffset(page: Page): Promise<number> {
    // العجلة قد تحرّك حاوية التمرير الفعلية (#root مثلاً) لا window وحده؛
    // نقيس أقصى scrollTop بين المستند وكل العناصر لنعرف أن التمرير الأصلي تحرك.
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
    // ننتظر استقرار التمرير الأصلي (بما فيه القصور الذاتي في WebKit) قبل
    // قياس خط الأساس، فلا تفسد بقية حركة العجلة السابقة قياس العجلة التالية.
    await expect.poll(async () => {
      const before = Math.round(await readNativeScrollOffset(page));
      await page.waitForTimeout(120);
      const after = Math.round(await readNativeScrollOffset(page));
      return before === after;
    }, { timeout: 6_000, intervals: [120, 120, 120] }).toBe(true);
  }

  test('عجلة الفأرة الحقيقية (Chromium وWebKit): للأسفل تُخفي وللأعلى تُظهر والتمرير الأصلي يعمل', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await installRealTouchProbe(page);
    expect((await readBottomNav(page)).hidden, 'الشريط ظاهر قبل العجلة').toBe(false);
    await waitForScrollQuiet(page);

    // عجلة حقيقية للأسفل: تُخفيه فوراً وتُحرّك المحتوى أصلاً للأسفل.
    await clearRealTouchLog(page);
    const beforeDown = await readNativeScrollOffset(page);
    await page.mouse.move(WHEEL_X, 320);
    await page.mouse.wheel(0, 240);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    await waitForScrollQuiet(page);
    expect((await readBottomNav(page)).hidden, 'العجلة للأسفل تُبقي الشريط مخفياً').toBe(true);
    const downLog = await readRealTouchLog(page);
    expect(downLog.some(entry => entry.kind === 'wheel' && entry.trusted),
      'حدث wheel حقيقي موثوق').toBe(true);
    const afterWheelDown = await readNativeScrollOffset(page);
    if (afterWheelDown <= beforeDown) {
      // نفس قاعدة اختبار الريلز القائم: بعض بيئات headless لا تُنفّذ تمرير
      // العجلة الأصلي؛ لا نخترع مروراً ونُعلن التعذّر صراحةً.
      test.skip(true, 'wheel scrolling is not available in this browser');
      return;
    }
    expect(afterWheelDown, 'التمرير الأصلي للصفحة تحرك للأسفل مع العجلة')
      .toBeGreaterThan(beforeDown);
    expect(
      downLog.filter(entry => entry.kind === 'scroll')
        .some(entry => (entry.scrollTop ?? 0) > beforeDown),
      'التمرير الأصلي للصفحة تحرك للأسفل مع العجلة',
    ).toBe(true);
    expect(downLog.some(entry => entry.kind === 'nav' && entry.hidden === true),
      'تسجيل انتقال الشريط إلى مخفي').toBe(true);

    // عجلة حقيقية للأعلى بعد استقرار التمرير: تُظهره وتعيد المحتوى أصلاً للأعلى.
    await waitForScrollQuiet(page);
    const beforeUp = await readNativeScrollOffset(page);
    expect(beforeUp, 'التمرير الأصلي تحرك للأسفل قبل عجلة الأعلى')
      .toBeGreaterThan(beforeDown);
    await clearRealTouchLog(page);
    await page.mouse.wheel(0, -240);
    await expect.poll(async () => (await readBottomNav(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await waitForScrollQuiet(page);
    expect((await readBottomNav(page)).hidden, 'العجلة للأعلى تُظهره').toBe(false);
    const upLog = await readRealTouchLog(page);
    expect(upLog.some(entry => entry.kind === 'wheel' && entry.trusted),
      'حدث wheel حقيقي موثوق للأعلى').toBe(true);
    expect(
      upLog.filter(entry => entry.kind === 'scroll')
        .some(entry => (entry.scrollTop ?? 0) < beforeUp),
      'التمرير الأصلي للصفحة عاد للأعلى مع العجلة',
    ).toBe(true);
    expect(errors).toEqual([]);
  });
});
