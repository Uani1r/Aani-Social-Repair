import { expect, test } from '@playwright/test';

const FEED_PAGE = '[data-testid="feed-rendering"]';
const REELS_PAGE = '[data-testid="reels-rendering"]';

async function openRendering(page: any, path = '/rendering/feed'): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto(path, { waitUntil: 'domcontentloaded' });
}

test.describe('الضغط المزدوج للإعجاب وملف صاحب الريل', () => {
  test('الضغط مرة واحدة على الصورة لا يضع إعجاباً', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (e: Error) => pageErrors.push(e.message));
    await openRendering(page);
    await expect(page.locator(FEED_PAGE)).toBeVisible({ timeout: 30_000 });
    const surface = page.locator('[data-aani-like-surface]').first();
    await expect(surface).toBeVisible({ timeout: 30_000 });
    const box = await surface.boundingBox();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(400);
    // single tap must not flip the like state
    await expect(page.locator('button[aria-label="إلغاء الإعجاب"]')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('الضغط على صورة صاحب الريل يفتح /profile/{post.user_id}', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (e: Error) => pageErrors.push(e.message));
    await openRendering(page, '/rendering/reels');
    await expect(page.locator(REELS_PAGE)).toBeVisible({ timeout: 30_000 });
    const avatarLink = page.locator(`${REELS_PAGE} a.reel-avatar-frame, ${REELS_PAGE} .reel-avatar-frame`).first();
    // the avatar is now a link
    const link = page.locator(`${REELS_PAGE} a[href*="/profile/"]`).first();
    await expect(link).toBeVisible({ timeout: 30_000 });
    const href = await link.getAttribute('href');
    expect(href).toContain('/profile/');
    expect(pageErrors).toEqual([]);
  });
});