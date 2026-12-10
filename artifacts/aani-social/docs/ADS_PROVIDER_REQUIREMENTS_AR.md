# متطلبات مزوّد الإعلانات — حالة النواقص الستة

مرجع للتكامل الحالي في `src/lib/ads`. لا يحتوي أي سر ولا معرّف إعلاني.

## ما هو منفَّذ فعلاً في الكود

- **Web GPT (`providerWeb.ts`)**: تحميل واحد للمكتبة بمهلة 8 ثوانٍ مستقلة عن مهلة
  الوحدة، إلغاء فوري أثناء التحميل، دورة حياة slot (إنشاء/تدمير/إزالة مستمع)،
  منع الطلبات المكررة، ونتائج `no_provider`/`no_inventory`/`error`/`cancelled`.
- **أحجام المواضع (`formats.ts`)**: القصص عمودية (360×640 و320×480 = 9:16 و2:3)،
  والتدفق والريلز `fluid` بلا نسبة مفروضة. لا يُمدَّد بانر أفقي ولا يُقصّ ليبدو
  عمودياً؛ وغياب كرييتيف عمودي = `no_inventory` بلا ادعاء 9:16.
- **Native القصص (`providerNative.ts`)**: Interstitial ملء الشاشة عبر AdMob، مع
  الموافقة قبل الطلب وبوابة إلغاء قبل بدء العرض.
- **الاحتساب (`20280109000000`/`20280110000000`)**: حجز ← عرض ← تثبيت، مهلة
  دقيقتين، سقف يومي، `used_today` = المثبت + الساري فقط، وSSV خادمي للمكافأة.

## القيم الخارجية المطلوبة (لا تُخترع)

| القيمة | المتغير | من أين تُستخرج | لماذا |
| --- | --- | --- | --- |
| Network Code | `VITE_ADS_WEB_NETWORK_CODE` | Ad Manager → Admin → Network settings | مسار الوحدة `/net/<code>/<unit>` |
| وحدة تدفق ويب | `VITE_ADS_WEB_UNIT_HOME_FEED` | Ad Manager → Inventory → Ad units | موضع Feed |
| وحدة ريلز ويب | `VITE_ADS_WEB_UNIT_REELS` | Ad Manager → Inventory → Ad units | موضع Reels |
| وحدة قصص ويب | `VITE_ADS_WEB_UNIT_STORIES` | Ad Manager → Inventory → Ad units (كرييتيف عمودي 9:16) | موضع Stories |
| وحدة قصص أصلية | `VITE_ADS_NATIVE_UNIT_STORIES` | AdMob → Apps → Ad units (Interstitial) | إعلان القصص على Android/iOS |
| وحدة تدفق أصلية | `VITE_ADS_NATIVE_UNIT_HOME_FEED` | AdMob → Ad units (Native) | Feed أصلي |
| وحدة ريلز أصلية | `VITE_ADS_NATIVE_UNIT_REELS` | AdMob → Ad units (Native) | Reels أصلي |

بدون القيم: الويب `no_provider` (لا GPT ولا slot)، والأصلي `no_provider` أو
`unsupported`، ولا يظهر إعلان وهمي في أي حالة.

## النواقص الستة — الحالة

1. **Web + Google Ad Manager**: التكامل منفَّذ (تحميل/إلغاء/slots/أحجام)؛ ينتظر
   Network Code ومسارات الوحدات أعلاه فقط.
2. **Native Feed (Android/iOS)**: **متوقف بمحدد مزوّد**: حزمة
   `@capacitor-community/admob` المثبَّتة لا توفّر Native Advanced. يحتاج إضافة
   Capacitor أصلية (Android `NativeAdView`، iOS `GADNativeAdView`) + وحدات Native.
   الكود يعيد `unsupported` صراحةً ولا يدّعي إعلاناً.
3. **Native Reels (Android/iOS)**: **متوقف** للسبب نفسه (إعلان Native داخل التدفق).
4. **Stories عمودية حقيقية**: الطلب صار عمودياً 9:16/2:3 بدل `[[320,100],'fluid']`؛
   الظهور الفعلي يعتمد على كرييتيف عمودي في GAM؛ بلا مخزون عمودي = لا إعلان.
5. **المواضع الثلاثة على المنصتين**: القصص تعمل أصلياً وويب؛ Feed/Reels ويب يعملان
   بالقيم أعلاه؛ Feed/Reels أصلياً متوقفان (البندان 2 و3).
6. **Web Rewarded + SSV**: **متوقف بمحدد مزوّد**: Google لا يوفّر صيغة Rewarded على
   الويب. المكافأة تبقى في التطبيقات عبر SSV الخادمي وحده، ولا منح من المتصفح.
