/**
 * التصدير العام لوحدة لوحة الإدارة.
 *
 * وحدة مستقلة تبني على RBAC القائم (core-accounts) دون إعادة إنشائه، وتضيف
 * طبقة دقيقة قابلة للتوسعة + لوحة إدارة مجتمعية + خدمات خادمية آمنة.
 */

export { default as AdminPanel } from './components/AdminPanel';
export { default as SuspensionScreen } from './components/SuspensionScreen';
export { useAdminPanel, type UseAdminPanelResult } from './hooks/useAdminPanel';
export { useMySuspension, type UseMySuspensionResult } from './hooks/useMySuspension';
export {
  canAccessAdminPanel,
  canAccessFinancialPanel,
  actorHasPermission,
  isFinancialOnly,
  isAdminOnly,
} from './services/guards';
export {
  ADMIN_PERMISSIONS,
  ADMIN_PERMISSION_BY_KEY,
  ADMIN_FINANCIAL_ONLY_PERMISSIONS,
  ADMIN_COMMUNITY_ONLY_PERMISSIONS,
  ADMIN_DELEGABLE_PERMISSIONS,
  adminCanAccessPanel,
  adminHasPermission,
  adminDefaultPermissions,
  adminIsDelegable,
  adminCanDelegatePermission,
  adminIsPermissionLockedToCapability,
  type AdminCapability,
  type AdminPermissionKey,
  type AdminRole,
  type AdminPermissionDefinition,
} from './permissions/catalog';
export type {
  AdminActor,
  AdminRpcResult,
  AdminSuspension,
  AdminAppeal,
  AdminAuditEntry,
  AdminMessageReviewGrant,
  AdminPostRecommendation,
} from './types';
export {
  setAdminPanelSupabaseClient,
  getAdminPanelSupabaseClient,
} from './services/client';
export * as adminRpc from './services/rpc';