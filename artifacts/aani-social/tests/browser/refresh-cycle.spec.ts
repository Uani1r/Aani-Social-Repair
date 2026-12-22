import { expect, test, type Page } from '@playwright/test';

import { waitForWelcomeToPass } from './welcomeWait';

// ============================================================================
// دورة التحديث الفعلية للرئيسية: السحب للتحديث من منطقة الشريط العلوي يجلب
// من مصدر البيانات فعلاً ويطبّق النتيجة الجديدة على القائمة المعروضة.
//
// يشغّل التطبيق الحقيقي (App → Shell → FeedPage → usePosts → postsListEvents →
// contentRefresh) مع عميل وهمي في الذاكرة يقرأ صفوف جدول posts من
// `window.__aaniFeedFixture` في كل جلب — فتُغيَّر البيانات بين جلب وآخر ويُثبت أن
// القائمة المعروضة تغيّرت فعلاً، لا أن شعار Ani ظهر فقط.
// ============================================================================

const FEED_SECTION = '.new-view';
const FEED_REFRESH = '.unified-top-bar';
// تنبيه خطأ الرئيسية وحده: قد تظهر إلى جانبه تنبيهات تشخيصية عامة خارج القسم.
const FEED_ALERT = '.new-view [role="alert"]';
const RETRY_BUTTON = '.new-view button:has-text("إعادة المحاولة")';

type FixturePost = { id: string; content: string };

function feedRow(post: FixturePost) {
  return {
    id: post.id,
    user_id: 'feed-author',
    content: post.content,
    post_metadata: [],
    media_url: null,
    media_urls: [],
    type: 'text',
    destination: 'feed',
    visibility: 'public',
    created_at: '2026-12-01T00:00:00.000Z',
    likes_count: 0,
    comments_count: 0,
    reposts_count: 0,
    shares_count: 0,
    hide_likes: false,
    hide_comments: false,
    comment_privacy: 'public',
  };
}

function rankedRow(post: FixturePost, rank: number) {
  return {
    post_id: post.id,
    reposter_id: null,
    reposted_at: null,
    rank_position: rank,
  };
}

function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
  return errors;
}

/** يفتح الرئيسية الحقيقية بجلسة وهمية وبيانات posts محدّدة. */
async function openFeed(page: Page, posts: FixturePost[]): Promise<void> {
  await page.addInitScript((rows) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    (window as unknown as { __aaniFeedFixture?: unknown }).__aaniFeedFixture = rows;
  }, posts.map(feedRow));
  await page.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
}

async function setFeedFixture(page: Page, posts: FixturePost[]): Promise<void> {
  await page.evaluate((rows) => {
    (window as unknown as { __aaniFeedFixture?: unknown }).__aaniFeedFixture = rows;
  }, posts.map(feedRow));
}

async function setPersonalizedFixture(page: Page, posts: FixturePost[]): Promise<void> {
  await page.evaluate((rows) => {
    const holder = window as unknown as { __aaniPersonalizedFeedFixture?: unknown };
    if (rows === null) {
      delete holder.__aaniPersonalizedFeedFixture;
      return;
    }
    holder.__aaniPersonalizedFeedFixture = rows;
  }, posts.map((post, index) => rankedRow(post, index + 1)));
}

async function setFeedDelays(page: Page, delays: number[]): Promise<void> {
  await page.evaluate((values) => {
    (window as unknown as { __aaniFeedDelays?: unknown }).__aaniFeedDelays = values;
  }, delays);
}

async function failTable(page: Page, table: string | null): Promise<void> {
  await page.evaluate((name) => {
    const holder = window as unknown as { __aaniFailTable?: string };
    if (name === null) {
      delete holder.__aaniFailTable;
      return;
    }
    holder.__aaniFailTable = name;
  }, table);
}

async function queryCounts(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() => (window as unknown as {
    __aaniRuntimeQueries?: Record<string, number>;
  }).__aaniRuntimeQueries ?? {});
}

/** يبني لمسة سحب كاملة (start → move × n → end) على عنصر بعينه. */
async function pullDown(page: Page, selector: string): Promise<string> {
  await page.evaluate(() => window.scrollTo(0, 0));
  return page.evaluate((targetSelector) => {
    const target = document.querySelector<HTMLElement>(targetSelector);
    if (!target) return 'missing';
    if (typeof window.TouchEvent !== 'function') return 'no-touchevent';
    const fromX = 90;
    const fromY = 140;
    const toY = 280;
    const steps = 6;
    const makeTouch = (clientX: number, clientY: number): Touch => {
      try {
        if (typeof Touch === 'function') return new Touch({ identifier: 1, target, clientX, clientY });
      } catch {
        // كائن عادي بالحقول نفسها (WebKit حيث لا يُنشأ Touch مباشرة).
      }
      return { identifier: 1, target, clientX, clientY } as unknown as Touch;
    };
    const makeEvent = (type: string, clientY: number, active: boolean): Event => {
      const touch = makeTouch(fromX, clientY);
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
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', { value: touches });
        Object.defineProperty(event, 'targetTouches', { value: touches });
        Object.defineProperty(event, 'changedTouches', { value: [touch] });
        return event;
      }
    };
    const fire = (type: string, clientY: number, active: boolean) => {
      target.dispatchEvent(makeEvent(type, clientY, active));
    };
    try {
      fire('touchstart', fromY, true);
      for (let index = 1; index <= steps; index += 1) {
        fire('touchmove', fromY + (toY - fromY) * (index / steps), true);
      }
      fire('touchend', toY, false);
      return 'dispatched';
    } catch (error) {
      return `error:${error instanceof Error ? error.message : String(error)}`;
    }
  }, selector);
}

/** إطلاق حدث التحديث الصريح مباشرة (لاختبار طلبين متداخلين). */
async function dispatchContentRefresh(page: Page, count: number): Promise<void> {
  await page.evaluate((times) => {
    for (let index = 0; index < times; index += 1) {
      window.dispatchEvent(new CustomEvent('aani:content-refresh', {
        detail: { explicit: true, waitUntil: () => undefined },
      }));
    }
  }, count);
}

/** نص المنشور الظاهر في بطاقة القائمة (نسخة القياس المخفية aria-hidden لا تُحتسب). */
function postText(page: Page, content: string) {
  return page.locator('.post-card p.post-content:not([aria-hidden="true"])', { hasText: content });
}

const POST_A: FixturePost = { id: 'feed-post-a', content: 'منشور الرئيسية الأول' };
const POST_B: FixturePost = { id: 'feed-post-b', content: 'منشور الرئيسية الثاني' };
const POST_C: FixturePost = { id: 'feed-post-c', content: 'منشور الرئيسية الثالث' };

test.describe('دورة تحديث الرئيسية الفعلية', () => {
  test('السحب للتحديث يجلب قائمة جديدة ويعرضها فعلاً في القائمة', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openFeed(page, [POST_A]);
    await expect(postText(page, POST_A.content)).toBeVisible({ timeout: 15_000 });

    const before = await queryCounts(page);
    await setFeedFixture(page, [POST_B]);
    const dispatched = await pullDown(page, FEED_REFRESH);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);

    // المنشور الجديد من المصدر يظهر فعلاً في القائمة المعروضة.
    await expect(postText(page, POST_B.content)).toBeVisible({ timeout: 15_000 });
    await expect(postText(page, POST_A.content)).toHaveCount(0);
    const after = await queryCounts(page);
    expect(after.posts ?? 0, 'جلب جديد فعلي من جدول posts').toBeGreaterThan((before.posts ?? 0) + 1);
    expect(errors).toEqual([]);
  });

  test('القائمة نفسها: الجلب يُنفَّذ فعلاً والقائمة تبقى كما هي', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openFeed(page, [POST_A]);
    await expect(postText(page, POST_A.content)).toBeVisible({ timeout: 15_000 });

    const before = await queryCounts(page);
    const dispatched = await pullDown(page, FEED_REFRESH);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await expect(page.locator('.aani-refresh-indicator')).toHaveCount(0, { timeout: 15_000 });

    const after = await queryCounts(page);
    expect(after.posts ?? 0, 'الجلب نُفّذ فعلاً ولو لم تتغير القائمة').toBeGreaterThan((before.posts ?? 0) + 1);
    await expect(postText(page, POST_A.content)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('فشل الجلب: تبقى القائمة السابقة ويظهر الخطأ وإعادة المحاولة ثم ينجح التحديث', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openFeed(page, [POST_A]);
    await expect(postText(page, POST_A.content)).toBeVisible({ timeout: 15_000 });

    await failTable(page, 'posts');
    const dispatched = await pullDown(page, FEED_REFRESH);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await expect(page.locator('.aani-refresh-indicator')).toHaveCount(0, { timeout: 15_000 });

    // لا نجاح وهمي: خطأ ظاهر، والمحتوى السابق باقٍ، وإعادة المحاولة متاحة.
    await expect(page.locator(FEED_ALERT)).toBeVisible({ timeout: 15_000 });
    await expect(postText(page, POST_A.content)).toBeVisible();
    await expect(page.locator(RETRY_BUTTON)).toBeVisible();

    // إعادة المحاولة بعد زوال الفشل تجلب القائمة الجديدة وتعرضها.
    await failTable(page, null);
    await setFeedFixture(page, [POST_C]);
    await page.locator(RETRY_BUTTON).click();
    await expect(postText(page, POST_C.content)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(FEED_ALERT)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('طلبان متداخلان: نتيجة الطلب الأقدم لا تكتب فوق نتيجة الأحدث', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openFeed(page, [POST_A]);
    await expect(postText(page, POST_A.content)).toBeVisible({ timeout: 15_000 });

    // أول طلب لجلب posts يتأخر 300ms والثاني 20ms: الثاني يصل أولاً.
    await setFeedDelays(page, [300, 20]);
    await setFeedFixture(page, [POST_B]);
    await dispatchContentRefresh(page, 1);
    await setFeedFixture(page, [POST_C]);
    await dispatchContentRefresh(page, 1);

    await expect(postText(page, POST_C.content)).toBeVisible({ timeout: 15_000 });
    // بعد وصول نتيجة الطلب الأقدم (300ms) لا تستبدل الأحدث.
    await page.waitForTimeout(500);
    await expect(postText(page, POST_C.content)).toBeVisible();
    await expect(postText(page, POST_B.content)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('مسار الترتيب الشخصي: تغيّر ترتيب الخادم يظهر في القائمة بعد السحب', async ({ page }) => {
    const errors = collectPageErrors(page);
    await openFeed(page, [POST_A, POST_B]);
    await expect(postText(page, POST_A.content)).toBeVisible({ timeout: 15_000 });
    await setPersonalizedFixture(page, [POST_A, POST_B]);

    const before = await queryCounts(page);
    // الخادم يعيد ترتيباً جديداً: B ثم A.
    await setPersonalizedFixture(page, [POST_B, POST_A]);
    const dispatched = await pullDown(page, FEED_REFRESH);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await expect(page.locator('.aani-refresh-indicator')).toHaveCount(0, { timeout: 15_000 });

    // الترتيب الجديد من الخادم ظاهر: B قبل A.
    await expect.poll(
      async () => {
        const texts = await page.locator('.post-card').evaluateAll(
          cards => cards.map(card => card.textContent ?? ''),
        );
        const indexB = texts.findIndex(text => text.includes(POST_B.content));
        const indexA = texts.findIndex(text => text.includes(POST_A.content));
        return indexB >= 0 && indexA >= 0 && indexB < indexA ? 'B-before-A' : `${indexB}:${indexA}`;
      },
      { timeout: 15_000 },
    ).toBe('B-before-A');
    const after = await queryCounts(page);
    expect(after.posts ?? 0, 'جلب صفوف posts للترتيب الشخصي').toBeGreaterThan(before.posts ?? 0);
    expect(errors).toEqual([]);
  });
});

// ملاحظة: مسار «بلا مستمع» (لا مؤشر ولا نجاح بلا جلب) يُختبر في
// src/lib/contentRefresh.test.ts بلا متصفح، لأن الرئيسية تسجّل مستمعها دائماً.
