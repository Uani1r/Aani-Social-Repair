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
  test('المنشور النصي: النص فوق الخط الفاصل والأزرار تحته، بلا تكرار', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openRendering(page);
    await expectFeedMediaRendered(page);

    const cards = page.locator(`${FEED_PAGE} .post-card`);
    await expect(cards).toHaveCount(3);
    const textCard = cards.nth(0);

    // نص المنشور النصي يظهر مرة واحدة فقط (نسخة القياس المخفية مستثناة).
    await expect(textCard.locator('p.post-content:not([aria-hidden="true"])', { hasText: TEXT_POST })).toHaveCount(1);
    await expect(textCard.locator('p.post-content:not([aria-hidden="true"])')).toHaveCount(1);
    expect(await textCard.locator('footer .post-content').count()).toBe(0);

    const order = await textCard.evaluate((root) => {
      const header = root.querySelector<HTMLElement>('header');
      const text = root.querySelector<HTMLElement>('p.post-content:not([aria-hidden="true"])');
      const footer = root.querySelector<HTMLElement>('footer');
      const actions = root.querySelector<HTMLElement>('.post-actions-right');
      if (!header || !text || !footer || !actions) throw new Error('text post layout elements missing');
      const footerStyle = getComputedStyle(footer);
      return {
        headerBottom: header.getBoundingClientRect().bottom,
        textTop: text.getBoundingClientRect().top,
        textBottom: text.getBoundingClientRect().bottom,
        footerTop: footer.getBoundingClientRect().top,
        footerBorderTopWidth: footerStyle.borderTopWidth,
        actionsTop: actions.getBoundingClientRect().top,
        textInsideFooter: footer.contains(text),
      };
    });
    expect(order.textInsideFooter).toBe(false);
    expect(order.textTop).toBeGreaterThanOrEqual(order.headerBottom - 1);
    expect(order.textBottom).toBeLessThanOrEqual(order.footerTop + 1);
    expect(order.footerBorderTopWidth).toBe('1px');
    expect(order.footerTop).toBeLessThanOrEqual(order.actionsTop);
    expect(order.textBottom).toBeLessThanOrEqual(order.actionsTop);
    expect(pageErrors).toEqual([]);
  });

  test('أوصاف منشورات الصور والفيديو في الرئيسية فوق الخط الفاصل وقبل أزرار التفاعل', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openRendering(page);
    await expectFeedMediaRendered(page);

    const cards = page.locator(`${FEED_PAGE} .post-card`);
    await expect(cards).toHaveCount(3);

    // المنشور النصي: وصفه يبقى مرة واحدة في موضعه الصحيح (فوق الخط الفاصل) ولا يتكرر.
    const textCard = cards.nth(0);
    await expect(textCard.locator('p.post-content:not([aria-hidden="true"])')).toHaveCount(1);
    expect(await textCard.locator('footer .post-content').count()).toBe(0);

    for (const index of [1, 2]) {
      const card = cards.nth(index);
      // الوصف يظهر مرة واحدة فقط (نسخة القياس المخفية مستثناة).
      await expect(card.locator('p.post-content:not([aria-hidden="true"])')).toHaveCount(1);
      expect(await card.locator('footer .post-content').count()).toBe(0);

      const layout = await card.evaluate((root) => {
        const actions = root.querySelector<HTMLElement>('.post-actions-right');
        const description = root.querySelector<HTMLElement>('p.post-content:not([aria-hidden="true"])');
        const footer = root.querySelector<HTMLElement>('footer');
        const media = root.querySelector<HTMLElement>('[data-aani-like-surface]');
        const audioBadge = root.querySelector<HTMLElement>('[data-testid="post-audio-badge"]');
        return {
          actionsTop: actions?.getBoundingClientRect().top ?? null,
          footerTop: footer?.getBoundingClientRect().top ?? null,
          mediaBottom: media?.getBoundingClientRect().bottom ?? null,
          audioBadgeBottom: audioBadge?.getBoundingClientRect().bottom ?? null,
          descriptionTop: description?.getBoundingClientRect().top ?? null,
          descriptionBottom: description?.getBoundingClientRect().bottom ?? null,
          descriptionInFooter: Boolean(description && footer?.contains(description)),
          descriptionInMedia: Boolean(description && media?.contains(description)),
          actionsInFooter: Boolean(actions && footer?.contains(actions)),
        };
      });
      expect(layout.mediaBottom, `وسيط البطاقة ${index} مفقود`).not.toBeNull();
      expect(layout.descriptionTop, `وصف البطاقة ${index} مفقود`).not.toBeNull();
      expect(layout.footerTop, `تذييل البطاقة ${index} مفقود`).not.toBeNull();
      expect(layout.actionsTop, `أزرار البطاقة ${index} مفقودة`).not.toBeNull();
      expect(layout.descriptionInFooter, `الوصف ليس داخل footer ${index}`).toBe(false);
      expect(layout.descriptionInMedia, `الوصف ليس داخل الوسيط ${index}`).toBe(false);
      expect(layout.actionsInFooter, `الأزرار داخل footer ${index}`).toBe(true);
      // بعد الوسيط وشريط الصوت إن وُجد.
      expect(layout.descriptionTop!, `الوصف بعد الوسيط ${index}`).toBeGreaterThanOrEqual(layout.mediaBottom! - 1);
      if (layout.audioBadgeBottom !== null) {
        expect(layout.descriptionTop!, `الوصف بعد شريط الصوت ${index}`).toBeGreaterThanOrEqual(layout.audioBadgeBottom - 1);
      }
      // قبل بداية footer، وقبل الخط الفاصل وأعلى منطقة أزرار التفاعل.
      expect(layout.descriptionBottom!, `الوصف قبل footer ${index}`).toBeLessThanOrEqual(layout.footerTop! + 1);
      expect(layout.descriptionBottom!, `الوصف قبل أزرار التفاعل ${index}`).toBeLessThanOrEqual(layout.actionsTop! + 1);
      expect(layout.actionsTop!, `الأزرار بعد بداية footer ${index}`).toBeGreaterThanOrEqual(layout.footerTop! - 1);
    }
    expect(pageErrors).toEqual([]);
  });
});

const SOUND_SURFACE = '[data-testid="sound-surface"]';
const AUDIO_BADGE = '[data-testid="post-audio-badge"]';
const AUDIO_USE = '[data-testid="post-audio-use"]';

async function openSoundSurface(page: Page, surface: 'feed' | 'video' | 'reels' | 'reels-empty' | 'postcard'): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto(`/rendering/sound?surface=${surface}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator(SOUND_SURFACE)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(`${SOUND_SURFACE} ${AUDIO_BADGE}`)).toBeVisible({ timeout: 30_000 });
}

test.describe('شريط الصوت الموحد واستخدام الصوت من Feed والفيديو والريلز', () => {
  test('شريط الصوت 20px في التدفق بعد الوسيط وقبل التفاعل، وزر الاستخدام كامل بلا قص', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    for (const surface of ['feed', 'video', 'reels', 'postcard'] as const) {
      await openSoundSurface(page, surface);
      const metrics = await page.locator(SOUND_SURFACE).evaluate((root) => {
        const badge = root.querySelector<HTMLElement>('[data-testid="post-audio-badge"]');
        if (!badge) throw new Error('badge missing');
        const media = root.querySelector<HTMLElement>('[data-aani-like-surface]')
          ?? root.querySelector<HTMLElement>('video, img');
        const like = root.querySelector<HTMLElement>('button[aria-label="إعجاب"], button[aria-label="إلغاء الإعجاب"]');
        const likeInsideFlow = Boolean(like?.closest('.reel-flow-panel'));
        const inFloatingActions = Boolean(like?.closest('[data-testid="reel-actions-float"]'));
        const useButton = badge.querySelector<HTMLButtonElement>('[data-testid="post-audio-use"]');
        const nameButton = badge.firstElementChild as HTMLElement | null;
        const badgeRect = badge.getBoundingClientRect();
        const mediaRect = media?.getBoundingClientRect();
        const likeRect = like?.getBoundingClientRect();
        const useRect = useButton?.getBoundingClientRect();
        const nameRect = nameButton?.getBoundingClientRect();
        const style = getComputedStyle(badge);
        const text = badge.textContent || '';
        return {
          height: badgeRect.height,
          position: style.position,
          zIndex: style.zIndex,
          badgeTop: badgeRect.top,
          badgeBottom: badgeRect.bottom,
          badgeLeft: badgeRect.left,
          badgeRight: badgeRect.right,
          mediaBottom: mediaRect?.bottom ?? null,
          mediaWidth: mediaRect?.width ?? null,
          mediaHeight: mediaRect?.height ?? null,
          likeTop: likeRect?.top ?? null,
          likeInsideFlow,
          inFloatingActions,
          useText: useButton?.textContent?.trim() ?? '',
          hasUseButton: Boolean(useButton),
          useLeft: useRect?.left ?? null,
          useRight: useRect?.right ?? null,
          useWidth: useRect?.width ?? null,
          useScrollWidth: useButton?.scrollWidth ?? null,
          useClientWidth: useButton?.clientWidth ?? null,
          nameLeft: nameRect?.left ?? null,
          nameRight: nameRect?.right ?? null,
          viewportWidth: window.innerWidth,
          svgOrCanvasCount: badge.querySelectorAll('svg, canvas').length,
          text,
        };
      });
      const metricsLabel = `${surface}: ${JSON.stringify(metrics)}`;
      expect(metrics.height, `ارتفاع الشريط أصغر من 24px ${metricsLabel}`).toBeLessThan(24);
      expect(metrics.height, `ارتفاع الشريط ~20px ${metricsLabel}`).toBeGreaterThanOrEqual(19);
      expect(metrics.height, `ارتفاع الشريط ~20px ${metricsLabel}`).toBeLessThanOrEqual(21);
      expect(metrics.position, `موضع الشريط ${metricsLabel}`).not.toBe('absolute');
      expect(metrics.position, `موضع الشريط ${metricsLabel}`).not.toBe('fixed');
      expect(metrics.svgOrCanvasCount, `لا Equalizer/Waveform/أيقونات إضافية ${metricsLabel}`).toBe(0);
      expect(metrics.hasUseButton, `زر الاستخدام ${metricsLabel}`).toBe(true);
      expect(metrics.useText, `زر الاستخدام ${metricsLabel}`).toContain('♪ استخدام');
      expect(metrics.useScrollWidth, `نص الزر غير مقصوص ${metricsLabel}`).toBeLessThanOrEqual(metrics.useClientWidth! + 1);
      expect(metrics.useLeft, `زر الاستخدام داخل الشريط ${metricsLabel}`).toBeGreaterThanOrEqual(metrics.badgeLeft - 1);
      expect(metrics.useRight, `زر الاستخدام داخل الشريط ${metricsLabel}`).toBeLessThanOrEqual(metrics.badgeRight + 1);
      expect(metrics.useLeft, `زر الاستخدام داخل الشاشة ${metricsLabel}`).toBeGreaterThanOrEqual(-1);
      expect(metrics.useRight, `زر الاستخدام داخل الشاشة ${metricsLabel}`).toBeLessThanOrEqual(metrics.viewportWidth + 1);
      expect(metrics.nameRight, `اسم الصوت على اليمين ${metricsLabel}`).toBeLessThanOrEqual(metrics.badgeRight + 1);
      expect(metrics.useRight, `الزر يسار الاسم بلا تداخل ${metricsLabel}`).toBeLessThanOrEqual(metrics.nameLeft! + 1);
      expect(metrics.text, `اسم الصوت ${metricsLabel}`).toContain('الصوت الأصلي - Account A');
      expect(metrics.mediaBottom, `الوسيط قبل الشريط ${metricsLabel}`).not.toBeNull();
      expect(metrics.badgeTop, `الشريط بعد الوسيط ${metricsLabel}`).toBeGreaterThanOrEqual(metrics.mediaBottom! - 1);
      if (surface === 'reels') {
        expect(metrics.inFloatingActions, `التفاعل عائم يمين الريل ${metricsLabel}`).toBe(true);
        expect(metrics.likeInsideFlow, `التفاعل خارج لوحة التدفق ${metricsLabel}`).toBe(false);
      } else {
        expect(metrics.likeTop, `الشريط قبل التفاعل ${metricsLabel}`).not.toBeNull();
        expect(metrics.badgeBottom, `الشريط قبل التفاعل ${metricsLabel}`).toBeLessThanOrEqual(metrics.likeTop! + 1);
      }
      expect(metrics.mediaWidth, `عرض الوسيط محفوظ ${metricsLabel}`).toBeGreaterThan(0);
      expect(metrics.mediaHeight, `ارتفاع الوسيط محفوظ ${metricsLabel}`).toBeGreaterThan(0);
    }
    expect(pageErrors).toEqual([]);
  });

  test('شاشة هاتف ضيقة 320px: «♪ استخدام» يظهر كاملاً ولا يخرج عن الحاوية في Feed والريلز وPostCard', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const pageErrors = collectPageErrors(page);
    for (const surface of ['feed', 'video', 'reels', 'postcard'] as const) {
      await openSoundSurface(page, surface);
      const metrics = await page.locator(SOUND_SURFACE).evaluate((root) => {
        const badge = root.querySelector<HTMLElement>('[data-testid="post-audio-badge"]');
        const useButton = badge?.querySelector<HTMLButtonElement>('[data-testid="post-audio-use"]');
        if (!badge || !useButton) throw new Error('badge or use button missing');
        const badgeRect = badge.getBoundingClientRect();
        const useRect = useButton.getBoundingClientRect();
        const nameRect = badge.firstElementChild?.getBoundingClientRect() ?? null;
        const surfaceRect = root.getBoundingClientRect();
        return {
          viewportWidth: window.innerWidth,
          badgeLeft: badgeRect.left,
          badgeRight: badgeRect.right,
          surfaceLeft: surfaceRect.left,
          surfaceRight: surfaceRect.right,
          useLeft: useRect.left,
          useRight: useRect.right,
          useScrollWidth: useButton.scrollWidth,
          useClientWidth: useButton.clientWidth,
          useText: useButton.textContent?.trim() ?? '',
          nameLeft: nameRect?.left ?? null,
          nameRight: nameRect?.right ?? null,
          documentScrollWidth: document.documentElement.scrollWidth,
        };
      });
      const metricsLabel = `${surface}: ${JSON.stringify(metrics)}`;
      expect(metrics.useText, `نص الزر كامل ${metricsLabel}`).toContain('♪ استخدام');
      expect(metrics.useScrollWidth, `نص الزر غير مقصوص ${metricsLabel}`).toBeLessThanOrEqual(metrics.useClientWidth + 1);
      expect(metrics.badgeLeft, `الشريط داخل الحاوية ${metricsLabel}`).toBeGreaterThanOrEqual(metrics.surfaceLeft - 1);
      expect(metrics.badgeRight, `الشريط داخل الحاوية ${metricsLabel}`).toBeLessThanOrEqual(metrics.surfaceRight + 1);
      expect(metrics.useLeft, `الزر داخل الشاشة ${metricsLabel}`).toBeGreaterThanOrEqual(-1);
      expect(metrics.useRight, `الزر داخل الشاشة ${metricsLabel}`).toBeLessThanOrEqual(metrics.viewportWidth + 1);
      expect(metrics.useRight, `الزر يسار الاسم بلا تداخل ${metricsLabel}`).toBeLessThanOrEqual(metrics.nameLeft! + 1);
      expect(metrics.nameRight, `الاسم داخل الشريط ${metricsLabel}`).toBeLessThanOrEqual(metrics.badgeRight + 1);
      expect(metrics.documentScrollWidth, `لا تمرير أفقي ${metricsLabel}`).toBeLessThanOrEqual(metrics.viewportWidth + 1);
    }
    expect(pageErrors).toEqual([]);
  });

  test('الوصف والوسوم في الرئيسية قبل التفاعل، وبلا حاوية فارغة عند غيابهما في الريلز', async ({ page }) => {
    await openSoundSurface(page, 'feed');
    const feedOrder = await page.locator(SOUND_SURFACE).evaluate((root) => {
      const actions = root.querySelector<HTMLElement>('.post-actions-right');
      const description = root.querySelector<HTMLElement>('.post-content');
      const chips = root.querySelector<HTMLElement>('[dir="rtl"].flex.flex-wrap');
      return {
        actionsTop: actions?.getBoundingClientRect().top ?? null,
        descriptionTop: description?.getBoundingClientRect().top ?? null,
        descriptionBottom: description?.getBoundingClientRect().bottom ?? null,
        chipsTop: chips?.getBoundingClientRect().top ?? null,
        chipsBottom: chips?.getBoundingClientRect().bottom ?? null,
      };
    });
    expect(feedOrder.descriptionTop).not.toBeNull();
    expect(feedOrder.actionsTop).not.toBeNull();
    expect(feedOrder.descriptionBottom!).toBeLessThanOrEqual(feedOrder.actionsTop! + 1);
    expect(feedOrder.chipsTop).not.toBeNull();
    expect(feedOrder.chipsBottom!).toBeLessThanOrEqual(feedOrder.actionsTop! + 1);

    await openSoundSurface(page, 'reels');
    const reelOrder = await page.locator(SOUND_SURFACE).evaluate((root) => {
      const panel = root.querySelector<HTMLElement>('.reel-flow-panel');
      const badge = panel?.querySelector<HTMLElement>('[data-testid="post-audio-badge"]');
      const actions = root.querySelector<HTMLElement>('[data-testid="reel-actions-float"]');
      const description = panel?.querySelector<HTMLElement>('.reel-caption-preview, .reel-description');
      return {
        badgeTop: badge?.getBoundingClientRect().top ?? null,
        actionsInPanel: Boolean(actions && panel?.contains(actions)),
        actionsTop: actions?.getBoundingClientRect().top ?? null,
        descriptionTop: description?.getBoundingClientRect().top ?? null,
      };
    });
    expect(reelOrder.badgeTop).not.toBeNull();
    expect(reelOrder.actionsInPanel).toBe(false);
    expect(reelOrder.actionsTop).not.toBeNull();
    expect(reelOrder.descriptionTop).not.toBeNull();
    expect(reelOrder.descriptionTop!).toBeGreaterThanOrEqual(reelOrder.badgeTop! - 1);

    await openSoundSurface(page, 'reels-empty');
    const emptyInfo = await page.locator(SOUND_SURFACE).evaluate((root) => {
      const panel = root.querySelector<HTMLElement>('.reel-flow-panel');
      const badge = panel?.querySelector<HTMLElement>('[data-testid="post-audio-badge"]');
      return {
        descriptionCount: panel?.querySelectorAll('.reel-description, .reel-caption-preview').length ?? -1,
        chipsCount: panel?.querySelectorAll('.flex-wrap').length ?? -1,
        actionsInPanel: panel?.querySelectorAll('.reel-actions-row, .reel-actions-float').length ?? -1,
        badgeMarginBottom: badge ? getComputedStyle(badge).marginBottom : '',
        panelText: (panel?.textContent || '').trim(),
      };
    });
    expect(emptyInfo.descriptionCount).toBe(0);
    expect(emptyInfo.chipsCount).toBe(0);
    expect(emptyInfo.actionsInPanel).toBe(0);
    expect(Number.parseFloat(emptyInfo.badgeMarginBottom || '0')).toBeLessThanOrEqual(12);
    expect(emptyInfo.panelText).not.toContain('بغداد');
  });

  test('أزرار التفاعل الخمسة عائمة على يمين الريل في عمود، وزر الخيارات على يمين صف الحساب بمحاذاة الصورة', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const pageErrors = collectPageErrors(page);
    await openSoundSurface(page, 'reels');

    // انتظر انتهاء انتقال transform (فئة transition على زر Radix) قبل القياس.
    await expect.poll(async () => page.locator(`${SOUND_SURFACE} .reel-account-options-trigger`).evaluate((options) => {
      const row = options.closest('.reel-account-row');
      const avatar = row?.querySelector<HTMLElement>('.reel-avatar-frame');
      if (!avatar) return 999;
      const o = options.getBoundingClientRect();
      const a = avatar.getBoundingClientRect();
      return Math.abs((o.top + o.height / 2) - (a.top + a.height / 2));
    }), { timeout: 5_000 }).toBeLessThanOrEqual(1);

    const layout = await page.locator(SOUND_SURFACE).evaluate((root) => {
      const section = root.querySelector<HTMLElement>('.reel-slide');
      const container = root.querySelector<HTMLElement>('[data-testid="reel-actions-float"]');
      const panel = root.querySelector<HTMLElement>('.reel-flow-panel');
      const badge = root.querySelector<HTMLElement>('[data-testid="post-audio-badge"]');
      const description = root.querySelector<HTMLElement>('.reel-caption-preview, .reel-description');
      const accountRow = root.querySelector<HTMLElement>('.reel-account-row');
      const avatar = root.querySelector<HTMLElement>('.reel-avatar-frame');
      const name = root.querySelector<HTMLElement>('.reel-account-name');
      const username = root.querySelector<HTMLElement>('.reel-account-handle');
      const options = root.querySelector<HTMLElement>('.reel-account-options-trigger');
      if (!section || !container || !panel || !badge || !description || !accountRow || !avatar || !name || !username || !options) {
        throw new Error('reel layout elements missing');
      }
      const rectOf = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      };
      const items = Array.from(container.children).map((child) => {
        const button = child.matches('button') ? child : child.querySelector('button');
        const rect = rectOf(child);
        const icon = child.querySelector('svg');
        const iconRect = icon ? rectOf(icon) : null;
        return {
          label: button?.getAttribute('aria-label') ?? '',
          rect,
          iconWidth: iconRect?.width ?? null,
          iconHeight: iconRect?.height ?? null,
          centerX: (rect.left + rect.right) / 2,
        };
      });
      const style = getComputedStyle(container);
      const optionsStyle = getComputedStyle(options);
      const optionsSvgs = Array.from(options.querySelectorAll('svg'));
      const optionsSvg = optionsSvgs[0] ?? null;
      const optionsSvgStyle = optionsSvg ? getComputedStyle(optionsSvg) : null;
      const optionsBeforeStyle = getComputedStyle(options, '::before');
      return {
        section: rectOf(section),
        container: rectOf(container),
        containerPosition: style.position,
        containerFlexDirection: style.flexDirection,
        containerRight: style.right,
        containerBottom: style.bottom,
        containerGap: style.gap,
        containerZIndex: style.zIndex,
        containerPointerEvents: style.pointerEvents,
        containerInPanel: panel.contains(container),
        items,
        badge: rectOf(badge),
        description: rectOf(description),
        itemPointerEvents: Array.from(container.children).map(child => getComputedStyle(child).pointerEvents),
        accountRow: rectOf(accountRow),
        avatar: rectOf(avatar),
        name: rectOf(name),
        username: rectOf(username),
        options: rectOf(options),
        optionsStyle: {
          position: optionsStyle.position,
          left: optionsStyle.left,
          right: optionsStyle.right,
          width: optionsStyle.width,
          height: optionsStyle.height,
          zIndex: optionsStyle.zIndex,
          pointerEvents: optionsStyle.pointerEvents,
        },
        optionsInAccountRow: accountRow.contains(options),
        optionsInActions: container.contains(options),
        optionsSvgCount: optionsSvgs.length,
        optionsSvgCircles: optionsSvg?.querySelectorAll('circle').length ?? 0,
        optionsSvgOtherShapes: optionsSvg?.querySelectorAll('path, line, rect, polyline, polygon').length ?? 0,
        optionsSvgDisplay: optionsSvgStyle?.display ?? '',
        optionsSvgWidth: optionsSvgStyle?.width ?? '',
        optionsSvgHeight: optionsSvgStyle?.height ?? '',
        optionsSvgRect: optionsSvg ? rectOf(optionsSvg) : null,
        optionsBeforeDisplay: optionsBeforeStyle.display,
        optionsBeforeContent: optionsBeforeStyle.content,
      };
    });

    const label = JSON.stringify(layout);
    const centerY = (rect: { top: number; bottom: number; height: number }) => rect.top + rect.height / 2;
    console.log('[reel-actions-layout]', JSON.stringify({
      actions: {
        position: layout.containerPosition,
        flexDirection: layout.containerFlexDirection,
        right: layout.containerRight,
        bottom: layout.containerBottom,
        gap: layout.containerGap,
        zIndex: layout.containerZIndex,
        order: layout.items.map(item => item.label),
        iconSizes: layout.items.map(item => [Math.round(item.iconWidth ?? 0), Math.round(item.iconHeight ?? 0)]),
        tops: layout.items.map(item => Math.round(item.rect.top)),
        centerXs: layout.items.map(item => Math.round(item.centerX)),
        sectionRight: Math.round(layout.section.right),
        containerRightPx: Math.round(layout.container.right),
        containerBottomPx: Math.round(layout.container.bottom),
        sectionBottom: Math.round(layout.section.bottom),
      },
      accountRow: {
        avatar: layout.avatar,
        name: layout.name,
        username: layout.username,
        options: layout.options,
        optionsStyle: layout.optionsStyle,
        optionsCenterY: centerY(layout.options),
        avatarCenterY: centerY(layout.avatar),
        optionsRight: layout.options.right,
        optionsLeft: layout.options.left,
        rowLeft: layout.accountRow.left,
        sectionRight: layout.section.right,
      },
    }));

    // 1) خمسة أزرار فقط بالترتيب الصحيح داخل العمود الأيمن.
    expect(layout.items).toHaveLength(5);
    expect(layout.items.map(item => item.label)).toEqual([
      'إعجاب', 'التعليقات', 'إعادة النشر', 'مشاركة', 'حفظ',
    ]);
    expect(layout.containerInPanel, `الأزرار خارج لوحة التدفق ${label}`).toBe(false);
    expect(layout.containerPosition, `الطبقة العائمة absolute ${label}`).toBe('absolute');
    expect(layout.containerFlexDirection, `عمود رأسي ${label}`).toBe('column');
    expect(Number.parseFloat(layout.containerRight), `right-4 ${label}`).toBeCloseTo(16, 0);
    expect(Number.parseFloat(layout.containerBottom), `bottom-28 ${label}`).toBeCloseTo(112, 0);
    expect(Number.parseFloat(layout.containerGap), `gap-4 ${label}`).toBeCloseTo(16, 0);
    expect(layout.containerZIndex, `z-30 ${label}`).toBe('30');
    expect(layout.containerPointerEvents, `الطبقة لا تحجب الوسيط ${label}`).toBe('none');
    expect(layout.itemPointerEvents.every(value => value === 'auto'), `الأزرار قابلة للنقر ${label}`).toBe(true);

    // 2) ترتيب عمودي وأحجام الأيقونات 24.
    const closeToPx = (actual: number, expected: number, message: string) => {
      expect(Math.abs(actual - expected), message).toBeLessThanOrEqual(1);
    };
    const centerX = layout.items[0].centerX;
    for (let index = 0; index < layout.items.length; index += 1) {
      const item = layout.items[index];
      if (index > 0) {
        expect(item.rect.top, `ترتيب عمودي ${item.label} ${label}`).toBeGreaterThan(layout.items[index - 1].rect.bottom - 1);
        closeToPx(item.rect.top - layout.items[index - 1].rect.bottom, 16, `الفاصل العمودي ${item.label} ${label}`);
      }
      closeToPx(item.iconWidth ?? 0, 24, `أيقونة 24px ${item.label} ${label}`);
      closeToPx(item.iconHeight ?? 0, 24, `أيقونة 24px ${item.label} ${label}`);
      closeToPx(item.centerX, centerX, `محور عمودي واحد ${item.label} ${label}`);
      expect(item.rect.left, `على يمين الريل ${item.label} ${label}`).toBeGreaterThanOrEqual(layout.section.left + layout.section.width / 2);
      expect(item.rect.right, `داخل حدود الريل ${item.label} ${label}`).toBeLessThanOrEqual(layout.section.right + 1);
    }
    expect(layout.container.right, `ملاصق ليمين الريل ${label}`).toBeLessThanOrEqual(layout.section.right - 15);
    expect(layout.container.right, `ملاصق ليمين الريل ${label}`).toBeGreaterThanOrEqual(layout.section.right - 17);

    // 3) نزول الأزرار الخمسة لأسفل الحاوية الثابتة بلا فراغ سفلي ولا تغيير gap-4/bottom-28.
    closeToPx(layout.container.bottom, layout.section.bottom - 112, `أسفل العمود ثابت ${label}`);
    closeToPx(layout.items[layout.items.length - 1].rect.bottom, layout.container.bottom, `آخر زر ملاصق لأسفل العمود ${label}`);

    // 4) زر الخيارات داخل صف الحساب لا داخل العمود.
    expect(layout.optionsInAccountRow, `زر الخيارات داخل صف الحساب ${label}`).toBe(true);
    expect(layout.optionsInActions, `زر الخيارات ليس في عمود التفاعل ${label}`).toBe(false);
    expect(layout.optionsStyle.position, `زر الخيارات absolute ${label}`).toBe('absolute');
    expect(Number.parseFloat(layout.optionsStyle.width), `عرض زر الخيارات 28 ${label}`).toBeCloseTo(28, 0);
    expect(Number.parseFloat(layout.optionsStyle.height), `ارتفاع زر الخيارات 28 ${label}`).toBeCloseTo(28, 0);
    expect(layout.optionsStyle.zIndex, `z-index زر الخيارات ${label}`).toBe('50');
    expect(layout.optionsStyle.pointerEvents, `زر الخيارات قابل للنقر ${label}`).toBe('auto');
    expect(layout.optionsStyle.right, `زر الخيارات على يمين الصف ${label}`).toBe('0px');
    closeToPx(layout.options.right, layout.accountRow.right, `حافة الزر اليمنى = حافة الصف اليمنى ${label}`);

    // 4.b) أيقونة MoreVertical الأصلية وحدها ظاهرة 20×20، و::before لا يرسم شيئاً.
    expect(layout.optionsSvgCount, `أيقونة SVG واحدة فقط في زر الخيارات ${label}`).toBe(1);
    expect(layout.optionsSvgCircles, `نقاط MoreVertical الثلاث ${label}`).toBe(3);
    expect(layout.optionsSvgOtherShapes, `أيقونة MoreVertical بلا أشكال بديلة ${label}`).toBe(0);
    expect(layout.optionsSvgDisplay, `display أيقونة الخيارات block ${label}`).toBe('block');
    expect(layout.optionsSvgWidth, `عرض أيقونة الخيارات 20px ${label}`).toBe('20px');
    expect(layout.optionsSvgHeight, `ارتفاع أيقونة الخيارات 20px ${label}`).toBe('20px');
    expect(layout.optionsSvgRect, `أيقونة الخيارات مرسومة ${label}`).not.toBeNull();
    closeToPx(layout.optionsSvgRect!.width, 20, `عرض أيقونة الخيارات المرسومة ${label}`);
    closeToPx(layout.optionsSvgRect!.height, 20, `ارتفاع أيقونة الخيارات المرسومة ${label}`);
    expect(layout.optionsBeforeDisplay, `display ::before في زر الخيارات none ${label}`).toBe('none');
    expect(layout.optionsBeforeContent, `content ::before في زر الخيارات none ${label}`).toBe('none');

    // 5) مركز زر الخيارات عمودياً = مركز صورة الحساب، وعلى يمين الصورة بفاصل 8px.
    closeToPx(centerY(layout.options), centerY(layout.avatar), `محاذاة زر الخيارات مع الصورة ${label}`);
    closeToPx(layout.options.left - layout.avatar.right, 8, `المسافة بين الزر والصورة 8px ${label}`);

    // 6) عدم تداخل زر الخيارات مع الصورة أو النصوص المرئية.
    const overlaps = (a: { left: number; right: number; top: number; bottom: number }, b: { left: number; right: number; top: number; bottom: number }) => (
      a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
    );
    expect(overlaps(layout.options, layout.avatar), `لا تداخل مع الصورة ${label}`).toBe(false);
    expect(overlaps(layout.options, layout.name), `لا تداخل مع الاسم ${label}`).toBe(false);
    expect(overlaps(layout.options, layout.username), `لا تداخل مع اسم المستخدم ${label}`).toBe(false);

    // 7) الصورة تحركت 36px يساراً، والاسم واسم المستخدم يبقيان على فاصل 8px منها.
    closeToPx(layout.avatar.width, 32, `عرض الصورة ثابت ${label}`);
    closeToPx(layout.avatar.height, 32, `ارتفاع الصورة ثابت ${label}`);
    closeToPx(layout.avatar.right, layout.section.right - 16 - 36, `موضع الصورة الجديد ${label}`);
    closeToPx(layout.section.right - 16 - layout.avatar.right, 36, `الصورة تحركت 36px يساراً ${label}`);
    closeToPx(layout.name.right, layout.avatar.left - 8, `موضع الاسم الأساسي ${label}`);
    closeToPx(layout.username.right, layout.avatar.left - 8, `موضع اسم المستخدم الأساسي ${label}`);

    // 8) الأزرار الخمسة لا تتداخل مع شريط الصوت ولا الوصف.
    for (const item of layout.items) {
      expect(overlaps(item.rect, layout.badge), `لا تداخل مع شريط الصوت ${item.label} ${label}`).toBe(false);
      expect(overlaps(item.rect, layout.description), `لا تداخل مع الوصف ${item.label} ${label}`).toBe(false);
    }

    // 9) الوظائف: الإعجاب والحفظ وإعادة النشر والتعليقات والمشاركة كما كانت.
    const actions = page.locator(`${SOUND_SURFACE} [data-testid="reel-actions-float"]`);
    await actions.locator('button[aria-label="إعجاب"]').click();
    await expect(actions.locator('button[aria-label="إلغاء الإعجاب"]')).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
    await actions.locator('button[aria-label="حفظ"]').click();
    await actions.locator('button[aria-label="إعادة النشر"]').click();
    await actions.locator('button[aria-label="التعليقات"]').click();
    for (const name of ['التعليقات', 'إعادة النشر', 'مشاركة', 'حفظ']) {
      await expect(actions.getByRole('button', { name, exact: true })).toBeEnabled();
    }
    await actions.locator('button[aria-label="مشاركة"]').click();
    const shareDialog = page.getByRole('dialog', { name: 'مشاركة المنشور' });
    await expect(shareDialog).toBeVisible({ timeout: 10_000 });
    await shareDialog.getByRole('button', { name: 'إغلاق' }).click();
    await expect(shareDialog).toHaveCount(0, { timeout: 10_000 });

    // 10) زر الخيارات يفتح القائمة ويغلقها.
    const optionsButton = page.locator(`${SOUND_SURFACE} .reel-account-options-trigger`);
    await expect(optionsButton).toBeVisible();
    await optionsButton.click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 10_000 });

    // 11) النقر على الفيديو بعيداً عن الأزرار يصل إلى سطح الوسائط (الطبقة لا تمنع التفاعل).
    const hitTarget = await page.locator(SOUND_SURFACE).evaluate((root) => {
      const section = root.querySelector<HTMLElement>('.reel-slide');
      if (!section) return null;
      const rect = section.getBoundingClientRect();
      const el = document.elementFromPoint(rect.left + rect.width / 3, rect.top + rect.height / 2);
      return { insideActions: Boolean(el?.closest('[data-testid="reel-actions-float"]')), tag: el?.tagName ?? '' };
    });
    expect(hitTarget?.insideActions).toBe(false);

    // 12) زر خيارات المنشور العادي لم يتغير، والقواعد العامة لـ.reel-options-trigger باقية كما هي.
    await openSoundSurface(page, 'feed');
    const regular = await page.locator(SOUND_SURFACE).evaluate((root) => {
      const button = root.querySelector<HTMLElement>('button[aria-label="خيارات المنشور"]');
      if (!button) throw new Error('regular post options button missing');
      const svg = button.querySelector('svg');
      const svgStyle = svg ? getComputedStyle(svg) : null;
      const before = getComputedStyle(button, '::before');
      const rect = button.getBoundingClientRect();
      const probe = document.createElement('button');
      probe.className = 'reel-options-trigger';
      probe.innerHTML = '<svg></svg>';
      probe.style.position = 'fixed';
      probe.style.left = '-9999px';
      document.body.appendChild(probe);
      const probeSvg = probe.querySelector('svg')!;
      const probeBefore = getComputedStyle(probe, '::before');
      const probeResult = {
        svgDisplay: getComputedStyle(probeSvg).display,
        beforeWidth: probeBefore.width,
        beforeHeight: probeBefore.height,
        beforeContent: probeBefore.content,
        beforeBackground: probeBefore.backgroundImage,
      };
      probe.remove();
      return {
        classes: button.className,
        svgCount: button.querySelectorAll('svg').length,
        svgCircles: button.querySelectorAll('svg circle').length,
        svgOtherShapes: button.querySelectorAll('svg path, svg line, svg rect, svg polyline, svg polygon').length,
        svgDisplay: svgStyle?.display ?? '',
        svgWidth: svgStyle?.width ?? '',
        svgHeight: svgStyle?.height ?? '',
        beforeContent: before.content,
        buttonWidth: rect.width,
        buttonHeight: rect.height,
        probeResult,
      };
    });
    const regularLabel = JSON.stringify(regular);
    expect(regular.classes, `زر المنشور العادي بلا أصناف الريلز ${regularLabel}`).not.toContain('reel-options-trigger');
    expect(regular.classes, `زر المنشور العادي بلا أصناف الريلز ${regularLabel}`).not.toContain('reel-account-options-trigger');
    expect(regular.svgCount, `أيقونة المنشور العادي كما هي ${regularLabel}`).toBe(1);
    expect(regular.svgCircles, `نقاط MoreVertical في المنشور العادي كما هي ${regularLabel}`).toBe(3);
    expect(regular.svgOtherShapes, `أيقونة المنشور العادي بلا أشكال بديلة ${regularLabel}`).toBe(0);
    expect(regular.svgDisplay, `أيقونة المنشور العادي ظاهرة ${regularLabel}`).not.toBe('none');
    expect(regular.svgWidth, `عرض أيقونة المنشور العادي 18px ${regularLabel}`).toBe('18px');
    expect(regular.svgHeight, `ارتفاع أيقونة المنشور العادي 18px ${regularLabel}`).toBe('18px');
    expect(regular.beforeContent, `لا pseudo-element في زر المنشور العادي ${regularLabel}`).toBe('none');
    closeToPx(regular.buttonWidth, 26, `عرض زر المنشور العادي ثابت ${regularLabel}`);
    closeToPx(regular.buttonHeight, 26, `ارتفاع زر المنشور العادي ثابت ${regularLabel}`);
    expect(regular.probeResult.svgDisplay, `القاعدة العامة تخفي SVG ${regularLabel}`).toBe('none');
    expect(regular.probeResult.beforeWidth, `عرض النقاط العامة 4px ${regularLabel}`).toBe('4px');
    expect(regular.probeResult.beforeHeight, `ارتفاع النقاط العامة 18px ${regularLabel}`).toBe('18px');
    expect(regular.probeResult.beforeContent, `النقاط العامة لا تزال مرسومة ${regularLabel}`).not.toBe('none');
    expect(regular.probeResult.beforeBackground, `تدرّج النقاط العامة كما هو ${regularLabel}`).toContain('radial-gradient');

    expect(pageErrors).toEqual([]);
  });

  for (const surface of ['feed', 'video', 'reels'] as const) {
    test(`زر ♪ استخدام من ${surface} يفتح CreatePostModal مباشرة بالبيانات الكاملة`, async ({ page }) => {
      const pageErrors = collectPageErrors(page);
      await openSoundSurface(page, surface);
      await page.locator(`${SOUND_SURFACE} ${AUDIO_USE}`).click();
      const composer = page.locator('[role="dialog"][aria-label="إنشاء منشور"]');
      await expect(composer).toBeVisible({ timeout: 15_000 });
      await expect(composer.locator('[data-testid="composer-pending-sound-title"]')).toHaveText('الصوت الأصلي - Account A');
      await expect(composer.locator('[data-testid="composer-pending-sound-owner"]')).toContainText('Account A');
      await expect(composer.locator('[data-testid="composer-pending-sound-audio"]')).toHaveAttribute('src', /sound-preview\.m4a/);
      await expect(composer.locator('img[alt="معاينة الصورة المحددة"]')).toHaveCount(0);
      const events = await page.evaluate(() => (window as unknown as { __aaniSoundUseEvents?: Record<string, unknown>[] }).__aaniSoundUseEvents || []);
      expect(events.length).toBeGreaterThan(0);
      const last = events[events.length - 1];
      expect(last).toMatchObject({
        soundId: 'sound-1',
        title: 'الصوت الأصلي - Account A',
        creatorName: 'Account A',
        sourceVideoUrl: 'https://media.test.invalid/sound-source.mp4',
        previewUrl: 'https://media.test.invalid/sound-preview.m4a',
        soundTrim: { start: 1, end: 5 },
        source: 'post',
      });
      expect(pageErrors).toEqual([]);
    });
  }

  test('الصوت يبقى مرفقاً عند اختيار صورة أو فيديو أو كتابة نص', async ({ page }) => {
    await openSoundSurface(page, 'feed');
    await page.locator(`${SOUND_SURFACE} ${AUDIO_USE}`).click();
    let composer = page.locator('[role="dialog"][aria-label="إنشاء منشور"]');
    await expect(composer).toBeVisible({ timeout: 15_000 });

    // نص: إبقاء الصوت ظاهراً في النافذة
    await composer.locator('textarea').fill('منشور نصي بالصوت');
    await expect(composer.locator('[data-testid="composer-pending-sound"]')).toBeVisible();

    // صورة: تنتقل إلى معاينة الصورة والصوت يظهر ككبسولة
    await page.locator('#native-image-input').setInputFiles({
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
    });
    await expect(page.locator('[role="dialog"][aria-label="إنشاء منشور"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[aria-label="تغيير الصوت من مكتبة الأصوات"]')).toContainText('الصوت الأصلي - Account A');
    await page.locator('button[aria-label="إلغاء إنشاء المنشور"]').click();

    // فيديو: ينتقل إلى معاينة الفيديو والصوت يبقى ظاهراً فيها
    await openSoundSurface(page, 'video');
    await page.locator(`${SOUND_SURFACE} ${AUDIO_USE}`).click();
    composer = page.locator('[role="dialog"][aria-label="إنشاء منشور"]');
    await expect(composer).toBeVisible({ timeout: 15_000 });
    await page.locator('#native-video-input').setInputFiles({
      name: 'clip.webm',
      mimeType: 'video/webm',
      buffer: Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    });
    const videoPreview = page.locator('[role="dialog"][aria-label="معاينة الفيديو المختار"]');
    await expect(videoPreview).toBeVisible({ timeout: 15_000 });
    // الفيديو يفتح على وضع قص الإطار أولاً؛ بعد تأكيده يظهر الصوت المختار مرفقاً.
    await videoPreview.getByRole('button', { name: /حفظ الإطار/ }).click();
    await expect(videoPreview.getByText('الصوت الأصلي - Account A')).toBeVisible();
  });
});
