-- =====================================================================
-- 20280106000000 — استكمال التقسيم الإداري العراقي وتصحيح تحديد المنطقة
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على أي قاعدة حقيقية من هذه المهمة.
--
-- المصدر المعتمد للبيانات (تاريخ الجلب: 2026-12-06):
--   * «أقضية العراق» — ويكيبيديا العربية:
--     https://ar.wikipedia.org/wiki/أقضية_العراق
--     (19 محافظة، وأقضية كل محافظة كما في جداول الصفحة)
--   * «قائمة نواحي العراق» — ويكيبيديا العربية:
--     https://ar.wikipedia.org/wiki/قائمة_نواحي_العراق
--     (النواحي التابعة لكل قضاء؛ الصفحة تذكر 121 قضاءً في 19 محافظة)
--   * البحث داخل المستودع عن مصدر كامل موثوق للنواحي (ملف بيانات أو CSV أو
--     GeoJSON أو جدول جاهز) لم يجد شيئاً غير هذين المصدرين. فلا شيء موثوق
--     يُضاف منه، ويبقى النقص موثقاً بلا بيانات تخمينية.
--
-- نطاق التغطية بصراحة (لا ادّعاء اكتمال):
--   * المحافظات: 19/19.
--   * الأقضية: 148 قضاءً — كل قضاء مذكور في صفحة «أقضية العراق».
--   * النواحي: 251 ناحية — النواحي المذكورة في صفحة «قائمة نواحي العراق»
--     وحدها. الصفحة نفسها لا تُدرج النواحي الـ394 كلها، فـ251 **ليست
--     تغطية كاملة**، وما لم يُذكر فيها لا يُخترع هنا، ويبقى التحديد اليدوي
--     متاحاً للمستوى الموجود فعلاً.
--   * 37 من الأقضية الـ148 لا تذكر لها الصفحة أي ناحية (ومعها 111 قضاءً
--     لها ناحية أو أكثر): هذا نقص موثّق في المصدر، لا اختراع ولا ادّعاء تغطية.
--
-- الأعداد الفعلية لكل محافظة (مقروءة من قوائم القسمين 3 و4، ومُتحقَّق منها
-- بالاختبار: 19 محافظة، 148 قضاءً، 251 ناحية، بلا حد أدنى تقريبي):
--   المحافظة   | الأقضية | النواحي
--   بغداد      |   14    |   23
--   البصرة      |   10    |    9
--   نينوى       |   10    |   22
--   أربيل        |    9    |   24
--   السليمانية  |   13    |   27
--   دهوك        |    6    |    9
--   حلبجة       |    1    |    3
--   كركوك       |    4    |   12
--   صلاح الدين |    8    |   14
--   ديالى        |    9    |   20
--   الأنبار      |   12    |   12
--   بابل         |    8    |   14
--   كربلاء      |    3    |    4
--   النجف        |    4    |    8
--   القادسية    |    4    |   11
--   المثنى       |    5    |    7
--   ذي قار       |   13    |   14
--   ميسان        |    6    |    9
--   واسط         |    9    |    9
--   المجموع      |  148    |  251
-- عدد نواحي كل قضاء = عدد صفوفه تحت القضاء نفسه في القسم 4 (1–7 صفوف)؛
-- ولا يُنسب إلى قضاء صفٌّ ليس له.
--
-- الإحداثيات في هذا الملف **مراكز تقريبية** (±2–5 كم) للمرجعية والعرض
-- فقط: لا تُستخدم أبداً لإثبات تقسيم إداري (انظر القسم 6). إحداثيات
-- النواحي تُترك NULL ما لم تكن معروفة بثقة: لا يُخترع إحداثي لناحية.
--
-- الحدود الفعلية (Polygons) لا تُخترع: إن كان PostGIS مثبتاً يُضاف عمود
-- `boundary` فارغ لكل مستوى (القسم 5)، ويُستخدم ST_Contains بعد تحميل
-- حدود موثوقة يدوياً. هذه الحدود هي **السبيل الوحيد** لإثبات تقسيم:
-- بلا حدود محمّلة يُعاد المستوى NULL (لا تقسيم مخمّن)، ويبقى التحديد
-- اليدوي في الشاشة هو المرجع.
--
-- ما يصلحه هذا الترحيل:
--   1) بيانات ناقصة (6 محافظات، 4 أقضية، ناحية واحدة) واسم تالف
--      ('السمawa') — تُصلح وتُضاف بلا تكرار (مفاتيح طبيعية + upsert).
--   2) aani_resolve_admin_division كانت تختار أقرب مركز بمسافات 200/100/50
--      كم بلا حدود ولا تحقق من القرب الفعلي → تقسيم خاطئ مؤكد (بغداد ←
--      الكرخ لمستخدم في الأنبار مثلاً). أُزيل تقريب المراكز تماماً: القرب
--      من مركز ليس دليلاً، وكل مستوى يُثبت بحدوده وحدها.
--   3) aani_upsert_nearby_location كانت تحفظ تقسيم العميل وتبقي القديم عند
--      الانتقال (coalesce) → قسم إداري قديم/مزوّر على موقع جديد.
--   4) aani_nearby_people_by_location كانت تُظهر من لم يُفعّل الظهور
--      (coalesce true) ولا تستبعد الموقوفين إدارياً.
--
-- آمن لإعادة التطبيق: create if not exists / create or replace / upsert.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0) المتطلبات
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.iq_governorates') is null
     or to_regclass('public.iq_districts') is null
     or to_regclass('public.iq_sub_districts') is null then
    raise exception 'apply 20271230000000 (iq admin divisions) before 20280106000000';
  end if;
  if to_regclass('public.user_nearby_locations') is null then
    raise exception 'apply 20271229000000 (nearby location) before 20280106000000';
  end if;
  if to_regprocedure('public.aani_assert_not_suspended()') is null then
    raise exception 'apply the suspension guard prerequisite before 20280106000000';
  end if;
  if to_regprocedure('public.aani_admin_is_suspended(uuid)') is null then
    raise exception 'apply 20271201000001 (admin panel actions) before 20280106000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) مفاتيح طبيعية تمنع التكرار عند إعادة التطبيق أو إضافة بيانات لاحقة
-- ---------------------------------------------------------------------
-- إصلاح اسم تالف من الترحيل الأولي (خطأ إدخال: 'السمawa') — قبل الفهرس
-- الفريد حتى لا يتعارض الإصلاح مع صف 'السماوة' الصحيح إن وُجد.
update public.iq_districts
   set name_ar = 'السماوة'
 where name_ar = 'السمawa';

-- مفاتيح طبيعية تمنع التكرار عند إعادة التطبيق أو إضافة بيانات لاحقة.
create unique index if not exists iq_districts_governorate_name_uidx
  on public.iq_districts (governorate_id, name_ar);
create unique index if not exists iq_sub_districts_district_name_uidx
  on public.iq_sub_districts (district_id, name_ar);

-- ---------------------------------------------------------------------
-- 2) المحافظات الـ19 — إحداثيات المركز للمرجعية فقط (وليست دليلاً على تقسيم)
-- ---------------------------------------------------------------------
insert into public.iq_governorates (name_ar, name_en, code, latitude, longitude) values
  ('بغداد', 'Baghdad', 'BG', 33.3152, 44.3661),
  ('البصرة', 'Basra', 'BA', 30.5084, 47.7587),
  ('نينوى', 'Nineveh', 'NI', 36.3416, 43.1367),
  ('أربيل', 'Erbil', 'ER', 36.1911, 44.0091),
  ('السليمانية', 'Sulaymaniyah', 'SU', 35.5532, 45.4367),
  ('دهوك', 'Duhok', 'DA', 36.8675, 42.9885),
  ('حلبجة', 'Halabja', 'HA', 35.1778, 45.9861),
  ('كركوك', 'Kirkuk', 'KI', 35.4681, 44.3922),
  ('صلاح الدين', 'Saladin', 'SD', 34.6000, 43.6800),
  ('ديالى', 'Diyala', 'DI', 33.7500, 44.6400),
  ('الأنبار', 'Anbar', 'AN', 33.4258, 43.3078),
  ('بابل', 'Babil', 'BB', 32.4833, 44.4333),
  ('كربلاء', 'Karbala', 'KA', 32.6160, 44.0249),
  ('النجف', 'Najaf', 'NA', 32.0000, 44.3333),
  ('القادسية', 'Al-Qadisiyah', 'QA', 31.9900, 44.9300),
  ('المثنى', 'Al-Muthanna', 'MU', 31.3167, 45.2833),
  ('ذي قار', 'Dhi Qar', 'DQ', 31.0439, 46.2573),
  ('ميسان', 'Maysan', 'MA', 31.8356, 47.1449),
  ('واسط', 'Wasit', 'WA', 32.5128, 45.8181)
on conflict (code) do update set
  name_ar = excluded.name_ar,
  name_en = excluded.name_en,
  latitude = excluded.latitude,
  longitude = excluded.longitude;

-- ---------------------------------------------------------------------
-- 3) الأقضية — كل قضاء مذكور في صفحة «أقضية العراق»
--    on conflict (governorate_id, name_ar): لا سجل مكرر عند إعادة التطبيق.
-- ---------------------------------------------------------------------
insert into public.iq_districts (governorate_id, name_ar, name_en, latitude, longitude)
select g.id, v.name_ar, v.name_en, v.lat, v.lon
from (values
  -- الأنبار (12)
  ('AN', 'الرمادي', 'Ramadi', 33.4258, 43.3078),
  ('AN', 'هيت', 'Hit', 33.6386, 42.8250),
  ('AN', 'الفلوجة', 'Fallujah', 33.3500, 43.7833),
  ('AN', 'عانة', 'Anah', 34.3700, 41.9900),
  ('AN', 'حديثة', 'Haditha', 34.1400, 42.3780),
  ('AN', 'الرطبة', 'Rutba', 33.0378, 40.2861),
  ('AN', 'القائم', 'Al-Qaim', 34.3686, 41.0944),
  ('AN', 'راوة', 'Rawa', 34.4700, 41.9200),
  ('AN', 'الخالدية', 'Khalidiya', 33.3880, 43.4800),
  ('AN', 'العامرية', 'Amiriyah', 33.1000, 43.5500),
  ('AN', 'الكرمة', 'Karma', 33.4200, 43.9000),
  ('AN', 'الحبانية', 'Habbaniyah', 33.3700, 43.5700),
  -- بابل (8)
  ('BB', 'الحلة', 'Hillah', 32.4833, 44.4333),
  ('BB', 'المحاويل', 'Mahawil', 32.6200, 44.4200),
  ('BB', 'الهاشمية', 'Hashimiyah', 32.3700, 44.6600),
  ('BB', 'المسيب', 'Musayyib', 32.7789, 44.2900),
  ('BB', 'الحمزة الغربي', 'Hamza al-Gharbi', 32.4200, 44.6000),
  ('BB', 'القاسم', 'Qasim', 32.3000, 44.6800),
  ('BB', 'كوثى', 'Kutha', 32.5500, 44.5500),
  ('BB', 'الكفل', 'Kifl', 32.2200, 44.3800),
  -- بغداد (14)
  ('BG', 'الرصافة', 'Rusafa', 33.3200, 44.4000),
  ('BG', 'الأعظمية', 'Adhamiyah', 33.3800, 44.3650),
  ('BG', 'الشعب', 'Shaab', 33.4000, 44.3800),
  ('BG', 'الصدر الأول', 'Sadr City 1', 33.3900, 44.4600),
  ('BG', 'الصدر الثاني', 'Sadr City 2', 33.3700, 44.4800),
  ('BG', 'المدائن', 'Madain', 33.1000, 44.5800),
  ('BG', 'الحسينية', 'Husseiniya', 33.5000, 44.4000),
  ('BG', 'الزوراء', 'Zawra', 33.3400, 44.3200),
  ('BG', 'الكرخ', 'Karkh', 33.3300, 44.3500),
  ('BG', 'الكاظمية', 'Kadhimiya', 33.3800, 44.3400),
  ('BG', 'المحمودية', 'Mahmoudiyah', 33.0600, 44.3600),
  ('BG', 'أبي غريب', 'Abu Ghraib', 33.3100, 44.2500),
  ('BG', 'الطارمية', 'Tarmiyah', 33.6800, 44.3800),
  ('BG', 'الشعلة', 'Shaala', 33.3600, 44.2800),
  -- البصرة (10)
  ('BA', 'البصرة', 'Basra', 30.5084, 47.7587),
  ('BA', 'الهارثة', 'Hartha', 30.6500, 47.7500),
  ('BA', 'أبي الخصيب', 'Abu al-Khasib', 30.4500, 47.8500),
  ('BA', 'الزبير', 'Zubair', 30.3800, 47.7100),
  ('BA', 'القرنة', 'Qurna', 31.0100, 47.4600),
  ('BA', 'الفاو', 'Faw', 29.9700, 48.4700),
  ('BA', 'شط العرب', 'Shatt al-Arab', 30.5700, 47.8500),
  ('BA', 'المدينة', 'Madina', 30.9600, 47.2700),
  ('BA', 'سفوان', 'Safwan', 30.1200, 47.7200),
  ('BA', 'الدير', 'Dair', 30.7500, 47.7000),
  -- ديالى (9)
  ('DI', 'بعقوبة', 'Baqubah', 33.7500, 44.6400),
  ('DI', 'المقدادية', 'Muqdadiyah', 33.9800, 44.9400),
  ('DI', 'الخالص', 'Khalis', 33.8200, 44.5300),
  ('DI', 'خانقين', 'Khanaqin', 34.3500, 45.3900),
  ('DI', 'بلدروز', 'Baladruz', 33.7000, 45.0800),
  ('DI', 'كفري', 'Kifri', 34.6900, 44.9700),
  ('DI', 'خان بني سعد', 'Khan Bani Saad', 33.5700, 44.5500),
  ('DI', 'مندلي', 'Mandali', 33.7500, 45.5500),
  ('DI', 'قرة تبة', 'Qara Tapa', 34.3700, 44.9000),
  -- دهوك (6)
  ('DA', 'دهوك', 'Duhok', 36.8675, 42.9885),
  ('DA', 'سميل', 'Semel', 36.8500, 42.8500),
  ('DA', 'زاخو', 'Zakho', 37.1436, 42.6819),
  ('DA', 'العمادية', 'Amadiya', 37.0900, 43.4900),
  ('DA', 'عقرة', 'Aqrah', 36.7400, 43.8900),
  ('DA', 'بردرش', 'Bardarash', 36.9700, 43.3500),
  -- أربيل (9)
  ('ER', 'أربيل', 'Erbil', 36.1911, 44.0091),
  ('ER', 'سهل أربيل', 'Sahl Erbil', 36.1300, 44.1500),
  ('ER', 'سوران', 'Soran', 36.6600, 44.5400),
  ('ER', 'شقلاوة', 'Shaqlawa', 36.4000, 44.3200),
  ('ER', 'جومان', 'Choman', 36.6400, 44.8900),
  ('ER', 'كويسنجق', 'Koysinjaq', 36.0800, 44.6300),
  ('ER', 'ميركسور', 'Mergasur', 36.8500, 44.4000),
  ('ER', 'خبات', 'Khabat', 36.2700, 43.9300),
  ('ER', 'راوندوز', 'Rawanduz', 36.6100, 44.5200),
  -- حلبجة (1) — محافظة منذ 2014، قضاؤها مركزها
  ('HA', 'حلبجة', 'Halabja', 35.1778, 45.9861),
  -- كربلاء (3)
  ('KA', 'كربلاء', 'Karbala', 32.6160, 44.0249),
  ('KA', 'عين التمر', 'Ain al-Tamur', 32.5700, 43.5000),
  ('KA', 'الهندية', 'Hindiya', 32.5500, 44.2200),
  -- كركوك (4)
  ('KI', 'كركوك', 'Kirkuk', 35.4681, 44.3922),
  ('KI', 'الحويجة', 'Hawija', 35.3400, 43.7700),
  ('KI', 'داقوق', 'Daqoq', 35.1400, 44.4500),
  ('KI', 'دبس', 'Dibs', 35.6400, 44.2500),
  -- ميسان (6)
  ('MA', 'العمارة', 'Amarah', 31.8356, 47.1449),
  ('MA', 'علي الغربي', 'Ali al-Gharbi', 32.4500, 46.6800),
  ('MA', 'الميمونة', 'Maimouna', 31.6300, 46.9700),
  ('MA', 'قلعة صالح', 'Qalat Saleh', 31.5200, 47.2800),
  ('MA', 'المجر الكبير', 'Majr al-Kabir', 31.5500, 47.1000),
  ('MA', 'الكحلاء', 'Kahla', 31.6500, 47.2500),
  -- المثنى (5)
  ('MU', 'السماوة', 'Al-Samawa', 31.3167, 45.2833),
  ('MU', 'الرميثة', 'Rumaitha', 31.1500, 45.4500),
  ('MU', 'الخضر', 'Al-Khidhir', 30.3000, 45.7000),
  ('MU', 'الوركاء', 'Warka', 31.3100, 45.1800),
  ('MU', 'السلمان', 'Salman', 30.5000, 44.9800),
  -- النجف (4)
  ('NA', 'النجف', 'Najaf', 32.0000, 44.3333),
  ('NA', 'الكوفة', 'Kufa', 32.0300, 44.4000),
  ('NA', 'المناذرة', 'Manathira', 31.9500, 44.4800),
  ('NA', 'المشخاب', 'Mashkhab', 31.8000, 44.4800),
  -- نينوى (10)
  ('NI', 'الموصل', 'Mosul', 36.3416, 43.1367),
  ('NI', 'الحمدانية', 'Hamdaniya', 36.4500, 43.3000),
  ('NI', 'تلكيف', 'Telkeif', 36.5500, 43.1300),
  ('NI', 'سنجار', 'Sinjar', 36.3200, 41.8700),
  ('NI', 'تلعفر', 'Tal Afar', 36.3700, 42.4500),
  ('NI', 'الحضر', 'Hatra', 35.5900, 42.7100),
  ('NI', 'البعاج', 'Baaj', 36.0400, 41.7100),
  ('NI', 'مخمور', 'Makhmour', 35.7700, 43.5800),
  ('NI', 'الشيخان', 'Sheikhan', 36.6900, 43.3500),
  ('NI', 'سميل', 'Semel (Nineveh)', 36.8600, 42.9000),
  -- القادسية (4)
  ('QA', 'الديوانية', 'Diwaniyah', 31.9900, 44.9300),
  ('QA', 'عفك', 'Afak', 32.0600, 45.2500),
  ('QA', 'الشامية', 'Shamiya', 31.9600, 44.6000),
  ('QA', 'الحمزة', 'Hamza', 31.7300, 44.9800),
  -- صلاح الدين (8)
  ('SD', 'تكريت', 'Tikrit', 34.6000, 43.6800),
  ('SD', 'طوز خورماتو', 'Tuz Khurmatu', 34.8800, 44.6300),
  ('SD', 'سامراء', 'Samarra', 34.2000, 43.8700),
  ('SD', 'بلد', 'Balad', 34.0100, 44.1500),
  ('SD', 'بيجي', 'Baiji', 34.9300, 43.4900),
  ('SD', 'الدور', 'Dour', 34.4500, 43.7300),
  ('SD', 'الشرقاط', 'Shirqat', 35.5000, 43.2300),
  ('SD', 'الدجيل', 'Dujail', 33.8500, 44.2300),
  -- السليمانية (13)
  ('SU', 'السليمانية', 'Sulaymaniyah', 35.5532, 45.4367),
  ('SU', 'قره داغ', 'Qaradagh', 35.2900, 45.3700),
  ('SU', 'شاربازير', 'Sharazur', 35.3000, 45.7500),
  ('SU', 'ماوت', 'Mawat', 35.6700, 45.3000),
  ('SU', 'بشدر', 'Pshdar', 36.1000, 45.3500),
  ('SU', 'رانية', 'Rania', 36.2500, 44.8800),
  ('SU', 'دوكان', 'Dokan', 35.9500, 44.9600),
  ('SU', 'دربندخان', 'Darbandikhan', 35.1100, 45.6900),
  ('SU', 'كلار', 'Kalar', 34.6300, 45.3200),
  ('SU', 'جمجمال', 'Chamchamal', 35.5400, 44.8300),
  ('SU', 'شهرزور', 'Shahrazur', 35.2600, 45.7000),
  ('SU', 'سيد صادق', 'Said Sadiq', 35.3200, 45.8500),
  ('SU', 'بنجوين', 'Penjwen', 35.6200, 45.9500),
  -- ذي قار (13)
  ('DQ', 'الناصرية', 'Nasiriyah', 31.0439, 46.2573),
  ('DQ', 'الرفاعي', 'Rifai', 31.7200, 46.1200),
  ('DQ', 'سوق الشيوخ', 'Suq al-Shuyukh', 30.8800, 46.4500),
  ('DQ', 'الجبايش', 'Jabayish', 31.1000, 47.0500),
  ('DQ', 'الشطرة', 'Shatra', 31.4100, 46.1700),
  ('DQ', 'الدواية', 'Dawaya', 31.3000, 46.1000),
  ('DQ', 'الفهود', 'Fuhud', 31.1500, 46.1000),
  ('DQ', 'الفجر', 'Fajr', 31.5500, 46.2000),
  ('DQ', 'النصر', 'Nasr', 31.3500, 46.3000),
  ('DQ', 'الغراف', 'Gharraf', 31.2500, 46.2500),
  ('DQ', 'قلعة سكر', 'Qalat Sukkar', 31.8500, 46.0800),
  ('DQ', 'البطحاء', 'Batha', 31.1000, 46.1000),
  ('DQ', 'كرمة بني سعيد', 'Karma Bani Said', 30.9500, 46.5500),
  -- واسط (9)
  ('WA', 'الكوت', 'Kut', 32.5128, 45.8181),
  ('WA', 'الصويرة', 'Suwaira', 32.9200, 44.7800),
  ('WA', 'العزيزية', 'Aziziyah', 32.9000, 45.0700),
  ('WA', 'الحي', 'Hai', 32.1700, 46.0200),
  ('WA', 'النعمانية', 'Numaniyah', 32.5500, 45.3800),
  ('WA', 'بدرة', 'Badra', 33.1100, 45.9600),
  ('WA', 'الزبيدية', 'Zubaidiya', 32.6500, 45.5500),
  ('WA', 'الموفقية', 'Muwaffaqiyah', 32.4000, 45.6000),
  ('WA', 'الأحرار', 'Ahrar', 32.4500, 45.9000)
) as v(gov_code, name_ar, name_en, lat, lon)
join public.iq_governorates g on g.code = v.gov_code
on conflict (governorate_id, name_ar) do update set
  name_en = excluded.name_en,
  latitude = excluded.latitude,
  longitude = excluded.longitude;

-- ---------------------------------------------------------------------
-- 4) النواحي — المذكورة في «قائمة نواحي العراق» وحدها
--    251 صفاً (مجموع صفوف كل محافظة في جدول صدر هذا الملف):
--      الأنبار 12، بابل 14، بغداد 23، البصرة 9، ديالى 20، دهوك 9،
--      أربيل 24، حلبجة 3، كربلاء 4، كركوك 12، ميسان 9، المثنى 7،
--      النجف 8، نينوى 22، القادسية 11، صلاح الدين 14، السليمانية 27،
--      ذي قار 14، واسط 9.
--    عدد نواحي كل قضاء = عدد صفوفه أسفل اسمه هنا؛ و37 قضاءً من الـ148
--    لا ناحية لها في الصفحة (نقص موثّق في المصدر، لا اختراع).
--    كل صف يحمل (كود المحافظة، اسم قضاءها) ويُوصل بقضائه الفعلي: صف
--    لا يجد قضاءه لا يُدرج (لا نسبة إلى قضاء آخر).
--    الإحداثي NULL حيث لا يُعرف بثقة: لا يُخترع موقع لناحية.
-- ---------------------------------------------------------------------
insert into public.iq_sub_districts (district_id, name_ar, name_en, latitude, longitude)
select d.id, v.name_ar, v.name_en, v.lat, v.lon
from (values
  -- الأنبار
  ('AN', 'الرمادي', 'الوفاء', 'Wafaa', null::double precision, null::double precision),
  ('AN', 'هيت', 'البغدادي', 'Baghdadi', null, null),
  ('AN', 'هيت', 'كبيسة', 'Kubaysa', null, null),
  ('AN', 'هيت', 'الفرات', 'Furat', null, null),
  ('AN', 'الفلوجة', 'الصقلاوية', 'Saqlawiya', null, null),
  ('AN', 'الفلوجة', 'الكرمة', 'Karma', null, null),
  ('AN', 'حديثة', 'الحقلانية', 'Haqalaniya', null, null),
  ('AN', 'حديثة', 'بروانة', 'Barwana', null, null),
  ('AN', 'الرطبة', 'الوليد', 'Walid', null, null),
  ('AN', 'الرطبة', 'النخيب', 'Nukhayb', null, null),
  ('AN', 'القائم', 'العبور', 'Ubour', null, null),
  ('AN', 'القائم', 'العبيدي', 'Ubaydi', null, null),
  -- بابل
  ('BB', 'الحلة', 'الكفل', 'Kifl', null, null),
  ('BB', 'الحلة', 'أبي غرق', 'Abu Gharaq', null, null),
  ('BB', 'المحاويل', 'المشروع', 'Mashru', null, null),
  ('BB', 'المحاويل', 'الإمام', 'Imam', null, null),
  ('BB', 'المحاويل', 'النيل', 'Nil', null, null),
  ('BB', 'الهاشمية', 'القاسم', 'Qasim', null, null),
  ('BB', 'الهاشمية', 'الطليعة', 'Taliya', null, null),
  ('BB', 'الحمزة الغربي', 'المدحتية', 'Madhatiya', null, null),
  ('BB', 'الحمزة الغربي', 'الشوملي', 'Shumali', null, null),
  ('BB', 'الحمزة الغربي', 'الخميسية', 'Khamisiya', null, null),
  ('BB', 'الحمزة الغربي', 'الحصين', 'Hussein', null, null),
  ('BB', 'المسيب', 'سدة الهندية', 'Saddat al-Hindiya', null, null),
  ('BB', 'المسيب', 'جرف النصر', 'Jarf al-Nasr', null, null),
  ('BB', 'المسيب', 'الإسكندرية', 'Iskandariya', null, null),
  -- بغداد
  ('BG', 'الرصافة', 'الكرادة الشرقية', 'Karrada Sharqiya', null, null),
  ('BG', 'الرصافة', 'بغداد الجديدة', 'Baghdad al-Jadida', null, null),
  ('BG', 'الرصافة', 'فلسطين', 'Palestine', null, null),
  ('BG', 'الأعظمية', 'الزهور', 'Zuhour', null, null),
  ('BG', 'الأعظمية', 'الراشدية', 'Rashidiya', null, null),
  ('BG', 'الأعظمية', 'الفحامة', 'Fahama', null, null),
  ('BG', 'الصدر الأول', 'الصديق الأكبر', 'Siddiq al-Akbar', null, null),
  ('BG', 'الصدر الأول', 'الفرات', 'Furat', null, null),
  ('BG', 'الصدر الثاني', 'أبناء الرافدين', 'Abna al-Rafidain', null, null),
  ('BG', 'الصدر الثاني', 'المنورة', 'Munawra', null, null),
  ('BG', 'الكرخ', 'المنصور', 'Mansour', null, null),
  ('BG', 'الكرخ', 'المأمون', 'Mamoun', null, null),
  ('BG', 'الكاظمية', 'ذات السلاسل', 'Dhat al-Salasil', null, null),
  ('BG', 'الكاظمية', 'التاجي', 'Taji', null, null),
  ('BG', 'المحمودية', 'اللطيفية', 'Latifiya', null, null),
  ('BG', 'المحمودية', 'الرشيد', 'Rashid', null, null),
  ('BG', 'المحمودية', 'اليوسفية', 'Yusufiya', null, null),
  ('BG', 'أبي غريب', 'النصر والسلام', 'Nasr wa Salam', null, null),
  ('BG', 'أبي غريب', 'بوابة السلام', 'Bawabat al-Salam', null, null),
  ('BG', 'الطارمية', 'المشاهدة', 'Mushahda', null, null),
  ('BG', 'الطارمية', 'العبايجي', 'Ubayji', null, null),
  ('BG', 'المدائن', 'الجسر', 'Jisr', null, null),
  ('BG', 'المدائن', 'الوحدة', 'Wahda', null, null),
  -- البصرة
  ('BA', 'البصرة', 'الهارثة', 'Hartha', null, null),
  ('BA', 'أبي الخصيب', 'السيبة', 'Sayba', null, null),
  ('BA', 'الزبير', 'سفوان', 'Safwan', null, null),
  ('BA', 'الزبير', 'أم قصر', 'Umm Qasr', null, null),
  ('BA', 'القرنة', 'الدير', 'Dair', null, null),
  ('BA', 'القرنة', 'الثغر', 'Thaghr', null, null),
  ('BA', 'شط العرب', 'النشوة', 'Nashwa', null, null),
  ('BA', 'المدينة', 'عز الدين سليم', 'Izz al-Din Salim', null, null),
  ('BA', 'المدينة', 'الإمام الصادق', 'Imam al-Sadiq', null, null),
  -- ديالى
  ('DI', 'بعقوبة', 'خرنبات', 'Kharnabat', null, null),
  ('DI', 'بعقوبة', 'الهويدر', 'Huwaider', null, null),
  ('DI', 'بعقوبة', 'بني سعد', 'Bani Saad', null, null),
  ('DI', 'بعقوبة', 'بهرز', 'Bahraz', null, null),
  ('DI', 'بعقوبة', 'العبارة', 'Abara', null, null),
  ('DI', 'المقدادية', 'أبي صيدا', 'Abu Sayda', null, null),
  ('DI', 'المقدادية', 'الوجيهية', 'Wajihiya', null, null),
  ('DI', 'الخالص', 'المنصورية', 'Mansuriya', null, null),
  ('DI', 'الخالص', 'هبهب', 'Habhab', null, null),
  ('DI', 'الخالص', 'جديدة الشط', 'Jadidat al-Shat', null, null),
  ('DI', 'الخالص', 'سد العظيم', 'Sadd al-Adhim', null, null),
  ('DI', 'الخالص', 'الغالبية', 'Ghalbiya', null, null),
  ('DI', 'خانقين', 'الوند', 'Wand', null, null),
  ('DI', 'خانقين', 'جلولاء', 'Jalawla', null, null),
  ('DI', 'خانقين', 'السعدية', 'Saadiya', null, null),
  ('DI', 'بلدروز', 'كنعان', 'Kanaan', null, null),
  ('DI', 'بلدروز', 'مندلي', 'Mandali', null, null),
  ('DI', 'بلدروز', 'قزانية', 'Qazaniya', null, null),
  ('DI', 'كفري', 'قرة تبة', 'Qara Tapa', null, null),
  ('DI', 'كفري', 'جبارة', 'Jabara', null, null),
  -- دهوك
  ('DA', 'دهوك', 'زاويتة', 'Zawita', null, null),
  ('DA', 'دهوك', 'مانكيشك', 'Mangesh', null, null),
  ('DA', 'سميل', 'باتيل', 'Batil', null, null),
  ('DA', 'زاخو', 'دركار', 'Darkar', null, null),
  ('DA', 'زاخو', 'باتيفا', 'Batifa', null, null),
  ('DA', 'العمادية', 'سرسنك', 'Sarsing', null, null),
  ('DA', 'العمادية', 'كاني ماسي', 'Kani Masi', null, null),
  ('DA', 'العمادية', 'ديرلوك', 'Dereluk', null, null),
  ('DA', 'بردرش', 'دارتو', 'Dartu', null, null),
  -- أربيل
  ('ER', 'أربيل', 'بحركة', 'Baharka', null, null),
  ('ER', 'أربيل', 'عنكاوة', 'Ankawa', null, null),
  ('ER', 'أربيل', 'شمامك', 'Shamamek', null, null),
  ('ER', 'سهل أربيل', 'دارتو', 'Dartu', null, null),
  ('ER', 'سهل أربيل', 'رزكاري', 'Razkari', null, null),
  ('ER', 'سهل أربيل', 'كسنزان', 'Kasnazan', null, null),
  ('ER', 'سوران', 'خليفان', 'Khalifan', null, null),
  ('ER', 'سوران', 'ديانا', 'Diana', null, null),
  ('ER', 'سوران', 'سيدكان', 'Sedkan', null, null),
  ('ER', 'شقلاوة', 'صلاح الدين', 'Salah al-Din', null, null),
  ('ER', 'شقلاوة', 'حرير', 'Harir', null, null),
  ('ER', 'شقلاوة', 'هيران', 'Hiran', null, null),
  ('ER', 'شقلاوة', 'باسرمة', 'Basirma', null, null),
  ('ER', 'جومان', 'حاج عمران', 'Haj Omran', null, null),
  ('ER', 'جومان', 'سميلان', 'Samilan', null, null),
  ('ER', 'جومان', 'كلالة', 'Kalala', null, null),
  ('ER', 'كويسنجق', 'طق طق', 'Taq Taq', null, null),
  ('ER', 'كويسنجق', 'شورش', 'Shorsh', null, null),
  ('ER', 'كويسنجق', 'آشتي', 'Ashti', null, null),
  ('ER', 'ميركسور', 'بارزان', 'Barzan', null, null),
  ('ER', 'ميركسور', 'شيروان مزن', 'Shirwan Mazin', null, null),
  ('ER', 'خبات', 'دارشكران', 'Darshakran', null, null),
  ('ER', 'خبات', 'كوركوسك', 'Kurkosik', null, null),
  ('ER', 'راوندوز', 'ورتي', 'Warte', null, null),
  -- كربلاء
  ('KA', 'كربلاء', 'الحسينية', 'Husseiniya', null, null),
  ('KA', 'كربلاء', 'الحر', 'Hurr', null, null),
  ('KA', 'الهندية', 'الجدول الغربي', 'Jadwal al-Gharbi', null, null),
  ('KA', 'الهندية', 'الخيرات', 'Khairat', null, null),
  -- كركوك
  ('KI', 'كركوك', 'يايجي', 'Yaychi', null, null),
  ('KI', 'كركوك', 'ألتون كوبري', 'Altun Kupri', null, null),
  ('KI', 'كركوك', 'الملتقى', 'Multaqa', null, null),
  ('KI', 'كركوك', 'تازة خورماتو', 'Taza Khurmatu', null, null),
  ('KI', 'كركوك', 'ليلان', 'Lailan', null, null),
  ('KI', 'كركوك', 'شوان', 'Shuwan', null, null),
  ('KI', 'كركوك', 'قرة هنجير', 'Qara Hanjir', null, null),
  ('KI', 'الحويجة', 'العباسي', 'Abbasi', null, null),
  ('KI', 'الحويجة', 'الرياض', 'Riyadh', null, null),
  ('KI', 'الحويجة', 'الزاب', 'Zab', null, null),
  ('KI', 'داقوق', 'الرشاد', 'Rashad', null, null),
  ('KI', 'دبس', 'سركران', 'Sarkaran', null, null),
  -- ميسان
  ('MA', 'العمارة', 'كميت', 'Kumait', null, null),
  ('MA', 'علي الغربي', 'علي الشرقي', 'Ali al-Sharqi', null, null),
  ('MA', 'الميمونة', 'السلام', 'Salam', null, null),
  ('MA', 'الميمونة', 'السيد أحمد الرفاعي', 'Sayyid Ahmad al-Rifai', null, null),
  ('MA', 'قلعة صالح', 'العزير', 'Aziz', null, null),
  ('MA', 'المجر الكبير', 'العدل', 'Adl', null, null),
  ('MA', 'المجر الكبير', 'الخير', 'Khair', null, null),
  ('MA', 'الكحلاء', 'المشرح', 'Mashrah', null, null),
  ('MA', 'الكحلاء', 'بني هاشم', 'Bani Hashim', null, null),
  -- المثنى
  ('MU', 'السماوة', 'السوير', 'Suwair', null, null),
  ('MU', 'الرميثة', 'المجد', 'Majd', null, null),
  ('MU', 'الرميثة', 'النجمي', 'Najmi', null, null),
  ('MU', 'الرميثة', 'الهلال', 'Hilal', null, null),
  ('MU', 'السلمان', 'البصية', 'Busayya', null, null),
  ('MU', 'الخضر', 'الدراجي', 'Al-Diraji', null, null),
  ('MU', 'الوركاء', 'الكرامة', 'Karama', null, null),
  -- النجف
  ('NA', 'النجف', 'الرضوية', 'Radhawiya', null, null),
  ('NA', 'النجف', 'بانيقيا', 'Baniquya', null, null),
  ('NA', 'النجف', 'الحيدرية', 'Haidariya', null, null),
  ('NA', 'النجف', 'الشبكة', 'Shabaka', null, null),
  ('NA', 'الكوفة', 'العباسية', 'Abbasiya', null, null),
  ('NA', 'الكوفة', 'الحرية', 'Hurriya', null, null),
  ('NA', 'المناذرة', 'الحيرة', 'Hira', null, null),
  ('NA', 'المشخاب', 'القادسية', 'Qadisiyah', null, null),
  -- نينوى
  ('NI', 'الموصل', 'بعشيقة', 'Bashiqa', null, null),
  ('NI', 'الموصل', 'الشورة', 'Shura', null, null),
  ('NI', 'الموصل', 'حمام العليل', 'Hammam al-Alil', null, null),
  ('NI', 'الموصل', 'القيارة', 'Qayyara', null, null),
  ('NI', 'الموصل', 'المحلبية', 'Muhallabiya', null, null),
  ('NI', 'الموصل', 'الحميدات', 'Hamidat', null, null),
  ('NI', 'الحمدانية', 'النمرود', 'Nimrud', null, null),
  ('NI', 'الحمدانية', 'برطلة', 'Bartella', null, null),
  ('NI', 'تلكيف', 'وانة', 'Wana', null, null),
  ('NI', 'تلكيف', 'ألقوش', 'Alqosh', null, null),
  ('NI', 'سنجار', 'الشمال', 'Shamal', null, null),
  ('NI', 'سنجار', 'القيروان', 'Qayrawan', null, null),
  ('NI', 'تلعفر', 'زمار', 'Zummar', null, null),
  ('NI', 'تلعفر', 'ربيعة', 'Rabia', null, null),
  ('NI', 'تلعفر', 'العياضية', 'Ayadiya', null, null),
  ('NI', 'الحضر', 'تل عبطة', 'Tal Abta', null, null),
  ('NI', 'البعاج', 'القحطانية', 'Qahtaniya', null, null),
  ('NI', 'مخمور', 'الكوير', 'Kuwayr', null, null),
  ('NI', 'مخمور', 'كنديناوة', 'Kandinawe', null, null),
  ('NI', 'مخمور', 'قراج', 'Qaraj', null, null),
  ('NI', 'الشيخان', 'زيلكان', 'Zelkan', null, null),
  ('NI', 'الشيخان', 'قصروك', 'Qasrok', null, null),
  -- القادسية
  ('QA', 'الديوانية', 'السنية', 'Saniya', null, null),
  ('QA', 'الديوانية', 'الشافعية', 'Shafiya', null, null),
  ('QA', 'الديوانية', 'الدغارة', 'Daghara', null, null),
  ('QA', 'عفك', 'نفر', 'Nuffar', null, null),
  ('QA', 'عفك', 'آل بدير', 'Al Budair', null, null),
  ('QA', 'عفك', 'سومر', 'Sumer', null, null),
  ('QA', 'الشامية', 'غماس', 'Ghammas', null, null),
  ('QA', 'الشامية', 'المهناوية', 'Muhannawiya', null, null),
  ('QA', 'الشامية', 'الصلاحية', 'Salihiya', null, null),
  ('QA', 'الحمزة', 'السدير', 'Sudair', null, null),
  ('QA', 'الحمزة', 'الشنافية', 'Shanafiya', null, null),
  -- صلاح الدين
  ('SD', 'تكريت', 'العلم', 'Alam', null, null),
  ('SD', 'طوز خورماتو', 'آمرلي', 'Amirli', null, null),
  ('SD', 'طوز خورماتو', 'ينكجة', 'Yengija', null, null),
  ('SD', 'طوز خورماتو', 'سليمان بك', 'Sulaiman Bek', null, null),
  ('SD', 'سامراء', 'المعتصم', 'Mutassim', null, null),
  ('SD', 'سامراء', 'دجلة', 'Dijla', null, null),
  ('SD', 'بلد', 'الضلوعية', 'Dhuluiya', null, null),
  ('SD', 'بلد', 'الإسحاقي', 'Ishaqi', null, null),
  ('SD', 'بلد', 'يثرب', 'Yathrib', null, null),
  ('SD', 'بيجي', 'الصينية', 'Siniya', null, null),
  ('SD', 'الشرقاط', 'آشور', 'Ashur', null, null),
  ('SD', 'الشرقاط', 'السهل الأخضر', 'Sahl al-Akhdar', null, null),
  ('SD', 'الشرقاط', 'تلول الباج', 'Talul al-Baj', null, null),
  ('SD', 'الشرقاط', 'مكحول', 'Makhmour', null, null),
  -- السليمانية
  ('SU', 'السليمانية', 'بكرجو', 'Bakrajo', null, null),
  ('SU', 'السليمانية', 'بازیان', 'Bazian', null, null),
  ('SU', 'السليمانية', 'تانجرو', 'Tanjaro', null, null),
  ('SU', 'قره داغ', 'سيه سيتان', 'Said Sadiq', null, null),
  ('SU', 'شهرزور', 'حلبجة تازة', 'Halabja Taza', null, null),
  ('SU', 'سيد صادق', 'سروجك', 'Srwchk', null, null),
  ('SU', 'بنجوين', 'كرمك', 'Karmak', null, null),
  ('SU', 'شاربازير', 'جوارتا', 'Jwarta', null, null),
  ('SU', 'شاربازير', 'سيويل', 'Siwel', null, null),
  ('SU', 'شاربازير', 'سيتك', 'Sitak', null, null),
  ('SU', 'شاربازير', 'زلان', 'Zalan', null, null),
  ('SU', 'شاربازير', 'كابيلون', 'Kabilon', null, null),
  ('SU', 'بشدر', 'قلعة دزا', 'Qaladiza', null, null),
  ('SU', 'رانية', 'حاجیاوة', 'Hajiawa', null, null),
  ('SU', 'رانية', 'بيتواتة', 'Betwata', null, null),
  ('SU', 'دوكان', 'سورداش', 'Surdash', null, null),
  ('SU', 'دوكان', 'بيرة مكرون', 'Bira Magrun', null, null),
  ('SU', 'دوكان', 'خلكان', 'Khalkan', null, null),
  ('SU', 'دوكان', 'بنكرد', 'Bingird', null, null),
  ('SU', 'دربندخان', 'باو خوشين', 'Baw Khoshn', null, null),
  ('SU', 'كلار', 'رزكاري', 'Razkari', null, null),
  ('SU', 'كلار', 'بيباز', 'Pipaz', null, null),
  ('SU', 'جمجمال', 'شورش', 'Shorsh', null, null),
  ('SU', 'جمجمال', 'سنكاو', 'Sangaw', null, null),
  ('SU', 'جمجمال', 'تكية', 'Takya', null, null),
  ('SU', 'جمجمال', 'أغجلر', 'Agjalar', null, null),
  ('SU', 'جمجمال', 'قادر كرم', 'Qadir Karam', null, null),
  -- حلبجة (محافظة)
  ('HA', 'حلبجة', 'سيروان', 'Sirwan', null, null),
  ('HA', 'حلبجة', 'خورمال', 'Khurmal', null, null),
  ('HA', 'حلبجة', 'بيارا', 'Byara', null, null),
  -- ذي قار
  ('DQ', 'الناصرية', 'البطحاء', 'Batha', null, null),
  ('DQ', 'الناصرية', 'سيد دخيل', 'Sayyid Dakhil', null, null),
  ('DQ', 'الناصرية', 'أور', 'Ur', null, null),
  ('DQ', 'الرفاعي', 'قلعة سكر', 'Qalat Sukkar', null, null),
  ('DQ', 'الرفاعي', 'النصر', 'Nasr', null, null),
  ('DQ', 'الرفاعي', 'الفجر', 'Fajr', null, null),
  ('DQ', 'سوق الشيوخ', 'العكيكة', 'Ukayka', null, null),
  ('DQ', 'سوق الشيوخ', 'كرمة بني سعيد', 'Karma Bani Said', null, null),
  ('DQ', 'سوق الشيوخ', 'الفضلية', 'Fadliya', null, null),
  ('DQ', 'سوق الشيوخ', 'الطار', 'Tar', null, null),
  ('DQ', 'الجبايش', 'الحمار', 'Hammar', null, null),
  ('DQ', 'الفهود', 'العمايرة', 'Umayra', null, null),
  ('DQ', 'الشطرة', 'الدواية', 'Dawaya', null, null),
  ('DQ', 'الشطرة', 'الغراف', 'Gharraf', null, null),
  -- واسط
  ('WA', 'الكوت', 'واسط', 'Wasit', null, null),
  ('WA', 'الكوت', 'شيخ سعد', 'Sheikh Saad', null, null),
  ('WA', 'الحي', 'البشائر', 'Bashair', null, null),
  ('WA', 'بدرة', 'جصان', 'Jassan', null, null),
  ('WA', 'بدرة', 'الذهب', 'Dhahab', null, null),
  ('WA', 'الصويرة', 'الشحيمية', 'Shuhaimiya', null, null),
  ('WA', 'العزيزية', 'تاج الدين', 'Taj al-Din', null, null),
  ('WA', 'العزيزية', 'الدبوني', 'Dabuni', null, null),
  ('WA', 'العزيزية', 'سيد الشهداء', 'Sayyid al-Shuhada', null, null)
) as v(gov_code, district_ar, name_ar, name_en, lat, lon)
join public.iq_governorates g on g.code = v.gov_code
join public.iq_districts d on d.governorate_id = g.id and d.name_ar = v.district_ar
on conflict (district_id, name_ar) do update set
  name_en = excluded.name_en,
  latitude = coalesce(excluded.latitude, public.iq_sub_districts.latitude),
  longitude = coalesce(excluded.longitude, public.iq_sub_districts.longitude);

-- ---------------------------------------------------------------------
-- 5) حدود جغرافية موثوقة (PostGIS) — لا تُخترع، تُحمَّل يدوياً
--    يُضاف العمود فقط إن كان الامتداد مثبتاً، ويبقى NULL حتى تُحمَّل حدود
--    موثوقة. هذه الحدود هي السبيل الوحيد لإثبات تقسيم (انظر القسم 6):
--    بلا حدود محمّلة يُعاد المستوى NULL، والتحديد اليدوي يبقى المرجع.
--    النوع يُؤهَّل بمخطط الامتداد نفسه (public أو extensions في Supabase).
-- ---------------------------------------------------------------------
do $$
declare
  v_postgis_schema text;
begin
  select n.nspname
    into v_postgis_schema
  from pg_extension as e
  join pg_namespace as n on n.oid = e.extnamespace
  where e.extname = 'postgis'
  limit 1;

  if v_postgis_schema is not null then
    execute format('alter table public.iq_governorates add column if not exists boundary %I.geometry(MultiPolygon, 4326)', v_postgis_schema);
    execute format('alter table public.iq_districts add column if not exists boundary %I.geometry(MultiPolygon, 4326)', v_postgis_schema);
    execute format('alter table public.iq_sub_districts add column if not exists boundary %I.geometry(MultiPolygon, 4326)', v_postgis_schema);
    execute 'create index if not exists iq_governorates_boundary_gix on public.iq_governorates using gist (boundary)';
    execute 'create index if not exists iq_districts_boundary_gix on public.iq_districts using gist (boundary)';
    execute 'create index if not exists iq_sub_districts_boundary_gix on public.iq_sub_districts using gist (boundary)';
    raise notice 'PostGIS متاح: أُضيف عمود boundary. حمّل الحدود الموثوقة: التحديد يعمل بها وحدها، وما لم يُحمَّل يبقى NULL.';
  else
    raise warning 'PostGIS غير مثبت: لا احتواء حدود أصلاً، فلا يُعاد أي تقسيم من الإحداثيات (NULL) ويبقى التحديد اليدوي.';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) تحديد المنطقة من الإحداثيات — احتواء الحدود وحده، بلا تقريب مراكز
--
--    قواعد القرار (fail-closed):
--    a) كل مستوى يُثبت بحدوده هو، وبفحص مستقل عن الآخر:
--       * المحافظة = الضلع المحتوي للنقطة، إن كانت **أي** محافظة لها حدود؛
--       * القضاء = الضلع المحتوي للنقطة **داخل المحافظة المحتوية**، إن كانت
--         **تلك المحافظة** لها أقضية بحدود؛
--       * الناحية = الضلع المحتوي للنقطة **داخل القضاء المحتوي**، إن كان
--         **ذلك القضاء** له نواحٍ بحدود.
--       فتحميل حدود محافظة واحدة لا يعطّل بقية المحافظات، وتحميل حدود
--       الأقضية لا يعطّل النواحي ولا العكس (لا راية عامة واحدة).
--    b) بلا حدود موثوقة تحتوي النقطة: يُعاد المستوى **NULL** — لا تقسيم
--       مخمّن. القرب من مركز محافظة/قضاء ليس دليلاً على التقسيم، ولا
--       يُستخدم هنا إطلاقاً (لا 150 ولا 20 ولا 10 كم).
--    c) التسلسل محفوظ دائماً: لا قضاء بلا محافظة، ولا ناحية بلا قضاء.
--       فمستوى لم تُثبته حدوده يبقى NULL ويُوقف المستويات الأدنى معه.
--    d) التحديد اليدوي في الشاشة يبقى المرجع: هذه الدالة لا تُخمّن، والمستخدم
--       يختار محافظته/قضاؤه/ناحيته عندما لا تُثبت الحدود المستوى.
--
--    ملاحظة على المصدر: الحدود تُحمّل يدوياً من مصدر موثوق (انظر القسم 5)؛
--    المراكز التقريبية في هذا الملف ليست حدوداً ولا تُقرأ هنا.
-- ---------------------------------------------------------------------
-- 6أ) نواة التحديد: بلا فحص هوية (تُستدعى من الدالة العامة ومن ملء البيانات).
create or replace function public._aani_resolve_division_impl(
  p_latitude double precision,
  p_longitude double precision
)
returns table (
  governorate_id uuid,
  governorate_name_ar text,
  district_id uuid,
  district_name_ar text,
  sub_district_id uuid,
  sub_district_name_ar text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- مخطط امتداد PostGIS كما هو مثبت فعلاً (public أو extensions في Supabase).
  v_postgis_schema text;
  v_point text;
  v_gov_has_boundary boolean := false;
  v_dist_has_boundary boolean := false;
  v_sub_has_boundary boolean := false;
  v_gov_id uuid;
  v_gov_name text;
  v_dist_id uuid;
  v_dist_name text;
  v_sub_id uuid;
  v_sub_name text;
begin
  if p_latitude is null or p_longitude is null
     or p_latitude < -90 or p_latitude > 90
     or p_longitude < -180 or p_longitude > 180 then
    return;
  end if;

  -- مخطط PostGIS كما هو مثبت فعلاً: public في PostgreSQL، وextensions في Supabase.
  select n.nspname
    into v_postgis_schema
  from pg_extension as e
  join pg_namespace as n on n.oid = e.extnamespace
  where e.extname = 'postgis'
  limit 1;

  -- بلا PostGIS لا حدود أصلاً: لا تقسيم مؤكد، ولا تقريب مراكز بديل.
  if v_postgis_schema is not null then
    v_point := format(
      '%I.st_setsrid(%I.st_makepoint(%s, %s), 4326)',
      v_postgis_schema, v_postgis_schema, p_longitude, p_latitude
    );

    -- (أ) المحافظة: حدها وحدها. تحميل حدود بعض المحافظات لا يعطّل الباقي،
    --     ومحافظة بلا حدود محمّلة لا تُنسب إلى النقطة (لا أقرب مركز).
    select exists (
      select 1 from public.iq_governorates as g where g.boundary is not null
    ) into v_gov_has_boundary;

    if v_gov_has_boundary then
      execute format(
        'select g.id, g.name_ar from public.iq_governorates as g
          where g.boundary is not null
            and %I.st_contains(g.boundary, %s)
          order by g.code
          limit 1',
        v_postgis_schema, v_point
      ) into v_gov_id, v_gov_name;
    end if;

    -- (ب) القضاء: حدود أقضية **المحافظة المحتوية** وحدها، بفحص مستقل.
    if v_gov_id is not null then
      select exists (
        select 1 from public.iq_districts as d
        where d.governorate_id = v_gov_id and d.boundary is not null
      ) into v_dist_has_boundary;

      if v_dist_has_boundary then
        execute format(
          'select d.id, d.name_ar from public.iq_districts as d
            where d.governorate_id = %L and d.boundary is not null
              and %I.st_contains(d.boundary, %s)
            order by d.name_ar
            limit 1',
          v_gov_id, v_postgis_schema, v_point
        ) into v_dist_id, v_dist_name;
      end if;
    end if;

    -- (ج) الناحية: حدود نواحي **القضاء المحتوي** وحدها، بفحص مستقل.
    if v_dist_id is not null then
      select exists (
        select 1 from public.iq_sub_districts as s
        where s.district_id = v_dist_id and s.boundary is not null
      ) into v_sub_has_boundary;

      if v_sub_has_boundary then
        execute format(
          'select s.id, s.name_ar from public.iq_sub_districts as s
            where s.district_id = %L and s.boundary is not null
              and %I.st_contains(s.boundary, %s)
            order by s.name_ar
            limit 1',
          v_dist_id, v_postgis_schema, v_point
        ) into v_sub_id, v_sub_name;
      end if;
    end if;
  end if;

  -- كل مستوى يُعاد كما أُثبت بحدوده: غير المُثبت NULL (لا تقسيم مخمّن، ولا
  -- تقريب مراكز). التسلسل مضمون: القضاء والناحية لا يُحسبان إلا بعد الأب.
  return query select
    v_gov_id, v_gov_name, v_dist_id, v_dist_name, v_sub_id, v_sub_name;
end;
$$;

-- داخلية: لا مسار عميل لها (تتجاوز فحص الهوية عمداً لخدمة ملء البيانات).
revoke all on function public._aani_resolve_division_impl(double precision, double precision)
  from public, anon, authenticated;

-- 6ب) الدالة العامة: هوية مصادقة + حارس تعطيل، ثم النواة نفسها.
create or replace function public.aani_resolve_admin_division(
  p_latitude double precision,
  p_longitude double precision
)
returns table (
  governorate_id uuid,
  governorate_name_ar text,
  district_id uuid,
  district_name_ar text,
  sub_district_id uuid,
  sub_district_name_ar text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return;
  end if;

  perform public.aani_assert_not_suspended();

  return query
  select r.governorate_id, r.governorate_name_ar,
         r.district_id, r.district_name_ar,
         r.sub_district_id, r.sub_district_name_ar
  from public._aani_resolve_division_impl(p_latitude, p_longitude) as r;
end;
$$;

revoke all on function public.aani_resolve_admin_division(double precision, double precision)
  from public, anon;
grant execute on function public.aani_resolve_admin_division(double precision, double precision)
  to authenticated;

-- ---------------------------------------------------------------------
-- 7) حفظ الموقع: التقسيم يُحسب خادمياً ولا يُقبل من العميل
--    (المعاملات القديمة تبقى للتوقيع فقط وتُهمَل — لا قسم مزوّر من العميل)
--    وعند تغيير الإحداثيات يُستبدل التقسيم القديم، لا يُبقى بـcoalesce —
--    حتى إن لم تُثبت الحدود مستوى في الموقع الجديد: يُكتب NULL، فلا يبقى
--    تقسيم قديم على موقع جديد (والاختيار اليدوي يبقى في الشاشة).
-- ---------------------------------------------------------------------
-- نوع الإرجاع تغيّر من void إلى table، وPostgreSQL يمنع create or replace
-- حينها: تُسقط النسخة القديمة أولاً (إعادة التطبيق آمنة: if exists).
drop function if exists public.aani_upsert_nearby_location(
  double precision, double precision, double precision, uuid, uuid, uuid
);

create or replace function public.aani_upsert_nearby_location(
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy double precision default null,
  p_governorate_id uuid default null,
  p_district_id uuid default null,
  p_sub_district_id uuid default null
)
returns table (
  governorate_id uuid,
  district_id uuid,
  sub_district_id uuid
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_gov_id uuid;
  v_dist_id uuid;
  v_sub_id uuid;
begin
  if v_actor is null then
    raise exception 'AANI_NEARBY_AUTH_REQUIRED' using errcode = '42501';
  end if;

  perform public.aani_assert_not_suspended();

  if p_latitude is null or p_longitude is null
     or p_latitude < -90 or p_latitude > 90
     or p_longitude < -180 or p_longitude > 180 then
    raise exception 'AANI_NEARBY_COORDS_INVALID' using errcode = '22023';
  end if;

  -- التقسيم يُحسب خادمياً؛ معاملات العميل الإدارية تُهمَل تماماً.
  select d.governorate_id, d.district_id, d.sub_district_id
    into v_gov_id, v_dist_id, v_sub_id
  from public._aani_resolve_division_impl(p_latitude, p_longitude) as d;

  insert into public.user_nearby_locations (
    user_id, latitude, longitude, accuracy, captured_at, updated_at,
    governorate_id, district_id, sub_district_id
  ) values (
    v_actor, p_latitude, p_longitude, p_accuracy, now(), now(),
    v_gov_id, v_dist_id, v_sub_id
  )
  on conflict (user_id) do update set
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    accuracy = excluded.accuracy,
    captured_at = now(),
    updated_at = now(),
    -- استبدال كامل: قسم قديم لا يبقى على إحداثيات جديدة.
    governorate_id = excluded.governorate_id,
    district_id = excluded.district_id,
    sub_district_id = excluded.sub_district_id;

  return query select v_gov_id, v_dist_id, v_sub_id;
end;
$$;

revoke all on function public.aani_upsert_nearby_location(
  double precision, double precision, double precision, uuid, uuid, uuid
) from public, anon;
grant execute on function public.aani_upsert_nearby_location(
  double precision, double precision, double precision, uuid, uuid, uuid
) to authenticated;

-- ---------------------------------------------------------------------
-- 8) ملء التقسيم للمواقع القديمة (مرة واحدة، محدود، بلا تخمين)
--    كل صف بلا تقسيم يُحسب من إحداثياته المحفوظة بالدالة نفسها.
-- ---------------------------------------------------------------------
do $$
declare
  v_row record;
  v_gov_id uuid;
  v_dist_id uuid;
  v_sub_id uuid;
  v_updated integer := 0;
begin
  for v_row in
    select loc.user_id, loc.latitude, loc.longitude
    from public.user_nearby_locations loc
    where loc.governorate_id is null
      and loc.latitude is not null
      and loc.longitude is not null
    limit 5000
  loop
    v_gov_id := null;
    v_dist_id := null;
    v_sub_id := null;

    select d.governorate_id, d.district_id, d.sub_district_id
      into v_gov_id, v_dist_id, v_sub_id
    from public._aani_resolve_division_impl(v_row.latitude, v_row.longitude) as d;

    if v_gov_id is not null then
      update public.user_nearby_locations
         set governorate_id = v_gov_id,
             district_id = v_dist_id,
             sub_district_id = v_sub_id
       where user_id = v_row.user_id;
      v_updated := v_updated + 1;
    end if;
  end loop;

  if v_updated > 0 then
    raise notice 'ملء التقسيم الإداري للمواقع القديمة: % صفاً.', v_updated;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 9) قائمة الأشخاص — ظهور صريح، بلا موقوفين، وبلا إحداثيات أو مسافات
--    التصفية على المعرفات الإدارية المحفوظة (لا أسماء نصية).
-- ---------------------------------------------------------------------
create or replace function public.aani_nearby_people_by_location(
  p_governorate_id uuid default null,
  p_district_id uuid default null,
  p_sub_district_id uuid default null,
  p_limit integer default 50
)
returns table (
  id uuid,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  governorate_name_ar text,
  district_name_ar text,
  sub_district_name_ar text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_lat double precision;
  v_lon double precision;
begin
  if v_actor is null then
    return;
  end if;

  perform public.aani_assert_not_suspended();

  select loc.latitude, loc.longitude
    into v_lat, v_lon
  from public.user_nearby_locations as loc
  where loc.user_id = v_actor;

  if v_lat is null or v_lon is null then
    return;
  end if;

  return query
  with actor_loc as (
    select v_lat as latitude, v_lon as longitude
  ),
  candidates as (
    select
      p.id as id,
      p.username as username,
      p.full_name as full_name,
      p.display_name as display_name,
      p.avatar_url as avatar_url,
      loc.governorate_id as governorate_id,
      loc.district_id as district_id,
      loc.sub_district_id as sub_district_id,
      g.name_ar as governorate_name_ar,
      d.name_ar as district_name_ar,
      s.name_ar as sub_district_name_ar,
      (
        6371000 *
        acos(
          least(1, greatest(-1,
            cos(radians(actor_loc.latitude)) * cos(radians(loc.latitude)) *
            cos(radians(actor_loc.longitude) - radians(loc.longitude)) +
            sin(radians(actor_loc.latitude)) * sin(radians(loc.latitude))
          ))
        )
      ) as distance_meters  -- للترتيب فقط، لا تُرجَع في المخرجات
    from public.user_nearby_locations as loc
    join public.profiles as p on p.id = loc.user_id
    left join public.iq_governorates as g on g.id = loc.governorate_id
    left join public.iq_districts as d on d.id = loc.district_id
    left join public.iq_sub_districts as s on s.id = loc.sub_district_id
    cross join actor_loc
    where p.id <> v_actor
      -- ظهور صريح فقط: من أوقف الظهور لا يظهر لأحد.
      and p.is_nearby_visible is true
      and not coalesce(p.is_deactivated, false)
      -- لا حساب موقوف إدارياً في القائمة.
      and not public.aani_admin_is_suspended(p.id)
      and loc.latitude is not null
      and loc.longitude is not null
  ),
  filtered as (
    select
      candidates.id as id,
      candidates.username as username,
      candidates.full_name as full_name,
      candidates.display_name as display_name,
      candidates.avatar_url as avatar_url,
      candidates.governorate_name_ar as governorate_name_ar,
      candidates.district_name_ar as district_name_ar,
      candidates.sub_district_name_ar as sub_district_name_ar,
      candidates.distance_meters as distance_meters
    from candidates
    where (p_governorate_id is null or candidates.governorate_id = p_governorate_id)
      and (p_district_id is null or candidates.district_id = p_district_id)
      and (p_sub_district_id is null or candidates.sub_district_id = p_sub_district_id)
  )
  select
    filtered.id as id,
    filtered.username as username,
    filtered.full_name as full_name,
    filtered.display_name as display_name,
    filtered.avatar_url as avatar_url,
    filtered.governorate_name_ar as governorate_name_ar,
    filtered.district_name_ar as district_name_ar,
    filtered.sub_district_name_ar as sub_district_name_ar
  from filtered
  order by filtered.distance_meters asc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

revoke all on function public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)
  from public, anon;
grant execute on function public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)
  to authenticated;

-- ---------------------------------------------------------------------
-- 10) تحقق ختامي: 19 محافظة، تسلسل سليم، بلا تكرار
--     الأعداد الفعلية (19/148/251، ولكل محافظة) تُتحقَّق في الاختبار
--     supabase/tests/aani_nearby_admin_divisions.test.sql بأعدادها نفسها،
--     لا بحد أدنى تقريبي.
-- ---------------------------------------------------------------------
do $$
declare
  v_governorates integer;
  v_orphan_districts integer;
  v_orphan_sub integer;
  v_duplicates integer;
begin
  select count(*) into v_governorates from public.iq_governorates;
  if v_governorates <> 19 then
    raise exception 'ASSERT: 19 governorates expected, got %', v_governorates;
  end if;

  -- كل محافظة لها قضاء واحد على الأقل (لا محافظة بلا أقضية).
  if exists (
    select 1 from public.iq_governorates as g
    where not exists (select 1 from public.iq_districts as d where d.governorate_id = g.id)
  ) then
    raise exception 'ASSERT: a governorate without districts';
  end if;

  select count(*) into v_orphan_districts
  from public.iq_districts d
  left join public.iq_governorates g on g.id = d.governorate_id
  where g.id is null;
  if v_orphan_districts > 0 then
    raise exception 'ASSERT: % districts without a governorate', v_orphan_districts;
  end if;

  select count(*) into v_orphan_sub
  from public.iq_sub_districts s
  left join public.iq_districts d on d.id = s.district_id
  where d.id is null;
  if v_orphan_sub > 0 then
    raise exception 'ASSERT: % sub-districts without a district', v_orphan_sub;
  end if;

  select count(*) into v_duplicates
  from (
    select governorate_id, name_ar from public.iq_districts
    group by 1, 2 having count(*) > 1
  ) as dup;
  if v_duplicates > 0 then
    raise exception 'ASSERT: duplicate districts: %', v_duplicates;
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- خطوات التطبيق اليدوي (لا تُنفَّذ من هذه المهمة):
--   1. طبّق هذا الملف في SQL Editor على مشروع Supabase.
--   2. تحقق: select count(*) from public.iq_governorates;    -- 19
--            select count(*) from public.iq_districts;      -- 148
--            select count(*) from public.iq_sub_districts;  -- 251
--      (251 ليست تغطية كاملة: 37 قضاءً بلا ناحية في المصدر.)
--   3. لتفعيل تحديد المنطقة: ثبّت PostGIS ثم حمّل MultiPolygon لكل
--      محافظة وقضاء وناحية في العمود boundary (GeoJSON موثوق، SRID 4326).
--      الدالة تستخدم ST_Contains على الحدود المحمّلة وحدها، وتفحص كل مستوى
--      مستقلاً؛ ما لم تُحمَّل حدوده يبقى NULL ويُختار يدوياً في الشاشة.
-- =====================================================================
