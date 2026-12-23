import type { Page } from '@playwright/test';

// ============================================================================
// أدوات إثبات اللمس الحقيقي للشريط السفلي (Chromium CDP + عجلة حقيقية).
//
// Input.dispatchTouchEvent لا يُرسل TouchEvent مصطنعاً بـdispatchEvent: يمرّ
// بمسار اللمس والتمرير الأصلي في المتصفح، وأحداثه isTrusted = true، ويحرّك
// المحتوى الأصلي (body أو .reels-container أو .feed-reel-viewer) فعلاً بلا
// preventDefault ولا تعطيل scroll-snap.
// WebKit لا يوفّر بروتوكول CDP لسحب اللمس، لذا تُختبر فيه العجلة الحقيقية
// (page.mouse.wheel) والتمرير البرمجي مع نفس آلة الاتجاه، ويُذكر ذلك صراحة.
// ============================================================================

export type RealTouchLogEntry = {
  kind: 'touch' | 'pointer' | 'scroll' | 'wheel' | 'nav';
  type: string;
  trusted: boolean;
  x?: number | null;
  y?: number | null;
  target?: string | null;
  scrollTop?: number | null;
  hidden?: boolean | null;
};

/** تركيب مراقب يسجّل تسلسل أحداث اللمس/التمرير/العجلة ومصدرها وحالة الشريط. */
export async function installRealTouchProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Entry = {
      kind: 'touch' | 'pointer' | 'scroll' | 'wheel' | 'nav';
      type: string;
      trusted: boolean;
      x?: number | null;
      y?: number | null;
      target?: string | null;
      scrollTop?: number | null;
      hidden?: boolean | null;
    };
    const log: Entry[] = [];
    (window as unknown as {
      __realTouchProbe?: { log: Entry[]; clear: () => void };
    }).__realTouchProbe = { log, clear: () => { log.length = 0; } };
    const nav = () => document.querySelector<HTMLElement>('nav.mobile-nav');
    const hidden = () => (nav() ? nav()!.classList.contains('is-hidden') : null);
    const round = (value: number) => Math.round(value * 100) / 100;
    const targetName = (target: EventTarget | null) => {
      if (target === null) return null;
      if (target === window) return 'window';
      if (target === document) return 'document';
      if (!(target instanceof Element)) return 'other';
      const classes = typeof target.className === 'string' ? target.className.trim() : '';
      const first = classes ? `.${classes.split(/\s+/).slice(0, 2).join('.')}` : '';
      return `${target.tagName.toLowerCase()}${first}`;
    };
    const scrollTop = (target: EventTarget | null) => {
      if (target instanceof Element) return round(Math.max(0, target.scrollTop));
      const root = document.scrollingElement as HTMLElement | null;
      return round(Math.max(
        window.scrollY || 0,
        root?.scrollTop || 0,
        document.documentElement.scrollTop || 0,
        document.body.scrollTop || 0,
      ));
    };
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      document.addEventListener(type, event => {
        const touchEvent = event as TouchEvent;
        const point = touchEvent.changedTouches?.[0] ?? touchEvent.touches?.[0];
        log.push({
          kind: 'touch',
          type,
          trusted: event.isTrusted,
          x: point ? round(point.clientX) : null,
          y: point ? round(point.clientY) : null,
          target: targetName(event.target),
          // موضع تمرير الصفحة لحظة اللمسة (الهدف نفسه ليس حاوية التمرير دائماً).
          scrollTop: scrollTop(window),
          hidden: hidden(),
        });
      }, true);
    }
    // مؤشرات اللمس: Chromium يُخفي touchmove داخل منطقة slop (15px) ما لم
    // يُستهلك touchstart، فأحداث pointer (pointerType='touch') هي ما يصل
    // فعلاً للحركات الصغيرة؛ نسجّلها كي تُقاس الحركة الحقيقية للمتصفح.
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
      document.addEventListener(type, event => {
        const pointerEvent = event as PointerEvent;
        if (pointerEvent.pointerType !== 'touch') return;
        log.push({
          kind: 'pointer',
          type,
          trusted: event.isTrusted,
          x: round(pointerEvent.clientX),
          y: round(pointerEvent.clientY),
          target: targetName(event.target),
          scrollTop: scrollTop(window),
          hidden: hidden(),
        });
      }, true);
    }
    // scroll/capture على window وdocument يلتقط تمرير المستند وعناصر التمرير
    // (مثل .reels-container و.feed-reel-viewer) معاً.
    const recordScroll = (event: Event) => {
      log.push({
        kind: 'scroll',
        type: event.type,
        trusted: event.isTrusted,
        target: targetName(event.target),
        scrollTop: scrollTop(event.target),
        hidden: hidden(),
      });
    };
    window.addEventListener('scroll', recordScroll, { capture: true, passive: true });
    document.addEventListener('scroll', recordScroll, { capture: true, passive: true });
    window.addEventListener('wheel', event => {
      log.push({
        kind: 'wheel',
        type: event.type,
        trusted: event.isTrusted,
        target: targetName(event.target),
        scrollTop: scrollTop(event.target),
        hidden: hidden(),
      });
    }, { capture: true, passive: true });
    const currentNav = nav();
    if (currentNav) {
      new MutationObserver(() => {
        log.push({
          kind: 'nav',
          type: 'class',
          trusted: true,
          target: targetName(currentNav),
          scrollTop: scrollTop(window),
          hidden: hidden(),
        });
      }).observe(currentNav, { attributes: true, attributeFilter: ['class'] });
    }
  });
}

export async function clearRealTouchLog(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __realTouchProbe?: { clear: () => void } })
      .__realTouchProbe?.clear();
  });
}

export async function readRealTouchLog(page: Page): Promise<RealTouchLogEntry[]> {
  return page.evaluate(() => (
    (window as unknown as {
      __realTouchProbe?: { log: RealTouchLogEntry[] };
    }).__realTouchProbe?.log ?? []
  ));
}

export type CdpTouch = {
  start: (x: number, y: number) => Promise<void>;
  move: (x: number, y: number) => Promise<void>;
  end: () => Promise<void>;
  detach: () => Promise<void>;
};

/** لمس حقيقي عبر بروتوكول Chromium: أحداث موثوقة وتمرير أصلي بلا preventDefault. */
export async function openCdpTouch(page: Page): Promise<CdpTouch> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', {
    enabled: true,
    maxTouchPoints: 1,
  });
  return {
    async start(x, y) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ id: 1, x, y, radiusX: 1, radiusY: 1, force: 1 }],
      });
    },
    async move(x, y) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ id: 1, x, y, radiusX: 1, radiusY: 1, force: 1 }],
      });
    },
    async end() {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
    },
    async detach() {
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
        .catch(() => undefined);
      await cdp.detach().catch(() => undefined);
    },
  };
}

/** سحب حقيقي بخطوات دقيقة (خطوات ووقت قابلان للضبط: قصير/طويل/سريع/بطيء). */
export async function dragTouch(
  touch: CdpTouch,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps: number,
  stepDelayMs: number,
): Promise<void> {
  await touch.start(from.x, from.y);
  for (let step = 1; step <= steps; step += 1) {
    const ratio = step / steps;
    await touch.move(
      Math.round(from.x + (to.x - from.x) * ratio),
      Math.round(from.y + (to.y - from.y) * ratio),
    );
    if (stepDelayMs > 0) {
      await new Promise(resolve => setTimeout(resolve, stepDelayMs));
    }
  }
}
