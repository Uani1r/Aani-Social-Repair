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

## العائق الحالي (صريح)

حزمة `@capacitor-community/admob` **غير مثبّتة**: إضافتها تحتاج `pnpm add`
لتحديث `pnpm-lock.yaml`، وCI يستخدم `pnpm install --frozen-lockfile`، ولا
توجد طرفية أو قاعدة محلية في بيئة العمل هذه. لم أعدّل `package.json` حتى لا
يُكسر CI بقفل غير مُحدَّث. لذلك:

- `Capacitor.isPluginAvailable('AdMob')` تعيد `false`؛
- `isAdRewardAvailable()` تعيد `false`؛
- الزر يعرض «خدمة الإعلان غير متوفرة الآن» ولا يمنح شيئاً؛
- بناء Android/iOS لم يُشغَّل هنا، ولا يمكن الجزم بنتيجته.

## خطوات التفعيل (خارج هذه المهمة)

1. `pnpm --filter @workspace/aani-social add @capacitor-community/admob@8.5.1`
   (مدعوم على Capacitor 8؛ v9 مخصص لـCapacitor 9 ولا يُستخدم).
2. `pnpm install` لتحديث القفل، ثم `npx cap sync android` و`npx cap sync ios`.
3. في AdMob: وحدة إعلان مكافأة إنتاجية + تفعيل SSV + تسجيل رابط المعاودة
   `https://<project>.supabase.co/functions/v1/ad-reward-ssv` على الpath
   المطابق لـ`ad-reward-ssv`.
4. ضبط بيئة الدوال: `AD_REWARD_AD_UNIT_ID`، `AD_REWARD_SESSION_SECRET`
   (سر عشوائي طويل)، واختيارياً `AD_REWARD_ITEM` (افتراضياً `coins`).
5. نشر الدالتين `ad-reward-session` و`ad-reward-ssv` (خارج هذه المهمة).
6. تفعيل مفتاح البناء `VITE_AD_REWARDS_ENABLED=true`.
7. التحقق من SSV على إعلان إنتاجي فقط: **إشعارات SSV لا تُرسل للإعلانات
   الاختبارية**، فلا يُختبر المنح الكامل إلا بإعلان إنتاجي.

## ملاحظات

- لا تغيير في ترتيب الخصم (free → legacy → paid)، ولا في الهدايا، ولا في
  Sandbox، ولا في Qi، ولا في نظام الإيقاف والاستئناف.
- السجل `aani_wallet_ledger` إضافة فقط، وحركة المكافأة
  `movement_type = 'ad_reward'` و`source = 'free_balance'`.
