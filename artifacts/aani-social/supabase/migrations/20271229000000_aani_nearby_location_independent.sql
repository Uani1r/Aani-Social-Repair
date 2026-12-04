-- =====================================================================
-- تخزين موقع الأشخاص القريبين بشكل مستقل عن جدول الملف الشخصي (profiles)
-- =====================================================================
-- الغرض: فصل تحديد الموقع الجغرافي عن الملف الشخصي تماماً.
-- الموقع يُحدَّد عبر Geolocation API ويُحفظ في جدول مستقل
-- public.user_nearby_locations، ولا يُ 읽 من profiles.city/location ولا يُكتب فيها.
--
-- الأعمدة المدعومة: user_id، latitude، longitude، accuracy، captured_at، updated_at.
--
-- الأمان:
--   - RLS مفعّل على الجدول.
--   - لا يستطيع المستخدم قراءة أو تعديل موقع مستخدم آخر.
--   - لا تُكشف الإحداثيات الدقيقة لأحد عبر واجهة العرض القريبة (تُرجع الدالة
--     بيانات الشخص فقط دون إحداثياته).
--   - لا الوصول للعامة (anon محظور).
--   - الحسابات المعطلة مستبعدة من نتائج البحث (تُرحَّل في دالة البحث).
--
-- آمن لإعادة التشغيل (idempotent): create if not exists / create or replace.
-- =====================================================================

begin;

-- 1) جدول المواقع المستقل — سطر واحد لكل حساب (آخر موقع معروف).
create table if not exists public.user_nearby_locations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  latitude double precision not null check (latitude >= -90 and latitude <= 90),
  longitude double precision not null check (longitude >= -180 and longitude <= 180),
  accuracy double precision,
  captured_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2) تفعيل RLS وحصريّة الوصول لصاحب الحساب فقط.
alter table public.user_nearby_locations enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'user_nearby_locations'
      and policyname = 'aani_nearby_location_select_own'
  ) then
    create policy "aani_nearby_location_select_own" on public.user_nearby_locations
      for select to authenticated
      using (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'user_nearby_locations'
      and policyname = 'aani_nearby_location_insert_own'
  ) then
    create policy "aani_nearby_location_insert_own" on public.user_nearby_locations
      for insert to authenticated
      with check (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'user_nearby_locations'
      and policyname = 'aani_nearby_location_update_own'
  ) then
    create policy "aani_nearby_location_update_own" on public.user_nearby_locations
      for update to authenticated
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;
end
$$;

-- لا سياسة حذف للمستخدمين: المواقع تُحدّث 휫كتب فوقها (upsert) ولا تُحذَف من الواجهة.
-- لا منح لـ anon أو public على الإطلاق.

-- 3) فهرس يخدم البحث القريب بالإحداثيات.
create index if not exists user_nearby_locations_lat_lon_idx
  on public.user_nearby_locations (latitude, longitude);

-- 4) عمود updated_at يُحدّث تلقائياً عند كل تعديل.
create or replace function public.aani_set_updated_at()
returns trigger
language plpgsql
stable
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger where tgname = 'aani_user_nearby_locations_updated_at'
      and tgrelid = 'public.user_nearby_locations'::regclass
  ) then
    create trigger aani_user_nearby_locations_updated_at
      before update on public.user_nearby_locations
      for each row
      execute function public.aani_set_updated_at();
  end if;
end
$$;

-- 5) دالة كتابة الموقع (SECURITY DEFINER): يستدعيها العميل لحفظ موقعه الخاص فقط.
create or replace function public.aani_upsert_nearby_location(
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy double precision default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- حارس التعطيل: الحساب المعطّل لا يُحدّث موقعه.
  perform public.aani_assert_not_suspended();

  insert into public.user_nearby_locations (
    user_id, latitude, longitude, accuracy, captured_at, updated_at
  ) values (
    auth.uid(), p_latitude, p_longitude, p_accuracy, now(), now()
  )
  on conflict (user_id) do update set
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    accuracy = excluded.accuracy,
    captured_at = now(),
    updated_at = now();
end;
$$;

revoke all on function public.aani_upsert_nearby_location(double precision, double precision, double precision) from public, anon;
grant execute on function public.aani_upsert_nearby_location(double precision, double precision, double precision) to authenticated;

-- 6) دالة قراءة موقع المستخدم الخاص (SECURITY DEFINER): owner فقط.
create or replace function public.aani_my_nearby_location()
returns table (
  user_id uuid,
  latitude double precision,
  longitude double precision,
  accuracy double precision,
  captured_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select user_id, latitude, longitude, accuracy, captured_at, updated_at
  from public.user_nearby_locations
  where user_id = auth.uid();
end;
$$;

revoke all on function public.aani_my_nearby_location() from public, anon;
grant execute on function public.aani_my_nearby_location() to authenticated;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- ملاحظات التطبيق:
--   - لا يعدّل هذا الترحيل أي عمود في public.profiles (city/location/show_city).
--   - الموقع المستقل لا يشترط وجود مدينة في الملف الشخصي.
--   - لا يُنشر أي موقع في الواجهة الأمامية؛ الإحداثيات لا تُغادر الدوال RPC الآمنة.
-- =====================================================================
