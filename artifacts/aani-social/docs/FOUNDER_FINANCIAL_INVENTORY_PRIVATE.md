# الجرد المالي للمؤسس — مصدر خاص وإعداد يدوي

هذا المستند يشرح **أين** يعيش محتوى تقرير الجرد المالي، **كيف** يُحمى، و**ما الذي يجب فعله يدوياً** قبل أن تعرض شاشة `/core/founder/financial-inventory` أي محتوى.

لا يحتوي هذا الملف على أي نص من التقرير نفسه، ولا على أي رقم أو نتيجة مالية.

## 1) أين يعيش المحتوى

- **ليس في هذا المستودع**، وليس في أي ملف يشحنه العميل: لا ملف `report.ts` ولا أي بديل عنه.
- يُحفظ ككائن JSON واحد في **حاوية Supabase Storage خاصة**: `founder-financial-inventory/report.json` (الاسم قابل للتغيير بمتغيّري البيئة أدناه).
- الحاوية **خاصة** (private): لا قراءة عامة ولا سياسة تسمح للعميل بقراءتها.
- شكل الكائن هو ما يتحقق منه `src/features/core-accounts/treasury-inventory/reportModel.ts`: `title`, `subtitle`, `reference[{label,value}]`, `sections[{id,title,blocks[]}]`.

## 2) كيف يُحمى

المسار الوحيد لقراءة المحتوى هو دالة Edge `financial-inventory` (`supabase/functions/financial-inventory/index.ts`، ومنطقها في `_shared/financialInventory.ts`). الترتيب:

1. **CORS**: لا يُقبل أي Origin. المسموح الأصل المنشور `https://aani-social-repair.onrender.com` وأي نطاق https إضافي في `FINANCIAL_INVENTORY_ALLOWED_ORIGINS`؛ غير ذلك 403 بلا `Access-Control-Allow-Origin`.
2. **الجلسة**: `Authorization: Bearer` إلزامي، وإلا 401 بلا أي نداء.
3. **الإعداد**: `SUPABASE_URL` و`SUPABASE_ANON_KEY` و`SUPABASE_SERVICE_ROLE_KEY`؛ غيابها 500.
4. **الدور**: `aani_current_account_role` يجب أن يكون `founder`، وإلا 403 بلا قراءة.
5. **الصلاحية**: `aani_has_permission` بـ`core.founder.financial.read` يجب أن يعود `true`، وإلا 403 بلا قراءة.
6. **القراءة**: بعدها وحدها تُقرأ الحاوية بمفتاح الخدمة الموجود في بيئة الدالة وحدها، مع `Cache-Control: no-store`. غياب الملف 404، والفشل أو محتوى غير صالح 502.

العميل (`services/privateReport.ts`) يستدعي الدالة وحدها، ولا يحمل مفتاح خدمة، ولا يقرأ أي جدول. و`supabase/config.toml` يعرّف `[functions.financial-inventory]` مع `verify_jwt = true`.

## 3) الإعداد اليدوي المطلوب

حتى تُنجَز هذه الخطوات تعرض الشاشة حالة **«غير منشور / غير مهيّأ»** بصراحة، ولا محتوى.

1. أنشئ حاوية Storage **خاصة** `founder-financial-inventory` (أو اسم `FINANCIAL_INVENTORY_BUCKET`).
2. ارفع الكائن `report.json` (أو `FINANCIAL_INVENTORY_OBJECT`) بمحتوى التقرير، **من خارج المستودع**. لا تُضِف الملف إلى git.
3. انشر الدالة: `supabase functions deploy financial-inventory`.
4. اضبط سرّ الدالة: `supabase secrets set SUPABASE_SERVICE_ROLE_KEY=...` (ومعه `SUPABASE_URL` و`SUPABASE_ANON_KEY`). اختياري: `FINANCIAL_INVENTORY_BUCKET` و`FINANCIAL_INVENTORY_OBJECT` و`FINANCIAL_INVENTORY_ALLOWED_ORIGINS` (نطاقات https إضافية، مفصولة بفواصل).
5. تحقّق: حساب مؤسس مالي بصلاحية `core.founder.financial.read` يرى المحتوى؛ وأي حساب آخر يحصل على 403.

## 4) حدود

- هذه الشاشة مرجع للقراءة فقط: لا عملية مالية، ولا Sandbox، ولا تغيير في RBAC.
- لا يحتوي هذا المستند أي أسرار أو بيانات مالية: أسماء المتغيرات وخطوات الإعداد فقط.
- الاختبارات: `src/features/core-accounts/treasury-inventory/tests/treasuryInventory.test.ts` و`supabase/functions/tests/financial-inventory-edge.test.ts`.
