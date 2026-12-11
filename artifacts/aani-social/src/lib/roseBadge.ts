/**
 * وسام الوردة — قراءة الحالة والموضع، وحفظ إحداثيات صاحب الحساب وحده.
 *
 * المصدر الوحيد لامتلاك الوسام هو `profiles.rose_badge_enabled` القادم من الخادم
 * (ترحيل 20271232000000). لا يقرأ هذا الملف أي مصدر عميل (بيانات وصفية، تخزين
 * محلي، أو قيمة يرسلها المتصفح)، ولا يمنح أحداً الوسام افتراضياً.
 *
 * ثلاثة قرارات تصميمية هنا:
 *
 * 1) تحميل متسامح ومستقل: الأعمدة تُضاف بترحيل جديد وقد لا تكون مطبَّقة بعد
 *    على القاعدة، فطلبها مع قائمة الملف العامة يُفشل التحميل كله (400). لذلك
 *    تُقرأ وحدها عبر `fetchProfileRoseBadge`، وأي فشل (عمود غائب، RLS، شبكة)
 *    يُعيد null ولا يرمي، فلا يتعطّل تحميل الملف الشخصي بالكامل — على نمط
 *    `fetchProfileVerification` في profileFields.ts.
 *
 * 2) إحداثيات نسبية لا بكسلات: `rose_badge_x`/`rose_badge_y` مركز الوردة
 *    كنسبة من مساحة رأس الملف (0..100)، و`rose_badge_scale` معامل تكبير
 *    نسبةً إلى حجم الشارة (0.6..2.2). فمكان الوردة لا يتغيّر خطأً بين أحجام
 *    الشاشات، والنسب تحفظ لا الصور المصغّرة.
 *
 * 3) الحالة ليست للعميل: `saveMyRoseBadgePlacement` يكتب الإحداثيات والحجم
 *    فقط، ولا يُرسل `rose_badge_enabled` إطلاقاً. تغيير الحالة يمرّ عبر إجراء
 *    إداري خادمي (aani_admin_grant_rose_badge / aani_admin_revoke_rose_badge)،
 *    ويحرسه trigger على الجدول يرفض أي تغيير من جلسة عميل.
 */

import { supabase, supabaseConfigured } from '@/lib/supabase';

/** موضع أصل الوسام في المشروع. ملف واحد يُستبدل بلا تغيير أي كود آخر. */
export const ROSE_BADGE_SRC = '/badges/rose-badge.svg';

/** أعمدة حالة الوسام وموضعه (تُقرأ منفصلة عن أعمدة الملف العامة). */
export const ROSE_BADGE_COLUMNS = 'id, rose_badge_enabled, rose_badge_x, rose_badge_y, rose_badge_scale';

/** أعمدة الحفظ: الإحداثيات والحجم وحدها — لا الحالة. */
export const ROSE_BADGE_PLACEMENT_COLUMNS = 'id, rose_badge_x, rose_badge_y, rose_badge_scale';

/** حدود الخادم نفسها (قيود CHECK في الترحيل 20271232000000). */
export const MIN_ROSE_BADGE_PERCENT = 0;
export const MAX_ROSE_BADGE_PERCENT = 100;
export const MIN_ROSE_BADGE_SCALE = 0.6;
export const MAX_ROSE_BADGE_SCALE = 2.2;
export const DEFAULT_ROSE_BADGE_SCALE = 1;

/** موضع الوردة: مركزها نسبةً من مساحة الرأس، وحجمها معاملاً للشارة. */
export interface RoseBadgePlacement {
  x: number;
  y: number;
  scale: number;
}

/** حالة الوسام كما قرأها العميل: امتلاك، وموضع اختياري (null = بجانب الاسم). */
export interface RoseBadgeState {
  enabled: boolean;
  placement: RoseBadgePlacement | null;
}

/** نتيجة حفظ الموضع: القيم التي أكّدها الخادم، أو سبب واضح. */
export type SaveRoseBadgeResult =
  | { ok: true; placement: RoseBadgePlacement }
  | { ok: false; error: string };

type RoseRow = { data?: unknown; error?: { code?: string | null; message?: string | null } | null };

interface RoseBadgeQuery {
  eq(column: string, value: string): RoseBadgeQuery;
  select(columns: string): RoseBadgeQuery;
  maybeSingle(): Promise<RoseRow>;
}

/**
 * أقل سطح من عميل Supabase تستدعيه هذه الوحدة.
 * يُحقن عميل وهمي في الاختبارات، فلا شبكة ولا قاعدة بيانات.
 */
export interface RoseBadgeClient {
  from(table: string): {
    select(columns: string): RoseBadgeQuery;
    update(values: Record<string, unknown>): RoseBadgeQuery;
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function activeClient(client?: RoseBadgeClient | null): RoseBadgeClient | null {
  if (client) return client;
  if (!supabaseConfigured) return null;
  return supabase as unknown as RoseBadgeClient;
}

/**
 * هل الخطأ هو تحديداً غياب أعمدة الوسام (الترحيل لم يُطبَّق بعد)؟
 * أي خطأ آخر — RLS، صلاحية، شبكة — لا يُعدّ غياب عمود.
 */
export function isMissingRoseBadgeColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  const message = String(error.message ?? '');
  if (!message.includes('rose_badge')) return false;
  return error.code === '42703' || error.code === 'PGRST204' || /does not exist/i.test(message);
}

/** يقصّ نسبة إلى [0, 100]؛ غير الرقم أو غير المحدود → null. */
export function clampRoseBadgePercent(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.min(MAX_ROSE_BADGE_PERCENT, Math.max(MIN_ROSE_BADGE_PERCENT, parsed));
}

/** يقصّ معامل التكبير إلى [0.6, 2.2]؛ غير الرقم أو غير المحدود → null. */
export function clampRoseBadgeScale(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.min(MAX_ROSE_BADGE_SCALE, Math.max(MIN_ROSE_BADGE_SCALE, parsed));
}

/**
 * موضع صالح للحفظ، أو null إن كان الإدخال غير رقمي.
 * القيم الخارجة عن الحدود تُقصّ ولا تُرفض: السحب والتكبير قد يبلغان الحد
 * بصورة طبيعية، والقصّ يمنع حفظ قيمة لا يقبلها قيد الخادم.
 */
export function clampRoseBadgePlacement(input: unknown): RoseBadgePlacement | null {
  if (!isRecord(input)) return null;
  const x = clampRoseBadgePercent(input.x);
  const y = clampRoseBadgePercent(input.y);
  const scale = clampRoseBadgeScale(input.scale ?? DEFAULT_ROSE_BADGE_SCALE);
  if (x === null || y === null || scale === null) return null;
  return { x, y, scale };
}

/** موضع صف القراءة، أو null إذا لم تُحفظ إحداثيات بعد (الافتراضي بجانب الاسم). */
export function parseRoseBadgePlacement(row: unknown): RoseBadgePlacement | null {
  if (!isRecord(row)) return null;
  if (row.rose_badge_x === null || row.rose_badge_x === undefined) return null;
  if (row.rose_badge_y === null || row.rose_badge_y === undefined) return null;
  return clampRoseBadgePlacement({
    x: row.rose_badge_x,
    y: row.rose_badge_y,
    scale: row.rose_badge_scale ?? DEFAULT_ROSE_BADGE_SCALE,
  });
}

/**
 * حالة الوسام من صف مقروء: الامتلاك من `rose_badge_enabled === true` وحده،
 * والموضع من الإحداثيات المحفوظة. صف غير صالح → null (لا تُخترع حالة).
 */
export function parseRoseBadgeState(row: unknown): RoseBadgeState | null {
  if (!isRecord(row)) return null;
  return {
    enabled: row.rose_badge_enabled === true,
    placement: parseRoseBadgePlacement(row),
  };
}

/**
 * يقرأ حالة الوسام بعد تحميل الملف.
 *  - الأعمدة موجودة: الحالة كما في القاعدة.
 *  - الأعمدة غائبة (الترحيل لم يُطبَّق بعد): لا امتلاك (false) بلا إفشال التحميل.
 *  - أي خطأ آخر (RLS/شبكة/قاعدة): null، ليتعامل معه المستدعي كخطأ لا كنجاح.
 */
export async function fetchProfileRoseBadge(
  userId: string,
  client?: RoseBadgeClient | null,
): Promise<RoseBadgeState | null> {
  const active = activeClient(client);
  if (!active || !userId) return null;

  try {
    const result = await active
      .from('profiles')
      .select(ROSE_BADGE_COLUMNS)
      .eq('id', userId)
      .maybeSingle();

    if (result.error) {
      if (isMissingRoseBadgeColumnError(result.error)) {
        return { enabled: false, placement: null };
      }
      console.warn('[profile] تعذّر تحميل حالة وسام الوردة:', result.error.message);
      return null;
    }
    const state = parseRoseBadgeState(result.data);
    if (!state) return null;
    return state;
  } catch (error) {
    console.warn('[profile] فشل طلب وسام الوردة:', error);
    return null;
  }
}

/**
 * يحفظ موضع الوردة وحجمها لصاحب الحساب نفسه.
 *
 * لا يُرسل `rose_badge_enabled` ولا أي عمود آخر، فلا يغيّر العميل امتلاك
 * الوسام. الشرط `.eq('id', userId)` مع سياسة RLS القائمة
 * "Users can update their own profile" يحصر الكتابة في صف صاحب الجلسة.
 *
 * لا يُعلن نجاحاً قبل تأكيد الخادم: الصف المعاد يُقرأ ويُقارن، وغيابه أو خطؤه
 * → { ok:false }، فلا تُعرض في الواجهة قيمة لم تُحفظ.
 */
export async function saveMyRoseBadgePlacement(
  userId: string,
  placement: unknown,
  client?: RoseBadgeClient | null,
): Promise<SaveRoseBadgeResult> {
  const active = activeClient(client);
  if (!active) {
    return { ok: false, error: 'عميل Supabase غير متاح؛ لم يُحفظ موضع الوردة.' };
  }
  if (!userId) {
    return { ok: false, error: 'لا جلسة؛ لم يُحفظ موضع الوردة.' };
  }

  const next = clampRoseBadgePlacement(placement);
  if (!next) {
    return { ok: false, error: 'موضع أو حجم غير صالح؛ لم يُحفظ شيء.' };
  }

  try {
    const result = await active
      .from('profiles')
      .update({
        rose_badge_x: next.x,
        rose_badge_y: next.y,
        rose_badge_scale: next.scale,
      })
      .eq('id', userId)
      .select(ROSE_BADGE_PLACEMENT_COLUMNS)
      .maybeSingle();

    if (result.error) {
      if (isMissingRoseBadgeColumnError(result.error)) {
        return { ok: false, error: 'أعمدة وسام الوردة غير موجودة على القاعدة بعد؛ لم يُحفظ شيء.' };
      }
      return { ok: false, error: result.error.message || 'تعذّر حفظ موضع الوردة.' };
    }

    const stored = parseRoseBadgePlacement(result.data);
    if (!stored) {
      return { ok: false, error: 'لم يؤكد الخادم حفظ موضع الوردة؛ أُعيدت القيم السابقة.' };
    }
    return { ok: true, placement: stored };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'فشل طلب حفظ موضع الوردة.',
    };
  }
}

/**
 * مركز الوردة بعد سحب بمقدار (deltaX, deltaY) بكسل.
 *
 * تُحوّل النسب إلى بكسل داخل مساحة الرأس، تُضاف الحركة، ثم تُقصّ كي تبقى
 * الوردة كاملة داخل المساحة المحددة (منع خروجها من حدودها)، ثم تُعاد نسباً —
 * فما يُحفظ نسبياً يعيش على أي حجم شاشة.
 */
export function computeDraggedRosePercent(params: {
  start: { x: number; y: number };
  deltaX: number;
  deltaY: number;
  stageWidth: number;
  stageHeight: number;
  roseWidth: number;
  roseHeight: number;
}): { x: number; y: number } {
  const { start, deltaX, deltaY, stageWidth, stageHeight, roseWidth, roseHeight } = params;
  const startX = clampRoseBadgePercent(start.x) ?? 0;
  const startY = clampRoseBadgePercent(start.y) ?? 0;
  if (!(stageWidth > 0) || !(stageHeight > 0)) return { x: startX, y: startY };

  const halfWidth = Math.max(0, roseWidth) / 2;
  const halfHeight = Math.max(0, roseHeight) / 2;
  const centerX = (startX / 100) * stageWidth + deltaX;
  const centerY = (startY / 100) * stageHeight + deltaY;

  // مساحة أصغر من الوردة: يبقى المركز في منتصفها بدل قيمة سالبة.
  const boundedX = stageWidth <= halfWidth * 2
    ? stageWidth / 2
    : Math.min(stageWidth - halfWidth, Math.max(halfWidth, centerX));
  const boundedY = stageHeight <= halfHeight * 2
    ? stageHeight / 2
    : Math.min(stageHeight - halfHeight, Math.max(halfHeight, centerY));

  return {
    x: clampRoseBadgePercent((boundedX / stageWidth) * 100) ?? startX,
    y: clampRoseBadgePercent((boundedY / stageHeight) * 100) ?? startY,
  };
}

/**
 * معامل التكبير بعد إيماءة إصبعين: نسبة المسافة الجديدة إلى مسافة البداية،
 * مقصوصة بين الحد الأدنى والأقصى، فلا تخرج الوردة عن الحجم المسموح ولا
 * يتغيّر نسب أبعادها (التكبير معامل واحد للعرض والارتفاع معاً).
 */
export function computePinchedRoseScale(params: {
  startScale: number;
  startDistance: number;
  nextDistance: number;
}): number {
  const startScale = clampRoseBadgeScale(params.startScale) ?? DEFAULT_ROSE_BADGE_SCALE;
  if (!(params.startDistance > 0) || !(params.nextDistance > 0)) return startScale;
  const next = startScale * (params.nextDistance / params.startDistance);
  return clampRoseBadgeScale(next) ?? startScale;
}

/** المسافة بين نقطتين في مستوى الشاشة (طول إيماءة إصبعين). */
export function pointerDistance(
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** مستطيل على الشاشة بأقل حقول يحتاجها التحويل إلى نسب. */
export interface RoseRectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * مركز الوردة كنسبة من مساحة رأس الملف، من مستطيل الوردة ومستطيل المساحة.
 * تُستعمل عند بدء التعديل من الوردة الافتراضية، فلا تقفز الوردة عند دخول الوضع.
 */
export function rosePercentFromRects(
  rose: RoseRectLike | null | undefined,
  stage: RoseRectLike | null | undefined,
): RoseBadgePlacement | null {
  if (!rose || !stage) return null;
  if (!(stage.width > 0) || !(stage.height > 0)) return null;
  const x = ((rose.left + rose.width / 2 - stage.left) / stage.width) * 100;
  const y = ((rose.top + rose.height / 2 - stage.top) / stage.height) * 100;
  return clampRoseBadgePlacement({ x, y, scale: DEFAULT_ROSE_BADGE_SCALE });
}

/** نقطة إصبع على الشاشة. */
export interface RosePointer {
  x: number;
  y: number;
}

/** مرساة إيماءة الوردة: مركز نسبي وحجم ونقطة بداية السحب ومسافة إصبعين. */
export interface RoseGestureAnchor {
  center: RosePointer;
  scale: number;
  startPoint: RosePointer;
  startDistance: number;
}

/**
 * إعادة ضبط مرساة الإيماءة عند رفع إصبع من إيماءة إصبعين (أو pointercancel).
 *
 * الخطأ الذي يمنعه: بعد التكبير بإصبعين، رفع أحدهما يترك الإصبع المتبقي يتابع
 * السحب بمرساة قديمة (نقطة بداية ما قبل التكبير، ومركز/حجم ما قبل التكبير)،
 * فيحسب أول تحرّك إزاحةً من نقطة قديمة فتنتقل الوردة قفزةً كبيرة.
 *
 * لذلك تُبنى المرساة الجديدة من **الحالة الحالية نفسها**: مركز الوردة وحجمها
 * من الموضع الجاري تعديله، ونقطة بداية السحب من موضع الإصبع المتبقي الآن.
 * فأول تحرّك بعد الرفع بلا إزاحة يعطي الموضع نفسه، وأي إزاحة تنتقل بمقدارها
 * وحده. إن بقيت إصبعان فتُعاد مسافة التكبير من موضعهما الحالي بالطريقة نفسها.
 */
export function rebaseRoseGestureAfterPointerLift(params: {
  placement: RoseBadgePlacement;
  remaining: RosePointer[];
}): RoseGestureAnchor | null {
  const remaining = params.remaining ?? [];
  if (remaining.length === 0) return null;

  const clamped = clampRoseBadgePlacement(params.placement);
  if (!clamped) return null;

  const startPoint = { x: remaining[0].x, y: remaining[0].y };
  return {
    center: { x: clamped.x, y: clamped.y },
    scale: clamped.scale,
    startPoint,
    // إصبعان: تُقاس المسافة من موضعهما الآن؛ إصبع واحد: لا مسافة تكبير.
    startDistance: remaining.length >= 2 ? pointerDistance(remaining[0], remaining[1]) : 0,
  };
}

/** هل الموضعان متساويان بعد التقريب إلى ثلاث خانات (بلا حفظ بلا تغيير)؟ */
export function isSameRoseBadgePlacement(
  a: RoseBadgePlacement | null,
  b: RoseBadgePlacement | null,
): boolean {
  if (!a || !b) return a === b;
  return Math.abs(a.x - b.x) < 0.05
    && Math.abs(a.y - b.y) < 0.05
    && Math.abs(a.scale - b.scale) < 0.005;
}
