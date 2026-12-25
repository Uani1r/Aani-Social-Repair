import { expect, test, type Page } from '@playwright/test';

// ============================================================================
// «الأسد الذهبي» + توحيد رسم الهدايا + سجل بلا إطار (Chromium وحده).
//
// يثبت على المتصفح الحقيقي (لا فحص نصوص):
//   1) الأسد الذهبي يظهر كهدية مستقلة في قائمة الهدايا بسعر 100 ونقاط 200.
//   2) SVG الأسد الأصلي: 7 عناصر path (8 أجزاء)، تدرج ذهبي بثلاث stops و3 animate (6.5s/
//      indefinite) بقيمها الأصلية، يتحرك فعلاً، شفاف، داخل حدود البطاقة بلا قصّ.
//   3) عند وجود نسختين (القائمة + السجل) معرفات SVG فريدة ولا تعارض تدرجات.
//   4) سجل الشعبة يعرض: رسم الأسد الحقيقي، صورة قلب الحقيقية عبر SignedImage،
//      والرمز الاحتياطي للوردة بلا صورة. لا يعتمد هذا الاختبار على Canvas
//      باقة ورد أو أنيميشنها.
//   5) لا مربع/بطاقة/دائرة/خلفية/إطار/ظل/زوايا مستديرة/إطار hover حول الهدية
//      في السجل؛ بينما خلفية نافذة السجل العامة باقية.
//   6) معلومات الصف (المرسل، الاسم، النقاط، التاريخ) والترتيب وpagination
//      (20 ثم 21 بعد «تحميل المزيد») سليمة بلا أخطاء صفحة.
// ============================================================================

const LION_NAME = 'الأسد الذهبي';
const LION_SVG = '[data-golden-lion-gift-animation]';
const LION_VISUAL = '[data-gift-visual="golden-lion"]';
const GRID_BUTTONS = '.popularity-sheet-panel div.grid.grid-cols-3 > button';
const SUMMARY = '.popularity-sheet-panel div.shrink-0.border-t.border-white\\/10';
const LOG_DIALOG = '[role="dialog"][aria-label="سجل وسم الشعبية"]';
const LOG_ROWS = `${LOG_DIALOG} ul > li`;

const EXPECTED_PATHS = [
  'M 164 166 C 174 146 184 126 196 108 C 206 94 226 84 252 80 C 232 94 214 114 202 138 C 192 152 178 160 164 166 Z',
  'M 206 146 C 210 118 232 96 266 94 C 296 92 322 104 344 124 C 362 140 384 152 414 156 C 384 162 356 154 334 140 C 306 122 276 116 248 124 C 232 128 218 136 206 146 Z',
  'M 234 146 C 266 136 306 140 342 154 C 378 168 408 192 428 218 C 414 214 398 208 386 208 C 410 240 422 288 418 342 C 406 302 384 258 346 226 C 344 252 340 278 328 298 C 328 262 316 222 288 196 C 278 186 262 178 248 170 C 242 162 238 154 234 146 Z',
  'M 184 176 L 210 182 L 204 190 L 178 188 Z',
  'M 108 196 C 118 192 128 190 136 192 L 134 212 C 134 226 146 234 166 236 L 184 240 C 174 246 158 246 142 242 L 122 238 L 116 244 L 114 220 C 114 210 112 202 108 196 Z',
  'M 114 268 L 128 282 L 146 280 L 166 268 L 198 256 L 216 256 C 232 242 242 224 238 206 C 236 198 230 192 222 188 C 246 178 274 184 292 202 C 304 214 310 228 314 242 C 304 234 292 226 282 222 C 296 242 296 270 284 292 C 270 318 240 330 218 346 C 194 364 178 386 176 418 C 154 398 148 368 158 340 C 166 318 184 304 196 288 C 190 280 180 278 168 282 L 148 292 L 144 302 L 122 296 L 112 282 Z',
  'M 314 282 C 324 314 312 346 288 368 C 266 388 236 398 218 424 C 206 442 200 458 190 468 C 180 464 186 446 184 428 C 182 406 192 384 212 368 C 234 350 264 344 286 324 C 302 310 310 296 314 282 Z',
];

test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
});

async function inspectLionVisual(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((svgElement) => {
    const svg = svgElement as SVGSVGElement;
    const wrapper = svg.closest('[data-gift-visual]') as HTMLElement | null;
    const rect = svg.getBoundingClientRect();
    const bbox = svg.getBBox();
    const stops = Array.from(svg.querySelectorAll('linearGradient stop'));
    const animations = Array.from(svg.querySelectorAll('animate'));
    const gradient = svg.querySelector('linearGradient') as SVGLinearGradientElement | null;
    const group = svg.querySelector('g');
    const style = window.getComputedStyle(svg);
    const wrapperStyle = wrapper ? window.getComputedStyle(wrapper) : null;
    return {
      viewBox: svg.getAttribute('viewBox'),
      role: svg.getAttribute('role'),
      ariaLabel: svg.getAttribute('aria-label'),
      svgId: svg.id,
      gradientId: gradient?.id ?? '',
      groupFill: group?.getAttribute('fill') ?? '',
      pathCount: svg.querySelectorAll('path').length,
      paths: Array.from(svg.querySelectorAll('path')).map((path) => path.getAttribute('d') ?? ''),
      stopColors: stops.map((stop) => stop.getAttribute('stop-color')),
      stopOffsets: stops.map((stop) => stop.getAttribute('offset')),
      animations: animations.map((animate) => ({
        attributeName: animate.getAttribute('attributeName'),
        values: animate.getAttribute('values'),
        dur: animate.getAttribute('dur'),
        repeatCount: animate.getAttribute('repeatCount'),
      })),
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      bbox: { x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height },
      background: style.backgroundColor,
      border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
      radius: style.borderRadius,
      boxShadow: style.boxShadow,
      wrapper: wrapper
        ? {
            tag: wrapper.tagName,
            background: wrapperStyle?.backgroundColor,
            border: `${wrapperStyle?.borderTopWidth} ${wrapperStyle?.borderTopStyle}`,
            radius: wrapperStyle?.borderRadius,
            boxShadow: wrapperStyle?.boxShadow,
          }
        : null,
      hasRasterImage: svg.querySelectorAll('img, image').length > 0,
    };
  });
}

test('الأسد الذهبي: SVG أصلي متحرك في القائمة، وتوحيد الرسم في السجل بلا إطار مع pagination سليم', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(`${error.name}: ${error.message}`));

  // صفحة اختبار مستقلة للأسد وحده: لا تحتوي «باقة ورد» ولا Canvas لها.
  await page.goto('/golden-lion-test.html', { waitUntil: 'domcontentloaded' });

  const dialog = page.locator('[role="dialog"][aria-label="وسم الشعبية"]');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#harness-status')).toHaveAttribute('data-ready', 'true');

  // 1) القائمة: «الأسد الذهبي» هدية مستقلة بSVG، بسعر 100، بلا صورة بديلة.
  //    نحده بالاسم داخل شبكة الكتالوج، فلا يعتمد الاختبار على ترتيب باقة ورد
  //    ولا على وجود Canvas الوردة.
  const buttons = page.locator(GRID_BUTTONS);
  const names = await buttons.evaluateAll(items =>
    items.map(item => (item.textContent ?? '').replace(/\s+/g, ' ').trim()),
  );
  for (const existing of ['وردة', 'قلب', 'النجوم', 'جوهرة', 'تاج ذهبي']) {
    expect(names.some(name => name.includes(existing))).toBe(true);
  }

  const lionButton = buttons.filter({ hasText: LION_NAME });
  await expect(lionButton).toHaveCount(1);
  await expect(lionButton).toContainText('100');
  await expect(lionButton).toBeEnabled();
  await expect(lionButton.locator(LION_VISUAL)).toHaveCount(1);
  await expect(lionButton.locator('img')).toHaveCount(0);
  await expect(lionButton.locator(LION_SVG)).toHaveCount(1);

  // 2) فحص SVG الأصلي: المسارات، القيم، الحركة، الخلفية الشفافة، وعدم القص.
  const lionInList = await inspectLionVisual(page, `${GRID_BUTTONS} ${LION_SVG}`);
  expect(lionInList.viewBox).toBe('0 0 500 500');
  expect(lionInList.role).toBe('img');
  expect(lionInList.ariaLabel).toBe('رسم متجه متحرك لرأس أسد هندسي ذهبي بروفيل جانبي');
  expect(lionInList.pathCount).toBe(7);
  expect(lionInList.paths).toEqual(EXPECTED_PATHS);
  expect(lionInList.stopOffsets).toEqual(['0%', '50%', '100%']);
  expect(lionInList.stopColors).toEqual(['#e8d084', '#c9ad5c', '#8f722d']);
  expect(lionInList.animations).toEqual([
    { attributeName: 'stop-color', values: '#e8d084;#f5e3a3;#c9ad5c;#e8d084', dur: '6.5s', repeatCount: 'indefinite' },
    { attributeName: 'stop-color', values: '#c9ad5c;#ebd58e;#8f722d;#c9ad5c', dur: '6.5s', repeatCount: 'indefinite' },
    { attributeName: 'stop-color', values: '#8f722d;#c9ad5c;#e8d084;#8f722d', dur: '6.5s', repeatCount: 'indefinite' },
  ]);
  expect(lionInList.groupFill).toBe(`url(#${lionInList.gradientId})`);
  expect(lionInList.gradientId).not.toBe('');
  expect(lionInList.hasRasterImage).toBe(false);
  // الرسم الأصلي كله داخل viewBox 0..500 بلا قصّ.
  expect(lionInList.bbox.x).toBeGreaterThanOrEqual(0);
  expect(lionInList.bbox.y).toBeGreaterThanOrEqual(0);
  expect(lionInList.bbox.x + lionInList.bbox.width).toBeLessThanOrEqual(500);
  expect(lionInList.bbox.y + lionInList.bbox.height).toBeLessThanOrEqual(500);
  expect(lionInList.background).toBe('rgba(0, 0, 0, 0)');
  expect(lionInList.border.startsWith('0px')).toBe(true);
  expect(lionInList.radius).toBe('0px');
  expect(lionInList.boxShadow).toBe('none');
  expect(lionInList.wrapper?.background).toBe('rgba(0, 0, 0, 0)');
  expect(lionInList.wrapper?.radius).toBe('0px');

  // حجم معاينة واضح داخل الخانة السابعة على عرض الهاتف (390px) بلا تجاوز حدود الزر.
  const lionButtonBox = await lionButton.boundingBox();
  expect(lionButtonBox).not.toBeNull();
  if (lionButtonBox) {
    expect(lionInList.rect.width).toBeGreaterThanOrEqual(80);
    expect(lionInList.rect.height).toBeGreaterThanOrEqual(80);
    expect(lionInList.rect.left).toBeGreaterThanOrEqual(lionButtonBox.x - 1);
    expect(lionInList.rect.top).toBeGreaterThanOrEqual(lionButtonBox.y - 1);
    expect(lionInList.rect.right).toBeLessThanOrEqual(lionButtonBox.x + lionButtonBox.width + 1);
    expect(lionInList.rect.bottom).toBeLessThanOrEqual(lionButtonBox.y + lionButtonBox.height + 1);
  }

  // الحركة مستمرة فعلاً: لون التوقف يتغيّر مع الزمن (SMIL animate).
  const stopColorBefore = await lionButton.locator(`${LION_SVG} linearGradient stop`).first().evaluate(
    element => window.getComputedStyle(element).stopColor,
  );
  await page.waitForTimeout(750);
  const stopColorAfter = await lionButton.locator(`${LION_SVG} linearGradient stop`).first().evaluate(
    element => window.getComputedStyle(element).stopColor,
  );
  expect(stopColorAfter).not.toBe(stopColorBefore);

  // اختيار الأسد الذهبي: الملخص يعرض 200 نقطة والسعر 100 والإرسال مفعّل.
  await lionButton.click();
  await expect(lionButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(SUMMARY)).toContainText(LION_NAME);
  await expect(page.locator(SUMMARY)).toContainText('200 نقطة شعبية للمستلم');
  await expect(page.locator(SUMMARY)).toContainText('السعر 100');
  await expect(page.getByRole('button', { name: /إرسال هدية/ })).toBeEnabled();
  await lionButton.click();

  // 3) فتح سجل وسم الشعبية: نسخة ثانية من الأسد مع القائمة => معرفات فريدة.
  await page.getByRole('button', { name: 'فتح سجل وسم الشعبية' }).click();
  const log = page.locator(LOG_DIALOG);
  await expect(log).toBeVisible();
  await expect(page.locator(`${LOG_ROWS}`)).toHaveCount(20);

  // خلفية نافذة السجل العامة باقية، والهدية وحدها بلا إطار.
  const logPanel = page.locator(`${LOG_DIALOG} section.popularity-sheet-panel`);
  const logPanelBackground = await logPanel.evaluate(element => window.getComputedStyle(element).backgroundColor);
  expect(logPanelBackground).toBe('rgb(18, 18, 20)');

  const rows = page.locator(LOG_ROWS);
  await expect(rows.nth(0)).toContainText('مرسل أول');
  await expect(rows.nth(0)).toContainText(`${LION_NAME} · 200 نقطة شعبية`);
  await expect(rows.nth(1)).toContainText('مرسل ثانٍ');
  await expect(rows.nth(1)).toContainText('قلب · 20 نقطة شعبية');
  await expect(rows.nth(2)).toContainText('مرسل أول');
  await expect(rows.nth(2)).toContainText('وردة · 10 نقطة شعبية');
  for (let index = 0; index < 4; index += 1) {
    const dateText = (await rows.nth(index).locator('p').last().textContent())?.trim() ?? '';
    expect(dateText.length, `تاريخ الصف ${index}`).toBeGreaterThan(0);
  }

  // أول صف: رسم الأسد الحقيقي المباشر.
  await expect(rows.nth(0).locator(LION_SVG)).toHaveCount(1);
  // ثاني صف: رسم «قلب» المزدوج (SVG) وليست صورة قديمة.
  const heartSvg = rows.nth(1).locator('[data-gift-visual="double-hearts"] svg');
  await expect(heartSvg).toHaveCount(1);
  await expect(rows.nth(1).locator('[data-gift-visual="image"] img')).toHaveCount(0);
  // ثالث صف: «وردة» بلا صورة => الرمز الاحتياطي فقط.
  await expect(rows.nth(2).locator('[data-gift-visual="fallback"]')).toHaveCount(1);
  await expect(rows.nth(2).locator('[data-gift-visual="fallback"] img, [data-gift-visual="fallback"] svg, [data-gift-visual="fallback"] canvas')).toHaveCount(0);

  // 4) إزالة المربع/البطاقة/الدائرة/الخلفية/الحدود/الظل/الزوايا/إطار hover حول الهدية.
  for (let index = 0; index < 4; index += 1) {
    const visual = rows.nth(index).locator('[data-gift-visual]');
    const styles = await visual.evaluate(element => {
      const wrapper = element.parentElement as HTMLElement;
      const style = window.getComputedStyle(element);
      const parentStyle = window.getComputedStyle(wrapper);
      const read = (css: CSSStyleDeclaration) => ({
        tag: css === style ? element.tagName : wrapper.tagName,
        background: css.backgroundColor,
        borderTop: `${css.borderTopWidth} ${css.borderTopStyle}`,
        borderRight: `${css.borderRightWidth} ${css.borderRightStyle}`,
        borderBottom: `${css.borderBottomWidth} ${css.borderBottomStyle}`,
        borderLeft: `${css.borderLeftWidth} ${css.borderLeftStyle}`,
        radius: css.borderRadius,
        shadow: css.boxShadow,
        outlineWidth: css.outlineWidth,
        outlineStyle: css.outlineStyle,
        cursor: css.cursor,
      });
      // hover على الصف لا يضيف إطاراً حول مساحة الهدية.
      const row = element.closest('li') as HTMLElement;
      row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      row.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      const afterHover = read(style);
      return { visual: read(style), wrapper: read(parentStyle), hover: afterHover };
    });
    for (const part of [styles.visual, styles.wrapper, styles.hover]) {
      expect(part.background, `خلفية شفافة للصف ${index}`).toBe('rgba(0, 0, 0, 0)');
      expect(part.borderTop.startsWith('0px')).toBe(true);
      expect(part.borderRight.startsWith('0px')).toBe(true);
      expect(part.borderBottom.startsWith('0px')).toBe(true);
      expect(part.borderLeft.startsWith('0px')).toBe(true);
      expect(part.radius).toBe('0px');
      expect(part.shadow).toBe('none');
      expect(part.outlineStyle === 'none' || part.outlineWidth === '0px', 'لا إطار outline حول الهدية').toBe(true);
      expect(part.tag).not.toBe('BUTTON');
    }
  }
  // لا بقايا أصناف الصندوق القديم لسجل الهدية (rounded-md / bg-[#151517] / إطار).
  const oldBoxCount = await log.locator('.rounded-md.bg-\\[\\#151517\\], .h-8.w-8.rounded-md, .border-\\[\\#2A2A2E\\]').count();
  expect(oldBoxCount).toBe(0);

  // 5) نسختان من الأسد في DOM الآن: المعرفات فريدة وكل تدرج مرتبط بنسخته.
  await expect(page.locator(LION_SVG)).toHaveCount(2);
  const idInfo = await page.evaluate(() => {
    const svgs = Array.from(document.querySelectorAll('[data-golden-lion-gift-animation]')) as SVGSVGElement[];
    const ids: string[] = [];
    const gradients: string[] = [];
    const links: { gradientId: string; groupFill: string; svgId: string }[] = [];
    for (const svg of svgs) {
      if (svg.id) ids.push(svg.id);
      const gradient = svg.querySelector('linearGradient');
      if (gradient?.id) {
        ids.push(gradient.id);
        gradients.push(gradient.id);
      }
      const group = svg.querySelector('g');
      links.push({
        svgId: svg.id,
        gradientId: gradient?.id ?? '',
        groupFill: group?.getAttribute('fill') ?? '',
      });
      for (const element of Array.from(svg.querySelectorAll('[id]'))) {
        if (element !== svg && element !== gradient) ids.push(element.id);
      }
    }
    return {
      count: svgs.length,
      ids,
      uniqueIds: new Set(ids).size,
      uniqueGradients: new Set(gradients).size,
      gradients,
      links,
      duplicateDocumentIds: Array.from(document.querySelectorAll('[id]'))
        .map(element => element.id)
        .filter((id, index, all) => all.indexOf(id) !== index),
    };
  });
  expect(idInfo.count).toBeGreaterThanOrEqual(2);
  expect(idInfo.uniqueIds).toBe(idInfo.ids.length);
  expect(idInfo.gradients).toHaveLength(2);
  expect(idInfo.uniqueGradients).toBe(2);
  for (const link of idInfo.links) {
    expect(link.gradientId).not.toBe('');
    expect(link.groupFill).toBe(`url(#${link.gradientId})`);
  }
  expect(idInfo.duplicateDocumentIds).toEqual([]);

  // نسخة السجل من الأسد هي أيضاً مباشرة شفافة وبلا إطار.
  const lionInLog = await inspectLionVisual(page, `${LOG_DIALOG} ${LION_SVG}`);
  expect(lionInLog.background).toBe('rgba(0, 0, 0, 0)');
  expect(lionInLog.radius).toBe('0px');
  expect(lionInLog.wrapper?.background).toBe('rgba(0, 0, 0, 0)');
  expect(lionInLog.wrapper?.radius).toBe('0px');

  // 6) الترقيم: زر «تحميل المزيد» يجلب الصفحة الثانية (21) ويحافظ على الترتيب والبيانات.
  await expect(page.locator(`${LOG_DIALOG} button`, { hasText: 'تحميل المزيد' })).toBeVisible();
  await page.locator(`${LOG_DIALOG} button`, { hasText: 'تحميل المزيد' }).click();
  await expect(rows).toHaveCount(21);
  await expect(rows.nth(0)).toContainText(`${LION_NAME} · 200 نقطة شعبية`);
  await expect(rows.nth(1)).toContainText('قلب · 20 نقطة شعبية');
  await expect(rows.nth(2)).toContainText('وردة · 10 نقطة شعبية');
  await expect(rows.nth(20)).toContainText('النجوم · 30 نقطة شعبية');
  await expect(page.locator(`${LOG_DIALOG} button`, { hasText: 'تحميل المزيد' })).toHaveCount(0);
  // عدّاد الهدايا المستلمة في النافذة الأم بقي 21 (لا تصفية ولا حذف).
  await expect(dialog).toContainText('21 هدية مستلمة');

  expect(pageErrors).toEqual([]);
});

test('الهدية المميزة: رسم وحده في منتصف النافذة، اختفاء بعد 2200ms، وإعادة ظهور عند إعادة الفتح', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(`${error.name}: ${error.message}`));

  await page.goto('/golden-lion-test.html', { waitUntil: 'domcontentloaded' });
  const dialog = page.locator('[role="dialog"][aria-label="وسم الشعبية"]');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#harness-status')).toHaveAttribute('data-ready', 'true');

  const featured = page.locator('[data-featured-popularity-gift]');
  await expect(featured).toBeVisible();
  // wait for animation to reach center keyframe (20% of 2200ms) before measuring
  await page.waitForTimeout(440);
  // data-gift-id corresponds to highest-value received gift (lion, 200 pts).
  await expect(featured).toHaveAttribute('data-gift-id', 'gift-golden-lion');
  // non-interactive
  const pe = await featured.evaluate(el => window.getComputedStyle(el).pointerEvents);
  expect(pe).toBe('none');
  // no text
  const text = (await featured.textContent())?.trim() ?? '';
  expect(text).toBe('');
  // center of window
  const box = await featured.boundingBox();
  const vp = page.viewportSize()!;
  expect(box).not.toBeNull();
  if (box) {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    expect(Math.abs(cx - vp.width / 2)).toBeLessThanOrEqual(15);
    expect(Math.abs(cy - vp.height / 2)).toBeLessThanOrEqual(15);
  }
  // GiftVisual rendered
  await expect(featured.locator('[data-gift-visual]')).toHaveCount(1);

  // auto-hide after 2200ms (already waited 440ms)
  await page.waitForTimeout(2600);
  await expect(featured).toHaveCount(0);

  // close then reopen -> reappears
  await page.getByRole('button', { name: 'إغلاق وسم الشعبية' }).click();
  await page.waitForTimeout(450);
  await page.locator('#harness-reopen').click({ force: true });
  const featured2 = page.locator('[data-featured-popularity-gift]');
  await expect(featured2).toBeVisible();
  await expect(featured2).toHaveAttribute('data-gift-id', 'gift-golden-lion');

  expect(pageErrors).toEqual([]);
});

test('الزرين (شحن واكسب مجاناً): تساوي الارتفاع والعرض والمحاذاة', async ({ page }) => {
  await page.goto('/golden-lion-test.html', { waitUntil: 'domcontentloaded' });
  const dialog = page.locator('[role="dialog"][aria-label="وسم الشعبية"]');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#harness-status')).toHaveAttribute('data-ready', 'true');

  // recharge button contains "شحن"
  const recharge = page.locator('button.popularity-action-button').filter({ hasText: 'شحن' }).first();
  const earn = page.locator('button.popularity-action-button').filter({ hasText: 'اكسب مجاناً' }).first();
  await expect(recharge).toBeVisible();
  await expect(earn).toBeVisible();

  const rBox = await recharge.boundingBox();
  const eBox = await earn.boundingBox();
  expect(rBox).not.toBeNull();
  expect(eBox).not.toBeNull();
  if (rBox && eBox) {
    expect(Math.abs(rBox.height - eBox.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(rBox.width - eBox.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(rBox.y - eBox.y)).toBeLessThanOrEqual(1);
  }
  // shared class
  await expect(recharge).toHaveClass(/popularity-action-button/);
  await expect(earn).toHaveClass(/popularity-action-button/);
});

test('المالك: لا شبكة هدايا ولا اختيار ولا إرسال، والزائر: إهداء طبيعي', async ({ page }) => {
  // Owner scenario
  await page.goto('/golden-lion-owner-test.html', { waitUntil: 'domcontentloaded' });
  const dialog = page.locator('[role="dialog"][aria-label="وسم الشعبية"]');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#harness-status')).toHaveAttribute('data-ready', 'true');

  // no gift grid
  await expect(page.locator('div.grid.grid-cols-3')).toHaveCount(0);
  // no send button text
  await expect(page.getByRole('button', { name: /إرسال هدية/ })).toHaveCount(0);
  // recharge/earn buttons still visible (owner has balance UI)
  // featured gift still may show (owner's own received gifts)
  // balance visible
  await expect(page.locator('[data-wallet-balance]')).toBeVisible();

  // Visitor scenario (original harness) can select and see send button
  await page.goto('/golden-lion-test.html', { waitUntil: 'domcontentloaded' });
  const dialog2 = page.locator('[role="dialog"][aria-label="وسم الشعبية"]');
  await expect(dialog2).toBeVisible();
  await expect(page.locator('#harness-status')).toHaveAttribute('data-ready', 'true');
  const lionButton = page.locator('.popularity-sheet-panel div.grid.grid-cols-3 > button').filter({ hasText: 'الأسد الذهبي' });
  await expect(lionButton).toBeVisible();
  await lionButton.click();
  await expect(lionButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /إرسال هدية/ })).toBeEnabled();
});
