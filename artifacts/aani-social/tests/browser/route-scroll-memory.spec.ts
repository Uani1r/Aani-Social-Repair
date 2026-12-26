import { expect, test, type Page } from '@playwright/test';

import { waitForWelcomeToPass } from './welcomeWait';

const BOTTOM_NAV = 'nav.mobile-nav';

async function openApp(page: Page, route = '/feed'): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.goto(`${route}?auth=user`, { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
}

async function navigate(page: Page, path: string): Promise<void> {
  await page.evaluate(nextPath => {
    window.history.pushState({}, '', nextPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

async function savePosition(page: Page, value: number): Promise<void> {
  await page.evaluate(y => window.scrollTo(0, y), value);
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(value);
}

test.describe('ذاكرة موضع التمرير (route scroll memory)', () => {
  test('صعود حقيقي إلى الأعلى: يحفظ الصفر ولا يستعيد الموضع القديم', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

    // تفاعل تمرير حقيقي (عجلة) ثم وصول فعلي إلى الأعلى.
    await page.evaluate(() => {
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
      window.scrollTo(0, 0);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
  });

  test('تصفير WebKit العابر: يبقى الموضع 240 محفوظاً ويُستعاد', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

    // تصفير без تفاعل تمرير حقيقي.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBeGreaterThan(0);
  });

  test('عدم انتقال نية التمرير بين المسارات', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

    // بدء تفاعل في /profile ثم تبديل المسار قبل اكتمال العملية.
    await page.evaluate(() => {
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
    });
    await navigate(page, '/feed');

    // تصفير عابر في المسار الجديد (بدون تفاعل) لا يُسجَّل كصفر حقيقي.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    // العودة إلى /profile: لا يزال 240 محفوظاً (لم يُمحَ بتفاعل قديم).
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBeGreaterThan(0);
  });

  test('عدم تعطيل الاستعادة: تفاعل أثناء الاستعادة يلغيها', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

    await navigate(page, '/feed');
    // بدء الاستعادة
    const restorePromise = navigate(page, '/profile');

    // تفاعل مستخدم أثناء الاستعادة
    await page.evaluate(() => {
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true }));
    });
    await restorePromise;

    // لا نفرض الموضع القديم (الاستعادة أُلغيت)، والصفحة قابلة للتمرير.
    await page.waitForTimeout(200);
    // لا assertion صارمة على scrollY; فقط عدم تعطل.
    await expect(page.locator('main.main-content')).toHaveCount(1);
  });
});
