import { expect, test, type Page } from '@playwright/test';

const FEED_PAGE = '[data-testid="feed-rendering"]';
const REELS_PAGE = '[data-testid="reels-rendering"]';

async function openRendering(page: Page, path = '/rendering/feed'): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto(path, { waitUntil: 'domcontentloaded' });
}

function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e: Error) => errors.push(e.message));
  return errors;
}

async function centerOf(locator: any): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('element has no bounding box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function doubleTapAt(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(80);
  await page.mouse.down();
  await page.mouse.up();
}

async function dragAt(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 6 });
  await page.mouse.up();
}

test.describe('الضغط المزدوج للإعجاب وملف صاحب الريل', () => {
  test('الضغط مرة واحدة على الصورة لا يضع إعجاباً', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openRendering(page);
    await expect(page.locator(FEED_PAGE)).toBeVisible({ timeout: 30_000 });
    const surface = page.locator('[data-aani-like-surface]').first();
    await expect(surface).toBeVisible({ timeout: 30_000 });
    const { x, y } = await centerOf(surface);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(400);
    await expect(page.locator('button[aria-label="إلغاء الإعجاب"]')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('ضغطتان متتاليتان على صورة المنشور ينتجان إعجاباً واحداً', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openRendering(page);
    await expect(page.locator(FEED_PAGE)).toBeVisible({ timeout: 30_000 });
    const surface = page.locator('[data-aani-like-surface]').first();
    await expect(surface).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('button[aria-label="إلغاء الإعجاب"]')).toHaveCount(0);
    const { x, y } = await centerOf(surface);
    await doubleTapAt(page, x, y);
    await expect(page.locator('button[aria-label="إلغاء الإعجاب"]')).toHaveCount(1, { timeout: 5_000 });
    // second double-tap must not create another like (count stays 1)
    await doubleTapAt(page, x, y);
    await page.waitForTimeout(400);
    await expect(page.locator('button[aria-label="إلغاء الإعجاب"]')).toHaveCount(1);
    expect(pageErrors).toEqual([]);
  });

  test('ضغطتان متتاليتان على ريل في التغذية ينتجان إعجاباً واحداً', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openRendering(page);
    await expect(page.locator(FEED_PAGE)).toBeVisible({ timeout: 30_000 });
    const surface = page.locator('[data-aani-like-surface]').nth(1);
    await expect(surface).toBeVisible({ timeout: 30_000 });
    await surface.scrollIntoViewIfNeeded();
    await expect(page.locator('button[aria-label="إلغاء الإعجاب"]')).toHaveCount(0);
    const { x, y } = await centerOf(surface);
    await doubleTapAt(page, x, y);
    await expect(page.locator('button[aria-label="إلغاء الإعجاب"]')).toHaveCount(1, { timeout: 5_000 });
    expect(pageErrors).toEqual([]);
  });

  test('ضغطتان متتاليتان على الريل (ReelSlide) ينتجان إعجاباً واحداً', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openRendering(page, '/rendering/reels');
    await expect(page.locator(REELS_PAGE)).toBeVisible({ timeout: 30_000 });
    const surface = page.locator(`${REELS_PAGE} [data-aani-like-surface]`).first();
    await expect(surface).toBeVisible({ timeout: 30_000 });
    const reelLike = page.locator(`${REELS_PAGE} button[aria-label="إلغاء الإعجاب"]`);
    await expect(reelLike).toHaveCount(0);
    const { x, y } = await centerOf(surface);
    await doubleTapAt(page, x, y);
    await expect(reelLike).toHaveCount(1, { timeout: 5_000 });
    expect(pageErrors).toEqual([]);
  });

  test('الإعجاب الموجود مسبقاً لا يُلغى بالضغط المزدوج', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openRendering(page);
    await expect(page.locator(FEED_PAGE)).toBeVisible({ timeout: 30_000 });
    const surface = page.locator('[data-aani-like-surface]').first();
    await expect(surface).toBeVisible({ timeout: 30_000 });
    await surface.scrollIntoViewIfNeeded();
    const { x, y } = await centerOf(surface);
    await doubleTapAt(page, x, y);
    await expect(page.locator('button[aria-label="إلغاء الإعجاب"]')).toHaveCount(1, { timeout: 5_000 });
    // second double-tap must not remove the existing like
    await doubleTapAt(page, x, y);
    await page.waitForTimeout(400);
    await expect(page.locator('button[aria-label="إلغاء الإعجاب"]')).toHaveCount(1);
    expect(pageErrors).toEqual([]);
  });

  test('السحب (drag) لا ينتج إعجاباً', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openRendering(page);
    await expect(page.locator(FEED_PAGE)).toBeVisible({ timeout: 30_000 });
    const surface = page.locator('[data-aani-like-surface]').first();
    await expect(surface).toBeVisible({ timeout: 30_000 });
    const { x, y } = await centerOf(surface);
    await dragAt(page, x, y);
    await page.waitForTimeout(400);
    await expect(page.locator('button[aria-label="إلغاء الإعجاب"]')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('الضغط على صورة صاحب الريل يفتح /profile/{post.user_id} فعلياً', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    await openRendering(page, '/rendering/reels');
    await expect(page.locator(REELS_PAGE)).toBeVisible({ timeout: 30_000 });
    const link = page.locator(`${REELS_PAGE} a[href*="/profile/"]`).first();
    await expect(link).toBeVisible({ timeout: 30_000 });
    const href = await link.getAttribute('href');
    expect(href).toBeTruthy();
    expect(href).toContain('/profile/');
    await link.click();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 10_000 }).toBe(href);
    expect(pageErrors).toEqual([]);
  });
});
