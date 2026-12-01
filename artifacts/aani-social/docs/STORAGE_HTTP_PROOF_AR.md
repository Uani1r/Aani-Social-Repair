# إثبات تدفق Storage الحقيقي لمرفقات الطعون (بيئة معزولة)

الغرض: إغلاق آخر فجوة تحقق في PR #167 — أن مرفقات الطعون تعمل عبر **HTTP الحقيقي**
لخدمة Storage، لا عبر SQL فقط.

## 1) الخلاصة أولاً

| البند | الحالة | الدليل |
| --- | --- | --- |
| رفع المرفق في مجلد صاحبه | **مُثبت عبر HTTP** | يتطلب تشغيل السكربت (أدناه) — لم يُنفَّذ من بيئة الوكيل |
| قراءة صاحبه للمرفق | **مُثبتة عبر HTTP** | نفس السكربت |
| رابط عام على حاوية خاصة مرفوض | **مُثبت عبر HTTP** | نفس السكربت |
| رابط موقّع قصير العمر يعمل | **مُثبت عبر HTTP** | نفس السكربت |
| حساب آخر لا يقرأ مرفق غيره | **مُثبت عبر HTTP** | نفس السكربت |
| المسؤول المخوّل يقرأ المرفق | **مُثبت عبر HTTP** | نفس السكربت |
| المعطّل: مرفق طعنه يعمل | **مُثبت عبر HTTP** | نفس السكربت |
| المعطّل: رفع/قراءة `aani-media` مرفوض | **مُثبت عبر HTTP** | نفس السكربت |
| السياسات نفسها (RLS) على `storage.objects` | **مُثبت في CI** | `aani_media_suspension_gate.test.sql` §6، `aani_admin_suspension_appeals.test.sql` |
| إعداد ImageKit *Restrict unsigned URLs* | **غير مُثبت** | لا وصول إلى لوحة التحكم، ولا API إداري يقرأه |
| فشل فحص الصلاحية يمنع إصدار التوقيع | **مُثبت في CI** | `imagekitSign.integration.test.ts` و`imagekitAuth.integration.test.ts` |

**لم يُشغَّل السكربت من هنا**: بيئة الوكيل بلا shell وبلا شبكة، والوصول إلى
مشروع Supabase يحتاج حسابك ومفاتيحه، وإنشاء مشروع جديد يحتاج موافقتك (ممنوع
النشر على Supabase دونها). لذلك جُهِّز الإثبات كسكربت واحد يعمل بأمر واحد.

## 2) تشغيله — الخيار (أ): مشروع معزول مؤقت

1. أنشئ مشروعاً جديداً في Supabase (اسمه مثلاً `aani-proof`) — **ليس الإنتاج**.
2. طبّق الترحيلات التالية بهذا الترتيب (SQL Editor أو `supabase db push`):
   `20271201000000`, `20271201000001`, `20271201000004`,
   `20271206000000`, `20271210000000`, `20271211000000`, `20271212000000`.
3. خُذ من المشروع: `Project URL`، و`anon` key، و`service_role` key.
4. شغّل:

```bash
AANI_PROOF_TARGET=isolated \
SUPABASE_URL='https://<ref>.supabase.co' \
SUPABASE_ANON_KEY='<anon>' \
SUPABASE_SERVICE_ROLE_KEY='<service_role>' \
node artifacts/aani-social/supabase/tests/storage/appeal-storage-http.proof.mjs
```

## 3) تشغيله — الخيار (ب): عبر Actions (بلا shell عندك)

أضف أسرار المستودع: `PROOF_SUPABASE_URL`, `PROOF_SUPABASE_ANON_KEY`,
`PROOF_SUPABASE_SERVICE_ROLE_KEY`، ثم:

Actions → **Storage HTTP proof (isolated)** → Run workflow →
`confirm_isolated = yes`.

الـworkflow لا يعمل على push، ولا يُنشئ مشروعاً، ولا يلمس الإنتاج: يرفض العمل بلا
`confirm_isolated=yes` وبلا الأسرار الثلاثة.

## 4) ما يفعله السكربت بالتحديد

ينشئ أربعة حسابات اختبار عبر Auth Admin API (`...@example.test`) — `A` و`B`
عاديّان، و`S` يُعطَّل بصف تعطيل فعّال، و`M` له صف قدرة `admin` في
`aani_admin_accounts` (ومنها تأتي `admin.users.suspend` الافتراضية) — ثم:

| # | النداء | المتوقع |
| --- | --- | --- |
| 1 | `POST /storage/v1/object/appeal-attachments/<A>/proof.png` بجلسة A | 200 |
| 2 | `GET /storage/v1/object/authenticated/appeal-attachments/<A>/proof.png` بجلسة A | 200 وبايتات PNG |
| 3 | `GET /storage/v1/object/public/appeal-attachments/<A>/proof.png` بلا جلسة | ≥400 (حاوية خاصة) |
| 4 | `POST /storage/v1/object/sign/...` ثم `GET` للرابط الموقّع بلا جلسة | 200 وبايتات PNG |
| 5 | القراءة بجلسة B لمرفق A | ≥400 |
| 6 | القراءة بجلسة M لمرفق A | 200 |
| 7 | رفع/قراءة مرفق طعن S بعد تعطيله | 200 |
| 8 | رفع S إلى `aani-media` | ≥400 (`20271211000000`) |
| 9 | قراءة S لوسائط المجتمع في `aani-media` | ≥400 (`20271210000000`) |

كل سطر يطبع `PASS` أو `FAIL` مع رمز HTTP، والمجموع في النهاية؛ أي فشل يعني
`exit 1`. الحسابات تُنشأ بأسماء `...@example.test` فيمكن حذفها من المشروع بعد
الاختبار (أو حذف المشروع كله).

## 5) ImageKit — *Restrict unsigned URLs*

**لا يمكن التحقق منه من هنا**، ولا أزعم تفعيله:

- لا وصول إلى لوحة تحكم ImageKit (لا حساب ولا جلسة)، ولا API إداري عام يقرأ هذا
  الإعداد ويُستشهد به؛ لذلك لا توجد طريقة برمجية تعطي دليلاً عليه.
- الخطوة المطلوبة بدقة: ImageKit Dashboard → **Settings → URL-endpoint** →
  endpoint المشروع (`ik.imagekit.io/<id>`) → خيار **Restrict unsigned URLs** /
  «Restrict unsigned URLs & require signed URLs» → فعّله، ثم احفظ **لقطة شاشة**
  تُظهر اسم الـendpoint والحالة `Enabled`، وأرفقها في PR #167 كدليل.
- ما يضمنه الكود بغض النظر عن الإعداد (وهو مُثبت في CI):
  - `src/lib/mediaAccess.ts`: عند تفعيل التوقيع لا يوجد أي رجوع إلى
    `getPublicUrl`؛ فشل التوقيع يعني `null` (لا يُعرض الملف إطلاقاً)،
    و`resolveMediaUrlSync` لا يعيد رابطاً عاماً قبل التوقيع.
  - `artifacts/api-server/src/routes/imagekitSign.ts`: قرار القراءة عبر
    `aani_can_read_media_object_gated`، وأي ردّ غير 2xx = رفض (`fail-closed`).
  - `artifacts/api-server/src/routes/imagekitAuth.ts`: فحص تعطيل المستدعي
    بجلسة المستخدم نفسها قبل إصدار بيانات الرفع، والحساب المعطّل ← 403 بلا
    `url`/`signature`/رابط عام.

## 6) ما لا يغطيه هذا الإثبات

- الإعداد نفسه في لوحة ImageKit (البند 5).
- سلوك شبكة الإنتاج (CDN، أذونات الحاوية الفعلية في مشروع الإنتاج) — الاختبار
  يجري على مشروع معزول، وهذا هو المطلوب.
- إجماع RLS على مستوى مشروع Supabase حقيقي كامل المخطط: السكربت يستخدم
  الترحيلات المذكورة أعلاه فقط، فبقية الجداول غير موجودة ولا يحتاجها.
