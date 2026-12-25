/**
 * أنواع وحدة Profile Cinematic Entry — وحدة مستقلة بذاتها.
 *
 * كل ما يخصّ الحركة (مراحلها، توقيتها، هندستها) يعيش داخل هذه الوحدة، ولا
 * تعرف صفحة الملف الشخصي منه شيئاً غير: هل الحساب مستحق؟ وهل انتهت الحركة؟
 */

/** مراحل الحركة الخمس بالترتيب. */
export type CinematicEntryPhase =
  | 'idle'
  /** المرحلة الأولى: شعار آني ← الفاصل ← اسم المستخدم. */
  | 'identity'
  /** المرحلة الثانية: الغلاف والصورة الشخصية. */
  | 'media'
  /** المرحلة الثالثة: الاسم والشارة وكل المعلومات معاً. */
  | 'details'
  /** المرحلة الرابعة: أبرز القصص ودائرة الإضافة. */
  | 'highlights'
  /** المرحلة الخامسة: بقية الصفحة. */
  | 'page'
  | 'done';

/** حالة الاستحقاق كما تُقرأ من الخادم (Boolean فقط). */
export type CinematicEntryEligibility = 'unknown' | 'granted' | 'denied';

/** مستطيل بوحدات البكسل في نظام إحداثيات طبقة الرسم (نسبةً إلى مستطيل الطبقة). */
export type CinematicEntryRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

/** هندسة العناصر المرسومة (الغلاف، الصورة، دوائر أبرز القصص) داخل مساحة الطبقة. */
export type CinematicEntryGeometry = {
  cover: CinematicEntryRect | null;
  avatar: CinematicEntryRect | null;
  highlights: CinematicEntryRect[];
};

/** توقيت الحركة بالمللي ثانية — المصدر الوحيد للأرقام (CSS يطابقها). */
export type CinematicEntryTimeline = {
  logoDraw: number;
  separator: number;
  username: number;
  cover: number;
  avatar: number;
  mediaFade: number;
  details: number;
  highlights: number;
  highlightsFade: number;
  page: number;
  total: number;
};

/** واجهة عميل Supabase الجزئية التي تحتاجها الوحدة (لاختبار الحقن). */
export type CinematicEntryClient = {
  rpc: (
    name: string,
    params?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }> | { data: unknown; error: unknown };
  configured: boolean;
};

/** نتيجة منح/سحب من لوحة الإدارة. */
export type CinematicEntryAdminResult = { ok: true } | { ok: false; error: string };
