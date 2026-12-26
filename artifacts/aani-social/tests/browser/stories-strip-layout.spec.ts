import { expect, test, type Page } from '@playwright/test';

// ============================================================================
// شريط القصص في الرئيسية: رفع الشريط وتقليل الفراغ، توحيد ارتفاع العناصر
// وإحداثي أعلى الحلقات، إخفاء اسم المستخدم وعرض الاسم الحقيقي مختصراً إلى أول
// كلمتين، وإبقاء شارة التوثيق بلا إزاحة الدائرة أو تغيير ارتفاع العنصر.
// المكوّنات حقيقية (UnifiedTopBar + StoriesStrip) والأنماط حقيقية (index.css).
// ============================================================================

const HARNESS_URL = '/stories-strip-test.html';
const FOLLOWING_NAMES = ['محمد عباس', 'سارة', 'John Alexander'] as const;
const HIDDEN_USERNAMES = ['mohammed_abbas_k', 'sara_single', 'john_smith_verified', 'me_username'];

type Rect = { top: number; bottom: number; left: number; right: number; width: number; height: number };

async function openHarness(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(HARNESS_URL, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.unified-story-strip')).toBeVisible({ timeout: 20_000 });
  // لا تُقس قبل تطبيق أنماط التطبيق فعلاً (Tailwind + index.css)؛ في WebKit قد
  // يُقاس هامش body الافتراضي 8px قبل وصول الأنماط فتختلف المواضع والأحجام.
  await expect.poll(
    () => page.evaluate(() => {
      const strip = document.querySelector<HTMLElement>('.unified-story-strip');
      return getComputedStyle(document.body).marginTop === '0px'
        && Boolean(strip)
        && getComputedStyle(strip as HTMLElement).width !== 'auto';
    }),
    { timeout: 20_000 },
  ).toBe(true);
  await expect(page.locator('.unified-story-ring')).toHaveCount(4);
}

async function ringsRect(page: Page): Promise<Rect[]> {
  return await page.locator('.unified-story-ring').evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        width: rect.width,
        height: rect.height,
      };
    }),
  );
}

test('«قصتك» وقصص المتابَعين على إحداثي top واحد لحلقات الصور', async ({ page }) => {
  await openHarness(page);
  const rings = await ringsRect(page);
  expect(rings).toHaveLength(4);
  const tops = rings.map(ring => ring.top);
  for (const top of tops) {
    expect(Math.abs(top - tops[0])).toBeLessThanOrEqual(0.5);
  }
  // «قصتك» هي العنصر الأول (RTL) ولها الحلقة نفسها في المستوى.
  const firstItem = page.locator('.unified-story-item').first();
  await expect(firstItem.locator('.unified-story-label')).toHaveText('قصتك');
  const firstRingTop = await firstItem.locator('.unified-story-ring').evaluate(
    node => node.getBoundingClientRect().top,
  );
  expect(Math.abs(firstRingTop - tops[0])).toBeLessThanOrEqual(0.5);
  test.info().annotations.push({ type: 'ring-tops', description: tops.join(', ') });
});

test('جميع الحلقات بالعرض والارتفاع نفسيهما (68×68)', async ({ page }) => {
  await openHarness(page);
  const rings = await ringsRect(page);
  for (const ring of rings) {
    expect(ring.width).toBe(68);
    expect(ring.height).toBe(68);
  }
  const widths = new Set(rings.map(ring => ring.width));
  const heights = new Set(rings.map(ring => ring.height));
  expect(widths.size).toBe(1);
  expect(heights.size).toBe(1);
});

test('اسم المستخدم غير ظاهر إطلاقاً في شريط القصص', async ({ page }) => {
  await openHarness(page);
  await expect(page.locator('.unified-story-username')).toHaveCount(0);
  const stripText = await page.locator('.unified-story-strip').innerText();
  for (const username of HIDDEN_USERNAMES) {
    expect(stripText).not.toContain(username);
  }
  const displayed = await page.locator('.unified-story-identity .unified-story-name').allInnerTexts();
  expect(displayed).toEqual(expect.arrayContaining([...FOLLOWING_NAMES]));
});

test('الاسم الطويل يُختصر إلى أول كلمتين فقط', async ({ page }) => {
  await openHarness(page);
  const names = await page.locator('.unified-story-identity .unified-story-name').allInnerTexts();
  expect(names).toContain('محمد عباس');
  expect(names).toContain('John Alexander');
  expect(names.join(' | ')).not.toContain('عبدالكاظم');
  expect(names.join(' | ')).not.toContain('Smith');

  // النص محصور بعرض الدائرة مع نقاط الحذف عند الحاجة.
  const style = await page
    .locator('.unified-story-identity .unified-story-name')
    .first()
    .evaluate((node) => {
      const computed = window.getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return {
        overflow: computed.overflow,
        textOverflow: computed.textOverflow,
        whiteSpace: computed.whiteSpace,
        width: computed.width,
        rectWidth: rect.width,
      };
    });
  expect(style.overflow).toBe('hidden');
  expect(style.textOverflow).toBe('ellipsis');
  expect(style.whiteSpace).toBe('nowrap');
  expect(style.width).toBe('68px');
  expect(style.rectWidth).toBeLessThanOrEqual(68);
});

test('الاسم المكوّن من كلمة واحدة يظهر كاملاً', async ({ page }) => {
  await openHarness(page);
  const singleWordItem = page.locator('.unified-story-item').filter({
    has: page.locator('.unified-story-name', { hasText: 'سارة' }),
  });
  await expect(singleWordItem).toHaveCount(1);
  await expect(singleWordItem.locator('.unified-story-name')).toHaveText('سارة');
});

test('شارة التوثيق تبقى ظاهرة للحساب الموثق ولا تغيّر ارتفاع العنصر أو موضع الدائرة', async ({ page }) => {
  await openHarness(page);
  const verifiedItem = page.locator('.unified-story-item').filter({
    has: page.locator('.unified-story-name', { hasText: 'John Alexander' }),
  });
  await expect(verifiedItem).toHaveCount(1);
  await expect(verifiedItem.locator('.user-identity-badge')).toHaveCount(1);
  await expect(verifiedItem.locator('.user-identity-badge')).toBeVisible();

  const unverifiedItem = page.locator('.unified-story-item').filter({
    has: page.locator('.unified-story-name', { hasText: 'سارة' }),
  });
  await expect(unverifiedItem.locator('.user-identity-badge')).toHaveCount(0);

  const verifiedHeight = await verifiedItem.evaluate(node => node.getBoundingClientRect().height);
  const unverifiedHeight = await unverifiedItem.evaluate(node => node.getBoundingClientRect().height);
  expect(verifiedHeight).toBe(unverifiedHeight);

  const verifiedRingTop = await verifiedItem.locator('.unified-story-ring').evaluate(
    node => node.getBoundingClientRect().top,
  );
  const unverifiedRingTop = await unverifiedItem.locator('.unified-story-ring').evaluate(
    node => node.getBoundingClientRect().top,
  );
  expect(Math.abs(verifiedRingTop - unverifiedRingTop)).toBeLessThanOrEqual(0.5);
  // صف الاسم وارتفاعه ثابتان مع الشارة وبدونها.
  const identityHeights = await page.locator('.unified-story-identity').evaluateAll(
    nodes => nodes.map(node => node.getBoundingClientRect().height),
  );
  for (const height of identityHeights) expect(height).toBe(18);
});

test('صورة قصة الشخص الآخر تملأ 68×68 مثل «قصتك» ولا يتغير حجم الحلقة أو ترتيب القصص', async ({ page }) => {
  await openHarness(page);
  // صورة «قصتك» وكل صور المتابَعين كلها 68×68 داخل حلقات 68×68.
  const ownAvatar = await page.locator('.unified-story-item').first().locator('.unified-story-avatar img').evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  expect(ownAvatar.width).toBe(68);
  expect(ownAvatar.height).toBe(68);

  const innerBoxes = await page.locator('.unified-story-avatar-inner').evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      const child = node.firstElementChild as HTMLElement | null;
      const childRect = child?.getBoundingClientRect();
      return {
        width: rect.width,
        height: rect.height,
        childWidth: childRect?.width ?? 0,
        childHeight: childRect?.height ?? 0,
        childTag: child?.tagName ?? '',
      };
    }),
  );
  expect(innerBoxes).toHaveLength(3);
  for (const box of innerBoxes) {
    expect(box.width).toBe(68);
    expect(box.height).toBe(68);
    expect(box.childWidth).toBe(68);
    expect(box.childHeight).toBe(68);
    expect(['IMG', 'SPAN']).toContain(box.childTag);
  }

  // حجم الحلقة ثابت 68×68 وترتيب العناصر لم يتغير.
  const rings = await ringsRect(page);
  expect(rings).toHaveLength(4);
  for (const ring of rings) {
    expect(ring.width).toBe(68);
    expect(ring.height).toBe(68);
  }
  const labels = await page.locator('.unified-story-item').evaluateAll(nodes =>
    nodes.map(node => (node.querySelector('.unified-story-label, .unified-story-name')?.textContent ?? '').trim()),
  );
  expect(labels).toEqual(['قصتك', 'محمد عباس', 'سارة', 'John Alexander']);
});

test('تقليل الفراغ لا يجعل القصص تتداخل مع الهيدر ولا يمس مساحة الأمان', async ({ page }) => {
  await openHarness(page);
  const header = await page.locator('.unified-top-header').evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, height: rect.height };
  });
  const strip = await page.locator('.unified-stories-content').evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const computed = window.getComputedStyle(node);
    return {
      top: rect.top,
      paddingTop: computed.paddingTop,
      boxSizing: computed.boxSizing,
    };
  });
  const rings = await ringsRect(page);

  // الهيدر يبدأ من أعلى الشاشة ويحتفظ بمساحة الأمان وارتفاعه الأدنى (68px).
  expect(header.top).toBe(0);
  expect(header.height).toBeGreaterThanOrEqual(68);

  // الحشو العلوي داخل منطقة القصص هو 3px فقط، والشريط كله أسفل الهيدر.
  expect(strip.paddingTop).toBe('3px');
  expect(strip.top).toBeGreaterThanOrEqual(header.bottom - 0.5);

  // لا حلقة تتداخل مع الهيدر أو مع مساحة الأمان، والفراغ الفعلي صغير.
  for (const ring of rings) {
    expect(ring.top).toBeGreaterThanOrEqual(header.bottom);
    expect(ring.bottom).toBeGreaterThan(ring.top);
  }
  const gap = rings[0].top - header.bottom;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(8);
  test.info().annotations.push({
    type: 'stories-gap',
    description: `headerBottom=${header.bottom.toFixed(2)} ringTop=${rings[0].top.toFixed(2)} gapBefore=12 gapAfter=${gap.toFixed(2)}`,
  });
});
