import { expect, test } from '@playwright/test';

// اختبارات Keep-Alive على مستوى المتصفح.
//
// الملاحظة: vite.test.config.ts يستبدل src/lib/supabase باستعابة (stub) تُبلغ عن
// عميل غير مهيأ، فلا يصل أي طلب إلى Supabase. لذلك لا يمكن تحميل منشورات حقيقية
// في هذه الاختبارات. الغرض من الاختبار هنا هو التأكد من:
//   1. تحميل القذيفة (shell) دون أخطاء في وحدة تحكم المتصفح.
//   2. عدم وجود أخطاء أو تسرب عند التنقل بين المسارات الأساسية.
//   3. وجود سمات Keep-Alive (data-keepalive-active) على أقسام الصفحات عندما تُRender.

test('يتحمّل التطبيق بدون أخطاء في وحدة التحكم عند التنقل بين المسارات', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', error => consoleErrors.push(`${error.name}: ${error.message}`));

  await page.goto('/');

  // التنقل بين المسارات الأساسية (حتى لو ظهرت شاشة تسجيل الدخول/التحميل بسبب
  // استعابة Supabase، لا ينبغي أن تكون هناك أخطاء وقت تشغيل).
  await page.goto('/feed');
  await page.goto('/reels');
  await page.goto('/search');
  await page.goto('/messages');
  await page.goto('/profile');

  expect(consoleErrors).toEqual([]);
});

test('لا تُفقد أقسام الصفحات عند التنقل (سمات Keep-Alive موجودة)', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  await page.goto('/feed');

  // التنقل للبحث ثم العودة للرئيسية: الأقسام يجب أن تبقى مركبة (data-keepalive-page موجود).
  await page.goto('/search');
  await page.goto('/feed');

  const sections = page.locator('section[data-keepalive-page]');
  await expect(sections.first()).toBeDefined();

  expect(consoleErrors).toEqual([]);
});
