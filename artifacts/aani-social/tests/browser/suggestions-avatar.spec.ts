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
// Suggested-account avatar proof through the REAL Shell + NotificationsModal:
//   - rows come from the real aani_get_user_suggestions RPC handler;
//   - the card mounts the real SignedImage/useMediaUrlState media path;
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
  const diagnostics: string[] = [];
  page.on('console', msg => {
    if (msg.type() === 'error' || msg.type() === 'warning') diagnostics.push(`BROWSER ${msg.type()} ${msg.text()}`);
  });
  page.on('requestfailed', req => diagnostics.push(`REQFAIL ${req.url()} ${req.failure()?.errorText}`));
  page.on('request', req => {
    const url = req.url();
    if (url.includes('imagekit') || url.includes('/api/media')) diagnostics.push(`REQ ${url}`);
  });
  page.on('response', res => {
    const url = res.url();
    if (url.includes('imagekit') || url.includes('/api/media') || url.includes('storage.test')) {
      diagnostics.push(`RESP ${res.status()} ${url}`);
    }
  });
  const fixture = buildShellFixture({ firstAvatar: 'imagekit-signable' });
  const rows = fixture.rows as Array<Record<string, unknown>>;
  const firstId = String(rows[0].id);
  expect(rows[0].avatar_url).toBe(imageKitAvatarUrl(firstId));
  await installSuggestionsShellFixture(page, fixture);
  await openShell(page);
  await page.evaluate(() => {
    const holder = window as unknown as { __avatarTrace?: string[] };
    holder.__avatarTrace = [];
    const record = (phase: string, node: Node) => {
      if (node instanceof HTMLImageElement) {
        holder.__avatarTrace!.push(`${phase} img ${node.src} state=${node.dataset.aaniMediaState ?? ''}`);
      } else if (node instanceof Element) {
        const pending = node.querySelector?.('[data-aani-media-pending]');
        if (pending) holder.__avatarTrace!.push(`${phase} pending`);
      }
    };
    new MutationObserver(mutations => {
      for (const mutation of mutations) {
        if (mutation.type === 'attributes' && mutation.target instanceof HTMLImageElement) {
          holder.__avatarTrace!.push(`attr img ${mutation.target.src}`);
        }
        mutation.addedNodes.forEach(node => record('add', node));
        mutation.removedNodes.forEach(node => {
          if (node instanceof HTMLImageElement) holder.__avatarTrace!.push(`rm img ${node.src}`);
        });
      }
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  });
  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);
  await expect.poll(async () => (await suggestionCalls(page)).length).toBeGreaterThan(0);
  expect((await suggestionCalls(page))[0].offset).toBe(0);

  let card: Awaited<ReturnType<typeof decodedImageOf>>;
  try {
    card = await decodedImageOf(page);
  } catch (error) {
    const cardHtml = await cardsOf(page).nth(0).evaluate(element => element.innerHTML).catch(() => 'no-card');
    const state = await page.evaluate(() => ({
      calls: (window as unknown as { __aaniSuggestionsShellCalls?: unknown }).__aaniSuggestionsShellCalls,
      path: window.location.pathname,
      trace: (window as unknown as { __avatarTrace?: string[] }).__avatarTrace,
    }));
    throw new Error(`${diagnostics.join('\n')}\nSTATE ${JSON.stringify(state)}\nCARD ${cardHtml}\n${String(error)}`);
  }
  await expect(card.locator('svg.lucide-user-round')).toHaveCount(0);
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
  await expect(card.locator('svg.lucide-user-round')).toHaveCount(0);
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
  await expect(card.locator('svg.lucide-user-round')).toHaveCount(1, { timeout: 10_000 });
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
  await expect(card.locator('svg.lucide-user-round')).toHaveCount(1, { timeout: 10_000 });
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
  await expect(card.locator('svg.lucide-user-round')).toHaveCount(1, { timeout: 10_000 });
  await expect(card.locator('img')).toHaveCount(0);
});

test('غياب صورة الحساب في RPC يُبقي أيقونة المستخدم', async ({ page }) => {
  await installSuggestionsShellFixture(page, buildShellFixture({ firstAvatar: 'none' }));
  await openShell(page);
  await openNotificationsFromShell(page);
  await openSuggestionsTab(page);

  const card = cardsOf(page).nth(0);
  await expect(card.locator('svg.lucide-user-round')).toHaveCount(1);
  await expect(card.locator('img')).toHaveCount(0);
});
