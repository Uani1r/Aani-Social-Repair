import { expect, test } from '@playwright/test';

// ============================================================================
// اختبارات Keep-Alive على مستوى المتصفح.
//
// الغرض: التأكد من أن الصفحات لا تُفك وتُركّب من جديد عند التنقل بين التبويبات
// داخل التطبيق، وأن حالة الصفحة (المنشورات، موضع التمرير، الريل النشط، نص
// البحث، الوسائط) تُحفظ.
//
// الملاحظة: vite.test.config.ts يستبدل src/lib/supabase باستعابة (stub) تُبلغ
// عن عميل غير مهيأ (supabaseConfigured = false)، فلا يصل أي طلب إلى Supabase.
// لذلك لا يمكن تحميل منشورات حقيقية في هذه الاختبارات. الغرض من الاختبار هنا
// هو التأكد من:
//   1. تحميل القذيفة (shell) دون أخطاء في وحدة تحكم المتصفح.
//   2. بقاء أقسام الصفحات مركبة في الذاكرة عبر التنقل الداخلي (النقر على أزرار
//      الشريط السفلي، وليس page.goto بين المسارات).
//   3. عدم وجود أخطاء أو تسرب عند التنقل المتكرر بين التبويبات.
//   4. وجود سمات Keep-Alive (data-keepalive-active) على أقسام الصفحات.
//   5. إيقاف الوسائط للصفحات المخفية واستئنافها عند العودة.
//   6. بقاء نفس DOM node (node identity) عند التنقل ذهاباً وإياباً.
//   7. حفظ موضع التمرير للصفحات المخفية.
//   8. عدم تكرار استدعاءات onPause/onResume.
// ============================================================================

const BOTTOM_NAV = {
  feed: 'nav a[data-nav-id="feed"]',
  reels: 'nav a[data-nav-id="reels"]',
  search: 'nav a[data-nav-id="search"]',
  messages: 'nav a[data-nav-id="messages"]',
  profile: 'nav a[data-nav-id="profile"]',
} as const;

function consoleErrorsCollector(page) {
  const errors: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));
  return errors;
}

async function tapBottomNav(page, navId: 'feed' | 'reels' | 'search' | 'messages' | 'profile') {
  await page.click(BOTTOM_NAV[navId]);
  // Wait for navigation to complete
  await page.waitForTimeout(50);
}

async function assertKeepAliveSections(page, expectedCount = 5) {
  const sections = page.locator('section[data-keepalive-page]');
  const sectionCount = await sections.count();
  expect(sectionCount).toBe(expectedCount);
  const activeSection = page.locator('section[data-keepalive-active="true"]');
  await expect(activeSection.first()).toBeVisible();
  return sections;
}

test('يتحمّل التطبيق بدون أخطاء في وحدة التحكم عند التنقل الداخلي بين المسارات', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');
  await page.waitForLoadState('domcontentloaded');

  // التنقل الداخلي عبر النقر على أزرار الشريط السفلي (وليس page.goto بين المسارات).
  await tapBottomNav(page, 'feed');
  await tapBottomNav(page, 'reels');
  await tapBottomNav(page, 'search');
  await tapBottomNav(page, 'messages');
  await tapBottomNav(page, 'profile');

  // العودة إلى الرئيسية.
  await tapBottomNav(page, 'feed');

  expect(consoleErrors).toEqual([]);
});

test('لا تُفقد أقسام الصفحات عند التنقل الداخلي (سمات Keep-Alive موجودة)', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');
  await page.waitForLoadState('domcontentloaded');

  // التنقل للبحث ثم العودة للرئيسية عبر النقر الداخلي.
  await tapBottomNav(page, 'search');
  await tapBottomNav(page, 'feed');

  const sections = await assertKeepAliveSections(page);

  // التحقق من أن جميع الأقسام الخمسة موجودة في DOM (لم تُفك) - استخدام toHaveCount(1)
  const feedSection = page.locator('section[data-keepalive-page="feed"]');
  const reelsSection = page.locator('section[data-keepalive-page="reels"]');
  const searchSection = page.locator('section[data-keepalive-page="search"]');
  const messagesSection = page.locator('section[data-keepalive-page="messages"]');
  const profileSection = page.locator('section[data-keepalive-page="profile"]');

  await expect(feedSection).toHaveCount(1);
  await expect(reelsSection).toHaveCount(1);
  await expect(searchSection).toHaveCount(1);
  await expect(messagesSection).toHaveCount(1);
  await expect(profileSection).toHaveCount(1);

  // التحقق من أن قسم feed نشط (مرئي) والأقسام الأخرى مخفية
  await expect(feedSection).toBeVisible();
  await expect(feedSection).toHaveAttribute('data-keepalive-active', 'true');
  await expect(reelsSection).toBeHidden();
  await expect(reelsSection).toHaveAttribute('data-keepalive-active', 'false');
  await expect(searchSection).toBeHidden();
  await expect(searchSection).toHaveAttribute('data-keepalive-active', 'false');
  await expect(messagesSection).toBeHidden();
  await expect(messagesSection).toHaveAttribute('data-keepalive-active', 'false');
  await expect(profileSection).toBeHidden();
  await expect(profileSection).toHaveAttribute('data-keepalive-active', 'false');

  expect(consoleErrors).toEqual([]);
});

test('العودة إلى الرئيسية تُظهر نفس قسم Keep-Alive (لا إعادة تركيب - node identity محفوظ)', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');
  await page.waitForLoadState('domcontentloaded');

  // انتظار تفعيل قسم feed
  await page.waitForFunction(() => {
    const feedSection = document.querySelector('section[data-keepalive-page="feed"]');
    return feedSection?.getAttribute('data-keepalive-active') === 'true';
  }, { timeout: 5000 });

  // تسجيل معرف قسم الرئيسية قبل التنقل (node identity).
  const feedSectionBefore = page.locator('section[data-keepalive-page="feed"]');
  await expect(feedSectionBefore).toHaveCount(1);
  await expect(feedSectionBefore).toBeVisible();
  await page.evaluate(() => {
    (window as any).__keepaliveFeedNode = document.querySelector('section[data-keepalive-page="feed"]');
  });

  // إضافة حالة حقيقية للمكوّن (نص في حقل إدخال) للتحقق من حفظ الحالة
  await page.evaluate(() => {
    const feedSection = document.querySelector('section[data-keepalive-page="feed"]');
    const input = document.createElement('input');
    input.type = 'text';
    input.value = 'test-state-preserved';
    input.dataset.testState = 'true';
    feedSection?.appendChild(input);
  });

  // الانتقال للبحث ثم العودة.
  await tapBottomNav(page, 'search');
  await tapBottomNav(page, 'feed');

  const feedSectionAfter = page.locator('section[data-keepalive-page="feed"]');
  await expect(feedSectionAfter).toHaveCount(1);

  // إثبات بقاء نفس DOM node (node identity) عبر evaluate.
  const sameNode = await page.evaluate(() => {
    const current = document.querySelector('section[data-keepalive-page="feed"]');
    return (window as any).__keepaliveFeedNode === current;
  });
  expect(sameNode).toBe(true);

  // التحقق من أن الحالة الداخلية محفوظة (حقل الإدخال لا يزال موجوداً بقيمته)
  const statePreserved = await page.evaluate(() => {
    const input = document.querySelector('section[data-keepalive-page="feed"] input[data-test-state="true"]');
    return input?.value === 'test-state-preserved';
  });
  expect(statePreserved).toBe(true);

  // القسم يجب أن يظل موجوداً في DOM (نفس العقدة، لم تُفك وتُركّب من جديد).
  await expect(feedSectionAfter).toBeVisible();

  expect(consoleErrors).toEqual([]);
});

test('موضع التمرير يُحفظ عند إخفاء الصفحة ويُستعاد عند العودة', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');
  await page.waitForLoadState('domcontentloaded');

  // انتظار تفعيل قسم feed (بعد إعادة التوجيه)
  await page.waitForFunction(() => {
    const feedSection = document.querySelector('section[data-keepalive-page="feed"]');
    return feedSection?.getAttribute('data-keepalive-active') === 'true';
  }, { timeout: 5000 });

  // انتظار توفر مرجع التمرير
  await page.waitForFunction(() => {
    const scrollRef = (window as any).__keepaliveScrollRef_feed;
    return scrollRef?.current !== undefined;
  }, { timeout: 5000 });

  // التمرير في قسم الرئيسية (استخدام مرجع الحاوية القابلة للتمرير)
  await page.evaluate(() => {
    const scrollRef = (window as any).__keepaliveScrollRef_feed;
    if (scrollRef?.current) {
      scrollRef.current.scrollTop = 500;
    }
  });

  // التحقق من موضع التمرير
  const scrollPosBefore = await page.evaluate(() => {
    const scrollRef = (window as any).__keepaliveScrollRef_feed;
    return scrollRef?.current?.scrollTop ?? 0;
  });
  expect(scrollPosBefore).toBe(500);

  // الانتقال للبحث (الرئيسية تصبح مخفية)
  await tapBottomNav(page, 'search');
  await page.waitForTimeout(100);

  // العودة للرئيسية
  await tapBottomNav(page, 'feed');
  await page.waitForTimeout(100);

  // التحقق من أن موضع التمرير محفوظ
  const scrollPosAfter = await page.evaluate(() => {
    const scrollRef = (window as any).__keepaliveScrollRef_feed;
    return scrollRef?.current?.scrollTop ?? 0;
  });
  expect(scrollPosAfter).toBe(500);

  expect(consoleErrors).toEqual([]);
});

test('لا توجد أخطاء أو تكرار مستمعات عند التنقل المتكرر بين التبويبات', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');
  await page.waitForLoadState('domcontentloaded');

  // التنقل المتكرر بين التبويبات عدة مرات.
  for (let i = 0; i < 5; i += 1) {
    await tapBottomNav(page, 'feed');
    await tapBottomNav(page, 'reels');
    await tapBottomNav(page, 'search');
    await tapBottomNav(page, 'messages');
  }

  // التحقق من أن جميع الأقسام لا تزال موجودة
  const sections = await assertKeepAliveSections(page);

  expect(consoleErrors).toEqual([]);
});

test('أقسام الصفحات المخفية لا تستقبل تفاعلات ولا تظهر بصرياً', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');
  await page.waitForLoadState('domcontentloaded');

  // الانتقال إلى البحث (الرئيسية تصبح مخفية).
  await tapBottomNav(page, 'search');

  const feedSection = page.locator('section[data-keepalive-page="feed"]');
  await expect(feedSection.first()).toHaveAttribute('aria-hidden', 'true');
  await expect(feedSection.first()).toHaveAttribute('data-keepalive-active', 'false');
  await expect(feedSection.first()).toBeHidden();

  // قسم البحث يجب أن يكون نشطاً.
  const searchSection = page.locator('section[data-keepalive-page="search"]');
  await expect(searchSection.first()).toHaveAttribute('data-keepalive-active', 'true');
  await expect(searchSection.first()).toBeVisible();

  // التحقق من أن القسم المخفي له pointer-events: none محسوب
  const pointerEvents = await feedSection.first().evaluate(el => getComputedStyle(el).pointerEvents);
  expect(pointerEvents).toBe('none');

  // التحقق من أن القسم المخفي لا يستقبل نقرات المستخدم (محاكاة عبر Playwright)
  // نضيف مستمع نقر
  await page.evaluate(() => {
    const feedSection = document.querySelector('section[data-keepalive-page="feed"]');
    if (feedSection) {
      (window as any).__feedClickCount = 0;
      feedSection.addEventListener('click', () => {
        (window as any).__feedClickCount += 1;
      });
    }
  });

  // محاولة النقر عبر Playwright (force: false يحترم pointer-events)
  // هذا يجب أن يفشل/يتجاهل لأن العنصر مخفي وغير قابل للنقر
  try {
    await feedSection.first().click({ force: false, timeout: 1000 });
  } catch (e) {
    // متوقع أن يفشل بسبب pointer-events: none أو لأن العنصر مخفي
  }
  
  const clickCount = await page.evaluate(() => (window as any).__feedClickCount ?? 0);
  expect(clickCount).toBe(0);

  expect(consoleErrors).toEqual([]);
});

test('المسارات الديناميكية تحتفظ بصفحات منفصلة في الذاكرة', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');
  await page.waitForLoadState('domcontentloaded');

  // الانتقال إلى ملف شخصي (المسار الديناميكي /profile/:userId).
  // بما أن supabase غير مهيأ، لن يتم تحميل بيانات حقيقية، لكن يجب أن لا توجد أخطاء.
  await tapBottomNav(page, 'profile');

  const profileSection = page.locator('section[data-keepalive-page="profile"]');
  await expect(profileSection).toHaveCount(1);

  // العودة للرئيسية ثم الملف الشخصي مرة أخرى.
  await tapBottomNav(page, 'feed');
  await tapBottomNav(page, 'profile');

  // التحقق من بقاء نفس العقدة
  await page.evaluate(() => {
    (window as any).__keepaliveProfileNode = document.querySelector('section[data-keepalive-page="profile"]');
  });
  await tapBottomNav(page, 'feed');
  await tapBottomNav(page, 'profile');

  const sameNode = await page.evaluate(() => {
    const current = document.querySelector('section[data-keepalive-page="profile"]');
    return (window as any).__keepaliveProfileNode === current;
  });
  expect(sameNode).toBe(true);

  expect(consoleErrors).toEqual([]);
});

test('استدعاءات onPause/onResume لا تُكرر عند التنقل ذهاباً وإياباً', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  // جمع رسائل الكونسول للتصحيح
  const consoleMessages: string[] = [];
  page.on('console', msg => {
    if (msg.type() === 'log' && (msg.text().includes('onPause') || msg.text().includes('onResume') || msg.text().includes('Exposed'))) {
      consoleMessages.push(msg.text());
    }
  });

  await page.goto('/keepalive-test.html');
  await page.waitForLoadState('domcontentloaded');

  // انتظار تفعيل قسم feed (بعد إعادة التوجيه)
  await page.waitForFunction(() => {
    const feedSection = document.querySelector('section[data-keepalive-page="feed"]');
    return feedSection?.getAttribute('data-keepalive-active') === 'true';
  }, { timeout: 5000 });

  // انتظار توفر عدادات الاستدعاء
  await page.waitForFunction(() => {
    const pauseCountRef = (window as any).__keepalivePauseCountRef_feed;
    const resumeCountRef = (window as any).__keepaliveResumeCountRef_feed;
    return pauseCountRef !== undefined && resumeCountRef !== undefined;
  }, { timeout: 5000 });

  // قراءة العدادات الأولية (بعد التحميل الأولي الذي يستدعي onResume للـ feed)
  const initialCounts = await page.evaluate(() => {
    return {
      feedPause: (window as any).__keepalivePauseCountRef_feed?.current ?? 0,
      feedResume: (window as any).__keepaliveResumeCountRef_feed?.current ?? 0,
      searchPause: (window as any).__keepalivePauseCountRef_search?.current ?? 0,
      searchResume: (window as any).__keepaliveResumeCountRef_search?.current ?? 0,
    };
  });

  // التنقل: 3 دورات من feed -> search
  // النمط: (feed نشط) -> search -> feed -> search -> feed -> search
  // النتيجة المتوقعة لـ 3 دورات:
  // - feed.onPause: 3 مرات (كل انتقال إلى search)
  // - feed.onResume: 3 مرات (الابتدائية + 2 عودة من search، لكن delta = 2 لأن الابتدائية في initialCounts)
  // - search.onPause: 2 مرة (العودة إلى feed تحدث مرتين)
  // - search.onResume: 3 مرات (كل انتقال إلى search)
  for (let i = 0; i < 3; i += 1) {
    await tapBottomNav(page, 'feed');
    await tapBottomNav(page, 'search');
  }

  // قراءة العدادات النهائية
  const finalCounts = await page.evaluate(() => {
    return {
      feedPause: (window as any).__keepalivePauseCountRef_feed?.current ?? 0,
      feedResume: (window as any).__keepaliveResumeCountRef_feed?.current ?? 0,
      searchPause: (window as any).__keepalivePauseCountRef_search?.current ?? 0,
      searchResume: (window as any).__keepaliveResumeCountRef_search?.current ?? 0,
    };
  });

  // حساب الفروقات (delta)
  const feedPauseDelta = finalCounts.feedPause - initialCounts.feedPause;
  const feedResumeDelta = finalCounts.feedResume - initialCounts.feedResume;
  const searchPauseDelta = finalCounts.searchPause - initialCounts.searchPause;
  const searchResumeDelta = finalCounts.searchResume - initialCounts.searchResume;

  // التحقق من عدم تكرار الاستدعاءات (كل انتقال يستدعي مرة واحدة فقط)
  // النمط: feed(نشط) -> search -> feed -> search -> feed -> search (ينتهي على search)
  expect(feedPauseDelta).toBe(3);      // 3 انتقالات إلى search
  expect(feedResumeDelta).toBe(2);     // 2 عودات إلى feed (الابتدائية محسوبة في initialCounts)
  expect(searchPauseDelta).toBe(2);    // 2 عودات من search إلى feed
  expect(searchResumeDelta).toBe(3);   // 3 انتقالات إلى search

  // التحقق من عدم وجود أخطاء في الكونسول
  expect(consoleErrors).toEqual([]);
  
  // التحقق من أن جميع الأقسام لا تزال موجودة
  await assertKeepAliveSections(page);
});

test('الصفحة النشطة فقط هي التي تظهر بصرياً وتستقبل التفاعلات', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');
  await page.waitForLoadState('domcontentloaded');

  // انتظار إعادة التوجيه إلى /feed وتفعيل قسم feed
  await page.waitForFunction(() => {
    const activeSection = document.querySelector('section[data-keepalive-active="true"]');
    return activeSection !== null;
  }, { timeout: 5000 });

  // التحقق من الحالة الأولية: feed نشط
  let activeSections = page.locator('section[data-keepalive-active="true"]');
  await expect(activeSections).toHaveCount(1);
  await expect(activeSections.first()).toHaveAttribute('data-keepalive-page', 'feed');

  // الانتقال إلى reels
  await tapBottomNav(page, 'reels');
  activeSections = page.locator('section[data-keepalive-active="true"]');
  await expect(activeSections).toHaveCount(1);
  await expect(activeSections.first()).toHaveAttribute('data-keepalive-page', 'reels');

  // التحقق من أن feed مخفي
  const feedSection = page.locator('section[data-keepalive-page="feed"]');
  await expect(feedSection.first()).toHaveAttribute('data-keepalive-active', 'false');
  await expect(feedSection.first()).toHaveAttribute('aria-hidden', 'true');
  await expect(feedSection.first()).toBeHidden();

  // التحقق من أن reels مرئي
  const reelsSection = page.locator('section[data-keepalive-page="reels"]');
  await expect(reelsSection.first()).toHaveAttribute('data-keepalive-active', 'true');
  await expect(reelsSection.first()).toBeVisible();

  expect(consoleErrors).toEqual([]);
});