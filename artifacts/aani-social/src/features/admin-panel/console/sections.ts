/**
 * ترتيب أقسام لوحة الإدارة الخمسة عشر (مصدر واحد للترتيب والتسميات).
 *
 * الترتيب (1..15): الحسابات والمستخدمون، الطعن، المحتوى والتوصية والترويج،
 * البلاغات، مراجعة الرسائل، الأدوار والصلاحيات، سجلات التدقيق، فحص النظام
 * والإشعارات، بلاغات المشاكل، إدارة الإعلانات، إرسال إشعار، مكتبة الأصوات،
 * الرقم التأسيسي، اليوزرات (الأسماء المميزة الـ36 وحجزها ومنحها)، ثم إخفاء
 * المتابعين.
 */

import type { AdminPermissionKey } from '../types';

export type ConsoleSectionId =
  | 'accounts'
  | 'appeals'
  | 'content'
  | 'reports'
  | 'messages'
  | 'roles'
  | 'audit'
  | 'diagnostics'
  | 'problem-reports'
  | 'ads'
  | 'broadcast'
  | 'sounds'
  | 'founder-numbers'
  | 'usernames'
  | 'hide-follow-lists'
  | 'support-chats'
  | 'hidden-accounts';

export interface ConsoleSectionDef {
  id: ConsoleSectionId;
  /** الموضع 1..14 — الترتيب الحرفي في القائمة العمودية. */
  order: number;
  label: string;
  /** الصلاحية الحقيقية التي تُشتق منها حماية القسم خادمياً. */
  permission: AdminPermissionKey;
}

export const CONSOLE_SECTIONS: ReadonlyArray<ConsoleSectionDef> = Object.freeze([
  { id: 'accounts', order: 1, label: 'الحسابات والمستخدمون', permission: 'admin.users.manage' },
  { id: 'appeals', order: 2, label: 'الطعن', permission: 'admin.users.suspend' },
  { id: 'content', order: 3, label: 'المحتوى والتوصية والترويج', permission: 'admin.content.moderate' },
  { id: 'reports', order: 4, label: 'البلاغات', permission: 'admin.reports.review' },
  { id: 'messages', order: 5, label: 'مراجعة الرسائل', permission: 'admin.messages.review' },
  { id: 'roles', order: 6, label: 'الأدوار والصلاحيات', permission: 'admin.roles.delegate' },
  { id: 'audit', order: 7, label: 'سجلات التدقيق', permission: 'admin.audit.read' },
  { id: 'diagnostics', order: 8, label: 'فحص النظام والإشعارات', permission: 'admin.system.diagnostics' },
  { id: 'problem-reports', order: 9, label: 'بلاغات المشاكل', permission: 'admin.problem_reports.read' },
  { id: 'ads', order: 10, label: 'إدارة الإعلانات', permission: 'admin.ads.manage' },
  { id: 'broadcast', order: 11, label: 'إرسال إشعار', permission: 'admin.system.diagnostics' },
  { id: 'sounds', order: 12, label: 'مكتبة الأصوات', permission: 'admin.content.moderate' },
  { id: 'founder-numbers', order: 13, label: 'الرقم التأسيسي', permission: 'admin.system.diagnostics' },
  { id: 'usernames', order: 14, label: 'اليوزرات', permission: 'admin.users.manage' },
  { id: 'hide-follow-lists', order: 15, label: 'إخفاء المتابعين', permission: 'admin.users.manage' },
  { id: 'support-chats', order: 16, label: 'طلبات الدعم', permission: 'admin.support_chats.manage' },
  { id: 'hidden-accounts', order: 17, label: 'إخفاء الحسابات', permission: 'admin.users.manage' },
]);

export const CONSOLE_SECTION_BY_ID: ReadonlyMap<ConsoleSectionId, ConsoleSectionDef> = new Map(
  CONSOLE_SECTIONS.map((section) => [section.id, section]),
);
