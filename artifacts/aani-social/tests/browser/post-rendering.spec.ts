import { expect, test, type Page } from '@playwright/test';

// ============================================================================
// عرض المنشورات ووسائطها بعد إرجاع التركيب العادي (بلا Keep-Alive).
//
// الخلل الذي يمنعه هذا الملف: بعد Keep-Alive كانت الصفحات تبقى مركّبة ومخفية
// (display: none) ووسائطها موقوفة، فكانت المنشورات النصية والصور والفيديو
// والريلز تختفي بعد التنقل بين التبويبات.
//
// ما يُثبت هنا في المتصفح الحقيقي (Chromium + WebKit):
//   1. الرئيسية تعرض منشوراً نصياً وصورة وفيديو — المكوّنات الحقيقية
//      FeedPostCard على بيانات ثابتة.
//   2. الريلز تعرض الفيديو — المكوّن الحقيقي ReelSlide.
//   3. التنقل بين الرئيسية والريلز والعودة يُركّب كل شاشة من جديد، فلا تعود
//      فارغة ولا تبقى شاشة سابقة مخفية مكانها.
//   4. فتح عنوان الشاشة مباشرة يُركّبها بمحتواها، فلا صفحة فارغة بعد التحميل.
//
// البيانات ثابتة في harness الاختبار (src/test/postRenderingHarness.tsx)،
// وروابط الوسائط على نطاق .invalid المحجوز: لا طلب شبكة ناجح، والدليل هو
// وجود العناصر (img وvideo) في DOM لا تشغيل فيديو حقيقي.
// المجموعة `__aaniTestAuth` في صفحة الـharness تعني عميلاً وهمياً في الذاكرة
// (no Supabase project, no network, no secret).
// ============================================================================

const FEED_PAGE = '[data-testid="feed-rendering"]';
const REELS_PAGE = '[data-testid="reels-rendering"]';
const OTHER_PAGE = '[data-testid="other-rendering"]';
const NAV = '#rendering-nav';
const TEXT_POST = 'منشور نصي: النص يظهر بعد التنقل';

/*
 * فقرة النص الظاهرة وحدها.
 *
 * ExpandablePostText يرسم النص مرتين: فقرة ظاهرة، وفقرة قياس مخفية
 * `aria-hidden="true"` (لقياس عدد الأسطر). `getByText` وحده يطابق الاثنتين،
 * فيرفض Playwright المحدد لعدم تفرّده. المحدد هنا يستثني نسخة القياس، ولا
 * يغيّر سلوك المكوّن.
 */
const VISIBLE_POST_TEXT = `${FEED_PAGE} p:not([aria-hidden="true"])`;

/** أخطاء JavaScript غير الملتقطة: تُجمع كما هي ولا تُرشَّح. */
function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
  return errors;
}

async function openRendering(page: Page, path = '/rendering/feed'): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  // vite.test.config.ts يخدم مسارات harness هذه بصفحة post-rendering-test.html،
  // فالعنوان يبقى مسار الشاشة الحقيقي لا مسار ملف .html.
  await page.goto(path, { waitUntil: 'domcontentloaded' });
}

/** الصورة والفيديو مركّبان فعلاً: عنصر واحد على الأقلّ من كلٍّ داخل البطاقات. */
async function expectFeedMediaRendered(page: Page): Promise<void> {
  await expect(page.locator(FEED_PAGE)).toBeVisible({ timeout: 30_000 });
  // المنشور النصي: فقرته الظاهرة تحمل النص (لا نسخة القياس المخفية، ولا بطاقة فارغة).
  await expect(
    page.locator(VISIBLE_POST_TEXT, { hasText: TEXT_POST }).first(),
  ).toBeVisible({ timeout: 30_000 });
  // الصورة والفيديو: عنصران حقيقيان في DOM. العدد يُقاس بعد التركيب، لأن
  // الصورة تُطلب بعد التوقيع (يُعاد التوقيع محلياً في الـharness).
  await expect.poll(
    async () => page.locator(`${FEED_PAGE} img`).count(),
    { timeout: 30_000 },
  ).toBeGreaterThan(0);
  await expect.poll(
    async () => page.locator(`${FEED_PAGE} video`).count(),
    { timeout: 30_000 },
  ).toBeGreaterThan(0);
}

/** الريل مركّب فعلاً: حاوية الريلز وعنصر الفيديو داخلها. */
async function expectReelsRendered(page: Page): Promise<void> {
  await expect(page.locator(REELS_PAGE)).toBeVisible({ timeout: 30_000 });
  await expect.poll(
    async () => page.locator(`${REELS_PAGE} video`).count(),
    { timeout: 30_000 },
  ).toBeGreaterThan(0);
}

test.describe('عرض المنشورات والوسائط بعد إرجاع التركيب العادي', () => {
  test('نص وصورة وفيديو، ثم الريلز، ثم العودة: كل شاشة تُركَّب من جديد', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openRendering(page);
    await expectFeedMediaRendered(page);

    await page.locator(`${NAV} a[href="/rendering/reels"]`).click();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/rendering/reels');
    await expectReelsRendered(page);
    // الشاشة السابقة أُفكّت: لا بطاقة تغذية مخفية باقية في DOM.
    await expect(page.locator(FEED_PAGE)).toHaveCount(0);

    await page.locator(`${NAV} a[href="/rendering/feed"]`).click();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/rendering/feed');
    // العودة: النص والصورة والفيديو تُركَّب من جديد — هذا ما كان يختفي.
    await expectFeedMediaRendered(page);
    await expect(page.locator(REELS_PAGE)).toHaveCount(0);

    expect(pageErrors).toEqual([]);
  });

  test('فتح عنوان الشاشة مباشرة يُركّبها بمحتواها لا فارغة', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openRendering(page, '/rendering/reels');
    await expectReelsRendered(page);

    await openRendering(page, '/rendering/feed');
    await expectFeedMediaRendered(page);

    expect(pageErrors).toEqual([]);
  });

  test('صفحة أخرى ثم العودة: المنشورات والوسائط تعود كاملة', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openRendering(page);
    await expectFeedMediaRendered(page);

    await page.locator(`${NAV} a[href="/rendering/other"]`).click();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/rendering/other');
    // النص داخل الصفحة وحدها (رابط الشريط يحمل النص نفسه، فلا مطابقة عامة).
    await expect(page.locator(OTHER_PAGE).getByText('صفحة أخرى')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(FEED_PAGE)).toHaveCount(0);

    await page.locator(`${NAV} a[href="/rendering/feed"]`).click();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/rendering/feed');
    await expectFeedMediaRendered(page);

    expect(pageErrors).toEqual([]);
  });
});
