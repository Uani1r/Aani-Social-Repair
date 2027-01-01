/**
 * طبقة خدمات RPC للوحة الإدارة — كلها fail-closed.
 *
 * كل دالة هنا تستدعي RPC خادماً مؤمناً (security-definer) يتحقق من الصلاحية
 * داخل الخادم، ويستمد الهوية من auth.uid()، ويسجّل التدقيق. لا تُخفي هذه
 * الطبقة أي فشل ولا تدّعي نجاحاً وهمياً: أي خطأ → { ok:false }.
 *
 * لا تُنفّذ أي كتابة مباشرة من العميل على الجداول (RLS وحدها ليست كافية
 * للعمليات الحساسة)؛ كل الأفعال تمر عبر RPC تتحقق ثم تنفّذ ثم تسجّل ضمن
 * معاملة واحدة.
 */

import type {
  AdminActor,
  AdminRpcResult,
  AdminPermissionKey,
  AdminAuditEntry,
  AdminSuspension,
  AdminAppeal,
  AdminAppealAttachment,
  AdminPostRecommendation,
  AdminMessageReviewMessage,
  AdminMySuspension,
} from '../types';
import { getAdminPanelSupabaseClient } from './client';
import { ADMIN_PERMISSION_BY_KEY } from '../permissions/catalog';

// ——— أسماء RPC (تطابق الترحيل 20271201000000/20271201000001) ———
export const ADMIN_ACTOR_RPC = 'aani_admin_actor';
export const ADMIN_HAS_PERMISSION_RPC = 'aani_admin_has_permission';
export const ADMIN_IS_ADMIN_RPC = 'aani_admin_is_admin';
export const ADMIN_IS_FINANCIAL_RPC = 'aani_admin_is_financial';

export const ADMIN_SUSPEND_USER_RPC = 'aani_admin_suspend_user';
export const ADMIN_REINSTATE_USER_RPC = 'aani_admin_reinstate_user';
export const ADMIN_SUBMIT_APPEAL_RPC = 'aani_admin_submit_appeal';
export const ADMIN_REVIEW_APPEAL_RPC = 'aani_admin_review_appeal';
export const ADMIN_DELETE_USER_RPC = 'aani_admin_delete_user';
export const ADMIN_VERIFY_USER_RPC = 'aani_admin_verify_user';
export const ADMIN_UNVERIFY_USER_RPC = 'aani_admin_unverify_user';
export const ADMIN_DELETE_USER_FINALIZE_RPC = 'aani_admin_delete_user_finalize';
/** عبارة التأكيد التي يفرضها الخادم لحذف الحساب (قيمة خادمية، لا تُشتق من العميل). */
export const ADMIN_DELETE_CONFIRMATION_PHRASE = 'DELETE_ACCOUNT';
/** دالة Edge الإدارية: تحذف سجل الدخول عبر Admin API بمفتاح الخدمة في الخادم. */
export const ADMIN_DELETE_USER_FUNCTION = 'admin-delete-user';
export const ADMIN_RECOMMEND_POST_RPC = 'aani_admin_recommend_post';
export const ADMIN_UNRECOMMEND_POST_RPC = 'aani_admin_unrecommend_post';
export const ADMIN_MESSAGE_REVIEW_OPEN_RPC = 'aani_admin_message_review_open';
export const ADMIN_MESSAGE_REVIEW_FETCH_RPC = 'aani_admin_message_review_fetch';
export const ADMIN_MESSAGE_REVIEW_CLOSE_RPC = 'aani_admin_message_review_close';
export const ADMIN_MY_SUSPENSION_RPC = 'aani_admin_my_suspension';
export const ADMIN_GRANT_PERMISSION_RPC = 'aani_admin_grant_permission';
export const ADMIN_REVOKE_PERMISSION_RPC = 'aani_admin_revoke_permission';
/** استحقاق حركة الدخول السينمائية — مستقل عن صلاحيات admin.* (20280125000000). */
export const ADMIN_CINEMATIC_ENTRY_STATE_RPC = 'aani_admin_profile_cinematic_entry_state';
export const ADMIN_GRANT_CINEMATIC_ENTRY_RPC = 'aani_admin_grant_profile_cinematic_entry';
export const ADMIN_REVOKE_CINEMATIC_ENTRY_RPC = 'aani_admin_revoke_profile_cinematic_entry';
export const ADMIN_DELETE_POST_RPC = 'aani_admin_delete_post';
export const ADMIN_DELETE_COMMENT_RPC = 'aani_admin_delete_comment';
export const ADMIN_DELETE_STORY_RPC = 'aani_admin_delete_story';
export const ADMIN_READ_AUDIT_RPC = 'aani_admin_read_audit';
export const ADMIN_LIST_SUSPENSIONS_RPC = 'aani_admin_list_suspensions';
export const ADMIN_LIST_APPEALS_RPC = 'aani_admin_list_appeals';
export const ADMIN_LIST_RECOMMENDATIONS_RPC = 'aani_admin_list_recommendations';
/** مرفقات طعن واحد (للمسؤول المخوّل) — الترحيل 20271206000000. */
export const ADMIN_APPEAL_ATTACHMENTS_RPC = 'aani_admin_appeal_attachments';

function client() {
  return getAdminPanelSupabaseClient();
}

/** استدعاء RPC عام يعيد نتيجة موحّدة (fail-closed). */
async function callRpc<T>(
  name: string,
  params: Record<string, unknown>,
  parse: (data: unknown) => T | null,
): Promise<AdminRpcResult<T>> {
  const supabase = client();
  if (!supabase) {
    return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  }
  try {
    const { data, error } = await supabase.rpc(name, params);
    if (error) {
      return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    }
    const parsed = parse(data);
    if (parsed === null) {
      // نتيجة غير صالحة → fail-closed (لا نمنح أي صلاحية عند تعذّر التحقق).
      return { ok: false, error: 'نتيجة خادم غير صالحة؛ رُفضت العملية.' };
    }
    return { ok: true, data: parsed };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'استثناء غير متوقع.' };
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

/** تحليل كائن النتيجة { ok:boolean, ... } القادم من RPC. */
function parseActionResult<T>(data: unknown): T | null {
  if (!isRecord(data)) return null;
  return data as T;
}

/**
 * جلب هيكل الدور المُحلّل خادمياً. يُرجع null عند أي فشل/نتيجة غير صالحة
 * (fail-closed): لا تُمنح أي صلاحية إذا تعذّر قراءة الدور.
 */
export async function fetchAdminActor(): Promise<AdminActor | null> {
  const supabase = client();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc(ADMIN_ACTOR_RPC, {});
    if (error || !isRecord(data)) return null;
    const capability = data.capability;
    // النطاق الرسمي (official) نطاق مستقل ولا يدخل هذه اللوحة: يُقبل هنا
    // ليُرفض بوضوح في canAccessAdminPanel، لا ليُمنح أي صلاحية إدارية.
    if (capability !== 'financial' && capability !== 'admin' && capability !== 'official' && capability !== 'none') {
      return null;
    }
    // تُقبل فقط مفاتيح كتالوج اللوحة؛ صلاحيات النطاق الرسمي (core.official.*)
    // والصلاحيات المالية الخام لا تُعرض كأنها صلاحيات إدارية.
    const permissions = Array.isArray(data.permissions)
      ? (data.permissions as unknown[]).filter(
          (p): p is AdminPermissionKey => typeof p === 'string' && ADMIN_PERMISSION_BY_KEY.has(p as AdminPermissionKey),
        )
      : [];
    return {
      userId: typeof data.userId === 'string' ? data.userId : '',
      capability,
      permissions,
      authenticated: data.authenticated === true,
      // الدخول الخادمي للوحة: حساب إداري، أو حساب مُنح صلاحية إدارية فعّالة.
      panelAccess: data.panelAccess === true,
    };
  } catch {
    return null;
  }
}

/** التحقق من صلاحية معيّنة من الخادم (fail-closed). */
export async function hasPermissionServer(permission: AdminPermissionKey): Promise<boolean> {
  const supabase = client();
  if (!supabase) return false;
  try {
    const { data, error } = await supabase.rpc(ADMIN_HAS_PERMISSION_RPC, { p_permission: permission });
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

/** هل الجلسة الحالية حساب إداري (من الخادم، fail-closed)؟ */
export async function isAdminServer(): Promise<boolean> {
  const supabase = client();
  if (!supabase) return false;
  try {
    const { data, error } = await supabase.rpc(ADMIN_IS_ADMIN_RPC, {});
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

/** هل الجلسة الحالية الحساب المالي (من الخادم، fail-closed)؟ */
export async function isFinancialServer(): Promise<boolean> {
  const supabase = client();
  if (!supabase) return false;
  try {
    const { data, error } = await supabase.rpc(ADMIN_IS_FINANCIAL_RPC, {});
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

// ——— إجراءات الحسابات والتعطيل والطعون ———

export function suspendUser(params: {
  userId: string;
  reason: string;
  /** null = تعطيل دائم؛ ISO string = تعطيل مؤقت حتى هذا الوقت. */
  endAt: string | null;
}): Promise<AdminRpcResult<unknown>> {
  return callRpc(ADMIN_SUSPEND_USER_RPC, {
    p_user_id: params.userId,
    p_reason: params.reason,
    p_end_at: params.endAt,
  }, parseActionResult);
}

export function reinstateUser(params: {
  suspensionId: string;
  reason: string;
}): Promise<AdminRpcResult<unknown>> {
  return callRpc(ADMIN_REINSTATE_USER_RPC, {
    p_suspension_id: params.suspensionId,
    p_reason: params.reason,
  }, parseActionResult);
}

/**
 * المستخدم المعطّل نفسه يقدّم طعناً: التعطيل يُستمد من auth.uid() في الخادم،
 * والنص ومرفق الصورة إلزاميان، فلا يختار العميل تعطيل حساب آخر.
 */
export function submitAppeal(params: {
  reason: string;
  /** مسار الصورة في bucket `appeal-attachments` (مجلد صاحب الجلسة). */
  attachmentPath: string;
}): Promise<AdminRpcResult<AppealDecisionResult>> {
  return callRpc(ADMIN_SUBMIT_APPEAL_RPC, {
    p_reason: params.reason,
    p_attachment_path: params.attachmentPath,
  }, (data) => {
    if (!isRecord(data) || data.ok !== true) return null;
    return data as unknown as AppealDecisionResult;
  });
}

/** نتيجة قرار المراجعة كما يعيدها الخادم. */
export interface AppealDecisionResult {
  ok: boolean;
  appeal_id?: string;
  decision?: string;
  /** هل بقي تعطيل فعّال آخر على الحساب؟ */
  still_suspended?: boolean;
  suspension_state?: string;
}

export function reviewAppeal(params: {
  appealId: string;
  decision: 'accepted' | 'rejected' | 'under_review';
  note?: string | null;
}): Promise<AdminRpcResult<AppealDecisionResult>> {
  return callRpc(ADMIN_REVIEW_APPEAL_RPC, {
    p_appeal_id: params.appealId,
    p_decision: params.decision,
    p_note: params.note ?? null,
  }, (data) => {
    if (!isRecord(data) || data.ok !== true) return null;
    return data as unknown as AppealDecisionResult;
  });
}

/** مرفقات طعن واحد — للمسؤول المخوّل فقط (الخادم يتحقق من الصلاحية). */
export function fetchAppealAttachments(
  appealId: string,
): Promise<AdminRpcResult<AdminAppealAttachment[]>> {
  return callRpc(ADMIN_APPEAL_ATTACHMENTS_RPC, { p_appeal_id: appealId }, (data) => {
    if (!Array.isArray(data)) return null;
    return data as AdminAppealAttachment[];
  });
}

/** سبب إداري ثابت يُسجَّل في التدقيق — لا يكتبه المسؤول في الواجهة. */
export const ADMIN_DEFAULT_ACTION_REASON = 'قرار إداري';

/**
 * توثيق حساب — الصلاحية admin.users.manage خادمياً.
 *
 * لا يطلب سبباً من المستخدم: يُرسل `ADMIN_DEFAULT_ACTION_REASON` دائماً، والخادم
 * يستخدم القيمة الافتراضية نفسها إن غابت، ويكتب السبب الفعلي في سجل التدقيق.
 */
export function verifyUser(params: {
  userId: string;
}): Promise<AdminRpcResult<unknown>> {
  return callRpc(ADMIN_VERIFY_USER_RPC, {
    p_user_id: params.userId,
    p_reason: ADMIN_DEFAULT_ACTION_REASON,
  }, parseActionResult);
}

/** إلغاء توثيق حساب — بالصلاحية نفسها وبلا سبب يكتبه المستخدم. */
export function unverifyUser(params: {
  userId: string;
}): Promise<AdminRpcResult<unknown>> {
  return callRpc(ADMIN_UNVERIFY_USER_RPC, {
    p_user_id: params.userId,
    p_reason: ADMIN_DEFAULT_ACTION_REASON,
  }, parseActionResult);
}

// ——— وسام الوردة (الترحيل 20271232000000) ———

export const ADMIN_GRANT_ROSE_BADGE_RPC = 'aani_admin_grant_rose_badge';
export const ADMIN_REVOKE_ROSE_BADGE_RPC = 'aani_admin_revoke_rose_badge';
export const ADMIN_ROSE_BADGE_STATE_RPC = 'aani_admin_rose_badge_state';

/** حالة الوسام الفعلية كما يقرأها الخادم (تحدّد الزر: منح أو سحب). */
export interface AdminRoseBadgeState {
  enabled: boolean;
  /** مركز الوردة نسبةً من مساحة رأس الملف (null = الافتراضي بجانب الاسم). */
  x: number | null;
  y: number | null;
  scale: number | null;
}

/** نتيجة المنح أو السحب: الحالة الفعلية بعد التنفيذ، وهل تغيّرت فعلاً. */
export interface AdminRoseBadgeResult {
  enabled: boolean;
  changed: boolean;
}

function readRoseNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** يقرأ رد حالة الوسام؛ أي صف غير صالح → null (fail-closed). */
export function parseAdminRoseBadgeState(data: unknown): AdminRoseBadgeState | null {
  if (!isRecord(data) || data.ok !== true) return null;
  return {
    enabled: data.enabled === true,
    x: readRoseNumber(data.x),
    y: readRoseNumber(data.y),
    scale: readRoseNumber(data.scale),
  };
}

/** منح/سحب: النتيجة المقروءة من الخادم فقط، لا قيمة يفترضها العميل. */
export function parseAdminRoseBadgeResult(data: unknown): AdminRoseBadgeResult | null {
  if (!isRecord(data) || data.ok !== true) return null;
  return {
    enabled: data.rose_badge_enabled === true,
    changed: data.changed === true,
  };
}

/**
 * قراءة حالة الوسام لحساب — الصلاحية admin.users.manage خادمياً.
 * تُقرأ من العمود وحده، ولا تُشتق من واجهة محلية.
 */
export function adminRoseBadgeState(userId: string): Promise<AdminRpcResult<AdminRoseBadgeState>> {
  return callRpc(ADMIN_ROSE_BADGE_STATE_RPC, { p_user_id: userId }, parseAdminRoseBadgeState);
}

/**
 * منح وسام الوردة — إجراء خادمي وحده يغيّر `rose_badge_enabled`.
 *
 * لا يرسل العميل الحالة ولا هوية المسؤول: الخادم يستمد الهوية من auth.uid()
 * ويتحقق من الصلاحية ومن الحسابات المحمية، ويسجّل التدقيق، ويعيد الحالة الفعلية.
 */
export function grantRoseBadge(params: {
  userId: string;
}): Promise<AdminRpcResult<AdminRoseBadgeResult>> {
  return callRpc(ADMIN_GRANT_ROSE_BADGE_RPC, {
    p_user_id: params.userId,
    p_reason: ADMIN_DEFAULT_ACTION_REASON,
  }, parseAdminRoseBadgeResult);
}

/** سحب وسام الوردة — بالصلاحية نفسها وبالتدقيق نفسه. */
export function revokeRoseBadge(params: {
  userId: string;
}): Promise<AdminRpcResult<AdminRoseBadgeResult>> {
  return callRpc(ADMIN_REVOKE_ROSE_BADGE_RPC, {
    p_user_id: params.userId,
    p_reason: ADMIN_DEFAULT_ACTION_REASON,
  }, parseAdminRoseBadgeResult);
}

/**
 * حذف إداري: يتحقق الخادم من الصلاحية وعبارة التأكيد والحسابات المحمية، ثم
 * يُخفي الهوية ويعطّل الحساب تعطيلاً دائماً ويُسجّل التدقيق.
 *
 * الحذف النهائي لسجل الدخول يبقى لمسار خادمي واحد (Admin API) يؤكده
 * `finalizeUserDeletion`؛ لا يُعلن العميل نجاحاً قبل تأكيد الخادم.
 */
export function deleteUser(params: {
  userId: string;
  /** عبارة التأكيد الحرفية المطلوبة خادمياً. */
  confirm: string;
  /** سبب الحذف (يُسجَّل في التدقيق). */
  reason: string;
}): Promise<AdminRpcResult<unknown>> {
  // المسار الكامل: دالة Edge تتحقق من الهوية والصلاحية عبر RPC، تُخفي الهوية
  // وتُعطّل الحساب، تحذف سجل الدخول عبر Admin API (المفتاح في الخادم وحده),
  // ثم تؤكد الاختفاء بـaani_admin_delete_user_finalize. لا نجاح قبل ذلك.
  return invokeAdminDeletion({
    userId: params.userId,
    confirmation: params.confirm,
    reason: params.reason,
  });
}

/**
 * رسالة الخادم من جسم استجابة دالة Edge عند خطأ (غير 2xx).
 *
 * supabase-js يعيد `error.context` (Response) للاستجابة غير الناجحة، ورسالته
 * العامة لا تحمل سبب الخادم. تُقرأ رسالة `error` من الجسم فقط، وبلا أي تفاصيل
 * داخلية أو مفاتيح.
 */
async function readFunctionErrorBody(error: unknown): Promise<string | null> {
  const context = (error as { context?: unknown }).context;
  if (!context || typeof context !== 'object') return null;
  const reader = context as {
    clone?: () => { json?: () => Promise<unknown> };
    json?: () => Promise<unknown>;
  };
  const source = typeof reader.clone === 'function' ? reader.clone() : reader;
  if (!source || typeof source.json !== 'function') return null;
  try {
    const payload = (await source.json()) as { error?: unknown };
    return typeof payload?.error === 'string' ? payload.error : null;
  } catch {
    return null;
  }
}

/** استدعاء دالة Edge الإدارية للحذف (بلا أي مفتاح خدمة في المتصفح). */
export async function invokeAdminDeletion(body: {
  userId: string;
  confirmation: string;
  reason: string;
}): Promise<AdminRpcResult<unknown>> {
  const supabase = client();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.functions.invoke(ADMIN_DELETE_USER_FUNCTION, { body });
    if (error) {
      // سبب الخادم (المرحلة/الرسالة) يُعرض كما هو؛ لا يُستبدل برسالة عامة.
      const serverError = await readFunctionErrorBody(error);
      return { ok: false, error: serverError ?? (error.message || 'تعذّر تنفيذ طلب الحذف.') };
    }
    if (!isRecord(data) || data.success !== true) {
      const serverError = isRecord(data) && typeof data.error === 'string' ? data.error : null;
      return { ok: false, error: serverError ?? 'لم يؤكد الخادم حذف المستخدم.' };
    }
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'فشل طلب الحذف.' };
  }
}

/** تأكيد الخادم أن سجل الدخول اختفى فعلاً بعد Admin API (لا نجاح وهمي). */
export function finalizeUserDeletion(params: { userId: string }): Promise<AdminRpcResult<unknown>> {
  return callRpc(ADMIN_DELETE_USER_FINALIZE_RPC, { p_user_id: params.userId }, parseActionResult);
}

// ——— التوصية والترويج ———

export function recommendPost(params: {
  postId: string;
  reason: string;
  priority: number;
  /** مدة الترويج بالساعات — إلزامية وموجبة (لا توصية دائمة). */
  durationHours: number;
}): Promise<AdminRpcResult<unknown>> {
  return callRpc(ADMIN_RECOMMEND_POST_RPC, {
    p_post_id: params.postId,
    p_reason: params.reason,
    p_priority: params.priority,
    p_duration_hours: params.durationHours,
  }, parseActionResult);
}

export function unrecommendPost(params: {
  postId: string;
  reason: string;
}): Promise<AdminRpcResult<unknown>> {
  return callRpc(ADMIN_UNRECOMMEND_POST_RPC, {
    p_post_id: params.postId,
    p_reason: params.reason,
  }, parseActionResult);
}

/**
 * حذف منشور إداري (admin.content.moderate): الهوية من auth.uid() في الخادم،
 * والحذف يمرّ على public.posts حتى يعمل Trigger تنظيف الوسائط.
 */
export function adminDeletePost(params: {
  postId: string;
}): Promise<AdminRpcResult<{
  ok: boolean;
  post_id?: string;
  error?: string;
}>> {
  return callRpc<{ ok: boolean; post_id?: string; error?: string }>(
    ADMIN_DELETE_POST_RPC,
    { p_post_id: params.postId },
    (data) => parseActionResult<{ ok: boolean; post_id?: string; error?: string }>(data),
  );
}

export function adminDeleteComment(params: {
  commentId: string;
}): Promise<AdminRpcResult<{
  ok: boolean;
  comment_id?: string;
  error?: string;
}>> {
  return callRpc<{ ok: boolean; comment_id?: string; error?: string }>(
    ADMIN_DELETE_COMMENT_RPC,
    { p_comment_id: params.commentId },
    (data) => parseActionResult<{ ok: boolean; comment_id?: string; error?: string }>(data),
  );
}

export function adminDeleteStory(params: {
  storyId: string;
}): Promise<AdminRpcResult<{
  ok: boolean;
  story_id?: string;
  error?: string;
}>> {
  return callRpc<{ ok: boolean; story_id?: string; error?: string }>(
    ADMIN_DELETE_STORY_RPC,
    { p_story_id: params.storyId },
    (data) => parseActionResult<{ ok: boolean; story_id?: string; error?: string }>(data),
  );
}

// ——— مراجعة الرسائل (حساسة) ———

export function messageReviewOpen(params: {
  userA: string;
  userB: string;
  messageRef: string | null;
  /** مرجع البلاغ أو الطلب القانوني — إلزامي. */
  legalRef: string;
  reason: string;
  /** مدة الوصول بالساعات (أقصر نطاق ممكن)؛ افتراضي 24. */
  durationHours?: number;
}): Promise<AdminRpcResult<unknown>> {
  return callRpc(ADMIN_MESSAGE_REVIEW_OPEN_RPC, {
    p_user_a: params.userA,
    p_user_b: params.userB,
    p_message_ref: params.messageRef,
    p_legal_ref: params.legalRef,
    p_reason: params.reason,
    p_duration_hours: params.durationHours ?? 24,
  }, parseActionResult);
}

/** نتيجة جلب رسالة مفوّضة: إما رسالة واحدة داخل النطاق، أو رفض صريح. */
export type MessageReviewFetchResult =
  | { ok: true; message: AdminMessageReviewMessage }
  | { ok: false; reason: string };

/** جلب الرسالة المفوّضة فقط (نطاق الرسالة المرجعية، داخل منحة نشطة). */
export function messageReviewFetch(params: {
  grantId: string;
}): Promise<AdminRpcResult<MessageReviewFetchResult>> {
  return callRpc(ADMIN_MESSAGE_REVIEW_FETCH_RPC, { p_grant_id: params.grantId }, (data) => {
    if (!isRecord(data)) return null;
    if (data.ok === true && isRecord(data.message)) {
      return { ok: true, message: data.message as unknown as AdminMessageReviewMessage };
    }
    return { ok: false, reason: typeof data.reason === 'string' ? data.reason : 'denied' };
  });
}

export function messageReviewClose(params: {
  grantId: string;
}): Promise<AdminRpcResult<unknown>> {
  return callRpc(ADMIN_MESSAGE_REVIEW_CLOSE_RPC, {
    p_grant_id: params.grantId,
  }, parseActionResult);
}

// ——— تفويض الصلاحيات ———

export function grantPermission(params: {
  userId: string;
  permission: AdminPermissionKey;
  reason: string;
  /** تاريخ انتهاء اختياري (ISO)؛ null = بلا انتهاء. */
  expiresAt: string | null;
}): Promise<AdminRpcResult<unknown>> {
  return callRpc(ADMIN_GRANT_PERMISSION_RPC, {
    p_user_id: params.userId,
    p_permission: params.permission,
    p_reason: params.reason,
    p_expires_at: params.expiresAt,
  }, parseActionResult);
}

export function revokePermission(params: {
  userId: string;
  permission: AdminPermissionKey;
  reason: string;
}): Promise<AdminRpcResult<unknown>> {
  return callRpc(ADMIN_REVOKE_PERMISSION_RPC, {
    p_user_id: params.userId,
    p_permission: params.permission,
    p_reason: params.reason,
  }, parseActionResult);
}

// ——— استحقاق حركة الدخول السينمائية (مستقل عن صلاحيات admin.*) ———

/** نتيجة منح/سحب الاستحقاق بعد تأكيد الخادم. */
export interface AdminCinematicEntryActionResult {
  userId: string | null;
  granted: boolean;
}

/**
 * محلّل رد منح/سحب الأنيميشن وحده.
 *
 * الخادم يعيد jsonb بالشكل { ok: true, ... } أو { ok: false, error: '...' }.
 * parseActionResult العام يقبل أي كائن كنجاح، فلا يصلح لهذين الإجراءين:
 * هنا ok:true وحدها نجاح، وok:false رفض حقيقي برسالة الخادم العربية، وأي
 * شكل آخر (رد مفقود أو بلا ok منطقية) يُرجع null فيُرفض fail-closed.
 */
export function parseCinematicEntryAction(
  data: unknown,
): AdminRpcResult<AdminCinematicEntryActionResult> | null {
  if (!isRecord(data)) return null;
  if (data.ok === true) {
    return {
      ok: true,
      data: {
        userId: typeof data.userId === 'string' ? data.userId : null,
        granted: data.granted === true,
      },
    };
  }
  if (data.ok === false) {
    const serverError = typeof data.error === 'string' && data.error.trim() !== ''
      ? data.error
      : 'رفض الخادم العملية دون بيان السبب.';
    return { ok: false, error: serverError };
  }
  return null;
}

/** استدعاء RPC منح/سحب الأنيميشن بالتحقق الصارم من ok (بلا مسّ callRpc العام). */
async function callCinematicEntryAction(
  name: string,
  params: Record<string, unknown>,
): Promise<AdminRpcResult<AdminCinematicEntryActionResult>> {
  const supabase = client();
  if (!supabase) {
    return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  }
  try {
    const { data, error } = await supabase.rpc(name, params);
    if (error) {
      return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    }
    const parsed = parseCinematicEntryAction(data);
    if (parsed === null) {
      return { ok: false, error: 'نتيجة خادم غير صالحة؛ رُفضت العملية.' };
    }
    return parsed;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'استثناء غير متوقع.' };
  }
}

/** قراءة حالة استحقاق حساب — Boolean من الخادم وحده (fail-closed). */
export async function cinematicEntryState(userId: string): Promise<AdminRpcResult<boolean>> {
  return callRpc(ADMIN_CINEMATIC_ENTRY_STATE_RPC, { p_user_id: userId }, (data) => (
    typeof data === 'boolean' ? data : null
  ));
}

export function grantCinematicEntry(params: {
  userId: string;
  reason: string;
}): Promise<AdminRpcResult<AdminCinematicEntryActionResult>> {
  return callCinematicEntryAction(ADMIN_GRANT_CINEMATIC_ENTRY_RPC, {
    p_user_id: params.userId,
    p_reason: params.reason,
  });
}

export function revokeCinematicEntry(params: {
  userId: string;
  reason: string;
}): Promise<AdminRpcResult<AdminCinematicEntryActionResult>> {
  return callCinematicEntryAction(ADMIN_REVOKE_CINEMATIC_ENTRY_RPC, {
    p_user_id: params.userId,
    p_reason: params.reason,
  });
}

// ——— القراءة (التدقيق والقوائم) ———

export async function readAudit(limit = 100): Promise<AdminRpcResult<AdminAuditEntry[]>> {
  return callRpc(ADMIN_READ_AUDIT_RPC, { p_limit: limit }, (data) => {
    if (!Array.isArray(data)) return null;
    return data as AdminAuditEntry[];
  });
}

export async function listSuspensions(limit = 100): Promise<AdminRpcResult<AdminSuspension[]>> {
  return callRpc(ADMIN_LIST_SUSPENSIONS_RPC, { p_limit: limit }, (data) => {
    if (!Array.isArray(data)) return null;
    return data as AdminSuspension[];
  });
}

export async function listAppeals(limit = 100): Promise<AdminRpcResult<AdminAppeal[]>> {
  return callRpc(ADMIN_LIST_APPEALS_RPC, { p_limit: limit }, (data) => {
    if (!Array.isArray(data)) return null;
    return data as AdminAppeal[];
  });
}

export async function listRecommendations(limit = 100): Promise<AdminRpcResult<AdminPostRecommendation[]>> {
  return callRpc(ADMIN_LIST_RECOMMENDATIONS_RPC, { p_limit: limit }, (data) => {
    if (!Array.isArray(data)) return null;
    return data as AdminPostRecommendation[];
  });
}

/** حالة تعطيل المستخدم الحالي (لشاشة المستخدم المعطّل). fail-closed. */
export type MySuspensionResult =
  | { ok: true; data: AdminMySuspension }
  | { ok: false; error: string };

/**
 * جلب حالة تعطيل المستخدم الحالي من الخادم.
 *
 * يميّز بوضوح بين «نجح التحقق» و«تعذّر التحقق» حتى لا تعامل بوابة التطبيق
 * فشل الشبكة/الجلسة كـ«غير معطّل» (fail-closed). القرار الأمني النهائي يبقى
 * في الخادم لكل عملية.
 */
export async function fetchMySuspension(): Promise<MySuspensionResult> {
  const supabase = client();
  // بعد الاستيراد الثابت لعميل @/lib/supabase لم يبقَ «غياب عميل» في المتصفح
  // (كان التحميل الديناميكي يفشل فيعود null وتُعرض رسالة تهيئة لكل مستخدم).
  // يبقى الفرع احتياطاً صريحاً fail-closed لو حُقن عميل فارغ في اختبار.
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح لهذه الجلسة' };
  try {
    const { data, error } = await supabase.rpc(ADMIN_MY_SUSPENSION_RPC, {});
    // خطأ الخادم الحقيقي يُعرض كما هو (شبكة/جلسة/صلاحية) — لا يُستبدل برسالة
    // تهيئة وهمية، ولا يُفسَّر كـ«غير معطّل»: البوابة تبقى مغلقة.
    if (error) return { ok: false, error: error.message || 'تعذّر التحقق من حالة التعطيل' };
    if (!isRecord(data)) return { ok: false, error: 'استجابة غير صالحة من الخادم' };
    return {
      ok: true,
      data: {
        suspended: data.suspended === true,
        suspension: (data.suspension as AdminSuspension | null) ?? null,
        appeal: (data.appeal as AdminAppeal | null) ?? null,
        canAppeal: data.canAppeal === true,
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'خطأ غير متوقع' };
  }
}

// ——— إعلانات عادية (القسم 10): قراءة وتحديث بصلاحية admin.ads.manage ———

export const ADMIN_ADS_SETTINGS_RPC = 'aani_admin_ads_settings';
export const ADMIN_ADS_UPDATE_SETTINGS_RPC = 'aani_admin_ads_update_settings';

export interface AdminAdsPlacementSetting {
  placement: string;
  enabled: boolean;
  maxPerDay: number;
  insertAfterItems: number;
  minIntervalItems: number;
}

export interface AdminAdsSettings {
  globalEnabled: boolean;
  updatedAt: string | null;
  placements: AdminAdsPlacementSetting[];
}

function readBoundedAdsNumber(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  const rounded = Math.trunc(parsed);
  return rounded < min || rounded > max ? fallback : rounded;
}

/** يقرأ رد الإعدادات الإداري؛ أي صف غير صالح → null (fail-closed). */
export function parseAdminAdsSettings(data: unknown): AdminAdsSettings | null {
  if (!isRecord(data)) return null;
  if (data.ok !== true) return null;
  const raw = data.placements;
  if (!isRecord(raw)) return null;
  const placements: AdminAdsPlacementSetting[] = [];
  for (const key of Object.keys(raw)) {
    const entry = raw[key];
    if (!isRecord(entry)) continue;
    placements.push({
      placement: typeof entry.placement === 'string' ? entry.placement : key,
      enabled: entry.enabled === true,
      maxPerDay: readBoundedAdsNumber(entry.max_ads_per_user_per_day, 0, 50, 0),
      insertAfterItems: readBoundedAdsNumber(entry.insert_after_items, 1, 50, 3),
      minIntervalItems: readBoundedAdsNumber(entry.min_interval_items, 1, 50, 2),
    });
  }
  if (placements.length === 0) return null;
  return {
    globalEnabled: data.global_enabled === true,
    updatedAt: typeof data.updated_at === 'string' ? data.updated_at : null,
    placements,
  };
}

/** حالة إعدادات الإعلانات (المفتاح العام والمواضع) — للقسم العاشر. */
export async function adminAdsSettings(): Promise<AdminRpcResult<AdminAdsSettings>> {
  return callRpc(ADMIN_ADS_SETTINGS_RPC, {}, parseAdminAdsSettings);
}

// ——— الرقم التأسيسي (Founder Number): قراءة/تغيير بصلاحية admin.system.diagnostics ———

export const ADMIN_FOUNDER_NUMBERS_STATE_RPC = 'aani_admin_founder_numbers_state';
export const ADMIN_FOUNDER_NUMBERS_SET_ENABLED_RPC = 'aani_admin_founder_numbers_set_enabled';

export interface AdminFounderNumbersState {
  enabled: boolean;
  lastFounderNumber: number;
  updatedAt: string | null;
}

export function parseAdminFounderNumbersState(data: unknown): AdminFounderNumbersState | null {
  if (!isRecord(data) || data.ok !== true) return null;
  // عقد الخادم: enabled منطقية صريحة، وlast_founder_number عدد صحيح آمن غير
  // سالب، وupdated_at وقت صالح. أي حقل ناقص أو غير صالح → null (خطأ وإعادة
  // محاولة)، ولا يُحوَّل إلى قيمة افتراضية مثل false أو 0.
  if (typeof data.enabled !== 'boolean') return null;
  if (typeof data.last_founder_number !== 'number'
      || !Number.isSafeInteger(data.last_founder_number)
      || data.last_founder_number < 0) {
    return null;
  }
  if (typeof data.updated_at !== 'string' || Number.isNaN(Date.parse(data.updated_at))) return null;
  return {
    enabled: data.enabled,
    lastFounderNumber: data.last_founder_number,
    updatedAt: data.updated_at,
  };
}

export async function adminFounderNumbersState(): Promise<AdminRpcResult<AdminFounderNumbersState>> {
  return callRpc(ADMIN_FOUNDER_NUMBERS_STATE_RPC, {}, parseAdminFounderNumbersState);
}

export async function adminFounderNumbersSetEnabled(enabled: boolean): Promise<AdminRpcResult<AdminFounderNumbersState>> {
  return callRpc(ADMIN_FOUNDER_NUMBERS_SET_ENABLED_RPC, { p_enabled: enabled }, parseAdminFounderNumbersState);
}

/** تحديث إعدادات الإعلانات: التحقق والتدقيق خادمياً وحدها. */
export async function adminAdsUpdateSettings(input: {
  globalEnabled: boolean;
  placements: AdminAdsPlacementSetting[];
}): Promise<AdminRpcResult<AdminAdsSettings>> {
  return callRpc(
    ADMIN_ADS_UPDATE_SETTINGS_RPC,
    {
      p_global_enabled: input.globalEnabled,
      p_placements: input.placements.map((item) => ({
        placement: item.placement,
        enabled: item.enabled,
        max_ads_per_user_per_day: item.maxPerDay,
        insert_after_items: item.insertAfterItems,
        min_interval_items: item.minIntervalItems,
      })),
    },
    parseAdminAdsSettings,
  );
}

// ——— قسم «اليوزرات»: الأسماء المميزة الـ36 وحجزها ومنحها (20280203000000) ———

export const ADMIN_USERNAMES_LIST_RPC = 'aani_admin_premium_usernames';
export const ADMIN_USERNAMES_SEARCH_RPC = 'aani_admin_search_username_owners';
export const ADMIN_USERNAMES_GRANT_RPC = 'aani_admin_grant_premium_username';
export const ADMIN_USERNAMES_RESERVE_RPC = 'aani_admin_reserve_username';

/** نوع صف قائمة اليوزرات كما يعيده الخادم. */
export type AdminUsernameRowKind = 'premium' | 'manual_reserved';

/** صف اسم مميز من الـ36 (بلا UUID ولا بريد). */
export interface AdminPremiumUsernameRow {
  kind: 'premium';
  username: string;
  granted: boolean;
  /** username المالك الحالي فقط، أو null إن لم يكن ممنوحاً. */
  ownerUsername: string | null;
}

/**
 * صف حجز إداري يدوي من username_registry: حالتان صريحتان لا ثالث لهما —
 * غير ممنوح (granted=false وownerUsername=null) أو ممنوح لمالكه
 * (granted=true وownerUsername اسم المالك، نص غير فارغ).
 */
export type AdminManualReservedUsernameRow =
  | {
    kind: 'manual_reserved';
    username: string;
    granted: false;
    ownerUsername: null;
  }
  | {
    kind: 'manual_reserved';
    username: string;
    granted: true;
    ownerUsername: string;
  };

/** صف واحد في قائمة اليوزرات: اسم مميز أو حجز يدوي. */
export type AdminUsernameRow = AdminPremiumUsernameRow | AdminManualReservedUsernameRow;

/** قائمة الأسماء المميزة والحجوزات اليدوية وعدّاداتها المستقلة. */
export interface AdminPremiumUsernames {
  total: number;
  granted: number;
  available: number;
  rows: AdminUsernameRow[];
}

/** نتيجة بحث الحسابات المستهدفة: username فقط. */
export interface AdminUsernameOwnerRow {
  username: string;
}

/** نتيجة المنح: الاسم والحساب المستهدف والاسم السابق. */
export interface AdminUsernameGrantResult {
  username: string;
  targetUsername: string;
  previousUsername: string | null;
  changed: boolean;
}

/** نتيجة الحجز اليدوي. */
export interface AdminUsernameReserveResult {
  username: string;
  state: string;
}

function readCount(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.trunc(value);
}

/**
 * محلّل قائمة اليوزرات (premium ثم manual_reserved)؛ يتحقق من الحقول لكل نوع
 * ومن تطابق العدّادات والترتيب، وأي صف أو استجابة غير صالحة → null (fail-closed).
 *
 * الحجز اليدوي حالان صريحتان: غير ممنوح (granted=false وownerUsername=null)
 * أو ممنوح لمالكه (granted=true وownerUsername نص غير فارغ). لا تُقبل صفوف
 * مكررة ولا ترتيب غير صحيح ولا نوع مجهول ولا حقول متناقضة.
 */
export function parseAdminPremiumUsernames(data: unknown): AdminPremiumUsernames | null {
  if (!isRecord(data) || data.ok !== true) return null;
  const total = readCount(data.total);
  const granted = readCount(data.granted);
  const available = readCount(data.available);
  if (total === null || granted === null || available === null) return null;
  if (!Array.isArray(data.rows)) return null;
  if (data.rows.length !== total) return null;

  const rows: AdminUsernameRow[] = [];
  const seenUsernames = new Set<string>();
  let premiumCount = 0;
  let premiumGranted = 0;
  let manualCount = 0;
  let manualSeen = false;

  for (const entry of data.rows) {
    if (!isRecord(entry)) return null;
    if (typeof entry.username !== 'string' || entry.username === '') return null;
    // الصيغة نفسها التي يفرضها قيد username_registry_username_format.
    if (!/^[a-z0-9_.]{1,32}$/.test(entry.username)) return null;
    // لا تُقبل صفوف مكررة للاسم نفسه في القائمة.
    if (seenUsernames.has(entry.username)) return null;
    seenUsernames.add(entry.username);
    if (typeof entry.granted !== 'boolean') return null;
    if (entry.kind === 'premium') {
      // الصفوف المميزة أولاً وبلا رجوع إليها بعد بدء الحجوزات اليدوية.
      if (manualSeen) return null;
      const owner = entry.ownerUsername;
      if (owner !== null && typeof owner !== 'string') return null;
      const ownerUsername = typeof owner === 'string' && owner !== '' ? owner : null;
      if (entry.granted && ownerUsername === null) return null;
      if (!entry.granted && ownerUsername !== null) return null;
      premiumCount += 1;
      if (entry.granted) premiumGranted += 1;
      rows.push({
        kind: 'premium',
        username: entry.username,
        granted: entry.granted,
        ownerUsername,
      });
      continue;
    }
    if (entry.kind === 'manual_reserved') {
      manualSeen = true;
      const owner = entry.ownerUsername;
      if (entry.granted) {
        // الممنوح: مالك صريح نص غير فارغ، وبلا نوع آخر.
        if (typeof owner !== 'string' || owner === '') return null;
        if (!/^[a-z0-9_.]{1,32}$/.test(owner)) return null;
        manualCount += 1;
        rows.push({
          kind: 'manual_reserved',
          username: entry.username,
          granted: true,
          ownerUsername: owner,
        });
        continue;
      }
      // غير الممنوح: المالك null حصراً.
      if (owner !== null) return null;
      manualCount += 1;
      rows.push({
        kind: 'manual_reserved',
        username: entry.username,
        granted: false,
        ownerUsername: null,
      });
      continue;
    }
    return null;
  }

  // عقد الخادم: 36 اسماً مميزاً، والإجمالي = 36 + الحجوزات اليدوية،
  // والممنوحة من الأسماء المميزة فقط، والمتاحة = 36 - الممنوحة.
  if (premiumCount !== 36) return null;
  if (premiumGranted !== granted) return null;
  if (available !== premiumCount - granted) return null;
  if (total !== premiumCount + manualCount) return null;

  return { total, granted, available, rows };
}

/** محلّل نتائج البحث: usernames فقط. */
export function parseAdminUsernameOwners(data: unknown): AdminUsernameOwnerRow[] | null {
  if (!isRecord(data) || data.ok !== true) return null;
  if (!Array.isArray(data.rows)) return null;
  const rows: AdminUsernameOwnerRow[] = [];
  for (const entry of data.rows) {
    if (!isRecord(entry) || typeof entry.username !== 'string' || entry.username === '') return null;
    rows.push({ username: entry.username });
  }
  return rows;
}

/** محلّل نتيجة المنح/الحجز: ok صريحة، ورسالة الخادم عند الرفض. */
function parseUsernameAction<T>(
  data: unknown,
  map: (record: Record<string, unknown>) => T | null,
): AdminRpcResult<T> | null {
  if (!isRecord(data)) return null;
  if (data.ok === true) {
    const mapped = map(data);
    return mapped === null ? null : { ok: true, data: mapped };
  }
  if (data.ok === false) {
    const serverError = typeof data.error === 'string' && data.error.trim() !== ''
      ? data.error
      : 'رفض الخادم العملية دون بيان السبب.';
    return { ok: false, error: serverError };
  }
  return null;
}

async function callUsernameAction<T>(
  name: string,
  params: Record<string, unknown>,
  map: (record: Record<string, unknown>) => T | null,
): Promise<AdminRpcResult<T>> {
  const supabase = client();
  if (!supabase) {
    return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  }
  try {
    const { data, error } = await supabase.rpc(name, params);
    if (error) {
      return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    }
    const parsed = parseUsernameAction(data, map);
    if (parsed === null) {
      return { ok: false, error: 'نتيجة خادم غير صالحة؛ رُفضت العملية.' };
    }
    return parsed;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'استثناء غير متوقع.' };
  }
}

/** قائمة الأسماء المميزة الـ36 — القراءة خادمية والصلاحية admin.users.manage خادمياً. */
export async function adminPremiumUsernames(): Promise<AdminRpcResult<AdminPremiumUsernames>> {
  return callRpc(ADMIN_USERNAMES_LIST_RPC, {}, parseAdminPremiumUsernames);
}

/** البحث عن حساب مستهدف بـusername الحالي فقط (بحث خادمي محدود). */
export async function adminSearchUsernameOwners(
  query: string,
  limit = 10,
): Promise<AdminRpcResult<AdminUsernameOwnerRow[]>> {
  return callRpc(
    ADMIN_USERNAMES_SEARCH_RPC,
    { p_query: query, p_limit: limit },
    parseAdminUsernameOwners,
  );
}

/** منح اسم مميز لحساب — معاملة خادمية واحدة، والسبب قرار إداري ثابت. */
export function adminGrantPremiumUsername(params: {
  username: string;
  targetUsername: string;
}): Promise<AdminRpcResult<AdminUsernameGrantResult>> {
  return callUsernameAction(ADMIN_USERNAMES_GRANT_RPC, {
    p_username: params.username,
    p_target_username: params.targetUsername,
    p_reason: ADMIN_DEFAULT_ACTION_REASON,
  }, (data) => {
    if (typeof data.username !== 'string' || typeof data.targetUsername !== 'string') return null;
    return {
      username: data.username,
      targetUsername: data.targetUsername,
      previousUsername: typeof data.previousUsername === 'string' ? data.previousUsername : null,
      changed: data.changed === true,
    };
  });
}

/** حجز يوزر جديد يدوياً — الحجز خادمي دائم ولا يُحرَّر تلقائياً. */
export function adminReserveUsername(username: string): Promise<AdminRpcResult<AdminUsernameReserveResult>> {
  return callUsernameAction(ADMIN_USERNAMES_RESERVE_RPC, {
    p_username: username,
  }, (data) => {
    if (typeof data.username !== 'string') return null;
    return {
      username: data.username,
      state: typeof data.state === 'string' ? data.state : 'reserved',
    };
  });
}

