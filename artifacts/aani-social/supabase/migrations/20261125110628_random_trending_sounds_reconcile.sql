-- تصحيحي: استعادة random_trending_sounds(integer)
-- (الملف الأصلي 20270112000000_random_trending_sounds.sql لم يُطبَّق).
--
-- create or replace: آمن لإعادة التطبيق. security invoker: سياسات RLS على
-- public.sounds تُطبَّق على المستدعي (ممنوعة على anon، متاحة لـ authenticated).
-- volatile بلا stable: random() يجب أن يُقيَّم في كل استدعاء، وstable يوهم
-- بأن النتيجة ثابتة داخل الاستعلام الواحد.
begin;

-- جدول الأصوات يُنشأ في الترحيل 20270110000000؛ إنشاؤه هنا إن غاب يجعل الدالة
-- قابلة للإنشاء من قاعدة فارغة بلا تغيير شكل الجدول النهائي.
create table if not exists public.sounds (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  source_video_url text,
  creator_id uuid references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.random_trending_sounds(pool_size integer default 10)
returns table (id uuid, title text, source_video_url text)
language sql
security invoker
set search_path = public, pg_temp
as $$
  select s.id, s.title, s.source_video_url
  from public.sounds s
  order by random()
  limit greatest(1, least(coalesce(pool_size, 10), 50));
$$;

revoke all on function public.random_trending_sounds(integer) from public, anon;
grant execute on function public.random_trending_sounds(integer) to authenticated;

notify pgrst, 'reload schema';

commit;
