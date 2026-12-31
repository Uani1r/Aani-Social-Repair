/**
 * دوال تنسيق وعرض خالصة (بلا React وبلا Supabase) للوحة الإدارة.
 *
 * كل ما هنا تحويل للعرض فقط: لا تُشتق صلاحية، ولا يُخترع حقل، ولا يُدّعى
 * نجاح. القيم الغائبة تُعرض «غير متاح» بدل رقم أو تاريخ مخترع.
 */

import type { AdminPermissionKey } from '../types';

/** حجم الصفحة الواحدة في كل قوائم اللوحة (الخادم يحدّها 1..50). */
export const CONSOLE_PAGE_SIZE = 20;

/** إزاحة الخادم لصفحة تبدأ من 1. */
export function pageOffset(page: number): number {
  const safe = Math.max(1, Math.floor(Number.isFinite(page) ? page : 1));
  return (safe - 1) * CONSOLE_PAGE_SIZE;
}

/** عدد الصفحات لعدد صفوف إجمالي. */
export function pageCount(total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 1;
  return Math.max(1, Math.ceil(total / CONSOLE_PAGE_SIZE));
}

const MISSING = 'غير متاح';

/** تاريخ ووقت بالعربية، أو «غير متاح» عند غياب القيمة. */
export function formatAdminDate(value: string | null | undefined): string {
  if (!value) return MISSING;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return MISSING;
  return new Intl.DateTimeFormat('ar', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** تاريخ ووقت بالثانية (سجلات التدقيق). */
export function formatAdminDateTimeSeconds(value: string | null | undefined): string {
  if (!value) return MISSING;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return MISSING;
  return new Intl.DateTimeFormat('ar', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

/** مدة تعطيل مقروءة من حقل end_at (null = دائم). */
export function describeSuspensionEnd(endAt: string | null | undefined): string {
  if (!endAt) return 'دائم';
  return `مؤقت حتى ${formatAdminDate(endAt)}`;
}

/** فلاتر سجل التدقيق الأربعة كما في المرجع. */
export const AUDIT_FILTERS: ReadonlyArray<{ id: 'all' | 'moderation' | 'permissions' | 'promotion'; label: string }> =
  Object.freeze([
    { id: 'all', label: 'الكل' },
    { id: 'moderation', label: 'الحظر والتعطيل' },
    { id: 'permissions', label: 'الصلاحيات' },
    { id: 'promotion', label: 'الترويج' },
  ] as const);

/** لماذا لا يوجد شارة توثيق للحساب. */
export const VERIFICATION_UNAVAILABLE_REASON =
  'لا يوجد عمود توثيق في مخطط قاعدة البيانات، فلا تُعرض شارة توثيق غير حقيقية.';

/** لماذا لا يُعرض بلد الحساب. */
export const COUNTRY_UNAVAILABLE_REASON = 'لا يوجد حقل دولة في مخطط الملفات.';

/** لماذا لا تُعرض عناوين IP. */
export const IP_UNAVAILABLE_REASON = 'لا يُجمع عنوان IP ولا بصمة جهاز من المتصفح، ولا يوجد جدول سجلات اتصال.';

/** لماذا الحذف النهائي معطّل. */
export const FINAL_DELETE_DISABLED_REASON =
  'الحذف النهائي معطّل: لا توجد سياسة احتفاظ/حذف معتمدة من الخادم. لا يُحذف أي حساب أو بياناته من الواجهة.';

/** حدود التفويض الفردي كما يفرضها الخادم. */
export const DELEGATION_RULES_REASON =
  'المنح والسحب الفرديان مفعّلان خادمياً: تُمنح صلاحيات المجتمع وحدها، ولا تُمنح المالية ولا الرسمية ولا إدارة الأدوار، ولا تُمس الحسابات المعتمدة الثلاثة، وكل تغيير يُكتب في سجل التدقيق.';

/** حدود مراجعة الرسائل: بلاغ رسالة حقيقي فقط، وسياق 25 رسالة كحد أقصى. */
export const MESSAGE_REVIEW_DISABLED_REASON =
  'مراجعة الرسائل مقيّدة ببلاغ رسالة حقيقي: لا قائمة محادثات ولا بحث يفتح رسائل، ولا فتح بلا بلاغ مؤهل، ولا فتح بطعن وحده. كل فتح يكتب سبباً ويُسجَّل قبل عرض المحتوى، والسياق 25 رسالة كحد أقصى.';

/** مسمّى نطاق الحساب. */
export function capabilityLabel(capability: string | null | undefined): string {
  switch (capability) {
    case 'admin':
      return 'حساب إداري';
    case 'financial':
      return 'حساب مالي';
    case 'official':
      return 'حساب رسمي';
    case 'none':
    default:
      return 'حساب عادي';
  }
}

/** مسمّى حالة الطعن. */
export function appealStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'new':
      return 'طعن جديد';
    case 'under_review':
      return 'قيد المراجعة';
    case 'accepted':
      return 'مقبول — ألغي الحظر';
    case 'rejected':
      return 'مرفوض';
    default:
      return 'غير محدد';
  }
}

/** مسمّى حالة الترويج. */
export function promotionStateLabel(state: string | null | undefined): string {
  switch (state) {
    case 'recommended':
      return 'نشط';
    case 'removed':
      return 'ملغى';
    default:
      return 'غير محدد';
  }
}

/** وصف نافذة الترويج: نشط حتى / منتهٍ / ملغى. */
export function describePromotionWindow(
  state: string | null | undefined,
  promotedUntil: string | null | undefined,
  now: number = Date.now(),
): string {
  if (state === 'removed') return 'ملغى';
  if (!promotedUntil) return 'بلا نهاية محددة';
  const until = new Date(promotedUntil);
  if (Number.isNaN(until.getTime())) return MISSING;
  if (until.getTime() <= now) return 'منتهٍ';
  return `نشط حتى ${formatAdminDate(promotedUntil)}`;
}

/** مسمّى نوع البلاغ (منشور/ريل/قصة/حساب/تعليق). */
export function reportKindLabel(kind: string | null | undefined): string {
  switch (kind) {
    case 'story':
      return 'قصة';
    case 'reel':
      return 'ريل';
    case 'account':
      return 'حساب';
    case 'comment':
      return 'تعليق';
    default:
      return 'منشور';
  }
}

/** مسمّى جدول المصدر الحقيقي للبلاغ. */
export function reportSourceLabel(source: string | null | undefined): string {
  switch (source) {
    case 'story_reports':
      return 'بلاغ قصة';
    case 'user_reports':
      return 'بلاغ حساب';
    case 'comment_reports':
      return 'بلاغ تعليق';
    case 'reports':
      return 'بلاغ منشور';
    default:
      return 'مصدر غير محدد';
  }
}

/** مسمّى القرارات الثلاثة. */
export function reportDecisionLabel(decision: string | null | undefined): string {
  switch (decision) {
    case 'delete_content':
      return 'حذف المحتوى الهدف';
    case 'suspend_account':
      return 'تعطيل الحساب الهدف';
    case 'reject':
      return 'رفض البلاغ';
    default:
      return decision ? String(decision) : 'غير محدد';
  }
}

/** لماذا لا يوجد هدف موثوق لعرضه أو ربطه. */
export function reportTargetUnavailableReason(source: string | null | undefined): string {
  if (source === 'mismatch') return 'هدف البلاغ يخالف صاحب المحتوى؛ لا يُخمَّن حساب بديل.';
  if (source === 'unverified') {
    return 'المنشور المرتبط غير موجود؛ لا يمكن التحقق من ملكية الهدف، فلا يُعرض حساب ولا يُعطّل.';
  }
  return 'لا علاقة موثوقة تربط البلاغ بحساب هدف؛ البيانات غير متاحة.';
}

/** مسمّى حالة البلاغ. */
export function reportStateLabel(status: string | null | undefined): string {
  switch (status) {
    case 'pending':
      return 'قيد المراجعة';
    case 'resolved':
      return 'تم الحسم';
    case 'rejected':
      return 'مرفوض';
    default:
      return status ? String(status) : 'غير محدد';
  }
}

/** مسمّى نتيجة سجل التدقيق. */
export function auditResultLabel(result: string | null | undefined): string {
  return result === 'ok' ? 'منفّذ' : 'مرفوض';
}

/** مفاتيح الأفعال المعروفة في سجل التدقيق → مسمّى عربي. */
const AUDIT_ACTION_LABELS: ReadonlyMap<string, string> = new Map<string, string>([
  ['view_user_details', 'عرض بيانات مستخدم'],
  ['suspend_user', 'تعطيل حساب'],
  ['reinstate_user', 'إعادة تفعيل حساب'],
  ['delete_user_blocked', 'حذف نهائي مرفوض'],
  ['submit_appeal', 'تقديم طعن'],
  ['read_appeal_thread', 'فتح محادثة طعن'],
  ['reply_appeal', 'رد على طعن'],
  ['review_appeal', 'حسم طعن'],
  ['recommend_post', 'ترويج منشور'],
  ['unrecommend_post', 'إلغاء ترويج منشور'],
  ['resolve_report', 'حسم بلاغ'],
  ['decide_report', 'قرار بلاغ'],
  ['view_report_details', 'عرض تفاصيل بلاغ'],
  ['message_review_open_blocked', 'طلب مراجعة رسائل مرفوض'],
  ['message_review_open', 'فتح مراجعة بلاغ رسالة'],
  ['message_review_fetch', 'جلب سياق بلاغ رسالة'],
  ['message_review_close', 'إغلاق مراجعة رسائل'],
  ['grant_permission_blocked', 'منح صلاحية مرفوض'],
  ['revoke_permission_blocked', 'سحب صلاحية مرفوض'],
  ['grant_permission', 'منح صلاحية'],
  ['revoke_permission', 'سحب صلاحية'],
  ['grant_cinematic_entry', 'منح الأنيميشن'],
  ['revoke_cinematic_entry', 'سحب الأنيميشن'],
]);

/** مسمّى الفعل كما يُسجَّل في السجل؛ الفعل غير المعروف يبقى كما هو. */
export function adminActionLabel(action: string | null | undefined): string {
  if (!action) return 'غير محدد';
  return AUDIT_ACTION_LABELS.get(action) ?? action;
}

/** مسمّى نوع الهدف في السجل. */
export function auditTargetTypeLabel(targetType: string | null | undefined): string {
  switch (targetType) {
    case 'user':
      return 'حساب';
    case 'profile':
      return 'ملف شخصي';
    case 'appeal':
      return 'طعن';
    case 'suspension':
      return 'تعطيل';
    case 'post':
      return 'منشور';
    case 'message':
      return 'رسالة';
    case 'post_report':
      return 'بلاغ منشور';
    case 'story_report':
      return 'بلاغ قصة';
    case 'account_report':
      return 'بلاغ حساب';
    default:
      return targetType ? String(targetType) : 'غير محدد';
  }
}

/** اسم عرض الشخص، مع الرجوع إلى اسم المستخدم ثم «بدون اسم». */
export function displayName(fullName: string | null | undefined, username: string | null | undefined): string {
  const name = (fullName ?? '').trim();
  if (name) return name;
  const handle = (username ?? '').trim();
  if (handle) return `@${handle}`;
  return 'بدون اسم';
}

/** اسم مستخدم للعرض، أو «بدون اسم مستخدم». */
export function displayUsername(username: string | null | undefined): string {
  const handle = (username ?? '').trim();
  return handle ? `@${handle}` : 'بدون اسم مستخدم';
}

/**
 * اسم حساب مسجّل في قسم الأدوار: الاسم الكامل ثم اسم المستخدم، وإن غاب صف
 * profiles (الحساب مسجّل فقط) فالبريد بديلاً لا يُخترع منه اسم. الصورة عند
 * غيابها هي الصورة الافتراضية في `ConsoleAvatar`.
 */
export function displayAccountName(
  fullName: string | null | undefined,
  username: string | null | undefined,
  email: string | null | undefined,
): string {
  const name = displayName(fullName, username);
  if (name !== 'بدون اسم') return name;
  const mail = (email ?? '').trim();
  return mail ? mail : 'حساب مسجّل بلا ملف شخصي';
}

/** مجموعة صلاحيات واحدة في قسم الأدوار والصلاحيات. */
export interface ConsolePermissionGroup {
  /**
   * نفس ترتيب المجموعات الثماني في المرجع، ثم قسم إدارة الأدوار وقسم الخزينة
   * لأداء الفصل. لا مفاتيح جديدة.
   */
  id:
    | 'accounts'
    | 'moderation'
    | 'content'
    | 'promotion'
    | 'reports'
    | 'messages'
    | 'audit'
    | 'diagnostics'
    | 'delegation'
    | 'treasury'
    | 'gifts'
    /** صلاحية ميزة الملف الشخصي (زوار الملف) — مستقلة عن الصلاحيات الإدارية. */
    | 'profile-visitors'
    /** صلاحية إدارة محادثات الدعم (اختيارية، لا تُمنح افتراضياً). */
    | 'support-chats'
    /** استحقاق مستقل (ليس مفتاح صلاحية): حركة الدخول السينمائية للملف الشخصي. */
    | 'cinematic-entry';
  label: string;
  description: string;
  /** مفاتيح الكتالوج الحقيقية التي تمثّلها هذه المجموعة. */
  permissions: ReadonlyArray<AdminPermissionKey>;
  /**
   * هل تُمنح صلاحيات هذا القسم من اللوحة؟ `false` لقسم الخزينة: يُعرض للتوضيح
   * (كل أقسام النظام) ولا تُمنح صلاحياته أبداً — الخادم يرفضها.
   */
  delegable?: boolean;
}

/**
 * المجموعات الثماني في شاشة الأدوار — كل مجموعة تُخطَّط إلى مفاتيح
 * `permissions/catalog.ts` الحقيقية، ولا تُنشأ مفاتيح جديدة.
 */
export const ROLE_PERMISSION_GROUPS: ReadonlyArray<ConsolePermissionGroup> = Object.freeze([
  {
    id: 'accounts',
    label: 'الحسابات والمستخدمون',
    description: 'عرض الحسابات وبياناتها المسموحة.',
    permissions: ['admin.users.manage'],
  },
  {
    id: 'moderation',
    label: 'التعطيل والطعون',
    description: 'تعطيل الحسابات وإعادة تفعيلها وحسم الطعون.',
    permissions: ['admin.users.suspend', 'admin.users.delete'],
  },
  {
    id: 'content',
    label: 'إدارة المحتوى',
    description: 'إشراف المحتوى المخالف.',
    permissions: ['admin.content.moderate'],
  },
  {
    id: 'promotion',
    label: 'التوصية والترويج',
    description: 'توصية المنشورات وترويجها بمدة محددة.',
    permissions: ['admin.posts.recommend'],
  },
  {
    id: 'reports',
    label: 'مراجعة البلاغات',
    description: 'مراجعة البلاغات وحسمها.',
    permissions: ['admin.reports.review'],
  },
  {
    id: 'problem-reports',
    label: 'بلاغات المشاكل',
    description: 'الاطلاع على بلاغات المشاكل والأعطال التي يرسلها المستخدمون وصورها.',
    permissions: ['admin.problem_reports.read'],
  },
  {
    id: 'messages',
    label: 'مراجعة الرسائل',
    description: 'مراجعة بلاغات الرسائل: بلاغ حقيقي وسبب مسجّل وسياق 25 رسالة فقط.',
    permissions: ['admin.messages.review'],
  },
  {
    id: 'audit',
    label: 'سجلات التدقيق',
    description: 'قراءة سجل التدقيق الإداري.',
    permissions: ['admin.audit.read'],
  },
  {
    id: 'diagnostics',
    label: 'فحص النظام والإشعارات',
    description: 'مراقبة الإشعارات وتشخيص النظام، وتشغيل الإعلانات العادية وحدود إدارتها.',
    permissions: ['admin.system.diagnostics', 'admin.ads.manage'],
  },
] as ReadonlyArray<ConsolePermissionGroup>);

/** هل كل صلاحيات المجموعة ممنوحة للحساب؟ */
export function groupEnabled(group: ConsolePermissionGroup, granted: ReadonlyArray<string>): boolean {
  return group.permissions.every((permission) => granted.includes(permission));
}

/** عدد صلاحيات المجموعة الممنوحة فعلاً (لعرض الحالة الجزئية). */
export function groupGrantedCount(
  group: ConsolePermissionGroup,
  granted: ReadonlyArray<string>,
): number {
  return group.permissions.filter((permission) => granted.includes(permission)).length;
}

/**
 * كل أقسام الصلاحيات في النظام — قائمة القائمة الثلاثية النقاط في قسم الأدوار:
 * الثمانية المجتمعية (من الكتالوج نفسه) + إدارة الأدوار (المفتاح الوحيد الذي لا
 * تغطيه المجموعات الثماني، ولا يُفوَّض) + قسم الخزينة المالية المحمي. يُعرض
 * الكل للتوضيح، ولا يُمنح منه إلا ما يقبله الخادم. لا كتالوج موازٍ.
 */
export const PERMISSION_SECTIONS: ReadonlyArray<ConsolePermissionGroup> = Object.freeze([
  ...ROLE_PERMISSION_GROUPS,
  {
    id: 'delegation',
    label: 'إدارة الأدوار والصلاحيات',
    description:
      'منح الصلاحيات الفردية وسحبها على الحسابات المسجّلة؛ محصورة في الحساب الإداري المعتمد ولا تُمنح لغيره.',
    permissions: ['admin.roles.delegate'],
    delegable: false,
  },
  {
    id: 'treasury',
    label: 'الخزينة والمالية',
    description:
      'صلاحيات مالية محصورة في الحساب المالي المعتمد؛ تُعرض كاملة في القائمة ولا تُمنح من اللوحة.',
    permissions: [
      'financial.balance.read',
      'financial.payments.read',
      'financial.transfers.write',
      'financial.withdrawals.manage',
      'financial.records.read',
    ],
    delegable: false,
  },
  {
    id: 'gifts',
    label: 'منح الهدايا',
    description: 'السماح للحساب بإرسال الهدايا مجاناً دون خصم العملات أو مشاهدة الإعلانات.',
    permissions: ['admin.gifts.grant'],
    delegable: true,
  },
  {
    id: 'profile-visitors',
    label: 'زوار الملف',
    description: 'إتاحة شاشة «زوار الملف» لصاحب الحساب ليرى من زار ملفه الشخصي. مستقلة ولا تمنح أي صلاحية إدارية أو وصولاً للوحة.',
    permissions: ['profile.visitors.read'],
    delegable: true,
  },
  {
    id: 'support-chats',
    label: 'محادثات الدعم',
    description: 'قراءة محادثات الدعم والرد عليها وتحديث حالتها وعرض مرفقاتها. اختيارية ولا تُمنح افتراضياً.',
    permissions: ['admin.support_chats.manage'],
    delegable: true,
  },
] as ReadonlyArray<ConsolePermissionGroup>);

/**
 * خيار «منح الأنيميشن» — يُعرض تحت «منح الهدايا» مباشرة في قسم الأدوار
 * والصلاحيات. استحقاق مستقل تماماً عن صلاحيات admin.*: جدول مستقل ودوال RPC
 * مستقلة، ولا يُنشئ أي مفتاح صلاحية جديدة (permissions فارغة)، فلا يمنح
 * المستفيد صلاحية إدارية ولا يُخلط بها.
 */
export const CINEMATIC_ENTRY_SECTION: ConsolePermissionGroup = Object.freeze({
  id: 'cinematic-entry',
  label: 'منح الأنيميشن',
  description:
    'تشغيل حركة الدخول السينمائية في الملف الشخصي لهذا الحساب أو سحبها منه. استحقاق مستقل لا يمنح أي صلاحية إدارية.',
  permissions: [],
  delegable: true,
});

/** هل يمكن منح صلاحيات هذا القسم من اللوحة (الخزينة لا تُمنح)؟ */
export function sectionDelegable(section: ConsolePermissionGroup): boolean {
  return section.delegable !== false;
}

/** هل توجد أي صلاحية من المجموعة ممنوحة (لتمييز الحالة الجزئية)؟ */
export function groupPartiallyEnabled(
  group: ConsolePermissionGroup,
  granted: ReadonlyArray<string>,
): boolean {
  const enabled = group.permissions.filter((permission) => granted.includes(permission)).length;
  return enabled > 0 && enabled < group.permissions.length;
}
