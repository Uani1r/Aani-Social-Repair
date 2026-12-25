import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

// ============================================================================
// هدية «باقة ورد» في نافذة «وسم الشعبية» (Chromium وحده).
//
// يثبت على المتصفح الحقيقي (لا فحص نصوص):
//   1) «باقة ورد» تظهر في الخانة السادسة داخل كتالوج الهدايا وحده.
//   2) Canvas المعاينة موجود بحجم فعلي واضح داخل حدود الخانة، وخلفيته شفافة.
//   3) الرسم يحتوي محتوى مرئياً غير شفاف (زهور كريمية، قرص برتقالي، سيقان
//      وأوراق خضراء، فيونكة بنية-ذهبية) ولا يلمس حواف Canvas (لا قصّ).
//   4) الأنيميشن يتحرك فعلاً (تغيّر بكسل بين لقطتين وزيادة عدّاد الرسم).
//   5) الاختيار يعرض 200 نقطة شعبية للمستلم والسعر 100، والإلغاء يعمل.
//   6) إغلاق النافذة يوقف الرسم فوراً ويزيل Canvas، وإعادة الفتح تعيد الرسم.
//
// البيانات وهمية في الذاكرة (flower-bouquet-test.html + appRuntimeClient):
// لا Supabase ولا شبكة. الصفحة للاختبار فقط ولا تُبنى في الإنتاج.
// ============================================================================

const BOUQUET_NAME = 'باقة ورد';
const CANVAS_SELECTOR = '[data-flower-bouquet-gift-animation]';
const GRID_BUTTONS = '.popularity-sheet-panel div.grid.grid-cols-3 > button';
const SUMMARY = '.popularity-sheet-panel div.shrink-0.border-t.border-white\\/10';
const SCREENSHOT_PATH = resolve(process.cwd(), '../../flower-bouquet-sheet.png');
const SELECTED_SCREENSHOT_PATH = resolve(process.cwd(), '../../flower-bouquet-selected.png');
const CANVAS_IMAGE_PATH = resolve(process.cwd(), '../../flower-bouquet-canvas.png');

test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
});

/** عدّاد نداءات clearRect لرسم الباقة وحدها (لإثبات بدء الرسم وتوقفه). */
async function instrumentCanvas(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const holder = window as unknown as { __bouquetDraws?: number };
    holder.__bouquetDraws = 0;
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function patchedGetContext(
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      const context = (originalGetContext as (...a: unknown[]) => CanvasRenderingContext2D | null).call(
        this,
        type,
        ...args,
      );
      if (type === '2d' && context && !(context as unknown as { __bouquetPatched?: boolean }).__bouquetPatched) {
        (context as unknown as { __bouquetPatched?: boolean }).__bouquetPatched = true;
        const canvasElement = this;
        const originalClearRect = context.clearRect.bind(context);
        context.clearRect = (...clearArgs: Parameters<CanvasRenderingContext2D['clearRect']>) => {
          if (canvasElement.hasAttribute('data-flower-bouquet-gift-animation')) {
            holder.__bouquetDraws = (holder.__bouquetDraws ?? 0) + 1;
          }
          return originalClearRect(...clearArgs);
        };
      }
      return context;
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
}

async function drawCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __bouquetDraws?: number }).__bouquetDraws ?? 0);
}

type CanvasAnalysis = {
  width: number;
  height: number;
  nonZero: number;
  solid: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  margins: { left: number; top: number; right: number; bottom: number };
  colors: { cream: number; orange: number; green: number; warmBrown: number };
  cornerAlphas: number[];
  hash: number;
  background: string;
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
};

async function analyzeCanvas(canvasLocator: Locator): Promise<CanvasAnalysis> {
  return canvasLocator.evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d context is missing');
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    let nonZero = 0;
    let solid = 0;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    let cream = 0;
    let orange = 0;
    let green = 0;
    let warmBrown = 0;
    let hash = 2166136261;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4;
        const r = data[index];
        const g = data[index + 1];
        const b = data[index + 2];
        const a = data[index + 3];
        if (a > 0) nonZero += 1;
        hash ^= r ^ (g << 8) ^ (b << 16) ^ (a << 24);
        hash = Math.imul(hash, 16777619) >>> 0;
        if (a >= 96) {
          solid += 1;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (g > r + 8 && g > b + 15) green += 1;
          else if (r > 190 && g > 90 && g < 190 && b < 130) orange += 1;
          else if (r > 205 && g > 195 && b > 160) cream += 1;
          else if (r > 100 && r > g + 20 && g > 40 && g < 190 && b < 150) warmBrown += 1;
        }
      }
    }
    const rect = canvas.getBoundingClientRect();
    return {
      width,
      height,
      nonZero,
      solid,
      bounds: { minX, minY, maxX, maxY },
      margins: {
        left: minX,
        top: minY,
        right: width - 1 - maxX,
        bottom: height - 1 - maxY,
      },
      colors: { cream, orange, green, warmBrown },
      cornerAlphas: [
        data[3],
        data[(width - 1) * 4 + 3],
        data[((height - 1) * width) * 4 + 3],
        data[(height * width - 1) * 4 + 3],
      ],
      hash,
      background: window.getComputedStyle(canvas).backgroundColor,
      rect: {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
    };
  });
}

test('باقة الورد تظهر في الخانة السادسة كأنيميشن Canvas حقيقي وتعمل وتتوقف عند الإغلاق', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(`${error.name}: ${error.message}`));

  await instrumentCanvas(page);
  await page.goto('/flower-bouquet-test.html', { waitUntil: 'domcontentloaded' });

  // النافذة الحقيقية مفتوحة.
  const dialog = page.locator('[role="dialog"][aria-label="وسم الشعبية"]');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#harness-status')).toHaveAttribute('data-ready', 'true');

  // 1) «باقة ورد» وحدها: زرها في كتالوج الهدايا هو الخانة السادسة (الفهرس 5)،
  //    والهدايا الخمس الأصلية باقية. لا يعتمد الاختبار على وجود هدية أخرى بعده.
  const giftNames = await page.locator(GRID_BUTTONS).evaluateAll(buttons =>
    buttons.map(button => (button.textContent ?? '').replace(/\s+/g, ' ').trim()),
  );
  expect(giftNames[5]).toContain(BOUQUET_NAME);
  for (const existing of ['وردة', 'قلب', 'النجوم', 'جوهرة', 'تاج ذهبي']) {
    expect(giftNames.some(name => name.includes(existing))).toBe(true);
  }
  const bouquetButton = page.locator(GRID_BUTTONS).filter({ hasText: BOUQUET_NAME });
  await expect(bouquetButton).toHaveCount(1);
  await expect(bouquetButton).toContainText(BOUQUET_NAME);
  await expect(bouquetButton).toContainText('100');
  await expect(bouquetButton).toBeEnabled();

  // 2) Canvas الخاص بباقة الورد داخل زرها في كتالوج الهدايا فقط (محدد محصور،
  //    لا محدد عام على الصفحة) — بحجم فعلي واضح وداخل حدود الخانة بلا تجاوز.
  const canvas = bouquetButton.locator(CANVAS_SELECTOR);
  await expect(canvas).toHaveCount(1);
  const canvasBox = await canvas.boundingBox();
  const buttonBox = await bouquetButton.boundingBox();
  expect(canvasBox, 'canvas visible').not.toBeNull();
  expect(buttonBox, 'gift tile visible').not.toBeNull();
  if (!canvasBox || !buttonBox) return;
  expect(canvasBox.width).toBeGreaterThanOrEqual(80);
  expect(canvasBox.height).toBeGreaterThanOrEqual(80);
  expect(canvasBox.x).toBeGreaterThanOrEqual(buttonBox.x - 1);
  expect(canvasBox.y).toBeGreaterThanOrEqual(buttonBox.y - 1);
  expect(canvasBox.x + canvasBox.width).toBeLessThanOrEqual(buttonBox.x + buttonBox.width + 1);
  expect(canvasBox.y + canvasBox.height).toBeLessThanOrEqual(buttonBox.y + buttonBox.height + 1);

  // 3) انتظار اكتمال الظهور (2.4s) ثم قياس المحتوى المرئي الفعلي.
  await expect.poll(async () => (await analyzeCanvas(canvas)).solid, { timeout: 10_000 }).toBeGreaterThan(2000);
  await page.waitForTimeout(2700);
  const full = await analyzeCanvas(canvas);
  // خلفية شفافة تماماً (لا صندوق أسود) وزوايا Canvas بلا أي بكسل.
  expect(full.background).toBe('rgba(0, 0, 0, 0)');
  expect(full.cornerAlphas).toEqual([0, 0, 0, 0]);
  expect(full.nonZero).toBeGreaterThan(3000);
  expect(full.solid).toBeGreaterThan(2500);
  // الباقة كاملة داخل حدود Canvas: هامش ظاهر من الجهات الأربع (لا قصّ).
  expect(full.margins.left).toBeGreaterThanOrEqual(2);
  expect(full.margins.top).toBeGreaterThanOrEqual(2);
  expect(full.margins.right).toBeGreaterThanOrEqual(2);
  expect(full.margins.bottom).toBeGreaterThanOrEqual(2);
  // تفاصيل الباقة ظاهرة: بتلات كريمية، أقراص برتقالية، أوراق وسيقان خضراء، فيونكة دافئة.
  expect(full.colors.cream, 'white/cream petals').toBeGreaterThan(300);
  expect(full.colors.orange, 'orange flower discs').toBeGreaterThan(120);
  expect(full.colors.green, 'green stems and leaves').toBeGreaterThan(120);
  expect(full.colors.warmBrown, 'satin bow').toBeGreaterThan(80);

  // 4) الحركة مستمرة: عدّاد الرسم يزيد، والبكسل يتغيّر بين لقطتين.
  const drawsBefore = await drawCount(page);
  const hashA = full.hash;
  await page.waitForTimeout(450);
  const hashB = (await analyzeCanvas(canvas)).hash;
  const drawsAfter = await drawCount(page);
  expect(drawsAfter - drawsBefore).toBeGreaterThan(5);
  expect(hashB).not.toBe(hashA);

  // حفظ دليل بصري: لقطة النافذة ولقطة Canvas نفسها.
  await page.screenshot({ path: SCREENSHOT_PATH, fullPage: false });
  const dataUrl = await canvas.evaluate((element) => (element as HTMLCanvasElement).toDataURL('image/png'));
  writeFileSync(CANVAS_IMAGE_PATH, Buffer.from(dataUrl.split(',')[1], 'base64'));

  // 5) الاختيار: إعادة تشغيل الظهور ثم الملخص بنقاط 200 والسعر 100، والإلغاء يعود.
  const solidBeforeSelect = (await analyzeCanvas(canvas)).solid;
  await bouquetButton.click();
  await page.waitForTimeout(120);
  // إعادة التشغيل: الظهور يبدأ من الصفر فيقلّ المحتوى المرئي، ثم يعود تدريجياً.
  const replayEarly = (await analyzeCanvas(canvas)).solid;
  expect(replayEarly).toBeLessThan(solidBeforeSelect * 0.6);
  await page.waitForTimeout(1000);
  const replayGrowing = (await analyzeCanvas(canvas)).solid;
  expect(replayGrowing).toBeGreaterThan(replayEarly + 100);
  await page.waitForTimeout(1600);
  await expect(bouquetButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(SUMMARY)).toContainText(BOUQUET_NAME);
  await expect(page.locator(SUMMARY)).toContainText('200 نقطة شعبية للمستلم');
  await expect(page.locator(SUMMARY)).toContainText('السعر 100');
  await expect(page.getByRole('button', { name: /إرسال هدية/ })).toBeEnabled();
  await page.screenshot({ path: SELECTED_SCREENSHOT_PATH, fullPage: false });
  // إعادة التشغيل عند الاختيار: الرسم يستمر (يتغير) بعد الاختيار.
  const selectedHashA = (await analyzeCanvas(canvas)).hash;
  await page.waitForTimeout(300);
  const selectedHashB = (await analyzeCanvas(canvas)).hash;
  expect(selectedHashB).not.toBe(selectedHashA);
  await bouquetButton.click();
  await expect(bouquetButton).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('200 نقطة شعبية للمستلم')).toHaveCount(0);

  // 6) إغلاق النافذة: توقف الرسم فوراً ثم إزالة Canvas.
  await page.getByRole('button', { name: 'إغلاق وسم الشعبية' }).click();
  await page.waitForTimeout(80);
  const drawsAfterClose = await drawCount(page);
  await page.waitForTimeout(260);
  expect(await drawCount(page), 'الرسم توقف فور إغلاق النافذة').toBe(drawsAfterClose);
  await expect(canvas).toHaveCount(0, { timeout: 5000 });
  await page.waitForTimeout(400);
  expect(await drawCount(page), 'لا رسم بعد إزالة المكوّن').toBe(drawsAfterClose);

  // إعادة الفتح: Canvas يرجع والرسم يستأنف بلا أخطاء صفحة.
  await page.locator('#harness-reopen').click();
  await expect(dialog).toBeVisible();
  await expect(canvas).toHaveCount(1);
  await expect.poll(async () => (await drawCount(page)) - drawsAfterClose, { timeout: 5000 }).toBeGreaterThan(2);
  await expect.poll(async () => (await analyzeCanvas(canvas)).solid, { timeout: 10_000 }).toBeGreaterThan(500);
  expect(pageErrors).toEqual([]);
});
