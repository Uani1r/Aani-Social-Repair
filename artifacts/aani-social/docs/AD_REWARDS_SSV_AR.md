# مكافأة إعلان المكافأة (Rewarded Ad) — دليل المسار والتفعيل

هذه الوثيقة تصف مسار «اكسب مجاناً» كما نُفّذ في المستودع، وما تبقّى قبل
التفعيل. الميزة **غير مفعّلة** بعد، ولا تمنح أي عملات في الإنتاج.

## المسار

1. المستخدم يضغط «اكسب مجاناً» في `PopularityGiftsSheet.tsx`.
2. العميل (`src/lib/adRewards.ts`) يستدعي `ad-reward-session` بجلسة المستخدم:
   الدالة تقرأ الهوية من `/auth/v1/user`، وتنشئ جلسة بقيمة 5 عبر
   `aani_ad_reward_create_session` (وحدة الإعلان والقيمة والعنصر من إعدادات
   الخادم، لا من العميل)، ثم توقّع `custom_data` بـHMAC-SHA256
   (سر `AD_REWARD_SESSION_SECRET` في بيئة الدالة فقط).
3. العميل يشغّل الإعلان الأصلي عبر جسر AdMob (`prepareRewardVideoAd` ثم
   `showRewardVideoAd`) مع `ssv.userId` و`ssv.customData`.
4. Google يرسل إشعار SSV (GET) إلى `ad-reward-ssv`:
   - توقيع ECDSA P-256/SHA-256 مع `key_id` ومفتاح من
     `https://gstatic.com/admob/reward/verifier-keys.json` (مخزّن مؤقتاً أقل
     من 24 ساعة كما توصي Google)، والتوقيع DER بترميز base64url.
   - الحدث زمنياً (أقدم من ساعة أو مستقبلي = رفض)، والوحدة والقيمة
     والعنصر من إعدادات الخادم.
   - `custom_data` موقّع ويربط الجلسة بالمستخدم، و`user_id` في الإشعار يجب
     أن يطابق المستخدم في `custom_data`.
5. `aani_ad_reward_grant` (service_role وحده) يمنح **5 عملات إلى
   `free_balance` فقط**، ويحدّث `balance` في العبارة نفسها، ويسجّل حركة
   `ad_reward` في `aani_wallet_ledger`، ويسجّل المطالبة، ويستهلك الجلسة —
   كلها في معاملة واحدة (أي فشل = تراجع كامل).
6. العميل يقرأ `aani_ad_reward_claims` (RLS لصاحبه) ويعرض النجاح **فقط**
   بعد صف مؤكَّد بقيمة 5. callback العميل وحده لا يمنح ولا يعرض نجاحاً.

## منع التكرار والتزوير

- `aani_ad_reward_claims.session_id` فريد، و`provider_transaction_id` فريد:
  لا منح ثانٍ للجلسة أو للحدث، حتى مع إشعارات متزامنة.
- الجلسة المفتوحة واحدة لكل مستخدم، ومدتها 10 دقائق؛ إعادة الطلب تعيد
  الجلسة نفسها ولا تنشئ جلسة ثانية.
- العميل لا يكتب في `aani_ad_reward_sessions` ولا `aani_ad_reward_claims`
  ولا `user_wallets` ولا `aani_wallet_ledger` (منح SELECT فقط).
- الحساب الموقوف يُفحص خادمياً لحظة الجلسة ولحظة المنح (`aani_admin_is_suspended`).

## معرّفات الاختبار المستخدمة (ليست إنتاجية)

- تطبيق Android: `ca-app-pub-3940256099942544~3347511713`
  (`android/app/src/main/res/values/strings.xml`).
- تطبيق iOS: `ca-app-pub-3940256099942544~1458002511`
  (`ios/App/App/Info.plist`).
- وحدة إعلان مكافأة اختبارية: `ca-app-pub-3940256099942544/5224354917`
  (Android) و`ca-app-pub-3940256099942544/1712485313` (iOS) في
  `supabase/functions/_shared/adRewards.ts`.
- لا مفاتيح ولا أسرار ولا معرّفات إنتاج في المستودع.

## حالة التسجيل الأصلي

- الحزمة `@capacitor-community/admob@8.5.1` مثبّتة في `package.json`، و`pnpm-lock.yaml`
  محدَّث (نُشرت الحزمة من `capacitor-community/admob` عبر GitHub Actions مع
  provenance، وv9.0.0 مستبعدة لأنها تحتاج Capacitor 9).
- **Android**: مسجَّلة في المشروع الأصلي — `android/capacitor.settings.gradle`
  و`android/app/capacitor.build.gradle` — مع `playServicesAdsVersion = 23.6.0`
  في `android/variables.gradle`، ومعرّف التطبيق الاختباري في `AndroidManifest.xml`
  و`strings.xml`. بناء `assembleDebug` نجح (BUILD SUCCESSFUL وAPK ناتج)،
  ومهام `:capacitor-community-admob` نُفِّذت داخل البناء.
- **iOS**: الحزمة تدعم SPM (`Package.swift` في جذر الحزمة، منتج
  `CapacitorCommunityAdmob`)، والتسجيل في `ios/App/CapApp-SPM/Package.swift`
  يتم بـ`npx cap sync ios`؛ نتيجة ذلك مسجَّلة في «نتائج البناء» أدناه.
- المفتاح `VITE_AD_REWARDS_ENABLED` غير مضبوط، فالزر لا يشغّل إعلاناً في أي
  بيئة إنتاجية حتى يُفعَّل صراحةً.

## نتائج البناء (تحقق آلي)

- Android (`assembleDebug` على JDK 21): نجح (BUILD SUCCESSFUL، و`app-debug.apk` ناتج).
- iOS (`xcodebuild` للمحاكي بلا توقيع): قيد التحقق في GitHub Actions.

## خطوات التفعيل (خارج هذه المهمة)

1. ضبط بيئة الدوال: `AD_REWARD_AD_UNIT_ID`، `AD_REWARD_SESSION_SECRET`
   (سر عشوائي طويل)، واختيارياً `AD_REWARD_ITEM` (افتراضياً `coins`).
2. في AdMob: وحدة إعلان مكافأة إنتاجية + تفعيل SSV + تسجيل رابط المعاودة
   `https://<project>.supabase.co/functions/v1/ad-reward-ssv` على الpath
   المطابق لـ`ad-reward-ssv`.
3. نشر الدالتين `ad-reward-session` و`ad-reward-ssv` (خارج هذه المهمة).
4. تفعيل مفتاح البناء `VITE_AD_REWARDS_ENABLED=true`.
5. التحقق من SSV على إعلان إنتاجي فقط: **إشعارات SSV لا تُرسل للإعلانات
   الاختبارية**، فلا يُختبر المنح الكامل إلا بإعلان إنتاجي.

(التثبيت وتسجيل المنصتين تمّا في هذه المهمة: `pnpm-lock.yaml` محدَّث، و
`npx cap sync android` / `ios` هما ما يولّد ملفات التسجيل.)

## ملاحظات

- لا تغيير في ترتيب الخصم (free → legacy → paid)، ولا في الهدايا، ولا في
  Sandbox، ولا في Qi، ولا في نظام الإيقاف والاستئناف.
- السجل `aani_wallet_ledger` إضافة فقط، وحركة المكافأة
  `movement_type = 'ad_reward'` و`source = 'free_balance'`.
