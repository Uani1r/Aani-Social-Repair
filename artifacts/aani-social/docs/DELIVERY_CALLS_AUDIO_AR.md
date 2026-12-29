# إثبات تسليم الرسائل + جلسات المكالمات الأصلية + مسار الصوت

الفرع: `fix/delivery-calls-audio` — نقطة البداية: `927bf4327465d45513ff786ded39e08d7ba1f4ab`
(دمج PR #339). لا تغيير على `main`، ولا على إعدادات Render، ولا على مشروع Supabase الإنتاجي،
ولا دمج تلقائي. لا يُطبَّق أي ترحيل ولا تُنشر أي Edge Function على الإنتاج دون موافقة.

---

## 1) الرسالة تصبح «مستلمة» عند وصول إشعارها إلى الجهاز

المسار الكامل من عامل الإرسال إلى الجهاز (ويشمل التطبيق المغلق على Android وiOS):

1. **عامل الإرسال** (`supabase/functions/_shared/pushOutbox.ts` + `push-outbox/index.ts`):
   عند إرسال حدث `message` يصدر لكل **(رسالة، جهاز)** رمزاً عشوائياً 256 بت
   (`createDeliveryToken`) ويحفظ **تجزئته SHA-256 فقط** عبر
   `aani_issue_message_delivery_token`، ثم يحمل الرمز الخام في `data.delivery_token`
   (وعلى APNs في المستوى الأعلى أيضاً). فشل الإصدار لا يفشل الإرسال، لكنه يعني أن
   هذا الجهاز لن يستطيع إثبات التسليم. نجاح FCM/APNs وحده لا يسجّل شيئاً.
2. **Web/PWA** (`public/firebase-messaging-sw.js`): بعد **عرض الإشعار فعلاً**
   (`showNotification` نجحت) يؤكد العامل وصوله عبر
   `POST /rest/v1/rpc/aani_confirm_message_delivery` بتجزئة الرمز، بعنوان Supabase
   والمفتاح العام (publishable) الممرَّرين في معاملات رابط العامل
   (`pushNotifications.ts`). بلا React ولا صفحة ولا جلسة مستخدم ولا سر خادم. طابور
   IndexedDB (`aani-delivery`) بإعادة محاولة متباعدة محدودة (8)، ومنع تكرار لكل
   (رسالة، جهاز)، ولا تأكيد لحدث ليس `type=message` ولا بلا رمز.
3. **Android أصلي** (`AaniMessagingService.java` + `AaniCallNotifications.java` +
   `AaniSupabase.java`):
   * حمولة FCM لتطبيق Android الأصلي صارت **data-only عالية الأولوية**
     (`buildFcmMessage` / `isNativeAndroidFcmRegistration`)، فتستيقظ الخدمة الأصلية
     والتطبيق مغلق/في الخلفية (لو بقيت `notification` علوية لعرضها النظام بلا
     استدعاء الخدمة، فلا دليل تسليم ولا شاشة مكالمة).
   * الخدمة ترث خدمة `@capacitor/push-notifications` نفسها (`MessagingService`)
     وتستبدلها على فلتر `MESSAGING_EVENT` عبر `tools:node="remove"` في البيان —
     لا خدمتان متنافستان ولا ازدواج مع إضافات Capacitor.
   * بعد `NotificationManager.notify` الناجح فعلاً يُرسل تأكيد التسليم بتجزئة
     الرمز إلى `aani_confirm_message_delivery` بلا جلسة مستخدم؛ الفشل يُحفظ في
     `SharedPreferences` (طابور `delivery_queue`) ويُعاد عند وصول إشعار آخر أو فتح
     التطبيق (`MainActivity`).
4. **iOS أصلي** (`NotificationService` خدمة إشعارات + `NativeSupabase.swift`):
   * رسائل iOS تُرسل عبر APNs المباشر (`apnsPush.ts`) بحمولة `aps.alert` مع
     `mutable-content: 1` وصوت.
   * `NotificationService.swift` (NSE) يستخرج `data.delivery_token` في الإشعار
     (`mutable-content`)، يحسب SHA-256 hex، ويرسل
     `aani_confirm_message_delivery` بالمفتاح العام بلا جلسة، ثم يسلّم الإشعار.
     مهلة داخلية 12 ثانية مع `serviceExtensionTimeWillExpire` احتراماً لحدود النظام.
5. **الخادم** (`supabase/migrations/20280202000001_message_delivery_proof_and_call_sessions.sql`):
   * `message_delivery_receipts`: صف تسليم مستقل لكل (رسالة، جهاز) بفهرس فريد.
   * `delivered_at = coalesce(delivered_at, now())` — لا يُكتب فوق قيمة قائمة.
   * `read_at` لا يُمَس إطلاقاً: القراءة تبقى مرتبطة بفتح المحادثة وحده.
   * المستلم يُقرأ من صف الرسالة نفسه، والرمز نفسه هو الإذن (مقيد برسالة وجهاز
     ومستلم ومدة صلاحية 7 أيام) — فلا يستطيع مستخدم تأكيد رسالة ليست له.
   * `aani_confirm_message_delivery` مفتوحة لـ`anon` عمداً (عامل الخدمة/الامتداد/الخدمة
     الأصلية بلا جلسة)، وصلاحيتها محصورة في الرمز، وتعيد `boolean` فقط.

المزامنة التعويضية للرسائل الفائتة عند العودة/الاتصال كما هي
(`createMessagesDeliveryReceipts.confirmMissed`).

---

## 2) استقبال المكالمات من سجل خادمي موثوق (ويشمل التطبيق المغلق)

### السجل الخادمي (مصدر الحقيقة)
`public.call_sessions`: `call_id, caller_id, recipient_id, mode, status, offer, answer,
caller_name/username/avatar_url, ringing_expires_at, ringing_ack_at, accepted_at,
ended_at, ended_reason`. الحالات: `ringing | accepted | declined | busy | missed | ended`.
الدوال لـ`authenticated` وحدها: `aani_create_call_session` (المتصل)،
`aani_accept_call_session` (المستلم وحده، من `ringing` وضمن صلاحية الرنين؛ المنتهي
صلاحيته يصبح `missed`، والمرفوض/المقبول لا يُقبل ثانية)، `aani_decline_call_session`،
`aani_end_call_session`، `aani_ringing_ack_call_session` (دليل وصول الرنين فقط ولا
يعني القبول)، `aani_get_active_call_session` (استعادة). RLS قراءة للمشاركين وحدهم،
`replica identity full`، ومضافة إلى `supabase_realtime` (محمية بشرط وجود المنشور).

### مرشحات ICE على الخادم
`public.call_ice_candidates`: `call_id, sender_id, candidate jsonb, renegotiate, seq`
مع فهرس فريد يمنع تكرار المرشح نفسه في الجولة نفسها (ويسمح بمرشح مطابق في جولة
إعادة تفاوض جديدة)، وRLS قراءة للمشاركين وحدهم. `aani_add_call_ice_candidate`
(المشارك وحده، والجلسة `ringing/accepted` فقط، ويرفض غير المشارك) و
`aani_list_call_ice_candidates` (المشارك وحده، بترتيب `seq`). العميل:
* يحفظ كل مرشح محلي عبر `persistIceCandidate` فور توفره (مع طابور محلي قبل نجاح
  حفظ الجلسة ثم إرساله بعدها، فلا يضيع مرشح بسبب سباق إنشاء الجلسة).
* المستلم المقبول يقرأ مرشحات المتصل المحفوظة بعد `setRemoteDescription` وقبل
  إنشاء الإجابة، فيستعيد ما أُرسل أثناء إغلاق تطبيقه. وكذلك المتصل يقرأ مرشحات
  المستلم عند وصول `answer` أو إعادة التفاوض.
* `parseStoredIceCandidates` يرشّح `call_id` والمُرسل (الطرف الآخر فقط) ويُسقط
  المشوه ويكافح التكرار من Broadcast + الخادم (`appliedCandidatesRef`)، ومرشح
  `renegotiate` ينتظر جولة إعادة التفاوض (`shouldApplyIceCandidateNow`) فلا يُطبق
  على الاتصال الحالي في وقت خاطئ، ولا يُطبق مرشح على مكالمة أخرى.

### العميل (`CallManager.tsx` + `src/lib/callSessions.ts` + `src/lib/callFlow.ts`)
* `commitOutgoingCall`: حفظ الجلسة على الخادم **وانتظار نتيجة صحيحة مطابقة**
  (`verifyCreatedCallSession`: call_id/caller/recipient/mode/status=ringing/offer)
  قبل إرسال إشارة العرض وقبل إنشاء إشعار المكالمة. فشل الحفظ يوقف مسار المكالمة
  (`onSessionFailed`) ويُظهر خطأً واضحاً ولا يترك call_id بلا جلسة.
* القبول: `performAcceptCallSession` نتيجة صريحة (نجاح بصف / not_found / unauthorized /
  network / invalid)؛ عند الفشل لا تُرسل `answer` ولا يُعلن القبول، ويُغلق الاتصال
  وتُوقف ترويسات الوسائط ويُنظَّف الميكروفون/الكاميرا ومسار الصوت. الصف العائد
  `missed/declined/busy/ended` يُعرض بصراحةٍ كحالة نهائية.
* إنشاء/رفض/إنهاء الجلسة مع الإشارة، واشتراك Realtime على `call_sessions`،
  واستعادة المكالمة عند تشغيل التطبيق والعودة من الخلفية والضغط على إشعار المكالمة
  (الضغط ليس قبولاً)، ومنع تكرار واجهة المكالمة لنفس `call_id`، ومؤقت انتهاء الرنين.
* بعد القبول يستمر اتصال WebRTC الحالي وحده.

### Android أصلي (`AaniMessagingService` + `AaniCallService` + أزرار النظام)
* FCM data-only عالي الأولوية للمكالمات (`type=call`)؛ عند التطبيق في الخلفية/مغلق
  تُبدأ خدمة أمامية قصيرة العمر `AaniCallService` بنوع `phoneCall` تنشر **إشعاراً
  واحداً** بملء الشاشة (`setFullScreenIntent`) وقناة عالية الأهمية بصوت رنين
  وأزرار **قبول/رفض**، بنفس المعرّف `call_id` (لا إشعارين لمكالمة واحدة؛ ويُتجاهل
  الحدث المكرر لنفس `activeCallId`).
* أزرار النظام عبر `AaniCallActionReceiver`: **قبول** يفتح التطبيق على `call_id`
  الصحيح ويطلب قبول الجلسة (الضغط على الإشعار نفسه فتحٌ فقط)، **رفض** يرفض الجلسة
  على الخادم بجلسة المستخدم المحفوظة ويغلق الإشعار.
* `MainActivity` يقرأ إجراء الإشعار في `onCreate/onNewIntent` ويسلّمه إلى React
  عبر `NativeCallPlugin` (Capacitor) مع إبقاء الإجراء معلّقاً عند البدء البارد.
* صلاحيات Android الحديثة في البيان: `POST_NOTIFICATIONS` (موجود)،
  `USE_FULL_SCREEN_INTENT`، `FOREGROUND_SERVICE`، `FOREGROUND_SERVICE_PHONE_CALL`،
  `VIBRATE`، `WAKE_LOCK`. على Android 14+ تُفحص `canUseFullScreenIntent`؛ إن
  سحبها المستخدم يبقى إشعار عالي الأولوية بلا انهيار.

### iOS أصلي (`NativeCallManager` + PushKit + CallKit)
* `PKPushRegistry` (desiredPushTypes = `.voIP`) يُسجَّل في `AppDelegate`؛ رمز VoIP
  يُعرض على React عبر `NativeCallPlugin` ويُسجَّل في `device_tokens`
  (`provider='pushkit'`) عبر `registerVoipTokenForNative` بجلسة المستخدم.
* `push-outbox` يرسل VoIP عبر APNs المباشر (HTTP/2، JWT ES256 من مفتاح `.p8`،
  `apns-topic: <bundle>.voip`، `apns-push-type: voip`) عبر `apnsPush.ts`؛
  الإشعار العادي لتسجيلات `apns` يرسل alert بـ`mutable-content` أيضاً.
* `NativeCallManager`: كل VoIP Push يُبلَّغ عنه لـCallKit فوراً (شرط iOS 13+)،
  بمعرّف `call_id` ثابت فلا تتكرر واجهة النظام، مع مهلة 45 ثانية تُنهي الرنين
  كـ`missed` وتحدّث الخادم. أزرار CallKit: **قبول** يفعّل `AVAudioSession`
  (`playAndRecord` + `voiceChat`) ويُرسل `accept` إلى React (الذي يقبل الجلسة
  على الخادم ويرسل `answer`)، **رفض/إنهاء** يحدّث `call_sessions` مباشرةً
  (`aani_decline_call_session` / `aani_end_call_session`) بجلسة المستخدم المحفوظة
  ويعلم React. واجهة React لا تُرسم فوق واجهة CallKit للمكالمة نفسها.
* Entitlements: `ios/App/App/App.entitlements` (`aps-environment=development`) وربطها
  في هدف App، و`UIBackgroundModes` تشمل `voip`, `audio`, `remote-notification`.
* `AaniBridgeViewController` (subclass من `CAPBridgeViewController`) يسجّل
  `CallAudioPlugin` و`NativeCallPlugin` عبر `registerPluginInstance` داخل
  `capacitorDidLoad`، ويُستخدم من `Main.storyboard` (customClass) و`SceneDelegate`.

---

## 3) السبيكر ومسار الصوت الفعلي

* `src/lib/callAudioRoute.ts`: وحدة نقية: البدء سماعة أذن، الضغط يحوّل فعلياً ثم
  تُحدَّث الحالة، فشل التحويل يبقي الحالة السابقة، الضغط المتكرر يُهمل، والإنهاء
  يحرّر الموارد ويعيد المسار. لا يُستخدم `audio.volume` بديلاً عن المسار، ولا يُعلن
  نجاح بلا تحكم حقيقي.
* `src/lib/callAudioNative.ts`: جسر Capacitor للواجهة `CallAudio`.
* **Android** (`CallAudioPlugin.java`، مسجّل في `MainActivity.java` قبل الجسر):
  `MODE_IN_COMMUNICATION` + `setCommunicationDevice` (Android 12+) مع تحقق من
  الجهاز الفعلي، و`setSpeakerphoneOn` قبلها، وAudio Focus، وتحرير في reset وعند
  تدمير الواجهة. لا مساس بمسار WebRTC ولا بالميكروفون ولا بالكتم/الكاميرا.
* **iOS** (`CallAudioPlugin.swift`، مسجّل الآن فعلياً عبر `AaniBridgeViewController`):
  `setCategory(.playAndRecord, mode: .voiceChat)` + `setActive` +
  `overrideOutputAudioPort(.speaker / .none)`، وreset يعيد `.none` ويعطّل الجلسة
  بإعلام التطبيقات الأخرى.

---

## الملفات الجديدة/المعدلة في هذه المهمة

JavaScript/TypeScript: `src/components/CallManager.tsx`, `src/components/shell/Shell.tsx`
(نقرة إشعار Android الأصلية)، `src/lib/callSessions.ts`, `src/lib/callIce.ts`,
`src/lib/callFlow.ts`, `src/lib/callAudioRoute.ts`, `src/lib/callAudioNative.ts`,
`src/lib/nativeCallBridge.ts`, `src/lib/pushNotifications.ts`,
`public/firebase-messaging-sw.js`, `package.json`, والاختبارات
`src/lib/callSessions.test.ts`, `callIce.test.ts`, `callFlow.test.ts`,
`callAudioRoute.test.ts`.

الخادم: `supabase/migrations/20280202000001_message_delivery_proof_and_call_sessions.sql`،
`supabase/functions/_shared/pushOutbox.ts`, `supabase/functions/_shared/apnsPush.ts`,
`supabase/functions/push-outbox/index.ts`,
`supabase/functions/tests/push-delivery-proof.test.ts`,
`supabase/functions/tests/apns-push.test.ts`,
`supabase/functions/tests/push-outbox.test.ts`,
`supabase/tests/call_sessions_delivery.test.sql`,
`supabase/tests/harness/call_sessions_delivery_schema.sql`.

Android: `AndroidManifest.xml`, `app/build.gradle`, `variables.gradle`,
`MainActivity.java`, `CallAudioPlugin.java`, `AaniMessagingService.java`,
`AaniCallService.java`, `AaniCallActionReceiver.java`, `AaniCallNotifications.java`,
`AaniCallState.java`, `AaniSupabase.java`, `NativeCallPlugin.java`.

iOS: `App.xcodeproj/project.pbxproj`, `AppDelegate.swift`, `SceneDelegate.swift`,
`Main.storyboard`, `Info.plist`, `App.entitlements`, `AaniBridgeViewController.swift`,
`CallAudioPlugin.swift`, `NativeCallPlugin.swift`, `NativeCallManager.swift`,
`NativeSupabase.swift`, `NotificationService/NotificationService.swift`,
`NotificationService/Info.plist`.

CI: `.github/workflows/ci.yml` (تشغيل `test:call-delivery` واختبار APNs Deno ومهمة
`Call sessions and delivery SQL`).

---

## الاختبارات

| الملف | يغطي |
| --- | --- |
| `src/lib/callSessions.test.ts` | صلاحية القبول/الرفض/انتهاء الصلاحية/مستخدم غير مصرح/منع تكرار الواجهة |
| `src/lib/callFlow.test.ts` | حفظ الجلسة قبل العرض والإشعار، فشل RPC إنشاء/قبول بلا إرسال، انتهاء/رفض/تعارض صريح، تحقق الصف |
| `src/lib/callIce.test.ts` | حفظ/ترتيب/منع تكرار مرشحات ICE واستعادتها بعد إغلاق المستلم، رفض غير المشارك والمكالمة الأخرى، مرشح إعادة التفاوض |
| `src/lib/callAudioRoute.test.ts` | بدء بلا سبيكر، تحويل فعلي ذهاباً وإياباً، فشل يحفظ الحالة، ضغط متكرر، تحرير الموارد |
| `supabase/functions/tests/push-delivery-proof.test.ts` | إصدار الرمز وتجزئته، تأكيد Web Push والتطبيق مغلق، Push مكرر ⇒ تأكيد واحد، فشل ⇒ طابور وإعادة، فشل العرض ⇒ لا تأكيد، Android data-only |
| `supabase/functions/tests/apns-push.test.ts` | حمولة APNs alert وPushKit VoIP، ترويسات الموضوع/النوع/الأولوية، JWT ES256، تصنيف ردود APNs |
| `supabase/tests/call_sessions_delivery.test.sql` | SQL/RLS بثلاثة مستخدمين: تأكيد التسليم idempotent و`read_at` غير ممسوس، صلاحيات الدوال، دورة حياة الجلسة وقواعد القبول/الانتهاء/الرفض، مرشحات ICE ومنع غير المشارك والمكالمة الأخرى |
| CI | `Typecheck and build` (يشغّل `test:call-delivery`)، `Push outbox worker (Deno)` (يشغّل اختبارات Deno)، `Call sessions and delivery SQL` (يطبّق الترحيل مرتين ثم يشغّل اختبار SQL)، `Android debug build`، `Build and verify the debug APK`، `Ad reward iOS build` (xcodebuild للمحاكي مع هدف الامتداد) |

### نتائج التشغيل

لا طرفية/صدفة على جهاز الكتابة، لذا التحقق الفعلي عبر CI على Pull Request #342:

* `Typecheck and build` (يتضمن `pnpm --filter @workspace/aani-social run test:call-delivery`):
  **نجح** — 32 اختبار وحدة للمكالمات/ICE/مسار الصوت + typecheck + build.
* `Push outbox worker (Deno)`: **نجح** — 65 اختباراً (منها 12 في `push-delivery-proof` و6 في `apns-push`) بعد `deno check`.
* `Call sessions and delivery SQL`: **نجح** — تطبيق الترحيل على قاعدة CI مؤقتة ثم اختبار SQL/RLS بثلاثة مستخدمين، ثم إعادة تطبيق الترحيل (idempotency) وإعادة الاختبار.
* `Android debug build` و`Build and verify the debug APK`: **نجح** — ترجمة كل ملفات Java الجديدة ودمج البيان وبناء APK debug.
* `Ad reward iOS build` (xcodebuild للمحاكي بلا توقيع، يتضمن هدف الامتداد `AaniNotificationService`): تُسجَّل نتيجته في آخر تشغيل CI؛ أي فشل في توقيع/مفتاح APNs أو في طرف ثالث لا يُعتبر نجاحاً.

**اختبار الأجهزة الحقيقية (Android وiPhone، تطبيق مفتوح/خلفية/مغلق) لم يُجرَ بعد**:
لا يمكن إجراؤه من بيئة الكتابة هذه (لا أجهزة موصولة)، ولا تُعتبر معايير الأجهزة
(الإشعار عند الإغلاق، CallKit، ملء الشاشة، السبيكر الفعلي) مكتملة قبل إجرائه.

---

## إعدادات خارج المستودع (لم يُنفَّذ هنا ولا يُدَّعى إنجازه)

1. **تطبيق الترحيل** `20280202000001_message_delivery_proof_and_call_sessions.sql`
   على Supabase بعد المراجعة (لم يُطبق على الإنتاج)، ثم إعادة نشر `push-outbox`.
2. **أسرار APNs في Edge Function**: `APNS_KEY_ID`، `APNS_TEAM_ID`،
   `APNS_PRIVATE_KEY` (محتوى مفتاح `.p8`)، `APNS_BUNDLE_ID` (افتراضي
   `com.aani.social`)، `APNS_ENVIRONMENT` (`production`/`sandbox`). بلا إعداد APNs
   يرجع العامل فشلاً مؤقتاً واضحاً `apns_unconfigured` ولا يعلن التسليم.
3. **Xcode/Apple**: تشغيل Capability Push Notifications على App ID، شهادة/مفتاح
   APNs للـVoIP، تعديل `aps-environment` إلى `production` لإصدار المتجر، وتوقيع
   هدف الامتداد `AaniNotificationService` بنفس الفريق، وتزويد `App.entitlements`
   بما يطلبه الحساب. البناء في CI للمحاكي بلا توقيع.
4. **Android**: منح إذن الإشعارات وقت التشغيل موجود، وعلى Android 14+ يجب أن يسمح
   المستخدم بـ«إشعارات ملء الشاشة» (`USE_FULL_SCREEN_INTENT`) لتظهر شاشة الاتصال
   الكاملة بدل إشعار الرأس العالي.
5. **اختبار الأجهزة الحقيقية**: مطلوب لكل من:
   * رسالة والتطبيق مغلق (Android/iOS) ⇒ `delivered_at` يتحدث من الخدمة/الامتداد.
   * مكالمة والتطبيق مغلق/في الخلفية ⇒ إشعار ملء الشاشة/CallKit ثم قبول/رفض.
   * سماعة الأذن/السبيكر فعلياً عبر `setRoute`/`reset` و`AudioManager`/`AVAudioSession`.


---

## تحديثات مراجعة PR #342 (إصلاحات ما بعد a773448)

### 1) دلالة `delivered_at` بدقة
- `delivered_at` يعني: **وصل الإشعار إلى جهاز المستلم وبدأ/أكّد مسار التسليم**:
  - Android: نجح `NotificationManager.notify` فعلياً بعد `MESSAGING_EVENT` (ثم يُرسل تأكيد الرمز).
  - iOS: وصل الإشعار إلى **Notification Service Extension** وأُرسل تأكيد الرمز. هذا **ليس** إثبات عرض مرئي على الشاشة ولا قراءة المستخدم؛ `read_at` يبقى مستقلاً تماماً ولا يتغير بتأكيد التسليم.
  - Web/SW: بعد نجاح `showNotification`.
- فشل اتصال Supabase لا يمنع تسليم الإشعار الأصلي، و`contentHandler` في امتداد iOS يُستدعى مرة واحدة دائماً (حماية `finished`) سواء نجح الاتصال أو انتهت المهلة (12 ثانية داخلية وطلب بمهلة 10 ثوانٍ).

### 2) حفظ مرشحات ICE قبل Broadcast
- `persistIceCandidate` و`flushPendingLocalCandidates` أصبحتا async، وطابور الحفظ في `callIce.ts` (`createIceCandidateStore`) مفصول لكل `call_id`.
- لا يُرسل Broadcast لمرشح ICE قبل تأكيد الخادم الحفظ (أو قبل جهوزية الجلسة حيث يُحجز المرشح ثم يُحفظ قبل إرسال العرض/الإجابة).
- المرشح الفاشل يبقى في الطابور لإعادة المحاولة، ولا يُحذف إلا بعد `inserted`/`duplicate`/`inactive`.
- `aani_add_call_ice_candidate` يعيد حالة نصية صريحة: `inserted`، `duplicate`، `inactive`، `unauthorized` بدل boolean غامض.
- الترتيب: المتصل: حفظ الجلسة → حفظ المرشحات المعلقة → إرسال العرض والإشعار. المستلم: استعادة العرض → إنشاء الإجابة → حفظ المرشحات المعلقة → إرسال الإجابة.

### 3) Android Audio Focus
- `CallAudioPlugin` يحتفظ بمرجع `legacyFocusListener` ويحرره بـ`abandonAudioFocus(listener)` على Android < 8، و`focusRequest` بـ`abandonAudioFocusRequest` على Android 8+.
- `reset` آمن عند التكرار، وفشل تغيير المسار يحرر التركيز ويعيد الوضع/المسار (rollback).
- على Android 12+ يُختار جهاز إخراج `isSink()` مطابق فقط، ولا يُستخدم جهاز غير صالح كبديل.
- تحقق جهاز فعلي لا يزال مطلوباً.

### 4) APNs صريح
- `APNS_ENVIRONMENT` إعداد **إجباري** عند وجود مفاتيح APNs، ويقبل `sandbox` أو `production` فقط. غيابه أو قيمته الخاطئة يعيد خطأ `apns_invalid_environment` قابلاً لإعادة المحاولة دون تخمين، و`apns_unconfigured` عند غياب المفاتيح.
- `BadDeviceToken` و`DeviceTokenNotForTopic` لم تعودا تُلغيان رمز الجهاز؛ الإلغاء القوي فقط لـ`410`/`Unregistered`.
- مهلة 10 ثوانٍ عبر `AbortController` مع تنظيف المؤقت، وفشل النقل مؤقت ولا يُسجل نجاحاً.

### 5) جلسة المصادقة الأصلية
- Android: تشفير Access Token بمفتاح AES/GCM في Android KeyStore. iOS: Keychain (`kSecClassGenericPassword`). لا Service Role Key في التطبيق.
- عند غياب الرمز أو انتهاء صلاحيته (401) يُحفظ إجراء القبول/الرفض/الإنهاء مع `call_id` (SharedPreferences/UserDefaults) ليتمّه React بعد استعادة الجلسة.
- تسجيل الخروج يمسح الرمز والإجراءات والطابور، وتغيّر `sub` في JWT (حساب آخر) يمسح إجراءات الحساب السابق.

### 6) CallKit/CallManager
- `CXAnswerCallAction` لا يُستكمل (`fulfill`) قبل تأكيد React نجاح قبول الجلسة على الخادم وإرسال الإجابة؛ نجاح → `fulfill`، فشل/مهلة 12 ثانية → `fail` وإنهاء واجهة النظام والوسائط معاً.
- إجراءات CallKit/Android تُحفظ مع `call_id` عند بدء بارد أو انتهاء الجلسة، و`reset` في iOS لا يعطّل جلسة صوت يديرها CallKit أثناء مكالمة نشطة.

### 7) فحوص إضافية
- اختبارات وحدة جديدة في `callIce.test.ts` (طابور الحفظ، عدم الحذف عند الفشل، إعادة المحاولة مرة واحدة، فصل المكالمات) و`nativeAppPermissions.test.ts` (Keystore/Keychain، FCM/CallKit، Audio Focus، APNs الصريح).
- اختبارات Deno لـAPNs تشمل غياب البيئة وقيمتها الخاطئة وSandbox/Production وBadDeviceToken/Unregistered والمهلة وفشل النقل.
- اختبار SQL/RLS يتحقق من حالات ICE النصية ورفض غير المشارك.
- **لم تُجرَ بعد اختبارات أجهزة Android/iPhone الحقيقية** (الرسائل والمكالمات والتطبيق مغلق/في الخلفية/مُنهى بواسطة النظام/مغلق قسرياً، CallKit وملء الشاشة، السماعة وسماعة الأذن، APNs/PushKit والتوقيع). النتائج الفعلية على الأجهزة شرط لإعلان اكتمال الميزة.

---

## تحديث مراجعة ثانية (إصلاح تسريب جلسة iOS)

### 1) تسجيل الخروج بقيمة `null` أو نص فارغ على iOS
- `NativeSupabase.setAuthSession` كان يتجاهل `accessToken == nil` فلا يمسح رمز Keychain عند تسجيل الخروج (لأن `nativeCallBridge.ts` يرسل `null`). صار `(accessToken ?? "")` بعد trim، وكل من `nil` والنص الفارغ/المسافات يسلك فرع `trimmed.isEmpty` الذي يمسح:
  - رمز Keychain،
  - `aani_native_access_token_sub`،
  - `aani_native_pending_call_action`،
  - `aani_delivery_pending_hashes`،
  - والإجراء المعلّق في ذاكرة `NativeCallPlugin` عبر `clearPendingAction()`.
- لا تُمس إعدادات Supabase العامة (`aani_native_supabase_url` و`aani_native_supabase_key`).
- عند تبديل الحساب (`sub` مختلف، أو وجود جلسة سابقة بلا `sub`) تُمسح إجراءات الحساب السابق وطابوره قبل حفظ الرمز الجديد، و`writeToken` يحذف عنصر Keychain القديم أولاً ثم يتحقق من نجاح `SecItemAdd`؛ عند الفشل يُمسح الرمز والمعرّف فلا يُعتبر رمز قديم جلسة صالحة.
- `NativeCallPlugin.setAuthSession` يحوّل `nil` القادم من JavaScript إلى `""` صراحةً، و`NativeSupabase` نفسه يعالج `nil` أيضاً.
- Android محفوظ السلوك (يمسح عند `null`) مع مسح الإجراء المعلّق في ذاكرة `AaniCallState` أيضاً عند تسجيل الخروج أو تبديل الحساب.

### 2) اختبارات المنع
- في `src/lib/nativeAppPermissions.test.ts`: اختبارات مصدرية صريحة لفرع `nil`/النص الفارغ في Swift، وتبديل الحساب A→B (مسح قبل الحفظ وحذف عنصر Keychain القديم)، وفشل حفظ الرمز، وعدم بقاء إجراء مكالمة معلّق لحساب سابق، وعدم مسح إعدادات Supabase العامة، ومسار Android عند `null`.

### 3) فشل أساسي سابق في `main`
- `tests/browser/profile-cinematic-entry.spec.ts:681` (توقيتان متساويان بدل كون أحدهما أكبر) فشل في `main` عند `5079857` قبل تعديلات المكالمات، ولم يُعدَّل الاختبار ولم يُضف إصلاح غير متعلق بالمكالمات إلى PR #342؛ يُعالج في مسار مستقل إن لزم أن تكون كل فحوص الفرع خضراء قبل الدمج.

---

## تحديث مراجعة ثالثة (فحص فشل SecItemDelete واختبارات Keychain الفعلية)

### 1) حالة آمنة عند فشل الحذف أو الإضافة
- نُقل منطق جلسة iOS إلى `ios/App/App/NativeAuthSession.swift` مع طبقة `NativeKeychainBacking` قابلة للاستبدال، والتنفيذ النظامي `SystemNativeKeychain` يستدعي `SecItemCopyMatching` و`SecItemDelete` و`SecItemAdd`.
- `deleteToken()` يفحص رمز نتيجة `SecItemDelete`: `errSecSuccess` أو `errSecItemNotFound` يعني أن العنصر غير موجود، وأي رمز آخر يُزيل مؤشر الجلسة `aani_native_session_active`.
- `accessToken` لا يُعيد رمز Keychain إلا إذا كان مؤشر الجلسة موجوداً ويطابق `sub` المتوقع؛ لذلك لا يُستخدم رمز قديم بعد فشل الحذف.
- عند تسجيل الخروج: يُستدعى الحذف وتُمسح الجلسة (`activeKey` و`subjectKey` والإجراءات والطابور وذاكرة `NativeCallPlugin`) حتى لو فشل الحذف، ولا تُمس إعدادات Supabase العامة (`urlKey` و`keyKey`).
- عند تبديل الحساب A→B: تُمسح إجراءات A قبل المحاولة. `writeToken` يتوقف إن فشل حذف رمز A فلا يضيف B، وإن فشل `SecItemAdd` ينظّف العنصر ويُبقي الحالة بلا جلسة صالحة، فلا يُستخدم رمز A بعد فشل حفظ B.
- `NativeSupabase` صار يستخدم `NativeAuthSessionStore` نفسه، مع بقاء واجهته العامة (`setAuthSession` و`queuePendingAction` و`consumePersistedAction`) كما هي.

### 2) اختبارات Keychain الفعلية
- أُضيف Swift Package في `ios/Package.swift` يختبر المصدر نفسه `NativeAuthSession.swift` مع `FakeNativeKeychain` يحاكي أخطاء `Security Framework` (`deleteFailure` و`addFailure`) عبر `ios/AppAuthTests/NativeAuthSessionTests.swift`.
- التغطية: نجاح تسجيل الخروج وحذف الرمز، تسجيل الخروج بـ`nil`/فراغ/مسافات، فشل `SecItemDelete` مع بقاء الرمز القديم، فشل `SecItemAdd`، تبديل A→B مع فشل الحذف أو الإضافة، عدم بقاء إجراء أو طابور من A، إبقاء إعدادات Supabase العامة، وتحديث الجلسة لنفس الحساب دون مسح الإجراءات.
- الاختبارات تُشغَّل في CI ضمن مهمة `iOS Keychain session unit tests` في `.github/workflows/ci.yml` بالأمر `swift test --package-path artifacts/aani-social/ios`.
- أُضيف `NativeAuthSession.swift` إلى مصادر هدف التطبيق في `App.xcodeproj/project.pbxproj`. اختبارات `nativeAppPermissions.test.ts` السابقة بقيت كحارس مصدري مكمّل، وليست بديلاً عن اختبارات Swift الفعلية.
