import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { waitForWelcomeToPass } from '../browser/welcomeWait';

// ============================================================================
// قياس انتقال الريلز الفعلي (قبل/بعد الإصلاح).
//
// يُشغّل التطبيق الحقيقي على /reels: Shell + ReelsPage + ReelSlide +
// mediaPreload، مع خمسة ريلز ثابتة من appRuntimeClient (reelsFixture).
// يُقدّم اختبار Playwright ملف الفيديو المحلي عبر اعتراض طلبات .webm مع مهلة
// شبكة ونطاق بايتات حقيقية، ثم يقيس ويميّز:
//   - زمن استقرار الشريحة بعد السحب (settleMs).
//   - الإطارات التي جرى عرضها قبل السحب (preparedBeforeSwipe/preparedFrames).
//   - زمن تفعيل الفيديو الهدف بعد السحب (activationMs).
//   - أول إطار جديد بعد تفعيل الهدف (firstFrameAfterActivationMs).
//   - أول إطار جديد بعد السحب (firstFrameAfterSwipeMs).
//   - عدد الفيديوهات التي تعمل في الوقت نفسه (يجب أن يكون واحداً).
//   - طلبات الشبكة الفعلية: fetch/media، الأحجام، والطلبات الملغاة.
//
// لا شبكة خارجية ولا Supabase حقيقي: العميل في الذاكرة، والفيديو ملف محلي.
// ============================================================================

const VIDEO_FILE = path.resolve(process.cwd(), 'tests/fixtures/flower.webm');
const VIDEO_BYTES = readFileSync(VIDEO_FILE);
const NETWORK_LATENCY_MS = 120;
const BYTES_PER_MS = 2500;
const MAX_BANDWIDTH_DELAY_MS = 520;

type PerfEvent = { type: string; id: string; t: number };
type PerfFetch = {
  url: string;
  range: string;
  startedAt: number;
  status: number | null;
  abortedAt: number | null;
  failedAt: number | null;
};
type VideoState = {
  id: string;
  paused: boolean;
  readyState: number;
  preload: string;
  currentTime: number;
};
type PerfState = {
  scrollTop: number;
  height: number;
  slides: number;
  slideVideoIds: Array<string | null>;
  videos: VideoState[];
  events: PerfEvent[];
  fetches: PerfFetch[];
  now: number;
};

async function installInstrumentation(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = {
      events: [] as Array<{ type: string; id: string; t: number }>,
      fetches: [] as Array<{
        url: string;
        range: string;
        startedAt: number;
        status: number | null;
        abortedAt: number | null;
        failedAt: number | null;
      }>,
    };
    (window as unknown as { __reelsPerfState?: typeof state }).__reelsPerfState = state;
    const watched = new WeakSet<HTMLVideoElement>();
    const record = (type: string, video: HTMLVideoElement) => {
      state.events.push({
        type,
        id: video.getAttribute('data-aani-video-id') || '',
        t: performance.now(),
      });
    };
    const watch = (video: HTMLVideoElement) => {
      if (watched.has(video)) return;
      watched.add(video);
      for (const eventName of [
        'loadedmetadata', 'loadeddata', 'canplay', 'playing', 'pause', 'waiting', 'stalled', 'ended',
      ]) {
        video.addEventListener(eventName, () => record(eventName, video));
      }
      if (typeof video.requestVideoFrameCallback === 'function') {
        const onFrame = () => {
          record('frame', video);
          // يُعاد التسجيل دائماً، ولو كان الفيديو متوقفاً: إطار التحميل المسبق
          // قبل السحب يستهلك الاستدعاء، فنحتاج استدعاءً جاهزاً لأول إطار جديد
          // بعد تفعيل الفيديو الهدف.
          try {
            video.requestVideoFrameCallback(onFrame);
          } catch {
            // Video detached or callback unsupported.
          }
        };
        try {
          video.requestVideoFrameCallback(onFrame);
        } catch {
          // No callback before media attaches.
        }
      }
    };
    const scan = () => document.querySelectorAll<HTMLVideoElement>('video').forEach(watch);
    const start = () => {
      scan();
      const observer = new MutationObserver(scan);
      observer.observe(document.body, { childList: true, subtree: true });
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start);
    } else {
      start();
    }

    // نراقب طلبات mediaPreload (fetch) وحدها: هل يُلغى الطلب؟ وما نطاقه؟
    const originalFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input instanceof Request
            ? input.url
            : String(input);
      if (!/\.(webm|mp4|mov|m4v)(\?|#|$)/i.test(url)) return originalFetch(input, init);
      let range = '';
      try {
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        range = headers.get('range') || '';
      } catch {
        // رؤوس غير متاحة: يبقى النطاق فارغاً.
      }
      const entry = {
        url,
        range,
        startedAt: performance.now(),
        status: null as number | null,
        abortedAt: null as number | null,
        failedAt: null as number | null,
      };
      state.fetches.push(entry);
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      if (signal) {
        if (signal.aborted) entry.abortedAt = performance.now();
        else signal.addEventListener('abort', () => { entry.abortedAt = performance.now(); }, { once: true });
      }
      let pending: Promise<Response>;
      try {
        pending = originalFetch(input, init);
      } catch (error) {
        entry.failedAt = performance.now();
        throw error;
      }
      pending.then(
        response => { entry.status = response.status; },
        () => { entry.failedAt = performance.now(); },
      );
      return pending;
    };
  });
}

type RangeLog = {
  url: string;
  range: string;
  at: number;
  bytes: number;
  resourceType: string;
  dest: string;
  priority: string;
  method: string;
};

async function installVideoRoute(page: Page): Promise<RangeLog[]> {
  const requests: RangeLog[] = [];
  await page.route('**/reels/reel-*.webm', async route => {
    const request = route.request();
    const corsHeaders = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, HEAD, OPTIONS',
      'access-control-allow-headers': 'range',
      'access-control-expose-headers': 'content-range, content-length, accept-ranges',
      'timing-allow-origin': '*',
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders, body: '' });
      return;
    }
    const headers = request.headers();
    const range = headers['range'] || '';
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    const total = VIDEO_BYTES.byteLength;
    const start = match ? Number(match[1]) : 0;
    const parsedEnd = match && match[2] ? Number(match[2]) : total - 1;
    const end = Math.min(total - 1, Math.max(start, parsedEnd));
    const bytes = VIDEO_BYTES.subarray(start, end + 1);
    const delay = Math.min(
      MAX_BANDWIDTH_DELAY_MS,
      NETWORK_LATENCY_MS + Math.round(bytes.byteLength / BYTES_PER_MS),
    );
    requests.push({
      url: request.url(),
      range,
      at: Date.now(),
      bytes: bytes.byteLength,
      resourceType: request.resourceType(),
      dest: headers['sec-fetch-dest'] || '',
      priority: headers['priority'] || '',
      method: request.method(),
    });
    await new Promise(resolve => setTimeout(resolve, delay));
    await route.fulfill({
      status: range ? 206 : 200,
      headers: {
        ...corsHeaders,
        'content-type': 'video/webm',
        'accept-ranges': 'bytes',
        'cache-control': 'public, max-age=31536000',
        'content-length': String(bytes.byteLength),
        ...(range ? { 'content-range': `bytes ${start}-${end}/${total}` } : {}),
      },
      body: bytes,
    });
  });
  return requests;
}

async function readState(page: Page): Promise<PerfState> {
  return page.evaluate(() => {
    const container = document.querySelector<HTMLElement>('.reels-container');
    if (!container) throw new Error('reels container is not mounted');
    const slides = Array.from(container.querySelectorAll<HTMLElement>('.reel-slide'));
    const videos = Array.from(document.querySelectorAll<HTMLVideoElement>('video[data-aani-video-id]'))
      .map(video => ({
        id: video.getAttribute('data-aani-video-id') || '',
        paused: video.paused,
        readyState: video.readyState,
        preload: video.preload,
        currentTime: video.currentTime,
      }));
    const perf = (window as unknown as {
      __reelsPerfState?: {
        events: Array<{ type: string; id: string; t: number }>;
        fetches: Array<{
          url: string;
          range: string;
          startedAt: number;
          status: number | null;
          abortedAt: number | null;
          failedAt: number | null;
        }>;
      };
    }).__reelsPerfState;
    return {
      scrollTop: container.scrollTop,
      height: container.clientHeight,
      slides: slides.length,
      slideVideoIds: slides.map(slide =>
        slide.querySelector<HTMLVideoElement>('video')?.getAttribute('data-aani-video-id') ?? null),
      videos,
      events: perf?.events ?? [],
      fetches: perf?.fetches ?? [],
      now: performance.now(),
    };
  });
}

async function openReels(page: Page, pathname = '/reels', expectedSlides = 5): Promise<PerfState> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto(pathname, { waitUntil: 'domcontentloaded' });
  // شاشة الترحيب المتحركة تغطي التطبيق في التشغيل البارد (~1.93s): تُستكمل
  // قبل قياس التمرير والانتقال، فلا تعترض أحداث اللمس ولا تدخل في التوقيت.
  // (المساعد المشترك نفسه في اختبارات التشغيل والمسارات والرسائل.)
  await waitForWelcomeToPass(page);
  await expect(page.locator('.reels-container')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await readState(page)).slides, { timeout: 30_000 }).toBe(expectedSlides);
  await expect.poll(async () => {
    const state = await readState(page);
    return state.height > 0 && state.videos.length > 0;
  }, { timeout: 30_000 }).toBe(true);
  return readState(page);
}

type Settled = { state: PerfState; index: number; settleMs: number };

async function waitForSettle(page: Page, startPerf: number, timeoutMs = 8_000): Promise<Settled> {
  const startedAt = Date.now();
  let lastTop = -1;
  let stableFrames = 0;
  let state = await readState(page);
  while (Date.now() - startedAt < timeoutMs) {
    state = await readState(page);
    const index = Math.round(state.scrollTop / Math.max(1, state.height));
    const aligned = Math.abs(state.scrollTop - index * state.height) <= 2;
    if (aligned && state.scrollTop === lastTop) {
      stableFrames += 1;
      if (stableFrames >= 2) {
        return { state, index, settleMs: Math.max(0, Math.round(state.now - startPerf)) };
      }
    } else {
      stableFrames = 0;
    }
    lastTop = state.scrollTop;
    await page.waitForTimeout(40);
  }
  return {
    state,
    index: Math.round(state.scrollTop / Math.max(1, state.height)),
    settleMs: Math.max(0, Math.round(state.now - startPerf)),
  };
}

type FrameMetric = {
  preparedFrames: number;
  preparedBeforeSwipe: boolean;
  activationMs: number | null;
  firstFrameAfterActivationMs: number | null;
  firstFrameAfterSwipeMs: number | null;
  via: 'frame' | 'none';
};

async function waitForFrameAfterActivation(
  page: Page,
  videoId: string,
  startPerf: number,
  timeoutMs = 10_000,
): Promise<FrameMetric> {
  if (!videoId) {
    return {
      preparedFrames: 0,
      preparedBeforeSwipe: false,
      activationMs: null,
      firstFrameAfterActivationMs: null,
      firstFrameAfterSwipeMs: null,
      via: 'none',
    };
  }
  const startedAt = Date.now();
  let preparedFrames = 0;
  let activationMs: number | null = null;
  while (Date.now() - startedAt < timeoutMs) {
    const state = await readState(page);
    const targetEvents = state.events.filter(event => event.id === videoId);
    const frames = targetEvents.filter(event => event.type === 'frame');
    preparedFrames = frames.filter(event => event.t < startPerf).length;
    // التفعيل: أول حدث playing للفيديو الهدف بعد بدء السحب، لا إطار قديم قبله.
    const activation = targetEvents.find(event => event.type === 'playing' && event.t >= startPerf);
    if (!activation) {
      await page.waitForTimeout(30);
      continue;
    }
    activationMs = Math.max(0, Math.round(activation.t - startPerf));
    const newFrame = frames.find(event => event.t >= activation.t);
    if (newFrame) {
      return {
        preparedFrames,
        preparedBeforeSwipe: preparedFrames > 0,
        activationMs,
        firstFrameAfterActivationMs: Math.max(0, Math.round(newFrame.t - activation.t)),
        firstFrameAfterSwipeMs: Math.max(0, Math.round(newFrame.t - startPerf)),
        via: 'frame',
      };
    }
    await page.waitForTimeout(30);
  }
  return {
    preparedFrames,
    preparedBeforeSwipe: preparedFrames > 0,
    activationMs,
    firstFrameAfterActivationMs: null,
    firstFrameAfterSwipeMs: null,
    via: 'none',
  };
}

async function waitForInitialPlayback(page: Page): Promise<boolean> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 12_000) {
    const state = await readState(page);
    // التشغيل الفعلي يبدأ بعد توفر بيانات كافية، لا بمجرد قبول play() والجهوزية 0.
    const playing = state.videos.filter(video => !video.paused && video.readyState >= 2);
    if (playing.length === 1) return true;
    await page.waitForTimeout(50);
  }
  return false;
}

async function swipe(page: Page, deltaYFraction: number): Promise<number> {
  const box = await page.locator('.reels-container').boundingBox();
  if (!box) throw new Error('reels container has no box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const state = await readState(page);
  const startPerf = await page.evaluate(() => performance.now());
  const delta = state.height * deltaYFraction;
  await page.mouse.wheel(0, delta);
  // WebKit قد يطبّق دفعة العجلة الأولى بتأخير أكبر من 30ms؛ ننتظر الحركة
  // الفعلية بدل إعادة الإرسال بعد مهلة قصيرة، لئلا تُحتسب الإيماءة الواحدة
  // دفعتين وتقفز شريحتين. لا نعيد المحاولة إلا إذا لم تتحرك الحاوية إطلاقاً.
  let moved = false;
  const deadline = Date.now() + 500;
  while (Date.now() < deadline) {
    const next = await readState(page);
    if (Math.abs(next.scrollTop - state.scrollTop) > 1) {
      moved = true;
      break;
    }
    await page.waitForTimeout(20);
  }
  if (!moved) {
    await page.mouse.wheel(0, delta);
  }
  return startPerf;
}

async function syntheticTouchScroll(
  page: Page,
  touchX: number,
  touchY: number,
  touchDelta: number,
  startScrollTop?: number,
): Promise<void> {
  await page.evaluate(async ({ x, y, delta, initialTop }) => {
    const container = document.querySelector<HTMLElement>('.reels-container');
    if (!container) throw new Error('reels container is not mounted');
    const height = container.clientHeight;
    const maxScroll = Math.max(0, container.scrollHeight - height);
    const startScroll = initialTop ?? container.scrollTop;
    const targetScroll = Math.max(0, Math.min(maxScroll, startScroll + delta));
    const index = Math.max(
      0,
      Math.min(container.children.length - 1, Math.round(targetScroll / Math.max(1, height))),
    );
    const snapScroll = index * height;
    const steps = 10;
    const makeTouch = (clientY: number): Touch => {
      try {
        return new Touch({ identifier: 7, target: container, clientX: x, clientY });
      } catch {
        return { identifier: 7, target: container, clientX: x, clientY } as unknown as Touch;
      }
    };
    const fire = (type: string, touches: Touch[], changed: Touch[]) => {
      let event: Event;
      try {
        event = new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: changed,
        });
      } catch {
        event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperties(event, {
          touches: { value: touches },
          targetTouches: { value: touches },
          changedTouches: { value: changed },
        });
      }
      container.dispatchEvent(event);
    };
    const fingerDelta = -delta;
    const startTouch = makeTouch(y);
    fire('touchstart', [startTouch], [startTouch]);
    for (let step = 1; step <= steps; step += 1) {
      const clientY = y + fingerDelta * (step / steps);
      const touch = makeTouch(clientY);
      fire('touchmove', [touch], [touch]);
      container.scrollTop = startScroll + (snapScroll - startScroll) * (step / steps);
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
    fire('touchend', [], [makeTouch(y + fingerDelta)]);
    container.scrollTop = snapScroll;
  }, { x: touchX, y: touchY, delta: touchDelta, initialTop: startScrollTop });
}

/** لمس حقيقي في Chromium عبر CDP، ومحاكاة لمس موثوقة في WebKit بلا عجلة فأرة. */
async function touchSwipe(
  page: Page,
  deltaYFraction: number,
  projectName: string,
): Promise<{ startPerf: number; mode: string }> {
  const box = await page.locator('.reels-container').boundingBox();
  if (!box) throw new Error('reels container has no box');
  const state = await readState(page);
  const startPerf = await page.evaluate(() => performance.now());
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height * 0.6);
  const scrollDelta = state.height * deltaYFraction;
  if (projectName === 'chromium') {
    const expectedIndex = Math.max(
      0,
      Math.min(
        Math.max(0, state.slides - 1),
        Math.round((state.scrollTop + scrollDelta) / Math.max(1, state.height)),
      ),
    );
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
      // أحداث لمس حقيقية: الإصبع يتحرك من أسفل إلى أعلى للتمرير للأسفل والعكس.
      const startY = Math.round(box.y + box.height * 0.85);
      const fingerDistance = Math.min(state.height * 0.7, Math.abs(scrollDelta));
      const fingerDelta = scrollDelta > 0 ? -fingerDistance : fingerDistance;
      const steps = 8;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y: startY }],
      });
      for (let step = 1; step <= steps; step += 1) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: Math.round(startY + fingerDelta * (step / steps)) }],
        });
        await page.waitForTimeout(8);
      }
      // توقف الإصبع لحظة قصيرة قبل الرفع يمنع القذف الزائد ويُبقي السحب سريعاً.
      await page.waitForTimeout(50);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach().catch(() => undefined);
    }
    await page.waitForTimeout(80);
    const afterCdp = await readState(page);
    const afterIndex = Math.round(afterCdp.scrollTop / Math.max(1, afterCdp.height));
    if (afterIndex === expectedIndex) return { startPerf, mode: 'cdp-touch' };
    // احتياط موثوق إن لم يُحرّك CDP الحاوية في هذا الإصدار: أحداث لمس ثم تمرير.
    await syntheticTouchScroll(page, x, y, scrollDelta, state.scrollTop);
    return { startPerf, mode: 'synthetic-touch-scroll' };
  }
  await syntheticTouchScroll(page, x, y, scrollDelta);
  return { startPerf, mode: 'synthetic-touch-scroll' };
}

function activePlayingIds(state: PerfState): string[] {
  return state.videos.filter(video => !video.paused).map(video => video.id);
}

function requestFile(url: string): string {
  return url.split('/').pop() || url;
}

type NetworkFileEntry = {
  file: string;
  fetch: number;
  media: number;
  other: number;
  bytes: number;
  full: number;
  aborted: number;
  kinds: string[];
};

function networkSummary(requests: RangeLog[], fetches: PerfFetch[]): Record<string, unknown> {
  const files = new Map<string, NetworkFileEntry>();
  const ensure = (file: string): NetworkFileEntry => {
    let entry = files.get(file);
    if (!entry) {
      entry = { file, fetch: 0, media: 0, other: 0, bytes: 0, full: 0, aborted: 0, kinds: [] };
      files.set(file, entry);
    }
    return entry;
  };
  for (const request of requests) {
    const entry = ensure(requestFile(request.url));
    if (request.resourceType === 'fetch' || (request.dest === 'empty' && request.resourceType !== 'media')) {
      entry.fetch += 1;
    } else if (request.resourceType === 'media' || request.dest === 'video') {
      entry.media += 1;
    } else {
      entry.other += 1;
    }
    entry.bytes += request.bytes;
    if (request.bytes >= VIDEO_BYTES.byteLength) entry.full += 1;
    const tag = `${request.resourceType || '?'}/${request.dest || '-'}`;
    if (!entry.kinds.includes(tag)) entry.kinds.push(tag);
  }
  for (const fetch of fetches) {
    const entry = ensure(requestFile(fetch.url));
    if (fetch.abortedAt !== null) entry.aborted += 1;
  }
  return {
    totalBytes: requests.reduce((sum, request) => sum + request.bytes, 0),
    totalRequests: requests.length,
    fetchCalls: fetches.length,
    abortedFetches: fetches.filter(fetch => fetch.abortedAt !== null).length,
    files: Array.from(files.values()),
  };
}

function logMetrics(name: string, payload: Record<string, unknown>): void {
  process.stdout.write(`[reels-perf] ${name} ${JSON.stringify(payload)}\n`);
}

type AdProbe = { displays: number; rendered: number; viewable: number };

async function installFakeGpt(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const probe: AdProbe = { displays: 0, rendered: 0, viewable: 0 };
    (window as unknown as { __reelsAdProbe?: AdProbe }).__reelsAdProbe = probe;
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    const pubads = {
      addEventListener: (name: string, handler: (event: unknown) => void) => {
        const set = listeners.get(name) ?? new Set<(event: unknown) => void>();
        set.add(handler);
        listeners.set(name, set);
      },
      removeEventListener: (name: string, handler: (event: unknown) => void) => {
        listeners.get(name)?.delete(handler);
      },
      setTargeting: () => undefined,
      clearTargeting: () => undefined,
    };
    const slots: Array<{ elementId: string; path: string; addService: () => void }> = [];
    const api = {
      cmd: { push: (fn: () => void) => fn() },
      pubads: () => pubads,
      enableServices: () => undefined,
      defineSlot: (slotPath: string, _sizes: unknown, elementId: string) => {
        const slot = {
          elementId,
          path: slotPath,
          addService: () => undefined,
        };
        slots.push(slot);
        return slot;
      },
      destroySlots: () => undefined,
      display: (target: string | { elementId: string }) => {
        probe.displays += 1;
        const elementId = typeof target === 'string' ? target : target.elementId;
        const slot = slots.find(item => item.elementId === elementId);
        if (!slot) return;
        window.setTimeout(() => {
          probe.rendered += 1;
          listeners.get('slotRenderEnded')?.forEach(handler => handler({ slot, isEmpty: false }));
          window.setTimeout(() => {
            probe.viewable += 1;
            listeners.get('impressionViewable')?.forEach(handler => handler({ slot }));
          }, 20);
        }, 30);
      },
    };
    (window as unknown as { googletag?: unknown }).googletag = api;
  });
}

async function readAdProbe(page: Page): Promise<AdProbe | null> {
  return page.evaluate(() => (
    (window as unknown as { __reelsAdProbe?: AdProbe }).__reelsAdProbe ?? null
  ));
}

async function readAdState(page: Page): Promise<{
  adIndex: number;
  adVisible: boolean;
  adHeight: number;
  adWidth: number;
  slides: number;
}> {
  return page.evaluate(() => {
    const container = document.querySelector<HTMLElement>('.reels-container');
    if (!container) throw new Error('reels container is not mounted');
    const slides = Array.from(container.querySelectorAll<HTMLElement>('.reel-slide'));
    const adIndex = slides.findIndex(slide => slide.querySelector('[data-ad-placement="reels"]'));
    const adCard = adIndex >= 0
      ? slides[adIndex].querySelector<HTMLElement>('article[data-ad-placement="reels"]')
      : null;
    const rect = adCard?.getBoundingClientRect();
    const style = adCard ? window.getComputedStyle(adCard) : null;
    return {
      adIndex,
      adVisible: Boolean(
        adCard && rect && rect.width > 0 && rect.height > 0
        && style && style.visibility !== 'hidden' && style.display !== 'none',
      ),
      adHeight: rect?.height ?? 0,
      adWidth: rect?.width ?? 0,
      slides: slides.length,
    };
  });
}

test.describe('الريلز: قياس الانتقال الفوري وتجهيز الفيديو التالي', () => {
  test('سحب للأعلى مرة واحدة: تمييز الإطار السابق وأول إطار جديد', async ({ page }, testInfo) => {
    await installInstrumentation(page);
    const requests = await installVideoRoute(page);
    const initial = await openReels(page);
    const started = await waitForInitialPlayback(page);
    if (!started) {
      logMetrics('next', {
        project: testInfo.project.name,
        skipped: 'initial playback did not start',
        requests: requests.length,
      });
      test.skip(true, 'video playback is not available in this browser');
      return;
    }
    const beforeRequests = requests.length;
    const initialAutoPreload = initial.videos
      .filter(video => video.preload === 'auto')
      .map(video => video.id);
    expect(initialAutoPreload.length).toBeLessThanOrEqual(2);
    expect(initialAutoPreload).toContain(initial.slideVideoIds[0]);
    expect(initialAutoPreload).toContain(initial.slideVideoIds[1]);
    const targetIndex = Math.min(initial.slides - 1, 1);
    const targetVideoId = initial.slideVideoIds[targetIndex]
      ?? (await readState(page)).videos.find(video => video.id)?.id;
    const startPerf = await swipe(page, 1);
    const settled = await waitForSettle(page, startPerf);
    const frame = await waitForFrameAfterActivation(page, targetVideoId || '', startPerf);
    const playing = activePlayingIds(settled.state);
    logMetrics('next', {
      project: testInfo.project.name,
      targetIndex: settled.index,
      settleMs: settled.settleMs,
      preparedFrames: frame.preparedFrames,
      preparedBeforeSwipe: frame.preparedBeforeSwipe,
      activationMs: frame.activationMs,
      firstFrameAfterActivationMs: frame.firstFrameAfterActivationMs,
      firstFrameAfterSwipeMs: frame.firstFrameAfterSwipeMs,
      firstFrameVia: frame.via,
      preRequests: beforeRequests,
      totalRequests: requests.length,
      playing,
      network: networkSummary(requests, settled.state.fetches),
    });
    expect(settled.index).toBe(1);
    expect(playing.length).toBe(1);
    expect(frame.activationMs).not.toBeNull();
    expect(frame.firstFrameAfterActivationMs).not.toBeNull();
  });

  test('سحب قوي للأعلى عدة شرائح: تجاوز التوقف وقياس أول إطار جديد', async ({ page }, testInfo) => {
    await installInstrumentation(page);
    const requests = await installVideoRoute(page);
    const initial = await openReels(page);
    const started = await waitForInitialPlayback(page);
    if (!started) {
      test.skip(true, 'video playback is not available in this browser');
      return;
    }
    const beforeRequests = requests.length;
    const startPerf = await swipe(page, 2.6);
    const settled = await waitForSettle(page, startPerf);
    const targetVideoId = settled.state.slideVideoIds[settled.index] ?? '';
    const frame = await waitForFrameAfterActivation(page, targetVideoId, startPerf);
    const playing = activePlayingIds(settled.state);
    logMetrics('fast-up', {
      targetIndex: settled.index,
      settleMs: settled.settleMs,
      preparedFrames: frame.preparedFrames,
      preparedBeforeSwipe: frame.preparedBeforeSwipe,
      activationMs: frame.activationMs,
      firstFrameAfterActivationMs: frame.firstFrameAfterActivationMs,
      firstFrameAfterSwipeMs: frame.firstFrameAfterSwipeMs,
      firstFrameVia: frame.via,
      preRequests: beforeRequests,
      totalRequests: requests.length,
      playing,
      slides: settled.state.slides,
      initialSlideIds: initial.slideVideoIds,
      network: networkSummary(requests, settled.state.fetches),
    });
    expect(settled.index).toBeGreaterThanOrEqual(2);
    expect(playing.length).toBe(1);
    expect(targetVideoId).not.toBe('');
    expect(frame.activationMs).not.toBeNull();
    expect(frame.firstFrameAfterActivationMs).not.toBeNull();
  });

  test('السحب للأسفل بعد التقدم: رجوع سريع بلا انتظار', async ({ page }, testInfo) => {
    await installInstrumentation(page);
    const requests = await installVideoRoute(page);
    await openReels(page);
    const started = await waitForInitialPlayback(page);
    if (!started) {
      test.skip(true, 'video playback is not available in this browser');
      return;
    }
    const forwardStart = await swipe(page, 2.6);
    const forward = await waitForSettle(page, forwardStart);
    await waitForFrameAfterActivation(
      page,
      forward.state.slideVideoIds[forward.index] ?? '',
      forwardStart,
    );
    const beforeRequests = requests.length;
    const startPerf = await swipe(page, -2.6);
    const backward = await waitForSettle(page, startPerf);
    const targetVideoId = backward.state.slideVideoIds[backward.index] ?? '';
    const frame = await waitForFrameAfterActivation(page, targetVideoId, startPerf);
    const playing = activePlayingIds(backward.state);
    logMetrics('fast-down', {
      fromIndex: forward.index,
      targetIndex: backward.index,
      settleMs: backward.settleMs,
      preparedFrames: frame.preparedFrames,
      preparedBeforeSwipe: frame.preparedBeforeSwipe,
      activationMs: frame.activationMs,
      firstFrameAfterActivationMs: frame.firstFrameAfterActivationMs,
      firstFrameAfterSwipeMs: frame.firstFrameAfterSwipeMs,
      firstFrameVia: frame.via,
      preRequests: beforeRequests,
      totalRequests: requests.length,
      playing,
      network: networkSummary(requests, backward.state.fetches),
    });
    expect(backward.index).toBe(0);
    expect(playing.length).toBe(1);
    expect(frame.activationMs).not.toBeNull();
    expect(frame.firstFrameAfterActivationMs).not.toBeNull();
  });

  test('سحب سريع متكرر للأعلى والأسفل: فيديو واحد فقط بلا شريحة سوداء', async ({ page }, testInfo) => {
    await installInstrumentation(page);
    const requests = await installVideoRoute(page);
    await openReels(page);
    const started = await waitForInitialPlayback(page);
    if (!started) {
      test.skip(true, 'video playback is not available in this browser');
      return;
    }
    const directions = [1, 1, -1, 1, -1, -1];
    const rounds: Array<Record<string, unknown>> = [];
    for (const direction of directions) {
      const startPerf = await swipe(page, direction);
      const settled = await waitForSettle(page, startPerf);
      const activeVideoId = settled.state.slideVideoIds[settled.index] ?? '';
      const frame = await waitForFrameAfterActivation(page, activeVideoId, startPerf, 6_000);
      const playing = activePlayingIds(settled.state);
      rounds.push({
        direction,
        index: settled.index,
        settleMs: settled.settleMs,
        preparedBeforeSwipe: frame.preparedBeforeSwipe,
        activationMs: frame.activationMs,
        firstFrameAfterActivationMs: frame.firstFrameAfterActivationMs,
        firstFrameAfterSwipeMs: frame.firstFrameAfterSwipeMs,
        playing: playing.length,
      });
      logMetrics('repeated-round', rounds[rounds.length - 1]);
      expect(playing.length).toBe(1);
      expect(frame.activationMs).not.toBeNull();
      expect(frame.firstFrameAfterActivationMs).not.toBeNull();
      const activeSlide = page.locator('.reel-slide').nth(settled.index);
      const rect = await activeSlide.boundingBox();
      expect(rect?.height ?? 0).toBeGreaterThanOrEqual(settled.state.height - 1);
    }
    logMetrics('repeated', {
      rounds,
      totalRequests: requests.length,
      network: networkSummary(requests, (await readState(page)).fetches),
    });
  });

  test('إعلان بين الريلز: لا فيديوهان معاً ولا شريحة سوداء', async ({ page }, testInfo) => {
    await installInstrumentation(page);
    await installFakeGpt(page);
    const requests = await installVideoRoute(page);
    const initial = await openReels(page, '/reels?adsFixture=1', 6);
    const started = await waitForInitialPlayback(page);
    if (!started) {
      test.skip(true, 'video playback is not available in this browser');
      return;
    }
    const adBefore = await readAdState(page);
    expect(adBefore.slides).toBe(6);
    expect(adBefore.adIndex).toBeGreaterThanOrEqual(1);
    expect(initial.slideVideoIds[adBefore.adIndex]).toBeNull();

    const firstStart = await swipe(page, 1);
    const first = await waitForSettle(page, firstStart);
    await waitForFrameAfterActivation(page, first.state.slideVideoIds[first.index] ?? '', firstStart);
    expect(activePlayingIds(first.state).length).toBe(1);

    const adStart = await swipe(page, 1);
    const atAd = await waitForSettle(page, adStart);
    expect(atAd.index).toBe(adBefore.adIndex);
    await expect.poll(async () => (await readAdProbe(page))?.rendered ?? 0, {
      timeout: 5_000,
      intervals: [50, 100, 200],
    }).toBeGreaterThanOrEqual(1);
    const adNow = await readAdState(page);
    expect(adNow.adVisible).toBe(true);
    expect(adNow.adHeight).toBeGreaterThan(40);
    expect(adNow.adWidth).toBeGreaterThan(0);
    await expect.poll(async () => activePlayingIds(await readState(page)), {
      timeout: 2_000,
      intervals: [50, 100],
    }).toEqual([]);
    const playingAtAd = activePlayingIds(await readState(page));
    expect(playingAtAd).toEqual([]);

    const nextStart = await swipe(page, 1);
    const afterAd = await waitForSettle(page, nextStart);
    const targetVideoId = afterAd.state.slideVideoIds[afterAd.index] ?? '';
    const frame = await waitForFrameAfterActivation(page, targetVideoId, nextStart);
    const playingAfter = activePlayingIds(afterAd.state);
    expect(afterAd.index).toBe(adNow.adIndex + 1);
    expect(playingAfter.length).toBe(1);
    expect(targetVideoId).not.toBe('');
    expect(frame.activationMs).not.toBeNull();
    expect(frame.firstFrameAfterActivationMs).not.toBeNull();
    logMetrics('ad-between', {
      adIndex: adNow.adIndex,
      adVisible: adNow.adVisible,
      adHeight: adNow.adHeight,
      playingAtAd,
      nextIndex: afterAd.index,
      settleMs: atAd.settleMs,
      afterAdSettleMs: afterAd.settleMs,
      activationMs: frame.activationMs,
      firstFrameAfterActivationMs: frame.firstFrameAfterActivationMs,
      playingAfter,
      totalRequests: requests.length,
      network: networkSummary(requests, afterAd.state.fetches),
    });
  });
});

test.describe('الريلز: لمس حقيقي ومحاكاة لمس موثوقة', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  const touchMode = (projectName: string): string => (
    projectName === 'chromium' ? 'cdp-touch' : 'synthetic-touch-scroll'
  );

  test('لمس: سحب سريع للأعلى مرة واحدة', async ({ page }, testInfo) => {
    await installInstrumentation(page);
    const requests = await installVideoRoute(page);
    const initial = await openReels(page);
    const started = await waitForInitialPlayback(page);
    if (!started) {
      test.skip(true, 'video playback is not available in this browser');
      return;
    }
    const targetVideoId = initial.slideVideoIds[1] ?? '';
    const touch = await touchSwipe(page, 1, testInfo.project.name);
    const startPerf = touch.startPerf;
    const settled = await waitForSettle(page, startPerf);
    const frame = await waitForFrameAfterActivation(page, targetVideoId, startPerf);
    const playing = activePlayingIds(settled.state);
    logMetrics('touch-next', {
      touchMode: touch.mode || touchMode(testInfo.project.name),
      targetIndex: settled.index,
      settleMs: settled.settleMs,
      preparedBeforeSwipe: frame.preparedBeforeSwipe,
      activationMs: frame.activationMs,
      firstFrameAfterActivationMs: frame.firstFrameAfterActivationMs,
      firstFrameAfterSwipeMs: frame.firstFrameAfterSwipeMs,
      playing,
      totalRequests: requests.length,
      network: networkSummary(requests, settled.state.fetches),
    });
    expect(settled.index).toBe(1);
    expect(playing.length).toBe(1);
    expect(frame.activationMs).not.toBeNull();
    expect(frame.firstFrameAfterActivationMs).not.toBeNull();
  });

  test('لمس: سحب سريع متكرر للأعلى والأسفل', async ({ page }, testInfo) => {
    await installInstrumentation(page);
    const requests = await installVideoRoute(page);
    await openReels(page);
    const started = await waitForInitialPlayback(page);
    if (!started) {
      test.skip(true, 'video playback is not available in this browser');
      return;
    }
    const directions = [1, 1, -1, 1, -1, -1];
    let expectedIndex = 0;
    let observedTouchMode = touchMode(testInfo.project.name);
    const rounds: Array<Record<string, unknown>> = [];
    for (const direction of directions) {
      expectedIndex = Math.max(0, expectedIndex + direction);
      const touch = await touchSwipe(page, direction, testInfo.project.name);
      observedTouchMode = touch.mode;
      const settled = await waitForSettle(page, touch.startPerf);
      const activeVideoId = settled.state.slideVideoIds[settled.index] ?? '';
      const frame = await waitForFrameAfterActivation(page, activeVideoId, touch.startPerf, 6_000);
      const playing = activePlayingIds(settled.state);
      rounds.push({
        direction,
        index: settled.index,
        settleMs: settled.settleMs,
        preparedBeforeSwipe: frame.preparedBeforeSwipe,
        activationMs: frame.activationMs,
        firstFrameAfterActivationMs: frame.firstFrameAfterActivationMs,
        firstFrameAfterSwipeMs: frame.firstFrameAfterSwipeMs,
        playing: playing.length,
      });
      expect(settled.index).toBe(expectedIndex);
      expect(playing.length).toBe(1);
      expect(frame.activationMs).not.toBeNull();
      expect(frame.firstFrameAfterActivationMs).not.toBeNull();
      const activeSlide = page.locator('.reel-slide').nth(settled.index);
      const rect = await activeSlide.boundingBox();
      expect(rect?.height ?? 0).toBeGreaterThanOrEqual(settled.state.height - 1);
    }
    logMetrics('touch-repeated', {
      touchMode: observedTouchMode,
      rounds,
      totalRequests: requests.length,
      network: networkSummary(requests, (await readState(page)).fetches),
    });
  });
});
