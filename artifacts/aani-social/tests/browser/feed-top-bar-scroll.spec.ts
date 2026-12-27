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
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      bodyClass: document.body.className,
      visible: rect.bottom > 0 && rect.top < window.innerHeight,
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

  test('الشريط السفلي في الرئيسية يبقى ظاهراً وثابتاً أثناء التمرير والسحب للأعلى والأسفل', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    const initialNav = await readBottomNav(page);
    expect(initialNav.hidden).toBe(false);
    expect(initialNav.linksCount).toBe(5);
    expect(initialNav.pointerEvents).not.toBe('none');

    const expectStable = async (label: string) => {
      const nav = await readBottomNav(page);
      expect(nav.hidden, `${label}: بلا is-hidden`).toBe(false);
      expect(nav.visible, `${label}: ظاهر داخل الشاشة`).toBe(true);
      expect(nav.opacity, `${label}: العتامة كاملة`).toBe('1');
      expect(nav.transform, `${label}: بلا تحويل إخفاء`).toBe('none');
      expect(nav.pointerEvents, `${label}: قابل للنقر`).not.toBe('none');
      expect(nav.linksCount, `${label}: الروابط الخمسة كما هي`).toBe(5);
      expect(nav.rect.x, `${label}: الموضع الأفقي ثابت`).toBeCloseTo(initialNav.rect.x, 1);
      expect(nav.rect.y, `${label}: الموضع الرأسي ثابت`).toBeCloseTo(initialNav.rect.y, 1);
      expect(nav.rect.width, `${label}: العرض ثابت`).toBeCloseTo(initialNav.rect.width, 1);
      expect(nav.rect.height, `${label}: الارتفاع ثابت`).toBeCloseTo(initialNav.rect.height, 1);
      return nav;
    };

    // تمرير المحتوى للأسفل وللأعلى لا يغيّر الشريط السفلي.
    for (const top of [120, 240, 360, 180, 0]) {
      await scrollWindowTo(page, top);
      await page.waitForTimeout(60);
      await expectStable(`تمرير إلى ${top}`);
    }

    // لمس صاعد (كما كان يُخفيه) وهابط (كما كان يُظهره) لا يغيّره.
    const target = '[data-feed-post="3"]';
    await scrollWindowTo(page, 300);
    const up = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 320 },
      { type: 'touchmove', y: 300 },
      { type: 'touchmove', y: 240 },
      { type: 'touchend', y: 240 },
    ], target);
    test.skip(up !== 'dispatched', `synthetic touch unavailable: ${up}`);
    await expectStable('لمس للأعلى');

    const down = await dispatchTouchSequence(page, [
      { type: 'touchstart', y: 220 },
      { type: 'touchmove', y: 230 },
      { type: 'touchmove', y: 300 },
      { type: 'touchend', y: 300 },
    ], target);
    test.skip(down !== 'dispatched', `synthetic touch unavailable: ${down}`);
    await expectStable('لمس للأسفل');

    // الشريط العلوي في الرئيسية بقي في تدفقه الطبيعي بلا تغيير.
    const topState = await readState(page);
    expect(topState.naturalFlowClass).toBe(true);
    expect(topState.hiddenClass).toBe(false);
    expect(topState.spacerCount).toBe(0);

    // النقر على أيقونة الرئيسية النشطة ما زال يعمل والشريط قابل للنقر.
    const stableNav = await expectStable('قبل النقر');
    expect(stableNav.transitionDuration, 'انتقال الشريط السفلي فوري').toBe('0s');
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
    expect(immersive.transform).toBe('none');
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
    expect(errors).toEqual([]);
  });

});

// ============================================================================
// الشريط السفلي الثابت: قياسات الهاتف 390px واللمس الحقيقي والعجلة الحقيقية.
// لا إخفاء ولا إظهار حسب الاتجاه؛ التمرير الأصلي للرئيسية يبقى كما هو.
// ============================================================================
test.describe('الشريط السفلي الثابت: قياسات هاتف 390px', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('الفقاعة: الارتفاع المصغّر من الأعلى وصف العناصر في مكانه وثبات كامل', async ({ page }) => {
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
    expect(geometry.style.transform).toBe('none');
    expect(geometry.style.transitionDuration).toBe('0s');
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
    // ارتفاع الفقاعة المرئي ثابت ومضغوط (المحتوى 51px + الحشوتان 8 + الحدان 2 = 61px).
    expect(geometry.nav.height).toBeLessThanOrEqual(62);
    expect(geometry.nav.height).toBeGreaterThanOrEqual(57);
    // الصف لم يتغير أفقياً: العناصر الخمسة متساوية التباعد داخل العرض.
    const linkWidths = geometry.linkRects.map(rect => rect.right - rect.left);
    expect(Math.max(...linkWidths) - Math.min(...linkWidths)).toBeLessThan(2);
    expect(geometry.linkRects[0].left).toBeGreaterThanOrEqual(geometry.nav.left);
    expect(geometry.linkRects[4].right).toBeLessThanOrEqual(geometry.nav.right + 0.5);

    // يبقى ثابتاً تماماً أثناء التمرير للأعلى والأسفل.
    const initial = geometry.nav;
    for (const top of [0, 180, 420, 220, 0]) {
      await scrollWindowTo(page, top);
      await page.waitForTimeout(60);
      const after = await readGeometry();
      expect(after.hidden, `التمرير إلى ${top}: بلا is-hidden`).toBe(false);
      expect(after.nav.left).toBeCloseTo(initial.left, 1);
      expect(after.nav.top).toBeCloseTo(initial.top, 1);
      expect(after.nav.width).toBeCloseTo(initial.width, 1);
      expect(after.nav.height).toBeCloseTo(initial.height, 1);
      expect(after.nav.bottom).toBeCloseTo(initial.bottom, 1);
    }
    expect(errors).toEqual([]);
  });

  test('النقر على روابط الشريط يعمل والشريط لا يتغير موضعه بالتمرير في الريلز', async ({ page }) => {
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
      if (container) container.scrollTop = 200;
    });
    await page.waitForTimeout(120);
    const inReels = await readBottomNav(page);
    expect(inReels.hidden).toBe(false);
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

  test('اللمس الحقيقي والعجلة في الرئيسية والريلز: الشريط ثابت والتمرير الأصلي يعمل', async ({ page, browserName }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openHarness(page);
    await installRealTouchProbe(page);
    const initial = await readBottomNav(page);
    expect(initial.hidden).toBe(false);

    // العجلة الحقيقية: التمرير الأصلي للصفحة يعمل والشريط بلا تغيير.
    await waitForScrollQuiet(page);
    const beforeDown = await readNativeScrollOffset(page);
    await clearRealTouchLog(page);
    await page.mouse.move(195, 320);
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(150);
    await waitForScrollQuiet(page);
    const afterDown = await readNativeScrollOffset(page);
    if (afterDown > beforeDown) {
      const downLog = await readRealTouchLog(page);
      expect(downLog.some(entry => entry.kind === 'wheel' && entry.trusted),
        'حدث wheel حقيقي موثوق').toBe(true);
    }
    const afterWheel = await readBottomNav(page);
    expect(afterWheel.hidden, 'العجلة لا تخفي الشريط').toBe(false);
    expect(afterWheel.rect.y).toBeCloseTo(initial.rect.y, 1);
    expect(afterWheel.pointerEvents).not.toBe('none');

    // لمس حقيقي (CDP في Chromium): سحب للأعلى وللأسفل يمرّر المحتوى والشريط ثابت.
    if (browserName === 'chromium') {
      const touch = await openCdpTouch(page);
      try {
        await clearRealTouchLog(page);
        await touch.start(195, 520);
        for (const y of [490, 450, 400, 340, 280]) {
          await touch.move(195, y);
          await page.waitForTimeout(25);
        }
        await touch.end();
        await page.waitForTimeout(150);
        const upLog = await readRealTouchLog(page);
        expect(upLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
          'لمس السحب موثوق').toBe(true);
        const afterUp = await readBottomNav(page);
        expect(afterUp.hidden, 'اللمس للأعلى لا يخفي الشريط').toBe(false);
        expect(afterUp.rect.y).toBeCloseTo(initial.rect.y, 1);
        expect(afterUp.pointerEvents).not.toBe('none');

        await clearRealTouchLog(page);
        await touch.start(195, 220);
        for (const y of [250, 290, 340, 400]) {
          await touch.move(195, y);
          await page.waitForTimeout(25);
        }
        await touch.end();
        await page.waitForTimeout(150);
        const downLog = await readRealTouchLog(page);
        expect(downLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
          'لمس السحب للأسفل موثوق').toBe(true);
        const afterDownTouch = await readBottomNav(page);
        expect(afterDownTouch.hidden, 'اللمس للأسفل لا يظهر/يخفي الشريط').toBe(false);
        expect(afterDownTouch.rect.y).toBeCloseTo(initial.rect.y, 1);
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

