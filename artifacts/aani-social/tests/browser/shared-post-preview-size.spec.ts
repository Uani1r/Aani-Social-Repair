import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

// ============================================================================
// بطاقة المشاركة في الرسائل: المساحة محجوزة وثابتة من أول رسم.
//
// اختبارات مباشرة للمكوّن الحقيقي SharedPostPreview (نسخة الرسالة) داخل نفس
// أغلفة صف الرسالة في MessagesPage، بعميل Supabase معزول في الذاكرة
// (sharedPostFixtureClient.ts) وصفحة harness محلية. لا Supabase ولا شبكة خارجية.
//
// تُقاس أبعاد البطاقة بـgetBoundingClientRect قبل وصول بيانات المنشور وبعدها
// وقبل تحميل الصورة/الفيديو وبعده، مع أخذ عيّنات متكررة أثناء التحميل لإثبات
// أن البطاقة لا تختفي ولا يقفز مقاسها.
// ============================================================================

const VIDEO_BYTES = readFileSync(path.resolve(process.cwd(), 'tests/fixtures/flower.webm'));
const IMAGE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#7c3aed"/></svg>';

type Rect = { width: number; height: number; top: number; left: number };
type CardSample = {
  id: string;
  width: number;
  height: number;
  state: string | null;
  kind: string | null;
};
type SampleFrame = { at: number; cards: CardSample[] };
type CardRecord = { state: string | null; width: number; height: number };

async function wait(ms: number): Promise<void> {
  if (!(ms > 0)) return;
  await new Promise(resolve => setTimeout(resolve, ms));
}

async function installMediaRoutes(
  page: Page,
  options: { imageDelayMs?: number; videoDelayMs?: number } = {},
): Promise<void> {
  const { imageDelayMs = 0, videoDelayMs = 0 } = options;

  await page.route('**/shared-post-fixture/image.svg*', async route => {
    await wait(imageDelayMs);
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' },
      body: IMAGE_SVG,
    });
  });

  await page.route('**/shared-post-fixture/reel.webm*', async route => {
    await wait(videoDelayMs);
    const request = route.request();
    const range = request.headers().range ?? '';
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    const total = VIDEO_BYTES.byteLength;
    const start = match ? Number(match[1]) : 0;
    const parsedEnd = match && match[2] ? Number(match[2]) : total - 1;
    const end = Math.min(total - 1, Math.max(start, parsedEnd));
    const bytes = VIDEO_BYTES.subarray(start, end + 1);
    await route.fulfill({
      status: range ? 206 : 200,
      headers: {
        'content-type': 'video/webm',
        'accept-ranges': 'bytes',
        'content-length': String(bytes.byteLength),
        'access-control-allow-origin': '*',
        ...(range ? { 'content-range': `bytes ${start}-${end}/${total}` } : {}),
      },
      body: bytes,
    });
  });
}

async function openHarness(page: Page, query: string): Promise<void> {
  const errors: string[] = [];
  (page as unknown as { __captured: string[] }).__captured = errors;
  page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
  await page.goto(`/shared-post-preview-test.html${query}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#thread')).toBeVisible({ timeout: 15_000 });
  await expect(
    page.locator('.messages-thread-list .messages-swipe-reply > .messages-swipe-reply-content > .messages-swipe-reply-body > .messages-message-row').first(),
  ).toBeVisible({ timeout: 15_000 });
  // انتظر تطبيق أنماط التطبيق (display: contents لصف الرسالة) قبل قياس أي أبعاد،
  // حتى لا تُقاس البطاقة قبل وصول CSS في WebKit.
  await expect.poll(
    () => page.evaluate(() =>
      getComputedStyle(document.querySelector('.messages-message-body') ?? document.body).display,
    ),
    { timeout: 15_000 },
  ).toBe('contents');
}

function cardFor(page: Page, id: string): Locator {
  return page.locator(`[data-shared-post-card="${id}"]`);
}

function rowFor(page: Page, id: string): Locator {
  return page.locator(`[data-message-id="message-${id}"]`);
}

async function assertRealMessageLayout(page: Page, id: string, isMine: boolean): Promise<void> {
  const row = rowFor(page, id);
  await expect(row).toHaveCount(1);
  const layout = await row.evaluate(element => {
    const body = element.querySelector<HTMLElement>('.messages-message-body');
    const rich = element.querySelector<HTMLElement>('.messages-rich-message.messages-shared-post-message');
    const swipe = element.closest<HTMLElement>('.messages-swipe-reply');
    return {
      rowClassName: element.className,
      rowDirection: window.getComputedStyle(element).direction,
      bodyCount: element.querySelectorAll('.messages-message-body').length,
      bodyClassName: body?.className ?? null,
      bodyInlineWidth: body?.style.width ?? null,
      bodyDisplay: body ? window.getComputedStyle(body).display : null,
      richClassName: rich?.className ?? null,
      swipeClassName: swipe?.className ?? null,
      swipeStructure: Boolean(swipe?.querySelector(':scope > .messages-swipe-reply-content > .messages-swipe-reply-body > .messages-message-row .messages-message-body')),
      avatarSlotCount: element.querySelectorAll(':scope > .messages-sender-avatar').length,
    };
  });

  expect(layout.rowDirection).toBe('rtl');
  expect(layout.bodyCount).toBe(1);
  expect(layout.bodyClassName).toBe('messages-message-body');
  expect(layout.bodyInlineWidth, 'الـHarness يفرض عرضاً اصطناعياً على messages-message-body').toBe('');
  expect(layout.bodyDisplay).toBe('contents');
  expect(layout.richClassName).toBe('messages-rich-message messages-shared-post-message');
  expect(layout.swipeClassName).toContain('messages-swipe-reply');
  expect(layout.swipeClassName).toContain(isMine ? 'is-mine' : 'is-theirs');
  expect(layout.swipeStructure).toBe(true);
  expect(layout.rowClassName.split(/\s+/)).toContain(isMine ? 'is-mine' : 'is-theirs');
  expect(layout.rowClassName.split(/\s+/)).not.toContain(isMine ? 'is-theirs' : 'is-mine');
  expect(layout.avatarSlotCount).toBe(isMine ? 0 : 1);
}

async function rectOf(locator: Locator): Promise<Rect> {
  return locator.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { width: rect.width, height: rect.height, top: rect.top, left: rect.left };
  });
}

function expectRectsEqual(actual: { width: number; height: number }, expected: { width: number; height: number }, message = 'تغيّرت أبعاد البطاقة بعد التحميل') {
  expect(Math.abs(actual.width - expected.width), `${message}: العرض`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(actual.height - expected.height), `${message}: الارتفاع`).toBeLessThanOrEqual(0.5);
}

async function startSampler(page: Page): Promise<void> {
  await page.evaluate(() => {
    const holder = window as unknown as {
      __sharedPostCardSamples?: SampleFrame[];
      __sharedPostCardSampler?: number | null;
    };
    if (holder.__sharedPostCardSampler) window.clearInterval(holder.__sharedPostCardSampler);
    holder.__sharedPostCardSamples = [];
    holder.__sharedPostCardSampler = window.setInterval(() => {
      const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-shared-post-card]')).map(element => {
        const rect = element.getBoundingClientRect();
        return {
          id: element.getAttribute('data-shared-post-card') ?? '',
          width: rect.width,
          height: rect.height,
          state: element.getAttribute('data-shared-post-state'),
          kind: element.getAttribute('data-shared-post-kind'),
        };
      });
      holder.__sharedPostCardSamples!.push({ at: performance.now(), cards });
    }, 20);
  });
}

async function stopSampler(page: Page): Promise<SampleFrame[]> {
  return page.evaluate(() => {
    const holder = window as unknown as {
      __sharedPostCardSamples?: SampleFrame[];
      __sharedPostCardSampler?: number | null;
    };
    if (holder.__sharedPostCardSampler) window.clearInterval(holder.__sharedPostCardSampler);
    holder.__sharedPostCardSampler = null;
    return holder.__sharedPostCardSamples ?? [];
  });
}

function assertSamplesStable(frames: SampleFrame[], id: string, expected: Rect) {
  expect(frames.length, `لا توجد عيّنات للبطاقة ${id}`).toBeGreaterThan(0);
  for (const frame of frames) {
    const card = frame.cards.find(item => item.id === id);
    expect(card, `اختفاء البطاقة ${id} أثناء التحميل`).toBeTruthy();
    expect(
      Math.abs(card!.width - expected.width),
      `تغيّر عرض البطاقة ${id} أثناء التحميل`,
    ).toBeLessThanOrEqual(0.5);
    expect(
      Math.abs(card!.height - expected.height),
      `تغيّر ارتفاع البطاقة ${id} أثناء التحميل`,
    ).toBeLessThanOrEqual(0.5);
  }
}

async function startCardRecorder(page: Page, id: string): Promise<void> {
  await page.evaluate(cardId => {
    const holder = window as unknown as {
      __sharedPostCardRecords?: CardRecord[];
      __sharedPostCardObserver?: MutationObserver | null;
    };
    holder.__sharedPostCardRecords = [];
    const root = document.getElementById('thread');
    if (!root) throw new Error('thread container is missing');
    const record = () => {
      const element = document.querySelector<HTMLElement>(`[data-shared-post-card="${cardId}"]`);
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const entry: CardRecord = {
        state: element.getAttribute('data-shared-post-state'),
        width: rect.width,
        height: rect.height,
      };
      const last = holder.__sharedPostCardRecords![holder.__sharedPostCardRecords!.length - 1];
      if (
        !last
        || last.state !== entry.state
        || Math.abs(last.width - entry.width) > 0.01
        || Math.abs(last.height - entry.height) > 0.01
      ) {
        holder.__sharedPostCardRecords!.push(entry);
      }
    };
    record();
    holder.__sharedPostCardObserver?.disconnect();
    holder.__sharedPostCardObserver = new MutationObserver(record);
    holder.__sharedPostCardObserver.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-shared-post-state'],
    });
  }, id);
}

async function readCardRecords(page: Page): Promise<CardRecord[]> {
  return page.evaluate(() => {
    const holder = window as unknown as {
      __sharedPostCardRecords?: CardRecord[];
      __sharedPostCardObserver?: MutationObserver | null;
    };
    holder.__sharedPostCardObserver?.disconnect();
    holder.__sharedPostCardObserver = null;
    return holder.__sharedPostCardRecords ?? [];
  });
}

async function postFetchCount(page: Page, id?: string): Promise<number> {
  return page.evaluate(cardId => {
    const log = (window as unknown as {
      __aaniSharedPostFetchLog?: Array<{ table: string; id: string }>;
    }).__aaniSharedPostFetchLog ?? [];
    return log.filter(entry => entry.table === 'posts' && (!cardId || entry.id === cardId)).length;
  }, id ?? null);
}

async function updateFixture(page: Page, patch: Record<string, unknown>): Promise<void> {
  await page.evaluate(values => {
    Object.assign(
      (window as unknown as { __aaniSharedPostFixture: Record<string, unknown> }).__aaniSharedPostFixture,
      values,
    );
  }, patch);
}

async function expireCacheClock(page: Page): Promise<void> {
  await page.evaluate(() => {
    const holder = window as unknown as { __realDateNow?: () => number };
    if (!holder.__realDateNow) holder.__realDateNow = Date.now.bind(Date);
    const realNow = holder.__realDateNow;
    Date.now = () => realNow() + 6 * 60 * 1000;
  });
}

async function waitForImageLoaded(card: Locator): Promise<void> {
  const image = card.locator('img');
  await expect(image).toHaveCount(1, { timeout: 15_000 });
  await expect.poll(
    () => image.evaluate(element => {
      const img = element as HTMLImageElement;
      return img.complete && img.naturalWidth > 0;
    }),
    { timeout: 15_000 },
  ).toBe(true);
}

async function waitForVideoReady(card: Locator): Promise<void> {
  const video = card.locator('video');
  await expect(video).toHaveCount(1, { timeout: 15_000 });
  await expect.poll(
    () => video.evaluate(element => (element as HTMLVideoElement).readyState),
    { timeout: 15_000 },
  ).toBeGreaterThanOrEqual(1);
  await expect.poll(
    () => video.evaluate(element => (element as HTMLVideoElement).videoWidth),
    { timeout: 15_000 },
  ).toBeGreaterThan(0);
}

function pageErrors(page: Page): string[] {
  return (page as unknown as { __captured?: string[] }).__captured ?? [];
}

test.describe('بطاقات المشاركات في الرسائل: حجم محجوز وثابت', () => {
  test('فتح المحادثة بكاش فارغ وتأخر استجابة المنشور: المساحة تظهر بالحجم المحجوز ولا تختفي', async ({ page }) => {
    await installMediaRoutes(page);
    await openHarness(page, '?ids=reel-fixture&delay=900');

    const card = cardFor(page, 'reel-fixture');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-shared-post-state', 'loading');
    const before = await rectOf(card);
    expect(before.width).toBeGreaterThan(0);
    expect(before.height).toBeGreaterThan(0);

    await startSampler(page);
    await expect(card).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    const after = await rectOf(card);
    const samples = await stopSampler(page);

    expectRectsEqual(after, before);
    assertSamplesStable(samples, 'reel-fixture', before);
    expect(samples.some(frame => frame.cards.some(item => item.id === 'reel-fixture' && item.state === 'loading'))).toBe(true);
    expect(samples.some(frame => frame.cards.some(item => item.id === 'reel-fixture' && item.state === 'ready'))).toBe(true);
    expect(pageErrors(page)).toEqual([]);
  });

  test('تأخر تحميل صورة المنشور لا يغيّر أبعاد البطاقة ويحفظ نسبة الصورة', async ({ page }) => {
    await installMediaRoutes(page, { imageDelayMs: 900 });
    await openHarness(page, '?ids=image-fixture&delay=100');

    const card = cardFor(page, 'image-fixture');
    await expect(card).toBeVisible();
    const before = await rectOf(card);
    await startSampler(page);

    await expect(card).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    await expect(card).toHaveAttribute('data-shared-post-kind', 'post');
    const whileImagePending = await rectOf(card);
    expectRectsEqual(whileImagePending, before, 'تغيّرت البطاقة عند وصول بيانات المنشور قبل الصورة');

    await waitForImageLoaded(card);
    const after = await rectOf(card);
    const samples = await stopSampler(page);

    expectRectsEqual(after, before);
    assertSamplesStable(samples, 'image-fixture', before);

    const objectFit = await card.locator('img').evaluate(element => window.getComputedStyle(element).objectFit);
    expect(objectFit).toBe('contain');
    expect(pageErrors(page)).toEqual([]);
  });

  test('تأخر تحميل فيديو الريلز لا يغيّر أبعاد البطاقة ويبقي تمييز الريل', async ({ page }) => {
    await installMediaRoutes(page, { videoDelayMs: 900 });
    await openHarness(page, '?ids=reel-fixture&delay=100');

    const card = cardFor(page, 'reel-fixture');
    await expect(card).toBeVisible();
    const before = await rectOf(card);
    await startSampler(page);

    await expect(card).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    await expect(card).toHaveAttribute('data-shared-post-kind', 'reel');
    await waitForVideoReady(card);
    const after = await rectOf(card);
    const samples = await stopSampler(page);

    expectRectsEqual(after, before);
    assertSamplesStable(samples, 'reel-fixture', before);
    await expect(card.locator('[data-shared-post-play="true"]')).toHaveCount(1);
    await expect(card.getByRole('button', { name: 'إلغاء الكتم' })).toHaveCount(1);
    const objectFit = await card.locator('video').evaluate(element => window.getComputedStyle(element).objectFit);
    expect(objectFit).toBe('contain');
    expect(pageErrors(page)).toEqual([]);
  });

  test('إعادة فتح المحادثة مع كاش صالح تعرض البطاقة النهائية من أول رسم بلا طلب جديد', async ({ page }) => {
    await installMediaRoutes(page);
    await openHarness(page, '?ids=reel-fixture&delay=100');

    const card = cardFor(page, 'reel-fixture');
    await expect(card).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    await waitForVideoReady(card);
    const initial = await rectOf(card);
    expect(await postFetchCount(page, 'reel-fixture')).toBe(1);

    for (let round = 0; round < 3; round += 1) {
      await page.locator('#leave-thread').click();
      await expect(page.locator('[data-shared-post-card]')).toHaveCount(0);
      await startCardRecorder(page, 'reel-fixture');
      await page.locator('#return-thread').click();
      await expect(card).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
      const records = await readCardRecords(page);
      expect(records.length, `لم تُسجَّل البطاقة عند العودة ${round + 1}`).toBeGreaterThan(0);
      expect(records[0].state, 'ظهرت البطاقة بحالة تحميل رغم صلاحية الكاش').toBe('ready');
      for (const record of records) {
        expectRectsEqual(record, initial, 'تغيّرت أبعاد البطاقة عند إعادة الفتح');
      }
      const current = await rectOf(card);
      expectRectsEqual(current, initial, 'تغيّرت أبعاد البطاقة عند إعادة الفتح');
    }

    expect(await postFetchCount(page, 'reel-fixture')).toBe(1);
    expect(pageErrors(page)).toEqual([]);
  });

  test('إعادة الفتح بعد انتهاء مدة الكاش تجلب بيانات جديدة وتحجز المساحة بلا قفزة أو رابط قديم', async ({ page }) => {
    await installMediaRoutes(page);
    await openHarness(page, '?ids=image-fixture&delay=100');

    const card = cardFor(page, 'image-fixture');
    await expect(card).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    await waitForImageLoaded(card);
    const initial = await rectOf(card);
    expect(await postFetchCount(page, 'image-fixture')).toBe(1);

    await expireCacheClock(page);
    await updateFixture(page, { delayMs: 700, mediaVersion: 'fresh' });

    await page.locator('#leave-thread').click();
    await expect(page.locator('[data-shared-post-card]')).toHaveCount(0);
    await startCardRecorder(page, 'image-fixture');
    await page.locator('#return-thread').click();

    await expect(card).toHaveAttribute('data-shared-post-state', 'loading', { timeout: 5_000 });
    const duringReload = await rectOf(card);
    expectRectsEqual(duringReload, initial, 'تغيّرت البطاقة أثناء إعادة الجلب بعد انتهاء الكاش');
    const records = await readCardRecords(page);
    expect(records.length).toBeGreaterThan(0);
    expect(records[0].state).toBe('loading');
    expectRectsEqual(records[0], initial, 'لم تُحجز البطاقة بحجمها عند أول رسم بعد انتهاء الكاش');

    // لا تُعرض وسائط الكاش المنتهي أثناء إعادة الجلب.
    await expect(card.locator('img')).toHaveCount(0);
    await expect(card.locator('[data-shared-post-loading="true"]')).toHaveCount(1);

    await startSampler(page);
    await expect(card).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    await waitForImageLoaded(card);
    const after = await rectOf(card);
    const samples = await stopSampler(page);

    expectRectsEqual(after, initial, 'تغيّرت البطاقة بعد إعادة الجلب');
    assertSamplesStable(samples, 'image-fixture', initial);
    expect(samples.some(frame => frame.cards.some(item => item.id === 'image-fixture' && item.state === 'loading'))).toBe(true);
    expect(await postFetchCount(page, 'image-fixture')).toBe(2);
    await expect(card.locator('img')).toHaveAttribute('src', /v=fresh/);
    expect(pageErrors(page)).toEqual([]);
  });

  test('فشل جلب بيانات المنشور بعد انتهاء الكاش يبقي المساحة الثابتة بلا قفزة', async ({ page }) => {
    await installMediaRoutes(page);
    await openHarness(page, '?ids=image-fixture&delay=100');

    const card = cardFor(page, 'image-fixture');
    await expect(card).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    await waitForImageLoaded(card);
    const initial = await rectOf(card);

    await expireCacheClock(page);
    await updateFixture(page, { delayMs: 400, failPosts: true });

    await page.locator('#leave-thread').click();
    await expect(page.locator('[data-shared-post-card]')).toHaveCount(0);
    await page.locator('#return-thread').click();
    await expect(card).toHaveAttribute('data-shared-post-state', 'loading', { timeout: 5_000 });
    await startSampler(page);

    await expect(card).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    const after = await rectOf(card);
    const samples = await stopSampler(page);

    expectRectsEqual(after, initial, 'تغيّرت البطاقة عند فشل الجلب');
    assertSamplesStable(samples, 'image-fixture', initial);
    expect(await postFetchCount(page, 'image-fixture')).toBe(2);
    expect(pageErrors(page)).toEqual([]);
  });

  test('ريل ومنشور متتاليان: لكل بطاقة حجمها الثابت ولا يؤثر إحداهما في الأخرى', async ({ page }) => {
    await installMediaRoutes(page);
    await openHarness(page, '?ids=reel-fixture,image-fixture&delay=2000');

    const reelCard = cardFor(page, 'reel-fixture');
    const imageCard = cardFor(page, 'image-fixture');
    await expect(reelCard).toBeVisible();
    await expect(imageCard).toBeVisible();
    const reelBefore = await rectOf(reelCard);
    const imageBefore = await rectOf(imageCard);
    expect(reelBefore.width).toBeGreaterThan(0);
    expect(imageBefore.width).toBeGreaterThan(0);

    await startSampler(page);
    await expect(reelCard).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    await expect(imageCard).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    await waitForVideoReady(reelCard);
    await waitForImageLoaded(imageCard);
    const reelAfter = await rectOf(reelCard);
    const imageAfter = await rectOf(imageCard);
    const samples = await stopSampler(page);

    expectRectsEqual(reelAfter, reelBefore, 'تغيّرت بطاقة الريل بعد التحميل');
    expectRectsEqual(imageAfter, imageBefore, 'تغيّرت بطاقة المنشور بعد التحميل');
    assertSamplesStable(samples, 'reel-fixture', reelBefore);
    assertSamplesStable(samples, 'image-fixture', imageBefore);

    await expect(reelCard).toHaveAttribute('data-shared-post-kind', 'reel');
    await expect(imageCard).toHaveAttribute('data-shared-post-kind', 'post');
    await expect(reelCard.locator('[data-shared-post-play="true"]')).toHaveCount(1);
    await expect(imageCard.locator('[data-shared-post-play="true"]')).toHaveCount(0);
    expect(pageErrors(page)).toEqual([]);
  });

  test('رسالة مرسلة (is-mine) بريل ومنشور مصور عبر MessageSwipeReply الحقيقي: التخطيط والأبعاد ثابتة', async ({ page }) => {
    await installMediaRoutes(page, { imageDelayMs: 700, videoDelayMs: 700 });
    await openHarness(page, '?ids=reel-fixture,image-fixture&mine=reel-fixture,image-fixture&delay=2000');

    const reelCard = cardFor(page, 'reel-fixture');
    const imageCard = cardFor(page, 'image-fixture');
    await expect(reelCard).toBeVisible();
    await expect(imageCard).toBeVisible();
    await expect(reelCard).toHaveAttribute('data-shared-post-state', 'loading');
    await expect(imageCard).toHaveAttribute('data-shared-post-state', 'loading');
    await assertRealMessageLayout(page, 'reel-fixture', true);
    await assertRealMessageLayout(page, 'image-fixture', true);

    const reelBefore = await rectOf(reelCard);
    const imageBefore = await rectOf(imageCard);
    const reelRowBefore = await rectOf(rowFor(page, 'reel-fixture'));
    const imageRowBefore = await rectOf(rowFor(page, 'image-fixture'));
    expect(reelBefore.width).toBeGreaterThan(0);
    expect(imageBefore.width).toBeGreaterThan(0);
    await startSampler(page);

    await expect(reelCard).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    await expect(imageCard).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    expectRectsEqual(await rectOf(reelCard), reelBefore, 'تغيّرت بطاقة الريل بعد وصول البيانات');
    expectRectsEqual(await rectOf(imageCard), imageBefore, 'تغيّرت بطاقة المنشور بعد وصول البيانات');

    await waitForVideoReady(reelCard);
    await waitForImageLoaded(imageCard);
    const reelAfter = await rectOf(reelCard);
    const imageAfter = await rectOf(imageCard);
    const samples = await stopSampler(page);

    expectRectsEqual(reelAfter, reelBefore, 'تغيّرت بطاقة الريل بعد تحميل الوسائط');
    expectRectsEqual(imageAfter, imageBefore, 'تغيّرت بطاقة المنشور بعد تحميل الوسائط');
    expectRectsEqual(await rectOf(rowFor(page, 'reel-fixture')), reelRowBefore, 'تغيّر صف رسالة الريل بعد التحميل');
    expectRectsEqual(await rectOf(rowFor(page, 'image-fixture')), imageRowBefore, 'تغيّر صف رسالة المنشور بعد التحميل');
    assertSamplesStable(samples, 'reel-fixture', reelBefore);
    assertSamplesStable(samples, 'image-fixture', imageBefore);
    expect(samples.some(frame => frame.cards.some(item => item.id === 'reel-fixture' && item.state === 'loading'))).toBe(true);
    expect(samples.some(frame => frame.cards.some(item => item.id === 'image-fixture' && item.state === 'loading'))).toBe(true);
    expect(await postFetchCount(page, 'reel-fixture')).toBe(1);
    expect(await postFetchCount(page, 'image-fixture')).toBe(1);

    await page.locator('#leave-thread').click();
    await expect(page.locator('[data-shared-post-card]')).toHaveCount(0);
    await page.locator('#return-thread').click();
    await expect(reelCard).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 5_000 });
    await expect(imageCard).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 5_000 });
    await assertRealMessageLayout(page, 'reel-fixture', true);
    await assertRealMessageLayout(page, 'image-fixture', true);
    expectRectsEqual(await rectOf(reelCard), reelBefore, 'تغيّرت بطاقة الريل عند العودة بكاش صالح');
    expectRectsEqual(await rectOf(imageCard), imageBefore, 'تغيّرت بطاقة المنشور عند العودة بكاش صالح');
    expect(await postFetchCount(page, 'reel-fixture')).toBe(1);
    expect(await postFetchCount(page, 'image-fixture')).toBe(1);
    expect(pageErrors(page)).toEqual([]);
  });

  test('رسالة مستلمة (is-theirs) بريل ومنشور مصور عبر MessageSwipeReply الحقيقي: التخطيط والأبعاد ثابتة', async ({ page }) => {
    await installMediaRoutes(page, { imageDelayMs: 700, videoDelayMs: 700 });
    await openHarness(page, '?ids=reel-fixture,image-fixture&delay=2000');

    const reelCard = cardFor(page, 'reel-fixture');
    const imageCard = cardFor(page, 'image-fixture');
    await expect(reelCard).toBeVisible();
    await expect(imageCard).toBeVisible();
    await expect(reelCard).toHaveAttribute('data-shared-post-state', 'loading');
    await expect(imageCard).toHaveAttribute('data-shared-post-state', 'loading');
    await assertRealMessageLayout(page, 'reel-fixture', false);
    await assertRealMessageLayout(page, 'image-fixture', false);

    const reelBefore = await rectOf(reelCard);
    const imageBefore = await rectOf(imageCard);
    const reelRowBefore = await rectOf(rowFor(page, 'reel-fixture'));
    const imageRowBefore = await rectOf(rowFor(page, 'image-fixture'));
    expect(reelBefore.width).toBeGreaterThan(0);
    expect(imageBefore.width).toBeGreaterThan(0);
    await startSampler(page);

    await expect(reelCard).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    await expect(imageCard).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    expectRectsEqual(await rectOf(reelCard), reelBefore, 'تغيّرت بطاقة الريل بعد وصول البيانات');
    expectRectsEqual(await rectOf(imageCard), imageBefore, 'تغيّرت بطاقة المنشور بعد وصول البيانات');

    await waitForVideoReady(reelCard);
    await waitForImageLoaded(imageCard);
    const reelAfter = await rectOf(reelCard);
    const imageAfter = await rectOf(imageCard);
    const samples = await stopSampler(page);

    expectRectsEqual(reelAfter, reelBefore, 'تغيّرت بطاقة الريل بعد تحميل الوسائط');
    expectRectsEqual(imageAfter, imageBefore, 'تغيّرت بطاقة المنشور بعد تحميل الوسائط');
    expectRectsEqual(await rectOf(rowFor(page, 'reel-fixture')), reelRowBefore, 'تغيّر صف رسالة الريل بعد التحميل');
    expectRectsEqual(await rectOf(rowFor(page, 'image-fixture')), imageRowBefore, 'تغيّر صف رسالة المنشور بعد التحميل');
    assertSamplesStable(samples, 'reel-fixture', reelBefore);
    assertSamplesStable(samples, 'image-fixture', imageBefore);
    expect(samples.some(frame => frame.cards.some(item => item.id === 'reel-fixture' && item.state === 'loading'))).toBe(true);
    expect(samples.some(frame => frame.cards.some(item => item.id === 'image-fixture' && item.state === 'loading'))).toBe(true);
    expect(pageErrors(page)).toEqual([]);
  });

  test('الحفاظ على فتح الريلز عبر /reels?openReel= والمنشورات عبر /post/{id}', async ({ page }) => {
    await installMediaRoutes(page);
    await openHarness(page, '?ids=reel-fixture,image-fixture&delay=100');

    const reelCard = cardFor(page, 'reel-fixture');
    const imageCard = cardFor(page, 'image-fixture');
    await expect(reelCard).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });
    await expect(imageCard).toHaveAttribute('data-shared-post-state', 'ready', { timeout: 15_000 });

    await reelCard.click();
    await expect(page).toHaveURL(/\/reels\?openReel=reel-fixture$/);

    await imageCard.click();
    await expect(page).toHaveURL(/\/post\/image-fixture$/);
    expect(pageErrors(page)).toEqual([]);
  });
});
