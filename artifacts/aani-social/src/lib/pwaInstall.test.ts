import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

/**
 * تثبيت آني على iPhone: Web App Manifest مربوط من index.html، وبيانات Apple
 * Web App، وأيقونات حقيقية من الشعار الرسمي.
 *
 * ملفات PNG تُقرأ فعلياً: التوقيع، أبعاد IHDR، ثم فكّ IDAT وإزالة الفلاتر
 * لفحص البكسلات — خلفية سوداء وشعار أبيض لأيقونات التطبيق، وخلفية شفافة
 * لأيقونة الإشعار. لا يكفي وجود الملف ولا اسمه.
 *
 * ما لا يثبته: أن iOS عرض الأيقونة أو منح الإشعار — يحتاج جهازاً حقيقياً.
 */

const LIB_DIR = fileURLToPath(new URL('.', import.meta.url));
const APP_DIR = join(LIB_DIR, '..', '..');
const PUBLIC_DIR = join(APP_DIR, 'public');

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

/** يقرأ توقيع PNG وأبعاد IHDR الفعلية من أول 24 بايت. */
function readPngSize(relativePath: string): { width: number; height: number } {
  const bytes = readFileSync(join(PUBLIC_DIR, relativePath));
  assert(bytes.length > 24, `${relativePath}: too short to be a PNG`);
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    assert.equal(bytes[index], PNG_SIGNATURE[index], `${relativePath}: png signature byte ${index}`);
  }
  assert.equal(bytes.toString('ascii', 12, 16), 'IHDR', `${relativePath}: the first chunk is IHDR`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
const publicFile = (href: string): string => href.replace(/^\/+/, '');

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
    assert.equal(existsSync(join(PUBLIC_DIR, relativePath)), true, `${relativePath} must exist`);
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
  assert.equal(indexHtml.includes('mobile-web-app-capable'), true, 'the cross-browser standalone hint');
});

test('مصدر الشعار الرسمي: الخلفية سوداء والشعار أبيض فقط', () => {
  // المصدر الوحيد للشعار: public/branding/aani-logo.svg. كل صيغة أخرى تُشتق
  // منه، فلا شعاران يمكن أن يختلفا لاحقاً.
  const logo = read(PUBLIC_DIR, 'branding/aani-logo.svg').trim();
  const anySource = read(PUBLIC_DIR, 'icons/icon.svg').trim();
  const faviconSource = read(PUBLIC_DIR, 'favicon.svg').trim();
  const maskableSource = read(PUBLIC_DIR, 'icons/icon-maskable.svg');
  const notificationSource = read(PUBLIC_DIR, 'icons/aani-notification.svg');

  assert.equal(anySource, logo, 'icons/icon.svg هو مصدر الشعار نفسه حرفياً');
  assert.equal(faviconSource, logo, 'favicon.svg هو مصدر الشعار نفسه حرفياً');
  assert.equal(logo.includes('viewBox="0 0 1000 1000"'), true, 'viewBox المصدر كما هو');
  assert.equal(logo.includes('fill="#000000"'), true, 'خلفية الشعار سوداء #000000');
  assert.equal(logo.includes('fill="#FFFFFF"'), true, 'الشعار أبيض #FFFFFF');

  // اللونان المعتمدان حصراً: لا برتقالي ولا أحمر ولا تدرجات.
  for (const [name, source] of [
    ['aani-logo.svg', logo],
    ['icon.svg', anySource],
    ['favicon.svg', faviconSource],
    ['icon-maskable.svg', maskableSource],
    ['aani-notification.svg', notificationSource],
  ] as const) {
    const colours = Array.from(source.matchAll(/(#[0-9A-Fa-f]{3,8})/g), match => match[1].toUpperCase());
    for (const colour of colours) {
      assert(
        colour === '#000000' || colour === '#FFFFFF',
        `${name}: اللون ${colour} خارج اللونين المعتمدين`,
      );
    }
    assert(!/FF3C00|FF3C0|#F{3,4}\b/i.test(source), `${name}: لا أثر للشعار البرتقالي القديم`);
    assert(!/<text|<tspan/.test(source), `${name}: لا كتابة داخل الشعار`);
    assert(!/gradient|filter=|shadow|opacity/.test(source), `${name}: لا تدرجات ولا ظلال`);
  }

  // مسارات الشعار نفسها في كل صيغة، بلا إعادة رسم.
  const paths = (source: string): string[] => Array.from(source.matchAll(/ d="([^"]+)"/g), match => match[1]);
  const logoPaths = paths(logo);
  assert.equal(logoPaths.length, 2, 'الشعار مساران فقط');
  assert.deepEqual(paths(maskableSource), logoPaths, 'نسخة maskable بالمسارات نفسها');
  assert.deepEqual(paths(notificationSource), logoPaths, 'أيقونة الإشعار بالمسارات نفسها');

  // نسخة maskable: خلفية تملأ الإطار، والشعار داخل المنطقة الآمنة (80%).
  assert(/<rect width="1000" height="1000" fill="#000000"/.test(maskableSource), 'maskable ممتلئة الخلفية');
  assert(
    /<g transform="translate\(100 100\) scale\(0\.8\)">/.test(maskableSource),
    'maskable داخل المنطقة الآمنة بلا قصّ',
  );

  // أيقونة الإشعار: بلا مستطيل الخلفية (شفافة فعلياً) وبلا حدود.
  assert(!/<rect/.test(notificationSource), 'أيقونة الإشعار بلا خلفية مصمتة');
  assert(!/<g /.test(notificationSource), 'أيقونة الإشعار بلا تحويل ولا إطار');
  assert.equal(
    (notificationSource.match(/fill="#FFFFFF"/g) || []).length,
    2,
    'أيقونة الإشعار بيضاء فقط',
  );
});

test('صفحة التطبيق تعلن اللغة والاتجاه المطابقين للـmanifest', () => {
  assert.equal(indexHtml.includes('lang="ar"'), true);
  assert.equal(indexHtml.includes('dir="rtl"'), true);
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
function decodePng(relativePath: string): PngImage {
  const bytes = readFileSync(join(PUBLIC_DIR, relativePath));
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    assert.equal(bytes[index], PNG_SIGNATURE[index], `${relativePath}: png signature byte ${index}`);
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

  assert.equal(bitDepth, 8, `${relativePath}: 8-bit channels`);
  const channels = colorType === 6 ? 4 : colorType === 4 ? 2 : colorType === 2 ? 3 : colorType === 0 ? 1 : 0;
  assert(channels > 0, `${relativePath}: unsupported PNG colour type ${colorType}`);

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
        assert.equal(filter, 0, `${relativePath}: line ${y} uses an unknown filter ${filter}`);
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

function readPngFile(file: string): { width: number; height: number } {
  const bytes = readFileSync(file);
  assert.equal(bytes.toString('ascii', 12, 16), 'IHDR', `${file}: the first chunk is IHDR`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function decodePngFile(file: string): PngImage {
  const bytes = readFileSync(file);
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
  assert.equal(bitDepth, 8, `${file}: 8-bit channels`);
  const channels = colorType === 6 ? 4 : colorType === 4 ? 2 : colorType === 2 ? 3 : colorType === 0 ? 1 : 0;
  assert(channels > 0, `${file}: unsupported colour type ${colorType}`);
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
        assert.equal(filter, 0, `${file}: unknown filter ${filter}`);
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
      if (channels === 4) return [pixels[base], pixels[base + 1], pixels[base + 2], pixels[base + 3]];
      return [pixels[base], pixels[base + 1], pixels[base + 2], 255];
    },
  };
}

const ANDROID_RES = join(APP_DIR, 'android', 'app', 'src', 'main', 'res');
const IOS_APP_ICON = join(
  APP_DIR,
  'ios',
  'App',
  'App',
  'Assets.xcassets',
  'AppIcon.appiconset',
);
const IOS_SPLASH = join(
  APP_DIR,
  'ios',
  'App',
  'App',
  'Assets.xcassets',
  'Splash.imageset',
);
const OFFICIAL_LOGO_SVG = `  <path d="M 454 188 C 459 178, 471 178, 476 188 L 761 800 C 766 810, 759 818, 748 818 H 633 C 624 818, 616 813, 613 804 L 465 480 L 317 804 C 314 813, 306 818, 297 818 H 182 C 171 818, 164 810, 169 800 L 454 188 Z" fill="#FFFFFF"/>
  <path d="M 556 184 C 584 214, 615 244, 652 272 C 674 289, 672 321, 646 333 L 636 338 L 827 803 C 830 810, 825 818, 817 818 H 794 C 789 818, 786 815, 784 810 L 533 266 C 526 250, 526 232, 533 216 L 543 188 C 546 181, 552 180, 556 184 Z" fill="#FFFFFF"/>`;

test('Android: الخلفية سوداء والأيقونة الأمامية من الشعار الرسمي (بلا رسم قديم)', () => {
  const colors = readFileSync(join(ANDROID_RES, 'values', 'ic_launcher_background.xml'), 'utf8');
  assert.match(colors, /<color name="ic_launcher_background">#000000<\/color>/);

  const foreground = readFileSync(
    join(ANDROID_RES, 'drawable-v24', 'ic_launcher_foreground.xml'),
    'utf8',
  );
  for (const path of OFFICIAL_LOGO_PATHS) {
    assert.equal(foreground.includes(path), true, 'مسار الشعار الرسمي مفقود في foreground');
  }
  // أيقونة شفافة: لا خلفية مصمتة ولا رسم قديم (رأس المثلث القديم M32,64).
  assert.equal(/fillColor="#000000"/.test(foreground), false, 'خلفية سوداء داخل الـforeground');
  assert.equal(foreground.includes('M32,64'), false, 'الرسم المتجه القديم باقٍ');
  assert.equal(foreground.includes('fillColor="#FFFFFF"'), true);

  for (const xml of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
    const content = readFileSync(join(ANDROID_RES, 'mipmap-anydpi-v26', xml), 'utf8');
    assert.match(content, /<background android:drawable="@color\/ic_launcher_background"\s*\/>/);
    assert.match(content, /<foreground android:drawable="@mipmap\/ic_launcher_foreground"\s*\/>/);
  }

  const manifestXml = readFileSync(join(ANDROID_RES, '..', 'AndroidManifest.xml'), 'utf8');
  assert.equal(manifestXml.includes('android:icon="@mipmap/ic_launcher"'), true);
  assert.equal(manifestXml.includes('android:roundIcon="@mipmap/ic_launcher_round"'), true);
  // المطالبة بأيقونة إشعارات أحادية اللون وشفافة (لا مستطيل أسود).
  assert.match(
    manifestXml,
    /android:name="com.google.firebase.messaging.default_notification_icon"[\s\S]*?android:resource="@drawable\/ic_stat_aani"/,
  );
  const notification = readFileSync(join(ANDROID_RES, 'drawable', 'ic_stat_aani.xml'), 'utf8');
  for (const path of OFFICIAL_LOGO_PATHS) {
    assert.equal(notification.includes(path), true, 'مسار الشعار الرسمي مفقود في أيقونة الإشعار');
  }
  assert.equal(/fillColor="#000000"/.test(notification), false, 'خلفية مصمتة في أيقونة الإشعار');
  assert.equal(notification.includes('fillColor="#FFFFFF"'), true);
});

test('Android: أيقونات PNG (ic_launcher والدايرة) مشتقة من الشعار الرسمي في البكسلات', () => {
  const densities: Array<[string, number]> = [
    ['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192],
  ];
  for (const [density, size] of densities) {
    for (const name of ['ic_launcher.png', 'ic_launcher_round.png']) {
      const file = join(ANDROID_RES, `mipmap-${density}`, name);
      assert.equal(existsSync(file), true, `missing ${density}/${name}`);
      const { width, height } = readPngFile(file);
      assert.equal(width, size, `${density}/${name}: width`);
      assert.equal(height, size, `${density}/${name}: height`);
      const image = decodePngFile(file);
      assert.deepEqual(image.pixel(0, 0), [0, 0, 0, 255], `${density}/${name}: الزاوية سوداء معتمة`);
      assert(sampleRatio(image, isBlack) > 0.25, `${density}/${name}: خلفية سوداء`);
      assert(sampleRatio(image, isWhite) > 0.02, `${density}/${name}: شعار أبيض`);
    }
  }
  // لا رسم قديم ملون (أزرق/أبيض قديم) في أيقونات Android.
  for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    const foreground = join(ANDROID_RES, `mipmap-${density}`, 'ic_launcher_foreground.png');
    if (!existsSync(foreground)) continue;
    const image = decodePngFile(foreground);
    assert(sampleRatio(image, isWhite) > 0.02, `${density}: الشعار الأبيض`);
  }
});

test('iOS: AppIcon وSplash وContents.json من الشعار الرسمي', () => {
  const contents = JSON.parse(readFileSync(join(IOS_APP_ICON, 'Contents.json'), 'utf8')) as {
    images?: Array<{ filename?: string; size?: string }>;
  };
  assert.equal(contents.images?.[0]?.filename, 'AppIcon-512@2x.png');
  assert.equal(contents.images?.[0]?.size, '1024x1024');
  const iconFile = join(IOS_APP_ICON, 'AppIcon-512@2x.png');
  assert.equal(existsSync(iconFile), true, 'AppIcon-512@2x.png مفقود');
  const icon = decodePngFile(iconFile);
  assert.equal(icon.width, 1024);
  assert.equal(icon.height, 1024);
  assert.equal(icon.colorType, 2, 'أيقونة App Store بلا شفافية');
  assert.deepEqual(icon.pixel(0, 0), [0, 0, 0, 255], 'الزاوية سوداء معتمة');
  assert(sampleRatio(icon, isBlack) > 0.25);
  assert(sampleRatio(icon, isWhite) > 0.02);

  const splashContents = JSON.parse(readFileSync(join(IOS_SPLASH, 'Contents.json'), 'utf8')) as {
    images?: Array<{ filename?: string }>;
  };
  const files = (splashContents.images || []).map((entry) => entry.filename || '');
  assert(files.length >= 1, 'Splash.imageset بلا ملفات');
  for (const name of files) {
    const file = join(IOS_SPLASH, name);
    assert.equal(existsSync(file), true, `Splash مفقود: ${name}`);
    const image = decodePngFile(file);
    assert.equal(image.width, 2732, `${name}: width`);
    assert.equal(image.height, 2732, `${name}: height`);
    assert.deepEqual(image.pixel(0, 0), [0, 0, 0, 255], `${name}: خلفية سوداء`);
    assert(sampleRatio(image, isBlack) > 0.25, `${name}: خلفية سوداء`);
  }
  const storyboard = readFileSync(
    join(APP_DIR, 'ios', 'App', 'App', 'Base.lproj', 'LaunchScreen.storyboard'),
    'utf8',
  );
  assert.equal(storyboard.includes('image="Splash"'), true, 'Storyboard لا يستعمل Splash');
});

test('Android splash: الصور كلها موجودة ومشتقة من الشعار الرسمي (بلا رسم قديم)', () => {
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
  for (const rel of targets) {
    const file = join(ANDROID_RES, rel);
    assert.equal(existsSync(file), true, `missing ${rel}`);
    const image = decodePngFile(file);
    assert.deepEqual(image.pixel(0, 0), [0, 0, 0, 255], `${rel}: خلفية سوداء معتمة`);
    assert(sampleRatio(image, isBlack) > 0.25, `${rel}: خلفية سوداء`);
    assert(sampleRatio(image, isWhite) > 0.02, `${rel}: شعار أبيض`);
  }
  const styles = readFileSync(join(ANDROID_RES, 'values', 'styles.xml'), 'utf8');
  assert.match(styles, /<item name="android:background">@drawable\/splash<\/item>/);
});

test('الشعار الموحّد في الواجهة: Header وApp لا يستعملان الرسم القديم', () => {
  const brand = readFileSync(join(APP_DIR, 'src', 'components', 'AaniBrandLogo.tsx'), 'utf8');
  for (const path of OFFICIAL_LOGO_PATHS) {
    assert.equal(brand.includes(path), true, 'مسار الشعار الرسمي مفقود في AaniBrandLogo');
  }
  const topBar = readFileSync(join(APP_DIR, 'src', 'components', 'shell', 'UnifiedTopBar.tsx'), 'utf8');
  assert.equal(topBar.includes('AaniBrandLogo'), true);
  assert.equal(topBar.includes('M 159 23 L 156 21'), false, 'رسم الشعار القديم باقٍ في الهيدر');
  assert.equal(topBar.includes('viewBox="0 0 430 160"'), false, 'viewBox القديم باقٍ في الهيدر');
  const app = readFileSync(join(APP_DIR, 'src', 'App.tsx'), 'utf8');
  assert.equal(app.includes('AaniBrandLogo'), true);
  assert.equal(app.includes('loading-brand-logo'), true);
  // المصدر الرسمي نفسه وعنوانه (كما هو).
  const source = read(PUBLIC_DIR, 'branding/aani-logo.svg').trim();
  assert.equal(source.includes(OFFICIAL_LOGO_SVG), true, 'المسار الرسمي في المصدر كما هو');
  assert.equal(source.includes('L 761 800'), false, 'العنوان القديم ما زال في المصدر');
});
