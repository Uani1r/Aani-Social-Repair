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

    await page.keyboard.press('Home');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
  });

  test('عجلة الفأرة: صعود فعلي إلى الأعلى (page.mouse.wheel) يحفظ الصفر', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

    const diagRoot = await page.evaluate(() => {
      const html = document.documentElement;
      const hs = window.getComputedStyle(html);
      const bs = window.getComputedStyle(document.body);
      const mc = document.querySelector('main.main-content') as HTMLElement | null;
      const mcs = mc ? window.getComputedStyle(mc) : null;
      const pts = [[10,10],[640,360]] as const;
      const under = pts.map(([x,y]) => {
        const el = document.elementFromPoint(x,y);
        const s = el ? window.getComputedStyle(el) : null;
        return { pt:[x,y], under: el ? (el.tagName + ' ' + (el.className||'').slice(0,80)) : null, pe: s?.pointerEvents, ta: s?.touchAction, oy: s?.overflowY, pos: s?.position, z: s?.zIndex };
      });
      return { htmlOy: hs.overflowY, htmlOh: hs.overflow, htmlSh: html.scrollHeight, htmlCh: html.clientHeight, bodyOy: bs.overflowY, bodyPos: bs.position, mcOy: mcs?.overflowY, mcOh: mcs?.overflow, mcSh: mc?.scrollHeight, mcCh: mc?.clientHeight, under };
    });
    console.log('DIAG root:', JSON.stringify(diagRoot));

    for (const pt of [[10,10],[640,360]] as const) {
      await page.mouse.move(pt[0], pt[1]);
      const before = await page.evaluate(() => window.scrollY);
      await page.mouse.wheel(0, -10000);
      await page.waitForTimeout(500);
      const after = await page.evaluate(() => window.scrollY);
      console.log('DIAG point', pt, 'before', before, 'after', after);
      await page.evaluate(() => window.scrollTo(0, 240));
      await page.waitForTimeout(100);
    }

    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, -10000);
    await page.waitForTimeout(300);
    const wheelMovedTo = await page.evaluate(() => window.scrollY);
    console.log('DIAG wheel real movement: from 240 to', wheelMovedTo);
    // أثبت أولاً أن الحدث أحدث تمريراً فعلياً في المستند قبل الحكم على حفظ الصفر.
    expect(wheelMovedTo, 'wheel did not scroll the document').toBeLessThan(240);
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
  });

  test('تصفير WebKit العابر: يبقى الموضع 240 محفوظاً ويُستعاد', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    const syTransient = await page.evaluate(() => window.scrollY);
    console.log('DIAG transient-zero return scrollY:', syTransient);
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBeGreaterThan(0);
  });

  test('إشارة لمس (اصطناعية، وليست سحباً حقيقياً): حفظ الصفر عند انتقال فعلي إلى الأعلى', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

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
      dispatch('touchstart', 100, true);
      dispatch('touchmove', 200, true);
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

    await page.evaluate(() => {
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
    });
    await navigate(page, '/feed');

    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBeGreaterThan(0);
  });

  test('عدم تعطيل الاستعادة: تفاعل أثناء الاستعادة يلغيها', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(300);

    const y = await page.evaluate(() => window.scrollY);
    console.log('DIAG restore-cancel y:', y);
    expect(y).not.toBe(240);
    // بعد إلغاء الاستعادة يجب أن يتمكن المستخدم من تغيير الموضع.
    await page.evaluate(() => window.scrollTo(0, 100));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(100);
  });
});

test.describe('تمرير لمس حقيقي (Chromium CDP) وعجلة داخل قائمة مستقلة', () => {
  test('سحب لمس حقيقي (CDP) إلى الأعلى يحفظ الصفر (Chromium فقط)', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'السحب اللمسي الحقيقي عبر CDP متاح على Chromium فقط.');

    await openApp(page, '/profile');
    await savePosition(page, 240);

    // تشخيص CDP: عنصر اللمس المستهدف، touch-action، ارتفاع المستند ونافذة العرض.
    const cdpBefore = await page.evaluate(() => {
      const mc = document.querySelector('main.main-content') as HTMLElement | null;
      const target = document.elementFromPoint(640, 200);
      const ts = target ? window.getComputedStyle(target) : null;
      (window as any).__cdpTouchEvents = [];
      const record = (type: string) => (e: Event) => {
        (window as any).__cdpTouchEvents.push({ type, target: (e.target as Element)?.tagName + ' ' + ((e.target as Element)?.className || '').slice(0,60) });
      };
      for (const t of ['touchstart','touchmove','touchend','touchcancel']) document.addEventListener(t, record(t), true);
      return {
        touchTarget: target ? target.tagName + ' ' + (target.className || '').slice(0,80) : null,
        touchAction: ts?.touchAction ?? null,
        docHeight: document.documentElement.scrollHeight,
        viewportHeight: window.innerHeight,
        scrollYBefore: window.scrollY,
        scrollingElementBefore: document.scrollingElement?.scrollTop ?? null,
      };
    });
    console.log('DIAG CDP before:', JSON.stringify(cdpBefore));

    const touch = await openCdpTouch(page);
    try {
      await dragTouch(touch, { x: 640, y: 200 }, { x: 640, y: 500 }, 12, 16);
      await touch.end();
    } finally {
      await touch.detach();
    }

    const cdpAfter = await page.evaluate(() => ({
      scrollYAfter: window.scrollY,
      scrollingElementAfter: document.scrollingElement?.scrollTop ?? null,
      touchEvents: (window as any).__cdpTouchEvents,
    }));
    console.log('DIAG CDP after:', JSON.stringify(cdpAfter));

    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);
  });

  test('عجلة داخل قائمة مستقلة لا تُسجَّل كنية لصفر الصفحة', async ({ page }) => {
    await openApp(page, '/profile');
    await savePosition(page, 240);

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

    await page.evaluate(() => {
      const box = document.getElementById('independent-list')!;
      box.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
    });

    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBe(0);

    await navigate(page, '/feed');
    await navigate(page, '/profile');
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 }).toBeGreaterThan(0);
  });
});
