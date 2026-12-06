# استيراد حدود OCHA/HDX الإدارية للعراق إلى آني

> أداة داخل المستودع فقط: تقرأ ملف المصدر الرسمي، تطابق معالقسم الإداري
> بالقاعدة المرجعية، وتُخرج **تقرير تدقيق قبل التنفيذ** و**ملف استيراد SQL
> قابل للمراجعة**. لا تتصل بأي قاعدة بيانات، ولا تُطبَّق تلقائياً، ولا تنشر
> شيئاً.

## 1) المصدر

- OCHA / HDX — Iraq Administrative Boundaries:
  <https://data.humdata.org/dataset/iraq-admin-level-1-boundaries>
- أطلس OCHA للعراق: <https://humanitarianatlas.org/iraq/index.html>
- الملف: `irq_admin_boundaries.geojson.zip`، ويحتوي `irq_admin1.geojson`،
  `irq_admin2.geojson`، `irq_admin3.geojson` وغيرها.

الملف الخام **لا يُحفظ في المستودع** (ثقيل، وفيه إحداثيات خام). نزّله وفُكّه
محلياً في:

```
artifacts/aani-social/supabase/data/iraq_admin_boundaries/
```

المجلد مُدرج في `.gitignore`. الملفات التي تُرفض في Git هي وحدها الخام؛
الأدوات والملفات الاختبارية الصغيرة (`fixtures/`) داخل المستودع.

## 2) ما فُحص في الملف

| المستوى | عدد المعالم | الاستخدام |
| --- | --- | --- |
| ADM1 | 18 | حدود المحافظات — تُستورد |
| ADM2 | 101 | حدود الأقضية — تُستورد عند مطابقة مؤكدة فقط |
| ADM3 | 294 | **لا يُستورد** في هذه المهمة |

حقول المصدر (كما هي في الملف، لا أسماء مفترضة):

- ADM1: `adm1_name1` (عربي)، `adm1_name` (إنجليزي)، `adm1_pcode`،
  `center_lat`، `center_lon`، والهندسة في `geometry.coordinates`.
- ADM2: `adm2_name1`، `adm2_name`، `adm2_pcode`، `adm1_name1`، `adm1_name`،
  `adm1_pcode`، والهندسة في `geometry.coordinates`.

جميع معالم ADM1 وADM2 من نوع `Polygon`، وتُحوَّل إلى `MultiPolygon` دون تغيير
إحداثياتها.

## 3) ما تفعله الأداة

1. تقرأ ADM1 وADM2، وتتحقق من WGS84/EPSG:4326، وتتحقق من صحة كل هندسة
   (حلقات مغلقة، 4 مواقع على الأقل، إحداثيات رقمية داخل النطاق، مساحة غير
   صفر). أي هندسة غير صالحة تُرفض وتُذكر، ولا تُبسَّط ولا تُستبدل بمركز.
2. تطابق الأسماء بمفاتيح عربية/إنجليزية مطبَّعة (ألف وهمزات، ياء وألف
   مقصورة، تاء مربوطة في آخر الكلمة، تشكيل وتطويل، حالة الأحرف والواصلات).
   المطابقة العربية أساسية والإنجليزية احتياطية فقط.
3. تفرض قواعد صارمة:
   - المحافظة تُطابق 18 سجلاً من 19 (حلبجة لا تظهر في المصدر كمحافظة).
   - القضاء يُطابق **داخل محافظته الأم المطابقة** وحدها.
   - سجل واحد لا يُطابق أكثر من معلم، ومعلم واحد لا يُطابق أكثر من سجل.
   - أكثر من مرشح = `ambiguous` ويُستبعد، ولا يُخمَّن.
   - لا مطابقة = `unmatched` ويُترك `boundary` كما هو.
   - لا تشابه نصي ولا مسافة تحرير ولا مطابقة تقريبية.
4. **حلبجة مستثناة تماماً**: لا مطابقة لمحافظة حلبجة ولا لقضائها ولا لنواحيها،
   ولا تحديث ولا حذف ولا نقل ولا إعادة تسمية. قضاء «حلبجة» في المصدر (تحت
   السليمانية) يُصنَّف `excluded` ولا يُربط بمحافظة حلبجة المستقلة.
5. تُخرج في `--out`:
   - `report.json` و`report.md`: المحافظات المطابقة وأسماؤها ومعرفاتها،
     والأقضية المطابقة ومعرفاتها ومحافظاتها، وغير المطابقة، والملتبسة،
     والمستثناة، وعدد الحدود التي ستُحدَّث، وحكم `ready` أو `blocked`.
   - `import.sql`: ملف مراجعة يكتب عمود `boundary` وحده في
     `iq_governorates` و`iq_districts`، كل تحديث مقيّد بالمعرّف والاسم
     (وللقضاء بمحافظته الأم)، ويتبعه `GET DIAGNOSTICS … ROW_COUNT`، فإن لم
     يطابق الشرط **صفاً واحداً بالضبط** (صفراً كان أو أكثر) رُفع استثناء وأُلغيت
     المعاملة كلها فوراً؛ فلا يمرّ صف لم يُحدَّث لأن الفحص الختامي وجد حدوداً
     قديمة صالحة. بعد التحديثات فحص ختامي يلغي المعاملة إن لم يأخذ أي صف حدوداً
     صحيحة. لا إدخال، ولا حذف، ولا تعديل أسماء أو معرفات أو علاقات، ولا مساس
     بجدول آخر.

## 4) التشغيل

```bash
# 1) نزّل الملف الرسمي وفُكّه محلياً (خارج Git)
unzip irq_admin_boundaries.geojson.zip -d artifacts/aani-social/supabase/data/iraq_admin_boundaries/

# 2) صدّر لقطة القاعدة (استعلامات قراءة فقط)
mkdir -p /tmp/iraq/snapshot
psql "$DATABASE_URL" -At -c "select coalesce(json_agg(row_to_json(t) order by t.id),'[]'::json) from (select id, name_ar, name_en, code from public.iq_governorates) t" > /tmp/iraq/snapshot/governorates.json
psql "$DATABASE_URL" -At -c "select coalesce(json_agg(row_to_json(t) order by t.id),'[]'::json) from (select id, governorate_id, name_ar, name_en from public.iq_districts) t" > /tmp/iraq/snapshot/districts.json
psql "$DATABASE_URL" -At -c "select coalesce(json_agg(row_to_json(t) order by t.id),'[]'::json) from (select id, district_id, name_ar, name_en from public.iq_sub_districts) t" > /tmp/iraq/snapshot/sub-districts.json

# 3) التقرير والاستيراد (لا اتصال بقاعدة، لا كتابة إلا في --out)
node artifacts/aani-social/supabase/tools/iraq_admin_boundaries/run.mjs \
  --adm1 artifacts/aani-social/supabase/data/iraq_admin_boundaries/irq_admin1.geojson \
  --adm2 artifacts/aani-social/supabase/data/iraq_admin_boundaries/irq_admin2.geojson \
  --governorates /tmp/iraq/snapshot/governorates.json \
  --districts /tmp/iraq/snapshot/districts.json \
  --sub-districts /tmp/iraq/snapshot/sub-districts.json \
  --out /tmp/iraq/out

# 4) للمراجعة الصارمة: يرفض الكتابة عند أي التباس
node artifacts/aani-social/supabase/tools/iraq_admin_boundaries/run.mjs ... --require-clean
```

`--require-clean` يخرج بالرمز 1 ويطبع `BLOCKED` عند أي التباس، ولا يكتب
`import.sql` (يكتب التقرير باسم `<out>.report.json`). والوسيط الناقص يخرج
بالرمز 2 برسالة `FAIL` صريحة.

## 5) الاختبارات

```bash
node --test artifacts/aani-social/supabase/tools/iraq_admin_boundaries/tests/*.test.mjs
```

- `normalize.test.mjs`: التطبيع العربي والإنجليزي ومفاتيح الأسماء وحلبجة.
- `geometry.test.mjs`: Polygon → MultiPolygon، ورفض الحلقات غير المغلقة
  والإحداثيات الخارجة والمساحات الصفرية والنوع غير المدعوم وCRS غير WGS84.
- `match.test.mjs`: 18 محافظة و6 أقضية على ملفات fixtures، والالتباس
  والنقص والاستثناء، ومنع التكرار، وشرط المحافظة الأم.
- `buildSql.test.mjs`: 18+6 تحديثاً، و`boundary` وحده، ولا إدخال/حذف/تعديل
  بنية، وبلا حلبجة ولا الملتبس، وحتمية التوليد، و`GET DIAGNOSTICS` بعد كل
  تحديث يرفض أي عدد صفوف غير 1.
- `run.test.mjs`: التشغيل الكامل على fixtures، والحكم `blocked`، ورفض
  `--require-clean`.
- `stale-snapshot.sh`: يعدّل اسم محافظة في القاعدة بعد تصدير اللقطة (ولصف آخر
  حدوداً قديمة صالحة)، فيجب أن يفشل الاستيراد كله ويتراجع (صفر صفوف لا يمرّ)،
  ثم يُعيد الاسم ويقبل الاستيراد.

اختبار SQL في CI على صورة `postgis/postgis`:

```bash
psql -f artifacts/aani-social/supabase/tests/harness/iraq_admin_boundaries_import_schema.sql
# ثم توليد import.sql من fixtures ولقطة القاعدة، وتطبيقه مرتين
psql -f artifacts/aani-social/supabase/tests/iraq_admin_boundaries_import.test.sql
# ثم لقطة قديمة: تغيير اسم صف بعد التصدير يجب أن يُفشل الاستيراد ويتراجع
bash artifacts/aani-social/supabase/tools/iraq_admin_boundaries/tests/stale-snapshot.sh <import.sql> <out dir>
# ثم تطبيق الترحيل المدموج نفسه، واختبار دالة التحديد عليه
psql -f artifacts/aani-social/supabase/migrations/20280106000000_aani_nearby_admin_divisions_complete.sql
psql -f artifacts/aani-social/supabase/tests/iraq_admin_boundaries_resolver.test.sql
```

ويثبت: عمودَي `boundary` بنوع `geometry(MultiPolygon,4326)`، و18 محافظة
و6 أقضية فقط أخذت حدوداً، وأن محافظة/قضاء/ناحية حلبجة لم تتغير، وأن كل قضاء
داخل محافظته الأم (بالاحتواء لا بالاسم)، وأن `ST_Contains` يحدد المحافظة
والقضاء الصحيحين، وأن نقطة خارج الحدود لا تُنسب إلى شيء.

**اختبار دالة التحديد:** بعد اختبار البيانات يُطبَّق
`20280106000000_aani_nearby_admin_divisions_complete.sql` نفسه (المدموج في
`main`) على القاعدة نفسها، ثم يُشغَّل
`supabase/tests/iraq_admin_boundaries_resolver.test.sql`، الذي يثبت على
النقاط المستوردة: `_aani_resolve_division_impl` تعمل بـ`ST_Contains` ولا
بمسافات مراكز، وكل قضاء من الستة يعيد محافظته الأم وقضاءه نفسه، وكل محافظة
تعيد نفسها، ونقطة داخل محافظة وخارج كل الأقضية تعيد المحافظة بلا قضاء، ونقطة
خارج كل الحدود بلا تقسيم، والدالة العامة بالهوية تعيد مثل النواة وبلا هوية
لا شيء.

## 6) الأعداد على fixtures

| البند | العدد |
| --- | --- |
| محافظات مطابقة | 18 |
| أقضية مطابقة | 6 |
| أقضية ملتبسة (اسم مكرر في القاعدة) | 1 |
| أقضية غير موجودة في القاعدة | 1 |
| أقضية مستثناة (حلبجة) | 1 |
| حدود ستُحدَّث | 18 محافظة و6 قضاءً |

## 7) ما يبقى يدوياً (خارج هذه الأداة)

1. تطبيق `20280106000000` (أعمدة `boundary` ودالة التحديد بالاحتواء) على
   Supabase — **لم يُطبَّق من هنا**، ولا SQL على أي قاعدة حقيقية.
2. مراجعة `report.md` و`import.sql` قبل التطبيق، وتطبيق `import.sql` في
   SQL Editor بعد تثبيت PostGIS.
3. تشغيل اختبار SQL على القاعدة الحقيقية بعد التطبيق (الأمر نفسه أعلى).

لا يُدّعى أن الحدود أُدخلت إلى الإنتاج: هذه المهمة تُنتج الأدوات والتقارير
والاختبارات فقط.
