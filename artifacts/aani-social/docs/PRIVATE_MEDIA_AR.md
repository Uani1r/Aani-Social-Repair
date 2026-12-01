# خصوصية الحساب الخاص — ما هو محمي فعلاً وما لا يزال مكشوفاً

هذا الملف يوثّق حدود الحماية بدقة، ولا يدّعي اكتمالاً غير قائم.

## 1) محمي على مستوى قاعدة البيانات

| البيانات | الآلية |
|---|---|
| منشورات `visibility = 'private'` | سياسة SELECT على `posts` عبر `aani_can_read_post` |
| منشورات الحساب الخاص | نفس الدالة: المالك أو متابع معتمد (صف في `follows`) |
| الحجب | `aani_posts_block_guard` + حرّاس `20270205000000` (restrictive) |
| تعليقات وإعجابات وتفاعلات المنشور | `aani_can_view_post_comments` + `aani_can_comment_on_post` |
| أعداد التفاعل (RPC) | `aani_post_interaction_rows` تفلتر الخصوصية، و`EXECUTE` مسحوب من `anon` |
| إعادة النشر والمشاركة | حرّاس restrictive على `reposts` و`post_shares` |
| قوائم المتابعين/المتابَعين | `aani_follows_private_read_guard` restrictive |
| قصص الحساب الخاص | `aani_can_view_story` (قائم من قبل) + `aani_stories_followers_guard` |
| أبرز القصص | `aani_can_view_profile_highlight` (قائم من قبل) |
| متابعة حساب خاص بلا موافقة | سياسة إدخال `follows` + `aani_respond_to_follow_request` |
| تفضيلات الحساب (`notification_settings`, `appearance_preference`, `language_preference`, `hd_uploads`, `data_saver`, `font_preference`, `fcm_token`) | سحب منح الأعمدة + `aani_my_preferences()` للمالك |
| `city`, `location`, `birth_date` | سحب منح الأعمدة + `aani_public_profile()` تُعيدها فارغة عند إطفاء `show_city` / `show_birth_date` |

## 2) غير محمي بالكامل — بصراحة

### أ) ملفات ImageKit

كل رفع المنشورات والقصص والريلز والمحادثات يذهب إلى ImageKit مباشرة
(`src/lib/storyUpload.ts`)، والرابط المخزَّن في `posts.media_url` /
`stories.media_url` رابط **عام** بصيغة `https://ik.imagekit.io/<id>/<path>`.

- **إخفاء المنشور في قاعدة البيانات لا يحمي الملف.** من يعرف الرابط المباشر
  (أو حصل عليه قبل أن يصبح الحساب خاصاً، أو من ذاكرة التخزين المؤقت للمتصفح،
  أو من CDN) يستطيع فتحه.
- ما أُضيف في هذا الفرع: مسار `/api/media/imagekit-sign` الذي يتحقق من الجلسة
  ومن `aani_can_read_media_object` ثم يُعيد رابطاً موقّعاً، والعميل يستخدمه
  عند تفعيل `VITE_IMAGEKIT_SIGNED_URLS=true` (`src/lib/mediaAccess.ts`)، بلا أي
  رجوع إلى الرابط العام عند فشل التوقيع.
- **لكن التوقيع لا يمنع الرابط العادي ما لم تُضبط الملفات على Restricted
  access في ImageKit** (أو تُرفع بـ `isPrivateFile: true`). راجع الخطوة 3.
- الملفات المرفوعة **قبل** التفعيل تبقى عامة؛ لا يمكن سحبها إلا بإعادة رفعها
  أو بتغيير إعداد الحساب إلى Restricted (وقد يؤثر على كل الملفات).
- تغطية الدالة بعد ترحيل `20270207000000` (ومنها المحادثات ومرفقات التعليقات
  والأصوات وبنية الرفع الفعلية) موصوفة في القسم 6.5.

### ب) bucket `aani-media` في Supabase Storage

- **القاعدة الحيّة لا تحتوي bucket باسم `aani-media`**: كل الرفع الحالي يذهب
  إلى ImageKit. فملف التحويل اليدوي لا يفعل شيئاً هناك ويقول ذلك صراحةً.
- إن أُنشئ الـbucket لاحقاً من `schema.sql` (سطر 510–514) فسيكون عاماً، وفي
  bucket عام تُخدم الملفات من `/storage/v1/object/public/...` **بلا RLS**،
  فالسياسة `aani_media_objects_read_guard` (restrictive، في `20270206000000`)
  تحمي مسار Storage API فقط.
- الحماية الكاملة بالرابط المباشر تحتاج تحويل الـbucket إلى private:
  `supabase/APPLY_MANUALLY_20270206000000_media_bucket_private.sql` — يفحص
  وجوده أولاً ويُعلن النتيجة. **لم يُنفَّذ** لأنه يُبطل كل الروابط المخزّنة.
- عميل هذا الفرع يوقّع مسارات التخزين تلقائياً ويسقط إلى الرابط العام عند
  تعذّر التوقيع، فيمكن التحويل بعد نشر هذا العميل.

### ج) نسخ المتصفح وذاكرة CDN

أي وسائط عُرضت قبل أن يصبح الحساب خاصاً قد تبقى في كاش المتصفح أو CDN.
لا تتحكم قاعدة البيانات في ذلك.

## 3) خطوات تفعيل الحماية الكاملة لوسائط ImageKit

1. في ImageKit: **Settings → Security → Restrict unsigned URLs** للصور
   والفيديو (أو ارفع كل ملف جديد بـ `isPrivateFile: true`). بعدها لا يُخدم أي
   ملف بلا توقيع.
2. أضف `VITE_IMAGEKIT_SIGNED_URLS=true` إلى بيئة الواجهة.
3. تأكد أن `/api/media/imagekit-sign` منشور على الخادم (يحتاج
   `IMAGEKIT_URL_ENDPOINT` و`IMAGEKIT_PRIVATE_KEY` و`SUPABASE_*` للمشرف).
4. **اختبر الصحة فعلياً، لا وجود الرابط**: طلب التوقيع قد ينجح ويُنتج رابطاً
   مرفوضاً إن كانت الصيغة خاطئة. الاختبار الحقيقي:
   - رابط ملف قصة لحساب خاص **بلا** توقيع → 401.
   - الرابط الذي يُعيده `/api/media/imagekit-sign` بحساب متابع معتمد → 200.
   - نفس الرابط بعد تعديل `ik-t` إلى قيمة ماضية → 401.
   - نفس الرابط بعد تغيير حرف في المسار → 401 (التوقيع يغطي المسار).

### صيغة التوقيع المستخدمة

```
{urlEndpoint}/{relativePath}?ik-t={expire}&ik-s={signature}
signature = HMAC-SHA1(privateKey, relativePath + expire)  // hex صغير
relativePath = مسار الملف بعد حذف الـendpoint، مع بادئة التحويلات مثل tr:w-400/
```

مأخوذة من توثيق ImageKit الرسمي (Basic security features → How to generate
signed URLs). المسار يُرمَّز percent-encoding قبل التوقيع، والـendpoint قد
يحمل معرّف الحساب فيُحذف كاملاً قبل الحساب.

## 4) اختلاف القاعدة الحيّة عن الترحيلات — مسار التهيئة

سجل `supabase_migrations.schema_migrations` في القاعدة الحيّة لا يحتوي هذه
الترحيلات، ولا توجد فيها `follow_requests` ولا `user_blocks` ولا
`aani_is_user_blocked` ولا bucket `aani-media`. السبب المرجّح:

- القاعدة بُنيت من `schema.sql` / `fresh_schema_cloudflare_r2.sql` (سكربتات
  كاملة «Safe to re-run») لا من سلسلة `supabase/migrations`، وتلك السكربتات
  **لا تحتوي** `follow_requests` ولا `user_blocks` ولا `aani_is_user_blocked`
  ولا إنشاء bucket الوسائط.
- لذلك لا يجوز افتراض تطبيق أي ترحيل قديم، ولا إعادة تطبيقه عشوائياً.

**مسار التهيئة المتوافق (بدون SQL مني):**

1. شغّل استعلامات الفحص في نهاية هذا الملف على القاعدة الحيّة لتحديد ما هو
   موجود فعلاً (جداول، دوال، bucket، منح أعمدة).
2. طبّق فقط الترحيلات الناقصة بالترتيب: `20270203000000` ← `20270204000000`
   ← `20270205000000` ← `20270206000000`. كلها `if not exists` /
   `create or replace` / `drop policy if exists`، وتتحقق من متطلباتها وتُفشل
   نفسها برسالة واضحة إن غاب شيء.
3. `20270204000000` يُنشئ `follow_requests` و`user_blocks` و`aani_is_user_blocked`
   إن غابت، فلا حاجة لتطبيق `20261108000000`/`20261115000000` كاملة.
4. إن لم يكن bucket `aani-media` موجوداً، فالوسائط كلها على ImageKit ولا حاجة
   لسياسة Storage (تُتخطى بتحذير). أنشئ الـbucket فقط إن أردت مسار التخزين.

**استعلامات الفحص (قراءة فقط):**

```sql
select version from supabase_migrations.schema_migrations order by version;
select to_regclass('public.follow_requests'), to_regclass('public.user_blocks');
select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and proname in
  ('aani_is_user_blocked','aani_can_read_post','aani_respond_to_follow_request',
   'aani_can_read_media_object','aani_my_preferences','aani_public_profile');
select id, public from storage.buckets where id = 'aani-media';
select column_name from information_schema.column_privileges
where table_schema = 'public' and table_name = 'profiles'
  and grantee = 'authenticated' and privilege_type = 'SELECT'
order by column_name;
-- أعمدة service_role (المتوقع خمسة فقط: avatar_url, cover_url, fcm_token, id, notification_settings)
select column_name from information_schema.column_privileges
where table_schema = 'public' and table_name = 'profiles'
  and grantee = 'service_role' and privilege_type = 'SELECT'
order by column_name;
-- ولا منح جدولي (المتوقع: صفر صفوف، أو postgres فقط)
select grantee, privilege_type from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'profiles' and privilege_type = 'SELECT';
```

## 5) ما تحتاجه service_role (ويُقيَّد بدقة)

قاعدة الإنتاج تمنح `service_role` SELECT على `profiles` **بالكامل**، وهذا ما
كان يجعله يقرأ كل الأعمدة. ترحيل `20270206000000` الآن:

1. يسحب **منح الجدول** من `service_role` (كما من `anon` و`authenticated` و`PUBLIC`).
2. يسحب **كل الأعمدة** منه.
3. يُعيد منح خمسة أعمدة فقط، هي ما تستخدمه الخوادم فعلياً:

| العمود | المستخدم |
|---|---|
| `fcm_token`, `notification_settings` | `api-server/src/lib/supabaseAdmin.ts` و`supabase/functions/send-push-notification/index.ts` — إشعارات الدفع |
| `id` | `supabase/functions/login-with-username/index.ts` — تسجيل الدخول باسم المستخدم |
| `avatar_url`, `cover_url` | `api-server/src/lib/mediaDb.ts` (`mediaInActiveUse`) — فحص مراجع الوسائط قبل حذفها |

4. يتحقق **بالصلاحيات الفعلية** لا بجداول المنح فقط:
   - `has_table_privilege('service_role','public.profiles','SELECT')` يجب أن يكون `false`
     — وهذا يحسب الصلاحية الموروثة عبر عضوية الأدوار أيضاً.
   - `has_column_privilege(...)` لكل عمود خارج الخمسة يجب أن يكون `false`،
     ولكل من الخمسة يجب أن يكون `true`.
5. يفشل الترحيل برسالة تحدّد السبب إن:
   - كان `service_role` دوراً فائقاً (superuser) — لا يفيد معه أي سحب.
   - كان مالك الجدول — الملكية تمنح كل الأعمدة ولا تُسحب بـREVOKE.
   - ورث الصلاحية عبر عضوية دور (تُسمّى الأدوار في الرسالة).
   - بقي منح صريح أو منح `PUBLIC`.
   - ظهر عمود زائد أو فُقد أحد الخمسة.
   - فقد `postgres` أو مالك الجدول صلاحيته.

**الأثر على الخادم:** لا شيء — كل استعلام خلفي حالي يستخدم هذه الأعمدة فقط.
أي كود خلفي جديد يقرأ عموداً آخر من `profiles` بمفتاح الخدمة سيفشل بـ`42501`
حتى يُضاف إلى القائمة أعلاه عمداً.

**ملاحظة على التجاوز:** `service_role` يتجاوز RLS لا الصلاحيات. لذلك تقييد
الأعمدة ينفذ عليه فعلاً، بخلاف سياسات RLS.



## 6) جاهزية تفعيل توقيع ImageKit (VITE_IMAGEKIT_SIGNED_URLS)

هذا القسم يصف حالة الكود كما هو الآن، وما يلزم قبل قلب المتغير إلى `true`.
لم يُفعَّل شيء، ولم يُغيّر أي إعداد في ImageKit أو Supabase.

### 6.1) ما صار مضموناً في الكود

**الفشل مغلق.** `src/lib/mediaAccess.ts` لم يبقَ فيه رجوع صامت إلى الرابط العام:

| الحالة | قبل | الآن |
|---|---|---|
| لا جلسة | الرابط العام | `null` (لا عرض) |
| 401/403 من `/api/media/imagekit-sign` | الرابط العام | `null` + تهدئة 30 ثانية لنفس المسار |
| فشل شبكة أو استجابة بلا `url` | الرابط العام | `null` |
| أول رسم قبل وصول التوقيع | الرابط العام فوراً | `null` (يُعرض بدل الصورة بكسل شفاف) |

`SignedImage` يرسم `<img>` ببكسل شفاف مضمّن حين لا يوجد توقيع: لا طلب لـImageKit،
ولا أيقونة صورة مكسورة، ولا تغيّر في الحجم. `SignedVideo` لا يرسم عنصراً بلا توقيع.

**الخادم هو الحكم.** `/api/media/imagekit-sign` لا يوقّع إلا بعد:
1. التحقق من الجلسة عبر `/auth/v1/user`،
2. `aani_can_read_media_object(path)` بجلسة المستخدم نفسه،
3. مسار مطلق آمن بلا `..` ولا مخطط ولا استعلام.

أي فشل في (2) يعني 403 و`null` في الواجهة — لا رابط عام بديل.

### 6.2) مواضع العرض المغطاة الآن

| السطح | المكوّن | الطريقة |
|---|---|---|
| صور المنشورات وفيديوهاتها | `usePosts`/`ProfileReelsPlayer` → `resolvePostMediaUrls` | توقيع عند الجلب |
| غلاف الفيديو (poster) وخلفيته | `PostVideoPreview`, `ReelSlide` | `useMediaUrl` |
| شبكة الصور ومكبَّرها | `PostImagePreview` | `useMediaUrl` داخلياً (يغطي كل مستدعٍ) |
| الريلز والمحفوظات | `ReelSlide`, `SavedPostsView` | توقيع عند الجلب + `SignedImage` |
| القصص وعارضها | `StoryMediaStage`, `StoryComposerSheet`, `ProfileStoryArchiveView`, `StoryReplyCard` | `SignedImage`/`SignedVideo`/`useMediaUrl` |
| أبرز القصص ومعاينتها | `ProfileHighlightsManager` (`HighlightMediaPreview` يوقّع كل صورة/فيديو عبر `useMediaUrl`، و`SignedImage` للأغلفة) | `useMediaUrl` + `SignedImage` |
| الصور الشخصية والأغلفة | `Avatar`, `ProfilePage`, `StoryHeader`, `StoriesStrip`, `TextOnlyStoryCanvas` | `useMediaUrl`/`SignedImage` |
| صور المشاركين والقوائم | `ShareRecipientList`, `FollowRequestsSection`, `CloseFriendsSheet`, `StoryMentionPicker`, `CustomAllowedCommentersModal`, `CommentMentionSuggestions`, `NotificationsModal` | `SignedImage`/`useMediaUrl` |
| التعليقات ومرفقاتها | `CommentItem` (الصورة والمكبَّرة) | `SignedImage` |
| المحادثات | `ChatImageMessage`, `MessagesPage` (المعرض والمعاينة)، `SharedPostPreview`, `StoryDmCard` | توقيع قبل `fetch`/العرض |
| الملصقات المخصصة | `ChatStickerMessage`, `ChatStickerPanel` | `SignedImage` |
| الصوت المرفق بالمنشور/الريل | `ReelSlide`, `FeedPostCard`, `PostVideoPreview` | `useMediaUrl` على `<audio>` |
| معاينات مكتبة الأصوات | `useSoundPicker`, `SoundDetailSheet`, `SoundPickerSheet`, `StoriesBar`, `Shell` | `resolveMediaUrl` قبل `playInstant` |
| معاينات محلية (blob/data) | منتقيات الملفات والمحرّرات | لا تُوقَّع: ليست وسائط مخزّنة |

### 6.3) الرفع الجديد و Restricted access

- الرفع المباشر (`src/lib/storyUpload.ts`) يرسل `isPrivateFile=true` عندما
  يكون `VITE_IMAGEKIT_SIGNED_URLS=true` **و** `VITE_IMAGEKIT_PRIVATE_UPLOADS=true`
  معاً. تفعيل الثاني وحده لا يرفع شيئاً خاصاً.
- الرفع الاحتياطي عبر الخادم (`POST /api/media/upload`) يشترط علمين في بيئة
  الخادم: `IMAGEKIT_SIGNED_URLS_ENABLED=true` (إقرار بأن النسخة المنشورة توقّع
  إلزامياً) **و** `IMAGEKIT_PRIVATE_UPLOADS=true`. إن ضُبط الثاني وحده يُسجَّل
  تحذير ويُرفع الملف عاماً، فلا تنتج ملفات خاصة بلا توقيع في الواجهة.
- الملفات المرفوعة **قبل** التفعيل تبقى عامة ولا يسحبها هذا التغيير.

### 6.4) متغيرات البيئة وأماكن ضبطها

| المتغير | الطرف | القيمة | مكان الضبط |
|---|---|---|---|
| `VITE_IMAGEKIT_SIGNED_URLS` | الواجهة | `false` افتراضياً | بيئة بناء `artifacts/aani-social` (Vite: تُدمج وقت البناء، فإعادة بناء مطلوبة) |
| `VITE_IMAGEKIT_PRIVATE_UPLOADS` | الواجهة | `false` افتراضياً | نفس المكان |
| `IMAGEKIT_URL_ENDPOINT` | الخادم | `https://ik.imagekit.io/<id>` | أسرار `artifacts/api-server` |
| `IMAGEKIT_PRIVATE_KEY` | الخادم | سرّي | أسرار الخادم (لا يُوضع في الواجهة أبداً) |
| `IMAGEKIT_PUBLIC_KEY` | الخادم | عام | أسرار الخادم (يُعاد للعميل لتوقيع الرفع) |
| `IMAGEKIT_SIGNED_URLS_ENABLED` | الخادم | `false` افتراضياً | بيئة الخادم — إقرار بأن الواجهة المنشورة توقّع إلزامياً |
| `IMAGEKIT_PRIVATE_UPLOADS` | الخادم | `false` افتراضياً | بيئة الخادم — يحتاج الأول ليعمل |
| `SUPABASE_URL` (أو `VITE_SUPABASE_URL`) | الخادم | رابط المشروع | بيئة الخادم |
| `SUPABASE_SERVICE_ROLE_KEY` | الخادم | سرّي | أسرار الخادم |

`VITE_IMAGEKIT_SIGNED_URLS` يُقرأ مرة واحدة عند تحميل الحزمة، فتبديله يحتاج
إعادة بناء ونشر الواجهة، لا إعادة تشغيل الخادم.

### 6.5) تغطية `aani_can_read_media_object` بعد ترحيل `20270207000000`

الترحيل يبني الدالة من أفرع مشروطة بالجداول الموجودة فعلاً، وكل فرع يشترط
**صلاحية قراءة المحتوى + صاحب الملف**:

| المحتوى | صلاحية القراءة | شرط الملكية |
|---|---|---|
| رفعات المستخدم نفسه | — | `aani_media_owner_id = auth.uid()` |
| صورة/غلاف ملف | معلومة عامة لكل مسجّل | `= profile.id` |
| منشور (`media_url`, `media_urls`, `audio_url`) | `aani_can_read_post` | `= post.user_id` |
| غلاف فيديو المنشور (`post_metadata` وسم `cover`) | `aani_can_read_post` | `= post.user_id` |
| سجلّات `media_assets` | `aani_can_read_post` | `in (asset.user_id, post.user_id)` أو مسار `processed/<asset.user_id>/<asset.id>.mp4` |
| قصة (`media_url`, `thumbnail_url`) | `aani_can_view_story` | `= story.user_id` |
| أبرز قصة / غلاف مجموعة | `aani_can_view_profile_highlight` | `= highlight.user_id` / `= collection.user_id` |
| مرفق تعليق (`comments.image_url`) | `aani_can_view_post_comments` | `= comment_row.user_id` |
| محادثة (`content`, `image_url`, `story_media_url`, `story_thumbnail_url`) | المستدعي طرف في الرسالة | `in (sender_id, recipient_id)` |
| ستوري مشاركة بطرف ثالث | الرابط يطابق `stories.media_url`/`thumbnail_url` لنفس `story_id` + `aani_can_view_story` على الصف | — |
| إشعار (`metadata`) | الإشعار للمستدعي | `= notification.user_id` |
| صوت (`preview_url`, `cover_url`, `audio_url`) | مكتبة عامة (سياسة `sounds` نفسها `using(true)`) | `= sound.creator_id` |
| فيديو مصدر الصوت | منشوره أو منشور يستخدمه | `= sound.creator_id` |

`aani_media_path` يوحّد المسار قبل المقارنة: يحذف `?query` و`#fragment`، ويحذف
مقاطع تحويلات `tr:`، ويحذف `ik-thumbnail.jpg` الأخير (فتُقاس المصغّرة بصلاحية
الفيديو نفسه). المقارنة بالتساوي لا بـ`LIKE`.

### 6.6) غلاف فيديو المنشور — أين يُحفظ وكيف يُقرأ

- عند النشر يُرفع الغلاف إلى ImageKit ويُحفظ رابطه في مكانين: `media_assets.poster_url`
  (سجل الوسائط) ووسم `{kind:'cover', label:'غلاف', href}` داخل `posts.post_metadata`.
  `Shell.tsx` يكتب الوسم دائماً، ويكتب سجل `media_assets` بعد الرفع و«فشله لا يعطّل النشر».
- **فرع الغلاف موجود في ترحيل تصحيحي مستقل: `20270208000000_post_cover_media_access.sql`.**
  لم يُعدَّل `20270207000000` لأنه سبق دمجه وتطبيقه على الإنتاج، وتعديل ملف مطبَّق
  لا يضمن إعادة تنفيذه. الترحيل الجديد يعيد بناء `aani_can_read_media_object` بنفس
  أفرع `20270207000000` وحراسها، ويضيف فرع الغلاف وحده.
- الآن يُقبل الغلاف عبر فرع مستقل: مطابقة `href` بعد التطبيع + `aani_can_read_post`
  + الملكية (`= post.user_id`). فلا يُفتح غلاف منشور خاص أو محذوف، ولا غلاف حساب
  آخر مدسوس في `post_metadata` منشور عام.
- **حل بديل مُقيَّم ولم يُطبَّق:** مصغّرة ImageKit المشتقة `<video>/ik-thumbnail.jpg`.
  مقبولة صلاحياً لأن `aani_media_path` يطبّعها إلى مسار الفيديو فيمرّ فرع المنشورات،
  لكنها تعتمد على ميزة thumbnails للفيديو في ImageKit (مستخدمة اليوم في `ReelSlide`
  فقط) وتضيف طلباً لكل فيديو في الفيد، و404 منها يعطي صورة مكسورة. البديل المعتمد
  هو `post_metadata` لأنه مصدر الحقيقة المحفوظ مع المنشور.
- **بيانات قديمة:** منشورات فيديو لها وسم `cover` بلا `media_assets.poster_url`
  صارت تُخدم بلا تغيير في البيانات. الاستعلام 9ب في نهاية الترحيل يسردها للفحص.

### 6.7) ما بقي مفتوحاً بعد الترحيل (فشل مغلق، لكنه يعني فقدان عرض)

1. **ملفات رُفعت قبل التفعيل تبقى عامة.** لا شيء يسحبها إلا Restricted access
   على مستوى الحساب أو إعادة الرفع.
2. **صفوف `sounds` التي `creator_id` فيها فارغ** لم تعد تُوقَّع (الملكية لا
   تطابق `null`). راجعها قبل التفعيل، وإلا توقف تشغيلها.
3. **معاينة ستوري محذوفة** لا تُخدم: الربط يتطلب صف `stories` موجوداً. لم يُفتح
   استثناء بديل لأن ذلك يحتاج إثباتاً موثوقاً محفوظاً من الخادم غير موجود اليوم.
4. **`avatar_url` و`cover_url`** تبقى معلومة عامة لكل مسجّل (كما في
   `20270206000000`)، لكن بشرط أن يكون الملف من رفع صاحب الملف نفسه.
5. **bucket `aani-media`** (إن أُنشئ) ما زال عاماً؛ حمايته مسار منفصل في
   `APPLY_MANUALLY_20270206000000_media_bucket_private.sql`.
6. **تسخين كاش الصوت** (`warmAudioCache`/`warmPreviewClip`) يطلب الرابط الخام
   مسبقاً؛ فشله لا يكسر التشغيل لأن التشغيل نفسه يستخدم رابطاً موقّعاً.

### 6.8) خطوات يدوية في ImageKit (لا تُنفَّذ من الكود)

1. التحقق أولاً بملف تجريبي واحد: ارفعه خاصاً، وأكّد أن رابطه بلا توقيع يُرجع 401،
   وأن رابط `/api/media/imagekit-sign` بحساب مصرّح يُرجع 200.
2. تفعيل **Restrict unsigned URLs** للصور والفيديو إن أردت حماية الملفات القديمة
   أيضاً (يؤثر على كل الملفات فوراً).
3. تفعيل `VITE_IMAGEKIT_SIGNED_URLS=true` بعد نشر الكود الحالي، ثم
   `VITE_IMAGEKIT_PRIVATE_UPLOADS=true` و`IMAGEKIT_SIGNED_URLS_ENABLED=true`
   و`IMAGEKIT_PRIVATE_UPLOADS=true` بعد التأكد من العرض.
4. مراقبة سجل الخادم لرسائل `ImageKit sign: media access check failed` — ظهورها
   يعني أن نوع وسيط ما ما زال خارج تغطية الدالة.


## 8) وسائط المجتمع والحساب المعطّل — ما تم اختباره فعلاً وما لم يُختبر

### 8.1 ما تم اختباره فعلياً (داخل PostgreSQL، ترحيل `20271210000000` + `aani_media_suspension_gate.test.sql`)

| الواجهة | ما تُثبته القاعدة | الاختبار |
|---|---|---|
| القراءة (`GET /storage/v1/object/...`) | bucket `aani-media` صار `public = false`، والقراءة تُحسم بسياسة `storage.objects` عبر البوابة | حساب طبيعي: 2 صف `storage.objects` و2 صف `media_assets`؛ **معطّل: صفر صفوف** |
| القراءة العامة (`/object/public/...`) | لا مسار يعمل بلا سياسة: الـbucket خاص، فلا تُخدم الصورة للعموم | `anon` لا ينفّذ البوابة ولا يقرأ صفاً |
| الرابط الموقّع | قائمة الصفوف التي تُوقَّع هي نفسها المحكومة بالبوابة | المعطّل: صفر صفوف ⇒ لا كائن ليُوقَّع |
| مرفق الطعن | استثناء مقصود: مرفق الطعن في bucket `appeal-attachments` يبقى مقروءاً لصاحبه | المعطّل يقرأ مرفقه وحده بعد تعطيله |
| قبول الطعن | عودة القراءة بعد `state = 'star'`/قبول الطعن | بعد القبول: القراءة تعود (صفوف الوسائط ومرفقه) |
| فشل التحقق | `aani_assert_not_suspended()` تُغلق عند تعذّر التحقق (fail-closed) | مُثبت في `aani_suspension_definer_guard.test.sql` |

### 8.2 ما لم يُختبر — بصراحة

- **الرفع** (`POST /storage/v1/object/...`) لم يُختبر عبر HTTP، ولم تُختبر سياسة `INSERT` على `storage.objects` للحساب المعطّل. المُثبت هو **القراءة** فقط. المخاطرة المتبقية: قد يظل الحساب المعطّل قادراً على رفع ملف إلى مجلده ما دامت سياسة الإدراج لا تفحص التعطيل.
- **استجابة HTTP نفسها** (رمز 400/401/403، ورؤوس `cache-control`) لم تُختبر: يخدمها Storage API، ولا توجد خدمة Storage في هذه البيئة (PostgreSQL وحده).
- **إصدار الروابط الموقّعة** (`POST /storage/v1/object/sign/...`) لم يُختبر: التوقيع يُصدره Storage API لا Postgres. المُثبت أن الصفوف غير مرئية ⇒ لا شيء ليُوقَّع.
- **رابط ImageKit الموقّع** من مسار `/api/media/imagekit-sign` مُختبر فعلياً عبر HTTP (7 حالات في `imagekitSign.integration.test.ts`): حساب طبيعي 200 وتوقيع HMAC‑SHA1 قابل للتحقق؛ معطّل 403 بلا `url` وبلا توقيع ولا رابط عام/خام؛ بوابة غير مثبّتة ⇒ 403 (fail-closed)؛ بعد قبول الطعن ⇒ 200؛ جلسة غير صالحة 401؛ ImageKit غير مهيّأ 503؛ مسار غير صالح 400.

### 8.3 إعداد ImageKit المطلوب (لم يُتحقق منه من هنا)

لمنع الروابط غير الموقّعة، يُطلب ضبط أحد الإعدادين في لوحة ImageKit:

1. **إعداد الحساب:** Settings → *Restrict unsigned URLs* (أو *Block unsigned URLs*) بقيمة **مفعّل** — يمنع كل رابط بلا `ik-t`/`ik-s` على مستوى الحساب.
2. **إعداد الملف:** رفع بـ `isPrivateFile: true`، أو تحديد *Restricted access* على الملف في Media Library.

يجب أيضاً ضبط `VITE_IMAGEKIT_SIGNED_URLS=true` في بناء الواجهة و`IMAGEKIT_URL_ENDPOINT`/`IMAGEKIT_PRIVATE_KEY` في خادم API.

**لم أتحقق من تفعيل أي منهما**: لا صلاحية على لوحة ImageKit من هنا، ولا بيانات اعتماد. حتى يُفعَّل أحدهما، تبقى روابط `https://ik.imagekit.io/<id>/<path>` القديمة قابلة للفتح لمن يعرفها، والتوقيع الجديد لا يبطلها.


## 9) رفع وسائط المجتمع والحساب المعطّل (ترحيل `20271211000000`)

أُغلقت ثغرة الرفع: كانت بوابة التعطيل على **القراءة** وحدها، فيظل الحساب المعطّل قادراً على الإدراج في `storage.objects` و`media_assets`.

- `aani_media_suspended_upload_block` — سياسة **restrictive FOR INSERT** على `storage.objects` لـ`authenticated`: `bucket_id <> 'aani-media' or not aani_current_account_suspended()`. الـbucket الآخر (ومنه `appeal-attachments`) لا يمسّه الحارس، فيبقى تقديم الطعن ممكناً.
- `aani_block_suspended_insert` — restrictive FOR INSERT على `public.media_assets` ترفض المعطّل.
- الحارسان **يُضافان** إلى السياسات القائمة (AND) ولا يُلغيانها.

اختبار `aani_media_suspension_gate.test.sql` §6: المعطّل ← `denied` في `aani-media` وفي `media_assets`، و`inserted` لمرفق طعنه؛ الحساب العادي ← `inserted` في مجلده و`denied` في مجلد غيره؛ وبعد رفع التعطيل يعود الرفع.

**حدود صريحة**: الرفع الفعلي في التطبيق يذهب إلى **ImageKit** مباشرة لا إلى Storage، فهذا الحارس يحمي مسار Storage وحده. منع الرفع إلى ImageKit نفسه يحتاج تحققاً في إعداداته (أو رفضاً في خادم التوقيع)، ولم يُنفَّذ هنا.
