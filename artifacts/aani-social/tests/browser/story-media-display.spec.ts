import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

// ============================================================================
// إثبات عرض وسائط الستوري وأبرز القصص في المتصفح الحقيقي (Chromium + WebKit).
//
// يركّب المكوّنات الحقيقية (StoryViewer وProfileHighlightViewer و
// StoryCreationEditor) مع SignedImage/SignedVideo الحقيقيين وTailwind الحقيقي
// وصور محلية fixture — بلا شبكة ولا ImageKit ولا Supabase.
//
// لكل صورة (9:16 طولية، 16:9 عرضية، 1:1 مربعة) وفي كلٍّ من العارض العادي
// وأبرز القصص، يتحقق من:
//   - الحاوية تساوي مساحة العارض المتاحة (viewport) في الوضعين الطولي والعرضي.
//   - صندوق عنصر الوسيط يساوي صندوق الحاوية تماماً.
//   - object-fit = contain، ونسبة الأبعاد الأصلية محفوظة.
//   - المحتوى المرئي = أكبر مستطيل ممكن داخل الحاوية وفق النسبة الأصلية،
//     لا أصغر منه ولا يتجاوز الحاوية، بلا قص ولا تشويه.
//   - التحويل الافتراضي none (بلا تصغير)، والمحفوظ يطبَّق مرة واحدة ومطابق
//     تماماً لمصفوفة تحويل معاينة المحرر قبل النشر.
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

type Measurement = {
  viewport: { width: number; height: number };
  dialog: Rect | null;
  container: Rect;
  mediaBox: { width: number; height: number };
  mediaRect: Rect;
  natural: { width: number; height: number };
  objectFit: string;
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
      container: toRect(container.getBoundingClientRect()),
      mediaBox: { width: media.offsetWidth, height: media.offsetHeight },
      mediaRect: toRect(media.getBoundingClientRect()),
      natural,
      objectFit: style.objectFit,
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

function expectContainerAndMaxContainFit(
  measurement: Measurement,
  expectedNatural: { width: number; height: number },
  label: string,
): void {
  expect(measurement.dialog, `${label}: عارض القصة غير موجود`).not.toBeNull();
  expect(measurement.container.width, `${label}: عرض الحاوية لا يساوي عرض الشاشة`).toBeCloseTo(measurement.viewport.width, 0);
  expect(measurement.container.height, `${label}: ارتفاع الحاوية لا يساوي ارتفاع الشاشة`).toBeCloseTo(measurement.viewport.height, 0);
  expect(measurement.container.x, `${label}: الحاوية ليست في أعلى الشاشة`).toBeCloseTo(0, 0);
  expect(measurement.container.y, `${label}: الحاوية ليست في يسار الشاشة`).toBeCloseTo(0, 0);
  if (measurement.dialog) {
    expect(measurement.dialog.width, `${label}: العارض لا يملأ عرض الشاشة`).toBeCloseTo(measurement.viewport.width, 0);
    expect(measurement.dialog.height, `${label}: العارض لا يملأ ارتفاع الشاشة`).toBeCloseTo(measurement.viewport.height, 0);
  }

  expect(measurement.mediaBox.width, `${label}: صندوق الوسيط لا يملأ عرض الحاوية`).toBeCloseTo(measurement.container.width, 0);
  expect(measurement.mediaBox.height, `${label}: صندوق الوسيط لا يملأ ارتفاع الحاوية`).toBeCloseTo(measurement.container.height, 0);
  expect(measurement.position, `${label}: الوسيط ليس مثبتاً على صندوق الحاوية`).toBe('absolute');
  expect(measurement.objectFit, `${label}: object-fit ليس contain`).toBe('contain');

  expect(measurement.natural.width, `${label}: العرض الطبيعي تغيّر`).toBe(expectedNatural.width);
  expect(measurement.natural.height, `${label}: الارتفاع الطبيعي تغيّر`).toBe(expectedNatural.height);

  const fitScale = Math.min(
    measurement.container.width / expectedNatural.width,
    measurement.container.height / expectedNatural.height,
  );
  const expectedWidth = expectedNatural.width * fitScale;
  const expectedHeight = expectedNatural.height * fitScale;

  // أكبر مستطيل ممكن: أحد البعدين يملأ الحاوية كاملة والآخر لا يتجاوزها.
  expect(Math.max(expectedWidth / measurement.container.width, expectedHeight / measurement.container.height))
    .toBeCloseTo(1, 3);
  expect(expectedWidth, `${label}: العرض المرئي المحسوب يتجاوز الحاوية`).toBeLessThanOrEqual(measurement.container.width + 0.5);
  expect(expectedHeight, `${label}: الارتفاع المرئي المحسوب يتجاوز الحاوية`).toBeLessThanOrEqual(measurement.container.height + 0.5);
  expect(Math.min(expectedWidth, expectedHeight), `${label}: المحتوى المرئي أصغر من اللازم`).toBeGreaterThan(0);

  // نسبة الأبعاد الأصلية محفوظة (لا تشويه).
  expect(expectedWidth / expectedHeight, `${label}: نسبة العرض إلى الارتفاع تغيّرت`).toBeCloseTo(
    expectedNatural.width / expectedNatural.height,
    4,
  );

  // بلا تحويل: صندوق العنصر نفسه يطابق الحاوية تماماً ولا يوجد قصّ (contain).
  if (measurement.transform === 'none') {
    expect(measurement.mediaRect.x, `${label}: إزاحة أفقية غير متوقعة للوسيط`).toBeCloseTo(measurement.container.x, 0);
    expect(measurement.mediaRect.y, `${label}: إزاحة رأسية غير متوقعة للوسيط`).toBeCloseTo(measurement.container.y, 0);
    expect(measurement.mediaRect.width, `${label}: عرض الوسيط المرسوم لا يطابق الحاوية`).toBeCloseTo(measurement.container.width, 0);
    expect(measurement.mediaRect.height, `${label}: ارتفاع الوسيط المرسوم لا يطابق الحاوية`).toBeCloseTo(measurement.container.height, 0);
  }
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

test.describe('عرض وسائط الستوري وأبرز القصص بأكبر حجم ممكن', () => {
  for (const imageCase of IMAGE_CASES) {
    test(`عارض الستوري: صورة ${imageCase.label} تملأ الحاوية بأكبر مستطيل contain بلا قص`, async ({ page }) => {
      await openViewer(page, { viewer: 'story', media: imageCase.url });
      await waitForReadyMedia(page, 'viewer');

      const portrait = await measure(page, 'story');
      expectContainerAndMaxContainFit(portrait, { width: imageCase.width, height: imageCase.height }, `ستوري ${imageCase.label} طولي`);
      expect(portrait.transform, 'التحويل الافتراضي يجب أن يكون none').toBe('none');

      await page.setViewportSize(LANDSCAPE);
      await expect.poll(async () => (await measure(page, 'story')).container.width).toBeCloseTo(LANDSCAPE.width, 0);
      const landscape = await measure(page, 'story');
      expectContainerAndMaxContainFit(landscape, { width: imageCase.width, height: imageCase.height }, `ستوري ${imageCase.label} عرضي`);
      expect(landscape.transform, 'التحويل الافتراضي يجب أن يكون none').toBe('none');
    });

    test(`عارض أبرز القصص: صورة ${imageCase.label} تملأ الحاوية بأكبر مستطيل contain بلا قص`, async ({ page }) => {
      await openViewer(page, { viewer: 'highlight', media: imageCase.url });
      await waitForReadyMedia(page, 'viewer');

      const portrait = await measure(page, 'highlight');
      expectContainerAndMaxContainFit(portrait, { width: imageCase.width, height: imageCase.height }, `أبرز القصص ${imageCase.label} طولي`);
      expect(portrait.transform, 'التحويل الافتراضي يجب أن يكون none').toBe('none');

      await page.setViewportSize(LANDSCAPE);
      await expect.poll(async () => (await measure(page, 'highlight')).container.width).toBeCloseTo(LANDSCAPE.width, 0);
      const landscape = await measure(page, 'highlight');
      expectContainerAndMaxContainFit(landscape, { width: imageCase.width, height: imageCase.height }, `أبرز القصص ${imageCase.label} عرضي`);
      expect(landscape.transform, 'التحويل الافتراضي يجب أن يكون none').toBe('none');
    });
  }

  test('فيديو الستوري وفيديو أبرز القصص يملآن الحاوية بنسبة أبعاد الفيديو', async ({ page }) => {
    await installVideoRoute(page);

    await openViewer(page, { viewer: 'story', media: VIDEO_URL, type: 'video' });
    await waitForReadyMedia(page, 'viewer');
    const storyVideo = await measure(page, 'story');
    expect(storyVideo.mediaTag).toBe('VIDEO');
    expectContainerAndMaxContainFit(storyVideo, storyVideo.natural, 'فيديو الستوري');
    expect(storyVideo.transform, 'التحويل الافتراضي للفيديو يجب أن يكون none').toBe('none');

    await openViewer(page, { viewer: 'highlight', media: VIDEO_URL, type: 'video' });
    await waitForReadyMedia(page, 'viewer');
    const highlightVideo = await measure(page, 'highlight');
    expect(highlightVideo.mediaTag).toBe('VIDEO');
    expectContainerAndMaxContainFit(highlightVideo, highlightVideo.natural, 'فيديو أبرز القصص');
    expect(highlightVideo.transform, 'التحويل الافتراضي للفيديو في أبرز القصص يجب أن يكون none').toBe('none');
  });

  test('التحويلات: لا تصغير افتراضي، والمحفوظ يطبَّق مرة واحدة ومطابق لمعاينة المحرر', async ({ page }) => {
    // افتراضياً: لا media-transform ⇒ transform: none في العارض وبلا تصغير في المعاينة.
    await openViewer(page, { viewer: 'story', media: imageCaseUrl('portrait-9x16'), transform: '0' });
    await waitForReadyMedia(page, 'viewer');
    const defaultViewer = await measureTransform(page, '[role="dialog"] [data-aani-media-state]');
    expect(defaultViewer.transform, 'العارض يطبّق تحويلاً افتراضياً بلا media-transform').toBe('none');
    const defaultViewerMeasurement = await measure(page, 'story');
    expectContainerAndMaxContainFit(defaultViewerMeasurement, { width: 900, height: 1600 }, 'التحويل الافتراضي');

    await openViewer(page, { viewer: 'editor', media: imageCaseUrl('portrait-9x16'), transform: '0' });
    await waitForReadyMedia(page, 'editor');
    const defaultPreview = await measureTransform(page, '[data-story-media="true"]');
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
    expect(preview.matrix, 'معاينة المحرر لا تطبّق التحويل المحفوظ').not.toBeNull();

    await openViewer(page, { viewer: 'story', media: imageCaseUrl('landscape-16x9'), transform: '1' });
    await waitForReadyMedia(page, 'viewer');
    const viewer = await measureTransform(page, '[role="dialog"] [data-aani-media-state]');
    expect(viewer.matrix, 'العارض لا يطبّق التحويل المحفوظ').not.toBeNull();
    expect(viewer.objectFit, 'الوسيط في العارض ليس contain').toBe('contain');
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
    expect(storyMeasurement.objectFit, 'بديل الانتظار لا يحفظ object-fit contain').toBe('contain');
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
    expect(highlightMeasurement.objectFit, 'بديل الانتظار في أبرز القصص ليس contain').toBe('contain');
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
});

function imageCaseUrl(key: string): string {
  const found = IMAGE_CASES.find(item => item.key === key);
  if (!found) throw new Error(`unknown image fixture: ${key}`);
  return found.url;
}
