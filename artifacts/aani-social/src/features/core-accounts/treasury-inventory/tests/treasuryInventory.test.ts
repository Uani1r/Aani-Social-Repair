/**
 * اختبارات شاشة الجرد المالي (مرجع للقراءة فقط).
 *
 * تثبت:
 *   * التقرير 11 قسماً بلا تكرار، وكل جدول صالح العرض، والحقائق والأسماء
 *     والمسارات منقولة بلا اختراع (توجد نصوصها الفعلية).
 *   * الوصول: المؤسس المالي وحده مع تحقق خادمي؛ بقية الأدوار تُرفض حتى بفتح
 *     الرابط مباشرة، والانتظار والفشل fail-closed.
 *   * لا عملية مالية ولا قراءة جداول المال ولا Sandbox في الشاشة أو الحارس،
 *     ولا صلاحية بديلة: الصلاحية القائمة core.founder.financial.read فقط.
 *   * المسار مسجّل في App.tsx، والمدخل من واجهة المؤسس المالية لا من لوحة
 *     إدارة المجتمع.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  FINANCIAL_INVENTORY,
  FINANCIAL_INVENTORY_SECTION_COUNT,
  type InventoryBlock,
  type InventorySection,
} from '../report';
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
const ACCESS_SOURCE = readFileSync(new URL('../access.ts', import.meta.url), 'utf8');
const REPORT_SOURCE = readFileSync(new URL('../report.ts', import.meta.url), 'utf8');
const APP_SOURCE = readFileSync(new URL('../../../../App.tsx', import.meta.url), 'utf8');
const FOUNDER_SOURCE = readFileSync(
  new URL('../../components/FounderPanel.tsx', import.meta.url),
  'utf8',
);

/** كل النصوص في التقرير مسطّحة (للفحص). */
function allText(blocks: ReadonlyArray<InventoryBlock>): string {
  const parts: string[] = [];
  for (const block of blocks) {
    switch (block.kind) {
      case 'paragraph':
      case 'callout':
      case 'code':
        parts.push(block.text);
        break;
      case 'bullets':
      case 'ordered':
        parts.push(...block.items);
        break;
      case 'table':
        parts.push(...block.columns);
        for (const row of block.rows) parts.push(...row);
        if (block.note) parts.push(block.note);
        break;
      default:
        break;
    }
  }
  return parts.join('\n');
}

const SECTIONS = FINANCIAL_INVENTORY.sections;
const FULL_TEXT = SECTIONS.map((section) => allText(section.blocks)).join('\n');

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

function sectionById(id: string): InventorySection {
  const section = SECTIONS.find((entry) => entry.id === id);
  assert.ok(section, `قسم مفقود: ${id}`);
  return section;
}

// ——— 1) بنية التقرير ———

test('التقرير 11 قسماً بمعرّفات فريدة وبلا كتل فارغة', () => {
  assert.equal(FINANCIAL_INVENTORY_SECTION_COUNT, 11);
  assert.equal(SECTIONS.length, 11);
  const ids = new Set(SECTIONS.map((section) => section.id));
  assert.equal(ids.size, SECTIONS.length, 'معرّف قسم مكرر');
  for (const section of SECTIONS) {
    assert.ok(section.title.trim().length > 0, `قسم بلا عنوان: ${section.id}`);
    assert.ok(section.blocks.length > 0, `قسم بلا محتوى: ${section.id}`);
    for (const block of section.blocks) {
      if (block.kind === 'table') {
        assert.ok(block.columns.length > 0, `جدول بلا أعمدة: ${section.id}`);
        for (const row of block.rows) {
          assert.equal(
            row.length,
            block.columns.length,
            `صف بعدد أعمدة مختلف في ${section.id}: ${row.join(' | ')}`,
          );
        }
      }
      if (block.kind === 'bullets' || block.kind === 'ordered') {
        assert.ok(block.items.length > 0, `قائمة فارغة: ${section.id}`);
      }
    }
  }
});

test('جدول النواقص يصنّف السحوبات والتحويلات والمركز والـ Sandbox كما في الجرد', () => {
  const gaps = sectionById('gaps');
  const table = gaps.blocks.find((block) => block.kind === 'table');
  if (!table || table.kind !== 'table') {
    assert.fail('جدول النواقص مفقود من قسم gaps');
  }
  const rows = new Map(table.rows.map((row) => [row[0], row[1]]));

  assert.match(rows.get('السحوبات') ?? '', /غير موجودة/);
  assert.match(rows.get('التحويلات بين المستخدمين') ?? '', /غير موجودة/);
  assert.match(rows.get('الإيرادات والعمولات') ?? '', /غير موجودة/);
  assert.match(rows.get('مزود الدفع \/ Apple IAP') ?? '', /غير موجود/);
  assert.match(rows.get('مركز الخزينة (واجهة)') ?? '', /غير موجودة/);
  assert.match(rows.get('Sandbox') ?? '', /موجودة وتعمل/);
  assert.match(rows.get('رصيد العملات الحقيقي') ?? '', /جزئياً/);
  assert.match(rows.get('شحن الرصيد الحقيقي') ?? '', /معطّلة/);
});

test('أسماء الجداول والدوال والمسارات منقولة كما هي بلا تغيير', () => {
  const required = [
    'public.user_wallets',
    'public.gift_transactions',
    'public.gifts',
    'public.wallet_top_ups',
    'aani_send_gift',
    'aani_user_popularity',
    'aani_can_read_received_gifts',
    'aani_wallet_top_up',
    'aani_admin_actor',
    'aani_admin_has_permission',
    'aani_current_account_role',
    'aani_sandbox_is_founder',
    'sandbox.founders',
    'sandbox.ledger',
    '20261124181406_aani_gifts_popularity_final.sql',
    '20270305000001_aani_wallet_top_up.sql',
    '20270306000001_aani_sandbox_financial.sql',
    'src/features/core-accounts/components/FounderPanel.tsx',
    '/core/treasury',
    '/admin/sandbox',
    'financial_ledger',
    'aani_treasury_overview()',
    'aani_treasury_require()',
  ];
  for (const name of required) {
    assert.ok(FULL_TEXT.includes(name), `اسم مفقود من التقرير: ${name}`);
  }
  // لا رقم مخترع: التقرير يستند إلى أرقام الجرد المذكورة فقط.
  for (const fact of ['460c08e', '#49', 'المصدر']) {
    assert.ok(FULL_TEXT.includes(fact) || REPORT_SOURCE.includes(fact), `حقيقة مفقودة: ${fact}`);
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
  assert.ok(
    PAGE_SOURCE.includes('FINANCIAL_INVENTORY_PERMISSION'),
    'الشاشة لا تستخدم الصلاحية المحكومة',
  );
  // لا صلاحية بديلة تُنشأ لهذه الشاشة:
  for (const forbidden of ['core.founder.treasury', 'treasury.share', 'treasury.read']) {
    assert.ok(!ACCESS_SOURCE.includes(forbidden), `صلاحية بديلة غير مسموحة: ${forbidden}`);
    assert.ok(!PAGE_SOURCE.includes(forbidden), `صلاحية بديلة غير مسموحة: ${forbidden}`);
  }
});

// ——— 3) لا عملية مالية ولا Sandbox في الشاشة ———

test('الشاشة والحارس لا يقرآن جداول المال ولا Sandbox ولا ينفّذان عملية', () => {
  // التقرير نفسه يذكر Sandbox كحقيقة في الجرد؛ الفحص هنا على الشاشة والحارس
  // وعلى أي استدعاء فعلي، لا على نصّ التقرير المرجعي.
  const executableSources = [PAGE_SOURCE, ACCESS_SOURCE];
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
  for (const source of executableSources) {
    for (const needle of forbidden) {
      assert.ok(!source.includes(needle), `عملية مالية أو Sandbox ممنوعة في الشاشة: ${needle}`);
    }
  }
  // التقرير نفسه لا يستدعي شيئاً: لا استيراد Supabase ولا rpc في نصّه.
  assert.ok(!REPORT_SOURCE.includes("rpc('"), 'التقرير يستدعي RPC — ممنوع');
  assert.ok(!REPORT_SOURCE.includes("from('"), 'التقرير يقرأ جدولاً — ممنوع');
  // لا زر يمنح/يسحب/يحوّل أموالاً في الشاشة.
  for (const label of ['منح عملات', 'سحب رصيد', 'تحويل أموال', 'شحن الرصيد']) {
    assert.ok(!PAGE_SOURCE.includes(label), `زر مالي ممنوع في الشاشة: ${label}`);
  }
});

// ——— 4) المسار والمدخل ———

test('المسار مسجّل في App.tsx ويستخدم الشاشة المرجعية', () => {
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
  // لا مدخل للشاشة من لوحة الإدارة المجتمعية.
  const adminPanel = readFileSync(
    new URL('../../../../features/admin-panel/components/console/ConsoleShell.tsx', import.meta.url),
    'utf8',
  );
  assert.ok(
    !adminPanel.includes('financial-inventory'),
    'شاشة الجرد مرتبطة بلوحة إدارة المجتمع — ممنوع',
  );
});

// ——— 5) العرض: عنوان ومصدر ومرجع ———

test('الترويسة تعلن المرجعية وعدم اكتمال الخزينة', () => {
  assert.ok(FINANCIAL_INVENTORY.title.includes('مرجعية'));
  assert.ok(FINANCIAL_INVENTORY.subtitle.includes('للقراءة فقط'));
  assert.ok(FINANCIAL_INVENTORY.subtitle.includes('لا تعني أن الخزينة مكتملة'));
  assert.ok(FINANCIAL_INVENTORY.reference.length >= 4, 'مرجع الجرد ناقص');
  assert.ok(PAGE_SOURCE.includes('مرجع للقراءة فقط'));
});
