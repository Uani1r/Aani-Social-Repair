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
    await page.locator('#leave-to-feed').click();
    await page.waitForTimeout(300);
    await page.locator('#open-direct-link-bob').click();
    await page.waitForTimeout(300);
    await page.locator('[aria-label="العودة إلى قائمة الرسائل"]').click();
    await page.waitForTimeout(300);

    const navigationErrors = errors.filter(e =>
      e.includes('MessagesPage') || e.includes('messageBack') || e.includes('navig'),
    );
    expect(navigationErrors).toEqual([]);
  });
});

/**
 * ترويسة الرسائل بعد إعادة الترتيب:
 *   السطر الأول: البحث + زر القائمة (ثلاثة خطوط) + زر قائمة الحساب الصغير.
 *   ثم تبويبا «الرسائل» و«الطلبات» مباشرة، ثم قائمة المحادثات.
 * لا صورة حساب ولا اسم ولا كلمة «المحادثات» في أعلى الشاشة.
 * الاختبار يعمل على المكوّن الحقيقي MessagesPage ببيانات وهمية محلية (بلا شبكة).
 */

async function openMessagesHeader(page: Page): Promise<void> {
  await page.goto('/messages-auth-test.html?names=1', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#messages-auth-harness')).toBeVisible();
  await page.waitForFunction(
    () => {
      const el = document.getElementById('messages-auth-harness');
      return Boolean(el && el.children.length > 0);
    },
    undefined,
    { timeout: 20_000 },
  );
  await expect(page.locator('[data-testid="harness-error"]')).toHaveCount(0);
  await expect.poll(
    () => page.locator('.messages-chat-item').count(),
    { timeout: 20_000 },
  ).toBe(NAMES_FIXTURE.contacts.length);
}

async function headerBoxes(page: Page) {
  return page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const box = el.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height, top: box.top, bottom: box.bottom, left: box.left, right: box.right };
    };
    const header = document.querySelector('.messages-side-header') as HTMLElement | null;
    return {
      search: rect('.messages-side-top-row .messages-search-wrap'),
      menu: rect('.messages-side-top-row .messages-menu-button'),
      account: rect('.messages-side-top-row [data-testid="messages-account-trigger"]'),
      tabs: rect('.messages-tabs'),
      list: rect('.messages-list-wrap'),
      headerText: (header?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      headerImages: document.querySelectorAll('.messages-side-header img').length,
      oldChip: document.querySelectorAll('.messages-side-header .messages-user-chip').length,
      oldAccountName: document.querySelectorAll('.messages-side-header .messages-account-name').length,
      oldHint: document.querySelectorAll('.messages-side-header .messages-account-hint').length,
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
    };
  });
}

test.describe('ترويسة الرسائل: البحث والقائمة في سطر، والتبويبات أسفلهما', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

  test('الترتيب: البحث وزر الثلاثة خطوط في سطر واحد، ثم التبويبات، ثم المحادثات', async ({ page }) => {
    await openMessagesHeader(page);
    const b = await headerBoxes(page);

    expect(b.search, 'خانة البحث ظاهرة').not.toBeNull();
    expect(b.menu, 'زر القائمة ظاهر').not.toBeNull();
    expect(b.account, 'زر قائمة الحساب ظاهر').not.toBeNull();
    expect(b.tabs, 'التبويبات ظاهرة').not.toBeNull();
    expect(b.list, 'قائمة المحادثات ظاهرة').not.toBeNull();

    // العناصر الثلاثة في السطر الأفقي نفسه: مراكز رأسية متقاربة وتداخل رأسي.
    const centers = [b.search!, b.menu!, b.account!].map(item => item.top + item.height / 2);
    expect(Math.max(...centers) - Math.min(...centers), 'السطر الأول أفقي واحد').toBeLessThanOrEqual(4);
    for (const item of [b.search!, b.menu!, b.account!]) {
      expect(item.top, 'داخل أعلى الشاشة').toBeGreaterThanOrEqual(-1);
      expect(item.bottom, 'ضمن الشاشة').toBeLessThanOrEqual(845);
    }

    // زر الثلاثة خطوط ملاصق للبحث (في RTL البحث يمين والزر يساره) بفجوة صغيرة.
    const gapBetween = (a: typeof b.search, c: typeof b.search) => {
      if (!a || !c) return Number.NaN;
      return Math.max(a.left, c.left) - Math.min(a.right, c.right);
    };
    const menuGap = Math.min(Math.abs(b.search!.left - b.menu!.right), Math.abs(b.menu!.left - b.search!.right));
    expect(menuGap, 'زر القائمة بجانب البحث في السطر نفسه').toBeGreaterThanOrEqual(0);
    expect(menuGap, 'الفجوة صغيرة').toBeLessThanOrEqual(16);
    expect(gapBetween(b.search, b.menu), 'لا تداخل بين البحث وزر القائمة').toBeGreaterThanOrEqual(0);
    expect(gapBetween(b.menu, b.account), 'لا تداخل بين الزرين').toBeGreaterThanOrEqual(0);

    // التبويبات مباشرة أسفل السطر الأول، والقائمة أسفل التبويبات.
    expect(b.tabs!.top, 'التبويبات تحت البحث').toBeGreaterThanOrEqual(b.search!.bottom - 1);
    expect(b.list!.top, 'المحادثات تحت التبويبات').toBeGreaterThanOrEqual(b.tabs!.bottom - 1);

    // اختفاء صورة الحساب واسمه وكلمة «المحادثات» من أعلى الشاشة.
    expect(b.headerImages, 'لا صورة حساب في الترويسة').toBe(0);
    expect(b.oldChip, 'لا شريحة حساب قديمة').toBe(0);
    expect(b.oldAccountName, 'لا اسم حساب في الترويسة').toBe(0);
    expect(b.oldHint, 'لا كلمة المحادثات').toBe(0);
    expect(b.headerText).not.toContain('المحادثات');
    expect(b.headerText).not.toContain(NAMES_FIXTURE.current.fullName);

    // نصا التبويبين كما هما.
    await expect(page.getByRole('tab', { name: 'الرسائل' })).toBeVisible();
    await expect(page.getByRole('tab', { name: /الطلبات/ })).toBeVisible();

    // بلا تجاوز أفقي في RTL.
    expect(b.scrollWidth, 'لا تجاوز أفقي للصفحة').toBeLessThanOrEqual(b.viewportWidth + 1);
    expect(b.bodyScrollWidth, 'لا تجاوز أفقي للجسم').toBeLessThanOrEqual(b.viewportWidth + 1);
  });

  test('البحث يعمل فعلياً: يصفّي المحادثات ثم يُمسح بالزر', async ({ page }) => {
    await openMessagesHeader(page);
    const visibleItems = page.locator('.messages-chat-item:not([hidden])');
    const search = page.locator('.messages-search-wrap input');
    await expect(visibleItems).toHaveCount(NAMES_FIXTURE.contacts.length);

    await search.fill('فاطمة');
    await expect(visibleItems).toHaveCount(1);
    await expect(visibleItems.first()).toContainText('فاطمة الزهراء');
    await expect(page.getByRole('button', { name: 'مسح البحث' })).toBeVisible();
    await page.getByRole('button', { name: 'مسح البحث' }).click();
    await expect(visibleItems).toHaveCount(NAMES_FIXTURE.contacts.length);
    await expect(search).toHaveValue('');
  });

  test('زر القائمة العامة يفتح نافذة الخيارات، وقائمة الحساب وسهمها يعملان', async ({ page }) => {
    await openMessagesHeader(page);

    await page.locator('.messages-menu-button').click();
    const globalMenu = page.locator('.messages-global-menu');
    await expect(globalMenu).toBeVisible();
    await expect(globalMenu).toContainText('خيارات الرسائل');
    await expect(globalMenu).toContainText('رسالة جماعية');
    await page.getByRole('button', { name: 'إغلاق' }).click();
    await expect(globalMenu).toHaveCount(0);

    const accountTrigger = page.locator('[data-testid="messages-account-trigger"]');
    await expect(accountTrigger).toHaveAttribute('aria-expanded', 'false');
    await accountTrigger.click();
    await expect(accountTrigger).toHaveAttribute('aria-expanded', 'true');
    const accountMenu = page.locator('.messages-account-menu');
    await expect(accountMenu).toBeVisible();
    await expect(accountMenu).toContainText('الحساب الحالي');
    await expect(accountMenu.locator('a[href="/profile"]')).toHaveCount(1);
    await expect(accountMenu).toContainText(NAMES_FIXTURE.current.fullName);
    const menuBox = await accountMenu.boundingBox();
    expect(menuBox).not.toBeNull();
    expect(menuBox!.x, 'القائمة داخل الشاشة يميناً').toBeGreaterThanOrEqual(-1);
    expect(menuBox!.x + menuBox!.width, 'القائمة داخل الشاشة يساراً').toBeLessThanOrEqual(391);
    await accountTrigger.click();
    await expect(accountMenu).toHaveCount(0);
  });

  test('التبديل بين الرسائل والطلبات يحفظ السلوك ولا يُبقي مساحة رأس فارغة', async ({ page }) => {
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
    expect(menuBox!.x, 'قائمة الحساب داخل الشاشة الضيقة').toBeGreaterThanOrEqual(-1);
    expect(menuBox!.x + menuBox!.width, 'قائمة الحساب داخل الشاشة الضيقة').toBeLessThanOrEqual(321);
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

    // فتح أليس والتمرير إلى 300.
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      const list = document.querySelector('.messages-thread-list') as HTMLElement | null;
      if (list) list.scrollTop = 300;
    });
    await page.waitForTimeout(1000);

    // الانتقال إلى بوب والتمرير إلى 600.
    await page.locator('#open-direct-link-bob').click();
    await expect(page).toHaveURL('/messages/bob');
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      const list = document.querySelector('.messages-thread-list') as HTMLElement | null;
      if (list) list.scrollTop = 600;
    });
    await page.waitForTimeout(1000);

    // التحقق من sessionStorage: لا cross-write.
    const aliceSaved = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('aani.screen-state.v1:' + encodeURIComponent('user-1') + ':' + encodeURIComponent('thread-scroll:alice')) || 'null'),
    );
    const bobSaved = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('aani.screen-state.v1:' + encodeURIComponent('user-1') + ':' + encodeURIComponent('thread-scroll:bob')) || 'null'),
    );
    expect(aliceSaved).toBe(300);
    expect(bobSaved).toBe(600);

    // إعادة تحميل ثم فتح أليس: استعادة 300.
    await page.goto('/messages-navigation-test.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-nav-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await seedThreads(page);
    await page.locator('#enter-conversation-alice').click();
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1500);
    const aliceScroll = await page.evaluate(() => (document.querySelector('.messages-thread-list') as HTMLElement | null)?.scrollTop ?? -1);
    expect(aliceScroll).toBe(300);

    // إعادة تحميل ثم فتح بوب: استعادة 600.
    await page.goto('/messages-navigation-test.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const el = document.getElementById('messages-nav-harness');
      return el && el.children.length > 0;
    }, { timeout: 20_000 });
    await seedThreads(page);
    await page.locator('#open-direct-link-bob').click();
    await expect(page).toHaveURL('/messages/bob');
    await page.waitForTimeout(1500);
    const bobScroll = await page.evaluate(() => (document.querySelector('.messages-thread-list') as HTMLElement | null)?.scrollTop ?? -1);
    expect(bobScroll).toBe(600);
  });
    await page.waitForTimeout(500);

    // الانتقال إلى بوب والتمرير إلى 200.
    await page.locator('#open-direct-link-bob').click();
    await expect(page).toHaveURL('/messages/bob');
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const list = document.querySelector('.messages-thread-list') as HTMLElement | null;
      if (list) list.scrollTop = 600;
    });
    await page.waitForTimeout(500);

    // التحقق: alice ما زالت 100 في sessionStorage (لم تُكتب 200 تحتها).
    const aliceSaved = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('aani.screen-state.v1:' + encodeURIComponent('user-1') + ':' + encodeURIComponent('thread-scroll:alice')) || 'null'),
    );
    const bobSaved = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('aani.screen-state.v1:' + encodeURIComponent('user-1') + ':' + encodeURIComponent('thread-scroll:bob')) || 'null'),
    );
    expect(aliceSaved).toBe(300);
    expect(bobSaved).toBe(600);

    // العودة إلى أليس: استعادة 100.
    await page.evaluate(() => window.history.back());
    await expect(page).toHaveURL('/messages/alice');
    await page.waitForTimeout(1000);
    const aliceScroll = await page.evaluate(() => (document.querySelector('.messages-thread-list') as HTMLElement | null)?.scrollTop ?? -1);
    expect(aliceScroll).toBe(300);

    // العودة إلى بوب عبر تنقل داخلي (يستعيد 200).
    await page.locator('#open-direct-link-bob').click();
    await expect(page).toHaveURL('/messages/bob');
    await page.waitForTimeout(1000);
    const bobScroll = await page.evaluate(() => (document.querySelector('.messages-thread-list') as HTMLElement | null)?.scrollTop ?? -1);
    expect(bobScroll).toBe(600);
  });
});
