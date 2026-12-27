import { test, expect, type Page } from '@playwright/test';

/**
 * Suggestion card avatar proof in a real browser.
 *
 * The harness mounts the real UserSuggestionCard with the real SignedImage and
 * the app's real avatar URL formats; this spec answers the image requests
 * itself, so a passing assertion means the <img> actually decoded a picture
 * (naturalWidth > 0) and not just that a source string was rendered.
 */

const FIXTURE = 'public/story-media-test/square-1x1.svg';
const IMAGEKIT_AVATAR = 'https://ik.imagekit.io/anisocial/aani/u-imagekit/profile/avatar.webp';
const STORAGE_AVATAR =
  'https://auqqqwfjxrxizlmeweka.supabase.co/storage/v1/object/public/aani-media/u-storage/profile/avatar.webp';
const STORAGE_PATH_AVATAR = 'u-path/profile/avatar.webp';

const serveFixture = (route: Parameters<Parameters<Page['route']>[1]>[0]) =>
  route.fulfill({ path: FIXTURE, contentType: 'image/svg+xml' });

async function routeAvatars(page: Page) {
  await page.route('https://ik.imagekit.io/**', route => (
    route.request().url().includes('/u-broken/')
      ? route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' })
      : serveFixture(route)
  ));
  await page.route(
    'https://auqqqwfjxrxizlmeweka.supabase.co/storage/v1/object/public/aani-media/**',
    serveFixture,
  );
  await page.route('**/u-path/profile/avatar.webp', serveFixture);
  // The storage path resolves against the harness origin.
  await page.route('**/u-path/**', serveFixture);
}

async function avatarOf(page: Page, id: string) {
  return page.locator(`[data-suggestion-id="${id}"]`);
}

async function waitForDecodedImage(page: Page, id: string, expectedSource: string) {
  const card = await avatarOf(page, id);
  const image = card.locator('img');
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('data-aani-media-state', 'ready');
  await expect.poll(async () => image.evaluate(element => (element as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  const source = await image.evaluate(element => (element as HTMLImageElement).currentSrc || element.src);
  expect(source).toContain(expectedSource);
  const box = await image.boundingBox();
  expect(box?.width).toBe(44);
  expect(box?.height).toBe(44);
  const objectFit = await image.evaluate(element => getComputedStyle(element).objectFit);
  expect(objectFit).toBe('cover');
}

test.beforeEach(async ({ page }) => {
  await routeAvatars(page);
  await page.goto('/suggestions-avatar-test.html');
});

test('صورة الاقتراح من رابط ImageKit تُعرض فعلياً داخل البطاقة', async ({ page }) => {
  await waitForDecodedImage(page, 'imagekit-user', 'ik.imagekit.io/anisocial/aani/u-imagekit/profile/avatar.webp');
  const card = await avatarOf(page, 'imagekit-user');
  await expect(card.locator('svg.lucide-user-round')).toHaveCount(0);
});

test('صورة الاقتراح من رابط تخزين Supabase تُعرض فعلياً داخل البطاقة', async ({ page }) => {
  await waitForDecodedImage(page, 'storage-user', 'auqqqwfjxrxizlmeweka.supabase.co/storage/v1/object/public/aani-media/u-storage/profile/avatar.webp');
  const card = await avatarOf(page, 'storage-user');
  await expect(card.locator('svg.lucide-user-round')).toHaveCount(0);
});

test('صورة الاقتراح من مسار تخزين داخلي تُعرض فعلياً داخل البطاقة', async ({ page }) => {
  await waitForDecodedImage(page, 'storage-path-user', 'u-path/profile/avatar.webp');
  const card = await avatarOf(page, 'storage-path-user');
  await expect(card.locator('svg.lucide-user-round')).toHaveCount(0);
});

test('صورة الاقتراح من رابط ImageKit بتوقيع مخزَّن منتهٍ تُعرض فعلياً', async ({ page }) => {
  await waitForDecodedImage(page, 'expired-signature-user', 'ik.imagekit.io/anisocial/aani/u-signed/profile/avatar.webp');
  const card = await avatarOf(page, 'expired-signature-user');
  await expect(card.locator('svg.lucide-user-round')).toHaveCount(0);
});

test('غياب الصورة يُبقي البديل الحالي (أيقونة المستخدم)', async ({ page }) => {
  const card = await avatarOf(page, 'no-avatar-user');
  await expect(card.locator('svg.lucide-user-round')).toHaveCount(1);
  await expect(card.locator('img')).toHaveCount(0);
});

test('فشل تحميل الصورة يُبقي البديل الحالي بلا صورة مكسورة ظاهرة', async ({ page }) => {
  const card = await avatarOf(page, 'broken-user');
  await expect(card.locator('svg.lucide-user-round')).toHaveCount(1, { timeout: 10_000 });
  await expect(card.locator('img')).toHaveCount(0);
});
