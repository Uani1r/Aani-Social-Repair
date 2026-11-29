# لوحة الإدارة المتكاملة — `src/features/admin-panel`

وحدة مستقلة تبني على نظام RBAC القائم (PR #138) **دون إعادة إنشائه**، وتضيف
طبقة صلاحيات دقيقة قابلة للتوسعة + لوحة إدارة مجتمعية + خدمات خادمية آمنة.

## التوزيع المعتمد (المصدر لهذه المهمة)

| الحساب | النطاق | الصلاحيات |
|---|---|---|
| `anilaw2000@gmail.com` | `financial` | الخزينة والأموال فقط (مرتبط بـ `sandbox.founders`). **ممنوع** من لوحة الإدارة المجتمعية. |
| `ani.mohammed2000@gmail.com` | `admin` | الإدارة المجتمعية الكاملة (مستخدمون، تعطيل، طعون، محتوى، بلاغات، مراجعة رسائل، تدقيق). **ممنوع** من المالي ومن النشر الرسمي. |
| `ilawyerm.a.a@gmail.com` | `official` | النشر والإعلانات والتنبيهات الرسمية فقط. **ممنوع** من إدارة المستخدمين والتعطيل وحذف المحتوى ومراجعة الرسائل والمالية، ولا يدخل لوحة الإدارة. |
| أي حساب آخر | `none` | حساب عادي موثّق. لا لوحة إدارة ولا صلاحيات إدارية/مالية/رسمية. |

الفصل بين النطاقات الثلاثة صارم: لا دور يملك نطاقين معاً، ولا يُمنح الحساب
الرسمي `admin` لمجرد تمكين النشر الرسمي. الصلاحيات تُحلّ خادمياً من
`auth.uid()` عبر دوال RPC مؤمنة (security-definer)؛ لا تُستنتج من `user_metadata`
أو من بيانات الواجهة.

## البنية

```
src/features/admin-panel/
├── README.md
├── index.ts
├── permissions/catalog.ts     # مصفوفة الصلاحيات (منطق خالص، مجمد)
├── types.ts
├── hooks/useAdminPanel.ts     # حلّ الدور خادمياً (fail-closed)
├── services/
│   ├── client.ts              # عميل Supabase (حقن للاختبارات)
│   ├── guards.ts              # حراسات الواجهة (fail-closed)
│   └── rpc.ts                 # كل إجراءات RPC (fail-closed)
├── components/
│   ├── AdminPanel.tsx         # اللوحة (RTL، متجاوبة، 9 أقسام)
│   └── sections.tsx           # الأقسام التسعة
└── tests/                     # 34 اختبار وحدة
```

## migrations جديدة (لم تُطبَّق على الإنتاج)

- `supabase/migrations/20271201000000_aani_admin_panel_rbac.sql`
  جدولا `aani_admin_accounts` و`aani_admin_permissions` + الدوال الأساسية
  (`aani_admin_actor`, `aani_admin_has_permission`, `aani_admin_is_admin`,
  `aani_admin_is_financial`, `aani_admin_is_official`) والنطاقات الثلاثة
  `financial` / `admin` / `official`.
- `supabase/migrations/20271201000001_aani_admin_panel_actions.sql`
  جداول التدقيق/التعطيل/الطعون/مراجعة الرسائل/التوصية + دوال الإجراءات.
  منحة مراجعة الرسائل: `admin_id` إلزامي (`NOT NULL`) ومفتاحه الخارجي
  `ON DELETE CASCADE` — لا تناقض مع `NOT NULL`، وسجل المراجعة يبقى بعد حذف
  حساب المسؤول (`grant_id` يصبح NULL و`admin_id` محفوظ في السجل).
- `supabase/migrations/20271201000003_aani_admin_unify_rbac.sql`
  توحيد الدوال القديمة (`aani_current_account_role`, `aani_is_admin`,
  `aani_is_official`, `aani_has_permission`) على المصدر نفسه، فيعيد النطاق
  الرسمي دوره `official` وصلاحيات النشر الرسمية دون أي صلاحية مجتمعية.
- `src/modules/notification-diagnostics/sql/notification_diagnostics.sql`
  (أداة فحص الإشعارات — مستقلة، اختيارية).

> لا يُعاد تطبيق أي migration RBAC سابق. لا يُطبَّق أي شيء على Supabase الإنتاجي
> من هذه المهمة. تُراجع المigrations وتُطبَّق يدوياً بعد موافقة مستقلة.

## الأقسام التسعة

1. إدارة الحسابات والمستخدمين — `admin.users.manage`
2. التعطيل والحذف والطعون — `admin.users.suspend` / `admin.users.delete`
3. إدارة المنشورات والقصص والتعليقات — `admin.content.moderate`
4. توصية المنشورات وترويجها — `admin.posts.recommend`
5. البلاغات والمراجعة القانونية — `admin.reports.review`
6. مراجعة الرسائل المصرح بها — `admin.messages.review` (حساسة)
7. إدارة الأدوار والصلاحيات — `admin.roles.delegate`
8. أدوات فحص النظام والإشعارات — `admin.system.diagnostics`
9. سجلات التدقيق — `admin.audit.read`

كل قسم يُعرض فقط إذا ملك الحساب صلاحيته. لا يُعرض القسم المالي للإداري،
ولا لوحة الإدارة للمالي، ولا لوحة الإدارة للحساب الرسمي (`official`).

## الأمان

- كل RPC: يتحقق من الجلسة → يستخرج الهوية من `auth.uid()` → يتحقق من النطاق/
  الصلاحية → ينفّذ → **يسجّل التدقيق في نفس المعاملة** → يعيد نتيجة واضحة.
- سجل التدقيق (`aani_admin_audit_log`) append-only: لا grant إدراج/تعديل/حذف
  للعميل. القراءة عبر `aani_admin_read_audit` فقط.
- مراجعة الرسائل: تتطلب مرجع بلاغ/طلب قانوني، مدة محدودة (1..72 ساعة)، تسجّل
  من/متى/السبب/الرسائل المشمولة، **ولا تسجّل نص الرسائل**. أعلى حساسية.
- التفويض: لا مالية، لا إدارة أدوار، لا منح لغير الإداريين، لا منح الذات،
  ولا تجاوز حدّ المفوّض.
- الحسابات الثلاثة محمية من التعطيل/الحذف.

## ما بقي غير مفعّل (بلا نجاح وهمي)

- الأقسام 3 (الإشراف على المحتوى) و5 (البلاغات): تحتاج RPC قراءة/إشراف مخصّصة
  غير موجودة بعد؛ تُعرض كـ«غير مفعّلة».
- قائمة المستخدمين الكاملة: تحتاج RPC قراءة مخصّصة.
- أداة فحص الإشعارات تعمل فقط عند تفعيل العلم `VITE_AANI_NOTIFICATION_DIAGNOSTICS`
  ووجود جدول `notification_diagnostic_admins` (ترحيل الأداة).

## الاختبار

```bash
pnpm --filter @workspace/aani-social exec tsx --test \
  ./src/features/admin-panel/tests/permissions.test.ts \
  ./src/features/admin-panel/tests/guards.test.ts \
  ./src/features/admin-panel/tests/rpc.test.ts
```

اختبار SQL/RLS: `supabase/tests/aani_admin_panel.test.sql` (يتطلب PostgreSQL،
غير متاح في بيئة السحابة).