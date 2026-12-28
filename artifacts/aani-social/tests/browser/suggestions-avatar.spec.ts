import { expect, test, type Page } from '@playwright/test';

import {
  buildShellFixture,
  cardsOf,
  imageKitAvatarUrl,
  installSuggestionsShellFixture,
  openNotificationsFromShell,
  openSuggestionsTab,
  openShell,
  signedImageKitAvatarUrl,
  storageAvatarUrl,
  suggestionCalls,
} from './suggestionsShellFixture';

// ============================================================================
// Suggested-account avatar proof through the Shell + NotificationsModal:
//   - the suggestion rows come from the in-memory test fixture (appRuntimeClient),
//     which answers the aani_get_user_suggestions client call; this is NOT a real
//     Supabase/production connection, and /api/media/imagekit-sign is intercepted
//     here. The real signing API route is exercised separately by
//     artifacts/api-server/src/routes/imagekitSign.integration.test.ts;
//   - the card mounts the app's avatar media path (useMediaUrlState);
//   - a raw unsigned ImageKit URL returns 403, the app asks the signer and the
//     decoded image is the signed URL (naturalWidth > 0), not the fallback.
// ============================================================================

async function decodedImageOf(page: Page) {
  const card = cardsOf(page).nth(0);
  const image = card.locator('img');
  await expect(image).toHaveCount(1, { timeout: 10_000 });
  await expect(image).toHaveAttribute('data-aani-media-state', 'ready', { timeout: 10_000 });
  await expect.poll(async () => image.evaluate(element => (element as HTMLImageElement).naturalWidth), {
    timeout: 10_000,
  }).toBeGreaterThan(0);
  return card;
}

test('الصورة الشخصية للاقتراح تُعرض فعلياً عبر RPC ثم توقيع ImageKit وفك الترميز', async ({ page }) => {
  const fixture = buildShellFixture({ firstAvatar: 'imagekit-signable' });
  const rows = fixture.rows as Array<Record<string, unknown>>;
  const firstId = String(rows[0].id);
  expect(rows[0].avatar_url).toBe(imageKitAvatarUrl(firstId));
  await installSuggestionsShellFixture(page, fixture);
  await openShell(page);
  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);
  await expect.poll(async () => (await suggestionCalls(page)).length).toBeGreaterThan(0);
  expect((await suggestionCalls(page))[0].offset).toBe(0);

  const card = await decodedImageOf(page);
  await expect(card.locator('svg[viewBox="0 0 100 100"]')).toHaveCount(0);
  const image = card.locator('img');
  const source = await image.evaluate(element => (element as HTMLImageElement).currentSrc || element.src);
  expect(source).toContain(signedImageKitAvatarUrl(firstId).split('?')[0]);
  expect(source).toContain('ik-t=4102444800');
  expect(source).toContain('ik-s=');
  const box = await image.boundingBox();
  expect(box?.width).toBe(44);
  expect(box?.height).toBe(44);
});

test('الصورة الشخصية للاقتراح من تخزين Supabase تُوقَّع وتُعرض فعلياً', async ({ page }) => {
  const fixture = buildShellFixture({ firstAvatar: 'storage' });
  const rows = fixture.rows as Array<Record<string, unknown>>;
  expect(rows[0].avatar_url).toBe(storageAvatarUrl(String(rows[0].id)));
  await installSuggestionsShellFixture(page, fixture);
  await openShell(page);
  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);

  const card = await decodedImageOf(page);
  await expect(card.locator('svg[viewBox="0 0 100 100"]')).toHaveCount(0);
  const source = await card.locator('img').evaluate(element => (element as HTMLImageElement).currentSrc || element.src);
  expect(source).toBe('https://storage.test.invalid/signed');
});

test('فشل توقيع ImageKit يُبقي البديل بلا صورة مكسورة', async ({ page }) => {
  await installSuggestionsShellFixture(
    page,
    buildShellFixture({ firstAvatar: 'imagekit-signable' }),
    { imageKitSignFails: true },
  );
  await openShell(page);
  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);

  const card = cardsOf(page).nth(0);
  await expect(card.locator('svg[viewBox="0 0 100 100"]')).toHaveCount(1, { timeout: 10_000 });
  await expect(card.locator('img')).toHaveCount(0);
});

test('فشل توقيع تخزين Supabase يُبقي البديل بلا صورة مكسورة', async ({ page }) => {
  await installSuggestionsShellFixture(
    page,
    buildShellFixture({ firstAvatar: 'storage' }),
    { storageSignFails: true },
  );
  await openShell(page);
  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);

  const card = cardsOf(page).nth(0);
  await expect(card.locator('svg[viewBox="0 0 100 100"]')).toHaveCount(1, { timeout: 10_000 });
  await expect(card.locator('img')).toHaveCount(0);
});

test('فشل تحميل الصورة الموقّعة بعد نجاح التوقيع يُبقي البديل', async ({ page }) => {
  await installSuggestionsShellFixture(
    page,
    buildShellFixture({ firstAvatar: 'imagekit-signable' }),
    { signedLoadFails: true },
  );
  await openShell(page);
  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);

  const card = cardsOf(page).nth(0);
  await expect(card.locator('svg[viewBox="0 0 100 100"]')).toHaveCount(1, { timeout: 10_000 });
  await expect(card.locator('img')).toHaveCount(0);
});

test('غياب صورة الحساب في RPC يُبقي أيقونة المستخدم', async ({ page }) => {
  await installSuggestionsShellFixture(page, buildShellFixture({ firstAvatar: 'none' }));
  await openShell(page);
  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);

  const card = cardsOf(page).nth(0);
  await expect(card.locator('svg[viewBox="0 0 100 100"]')).toHaveCount(1);
  await expect(card.locator('img')).toHaveCount(0);
});
