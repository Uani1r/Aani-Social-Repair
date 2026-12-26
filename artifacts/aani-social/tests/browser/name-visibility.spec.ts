import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  MAX_LENGTH_NAME,
  MAX_NAME_LENGTH,
  NAME_FIT_CASES,
  TAGGED_MENTION_NAME,
  type NameFitCase,
} from '../../src/test/nameFitFixture';
import { NAMES_FIXTURE } from '../../src/test/appRuntimeClient';
import { NAME_MIN_FONT_SIZE_PX } from '../../src/lib/textLayout';

// عرض الاسم الكامل: اختبارات واجهة حقيقية على المكوّنات الحقيقية في المتصفح
// (لا فحص نص ملف). يُقاس ما يعرضه المكوّن فعلاً: النص الظاهر كاملاً في **سطر
// واحد** (الاختبار يفشل إن ظهر الاسم على سطرين أو أكثر)، ومساحته داخل الشاشة،
// وحجم الخط، وعدم القصّ أو ellipsis من أي حاوية، وانتقال العناصر المجاورة
// (الشارة/التاريخ/الأزرار) إلى سطر آخر عندما يأخذ الاسم عرض السطر كاملاً.
// ثلاث حالات فقط: `single-line` و`full-width` و`scroll` (تمرير أفقي باللمس عند
// الحد المقروء 11px، بلا حذف ولا قصّ ولا حجم دون 11px). لا حالة التفاف.
//
// الصفحات:
//   - /names-test.html: FitSingleLineName في صف الملف الشخصي، وUserIdentity،
//     وPostHeaderIdentity، وCommentItem الحقيقي — بأسماء عربية وإنجليزية
//     ومختلطة وطويلة جداً (حتى 120 محرفاً بلا مسافة).
//   - /messages-auth-test.html?names=1: MessagesPage الحقيقية بخمس محادثات
//     بأسماء طويلة (من appRuntimeClient).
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
  /** خصائص fallback التمرير الأفقي وإتاحته لقارئ الشاشة. */
  boxTouchAction: string;
  boxTabIndex: number;
  boxAriaLabel: string | null;
  contentAriaHidden: string | null;
  boxRole: string | null;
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
    // في وضع `scroll` التجاوز داخل صندوق التمرير متوقّع (يُكشف بالتمرير)، فيُفحص
    // صندوق التمرير نفسه: يجب ألا يقصّه أي أصل خارجي.
    const scrollMode = el.dataset.nameFit === 'scroll';
    const clipRect = scrollMode ? boxRect : contentRect;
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
      if (clipRect.left < visibleLeft - 1 || clipRect.right > visibleRight + 1) {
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
      boxTouchAction: boxStyle.touchAction,
      boxTabIndex: el.tabIndex,
      boxAriaLabel: el.getAttribute('aria-label'),
      contentAriaHidden: content.getAttribute('aria-hidden'),
      boxRole: el.getAttribute('role'),
    };
  });
  if (!metrics) throw new Error('تعذّر العثور على محتوى الاسم (name-fit-content)');
  return metrics;
}

/**
 * تسوية نص الاسم لمقارنة وصف قارئ الشاشة (`aria-label`) بالمحتوى الظاهر:
 * - المحتوى يصفّ روابط الاسم وفاصل «و» في `textContent` بلا مسافة نصية حول
 *   الفاصل (المسافة المرئية تأتي من الهامش `mx-1`)، فيلتصق الفاصل بالاسمين.
 * - `aria-label` يحمل الاسم الخام بمسافاته المقصودة حول «و» ثم إرشاد السحب.
 * فتُطوى المسافات المتتالية وتُوحَّد المسافة حول «و» الفاصلة القائمة بذاتها
 * بينما لا تُعدّ كلمة من حروف الاسم (مثل «وردة»)، فيبقى الاسم كاملاً مطلوباً
 * في الوصف — لا يُقبل اسم ناقص ولا حرف محذوف ولا اسم غير الاسم.
 */
function normalizeAccessibleName(value: string): string {
  const tokens = value.replace(/\s+/g, ' ').trim().split(' ').filter((token) => token.length > 0);
  let out = '';
  let afterConjunction = false;
  for (const token of tokens) {
    if (token === 'و') {
      out += 'و';
      afterConjunction = true;
      continue;
    }
    if (out.length > 0 && !afterConjunction) out += ' ';
    out += token;
    afterConjunction = false;
  }
  return out;
}

/**
 * الاسم يظهر كاملاً في **سطر واحد** داخل الشاشة، بلا قصّ ولا ellipsis ولا التفاف:
 * - النص كاملاً في DOM، وعدد الأسطر الظاهرة = 1 (فشل فوري إن ظهر على سطرين).
 * - الحالة `single-line` أو `full-width` أو `scroll` فقط (لا `wrapped`).
 * - الحجم لا ينزل أبداً عن الحد المقروء 11px (لا 2px ولا حجم غير مقروء).
 * - عند `full-width` يأخذ الصندوق عرض السطر كاملاً (يُقاس على حاويته المباشرة).
 * - عند `scroll` يبقى الاسم كاملاً في سطر واحد داخل صندوق بعرض السطر قابل
 *   للتمرير أفقياً باللمس، متاح لقارئ الشاشة بلا حذف ولا ellipsis ولا قصّ.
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
  expect(['single-line', 'full-width', 'scroll'], 'حالة data-name-fit المعروفة').toContain(m.mode);
  expect(m.mode === 'wrapped', 'لا حالة التفاف').toBe(false);
  expect(m.lines, 'الاسم في سطر واحد فقط — لا سطرين ولا أكثر').toBe(1);
  // 11px الحد الأدنى المقروء والفعلي معاً (لا 2px ولا أي حجم غير مقروء).
  expect(m.fontSize, 'حجم الخط لا ينزل عن الحد المقروء 11px').toBeGreaterThanOrEqual(
    NAME_MIN_FONT_SIZE_PX - 0.01,
  );
  expect(m.contentTextOverflow, 'text-overflow المحتوى بلا ellipsis').not.toMatch(/ellipsis/);
  expect(m.ellipsisBy, 'لا ellipsis في أي حاوية حول الاسم').toBeNull();
  const measured = JSON.stringify({
    mode: m.mode,
    fontSize: m.fontSize,
    lines: m.lines,
    viewport: m.viewportWidth,
    box: [m.boxLeft, m.boxRight, m.boxClientWidth, m.boxScrollWidth],
    content: [m.contentLeft, m.contentRight, m.contentClientWidth, m.contentScrollWidth],
    parentWidth: m.parentContentWidth,
    clippedBy: m.clippedBy,
    ellipsisBy: m.ellipsisBy,
  });
  expect(m.clippedBy, `لا قصّ في أي حاوية حول الاسم ${measured}`).toBeNull();
  expect(m.boxLeft, 'بداية الصندوق داخل الشاشة').toBeGreaterThanOrEqual(-1);
  expect(m.boxRight, 'نهاية الصندوق داخل الشاشة').toBeLessThanOrEqual(m.viewportWidth + 1);
  if (m.mode === 'scroll') {
    // fallback عند الحد المقروء 11px: الصندوق بعرض السطر وقابل للتمرير أفقياً
    // باللمس، والمحتوى يأخذ عرضه الكامل كاملاً بلا حذف ولا ellipsis ولا قصّ.
    expect(m.boxOverflowX, 'تمرير أفقي لا قصّ').toMatch(/auto|scroll/);
    expect(m.boxTouchAction, 'سحب أفقي باللمس').toContain('pan-x');
    expect(m.contentScrollWidth, 'المحتوى أطول من الصندوق ويُمرَّر').toBeGreaterThan(
      m.boxClientWidth + 0.5,
    );
    expect(m.boxScrollWidth, 'مدى التمرير يغطي الاسم كاملاً').toBeGreaterThanOrEqual(
      m.contentScrollWidth - 2,
    );
    expect(m.fontSize, 'التمرير عند الحد المقروء').toBeLessThanOrEqual(
      NAME_MIN_FONT_SIZE_PX + 0.6,
    );
    expect(m.boxTabIndex, 'صندوق التمرير قابل للتركيز').toBe(0);
    expect(m.boxRole, 'مجموعة لقارئ الشاشة').toBe('group');
    // وصف قارئ الشاشة يحمل الاسم الكامل الظاهر (تُسوّى مسافات العرض وفاصل «و»
    // وحدهما) وإرشاد السحب؛ لا يكفي جزء من الاسم ولا يُقبل وصف بلا الاسم.
    const label = normalizeAccessibleName(m.boxAriaLabel ?? '');
    expect(label, 'الاسم الكامل لقارئ الشاشة').toContain(normalizeAccessibleName(m.text));
    expect(label, 'الاسم الكامل لقارئ الشاشة').toContain(normalizeAccessibleName(expected));
    expect(label, 'إرشاد السحب لقارئ الشاشة').toContain('اسحب أفقياً');
    expect(m.contentAriaHidden, 'المحتوى غير مخفي عن قارئ الشاشة (روابط وأزرار متاحة)').toBeNull();
  } else {
    expect(m.boxOverflowX, 'overflow الصندوق').not.toMatch(/hidden|clip/);
    expect(m.contentOverflowX, 'overflow المحتوى').not.toMatch(/hidden|clip/);
    expect(m.contentLeft, 'بداية المحتوى داخل الشاشة').toBeGreaterThanOrEqual(-1);
    expect(m.contentRight, 'نهاية المحتوى داخل الشاشة').toBeLessThanOrEqual(m.viewportWidth + 1);
    expect(m.boxScrollWidth, `الصندوق لا يحتوي عرضاً زائداً ${measured}`).toBeLessThanOrEqual(
      m.boxClientWidth + 1,
    );
    expect(m.contentScrollWidth, 'المحتوى لا يحتوي عرضاً زائداً').toBeLessThanOrEqual(
      m.contentClientWidth + 1,
    );
    expect(m.contentScrollWidth, 'النص كله داخل صندوق الاسم').toBeLessThanOrEqual(
      m.boxClientWidth + 1,
    );
  }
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
}

/** التمرير الأفقي الفعلي: تحريك الصندوق يصل إلى طرف الاسم الكامل (لا قصّ). */
async function expectScrollableReach(box: Locator, m: NameMetrics): Promise<void> {
  expect(m.mode, 'وضع التمرير').toBe('scroll');
  const reach = await box.evaluate((element) => {
    const el = element as HTMLElement;
    const before = el.scrollLeft;
    el.scrollLeft = el.scrollWidth;
    const one = el.scrollLeft;
    el.scrollLeft = -el.scrollWidth;
    const two = el.scrollLeft;
    el.scrollLeft = before;
    return { one, two, max: el.scrollWidth - el.clientWidth };
  });
  const reachable = Math.max(Math.abs(reach.one), Math.abs(reach.two));
  expect(reachable, 'الصندوق يُمرَّر فعلاً إلى طرف الاسم').toBeGreaterThanOrEqual(reach.max - 2);
  expect(reach.max, 'مدى التمرير أكبر من صفر').toBeGreaterThan(0.5);
}

/** يتحقق من التمرير الأفقي الفعلي حين يكون الاسم في وضع `scroll` فقط. */
async function expectReachIfScroll(box: Locator, m: NameMetrics): Promise<void> {
  if (m.mode === 'scroll') await expectScrollableReach(box, m);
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
 * كاملاً (`full-width` أو `scroll`) يجب أن يكون أسفله.
 */
function expectNeighbourClear(
  neighbour: Rect,
  m: NameMetrics,
  label: string,
  allowBeside = false,
): void {
  const below = neighbour.y >= m.boxBottom - 1;
  const beside =
    neighbour.x + neighbour.width <= m.boxLeft + 1 || neighbour.x >= m.boxRight + 1;
  expect(below || beside, `${label}: لا يتداخل مع مستطيل الاسم`).toBe(true);
  if (m.mode !== 'single-line' && !allowBeside) {
    expect(below, `${label}: نزل أسفل الاسم بعد أخذ السطر كاملاً`).toBe(true);
  }
}

/**
 * شارة التوثيق في صف أفقي واحد دائماً مع الاسم:
 * - بجانب صندوق الاسم على السطر نفسه في single-line وscroll معاً،
 * - خارج صندوق التمرير فلا تغيب مع الاسم الطويل ولا تنضغط.
 */
function expectBadgeClear(badge: Rect, m: NameMetrics, label: string): void {
  const beside =
    badge.x + badge.width <= m.boxLeft + 1 || badge.x >= m.boxRight + 1;
  expect(beside, `${label}: بجانب الاسم في صف أفقي واحد`).toBe(true);
  expect(badge.y, `${label}: في سطر الاسم`).toBeLessThan(m.boxBottom);
  expect(badge.y + badge.height, `${label}: في سطر الاسم`).toBeGreaterThan(m.boxTop);
}

/** المسافة بين صندوق الاسم وشارة التوثيق مطابقة لرأس الملف الشخصي (4px). */
function expectBadgeGap(
  badge: Rect,
  m: NameMetrics,
  label: string,
  expected = 4,
): void {
  let gap = Number.NaN;
  if (badge.x >= m.boxRight - 1) gap = badge.x - m.boxRight;
  else if (badge.x + badge.width <= m.boxLeft + 1) gap = m.boxLeft - (badge.x + badge.width);
  expect(Number.isFinite(gap), `${label}: الشارة بجانب الاسم لقياس المسافة`).toBe(true);
  expect(gap, `${label}: المسافة ${expected}px`).toBeGreaterThanOrEqual(expected - 0.75);
  expect(gap, `${label}: المسافة ${expected}px`).toBeLessThanOrEqual(expected + 0.75);
}

/** شارة التوثيق ظاهرة كاملة داخل الشاشة ولا تنضغط ولا تخرج عن الصندوق. */
async function checkBadge(badge: Locator, viewportWidth: number): Promise<Rect> {
  await expect(badge).toHaveCount(1);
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
 * حجم خط اسم رأس الملف الشخصي (عنوان h1 والمحتوى داخله) في حالة الاسم القصير.
 * الحجم المشتق من CSS: h1 بحجم text-lg (18px) والمحتوى بحجم القياس نفسه.
 */
async function profileHeadingSizes(page: Page): Promise<{ heading: number; content: number }> {
  return page
    .locator('[data-testid="profile-name"][data-case="short-arabic"] h1[data-rose-anchor="name"]')
    .evaluate((heading, contentSelector) => {
      const contentEl = heading.querySelector<HTMLElement>(contentSelector);
      return {
        heading: Number.parseFloat(getComputedStyle(heading).fontSize),
        content: contentEl ? Number.parseFloat(getComputedStyle(contentEl).fontSize) : 0,
      };
    }, '.name-fit-content');
}

/**
 * ينتظر تطبيق أنماط الصفحة فعلاً قبل القياس. index.css يُحقن أثناء تحميل
 * الوحدات، وفي WebKit قد يُركَّب المكوّن وتظهر `harness-ready` قبل أن تُطبَّق
 * القواعد، فيُقرأ حجم h1 الافتراضي (32px = 2em) بدل text-lg (18px) — قياس
 * لصفحة بلا أنماط لا نتيجة تصميم. ننتظر حتى يستقر الحجمان دون text-xl.
 */
async function waitForNameStyles(page: Page): Promise<void> {
  await expect.poll(async () => {
    const sizes = await profileHeadingSizes(page);
    return Math.max(sizes.heading, sizes.content);
  }, {
    timeout: 10_000,
    message: 'تطبيق أنماط الأسماء (text-lg) قبل قياس حجم الخط',
  }).toBeLessThan(20);
}

/** الصفحة التي تعرض الحالات الأربع (ملف شخصي/هوية/رأس منشور/تعليق). */
async function openNameCases(page: Page): Promise<void> {
  await page.goto('/names-test.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-testid="harness-ready"]')).toBeVisible();
  await expect(page.locator('[data-testid="harness-error"]')).toHaveCount(0);
  await waitForNameStyles(page);
}

async function openMessagesAuthNames(page: Page): Promise<void> {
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
  await expectReachIfScroll(box, m);

  if (item.verified) {
    const badgeRect = await checkBadge(
      section.locator('[data-testid="verified-badge"]'),
      m.viewportWidth,
    );
    // الشارة تبقى بجانب الاسم في صف واحد دائماً، ولا تنضغط ولا تخرج عن الشاشة.
    expectBadgeClear(badgeRect, m, 'شارة التوثيق');
    expectBadgeGap(badgeRect, m, 'شارة رأس الملف الشخصي');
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
  expectNeighbourClear(followRect, m, 'زر المتابعة', item.verified === true);
}

/** التاريخ/العنصر المجاور: في السطر مع الاسم، أو أسفله عند أخذ الاسم السطر كاملاً. */
async function checkTrailing(
  m: NameMetrics,
  trailing: Locator,
  below: string | null,
  allowInline = false,
): Promise<void> {
  await expect(trailing).toBeVisible();
  const rect = await rectOf(trailing);
  expect(rect.x, 'بداية العنصر المجاور داخل الشاشة').toBeGreaterThanOrEqual(-1);
  expect(rect.x + rect.width, 'نهاية العنصر المجاور داخل الشاشة').toBeLessThanOrEqual(
    m.viewportWidth + 1,
  );
  if (allowInline) {
    const beside = rect.x + rect.width <= m.boxLeft + 1 || rect.x >= m.boxRight + 1;
    const belowName = rect.y >= m.boxBottom - 1;
    expect(beside || belowName, 'العنصر المجاور لا يتداخل مع الاسم').toBe(true);
    if (beside) {
      expect(rect.y, 'العنصر المجاور على سطر الاسم').toBeLessThan(m.boxBottom);
      expect(rect.y + rect.height, 'العنصر المجاور على سطر الاسم').toBeGreaterThan(m.boxTop);
    }
    return;
  }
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
  await expectReachIfScroll(box, m);

  const below = await section.locator('.user-identity-name-row').getAttribute('data-name-row');
  expect(below, 'صفّ الاسم معلَّم').toBe('true');
  const trailingNode = section.locator('[data-testid="identity-trailing"]');
  const trailingBelow = await trailingNode
    .locator('xpath=ancestor-or-self::*[@data-trailing-below][1]')
    .getAttribute('data-trailing-below');
  await checkTrailing(m, trailingNode, trailingBelow, item.verified === true);

  if (item.verified) {
    const badgeRect = await checkBadge(
      section.locator('[data-testid="verified-badge"]'),
      m.viewportWidth,
    );
    // الشارة مجاورة للاسم في صف أفقي واحد دائماً، وخارج صندوق التمرير فلا
    // تغيب مع الاسم الطويل ولا تخرج عن الشاشة.
    expectBadgeClear(badgeRect, m, 'شارة التوثيق');
    expectBadgeGap(badgeRect, m, 'شارة الهوية المشتركة');
  } else {
    await expect(section.locator('[data-testid="verified-badge"]')).toHaveCount(0);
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
  await expectReachIfScroll(box, m);

  const timeNode = section.locator('[data-testid="post-time"]');
  const trailingBelow = await timeNode
    .locator('xpath=ancestor-or-self::*[@data-trailing-below][1]')
    .getAttribute('data-trailing-below');
  await checkTrailing(m, timeNode, trailingBelow, item.verified === true);

  if (item.verified) {
    const badgeRect = await checkBadge(
      section.locator('[data-testid="verified-badge"]'),
      m.viewportWidth,
    );
    // الشارة مجاورة للاسم (لا داخله) فلا تغيب مع تمرير الاسم الطويل.
    expectBadgeClear(badgeRect, m, 'شارة التوثيق');
    expectBadgeGap(badgeRect, m, 'شارة رأس المنشور');
  } else {
    await expect(section.locator('[data-testid="verified-badge"]')).toHaveCount(0);
  }
}

async function checkCommentCase(page: Page, item: NameFitCase): Promise<void> {
  const section = page.locator(`[data-testid="comment"][data-case="${item.id}"]`);
  await expect(section).toBeVisible();
  const box = section.locator('.comment-author-line .user-identity-name[data-name-fit]');
  await expect(box).toHaveCount(1);
  const m = await nameMetrics(box);
  expectReadableName(m, item.name, expectBaseReadable(item));
  await expectReachIfScroll(box, m);

  // التاريخ والخيارات: على سطر الاسم، أو نزلا أسفله عند أخذ الاسم السطر كاملاً.
  const meta = section.locator('.comment-author-meta');
  await expect(meta).toBeVisible();
  const metaRect = await rectOf(meta);
  expect(metaRect.x, 'بداية التاريخ داخل الشاشة').toBeGreaterThanOrEqual(-1);
  expect(metaRect.x + metaRect.width, 'نهاية التاريخ داخل الشاشة').toBeLessThanOrEqual(
    m.viewportWidth + 1,
  );
  // مع الشارة: الاسم والشارة في صف أفقي واحد دائماً؛ التاريخ/الخيارات يبقى
  // بجانبهما على السطر، أو ينزل أسفله عند تمرير الاسم داخل مساحته فقط.
  const metaBeside =
    metaRect.x + metaRect.width <= m.boxLeft + 1 || metaRect.x >= m.boxRight + 1;
  const metaBelow = metaRect.y >= m.boxBottom - 1;
  if (m.mode === 'single-line' || item.verified === true) {
    expect(metaBeside || metaBelow, 'التاريخ والخيارات بجانب الاسم أو أسفله').toBe(true);
    if (metaBeside) {
      expect(metaRect.y, 'التاريخ والخيارات على سطر الاسم').toBeLessThan(m.boxBottom);
      expect(metaRect.y + metaRect.height, 'التاريخ والخيارات على سطر الاسم')
        .toBeGreaterThan(m.boxTop);
    }
  } else {
    expect(metaBelow, 'التاريخ والخيارات نزلت أسفل الاسم').toBe(true);
  }
  if (item.verified) {
    const badgeRect = await checkBadge(
      section.locator('[data-testid="verified-badge"]'),
      m.viewportWidth,
    );
    expectBadgeClear(badgeRect, m, 'شارة التوثيق');
    expectBadgeGap(badgeRect, m, 'شارة التعليق');
  } else {
    await expect(section.locator('[data-testid="verified-badge"]')).toHaveCount(0);
  }

  // المعرّف @ سطر مستقل كامل بلا اقتطاع (ليس بديلاً عن الاسم).
  const usernameBox = section.locator('.comment-author-line .user-identity-username[data-name-fit]');
  await expect(usernameBox).toHaveCount(1);
  const um = await nameMetrics(usernameBox);
  expectReadableName(um, item.username);
  expect(um.boxTop, 'المعرّف @ أسفل الاسم').toBeGreaterThanOrEqual(
    (m.mode === 'single-line' ? m.boxBottom : Math.max(m.boxBottom, metaRect.y + metaRect.height)) - 1,
  );
}

async function checkMessagesPage(page: Page): Promise<void> {
  await openMessagesAuthNames(page);

  // رأس القائمة لم يعد يحمل اسم الحساب/صورته؛ البحث والتبويبات وقائمة المحادثات.
  await expect(page.locator('.messages-side-header .messages-user-chip')).toHaveCount(0);
  await expect(page.locator('.messages-search-wrap input')).toBeVisible();
  await expect(page.locator('.messages-menu-button')).toBeVisible();
  await expect(page.locator('[data-testid="messages-account-trigger"]')).toBeVisible();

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
    await expectReachIfScroll(box, m);
    const matchedContact = NAMES_FIXTURE.contacts.find((contact) => contact.fullName === matched);
    expect(matchedContact, `ملف صاحب المحادثة: ${m.text}`).toBeTruthy();
    seen.push(matched as string);

    const contactBadge = item.locator('[data-testid="verified-badge"]');
    if (matchedContact?.verified === true) {
      const badgeRect = await checkBadge(contactBadge, m.viewportWidth);
      expectBadgeClear(badgeRect, m, 'شارة توثيق المحادثة');
      // الشارة ملاصقة للاسم بمسافة 4px ولا تنتقل إلى طرف الصف رغم المساحة الإضافية.
      expectBadgeGap(badgeRect, m, 'شارة توثيق المحادثة');
    } else {
      await expect(contactBadge).toHaveCount(0);
    }

    const time = item.locator('.messages-chat-time');
    await expect(time).toBeVisible();
    const timeRect = await rectOf(time);
    expect(timeRect.x, 'الوقت داخل الشاشة').toBeGreaterThanOrEqual(-1);
    expect(timeRect.x + timeRect.width, 'الوقت داخل الشاشة').toBeLessThanOrEqual(
      m.viewportWidth + 1,
    );
    expectNeighbourClear(timeRect, m, 'وقت المحادثة', true);
  }
  expect(seen.slice().sort(), 'الأسماء الخمسة كلها ظاهرة').toEqual(expectedNames.slice().sort());
}

/** رأس المحادثة: الشارة من is_verified وحده لصاحبها، ولا شارة لغيره. */
async function checkConversationHeaderIdentity(page: Page): Promise<void> {
  const verified = NAMES_FIXTURE.contacts.find((contact) => contact.verified === true);
  const unverified = NAMES_FIXTURE.contacts.find((contact) => contact.verified === false);
  expect(verified, 'contact مصدّق في العيّنة').toBeTruthy();
  expect(unverified, 'contact غير مصدّق في العيّنة').toBeTruthy();

  await openMessagesAuthNames(page);
  await page.locator('.messages-chat-item').filter({ hasText: verified!.fullName }).click();
  const header = page.locator('.messages-thread-header');
  await expect(header).toBeVisible({ timeout: 20_000 });
  await expect(header.locator('[data-testid="verified-badge"]')).toHaveCount(1);
  await expect(header.locator('[data-testid="verified-badge"]')).toBeVisible();

  await openMessagesAuthNames(page);
  await page.locator('.messages-chat-item').filter({ hasText: unverified!.fullName }).click();
  await expect(page.locator('.messages-thread-header')).toBeVisible({ timeout: 20_000 });
  await expect(
    page.locator('.messages-thread-header [data-testid="verified-badge"]'),
  ).toHaveCount(0);
}

/** يفتح لوحة الإدارة بقسم محدد ويحمّل بياناته. */
async function openAdminSection(page: Page, section: 'accounts' | 'appeals' | 'reports'): Promise<void> {
  await page.goto('/admin-panel-test.html?dataset=accounts&longNames=1', {
    waitUntil: 'domcontentloaded',
  });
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
    await expectReachIfScroll(box, m);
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
  await expectReachIfScroll(modalTitle, tm);
  const detailsBox = modal.locator('.aani-console-inline[data-name-row="true"] [data-name-fit]');
  await expect(detailsBox).toHaveCount(1);
  const dm = await nameMetrics(detailsBox);
  expectReadableName(dm, firstName);
  await expectReachIfScroll(detailsBox, dm);
  await modal.locator('.aani-console-close').click();
  await expect(modal).toHaveCount(0);
}

async function checkAppeals(page: Page): Promise<void> {
  const row = page.locator('[data-testid="appeal-thread-row"]').first();
  const rowBoxes = row.locator('.aani-console-row__name [data-name-fit]');
  const rowCount = await rowBoxes.count();
  expect(rowCount, 'اسم صاحب الطعن ومعرّفه').toBeGreaterThanOrEqual(2);
  for (let index = 0; index < rowCount; index += 1) {
    const box = rowBoxes.nth(index);
    const m = await nameMetrics(box);
    expectReadableName(m, m.text);
    await expectReachIfScroll(box, m);
  }
  const nameBox = rowBoxes.first();
  const rowName = await nameMetrics(nameBox);
  expectReadableName(rowName, 'عبد الرحمن محمد عبد الله الجبار الجبوري الأكبر');
  await expectReachIfScroll(nameBox, rowName);
  await row.click();
  const header = page.locator('.aani-console-inline[data-name-row="true"] [data-name-fit]').first();
  await expect(header).toBeVisible();
  const hm = await nameMetrics(header);
  expectReadableName(hm, 'عبد الرحمن محمد عبد الله الجبار الجبوري الأكبر');
  await expectReachIfScroll(header, hm);
}

async function checkReports(page: Page): Promise<void> {
  const row = page.locator('.aani-console-row').first();
  await expect(row).toBeVisible();
  const boxes = row.locator('[data-name-fit]');
  const count = await boxes.count();
  expect(count, 'اسم المبلّغ واسم الهدف').toBeGreaterThanOrEqual(2);
  const texts: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const box = boxes.nth(index);
    const m = await nameMetrics(box);
    expectReadableName(m, m.text);
    await expectReachIfScroll(box, m);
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

    test('الرسائل: شارة التوثيق في رأس المحادثة من is_verified وحده', async ({ page }) => {
      await checkConversationHeaderIdentity(page);
    });

    test('ملف بلا is_verified: لا شارة في الملف والمنشور والتعليقات', async ({ page }) => {
      await openNameCases(page);
      for (const testId of ['profile-name', 'identity', 'post-header', 'comment'] as const) {
        const section = page.locator(`[data-testid="${testId}"][data-case="missing-verified"]`);
        await expect(section).toBeVisible();
        await expect(section.locator('[data-testid="verified-badge"]')).toHaveCount(0);
      }
    });

    test('رد من حساب موثّق: تظهر الشارة بجانب الاسم بمسافة 4px وبلا تكرار', async ({ page }) => {
      await openNameCases(page);
      const section = page.locator('[data-testid="comment"][data-case="long-arabic"]');
      await section.locator('.comment-replies-button').click();
      const reply = page.locator('#comment-long-arabic-reply');
      await expect(reply).toBeVisible();
      const box = reply.locator('.comment-author-line .user-identity-name[data-name-fit]');
      await expect(box).toHaveCount(1);
      const m = await nameMetrics(box);
      expectReadableName(m, 'رد موثق');
      await expect(reply.locator('[data-testid="verified-badge"]')).toHaveCount(1);
      const badgeRect = await checkBadge(
        reply.locator('[data-testid="verified-badge"]'),
        m.viewportWidth,
      );
      expectBadgeClear(badgeRect, m, 'شارة صاحب الرد');
      expectBadgeGap(badgeRect, m, 'شارة صاحب الرد');
    });

    test('اسم رأس الملف الشخصي أصغر قليلاً من text-xl ويبقى مقروءاً', async ({ page }) => {
      await openNameCases(page);
      // الأنماط تُطبَّق فعلاً قبل القياس (openNameCases ينتظر استقرار الحجم).
      const sizes = await profileHeadingSizes(page);
      expect(sizes.heading, 'حجم خط رأس الملف أصغر من text-xl').toBeLessThan(20);
      expect(sizes.heading, 'حجم خط رأس الملف مقروء').toBeGreaterThanOrEqual(16);
      expect(sizes.content, 'حجم خط الاسم أصغر من text-xl').toBeLessThan(20);
      expect(sizes.content, 'حجم خط الاسم مقروء').toBeGreaterThanOrEqual(16);
    });

    test('لوحة الإدارة: صفوف الحسابات وتفاصيلها والطعون والبلاغات بأسماء طويلة', async ({ page }) => {
      await openAdminSection(page, 'accounts');
      await checkAccountRows(page);
      await openAdminSection(page, 'appeals');
      await checkAppeals(page);
      await openAdminSection(page, 'reports');
      await checkReports(page);
    });

    test('حالة 120 محرفاً فعلاً: النص الكامل في DOM وفي سطر واحد', async ({ page }) => {
      expect(MAX_NAME_LENGTH, 'الطول الأقصى').toBe(120);
      expect(MAX_LENGTH_NAME.length, 'النص الحقيقي 120 محرفاً لا 94').toBe(120);
      await openNameCases(page);
      await expect(
        page.locator('[data-testid="expected"][data-case="max-length"]'),
      ).toHaveText(MAX_LENGTH_NAME);
      const selectors = [
        ['profile-name', 'h1[data-rose-anchor="name"] [data-name-fit]'],
        ['identity', '.user-identity-name[data-name-fit]'],
        ['post-header', '.user-identity-name[data-name-fit]'],
        ['comment', '.comment-author-line .user-identity-name[data-name-fit]'],
      ] as const;
      for (const [kind, selector] of selectors) {
        const section = page.locator(`[data-testid="${kind}"][data-case="max-length"]`);
        const box = section.locator(selector);
        await expect(box).toHaveCount(1);
        const m = await nameMetrics(box);
        expect(m.text, `النص الكامل في ${kind}`).toContain(MAX_LENGTH_NAME);
        expectReadableName(m, MAX_LENGTH_NAME);
        await expectReachIfScroll(box, m);
      }
    });

    test('العرض الصفري ثم عودته: يُبلَّغ الأب ولا تبقى حالته قديمة', async ({ page }) => {
      // العرض الثابت 320px: اسم طويل بلا شارة يحتاج عرض السطر/التمرير لا single-line.
      await page.setViewportSize({ width: 320, height: 720 });
      await openNameCases(page);
      const section = page.locator('[data-testid="identity"][data-case="extreme"]');
      const box = section.locator('.user-identity-name[data-name-fit]');
      const trailingBelow = section
        .locator('[data-testid="identity-trailing"]')
        .locator('xpath=ancestor-or-self::*[@data-trailing-below][1]');
      const longName = 'عبدالرحمنمحمدعبداللهالجبوريالأكبرالطويلجداًجداً';
      const before = await nameMetrics(box);
      expectReadableName(before, longName);
      expect(before.mode, 'على 320 يحتاج عرض السطر أو التمرير').not.toBe('single-line');
      await expect.poll(() => trailingBelow.getAttribute('data-trailing-below')).toBe('true');

      await page.locator('[data-testid="toggle-width-zero"]').click();
      await expect(page.locator('[data-testid="cases-width"]')).toHaveAttribute(
        'data-width-zero',
        'true',
      );
      // عرض صفري: الحالة single-line ويصل الإبلاغ للأب فتنزل حالة المجاور.
      await expect.poll(() => trailingBelow.getAttribute('data-trailing-below')).toBe('false');

      await page.locator('[data-testid="toggle-width-zero"]').click();
      await expect.poll(() => trailingBelow.getAttribute('data-trailing-below')).toBe('true');
      await expect.poll(async () => (await nameMetrics(box)).mode).not.toBe('single-line');
      const after = await nameMetrics(box);
      expectReadableName(after, longName);
      await expectReachIfScroll(box, after);
    });

    test('تدوير الشاشة أثناء التركيب: إعادة القياس تحفظ الاسم في سطر واحد', async ({ page }) => {
      const extremeName = 'عبدالرحمنمحمدعبداللهالجبوريالأكبرالطويلجداًجداً';
      await page.setViewportSize({ width: 320, height: 720 });
      await openNameCases(page);
      const section = page.locator('[data-testid="identity"][data-case="extreme"]');
      const box = section.locator('.user-identity-name[data-name-fit]');
      const narrow = await nameMetrics(box);
      expectReadableName(narrow, extremeName);
      expect(narrow.fontSize, 'لا ينزل عن 11px').toBeGreaterThanOrEqual(NAME_MIN_FONT_SIZE_PX - 0.01);

      await page.setViewportSize({ width: 720, height: 320 });
      await expect.poll(async () => (await nameMetrics(box)).fontSize).toBeGreaterThanOrEqual(
        NAME_MIN_FONT_SIZE_PX - 0.01,
      );
      const wide = await nameMetrics(box);
      expectReadableName(wide, extremeName);
      await expectReachIfScroll(box, wide);

      await page.setViewportSize({ width: 320, height: 720 });
      await expect.poll(async () => (await nameMetrics(box)).mode).not.toBe('single-line');
      const back = await nameMetrics(box);
      expectReadableName(back, extremeName);
    });

    test('تغيّر الاسم وتغيّر الخط أثناء بقاء المكوّن مركباً', async ({ page }) => {
      const longName = 'عبد الرحمن محمد عبد الله الجبار الجبوري الأكبر';
      await openNameCases(page);
      const section = page.locator('[data-testid="identity"][data-case="long-arabic"]');
      const box = section.locator('.user-identity-name[data-name-fit]');
      expectReadableName(await nameMetrics(box), longName);

      await page.locator('[data-testid="toggle-name"]').click();
      await expect.poll(async () => (await nameMetrics(box)).text).toContain('محمد عبد الرحمن');
      const short = await nameMetrics(box);
      expect(short.text, 'النص تغيّر فعلاً').not.toContain('عبد الرحمن محمد عبد الله');
      expectReadableName(short, 'محمد عبد الرحمن', { expectReadable: true });
      expect(short.mode, 'الاسم القصير في مكانه').toBe('single-line');
      expect(short.fontSize, 'الاسم القصير بالحجم الأساسي').toBeGreaterThanOrEqual(13);

      await page.locator('[data-testid="toggle-name"]').click();
      await expect.poll(async () => (await nameMetrics(box)).text).toContain(longName);
      const long = await nameMetrics(box);
      expectReadableName(long, longName);
      await expectReachIfScroll(box, long);

      // تغيّر الخط: يُعاد القياس (مستمع resize وجهوزية الخطوط) ويبقى الاسم كاملاً.
      await page.locator('[data-testid="toggle-font"]').click();
      await page.evaluate(() => window.dispatchEvent(new Event('resize')));
      const fontChanged = await nameMetrics(box);
      expect(fontChanged.text).toContain(longName);
      expectReadableName(fontChanged, longName);
      await expectReachIfScroll(box, fontChanged);
    });

    test('بلا ResizeObserver: تغيّر الحجم يُعيد القياس', async ({ page }) => {
      await page.addInitScript(() => {
        delete (window as unknown as { ResizeObserver?: unknown }).ResizeObserver;
      });
      const longName = 'عبدالرحمنمحمدعبداللهالجبوريالأكبرالطويلجداًجداً';
      await page.setViewportSize({ width: 320, height: 720 });
      await openNameCases(page);
      const section = page.locator('[data-testid="identity"][data-case="extreme"]');
      const box = section.locator('.user-identity-name[data-name-fit]');
      const narrow = await nameMetrics(box);
      expectReadableName(narrow, longName);
      expect(narrow.mode, 'على 320 يحتاج السطر الكامل').not.toBe('single-line');

      await page.setViewportSize({ width: 768, height: 1024 });
      await expect.poll(async () => (await nameMetrics(box)).mode).toBe('single-line');
      const wide = await nameMetrics(box);
      expectReadableName(wide, longName, { expectReadable: true });
      expect(wide.fontSize, 'اتسع بالحجم الأساسي').toBeGreaterThanOrEqual(13.5);

      await page.setViewportSize({ width: 320, height: 720 });
      await expect.poll(async () => (await nameMetrics(box)).mode).not.toBe('single-line');
      const again = await nameMetrics(box);
      expectReadableName(again, longName);
    });

    test('المكوّنات الحقيقية: FeedPostCard وReelSlide بأسماء طويلة', async ({ page }) => {
      const authorName = 'مريم عبد الحسين محمد الصالحي الطويلة';
      await page.goto('/post-rendering-test.html?longNames=1', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-testid="feed-rendering"]')).toBeVisible();
      const feedBoxes = page.locator(
        '[data-testid="feed-rendering"] .user-identity-name[data-name-fit]',
      );
      await expect(feedBoxes.first()).toBeVisible();
      const feedCount = await feedBoxes.count();
      expect(feedCount, 'أسماء المؤلفين في بطاقات المنشور').toBeGreaterThan(0);
      for (let index = 0; index < feedCount; index += 1) {
        const box = feedBoxes.nth(index);
        const m = await nameMetrics(box);
        expect(m.text).toContain(authorName);
        expectReadableName(m, authorName);
        await expectReachIfScroll(box, m);
        const card = box.locator('xpath=ancestor::article[1]');
        if ((await card.count()) > 0) {
          const time = card.locator('time').first();
          if ((await time.count()) > 0 && (await time.isVisible())) {
            expectNeighbourClear(await rectOf(time), m, 'تاريخ المنشور');
          }
        }
      }
      await page.locator('#rendering-nav a', { hasText: 'الريلز' }).click();
      await expect(page.locator('[data-testid="reels-rendering"]')).toBeVisible();
      const reelBox = page
        .locator('[data-testid="reels-rendering"] .user-identity-name[data-name-fit]')
        .first();
      await expect(reelBox).toBeVisible();
      const rm = await nameMetrics(reelBox);
      expect(rm.text).toContain(authorName);
      expectReadableName(rm, authorName);
      await expectReachIfScroll(reelBox, rm);
    });

    test('إتاحة اسم التمرير: رابط المشار إليه يبقى متاحاً لقارئ الشاشة', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 720 });
      await openNameCases(page);
      const section = page.locator('[data-testid="post-header"][data-case="max-length"]');
      const box = section.locator('.user-identity-name[data-name-fit]');
      await expect(box).toHaveCount(1);
      const m = await nameMetrics(box);
      expect(m.mode, 'الاسم الأطول من السطر في وضع التمرير').toBe('scroll');
      expectReadableName(m, MAX_LENGTH_NAME, { extraText: TAGGED_MENTION_NAME });
      await expectScrollableReach(box, m);
      // رابط الاسم/المشار إليه داخل الاسم يبقى ظاهراً وغير مخفي عن قارئ الشاشة.
      const link = box.locator('a').first();
      await expect(link).toBeVisible();
      const linkInfo = await link.evaluate((el) => {
        let hidden = false;
        let node: Element | null = el;
        while (node) {
          if (node.getAttribute('aria-hidden') === 'true') hidden = true;
          node = node.parentElement;
        }
        return {
          hidden,
          href: el.getAttribute('href') ?? '',
          name: (el.getAttribute('aria-label') || el.textContent || '').trim(),
        };
      });
      expect(linkInfo.hidden, 'الرابط ليس مخفياً عن قارئ الشاشة').toBe(false);
      expect(linkInfo.href.startsWith('/profile/'), 'رابط الملف الشخصي محفوظ').toBe(true);
      expect(linkInfo.name.length, 'للرابط اسم متاح').toBeGreaterThan(0);
      // وصف صندوق التمرير يحمل الاسم الكامل (مسافات العرض وفاصل «و» مسوّاة)
      // وإرشاد السحب، والاسم الخام في الوسم يحمل النصين كاملين.
      const label = normalizeAccessibleName(m.boxAriaLabel ?? '');
      expect(label, 'وصف صندوق التمرير يحمل الاسم الكامل').toContain(
        normalizeAccessibleName(m.text),
      );
      expect(label, 'وصف صندوق التمرير يحمل اسم المشار إليه').toContain(
        normalizeAccessibleName(TAGGED_MENTION_NAME),
      );
      expect(label, 'وصف صندوق التمرير يحمل إرشاد السحب').toContain('اسحب أفقياً');
    });

    test('أسماء الحسابات الإنجليزية تبدأ من اليمين مع بقاء ترتيب الحروف', async ({ page }) => {
      await openNameCases(page);
      const cases: Array<{ id: string; expected: string; dir: string }> = [
        { id: 'short-arabic', expected: 'علي', dir: 'rtl' },
        { id: 'long-english', expected: 'Maximilian Alexander Montgomery', dir: 'ltr' },
        { id: 'mixed', expected: 'علي Ali محمد 2000', dir: 'auto' },
      ];
      for (const item of cases) {
        const box = page.locator(
          `[data-testid="identity"][data-case="${item.id}"] .user-identity-name[data-name-fit]`,
        );
        await expect(box).toHaveCount(1);
        const info = await box.evaluate((el) => {
          const content = el.querySelector('.name-fit-content');
          const contentRect = (content ?? el).getBoundingClientRect();
          const boxRect = el.getBoundingClientRect();
          return {
            textAlign: getComputedStyle(el).textAlign,
            dir: el.getAttribute('dir'),
            text: (el.textContent ?? '').trim(),
            rightGap: boxRect.right - contentRect.right,
          };
        });
        expect(info.textAlign, `${item.id}: المحاذاة إلى اليمين`).toBe('right');
        expect(info.dir, `${item.id}: اتجاه الحروف`).toBe(item.dir);
        expect(info.text, `${item.id}: النص بترتيبه`).toContain(item.expected);
        expect(info.rightGap, `${item.id}: الاسم يبدأ من اليمين`).toBeLessThanOrEqual(1.5);
      }

      await openMessagesAuthNames(page);
      const item = page
        .locator('.messages-chat-item')
        .filter({ hasText: 'Maximilian Alexander Montgomery' });
      const box = item.locator('.messages-chat-name [data-name-fit]');
      await expect(box).toHaveCount(1);
      const info = await box.evaluate((el) => {
        const content = el.querySelector('.name-fit-content');
        const contentRect = (content ?? el).getBoundingClientRect();
        const boxRect = el.getBoundingClientRect();
        return {
          textAlign: getComputedStyle(el).textAlign,
          dir: el.getAttribute('dir'),
          text: (el.textContent ?? '').trim(),
          rightGap: boxRect.right - contentRect.right,
        };
      });
      expect(info.textAlign, 'اسم المحادثة الإنجليزية بمحاذاة اليمين').toBe('right');
      expect(info.dir, 'اتجاه حروف الاسم الإنجليزي').toBe('ltr');
      expect(info.text, 'الاسم الإنجليزي بترتيبه').toContain('Maximilian Alexander Montgomery');
      expect(info.rightGap, 'اسم المحادثة يبدأ من اليمين').toBeLessThanOrEqual(1.5);

      // رأس المحادثة: الاسم أيضاً بمحاذاة اليمين واتجاهه ltr بلا انقلاب.
      await item.click();
      const header = page.locator('.messages-thread-header');
      await expect(header).toBeVisible({ timeout: 20_000 });
      const headerBox = header.locator('.user-identity-name[data-name-fit]');
      await expect(headerBox).toHaveCount(1);
      const headerInfo = await headerBox.evaluate((el) => ({
        textAlign: getComputedStyle(el).textAlign,
        dir: el.getAttribute('dir'),
        text: (el.textContent ?? '').trim(),
      }));
      expect(headerInfo.textAlign, 'اسم رأس المحادثة بمحاذاة اليمين').toBe('right');
      expect(headerInfo.dir, 'اتجاه اسم رأس المحادثة').toBe('ltr');
      expect(headerInfo.text).toContain('Maximilian Alexander Montgomery');
    });
  });
}
