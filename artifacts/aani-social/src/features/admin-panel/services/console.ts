/**
 * خدمات RPC للوحة الإدارة الجديدة (الترحيل 20261129155915).
 *
 * كل دالة تستدعي RPC خادمية تتحقق من الصلاحية وتُسجّل التدقيق. أي خطأ أو نتيجة
 * غير صالحة → { ok:false } (fail-closed). لا تُقرأ الجداول من العميل.
 */

import type { AdminRpcResult } from '../types';
import { getAdminPanelSupabaseClient } from './client';
import type {
  AdminAppealConversation,
  AdminAuditFilter,
  AdminAuditPage,
  AdminConsoleAccount,
  AdminPromotionPage,
  AdminPostPage,
  AdminReportDecision,
  AdminReportDecisionResult,
  AdminReportDetails,
  AdminReportPage,
  AdminReportSource,
  AdminMessageReportQueuePage,
  AdminMessageReview,
  AdminPermissionAccountPage,
  AdminProblemReportPage,
  AdminProblemReportRow,
  AdminSoundDeleteResult,
  AdminSoundPage,
  AdminSoundRenameResult,
  AdminSystemHealth,
  AdminUserDetails,
  AdminUserFilter,
  AdminUserPage,
  AdminUserSort,
  ConsoleCounts,
} from '../console/types';

export const CONSOLE_COUNTS_RPC = 'aani_admin_console_counts';
export const CONSOLE_LIST_USERS_RPC = 'aani_admin_list_users';
/** قائمة المنشورات لقسم المحتوى والتوصية (ترحيل 20271218000000). */
export const CONSOLE_LIST_POSTS_RPC = 'aani_admin_list_posts';
export const CONSOLE_USER_DETAILS_RPC = 'aani_admin_user_details';
export const CONSOLE_APPEAL_THREADS_RPC = 'aani_admin_list_appeal_threads';
export const CONSOLE_APPEAL_MESSAGES_RPC = 'aani_admin_appeal_messages';
export const CONSOLE_APPEAL_REPLY_RPC = 'aani_admin_appeal_reply';
export const CONSOLE_PROMOTION_LOG_RPC = 'aani_admin_promotion_log';
export const CONSOLE_LIST_REPORTS_RPC = 'aani_admin_list_reports';
/** تفاصيل البلاغ: الأطراف والمعاينة وسجل القرارات (ترحيل 20271225000000). */
export const CONSOLE_REPORT_DETAILS_RPC = 'aani_admin_report_details';
/** القرار الخادمي الوحيد للبلاغ: حذف المحتوى أو تعطيل الحساب أو الرفض. */
export const CONSOLE_DECIDE_REPORT_RPC = 'aani_admin_decide_report';
/** الغلاف التوافقي القديم — يبقى للتوافق ولا يُستدعى من هنا. */
export const CONSOLE_RESOLVE_REPORT_RPC = 'aani_admin_resolve_report';
export const CONSOLE_REVIEW_QUEUE_RPC = 'aani_admin_message_review_queue';
export const CONSOLE_AUDIT_PAGE_RPC = 'aani_admin_read_audit_page';
export const CONSOLE_AUDIT_RESET_RPC = 'aani_admin_reset_audit_log';
export const CONSOLE_SYSTEM_HEALTH_RPC = 'aani_admin_system_health';
export const CONSOLE_ADMIN_ACCOUNTS_RPC = 'aani_admin_list_admin_accounts';
/**
 * بحث كل الحسابات المسجّلة لقسم الأدوار والصلاحيات (20280102000000): يعيد
 * النطاق والصلاحيات الفعلية لكل صف، والمحمي منها موسوم. لا يقرأ الحسابات
 * الإدارية وحدها.
 */
export const CONSOLE_PERMISSION_ACCOUNTS_RPC = 'aani_admin_search_permission_accounts';
/** دالة الجلب القائمة لمراجعة الرسائل (منحة صالحة يملكها المسؤول فقط). */
export const CONSOLE_MESSAGE_REVIEW_ATTEMPT_RPC = 'aani_admin_message_review_fetch';
/** فتح مراجعة بلاغ رسالة حقيقي: التحقق والتسجيل ثم سياق 25 رسالة. */
export const CONSOLE_MESSAGE_REVIEW_OPEN_RPC = 'aani_admin_message_report_open';
/** إغلاق المنحة عند إنهاء المراجعة. */
export const CONSOLE_MESSAGE_REVIEW_CLOSE_RPC = 'aani_admin_message_review_close';
/** نطاق فارغ: لا منحة مراجعة، فالخادم يرفض ويعيد سبب الرفض. */
const EMPTY_GRANT_ID = '00000000-0000-0000-0000-000000000000';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

async function callConsoleRpc<T>(
  name: string,
  params: Record<string, unknown>,
  parse: (data: unknown) => T | null,
): Promise<AdminRpcResult<T>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(name, params);
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    const parsed = parse(data);
    if (parsed === null) return { ok: false, error: 'نتيجة خادم غير صالحة؛ رُفضت العملية.' };
    return { ok: true, data: parsed };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'استثناء غير متوقع.' };
  }
}

function asPage<T>(data: unknown): T | null {
  return isRecord(data) && Array.isArray(data.rows) ? (data as unknown as T) : null;
}

export function consoleCounts(): Promise<AdminRpcResult<ConsoleCounts>> {
  return callConsoleRpc(CONSOLE_COUNTS_RPC, {}, (data) =>
    isRecord(data) && typeof data.users === 'number' ? (data as unknown as ConsoleCounts) : null,
  );
}

export function consoleListUsers(
  search: string,
  limit: number,
  offset: number,
  filter: AdminUserFilter = 'all',
  sort: AdminUserSort = 'newest',
): Promise<AdminRpcResult<AdminUserPage>> {
  return callConsoleRpc(
    CONSOLE_LIST_USERS_RPC,
    {
      p_search: search || null,
      p_limit: limit,
      p_offset: offset,
      p_filter: filter,
      p_sort: sort,
    },
    asPage<AdminUserPage>,
  );
}

export function consoleUserDetails(userId: string): Promise<AdminRpcResult<AdminUserDetails>> {
  return callConsoleRpc(CONSOLE_USER_DETAILS_RPC, { p_user_id: userId }, (data) =>
    isRecord(data) && typeof data.id === 'string' ? (data as unknown as AdminUserDetails) : null,
  );
}

/** قائمة المنشورات: بحث وصفحات، والصف يحمل صاحبه ووسائطه وتوصيته من الخادم. */
export function consolePostsList(search: string, limit: number, offset: number): Promise<AdminRpcResult<AdminPostPage>> {
  return callConsoleRpc(
    CONSOLE_LIST_POSTS_RPC,
    { p_search: search || null, p_limit: limit, p_offset: offset },
    asPage<AdminPostPage>,
  );
}

export function consoleAppealThreads(search: string, limit: number, offset: number) {
  return callConsoleRpc(
    CONSOLE_APPEAL_THREADS_RPC,
    { p_search: search || null, p_limit: limit, p_offset: offset },
    asPage,
  );
}

export function consoleAppealConversation(appealId: string): Promise<AdminRpcResult<AdminAppealConversation>> {
  return callConsoleRpc(CONSOLE_APPEAL_MESSAGES_RPC, { p_appeal_id: appealId }, (data) =>
    isRecord(data) && isRecord(data.appeal) && Array.isArray(data.messages)
      ? (data as unknown as AdminAppealConversation)
      : null,
  );
}

export function consoleAppealReply(appealId: string, body: string) {
  return callConsoleRpc(CONSOLE_APPEAL_REPLY_RPC, { p_appeal_id: appealId, p_body: body }, (data) =>
    isRecord(data) && data.ok === true ? data : null,
  );
}

export function consolePromotionLog(limit: number, offset: number): Promise<AdminRpcResult<AdminPromotionPage>> {
  return callConsoleRpc(CONSOLE_PROMOTION_LOG_RPC, { p_limit: limit, p_offset: offset }, asPage<AdminPromotionPage>);
}

export function consoleListReports(
  state: 'pending' | 'resolved',
  search: string,
  limit: number,
  offset: number,
): Promise<AdminRpcResult<AdminReportPage>> {
  return callConsoleRpc(
    CONSOLE_LIST_REPORTS_RPC,
    { p_state: state, p_limit: limit, p_offset: offset, p_search: search || null },
    asPage<AdminReportPage>,
  );
}

export function consoleReportDetails(
  source: AdminReportSource,
  reportId: string,
): Promise<AdminRpcResult<AdminReportDetails>> {
  return callConsoleRpc(CONSOLE_REPORT_DETAILS_RPC, { p_source: source, p_report_id: reportId }, (data) =>
    isRecord(data) && isRecord(data.report) && Array.isArray(data.allowed_actions) && Array.isArray(data.history)
      ? (data as unknown as AdminReportDetails)
      : null,
  );
}

/**
 * قرار البلاغ: الخادم وحده ينفّذه ويعيد النتيجة.
 *
 * الفشل الخادمي يُعاد كما هو (ok=false + السبب)، ولا يُدّعى نجاح محلي.
 */
export async function consoleDecideReport(params: {
  source: AdminReportSource;
  reportId: string;
  action: AdminReportDecision;
  reason: string;
  durationHours?: number | null;
}): Promise<AdminRpcResult<AdminReportDecisionResult>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_DECIDE_REPORT_RPC, {
      p_source: params.source,
      p_report_id: params.reportId,
      p_action: params.action,
      p_reason: params.reason,
      p_duration_hours: params.durationHours ?? null,
    });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    if (!isRecord(data)) return { ok: false, error: 'نتيجة خادم غير صالحة؛ رُفضت العملية.' };
    if (data.ok !== true) {
      return {
        ok: false,
        error: typeof data.error === 'string' ? data.error : 'رُفض القرار على الخادم.',
        code: typeof data.code === 'string' ? data.code : undefined,
      };
    }
    return {
      ok: true,
      data: {
        ok: true,
        source: data.source as AdminReportSource,
        action: data.action as AdminReportDecision,
        suspended: data.suspended === true,
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

/** قائمة بلاغات الرسائل الحقيقية فقط (لا محادثات ولا بحث يفتح رسائل). */
export function consoleReviewQueue(
  search: string,
  limit: number,
  offset: number,
): Promise<AdminRpcResult<AdminMessageReportQueuePage>> {
  return callConsoleRpc(
    CONSOLE_REVIEW_QUEUE_RPC,
    { p_search: search || null, p_limit: limit, p_offset: offset },
    asPage<AdminMessageReportQueuePage>,
  );
}

/** يقبل نتيجة مراجعة مؤهلة فقط: منحة وسياق رسائل محدود من الخادم. */
function asMessageReview(data: unknown): AdminMessageReview | null {
  if (!isRecord(data) || data.ok !== true || data.result !== 'granted') return null;
  if (typeof data.grant_id !== 'string' || typeof data.report_id !== 'string') return null;
  if (!isRecord(data.context) || !Array.isArray(data.context.messages)) return null;
  if (typeof (data.context.messages as unknown[]).length !== 'number') return null;
  return data as unknown as AdminMessageReview;
}

/** رفض منظّم من الخادم: لا محتوى، والسبب من الخادم نفسه. */
function readMessageReviewDenial(data: unknown): string | null {
  if (!isRecord(data) || data.ok !== false) return null;
  return typeof data.reason === 'string' ? data.reason : 'رُفض فتح مراجعة الرسائل.';
}

/**
 * فتح مراجعة بلاغ رسالة: يرسل البلاغ والسبب فقط.
 *
 * الخادم يتحقق من البلاغ والرسالة والطرفين والصلاحية والتعطيل والحسم، ويسجّل
 * الوصول في سجل المراجعة والتدقيق قبل إعادة السياق. أي رفض → { ok:false } بنصّ
 * الخادم، ولا يُخزَّن أي محتوى في المتصفح أو التخزين المحلي.
 */
export async function consoleOpenMessageReview(
  reportId: string,
  reason: string,
  durationHours = 2,
): Promise<AdminRpcResult<AdminMessageReview>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_MESSAGE_REVIEW_OPEN_RPC, {
      p_report_id: reportId,
      p_reason: reason,
      p_duration_hours: durationHours,
    });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    const review = asMessageReview(data);
    if (review) return { ok: true, data: review };
    return { ok: false, error: readMessageReviewDenial(data) ?? 'نتيجة خادم غير صالحة؛ رُفض الفتح.' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

/** جلب سياق المنحة نفسها (تسجيل وصول جديد قبل المحتوى). */
export async function consoleFetchMessageReview(
  grantId: string,
): Promise<AdminRpcResult<AdminMessageReview>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_MESSAGE_REVIEW_ATTEMPT_RPC, {
      p_grant_id: grantId,
    });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    const review = asMessageReview(data);
    if (review) return { ok: true, data: review };
    return { ok: false, error: readMessageReviewDenial(data) ?? 'نتيجة خادم غير صالحة؛ رُفض الجلب.' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

/** إغلاق جلسة المراجعة (أو انتهاء المنحة) يمنع الجلب اللاحق. */
export async function consoleCloseMessageReview(
  grantId: string,
): Promise<AdminRpcResult<{ ok: true }>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_MESSAGE_REVIEW_CLOSE_RPC, {
      p_grant_id: grantId,
    });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    if (!isRecord(data) || data.ok !== true) {
      return {
        ok: false,
        error: isRecord(data) && typeof data.reason === 'string' ? data.reason : 'رُفض إغلاق المراجعة.',
      };
    }
    return { ok: true, data: { ok: true } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

export function consoleAuditPage(
  filter: AdminAuditFilter,
  search: string,
  limit: number,
  offset: number,
): Promise<AdminRpcResult<AdminAuditPage>> {
  return callConsoleRpc(
    CONSOLE_AUDIT_PAGE_RPC,
    { p_limit: limit, p_offset: offset, p_filter: filter, p_search: search || null },
    asPage<AdminAuditPage>,
  );
}

export function consoleResetAudit(): Promise<AdminRpcResult<{ deletedCount: number }>> {
  return callConsoleRpc(CONSOLE_AUDIT_RESET_RPC, {}, (data) => {
    if (!isRecord(data) || data.ok !== true) return null;
    const deleted = data.deleted_count;
    if (typeof deleted !== 'number' || !Number.isInteger(deleted) || deleted < 0) return null;
    return { deletedCount: deleted };
  });
}

export function consoleSystemHealth(): Promise<AdminRpcResult<AdminSystemHealth>> {
  return callConsoleRpc(CONSOLE_SYSTEM_HEALTH_RPC, {}, (data) =>
    isRecord(data) && typeof data.checkedAt === 'string' ? (data as unknown as AdminSystemHealth) : null,
  );
}

export function consoleAdminAccounts(): Promise<AdminRpcResult<AdminConsoleAccount[]>> {
  return callConsoleRpc(CONSOLE_ADMIN_ACCOUNTS_RPC, {}, (data) =>
    Array.isArray(data) ? (data as AdminConsoleAccount[]) : null,
  );
}

/**
 * بحث الحسابات المسجّلة (كل الحسابات لا الإدارية وحدها) مع الصلاحيات الفعلية.
 * البحث والتقسيم يطبّقهما الخادم؛ الواجهة تُرسل النص والصفحة فقط.
 */
export function consolePermissionAccounts(
  search: string,
  limit: number,
  offset: number,
): Promise<AdminRpcResult<AdminPermissionAccountPage>> {
  return callConsoleRpc(
    CONSOLE_PERMISSION_ACCOUNTS_RPC,
    { p_search: search || null, p_limit: limit, p_offset: offset },
    (data) => {
      if (!isRecord(data) || !Array.isArray(data.rows)) return null;
      const rows = data.rows.map((row) => {
        if (!isRecord(row)) return null;
        return { ...row, is_verified: row.is_verified === true };
      });
      if (rows.some((row) => row === null)) return null;
      return { ...data, rows } as unknown as AdminPermissionAccountPage;
    },
  );
}


/**
 * محاولة عرض سجل الرسائل — تبقى معطّلة خادمياً.
 *
 * تستدعي دالة الجلب القائمة بنطاق فارغ (لا منحة)، فترفض خادمياً وتُسجّل رفض
 * الوصول دون أي محتوى رسائل. لا تُنشأ منحة، ولا يُتجاوز الرفض، ولا يُعاد
 * نجاح وهمي: سبب الرفض هنا هو نصّ الخادم نفسه.
 */
export async function consoleMessageReviewAttempt(): Promise<AdminRpcResult<never>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_MESSAGE_REVIEW_ATTEMPT_RPC, {
      p_grant_id: EMPTY_GRANT_ID,
    });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    // الخادم يعيد رفضاً منظّماً بسبب معلن؛ يُعرض نصّه كما هو.
    const reason = isRecord(data) && typeof data.reason === 'string' ? data.reason : null;
    return { ok: false, error: reason ?? 'رفض الخادم عرض سجل الرسائل.', code: 'review_disabled' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}


// ——— بلاغات المشاكل (20280105000000): قسم مستقل عن بلاغات المنشورات ———
export const CONSOLE_PROBLEM_REPORTS_RPC = 'aani_admin_problem_reports';
export const CONSOLE_PROBLEM_REPORT_DETAILS_RPC = 'aani_admin_problem_report_details';

export function consoleProblemReports(
  search: string,
  limit: number,
  offset: number,
): Promise<AdminRpcResult<AdminProblemReportPage>> {
  return callConsoleRpc(
    CONSOLE_PROBLEM_REPORTS_RPC,
    { p_search: search || null, p_limit: limit, p_offset: offset },
    (data) =>
      isRecord(data) && Array.isArray(data.rows) && typeof data.total === 'number'
        ? (data as unknown as AdminProblemReportPage)
        : null,
  );
}

export function consoleProblemReportDetails(
  reportId: string,
): Promise<AdminRpcResult<AdminProblemReportRow>> {
  return callConsoleRpc(CONSOLE_PROBLEM_REPORT_DETAILS_RPC, { p_report_id: reportId }, (data) =>
    isRecord(data) && typeof data.id === 'string'
      ? (data as unknown as AdminProblemReportRow)
      : null,
  );
}

/** رابط موقّع لصورة بلاغ (60 ثانية) بحسب صلاحية القراءة الخادمية. */
export async function consoleProblemReportImageUrl(
  imagePath: string,
): Promise<AdminRpcResult<{ url: string }>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ لم تُقرأ الصورة.' };
  try {
    const { data, error } = await supabase.storage
      .from('problem-reports')
      .createSignedUrl(imagePath, 60);
    if (error || !data?.signedUrl) {
      return { ok: false, error: 'تعذّر تجهيز رابط موقّع للصورة.' };
    }
    return { ok: true, data: { url: data.signedUrl } };
  } catch {
    return { ok: false, error: 'استثناء غير متوقع أثناء قراءة الصورة.' };
  }
}

// ——— إخفاء المتابعين: بحث خادمي وإخفاء/إلغاء إخفاء بصلاحية admin.users.manage ———
export const CONSOLE_HIDE_FOLLOW_LISTS_RPC = 'aani_admin_hide_follow_lists';
export const CONSOLE_UNHIDE_FOLLOW_LISTS_RPC = 'aani_admin_unhide_follow_lists';
export const CONSOLE_FOLLOW_LIST_HIDDEN_STATUS_RPC = 'aani_admin_get_follow_list_hidden';
export const CONSOLE_SEARCH_FOLLOW_LIST_ACCOUNTS_RPC = 'aani_admin_search_follow_list_accounts';
export const CONSOLE_PROFILE_FOLLOW_COUNTS_RPC = 'aani_profile_follow_counts';

/** UUID صالح فقط (8-4-4-4-12 ست عشري): لا تُقبل قيم مفقودة ولا نصوص أخرى. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_RE.test(value);

/**
 * Boolean صريح فقط: القيمة المفقودة أو null أو النص لا تتحول إلى false.
 * ما ليس boolean صريحاً يعيد null (مجهول) لا false.
 */
const asStrictBoolean = (value: unknown): boolean | null =>
  value === true || value === false ? value : null;

/**
 * نتيجة hide/unhide: تُقبل فقط إذا أثبت الخادم نجاح العملية (ok === true)
 * وكانت hidden قيمة Boolean صريحة مساوية للحالة المتوقعة من العملية.
 */
function parseHideResult(
  data: unknown,
  expectedHidden: boolean,
  fallbackError: string,
): { ok: true; hidden: boolean } | { ok: false; error: string } {
  const serverError = isRecord(data) && typeof data.error === 'string' && data.error
    ? data.error
    : fallbackError;
  if (!isRecord(data) || data.ok !== true) return { ok: false, error: serverError };
  const hidden = asStrictBoolean(data.hidden);
  if (hidden === null || hidden !== expectedHidden) return { ok: false, error: serverError };
  return { ok: true, hidden };
}

/** صف بحث واحد: معرّف UUID صالح وحالة إخفاء Boolean صريحة، وإلا يُرفض الصف كله. */
function parseFollowListAccountRow(row: unknown): ConsoleFollowListAccount | null {
  if (!isRecord(row) || !isUuid(row.id)) return null;
  const isHidden = asStrictBoolean(row.is_hidden);
  if (isHidden === null) return null;
  return {
    id: row.id,
    username: typeof row.username === 'string' ? row.username : null,
    full_name: typeof row.full_name === 'string' ? row.full_name : null,
    display_name: typeof row.display_name === 'string' ? row.display_name : null,
    avatar_url: typeof row.avatar_url === 'string' ? row.avatar_url : null,
    is_hidden: isHidden,
  };
}

export async function consoleProfileFollowCounts(userId: string): Promise<AdminRpcResult<{ followers_count: number; following_count: number }>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_PROFILE_FOLLOW_COUNTS_RPC, { p_user_id: userId });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    if (!isRecord(data) || typeof data.followers_count !== 'number' || typeof data.following_count !== 'number') {
      return { ok: false, error: 'نتيجة خادم غير صالحة؛ رُفضت العملية.' };
    }
    return { ok: true, data: { followers_count: data.followers_count, following_count: data.following_count } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

export async function consoleHideFollowLists(userId: string): Promise<AdminRpcResult<{ ok: true; hidden: boolean }>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_HIDE_FOLLOW_LISTS_RPC, { p_user_id: userId });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    const parsed = parseHideResult(data, true, 'رُفض الإخفاء على الخادم.');
    if (!parsed.ok) return { ok: false, error: parsed.error };
    if (isRecord(data) && typeof data.user_id === 'string' && data.user_id !== userId) {
      return { ok: false, error: 'نتيجة خادم لا تطابق الحساب المطلوب.' };
    }
    return { ok: true, data: { ok: true, hidden: parsed.hidden } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

export async function consoleUnhideFollowLists(userId: string): Promise<AdminRpcResult<{ ok: true; hidden: boolean }>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_UNHIDE_FOLLOW_LISTS_RPC, { p_user_id: userId });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    const parsed = parseHideResult(data, false, 'رُفض إلغاء الإخفاء على الخادم.');
    if (!parsed.ok) return { ok: false, error: parsed.error };
    if (isRecord(data) && typeof data.user_id === 'string' && data.user_id !== userId) {
      return { ok: false, error: 'نتيجة خادم لا تطابق الحساب المطلوب.' };
    }
    return { ok: true, data: { ok: true, hidden: parsed.hidden } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

export interface ConsoleFollowListAccount {
  id: string;
  username: string | null;
  full_name: string | null;
  display_name: string | null;
  avatar_url: string | null;
  is_hidden: boolean;
}

/** قراءة حالة الإخفاء من الخادم: Boolean صريح فقط، وأي شيء آخر يُرفض (fail-closed). */
export async function consoleFollowListHiddenStatus(userId: string): Promise<AdminRpcResult<boolean>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_FOLLOW_LIST_HIDDEN_STATUS_RPC, { p_user_id: userId });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    const hidden = asStrictBoolean(data);
    if (hidden === null) {
      return { ok: false, error: 'نتيجة خادم غير صالحة؛ رُفضت العملية.' };
    }
    return { ok: true, data: hidden };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

/** بحث خادمي لقسم إخفاء المتابعين: يعيد الحقول المسموحة فقط مع الحالة الصريحة. */
export async function consoleSearchFollowListAccounts(
  search: string,
  limit = 20,
): Promise<AdminRpcResult<ConsoleFollowListAccount[]>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_SEARCH_FOLLOW_LIST_ACCOUNTS_RPC, {
      p_search: search,
      p_limit: limit,
    });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    if (!isRecord(data) || !Array.isArray(data.rows)) {
      return { ok: false, error: 'نتيجة خادم غير صالحة؛ رُفض البحث.' };
    }
    const rows: ConsoleFollowListAccount[] = [];
    for (const row of data.rows as unknown[]) {
      const parsed = parseFollowListAccountRow(row);
      if (!parsed) return { ok: false, error: 'نتيجة خادم غير صالحة؛ رُفض البحث.' };
      rows.push(parsed);
    }
    return { ok: true, data: rows };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

// ——— إخفاء الحسابات: بحث خادمي وإخفاء/إلغاء إخفاء بصلاحية admin.users.manage ———
export const CONSOLE_SEARCH_HIDDEN_ACCOUNTS_RPC = 'aani_admin_search_hidden_accounts';
export const CONSOLE_HIDE_ACCOUNT_RPC = 'aani_admin_hide_account';
export const CONSOLE_UNHIDE_ACCOUNT_RPC = 'aani_admin_unhide_account';

export async function consoleHideAccount(userId: string): Promise<AdminRpcResult<{ ok: true; hidden: boolean }>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_HIDE_ACCOUNT_RPC, { p_user_id: userId });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    const parsed = parseHideResult(data, true, 'رُفض إخفاء الحساب على الخادم.');
    if (!parsed.ok) return { ok: false, error: parsed.error };
    if (isRecord(data) && typeof data.user_id === 'string' && data.user_id !== userId) {
      return { ok: false, error: 'نتيجة خادم لا تطابق الحساب المطلوب.' };
    }
    return { ok: true, data: { ok: true, hidden: parsed.hidden } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

export async function consoleUnhideAccount(userId: string): Promise<AdminRpcResult<{ ok: true; hidden: boolean }>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_UNHIDE_ACCOUNT_RPC, { p_user_id: userId });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    const parsed = parseHideResult(data, false, 'رُفض إلغاء إخفاء الحساب على الخادم.');
    if (!parsed.ok) return { ok: false, error: parsed.error };
    if (isRecord(data) && typeof data.user_id === 'string' && data.user_id !== userId) {
      return { ok: false, error: 'نتيجة خادم لا تطابق الحساب المطلوب.' };
    }
    return { ok: true, data: { ok: true, hidden: parsed.hidden } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

/** بحث خادمي لقسم إخفاء الحسابات: يعيد الحقول المسموحة فقط مع الحالة الصريحة. */
export async function consoleSearchHiddenAccounts(
  search: string,
  limit = 20,
): Promise<AdminRpcResult<ConsoleFollowListAccount[]>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_SEARCH_HIDDEN_ACCOUNTS_RPC, {
      p_search: search,
      p_limit: limit,
    });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    if (!isRecord(data) || !Array.isArray(data.rows)) {
      return { ok: false, error: 'نتيجة خادم غير صالحة؛ رُفض البحث.' };
    }
    const rows: ConsoleFollowListAccount[] = [];
    for (const row of data.rows as unknown[]) {
      const parsed = parseFollowListAccountRow(row);
      if (!parsed) return { ok: false, error: 'نتيجة خادم غير صالحة؛ رُفض البحث.' };
      rows.push(parsed);
    }
    return { ok: true, data: rows };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

// ——— مكتبة الأصوات: بحث خادمي وحذف/تغيير اسم إداري آمن بصلاحية admin.content.moderate ———
export const CONSOLE_LIST_SOUNDS_RPC = 'aani_admin_list_sounds';
export const CONSOLE_DELETE_SOUND_RPC = 'aani_admin_delete_sound';
export const CONSOLE_RENAME_SOUND_RPC = 'aani_admin_rename_sound';
export const ADMIN_SOUND_TITLE_MAX_LENGTH = 120;

export function consoleSoundsList(
  search: string,
  limit: number,
  offset: number,
): Promise<AdminRpcResult<AdminSoundPage>> {
  return callConsoleRpc(
    CONSOLE_LIST_SOUNDS_RPC,
    { p_search: search || null, p_limit: limit, p_offset: offset },
    (data) =>
      isRecord(data) && Array.isArray(data.rows) && typeof data.total === 'number'
        ? (data as unknown as AdminSoundPage)
        : null,
  );
}

export async function consoleDeleteSound(soundId: string): Promise<AdminRpcResult<AdminSoundDeleteResult>> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_DELETE_SOUND_RPC, { p_sound_id: soundId });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    if (!isRecord(data) || data.ok !== true || typeof data.sound_id !== 'string') {
      return {
        ok: false,
        error: isRecord(data) && typeof data.error === 'string' ? data.error : 'نتيجة خادم غير صالحة؛ لم يُحذف الصوت.',
        code: isRecord(data) && typeof data.code === 'string' ? data.code : undefined,
      };
    }
    return {
      ok: true,
      data: {
        ok: true,
        sound_id: data.sound_id,
        deleted: data.deleted === true,
        already_deleted: data.already_deleted === true,
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}

export async function consoleRenameSound(
  soundId: string,
  newTitle: string,
): Promise<AdminRpcResult<AdminSoundRenameResult>> {
  const trimmed = newTitle.trim();
  if (!trimmed) return { ok: false, error: 'أدخل اسماً للصوت.' };
  if (trimmed.length > ADMIN_SOUND_TITLE_MAX_LENGTH) {
    return { ok: false, error: `الاسم طويل جداً؛ الحد الأقصى ${ADMIN_SOUND_TITLE_MAX_LENGTH} حرفاً.` };
  }
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل Supabase غير متاح؛ العملية لم تُنفّذ.' };
  try {
    const { data, error } = await supabase.rpc(CONSOLE_RENAME_SOUND_RPC, {
      p_sound_id: soundId,
      p_new_title: trimmed,
    });
    if (error) return { ok: false, error: error.message || 'فشل استدعاء الخادم.', code: error.code };
    if (!isRecord(data) || data.ok !== true || typeof data.sound_id !== 'string' || typeof data.title !== 'string') {
      return {
        ok: false,
        error: isRecord(data) && typeof data.error === 'string' ? data.error : 'نتيجة خادم غير صالحة؛ لم يُغيّر الاسم.',
        code: isRecord(data) && typeof data.code === 'string' ? data.code : undefined,
      };
    }
    return {
      ok: true,
      data: {
        ok: true,
        sound_id: data.sound_id,
        title: data.title,
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'استثناء غير متوقع.' };
  }
}
