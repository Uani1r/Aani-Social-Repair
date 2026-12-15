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
  // اسم طويل جداً على مساحة ضيقة: يصغر إلى ما دون 10px بدل الاقتطاع.
  assert.equal(
    fitNameFontSize({ baseFontSize: 14, contentWidth: 400, availableWidth: 250 }),
    8.5,
  );
  // اسم إنجليزي طويل جداً على شاشة ضيقة: يصل الحد الأدنى (8px) لا يتوقف عند 10px.
  assert.equal(
    fitNameFontSize({ baseFontSize: 15, contentWidth: 900, availableWidth: 120 }),
    8,
  );
  assert.equal(NAME_MIN_FONT_SIZE_PX < 10, true, 'الحد الأدنى لا يتوقف عند 10px');
  // اسم مختلط عربي وإنجليزي: الحساب نفسه (الطول والعرض لا اللغة).
  assert.equal(fitNameFontSize({ baseFontSize: 14, contentWidth: 210, availableWidth: 180 }), 12);
  // قبل القياس (عرض صفري): يبقى الحجم الأساسي.
  assert.equal(fitNameFontSize({ baseFontSize: 14, contentWidth: 0, availableWidth: 0 }), 14);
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

test('المكوّن المشترك: قياس فعلي للمحتوى والمساحة واسم في سطر واحد', () => {
  const fit = read('components/FitSingleLineName.tsx');
  assert.match(fit, /content\.scrollWidth/, 'قياس عرض المحتوى فعلي');
  assert.match(fit, /box\.clientWidth/, 'قياس المساحة المتاحة فعلي');
  assert.match(fit, /ResizeObserver/, 'إعادة القياس عند تغيّر المساحة');
  assert.match(fit, /whitespace-nowrap/, 'سطر واحد بلا التفاف');
  assert.equal(/\btruncate\b/.test(fit), false, 'لا truncate');
  assert.equal(/text-overflow|ellipsis/.test(fit), false, 'لا ellipsis');
  assert.equal(/overflow-hidden|overflow:\s*hidden/.test(fit), false, 'لا قصّ');

  const identity = read('components/UserIdentity.tsx');
  assert.match(identity, /FitSingleLineName/, 'الاسم يستعمل القياس المشترك');
  assert.match(identity, /nameNeedsTrailingBelow\(/, 'قرار نزول التاريخ من القياس');
  assert.match(identity, /data-trailing-below=/, 'حالة النزول معلنة');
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
