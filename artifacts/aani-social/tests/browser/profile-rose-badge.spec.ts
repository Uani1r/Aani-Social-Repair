import { expect, test, type Page } from '@playwright/test';

// وسام الوردة: الإيماءات تُرسل إلى المكوّن الحقيقي (ProfileRoseBadgeLayer) كما
// ترسلها اللمسات على الهاتف — pointerdown للإصبعين، ثم تحريكهما للتكبير، ثم رفع
// أحدهما (أو pointercancel)، ثم سحب الإصبع المتبقي. الفحص على ما يعرضه المكوّن
// نفسه من إحداثيات وحجم، لا على نص الملف.
//
// مساحة الرأس في صفحة التشغيل 360×200، وحجم الوردة 36 بكسل × معامل التكبير
// (clamp(26px, 7vw, 36px) على عرض سطح المكتب)، فالسحب 18 بكسل أفقياً = 5%،
// و12 بكسل عمودياً = 6%.

const STAGE_WIDTH = 360;
const STAGE_HEIGHT = 200;
/** سحب الإصبع المتبقي بعد رفع الآخر: إزاحة صغيرة يجب أن تُترجم وحدها. */
const DRAG_X = 18;
const DRAG_Y = 12;
const DRAG_X_PERCENT = (DRAG_X / STAGE_WIDTH) * 100;
const DRAG_Y_PERCENT = (DRAG_Y / STAGE_HEIGHT) * 100;

type GestureType = 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel';

type PointerInit = { pointerId: number; clientX: number; clientY: number };

/** يُرسل حدث مؤشر حقيقياً إلى العنصر، ويعيد هل مُنع السلوك الافتراضي. */
async function dispatchPointer(
  page: Page,
  selector: string,
  type: GestureType,
  init: PointerInit,
): Promise<boolean> {
  return page.locator(selector).first().evaluate((element, payload) => {
    const event = new PointerEvent(payload.type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId: payload.pointerId,
      pointerType: 'touch',
      isPrimary: payload.isPrimary,
      button: 0,
      buttons: payload.type === 'pointerup' || payload.type === 'pointercancel' ? 0 : 1,
      clientX: payload.clientX,
      clientY: payload.clientY,
    });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  }, { ...init, type, isPrimary: init.pointerId % 2 === 1 });
}

const layerSelector = '.aani-profile-rose--layer';
const inlineSelector = '.aani-profile-rose--inline';

/** ما يعرضه المكوّن: الإحداثيات النسبية ومعامل التكبير من نمطه المباشر. */
async function placementStyle(page: Page) {
  return page.locator(layerSelector).evaluate((element) => {
    const style = (element as HTMLElement).style;
    return {
      left: Number.parseFloat(style.left),
      top: Number.parseFloat(style.top),
      scale: Number.parseFloat(style.getPropertyValue('--aani-rose-scale')),
    };
  });
}

const editing = (page: Page) => page.locator('[data-testid="rose-editing"]');
const saves = (page: Page) => page.locator('[data-testid="rose-saves"]');
const draft = (page: Page) => page.locator('[data-testid="rose-draft"]');

/** يفتح صفحة التشغيل ويتأكد أن المكوّن رُكّب بلا خطأ. */
async function openHarness(page: Page, query = '') {
  await page.goto(`/profile-rose-badge-test.html${query}`);
  await page.waitForSelector('[data-testid="harness-ready"], [data-testid="harness-error"]', { timeout: 15_000 });
  const errorPanel = page.locator('[data-testid="harness-error"]');
  if (await errorPanel.count()) {
    throw new Error(`harness failed to mount: ${await errorPanel.innerText()}`);
  }
}

/** ضغط مطوّل على الوردة المحفوظة (أو الافتراضية) حتى يدخل وضع التعديل. */
async function longPressRose(page: Page, selector: string, pointerId: number) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error('the rose must be visible');
  const clientX = box.x + box.width / 2;
  const clientY = box.y + box.height / 2;
  await dispatchPointer(page, selector, 'pointerdown', { pointerId, clientX, clientY });
  await expect(editing(page)).toHaveText('yes');
  // تُرفع اليد عن الوردة المعروضة في مساحة الرأس: الوردة الافتراضية تختفي
  // ويظهر مكانها الطبقة، فيبدأ التكبير التالي بإصبعين نظيفين.
  await dispatchPointer(page, layerSelector, 'pointerup', { pointerId, clientX, clientY });
  return { clientX, clientY };
}

/** إيماءة إصبعين على الوردة: من مسافة 100 إلى 180 بكسل (تكبير ×1.8). */
async function pinch(page: Page, center: { clientX: number; clientY: number }) {
  await dispatchPointer(page, layerSelector, 'pointerdown', {
    pointerId: 11,
    clientX: center.clientX - 50,
    clientY: center.clientY,
  });
  await dispatchPointer(page, layerSelector, 'pointerdown', {
    pointerId: 12,
    clientX: center.clientX + 50,
    clientY: center.clientY,
  });
  await dispatchPointer(page, layerSelector, 'pointermove', {
    pointerId: 11,
    clientX: center.clientX - 90,
    clientY: center.clientY,
  });
  await dispatchPointer(page, layerSelector, 'pointermove', {
    pointerId: 12,
    clientX: center.clientX + 90,
    clientY: center.clientY,
  });
  await expect.poll(async () => (await placementStyle(page)).scale).toBeCloseTo(1.8, 2);
}

test('الضغط القصير على الوردة لا يدخل وضع التعديل', async ({ page }) => {
  await openHarness(page);
  const box = await page.locator(inlineSelector).boundingBox();
  if (!box) throw new Error('the default rose must be visible');
  const clientX = box.x + box.width / 2;
  const clientY = box.y + box.height / 2;

  await dispatchPointer(page, inlineSelector, 'pointerdown', { pointerId: 1, clientX, clientY });
  await page.waitForTimeout(150);
  await dispatchPointer(page, inlineSelector, 'pointerup', { pointerId: 1, clientX, clientY });

  await expect(editing(page)).toHaveText('no');
  await expect(page.locator(layerSelector)).toHaveCount(0);
});

test('الضغط المطوّل على الوردة الافتراضية يدخل التعديل ويعرضها في مساحة الرأس', async ({ page }) => {
  await openHarness(page);
  await longPressRose(page, inlineSelector, 1);

  await expect(editing(page)).toHaveText('yes');
  await expect(page.locator(layerSelector)).toBeVisible();
  // الموضع الأولي من مكان الوردة نفسه: بلا قفزة عند بدء التعديل.
  const style = await placementStyle(page);
  expect(style.scale).toBe(1);
});

test('الإيماءة من إصبعين إلى إصبع واحد: لا قفزة، والسحب يكمل من موضع الإصبع', async ({ page }) => {
  await openHarness(page, '?placement=center');
  const center = await longPressRose(page, layerSelector, 1);

  const before = await placementStyle(page);
  expect(before.left).toBeCloseTo(50, 2);
  expect(before.top).toBeCloseTo(50, 2);

  // تكبير بإصبعين: الحجم يتغيّر والمركز يبقى.
  await pinch(page, center);
  const pinched = await placementStyle(page);
  expect(pinched.left).toBeCloseTo(50, 2);
  expect(pinched.top).toBeCloseTo(50, 2);

  // رفع الإصبع الثاني: تبقى الوردة عند نفس الموضع والحجم، ثم تحريك الإصبع
  // المتبقي بلا إزاحة لا يحرّكها.
  await dispatchPointer(page, layerSelector, 'pointerup', {
    pointerId: 12,
    clientX: center.clientX + 90,
    clientY: center.clientY,
  });
  await dispatchPointer(page, layerSelector, 'pointermove', {
    pointerId: 11,
    clientX: center.clientX - 90,
    clientY: center.clientY,
  });
  const held = await placementStyle(page);
  expect(held.left).toBeCloseTo(pinched.left, 2);
  expect(held.top).toBeCloseTo(pinched.top, 2);
  expect(held.scale).toBeCloseTo(pinched.scale, 3);

  // سحب الإصبع المتبقي 18 أفقياً و12 عمودياً: إزاحة 5% و6% فقط، والحجم
  // الذي بلغه التكبير يبقى كما هو.
  await dispatchPointer(page, layerSelector, 'pointermove', {
    pointerId: 11,
    clientX: center.clientX - 90 + DRAG_X,
    clientY: center.clientY + DRAG_Y,
  });
  await expect.poll(async () => (await placementStyle(page)).left)
    .toBeCloseTo(50 + DRAG_X_PERCENT, 1);
  const dragged = await placementStyle(page);
  expect(dragged.top).toBeCloseTo(50 + DRAG_Y_PERCENT, 1);
  expect(dragged.scale).toBeCloseTo(1.8, 2);

  // لا حفظ أثناء الإيماءة، ووضع التعديل قائم.
  await expect(editing(page)).toHaveText('yes');
  await expect(saves(page)).toHaveText('0');
  await expect(draft(page)).toHaveText('55.00:56.00:1.800');
});

test('pointercancel لإصبع من إصبعين: يكمل الإصبع المتبقي السحب بلا قفزة', async ({ page }) => {
  await openHarness(page, '?placement=center');
  const center = await longPressRose(page, layerSelector, 1);

  await pinch(page, center);
  const pinched = await placementStyle(page);

  // إلغاء الإصبع الثاني بدل رفعه: المسار نفسه (نفس المعالجة).
  await dispatchPointer(page, layerSelector, 'pointercancel', {
    pointerId: 12,
    clientX: center.clientX + 90,
    clientY: center.clientY,
  });
  await dispatchPointer(page, layerSelector, 'pointermove', {
    pointerId: 11,
    clientX: center.clientX - 90,
    clientY: center.clientY,
  });
  const held = await placementStyle(page);
  expect(held.left).toBeCloseTo(pinched.left, 2);
  expect(held.top).toBeCloseTo(pinched.top, 2);
  expect(held.scale).toBeCloseTo(pinched.scale, 3);

  await dispatchPointer(page, layerSelector, 'pointermove', {
    pointerId: 11,
    clientX: center.clientX - 90 + DRAG_X,
    clientY: center.clientY + DRAG_Y,
  });
  await expect.poll(async () => (await placementStyle(page)).left)
    .toBeCloseTo(50 + DRAG_X_PERCENT, 1);
  const dragged = await placementStyle(page);
  expect(dragged.top).toBeCloseTo(50 + DRAG_Y_PERCENT, 1);
  expect(dragged.scale).toBeCloseTo(1.8, 2);
  await expect(editing(page)).toHaveText('yes');
  await expect(saves(page)).toHaveText('0');
});
