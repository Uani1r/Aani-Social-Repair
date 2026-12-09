# توقيع نسخة Android الإنتاجية — مفتاح Aani و APK

هذه الوثيقة تصف إنشاء مفتاح توقيع Aani، وحفظ نسخته الاحتياطية المشفّرة،
وتشغيل بناء APK إنتاجي موقّع. كل شيء يجري داخل GitHub Actions وحدها: لا
مفتاح في المستودع، ولا كلمة مرور في ملف أو سجل، ولا نشر إلى أي متجر.

> **الحالة كما هي الآن:** المفتاح **لم يُنشأ بعد**، والأسرار الأربعة **لم
> تُضف**. لا توجد نسخة احتياطية بعد، ولذلك لا يُعتبر أي مفتاح إنتاجياً ولا
> يُبنى APK إنتاجي حتى تنفَّذ الخطوات الخمس في «الترتيب الكامل» أدناه.

## الملفات والأسرار

Workflow واحد فقط: `.github/workflows/android-release.yml`، يُشغَّل يدوياً
(`workflow_dispatch`) بوضعين:

- `build`: يبني الواجهة بـ`vite build` (mode=production، فيقرأ
  `artifacts/aani-social/.env.production`)، ثم `npx cap sync android`، ثم
  `assembleRelease` بـJDK 17 وAndroid SDK 36 / build-tools 36.0.0، ثم
  `zipalign -p 4`، ثم `apksigner sign` (v1+v2+v3)، ثم
  `apksigner verify --verbose --print-certs` ومقارنة بصمة شهادة APK ببصمة شهادة
  الـKeystore نفسه، ثم يرفع `app-release.apk` كـartifact خاص بالمستودع.
- `generate-keystore`: ينشئ المفتاح مرة واحدة بـ`keytool` (PKCS12، RSA 4096،
  validity 10000 يوم، alias ثابت `aani-release`)، بكلمات مرور عشوائية قوية
  تُقنَّع بـ`::add-mask::` فور توليدها، وينتج
  `aani-keystore-backup.tar.gz.enc` — نسخة احتياطية **مشفّرة** بـ
  `openssl enc -aes-256-cbc -pbkdf2 -iter 200000` — ثم يفكّها داخل التشغيل
  نفسه ويقارن بصمة الشهادة، فإثبات الاستعادة جزء من التشغيل لا وعد.

### الأسرار في GitHub (Settings → Secrets and variables → Actions)

| الاسم | الاستخدام |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | الـKeystore مُرمَّزاً base64 (`base64 -w0 aani-release.keystore`). يُفكّ في `$RUNNER_TEMP` خارج المستودع. |
| `ANDROID_KEY_ALIAS` | `aani-release` (ثابت). |
| `ANDROID_KEYSTORE_PASSWORD` | كلمة سر الـKeystore (تُولَّد عشوائية، داخل النسخة المشفّرة فقط). |
| `ANDROID_KEY_PASSWORD` | كلمة سر المفتاح (نفسها مع PKCS12). |
| `ANDROID_KEYSTORE_BACKUP_PASSPHRASE` | عبارة تشفير النسخة الاحتياطية وحدها؛ يحفظها المستخدم خارج GitHub. لا يستخدمها البناء. |

لا يُستخدم `GITHUB_TOKEN` لكتابة Secrets: لا يملك هذه الصلاحية. تُضاف الأربعة
يدوياً من النسخة المشفّرة. لو أراد المستخدم أتمتة الإضافة لاحقاً، فأقل صلاحية
لازمة هي fine-grained PAT على هذا المستودع وحده بصلاحية **Secrets: write** —
تُستخدم مؤقتاً وتُحذف بعد المهمة، ولا تُحفظ في المستودع. هذه المهمة لم تستخدم
أي PAT.

## بيانات المفتاح

| البند | القيمة |
| --- | --- |
| ملف المفتاح | `aani-release.keystore` (PKCS12) |
| Alias | `aani-release` |
| الخوارزمية | RSA 4096 |
| الصلاحية | 10000 يوم من تاريخ الإنشاء |
| تاريخ الإنشاء (UTC) | يُسجَّل في ملخص تشغيل `generate-keystore` |
| صالح حتى | يُسجَّل في ملخص تشغيل `generate-keystore` |
| بصمة شهادة SHA-256 | تُسجَّل في ملخص تشغيل `generate-keystore` وفي `keystore-info.txt` |

لا كلمات مرور في هذا الجدول ولا في هذا الملف: هي داخل النسخة المشفّرة وحدها
(`credentials.txt`).

## الترتيب الكامل (من الهاتف)

1. أضف السر `ANDROID_KEYSTORE_BACKUP_PASSPHRASE` وحده بعبارة طويلة تحفظها
   خارج GitHub (مدير كلمات مرور أو ورقة بعيداً عن الجهاز).
2. Actions → **Android Release** → Run workflow → `mode = generate-keystore`.
   يقرأ ملخص التشغيل: ملف المفتاح، Alias، بصمة SHA-256، تاريخ الإنشاء
   والصلاحية — ويثبت أن النسخة المشفّرة تستعيد الشهادة نفسها.
3. نزّل الـartifact `aani-keystore-backup` (يحتفظ به 14 يوماً)، وفكّ تشفيره
   بعبارة الخطوة 1:
   `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in aani-keystore-backup.tar.gz.enc -pass stdin | tar -xz`
   فيظهر `aani-release.keystore` و`credentials.txt` و`keystore-info.txt`.
   احفظ هذه النسخة خارج GitHub (قرص مشفّر أو مدير ملفات محمي) — هي النسخة
   الاحتياطية الوحيدة المستقلة.
4. أضف الأسرار الأربعة من `credentials.txt`: `ANDROID_KEY_ALIAS` =
   `aani-release`، والكلمتان كما هما، و`ANDROID_KEYSTORE_BASE64` =
   `base64 -w0 aani-release.keystore`. لا تُلصق أي كلمة مرور في محادثة أو
   issue أو ملف في المستودع.
5. Actions → **Android Release** → Run workflow → `mode = build`. في نهايته
   نزّل الـartifact `app-release-apk` وفيه `app-release.apk` موقّعاً بمفتاح
   Aani، ومعه من سجل التشغيل: `Signed by the Aani certificate, package
   com.aani.social, no debuggable flag`.

## ما يثبته البناء وما لا يثبته

- يثبت: `apksigner verify --verbose --print-certs` ينجح، وبصمة شهادة APK
  تساوي بصمة شهادة الـKeystore المستخدم، والحزمة `com.aani.social`، ولا
  `application-debuggable` — أي نسخة Release لا Debug.
- يثبت: `VITE_AD_REWARDS_ENABLED=true` مقروء بـ`loadEnv` ومحشوّ في
  `dist/public` وفي نسخة Android (`android/app/src/main/assets/public`).
- لا يثبت: أن الإعلان يُعرض على جهاز (يحتاج جسر AdMob وموافقة UMP)، ولا أن
  SSV يصل (لا يُرسل لإعلانات اختبارية)، ولا أن المفتاح مقبول في Google Play
  (يحتاج رفعاً من صاحب الحساب).

## الاستعادة والتحقق

- استعادة المفتاح من النسخة الاحتياطية: فكّ التشفير بالأمر أعلاه، ثم
  `keytool -list -v -keystore aani-release.keystore -alias aani-release`
  (سيسأل عن كلمة السر الموجودة في `credentials.txt`)، وقارن `SHA256` بالبصمة
  المسجَّلة. تطابق البصمة = المفتاح نفسه.
- استعادة الأسرار: أعد إضافة القيم نفسها من `credentials.txt`؛ لا حاجة
  لإعادة توليد المفتاح.
- إعادة إصدار `ANDROID_KEYSTORE_BASE64` من النسخة الاحتياطية:
  `base64 -w0 aani-release.keystore`.
- تحذير: بعد رفع APK موقّع بمفتاح ما إلى Google Play، لا يمكن استبدال المفتاح
  لتلك الحزمة إلا بطلب تغيير مفتاح من Google. لذلك تُحفظ النسخة الاحتياطية
  قبل أي نشر.

## تنظيف

- الـKeystore المؤقت يُحذف في نهاية كل تشغيل حتى عند الفشل (`if: always()`)،
  ويُتحقق بعده من عدم بقاء نسخة داخل المستودع (`git status` بلا `.jks` أو
  `.keystore`).
- كلمات المرور تُقرأ من البيئة فقط: لا تُطبع، ولا تُمرَّر على سطر أوامر ظاهر.
- لا يُرفع الـKeystore نفسه كـartifact في أي وضع؛ المرفوع هو النسخة المشفّرة
  وحدها.
