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
| وحدة مكافأة ويب (عميل) | `VITE_ADS_WEB_UNIT_REWARDED` | Ad Manager → Inventory → Ad units (Rewarded مع SSV URL) | Web rewarded |
| وحدة مكافأة ويب (خادم) | `AD_REWARD_AD_UNIT_ID_WEB` | Ad Manager → Inventory → Ad units (نفس وحدة GAM أعلاه) | تُثبت في الجلسة الموقّعة ويُتحقق منها في SSV؛ غيابها = لا جلسة ويب ولا منح |
| مفتاح المكافأة | `VITE_AD_REWARDS_ENABLED` + `AD_REWARD_SERVER_ENABLED` | إعداد النشر | المفتاح مغلق افتراضياً؛ بلا تفعيل لا عرض ولا منح |
| وحدة تدفق أصلية | `VITE_ADS_NATIVE_UNIT_HOME_FEED` | AdMob → Ad units (Native، Medium) | Native Feed |
| وحدة قصص أصلية | `VITE_ADS_NATIVE_UNIT_STORIES` | AdMob → Ad units (Interstitial) | Stories |

بدون القيم: الويب `no_provider` بلا GPT ولا slot، والأصلي `no_provider`، ولا
يظهر إعلان وهمي في أي حالة.

## ما لم يُطبَّق على أي بيئة (مصدر فقط)

- هجرة `20280112000000_aani_ad_reward_web_platform.sql` تسمح بمنصة `web` في
  `aani_ad_reward_sessions` وتعيد تعريف `aani_ad_reward_create_session` بنفس
  الجسم: **لم تُطبَّق على الإنتاج من هذه المهمة**، وبلا تطبيقها ترفض القاعدة
  جلسة الويب فيبقى إعلان مكافأة الويب بلا منح.
- قواعد المحفظة وقيمة المكافأة (5 إلى `free_balance`) وسياسة منحها لم تتغيّر.
- سلوك AdMob الأصلي على Android وiOS لم يتغيّر: نفس `earnAdReward` ونفس SSV.
