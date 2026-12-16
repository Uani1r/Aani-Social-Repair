import { expect, test, type Locator, type Page } from '@playwright/test';

import { NAME_FIT_CASES, TAGGED_MENTION_NAME, type NameFitCase } from '../../src/test/nameFitFixture';
import { NAMES_FIXTURE } from '../../src/test/appRuntimeClient';
import { NAME_HARD_MIN_FONT_SIZE_PX, NAME_MIN_FONT_SIZE_PX } from '../../src/lib/textLayout';

// عرض الاسم الكامل: اختبارات واجهة حقيقية على المكوّنات الحقيقية في المتصفح
// (لا فحص نص ملف). يُقاس ما يعرضه المكوّن فعلاً: النص الظاهر كاملاً في **سطر
// واحد** (الاختبار يفشل إن ظهر الاسم على سطرين أو أكثر)، ومساحته داخل الشاشة،
// وحجم الخط، وعدم القصّ أو ellipsis من أي حاوية، وانتقال العناصر المجاورة
// (الشارة/التاريخ/الأزرار) إلى سطر آخر عندما يأخذ الاسم عرض السطر كاملاً.
// لا توجد حالة التفاف (`wrapped`) أصلاً: حالتان فقط `single-line` و`full-width`.
//
// الصفحات:
//   - /names-test.html: FitSingleLineName في صف الملف الشخصي، وUserIdentity،
//     وPostHeaderIdentity، وCommentItem الحقيقي — بأسماء عربية وإنجليزية
//     ومختلطة وطويلة جداً (حتى 120 محرفاً بلا مسافة).
//   - /messages-auth-test.html?names=1: MessagesPage الحقيقية بخمس محادثات
//     واسم الحساب الحالي (أسماء طويلة من appRuntimeClient).
//   - /admin-panel-test.html?dataset=accounts|appeals|reports&longNames=1:
//     لوحة الإدارة الحقيقية بأسماء طويلة.
//
// العروض: 320×720 و390×844 و768×1024 على Chromium و WebKit.

const VIEWPORTS = [
  { label: '320×720', width: 320, height: 720 },
  { label: '390×844', width: 390, height: 844 },
  { label: '768×1024', width: 768, height: 1024 },
];

interface NameMetrics {
  text: string;
  mode: string;
  fontSize: number;
  boxLeft: number;
  boxRight: number;
  boxTop: number;
  boxBottom: number;
  boxClientWidth: number;
  boxScrollWidth: number;
  boxOverflowX: string;
  contentLeft: number;
  contentRight: number;
  contentClientWidth: number;
  contentScrollWidth: number;
  contentOverflowX: string;
  contentTextOverflow: string;
  lines: number;
  viewportWidth: number;
  clippedBy: string | null;
  ellipsisBy: string | null;
  /** عرض حاوية الاسم المباشرة (منطقة المحتوى دون الحشو والحدود). */
  parentContentWidth: number;
  parentContentLeft: number;
  parentContentRight: number;
}

/** قياس ما يعرضه صندوق الاسم فعلاً في الصفحة (صندوق `[data-name-fit]`). */
async function nameMetrics(box: Locator): Promise<NameMetrics> {
  // القياس في المكوّن يجري بعد جهوزية الخطوط وبعد إطار الرسم (rAF) ثم يُعاد عند
  // تغيّر المساحة (ResizeObserver): ننتظر استقرار التخطيط قبل قراءة ما يُعرض.
  await box.evaluate(async () => {
    const fonts = (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
    try {
      await fonts?.ready;
    } catch {
      // تعذّر انتظار الخطوط: نكمل بالقياس الحالي.
    }
    const nextFrame = () => new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 20);
      }
    });
    await nextFrame();
    await nextFrame();
    await nextFrame();
  });
  const metrics = await box.evaluate((element) => {
    const el = element as HTMLElement;
    const content = el.querySelector(':scope > .name-fit-content') as HTMLElement | null;
    if (!content) return null;
    const boxRect = el.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    const boxStyle = getComputedStyle(el);
    const contentStyle = getComputedStyle(content);

    // أسطر النص الظاهرة: مستطيلات عقد النصوص وحدها (لا شارة التوثيق ولا الأيقونات)،
    // ويُعدّ ما يتقاطع رأسياً بأكثر من نصف ارتفاعه على السطر نفسه. سطران مختلفان
    // لا يتقاطعان (ارتفاع السطر أكبر من ارتفاع الخط)، فيُعدّان سطرين. الاسم يجب
    // أن يظهر على سطر واحد فقط.
    const lines: Array<{ top: number; bottom: number }> = [];
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    let textNode = walker.nextNode();
    while (textNode) {
      if ((textNode.textContent ?? '').trim().length > 0) {
        const range = document.createRange();
        range.selectNodeContents(textNode);
        for (const rect of Array.from(range.getClientRects())) {
          if (rect.width <= 0 || rect.height <= 0) continue;
          const line = lines.find((existing) => {
            const overlap = Math.min(existing.bottom, rect.bottom)
              - Math.max(existing.top, rect.top);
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
      }
      textNode = walker.nextNode();
    }

    const describe = (node: HTMLElement) =>
      `${node.tagName.toLowerCase()}.${String(node.className ?? '').slice(0, 60)}`;
    let clippedBy: string | null = null;
    let ellipsisBy: string | null = null;
    // القصّ الفعلي للاسم: حاوية فوقه في التطبيق (دون body) `overflow-x` فيها
    // hidden أو clip، ومستطيل الاسم يخرج عن مساحة تلك الحاوية المرئية فعلاً.
    // هكذا لا يُنسب إلى الاسم تجاوزُ عنصر آخر في الصفحة، ولا يُغفل قصّ حقيقي.
    for (
      let node: HTMLElement | null = content;
      node && node !== document.body;
      node = node.parentElement
    ) {
      const style = getComputedStyle(node);
      if (!/hidden|clip/.test(style.overflowX)) continue;
      const nodeRect = node.getBoundingClientRect();
      const borderLeft = Number.parseFloat(style.borderLeftWidth) || 0;
      const visibleLeft = nodeRect.left + borderLeft;
      const visibleRight = visibleLeft + node.clientWidth;
      if (contentRect.left < visibleLeft - 1 || contentRect.right > visibleRight + 1) {
        if (clippedBy === null) clippedBy = describe(node);
        if (/ellipsis/.test(style.textOverflow) && ellipsisBy === null) {
          ellipsisBy = describe(node);
        }
      }
    }

    // الحاوية المباشرة الفعلية: تُتجاوَز العناصر ذات `display: contents` (مثل
    // `.comment-author-identity`) لأن مستطيلها صفري.
    let parent = el.parentElement;
    while (parent && getComputedStyle(parent).display === 'contents') {
      parent = parent.parentElement;
    }
    let parentContentWidth = 0;
    let parentContentLeft = boxRect.left;
    let parentContentRight = boxRect.right;
    if (parent) {
      const parentRect = parent.getBoundingClientRect();
      const parentStyle = getComputedStyle(parent);
      const padLeft = Number.parseFloat(parentStyle.paddingLeft) || 0;
      const padRight = Number.parseFloat(parentStyle.paddingRight) || 0;
      const borderLeft = Number.parseFloat(parentStyle.borderLeftWidth) || 0;
      const borderRight = Number.parseFloat(parentStyle.borderRightWidth) || 0;
      parentContentLeft = parentRect.left + borderLeft + padLeft;
      parentContentRight = parentRect.right - borderRight - padRight;
      parentContentWidth = Math.max(0, parentContentRight - parentContentLeft);
    }

    return {
      text: (content.textContent ?? '').trim(),
      mode: el.dataset.nameFit ?? 'missing',
      fontSize: Number.parseFloat(contentStyle.fontSize),
      boxLeft: boxRect.left,
      boxRight: boxRect.right,
      boxTop: boxRect.top,
      boxBottom: boxRect.bottom,
      boxClientWidth: el.clientWidth,
      boxScrollWidth: el.scrollWidth,
      boxOverflowX: boxStyle.overflowX,
      contentLeft: contentRect.left,
      contentRight: contentRect.right,
      contentClientWidth: content.clientWidth,
      contentScrollWidth: content.scrollWidth,
      contentOverflowX: contentStyle.overflowX,
      contentTextOverflow: contentStyle.textOverflow,
      lines: lines.length,
      viewportWidth: window.innerWidth,
      clippedBy,
      ellipsisBy,
      parentContentWidth,
      parentContentLeft,
      parentContentRight,
    };
  });
  if (!metrics) throw new Error('تعذّر العثور على محتوى الاسم (name-fit-content)');
  return metrics;
}

/**
 * الاسم يظهر كاملاً في **سطر واحد** داخل الشاشة، بلا قصّ ولا ellipsis ولا التفاف:
 * - النص كاملاً في DOM، وعدد الأسطر الظاهرة = 1 (فشل فوري إن ظهر على سطرين).
 * - الحالة `single-line` أو `full-width` فقط (لا `wrapped`).
 * - الحجم لا ينزل عن الحد التقني الأخير، ولا ينزل عن الحد المقروء (11px) إلا
 *   إذا لم يتسع الاسم كاملاً بعرض السطر في الحالة `full-width`.
 * - عند `full-width` يأخذ الصندوق عرض السطر كاملاً (يُقاس على حاويته المباشرة).
 * - `extraText` للتحقق من اسم إضافي في المحتوى (المشار إليه في رأس المنشور).
 * - `expectReadable` للأسماء القصيرة التي يجب ألا يصغر خطها دون الحد المقروء.
 */
function expectReadableName(
  m: NameMetrics,
  expected: string,
  options: { expectReadable?: boolean; extraText?: string } = {},
): void {
  expect(m.text, 'نص الاسم الظاهر كاملاً').toContain(expected);
  if (options.extraText) {
    expect(m.text, 'المشار إليه يظهر اسمه الكامل').toContain(options.extraText);
  }
  expect(['single-line', 'full-width'], 'حالة data-name-fit (بلا التفاف)').toContain(m.mode);
  expect(m.mode === 'wrapped', 'لا حالة التفاف').toBe(false);
  expect(m.lines, 'الاسم في سطر واحد فقط — لا سطرين ولا أكثر').toBe(1);
  expect(m.fontSize, 'حجم الخط لا ينزل عن الحد التقني الأخير').toBeGreaterThanOrEqual(
    NAME_HARD_MIN_FONT_SIZE_PX,
  );
  expect(m.boxOverflowX, 'overflow الصندوق').not.toMatch(/hidden|clip/);
  expect(m.contentOverflowX, 'overflow المحتوى').not.toMatch(/hidden|clip/);
  expect(m.contentTextOverflow, 'text-overflow المحتوى بلا ellipsis').not.toMatch(/ellipsis/);
  expect(m.ellipsisBy, 'لا ellipsis في أي حاوية حول الاسم').toBeNull();
  expect(m.clippedBy, 'لا قصّ في أي حاوية حول الاسم').toBeNull();
  expect(m.boxLeft, 'بداية الصندوق داخل الشاشة').toBeGreaterThanOrEqual(-1);
  expect(m.boxRight, 'نهاية الصندوق داخل الشاشة').toBeLessThanOrEqual(m.viewportWidth + 1);
  expect(m.contentLeft, 'بداية المحتوى داخل الشاشة').toBeGreaterThanOrEqual(-1);
  expect(m.contentRight, 'نهاية المحتوى داخل الشاشة').toBeLessThanOrEqual(m.viewportWidth + 1);
  expect(m.boxScrollWidth, 'الصندوق لا يحتوي عرضاً زائداً').toBeLessThanOrEqual(m.boxClientWidth + 1);
  expect(m.contentScrollWidth, 'المحتوى لا يحتوي عرضاً زائداً').toBeLessThanOrEqual(
    m.contentClientWidth + 1,
  );
  expect(m.contentScrollWidth, 'النص كله داخل صندوق الاسم').toBeLessThanOrEqual(
    m.boxClientWidth + 1,
  );
  if (options.expectReadable) {
    expect(m.fontSize, 'الاسم الذي يتسع لا يُصغَّر دون الحد المقروء').toBeGreaterThanOrEqual(
      NAME_MIN_FONT_SIZE_PX,
    );
  }
  if (m.mode === 'full-width') {
    // أخذ عرض السطر كاملاً: الصندوق يملأ حاويته المباشرة.
    expect(m.boxClientWidth, 'عرض السطر كاملاً').toBeGreaterThanOrEqual(
      m.parentContentWidth - 2,
    );
    expect(m.boxLeft, 'يبدأ من حافة الحاوية').toBeLessThanOrEqual(m.parentContentLeft + 2);
    expect(m.boxRight, 'ينتهي عند حافة الحاوية').toBeGreaterThanOrEqual(m.parentContentRight - 2);
  }
  if (m.fontSize < NAME_MIN_FONT_SIZE_PX - 0.01) {
    // لا ينزل الخط عن الحد المقروء إلا إذا لم يتسع الاسم كاملاً بعرض السطر عنده.
    expect(m.mode, 'التصغير دون الحد المقروء في السطر الكامل فقط').toBe('full-width');
    const widthAtReadable = m.contentScrollWidth * (NAME_MIN_FONT_SIZE_PX / m.fontSize);
    expect(
      widthAtReadable,
      'لم يصغر الخط دون 11px إلا لأن الاسم لا يتسع في سطر واحد بعرضه كاملاً',
    ).toBeGreaterThan(m.boxClientWidth - 2);
  }
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function rectOf(locator: Locator): Promise<Rect> {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error('العنصر غير ظاهر (بلا مستطيل)');
  return rect;
}

/**
 * العنصر المجاور للاسم (الشارة/التاريخ/الزر/الوقت) لا يتداخل مع مستطيل الاسم:
 * إما بجانبه على السطر (منفصل أفقياً) أو نزل تحته. وعندما يأخذ الاسم السطر
 * كاملاً (`full-width`) يجب أن يكون أسفله.
 */
function expectNeighbourClear(neighbour: Rect, m: NameMetrics, label: string): void {
  const below = neighbour.y >= m.boxBottom - 1;
  const beside =
    neighbour.x + neighbour.width <= m.boxLeft + 1 || neighbour.x >= m.boxRight + 1;
  expect(below || beside, `${label}: لا يتداخل مع مستطيل الاسم`).toBe(true);
  if (m.mode === 'full-width') {
    expect(below, `${label}: نزل أسفل الاسم بعد أخذ السطر كاملاً`).toBe(true);
  }
}

/** شارة التوثيق ظاهرة كاملة داخل الشاشة ولا تنضغط ولا تخرج عن الصندوق. */
async function checkBadge(badge: Locator, viewportWidth: number): Promise<Rect> {
  await expect(badge).toBeVisible();
  const rect = await rectOf(badge);
  // حجم الشارة من em لخطها المحيط: تبقى بنفس نسبتها (1.05em) مهما صغر خط الاسم،
  // ولا تنضغط (flex-shrink: 0) ولا تُخفى.
  const own = await badge.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      fontSize: Number.parseFloat(style.fontSize),
      shrink: style.flexShrink,
    };
  });
  expect(rect.width, 'عرض الشارة').toBeGreaterThanOrEqual(own.fontSize * 0.9);
  expect(rect.height, 'ارتفاع الشارة').toBeGreaterThanOrEqual(own.fontSize * 0.9);
  expect(rect.width, 'الشارة ظاهرة').toBeGreaterThan(1);
  expect(rect.x, 'بداية الشارة داخل الشاشة').toBeGreaterThanOrEqual(-1);
  expect(rect.x + rect.width, 'نهاية الشارة داخل الشاشة').toBeLessThanOrEqual(viewportWidth + 1);
  expect(rect.y).toBeGreaterThanOrEqual(-1);
  expect(own.shrink, 'الشارة لا تنضغط').toBe('0');
  return rect;
}

/**
 * صفحة الاختبار ترسم التطبيق داخل `#root` وهو `display:flex; justify-content:center`
 * بلا عرض محدَّد، فصار جذر الصفحة بحجم محتواه (أوسع من الشاشة عند الأسماء الطويلة)
 * ويُقصّ من `#root` (‏`overflow-x: hidden` في التطبيق). تُثبَّت حاويات `#root`
 * المباشرة على عرض الشاشة كما هي في صفحات التطبيق الحقيقية قبل القياس.
 */
async function constrainHarnessWidth(page: Page): Promise<void> {
  await page.addStyleTag({
    content:
      '#root > div { width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; }',
  });
}

/** الصفحة التي تعرض الحالات الأربع (ملف شخصي/هوية/رأس منشور/تعليق). */
async function openNameCases(page: Page): Promise<void> {
  await page.goto('/names-test.html', { waitUntil: 'domcontentloaded' });
  await constrainHarnessWidth(page);
  await expect(page.locator('[data-testid="harness-ready"]')).toBeVisible();
  await expect(page.locator('[data-testid="harness-error"]')).toHaveCount(0);
}

/** أسماء قصيرة/مختلطة تتسع في مكانها دائماً فلا يجوز تصغير خطها دون 11px. */
function expectBaseReadable(item: NameFitCase): { expectReadable: boolean } {
  return { expectReadable: item.id === 'short-arabic' || item.id === 'mixed' };
}

async function checkProfileCase(page: Page, item: NameFitCase): Promise<void> {
  const section = page.locator(`[data-testid="profile-name"][data-case="${item.id}"]`);
  await expect(section).toBeVisible();
  const box = section.locator('h1[data-rose-anchor="name"] [data-name-fit]');
  await expect(box).toHaveCount(1);
  const m = await nameMetrics(box);
  expectReadableName(m, item.name, expectBaseReadable(item));

  if (item.verified) {
    const badgeRect = await checkBadge(
      section.locator('[data-testid="verified-badge"]'),
      m.viewportWidth,
    );
    // الشارة لا تتداخل مع الاسم، وتنزل تحته عندما يأخذ الاسم السطر كاملاً.
    expectNeighbourClear(badgeRect, m, 'شارة التوثيق');
    if (m.mode === 'single-line' && badgeRect.y < m.boxBottom) {
      // على السطر نفسه: الشارة بعد الاسم (يساره في RTL)، لا فوقه.
      expect(badgeRect.x + badgeRect.width, 'الشارة بعد الاسم لا فوقه').toBeLessThanOrEqual(
        m.boxLeft + 1,
      );
    }
  } else {
    await expect(section.locator('[data-testid="verified-badge"]')).toHaveCount(0);
  }

  const follow = section.locator('[data-testid="follow-button"]');
  await expect(follow).toBeVisible();
  const followRect = await rectOf(follow);
  expect(followRect.x, 'زر المتابعة داخل الشاشة').toBeGreaterThanOrEqual(-1);
  expect(followRect.x + followRect.width, 'زر المتابعة داخل الشاشة').toBeLessThanOrEqual(
    m.viewportWidth + 1,
  );
  const followNowrap = await follow.evaluate((el) => getComputedStyle(el).whiteSpace);
  expect(followNowrap, 'زر المتابعة لا يلتف').toBe('nowrap');
  expectNeighbourClear(followRect, m, 'زر المتابعة');
}

/** التاريخ/العنصر المجاور: في السطر مع الاسم، أو أسفله عند أخذ الاسم السطر كاملاً. */
async function checkTrailing(
  m: NameMetrics,
  trailing: Locator,
  below: string | null,
): Promise<void> {
  await expect(trailing).toBeVisible();
  const rect = await rectOf(trailing);
  expect(rect.x, 'بداية العنصر المجاور داخل الشاشة').toBeGreaterThanOrEqual(-1);
  expect(rect.x + rect.width, 'نهاية العنصر المجاور داخل الشاشة').toBeLessThanOrEqual(
    m.viewportWidth + 1,
  );
  if (m.mode === 'single-line') {
    expect(below, 'العنصر المجاور بجانب الاسم في السطر').toBe('false');
    expect(rect.y, 'العنصر المجاور على سطر الاسم').toBeLessThan(m.boxBottom);
    expect(rect.y + rect.height, 'العنصر المجاور على سطر الاسم').toBeGreaterThan(m.boxTop);
  } else {
    expect(below, 'العنصر المجاور ينزل أسفل الاسم').toBe('true');
    expect(rect.y, 'أعلى العنصر المجاور أسفل الاسم').toBeGreaterThanOrEqual(m.boxBottom - 1);
  }
}

async function checkIdentityCase(page: Page, item: NameFitCase): Promise<void> {
  const section = page.locator(`[data-testid="identity"][data-case="${item.id}"]`);
  await expect(section).toBeVisible();
  const box = section.locator('.user-identity-name[data-name-fit]');
  await expect(box).toHaveCount(1);
  const m = await nameMetrics(box);
  expectReadableName(m, item.name, expectBaseReadable(item));

  const below = await section.locator('.user-identity-name-row').getAttribute('data-name-row');
  expect(below, 'صفّ الاسم معلَّم').toBe('true');
  const trailingNode = section.locator('[data-testid="identity-trailing"]');
  const trailingBelow = await trailingNode
    .locator('xpath=ancestor-or-self::*[@data-trailing-below][1]')
    .getAttribute('data-trailing-below');
  await checkTrailing(m, trailingNode, trailingBelow);

  if (item.verified) {
    const badgeRect = await checkBadge(
      section.locator('[data-testid="verified-badge"]'),
      m.viewportWidth,
    );
    // الشارة داخل صندوق الاسم: لا تخرج عن الشاشة ولا عن صندوق الاسم.
    expect(badgeRect.x, 'الشارة داخل الاسم').toBeGreaterThanOrEqual(m.boxLeft - 1);
    expect(badgeRect.x + badgeRect.width, 'الشارة داخل الاسم').toBeLessThanOrEqual(m.boxRight + 1);
  }
}

async function checkPostHeaderCase(page: Page, item: NameFitCase): Promise<void> {
  const section = page.locator(`[data-testid="post-header"][data-case="${item.id}"]`);
  await expect(section).toBeVisible();
  const box = section.locator('.user-identity-name[data-name-fit]');
  await expect(box).toHaveCount(1);
  const m = await nameMetrics(box);
  // المشار إليه في المنشور يظهر اسمه الكامل أيضاً (لا يُستبدل بـ@username).
  expectReadableName(m, item.name, { extraText: TAGGED_MENTION_NAME });

  const timeNode = section.locator('[data-testid="post-time"]');
  const trailingBelow = await timeNode
    .locator('xpath=ancestor-or-self::*[@data-trailing-below][1]')
    .getAttribute('data-trailing-below');
  await checkTrailing(m, timeNode, trailingBelow);

  if (item.verified) {
    const badgeRect = await checkBadge(
      section.locator('[data-testid="verified-badge"]'),
      m.viewportWidth,
    );
    expect(badgeRect.x, 'الشارة داخل الاسم').toBeGreaterThanOrEqual(m.boxLeft - 1);
    expect(badgeRect.x + badgeRect.width, 'الشارة داخل الاسم').toBeLessThanOrEqual(m.boxRight + 1);
  }
}

async function checkCommentCase(page: Page, item: NameFitCase): Promise<void> {
  const section = page.locator(`[data-testid="comment"][data-case="${item.id}"]`);
  await expect(section).toBeVisible();
  const box = section.locator('.comment-author-line .user-identity-name[data-name-fit]');
  await expect(box).toHaveCount(1);
  const m = await nameMetrics(box);
  expectReadableName(m, item.name, expectBaseReadable(item));

  // التاريخ والخيارات: على سطر الاسم، أو نزلا أسفله عند أخذ الاسم السطر كاملاً.
  const meta = section.locator('.comment-author-meta');
  await expect(meta).toBeVisible();
  const metaRect = await rectOf(meta);
  expect(metaRect.x, 'بداية التاريخ داخل الشاشة').toBeGreaterThanOrEqual(-1);
  expect(metaRect.x + metaRect.width, 'نهاية التاريخ داخل الشاشة').toBeLessThanOrEqual(
    m.viewportWidth + 1,
  );
  if (m.mode === 'single-line') {
    expect(metaRect.y, 'التاريخ والخيارات على سطر الاسم').toBeLessThan(m.boxBottom);
    expect(metaRect.y + metaRect.height, 'التاريخ والخيارات على سطر الاسم').toBeGreaterThan(
      m.boxTop,
    );
  } else {
    expect(metaRect.y, 'التاريخ والخيارات نزلت أسفل الاسم').toBeGreaterThanOrEqual(
      m.boxBottom - 1,
    );
  }

  // المعرّف @ سطر مستقل كامل بلا اقتطاع (ليس بديلاً عن الاسم).
  const usernameBox = section.locator('.comment-author-line .user-identity-username[data-name-fit]');
  await expect(usernameBox).toHaveCount(1);
  const um = await nameMetrics(usernameBox);
  expectReadableName(um, item.username);
  expect(um.boxTop, 'المعرّف @ أسفل الاسم').toBeGreaterThanOrEqual(
    (m.mode === 'single-line' ? m.boxBottom : metaRect.y + metaRect.height) - 1,
  );
}

async function checkMessagesPage(page: Page): Promise<void> {
  await page.goto('/messages-auth-test.html?names=1', { waitUntil: 'domcontentloaded' });
  await constrainHarnessWidth(page);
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

  // اسم الحساب الحالي في رأس القائمة (ليس @username).
  const chipBox = page.locator('.messages-user-chip [data-name-fit]').first();
  await expect(chipBox).toBeVisible();
  const chip = await nameMetrics(chipBox);
  expectReadableName(chip, NAMES_FIXTURE.current.fullName);

  // أسماء المحادثات الخمس كاملة بجوار الوقت (الترتيب يحدّده وقت آخر رسالة).
  const items = page.locator('.messages-chat-item');
  await expect(items).toHaveCount(NAMES_FIXTURE.contacts.length);
  const expectedNames = NAMES_FIXTURE.contacts.map((contact) => contact.fullName);
  const seen: string[] = [];
  for (let index = 0; index < NAMES_FIXTURE.contacts.length; index += 1) {
    const item = items.nth(index);
    const box = item.locator('.messages-chat-name [data-name-fit]');
    await expect(box).toHaveCount(1);
    const m = await nameMetrics(box);
    const matched = expectedNames.find((name) => m.text.includes(name));
    expect(matched, `اسم محادثة من الأسماء الخمسة: ${m.text}`).toBeTruthy();
    expectReadableName(m, matched as string);
    seen.push(matched as string);

    const time = item.locator('.messages-chat-time');
    await expect(time).toBeVisible();
    const timeRect = await rectOf(time);
    expect(timeRect.x, 'الوقت داخل الشاشة').toBeGreaterThanOrEqual(-1);
    expect(timeRect.x + timeRect.width, 'الوقت داخل الشاشة').toBeLessThanOrEqual(
      m.viewportWidth + 1,
    );
    expectNeighbourClear(timeRect, m, 'وقت المحادثة');
  }
  expect(seen.slice().sort(), 'الأسماء الخمسة كلها ظاهرة').toEqual(expectedNames.slice().sort());
}

/** يفتح لوحة الإدارة بقسم محدد ويحمّل بياناته. */
async function openAdminSection(page: Page, section: 'accounts' | 'appeals' | 'reports'): Promise<void> {
  await page.goto('/admin-panel-test.html?dataset=accounts&longNames=1', {
    waitUntil: 'domcontentloaded',
  });
  await constrainHarnessWidth(page);
  await expect(page.locator('[data-testid="console-close"]')).toBeVisible();
  await page.locator(`[data-testid="console-section-${section}"]`).click();
  if (section === 'accounts') {
    await expect(page.locator('[data-testid="account-row"]').first()).toBeVisible();
  } else if (section === 'appeals') {
    await expect(page.locator('[data-testid="appeal-thread-row"]').first()).toBeVisible();
  } else {
    await expect(page.locator('.aani-console-row').first()).toBeVisible();
  }
}

async function checkAccountRows(page: Page): Promise<void> {
  const rows = page.locator('[data-testid="account-row"]');
  const count = await rows.count();
  expect(count, 'صفوف الصفحة الأولى من الحسابات (20)').toBe(20);
  for (let index = 0; index < count; index += 1) {
    const row = rows.nth(index);
    const name = (await row.getAttribute('data-name')) ?? '';
    const box = row.locator('.aani-console-row__name [data-name-fit]');
    await expect(box).toHaveCount(1);
    const m = await nameMetrics(box);
    expect(name, 'اسم الصف الكامل').not.toBe('');
    expectReadableName(m, name);
    // الشارة (إن وُجدت) ظاهرة بجوار الاسم.
    const badge = row.locator('[data-testid="verified-badge"]');
    if ((await badge.count()) > 0) {
      await checkBadge(badge, m.viewportWidth);
    }
  }

  // تفاصيل الحساب: العنوان والاسم داخل النافذة بلا قصّ.
  const first = rows.first();
  const firstName = (await first.getAttribute('data-name')) ?? '';
  await first.locator('.aani-console-row__name').click();
  const modal = page.locator('[data-testid="console-modal"]');
  await expect(modal).toBeVisible();
  const modalTitle = modal.locator('.aani-console-modal__title [data-name-fit]');
  await expect(modalTitle).toHaveCount(1);
  const tm = await nameMetrics(modalTitle);
  expectReadableName(tm, firstName);
  const detailsBox = modal.locator('.aani-console-inline[data-name-row="true"] [data-name-fit]');
  await expect(detailsBox).toHaveCount(1);
  const dm = await nameMetrics(detailsBox);
  expectReadableName(dm, firstName);
  await modal.locator('.aani-console-close').click();
  await expect(modal).toHaveCount(0);
}

async function checkAppeals(page: Page): Promise<void> {
  const row = page.locator('[data-testid="appeal-thread-row"]').first();
  const rowBoxes = row.locator('.aani-console-row__name [data-name-fit]');
  const rowCount = await rowBoxes.count();
  expect(rowCount, 'اسم صاحب الطعن ومعرّفه').toBeGreaterThanOrEqual(2);
  for (let index = 0; index < rowCount; index += 1) {
    const m = await nameMetrics(rowBoxes.nth(index));
    expectReadableName(m, m.text);
  }
  const nameBox = rowBoxes.first();
  const rowName = await nameMetrics(nameBox);
  expectReadableName(rowName, 'عبد الرحمن محمد عبد الله الجبار الجبوري الأكبر');
  await row.click();
  const header = page.locator('.aani-console-inline[data-name-row="true"] [data-name-fit]').first();
  await expect(header).toBeVisible();
  const hm = await nameMetrics(header);
  expectReadableName(hm, 'عبد الرحمن محمد عبد الله الجبار الجبوري الأكبر');
}

async function checkReports(page: Page): Promise<void> {
  const row = page.locator('.aani-console-row').first();
  await expect(row).toBeVisible();
  const boxes = row.locator('[data-name-fit]');
  const count = await boxes.count();
  expect(count, 'اسم المبلّغ واسم الهدف').toBeGreaterThanOrEqual(2);
  const texts: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const m = await nameMetrics(boxes.nth(index));
    expectReadableName(m, m.text);
    texts.push(m.text);
  }
  expect(texts.join(' | ')).toContain('عبد الرحمن محمد عبد الله الجبار الجبوري الأكبر');
  expect(texts.join(' | ')).toContain('عبدالرحمنمحمدعبداللهالجبوريالأكبرالطويلجداًجداً');
}

for (const viewport of VIEWPORTS) {
  test.describe(`عرض أسماء المستخدمين كاملة — ${viewport.label}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height }, reducedMotion: 'reduce' });

    test('الملف الشخصي والهوية ورأس المنشور والتعليقات: الاسم كاملاً في سطر واحد', async ({ page }) => {
      await openNameCases(page);
      for (const item of NAME_FIT_CASES) {
        await checkProfileCase(page, item);
        await checkIdentityCase(page, item);
        await checkPostHeaderCase(page, item);
        await checkCommentCase(page, item);
      }
    });

    test('الرسائل: رأس القائمة وأسماء المحادثات الخمس في سطر واحد بلا قصّ ولا ellipsis', async ({ page }) => {
      await checkMessagesPage(page);
    });

    test('لوحة الإدارة: صفوف الحسابات وتفاصيلها والطعون والبلاغات بأسماء طويلة', async ({ page }) => {
      await openAdminSection(page, 'accounts');
      await checkAccountRows(page);
      await openAdminSection(page, 'appeals');
      await checkAppeals(page);
      await openAdminSection(page, 'reports');
      await checkReports(page);
    });
  });
}
