import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

/**
 * شعار آني في كل المنصات: PWA (manifest والأيقونات)، Android (mipmap وAdaptive
 * Icon وSplash وأيقونة الإشعارات)، iOS (AppIcon وSplash)، والواجهة (AaniBrandLogo).
 *
 * كل التوقعات تُشتق من المصدر الرسمي الفعلي public/branding/aani-logo.svg
 * (512×512، خلفية #000000 ورمز #FFFFFF) — لا ثوابت شعار يدوية في الاختبار ولا
 * معرّف غير موجود. وملفات PNG تُقرأ فعلياً: التوقيع، وأبعاد IHDR، ثم فكّ IDAT
 * وإزالة الفلاتر لفحص البكسلات — لا يكفي وجود الملف ولا اسمه.
 *
 * ما لا يثبته: أن الجهاز عرض الأيقونة فعلاً — يحتاج جهازاً حقيقياً وتثبيتاً
 * نظيفاً بعد إزالة النسخة القديمة.
 */

const LIB_DIR = fileURLToPath(new URL('.', import.meta.url));
const APP_DIR = join(LIB_DIR, '..', '..');
const PUBLIC_DIR = join(APP_DIR, 'public');
const ANDROID_RES = join(APP_DIR, 'android', 'app', 'src', 'main', 'res');
const ANDROID_MANIFEST = join(APP_DIR, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const IOS_ASSETS = join(APP_DIR, 'ios', 'App', 'App', 'Assets.xcassets');
const IOS_APP_ICON = join(IOS_ASSETS, 'AppIcon.appiconset');
const IOS_SPLASH = join(IOS_ASSETS, 'Splash.imageset');

const read = (...segments: string[]): string => readFileSync(join(...segments), 'utf8');

const indexHtml = read(APP_DIR, 'index.html');
const manifestText = read(PUBLIC_DIR, 'manifest.webmanifest');
const manifest = JSON.parse(manifestText) as {
  name?: string;
  short_name?: string;
  description?: string;
  start_url?: string;
  scope?: string;
  display?: string;
  orientation?: string;
  background_color?: string;
  theme_color?: string;
  lang?: string;
  dir?: string;
  icons?: Array<{ src?: string; type?: string; sizes?: string; purpose?: string }>;
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

type SvgAttributes = Record<string, string>;

/** يقرأ خصائص وسم SVG/Vector (name="value") كما هي. */
function parseAttributes(tag: string): SvgAttributes {
  const attributes: SvgAttributes = {};
  for (const match of tag.matchAll(/([\w:-]+)="([^"]*)"/g)) attributes[match[1]] = match[2];
  return attributes;
}

/** مسارات SVG في ملف (d وخصائصه) — تُقرأ من المصدر الرسمي لا من ثابت يدوي. */
function parseSvgPaths(source: string): { d: string; attributes: SvgAttributes }[] {
  return Array.from(source.matchAll(/<path\b([^>]*?)\/?>/g), match => {
    const attributes = parseAttributes(match[1]);
    return { d: attributes.d ?? '', attributes };
  });
}

// ===== المصدر الرسمي الوحيد: public/branding/aani-logo.svg =====
const officialLogoSource = read(PUBLIC_DIR, 'branding/aani-logo.svg').trim();
const officialSvgPaths = parseSvgPaths(officialLogoSource);
const officialStrokePath = officialSvgPaths.find(path => path.attributes.stroke === '#FFFFFF')?.d ?? '';
const officialStrokeAttributes = officialSvgPaths.find(path => path.attributes.stroke === '#FFFFFF')?.attributes ?? {};
const officialCapPath = officialSvgPaths.find(path => path.attributes.fill === '#FFFFFF')?.d ?? '';
const cutRectMatch = /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="#000000"\/>/.exec(officialLogoSource);
const cutRect = {
  x: Number(cutRectMatch?.[1] ?? NaN),
  y: Number(cutRectMatch?.[2] ?? NaN),
  width: Number(cutRectMatch?.[3] ?? NaN),
  height: Number(cutRectMatch?.[4] ?? NaN),
};
const cutBottom = cutRect.y + cutRect.height;

const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
const publicFile = (href: string): string => href.replace(/^\/+/, '');

/** يقرأ توقيع PNG وأبعاد IHDR الفعلية من الملف. */
function readPngSizeAt(path: string): { width: number; height: number } {
  const bytes = readFileSync(path);
  assert(bytes.length > 24, `${path}: too short to be a PNG`);
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    assert.equal(bytes[index], PNG_SIGNATURE[index], `${path}: png signature byte ${index}`);
  }
  assert.equal(bytes.toString('ascii', 12, 16), 'IHDR', `${path}: the first chunk is IHDR`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** يقرأ PNG من public/ (توقيع صحيح وأبعاد IHDR). */
function readPngSize(relativePath: string): { width: number; height: number } {
  assert.equal(existsSync(join(PUBLIC_DIR, relativePath)), true, `${relativePath} must exist`);
  return readPngSizeAt(join(PUBLIC_DIR, relativePath));
}

/** يمشي في مجلد (بلا روابط) ويعيد مسارات الملفات النسبية. */
function walkFiles(root: string, base = root): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full, base));
    else files.push(full.slice(base.length + 1));
  }
  return files;
}

test('index.html يربط manifest التطبيق', () => {
  assert.equal(indexHtml.includes('rel="manifest"'), true, 'the manifest link must exist');
  assert.equal(indexHtml.includes('href="/manifest.webmanifest"'), true, 'the manifest path must match the file');
  assert.equal(existsSync(join(PUBLIC_DIR, 'manifest.webmanifest')), true, 'the manifest file must exist');
});

test('البيانات الأساسية: الاسم والاختصار والألوان والاتجاه', () => {
  assert.equal(manifest.name, 'آني - Aani | مساحة قريبة');
  assert.equal(manifest.short_name, 'آني');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.orientation, 'portrait');
  assert.equal(manifest.theme_color, '#000000');
  assert.equal(manifest.background_color, '#000000');
  assert.equal(manifest.lang, 'ar');
  assert.equal(manifest.dir, 'rtl');
  assert.equal(typeof manifest.description === 'string' && manifest.description.length > 0, true);
});

test('ملفات PNG حقيقية: توقيع صحيح وأبعاد مضبوطة', () => {
  const expected: Array<[string, number]> = [
    ['icons/apple-touch-icon-180.png', 180],
    ['icons/icon-192.png', 192],
    ['icons/icon-512.png', 512],
    ['icons/icon-512-maskable.png', 512],
    ['icons/aani-notification.png', 192],
  ];

  for (const [relativePath, size] of expected) {
    const { width, height } = readPngSize(relativePath);
    assert.equal(width, size, `${relativePath}: real width`);
    assert.equal(height, size, `${relativePath}: real height`);
  }
});

test('manifest يعلن أيقونات PNG بمقاساتها الفعلية ومسارات صحيحة', () => {
  const pngIcons = icons.filter(icon => icon.type === 'image/png');
  assert(pngIcons.length >= 3, 'the manifest must declare the PNG icons');

  for (const icon of pngIcons) {
    const src = typeof icon.src === 'string' ? icon.src : '';
    assert(src.startsWith('/icons/'), `a PNG icon is served from /icons: ${src}`);
    assert(src.endsWith('.png'), `a PNG icon points at a .png file: ${src}`);
    const file = publicFile(src);
    assert.equal(existsSync(join(PUBLIC_DIR, file)), true, `the declared icon exists: ${src}`);

    // الحجم المعلن يجب أن يطابق البكسل الفعلي، وإلا رفض المتصفح الأيقونة.
    const { width, height } = readPngSize(file);
    assert.equal(icon.sizes, `${width}x${height}`, `${src}: declared sizes match the real pixels`);
  }

  assert(
    pngIcons.some(icon => icon.sizes === '192x192' && (icon.purpose || '').includes('any')),
    'a 192x192 PNG icon is declared',
  );
  assert(
    pngIcons.some(icon => icon.sizes === '512x512' && (icon.purpose || '').includes('any')),
    'a 512x512 PNG icon is declared',
  );
  assert(
    pngIcons.some(icon => icon.sizes === '512x512' && (icon.purpose || '') === 'maskable'),
    'the maskable PNG icon is kept with its purpose',
  );

  // أيقونة الإشعارات ليست أيقونة تثبيت: لا تُعلن في Manifest كأيقونة تطبيق.
  assert(
    !pngIcons.some(icon => icon.src === '/icons/aani-notification.png'),
    'the notification icon is not a manifest install icon',
  );
  assert.equal(
    icons.some(icon => String(icon.src || '').includes('aani-notification')),
    false,
    'no manifest icon entry points at aani-notification',
  );

  const svgIcons = icons.filter(icon => icon.type === 'image/svg+xml');
  assert(svgIcons.length >= 1, 'the scalable source icon is still declared');
  for (const icon of svgIcons) {
    const file = publicFile(String(icon.src || ''));
    assert.equal(existsSync(join(PUBLIC_DIR, file)), true, `the declared svg exists: ${icon.src}`);
    assert.equal(readFileSync(join(PUBLIC_DIR, file), 'utf8').includes('<svg'), true, `${file} is a real svg`);
  }
});

test('apple-touch-icon ملف PNG بمقاس 180×180', () => {
  const match = /<link rel="apple-touch-icon" href="([^"]+)"[^>]*>/.exec(indexHtml);
  assert(match !== null, 'the apple touch icon link carries an href');
  const href = match[1];
  assert.equal(href, '/icons/apple-touch-icon-180.png', 'the link points at the 180 png');
  assert.equal(indexHtml.includes('sizes="180x180"'), true, 'the link declares 180x180');

  const { width, height } = readPngSize(publicFile(href));
  assert.equal(width, 180);
  assert.equal(height, 180);
});

test('لا رابط إلى ملف غير موجود في index.html أو manifest', () => {
  const linked = new Set<string>();
  for (const icon of icons) {
    if (typeof icon.src === 'string') linked.add(publicFile(icon.src));
  }
  const appleIcon = /<link rel="apple-touch-icon" href="([^"]+)"/.exec(indexHtml)?.[1];
  if (appleIcon) linked.add(publicFile(appleIcon));
  const manifestHref = /<link rel="manifest" href="([^"]+)"/.exec(indexHtml)?.[1];
  if (manifestHref) linked.add(publicFile(manifestHref));
  const favicon = /<link rel="icon"[^>]*href="([^"]+)"/.exec(indexHtml)?.[1];
  if (favicon) linked.add(publicFile(favicon));

  assert(linked.size >= 4, 'the icon links are found in the html and the manifest');
  for (const file of linked) {
    assert.equal(existsSync(join(PUBLIC_DIR, file)), true, `no link may point at a missing file: ${file}`);
  }
});

test('بيانات Apple Web App', () => {
  assert.equal(indexHtml.includes('apple-mobile-web-app-capable" content="yes"'), true, 'standalone mode');
  assert.equal(
    indexHtml.includes('apple-mobile-web-app-status-bar-style" content="black-translucent"'),
    true,
    'the status bar is configured',
  );
  assert.equal(indexHtml.includes('apple-mobile-web-app-title" content="آني"'), true, 'the home-screen name');
  assert.equal(indexHtml.includes('name="theme-color" content="#000000"'), true, 'the browser theme colour');
  assert.equal(indexHtml.includes('mobile-web-app-capable" content="yes"'), true, 'the cross-browser standalone hint');
});

test('مصدر الشعار الرسمي: 512×512 بخلفية سوداء ورمز أبيض فقط (لا رسم قديم)', () => {
  assert.equal(officialLogoSource.includes('viewBox="0 0 512 512"'), true, 'viewBox الرسمي 512×512');
  assert.equal(officialLogoSource.includes('id="logo-svg"'), true, 'معرّف المصدر الرسمي');
  assert.equal(officialLogoSource.includes('<rect width="512" height="512" fill="#000000"/>'), true, 'خلفية سوداء 512');
  assert.equal(officialLogoSource.includes('fill="#FFFFFF"'), true, 'الرمز أبيض #FFFFFF');
  assert.equal(officialLogoSource.includes('stroke="#FFFFFF"'), true, 'خط الرمز أبيض #FFFFFF');

  // الرمز الرسمي: خط أبيض بسماكة 32 وطرفان دائريان + قطع أسود + قبعة بيضاء.
  assert.equal(officialSvgPaths.length, 2, 'المصدر مساران فقط (الخط والقبعة)');
  assert.equal(officialStrokePath.startsWith('M 196 336 L 196 210 A 60 60 0 0 1 316 210 L 316 306'), true, 'مسار الخط الرسمي');
  assert.equal(officialStrokePath.endsWith('L 256 272'), true, 'نهاية العمود الأوسط في الخط الرسمي');
  assert.equal(officialStrokeAttributes['stroke-width'], '32', 'سماكة الخط 32');
  assert.equal(officialStrokeAttributes['stroke-linecap'], 'round', 'طرفا الخط دائريان');
  assert.equal(officialStrokeAttributes['stroke-linejoin'], 'round', 'وصلة الخط دائرية');
  assert.equal(officialStrokeAttributes.fill, 'none', 'الخط بلا تعبئة');
  assert.equal(officialCapPath, 'M 240 248 L 240 214 A 16 16 0 0 1 272 214 L 272 248 Z', 'مسار القبعة الرسمي');
  assert.equal(cutRect.x, 240, 'مستطيل القطع x=240');
  assert.equal(cutRect.y, 256, 'مستطيل القطع y=256');
  assert.equal(cutRect.width, 32, 'عرض مستطيل القطع 32');
  assert.equal(cutRect.height, 22, 'ارتفاع مستطيل القطع 22');
  assert.equal(cutBottom, 278, 'نهاية القطع المسطح y=278');

  // اللونان المعتمدان حصراً: لا برتقالي ولا تدرجات ولا نصوص ولا ظلال.
  const colours = Array.from(officialLogoSource.matchAll(/(#[0-9A-Fa-f]{3,8})/g), match => match[1].toUpperCase());
  assert(colours.length > 0, 'المصدر يعلن لونيه');
  for (const colour of colours) {
    assert(colour === '#000000' || colour === '#FFFFFF', `اللون ${colour} خارج اللونين المعتمدين`);
  }
  assert(!/FF3C00|FF3C0|#F{3,4}\b/i.test(officialLogoSource), 'لا أثر للشعار البرتقالي القديم');
  assert(!/<text|<tspan/.test(officialLogoSource), 'لا كتابة داخل الشعار');
  assert(!/gradient|filter=|shadow|opacity/.test(officialLogoSource), 'لا تدرجات ولا ظلال');
  assert.equal(officialLogoSource.includes('M 454 188 C'), false, 'لا مسار من الشعار القديم (viewBox 1000)');
});

test('مشتقات SVG: نسخ المصدر وmaskable في المنطقة الآمنة وأيقونة إشعار شفافة', () => {
  const anySource = read(PUBLIC_DIR, 'icons/icon.svg').trim();
  const faviconSource = read(PUBLIC_DIR, 'favicon.svg').trim();
  const maskableSource = read(PUBLIC_DIR, 'icons/icon-maskable.svg');
  const notificationSource = read(PUBLIC_DIR, 'icons/aani-notification.svg');

  assert.equal(anySource, officialLogoSource, 'icons/icon.svg هو المصدر الرسمي نفسه حرفياً');
  assert.equal(faviconSource, officialLogoSource, 'favicon.svg هو المصدر الرسمي نفسه حرفياً');

  // نسخة maskable: الخلفية تملأ الإطار والرمز نفسه داخل المنطقة الآمنة (80%).
  assert(/<rect width="512" height="512" fill="#000000"\/>/.test(maskableSource), 'maskable خلفية تملأ الإطار');
  assert(
    /<g transform="translate\(51\.2 51\.2\) scale\(0\.8\)">/.test(maskableSource),
    'maskable داخل المنطقة الآمنة بلا قصّ',
  );
  assert.deepEqual(
    parseSvgPaths(maskableSource).map(path => path.d),
    officialSvgPaths.map(path => path.d),
    'maskable بمسارَي المصدر الرسميين أنفسهما',
  );

  // أيقونة الإشعار: بيضاء شفافة بلا مستطيل ولا خلفية، والقطع الأسود فيها فراغ شفاف.
  assert.equal(/<rect/.test(notificationSource), false, 'أيقونة الإشعار بلا خلفية مصمتة');
  assert.equal(/<g /.test(notificationSource), false, 'أيقونة الإشعار بلا تحويل أو إطار');
  const notificationColours = Array.from(notificationSource.matchAll(/(#[0-9A-Fa-f]{6})/g), match => match[1].toUpperCase());
  assert(notificationColours.length > 0, 'أيقونة الإشعار تعلن لونها');
  for (const colour of notificationColours) assert.equal(colour, '#FFFFFF', 'أيقونة الإشعار بيضاء فقط');

  const notificationPaths = parseSvgPaths(notificationSource);
  assert.equal(notificationPaths.length, 3, 'خط + ساق مقطوعة + قبعة');
  const [tail, stem, cap] = notificationPaths;
  // الخط يساوي مسار المصدر حتى القوس، ثم ساق قصيرة بقطع مسطح عند نهاية مستطيل القطع.
  assert.equal(officialStrokePath.startsWith(tail.d), true, 'خط أيقونة الإشعار من المسار الرسمي');
  assert.equal(officialStrokePath.slice(tail.d.length), ' L 256 272', 'الخط يتوقف قبل الطرف المدوّر');
  assert.equal(tail.attributes['stroke-linecap'], 'round', 'طرفا الخط الأصليان كما في المصدر');
  assert.equal(stem.d, `M 256 306 L 256 ${cutBottom}`, 'الساق تنتهي عند القطع المسطح نفسه');
  assert.equal(stem.attributes['stroke-linecap'], 'butt', 'قطع مسطح لا مدوّر');
  assert.equal(cap.d, officialCapPath, 'القبعة هي مسار المصدر الرسمي');
});

type Rgba = [number, number, number, number];

type PngImage = {
  width: number;
  height: number;
  colorType: number;
  channels: number;
  pixel: (x: number, y: number) => Rgba;
};

/**
 * يقرأ PNG فعلياً: التوقيع، IHDR، ثم فكّ IDAT (inflate) وإزالة فلاتر
 * المسح الضوئي. فحص البكسلات هو ما يثبت أن الملف من الشعار الرسمي: خلفية
 * سوداء وشعار أبيض، أو خلفية شفافة لأيقونة الإشعار.
 */
function decodePngAt(path: string): PngImage {
  const bytes = readFileSync(path);
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    assert.equal(bytes[index], PNG_SIGNATURE[index], `${path}: png signature byte ${index}`);
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  const idat: Buffer[] = [];
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(Buffer.from(data));
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }

  assert.equal(bitDepth, 8, `${path}: 8-bit channels`);
  const channels = colorType === 6 ? 4 : colorType === 4 ? 2 : colorType === 2 ? 3 : colorType === 0 ? 1 : 0;
  assert(channels > 0, `${path}: unsupported PNG colour type ${colorType}`);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(width * height * channels);
  let position = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[position];
    position += 1;
    const line = raw.subarray(position, position + stride);
    position += stride;
    const rowStart = y * stride;
    const previousStart = rowStart - stride;
    for (let index = 0; index < stride; index += 1) {
      const left = index >= channels ? pixels[rowStart + index - channels] : 0;
      const up = y > 0 ? pixels[previousStart + index] : 0;
      const upLeft = y > 0 && index >= channels ? pixels[previousStart + index - channels] : 0;
      let value = line[index];
      if (filter === 1) value = (value + left) & 0xff;
      else if (filter === 2) value = (value + up) & 0xff;
      else if (filter === 3) value = (value + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) {
        const predictorBase = left + up - upLeft;
        const distanceLeft = Math.abs(predictorBase - left);
        const distanceUp = Math.abs(predictorBase - up);
        const distanceUpLeft = Math.abs(predictorBase - upLeft);
        const predictor = distanceLeft <= distanceUp && distanceLeft <= distanceUpLeft
          ? left
          : distanceUp <= distanceUpLeft ? up : upLeft;
        value = (value + predictor) & 0xff;
      } else {
        assert.equal(filter, 0, `${path}: line ${y} uses an unknown filter ${filter}`);
      }
      pixels[rowStart + index] = value;
    }
  }

  return {
    width,
    height,
    colorType,
    channels,
    pixel: (x, y) => {
      const base = (y * width + x) * channels;
      if (channels === 1) return [pixels[base], pixels[base], pixels[base], 255];
      if (channels === 2) return [pixels[base], pixels[base], pixels[base], pixels[base + 1]];
      if (channels === 3) return [pixels[base], pixels[base + 1], pixels[base + 2], 255];
      return [pixels[base], pixels[base + 1], pixels[base + 2], pixels[base + 3]];
    },
  };
}

function decodePng(relativePath: string): PngImage {
  assert.equal(existsSync(join(PUBLIC_DIR, relativePath)), true, `${relativePath} must exist`);
  return decodePngAt(join(PUBLIC_DIR, relativePath));
}

/** نسبة البكسلات المطابقة لشرط، بأخذ عينات منتظمة على الشبكة. */
function sampleRatio(image: PngImage, predicate: (pixel: Rgba) => boolean): number {
  const step = Math.max(1, Math.floor(Math.min(image.width, image.height) / 96));
  let matched = 0;
  let total = 0;
  for (let y = 0; y < image.height; y += step) {
    for (let x = 0; x < image.width; x += step) {
      total += 1;
      if (predicate(image.pixel(x, y))) matched += 1;
    }
  }
  return total === 0 ? 0 : matched / total;
}

/** مستطيل الحدود للبكسلات البيضاء (الرمز) — لفحص التوسيط وعدم التمديد. */
function whiteBounds(image: PngImage): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = image.width;
  let minY = image.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      if (isWhite(image.pixel(x, y))) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

const isBlack = ([red, green, blue, alpha]: Rgba): boolean => (
  alpha > 250 && red < 16 && green < 16 && blue < 16
);
const isWhite = ([red, green, blue, alpha]: Rgba): boolean => (
  alpha > 250 && red > 240 && green > 240 && blue > 240
);
const isTransparent = (pixel: Rgba): boolean => pixel[3] === 0;

test('أيقونات التطبيق الجديدة: خلفية سوداء وشعار أبيض في البكسلات', () => {
  const expected: Array<[string, number]> = [
    ['icons/icon-192.png', 192],
    ['icons/icon-512.png', 512],
    ['icons/icon-512-maskable.png', 512],
    ['icons/apple-touch-icon-180.png', 180],
  ];

  for (const [relativePath, size] of expected) {
    const image = decodePng(relativePath);
    assert.equal(image.width, size, `${relativePath}: width`);
    assert.equal(image.height, size, `${relativePath}: height`);
    assert.deepEqual(image.pixel(0, 0), [0, 0, 0, 255], `${relativePath}: الزاوية سوداء معتمة`);
    assert(
      sampleRatio(image, isBlack) > 0.25,
      `${relativePath}: معظم الأيقونة خلفية سوداء`,
    );
    assert(
      sampleRatio(image, isWhite) > 0.02,
      `${relativePath}: الشعار الأبيض مرسوم فعلاً`,
    );
  }
});

test('النسخة maskable تحفظ المنطقة الآمنة بلا أي بكسل للشعار في الحافة', () => {
  const image = decodePng('icons/icon-512-maskable.png');
  const margin = Math.round(image.width * 0.1);
  for (let y = 0; y < image.height; y += 2) {
    for (let x = 0; x < image.width; x += 2) {
      const inRing = x < margin || y < margin || x >= image.width - margin || y >= image.height - margin;
      if (!inRing) continue;
      assert(isBlack(image.pixel(x, y)), `maskable: الحافة سوداء عند ${x},${y}`);
    }
  }
});

test('أيقونة الإشعار PNG شفافة الخلفية بلا خلفية مصمتة', () => {
  const image = decodePng('icons/aani-notification.png');
  assert.equal(image.width, 192, 'أيقونة الإشعار 192');
  assert.equal(image.height, 192);
  assert.equal(image.colorType, 6, 'قناة alpha موجودة في الملف');
  assert.deepEqual(image.pixel(0, 0), [0, 0, 0, 0], 'الزاوية شفافة تماماً');
  assert(sampleRatio(image, isTransparent) > 0.3, 'الخلفية شفافة');
  assert(sampleRatio(image, isWhite) > 0.02, 'الشعار الأبيض مرسوم');
  assert.equal(sampleRatio(image, isBlack), 0, 'لا خلفية مصمتة');
});

test('أيقونة الإشعارات ليست أيقونة تثبيت في Manifest وعامل الخدمة ما زال يستخدمها', () => {
  const manifestIcons = (manifest.icons ?? []).map(icon => String(icon.src ?? ''));
  assert.equal(
    manifestIcons.includes('/icons/aani-notification.png'),
    false,
    'أيقونة الإشعارات ليست أيقونة تثبيت في Manifest',
  );
  assert.equal(
    manifestIcons.some(src => src.includes('aani-notification')),
    false,
    'لا مدخل تثبيت في Manifest لأيقونة الإشعارات',
  );
  // أيقونات التثبيت الرسمية باقية: 192 و512 و512 maskable.
  assert(manifestIcons.includes('/icons/icon-192.png'), 'أيقونة التثبيت 192 باقية');
  assert(manifestIcons.includes('/icons/icon-512.png'), 'أيقونة التثبيت 512 باقية');
  assert(
    manifestIcons.includes('/icons/icon-512-maskable.png'),
    'أيقونة التثبيت maskable باقية',
  );
  const maskable = (manifest.icons ?? []).find(icon => icon.src === '/icons/icon-512-maskable.png');
  assert.equal(maskable?.purpose, 'maskable', 'أيقونة maskable باقية بنوعها');

  // الملف نفسه باقٍ، وعامل الخدمة ما زال يستخدمه أيقونةً للإشعار.
  assert.equal(
    existsSync(join(PUBLIC_DIR, 'icons/aani-notification.png')),
    true,
    'ملف أيقونة الإشعارات باقٍ في public/icons',
  );
  const serviceWorker = read(PUBLIC_DIR, 'firebase-messaging-sw.js');
  assert.equal(
    serviceWorker.includes("icon: '/icons/aani-notification.png'"),
    true,
    'عامل الخدمة ما زال يستخدم أيقونة الإشعارات',
  );
});

test('عامل الخدمة يستخدم أيقونة الإشعار PNG الشفافة', () => {
  const serviceWorker = read(PUBLIC_DIR, 'firebase-messaging-sw.js');
  assert(
    serviceWorker.includes("icon: '/icons/aani-notification.png'"),
    'الأيقونة المعلنة إشعاراً هي PNG الشفافة',
  );
  assert(
    !serviceWorker.includes("icon: '/icons/aani-notification.svg'"),
    'لم يبقَ مسار SVG في الإشعار',
  );
  assert(!/\bbadge\s*:/.test(serviceWorker), 'لا badge مخترع');
});

// ===== Android =====

test('Android: Adaptive Icon يستدعي @drawable/ic_launcher_foreground الموجود فعلاً', () => {
  const colors = read(ANDROID_RES, 'values/ic_launcher_background.xml');
  assert.match(colors, /<color name="ic_launcher_background">#000000<\/color>/, 'الخلفية السوداء #000000');

  const launcher = read(ANDROID_RES, 'mipmap-anydpi-v26/ic_launcher.xml');
  const round = read(ANDROID_RES, 'mipmap-anydpi-v26/ic_launcher_round.xml');
  for (const [name, content] of [['ic_launcher.xml', launcher], ['ic_launcher_round.xml', round]] as const) {
    assert.match(content, /<background android:drawable="@color\/ic_launcher_background"\s*\/>/, `${name}: الخلفية`);
    const reference = /<foreground android:drawable="@drawable\/([A-Za-z0-9_]+)"\s*\/>/.exec(content);
    assert(reference, `${name}: foreground من نوع @drawable (لا @mipmap)`);
    const foreground = reference?.[1] ?? '';
    const file = join(ANDROID_RES, 'drawable', `${foreground}.xml`);
    assert.equal(existsSync(file), true, `${name}: المورد @drawable/${foreground} موجود فعلاً`);
    assert.equal(content.includes('@mipmap/ic_launcher_foreground'), false, `${name}: لا مرجع mipmap قديم`);
  }
  assert(launcher.includes('@drawable/ic_launcher_foreground'), 'المرجع @drawable/ic_launcher_foreground');
  assert.equal(round.includes('@drawable/ic_launcher_foreground'), true, 'المرجع في الأيقونة الدائرية كذلك');

  // لا ملف قديم من نوع mipmap-*/ic_launcher_foreground.png (غير مستخدم بعد نقل المرجع).
  for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    const obsolete = join(ANDROID_RES, `mipmap-${density}`, 'ic_launcher_foreground.png');
    assert.equal(existsSync(obsolete), false, `mipmap-${density}/ic_launcher_foreground.png القديم محذوف`);
  }
  assert.equal(existsSync(join(ANDROID_RES, 'drawable-v24', 'ic_launcher_foreground.xml')), false, 'drawable-v24 القديم محذوف');
  assert.equal(existsSync(join(ANDROID_RES, 'drawable', 'ic_launcher_background.xml')), false, 'خلفية drawable القديمة محذوفة');
});

test('Android: foreground من هندسة المصدر الرسمي (خط وقبعة وقطع) داخل المنطقة الآمنة', () => {
  const foreground = read(ANDROID_RES, 'drawable/ic_launcher_foreground.xml');
  assert.equal(foreground.includes('android:viewportWidth="512"'), true, 'viewport الرسمي 512');
  assert.equal(foreground.includes('android:viewportHeight="512"'), true, 'viewport الرسمي 512');
  assert.equal(foreground.includes(`android:pathData="${officialStrokePath}"`), true, 'مسار الخط الرسمي في foreground');
  assert.equal(foreground.includes(`android:pathData="${officialCapPath}"`), true, 'مسار القبعة الرسمي في foreground');
  assert.equal(
    foreground.includes(`android:pathData="M ${cutRect.x} ${cutRect.y} H ${cutRect.x + cutRect.width} V ${cutBottom} H ${cutRect.x} Z"`),
    true,
    'مستطيل القطع الأسود بمساره الرسمي',
  );
  assert.equal(foreground.includes('android:strokeColor="#FFFFFF"'), true, 'خط الرمز أبيض');
  assert.equal(foreground.includes(`android:strokeWidth="${officialStrokeAttributes['stroke-width']}"`), true, 'سماكة الخط الرسمية');
  assert.equal(foreground.includes('android:strokeLineCap="round"'), true, 'طرفا الخط دائريان');
  assert.equal(foreground.includes('android:strokeLineJoin="round"'), true, 'وصلة الخط دائرية');
  assert.equal(foreground.includes('android:fillColor="#00000000"'), true, 'الخط بلا تعبئة (شفاف)');
  assert.equal(foreground.includes('android:fillColor="#000000"'), true, 'مستطيل القطع أسود');
  assert.equal(foreground.includes('android:fillColor="#FFFFFF"'), true, 'القبعة بيضاء');
  assert.match(foreground, /android:scaleX="[\d.]+"/, 'تحجيم داخل المنطقة الآمنة');
  assert.match(foreground, /android:scaleY="[\d.]+"/, 'تحجيم داخل المنطقة الآمنة');
  assert.equal(foreground.includes('M 454 188 C'), false, 'لا مسار من الشعار القديم');
  assert.equal(foreground.includes('M32,64'), false, 'لا رسم AAPT القديم');
});

test('Android: أيقونة الإشعارات البيضاء الشفافة والقص محفوظ ومرجع Manifest صحيح', () => {
  const manifestXml = readFileSync(ANDROID_MANIFEST, 'utf8');
  assert.equal(manifestXml.includes('android:icon="@mipmap/ic_launcher"'), true, 'أيقونة التطبيق');
  assert.equal(manifestXml.includes('android:roundIcon="@mipmap/ic_launcher_round"'), true, 'الأيقونة الدائرية');
  const notificationRef = /android:name="com\.google\.firebase\.messaging\.default_notification_icon"[\s\S]*?android:resource="@drawable\/([A-Za-z0-9_]+)"/.exec(manifestXml);
  assert(notificationRef, 'default_notification_icon يشير إلى @drawable');
  const notificationName = notificationRef?.[1] ?? '';
  const notificationFile = join(ANDROID_RES, 'drawable', `${notificationName}.xml`);
  assert.equal(existsSync(notificationFile), true, `المورد @drawable/${notificationName} موجود فعلاً`);

  const notification = readFileSync(notificationFile, 'utf8');
  assert.equal(notification.includes('android:viewportWidth="512"'), true, 'viewport 512');
  assert.equal(notification.includes('android:viewportHeight="512"'), true, 'viewport 512');
  assert.equal(notification.includes('android:fillColor="#000000"'), false, 'لا خلفية سوداء مصمتة');
  assert.equal(notification.includes('android:fillColor="#FFFFFF"'), true, 'الرمز أبيض');
  assert.equal(notification.includes('android:fillColor="#00000000"'), true, 'الخط شفاف بلا تعبئة');
  assert.equal(notification.includes('android:strokeColor="#FFFFFF"'), true, 'الخط أبيض');
  assert.equal(notification.includes('android:strokeWidth="32"'), true, 'سماكة الخط الرسمية');
  assert.equal(notification.includes('android:strokeLineCap="round"'), true, 'طرف الخط الدائري');
  assert.equal(notification.includes('android:strokeLineCap="butt"'), true, 'القطع المسطح');
  assert.equal(notification.includes(`android:pathData="${officialCapPath}"`), true, 'القبعة الرسمية');
  assert.equal(notification.includes('M 454 188 C'), false, 'لا مسار من الشعار القديم');
});

test('Android: أيقونات PNG (ic_launcher والدايرة) مشتقة من الشعار الرسمي في البكسلات', () => {
  const densities: Array<[string, number]> = [
    ['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192],
  ];
  for (const [density, size] of densities) {
    for (const name of ['ic_launcher.png', 'ic_launcher_round.png']) {
      const file = join(ANDROID_RES, `mipmap-${density}`, name);
      assert.equal(existsSync(file), true, `missing ${density}/${name}`);
      const { width, height } = readPngSizeAt(file);
      assert.equal(width, size, `${density}/${name}: width`);
      assert.equal(height, size, `${density}/${name}: height`);
      const image = decodePngAt(file);
      assert.equal(image.colorType, 2, `${density}/${name}: بلا شفافية`);
      assert.deepEqual(image.pixel(0, 0), [0, 0, 0, 255], `${density}/${name}: الزاوية سوداء معتمة`);
      assert(sampleRatio(image, isBlack) > 0.25, `${density}/${name}: خلفية سوداء`);
      assert(sampleRatio(image, isWhite) > 0.01, `${density}/${name}: شعار أبيض`);
    }
  }
});

test('Android splash: الصور كلها موجودة بخلفية سوداء والرمز في المركز بلا تمديد', () => {
  const targets = [
    'drawable/splash.png',
    'drawable-land-mdpi/splash.png',
    'drawable-land-hdpi/splash.png',
    'drawable-land-xhdpi/splash.png',
    'drawable-land-xxhdpi/splash.png',
    'drawable-land-xxxhdpi/splash.png',
    'drawable-port-mdpi/splash.png',
    'drawable-port-hdpi/splash.png',
    'drawable-port-xhdpi/splash.png',
    'drawable-port-xxhdpi/splash.png',
    'drawable-port-xxxhdpi/splash.png',
  ];
  for (const relative of targets) {
    const file = join(ANDROID_RES, relative);
    assert.equal(existsSync(file), true, `missing ${relative}`);
    const image = decodePngAt(file);
    assert.equal(image.colorType, 2, `${relative}: خلفية سوداء صلبة بلا alpha`);
    assert.deepEqual(image.pixel(0, 0), [0, 0, 0, 255], `${relative}: خلفية سوداء معتمة`);
    for (const [x, y] of [[image.width - 1, image.height - 1], [Math.floor(image.width / 2), 1], [1, Math.floor(image.height / 2)]]) {
      assert(isBlack(image.pixel(x, y)), `${relative}: الحافة سوداء عند ${x},${y}`);
    }
    assert(sampleRatio(image, isBlack) > 0.25, `${relative}: خلفية سوداء`);
    assert(sampleRatio(image, isWhite) > 0.004, `${relative}: الشعار الأبيض مرسوم`);

    // نسبة الرمز محفوظة: عرضه/ارتفاعه = نسبة المصدر (152×218)، ومصغّر داخل 45% من الضلع الأصغر.
    const bounds = whiteBounds(image);
    const markWidth = bounds.maxX - bounds.minX + 1;
    const markHeight = bounds.maxY - bounds.minY + 1;
    const ratio = markWidth / markHeight;
    assert(ratio > 0.63 && ratio < 0.77, `${relative}: نسبة الرمز محفوظة (${ratio.toFixed(3)})`);
    const share = markHeight / Math.min(image.width, image.height);
    assert(share > 0.15 && share < 0.25, `${relative}: حجم الشعار داخل الصورة (${share.toFixed(3)})`);
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    assert(Math.abs(centerX - (image.width - 1) / 2) < image.width * 0.03, `${relative}: الرمز في المركز أفقياً`);
    assert(Math.abs(centerY - (image.height - 1) / 2) < image.height * 0.03, `${relative}: الرمز في المركز عمودياً`);
  }
  const styles = read(ANDROID_RES, 'values/styles.xml');
  assert.match(styles, /<item name="android:background">@drawable\/splash<\/item>/, 'نمط الإقلاع يستعمل splash');
});

// ===== iOS =====

test('iOS: AppIcon 1024×1024 بخلفية سوداء صلبة من الشعار الرسمي', () => {
  const contents = JSON.parse(readFileSync(join(IOS_APP_ICON, 'Contents.json'), 'utf8')) as {
    images?: Array<{ filename?: string; size?: string }>;
  };
  const entry = (contents.images || []).find(image => image.size === '1024x1024');
  assert(entry, 'AppIcon.appiconset/Contents.json يعلن 1024x1024');
  const filename = entry?.filename ?? '';
  assert(filename.endsWith('.png'), 'اسم ملف AppIcon صورة PNG');
  const file = join(IOS_APP_ICON, filename);
  assert.equal(existsSync(file), true, `AppIcon مفقود: ${filename}`);
  const icon = decodePngAt(file);
  assert.equal(icon.width, 1024);
  assert.equal(icon.height, 1024);
  assert.equal(icon.colorType, 2, 'أيقونة App Store بلا شفافية');
  assert.deepEqual(icon.pixel(0, 0), [0, 0, 0, 255], 'الزاوية سوداء معتمة');
  assert(sampleRatio(icon, isBlack) > 0.25, 'خلفية سوداء');
  assert(sampleRatio(icon, isWhite) > 0.02, 'شعار أبيض');
});

test('iOS: كل صور Splash.imageset من المصدر الرسمي بخلفية سوداء والرمز في المركز بلا تمديد', () => {
  const contents = JSON.parse(readFileSync(join(IOS_SPLASH, 'Contents.json'), 'utf8')) as {
    images?: Array<{ filename?: string }>;
  };
  const files = (contents.images || []).map(entry => String(entry.filename || ''));
  assert(files.length >= 1, 'Splash.imageset بلا ملفات');
  for (const name of files) {
    const file = join(IOS_SPLASH, name);
    assert.equal(existsSync(file), true, `Splash مفقود: ${name}`);
    const image = decodePngAt(file);
    assert.equal(image.width, 2732, `${name}: width`);
    assert.equal(image.height, 2732, `${name}: height`);
    assert.deepEqual(image.pixel(0, 0), [0, 0, 0, 255], `${name}: خلفية سوداء`);
    assert(sampleRatio(image, isBlack) > 0.25, `${name}: خلفية سوداء`);
    assert(sampleRatio(image, isWhite) > 0.004, `${name}: شعار أبيض`);

    const bounds = whiteBounds(image);
    const markWidth = bounds.maxX - bounds.minX + 1;
    const markHeight = bounds.maxY - bounds.minY + 1;
    const ratio = markWidth / markHeight;
    assert(ratio > 0.63 && ratio < 0.77, `${name}: نسبة الرمز محفوظة (${ratio.toFixed(3)})`);
    const share = markHeight / Math.min(image.width, image.height);
    assert(share > 0.15 && share < 0.25, `${name}: حجم الشعار داخل الصورة (${share.toFixed(3)})`);
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    assert(Math.abs(centerX - (image.width - 1) / 2) < image.width * 0.03, `${name}: الرمز في المركز أفقياً`);
    assert(Math.abs(centerY - (image.height - 1) / 2) < image.height * 0.03, `${name}: الرمز في المركز عمودياً`);
  }
  const storyboard = read(APP_DIR, 'ios/App/App/Base.lproj/LaunchScreen.storyboard');
  assert.equal(storyboard.includes('image="Splash"'), true, 'Storyboard يستعمل Splash');
});

// ===== الواجهة =====

test('الواجهة: AaniBrandLogo يعتمد هندسة المصدر الرسمي ولا رسم قديم', () => {
  const component = readFileSync(join(APP_DIR, 'src/components/AaniBrandLogo.tsx'), 'utf8');
  const geometry = readFileSync(join(APP_DIR, 'src/components/aaniBrandGeometry.ts'), 'utf8');

  assert.equal(component.includes("from './aaniBrandGeometry'"), true, 'المكوّن يستورد الهندسة المولَّدة');
  assert.equal(component.includes('viewBox?: string;'), true, 'viewBox اختياري في واجهة المكوّن');
  assert.equal(
    component.includes('viewBox={viewBox ?? AANI_LOGO_VIEWBOX}'),
    true,
    'viewBox من المصدر وإطار قصّ اختياري',
  );
  assert.equal(component.includes('d={AANI_LOGO_STROKE_PATH}'), true, 'مسار الخط من المصدر');
  assert.equal(component.includes('d={AANI_LOGO_CAP_PATH}'), true, 'مسار القبعة من المصدر');
  assert.equal(component.includes('strokeLinecap="round"'), true, 'طرف الخط الدائري');
  assert.equal(component.includes('strokeLinejoin="round"'), true, 'وصلة الخط الدائرية');
  assert.equal(component.includes('AANI_LOGO_CUT_RECT'), true, 'مستطيل القطع الرسمي');
  assert.equal(/M 454 188 C|viewBox="0 0 430 160"|M 159 23 L 156 21/.test(component), false, 'لا مسارات قديمة في المكوّن');

  // ملف الهندسة المولَّد يطابق المصدر الرسمي حرفياً.
  assert.equal(geometry.includes(`'${officialStrokePath}'`), true, 'مسار الخط الرسمي في aaniBrandGeometry');
  assert.equal(geometry.includes(`'${officialCapPath}'`), true, 'مسار القبعة الرسمي في aaniBrandGeometry');
  assert.equal(geometry.includes("'0 0 512 512'"), true, 'viewBox الرسمي في aaniBrandGeometry');
  assert.equal(geometry.includes(`x: ${cutRect.x}`), true, 'مستطيل القطع x في aaniBrandGeometry');
  assert.equal(geometry.includes(`y: ${cutRect.y}`), true, 'مستطيل القطع y في aaniBrandGeometry');
  assert.equal(geometry.includes(`width: ${cutRect.width}`), true, 'عرض مستطيل القطع في aaniBrandGeometry');
  assert.equal(geometry.includes(`height: ${cutRect.height}`), true, 'ارتفاع مستطيل القطع في aaniBrandGeometry');

  const topBar = readFileSync(join(APP_DIR, 'src/components/shell/UnifiedTopBar.tsx'), 'utf8');
  // الهيدر الرئيسي: الشعار الكامل Ani (A ثم n ثم i) في المنتصف — ومؤشر التحديث
  // (شعار Ani نفسه المتحرك) في AaniRefreshIndicator تحت الهيدر، بلا دائرة ولا رمز مفرد.
  assert.equal(topBar.includes("import AaniWordmark from '@/components/AaniWordmark'"), true, 'الهيدر يستورد كلمة Ani الكاملة');
  assert.equal(topBar.includes('<AaniWordmark className="unified-wordmark-logo" />'), true, 'شعار الهيدر الكامل Ani');
  assert.equal(topBar.includes('unified-brand-logo'), false, 'لا رمز مفرد في رابط الهيدر');
  assert.equal(topBar.includes('AaniBrandLogo'), false, 'لا رمز مفرد للتحديث في الهيدر');
  assert.equal(topBar.includes('refresh-zone'), false, 'لا منطقة سحب دائرية في الهيدر');

  const refreshIndicator = readFileSync(join(APP_DIR, 'src/components/shell/AaniRefreshIndicator.tsx'), 'utf8');
  assert.equal(
    refreshIndicator.includes('<AaniWordmark key={cycle} className="aani-refresh-wordmark" animation="welcome" decorative />'),
    true,
    'مؤشر التحديث يعيد رسم شعار Ani المتحرك نفسه',
  );
  assert.equal(
    refreshIndicator.includes("from '@/components/branding/aaniWelcomeTimeline'"),
    true,
    'أزمنة الرسم من تسلسل الترحيب نفسه',
  );
  assert.equal(refreshIndicator.includes('prefers-reduced-motion: reduce'), true, 'احترام تقليل الحركة');
  assert.equal(/AaniWelcomeAnimation/.test(refreshIndicator), false, 'لا تُركَّب شاشة الترحيب الكاملة');
  assert.equal(/border-radius|border:|background:/.test(refreshIndicator), false, 'لا دائرة ولا إطار ولا خلفية');
  assert.equal(topBar.includes('function AaniLogo'), false, 'لا شعار محلي قديم في الهيدر');
  assert.equal(topBar.includes('M 159 23 L 156 21'), false, 'لا مسار قديم في الهيدر');
  assert.equal(topBar.includes('viewBox="0 0 430 160"'), false, 'لا viewBox قديم في الهيدر');

  const app = readFileSync(join(APP_DIR, 'src/App.tsx'), 'utf8');
  assert.equal(app.includes('<AaniBrandLogo className="loading-brand-logo" background />'), true, 'شعار شاشات التحميل');
  assert.equal(app.includes('<BrandLoadingScreen />'), true, 'شاشة الانتظار المشتركة');
  assert.equal(/className="loading-brand">آني Aani</.test(app), false, 'لا نص قديم مكان الشعار');

  const profile = readFileSync(join(APP_DIR, 'src/pages/ProfilePage.tsx'), 'utf8');
  assert.equal(profile.includes('<AaniBrandLogo className="loading-brand-logo" background />'), true, 'شعار بطاقة «حول»');
  assert.equal(profile.includes('bg-[#ff3c00]'), false, 'لا مربع برتقالي قديم');
});

test('ملفات شعار قديمة غير مستخدمة: لا رسم قديم في أي ملف Android أو الواجهة', () => {
  const leftovers: string[] = [];
  const roots: Array<[string, string[]]> = [
    [ANDROID_RES, walkFiles(ANDROID_RES).filter(file => file.endsWith('.xml'))],
    [join(APP_DIR, 'src'), walkFiles(join(APP_DIR, 'src')).filter(file => file.endsWith('.tsx'))],
    [PUBLIC_DIR, walkFiles(PUBLIC_DIR).filter(file => file.endsWith('.svg') || file.endsWith('.webmanifest') || file.endsWith('.js'))],
  ];
  for (const [root, files] of roots) {
    for (const file of files) {
      const content = readFileSync(join(root, file), 'utf8');
      // المسار القديم للشعار القديم (viewBox 1000×1000) ومسار الهيدر القديم (viewBox 430×160).
      if (content.includes('M 454 188 C') || content.includes('viewBox="0 0 1000 1000"')) {
        leftovers.push(join(root, file));
      }
    }
  }
  assert.deepEqual(leftovers, [], `ملفات ما زالت تحمل الشعار القديم: ${leftovers.join(', ')}`);
});
