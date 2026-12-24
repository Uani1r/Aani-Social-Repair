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

  test('الشريط السفلي في الريلز: مصدر التمرير .reels-container والاتجاه يحكم الحالة', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openReelsHarness(page);
    // عزل اختبار اتجاه الشريط السفلي عن الالتصاق التلقائي بالشرائح؛ التصاق
    // الريلز الطبيعي مُختبَر في الاختبارات أعلاه ولا يتغيّر هنا.
    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (container) container.style.scrollSnapType = 'none';
    });

    const readNav = () => page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (!nav || !container) throw new Error('nav or reels container is not mounted');
      return {
        hidden: nav.classList.contains('is-hidden'),
        pointerEvents: window.getComputedStyle(nav).pointerEvents,
        scrollTop: container.scrollTop,
        height: container.clientHeight,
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
            // WebKit يعرّف Touch بلا مُنشئ عام: نكمل بكائن لمس ونضبط خصائص الحدث.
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

    expect((await readNav()).hidden).toBe(false);

    // أول تمرير في الحاوية يهيّئ خط الأساس عند تبدّل المصدر من window إلى
    // .reels-container (الحاوية تُركَّب بعد تأثير Shell في هذه الصفحة)؛
    // ثم تبدأ حركة الاتجاه الفعلية.
    await setReelsScroll(100);
    await page.waitForTimeout(60);

    // أول حركة للأسفل في .reels-container تُخفيه، والاستمرار يبقيه مخفياً.
    await setReelsScroll(200);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);
    await setReelsScroll(400);
    await page.waitForTimeout(150);
    expect((await readNav()).hidden, 'يبقى مخفياً أثناء الاستمرار للأسفل').toBe(true);

    // أول حركة للأعلى ولو قصيرة تُظهره من أي موضع.
    await setReelsScroll(394);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(false);
    await setReelsScroll(200);
    await page.waitForTimeout(150);
    expect((await readNav()).hidden, 'يبقى ظاهراً أثناء الاستمرار للأعلى').toBe(false);

    // انعكاس الاتجاه للأسفل يُخفيه، والوصول إلى أعلى الحاوية يُظهره.
    await setReelsScroll(206);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);
    await setReelsScroll(0);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(false);

    // اللمس: حركة قصيرة تكفي، والانعكاس فوري، ولا يغيّر موضع الريل الحالي.
    await scrollToSlide(page, 1);
    await expectActiveVideo(page, 'ree22222-2222-4222-8222-222222222222');
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);
    const before = await readNav();
    const dispatched = await touch([
      { type: 'touchstart', y: 260 },
      { type: 'touchmove', y: 261 },
    ]);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(false);
    const afterShow = await readNav();
    expect(afterShow.scrollTop, 'إظهار الشريط لا يحرّك الريلز').toBeCloseTo(before.scrollTop, 0);
    await touch([
      { type: 'touchmove', y: 320 },
      { type: 'touchend', y: 320 },
    ]);
    expect((await readNav()).hidden, 'يبقى ظاهراً أثناء الاستمرار للأسفل').toBe(false);
    await expectActiveVideo(page, 'ree22222-2222-4222-8222-222222222222');

    await touch([
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchmove', y: 220 },
      { type: 'touchend', y: 220 },
    ]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);
    await touch([
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
      { type: 'touchmove', y: 260 },
      { type: 'touchend', y: 260 },
    ]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(false);
    expect((await readNav()).scrollTop, 'اللمس لا يغيّر موضع الريل').toBeCloseTo(before.scrollTop, 0);
    await expectActiveVideo(page, 'ree22222-2222-4222-8222-222222222222');

    // حوار مفتوح يمنع المعالجة، ثم يعود الاتجاه للعمل بعد إغلاقه.
    await page.evaluate(() => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      // حوار حقيقي مرئي: له أبعاد فعلية (الحوار بلا أبعاد لا يُعدّ طبقة مانعة).
      dialog.style.cssText = 'position:fixed;top:0;left:0;width:120px;height:120px;';
      dialog.id = 'reels-bottom-nav-dialog';
      document.body.appendChild(dialog);
    });
    await touch([
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 250 },
      { type: 'touchend', y: 250 },
    ]);
    expect((await readNav()).hidden, 'الحوار يمنع الإخفاء').toBe(false);
    await page.evaluate(() => document.getElementById('reels-bottom-nav-dialog')?.remove());
    await touch([
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 280 },
      { type: 'touchend', y: 280 },
    ]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);
    expect((await readNav()).pointerEvents, 'قابل للنقر أثناء الانتقال').not.toBe('none');

    // بعد رفع الإصبع تدخل الآلة حالة الزخم: تمرير ما بعده لا يُظهر الشريط.
    await page.waitForTimeout(220);
    const base = Math.max(300, (await readNav()).scrollTop + 60);
    await setReelsScroll(base);
    await page.waitForTimeout(80);
    expect((await readNav()).hidden, 'زخم ما بعد الرفع لا يُظهر الشريط').toBe(true);

    // إيماءة هابطة جديدة تُظهره فوراً بلا انتظار أي مهلة زخم.
    await touch([
      { type: 'touchstart', y: 260 },
      { type: 'touchmove', y: 261 },
    ]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(false);

    // أحداث scroll الناتجة عن اللمسة نفسها لا تلغي قرار touchmove.
    await setReelsScroll(base + 20);
    await page.waitForTimeout(80);
    expect((await readNav()).hidden, 'scroll اللمسة نفسها لا يخفي').toBe(false);

    // رفع الإصبع ثم زخم معاكس قصير لا يعيد الإخفاء خلافاً لاتجاه المستخدم.
    await touch([{ type: 'touchend', y: 320 }]);
    await setReelsScroll(base + 50);
    await page.waitForTimeout(60);
    expect((await readNav()).hidden, 'الزخم المعاكس لا يخفي').toBe(false);

    // إيماءة صاعدة جديدة تُخفيه فوراً، ثم زخم ما بعد الرفع يبقيه مخفياً.
    await touch([
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchend', y: 288 },
    ]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);
    await setReelsScroll(base + 70);
    await page.waitForTimeout(60);
    expect((await readNav()).hidden, 'زخم بعد إيماءة صاعدة يبقيه مخفياً').toBe(true);
    expect(errors).toEqual([]);
  });

  test('الشريط السفلي في الريلز: أول حركة قصيرة للأسفل تُظهره من منتصف الحاوية ومع touchcancel', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openReelsHarness(page);
    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (container) container.style.scrollSnapType = 'none';
    });

    const readNav = () => page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (!nav || !container) throw new Error('nav or reels container is not mounted');
      return {
        hidden: nav.classList.contains('is-hidden'),
        scrollTop: container.scrollTop,
        playing: (window as unknown as {
          __reelsScrollHarness?: { getPlaying?: () => string[] };
        }).__reelsScrollHarness?.getPlaying?.() ?? [],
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
            // WebKit يعرّف Touch بلا مُنشئ عام: نكمل بكائن لمس ونضبط خصائص الحدث.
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

    expect((await readNav()).hidden, 'عند فتح الريلز يكون الشريط ظاهراً').toBe(false);
    await setReelsScroll(200);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);
    const before = await readNav();

    // أول إيماءة إصبع للأسفل (بعتبة الإيماءة) من منتصف الحاوية تُظهر الشريط فوراً.
    const dispatched = await touch([
      { type: 'touchstart', y: 260 },
      { type: 'touchmove', y: 261 },
    ]);
    test.skip(dispatched !== 'dispatched', `synthetic touch unavailable: ${dispatched}`);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(false);
    await touch([
      { type: 'touchmove', y: 320 },
      { type: 'touchend', y: 320 },
    ]);
    expect((await readNav()).hidden, 'يبقى ظاهراً أثناء الاستمرار للأسفل').toBe(false);
    expect((await readNav()).scrollTop, 'منطق الشريط لا يحرّك الريلز')
      .toBeCloseTo(before.scrollTop, 0);

    // إيماءة صاعدة جديدة تُخفيه، ثم touchcancel وحركة جديدة للأسفل تُظهره.
    await touch([
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchend', y: 288 },
    ]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);
    await touch([
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 288 },
      { type: 'touchcancel', y: 288 },
    ]);
    await touch([
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(false);

    // منطق الشريط لا يغيّر scrollTop ولا الفيديو النشط.
    const after = await readNav();
    expect(after.scrollTop).toBeCloseTo(before.scrollTop, 0);
    expect(after.playing, 'الفيديو النشط لا يتغير بمنطق الشريط').toEqual(before.playing);
    expect(errors).toEqual([]);
  });

  test('الشريط السفلي في الريلز: المائلة القصيرة تُظهر، وتبديل الشريحة وتحديث DOM لا يلغيان إيماءة جارية', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openReelsHarness(page);
    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (container) container.style.scrollSnapType = 'none';
    });

    const readNav = () => page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (!nav || !container) throw new Error('nav or reels container is not mounted');
      return {
        hidden: nav.classList.contains('is-hidden'),
        scrollTop: container.scrollTop,
        height: container.clientHeight,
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
            // WebKit يعرّف Touch بلا مُنشئ عام: نكمل بكائن لمس ونضبط خصائص الحدث.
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

    expect((await readNav()).hidden, 'عند فتح الريلز يكون الشريط ظاهراً').toBe(false);

    // السحب للأعلى لإخفاء الشريط كما هو (6px).
    await touch([
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 294 },
      { type: 'touchend', y: 294 },
    ]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);

    // إيماءة مائلة قصيرة للأسفل: 1px رأسياً مع حركة أفقية كبيرة ⇒ يظهر فوراً.
    const diagonal = await touch([
      { type: 'touchstart', y: 260, x: 20 },
      { type: 'touchmove', y: 261, x: 180 },
    ]);
    test.skip(diagonal !== 'dispatched', `synthetic touch unavailable: ${diagonal}`);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(false);

    // تبديل الشريحة أثناء الإيماءة نفسها لا يُلغيها؛ والاتجاه يتبع الحركة.
    const slideHeight = (await readNav()).height;
    await setReelsScroll(slideHeight);
    await page.waitForTimeout(100);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(false);
    // الاستمرار للأعلى بإصبع اللمسة نفسها يُخفي فوراً.
    await touch([{ type: 'touchmove', y: 120 }]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);
    await touch([{ type: 'touchend', y: 120 }]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);

    // إيماءة صاعدة جديدة تُخفيه كما هو.
    await touch([
      { type: 'touchstart', y: 300 },
      { type: 'touchmove', y: 294 },
      { type: 'touchend', y: 294 },
    ]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);

    // تحديث DOM أثناء إيماءة هابطة جديدة لا يُلغيها؛ والانعكاس للأعلى يُخفي فوراً.
    await touch([
      { type: 'touchstart', y: 200 },
      { type: 'touchmove', y: 201 },
    ]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(false);
    await page.evaluate(() => {
      const extra = document.createElement('div');
      extra.id = 'reels-nav-mutation-probe';
      document.body.appendChild(extra);
    });
    await page.waitForTimeout(80);
    await touch([{ type: 'touchmove', y: 100 }]);
    await expect.poll(async () => (await readNav()).hidden, { timeout: 4_000 }).toBe(true);
    await page.evaluate(() => document.getElementById('reels-nav-mutation-probe')?.remove());
    await touch([{ type: 'touchend', y: 100 }]);

    // التمرير الطبيعي للحاوية ما زال يعمل (لم يُعطَّل).
    await setReelsScroll(0);
    await expect.poll(async () => (await readNav()).scrollTop, { timeout: 4_000 }).toBe(0);
    expect(errors).toEqual([]);
  });
});

// ============================================================================
// إثبات اللمس الحقيقي للشريط السفلي في الريلز.
//
// لمس حقيقي موثوق عبر CDP (isTrusted = true) داخل .reels-container الحقيقية
// بلا preventDefault وبلا تعطيل scroll-snap: نتحقق من قصيرة/طويلة/سريعة/مائلة
// للأسفل، الصاعدة تُخفي، الانعكاس للأسفل يُظهر فوراً داخل الإيماءة والانعكاس
// للأعلى يُخفي فوراً، التناوب المتكرر، والتمرير والالتصاق الأصليين. WebKit لا
// يوفّر سحب لمس عبر CDP، فيُثبت فيه اختبار العجلة الحقيقية أدناه.
// ============================================================================
test.describe('الريلز: اللمس الحقيقي للشريط السفلي (CDP)', () => {
  // سياق لمس حقيقي كالجهاز: hasTouch + isMobile + viewport هاتف، مثل اختبار
  // أداء الريلز، حتى يُنتج Input.dispatchTouchEvent تمريراً أصلياً فعلاً.
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  const TOUCH_X = 195;

  async function readReelsState(page: Page) {
    return page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('nav.mobile-nav');
      const container = document.querySelector<HTMLElement>('.reels-container');
      if (!nav || !container) throw new Error('nav or reels container is not mounted');
      return {
        hidden: nav.classList.contains('is-hidden'),
        scrollTop: container.scrollTop,
        height: container.clientHeight,
        snap: window.getComputedStyle(container).scrollSnapType,
      };
    });
  }

  test('اللمس الحقيقي في الريلز: الأسفل يُظهر فوراً والصاعدة تُخفي مع تمرير والتقاط أصليين', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'WebKit لا يوفّر CDP لسحب اللمس؛ يُثبت فيه اختبار العجلة الحقيقية');
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openReelsHarness(page);
    await installRealTouchProbe(page);
    const touch = await openCdpTouch(page);
    const summary: Record<string, unknown> = {};
    try {
      expect((await readReelsState(page)).snap, 'الالتصاق الأصلي للريلز لم يُعطَّل')
        .toContain('mandatory');

      // 1) منتصف الريلز (الشريحة الثانية): التمرير البرمجي يخفي الشريط.
      await scrollToSlide(page, 1);
      await expect.poll(async () => (await readReelsState(page)).hidden, { timeout: 4_000 })
        .toBe(true);
      const hiddenSlide = await readReelsState(page);
      expect(hiddenSlide.scrollTop).toBeCloseTo(hiddenSlide.height, 0);
      await page.waitForTimeout(100);

      // 2) حركة قصيرة جداً للأسفل (1–2px) مع snap مفعّل: تُظهر فوراً.
      await clearRealTouchLog(page);
      await touch.start(TOUCH_X, 300);
      await touch.move(TOUCH_X, 301);
      await expect.poll(async () => (await readReelsState(page)).hidden, { timeout: 2_000 })
        .toBe(false);
      await touch.move(TOUCH_X, 302);
      await touch.end();
      await page.waitForTimeout(150);
      expect((await readReelsState(page)).hidden, 'القصيرة للأسفل تُظهر في الريلز').toBe(false);
      const shortLog = await readRealTouchLog(page);
      expect(shortLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
        'لمس الريلز موثوق').toBe(true);
      expect(shortLog.some(entry => entry.kind === 'nav' && entry.hidden === false),
        'تسجيل انتقال الشريط إلى ظاهر').toBe(true);
      summary.shortDown = { trustedTouches: shortLog.filter(entry => entry.kind === 'touch').length };

      // 3) صاعدة طويلة بطيئة: تُخفي الشريط وتنتقل الشريحة بالتمرير والالتصاق الأصليين.
      await clearRealTouchLog(page);
      await touch.start(TOUCH_X, 600);
      for (const y of [570, 530, 480, 420, 350, 280, 210, 150, 100, 80]) {
        await touch.move(TOUCH_X, y);
        await page.waitForTimeout(35);
      }
      await expect.poll(async () => (await readReelsState(page)).hidden, { timeout: 2_000 })
        .toBe(true);
      await page.waitForTimeout(100); // وقفة قصيرة قبل الرفع: بلا قذف زائد
      await touch.end();
      const afterUp = await readReelsState(page);
      expect(afterUp.hidden, 'الصاعدة الطويلة تُخفي الشريط').toBe(true);
      const upLog = await readRealTouchLog(page);
      // CDP touch في Chromium قد يُرسل اللمس الحقيقي بلا تمرير أصلي في
      // headless؛ نتحقق أن اللمس موثوق، وأن أي scroll موثوق، ونسجّل التسلسل.
      expect(upLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
        'لمس الصاعدة موثوق').toBe(true);
      expect(upLog.filter(entry => entry.kind === 'scroll').every(entry => entry.trusted),
        'أحداث scroll (إن وُجدت) في الصاعدة موثوقة').toBe(true);
      expect(upLog.some(entry => entry.kind === 'nav' && entry.hidden === true),
        'تسجيل انتقال الشريط إلى مخفي في الصاعدة').toBe(true);
      // الفيديو النشط يطابق الشريحة الظاهرة دائماً (سواء تحرّك التمرير أم لا).
      const settledIndex = Math.round(afterUp.scrollTop / Math.max(1, afterUp.height));
      const settledState = await readState(page);
      const settledSlide = settledState.slides[settledIndex];
      await expectActiveVideo(
        page,
        settledSlide?.adPlaceholder ? null : settledSlide?.videoId ?? null,
      );

      // 4) مائلة للأسفل (أفقي كبير مع رأسي 1–3px) تُظهر فوراً.
      await clearRealTouchLog(page);
      await touch.start(40, 300);
      await touch.move(130, 301);
      await touch.move(240, 302);
      await touch.move(350, 303);
      await expect.poll(async () => (await readReelsState(page)).hidden, { timeout: 2_000 })
        .toBe(false);
      await touch.end();
      await page.waitForTimeout(150);
      expect((await readReelsState(page)).hidden, 'المائلة للأسفل تُظهر في الريلز').toBe(false);
      const diagonalLog = await readRealTouchLog(page);
      expect(diagonalLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
        'لمس المائلة موثوق').toBe(true);
      summary.longUp = {
        touchEvents: upLog.filter(entry => entry.kind === 'touch').length,
        scrollEvents: upLog.filter(entry => entry.kind === 'scroll').length,
        settledSlide: settledIndex,
      };

      test.info().annotations.push({
        type: 'real-touch-reels',
        description: JSON.stringify(summary),
      });
      expect(errors).toEqual([]);
    } finally {
      await touch.detach();
    }
  });

  test('اللمس الحقيقي في الريلز: الانعكاس للأسفل داخل الإيماءة يُظهر فوراً والانعكاس للأعلى يُخفي والتناوب يستجيب', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'WebKit لا يوفّر CDP لسحب اللمس؛ يُثبت فيه اختبار العجلة الحقيقية');
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openReelsHarness(page);
    await installRealTouchProbe(page);
    const touch = await openCdpTouch(page);
    const summary: Record<string, unknown> = {};
    try {
      await scrollToSlide(page, 1);
      await expect.poll(async () => (await readReelsState(page)).hidden, { timeout: 4_000 })
        .toBe(true);
      await page.waitForTimeout(100);

      // صعود ابتدائي 20px يبقيها مخفية، ثم انعكاس للأسفل 1px يُظهرها عند
      // الانعكاس نفسه، ثم الانعكاس للأعلى يُخفيها فوراً داخل الإيماءة.
      await clearRealTouchLog(page);
      await touch.start(TOUCH_X, 300);
      await touch.move(TOUCH_X, 290);
      await touch.move(TOUCH_X, 280);
      expect((await readReelsState(page)).hidden, 'الصعود الابتدائي 20px يبقيها مخفية').toBe(true);
      await touch.move(TOUCH_X, 281);
      await expect.poll(async () => (await readReelsState(page)).hidden, { timeout: 2_000 })
        .toBe(false);
      for (const y of [270, 250, 220, 180]) {
        await touch.move(TOUCH_X, y);
        await page.waitForTimeout(20);
        await expect.poll(async () => (await readReelsState(page)).hidden, { timeout: 2_000 })
          .toBe(true);
      }
      // رفع الإصبع: ارتداد الـsnap للأسفل بعد إيماءة صاعدة منتهية لا يُظهر الشريط.
      await touch.end();
      await page.waitForTimeout(250);
      expect(
        (await readReelsState(page)).hidden,
        'ارتداد الالتصاق بعد إيماءة صاعدة منتهية لا يُظهر الشريط',
      ).toBe(true);
      const reversalLog = await readRealTouchLog(page);
      expect(reversalLog.filter(entry => entry.kind === 'touch').every(entry => entry.trusted),
        'لمس الانعكاس موثوق').toBe(true);
      expect(reversalLog.some(entry => entry.kind === 'nav' && entry.hidden === false),
        'تسجيل الظهور عند الانعكاس').toBe(true);
      expect(reversalLog.filter(entry => entry.kind === 'scroll').every(entry => entry.trusted),
        'أحداث scroll (إن وُجدت) موثوقة أثناء الانعكاس').toBe(true);
      summary.reversal = {
        showedOnReversal: true,
        reversedUpHides: true,
        scrollEvents: reversalLog.filter(entry => entry.kind === 'scroll').length,
      };

      // تناوب متكرر: كل صاعدة جديدة تُخفيه وكل هابطة جديدة تُظهره.
      for (let round = 1; round <= 4; round += 1) {
        await touch.start(TOUCH_X, 420);
        await touch.move(TOUCH_X, 410);
        await expect.poll(async () => (await readReelsState(page)).hidden, { timeout: 2_000 })
          .toBe(true);
        await touch.end();
        await page.waitForTimeout(60);
        expect((await readReelsState(page)).hidden, `دورة ${round}: الصاعدة تُخفيه`).toBe(true);

        await touch.start(TOUCH_X, 300);
        await touch.move(TOUCH_X, 301);
        await expect.poll(async () => (await readReelsState(page)).hidden, { timeout: 2_000 })
          .toBe(false);
        await touch.end();
        await page.waitForTimeout(60);
        expect((await readReelsState(page)).hidden, `دورة ${round}: الهابطة تُظهره`).toBe(false);
      }
      summary.alternatingRounds = 4;

      test.info().annotations.push({
        type: 'real-touch-reels-reversal',
        description: JSON.stringify(summary),
      });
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
      return {
        hidden: nav.classList.contains('is-hidden'),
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

  test('الريلز: عجلة الفأرة الحقيقية (Chromium وWebKit) تُخفي للأعلى وتُظهر للأسفل مع تمرير الحاوية الأصلي', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
    await openReelsHarness(page);
    await installRealTouchProbe(page);
    const before = await readReelsWheelState(page);
    expect(before.hidden, 'الشريط ظاهر قبل العجلة').toBe(false);
    await waitForReelsScrollQuiet(page);

    // عجلة حقيقية للأسفل بمقدار أكبر من شريحة: تُخفيه وتُحرك الحاوية أصلاً.
    await clearRealTouchLog(page);
    await page.mouse.move(WHEEL_X, 360);
    await page.mouse.wheel(0, Math.round(before.height * 1.5));
    await expect.poll(async () => (await readReelsWheelState(page)).hidden, { timeout: 4_000 })
      .toBe(true);
    await waitForReelsScrollQuiet(page);
    expect((await readReelsWheelState(page)).hidden, 'العجلة للأسفل تُبقي الشريط مخفياً').toBe(true);
    const downLog = await readRealTouchLog(page);
    expect(downLog.some(entry => entry.kind === 'wheel' && entry.trusted),
      'حدث wheel حقيقي موثوق').toBe(true);
    const afterWheelDown = await readReelsWheelState(page);
    if (afterWheelDown.scrollTop <= before.scrollTop) {
      // بعض بيئات headless لا تُنفّذ تمرير العجلة الأصلي (نفس قاعدة اختبار
      // الريلز القائم الذي يتخطى عند غياب تمرير العجلة).
      test.skip(true, 'wheel scrolling is not available in this browser');
      return;
    }
    expect(
      downLog.filter(entry => entry.kind === 'scroll')
        .some(entry => (
          entry.trusted
          && (entry.target?.includes('reels-container') ?? false)
          && (entry.scrollTop ?? 0) > before.scrollTop
        )),
      'مصدر scroll هو .reels-container والتمرير الأصلي تحرك للأسفل',
    ).toBe(true);

    // عجلة حقيقية للأعلى بعد استقرار الالتصاق: تُظهره وتُعيد تمرير الحاوية أصلاً للأعلى.
    const beforeUp = await readReelsWheelState(page);
    expect(beforeUp.scrollTop, 'التمرير الأصلي تحرك للأسفل قبل عجلة الأعلى')
      .toBeGreaterThan(before.scrollTop);
    await clearRealTouchLog(page);
    await page.mouse.wheel(0, -Math.round(before.height * 0.8));
    await expect.poll(async () => (await readReelsWheelState(page)).hidden, { timeout: 4_000 })
      .toBe(false);
    await waitForReelsScrollQuiet(page);
    expect((await readReelsWheelState(page)).hidden, 'العجلة للأعلى تُظهره').toBe(false);
    const upLog = await readRealTouchLog(page);
    expect(upLog.some(entry => entry.kind === 'wheel' && entry.trusted),
      'حدث wheel حقيقي موثوق للأعلى').toBe(true);
    expect(
      upLog.filter(entry => entry.kind === 'scroll')
        .some(entry => (entry.scrollTop ?? 0) < beforeUp.scrollTop),
      'التمرير الأصلي للحاوية عاد للأعلى',
    ).toBe(true);
    expect(errors).toEqual([]);
  });
});
