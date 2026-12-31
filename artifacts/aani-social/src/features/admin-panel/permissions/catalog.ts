/**
 * كتالوج صلاحيات لوحة الإدارة — المصدر المعتمد لهذه المهمة.
 *
 * هذا الملف منطق خالص (Pure): لا Supabase، لا DOM، لا user_metadata. يحدّد
 * الأدوار والصلاحيات الدقيقة القابلة للتوسعة، ويُستخدم في الواجهة لإخفاء
 * الأقسام غير ذات الصلة فقط. كل عملية حساسة تُعاد التحقق منها خادمياً عبر
 * دوال RPC مؤمنة (security-definer) تستمد الهوية من auth.uid() حصراً.
 *
 * التوزيع المعتمد (يُفرض خادمياً من جدول aani_admin_accounts):
 *   - الحساب المالي الحصري (anilaw2000@gmail.com): صلاحيات الخزينة والأموال
 *     فقط، ممنوع من كل وظائف الإدارة المجتمعية. مرتبط بـ sandbox.founders.
 *   - الحساب الإداري الشخصي (ani.mohammed2000@gmail.com): الإدارة المجتمعية
 *     الكاملة، باستثناء الصلاحيات المالية والصلاحيات الرسمية.
 *   - الحساب الرسمي (ilawyerm.a.a@gmail.com): نطاق official مستقل — النشر
 *     والإعلانات والتنبيهات الرسمية فقط. لا يدخل لوحة الإدارة، ولا يملك
 *     إدارة مستخدمين أو تعطيلاً أو حذف محتوى أو مراجعة رسائل أو مالية.
 *   - أي حساب آخر: نطاق none — حساب عادي، لا صلاحيات إدارية ولا مالية.
 *
 * تسلسل الصلاحية: financial و admin و official نطاقات منفصلة لا تتقاطع. لا
 * دور يملك نطاقين معاً. (الحساب المالي لا يدخل لوحة الإدارة، والحساب الإداري
 * لا يرى المالية ولا يملك النشر الرسمي، والحساب الرسمي لا يدخل اللوحة.)
 */

/** نطاقا الصلاحية الوحيدان في هذه اللوحة. */
export type AdminCapability = 'financial' | 'admin';

/**
 * الأدوار المحلولة خادمياً (aani_admin_actor().capability).
 * official يظهر هنا للتوثيق فقط: لا يملك أي صلاحية في هذه اللوحة ولا يدخلها.
 */
export type AdminRole = AdminCapability | 'official' | 'none';

export type AdminPermissionKey =
  // ——— النطاق المالي (الحساب المالي الحصري فقط) ———
  | 'financial.balance.read'
  | 'financial.payments.read'
  | 'financial.transfers.write'
  | 'financial.withdrawals.manage'
  | 'financial.records.read'
  // ——— النطاق الإداري/المجتمعي (الحسابان الإداريان فقط) ———
  | 'admin.users.manage'
  | 'admin.users.suspend'
  | 'admin.users.delete'
  | 'admin.content.moderate'
  | 'admin.posts.recommend'
  | 'admin.reports.review'
  | 'admin.problem_reports.read'
  | 'admin.messages.review'
  | 'admin.roles.delegate'
  | 'admin.system.diagnostics'
  | 'admin.ads.manage'
  | 'admin.audit.read'
  | 'admin.gifts.grant'
  | 'admin.support_chats.manage'
  // ——— صلاحية ميزة الملف الشخصي (اختيارية مستقلة، لا تمنح وصولاً للوحة) ———
  | 'profile.visitors.read';

export interface AdminPermissionDefinition {
  key: AdminPermissionKey;
  label: string;
  description: string;
  /** النطاق الذي يملك هذه الصلاحية افتراضياً. */
  capability: AdminCapability;
  /** حساسة تتطلب سجلاً تدقيقياً أعلى (مثل مراجعة الرسائل). */
  sensitive?: boolean;
  /** صلاحية اختيارية: لا تُمنح افتراضياً (حتى للحساب الإداري) وتُفوَّض فردياً. */
  optIn?: boolean;
}

export const ADMIN_PERMISSIONS: ReadonlyArray<AdminPermissionDefinition> = Object.freeze([
  // النطاق المالي
  { key: 'financial.balance.read', label: 'قراءة الأرصدة', description: 'الاطلاع على أرصدة المستخدمين والخزينة.', capability: 'financial' },
  { key: 'financial.payments.read', label: 'قراءة المدفوعات', description: 'الاطلاع على المدفوعات وأعلى الحزم.', capability: 'financial' },
  { key: 'financial.transfers.write', label: 'التحويلات المالية', description: 'تنفيذ التحويلات المالية وعمليات الخزينة.', capability: 'financial' },
  { key: 'financial.withdrawals.manage', label: 'طلبات السحب', description: 'مراجعة واعتماد طلبات السحب.', capability: 'financial' },
  { key: 'financial.records.read', label: 'السجلات المالية', description: 'الاطلاع على السجلات المالية والتدقيق المالي.', capability: 'financial' },
  // النطاق الإداري
  { key: 'admin.users.manage', label: 'إدارة الحسابات والمستخدمين', description: 'عرض وإدارة الحسابات والمستخدمين.', capability: 'admin' },
  { key: 'admin.users.suspend', label: 'التعطيل والحذف والطعون', description: 'تعطيل الحسابات مؤقتاً/ دائماً ومراجعة الطعون.', capability: 'admin', sensitive: true },
  { key: 'admin.users.delete', label: 'الحذف النهائي الآمن', description: 'حذف الحسابات وفق سياسة احتفاظ آمنة.', capability: 'admin', sensitive: true },
  { key: 'admin.content.moderate', label: 'إدارة المحتوى', description: 'إدارة المنشورات والقصص والتعليقات وحذف المخالف.', capability: 'admin' },
  { key: 'admin.posts.recommend', label: 'توصية المنشورات وترويجها', description: 'توصية المنشورات وترويجها وترتيب أولويتها.', capability: 'admin' },
  { key: 'admin.reports.review', label: 'البلاغات والمراجعة القانونية', description: 'مراجعة البلاغات الرسمية وحلّها.', capability: 'admin' },
  { key: 'admin.problem_reports.read', label: 'قراءة بلاغات المشاكل', description: 'الاطلاع على بلاغات المشاكل والأعطال التي يرسلها المستخدمون وصورها.', capability: 'admin', sensitive: true },
  { key: 'admin.messages.review', label: 'مراجعة الرسائل المصرح بها', description: 'الاطلاع على الرسائل فقط بمرجع قانوني/بلاغ موثّق.', capability: 'admin', sensitive: true },
  { key: 'admin.roles.delegate', label: 'إدارة الأدوار والصلاحيات', description: 'منح/سحب صلاحيات مفوّضة مضبوطة.', capability: 'admin', sensitive: true },
  { key: 'admin.system.diagnostics', label: 'أدوات فحص النظام والإشعارات', description: 'مراقبة الإشعارات وتشخيص النظام.', capability: 'admin' },
  { key: 'admin.ads.manage', label: 'إدارة الإعلانات', description: 'تشغيل/إيقاف الإعلانات العادية وحدودها لكل موضع (لا علاقة لها بالمكافأة).', capability: 'admin' },
  { key: 'admin.audit.read', label: 'سجلات التدقيق', description: 'الاطلاع على سجل التدقيق الإداري.', capability: 'admin', sensitive: true },
  { key: 'admin.gifts.grant', label: 'منح الهدايا مجاناً', description: 'إرسال الهدايا ونقاط الشعبية دون خصم العملات أو مشاهدة إعلانات المكافآت.', capability: 'admin', optIn: true },
  { key: 'admin.support_chats.manage', label: 'إدارة محادثات الدعم', description: 'قراءة محادثات الدعم والرد عليها وتحديث حالتها وعرض مرفقاتها.', capability: 'admin', optIn: true, sensitive: true },
  // صلاحية ميزة «زوار الملف»: مستقلة، لا تُمنح افتراضياً، ولا تمنح أي صلاحية إدارية.
  { key: 'profile.visitors.read', label: 'زوار الملف', description: 'إتاحة شاشة «زوار الملف» لصاحب الحساب ليرى من زار ملفه الشخصي.', capability: 'admin', optIn: true },
] as ReadonlyArray<AdminPermissionDefinition>);

export const ADMIN_PERMISSION_BY_KEY: ReadonlyMap<AdminPermissionKey, AdminPermissionDefinition> =
  new Map(ADMIN_PERMISSIONS.map((p) => [p.key, p]));

/** الصلاحيات المالية المحظورة صراحة على الحسابات الإدارية. */
export const ADMIN_FINANCIAL_ONLY_PERMISSIONS: ReadonlySet<AdminPermissionKey> = new Set(
  ADMIN_PERMISSIONS.filter((p) => p.capability === 'financial').map((p) => p.key),
);

/** الصلاحيات المجتمعية المحظورة صراحة على الحساب المالي. */
export const ADMIN_COMMUNITY_ONLY_PERMISSIONS: ReadonlySet<AdminPermissionKey> = new Set(
  ADMIN_PERMISSIONS.filter((p) => p.capability === 'admin').map((p) => p.key),
);

/** الصلاحيات القابلة للتفويض (لا تُفوّض المالية ولا إدارة الأدوار). */
export const ADMIN_DELEGABLE_PERMISSIONS: ReadonlySet<AdminPermissionKey> = new Set(
  ADMIN_PERMISSIONS.filter(
    (p) => p.capability === 'admin' && p.key !== 'admin.roles.delegate',
  ).map((p) => p.key),
);

/** هل النطاق مالي؟ */
export function adminIsFinancialCapability(role: AdminRole): boolean {
  return role === 'financial';
}

/** هل النطاق إداري؟ */
export function adminIsAdminCapability(role: AdminRole): boolean {
  return role === 'admin';
}

/** هل النطاق رسمي (نشر فقط — خارج هذه اللوحة تماماً)؟ */
export function adminIsOfficialCapability(role: AdminRole): boolean {
  return role === 'official';
}

/** هل الدور مؤهل لدخول لوحة الإدارة (الإدارية)؟ النطاق الرسمي لا يدخلها. */
export function adminCanAccessPanel(role: AdminRole): boolean {
  return role === 'admin';
}

/** الصلاحيات الافتراضية لنطاق معيّن (قبل أي تفويض). */
export function adminDefaultPermissions(role: AdminRole): ReadonlySet<AdminPermissionKey> {
  const granted = new Set<AdminPermissionKey>();
  if (role === 'none') return granted;
  for (const def of ADMIN_PERMISSIONS) {
    if (def.capability === role && !def.optIn) granted.add(def.key);
  }
  return granted;
}

/** التحقق من أن دوراً يملك صلاحية افتراضياً (منطق خالص). */
export function adminHasPermission(role: AdminRole, key: AdminPermissionKey): boolean {
  const def = ADMIN_PERMISSION_BY_KEY.get(key);
  if (!def) return false;
  if (role === 'none') return false;
  if (def.optIn) return false;
  return def.capability === role;
}

/** هل الصلاحية مقفلة على نطاقها (لا تُمنح لدور النطاق الآخر أبداً)؟ */
export function adminIsPermissionLockedToCapability(
  role: AdminRole,
  key: AdminPermissionKey,
): boolean {
  const def = ADMIN_PERMISSION_BY_KEY.get(key);
  if (!def) return true;
  // admin.gifts.grant و profile.visitors.read و admin.support_chats.manage
  // صلاحيات اختيارية قابلة للتفويض لحساب عادي (none).
  if (
    (key === 'admin.gifts.grant' || key === 'profile.visitors.read' || key === 'admin.support_chats.manage')
    && role === 'none'
  ) return false;
  if (role === 'none') return true;
  return def.capability !== role;
}

/** هل الصلاحية قابلة للتفويض أصلاً؟ */
export function adminIsDelegable(key: AdminPermissionKey): boolean {
  return ADMIN_DELEGABLE_PERMISSIONS.has(key);
}

/** هل يجوز لمفوّض أن يمنح صلاحية (لا تفويض للمالية ولا لإدارة الأدوار)؟ */
export function adminCanDelegatePermission(
  delegatorRole: AdminRole,
  targetRole: AdminRole,
  key: AdminPermissionKey,
): { allowed: boolean; reason?: string } {
  if (delegatorRole !== 'admin') {
    return { allowed: false, reason: 'التفويض محصور في الحسابات الإدارية فقط.' };
  }
  if (!adminIsDelegable(key)) {
    return { allowed: false, reason: 'هذه الصلاحية غير قابلة للتفويض (مالية أو إدارة أدوار).' };
  }
  // admin.gifts.grant و profile.visitors.read و admin.support_chats.manage
  // قابلة للتفويض لحساب عادي (none).
  const allowsNormalTarget = key === 'admin.gifts.grant'
    || key === 'profile.visitors.read'
    || key === 'admin.support_chats.manage';
  if (targetRole !== 'admin' && !(allowsNormalTarget && targetRole === 'none')) {
    return { allowed: false, reason: 'لا يمكن منح صلاحيات إدارية لغير الحسابات الإدارية.' };
  }
  // المفوّض لا يمنح ما لا يملكه (الحد الأعلى للمفوّض).
  // استثناء: الصلاحيات الاختيارية يمكن منحها أول مرة دون امتلاكها.
  const isOptInException = key === 'admin.gifts.grant'
    || key === 'profile.visitors.read'
    || key === 'admin.support_chats.manage';
  if (!isOptInException && !adminHasPermission(delegatorRole, key)) {
    return { allowed: false, reason: 'المفوّض لا يملك هذه الصلاحية ليمنحها.' };
  }
  return { allowed: true };
}