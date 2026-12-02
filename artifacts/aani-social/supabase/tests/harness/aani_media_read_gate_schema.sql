-- مخطط اختباري مصغّر لبوابة قراءة الوسائط (20271215000000).
-- أدوار Supabase + auth.uid() + حالة التعطيل + قرار القراءة الأصلي في جدول
-- قرارات ثابت. الغرض اختبار البوابة نفسها: فحص الجلسة والتعطيل والتفويض
-- الكامل إلى قرار الدالة الأصلية. لا Supabase ولا شبكة ولا بيانات إنتاج.

create role anon;
create role authenticated;
create role service_role;

create schema if not exists auth;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('aani.test_uid', true), '')::uuid
$$;

-- حالة التعطيل كما تقرأها البوابة من الدالة الحقيقية (20271206000000/20271214000000).
create or replace function public.aani_current_account_suspended()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(current_setting('aani.test_suspended', true), '')::boolean, false)
$$;

-- قرار القراءة في المخطط المصغّر: صفوف ثابتة تحاكي قرار الدالة الأصلية
-- (ملكية/خصوصية/متابعة)، مع تسجيل كل نداء لإثبات أن البوابة فوّضت القرار.
-- ملاحظة: الدالة الحقيقية STABLE؛ هنا تُعلَن VOLATILE لأنها تكتب صف تدقيق
-- (PostgreSQL يرفض INSERT داخل دالة non-volatile)، والقرار نفسه من الجدول فقط.
create table public.aani_test_media_objects (
  object_name text primary key,
  readable boolean not null
);

create table public.aani_test_media_calls (
  object_name text not null,
  viewer uuid
);

create or replace function public.aani_can_read_media_object(p_object_name text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_viewer uuid := auth.uid();
begin
  if v_viewer is null then
    return false;
  end if;

  insert into public.aani_test_media_calls (object_name, viewer) values (p_object_name, v_viewer);

  -- الحساب المسجّل يقرأ ما سمح به القرار فقط: ملفات الآخرين/الخاصة مرفوضة.
  return coalesce((
    select media.readable
    from public.aani_test_media_objects as media
    where media.object_name = p_object_name
  ), false);
end;
$$;

revoke all on function public.aani_can_read_media_object(text) from public, anon;
grant execute on function public.aani_can_read_media_object(text) to authenticated;
revoke all on function public.aani_current_account_suspended() from public, anon, authenticated;

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, delete on public.aani_test_media_objects to service_role;
grant select, insert, delete on public.aani_test_media_calls to service_role;
