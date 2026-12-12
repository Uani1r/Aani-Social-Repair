import assert from 'node:assert/strict';
import test from 'node:test';

import { coverScale, cropSourceRect, cropViewBounds } from './imageCropView.js';

// هندسة إطار القص: ما يراه المستخدم في المعاينة يجب أن يكون نفسه ما يُقص
// ويُنشر. الاختبار هنا يشغّل الحساب النقي الذي تستدعيه ImagePreviewModal
// نفسها (getImageBounds وcropImage)، فلا يُختبر نسخة ثانية تنحرف عنه.
//
// 1. بلا قالب قص لا حركة: الإطار بنسبة الصورة، والإزاحة صفر.
// 2. مع قالب 4:5 / 3:4 / 9:16: إطار المعاينة «تغطية»، والملف المنشور
//    يُقص من المنطقة المرئية نفسها بنسبة القالب.
// 3. السحب والزوايا لا تخرج عن حدود الصورة، وآخر الإزاحة يصل إلى حافة الملف.

const near = (actual: number, expected: number, message: string) => {
  assert.ok(
    Math.abs(actual - expected) < 1e-6,
    `${message}: المتوقع ${expected} والنتيجة ${actual}`,
  );
};

test('بلا قالب: الإطار بنسبة الصورة فلا إزاحة ولا قص', () => {
  // إطار بنسبة الصورة نفسها (4:3) كما يضبطه aspectFor من naturalWidth/Height.
  const bounds = cropViewBounds(1200, 900, 400, 300, 1);
  near(bounds.maxX, 0, 'لا إزاحة أفقية عندما تساوي نسبة الإطار نسبة الصورة');
  near(bounds.maxY, 0, 'لا إزاحة رأسية عندما تساوي نسبة الإطار نسبة الصورة');

  // الصورة كاملة داخل الإطار: المنطقة المنشورة هي الملف نفسه.
  const rect = cropSourceRect(1200, 900, 400, 300, { scale: 1, x: 0, y: 0 });
  near(rect.x, 0, 'قص يبدأ من أول الصورة');
  near(rect.y, 0, 'قص يبدأ من أعلى الصورة');
  near(rect.width, 1200, 'عرض القص = عرض الصورة');
  near(rect.height, 900, 'ارتفاع القص = ارتفاع الصورة');
});

test('قالب 4:5 مع صورة عمودية: تغطية، وإزاحة رأسية فقط', () => {
  const bounds = cropViewBounds(1080, 1440, 400, 500, 1);
  near(bounds.maxX, 0, 'العرض يغطي الإطار تماماً فلا حركة أفقية');
  near(bounds.maxY, (1440 * coverScale(1080, 1440, 400, 500) - 500) / 2, 'الإزاحة الرأسية = نصف الزائد');

  const rect = cropSourceRect(1080, 1440, 400, 500, { scale: 1, x: 0, y: 0 });
  near(rect.width, 1080, 'القص يأخذ كامل العرض');
  near(rect.height, 1350, 'القص يأخذ أقل من كامل الارتفاع');
  near(rect.x, 0, 'لا هامش أفقي');
  near(rect.y, 45, 'الهامش الرأسي متساوٍ أعلى وأسفل');
  // نسبة الملف المنشور = نسبة القالب 4:5 لا نسبة الصورة 3:4.
  near(rect.width / rect.height, 4 / 5, 'نسبة الملف المنشور هي نسبة القالب');
});

test('قالب 4:5 مع صورة أفقية: إزاحة أفقية فقط', () => {
  const bounds = cropViewBounds(1600, 900, 400, 500, 1);
  near(bounds.maxY, 0, 'الارتفاع يغطي الإطار فلا حركة رأسية');
  assert.ok(bounds.maxX > 0, 'العرض أوسع من الإطار فالإزاحة الأفقية متاحة');
  near(bounds.maxX, 244.44444444444446, 'الإزاحة الأفقية = نصف الزائد');

  const rect = cropSourceRect(1600, 900, 400, 500, { scale: 1, x: 0, y: 0 });
  near(rect.height, 900, 'القص يأخذ كامل الارتفاع');
  near(rect.width, 720, 'القص يأخذ أقل من كامل العرض');
  near(rect.x, 440, 'الهامش الأفقي متساوٍ يميناً ويساراً');
  near(rect.width / rect.height, 4 / 5, 'نسبة الملف المنشور هي نسبة القالب');
});

test('قالب 9:16 مع صورة 9:16: تغطية كاملة بلا إزاحة', () => {
  const bounds = cropViewBounds(1080, 1920, 405, 720, 1);
  near(bounds.maxX, 0, 'نفس النسبة فلا إزاحة أفقية');
  near(bounds.maxY, 0, 'نفس النسبة فلا إزاحة رأسية');
  const rect = cropSourceRect(1080, 1920, 405, 720, { scale: 1, x: 0, y: 0 });
  assert.deepEqual(
    { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
    { x: 0, y: 0, width: 1080, height: 1920 },
    'الصورة كاملة في القالب المطابق',
  );
});

test('قالب 3:4 مع صورة 16:9: نسبة المنشور هي نسبة القالب', () => {
  const rect = cropSourceRect(1920, 1080, 450, 600, { scale: 1, x: 0, y: 0 });
  near(rect.width / rect.height, 3 / 4, 'النسبة 3:4 لا 16:9');
  near(rect.height, 1080, 'الارتفاع كامل');
  near(rect.width, 810, 'العرض مقصوص');

  const bounds = cropViewBounds(1920, 1080, 450, 600, 1);
  near(bounds.maxY, 0, 'لا حركة رأسية');
  near(bounds.maxX, (1920 * coverScale(1920, 1080, 450, 600) - 450) / 2, 'حركة أفقية بنصف الزائد');
});

test('التكبير يوسّع الإزاحة المسموحة، والقص يتقلص معه', () => {
  const boundsOne = cropViewBounds(1600, 900, 400, 500, 1);
  const boundsTwo = cropViewBounds(1600, 900, 400, 500, 2);
  assert.ok(boundsTwo.maxX > boundsOne.maxX, 'التكبير يزيد ما يمكن سحبه');

  const rectOne = cropSourceRect(1600, 900, 400, 500, { scale: 1, x: 0, y: 0 });
  const rectTwo = cropSourceRect(1600, 900, 400, 500, { scale: 2, x: 0, y: 0 });
  assert.ok(rectTwo.width < rectOne.width, 'التكبير يقلّص المنطقة المقصوصة');
  near(rectTwo.width / rectTwo.height, 4 / 5, 'النسبة تبقى نسبة القالب بعد التكبير');
});

test('السحب والزوايا لا تخرج عن حدود الصورة', () => {
  const { maxX } = cropViewBounds(1600, 900, 400, 500, 1);
  // إزاحة موجبة تحرّك الصورة يميناً، فيظهر طرفها الأيسر: القص يبدأ من 0.
  // قيمة أكبر من الحد (كما قد تصل من إيماءة سريعة) تُقصَّر إلى الحافة.
  const dragRight = cropSourceRect(1600, 900, 400, 500, { scale: 1, x: 100000, y: 0 });
  near(dragRight.x, 0, 'السحب الزائد يميناً يتوقف عند أول الصورة');

  // إزاحة سالبة تحرّكها يساراً، فيظهر طرفها الأيمن: القص ينتهي عند آخر بكسل.
  const dragLeft = cropSourceRect(1600, 900, 400, 500, { scale: 1, x: -100000, y: 0 });
  near(dragLeft.x + dragLeft.width, 1600, 'السحب الزائد يساراً يتوقف عند آخر الصورة');

  // آخر إزاحة مسموحة = المنطقة المنشورة تصل حافة الملف تماماً.
  const edge = cropSourceRect(1600, 900, 400, 500, { scale: 1, x: -maxX, y: 0 });
  near(edge.x + edge.width, 1600, 'آخر الإزاحة المسموحة توصل حافة الملف');
});

test('القيم الناقصة لا تنتج NaN ولا إطاراً سالباً', () => {
  assert.deepEqual(cropViewBounds(0, 0, 400, 500, 1), { maxX: 0, maxY: 0 });
  assert.deepEqual(cropViewBounds(1600, 900, 0, 0, 1), { maxX: 0, maxY: 0 });

  const rect = cropSourceRect(1600, 900, 400, 500, { scale: 0, x: Number.NaN, y: undefined });
  assert.ok(Number.isFinite(rect.x) && Number.isFinite(rect.y), 'الإحداثيات أرقام دائماً');
  assert.ok(rect.width > 0 && rect.height > 0, 'أبعاد القص موجبة دائماً');
});
