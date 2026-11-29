/**
 * قرار الرجوع من محادثة إلى واجهتها السابقة.
 *
 * القواعد المعتمدة في هذا الملف (تنطبق على كل صفحة):
 * 1. الدخول إلى واجهة فرعية يسجل انتقالاً واحداً (يقوم به الرابط/الترميز بالفعل).
 * 2. الرجوع منها يستهلك الانتقال السابق عبر history.back()، ولا ينشئ انتقالاً عكسياً جديداً.
 * 3. الوجهة الجديدة تُستخدم push؛ تصحيح المسار الحالي يُستخدم replace عند الحاجة.
 * 4. فتح رابط داخلي مباشرة (بدون سجل سابق داخل التطبيق) يُعامل بالاستبدال، لا بالإضافة،
 *    لعدم إعادة فتح الواجهة الأصلية عند الضغط على الرجوع مجدداً (منع دوامة التنقل).
 * 5. لا يُعتمد على history.length وحده كدليل على أن المدخل السابق هو /messages.
 *    تُستخدم علامة موثوقة (entry flag) تُضبط عند الدخول إلى المحادثة من داخل التطبيق
 *    فقط، لتحديد ما إذا كان المدخل السابق ينتمي إلى مسار داخلي مقصود أم أن المحادثة
 *    فُتحت مباشرة من إشعار/رابط خارجي.
 *
 * تعتمد.messages على هذا الملف لضمان أن زر الرجوع والسحب الأفقي (popstate)
 * يعطي نفس النتيجة، وعدم تكرار معالجة حدث الرجوع.
 */

const ENTRY_INTERNAL_KEY = 'aani:message-conversation-entry:internal';

export type BackDecision = { kind: 'consume' } | { kind: 'replace'; to: string };

function sessionStorageAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined';
}

/**
 * يُسجّل أن الدخول إلى المحادثة الحالية تم من داخل التطبيق (مسار داخلي مقصود).
 * يُستدعى عند الانتقال إلى /messages/:userId عندما يكون المسار السابق المسؤولة
 * عن الدخول هو مسار داخل التطبيق (مثل /messages أو /messages/:prevId)، وليس إشعاراً
 * أو رابطاً خارجياً. تُضبط العلامة فقط عندما يكون السابق معروفاً ومحلياً، لكي لا
 * تُؤثر على قرارات الرجوع لمحادثات لاحقة تُفتتح مباشرة من خارج التطبيق.
 */
export function markInternalConversationEntry(): void {
  if (!sessionStorageAvailable()) return;
  window.sessionStorage.setItem(ENTRY_INTERNAL_KEY, '1');
}

/**
 * يُقرأ ما إذا كان الدخول إلى المحادثة الحالية قد تم من داخل التطبيق.
 */
export function isInternalConversationEntry(): boolean {
  if (!sessionStorageAvailable()) return false;
  return window.sessionStorage.getItem(ENTRY_INTERNAL_KEY) === '1';
}

/**
 * يمسح علامة الدخول الداخلي عند مغادرة سياق المحادثة نهائياً، ताकि لا تبقى قديمة
 * وتؤثر على فتح محادثة لاحقة من خارج التطبيق.
 */
export function clearConversationEntry(): void {
  if (!sessionStorageAvailable()) return;
  window.sessionStorage.removeItem(ENTRY_INTERNAL_KEY);
}

/**
 * يقرر كيف يُنفذ الرجوع من داخل محادثة.
 *
 * - إذا كان الدخول داخلياً (علامة مضبوطة) ووجد مدخل سابق في السجل
 *   (historyLength > 1): يستهلك الانتقال السابق عبر history.back() ويعود إلى
 *   المصدر الفعلي السابق (قائمة الرسائل أو محادثة سابقة) دون إضافة مدخل جديد
 *   → لا دوامة.
 * - إذا كان الدخول داخلياً ولكن لا يوجد مدخل سابق (historyLength === 1):
 *   يُستبدل المسار الحالي بـ /messages عبر replace، فلا يُضاف سجل جديد.
 * - إذا كان الدخول مباشراً من خارج التطبيق (إشعار/رابط خارجي، العلامة غير مضبوطة):
 *   يُستبدل المسار الحالي بـ /messages عبر replace بغض النظر عن طول السجل، فلا
 *   يُعاد المستخدم إلى صفحة خارجية أو وجهة غير مقصودة، ولا يُضاف سجل جديد يسبب
 *   الدوامة.
 */
export function decideBackToMessage({
  historyLength,
  internalEntry,
}: {
  historyLength: number;
  internalEntry: boolean;
}): BackDecision {
  if (internalEntry && historyLength > 1) return { kind: 'consume' };
  return { kind: 'replace', to: '/messages' };
}

/**
 * ينفذ قرار الرجوع باستخدام معالجَين يُمرَّران من المكون (لإبقاء المنطق قابلاً
 * للاختبار بعيداً عن React/hooks في البيئة الخالية من المتصفح).
 */
export function applyBackDecision(
  decision: BackDecision,
  handlers: {
    onConsume: () => void;
    onReplace: (to: string) => void;
  },
): void {
  if (decision.kind === 'consume') {
    handlers.onConsume();
    return;
  }
  handlers.onReplace(decision.to);
}
