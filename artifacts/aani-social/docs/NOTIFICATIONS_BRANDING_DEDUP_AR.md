# إشعارات آني: الشعار، الصياغة، مسار العرض، ومنع التكرار

وصف **الحالة الحالية** للفرع `fix/aani-notification-branding-dedup`: ما نُفِّذ،
وما تُثبته الاختبارات، وما لم يُختبر، وما ينتظر قراراً. لا يسرد تاريخ المراجعات.

---

## 1. الشعار — مصدر واحد وملفات PNG مولّدة

المصدر الوحيد `public/branding/aani-logo.svg` (SVG المعتمد حرفياً، لونان:
`#000000` و`#FFFFFF`). المشتقات المتجهية: `icons/icon.svg` و`favicon.svg`
(نسخة مطابقة)، `icons/icon-maskable.svg` (المسارات نفسها داخل
`translate(100 100) scale(0.8)`)، و`icons/aani-notification.svg` (المساران
الأبيضان وحدهما بلا `<rect>`).

### ملفات PNG

| الملف | المصدر | المقاس | المحتوى |
|---|---|---|---|
| `icons/apple-touch-icon-180.png` | `aani-logo.svg` | 180×180 | خلفية سوداء + شعار أبيض |
| `icons/icon-192.png` | `aani-logo.svg` | 192×192 | خلفية سوداء + شعار أبيض |
| `icons/icon-512.png` | `aani-logo.svg` | 512×512 | خلفية سوداء + شعار أبيض |
| `icons/icon-512-maskable.png` | `icons/icon-maskable.svg` | 512×512 | خلفية تملأ الإطار، الشعار داخل المنطقة الآمنة |
| `icons/aani-notification.png` | `icons/aani-notification.svg` | 192×192 | شعار أبيض على خلفية **شفافة** |

الملفات الخمسة **استُبدلت بالتصميم القديم**: مولّدة من ملفات SVG المعتمدة
بمحوّل SVG→PNG حقيقي (خارج بيئة العمل: `scripts/branding/render-aani-icons.sh`
أو أي محوّل librsvg). الشعار نفسه لم يتغير، ولا لونه.

- `manifest.webmanifest` يعلن 192 و512 و512 maskable (PNG) ونسختَي SVG، و
  `index.html` يربط `apple-touch-icon` بـ`/icons/apple-touch-icon-180.png`.
- عامل الخدمة يستخدم `icons/aani-notification.png` أيقونةَ الإشعار، ولا `badge`.

### أيقونات التطبيق الأصلية (Android وiOS)

تُشتق كل أصول أيقونات التطبيق من المصدر الرسمي نفسه عبر
`scripts/branding/render-aani-branding.py` (Pillow):

| الأصل | المصدر | المحتوى |
|---|---|---|
| `android/.../mipmap-{mdpi..xxxhdpi}/ic_launcher.png` | `aani-logo.svg` | خلفية سوداء `#000000` + شعار أبيض |
| `android/.../mipmap-{mdpi..xxxhdpi}/ic_launcher_round.png` | `aani-logo.svg` | الدائرة كما هي (يقصّها المشغّل) |
| `android/.../drawable-v24/ic_launcher_foreground.xml` | `aani-logo.svg` | Vector بالمسارين الرسميين، بلا خلفية |
| `android/.../values/ic_launcher_background.xml` | — | `#000000` (لا `#FFFFFF`) |
| `android/.../drawable/ic_stat_aani.xml` | `aani-logo.svg` | أيقونة إشعارات بيضاء بخلفية شفافة |
| `ios/.../AppIcon.appiconset/AppIcon-512@2x.png` | `aani-logo.svg` | 1024×1024، خلفية سوداء معتمة (بلا شفافية) |
| `android/.../drawable*/splash.png` و`ios/.../Splash.imageset/*` | `aani-logo.svg` | Splash من الشعار الرسمي |

- `AndroidManifest.xml` يشير إلى `@mipmap/ic_launcher` و`@mipmap/ic_launcher_round`،
  ويعلن `com.google.firebase.messaging.default_notification_icon` = `@drawable/ic_stat_aani`.
- `AppIcon.appiconset/Contents.json` يشير إلى `AppIcon-512@2x.png` (1024×1024).
- الشعار في الواجهة: `src/components/AaniBrandLogo.tsx` هو الرسم الوحيد المعتمد
  (نفس مسارَي المصدر)، ويستعمله `UnifiedTopBar` (الهيدر ومؤشر التحديث) وشاشات
  التحميل والخطأ في `App.tsx`، وبطاقة «حول» في الإعدادات.

---

## 2. صياغة Push — قاعدة واحدة

العنوان **اسم صاحب الحدث** (وبلا اسم: `آني`)، والنص **وصف الفعل مباشرة**.

| الحدث | النص |
|---|---|
| رسالة | أرسل إليك رسالة |
| مكالمة | اتصل بك |
| إعجاب (`like`, `post_like`) | أعجب بمنشورك |
| إعجاب بتعليق (`like` + `comment_id`) | أعجب بتعليقك |
| إعجاب بقصة (`story_like`) | أعجب بقصتك |
| تعليق | علّق على منشورك |
| رد | رد على تعليقك |
| إشارة | أشار إليك |
| إعادة نشر | أعاد نشر منشورك |
| متابعة (`follow`, `new_follower`, `followed`, `started_following`) | بدأ بمتابعتك |
| طلب متابعة | أرسل إليك طلب متابعة |
| قبول متابعة | وافق على طلب متابعتك |
| رد على قصة | رد على قصتك |
| إشارة في قصة | أشار إليك في قصته |
| مشاهدة قصة | شاهد قصتك |
| نوع غير معروف | نشاط جديد على حسابك |

- لا «لديك … جديدة»، ولا اسم التطبيق داخل العنوان أو النص من طرفنا، ولا عدّاد،
  ولا `badge`، ولا UUID بدل الاسم.
- **لا مقتطف تعليق ولا نص رسالة**: العامل لا يقرأ محتوى الرسالة أو التعليق.
- حد iOS: العنصر الظاهر اسم المرسل كما هو؛ النظام قد يضيف اسم التطبيق في مكانه.

### إعجاب التعليق

حدث مستقل في `notifications` (`like` + `comment_id`، نصّه «أعجب بتعليقك»).
ترحيل **غير مطبَّق** `20270316000000_push_outbox_comment_like.sql` يمرّر
`comment_id` في حمولة Outbox، فيصوغ العامل «أعجب بتعليقك» ويمرّره في
`data.comment_id` (والوجهة `/post/<post>` كما هي). قبل تطبيقه يبقى نص Push
«أعجب بمنشورك» لهذا الحدث، والبطاقة «أعجب بتعليقك».

---

## 3. مسار عرض واحد — والبطاقة الداخلية أثناء فتح التطبيق

| الحالة | من يعرض | ملاحظة |
|---|---|---|
| الصفحة **ظاهرة** | **البطاقة الداخلية وحدها** (Realtime في Shell) | لا إشعار نظام من مسار `onMessage` |
| التطبيق في الخلفية أو مغلق | عامل الخدمة (`firebase-messaging-sw.js`) | إشعار النظام الوحيد |

- `src/lib/pushForeground.ts` لا يعرض شيئاً: يقرأ حالة الصفحة ويعيد
  `in-app` (ظاهرة)، أو `skipped-hidden` (مخفية)، أو `skipped-permission`
  (بلا إذن). **لا `registration.showNotification` في هذا المسار**، ولا حجز في
  مخزن منع التكرار (حجز بلا تأكيد كان يحجب عرض عامل الخدمة لاحقاً).
- `pushNotifications.ts` يربط `onMessage` بلا دالة عرض؛ لا انتظار لعامل خدمة
  ولا نداء عرض من الصفحة.
- الحمولة لـWeb Push **data-only** (بلا `notification` علوي)، فالعامل هو
  المسار الوحيد للعرض في الخلفية؛ والتسجيلات الأصلية (`apns`/`pushkit` أو
  `metadata.surface = 'native'`) تحتفظ بحمولة `notification` لأن نظامها يعرضها.
- `notificationclick` مسجَّل في أول ملف العامل قبل `importScripts`، فلا تستبدله
  مكتبة Firebase.
- صورة صاحب الحدث: `trustedAvatarUrl` يقبل `https` فقط، بلا بيانات دخول، وعلى
  نطاق من `avatarHosts` (R2/`SUPABASE_URL`/`PUSH_AVATAR_HOSTS`)، وإلا يُهمل
  `data.actor_avatar` ويُعرض الحرف الأول.

---

## 4. البطاقة داخل التطبيق

`src/lib/notificationBanner.ts` (منطق + مخزن) و`components/NotificationBanner.tsx`
(واجهة) مثبتة في `App.tsx`، ومصدر الحدث اشتراك Realtime نفسه في `Shell.tsx`.

- التجميع بـ**`actorId`** وحده: حسابان بنفس الاسم لا يُدمجان، وأحداث بلا معرّف
  فاعل بطاقات مستقلة.
- **حدث بلا `actor_id`**: لا استعلام ملف، وبطاقة باسم `آني` الاحتياطي وبلا صورة.
- **تبديل الحساب/الخروج**: `resetNotificationBanners()` عند تغيّر `user.id`،
  فتُمسح البطاقات والمؤقتات ومؤشرات الضغط.
- الشكل: خلفية شبه شفافة، `backdrop-filter: blur(15px)`، حد `0.10`، زوايا 21px،
  Alexandria، حرف أول (لا صورة)، شارة عدّاد، «الآن»، والحركة تُلغى مع
  `prefers-reduced-motion`. صورة الفاعل في البطاقة **غير منفَّذة**: Shell لا
  يمرّر `actorAvatar` ولا استعلام العميل يقرأ `avatar_url`، ولم تُوسَّع RLS.

### وجهات النقر (18 نوعاً)

دالة نقية واحدة `src/lib/notificationTargets.ts`، بنفس مسارات Push:

| الحدث | الوجهة |
|---|---|
| `message`, `new_message`, `call`, `incoming_call` | `/messages/<actor>` |
| `follow`, `new_follower`, `followed`, `started_following`, `follow_accepted` | `/profile/<actor>` |
| `follow_request` | قائمة طلبات المتابعة |
| `story_like`, `story_reply`, `story_view` (و`like`/`reply` بـ`content_kind=story`) | قصة **صاحب الإشعار** |
| `story_mention` (و`mention` بـ`content_kind=story`) | قصة **من أشار** |
| تعليق/رد/إعجاب بتعليق (`comment_id`) | المنشور وتعليقه |
| `like`, `post_like`, `repost`, `mention` داخل منشور | المنشور |
| بلا معرّفات كافية | لا وجهة (نوع قصة ناقص لا يُفتح منشوراً) |

---

## 5. منع التكرار

- **مفتاح الحدث**: `event_id` من العامل، ثم معرّفات الحدث نفسها، والوسم
  `aani-<event_id>`؛ النوع وحده ليس مفتاحاً.
- **حجز ثنائي المرحلة** في `aani-notifications` / `shown` (مفتاح `key`):
  `claim` قبل العرض، `confirm` بعد نجاح `showNotification` فقط، `release` عند
  الفشل. الحجز المهجور يعود بعد 30 ثانية، والبصمة المؤكدة تبقى 7 أيام، والتقليم
  يحتفظ بأحدث 500 حسب الوقت.
- **ملكية المحاولة**: `confirm`/`release` لا يعملان إلا لمالك الحجز، فمحاولة
  قديمة لا تؤكد أو تحرّر حجزاً أحدث.
- **نتيجة الحجز صريحة**: رفض الحجز يعيد `null`؛ و`aaniDedupeRun` يميّز «نتيجة
  `null`» عن «لا نتيجة» (`hasStoredResult`) ويحسم عند `transaction.oncomplete`
  فقط، فلا عرض قبل كتابة الحجز.
- **فشل العرض يحرّر فوراً**: يُحرَّر الحجز الدائم **و**وسم الذاكرة (بالملكية
  والوقت)، ويُعاد الحدث في التسليم التالي بدل احتجازه دقيقة.
- **حدّ معلن**: المنع محلي في مخزن المتصفح. Outbox يرسل إلى **كل** تسجيل جهاز
  نشط، فلا يضمن منع التكرار المحلي إشعاراً واحداً إجمالاً عبر متصفحين أو
  تثبيتين. لم تُحذف أي تسجيلات ولم تُغيَّر سياسة تعدد الأجهزة.

---

## 6. مسار الإرسال الوحيد — وتقاعد Webhook القديم

المسار المعتمد: `notification_outbox` ← عامل `push-outbox`
(`supabase/functions/push-outbox` + `_shared/pushOutbox.ts`).

المسارات القديمة التي كانت ترسل FCM من الخادم **متقاعدة**:

- `artifacts/api-server/src/routes/pushNotifications.ts`: كل مسار قديم وكل طريقة
  (`/api/send-push-notification`, `/api/push-webhook`, `/api/webhook`,
  `/api/webhook/push`, `/api/push-notification`, `/api/notifications/webhook`,
  و`/webhook`, `/webhook/push`, `/push-webhook`, `/push-notification`,
  `/notifications/webhook`, وPOST على `/`) تردّ **410** مع رمز
  `PUSH_ENDPOINT_RETIRED`.
- `artifacts/api-server/src/app.ts` يسجّل المعالج المتقاعد نفسه، و`index.ts` يطبع
  المسارات كـ«RETIRED» لا كـWebhook نشط.
- حُذف `src/lib/fcm.ts` و`src/lib/notificationContent.ts` من الخادم: لا مرسل FCM
  ولا محتوى Push قديم في مسار الخادم.
- `supabase/functions/send-push-notification/index.ts` صارت **متقاعدة**: تردّ
  410 دائماً بلا قراءة جسم ولا أسرار ولا نداء FCM، إن أُعيد نشرها بالخطأ. وهي
  غير منشورة في الإنتاج، ولم يُنشر شيء في هذا الفرع.

---

## 7. قاعدة البيانات

- لا ترحيل مطبَّق في هذا الفرع.
- ترحيل واحد مضاف وغير مطبَّق:
  `20270316000000_push_outbox_comment_like.sql` (`comment_id` في حمولة Outbox).
- لا تغيير على RLS أو الأسرار أو إعدادات الإنتاج.

---

## 8. ما تُثبته الاختبارات

- `src/lib/pwaInstall.test.ts`: ملفات PNG الخمسة تُقرأ فعلياً — التوقيع، أبعاد
  IHDR، فكّ `IDAT` وإزالة الفلاتر — فيُثبت: خلفية سوداء معتمة وشعار أبيض في
  أيقونات التطبيق، الحافة سوداء في النسخة maskable (المنطقة الآمنة)، وأيقونة
  الإشعار بقناة alpha وخلفية شفافة تماماً وبلا خلفية مصمتة؛ وعامل الخدمة
  يستخدم PNG لا SVG. ومصدر الشعار المتجهي ما زال من ملف واحد بلونين.
- `src/lib/pushForeground.test.ts`: الصفحة الظاهرة ⇒ `in-app` بلا أي نداء
  `showNotification` (فخ يُفشل الاختبار)، الصفحة المخفية ⇒ `skipped-hidden`،
  بلا إذن ⇒ `skipped-permission`، وفحص المصدر: لا `showNotification` ولا
  `serviceWorker.ready` في مسار الصفحة؛ وعقد الحمولة (العنوان/النص/الوجهة/البصمة).
- `artifacts/api-server/src/routes/pushNotifications.test.ts`: تطبيق Express
  حقيقي على منفذ عابر — كل مسار قديم بـGET وPOST يردّ 410 و
  `PUSH_ENDPOINT_RETIRED`، POST على `/` também 410، والمصدر بلا
  `sendFcmMessage`/`messages:send`/`lib/fcm`، والإقلاع لا يعلن Webhook نشطاً.
- `supabase/functions/tests/push-outbox.test.ts` (Deno): data-only لـWeb Push
  وبقاء `notification` للتسجيل الأصلي، تصنيف نوع التسجيل، قبول/رفض رابط الصورة،
  إعجاب التعليق، 18 نوعاً بالنص الصحيح، الوجهات، عقد الحجز، ترتيب
  `notificationclick`، وصفر FCM في دالة الإرسال المتقاعدة وفي مسارات الخادم.
- `supabase/functions/tests/push-sw-dedupe.test.ts` (Deno): عامل الخدمة في نطاق
  وهمي مع IndexedDB مزيفة وساعة وهمية — الوعد لا يُحسم قبل `oncomplete`،
  وسياق عامل ثانٍ بقاعدة البيانات نفسها لا يعرض الحدث المعروض، وفشل المعاملة لا
  يسجّل بصمة، وفشل العرض يحرّر الحجز، ومحاولة قديمة لا تكتب فوق أحدث.
- `notificationDedupe` و`notificationBanner` و`notificationCopy` و
  `notificationTargets` و`diagnostics`: كما في الأقسام أعلاه.

---

## 9. ما لم يُختبر على جهاز فعلي

- ظهور Push فعلياً على iPhone/Android: الشكل والنص والصورة، وسلوك عامل الخدمة
  بعد إعادة تشغيله، ومنع العرض الثاني على جهاز حقيقي.
- أن النظام لا يعرض شيئاً من حمولة data-only أثناء فتح التطبيق (الاختبار يثبت
  غياب النداء من الصفحة وغياب `notification` من الحمولة فقط).
- شكل البطاقة على شاشة صغيرة، وفي الوضع الداكن، وعلى Safari/iOS مع اختلاف دعم
  `backdrop-filter`.
- أيقونات التثبيت على شاشة iPhone الرئيسية (الملفات الجديدة موجودة ومفحوصة
  بكسلياً، لكن عرض iOS لها يحتاج جهازاً) وأيقونات Capacitor (لم تُولَّد).

---

## 10. قرارات مطلوبة (ليست تنفيذاً هنا)

1. تطبيق `20270316000000_push_outbox_comment_like.sql` لتوحيد نص إعجاب التعليق.
2. توليد أيقونات Capacitor من المصدر نفسه إذا كانت التطبيقات الأصلية ضمن نطاق
   الإصدار.
3. صورة الفاعل داخل البطاقة: تحتاج تمريرها من Shell وقراءة `avatar_url` في
   استعلام العميل (لا توسيع RLS).
4. سياسة جهاز واحد للإشعار عبر عدة تسجيلات: قرار مستقل، ولا يُنفَّذ بحذف تسجيلات.
5. تأكيد عدم وجود أي Webhook قديم مفعّل في إعدادات Supabase الإنتاجية: المسارات
   الآن تردّ 410، لكن إزالة الإعداد نفسه إجراء إنتاجي يحتاج صاحب المشروع.
