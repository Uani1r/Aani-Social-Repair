import { expect, test, type Page } from '@playwright/test';

// ============================================================================
// نظام الخطوط وحجم النص في المتصفحين (Chromium + WebKit):
//
// يُثبت أن حجم 12px و16px و24px يصل إلى نصوص الواجهة الحقيقية (Tailwind
// والقياسي والعشوائي وCSS المباشر وinline fontSize)، وأن الأسماء والنصوص
// والأزرار لا تُقصّ، وأن RTL والأيقونات والأبعاد غير النصية لا تتغير.
//
// الصفحات: names-test (الملف/الهوية/رأس المنشور/التعليقات)، post-rendering
// (المنشورات والريلز)، feed-scroll (شريط القصص)، messages-auth (الرسائل)،
// admin-panel (لوحة الإدارة والنافذة المنبثقة)، وapp-runtime (القشرة
// والملف وإعدادات الخطوط).
// ============================================================================

const SIZES = [12, 16, 24] as const;
const FONT_SIZE_KEY = 'app_font_size';

type CssSnapshot = {
  scale: number;
  fontSize: string;
  dir: string;
};

async function setStoredSize(page: Page, size: number): Promise<void> {
  await page.evaluate(([key, value]) => {
    try {
      window.localStorage.setItem(key, String(value));
    } catch {
      // التخزين متاح عادة في هذه الصفحات؛ الاختبار يتحقق منه في fontPreferences.
    }
  }, [FONT_SIZE_KEY, size] as const);
}

/** ضبط شريط الحجم بقيمة صريحة بلا اعتماد على اتجاه أسهم RTL في المتصفحات. */
async function setSliderValue(page: Page, value: number): Promise<void> {
  const slider = page.locator('#fontSizeSlider');
  await expect(slider).toBeVisible();
  await slider.evaluate((element, next) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, String(next));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

async function expectScale(page: Page, size: number, label: string): Promise<void> {
  const snapshot = await page.evaluate<CssSnapshot>(() => {
    const root = document.documentElement;
    const raw = getComputedStyle(root).getPropertyValue('--app-font-scale').trim();
    return {
      scale: Number(raw),
      fontSize: root.style.getPropertyValue('--app-font-size'),
      dir: root.dir,
    };
  });
  expect(snapshot.scale, `${label}: --app-font-scale عند ${size}px`).toBeCloseTo(size / 16, 4);
  expect(snapshot.dir, `${label}: اتجاه التطبيق RTL`).toBe('rtl');
}

/** حالات عدم القراءة/القصّ لصناديق الأسماء الحقيقية ([data-name-fit]). */
async function nameProblems(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((sel) => {
    const problems: string[] = [];
    const boxes = Array.from(document.querySelectorAll(sel)) as HTMLElement[];
    if (boxes.length === 0) return ['no-name-boxes'];
    for (const el of boxes) {
      const content = el.querySelector(':scope > .name-fit-content') as HTMLElement | null;
      if (!content) {
        problems.push('missing-content');
        continue;
      }
      const boxRect = el.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      const contentStyle = getComputedStyle(content);
      const boxStyle = getComputedStyle(el);
      const mode = el.dataset.nameFit ?? '';
      if (mode === 'wrapped') problems.push(`wrapped:${content.textContent?.slice(0, 12)}`);
      if (/ellipsis/.test(contentStyle.textOverflow)) problems.push('ellipsis');
      if (!content.textContent?.trim()) problems.push('empty');

      const range = document.createRange();
      range.selectNodeContents(content);
      const lines: Array<{ top: number; bottom: number }> = [];
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width <= 0 || rect.height <= 0) continue;
        const line = lines.find((existing) => {
          const overlap = Math.min(existing.bottom, rect.bottom) - Math.max(existing.top, rect.top);
          const shortest = Math.min(existing.bottom - existing.top, rect.height);
          return overlap > shortest * 0.5;
        });
        if (!line) {
          lines.push({ top: rect.top, bottom: rect.bottom });
        } else {
          line.top = Math.min(line.top, rect.top);
          line.bottom = Math.max(line.bottom, rect.bottom);
        }
      }
      if (lines.length > 1) {
        problems.push(
          `lines=${lines.length}:${(content.textContent ?? '').trim().slice(0, 24)}:${lines.map(line => Math.round(line.top)).join(',')}`,
        );
      }

      const fontSize = Number.parseFloat(contentStyle.fontSize);
      if (!Number.isFinite(fontSize) || fontSize <= 0) {
        problems.push(`font-size=${fontSize}`);
      }

      const scrollMode = mode === 'scroll';
      const clipRect = scrollMode ? boxRect : contentRect;
      if (scrollMode && !/auto|scroll/.test(boxStyle.overflowX)) problems.push('scroll-not-scrollable');
      for (
        let node: HTMLElement | null = content;
        node && node !== document.body;
        node = node.parentElement
      ) {
        const style = getComputedStyle(node);
        if (!/hidden|clip/.test(style.overflowX)) continue;
        const rect = node.getBoundingClientRect();
        const borderLeft = Number.parseFloat(style.borderLeftWidth) || 0;
        const left = rect.left + borderLeft;
        const right = left + node.clientWidth;
        if (clipRect.left < left - 1 || clipRect.right > right + 1) {
          problems.push(`clipped-by:${node.tagName}.${String(node.className).slice(0, 40)}`);
          break;
        }
      }

      if (boxRect.left < -1 || boxRect.right > window.innerWidth + 1) problems.push('outside-viewport');
    }
    return problems;
  }, selector);
}

/** أزرار ظاهرة بلا قصّ ولا خروج أفقي عن الشاشة. */
async function buttonProblems(page: Page, rootSelector = 'body'): Promise<string[]> {
  return page.evaluate((rootSel) => {
    const problems: string[] = [];
    const root = document.querySelector(rootSel) ?? document.body;
    const buttons = Array.from(root.querySelectorAll('button')) as HTMLElement[];
    for (const button of buttons) {
      const style = getComputedStyle(button);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = button.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.left < -1 || rect.right > window.innerWidth + 1) {
        problems.push(`outside:${button.textContent?.trim().slice(0, 20)}`);
      }
      if (button.scrollWidth > button.clientWidth + 1 && !/auto|scroll/.test(style.overflowX)) {
        problems.push(`clipped:${button.textContent?.trim().slice(0, 20)}`);
      }
    }
    return problems;
  }, rootSelector);
}

async function expectNamesHealthy(page: Page, selector: string, label: string): Promise<void> {
  const problems = await nameProblems(page, selector);
  expect(problems, `${label}: ${JSON.stringify(problems)}`).toEqual([]);
}

test.describe('نظام الخطوط وحجم النص', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

  test('الملف الشخصي والهوية ورأس المنشور والتعليقات: 12/16/24 بلا قصّ وRTL سليم', async ({ page }) => {
    await page.goto('/names-test.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="harness-ready"]')).toBeVisible();

    for (const size of SIZES) {
      await setStoredSize(page, size);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-testid="harness-ready"]')).toBeVisible();
      await expectScale(page, size, 'الأسماء');

      // قصير الاسم يبقى بالحجم الأساسي text-lg (18px × النسبة) — أصغر قليلاً
      // من text-xl مع بقائه مقروءاً — ليثبت تحجيم Tailwind ويحفظ طلب تقليل اسم
      // رأس الملف الشخصي.
      const shortFontSize = await page
        .locator('[data-testid="profile-name"][data-case="short-arabic"] [data-name-fit] > .name-fit-content')
        .evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize));
      expect(shortFontSize, `text-lg عند ${size}px`).toBeCloseTo(18 * (size / 16), 1);

      await expectNamesHealthy(page, '[data-name-fit]', `أسماء ${size}px`);
      expect(await buttonProblems(page), `أزرار الأسماء عند ${size}px`).toEqual([]);

      const directions = await page.evaluate(() =>
        ['profile-name', 'identity', 'post-header'].map((id) => {
          const el = document.querySelector(`[data-testid="${id}"]`);
          return el ? getComputedStyle(el).direction : 'missing';
        }),
      );
      expect(directions, `RTL داخل الأقسام عند ${size}px`).toEqual(['rtl', 'rtl', 'rtl']);
    }
  });

  test('المنشورات والريلز: النصوص العشوائية والأزرار تتدرج والأيقونات ثابتة', async ({ page }) => {
    await page.goto('/post-rendering-test.html?longNames=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="feed-rendering"]')).toBeVisible();

    const iconWidths: number[] = [];
    for (const size of SIZES) {
      await setStoredSize(page, size);
      await page.goto('/post-rendering-test.html?longNames=1', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-testid="feed-rendering"]')).toBeVisible({ timeout: 30_000 });
      await expectScale(page, size, 'المنشورات');

      // status text-[13px] → 13px × النسبة (يثبت تحويل أصناف Tailwind العشوائية).
      const arbitrary = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="feed-rendering"]');
        if (!root) return null;
        const el = Array.from(root.querySelectorAll('*')).find(node =>
          node.classList.contains('text-[13px]'),
        ) as HTMLElement | undefined;
        if (!el) return null;
        const style = getComputedStyle(el);
        return {
          fontSize: Number.parseFloat(style.fontSize),
          overflow: style.textOverflow,
        };
      });
      expect(arbitrary, `عنصر text-[13px] موجود عند ${size}px`).not.toBeNull();
      expect(arbitrary!.fontSize, `text-[13px] عند ${size}px`).toBeCloseTo(13 * (size / 16), 1);
      expect(arbitrary!.overflow).not.toMatch(/ellipsis/);

      // الأيقونة (Heart lucide size=21) لا تتغير بتغير حجم النص.
      const iconWidth = await page
        .locator('[data-testid="feed-rendering"] svg.lucide-heart')
        .first()
        .evaluate(element => element.getBoundingClientRect().width);
      iconWidths.push(iconWidth);
      expect(iconWidth, `أيقونة القلب ظاهرة وثابتة عند ${size}px`).toBeGreaterThan(10);
      expect(iconWidth, `أيقونة القلب لا تتبع حجم النص عند ${size}px`).toBeLessThan(30);

      await expectNamesHealthy(
        page,
        '[data-testid="feed-rendering"] [data-name-fit]',
        `أسماء المنشورات ${size}px`,
      );
      expect(await buttonProblems(page, '[data-testid="feed-rendering"]'), `أزرار المنشورات عند ${size}px`).toEqual([]);

      // الريلز: الشاشة تُركَّب والاسم والأزرار سليمة.
      await page.goto('/rendering/reels', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-testid="reels-rendering"]')).toBeVisible({ timeout: 30_000 });
      await expectScale(page, size, 'الريلز');
      await expectNamesHealthy(
        page,
        '[data-testid="reels-rendering"] [data-name-fit]',
        `أسماء الريلز ${size}px`,
      );
      expect(await buttonProblems(page, '[data-testid="reels-rendering"]'), `أزرار الريلز عند ${size}px`).toEqual([]);
    }
    expect(new Set(iconWidths.map(width => Math.round(width * 10))).size, 'عرض الأيقونة لا يتغير مع حجم النص').toBe(1);
  });

  test('شريط القصص: نص القصة يتبع الحجم ولا يخرج الشريط عن التخطيط', async ({ page }) => {
    await page.goto('/feed-scroll-test.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.unified-story-label').first()).toBeVisible({ timeout: 30_000 });

    for (const size of SIZES) {
      await setStoredSize(page, size);
      await page.goto('/feed-scroll-test.html', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('.unified-story-label').first()).toBeVisible({ timeout: 30_000 });
      await expectScale(page, size, 'القصص');

      const label = page.locator('.unified-story-label').first();
      await expect(label).toHaveText('قصتك');
      const fontSize = await label.evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize));
      expect(fontSize, `حجم نص القصة 12px × النسبة عند ${size}px`).toBeCloseTo(12 * (size / 16), 1);

      const itemRect = await page.locator('.unified-story-item').first().boundingBox();
      expect(itemRect, `عنصر القصة ظاهر عند ${size}px`).not.toBeNull();
      expect(itemRect!.x, 'بداية القصة داخل الشاشة').toBeGreaterThanOrEqual(-1);
      expect(itemRect!.x + itemRect!.width, 'نهاية القصة داخل الشاشة').toBeLessThanOrEqual(391);
      expect(await page.locator('.unified-story-avatar').first().boundingBox(), 'صورة القصة ظاهرة').not.toBeNull();
    }
  });

  test('الرسائل: أسماء المحادثات الخمس والأزرار بلا قصّ عند 12/16/24', async ({ page }) => {
    await page.goto('/messages-auth-test.html?names=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#messages-auth-harness')).toBeVisible({ timeout: 30_000 });

    for (const size of SIZES) {
      await setStoredSize(page, size);
      // فتح الصفحة من جديد (مسارات الرسائل قد تبدّل العنوان بعد التركيب).
      await page.goto('/messages-auth-test.html?names=1', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#messages-auth-harness')).toBeVisible({ timeout: 30_000 });
      await page.waitForFunction(
        () => {
          const el = document.getElementById('messages-auth-harness');
          return Boolean(el && el.children.length > 0);
        },
        undefined,
        { timeout: 20_000 },
      );
      await expect(page.locator('[data-testid="harness-error"]')).toHaveCount(0);
      await expectScale(page, size, 'الرسائل');

      await expect(page.locator('.messages-chat-item')).toHaveCount(5);
      await expectNamesHealthy(
        page,
        '.messages-user-chip [data-name-fit], .messages-chat-name [data-name-fit]',
        `أسماء الرسائل ${size}px`,
      );
      expect(await buttonProblems(page, '.messages-content'), `أزرار الرسائل عند ${size}px`).toEqual([]);
      const times = page.locator('.messages-chat-time');
      await expect(times.first()).toBeVisible();
      const timeFont = await times.first().evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize));
      expect(timeFont, `نص الوقت يتدرج مع الحجم عند ${size}px`).toBeGreaterThan(0);
    }
  });

  test('لوحة الإدارة والنافذة المنبثقة: CSS المباشر يتبع الحجم والأسماء بلا قصّ', async ({ page }) => {
    await page.goto('/admin-panel-test.html?dataset=accounts&longNames=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="console-close"]')).toBeVisible({ timeout: 30_000 });

    for (const size of SIZES) {
      await setStoredSize(page, size);
      await page.goto('/admin-panel-test.html?dataset=accounts&longNames=1', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-testid="console-close"]')).toBeVisible({ timeout: 30_000 });
      await expectScale(page, size, 'الإدارة');

      // console.css مباشرة: 30px في العنوان الرئيسي → 30px × النسبة.
      const titleSize = await page
        .locator('.aani-console-header__title')
        .evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize));
      expect(titleSize, `عنوان لوحة الإدارة 30px × النسبة عند ${size}px`).toBeCloseTo(30 * (size / 16), 1);
      const consoleDir = await page
        .locator('.aani-console-root')
        .evaluate(element => getComputedStyle(element).direction);
      expect(consoleDir, `اتجاه لوحة الإدارة RTL عند ${size}px`).toBe('rtl');

      await page.locator('[data-testid="console-section-accounts"]').click();
      await expect(page.locator('[data-testid="account-row"]').first()).toBeVisible({ timeout: 30_000 });
      await expectNamesHealthy(
        page,
        '[data-testid="account-row"] .aani-console-row__name [data-name-fit]',
        `أسماء حسابات الإدارة ${size}px`,
      );

      // النافذة المنبثقة (بيانات الحساب) تُفتح ولا تخرج عن الشاشة أو تُقصّ عنوانها.
      const firstName = (await page.locator('[data-testid="account-row"]').first().getAttribute('data-name')) ?? '';
      await page.locator('[data-testid="account-row"]').first().locator('.aani-console-row__name').click();
      const modal = page.locator('[data-testid="console-modal"]');
      await expect(modal).toBeVisible({ timeout: 30_000 });
      await expectNamesHealthy(
        page,
        '[data-testid="console-modal"] [data-name-fit]',
        `أسماء نافذة الإدارة ${size}px`,
      );
      await expect(modal.locator('.aani-console-modal__title')).toContainText(firstName.slice(0, 10));
      await modal.locator('.aani-console-close').click();
      await expect(modal).toHaveCount(0);
    }
  });

  test('القشرة وإعدادات الخطوط: التبويبات تتدرج والأيقونات ثابتة ولوحة الخط تعمل عند 12/16/24', async ({ page }) => {
    await page.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('nav.mobile-nav')).toBeVisible({ timeout: 30_000 });

    const navIconWidths: number[] = [];
    for (const size of SIZES) {
      await setStoredSize(page, size);
      await page.goto('/feed?auth=user', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('nav.mobile-nav')).toBeVisible({ timeout: 30_000 });
      await expectScale(page, size, 'الرئيسية');

      const navLabel = page.locator('nav.mobile-nav a span:last-child').first();
      const navFont = await navLabel.evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize));
      expect(navFont, `تبويب الرئيسية text-[10px] عند ${size}px`).toBeCloseTo(10 * (size / 16), 1);
      const navIconWidth = await page
        .locator('nav.mobile-nav svg')
        .first()
        .evaluate(element => element.getBoundingClientRect().width);
      navIconWidths.push(navIconWidth);
      expect(navIconWidth, `أيقونة التبويب ظاهرة وثابتة عند ${size}px`).toBeGreaterThan(10);
      expect(navIconWidth, `أيقونة التبويب لا تتبع حجم النص عند ${size}px`).toBeLessThan(30);

      const navLinks = page.locator('nav.mobile-nav a');
      const count = await navLinks.count();
      expect(count).toBe(5);
      for (let index = 0; index < count; index += 1) {
        const rect = await navLinks.nth(index).boundingBox();
        expect(rect, `تبويب ${index} ظاهر عند ${size}px`).not.toBeNull();
        expect(rect!.x, `بداية التبويب ${index}`).toBeGreaterThanOrEqual(-1);
        expect(rect!.x + rect!.width, `نهاية التبويب ${index}`).toBeLessThanOrEqual(391);
      }

      // صفحة الملف ثم نافذة الإعدادات ثم لوحة الخطوط وحجم النص الحقيقية.
      await page.goto('/profile?auth=user', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
      await expectScale(page, size, 'الملف الشخصي');
      const more = page.locator('button[aria-label="المزيد من خيارات الملف الشخصي"]');
      await expect(more).toBeVisible({ timeout: 30_000 });
      await more.click();
      await expect(page.locator('.profile-settings-overlay')).toBeVisible({ timeout: 30_000 });
      await page.getByRole('button', { name: /الخطوط وحجم النص/ }).click();
      await expect(page.locator('#fontGrid')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('.font-option-btn')).toHaveCount(13);
      await expect(page.locator('#currentSizeBadge')).toHaveText(`${size}px`);

      await page.locator('#toggleSizeBtn').click();
      const slider = page.locator('#fontSizeSlider');
      await expect(slider).toBeVisible();
      await expect(slider).toHaveAttribute('min', '12');
      await expect(slider).toHaveAttribute('max', '24');
      await expect(slider).toHaveAttribute('step', '1');
      await expect(slider).toHaveValue(String(size));
      const preview = page.locator('#sizePreviewText');
      await expect(preview).toBeVisible();
      const previewFont = await preview.evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize));
      expect(previewFont, `معاينة حجم النص ${size}px`).toBeCloseTo(size, 1);
      const previewDir = await preview.evaluate(element => getComputedStyle(element).direction);
      expect(previewDir, 'المعاينة RTL').toBe('rtl');
      await expect(page.locator('#saveFontSettingsBtn')).toBeVisible();
      await expect(page.getByRole('button', { name: /استعادة الإعدادات الافتراضية/ })).toBeVisible();
    }
    expect(
      new Set(navIconWidths.map(width => Math.round(width * 10))).size,
      'أيقونات التبويبات لا تتغير مع حجم النص',
    ).toBe(1);
  });

  test('فشل localStorage: يُطبَّق الإعداد للجلسة وتظهر رسالة جلسة فقط لا نجاح حفظ', async ({ page }) => {
    await page.goto('/profile?auth=user', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
    await page.locator('button[aria-label="المزيد من خيارات الملف الشخصي"]').click();
    await expect(page.locator('.profile-settings-overlay')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: /الخطوط وحجم النص/ }).click();
    await expect(page.locator('#fontGrid')).toBeVisible({ timeout: 30_000 });

    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      (window as unknown as { __restoreSetItem?: () => void }).__restoreSetItem = () => {
        Storage.prototype.setItem = original;
      };
      Storage.prototype.setItem = function setItem() {
        throw new Error('storage unavailable');
      };
    });

    await page.locator('.font-option-btn[data-font-id="cairo"]').click();
    await page.locator('#saveFontSettingsBtn').click();
    await expect(page.getByText(/لهذه الجلسة فقط/)).toBeVisible({ timeout: 10_000 });

    const applied = await page.evaluate(() => ({
      family: document.documentElement.style.getPropertyValue('--app-font-family'),
      scale: document.documentElement.style.getPropertyValue('--app-font-scale'),
    }));
    expect(applied.family, 'الخط طُبّق للجلسة رغم فشل الحفظ').toContain('Cairo');
    expect(applied.scale, 'الحجم بقي مطبقاً للجلسة').toBe('1');

    await page.evaluate(() => {
      (window as unknown as { __restoreSetItem?: () => void }).__restoreSetItem?.();
    });
  });

  test('نموذج مستقل: inline fontSize وstyle وvar وclamp تتدرج والأيقونات/SVG/pseudo ثابتة بلا مضاعفة', async ({ page }) => {
    await page.goto('/font-scale-test.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="font-scale-harness"]')).toBeVisible({ timeout: 30_000 });

    for (const size of SIZES) {
      await setStoredSize(page, size);
      await page.goto('/font-scale-test.html', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-testid="font-scale-harness"]')).toBeVisible({ timeout: 30_000 });
      await expectScale(page, size, 'النموذج المستقل');
      const scale = size / 16;

      const snapshot = await page.evaluate(() => {
        const fontOf = (testId: string) => {
          const el = document.querySelector(`[data-testid="${testId}"]`) as HTMLElement | null;
          return el ? Number.parseFloat(getComputedStyle(el).fontSize) : null;
        };
        const crumb = document.querySelector('[data-testid="crumb"]');
        const crumbBefore = crumb ? getComputedStyle(crumb, '::before') : null;
        const iconFont = document.querySelector('[data-testid="icon-font"]') as HTMLElement | null;
        const svg = document.querySelector('[data-testid="svg-icon"]') as SVGElement | null;
        const box = document.querySelector('[data-testid="fixed-box"]') as HTMLElement | null;
        const harness = document.querySelector('[data-testid="font-scale-harness"]') as HTMLElement | null;
        return {
          inline: fontOf('inline-text'),
          domAssigned: fontOf('dom-assigned'),
          css: fontOf('css-text'),
          varFallback: fontOf('var-text'),
          calc: fontOf('calc-text'),
          clamp: fontOf('clamp-text'),
          styleTag: fontOf('style-tag-text'),
          alreadyScaled: fontOf('already-scaled'),
          markedIcon: fontOf('marked-icon'),
          iconFontSize: iconFont ? Number.parseFloat(getComputedStyle(iconFont).fontSize) : null,
          iconFontFamily: iconFont ? getComputedStyle(iconFont).fontFamily : '',
          crumbGlyphSize: crumbBefore ? Number.parseFloat(crumbBefore.fontSize) : null,
          svgWidth: svg ? svg.getBoundingClientRect().width : null,
          svgHeight: svg ? svg.getBoundingClientRect().height : null,
          boxWidth: box ? box.getBoundingClientRect().width : null,
          boxHeight: box ? box.getBoundingClientRect().height : null,
          boxFontSize: box ? Number.parseFloat(getComputedStyle(box).fontSize) : null,
          dir: harness ? getComputedStyle(harness).direction : '',
        };
      });

      expect(snapshot.inline, `inline fontSize × النسبة عند ${size}px`).toBeCloseTo(12 * scale, 1);
      expect(snapshot.domAssigned, `style.fontSize = assignment عند ${size}px`).toBeCloseTo(11 * scale, 1);
      expect(snapshot.css, `CSS داخل <style> عند ${size}px`).toBeCloseTo(13 * scale, 1);
      expect(snapshot.varFallback, `var fallback عند ${size}px`).toBeCloseTo(14 * scale, 1);
      expect(snapshot.calc, `calc متغير+ثابت عند ${size}px`).toBeCloseTo(12 * scale, 1);
      expect(snapshot.clamp, `clamp عند ${size}px`).toBeCloseTo(30 * scale, 1);
      expect(snapshot.styleTag, `CSS في <style> عند ${size}px`).toBeCloseTo(13 * scale, 1);
      // القيمة المحجَّمة مسبقاً مرة واحدة فقط (لا مضاعفة).
      expect(snapshot.alreadyScaled, `قيمة محجَّمة مسبقاً عند ${size}px`).toBeCloseTo(10 * scale, 1);

      // رموز غير نصية: حجمها لا يتغير مع حجم النص.
      expect(snapshot.markedIcon, `رمز معلَّم عند ${size}px`).toBeCloseTo(18, 1);
      expect(snapshot.iconFontSize, `خط أيقونات عند ${size}px`).toBeCloseTo(24, 1);
      expect(snapshot.iconFontFamily, 'خط الأيقونات محفوظ').toContain('Material Icons');
      expect(snapshot.crumbGlyphSize, `pseudo-glyph عند ${size}px`).toBeCloseTo(16, 1);
      expect(snapshot.svgWidth, `عرض SVG عند ${size}px`).toBeCloseTo(20, 1);
      expect(snapshot.svgHeight, `ارتفاع SVG عند ${size}px`).toBeCloseTo(20, 1);

      // الأبعاد غير النصية ثابتة، ونص الصندوق نفسه يتدرج.
      expect(snapshot.boxWidth, `عرض الصندوق عند ${size}px`).toBeCloseTo(32, 1);
      expect(snapshot.boxHeight, `ارتفاع الصندوق عند ${size}px`).toBeCloseTo(32, 1);
      expect(snapshot.boxFontSize, `نص الصندوق عند ${size}px`).toBeCloseTo(14 * scale, 1);
      expect(snapshot.dir, 'النموذج RTL').toBe('rtl');
    }
  });

  test('حفظ المتصفح: نجاح يستمر بعد إعادة التحميل وفشل جزئي للمفتاح الثاني يستعيد السابق', async ({ page }) => {
    await page.goto('/profile?auth=user', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
    await page.locator('button[aria-label="المزيد من خيارات الملف الشخصي"]').click();
    await expect(page.locator('.profile-settings-overlay')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: /الخطوط وحجم النص/ }).click();
    await expect(page.locator('#fontGrid')).toBeVisible({ timeout: 30_000 });

    // نجاح كامل: Cairo وحجم 24 ثم إعادة تحميل الصفحة.
    await page.locator('.font-option-btn[data-font-id="cairo"]').click();
    await page.locator('#toggleSizeBtn').click();
    await setSliderValue(page, 24);
    await expect(page.locator('#currentSizeBadge')).toHaveText('24px');
    await page.locator('#saveFontSettingsBtn').click();
    await expect(page.getByText(/تم حفظ الخط وحجم النص/)).toBeVisible({ timeout: 10_000 });

    const appliedSuccess = await page.evaluate(() => ({
      family: document.documentElement.style.getPropertyValue('--app-font-family'),
      scale: document.documentElement.style.getPropertyValue('--app-font-scale'),
      storedFont: window.localStorage.getItem('app_font_id'),
      storedSize: window.localStorage.getItem('app_font_size'),
    }));
    expect(appliedSuccess.family).toContain('Cairo');
    expect(appliedSuccess.scale).toBe('1.5');
    expect(appliedSuccess.storedFont).toBe('cairo');
    expect(appliedSuccess.storedSize).toBe('24');

    await page.goto('/profile?auth=user', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--app-font-scale')))
      .toBe('1.5');
    await page.locator('button[aria-label="المزيد من خيارات الملف الشخصي"]').click();
    await expect(page.locator('.profile-settings-overlay')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: /الخطوط وحجم النص/ }).click();
    await expect(page.locator('#currentSizeBadge')).toHaveText('24px', { timeout: 30_000 });

    // فشل جزئي: كتابة app_font_size فقط تفشل — app_font_id يُستعاد إلى cairo/24 السابق.
    await page.evaluate(() => {
      const originalSet = Storage.prototype.setItem;
      const w = window as unknown as { __restoreSetItem?: () => void };
      w.__restoreSetItem = () => {
        Storage.prototype.setItem = originalSet;
      };
      Storage.prototype.setItem = function setItem(key: string, value: string) {
        if (key === 'app_font_size') throw new Error('size key failed');
        return originalSet.call(this, key, value);
      };
    });

    await page.locator('.font-option-btn[data-font-id="vazirmatn"]').click();
    await page.locator('#toggleSizeBtn').click();
    await setSliderValue(page, 20);
    await expect(page.locator('#currentSizeBadge')).toHaveText('20px');
    await page.locator('#saveFontSettingsBtn').click();
    await expect(page.getByText(/لهذه الجلسة فقط/)).toBeVisible({ timeout: 10_000 });

    const afterPartial = await page.evaluate(() => ({
      family: document.documentElement.style.getPropertyValue('--app-font-family'),
      scale: document.documentElement.style.getPropertyValue('--app-font-scale'),
      storedFont: window.localStorage.getItem('app_font_id'),
      storedSize: window.localStorage.getItem('app_font_size'),
    }));
    // الجلسة تطبّق الاختيار الجديد…
    expect(afterPartial.family).toContain('Vazirmatn');
    expect(afterPartial.scale).toBe(String(20 / 16));
    // …لكن المفتاح الأول استُعيد إلى السابق (cairo) والحجم السابق 24 بقي.
    expect(afterPartial.storedFont).toBe('cairo');
    expect(afterPartial.storedSize).toBe('24');

    await page.evaluate(() => {
      (window as unknown as { __restoreSetItem?: () => void }).__restoreSetItem?.();
    });
    await page.goto('/profile?auth=user', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
    await expect
      .poll(() => page.evaluate(() => ({
        hasCairo: document.documentElement.style
          .getPropertyValue('--app-font-family')
          .includes('Cairo'),
        scale: document.documentElement.style.getPropertyValue('--app-font-scale'),
      })))
      .toEqual({ hasCairo: true, scale: '1.5' });
    await page.locator('button[aria-label="المزيد من خيارات الملف الشخصي"]').click();
    await expect(page.locator('.profile-settings-overlay')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: /الخطوط وحجم النص/ }).click();
    await expect(page.locator('#currentSizeBadge')).toHaveText('24px', { timeout: 30_000 });
  });

  test('محتوى القصة المحفوظ: 30px و60px ثابتان، والمعاينة والأرشيف بلا مقياس التطبيق، ونصوص المحرر تتبع Slider', async ({ page }) => {
    // صفحة العرض أولاً كي يُكتب app_font_size في أصل المتصفح نفسه قبل كل قياس.
    await page.goto('/story-font-scale-test.html?view=viewer', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="story-scale-viewer"]')).toBeVisible({ timeout: 30_000 });

    for (const size of SIZES) {
      await setStoredSize(page, size);
      const scale = size / 16;

      // 1) عارض القصة: طبقة قديمة (بلا type) 30px وطبقة جديدة (type: 'text') 60px تبقى ثابتتين.
      await page.goto('/story-font-scale-test.html?view=viewer', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-testid="story-scale-viewer"]')).toBeVisible({ timeout: 30_000 });
      await expectScale(page, size, 'عارض القصة');
      const viewer = await page.evaluate(() => {
        const layerInfo = (rootId: string, text: string) => {
          const root = document.querySelector(`[data-testid="${rootId}"]`);
          const el = Array.from(root?.querySelectorAll('div') ?? []).find(
            node => node.textContent?.includes(text) && (node as HTMLElement).style.fontSize,
          ) as HTMLElement | undefined;
          if (!el) return null;
          return {
            fontSize: Number.parseFloat(getComputedStyle(el).fontSize),
            transform: el.style.transform,
          };
        };
        const snapshot = JSON.parse(
          (window as unknown as { __storyScaleSnapshot?: string }).__storyScaleSnapshot ?? '[]',
        ) as Array<{ fontSize?: number; type?: string; scale?: number; rotation?: number }>;
        return {
          thirty: layerInfo('viewer-30', 'قصة محفوظة 30'),
          sixty: layerInfo('viewer-60', 'قصة محفوظة 60'),
          legacy: snapshot[0],
          modern: snapshot[1],
        };
      });
      expect(viewer.thirty?.fontSize, `حجم الطبقة القديمة 30px عند ${size}px`).toBeCloseTo(30, 1);
      expect(viewer.sixty?.fontSize, `حجم الطبقة الجديدة 60px عند ${size}px`).toBeCloseTo(60, 1);
      expect(viewer.sixty?.transform, 'scale محفوظ').toContain('scale(1.25)');
      expect(viewer.sixty?.transform, 'rotation محفوظ').toContain('rotate(15deg)');
      expect(viewer.legacy, 'الطبقة القديمة بلا type وبحجم 30').toMatchObject({ fontSize: 30, scale: 1 });
      expect(viewer.legacy.type, 'الطبقة القديمة بلا type').toBeUndefined();
      expect(viewer.modern, 'الطبقة الجديدة type وحجم 60 وscale 1.25').toMatchObject({
        type: 'text',
        fontSize: 60,
        scale: 1.25,
        rotation: 15,
      });

      // 2) محرر القصة: المعاينة والحقل بحجم اختيار المنشئ 30 و60 دون مقياس، ونص الواجهة يتبع المقياس.
      for (const storySize of [30, 60] as const) {
        await page.goto(`/story-font-scale-test.html?view=editor&size=${storySize}`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('[data-testid="story-scale-editor"]')).toBeVisible({ timeout: 30_000 });
        await expectScale(page, size, `محرر القصة ${storySize}`);
        const editor = await page.evaluate(() => {
          const root = document.querySelector('[data-testid="story-scale-editor"]');
          const preview = root?.querySelector('p[aria-hidden="true"]');
          const input = root?.querySelector('textarea');
          const label = Array.from(root?.querySelectorAll('span') ?? []).find(
            node => node.textContent?.trim() === 'محرر النص',
          );
          const sizeOf = (el: Element | null | undefined) => (
            el ? Number.parseFloat(getComputedStyle(el).fontSize) : null
          );
          return {
            preview: sizeOf(preview),
            input: sizeOf(input),
            label: sizeOf(label),
          };
        });
        expect(editor.preview, `معاينة المحرر ${storySize}px عند ${size}px`).toBeCloseTo(storySize, 1);
        expect(editor.input, `حقل المحرر ${storySize}px عند ${size}px`).toBeCloseTo(storySize, 1);
        expect(editor.label, `نص واجهة المحرر text-[12px] × النسبة عند ${size}px`).toBeCloseTo(12 * scale, 1);
      }

      // 3) معاينة أرشيف القصص: نسبة التصغير الأصلية 0.22 تبقى ثابتة بلا مقياس التطبيق.
      await page.goto('/story-font-scale-test.html?view=archive', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-testid="story-scale-archive"]')).toBeVisible({ timeout: 30_000 });
      await page.evaluate(() => {
        const root = document.querySelector('[data-testid="story-scale-archive"]');
        const button = Array.from(root?.querySelectorAll('button') ?? []).find(
          node => node.textContent?.includes('الأرشيف'),
        );
        button?.click();
      });
      await expect(page.getByText('قصة أرشيف 30')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText('قصة أرشيف 60')).toBeVisible({ timeout: 10_000 });
      const archive = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="story-scale-archive"]');
        const sizeOfText = (text: string) => {
          const el = Array.from(root?.querySelectorAll('span') ?? []).find(
            node => node.textContent?.trim() === text && (node as HTMLElement).style.fontSize,
          ) as HTMLElement | undefined;
          return el ? Number.parseFloat(getComputedStyle(el).fontSize) : null;
        };
        const title = Array.from(root?.querySelectorAll('h2') ?? []).find(
          node => node.textContent?.includes('إضافة إلى قصة'),
        );
        return {
          thirty: sizeOfText('قصة أرشيف 30'),
          sixty: sizeOfText('قصة أرشيف 60'),
          title: title ? Number.parseFloat(getComputedStyle(title).fontSize) : null,
        };
      });
      expect(archive.thirty, `أرشيف 30 × 0.22 عند ${size}px`).toBeCloseTo(30 * 0.22, 1);
      expect(archive.sixty, `أرشيف 60 × 0.22 عند ${size}px`).toBeCloseTo(60 * 0.22, 1);
      expect(archive.title, `عنوان لوحة الأرشيف text-[15px] × النسبة عند ${size}px`).toBeCloseTo(15 * scale, 1);
    }
  });
});


/**
 * قائمة الخطوط وافتراضي Geeza Pro: الشكل الجديد (كلمة «آني» وحدها) والخط
 * الافتراضي قبل أول رسم وبعد تحميل بيانات الحساب، وتفضيلات الحساب المحلية.
 */
const PICKER_FAMILIES: Record<string, string> = {
  'geeza-pro': 'Geeza Pro',
  'alexandria': 'Alexandria',
  'sf-arabic': 'SF Arabic',
  'sf-rounded': 'SF Arabic Rounded',
  'sf-display': 'SF Pro Display',
  'ibm-plex': 'IBM Plex Sans Arabic',
  'noto-sans': 'Noto Sans Arabic',
  'vazirmatn': 'Vazirmatn',
  'readex-pro': 'Readex Pro',
  'tajawal': 'Tajawal',
  'cairo': 'Cairo',
  'noto-naskh': 'Noto Naskh Arabic',
  'mono-hybrid': 'JetBrains Mono',
};

const TECHNICAL_FONT_NAMES = [
  'Alexandria',
  'Cairo',
  'Tajawal',
  'IBM Plex',
  'Vazirmatn',
  'Readex',
  'Noto',
  'SF Arabic',
  'SF Rounded',
  'SF Display',
  'JetBrains',
  'Geeza',
  'Aani',
];

async function openFontPicker(page: Page): Promise<void> {
  await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
  await page.locator('button[aria-label="المزيد من خيارات الملف الشخصي"]').click();
  await expect(page.locator('.profile-settings-overlay')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /الخطوط وحجم النص/ }).click();
  await expect(page.locator('#fontGrid')).toBeVisible({ timeout: 30_000 });
}

test.describe('قائمة الخطوط وافتراضي Geeza Pro', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

  test('الخط الافتراضي Geeza Pro قبل أول رسم وبعد بيانات الحساب، وكل بطاقة «آني» بخطها', async ({ page }) => {
    // يلتقط أول قيمة محسوبة للخط على :root (أول ورقة أنماط/أول رسم): يجب أن
    // تكون Geeza Pro، فلا تظهر Alexandria ثم تتبدّل عند تحميل بيانات الحساب.
    await page.addInitScript(() => {
      const holder = window as unknown as { __firstRenderedFont?: string };
      const poll = (attempts: number) => {
        if (holder.__firstRenderedFont) return;
        const root = document.documentElement;
        const value = root ? getComputedStyle(root).getPropertyValue('--app-font-family').trim() : '';
        if (value) {
          holder.__firstRenderedFont = value;
          return;
        }
        if (attempts < 300) window.requestAnimationFrame(() => poll(attempts + 1));
      };
      document.addEventListener('DOMContentLoaded', () => poll(0), { once: true });
      poll(0);
    });
    // معطى الحساب الافتراضي في البديل هو alexandria (الافتراضي القديم في القاعدة).
    await page.goto('/profile?auth=user&font=alexandria', { waitUntil: 'domcontentloaded' });
    await openFontPicker(page);

    const applied = await page.evaluate(() => {
      const holder = window as unknown as { __firstRenderedFont?: string };
      // قاعدة :root في أوراق الأنماط المحلية: الخط المطبَّق قبل أي كتابة inline.
      let cssRuleFont = '';
      for (const sheet of Array.from(document.styleSheets)) {
        let rules: CSSRuleList;
        try {
          rules = sheet.cssRules;
        } catch {
          continue;
        }
        for (const rule of Array.from(rules)) {
          if (rule instanceof CSSStyleRule && rule.selectorText === ':root') {
            const value = rule.style.getPropertyValue('--app-font-family');
            if (value) cssRuleFont = value.trim();
          }
        }
      }
      return {
        first: holder.__firstRenderedFont ?? '',
        cssRuleFont,
        current: document.documentElement.style.getPropertyValue('--app-font-family'),
        scale: document.documentElement.style.getPropertyValue('--app-font-scale'),
        storedFont: window.localStorage.getItem('app_font_id'),
        bodyFontSize: getComputedStyle(document.body).fontSize,
      };
    });
    expect(applied.cssRuleFont, 'قاعدة :root الافتراضية هي Geeza Pro').toContain('Geeza Pro');
    expect(applied.cssRuleFont, 'لا Alexandria في قاعدة :root الافتراضية').not.toContain('Alexandria');
    expect(applied.first, 'الخط قبل أول رسم هو Geeza Pro').toContain('Geeza Pro');
    expect(applied.first, 'لا Alexandria قبل أول رسم').not.toContain('Alexandria');
    expect(applied.current, 'بعد تحميل بيانات الحساب (alexandria القديمة) يبقى Geeza Pro').toContain('Geeza Pro');
    expect(applied.current, 'لا Alexandria بعد تحميل الحساب').not.toContain('Alexandria');
    expect(applied.scale, 'الحجم الافتراضي 16px').toBe('1');
    expect(applied.bodyFontSize, 'حجم النص الافتراضي 16px').toBe('16px');
    expect(applied.storedFont, 'بلا اختيار محلي لم يُكتب شيء').toBeNull();

    const picker = await page.evaluate(() => {
      const panel = document.querySelector('.profile-settings-font-preferences') as HTMLElement | null;
      const cards = Array.from(document.querySelectorAll<HTMLButtonElement>('.font-option-btn'));
      return {
        panelText: panel?.innerText ?? '',
        cards: cards.map(card => {
          const preview = card.querySelector('.font-option-preview');
          const box = card.getBoundingClientRect();
          const previewBox = preview?.getBoundingClientRect();
          const cardStyle = getComputedStyle(card);
          return {
            id: card.getAttribute('data-font-id') ?? '',
            text: (card.textContent ?? '').trim(),
            previewText: (preview?.textContent ?? '').trim(),
            previewFamily: preview ? getComputedStyle(preview).fontFamily : '',
            label: card.getAttribute('aria-label') ?? '',
            checked: card.getAttribute('aria-checked') === 'true',
            active: card.classList.contains('active'),
            borderColor: cardStyle.borderTopColor,
            background: cardStyle.backgroundColor,
            width: Math.round(box.width),
            height: Math.round(box.height),
            centerOffset: previewBox
              ? Math.abs((previewBox.left + previewBox.width / 2) - (box.left + box.width / 2))
              : Number.NaN,
          };
        }),
      };
    });

    expect(picker.cards).toHaveLength(13);
    expect(picker.cards[0].id, 'Geeza Pro أول عنصر في القائمة').toBe('geeza-pro');
    expect(picker.cards[0].checked, 'الخيار الأول محدد افتراضياً').toBe(true);
    expect(picker.cards[0].active, 'الخيار المحدد مميز بالصنف active').toBe(true);

    // كل بطاقة: «آني» وحدها نصاً ومعاينة، وتسمية وصول برقم الخيار، وبخط الخيار.
    picker.cards.forEach((card, index) => {
      expect(card.text, `بطاقة ${card.id}: «آني» فقط`).toBe('آني');
      expect(card.previewText, `معاينة ${card.id}: «آني» فقط`).toBe('آني');
      expect(card.label, `تسمية وصول ${card.id}: رقم الخيار بلا اسم تقني`).toBe(`الخط ${index + 1}`);
      expect(card.previewFamily, `بطاقة ${card.id}: عائلة الخط المقابلة`).toContain(PICKER_FAMILIES[card.id]);
      // بطاقات متناسقة: الشكل والعرض والارتفاع واحد، والكلمة موسّطة أفقياً.
      expect(card.width, `عرض بطاقة ${card.id} متناسق`).toBe(picker.cards[0].width);
      expect(card.height, `ارتفاع بطاقة ${card.id} متناسق`).toBe(picker.cards[0].height);
      expect(card.centerOffset, `توسيط «آني» في ${card.id}`).toBeLessThanOrEqual(1);
    });
    // الخيار المحدد يتميز بحد وألوان مختلفة عن غيره.
    expect(picker.cards[0].borderColor, 'حد الخيار المحدد مميز').not.toBe(picker.cards[1].borderColor);
    expect(picker.cards[0].background, 'خلفية الخيار المحدد مميزة').not.toBe(picker.cards[1].background);

    // لا أسماء عائلات تقنية ظاهرة في أي نص من الشاشة (ولا Aani ولا جملة تجريبية).
    for (const name of TECHNICAL_FONT_NAMES) {
      expect(picker.panelText, `لا «${name}» في شاشة الخطوط`).not.toContain(name);
    }
    expect(picker.panelText, 'لا جملة تجريبية').not.toContain('تجريبي');
    expect(picker.panelText, 'لا أرقام تجريبية').not.toContain('0123456789');

    // معاينة حجم النص «آني» فقط وتتبع الـSlider، وبخط الخيار المختار.
    await page.locator('#toggleSizeBtn').click();
    const sizePreview = page.locator('#sizePreviewText');
    await expect(sizePreview).toBeVisible();
    const topPreview = page.locator('.size-preview-text.font-choice-preview');
    await expect(topPreview).toHaveText('آني');
    await expect(sizePreview).toHaveText('آني');

    for (const size of [12, 24] as const) {
      await setSliderValue(page, size);
      await expect(page.locator('#currentSizeBadge')).toHaveText(`${size}px`);
      const measured = await sizePreview.evaluate(element => ({
        text: (element.textContent ?? '').trim(),
        fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
        family: getComputedStyle(element).fontFamily,
        dir: getComputedStyle(element).direction,
      }));
      expect(measured.text, `معاينة الحجم عند ${size}px: «آني» فقط`).toBe('آني');
      expect(measured.fontSize, `معاينة الحجم تتبع الـSlider عند ${size}px`).toBeCloseTo(size, 1);
      expect(measured.family, 'معاينة الحجم بخط الخيار المحدد').toContain('Geeza Pro');
      expect(measured.dir, 'المعاينة RTL').toBe('rtl');
    }

    // اختيار Cairo: المعاينتان تتبعان الخط المختار، والكلمة تبقى «آني» وحدها.
    await page.locator('.font-option-btn[data-font-id="cairo"]').click();
    await expect(page.locator('.font-option-btn[data-font-id="cairo"]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.font-option-btn[data-font-id="geeza-pro"]')).toHaveAttribute('aria-checked', 'false');
    const afterPick = await page.evaluate(() => {
      const preview = document.querySelector('#sizePreviewText') as HTMLElement | null;
      const top = document.querySelector('.size-preview-text.font-choice-preview') as HTMLElement | null;
      return {
        previewText: (preview?.textContent ?? '').trim(),
        previewFamily: preview ? getComputedStyle(preview).fontFamily : '',
        topText: (top?.textContent ?? '').trim(),
        topFamily: top ? getComputedStyle(top).fontFamily : '',
      };
    });
    expect(afterPick.previewText, 'معاينة الحجم «آني» فقط').toBe('آني');
    expect(afterPick.topText, 'المعاينة العلوية «آني» فقط').toBe('آني');
    expect(afterPick.previewFamily, 'معاينة الحجم بخط Cairo المختار').toContain('Cairo');
    expect(afterPick.topFamily, 'المعاينة العلوية بخط Cairo المختار').toContain('Cairo');
  });

  test('الحساب: alexandria القديمة تنتقل إلى Geeza Pro، وcairo تبقى، والمحلي الصريح alexandria يبقى', async ({ page }) => {
    // 1) الحساب بقيمة alexandria الافتراضية القديمة وبلا اختيار محلي → Geeza Pro.
    await page.goto('/profile?auth=user&font=alexandria', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--app-font-family')))
      .toContain('Geeza Pro');
    const accountLegacy = await page.evaluate(() => ({
      family: document.documentElement.style.getPropertyValue('--app-font-family'),
      stored: window.localStorage.getItem('app_font_id'),
    }));
    expect(accountLegacy.family, 'لا Alexandria في قيمة الحساب القديمة').not.toContain('Alexandria');
    expect(accountLegacy.stored, 'بلا اختيار محلي لم يُكتب شيء').toBeNull();

    // 2) الحساب بقيمة cairo القديمة غير الافتراضية → تبقى Cairo.
    await page.goto('/profile?auth=user&font=cairo', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--app-font-family')))
      .toContain('Cairo');

    // 3) اختيار محلي صريح alexandria يسبق قيمة الحساب (cairo) ويبقى، والبطاقة المحددة هي alexandria.
    await page.evaluate(() => {
      window.localStorage.setItem('app_font_id', 'alexandria');
    });
    await page.goto('/profile?auth=user&font=cairo', { waitUntil: 'domcontentloaded' });
    await openFontPicker(page);
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--app-font-family')))
      .toContain('Alexandria');
    await expect(page.locator('.font-option-btn[data-font-id="alexandria"]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.font-option-btn[data-font-id="geeza-pro"]')).toHaveAttribute('aria-checked', 'false');

    // 4) المفتاح القديم المحلي aani_font_preference = alexandria اختيار صريح أيضاً.
    await page.evaluate(() => {
      window.localStorage.clear();
      window.localStorage.setItem('aani_font_preference', 'alexandria');
    });
    await page.goto('/profile?auth=user&font=cairo', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--app-font-family')))
      .toContain('Alexandria');
  });

  test('Alexandria اختيار محلي فقط: يُحفظ ويعاد بعد إعادة التشغيل ولا يُحدّث الحساب، وCairo يُزامَن', async ({ page }) => {
    // الحساب بقيمة cairo؛ اختيار Alexandria يجب أن يُحفظ محلياً بلا تحديث profiles.
    await page.goto('/profile?auth=user&font=cairo', { waitUntil: 'domcontentloaded' });
    await openFontPicker(page);
    await expect(page.locator('.font-option-btn[data-font-id="alexandria"]')).toHaveAttribute('aria-checked', 'false');

    await page.locator('.font-option-btn[data-font-id="alexandria"]').click();
    await page.locator('#saveFontSettingsBtn').click();
    await expect(page.getByText(/تم حفظ الخط وحجم النص/)).toBeVisible({ timeout: 10_000 });

    const afterAlexandria = await page.evaluate(() => {
      const holder = window as unknown as { __aaniProfileUpdates?: Array<Record<string, unknown>> };
      return {
        updates: holder.__aaniProfileUpdates ?? [],
        storedFont: window.localStorage.getItem('app_font_id'),
        legacyFont: window.localStorage.getItem('aani_font_preference'),
        family: document.documentElement.style.getPropertyValue('--app-font-family'),
      };
    });
    expect(afterAlexandria.storedFont, 'Alexandria محفوظة محلياً في app_font_id').toBe('alexandria');
    expect(afterAlexandria.legacyFont, 'المفتاح القديم يبقى alexandria').toBe('alexandria');
    expect(afterAlexandria.family, 'Alexandria مطبقة على :root').toContain('Alexandria');
    expect(afterAlexandria.updates, 'اختيار Alexandria لا يُرسل تحديثاً إلى profiles').toEqual([]);

    // إعادة تشغيل التطبيق: الاختيار المحلي يبقى ظاهراً ومطبقاً بلا تغيير.
    await page.goto('/profile?auth=user&font=cairo', { waitUntil: 'domcontentloaded' });
    await openFontPicker(page);
    await expect(page.locator('.font-option-btn[data-font-id="alexandria"]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.font-option-btn[data-font-id="geeza-pro"]')).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--app-font-family')))
      .toContain('Alexandria');

    // الخطوط المدعومة في قاعدة البيانات تستمر بالمزامنة: Cairo يُحدّث profiles.font_preference.
    await page.locator('.font-option-btn[data-font-id="cairo"]').click();
    await page.locator('#saveFontSettingsBtn').click();
    await expect.poll(() => page.evaluate(() => {
      const holder = window as unknown as { __aaniProfileUpdates?: Array<Record<string, unknown>> };
      return (holder.__aaniProfileUpdates ?? [])
        .map(update => update.font_preference)
        .filter(Boolean);
    }), 'اختيار Cairo يُزامَن مع الحساب').toEqual(['cairo']);
    const synced = await page.evaluate(() => ({
      storedFont: window.localStorage.getItem('app_font_id'),
      family: document.documentElement.style.getPropertyValue('--app-font-family'),
    }));
    expect(synced.storedFont, 'Cairo محفوظة محلياً').toBe('cairo');
    expect(synced.family, 'Cairo مطبقة').toContain('Cairo');
  });
});
