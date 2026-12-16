import { expect, test, type Page } from '@playwright/test';

/**
 * تكامل الإعلانين الحقيقيين (`NativeAdFrame` و`ReelAdSlide`) مع مدير Native Feed
 * وهمي ودوال حجز/تأكيد/تحرير معدودة عبر `runtime` (حقن للاختبار في المكوّنين).
 * منطق المكوّنين و`createPlacementRun` و`createNativeFeedImpressionTracker`
 * الحقيقي يعمل كما هو؛ لا شبكة ولا AdMob ولا Supabase.
 */

const PLACEMENTS = ['home_feed', 'reels'] as const;
type Placement = (typeof PLACEMENTS)[number];

const AD_RENDER_TIMEOUT_WAIT_MS = 3_400;

async function openAdsHarness(page: Page, placement: Placement): Promise<void> {
  await page.goto(`/native-ads-test.html?placement=${placement}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-testid="ads-harness-ready"]')).toBeVisible();
  await expect(page.locator('[data-testid="harness-error"]')).toHaveCount(0);
  await page.waitForFunction((p) => {
    const h = (window as unknown as { __adsHarness?: { slots: Record<string, { slotKey: string }> } }).__adsHarness;
    if (!h) return false;
    return Object.values(h.slots).some((slot) => slot.slotKey.startsWith(`aani-${p}`)
      || slot.slotKey.includes(p));
  }, placement);
}

async function fire(
  page: Page,
  placement: Placement,
  event: 'impression' | 'loaded' | 'failed' | 'paid',
  arg?: string,
): Promise<void> {
  const delivered = await page.evaluate(([p, ev, a]) => {
    const h = (window as unknown as { __adsHarness: { fire: (pl: string, e: string, x?: string) => boolean } }).__adsHarness;
    return h.fire(p as string, ev as string, a as string | undefined);
  }, [placement, event, arg] as const);
  // callbacks حقيقية سلّمها المكوّن للمدير وما زالت محفوظة بعد `detach`/`cancel`:
  // الاختبار لا يمر إن لم تُستدعَ فعلاً (handlers مفقودة أو الحدث بلا معالج).
  expect(delivered, `callback حقيقية مُسلَّمة (${placement}/${event})`).toBe(true);
}

async function snapshot(page: Page): Promise<{
  reserve: number;
  confirm: number;
  cancel: number;
  results: Record<string, { kind: string; reason?: string }>;
  resultCalls: Record<string, number>;
}> {
  return page.evaluate(() => {
    const h = (window as unknown as {
      __adsHarness: {
        reserveCalls: unknown[];
        confirmCalls: number;
        cancelCalls: number;
        results: Record<string, { kind: string; reason?: string }>;
        resultCalls: Partial<Record<string, number>>;
      };
    }).__adsHarness;
    return {
      reserve: h.reserveCalls.length,
      confirm: h.confirmCalls,
      cancel: h.cancelCalls,
      results: { ...h.results },
      resultCalls: { ...h.resultCalls } as Record<string, number>,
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

    test('impression قبل loaded: يُحفظ ولا يُظهر ولا يؤكد قبل التحميل', async ({ page }) => {
      await openAdsHarness(page, placement);
      await fire(page, placement, 'impression');
      // يبقى loading قبل نجاح التحميل (لا يُظهر impression ولا يؤكّد).
      await expect.poll(() => adState(page, placement)).toBe('loading');
      // لا علامة «إعلان/ممول» قبل الظهور الموثّق بعد التحميل.
      await expect(page.locator('[data-ad-placement]').getByText('إعلان')).toHaveCount(0);
      let snap = await snapshot(page);
      expect(snap.reserve, 'حجز واحد').toBe(1);
      expect(snap.confirm, 'لا تأكيد قبل نجاح التحميل').toBe(0);

      await fire(page, placement, 'loaded');
      await expect.poll(() => adState(page, placement)).toBe('shown');
      await expect(page.locator('[data-ad-placement]').getByText('إعلان')).toHaveCount(1);
      snap = await snapshot(page);
      expect(snap.confirm, 'تأكيد واحد عند first impression بعد التحميل').toBe(1);
      expect(snap.reserve, 'لا حجز إضافي').toBe(1);

      // impression مكرر: لا تأكيد ثانٍ ولا حجز ثانٍ.
      await fire(page, placement, 'impression');
      snap = await snapshot(page);
      expect(snap.confirm, 'التأكيد مرة واحدة فقط').toBe(1);
      expect(snap.reserve).toBe(1);
      expect(await adState(page, placement), 'يبقى ظاهراً').toBe('shown');
    });

    test('loaded قبل impression: انتظار الظهور ثم الظهور وتأكيد واحد', async ({ page }) => {
      await openAdsHarness(page, placement);
      await fire(page, placement, 'loaded');
      // loading حتى الظهور الموثّق (بلا «إعلان» ولا تأكيد قبل impression).
      await expect.poll(() => adState(page, placement)).toBe('loading');
      await expect(page.locator('[data-ad-placement]').getByText('إعلان')).toHaveCount(0);

      await fire(page, placement, 'impression');
      await expect.poll(() => adState(page, placement)).toBe('shown');
      const snap = await snapshot(page);
      expect(snap.confirm, 'تأكيد واحد').toBe(1);
      expect(snap.reserve).toBe(1);

      // بعد انقضاء نافذة الرسم لا يعود loading ولا تُسحب البطاقة.
      await page.waitForTimeout(AD_RENDER_TIMEOUT_WAIT_MS);
      expect(await adState(page, placement), 'لا يعود loading بعد ظهور موثّق').toBe('shown');
      expect((await snapshot(page)).confirm, 'لا تأكيد إضافي بالمؤقّت').toBe(1);
    });

    test('فشل التحميل: لا إعلان ولا تأكيد وتحرير الحجز', async ({ page }) => {
      await openAdsHarness(page, placement);
      await fire(page, placement, 'failed');
      await expect.poll(() => adOuter(page, placement).count()).toBe(0);
      const snap = await snapshot(page);
      expect(snap.reserve, 'حجز واحد ثم تحرير').toBe(1);
      expect(snap.confirm, 'لا تأكيد عند الفشل').toBe(0);
      expect(snap.cancel, 'تحرير الحجز عند الفشل').toBeGreaterThanOrEqual(1);
      expect(snap.results[placement]?.kind, 'نتيجة none').toBe('none');
    });

    test('انتهاء مهلة الرسم بعد التحميل بلا ظهور: تُسحب البطاقة وتُحرَّر الحجز', async ({ page }) => {
      await openAdsHarness(page, placement);
      await fire(page, placement, 'loaded');
      // loading بعد التحميل وقبل الظهور: نافذة الرسم المحدودة تبدأ الآن.
      await expect.poll(() => adState(page, placement)).toBe('loading');
      await expect.poll(() => adOuter(page, placement).count(), { timeout: 6_000 }).toBe(0);
      const snap = await snapshot(page);
      expect(snap.confirm, 'لا تأكيد بلا ظهور').toBe(0);
      expect(snap.cancel, 'تحرير الحجز عند المهلة').toBeGreaterThanOrEqual(1);
      expect(snap.results[placement]?.kind, 'نتيجة none').toBe('none');
    });

    test('الإغلاق أثناء التحميل: callbacks المتأخرة لا تُظهر ولا تؤكد', async ({ page }) => {
      await openAdsHarness(page, placement);
      await page.evaluate(() => {
        (window as unknown as { __adsHarness: { unmount: () => void } }).__adsHarness.unmount();
      });
      await expect.poll(() => adOuter(page, placement).count()).toBe(0);
      const before = await snapshot(page);
      expect(before.reserve, 'حجز واحد بدأ').toBe(1);
      expect(before.confirm).toBe(0);
      expect(before.results[placement], 'لا نتيجة قبل نهاية التحميل').toBeUndefined();

      // callbacks متأخرة من SDK بعد الإلغاء (الصفحة ما زالت حية): تُستدعى فعلاً
      // (handlers محفوظة بعد detach) ولا أثر لها: لا واجهة ولا تأكيد ولا نتيجة.
      await fire(page, placement, 'loaded');
      await fire(page, placement, 'impression');
      await fire(page, placement, 'failed');
      await page.waitForTimeout(150);
      const after = await snapshot(page);
      expect(after.confirm, 'لا تأكيد بعد الإلغاء').toBe(0);
      expect(after.reserve, 'لا حجز جديد بعد الإلغاء').toBe(1);
      expect(after.cancel, 'تحرير الحجز عند الإلغاء').toBeGreaterThanOrEqual(1);
      expect(after.results, 'لا نتيجة جديدة بعد الإلغاء').toEqual(before.results);
      expect(after.resultCalls, 'لا إبلاغ جديد للنتيجة بعد الإلغاء').toEqual(before.resultCalls);
      expect(after.results[placement]?.kind === 'ad', 'لا إعلان ظهر بعد الإلغاء').toBe(false);
      expect(await adOuter(page, placement).count(), 'لا واجهة إعلان بعد الإلغاء').toBe(0);
    });

    test('بعد ظهور موثّق ثم إغلاق: callbacks المتأخرة لا تغيّر الواجهة ولا تؤكد ثانية', async ({ page }) => {
      await openAdsHarness(page, placement);
      await fire(page, placement, 'loaded');
      await fire(page, placement, 'impression');
      await expect.poll(() => adState(page, placement)).toBe('shown');
      const shown = await snapshot(page);
      expect(shown.confirm).toBe(1);

      await page.evaluate(() => {
        (window as unknown as { __adsHarness: { unmount: () => void } }).__adsHarness.unmount();
      });
      await expect.poll(() => adOuter(page, placement).count()).toBe(0);

      // callbacks متأخرة بعد الظهور وبعد الإغلاق: تُستدعى فعلاً (handlers محفوظة
      // بعد detach) ولا تغيّر الواجهة ولا تؤكد ثانية ولا تبلّغ نتيجة جديدة.
      await fire(page, placement, 'impression');
      await fire(page, placement, 'loaded');
      await fire(page, placement, 'failed');
      await page.waitForTimeout(150);
      const after = await snapshot(page);
      expect(after.confirm, 'لا تأكيد ثانٍ بعد الإغلاق').toBe(1);
      expect(after.reserve, 'لا حجز ثانٍ').toBe(1);
      expect(after.results, 'لا تغيير في النتيجة بعد الإغلاق').toEqual(shown.results);
      expect(after.resultCalls, 'لا إبلاغ جديد للنتيجة بعد الإغلاق').toEqual(shown.resultCalls);
      expect(after.results[placement]?.kind === 'none', 'لا نتيجة سحب بعد ظهور موثّق').toBe(false);
      expect(await adOuter(page, placement).count(), 'لا واجهة بعد الإغلاق').toBe(0);
    });
  });
}
