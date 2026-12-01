/*
 * سجل تشخيصي مؤقت وآمن لفتح محادثة الرسائل (`/messages/:userId`).
 *
 * الغرض: تحديد المرحلة التي يتوقف عندها فتح المحادثة وتتسبب في عرض
 * ErrorBoundary ("جزء من التطبيق تعطل"). لا يُسجل هذا الوحدة:
 *   - محتوى الرسائل
 *   - معرّفات المستخدمين أو المحادثات أو الرسائل
 *   - نصوص الرسائل أو أسماء الملفات الشخصية
 *   - أسرار الحسابات أو رموز المصادقة
 *
 * يُسجل فقط:
 *   - اسم المرحلة (stage) بالموافق العربي/invariant
 *   - طابع زمني نسبي (ms)
 *   - نتيجة المرحلة (start / end / error)
 *   - رسالة خطأ مختصرة من error.message فقط (بدون بيانات شخصية)
 *   - track stack لخطأ React rendering أو WebKit فقط للتشخيص المحلي
 *
 * التقييد الأمني: يُعرض السجل عبر `window.__messagesDiagnosticLog` فقط عندما
 * يكون وضع التشخيص مفعلاً (علامة `window.__aaniDiagnosticMode === true` أو
 * معامل الرابط `?aaniDiagnostic`). لا يُرسل أي شيء للخادم تلقائياً.
 */

export type DiagnosticResult = 'start' | 'end' | 'error';

export interface DiagnosticEntry {
  readonly stage: string;
  /** الوقت من بدء تحميل الصفحة بالمللي ثانية. */
  readonly ts: number;
  readonly result: DiagnosticResult;
  /** رسالة الخطأ فقط، أو null عند النجاح. لا contenuto بيانات شخصية. */
  readonly error: string | null;
  /** track stack لخطأ React rendering أو WebKit فقط، null في الحالات العادية. */
  readonly stack: string | null;
}

/** مراحل فتح المحادثة بالترتيب التقريبي للتنفيذ. */
export const DiagnosticStage = {
  /** بدء render للمكون مع selectedId مضبوط. */
  RENDER_START: 'messages.render.start',
  /** اكتمال render وعرض الهيدر/الخيط. */
  RENDER_END: 'messages.render.end',
  /** خطأ التقاطه ErrorBoundary أثناء render/التزام. */
  RENDER_ERROR: 'messages.render.error',
  /** خطأ التقاطه من.window.onerror / unhandledrejection (WebKit runtime). */
  WEBKIT_ERROR: 'messages.webkit.error',
  /** useLayoutEffect الذي يعيد تعيين حالة الخيط عند تغيير selectedId. */
  THREAD_RESET_LAYOUT: 'messages.threadReset.layout',
  /** بدء تحميل خيط الرسائل (غير متزامن، يُغلف بـ diagnoseAsync). */
  THREAD_LOAD_START: 'messages.threadLoad.start',
  /** جلب صفوف الرسائل من القاعدة. */
  THREAD_QUERY_ROWS: 'messages.threadQueryRows',
  /** إظهار الصفوف المحمّلة في الحالة. */
  THREAD_SHOW: 'messages.threadShow',
  /** اشتراك Realtime في قناة الخيط. */
  THREAD_REALTIME_SUBSCRIBE: 'messages.threadRealtime.subscribe',
  /** قناة المحادثة الخاصة + العضوية. */
  CONVERSATION_CHANNEL_SUBSCRIBE: 'messages.conversationChannel.subscribe',
  /** تجهيز العضوية عبر RPC قبل الاشتراك. */
  CONVERSATION_MEMBERSHIP: 'messages.conversationMembership',
  /** جلب قائمة المحادثات (الخلفية). */
  CONVERSATION_LIST_LOAD: 'messages.conversationList.load',
} as const;

type StageValue = (typeof DiagnosticStage)[keyof typeof DiagnosticStage];

const MAX_ENTRIES = 300;
export const log: DiagnosticEntry[] = [];
let startTime = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();

function nowMs(): number {
  return typeof performance !== 'undefined' && performance.now
    ? Math.round(performance.now() - startTime)
    : Math.round(Date.now() - startTime);
}

function errorMessage(error: unknown): string | null {
  if (error === null || error === undefined) return null;
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && typeof (error as Record<string, unknown>).message === 'string') {
    return (error as Record<string, unknown>).message as string;
  }
  return String(error);
}

function extractStack(error: unknown): string | null {
  if (error instanceof Error && error.stack) return error.stack;
  return null;
}

/** هل وضع التشخيص مفعل؟ يُتحكَّم به عبر علامة النافذة أو معامل الرابط. */
export function isDiagnosticMode(): boolean {
  if (typeof window === 'undefined') return false;
  if ((window as unknown as { __aaniDiagnosticMode?: boolean }).__aaniDiagnosticMode === true) {
    return true;
  }
  try {
    return typeof URLSearchParams !== 'undefined'
      && new URLSearchParams(window.location.search).has('aaniDiagnostic');
  } catch {
    return false;
  }
}

/** إضافة مدخل تشخيصي. تحتفظ بآخر MAX_ENTRIES مدخل فقط.
 *
 * ملاحظة أمنية: لا يُستخرج stack تلقائياً من الخطأ هنا. يُمرّر stack صريحاً
 * فقط من دوال الأخطاء التشخيصية (captureRenderError, captureWebKitError).
 * الأخطاء العادية للمراحل (مثل فشل جلب رسائل) تُسجل بدون stack لتجنب كشف
 * مسارات ملفات أو تفاصيل داخلية غير ضرورية.
 */
export function pushDiagnostic(
  stage: StageValue,
  result: DiagnosticResult,
  error: unknown = null,
  stack: string | null = null,
): void {
  const entry: DiagnosticEntry = {
    stage,
    ts: nowMs(),
    result,
    error: errorMessage(error),
    stack,
  };
  log.push(entry);
  if (log.length > MAX_ENTRIES) log.shift();
}

/** مصفوفة التشخيص المتاحة لاختبار المتصفح وأدوات المطور (لا تُرسل للخادم). */
export function getDiagnosticLog(): DiagnosticEntry[] {
  return log.slice();
}

/** عرض السجل على النافذة فقط في وضع التشخيص. آمن للاستدعاء المتكرر. */
export function exposeDiagnosticLog(): void {
  if (!isDiagnosticMode()) return;
  (window as unknown as { __messagesDiagnosticLog?: DiagnosticEntry[] }).__messagesDiagnosticLog =
    log;
}

/** تنفيذ دالة مع تسجيل بداية ونهاية المرحلة، وإعادة الرمي عند الخطأ كي لا
 *  يُخفي عطل ErrorBoundary، مع الاحتفاظ باسم المرحلة في السجل.
 *  لا يُسجل stack للأخطاء العادية للمراحل—فقط أخطاء التشخيص المخصصة.
 */
export function diagnose<T>(stage: StageValue, fn: () => T): T {
  pushDiagnostic(stage, 'start');
  try {
    const result = fn();
    pushDiagnostic(stage, 'end');
    return result;
  } catch (error) {
    pushDiagnostic(stage, 'error', error);
    throw error;
  }
}

/** تنفيذ دالة غير متزامنة مع تسجيل البداية والنهاية، وتسجيل الخطأ بعد await
 *  دون إعادة الرمي (الأخطاء غير المتزامنة تُعالج بالفعل بواسطة معالجات الأخطاء
 *  في المكون). تُعيد الخطأ المسجل ليستطيع caller معالجته.
 *  لا يُسجل stack للأخطاء العادية للمراحل.
 */
export async function diagnoseAsync(
  stage: StageValue,
  fn: () => Promise<unknown>,
): Promise<unknown> {
  pushDiagnostic(stage, 'start');
  try {
    const result = await fn();
    pushDiagnostic(stage, 'end');
    return result;
  } catch (error) {
    pushDiagnostic(stage, 'error', error);
    return error;
  }
}

/** تسجيل خطأ React rendering تم التقاطه بواسطة ErrorBoundary، مع stack
 *  للتشخيص المحلي فقط (لا contenuto رسائل، لا أسرار، لا معرفات حسابات). */
export function captureRenderError(error: unknown, componentStack?: string | null): void {
  pushDiagnostic(DiagnosticStage.RENDER_ERROR, 'error', error, componentStack ?? null);
}

/** تسجيل خطأ WebKit runtime (window.onerror / unhandledrejection) مع stack
 *  للتشخيص المحلي فقط، دون contenuto رسائل أو أسرار أو معرفات حسابات. */
export function captureWebKitError(error: unknown, source?: string): void {
  pushDiagnostic(DiagnosticStage.WEBKIT_ERROR, 'error', error, extractStack(error));
}

/** إعادة ضبط السجل التشخيصي (لاختبارات متكررة). */
export function clearDiagnosticLog(): void {
  log.length = 0;
}
