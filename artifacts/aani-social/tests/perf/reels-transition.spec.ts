import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

// ============================================================================
// قياس انتقال الريلز الفعلي (قبل/بعد الإصلاح).
//
// يُشغّل التطبيق الحقيقي على /reels: Shell + ReelsPage + ReelSlide +
// mediaPreload، مع خمسة ريلز ثابتة من appRuntimeClient (reelsFixture).
// يُقدّم اختبار Playwright ملف الفيديو المحلي عبر اعتراض طلبات .webm مع مهلة
// شبكة ونطاق بايتات حقيقية، ثم يقيس:
//   - زمن استقرار الشريحة بعد دفعة تمرير (settleMs).
//   - زمن أول إطار معروض للفيديو الهدف (firstFrameMs؛ 0 يعني جاهزاً قبل
//     بدء السحب).
//   - عدد الفيديوهات التي تعمل في الوقت نفسه (يجب أن يكون واحداً).
//
// لا شبكة خارجية ولا Supabase حقيقي: العميل في الذاكرة، والفيديو ملف محلي.
// ============================================================================

const VIDEO_FILE = path.resolve(process.cwd(), 'tests/fixtures/flower.webm');
const VIDEO_BYTES = readFileSync(VIDEO_FILE);
const NETWORK_LATENCY_MS = 120;
const BYTES_PER_MS = 2500;
const MAX_BANDWIDTH_DELAY_MS = 520;

type PerfEvent = { type: string; id: string; t: number };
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
  now: number;
};

async function installInstrumentation(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = {
      events: [] as Array<{ type: string; id: string; t: number }>,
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
          if (!video.paused) {
            try {
              video.requestVideoFrameCallback(onFrame);
            } catch {
              // Video detached or callback unsupported.
            }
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
  });
}

type RangeLog = { url: string; range: string; at: number; bytes: number };

async function installVideoRoute(page: Page): Promise<RangeLog[]> {
  const requests: RangeLog[] = [];
  await page.route('**/reels/reel-*.webm', async route => {
    const corsHeaders = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, HEAD, OPTIONS',
      'access-control-allow-headers': 'range',
      'access-control-expose-headers': 'content-range, content-length, accept-ranges',
      'timing-allow-origin': '*',
    };
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders, body: '' });
      return;
    }
    const range = route.request().headers()['range'] || '';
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
      url: route.request().url(),
      range,
      at: Date.now(),
      bytes: bytes.byteLength,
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
      __reelsPerfState?: { events: Array<{ type: string; id: string; t: number }> };
    }).__reelsPerfState;
    return {
      scrollTop: container.scrollTop,
      height: container.clientHeight,
      slides: slides.length,
      slideVideoIds: slides.map(slide =>
        slide.querySelector<HTMLVideoElement>('video')?.getAttribute('data-aani-video-id') ?? null),
      videos,
      events: perf?.events ?? [],
      now: performance.now(),
    };
  });
}

async function openReels(page: Page): Promise<PerfState> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto('/reels', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.reels-container')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await readState(page)).slides, { timeout: 30_000 }).toBe(5);
  await expect.poll(async () => {
    const state = await readState(page);
    return state.height > 0 && state.videos.length > 0;
  }, { timeout: 30_000 }).toBe(true);
  return readState(page);
}

type Settled = { state: PerfState; index: number; settleMs: number };

async function waitForSettle(page: Page, timeoutMs = 8_000): Promise<Settled> {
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
        return { state, index, settleMs: Date.now() - startedAt };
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
    settleMs: Date.now() - startedAt,
  };
}

async function waitForFirstFrame(
  page: Page,
  videoId: string,
  startedAtPerf: number,
  timeoutMs = 10_000,
): Promise<{ firstFrameMs: number | null; via: string }> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const events = (await readState(page)).events;
    const frames = events.filter(event => event.id === videoId && event.type === 'frame');
    const afterStart = frames.find(event => event.t >= startedAtPerf);
    if (afterStart) return { firstFrameMs: Math.max(0, Math.round(afterStart.t - startedAtPerf)), via: 'frame' };
    if (frames.length > 0) return { firstFrameMs: 0, via: 'frame-before-swipe' };
    const playing = events.filter(event => event.id === videoId && event.type === 'playing');
    const afterPlaying = playing.find(event => event.t >= startedAtPerf);
    if (afterPlaying) return { firstFrameMs: Math.max(0, Math.round(afterPlaying.t - startedAtPerf)), via: 'playing' };
    if (playing.length > 0) return { firstFrameMs: 0, via: 'playing-before-swipe' };
    await page.waitForTimeout(50);
  }
  return { firstFrameMs: null, via: 'none' };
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
  await page.mouse.wheel(0, state.height * deltaYFraction);
  return startPerf;
}

function activePlayingIds(state: PerfState): string[] {
  return state.videos.filter(video => !video.paused).map(video => video.id);
}

function logMetrics(name: string, payload: Record<string, unknown>): void {
  process.stdout.write(`[reels-perf] ${name} ${JSON.stringify(payload)}\n`);
}

function targetTimeline(state: PerfState, videoId: string, startPerf: number): string[] {
  if (!videoId) return [];
  return state.events
    .filter(event => event.id === videoId && event.t >= startPerf - 1500)
    .slice(-24)
    .map(event => `${event.type}@${Math.round(event.t - startPerf)}`);
}

function requestTimeline(requests: RangeLog[]): string[] {
  return requests.map(request => {
    const file = request.url.split('/').pop() || request.url;
    const range = request.range.replace(/^bytes=/, '') || 'full';
    return `${file}:${range}:${Math.round(request.bytes / 1024)}k`;
  });
}

function videoTimeline(state: PerfState): string[] {
  return state.videos.map(video => (
    `${video.id.slice(3, 8)}:${video.paused ? 'paused' : 'playing'}:rs${video.readyState}:${video.preload}`
  ));
}

test.describe('الريلز: قياس الانتقال الفوري وتجهيز الفيديو التالي', () => {
  test('سحب للأعلى مرة واحدة: قياس الاستقرار وأول إطار', async ({ page }, testInfo) => {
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
    const targetIndex = Math.min(initial.slides - 1, 1);
    const targetVideoId = initial.slideVideoIds[targetIndex]
      ?? (await readState(page)).videos.find(video => video.id)?.id;
    const startPerf = await swipe(page, 1);
    const settled = await waitForSettle(page);
    const frame = await waitForFirstFrame(page, targetVideoId || '', startPerf);
    const playing = activePlayingIds(settled.state);
    const finalState = await readState(page);
    logMetrics('next', {
      project: testInfo.project.name,
      targetIndex: settled.index,
      settleMs: settled.settleMs,
      firstFrameMs: frame.firstFrameMs,
      firstFrameVia: frame.via,
      preRequests: beforeRequests,
      totalRequests: requests.length,
      playing,
      target: targetTimeline(finalState, targetVideoId || '', startPerf),
      videos: videoTimeline(finalState),
      requests: requestTimeline(requests),
    });
    expect(settled.index).toBe(1);
    expect(playing.length).toBe(1);
  });

  test('سحب قوي للأعلى عدة شرائح: قياس تجاوز التوقف وأول إطار', async ({ page }, testInfo) => {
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
    const settled = await waitForSettle(page);
    const targetVideoId = settled.state.slideVideoIds[settled.index] ?? '';
    const frame = await waitForFirstFrame(page, targetVideoId, startPerf);
    const playing = activePlayingIds(settled.state);
    const finalState = await readState(page);
    logMetrics('fast-up', {
      project: testInfo.project.name,
      targetIndex: settled.index,
      settleMs: settled.settleMs,
      firstFrameMs: frame.firstFrameMs,
      firstFrameVia: frame.via,
      preRequests: beforeRequests,
      totalRequests: requests.length,
      playing,
      slides: settled.state.slides,
      initialSlideIds: initial.slideVideoIds,
      target: targetTimeline(finalState, targetVideoId, startPerf),
      videos: videoTimeline(finalState),
      requests: requestTimeline(requests),
    });
    expect(settled.index).toBeGreaterThanOrEqual(2);
    expect(playing.length).toBe(1);
    expect(targetVideoId).not.toBe('');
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
    await swipe(page, 2.6);
    const forward = await waitForSettle(page);
    await waitForFirstFrame(
      page,
      forward.state.slideVideoIds[forward.index] ?? '',
      await page.evaluate(() => performance.now()),
    );
    const beforeRequests = requests.length;
    const startPerf = await swipe(page, -2.6);
    const backward = await waitForSettle(page);
    const targetVideoId = backward.state.slideVideoIds[backward.index] ?? '';
    const frame = await waitForFirstFrame(page, targetVideoId, startPerf);
    const playing = activePlayingIds(backward.state);
    const finalState = await readState(page);
    logMetrics('fast-down', {
      project: testInfo.project.name,
      fromIndex: forward.index,
      targetIndex: backward.index,
      settleMs: backward.settleMs,
      firstFrameMs: frame.firstFrameMs,
      firstFrameVia: frame.via,
      preRequests: beforeRequests,
      totalRequests: requests.length,
      playing,
      target: targetTimeline(finalState, targetVideoId, startPerf),
      videos: videoTimeline(finalState),
      requests: requestTimeline(requests),
    });
    expect(backward.index).toBe(0);
    expect(playing.length).toBe(1);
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
      const startPerf = await page.evaluate(() => performance.now());
      await swipe(page, direction);
      const settled = await waitForSettle(page);
      const activeVideoId = settled.state.slideVideoIds[settled.index] ?? '';
      const frame = await waitForFirstFrame(page, activeVideoId, startPerf, 6_000);
      const playing = activePlayingIds(settled.state);
      rounds.push({
        direction,
        index: settled.index,
        settleMs: settled.settleMs,
        firstFrameMs: frame.firstFrameMs,
        playing: playing.length,
        target: targetTimeline(settled.state, activeVideoId, startPerf),
      });
      expect(playing.length).toBe(1);
      const activeSlide = page.locator('.reel-slide').nth(settled.index);
      const rect = await activeSlide.boundingBox();
      expect(rect?.height ?? 0).toBeGreaterThanOrEqual(settled.state.height - 1);
    }
    logMetrics('repeated', {
      project: testInfo.project.name,
      rounds,
      totalRequests: requests.length,
    });
  });
});
