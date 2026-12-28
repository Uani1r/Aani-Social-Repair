/**
 * دورة التحديث الموحّدة ومؤشر Ani المتحرك (بدل الدوائر الوردية القديمة).
 *
 * الاختبارات هنا بلا متصفح: دورة التحديث في lib/contentRefresh.ts منطق خالص
 * (نافذة وهمية لـaani:content-refresh)، وأما الشعار والأوضاع فتُتحقق من مصادر
 * الصفحات والأنماط نفسها: لا دائرة ولا Loader2 في الرئيسية، ولا refresh-logo في
 * الهيدر، ومؤشر Ani يستعمل AaniWordmark نفسه بحركة الترحيب.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';

import {
  isContentRefreshing,
  isExplicitRefreshEvent,
  registerContentRefreshRequest,
  requestContentRefresh,
  subscribeContentRefresh,
} from './contentRefresh';
import {
  isPullRefreshAtStart,
  isPullRefreshRelease,
  PULL_REFRESH_AXIS_RATIO,
  PULL_REFRESH_START_NOISE_PX,
  PULL_REFRESH_THRESHOLD_PX,
  PULL_REFRESH_TRAVEL_PX,
} from './pullRefreshGesture';
import { AANI_WELCOME_TIMELINE } from '../components/branding/aaniWelcomeTimeline';

const SRC_ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const readSrc = (path: string): string => readFileSync(join(SRC_ROOT, path), 'utf8');
const readApp = (path: string): string => readFileSync(join(APP_ROOT, path), 'utf8');

type Listener = (event: Event) => void;

/** نافذة وهمية تكفي لحدث aani:content-refresh (بلا DOM). */
class FakeWindow {
  readonly events: Event[] = [];
  private readonly listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: Event): boolean {
    this.events.push(event);
    for (const listener of Array.from(this.listeners.get(event.type) ?? [])) {
      listener(event);
    }
    return true;
  }
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** ينتظر حتى تُستهلك الطوابير المجهرية التي تطلق فيها الدورة الحدث. */
async function flushMicrotasks() {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

function withFakeWindow(run: (fake: FakeWindow) => Promise<void>) {
  return async () => {
    const previousWindow = (globalThis as { window?: unknown }).window;
    const fake = new FakeWindow();
    (globalThis as { window?: unknown }).window = fake as unknown as Window;
    try {
      await run(fake);
      assert.equal(isContentRefreshing(), false, 'المؤشر يعود مخفياً بعد نهاية الاختبار');
    } finally {
      (globalThis as { window?: unknown }).window = previousWindow;
    }
  };
}

test('مؤشر التحديث يظهر أثناء الجلب الفعلي وحده ويختفي بعد انتهائه', withFakeWindow(async (fake) => {
  const states: boolean[] = [];
  const unsubscribe = subscribeContentRefresh(() => states.push(isContentRefreshing()));
  assert.equal(isContentRefreshing(), false, 'لا مؤشر قبل أي طلب');

  const pending = deferred();
  let requests = 0;
  const onRefresh = (event: Event) => {
    requests += 1;
    registerContentRefreshRequest(event, pending.promise);
  };
  fake.addEventListener('aani:content-refresh', onRefresh);
  try {
    const refresh = requestContentRefresh();
    assert.equal(isContentRefreshing(), true, 'المؤشر يبدأ مع بدء التحديث الفعلي');
    assert.deepEqual(states, [true], 'المستمعون يُبلَّغون عند البداية');

    await flushMicrotasks();
    assert.equal(requests, 1, 'الحدث يُطلق مرة واحدة');
    assert.equal(isContentRefreshing(), true, 'المؤشر باقٍ ما دام الجلب جارياً');

    // طلب ثانٍ أثناء الجلب: ينتظر الأول ولا يبدأ جلباً ولا دورة مؤشر ثانية.
    const second = requestContentRefresh();
    assert.equal(second, refresh, 'طلب واحد متزامن فقط');
    await flushMicrotasks();
    assert.equal(requests, 1, 'لا تكرار للحدث أثناء الجلب');
    assert.equal(fake.events.length, 1, 'حدث واحدة فقط');
    assert.equal(isContentRefreshing(), true, 'المؤشر لا يُكرَّر ولا يختفي مبكراً');

    pending.resolve();
    await refresh;
    assert.equal(isContentRefreshing(), false, 'المؤشر يختفي بعد نجاح الجلب');
    assert.deepEqual(states, [true, false], 'بداية ثم نهاية واحدة');
  } finally {
    fake.removeEventListener('aani:content-refresh', onRefresh);
    unsubscribe();
  }
}));

test('المؤشر يختفي بعد فشل الجلب أو فشل مهمة الصفحة ولا يبقى معلقاً', withFakeWindow(async (fake) => {
  const onRefresh = (event: Event) => {
    registerContentRefreshRequest(event, Promise.reject(new Error('test: fetch failed')));
  };
  fake.addEventListener('aani:content-refresh', onRefresh);
  try {
    await requestContentRefresh();
    assert.equal(isContentRefreshing(), false, 'فشل الجلب يُنهي دورة المؤشر');
  } finally {
    fake.removeEventListener('aani:content-refresh', onRefresh);
  }

  const states: boolean[] = [];
  const unsubscribe = subscribeContentRefresh(() => states.push(isContentRefreshing()));
  try {
    await requestContentRefresh({
      task: () => Promise.reject(new Error('test: task failed')),
    });
    assert.equal(isContentRefreshing(), false, 'فشل مهمة الصفحة يُنهي دورة المؤشر');
    assert.deepEqual(states, [true, false], 'البداية والنهاية حدثتا رغم الفشل');
  } finally {
    unsubscribe();
  }

  // بعد الفشل يعمل طلب جديد من جديد (لا يبقى الطلب المعلّق محبوساً).
  await requestContentRefresh();
  assert.equal(isContentRefreshing(), false);
}));

test('بلا مستمع يسجّل جلباً: لا مؤشر ولا نجاح وهمي — تنتهي الدورة بلا جلب', withFakeWindow(async (fake) => {
  const states: boolean[] = [];
  const unsubscribe = subscribeContentRefresh(() => states.push(isContentRefreshing()));
  try {
    const eventsBefore = fake.events.length;
    const completed = await requestContentRefresh();
    assert.equal(completed, undefined, 'الطلب يُحسم بلا جلب');
    assert.equal(isContentRefreshing(), false, 'بلا جلب مسجّل لا يظهر مؤشر');
    assert.deepEqual(states, [], 'ولا يُبلَّغ المستمعون ببداية ولا نهاية');
    assert.equal(fake.events.length - eventsBefore, 1, 'الحدث يُطلق مرة واحدة');

    // مستمع لا يسجّل جلباً (لا waitUntil) كأنه غير موجود: لا مؤشر أيضاً.
    const silentListener = () => {};
    fake.addEventListener('aani:content-refresh', silentListener);
    await requestContentRefresh();
    assert.equal(isContentRefreshing(), false, 'مستمع بلا جلب لا يُظهر مؤشراً');
    assert.deepEqual(states, [], 'ولا بداية دورة بلا جلب');
    fake.removeEventListener('aani:content-refresh', silentListener);

    // ومع مستمع يسجّل جلباً يظهر المؤشر ثم يختفي بانتهائه.
    const onRefresh = (event: Event) => {
      registerContentRefreshRequest(event, Promise.resolve());
    };
    fake.addEventListener('aani:content-refresh', onRefresh);
    await requestContentRefresh();
    assert.deepEqual(states, [true, false], 'مع جلب مسجّل: بداية ونهاية');
    fake.removeEventListener('aani:content-refresh', onRefresh);

    // طلب أثناء طلب جارٍ: يعود بالطلب نفسه ولا يكرر الحدث ولا يبدأ دورة ثانية.
    const pending = deferred();
    const eventsBeforeGated = fake.events.length;
    const gated = (event: Event) => {
      registerContentRefreshRequest(event, pending.promise);
    };
    fake.addEventListener('aani:content-refresh', gated);
    const first = requestContentRefresh();
    const second = requestContentRefresh();
    assert.equal(second, first, 'طلب واحد متزامن');
    assert.equal(isContentRefreshing(), true, 'المؤشر ظاهر أثناء الجلب');
    assert.equal(fake.events.length - eventsBeforeGated, 1, 'حدث واحد للطلب المتزامن');
    pending.resolve();
    await first;
    assert.equal(isContentRefreshing(), false, 'المؤشر يختفي بعد انتهاء الجلب');
    fake.removeEventListener('aani:content-refresh', gated);
  } finally {
    unsubscribe();
  }
}));

test('مهمة الصفحة (البحث/الملف الشخصي) تُنتظر داخل دورة المؤشر نفسها', withFakeWindow(async () => {
  const order: string[] = [];
  const gate = deferred();
  let activeDuringTask: boolean | null = null;

  const refresh = requestContentRefresh({
    task: async () => {
      order.push('task:start');
      activeDuringTask = isContentRefreshing();
      await gate.promise;
      order.push('task:end');
    },
  });
  assert.equal(isContentRefreshing(), true, 'المؤشر يبدأ قبل مهمة الصفحة');
  await flushMicrotasks();
  assert.deepEqual(order, ['task:start'], 'المهمة بدأت والمؤشر ما زال ظاهراً');
  assert.equal(activeDuringTask, true, 'المؤشر ظاهر أثناء مهمة الصفحة');
  assert.equal(isContentRefreshing(), true, 'لا مؤقّت شكلي يُخفي المؤشر والمهمة جارية');

  gate.resolve();
  await refresh;
  assert.deepEqual(order, ['task:start', 'task:end']);
  assert.equal(isContentRefreshing(), false, 'المؤشر يختفي بعد انتهاء المهمة');
}));

test('الحدث الصريح: explicit true افتراضاً وexplicit=false يبقى صامتاً', withFakeWindow(async (fake) => {
  let explicitOnEvent: boolean | null = null;
  const onRefresh = (event: Event) => {
    explicitOnEvent = isExplicitRefreshEvent(event);
    registerContentRefreshRequest(event, Promise.resolve());
  };
  fake.addEventListener('aani:content-refresh', onRefresh);
  try {
    await requestContentRefresh();
    assert.equal(explicitOnEvent, true, 'السحب للتحديث وزر التحديث طلب يدوي صريح');

    await requestContentRefresh({ explicit: false });
    assert.equal(explicitOnEvent, false, 'explicit=false يمر صامتاً للخلفية');
  } finally {
    fake.removeEventListener('aani:content-refresh', onRefresh);
  }
}));

test('عتبات السحب للتحديث واحدة للرئيسية والبحث والملف الشخصي', () => {
  assert.equal(PULL_REFRESH_THRESHOLD_PX, 72);
  assert.equal(PULL_REFRESH_TRAVEL_PX, 80);
  assert.equal(PULL_REFRESH_AXIS_RATIO, 0.55);
  assert.equal(PULL_REFRESH_START_NOISE_PX, 2);

  assert.equal(isPullRefreshRelease(0, 72, 80), true, 'العتبة الكاملة مع سير 80px');
  assert.equal(isPullRefreshRelease(0, 71, 200), false, 'أقل من 72px لا يكفي');
  assert.equal(isPullRefreshRelease(0, 100, 79), false, 'أقل من 80px سيراً لا يكفي');
  assert.equal(isPullRefreshRelease(200, 90, 200), false, 'المحور أفقي أكثر من 0.55');
  assert.equal(isPullRefreshRelease(0, -120, 200), false, 'السحب للأعلى لا يُحتسب');

  // بداية الصفحة الفعلية: موضع صفر أو ضجيج صغير فقط.
  assert.equal(isPullRefreshAtStart(0), true, 'أعلى الصفحة');
  assert.equal(isPullRefreshAtStart(2), true, 'ضمن هامش الضجيج الصغير');
  assert.equal(isPullRefreshAtStart(3), false, 'أكبر من الهامش = لست في البداية');
});

test('خطاف السحب: يبدأ من مصدر التمرير الفعلي لكل شاشة ومرة واحدة لكل إيماءة', () => {
  const hook = readSrc('hooks/usePullRefresh.ts');
  const gesture = readSrc('lib/pullRefreshGesture.ts');

  assert.match(gesture, /export function readPageScrollTop\(\): number/, 'موضع صفحة النافذة الفعلي');
  assert.match(gesture, /document\.scrollingElement\?\.scrollTop \|\| 0/, 'يشمل scrollingElement لا window.scrollY وحده');
  assert.match(gesture, /export function readElementScrollTop\(element: Element \| null\): number/, 'موضع حاوية بعينها (الريلز)');
  assert.match(gesture, /return element instanceof HTMLElement \? Math\.max\(0, element\.scrollTop\) : 0;/, 'scrollTop الحاوية الفعلي');

  assert.equal(hook.includes('const readScrollTopRef = useRef(readScrollTop ?? readPageScrollTop);'), true, 'مصدر التمرير لكل شاشة');
  assert.equal(hook.includes('readScrollTopRef.current = readScrollTop ?? readPageScrollTop;'), true, 'الافتراضي صفحة النافذة');
  assert.equal(hook.includes('canStart?: () => boolean;'), true, 'شرط بدء بديل اختياري (ظهور الشريط العلوي في الرئيسية)');
  assert.equal(hook.includes('const startAllowed = canStartRef.current'), true, 'الشرط البديل يُفحص عند بداية اللمسة وحدها');
  assert.equal(hook.includes(': isPullRefreshAtStart(readScrollTopRef.current());'), true, 'بقية الصفحات تحتفظ بشرط بداية التمرير الافتراضي');
  assert.equal(hook.includes('readPageScrollTop() > 2'), false, 'الشرط عبر isPullRefreshAtStart لا رقم مكرر');
  assert.equal(hook.includes('gestureRef.current = null;\n      return;'), true, 'إلغاء الإيماءة إن لم يتحقق شرط البداية');
  assert.equal(hook.includes('const start = gestureRef.current;\n    gestureRef.current = null;'), true, 'الإيماءة تُستهلك مرة واحدة عند الرفع');

  // شرط الرئيسية: ظهور الشريط العلوي بجزء منه داخل نافذة العرض عبر boundingClientRect.
  assert.match(gesture, /export const PULL_REFRESH_TOP_BAR_SELECTOR = '\.unified-top-bar';/, 'محدد الشريط العلوي');
  assert.match(gesture, /export function isElementVisibleInViewport\(element: Element \| null\): boolean/, 'فحص الظهور الهندسي');
  assert.match(gesture, /const rect = element\.getBoundingClientRect\(\);/, 'قياس مستطيل العنصر الفعلي');
  assert.match(gesture, /rect\.bottom > 0\s*&& rect\.top < viewportHeight/, 'يكفي جزء ظاهر من العنصر داخل نافذة العرض');
  assert.match(gesture, /export function isUnifiedTopBarVisibleInViewport\(\): boolean/, 'شرط الشريط العلوي للرئيسية');
});

test('الرئيسية: لا دائرة وردية ولا Loader2 — السحب يبدأ التحديث الفعلي', () => {
  const feed = readSrc('pages/FeedPage.tsx');

  assert.equal(feed.includes('Loader2'), false, 'مؤشر التحميل الوردي الدائري أُزيل');
  assert.equal(feed.includes('text-pink-400'), false, 'لا لون وردي للمؤشر');
  assert.equal(feed.includes('animate-spin'), false, 'لا دائرة تدور');
  assert.equal(feed.includes('isHorizontalGestureArea'), false, 'العتبات المشتركة في lib/pullRefreshGesture');
  assert.equal(/pullDistance|isRefreshing|refreshIndicatorTimerRef/.test(feed), false, 'لا مؤقّت شكلي ولا حالة سحب في الصفحة');

  assert.equal(feed.includes('usePullRefresh'), false, 'لا معالج سحب منافس في FeedPage (المسار الواحد في Shell)');
  assert.equal(feed.includes("import { usePullRefresh } from '@/hooks/usePullRefresh';"), false, 'لا خطاف سحب محلي في الرئيسية');
  assert.equal(feed.includes('onTouchStart={pullRefreshHandlers.onTouchStart}'), false, 'لا معالجات لمس على قسم المحتوى تتنافس مع Shell');
  assert.equal(feed.includes('clearSavedFeedScrollPosition'), true, 'تصفير موضع التمرير المحفوظ للرئيسية');
  assert.equal(feed.includes('void requestContentRefresh();'), true, 'التحديث عبر الطلب الموحّد');
  assert.equal(feed.includes("window.addEventListener('aani:feed-refresh', onFeedRefresh)"), true, 'aani:feed-refresh كما هو');
  assert.equal(feed.includes('await refresh(false, \'initial\')'), false, 'الجلب الصريح عبر الطلب الموحّد (usePosts يسمعه)');
  assert.equal(feed.includes('onRefresh={() => void refresh()}'), true, 'زر إعادة المحاولة كما هو');
  assert.equal(feed.includes('scrollTop > 2'), false, 'شرط أعلى الصفحة من lib/pullRefreshGesture');
});

test('الهيدر: منطقة السحب الدائرية القديمة أُزيلت والسحب عبر الخطاف المشترك', () => {
  const topBar = readSrc('components/shell/UnifiedTopBar.tsx');

  assert.equal(topBar.includes('AaniBrandLogo'), false, 'شعار التحديث المفرد أُزيل من الهيدر');
  assert.equal(topBar.includes('refresh-zone'), false, 'منطقة السحب الدائرية أُزيلت');
  assert.equal(topBar.includes('refresh-icon-wrapper'), false, 'غلاف الأيقونة أُزيل');
  assert.equal(topBar.includes('spinner-circle'), false, 'الدائرة أُزيلت');
  assert.equal(topBar.includes('refreshPhase'), false, 'حالة السحب المرئية أُزيلت');
  assert.equal(topBar.includes('window.setTimeout'), false, 'لا مؤقّت 650ms يؤخر إنهاء التحديث');
  assert.equal(topBar.includes('650'), false, 'لا مدة ثابتة لتحديث الهيدر');

  // مسار السحب الواحد في الرئيسية صار على مستوى مساحة الشاشة في Shell، فلا
  // معالج ثانياً في الهيدر ولا في قسم المحتوى.
  assert.equal(topBar.includes('usePullRefresh'), false, 'لا خطاف سحب منافس في الهيدر');
  assert.equal(topBar.includes('onTouchStart'), false, 'لا معالجات لمس في الهيدر');
  assert.equal(topBar.includes('handleRefreshTouch'), false, 'لا معالج إيماءة ثانٍ في الهيدر');
  assert.equal(topBar.includes('refreshTouchStartRef'), false, 'لا حالة سحب موازية في الهيدر');
  assert.equal(topBar.includes('onTouchStartCapture'), false, 'لا التقاط لمس موازٍ في الهيدر');
  assert.equal(topBar.includes('preventDefault'), false, 'لا يمنع التمرير الطبيعي');
  assert.equal(topBar.includes('onRefresh'), false, 'الهيدر لم يعد يملك مسار تحديث مستقلاً');
  assert.equal(topBar.includes("className=\"unified-top-header\""), true, 'الهيدر كما هو');
  assert.equal(topBar.includes('<AaniWordmark className="unified-wordmark-logo" />'), true, 'شعار Ani الكامل في المنتصف كما هو');
  assert.equal(topBar.includes('showStories'), true, 'شريط القصص كما هو');
});

test('Shell: مستضيف المؤشر الموحّد في طبقة مستقلة وموضعه من ظهور الهيدر', () => {
  const shell = readSrc('components/shell/Shell.tsx');

  assert.equal(shell.includes("import AaniRefreshIndicator from './AaniRefreshIndicator';"), true, 'مستضيف المؤشر المشترك');
  assert.equal(
    shell.includes('const contentRefreshing = useSyncExternalStore(\n    subscribeContentRefresh,\n    isContentRefreshing,\n    isContentRefreshing,\n  );'),
    true,
    'حالة المؤشر من دورة التحديث الفعلية وحدها',
  );
  assert.equal(
    shell.includes('<AaniRefreshIndicator\n        active={contentRefreshing}\n        belowHeader={topBarVisible}\n        anchor={isFeedPath ? \'logo\' : \'header\'}\n      />'),
    true,
    'المؤشر طبقة مستقلة في جذر الإطار، ومرجعه شعار Ani في الرئيسية وصف الهيدر في غيره',
  );
  assert.equal(
    /const topBarRendered = !isMessagesPath && !isProfilePath && !isAdminConsole;/.test(shell),
    true,
    'الشريط يُعرض في صفحاته الثلاث كما كان (لا يُفكّ مع إخفائه)',
  );
  assert.equal(
    /const topBarVisible = topBarRendered && \(isFeedPath \|\| !chromeHidden\);/.test(shell),
    true,
    'موضع المؤشر يُحسم من ظهور الهيدر (وإخفاء الهيدر لا يُغيّر)',
  );
  assert.equal(shell.includes('{topBarRendered && (\n        <UnifiedTopBar'), true, 'الهيدر لا يظهر في صفحاته الثلاث كما هو');
  assert.equal(shell.includes('if (tapAtRef.current > 0 && now - tapAtRef.current <= 450)'), true, 'الضغط المزدوج 450ms كما هو');
  assert.equal(shell.includes("window.scrollTo({ left: 0, top: 0, behavior: 'auto' });"), true, 'العودة النهائية إلى أعلى الرئيسية بعد انتهاء الجلب');
  assert.match(
    shell,
    /requestContentRefresh\(\)\.then\(\(\) => \{[\s\S]*?window\.scrollTo\(\{ left: 0, top: 0, behavior: 'auto' \}\);/,
    'إعادة التمرير إلى الأعلى بعد انتهاء الجلب لا قبله',
  );
  assert.equal(shell.includes('clearSavedFeedScrollPosition(userId);'), true, 'تصفير موضع تمرير الرئيسية المحفوظ');
  assert.equal(shell.includes("clearRouteScrollPosition('/feed');"), true, 'تصفير استعادة مسار /feed وحدها');
  assert.equal(shell.includes("clearRouteScrollPosition('/');"), true, 'تصفير استعادة مسار الرئيسية / وحدها');
  assert.equal(shell.includes("setLocation('/reels');"), true, 'الضغط المزدوج على الريلز كما هو');
  assert.equal(shell.includes('void requestContentRefresh().then(() => {'), true, 'الضغط المزدوج يبدأ التحديث الموحّد');
  assert.equal(shell.includes('const [bottomNavHidden, setBottomNavHidden] = useState(false);'), true, 'حالة إخفاء الشريط السفلي موجودة');
  assert.equal(shell.includes('const SCROLL_THRESHOLD = 8;'), true, 'عتبة التمرير 8px');
  assert.equal(shell.includes('const TOP_OFFSET = 40;'), true, 'منطقة أعلى الصفحة 40px');
  assert.equal(shell.includes('hidden={bottomNavHidden}'), true, 'تمرير حالة الإخفاء إلى الشريط السفلي');
  assert.equal(shell.includes('BottomNavDirectionMachine'), false, 'لا آلة اتجاه للشريط السفلي');
  assert.match(shell, /<ShellBottomNav\s+path=\{path\}\s+messagesUnreadCount=\{messagesUnreadCount\}\s+hidden=\{bottomNavHidden\}\s+onNavigationTap=\{handleHomeNavigationTap\}\s+\/>/, 'الشريط السفلي يستقبل حالة الإخفاء');

  // مسار السحب الواحد للرئيسية: على كامل إطار الشاشة، بشرط ظهور الشريط العلوي
  // هندسياً عند بداية اللمسة، ثم تصفير الذاكرة والعودة الفعلية للأعلى بعد الجلب.
  assert.equal(shell.includes("import { usePullRefresh } from '@/hooks/usePullRefresh';"), true, 'خطاف السحب المشترك في Shell');
  assert.equal(shell.includes("import { isUnifiedTopBarVisibleInViewport, readElementScrollTop, readPageScrollTop } from '@/lib/pullRefreshGesture';"), true, 'شرط ظهور الشريط العلوي وقراءة موضع التمرير الفعلي');
  assert.equal(shell.includes('enabled: path === \'/\' || path === \'/feed\','), true, 'السحب للرئيسية وحدها');
  assert.equal(shell.includes('canStart: isUnifiedTopBarVisibleInViewport,'), true, 'الشرط الوحيد: ظهور الشريط العلوي عند بداية اللمسة');
  assert.equal(shell.includes('const homePullRefreshHandlers = usePullRefresh({'), true, 'مسار سحب واحد في Shell');
  assert.equal(shell.includes("window.addEventListener('touchstart', touchStart, { passive: true });"), true, 'الإيماءة على كامل مساحة الشاشة الرئيسية');
  assert.equal(shell.includes("window.addEventListener('touchmove', touchMove, { passive: true });"), true, 'متابعة الإيماءة على كامل الشاشة');
  assert.equal(shell.includes("window.addEventListener('touchend', touchEnd, { passive: true });"), true, 'إنهاء الإيماءة على كامل الشاشة');
  assert.equal(shell.includes("window.addEventListener('touchcancel', touchCancel, { passive: true });"), true, 'إلغاء الإيماءة على كامل الشاشة');
  assert.equal(shell.includes('onRefresh={requestContentRefresh}'), false, 'لا مسار تحديث ثانٍ من الهيدر');
});

test('مؤشر Ani: يعيد رسم شعار الترحيب نفسه بلا دائرة ولا شاشة ترحيب كاملة ولا مؤقّت شكلي', () => {
  const indicator = readSrc('components/shell/AaniRefreshIndicator.tsx');

  assert.equal(indicator.includes("import AaniWordmark from '@/components/AaniWordmark'"), true, 'شعار AaniWordmark الرسمي وحده');
  assert.equal(
    indicator.includes('<AaniWordmark key={cycle} className="aani-refresh-wordmark" animation="welcome" decorative />'),
    true,
    'الرسم نفسه المتحرك بالتسلسل (animation="welcome")',
  );
  assert.equal(indicator.includes("from '@/components/branding/aaniWelcomeTimeline'"), true, 'الأزمنة من aaniWelcomeTimeline');
  assert.equal(indicator.includes('AANI_WELCOME_TIMELINE.iDot.start + AANI_WELCOME_TIMELINE.iDot.duration'), true, 'نهاية الرسم من التسلسل');
  assert.equal(indicator.includes('if (!active) return null;'), true, 'لا يظهر إلا أثناء تحديث فعلي');
  assert.equal(indicator.includes('role="status"'), true, 'دور status');
  assert.equal(indicator.includes('aria-live="polite"'), true, 'aria-live polite');
  assert.equal(indicator.includes('aria-label="جارٍ تحديث المحتوى"'), true, 'اسم وصول عربي');
  assert.equal(indicator.includes('AaniWelcomeAnimation'), false, 'لا تُركَّب شاشة الترحيب الكاملة');
  assert.equal(indicator.includes('window.setTimeout'), false, 'لا مؤقّت يُخفي المؤشر قبل انتهاء الجلب');
  assert.equal(indicator.includes('window.setInterval'), true, 'التكرار الهادئ أثناء التحديث');
  assert.equal(indicator.includes("window.matchMedia('(prefers-reduced-motion: reduce)')"), true, 'تقليل الحركة');
  assert.equal(indicator.includes("className={`aani-refresh-indicator${belowHeader ? ' is-below-header' : ''}`}"), true, 'موضعان: تحت الهيدر وبلا هيدر');
  assert.equal(indicator.includes("window.dispatchEvent"), false, 'لا يبدأ التحديث بنفسه');
  assert.equal(AANI_WELCOME_TIMELINE.hold.start + AANI_WELCOME_TIMELINE.hold.duration, 1750, 'تسلسل الترحيب كما هو');

  // في الرئيسية يُقاس الموضع من شعار Ani نفسه (.unified-wordmark-logo) لا من
  // شريط القصص، ويبقى صف الهيدر مرجع البحث والريلز.
  assert.equal(indicator.includes('export const AANI_REFRESH_ANCHOR_GAP_PX = 6;'), true, 'مسافة بصرية صغيرة أسفل الشعار');
  assert.equal(indicator.includes("const HEADER_LOGO_SELECTOR = '.unified-top-header .unified-wordmark-logo';"), true, 'شعار Ani في الهيدر هو المرجع');
  assert.equal(indicator.includes("const HEADER_ROW_SELECTOR = '.unified-top-header';"), true, 'صف الهيدر مرجع البحث والريلز');
  assert.equal(indicator.includes("visibleBottomOf(HEADER_LOGO_SELECTOR) ?? visibleBottomOf(ANY_LOGO_SELECTOR)"), true, 'قياس نهاية شعار Ani فعلياً');
  assert.equal(indicator.includes('const rect = element.getBoundingClientRect();'), true, 'قياس حقيقي لعنصر المحتوى');
  assert.equal(indicator.includes('return rect.bottom;'), true, 'الموضع من نهاية العنصر المقيسة فعلياً');
  assert.equal(indicator.includes("top: logoBottom + AANI_REFRESH_ANCHOR_GAP_PX, anchor: 'logo'"), true, 'المؤشر أسفل شعار Ani مباشرة');
  assert.equal(indicator.includes("top: headerBottom + AANI_REFRESH_ANCHOR_GAP_PX, anchor: 'header'"), true, 'أو أسفل صف الهيدر في البحث والريلز');
  assert.equal(indicator.includes("measureBelowContent(anchorMode)"), true, 'المصدر يختار القياس من الوضع');
  assert.equal(indicator.includes("anchor?: AaniRefreshAnchor;"), true, 'الوضع يُمرَّر من Shell');
  assert.equal(indicator.includes("window.addEventListener('resize', schedule)"), true, 'إعادة القياس مع تغيّر حجم الشاشة');
  assert.equal(indicator.includes("window.addEventListener('scroll', schedule, { passive: true })"), true, 'وإعادة القياس مع التمرير');
  assert.equal(indicator.includes("data-aani-refresh-anchor={anchor}"), true, 'مصدر الموضع للاختبار');
  assert.equal(indicator.includes('style={style}'), true, 'الموضع المقيس يُطبَّق inline بلا تغيير التخطيط');
  assert.equal(indicator.includes('const anchor = placement?.anchor ?? (belowHeader ? anchorMode : \'top\');'), true, 'بلا قياس: أعلى الشاشة أو فوق');
  assert.equal(indicator.includes('window.requestAnimationFrame(measure)'), true, 'قياس واحد لكل إطار عند التغيّر فقط');
  assert.equal(indicator.includes('window.setTimeout'), false, 'بلا حلقة قياس مستمرة بمؤقّت');
});

test('الأنماط: دائرة التحديث القديمة أُزيلت ومؤشر Ani بلا خلفية ولا دائرة ولا اعتراض لمس', () => {
  const css = readApp('src/index.css');

  assert.equal(css.includes('.refresh-zone'), false, 'قاعدة المنطقة القديمة أُزيلت');
  assert.equal(css.includes('.refresh-icon-wrapper'), false, 'غلاف الأيقونة القديم أُزيل');
  assert.equal(css.includes('.refresh-logo'), false, 'شعار التحديث القديم أُزيل');
  assert.equal(css.includes('.spinner-circle'), false, 'الدائرة القديمة أُزيلت');
  assert.equal(css.includes('aani-refresh-spin'), false, 'حركة الدوران القديمة أُزيلت');

  const indicator = /\.aani-refresh-indicator \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(indicator, /position:\s*fixed/, 'طبقة ثابتة بلا تدفق صفحات');
  assert.match(indicator, /pointer-events:\s*none/, 'لا تعترض اللمس ولا التمرير');
  assert.match(indicator, /background:\s*transparent/, 'بلا خلفية');
  assert.match(indicator, /z-index:\s*60/, 'فوق الهيدر (50) والشريط السفلي وتحت النوافذ');
  assert.match(indicator, /top:\s*calc\(var\(--aani-refresh-safe-top, env\(safe-area-inset-top, 0px\)\) \+ 12px\)/, 'قرب أعلى مساحة العرض مع safe-area');
  assert.equal(/border\s*:|border-radius|box-shadow/.test(indicator), false, 'لا إطار ولا دائرة');

  const belowHeader = /\.aani-refresh-indicator\.is-below-header \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(belowHeader, /top:\s*calc\(var\(--aani-refresh-safe-top, env\(safe-area-inset-top, 0px\)\) \+ 72px\)/, 'بديل أسفل صف الهيدر (68px) إن تعذّر القياس');

  const wordmark = /\.aani-refresh-wordmark \{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(wordmark, /width:\s*48px/, 'شعار صغير جداً');
  assert.match(wordmark, /height:\s*auto/, 'النسبة الهندسية محفوظة');
  assert.match(wordmark, /filter:\s*drop-shadow/, 'ظل خفيف للوضوح على المحتوى');

  // قاعدة تقليل الحركة الموجودة تغطي .aani-welcome-* التي يستعملها مؤشر التحديث أيضاً.
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.aani-welcome-a,\s*\.aani-welcome-n,\s*\.aani-welcome-i-stem \{\s*animation: none;\s*stroke-dashoffset: 0;/, 'الشعار كاملاً فوراً مع تقليل الحركة');
});

test('الصفحات: السحب في الرئيسية والريلز والبحث والملف الشخصي من بداية مصدر التمرير الفعلي', () => {
  const search = readSrc('pages/SearchPage.tsx');
  assert.equal(search.includes("import { usePullRefresh } from '@/hooks/usePullRefresh';"), true, 'خطاف السحب المشترك');
  assert.equal(search.includes('void requestContentRefresh({ task: () => handleSearch(term) })'), true, 'السحب يعيد البحث نفسه بالمصطلح الحالي');
  assert.equal(search.includes('onTouchStart={pullRefreshHandlers.onTouchStart}'), true, 'الإيماءة على صفحة البحث');
  assert.equal(search.includes('setSearchHistory([])'), true, 'سجل البحث لا يُمسح عند السحب');
  assert.equal(search.includes('clearAllHistory'), true, 'زر مسح السجل كما هو');

  const profile = readSrc('pages/ProfilePage.tsx');
  assert.equal(profile.includes("import { usePullRefresh } from '@/hooks/usePullRefresh';"), true, 'خطاف السحب المشترك');
  assert.equal(profile.includes('const profileLoaderRef = useRef<(() => Promise<void>) | null>(null);'), true, 'جلب الملف نفسه');
  assert.equal(profile.includes('profileLoaderRef.current = loadProfileData;'), true, 'الجلب القائم يُحفظ للمؤشر');
  assert.equal(profile.includes('return () => { active = false; profileLoaderRef.current = null; };'), true, 'يُفرَّغ عند مغادرة الصفحة');
  assert.equal(profile.includes("refresh(false, 'initial')"), true, 'منشورات الملف تُحدَّث عبر usePosts القائم');
  assert.equal(profile.includes('task: () => Promise.allSettled(['), true, 'بيانات الملف ومنشوراته في دورة واحدة');
  assert.equal(profile.includes('onTouchStart={pullRefreshHandlers.onTouchStart}'), true, 'الإيماءة على شاشة الملف');
  assert.equal(profile.includes('handleCoverPointerDown'), true, 'تحرير الصورة والغلاف كما هو');

  const reels = readSrc('pages/ReelsPage.tsx');
  assert.equal(reels.includes("import { usePullRefresh } from '@/hooks/usePullRefresh';"), false, 'لا سحب للتحديث من منطقة المحتوى في الريلز');
  assert.equal(reels.includes('usePullRefresh'), false, 'أُزيل usePullRefresh من الريلز بالكامل');
  assert.equal(reels.includes('onTouchStart'), false, 'لا معالجات لمس مرتبطة بـ.reels-container');
  assert.equal(reels.includes('onTouchStart={pullRefreshHandlers.onTouchStart}'), false, 'لا إيماءة سحب على حاوية الريلز');
  assert.equal(reels.includes('requestContentRefresh'), false, 'التحديث بالضغط المزدوج يمرّ عبر Shell لا من الصفحة');
  assert.equal(reels.includes('className="reels-container"'), true, 'الحاوية كما هي');
  assert.equal(reels.includes('onTouchStartCapture'), false, 'لا التقاط يمنع تمرير الريلز');
});

test('دورة تحديث الرئيسية: الحدث → refresh(false, initial) → جلب فعلي → كتابة الحالة', () => {
  const content = readSrc('lib/contentRefresh.ts');
  const events = readSrc('lib/postsListEvents.ts');
  const feed = readSrc('pages/FeedPage.tsx');
  const hook = readSrc('hooks/usePosts.ts');

  // 1) السحب للتحديث في الرئيسية يمرّ بمسار واحد في Shell، والحدث الصريح جلب غير صامت.
  assert.equal(feed.includes('usePullRefresh'), false, '1) لا معالج سحب منافس داخل FeedPage');
  assert.equal(feed.includes('void requestContentRefresh();'), true, '2) refreshFeed يبدأ الطلب الموحّد');
  assert.equal(content.includes("window.dispatchEvent(new CustomEvent<ContentRefreshEventDetail>('aani:content-refresh'"), true, '3) إطلاق الحدث');
  assert.equal(events.includes("eventTarget.addEventListener('aani:content-refresh', onContentRefresh)"), true, '4) مستمع الرئيسية/الريلز مسجّل');
  assert.equal(events.includes("refresh(!explicit, explicit ? 'initial' : 'background')"), true, '5) الصريح: refresh(false, initial)');
  assert.equal(content.includes('registerContentRefreshRequest('), true, 'الجلب مسجّل عبر waitUntil');

  // 2) الجلب يمرّ بالمسار الشخصي ثم الزمني، ويكتب النتيجة في الذاكرة والحالة.
  assert.equal(hook.includes("const personalizedPosts = await fetchPersonalizedFeedPosts(currentUserId);"), true, '6a) المسار الشخصي أولاً');
  assert.equal(hook.includes('const { data: postData, error: postsErr } = await fetchPostRows(\'feed\');'), true, '6b) المسار الزمني الاحتياطي');
  assert.equal(hook.includes("supabase.rpc('get_personalized_feed'"), true, '6c) RPC الترتيب الشخصي');
  assert.equal(hook.includes('const setPosts = (value: Post[]) => {'), true, '8) كتابة النتائج');
  assert.equal(hook.includes('if (isLatestForKey()) postsCache.set(cacheKey, value);'), true, '8a) في ذاكرة المفتاح');
  assert.equal(hook.includes('commitState(() => setPostState({ key: cacheKey, posts: value }));'), true, '8b) وفي حالة React');

  // 3) الحمايات: لا طلب قديم يكتب فوق أحدث، والطلب المتزامن واحد.
  assert.equal(hook.includes('const requestId = ++requestIdRef.current;'), true, '9a) جيل الطلب');
  assert.equal(hook.includes('const commitState = (apply: () => void) => {'), true, '9b) كتابة أحدث طلب فقط');
  assert.equal(hook.includes('const isLatestForKey = () => (postsCacheGeneration.get(cacheKey) ?? 0) === generation;'), true, '9c) جيل ذاكرة المفتاح');
  assert.equal(content.includes('if (inFlightRefresh) return inFlightRefresh;'), true, '10a) طلب واحد متزامن');
  assert.equal(content.includes('inFlightRefresh = refresh;'), true, '10b) يُحجز الطلب قبل إطلاق الحدث');
  assert.equal(content.includes('if (requests.length === 0) return;'), true, '10c) بلا جلب مسجّل: لا مؤشر');
  assert.equal(content.includes('activeRefreshes += 1;'), true, '10d) المؤشر يبدأ بعد تسجيل الجلب');
  assert.equal(content.includes('await Promise.allSettled(requests);'), true, '10e) انتظار كل الجلب قبل الإخفاء');

  // 4) فشل الجلب يحتفظ بقائمة الرئيسية، والخطأ وإعادة المحاولة ظاهران.
  const batches = readSrc('lib/reelsBatches.ts');
  assert.equal(batches.includes("return query === 'profile';"), true, 'فشل الجلب لا يمحو قائمة الرئيسية');
  assert.equal(hook.includes('if (shouldClearPostsOnFetchError(query)) setPostState({ key: cacheKey, posts: [] });'), true, 'المسح للملف وحده');
  assert.equal(feed.includes('{!loading && error && ('), true, 'آلية الخطأ ظاهرة');
  assert.equal(feed.includes('onClick={() => refreshFeed()}'), true, 'إعادة المحاولة تعيد الجلب الفعلي');
});
