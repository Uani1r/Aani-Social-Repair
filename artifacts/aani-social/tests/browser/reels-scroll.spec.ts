import { expect, test, type Page } from '@playwright/test';

import {
  clearRealTouchLog,
  installRealTouchProbe,
  openCdpTouch,
  readRealTouchLog,
} from './realTouchProbe';

// ============================================================================
// الريلز: تمرير عمودي طبيعي بلا توقف إجباري عند كل شريحة.
//
// يُشغّل هذا الاختبار ReelSlide الحقيقي داخل `.reels-container` الحقيقي (نفس
// حاوية ReelsPage) مع شريحة إعلان كاملة الارتفاع بين الريلز. يتحقق من:
//   1. scroll-snap-stop على كل شريحة = normal (لا always).
//   2. كل شريحة بارتفاع الشاشة ومحاذاة start، والحاوية snap-type: y mandatory
//      و touch-action: pan-y و scroll-behavior: auto.
//   3. لا فراغ أسود أو شريحة فارغة بين ريلين، والشرائح متجاورة بارتفاعات كاملة.
//   4. الفيديو النشط فقط هو الذي يعمل، ويتغير مع الشريحة الظاهرة (بما فيها
//      شريحة الإعلان التي لا فيديو فيها).
//   5. السحب السريع (عجلة التمرير) يجتاز أكثر من شريحة ثم يستقر على شريحة
//      كاملة، بلا حركة برمجية أو مهلة تؤخر ظهور الفيديو التالي.
//   6. ترتيب التسلسل (ريل، ريل، إعلان، ريل، ريل) لا يتغير مع التمرير.
//
// لا شبكة ولا Supabase: صفحة الاختبار تهيّئ عميلاً وهمياً في الذاكرة، وتشغيل
// الوسائط مُستبدل على HTMLMediaElement.prototype لتسجيل التشغيل والإيقاف بلا
// فيديو حقيقي. اختبار المتصفح لا يكفي وحده لإثبات اللمس على الجهاز.
// ============================================================================

const CONTAINER = '.reels-container';

type SlideState = {
  top: number;
  bottom: number;
  height: number;
  width: number;
  snapAlign: string;
  snapStop: string;
  videoId: string | null;
  adPlaceholder: boolean;
  hasVideo: boolean;
};

type ReelsState = {
  viewportHeight: number;
  viewportWidth: number;
  containerHeight: number;
  containerWidth: number;
  containerScrollHeight: number;
  scrollTop: number;
  position: string;
  overflowY: string;
  scrollSnapType: string;
  scrollBehavior: string;
  touchAction: string;
  slides: SlideState[];
  plays: string[];
  pauses: string[];
  playing: string[];
};

async function readState(page: Page): Promise<ReelsState> {
  return page.evaluate(() => {
    const container = document.querySelector<HTMLElement>('.reels-container');
    if (!container) throw new Error('reels container is not mounted');
    const style = window.getComputedStyle(container);
    const slides = Array.from(container.querySelectorAll<HTMLElement>('.reel-slide'));
    const harness = (window as unknown as {
      __reelsScrollHarness?: {
        getPlays: () => string[];
        getPauses: () => string[];
        getPlaying: () => string[];
      };
    }).__reelsScrollHarness;
    return {
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
      containerHeight: container.clientHeight,
      containerWidth: container.clientWidth,
      containerScrollHeight: container.scrollHeight,
      scrollTop: container.scrollTop,
      position: style.position,
      overflowY: style.overflowY,
      scrollSnapType: style.scrollSnapType,
      scrollBehavior: style.scrollBehavior,
      touchAction: style.touchAction,
      slides: slides.map(slide => {
        const rect = slide.getBoundingClientRect();
        const slideStyle = window.getComputedStyle(slide);
        const video = slide.querySelector<HTMLVideoElement>('video');
        return {
          top: rect.top,
          bottom: rect.bottom,
          height: rect.height,
          width: rect.width,
          snapAlign: slideStyle.scrollSnapAlign,
          snapStop: slideStyle.scrollSnapStop,
          videoId: video?.getAttribute('data-aani-video-id') ?? null,
          adPlaceholder: slide.getAttribute('data-reel-ad-placeholder') === 'true',
          hasVideo: Boolean(video),
        };
      }),
      plays: harness?.getPlays?.() ?? [],
      pauses: harness?.getPauses?.() ?? [],
      playing: harness?.getPlaying?.() ?? [],
    };
  });
}

async function openReelsHarness(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto('/reels-scroll-test.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator(CONTAINER)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('nav.mobile-nav')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await readState(page)).slides.length, { timeout: 30_000 })
    .toBe(5);
  await expect.poll(async () => {
    const state = await readState(page);
    return state.containerHeight > 0 && state.containerHeight === state.viewportHeight;
  }, { timeout: 10_000 }).toBe(true);
  // مهلة استقرار مصدر التمرير عند فتح الصفحة قبل أي تمرير برمجي في الاختبار.
  await page.waitForTimeout(400);
}

async function scrollToSlide(page: Page, index: number): Promise<void> {
  await page.evaluate(slideIndex => {
    const container = document.querySelector<HTMLElement>('.reels-container');
    if (!container) throw new Error('reels container is not mounted');
    container.scrollTop = slideIndex * container.clientHeight;
  }, index);
}

async function expectActiveVideo(page: Page, expectedVideoId: string | null): Promise<void> {
  await expect.poll(async () => {
    const state = await readState(page);
    return state.playing.length === 1 ? state.playing[0] : state.playing.length === 0 ? null : 'multiple';
  }, { timeout: 3_000, intervals: [25, 50, 100] }).toBe(expectedVideoId);
}

test.describe('الريلز: تمرير عمودي طبيعي بلا توقف إجباري', () => {
  test('snap-stop عادي ومحاذاة كاملة بلا فراغ بين الشرائح', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openReelsHarness(page);

    const initial = await readState(page);
    // الحاوية: تمرير عمودي أصلي مع محاذاة إلزامية للشرائح.
    expect(initial.position).toBe('fixed');
    expect(initial.overflowY).toBe('auto');
    expect(initial.scrollSnapType).toContain('y');
    expect(initial.scrollSnapType).toContain('mandatory');
    // لا smooth برمجي ولا مؤقت أثناء التمرير.
    expect(initial.scrollBehavior).toBe('auto');
    expect(initial.touchAction).toBe('pan-y');
    expect(Math.abs(initial.containerWidth - initial.viewportWidth)).toBeLessThanOrEqual(2);

    // خمس شرائح: أربعة ريلز وشريحة إعلان بين الريل الثاني والثالث.
    expect(initial.slides.length).toBe(5);
    expect(initial.slides.map(slide => slide.adPlaceholder)).toEqual([
      false, false, true, false, false,
    ]);
    expect(initial.slides.filter(slide => slide.hasVideo).map(slide => slide.videoId)).toEqual([
      'ree11111-1111-4111-8111-111111111111',
      'ree22222-2222-4222-8222-222222222222',
      'ree33333-3333-4333-8333-333333333333',
      'ree44444-4444-4444-8444-444444444444',
    ]);

    for (const [index, slide] of initial.slides.entries()) {
      // scroll-snap-stop: normal على كل شريحة (لا always).
      expect(slide.snapStop, `snap-stop للشريحة ${index}`).toBe('normal');
      // المحاذاة عمودية start والارتفاع كامل الشاشة.
      expect(slide.snapAlign, `snap-align للشريحة ${index}`).toBe('start');
      expect(Math.abs(slide.height - initial.containerHeight), `ارتفاع الشريحة ${index}`)
        .toBeLessThanOrEqual(1);
      expect(Math.abs(slide.width - initial.viewportWidth), `عرض الشريحة ${index}`)
        .toBeLessThanOrEqual(2);
      // متجاورة بلا فراغ أسود بينها.
      expect(Math.abs(slide.top - index * initial.containerHeight), `موضع الشريحة ${index}`)
        .toBeLessThanOrEqual(1);
      expect(slide.bottom - slide.top, `تغطية الشريحة ${index}`)
        .toBeGreaterThanOrEqual(initial.containerHeight - 1);
    }
    expect(initial.containerScrollHeight).toBeGreaterThanOrEqual(
      initial.containerHeight * initial.slides.length - 2,
    );

    // الفيديو الأول يعمل عند فتح الريلز ووحده.
    await expectActiveVideo(page, 'ree11111-1111-4111-8111-111111111111');

    expect(errors).toEqual([]);
  });

  test('الفيديو النشط يتزامن مع الشريحة الظاهرة والإعلان بلا فراغ', async ({ page }) => {
    await openReelsHarness(page);
    await expectActiveVideo(page, 'ree11111-1111-4111-8111-111111111111');

    // الشريحة الثانية (ريل): الأول يتوقف والثاني يعمل.
    await scrollToSlide(page, 1);
    await expectActiveVideo(page, 'ree22222-2222-4222-8222-222222222222');
    const second = await readState(page);
    expect(second.scrollTop % second.containerHeight).toBeLessThanOrEqual(1);
    expect(second.slides[1].top).toBeCloseTo(0, 0);
    expect(second.slides[1].bottom).toBeCloseTo(second.containerHeight, 0);
    expect(second.pauses).toContain('ree11111-1111-4111-8111-111111111111');

    // شريحة الإعلان الكاملة الارتفاع: لا فيديو يعمل ولا فراغ أسود فارغ.
    await scrollToSlide(page, 2);
    await expectActiveVideo(page, null);
    const adSlide = await readState(page);
    expect(adSlide.slides[2].adPlaceholder).toBe(true);
    expect(adSlide.slides[2].top).toBeCloseTo(0, 0);
    expect(adSlide.slides[2].height).toBeCloseTo(adSlide.containerHeight, 0);
    expect(adSlide.slides[2].bottom).toBeCloseTo(adSlide.containerHeight, 0);
    expect(adSlide.slides[3].top).toBeCloseTo(adSlide.containerHeight, 0);
    // ترتيب التسلسل لم يتغير.
    expect(adSlide.slides.map(slide => slide.adPlaceholder)).toEqual([
      false, false, true, false, false,
    ]);

    // الشريحة التالية بعد الإعلان: فيديو الريل الثالث يعمل وحده.
    await scrollToSlide(page, 3);
    await expectActiveVideo(page, 'ree33333-3333-4333-8333-333333333333');
    const third = await readState(page);
    expect(third.slides[3].top).toBeCloseTo(0, 0);
    expect(third.slides.every(slide => slide.height >= third.containerHeight - 1)).toBe(true);

    // الشريحة الأخيرة: فيديو الريل الرابع يعمل وحده.
    await scrollToSlide(page, 4);
    await expectActiveVideo(page, 'ree44444-4444-4444-8444-444444444444');
    const last = await readState(page);
    expect(last.slides[4].top).toBeCloseTo(0, 0);
    expect(last.slides[4].bottom).toBeCloseTo(last.containerHeight, 0);
  });

  test('السحب السريع يجتاز أكثر من شريحة ويستقر على شريحة كاملة', async ({ page }) => {
    await openReelsHarness(page);
    const before = await readState(page);
    const containerBox = await page.locator(CONTAINER).boundingBox();
    if (!containerBox) throw new Error('reels container has no box');

    await page.mouse.move(
      containerBox.x + containerBox.width / 2,
      containerBox.y + containerBox.height / 2,
    );
    // دفعة تمرير سريعة أكبر من شريحة واحدة: يجب أن تتجاوز التوقف الإجباري
    // (normal) ولا تتوقف عند الشريحة التالية وحدها.
    await page.mouse.wheel(0, before.containerHeight * 3.2);
    let moved = 0;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await page.waitForTimeout(50);
      moved = await page.evaluate(() => {
        const container = document.querySelector<HTMLElement>('.reels-container');
        return container ? container.scrollTop : 0;
      });
      if (moved > 0) break;
    }
    test.skip(moved <= 0, 'wheel scrolling is not available in this browser');

    // بعد استقرار المحاذاة: موضع على شريحة كاملة لا بين شريحتين.
    await expect.poll(async () => {
      const state = await readState(page);
      const remainder = state.scrollTop % state.containerHeight;
      return Math.min(remainder, state.containerHeight - remainder);
    }, { timeout: 4_000, intervals: [50, 100, 150] }).toBeLessThanOrEqual(2);

    const settled = await readState(page);
    const index = Math.round(settled.scrollTop / settled.containerHeight);
    // تجاوز أكثر من شريحة في الدفعة السريعة (لا يتوقف عند أول شريحة تالية).
    expect(index).toBeGreaterThanOrEqual(2);
    // الشريحة الحالية تغطي الشاشة كاملة بلا فراغ ولا شريحة فارغة.
    expect(settled.slides[index].top).toBeCloseTo(0, 0);
    expect(settled.slides[index].bottom).toBeCloseTo(settled.containerHeight, 0);
    expect(settled.slides[index].height).toBeCloseTo(settled.containerHeight, 0);
    // الفيديو النشط يطابق الشريحة الظاهرة (أو لا فيديو إن كانت شريحة الإعلان).
    const expectedVideo = settled.slides[index].adPlaceholder
      ? null
      : settled.slides[index].videoId;
    await expectActiveVideo(page, expectedVideo);
    // ترتيب التسلسل (الريلز والإعلان) لم يتغير بالسحب.
    expect(settled.slides.map(slide => slide.adPlaceholder)).toEqual([
      false, false, true, false, false,
    ]);
  });

  test('الشريط السفلي في الريلز يبقى ظاهراً وثابتاً ولا يتغير موضعه أثناء التمرير', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openReelsHarness(page);

    const readNav = () => page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (!nav || !container) throw new Error('nav or reels container is not mounted');
      const rect = nav.getBoundingClientRect();
      const style = window.getComputedStyle(nav);
      return {
        hidden: nav.classList.contains('is-hidden'),
        pointerEvents: style.pointerEvents,
        opacity: style.opacity,
        transform: style.transform,
        visible: rect.bottom > 0 && rect.top < window.innerHeight,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        linksCount: nav.querySelectorAll('a').length,
        scrollTop: container.scrollTop,
        height: container.clientHeight,
        snap: window.getComputedStyle(container).scrollSnapType,
      };
    });
    const setReelsScroll = (top: number) => page.evaluate((value) => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (!container) throw new Error('reels container is not mounted');
      container.scrollTop = value;
    }, top);
    const touch = (steps: Array<{ type: string; y: number; x?: number }>) => page.evaluate((moves) => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (!container) return 'missing';
      if (typeof window.TouchEvent !== 'function') return 'no-touchevent';
      const makeTouch = (clientY: number, clientX: number): Touch => {
        if (typeof Touch === 'function') {
          try {
            return new Touch({ identifier: 1, target: container, clientX, clientY });
          } catch {
            // WebKit يعرّف Touch بلا مُنشئ عام: نكمل بكائن لمس ثم نضبط خصائص الحدث.
          }
        }
        return { identifier: 1, target: container, clientX, clientY } as unknown as Touch;
      };
      const dispatchOne = (type: string, clientY: number, clientX: number, active: boolean) => {
        const point = makeTouch(clientY, clientX);
        const touches = active ? [point] : [];
        try {
          container.dispatchEvent(new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches,
            targetTouches: touches,
            changedTouches: [point],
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
        Object.defineProperty(event, 'changedTouches', { value: [point] });
        container.dispatchEvent(event);
      };
      try {
        for (const step of moves) {
          const active = step.type !== 'touchend' && step.type !== 'touchcancel';
          dispatchOne(step.type, step.y, step.x ?? 120, active);
        }
        return 'dispatched';
      } catch (error) {
        return `error:${error instanceof Error ? error.message : String(error)}`;
      }
    }, steps);

    const initial = await readNav();
    expect(initial.hidden, 'عند فتح الريلز يكون الشريط ظاهراً').toBe(false);
    expect(initial.linksCount).toBe(5);
    expect(initial.pointerEvents).not.toBe('none');
    expect(initial.snap, 'scroll-snap-type الأصلي للريلز محفوظ').toContain('y mandatory');
    // عزل اختبار ثبات الشريط عن الالتصاق التلقائي أثناء التمرير البرمجي فقط.
    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (container) container.style.scrollSnapType = 'none';
    });

    const expectStable = async (label: string) => {
      const nav = await readNav();
      expect(nav.hidden, `${label}: بلا is-hidden`).toBe(false);
      expect(nav.visible, `${label}: ظاهر داخل الشاشة`).toBe(true);
      expect(nav.opacity, `${label}: العتامة كاملة`).toBe('1');
      expect(nav.transform, `${label}: بلا تحويل إخفاء`).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
      expect(nav.pointerEvents, `${label}: قابل للنقر`).not.toBe('none');
      expect(nav.linksCount, `${label}: الروابط الخمسة كما هي`).toBe(5);
      expect(nav.rect.x, `${label}: الموضع الأفقي ثابت`).toBeCloseTo(initial.rect.x, 1);
      expect(nav.rect.y, `${label}: الموضع الرأسي ثابت`).toBeCloseTo(initial.rect.y, 1);
      expect(nav.rect.width, `${label}: العرض ثابت`).toBeCloseTo(initial.rect.width, 1);
      expect(nav.rect.height, `${label}: الارتفاع ثابت`).toBeCloseTo(initial.rect.height, 1);
      return nav;
    };

    // التمرير للأسفل وللأعلى في الحاوية الأصلية لا يخفي الشريط ولا يحرّكه.
    for (const top of [100, 200, 400, 240, 0]) {
      await setReelsScroll(top);
      await page.waitForTimeout(80);
      await expectStable(`تمرير الحاوية إلى ${top}`);
    }

    // لمس صاعد وهابط (كما كان يخفي/يظهر) لا يغيّر الشريط ولا يحرّك الحاوية.
    await setReelsScroll(200);
    await page.waitForTimeout(80);
    const beforeTouch = await readNav();
    const up = await touch([
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchmove', y: 240 },
      { type: 'touchend', y: 240 },
    ]);
    test.skip(up !== 'dispatched', `synthetic touch unavailable: ${up}`);
    await expectStable('لمس للأعلى');
    expect((await readNav()).scrollTop, 'لمس الشريط لا يحرّك الريلز')
      .toBeCloseTo(beforeTouch.scrollTop, 0);

    const down = await touch([
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 220 },
      { type: 'touchmove', y: 280 },
      { type: 'touchend', y: 280 },
    ]);
    test.skip(down !== 'dispatched', `synthetic touch unavailable: ${down}`);
    await expectStable('لمس للأسفل');
    expect((await readNav()).scrollTop, 'منطق الشريط لا يحرّك الريلز')
      .toBeCloseTo(beforeTouch.scrollTop, 0);

    // تحديث DOM لا يغيّر الشريط.
    await page.evaluate(() => {
      const extra = document.createElement('div');
      extra.id = 'reels-nav-mutation-probe';
      document.body.appendChild(extra);
    });
    await page.waitForTimeout(80);
    await expectStable('تحديث DOM');
    await page.evaluate(() => document.getElementById('reels-nav-mutation-probe')?.remove());

    // التمرير الطبيعي للحاوية ما زال يعمل (لم يُعطَّل).
    await setReelsScroll(0);
    await expect.poll(async () => (await readNav()).scrollTop, { timeout: 4_000 }).toBe(0);
    expect(errors).toEqual([]);
  });
});

// ============================================================================
// ثبات الشريط السفلي في الريلز مع اللمس الحقيقي والعجلة الحقيقية.
// التمرير والالتصاق الأصليان للريلز يبقيان كما هما، والشريط لا يختفي ولا يظهر.
// ============================================================================
test.describe('الريلز: ثبات الشريط السفلي مع اللمس الحقيقي (CDP)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  const TOUCH_X = 195;

  async function readReelsNavState(page: Page) {
    return page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (!nav || !container) throw new Error('nav or reels container is not mounted');
      const rect = nav.getBoundingClientRect();
      const style = window.getComputedStyle(nav);
      return {
        hidden: nav.classList.contains('is-hidden'),
        pointerEvents: style.pointerEvents,
        opacity: style.opacity,
        transform: style.transform,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        scrollTop: container.scrollTop,
        height: container.clientHeight,
        snap: window.getComputedStyle(container).scrollSnapType,
      };
    });
  }

  test('اللمس الحقيقي في الريلز: الشريط ثابت والتمرير والالتصاق الأصليان يعملان', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'WebKit لا يوفّر CDP لسحب اللمس؛ يُثبت فيه اختبار العجلة الحقيقية');
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openReelsHarness(page);
    await installRealTouchProbe(page);
    const touch = await openCdpTouch(page);
    const initial = await readReelsNavState(page);
    expect(initial.snap, 'الالتصاق الأصلي للريلز لم يُعطَّل').toContain('mandatory');
    expect(initial.hidden).toBe(false);
    try {
      await scrollToSlide(page, 1);
      await page.waitForTimeout(100);
      const hiddenSlide = await readReelsNavState(page);
      expect(hiddenSlide.scrollTop).toBeCloseTo(hiddenSlide.height, 0);
      expect(hiddenSlide.hidden, 'التمرير البرمجي لا يخفي الشريط').toBe(false);

      // صاعدة طويلة بطيئة: تنتقل الشريحة بالتمرير والالتصاق الأصليين والشريط ثابت.
      await clearRealTouchLog(page);
      await touch.start(TOUCH_X, 600);
      for (const y of [570, 530, 480, 420, 350, 280, 210, 150, 100, 80]) {
        await touch.move(TOUCH_X, y);
        await page.waitForTimeout(35);
      }
      await page.waitForTimeout(100);
      await touch.end();
      const upLog = await readRealTouchLog(page);
      expect(upLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
        'لمس الصاعدة موثوق').toBe(true);
      const afterUp = await readReelsNavState(page);
      expect(afterUp.hidden, 'الصاعدة الطويلة لا تخفي الشريط').toBe(false);
      expect(afterUp.rect.y).toBeCloseTo(initial.rect.y, 1);
      expect(afterUp.pointerEvents).not.toBe('none');

      // هابطة حقيقية لا تغيّر الشريط أيضاً.
      await clearRealTouchLog(page);
      await touch.start(TOUCH_X, 200);
      for (const y of [230, 270, 320, 380]) {
        await touch.move(TOUCH_X, y);
        await page.waitForTimeout(25);
      }
      await touch.end();
      const downLog = await readRealTouchLog(page);
      expect(downLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
        'لمس الهابطة موثوق').toBe(true);
      const afterDown = await readReelsNavState(page);
      expect(afterDown.hidden, 'الهابطة لا تخفي/تظهر الشريط').toBe(false);
      expect(afterDown.rect.y).toBeCloseTo(initial.rect.y, 1);

      // الفيديو النشط يطابق الشريحة الظاهرة والتصاق الريلز ما زال مفعّلاً.
      const settledIndex = Math.round(afterDown.scrollTop / Math.max(1, afterDown.height));
      const settledState = await readState(page);
      const settledSlide = settledState.slides[settledIndex];
      await expectActiveVideo(
        page,
        settledSlide?.adPlaceholder ? null : settledSlide?.videoId ?? null,
      );
      expect(afterDown.snap, 'الالتصاق الأصلي بقي مفعّلاً').toContain('mandatory');
      expect(errors).toEqual([]);
    } finally {
      await touch.detach();
    }
  });
});

test.describe('الريلز: عجلة الفأرة الحقيقية (Chromium وWebKit)', () => {
  const WHEEL_X = 640;

  async function readReelsWheelState(page: Page) {
    return page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (!nav || !container) throw new Error('nav or reels container is not mounted');
      const rect = nav.getBoundingClientRect();
      const style = window.getComputedStyle(nav);
      return {
        hidden: nav.classList.contains('is-hidden'),
        pointerEvents: style.pointerEvents,
        opacity: style.opacity,
        transform: style.transform,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        scrollTop: container.scrollTop,
        height: container.clientHeight,
        snap: window.getComputedStyle(container).scrollSnapType,
      };
    });
  }

  async function waitForReelsScrollQuiet(page: Page): Promise<void> {
    // ننتظر استقرار التمرير والالتصاق الأصليين (بما فيه القصور الذاتي في
    // WebKit) قبل قياس خط الأساس للعجلة التالية.
    await expect.poll(async () => {
      const before = await readReelsWheelState(page);
      await page.waitForTimeout(120);
      const after = await readReelsWheelState(page);
      return Math.round(before.scrollTop) === Math.round(after.scrollTop);
    }, { timeout: 8_000, intervals: [120, 120, 120] }).toBe(true);
  }

  test('الريلز: عجلة الفأرة الحقيقية (Chromium وWebKit) تمرّر الحاوية أصلاً والشريط ثابت', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openReelsHarness(page);
    await installRealTouchProbe(page);
    const before = await readReelsWheelState(page);
    expect(before.hidden, 'الشريط ظاهر قبل العجلة').toBe(false);
    expect(before.snap, 'الالتصاق الأصلي للريلز محفوظ').toContain('mandatory');
    await waitForReelsScrollQuiet(page);

    // عجلة حقيقية للأسفل بمقدار أكبر من شريحة: تُحرك الحاوية أصلاً والشريط ثابت.
    await clearRealTouchLog(page);
    await page.mouse.move(WHEEL_X, 360);
    await page.mouse.wheel(0, Math.round(before.height * 1.5));
    await page.waitForTimeout(150);
    await waitForReelsScrollQuiet(page);
    const downLog = await readRealTouchLog(page);
    expect(downLog.some(entry => entry.kind === 'wheel' && entry.trusted),
      'حدث wheel حقيقي موثوق').toBe(true);
    const afterWheelDown = await readReelsWheelState(page);
    if (afterWheelDown.scrollTop <= before.scrollTop) {
      // بعض بيئات headless لا تُنفّذ تمرير العجلة الأصلي.
      test.skip(true, 'wheel scrolling is not available in this browser');
      return;
    }
    expect(afterWheelDown.hidden, 'العجلة للأسفل لا تخفي الشريط').toBe(false);
    expect(afterWheelDown.rect.y).toBeCloseTo(before.rect.y, 1);
    expect(afterWheelDown.pointerEvents).not.toBe('none');
    expect(
      downLog.filter(entry => entry.kind === 'scroll')
        .some(entry => (
          entry.trusted
          && (entry.target?.includes('reels-container') ?? false)
          && (entry.scrollTop ?? 0) > before.scrollTop
        )),
      'مصدر scroll هو .reels-container والتمرير الأصلي تحرك للأسفل',
    ).toBe(true);

    // عجلة حقيقية للأعلى بعد استقرار الالتصاق: تُعيد تمرير الحاوية أصلاً والشريط ثابت.
    const beforeUp = await readReelsWheelState(page);
    expect(beforeUp.scrollTop, 'التمرير الأصلي تحرك للأسفل قبل عجلة الأعلى')
      .toBeGreaterThan(before.scrollTop);
    await clearRealTouchLog(page);
    await page.mouse.wheel(0, -Math.round(before.height * 0.8));
    await page.waitForTimeout(150);
    await waitForReelsScrollQuiet(page);
    const upLog = await readRealTouchLog(page);
    expect(upLog.some(entry => entry.kind === 'wheel' && entry.trusted),
      'حدث wheel حقيقي موثوق للأعلى').toBe(true);
    expect(
      upLog.filter(entry => entry.kind === 'scroll')
        .some(entry => (entry.scrollTop ?? 0) < beforeUp.scrollTop),
      'التمرير الأصلي للحاوية عاد للأعلى',
    ).toBe(true);
    const afterWheelUp = await readReelsWheelState(page);
    expect(afterWheelUp.hidden, 'العجلة للأعلى لا تخفي/تظهر الشريط').toBe(false);
    expect(afterWheelUp.rect.y).toBeCloseTo(before.rect.y, 1);
    expect(afterWheelUp.snap, 'الالتصاق الأصلي بقي مفعّلاً').toContain('mandatory');
    expect(errors).toEqual([]);
  });
});
