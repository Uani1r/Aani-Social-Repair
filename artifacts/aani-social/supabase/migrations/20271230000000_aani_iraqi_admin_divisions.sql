-- =====================================================================
-- التقسيم الإداري العراقي: محافظات → أقضية → نواحٍ
-- =====================================================================
-- الغرض: تحديد المنطقة الفعلية من الإحداثيات الفعلية (ولاً من المدينة
-- المسجلة في الملف الشخصي)، مع دعم التنقل بين المستويات الإدارية.
--
-- جداول:
--   public.iq_governorates   (المحافظات)
--   public.iq_districts      (الأقضية — تابعة لمحافظة)
--   public.iq_sub_districts  (النواحي — تابعة لقضاء)
--
-- كل جدول يحتفظ بنقطة مرجعية (latitude/longitude) لعاصمته/مركزه تُستخدم
-- في التقريب التقريبي للمنطقة من الإحداثيات عندما لا تتوفر حدود جغرافية
-- פוליגونية موثوقة. لا تُخترع نتائج لناحية لا توجد لها بيانات موثوقة؛
-- يُعرض المستوى المعروف فقط ويُدعم التحديد اليدوي.
--
-- الأمان: القراءة للمصادقين فقط، الكتابة محجوزة (بيانات مرجعية ثابتة).
-- آمن لإعادة التشغيل.
-- =====================================================================

begin;

-- 1) المحافظات.
create table if not exists public.iq_governorates (
  id uuid primary key default gen_random_uuid(),
  name_ar text not null,
  name_en text not null,
  code text not null unique,
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now()
);

-- 2) الأقضية (تابعة لمحافظة).
create table if not exists public.iq_districts (
  id uuid primary key default gen_random_uuid(),
  governorate_id uuid not null references public.iq_governorates (id) on delete cascade,
  name_ar text not null,
  name_en text not null,
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now()
);

-- 3) النواحي (تابعة لقضاء).
create table if not exists public.iq_sub_districts (
  id uuid primary key default gen_random_uuid(),
  district_id uuid not null references public.iq_districts (id) on delete cascade,
  name_ar text not null,
  name_en text not null,
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now()
);

alter table public.iq_governorates enable row level security;
alter table public.iq_districts enable row level security;
alter table public.iq_sub_districts enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='iq_governorates' and policyname='aani_iq_governorates_read') then
    create policy "aani_iq_governorates_read" on public.iq_governorates for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='iq_districts' and policyname='aani_iq_districts_read') then
    create policy "aani_iq_districts_read" on public.iq_districts for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='iq_sub_districts' and policyname='aani_iq_sub_districts_read') then
    create policy "aani_iq_sub_districts_read" on public.iq_sub_districts for select to authenticated using (true);
  end if;
end
$$;

-- لا كتابة للمستخدمين العاديين على البيانات المرجعية.

-- =====================================================================
-- بيانات أولية (ممثلة، ليست شاملة):تُضاف محافظات وأقضية ونواحٍ عراقية
-- معروفة عند توفر بيانات حدود موثوقة لها.
-- =====================================================================

-- محافظة بغداد
insert into public.iq_governorates (id, name_ar, name_en, code, latitude, longitude) values
  ('11111111-1111-4111-8111-111111111111', 'بغداد', 'Baghdad', 'BG', 33.3152, 44.3661)
on conflict (code) do nothing;

-- أقضية بغداد
insert into public.iq_districts (id, governorate_id, name_ar, name_en, latitude, longitude) values
  ('21111111-1111-4111-8111-111111111111', '11111111-1111-4111-8111-111111111111', 'الكرخ', 'Al-Karkh', 33.3300, 44.3500),
  ('21111111-2222-4222-8222-111111111111', '11111111-1111-4111-8111-111111111111', 'الرصافة', 'Al-Rusafa', 33.3200, 44.4000)
on conflict (id) do nothing;

-- نواحي الخضر والدراجي في المثنى (مثال مهمة)
insert into public.iq_governorates (id, name_ar, name_en, code, latitude, longitude) values
  ('22222222-2222-4222-8222-222222222222', 'المثنى', 'Al-Muthanna', 'MU', 30.5000, 45.5000)
on conflict (code) do nothing;

insert into public.iq_districts (id, governorate_id, name_ar, name_en, latitude, longitude) values
  ('32222222-2222-4222-8222-222222222222', '22222222-2222-4222-8222-222222222222', 'الخضر', 'Al-Khidhir', 30.3000, 45.7000),
  ('32222222-3333-4333-8333-222222222222', '22222222-2222-4222-8222-222222222222', 'السمawa', 'Al-Samawa', 31.3167, 45.2833)
on conflict (id) do nothing;

insert into public.iq_sub_districts (id, district_id, name_ar, name_en, latitude, longitude) values
  ('42222222-2222-4222-8222-222222222222', '32222222-2222-4222-8222-222222222222', 'الدراجي', 'Al-Diraji', 30.2500, 45.6500)
on conflict (id) do nothing;

-- محافظات إضافية (مرجعيات capital-known)
insert into public.iq_governorates (id, name_ar, name_en, code, latitude, longitude) values
  ('33333333-3333-4333-8333-333333333333', 'البصرة', 'Basra', 'BA', 30.5084, 47.7587),
  ('44444444-4444-4444-8444-444444444444', 'نينوى', 'Nineveh', 'NI', 36.3416, 43.1367),
  ('55555555-5555-4555-8555-555555555555', 'أربيل', 'Erbil', 'ER', 36.1911, 44.0091),
  ('66666666-6666-4666-8666-666666666666', 'السليمانية', 'Sulaymaniyah', 'SU', 35.5532, 45.4367)
on conflict (code) do nothing;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- تحذير البيانات: هذه مجموعة أولية للتطوير والاختبار. لتحديد التقسيم
-- الإداري بدقة عالية يلزم مصدر حدود جغرافية موثوق ( פוליגونات حقيقية)
-- لكل محافظة وقضاء وناحية. حتى توفره، يُستخدم أقرب نقطة مرجعيةknown
-- ويُدعم التحديد اليدوي للمنطقة.
-- =====================================================================
