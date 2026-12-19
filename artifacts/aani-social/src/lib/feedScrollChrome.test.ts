/**
 * اختبارات منطق إخفاء الشريط العلوي وشريط القصص في الرئيسية.
 *
 * - منطق خالص: العتبة، البقاء مخفياً عند التمرير للأعلى دون الوصول للبداية،
 *   العودة عند الوصول لأعلى القائمة، قراءة التمرير من الحاوية الفعلية، واكتشاف
 *   حاوية التمرير المستقلة.
 * - عقود المصدر: الشريط والقصص كوحدة واحدة، المساحة التعويضية تنهار في نفس
 *   الحركة، الحاوية المستقلة يُربط بها مستمع ويُنظَّف، وStoriesStrip لا يُفكّ.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  FEED_TOP_BAR_HIDE_THRESHOLD_PX,
  findFeedScrollContainer,
  isHomeFeedPath,
  isVerticalScrollContainer,
  readFeedScrollTop,
  shouldHideFeedTopBar,
} from './feedScrollChrome';

const srcDir = path.resolve(import.meta.dirname, '..');

function read(relative: string): string {
  return readFileSync(path.join(srcDir, relative), 'utf8');
}

type FakeContainer = {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  parentElement: FakeContainer | null;
};

function container(overrides: Partial<FakeContainer> = {}): FakeContainer {
  return {
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
    parentElement: null,
    ...overrides,
  };
}

const asElement = (value: FakeContainer) => value as unknown as Element;
const asDocument = (value: {
  scrollingElement?: FakeContainer | null;
  documentElement?: FakeContainer | null;
  body?: FakeContainer | null;
}) => value as unknown as Pick<Document, 'body' | 'documentElement' | 'scrollingElement'>;

test('عتبة الإخفاء: الرئيسية وحدها، وتمرير قصير للأسفل يُخفي', () => {
  assert.equal(isHomeFeedPath('/'), true);
  assert.equal(isHomeFeedPath('/feed'), true);
  assert.equal(isHomeFeedPath('/reels'), false);
  assert.equal(isHomeFeedPath('/search'), false);

  assert.equal(shouldHideFeedTopBar('/feed', 0), false);
  assert.equal(shouldHideFeedTopBar('/feed', FEED_TOP_BAR_HIDE_THRESHOLD_PX), false);
  assert.equal(shouldHideFeedTopBar('/feed', FEED_TOP_BAR_HIDE_THRESHOLD_PX + 1), true);
  assert.equal(shouldHideFeedTopBar('/', 24), true);
  // بقية الصفحات لا يديرها هذا المنطق إطلاقاً.
  assert.equal(shouldHideFeedTopBar('/reels', 500), false);
  assert.equal(shouldHideFeedTopBar('/search', 500), false);
});

test('تسلسل التمرير: يختفيان للأسفل، يبقيان مخفيين للأعلى، ويعودان عند البداية', () => {
  const sequence: Array<{ scrollTop: number; hidden: boolean }> = [
    { scrollTop: 0, hidden: false },      // فتح الصفحة الرئيسية: ظاهران
    { scrollTop: 24, hidden: true },      // تمرير قصير للأسفل: اختفاء
    { scrollTop: 600, hidden: true },     // مواصلة التمرير: لا ظهور فوق المنشورات
    { scrollTop: 320, hidden: true },     // تمرير للأعلى دون الوصول للبداية
    { scrollTop: 60, hidden: true },      // ما زال بعيداً عن البداية
    { scrollTop: 11, hidden: true },      // فوق العتبة بقليل
    { scrollTop: 10, hidden: false },     // العودة إلى بداية القائمة
    { scrollTop: 0, hidden: false },
  ];
  for (const step of sequence) {
    assert.equal(
      shouldHideFeedTopBar('/feed', step.scrollTop),
      step.hidden,
      `scrollTop=${step.scrollTop}`,
    );
  }
  // المسار '/' نفس سلوك '/feed'.
  for (const step of sequence) {
    assert.equal(shouldHideFeedTopBar('/', step.scrollTop), step.hidden);
  }
});

test('قراءة التمرير من الحاوية الفعلية لا من window.scrollY وحده', () => {
  // حاوية تمرير مستقلة: موضعها هو المعتمد ولو كان النافذة صفراً.
  const independent = container({ scrollTop: 140 });
  assert.equal(readFeedScrollTop(asElement(independent), {
    win: { scrollY: 0 },
    doc: { scrollingElement: { scrollTop: 0 }, documentElement: { scrollTop: 0 }, body: { scrollTop: 0 } },
  }), 140);

  // مستند الصفحة: scrollingElement يُقرأ قبل window.scrollY.
  assert.equal(readFeedScrollTop(null, {
    win: { scrollY: 20 },
    doc: { scrollingElement: { scrollTop: 70 }, documentElement: { scrollTop: 0 }, body: { scrollTop: 0 } },
  }), 70);

  // documentElement يُقرأ أيضاً إن كان scrollingElement صفراً (WebKit/WebView).
  assert.equal(readFeedScrollTop(null, {
    win: { scrollY: 15 },
    doc: { scrollingElement: { scrollTop: 0 }, documentElement: { scrollTop: 90 }, body: { scrollTop: 0 } },
  }), 90);

  // body احتياط أخير مع window.scrollY.
  assert.equal(readFeedScrollTop(null, {
    win: { scrollY: 45 },
    doc: { scrollingElement: { scrollTop: 0 }, documentElement: { scrollTop: 0 }, body: { scrollTop: 0 } },
  }), 45);

  // قيم سالبة/غير رقمية (ارتداد السحب للتحديث أو قيمة مفقودة) تعود 0.
  assert.equal(readFeedScrollTop(null, {
    win: { scrollY: -30 },
    doc: { scrollingElement: { scrollTop: Number.NaN }, documentElement: null, body: null },
  }), 0);
});

test('اكتشاف حاوية التمرير المستقلة: شرط المحتوى والـoverflow والتنظيف', () => {
  const scrollAuto = container({ scrollHeight: 2000, clientHeight: 600 });
  assert.equal(isVerticalScrollContainer(asElement(scrollAuto), () => 'auto'), true);
  assert.equal(isVerticalScrollContainer(asElement(scrollAuto), () => 'scroll'), true);
  assert.equal(isVerticalScrollContainer(asElement(scrollAuto), () => 'overlay'), true);
  // overflow ظاهر أو مخفي: ليست حاوية تمرير مستقلة.
  assert.equal(isVerticalScrollContainer(asElement(scrollAuto), () => 'visible'), false);
  assert.equal(isVerticalScrollContainer(asElement(scrollAuto), () => 'hidden'), false);
  // محتوى ليس أطول من الإطار: لا تمرير فيها.
  const short = container({ scrollHeight: 600, clientHeight: 600 });
  assert.equal(isVerticalScrollContainer(asElement(short), () => 'auto'), false);
  assert.equal(isVerticalScrollContainer(null, () => 'auto'), false);

  // سلسلة: محتوى ← إطار غير قابل للتمرير ← حاوية تمرير ← body.
  const body = container({ scrollHeight: 5000, clientHeight: 800 });
  const scroller = container({ scrollHeight: 3000, clientHeight: 500, parentElement: body });
  const wrapper = container({ scrollHeight: 800, clientHeight: 800, parentElement: scroller });
  const content = container({ scrollHeight: 3000, clientHeight: 3000, parentElement: wrapper });
  const doc = asDocument({ body, documentElement: body, scrollingElement: body });

  assert.equal(
    findFeedScrollContainer(asElement(content), { doc, getOverflowY: () => 'auto' }),
    asElement(scroller),
  );
  // بلا حاوية مستقلة: null (يبقى المستمع على window/document).
  assert.equal(
    findFeedScrollContainer(asElement(wrapper), {
      doc: asDocument({ body, documentElement: body, scrollingElement: body }),
      getOverflowY: element => (element === asElement(body) ? 'visible' : 'auto'),
    }),
    asElement(scroller),
  );
  assert.equal(
    findFeedScrollContainer(asElement(body), { doc, getOverflowY: () => 'auto' }),
    null,
  );
});

test('Shell: يراقب عنصر التمرير الفعلي ويُنظّف المستمعات عند الإلغاء', () => {
  const shell = read('components/shell/Shell.tsx');
  assert.match(shell, /findFeedScrollContainer,\s*\n\s*isVerticalScrollContainer,\s*\n\s*readFeedScrollTop,\s*\n\s*shouldHideFeedTopBar/);
  assert.match(shell, /shouldHideFeedTopBar\(path, readFeedScrollTop\(\)\)/);
  assert.match(shell, /shouldHideFeedTopBar\(currentPathRef\.current, scrollTop\)/);
  assert.match(shell, /window\.addEventListener\('scroll', onFeedScroll, \{ passive: true \}\)/);
  assert.match(shell, /document\.addEventListener\('scroll', onFeedScroll, \{ capture: true, passive: true \}\)/);
  assert.match(shell, /mainElement\.addEventListener\('scroll', onFeedScroll, \{ capture: true, passive: true \}\)/);
  assert.match(shell, /target\.addEventListener\('scroll', onFeedScroll, \{ passive: true \}\)/);
  assert.match(shell, /detectedContainer\.addEventListener\('scroll', onFeedScroll, \{ passive: true \}\)/);
  assert.match(shell, /trackedContainers\.forEach\(container => container\.removeEventListener\('scroll', onFeedScroll\)\)/);
  assert.match(shell, /detectedContainer\.removeEventListener\('scroll', onFeedScroll\)/);
  assert.match(shell, /window\.removeEventListener\('scroll', onFeedScroll\)/);
  assert.match(shell, /document\.removeEventListener\('scroll', onFeedScroll, true\)/);
  assert.match(shell, /if \(mainElement\) mainElement\.removeEventListener\('scroll', onFeedScroll, true\)/);
  // لا يبقى منطق قديم يعتمد على window.scrollY أو hide عند أي موضع > 10.
  assert.equal(shell.includes('shouldHideUnifiedTopBar = isFeedPath && y > 10'), false);
  // إيماءة سحب التحديث ما زالت مربوطة، وonRefresh يصل إلى الشريط.
  assert.match(shell, /onRefresh=\{requestContentRefresh\}/);
  // التمرير الفوقي للرئيسية يلبس is-feed لتخصيص CSS بالرئيسية.
  assert.match(shell, /isFeedPath \? ' is-feed' : ''/);
});

test('UnifiedTopBar: الشريط والقصص وحدة واحدة والمساحة تتبع حالة الإخفاء', () => {
  const topBar = read('components/shell/UnifiedTopBar.tsx');
  assert.match(topBar, /className=\{`unified-top-bar\$\{hidden \? ' is-hidden' : ''\}`\}/);
  assert.match(
    topBar,
    /className=\{`unified-top-bar-spacer\$\{showStories \? ' has-stories' : ''\}\$\{hidden \? ' is-hidden' : ''\}`\}/,
  );
  // شريط القصص يبقى داخل الشريط في كل الحالات (لا يُفك ولا يُخفى بشرط hidden).
  assert.match(topBar, /showStories && <div id="unified-stories-slot" className="unified-stories-slot" \/>/);
  assert.equal(topBar.includes('!hidden && <div id="unified-stories-slot"'), false);
  // سحب التحديث يظل في الشريط العلوي.
  assert.match(topBar, /onTouchStartCapture=\{handleRefreshTouchStart\}/);
  assert.match(topBar, /if \(!showStories \|\| hidden \|\| refreshBusyRef\.current/);
});

test('StoriesStrip وStoriesBar: البوابة داخل الشريط ولا تعطيل لدورة القصص', () => {
  const storiesBar = read('components/StoriesBar.tsx');
  assert.match(storiesBar, /const locate = \(\) => setStripHost\(document\.getElementById\('unified-stories-slot'\)\)/);
  assert.match(storiesBar, /\{stripHost && createPortal\(/);
  assert.match(storiesBar, /<StoriesStrip/);
  // لا إخفاء عبر إلغاء التركيب: الشريط يبقى مركّباً في المستضيف الدائم.
  assert.equal(storiesBar.includes('hideStories'), false);
  const strip = read('components/stories/StoriesStrip.tsx');
  assert.match(strip, /className="story-bar story-strip unified-story-strip w-full"/);
});

test('CSS: انتقال متزامن للشريط والقصص وانهيار المساحة بلا قفزة', () => {
  const css = read('index.css');
  const bar = css.match(/(?:^|\n)\.unified-top-bar \{([^}]*)\}/);
  assert.ok(bar, 'قاعدة الشريط العلوي موجودة');
  assert.match(bar[1], /transition:\s*transform 300ms cubic-bezier\(0\.16, 1, 0\.3, 1\)/);
  const hidden = css.match(/\.unified-top-bar\.is-hidden \{([^}]*)\}/);
  assert.ok(hidden, 'قاعدة إخفاء الشريط موجودة');
  assert.match(hidden[1], /transform:\s*translate3d\(0, -100%, 0\)/);
  assert.match(hidden[1], /pointer-events:\s*none/);

  const spacer = css.match(/\.unified-top-bar-spacer \{([^}]*)\}/);
  assert.ok(spacer, 'قاعدة المساحة التعويضية موجودة');
  assert.match(spacer[1], /transition:\s*height 300ms cubic-bezier\(0\.16, 1, 0\.3, 1\)/);
  const withStories = css.match(/\.unified-top-bar-spacer\.has-stories \{([^}]*)\}/);
  assert.ok(withStories, 'قاعدة المساحة مع القصص موجودة');
  assert.match(withStories[1], /height:\s*calc\(189px \+ env\(safe-area-inset-top\)\)/);
  const collapsed = css.match(/\.unified-top-bar-spacer\.has-stories\.is-hidden \{([^}]*)\}/);
  assert.ok(collapsed, 'انهيار المساحة عند الإخفاء معرف');
  assert.match(collapsed[1], /height:\s*0/);

  const feedMain = css.match(/\.app-frame\.is-feed,\s*\n\.app-frame\.is-feed \.main-content \{([^}]*)\}/);
  assert.ok(feedMain, 'قاعدة الصفحة الرئيسية لتفادي قفزة الارتساء');
  assert.match(feedMain[1], /overflow-anchor:\s*none/);
  const spacerAnchor = css.match(/\.unified-top-bar-spacer \{([^}]*)\}/);
  assert.ok(spacerAnchor, 'قاعدة المساحة التعويضية موجودة');
  assert.match(spacerAnchor[1], /overflow-anchor:\s*none/);
  // احترام تقليل الحركة يشمل المساحة التعويضية (كتلة الشريط الموحّد نفسها).
  const reduce = css.match(
    /@media \(prefers-reduced-motion: reduce\) \{\s*\.unified-top-bar,[\s\S]*?\n\}/,
  );
  assert.ok(reduce, 'كتلة تقليل الحركة للشريط الموحّد موجودة');
  assert.match(reduce[0], /\.unified-top-bar-spacer/);
});
