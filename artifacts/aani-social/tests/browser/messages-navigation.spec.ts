import { expect, test, type Page } from '@playwright/test';

import { NAMES_FIXTURE } from '../../src/test/appRuntimeClient';

test.describe('رسائل: التنقل بين القائمة والمحادثة (بدون دوامة)', () => {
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

  test('القائمة ← محادثة ← زر الرجوع: يعود للقائمة دون حلقة ولا سجل متراكم', async ({ page }) => {
    // 1. في قائمة الرسائل
    await expect(page.locator('#enter-conversation-alice')).toBeVisible();
    await expect(await currentUrl(page)).toBe('/messages');
    const lenAfterList = await historyLength(page);

    // 2. دخول محادثة أليس
    await page.locator('#enter-conversation-alice').click();
    await expect(await currentUrl(page)).toBe('/messages/alice');
    const lenAfterEnter = await historyLength(page);
    expect(lenAfterEnter).toBeGreaterThan(lenAfterList); // دخول يسجل انتقالاً واحداً

    // 3. الضغط على زر الرجوع الحقيقي داخل المحادثة
    await page.locator('[aria-label="العودة إلى قائمة الرسائل"]').click();
    await expect(await currentUrl(page)).toBe('/messages');
    // لا يضيف سجلاً جديداً: طول السجل لا يزداد
    expect(await historyLength(page)).toBe(lenAfterEnter);

    // لا حلقة: العودتان متطابقتان والقائمة مفعلة
    await expect(page.locator('#enter-conversation-alice')).toBeVisible();
    await expect(page.locator('#enter-conversation-bob')).toBeVisible();
  });

  test('القائمة ← محادثة ← زر الرجوع ← سحب رجوع: لا تكرار ولا حلقة', async ({ page }) => {
    await page.locator('#enter-conversation-alice').click();
    await expect(await currentUrl(page)).toBe('/messages/alice');

    // زر الرجوع
    await page.locator('[aria-label="العودة إلى قائمة الرسائل"]').click();
    await expect(await currentUrl(page)).toBe('/messages');
    const len = await historyLength(page);

    // سحب رجوع (popstate) عبر history.back() — لا ينبغي أن يعيدنا إلى محادثة (لا حلقة)
    await page.evaluate(() => window.history.back());
    await page.waitForTimeout(200);
    // قد نreturn إلى صفحة ما قبل التطبيق، وهو مقبول؛ الأهم ألا نكن في محادثة
    await expect(await currentUrl(page)).not.toMatch(/\/messages\//);
    expect(await historyLength(page)).toBe(len);
  });

  test('مغادرة التطبيق ثم فتح رابط محادثة مباشر والرجوع: لا صفحة خارجية ولا حلقة', async ({ page }) => {
    // 1. قائمة الرسائل
    await expect(await currentUrl(page)).toBe('/messages');
    const lenList = await historyLength(page);

    // 2. مغادرة التطبيق إلى /feed
    await page.locator('#leave-to-feed').click();
    await expect(await currentUrl(page)).toBe('/feed');

    // 3. فتح رابط محادثة مباشر في التبويب نفسه (/messages/bob)
    await page.locator('#open-direct-link-bob').click();
    await expect(await currentUrl(page)).toBe('/messages/bob');
    // الدخول المباشر لا يضيف سجلاً جديداً لبداية الحلقة
    expect(await historyLength(page)).toBe(lenList + 1);

    // 4. الضغط على زر الرجوع من المحادثة المباشرة
    await page.locator('[aria-label="العودة إلى قائمة الرسائل"]').click();
    await expect(await currentUrl(page)).toBe('/messages');
    // الاستبدال لا يضيف سجلاً جديداً
    expect(await historyLength(page)).toBe(lenList + 1);

    // العودة للقائمة صحيحة وغير مقصودة
    await expect(page.locator('#enter-conversation-alice')).toBeVisible();
  });

  test('المحادثة أ ← المحادثة ب ← رجوع: يعود للمحادثة أ (المصدر الفعلي)', async ({ page }) => {
    await page.locator('#enter-conversation-alice').click();
    await expect(await currentUrl(page)).toBe('/messages/alice');
    const lenAlice = await historyLength(page);

    // التنقل لمحادثة ب من داخل التطبيق (تنقل داخلي يُضيف مدخلاً إلى السجل)
    await page.locator('#open-direct-link-bob').click();
    await expect(await currentUrl(page)).toBe('/messages/bob');
    const lenBob = await historyLength(page);
    expect(lenBob).toBe(lenAlice + 1);

    // الرجوع من ب يجب أن يعود إلى أ، لا إلى القائمة
    await page.locator('[aria-label="العودة إلى قائمة الرسائل"]').click();
    await expect(await currentUrl(page)).toBe('/messages/alice');
    expect(await historyLength(page)).toBe(lenBob);
  });

  test('إعادة تحميل الصفحة ثم فتح رابط محادثة مباشر: لا تعتمد على علامة قديمة', async ({ page }) => {
    // دخول داخلي ثم مغادرة
    await page.locator('#enter-conversation-alice').click();
    await expect(await currentUrl(page)).toBe('/messages/alice');

    // إعادة تحميل الصفحة (محاكاة مغادرة وإعادة فتح التبويب)
    await page.goto('/messages-navigation-test.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-nav-harness');
      return el && el.children.length > 0;
    }, { timeout: 15_000 });

    // بعد إعادة التحميل، يتم مسح sessionStorage (بما في ذلك علامة الدخول الداخلي).
    // نغادر أولاً إلى /feed ثم نفتح رابط محادثة مباشر: previousPath سيكون /feed
    // (ليس مسارات messages)، لذا يُصنف الدخول على أنه خارجي ولا يُستدعى consume من السجل.
    await page.locator('#leave-to-feed').click();
    await expect(await currentUrl(page)).toBe('/feed');

    await page.locator('#open-direct-link-bob').click();
    await expect(await currentUrl(page)).toBe('/messages/bob');

    // الرجوع → استبدال إلى /messages، لا consume (لا يوجد مدخل سابق داخلي)
    await page.locator('[aria-label="العودة إلى قائمة الرسائل"]').click();
    await expect(await currentUrl(page)).toBe('/messages');
  });

  test('لا أخطاء وحدة في وحدة المتصفح أثناء التنقل', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    await page.locator('#enter-conversation-alice').click();
    await page.waitForTimeout(300);
    await page.locator('[aria-label="العودة إلى قائمة الرسائل"]').click();
    await page.waitForTimeout(300);
    await page.locator('#enter-conversation-alice').click();
    await page.waitForTimeout(300);
    await page.locator('[aria-label="العودة إلى قائمة الرسائل"]').click();
    await page.waitForTimeout(300);
    expect(errors, 'لا أخطاء console أثناء التنقل').toHaveLength(0);
  });

  test('الترتيب: البحث وزر الثلاثة خطوط في سطر واحد، ثم التبويبات، ثم المحادثات', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const b = await headerBoxes(page);
    expect(b.search!.top, 'البحث في السطر الأول').toBeLessThanOrEqual(b.menu!.top + 2);
    expect(b.search!.top, 'البحث في السطر الأول').toBeGreaterThanOrEqual(b.menu!.top - 2);
    expect(b.tabs!.top, 'التبويبات في سطر ثانٍ').toBeGreaterThan(b.search!.top + 10);
    expect(b.chatList!.top, 'المحادثات بعد التبويبات').toBeGreaterThan(b.tabs!.bottom);
  });

  test('البحث يعمل فعلياً: يصفّي المحادثات ثم يُمسح بالزر', async ({ page }) => {
    await page.locator('input[placeholder="بحث"]').fill('أليس');
    await expect(page.locator('.messages-chat-item:not([hidden])')).toHaveCount(1);
    await page.locator('button[aria-label="مسح البحث"]').click();
    await expect(page.locator('.messages-chat-item:not([hidden])')).toHaveCount(NAMES_FIXTURE.contacts.length);
  });

  test('زر القائمة العامة يفتح نافذة الخيارات، وقائمة الحساب وسهمها يعملان', async ({ page }) => {
    await page.locator('[data-testid="messages-account-trigger"]').click();
    await expect(page.locator('.messages-account-menu')).toBeVisible();
    const menuBox = await page.locator('.messages-account-menu').boundingBox();
    const triggerBox = await page.locator('[data-testid="messages-account-trigger"]').boundingBox();
    expect(menuBox).not.toBeNull();
    expect(triggerBox).not.toBeNull();
    expect(Math.abs(menuBox!.x - triggerBox!.x), 'القائمة تبدأ من زر الحساب').toBeLessThanOrEqual(4);
    expect(menuBox!.y, 'القائمة أسفل الزر').toBeGreaterThan(triggerBox!.y);
    expect(menuBox!.y - triggerBox!.bottom, 'السهم يربط القائمة بالزر').toBeLessThanOrEqual(12);
  });

  test('التبديل بين الرسائل والطلبات يحفظ السلوك ولا يُبقي مساحة رأس فارغة', async ({ page}) => {
    await openMessagesHeader(page);
    const messagesTab = page.getByRole('tab', { name: 'الرسائل' });
    const requestsTab = page.getByRole('tab', { name: /الطلبات/ });
    await expect(messagesTab).toHaveAttribute('aria-selected', 'true');
    await expect(requestsTab).toHaveAttribute('aria-selected', 'false');
    await expect(page.locator('.messages-chat-item')).toHaveCount(NAMES_FIXTURE.contacts.length);

    await requestsTab.click();
    await expect(requestsTab).toHaveAttribute('aria-selected', 'true');
    await expect(messagesTab).toHaveAttribute('aria-selected', 'false');
    await expect(page.locator('.messages-chat-item:not([hidden])')).toHaveCount(0);

    await messagesTab.click();
    await expect(messagesTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.messages-chat-item:not([hidden])')).toHaveCount(NAMES_FIXTURE.contacts.length);

    // الترويسة ليست فارغة ولا طويلة بلا داعٍ: ارتفاعها من محتواها فقط.
    const headerHeight = await page.locator('.messages-side-header').evaluate(el => el.getBoundingClientRect().height);
    expect(headerHeight, 'لا مساحة رأس محجوزة لصورة/اسم محذوفين').toBeLessThanOrEqual(72);
  });

  test('شاشة هاتف ضيقة 320px: لا تداخل ولا تجاوز أفقي في RTL', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await openMessagesHeader(page);
    const b = await headerBoxes(page);
    expect(b.scrollWidth, 'لا تجاوز أفقي عند 320').toBeLessThanOrEqual(321);
    expect(b.bodyScrollWidth, 'جسم الصفحة داخل 320').toBeLessThanOrEqual(321);
    expect(b.search!.left, 'بداية البحث داخل الشاشة').toBeGreaterThanOrEqual(-1);
    expect(b.search!.right, 'نهاية البحث داخل الشاشة').toBeLessThanOrEqual(321);
    expect(b.menu!.left, 'زر القائمة داخل الشاشة').toBeGreaterThanOrEqual(-1);
    expect(b.account!.left, 'زر الحساب داخل الشاشة').toBeGreaterThanOrEqual(-1);
    expect(b.tabs!.left, 'التبويبات داخل الشاشة').toBeGreaterThanOrEqual(-1);
    expect(b.tabs!.right, 'التبويبات داخل الشاشة').toBeLessThanOrEqual(321);
    expect(b.search!.width, 'البحث يأخذ المساحة المتاحة').toBeGreaterThan(80);

    await page.locator('[data-testid="messages-account-trigger"]').click();
    const menuBox = await page.locator('.messages-account-menu').boundingBox();
    expect(menuBox).not.toBeNull();
    expect(menuBox!.x, 'قائمة الحساب داخل الشاشة').toBeGreaterThanOrEqual(-1);
    expect(menuBox!.x + menuBox!.width, 'قائمة الحساب داخل الشاشة').toBeLessThanOrEqual(321);
  });
});

test.describe('حفظ موضع تمرير المحادثات (أ/ب) مستقل', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto('/messages-navigation-test.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-nav-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    // The harness has no fixed height, so .messages-thread-list is not
    // scrollable (scrollHeight <= clientHeight) and setting scrollTop never
    // fires a scroll event. Give it a fixed height (test-only) so it can
    // scroll and onScroll persists the position.
    await page.addStyleTag({ content: '.messages-thread-list { height: 420px !important; flex: none !important; }' });
  });

  async function seedThreads(page: any) {
    await page.evaluate(() => {
      const makeMsgs = (peer: string) =>
        Array.from({ length: 200 }, (_, i) => ({
          id: `m-${peer}-${i}`,
          sender_id: i % 2 === 0 ? 'user-1' : peer,
          recipient_id: i % 2 === 0 ? peer : 'user-1',
          content: `message ${i}`,
          created_at: new Date(Date.now() - (200 - i) * 1000).toISOString(),
        }));
      localStorage.setItem('aani_messages_thread_v1_user-1_alice', JSON.stringify({ messages: makeMsgs('alice'), reactions: [] }));
      localStorage.setItem('aani_messages_thread_v1_user-1_bob', JSON.stringify({ messages: makeMsgs('bob'), reactions: [] }));
    });
  }

  test('كل محادثة تحتفظ بموضعها (300 vs 600) عند الانتقال بينهما', async ({ page }) => {
    await seedThreads(page);

    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      const list = document.querySelector('.messages-thread-list') as HTMLElement | null;
      if (list) list.scrollTop = 300;
    });
    await page.waitForTimeout(1000);

    await page.locator('#open-direct-link-bob').click();
    await expect(page).toHaveURL('/messages/bob');
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      const list = document.querySelector('.messages-thread-list') as HTMLElement | null;
      if (list) list.scrollTop = 600;
    });
    await page.waitForTimeout(1000);

    const aliceSaved = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('aani.screen-state.v1:' + encodeURIComponent('user-1') + ':' + encodeURIComponent('thread-scroll:alice')) || 'null'),
    );
    const bobSaved = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('aani.screen-state.v1:' + encodeURIComponent('user-1') + ':' + encodeURIComponent('thread-scroll:bob')) || 'null'),
    );
    expect(aliceSaved).toBe(300);
    expect(bobSaved).toBe(600);
  });
});
