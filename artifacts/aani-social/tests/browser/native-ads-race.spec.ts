import { expect, test, type Page } from '@playwright/test';

/**
 * تكامل الإعلانين الحقيقيين (`NativeAdFrame` و`ReelAdSlide`) مع مدير Native Feed
 * وهمي ودوال حجز/تأكيد/تحرير معدودة عبر `runtime` (حقن للاختبار في المكوّنين).
 * منطق المكوّنين و`createPlacementRun` و`createNativeFeedImpressionTracker`
 * الحقيقي يعمل كما هو؛ لا شبكة ولا AdMob ولا Supabase.
 *
 * لكل موضع (`home_feed` و`reels`) ست حالات مستقلة: ترتيب impression/loaded،
 * فشل التحميل، انتهاء مهلة الرسم، الإغلاق أثناء التحميل، والإغلاق بعد ظهور
 * موثّق. ولكل حالة تُفحص أعداد `reserve` و`confirm` و`cancel` (تحرير الحجز)
 * و`reload` و`detach` و`release` (مرجع المدير) و`onResult` بدقة.
 *
 * الاختبارات لا تمرّ إن لم تُرفق الشريحة فعلاً (`openAdsHarness` ينتظر مهلة قصيرة
 * مع تشخيص كامل) ولا إن لم تُستدعَ callbacks المحفوظة فعلاً بعد الإغلاق/الإلغاء.
 */

const PLACEMENTS = ['home_feed', 'reels'] as const;
type Placement = (typeof PLACEMENTS)[number];
type AdEvent = 'impression' | 'loaded' | 'failed' | 'paid';

const READY_TIMEOUT_MS = 5_000;
const AD_RENDER_TIMEOUT_WAIT_MS = 3_400;

/** تشخيص الفشل: نص الخطأ في الصفحة + الحالة الكاملة للـharness. */
async function readFailure(page: Page): Promise<string> {
  return page.evaluate(() => {
    const h = (window as unknown as { __adsHarness?: { diagnostics?: () => unknown } }).__adsHarness;
    const errorText = document.querySelector('[data-testid="harness-error"]')?.textContent ?? null;
    return JSON.stringify({ errorText, diagnostics: h?.diagnostics?.() ?? null }, null, 2);
  });
}

/**
 * يفتح الصفحة وينتظر إرفاق شريحة الموضع فعلاً من المكوّن الحقيقي (أو فشلاً
 * تشخيصياً واضحاً) بمهلة قصيرة. وجود slot لا يُنشأ إلا داخل `manager.attach`
 * الذي يستدعيه المكوّن نفسه؛ ولا انتظار 60 ثانية بلا سبب.
 */
async function openAdsHarness(
  page: Page,
  placement: Placement,
  options: { layout?: 'shell'; gap?: number } = {},
): Promise<void> {
  const params = new URLSearchParams({ placement });
  if (options.layout) params.set('layout', options.layout);
  if (options.gap) params.set('gap', String(options.gap));
  const query = params.toString();
  await page.goto(`/native-ads-test.html?${query}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-testid="ads-harness-ready"]')).toBeVisible();
  let outcome: 'ready' | 'error' | 'timeout' = 'timeout';
  try {
    await page.waitForFunction((p) => {
      const h = (window as unknown as {
        __adsHarness?: { slots: Record<string, unknown>; errors: string[] };
      }).__adsHarness;
      if (!h) return false;
      if (h.errors.length > 0) return true;
      const prefix = `aani-${p}`;
      return Object.keys(h.slots).some((key) => key.startsWith(prefix));
    }, placement, { timeout: READY_TIMEOUT_MS, polling: 50 });
    outcome = await page.evaluate((p) => {
      const h = (window as unknown as {
        __adsHarness?: { slots: Record<string, unknown>; errors: string[] };
      }).__adsHarness;
      if (!h || h.errors.length > 0) return 'error';
      const prefix = `aani-${p}`;
      return Object.keys(h.slots).some((key) => key.startsWith(prefix)) ? 'ready' : 'timeout';
    }, placement) as 'ready' | 'error' | 'timeout';
  } catch {
    outcome = 'timeout';
  }
  if (outcome !== 'ready') {
    throw new Error(`harness ${placement}: ${outcome}\n${await readFailure(page)}`);
  }
  await expect(page.locator('[data-testid="harness-error"]')).toHaveCount(0);
}

async function fire(
  page: Page,
  placement: Placement,
  event: AdEvent,
  arg?: string,
): Promise<void> {
  const delivered = await page.evaluate(([p, ev, a]) => {
    const h = (window as unknown as {
      __adsHarness: { fire: (pl: Placement, e: AdEvent, x?: string) => boolean };
    }).__adsHarness;
    return h.fire(p as Placement, ev as AdEvent, a as string | undefined);
  }, [placement, event, arg] as const);
  // callbacks حقيقية سلّمها المكوّن للمدير وما زالت محفوظة بعد detach/cancel:
  // الاختبار لا يمر إن لم تُستدعَ فعلاً (handlers مفقودة أو الحدث بلا معالج).
  expect(delivered, `callback حقيقية مُسلَّمة (${placement}/${event})`).toBe(true);
  const recorded = await page.evaluate(([p, ev]) => {
    const h = (window as unknown as {
      __adsHarness: {
        fired: Array<{ placement: string; event: string; delivered: boolean; slotKey: string }>;
      };
    }).__adsHarness;
    const entry = [...h.fired].reverse().find((item) => item.placement === p && item.event === ev);
    return entry ?? null;
  }, [placement, event] as const);
  expect(recorded?.delivered, `نداء مُسجَّل فعلاً (${placement}/${event})`).toBe(true);
  expect(recorded?.slotKey.startsWith(`aani-${placement}`), 'handler من شريحة الموضع نفسه').toBe(true);
}

interface Snapshot {
  reserve: number;
  confirm: number;
  cancel: number;
  reload: number;
  detach: number;
  release: number;
  acquire: number;
  results: Record<string, { kind: string; reason?: string }>;
  resultCalls: Record<string, number>;
  slots: string[];
  fired: Array<{ slotKey: string; event: string; delivered: boolean }>;
}

async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const h = (window as unknown as {
      __adsHarness: {
        reserveCalls: unknown[];
        confirmCalls: number;
        cancelCalls: number;
        reloadCalls: number;
        detachCalls: number;
        releaseCalls: number;
        acquireCalls: number;
        results: Record<string, { kind: string; reason?: string }>;
        resultCalls: Partial<Record<string, number>>;
        slots: Record<string, unknown>;
        fired: Array<{ slotKey: string; event: string; delivered: boolean }>;
      };
    }).__adsHarness;
    return {
      reserve: h.reserveCalls.length,
      confirm: h.confirmCalls,
      cancel: h.cancelCalls,
      reload: h.reloadCalls,
      detach: h.detachCalls,
      release: h.releaseCalls,
      acquire: h.acquireCalls,
      results: { ...h.results },
      resultCalls: { ...h.resultCalls } as Record<string, number>,
      slots: Object.keys(h.slots),
      fired: h.fired.map((item) => ({
        slotKey: item.slotKey,
        event: item.event,
        delivered: item.delivered,
      })),
    };
  });
}

const adOuter = (page: Page, placement: Placement) =>
  page.locator(`[data-ad-placement="${placement}"]`);

async function adState(page: Page, placement: Placement): Promise<string | null> {
  const outer = adOuter(page, placement);
  if ((await outer.count()) === 0) return null;
  return outer.first().getAttribute('data-ad-state');
}

for (const placement of PLACEMENTS) {
  test.describe(`إعلان ${placement} الحقيقي — ترتيب الأحداث والحجز`, () => {
    test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

    test('1) impression قبل loaded: يُحفظ ولا يُظهر ولا يؤكد قبل التحميل ثم تأكيد واحد', async ({ page }) => {
      await openAdsHarness(page, placement);
      await fire(page, placement, 'impression');
      // يبقى loading قبل نجاح التحميل: لا بطاقة ولا «إعلان/ممول» بعد.
      await expect.poll(() => adState(page, placement)).toBe('loading');
      await expect(page.locator('[data-ad-placement]').getByText('إعلان')).toHaveCount(0);
      let snap = await snapshot(page);
      expect(snap.slots.length, 'شريحة واحدة مرفقة').toBe(1);
      expect(snap.slots.every((key) => key.startsWith(`aani-${placement}`)), 'شريحة الموضع وحده').toBe(true);
      expect(snap.reserve, 'حجز واحد').toBe(1);
      expect(snap.acquire, 'حصول مدير مرة واحدة').toBe(1);
      expect(snap.reload, 'بدء تحميل واحد').toBe(1);
      expect(snap.confirm, 'لا تأكيد قبل نجاح التحميل').toBe(0);
      expect(snap.cancel, 'لا تحرير قبل نهاية الدورة').toBe(0);
      expect(snap.detach, 'لا فصل قبل نهاية الدورة').toBe(0);
      expect(snap.release, 'لا تحرير مرجع المدير قبل نهاية الدورة').toBe(0);
      expect(snap.resultCalls[placement] ?? 0, 'لا إبلاغ نتيجة قبل الظهور').toBe(0);

      await fire(page, placement, 'loaded');
      await expect.poll(() => adState(page, placement)).toBe('shown');
      await expect(page.locator('[data-ad-placement]').getByText('إعلان')).toHaveCount(1);
      snap = await snapshot(page);
      expect(snap.confirm, 'تأكيد واحد عند أول ظهور موثّق بعد التحميل').toBe(1);
      expect(snap.reserve, 'لا حجز إضافي').toBe(1);
      expect(snap.cancel, 'لا تحرير بعد الظهور').toBe(0);
      expect(snap.detach, 'لا فصل بعد الظهور').toBe(0);
      expect(snap.release, 'لا تحرير مرجع المدير بعد الظهور').toBe(0);

      // impression مكرر: لا تأكيد ثانٍ ولا حجز ثانٍ.
      await fire(page, placement, 'impression');
      snap = await snapshot(page);
      expect(snap.confirm, 'التأكيد مرة واحدة فقط').toBe(1);
      expect(snap.reserve).toBe(1);
      expect(await adState(page, placement), 'يبقى ظاهراً').toBe('shown');
    });

    test('2) loaded قبل impression: لا ظهور ولا تأكيد حتى الظهور الموثّق ثم تأكيد واحد', async ({ page }) => {
      await openAdsHarness(page, placement);
      await fire(page, placement, 'loaded');
      // loading حتى الظهور الموثّق: لا بطاقة ولا تأكيد بمجرد نجاح التحميل.
      await expect.poll(() => adState(page, placement)).toBe('loading');
      await expect(page.locator('[data-ad-placement]').getByText('إعلان')).toHaveCount(0);
      let snap = await snapshot(page);
      expect(snap.reserve, 'حجز واحد').toBe(1);
      expect(snap.acquire).toBe(1);
      expect(snap.reload).toBe(1);
      expect(snap.confirm, 'لا تأكيد قبل الظهور الموثّق').toBe(0);
      expect(snap.cancel).toBe(0);
      expect(snap.detach).toBe(0);
      expect(snap.release).toBe(0);

      await fire(page, placement, 'impression');
      await expect.poll(() => adState(page, placement)).toBe('shown');
      snap = await snapshot(page);
      expect(snap.confirm, 'تأكيد واحد عند الظهور الموثّق').toBe(1);
      expect(snap.reserve).toBe(1);
      expect(snap.cancel).toBe(0);
      expect(snap.detach).toBe(0);
      expect(snap.release).toBe(0);

      // بعد انقضاء نافذة الرسم لا يعود loading ولا تُسحب البطاقة.
      await page.waitForTimeout(AD_RENDER_TIMEOUT_WAIT_MS);
      expect(await adState(page, placement), 'لا يعود loading بعد ظهور موثّق').toBe('shown');
      snap = await snapshot(page);
      expect(snap.confirm, 'لا تأكيد إضافي بالمؤقّت').toBe(1);
      expect(snap.cancel, 'لا تحرير بعد ظهور موثّق').toBe(0);
    });

    test('3) فشل التحميل: لا ظهور ولا تأكيد وتحرير الموارد مرة واحدة ولا مساحة فارغة', async ({ page }) => {
      await openAdsHarness(page, placement);
      await fire(page, placement, 'failed');
      // لا مساحة إعلان فارغة بعد الفشل.
      await expect.poll(() => adOuter(page, placement).count()).toBe(0);
      await expect.poll(async () => (await snapshot(page)).detach).toBe(1);
      const snap = await snapshot(page);
      expect(snap.reserve, 'حجز واحد').toBe(1);
      expect(snap.acquire, 'حصول مدير مرة واحدة').toBe(1);
      expect(snap.reload, 'بدء تحميل واحد').toBe(1);
      expect(snap.confirm, 'لا تأكيد عند الفشل').toBe(0);
      expect(snap.cancel, 'تحرير الحجز مرة واحدة').toBe(1);
      expect(snap.detach, 'فصل المدير مرة واحدة').toBe(1);
      expect(snap.release, 'تحرير مرجع المدير مرة واحدة').toBe(1);
      expect(snap.slots, 'لا شريحة معلّقة').toEqual([]);
      expect(snap.results[placement]?.kind, 'نتيجة none').toBe('none');
      expect(snap.resultCalls[placement], 'إبلاغ النتيجة مرة واحدة').toBe(1);
      expect(await page.locator('[data-ad-placement]').count(), 'لا مساحة إعلان فارغة').toBe(0);
    });

    test('4) انتهاء مهلة الرسم: لا ظهور بلا ظهور موثّق وتُحرَّر الموارد ولا ظهور متأخر', async ({ page }) => {
      await openAdsHarness(page, placement);
      await fire(page, placement, 'loaded');
      await expect.poll(() => adState(page, placement)).toBe('loading');
      await expect.poll(() => adOuter(page, placement).count(), { timeout: 6_000 }).toBe(0);
      await expect.poll(async () => (await snapshot(page)).detach).toBe(1);
      let snap = await snapshot(page);
      expect(snap.confirm, 'لا تأكيد بلا ظهور موثّق').toBe(0);
      expect(snap.cancel, 'تحرير الحجز عند المهلة').toBe(1);
      expect(snap.detach, 'فصل المدير عند المهلة').toBe(1);
      expect(snap.release, 'تحرير مرجع المدير عند المهلة').toBe(1);
      expect(snap.results[placement]?.kind, 'نتيجة none').toBe('none');
      expect(snap.resultCalls[placement], 'إبلاغ النتيجة مرة واحدة').toBe(1);

      // ظهور متأخر بعد انتهاء الدورة: تُستدعى callbacks المحفوظة فعلاً ولا أثر لها.
      const before = snap;
      await fire(page, placement, 'impression');
      await fire(page, placement, 'loaded');
      await page.waitForTimeout(150);
      snap = await snapshot(page);
      expect(await page.locator('[data-ad-placement]').count(), 'لا تعود البطاقة بعد انتهاء الدورة').toBe(0);
      expect(snap.confirm, 'لا تأكيد بعد انتهاء الدورة').toBe(0);
      expect(snap.reserve, 'لا حجز جديد').toBe(1);
      expect(snap.cancel, 'لا تحرير ثانٍ').toBe(1);
      expect(snap.results, 'لا نتيجة جديدة بعد انتهاء الدورة').toEqual(before.results);
      expect(snap.resultCalls, 'لا إبلاغ جديد بعد انتهاء الدورة').toEqual(before.resultCalls);
    });

    test('5) الإغلاق أثناء التحميل: callbacks المحفوظة تُستدعى ولا أثر لها وتُفرَّغ الموارد', async ({ page }) => {
      await openAdsHarness(page, placement);
      await page.evaluate(() => {
        (window as unknown as { __adsHarness: { unmount: () => void } }).__adsHarness.unmount();
      });
      await expect.poll(() => adOuter(page, placement).count()).toBe(0);
      let snap = await snapshot(page);
      expect(snap.reserve, 'حجز واحد بدأ').toBe(1);
      expect(snap.confirm, 'لا تأكيد قبل الإغلاق').toBe(0);
      expect(snap.cancel, 'الإغلاق لا يُحرِّر حجزاً قبل نهاية العملية الأصلية').toBe(0);
      expect(snap.detach, 'لا فصل قبل نهاية العملية الأصلية').toBe(0);
      expect(snap.release, 'لا تحرير مدير قبل نهاية العملية الأصلية').toBe(0);
      expect(snap.results[placement], 'لا نتيجة قبل نهاية التحميل').toBeUndefined();

      // نهاية العملية الأصلية بعد الإغلاق: تُحسم وتُفرَّغ الموارد مرة واحدة.
      await fire(page, placement, 'loaded');
      await fire(page, placement, 'impression');
      await fire(page, placement, 'failed');
      await expect.poll(async () => (await snapshot(page)).detach).toBe(1);
      await page.waitForTimeout(150);
      const after = await snapshot(page);
      expect(after.confirm, 'لا تأكيد بعد الإغلاق').toBe(0);
      expect(after.reserve, 'لا حجز جديد بعد الإغلاق').toBe(1);
      expect(after.acquire, 'لا مدير جديد بعد الإغلاق').toBe(1);
      expect(after.cancel, 'تحرير الحجز مرة واحدة').toBe(1);
      expect(after.detach, 'فصل المدير مرة واحدة').toBe(1);
      expect(after.release, 'تحرير مرجع المدير مرة واحدة').toBe(1);
      expect(after.slots, 'لا شريحة معلّقة').toEqual([]);
      expect(after.results, 'لا نتيجة جديدة بعد الإغلاق').toEqual(snap.results);
      expect(after.resultCalls, 'لا إبلاغ جديد بعد الإغلاق').toEqual(snap.resultCalls);
      expect(await page.locator('[data-ad-placement]').count(), 'لا واجهة إعلان بعد الإغلاق').toBe(0);
      // callbacks المتأخرة الثلاثة استُدعيت فعلاً بعد الإلغاء (مُسجَّلة في fired).
      for (const event of ['loaded', 'impression', 'failed'] as const) {
        const entry = [...after.fired].reverse().find((item) => item.event === event);
        expect(entry?.delivered, `callback ${event} بعد الإغلاق استُدعي فعلاً`).toBe(true);
        expect(entry?.slotKey.startsWith(`aani-${placement}`), `callback ${event} لشريحة الموضع`).toBe(true);
      }
    });

    test('6) الإغلاق بعد ظهور موثّق: التأكيد الصحيح يبقى ولا تكرار ولا إبلاغ بعد الإغلاق', async ({ page }) => {
      await openAdsHarness(page, placement);
      await fire(page, placement, 'loaded');
      await fire(page, placement, 'impression');
      await expect.poll(() => adState(page, placement)).toBe('shown');
      const shown = await snapshot(page);
      expect(shown.confirm, 'تأكيد واحد قبل الإغلاق').toBe(1);
      expect(shown.cancel, 'لا تحرير بعد التأكيد').toBe(0);
      expect(shown.detach, 'لا فصل قبل الإغلاق').toBe(0);
      expect(shown.release, 'لا تحرير مدير قبل الإغلاق').toBe(0);

      await page.evaluate(() => {
        (window as unknown as { __adsHarness: { unmount: () => void } }).__adsHarness.unmount();
      });
      // الفصل وتحرير مرجع المدير عند الإغلاق، بلا تحرير للحجز المؤكَّد.
      await expect.poll(() => adOuter(page, placement).count()).toBe(0);
      await expect.poll(async () => (await snapshot(page)).detach).toBe(1);
      let after = await snapshot(page);
      expect(after.confirm, 'لا تأكيد ثانٍ عند الإغلاق').toBe(1);
      expect(after.cancel, 'لا تحرير لحجز مؤكَّد').toBe(0);
      expect(after.detach, 'فصل المدير مرة واحدة عند الإغلاق').toBe(1);
      expect(after.release, 'تحرير مرجع المدير مرة واحدة عند الإغلاق').toBe(1);
      expect(after.slots, 'لا شريحة معلّقة').toEqual([]);

      // callbacks متأخرة بعد الإغلاق: تُستدعى المحفوظة فعلاً ولا تغيّر شيئاً.
      const beforeLate = after;
      await fire(page, placement, 'impression');
      await fire(page, placement, 'loaded');
      await fire(page, placement, 'failed');
      await page.waitForTimeout(150);
      after = await snapshot(page);
      expect(after.confirm, 'لا تأكيد ثانٍ بعد الإغلاق').toBe(1);
      expect(after.cancel, 'لا تحرير بعد الإغلاق').toBe(0);
      expect(after.detach, 'لا فصل ثانٍ').toBe(1);
      expect(after.release, 'لا تحرير مدير ثانٍ').toBe(1);
      expect(after.results, 'لا تغيير في النتيجة بعد الإغلاق').toEqual(beforeLate.results);
      expect(after.resultCalls, 'لا إبلاغ جديد بعد الإغلاق').toEqual(beforeLate.resultCalls);
      expect(after.results[placement]?.kind === 'none', 'لا نتيجة سحب بعد ظهور موثّق').toBe(false);
      expect(await page.locator('[data-ad-placement]').count(), 'لا واجهة بعد الإغلاق').toBe(0);
      for (const event of ['impression', 'loaded', 'failed'] as const) {
        const entry = [...after.fired].reverse().find((item) => item.event === event);
        expect(entry?.delivered, `callback ${event} بعد الإغلاق استُدعي فعلاً`).toBe(true);
      }
    });
  });
}

/**
 * محاكاة جزئية لخوارزمية `measureNativeAdSlot` و`measurePlacement` من مصدر
 * الإضافة المثبت `@capacitor-community/admob@8.5.1`:
 * - `clipsDescendants` يفحص overflow/overflowX/overflowY.
 * - `nativeAdAncestors` يمشي assignedSlot/parentElement/ShadowRoot.host.
 * - `measureNativeAdSlot` يقصّ على نافذة العرض ثم على كل سلف يقصّ أبناءه.
 * - `measurePlacement` يضرب clipRect في `visibleArea` و`isSupportedSize`
 *   يفحص أبعاد `rect` (144×300 Medium و120×120 Small).
 * هذه محاكاة DOM/CSS فقط في المتصفح؛ لا تُثبت أن Android استدعى SDK AdMob
 * الأصلي ولا أن NativeAdView ظهر فعلاً على الجهاز.
 */
async function measurePlacementGeometry(
  page: Page,
  selector: string,
  minimum: { width: number; height: number },
) {
  return page.evaluate(([sel, min]) => {
    const element = document.querySelector(sel as string) as HTMLElement | null;
    if (!element) return { found: false } as const;
    const domRect = element.getBoundingClientRect();
    const rect = { x: domRect.left, y: domRect.top, width: domRect.width, height: domRect.height };
    const intersect = (
      left: { x: number; y: number; width: number; height: number },
      right: { x: number; y: number; width: number; height: number },
    ) => {
      const x = Math.max(left.x, right.x);
      const y = Math.max(left.y, right.y);
      const maxX = Math.min(left.x + left.width, right.x + right.width);
      const maxY = Math.min(left.y + left.height, right.y + right.height);
      return { x, y, width: Math.max(0, maxX - x), height: Math.max(0, maxY - y) };
    };
    const clipsDescendants = (node: Element) => {
      const computed = window.getComputedStyle(node);
      return [computed.overflow, computed.overflowX, computed.overflowY].some((value) => (
        ['auto', 'hidden', 'scroll', 'clip'].includes(value)
      ));
    };
    const toNativeRect = (node: Element) => {
      const bounds = node.getBoundingClientRect();
      return { x: bounds.left, y: bounds.top, width: bounds.width, height: bounds.height };
    };
    const measure = (node: Element) => {
      const nodeStyle = window.getComputedStyle(node);
      const bounds = node.getBoundingClientRect();
      // مصدر الإضافة يفحص visibility === 'hidden' مع getUnprojectedVisibility;
      // العناصر هنا visibility=visible، والباقي مطابق حرفياً لمصدر 8.5.1.
      if (
        !node.isConnected
        || nodeStyle.display === 'none'
        || Number.parseFloat(nodeStyle.opacity || '1') === 0
        || bounds.width <= 0
        || bounds.height <= 0
      ) return undefined;
      let clipRect = {
        x: window.visualViewport?.offsetLeft ?? 0,
        y: window.visualViewport?.offsetTop ?? 0,
        width: window.visualViewport?.width ?? window.innerWidth,
        height: window.visualViewport?.height ?? window.innerHeight,
      };
      // nativeAdAncestors: assignedSlot ثم parentElement ثم ShadowRoot.host.
      let current: Element | null = node;
      const ancestors: Element[] = [];
      while (current) {
        const root = current.getRootNode();
        const next = (current as HTMLElement).assignedSlot
          ?? current.parentElement
          ?? (root instanceof ShadowRoot ? root.host : null);
        if (!next) break;
        ancestors.push(next);
        current = next;
      }
      for (const ancestor of ancestors) {
        if (clipsDescendants(ancestor)) clipRect = intersect(clipRect, toNativeRect(ancestor));
      }
      clipRect = intersect(toNativeRect(node), clipRect);
      if (clipRect.width <= 0 || clipRect.height <= 0) return undefined;
      return { rect: toNativeRect(node), clipRect };
    };
    const measured = measure(element);
    // visibleArea هنا من `clipToViewport` في `ReelAdSlide`: يستخدم innerWidth/innerHeight.
    const visibleArea = (() => {
      const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));
      const areaWidth = Math.trunc(window.innerWidth);
      const areaHeight = Math.trunc(window.innerHeight);
      const left = clamp(Math.trunc(rect.x), areaWidth);
      const top = clamp(Math.trunc(rect.y), areaHeight);
      const right = clamp(Math.trunc(rect.x + rect.width), areaWidth);
      const bottom = clamp(Math.trunc(rect.y + rect.height), areaHeight);
      return { x: left, y: top, width: right - left, height: bottom - top };
    })();
    let clipRect = measured?.clipRect ?? null;
    if (clipRect) {
      const clipped = intersect(clipRect, visibleArea);
      clipRect = clipped.width > 0 && clipped.height > 0 ? clipped : null;
    }
    // جزء الهندسة فقط من `visible`: أبعاد rect المدعومة + clipRect بعد visibleArea.
    // (شرط الإضافة أيضاً: status='loaded' و!paused و!layoutInvalidated و!document.hidden.)
    const geometryValid = Boolean(
      measured
      && measured.rect.width >= min.width
      && measured.rect.height >= min.height
      && clipRect
      && clipRect.width > 0
      && clipRect.height > 0,
    );
    const main = document.querySelector('.main-content') as HTMLElement | null;
    let withoutReelsFix: ReturnType<typeof measure> = undefined;
    if (main) {
      const previous = main.style.overflowX;
      // السلوك قبل الإصلاح: `.main-content` بـ`overflow-x: clip` وارتفاع صفري.
      main.style.overflowX = 'clip';
      withoutReelsFix = measure(element);
      main.style.overflowX = previous;
    }
    return {
      found: true,
      opacity: window.getComputedStyle(element).opacity,
      rect,
      measured,
      visibleArea,
      clipRect,
      geometryValid,
      withoutReelsFix,
      main: main
        ? {
          height: main.getBoundingClientRect().height,
          overflowX: window.getComputedStyle(main).overflowX,
        }
        : null,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    } as const;
  }, [selector, minimum] as const);
}

/**
 * ينتظر استقرار التخطيط (WebKit قد يقيس 0 بينما التنسيق/الحركة لم يستقرّا)
 * ثم يعيد آخر قياس هندسي؛ الشرط هو geometryValid نفسه لا انتظار زمني ثابت.
 */
async function waitForPlacementGeometry(
  page: Page,
  selector: string,
  minimum: { width: number; height: number },
) {
  let last = await measurePlacementGeometry(page, selector, minimum);
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (last.found && last.geometryValid) return last;
    await page.waitForTimeout(100);
    last = await measurePlacementGeometry(page, selector, minimum);
  }
  return last;
}

test.describe('هندسة الإعلانات وقائمة النشر الحقيقية على DOM', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

  test('قائمة النشر: المغلقة لا تُعدّ نافذة مفتوحة، والمفتوحة تُعدّ', async ({ page }) => {
    await page.goto('/native-ads-test.html?overlay=publish-closed', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="ads-harness-ready"]')).toBeVisible();
    const closed = await page.evaluate(() => (
      window as unknown as {
        __adsOverlayProbe: () => {
          open: boolean;
          dialog: { ariaModal: string | null; ariaHidden: string | null } | null;
        };
      }
    ).__adsOverlayProbe());
    expect(closed.dialog, 'عنصر role=dialog موجود').not.toBeNull();
    expect(closed.dialog?.ariaModal, 'aria-modal=false وهي مغلقة').toBe('false');
    expect(closed.dialog?.ariaHidden, 'aria-hidden=true على النافذة نفسها').toBe('true');
    expect(closed.open, 'القائمة المغلقة كُشفت كتغطية مفتوحة').toBe(false);

    await page.goto('/native-ads-test.html?overlay=publish-open', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="ads-harness-ready"]')).toBeVisible();
    const open = await page.evaluate(() => (
      window as unknown as {
        __adsOverlayProbe: () => {
          open: boolean;
          dialog: { ariaModal: string | null; ariaHidden: string | null } | null;
        };
      }
    ).__adsOverlayProbe());
    expect(open.dialog?.ariaModal, 'aria-modal=true وهي مفتوحة').toBe('true');
    expect(open.dialog?.ariaHidden, 'aria-hidden=false على النافذة نفسها').toBe('false');
    expect(open.open, 'القائمة المفتوحة لم تُكتشف').toBe(true);
  });

  test('home_feed: أول إعلان يُجهَّز فوراً قبل القرب من نافذة العرض', async ({ page }) => {
    // الفاصل 2600px يتجاوز مدى الشاشة التكيّفي في السكون (844px + 844px):
    // لا يبدأ التجهيز إلا بفورية أول موضع، لا بانتظار مسافة 600px ثابتة.
    await openAdsHarness(page, 'home_feed', { gap: 2_600 });
    await expect(page.locator('[data-ad-container="home_feed"]')).toHaveCount(1);
    const snap = await snapshot(page);
    expect(snap.reserve, 'أول إعلان لم يحجز قبل القرب').toBe(1);
    expect(snap.acquire, 'أول إعلان لم يحصل مديره قبل القرب').toBe(1);
    expect(snap.reload, 'أول إعلان لم يبدأ تحميله قبل القرب').toBe(1);
    expect(snap.confirm, 'تأكيد ظهور قبل الحدث الموثّق').toBe(0);
    expect(await adState(page, 'home_feed'), 'البطاقة ظهرت قبل الظهور الموثّق').toBe('loading');
  });

  test('home_feed (Medium): القياس والقصّ والمنطقة صالحة هندسياً بعد الظهور', async ({ page }) => {
    await openAdsHarness(page, 'home_feed');
    const before = await waitForPlacementGeometry(
      page,
      '[data-ad-container="home_feed"]',
      { width: 144, height: 300 },
    );
    expect(before.found).toBe(true);
    if (!before.found) return;
    expect(before.measured, 'قياس Medium قبل التحميل مفقود').not.toBeNull();
    expect(before.measured?.rect.width ?? 0).toBeGreaterThanOrEqual(144);
    expect(before.measured?.rect.height ?? 0).toBeGreaterThanOrEqual(300);
    expect(before.clipRect?.width ?? 0).toBeGreaterThan(0);
    expect(before.clipRect?.height ?? 0).toBeGreaterThan(0);
    expect(before.visibleArea.width).toBeGreaterThanOrEqual(144);
    expect(before.visibleArea.height).toBeGreaterThanOrEqual(300);
    expect(before.geometryValid, 'الهندسة غير صالحة لـMedium home_feed').toBe(true);

    await fire(page, 'home_feed', 'loaded');
    // nativeAdLoaded وحده ليس ظهوراً بصرياً: الحالة loading ولا علامة «إعلان».
    await expect.poll(() => adState(page, 'home_feed')).toBe('loading');
    await expect(page.locator('[data-ad-placement]').getByText('إعلان')).toHaveCount(0);
    await fire(page, 'home_feed', 'impression');
    await expect.poll(() => adState(page, 'home_feed')).toBe('shown');
    await expect(page.locator('[data-ad-placement]').getByText('إعلان')).toHaveCount(1);
    // انتظار انتهاء حركة fade-up (350ms) قبل قياس التخطيط المستقر.
    await page.waitForTimeout(450);

    const after = await waitForPlacementGeometry(
      page,
      '[data-ad-container="home_feed"]',
      { width: 144, height: 300 },
    );
    expect(after.found).toBe(true);
    if (!after.found) return;
    expect(after.measured?.rect.width ?? 0).toBeGreaterThanOrEqual(144);
    expect(after.measured?.rect.height ?? 0).toBeGreaterThanOrEqual(300);
    expect(after.clipRect?.width ?? 0).toBeGreaterThan(0);
    expect(after.clipRect?.height ?? 0).toBeGreaterThan(0);
    expect(after.geometryValid, 'الهندسة غير صالحة بعد الظهور لـMedium home_feed').toBe(true);
    // الخانة لا تقفز عند إضافة الرأس بعد التحميل: نفس المستطيل قبل الظهور وبعده.
    expect(Math.abs((after.rect.x ?? 0) - (before.rect.x ?? 0)), 'قفزة أفقية عند الظهور').toBeLessThanOrEqual(0.5);
    expect(Math.abs((after.rect.y ?? 0) - (before.rect.y ?? 0)), 'قفزة رأسية عند الظهور').toBeLessThanOrEqual(0.5);
    expect(Math.abs((after.rect.width ?? 0) - (before.rect.width ?? 0)), 'تغيّر عرض الخانة').toBeLessThanOrEqual(0.5);
    expect(Math.abs((after.rect.height ?? 0) - (before.rect.height ?? 0)), 'تغيّر ارتفاع الخانة').toBeLessThanOrEqual(0.5);
    const snap = await snapshot(page);
    expect(snap.confirm, 'تأكيد واحد بعد الظهور').toBe(1);
  });

  test('reels (Medium) داخل Shell: لا قصّ صفري من .main-content والهندسة صالحة', async ({ page }) => {
    await openAdsHarness(page, 'reels', { layout: 'shell' });
    const geometry = await waitForPlacementGeometry(
      page,
      '[data-ad-container="reels"]',
      { width: 144, height: 300 },
    );
    expect(geometry.found).toBe(true);
    if (!geometry.found) return;
    // اختبار الإصلاح: .main-content لم يعد يقصّ أبناءه الثابتين أفقياً.
    expect(geometry.main?.overflowX, 'main-content ما زال overflow-x: clip').toBe('visible');
    expect(geometry.main?.height, 'main-content بلا ابن في التدفق (ارتفاع 0)').toBe(0);
    expect(geometry.measured, 'قياس Reels مفقود (clipRect صفري)').not.toBeNull();
    expect(geometry.measured?.rect.width ?? 0).toBeGreaterThanOrEqual(144);
    expect(geometry.measured?.rect.height ?? 0).toBeGreaterThanOrEqual(300);
    expect(geometry.measured?.clipRect.width ?? 0).toBeGreaterThanOrEqual(geometry.measured?.rect.width ?? 0);
    expect(geometry.measured?.clipRect.height ?? 0).toBeGreaterThanOrEqual(300);
    expect(geometry.visibleArea.width).toBeGreaterThanOrEqual(144);
    expect(geometry.visibleArea.height).toBeGreaterThanOrEqual(300);
    expect(geometry.geometryValid, 'الهندسة غير صالحة لـMedium reels').toBe(true);
    // الدليل المضاد: بسلوك ما قبل الإصلاح (overflow-x: clip) يعود القياس undefined.
    expect(geometry.withoutReelsFix, 'لم يُثبت أن overflow-x: clip يُصفّر القصّ').toBeUndefined();

    await fire(page, 'reels', 'loaded');
    await expect.poll(() => adState(page, 'reels')).toBe('loading');
    await expect(page.locator('[data-ad-placement]').getByText('إعلان')).toHaveCount(0);
    await fire(page, 'reels', 'impression');
    await expect.poll(() => adState(page, 'reels')).toBe('shown');
    await expect(page.locator('[data-ad-placement]').getByText('إعلان')).toHaveCount(1);
    await page.waitForTimeout(450);
    const shownGeometry = await waitForPlacementGeometry(
      page,
      '[data-ad-container="reels"]',
      { width: 144, height: 300 },
    );
    expect(shownGeometry.found).toBe(true);
    if (!shownGeometry.found) return;
    expect(shownGeometry.geometryValid, 'الهندسة غير صالحة بعد الظهور لـMedium reels').toBe(true);
    expect(shownGeometry.measured?.clipRect.height ?? 0).toBeGreaterThanOrEqual(300);
  });

  test('popularity_sheet (Small): حاوية 120px تُقاس بلا قصّ صفري وهندستها صالحة', async ({ page }) => {
    await page.goto('/native-ads-test.html?placement=home_feed', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="ads-harness-ready"]')).toBeVisible();
    // نفس بنية PopularityAdBanner وclasses الحقيقية داخل لوحة الشعبية.
    await page.evaluate(() => {
      const host = document.createElement('div');
      // خارج flex في body: العنصر المضيف لا ينضغط إلى عرض صفري في WebKit.
      host.style.cssText = 'position:fixed;left:0;top:0;width:390px;height:844px;z-index:9999;pointer-events:none;';
      host.innerHTML = `
        <div class="popularity-sheet-panel fixed left-0 right-0 bottom-0 z-[2010] h-[90dvh] max-h-[90dvh] rounded-t-[24px] bg-[#121214] overflow-hidden flex flex-col shadow-2xl" style="width:390px;height:90dvh">
          <div class="ad-popularity-loading flex shrink-0 items-stretch gap-2 px-3 py-1" data-ad-placement="popularity_sheet" data-ad-state="loading" aria-hidden="true">
            <div data-ad-container="popularity_sheet" class="min-w-0 flex-1 overflow-hidden rounded-xl" style="height:120px"></div>
          </div>
        </div>
      `;
      document.body.appendChild(host);
    });
    const geometry = await waitForPlacementGeometry(
      page,
      '[data-ad-container="popularity_sheet"]',
      { width: 120, height: 120 },
    );
    expect(geometry.found).toBe(true);
    if (!geometry.found) return;
    // opacity: 0 على الأصل لا تمنع القياس (العنصر الداخلي opacity=1).
    expect(geometry.opacity).toBe('1');
    expect(geometry.measured, 'قياس Small مفقود').not.toBeNull();
    expect(geometry.measured?.rect.width ?? 0).toBeGreaterThanOrEqual(120);
    expect(geometry.measured?.rect.height ?? 0).toBeGreaterThanOrEqual(120);
    // الإضافة تشترط في isSupportedSize أبعاد rect وحدها، وتشترط clipRect > 0؛
    // قصّ visibleArea يقرّب الإحداثيات فقد ينقص الارتفاع الجزئي بكسر بكسل.
    expect(geometry.clipRect?.width ?? 0, 'عرض clipRect صفري').toBeGreaterThan(0);
    expect(geometry.clipRect?.height ?? 0, 'ارتفاع clipRect صفري').toBeGreaterThan(0);
    expect(geometry.visibleArea.width).toBeGreaterThanOrEqual(120);
    expect(geometry.visibleArea.height).toBeGreaterThanOrEqual(120);
    expect(geometry.geometryValid, 'الهندسة غير صالحة لـSmall popularity_sheet').toBe(true);
  });
});
