# إعلانات Android وأذونات الجهاز وRelease APK

هذا الملف يوثّق ما نُفِّذ في مسار إعلانات Android وصلاحياته، وما لم يُنفَّذ،
وما يحتاج وحدة إعلان أو اختباراً على جهاز. **لا يحتوي أي سرّ.**

## 1. الوحدات (قيم عامة في بيئة البناء — وحدة لكل منصة)

| المتغير | الموضع | الصيغة | المنصة |
|---|---|---|---|
| `VITE_ADS_ANDROID_UNIT_HOME_FEED` | التدفق (Feed) | NativeAdFeed — قالب Medium | Android |
| `VITE_ADS_IOS_UNIT_HOME_FEED` | التدفق (Feed) | NativeAdFeed — قالب Medium | iOS |
| `VITE_ADS_ANDROID_UNIT_REELS` | Reels | NativeAdFeed — قالب Medium داخل التسلسل | Android وحده |
| `VITE_ADS_ANDROID_UNIT_STORIES` | Stories | Interstitial بين المجموعات | Android |
| `VITE_ADS_IOS_UNIT_STORIES` | Stories | Interstitial بين المجموعات | iOS |
| `VITE_ADS_ANDROID_UNIT_POPULARITY_BANNER` | نافذة وسم الشعبية | NativeAdFeed — Small داخل النافذة | Android |
| `VITE_ADS_IOS_UNIT_POPULARITY_BANNER` | نافذة وسم الشعبية | NativeAdFeed — Small داخل النافذة | iOS |
| `VITE_ADS_WEB_UNIT_POPULARITY_BANNER` | نافذة وسم الشعبية | GAM بانر أفقي 320×50 عبر GPT (مع `VITE_ADS_WEB_NETWORK_CODE`) | الويب |

- التوافق القديم `VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER` يُقرأ لـAndroid وحده
  إذا كان متغيّر Android أعلاه فارغاً، ولا يُقرأ لـiOS ولا للويب.

- معرّف Android لا يُستخدم على iOS والعكس: `readNativeUnit(placement, platform)`
  في `providerNative.ts` يقرأ متغيّر منصة الموضع وحده (`NATIVE_UNIT_ENV` في
  `formats.ts`)، وغياب وحدة منصة = لا إعلان في ذلك الموضع **عليها وحدها**،
  ولا تُستعار وحدة منصة أخرى مكانها.
- المتغيرات القديمة `VITE_ADS_NATIVE_UNIT_*` (بلا منصة) توافق **Android وحده**:
  تُقرأ لـAndroid فقط إذا كان متغير Android الجديد فارغاً، ولا تُقرأ لـiOS أبداً.
- كلها **فارغة افتراضياً** في `.env.example`. بلا قيمة: لا يُطلب إعلان في ذلك
  الموضع، ويبقى `no_provider` صراحةً — لا إعلان وهمي ولا مساحة محجوزة فارغة.
- وحدة إعلان المكافأة **خادمية وحدها**: `AD_REWARD_AD_UNIT_ID_ANDROID` في بيئة
  Edge Function، ولا تُقرأ من العميل ولا تُحشى في الحزمة.
- لا معرّفات اختبار في الإنتاج، ولا معرّفات مخترعة في الكود.

## 2. ما نُفِّذ

### Feed
`NativeAdFeed` (قالب Medium) في `src/components/ads/NativeAdFrame.tsx`
و`src/lib/ads/nativeFeed.ts`، بوحدة منصة البطاقة وحدها
(`VITE_ADS_ANDROID_UNIT_HOME_FEED` على Android و`VITE_ADS_IOS_UNIT_HOME_FEED`
على iOS)، وبالموافقة قبل الطلب والحجز والتأكيد والتحرير الحالية (`src/lib/ads`).
والبطاقة تلبس `post-card` نفسها التي تلبسها بطاقة المنشور (الحشو 16px والزاوية
16px والحدود والخلفية والهامش)، ورأس «إعلان/ممول» في موضع رأس بطاقة المنشور،
ومساحة الأصول حيث وسائط المنشور — بلا إطار إعلاني منفصل ولا مساحة سوداء، وبلا
اسم حساب أو صورة أو إعجابات أو تعليقات مُختلقة.

### Reels — إعلان أصلي داخل التسلسل (Android وحده)
- صيغة Reels في `src/lib/ads/formats.ts` صارت `native`، والموضعان في
  `NATIVE_FEED_PLACEMENTS` (`home_feed` و`reels`)، ومنصته في
  `REELS_NATIVE_PLATFORMS` (`android` وحده؛ iOS كما هو بلا إعلان ريلز).
- توثيق `@capacitor-community/admob@8.5.1` (`docs/native-ads.md`) يحدّد ما
  يدعمه فعلاً: جذر تمرير عمودي واحد (`overflow: auto` بلا تعشيش) وشريحة
  بارتفاع ثابت — وهذا وصف `.reels-container` و`.reel-slide` عندنا، فيصلح
  `NativeAdFeed` لإعلان داخل التسلسل بلا جسر Android مخصص. و`NativeAdFeed`
  يبقى **غير داعم** للتمرير الافتراضي (virtual scroll)، فلا يُعاد استخدام
  عنصر لشريحة أخرى ولا يُطلب إعلان لفهرس مُعاد استخدامه.
- `src/lib/ads/reelsNativeAd.ts` (نقي): مفتاح الشريحة من الموضع المنطقي
  (`reelsAdSlotKey`)، والتجهيز عند اقتراب الشريحة (`reelsAdNear`)، وقصّ منطقة
  العرض على النافذة (`clipToViewport`)، ولقطة التمرير على Android
  (`usesScrollSnapshot`).
- `src/components/ads/ReelAdSlide.tsx`: شريحة `.reel-slide` كاملة الارتفاع
  (100vw × 100dvh، 9:16) بين مقاطع المستخدمين، والمستخدم ينتقل إليها بالتمرير
  العمودي كأي ريل. ظهور الشريحة يعلّق فيديو الريل السابق بـ
  `suspendBackgroundMedia(REELS_AD_SUSPENSION)` ومغادرتها تستأنفه بـ
  `resumeBackgroundMedia`، فدورة الحياة هي دورة `ReelSlide` نفسها.
- `androidScrollSnapshot` على Android: السحب الذي يبدأ فوق الإعلان يُسلَّم إلى
  WebView فلا يتوقف التمرير ولا يقفز ولا يتغيّر ترتيب الشرائح. و`invalidateLayout`
  بعد تبديل الشريحة يعيد القياس بلا طلب إعلان جديد.
- لا `Interstitial` ولا إعلان ملء الشاشة بديلاً عن الشريحة: حُذف
  `ReelsInterstitial.tsx` و`reelsInterstitial.ts`، والحجز والتأكيد والتحرير
  والسقف اليومي وعلامة «إعلان» بقيت كما هي.
- الحدود: التغيير على **Android وحده**؛ iOS وشرائح GAM على الويب كما هما.

### Stories
- الإعلان بين مجموعات المستخدمين فقط: `storyAdDue` في `src/lib/ads/rules.ts`
  والفاصل `max(insertAfterItems, minIntervalItems)` مع السقف اليومي.
- في `src/components/StoriesBar.tsx`: عند استحقاق الإعلان يُفتح `StoryAdOverlay`
  أولاً ويُؤجَّل الانتقال إلى المجموعة التالية حتى إغلاقه
  (`pendingStoryAdAdvanceRef`)، فلا تبدأ قصة المجموعة التالية تحت الإعلان.
- الحجز والتأكيد والتحرير والسقف اليومي كلها في `requestAd` كما هي.

### إعلان نافذة الشعبية (Android وiOS أصلي، والويب GAM)
- `src/lib/ads/popularityBanner.ts` (نقي): قرار المنصة ثم الوحدة ثم الموافقة
  (الوحدة قبل سؤال الموافقة)، ومتحكّم واحد لكل فتح (يبقى للاختبار النقي).
- **عزل الوحدات بين Debug وRelease (كل المواضع)**: الوحدات الأربع — Feed
  وReels وStories ووسم الشعبية — تُحقن من سكربت البناء وحده، ولا معرّف وحدة في
  العميل إطلاقاً:
  - **Debug** (`android-debug-apk.yml`): معرّفات Google الاختبارية المحددة
    (`…/2247696110` للـNative: Feed وReels والشعبية، و`…/1033173712`
    للـInterstitial: Stories)، وخطوة ترفض أي وحدة غير معرّفها قبل البناء، وحزمة
    Debug لا تحمل إلا ناشر Google الاختباري.
  - **Release** (`android-release.yml`): الوحدات الإنتاجية المحددة (Feed
    `…/8670094712`، Reels `…/8478523020`، Stories `…/9551223700`، والشعبية وحدة
    Feed نفسها)، وخطوة ترفض أي وحدة غير وحدتها الإنتاجية وأي معرّف اختباري، ثم
    فحص أصول الإنتاج فلا تحمل ناشر Google الاختباري (`…/2247696110`).
  - معرّف Banner القديم (`ca-app-pub-9250862386959827/8781775355`) ممنوع في كل
    مسار ولا يبقى في المصدر ولا في السكربتين.
- `src/components/ads/PopularityAdBanner.tsx`: إعلان **Native** بقالب Small
  (120px، أصغر مقاس صالح في الإضافة 8.5.1 — ما أصغر منه لا يُحمَّل) مرسوم داخل
  النافذة أسفل العنوان عبر `NativeAdFeed` على Android وiOS، لا بانر AdMob على
  حافة الشاشة. التحميل عبر `adPreloadQueue` المشترك وبمدير واحد
  (`acquireNativeFeedManager`)، ونافذة الشعبية مستثناة وحدها من الإيقاف العام
  (`createDocumentOverlayState`)، فلا يُوقف إعلانها عند فتحها، ويُوقفه فتح نافذة
  السجل فوقها. على **الويب** لا تدعم إضافة AdMob المتصفح، فله مسار GAM عبر GPT
  في `providerWeb.ts` (`showWebPopularityAd` — بانر أفقي 320×50 داخل الحاوية
  بارتفاع 50px)، وبلا وحدة أو شبكة أو رفض أو فشل = لا إعلان ولا مساحة ولا صندوق
  أسود.
- `src/lib/ads/popularitySlot.ts` (نقي): فتح ← تحميل واحد ← عرض، وخلفية ←
  إخفاء، وعودة ← استئناف، وإغلاق ← فصل وتحرير مرة واحدة، ولا إعادة تحميل بعد
  فشل. مستمع `appStateChange` من `@capacitor/app` في المكوّن.
- `src/components/PopularityGiftsSheet.tsx`: الإعلان بين العنوان وقائمة التمرير,
  فمساحته محجوزة بحجمه ولا يغطي شبكة الهدايا ولا زر الإرسال.

### طابور تحميل الإعلانات: المهلة وتحرير المقعد
- **مهلة تحميل آمنة** (`NATIVE_FEED_LOAD_TIMEOUT_MS` = 10 ثوانٍ) في مدير
  `NativeAdFeed`: إن لم يصل `nativeAdLoaded` ولا `nativeAdFailedToLoad` تُحسم
  الشريحة بفشل مرة واحدة، فينتهي وعدها وتُحرَّر مساحة الطابور، فلا يعلق أي
  إعلان تالٍ على تحميل لم يكتمل.
- **فصل المكوّن** أثناء تحميل معلّق لا يُحرِّر المقعد قبل نهاية التحميل، فلا
  يبدأ تحميل ثالث فوق سقف التزامن لمجرد إزالة العنصر؛ والمهلة الآمنة تحسم الوعد
  بفشل وتُحرِّر المقعد. و**تدمير المدير** ينتظر نهاية التحميل، والمهلة تضمن
  نهايتها فلا تعلّق.
- **مقعد الطابور** (`adPreloadQueue`) لا يُحرَّر إلا بعد حسم الوعد (حدث نهاية أو
  مهلة أو فصل)، فالسقف (2) لا يُتجاوز ولا يبقى مشغولاً بتحميل ميت.
- **حجز الظهور** يقع داخل مهمة الطابور (لا قبلها)، فمدة صلاحيته (دقيقتان في
  الخادم) تغطي التحميل الفعلي لا انتظار المقعد. وحجز انتهى لا يُثبَّت: لا تأكيد
  ولا احتساب ظهور لم يقع، ويُحرَّر بدل ذلك.
- **حدّ زمني شامل واحد للطلب** (`AD_REQUEST_DEADLINE_MS` = 20 ثانية في
  `src/lib/ads/loadGate.ts`): مهلة تحميل SDK تبدأ عند الإرفاق وحده، فلا تغطي
  الموافقة (UMP/ATT)، ولا استيراد الإضافة، ولا إنشاء المدير، ولا حجز الظهور،
  ولا انتظار مقعد الطابور. الحدّ يبدأ مرة واحدة وينتهي مرة واحدة، ويُلغى عند أي
  نتيجة نهائية، فلا يُغلق إعلاناً ظهر. انتهاؤه إلغاء كامل: تُخفى البطاقة أو
  الشريحة، ويُحرَّر الحجز غير المؤكَّد، ويُفصل العنصر، واستجابة تحميل متأخرة لا
  تعرض شيئاً.
- **حدّ تجهيز الإعلان الأصلي** (`AD_NATIVE_PREPARE_DEADLINE_MS` = 15 ثانية):
  `prepareInterstitial` للقصص لا يعطي الجسر إلغاءً له. انتهاء الحدّ يُنهي
  **الانتظار** وحده ويُبقي مقعد العملية الحقيقية محجوزاً حتى تنتهي فعلاً، فلا
  تجهيز معلّق بلا نهاية، ولا تحميل ثانٍ فوق عملية ما زالت تعمل.
### مكافأة «اكسب مجاناً» — سبب عدم المنح وسرعة التحميل
- **السبب الجذري لعدم المنح** كان مقارنة `reward_item` الحساسة لحالة الأحرف:
  إشعار AdMob يحمل `reward_item=Coins` وقيمة `AD_REWARD_ITEM` الافتراضية
  `coins`، فكان `evaluateAdRewardCallback` يرفض الإشعار الصحيح برمز
  `reward_item_mismatch` ويُعيد 200، فلا يصل الطلب إلى
  `aani_ad_reward_grant` أبداً (لهذا ظهرت مراحل `keys`/`signature`/`evaluate`
  في السجل بلا `grant`). أُضيف `normalizeAdRewardItem` (فراغات وحالة أحرف
  فقط، والقيمة نفسها شرط)، فبقي `gems` وغيره مرفوضاً كما كان، ولم يتغيّر أي
  شرط توقيع أو `custom_data` أو هوية أو وحدة إعلان أو مبلغ أو طابع زمني.
- تشخيص آمن جديد: كل رفض يُسجَّل بسطر `[ad-reward] stage=… outcome=rejected
  code=…` (رمز الرفض وحده، بلا `user_id` أو `custom_data` أو توقيع أو سر).
- واجهة الزر تميّز خمس مراحل انتظار حقيقية: موافقة ← جلسة ← تحميل ← عرض ←
  تحقق (`AdRewardPhase` و`AD_REWARD_PHASE_LABELS`)، ولا نص نجاح قبل المطالبة
  المؤكَّدة. ولا تجهيز مسبق لجلسة المكافأة (الجلسة المفتوحة واحدة لكل مستخدم
  وتنتهي صلاحيتها)، ويُمنع الطلب المتزامن أو المكرر في متحكّم الضغط.
- وسم الشعبية يعرض رصيد العملات (أيقونة `GoldCoin` الذهبية بعلامة `$`) بجانب
  زر الشحن من `user_wallets.balance` الحقيقي، ويُقرأ من جديد بعد تأكيد المكافأة
  (`onRewardGranted`)، ولا يُعرض رقم عند تعذّر القراءة. زر الشحن يبقى معطّلاً حتى
  يكتمل تكامل Qi.
- `EarnFreeAdButton` و`earnAdReward` وجلسة `ad-reward-session` وSSV وقراءة
  المطالبة المؤكدة **لم تتغيّر**، والمكافأة 5 عملات إلى `free_balance` بعد تأكيد
  الخادم كما هي.

## 3. أذونات Android

`android/app/src/main/AndroidManifest.xml` يعلن:

| الإذن | لماذا |
|---|---|
| `INTERNET` و`ACCESS_NETWORK_STATE` | الشبكة وحالة الاتصال |
| `CAMERA` | التقاط صورة/فيديو من الكاميرا (منتقي الملفات وgetUserMedia) |
| `RECORD_AUDIO` | الرسائل الصوتية وgetUserMedia |
| `MODIFY_AUDIO_SETTINGS` | يطلبه WebChromeClient في Capacitor مع RECORD_AUDIO؛ بلا تعريفه يُرفض طلب الصوت كاملاً |
| `ACCESS_COARSE_LOCATION` و`ACCESS_FINE_LOCATION` | «قريب منك» (geolocation) |

- **لا أذونات تخزين ولا وسائط** (`READ_MEDIA_*`، `READ_EXTERNAL_STORAGE`،
  `MANAGE_EXTERNAL_STORAGE`): اختيار الملفات يمر عبر منتقي النظام (SAF).
- الكاميرا والميكروفون `android:required="false"` فلا يُمنع التثبيت.
- لا `usesCleartextTraffic` ولا `networkSecurityConfig` ولا `http` صريح.

### دورة الحياة وقت التشغيل
`MainActivity` يبقى `BridgeActivity`، ويُركّب `AaniWebChromeClient` بعده (بعد
`super.onCreate`، حين يكون الجسر والـWebView موجودين). `AaniWebChromeClient`
**يرث** `BridgeWebChromeClient`: منتقي الملفات ورفع الصور/الفيديو وحوارات JS
والعرض ملء الشاشة كلها من Capacitor كما هي، ويضيف قيداً واحداً:

- `onPermissionRequest`: يُرفض (`request.deny()`) أي أصل غير موثوق، ثم يُفوَّض
  إلى Capacitor (`super`) الذي يطلب إذن Android وقت التشغيل ويمنح عند الموافقة.
- `onGeolocationPermissionsShowPrompt`: الأصل غير الموثوق يُرفض صراحةً
  (`callback.invoke(origin, false, false)`)، والموثوق يُفوَّض إلى Capacitor.
- الأصل الموثوق: `https://localhost` أو `capacitor://localhost` وحده.
- لا `grant(request.getResources())` شامل: لا تُمنح موارد WebView تلقائياً.

## 4. Release APK — ما فُحص وما لم يُحسم

### ما فُحص في المستودع (دليل ثابت)
1. مسار البناء: `pnpm build` → `vite build` بمخرج `dist/public` (انظر
   `vite.config.ts` و`capacitor.config.ts`)، ثم `cap sync android`، ثم Gradle
   Release. أي `cap sync` قبل `vite build` ينسخ حزمة قديمة.
2. قيم `VITE_*` تُحشى وقت البناء؛ وبلا `VITE_SUPABASE_*` يستعمل
   `src/lib/supabase.ts` قيماً احتياطية عامة مكتوبة في الكود، فلا تمنع تحميل
   البيانات بمجرد غياب `.env` من جهاز البناء.
3. **أُصلح في هذا الفرع — عنوان خدمة الـAPI**: كان كل نداء إلى `/api/...`
   نسبياً، وداخل الـWebView أصله `https://localhost`، فلا يوجد خادم API هناك
   (`storyUpload.ts`، `uploadLedgerQueue.ts`، `mediaAccess.ts`،
   `messagesVoiceServer.ts`، `components/shell/Shell.tsx`، `hooks/usePosts.ts`،
   `mediaDiagnostics.ts`، و`public/boot-guard.js`).
   الأثر: توقيع رفع ImageKit، وسجل الرفع، وتوقيع عرض الوسائط الخاصة، وتحويل
   الرسائل الصوتية، وتشخيصات الـAPI — تفشل داخل APK. وقاعدة `/api/*` في
   `public/_redirects` تعمل على Netlify وحده، لا داخل التطبيق.
   الإصلاح: مصدر واحد `src/lib/apiBase.ts` — الويب يبقى على المسار النسبي كما
   هو (Netlify/وسيط Vite بلا تغيير)، وAndroid/iOS يبنيان عنواناً مطلقاً من
   `VITE_API_BASE_URL` (https فقط). بلا قيمة يُستخدم العنوان المؤكَّد
   `https://aani-social-repair.onrender.com` نفسه، وإن كانت القيمة غير صالحة
   يُعلن خطأ تشخيصي واضح بدل فشل صامت. القاعدة `/api/*` في `_redirects` لم
   تُمس. الترويسات (Bearer token) وسلوك إعادة المحاولة لم يتغيّرا.

### ما لم يُحسم
تسجيل الدخول وتحميل المنشورات والصور من Supabase/R2 يتم بروابط مطلقة، فلا
يفسّره خلل `/api` وحده. **سبب تعذّر تحميل بيانات الحساب والمنشورات والصور داخل
APK المثبَّت لم يُحدَّد**، و**إصلاح `/api` لا يُدّعى أنه يحلّه**. لا سجل جهاز ولا
Console متاح في هذا المسار، ولم يُشغَّل بناء APK هنا. لا يُخمَّن السبب ولا
تُغيَّر إعدادات أمان (cleartext أو شهادة أو شبكة) بلا دليل.

### تشخيص آمن يفصل المصدر (بلا رموز جلسات ولا بيانات مستخدم)
`src/lib/mediaDiagnostics.ts` يسجّل لكل فشل: نقطة النهاية (API أو ImageKit أو
CDN)، وكود HTTP، والمرحلة — بلا `Bearer` ولا معرّف حساب. عند تعذّر الوصول إلى
السجل تُقرأ حالة الفحص الحيّ في لوحة الوسائط:
- فشل `/api/...` (أو عنوان API غير مضبوط) → الطلب لم يخرج من التطبيق.
- 401/403 من مسار API → جلسة غير مصرّح بها (Supabase).
- فشل `upload.imagekit.io` أو نطاق CDN آخر → الرفع/العرض عند مزوّد الوسائط.
- فشل `*.supabase.co` → طلب Supabase نفسه (شبكة أو مفتاح)، لا API ولا CDN.

### الدليل المطلوب قبل أي إصلاح إضافي (خطوة يدوية)
1. بناء Release APK وتثبيته، ثم فتحه مع `chrome://inspect` (أو `adb logcat`) ونسخ
   أول خطأ شبكة/Console بالكامل.
2. التحقق من أن الحزمة تحمل عنوان Supabase:
   `unzip -p app-release.apk 'assets/public/assets/*.js' | grep -o 'auqqqwfjxrxizlmeweka.supabase.co' | head -1`
3. تسجيل: هل الطلب إلى Supabase خرج فعلاً (رمز/شبكة) أم لم يخرج (حجب/مفتاح)؟

بعد وصول هذا الدليل يُصلَح السبب الحقيقي وحده.

## 5. ما يحتاج إعداداً خارجياً يدوياً

1. إنشاء وحدات AdMob لكل منصة: Feed (Native، Medium) على Android وiOS،
   Reels (NativeAdFeed، Medium) على Android، Interstitial للقصص على Android
   وiOS، وNative (Small) لإعلان نافذة الشعبية على **Android وiOS** وحدةً لكل
   منصة. ثم وضع معرّفاتها في
   `VITE_ADS_ANDROID_UNIT_*` و`VITE_ADS_IOS_UNIT_*` في بيئة البناء (أو في
   `.env` المحلي قبل البناء — لا تُرفع القيم إلى المستودع). معرّف منصة لا يُستخدم
   مكان معرّف منصة أخرى، ووحدة Interstitial لا تُستخدم لموضع Native. على
   **الويب** يلزم كذلك `VITE_ADS_WEB_NETWORK_CODE` ووحدة GAM
   `VITE_ADS_WEB_UNIT_POPULARITY_BANNER` (بانر أفقي 320×50) في بيئة البناء؛ غياب
   أي منهما = `no_provider` بلا طلب ولا مساحة.
   - **GitHub Variables (Settings → Secrets and variables → Actions → Variables)**
     بالأسماء نفسها: `VITE_ADS_IOS_UNIT_POPULARITY_BANNER` (AdMob — Native،
     Small) و`VITE_ADS_WEB_NETWORK_CODE` و`VITE_ADS_WEB_UNIT_POPULARITY_BANNER`
     (GAM — بانر 320×50). يمرّرها سكربت `admob-ios.yml` (مهمة `web-assets`)
     إلى بناء الأصول، ثم يتحقق من وصول قيمتها إلى `dist/public/assets`، وإن كانت
     فارغة يُعلن `no_provider` صراحةً ولا يفشل البناء ولا يُخترع أي معرّف. نجاح
     بناء iOS أو Android أو الويب **ليس إثباتاً لظهور الإعلان**. متغيّرات Android
     في `android-debug-apk.yml` و`android-release.yml` تبقى كما هي (Debug يرفض
     وحدة الإنتاج، وRelease يرفض معرّف Google الاختباري)، ولا تُمرَّر وحدة اختبار
     إلى إصدار Release.
   - **Netlify (نشر الويب العام)**: تُضبط `VITE_ADS_WEB_NETWORK_CODE` و
     `VITE_ADS_WEB_UNIT_POPULARITY_BANNER` في Site settings → Environment، لأن
     `netlify.toml` لا يحتوي متغيّرات؛ غيابهما = لا إعلان في نافذة الشعبية على
     الويب بلا مساحة وهمية.
2. وحدة Rewarded على Android (وiOS) في AdMob + ربط SSV، وقيمة
   `AD_REWARD_AD_UNIT_ID_ANDROID` في بيئة Edge Function (خادمية وحدها، ولا
   تُقرأ من العميل ولا تُحشى في الحزمة). **معرّف التطبيق
   `com.google.android.gms.ads.APPLICATION_ID` ليس Ad Unit ID** — لا يُستخدم
   مكان وحدة إعلان.
3. ضبط `VITE_API_BASE_URL` على عنوان خدمة الـAPI إن لم يكن الافتراضي المؤكَّد
   هو المطلوب (https فقط). بلا قيمة يُستخدم العنوان المؤكَّد نفسه، فلا حاجة
   لإعداد إضافي في الحالة العادية.
4. بناء Release APK وتثبيته، واختبار الأربعة: Feed، Reels داخل التسلسل، Stories
   بين مجموعتين، وبانر الشعبية — مع الموافقة والكاميرا والميكروفون والموقع.
5. قراءة سجل الجهاز لحسم مشكلة تحميل البيانات (القسم 4).

## 6. الاختبارات في CI

الخطوة `pnpm --filter @workspace/aani-social run test:ads` (web ads slots
and limits) تشغّل قائمة `test:ads` في `package.json` وحدها: `adRaceRegressions.test.ts`،
`adPlacementScenarios.test.ts` (مواضع Feed وReels والقصة ووسم الشعبية: نجاح،
فشل، استجابة بطيئة، مهلة تحميل، انقطاع شبكة، إلغاء، استجابة متأخرة)،
`loadGate.test.ts` (الحدّ الشامل يبدأ مرة وينتهي مرة واحدة، و`clear` يمنع
الانتهاء)، `admobUnits.test.ts`، `formats.test.ts`، `diagnostics.test.ts`،
`reelsNativeAd.test.ts`، `popularityBanner.test.ts`، `androidPermissions.test.ts`،
مع بقية اختبارات الإعلانات القائمة. وخطوة مستقلة تشغّل `apiBase.test.ts`
(عنوان الـAPI على الويب وAndroid). Typecheck وBuild في CI نفسه.

## 7. تشخيص الإعلانات في لوحة الإدارة

`src/lib/ads/diagnostics.ts` نقي (بلا شبكة وبلا Capacitor) ويحكم لكل موضع
على منصته هو. `AdsSection.tsx` يقرأ المنصة من `Capacitor.getPlatform()`
(`android` و`ios` و`web` منفصلة)، لا من `isNativePlatform()`.

| الموضع | الويب | Android | iOS |
|---|---|---|---|
| Feed | GAM Native | AdMob Native (NativeAdFeed) | AdMob Native |
| Reels | GAM (fluid) | AdMob Native داخل التسلسل (NativeAdFeed) | **غير مدعوم** في هذا الإصدار |
| Stories | GAM عمودي 9:16 | Interstitial بين المجموعات | Interstitial |
| بانر وسم الشعبية | GAM Banner 320×50 | Native (AdMob — Small) | Native (AdMob — Small) |

- الحالات خمس: `enabled`، `disabled`، `unsupported`، `unit_missing`،
  `settings_missing`. «مفعّل» لا تظهر إلا إذا كانت وحدة ذلك الموضع نفسه مضبوطة
  ومفتاحه مفتوح.
- مكافأة الويب (`rewardedWeb`) من إعداد المكافأة العام. مكافأة الأجهزة
  (`rewardedNative`) تُعلن `server_verification_required`: حكمها في الخادم
  (جلسة `ad-reward-session` + SSV)، ولا يصير Android جاهزاً لأن إعداد مكافأة
  الويب موجود.
- لا تُطبع معرّفات وحدات ولا أسرار في اللوحة: الحالة والصيغة والمنصة فقط.
- بانر وسم الشعبية: التشخيص يقرأ وحدة **كل منصة وحدها**
  (`readPopularityBannerUnitFor`): Android `VITE_ADS_ANDROID_UNIT_POPULARITY_BANNER`
  ثم `VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER` لـAndroid وحده، وiOS
  `VITE_ADS_IOS_UNIT_POPULARITY_BANNER` وحدها، والويب
  `VITE_ADS_WEB_UNIT_POPULARITY_BANNER` مع `VITE_ADS_WEB_NETWORK_CODE`
  (`isWebPopularityAdConfigured`). وحدة منصة لا تفعّل غيرها، وغيابها =
  «وحدة غير مضبوطة» عليها وحدها، والويب له مسار GAM لا `unsupported`.

## 8. دورة حياة بانر الشعبية

`src/lib/ads/popularityBanner.ts` (متحكّم واحد لكل فتح):

- `idle → presenting → presented → idle`. الطلب المتزامن أو إعادة الرسم تُعيد
  `already_presented` ولا تطلب بانراً ثانياً.
- `dismiss()` idempotent: إغلاق ثانٍ بلا بانر لا ينفّذ `remove()` آخر.
- الإغلاق أثناء انتظار الموافقة: لا عرض إطلاقاً (`dismissed`)، ولا إزالة لأن
  شيئاً لم يُنشأ.
- الإغلاق أثناء العرض: إزالة واحدة فقط، ولا بانر يبقى بعد إغلاق النافذة.
- فشل العرض: تُزال أي بقايا مرة واحدة ويُعاد `error`. غياب الوحدة يُحسم قبل
  سؤال الموافقة، فلا نافذة موافقة بلا إعلان ولا مساحة محجوزة.
- `usePopularityBanner` يزيل المستمعين عند الإغلاق ولا يعدّل المحتوى تحته.

## 9. أذونات WebView (WebChromeClient)

`AaniWebChromeClient` **يرث** `BridgeWebChromeClient` ولا يستبدل منتقي الملفات
(رفع الصور/الفيديو كما هو). قيدان فقط:

1. الأصل الموثوق: `https://localhost` أو `capacitor://localhost` وحدهما؛ أي أصل
   آخر يُرفض صريحاً (`request.deny()` و`callback.invoke(origin, false, false)`).
2. الموارد المسموحة في `onPermissionRequest`: الكاميرا والميكروفون وحدهما. أي
   مورد آخر أو غير معروف (MIDI، وسائط محمية) يُرفض الطلب كاملاً، ثم يمرّ الطلب
   المسموح إلى Capacitor الذي يطلب إذن Android وقت التشغيل — بلا منح شامل
   (`grant(request.getResources())` غير موجود).

`androidPermissions.test.ts` يثبت الجدولين: الأصل (مسموح/مرفوض) والموارد
(مسموح/مرفوض)، ويقرأ الشيفرة بلا تعليقات حتى لا يمرّ اسم دالة مذكور في شرح.


## 10. ربط الوحدات النهائي وAPK Debug للاختبار الفعلي

### الوحدات المربوطة (قيم عميل عامة، لا أسرار)

| المتغير | المعرّف | الموضع |
|---|---|---|
| `VITE_ADS_ANDROID_UNIT_HOME_FEED` | `ca-app-pub-9250862386959827/8670094712` | Feed — NativeAdFeed |
| `VITE_ADS_ANDROID_UNIT_REELS` | `ca-app-pub-9250862386959827/8478523020` | Reels — NativeAdFeed داخل التسلسل (وحدة Native، لا Interstitial) |
| `VITE_ADS_ANDROID_UNIT_STORIES` | `ca-app-pub-9250862386959827/9551223700` | Stories — Interstitial بين المجموعات |
| `VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER` | `ca-app-pub-9250862386959827/8670094712` (اختبار: معرّف Google، ومع `VITE_AD_TEST_UNITS=true` فقط) | إعلان نافذة وسم الشعبية — التوافق القديم لـAndroid وحده (يُقرأ إذا كان متغيّر Android الجديد فارغاً) |

- معرّف التطبيق `ca-app-pub-9250862386959827~9622418030` في
  `android/app/src/main/res/values/strings.xml` وحده، والبيان يشير إليه بـ
  `@string/admob_app_id` — لم يُكرَّر، ولا يُستخدم وحدة إعلان (صيغته `~` لا `/`).
- القيم الأربع تُحشى في البناء من `.github/workflows/android-debug-apk.yml`،
  ويمكن تجاوز أي منها بـ Repository variable بالاسم نفسه من
  Settings → Secrets and variables → Actions → Variables.
- وحدات iOS (`VITE_ADS_IOS_UNIT_*`) تبقى فارغة في هذه المرحلة: هذا البناء
  لـAndroid وحده، وReels على iOS غير مدعومة في هذا الإصدار.
- `src/lib/ads/admobUnits.test.ts` يثبت: الأسماء والمعرّفات الأربع، وأن أي
  معرّف وحدة خامس (وحدة المكافأة الخادمية) في مصدر العميل أو سكربت البناء
  يُفشل الاختبار، وأن `.env.example` يحمل الأسماء فارغة بلا قيم.

### معرّف مكافأة Rewarded — خادمي وحده (خطوة خارج المستودع، لم تُنفَّذ)

اسم المتغير `AD_REWARD_AD_UNIT_ID_ANDROID` في بيئة Supabase Edge Function.
لا يُكتب في `VITE_*` ولا في APK ولا في أي ملف في المستودع، ولا تُفعَّل
`AD_REWARD_SERVER_ENABLED` من هنا. الخطوات اليدوية المطلوبة:

1. Supabase → Project Settings → Edge Functions secrets: ضبط
   `AD_REWARD_AD_UNIT_ID_ANDROID` بمعرّف وحدة Rewarded، و
   `AD_REWARD_SERVER_ENABLED=true` عند الرغبة في تفعيل المكافأة.
2. ضبط رابط SSV في AdMob Console على دالة `ad-reward-ssv` لهذه الوحدة.
3. لا منح عملات من العميل: المنح بعد تحقق SSV خادمي مرة واحدة لكل إشعار
   (إعادة الإرسال لا تكرر المنح) — وهذا مُثبت في اختبارات `ad-rewards-ssv`
   وعلى القاعدة (`aani_ad_rewards`).

### بناء APK Debug وتنزيله

- `.github/workflows/android-debug-apk.yml`: عند الطلب (`workflow_dispatch`)،
  وعلى كل PR يغيّر الإعلانات أو إعداد Android أو ملف الإضافة، وعلى دفع إلى فرع
  `feat/android*`. أما `main` فتبنيها بوابة `ci.yml`، فلا artifact لها.
- الخطوات: JDK 21 → Android SDK 36 → `pnpm install` → فحص عقود الإضافة
  المثبَّتة → بناء حزمة الواجهة بالوحدات الأربع → تحقق أن الأربعة وحدها في
  الحزمة → `cap sync android` → تحقق أن مشروع الإضافة في مخطط Gradle
  (`debugRuntimeClasspath`) → `:app:assembleDebug` → التحقق من `app-debug.apk`
  نفسه (ZIP سليم، البيان المدمج فيه معرّف التطبيق، والحزمة تحمل الوحدات الأربع
  وحدها) → رفع الملف.
- فحص العقود: `NativeAdFeed` و`prepareRewardVideoAd` و`showRewardVideoAd`
  وخيار `ssv` في حزمة `@capacitor-community/admob` المثبَّتة. نسخة تغيّر الدالة
  أو تحذف `ssv` تُفشل البناء هنا، لا على الجهاز.
- «اكسب مجاناً» يُفتح في APK بمفتاح العميل `VITE_AD_REWARDS_ENABLED=true` في
  `.env.production` (ملف عام يُحمَّل في `vite build` بالوضع production). المفتاح
  لا يمنح شيئاً: الجلسة من `ad-reward-session`، والمنح بعد SSV خادمي وحده.
- الـArtifact: `aani-android-debug-apk`، ويُحمَّل من صفحة تشغيل الـworkflow
  (Run → Artifacts → `aani-android-debug-apk.zip`).
- التثبيت: فك الضغط ثم تثبيت `app-debug.apk` على جهاز Android (السماح
  بالتثبيت من مصادر غير معروفة). يُوقَّع Debug تلقائياً بمفتاح Debug الافتراضي
  من Android SDK: لا يحتاج مفتاحاً شخصياً ولا مفتاح Release.
- لا Release هنا: `:app:assembleDebug` وحده، ولا نشر للمتجر.

### ما يُثبت آلياً وما يحتاج جهاز Android

يُثبت آلياً (`pnpm test:ads` وخطوات CI):

- `admobUnits.test.ts`: الوحدات الأربع بأسمائها ومعرّفاتها، ولا معرّف خامس في
  العميل ولا في سكربت البناء، ومعرّف التطبيق مرة واحدة وليس وحدة، و`.env.example`
  بلا قيم، وسكربت APK يتحقق من الملف ويرفعه.
- `androidAdMobSetup.test.ts`: الإضافة تبعية تشغيل ومشروع Gradle يعتمده التطبيق،
  وسكربت APK يعمل على PR وعلى فرع عمل Android، ويفحص عقود الإضافة ومخطط Gradle،
  ومفتاح «اكسب مجاناً» هو اسم العميل نفسه في `.env.production`، ونسخة مشروع
  Android (`capacitor.settings.gradle`) هي نسخة `package.json` نفسها، وكل موضع
  Android يقرأ الموافقة من البوّابة المشتركة بلا قراءة `getConsentInfo`.
- `adRewardRules.test.ts`: الموافقة والجلسة والمطالبة (لا نجاح قبل `granted`
  بقيمة 5)، وبوّابة الموافقة على Android: قراءة UMP واحدة، والرفض الصريح وحده
  محفوظ حتى خيارات الخصوصية، ولا يكون الرفض المحفوظ إلا بعد نموذج موافقة عُرض
  فعلاً (`canRequestAds=false` بلا نموذج فشل مؤقت يُعاد)، والفشل المؤقت (المعلومات/
  النموذج/التهيئة) يُعاد لا يُحفظ، و`reset` أثناء قراءة معلّقة يُبطل
  نتيجتها، وiOS والويب على مسارهما السابق (وعد واحد يُحفظ حتى الفشل)، و`snapshot`
  البوّابة يفرّق الرفض الصريح (`denied`) من الفشل المؤقت (`null`)، والفشل المؤقت
  لا يُعرض برسالة رفض الموافقة.
- `consentFlow.test.ts`: عقد الجسر الحقيقي (`status` الأربع، و`showConsentForm`
  يعيد قيم ما بعده)، ولا قراءة ثانية بعده، وقيم غائبة أو غير متوقعة = فشل مؤقت،
  والتشخيص يسمّي المرحلة والقيم بلا بيانات شخصية.
- قرار الموافقة: `canRequestAds === true` من نتيجة UMP الفعلية هي الإذن
  الوحيد بطلب الإعلان. والحالات الأربع مع `canRequestAds=false` لا تسمح أبداً:
  `NOT_REQUIRED` أو `OBTAINED` أو `UNKNOWN` = فشل مؤقت يُعاد ولا يُحفظ رفضاً،
  و`REQUIRED` بعد نموذج عُرض = رفض صريح، وقبله = `required` إن كان النموذج
  متاحاً. ولا يُحوَّل `false` إلى `true` ولا بحجة المنطقة. وعلى iOS والويب
  يبقى القرار على `canRequestAds === true` وحدها كما كان.
- `adRewardUi.test.ts`: الضغط يبدأ نداءً واحداً، ولا نجاح ولا منح من العميل.
- اختبارات `ad-rewards-ssv` و`ad-reward-session`: SSV خادمي وحده يمنح، وإعادة
  الإرسال لا تكرر المكافأة، والجلسة مربوطة بهوية الجلسة والمنصة.
- سكربت APK: البناء الفعلي، والتحقق من `app-debug.apk` نفسه، ثم الـartifact.

يحتاج جهاز Android حقيقياً (لا يُستبدل بفحص مصدر):

- ظهور إعلان Feed (NativeAdFeed) وReels وStories وبانر الشعبية فعلياً، وتوقف
  الفيديو واستئنافه حول إعلان Reels، وحجز المساحة أسفل النافذة للبانر، ونموذج
  UMP على الجهاز.
- «اكسب مجاناً» من زرّه في التطبيق بعد ضبط أسرار الخادم في القسم السابق.


### فشل الموافقة على Android: السبب المُثبت من عقد الإضافة

`@capacitor-community/admob@8.5.1` لا يعرف `getConsentInfo` — لا في
`src/consent/consent-definition.interface.ts` ولا في
`android/.../consent/AdConsentExecutor.java`، والدوال الأربع وحدها هي:
`requestConsentInfo` و`showConsentForm` (وهو **يعيد** قيم UMP بعده) و
`showPrivacyOptionsForm` و`resetConsentInfo`. وكان العميل يطلب `getConsentInfo`
بعد النموذج، فترفض Capacitor النداء دائماً على Android («is not implemented on
android»)، فينتهي المسار فشلاً عند كل محاولة ولا يصل إلى `granted` — ولهذا بقيت
الرسالة بعد الإصلاحات السابقة، لأنها لم تمسّ هذه القراءة.

الإصلاح: قيم ما بعد النموذج تُقرأ من عائد `showConsentForm` نفسه (عقد الإضافة)،
وغيابها فشل مؤقت. ولا قراءة ثانية بعد النموذج في أي مسار.

### قرار السماح: `canRequestAds` وحدها

بعد إصلاح القراءة، الإذن بطلب الإعلان قيمة واحدة: `canRequestAds === true`
من نتيجة UMP الفعلية. وحالة المنطقة (`status`) لا تمنح إذناً بذاتها:

| `status` | `canRequestAds` | القرار |
|---|---|---|
| أي حالة | `true` | `granted` — إذن UMP الصريح |
| `REQUIRED` + نموذج عُرض | `false` | `denied` — رفض صريح |
| `REQUIRED` قبل النموذج (نموذج متاح) | `false` | `required` — يُعرض النموذج أولاً |
| `NOT_REQUIRED` / `OBTAINED` / `UNKNOWN` | `false` | `failed` — فشل مؤقت يُعاد، بلا رفض |

فلا يُحوَّل `false` إلى `true` بحجة أن المنطقة لا تتطلب نموذجاً، ولا يُحفظ فشل
مؤقت رفضاً، ويظهر التشخيص مع الحالة الحقيقية (`stage=decision
status=NOT_REQUIRED canRequestAds=false`).

### تشخيص مؤقت لمرحلة الموافقة (يُقرأ من الجهاز)

عند توقف المسار قبل المنح تُضاف إلى نص الرسالة (وفي سجل WebView بوسم
`[ads][ump]`) سطر تشخيص واحد:

```
UMP stage=<المرحلة> status=<UMP status> canRequestAds=<...> form=<...> privacy=<...> [error=<رسالة الرفض>]
```

- المراحل: `bridge` (لا جسر AdMob على الجهاز)، `request_info`، `form`،
  `read_after_form`، `initialize`، `decision`، و`granted` عند اكتمال المنح.
- القيم هي ما أعاده UMP فعلاً؛ الغائب أو غير المتوقع يظهر `missing` (مثلاً
  `canRequestAds` نصاً بدل منطقي).
- التشخيص بلا بيانات شخصية ولا أسرار ولا معرّفات: الحالة والقيم المنطقية فقط،
  ورسالة رفض الجسر مقصوصة على 80 حرفاً بلا أسطر.
- مثال منطقة لا تتطلب نموذجاً وبوّابة سليمة: `stage=granted status=NOT_REQUIRED
  canRequestAds=true form=false privacy=NOT_REQUIRED`.
- الفشل المؤقت يعرض «تعذّر التحقق من موافقة الإعلانات الآن. أعد المحاولة»، ولا
  يُعرض فيه «اضبط خيارات الخصوصية» — تلك رسالة الرفض الصريح وحده.

### التحقق من أن الجهاز يشغّل البناء الجديد

- الحالة الجديدة تُعرف من نصها: رسالة إعادة المحاولة وسطر التشخيص لا يوجدان في
  بناء سابق، فظهورهما دليل على تثبيت APK من هذا البناء أو أحدث.
- نسخة مشروع Android مقابل `package.json` يفحصها `androidAdMobSetup.test.ts`،
  فلا يبقى `android/` على نسخة إضافة قديمة بعد `cap sync` ناقص.
- قبل اختبار الجهاز: ثبّت `app-debug.apk` من صفحة تشغيل الـworkflow الأخيرة بعد
  `Build and verify the debug APK`، وليس ملفاً سابقاً على الجهاز.

### ما لا يفعله هذا الإصلاح

- لا يتجاوز `canRequestAds=false` بحجة المنطقة، ولا يعلن المنح بلا قيمة UMP تسمح.
- لا يحفظ فشلاً مؤقتاً رفضاً دائماً، ولا يعلن رفضاً لم يُعلنه المستخدم.
- لا يغيّر Feed أو Reels أو Stories أو المحفظة أو العملات أو الدفع، ولا iOS أو
  الويب، ولا إعدادات AdMob أو Supabase أو Render، ولا يمسّ أي SQL.
