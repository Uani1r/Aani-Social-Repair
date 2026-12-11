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


/** ما يعرضه المكوّن من زاوية الدوران: النمط المباشر وسمة الاختبار. */
async function rotationStyle(page: Page) {
  return page.locator(layerSelector).evaluate((element) => ({
    rotate: element instanceof HTMLElement ? element.style.getPropertyValue('--aani-rose-rotate') : '',
    dataRotation: element.getAttribute('data-rotation'),
  }));
}

/** مركز المساحة ومركز الوردة على الشاشة (بكسل)، لقياس السحب والمقبض. */
async function screenCenters(page: Page) {
  return page.evaluate(() => {
    const stage = document.querySelector('[data-testid="rose-stage"]');
    const rose = document.querySelector('.aani-profile-rose--layer');
    if (!(stage instanceof HTMLElement) || !(rose instanceof HTMLElement)) {
      throw new Error('the stage and the placed rose must be on screen');
    }
    const stageRect = stage.getBoundingClientRect();
    const roseRect = rose.getBoundingClientRect();
    return {
      stage: { left: stageRect.left, top: stageRect.top, width: stageRect.width, height: stageRect.height },
      rose: { x: roseRect.left + roseRect.width / 2, y: roseRect.top + roseRect.height / 2 },
    };
  });
}

/** نسبة مرساة الاسم داخل المساحة، كما يقيسها المكوّن نفسه. */
async function nameAnchorPercent(page: Page) {
  return page.evaluate(() => {
    const stage = document.querySelector('[data-testid="rose-stage"]');
    const anchor = document.querySelector('[data-rose-anchor="name"]');
    if (!(stage instanceof HTMLElement) || !(anchor instanceof HTMLElement)) {
      throw new Error('the name anchor must be inside the stage');
    }
    const stageRect = stage.getBoundingClientRect();
    const rect = anchor.getBoundingClientRect();
    return {
      x: ((rect.left - stageRect.left) / stageRect.width) * 100,
      y: ((rect.top + rect.height / 2 - stageRect.top) / stageRect.height) * 100,
    };
  });
}

test('الضغط المطوّل يعرض إطار التحديد والمقبض الذهبي، والنقر يخفيهما ويعيدهما', async ({ page }) => {
  await openHarness(page, '?placement=center');
  await longPressRose(page, layerSelector, 1);

  // التحديد يبدأ مع وضع التعديل: الإطار والمقبض والأدوات ظاهرة.
  const layer = page.locator(layerSelector);
  await expect(layer).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('.aani-profile-rose__frame')).toHaveCount(1);
  await expect(page.locator('[data-testid="rose-badge-handle"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="rose-badge-tools"]')).toHaveCount(1);

  // المقبض ذهبي فعلاً: حدّ ذهبي وتدرّج ذهبي لا لون عام.
  const handleStyle = await page.locator('[data-testid="rose-badge-handle"]').evaluate((element) => {
    const style = window.getComputedStyle(element);
    return { border: style.borderTopColor, background: style.backgroundImage };
  });
  expect(handleStyle.border).toBe('rgb(176, 126, 34)');
  expect(handleStyle.background).toContain('linear-gradient');

  // نقرة بلا تحرّك تُخفي التحديد (ولا تخرج من وضع التعديل).
  const center = await screenCenters(page);
  await dispatchPointer(page, layerSelector, 'pointerdown', {
    pointerId: 2,
    clientX: center.rose.x,
    clientY: center.rose.y,
  });
  await dispatchPointer(page, layerSelector, 'pointerup', {
    pointerId: 2,
    clientX: center.rose.x,
    clientY: center.rose.y,
  });
  await expect(layer).toHaveAttribute('data-selected', 'false');
  await expect(page.locator('.aani-profile-rose__frame')).toHaveCount(0);
  await expect(page.locator('[data-testid="rose-badge-handle"]')).toHaveCount(0);
  await expect(editing(page)).toHaveText('yes');

  // نقرة أخرى تعيدهما.
  await dispatchPointer(page, layerSelector, 'pointerdown', {
    pointerId: 3,
    clientX: center.rose.x,
    clientY: center.rose.y,
  });
  await dispatchPointer(page, layerSelector, 'pointerup', {
    pointerId: 3,
    clientX: center.rose.x,
    clientY: center.rose.y,
  });
  await expect(layer).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('[data-testid="rose-badge-handle"]')).toHaveCount(1);
});

test('مقبض الزاوية: إصبع واحد يكبّر ويُدوّر بخطوة 15°', async ({ page }) => {
  await openHarness(page, '?placement=center');
  await longPressRose(page, layerSelector, 1);
  const centers = await screenCenters(page);

  // من مسافة 20 بكسل على المحور الأفقي (زاوية 0) إلى ضعف المسافة عمودياً
  // (زاوية 90): التكبير ×2 والدوران 90° خطوة كاملة بلا تقريب.
  const handle = '[data-testid="rose-badge-handle"]';
  await dispatchPointer(page, handle, 'pointerdown', {
    pointerId: 21,
    clientX: centers.rose.x + 20,
    clientY: centers.rose.y,
  });
  await dispatchPointer(page, handle, 'pointermove', {
    pointerId: 21,
    clientX: centers.rose.x,
    clientY: centers.rose.y + 40,
  });
  await dispatchPointer(page, handle, 'pointerup', {
    pointerId: 21,
    clientX: centers.rose.x,
    clientY: centers.rose.y + 40,
  });

  await expect.poll(async () => (await placementStyle(page)).scale).toBeCloseTo(2, 2);
  await expect.poll(async () => (await rotationStyle(page)).dataRotation).toBe('90.0');
  const style = await rotationStyle(page);
  expect(style.rotate).toBe('90deg');
  // المقبض لا يحرّك الموضع ولا يحفظ.
  const placed = await placementStyle(page);
  expect(placed.left).toBeCloseTo(50, 2);
  expect(placed.top).toBeCloseTo(50, 2);
  await expect(saves(page)).toHaveText('0');
});

test('إيماءة الإصبعين تُدوّر وتلتصق بخطوة 15°، والحجم يبقى بحسب المسافة', async ({ page }) => {
  await openHarness(page, '?placement=center');
  const center = await longPressRose(page, layerSelector, 1);

  /** إصبعان على مسافة 100 من بعضهما، يدوران معاً بزاوية معطاة ثم يُرفعان. */
  const rotate = async (degrees: number) => {
    const radians = (degrees * Math.PI) / 180;
    const radius = 50;
    const first = {
      clientX: center.clientX - radius * Math.cos(radians),
      clientY: center.clientY - radius * Math.sin(radians),
    };
    const second = {
      clientX: center.clientX + radius * Math.cos(radians),
      clientY: center.clientY + radius * Math.sin(radians),
    };
    await dispatchPointer(page, layerSelector, 'pointerdown', {
      pointerId: 31,
      clientX: center.clientX - radius,
      clientY: center.clientY,
    });
    await dispatchPointer(page, layerSelector, 'pointerdown', {
      pointerId: 32,
      clientX: center.clientX + radius,
      clientY: center.clientY,
    });
    await dispatchPointer(page, layerSelector, 'pointermove', { pointerId: 31, ...first });
    await dispatchPointer(page, layerSelector, 'pointermove', { pointerId: 32, ...second });
    await dispatchPointer(page, layerSelector, 'pointerup', { pointerId: 32, ...second });
    await dispatchPointer(page, layerSelector, 'pointerup', { pointerId: 31, ...first });
  };

  // 43° قريبة من خطوة 45° (الفارق 2° داخل الهامش 4°): تلتصق.
  await rotate(43);
  await expect.poll(async () => (await rotationStyle(page)).dataRotation).toBe('45.0');
  expect((await rotationStyle(page)).rotate).toBe('45deg');

  // من 45° إلى 45−25 = 20°: ليست قريبة من خطوة (الفارق 5°): تبقى كما هي.
  await rotate(-25);
  await expect.poll(async () => (await rotationStyle(page)).dataRotation).toBe('20.0');

  // الدوران وحده: المسافة لم تتغيّر فالحجم 1، والموضع لم يتحرّك.
  const placed = await placementStyle(page);
  expect(placed.scale).toBeCloseTo(1, 2);
  expect(placed.left).toBeCloseTo(50, 2);
  expect(placed.top).toBeCloseTo(50, 2);
  await expect(saves(page)).toHaveText('0');
});

test('الالتقاط الذكي: يلتصق بمرساة الاسم، ولا يلتصق بعيداً عنها', async ({ page }) => {
  await openHarness(page, '?placement=center');
  const center = await longPressRose(page, layerSelector, 1);
  const stage = await screenCenters(page);
  const anchor = await nameAnchorPercent(page);

  /** سحب بإصبع واحد من موضع الإصبع إلى نسبة معطاة (٪)، ثم رفع الإصبع. */
  const dragTo = async (pointerId: number, percentX: number, percentY: number) => {
    const from = await placementStyle(page);
    const target = {
      clientX: center.clientX + ((percentX - from.left) / 100) * stage.stage.width,
      clientY: center.clientY + ((percentY - from.top) / 100) * stage.stage.height,
    };
    await dispatchPointer(page, layerSelector, 'pointerdown', {
      pointerId,
      clientX: center.clientX,
      clientY: center.clientY,
    });
    await dispatchPointer(page, layerSelector, 'pointermove', { pointerId, ...target });
    await dispatchPointer(page, layerSelector, 'pointerup', { pointerId, ...target });
  };

  // هدف السحب يبعد 1٪ فقط عن المرساة: داخل هامش الالتقاط (2.5٪) فتلتصق.
  await dragTo(41, anchor.x + 1, anchor.y + 1);
  await expect.poll(async () => (await placementStyle(page)).left)
    .toBeCloseTo(anchor.x, 2);
  const snapped = await placementStyle(page);
  expect(snapped.top).toBeCloseTo(anchor.y, 2);

  // هدف بعيد عن المرساة وعن المركز (60٪): لا التقاط، تبقى القيمة كما هي.
  await dragTo(42, 60, 60);
  await expect.poll(async () => (await placementStyle(page)).left).toBeCloseTo(60, 2);
  const free = await placementStyle(page);
  expect(free.top).toBeCloseTo(60, 2);
  await expect(saves(page)).toHaveText('0');
});

test('الضغط خارج الوردة يحفظ الموضع والدوران مرة واحدة', async ({ page }) => {
  await openHarness(page, '?placement=center');
  const center = await longPressRose(page, layerSelector, 1);

  // تكبير بإصبعين (من 100 إلى 180: ×1.8)، ثم تدويرهما إلى الزاوية القائمة:
  // المسافة نفسها فيبقى الحجم، والدوران 90°.
  await pinch(page, center);
  await dispatchPointer(page, layerSelector, 'pointermove', {
    pointerId: 11,
    clientX: center.clientX,
    clientY: center.clientY - 90,
  });
  await dispatchPointer(page, layerSelector, 'pointermove', {
    pointerId: 12,
    clientX: center.clientX,
    clientY: center.clientY + 90,
  });
  await expect.poll(async () => (await rotationStyle(page)).dataRotation).toBe('90.0');
  const expected = await draft(page).innerText();

  // ضغط خارج الوردة (على نص الصفحة) ينهي الوضع ويحفظ.
  await page.locator('[data-testid="rose-editing"]').click();
  await expect(saves(page)).toHaveText('1');
  await expect(editing(page)).toHaveText('no');

  // المحفوظ هو المسودة نفسها، ومعها الدوران المقروء من الخادم.
  await expect(page.locator('[data-testid="rose-placement"]')).toHaveText(expected);
  await expect(page.locator('[data-testid="rose-saved-rotation"]')).toHaveText('90');
  await expect(page.locator(layerSelector)).toHaveAttribute('data-rotation', '90.0');
});

test('إعادة الضبط تعيد الحجم والدوران، وحذف الموضع يعيد الوردة إلى مرساة الاسم', async ({ page }) => {
  await openHarness(page, '?placement=center');
  const center = await longPressRose(page, layerSelector, 1);
  const stage = await screenCenters(page);
  const anchor = await nameAnchorPercent(page);

  // تغيير الموضع والحجم والدوران، ثم «إعادة الضبط»: الحجم 1 والدوران 0
  // والموضع كما هو، ويُحفظ لأن القيمة تغيّرت فعلاً.
  await dispatchPointer(page, layerSelector, 'pointerdown', {
    pointerId: 51,
    clientX: center.clientX,
    clientY: center.clientY,
  });
  await dispatchPointer(page, layerSelector, 'pointermove', {
    pointerId: 51,
    clientX: center.clientX + (10 / 100) * stage.stage.width,
    clientY: center.clientY + (10 / 100) * stage.stage.height,
  });
  await dispatchPointer(page, layerSelector, 'pointerup', {
    pointerId: 51,
    clientX: center.clientX + (10 / 100) * stage.stage.width,
    clientY: center.clientY + (10 / 100) * stage.stage.height,
  });
  const handle = '[data-testid="rose-badge-handle"]';
  const moved = await screenCenters(page);
  // المقبض من المحور الأفقي إلى العمودي: نفس المسافة (الحجم يبقى 1) والدوران 90°.
  await dispatchPointer(page, handle, 'pointerdown', {
    pointerId: 52,
    clientX: moved.rose.x + 40,
    clientY: moved.rose.y,
  });
  await dispatchPointer(page, handle, 'pointermove', {
    pointerId: 52,
    clientX: moved.rose.x,
    clientY: moved.rose.y + 40,
  });
  await dispatchPointer(page, handle, 'pointerup', {
    pointerId: 52,
    clientX: moved.rose.x,
    clientY: moved.rose.y + 40,
  });
  await expect.poll(async () => (await rotationStyle(page)).dataRotation).toBe('90.0');

  await page.locator('[data-testid="rose-badge-reset"]').click();
  await expect(saves(page)).toHaveText('1');
  await expect(editing(page)).toHaveText('no');
  const reset = await placementStyle(page);
  expect(reset.left).toBeCloseTo(60, 1);
  expect(reset.top).toBeCloseTo(60, 1);
  expect(reset.scale).toBeCloseTo(1, 2);
  await expect(page.locator('[data-testid="rose-saved-rotation"]')).toHaveText('0');

  // «حذف الموضع» يعيد الوردة إلى مرساة الاسم بحجم 1 ودوران 0، ويُحفظ.
  await longPressRose(page, layerSelector, 1);
  await page.locator('[data-testid="rose-badge-remove"]').click();
  await expect(saves(page)).toHaveText('2');
  await expect(editing(page)).toHaveText('no');
  const removed = await placementStyle(page);
  expect(removed.left).toBeCloseTo(anchor.x, 1);
  expect(removed.top).toBeCloseTo(anchor.y, 1);
  expect(removed.scale).toBeCloseTo(1, 2);
  await expect(page.locator('[data-testid="rose-saved-rotation"]')).toHaveText('0');
});
