import assert from 'node:assert/strict';
import test from 'node:test';

import { scaledImageSize } from './mediaCompressor';

// نسبة الأبعاد قبل الضغط وبعده: تُقاس على دالة الحجم النقية التي يستعملها
// compressImage نفسها، فلا يمكن أن تنحرف النسبة بين المصدر والناتج بسبب حساب
// داخل الضغط. الهامش 0.01 يغطي تقريب البكسل الواحد في الأبعاد الصغيرة.

const ratio = (width: number, height: number) => width / height;

function assertRatioKept(
  sourceWidth: number,
  sourceHeight: number,
  preset: Parameters<typeof scaledImageSize>[2],
  label: string,
): void {
  const output = scaledImageSize(sourceWidth, sourceHeight, preset);
  const sourceRatio = ratio(sourceWidth, sourceHeight);
  const outputRatio = ratio(output.width, output.height);
  assert.ok(
    Math.abs(outputRatio - sourceRatio) < 0.01,
    `${label}: النسبة تغيّرت (${sourceRatio.toFixed(4)} → ${outputRatio.toFixed(4)})`,
  );
  assert.ok(output.width <= sourceWidth, `${label}: العرض كُبّر (${sourceWidth} → ${output.width})`);
  assert.ok(output.height <= sourceHeight, `${label}: الارتفاع كُبّر (${sourceHeight} → ${output.height})`);
}

test('صور المنشورات: النسبة محفوظة لكل الأشكال', () => {
  assertRatioKept(1080, 1920, 'feedImage', 'عمودية 9:16');
  assertRatioKept(1170, 1560, 'feedImage', 'عمودية 3:4');
  assertRatioKept(1080, 1350, 'feedImage', 'عمودية 4:5');
  assertRatioKept(1200, 1200, 'feedImage', 'مربعة 1:1');
  assertRatioKept(2000, 1000, 'feedImage', 'أفقية 2:1');
  assertRatioKept(1000, 2000, 'feedImage', 'عمودية 1:2');
});

test('صور المنشورات: الحد الأطول 1440 بلا تكبير', () => {
  assert.deepEqual(scaledImageSize(4000, 3000, 'feedImage'), { width: 1440, height: 1080 });
  assert.deepEqual(scaledImageSize(1080, 1920, 'feedImage'), { width: 810, height: 1440 });
  // صورة أصغر من الهدف لا تُكبّر إطلاقاً.
  assert.deepEqual(scaledImageSize(300, 400, 'feedImage'), { width: 300, height: 400 });
});

test('صور EXIF العمودية والأفقية: الناتج بنسبة المصدر بعد تصحيح الاتجاه', () => {
  // بعد createImageBitmap(imageOrientation: 'from-image') تُقرأ الأبعاد مصحّحة،
  // فالصورة نفسها تصل بالطريقتين ولا تختلف نسبة ناتجها.
  assertRatioKept(1920, 1080, 'feedImage', 'أفقية بعد EXIF');
  assertRatioKept(1080, 1920, 'feedImage', 'عمودية بعد EXIF');
  // الاتجاه لا يُعكس: الأفقية تبقى أفقية والعمودية تبقى عمودية، والأبعاد
  // المصحَّحة تُحفظ كما هي (لا تكبير ولا تبديل بين العرض والارتفاع).
  const landscape = scaledImageSize(1920, 1080, 'appealImage');
  const portrait = scaledImageSize(1080, 1920, 'appealImage');
  assert.deepEqual(landscape, { width: 1920, height: 1080 }, 'الأفقية بعد EXIF تبقى 1920×1080');
  assert.deepEqual(portrait, { width: 1080, height: 1920 }, 'العمودية بعد EXIF تبقى 1080×1920');
  assert.ok(landscape.width > landscape.height, 'الأفقية لم تُعكس إلى عمودية');
  assert.ok(portrait.height > portrait.width, 'العمودية لم تُعكس إلى أفقية');
});

test('القصص: الضلع الأطول 1920 والقصير 1080 بلا قص', () => {
  assert.deepEqual(scaledImageSize(1080, 1920, 'storyImage'), { width: 1080, height: 1920 });
  // 3000×4000: قصير الضلع 3000 يُحدّ بـ1080 (معامل 0.36)، فيصير 1080×1440
  // وطويل الضلع 1440 داخل حد 1920. النسبة 3:4 محفوظة بلا قص.
  assert.deepEqual(scaledImageSize(3000, 4000, 'storyImage'), { width: 1080, height: 1440 });
  assertRatioKept(4000, 3000, 'storyImage', 'قصة أفقية');
});

test('الرمزية وغلاف أبرز القصص: القص المربع المقصود وحده', () => {
  assert.deepEqual(scaledImageSize(1080, 1920, 'avatar'), { width: 320, height: 320 });
  assert.deepEqual(scaledImageSize(1080, 1920, 'highlightCover'), { width: 512, height: 512 });
  // ولا تُكبّر صورة صغيرة عن حدّها.
  assert.deepEqual(scaledImageSize(120, 200, 'avatar'), { width: 120, height: 120 });
});

test('الغلاف وصور المحادثات: النسبة محفوظة أيضاً', () => {
  assertRatioKept(3000, 2000, 'cover', 'غلاف 3:2');
  assertRatioKept(3024, 4032, 'chatImage', 'رسالة 3:4');
  assertRatioKept(4032, 3024, 'chatImage', 'رسالة أفقية');
  assert.deepEqual(scaledImageSize(0, 0, 'feedImage'), { width: 1, height: 1 });
});
