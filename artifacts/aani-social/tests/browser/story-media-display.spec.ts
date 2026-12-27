import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page, type TestInfo } from '@playwright/test';

// ============================================================================
// إثبات عرض وسائط الستوري وأبرز القصص في المتصفح الحقيقي (Chromium + WebKit).
//
// يركّب المكوّنات الحقيقية (StoryViewer وProfileHighlightViewer و
// StoryCreationEditor) مع SignedImage/SignedVideo الحقيقيين وTailwind الحقيقي
// وصور محلية fixture — بلا شبكة ولا ImageKit ولا Supabase.
//
// لكل وسيط (صورة 9:16، صورة 16:9، صورة 1:1، فيديو 16:9) وفي كلٍّ من عارض
// الستوري وأبرز القصص، وفي الوضعين الطولي والعرضي، ينفّذ الاختبار مقارنة A/B
// على العنصر نفسه وبالأبعاد نفسها:
//   A — contain (السلوك السابق): يحسب المستطيل المرئي المتوقع داخل الحاوية
//       ويسجّل الفراغ الناتج عن الاحتواء.
//   B — cover (السلوك المطلوب المطابق لمعاينة المحرر): يتحقق من أن المحتوى
//       يملأ الحاوية كاملة بنسبة أبعاده الأصلية (scale = max) بلا تشويه.
// الحساب كله من naturalWidth/naturalHeight الفعليين وأبعاد الحاوية الفعلية
// ومن getComputedStyle().objectFit، لا من قيم نظرية ثابتة.
// ويتحقق أيضاً من:
//   - صندوق عنصر الوسيط يساوي صندوق الحاوية، والحاوية تساوي مساحة العارض.
//   - لا تحويل افتراضي ولا تحويل على أي عنصر أب.
//   - التحويل المحفوظ يطبَّق مرة واحدة ومطابق تماماً لمصفوفة معاينة المحرر.
//   - حالة انتظار SignedImage لا تغيّر أبعاد صندوق العرض.
//   - ترتيب الطبقات محفوظ: الوسيط في الخلفية والتقدم والرأس فوقه.
// ============================================================================

const VIDEO_BYTES = readFileSync(path.resolve(process.cwd(), 'tests/fixtures/flower.webm'));

const IMAGE_CASES = [
  { key: 'portrait-9x16', label: 'طولية 9:16', url: '/story-media-test/portrait-9x16.svg', width: 900, height: 1600 },
  { key: 'landscape-16x9', label: 'عرضية 16:9', url: '/story-media-test/landscape-16x9.svg', width: 1600, height: 900 },
  { key: 'square-1x1', label: 'مربعة 1:1', url: '/story-media-test/square-1x1.svg', width: 1000, height: 1000 },
];

const PENDING_MEDIA = 'https://supabase.test.invalid/storage/v1/object/public/media/pending-story.jpg';
const VIDEO_URL = '/story-media-test/video.webm';
const PHONE = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };

type Rect = { x: number; y: number; width: number; height: number };
type FitMode = 'contain' | 'cover';

type FitMeasurement = {
  mode: string;
  scale: number;
  contentRect: Rect;
  visibleRect: Rect;
  uncoveredWidth: number;
  uncoveredHeight: number;
  uncoveredArea: number;
  coverage: number;
  aspectRatio: number;
};

type Measurement = {
  viewport: { width: number; height: number };
  dialog: Rect | null;
  container: Rect;
  mediaBox: { width: number; height: number };
  mediaRect: Rect;
  natural: { width: number; height: number };
  objectFit: string;
  fit: FitMeasurement;
  transform: string;
  transformOrigin: string;
  position: string;
  mediaState: string | null;
  mediaTag: string;
  stageZ: number;
  ancestorTransforms: Array<{ tag: string; className: string; transform: string }>;
  progress: { found: boolean; z: number; afterMedia: boolean; visible: boolean } | null;
  header: { found: boolean; z: number; afterMedia: boolean; hasAvatar: boolean; hasOwnerName: boolean } | null;
};

function harnessUrl(params: Record<string, string>): string {
  return `/story-media-display-test.html?${new URLSearchParams(params).toString()}`;
}

async function openViewer(page: Page, params: Record<string, string>): Promise<void> {
  await page.goto(harnessUrl(params), { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('story-media-harness')).toBeAttached({ timeout: 15_000 });
  // لا تُقس قبل تطبيق أنماط التطبيق فعلاً (Tailwind + index.css)؛ وإلا فإن
  // حالة الانتظار السريعة قد تُقاس قبل وصول الأنماط في WebKit فيظهر هامش
  // body الافتراضي 8px ويضيق العرض 16px.
  await expect.poll(
    () => page.evaluate(() => {
      const root = document.getElementById('root');
      return getComputedStyle(document.body).marginTop === '0px'
        && Boolean(root)
        && getComputedStyle(root as HTMLElement).display === 'flex';
    }),
    { timeout: 15_000 },
  ).toBe(true);
}

async function installVideoRoute(page: Page): Promise<void> {
  await page.route('**/story-media-test/video.webm', async route => {
    const request = route.request();
    const range = request.headers().range ?? '';
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    const total = VIDEO_BYTES.byteLength;
    const start = match ? Number(match[1]) : 0;
    const parsedEnd = match && match[2] ? Number(match[2]) : total - 1;
    const end = Math.min(total - 1, Math.max(start, parsedEnd));
    const bytes = VIDEO_BYTES.subarray(start, end + 1);
    await route.fulfill({
      status: range ? 206 : 200,
      headers: {
        'content-type': 'video/webm',
        'accept-ranges': 'bytes',
        'content-length': String(bytes.byteLength),
        ...(range ? { 'content-range': `bytes ${start}-${end}/${total}` } : {}),
      },
      body: bytes,
    });
  });
}

function viewerMedia(page: Page) {
  return page.locator('[role="dialog"] [data-aani-media-state]');
}

function editorMedia(page: Page) {
  return page.locator('[data-story-media="true"]');
}

async function waitForReadyMedia(page: Page, mode: 'viewer' | 'editor'): Promise<void> {
  const media = mode === 'viewer' ? viewerMedia(page) : editorMedia(page);
  await expect(media).toHaveCount(1, { timeout: 15_000 });
  if (mode === 'viewer') {
    await expect(media).toHaveAttribute('data-aani-media-state', 'ready', { timeout: 15_000 });
  }
  const tag = await media.evaluate(element => element.tagName);
  if (tag === 'IMG') {
    await expect.poll(
      () => media.evaluate(element => (element as HTMLImageElement).naturalWidth),
      { timeout: 15_000 },
    ).toBeGreaterThan(0);
  } else {
    await expect.poll(
      () => media.evaluate(element => (element as HTMLVideoElement).readyState),
      { timeout: 15_000 },
    ).toBeGreaterThanOrEqual(1);
    await expect.poll(
      () => media.evaluate(element => (element as HTMLVideoElement).videoWidth),
      { timeout: 15_000 },
    ).toBeGreaterThan(0);
  }
}

async function measure(page: Page, mode: 'story' | 'highlight' | 'editor'): Promise<Measurement> {
  return page.evaluate(viewerMode => {
    const toRect = (rect: DOMRect): Rect => ({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    });
    const media = (viewerMode === 'editor'
      ? document.querySelector('[data-story-media="true"]')
      : document.querySelector('[role="dialog"] [data-aani-media-state]')) as HTMLElement | null;
    if (!media) throw new Error('media element not found');
    const dialog = viewerMode === 'editor'
      ? null
      : (media.closest('[role="dialog"]') as HTMLElement | null);
    const container = (media.parentElement as HTMLElement | null);
    if (!container) throw new Error('media container not found');
    const style = getComputedStyle(media);
    const natural = media.tagName === 'VIDEO'
      ? {
        width: (media as HTMLVideoElement).videoWidth,
        height: (media as HTMLVideoElement).videoHeight,
      }
      : {
        width: (media as HTMLImageElement).naturalWidth,
        height: (media as HTMLImageElement).naturalHeight,
      };
    const containerRect = container.getBoundingClientRect();
    const mediaRect = media.getBoundingClientRect();
    const fitNaturalWidth = natural.width > 0 ? natural.width : 1;
    const fitNaturalHeight = natural.height > 0 ? natural.height : 1;

    // المستطيل المرئي المتوقع من القياسات الفعلية (natural + الحاوية) ونمط
    // object-fit المحسوب فعلاً في المتصفح — لا قيم نظرية ثابتة.
    const containScale = Math.min(
      containerRect.width / fitNaturalWidth,
      containerRect.height / fitNaturalHeight,
    );
    const coverScale = Math.max(
      containerRect.width / fitNaturalWidth,
      containerRect.height / fitNaturalHeight,
    );
    const fitScale = style.objectFit === 'cover' ? coverScale : containScale;
    const contentWidth = fitNaturalWidth * fitScale;
    const contentHeight = fitNaturalHeight * fitScale;
    const contentX = containerRect.x + (containerRect.width - contentWidth) / 2;
    const contentY = containerRect.y + (containerRect.height - contentHeight) / 2;
    const visibleWidth = Math.min(contentWidth, containerRect.width);
    const visibleHeight = Math.min(contentHeight, containerRect.height);
    const visibleX = containerRect.x + (containerRect.width - visibleWidth) / 2;
    const visibleY = containerRect.y + (containerRect.height - visibleHeight) / 2;
    const fit = {
      mode: style.objectFit,
      scale: fitScale,
      contentRect: { x: contentX, y: contentY, width: contentWidth, height: contentHeight },
      visibleRect: { x: visibleX, y: visibleY, width: visibleWidth, height: visibleHeight },
      uncoveredWidth: Math.max(0, containerRect.width - contentWidth),
      uncoveredHeight: Math.max(0, containerRect.height - contentHeight),
      uncoveredArea: Math.max(
        0,
        containerRect.width * containerRect.height - visibleWidth * visibleHeight,
      ),
      coverage: (visibleWidth * visibleHeight) / (containerRect.width * containerRect.height),
      aspectRatio: contentWidth / contentHeight,
    };

    const parseZ = (value: string): number => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const ancestorTransforms: Array<{ tag: string; className: string; transform: string }> = [];
    let current: HTMLElement | null = media.parentElement;
    while (current && current !== document.documentElement) {
      const transform = getComputedStyle(current).transform;
      if (transform && transform !== 'none') {
        ancestorTransforms.push({
          tag: current.tagName,
          className: typeof current.className === 'string' ? current.className : '',
          transform,
        });
      }
      current = current.parentElement;
    }

    let progress: Measurement['progress'] = null;
    let header: Measurement['header'] = null;
    if (dialog) {
      let progressElement: HTMLElement | null = null;
      let headerElement: HTMLElement | null = null;
      if (viewerMode === 'story') {
        const inner = dialog.firstElementChild as HTMLElement | null;
        const stage = media.parentElement as HTMLElement;
        if (inner && stage.parentElement === inner) {
          progressElement = stage.nextElementSibling as HTMLElement | null;
          headerElement = progressElement?.nextElementSibling as HTMLElement | null;
          if (headerElement && !headerElement.querySelector('[aria-label="خيارات الستوري"]')) {
            headerElement = null;
          }
        }
      } else {
        const children = Array.from(dialog.children) as HTMLElement[];
        progressElement = children.find(child =>
          typeof child.className === 'string'
          && child.className.includes('z-30')
          && child.className.includes('gap-1'),
        ) ?? null;
        headerElement = children.find(child =>
          typeof child.className === 'string'
          && child.className.includes('z-40')
          && Boolean(child.querySelector('button[aria-label="إغلاق أبرز القصص"]')),
        ) ?? null;
      }
      const comesAfterMedia = (element: HTMLElement | null): boolean => Boolean(
        element
        && (media.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      );
      if (progressElement) {
        const rect = progressElement.getBoundingClientRect();
        progress = {
          found: true,
          z: parseZ(getComputedStyle(progressElement).zIndex),
          afterMedia: comesAfterMedia(progressElement),
          visible: rect.width > 0 && rect.height > 0 && getComputedStyle(progressElement).display !== 'none',
        };
      }
      if (headerElement) {
        header = {
          found: true,
          z: parseZ(getComputedStyle(headerElement).zIndex),
          afterMedia: comesAfterMedia(headerElement),
          hasAvatar: Boolean(headerElement.querySelector('span[aria-hidden="true"], img')),
          hasOwnerName: (headerElement.textContent ?? '').includes('صاحب القصة'),
        };
      }
    }

    const stageLike = (media.closest('.z-0') as HTMLElement | null) ?? media;
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      dialog: dialog ? toRect(dialog.getBoundingClientRect()) : null,
      container: toRect(containerRect),
      mediaBox: { width: media.offsetWidth, height: media.offsetHeight },
      mediaRect: toRect(mediaRect),
      natural,
      objectFit: style.objectFit,
      fit,
      transform: style.transform,
      transformOrigin: style.transformOrigin,
      position: style.position,
      mediaState: media.dataset.aaniMediaState ?? null,
      mediaTag: media.tagName,
      stageZ: parseZ(getComputedStyle(stageLike).zIndex),
      ancestorTransforms,
      progress,
      header,
    };
  }, mode);
}

async function measureTransform(page: Page, selector: string) {
  return page.evaluate(targetSelector => {
    const element = document.querySelector(targetSelector) as HTMLElement | null;
    if (!element) throw new Error(`element not found: ${targetSelector}`);
    const style = getComputedStyle(element);
    let matrix: { a: number; b: number; c: number; d: number; e: number; f: number } | null = null;
    if (style.transform && style.transform !== 'none') {
      const parsed = new DOMMatrix(style.transform);
      matrix = { a: parsed.a, b: parsed.b, c: parsed.c, d: parsed.d, e: parsed.e, f: parsed.f };
    }
    const ancestorTransforms: Array<{ tag: string; className: string; transform: string }> = [];
    let current: HTMLElement | null = element.parentElement;
    while (current && current !== document.documentElement) {
      const transform = getComputedStyle(current).transform;
      if (transform && transform !== 'none') {
        ancestorTransforms.push({
          tag: current.tagName,
          className: typeof current.className === 'string' ? current.className : '',
          transform,
        });
      }
      current = current.parentElement;
    }
    return {
      transform: style.transform,
      matrix,
      box: { width: element.offsetWidth, height: element.offsetHeight },
      viewport: { width: window.innerWidth, height: window.innerHeight },
      objectFit: style.objectFit,
      transformOrigin: style.transformOrigin,
      ancestorTransforms,
    };
  }, selector);
}

// يُبدّل object-fit مؤقتاً على عنصر الوسيط نفسه لقياس سلوك A (contain) ثم
// يُعيده فارغاً ليعود صنف المكوّن الحقيقي object-cover لسلوك B.
async function setMediaObjectFit(
  page: Page,
  mode: 'story' | 'highlight' | 'editor',
  fit: FitMode | null,
): Promise<void> {
  await page.evaluate(({ viewerMode, value }) => {
    const media = (viewerMode === 'editor'
      ? document.querySelector('[data-story-media="true"]')
      : document.querySelector('[role="dialog"] [data-aani-media-state]')) as HTMLElement | null;
    if (!media) throw new Error('media element not found');
    media.style.objectFit = value ?? '';
  }, { viewerMode: mode, value: fit });
}

function expectViewerContainer(measurement: Measurement, label: string): void {
  expect(measurement.dialog, `${label}: عارض القصة غير موجود`).not.toBeNull();
  expect(measurement.container.width, `${label}: عرض الحاوية لا يساوي عرض الشاشة`).toBeCloseTo(measurement.viewport.width, 0);
  expect(measurement.container.height, `${label}: ارتفاع الحاوية لا يساوي ارتفاع الشاشة`).toBeCloseTo(measurement.viewport.height, 0);
  expect(measurement.container.x, `${label}: الحاوية ليست في يسار الشاشة`).toBeCloseTo(0, 0);
  expect(measurement.container.y, `${label}: الحاوية ليست في أعلى الشاشة`).toBeCloseTo(0, 0);
  if (measurement.dialog) {
    expect(measurement.dialog.width, `${label}: العارض لا يملأ عرض الشاشة`).toBeCloseTo(measurement.viewport.width, 0);
    expect(measurement.dialog.height, `${label}: العارض لا يملأ ارتفاع الشاشة`).toBeCloseTo(measurement.viewport.height, 0);
  }
  expect(measurement.mediaBox.width, `${label}: صندوق الوسيط لا يساوي عرض الحاوية`).toBeCloseTo(measurement.container.width, 0);
  expect(measurement.mediaBox.height, `${label}: صندوق الوسيط لا يساوي ارتفاع الحاوية`).toBeCloseTo(measurement.container.height, 0);
  expect(measurement.position, `${label}: الوسيط ليس مثبتاً على صندوق الحاوية`).toBe('absolute');
}

function expectFitMatchesMode(
  measurement: Measurement,
  mode: FitMode,
  label: string,
): void {
  expect(measurement.objectFit, `${label}: getComputedStyle().objectFit ليس ${mode}`).toBe(mode);
  expect(measurement.fit.mode, `${label}: نمط الملاءمة المقروء من المتصفح ليس ${mode}`).toBe(mode);

  const { natural, container } = measurement;
  expect(natural.width, `${label}: العرض الطبيعي غير معروف`).toBeGreaterThan(0);
  expect(natural.height, `${label}: الارتفاع الطبيعي غير معروف`).toBeGreaterThan(0);

  const containScale = Math.min(
    container.width / natural.width,
    container.height / natural.height,
  );
  const coverScale = Math.max(
    container.width / natural.width,
    container.height / natural.height,
  );
  const expectedScale = mode === 'cover' ? coverScale : containScale;
  const expectedWidth = natural.width * expectedScale;
  const expectedHeight = natural.height * expectedScale;

  expect(measurement.fit.scale, `${label}: معامل الملاءمة المحسوب من المتصفح`).toBeCloseTo(expectedScale, 5);
  expect(measurement.fit.contentRect.width, `${label}: عرض المحتوى المرسوم`).toBeCloseTo(expectedWidth, 2);
  expect(measurement.fit.contentRect.height, `${label}: ارتفاع المحتوى المرسوم`).toBeCloseTo(expectedHeight, 2);

  // نسبة الأبعاد الأصلية محفوظة (لا تشويه).
  expect(expectedWidth / expectedHeight, `${label}: نسبة العرض إلى الارتفاع تغيّرت`).toBeCloseTo(
    natural.width / natural.height,
    4,
  );
  expect(measurement.fit.aspectRatio, `${label}: نسبة المحتوى المرسوم تغيّرت`).toBeCloseTo(
    natural.width / natural.height,
    4,
  );

  // المحتوى المرسوم متمركز في الحاوية.
  expect(measurement.fit.contentRect.x + expectedWidth / 2, `${label}: المحتوى غير متمركز أفقياً`)
    .toBeCloseTo(container.x + container.width / 2, 1);
  expect(measurement.fit.contentRect.y + expectedHeight / 2, `${label}: المحتوى غير متمركز رأسياً`)
    .toBeCloseTo(container.y + container.height / 2, 1);

  if (mode === 'cover') {
    // يملأ الحاوية كاملة: أحد البعدين يساوي الحاوية والآخر لا يقل عنها.
    expect(expectedWidth, `${label}: العرض لا يملأ الحاوية`).toBeGreaterThanOrEqual(container.width - 0.5);
    expect(expectedHeight, `${label}: الارتفاع لا يملأ الحاوية`).toBeGreaterThanOrEqual(container.height - 0.5);
    expect(
      Math.min(expectedWidth / container.width, expectedHeight / container.height),
      `${label}: cover لا يملأ أحد البعدين تماماً`,
    ).toBeCloseTo(1, 3);
    expect(measurement.fit.visibleRect.x, `${label}: المستطيل المرئي لا يبدأ من يسار الحاوية`).toBeCloseTo(container.x, 1);
    expect(measurement.fit.visibleRect.y, `${label}: المستطيل المرئي لا يبدأ من أعلى الحاوية`).toBeCloseTo(container.y, 1);
    expect(measurement.fit.visibleRect.width, `${label}: المستطيل المرئي لا يملأ العرض`).toBeCloseTo(container.width, 1);
    expect(measurement.fit.visibleRect.height, `${label}: المستطيل المرئي لا يملأ الارتفاع`).toBeCloseTo(container.height, 1);
    expect(measurement.fit.coverage, `${label}: تغطية cover لا تساوي 100%`).toBeCloseTo(1, 4);
    expect(measurement.fit.uncoveredArea, `${label}: بقي فراغ في cover`).toBeCloseTo(0, 1);
  } else {
    // contain: أكبر مستطيل كامل داخل الحاوية مع بقاء فراغ على المحور الناقص.
    expect(expectedWidth, `${label}: العرض المرئي المحسوب يتجاوز الحاوية`).toBeLessThanOrEqual(container.width + 0.5);
    expect(expectedHeight, `${label}: الارتفاع المرئي المحسوب يتجاوز الحاوية`).toBeLessThanOrEqual(container.height + 0.5);
    expect(
      Math.max(expectedWidth / container.width, expectedHeight / container.height),
      `${label}: contain لا يلامس أحد البعدين`,
    ).toBeCloseTo(1, 3);
    expect(measurement.fit.visibleRect.width, `${label}: عرض المستطيل المرئي في contain`).toBeCloseTo(expectedWidth, 2);
    expect(measurement.fit.visibleRect.height, `${label}: ارتفاع المستطيل المرئي في contain`).toBeCloseTo(expectedHeight, 2);
    expect(measurement.fit.coverage, `${label}: تغطية contain تجاوزت الحاوية`).toBeLessThanOrEqual(1 + 1e-6);
    const expectedUncoveredWidth = Math.max(0, container.width - expectedWidth);
    const expectedUncoveredHeight = Math.max(0, container.height - expectedHeight);
    const expectedUncoveredArea = Math.max(
      0,
      container.width * container.height - measurement.fit.visibleRect.width * measurement.fit.visibleRect.height,
    );
    expect(measurement.fit.uncoveredWidth, `${label}: الفراغ الأفقي في contain`).toBeCloseTo(expectedUncoveredWidth, 2);
    expect(measurement.fit.uncoveredHeight, `${label}: الفراغ الرأسي في contain`).toBeCloseTo(expectedUncoveredHeight, 2);
    expect(measurement.fit.uncoveredArea, `${label}: المساحة الفارغة في contain`).toBeCloseTo(expectedUncoveredArea, 2);
    expect(
      expectedUncoveredWidth > 0.5 || expectedUncoveredHeight > 0.5,
      `${label}: لا يوجد فراغ متوقع في contain`,
    ).toBe(true);
  }
}

function isOnAllSidesEqual(a: Measurement, b: Measurement): boolean {
  return Math.abs(a.container.width - b.container.width) < 0.5
    && Math.abs(a.container.height - b.container.height) < 0.5
    && Math.abs(a.mediaBox.width - b.mediaBox.width) < 0.5
    && Math.abs(a.mediaBox.height - b.mediaBox.height) < 0.5
    && a.natural.width === b.natural.width
    && a.natural.height === b.natural.height;
}

async function expectAbaComparison(
  page: Page,
  mode: 'story' | 'highlight',
  label: string,
  testInfo: TestInfo,
  expectedNatural?: { width: number; height: number },
): Promise<void> {
  // B: سلوك المكوّن الحقيقي (object-cover من الصنف).
  const coverBefore = await measure(page, mode);
  if (expectedNatural) {
    expect(coverBefore.natural.width, `${label}: العرض الطبيعي للـfixture تغيّر`).toBe(expectedNatural.width);
    expect(coverBefore.natural.height, `${label}: الارتفاع الطبيعي للـfixture تغيّر`).toBe(expectedNatural.height);
  }
  expectViewerContainer(coverBefore, `${label} B (cover)`);
  expectFitMatchesMode(coverBefore, 'cover', `${label} B (cover)`);
  expect(coverBefore.transform, `${label}: تحويل افتراضي غير متوقع`).toBe('none');
  expect(coverBefore.ancestorTransforms, `${label}: تحويل إضافي على عنصر أب`).toEqual([]);

  // A: السلوك السابق object-contain على العنصر نفسه والأبعاد نفسها.
  await setMediaObjectFit(page, mode, 'contain');
  const contain = await measure(page, mode);
  expect(contain.objectFit, `${label}: فشل ضبط A على contain`).toBe('contain');
  expectViewerContainer(contain, `${label} A (contain)`);
  expectFitMatchesMode(contain, 'contain', `${label} A (contain)`);
  expect(contain.transform, `${label}: تحويل افتراضي غير متوقع في A`).toBe('none');
  expect(contain.ancestorTransforms, `${label}: تحويل إضافي على عنصر أب في A`).toEqual([]);
  expect(isOnAllSidesEqual(contain, coverBefore), `${label}: A وB ليسا على العنصر والأبعاد نفسها`).toBe(true);

  // إعادة الصنف الأصلي والتحقق أن B الحقيقي عاد كما كان.
  await setMediaObjectFit(page, mode, null);
  const coverAfter = await measure(page, mode);
  expect(coverAfter.objectFit, `${label}: لم يعد cover بعد إزالة ضبط A`).toBe('cover');
  expectViewerContainer(coverAfter, `${label} B (cover restored)`);
  expectFitMatchesMode(coverAfter, 'cover', `${label} B (cover restored)`);
  expect(isOnAllSidesEqual(coverAfter, coverBefore), `${label}: قياس B تغيّر بعد إزالة ضبط A`).toBe(true);

  console.log(
    `[story-media A/B] ${testInfo.project.name} | ${label} | natural=${coverBefore.natural.width}x${coverBefore.natural.height}`
    + ` | container=${coverBefore.container.width.toFixed(2)}x${coverBefore.container.height.toFixed(2)}`
    + ` | A contain: visible=${contain.fit.visibleRect.width.toFixed(2)}x${contain.fit.visibleRect.height.toFixed(2)}`
    + ` empty=${contain.fit.uncoveredWidth.toFixed(2)}x${contain.fit.uncoveredHeight.toFixed(2)}`
    + ` (${(contain.fit.uncoveredArea).toFixed(1)}px², coverage=${(contain.fit.coverage * 100).toFixed(2)}%)`
    + ` | B cover: rendered=${coverBefore.fit.contentRect.width.toFixed(2)}x${coverBefore.fit.contentRect.height.toFixed(2)}`
    + ` visible=${coverBefore.fit.visibleRect.width.toFixed(2)}x${coverBefore.fit.visibleRect.height.toFixed(2)}`
    + ` coverage=${(coverBefore.fit.coverage * 100).toFixed(2)}%`,
  );
}

async function expectAbaInBothOrientations(
  page: Page,
  mode: 'story' | 'highlight',
  label: string,
  testInfo: TestInfo,
  expectedNatural?: { width: number; height: number },
): Promise<void> {
  await expectAbaComparison(page, mode, `${label} طولي`, testInfo, expectedNatural);

  await page.setViewportSize(LANDSCAPE);
  await expect.poll(async () => (await measure(page, mode)).container.width)
    .toBeCloseTo(LANDSCAPE.width, 0);
  await expectAbaComparison(page, mode, `${label} عرضي`, testInfo, expectedNatural);

  await page.setViewportSize(PHONE);
  await expect.poll(async () => (await measure(page, mode)).container.width)
    .toBeCloseTo(PHONE.width, 0);
}

async function expectLayersAboveMedia(measurement: Measurement, label: string): Promise<void> {
  expect(measurement.progress?.found, `${label}: شريط التقدم غير موجود`).toBe(true);
  expect(measurement.header?.found, `${label}: رأس صاحب القصة غير موجود`).toBe(true);
  expect(measurement.progress?.visible, `${label}: شريط التقدم غير مرئي`).toBe(true);
  expect(measurement.progress!.z, `${label}: شريط التقدم ليس فوق الوسيط`).toBeGreaterThan(measurement.stageZ);
  expect(measurement.header!.z, `${label}: الرأس ليس فوق الوسيط`).toBeGreaterThan(measurement.stageZ);
  expect(measurement.header!.hasAvatar, `${label}: صورة صاحب القصة غير موجودة في الرأس`).toBe(true);
  expect(measurement.header!.hasOwnerName, `${label}: اسم صاحب القصة غير موجود في الرأس`).toBe(true);
}

test.describe('عرض وسائط الستوري وأبرز القصص مطابق لمعاينة المحرر', () => {
  for (const imageCase of IMAGE_CASES) {
    for (const viewerMode of ['story', 'highlight'] as const) {
      const viewerLabel = viewerMode === 'story' ? 'عارض الستوري' : 'عارض أبرز القصص';
      test(`${viewerLabel}: صورة ${imageCase.label} — A/B contain ثم cover في الطولي والعرضي`, async ({ page }, testInfo) => {
        await openViewer(page, { viewer: viewerMode, media: imageCase.url });
        await waitForReadyMedia(page, 'viewer');
        await expectAbaInBothOrientations(
          page,
          viewerMode,
          `${viewerLabel} ${imageCase.label}`,
          testInfo,
          { width: imageCase.width, height: imageCase.height },
        );
      });
    }
  }

  test('فيديو 16:9 في الستوري وأبرز القصص — A/B contain ثم cover في الطولي والعرضي', async ({ page }, testInfo) => {
    await installVideoRoute(page);

    await openViewer(page, { viewer: 'story', media: VIDEO_URL, type: 'video' });
    await waitForReadyMedia(page, 'viewer');
    const storyVideo = await measure(page, 'story');
    expect(storyVideo.mediaTag, 'وسيط الستوري ليس فيديو').toBe('VIDEO');
    await expectAbaInBothOrientations(page, 'story', 'فيديو الستوري 16:9', testInfo);

    await openViewer(page, { viewer: 'highlight', media: VIDEO_URL, type: 'video' });
    await waitForReadyMedia(page, 'viewer');
    const highlightVideo = await measure(page, 'highlight');
    expect(highlightVideo.mediaTag, 'وسيط أبرز القصص ليس فيديو').toBe('VIDEO');
    await expectAbaInBothOrientations(page, 'highlight', 'فيديو أبرز القصص 16:9', testInfo);
  });

  test('التحويلات: لا تصغير افتراضي، والمحفوظ يطبَّق مرة واحدة ومطابق لمعاينة المحرر', async ({ page }) => {
    // افتراضياً: لا media-transform ⇒ transform: none في العارض وبلا تصغير في المعاينة.
    await openViewer(page, { viewer: 'story', media: imageCaseUrl('portrait-9x16'), transform: '0' });
    await waitForReadyMedia(page, 'viewer');
    const defaultViewer = await measureTransform(page, '[role="dialog"] [data-aani-media-state]');
    expect(defaultViewer.transform, 'العارض يطبّق تحويلاً افتراضياً بلا media-transform').toBe('none');
    expect(defaultViewer.objectFit, 'العارض الافتراضي ليس cover').toBe('cover');
    const defaultViewerMeasurement = await measure(page, 'story');
    expectViewerContainer(defaultViewerMeasurement, 'التحويل الافتراضي');
    expectFitMatchesMode(defaultViewerMeasurement, 'cover', 'التحويل الافتراضي');

    await openViewer(page, { viewer: 'editor', media: imageCaseUrl('portrait-9x16'), transform: '0' });
    await waitForReadyMedia(page, 'editor');
    const defaultPreview = await measureTransform(page, '[data-story-media="true"]');
    expect(defaultPreview.objectFit, 'المعاينة الافتراضية ليست cover').toBe('cover');
    expect(defaultPreview.matrix, 'المعاينة الافتراضية ليست هوية بلا تصغير').not.toBeNull();
    expect(defaultPreview.matrix!.a).toBeCloseTo(1, 4);
    expect(defaultPreview.matrix!.b).toBeCloseTo(0, 4);
    expect(defaultPreview.matrix!.c).toBeCloseTo(0, 4);
    expect(defaultPreview.matrix!.d).toBeCloseTo(1, 4);
    expect(defaultPreview.matrix!.e).toBeCloseTo(0, 2);
    expect(defaultPreview.matrix!.f).toBeCloseTo(0, 2);

    // تحويل محفوظ من المستخدم: x=10%, y=-5%, scale=1.25, rotate=15°.
    await openViewer(page, { viewer: 'editor', media: imageCaseUrl('landscape-16x9'), transform: '1' });
    await waitForReadyMedia(page, 'editor');
    const preview = await measureTransform(page, '[data-story-media="true"]');
    expect(preview.objectFit, 'معاينة المحرر ليست cover').toBe('cover');
    expect(preview.matrix, 'معاينة المحرر لا تطبّق التحويل المحفوظ').not.toBeNull();

    await openViewer(page, { viewer: 'story', media: imageCaseUrl('landscape-16x9'), transform: '1' });
    await waitForReadyMedia(page, 'viewer');
    const viewer = await measureTransform(page, '[role="dialog"] [data-aani-media-state]');
    expect(viewer.matrix, 'العارض لا يطبّق التحويل المحفوظ').not.toBeNull();
    expect(viewer.objectFit, 'الوسيط في العارض ليس cover').toBe('cover');
    const [rawOriginX, rawOriginY] = viewer.transformOrigin.split(/\s+/);
    const originX = rawOriginX?.endsWith('%')
      ? (Number.parseFloat(rawOriginX) / 100) * viewer.box.width
      : Number.parseFloat(rawOriginX ?? '');
    const originY = rawOriginY?.endsWith('%')
      ? (Number.parseFloat(rawOriginY) / 100) * viewer.box.height
      : Number.parseFloat(rawOriginY ?? '');
    expect(Number.isFinite(originX) && Number.isFinite(originY), `نقطة أصل التحويل غير مقروءة: ${viewer.transformOrigin}`).toBe(true);
    expect(originX, 'نقطة أصل التحويل ليست منتصف صندوق الوسيط أفقياً').toBeCloseTo(viewer.box.width / 2, 0);
    expect(originY, 'نقطة أصل التحويل ليست منتصف صندوق الوسيط رأسياً').toBeCloseTo(viewer.box.height / 2, 0);

    // تطابق المعاينة والنشر: نفس المصفوفة بالضبط.
    for (const key of ['a', 'b', 'c', 'd', 'e', 'f'] as const) {
      expect(viewer.matrix![key], `مصفوفة التحويل تختلف عن المعاينة في ${key}`).toBeCloseTo(preview.matrix![key], 3);
    }

    // تطبيق مرة واحدة: scale = 1.25 (وليس 1.5625) ودوران 15° وإزاحة 10%/-5%.
    const scale = Math.hypot(viewer.matrix!.a, viewer.matrix!.b);
    const rotation = Math.atan2(viewer.matrix!.b, viewer.matrix!.a) * 180 / Math.PI;
    expect(scale, 'التحويل طُبّق أكثر من مرة أو تغيّرت قيمته').toBeCloseTo(1.25, 3);
    expect(scale, 'التحويل صغّر الوسيط بدل تكبيره').toBeGreaterThan(1);
    expect(scale, 'scale طُبّق مرتين').not.toBeCloseTo(1.25 * 1.25, 2);
    expect(rotation, 'زاوية التحويل المحفوظة تغيّرت').toBeCloseTo(15, 2);
    expect(viewer.matrix!.e, 'إزاحة x لا تطابق 10% من صندوق الوسيط').toBeCloseTo(0.1 * viewer.box.width, 1);
    expect(viewer.matrix!.f, 'إزاحة y لا تطابق -5% من صندوق الوسيط').toBeCloseTo(-0.05 * viewer.box.height, 1);
    expect(viewer.box.width, 'صندوق الوسيط في العارض لا يملأ عرض الحاوية').toBeCloseTo(viewer.viewport.width, 0);
    expect(viewer.box.height, 'صندوق الوسيط في العارض لا يملأ ارتفاع الحاوية').toBeCloseTo(viewer.viewport.height, 0);
    expect(viewer.ancestorTransforms, 'يوجد تحويل على سلف يضاعف تحويل الوسيط').toEqual([]);
  });

  test('حالة انتظار SignedImage لا تغيّر أبعاد صندوق العرض في الستوري وأبرز القصص', async ({ page }) => {
    await openViewer(page, { viewer: 'story', media: PENDING_MEDIA, pending: '1' });
    const storyPending = page.locator('[role="dialog"] [data-aani-media-state="pending"]');
    await expect(storyPending).toHaveCount(1, { timeout: 15_000 });
    const storyMeasurement = await measure(page, 'story');
    expect(storyMeasurement.mediaState, 'الوسيط لم يبقَ في حالة الانتظار').toBe('pending');
    expect(storyMeasurement.container.width, 'حاوية الانتظار لا تساوي عرض الشاشة').toBeCloseTo(PHONE.width, 0);
    expect(storyMeasurement.container.height, 'حاوية الانتظار لا تساوي ارتفاع الشاشة').toBeCloseTo(PHONE.height, 0);
    expect(storyMeasurement.mediaBox.width, 'انتظار الصورة غيّر عرض صندوق العرض').toBeCloseTo(storyMeasurement.container.width, 0);
    expect(storyMeasurement.mediaBox.height, 'انتظار الصورة غيّر ارتفاع صندوق العرض').toBeCloseTo(storyMeasurement.container.height, 0);
    expect(storyMeasurement.objectFit, 'بديل الانتظار لا يحفظ object-fit cover').toBe('cover');
    expect(storyMeasurement.position, 'بديل الانتظار لا يملأ صندوق الحاوية').toBe('absolute');

    await openViewer(page, { viewer: 'highlight', media: PENDING_MEDIA, pending: '1' });
    const highlightPending = page.locator('[role="dialog"] [data-aani-media-state="pending"]');
    await expect(highlightPending).toHaveCount(1, { timeout: 15_000 });
    const highlightMeasurement = await measure(page, 'highlight');
    expect(highlightMeasurement.mediaState, 'وسيط أبرز القصص لم يبقَ في حالة الانتظار').toBe('pending');
    expect(highlightMeasurement.container.width, 'حاوية الانتظار في أبرز القصص لا تساوي عرض الشاشة').toBeCloseTo(PHONE.width, 0);
    expect(highlightMeasurement.container.height, 'حاوية الانتظار في أبرز القصص لا تساوي ارتفاع الشاشة').toBeCloseTo(PHONE.height, 0);
    expect(highlightMeasurement.mediaBox.width, 'انتظار الصورة غيّر عرض صندوق أبرز القصص').toBeCloseTo(highlightMeasurement.container.width, 0);
    expect(highlightMeasurement.mediaBox.height, 'انتظار الصورة غيّر ارتفاع صندوق أبرز القصص').toBeCloseTo(highlightMeasurement.container.height, 0);
    expect(highlightMeasurement.objectFit, 'بديل الانتظار في أبرز القصص ليس cover').toBe('cover');
    expect(highlightMeasurement.position, 'بديل الانتظار في أبرز القصص لا يملأ الحاوية').toBe('absolute');
  });

  test('شريط التقدم واسم صاحب القصة وصورته فوق الوسيط في العارضين', async ({ page }) => {
    await openViewer(page, { viewer: 'story', media: imageCaseUrl('portrait-9x16') });
    await waitForReadyMedia(page, 'viewer');
    const story = await measure(page, 'story');
    await expectLayersAboveMedia(story, 'عارض الستوري');
    expect(story.progress!.afterMedia, 'شريط التقدم يجب أن يُرسم بعد الوسيط').toBe(true);
    expect(story.header!.afterMedia, 'رأس الستوري يجب أن يُرسم بعد الوسيط').toBe(true);

    await openViewer(page, { viewer: 'highlight', media: imageCaseUrl('portrait-9x16') });
    await waitForReadyMedia(page, 'viewer');
    const highlight = await measure(page, 'highlight');
    await expectLayersAboveMedia(highlight, 'عارض أبرز القصص');
    expect(highlight.header!.afterMedia, 'رأس أبرز القصص يجب أن يُرسم بعد الوسيط').toBe(true);
  });

  test('رأس الستوري: صورة 40×40، الاسم واسم المستخدم في عمود، التاريخ بجانب النقاط، والأزرار في منتصف الصورة', async ({ page }) => {
    await openViewer(page, { viewer: 'story', media: imageCaseUrl('portrait-9x16') });
    await waitForReadyMedia(page, 'viewer');

    const layout = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>('.story-viewer-header');
      if (!header) throw new Error('story header missing');
      const avatar = header.querySelector<HTMLElement>('.story-header-avatar');
      const avatarChild = avatar?.firstElementChild as HTMLElement | null;
      const identity = header.querySelector<HTMLElement>('.story-header-identity');
      const name = identity?.querySelector<HTMLElement>('.user-identity-name');
      const username = identity?.querySelector<HTMLElement>('.user-identity-username');
      const actions = header.querySelector<HTMLElement>('.story-viewer-header-actions');
      const date = actions?.querySelector<HTMLElement>('span');
      const menu = actions?.querySelector<HTMLElement>('[data-story-viewer-menu-toggle="true"]');
      const close = actions?.querySelector<HTMLElement>('[aria-label="إغلاق الستوري"]');
      if (!avatar || !avatarChild || !identity || !name || !username || !actions || !date || !menu || !close) {
        throw new Error('story header layout elements missing');
      }
      const rect = (element: HTMLElement) => {
        const box = element.getBoundingClientRect();
        return {
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
          width: box.width,
          height: box.height,
          centerY: box.top + box.height / 2,
        };
      };
      const identityStyle = getComputedStyle(identity);
      return {
        avatar: rect(avatar),
        avatarChild: rect(avatarChild),
        identity: rect(identity),
        identityDirection: identityStyle.flexDirection,
        identityOverflow: identityStyle.overflow,
        nameText: (name.textContent ?? '').trim(),
        usernameText: (username.textContent ?? '').trim(),
        usernameVisible: getComputedStyle(username).display !== 'none' && username.getBoundingClientRect().height > 0,
        date: rect(date),
        dateText: (date.textContent ?? '').trim(),
        menu: rect(menu),
        close: rect(close),
        headerMinHeight: getComputedStyle(header).minHeight,
      };
    });

    // صورة صاحب الستوري العادية 40×40.
    expect(layout.avatar.width).toBe(40);
    expect(layout.avatar.height).toBe(40);
    expect(layout.avatarChild.width).toBe(40);
    expect(layout.avatarChild.height).toBe(40);

    // الاسم واسم المستخدم في عمود واحد بجانب الصورة.
    expect(layout.identityDirection).toBe('column');
    expect(layout.identityOverflow).toBe('visible');
    expect(layout.nameText).toContain('صاحب القصة');
    expect(layout.usernameText).toContain('story_owner');
    expect(layout.usernameVisible).toBe(true);
    // في اتجاه RTL الصورة على يمين معلومات الاسم.
    expect(layout.identity.right).toBeLessThanOrEqual(layout.avatar.left + 1);
    expect(layout.avatar.left - layout.identity.right).toBeLessThanOrEqual(24);

    // التاريخ بجانب زر النقاط الثلاث في الصف نفسه.
    expect(layout.dateText.length).toBeGreaterThan(0);
    expect(Math.abs(layout.date.centerY - layout.menu.centerY)).toBeLessThanOrEqual(1);
    expect(layout.date.left).toBeGreaterThanOrEqual(layout.menu.right - 1);
    expect(layout.date.left - layout.menu.right).toBeLessThanOrEqual(24);

    // زرا النقاط والإغلاق 32×32 وفي منتصف ارتفاع صورة الملف الشخصي.
    expect(layout.menu.width).toBe(32);
    expect(layout.menu.height).toBe(32);
    expect(layout.close.width).toBe(32);
    expect(layout.close.height).toBe(32);
    expect(Math.abs(layout.menu.centerY - layout.avatar.centerY)).toBeLessThanOrEqual(1);
    expect(Math.abs(layout.close.centerY - layout.avatar.centerY)).toBeLessThanOrEqual(1);
    expect(Number.parseFloat(layout.headerMinHeight)).toBeGreaterThanOrEqual(48);
  });

  test('إعادة مشاركة الستوري: الصورة المصغّرة واسم صاحب القصة الأصلية كما هما', async ({ page }) => {
    await openViewer(page, { viewer: 'story', media: imageCaseUrl('portrait-9x16'), reshare: '1' });
    await waitForReadyMedia(page, 'viewer');

    const reshare = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>('.story-viewer-header');
      if (!header) throw new Error('story header missing');
      const mainBox = header.querySelector<HTMLElement>('div[style*="position: relative"]');
      const miniBox = mainBox?.querySelector<HTMLElement>('span[style*="position: absolute"]');
      const miniLink = header.querySelector<HTMLElement>('a[title="صاحب القصة الأصلية"]');
      const normalAvatarWrapper = header.querySelector<HTMLElement>('.story-header-avatar');
      if (!mainBox || !miniBox || !miniLink) throw new Error('reshare header elements missing');
      const mainRect = mainBox.getBoundingClientRect();
      const miniRect = miniBox.getBoundingClientRect();
      return {
        mainWidth: mainRect.width,
        mainHeight: mainRect.height,
        miniWidth: miniRect.width,
        miniHeight: miniRect.height,
        miniRatio: miniRect.width / mainRect.width,
        hasMiniLink: Boolean(miniLink),
        hasNormalAvatarWrapper: Boolean(normalAvatarWrapper),
        headerText: header.innerText,
        identityText: (header.querySelector('.story-header-identity')?.textContent ?? '').trim(),
      };
    });

    expect(reshare.mainWidth).toBe(44);
    expect(reshare.mainHeight).toBe(44);
    expect(reshare.miniRatio).toBeCloseTo(0.42, 2);
    expect(reshare.miniWidth).toBeCloseTo(44 * 0.42, 1);
    expect(reshare.miniHeight).toBeCloseTo(44 * 0.42, 1);
    expect(reshare.hasMiniLink).toBe(true);
    expect(reshare.hasNormalAvatarWrapper).toBe(false);
    expect(reshare.headerText).toContain('@original_owner');
    expect(reshare.identityText).toContain('صاحب القصة');
  });

  test('اسم صاحب القصة الأصلية يبقى أسفل صف معلومات الناشر لا بجانبه', async ({ page }) => {
    await openViewer(page, { viewer: 'story', media: imageCaseUrl('portrait-9x16'), reshare: '1' });
    await waitForReadyMedia(page, 'viewer');

    const placement = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>('.story-viewer-header');
      if (!header) throw new Error('story header missing');
      const avatar = header.querySelector<HTMLElement>('div[style*="position: relative"]');
      const identity = header.querySelector<HTMLElement>('.story-header-identity');
      const chip = Array.from(header.querySelectorAll<HTMLElement>('div[dir="ltr"]'))
        .find(element => (element.textContent ?? '').trim().startsWith('@'));
      if (!avatar || !identity || !chip) throw new Error('reshare identity elements missing');
      const avatarRect = avatar.getBoundingClientRect();
      const identityRect = identity.getBoundingClientRect();
      const chipRect = chip.getBoundingClientRect();
      return {
        avatarBottom: avatarRect.bottom,
        identityBottom: identityRect.bottom,
        chipTop: chipRect.top,
        chipRight: chipRect.right,
        chipText: (chip.textContent ?? '').trim(),
      };
    });

    expect(placement.chipText).toContain('@original_owner');
    // الشريحة أسفل صف الصورة والهوية، لا في صف أفقي مجاور لهما.
    expect(placement.chipTop).toBeGreaterThanOrEqual(placement.avatarBottom - 1);
    expect(placement.chipTop).toBeGreaterThanOrEqual(placement.identityBottom - 1);
  });

  test('إعادة المشاركة: مركز التاريخ والأزرار عمودياً يطابق مركز الصورة الرئيسية', async ({ page }) => {
    await openViewer(page, { viewer: 'story', media: imageCaseUrl('portrait-9x16'), reshare: '1' });
    await waitForReadyMedia(page, 'viewer');

    const alignment = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>('.story-viewer-header');
      if (!header) throw new Error('story header missing');
      const avatar = header.querySelector<HTMLElement>('div[style*="position: relative"]');
      const actions = header.querySelector<HTMLElement>('.story-viewer-header-actions');
      if (!avatar || !actions) throw new Error('reshare alignment elements missing');
      const avatarRect = avatar.getBoundingClientRect();
      const actionsRect = actions.getBoundingClientRect();
      return {
        avatarCenterY: avatarRect.top + avatarRect.height / 2,
        actionsCenterY: actionsRect.top + actionsRect.height / 2,
      };
    });

    expect(Math.abs(alignment.actionsCenterY - alignment.avatarCenterY)).toBeLessThanOrEqual(1);
  });
});

function imageCaseUrl(key: string): string {
  const found = IMAGE_CASES.find(item => item.key === key);
  if (!found) throw new Error(`unknown image fixture: ${key}`);
  return found.url;
}
