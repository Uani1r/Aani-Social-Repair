# OTA المستضاف ذاتياً — Supabase Edge Functions + Storage

هذا الدليل يشرح تحويل تحديثات Capgo OTA في تطبيق آني إلى استضافة ذاتية مجانية
عبر Supabase وحدها، دون أي اتصال افتراضي بسحابة Capgo.

- **خادم فحص التحديثات:** `supabase/functions/aani-ota-updates/index.ts`
- **التخزين:** حاوية مستقلة باسم `aani-ota` (لا تُستخدم `aani-media`).
- **الإعداد في التطبيق:** `capacitor.config.ts` يوجّه `updateUrl` إلى دالة
  المشروع `auqqqwfjxrxizlmeweka.supabase.co`، ويضبط `statsUrl: ""` و
  `channelUrl: ""` فلا يبقى أي اتصال افتراضي بسحابة Capgo.
- **السكربت:** `scripts/publish-ota.mjs` والأمر `pnpm run package`.

> **مهم:** لا شيء من الخطوات السحابية التالية نُفّذ تلقائياً. هي خطوات تُنفَّذ
> مرة واحدة من مالك المشروع (أو عند كل نشر لاحق للسكربت فقط).

## 1) إنشاء الحاوية `aani-ota` مرة واحدة

من Supabase Dashboard → Storage → New bucket:

- الاسم: `aani-ota`
- Public bucket: **مفعّل** (كي تنزّل الإضافة الحزم بلا مفاتيح).

أو عبر SQL:

```sql
insert into storage.buckets (id, name, public)
values ('aani-ota', 'aani-ota', true)
on conflict (id) do update set public = true;
```

**الرفع والحذف لمالك الخدمة فقط:** لا تُنشئ سياسات `insert` أو `update` أو
`delete` على `storage.objects` لهذه الحاوية لـanon أو authenticated. مفتاح
`service_role` يتجاوز RLS، وسكربت النشر وحده هو من يرفع. التنزيل العام للحزم
يتم عبر المسار العام `/storage/v1/object/public/aani-ota/...`.

## 2) نشر Edge Function مرة واحدة

يتطلب Supabase CLI مثبتاً ومسجّلاً (`supabase login`) ومربوطاً بالمشروع
`auqqqwfjxrxizlmeweka`. نفّذ الأمر من مجلد التطبيق `artifacts/aani-social` لأن
ملف `supabase/config.toml` موجود هناك:

```sh
cd artifacts/aani-social
supabase functions deploy aani-ota-updates --project-ref auqqqwfjxrxizlmeweka
```

أو من جذر المستودع بأمر واحد بلا تغيير المجلد الحالي:

```sh
(cd artifacts/aani-social && supabase functions deploy aani-ota-updates --project-ref auqqqwfjxrxizlmeweka)
```

ويمكن أيضاً النشر من Dashboard → Edge Functions. التحقق من JWT معطّل لهذه الدالة
وحدها في `supabase/config.toml` (`verify_jwt = false`) لأن فحص التحديث يحدث بلا
جلسة مستخدم.

الدالة:

- تقبل `POST` فقط بالحقول التي ترسلها إضافة Capgo.
- تقبل `app_id` المطابق حصراً لـ`com.aani.social`.
- تقرأ `latest.json` من الحاوية `aani-ota`.
- تعيد `version` و`url` و`checksum` عند وجود إصدار أحدث.
- تعيد `200` بالجسم `{"error":"no_new_version_available","message":"No new version available"}`
  عند عدم وجود تحديث.
- لا تسجّل `device_id` ولا بيانات شخصية، ولا ترفع أو تكتب أي شيء.

## 3) مكان الأسرار (خارج Git)

- `SUPABASE_SERVICE_ROLE_KEY`: يُستخدم **محلياً أو في CI** فقط عند تشغيل سكربت
  النشر. اجعله متغير بيئة في الطرفية أو سرّاً في GitHub Actions. **لا تضعه** في
  `.env` المرفوع ولا في ملفات `VITE_*` ولا في إعدادات Capacitor ولا في أي ملف
  يدخل حزمة التطبيق.
- `SUPABASE_URL`: `https://auqqqwfjxrxizlmeweka.supabase.co` (قيمة عامة).
- الدالة لا تحتاج أي سر إضافي؛ `SUPABASE_URL` متاح لها تلقائياً في بيئة Supabase.

## 4) إصدار تحديث OTA لاحقاً بأمر واحد

من مسار التطبيق `artifacts/aani-social`:

```sh
export SUPABASE_URL="https://auqqqwfjxrxizlmeweka.supabase.co"
export SUPABASE_SERVICE_ROLE_KEY="<service_role_key>"
pnpm run package
```

أو من جذر المستودع:

```sh
SUPABASE_URL="https://auqqqwfjxrxizlmeweka.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="<service_role_key>" \
pnpm --filter @workspace/aani-social run package
```

السكربت يقوم بالترتيب:

1. بناء الواجهة بالأمر `pnpm run build` الحالي (`dist/public`).
2. اختيار الإصدار ورفض غير الصالح أو المكرر.
3. إنشاء ZIP عبر Capgo CLI الرسمي (`pnpm exec capgo bundle zip ... --json`)
   مع checksum SHA-256.
4. التحقق من وجود `index.html` في جذر الحزمة ومن تطابق checksum.
5. رفع الحزمة إلى `aani-ota/bundles/<version>-<timestamp>.zip` باسم فريد
   (`x-upsert: false`، فلا تُستبدل حزمة سابقة).
6. التحقق من نجاح الرفع عبر `HEAD` على الرابط العام **قبل** تحديث الإصدار النشط.
7. رفع `aani-ota/latest.json` (بـ`x-upsert: true`) بالحقول:
   `version`, `url`, `checksum`, `createdAt`, `appId`.
8. لا يطبع أي مفتاح أو سر في السجلات.

## 5) زيادة الإصدار

الأوامر التالية تُنفَّذ من مجلد التطبيق `artifacts/aani-social` (ومن جذر
المستودع أضف `--filter @workspace/aani-social run` قبل `package`).

- افتراضياً يرفع السكربت رقم `patch` تلقائياً (مثلاً `1.0.0` → `1.0.1`)، وأول
  نشر يكون `1.0.0`.
- لإصدار أكبر صراحةً استخدم `--version` بإصدار SemVer صالح وأحدث من المنشور:

```sh
pnpm run package -- --version 1.2.0
```

- يُرفض الإصدار غير الصالح (مثل `1.2` أو `v1.2.3`) والمكرر أو الأقدم من
  المنشور، ويُرفض أيضاً أي إصدار له حزمة مرفوعة سابقاً في `bundles/`.
- **مهم:** يجب أن يكون رقم إصدار الحزمة أحدث من إصدار التطبيق الأصلي المثبت
  على الجهاز كي تعرضه الدالة تحديثاً. إن كانت نسخة المتجر `1.0.0` فابدأ أول
  OTA بـ`1.0.1` أو أعلى (مثلاً `pnpm run package -- --version 1.0.1`).

## 6) التراجع إلى إصدار سابق

الطريقة الآمنة والمعتمدة: أعد بناء الكود السابق وانشره **برقم إصدار أحدث**:

1. ارجع إلى الالتزام/الوسم السابق في المشروع ثم شغّل سكربت النشر من
   `artifacts/aani-social` (هو يبني الواجهة بنفسه).
2. انشر بـ`--version` أحدث من الإصدار النشط، مثلاً إن كان النشط `1.0.3`:
   ```sh
   pnpm run package -- --version 1.0.4
   ```
3. `latest.json` يشير الآن إلى حزمة الكود السابق برقم أحدث، فتنزّلها الأجهزة
   وتطبّقها في الخلفية كالمعتاد.

يمكن كذلك تعديل `aani-ota/latest.json` يدوياً من Dashboard → Storage ليشير إلى
حزمة سابقة مرفوعة (مع `version` و`url` و`checksum` الصحيحة و`appId:
com.aani.social`). لكن الإضافة تقارن الإصدارات، فقد لا تعتبر الإصدار الأقدم
تحديثاً؛ لذلك إعادة النشر برقم أحدث أضمن. لا تحذف الحزم القديمة إن أردت
الاحتفاظ بخيار التراجع.

## 7) الفرق بين تحديث Web OTA وتحديث Native

- **Web OTA (هذا النظام):** يستبدل ملفات الويب فقط (`index.html`، JS، CSS،
  صور الواجهة) داخل غلاف Capacitor. لا يحتاج مراجعة متجر، ولا يغيّر الصلاحيات
  ولا الوحدات الأصلية ولا الدفع. مناسب لإصلاحات الواجهة والمنطق داخل الويب.
- **تحديث Native:** أي تغيير في كود Swift/Kotlin أو الإضافات الأصلية أو
  `Info.plist`/`AndroidManifest.xml` أو الصلاحيات أو Firebase/AdMob أو التوقيع
  يحتاج نسخة متجر جديدة (App Store / Google Play) مع مراجعة. بعد نشر نسخة
  أصلية جديدة يجب أن تحمل الحزمة الأصلية إعداد OTA المحدّث، وأي OTA لاحق يجب
  أن يكون متوافقاً مع النسخة الأصلية المثبتة (CapacitorUpdater لا يستبدل الكود
  الأصلي). راجع أيضاً `docs/APP_STORE_OTA_REVIEW_NOTES.md`.

## 8) حدود المجانية والحصص

خطة Supabase المجانية تكفي لهذا الاستخدام عادةً، لكن الحدود قابلة للتغيير من
Supabase؛ راجع صفحة الأسعار الحالية قبل الاعتماد على أرقام محددة. القيود
التقريبية المعتادة:

- **تخزين الملفات:** نحو 1 GB (حزم OTA المضغوطة عادة أصغر بكثير؛ احتفظ بعدد
  محدود من الحزم القديمة إن اقتربت من الحد).
- **نقل البيانات (Egress):** نحو 5 GB شهرياً (كل تنزيل حزمة من الأجهزة يُحسب
  ضمن النقل؛ حزم أصغر = استهلاك أقل).
- **Edge Functions:** نحو 500 ألف نداء شهرياً (نداء فحص واحد لكل فتح/عودة
  للتطبيق حسب `autoUpdate: 'atBackground'`).
- **الحاوية العامة:** التنزيل العام لا يحتاج مفاتيح، لذا لا تضع أي ملفات خاصة
  في `aani-ota`؛ هي لحزم OTA و`latest.json` فقط.

عند تجاوز الحصة قد يتوقف الرفع أو التنزيل مؤقتاً؛ راقب الاستخدام في
Dashboard → Usage.
