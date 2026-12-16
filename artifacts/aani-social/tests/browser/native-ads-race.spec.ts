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
async function openAdsHarness(page: Page, placement: Placement): Promise<void> {
  await page.goto(`/native-ads-test.html?placement=${placement}`, { waitUntil: 'domcontentloaded' });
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
