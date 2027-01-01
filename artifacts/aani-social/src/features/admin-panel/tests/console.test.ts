/**
 * اختبارات لوحة الإدارة الجديدة (منطق خالص + خدمات RPC بعميل محقون).
 *
 * لا React ولا Supabase حقيقي: تُحقن عميلة وهمية كما في rpc.test.ts. ما يُختبر:
 * ترتيب الأقسام الثمانية ومسمّياتها، الهوية اللونية (أبيض/أسود فقط)، دوال
 * التنسيق، مجموعات الصلاحيات الثماني مقابل الكتالوج الحقيقي، وصياغة استدعاءات
 * الخادم وfail-closed.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';
import { setAdminPanelSupabaseClient } from '../services/client';
import {
  CONSOLE_ADMIN_ACCOUNTS_RPC,
  CONSOLE_APPEAL_MESSAGES_RPC,
  CONSOLE_APPEAL_REPLY_RPC,
  CONSOLE_APPEAL_THREADS_RPC,
  CONSOLE_AUDIT_PAGE_RPC,
  CONSOLE_AUDIT_RESET_RPC,
  CONSOLE_COUNTS_RPC,
  CONSOLE_DECIDE_REPORT_RPC,
  CONSOLE_LIST_REPORTS_RPC,
  CONSOLE_LIST_USERS_RPC,
  CONSOLE_MESSAGE_REVIEW_ATTEMPT_RPC,
  CONSOLE_PROMOTION_LOG_RPC,
  CONSOLE_REPORT_DETAILS_RPC,
  CONSOLE_REVIEW_QUEUE_RPC,
  CONSOLE_SYSTEM_HEALTH_RPC,
  CONSOLE_HIDE_FOLLOW_LISTS_RPC,
  CONSOLE_UNHIDE_FOLLOW_LISTS_RPC,
  CONSOLE_FOLLOW_LIST_HIDDEN_STATUS_RPC,
  CONSOLE_SEARCH_FOLLOW_LIST_ACCOUNTS_RPC,
  consoleHideFollowLists,
  consoleUnhideFollowLists,
  consoleFollowListHiddenStatus,
  consoleSearchFollowListAccounts,
  consoleAdminAccounts,
  consoleAppealReply,
  consoleAuditPage,
  consoleResetAudit,
  consoleCounts,
  consoleDecideReport,
  consoleListReports,
  consoleListUsers,
  consoleMessageReviewAttempt,
  consolePromotionLog,
  consoleReportDetails,
  consoleReviewQueue,
  consoleSystemHealth,
  consoleUserDetails,
} from '../services/console';
import {
  ADMIN_EXIT_PATH,
  ADMIN_PANEL_PATH,
  adminBackAction,
  adminSectionHistoryState,
  hasAdminSectionHistoryState,
  isAdminPanelPath,
} from '../console/navigation';
import {
  ACCOUNT_MENU_ENTRIES,
  ACCOUNT_MENU_ORDER,
  accountMenuLabel,
  disabledAccountMenuEntries,
} from '../console/menu';
import {
  CONSOLE_SECTIONS,
  CONSOLE_SECTION_BY_ID,
  type ConsoleSectionId,
} from '../console/sections';
import {
  CONSOLE_COLORS,
  CONSOLE_FONT,
  CONSOLE_MOTION,
  CONSOLE_RADII,
  isConsoleColor,
} from '../console/theme';
import {
  AUDIT_FILTERS,
  CONSOLE_PAGE_SIZE,
  COUNTRY_UNAVAILABLE_REASON,
  ROLE_PERMISSION_GROUPS,
  adminActionLabel,
  appealStatusLabel,
  auditResultLabel,
  auditTargetTypeLabel,
  capabilityLabel,
  describePromotionWindow,
  describeSuspensionEnd,
  displayName,
  displayUsername,
  formatAdminDate,
  groupEnabled,
  groupPartiallyEnabled,
  pageCount,
  pageOffset,
  promotionStateLabel,
  reportDecisionLabel,
  reportKindLabel,
  reportSourceLabel,
  reportStateLabel,
  reportTargetUnavailableReason,
} from '../console/format';
import {
  ADMIN_PERMISSION_BY_KEY,
  adminCanDelegatePermission,
} from '../permissions/catalog';
import type { AdminPermissionKey } from '../types';

type RpcImpl = (name: string, params: unknown) => Promise<{ data: unknown; error: unknown | null }>;

function makeClient(impl: RpcImpl): SupabaseClient {
  return { rpc: impl } as unknown as SupabaseClient;
}

function reset(): void {
  setAdminPanelSupabaseClient(null);
}

// ——— 1) الأقسام الخمسة عشر ———

test('الأقسام سبعة عشر وبهذا الترتيب الحرفي', () => {
  assert.equal(CONSOLE_SECTIONS.length, 17);
  assert.deepEqual(
    CONSOLE_SECTIONS.map((section) => section.id),
    ['accounts', 'appeals', 'content', 'reports', 'messages', 'roles', 'audit', 'diagnostics', 'problem-reports', 'ads', 'broadcast', 'sounds', 'founder-numbers', 'usernames', 'hide-follow-lists', 'support-chats', 'hidden-accounts'],
  );
  assert.deepEqual(
    CONSOLE_SECTIONS.map((section) => section.label),
    [
      'الحسابات والمستخدمون',
      'الطعن',
      'المحتوى والتوصية والترويج',
      'البلاغات',
      'مراجعة الرسائل',
      'الأدوار والصلاحيات',
      'سجلات التدقيق',
      'فحص النظام والإشعارات',
      'بلاغات المشاكل',
      'إدارة الإعلانات',
      'إرسال إشعار',
      'مكتبة الأصوات',
      'الرقم التأسيسي',
      'اليوزرات',
      'إخفاء المتابعين',
      'طلبات الدعم',
      'إخفاء الحسابات',
    ],
  );
  assert.deepEqual(
    CONSOLE_SECTIONS.map((section) => section.order),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
  );
  assert.ok(Object.isFrozen(CONSOLE_SECTIONS), 'قائمة الأقسام مجمدة');
});

test('كل قسم يحمل صلاحية حقيقية من الكتالوج', () => {
  for (const section of CONSOLE_SECTIONS) {
    const def = ADMIN_PERMISSION_BY_KEY.get(section.permission);
    assert.ok(def, `صلاحية غير موجودة: ${section.permission}`);
    assert.equal(def?.capability, 'admin', `القسم ${section.id} يجب أن يكون إدارياً`);
  }
  assert.equal(CONSOLE_SECTION_BY_ID.get('audit')?.permission, 'admin.audit.read');
  assert.equal(CONSOLE_SECTION_BY_ID.get('messages')?.permission, 'admin.messages.review');
});

// ——— 2) الهوية: أبيض وأسود فقط ———

test('كل ألوان اللوحة رمادية متساوية القنوات', () => {
  for (const [name, value] of Object.entries(CONSOLE_COLORS)) {
    assert.ok(isConsoleColor(value), `اللون ${name} خارج الهوية: ${value}`);
  }
  assert.equal(CONSOLE_COLORS.background, '#000000');
  assert.equal(CONSOLE_COLORS.primaryBackground, '#FFFFFF');
  assert.equal(CONSOLE_COLORS.primaryText, '#000000');
  assert.ok(Object.isFrozen(CONSOLE_COLORS));
});

test('isConsoleColor يرفض أي لون غير رمادي', () => {
  assert.equal(isConsoleColor('#059669'), false, 'أخضر ممنوع');
  assert.equal(isConsoleColor('#DC2626'), false, 'أحمر ممنوع');
  assert.equal(isConsoleColor('#1D9BF0'), false, 'أزرق ممنوع');
  assert.equal(isConsoleColor('#ffffff'), true);
  assert.equal(isConsoleColor('#0A0A0A'), true);
  assert.equal(isConsoleColor('white'), false);
});

test('أنصاف الأقطار والحركة والخط مطابقة للهوية', () => {
  assert.equal(CONSOLE_RADII.container, 28);
  assert.ok(CONSOLE_RADII.card >= 16 && CONSOLE_RADII.card <= 20);
  assert.ok(CONSOLE_RADII.button >= 14 && CONSOLE_RADII.button <= 18);
  assert.equal(CONSOLE_MOTION.sectionFadeSeconds, 0.25);
  assert.equal(CONSOLE_MOTION.sectionOffsetPx, 6);
  assert.equal(CONSOLE_MOTION.sheetSeconds, 0.3);
  assert.equal(CONSOLE_MOTION.sheetEasing, 'cubic-bezier(0.2, 0.8, 0.3, 1)');
  assert.match(CONSOLE_FONT, /Tajawal/);
});

// ——— 3) دوال التنسيق ———

test('ترقيم الصفحات: 20 صفاً ولا صفحة صفرية', () => {
  assert.equal(CONSOLE_PAGE_SIZE, 20);
  assert.equal(pageOffset(1), 0);
  assert.equal(pageOffset(2), 20);
  assert.equal(pageOffset(0), 0, 'الصفحة تُقيَّد عند 1');
  assert.equal(pageOffset(-3), 0);
  assert.equal(pageCount(0), 1);
  assert.equal(pageCount(20), 1);
  assert.equal(pageCount(21), 2);
  assert.equal(pageCount(100), 5);
});

test('أسماء العرض لا تخترع اسماً', () => {
  assert.equal(displayName('محمد', 'mo'), 'محمد');
  assert.equal(displayName(null, 'mo'), '@mo');
  assert.equal(displayName('  ', '  '), 'بدون اسم');
  assert.equal(displayUsername('mo'), '@mo');
  assert.equal(displayUsername(null), 'بدون اسم مستخدم');
});

test('المسمّيات العربية للحالات والنطاقات', () => {
  assert.equal(capabilityLabel('admin'), 'حساب إداري');
  assert.equal(capabilityLabel('financial'), 'حساب مالي');
  assert.equal(capabilityLabel('official'), 'حساب رسمي');
  assert.equal(capabilityLabel('none'), 'حساب عادي');
  assert.equal(appealStatusLabel('accepted'), 'مقبول — ألغي الحظر');
  assert.equal(appealStatusLabel('rejected'), 'مرفوض');
  assert.equal(promotionStateLabel('recommended'), 'نشط');
  assert.equal(promotionStateLabel('removed'), 'ملغى');
  assert.equal(reportKindLabel('story'), 'قصة');
  assert.equal(reportKindLabel('post'), 'منشور');
  assert.equal(reportKindLabel('reel'), 'ريل');
  assert.equal(reportKindLabel('account'), 'حساب');
  assert.equal(reportSourceLabel('reports'), 'بلاغ منشور');
  assert.equal(reportSourceLabel('story_reports'), 'بلاغ قصة');
  assert.equal(reportSourceLabel('user_reports'), 'بلاغ حساب');
  assert.equal(reportDecisionLabel('delete_content'), 'حذف المحتوى الهدف');
  assert.equal(reportDecisionLabel('suspend_account'), 'تعطيل الحساب الهدف');
  assert.equal(reportDecisionLabel('reject'), 'رفض البلاغ');
  // هدف غير موثوق: لا يُعرض حساب ولا يُعطّل — السبب يوضّح الحالتين.
  assert.match(reportTargetUnavailableReason('mismatch'), /يخالف صاحب المحتوى/);
  assert.match(reportTargetUnavailableReason('unverified'), /المنشور المرتبط غير موجود/);
  assert.match(reportTargetUnavailableReason('missing'), /لا علاقة موثوقة/);
  assert.equal(reportStateLabel('pending'), 'قيد المراجعة');
  assert.equal(auditResultLabel('ok'), 'منفّذ');
  assert.equal(auditResultLabel('error'), 'مرفوض');
  assert.equal(adminActionLabel('suspend_user'), 'تعطيل حساب');
  assert.equal(adminActionLabel('action_unknown'), 'action_unknown');
  assert.equal(auditTargetTypeLabel('user'), 'حساب');
  assert.equal(auditTargetTypeLabel('story_report'), 'بلاغ قصة');
});

test('التواريخ الغائبة تُعرض «غير متاح» لا تاريخاً مخترعاً', () => {
  assert.equal(formatAdminDate(null), 'غير متاح');
  assert.equal(formatAdminDate('ليس تاريخاً'), 'غير متاح');
  assert.notEqual(formatAdminDate('2026-01-02T03:04:05.000Z'), 'غير متاح');
  assert.equal(describeSuspensionEnd(null), 'دائم');
  assert.match(describeSuspensionEnd('2030-01-01T00:00:00.000Z'), /^مؤقت حتى /);
});

test('نافذة الترويج: نشط/منتهٍ/ملغى/بلا نهاية', () => {
  const now = Date.parse('2026-06-01T00:00:00.000Z');
  assert.equal(describePromotionWindow('removed', '2030-01-01T00:00:00.000Z', now), 'ملغى');
  assert.equal(describePromotionWindow('recommended', null, now), 'بلا نهاية محددة');
  assert.equal(describePromotionWindow('recommended', '2026-05-01T00:00:00.000Z', now), 'منتهٍ');
  assert.match(describePromotionWindow('recommended', '2030-01-01T00:00:00.000Z', now), /^نشط حتى /);
});

test('فلاتر سجل التدقيق أربعة بترتيب المرجع', () => {
  assert.deepEqual(AUDIT_FILTERS.map((filter) => filter.id), ['all', 'moderation', 'permissions', 'promotion']);
  assert.deepEqual(AUDIT_FILTERS.map((filter) => filter.label), ['الكل', 'الحظر والتعطيل', 'الصلاحيات', 'الترويج']);
});

// ——— 4) مجموعات الصلاحيات الثماني ———

test('مجموعات الصلاحيات تسع وبالترتيب المطلوب', () => {
  assert.equal(ROLE_PERMISSION_GROUPS.length, 9);
  assert.deepEqual(
    ROLE_PERMISSION_GROUPS.map((group) => group.label),
    [
      'الحسابات والمستخدمون',
      'التعطيل والطعون',
      'إدارة المحتوى',
      'التوصية والترويج',
      'مراجعة البلاغات',
      'بلاغات المشاكل',
      'مراجعة الرسائل',
      'سجلات التدقيق',
      'فحص النظام والإشعارات',
    ],
  );
  for (const group of ROLE_PERMISSION_GROUPS) {
    assert.ok(group.description.length > 0, `المجموعة ${group.id} بلا وصف`);
    assert.ok(group.permissions.length > 0, `المجموعة ${group.id} بلا مفاتيح`);
  }
});

test('كل مفتاح في المجموعات موجود في الكتالوج ونطاقه إداري', () => {
  const covered = new Set<AdminPermissionKey>();
  for (const group of ROLE_PERMISSION_GROUPS) {
    for (const permission of group.permissions) {
      const def = ADMIN_PERMISSION_BY_KEY.get(permission);
      assert.ok(def, `مفتاح غير موجود في الكتالوج: ${permission}`);
      assert.equal(def?.capability, 'admin', `صلاحية غير إدارية في الواجهة: ${permission}`);
      covered.add(permission);
    }
  }
  for (const def of ADMIN_PERMISSION_BY_KEY.values()) {
    if (def.capability !== 'admin' || def.key === 'admin.roles.delegate') continue;
    // الصلاحيات الاختيارية (optIn) تُعرض في PERMISSION_SECTIONS ولا يلزم أن
    // تكون ضمن مجموعات التفويض في ROLE_PERMISSION_GROUPS.
    const isOptIn = 'optIn' in def && def.optIn === true;
    if (isOptIn) continue;
    assert.ok(covered.has(def.key), `مفتاح إداري غير ممثَّل في الواجهة: ${def.key}`);
  }
});

test('لا تفويض للمالية ولا لإدارة الأدوار ولا منح للذات', () => {
  assert.equal(adminCanDelegatePermission('admin', 'admin', 'financial.balance.read').allowed, false);
  assert.equal(adminCanDelegatePermission('admin', 'admin', 'admin.roles.delegate').allowed, false);
  assert.equal(adminCanDelegatePermission('financial', 'admin', 'admin.users.manage').allowed, false);
});

test('حالة المجموعة: ممنوحة كاملة أو جزئية', () => {
  const group = ROLE_PERMISSION_GROUPS.find((item) => item.id === 'moderation');
  assert.ok(group);
  assert.equal(groupEnabled(group!, ['admin.users.suspend', 'admin.users.delete']), true);
  assert.equal(groupEnabled(group!, ['admin.users.suspend']), false);
  assert.equal(groupPartiallyEnabled(group!, ['admin.users.suspend']), true);
  assert.equal(groupPartiallyEnabled(group!, []), false);
});

// ——— 5) خدمات الخادم (fail-closed وصياغة الاستدعاء) ———

test('consoleCounts يعيد الأعداد الحقيقية', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async (name) => {
      assert.equal(name, CONSOLE_COUNTS_RPC);
      return {
        data: { users: 12, appeals: 3, reports: 4, promotions: 1, audit: 9, messageReviewEligible: 2, devices: 5 },
        error: null,
      };
    }),
  );
  const result = await consoleCounts();
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.data.users, 12);
  reset();
});

test('consoleCounts يرفض نتيجة غير صالحة (fail-closed)', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: { total: 'x' }, error: null })));
  const result = await consoleCounts();
  assert.equal(result.ok, false);
  reset();
});

test('consoleListUsers يرسل البحث والصفحة إلى الخادم', async () => {
  let received: Record<string, unknown> | null = null;
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      assert.equal(name, CONSOLE_LIST_USERS_RPC);
      received = params as Record<string, unknown>;
      return { data: { total: 0, limit: 20, offset: 20, rows: [] }, error: null };
    }),
  );
  await consoleListUsers('محمد', CONSOLE_PAGE_SIZE, pageOffset(2));
  assert.deepEqual(received, {
    p_search: 'محمد',
    p_limit: 20,
    p_offset: 20,
    p_filter: 'all',
    p_sort: 'newest',
  });
  reset();
});

test('consoleListUsers يمرّر التصفية والترتيب إلى الخادم', async () => {
  let received: Record<string, unknown> | null = null;
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      assert.equal(name, CONSOLE_LIST_USERS_RPC);
      received = params as Record<string, unknown>;
      return {
        data: { total: 2, limit: 20, offset: 0, filter: 'suspended', sort: 'name', rows: [] },
        error: null,
      };
    }),
  );
  const result = await consoleListUsers('', CONSOLE_PAGE_SIZE, 0, 'suspended', 'name');
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.filter, 'suspended');
    assert.equal(result.data.sort, 'name');
  }
  assert.deepEqual(received, {
    p_search: null,
    p_limit: 20,
    p_offset: 0,
    p_filter: 'suspended',
    p_sort: 'name',
  });
  reset();
});

test('consoleUserDetails يسجّل القراءة خادمياً ويرفض غير الصالح', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      assert.equal(name, 'aani_admin_user_details');
      assert.deepEqual(params, { p_user_id: 'u-1' });
      return { data: { id: 'u-1', devices: [], country: null, ipAddress: null, verified: null }, error: null };
    }),
  );
  const ok = await consoleUserDetails('u-1');
  assert.equal(ok.ok, true);
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: { username: 'x' }, error: null })));
  assert.equal((await consoleUserDetails('u-1')).ok, false);
  reset();
});

test('البلاغات: البحث يُرسل خادمياً في الحالتين', async () => {
  const seen: Array<Record<string, unknown>> = [];
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      assert.equal(name, CONSOLE_LIST_REPORTS_RPC);
      seen.push(params as Record<string, unknown>);
      return { data: { state: 'pending', total: 0, limit: 20, offset: 0, rows: [] }, error: null };
    }),
  );
  await consoleListReports('pending', 'سبب', CONSOLE_PAGE_SIZE, 0);
  await consoleListReports('resolved', '', CONSOLE_PAGE_SIZE, 0);
  assert.deepEqual(seen[0], { p_state: 'pending', p_limit: 20, p_offset: 0, p_search: 'سبب' });
  assert.deepEqual(seen[1], { p_state: 'resolved', p_limit: 20, p_offset: 0, p_search: null });
  reset();
});

test('قرار البلاغ يرسل المصدر والفعل والسبب والمدة', async () => {
  let received: Record<string, unknown> | null = null;
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      assert.equal(name, CONSOLE_DECIDE_REPORT_RPC);
      received = params as Record<string, unknown>;
      return {
        data: { ok: true, source: 'user_reports', action: 'suspend_account', suspended: true },
        error: null,
      };
    }),
  );
  const result = await consoleDecideReport({
    source: 'user_reports',
    reportId: 'r-1',
    action: 'suspend_account',
    reason: 'إساءة',
    durationHours: 168,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(received, {
    p_source: 'user_reports',
    p_report_id: 'r-1',
    p_action: 'suspend_account',
    p_reason: 'إساءة',
    p_duration_hours: 168,
  });
  reset();
});

test('رفض الخادم للقرار يظهر كما هو ولا يُدّعى نجاح', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async (name) => {
      assert.equal(name, CONSOLE_DECIDE_REPORT_RPC);
      return {
        data: { ok: false, code: 'target_mismatch', error: 'الهدف المسجّل يخالف صاحب المحتوى' },
        error: null,
      };
    }),
  );
  const result = await consoleDecideReport({
    source: 'reports',
    reportId: 'r-2',
    action: 'delete_content',
    reason: 'مخالف',
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, 'target_mismatch');
    assert.match(result.error, /يخالف صاحب المحتوى/);
  }
  reset();
});

test('تفاصيل البلاغ: تُقرأ من المصدر نفسه وتُرفض النتيجة غير الصالحة', async () => {
  const seen: Array<Record<string, unknown>> = [];
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      assert.equal(name, CONSOLE_REPORT_DETAILS_RPC);
      seen.push(params as Record<string, unknown>);
      return {
        data: {
          source: 'story_reports',
          kind: 'story',
          report: { id: 'r-3', reason: 'قصة مخالفة', details: '', status: 'pending' },
          reporter: { id: null, username: 'u1', full_name: null, avatar_url: null, available: true, href: null },
          target: { id: null, username: null, full_name: null, avatar_url: null, available: false, source: 'mismatch', preview: null, href: null },
          content: { id: null, available: false, excerpt: null, preview: { available: false, reason: 'خارج الجمهور' } },
          allowed_actions: ['delete_content', 'suspend_account', 'reject'],
          history: [],
        },
        error: null,
      };
    }),
  );
  const result = await consoleReportDetails('story_reports', 'r-3');
  assert.equal(result.ok, true);
  assert.deepEqual(seen[0], { p_source: 'story_reports', p_report_id: 'r-3' });

  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: { source: 'reports' }, error: null })),
  );
  const broken = await consoleReportDetails('reports', 'r-4');
  assert.equal(broken.ok, false);
  reset();
});

test('محادثة الطعن: القراءة والرد يستدعيان الدوال القائمة', async () => {
  const calls: string[] = [];
  setAdminPanelSupabaseClient(
    makeClient(async (name) => {
      calls.push(name);
      if (name === CONSOLE_APPEAL_THREADS_RPC) {
        return { data: { total: 0, limit: 20, offset: 0, rows: [] }, error: null };
      }
      if (name === CONSOLE_APPEAL_REPLY_RPC) {
        return { data: { ok: true, message_id: 'm-1' }, error: null };
      }
      return { data: null, error: null };
    }),
  );
  const { consoleAppealThreads } = await import('../services/console');
  await consoleAppealThreads('', CONSOLE_PAGE_SIZE, 0);
  await consoleAppealReply('a-1', 'رد');
  assert.deepEqual(calls, [CONSOLE_APPEAL_THREADS_RPC, CONSOLE_APPEAL_REPLY_RPC]);
  reset();
});

test('سجل الترويج ودوال الفحص تُستدعى بأسمائها الصحيحة', async () => {
  const calls: string[] = [];
  setAdminPanelSupabaseClient(
    makeClient(async (name) => {
      calls.push(name);
      if (name === CONSOLE_PROMOTION_LOG_RPC) {
        return { data: { total: 0, limit: 20, offset: 0, rows: [] }, error: null };
      }
      if (name === CONSOLE_SYSTEM_HEALTH_RPC) {
        return {
          data: {
            database: true,
            actorsOnline: 0,
            devicesActive: 2,
            outbox: { pending: 1 },
            lastOutboxError: null,
            lastAuditAt: null,
            checkedAt: '2026-01-01T00:00:00.000Z',
            messageReviewEnabled: false,
            finalDeleteEnabled: false,
            delegationEnabled: false,
          },
          error: null,
        };
      }
      if (name === CONSOLE_ADMIN_ACCOUNTS_RPC) {
        return { data: [], error: null };
      }
      return { data: null, error: null };
    }),
  );
  await consolePromotionLog(CONSOLE_PAGE_SIZE, 0);
  const health = await consoleSystemHealth();
  await consoleAdminAccounts();
  assert.equal(health.ok, true);
  if (health.ok) {
    assert.equal(health.data.messageReviewEnabled, false);
    assert.equal(health.data.finalDeleteEnabled, false);
    assert.equal(health.data.delegationEnabled, false);
    assert.equal(health.data.checkedAt, '2026-01-01T00:00:00.000Z');
  }
  assert.deepEqual(calls, [CONSOLE_PROMOTION_LOG_RPC, CONSOLE_SYSTEM_HEALTH_RPC, CONSOLE_ADMIN_ACCOUNTS_RPC]);
  reset();
});

test('سجل التدقيق يرسل الفلتر والبحث والحدود', async () => {
  let received: Record<string, unknown> | null = null;
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      assert.equal(name, CONSOLE_AUDIT_PAGE_RPC);
      received = params as Record<string, unknown>;
      return { data: { filter: 'moderation', total: 0, limit: 20, offset: 40, rows: [] }, error: null };
    }),
  );
  const result = await consoleAuditPage('moderation', 'تعطيل', CONSOLE_PAGE_SIZE, 40);
  assert.equal(result.ok, true);
  assert.deepEqual(received, { p_limit: 20, p_offset: 40, p_filter: 'moderation', p_search: 'تعطيل' });
  reset();
});

test('إعادة تعيين سجلات التدقيق تستدعي RPC بالاسم الصحيح بلا وسائط', async () => {
  const calls: Array<{ name: string; params: unknown }> = [];
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      calls.push({ name, params });
      return { data: { ok: true, deleted_count: 7 }, error: null };
    }),
  );
  const result = await consoleResetAudit();
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.data.deletedCount, 7);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, CONSOLE_AUDIT_RESET_RPC);
  assert.equal(calls[0].name, 'aani_admin_reset_audit_log');
  assert.deepEqual(calls[0].params, {});
  reset();
});

test('إعادة تعيين سجلات التدقيق تقبل العدد صفراً وترفض ok=false والاستجابات غير الصالحة', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: { ok: true, deleted_count: 0 }, error: null })),
  );
  const empty = await consoleResetAudit();
  assert.equal(empty.ok, true);
  if (empty.ok) assert.equal(empty.data.deletedCount, 0);

  for (const data of [
    { ok: false, deleted_count: 3 },
    { ok: true },
    { ok: true, deleted_count: -1 },
    { ok: true, deleted_count: 1.5 },
    { ok: true, deleted_count: '3' },
    null,
    [],
  ]) {
    setAdminPanelSupabaseClient(makeClient(async () => ({ data, error: null })));
    const result = await consoleResetAudit();
    assert.equal(result.ok, false);
  }
  reset();
});

test('إعادة تعيين سجلات التدقيق تعيد خطأ الخادم دون ادعاء نجاح', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: null, error: { message: 'تعذّر إعادة تعيين سجلات التدقيق.' } })),
  );
  const result = await consoleResetAudit();
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /تعذّر إعادة تعيين/);
  reset();
});

test('قائمة مراجعة الرسائل معطّلة من الخادم ولا تعيد محتوى', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async (name) => {
      assert.equal(name, CONSOLE_REVIEW_QUEUE_RPC);
      return {
        data: {
          enabled: false,
          total: 1,
          limit: 20,
          offset: 0,
          rows: [{ id: 'u-1', username: 'a', full_name: 'ب', avatar_url: null, report_count: 2, last_report_at: '2026-01-01T00:00:00.000Z' }],
        },
        error: null,
      };
    }),
  );
  const result = await consoleReviewQueue('', CONSOLE_PAGE_SIZE, 0);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.enabled, false);
    assert.equal(JSON.stringify(result.data).includes('content'), false, 'لا محتوى رسائل في القائمة');
  }
  reset();
});

test('محاولة عرض سجل الرسائل تُرفض بسبب الخادم نفسه', async () => {
  const seen: string[] = [];
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      seen.push(name);
      assert.equal(name, CONSOLE_MESSAGE_REVIEW_ATTEMPT_RPC);
      assert.deepEqual(params, { p_grant_id: '00000000-0000-0000-0000-000000000000' });
      return {
        data: { ok: false, result: 'denied', reason: 'مراجعة الرسائل معطّلة إلى حين وجود مصدر قانوني معتمد.' },
        error: null,
      };
    }),
  );
  const result = await consoleMessageReviewAttempt();
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.error, /معطّلة/);
    assert.equal(result.code, 'review_disabled');
  }
  assert.deepEqual(seen, [CONSOLE_MESSAGE_REVIEW_ATTEMPT_RPC]);
  reset();
});

test('كل خدمة تُرجع fail-closed عند خطأ الخادم', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: null, error: new Error('boom') })));
  for (const result of [
    await consoleCounts(),
    await consoleListUsers('', CONSOLE_PAGE_SIZE, 0),
    await consoleListReports('pending', '', CONSOLE_PAGE_SIZE, 0),
    await consoleAuditPage('all', '', CONSOLE_PAGE_SIZE, 0),
    await consoleReviewQueue('', CONSOLE_PAGE_SIZE, 0),
    await consolePromotionLog(CONSOLE_PAGE_SIZE, 0),
    await consoleSystemHealth(),
    await consoleAdminAccounts(),
  ]) {
    assert.equal(result.ok, false);
  }
  reset();
});

test('دوال الطعن تُصدَّر بأنواعها ونتائجها fail-closed', async () => {
  assert.ok(typeof CONSOLE_APPEAL_MESSAGES_RPC === 'string');
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: null, error: new Error('boom') })));
  const { consoleAppealConversation } = await import('../services/console');
  assert.equal((await consoleAppealConversation('a-1')).ok, false);
  reset();
});

test('نص «لا يوجد حقل دولة» صريح لا قيمة مخترعة', () => {
  assert.match(COUNTRY_UNAVAILABLE_REASON, /لا يوجد حقل دولة/);
});

test('كل قسم له مكوّن واحد على الأقل في الخريطة (معرّفات معروفة)', () => {
  const ids: ConsoleSectionId[] = CONSOLE_SECTIONS.map((section) => section.id);
  for (const id of ids) {
    assert.ok(CONSOLE_SECTION_BY_ID.has(id));
  }
});


// ——— 6) لوحة الإدارة على الهاتف: المسار، والتنقّل، وقائمة الحساب ———

test('isAdminPanelPath يميّز مسار اللوحة وحده (ويتجاهل الشرط والشرطة)', () => {
  assert.equal(isAdminPanelPath(ADMIN_PANEL_PATH), true);
  assert.equal(isAdminPanelPath('/admin/panel/'), true);
  assert.equal(isAdminPanelPath('/admin/panel?from=profile'), true);
  assert.equal(isAdminPanelPath('/admin/panels'), false);
  assert.equal(isAdminPanelPath('/profile'), false);
  assert.equal(isAdminPanelPath('/feed'), false);
  assert.equal(isAdminPanelPath(''), false);
  assert.equal(isAdminPanelPath(null), false);
  assert.equal(isAdminPanelPath(undefined), false);
  assert.equal(ADMIN_EXIT_PATH, '/profile');
});

test('حالة سجل القسم: خطوة واحدة للفتح، والرجوع يستهلكها', () => {
  // لا خطوة مدفوعة: الرجوع يغلق القسم بلا مساس بسجل التطبيق.
  assert.equal(adminBackAction(null), 'state');
  assert.equal(adminBackAction({}), 'state');
  assert.equal(adminBackAction('aaniAdminSection'), 'state');
  // خطوة دفعتها اللوحة: الرجوع يستهلكها (history.back).
  assert.equal(adminBackAction(adminSectionHistoryState('accounts')), 'history');
  assert.equal(adminBackAction(adminSectionHistoryState('audit')), 'history');

  assert.equal(hasAdminSectionHistoryState(adminSectionHistoryState('accounts')), true);
  assert.equal(hasAdminSectionHistoryState({ other: 1 }), false);
  assert.equal(hasAdminSectionHistoryState(null), false);
  assert.ok(Object.keys(adminSectionHistoryState('reports')).includes('aaniAdminSection'));
});

test('قائمة الحساب: أربعة خيارات بهذا الترتيب وكلها مفعّلة', () => {
  assert.deepEqual(ACCOUNT_MENU_ORDER, ['suspend', 'verify', 'details', 'delete']);
  assert.deepEqual(
    ACCOUNT_MENU_ENTRIES.map((entry) => entry.label),
    ['تعطيل الحساب', 'توثيق الحساب', 'عرض بيانات المستخدم', 'حذف الحساب نهائياً'],
  );
  assert.deepEqual(
    ACCOUNT_MENU_ENTRIES.map((entry) => entry.enabled),
    [true, true, true, true],
  );
  for (const entry of ACCOUNT_MENU_ENTRIES) {
    assert.equal(entry.reason, null, `الخيار ${entry.id} مفعّل بلا سبب تعطيل`);
  }
  assert.deepEqual(disabledAccountMenuEntries(), []);

  // مسمّى التوثيق والتعطيل يتبع الحالة الحقيقية للحساب (ولا يخترع حالة).
  assert.equal(accountMenuLabel('verify', false), 'توثيق الحساب');
  assert.equal(accountMenuLabel('verify', true), 'إلغاء توثيق الحساب');
  assert.equal(accountMenuLabel('suspend', false, false), 'تعطيل الحساب');
  assert.equal(accountMenuLabel('suspend', false, true), 'إلغاء التعطيل');
  assert.equal(accountMenuLabel('delete', false), 'حذف الحساب نهائياً');
  assert.equal(accountMenuLabel('details', true), 'عرض بيانات المستخدم');
});

test('الورقة تربط الخيارات الأربعة بإجراءات خادمية (لا أزرار شكلية)', () => {
  const accounts = readFileSync(
    new URL('../components/console/AccountsSection.tsx', import.meta.url),
    'utf8',
  );
  // كل خيار له إجراء: تعطيل، توثيق/إلغاء توثيق، عرض بيانات، حذف.
  assert.ok(accounts.includes('openDelete'), 'الحذف مرتبط بإجراء لا بزر شكل');
  assert.ok(accounts.includes('openVerify'), 'التوثيق مرتبط بإجراء لا بزر شكل');
  // نافذة تأكيد صغيرة بلا سبب: الخدمة ترسل السبب الافتراضي دائماً.
  assert.match(accounts, /verifyUser\(\{ userId: verifyFor\.id \}\)/);
  assert.match(accounts, /unverifyUser\(\{ userId: verifyFor\.id \}\)/);
  assert.equal(accounts.includes('verifyReason'), false, 'لا حالة سبب للتوثيق');
  assert.equal(
    accounts.includes('سبب التوثيق أو إلغائه'),
    false,
    'لا منطقة كتابة سبب في نافذة التوثيق',
  );
  assert.match(accounts, /هل تريد توثيق هذا الحساب؟/);
  assert.match(accounts, /هل تريد إلغاء توثيق هذا الحساب؟/);
  assert.match(accounts, /ConsoleConfirm/);
  // زر التعطيل يقلب إلى إلغاء التعطيل من الحالة الفعلية، والإلغاء تأكيد
  // صغير بلا سبب مكتوب.
  assert.ok(accounts.includes('menuFor?.suspended === true'), 'الحالة من الصف لا من واجهة محلية');
  assert.match(accounts, /هل تريد إلغاء تعطيل هذا الحساب؟/);
  // السبب والمدة اختياريان: لا شرط يمنع التعطيل، والفراغ يعني تعطيلاً دائماً.
  assert.ok(accounts.includes("السبب (اختياري)"), 'سبب التعطيل اختياري');
  assert.ok(accounts.includes("المدة (اختيارية)"), 'مدة التعطيل اختيارية');
  assert.equal(accounts.includes('suspendMode'), false, 'لا نمط دائم/مؤقت إلزامي');
  assert.match(accounts, /suspendReason\.trim\(\) \|\| ADMIN_DEFAULT_ACTION_REASON/);
  assert.match(accounts, /suspendEnd \? new Date\(suspendEnd\)\.toISOString\(\) : null/);
  assert.match(accounts, /deleteUser\(\{/);
  assert.match(accounts, /confirm: deletePhrase\.trim\(\)/);
  // عبارة التأكيد تُطلب من المستخدم وتُقارن قبل الإرسال.
  assert.match(accounts, /ADMIN_DELETE_CONFIRMATION_PHRASE/);
  // بيانات المستخدم تعرض الحالة الحقيقية للتوثيق.
  assert.match(accounts, /details\.verified \? 'موثّق' : 'غير موثّق'/);
  // الصف يعرض الشارة من is_verified === true وحده في صف الشارة الموحّد (4px).
  assert.match(accounts, /row\.is_verified === true \? 'user-identity-name-row-badge-inline' : ''/);
  assert.match(
    accounts,
    /row\.is_verified === true \? \(\s*\n\s*<span className="user-identity-badge">\s*\n\s*<VerifiedBadge \/>/,
  );
});

test('شارة التوثيق: المصدر is_verified وحده والشارة لا تُعرض بلا دليل', () => {
  const badge = readFileSync(new URL('../../../components/VerifiedBadge.tsx', import.meta.url), 'utf8');
  // مسار الشارة المرجعي كما ورد في الطلب (لا استبدال بتصميم آخر).
  assert.match(badge, /M256 40C272 40 281\.5 71\.5 292\.3 73\.6/);
  assert.match(badge, /M168 258L226 316L348 194/);
  assert.match(badge, /fill="#009BF5"/);
  assert.match(badge, /stroke="#FFFFFF"/);
  assert.match(badge, /role="img"/);
  assert.match(badge, /aria-label="حساب موثّق"/);
  assert.match(badge, /data-testid="verified-badge"/);
  // لا قراءة من user_metadata أو localStorage: المصدر عمود القاعدة فقط.
  assert.doesNotMatch(badge, /user_metadata|localStorage|sessionStorage/);

  const identity = readFileSync(new URL('../../../components/UserIdentity.tsx', import.meta.url), 'utf8');
  // لا شارة افتراضية: القيمة الافتراضية false والشرط === true.
  assert.match(identity, /verified = false/);
  assert.match(identity, /showBadge = verified === true/);
  // الشارة مجاورة للاسم ومبوّبة بـ`showBadge` وحدها (بلا شارة بلا دليل).
  assert.match(identity, /showBadge \? \([\s\S]*?<VerifiedBadge \/>[\s\S]*?\) : null/);

  const postHeader = readFileSync(new URL('../../../components/PostHeaderIdentity.tsx', import.meta.url), 'utf8');
  assert.match(postHeader, /is_verified\?: boolean/);
  assert.match(postHeader, /verified=\{\(post\.author as \{ is_verified\?: boolean \} \| undefined\)\?\.is_verified === true\}/);
});

test('أنماط الشارة: مقاس من ارتفاع الخط وحركة مرة واحدة وتحترم تقليل الحركة', () => {
  const css = readFileSync(new URL('../../../index.css', import.meta.url), 'utf8');
  assert.match(css, /\.aani-verified-badge \{[^}]*width: 1\.05em;[^}]*height: 1\.05em;/);
  assert.match(css, /\.aani-verified-badge \{[^}]*display: inline-flex;/);
  assert.match(css, /\.aani-verified-badge \{[^}]*flex-shrink: 0;/);
  assert.match(css, /stroke-dasharray: 1;/);
  assert.match(css, /stroke-dashoffset: 1;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.aani-verified-badge__check[\s\S]*?animation: none;/);
});

test('الترحيل 20271201000005: عمود توثيق محمي وRPC للتوثيق والحذف الآمن', () => {
  const sql = readFileSync(
    new URL('../../../../supabase/migrations/20271201000005_aani_admin_verify_and_delete.sql', import.meta.url),
    'utf8',
  );
  // العمود: موجود افتراضياً false ولا يقبل NULL.
  assert.match(sql, /add column if not exists is_verified boolean not null default false/);
  // لا كتابة من العميل: منح قراءة فقط + سحب التحديث + حارس.
  // لا كتابة من العميل، بالاستراتيجية الحالية:
  //   1) سحب UPDATE على مستوى الجدول من anon وauthenticated معاً،
  //   2) إعادة منح UPDATE للأعمدة المسموحة لـauthenticated وحدها،
  //   3) سحب الأعمدة المحمية، و4) حارس trigger يعكس دور المستدعي.
  assert.match(sql, /grant select \(is_verified\) on table public\.profiles to authenticated/);
  assert.equal(
    (sql.match(/revoke update on table public\.profiles from anon, authenticated/g) ?? []).length,
    1,
    'سحب UPDATE على مستوى الجدول من anon وauthenticated',
  );
  assert.match(sql, /grant update \(%s\) on public\.profiles to authenticated/);
  assert.match(
    sql,
    /attname not in \('is_verified', 'is_deactivated', 'id', 'created_at', 'updated_at'\)/,
    'الأعمدة المحمية مستثناة من منح التحديث',
  );
  assert.match(
    sql,
    /revoke update \(%s\) on table public\.profiles from anon, authenticated/,
    'سحب UPDATE من كل أعمدة الجدول الفعلية',
  );
  // anon لا يُمنح UPDATE على أي عمود.
  assert.doesNotMatch(sql, /grant update[\s\S]{0,120}?to anon/, 'لا منح UPDATE لـanon');
  // الحارس SECURITY INVOKER: يعكس دور المستدعي لا مالك الدالة.
  assert.match(
    sql,
    /create or replace function public\.aani_guard_verified_flag\(\)[\s\S]*?security invoker/,
  );
  const guardBlock = sql.slice(
    sql.indexOf('function public.aani_guard_verified_flag()'),
    sql.indexOf('revoke all on function public.aani_guard_verified_flag'),
  );
  assert.ok(guardBlock.length > 0, 'كتلة الحارس موجودة');
  assert.doesNotMatch(guardBlock, /security definer/, 'الحارس يجب ألا يكون SECURITY DEFINER');
  assert.match(sql, /create trigger aani_guard_verified_flag/);
  // إجراءا التوثيق في 20271201000005 ما زالا يطلبان السبب ويحميان الهدف؛
  // الإصلاح في 20271205000000 يزيل مانع الهدف ويجعل السبب افتراضياً.
  assert.match(sql, /create or replace function public\.aani_admin_verify_user\(p_user_id uuid, p_reason text\)/);
  assert.match(sql, /create or replace function public\.aani_admin_unverify_user\(p_user_id uuid, p_reason text\)/);
  assert.match(sql, /_aani_admin_require\('admin\.users\.manage'\)/);
  assert.match(sql, /protected account: verification changes require an approved policy/);
  // الحذف: صلاحية الحذف، عبارة تأكيد، منع النفس والمحمي، تدقيق، ومرحلة نهائية.
  assert.match(sql, /_aani_admin_require\('admin\.users\.delete'\)/);
  assert.ok(sql.includes("coalesce(p_confirm, '') <> 'DELETE_ACCOUNT'"), 'عبارة التأكيد الحرفية خادمياً');
  assert.match(sql, /cannot delete self/);
  assert.match(sql, /target account is protected/);
  assert.match(sql, /create or replace function public\.aani_admin_delete_user_finalize\(p_user_id uuid\)/);
  assert.match(sql, /'delete_user_finalize'/);
  // القائمة والتفاصيل تعرضان is_verified الحقيقي.
  assert.match(sql, /p\.is_verified,\n/);
  assert.match(sql, /'verified', coalesce\(\(v_profile ->> 'is_verified'\) = 'true', false\)/);
});


test('Shell.tsx يخفي شريط التنقل السفلي ومساحته في لوحة الإدارة وحدها والشريط السفلي يظهر ويختفي مع التمرير', () => {
  const source = readFileSync(
    new URL('../../../components/shell/Shell.tsx', import.meta.url),
    'utf8',
  );
  // المسار يُشتق من مساعد واحد مشترك مع هيكل اللوحة.
  assert.match(source, /import \{ isAdminPanelPath \} from '@\/features\/admin-panel\/console\/navigation'/);
  assert.match(source, /const isAdminConsole = isAdminPanelPath\(path\)/);
  // الشريط السفلي لا يُعرض في اللوحة، ومساحة الحجز تصبح صفراً.
  assert.match(source, /!isMessageThread && !isAdminConsole/);
  assert.match(source, /isMessageThread \|\| isAdminConsole \? 0/);
  // منطق الإخفاء/الإظهار حسب التمرير: عتبة 8px، ومنطقة أعلى 40px. المصدر
  // يتبع المسار: #root هو حاوية تمرير الرئيسية الفعلية (overflow-x: hidden
  // عليه يجعل overflow-y محسوباً auto)، مع سقوط احتياطي إلى عنصر تمرير المستند
  // فقط إذا لم يوجد #root صالح. يُربط به مستمع مباشر كما تُربط حاوية صفحة
  // /reels المحددة بعلامتها، مع التقاط document في مرحلة capture ومستمع window
  // للمتصفحات التي تُطلق الحدث على document. الموضع يُقرأ من عنصر تمرير الصفحة
  // نفسه دائماً (readElementScrollTop(pageScroller))، مع تجاهل العناصر الداخلية
  // ومنع معالجة الحدث مرتين. تُزال جميع المستمعات قبل الربط بمصدر جديد أو عند
  // إزالة المكوّن، ويُعاد ضبط الشريط ظاهراً عند بدء المسار.
  assert.match(source, /const \[bottomNavHidden, setBottomNavHidden\] = useState\(false\)/);
  assert.match(source, /const SCROLL_THRESHOLD = 8;/);
  assert.match(source, /const TOP_OFFSET = 40;/);
  assert.match(source, /const REELS_PAGE_SCROLLER_SELECTOR = '\.reels-container\[data-reels-page-scroller="true"\]';/);
  assert.match(source, /setBottomNavHidden\(false\);\n    let removeListeners/);
  assert.match(source, /const lastScrollTop = \{ value: readElementScrollTop\(source\) \};/);
  assert.match(source, /const rootScroller = document\.getElementById\('root'\);/);
  assert.match(
    source,
    /const documentScroller = document\.scrollingElement instanceof HTMLElement\s*\n\s*\? document\.scrollingElement\s*\n\s*: document\.documentElement;/,
    'عنصر تمرير المستند احتياط فقط',
  );
  assert.match(
    source,
    /const pageScroller = rootScroller instanceof HTMLElement\s*\n\s*\? rootScroller\s*\n\s*: documentScroller;/,
    'اختيار #root مصدر تمرير رئيسياً مع سقوط إلى عنصر تمرير المستند',
  );
  assert.match(source, /const lastScrollTop = \{ value: readElementScrollTop\(pageScroller\) \};/);
  assert.match(source, /const handledEvents = new WeakSet<Event>\(\);/);
  assert.match(source, /target === pageScroller/);
  assert.match(source, /target === document\.scrollingElement/);
  assert.match(source, /readElementScrollTop\(source\)/);
  assert.equal(
    (source.match(/readElementScrollTop\(pageScroller\)/g) ?? []).length,
    2,
    'التهيئة والقراءة داخل onScroll من مصدر التمرير نفسه',
  );
  assert.match(source, /applyScrollPosition\(readElementScrollTop\(pageScroller\), lastScrollTop\);/);
  assert.match(
    source,
    /applyScrollPosition\(readElementScrollTop\(documentScroller\), lastScrollTop\);/,
    'حدث تمرير المستند يُقرأ من عنصر تمرير المستند نفسه',
  );
  assert.match(
    source,
    /pageScroller\.addEventListener\('scroll', onScroll, \{ passive: true \}\);/,
    'مستمع مباشر على عنصر تمرير المستند الفعلي كما في حاوية الريلز',
  );
  assert.match(
    source,
    /document\.addEventListener\('scroll', onScroll, \{ capture: true, passive: true \}\);/,
    'مستمع document في مرحلة capture لتمرير المستند',
  );
  assert.match(
    source,
    /window\.addEventListener\('scroll', onScroll, \{ passive: true \}\);/,
    'مستمع window السلبي كما هو',
  );
  assert.match(
    source,
    /pageScroller\.removeEventListener\('scroll', onScroll\);/,
    'إزالة مستمع عنصر تمرير المستند عند تغيّر المسار',
  );
  assert.match(
    source,
    /document\.removeEventListener\('scroll', onScroll, \{ capture: true \}\);/,
    'إزالة مستمع document عند تغيّر المسار',
  );
  assert.match(source, /window\.removeEventListener\('scroll', onScroll\);/);
  assert.match(source, /observer = new MutationObserver/);
  assert.match(source, /\}, \[path\]\);/);
  const reelsSource = readFileSync(
    new URL('../../../pages/ReelsPage.tsx', import.meta.url),
    'utf8',
  );
  assert.match(
    reelsSource,
    /className="reels-container"\s+data-reels-page-scroller="true"/,
    'حاوية صفحة /reels تحمل علامة مصدر التمرير الخاصة بها',
  );
  assert.equal(source.includes('BottomNavDirectionMachine'), false, 'لا آلة اتجاه للشريط السفلي');
  assert.match(
    source,
    /<ShellBottomNav\s+path=\{path\}\s+messagesUnreadCount=\{messagesUnreadCount\}\s+hidden=\{bottomNavHidden\}\s+onNavigationTap=\{handleHomeNavigationTap\}\s+\/>/,
    'الشريط السفلي يستقبل حالة الإخفاء من الأب',
  );
  // الشريط العلوي كما هو: حالة chromeHidden ومنطق الإخفاء والإظهار باقيان.
  assert.match(source, /const \[chromeHidden, setChromeHidden\] = useState\(false\)/);
  assert.match(source, /const chromeHiddenRef = useRef\(false\)/);

  const bottomNavSource = readFileSync(
    new URL('../../../components/shell/ShellBottomNav.tsx', import.meta.url),
    'utf8',
  );
  assert.match(bottomNavSource, /hidden: boolean;/);
  assert.match(
    bottomNavSource,
    /className=\{`mobile-nav fixed[^`]*\$\{hidden \? ' is-hidden' : ''\}`\}/,
    'الصنف is-hidden يُضاف إلى nav.mobile-nav عند الإخفاء',
  );
  // روابط التنقل الخمسة وترتيبها كما هي.
  assert.deepEqual(
    Array.from(bottomNavSource.matchAll(/\['(\/[^']*)',/g)).map(match => match[1]),
    ['/feed', '/reels', '/search', '/messages', '/profile'],
  );

  const css = readFileSync(new URL('../../../index.css', import.meta.url), 'utf8');
  assert.equal(/body\.aani-chrome-hidden \.mobile-nav/.test(css), false, 'الشريط السفلي مستقل عن صنف الشريط العلوي');
  assert.match(
    css,
    /\.mobile-nav \{\s*transform: translateY\(0\) scale\(1\);\s*opacity: 1;\s*transition: transform 0\.48s cubic-bezier\(0\.22, 1, 0\.36, 1\),\s*opacity calc\(0\.48s \* 0\.85\) ease;\s*will-change: transform, opacity;\s*\}/,
    'قاعدة الشريط السفلي بالقيم المرجعية الحرفية',
  );
  assert.match(
    css,
    /\.mobile-nav\.is-hidden \{\s*transform: translateY\(130%\) scale\(0\.95\);\s*opacity: 0;\s*pointer-events: none;\s*\}/,
    'قاعدة إخفاء الشريط السفلي بالقيم المرجعية الحرفية',
  );
  const navRule = css.match(/\.mobile-nav \{[^}]*\}/);
  assert.ok(navRule, 'قاعدة الشريط السفلي موجودة');
  assert.equal(/transition:\s*none/.test(navRule[0]), false, 'لا transition: none للشريط السفلي');
  const reducedMotionBlocks = Array.from(
    css.matchAll(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/g),
  ).map(match => match[1]);
  assert.equal(
    reducedMotionBlocks.some(block => block.includes('.mobile-nav')),
    false,
    'لا استثناء داخل prefers-reduced-motion يعطّل حركة الشريط السفلي',
  );
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.topbar \{\s*transition: none;\s*\}\s*\}/, 'انتقال الشريط العلوي محفوظ');
  assert.equal(/body\.aani-immersive \.mobile-nav/.test(css), false, 'لا إخفاء للشريط السفلي في الواجهات الغامرة');
  assert.match(css, /body\.aani-immersive \.topbar,\s*\nbody\.aani-immersive \.unified-top-bar \{/, 'إخفاء الشريط العلوي في الغامرة محفوظ');
});

test('هيكل اللوحة: زر إغلاق في القائمة والأقسام، ورجوع في القسم وحده', () => {
  const shell = readFileSync(new URL('../components/console/ConsoleShell.tsx', import.meta.url), 'utf8');
  assert.match(shell, /data-testid="console-close"/);
  assert.match(shell, /data-testid="console-back"/);
  // الإغلاق يذهب إلى /profile عبر مسار الخروج المشترك.
  assert.match(shell, /navigate\(ADMIN_EXIT_PATH\)/);
  // الرجوع يعيد إلى القائمة ولا يغادر اللوحة.
  assert.match(shell, /const backToMenu = useCallback/);
  assert.match(shell, /adminBackAction\(window\.history\.state\)/);
  assert.match(shell, /window\.addEventListener\('popstate'/);
  // خطوة واحدة لكل فتح قسم، والأقسام تُستبدل ولا تتراكم.
  assert.match(shell, /window\.history\.pushState\(next, ''\)/);
  assert.match(shell, /window\.history\.replaceState\(next, ''\)/);
  assert.match(shell, /backPendingRef/);
});

test('الورقة والنافذة وتأكيد التوثيق تُعرض في بوابة إلى body وتُغلق بالخارج وX وEscape', () => {
  const ui = readFileSync(new URL('../components/console/ui.tsx', import.meta.url), 'utf8');
  assert.match(ui, /import \{ createPortal \} from 'react-dom'/);
  assert.equal(
    (ui.match(/createPortal\(/g) ?? []).length,
    3,
    'الورقة والنافذة ونافذة تأكيد التوثيق كلها في بوابة',
  );
  assert.equal((ui.match(/document\.body,/g) ?? []).length, 3);
  assert.match(ui, /event\.key === 'Escape'/);
  assert.match(ui, /data-testid="console-sheet-overlay"/);
  assert.match(ui, /data-testid="console-modal-overlay"/);
  // نافذة التأكيد: صغيرة، تُغلق بالخارج وEscape، وفيها زرّا تأكيد/إلغاء فقط.
  assert.match(ui, /data-testid="confirm-overlay"/);
  assert.match(ui, /data-testid="console-confirm"/);
  assert.match(ui, /data-testid="confirm-accept"/);
  assert.match(ui, /data-testid="confirm-cancel"/);
  // الطبقة: التأكيد أعلى من بوابة الورقة/النافذة ودون عارض المرفقات، فلا يُحجب
  // خلف تفاصيل الحساب (طبقة 60 كانت تحته) ولا يحجب العارض. الأرقام من CSS نفسه.
  assert.match(ui, /className="aani-console-confirm"/);
  assert.equal(ui.includes('zIndex: 60'), false, 'لا طبقة مضمّنة في نافذة التأكيد');
  const consoleCss = readFileSync(
    new URL('../components/console/console.css', import.meta.url),
    'utf8',
  );
  const layerOf = (matcher: RegExp): number => Number(matcher.exec(consoleCss)?.[1] ?? NaN);
  const portalLayer = layerOf(/\.aani-console-portal \{[^}]*z-index:\s*(\d+)/);
  const confirmLayer = layerOf(/\.aani-console-confirm \{[^}]*z-index:\s*(\d+)/);
  const viewerLayer = layerOf(/\.aani-console-viewer \{[^}]*z-index:\s*(\d+)/);
  assert.ok(
    confirmLayer > portalLayer,
    `التأكيد فوق الورقة/النافذة: ${confirmLayer} > ${portalLayer}`,
  );
  assert.ok(confirmLayer < viewerLayer, `التأكيد دون العارض: ${confirmLayer} < ${viewerLayer}`);
  assert.equal(
    (ui.match(/onClick=\{onCancel\}/g) ?? []).length,
    2,
    'الخلفية وزر الإلغاء في نافذة التأكيد',
  );
  // لكل طبقة إغلاقان: النقر على الخلفية (onClick={onClose}) وزر الإغلاق.
  assert.equal(
    (ui.match(/onClick=\{onClose\}/g) ?? []).length,
    4,
    'الخلفية وزر الإغلاق في الورقة والنافذة',
  );
  assert.equal((ui.match(/event\.stopPropagation\(\)/g) ?? []).length, 3);
});

test('الترحيل 20271205000000: التوثيق بلا مانع حماية الهدف وبسبب افتراضي', () => {
  const fix = readFileSync(
    new URL(
      '../../../../supabase/migrations/20271205000000_fix_admin_verify_protected_accounts.sql',
      import.meta.url,
    ),
    'utf8',
  );
  // لا فحص لحماية الهدف داخل مسار التوثيق (الحماية تبقى للحذف والتعطيل).
  assert.doesNotMatch(fix, /protected account: verification changes require an approved policy/);
  assert.doesNotMatch(fix, /_aani_admin_is_protected\(/);
  // الصلاحية والسياق الآمن باقية، والسبب الافتراضي يُمرَّر للتدقيق.
  assert.match(fix, /_aani_admin_require\('admin\.users\.manage'\)/);
  assert.match(fix, /security definer/);
  assert.match(fix, /set search_path = ''/);
  assert.match(fix, /coalesce\(nullif\(btrim\(p_reason\), ''\), 'قرار إداري'\)/);
  assert.match(fix, /_aani_admin_write_audit\(/);
  // المنح بقيت كما هي: authenticated وحده.
  assert.match(fix, /aani_admin_verify_user\(uuid, text\) to authenticated/);
  assert.match(fix, /aani_admin_unverify_user\(uuid, text\) to authenticated/);
});

test('الخيارات الأربعة كلها تُستدعى بالمعرّفات نفسها في القائمة والحالة', () => {
  // معرّفات القائمة هي مصدر الاختبار في Playwright أيضاً.
  assert.deepEqual(
    ACCOUNT_MENU_ENTRIES.map((entry) => `account-menu-${entry.id}`),
    ['account-menu-suspend', 'account-menu-verify', 'account-menu-details', 'account-menu-delete'],
  );
});

test('متغيرات مناطق الأمان على :root وببديل env() في كل استخدام (الورقة خارج شجرة اللوحة)', () => {
  const css = readFileSync(new URL('../components/console/console.css', import.meta.url), 'utf8');

  // التعريف على :root لا على .aani-console-root: الورقة والنافذة بوابة إلى body.
  const rootBlock = css.match(/:root\s*\{[\s\S]*?\n\}/);
  assert.ok(rootBlock, 'كتلة :root موجودة');
  assert.match(rootBlock[0], /--aani-admin-safe-top:\s*env\(safe-area-inset-top, 0px\)/);
  assert.match(rootBlock[0], /--aani-admin-safe-bottom:\s*env\(safe-area-inset-bottom, 0px\)/);

  // ولا تُعرَّف داخل .aani-console-root، فلا يُعتمد عليها للوصول إلى الورقة.
  const panelRoot = css.match(/\.aani-console-root\s*\{[\s\S]*?\n\}/);
  assert.ok(panelRoot, 'كتلة .aani-console-root موجودة');
  assert.doesNotMatch(panelRoot[0], /--aani-admin-safe-top:/);
  assert.doesNotMatch(panelRoot[0], /--aani-admin-safe-bottom:/);

  // كل استخدام يحمل بديلاً صريحاً: القيمة صحيحة حتى لو لم تُورَّث.
  assert.equal(
    (css.match(/var\(--aani-admin-safe-(top|bottom)\)/g) ?? []).length,
    0,
    'لا استخدام بلا بديل env()',
  );
  assert.equal(
    (css.match(/var\(--aani-admin-safe-top, env\(safe-area-inset-top, 0px\)\)/g) ?? []).length,
    4,
    'اللوحة والورقة والنافذة وعارض صورة المرفق',
  );
  assert.equal(
    (css.match(/var\(--aani-admin-safe-bottom, env\(safe-area-inset-bottom, 0px\)\)/g) ?? []).length,
    4,
    'اللوحة والورقة وجسم النافذة وعارض صورة المرفق',
  );

  // حساب الورقة: الحد الأعلى من dvh، والمسافة السفلية من المنطقة الآمنة.
  const sheet = css.match(/\.aani-console-sheet\s*\{[\s\S]*?\n\}/);
  assert.ok(sheet, 'كتلة الورقة موجودة');
  assert.match(sheet[0], /max-height:\s*calc\(100dvh - max\(var\(--aani-admin-safe-top,/);
  assert.match(sheet[0], /padding-bottom:\s*max\(var\(--aani-admin-safe-bottom,/);
  assert.doesNotMatch(sheet[0], /max-height:\s*100vh/, 'dvh لا vh (شريط عنوان iOS)');
});


test('كل قسم فرعي يفتح ويغلق بنفس الخيارات، والحذف آخر خيار دائماً', () => {
  const accounts = readFileSync(
    new URL('../components/console/AccountsSection.tsx', import.meta.url),
    'utf8',
  );
  assert.match(accounts, /import \{ ACCOUNT_MENU_ENTRIES, accountMenuLabel \} from '\.\.\/\.\.\/console\/menu'/);
  assert.match(accounts, /ACCOUNT_MENU_ENTRIES\.map\(\(entry, index\)/);
  // الحذف النهائي في الموضع الأخير، والفاصل قبله فقط.
  assert.match(accounts, /index === ACCOUNT_MENU_ENTRIES\.length - 1 \? <hr className="aani-console-divider" \/>/);
  assert.match(accounts, /data-testid=\{`account-menu-\$\{entry\.id\}`\}/);
  // الخيارات المعطّلة تبقى معطّلة ولا تُستدعى.
  assert.match(accounts, /disabled=\{!entry\.enabled\}/);
});


test('الشارة: عرضها مشروط بحقل verified في UserIdentity وحده', () => {
  const identity = readFileSync(new URL('../../../components/UserIdentity.tsx', import.meta.url), 'utf8');
  // الشرط `=== true` والقيمة الافتراضية false: لا شارة مع false/null/غياب الحقل.
  assert.match(identity, /verified = false/);
  assert.match(identity, /const showBadge = verified === true/);
  assert.match(identity, /showBadge \? \([\s\S]*?<VerifiedBadge \/>[\s\S]*?\) : null/);
  // الشارة تُركَّب مرة واحدة في الاسم، ولا تتكرر.
  assert.equal((identity.match(/<VerifiedBadge \/>/g) ?? []).length, 1);
});


test('تحميل الملف لا يفشل بسبب غياب is_verified وحده، ولا يُخفي أي خطأ آخر', async () => {
  const { PUBLIC_PROFILE_COLUMNS, isMissingVerifiedColumnError, fetchProfileVerification } =
    await import('../../../lib/profileFields');
  const { supabase } = await import('../../../lib/supabase');

  // قائمة الملف لا تطلب العمود: فلا 400 بسبب عمود غير مطبَّق.
  assert.equal(PUBLIC_PROFILE_COLUMNS.includes('is_verified'), false);

  // غياب العمود خطأ متوقع (الترحيل لم يُطبَّق)…
  assert.equal(
    isMissingVerifiedColumnError({ code: '42703', message: 'column profiles.is_verified does not exist' }),
    true,
  );
  assert.equal(
    isMissingVerifiedColumnError({ code: 'PGRST204', message: "Could not find the 'is_verified' column" }),
    true,
  );
  // …ولا يُخلط بأخطاء RLS أو الشبكة أو غيرها.
  assert.equal(
    isMissingVerifiedColumnError({ code: '42501', message: 'permission denied for table profiles' }),
    false,
  );
  assert.equal(isMissingVerifiedColumnError({ code: 'PGRST301', message: 'JWT expired' }), false);
  assert.equal(isMissingVerifiedColumnError({ message: 'TypeError: Failed to fetch' }), false);
  assert.equal(isMissingVerifiedColumnError(null), false);

  const client = supabase as unknown as { from: unknown };
  const original = client.from;
  const stub = (result: { data: unknown; error: unknown }) => {
    client.from = () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => result }) }),
    });
  };
  try {
    // العمود موجود: الحالة الحقيقية.
    stub({ data: { id: 'u1', is_verified: true }, error: null });
    assert.equal(await fetchProfileVerification('u1'), true);
    stub({ data: { id: 'u1', is_verified: false }, error: null });
    assert.equal(await fetchProfileVerification('u1'), false);

    // العمود غائب: الشارة false بلا فشل تحميل.
    stub({ data: null, error: { code: '42703', message: 'column "is_verified" does not exist' } });
    assert.equal(await fetchProfileVerification('u1'), false);

    // أي خطأ آخر: null لا نجاح وهمي.
    stub({ data: null, error: { code: '42501', message: 'permission denied' } });
    assert.equal(await fetchProfileVerification('u1'), null);
    stub({ data: null, error: { message: 'TypeError: Failed to fetch' } });
    assert.equal(await fetchProfileVerification('u1'), null);
  } finally {
    client.from = original;
  }
});

// ——— إخفاء المتابعين: خدمات RPC ———

test('consoleHideFollowLists يرسل userId ويُعيد نتيجة الخادم', async () => {
  let received: unknown = null;
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      assert.equal(name, CONSOLE_HIDE_FOLLOW_LISTS_RPC);
      received = params;
      return { data: { ok: true, hidden: true }, error: null };
    }),
  );
  const result = await consoleHideFollowLists('u-1');
  assert.equal(result.ok, true);
  assert.deepEqual(received, { p_user_id: 'u-1' });
  reset();
});

test('consoleUnhideFollowLists يرسل userId ويُعيد نتيجة الخادم', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async (name) => {
      assert.equal(name, CONSOLE_UNHIDE_FOLLOW_LISTS_RPC);
      return { data: { ok: true, hidden: false }, error: null };
    }),
  );
  const result = await consoleUnhideFollowLists('u-1');
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.data.hidden, false);
  reset();
});

test('consoleFollowListHiddenStatus يقرأ الحالة من الخادم', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async (name) => {
      assert.equal(name, CONSOLE_FOLLOW_LIST_HIDDEN_STATUS_RPC);
      return { data: true, error: null };
    }),
  );
  const result = await consoleFollowListHiddenStatus('u-1');
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.data, true);
  reset();
});

test('consoleHideFollowLists يرفض نتيجة الخادم (fail-closed)', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: { ok: false, error: 'no' }, error: null })));
  const result = await consoleHideFollowLists('u-1');
  assert.equal(result.ok, false);
  reset();
});

// ——— إخفاء المتابعين: تحقق صريح fail-closed لكل دالة ———

const FOLLOW_ACCOUNT_ID = 'a0000000-0000-4000-8000-000000000009';

test('consoleSearchFollowListAccounts يقبل الاستجابة الصحيحة', async () => {
  let received: unknown = null;
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      assert.equal(name, CONSOLE_SEARCH_FOLLOW_LIST_ACCOUNTS_RPC);
      received = params;
      return {
        data: {
          rows: [{
            id: FOLLOW_ACCOUNT_ID,
            username: 'hidden_account',
            full_name: 'حساب مخفي',
            display_name: null,
            avatar_url: null,
            is_hidden: true,
          }],
        },
        error: null,
      };
    }),
  );
  const result = await consoleSearchFollowListAccounts('hidden', 20);
  assert.equal(result.ok, true);
  assert.deepEqual(received, { p_search: 'hidden', p_limit: 20 });
  if (result.ok) {
    assert.equal(result.data.length, 1);
    assert.equal(result.data[0].id, FOLLOW_ACCOUNT_ID);
    assert.equal(result.data[0].is_hidden, true);
  }
  reset();
});

test('consoleSearchFollowListAccounts يرفض خطأ RPC', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: null, error: { message: 'not authorized: admin.users.manage', code: '42501' } })),
  );
  const result = await consoleSearchFollowListAccounts('hidden', 20);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /not authorized/);
  reset();
});

test('consoleSearchFollowListAccounts يرفض البيانات null', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: null, error: null })));
  const result = await consoleSearchFollowListAccounts('hidden', 20);
  assert.equal(result.ok, false);
  reset();
});

test('consoleSearchFollowListAccounts يرفض شكل JSON غير صحيح', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: { rows: 'not-an-array' }, error: null })));
  let result = await consoleSearchFollowListAccounts('hidden', 20);
  assert.equal(result.ok, false);
  reset();

  setAdminPanelSupabaseClient(makeClient(async () => ({ data: [{ id: FOLLOW_ACCOUNT_ID }], error: null })));
  result = await consoleSearchFollowListAccounts('hidden', 20);
  assert.equal(result.ok, false);
  reset();

  setAdminPanelSupabaseClient(makeClient(async () => ({ data: { rows: [{ id: 5, is_hidden: false }] }, error: null })));
  result = await consoleSearchFollowListAccounts('hidden', 20);
  assert.equal(result.ok, false);
  reset();
});

test('consoleSearchFollowListAccounts يرفض صفاً لا يحتوي UUID صالحاً', async () => {
  for (const badId of ['u-1', '', null, 'a0000000-0000-4000-8000-00000000000', 123]) {
    setAdminPanelSupabaseClient(
      makeClient(async () => ({ data: { rows: [{ id: badId, is_hidden: false }] }, error: null })),
    );
    const result = await consoleSearchFollowListAccounts('hidden', 20);
    assert.equal(result.ok, false, `id ${String(badId)} must be rejected`);
    reset();
  }
});

test('consoleSearchFollowListAccounts يرفض is_hidden غير Boolean ولا يحوّل المفقود إلى false', async () => {
  for (const badValue of [null, undefined, 'false', 0, 1, {}]) {
    setAdminPanelSupabaseClient(
      makeClient(async () => ({ data: { rows: [{ id: FOLLOW_ACCOUNT_ID, is_hidden: badValue }] }, error: null })),
    );
    const result = await consoleSearchFollowListAccounts('hidden', 20);
    assert.equal(result.ok, false, `is_hidden ${String(badValue)} must be rejected`);
    reset();
  }
  // صف بلا is_hidden أصلاً: يُرفض ولا يُعتبر false.
  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: { rows: [{ id: FOLLOW_ACCOUNT_ID }] }, error: null })),
  );
  const result = await consoleSearchFollowListAccounts('hidden', 20);
  assert.equal(result.ok, false);
  reset();
});

test('consoleHideFollowLists يرفض استجابة لا تثبت نجاح العملية', async () => {
  const badPayloads: unknown[] = [
    null,
    { ok: true },
    { ok: true, hidden: null },
    { ok: true, hidden: 'true' },
    { ok: true, hidden: false },
    { hidden: true },
    'ok',
  ];
  for (const data of badPayloads) {
    setAdminPanelSupabaseClient(makeClient(async () => ({ data, error: null })));
    const result = await consoleHideFollowLists(FOLLOW_ACCOUNT_ID);
    assert.equal(result.ok, false, `payload ${JSON.stringify(data)} must not prove success`);
    reset();
  }
});

test('consoleUnhideFollowLists يرفض استجابة لا تثبت نجاح العملية', async () => {
  const badPayloads: unknown[] = [
    null,
    { ok: true },
    { ok: true, hidden: null },
    { ok: true, hidden: 'false' },
    { ok: true, hidden: true },
    { hidden: false },
  ];
  for (const data of badPayloads) {
    setAdminPanelSupabaseClient(makeClient(async () => ({ data, error: null })));
    const result = await consoleUnhideFollowLists(FOLLOW_ACCOUNT_ID);
    assert.equal(result.ok, false, `payload ${JSON.stringify(data)} must not prove success`);
    reset();
  }
});

test('consoleHideFollowLists و consoleUnhideFollowLists يرفضان خطأ RPC', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: null, error: { message: 'not authorized: admin.users.manage', code: '42501' } })),
  );
  let result = await consoleHideFollowLists(FOLLOW_ACCOUNT_ID);
  assert.equal(result.ok, false);
  reset();

  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: null, error: { message: 'not authorized: admin.users.manage', code: '42501' } })),
  );
  result = await consoleUnhideFollowLists(FOLLOW_ACCOUNT_ID);
  assert.equal(result.ok, false);
  reset();
});

test('consoleHideFollowLists و consoleUnhideFollowLists يرفضان نتيجة حساب آخر', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: { ok: true, hidden: true, user_id: 'a0000000-0000-4000-8000-000000000010' }, error: null })),
  );
  let result = await consoleHideFollowLists(FOLLOW_ACCOUNT_ID);
  assert.equal(result.ok, false);
  reset();

  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: { ok: true, hidden: false, user_id: 'a0000000-0000-4000-8000-000000000010' }, error: null })),
  );
  result = await consoleUnhideFollowLists(FOLLOW_ACCOUNT_ID);
  assert.equal(result.ok, false);
  reset();
});

test('consoleFollowListHiddenStatus يرفض خطأ RPC و null وغير Boolean', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: null, error: { message: 'not authorized: admin.users.manage', code: '42501' } })),
  );
  let result = await consoleFollowListHiddenStatus(FOLLOW_ACCOUNT_ID);
  assert.equal(result.ok, false);
  reset();

  for (const data of [null, undefined, 'true', 1, {}, []]) {
    setAdminPanelSupabaseClient(makeClient(async () => ({ data, error: null })));
    result = await consoleFollowListHiddenStatus(FOLLOW_ACCOUNT_ID);
    assert.equal(result.ok, false, `status ${JSON.stringify(data)} must be rejected`);
    reset();
  }
});

test('خدمات إخفاء المتابعين ترفض الاستثناء ولا تعرض نجاحاً', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => { throw new Error('network down'); }));
  let result = await consoleHideFollowLists(FOLLOW_ACCOUNT_ID);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /network down/);
  reset();

  setAdminPanelSupabaseClient(makeClient(async () => { throw new Error('network down'); }));
  result = await consoleUnhideFollowLists(FOLLOW_ACCOUNT_ID);
  assert.equal(result.ok, false);
  reset();

  setAdminPanelSupabaseClient(makeClient(async () => { throw new Error('network down'); }));
  result = await consoleFollowListHiddenStatus(FOLLOW_ACCOUNT_ID);
  assert.equal(result.ok, false);
  reset();

  setAdminPanelSupabaseClient(makeClient(async () => { throw new Error('network down'); }));
  result = await consoleSearchFollowListAccounts('hidden', 20);
  assert.equal(result.ok, false);
  reset();
});

