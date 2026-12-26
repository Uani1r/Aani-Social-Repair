import { expect, test, type Page } from '@playwright/test';

import { NAMES_FIXTURE } from '../../src/test/appRuntimeClient';

test.describe('Ø±Ø³Ø§Ø¦Ù„: Ø§Ù„ØªÙ†Ù‚Ù„ Ø¨ÙŠÙ† Ø§Ù„Ù‚Ø§Ø¦Ù…Ø© ÙˆØ§Ù„Ù…Ø­Ø§Ø¯Ø«Ø© (Ø¨Ø¯ÙˆÙ† Ø¯ÙˆØ§Ù…Ø©)', () => {
  test.beforeEach(async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', message => {
      if (message.type() === 'error') consoleErrors.push(`[console:${message.type()}] ${message.text()}`);
    });
    page.on('pageerror', error => consoleErrors.push(`[pageerror] ${error.name}: ${error.message}`));

    await page.addInitScript(() => {
      localStorage.clear();
      sessionStorage.clear();
      (window as any).__messagesNavLog = [];
      (window as any).__pageErrors = [];
      window.addEventListener('error', ev => {
        (window as any).__pageErrors.push(`[window error] ${ev.message}`);
      }, true);
    });
    await page.goto('/messages-navigation-test.html', { waitUntil: 'domcontentloaded' });

    // Wait for the harness to mount (children rendered inside #messages-nav-harness).
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-nav-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });

    // Surface any mount/runtime errors captured in the page.
    const errors = await page.evaluate(() => {
      const stored: string[] = (window as any).__pageErrors ?? [];
      return stored;
    });
    if (errors.length) {
      throw new Error(`Page errors during mount:\n${errors.join('\n')}`);
    }
    // Stash captured console/page errors for the test to inspect.
    (page as any).__capturedErrors = consoleErrors;
  });

  const currentUrl = async (page: any) => page.evaluate(() => window.location.pathname);
  const historyLength = async (page: any) => page.evaluate(() => window.history.length);
  const navLog = (page: any) => page.evaluate(() => (window as any).__messagesNavLog ?? []);

  test('Ø§Ù„Ù‚Ø§Ø¦Ù…Ø© â† Ù…Ø­Ø§Ø¯Ø«Ø© â† Ø²Ø± Ø§Ù„Ø±Ø¬ÙˆØ¹: ÙŠØ¹ÙˆØ¯ Ù„Ù„Ù‚Ø§Ø¦Ù…Ø© Ø¯ÙˆÙ† Ø­Ù„Ù‚Ø© ÙˆÙ„Ø§ Ø³Ø¬Ù„ Ù…ØªØ±Ø§ÙƒÙ…', async ({ page }) => {
    // 1. ÙÙŠ Ù‚Ø§Ø¦Ù…Ø© Ø§Ù„Ø±Ø³Ø§Ø¦Ù„
    await expect(page.locator('#enter-conversation-alice')).toBeVisible();
    await expect(await currentUrl(page)).toBe('/messages');
    const lenAfterList = await historyLength(page);

    // 2. Ø¯Ø®ÙˆÙ„ Ù…Ø­Ø§Ø¯Ø«Ø© Ø£Ù„ÙŠØ³
    await page.locator('#enter-conversation-alice').click();
    await expect(await currentUrl(page)).toBe('/messages/alice');
    const lenAfterEnter = await historyLength(page);
    expect(lenAfterEnter).toBeGreaterThan(lenAfterList); // Ø¯Ø®ÙˆÙ„ ÙŠØ³Ø¬Ù„ Ø§Ù†ØªÙ‚Ø§Ù„Ø§Ù‹ ÙˆØ§Ø­Ø¯Ø§Ù‹

    // 3. Ø§Ù„Ø¶ØºØ· Ø¹Ù„Ù‰ Ø²Ø± Ø§Ù„Ø±Ø¬ÙˆØ¹ Ø§Ù„Ø­Ù‚ÙŠÙ‚ÙŠ Ø¯Ø§Ø®Ù„ Ø§Ù„Ù…Ø­Ø§Ø¯Ø«Ø©
    await page.locator('[aria-label="Ø§Ù„Ø¹ÙˆØ¯Ø© Ø¥Ù„Ù‰ Ù‚Ø§Ø¦Ù…Ø© Ø§Ù„Ø±Ø³Ø§Ø¦Ù„"]').click();
    await expect(await currentUrl(page)).toBe('/messages');
    // Ù„Ø§ ÙŠØ¶ÙŠÙ Ø³Ø¬Ù„Ø§Ù‹ Ø¬Ø¯ÙŠØ¯Ø§Ù‹: Ø·ÙˆÙ„ Ø§Ù„Ø³Ø¬Ù„ Ù„Ø§ ÙŠØ²Ø¯Ø§Ø¯
    expect(await historyLength(page)).toBe(lenAfterEnter);

    // Ù„Ø§ Ø­Ù„Ù‚Ø©: Ø§Ù„Ø¹ÙˆØ¯ØªØ§Ù† Ù…ØªØ·Ø§Ø¨Ù‚ØªØ§Ù† ÙˆØ§Ù„Ù‚Ø§Ø¦Ù…Ø© Ù…ÙØ¹Ù„Ø©
    await expect(page.locator('#enter-conversation-alice')).toBeVisible();
    await expect(page.locator('#enter-conversation-bob')).toBeVisible();
  });

  test('Ø§Ù„Ù‚Ø§Ø¦Ù…Ø© â† Ù…Ø­Ø§Ø¯Ø«Ø© â† Ø²Ø± Ø§Ù„Ø±Ø¬ÙˆØ¹ â† Ø³Ø­Ø¨ Ø±Ø¬ÙˆØ¹: Ù„Ø§ ØªÙƒØ±Ø§Ø± ÙˆÙ„Ø§ Ø­Ù„Ù‚Ø©', async ({ page }) => {
    await page.locator('#enter-conversation-alice').click();
    await expect(await currentUrl(page)).toBe('/messages/alice');

    // Ø²Ø± Ø§Ù„Ø±Ø¬ÙˆØ¹
    await page.locator('[aria-label="Ø§Ù„Ø¹ÙˆØ¯Ø© Ø¥Ù„Ù‰ Ù‚Ø§Ø¦Ù…Ø© Ø§Ù„Ø±Ø³Ø§Ø¦Ù„"]').click();
    await expect(await currentUrl(page)).toBe('/messages');
    const len = await historyLength(page);

    // Ø³Ø­Ø¨ Ø±Ø¬ÙˆØ¹ (popstate) Ø¹Ø¨Ø± history.back() â€” Ù„Ø§ ÙŠÙ†Ø¨ØºÙŠ Ø£Ù† ÙŠØ¹ÙŠØ¯Ù†Ø§ Ø¥Ù„Ù‰ Ù…Ø­Ø§Ø¯Ø«Ø© (Ù„Ø§ Ø­Ù„Ù‚Ø©)
    await page.evaluate(() => window.history.back());
    await page.waitForTimeout(200);
    // Ù‚Ø¯ Ù†return Ø¥Ù„Ù‰ ØµÙØ­Ø© Ù…Ø§ Ù‚Ø¨Ù„ Ø§Ù„ØªØ·Ø¨ÙŠÙ‚ØŒ ÙˆÙ‡Ùˆ Ù…Ù‚Ø¨ÙˆÙ„Ø› Ø§Ù„Ø£Ù‡Ù… Ø£Ù„Ø§ Ù†ÙƒÙ† ÙÙŠ Ù…Ø­Ø§Ø¯Ø«Ø©
    await expect(await currentUrl(page)).not.toMatch(/\/messages\//);
    expect(await historyLength(page)).toBe(len);
  });

  test('Ù…ØºØ§Ø¯Ø±Ø© Ø§Ù„ØªØ·Ø¨ÙŠÙ‚ Ø«Ù… ÙØªØ­ Ø±Ø§Ø¨Ø· Ù…Ø­Ø§Ø¯Ø«Ø© Ù…Ø¨Ø§Ø´Ø± ÙˆØ§Ù„Ø±Ø¬ÙˆØ¹: Ù„Ø§ ØµÙØ­Ø© Ø®Ø§Ø±Ø¬ÙŠØ© ÙˆÙ„Ø§ Ø­Ù„Ù‚Ø©', async ({ page }) => {
    // 1. Ù‚Ø§Ø¦Ù…Ø© Ø§Ù„Ø±Ø³Ø§Ø¦Ù„
    await expect(await currentUrl(page)).toBe('/messages');
    const lenList = await historyLength(page);

    // 2. Ù…ØºØ§Ø¯Ø±Ø© Ø§Ù„ØªØ·Ø¨ÙŠÙ‚ Ø¥Ù„Ù‰ /feed
    await page.locator('#leave-to-feed').click();
    await expect(await currentUrl(page)).toBe('/feed');

    // 3. ÙØªØ­ Ø±Ø§Ø¨Ø· Ù…Ø­Ø§Ø¯Ø«Ø© Ù…Ø¨Ø§Ø´Ø± ÙÙŠ Ø§Ù„ØªØ¨ÙˆÙŠØ¨ Ù†ÙØ³Ù‡ (/messages/bob)
    await page.locator('#open-direct-link-bob').click();
    await expect(await currentUrl(page)).toBu–)Þ³m´ï·!j»ºÔázÚ(•©ky§r­©Ó¢·švØ^š·švÚ(–‹­¦ëbvË§ãñ°E@~'¥vË]¢ëh}û·®{çb·b¿b¬ÍÉ½±°ƒbçfb¼ƒb«bëf+f+bÄÍÉ½±±Q½À¸(€€€…Ý…¥ÐÁ…”¹…‘‘MÑå±•Q…œ¡ì½¹Ñ•¹Ðè€¡Ñµ°±‰½‘ä°É½½Ð°µ•ÍÍ…•Ìµ¹…Øµ¡…É¹•ÍÌ°¹µ•ÍÍ…•Ìµ±…å½ÕÐ°¹µ•ÍÍ…•Ìµ¡…Ðµ…É•…í¡•¥¡ÐèÐÈÁÁà€…¥µÁ½ÉÑ…¹Ðíµ…àµ¡•¥¡ÐèÐÈÁÁà€…¥µÁ½ÉÑ…¹Ðíôœô¤ì(€€€…Ý…¥ÐÁ…”¹Ý…¥Ñ½ÉÕ¹Ñ¥½¸  ¤€ôøì(€€€€€½¹ÍÐ•°€ô‘½Õµ•¹Ð¹•Ñ±•µ•¹Ñ	å% µ•ÍÍ…•Ìµ¹…Øµ¡…É¹•ÍÌœ¤ì(€€€€€É•ÑÕÉ¸•°€˜˜•°¹¡¥±‘É•¸¹±•¹Ñ €ø€Àì(€€€ô°ìÑ¥µ•½ÕÐè€ÈÁ|ÀÀÀô¤ì(€ô¤ì((€…Íå¹Œ™Õ¹Ñ¥½¸Í••‘Q¡É•…‘Ì¡Á…”è…¹ä¤ì(€€€…Ý…¥ÐÁ…”¹•Ù…±Õ…Ñ”  ¤€ôøì(€€€€€½¹ÍÐµ…­•5ÍÌ€ô€¡Á••ÈèÍÑÉ¥¹œ¤€ôø(€€€€€€€ÉÉ…ä¹™É½´¡ì±•¹Ñ è€ÈÀÀô°€¡|°¤¤€ôø€¡ì(€€€€€€€€€¥è´´‘íÁ••Éô´‘í¥õ€°(€€€€€€€€€Í•¹‘•É}¥è¤€”€È€ôôô€À€ü€ÕÍ•È´Äœ€èÁ••È°(€€€€€€€€€É•¥Á¥•¹Ñ}¥è¤€”€È€ôôô€À€üÁ••È€è€ÕÍ•È´Äœ°(€€€€€€€€€½¹Ñ•¹Ðèµ•ÍÍ…”€‘í¥õ€°(€€€€€€€€€É•…Ñ•‘}…Ðè¹•Ü…Ñ”¡…Ñ”¹¹½Ü ¤€´€ ÈÀÀ€´¤¤€¨€ÄÀÀÀ¤¹Ñ½%M=MÑÉ¥¹œ ¤°(€€€€€€€ô¤¤ì(€€€€€±½…±MÑ½É…”¹Í•Ñ%Ñ•´ ……¹¥}µ•ÍÍ…•Í}Ñ¡É•…‘}ØÅ}ÕÍ•È´Å}…±¥”œ°)M=8¹ÍÑÉ¥¹¥™ä¡ìµ•ÍÍ…•Ìèµ…­•5ÍÌ …±¥”œ¤°É•…Ñ¥½¹Ìèmtô¤¤ì(€€€€€±½…±MÑ½É…”¹Í•Ñ%Ñ•´ ……¹¥}µ•ÍÍ…•Í}Ñ¡É•…‘}ØÅ}ÕÍ•È´Å}‰½ˆœ°)M=8¹ÍÑÉ¥¹¥™ä¡ìµ•ÍÍ…•Ìèµ…­•5ÍÌ ‰½ˆœ¤°É•…Ñ¥½¹Ìèmtô¤¤ì(€€€ô¤ì(€ô((€Ñ•ÍÐ Ÿffƒfb·bŸb¿b¯b¤ƒb«b·b«fbàƒb£ff#bÛbçfbœ€ ÌÀÀÙÌ€ØÀÀ¤ƒbçfb¼ƒbŸfbŸfb«fbŸfƒb£f+fffbœœ°…Íå¹Œ€¡ìÁ…”ô¤€ôøì(€€€…Ý…¥ÐÍ••‘Q¡É•…‘Ì¡Á…”¤ì((€€€…Ý…¥ÐÁ…”¹±½…Ñ½È œ•¹Ñ•Èµ½¹Ù•ÉÍ…Ñ¥½¸µ…±¥”œ¤¹±¥¬ ¤ì(€€€…Ý…¥Ð•áÁ•Ð¡Á…”¤¹Ñ½!…Ù•UI0 œ½µ•ÍÍ…•Ì½…±¥”œ¤ì(€€€…Ý…¥ÐÁ…”¹Ý…¥Ñ½ÉQ¥µ•½ÕÐ ÄÀÀÀ¤ì(€€€…Ý…¥ÐÁ…”¹•Ù…±Õ…Ñ”  ¤€ôøì(€€€€€½¹ÍÐ±¥ÍÐ€ô‘½Õµ•¹Ð¹ÅÕ•ÉåM•±•Ñ½È œ¹µ•ÍÍ…•ÌµÑ¡É•…µ±¥ÍÐœ¤…Ì!Q51±•µ•¹Ðð¹Õ±°ì(€€€€€¥˜€¡±¥ÍÐ¤±¥ÍÐ¹ÍÉ½±±Q½À€ô€ÌÀÀì(€€€ô¤ì(€€€…Ý…¥ÐÁ…”¹Ý…¥Ñ½ÉQ¥µ•½ÕÐ ÄÀÀÀ¤ì((€€€…Ý…¥ÐÁ…”¹±½…Ñ½È œ½Á•¸µ‘¥É•Ðµ±¥¹¬µ‰½ˆœ¤¹±¥¬ ¤ì(€€€…Ý…¥Ð•áÁ•Ð¡Á…”¤¹Ñ½!…Ù•UI0 œ½µ•ÍÍ…•Ì½‰½ˆœ¤ì(€€€…Ý…¥ÐÁ…”¹Ý…¥Ñ½ÉQ¥µ•½ÕÐ ÄÀÀÀ¤ì(€€€…Ý…¥ÐÁ…”¹•Ù…±Õ…Ñ”  ¤€ôøì(€€€€€½¹ÍÐ±¥ÍÐ€ô‘½Õµ•¹Ð¹ÅÕ•ÉåM•±•Ñ½È œ¹µ•ÍÍ…•ÌµÑ¡É•…µ±¥ÍÐœ¤…Ì!Q51±•µ•¹Ðð¹Õ±°ì(€€€€€¥˜€¡±¥ÍÐ¤±¥ÍÐ¹ÍÉ½±±Q½À€ô€ØÀÀì(€€€ô¤ì(€€€…Ý…¥ÐÁ…”¹Ý…¥Ñ½ÉQ¥µ•½ÕÐ ÄÀÀÀ¤ì((€€€½¹ÍÐ…±¥•M…Ù•€ô…Ý…¥ÐÁ…”¹•Ù…±Õ…Ñ”  ¤€ôø(€€€€€)M=8¹Á…ÉÍ”¡Í•ÍÍ¥½¹MÑ½É…”¹•Ñ%Ñ•´ ……¹¤¹ÍÉ••¸µÍÑ…Ñ”¹ØÄèœ€¬•¹½‘•UI%½µÁ½¹•¹Ð ÕÍ•È´Äœ¤€¬€œèœ€¬•¹½‘•UI%½µÁ½¹•¹Ð Ñ¡É•…µÍÉ½±°é…±¥”œ¤¤ñð€¹Õ±°œ¤°(€€€€¤ì(€€€½¹ÍÐ‰½‰M…Ù•€ô…Ý…¥ÐÁ…”¹•Ù…±Õ…Ñ”  ¤€ôø(€€€€€)M=8¹Á…ÉÍ”¡Í•ÍÍ¥½¹MÑ½É…”¹•Ñ%Ñ•´ ……¹¤¹ÍÉ••¸µÍÑ…Ñ”¹ØÄèœ€¬•¹½‘•UI%½µÁ½¹•¹Ð ÕÍ•È´Äœ¤€¬€œèœ€¬•¹½‘•UI%½µÁ½¹•¹Ð Ñ¡É•…µÍÉ½±°é‰½ˆœ¤¤ñð€¹Õ±°œ¤°(€€€€¤ì(€€€•áÁ•Ð¡…±¥•M…Ù•¤¹Ñ½	” ÌÀÀ¤ì(€€€•áÁ•Ð¡‰½‰M…Ù•¤¹Ñ½	” ØÀÀ¤ì(€ô¤ì)ô¤ì(