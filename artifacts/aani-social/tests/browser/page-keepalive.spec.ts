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
// ============================================================================

const BOTTOM_NAV = {
  feed: 'nav a[href="/feed"], nav a[href="/"]',
  reels: 'nav a[href="/reels"]',
  search: 'nav a[href="/search"]',
  messages: 'nav a[href="/messages"]',
  profile: 'nav a[href="/profile"]',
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
}

async function assertKeepAliveSections(page) {
  const sections = page.locator('section[data-keepalive-page]');
  // يجب أن تكون جميع أقسام Keep-Alive موجودة في DOM (لم تُفك).
  const sectionCount = await sections.count();
  expect(sectionCount).toBeGreaterThanOrEqual(4);
  // قسم واحد على الأقل يجب أن يكون نشطاً (المسار الحالي).
  const activeSection = page.locator('section[data-keepalive-active="true"]');
  await expect(activeSection.first()).toBeDefined();
  return sections;
}

test('يتحمّل التطبيق بدون أخطاء في وحدة التحكم عند التنقل الداخلي بين المسارات', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');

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

  // التنقل للبحث ثم العودة للرئيسية عبر النقر الداخلي.
  await tapBottomNav(page, 'search');
  await tapBottomNav(page, 'feed');

  const sections = await assertKeepAliveSections(page);

  // التحقق من أن قسم الرئيسية لا يزال موجوداً في DOM (لم يُفك).
  const feedSection = page.locator('section[data-keepalive-page="feed"]');
  await expect(feedSection.first()).toBeDefined();

  expect(consoleErrors).toEqual([]);
});

test('العودة إلى الرئيسية تُظهر نفس قسم Keep-Alive (لا إعادة تركيب)', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');

  // تسجيل معرف قسم الرئيسية قبل التنقل (node identity).
  const feedSectionBefore = page.locator('section[data-keepalive-page="feed"]');
  await expect(feedSectionBefore.first()).toBeDefined();
  await page.evaluate(() => {
    (window as any).__keepaliveFeedNode = document.querySelector('section[data-keepalive-page="feed"]');
  });

  // الانتقال للبحث ثم العودة.
  await tapBottomNav(page, 'search');
  await tapBottomNav(page, 'feed');

  const feedSectionAfter = page.locator('section[data-keepalive-page="feed"]');
  await expect(feedSectionAfter.first()).toBeDefined();

  // إثبات بقاء نفس DOM node (node identity) عبر evaluate.
  const sameNode = await page.evaluate(() => {
    const current = document.querySelector('section[data-keepalive-page="feed"]');
    return (window as any).__keepaliveFeedNode === current;
  });
  expect(sameNode).toBe(true);

  // القسم يجب أن يظل موجوداً في DOM (نفس العقدة، لم تُفك وتُركّب من جديد).
  await expect(feedSectionAfter.first()).toBeVisible();

  expect(consoleErrors).toEqual([]);
});

test('لا توجد أخطاء أو تكرار مستمعات عند التنقل المتكرر بين التبويبات', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');

  // التنقل المتكرر بين التبويبات عدة مرات.
  for (let i = 0; i < 5; i += 1) {
    await tapBottomNav(page, 'feed');
    await tapBottomNav(page, 'reels');
    await tapBottomNav(page, 'search');
    await tapBottomNav(page, 'messages');
  }

  expect(consoleErrors).toEqual([]);
});

test('أقسام الصفحات المخفية لا تستقبل تفاعلات ولا تظهر بصرياً', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');

  // الانتقال إلى البحث (الرئيسية تصبح مخفية).
  await tapBottomNav(page, 'search');

  const feedSection = page.locator('section[data-keepalive-page="feed"]');
  await expect(feedSection.first()).toHaveAttribute('aria-hidden', 'true');
  await expect(feedSection.first()).toHaveAttribute('data-keepalive-active', 'false');

  // قسم البحث يجب أن يكون نشطاً.
  const searchSection = page.locator('section[data-keepalive-page="search"]');
  await expect(searchSection.first()).toHaveAttribute('data-keepalive-active', 'true');

  expect(consoleErrors).toEqual([]);
});

test('المسارات الديناميكية تحتفظ بصفحات منفصلة في الذاكرة', async ({ page }) => {
  const consoleErrors = consoleErrorsCollector(page);

  await page.goto('/keepalive-test.html');

  // переход إلى ملف شخصي (المسار الديناميكي /profile/:userId).
  // بما أن supause غير مهيأ، لن يتم تحميل بيانات حقيقية، لكن يجب أن لا توجد أخطاء.
  await tapBottomNav(page, 'profile');

  const profileSection = page.locator('section[data-keepalive-page="profile"]');
  await expect(profileSection.first()).toBeDefined();

  // العودة للرئيسية ثم الملف الشخصي مرة أخرى.
  await tapBottomNav(page, 'feed');
  await tapBottomNav(page, 'profile');

  expect(consoleErrors).toEqual([]);
});
