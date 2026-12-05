/**
 * حراسات لوحة الإدارة (منطق خالص + fail-closed).
 *
 * هذه الحراسات تُستخدم في الواجهة لإخفاء الأقسام غير ذات الصلة فقط، وليست
 * بديلاً عن التحقق الخادمي. الـ actor يُحلّ خادمياً؛ عند غيابه (null) يُرفض
 * كل شيء (fail-closed) ولا يُمنح أي قسم.
 */

import type { AdminActor } from '../types';
import {
  adminCanAccessPanel,
  adminHasPermission,
  adminIsFinancialCapability,
  type AdminPermissionKey,
  type AdminRole,
} from '../permissions/catalog';

/**
 * هل يُسمح للشخص بدخول لوحة الإدارة المجتمعية؟
 *
 * الحساب الإداري المعتمد يدخلها، وكذلك الحساب المسجّل الذي مُنح صلاحية إدارية
 * فعّالة واحدة على الأقل (`panelAccess` من الخادم). المالي والرسمي لا يدخلانها
 * أبداً (الخادم يعيد panelAccess=false لهما)، ولا تُشتق صلاحية من الواجهة.
 */
export function canAccessAdminPanel(actor: AdminActor | null): boolean {
  if (!actor || !actor.authenticated) return false;
  // النطاقان المالي والرسمي لا يدخلان اللوحة أبداً، ولو أرسل الخادم غير ذلك.
  if (actor.capability === 'financial' || actor.capability === 'official') return false;
  if (adminCanAccessPanel(actor.capability)) return true;
  return actor.panelAccess === true;
}

/** هل يُسمح للشخص بالدخول إلى القسم المالي؟ (الحساب المالي فقط). */
export function canAccessFinancialPanel(actor: AdminActor | null): boolean {
  if (!actor || !actor.authenticated) return false;
  return adminIsFinancialCapability(actor.capability);
}

/**
 * هل يملك الـ actor صلاحية فعلية؟
 * يعتمد على الصلاحيات التي حلّها الخادم (الافتراضية + المفوّضة)، لا على الدور
 * وحده. fail-closed عند غياب الـ actor.
 */
export function actorHasPermission(actor: AdminActor | null, key: AdminPermissionKey): boolean {
  if (!actor || !actor.authenticated) return false;
  if (actor.permissions.includes(key)) return true;
  // احتياط: إن لم تُحلّ قائمة الصلاحيات، نتحقق من النطاق الافتراضي.
  return adminHasPermission(actor.capability as AdminRole, key);
}

/** هل الدور المالي (لا يدخل المجتمع)؟ */
export function isFinancialOnly(actor: AdminActor | null): boolean {
  return canAccessFinancialPanel(actor) && !canAccessAdminPanel(actor);
}

/** هل الدور إداري (لا يرى المالي)؟ */
export function isAdminOnly(actor: AdminActor | null): boolean {
  return canAccessAdminPanel(actor) && !canAccessFinancialPanel(actor);
}