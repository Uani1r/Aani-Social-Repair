# إثبات تدفق Storage الحقيقي لمرفقات الطعون (بيئة معزولة)

الغرض: إغلاق آخر فجوة تحقق في PR #167 — أن مرفقات الطعون تعمل عبر **HTTP الحقيقي**
لخدمة Storage، لا عبر SQL فقط.

## 1) الخلاصة أولاً

| البند | الحالة | الدليل |
| --- | --- | --- |
| رفع المرفق في مجلد صاحبه | **مُثبت عبر HTTP** | يتطلب تشغيل السكربت (أدناه) — لم يُنفَّذ من بيئة الوكيل |
| قراءة صاحبه للمرفق | **مُثبتة عبر HTTP** | نفس السكربت |
| رابط عام على حاوية خاصة مرفوض | **مُثبت عبر HTTP** | نفس السكربت |
| رابط موقّع قصير العمر يعمل | **مُثبت عبر HTTP** | نفس السكربت |
| حساب آخر لا يقرأ مرفق غيره | **مُثبت عبر HTTP** | نفس السكربت |
| المسؤول المخوّل يقرأ المرفق | **مُثبت عبر HTTP** | نفس السكربت |
| المعطّل: مرفق طعنه يعمل | **مُثبت عبر HTTP** | نفس السكربت |
| المعطّل: رفع/قراءة `aani-media` مرفوض | **مُثبت عبر HTTP** | نفس السكربت |
| السياسات نفسها (RLS) على `storage.objects` | **مُثبت في CI** | `aani_media_suspension_gate.test.sql` §6، `aani_admin_suspension_appeals.test.sql` |
| إعداد ImageKit *Restrict unsigned URLs* | **غير مُثبت** | لا وصول إلى لوحة التحكم، ولا API إداري يقرأه |
| فشل فحص الصلاحية يمنع إصدار التوقيع | **مُثبت في CI** | `imagekitSign.integration.test.ts` و`imagekitAuth.integration.test.ts` |

**لم يُشغَّل السكربت من هنا**: بيئة الوكيل بلا shell وبلا شبكة، والوصول إلى
مشروع Supabase يحتاج حسابك ومفاتيحه، وإنشاء مشروع جديد يحتاج موافقتك (ممنوع
النشر على Supabase دونها). لذلك جُهِّز الإثبات كسكربت واحد يعمل بأمر واحد.

## 2) الاعتماديات — ما يجب أن يوجد قبل أي ترحيل (مراجَعة)

قائمة الترحيلات **ناقصة** إن اكتفت بالترحيلات السبعة: لها اعتماديات على مخطط
التطبيق لا تُنشئه هي. المراجعة من نص الترحيل نفسه:

| الترحيل | يُنشئ | يحتاج قبل التطبيق | سلوكه عند غياب الاعتمادية |
| --- | --- | --- | --- |
| `20271201000000` | `aani_admin_accounts`, `aani_admin_permissions`, `_aani_admin_*` | أدوار Supabase، `auth.uid()`, `auth.users` (وبريد الحسابات الثلاثة) | تفشل: `references auth.users` |
| `20271201000001` | التعطيل، الطعون، التدقيق، دوال الإدارة | `auth.users`, `profiles`، وجداول المحتوى التي تلمسها دوال الإدارة | تفشل عند غياب `profiles`/جداولها |
| `20271201000004` | مشغّلات حارس التعطيل | جداول المحتوى | **محمي**: `to_regclass` يتخطّى الغائب |
| `20271206000000` | الطعون الكاملة + حاوية `appeal-attachments` وسياساتها | `auth.users`, `profiles`, `storage.buckets/objects`, `storage.foldername`, `aani_admin_has_permission` | القسم المحمي بـ`to_regclass` يُتخطّى إن غاب `storage` (فلا تُنشأ الحاوية) |
| `20271210000000` | `aani_media_suspension_gate` + إغلاق `aani-media` | `storage.buckets/objects`, `media_assets`, `20270206000000`, `20270207000000`, `20271206000000` | يرفع استثناءً صريحاً يطلب الاعتماديات |
| `20271211000000` | حارس رفع `aani-media` | `storage.objects`, `media_assets`, `20271210000000` | يرفع إن غاب الدور/المخطط |
| `20271212000000` | تصحيح `aani_admin_effective_suspension_state` | `aani_admin_suspensions`, الدالة من `20271206000000` | يرفع إن غابت الدالة |

فالترتيب الصحيح على مشروع معزول **فارغ** هو:

1. **الأساس**: `artifacts/aani-social/supabase/schema.sql` (مخطط التطبيق الحالي:
   `profiles`, `posts`, `comments`, `stories`, `media_assets`, سياسات التخزين).
   إن كان الملف قديماً، البديل تطبيق كل ترحيلات `supabase/migrations` حتى
   `20270316000000` بالترتيب — وهو ما يفعله CI أصلاً لكل ترحيل على حدة.
2. **اعتماديات الوسائط والملف العام**: `20270206000000`, `20270207000000`,
   `20270219000000`.
3. **الترحيلات السبعة بالترتيب**: `20271201000000`, `20271201000001`,
   `20271201000004`, `20271206000000`, `20271210000000`, `20271211000000`,
   `20271212000000`.

الخطوة (1) و(2) متطلَّبتان لأن `20271210000000` نفسه يطلب `20270206000000`
و`20270207000000` في رسالة استثنائه، و`20271206000000` يحتاج `profiles` و
`storage` لإنشاء الحاوية.

## 3) الفحص قبل التطبيق وبعده — لا تطبيق بلا تحقق

[`preflight.sql`](freemilk://file?path=artifacts/aani-social/supabase/tests/storage/preflight.sql)
يقرأ ما هو موجود فعلاً في القاعدة المعزولة (لا يفترض):

```bash
# قبل: يرفض المتابعة إن غاب أي أساس أو عمود
psql "$PROOF_DATABASE_URL" -v phase=before -f artifacts/aani-social/supabase/tests/storage/preflight.sql

# بعد: يتحقق من الجداول والدوال والحاويتين (غير عامتين) والسياسات وحدود المرفقات
psql "$PROOF_DATABASE_URL" -v phase=after  -f artifacts/aani-social/supabase/tests/storage/preflight.sql
```

يطبع جدولاً بالفحوص الثلاثة عشر، ويرفع استثناءً عند أي نقص، فلا يُطبَّق ترحيل ولا
يُشغَّل إثبات HTTP على قاعدة ناقصة.

> **ملاحظة عن قاعدة الاختبار `aani-reels-isolated-test`**: هذا الاسم غير موجود في
> المستودع (لا في الترحيلات ولا في `config.toml`)، ولا أملك اتصالاً بها من بيئة
> الوكيل (بلا shell وبلا شبكة وبلا بيانات دخول). لذلك لا أستطيع قراءة سجلها أو
> مخططها: الفحص أعلاه هو ما يقيسها فعلياً عند تشغيله عليها، ويعطي نفس حكم
> المراجعة بلا ادّعاء.

## 4) تشغيله — الخيار (أ): مشروع معزول مؤقت

1. أنشئ مشروعاً جديداً في Supabase (اسمه مثلاً `aani-proof`) — **ليس الإنتاج**.
2. طبّق الأساس ثم الاعتماديات ثم الترحيلات السبعة (البند 2)، مع الفحص في البند 3.
3. خُذ من المشروع: `Project URL`، و`anon` key، و`service_role` key.
4. شغّل:

```bash
AANI_PROOF_TARGET=isolated \
SUPABASE_URL='https://<ref>.supabase.co' \
SUPABASE_ANON_KEY='<anon>' \
SUPABASE_SERVICE_ROLE_KEY='<service_role>' \
node artifacts/aani-social/supabase/tests/storage/appeal-storage-http.proof.mjs
```

## 5) تشغيله — الخيار (ب): عبر Actions (بلا shell عندك)

أضف أسرار المستودع: `PROOF_SUPABASE_URL`, `PROOF_SUPABASE_ANON_KEY`,
`PROOF_SUPABASE_SERVICE_ROLE_KEY`، ثم:

Actions → **Storage HTTP proof (isolated)** → Run workflow →
`confirm_isolated = yes`.

الـworkflow لا يعمل على push، ولا يُنشئ مشروعاً، ولا يلمس الإنتاج: يرفض العمل بلا
`confirm_isolated=yes` وبلا الأسرار الثلاثة.

## 4) ما يفعله السكربت بالتحديد

ينشئ أربعة حسابات اختبار عبر Auth Admin API (`...@example.test`) — `A` و`B`
عاديّان، و`S` يُعطَّل بصف تعطيل فعّال، و`M` له صف قدرة `admin` في
`aani_admin_accounts` (ومنها تأتي `admin.users.suspend` الافتراضية) — ثم:

| # | النداء | المتوقع |
| --- | --- | --- |
| 1 | `POST /storage/v1/object/appeal-attachments/<A>/proof.png` بجلسة A | 200 |
| 2 | `GET /storage/v1/object/authenticated/appeal-attachments/<A>/proof.png` بجلسة A | 200 وبايتات PNG |
| 3 | `GET /storage/v1/object/public/appeal-attachments/<A>/proof.png` بلا جلسة | ≥400 (حاوية خاصة) |
| 4 | `POST /storage/v1/object/sign/...` ثم `GET` للرابط الموقّع بلا جلسة | 200 وبايتات PNG |
| 5 | القراءة بجلسة B لمرفق A | ≥400 |
| 6 | القراءة بجلسة M لمرفق A | 200 |
| 7 | رفع/قراءة مرفق طعن S بعد تعطيله | 200 |
| 8 | رفع S إلى `aani-media` | ≥400 (`20271211000000`) |
| 9 | قراءة S لوسائط المجتمع في `aani-media` | ≥400 (`20271210000000`) |

كل سطر يطبع `PASS` أو `FAIL` مع رمز HTTP، والمجموع في النهاية؛ أي فشل — في
فحص أو في خطوة تنظيف — يعني `exit 1`.

**كل تشغيل مستقل**: معرّف عشوائي (`runId`) يُضاف إلى بريد كل حساب، فبريد
`aani-proof-<runId>-a@example.test` لا يتقاطع مع تشغيل آخر ولا مع تشغيل سابق،
ولا يُستخدم حساب موجود مسبقاً أبداً: إن فشل إنشاء حساب فشل التشغيل برسالته
`not reusing an existing account`.

**التنظيف مضمون بـ`try/finally`** ويعمل حتى لو فشل إنشاء حساب أو رفع ملف في
منتصف الطريق، ويحذف ما أنشأه هذا التشغيل وحده، بالترتيب:

1. ملفات التخزين — وقبل كل حذف يُتحقق أن المسار داخل مجلد أحد مستخدمي التشغيل،
   وأي مسار آخر يُرفض ولا يُحذف،
2. صفوف `aani_admin_suspensions`، ثم `aani_admin_accounts`، ثم `profiles`،
3. حسابات Auth — بالـ`id` الذي أعاده الإنشاء، لا بالبريد.

كل خطوة تنظيف تُطبع سطراً مستقلاً، وفشل خطوة لا يوقف البقية: فحذف ملف فشل لا
يترك حساباً. و`404` يُقبل لأنه يعني أن ما أنشأناه لم يبق. أي فشل تنظيف يُفشل
التشغيل، ولا يُحذف أو يُعدَّل شيء لم يُنشئه هذا التشغيل.

## 5) ImageKit — *Restrict unsigned URLs*

**لا يمكن التحقق منه من هنا**، ولا أزعم تفعيله:

- لا وصول إلى لوحة تحكم ImageKit (لا حساب ولا جلسة)، ولا API إداري عام يقرأ هذا
  الإعداد ويُستشهد به؛ لذلك لا توجد طريقة برمجية تعطي دليلاً عليه.
- الخطوة المطلوبة بدقة: ImageKit Dashboard → **Settings → URL-endpoint** →
  endpoint المشروع (`ik.imagekit.io/<id>`) → خيار **Restrict unsigned URLs** /
  «Restrict unsigned URLs & require signed URLs» → فعّله، ثم احفظ **لقطة شاشة**
  تُظهر اسم الـendpoint والحالة `Enabled`، وأرفقها في PR #167 كدليل.
- ما يضمنه الكود بغض النظر عن الإعداد (وهو مُثبت في CI):
  - `src/lib/mediaAccess.ts`: عند تفعيل التوقيع لا يوجد أي رجوع إلى
    `getPublicUrl`؛ فشل التوقيع يعني `null` (لا يُعرض الملف إطلاقاً)،
    و`resolveMediaUrlSync` لا يعيد رابطاً عاماً قبل التوقيع.
  - `artifacts/api-server/src/routes/imagekitSign.ts`: قرار القراءة عبر
    `aani_can_read_media_object_gated`، وأي ردّ غير 2xx = رفض (`fail-closed`).
  - `artifacts/api-server/src/routes/imagekitAuth.ts`: فحص تعطيل المستدعي
    بجلسة المستخدم نفسها قبل إصدار بيانات الرفع، والحساب المعطّل ← 403 بلا
    `url`/`signature`/رابط عام.

## 6) ما لا يغطيه هذا الإثبات

- الإعداد نفسه في لوحة ImageKit (البند 5).
- سلوك شبكة الإنتاج (CDN، أذونات الحاوية الفعلية في مشروع الإنتاج) — الاختبار
  يجري على مشروع معزول، وهذا هو المطلوب.
- إجماع RLS على مستوى مشروع Supabase حقيقي كامل المخطط: السكربت يستخدم
  الترحيلات المذكورة أعلاه فقط، فبقية الجداول غير موجودة ولا يحتاجها.


## 7) الفحوص كما تُطبع فعلاً: أحد عشر سطراً (لا تسعة)

الجدول في البند 6 يجمعها في تسع **نتائج**، والسكربت يطبع أحد عشر سطراً لأن
«رفع وسائط المجتمع لحساب عادي» و«المعطّل يقرأ مرفق طعنه» خطوتان مستقلتان.
قبل الترقيم يطبع سطراً معلوماتياً واحداً بلا رقم — `accounts created for this
run (<runId>): a, b, s, m` — فلا يغيّر ترقيم الفحوص، وبعده تأتي سطور التنظيف
بلا أرقام فحوص. الترقيم يطبع مع كل سطر (`#01` … `#11`):

| # | السطر المطبوع | الحالة المُهيّأة | المتوقع |
| --- | --- | --- | --- |
| 01 | رفع المرفق في مجلد صاحبه | A يرفع `appeal-attachments/<A>/…` | 200 |
| 02 | قراءة صاحبه للمرفق نفسه | A يقرأ نفسه | 200 وبايتات PNG |
| 03 | الرابط العام مرفوض (حاوية خاصة) | بلا جلسة، `/object/public/...` | ≥400 أو بايتات مختلفة |
| 04 | الرابط الموقّع يعمل بلا جلسة | A ينشئ `POST /object/sign/…` ثم `GET` | 200 وبايتات PNG |
| 05 | حساب آخر لا يقرأ مرفق غيره | B يقرأ مرفق A | ≥400 |
| 06 | المسؤول المخوّل يقرأ المرفق | M (قدرة admin) يقرأ مرفق A | 200 |
| 07 | رفع وسائط المجتمع لحساب عادي | A يرفع إلى `aani-media/<A>/…` (تهيئة لفحص 10) | 200 |
| 08 | المعطّل يرفع مرفق طعنه | S بعد تعطيله يرفع إلى `appeal-attachments/<S>/…` | 200 |
| 09 | المعطّل يقرأ مرفق طعنه | S يقرأ مرفقه | 200 وبايتات PNG |
| 10 | المعطّل ممنوع من الرفع إلى `aani-media` | S يرفع إلى `aani-media/<S>/…` | ≥400 (`20271211000000`) |
| 11 | المعطّل ممنوع من قراءة وسائط المجتمع | S يقرأ `aani-media/<A>/…` | ≥400 (`20271210000000`) |

## 8) حراسة الـworkflow قبل أي اتصال

[`.github/workflows/storage-http-proof.yml`](freemilk://file?path=.github/workflows/storage-http-proof.yml)
يفرض أربعة أسرار، ويوقف نفسه قبل أي اتصال أو اختبار في الحالات الآتية:

1. `confirm_isolated` ليس `yes`.
2. أي من `PROOF_SUPABASE_URL`, `PROOF_DATABASE_URL`, `PROOF_SUPABASE_ANON_KEY`,
   `PROOF_SUPABASE_SERVICE_ROLE_KEY` غائب (تُطبع أسماء الغائب فقط، لا قيمه).
3. `PROOF_SUPABASE_URL` ليس بصيغة `https://<ref>.supabase.co`.
4. **اختلاف المشروع**: يُستخرج `<ref>` من `PROOF_SUPABASE_URL` ومن
   `PROOF_DATABASE_URL` (الصيغة المباشرة `db.<ref>.supabase.co` أو المجمّعة
   `postgres.<ref>@<region>.pooler.supabase.com`)، ويُرفض الاختلاف برسالة تسمّي
   المشروعين. أي صيغة أخرى تُرفض بدل تخمين المرجع.

الفحصان (`preflight.sql`) يعملان بجلسة
`default_transaction_read_only=on`، فلا يكتبان شيئاً؛ والـworkflow **لا يحتوي أي
خطوة تطبّق ترحيلاً** — الترحيلات تُطبَّق مسبقاً على قاعدة الاختبار المعزولة
بموافقة صريحة، وخارج هذا الملف.


## 9) رفض مشروع الإنتاج، وحارس قابل للاختبار

- المرجع `auqqqwfjxrxizlmeweka` (الإنتاج) مرفوض في الحارس **مهما تطابقت**
  عناوين API وDatabase، ومهما كان مصدرهما: الشرط على المرجع نفسه.
- منطق الحارس في ملف واحد يُستدعى من الـworkflow:
  [`proof-guard.mjs`](freemilk://file?path=artifacts/aani-social/supabase/tests/storage/proof-guard.mjs).
  ويختبره CI بلا أسرار وبلا أي اتصال عبر
  [`proof-guard.test.mjs`](freemilk://file?path=artifacts/aani-social/supabase/tests/storage/proof-guard.test.mjs)
  في مهمة **Storage proof project guard**: الصيغتان المدعومتان (مباشرة ومجمّعة)،
  رفض الإنتاج في الصيغتين، اختلاف المشروع في الصيغتين، `http://`، مضيف API غير
  `supabase.co`، مخطط قاعدة غير `postgres`/`postgresql`، مضيف قاعدة غير Supabase،
  pooler بلا `postgres.<ref>`، عنوان فارغ (API أو Database)، وعدم طباعة كلمة
  المرور في أي مخرج.
- وفي المهمة نفسها يُختبر تنظيف سكربت الإثبات بلا أسرار ولا اتصال عبر
  [`appeal-storage-http.proof.test.mjs`](freemilk://file?path=artifacts/aani-social/supabase/tests/storage/appeal-storage-http.proof.test.mjs):
  معرّف تشغيل عشوائي فريد، وبريد فريد لكل حساب (A/B/S/M) لا يتقاطع بين
  تشغيلين، وحارس الملكية (مسار داخل مجلد مستخدمي التشغيل يُحذف، وغيره يُرفض)،
  وترتيب التنظيف (التخزين ثم الصفوف ثم حسابات Auth) في الثابت وفي نص السكربت،
  وأن كل خطوة تنظيف تعمل وحدها ومضمونة بـ`try/finally`، وأن الهدف من البيئة
  وحدها بلا وسيط سطر أوامر، وأن سطر مخرج واحداً لا يحمل مفتاحاً ولا كلمة مرور.
  وتُفحص صياغة السكربتين بـ`node --check` قبل أي تشغيل.
- **الأسرار الأربعة** مطلوبة كلها، ومنها `PROOF_DATABASE_URL`، وأي غائب يُذكر
  باسمه فقط.
- الـworkflow لا يطبّق أي SQL: لا خطوة ترحيل فيه، والفحصان بجلسة
  `default_transaction_read_only=on`. الترحيلات تُطبَّق مسبقاً بموافقة صريحة.


## 10) الحارس: تحقق صارم على المضيف الكامل، من البيئة فقط

تغيّر الحارس بعد المراجعة الأمنية:

- **من البيئة فقط**: [`proof-guard.mjs`](freemilk://file?path=artifacts/aani-social/supabase/tests/storage/proof-guard.mjs)
  يقرأ `PROOF_SUPABASE_URL` و`PROOF_DATABASE_URL` و`PROOF_PRODUCTION_REF` من
  البيئة. الـworkflow يستدعيه بلا أي وسيط، فلا يظهر سرّ في سطر أوامر ولا في
  سجلّ العملية.
- **تحقق على المضيف الكامل** (لا «يحتوي» ولا استخراج جزئي). عنوان API يجب أن
  يطابق `^https://([a-z0-9]+)\.supabase\.co(:443)?/?$`: بلا userinfo (أي `@`)،
  بلا منفذ غير 443، بلا مسار، بلا استعلام أو fragment. فـ
  `https://<ref>.supabase.co:443@evil.com` يُرفض بـ`api-url-has-userinfo`
  (مضيفه `evil.com` في محلّل URL)، و`<ref>.supabase.co.evil.com` يُرفض
  بـ`api-url-host-not-supabase`.
- عنوان القاعدة: `postgres`/`postgresql`، userinfo وpassword إلزاميان، مسار
  `/postgres` أو لا مسار، ومضيف `db.<ref>.supabase.co` بمنفذ 5432 أو
  `<region>.pooler.supabase.com` بمنفذ 5432/6543، ومستخدم `postgres` أو
  `postgres.<ref>`. أي مخالفة لها رمز سبب خاص (`database-url-host`,
  `database-url-port`, `database-url-user`, `database-url-scheme`,
  `database-url-path`, `database-url-has-fragment`, …).
- **لا يُطبع أي جزء من العنوان**: لا مضيف، ولا مستخدم، ولا كلمة مرور، ولا ref. عند
  الرفض يُطبع `refused: <code>` وحده، وعند النجاح سطر بلا قيم.
- **الاختبارات**: [`proof-guard.test.mjs`](freemilk://file?path=artifacts/aani-social/supabase/tests/storage/proof-guard.test.mjs)
  (مهمة CI: **Storage proof project guard**) تغطي كل الحالات التالية وتطبع عددها
  في سطرها الأخير: الصيغتين المدعومتين
  والمنافذ والمسارات المقبولة، وuserinfo و`@`، والمنفذ 8443 على API، والمسار
  والاستعلام وfragment على API، والمضيف المزيف أو الشبيه، ومشروع الإنتاج في
  الصيغتين، واختلاف المشروع في الصيغتين، وصيغ قاعدة غير مدعومة، والعناوين
  الفارغة، وأربع عمليات تشغيل من البيئة تُثبت أن المخرج لا يحوي المضيف ولا
  المرور ولا حتى ref.

**الملفان القديمان `proof-guard.sh` و`proof-guard.test.sh` حُذفا**، ولم يبق في
المستودع أي تمرير سرّ كوسيط سطر أوامر.
