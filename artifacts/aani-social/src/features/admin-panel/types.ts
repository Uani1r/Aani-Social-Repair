/**
 * أنواع لوحة الإدارة.
 *
 * ملاحظات أمنية: الدور والصلاحيات تُحلّ خادمياً من auth.uid() عبر دوال RPC
 * مؤمنة. لا تُستمد أي صلاحية من user_metadata أو من بيانات يرسلها المتصفح.
 */

import type { AdminCapability, AdminPermissionKey, AdminRole } from './permissions/catalog';

export type { AdminCapability, AdminPermissionKey, AdminRole };

/** هيكل الدور المُحلّل خادمياً (aani_admin_actor()). */
export interface AdminActor {
  /** id المستخدم من auth.uid() — لا يُعدّل من العميل. */
  userId: string;
  /** النطاق: financial | admin | official | none (official لا يدخل اللوحة). */
  capability: AdminRole;
  /** الصلاحيات الفعلية (الافتراضية + المفوّضة غير المنتهية). */
  permissions: AdminPermissionKey[];
  /** هل الجلسة صالحة ومصادقة؟ */
  authenticated: boolean;
  /**
   * هل يدخل لوحة الإدارة خادمياً؟ حساب إداري معتمد، أو حساب مسجّل مُنح
   * صلاحية إدارية واحدة على الأقل (من 20280102000000). لا يُشتق في الواجهة.
   */
  panelAccess?: boolean;
}

/** نتيجة استدعاء RPC إداري موحّدة (fail-closed). */
export type AdminRpcResult<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string };

export type SuspensionState = 'active' | 'reinstated' | 'revoked';

export interface AdminSuspension {
  id: string;
  user_id: string;
  state: SuspensionState;
  start_at: string;
  /** null = تعطيل دائم. */
  end_at: string | null;
  reason: string;
  admin_id: string;
  /** اسم مستخدم المسؤول (للعرض الآمن؛ لا بريد). */
  admin_username?: string | null;
  /**
   * الحالة الفعّالة وفق توقيت قاعدة البيانات: 'active' الآن، أو 'expired' إذا
   * انتهت المدة قبل أن يُغيّر أحد `state`. مصدرها aani_admin_effective_suspension_state.
   */
  effective_state?: 'active' | 'expired' | 'reinstated' | 'revoked' | 'none' | null;
  created_at: string;
  updated_at: string;
}

export type AppealStatus = 'new' | 'under_review' | 'accepted' | 'rejected';

/** مرفق طعن واحد في bucket خاص (لا رابط عام). */
export interface AdminAppealAttachment {
  bucket?: string | null;
  path: string;
  mime?: string | null;
  size?: number | null;
  uploaded_by?: string | null;
}

export interface AdminAppeal {
  id: string;
  suspension_id: string;
  user_id: string;
  status: AppealStatus;
  reason: string;
  notes: string | null;
  /** مرفقات الطعن (صورة واحدة) — المسارات في bucket خاص. */
  attachments?: AdminAppealAttachment[] | null;
  reviewer_id: string | null;
  review_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminAuditEntry {
  id: string;
  actor_user_id: string;
  action: string;
  target_type: string;
  target_id: string | null;
  reason: string;
  result: 'ok' | 'error';
  ref_type: string | null;
  ref_id: string | null;
  sensitive: boolean;
  created_at: string;
}

export type MessageReviewAccessResult = 'granted' | 'denied';

export interface AdminMessageReviewGrant {
  id: string;
  admin_id: string;
  conversation_id: string;
  message_ref: string | null;
  legal_ref: string;
  reason: string;
  granted_at: string;
  expires_at: string;
  revoked_at: string | null;
}

export interface AdminPostRecommendation {
  id: string;
  post_id: string;
  admin_id: string;
  reason: string;
  priority: number;
  promoted_until: string | null;
  state: 'recommended' | 'removed';
  created_at: string;
  updated_at: string;
}

/** رسالة ضمن منحة مراجعة نشطة (المحتوى لا يُسجَّل في أي سجل). */
export interface AdminMessageReviewMessage {
  id: string;
  sender_id: string;
  recipient_id: string;
  content: string;
  created_at: string;
}

/** حالة تعطيل المستخدم الحالي + طعنه. */
export interface AdminMySuspension {
  suspended: boolean;
  suspension: AdminSuspension | null;
  appeal: AdminAppeal | null;
  /** هل يمكنه تقديم طعن الآن (لا طلب مفتوح)؟ يُحسم خادمياً. */
  canAppeal?: boolean;
}