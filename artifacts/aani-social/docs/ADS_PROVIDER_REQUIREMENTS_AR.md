# متطلبات مزوّد الإعلانات — الحالة بعد التحقق من الإصدارات

تحقُّق الإصدارات المثبَّتة: `@capacitor-community/admob@8.5.1` مع
`@capacitor/core@8.6.3` (Android/iOS). المرجع: `docs/native-ads.md` في الوسم
`v8.5.1` ووثيقة Ad Manager «Set up & traffic rewarded ads for web».

## ما هو منفَّذ فعلاً في الكود

- **Native Feed (Android/iOS)**: `NativeAdFeed` عبر `nativeFeed.ts` و
  `NativeAdFrame.tsx` داخل `AdFrame` لموضع `home_feed`. قالب Medium (يدعم
  الفيديو).
  - **مدير واحد مشترك لكل شاشة Feed** (`acquireNativeFeedManager`): وعد
    الإنشاء يُخزَّن قبل أول `await`، فكل الطلبات المتزامنة لنفس التدفق تنتظر
    الوعد نفسه وتتشارك مديراً واحداً؛ فشل الإنشاء يُزيل الوعد فتُعاد المحاولة.
    عدّاد مراجع لكل طلب، ويُدمَّر المدير مع آخر مرجع فقط. لا مدير لكل بطاقة.
    لكل بطاقة مفتاح شريحة ثابت وفريد (`aani-<placement>-slot-<n>`).
  - المستمعون باسميهم الموثّقين في 8.5.1: `nativeAdImpression`
    (`NativeAdPluginEvents.AdImpression`) للظهور، `nativeAdPaid`
    (`NativeAdPluginEvents.AdPaid`) للإيراد، و`nativeAdFailedToLoad` للفشل.
    `adPaid` إيراد لا ظهور، فلا يُعدّ ظهوراً ولا يؤكد حجزاً.
  - **فشل مستمع أساسي** (`nativeAdImpression` أو `nativeAdFailedToLoad`) =
    مدير غير صالح: لا إرفاق ولا بطاقة، وتُزال المستمعات الجزئية ويُدمَّر
    المقبض، وتُعاد المحاولة بإنشاء جديد. `nativeAdPaid` اختياري.
  - الاحتساب مربوط بالمدير: **حجز** قبل `create`، **تأكيد واحد** على
    `nativeAdImpression` للشريحة نفسها، و**تحرير** عند فشل التحميل
    (`nativeAdFailedToLoad`) أو فشل الإنشاء/الإرفاق أو إزالة البطاقة.
  - كل حدث يُقبل فقط إن حمل `feedId` و`slotKey` معاً وطابق تدفق المدير
    وشريحة مرفقة فيه؛ الحدث الناقص أو لتدفق آخر أو لشريحة غير مرفقة أو
    المتأخر بعد التدمير أو التحرير لا يُحتسب.
  - **الموافقة أولاً**: `ensureAdConsent()` قبل أي حجز أو إنشاء. بلا
    `canRequestAds` صريحة لا إعلان ولا تجاوز لإعدادات الخصوصية.
  - **تغطية النوافذ**: `pause()`/`resume()` يُمرَّران للإضافة عند فتح أو
    إغلاق نافذة/حوار/قائمة تغطي الإعلان (مراقب واحد لكل الصفحة). الإنشاء
    ونافذة مفتوحة ينتظر اكتمال الإيقاف قبل الإرفاق، والاستئناف بعد إغلاق
    آخر نافذة فقط، ولا استدعاء متكرر بلا تحوّل، ولا مدير إضافي.
- **تمييز المتصفح عن التطبيق**: الـUser-Agent وحده لا يميّز Safari على
  iPhone من تطبيق iOS، ولا Chrome على Android من تطبيق Android. لذلك يُرسل
  العميل ترويسة `x-aani-ad-platform` (`web` من المتصفح، و`ios`/`android` من
  `Capacitor.getPlatform()` في التطبيق)، ويقارنها الخادم بترويسة الطلب:
  `ios` بترويسة Android أو `android` بترويسة iPhone = رفض، وترويسة فارغة أو
  تحمل المنصتين أو مكررة أو غائبة = لا جلسة.
- **ترتيب التحقق في `ad-reward-session`**: الرمز أولاً (401 بلا رمز)، ثم
  إعدادات الاتصال (بلاها لا تحقق ⇒ 401)، ثم التحقق الفعلي من Bearer، ثم
  مفتاح تشغيل الخادم وإعدادات المكافأة (503)، ثم المنصة والوحدة (503).
  الرمز غير الصالح يعيد 401 حتى لو كانت إعدادات الخادم ناقصة أو المنصة أو
  ترويستها غير صالحة، ولا يُسجَّل الرمز ولا الأسرار. الوحدة والقيمة والهوية
  تبقى من إعدادات الخادم ورمز المستخدم.
- **إعلان مكافأة الويب**: `requestRewardedSlot` عبر GPT:
  `defineOutOfPageSlot(path, OutOfPageFormat.REWARDED)` ثم `rewardedSlotReady`
  → `makeRewardedVisible()`، و`rewardedSlotGranted`، و`rewardedSlotClosed`، مع
  مهلة وإلغاء وتنظيف slot.
- **ربط مكافأة الويب بجلسة الخادم وSSV** (`webRewarded.ts`):
  1. جلسة `ad-reward-session` تُنشأ قبل أي عرض، وتربط المستخدم والموضع ووحدة
     GAM (الوحدة من إعدادات الخادم لا من العميل).
  2. `custom_data` الموقّع من الجلسة يُمرَّر إلى GAM عبر
     `pubads.setTargeting('custom_data', …)` فيصل مع إشعار SSV.
  3. `rewardedSlotGranted` حدث متصفح لا دليل: لا يزيد رصيداً ولا يفتح مطالبة.
  4. النجاح يُعرض فقط بعد قراءة صف `aani_ad_reward_claims` بحالة `granted`
     وقيمة 5، أي بعد تحقق `ad-reward-ssv` من توقيع Google وصحة الجلسة.
  5. لا منح من العميل إطلاقاً، والمنح حصراً في `aani_ad_reward_grant`
     (service_role) إلى `free_balance`.
- **Web GAM (Feed/Reels/Stories)**: تحميل GPT بمهلة 8s، إلغاء فوري، دورة slot،
  وأحجام الموضع (القصص 9:16).
  - **`slotRenderEnded` ليس نهاية الإعلان**: يُنهي وعد العرض فقط، ولا
    `destroySlots` عنده. الوحدة تبقى حية حتى يزول عنصرها (unmount/إلغاء
    التركيب) أو حتى لا مخزون/مهلة/فشل.
  - **العرض ليس ظهوراً**: الظهور يُبلَّغ عند `impressionViewable` للوحدة نفسها
    ومرة واحدة، والتثبيت الخادمي يقع بعده فقط. الإلغاء بعد العرض وقبل الظهور
    يحرّر الحجز فوراً بلا تثبيت.
  - **مهلة ظهور مستقلة**: انتظار `impressionViewable` له مهلة صريحة
    (`AD_VIEWABLE_TIMEOUT_MS = 10s`) مستقلة عن مهلة تحميل الإعلان؛ انتهاؤها
    يحرّر الحجز بلا تثبيت. وانتهاء صلاحية الحجز (`AD_RESERVATION_TTL_MS`
    دقيقتان) قبل الظهور يمنع التثبيت أيضاً.
- **Reels**: وصول إعدادات الإعلانات بعد بدء التصفح (إدراج مواضع) أو إسقاط
  شريحة إعلان يعيد ضبط التمرير على **الريل نفسه بمعرّفه** (`reelsAnchorIndex`)،
  فلا يقفز إلى ريل آخر ولا يتحرك بلا سبب. وإذا فشل الإعلان الذي يشغل الشريحة
  الظاهرة، يُثبَّت الموضع على **الريل التالي** (`nextReelIdAfter`) قبل إسقاطه،
  فلا يعود إلى الريل السابق. بلا ريل تالٍ يبقى الموضع كما هو.
- **الاحتساب**: حجز ← عرض ← تثبيت، مهلة دقيقتين، سقف يومي، و`used_today` =
  المثبت + الساري فقط. الحجز يُحرَّر عند الفشل أو الإزالة أو انتهاء الصلاحية
  أو فشل/رفض التثبيت، ويُثبَّت مرة واحدة.
- **تشخيص الإدارة** (`src/lib/ads/diagnostics.ts`): حالة كل موضع على حدة
  (Home Feed، Reels، Stories) بمزوّده وصيغته، مع تمييز: مفعّل، موقوف، غير
  مدعوم، وحدة غير مضبوطة، إعداد ناقص. حالة موضع لا تُستنتج من فحص موضع آخر،
  ولا تُعرض «مفعّل» إذا كانت وحدة ذلك الموضع غير مضبوطة، ومكافأة الويب تُعرض
  صفاً منفصلاً. لا معرّفات ولا أسرار في التشخيص.

## ما لا يدعمه الإصدار المثبَّت (ولا يُدّعى)

- **Reels على iOS**: `NativeAdFeed` يخدم Reels على Android وحده
  (`REELS_NATIVE_PLATFORMS`) كشريحة كاملة الارتفاع داخل التسلسل العمودي نفسه
  (جذر تمرير واحد وشرائح بارتفاع ثابت)، لا Interstitial ملء الشاشة فوق المقاطع.
  iOS يبقى «غير مدعوم» في هذا الإصدار (`nativePlacementIssue` =
  `unsupported_platform`) حتى يُختبر على جهاز حقيقي، فلا يُعلن مدعوماً بلا ذلك.
  ووحدة Reels وحدة **Native** (NativeAdFeed) لا وحدة Interstitial، ووضع وحدة
  Interstitial مكانها يجعل الطلب بلا تعبئة.
- **Interstitial ويب**: غير متوفر على الويب (الأصلي فقط).

## القيم الخارجية المطلوبة (لا تُخترع)

| القيمة | المتغير | من أين | لماذا |
| --- | --- | --- | --- |
| Network Code | `VITE_ADS_WEB_NETWORK_CODE` | Ad Manager → Admin → Network settings | مسار الوحدة `/net/<code>/<unit>` |
| وحدة تدفق ويب | `VITE_ADS_WEB_UNIT_HOME_FEED` | Ad Manager → Inventory → Ad units | Feed |
| وحدة ريلز ويب | `VITE_ADS_WEB_UNIT_REELS` | Ad Manager → Inventory → Ad units | Reels |
| وحدة قصص ويب | `VITE_ADS_WEB_UNIT_STORIES` | Ad Manager → Inventory → Ad units (كرييتيف عمودي 9:16) | Stories |
| وحدة مكافأة ويب (عميل) | `VITE_ADS_WEB_UNIT_REWARDED` | Ad Manager → Inventory → Ad units (Rewarded مع SSV URL) | Web rewarded |
| وحدة مكافأة ويب (خادم) | `AD_REWARD_AD_UNIT_ID_WEB` | Ad Manager → Inventory → Ad units (نفس وحدة GAM أعلاه) | تُثبت في الجلسة الموقّعة ويُتحقق منها في SSV؛ غيابها = لا جلسة ويب ولا منح |
| مفتاح المكافأة | `VITE_AD_REWARDS_ENABLED` + `AD_REWARD_SERVER_ENABLED` | إعداد النشر | المفتاح مغلق افتراضياً؛ بلا تفعيل لا عرض ولا منح |
| وحدة تدفق Android | `VITE_ADS_ANDROID_UNIT_HOME_FEED` | AdMob → Ad units (Native، Medium) | Native Feed على Android |
| وحدة تدفق iOS | `VITE_ADS_IOS_UNIT_HOME_FEED` | AdMob → Ad units (Native، Medium) | Native Feed على iOS |
| وحدة قصص Android | `VITE_ADS_ANDROID_UNIT_STORIES` | AdMob → Ad units (Interstitial) | Stories على Android |
| وحدة قصص iOS | `VITE_ADS_IOS_UNIT_STORIES` | AdMob → Ad units (Interstitial) | Stories على iOS |
| وحدة ريلز Android | `VITE_ADS_ANDROID_UNIT_REELS` | AdMob → Ad units (Native — NativeAdFeed) | Reels على Android وحده (iOS غير مدعوم في هذا الإصدار) |
| وحدة بانر الشعبية Android | `VITE_ADS_ANDROID_UNIT_POPULARITY_BANNER` | AdMob → Ad units (Native — Small، 120×120 على الأقل) | نافذة وسم الشعبية على Android (`NativeAdFeed` داخل النافذة) |
| وحدة بانر الشعبية iOS | `VITE_ADS_IOS_UNIT_POPULARITY_BANNER` | AdMob → Ad units (Native — Small، 120×120 على الأقل) | نافذة وسم الشعبية على iOS (`NativeAdFeed` داخل النافذة) |
| وحدة بانر الشعبية ويب | `VITE_ADS_WEB_UNIT_POPULARITY_BANNER` | Ad Manager → Inventory → Ad units (بانر أفقي 320×50) | نافذة وسم الشعبية على الويب عبر GPT مع `VITE_ADS_WEB_NETWORK_CODE`؛ لا `NativeAdFeed` في المتصفح |

معرّف Android لا يُستخدم على iOS والعكس، وغياب وحدة منصة يعني `no_provider`
في ذلك الموضع عليها وحدها. المتغيرات القديمة `VITE_ADS_NATIVE_UNIT_*` توافق
Android وحده، ولا تُقرأ لـiOS أبداً.

بدون القيم: الويب `no_provider` بلا GPT ولا slot، والأصلي `no_provider`، ولا
يظهر إعلان وهمي في أي حالة.

## ترحيلات الإعلانات: ملفات مستودع فقط (لم تُطبَّق خارجياً)

| الترحيل | ما يفعله | الحالة |
| --- | --- | --- |
| `20280109000000_aani_ads_settings.sql` | جداول الإعدادات والمواضع والظهور، `aani_ads_client_config`، `aani_ads_record_impression`، RPC الإدارة | ملف مستودع فقط |
| `20280110000000_aani_ads_impression_reservations.sql` | `status`/`reserved_at`/`expires_at`/`confirmed_at`، حجز/تأكيد/تحرير، إعادة تعريف `client_config` بحساب المثبت + الحجوزات السارية | ملف مستودع فقط |
| `20280111000000_aani_ads_admin_permission.sql` | `admin.ads.manage` في الافتراضي الإداري وحده | ملف مستودع فقط |
| `20280112000000_aani_ad_reward_web_platform.sql` | منصة `web` في `aani_ad_reward_sessions` وإعادة تعريف `aani_ad_reward_create_session` بنفس الجسم | ملف مستودع فقط، وبلا تطبيقها لا جلسة ويب |

`20280109000000` لا يشير إلى `status`/`expires_at` (يأتيان في
`20280110000000`)، و`20280110000000` يعيد تعريف `aani_ads_client_config`
ليعدّ المثبت والحجوزات السارية فقط؛ فكل ترحيل صالح بترتيبه وبلا اعتماد على
عمود لم يُضف بعد.

- قواعد المحفظة وقيمة المكافأة (5 إلى `free_balance`) وسياسة منحها لم تتغيّر.
- سلوك AdMob الأصلي على Android وiOS لم يتغيّر: نفس `earnAdReward` ونفس SSV.
