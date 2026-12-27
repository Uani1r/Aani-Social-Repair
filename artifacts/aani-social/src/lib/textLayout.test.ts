import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  IDENTITY_BADGE_GAP_PX,
  IDENTITY_NAME_CLASS,
  IDENTITY_USERNAME_CLASS,
  NAME_MIN_FONT_SIZE_PX,
  NAME_BASE_FONT_SIZE_PX,
  POST_TEXT_CLASS,
  fitNameFontSize,
  nameScrollAccessibleLabel,
  planNameFit,
  postTextMaxHeight,
  postTextNeedsMore,
  textDirectionOf,
} from './textLayout';
import {
  MAX_LENGTH_NAME,
  MAX_NAME_LENGTH,
  NAME_FIT_CASES,
} from '../test/nameFitFixture';
import {
  makeCallPeerFromProfile,
  makeCallPeerFromSignal,
  resolveIncomingCallPeer,
  type CallPeerProfile,
} from './callPeer';

// الاسم: سطر واحد دائماً — لا التفاف إلى سطرين ولا truncate/ellipsis ولا قصّ.
// إن لم يتسع بجانب العناصر المجاورة أخذ عرض السطر كاملاً، وإن لم يتسع حتى
// بعرض السطر كاملاً صغّر الخط تدريجياً إلى أن يتسع كاملاً في سطر واحد (قياس
// فعلي في FitSingleLineName). ونص المنشور لا يُقتطع بعد «عرض المزيد».

const srcDir = path.resolve(import.meta.dirname, '..');

function read(relative: string): string {
  return readFileSync(path.join(srcDir, relative), 'utf8');
}

test('الاسم: سطر واحد دائماً بلا اقتطاع ولا ellipsis ولا التفاف', () => {
  assert.equal(/\btruncate\b/.test(IDENTITY_NAME_CLASS), false, 'لا truncate على الاسم');
  assert.equal(/text-ellipsis|text-overflow/.test(IDENTITY_NAME_CLASS), false, 'لا ellipsis');
  assert.equal(/\boverflow-hidden\b/.test(IDENTITY_NAME_CLASS), false, 'لا قصّ للاسم');
  assert.match(IDENTITY_NAME_CLASS, /\bmin-w-0\b/, 'يُسمح بالانضغاط داخل Flex');
  assert.match(IDENTITY_NAME_CLASS, /\bwhitespace-nowrap\b/, 'سطر واحد بلا التفاف');
  assert.equal(/\bwhitespace-normal\b/.test(IDENTITY_NAME_CLASS), false, 'لا التفاف إلى سطر ثانٍ');
});

test('اسم عربي قصير', () => {
  assert.equal(textDirectionOf('علي'), 'rtl');
});

test('اسم عربي طويل جداً', () => {
  const longName = 'عبد الرحمن محمد عبد الله الجبوري الأكبر';
  assert.equal(textDirectionOf(longName), 'rtl');
  // الطول لا يغيّر العقد: الاسم يبقى كاملاً في سطر واحد بلا اقتطاع.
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
  // الشارة مجاورة للاسم خارج صندوق التمرير (لا داخل `FitSingleLineName`)، فلا
  // تُمرَّر مع الاسم الطويل فتغيب عن الشاشة.
  assert.match(
    identity,
    /<\/FitSingleLineName>\s*\{showBadge \? \(/,
    'الشارة خارج صندوق تمرير الاسم',
  );
  assert.match(identity, /visibleUsername && \(/, 'اسم المستخدم سطر مستقل');
});

test('اسم المستخدم @ سطر مستقل كامل بلا اقتطاع', () => {
  assert.equal(/\btruncate\b/.test(IDENTITY_USERNAME_CLASS), false, 'اسم المستخدم @ لا يُقتطع');
  assert.match(IDENTITY_USERNAME_CLASS, /\bmin-w-0\b/, 'يُسمح بانضغاطه');
  assert.equal(IDENTITY_USERNAME_CLASS.includes('break-words'), false, 'سطر واحد للـhandle');
  const identity = read('components/UserIdentity.tsx');
  assert.match(identity, /<FitSingleLineName[\s\S]*user-identity-username/, 'المعرّف @ يستعمل المكوّن المشترك أيضاً');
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

test('اسم التعليق كامل في سطر واحد بلا ellipsis', () => {
  const css = read('index.css');
  const rule = css.match(/\.comment-author-line \.comment-author-name \{[^}]*\}/);
  assert.ok(rule, 'قاعدة اسم التعليق موجودة');

  assert.equal(/text-overflow:\s*ellipsis/.test(rule[0]), false, 'لا ellipsis في اسم التعليق');
  assert.match(rule[0], /white-space:\s*nowrap/, 'الاسم في سطر واحد بلا التفاف');
  const item = read('components/CommentItem.tsx');
  assert.match(item, /<UserIdentity[\s\S]*nameClassName="comment-author-name"/, 'اسم التعليق يستعمل الهوية المشتركة');
});

test('اسم الريل في سطر واحد ويصغر خطه ولا يخرج من الشاشة', () => {
  const css = read('index.css');
  const rule = css.match(/\.reel-account-name \{[^}]*\}/);
  assert.ok(rule, 'قاعدة اسم الريل موجودة');
  assert.match(rule[0], /white-space:\s*nowrap/, 'سطر واحد للاسم في الريل');
  assert.equal(/text-overflow:\s*ellipsis/.test(rule[0]), false, 'لا ellipsis في الريل');
  assert.equal(/\boverflow:\s*hidden/.test(rule[0]), false, 'لا قصّ في الريل');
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


test('حجم خط الاسم يصغر تلقائياً بقدر طوله والمساحة المتاحة ولا ينزل عن 11px', () => {
  // اسم عربي قصير: يتسع بالحجم الأساسي بلا تصغير.
  assert.equal(fitNameFontSize({ baseFontSize: 14, contentWidth: 90, availableWidth: 300 }), 14);
  // اسم عربي طويل: يصغر بنسبة العرضين (14 × 260 ÷ 280 = 13).
  assert.equal(fitNameFontSize({ baseFontSize: 14, contentWidth: 280, availableWidth: 260 }), 13);
  // اسم طويل جداً على مساحة ضيقة: لا يُضغط دون الحد الأدنى المقروء (11px).
  assert.equal(
    fitNameFontSize({ baseFontSize: 14, contentWidth: 400, availableWidth: 250 }),
    NAME_MIN_FONT_SIZE_PX,
  );
  // اسم إنجليزي طويل جداً على شاشة ضيقة: الحد الأدنى المقروء نفسه.
  assert.equal(
    fitNameFontSize({ baseFontSize: 15, contentWidth: 900, availableWidth: 120 }),
    NAME_MIN_FONT_SIZE_PX,
  );
  assert.equal(NAME_MIN_FONT_SIZE_PX, 11, 'الحد الأدنى المقروء والفعلي 11px');
  // اسم مختلط عربي وإنجليزي: الحساب نفسه (الطول والعرض لا اللغة).
  assert.equal(fitNameFontSize({ baseFontSize: 14, contentWidth: 210, availableWidth: 180 }), 12);
  // حتى لو مُرّر حد أدنى أصغر: لا ينزل الحجم أبداً عن 11px (لا 2px ولا غير مقروء).
  for (const minFontSize of [2, 5, 8, 10, 11]) {
    const size = fitNameFontSize({
      baseFontSize: 14,
      contentWidth: 5000,
      availableWidth: 120,
      minFontSize,
    });
    assert.equal(size >= NAME_MIN_FONT_SIZE_PX, true, `لا حجم غير مقروء (minFontSize=${minFontSize})`);
    assert.equal(size, NAME_MIN_FONT_SIZE_PX);
  }
  // قبل القياس (عرض صفري): يبقى الحجم الأساسي.
  assert.equal(fitNameFontSize({ baseFontSize: 14, contentWidth: 0, availableWidth: 0 }), 14);
});

test('خطة الاسم: سطر واحد، ثم السطر كاملاً، ثم تصغير حتى 11px، ثم تمرير أفقي بلا قصّ', () => {
  // قصير: يتسع في مساحته الحالية بجانب المجاور ⇒ سطر واحد بالحجم الأساسي.
  assert.deepEqual(
    planNameFit({
      baseFontSize: 14,
      fullWidth: 90,
      singleLineWidth: 300,
      fullRowWidth: 300,
    }),
    { mode: 'single-line', fontSize: 14 },
  );

  // لا يتسع بجانب التاريخ/الأزرار، لكنه يتسع بعرض السطر كاملاً ⇒ سطر كامل
  // بالحجم الأساسي (العناصر المجاورة تنزل إلى سطر آخر).
  const full = planNameFit({
    baseFontSize: 14,
    fullWidth: 300,
    singleLineWidth: 200,
    fullRowWidth: 320,
  });
  assert.equal(full.mode, 'full-width');
  assert.equal(full.fontSize, 14);

  // لا يتسع حتى بعرض السطر كاملاً بالحجم الأساسي ⇒ يأخذ السطر كاملاً ويصغر
  // الخط إلى أن يتسع، ولا ينزل عن 11px. (14 × 320 ÷ 620 = 7.2 < 11 ⇒ 11px
  // وعرضه 487px > 320px ⇒ تمرير أفقي بلا قصّ ولا حذف.)
  const fitted = planNameFit({
    baseFontSize: 14,
    fullWidth: 620,
    singleLineWidth: 180,
    fullRowWidth: 320,
  });
  assert.equal(fitted.mode, 'scroll');
  assert.equal(fitted.fontSize, NAME_MIN_FONT_SIZE_PX);
  assert.equal(fitted.mode === ('wrapped' as string), false, 'لا حالة التفاف أبداً');

  // 340 × 320 ÷ 340 = 0.94 ⇒ 13.17 ⇒ 13px، وعرضه 315.7px ≤ 320px ⇒ سطر كامل 13px.
  const smaller = planNameFit({
    baseFontSize: 14,
    fullWidth: 340,
    singleLineWidth: 180,
    fullRowWidth: 320,
  });
  assert.equal(smaller.mode, 'full-width');
  assert.equal(smaller.fontSize, 13);
  assert.equal(smaller.fontSize >= NAME_MIN_FONT_SIZE_PX, true);

  // اسم طويل جداً في مساحة ضيقة: لا ينزل عن 11px، والتمرير الأفقي يحفظه كاملاً.
  const tight = planNameFit({
    baseFontSize: 20,
    fullWidth: 900,
    singleLineWidth: 200,
    fullRowWidth: 240,
  });
  assert.equal(tight.mode, 'scroll');
  assert.equal(tight.fontSize, NAME_MIN_FONT_SIZE_PX);
  assert.equal(tight.fontSize < NAME_MIN_FONT_SIZE_PX, false);
  const extreme = planNameFit({
    baseFontSize: 14,
    fullWidth: 5000,
    singleLineWidth: 120,
    fullRowWidth: 240,
  });
  assert.equal(extreme.mode, 'scroll');
  assert.equal(extreme.fontSize, NAME_MIN_FONT_SIZE_PX, 'الحد المقروء 11px لا 2px');
  assert.equal(extreme.fontSize === 2, false, 'لا تصغير إلى 2px');

  // حد أدنى أصغر يُمرَّر: لا ينزل عن 11px أبداً.
  const forcedSmall = planNameFit({
    baseFontSize: 14,
    minFontSize: 2,
    fullWidth: 5000,
    singleLineWidth: 120,
    fullRowWidth: 240,
  });
  assert.equal(forcedSmall.mode, 'scroll');
  assert.equal(forcedSmall.fontSize, NAME_MIN_FONT_SIZE_PX);

  // فيض دون بكسل واحد عند الحد المقروء (WebKit يُقرّب scrollWidth إلى عدد
  // صحيح): يبقى سطراً كاملاً بلا وضع تمرير فارغ وبلا قصّ.
  const subpixel = planNameFit({
    baseFontSize: 15,
    fullWidth: 189,
    singleLineWidth: 100,
    fullRowWidth: 138,
  });
  assert.equal(subpixel.mode, 'full-width');
  assert.equal(subpixel.fontSize, NAME_MIN_FONT_SIZE_PX);

  // لا مساحة مقاسة بعد: لا قرار متسرّع بالتفريغ أو القصّ.
  assert.deepEqual(
    planNameFit({
      baseFontSize: 14,
      fullWidth: 400,
      singleLineWidth: 0,
      fullRowWidth: 0,
    }),
    { mode: 'single-line', fontSize: 14 },
  );

  // نص قارئ الشاشة لوضع التمرير يحمل الاسم كاملاً وإرشاد السحب.
  const label = nameScrollAccessibleLabel('عبد الرحمن محمد عبد الله الجبار الجبوري الأكبر');
  assert.match(label, /عبد الرحمن محمد عبد الله الجبار الجبوري الأكبر/);
  assert.match(label, /اسحب أفقياً/);
});

test('حالة أقصى طول: 120 محرفاً فعلاً بلا مسافات (لا 94)', () => {
  assert.equal(MAX_NAME_LENGTH, 120);
  assert.equal(MAX_LENGTH_NAME.length, 120, 'النص الحقيقي 120 محرفاً');
  assert.equal(/\s/.test(MAX_LENGTH_NAME), false, 'بلا مسافات');
  const maxCase = NAME_FIT_CASES.find((item) => item.id === 'max-length');
  assert.ok(maxCase, 'حالة max-length موجودة');
  assert.equal(maxCase.name.length, 120, 'الحالة نفسها 120 محرفاً');
  // الحالات تغطي العربية والإنجليزية والمختلطة والأرقام والمسافات وبلا مسافات.
  const names = NAME_FIT_CASES.map((item) => item.name);
  assert.equal(names.some((name) => /\s/.test(name) && /[\u0600-\u06FF]/.test(name)), true, 'عربي بمسافات');
  assert.equal(names.some((name) => /^[A-Za-z ]+$/.test(name)), true, 'إنجليزي');
  assert.equal(names.some((name) => /[\u0600-\u06FF]/.test(name) && /[A-Za-z]/.test(name) && /\d/.test(name)), true, 'مختلط بأرقام');
  assert.equal(names.some((name) => !/\s/.test(name) && name.length >= 40), true, 'طويل بلا مسافات');
  assert.equal(NAME_BASE_FONT_SIZE_PX, 14);
});

test('المكوّن المشترك: قياس فعلي وخطة تخطيط تمنع الالتفاف والقصّ والخروج عن الشاشة', () => {
  const fit = read('components/FitSingleLineName.tsx');
  assert.match(fit, /content\.scrollWidth/, 'قياس عرض المحتوى فعلي');
  assert.match(fit, /box\.clientWidth/, 'قياس المساحة المتاحة فعلي');
  assert.match(fit, /ResizeObserver/, 'إعادة القياس عند تغيّر المساحة');
  assert.match(fit, /planNameFit\(/, 'القرار من الخطة المختبَرة');
  assert.match(fit, /flexBasis = '100%'/, 'الاسم يأخذ السطر كاملاً فعلياً');
  assert.match(fit, /NAME_ROW_ATTR/, 'العناصر المجاورة تنتقل لسطر آخر');
  assert.match(fit, /whiteSpace = 'nowrap'/, 'سطر واحد دائماً بلا التفاف');
  assert.match(fit, /overflowWrap = 'normal'/, 'بلا كسر الكلمات للتفاف');
  assert.match(fit, /FIT_STEPS/, 'تصغير تدريجي بخطوات عند الحاجة');
  assert.match(fit, /NAME_MIN_FONT_SIZE_PX/, 'الحد المقروء 11px هو الحد الفعلي');
  assert.equal(/NAME_HARD_MIN_FONT_SIZE_PX/.test(fit), false, 'لا حد تقني 2px');
  assert.equal(/\bwrapped\b/.test(fit), false, 'لا حالة التفاف في المكوّن');
  assert.equal(/\btruncate\b/.test(fit), false, 'لا truncate');
  assert.equal(/text-overflow|ellipsis/.test(fit), false, 'لا ellipsis');
  assert.equal(/overflow-hidden|overflow:\s*hidden/.test(fit), false, 'لا قصّ');
  assert.equal(/white-space:\s*normal/.test(fit), false, 'لا التفاف');
  // الحد الأدنى 11px: الحلقة تتوقف عنده ولا تنزل إلى 2px.
  assert.match(fit, /if \(size <= NAME_MIN_FONT_SIZE_PX\) break;/);
  assert.match(fit, /Math\.max\(\s*NAME_MIN_FONT_SIZE_PX/);
  // fallback التمرير الأفقي: صندوق قابل للمس، ونص متاح لقارئ الشاشة.
  assert.match(fit, /mode === 'scroll'/);
  assert.match(fit, /box\.style\.overflowX = 'auto'/);
  assert.match(fit, /box\.style\.touchAction = 'pan-x'/);
  assert.match(fit, /nameScrollAccessibleLabel\(text\)/);
  assert.match(fit, /aria-label=\{scrollLabel\}/);
  assert.equal(/aria-hidden=\{scrollable/.test(fit), false, 'لا إخفاء لمحتوى الاسم عن قارئ الشاشة');
  assert.match(fit, /tabIndex=\{scrollable \? 0 : undefined\}/);
  // إبلاغ الأب عند كل تغيّر فعلي، بما فيه مسار العرض الصفري.
  assert.match(fit, /const commitMode = useCallback/);
  assert.match(fit, /commitMode\('single-line'\)/);
  assert.match(fit, /onFitModeChangeRef\.current\?\.\(mode\)/);
  // إعادة القياس بلا ResizeObserver: مستمعات الحجم والاتجاه وجاهزية الخطوط دائماً.
  assert.match(fit, /window\.addEventListener\('resize', scheduleMeasure\)/);
  assert.match(fit, /window\.addEventListener\('orientationchange', scheduleMeasure\)/);
  assert.match(fit, /fonts\?\.ready\?\.then\(\(\) => scheduleMeasure\(\)/);
  assert.match(fit, /if \(typeof ResizeObserver !== 'undefined' && boxRef\.current\)/);
  // إدارة الحاوية المشتركة: تُحرَّر الحصة عند انتقال الصف وعند الإزالة.
  assert.match(fit, /previousChild && previousChild !== child/);
  assert.match(fit, /setSharedChildFullWidth\(previousChild, box, false\)/);
  // قياس العناصر المجاورة يشمل الحشو والهوامش والفواصل.
  assert.match(fit, /rowContentWidth\(row\)/);
  assert.match(fit, /siblingOuterWidth\(sibling\)/);
  assert.match(fit, /Number\.parseFloat\(style\.marginLeft\)/);
  assert.match(fit, /Number\.parseFloat\(rowStyle\.columnGap\)/);

  const identity = read('components/UserIdentity.tsx');
  assert.match(identity, /FitSingleLineName/, 'الاسم يستعمل القياس المشترك');
  assert.match(identity, /onFitModeChange=/, 'حالة السطر من المكوّن نفسه');
  assert.match(identity, /nameFitMode !== 'single-line'/, 'العنصر المجاور ينزل عند السطر الكامل');
  assert.match(identity, /data-trailing-below=/, 'حالة النزول معلنة');
  assert.match(identity, /NAME_ROW_ATTR/, 'صفّ الاسم معلَّم لنقل التاريخ لسطر آخر');
  assert.equal(/break-words/.test(identity), false, 'لا التفاف داخل الاسم');
  // أسماء الناشرين والمشار إليهم في المنشورات، وأسماء الريلز: المكوّن المشترك نفسه.
  const header = read('components/PostHeaderIdentity.tsx');
  assert.match(header, /trailing\?: ReactNode/, 'العنصر المجاور في رأس المنشور');
  assert.match(header, /nameText = primaryName/, 'نص الاسم يشمل المشار إليهم');
  const feed = read('components/FeedPostCard.tsx');
  assert.match(feed, /trailing=\{isMainFeedVideo \?/, 'تاريخ المنشور عنصر مجاور للاسم');
  const reel = read('components/ReelSlide.tsx');
  assert.match(reel, /trailing=\{\(trailingAccountControl \|\| showCreatedAt\)/, 'تاريخ الريل عنصر مجاور للاسم');
});

test('كل مواضع أسماء المستخدمين في التطبيق تستعمل الحل المشترك (بلا اقتطاع أو التفاف)', () => {
  const nameFiles = [
    'components/CommentItem.tsx',
    'components/comments/CommentComposer.tsx',
    'components/CustomAllowedCommentersModal.tsx',
    'components/comments/CommentMentionSuggestions.tsx',
    'components/CloseFriendsSheet.tsx',
    'components/FollowListView.tsx',
    'components/FollowRequestsSection.tsx',
    'components/LikesListSheet.tsx',
    'components/NearbyUsersSheet.tsx',
    'components/NotificationsModal.tsx',
    'components/FeedPostCard.tsx',
    'components/CallManager.tsx',
    'components/PostHeaderIdentity.tsx',
    'components/ReelSlide.tsx',
    'components/SharedPostPreview.tsx',
    'components/SoundDetailSheet.tsx',
    'components/SoundPickerSheet.tsx',
    'components/StoryCreationEditor.tsx',
    'components/StoryDmCard.tsx',
    'components/StoryMentionPicker.tsx',
    'components/VideoPreviewModal.tsx',
    'components/ImagePreviewModal.jsx',
    'components/story/StoryHeader.tsx',
    'components/story/StoryViewersPanel.tsx',
    'components/share/ShareRecipientList.tsx',
    'pages/MessagesPage.tsx',
    'pages/ProfilePage.tsx',
    'pages/SearchPage.tsx',
    // لوحة الإدارة: صفوف الحسابات والطعون والبلاغات وتفاصيلها — الاسم الكامل
    // بمكوّن السطر الواحد المشترك، وبلا قصّ ولا ellipsis في CSS اللوحة.
    'features/admin-panel/components/console/AccountsSection.tsx',
    'features/admin-panel/components/console/AppealsSection.tsx',
    'features/admin-panel/components/console/ReportsSection.tsx',
    'features/admin-panel/components/console/ProblemReportsSection.tsx',
    'features/admin-panel/components/console/MessagesReviewSection.tsx',
    'features/admin-panel/components/console/ContentSection.tsx',
    'features/admin-panel/components/console/AuditSection.tsx',
    'features/admin-panel/components/console/RolesSection.tsx',
    'features/admin-panel/components/suspension/SuspensionIdentity.tsx',
  ];
  for (const file of nameFiles) {
    const source = read(file);
    assert.match(
      source,
      /FitSingleLineName|UserIdentity/,
      `${file}: اسم بلا مكوّن السطر الواحد المشترك`,
    );
  }
  // شريط القصص استثناء مقصود: مساحة الاسم الثابتة والضيقة تستعمل عرضاً محلياً
  // بسيطاً بلا قياس أو تصغير، وبلا شارة توثيق بجانب الاسم قبل فتح القصة.
  const storiesStrip = read('components/stories/StoriesStrip.tsx');
  assert.match(storiesStrip, /unified-story-name/, 'شريط القصص يعرض الاسم بمحتواه المحلي الثابت');
  assert.equal(/UserIdentity|FitSingleLineName/.test(storiesStrip), false, 'شريط القصص لا يستعمل تخطيط الاسم العام');
  assert.equal(/VerifiedBadge/.test(storiesStrip), false, 'شريط القصص بلا شارة توثيق');
  // مواضع كانت تقتطع الاسم أو تلفّه صراحةً لم يبق فيها ذلك.
  assert.equal(read('components/ProfileHighlightsManager.tsx').includes('max-w-[58vw] truncate'), false);
  assert.equal(read('components/FollowRequestsSection.tsx').includes('truncate text-[16px] font-bold'), false);
  assert.equal(read('components/LikesListSheet.tsx').includes('whitespace-normal break-words'), false);
  assert.equal(read('components/story/StoryHeader.tsx').includes('truncate">{displayName(currentStory.author)}'), false);
  const messages = read('pages/MessagesPage.tsx');
  assert.equal(messages.includes('messages-archive-name">{displayName'), false, 'اسم الأرشيف يقتطع');
  assert.equal(messages.includes('messages-chat-name">{displayName'), false, 'اسم المحادثة يقتطع');
});

test('صف الاسم يلتف فعلياً: الاسم يأخذ السطر كاملاً وتنزل العناصر المجاورة', () => {
  const css = read('index.css');
  const row = css.match(/\[data-name-row\] \{[^}]*\}/);
  assert.ok(row, 'قاعدة صف الاسم موجودة');
  assert.match(row[0], /flex-wrap:\s*wrap/, 'الصف يسمح بالالتفاف');
  const full = css.match(/\[data-name-row\] > \[data-name-full="true"\] \{[^}]*\}/);
  assert.ok(full, 'قاعدة الاسم الكامل بعرض السطر');
  assert.match(full[0], /flex-basis:\s*100%/, 'الاسم يأخذ السطر كاملاً');
  const box = css.match(/\.name-fit-box,\s*\.name-fit-content \{[^}]*\}/);
  assert.ok(box, 'قاعدة صندوق الاسم');
  assert.equal(/overflow:\s*hidden/.test(box[0]), false, 'الصندوق لا يخفي الاسم');
  // وضع التمرير الأفقي عند الحد المقروء 11px: قابل للمس بلا قصّ ولا ellipsis.
  const scrollRule = css.match(/\.name-fit-box\[data-name-fit="scroll"\] \{[^}]*\}/);
  assert.ok(scrollRule, 'قاعدة تمرير الاسم موجودة في التطبيق');
  assert.match(scrollRule[0], /overflow-x:\s*auto/, 'تمرير أفقي لا قصّ');
  assert.match(scrollRule[0], /touch-action:\s*pan-x/, 'قابل للسحب الأفقي باللمس');
  assert.match(scrollRule[0], /overscroll-behavior-x:\s*contain/, 'لا يمرّر الصفحة أثناء سحب الاسم');
  assert.equal(/text-overflow:\s*ellipsis|overflow:\s*hidden/.test(scrollRule[0]), false, 'لا ellipsis ولا قصّ');
  assert.match(css, /\.name-fit-box\[data-name-fit="scroll"\] \.name-fit-content \{[^}]*width:\s*max-content/);
  const contentRules = [...css.matchAll(/\.name-fit-content\s*\{[^}]*\}/g)].map((m) => m[0]);
  assert.ok(contentRules.length > 0, 'قاعدة محتوى الاسم');
  assert.equal(
    contentRules.some((rule) => /white-space:\s*nowrap/.test(rule)),
    true,
    'الاسم سطر واحد دائماً بلا التفاف',
  );
  // لا حالة التفاف في أي قاعدة CSS: الاسم لا يظهر على سطرين أبداً.
  assert.equal(/wrapped/.test(css), false, 'لا حالة wrapped في الأنماط');
  assert.equal(
    /\[data-name-fit="wrapped"\]/.test(css),
    false,
    'لا قاعدة للالتفاف في صفوف التعليق',
  );
  // الحاويات الخارجية التي كانت تقصّ الاسم: صف المشاركة ورأس المنشور.
  assert.match(css, /\.messages-shared-post-preview-header \{[^}]*flex-wrap:\s*wrap/);

  const consoleCss = read('features/admin-panel/components/console/console.css');
  assert.equal(/wrapped/.test(consoleCss), false, 'لا حالة wrapped في أنماط اللوحة');
  const rowName = consoleCss.match(/\.aani-console-row__name-text \{[^}]*\}/);
  assert.ok(rowName, 'قاعدة اسم صف اللوحة');
  assert.match(rowName[0], /white-space:\s*nowrap/, 'اسم اللوحة سطر واحد بلا التفاف');
  assert.equal(
    /text-overflow:\s*ellipsis|overflow:\s*hidden/.test(rowName[0]),
    false,
    'اسم اللوحة بلا قصّ ولا ellipsis',
  );
  const consoleRow = consoleCss.match(/\.aani-console-row \{[^}]*\}/);
  assert.ok(consoleRow, 'قاعدة صف اللوحة');
  assert.match(consoleRow[0], /flex-wrap:\s*wrap/, 'صف اللوحة يسمح بنزول العناصر المجاورة');
  const consoleScroll = consoleCss.match(/\.name-fit-box\[data-name-fit="scroll"\] \{[^}]*\}/);
  assert.ok(consoleScroll, 'قاعدة تمرير الاسم في اللوحة');
  assert.match(consoleScroll[0], /overflow-x:\s*auto/, 'تمرير أفقي في اللوحة');
  assert.match(consoleScroll[0], /touch-action:\s*pan-x/, 'قابل للسحب باللمس في اللوحة');
  assert.equal(/text-overflow:\s*ellipsis|overflow:\s*hidden/.test(consoleScroll[0]), false, 'لا ellipsis ولا قصّ');

  const chatNameRules = [...css.matchAll(/\.messages-chat-name\s*\{[^}]*\}/g)].map((m) => m[0]);
  assert.ok(chatNameRules.length > 0, 'قواعد اسم المحادثة موجودة');
  assert.equal(
    chatNameRules.some((rule) => /flex-wrap:\s*wrap/.test(rule)),
    true,
    'اسم المحادثة يسمح بالتفاف العناصر المجاورة بدل القص',
  );
  assert.equal(
    chatNameRules.some((rule) => /text-overflow:\s*ellipsis/.test(rule)),
    false,
    'اسم المحادثة بلا ellipsis',
  );
  const accountName = css.match(/\.messages-account-name \{[^}]*\}/);
  assert.ok(accountName, 'قاعدة اسم الحساب في الرسائل');
  assert.match(accountName[0], /white-space:\s*nowrap/, 'اسم الحساب سطر واحد بلا التفاف');
  assert.equal(/text-overflow:\s*ellipsis/.test(accountName[0]), false, 'اسم الحساب بلا ellipsis');
  assert.equal(/overflow:\s*hidden/.test(accountName[0]), false, 'اسم الحساب بلا قصّ');

  // الشارة مع الاسم في صف أفقي واحد دائماً: لا التفاف ولا flex-basis كامل
  // يدفعها إلى سطر آخر، والاسم يأخذ المساحة المتبقية ويُمرَّر في مساحته.
  const badgeInline = css.match(/\.user-identity-name-row-badge-inline \{[^}]*\}/);
  assert.ok(badgeInline, 'قاعدة الاسم والشارة في صف واحد');
  assert.match(badgeInline[0], /flex-wrap:\s*nowrap/, 'الشارة لا تنزل إلى سطر آخر');
  const inlineName = css.match(/\.user-identity-name-row-badge-inline > \.user-identity-name \{[^}]*\}/);
  assert.ok(inlineName, 'قاعدة اسم داخل صف الاسم والشارة');
  assert.match(inlineName[0], /min-width:\s*0/, 'الاسم يأخذ المساحة المتبقية وينضغط');
  const inlineBadge = css.match(/\.user-identity-name-row-badge-inline > \.user-identity-badge \{[^}]*\}/);
  assert.ok(inlineBadge, 'قاعدة شارة خارج التمرير');
  assert.match(inlineBadge[0], /flex-shrink:\s*0/, 'الشارة لا تنضغط ولا تختفي');
});

test('شارة التوثيق من profiles.is_verified وحده في كل شاشات أسماء الحسابات', () => {
  // الشارة في المكوّنات التي تعرض أسماء الحسابات: كل شاشة تقرأ is_verified أو
  // تمرّره من الملف المقروء، ولا تُستنتج من اسم مستخدم أو دور أو أفاتار.
  const verifiedSites: Array<[string, RegExp]> = [
    ['components/UserIdentity.tsx', /verified === true/],
    ['components/PostHeaderIdentity.tsx', /is_verified\?: boolean/],
    ['components/CommentItem.tsx', /verified=\{author\?\.is_verified === true\}/],
    ['components/comments/CommentMentionSuggestions.tsx', /verified=\{person\.is_verified === true\}/],
    ['components/comments/CommentComposer.tsx', /is_verified\?: boolean/],
    ['components/CloseFriendsSheet.tsx', /is_verified/],
    ['components/CustomAllowedCommentersModal.tsx', /is_verified/],
    ['components/SettingsModal.tsx', /is_verified/],
    ['components/StoryDmCard.tsx', /is_verified/],
    ['components/StoryMentionPicker.tsx', /is_verified/],
    ['components/StoryCreationEditor.tsx', /is_verified/],
    ['components/SoundDetailSheet.tsx', /is_verified/],
    ['components/SoundPickerSheet.tsx', /is_verified/],
    ['components/SharedPostPreview.tsx', /is_verified/],
    ['components/LikesListSheet.tsx', /is_verified/],
    ['components/share/ShareRecipientList.tsx', /is_verified/],
    ['components/share/useShareRecipients.ts', /is_verified/],
    ['components/NotificationsModal.tsx', /is_verified/],
    ['components/FollowRequestsSection.tsx', /is_verified/],
    ['components/CreatePostModal.tsx', /is_verified/],
    ['components/ImagePreviewModal.jsx', /is_verified/],
    ['components/VideoPreviewModal.tsx', /is_verified/],
    ['components/FeedPostCard.tsx', /is_verified/],
    ['components/ReelSlide.tsx', /is_verified/],
    ['components/CallManager.tsx', /verified/],
    ['components/ProfileReelsPlayer.tsx', /is_verified/],
    ['components/ProfileStoryArchiveView.tsx', /is_verified/],
    ['components/ProfileHighlightsManager.tsx', /ownerVerified/],
    ['components/NearbyUsersSheet.tsx', /is_verified/],
    ['components/stories/types.ts', /is_verified/],
    ['components/stories/useStoriesData.ts', /is_verified/],
    ['components/stories/useStoryViewerData.ts', /is_verified/],
    ['components/story/StoryHeader.tsx', /is_verified/],
    ['components/story/StoryViewersPanel.tsx', /is_verified/],
    ['pages/SearchPage.tsx', /is_verified/],
    ['pages/MessagesPage.tsx', /is_verified/],
    ['pages/ProfilePage.tsx', /is_verified/],
    ['pages/PostDetailPage.tsx', /is_verified/],
    ['hooks/usePosts.ts', /is_verified: value\.is_verified === true/],
    ['lib/interactions/hydration.ts', /is_verified/],
    ['lib/interactions/comments.ts', /is_verified: author\.is_verified === true/],
    ['lib/interactions/types.ts', /is_verified\?: boolean/],
    ['lib/nearbyLocation.ts', /is_verified/],
  ];
  for (const [file, pattern] of verifiedSites) {
    const source = read(file);
    assert.match(source, pattern, `${file}: الشارة من is_verified`);
    assert.match(
      source,
      /VerifiedBadge|verified=|verified\?|is_verified/,
      `${file}: يمرّر حالة التوثيق إلى اسم الحساب`,
    );
  }

  // نصوص القصص: normalizeStoryAuthor يحفظ is_verified فلا تُفقد الشارة بعد الجلب.
  const storyTypes = read('components/stories/types.ts');
  assert.match(
    storyTypes,
    /typeof value\.is_verified === 'boolean' \? \{ is_verified: value\.is_verified \}/,
    'نصوص القصص تحفظ is_verified',
  );
  // صفوف الرسائل تحفظ is_verified في الملف المقروء ولا تفقده عند التطبيع.
  assert.match(read('components/stories/useStoriesData.ts'), /gender, is_verified/);
  assert.match(read('components/stories/useStoryViewerData.ts'), /is_private, is_verified/);
  assert.match(read('pages/MessagesPage.tsx'), /PROFILE_FIELDS = '[^']*is_verified/);
  // رأس الملف الشخصي: الاسم أصغر قليلاً من text-xl ويبقى مع الشارة في صف واحد.
  const profilePage = read('pages/ProfilePage.tsx');
  assert.match(profilePage, /text-lg font-black text-white/);
  assert.equal(profilePage.includes('text-xl font-black text-white'), false, 'رأس الملف لم يعد text-xl');
  assert.match(profilePage, /user-identity-name-row-badge-inline/);
  assert.match(profilePage, /keepBadgeInline=/);
});

test('المكالمة الواردة: verified في الإشارة لا يمنح الشارة؛ قاعدة البيانات وحدها تحسمها', () => {
  const signal = {
    from: 'caller-1',
    name: 'اسم الإشارة',
    username: 'signal_user',
    avatarUrl: 'https://example.com/signal.jpg',
  };
  const fakeSignal = { ...signal, verified: true } as typeof signal & { verified: boolean };
  const databaseProfile: CallPeerProfile = {
    id: 'caller-1',
    full_name: 'اسم قاعدة البيانات',
    display_name: null,
    username: 'database_user',
    avatar_url: 'https://example.com/database.jpg',
    is_verified: false,
  };

  // حساب غير موثق أرسل verified: true في الإشارة ⇒ لا شارة.
  const unverified = resolveIncomingCallPeer(fakeSignal, databaseProfile);
  assert.equal(unverified.verified, false, 'قيمة الإشارة المزيفة لا تمنح شارة');
  assert.equal(unverified.name, 'اسم قاعدة البيانات', 'الاسم من ملف قاعدة البيانات');
  assert.equal(unverified.username, 'database_user');
  assert.equal(unverified.avatarUrl, 'https://example.com/database.jpg');

  // حساب موثق في قاعدة البيانات أرسل verified: false ⇒ الشارة تظهر من قاعدة البيانات.
  const verified = resolveIncomingCallPeer(
    { ...signal, verified: false } as typeof signal & { verified: boolean },
    { ...databaseProfile, is_verified: true },
  );
  assert.equal(verified.verified, true, 'التوثيق من is_verified === true');

  // غياب verified من الإشارة ⇒ الحالة من قاعدة البيانات.
  const missingInSignal = resolveIncomingCallPeer(signal, { ...databaseProfile, is_verified: true });
  assert.equal(missingInSignal.verified, true);

  // غياب الحقل من قاعدة البيانات: لا شارة حتى لو أرسلت الإشارة verified: true.
  const missingInDatabase = resolveIncomingCallPeer(fakeSignal, {
    ...databaseProfile,
    is_verified: undefined,
  });
  assert.equal(missingInDatabase.verified, false, 'غياب الحقل من قاعدة البيانات يعني بلا شارة');

  // فشل الاستعلام أو عدم وجود الحساب: الاسم من الإشارة بلا شارة.
  const queryFailed = resolveIncomingCallPeer(fakeSignal, { ...databaseProfile, is_verified: true }, {
    queryFailed: true,
  });
  assert.equal(queryFailed.verified, false, 'فشل جلب الملف الشخصي لا يمنح شارة');
  assert.equal(queryFailed.name, 'اسم الإشارة');
  const missingAccount = resolveIncomingCallPeer(fakeSignal, null);
  assert.equal(missingAccount.verified, false, 'الحساب غير الموجود بلا شارة');
  assert.equal(missingAccount.name, 'اسم الإشارة');

  // منشئ طرف الإشارة وحده لا يقرأ verified إطلاقاً.
  assert.equal(makeCallPeerFromSignal(fakeSignal).verified, false, 'إشارة مزيفة لا تمنح شارة');
});

test('المكالمات الصادرة والوارد: الشارة من is_verified === true فقط', () => {
  const databaseProfile = {
    id: 'peer-1',
    full_name: 'طرف المكالمة',
    username: 'peer_user',
    avatar_url: 'https://example.com/peer.jpg',
  };
  assert.equal(makeCallPeerFromProfile({ ...databaseProfile, is_verified: true }).verified, true);
  assert.equal(makeCallPeerFromProfile({ ...databaseProfile, is_verified: false }).verified, false);
  assert.equal(makeCallPeerFromProfile({ ...databaseProfile, is_verified: null }).verified, false);
  assert.equal(makeCallPeerFromProfile(databaseProfile).verified, false, 'غياب الحقل بلا شارة');
  // لا يتأثر التوثيق بغياب الاسم/الصورة أو وجودهما.
  assert.deepEqual(
    {
      name: makeCallPeerFromProfile({ ...databaseProfile, is_verified: true }).name,
      username: makeCallPeerFromProfile({ ...databaseProfile, is_verified: true }).username,
    },
    { name: 'طرف المكالمة', username: 'peer_user' },
  );
});

test('CallManager: التوثيق من profiles.is_verified عبر payload.from، وSignal لا يحمل verified', () => {
  const source = read('components/CallManager.tsx');
  const signalType = source.match(/type CallSignal = \{[\s\S]*?\n\};/);
  assert.ok(signalType, 'نوع CallSignal موجود');
  assert.equal(/verified\??\s*:/.test(signalType[0]), false, 'الإشارة لا تحمل حقل التوثيق');
  assert.equal(/payload\.verified|signal\.verified/.test(source), false, 'لا قراءة للتوثيق من الإشارة');
  assert.equal(source.includes('verified:'), false, 'لا إرسال verified في الإشارة الصادرة');
  assert.match(
    source,
    /from\('profiles'\)\s*\.select\([^)]*is_verified[^)]*\)\s*\.eq\('id', userId\)\s*\.maybeSingle\(\)/,
    'جلب الملف من profiles بالمعرّف وقراءة is_verified',
  );
  assert.match(
    source,
    /const profile = await fetchCallPeerProfile\(payload\.from\);[\s\S]*?resolveIncomingCallPeer\(payload, profile\)/,
    'عرض المكالمة الواردة ينتظر ملف قاعدة البيانات ثم يحسم الشارة منه',
  );
  assert.match(source, /type CallMode = 'audio' \| 'video'/, 'المكالمات الصوتية والمرئية باقية');
  for (const step of [
    'await connection.createOffer()',
    'await connection.createAnswer()',
    'await connection.setLocalDescription(answer)',
    'await connection.setRemoteDescription(payload.description)',
    'connection.onicecandidate = event => {',
    'const CALL_ICE_SERVERS: RTCIceServer[] = [',
  ]) {
    assert.ok(source.includes(step), `آلية الاتصال والتفاوض وICE باقية: ${step}`);
  }
});

test('مسافة الشارة 4px موحّدة في كل صفوف الاسم الموثّق ومطابقة لمرجع الملف الشخصي', () => {
  assert.equal(IDENTITY_BADGE_GAP_PX, 4);
  const identity = read('components/UserIdentity.tsx');
  assert.match(identity, /badgeGapPx\?: number/);
  assert.match(identity, /: IDENTITY_BADGE_GAP_PX/, 'الافتراضي في UserIdentity هو الثابت الموحّد 4px');
  assert.match(identity, /style=\{\{ columnGap: `\$\{NAME_ROW_GAP_PX\}px` \}\}/, 'فاصل العنصر المجاور (التاريخ) يبقى 8px');
  assert.match(identity, /columnGap: `\$\{badgeGap\}px`/);
  const css = read('index.css');
  const badgeInline = css.match(/\.user-identity-name-row-badge-inline \{[^}]*\}/);
  assert.ok(badgeInline, 'قاعدة صف الاسم والشارة موجودة');
  assert.match(badgeInline[0], /column-gap:\s*4px/, 'الصف المشترك يفرض 4px');
  assert.match(badgeInline[0], /justify-content:\s*flex-start/, 'الشارة ملاصقة للاسم لا في الطرف الآخر');
  const inlineName = css.match(/\.user-identity-name-row-badge-inline > \.user-identity-name \{[^}]*\}/);
  assert.ok(inlineName, 'قاعدة الاسم داخل صف الشارة');
  assert.match(inlineName[0], /flex:\s*0 1 auto/, 'الاسم لا يتمدد فيدفع الشارة إلى الطرف الآخر');
  assert.match(
    read('components/PostHeaderIdentity.tsx'),
    /badgeGapPx=\{IDENTITY_BADGE_GAP_PX\}/,
    'رأس المنشور يستخدم مسافة الشارة 4px',
  );
  assert.match(
    read('components/CommentItem.tsx'),
    /badgeGapPx=\{IDENTITY_BADGE_GAP_PX\}/,
    'اسم صاحب التعليق يستخدم مسافة الشارة 4px',
  );
  assert.match(
    read('pages/ProfilePage.tsx'),
    /user-identity-name-row w-fit min-w-0 max-w-full items-center gap-1/,
    'مرجع الملف الشخصي 4px',
  );
  const feed = read('components/FeedPostCard.tsx');
  assert.match(feed, /columnGap: `\$\{IDENTITY_BADGE_GAP_PX\}px`/);
  assert.match(feed, /keepBadgeInline=\{c\.author\?\.is_verified === true\}/);
  // كل الصفوف المشتركة التي تعرض الشارة بجانب الاسم تستخدم الصنف الموحّد (4px).
  for (const file of [
    'pages/MessagesPage.tsx',
    'components/FollowRequestsSection.tsx',
    'components/NotificationsModal.tsx',
    'components/LikesListSheet.tsx',
    'components/share/ShareRecipientList.tsx',
    'components/StoryCreationEditor.tsx',
    'components/ReelSlide.tsx',
    'components/FeedPostCard.tsx',
    'components/PostHeaderIdentity.tsx',
    'components/CallManager.tsx',
    'components/SharedPostPreview.tsx',
    'components/ProfileHighlightsManager.tsx',
    'pages/ProfilePage.tsx',
    'components/comments/CommentComposer.tsx',
  ]) {
    assert.match(read(file), /user-identity-name-row-badge-inline/, `${file}: صف الشارة المشترك`);
  }
  assert.equal(
    /user-identity-name-row-badge-inline[^\n]*justify-between|justify-between[^\n]*user-identity-name-row-badge-inline/.test(css),
    false,
    'لا justify-between يبعد الشارة عن الاسم',
  );
});

test('التعليقات والردود تحفظ is_verified من profiles حتى CommentItem', () => {
  const types = read('lib/interactions/types.ts');
  assert.match(
    types,
    /profiles: \{[\s\S]*?full_name: string;[\s\S]*?is_verified\?: boolean;[\s\S]*?\} \| null;/,
    'نوع CommentWithDetails.profiles يعرّف is_verified',
  );
  const comments = read('lib/interactions/comments.ts');
  assert.match(
    comments,
    /is_verified: author\.is_verified === true/,
    'بناء profiles في fetchCommentsWithReplies لا يُسقط is_verified',
  );
  const hydration = read('lib/interactions/hydration.ts');
  assert.match(hydration, /select\("id,username,full_name,display_name,avatar_url,bio,is_verified"\)/);
  assert.match(hydration, /author = profilesById\.get\(normalized\.user_id\) \?\? null/);
  const item = read('components/CommentItem.tsx');
  assert.match(item, /verified=\{author\?\.is_verified === true\}/);
  assert.match(item, /badgeGapPx=\{IDENTITY_BADGE_GAP_PX\}/);
  const drawer = read('components/CommentsDrawer.tsx');
  assert.match(drawer, /is_verified: currentUser\.is_verified === true/);
  assert.match(drawer, /is_verified: item\.profiles\.is_verified === true/);
});

test('محاذاة أسماء الحسابات الإنجليزية إلى اليمين مع بقاء اتجاه الحروف', () => {
  const css = read('index.css');
  const boxRule = css.match(/\.name-fit-box \{[^}]*\}/);
  assert.ok(boxRule, 'قاعدة محاذاة صندوق الاسم موجودة');
  assert.match(boxRule[0], /text-align:\s*right/, 'صندوق الاسم يميناً حتى للنص اللاتيني');
  assert.equal(/text-align:\s*center/.test(boxRule[0]), false);
  assert.equal(textDirectionOf('John Smith'), 'ltr', 'الإنجليزية تبقى ltr فلا تنقلب حروفها');
  assert.equal(textDirectionOf('علي'), 'rtl');
  assert.equal(textDirectionOf('علي Ali 2000'), 'auto', 'المختلط auto ولا يُفرض عليه اتجاه ثابت');
  const fit = read('components/FitSingleLineName.tsx');
  assert.match(fit, /const direction: FitNameDirection = dir \?\? textDirectionOf\(text\);/);
  assert.equal(/const direction: FitNameDirection = 'rtl'/.test(fit), false, 'لا اتجاه ثابت' );
  const share = read('components/share/ShareRecipientList.tsx');
  assert.equal(share.includes('contentClassName="text-center'), false, 'اسم المستلم ليس في الوسط');
  assert.match(share, /contentClassName="text-right/);
  const messages = read('pages/MessagesPage.tsx');
  assert.match(messages, /contentClassName="reply-inline-name text-right"/);
  assert.match(messages, /contentClassName="reply-preview-name text-right"/);
  assert.match(messages, /contentClassName="text-right"/);
});

test('شارة التوثيق في بطاقة الاقتراح ولوحة الحسابات وإشعارات البث', () => {
  const card = read('components/UserSuggestionCard.tsx');
  assert.match(card, /import VerifiedBadge/);
  assert.match(card, /user\.is_verified === true \? 'user-identity-name-row-badge-inline'/);
  assert.match(card, /keepBadgeInline=\{user\.is_verified === true\}/);
  const core = read('lib/userSuggestionsCore.ts');
  assert.match(core, /is_verified: boolean;/);
  const migration = read('../supabase/migrations/20280201000001_aani_user_suggestions_add_verified.sql');
  assert.match(migration, /is_verified boolean/);
  assert.match(migration, /coalesce\(p\.is_verified, false\) as is_verified/);
  const notifications = read('components/NotificationsModal.tsx');
  assert.equal(
    notifications.includes('item.actor?.is_verified === true || isAdminBroadcast'),
    false,
    'البث الإداري لا يمنح شارة توثيق',
  );
  assert.match(notifications, /item\.actor\?\.is_verified === true \? 'user-identity-name-row-badge-inline'/);
  const accounts = read('features/admin-panel/components/console/AccountsSection.tsx');
  assert.match(accounts, /row\.is_verified === true \? 'user-identity-name-row-badge-inline'/);
  assert.match(accounts, /row\.is_verified === true \? \(\s*\n\s*<span className="user-identity-badge">/);
});
