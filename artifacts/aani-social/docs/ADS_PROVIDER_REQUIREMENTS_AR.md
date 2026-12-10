# متطلبات مزوّد الإعلانات — الحالة بعد التحقق من الإصدارات

تحقُّق الإصدارات المثبَّتة: `@capacitor-community/admob@8.5.1` مع
`@capacitor/core@8.6.3` (Android/iOS). المرجع: `docs/native-ads.md` في الوسم
`v8.5.1` ووثيقة Ad Manager «Set up & traffic rewarded ads for web».

## ما هو منفَّذ فعلاً في الكود

- **Native Feed (Android/iOS)**: `NativeAdFeed` عبر `nativeFeed.ts` و
  `NativeAdFrame.tsx` داخل `AdFrame` لموضع `home_feed`. قالب Medium (يدعم
  الفيديو)، مفتاح شريحة ثابت، `attach`، حدث `adPaid` للرصد، `pause/resume`
  للأغلفة، و`destroy` مرة واحدة (detach + إزالة المستمع + destroy).
- **إعلان مكافأة الويب**: `requestRewardedSlot` عبر GPT:
  `defineOutOfPageSlot(path, OutOfPageFormat.REWARDED)` ثم `rewardedSlotReady`
  → `makeRewardedVisible()`، و`rewardedSlotGranted`، و`rewardedSlotClosed`، مع
  مهلة وإلغاء وتنظيف slot. `showWebRewarded` يمرّ بمسار جلسة الخادم ولا يمنح
  أي عملة من العميل (SSV على الخادم وحده).
- **Web GAM (Feed/Reels/Stories)**: تحميل GPT بمهلة 8s، إلغاء فوري، دورة slot،
  وأحجام الموضع (القصص 9:16).
- **الاحتساب**: حجز ← عرض ← تثبيت، مهلة دقيقتين، سقف يومي، و`used_today` =
  المثبت + الساري فقط.

## ما لا يدعمه الإصدار المثبَّت (ولا يُدّعى)

- **Native داخل Reels**: `NativeAdFeed` لتدفق التمرير، وليس عارض pager بملء
  الشاشة؛ والتمرير الافتراضي (virtual scroll) غير مدعوم في 8.5.1. لذلك
  `nativePlacementSupported('reels') === false`، ويعيد `unsupported` بدل إدعاء
  دعم قد يوقف الفيديو أو يغيّر ترتيب المقاطع.
- **Interstitial ويب**: غير متوفر على الويب (الأصلي فقط).

## القيم الخارجية المطلوبة (لا تُخترع)

| القيمة | المتغير | من أين | لماذا |
| --- | --- | --- | --- |
| Network Code | `VITE_ADS_WEB_NETWORK_CODE` | Ad Manager → Admin → Network settings | مسار الوحدة `/net/<code>/<unit>` |
| وحدة تدفق ويب | `VITE_ADS_WEB_UNIT_HOME_FEED` | Ad Manager → Inventory → Ad units | Feed |
| وحدة ريلز ويب | `VITE_ADS_WEB_UNIT_REELS` | Ad Manager → Inventory → Ad units | Reels |
| وحدة قصص ويب | `VITE_ADS_WEB_UNIT_STORIES` | Ad Manager → Inventory → Ad units (كرييتيف عمودي 9:16) | Stories |
| وحدة مكافأة ويب | `VITE_ADS_WEB_UNIT_REWARDED` | Ad Manager → Inventory → Ad units (Rewarded مع SSV URL) | Web rewarded |
| وحدة تدفق أصلية | `VITE_ADS_NATIVE_UNIT_HOME_FEED` | AdMob → Ad units (Native، Medium) | Native Feed |
| وحدة قصص أصلية | `VITE_ADS_NATIVE_UNIT_STORIES` | AdMob → Ad units (Interstitial) | Stories |

بدون القيم: الويب `no_provider` بلا GPT ولا slot، والأصلي `no_provider`، ولا
يظهر إعلان وهمي في أي حالة.

## يحتاج موافقة منفصلة (نطاق المكافأة/SSV)

ربط `showWebRewarded` بواجهة «اكسب مجاناً» (إنشاء جلسة الخادم، وانتظار SSV،
ومنح العملات) يمسّ مسار المكافأة والمحفظة الحالي: توقفتُ عند طبقة الإعلان
والنتائج، ولم أغيّر `adRewards.ts` ولا SSV ولا المحفظة.
