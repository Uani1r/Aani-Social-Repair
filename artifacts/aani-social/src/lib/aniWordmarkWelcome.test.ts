import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  AANI_LOGO_CAP_PATH,
  AANI_LOGO_CUT_RECT,
  AANI_LOGO_STROKE_PATH,
  AANI_LOGO_STROKE_WIDTH,
} from '../components/aaniBrandGeometry';
import {
  AANI_WORDMARK_A_REVERSE_PATH,
  AANI_WORDMARK_A_REVERSE_START,
  AANI_WORDMARK_BOUNDS,
  AANI_WORDMARK_I_DOT,
  AANI_WORDMARK_I_STEM_PATH,
  AANI_WORDMARK_N_PATH,
  AANI_WORDMARK_STROKE_WIDTH,
  AANI_WORDMARK_VIEWBOX,
} from '../components/branding/aaniWordmarkGeometry';
import {
  AANI_WELCOME_EASING,
  AANI_WELCOME_GREETING,
  AANI_WELCOME_REDUCED_MS,
  AANI_WELCOME_TIMELINE,
  AANI_WELCOME_TOTAL_MS,
  aaniWelcomeAlreadyShown,
  aaniWelcomeFadeMs,
  aaniWelcomeSequenceMs,
  markAaniWelcomeShown,
  nextAaniWelcomePhase,
  resetAaniWelcomeShownForTests,
  shouldDismissAaniWelcome,
  type AaniWelcomePhase,
} from '../components/branding/aaniWelcomeTimeline';

/**
 * شعار Ani الكامل (A ثم n ثم i) في الهيدر وشاشة التشغيل والترحيب المتحركة.
 *
 * ما تثبته هذه الاختبارات:
 *   - الرمز A هو هندسة المصدر الرسمي نفسها (public/branding/aani-logo.svg)
 *     بلا تغيير، والمسار المعكوس للحركة يبدأ من (256,272).
 *   - حرفا n وi مسارا SVG مخصّصان بنفس سماكة A وطرفيه المستديرين، لا نص.
 *   - أزمنة الحركة والتثبيت والتلاشي ضمن الحدود، والنقطة بعد الساق.
 *   - الهيدر: شبكة بثلاثة أعمدة تضع الشعار في المنتصف الحقيقي في RTL وLTR.
 *   - شاشة الترحيب مرة واحدة لكل تشغيل بارد، ولا تُخفى قبل الحركة والجاهزية.
 *   - الشعار الخارجي (Launcher/Notification/AppIcon/favicon/PWA) و«قصتك» كما هي.
 */

const LIB_DIR = fileURLToPath(new URL('.', import.meta.url));
const APP_DIR = join(LIB_DIR, '..', '..');
const SRC_DIR = join(APP_DIR, 'src');

const readText = (path: string): string => readFileSync(path, 'utf8');
const appFile = (...segments: string[]): string => {
  try {
    return readText(join(APP_DIR, ...segments));
  } catch (error) {
    assert.fail(`تعذرت قراءة الملف ${segments.join('/')}: ${String(error)}`);
  }
};

function walkFiles(root: string, base = root): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full, base));
    else files.push(full.slice(base.length + 1));
  }
  return files;
}

type Point = { x: number; y: number };
type PathCommand =
  | { type: 'M'; to: Point }
  | { type: 'L'; to: Point }
  | { type: 'A'; rx: number; ry: number; rotation: number; large: number; sweep: number; to: Point };

/** يحلّل مساراً بسيطاً (M/L/A) إلى أوامر بنقاط مطلقة. */
function parsePath(d: string): PathCommand[] {
  const tokens = d.trim().split(/\s+/);
  const commands: PathCommand[] = [];
  let index = 0;
  while (index < tokens.length) {
    const command = tokens[index];
    index += 1;
    if (command === 'M' || command === 'L') {
      const x = Number(tokens[index]);
      const y = Number(tokens[index + 1]);
      index += 2;
      commands.push({ type: command, to: { x, y } });
    } else if (command === 'A') {
      const [rx, ry, rotation, large, sweep, x, y] = tokens.slice(index, index + 7).map(Number);
      index += 7;
      commands.push({ type: 'A', rx, ry, rotation, large, sweep, to: { x, y } });
    } else {
      assert.fail(`أمر مسار غير معروف: ${command}`);
    }
  }
  return commands;
}

/** عكس مسار الهندسة: نفس النقاط من النهاية إلى البداية واتجاه قوس معاكس. */
function reversePath(d: string): string {
  const commands = parsePath(d);
  const points: Point[] = [{ x: 100, y: 100 }];
  let current: Point = { x: 0, y: 0 };
  for (const command of commands) {
    if (command.type === 'M') {
      points[0] = command.to;
      current = command.to;
    } else {
      points.push(command.to);
      current = command.to;
    }
  }
  const last = points[points.length - 1] ?? current;
  const parts: string[] = [`M ${last.x} ${last.y}`];
  for (let index = commands.length - 1; index >= 1; index -= 1) {
    const command = commands[index];
    const target = points[index - 1] ?? { x: 0, y: 0 };
    if (command.type === 'A') {
      parts.push(
        `A ${command.rx} ${command.ry} ${command.rotation} ${command.large} ${command.sweep === 1 ? 0 : 1} ${target.x} ${target.y}`,
      );
    } else {
      parts.push(`L ${target.x} ${target.y}`);
    }
  }
  return parts.join(' ');
}

const officialLogoSource = appFile('public', 'branding', 'aani-logo.svg');
const wordmarkComponent = appFile('src', 'components', 'AaniWordmark.tsx');
const welcomeComponent = appFile('src', 'components', 'branding', 'AaniWelcomeAnimation.tsx');
const topBar = appFile('src', 'components', 'shell', 'UnifiedTopBar.tsx');
const appSource = appFile('src', 'App.tsx');
const css = appFile('src', 'index.css');

test('الرمز A في كلمة Ani هو هندسة المصدر الرسمي نفسها بلا تغيير', () => {
  // المصدر الرسمي ما زال رمز A المفرد (لا n ولا i): الشعار الخارجي لم يُمسّ.
  assert.equal(officialLogoSource.includes(`d="${AANI_LOGO_STROKE_PATH}"`), true, 'مسار A الرسمي في المصدر');
  assert.equal(officialLogoSource.includes(`d="${AANI_LOGO_CAP_PATH}"`), true, 'قبعة A الرسمية في المصدر');
  assert.equal(officialLogoSource.includes('M 362 336'), false, 'لا حرف n في الشعار الخارجي');
  assert.equal(officialLogoSource.includes('M 472 336'), false, 'لا حرف i في الشعار الخارجي');
  assert.equal(officialLogoSource.includes('viewBox="0 0 512 512"'), true, 'إطار المصدر الرسمي 512');

  // المكوّن يستعمل مسار A والمستطيل والقبعة من aaniBrandGeometry المولَّد.
  assert.equal(wordmarkComponent.includes('AANI_LOGO_STROKE_PATH'), true, 'مسار A من المصدر');
  assert.equal(wordmarkComponent.includes('AANI_LOGO_CAP_PATH'), true, 'قبعة A من المصدر');
  assert.equal(wordmarkComponent.includes('AANI_LOGO_CUT_RECT'), true, 'مستطيل القطع من المصدر');
  assert.equal(wordmarkComponent.includes('aaniBrandGeometry'), true, 'الهندسة المولَّدة هي المرجع');
  // القصّ بـmask (شفاف) لا بمستطيل أسود داخل الهيدر.
  assert.equal(wordmarkComponent.includes('<mask'), true, 'قصّ A بـmask');
  assert.equal(wordmarkComponent.includes('<g mask={`url(#${maskId})`}>'), true, 'القصّ على مسار A وحده');
});

test('حرفا n وi مسارا SVG مخصّصان بنفس سماكة A وطرفيه المستديرين (لا نص)', () => {
  assert.equal(AANI_WORDMARK_STROKE_WIDTH, AANI_LOGO_STROKE_WIDTH, 'سماكة n وi هي سماكة A');
  assert.equal(AANI_WORDMARK_STROKE_WIDTH, 32);

  // n: ساق يسرى ثم قوس علوي ثم ساق يمنى — مسار مخصّص من البداية إلى النهاية.
  const nCommands = parsePath(AANI_WORDMARK_N_PATH);
  assert.deepEqual(nCommands.map(command => command.type), ['M', 'L', 'A', 'L'], 'n = ساق ثم قوس ثم ساق');
  const nStart = nCommands[0];
  assert.equal(nStart?.type, 'M', 'n تبدأ من الساق اليسرى');
  if (nStart?.type === 'M') assert.equal(nStart.to.x, 362, 'الساق اليسرى عند x=362');
  const nArch = nCommands[2];
  assert.equal(nArch?.type, 'A', 'n قوس علوي');
  if (nArch?.type === 'A') {
    assert.equal(nArch.rx, 31, 'نصف قطر قوس n');
    assert.equal(nArch.ry, 31, 'قوس دائري');
    assert.equal(nArch.sweep, 1, 'القوس للأعلى كما في قوس A');
    assert.equal(nArch.to.y, 242, 'الساقان تتصلمان عند بداية القوس');
  }
  const nEnd = nCommands[3];
  assert.equal(nEnd?.type, 'L', 'n تنتهي بساق يمنى');
  if (nEnd?.type === 'L') assert.equal(nEnd.to.y, 336, 'قاعدة الساق اليمنى');

  // i: ساق عمودية ثم نقطة دائرة منفصلة، والنقطة بعد الساق بفاصل موجب.
  const iCommands = parsePath(AANI_WORDMARK_I_STEM_PATH);
  assert.deepEqual(iCommands.map(command => command.type), ['M', 'L'], 'i ساق عمودية فقط');
  const iTop = iCommands[0];
  assert.equal(iTop?.type, 'M', 'i تبدأ من قاعدة الساق');
  if (iTop?.type === 'M') assert.equal(iTop.to.x, AANI_WORDMARK_I_DOT.cx, 'الساق والنقطة على المحور نفسه');
  const stemTop = Math.min(
    iCommands[0]?.type === 'M' ? iCommands[0].to.y : 0,
    iCommands[1]?.type === 'L' ? iCommands[1].to.y : 0,
  );
  const dotBottom = AANI_WORDMARK_I_DOT.cy + AANI_WORDMARK_I_DOT.r;
  assert(dotBottom < stemTop, `نقطة i (${dotBottom}) أعلى من الساق (${stemTop}) بفاصل واضح`);
  assert.equal(AANI_WORDMARK_I_DOT.r, AANI_WORDMARK_STROKE_WIDTH / 2, 'قطر النقطة = سماكة الخط');

  // المحاذاة: أسفل السيقان عند قاعدة A نفسها، والحروف الثلاثة لا تتداخل أفقياً.
  const baseline = 352;
  assert.equal(336 + AANI_LOGO_STROKE_WIDTH / 2, baseline, 'قاعدة A');
  const iBaseline = (iTop?.type === 'M' ? iTop.to.y : 0) + AANI_WORDMARK_STROKE_WIDTH / 2;
  assert.equal(iBaseline, baseline, 'قاعدة i كقاعدة A');
  if (nEnd?.type === 'L') {
    assert.equal(nEnd.to.y + AANI_WORDMARK_STROKE_WIDTH / 2, baseline, 'قاعدة n كقاعدة A');
  }
  const aRight = 316 + AANI_LOGO_STROKE_WIDTH / 2;
  const nLeft = 362 - AANI_WORDMARK_STROKE_WIDTH / 2;
  const nRight = 424 + AANI_WORDMARK_STROKE_WIDTH / 2;
  const iLeft = AANI_WORDMARK_I_DOT.cx - AANI_WORDMARK_STROKE_WIDTH / 2;
  assert(aRight < nLeft, `A (${aRight}) قبل n (${nLeft}) بفاصل`);
  assert(nRight < iLeft, `n (${nRight}) قبل i (${iLeft}) بفاصل`);
  assert(
    AANI_WORDMARK_BOUNDS.left <= nLeft && iLeft + AANI_WORDMARK_STROKE_WIDTH <= AANI_WORDMARK_BOUNDS.right,
    'الحروف داخل حدود الرسم',
  );

  // مسارا n وi داخل مكوّن الوحدة كمسارات SVG، ولا نص لهما.
  assert.equal(wordmarkComponent.includes('AANI_WORDMARK_N_PATH'), true, 'n مسار في المكوّن');
  assert.equal(wordmarkComponent.includes('AANI_WORDMARK_I_STEM_PATH'), true, 'i مسار في المكوّن');
  assert.equal(wordmarkComponent.includes('AANI_WORDMARK_I_DOT'), true, 'نقطة i في المكوّن');
  assert.equal(wordmarkComponent.includes('strokeLinecap="round"'), true, 'أطراف مستديرة');
  assert.equal(wordmarkComponent.includes('strokeLinejoin="round"'), true, 'وصلة مستديرة');
  assert.equal(/<text|<tspan/.test(wordmarkComponent), false, 'لا نص ولا خط جاهز لحرفي n وi');

  // حدود إطار الكلمة (viewBox) تحيط بالرسم كاملاً (A ثم n ثم i) بلا قصّ.
  const [vx, vy, vw, vh] = AANI_WORDMARK_VIEWBOX.split(' ').map(Number);
  assert(vx < AANI_WORDMARK_BOUNDS.left && vx + vw > AANI_WORDMARK_BOUNDS.right, 'العرض يحيط بالكلمة');
  assert(vy < AANI_WORDMARK_BOUNDS.top && vy + vh > AANI_WORDMARK_BOUNDS.bottom, 'الارتفاع يحيط بالكلمة');
  assert.equal(AANI_WORDMARK_BOUNDS.top, 134, 'أعلى Bound هو قمة قوس A');
});

test('مسار A للحركة معكوس هندسياً ويبدأ من (256,272)', () => {
  // عكس مسار المصدر حرفياً (نفس النقاط من النهاية واتجاه القوسين معاكس).
  assert.equal(reversePath(AANI_LOGO_STROKE_PATH), AANI_WORDMARK_A_REVERSE_PATH, 'A المعكوس = عكس مسار المصدر');
  assert.equal(AANI_WORDMARK_A_REVERSE_PATH.startsWith('M 256 272'), true, 'يبدأ من نهاية المسار المرجعي (256,272)');
  assert.deepEqual(AANI_WORDMARK_A_REVERSE_START, { x: 256, y: 272 });
  // الخطوات: نزول إلى (256,306) ثم القوس السفلي ثم الساق اليمنى صعوداً ثم القوس العلوي ثم الساق اليسرى نزولاً.
  const commands = parsePath(AANI_WORDMARK_A_REVERSE_PATH);
  assert.deepEqual(commands.map(command => command.type), ['M', 'L', 'A', 'L', 'A', 'L']);
  assert.equal(commands[1]?.type === 'L' && commands[1].to.y, 306, 'النزول من 272 إلى 306');
  assert.equal(commands[0]?.type === 'M' && commands[0].to.y, 272, 'نقطة البداية 272');
  assert.equal(commands[5]?.type === 'L' && commands[5].to.y, 336, 'تنتهي بالساق اليسرى عند 336');
  assert.equal(commands[5]?.type === 'L' && commands[5].to.x, 196, 'الساق اليسرى عند x=196');
});

test('تسلسل الحركة والتثبيت والتلاشي ضمن الحدود المحددة', () => {
  const timeline = AANI_WELCOME_TIMELINE;
  const end = (phase: { start: number; duration: number }) => phase.start + phase.duration;

  // 1) قبعة A أولاً (0–120) قبل بقية الرمز.
  assert.equal(timeline.cap.start, 0, 'بداية ظهور القبعة');
  assert.equal(end(timeline.cap), 120, 'نهاية ظهور القبعة 120ms');

  // 2) رسم A معكوساً (100–820).
  assert.equal(timeline.a.start, 100, 'بداية رسم A 100ms');
  assert.equal(end(timeline.a), 820, 'نهاية رسم A 820ms');

  // 3) رسم n (760–1160) بتداخل مع نهاية A لا يتجاوز 15%.
  assert.equal(timeline.n.start, 760, 'بداية رسم n 760ms');
  assert.equal(end(timeline.n), 1160, 'نهاية رسم n 1160ms');
  const overlap = end(timeline.a) - timeline.n.start;
  assert(overlap >= 0, 'لا يبدأ n بعد A بكثير');
  assert(overlap <= timeline.a.duration * 0.15, `تداخل n مع A ${overlap}ms ≤ 15%`);

  // 4) رسم i (1100–1400): الساق أولاً ثم النقطة بعدها.
  assert.equal(timeline.iStem.start, 1100, 'بداية رسم i 1100ms');
  assert(end(timeline.iStem) <= timeline.iDot.start, 'النقطة لا تظهر قبل اكتمال الساق');
  assert(end(timeline.iDot) <= 1400, 'نهاية i ضمن 1400ms');
  assert(timeline.iStem.start >= end(timeline.a), 'i لا يبدأ قبل اكتمال A');

  // 5) التثبيت والترحيب (1400–1750) ثم التلاشي (150–200).
  assert.equal(timeline.greeting.start, 1400, 'ظهور عبارة الترحيب مع التثبيت');
  assert.equal(timeline.hold.start, 1400, 'بداية التثبيت 1400ms');
  assert.equal(timeline.hold.duration, 350, 'مدة التثبيت 350ms');
  assert.equal(end(timeline.hold), AANI_WELCOME_TOTAL_MS, 'نهاية التثبيت 1750ms');
  assert(timeline.fadeOut >= 150 && timeline.fadeOut <= 200, 'مدة التلاشي 150–200ms');

  // الإجمالي مع التلاشي (1750 + 180 = 1930) ضمن 1.8–2.0 ثانية.
  const total = AANI_WELCOME_TOTAL_MS + timeline.fadeOut;
  assert(total >= 1800 && total <= 2000, `المجموع ${total}ms ضمن 1.8–2.0s`);

  // منحنى easeInOutCubic، وعبارة الترحيب العربية.
  assert.equal(AANI_WELCOME_EASING, 'cubic-bezier(0.645, 0.045, 0.355, 1)');
  assert.equal(AANI_WELCOME_GREETING, 'أهلاً بك في آني');
});

test('إخفاء شاشة الترحيب ينتظر الحركة والجاهزية، ويتقلص مع تقليل الحركة', () => {
  assert.equal(shouldDismissAaniWelcome(false, false), false, 'لا إخفاء قبل الحركة ولا الجاهزية');
  assert.equal(shouldDismissAaniWelcome(false, true), false, 'لا إخفاء قبل اكتمال الحركة');
  assert.equal(shouldDismissAaniWelcome(true, false), false, 'لا إخفاء قبل جاهزية البوابة');
  assert.equal(shouldDismissAaniWelcome(true, true), true, 'الإخفاء بعد الحركة والجاهزية معاً');

  assert.equal(aaniWelcomeSequenceMs(false), AANI_WELCOME_TOTAL_MS, 'المدة العادية');
  assert.equal(aaniWelcomeSequenceMs(true), AANI_WELCOME_REDUCED_MS, 'المدة المختصرة مع تقليل الحركة');
  assert(AANI_WELCOME_REDUCED_MS < AANI_WELCOME_TOTAL_MS, 'المختصرة أقصر من العادية');
});

test('شاشة الترحيب مرة واحدة لكل تشغيل بارد (إعادة التصيير لا تعيدها)', () => {
  resetAaniWelcomeShownForTests();
  assert.equal(aaniWelcomeAlreadyShown(), false, 'قبل أول عرض');
  markAaniWelcomeShown();
  assert.equal(aaniWelcomeAlreadyShown(), true, 'بعد أول عرض');
  markAaniWelcomeShown();
  assert.equal(aaniWelcomeAlreadyShown(), true, 'العرض الثاني لا يغيّرها');
  resetAaniWelcomeShownForTests();
  assert.equal(aaniWelcomeAlreadyShown(), false, 'إعادة الضبط للاختبارات');
});

test('الهيدر: الشعار الكامل Ani في مركز حقيقي ولا يغيّر الأزرار', () => {
  // الشعار الكامل في موضع الهيدر المحدد وحده؛ ومؤشر التحديث (شعار Ani نفسه
  // المتحرك) في AaniRefreshIndicator مستقلاً تحت الهيدر — لا دائرة ولا رمز مفرد.
  assert.equal(topBar.includes('<AaniWordmark className="unified-wordmark-logo" />'), true, 'الشعار الكامل في الهيدر');
  assert.equal(topBar.includes('AaniBrandLogo'), false, 'لا رمز مفرد للتحديث في الهيدر');
  assert.equal(topBar.includes('refresh-zone'), false, 'لا منطقة سحب دائرية في الهيدر');
  assert.equal(topBar.includes('spinner-circle'), false, 'لا دائرة انتظار في الهيدر');
  assert.equal(topBar.includes('unified-brand-logo'), false, 'لا شعار مربع قديم في الهيدر');
  const headerLink = /<Link href="\/feed" className="unified-profile-section"[^>]*>[\s\S]*?<\/Link>/.exec(topBar)?.[0] ?? '';
  assert(headerLink.includes('AaniWordmark'), 'الشعار داخل رابط الهيدر');
  assert.equal(headerLink.includes('AaniBrandLogo'), false, 'لا رمز مفرد داخل رابط الهيدر');

  // الأزرار كما هي: الأشخاص القريبون والإشعارات والإضافة والعداد والأسماء.
  for (const marker of [
    'aria-label="الأشخاص القريبون"',
    'aria-label="الإشعارات"',
    'aria-label="إضافة"',
    'unified-nearby-button',
    'unified-actions-section',
    'unified-unread-count',
    'onOpenNearby',
    'onOpenNotifications',
    'onOpenCreatePost',
  ]) {
    assert.equal(topBar.includes(marker), true, `عنصر الهيدر محفوظ: ${marker}`);
  }

  // التمركز: شبكة بثلاثة أعمدة (1fr | auto | 1fr) وعمود الشعار الأوسط مستقل.
  const headerRule = /\.unified-top-header \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(headerRule, /display:\s*grid/, 'الهيدر شبكة');
  assert.match(headerRule, /grid-template-columns:\s*minmax\(0, 1fr\) auto minmax\(0, 1fr\)/, 'ثلاثة أعمدة متساوية الطرفين');

  const profileRule = /\.unified-profile-section \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(profileRule, /grid-column:\s*2/, 'الشعار في العمود الأوسط');
  assert.match(profileRule, /justify-self:\s*center/, 'توسيط أفقي داخل عموده');
  assert.equal(/position:\s*absolute/.test(profileRule), false, 'لا تمركز مطلق يعتمد على الأزرار');
  assert.equal(/left:\s*50%/.test(profileRule), false, 'لا left 50% مع translate');

  const nearbyRule = /\.unified-nearby-button \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(nearbyRule, /grid-column:\s*1/, 'زر القريبين في العمود الأول');
  assert.match(nearbyRule, /justify-self:\s*start/, 'زر القريبين عند بداية الصف (RTL/LTR)');

  const actionsRule = /\.unified-actions-section \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(actionsRule, /grid-column:\s*3/, 'أزرار الإجراءات في العمود الثالث');
  assert.match(actionsRule, /justify-self:\s*end/, 'أزرار الإجراءات عند نهاية الصف');

  // ارتفاع الشعار 30–34px، ومقاسات بقية الشعارات كما هي.
  const wordmarkRule = /\.unified-wordmark-logo \{([^}]*)\}/.exec(css)?.[1] ?? '';
  const height = Number(/height:\s*(\d+)px/.exec(wordmarkRule)?.[1]);
  assert(height >= 30 && height <= 34, `ارتفاع شعار الهيدر ${height}px ضمن 30–34`);
  assert.match(wordmarkRule, /width:\s*auto/, 'العرض تلقائي حسب النسبة الهندسية');
  assert.match(css, /\.unified-brand-logo \{[^}]*height:\s*40px/, 'مقاس شعار التحديث كما هو (40px)');
  assert.match(css, /\.loading-brand-logo \{[^}]*height:\s*96px/, 'مقاس شعار شاشات التحميل كما هو (96px)');

  // شاشة ضيقة (320px): هوامش أقل تمنع تداخل الشعار مع الأزرار.
  assert.match(css, /@media \(max-width: 360px\) \{[\s\S]*?\.unified-top-header \{/, 'تخطيط الشاشة الضيقة');
});

test('شاشة الترحيب طبقة فوق التطبيق: لا تتجاوز البوابات ولا تستبدل شاشة الانتظار', () => {
  // App يرسم المحتوى داخل حاوية inert/aria-hidden ثم شاشة الترحيب فوقها في
  // الموضع نفسه دائماً (آخر عنصر في الشظية الجذرية).
  assert.equal(appSource.includes("import AaniWelcomeAnimation from '@/components/branding/AaniWelcomeAnimation'"), true, 'استيراد شاشة الترحيب');
  assert.match(
    appSource,
    /return \(\s*<>\s*<div\s+className="aani-app-underlay"[\s\S]*?>\s*\{content\}\s*<\/div>\s*\{welcomeOverlay\}\s*<\/>/,
    'شاشة الترحيب فوق المحتوى في الشظية الجذرية',
  );
  // الحاوية لا تُضيف صندوقاً: display: contents فلا إزاحة ولا تغيير تخطيط.
  assert.match(css, /\.aani-app-underlay \{\s*display:\s*contents;\s*\}/, 'حاوية display: contents');
  // المحتوى خلف الشاشة غير قابل للتركيز والتفاعل أثناء عرضها (inert + aria-hidden).
  assert.equal(appSource.includes('inert={welcomeVisible}'), true, 'inert على المحتوى أثناء الشاشة');
  assert.equal(appSource.includes('aria-hidden={welcomeVisible ? true : undefined}'), true, 'aria-hidden على المحتوى أثناء الشاشة');
  // قفل تمرير الصفحة أثناء الشاشة واستعادة الحالة الأصلية بعد إزالتها.
  assert.equal(appSource.includes("body.style.overflow = 'hidden';"), true, 'قفل تمرير الصفحة أثناء الشاشة');
  assert.equal(appSource.includes('body.style.overflow = previousOverflow;'), true, 'استعادة التمرير بعد إزالة الشاشة');
  assert.equal(appSource.includes('const welcomeReady = !authPending && gate !== \'loading\';'), true, 'الجاهزية من البوابة');
  assert.equal(appSource.includes('aaniWelcomeAlreadyShown'), true, 'مرة واحدة لكل تشغيل بارد');
  assert.equal(appSource.includes('markAaniWelcomeShown'), true, 'تُعلَّم بعد العرض');

  // البوابات وشاشات الانتظار والأخطاء كما هي: شاشة الترحيب لا تستبدلها.
  for (const marker of [
    'function BrandLoadingScreen',
    '<BrandLoadingScreen />',
    'ProfileLoadErrorScreen',
    'resolveAuthGate',
    'MfaChallengePage',
    'SuspensionScreen',
    'OnboardingPage',
    '<AaniBrandLogo className="loading-brand-logo" background />',
  ]) {
    assert.equal(appSource.includes(marker), true, `المسار محفوظ: ${marker}`);
  }
  // بعد اكتمال الانتقال لا تبقى شاشة الترحيب (تُزال من الشجرة بـwelcomeVisible=false).
  assert.equal(appSource.includes('setWelcomeVisible(false)'), true, 'إزالة شاشة الترحيب بعد التلاشي');

  // المكوّن: طبقة ثابتة، مؤقتات تُلغى عند unmount، وتقليل الحركة مدعوم.
  assert.equal(welcomeComponent.includes('window.clearTimeout(sequenceTimerRef.current)'), true, 'إلغاء مؤقّت التسلسل عند unmount');
  assert.equal(welcomeComponent.includes('window.clearTimeout(fadeTimerRef.current)'), true, 'إلغاء مؤقّت التلاشي عند unmount/التراجع');
  assert.equal(welcomeComponent.includes('mountedRef.current = false'), true, 'تعليم الإزالة قبل إلغاء المؤقّتات');
  assert.equal(welcomeComponent.includes('prefers-reduced-motion: reduce'), true, 'احترام تقليل الحركة');
  assert.equal(welcomeComponent.includes('AANI_WELCOME_GREETING'), true, 'عبارة الترحيب العربية');
  assert.equal(welcomeComponent.includes('<AaniWordmark className="aani-welcome-mark" animation="welcome" decorative />'), true, 'الشعار المتحرك زخرفي');
  assert.equal(/<img|\.png|\.gif|\.mp4|<video/.test(welcomeComponent), false, 'لا صورة ولا GIF ولا فيديو للحركة');
  // آلة الحالة: nextAaniWelcomePhase هي التي تحكم الانتقالات، وonFinished مرة واحدة.
  assert.equal(welcomeComponent.includes('nextAaniWelcomePhase(current, sequenceDoneRef.current, readyRef.current)'), true, 'الانتقال من آلة الحالة');
  assert.equal(welcomeComponent.includes('if (phaseRef.current === \'finished\') return;'), true, 'منع نداء onFinished مرتين');
  assert.equal(welcomeComponent.includes('readyRef.current = ready;'), true, 'تحديث مرجع ready في كل تصيير');
  assert.equal(welcomeComponent.includes('onFinishedRef.current = onFinished;'), true, 'مرجع onFinished للـCallback الأحدث');
  // سحب الجاهزية أثناء التلاشي يلغي المؤقّت فوراً ويعيد الحالة holding.
  assert.equal(welcomeComponent.includes('clearFadeTimer();'), true, 'إلغاء مؤقّت التلاشي');
  assert.equal(welcomeComponent.includes("if (!readyRef.current) {"), true, 'فحص الجاهزية عند انتهاء المؤقّت');
  // الدور الدلالي والإعلان مرة واحدة.
  assert.equal(welcomeComponent.includes('role="status"'), true, 'دور status');
  assert.equal(welcomeComponent.includes('aria-live="polite"'), true, 'aria-live polite');
  assert.equal(welcomeComponent.includes('aria-atomic="true"'), true, 'aria-atomic');
  assert.equal(welcomeComponent.includes('data-aani-welcome={phase}'), true, 'طور الشاشة للاختبارات');
  // المؤقّت واحد للفيديو المختار: نفس fadeMs للـCSS وللمؤقّت.
  assert.equal(welcomeComponent.includes("'--aani-welcome-fade': `${fadeMs}ms`"), true, 'مدة التلاشي في CSS variable');
  assert.equal(welcomeComponent.includes(', fadeMs);'), true, 'المؤقّت بالمدة نفسها');
});

test('حركة الشاشة في CSS: keyframes ومتغيرات الأزمنة وتقليل الحركة', () => {
  assert.match(css, /\.aani-welcome \{[^}]*position:\s*fixed/, 'الطبقة الثابتة');
  assert.match(css, /\.aani-welcome \{[^}]*z-index:\s*12000/, 'فوق كل طبقات التطبيق');
  assert.match(css, /\.aani-welcome \{[^}]*overscroll-behavior:\s*contain/, 'لا تمرير خلف الشاشة');
  assert.match(css, /\.aani-welcome \{[^}]*touch-action:\s*none/, 'لا لمس خلف الشاشة');
  assert.match(css, /\.aani-welcome\.is-leaving \{[^}]*opacity:\s*0/, 'التلاشي الناعم');
  assert.match(css, /@keyframes aani-welcome-draw \{\s*to \{ stroke-dashoffset: 0; \}/, 'رسم الخطوط بـstroke-dashoffset');
  assert.match(
    css,
    /\.aani-welcome-a,\s*\.aani-welcome-n,\s*\.aani-welcome-i-stem \{[^}]*stroke-dasharray:\s*1;[^}]*stroke-dashoffset:\s*1;/,
    'pathLength مع dasharray وdashoffset في قاعدة الخطوط',
  );
  assert.match(css, /var\(--aani-welcome-a-delay, 100ms\)/, 'زمن A من مصدر الأزمنة');
  assert.match(css, /var\(--aani-welcome-n-delay, 760ms\)/, 'زمن n من مصدر الأزمنة');
  assert.match(css, /var\(--aani-welcome-i-stem-delay, 1100ms\)/, 'زمن ساق i من مصدر الأزمنة');
  assert.match(css, /var\(--aani-welcome-i-dot-delay, 1300ms\)/, 'زمن نقطة i من مصدر الأزمنة');
  assert.match(css, /var\(--aani-welcome-fade, 180ms\)/, 'زمن التلاشي');
  assert.match(css, /@keyframes aani-welcome-cap \{\s*from \{ opacity: 0; transform: scale\(0\.86\); \}/, 'ظهور القبعة بتكبير خفيف');
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.aani-welcome-a,\s*\.aani-welcome-n,\s*\.aani-welcome-i-stem \{\s*animation: none;\s*stroke-dashoffset: 0;/,
    'تقليل الحركة: الشعار كاملاً فوراً',
  );
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.aani-welcome-cap,\s*\.aani-welcome-i-dot,\s*\.aani-welcome-greeting \{\s*animation: none;\s*opacity: 1;/,
    'تقليل الحركة: ظهور النقطة والعبارة فوراً',
  );
  // لا Override لمدة التلاشي في CSS: المدة من --aani-welcome-fade وحده (المكوّن).
  assert.equal(/\.aani-welcome \{\s*transition-duration/.test(css), false, 'لا transition-duration منفصل عن المكوّن');
  const welcomeReduced = (() => {
    for (const match of css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{/g)) {
      const start = match.index ?? 0;
      const nextMedia = css.indexOf('@media', start + 10);
      const block = css.slice(start, nextMedia === -1 ? undefined : nextMedia);
      if (block.includes('.aani-welcome-a')) return block;
    }
    return '';
  })();
  assert(welcomeReduced.length > 0, 'كتلة تقليل الحركة للشعار موجودة');
  assert.equal(welcomeReduced.includes('transition-duration'), false, 'لا Override لمدة التلاشي داخل تقليل الحركة');
});

test('طبقة شاشة الترحيب أعلى من كل طبقات التطبيق ولا سلف يحاصرها في Stacking Context', () => {
  const zIndexMatches = [...css.matchAll(/z-index:\s*(\d+)/g)];
  const values = zIndexMatches.map(match => Number(match[1]));
  const welcomeRule = /\.aani-welcome \{([^}]*)\}/.exec(css)?.[1] ?? '';
  const welcomeZ = Number(/z-index:\s*(\d+)/.exec(welcomeRule)?.[1]);
  assert(welcomeZ >= 12000, `z-index شاشة الترحيب ${welcomeZ} أعلى من 11000`);
  const others = [...css.matchAll(/z-index:\s*(\d+)\s*;/g)].map(match => Number(match[1])).filter(value => value !== welcomeZ);
  const highestOther = Math.max(...others);
  assert(highestOther > 0, 'طبقات التطبيق موجودة');
  assert(welcomeZ > highestOther, `شاشة الترحيب (${welcomeZ}) أعلى من كل طبقات التطبيق (${highestOther})`);
  assert.equal(values.length > 0, true, 'قيم z-index مقروءة');
  // عناصر تحكم صفحات الاختبار وحدها أعلى منها.
  const harness = appFile('src', 'test', 'appRuntimeHarness.tsx');
  const harnessZ = Number(/zIndex:\s*(\d+)/.exec(harness)?.[1]);
  assert(harnessZ > welcomeZ, `أدوات الاختبار (${harnessZ}) فوق شاشة الترحيب (${welcomeZ})`);
  // لا سلف يفتح Stacking Context حول الشاشة: html/body/#root/.app-frame بلا
  // transform/opacity/filter/isolation/z-index/perspective/will-change/contain.
  const stackingProps = /(^|[;{])\s*(transform|opacity|filter|backdrop-filter|isolation|z-index|perspective|will-change|contain)\s*:/;
  for (const selector of ['html, body, #root', 'body', '#root']) {
    const rule = new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
    assert.equal(stackingProps.test(rule), false, `${selector}: لا Stacking Context`);
  }
  // الشظية الجذرية في App: الحاوية ثم شاشة الترحيب أخيراً (بلا سلف بينهما).
  assert.equal(appSource.includes('className="aani-app-underlay"'), true, 'حاوية المحتوى تحت الترحيب');
  const underlayRule = /\.aani-app-underlay \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.equal(stackingProps.test(underlayRule), false, 'الحاوية (display: contents) لا تفتح Stacking Context');
});

test('مدة التلاشي: مصدر واحد للـCSS وللمؤقّت في العادي وتقليل الحركة', () => {
  assert.equal(AANI_WELCOME_TIMELINE.fadeOut, 180);
  assert.equal(AANI_WELCOME_TIMELINE.fadeOutReduced, 80);
  assert.equal(aaniWelcomeFadeMs(false), AANI_WELCOME_TIMELINE.fadeOut);
  assert.equal(aaniWelcomeFadeMs(true), AANI_WELCOME_TIMELINE.fadeOutReduced);
  assert(aaniWelcomeFadeMs(true) < aaniWelcomeFadeMs(false), 'تلاشي تقليل الحركة أقصر');
  // CSS يقرأ المتغيّر نفسه الذي يضبطه المكوّن.
  const welcomeRule = /\.aani-welcome \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(welcomeRule, /transition:\s*opacity var\(--aani-welcome-fade, 180ms\) ease-out/, 'الانتقال من المتغيّر');
  assert.match(welcomeComponent, /'--aani-welcome-fade': `\$\{fadeMs\}ms`/, 'المكوّن يضبط المتغيّر من المدة الفعلية');
  assert.match(welcomeComponent, /const fadeMs = aaniWelcomeFadeMs\(/, 'المدة من مصدر الأزمنة');
  assert.equal(welcomeComponent.includes(', fadeMs);'), true, 'المؤقّت بالمدة الفعلية نفسها');
});

test('آلة حالة شاشة الترحيب: animating ← holding/leaving ← finished وقواعد سحب الجاهزية', () => {
  // animating: لا تلاشي قبل اكتمال الحركة الدنيا.
  assert.equal(nextAaniWelcomePhase('animating', false, true), 'animating', 'ready قبل التسلسل لا يبدأ التلاشي');
  assert.equal(nextAaniWelcomePhase('animating', false, false), 'animating', 'غير جاهز قبل التسلسل يبقى animating');
  // بعد التسلسل: ready → leaving، غير جاهز → holding.
  assert.equal(nextAaniWelcomePhase('animating', true, true), 'leaving', 'التلاشي بعد التسلسل والجاهزية');
  assert.equal(nextAaniWelcomePhase('animating', true, false), 'holding', 'الانتظار بعد التسلسل بلا جاهزية');
  // holding: ready → leaving، وإلا تبقى.
  assert.equal(nextAaniWelcomePhase('holding', true, true), 'leaving', 'holding ثم ready → leaving');
  assert.equal(nextAaniWelcomePhase('holding', true, false), 'holding', 'holding تبقى');
  // leaving: سحب الجاهزية يعيدها holding، وready تبقى leaving.
  assert.equal(nextAaniWelcomePhase('leaving', true, true), 'leaving', 'leaving مع ready');
  assert.equal(nextAaniWelcomePhase('leaving', true, false), 'holding', 'سحب ready أثناء التلاشي → holding');
  // finished نهائية: لا تخرج منها مهما تغيّرت ready أو التسلسل.
  for (const ready of [true, false]) {
    for (const sequence of [true, false]) {
      assert.equal(nextAaniWelcomePhase('finished', sequence, ready), 'finished', 'finished نهائية');
    }
  }
  // تسلسل سحب وإعادة الجاهزية مراراً ينتهي إلى finished بعد عودة ready.
  let phase: AaniWelcomePhase = 'animating';
  phase = nextAaniWelcomePhase(phase, true, true); // leaving
  assert.equal(phase, 'leaving');
  phase = nextAaniWelcomePhase(phase, true, false); // holding (إلغاء)
  assert.equal(phase, 'holding');
  phase = nextAaniWelcomePhase(phase, true, true); // leaving من جديد
  assert.equal(phase, 'leaving');
  phase = nextAaniWelcomePhase(phase, true, false); // holding مرة أخرى
  assert.equal(phase, 'holding');
  phase = nextAaniWelcomePhase(phase, true, true);
  assert.equal(phase, 'leaving');
  phase = nextAaniWelcomePhase('finished', true, true);
  assert.equal(phase, 'finished');
});

test('معرّف mask فريد لكل نسخة: useId والمعرّف نفسه للـmask والمرجع', () => {
  assert.equal(wordmarkComponent.includes("import { useId } from 'react'"), true, 'useId مستورد');
  assert.equal(wordmarkComponent.includes('const instanceId = useId()'), true, 'معرّف النسخة من useId');
  assert.match(wordmarkComponent, /const maskId = `aani-\$\{animation === 'welcome' \? 'welcome' : 'wordmark'\}-cut-\$\{instanceId\}`/, 'معرّف mask فريد من useId');
  assert.equal(wordmarkComponent.includes("<mask\n          id={maskId}"), true, 'الـmask بالمعرّف نفسه');
  assert.equal(wordmarkComponent.includes('<g mask={`url(#${maskId})`}>'), true, 'المرجع url(#…) بالمعرّف نفسه');
  // لا معرّف ثابت مكرر بين النسخ.
  assert.equal(/aani-welcome-cut'|aani-wordmark-cut'/.test(wordmarkComponent), false, 'لا معرّف mask ثابت');
  // زخرفي: يُخفى عن قارئات الشاشة ولا يُعلن مرتين.
  assert.equal(wordmarkComponent.includes("role={decorative ? 'presentation' : 'img'}"), true, 'دور img للهيدر وزخرفي للترحيب');
  assert.equal(wordmarkComponent.includes('aria-label={decorative ? undefined : title}'), true, 'لا اسم وصول للشعار الزخرفي');
  assert.equal(wordmarkComponent.includes('aria-hidden={decorative ? true : undefined}'), true, 'aria-hidden للشعار الزخرفي');
});

test('الشعار الخارجي و«قصتك» والأيقونات الأخرى لم تتغير', () => {
  // الشعار الكامل (AaniWordmark) في موضعين فقط: الهيدر وشاشة الترحيب
  // (ملفات الاختبار ومجلد src/test لا تُحسب: تذكر الاسم للتحقق فقط).
  const isTestFile = (file: string): boolean => {
    const normalized = file.replace(/\\/g, '/');
    return /\.test\.(ts|tsx)$/.test(normalized) || normalized.startsWith('test/');
  };
  const users = walkFiles(SRC_DIR)
    .filter(file => /\.(tsx|ts)$/.test(file))
    .filter(file => !isTestFile(file))
    .filter(file => readText(join(SRC_DIR, file)).includes('AaniWordmark'))
    .map(file => file.replace(/\\/g, '/'));
  assert.deepEqual(
    users.sort(),
    [
      'components/AaniWordmark.tsx',
      'components/branding/AaniWelcomeAnimation.tsx',
      'components/shell/AaniRefreshIndicator.tsx',
      'components/shell/UnifiedTopBar.tsx',
    ].sort(),
    `الشعار الكامل يُستخدم في الهيدر وشاشة الترحيب ومؤشر التحديث فقط: ${users.join(', ')}`,
  );

  // «قصتك» وصور الحساب كما هي: لا شعار كامل فيها.
  for (const file of [
    join('components', 'stories', 'StoriesStrip.tsx'),
    join('components', 'Avatar.tsx'),
    join('components', 'DefaultAvatar.tsx'),
  ]) {
    const content = appFile('src', file);
    assert.equal(content.includes('AaniWordmark'), false, `${file}: لا شعار كامل في «قصتك» أو الصور الافتراضية`);
    assert.equal(content.includes('AaniWelcomeAnimation'), false, `${file}: لا شاشة ترحيب في «قصتك»`);
  }

  // شاشة الترحيب في App وحده (لا تُستورد في صفحة أخرى؛ تعليق التوثيق لا يهم).
  const welcomeComponentPath = 'components/branding/AaniWelcomeAnimation.tsx';
  const welcomeUsers = walkFiles(SRC_DIR)
    .filter(file => /\.(tsx|ts)$/.test(file))
    .filter(file => !isTestFile(file))
    .filter(file => file === join('components', 'branding', 'AaniWelcomeAnimation.tsx')
      || readText(join(SRC_DIR, file)).includes("from '@/components/branding/AaniWelcomeAnimation'"))
    .map(file => file.replace(/\\/g, '/'));
  assert.deepEqual(
    welcomeUsers.sort(),
    ['App.tsx', welcomeComponentPath].sort(),
    `شاشة الترحيب تُستورد في App ومكوّنها فقط: ${welcomeUsers.join(', ')}`,
  );

  // أيقونة الإشعارات (الرمز المفرد A) لم تتغير: ثلاثة مسارات فقط، لا n ولا i.
  const notificationVector = appFile('android', 'app', 'src', 'main', 'res', 'drawable', 'ic_stat_aani.xml');
  assert.equal(notificationVector.includes(AANI_LOGO_CAP_PATH), true, 'قبعة الرمز في أيقونة الإشعارات');
  assert.equal(notificationVector.includes('M 362 336'), false, 'لا حرف n في أيقونة الإشعارات');
  assert.equal(notificationVector.includes('M 472 336'), false, 'لا حرف i في أيقونة الإشعارات');

  // أيقونة PWA للرمز المفرد (icon.svg) نسخة المصدر الرسمي بلا n ولا i.
  const pwaIcon = appFile('public', 'icons', 'icon.svg');
  assert.equal(pwaIcon.includes('M 362 336'), false, 'لا حرف n في أيقونة PWA');
  assert.equal(pwaIcon.includes(AANI_LOGO_STROKE_PATH), true, 'مسار A الرسمي في أيقونة PWA');

  // لا شعار كامل في شاشات التحميل/الخطأ/بطاقة «حول» (موضعان فقط للشعار الكامل).
  const profile = appFile('src', 'pages', 'ProfilePage.tsx');
  assert.equal(profile.includes('AaniWordmark'), false, 'بطاقة «حول» تبقى الرمز المفرد');
  assert.equal(appFile('src', 'components', 'AaniBrandLogo.tsx').includes('AaniWordmark'), false, 'AaniBrandLogo كما هو');
});
