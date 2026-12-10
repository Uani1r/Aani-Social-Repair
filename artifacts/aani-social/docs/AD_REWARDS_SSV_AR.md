# مكافأة إعلان المكافأة (Rewarded Ad) — دليل المسار والتفعيل

هذه الوثيقة تصف مسار «اكسب مجاناً» كما نُفّذ في المستودع: نقطة الدخول
موصولة في واجهة الإعدادات، ومفتاح البناء مفعَّل في نسختَي Android وiOS
الإنتاجيتين. أما ما يقرّر المنح فعلياً فيبقى خادمياً: `AD_REWARD_SERVER_ENABLED`،
ونشر الدالتين، ووحدة إعلان مكافأة إنتاجية مع SSV.

> **نقطة الدخول من الواجهة (مهم):** `src/components/SettingsModal.tsx` يعرض
> `EarnFreeAdButton` في الشاشة الأولى من الإعدادات (بعد قائمة الخيارات وقبل زر
> تسجيل الخروج، الأسطر 240–243)، ويمرّر `currentUserId` من الحساب الحالي. الزر
> ينادي `createAdRewardPressController` ← `earnAdReward` في
> `src/lib/adRewards.ts`، فالمسار موصول من الواجهة إلى جسر AdMob.
> و`PopularityGiftsSheet.tsx` مطابق لـ`main` ولا زر فيه عمداً: المدخل في
> الإعدادات وحده، لا في شاشة الشعبية والهدايا.

## المسار كما هو مُنفَّذ (من الزر إلى المنح)

1. نقطة الدخول: زر «اكسب مجاناً» في `SettingsModal.tsx` — الشاشة الأولى من
   الإعدادات، الأسطر 240–243، بعد قائمة الخيارات وقبل زر تسجيل الخروج — يمرّر
   `currentUserId` من الحساب الحالي إلى `EarnFreeAdButton`. الزر يمنع أي نداء
   ثانٍ أثناء التنفيذ (`createAdRewardPressController`) ولا يعرض إلا نتيجة
   التأكيد الخادمي. بلا حساب (`userId` فارغ) لا يبدأ المسار (`unauthenticated`).
2. العميل (`src/lib/adRewards.ts`، يناديه `EarnFreeAdButton` من الإعدادات) يهيّئ
   AdMob ويطلب الموافقة **قبل أي إعلان**: `initialize()` ثم ATT على iOS عند
   `notDetermined` فقط، ثم `requestConsentInfo()`، ثم `showConsentForm()` عند
   توفّرها، ولا يُطلب إعلان إلا بـ`canRequestAds === true`. التهيئة وعد واحد
   مشترك لكل تشغيل، فلا تكرار ولا طلب قبل جاهزية SDK. أي رفض أو فشل = لا طلب
   إعلان، ويبقى استخدام التطبيق طبيعياً (رسالة `consent`).
3. العميل يستدعي `ad-reward-session` بجلسة المستخدم: الدالة تتحقق أولاً من
   **المفتاح الخادمي** `AD_REWARD_SERVER_ENABLED`، ثم تقرأ الهوية من
   `/auth/v1/user`، وتحدّد المنصة من ترويسة صريحة (`x-aani-ad-platform`)
   تُقارن بترويسة الطلب لا بالجسم، وتنشئ جلسة بقيمة 5 عبر
   `aani_ad_reward_create_session` (المنصة ووحدة تلك المنصة والقيمة والعنصر
   من إعدادات الخادم)، ثم توقّع `custom_data` بـHMAC-SHA256 (سر
   `AD_REWARD_SESSION_SECRET` في بيئة الدالة فقط) مع المنصة والوحدة والجلسة
   والمستخدم وانتهاء الصلاحية داخل التوقيع.
4. العميل يشغّل الإعلان الأصلي عبر جسر AdMob (`prepareRewardVideoAd` ثم
   `showRewardVideoAd`) مع `ssv.userId` و`ssv.customData` — داخل
   `earnAdReward` أيضاً، ولا يصل الطلب إلى هنا إلا بمفتاح البناء `true` وجسر
   AdMob متاح وموافقة مكتملة وجلسة مُنشأة من الخادم.
5. Google يرسل إشعار SSV (GET) إلى `ad-reward-ssv`:
   - توقيع ECDSA P-256/SHA-256 مع `key_id` ومفتاح من
     `https://gstatic.com/admob/reward/verifier-keys.json` (مخزّن مؤقتاً أقل
     من 24 ساعة كما توصي Google)، والتوقيع DER بترميز base64url.
     `key_id` مجهول → **تحديث إجباري واحد** للمفاتيح ثم محاولة ثانية؛ فشل
     الجلب = 500 قابل لإعادة المحاولة، وبقاء المفتاح مجهولاً بعد التحديث =
     رفض آمن.
   - الحدث زمنياً بوحدة `timestamp` المعتمدة: **milliseconds (ms)**، والقيمة
     والعنصر من إعدادات الخادم.
   - `custom_data` موقّع ويربط الجلسة بالمستخدم **والمنصة**، و`user_id` في
     الإشعار يجب أن يطابق المستخدم في `custom_data`، ووحدة الإعلان يجب أن
     تطابق وحدة منصة الجلسة نفسها.
6. `aani_ad_reward_grant` (service_role وحده) يمنح **5 عملات إلى
   `free_balance` فقط**، ويحدّث `balance` في العبارة نفسها، ويسجّل حركة
   `ad_reward` في `aani_wallet_ledger`، ويسجّل المطالبة، ويستهلك الجلسة —
   كلها في معاملة واحدة (أي فشل = تراجع كامل).
7. العميل يقرأ `aani_ad_reward_claims` (RLS لصاحبه) داخل `earnAdReward`
   ويعيد نتيجة مؤكَّدة **فقط** بعد صف بقيمة 5؛ callback العميل وحده لا يمنح.
   `EarnFreeAdButton` يعرض تلك النتيجة بـ`toast` (نجاح أو خطأ أو معلومة) من
   `describeAdRewardOutcome`، فلا يظهر نص نجاح قبل تأكيد الخادم.

## مفتاح التشغيل الخادمي

- `AD_REWARD_SERVER_ENABLED=true` مطلوب لإنشاء أي جلسة ولأي منح؛ غيابه أو أي
  قيمة أخرى = تعطيل كامل (fail-closed). إخفاء الزر أو `VITE_AD_REWARDS_ENABLED`
  ليس حماية.
- SSV عند التعطيل يعيد 200 برمز `server_disabled` (بلا منح) ليتوقف إرسال
  Google المتكرر.

## وحدات الإعلان لكل منصة

- `AD_REWARD_AD_UNIT_ID_ANDROID` و`AD_REWARD_AD_UNIT_ID_IOS` مستقلتان؛ غياب
  إحداهما = لا منح لأي منصة (`configuration_missing`).
- `AD_REWARD_AD_UNIT_ID_WEB` وحدة مكافأة الويب (GAM: out-of-page REWARDED)
  واختيارية: غيابها = لا جلسة ويب ولا منح ويب (`configuration_missing`)، ولا
  تكسر منصتي التطبيق.
- المنصة لا تُستنتج من `User-Agent` وحده: ترويسة iPhone تُطابق Safari على
  iPhone وتطبيق iOS معاً، وترويسة Android تُطابق Chrome على Android وتطبيق
  Android معاً. لذلك يرسل العميل ترويسة `x-aani-ad-platform` صريحة (`web`
  من المتصفح، و`ios`/`android` من `Capacitor.getPlatform()` في التطبيق)،
  ويقارنها الخادم بترويسة الطلب: `ios` بترويسة Android أو `android`
  بترويسة iPhone = رفض تعارض، وترويسة فارغة أو تحمل المنصتين أو ترويسة
  غائبة = لا جلسة. الوحدة المُعادة هي وحدة تلك المنصة حصراً، ولا يختار
  العميل وحدة منصة أخرى.
- جلسة الويب تُوقَّع بمنصة `web` والوحدة في `custom_data`، وSSV يقارن
  `ad_unit` بالوحدة الموقّعة وبوحدة `web` من إعدادات الخادم، لا بوحدة أخرى.

## وحدة الزمن في SSV — milliseconds (ms)

وحدة `timestamp` المعتمدة هي **Unix Epoch milliseconds (ms)**، كما تعرّفها
وثائق Google الرسمية لـServer-Side Verification على المنصات الأربع (Android،
iOS، Flutter، Unity). لذلك:

- `AD_REWARD_TIMESTAMP_UNIT` يُضبط على `ms` **فقط**؛ `us` أو أي قيمة أخرى أو
  غياب الإعداد = لا تحقق ولا منح (`configuration_missing`، fail-closed).
- لا يوجد مسار ميكروثانية ولا أي تحويل للقيمة: القيمة الواردة تُقرأ ميلي ثانية
  كما هي.
- لا يوجد أي استنتاج للوحدة من عدد الخانات.
- مثال الوثائق المنشور `1507770365237823` يبدو غير متسق مع وصف الوحدة عند
  قراءته ميلي ثانية، ونسجّل هذا التعارض صراحةً؛ وهو **لا يثبت وحدة مختلفة**،
  ولا يُستخدم لتغيير الوحدة أو لتقديرها.
- قواعد النافذة الزمنية لم تتغير: عمر أقصى ساعة واحدة، وهامش مستقبلي دقيقة
  واحدة.
- لم يُختبر بعد أي callback حقيقي من Google يحمل قيمة `timestamp` موثقة؛
  التحقق وقت التشغيل وسلوك منع الإعادة يحتاجان مراجعة كود واختبارات على
  إعلان إنتاجي.

## منع التكرار والتزوير

- `aani_ad_reward_claims.session_id` فريد، و`provider_transaction_id` فريد:
  لا منح ثانٍ للجلسة أو للحدث، حتى مع إشعارات متزامنة.
- الجلسة المفتوحة واحدة لكل مستخدم، ومدتها 10 دقائق؛ إعادة الطلب تعيد
  الجلسة نفسها **فقط** إذا طابقت المنصة والوحدة والقيمة والعنصر إعدادات
  الخادم، وإلا تُعلَّم `expired` وتُنشأ جلسة جديدة متوافقة.
- العميل لا يكتب في `aani_ad_reward_sessions` ولا `aani_ad_reward_claims`
  ولا `user_wallets` ولا `aani_wallet_ledger` (منح SELECT فقط).
- الحساب الموقوف يُفحص خادمياً لحظة الجلسة ولحظة المنح (`aani_admin_is_suspended`).


## معرّفات AdMob المعتمدة

- تطبيق Android: `ca-app-pub-9250862386959827~9622418030`
  (`android/app/src/main/res/values/strings.xml`، ويقرأه
  `AndroidManifest.xml` عبر `@string/admob_app_id`).
- تطبيق iOS: `ca-app-pub-9250862386959827~3226715860`
  (`ios/App/App/Info.plist` في `GADApplicationIdentifier`).
- وحدات إعلان المكافأة الإنتاجية **لا تُخزَّن في المستودع**: يقرأها الخادم من
  متغيرات البيئة `AD_REWARD_AD_UNIT_ID_ANDROID` و`AD_REWARD_AD_UNIT_ID_IOS`
  و`AD_REWARD_AD_UNIT_ID_WEB` (اختيارية)، ولكل منصة وحدتها ولا تُشتق واحدة
  من الأخرى.
- الثوابت `AD_REWARD_TEST_AD_UNIT_ANDROID` و`AD_REWARD_TEST_AD_UNIT_IOS`
  و`AD_REWARD_TEST_AD_UNIT_WEB` في
  `supabase/functions/_shared/adRewards.ts` اختبارية للاختبارات وحدها، ولا
  تُستخدم في الإنتاج (ولا تُرسل إشعارات SSV للإعلانات الاختبارية).
- لا مفاتيح ولا أسرار في المستودع؛ سر الجلسة في بيئة الدوال وحدها.

## حالة التسجيل الأصلي

- الحزمة `@capacitor-community/admob@8.5.1` مثبّتة في `package.json`، و`pnpm-lock.yaml`
  محدَّث (نُشرت الحزمة من `capacitor-community/admob` عبر GitHub Actions مع
  provenance، وv9.0.0 مستبعدة لأنها تحتاج Capacitor 9).
- **Android**: مسجَّلة في المشروع الأصلي — `android/capacitor.settings.gradle`
  و`android/app/capacitor.build.gradle` — مع `playServicesAdsVersion = 25.4.0`
  و`userMessagingPlatformVersion = 4.0.0` و`androidxCoreKTXVersion = 1.15.0`
  في `android/variables.gradle` (وهي افتراضيات الإضافة 8.5.1)، ومعرّف التطبيق
  الإنتاجي في `AndroidManifest.xml` و`strings.xml`. بناء `assembleDebug` نجح
  (BUILD SUCCESSFUL وAPK ناتج)، ومهام `:capacitor-community-admob` نُفِّذت.
- **iOS**: الحزمة تدعم SPM (`Package.swift` في جذر الحزمة، منتج
  `CapacitorCommunityAdmob`)، والتسجيل في `ios/App/CapApp-SPM/Package.swift`
  يتم بـ`npx cap sync ios`؛ نتيجة ذلك مسجَّلة في «نتائج البناء» أدناه.
- المفتاح `VITE_AD_REWARDS_ENABLED` مضبوط بـ`true` في
  `artifacts/aani-social/.env.production`، وهو الملف الذي يقرأه `vite build`
  (mode=production) ويُحشى في الأصول نفسها التي ينسخها `cap copy`/`cap sync`
  إلى نسختَي Android وiOS. لا يمنح شيئاً بنفسه: المنح خادمي بعد SSV وحده،
  والطلب يحتاج جسر AdMob الأصلي على الجهاز، و`AD_REWARD_SERVER_ENABLED` مستقل
  عنه.

## نتائج البناء (تحقق آلي)

- Android (`assembleDebug` على JDK 21): نجح (BUILD SUCCESSFUL، و`app-debug.apk` ناتج).
- iOS (`xcodebuild` للمحاكي بلا توقيع): نجح على `macos-15-intel`، وأثبت
  `Capacitor.isPluginAvailable('AdMob') === true` وقت التشغيل.
- مسار CI الحالي (`Ad reward iOS build`): يبني أصول ويب آني الفعلية على
  Linux ويرفعها كـartifact، ثم ينزّلها على macOS قبل `cap sync ios` وبناء
  المحاكي — بلا صفحة probe اصطناعية.
- مسار CI لمفتاح البناء (`AdMob` في `.github/workflows/admob-ios.yml`): يقرأ
  `VITE_AD_REWARDS_ENABLED` بأداة Vite نفسها (`loadEnv`) ويشترط `true`، ويتحقق
  أن القيمة حُشيت في `dist/public`، ثم يقارن نسختَي Android (`cap copy`) وiOS
  (`cap sync`) بالأصول المبنية بايت ببايت قبل بناء iOS.

## مدخل خيارات الخصوصية

`src/components/AdPrivacyOptionsButton.tsx` **مُثبَّت ومُستخدم فعلاً** في
`src/components/SettingsModal.tsx` داخل شاشة «الخصوصية والأمان»
(`view === 'privacy'`، السطر 314)، بعد بطاقة «حساب خاص» وسطرها التوضيحي، ضمن
حاوية `mt-4` (الأسطر 313–315).

شرط الظهور كما يثبته الكود، ولا شيء غيره:

- الزر يُرجع `null` ما لم تصبح حالته `required === true`، وهي تُقرأ مرة واحدة
  عند التثبيت (`useEffect`) من `isAdPrivacyOptionsRequired()`.
- `isAdPrivacyOptionsRequired()` تُرجع `false` إذا لم يكن التطبيق على منصة أصلية
  (`Capacitor.isNativePlatform()`) أو لم يكن جسر `AdMob` متاحاً
  (`Capacitor.isPluginAvailable('AdMob')`)، أو فشل
  `AdMob.requestConsentInfo()`؛ وإلا فهي `isPrivacyOptionsRequired(info)` أي
  `privacyOptionsRequirementStatus === "required"` حصراً.
- لذلك لا يظهر على الويب، ولا يظهر على جهاز أصلي بلا جسر AdMob، ولا يظهر حين
  تقول UMP إن خيارات الخصوصية غير مطلوبة.
- بالضغط يُستدعى `showAdPrivacyOptions()`: يُرجع `false` بلا جسر AdMob أو إذا لم
  تطلب UMP النموذج، ويُظهر `showPrivacyOptionsForm()` عند الطلب.

هذا المدخل مستقل عن مسار مكافأة الإعلان: ظهوره أو غيابه لا يقول شيئاً عن زر
«اكسب مجاناً» الموصول في الشاشة الأولى من `SettingsModal` (انظر «حالة ربط
الواجهة» أدناه).

## حالة ربط الواجهة

- **موصولة فعلاً:** `SettingsModal.tsx` يعرض `EarnFreeAdButton` في الشاشة
  الأولى من الإعدادات (الأسطر 240–243)، والزر ينادي
  `createAdRewardPressController` ← `earnAdReward`، ويعرض النتيجة بـ`toast` من
  `describeAdRewardOutcome`. لا نجاح قبل تأكيد خادمي.
- **المفتاح مفعَّل:** `VITE_AD_REWARDS_ENABLED=true` في
  `artifacts/aani-social/.env.production`؛ `vite build` (mode=production) يحشوه
  في `dist/public`، و`cap copy`/`cap sync` ينسخان ذلك إلى نسختَي Android وiOS.
  قبل تفعيله كان `earnAdReward` يعيد `disabled` بلا أي نداء.
- **غير موصول عمداً:** شاشة الشعبية والهدايا (`PopularityGiftsSheet.tsx`) بلا
  زر، وهي مطابقة لـ`main`. المدخل في الإعدادات وحده.
- **يبقى خادمياً:** `AD_REWARD_SERVER_ENABLED=true`، ونشر `ad-reward-session`
  و`ad-reward-ssv`، ووحدة إعلان مكافأة إنتاجية مع SSV مسجَّل على رابط الدالة.
  بلا هذه لا جلسة ولا منح، ويعرض الزر رسالة تعطيل أو عدم توفّر.
- على الويب أو على جهاز بلا جسر AdMob: `isAdRewardAvailable()` تُرجع `false`،
  فيعرض الزر «غير متوفر» بلا طلب إعلان ولا منح.

## خطوات التفعيل (خارج هذه المهمة)

1. ضبط بيئة الدوال: `AD_REWARD_SERVER_ENABLED=true`،
   `AD_REWARD_AD_UNIT_ID_ANDROID`، `AD_REWARD_AD_UNIT_ID_IOS`،
   `AD_REWARD_SESSION_SECRET` (سر عشوائي طويل)، `AD_REWARD_TIMESTAMP_UNIT`
   (`ms` وحدها، وهي الوحدة المعتمدة)، واختيارياً `AD_REWARD_ITEM`
   (افتراضياً `coins`)، واختيارياً `AD_REWARD_AD_UNIT_ID_WEB` لوحدة مكافأة
   الويب في GAM (غيابها = لا جلسة ويب ولا منح ويب).
2. في AdMob: وحدة إعلان مكافأة إنتاجية + تفعيل SSV + تسجيل رابط المعاودة
   `https://<project>.supabase.co/functions/v1/ad-reward-ssv` على الpath
   المطابق لـ`ad-reward-ssv`. ولإعلان مكافأة الويب: وحدة GAM بصيغة
   Rewarded مع SSV مسجَّل على الرابط نفسه.
3. نشر الدالتين `ad-reward-session` و`ad-reward-ssv` (خارج هذه المهمة).
4. الواجهة: **لا خطوة متبقية** — زر «اكسب مجاناً» موصول في `SettingsModal.tsx`
   (الأسطر 240–243) ويصل إلى `earnAdReward` على التطبيق، وإلى `earnWebAdReward`
   في المتصفح (جلسة خادمية ثم GAM ثم انتظار تأكيد SSV)، ومفتاح البناء مفعَّل
   في البند 5 أدناه. يبقى التحقق على جهاز أصلي وبمتصفح بعد نشر الدالتين.
5. مفتاح البناء `VITE_AD_REWARDS_ENABLED=true`: مضبوط في `.env.production`،
   فلا يحتاج خطوة — هو نفسه الذي يصل إلى نسختَي Android وiOS عبر الأصول.
6. الويب يحتاج كذلك `VITE_ADS_WEB_NETWORK_CODE` و`VITE_ADS_WEB_UNIT_REWARDED`
   في بيئة البناء (قيم عامة فقط)، وبلا أي منهما يعيد المسار `no_provider`
   بلا طلب إعلان ولا منح.
7. جلسة الويب تحتاج ترحيل `20280112000000_aani_ad_reward_web_platform.sql`
   مطبَّقاً (مصدره في المستودع ولم يُطبَّق من هذه المهمة)؛ بدونه ترفض القاعدة
   منصة `web` فيبقى إعلان مكافأة الويب بلا جلسة وبلا منح.
8. التحقق من SSV على إعلان إنتاجي فقط: **إشعارات SSV لا تُرسل للإعلانات
   الاختبارية**، فلا يُختبر المنح الكامل إلا بإعلان إنتاجي.

(التثبيت وتسجيل المنصتين تمّا في هذه المهمة: `pnpm-lock.yaml` محدَّث، و
`npx cap sync android` / `ios` هما ما يولّد ملفات التسجيل.)

## ما لم يُثبَت بعد

- الوصول الفعلي إلى جسر AdMob لم يُختبر بعد على جهاز حقيقي: البناء يثبت أن
  المفتاح محشو في نسختَي Android وiOS وأن المعرّفات مضبوطة، لا أن إعلاناً عُرض.
- إشعار SSV حقيقي من Google لا يُرسل للإعلانات الاختبارية، فالمنح الكامل
  يُختبر بإعلان إنتاجي بعد نشر الدالتين وتفعيل `AD_REWARD_SERVER_ENABLED`.
- `PopularityGiftsSheet.tsx` مطابق لـ`main` عمداً: أي زر هناك مهمة مستقلة،
  وليس شرطاً لعمل المسار من الإعدادات.
- مكافأة الويب لم تُعرض فعلياً في متصفح هنا: الوحدات تُضبط في بيئة البناء،
  ووصول `custom_data` مع إشعار SSV من GAM لا يُثبته إلا إعلان إنتاجي حقيقي
  مع وحدة Rewarded وSSV مسجَّل على رابط الدالة.

## ملاحظات

- لا تغيير في ترتيب الخصم (free → legacy → paid)، ولا في الهدايا، ولا في
  Sandbox، ولا في Qi، ولا في نظام الإيقاف والاستئناف.
- السجل `aani_wallet_ledger` إضافة فقط، وحركة المكافأة
  `movement_type = 'ad_reward'` و`source = 'free_balance'`.
