/**
 * اختبارات شاشة الجرد المالي (مرجع للقراءة فقط، للمؤسس المالي).
 *
 * تثبت:
 *   * المحتوى لم يبق في أي ملف عميل: `report.ts` محذوف، ولا نصّ تقرير في الشاشة
 *     أو مكوّن العرض أو النموذج أو الخدمة أو الفهرس أو App أو لوحة المؤسس.
 *   * الوصول: المؤسس المالي وحده مع تحقق خادمي؛ بقية الأدوار تُرفض حتى بفتح
 *     الرابط مباشرة، والانتظار والخطأ fail-closed.
 *   * الجلب عبر دالة Edge وحدها: الشاشة تستدعي fetchPrivateFinancialInventory،
 *     ولا مفتاح خدمة ولا قراءة جدول ولا استدعاء RPC في العميل.
 *   * الحارس المشترك (Deno) يتحقق من الجلسة والدور والصلاحية قبل قراءة الحاوية
 *     الخاصة، ويقرأ بمفتاح الخدمة بعد التحقق وحده.
 *   * لا صلاحية بديلة ولا RBAC جديد، ولا عملية مالية ولا Sandbox في الشاشة.
 *   * المسار مسجّل في App.tsx والمدخل من واجهة المؤسس لا من لوحة إدارة المجتمع.
 *
 * لا يتصل أي اختبار بشبكة ولا بمشروع Supabase: كل شيء قراءة ملفات ومنطق خالص.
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
const PRIVATE_SOURCE = readFileSync(
  new URL('../services/privateReport.ts', import.meta.url),
  'utf8',
);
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
  '#49 Add secure post reports migration',
  'مزود الدفع / Apple IAP',
  'scratchpad/aani-financial-inventory-ar.md',
];

/** كل ملفات TypeScript/TSX في مجلد ما (بلا ملفات الاختبار نفسها). */
function featureFiles(dir: URL, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, dir);
    if (entry.isDirectory()) {
      featureFiles(child, found);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
      // مسار نظام الملفات (لا pathname المشفّر) حتى تُقرأ الأسماء غير اللاتينية.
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

// ——— 1) المحتوى أُزيل من المستودع وحزمة العميل ———

test('محتوى التقرير أُزيل: report.ts لا وجود له ولا استيراد له', () => {
  assert.equal(
    existsSync(new URL('../report.ts', import.meta.url)),
    false,
    'report.ts ما زال موجوداً في المستودع',
  );
  assert.ok(!INDEX_SOURCE.includes("from './report'"), 'الفهرس ما زال يستورد report.ts');
  assert.ok(!INDEX_SOURCE.includes('SECTION_COUNT'), 'الفهرس ما زال يصدّر عدد أقسام التقرير');
});

test('لا نصّ تقرير في أي ملف عميل (كل src: الشاشة والنموذج والخدمة وApp ولوحة المؤسس)', () => {
  // مسح كل ملفات العميل (src كلها، بلا ملفات الاختبار نفسها)، لا الميزة وحدها:
  // فيثبت أن المحتوى لا يمكن استخراجه من ملفات JavaScript المشحونة.
  const sources = featureFiles(new URL('../../../../', import.meta.url));
  assert.ok(sources.length >= 20, 'لم تُقرأ ملفات العميل');
  for (const path of sources) {
    const source = readFileSync(path, 'utf8');
    for (const marker of REPORT_MARKERS) {
      assert.ok(!source.includes(marker), `نصّ التقرير ما زال في ${path}: ${marker}`);
    }
  }
});

// ——— 2) الوصول: المؤسس المالي وحده، خادمياً ———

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
  assert.equal(access({ role: null, permissionGranted: true }).status, 'denied');
  assert.equal(access({ role: 'founder', permissionGranted: false }).status, 'denied');
  const failed = access({ error: new Error('network') });
  assert.equal(failed.status, 'denied');
  if (failed.status === 'denied') {
    assert.match(failed.reason, /تعذّر التحقق خادمياً/);
  }
  assert.equal(access({ roleLoading: true }).status, 'checking');
  assert.equal(access({ permissionLoading: true }).status, 'checking');
});

test('الحارس يستخدم الصلاحية القائمة وآلية المؤسس الموجودة بلا صلاحية بديلة', () => {
  assert.equal(FINANCIAL_INVENTORY_PERMISSION, 'core.founder.financial.read');
  assert.ok(ACCESS_SOURCE.includes("from '../founder/guard'"), 'الحارس لا يستخدم حارس المؤسس القائم');
  assert.ok(ACCESS_SOURCE.includes('isFounderFinancialAllowed'), 'الحارس لا يستخدم isFounderFinancialAllowed');
  assert.ok(PAGE_SOURCE.includes('coreHasPermissionServer'), 'الشاشة لا تتحقق من الصلاحية خادمياً');
  assert.ok(PAGE_SOURCE.includes('FINANCIAL_INVENTORY_PERMISSION'), 'الشاشة لا تستخدم الصلاحية المحكومة');
  for (const forbidden of ['core.founder.treasury', 'treasury.share', 'treasury.read']) {
    assert.ok(!ACCESS_SOURCE.includes(forbidden), `صلاحية بديلة غير مسموحة: ${forbidden}`);
    assert.ok(!PAGE_SOURCE.includes(forbidden), `صلاحية بديلة غير مسموحة: ${forbidden}`);
  }
});

// ——— 3) لا عملية مالية ولا Sandbox ولا قراءة جداول في العميل ———

test('الشاشة والنموذج والخدمة لا تقرأ جداول المال ولا Sandbox ولا تنفّذ عملية', () => {
  const clientSources = [PAGE_SOURCE, PRIVATE_SOURCE, MODEL_SOURCE, REPORT_COMPONENT_SOURCE];
  const forbidden = [
    "from('user_wallets')",
    "from('gift_transactions')",
    "from('wallet_top_ups')",
    "from('gifts')",
    "rpc('aani_send_gift'",
    "rpc('aani_wallet_top_up'",
    'aani_sandbox_',
    'topUpSandbox',
    'sendSandboxGift',
    'grantSandboxCoins',
    'refundSandboxTopUp',
  ];
  for (const source of clientSources) {
    for (const needle of forbidden) {
      assert.ok(!source.includes(needle), `عملية مالية أو Sandbox ممنوعة في العميل: ${needle}`);
    }
  }
  for (const label of ['منح عملات', 'سحب رصيد', 'تحويل أموال', 'شحن الرصيد']) {
    assert.ok(!PAGE_SOURCE.includes(label), `زر مالي ممنوع في الشاشة: ${label}`);
  }
});

// ——— 4) الجلب من دالة Edge وحدها، بلا محتوى بديل ———

test('الشاشة تجلب المحتوى من دالة Edge وحدها بلا مفتاح خدمة ولا قراءة جدول', () => {
  assert.ok(PAGE_SOURCE.includes('fetchPrivateFinancialInventory'), 'الشاشة لا تستدعي الجلب الخاص');
  assert.ok(
    PAGE_SOURCE.includes("from '../services/privateReport'"),
    'الشاشة لا تستخدم خدمة المصدر الخاص',
  );
  assert.ok(
    PRIVATE_SOURCE.includes('functions.invoke(FINANCIAL_INVENTORY_FUNCTION'),
    'الخدمة لا تستدعي دالة Edge',
  );
  assert.ok(PRIVATE_SOURCE.includes("'financial-inventory'"), 'اسم دالة Edge غير موجود');
  assert.ok(!PRIVATE_SOURCE.includes('.from('), 'العميل يقرأ جدولاً');
  assert.ok(!PRIVATE_SOURCE.includes("rpc('"), 'العميل يستدعي RPC');
  assert.ok(!MODEL_SOURCE.includes('.from('), 'النموذج يقرأ جدولاً');
  for (const source of [PAGE_SOURCE, PRIVATE_SOURCE, MODEL_SOURCE, REPORT_COMPONENT_SOURCE]) {
    assert.ok(!/SERVICE_ROLE|service_role/i.test(source), 'مفتاح خدمة في العميل');
  }
  // كل فشل يُعلن صراحةً، ولا محتوى بديل ولا نصّ مخترع.
  assert.ok(PAGE_SOURCE.includes('financial-inventory-unavailable'), 'لا حالة «غير منشور» صريحة');
  assert.ok(PAGE_SOURCE.includes('لا يُعرض أي محتوى بديل'), 'لا إعلان بعدم وجود محتوى بديل');
  assert.ok(!PAGE_SOURCE.includes('FINANCIAL_INVENTORY.title'), 'الشاشة ما زالت تعرض محتوى مضمّناً');
});

// ——— 4ب) CORS وإعداد الدالة وحالة غياب المحتوى ———

test('دالة الجرد معرّفة في config.toml مع verify_jwt = true صراحةً', () => {
  const start = CONFIG_SOURCE.indexOf('[functions.financial-inventory]');
  assert.ok(start >= 0, 'مدخل الدالة غير موجود في config.toml');
  const section = CONFIG_SOURCE.slice(start).split('[functions.')[1] ?? '';
  assert.match(section, /verify_jwt\s*=\s*true/, 'verify_jwt ليس true صراحةً');
});

test('CORS مقيّد بأصل منشور معتمد بلا wildcard', () => {
  assert.ok(
    EDGE_SOURCE.includes('https://aani-social-repair.onrender.com'),
    'الأصل المنشور المعتمد غير مذكور',
  );
  assert.ok(EDGE_SOURCE.includes('INVENTORY_ORIGIN_FORBIDDEN_MESSAGE'), 'لا رفض لأصل غير معتمد');
  assert.ok(
    EDGE_SOURCE.includes('FINANCIAL_INVENTORY_ALLOWED_ORIGINS'),
    'لا نطاقات إضافية معتمدة من البيئة',
  );
  assert.ok(!EDGE_SOURCE.includes('?? "*"'), 'قبول أي Origin ما زال موجوداً');
  assert.ok(
    !EDGE_SOURCE.includes('"Access-Control-Allow-Origin": "*"'),
    'ترويسة CORS بنجمة عامة',
  );
});

test('الشاشة لا تعرض محتوى عند غياب المصدر أو فشل التحقق', () => {
  assert.ok(PAGE_SOURCE.includes('financial-inventory-unavailable'), 'لا حالة عدم توفّر صريحة');
  assert.ok(PAGE_SOURCE.includes('reportError'), 'لا معالجة لفشل المصدر');
  assert.ok(
    PAGE_SOURCE.includes('report ? <InventoryReport {...report} /> : null'),
    'العرض غير محصور بالمحتوى المتحقق',
  );
  assert.ok(PAGE_SOURCE.includes("access.status !== 'allowed'"), 'لا شرط وصول قبل الجلب');
  assert.ok(!PAGE_SOURCE.includes('FINANCIAL_INVENTORY.title'), 'الشاشة ما زالت تعرض محتوى مضمّناً');
});

// ——— 5) الحارس الخادمي (Deno) ———

test('الحارس الخادمي يتحقق من الجلسة والدور والصلاحية قبل قراءة الحاوية الخاصة', () => {
  // مواضع الاستدعاء الفعلية (بالاقتباس) لا أسماء الملفات في التعليقات.
  const roleCheck = EDGE_SOURCE.indexOf('"aani_current_account_role"');
  const permissionCheck = EDGE_SOURCE.indexOf('"aani_has_permission"');
  const storageRead = EDGE_SOURCE.indexOf('/storage/v1/object');
  const unauthorized = EDGE_SOURCE.indexOf('INVENTORY_UNAUTHORIZED_MESSAGE }, 401');
  const configCheck = EDGE_SOURCE.indexOf('INVENTORY_CONFIG_MESSAGE }, 500');

  assert.ok(roleCheck >= 0, 'الحارس لا يقرأ الدور خادمياً');
  assert.ok(permissionCheck > roleCheck, 'الصلاحية تُفحص قبل الدور');
  assert.ok(
    unauthorized >= 0 && configCheck > unauthorized,
    'الهوية تُفحص قبل الإعداد، وغياب الرمز يُرفض قبل أي نداء',
  );
  assert.ok(unauthorized < roleCheck, 'غياب الجلسة لا يُرفض قبل أي نداء');
  assert.ok(storageRead > permissionCheck, 'قراءة الحاوية الخاصة قبل التحقق');
  assert.ok(EDGE_SOURCE.includes('"founder"'), 'الدور founder غير مفحوص خادمياً');
  assert.ok(EDGE_SOURCE.includes('permission.data !== true'), 'الصلاحية غير مفحوصة خادمياً');
  assert.ok(
    EDGE_SOURCE.includes('SUPABASE_SERVICE_ROLE_KEY'),
    'مفتاح الخدمة غير مقروء في بيئة الدالة',
  );
  assert.ok(
    EDGE_SOURCE.includes('founder-financial-inventory'),
    'الحاوية الافتراضية غير خاصة أو تغيّرت',
  );
  assert.ok(EDGE_SOURCE.includes('report.json'), 'اسم الملف الافتراضي مفقود');
  assert.ok(EDGE_SOURCE.includes('no-store'), 'الرد بلا منع تخزين مؤقت');
  for (const marker of REPORT_MARKERS) {
    assert.ok(!EDGE_SOURCE.includes(marker), `نصّ التقرير في الحارس الخادمي: ${marker}`);
  }
});

// ——— 6) المسار والمدخل ———

test('المسار مسجّل في App.tsx ويستخدم الشاشة', () => {
  assert.ok(
    /<Route path="\/core\/founder\/financial-inventory">/.test(APP_SOURCE),
    'المسار غير مسجّل في App.tsx',
  );
  assert.ok(APP_SOURCE.includes('FinancialInventoryPage'), 'الشاشة غير مستوردة في App.tsx');
  assert.ok(
    APP_SOURCE.indexOf('/core/founder/financial-inventory') <
      APP_SOURCE.indexOf('<Route path="/core/founder">'),
    'ترتيب المسارات يجعل الأخ الأعم مطابقاً قبل الأخص',
  );
});

test('المدخل من واجهة المؤسس المالية لا من لوحة إدارة المجتمع', () => {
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
  assert.ok(
    !adminPanel.includes('financial-inventory'),
    'شاشة الجرد مرتبطة بلوحة إدارة المجتمع — ممنوع',
  );
});
