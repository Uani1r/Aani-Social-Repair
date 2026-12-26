/**
 * أنواع بيانات لوحة الإدارة الجديدة (ثمانية أقسام).
 *
 * كل حقل هنا يأتي من RPC خادمية في الترحيل 20261129155915؛ لا يُخترع حقل لا
 * مصدر له. الحقول التي لا يوجد لها مصدر في المخطط تُعلَن `null` صراحةً.
 */

import type { AdminAppeal, AdminSuspension } from '../types';

export interface ConsoleCounts {
  users: number;
  appeals: number;
  reports: number;
  promotions: number;
  audit: number;
  messageReviewEligible: number;
  devices: number;
}

export interface AdminUserRow {
  id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  city: string | null;
  is_deactivated: boolean;
  /** المصدر الوحيد للشارة: profiles.is_verified. */
  is_verified: boolean;
  created_at: string;
  suspended: boolean;
}

/** تصفية قائمة الحسابات — يطبّقها الخادم لا الواجهة. */
export type AdminUserFilter = 'all' | 'verified' | 'unverified' | 'suspended' | 'deactivated';

/** ترتيب قائمة الحسابات — يطبّقه الخادم لا الواجهة. */
export type AdminUserSort = 'newest' | 'oldest' | 'name';

export interface AdminUserPage {
  total: number;
  limit: number;
  offset: number;
  /** القيم الفعلية التي طبّقها الخادم (اختيارية: لا تُخترع في عميل وهمي). */
  filter?: AdminUserFilter;
  sort?: AdminUserSort;
  rows: AdminUserRow[];
}

export interface AdminUserDevice {
  platform: string;
  device_name: string | null;
  installation_id: string | null;
  last_seen_at: string;
  revoked: boolean;
}

/** بيانات المستخدم المسموحة فقط (كل عرض يُسجَّل في التدقيق). */
export interface AdminUserDetails {
  id: string;
  username: string | null;
  fullName: string | null;
  avatarUrl: string | null;
  email: string | null;
  phone: string | null;
  birthDate: string | null;
  createdAt: string | null;
  city: string | null;
  location: string | null;
  /** لا يوجد مصدر للدولة في المخطط. */
  country: null;
  lastSignInAt: string | null;
  /** لا يُجمع عنوان IP من المتصفح ولا يوجد جدول سجلات اتصال. */
  ipAddress: null;
  devices: AdminUserDevice[];
  suspension: AdminSuspension | null;
  /** هل يوجد تعطيل فعّال الآن (وفق توقيت قاعدة البيانات)؟ */
  suspended?: boolean;
  /** الحالة الفعّالة: active | expired | reinstated | revoked | none. */
  suspensionState?: 'active' | 'expired' | 'reinstated' | 'revoked' | 'none' | null;
  /** آخر صف تعطيل مسجّل (قد يكون منتهياً أو ملغى). */
  lastSuspension?: AdminSuspension | null;
  isDeactivated: boolean;
  /** حالة التوثيق الحقيقية من profiles.is_verified. */
  verified: boolean;
}

export interface AdminAppealThread {
  id: string;
  status: string;
  appeal_reason: string;
  notes: string | null;
  created_at: string;
  suspension_id: string;
  suspension_reason: string | null;
  suspension_end_at: string | null;
  user_id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  is_verified?: boolean;
  last_message: string | null;
  message_count: number;
}

export interface AdminAppealThreadPage {
  total: number;
  limit: number;
  offset: number;
  rows: AdminAppealThread[];
}

export interface AdminAppealMessage {
  id: string;
  body: string;
  senderRole: 'admin';
  senderUsername: string | null;
  createdAt: string;
}

export interface AdminAppealConversation {
  appeal: Pick<AdminAppeal, 'id' | 'status' | 'reason' | 'notes' | 'created_at'> & {
    createdAt: string;
  };
  user: { id: string; username: string | null; fullName: string | null; avatarUrl: string | null };
  messages: AdminAppealMessage[];
}

export interface AdminPostRecommendation {
  state: 'recommended' | 'removed';
  priority: number;
  reason: string;
  promoted_until: string | null;
  admin_username: string | null;
  admin_full_name: string | null;
  admin_is_verified?: boolean;
}

/** صف منشور في قسم المحتوى والتوصية والترويج (من `aani_admin_list_posts`). */
export interface AdminPostRow {
  id: string;
  user_id: string;
  author_username: string | null;
  author_full_name: string | null;
  author_avatar_url: string | null;
  author_is_verified?: boolean;
  content: string;
  post_type: 'text' | 'photo' | 'reel' | string;
  destination: 'feed' | 'reels' | string;
  visibility: 'public' | 'private' | string;
  media_url: string | null;
  created_at: string;
  /** التوصية الفعّالة الآن (داخل المدة)، أو null. */
  recommendation: AdminPostRecommendation | null;
}

export interface AdminPostPage {
  total: number;
  limit: number;
  offset: number;
  rows: AdminPostRow[];
}

export interface AdminPromotionRow {
  id: string;
  post_id: string;
  reason: string;
  priority: number;
  promoted_until: string | null;
  state: 'recommended' | 'removed';
  created_at: string;
  updated_at: string;
  admin_username: string | null;
  admin_full_name: string | null;
  owner_id: string | null;
  owner_username: string | null;
  owner_full_name: string | null;
  post_excerpt: string | null;
}

export interface AdminPromotionPage {
  total: number;
  limit: number;
  offset: number;
  rows: AdminPromotionRow[];
}

/** جدول المصدر الحقيقي للبلاغ — لا تُخلط المعرّفات بين الجداول. */
export type AdminReportSource = 'reports' | 'story_reports' | 'user_reports' | 'comment_reports';

/** نوع البلاغ كما يقرأه الخادم من المصدر والوجهة. */
export type AdminReportKind = 'post' | 'reel' | 'story' | 'account' | 'comment';

/** من أين جاء الهدف: مسجّل في البلاغ، أو صاحب المحتوى، أو غير متاح. */
export type AdminReportTargetSource = 'reported' | 'content_owner' | 'missing' | 'mismatch' | 'unverified';

/** القرارات الثلاثة المنفصلة (خادمياً فقط). */
export type AdminReportDecision = 'delete_content' | 'suspend_account' | 'reject';

export interface AdminReportRow {
  /** جدول المصدر (20271225000000). */
  source: AdminReportSource;
  kind: AdminReportKind;
  /** المعرّف الأصلي في جدول المصدر نفسه. */
  id: string;
  reason: string;
  details: string;
  status: string;
  created_at: string;
  resolved_at: string | null;
  resolution: string | null;
  resolution_note: string | null;
  reporter_username: string | null;
  reporter_full_name: string | null;
  reporter_avatar_url: string | null;
  reporter_is_verified?: boolean;
  target_user_id: string | null;
  target_source: AdminReportTargetSource;
  /** هل هناك هدف موثوق يمكن عرضه وربطه؟ */
  target_available: boolean;
  target_username: string | null;
  target_full_name: string | null;
  target_avatar_url: string | null;
  target_is_verified?: boolean;
  target_excerpt: string | null;
  target_content_id: string | null;
  content_available: boolean;
  /** معرّف التعليق ومعرّف منشوره (بلاغ تعليق فقط، وإلا null). */
  target_comment_id?: string | null;
  target_post_id?: string | null;
}

export interface AdminReportPage {
  state: 'pending' | 'resolved';
  total: number;
  limit: number;
  offset: number;
  rows: AdminReportRow[];
}

/** طرف في البلاغ: اسم واسم مستخدم وصورة ورابط ملف (إن وُجد). */
export interface AdminReportParty {
  id: string | null;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  available: boolean;
  href: string | null;
}

/** معاينة المحتوى المسموح بها فقط (لا تُفتح الخاص/المخفي بسبب البلاغ). */
export interface AdminReportPreview {
  available: boolean;
  type?: AdminReportKind;
  reason?: string;
  content?: string | null;
  caption?: string | null;
  media_url?: string | null;
  media_type?: string | null;
  media_count?: number;
  /** اسم المستخدم في معاينة الحساب. */
  username?: string | null;
  post_type?: string | null;
  destination?: string | null;
  visibility?: string | null;
  duration_seconds?: number | null;
  close_friends?: boolean;
  created_at?: string | null;
}

export interface AdminReportHistoryEntry {
  action: string;
  decision: AdminReportDecision | null;
  result: 'ok' | 'error';
  reason: string;
  outcome_at: string;
  admin_username: string | null;
  admin_full_name: string | null;
}

/** تفاصيل البلاغ الكاملة (قراءة مُدقَّقة خادمياً). */
export interface AdminReportDetails {
  source: AdminReportSource;
  kind: AdminReportKind;
  report: {
    id: string;
    source: AdminReportSource;
    kind: AdminReportKind;
    reason: string;
    details: string;
    status: string;
    created_at: string;
    resolved_at: string | null;
    resolution: string | null;
    resolution_note: string | null;
  };
  reporter: AdminReportParty;
  target: AdminReportParty & {
    source: AdminReportTargetSource;
    preview: AdminReportPreview | null;
  };
  content: {
    id: string | null;
    available: boolean;
    excerpt: string | null;
    preview: AdminReportPreview | null;
  };
  allowed_actions: AdminReportDecision[];
  history: AdminReportHistoryEntry[];
  /**
   * هدف التعليق (إن أتاحه الخادم لاحقاً): معرّف التعليق ومنشوره.
   * لا يُرسله الخادم اليوم لأن `comment_reports` ليست في القائمة الموحّدة.
   */
  comment?: { id: string; post_id: string | null } | null;
}

/** طرفا بلاغ رسالة (المبلّغ والمبلّغ عليه) — من الخادم فقط. */
export interface AdminMessageReportParty {
  id: string | null;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  is_verified?: boolean;
}

/** صفّ بلاغ رسالة حقيقي من public.message_reports (لا محادثات، لا نص). */
export interface AdminMessageReportRow {
  id: string;
  message_id: string | null;
  category: string;
  details: string;
  status: string;
  created_at: string;
  reporter: AdminMessageReportParty;
  reported: AdminMessageReportParty;
}

/** قائمة بلاغات الرسائل فقط؛ enabled من الخادم (لا حساب محلي). */
export interface AdminMessageReportQueuePage {
  enabled: boolean;
  total: number;
  limit: number;
  offset: number;
  rows: AdminMessageReportRow[];
}

/** رسالة داخل السياق المحدود (25 كحد أقصى) — من نفس المحادثة والطرفين. */
export interface AdminMessageReviewContextMessage {
  id: string;
  sender_id: string;
  recipient_id: string;
  content: string;
  created_at: string;
  reported: boolean;
}

export interface AdminMessageReviewContext {
  message_id: string;
  user_a: string;
  user_b: string;
  count: number;
  messages: AdminMessageReviewContextMessage[];
}

/** نتيجة فتح مراجعة مؤهلة: منحة وسياق محدود بعد تسجيل الوصول. */
export interface AdminMessageReview {
  ok: true;
  result: 'granted';
  grant_id: string;
  report_id: string;
  message_id: string;
  reporter_id: string;
  reported_user_id: string;
  expires_at: string;
  reason: string;
  context: AdminMessageReviewContext;
}

/** رفض منظّم: يُسجَّل خادمياً ولا يعيد أي محتوى. */
export interface AdminMessageReviewDenial {
  ok: false;
  result: 'denied';
  report_id: string | null;
  message_id: string | null;
  reason: string;
}

export interface AdminAuditRow {
  id: string;
  action: string;
  target_type: string;
  target_id: string | null;
  reason: string;
  result: 'ok' | 'error';
  ref_type: string | null;
  ref_id: string | null;
  sensitive: boolean;
  created_at: string;
  actor_user_id: string;
  actor_username: string | null;
  actor_full_name: string | null;
  actor_is_verified?: boolean;
  target_username: string | null;
  target_full_name: string | null;
  target_is_verified?: boolean;
}

export interface AdminAuditPage {
  filter: AdminAuditFilter;
  total: number;
  limit: number;
  offset: number;
  rows: AdminAuditRow[];
}

export type AdminAuditFilter = 'all' | 'moderation' | 'permissions' | 'promotion';

export interface AdminSystemHealth {
  database: boolean;
  actorsOnline: number;
  devicesActive: number;
  outbox: { pending?: number; processing?: number; sent?: number; failed?: number };
  lastOutboxError: string | null;
  lastAuditAt: string | null;
  checkedAt: string;
  messageReviewEnabled: false;
  finalDeleteEnabled: false;
  /** التفويض الفردي مفعّل خادمياً منذ 20280102000000. */
  delegationEnabled: boolean;
}

/**
 * صفّ حساب مسجّل في قسم الأدوار والصلاحيات (بحث خادمي في كل الحسابات).
 *
 * المصدر `auth.users` مع `left join profiles`: يظهر الحساب ولو غاب ملفه الشخصي،
 * فتبقى `username`/`fullName`/`avatarUrl` فارغة و`email` بديلاً للاسم والصورة
 * الافتراضية. `permissions` هي الصلاحيات الفعلية كما يحسبها الخادم (الافتراضية
 * + الممنوحة فعّالةً)؛ لا تُشتق في الواجهة ولا تُخترع.
 */
export interface AdminPermissionAccount {
  userId: string;
  username: string | null;
  fullName: string | null;
  avatarUrl: string | null;
  /** بريد الحساب المسجّل (بديل الاسم عند غياب صف profiles). */
  email: string | null;
  capability: 'admin' | 'financial' | 'official' | 'none';
  /** الحسابات الثلاثة المعتمدة: نطاقها ثابت ولا تُعدَّل صلاحياتها من اللوحة. */
  protected: boolean;
  permissions: string[];
  /** المصدر الوحيد للشارة: profiles.is_verified (لا تُشتق من الدور أو الصلاحية). */
  is_verified: boolean;
}

export interface AdminPermissionAccountPage {
  total: number;
  limit: number;
  offset: number;
  rows: AdminPermissionAccount[];
}

export interface AdminConsoleAccount {
  userId: string;
  username: string | null;
  fullName: string | null;
  avatarUrl: string | null;
  capability: 'admin' | 'financial' | 'official' | 'none';
  /** الصلاحيات الفعلية المحلولة خادمياً (افتراضية + مفوّضة). */
  permissions: string[];
}


/** نتيجة القرار كما يعيدها الخادم (ok=true فقط بعد تنفيذه فعلاً). */
export interface AdminReportDecisionResult {
  ok: true;
  source: AdminReportSource;
  action: AdminReportDecision;
  suspended: boolean;
}


/** بلاغ مشكلة في لوحة الإدارة — قسم مستقل عن بلاغات المنشورات والمحتوى. */
export interface AdminProblemReportReporter {
  userId: string;
  fullName: string | null;
  username: string | null;
  avatarUrl: string | null;
  isVerified?: boolean;
}

export interface AdminProblemReportRow {
  id: string;
  description: string;
  imagePath: string | null;
  status: 'new' | 'in_review' | 'resolved' | 'rejected';
  createdAt: string;
  reporter: AdminProblemReportReporter | null;
}

export interface AdminProblemReportPage {
  total: number;
  rows: AdminProblemReportRow[];
  limit: number;
  offset: number;
}

/** صف صوت في مكتبة الأصوات (من `aani_admin_list_sounds`). */
export interface AdminSoundRow {
  id: string;
  title: string;
  creator_id: string | null;
  creator_username: string | null;
  creator_full_name: string | null;
  creator_display_name?: string | null;
  source_video_url: string | null;
  preview_url: string | null;
  created_at: string;
}

export interface AdminSoundPage {
  total: number;
  limit: number;
  offset: number;
  rows: AdminSoundRow[];
}

export interface AdminSoundDeleteResult {
  ok: true;
  sound_id: string;
  deleted: boolean;
  already_deleted: boolean;
}

export interface AdminSoundRenameResult {
  ok: true;
  sound_id: string;
  title: string;
}
