/**
 * وظائف توقيع ImageKit التشغيلية المشتركة — متاحة في Debug وRelease معاً.
 *
 * ليست تشخيصاً ولا تسجيلاً: لا تُستبدل ببديل Release ولا تعتمد على علامة
 * `__MEDIA_SIGN_DIAGNOSTICS__`، فلا يتغيّر قرار الأخطاء الثابتة بين البناءين:
 *   - قراءة كود خطأ API الآمن وتوحيد اسمه (PGRST202، media_access_gate_missing…).
 *   - تحديد الأخطاء الثابتة التي تتوقف عندها إعادة المحاولة (ImageKit/Supabase/
 *     بوابة القراءة المفقودة).
 *
 * لا رسائل خام ولا مسارات ملفات ولا بيانات مستخدم ولا مفاتيح خدمة هنا.
 */

/** رسائل مسار التوقيع المعروفة فقط: تُترجم إلى كود آمن بلا رابط أو مسار. */
const SAFE_SERVER_CODES: Record<string, string> = {
  "Authentication service is not configured.": "supabase_not_configured",
  "Authentication is required.": "auth_required",
  "ImageKit is not configured. Set IMAGEKIT_URL_ENDPOINT and IMAGEKIT_PRIVATE_KEY.":
    "imagekit_not_configured",
  "A single absolute ImageKit path is required.": "invalid_path",
  "The session is invalid or expired.": "invalid_session",
  "This media is not accessible.": "media_not_accessible",
  "Could not sign this media URL.": "sign_failed",
  media_access_gate_missing: "media_access_gate_missing",
  media_access_gate_unavailable: "media_access_gate_unavailable",
};

/** أكواد API الآمنة المعروفة (بأي حالة أحرف) → كودها الموحّد. */
const SAFE_CODE_ALIASES: Record<string, string> = {
  PGRST202: "PGRST202",
  MEDIA_ACCESS_GATE_MISSING: "media_access_gate_missing",
  MEDIA_ACCESS_GATE_UNAVAILABLE: "media_access_gate_unavailable",
};

/** الأخطاء الثابتة (إعداد/بوابة): لا تُعاد محاولة طلب التوقيع عندها. */
const STABLE_MEDIA_SIGN_FAILURES = new Set<string>([
  "imagekit_not_configured",
  "supabase_not_configured",
  "media_access_gate_missing",
]);

/**
 * يوحّد كود خطأ API/PostgREST الآمن: يقبل رمزاً قصيراً بأحرف/أرقام/شرطة سفلية
 * فقط، ويعيد الكود الموحّد المعروف (PGRST202، media_access_gate_missing…) أو
 * الرمز الكبير كما هو. لا رسالة خام ولا مسار يُمرَّران.
 */
export function normalizeMediaSignServerCode(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const value = code.trim();
  if (!/^[A-Za-z0-9_]{1,40}$/.test(value)) return null;
  const normalized = value.toUpperCase();
  return SAFE_CODE_ALIASES[normalized] ?? normalized;
}

/**
 * كود خطأ خادمي آمن من جسم الرد: `code` من PostgREST أو API (مثل `PGRST202`
 * أو `media_access_gate_missing`) أو رسالة مسار التوقيع المعروفة فقط. لا نص خام
 * ولا مسار ملفات يُسجَّل.
 */
export function readSafeServerErrorCode(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  const code = normalizeMediaSignServerCode(record.code);
  if (code) return code;
  if (typeof record.error === "string") {
    return SAFE_SERVER_CODES[record.error.trim()] ?? null;
  }
  return null;
}

/**
 * هل هذا كود خطأ ثابت (إعداد ImageKit/Supabase أو بوابة قراءة مفقودة) فلا
 * تُعاد محاولة طلب التوقيع بعده؟ يعمل في Debug وRelease بالنتيجة نفسها.
 */
export function isStableMediaSignFailure(
  serverErrorCode: string | null | undefined,
): boolean {
  return typeof serverErrorCode === "string"
    && STABLE_MEDIA_SIGN_FAILURES.has(serverErrorCode);
}
