/**
 * اختبارات شاشة الجرد المالي (مرجع للقراءة فقط، للمؤسس المالي).
 *
 * تثبت: غياب المحتوى من كل ملفات العميل، ومصفوفة الوصول، والجلب عبر دالة Edge
 * وحدها، و`verify_jwt = true`، وتقييد CORS، وعدم عرض محتوى عند غياب المصدر،
 * وغياب مفتاح الخدمة وقراءة الجداول، والمسار والمدخل.
 */

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  FINANCIAL_INVENTORY_PERMISSION,
  coreRoleLabel,
  decideFinancialInventoryAccess,
  type FinancialInventoryAccessInput,
} from '../access';

const PAGE_SOURCE = readFileSync(
  new URL('../components/FinancialInventoryPage.tsx', import.meta.url),
  'utf8',
);
const REPORT_COMPONENT_SOURCE = readFileSync(
  new URL('../components/InventoryReport.tsx', import.meta.url),
  'utf8',
);
const MODEL_SOURCE = readFileSync(new URL('../reportModel.ts', import.meta.url), 'utf8');
const PRIVATE_SOURCE = readFileSync(new URL('../services/privateReport.ts', import.meta.url), 'utf8');
const INDEX_SOURCE = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
const ACCESS_SOURCE = readFileSync(new URL('../access.ts', import.meta.url), 'utf8');
const EDGE_SOURCE = readFileSync(
  new URL('../../../../../supabase/functions/_shared/financialInventory.ts', import.meta.url),
  'utf8',
);
const CONFIG_SOURCE = readFileSync(
  new URL('../../../../../supabase/config.toml', import.meta.url),
  'utf8',
);
const APP_SOURCE = readFileSync(new URL('../../../../App.tsx', import.meta.url), 'utf8');
const FOUNDER_SOURCE = readFileSync(
  new URL('../../components/FounderPanel.tsx', import.meta.url),
  'utf8',
);

/** عبارات لا توجد إلا في محتوى تقرير الجرد القديم: وجودها = المحتوى ما زال مسرّباً. */
const REPORT_MARKERS = [
  'جرد النظام المالي في Aani Social',
  '460c08e',
  'aani_treasury_require',
  'مزود الدفع / Apple IAP',
  'scratchpad/aani-financial-inventory-ar.md',
];

/** كل ملفات TypeScript/TSX في مجلد ما (بلا ملفات الاختبار نفسها). */
function sourceFiles(dir: URL, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, dir);
    if (entry.isDirectory()) {
      sourceFiles(child, found);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
      found.push(fileURLToPath(child));
    }
  }
  return found;
}

function access(overrides: Partial<FinancialInventoryAccessInput>) {
  return decideFinancialInventoryAccess({
    role: 'founder',
    permissionGranted: true,
    roleLoading: false,
    permissionLoading: false,
    error: null,
    ...overrides,
  });
}

test('report.ts غير موجود ولا استيراد له، ولا نصّ تقرير في أي ملف عميل', () => {
  assert.equal(existsSync(new URL('../report.ts', import.meta.url)), false, 'report.ts ما زال موجوداً');
  assert.ok(!INDEX_SOURCE.includes("from './report'"), 'الفهرس يستورد report.ts');
  const sources = sourceFiles(new URL('../../../../', import.meta.url));
  assert.ok(sources.length >= 20, 'لم تُقرأ ملفات العميل');
  for (const path of sources) {
    const source = readFileSync(path, 'utf8');
    for (const marker of REPORT_MARKERS) {
      assert.ok(!source.includes(marker), `نصّ التقرير في ${path}: ${marker}`);
    }
  }
});

test('المؤسس المالي مع تحقق خادمي وحده يفتح الشاشة', () => {
  assert.equal(access({ role: 'founder', permissionGranted: true }).status, 'allowed');
});

test('بقية الأدوار لا تفتح الشاشة حتى مع نتيجة صلاحية من الخادم', () => {
  for (const role of ['admin', 'official', 'user'] as const) {
    const decision = access({ role, permissionGranted: true });
    assert.equal(decision.status, 'denied', `${role} يجب أن يُرفض`);
    if (decision.status === 'denied') {
      assert.ok(decision.reason.includes(coreRoleLabel(role)), `سبب الرفض لا يذكر الدور: ${role}`);
    }
  }
});

test('غياب الدور أو الصلاحية أو الجلسة أو خطأ التحقق = رفض (fail-closed)', () => {
  assert.equal(access({ role: null }).status, 'denied');
  assert.equal(access({ role: 'founder', permissionGranted: false }).status, 'denied');
  const failed = access({ error: new Error('network') });
  assert.equal(failed.status, 'denied');
  if (failed.status === 'denied') assert.match(failed.reason, /تعذّر التحقق خادمياً/);
  assert.equal(access({ roleLoading: true }).status, 'checking');
  assert.equal(access({ permissionLoading: true }).status, 'checking');
});

test('الصفحة تجلب عبر دالة Edge وحدها بلا مفتاح خدمة ولا قراءة جدول', () => {
  assert.equal(FINANCIAL_INVENTORY_PERMISSION, 'core.founder.financial.read');
  assert.ok(PAGE_SOURCE.includes('fetchPrivateFinancialInventory'), 'الشاشة لا تستدعي الجلب الخاص');
  assert.ok(PAGE_SOURCE.includes("from '../services/privateReport'"), 'الشاشة لا تستخدم خدمة المصدر');
  assert.ok(PRIVATE_SOURCE.includes('functions.invoke(FINANCIAL_INVENTORY_FUNCTION'), 'الخدمة لا تستدعي دالة Edge');
  for (const source of [PAGE_SOURCE, PRIVATE_SOURCE, MODEL_SOURCE, REPORT_COMPONENT_SOURCE]) {
    assert.ok(!/SERVICE_ROLE|service_role/i.test(source), 'مفتاح خدمة في العميل');
    assert.ok(!source.includes('.from('), 'قراءة جدول في العميل');
    assert.ok(!source.includes("rpc('"), 'استدعاء RPC في العميل');
  }
});

test('دالة الجرد معرّفة في config.toml مع verify_jwt = true صراحةً', () => {
  const start = CONFIG_SOURCE.indexOf('[functions.financial-inventory]');
  assert.ok(start >= 0, 'مدخل الدالة غير موجود في config.toml');
  const section = CONFIG_SOURCE.slice(start).split('[functions.')[1] ?? '';
  assert.match(section, /verify_jwt\s*=\s*true/, 'verify_jwt ليس true صراحةً');
});

test('CORS مقيّد بأصل منشور معتمد بلا wildcard', () => {
  assert.ok(EDGE_SOURCE.includes('https://aani-social-repair.onrender.com'), 'الأصل المعتمد غير مذكور');
  assert.ok(EDGE_SOURCE.includes('INVENTORY_ORIGIN_FORBIDDEN_MESSAGE'), 'لا رفض لأصل غير معتمد');
  assert.ok(EDGE_SOURCE.includes('FINANCIAL_INVENTORY_ALLOWED_ORIGINS'), 'لا نطاقات إضافية من البيئة');
  assert.ok(!EDGE_SOURCE.includes('?? "*"'), 'قبول أي Origin ما زال موجوداً');
  assert.ok(!EDGE_SOURCE.includes('"Access-Control-Allow-Origin": "*"'), 'ترويسة CORS بنجمة عامة');
});

test('الشاشة لا تعرض محتوى عند غياب المصدر أو فشل التحقق', () => {
  assert.ok(PAGE_SOURCE.includes('financial-inventory-unavailable'), 'لا حالة عدم توفّر صريحة');
  assert.ok(PAGE_SOURCE.includes('reportError'), 'لا معالجة لفشل المصدر');
  assert.ok(
    PAGE_SOURCE.includes('report ? <InventoryReport {...report} /> : null'),
    'العرض غير محصور بالمحتوى المتحقق',
  );
  assert.ok(PAGE_SOURCE.includes("access.status !== 'allowed'"), 'لا شرط وصول قبل الجلب');
  assert.ok(!PAGE_SOURCE.includes('FINANCIAL_INVENTORY.title'), 'الشاشة تعرض محتوى مضمّناً');
});

test('الحارس الخادمي يتحقق من الجلسة والدور والصلاحية قبل قراءة الحاوية الخاصة', () => {
  const roleCheck = EDGE_SOURCE.indexOf('"aani_current_account_role"');
  const permissionCheck = EDGE_SOURCE.indexOf('"aani_has_permission"');
  const storageRead = EDGE_SOURCE.indexOf('/storage/v1/object');
  const unauthorized = EDGE_SOURCE.indexOf('INVENTORY_UNAUTHORIZED_MESSAGE }, 401');
  const configCheck = EDGE_SOURCE.indexOf('INVENTORY_CONFIG_MESSAGE }, 500');

  assert.ok(roleCheck >= 0, 'الحارس لا يقرأ الدور خادمياً');
  assert.ok(permissionCheck > roleCheck, 'الصلاحية تُفحص قبل الدور');
  assert.ok(unauthorized >= 0 && configCheck > unauthorized, 'الهوية تُفحص قبل الإعداد');
  assert.ok(unauthorized < roleCheck, 'غياب الجلسة لا يُرفض قبل أي نداء');
  assert.ok(storageRead > permissionCheck, 'قراءة الحاوية الخاصة قبل التحقق');
  assert.ok(EDGE_SOURCE.includes('"founder"'), 'الدور founder غير مفحوص خادمياً');
  assert.ok(EDGE_SOURCE.includes('permission.data !== true'), 'الصلاحية غير مفحوصة خادمياً');
  assert.ok(EDGE_SOURCE.includes('SUPABASE_SERVICE_ROLE_KEY'), 'مفتاح الخدمة غير مقروء في بيئة الدالة');
  assert.ok(EDGE_SOURCE.includes('founder-financial-inventory'), 'الحاوية الافتراضية غير خاصة');
  assert.ok(EDGE_SOURCE.includes('report.json'), 'اسم الملف الافتراضي مفقود');
  assert.ok(EDGE_SOURCE.includes('no-store'), 'الرد بلا منع تخزين مؤقت');
  for (const marker of REPORT_MARKERS) {
    assert.ok(!EDGE_SOURCE.includes(marker), `نصّ التقرير في الحارس: ${marker}`);
  }
});

test('المسار مسجّل في App.tsx والمدخل من واجهة المؤسس المالية', () => {
  assert.ok(
    /<Route path="\/core\/founder\/financial-inventory">/.test(APP_SOURCE),
    'المسار غير مسجّل في App.tsx',
  );
  assert.ok(APP_SOURCE.includes('FinancialInventoryPage'), 'الشاشة غير مستوردة في App.tsx');
  assert.ok(
    FOUNDER_SOURCE.includes("navigate('/core/founder/financial-inventory')"),
    'لا مدخل إلى شاشة الجرد من واجهة المؤسس',
  );
  const financialBlock = FOUNDER_SOURCE.indexOf('isFinancialAllowed && (');
  const entry = FOUNDER_SOURCE.indexOf("navigate('/core/founder/financial-inventory')");
  assert.ok(financialBlock >= 0 && entry > financialBlock, 'المدخل خارج بطاقة المؤسس المالية');
  const adminPanel = readFileSync(
    new URL('../../../../features/admin-panel/components/console/ConsoleShell.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(!adminPanel.includes('financial-inventory'), 'شاشة الجرد مرتبطة بلوحة إدارة المجتمع');
});
