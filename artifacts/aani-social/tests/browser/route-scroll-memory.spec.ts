import { expect, test, type Page } from '@playwright/test';

import { waitForWelcomeToPass } from './welcomeWait';
import { dragTouch, openCdpTouch } from './realTouchProbe';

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

    // تمرير فعلي بواسطة Playwright (Home) حتى scrollY = 0.
    await page.keyboard.press('Home');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
  });

  test('عجلة الفأرة: صعود فعلي إلى الأعلى (page.mouse.wheel) يحفظ الصفر', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

    // DIAG: inspect element under pointer before wheel.
    const diagBefore = await page.evaluate(() => {
      const el = document.elementFromPoint(640, 360);
      const chain: any[] = [];
      let n: Element | null = el;
      while (n && n !== document.documentElement) {
        const s = window.getComputedStyle(n);
        chain.push({ tag: n.tagName, cls: n.className, sh: n.scrollHeight, ch: n.clientHeight, st: n.scrollTop, oy: s.overflowY, oh: s.overflow });
        n = n.parentElement;
      }
      return { underPoint: el ? el.tagName + ' ' + el.className : null, window: { sh: document.documentElement.scrollHeight, bh: document.body.scrollHeight, ih: window.innerHeight, sy: window.scrollY }, chain: chain.slice(0, 8) };
    });
    console.log('DIAG wheel before:', JSON.stringify(diagBefore));

    // تمرير فعلي بعجلة الفأرة للأعلى حتى scrollY = 0.
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, -10000);
    await page.waitForTimeout(500);
    const diagAfter = await page.evaluate(() => window.scrollY);
    console.log('DIAG wheel after 500ms:', diagAfter);
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
  });

  test('تصفير WebKit العابر: يبقى الموضع 240 محفوظاً ويُستعاد', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

    // تصفير بدون تفاعل تمرير حقيقي.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBeGreaterThan(0);
  });

  test('إشارة لمس (اصطناعية، وليست سحباً حقيقياً): حفظ الصفر عند انتقال فعلي إلى الأعلى', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

    // حركة إصبع إلى أسفل (clientY يزيد) while scrollY > 0، ثم وصول فعلي إلى 0.
    await page.evaluate(() => {
      const target = document.body;
      const makeTouch = (clientY: number) => ({ identifier: 1, target, clientX: 90, clientY, pageX: 90, pageY: clientY });
      const dispatch = (type: string, clientY: number, active: boolean) => {
        const touch = makeTouch(clientY);
        const touches = active ? [touch] : [];
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', { value: touches });
        Object.defineProperty(event, 'targetTouches', { value: touches });
        Object.defineProperty(event, 'changedTouches', { value: [touch] });
        target.dispatchEvent(event);
      };
      // touchstart/touchmove while scrollY > 0 (no save yet; only sets intent).
      dispatch('touchstart', 100, true);
      dispatch('touchmove', 200, true);
      // Actual transition to 0 happens here; touch is still active.
      window.scrollTo(0, 0);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
    await page.evaluate(() => {
      const target = document.body;
      const touch = { identifier: 1, target, clientX: 90, clientY: 200, pageX: 90, pageY: 200 };
      const event = new Event('touchend', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: [] });
      Object.defineProperty(event, 'targetTouches', { value: [] });
      Object.defineProperty(event, 'changedTouches', { value: [touch] });
      target.dispatchEvent(event);
    });

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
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
    // بدء العودة (تبدأ الاستعادة).
    await navigate(page, '/profile');
    // تفاعل قبل اكتمال الاستعادة.
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(300);

    // الموضع القديم (240) لم يُفرض على المستخدم.
    const y = await page.evaluate(() => window.scrollY);
    expect(y).not.toBe(240);
  });
});


test.describe('تمرير لمس حقيقي (Chromium CDP) وعجلة داخل قائمة مستقلة', () => {
  test('سحب لمس حقيقي (CDP) إلى الأعلى يحفظ الصفر (Chromium فقط)', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'السحب اللمسي الحقيقي عبر CDP متاح على Chromium فقط.');

    await openApp(page, '/profile');
    await savePosition(page, 240);

    // آلية لمس فعلية يدعمها محرك الاختبار (Chromium CDP) مع تمكين
    // TouchEmulation، وليس TouchEvent اصطناعي ولا window.scrollTo.
    const touch = await openCdpTouch(page);
    try {
      // إصبع ي moves down (clientY يزيد) => تمرير الصفحة نحو الأعلى.
      await dragTouch(touch, { x: 640, y: 200 }, { x: 640, y: 500 }, 12, 16);
      await touch.end();
    } finally {
      await touch.detach();
    }

    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
  });

  test('عجلة داخل قائمة مستقلة لا تُسجَّل كنية لصفر الصفحة', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

    // إنشاء قائمة مستقلة قابلة للتمرير داخل الصفحة.
    await page.evaluate(() => {
      const box = document.createElement('div');
      box.id = 'independent-list';
      box.style.cssText = 'position:fixed;top:80px;left:20px;width:200px;height:120px;overflow:auto;background:#fff;z-index:9999;';
      for (let i = 0; i < 40; i += 1) {
        const row = document.createElement('div');
        row.textContent = `row ${i}`;
        row.style.height = '30px';
        box.appendChild(row);
      }
      document.body.appendChild(box);
    });

    // عجلة داخل القائمة (target != page) — لا يجب أن تُعد نية لتمرير الصفحة.
    await page.evaluate(() => {
      const box = document.getElementById('independent-list')!;
      box.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
    });

    // تصفير عابر للصفحة (WebKit-like) — لا حفظ صفر لأن النية لم تُسجَّل.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBeGreaterThan(0);
  });
});
