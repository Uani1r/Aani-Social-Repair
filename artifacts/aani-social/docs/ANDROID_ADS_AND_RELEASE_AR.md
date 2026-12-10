# إعلانات Android وأذونات الجهاز وRelease APK

هذا الملف يوثّق ما نُفِّذ في مسار إعلانات Android وصلاحياته، وما لم يُنفَّذ،
وما يحتاج وحدة إعلان أو اختباراً على جهاز. **لا يحتوي أي سرّ.**

## 1. الوحدات الأربع (قيم عامة في بيئة البناء)

| المتغير | الموضع | الصيغة | المنصات |
|---|---|---|---|
| `VITE_ADS_NATIVE_UNIT_HOME_FEED` | التدفق (Feed) | NativeAdFeed — قالب Medium | Android وiOS |
| `VITE_ADS_NATIVE_UNIT_REELS` | Reels | Interstitial بين المقاطع | Android وحده |
| `VITE_ADS_NATIVE_UNIT_STORIES` | Stories | Interstitial بين المجموعات | Android وiOS |
| `VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER` | نافذة وسم الشعبية | Banner متكيّف أسفل الشاشة | Android وحده |

- كلها **فارغة افتراضياً** في `.env.example`. بلا قيمة: لا يُطلب إعلان في ذلك
  الموضع، ويبقى `no_provider` صراحةً — لا إعلان وهمي ولا مساحة محجوزة فارغة.
- وحدة إعلان المكافأة **خادمية وحدها**: `AD_REWARD_AD_UNIT_ID_ANDROID` في بيئة
  Edge Function، ولا تُقرأ من العميل ولا تُحشى في الحزمة.
- لا معرّفات اختبار في الإنتاج، ولا معرّفات مخترعة في الكود.

## 2. ما نُفِّذ

### Feed
`NativeAdFeed` (قالب Medium) يبقى كما هو في `src/components/ads/NativeAdFrame.tsx`
و`src/lib/ads/nativeFeed.ts`، بوحدة `VITE_ADS_NATIVE_UNIT_HOME_FEED`، وبالموافقة
قبل الطلب والحجز والتأكيد والتحرير الحالية (`src/lib/ads`).

### Reels — Interstitial بين المقاطع (Android وحده)
- صيغة Reels في `src/lib/ads/formats.ts` أصبحت `interstitial` بدل `native`:
  لا ادعاء أن `NativeAdFeed` يدعم عارض pager.
- `src/lib/ads/reelsInterstitial.ts` (نقي): `reelsInterstitialSlot` يحدد الموضع
  المستحق بين مقطعين، و`createReelsInterstitialGate` تمنع تكرار الإعلان لنفس
  الموضع/الريل في الجلسة.
- `src/components/ads/ReelsInterstitial.tsx`: يوقف الفيديو الحالي بـ
  `suspendBackgroundMedia` قبل العرض، ويستأنف بـ`resumeBackgroundMedia` بعده.
  `ReelSlide` نفسه يحفظ (`wasPlaying`/`wasManuallyPaused`) فلا يُستأنف فيديو كان
  موقوفاً يدوياً. معرّف الريل وموضع التمرير لا يُلمسان: لا إعادة بناء للتسلسل ولا
  تحريك للـpager، ولا شريحة إعلان سوداء عند الفشل.
- الحدود: التغيير على **Android وحده** (`REELS_INTERSTITIAL_PLATFORMS`)، وسلوك
  iOS وشرائح GAM على الويب كما هما.

### Stories
- الإعلان بين مجموعات المستخدمين فقط: `storyAdDue` في `src/lib/ads/rules.ts`
  والفاصل `max(insertAfterItems, minIntervalItems)` مع السقف اليومي.
- في `src/components/StoriesBar.tsx`: عند استحقاق الإعلان يُفتح `StoryAdOverlay`
  أولاً ويُؤجَّل الانتقال إلى المجموعة التالية حتى إغلاقه
  (`pendingStoryAdAdvanceRef`)، فلا تبدأ قصة المجموعة التالية تحت الإعلان.
- الحجز والتأكيد والتحرير والسقف اليومي كلها في `requestAd` كما هي.

### Banner الشعبية (Android وحده)
- `src/lib/ads/popularityBanner.ts` (نقي): قرار المنصة ثم الوحدة ثم الموافقة
  (الوحدة قبل سؤال الموافقة)، ومتحكّم واحد لكل فتح: بانر واحد، وإزالة عند
  الإغلاق، وفشل العرض يُزيل أي بقايا ويعيد `error`.
- `src/hooks/usePopularityBanner.ts`: يستخدم واجهة Banner الموثّقة في
  `@capacitor-community/admob@8.5.1` (`AdMob.showBanner` مع
  `BannerAdSize.ADAPTIVE_BANNER` و`BannerAdPosition.BOTTOM_CENTER`، ثم
  `AdMob.removeBanner`)، ويستمع إلى `BannerAdPluginEvents.SizeChanged` و
  `FailedToLoad` ويزيل مستمعاته عند الإغلاق. يعيد ارتفاع المساحة المحجوزة.
- `src/components/PopularityGiftsSheet.tsx`: استُبدلت مساحة «إعلان» الشكلية
  بمقدار محجوز فعلي (`paddingBottom`) بمقاس البانر، فلا يغطي الأزرار أو المحتوى،
  مع مساحة آمنة أسفل الشاشة. لا شيء يُحجز عند غياب الوحدة أو الفشل.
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
3. **خلل مؤكَّد بالدليل**: كل نداء إلى `/api/...` نسبي، وداخل الـWebView أصله
   `https://localhost`، فلا يوجد خادم API هناك:
   `src/lib/storyUpload.ts:87,357`، `src/lib/uploadLedgerQueue.ts:331,421`،
   `src/lib/mediaAccess.ts:185`، `src/lib/messagesVoiceServer.ts:67`،
   `src/components/shell/Shell.tsx:88,1973,2553`، `src/hooks/usePosts.ts:484`،
   `src/lib/mediaDiagnostics.ts:79-80`، و`public/boot-guard.js:110`.
   الأثر: توقيع رفع ImageKit، وسجل الرفع، وتوقيع عرض الوسائط الخاصة، وتحويل
   الرسائل الصوتية، وتشخيصات الـAPI — تفشل داخل APK. وقاعدة `/api/*` في
   `public/_redirects` تعمل على Netlify وحده، لا داخل التطبيق.

### ما لم يُحسم
تسجيل الدخول وتحميل المنشورات والصور من Supabase/R2 يتم بروابط مطلقة، فلا
يفسّره الخلل أعلاه وحده. **سبب تعذّر تحميل بيانات الحساب والمنشورات والصور داخل
APK المثبَّت لم يُحدَّد**: لا سجل جهاز ولا Console متاح في هذا المسار، ولم
يُشغَّل بناء APK هنا. لا يُخمَّن السبب ولا تُغيَّر إعدادات أمان (cleartext أو
شهادة أو شبكة) بلا دليل.

### الدليل المطلوب قبل أي إصلاح إضافي (خطوة يدوية)
1. بناء Release APK وتثبيته، ثم فتحه مع `chrome://inspect` (أو `adb logcat`) ونسخ
   أول خطأ شبكة/Console بالكامل.
2. التحقق من أن الحزمة تحمل عنوان Supabase:
   `unzip -p app-release.apk 'assets/public/assets/*.js' | grep -o 'auqqqwfjxrxizlmeweka.supabase.co' | head -1`
3. تسجيل: هل الطلب إلى Supabase خرج فعلاً (رمز/شبكة) أم لم يخرج (حجب/مفتاح)؟

بعد وصول هذا الدليل يُصلَح السبب الحقيقي وحده.

## 5. ما يحتاج إعداداً خارجياً يدوياً

1. إنشاء وحدة Native (Feed) ووحدتين Interstitial (Reels وStories) ووحدة Banner
   في AdMob، ثم وضع معرّفاتها في `VITE_ADS_NATIVE_UNIT_*` في بيئة البناء.
2. وحدة Rewarded على Android في AdMob + ربط SSV، وقيمة `AD_REWARD_AD_UNIT_ID_ANDROID`
   في بيئة Edge Function (خادمية وحدها).
3. بناء Release APK وتثبيته، واختبار الأربعة: Feed، Reels بين مقطعين، Stories
   بين مجموعتين، وبانر الشعبية — مع الموافقة والكاميرا والميكروفون والموقع.
4. قراءة سجل الجهاز لحسم مشكلة Release APK (القسم 4).

## 6. الاختبارات في CI

`pnpm test:ads` يشمل: `formats.test.ts`، `reelsInterstitial.test.ts`،
`popularityBanner.test.ts`، `androidPermissions.test.ts` (=دورة حياة الصلاحيات
وفحص البيان وWebChromeClient من المصدر)، مع بقية اختبارات الإعلانات القائمة.
Typecheck وBuild في CI نفسه.
