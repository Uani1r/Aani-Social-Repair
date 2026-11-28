# تأخر إشعارات الرسائل — السبب الجذري والإصلاح

## 1. العَرَض (كما ورد)

iPhone، Chrome وSafari مفتوحان: الرسالة تصل، وإشعارها يصل متأخراً أو متراكماً،
وبنص عام «رسالة جديدة / لديك رسالة جديدة».

## 2. السبب الجذري — بدليل الكود

ملاحظة صريحة أولاً: **لم أتمكن من قراءة بيانات الإنتاج** (الطوابع الزمنية،
`cron.job`، سجل الدالة). مفتاح Supabase Management API المربوط في هذا الشات
مرفوض، وأداة القراءة تحتاجه. لذلك كل ما يلي دليل كود ومستندات، وليس قياساً
حياً — والاستعلامات اللازمة للقياس مذكورة في القسم 6 لتنفيذها من المالك.

وأضيف صراحةً: **لم أتحقق بنفسي** من وجود `pg_net` في المشروع، ولا من القيمتين
في Vault. الأسماء الفعلية التي أبلغني بها المالك — ولم أقرأها أنا — هي
`project_url` و`push_worker_secret`، والترحيل يستخدمها وحدها. كل نداء على إدارة
Supabase ما زال يعود مرفوضاً بالمفتاح الحالي (§9)، فلا أسماء تُقرأ ولا قيم تُرى
ولا SQL يُطبَّق. لذلك الإرسال الفوري **غير مفعّل** بهذا الترحيل وحده، ولا يُدّعى
أنه يعمل في الإنتاج.

### أ. الإرسال الطبيعي ينتظر دورة استدعاء خارجية

- `public.notification_outbox` يُملأ **داخل معاملة الرسالة نفسها**:
  `20270312000002_notification_push_outbox_triggers.sql` → trigger
  `aani_enqueue_push_outbox` بعد إدراج `public.messages` (السطر 190).
- **لا شيء في القاعدة يبدأ معالجة هذا الصف.** البحث في كل الترحيلات عن
  `cron.schedule` يجد جدولتين فقط، ولا واحدة منهما للـPush:
  `aani-expired-message-cleanup` (`* * * * *`) و`aani-expired-media-cleanup`
  (`17 3 * * *`). لا يوجد أي `pg_net` ولا `net.http_post` ولا trigger ينادي
  العامل.
- العامل `push-outbox` يُستدعى من **خارج القاعدة**:
  `docs/PUSH_OUTBOX_DEPLOYMENT_AR.md` §الجدولة يوثّق `curl -X POST .../functions/v1/push-outbox`
  «كل دقيقة (أو كل 30 ثانية)»، والصفحة نفسها تقول «لا جدولة (Cron) مفعّلة».
- لذلك زمن الوصول الطبيعي = **دورة الاستدعاء الخارجي** + زمن العامل نفسه
  (حجز، إرسال FCM لكل جهاز). أي دورة 1–5 دقائق تعني تأخراً بهذا المقدار لكل
  رسالة، وهو ما يفسّر «متأخرة أو متراكمة».

### ب. مضاعِفات التأخير المؤكدة في الكود

- **إعادة المحاولة تُضاعف الانتظار**: `backoffSeconds` = 60s ثم 120s ثم 240s
  (سقف ساعة)، و`completeOutbox` بالحالة `failed` مع تأخير يعيد المهمة
  `pending`؛ فأي فشل مؤقت (408/429/5xx/انقطاع) يؤجل الإشعار دقيقة كاملة على
  الأقل. وغياب أي جهاز نشط يعيد الجدولة بالسياسة نفسها (`no_active_devices`).
- **قفل الحجز دقيقتان**: عامل بدأ ولم يُنهِ يترك المهمة `processing` حتى
  انتهاء القفل (`p_lock_ttl` = 2 minutes) قبل أن يلتقطها عامل آخر.
- **الحد الأدنى للمعالجة**: `TASK_LIMIT = 10` مهام لكل نداء، فإن تراكمت رسائل
  كثيرة في دورة واحدة تأخر ما بعدها دورة أخرى.

### ج. الصفحة المفتوحة: لا معالج أصلاً

- `src/lib/pushNotifications.ts` يستدعي `getToken` و`isSupported` فقط.
- البحث في كل `src` عن `onMessage` **لا يجد أي نتيجة**. Firebase يسلّم رسالة
  push إلى الصفحة وحدها ما دامت مرئية ولا يمرّ بها عامل الخدمة، فبلا `onMessage`
  لا يُعرَض إشعار في هذه الحالة — يبقى الإشعار غائباً حتى تصبح الصفحة مخفية
  (وعندها يعرضه عامل الخدمة برسالة أحدث). مع Chrome وSafari مفتوحين على
  الجهاز نفسه، هذا يجعل جزءاً من التجربة «متأخراً أو ناقصاً» بلا سبب في FCM.

### د. المحتوى

`buildFcmMessage` يبني `title`/`body`/`url` من النوع: للرسالة «رسالة جديدة»
و«لديك رسالة جديدة» ورابط `/messages/<sender_id>` — لا نص رسالة ولا بيانات
خاصة. لا يحتاج هذا تغييراً في هذه المهمة.

## 3. جدول المراحل (ما يمكن قياسه وما لا يمكن)

| المرحلة | وقت الحدث | بدء المعالجة | انتهاء المعالجة | التأخير | مصدر البيانات |
|---|---|---|---|---|---|
| إنشاء الرسالة وصف الـOutbox | داخل معاملة الرسالة | نفسه | نفسه | ~0 | trigger `aani_enqueue_push_outbox` (كود) |
| التقاط المهمة | `created_at` | `locked_at` | — | = دورة الاستدعاء | `notification_outbox.locked_at - created_at` — **غير مقيس** (see §6) |
| إرسال FCM | `locked_at` | — | `sent_at` / `provider_message_id` | زمن العامل | `notification_outbox.sent_at` — **غير مقيس** |
| استقبال Push في العامل | — | — | — | — | **غير مقيس** (يحتاج سجل عامل الخدمة على الجهاز) |
| عرض الإشعار | — | — | — | — | **غير مقيس** بلا `onMessage` سابق؛ الآن يُسجَّل محلياً في وحدة التشخيص |

لا صف في هذا الجدول بزمن «مخترع»: الأعمدة المقيسة من القاعدة تنتظر تنفيذ
الاستعلامات في §6.

## 4. الإصلاح

### أ. إرسال فوري عند إنشاء المهمة (مسار آمن، غير حاجب)

`supabase/migrations/20270315000000_push_outbox_immediate_dispatch.sql`
(**لم يُطبَّق**): trigger بعد الإدراج في `notification_outbox` ينادي العامل عبر
`pg_net` (`net.http_post`) بلا انتظار:

- `pg_net` يضع الطلب في طابور داخلي ويعود فوراً → **لا يُبطئ حفظ الرسالة
  ولا يُفشله** إن تعطلت الدالة أو الشبكة.
- الإعدادان من **Vault** بأسمائهما الفعلية (`project_url` و
  `push_worker_secret`) — لا سرّ في الترحيل ولا في المستودع.
- **تحقق العنوان قبل أي إرسال** (وإلا لا يُرسل السرّ إطلاقاً). المقبول هو
  مشروع الإنتاج `auqqqwfjxrxizlmeweka` وحده، بأحد أربعة نصوص بالضبط: عنوانه
  الأساسي أو عنوان دالته، بشرطة أخيرة أو بلا. المرفوض كل ما عداه: مشروع Supabase
  آخر ولو كان صحيح الصياغة (`https://anotherproject.supabase.co`)، وأي مضيف
  (`https://evil.example`، `https://supabase.co.evil.example`)، و`http`،
  والحروف الكبيرة، وuserinfo (`user:pass@`)، وأي منفذ (`:8443`)، وأي query
  (`?`) أو fragment (`#`)، وأي مسار آخر أو تكرار للمسار، وأي مسافات محيطة. عند
  الرفض: لا طلب، ولا يُرسل `push_worker_secret` إلى أي عنوان، والمهمة تبقى
  `pending` ويكملها Cron.
- **لا `btrim`**: المسافات المحيطة لا تُقبل بصمت، بل تُرفض (لا تطابق)، فالقيمة
  تُترك كما هي. والسرّ يُستخدم كما هو (مسافة زائدة فيه تعني 401 من العامل، لا
  ضرر).
- **العنوان النهائي ثابت لهذا المشروع**:
  `https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox`، ولا
  يُبنى من نص الإعداد.
- **لماذا معرّف صريح لا مشتق**: لا توجد طريقة موثوقة لاشتقاق معرّف المشروع من
  داخل القاعدة — Supabase المُدار لا يوثّق `current_setting` يحمل المعرّف أو
  عنوان المشروع، و`vault.secrets` هو نفسه ما نتحقق منه (دوران). لذلك يُثبَّت
  المعرّف صريحاً كما في `deploy-account-functions.sh` (PROJECT_REF)
  و`src/lib/supabase.ts` (FALLBACK_SUPABASE_URL)، وهذا الترحيل **خاص بمشروع
  الإنتاج**: لو انتقل المشروع يُعاد كتابته، ولو طُبِّق على مشروع آخر سيتخطى كل
  إدراج بهدوء (فشل آمن، ويكمل Cron).
- بلا `pg_net` أو بلا الإعدادين: لا شيء يحدث (المهمة تُحفظ، ويكملها Cron).
- كل الحارس داخل `exception`: أي فشل لا يُفشل الإدراج.
- لا تغيير في الحالات ولا في منع التكرار: العامل الفوري وCron يتقاسمان
  `aani_claim_notification_outbox` (`FOR UPDATE SKIP LOCKED`)، وصفوف التسليم
  فريدة `(outbox_id, device_token_id)` ولا تُرسل إلا `pending`، فالمهمة لا
  تُرسل مرتين عند تداخل المسارين.

**لماذا `pg_net` وليس شيئاً آخر:** نداء Edge Function من PL/pgSQL لا يمكن أن
يكون متزامناً بلا `pg_net`؛ و`http` extension غير متاح في Supabase المُدار،
و`supabase_functions.http_request` يحتاج ضبط Webhook من اللوحة (تغيير إعداد
إنتاجي). `pg_net` هو المسار المدعوم لهذا الغرض داخل Supabase، ويبقى النداء
غير حاجب.

### ب. الصفحة المفتوحة

- `src/lib/pushForeground.ts` (جديد): بناء إشعار الصفحة من نفس حقول
  `data`، وجهة داخلية فقط، وحارس تكرار (دقيقة/20 بصمة) كما في عامل الخدمة،
  و`shouldShowForeground` (مرئية + إذن ممنوح فقط) ونتيجة صريحة
  (`shown`/`skipped-*`/`failed`).
- `src/lib/pushNotifications.ts`: ربط `onMessage` مرة واحدة بعد نجاح رمز FCM.
  أي فشل في الربط لا يُفشل تسجيل الجهاز ولا إشعارات الخلفية. FCM لا يسلّم
  الرسالة إلى العامل والصفحة معاً، فلا إشعار مزدوج من المسارين.
- **إعادة فتح التطبيق**: الربط داخل `registerPushNotifications` وحده لا يكفي —
  رمز FCM يبقى محفوظاً من جلسة سابقة، والتسجيل لا يُنفَّذ إلا من زر التفعيل.
  لذلك `attachForegroundNotificationsOnStartup` (جديد في الملف نفسه) يُعيد الربط
  عند كل تحميل صفحة، بلا طلب إذن وبلا تسجيل عامل خدمة وبلا تسجيل رمز جديد،
  وبشرط `shouldAttachForegroundOnStartup`: إعداد Firebase مكتمل، وإذن ممنوح،
  وعامل خدمة مسجَّل مسبقاً، ولا ربط قائم في هذه الصفحة — فلا معالج مكرر ولا
  إشعار مزدوج. `src/App.tsx` يناديه مرة واحدة عند الإقلاع، وفشله لا يمسّ شيئاً.
- **معنى `shown`**: نجاح نداء العرض (`registration.showNotification` حُلّ بلا
  خطأ) فقط. ليس دليلاً على أن المستخدم رأى الإشعار، ولا على وصول Push من FCM،
  ولا على أن النظام لم يجمعه مع تنبيه آخر. الاختبارات تثبت هذا المعنى وحده.
- `src/firebase-cdn.d.ts`: تعريف `onMessage` لوحدة Firebase من CDN.

### ج. قياس التأخير في السجل (بلا محتوى)

- `_shared/pushOutbox.ts`: `OutboxTask.createdAtMs` و`taskAgeMs(task, now)`،
  ويُسجَّل `task_age_ms` في سجل المهمة: يقيس **تأخر العامل** وحده (من إنشاء
  المهمة إلى معالجتها)، منفصلاً عن زمن FCM.
- `push-outbox/index.ts`: تمرير `created_at` من صف المهمة إلى `createdAtMs`.

## 5. Cron: قبل وبعد

| | قبل | بعد |
|---|---|---|
| جدولة Push داخل القاعدة | لا يوجد أي `cron.schedule` لعامل الإرسال | **لم تُضف** (الترحيل الجديد trigger لا جدولة) |
| جدولة خارجية | `curl` كل دقيقة/30 ثانية (موثّقة)، ووظيفة `push-outbox-every-minute` (أبلغ عنها المالك) | **دون تغيير** — تبقى مسار استرداد للمهام غير المُرسلة والفاشلة والعالقة |
| مسار الإرسال الطبيعي | دورة الاستدعاء الخارجية | trigger فوري عند الإدراج — **غير مفعّل**: الترحيل غير مطبَّق، واسمَا Vault غير مؤكدين (§9) |

لم أغيّر جدول Cron ولا أضفت جدولة: التقليل وحده لا يفي بالشرط، والتغيير
الفعلي هو بدء المعالجة عند إنشاء المهمة.

## 6. القياس على الإنتاج — ينفّذه المالك (لم أستطع)

مفتاح Supabase Management API في هذا الشات مرفوض. الاستعلامات (قراءة فقط):

```sql
-- 1) هل توجد جدولة للعامل، وما دورتها وآخر تشغيل؟
select jobid, jobname, schedule, active, left(command, 120) as command from cron.job order by jobname;
select jobid, jobname, status, start_time, end_time, left(return_message, 120) as message
from cron.job_run_details order by start_time desc limit 20;

-- 2) تأخر العامل الفعلي: من إنشاء المهمة إلى التقاطها وإلى الإرسال
select id, event_type, status, attempts,
       created_at, available_at, locked_at, sent_at,
       round(extract(epoch from (locked_at - created_at))::numeric, 2) as claim_delay_s,
       round(extract(epoch from (sent_at - created_at))::numeric, 2) as sent_delay_s,
       left(coalesce(last_error, ''), 80) as last_error
from public.notification_outbox order by created_at desc limit 20;

-- 3) هل الدالة منشورة، وأي إصدار؟
--    من اللوحة أو: supabase functions list
```

## 7. المخاطر والقيود

- **`pg_net` غير مؤكد في المشروع**: الترحيل يتحقق منه في وقت التنفيذ
  (`pg_proc`) ويتخطى بهدوء إن غاب، فلا يظهر الخطأ إلا بمقارنة `claim_delay_s`
  قبل/بعد. إن غاب `pg_net`، البديل هو Webhook من لوحة Supabase
  (`notification_outbox` → `push-outbox`) وهو تغيير إعداد إنتاجي يحتاج موافقة.
- **الترحيل مثبّت على مشروع واحد**: `project_url` لا يُقبل إلا لمشروع الإنتاج،
  فأي قيمة أخرى — ولو كانت مشروع Supabase صحيحاً آخر — تُرفض بلا إرسال. الثمن:
  لو انتقل المشروع إلى معرّف جديد فلا إرسال فوري حتى يُعاد كتابة الترحيل، وهو
  فشل آمن (Cron يكمل)، لا إرسال إلى مشروع آخر.
- **النداء الفوري لا يعني وصولاً**: قبول FCM لا يُثبت وصول Push ولا ظهوره.
  القياس الحقيقي يحتاج حدثاً من عامل الخدمة (أداة التشخيص تسجّله).
- **التزامن**: العامل الفوري والاحتياطي آمنان لأن الحجز `SKIP LOCKED` وصفوف
  التسليم فريدة، لكن هذا لا يمنع أن يفتح كلٌّ منهما نداءً منفصلاً — لا ضرر:
  كل مهمة تُحجز مرة واحدة.
- **iOS**: التأخر قد يأتي أيضاً من النظام (تجميع Push، توفير الطاقة، إغلاق
  Safari). لا يُدَّعى ضمان ظهور خلال ثانيتين.
- **الصفحة المفتوحة**: الإشعار يُعرض عبر تسجيل عامل الخدمة؛ بلا عامل خدمة
  نشط يعود `failed` ولا يدّعي العرض.

## 8. ما يحتاج اختباراً فعلياً على iPhone

1. إشعار رسالة بـChrome مغلق وSafari مغلق، مع قياس `task_age_ms` و
   `claim_delay_s` و`sent_delay_s` قبل الترحيل وبعده.
2. إشعار رسالة والصفحة مرئية (Chrome أو Safari): يظهر إشعار من الصفحة مرة
   واحدة، ولا يتكرر عند فتح التطبيق.
3. رفض إذن الإشعارات: لا كسر للتطبيق ولا للتسجيل.
4. رسالتان متتاليتان لنفس المحادثة: إشعاران مستقلان (لا يُحجب الثاني بوسم
   المحادثة).
5. حساب بجهازين: كلاهما يستقبل، ولا يتكرر على أي منهما.


## 9. التحقق على الإنتاج: حاجز معلن وخطوات التفعيل

**ما جرى محاولته:** استعلام قراءة فقط على مشروع `ani-social`
(`auqqqwfjxrxizlmeweka`) يسأل عن `net.http_post` في `pg_proc` وعن اسمَي السرّين
في `vault.secrets` (الأسماء وحدها، بلا قيم، وبلا أي SQL يُطبَّق).

**النتيجة:** كل نداء على إدارة Supabase يعود:

```
Supabase Management API did not accept its key.
```

لذلك، ولا شيء غير ذلك:

- **`pg_net` غير متحقق**: لم يُقرأ `pg_proc`، فوجود `net.http_post` في هذا
  المشروع افتراض لا دليل.
- **قيمتا الإعدادين غير متحققين**: لم يُقرأ `vault.secrets`، فوجود
  `project_url` و`push_worker_secret` غير معلوم. الأسماء مأخوذة من إبلاغ
  المالك، لا من قراءة.
- **الإرسال الفوري غير مفعّل**: الترحيل `20270315000000` **لم يُطبَّق**، ولو
  طُبِّق بلا `pg_net` أو بلا الإعدادين فسيتخطى كل إدراج بهدوء كما صُمِّم.
- **`cron.job` غير مقروء**: لذلك «لا جدولة داخل القاعدة» في §2 دليل كود
  (لا `cron.schedule` في أي ترحيل)، لا قراءة إنتاج. الوظيفة
  `push-outbox-every-minute` التي أبلغ عنها المالك **لم تُلمس** وتبقى مسار
  الاسترداد للمهام غير المُرسلة والفاشلة والعالقة.

### تحقق قراءة فقط (SQL Editor، بلا أي قيمة سرّ)

```sql
-- pg_net: التمديد والدالة التي يفحصها الترحيل
select extname, extversion from pg_extension where extname = 'pg_net';

select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args
from pg_proc as p
join pg_namespace as n on n.oid = p.pronamespace
where n.nspname = 'net' and p.proname = 'http_post';

-- الإعدادان: الأسماء وحدها (لا قيم ولا أطوال)
select name from vault.secrets
where name in ('project_url', 'push_worker_secret') order by name;

select name from vault.decrypted_secrets
where name in ('project_url', 'push_worker_secret') order by name;

-- هل project_url أحد النصوص المقبولة الأربعة لمشروع الإنتاج؟
select (decrypted_secret in (
          'https://auqqqwfjxrxizlmeweka.supabase.co',
          'https://auqqqwfjxrxizlmeweka.supabase.co/',
          'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox',
          'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox/'
        )) as accepted_value
from vault.decrypted_secrets where name = 'project_url';

-- مطابقة السرّ بقيمة العامل: تُلصق القيمة هنا فقط، والنتيجة true/false بلا طباعة
select (decrypted_secret = 'REPLACE_WITH_PUSH_WORKER_SECRET') as secret_matches
from vault.decrypted_secrets where name = 'push_worker_secret';

-- Cron: الوظيفة ودورتها وحالتها وآخر تشغيل
select jobid, jobname, schedule, active from cron.job order by jobname;

select jobid, jobname, status, start_time from cron.job_run_details
order by start_time desc limit 10;

-- هل الترحيل مسجَّل؟ (قبل التطبيق يتوقع: لا صف)
select version, name from supabase_migrations.schema_migrations
where version = '20270315000000';
```

### خطوات التفعيل (ينفّذها المالك، بهذا الترتيب)

1. **مفتاح إدارة جديد** ليُقرأ `pg_proc` و`vault.secrets` (أسماء فقط) و
   `cron.job`، أو تنفيذ الاستعلامات أعلاه من SQL Editor مباشرة.
2. **التأكد من `pg_net`**: `Database → Extensions → pg_net` مفعّل. إن لم يكن،
   تفعيله تغيير إعداد إنتاجي يحتاج موافقة صريحة — والبديل Webhook من اللوحة
   (`notification_outbox` → `push-outbox`).
3. **مطابقة القيمتين بلا طباعة**: `project_url` = عنوان مشروع الإنتاج
   `https://auqqqwfjxrxizlmeweka.supabase.co` (أو عنوان دالته، بشرطة أخيرة أو
   بلا)، و`push_worker_secret` = **نفس** قيمة `PUSH_WORKER_SECRET` في بيئة
   الدالة. أي قيمة أخرى لعنوان المشروع يرفضها الترحيل ويتخطى الإرسال، وأي سرّ
   مختلف يعيد 401 من العامل، وتكملها `push-outbox-every-minute` كما اليوم.
4. **تطبيق الترحيل يدوياً** بعد المراجعة والموافقة:
   `supabase/migrations/20270315000000_push_outbox_immediate_dispatch.sql`
   (قابل لإعادة التنفيذ: `create or replace` و`drop trigger if exists`).
5. **القياس قبل/بعد** بـ`claim_delay_s` و`sent_delay_s` و`task_age_ms` (§6).
   بلا خطوة 2 و3 لا يتغير شيء، وهذا متوقع لا خلل.

## 10. الاختبارات الآلية: ما تُثبته وما لا تُثبته

| ما تُثبته | أين |
|---|---|
| بناء إشعار الصفحة من `data` ثم `notification`، ووجهة داخلية فقط، وبصمة منع التكرار | `src/lib/pushForeground.test.ts` |
| لا عرض بلا إذن أو والصفحة مخفية، وعرض واحد لكل حدث، وحدثان في المحادثة نفسها يظهران | `src/lib/pushForeground.test.ts` |
| `show` الذي يعيد false أو يرمي يُعلن `failed`، و`shown` = نجاح النداء وحده | `src/lib/pushForeground.test.ts` |
| إعادة الربط عند الفتح: كل شرط مطلوب، ولا طلب إذن ولا تسجيل جديد، ولا ربط ثانٍ | `src/lib/pushForeground.test.ts` |
| عمر المهمة (`task_age_ms`) يقيس تأخر العامل وحده، وسجل المهمة بلا محتوى ولا رمز | `supabase/functions/tests/push-outbox.test.ts` |
| trigger بعد الإدراج، وطلب واحد لكل مهمة، و`task_id` و`source`، والسرّ في الترويسة، والمهلة 5000 | `supabase/tests/push_outbox_immediate_dispatch.test.sql` |
| تحقق العنوان: مشروع الإنتاج وحده (`anotherproject.supabase.co` مرفوض)، وبلا userinfo أو منفذ أو query أو fragment أو مسار آخر، وبلا مسافات محيطة (لا btrim) — والرفض لا يُرسل شيئاً ولا يضع السرّ في أي ترويسة | `supabase/tests/push_outbox_immediate_dispatch.test.sql` (33 حالة سلبية) |
| منع التكرار لا يُنشئ طلباً لمهمة لم تُحفظ | `supabase/tests/push_outbox_immediate_dispatch.test.sql` |
| حجز واحد لكل مهمة، وعدم إنهاء عامل لمهمته، والمهمة المنتهية لا تُحجز، وإعادة الجدولة لا تُحجز قبل موعدها | `supabase/tests/push_outbox_immediate_dispatch.test.sql` |
| غياب `pg_net`، وغياب الإعدادين، ونقص `push_worker_secret`، ونقص `project_url`، وعنوان مشروع غير صالح، وغياب Vault، وفشل إنشاء الطلب: الإدراج ينجح والمهمة تبقى `pending` والـtrigger يبقى | `supabase/tests/push_outbox_dispatch_skipped.test.sql` × 7 سيناريوهات |

**ما لا تُثبته، ويحتاج جهازاً:**

- **عدم الانتظار الحقيقي**: البديل في CI يسجّل ويعود فوراً، وpg_net نفسه طابور
  داخلي لا يُقاس من هنا. المثبت أن الدالة تنادي `net.http_post` فقط ولا تقرأ أي
  ردّ (`http_collect_response`/`http_get`/`http_delete`/`pg_sleep` ممنوعة في
  مصدر الدالة). سلوك pg_net الحقيقي يظهر بالقياس على الإنتاج (خطوة §9.5).
- **وصول Push إلى الجهاز وظهوره**: يحتاج iPhone/Safari، و`shown` لا يعني وصولاً.
- **`pg_net` وVault في المشروع**: غير متحققين أصلاً (§9)، ولا تدّعي الاختبارات
  غير ذلك.
