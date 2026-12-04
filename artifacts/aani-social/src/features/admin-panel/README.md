# لوحة الإدارة المتكاملة — `src/features/admin-panel`

وحدة مستقلة تبني على نظام RBAC القائم **دون إعادة إنشائه**، وتضيف طبقة صلاحيات
دقيقة + **لوحة إدارة بثمانية أقسام** بهوية بصرية سوداء/بيضاء فقط، وخدمات RPC
خادمية آمنة (fail-closed).

## التوزيع المعتمد (المصدر لهذه المهمة)

| الحساب | النطاق | الصلاحيات |
|---|---|---|
| `anilaw2000@gmail.com` | `financial` | الخزينة والأموال فقط (مرتبط بـ `sandbox.founders`). **ممنوع** من لوحة الإدارة المجتمعية. |
| `ani.mohammed2000@gmail.com` | `admin` | الإدارة المجتمعية الكاملة (مستخدمون، تعطيل، طعون، محتوى، بلاغات، مراجعة رسائل، تدقيق). **ممنوع** من المالي ومن النشر الرسمي. |
| `ilawyerm.a.a@gmail.com` | `official` | النشر والإعلانات والتنبيهات الرسمية فقط. **ممنوع** من إدارة المستخدمين والتعطيل وحذف المحتوى ومراجعة الرسائل والمالية، ولا يدخل لوحة الإدارة. |
| أي حساب آخر | `none` | حساب عادي. لا لوحة إدارة ولا صلاحيات إدارية/مالية/رسمية. |

الفصل بين النطاقات الثلاثة صارم، والهوية المالية/الرسمية/الإدارية لم تتغيّر في
هذه المهمة. الصلاحيات تُحلّ خادمياً من `auth.uid()`؛ لا تُستنتج من `user_metadata`
ولا من بيانات الواجهة.

## البنية

```
src/features/admin-panel/
├── README.md
├── index.ts
├── permissions/catalog.ts        # مصفوفة الصلاحيات (منطق خالص، مجمد)
├── types.ts                     # الأنواع المشتركة + نتيجة RPC (fail-closed)
├── console/                     # منطق اللوحة الخالص (بلا React وبلا Supabase)
│   ├── sections.ts              # الأقسام الثمانية بترتيبها وصلاحياتها
│   ├── theme.ts                 # الهوية: أبيض/أسود فقط + أنصاف الأقطار والحركة
│   ├── format.ts                # التنسيق والمسمّيات ومجموعات الصلاحيات الثماني
│   └── types.ts                 # أنواع استجابات RPC (لا حقل بلا مصدر)
├── hooks/useAdminPanel.ts       # حلّ الدور خادمياً (fail-closed)
├── services/
│   ├── client.ts                # عميل Supabase (حقن للاختبارات)
│   ├── guards.ts                # حراسات الواجهة (fail-closed)
│   ├── rpc.ts                   # إجراءات RPC القائمة (تعطيل، طعن، ترويج، تدقيق)
│   └── console.ts               # قراءات/إجراءات اللوحة الجديدة عبر RPC فقط
├── components/
│   ├── AdminPanel.tsx           # نقطة الدخول /admin/panel (تحقق ثم الهيكل)
│   ├── SuspensionScreen.tsx     # شاشة المستخدم المعطّل (لم تتغيّر)
│   └── console/
│       ├── console.css          # الأنماط (Tajawal، RTL، حركة الأقسام والورقة)
│       ├── ui.tsx               # عناصر اللوحة (زر، ورقة، نافذة، تبويبات، مفتاح)
│       ├── ConsoleShell.tsx     # رأس «الإدارة» + الأقسام الثمانية + الرجوع
│       ├── AccountsSection.tsx   # 1 الحسابات والمستخدمون
│       ├── AppealsSection.tsx    # 2 الطعن (محادثة + قرار)
│       ├── ContentSection.tsx    # 3 المحتوى والتوصية والترويج
│       ├── ReportsSection.tsx    # 4 البلاغات
│       ├── MessagesReviewSection.tsx # 5 مراجعة الرسائل (معطّلة)
│       ├── RolesSection.tsx      # 6 الأدوار والصلاحيات
│       ├── AuditSection.tsx      # 7 سجلات التدقيق
│       └── DiagnosticsSection.tsx # 8 فحص النظام والإشعارات
└── tests/                        # اختبارات وحدة (بلا متصفح)
```

الدخول يبقى من خيار «الإدارة» داخل إعدادات الملف الشخصي (`ProfilePage.tsx`)،
ولا يظهر إلا لحساب إداري معتمد، ويفتح `/admin/panel` كما كان. لا يوجد مدخل ثانٍ.

## الأقسام الثمانية (بهذا الترتيب)

| # | القسم | الصلاحية |
|---|---|---|
| 1 | الحسابات والمستخدمون | `admin.users.manage` |
| 2 | الطعن | `admin.users.suspend` |
| 3 | المحتوى والتوصية والترويج | `admin.content.moderate` |
| 4 | البلاغات | `admin.reports.review` |
| 5 | مراجعة الرسائل | `admin.messages.review` |
| 6 | الأدوار والصلاحيات | `admin.roles.delegate` |
| 7 | سجلات التدقيق | `admin.audit.read` |
| 8 | فحص النظام والإشعارات | `admin.system.diagnostics` |

كل قسم يُعرض فقط إذا ملك الحساب صلاحيته، وكل دالة ترفض خادمياً بلا الصلاحية.

## ما يعمل فعلاً (حقيقي من الخادم)

- **عدادات الأقسام**: `aani_admin_console_counts` من الجداول (مستخدمون، طعون
  مفتوحة، بلاغات معلّقة، ترويج نشط، سجلات تدقيق، حسابات مرتبطة ببلاغات، أجهزة).
- **بحث وصفحات**: بحث خادمي بالاسم الكامل واسم المستخدم والبريد، وتصفية
  (موثّق/غير موثّق/موقوف ذاتياً/معطّل) وترتيب (الأحدث/الأقدم/الاسم) خادميان،
  وصفحات 20 صفاً (`aani_admin_list_users`). لا تُحمَّل كل الحسابات إلى المتصفح.
- **بيانات المستخدم المسموحة**: `aani_admin_user_details` (بريد/هاتف/آخر دخول من
  `auth.users`، وأجهزة من `device_tokens` بلا رمز الجهاز)، وكل عرض يُسجَّل.
- **تعطيل/إعادة تفعيل**: `aani_admin_suspend_user` / `aani_admin_reinstate_user`
  مع السبب والمدة، وحماية الحسابات الأساسية ومنع تعطيل الذات (خادمياً).
- **محادثة الطعن**: `aani_admin_list_appeal_threads`، `aani_admin_appeal_messages`،
  `aani_admin_appeal_reply` (الرد يُحفظ في `aani_admin_appeal_messages` ويُقرأ
  بعده)، و`aani_admin_review_appeal` (القبول يعيد التفعيل، ويُتحقّق بقراءة الحالة).
- **سجل الترويج**: `aani_admin_promotion_log` مع هوية المسؤول وهدف الترويج
  والنافذة الزمنية، و`aani_admin_recommend_post` / `aani_admin_unrecommend_post`.
- **البلاغات (المرحلة الثانية، 20271225000000)**: `aani_admin_list_reports` قائمة
  موحّدة للمصادر الثلاثة الحقيقية — `public.reports` (منشور/ريل)،
  `public.story_reports` (قصة)، و`public.user_reports` (حساب) — بلا جداول مكرّرة،
  وكل صف يحمل مصدره ونوعه ومعرّفه الأصلي (لا تُخلط المعرّفات بين الجداول).
  هوية الهدف من `reported_user_id`، أو من صاحب المحتوى عبر `post_id`/`story_id`
  في البلاغ القديم، ولا تُخمَّن عند غياب العلاقة أو تعارضها (البيانات «غير متاحة»؛
  وبلاغ المنشور الذي يغيب منشوره فلا يُعتبر `reported_user_id` هدفاً موثوقاً:
  «غير مُتحقَّق» ولا تعطيل).
  `aani_admin_report_details` يقرأ الأطراف (اسم/اسم مستخدم/صورة/رابط) والنوع
  والسبب والتفاصيل والوقت والحالة وسجل القرارات ومعاينة المحتوى بحسب النوع —
  والمعاينة تُحجب خادمياً للخاص/المخفي، فلا تُفتح بسبب بلاغ.
  `aani_admin_decide_report` ثلاثة قرارات منفصلة: حذف المحتوى الهدف وحده، تعطيل
  الحساب الهدف عبر `aani_admin_suspend_user` المعتمد، أو رفض بلا أثر — بسبب
  إلزامي، وقفل صف واحد، وتدقيق في نفس المعاملة. و`aani_admin_resolve_report`
  يبقى غلافاً توافقياً يوجّه إلى القرار الجديد، فلا مسار حسم رابع بلا أثر.
- **سجل التدقيق**: `aani_admin_read_audit_page` بفلاتر (الكل/الحظر والتعطيل/
  الصلاحيات/الترويج) وبحث وصفحات، مع أسماء عرض للمنفّذ والهدف.
- **فحص النظام**: `aani_admin_system_health` (قاعدة البيانات، أجهزة نشطة، قائمة
  إرسال pending/processing/sent/failed، آخر خطأ إرسال، آخر تدقيق) بلا أي سرّ.

## ما يبقى معطّلاً عمداً (بلا نجاح وهمي)

| البند | السبب |
|---|---|
| شارة التوثيق | لا يوجد عمود توثيق في المخطط؛ `verified = null` ولا شارة مخترعة. |
| دولة الحساب | لا يوجد حقل دولة في `profiles`. |
| عناوين IP | لا تُجمع من المتصفح ولا يوجد جدول سجلات اتصال. |
| الحذف النهائي | لا توجد سياسة احتفاظ/حذف معتمدة؛ الزر معطّل ويشرح السبب، ولا يُستدعى الحذف بنقرة. |
| حفظ الصلاحيات (التفويض) | `aani_admin_grant_permission` / `aani_admin_revoke_permission` تعيدان `ok=false`؛ تُعرض رسالة الرفض من الخادم. |
| محتوى مراجعة الرسائل | لا مصدر قانوني معتمد يربط بلاغاً موثّقاً بنطاق محدود؛ القسم يعرض الحسابات فقط، و«عرض سجل الرسائل» يعيد رفض الخادم كما هو. |

## الأمان

- كل دالة في `20261129155915`: جلسة → `_aani_admin_require` → قراءة/كتابة الحقول
  المسموحة → تدقيق في نفس المعاملة → نتيجة واضحة. لا قراءة جدول من العميل.
- `aani_admin_appeal_messages` جدول جديد بلا سياسة عميل (RLS مفعّل وكل المنح
  مسحوبة)؛ الوصول عبر دوال security-definer وحدها، والمسؤول فقط يكتب فيه.
- أعمدة الحسم في `reports` و`story_reports` (`resolved_by`, `resolved_at`,
  `resolution`, `resolution_note`, `details`) تُكتب من الخادم فقط.
- لا تُعرض كلمة مرور ولا رمز جلسة ولا رمز جهاز في أي شاشة.
- الجداول الحساسة (`aani_admin_audit_log`, `aani_admin_accounts`,
  `aani_admin_suspensions`, `aani_admin_appeals`, `aani_admin_message_review_*`)
  بلا `SELECT` للعميل.
- التصنيف مطابق للسلوك: كل دالة تكتب سجل تدقيق (`aani_admin_user_details`،
  `aani_admin_appeal_messages`، `aani_admin_appeal_reply`،
  `aani_admin_resolve_report`) معلنة **volatile**، ودالة `stable` لا تُنفّذ أي
  `insert/update/delete`. الدوال القرائية تبقى `stable` وتعمل في معاملة قراءة فقط.
  اختبار SQL يثبت ذلك سلوكياً وعلى مستوى الكتالوج (`pg_proc`).

## migrations

- `supabase/migrations/20271201000000_aani_admin_panel_rbac.sql` (قائم)
- `supabase/migrations/20271201000001_aani_admin_panel_actions.sql` (قائم)
- `supabase/migrations/20271201000003_aani_admin_unify_rbac.sql` (قائم)
- `supabase/migrations/20271201000004_aani_admin_suspension_enforcement.sql` (قائم)
- `supabase/migrations/20261129155915_aani_admin_console.sql` (**مطبَّق على الإنتاج**)

> `20261129155915` مطبَّق فعلاً على مشروع Supabase الإنتاجي بهذا الإصدار نفسه.
> اسم الملف مطابق للإصدار المسجَّل في سجل الترحيلات، فلا يُعاد تطبيقه ولا يُغيَّر
> رقمه. لم يتغيّر أي SQL أو منطق أو صلاحية عند إعادة التسمية.

## الاختبار

```bash
pnpm --filter @workspace/aani-social exec tsx --test \
  ./src/features/admin-panel/tests/permissions.test.ts \
  ./src/features/admin-panel/tests/guards.test.ts \
  ./src/features/admin-panel/tests/rpc.test.ts \
  ./src/features/admin-panel/tests/client.test.ts \
  ./src/features/admin-panel/tests/suspensionGate.test.ts \
  ./src/features/admin-panel/tests/mySuspension.test.ts \
  ./src/features/admin-panel/tests/console.test.ts
```

اختبار SQL/RLS: `supabase/tests/aani_admin_console.test.sql` مع
`supabase/tests/harness/aani_admin_console_schema.sql` (على PostgreSQL 17 في CI،
وظيفة `admin-console-sql`). يغطي: الأعداد، البحث والصفحات، التفاصيل والتدقيق،
حماية الحسابات الأساسية، التعطيل/إعادة التفعيل، محادثة الطعن والقرار، سجل
الترويج، حسم البلاغ، رفض مراجعة الرسائل، رفض التفويض (مالي/ذات)، سجل التدقيق،
فحص النظام، ومنع المالي/الرسمي/العادي من كل دالة جديدة.
