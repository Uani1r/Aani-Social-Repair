# حذف أداة «فحص نظام الإشعارات» بالكامل

هذه الأداة وحدة مستقلة (Standalone Module). لا يعتمد عليها إنشاء الرسائل ولا
إرسال الإشعارات ولا استقبالها ولا عرضها. الحذف لا يحتاج أي تغيير في منطق
الإشعارات الأساسي، ولا في جداول `device_tokens` / `notification_outbox` /
`notification_outbox_deliveries`، ولا في Firebase أو Render.

## 1. نقاط الربط الاختيارية (كل ما يلمس ما هو خارج المجلد)

| # | الملف | ما أُضيف | لماذا |
|---|---|---|---|
| 1 | `src/App.tsx` | كتلة `import.meta.glob` + مكوّن `NotificationDiagnosticsRoute` + `<Route path="/admin/notification-diagnostics">` | مسار الصفحة. `import.meta.glob` يعني أن حذف المجلد لا يُفشل البناء: المجموعة تصبح فارغة ويُعرض «الأداة غير موجودة». |
| 2 | `src/pages/AdminSandbox.tsx` | رابط `<a href="/admin/notification-diagnostics">` داخل ترويسة لوحة الإدارة | الوصول إلى الصفحة من لوحة الإدارة. |
| 3 | `package.json` (سكربت `test:unit`) | مسار `./src/modules/notification-diagnostics/diagnostics.test.ts` | تشغيل اختبارات الأداة في CI. |
| 4 | `.env.example` و`Dockerfile` و`render.yaml` | سطر `VITE_AANI_NOTIFICATION_DIAGNOSTICS` (false افتراضياً) | يمنع تحميل الوحدة وتشغيلها من التطبيق حين يُعطَّل، ولا يمنع إنشاء ملفها المنفصل في البناء. ليس وسيلة حماية: الحماية تحقق مسؤول في الخادم. |
| 5 | `public/firebase-messaging-sw.js` | كتلة محروسة واحدة + تسجيل الاستقبال والعرض والضغط، وحقل `diag_id` داخل `data` الإشعار | تسجيل وصول Push وعرض الإشعار والضغط عليه داخل IndexedDB، وربط الضغط بالتشغيل الصحيح. تعمل فقط عند وجود `data.diag_id`، وأي إشعار عادي لا يمرّ بها. كل كتابة تُنتظر مع وعد معالجة الحدث. |
| 6 | `.github/workflows/ci.yml` | خطوة `Unit tests @workspace/aani-social (notification diagnostics)` | تشغيل اختبارات الوحدة في CI (قائمة CI يدوية، لا تقرأ `test:unit`). |
| 7 | `src/modules/notification-diagnostics/edge/notification-diagnostics-test.ts` | مصدر دالة Edge اختيارية **غير منشورة**، ومستثنى من `tsc` في `tsconfig.json` | اختبار Push حقيقي إلى جهاز المسؤول المصرح به. لا تعمل ما دامت غير منشورة، وتظهر الحالة `UNSUPPORTED`. |
| 8 | موارد Supabase في `sql/notification_diagnostics.sql` | 3 جداول (`notification_diagnostic_admins` و`_runs` و`_events`) + 5 دوال + سياسات RLS، ومنها تصحيح صلاحيات تنفيذ الدوال (ACL) | **مطبَّقة بالفعل على مشروع الإنتاج `ani-social`**. هي مصدر قراءة المهام والجدولة وحفظ التقارير مركزياً، وحذفها قرار مستقل بعد مراجعة (القسم 3.7). |

## 2. التعطيل الفوري بلا حذف

أزل قيمة `VITE_AANI_NOTIFICATION_DIAGNOSTICS` (أو اجعلها `false`) وأعد النشر:

- الصفحة تُعيد `null`: لا يُحمّل التطبيق الوحدة ولا يشغّلها، ولا تبدأ أي قراءة
  أو كتابة تشخيصية. وهذا **لا يمنع** البناء من إنشاء ملفها المنفصل
  (`NotificationDiagnosticsPage`، نحو 79 KB): التعطيل يمنع التحميل والتشغيل لا
  التضمين، والعلم ليس وسيلة حماية.
- لا يُشغَّل أي فحص ولا أي كتابة في IndexedDB.
- كتلة عامل الخدمة تبقى خاملة تماماً: كل الإشعارات العادية بلا `data.diag_id`،
  فلا تُنفَّذ أي قراءة أو كتابة تشخيصية.
- نظام الإشعارات الأساسي يعمل كما هو.

## 3. الحذف الكامل — بالترتيب

### 3.1 حذف المجلد

```bash
rm -rf artifacts/aani-social/src/modules/notification-diagnostics
```

### 3.2 `src/App.tsx`

احذف:

- السطر `const NOTIFICATION_DIAGNOSTICS_PAGE = '/src/modules/notification-diagnostics/NotificationDiagnosticsPage.tsx';`
- السطر `const notificationDiagnosticsPages = import.meta.glob(...)`.
- مكوّن `NotificationDiagnosticsRoute` كاملاً.
- السطر `<Route path="/admin/notification-diagnostics">…</Route>`.

### 3.3 `src/pages/AdminSandbox.tsx`

احذف الرابط `<a href="/admin/notification-diagnostics">…</a>` من ترويسة اللوحة.

### 3.4 `package.json` و`.github/workflows/ci.yml`

احذف المسار `./src/modules/notification-diagnostics/diagnostics.test.ts` من
`scripts.test:unit`، واحذف الخطوة `Unit tests @workspace/aani-social
(notification diagnostics)` من ملف CI.

### 3.4ب `tsconfig.json`

احذف `src/modules/notification-diagnostics/edge` من `exclude` (كان يمنع `tsc`
من فحص ملف Deno الاختياري).

### 3.5 `.env.example` و`Dockerfile` و`render.yaml`

احذف كتلة `VITE_AANI_NOTIFICATION_DIAGNOSTICS` من `.env.example`، وسطر `ARG
VITE_AANI_NOTIFICATION_DIAGNOSTICS=false` وتمريره في `ENV` من `Dockerfile`،
والمتغير `VITE_AANI_NOTIFICATION_DIAGNOSTICS` من `render.yaml`.

### 3.6 `public/firebase-messaging-sw.js`

احذف الكتلة المحروسة الواقعة بين:

```
/* ===== Aani Notification Diagnostics (اختياري — قابل للحذف بالكامل) ===== */
```

و

```
/* ===== end Aani Notification Diagnostics ===== */
```

ثم احذف النداءات والحقول الآتية:

1. `const diagnosticId = firstText(data.diag_id);` و`const receivedRecorded = …` وتعليقهما.
2. السطر `...(diagnosticId ? { diag_id: diagnosticId } : {}),` من كائن `data` في `showNotification`.
3. `const shown = …` و`const recorded = shown.then(…)` و`return Promise.all([receivedRecorded, shown, recorded]);`
   — يعود النداء إلى `return self.registration.showNotification(title, { … });`.
4. `const clickedRecorded = …` داخل `notificationclick`، ويعود السطر إلى
   `event.waitUntil((async () => { … })());`.
5. مستمع `message` الخاص بالأداة (`AANI_DIAG_DISPLAY_TEST` و`AANI_DIAG_PING`).

بعد الحذف يجب أن يعود الملف إلى ما كان عليه قبل الأداة بالضبط: لا `indexedDB`
ولا أي مرجع لـ`diag_id`، مع بقاء `icon` و`tag` و`renotify: false` و`takeOnce`
كما هي (تلك من تغييرات الإشعارات الأساسية، لا من الأداة).

### 3.7 موارد Supabase (مطبَّقة على الإنتاج — الحذف قرار مستقل بعد مراجعة)

هذه الموارد **مطبَّقة بالفعل** على مشروع الإنتاج `ani-social`: الجداول الثلاثة
`notification_diagnostic_admins` و`notification_diagnostic_runs` و
`notification_diagnostic_events`، والدوال الخمس، وسياسات RLS، **ومنها تصحيح
صلاحيات تنفيذ الدوال (ACL)**. هي مصدر قراءة Outbox والجدولة وحفظ التقارير
مركزياً، فلا بديل خادمي آخر لها اليوم.

حذفها هو آخر خطوة في إزالة الأداة، وبعد مراجعة مستقلة فقط:

```sql
drop function if exists public.aani_notification_diagnostics_prune(integer);
drop function if exists public.aani_notification_diagnostics_cron_status();
drop function if exists public.aani_notification_diagnostics_outbox_summary(uuid);
drop function if exists public.aani_notification_diagnostics_device_summary(uuid);
drop function if exists public.aani_notification_diagnostics_is_admin();
drop table if exists public.notification_diagnostic_events;
drop table if exists public.notification_diagnostic_runs;
drop table if exists public.notification_diagnostic_admins;
```

بعد حذفها تعود قراءة Outbox والجدولة إلى `UNSUPPORTED` في الواجهة، وتبقى
`device_tokens` تُقرأ بجلسة المستخدم. هذه الكائنات كلها مسبوقة
بـ`notification_diagnostic_` ولا يستبدل أي منها أو يعدّل جدولاً أو دالة أو سياسة
قائمة في نظام الإشعارات الأساسي.

### 3.8 دالة Edge الاختيارية

مصدرها داخل المجلد ولا يُنشر: `edge/notification-diagnostics-test.ts`. إن نُشر
لاحقاً بعد مراجعة مستقلة، احذفه من المشروع وأزل نسخته:

```bash
supabase functions delete notification-diagnostics-test
rm -rf supabase/functions/notification-diagnostics-test
```

### 3.9 التخزين المحلي على أجهزة المسؤولين

- `localStorage`: احذف المفتاح `aani_notification_diagnostics:history`.
- IndexedDB: احذف قاعدة `aani-notification-diagnostics` كاملة.

كلاهما خاص بالأداة وحدها ولا يحتوي أي بيانات مستخدمين آخرين.

## 4. ما لا يجب حذفه

- `public/icons/icon-192.png` و`firebase-messaging-sw.js` الأيقونات.
- `device_tokens` و`notification_outbox` و`notification_outbox_deliveries`.
- `_shared/pushOutbox.ts` و`push-outbox` و`send-push-notification`.
- `aani_register_device_token` و`aani_revoke_device_token`.
- أي إعداد Firebase أو Render أو Netlify.

## 5. ما تقرأه الأداة ولا تكتبه

- `device_tokens`: قراءة صفوف المستخدم نفسه عبر RLS، بلا عمود `token`.
- `notification_outbox` / `notification_outbox_deliveries`: قراءة عبر دالة
  الأداة الخادمية وحدها (الجدولان بلا سياسة RLS للمستخدم).
- `sandbox.founders` — عبر `aani_sandbox_is_founder()` فقط، وكبديل عند غياب
  دالة الأداة (قراءة فقط).
- لا تكتب الأداة في أي جدول أساسي، ولا تغيّر حالة مهمة أو جهازاً.
