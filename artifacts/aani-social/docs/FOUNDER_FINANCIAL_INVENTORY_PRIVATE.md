# الجرد المالي للمؤسس — مصدر خاص وإعداد يدوي

هذا المستند يشرح **أين** يعيش محتوى تقرير الجرد المالي، **كيف** يُحمى، و**ما الذي يجب فعله يدوياً** قبل أن تعرض شاشة `/core/founder/financial-inventory` أي محتوى.

لا يحتوي هذا الملف على أي نص من التقرير نفسه، ولا على أي رقم أو نتيجة مالية.

## 1) أين يعيش المحتوى

- **ليس في هذا المستودع**، وليس في أي ملف يشحنه العميل: لا ملف `report.ts` ولا أي بديل عنه.
- يُحفظ ككائن JSON واحد في **حاوية Supabase Storage خاصة**: `founder-financial-inventory/report.json` (الاسم قابل للتغيير بمتغيّري البيئة أدناه).
- الحاوية **خاصة** (private): لا قراءة عامة ولا سياسة تسمح للعميل بقراءتها. لا تُنشئ سياسة `SELECT` عليها لأي دور عميل.
- شكل الكائن هو ما يتحقق منه `src/features/core-accounts/treasury-inventory/reportModel.ts`: `title`, `subtitle`, `reference[{label,value}]`, `sections[{id,title,blocks[]}]`.

## 2) كيف يُحمى

المسار الوحيد لقراءة المحتوى هو دالة Edge `financial-inventory` (`supabase/functions/financial-inventory/index.ts`، ومنطقها في `_shared/financialInventory.ts`):

1. **الجلسة**: `Authorization: Bearer <access_token>` إلزامي، وإلا 401 بلا أي قراءة.
2. **الدور**: نداء `aani_current_account_role` برمز المستدعي؛ يجب أن يكون `founder`، وإلا 403 بلا أي قراءة.
3. **الصلاحية القائمة**: نداء `aani_has_permission` بـ `p_permission = 'core.founder.financial.read'`؛ يجب أن يعود `true`، وإلا 403 بلا أي قراءة. لا صلاحية جديدة ولا تغيير في RBAC.
4. **القراءة**: فقط بعد النجاحين، تُقرأ الحاوية الخاصة بمفتاح `SUPABASE_SERVICE_ROLE_KEY` الموجود في بيئة الدالة وحدها، مع `Cache-Control: no-store`.
5. **الغياب**: ملف غير موجود → 404 صريح («لم يُرفع بعد»)، وفشل قراءة أو محتوى غير صالح → 502. لا محتوى بديل ولا نصّ مخترع في أي حالة.

العميل (`services/privateReport.ts`) يستدعي الدالة وحدها، ولا يحمل أي مفتاح خدمة، ولا يقرأ أي جدول.

## 3) الإعداد اليدوي المطلوب (لا يمكن أتمتته من هنا)

حتى تُنجَز هذه الخطوات تعرض الشاشة حالة **«غير منشور / غير مهيّأ»** بصراحة، ولا محتوى.

1. أنشئ حاوية Storage **خاصة**:
   `founder-financial-inventory` (أو الاسم الذي تضعه في `FINANCIAL_INVENTORY_BUCKET`).
2. ارفع الكائن `report.json` (أو اسم `FINANCIAL_INVENTORY_OBJECT`) بمحتوى التقرير، **من خارج المستودع** (مثلاً من `/scratchpad/aani-financial-inventory-ar.md` بعد تحويله إلى الشكل أعلاه). لا تُضِف الملف إلى git.
3. انشر الدالة: `supabase functions deploy financial-inventory`.
4. اضبط سرّ الدالة: `supabase secrets set SUPABASE_SERVICE_ROLE_KEY=...` (ومعه `SUPABASE_URL` و`SUPABASE_ANON_KEY` إن لم يكونا مضبوطين). اختياري: `FINANCIAL_INVENTORY_BUCKET` و`FINANCIAL_INVENTORY_OBJECT`.
   وCORS لا يقبل أي نطاق: المسموح هو الأصل المنشور `https://aani-social-repair.onrender.com` وأي نطاق https إضافي تضعه في `FINANCIAL_INVENTORY_ALLOWED_ORIGINS` (مفصولاً بفواصل). غير ذلك 403 بلا `Access-Control-Allow-Origin`.
5. تحقّق: حساب مؤسس مالي بصلاحية `core.founder.financial.read` يرى المحتوى؛ وأي حساب آخر يحصل على 403.

## 4) حدود يجب قولها بصراحة

- المحتوى كان **مُلتزَماً سابقاً** داخل المستودع العام (الالتزام `2c9bdb5` على الفرع `feat/founder-financial-inventory`). حذف الملف الآن **لا يمحو** المحتوى من تاريخ الفرع على GitHub: يبقى قابلاً للاستخراج من التاريخ حتى تُعاد كتابته (force-push) أو يُستبدل الفرع/PR. لا تتوفر هنا أداة لإعادة كتابة التاريخ.
- حتى إتمام الخطوات اليدوية أعلاه، **لا شيء منشور**: الشاشة تُعلن ذلك ولا تعرض محتوى.
- هذه الشاشة مرجع للقراءة فقط: لا عملية مالية، ولا Sandbox، ولا تغيير في RBAC.

## 5) الاختبارات

- `src/features/core-accounts/treasury-inventory/tests/treasuryInventory.test.ts`: غياب المحتوى من كل ملفات العميل، ومصفوفة الوصول، وغياب مفاتيح الخدمة وقراءة الجداول.
- `supabase/functions/tests/financial-inventory-edge.test.ts`: 401، 403 للدور أو الصلاحية أو فشلهما، 200 للمؤسس مع ترتيب النداءات، 404 لغياب الملف، 502 للفشل، 500 لغياب الإعداد، 405/204.
- التشغيل: `pnpm --filter @workspace/aani-social exec tsx --test ./src/features/core-accounts/treasury-inventory/tests/treasuryInventory.test.ts`، و`deno test tests/financial-inventory-edge.test.ts` داخل `artifacts/aani-social/supabase/functions`.
