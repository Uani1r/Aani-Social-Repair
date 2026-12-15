import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  IDENTITY_NAME_CLASS,
  IDENTITY_USERNAME_CLASS,
  NAME_MIN_FONT_SIZE_PX,
  POST_TEXT_CLASS,
  fitNameFontSize,
  nameNeedsTrailingBelow,
  planNameFit,
  postTextMaxHeight,
  postTextNeedsMore,
  textDirectionOf,
} from './textLayout';

// الاسم: سطر واحد دائماً بلا التفاف ولا truncate/ellipsis ولا قصّ، وحجم الخط يصغر
// تلقائياً بقدر طول الاسم والمساحة المتاحة (قياس فعلي في FitSingleLineName)،
// والتاريخ ينزل أسفل الاسم فقط عند الحاجة. ونص المنشور لا يُقتطع بعد «عرض المزيد».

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
  const rule = css.match(/\.comment-author-identity > \.comment-author-name \{[^}]*\}/);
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


test('حجم خط الاسم يصغر تلقائياً بقدر طوله والمساحة المتاحة', () => {
  // اسم عربي قصير: يتسع بالحجم الأساسي بلا تصغير.
  assert.equal(fitNameFontSize({ baseFontSize: 14, contentWidth: 90, availableWidth: 300 }), 14);
  // اسم عربي طويل: يصغر بنسبة العرضين (14 × 260 ÷ 280 = 13).
  assert.equal(fitNameFontSize({ baseFontSize: 14, contentWidth: 280, availableWidth: 260 }), 13);
  // اسم طويل جداً على مساحة ضيقة: لا يُضغط دون الحد الأدنى المقروء.
  assert.equal(
    fitNameFontSize({ baseFontSize: 14, contentWidth: 400, availableWidth: 250 }),
    NAME_MIN_FONT_SIZE_PX,
  );
  // اسم إنجليزي طويل جداً على شاشة ضيقة: الحد الأدنى المقروء نفسه.
  assert.equal(
    fitNameFontSize({ baseFontSize: 15, contentWidth: 900, availableWidth: 120 }),
    NAME_MIN_FONT_SIZE_PX,
  );
  assert.equal(NAME_MIN_FONT_SIZE_PX >= 10, true, 'الحد الأدنى مقروء لا 8px');
  assert.equal(NAME_MIN_FONT_SIZE_PX === 8, false, 'لا يعتمد 8px حلاً نهائياً');
  // اسم مختلط عربي وإنجليزي: الحساب نفسه (الطول والعرض لا اللغة).
  assert.equal(fitNameFontSize({ baseFontSize: 14, contentWidth: 210, availableWidth: 180 }), 12);
  // قبل القياس (عرض صفري): يبقى الحجم الأساسي.
  assert.equal(fitNameFontSize({ baseFontSize: 14, contentWidth: 0, availableWidth: 0 }), 14);
});

test('خطة الاسم: سطر واحد ثم سطر كامل للعناصر المجاورة ثم التفاف عند الضرورة', () => {
  // قصير: سطر واحد بالحجم الأساسي.
  assert.deepEqual(
    planNameFit({
      baseFontSize: 14,
      fullWidth: 90,
      minWidth: 70,
      singleLineWidth: 300,
      fullRowWidth: 300,
    }),
    { mode: 'single-line', fontSize: 14 },
  );
  // طويل قليلاً: سطر واحد بحجم مصغّر لا يقل عن الحد الأدنى المقروء.
  const fitted = planNameFit({
    baseFontSize: 14,
    fullWidth: 280,
    minWidth: 220,
    singleLineWidth: 260,
    fullRowWidth: 260,
  });
  assert.equal(fitted.mode, 'single-line');
  assert.equal(fitted.fontSize, 13);

  // لا يتسع بجانب التاريخ/الأزرار، لكنه يتسع بعرض السطر كاملاً: سطر كامل.
  const full = planNameFit({
    baseFontSize: 14,
    fullWidth: 300,
    minWidth: 230,
    singleLineWidth: 200,
    fullRowWidth: 320,
  });
  assert.equal(full.mode, 'full-width');
  assert.equal(full.fontSize, 14);

  // طويل جداً: حتى السطر الكامل لا يكفي عند الحد الأدنى المقروء ⇒ التفاف كامل
  // بحجم مقروء بدل الاقتطاع أو الخروج عن الشاشة.
  const wrapped = planNameFit({
    baseFontSize: 14,
    fullWidth: 620,
    minWidth: 490,
    singleLineWidth: 180,
    fullRowWidth: 320,
  });
  assert.equal(wrapped.mode, 'wrapped');
  assert.equal(wrapped.fontSize, NAME_MIN_FONT_SIZE_PX);
  assert.equal(wrapped.fontSize >= 10, true, 'الاسم الملتف يبقى بحجم مقروء');

  // لا مساحة مقاسة بعد: لا قرار متسرّع بالقصّ.
  assert.deepEqual(
    planNameFit({
      baseFontSize: 14,
      fullWidth: 400,
      minWidth: 320,
      singleLineWidth: 0,
      fullRowWidth: 0,
    }),
    { mode: 'single-line', fontSize: 14 },
  );
});

test('التاريخ ينزل أسفل الاسم فقط عند الحاجة', () => {
  // اسم قصير: التاريخ يبقى في السطر نفسه (ترتيب التصميم الحالي).
  assert.equal(
    nameNeedsTrailingBelow({ nameMinWidth: 90, rowWidth: 320, trailingWidth: 60 }),
    false,
  );
  // اسم طويل جداً: لا يتسع في السطر مع التاريخ فينزل التاريخ أسفله.
  assert.equal(
    nameNeedsTrailingBelow({ nameMinWidth: 380, rowWidth: 320, trailingWidth: 60 }),
    true,
  );
  // اسم طويل بلا عنصر مجاور: يأخذ السطر ثم يُعطى المساحة الكاملة.
  assert.equal(
    nameNeedsTrailingBelow({ nameMinWidth: 380, rowWidth: 320, trailingWidth: 0 }),
    true,
  );
  // اسم مختلط داخل الحد: يبقى في السطر مع التاريخ بلا نزول بلا داعٍ.
  assert.equal(
    nameNeedsTrailingBelow({ nameMinWidth: 240, rowWidth: 320, trailingWidth: 60 }),
    false,
  );
});

test('المكوّن المشترك: قياس فعلي وخطة تخطيط تمنع القصّ والخروج عن الشاشة', () => {
  const fit = read('components/FitSingleLineName.tsx');
  assert.match(fit, /content\.scrollWidth/, 'قياس عرض المحتوى فعلي');
  assert.match(fit, /box\.clientWidth/, 'قياس المساحة المتاحة فعلي');
  assert.match(fit, /ResizeObserver/, 'إعادة القياس عند تغيّر المساحة');
  assert.match(fit, /planNameFit\(/, 'القرار من الخطة المختبَرة');
  assert.match(fit, /flexBasis = '100%'/, 'الاسم يأخذ السطر كاملاً فعلياً');
  assert.match(fit, /NAME_ROW_ATTR/, 'العناصر المجاورة تنتقل لسطر آخر');
  assert.match(fit, /wrapped \? 'normal' : 'nowrap'/, 'التفاف عند الضرورة فقط');
  assert.match(fit, /overflowWrap = wrapped \? 'anywhere'/, 'الكلمات الطويلة لا تخرج عن الشاشة');
  assert.equal(/\btruncate\b/.test(fit), false, 'لا truncate');
  assert.equal(/text-overflow|ellipsis/.test(fit), false, 'لا ellipsis');
  assert.equal(/overflow-hidden|overflow:\s*hidden/.test(fit), false, 'لا قصّ');

  const identity = read('components/UserIdentity.tsx');
  assert.match(identity, /FitSingleLineName/, 'الاسم يستعمل القياس المشترك');
  assert.match(identity, /nameNeedsTrailingBelow\(/, 'قرار نزول التاريخ من القياس');
  assert.match(identity, /data-trailing-below=/, 'حالة النزول معلنة');
  assert.match(identity, /NAME_ROW_ATTR/, 'صفّ الاسم معلَّم لنقل التاريخ لسطر آخر');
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
    'components/PopularityGiftsSheet.tsx',
    'components/ReelSlide.tsx',
    'components/SharedPostPreview.tsx',
    'components/SoundDetailSheet.tsx',
    'components/SoundPickerSheet.tsx',
    'components/StoryCreationEditor.tsx',
    'components/StoryDmCard.tsx',
    'components/StoryMentionPicker.tsx',
    'components/VideoPreviewModal.tsx',
    'components/ImagePreviewModal.jsx',
    'components/stories/StoriesStrip.tsx',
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

  const consoleCss = read('features/admin-panel/components/console/console.css');
  const rowName = consoleCss.match(/\.aani-console-row__name-text \{[^}]*\}/);
  assert.ok(rowName, 'قاعدة اسم صف اللوحة');
  assert.match(rowName[0], /white-space:\s*normal/, 'اسم اللوحة يلتف عند الضرورة');
  assert.match(rowName[0], /overflow-wrap:\s*anywhere/, 'الكلمات الطويلة لا تخرج عن الشاشة');
  const consoleRow = consoleCss.match(/\.aani-console-row \{[^}]*\}/);
  assert.ok(consoleRow, 'قاعدة صف اللوحة');
  assert.match(consoleRow[0], /flex-wrap:\s*wrap/, 'صف اللوحة يسمح بنزول العناصر المجاورة');

  const chatNameRules = [...css.matchAll(/\.messages-chat-name\s*\{[^}]*\}/g)].map((m) => m[0]);
  assert.ok(chatNameRules.length > 0, 'قواعد اسم المحادثة موجودة');
  assert.equal(
    chatNameRules.some((rule) => /flex-wrap:\s*wrap/.test(rule)),
    true,
    'اسم المحادثة يلتف بدل القص',
  );
  assert.equal(
    chatNameRules.some((rule) => /text-overflow:\s*ellipsis/.test(rule)),
    false,
    'اسم المحادثة بلا ellipsis',
  );
  const accountName = css.match(/\.messages-account-name \{[^}]*\}/);
  assert.ok(accountName, 'قاعدة اسم الحساب في الرسائل');
  assert.equal(/text-overflow:\s*ellipsis/.test(accountName[0]), false, 'اسم الحساب بلا ellipsis');
  assert.equal(/overflow:\s*hidden/.test(accountName[0]), false, 'اسم الحساب بلا قصّ');
});
