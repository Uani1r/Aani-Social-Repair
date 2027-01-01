import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// انهيار شاشة إنشاء المنشور: نداء setter غير معرّف داخل المكوّن يرمي
// ReferenceError غير ملتقط، فيلتقطه معالج الأخطاء العام ويستبدل الشاشة بـ Error
// Boundary بدل رسالة داخل النافذة. الاختبار يقرأ المصدر نفسه ويتأكد أن كل setter
// مستعمل إما حالة React معلنة وإما دالة مستوردة، وأن صورة المنشور لا تعرض رابطاً
// مخزّناً ميتاً عند فشل التوقيع بل مساحة محايدة وضغطة إعادة محاولة.

const componentDir = path.resolve(import.meta.dirname, '..', 'components');

function read(relative: string): string {
  return readFileSync(path.join(componentDir, relative), 'utf8');
}

/** أسماء مستوردة (بما فيها ما بين أقواس على عدة أسطر). */
function importedNames(source: string): Set<string> {
  const names = new Set<string>();
  for (const match of source.matchAll(/import\s*\{([\s\S]*?)\}\s*from\s*'[^']+'/g)) {
    for (const part of match[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop() ?? '';
      if (name) names.add(name);
    }
  }
  return names;
}

/** setter حالة معلن بـ `const [value, setValue] = useState(...)`. */
function declaredStateSetters(source: string): Set<string> {
  const setters = new Set<string>();
  for (const match of source.matchAll(/const\s*\[\s*[A-Za-z0-9_]+\s*,\s*(set[A-Za-z0-9_]+)\s*\]\s*=\s*useState/g)) {
    setters.add(match[1]);
  }
  return setters;
}

/** setter معلن كدالة محلية: `const setX = ...`. */
function declaredLocalSetters(source: string): Set<string> {
  const setters = new Set<string>();
  for (const match of source.matchAll(/const\s+(set[A-Za-z0-9_]+)\s*=/g)) {
    setters.add(match[1]);
  }
  return setters;
}

/**
 * دوال المنصّة (المؤقتات وغيرها) تُستدعى باسمها العام، وليست setters للمكوّن.
 * تُعرف من البيئة نفسها، فلا قائمة استثناءات يدوية تخفي setter حقيقياً.
 */
function isPlatformGlobal(name: string): boolean {
  return name in globalThis;
}

test('ImagePreviewModal: كل setter مستعمل معرّف أو مستورد', () => {
  const source = read('ImagePreviewModal.jsx');
  // النداء المستقل وحده setter للمكوّن: `setX(` في بداية تعبير.
  // النداء على عضو (`ref.setX(`، `setPortraitCapture`) ليس setter للحالة.
  const used = [...source.matchAll(/(?<![\w.$])(set[A-Z][A-Za-z0-9_]*)\s*\(/g)]
    .map(match => match[1])
    .filter(name => !isPlatformGlobal(name));
  assert.ok(used.length > 0, 'لا setters في الملف؟ الملف تغيّر كثيراً');

  const known = new Set([
    ...importedNames(source),
    ...declaredStateSetters(source),
    ...declaredLocalSetters(source),
  ]);
  const missing = [...new Set(used)].filter(name => !known.has(name));
  assert.deepEqual(missing, [], `setter بلا تعريف (ReferenceError عند التنفيذ): ${missing.join(', ')}`);
});

test('ImagePreviewModal: خطأ بحث الإشارة يُكتب في tagError المعلن', () => {
  const source = read('ImagePreviewModal.jsx');
  assert.equal(source.includes('setMentionError'), false, 'setMentionError غير معلن في المكوّن');
  assert.match(source, /const \[tagError, setTagError\] = useState/, 'tagError معلن');
});

test('PostImagePreview: الفشل مساحة مرئية وإعادة محاولة بلا رابط مخزّن', () => {
  const source = read('PostImagePreview.tsx');
  // لا رجوع إلى الرابط المخزّن عند فشل التوقيع.
  assert.equal(source.includes('absoluteSrc'), false, 'لا fallback إلى رابط مخزّن ميت');
  assert.match(source, /resolveMediaUrl\(src\)/, 'التوقيع هو المصدر');
  assert.match(source, /\[nonce, setNonce\] = useState/, 'إعادة المحاولة بعداد');
  assert.match(
    source,
    /\[src, nonce, loading\]/,
    'تغيير المصدر أو عداد إعادة المحاولة أو نمط التحميل يعيد ضبط مراقب التوقيع',
  );
  assert.match(source, /data-aani-media-state="failed"/, 'الفشل معلن');
  assert.match(source, /data-aani-media-state="pending"/, 'الانتظار معلن');
  // الانتظار يعرض نص تحميل، والفشل وحده يعرض نص الفشل.
  assert.match(source, /MEDIA_LOADING_LABEL/, 'نص الانتظار معرّف ومستعمل');
  assert.match(
    source,
    /data-aani-media-state="pending"[\s\S]*?MEDIA_LOADING_LABEL/,
    'حالة الانتظار تعرض نص التحميل لا نص الفشل',
  );
  assert.match(
    source,
    /data-aani-media-state="failed"[\s\S]*?MEDIA_FAILED_LABEL/,
    'حالة الفشل تعرض نص الفشل',
  );
});

test('PostImagePreview: إعادة المحاولة تمسح حالة الفشل ثم تطلب التوقيع', () => {
  const source = read('PostImagePreview.tsx');

  // المسح من mediaAccess نفسه: لا نسخة ثانية من منطق التهدئة داخل المكوّن.
  assert.match(
    source,
    /import\s*\{[^}]*forgetMediaFailure[^}]*\}\s*from\s*'@\/lib\/mediaAccess'/,
    'إعادة المحاولة تستعمل forgetMediaFailure من mediaAccess',
  );

  const failedAt = source.indexOf('data-aani-media-state="failed"');
  const forgetAt = source.indexOf('forgetMediaFailure(src)');
  const retryAt = source.indexOf('setNonce(value => value + 1)');
  assert.ok(failedAt > -1, 'حالة الفشل معلنة');
  assert.ok(forgetAt > failedAt, 'المسح داخل زر إعادة المحاولة وحده');
  assert.ok(retryAt > -1, 'إعادة المحاولة تطلب التوقيع من جديد');
  // المسح قبل الطلب: بدونه تردّ تهدئة 30 ثانية إعادة المحاولة بلا محاولة فعلية.
  assert.ok(forgetAt < retryAt, 'المسح قبل الطلب لا بعده');
});
