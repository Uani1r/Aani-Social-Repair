# إشعارات آني: الشعار، الصياغة، مسار العرض، ومنع التكرار

وصف **الحالة الحالية** للفرع `fix/aani-notification-branding-dedup`: ما نُفِّذ،
وما تُثبته الاختبارات، وما لم يُختبر، وما ينتظر قراراً. لا يسرد تاريخ المراجعات.

---

## 1. الشعار — مصدر واحد وملفات PNG مولّدة

المصدر الوحيد `public/branding/aani-logo.svg` (SVG المعتمد حرفياً بمربع 512×512،
لونان فقط: `#000000` و`#FFFFFF`): مربع أسود، خط أبيض بلا تعبئة
`M 196 336 L 196 210 A 60 60 0 0 1 316 210 L 316 306 A 30 30 0 0 1 256 306 L 256 272`
بسماكة 32 وطرفين دائريين، مستطيل قصّ أسود `x=240 y=256` عرض 32 وارتفاع 22
(يقصّ الطرف العلوي للعمود الأوسط السفلي عند y=278)، وقبعة بيضاء
`M 240 248 L 240 214 A 16 16 0 0 1 272 214 L 272 248 Z`.

المشتقات المتجهية: `icons/icon.svg` و`favicon.svg` (نسخة مطابقة حرفياً)،
`icons/icon-maskable.svg` (المسارات نفسها داخل `translate(51.2 51.2) scale(0.8)`)،
و`icons/aani-notification.svg` (الخط الأبيض وساق القبعة وحدهما بلا `<rect>`،
والقصّ الأسود فراغ شفاف: الساق تنتهي بقطع مسطح عند y=278).

### ملفات PNG

| الملف | المصدر | المقاس | المحتوى |
|---|---|---|---|
| `icons/apple-touch-icon-180.png` | `aani-logo.svg` | 180×180 | خلفية سوداء + شعار أبيض |
| `icons/icon-192.png` | `aani-logo.svg` | 192×192 | خلفية سوداء + شعار أبيض |
| `icons/icon-512.png` | `aani-logo.svg` | 512×512 | خلفية سوداء + شعار أبيض |
| `icons/icon-512-maskable.png` | `aani-logo.svg` | 512×512 | خلفية سوداء، الرمز داخل المنطقة الآمنة 80% |
| `icons/aani-notification.png` | `icons/aani-notification.svg` | 192×192 | شعار أبيض على خلفية **شفافة** |

### المولّد — rsvg-convert ثم Pillow

`scripts/branding/render-aani-branding.py` (يستدعيه `render-aani-icons.sh`):

- التحويل SVG → PNG بمحوّل حقيقي `rsvg-convert` (librsvg)، وPillow يعالج صور
  PNG الناتجة فقط (لا يفتح SVG).
- يفشل بوضوح إذا غاب المصدر أو `rsvg-convert` أو Pillow، أو فشل أي تحويل،
  أو غاب أي ملف ناتج، أو لم يُطابق أي ناتج شرطَ التحقق (الأبعاد والبكسلات
  لكل ملف على حدة — لا يكفي نجاح ملف واحد).
- Splash (Android وiOS): Canvas أسود بالمقاس المطلوب والرمز في المركز مصغّراً
  داخل 45% من الضلع الأصغر — بلا تمديد أفقي ولا عمودي (النسبة محفوظة).
- يكتب كذلك موارد Android المتجهية (`drawable/ic_launcher_foreground.xml`
  و`drawable/ic_stat_aani.xml` و`values/ic_launcher_background.xml`
  و`mipmap-anydpi-v26/*.xml`) وهندسة الواجهة `src/components/aaniBrandGeometry.ts`،
  ويحذف ملفات الشعار القديمة غير المستخدمة.
- `.github/workflows/aani-branding-assets.yml` يشغّل المولّد ويلتزم الناتج في
  الفرع `branding/aani-logo-unification`؛ ومسارات APK وCI تشغّله قبل البناء.

### أيقونات التطبيق الأصلية (Android وiOS)

| الأصل | المصدر | المحتوى |
|---|---|---|
| `android/.../mipmap-{mdpi..xxxhdpi}/ic_launcher.png` | `aani-logo.svg` | خلفية سوداء `#000000` + رمز أبيض |
| `android/.../mipmap-{mdpi..xxxhdpi}/ic_launcher_round.png` | `aani-logo.svg` | الدائرة كما هي (يقصّها المشغّل) |
| `android/.../drawable/ic_launcher_foreground.xml` | `aani-logo.svg` | Vector للرمز وحده داخل المنطقة الآمنة، بلا خلفية |
| `android/.../values/ic_launcher_background.xml` | — | `#000000` |
| `android/.../drawable/ic_stat_aani.xml` | `aani-logo.svg` | أيقونة إشعارات بيضاء بخلفية شفافة والقصّ محفوظ |
| `ios/.../AppIcon.appiconset/AppIcon-512@2x.png` | `aani-logo.svg` | 1024×1024، خلفية سوداء صلبة (بلا alpha) |
| `android/.../drawable*/splash.png` و`ios/.../Splash.imageset/*` | `aani-logo.svg` | Splash أسود والرمز في المركز بلا تمديد |

- `mipmap-anydpi-v26/ic_launcher.xml` و`ic_launcher_round.xml` يستدعيان
  `@color/ic_launcher_background` و`@drawable/ic_launcher_foreground` (المورد
  الموجود فعلاً `drawable/ic_launcher_foreground.xml`)؛ لا مرجع `@mipmap/ic_launcher_foreground`.
- `AndroidManifest.xml` يشير إلى `@mipmap/ic_launcher` و`@mipmap/ic_launcher_round`،
  ويعلن `com.google.firebase.messaging.default_notification_icon` = `@drawable/ic_stat_aani`.
- حُذفت الملفات القديمة غير المستخدمة: `mipmap-*/ic_launcher_foreground.png`،
  `drawable-v24/ic_launcher_foreground.xml`، و`drawable/ic_launcher_background.xml`.
- الشعار في الواجهة: `src/components/AaniBrandLogo.tsx` يرسم من
  `src/components/aaniBrandGeometry.ts` (مولَّد من المصدر)، ويستعمله `UnifiedTopBar`
  (الهيدر ومؤشر التحديث) وشاشات التحميل والخطأ في `App.tsx` وبطاقة «حول» في
  `ProfilePage`. لا مسارات قديمة مكتوبة يدوياً في أي مكوّن.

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

## 3. مسار عرض واحد — والإشعارات داخل التطبيق بلا بطاقة

| الحالة | من يعرض | ملاحظة |
|---|---|---|
| الصفحة **ظاهرة** | مسار Push الداخلي السابق بلا بطاقة منبثقة | Realtime في Shell يحدّث العدّادات فقط |
| التطبيق في الخلفية أو مغلق | عامل الخدمة (`firebase-messaging-sw.js`) | إشعار النظام الوحيد |

- **أُزيلت بطاقة الإشعار الداخلية نهائياً**: حُذف `NotificationBanner.tsx` و
  `src/lib/notificationBanner.ts`، وأُزيل تركيبها من `App.tsx` ومن `Shell.tsx`
  (`showRealtimeToast`). لا يوجد أي مسار عرض منبثق داخل التطبيق.
- اشتراك Realtime في `Shell.tsx` باقٍ كما هو: يستقبل `INSERT`/`UPDATE` من
  `notifications`، ويحدّث العدّادات (`refreshUnreadCount` / `setUnreadCount`)،
  ويشغّل `playMessageChime`، دون عرض بطاقة.
- **Push الخارجي كما هو**: `public/firebase-messaging-sw.js` و`pushForeground.ts`
  و`pushNotifications.ts` و`pushNative.ts` و`capacitorPushBridge.ts` و
  `push-outbox` لم تتغير.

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

## 4. البطاقة داخل التطبيق (أُزيلت)

أُزيلت البطاقة الداخلية نهائياً في هذا الفرع: حُذفت `src/lib/notificationBanner.ts`
و`components/NotificationBanner.tsx`، وأُزيل `showRealtimeToast` من `Shell.tsx`،
ولم يعد `App.tsx` يركّب `<NotificationBanner />`. ما بقي من هذا القسم مرجع
تاريخي للأفعال والوجهات التي كانت تستخدمها البطاقة، و`notificationCopy` و
`notificationTargets` ما زالا مستخدمين في مسار Push وواجهة الإشعارات.

- التجميع كان بـ**`actorId`** وحده: حسابان بنفس الاسم لا يُدمجان.
- **حدث بلا `actor_id`**: بلا استعلام ملف، وبطاقة باسم `آني` الاحتياطي.
- الشكل السابق: خلفية شبه شفافة، `backdrop-filter`، زوايا 21px، وحركة تُلغى مع
  `prefers-reduced-motion`. أُزيلت قواعد `aani-banner` من `src/index.css`.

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

- `src/lib/pwaInstall.test.ts`: يقرأ المصدر الرسمي الفعلي
  `public/branding/aani-logo.svg` (512×512، `#000000` و`#FFFFFF`، مسار الخط
  والقبعة ومستطيل القطع) ويشتق منه التوقعات — لا ثوابت شعار يدوية. وملفات PNG
  تُقرأ فعلياً — التوقيع، أبعاد IHDR، فكّ `IDAT` وإزالة الفلاتر — فيُثبت:
  خلفية سوداء معتمة وشعار أبيض في أيقونات التطبيق وmipmap، الحافة سوداء في
  النسخة maskable (المنطقة الآمنة)، أيقونة الإشعار بقناة alpha وخلفية شفافة
  تماماً بلا خلفية مصمتة (قلب المصدر: فراغ القطع شفاف)، وSplash أندرويد وiOS
  بخلفية سوداء والرمز في المركز بنسبته بلا تمديد؛ وAdaptive Icon يستدعي
  `@drawable/ic_launcher_foreground` الموجود فعلاً (لا `@mipmap`)، وأيقونة
  الإشعارات في Manifest تشير إلى `@drawable/ic_stat_aani` الموجود، ولا ملفات
  `mipmap-*/ic_launcher_foreground.png` قديمة، والواجهة `AaniBrandLogo` ترسم
  من `aaniBrandGeometry.ts` المولَّد بلا مسارات قديمة. وعامل الخدمة يستخدم PNG
  لا SVG.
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
- `notificationDedupe` و`notificationCopy` و`notificationTargets` و`diagnostics`:
  كما في الأقسام أعلاه. ولا اختبار لـ`notificationBanner` بعد حذف الوحدة.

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
