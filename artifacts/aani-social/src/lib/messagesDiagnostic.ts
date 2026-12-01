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
 *   - ملخص خطأ آمن من قائمة سماح (نوع الخطأ من قائمة سماح، ورمز خطأ آمن، ورقم HTTP إن كان بين 100 و599)
 *   - لا يُسجل stack أبدًا (يظل null دائمًا)
 *
 * التقييد الأمني: لا يُسجل أي مدخل إلا إذا كان وضع التشخيص مفعلاً
 * (علامة `window.__aaniDiagnosticMode === true` أو معامل الرابط `?aaniDiagnostic`).
 * لا يُرسل أي شيء للخادم تلقائياً.
 */

export type DiagnosticResult = 'start' | 'end' | 'error';

export interface DiagnosticEntry {
  readonly stage: string;
  /** الوقت من بدء تحميل الصفحة بالمللي ثانية. */
  readonly ts: number;
  readonly result: DiagnosticResult;
  /** ملخص خطأ آمن من قائمة سماح، أو null عند النجاح. لا contenuto بيانات شخصية. */
  readonly error: string | null;
  /** القيمة دائمًا null — لا يُسجل stack أبدًا (لا componentStack، لا error.stack). */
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

/**
 * ملخص آمن للخطأ من قائمة سماح — لا يُكشف error.message ولا error.stack ولا أي خاصية مجهولة.
 * يُدرج فقط: نوع الخطأ المعروف (من قائمة سماح لأسماء Error.name)، ورمز خطأ آمن (من قائمة
 * رموز معروفة أو نمط صارم مع تحديد الطول)، ورقم HTTP فقط إن كان عددًا صحيحًا بين 100 و599.
 * لا يُستخدم String() ولا JSON.stringify() على أي قيمة مجهولة.
 * Error.name لا يُؤخذ مباشرة — يُقارن بقائمة سماح، وإلا يُصنَّف كنوع غير معروف.
 */
const ALLOWED_ERROR_NAMES = new Set([
  'Error',
  'TypeError',
  'ReferenceError',
  'SyntaxError',
  'RangeError',
  'EvalError',
  'URIError',
  'AggregateError',
]);

// رموز خطأ معروفة ومستخدمة فعلاً في المشروع (PostgREST/PostgreSQL/الشبكة) —
// أي رمز آخر يُرفض. لا نمط نصي عام: الرمز يجب أن يكون في القائمة حرفياً.
const ALLOWED_ERROR_CODES = new Set([
  'PGRST116',
  'PGRST301',
  '42P01',
  '23505',
  '23503',
  '23502',
  '42501',
  '42883',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
]);

/** الاسم المسموح الوحيد من Error.name، وإلا `unknown`. */
export function safeErrorType(value: unknown): string {
  if (typeof value !== 'string') return 'unknown';
  return ALLOWED_ERROR_NAMES.has(value) ? value : 'unknown';
}

/** الرمز المسموح الوحيد من error.code، وإلا null. */
export function safeErrorCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return ALLOWED_ERROR_CODES.has(value) ? value : null;
}

/** رقم HTTP صحيح بين 100 و599 فقط، وإلا null. */
export function safeHttpStatus(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  return value >= 100 && value <= 599 ? value : null;
}

/**
 * قراءة خاصية من قيمة مجهولة بلا انهيار: خاصية ترمي (getter غير آمن) تُعامل
 * كأنها غائبة. لا String() ولا JSON.stringify() على أي قيمة مجهولة.
 */
function readProperty(value: object, key: string): unknown {
  try {
    return (value as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

/**
 * ملخص آمن للخطأ من قوائم سماح — لا يُكشف error.message ولا error.stack ولا أي
 * خاصية مجهولة، ولا يُقرأ أي getter بلا حماية.
 * يُدرج فقط: نوع الخطأ (من قائمة سماح)، ورمز خطأ معروف، ورقم HTTP صحيح.
 * النتيجة عند أي فشل: `type:unknown` وحده.
 */
export function safeErrorSummary(error: unknown): string | null {
  if (error === null || error === undefined) return null;

  if (error instanceof Error) {
    const parts = [`type:${safeErrorType(readProperty(error, 'name'))}`];
    const code = safeErrorCode(readProperty(error, 'code'));
    if (code) parts.push(`code:${code}`);
    const http = safeHttpStatus(readProperty(error, 'status'));
    if (http !== null) parts.push(`http:${http}`);
    return parts.join(' | ');
  }

  if (typeof error === 'object') {
    const parts = ['type:unknown'];
    const code = safeErrorCode(readProperty(error, 'code'));
    if (code) parts.push(`code:${code}`);
    const http = safeHttpStatus(readProperty(error, 'status'));
    if (http !== null) parts.push(`http:${http}`);
    return parts.join(' | ');
  }

  // قيمة primitive: لا تُسجل قيمتها إطلاقًا.
  return 'type:unknown';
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

type DiagnosticListener = () => void;
const listeners = new Set<DiagnosticListener>();

/**
 * الاشتراك في تغييرات السجل: يُبلَّغ المستمع عند إضافة مدخل أو مسح السجل.
 * يُعيد دالة إلغاء اشتراك، فلا يتسرب مستمع بعد unmount.
 */
export function subscribeDiagnosticLog(listener: DiagnosticListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * نشر الحالة بعد أي تغيير: يعكس السجل على النافذة في وضع التشخيص فقط، ويبلّغ
 * المستمعين واحداً واحداً بلا أن يعطّل مستمعُ واجهة بقية المستمعين.
 *
 * الإبلاغ يُؤجَّل إلى microtask واحدة: بعض المراحل (RENDER_START) تُسجل أثناء
 * ريندر مكوّن آخر، وتحديث حالة الواجهة في تلك اللحظة يُنتج تحذير React
 * «تحديث مكوّن أثناء ريندر مكوّن آخر». التأجيل يجمع كل تسجيلات الريندر في
 * إبلاغ واحد.
 */
let publishScheduled = false;

function publish(): void {
  if (isDiagnosticMode()) {
    try {
      (window as unknown as { __messagesDiagnosticLog?: DiagnosticEntry[] }).__messagesDiagnosticLog =
        log;
    } catch {
      // نافذة مقفلة أو غير متاحة: لا شيء.
    }
  }
  if (publishScheduled) return;
  publishScheduled = true;
  queueMicrotask(() => {
    publishScheduled = false;
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // مستمع واجهة لا يُسقط السجل.
      }
    }
  });
}

/** إضافة مدخل تشخيصي. تحتفظ بآخر MAX_ENTRIES مدخل فقط.
 *
 * ملاحظة أمنية: لا يُسجل أي مدخل إلا إذا كان وضع التشخيص مفعلاً.
 * لا يُستخرج stack من الخطأ أبدًا — يبقى الحقل null دائمًا.
 * يُستبدل نص الخطأ بملخص آمن من safeErrorSummary (لا error.message، لا source، لا URL).
 * Error.name يُقارن بقائمة سماح؛ error.code يُتحقق منه بقائمة معروفة أو نمط صارم مع تحديد الطول.
 */
export function pushDiagnostic(
  stage: StageValue,
  result: DiagnosticResult,
  error: unknown = null,
): void {
  if (!isDiagnosticMode()) return;
  const entry: DiagnosticEntry = {
    stage,
    ts: nowMs(),
    result,
    error: safeErrorSummary(error),
    stack: null,
  };
  log.push(entry);
  if (log.length > MAX_ENTRIES) log.shift();
  publish();
}

/** مصفوفة التشخيص المتاحة لاختبار المتصفح وأدوات المطور (لا تُرسل للخادم). */
export function getDiagnosticLog(): DiagnosticEntry[] {
  return log.slice();
}

/** عرض السجل على النافذة فقط في وضع التشخيص. آمن للاستدعاء المتكرر. */
export function exposeDiagnosticLog(): void {
  if (!isDiagnosticMode()) return;
  publish();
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

/** تسجيل خطأ React rendering تم التقاطه بواسطة ErrorBoundary.
 *  يُسجل فقط اسم المرحلة والنتيجة والخطب الآمن من قائمة سماح — stack دائمًا null،
 *  ولا يُمرّر componentStack إلى السجل التشخيصي. */
export function captureRenderError(error: unknown, _componentStack?: string | null): void {
  pushDiagnostic(DiagnosticStage.RENDER_ERROR, 'error', error);
}

/** تسجيل خطأ WebKit runtime (window.onerror / unhandledrejection).
 *  يُسجل فقط اسم المرحلة والنتيجة والخطب الآمن من قائمة سماح — stack دائمًا null،
 *  ولا يُمرّر source أو URL إلى السجل التشخيصي. */
export function captureWebKitError(error: unknown, _source?: string): void {
  pushDiagnostic(DiagnosticStage.WEBKIT_ERROR, 'error', error);
}

/** إعادة ضبط السجل التشخيصي (لاختبارات متكررة) وإبلاغ المستمعين فوراً. */
export function clearDiagnosticLog(): void {
  log.length = 0;
  publish();
}
