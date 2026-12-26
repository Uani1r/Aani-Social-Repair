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
      expect(metrics.likeTop, `الشريط قبل التفاعل ${metricsLabel}`).not.toBeNull();
      expect(metrics.badgeBottom, `الشريط قبل التفاعل ${metricsLabel}`).toBeLessThanOrEqual(metrics.likeTop! + 1);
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

  test('الوصف والوسوم بعد التفاعل، وبلا حاوية فارغة عند غيابهما في الريلز', async ({ page }) => {
    await openSoundSurface(page, 'feed');
    const feedOrder = await page.locator(SOUND_SURFACE).evaluate((root) => {
      const actions = root.querySelector<HTMLElement>('.post-actions-right');
      const description = root.querySelector<HTMLElement>('.post-content');
      const chips = root.querySelector<HTMLElement>('[dir="rtl"].flex.flex-wrap');
      return {
        actionsTop: actions?.getBoundingClientRect().top ?? null,
        descriptionTop: description?.getBoundingClientRect().top ?? null,
        chipsTop: chips?.getBoundingClientRect().top ?? null,
      };
    });
    expect(feedOrder.descriptionTop).not.toBeNull();
    expect(feedOrder.descriptionTop!).toBeGreaterThanOrEqual(feedOrder.actionsTop! - 1);
    expect(feedOrder.chipsTop).not.toBeNull();
    expect(feedOrder.chipsTop!).toBeGreaterThanOrEqual(feedOrder.actionsTop! - 1);

    await openSoundSurface(page, 'reels');
    const reelOrder = await page.locator(SOUND_SURFACE).evaluate((root) => {
      const panel = root.querySelector<HTMLElement>('.reel-flow-panel');
      const badge = panel?.querySelector<HTMLElement>('[data-testid="post-audio-badge"]');
      const actions = panel?.querySelector<HTMLElement>('.reel-actions-row');
      const description = panel?.querySelector<HTMLElement>('.reel-caption-preview, .reel-description');
      return {
        badgeTop: badge?.getBoundingClientRect().top ?? null,
        actionsTop: actions?.getBoundingClientRect().top ?? null,
        descriptionTop: description?.getBoundingClientRect().top ?? null,
      };
    });
    expect(reelOrder.badgeTop).not.toBeNull();
    expect(reelOrder.actionsTop!).toBeGreaterThanOrEqual(reelOrder.badgeTop! - 1);
    expect(reelOrder.descriptionTop).not.toBeNull();
    expect(reelOrder.descriptionTop!).toBeGreaterThanOrEqual(reelOrder.actionsTop! - 1);

    await openSoundSurface(page, 'reels-empty');
    const emptyInfo = await page.locator(SOUND_SURFACE).evaluate((root) => {
      const panel = root.querySelector<HTMLElement>('.reel-flow-panel');
      const badge = panel?.querySelector<HTMLElement>('[data-testid="post-audio-badge"]');
      return {
        descriptionCount: panel?.querySelectorAll('.reel-description, .reel-caption-preview').length ?? -1,
        chipsCount: panel?.querySelectorAll('.flex-wrap').length ?? -1,
        badgeNextClass: badge?.nextElementSibling?.className ?? '',
        badgeMarginBottom: badge ? getComputedStyle(badge).marginBottom : '',
        panelText: (panel?.textContent || '').trim(),
      };
    });
    expect(emptyInfo.descriptionCount).toBe(0);
    expect(emptyInfo.chipsCount).toBe(0);
    expect(emptyInfo.badgeNextClass).toContain('reel-actions-row');
    expect(Number.parseFloat(emptyInfo.badgeMarginBottom || '0')).toBeLessThanOrEqual(12);
    expect(emptyInfo.panelText).not.toContain('بغداد');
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
