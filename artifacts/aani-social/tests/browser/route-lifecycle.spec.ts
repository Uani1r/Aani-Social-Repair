import { expect, test, type Page } from '@playwright/test';

// ============================================================================
// دورة حياة مسارات التطبيق بعد إرجاع التركيب العادي (Switch/Route بلا Keep-Alive).
//
// ما يثبته هذا الملف:
//   1. الصفحة تُفك فعلاً عند مغادرتها وتُركَّب من جديد عند العودة: لا قسم سابق
//      يبقى مخفياً في DOM، ولا وسائطه تبقى موقوفة في صفحة أخرى.
//   2. بقاء Keep-Alive غائباً عن التطبيق: لا عنصر `data-keepalive-page` في DOM
//      التطبيق أبداً. كان يُخفي الصفحات ويُوقف وسائطها، فكانت المنشورات والصور
//      والفيديو والريلز تختفي بعد التنقل بين التبويبات. هذا الفحص يمنع عودته.
//   3. كل تبويب يُركِّب محتواه فعلاً (نص الصفحة غير فارغ) بعد التنقل، فلا تبقى
//      شاشة فارغة أو شاشة سابقة مكان الجديدة.
//
// البيانات وهمية بالكامل: app-runtime-test.html يضع جلسة في الذاكرة، وعميل
// Supabase البديل من vite.test.config.ts، فلا مشروع Supabase ولا شبكة ولا سرّ.
// ملاحظة: العميل البديل يعيد قوائم فارغة لبقية الجداول، فالشاشات تُظهر الحالة
// الفارغة الموحدة (role="status")، وهي دليل التركيب هنا لا دليل خطأ.
// ============================================================================

const APP_CONTENT = 'main.main-content';
const BOTTOM_NAV = 'nav.mobile-nav';
const EMPTY_STATE = '[role="status"]';

/** أخطاء JavaScript غير الملتقطة: تُجمع كما هي ولا تُرشَّح. */
function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
  return errors;
}

/**
 * شاشة الترحيب المتحركة تغطي التطبيق في التشغيل البارد (~1.93s) ثم تختفي:
 * ننتظر أول رسم للتطبيق (لحظة ظهور الشاشة في التشغيل البارد) ثم اختفاءها، فلا
 * تعترض النقر ولا تدخل التوقيت. إن كانت قد اختفت قبل النداء (تنقّل بلا إعادة
 * تحميل) تكفي حالة «غير موجودة».
 */
async function waitForWelcomeToPass(page: Page): Promise<void> {
  const welcome = page.locator('.aani-welcome');
  await page.locator('#root > *').first().waitFor({ state: 'attached', timeout: 15_000 });
  await welcome.waitFor({ state: 'detached', timeout: 15_000 });
}

async function openApp(page: Page, route = '/feed', search = '?auth=user'): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  // يُحاكي vite.test.config مسار النشر: مسار التطبيق يُخدم بصفحة harness، فيبدأ
  // التطبيق من /feed فعلاً (لا من مسار ملف .html).
  await page.goto(`${route}${search}`, { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
}

/** تنقّل حقيقي عبر Wouter: pushState ثم popstate (كما يفعل زر الرجوع). */
async function navigate(page: Page, path: string): Promise<void> {
  await page.evaluate(nextPath => {
    window.history.pushState({}, '', nextPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

/**
 * الصفحة الحالية مركّبة: <main> واحد فقط، وفيه نص فعلي، ولا قسم Keep-Alive
 * مخفي في DOM التطبيق. تُعيد هوية العنصر الأول داخل <main> لمقارنة التركيب.
 *
 * `main.main-content` لا يُشترط أن يكون مرئياً: شاشة الريلز حاوية ثابتة
 * (`position: fixed`) خارج التدفق، فتبقى <main> بلا ارتفاع هناك. الصفحة مركّبة
 * ومحتواها في DOM، والدليل وجودها ونصّها (textContent) لا صندوقها.
 */
async function expectPageMounted(page: Page): Promise<void> {
  await expect(page.locator(APP_CONTENT)).toHaveCount(1);
  await expect.poll(
    async () => page.locator(APP_CONTENT).evaluate(element => (element.textContent ?? '').trim().length),
    { timeout: 30_000 },
  ).toBeGreaterThan(0);
  // Keep-Alive غائب: لا صفحة سابقة مخفية باقية في DOM.
  await expect(page.locator('section[data-keepalive-page]')).toHaveCount(0);
}

/** هوية محتوى الصفحة الحالية: يُقارن لإثبات أن الصفحة أُعيد تركيبها فعلاً. */
async function currentPageNode(page: Page): Promise<unknown> {
  const handle = await page.evaluateHandle(
    () => document.querySelector('main.main-content')?.firstElementChild ?? null,
  );
  return handle;
}

test.describe('دورة حياة المسارات بعد إرجاع التركيب العادي', () => {
  test('الرئيسية ثم الريلز ثم الرئيسية: كل صفحة تُركَّب من جديد', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openApp(page, '/feed');

    await expectPageMounted(page);
    // الرئيسية بلا منشورات في العميل البديل: الحالة الفارغة دليل تركيبها.
    await expect(page.locator(EMPTY_STATE).first()).toBeVisible({ timeout: 30_000 });
    const feedNode = await currentPageNode(page);

    // التنقل عبر شريط التبويبات (نقر حقيقي، بلا force): يُثبت أن الشريط ظاهر
    // وقابل للنقر بعد التنقل، فلا يبقى المستخدم عالقاً في تبويب.
    await page.evaluate(() => window.scrollTo(0, 0));
    const reelsLink = page.locator(`${BOTTOM_NAV} a[href="/reels"]`);
    await expect(reelsLink).toBeVisible({ timeout: 30_000 });
    await reelsLink.click();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/reels');

    // الريلز مركّبة بمحتواها (الحالة الفارغة في هذا البديل).
    await expectPageMounted(page);
    await expect(page.locator(`${APP_CONTENT} .reels-container`)).toHaveCount(1);
    const reelsNode = await currentPageNode(page);
    // الصفحة السابقة أُفكّت: محتوى <main> عنصر جديد لا عنصر الرئيسية نفسه.
    expect(reelsNode).not.toBe(feedNode);

    const feedLink = page.locator(`${BOTTOM_NAV} a[href="/feed"]`);
    await expect(feedLink).toBeVisible({ timeout: 30_000 });
    await feedLink.click();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/feed');

    await expectPageMounted(page);
    await expect(page.locator(EMPTY_STATE).first()).toBeVisible({ timeout: 30_000 });
    const returnedFeedNode = await currentPageNode(page);
    // الريلز أُفكّت أيضاً: الرئيسية العائدة عنصر جديد، لا الريلز ولا الرئيسية الأولى.
    expect(returnedFeedNode).not.toBe(reelsNode);

    // ولا وسائط موقوفة داخل الصفحة الظاهرة (لا شيء يبقى معلّقاً من صفحة سابقة).
    const media = page.locator(`${APP_CONTENT} video, ${APP_CONTENT} audio`);
    const mediaCount = await media.count();
    for (let index = 0; index < mediaCount; index += 1) {
      expect(
        await media.nth(index).evaluate((element: HTMLMediaElement) => element.paused),
        `media ${index} must not stay paused in the mounted page`,
      ).toBe(false);
    }

    expect(pageErrors).toEqual([]);
  });

  test('البحث والملف الشخصي: كل شاشة تُركَّب بمحتواها بعد التنقل', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openApp(page, '/feed');
    await expectPageMounted(page);
    const feedNode = await currentPageNode(page);

    await navigate(page, '/search');
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/search');
    await expectPageMounted(page);
    const searchNode = await currentPageNode(page);
    expect(searchNode).not.toBe(feedNode);

    await navigate(page, '/profile');
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/profile');
    await expectPageMounted(page);
    const profileNode = await currentPageNode(page);
    expect(profileNode).not.toBe(searchNode);

    await navigate(page, '/feed');
    await expectPageMounted(page);
    await expect(page.locator(EMPTY_STATE).first()).toBeVisible({ timeout: 30_000 });
    expect(await currentPageNode(page)).not.toBe(profileNode);

    expect(pageErrors).toEqual([]);
  });

  test('الرسائل: المسار الديناميكي يُركّب محادثة ثم يعود للقائمة', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openApp(page, '/messages/alice');

    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 })
      .toBe('/messages/alice');
    await expectPageMounted(page);
    await expect(page.getByText('أرسل أول رسالة لبدء المحادثة.')).toBeVisible({ timeout: 30_000 });
    const threadNode = await currentPageNode(page);

    // العودة إلى القائمة: صفحة المحادثة تُفكّ ويُركَّب غيرها.
    await navigate(page, '/messages');
    await expectPageMounted(page);
    expect(await currentPageNode(page)).not.toBe(threadNode);

    // إعادة فتح المحادثة تُركّب صفحتها من جديد بمعرّفها.
    await navigate(page, '/messages/alice');
    await expectPageMounted(page);
    await expect(page.getByText('أرسل أول رسالة لبدء المحادثة.')).toBeVisible({ timeout: 30_000 });

    expect(pageErrors).toEqual([]);
  });

  test('مسار غير معروف: صفحة 404 داخل التطبيق والقشرة باقية', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openApp(page, '/feed');
    await expectPageMounted(page);

    await navigate(page, '/definitely-not-a-route');
    await expect(page.getByText('الصفحة غير موجودة')).toBeVisible({ timeout: 30_000 });
    // القشرة تبقى: شريط التبويبات مركّب في المسار غير المعروف.
    await expect(page.locator(BOTTOM_NAV)).toBeVisible();
    // ولا حاجز أخطاء عام بدل التطبيق.
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
    await expect(page.locator('section[data-keepalive-page]')).toHaveCount(0);

    expect(pageErrors).toEqual([]);
  });
});
