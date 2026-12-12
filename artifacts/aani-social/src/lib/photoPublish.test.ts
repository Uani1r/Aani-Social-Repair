import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { unchangedPhotoItem, type PhotoPublishItem } from './photoPublish';

// انهيار نشر منشور الصورة على Android: شاشة المعاينة كانت تُمرّر File عارياً
// بدل عنصر `{ file, dataUrl }`، فيقرأ Shell من العنصر `image.file` = undefined
// وينشئ URL.createObjectURL(undefined) أثناء الرسم ⇒ شاشة Error Boundary عند
// الضغط على «نشر». الاختبار يثبت شكل العنصر (وقت التشغيل) ومسار النشر كاملاً
// من المصدر: الرفع قبل الحفظ، والفشل لا يعلن نجاحاً، وإعادة المحاولة لا تكرر.

const srcDir = path.resolve(import.meta.dirname, '..');

function read(relative: string): string {
  return readFileSync(path.join(srcDir, relative), 'utf8');
}

const photoFile = (name: string) => new File([new Uint8Array([1, 2, 3])], name, { type: 'image/jpeg' });

test('صورة واحدة بلا قص: تُنشر بنفس الملف وبمعاينتها', () => {
  const file = photoFile('photo.jpg');
  const dataUrl = 'data:image/jpeg;base64,AAAA';
  const item = unchangedPhotoItem({ file, dataUrl });

  assert.equal(item.file, file, 'نفس الملف بلا قص وبلا إعادة ترميز');
  assert.equal(item.dataUrl, dataUrl, 'نفس معاينة الشاشة');
  assert.equal(item instanceof File, false, 'العنصر { file, dataUrl } لا File عارٍ');
});

test('عدة صور: كل ملف يعود في ترتيبه ولا ملف undefined', () => {
  const files = [photoFile('a.jpg'), photoFile('b.jpg'), photoFile('c.jpg')];
  const items = files.map((file, index) => unchangedPhotoItem({
    file,
    dataUrl: `data:image/jpeg;base64,${index}`,
  }));
  const published = items.map(item => item.file);

  assert.deepEqual(published, files, 'الترتيب والملفات كما اختارها المستخدم');
  assert.equal(published.every(file => file instanceof File), true, 'لا عنصر بلا ملف');
});

test('File عارٍ بدل العنصر: Shell يقرأ undefined (سبب الانهيار)', () => {
  // الشكل الذي كان يُمرَّر فعلاً قبل الإصلاح — يُثبِّت سبب الانهيار لا سلوكه.
  const legacy = [photoFile('legacy.jpg')] as unknown as PhotoPublishItem[];

  assert.deepEqual(legacy.map(item => item.file), [undefined], 'File عارٍ ⇒ image.file = undefined');
  assert.deepEqual(
    [unchangedPhotoItem({ file: photoFile('fixed.jpg'), dataUrl: 'data:image/jpeg;base64,B' })]
      .map(item => item.file instanceof File),
    [true],
    'العنصر الصحيح يعيد ملفاً حقيقياً',
  );
});

test('شاشة المعاينة تبني عنصر النشر ولا تُمرّر File عارياً', () => {
  const source = read('components/ImagePreviewModal.jsx');

  assert.equal(
    source.includes('croppedImages.push(images[index].file)'),
    false,
    'لا يُدفع File عارٍ إلى عناصر النشر',
  );
  assert.match(
    source,
    /croppedImages\.push\(unchangedPhotoItem\(images\[index\]\)\)/,
    'الصورة بلا قص تدخل كعنصر { file, dataUrl }',
  );
  assert.match(source, /croppedImages\.push\(await cropImage\(/, 'الصورة المقصوصة تعود عنصراً');
  assert.match(
    source,
    /return \{ file, dataUrl: await blobToDataUrl\(blob\) \}/,
    'cropImage يعيد العنصر نفسه { file, dataUrl }',
  );
  assert.match(source, /onPublish\(croppedImages\)/, 'النشر يستلم العناصر لا الملفات');
});

test('Shell يقرأ الملفات من العناصر ويبني روابطها منها', () => {
  const source = read('components/shell/Shell.tsx');

  assert.match(
    source,
    /handlePublish\(imagePostTags, destination, croppedImages\.map\(image => image\.file\), 'image'\)/,
    'النشر المباشر يمرّر ملفات العناصر',
  );
  assert.match(
    source,
    /const filePreviews = useMemo\(\s*\(\) => selectedFiles\.map\(\(file\) => \(\{ file, url: URL\.createObjectURL\(file\) \}\)\),/,
    'معاينات الملفات تُبنى من ملفات حقيقية',
  );
  assert.match(
    source,
    /const mediaObjectUrls = files\.map\(file => URL\.createObjectURL\(file\)\)/,
    'روابط الوسائط تُبنى من ملفات حقيقية',
  );
});

test('فشل الضغط لا يرفع الصورة الأصلية بصمت', () => {
  const upload = read('lib/storyUpload.ts');

  assert.match(
    upload,
    /uploadFile = await compressImage\(file, effectivePreset/,
    'صورة المنشور تُضغط دائماً قبل الرفع',
  );
  // لا فرع يبتلع فشل الضغط ويعيد الملف الأصلي بدل الرفض
  assert.doesNotMatch(upload, /catch[^{]*\{[^}]*uploadFile = file[,;]/, 'فشل الضغط لا يُستبدل بالأصل');
  assert.match(
    upload,
    /export function uploadMedia\(options: UploadOptions\): Promise<string> \{[\s\S]{0,80}safeExecute\(/,
    'الرفع يمر عبر safeExecute',
  );
  const errors = read('lib/appErrors.ts');
  assert.match(
    errors,
    /catch \(error\) \{\s*handleAppError\(operation, error, userMessage\);\s*throw error;/,
    'safeExecute يعيد رمي الخطأ فلا يكمل النشر بعده',
  );
});

test('فشل الرفع لا يحفظ منشوراً ناقصاً', () => {
  const source = read('components/shell/Shell.tsx');
  const uploadAt = source.indexOf('await Promise.all(uploadJobs.map(');
  const saveAt = source.indexOf("setPhase('حفظ المنشور في Supabase (posts.upsert)')");

  assert.ok(uploadAt > -1, 'الرفع مرحلة صريحة');
  assert.ok(saveAt > uploadAt, 'الحفظ لا يبدأ قبل انتهاء الرفع');
  assert.match(source, /uploadTracker\.markFailed\(jobKey\);\s*throw jobError;/, 'فشل ملف يُعاد كما هو');
});

test('فشل الحفظ لا يُعلن نجاحاً ويحفظ بيانات النموذج', () => {
  const source = read('components/shell/Shell.tsx');

  assert.match(
    source,
    /const message = toUserFacingPublishMessage\(error, timedOutNow\);[\s\S]{0,200}stage: 'failed'[\s\S]{0,300}setCreateError\(message\);/,
    'الفشل يُعلن في البطاقة والنموذج',
  );
  assert.doesNotMatch(
    source,
    /stage: 'failed'[\s\S]{0,300}finishComposerAfterSuccess\(\)/,
    'الفشل لا يغلق النموذج كنجاح',
  );
  assert.match(
    source,
    /\/\/ النافذة تبقى مفتوحة طوال الرفع والحفظ[\s\S]{0,200}لا تُصفَّر بيانات النموذج هنا/,
    'بيانات النموذج تبقى كي تُعاد المحاولة',
  );
});

test('إعادة المحاولة لا تنشئ منشوراً مكرراً', () => {
  const source = read('components/shell/Shell.tsx');

  assert.match(source, /posts'\)\.upsert\(payload, \{ onConflict: 'id' \}\)/, 'الكتابة upsert على المعرّف نفسه');
  assert.match(source, /const postId = composerPostIdRef\.current \?\? createPostId\(\);/, 'معرّف ثابت لجلسة الإنشاء');
  assert.match(source, /if \(await postRowExists\(\)\)/, 'فحص الصف قبل إعادة الإرسال');
  assert.match(source, /return Boolean\(result\?\.data\?\.id\);/, 'الفحص يقرأ المعرّف نفسه');
});

test('نجاح النشر يحدّث البطاقة وينظّف الروابط بلا انهيار', () => {
  const shell = read('components/shell/Shell.tsx');
  const pending = read('lib/pendingPosts.ts');

  assert.match(
    shell,
    /updatePendingPost\(postId, \{[\s\S]{0,120}'success',/,
    'بطاقة المنشور تُعلن النجاح بعد الحفظ',
  );
  assert.match(shell, /window\.setTimeout\(\(\) => \{\s*removePendingPost\(postId\);/, 'إزالة البطاقة بعد النجاح');
  assert.match(
    pending,
    /item\.objectUrls\.forEach\(url => URL\.revokeObjectURL\(url\)\)/,
    'روابط المعاينة المحلية تُحرَّر عند الإزالة',
  );
});
