import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  IDENTITY_NAME_CLASS,
  IDENTITY_USERNAME_CLASS,
  POST_TEXT_CLASS,
  postTextMaxHeight,
  postTextNeedsMore,
  textDirectionOf,
} from './textLayout';

// اقتطاع الأسماء والنصوص: الاسم كان truncate (ellipsis) في سطر واحد، وشارة
// التوثيق وزر الخيارات يزاحمانه، ونص المنشور يُقصّ بسقف ارتفاع ثابت. الاختبار
// يثبت عقد التنسيق وقت التشغيل (بلا متصفح) ثم يستعمل المكوّنات نفسها هذا العقد.

const srcDir = path.resolve(import.meta.dirname, '..');

function read(relative: string): string {
  return readFileSync(path.join(srcDir, relative), 'utf8');
}

test('الاسم: يلتف كاملاً بلا اقتطاع ولا ellipsis', () => {
  assert.equal(/\btruncate\b/.test(IDENTITY_NAME_CLASS), false, 'لا truncate على الاسم');
  assert.equal(/text-ellipsis|text-overflow/.test(IDENTITY_NAME_CLASS), false, 'لا ellipsis');
  assert.match(IDENTITY_NAME_CLASS, /\bmin-w-0\b/, 'يُسمح بالانضغاط داخل Flex');
  assert.match(IDENTITY_NAME_CLASS, /\bwhitespace-normal\b/, 'الالتفاف مسموح');
  assert.match(IDENTITY_NAME_CLASS, /\bbreak-words\b/, 'الكلمات الطويلة تلتف');
});

test('اسم عربي قصير', () => {
  assert.equal(textDirectionOf('علي'), 'rtl');
});

test('اسم عربي طويل جداً', () => {
  const longName = 'عبد الرحمن محمد عبد الله الجبوري الأكبر';
  assert.equal(textDirectionOf(longName), 'rtl');
  // الطول لا يغيّر العقد: الاسم يبقى ملتفاً كاملاً.
  assert.equal(IDENTITY_NAME_CLASS.includes('truncate'), false);
});

test('اسم إنجليزي طويل', () => {
  assert.equal(textDirectionOf('Maximilian Alexander Montgomery'), 'ltr');
});

test('اسم مختلط: عربي وإنجليزي وأرقام', () => {
  assert.equal(textDirectionOf('علي Ali 2000'), 'auto');
});

test('اسم بأرقام فقط', () => {
  assert.equal(textDirectionOf('2000'), 'auto', 'الأرقام وحدها لا تحدّد اتجاهاً');
});

test('شارة التوثيق بجانب الاسم: لا تُضغط ولا تُغطّى', () => {
  const css = read('index.css');
  const rule = css.match(/\.aani-verified-badge \{[^}]*\}/);
  assert.ok(rule, 'قاعدة الشارة موجودة');
  assert.match(rule[0], /flex-shrink:\s*0/, 'الشارة لا تنضغط');
  assert.match(rule[0], /vertical-align:\s*middle/, 'الشارة على سطر الاسم');

  const identity = read('components/UserIdentity.tsx');
  assert.equal((identity.match(/<VerifiedBadge \/>/g) ?? []).length, 1, 'شارة واحدة بعد الاسم');
  assert.match(identity, /visibleUsername && \(/, 'اسم المستخدم سطر مستقل');
});

test('اسم المستخدم @ سطر مستقل ويُختصر وحده', () => {
  assert.match(IDENTITY_USERNAME_CLASS, /\btruncate\b/, 'اسم المستخدم قد يُختصر');
  assert.match(IDENTITY_USERNAME_CLASS, /\bmin-w-0\b/, 'يُسمح بانضغاطه');
  assert.equal(IDENTITY_USERNAME_CLASS.includes('break-words'), false, 'سطر واحد للـhandle');
});

test('نص منشور من سطر واحد: بلا «عرض المزيد» وبلا سقف', () => {
  assert.equal(postTextNeedsMore(21, 21, 6), false, 'سطر واحد لا يُقصّ');
  assert.equal(postTextMaxHeight({ collapsed: true, contentHeight: 21, lineHeight: 21, maxLines: 6 }), 21);
});

test('نص طويل من عدة فقرات: «عرض المزيد» ثم بلا سقف', () => {
  const contentHeight = 21 * 14;
  assert.equal(postTextNeedsMore(contentHeight, 21, 6), true, 'النص الأطول من 6 أسطر');
  assert.equal(
    postTextMaxHeight({ collapsed: true, contentHeight, lineHeight: 21, maxLines: 6 }),
    21 * 6 + 2,
    'الطي عند سقف الأسطر',
  );
  assert.equal(
    postTextMaxHeight({ collapsed: false, contentHeight, lineHeight: 21, maxLines: 6 }),
    null,
    'التوسيع بلا سقف: لا اقتطاع نهائي',
  );
});

test('نص فيه روابط وكلمات طويلة: يلتف ولا يتجاوز الشاشة', () => {
  assert.match(POST_TEXT_CLASS, /\bbreak-words\b/, 'الكلمات والروابط الطويلة تلتف');
  assert.match(POST_TEXT_CLASS, /\bwhitespace-pre-wrap\b/, 'فواصل أسطر المستخدم محفوظة');
  assert.equal(/(^|\s)truncate(\s|$)/.test(POST_TEXT_CLASS), false, 'نص المنشور لا يُقتطع');
});

test('نص فيه رموز تعبيرية: يُحسب كبقية النص بلا اقتطاع', () => {
  const contentHeight = 21 * 3;
  assert.equal(postTextNeedsMore(contentHeight, 21, 6), false);
  assert.equal(postTextMaxHeight({ collapsed: false, contentHeight, lineHeight: 21, maxLines: 6 }), null);
});

test('شاشة هاتف ضيقة: نص طويل يلتف أكثر فيحتاج «عرض المزيد»', () => {
  // نفس النص على شاشة ضيقة يرتفع أكثر (12 سطراً بدل 6)
  assert.equal(postTextNeedsMore(21 * 12, 21, 6), true);
  assert.equal(postTextNeedsMore(21 * 5, 21, 6), false);
});

test('تكبير الخط إلى 200%: السقف يتضاعف ولا يُقصّ النص', () => {
  const normal = postTextMaxHeight({ collapsed: true, contentHeight: 21 * 20, lineHeight: 21, maxLines: 6 });
  const zoomed = postTextMaxHeight({ collapsed: true, contentHeight: 42 * 20, lineHeight: 42, maxLines: 6 });
  assert.equal(normal, 21 * 6 + 2);
  assert.equal(zoomed, 42 * 6 + 2, 'السقف يتبع ارتفاع السطر الفعلي');
  assert.equal(zoomed! > normal!, true);
  assert.equal(postTextMaxHeight({ collapsed: false, contentHeight: 42 * 20, lineHeight: 42, maxLines: 6 }), null);
});

test('UserIdentity يستعمل العقد المشترك ولا يقتطع الاسم', () => {
  const source = read('components/UserIdentity.tsx');

  assert.match(source, /IDENTITY_NAME_CLASS/, 'الاسم يستعمل فئات التنسيق المشتركة');
  assert.match(source, /const nameDirection = textDirectionOf\(/, 'الاتجاه يُحسب من الاسم نفسه');
  assert.match(source, /dir=\{nameDirection\}/, 'dir من الاسم لا ثابت rtl');
  assert.equal(
    /nameClassName\}[^`]*truncate/.test(source),
    false,
    'لا truncate في مساحة الاسم الأساسية',
  );
});

test('ExpandablePostText لا يضع سقفاً بعد التوسيع', () => {
  const source = read('components/ExpandablePostText.tsx');

  assert.match(source, /POST_TEXT_CLASS/, 'النص يستعمل فئات التنسيق المشتركة');
  assert.match(source, /postTextMaxHeight\(/, 'السقف من الحساب المختبَر');
  assert.match(source, /postTextNeedsMore\(/, 'زر «عرض المزيد» من الحساب المختبَر');
  assert.doesNotMatch(source, /lineMetrics\.contentHeight : /, 'لم يبقَ سقف مباشر في المكوّن');
});

test('اسم التعليق يلتف بدل ellipsis في CSS المشترك', () => {
  const css = read('index.css');
  const rule = css.match(/\.comment-author-identity > \.comment-author-name \{[^}]*\}/);
  assert.ok(rule, 'قاعدة اسم التعليق موجودة');

  assert.equal(/text-overflow:\s*ellipsis/.test(rule[0]), false, 'لا ellipsis في اسم التعليق');
  assert.equal(/white-space:\s*nowrap/.test(rule[0]), false, 'الاسم قد ينتقل لسطر ثانٍ');
  assert.match(rule[0], /overflow-wrap:\s*(anywhere|break-word)/, 'الكلمات الطويلة تلتف');
});

test('اسم الريل يلتف ولا يخرج من الشاشة', () => {
  const css = read('index.css');
  const rule = css.match(/\.reel-account-name \{[^}]*\}/);
  assert.ok(rule, 'قاعدة اسم الريل موجودة');
  assert.equal(/white-space:\s*nowrap/.test(rule[0]), false, 'لا منع التفاف في الريل');
  assert.match(rule[0], /overflow-wrap:\s*(anywhere|break-word)/, 'الكلمات الطويلة تلتف');
});

test('لوحة مشاهدي القصة لا تقتطع الاسم', () => {
  const source = read('components/story/StoryViewersPanel.tsx');
  const nameProp = source.match(/nameClassName="([^"]*)"/);
  assert.ok(nameProp, 'اسم المشاهد يستعمل nameClassName');
  assert.equal(nameProp[1].split(/\s+/).includes('truncate'), false, 'بلا truncate على اسم المشاهد');
});

test('تاريخ المنشور لا يزاحم الاسم ولا زر الخيارات', () => {
  const source = read('components/FeedPostCard.tsx');
  const time = source.match(/<time className="([^"]*)"[^>]*>\{formatDate\(post\.created_at\)\}/);
  assert.ok(time, 'تاريخ المنشور موجود');
  assert.match(time[1], /\bshrink-0\b/, 'التاريخ لا ينضغط على الاسم');
  assert.equal(time[1].includes('translate-x-2'), false, 'بلا إزاحة تسبب التداخل');
});
