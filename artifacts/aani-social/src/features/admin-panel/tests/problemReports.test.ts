/**
 * اختبارات بلاغات المشاكل — بلا شبكة وبلا قاعدة حقيقية.
 *
 * يثبت: القسم مستقل عن بلاغات المنشورات، والمفتاح الجديد مستقل عن
 * admin.reports.review، ومدخل الإرسال يرسل من داخل التطبيق بلا mailto،
 * وزر واحد، والصورة تحت الوصف، والتحقق من الوصف والحجم والنوع، ومنع
 * التكرار، والحماية الخادمية في الترحيل والخدمة، وعدم منح صلاحيات مالية.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  ADMIN_DELEGABLE_PERMISSIONS,
  ADMIN_PERMISSION_BY_KEY,
  ADMIN_PERMISSIONS,
  adminIsDelegable,
} from '../permissions/catalog';
import { PERMISSION_SECTIONS, ROLE_PERMISSION_GROUPS } from '../console/format';
import { CONSOLE_SECTIONS } from '../console/sections';

const CONSOLE_SOURCE = readFileSync(new URL('../components/console/ConsoleShell.tsx', import.meta.url), 'utf8');
const SECTION_SOURCE = readFileSync(new URL('../components/console/ProblemReportsSection.tsx', import.meta.url), 'utf8');
const SERVICE_SOURCE = readFileSync(new URL('../services/console.ts', import.meta.url), 'utf8');
const PROFILE_SOURCE = readFileSync(new URL('../../../pages/ProfilePage.tsx', import.meta.url), 'utf8');
const MIGRATION_SOURCE = readFileSync(
  new URL('../../../../supabase/migrations/20280105000000_aani_problem_reports.sql', import.meta.url),
  'utf8',
);

test('مفتاح بلاغات المشاكل مستقل عن بلاغات المنشورات وقابل للتفويض دون مال', () => {
  const definition = ADMIN_PERMISSION_BY_KEY.get('admin.problem_reports.read');
  assert.ok(definition, 'المفتاح غير موجود في الكتالوج');
  assert.equal(definition?.label, 'قراءة بلاغات المشاكل');
  assert.equal(definition?.capability, 'admin');
  assert.notEqual(definition?.key, 'admin.reports.review');
  assert.equal(adminIsDelegable('admin.problem_reports.read'), true);
  assert.equal(ADMIN_DELEGABLE_PERMISSIONS.has('admin.problem_reports.read'), true);
  for (const def of ADMIN_PERMISSIONS) {
    assert.ok(def.capability === 'admin' || def.capability === 'financial', 'لا نطاق ثالث');
  }
});

test('قسم مستقل في شاشة الصلاحيات الفردية وفي قائمة أقسام اللوحة', () => {
  const group = ROLE_PERMISSION_GROUPS.find((item) => item.id === 'problem-reports');
  assert.ok(group, 'مجموعة الصلاحيات الفردية غير موجودة');
  assert.deepEqual(group?.permissions, ['admin.problem_reports.read']);
  assert.equal(ROLE_PERMISSION_GROUPS.length, 9);

  const sections = PERMISSION_SECTIONS.filter((section) => section.id === 'problem-reports');
  assert.equal(sections.length, 1);
  assert.deepEqual(sections[0]?.permissions, ['admin.problem_reports.read']);
  assert.equal(PERMISSION_SECTIONS.length, 11);

  const consoleSection = CONSOLE_SECTIONS.find((section) => section.id === 'problem-reports');
  assert.ok(consoleSection, 'قسم اللوحة غير موجود');
  assert.equal(consoleSection?.label, 'بلاغات المشاكل');
  assert.equal(consoleSection?.permission, 'admin.problem_reports.read');
  assert.equal(consoleSection?.order, 9);
  assert.equal(CONSOLE_SECTIONS.length, 9);
});

test('شاشة اللوحة تقرأ البلاغات وتحميها بالصلاحية خادمياً', () => {
  assert.ok(CONSOLE_SOURCE.includes("import ProblemReportsSection from './ProblemReportsSection'"));
  assert.ok(CONSOLE_SOURCE.includes("<ProblemReportsSection panel={panel} />"));
  assert.ok(SECTION_SOURCE.includes("panel.hasPermission('admin.problem_reports.read')"));
  assert.ok(SECTION_SOURCE.includes('consoleProblemReports('));
  assert.ok(SECTION_SOURCE.includes('consoleProblemReportImageUrl('));
  assert.ok(SECTION_SOURCE.includes('تفاصيل بلاغ المشكلة'));
  assert.ok(SECTION_SOURCE.includes('تاريخ الإرسال'));
  assert.ok(!SECTION_SOURCE.includes('reportsSection'), 'لا خلط مع قسم بلاغات المنشورات');
});

test('خدمة اللوحة تستدعي RPCs خادمية وروابط موقّعة من حاوية خاصة', () => {
  assert.ok(SERVICE_SOURCE.includes("CONSOLE_PROBLEM_REPORTS_RPC = 'aani_admin_problem_reports'"));
  assert.ok(SERVICE_SOURCE.includes("CONSOLE_PROBLEM_REPORT_DETAILS_RPC = 'aani_admin_problem_report_details'"));
  assert.ok(SERVICE_SOURCE.includes(".from('problem-reports')"));
  assert.ok(SERVICE_SOURCE.includes('createSignedUrl(imagePath, 60)'));
  assert.ok(!SERVICE_SOURCE.includes("from('reports')"), 'لا يقرأ بلاغات المنشورات');
});

test('نموذج الإبلاغ يرسل من داخل التطبيق بلا mailto وبزر واحد', () => {
  assert.ok(PROFILE_SOURCE.includes('وصف المشكلة'));
  assert.ok(PROFILE_SOURCE.includes('submitProblemReport'));
  assert.ok(PROFILE_SOURCE.includes("supabase.rpc('aani_problem_report_submit'"));
  assert.ok(PROFILE_SOURCE.includes('.from(PROBLEM_REPORT_BUCKET)'));
  assert.ok(!PROFILE_SOURCE.includes('mailto:'), 'لا فتح تطبيق البريد');
  assert.ok(!PROFILE_SOURCE.includes('openSupportEmailDraft'), 'أُزيل مسار البريد');

  const form = PROFILE_SOURCE.slice(
    PROFILE_SOURCE.indexOf("settingsScreen === 'report'"),
    PROFILE_SOURCE.indexOf("settingsScreen === 'faq'"),
  );
  assert.equal((form.match(/'إرسال'/g) ?? []).length, 1, 'زر إرسال واحد فقط');
  const textarea = form.indexOf('support-report-description');
  const image = form.indexOf('support-report-image');
  assert.ok(textarea >= 0 && image > textarea, 'اختيار الصورة يجب أن يكون أسفل الوصف');

  // التجهيز: الصورة تُضغط بالمنظومة المركزية قبل الرفع، والمسار والامتداد
  // ونوع المحتوى من الصيغة الناتجة، ومنع التكرار بمرحلة واحدة.
  assert.ok(PROFILE_SOURCE.includes('compressImage('));
  assert.ok(PROFILE_SOURCE.includes('PROBLEM_REPORT_IMAGE_PRESET'));
  assert.ok(PROFILE_SOURCE.includes('prepareSupportReportImage('));
  assert.ok(PROFILE_SOURCE.includes('problemReportImageFormat('));
  assert.ok(PROFILE_SOURCE.includes('problemReportImageContentType('));
  assert.ok(PROFILE_SOURCE.includes('buildProblemReportImagePath('));
  assert.ok(PROFILE_SOURCE.includes('resolveProblemReportImage('));
  assert.ok(PROFILE_SOURCE.includes('PROBLEM_REPORT_MESSAGES.sent'));
  assert.ok(PROFILE_SOURCE.includes('supportReportStage'));
  assert.ok(PROFILE_SOURCE.includes('supportReportBusy'));
  assert.ok(PROFILE_SOURCE.includes('supportReportSent'));
  assert.ok(PROFILE_SOURCE.includes('جارٍ تجهيز الصورة'));
  // لا بلاغ بصورة وهمية: المسار يُصفَّر عند فشل الرفع قبل طرح الخطأ.
  assert.ok(PROFILE_SOURCE.includes('imagePath = null;'));
});

test('الترحيل: جدول مستقل، RLS، صلاحية جديدة، ورفض غير المصرح', () => {
  assert.ok(MIGRATION_SOURCE.includes('create table if not exists public.aani_problem_reports'));
  assert.ok(!MIGRATION_SOURCE.includes('create table public.reports'));
  assert.ok(MIGRATION_SOURCE.includes("check (status in ('new', 'in_review', 'resolved', 'rejected'))"));
  assert.ok(MIGRATION_SOURCE.includes('between 5 and 2000'));
  assert.ok(MIGRATION_SOURCE.includes("'admin.problem_reports.read'"));
  assert.ok(MIGRATION_SOURCE.includes('perform public._aani_admin_require'));
  assert.ok(MIGRATION_SOURCE.includes('enable row level security'));
  assert.ok(MIGRATION_SOURCE.includes('using (auth.uid() = user_id)'));
  assert.ok(MIGRATION_SOURCE.includes("raise exception 'AANI_PROBLEM_REPORT_IMAGE_FORBIDDEN'"));
  assert.ok(MIGRATION_SOURCE.includes("from public, anon, authenticated"));
  assert.ok(MIGRATION_SOURCE.includes("grant execute on function public.aani_problem_report_submit"));
  assert.ok(MIGRATION_SOURCE.includes("false"));
  assert.ok(MIGRATION_SOURCE.includes('5242880'));
  assert.ok(MIGRATION_SOURCE.includes("'problem-reports'"));
  assert.ok(!MIGRATION_SOURCE.includes('financial.problem', 'لا صلاحية مالية جديدة'));
});


test('الإداري لا يقرأ بلاغات المشاكل تلقائياً، والمنح والسحب فرديان', () => {
  const adminStart = MIGRATION_SOURCE.indexOf("when 'admin' then array[");
  const officialStart = MIGRATION_SOURCE.indexOf("when 'official' then array[");
  assert.ok(adminStart > 0 && officialStart > adminStart, 'قائمة الإداريين غير موجودة');
  const adminDefaults = MIGRATION_SOURCE.slice(adminStart, officialStart);
  assert.ok(
    !adminDefaults.includes('admin.problem_reports.read'),
    'المفتاح يجب ألّا يُمنح افتراضياً لجميع الإداريين',
  );
  assert.ok(adminDefaults.includes("'admin.reports.review'"), 'بقية الصلاحيات تغيّرت');

  // تبقى قابلة للتفويض فردياً عبر قائمة التفويض + الصلاحيات الاختيارية.
  assert.ok(MIGRATION_SOURCE.includes('_aani_admin_opt_in_permissions'));
  assert.ok(MIGRATION_SOURCE.includes('_aani_admin_is_opt_in'));
  assert.ok(MIGRATION_SOURCE.includes('_aani_admin_delegable_permissions'));
  assert.ok(MIGRATION_SOURCE.includes('select opted.permission'));
  assert.ok(MIGRATION_SOURCE.includes('union'));

  // التحقق: لا افتراضي للاختياري، والمنح الأول ممكن لحامل إدارة الأدوار.
  assert.ok(MIGRATION_SOURCE.includes('if public._aani_admin_is_opt_in(p_permission) then'));
  assert.ok(MIGRATION_SOURCE.includes('return false;'));
  assert.ok(MIGRATION_SOURCE.includes('and not public._aani_admin_is_opt_in(p_permission)'));
  assert.ok(MIGRATION_SOURCE.includes('aani_admin_grant_permission'));
});
