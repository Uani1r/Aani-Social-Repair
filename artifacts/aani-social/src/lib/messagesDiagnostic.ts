/*
 * سجل تشخيصي مؤقت وآمن لفتح محادثة الرسائل (`/messages/:userId`).
 *
 * الغرض: تحديد المرحلة التي يتوقف عندها فتح المحادثة وتتسبب في عرض
 * ErrorBoundary ("جزء من التطبيق تعطل"). لا يُسجل هذا الوحدة:
 *   - محتوى الرسائل
 *   - معرّفات المستخدمين أو المحادثات أو الرسائل
 *   - نصوص messages أو أسماء الملفات الشخصية
 *
 * يُسجل فقط:
 *   - اسم المرحلة (stage) بالموافق العربي/invariant
 *   - طابع زمني نسبي (ms)
 *   - رسالة خطأ مختصرة من نوع error.message فقط (بدون stack، دون بيانات)
 *   - نتيجة المرحلة (start / end / error)
 *
 * تُعرض المدخلات عبر `window.__messagesDiagnosticLog` (مصفوفة قابلة للتعديل)
 * ताकि تُقرأ من اختبار المتصفح أو أدوات المطور دون إرسال أي شيء للخادم.
 */

export type DiagnosticResult = 'start' | 'end' | 'error';

export interface DiagnosticEntry {
  readonly stage: string;
  /** الوقت من بدء تحميل الصفحة بالمللي ثانية. */
  readonly ts: number;
  readonly result: DiagnosticResult;
  /** رسالة الخطأ فقط، أو null عند النجاح. لا contenuto بيانات شخصية. */
  readonly error: string | null;
}

/** مراحل فتح المحادثة بالترتيب التقريبي للتنفيذ. */
export const DiagnosticStage = {
  /** بدء render للمكون مع selectedId مضبوط. */
  RENDER_START: 'messages.render.start',
  /** اكتمال render وعرض الهيدر/الخيط. */
  RENDER_END: 'messages.render.end',
  /** useLayoutEffect الذي يعيد تعيين حالة الخيط عند تغيير selectedId. */
  THREAD_RESET_LAYOUT: 'messages.threadReset.layout',
  /** بدء تحميل خيط الرسائل (useEffect على selectedId). */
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

const MAX_ENTRIES = 200;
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

/** إضافة مدخل تشخيصي. تحتفظ بآخر MAX_ENTRIES مدخل فقط. */
export function pushDiagnostic(stage: StageValue, result: DiagnosticResult, error: unknown = null): void {
  const entry: DiagnosticEntry = {
    stage,
    ts: nowMs(),
    result,
    error: errorMessage(error),
  };
  log.push(entry);
  if (log.length > MAX_ENTRIES) log.shift();
}

/** مصفوفة التشخيص المتاحة لاختبار المتصفح وأدوات المطور (لا تُرسل للخادم). */
export function getDiagnosticLog(): DiagnosticEntry[] {
  return log.slice();
}

/** تنفيذ دالة مع تسجيل بداية ونهاية المرحلة، وإعادة الرمي عند الخطأ كي لا
 *  يُخفي عطل ErrorBoundary، مع الاحتفاظ باسم المرحلة في السجل. */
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

/** تنفيذ دالة غير متزامنة مع تسجيل المرحلة وتسجيل الخطأ دون إعادة الرمي
 *  (الأخطاء غير المتزامنة تُعالج بالفعل بواسطة معالجات errores في المكون). */
export async function diagnoseAsync(stage: StageValue, fn: () => Promise<unknown>): Promise<unknown> {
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
