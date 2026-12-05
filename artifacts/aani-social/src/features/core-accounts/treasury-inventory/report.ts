/**
 * تقرير الجرد المالي — محتوى مرجعي فقط (لا يقرأ قاعدة البيانات ولا يحرّك أموالاً).
 *
 * هذا الملف نقل أمين لتقرير الجرد المالي (`/scratchpad/aani-financial-inventory-ar.md`)
 * إلى نموذج بيانات للعرض في شاشة مرجعية. الحقائق والأرقام وأسماء الجداول
 * والدوال والمسارات منقولة كما هي، ولا يُضاف رقم أو ميزة أو نتيجة من عندنا.
 *
 * الحالة المرجعية: آخر `main` عند الجرد `460c08e`، وPR مفتوح واحد `#49`.
 * لم يُجرَ اتصال بقاعدة الإنتاج، ولا يُدّعى تطبيق أي ترحيل مالي عليها.
 */

export type InventoryBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'bullets'; items: ReadonlyArray<string> }
  | { kind: 'ordered'; items: ReadonlyArray<string> }
  | {
      kind: 'table';
      columns: ReadonlyArray<string>;
      rows: ReadonlyArray<ReadonlyArray<string>>;
      note?: string;
    }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'callout'; tone: 'info' | 'warn'; text: string };

export interface InventorySection {
  id: string;
  title: string;
  blocks: ReadonlyArray<InventoryBlock>;
}

export interface FinancialInventory {
  title: string;
  subtitle: string;
  reference: ReadonlyArray<{ label: string; value: string }>;
  sections: ReadonlyArray<InventorySection>;
}

const VERIFICATION_SQL = `-- 1) وجود الجداول المالية الحقيقية
select to_regclass('public.user_wallets') as wallets,
       to_regclass('public.gift_transactions') as gift_tx,
       to_regclass('public.gifts') as gifts,
       to_regclass('public.wallet_top_ups') as top_ups,
       to_regclass('public.aani_admin_accounts') as admin_accounts,
       to_regclass('public.aani_admin_audit_log') as audit,
       to_regclass('sandbox.ledger') as sandbox_ledger;

-- 2) وجود دوال المال والحراسة
select p.oid::regprocedure::text
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'aani_send_gift','aani_user_popularity','aani_wallet_top_up',
    'aani_admin_actor','aani_admin_has_permission','aani_sandbox_is_founder',
    'aani_current_account_role');

-- 3) صفوف المؤسس الفعلي (بلا بيانات شخصية)
select capability, count(*) from public.aani_admin_accounts group by capability;
select count(*) as sandbox_founders from sandbox.founders;

-- 4) هل هناك أي رصيد/حركة حقيقية اليوم؟
select count(*) as wallets, coalesce(sum(balance),0) as total_balance from public.user_wallets;
select count(*) as gift_tx, coalesce(sum(price_paid),0) as total_paid from public.gift_transactions;
select status, count(*) from public.wallet_top_ups group by status;`;

export const FINANCIAL_INVENTORY: FinancialInventory = {
  title: 'الجرد المالي — شاشة مرجعية',
  subtitle:
    'عرض مرجعي لتقرير جرد النظام المالي في Aani Social، تمهيداً لمركز الخزينة. الشاشة للقراءة فقط: لا تُنفّذ عملية مالية ولا تغيّر أي رصيد، ولا تعني أن الخزينة مكتملة أو أن العمليات المالية الحقيقية جاهزة.',
  reference: [
    { label: 'المصدر', value: 'scratchpad/aani-financial-inventory-ar.md (تقرير الجرد المالي)' },
    { label: 'آخر main عند الجرد', value: '460c08e' },
    { label: 'PRs المفتوحة عند الجرد', value: 'واحد فقط: #49 Add secure post reports migration (لا علاقة له بالمالية)' },
    { label: 'نطاق التحقق', value: 'الكود والترحيلات والاختبارات وتوثيق المستودع — بلا أي اتصال بقاعدة الإنتاج' },
    { label: 'ما يمكن تأكيده عن الإنتاج', value: 'فقط أن 20261129155915_aani_admin_console.sql مطبَّق، وفق README لوحة الإدارة' },
  ],
  sections: [
    {
      id: 'scope',
      title: '1) نطاق الفحص وحالة التحقق',
      blocks: [
        {
          kind: 'bullets',
          items: [
            'آخر main بعد git fetch: 460c08e (دمج PR #194). شجرة العمل الحالية مطابقة لمحتوى main عند الجرد.',
            'PRs المفتوحة: واحد فقط — #49 Add secure post reports migration (لا علاقة له بالمالية).',
            'لم يُجرَ أي اتصال بقاعدة الإنتاج، ولا بأسرار، ولا بـ Supabase سحابي. كل ما هنا من الكود والترحيلات والاختبارات وتوثيق المستودع.',
            'ما يمكن تأكيده عن الإنتاج: فقط ما ينصّ عليه artifacts/aani-social/src/features/admin-panel/README.md بأن 20261129155915_aani_admin_console.sql مطبَّق فعلاً.',
            'ترحيلات مالية غير مؤكدة التطبيق على الإنتاج: 20261124181406 (الهدايا/المحافظ)، 20270305000000 (حارس الحظر)، 20270305000001 (الشحن)، 20270306000001 (Sandbox)، وسلسلة RBAC 20271201000000/…/000005.',
            'لا يُدّعى فحص الإنتاج: هذا الجرد يصف الكود ويحدّد ما يلزم التحقق منه بـ SQL (القسم 10).',
          ],
        },
      ],
    },
    {
      id: 'state',
      title: '2) الحالة الفعلية (الخلاصة)',
      blocks: [
        {
          kind: 'ordered',
          items: [
            'لا يوجد مركز خزينة ولا أي واجهة مالية حقيقية. لا شاشة تعرض أرصدة المستخدمين الحقيقية، ولا الحركات، ولا الإيداعات/السحوبات، ولا الإيرادات. واجهة /core/founder الحالية بطاقات تشخيصية فقط وأزرارها alert(...) بلا نماذج ولا استدعاءات.',
            'المال الحقيقي = 3 جداول (gifts، user_wallets، gift_transactions) + جدول شحن غير موجود في مخططات المشروع (wallet_top_ups)، و4 دوال فقط: aani_send_gift، aani_user_popularity، aani_can_read_received_gifts، aani_wallet_top_up (الأخيرة معطّلة وترمي استثناءً دائماً).',
            'لا مسار لتمويل الرصيد الحقيقي. الشحن معطّل، ولا توجد دالة إيداع/منح رصيد حقيقي. لذلك أول إرسال هدية حقيقي يفشل بـ 42001 (رصيد غير كافٍ) إلا إذا عُدّل الرصيد بـ SQL يدوياً.',
            'لا مزود دفع، ولا Apple IAP، ولا سحوبات، ولا تحويلات، ولا اشتراكات، ولا عمولات، ولا إيرادات، ولا استرداد حقيقي. لا جدول ولا دالة لأي منها في public. الموجود كله في Sandbox المعزول.',
            'صلاحيات financial.* زخرفية اليوم: تُحسب وتُعاد من aani_admin_actor / aani_admin_has_permission لحساب financial، لكن لا دالة واحدة تستدعي _aani_admin_require(\'financial.*\'). لا شيء يُحمى بها فعلياً.',
            'Sandbox هو النظام المالي الوحيد العامل: 11 جدولاً و13 دالة RPC وواجهة /admin/sandbox كاملة (منح، استرداد، اشتراكات، ترويج، سجل، إجماليات). لكنه منفصل تماماً ولا يمسّ public.user_wallets أو gift_transactions أو الشعبية.',
            'لا مركز مالي للمؤسس لأن النظام الحقيقي لا يملك سوى نصف «الخصم» (إرسال الهدية) بلا «إيداع» ولا «سجل موحّد» ولا «قراءة إدارية»، ولا بوابة مالية تدخلها واجهة.',
            'هوية المؤسس مصدران منفصلان: public.aani_admin_accounts (بالبريد، النطاق financial) و sandbox.founders (بـ user_id، تُضاف بـ SQL فقط وافتراضها فارغ). لا ربط تلقائي بينهما.',
          ],
        },
      ],
    },
    {
      id: 'files',
      title: '3) الملفات والجداول والدوال المهمة',
      blocks: [
        { kind: 'paragraph', text: '3.1 جداول المال الحقيقي' },
        {
          kind: 'table',
          columns: ['الجدول', 'التعريف', 'ملاحظات'],
          rows: [
            [
              'public.gifts',
              'migrations/20261124181406_aani_gifts_popularity_final.sql:21',
              'كتالوج الهدايا (اسم/سعر/نقاط/صورة/نشط)، 5 صفوف مبذورة، SELECT لكل مصادق',
            ],
            [
              'public.user_wallets',
              'نفس الملف :32',
              'user_id فريد → profiles(id)، balance بقيد >= 0، RLS: قراءة صاحبه فقط، لا كتابة للعميل',
            ],
            [
              'public.gift_transactions',
              'نفس الملف :40',
              'مرسل/مستلم/سعر/نقاط، idempotency_key + فهرس فريد (sender_id, idempotency_key)، منع الإرسال للنفس، RLS قراءة «المستلم» فقط (وفق aani_can_read_received_gifts)، realtime',
            ],
            [
              'public.wallet_top_ups',
              'migrations/20270305000001_aani_wallet_top_up.sql:21',
              'سجل شحن بـ payment_reference فريد/مزود/حالة (pending/completed/failed/refunded)/verified_at. RLS: قراءة صاحبه فقط. غير موجود في schema.sql ولا fresh_schema_cloudflare_r2.sql',
            ],
          ],
        },
        { kind: 'paragraph', text: '3.2 دوال المال الحقيقي' },
        {
          kind: 'table',
          columns: ['الدالة', 'الملف', 'الحالة'],
          rows: [
            [
              'aani_user_popularity(uuid)',
              '20261124181406:95',
              'تعمل: مجموع نقاط الهدايا المستلمة (SELECT)',
            ],
            [
              'aani_send_gift(uuid,uuid,uuid,text)',
              '20261124181406:112 ثم تُستبدل في 20270305000000:19',
              'تعمل: تحقق هوية، منع النفس، إلزام مفتاح، قفل advisory، فحص تكرار، فحص حظر، قفل صف المحفظة، خصم، إدراج، إشعار',
            ],
            [
              'aani_can_read_received_gifts(uuid,uuid)',
              '20261124181406:180',
              'تعمل: خصوصية/متابعة للهدايا المستلمة، EXECUTE للمصادقين',
            ],
            [
              'aani_wallet_top_up(integer,text,text)',
              '20270305000001:78',
              'معطّلة: ترمي استثناءً دائماً، وEXECUTE مسحوب من authenticated',
            ],
          ],
        },
        { kind: 'paragraph', text: '3.3 نظام Sandbox (معزول)' },
        {
          kind: 'bullets',
          items: [
            '11 جدولاً في مخطط sandbox: founders، top_up_packages، ledger، gift_transactions، top_ups، refunds، subscription_packages، subscriptions، promotion_packages، promotions، admin_actions — كلها في migrations/20270306000001_aani_sandbox_financial.sql.',
            '13 دالة: aani_sandbox_is_founder، _balance، _grant_coins، _deduct_coins، _send_gift، _top_up، _refund_top_up، _activate_subscription، _cancel_subscription، _renew_subscription، _create_promotion، _end_promotion، _totals.',
            'مبادئ محفوظة: الرصيد من sandbox.ledger وحده، popularity_points = 0 بقيد، مفاتيح idempotency + أقفال advisory، تدقيق في sandbox.admin_actions، ولا مساس بـ public.user_wallets / gift_transactions.',
            'sandbox.founders فارغ افتراضياً؛ يُملأ بـ SQL خادمي فقط (sandbox_seed.sql:27 للاختبار).',
          ],
        },
        { kind: 'paragraph', text: '3.4 الواجهات والمسارات' },
        {
          kind: 'table',
          columns: ['العنصر', 'الملف', 'الحالة'],
          rows: [
            [
              '/admin/sandbox',
              'src/App.tsx:442 → src/pages/AdminSandbox.tsx',
              'كاملة (5 تبويبات: منح/شحن/استرداد/اشتراكات/ترويج + سجل + إجماليات)',
            ],
            [
              '/core/founder',
              'src/App.tsx:445 → src/features/core-accounts/components/FounderPanel.tsx',
              'بطاقات فقط؛ أزرار المنح/الاسترداد alert(...) بلا نماذج',
            ],
            ['/core/admin', 'src/App.tsx:446', 'لوحة إدارة يومية (لا مالية)'],
            [
              'CoreAccountNav',
              'src/features/core-accounts/components/CoreAccountNav.tsx',
              'غير مركّب في أي مكان (لا رابط للمسارات في الواجهة)',
            ],
            [
              'PopularityGiftsSheet',
              'src/components/PopularityGiftsSheet.tsx (من ProfilePage)',
              'واجهة المستخدم: شعبية + إرسال هدية + رصيد؛ زر «شحن» → toast(غير متاحة)، زر «ربح مجاني» → toast(غير متاحة)',
            ],
          ],
        },
        { kind: 'paragraph', text: '3.5 الصلاحيات وحماية المؤسس' },
        {
          kind: 'bullets',
          items: [
            'src/features/admin-panel/permissions/catalog.ts: financial.balance.read | payments.read | transfers.write | withdrawals.manage | records.read (نطاق financial فقط)، ولا تُمنح لأي نطاق آخر، ولا تُفوَّض.',
            '20271201000000: aani_admin_accounts + _aani_admin_default_permissions + aani_admin_actor + aani_admin_has_permission (fail-closed). حساب anilaw2000@gmail.com → financial، ولا يدخل لوحة الإدارة (panelAccess=false).',
            '20271201000003: خرائط الدور القديم (aani_current_account_role، aani_has_permission).',
            'src/features/core-accounts/roles/definitions.ts: core.founder.financial.read/write للمؤسس فقط + CORE_FOUNDER_ONLY_PERMISSIONS؛ الدور من aani_current_account_role عبر services/rbac.ts (fail-closed).',
            'sandbox.founders + aani_sandbox_is_founder هو الحارس المالي الفعلي الوحيد المستخدم في دوال المال (في Sandbox).',
          ],
        },
        { kind: 'paragraph', text: '3.6 الاختبارات الحالية' },
        {
          kind: 'table',
          columns: ['الملف', 'يغطي', 'يُشغَّل في CI؟'],
          rows: [
            [
              'supabase/tests/sandbox_isolation.test.sql (30 اختباراً)',
              'عزل Sandbox، منح/خصم/شحن/استرداد/اشتراك/ترويج/إجماليات/صلاحية مؤسس/idempotency',
              'عبر run_sandbox_ci.sh في sandbox-financial.yml',
            ],
            [
              'supabase/tests/sandbox_concurrency.sh',
              'تزامن حقيقي بجلستين (انتظار القفل)',
              'نفسه',
            ],
            [
              'supabase/tests/gifts_send_rls.test.sql',
              'إرسال الهدية الحقيقي: نفس/رصيد/محظور/idempotency/قراءة RLS',
              'لا',
            ],
            [
              'supabase/tests/gifts_concurrency.sh',
              'تزامن إرسال الهدية الحقيقي',
              'لا',
            ],
            [
              'src/lib/gifts.test.ts (15 اختباراً)',
              'تصنيف أخطاء الإرسال + ثبات مفتاح idempotency',
              'ضمن test:unit، وجزء منه في ci.yml',
            ],
            [
              'src/lib/sandbox.test.ts (13 اختباراً)',
              'حساب الرصيد/الإجماليات/العزل/idempotency/key={user.id}',
              'sandbox-financial.yml + ci.yml',
            ],
            [
              'src/features/core-accounts/tests/*',
              'مصفوفة الأدوار والحرس وRBAC',
              'ci.yml',
            ],
            [
              'supabase/tests/aani_admin_panel.test.sql',
              'فصل مالي/إداري، رفض financial.* على الإداري',
              'ci.yml',
            ],
          ],
          note: 'sandbox-financial.yml موجود ويُشغَّل على pull_request إلى main، لكنه لم يظهر في فحوص PR #194 (50 فحصاً) — أي أن اختبارات Sandbox غير مفروضة فعلياً على الدمج حالياً.',
        },
      ],
    },
    {
      id: 'gaps',
      title: '4) تحديد النواقص بدقة',
      blocks: [
        {
          kind: 'table',
          columns: ['الميزة', 'التصنيف', 'الدليل'],
          rows: [
            ['كتالوج الهدايا', 'موجودة وتعمل (قراءة)', 'gifts + SELECT للمصادقين + fetchGiftCatalog'],
            [
              'إرسال هدية حقيقية (خصم + سجل)',
              'موجودة وتعمل شكلاً، معطّلة عملياً',
              'aani_send_gift، لكن لا مصدر رصيد ⇒ 42001 دائماً',
            ],
            [
              'رصيد العملات الحقيقي',
              'موجودة جزئياً (قراءة فقط)',
              'user_wallets + RLS قراءة + fetchMyBalance؛ لا كتابة',
            ],
            [
              'شحن الرصيد الحقيقي',
              'موجودة لكن معطّلة، وبلا مزود دفع وبلا واجهة',
              'wallet_top_ups + aani_wallet_top_up ترمي دائماً + زر «شحن» toast',
            ],
            [
              'سجل الحركات المالية الحقيقي',
              'موجودة جزئياً (غير موحّد)',
              'gift_transactions + wallet_top_ups فقط؛ لا ledger موحّد ولا قيود مزدوجة',
            ],
            ['الشعبية (نقاط)', 'موجودة وتعمل', 'aani_user_popularity + formatPopularity + شارة الملف'],
            ['حماية الحظر على الهدية', 'موجودة وتعمل', '20270305000000 (حارس aani_is_user_blocked)'],
            ['رفض الإرسال للنفس/الرصيد/الهدية المعطّلة', 'موجودة وتعمل', 'نفس الملف + اختبارات SQL'],
            ['إدارة أرصدة المستخدمين من لوحة', 'غير موجودة', 'لا دالة منح/خصم رصيد حقيقي'],
            [
              'السحوبات',
              'غير موجودة (مفتاح صلاحية بلا دالة/جدول)',
              'financial.withdrawals.manage فقط',
            ],
            ['التحويلات بين المستخدمين', 'غير موجودة', 'مفتاح financial.transfers.write فقط'],
            ['الاشتراكات والخدمات المدفوعة', 'Sandbox فقط', 'sandbox.subscription_packages/subscriptions'],
            ['الإيرادات والعمولات', 'غير موجودة', 'لا جدول ولا دالة ولا نسبة'],
            ['الاستردادات والتسويات الحقيقية', 'غير موجودة', 'حقل حالة refunded بلا مسار تنفيذ'],
            ['مزود الدفع / Apple IAP', 'غير موجود', 'لا ملف ولا مفتاح ولا webhook'],
            [
              'التقارير والإحصائيات المالية الحقيقية',
              'غير موجودة',
              'aani_admin_system_health لا يحتوي أرقاماً مالية',
            ],
            [
              'سجل تدقيق مالي حقيقي',
              'موجودة جزئياً',
              'aani_admin_audit_log موجود ويُكتب من الدوال الإدارية؛ aani_core_audit_log مقترح فقط (proposals/) وغير مطبَّق',
            ],
            ['مركز الخزينة (واجهة)', 'غير موجودة', 'لا صفحة ولا مسار ولا رابط'],
            ['ربط الوصول للخزينة', 'موجودة جزئياً', 'financial capability من الخادم؛ لا شيء يعتمد عليه بعد'],
            [
              'لوحة المؤسس /core/founder',
              'موجودة لكن لا تملك واجهة فعلية للعمليات',
              'أزرار alert',
            ],
            ['Sandbox', 'موجودة وتعمل (بيئة تجريبية معزولة)', '11 جدولاً + 13 دالة + لوحة كاملة + اختبارات'],
            ['عزل Sandbox عن المال الحقيقي', 'موجود ومُختبَر', 'sandbox.* + اختبارات العزل + popularity_points = 0'],
          ],
        },
      ],
    },
    {
      id: 'coverage',
      title: '5) ما يثبته الاختبار الحالي وما لا يثبته',
      blocks: [
        { kind: 'paragraph', text: 'مُثبَت فعلاً' },
        {
          kind: 'bullets',
          items: [
            'عزل Sandbox عن المال الحقيقي (جداول/دوال/شعبية صفر/is_sandbox).',
            'ذرّية عمليات Sandbox تحت التزامن (قفل مستخدم + idempotency، اختبار جلستين).',
            'منع الإرسال للنفس/الرصيد غير الكافي/المحظور/الهدية المعطّلة، وثبات مفتاح idempotency (اختبار SQL + TS).',
            'قراءة RLS للهدايا المستلمة (خاص بلا متابعة = 0، متابع = يرى، محظور = 0).',
            'مصفوفة الأدوار: المالي لا يملك المجتمع، والإداري لا يملك المالية، والرسمي مستقل.',
          ],
        },
        { kind: 'paragraph', text: 'غير مُثبَت' },
        {
          kind: 'bullets',
          items: [
            'أن aani_wallet_top_up ترفض دائماً (لا اختبار لها).',
            'أن wallet_top_ups موجودة في الإنتاج أو مطابقة للمخطط (غير موجودة في schema.sql).',
            'أن الترحيلات المالية مطبَّقة أصلاً على الإنتاج.',
            'سلوك الواجهة المالية (لا واجهة مالية لتُختبر)، و /core/founder و /admin/sandbox غير مغطّاة باختبار متصفّح.',
            'غياب التصعيد المالي عبر financial.* في أي دالة (لا دالة تستخدمها).',
            'aani_core_audit_log: غير موجودة، ولا اختبار يفترض وجودها.',
          ],
        },
      ],
    },
    {
      id: 'why-missing',
      title: '6) لماذا لا يظهر مركز مالي متكامل للمؤسس',
      blocks: [
        {
          kind: 'ordered',
          items: [
            'بُني المال للاستهلاك لا للإدارة: المشروع الحقيقي يملك المسار «مرسل → خصم → صف هدية» فقط. لا يوجد الطرف المقابل (إيداع) ولا سجل محاسبي موحّد، فلا شيء لتعرضه الخزينة.',
            'الشحن أُوقف بقرار صريح حتى تكامل مزود دفع، فلم يُبنَ مزود ولا webhook ولا تحقق خادم-خادم — وبقيت الشاشة زراً يعرض «غير متاحة».',
            'financial.* أُضيف كتمثيل للفصل (مالي/إداري/رسمي) لا كبوابة عمليات؛ لم تُربط بأي دالة، فلم يظهر ما تحميه.',
            'Sandbox سُدّت به الحاجة التجريبية: 13 دالة ولوحة كاملة، لكن قراره المعماري «لا مساس بالإنتاج» منع تحويله إلى خزينة حقيقية.',
            'مسار المؤسس غير مركّب في الواجهة: CoreAccountNav غير مستخدم، و /core/founder صفحة تشخيص بلا نماذج؛ فلا نقطة دخول ظاهرة ولا شاشة.',
            'المرجعية المزدوجة للمؤسس (aani_admin_accounts بالبريد و sandbox.founders بالمعرّف) تجعل «هوية الخزينة» غير محسومة قبل توحيدها.',
          ],
        },
      ],
    },
    {
      id: 'design',
      title: '7) التصميم المقترح لمركز «الخزينة والنظام المالي»',
      blocks: [
        { kind: 'paragraph', text: '7.1 المكان والوصول' },
        {
          kind: 'bullets',
          items: [
            'مسار مستقل: /core/treasury (أو /core/founder/treasury كقسم أول داخل اللوحة القائمة).',
            'الدخول: aani_admin_accounts.capability = financial فقط (anilaw2000@gmail.com)، من الخادم؛ الحسابان الآخران مرفوضان خادمياً مهما كانت الواجهة.',
            'ربط الواجهة: إظهار رابط التنقّل عبر CoreAccountNav (تركيبه في مكانه) بشرط financial — والشرط الحقيقي يبقى في الخادم.',
            'لا اعتماد على sandbox.founders في الخزينة، ولا خلط بينهما؛ يبقى Sandbox في /admin/sandbox بلا تغيير.',
          ],
        },
        { kind: 'paragraph', text: '7.2 حارس خادمي واحد' },
        {
          kind: 'paragraph',
          text: '_aani_treasury_require() (داخلي، غير قابل للتنفيذ من العميل): يتحقق من auth.uid() + capability = financial + عدم تعطيل الحساب + financial.<key> المطلوب، ويرفع 42501. كل دالة خزينة تستدعيه أولاً.',
        },
        { kind: 'paragraph', text: '7.3 الشاشات (13 قسماً) — ما هو موجود وما يحتاج بناءً' },
        {
          kind: 'table',
          columns: ['القسم', 'المصدر الحالي', 'الجديد المطلوب'],
          rows: [
            ['الملخص المالي العام', 'لا شيء', 'aani_treasury_overview() (تجميع واحد)'],
            [
              'المحافظ وأرصدة المستخدمين',
              'user_wallets (قراءة الصاحب فقط)',
              'aani_treasury_wallets(search,limit,offset) + aani_treasury_wallet(user_id)',
            ],
            [
              'سجل جميع الحركات',
              'gift_transactions + wallet_top_ups',
              'financial_ledger موحّد + aani_treasury_ledger(...)',
            ],
            [
              'الإيداعات/الشحن',
              'wallet_top_ups (معطّل)',
              'مزود دفع + webhook + aani_treasury_confirm_top_up (service_role) + إعادة بناء aani_wallet_top_up كإداري/خدمي',
            ],
            [
              'السحوبات',
              'لا شيء',
              'withdrawal_requests + withdrawal_payouts + aani_treasury_request_withdrawal + aani_treasury_decide_withdrawal + aani_treasury_mark_payout',
            ],
            [
              'التحويلات',
              'لا شيء',
              'aani_treasury_transfer(sender,recipient,amount,key,reason) بقيد مزدوج ذرّي',
            ],
            [
              'الهدايا والعملات',
              'gifts + aani_send_gift',
              'aani_treasury_gift_transactions(...) (قراءة إدارية) + aani_treasury_adjust_wallet(user,amount,key,reason)',
            ],
            [
              'إيرادات آني والعمولات',
              'لا شيء',
              'إعداد نسب + حقل/قيود عمولة في financial_ledger + aani_treasury_revenue()',
            ],
            [
              'الاشتراكات والخدمات المدفوعة',
              'Sandbox فقط',
              'subscription_plans + subscriptions + aani_treasury_activate_subscription (إن قرر المنتج)',
            ],
            [
              'الاستردادات والتسويات',
              'لا شيء',
              'financial_refunds + aani_treasury_refund (يربط بمزود الدفع)',
            ],
            [
              'التقارير والإحصائيات',
              'لا شيء',
              'aani_treasury_report(range,...) بتجميع خادمي فقط',
            ],
            [
              'سجل التدقيق',
              'aani_admin_audit_log موجود',
              'aani_treasury_audit_page(...) (قراءة إدارية) + كتابة كل حركة في نفس المعاملة',
            ],
            [
              'التنبيهات الأمنية',
              'لا شيء',
              'RPC/مهمة مجدولة: محاولة وصول مالي مرفوضة، رصيد شاذ، سحب كبير، فشل webhook',
            ],
          ],
        },
        { kind: 'paragraph', text: '7.4 نموذج البيانات الإضافي (الحد الأدنى)' },
        {
          kind: 'bullets',
          items: [
            'public.financial_ledger: (id, user_id, kind, direction, amount, currency, reference_type, reference_id, idempotency_key unique, actor_user_id, created_at) — مصدر الرصيد الحقيقي الوحيد لاحقاً؛ يُهاجَر إليه من gift_transactions/wallet_top_ups في مرحلة لاحقة (لا دفعة واحدة).',
            'public.financial_config: نسب العمولات والإيرادات (صف واحد يُدار بالخادم).',
            'public.withdrawal_requests + public.withdrawal_payouts.',
            'إن لزم: public.subscription_plans + public.subscriptions.',
          ],
        },
        { kind: 'paragraph', text: '7.5 قواعد الواجهة' },
        {
          kind: 'bullets',
          items: [
            'كل رقم يُعرض من RPC خادمي؛ لا SUM في العميل، ولا صفر مضلِّل: «لا بيانات» عند فراغ النتيجة.',
            'لا زر ينفّذ كتابة مباشرة على جدول؛ كل عملية عبر RPC + تأكيد صغير + سبب مكتوب.',
            'لا تفاعل مع Sandbox من داخل الخزينة (ولا العكس)؛ الرصيدان لا يُجمعان أبداً.',
          ],
        },
      ],
    },
    {
      id: 'phases',
      title: '8) تقسيم التنفيذ إلى مراحل مستقلة',
      blocks: [
        {
          kind: 'table',
          columns: ['المرحلة', 'المحتوى', 'يحرّك أموالاً؟', 'يعتمد على مرحلة سابقة'],
          rows: [
            ['0', 'تقرير الجرد المالي', 'لا', '—'],
            [
              '1 (الموصى بها الآن)',
              'مركز خزينة للقراءة فقط: _aani_treasury_require + overview + wallets + ledger (قراءة موحّدة من الجدولين) + audit_page + واجهة /core/treasury + ربط التنقّل + اختبارات SQL/TS/متصفح',
              'لا',
              'لا',
            ],
            [
              '2',
              'منح/خصم رصيد إداري بقيدين متوازنين (financial_ledger + user_wallets) + audit + idempotency + حدود',
              'نعم (إداري)',
              '1',
            ],
            [
              '3',
              'الشحن الحقيقي: مزود + webhook موقّع + تحقق خادم-خادم + wallet_top_ups كمصدر + استرداد',
              'نعم',
              '2',
            ],
            ['4', 'السحوبات: طلب → مراجعة → تحويل يدوي/مزود + سياسة احتفاظ', 'نعم', '3'],
            ['5', 'التحويلات بين المستخدمين + العمولات + الإيرادات', 'نعم', '2'],
            ['6', 'الاشتراكات والخدمات المدفوعة', 'نعم', '3'],
            ['7', 'التقارير المتقدمة والتنبيهات الأمنية والمراقبة', 'لا', '2'],
          ],
          note: 'لا يحتاج مزود الدفع إلا المرحلتان 3 و6 (والمرحلة 4 بمزود أو بتحويل يدوي)؛ المرحلة 1 لا تحتاج مزوداً ولا تحرّك أموالاً.',
        },
        {
          kind: 'callout',
          tone: 'info',
          text: 'المرحلة الأولى المقترحة بعد انتهاء الجرد: المرحلة 1 — لأنها تُزيل النقص الأهم (لا مركز مالي يُقرأ) بلا أي حركة مال، وبلا مزود دفع، وبلا قرار منتج، وتبني الأساس الخادمي (_aani_treasury_require + تجميعات + audit) الذي تحتاجه كل المراحل التالية.',
        },
      ],
    },
    {
      id: 'risks',
      title: '9) المخاطر الأمنية والاختبارات المطلوبة',
      blocks: [
        { kind: 'paragraph', text: '9.1 مخاطر يجب إغلاقها قبل أي بناء' },
        {
          kind: 'ordered',
          items: [
            'غموض حالة الإنتاج: قد تكون aani_admin_accounts أو sandbox.* أو wallet_top_ups غير مطبَّقة. أي بناء يفترض وجودها = كسر.',
            'ازدواج هوية المؤسس (بريد vs sandbox.founders) قد يمنح/يمنع وصولاً خاطئاً.',
            'financial.* غير مفروضة: لو أُضيفت دالة خزينة بلا حارس، تصبح الصلاحية زخرفية كما هي اليوم.',
            'قراءة العميل المباشرة (user_wallets، gift_transactions، gifts) تعتمد RLS فقط؛ أي سياسة جديدة يجب ألا توسّعها.',
            'اختلاط Sandbox بالحقيقي في تقارير أو إجماليات — يجب منع أي union بينهما في القراءة.',
            'التكرار المزدوج في الشحن (webhook يُعاد) — يلزم payment_reference فريد + تحقق خادم-خادم + معاملة واحدة.',
            'أرقام وهمية في لوحة المؤسس (لا تُعرض تقديرات) — كل رقم من تجميع خادمي أو «لا بيانات».',
            'انحراف المخطط: wallet_top_ups و sandbox غير موجودة في schema.sql/fresh_schema؛ أي بناء عليها يحتاج ترحيلاً صريحاً لا افتراضاً.',
          ],
        },
        { kind: 'paragraph', text: '9.2 اختبارات مطلوبة للمرحلة 1' },
        {
          kind: 'bullets',
          items: [
            'SQL/RLS: _aani_treasury_require يرفض غير المالي والرسمي والإداري والعادي و anon بـ 42501؛ ويقبل المالي فقط.',
            'SQL: aani_treasury_overview يعيد أصفاراً حقيقية على قاعدة فارغة (لا أرقام مخترعة)، ولا يقرأ sandbox.',
            'SQL: aani_treasury_wallets بحث/صفحات + لا يعيد بريداً/بيانات شخصية زائدة؛ total حقيقي.',
            'SQL: aani_treasury_ledger يوحّد الهدايا والشحن (القراءة فقط) بترتيب زمني، ولا يستدعي sandbox.*.',
            'SQL: aani_treasury_audit_page يقرأ aani_admin_audit_log بفلتر مالي فقط.',
            'SQL: كل الدوال الجديدة security definer + search_path = \'\' + authenticated فقط + مسحوبة من public, anon؛ ولا EXECUTE لـ anon.',
            'TypeScript: خدمة services/treasury.ts fail-closed (خطأ/نتيجة غير صالحة → ok:false)، ولا SUM في العميل، ولا كتابة.',
            'متصفح: /core/treasury تظهر للمالي فقط؛ المالي لا يرى /admin/panel، والإداري/الرسمي لا يرى /core/treasury؛ لا أرقام عند فراغ البيانات.',
            'CI: وظيفة جديدة treasury-read-only-sql (harness + ترحيل + اختبار + إعادة تطبيق) وربطها بـ ci.yml، وإضافة اختبار الوحدة إلى test:unit.',
          ],
        },
      ],
    },
    {
      id: 'verify',
      title: '10) تحقق إلزامي على قاعدة الإنتاج قبل المرحلة 1',
      blocks: [
        {
          kind: 'callout',
          tone: 'warn',
          text: 'يُشغَّل يدوياً بموافقة مستقلة. لم يُشغَّل في هذه المهمة، ولم يُتصل بقاعدة الإنتاج.',
        },
        { kind: 'code', language: 'sql', text: VERIFICATION_SQL },
      ],
    },
    {
      id: 'summary',
      title: '11) خلاصة تنفيذية',
      blocks: [
        {
          kind: 'bullets',
          items: [
            'المال الحقيقي اليوم: كتالوج + خصم عند إرسال هدية + قراءة رصيد صاحبه، بلا إيداع وبلا سجل موحّد وبلا أي واجهة إدارية.',
            'Sandbox هو النظام الوحيد المتكامل، وهو معزول عمداً؛ لا يُعاد استخدامه ولا يُدمج.',
            'لا مزود دفع، ولا سحوبات، ولا تحويلات، ولا اشتراكات، ولا عمولات، ولا إيرادات في الإنتاج.',
            'الخطوة التالية الموصى بها: المرحلة 1 — مركز خزينة للقراءة فقط بحارس خادمي _aani_treasury_require، يُبنى على الجداول القائمة، ويُظهر فقط ما يعيده الخادم، ويُختبر SQL/TS/متصفح في CI.',
          ],
        },
      ],
    },
  ],
};

/** عدد الأقسام في التقرير (للاختبار والعرض). */
export const FINANCIAL_INVENTORY_SECTION_COUNT = FINANCIAL_INVENTORY.sections.length;
