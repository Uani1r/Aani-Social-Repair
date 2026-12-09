# توقيع نسخة Android الإنتاجية — مفتاح Aani و APK

هذه الوثيقة تصف إنشاء مفتاح توقيع Aani، وحفظ نسخته الاحتياطية المشفّرة،
وتشغيل بناء APK إنتاجي موقّع. كل شيء يجري داخل GitHub Actions وحدها: لا
مفتاح في المستودع، ولا كلمة مرور في ملف أو سجل، ولا نشر إلى أي متجر.

> **الحالة كما هي الآن:** المفتاح **لم يُنشأ بعد**، والأسرار الأربعة **لم
> تُضف**. لا توجد نسخة احتياطية بعد، ولذلك لا يُعتبر أي مفتاح إنتاجياً ولا
> يُبنى APK إنتاجي حتى تنفَّذ خطوات «الترتيب الكامل» أدناه. وفكّ النسخة
> المشفّرة على iPhone وحده **غير محسوم بعد** (انظر «فكّ التشفير على iPhone»
> أدناه) وهو يحتاج قرارك قبل اعتماد المفتاح.

## الملفات والأسرار

Workflow واحد فقط: `.github/workflows/android-release.yml`، يُشغَّل يدوياً
(`workflow_dispatch`) بوضعين:

- `build`: يبني الواجهة بـ`vite build` (mode=production، فيقرأ
  `artifacts/aani-social/.env.production`)، ثم `npx cap sync android`، ثم
  `assembleRelease` بـJDK 17 وAndroid SDK 36 / build-tools 36.0.0، ثم
  `zipalign -p 4`، ثم `apksigner sign` (v1+v2+v3)، ثم
  `apksigner verify --verbose --print-certs` ومقارنة بصمة شهادة APK ببصمة شهادة
  الـKeystore نفسه، ثم يرفع `app-release.apk` كـartifact (متاح للمستودع، لا
  للمتجر).
- `generate-keystore`: ينشئ المفتاح مرة واحدة بـ`keytool` (PKCS12، RSA 4096،
  validity 10000 يوم، alias ثابت `aani-release`)، بكلمات مرور عشوائية قوية
  تُقنَّع بـ`::add-mask::` فور توليدها، وينتج
  `aani-keystore-backup.tar.gz.enc` — نسخة احتياطية **مشفّرة** بـ
  `openssl enc -aes-256-cbc -pbkdf2 -iter 200000` — ثم يفكّها داخل التشغيل
  نفسه ويقارن بصمة الشهادة، فإثبات الاستعادة جزء من التشغيل لا وعد.
  ولا يُسمح به إلا بـ`confirm_new_key=true`، و**يُرفَض** إن كان مفتاح توقيع
  محفوظاً في `ANDROID_KEYSTORE_BASE64` (انظر «مفتاح واحد فقط» أدناه).

### الأسرار في GitHub (Settings → Secrets and variables → Actions)

| الاسم | الاستخدام |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | الـKeystore نفسه في سطر base64 واحد، **تولّده الوظيفة وتضعه داخل `credentials.txt`**، فيُنسخ من الملف كما هو بلا أي أمر. يُفكّ في `$RUNNER_TEMP` خارج المستودع. |
| `ANDROID_KEY_ALIAS` | `aani-release` (ثابت). |
| `ANDROID_KEYSTORE_PASSWORD` | كلمة سر الـKeystore (تُولَّد عشوائية، داخل النسخة المشفّرة فقط). |
| `ANDROID_KEY_PASSWORD` | كلمة سر المفتاح (نفسها مع PKCS12). |
| `ANDROID_KEYSTORE_BACKUP_PASSPHRASE` | عبارة تشفير النسخة الاحتياطية وحدها؛ يحفظها المستخدم خارج GitHub. لا يستخدمها البناء. |

لا يُستخدم `GITHUB_TOKEN` لكتابة Secrets: لا يملك هذه الصلاحية. تُضاف الأربعة
يدوياً من النسخة المشفّرة. لو أراد المستخدم أتمتة الإضافة لاحقاً، فأقل صلاحية
لازمة هي fine-grained PAT على هذا المستودع وحده بصلاحية **Secrets: write** —
تُستخدم مؤقتاً وتُحذف بعد المهمة، ولا تُحفظ في المستودع. هذه المهمة لم تستخدم
أي PAT.

## خصوصية النسخة الاحتياطية — المستودع عام

- المستودع **عام**، وartifacts تشغيلاته يستطيع تنزيلها أي شخص يملك رابط التشغيل
  ويسجّل الدخول. لذلك `aani-keystore-backup` **ليست خاصة ولا محجوبة عن
  الغير**: هي مشفّرة فقط، وحمايتها الوحيدة عبارة `ANDROID_KEYSTORE_BACKUP_PASSPHRASE`،
  ولا يجوز مشاركتها أو كتابتها في محادثة أو issue أو ملف في المستودع.
- الـKeystore لا يُرفع أبداً بلا تشفير، ولا تُرفع كلمات المرور أو
  `ANDROID_KEYSTORE_BASE64` في أي ملف غير مشفّر، ولا في ملخص التشغيل ولا في
  السجلات ولا في تعليق PR.
- مدة الـartifact 14 يوماً **للتنزيل المؤقت فقط**. النسخة المعتمدة هي نسخة
  مستقلة محفوظة خارج GitHub (قرص مشفّر أو مدير ملفات محمي)؛ وبلا تلك النسخة
  لا يوجد مفتاح مستعاد.

## فكّ التشفير على iPhone — نتيجة الفحص والقرار لك

**ما فُحص:** النسخة الاحتياطية ملف `.enc` بـAES-256-CBC + PBKDF2 يحتوي أرشيف
`tar.gz`. النتيجة:

- تطبيق الملفات (Files) على iOS يفكّ ZIP ولا يفكّ AES-256-CBC/PBKDF2 ولا يستخرج
  `tar`؛ ولا يوجد `openssl` على الجهاز لتشغيله من هذا التطبيق أو من Safari.
- iSH (مفتوح المصدر: github.com/ish-app/ish، App Store `id1436902243`) متاح على
  App Store ويشغّل `openssl` و`tar` عبر مدير حزمه، لكنه **terminal** على الهاتف،
  وهو ما استُثني في الطلب.
- لم أجد تطبيقاً موثوقاً ومجرَّباً **غير terminal** على App Store يفكّ
  AES-256-CBC + PBKDF2 ويستخرج `tar`، ولا أعدّل صيغة النسخة على أساس تخمين.

**لذلك لا تُعتبر النسخة قابلة للاستعادة من iPhone وحده الآن**، وصيغة التشفير
بقيت كما هي بلا تغيير. الخيارات الآمنة، وأفضّلها (أ):

- **(أ) الأفضل: لا فكّ على الهاتف إطلاقاً.** تبقى النسخة بـAES-256-CBC/PBKDF2
  كما هي، ويُرفع الملف نفسه إلى release asset في هذا المستودع من الهاتف عبر
  واجهة GitHub (Safari + تطبيق الملفات، بلا terminal). ثم يقرأ الـworkflow الملف
  بـ`gh release download` ويفكّه داخل المشغّل بالعبارة من السر، ويقارن بصمة
  الشهادة قبل أي بناء. النتيجة: أقوى تشفير، ولا فكّ على الهاتف، ولا نسخ لقيمة
  base64 بيدك؛ والثمن خطوة رفع/تحديث واحدة عند تجديد النسخة، وتعديل في تصميم
  الأسرار (`ANDROID_KEYSTORE_BASE64` يصبح اختيارياً).
- **(ب) تطبيق terminal على الهاتف:** iSH مع `apk add openssl` وفكّ الملف
  بالأمر المعتاد. يحفظ الصيغة الحالية بلا تغيير، لكنه يشغّل terminal على الهاتف،
  وهو ما استُثني.
- **(ج) مغادرة AES إلى صيغة أصلية في iOS:** ZIP مشفّر بكلمة سر يفتحه تطبيق
  مرخَّص، أو PDF محمي بكلمة سر (Books). حمايته أضعف من AES-256-CBC/PBKDF2،
  ولا يزال يحتاج تطبيقاً خارجياً؛ ولا أختاره بلا موافقتك.

لا يُغيَّر شيء من هذا حتى تختار.

## مفتاح واحد فقط

- إعادة تشغيل `generate-keystore` تنشئ **شهادة مختلفة** (مفتاح RSA جديد)،
  فلا تصلح للتحديث فوق APK موقّع بالمفتاح الأول.
- يحرس الـworkflow ذلك بشرطين: `confirm_new_key=true` مطلوب صراحةً، ووجود
  `ANDROID_KEYSTORE_BASE64` يمنع الإنشاء كلياً.
- لا يستبدل الـworkflow أي سر توقيع تلقائياً: لا يكتب Secrets (`GITHUB_TOKEN`
  لا يملك هذه الصلاحية)، فأي استبدال يدوي بقرار المستخدم وحده.
- بعد اعتماد مفتاح الإنتاج الأول لا يُعتمد مفتاح آخر لنفس
  `com.aani.social` إلا بطلب تغيير مفتاح من Google Play.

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
   خارج GitHub (مدير كلمات مرور، أو ورقة بعيداً عن الجهاز).
2. Actions → **Android Release** → Run workflow → `mode = generate-keystore` مع
   `confirm_new_key = true`. يرفض التشغيل نفسه إن كان مفتاح محفوظاً. يقرأ ملخصه:
   ملف المفتاح، Alias، بصمة SHA-256، تاريخ الإنشاء والصلاحية — ويثبت أن
   النسخة المشفّرة تستعيد الشهادة نفسها.
3. نزّل الـartifact `aani-keystore-backup` (14 يوماً). **هذه الخطوة غير
   محسومة على iPhone وحده** (انظر «فكّ التشفير على iPhone»)، وتنتظر قرارك:
   إن اخترت (أ) فلا فكّ على الهاتف: تُرفع النسخة المشفّرة كما هي، ويقرأها
   الـworkflow ويفكّها داخله. وإن فُكّت على الهاتف، فالناتج
   `aani-release.keystore` و`credentials.txt` و`keystore-info.txt`، وتُحفظ
   النسخة خارج GitHub — هي النسخة الاحتياطية المستقلة.
4. من `credentials.txt` تُنسخ القيم الأربعة **كما هي على أسطرها** إلى
   Settings → Secrets and variables → Actions: `ANDROID_KEY_ALIAS`،
   `ANDROID_KEYSTORE_PASSWORD`، `ANDROID_KEY_PASSWORD`، و
   `ANDROID_KEYSTORE_BASE64` — والأخير سطر base64 جاهز، لا يُنفَّذ عليه أي
   أمر. لا تُلصق أي قيمة في محادثة أو issue أو ملف في المستودع.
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

الأوامر التالية **مرجعية على كمبيوتر**؛ على iPhone تحتاج الطريقةَ التي ستختارها
في «فكّ التشفير على iPhone» أعلاه.

- استعادة المفتاح من النسخة الاحتياطية: فكّ التشفير:
  `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in aani-keystore-backup.tar.gz.enc -pass stdin | tar -xz`
  ثم `keytool -list -v -keystore aani-release.keystore -alias aani-release`
  (سيسأل عن كلمة السر الموجودة في `credentials.txt`)، وقارن `SHA256` بالبصمة
  المسجَّلة. تطابق البصمة = المفتاح نفسه.
- استعادة الأسرار: أعد إضافة القيم نفسها من `credentials.txt`؛ لا حاجة
  لإعادة توليد المفتاح، و`ANDROID_KEYSTORE_BASE64` موجود هناك سطراً جاهزاً.
- إعادة إصدار `ANDROID_KEYSTORE_BASE64` ضرورية فقط لو ضاع السطر من
  `credentials.txt`؛ حينها `base64 -w0 aani-release.keystore` من النسخة
  المستعادة.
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
