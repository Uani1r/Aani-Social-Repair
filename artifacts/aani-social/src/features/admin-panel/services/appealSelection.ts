/**
 * حارس اختيار مرفق الطعن: **أحدث اختيار وحده يفوز**.
 *
 * سبب وجوده: ضغط الصورة غير متزامن، فكان ممكناً أن يصل:
 *   * اختيار جديد قبل انتهاء ضغط اختيار سابق (ملف بديل)، فيرسل المستخدم الملف
 *     السابق أو تُستبدل معاينة الأحدث بنتيجة قديمة.
 *   * نقر إرسال أثناء الضغط، فيُرسل ملف الاختيار السابق بدل المختار الآن.
 *
 * الاستخدام: `begin()` عند كل اختيار يفتح رمزاً، ثم عند وصول النتيجة
 * `settle(token, result)` — يعيد النتيجة إذا كان رمزها أحدث اختيار، و`null` إذا
 * كان قد تجاوزه اختيار أحدث أو إلغاء. `cancel()` عند إفراغ الاختيار (إزالة
 * الملف) أو مغادرة الشاشة، فلا يُطبَّق تسجيل متأخر.
 *
 * منطق خالص: لا React ولا DOM ولا شبكة — يُختبر وحده في Node.
 */

export interface AppealSelectionGate {
  /** يفتح اختياراً جديداً ويعيد رمزه (كل رمز يتجاوز ما قبله). */
  begin(): number;
  /** هل ما زال هذا الرمز أحدث اختيار؟ */
  isCurrent(token: number): boolean;
  /** النتيجة إن كان الرمز أحدث، و`null` إن كان قد تجاوزه اختيار أو إلغاء. */
  settle<T>(token: number, result: T): T | null;
  /** يُبطل كل اختيار مفتوح (إزالة الملف أو مغادرة الشاشة). */
  cancel(): void;
}

export function createAppealSelectionGate(): AppealSelectionGate {
  let current = 0;

  return {
    begin() {
      current += 1;
      return current;
    },
    isCurrent(token) {
      return token === current;
    },
    settle<T>(token: number, result: T): T | null {
      return token === current ? result : null;
    },
    cancel() {
      current += 1;
    },
  };
}
