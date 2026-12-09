# توقيع نسخة Android الإنتاجية — مفتاح Aani و APK

هذه الوثيقة تصف إنشاء مفتاح توقيع Aani، وحفظ نسخته الاحتياطية المشفّرة
كـrelease asset دائم نسبياً، وبناء APK إنتاجي موقّع. كل شيء يجري داخل GitHub
Actions وحدها: لا مفتاح في المستودع، ولا كلمة مرور في ملف أو سجل، ولا نشر إلى
أي متجر، ولا Terminal على الهاتف.

> **الحالة كما هي الآن:** المفتاح **لم يُنشأ بعد**، ولم تُضف الأسرار. لا توجد
> نسخة احتياطية بعد، ولذلك لا يُعتبر أي مفتاح إنتاجياً ولا يُبنى APK إنتاجي حتى
> تنفَّذ خطوات «الترتيب الكامل» أدناه. كل شيء جاهز في الـworkflow وينتظر
> تشغيلك.

## كلمة سر واحدة لأن النوع PKCS12

الـKeystore من نوع **PKCS12**، وهذا النوع يستخدم **كلمة سر واحدة** لفتح
الـstore وللمفتاح معاً؛ لا يدعم كلمتين مختلفتين. لذلك:

- سر واحد فقط: `ANDROID_KEYSTORE_PASSWORD`، ويُستعمل نفسه في
  `keytool -storepass` و`-keypass`، وفي `apksigner --ks-pass` و`--key-pass`، وفي
  `keytool -list` وقت التحقق.
- **لا يوجد سر `ANDROID_KEY_PASSWORD`** ولا تُطلب قيمتان، فلا يمكن أن تختلفا
  أصلاً. (المشروع السابق الذي طلب سرّين كان عرضةً لفشل التوقيع؛ أُزيل.)
- الشرط الوحيد على القيمة: **24 حرفاً أو أكثر**، ويفحص الـworkflow الطول قبل
  إنشاء أي مفتاح ويفشل برسالة واضحة إن كانت أقصر.

## الوضعان (workflow_dispatch فقط)

Workflow واحد: `.github/workflows/android-release.yml`.

- `mode=generate-keystore` — ينشئ المفتاح مرة واحدة بـ`keytool` (PKCS12، RSA
  4096، صلاحية 10000 يوم، alias ثابت `aani-release`) بكلمة السر الواحدة، ثم:
  1. ينتج `aani-keystore-backup.tar.gz.enc` مشفّراً بـ
     `openssl enc -aes-256-cbc -pbkdf2 -iter 200000`.
  2. **اختبار ذاتي آلي:** يفكّ النسخة المشفّرة، يفتح PKCS12 بالكلمة نفسها،
     يستخرج المفتاح والشهادة، يوقّع ملفاً صغيراً ويتحقق من التوقيع بالشهادة،
     ويقارن بصمة الشهادة بالأصل. سقوط أي خطوة يمنع النشر.
  3. **ينشر** الملف المشفّر كـrelease asset (وسم ثابت `keystore-backup`)، ثم
     **يتحقق بعد الرفع** من وجود الملف وحجمه المطابق؛ فشل الرفع يُنهي التشغيل
     برسالة صريحة، فلا حالة توحي بأن نسخة محفوظة وقد فشل رفعها.
- `mode=build` — ينزّل الملف المشفّر من release asset بـ`gh release download`
  ويفكّه داخل المشغّل بالعبارة من السر، ويقارن بصمة شهادة SHA-256 بالسر
  `ANDROID_KEYSTORE_CERT_SHA256`، ويرفض البناء إن اختلفت (نسخة أخرى أو تالفة).
  ثم: `vite build` (mode=production) ← التحقق من `VITE_AD_REWARDS_ENABLED=true`
  ← `npx cap sync android` ← `assembleRelease` بـJDK 17 وAndroid SDK 36 /
  build-tools 36.0.0 ← `zipalign -p 4` ← `apksigner sign` (v1+v2+v3) ←
  `apksigner verify --verbose --print-certs` ومقارنة شهادة APK بشهادة الـKeystore
  ← رفض `debuggable` ورفض حزمة غير `com.aani.social` ← رفع `app-release.apk`.

## الأسرار المطلوبة (أربعة)

| الاسم | الاستخدام | متى يُضاف |
| --- | --- | --- |
| `ANDROID_KEYSTORE_BACKUP_PASSPHRASE` | تشفير النسخة الاحتياطية وفكّها وحدها؛ تحفظها خارج GitHub. | قبل `generate` |
| `ANDROID_KEYSTORE_PASSWORD` | كلمة السر الواحدة للـKeystore والمفتاح معاً (تختارها، 24 حرفاً أو أكثر). | قبل `generate` |
| `ANDROID_KEY_ALIAS` | `aani-release` (ثابت). | قبل `build` |
| `ANDROID_KEYSTORE_CERT_SHA256` | بصمة شهادة SHA-256 المعتمدة؛ بوابة التحقق قبل البناء (قيمة عامة، لا سر). | بعد `generate` |

- لا `ANDROID_KEY_PASSWORD` ولا `ANDROID_KEYSTORE_BASE64` في التوقيع: المفتاح في
  النسخة المشفّرة على release asset، وسطر `ANDROID_KEYSTORE_BASE64=` يبقى داخل
  `credentials.txt` **داخل** النسخة المشفّرة لاستعادة يدوية إن لزم، ولا يُنسخ.
- لا تُكتب كلمة مرور ولا قيمة base64 في محادثة أو issue أو ملف في المستودع ولا في
  سجل التشغيل ولا في ملخصه. البصمة (SHA-256) وحدها قيمة عامة تظهر في الملخص.

## كيف يصل المفتاح: release asset مشفّر

- الوسم ثابت: **`keystore-backup`**، والملف: **`aani-keystore-backup.tar.gz.enc`**.
  يرفعه وضع `generate` تلقائياً بـ`GITHUB_TOKEN` (صلاحية المستودع وحدها، بلا PAT).
- المستودع عام، فالملف **قابل للتنزيل من أي شخص** يصل إلى رابط Releases؛ هو
  مشفّر فقط، وحمايته الوحيدة عبارة `ANDROID_KEYSTORE_BACKUP_PASSPHRASE`، ولا
  يجوز مشاركة العبارة مع أحد.
- **الرفع أو الاستبدال من iPhone بلا Terminal:** Safari ← المستودع ← Releases ←
  وسم `keystore-backup` ← Edit ← Attach binaries ← اختر الملف من تطبيق الملفات
  (بنفس الاسم ليُستبدل). أو ارفعه عبر تطبيق GitHub.
- **النسخة الدائمة الحقيقية:** نزّل الملف مرة واحدة من Releases واحفظه خارج
  GitHub (قرص مشفّر أو مدير ملفات محمي). بلا تلك النسخة لا يوجد مفتاح مستعاد.

## مفتاح واحد فقط

- إعادة تشغيل `generate-keystore` تنشئ **شهادة مختلفة** (RSA جديد)، فلا تصلح
  للتحديث فوق APK موقّع بالمفتاح الأول.
- يحرس الـworkflow ذلك بشرطين: `confirm_new_key=true` مطلوب صراحةً، ووجود وسم
  release `keystore-backup` (بملف أو بدونه) **يمنع الإنشاء كلياً**. إن كان الوسم
  موجوداً بلا ملف لأن رفعاً سابقاً فشل، فالرسالة تطلب حذف ذلك الـrelease ثم
  إعادة التشغيل — لا مفتاح ثانٍ.
- لا يستبدل الـworkflow أي سر توقيع تلقائياً: لا يكتب Secrets (`GITHUB_TOKEN` لا
  يملك هذه الصلاحية)، فلا يُستبدل أي سر إلا يدوياً بقرار المستخدم.
- بعد اعتماد مفتاح الإنتاج الأول لا يُعتمد مفتاح آخر لنفس `com.aani.social` إلا
  بطلب تغيير مفتاح من Google Play.

## بيانات المفتاح

| البند | القيمة |
| --- | --- |
| ملف المفتاح | `aani-release.keystore` (PKCS12) |
| Alias | `aani-release` |
| الخوارزمية | RSA 4096 |
| الصلاحية | 10000 يوم من تاريخ الإنشاء |
| تاريخ الإنشاء (UTC) | يُسجَّل في ملخص تشغيل `generate-keystore` |
| صالح حتى | يُسجَّل في ملخص تشغيل `generate-keystore` |
| بصمة شهادة SHA-256 | في ملخص التشغيل وفي `keystore-info.txt` داخل النسخة المشفّرة |

لا كلمات مرور في هذا الجدول ولا في هذا الملف.

## الترتيب الكامل (من iPhone)

1. أضف سرّين أولاً: `ANDROID_KEYSTORE_BACKUP_PASSPHRASE` (عبارة طويلة تحفظها
   خارج GitHub) و`ANDROID_KEYSTORE_PASSWORD` (كلمة سر واحدة قوية، 24 حرفاً أو
   أكثر، للـKeystore والمفتاح معاً).
2. Actions → **Android Release** → Run workflow → `mode = generate-keystore` مع
   `confirm_new_key = true`. يقرأ ملخص التشغيل: اسم الملف، Alias، بصمة SHA-256،
   تاريخ الإنشاء والصلاحية، وأن الاختبار الذاتي نجح (فكّ + توقيع + تحقق)، وأن
   الرفع تُحقّق حجمه.
3. انسخ بصمة SHA-256 من الملخص وأضفها سراً: `ANDROID_KEYSTORE_CERT_SHA256`، وأضف
   `ANDROID_KEY_ALIAS` = `aani-release`. (البصمة عامة، لا سر فيها.)
4. نزّل `aani-keystore-backup.tar.gz.enc` من Releases واحفظ نسخة منه خارج GitHub.
   **لا فكّ على الهاتف:** الـworkflow هو الذي يفكّها.
5. Actions → **Android Release** → Run workflow → `mode = build`. في نهايته نزّل
   الـartifact `app-release-apk` وفيه `app-release.apk` موقّعاً بمفتاح Aani، ومعه من
   السجل: `Signed by the Aani certificate, package com.aani.social, no debuggable
   flag`.
6. للتحقق من النسخة الاحتياطية في أي وقت: شغّل `mode = build`؛ نجاحه هو الدليل أن
   الملف المشفّر استعاد الشهادة المعتمدة ووقّع به. وإن فشل باختلاف البصمة، أوقف كل
   شيء ولا تُنشئ مفتاحاً جديداً بلا قرار.

## التجديد والاستعادة

- **تجديد/استبدال النسخة المشفّرة:** ارفع الملف نفسه (أو نسخة أحدث منه) على release
  `keystore-backup` من الهاتف بنفس الاسم؛ لا تُنشئ مفتاحاً جديداً.
- **استعادة بعد ضياع جهاز أو ملف:** نزّل الملف من Releases، أو استخدم نسختك
  المحفوظة خارج GitHub، ثم `mode = build`. لا حاجة لتشغيل `generate` مرة أخرى.
- **إن ضاعت النسخة المشفّرة والنسخة المستقلة معاً:** المفتاح مفقود، ولا يُعاد
  إنشاؤه إلا بقرارك وبعلم أن الشهادة ستكون مختلفة (وبطلب تغيير مفتاح من Google
  Play إن كان التطبيق منشوراً).

## ما يثبته الـworkflow وما لا يثبته

- يثبت في `generate`: الملف المشفّر يُستعاد، PKCS12 يُفتح بالكلمة الواحدة، ويخرج
  منه المفتاح والشهادة، والمفتاح **يوقّع** والشهادة **تتحقق**، وبصمة الشهادة تساوي
  الأصل.
- يثبت في `generate` بعد الرفع: الملف موجود على الـrelease وبالحجم نفسه، وإلا يفشل
  التشغيل ولا يُدّعى حفظ.
- يثبت في `build`: النسخة المشفّرة نُزّلت وفُكّت، وبصمة الشهادة تساوي
  `ANDROID_KEYSTORE_CERT_SHA256`، و`apksigner verify --verbose --print-certs`
  ينجح، وشهادة APK تساوي شهادة الـKeystore، والحزمة `com.aani.social`، ولا
  `application-debuggable`.
- يثبت: `VITE_AD_REWARDS_ENABLED=true` مقروء بـ`loadEnv` ومحشوّ في `dist/public`
  وفي `android/app/src/main/assets/public`.
- لا يثبت: عرض إعلان على جهاز (يحتاج جسر AdMob وموافقة UMP)، ولا وصول SSV (لا
  يُرسل لإعلانات اختبارية)، ولا قبول المفتاح في Google Play (يحتاج رفعاً من صاحب
  الحساب).

## الاستعادة على كمبيوتر (مرجعية فقط)

هذه الخطوات ليست مطلوبة في الخيار المعتمد، وهي مرجع لمن يفكّ النسخة على كمبيوتر:

- `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in aani-keystore-backup.tar.gz.enc -pass stdin | tar -xz`
- `keytool -list -v -keystore aani-release.keystore -alias aani-release` بكلمة السر
  الواحدة نفسها، وقارن `SHA256` بالبصمة المسجّلة.
- `base64 -w0 aani-release.keystore` فقط لو أراد أحد إضافة `ANDROID_KEYSTORE_BASE64`
  يدوياً بدل release asset.

## تنظيف

- مجلد المفتاح المؤقت `${RUNNER_TEMP}/aani-keystore` يُحذف في نهاية كل تشغيل حتى
  عند الفشل (`if: always()`)، ويُتحقق بعده من عدم بقاء نسخة داخل المستودع
  (`git status` بلا `.jks` أو `.keystore`).
- كلمة السر والعبارة تُقرآن من البيئة فقط: لا تُطبعان، ولا تُمرَّران على سطر أوامر
  ظاهر، ولا تُكتبان في أي ملف غير مشفّر.
- لا يُرفع الـKeystore نفسه كـartifact ولا كـrelease asset؛ المرفوع هو النسخة
  المشفّرة وحدها.
