-- =====================================================================
-- بث فوري لجدول public.stories — شريط القصص لدى المشاهدين الآخرين
-- =====================================================================
-- السبب المثبت بالفحص: جدول public.stories غير مشمول في منشور
-- supabase_realtime، فلا تصل أحداث INSERT/UPDATE/DELETE إلى تطبيق المشاهد
-- عندما ينشر حساب متابَع قصة جديدة أثناء بقائه في التطبيق.
--
-- ما يفعله هذا الترحيل:
--   * يضيف stories إلى منشور supabase_realtime إن لم يكن مضافاً.
--   * يضبط replica identity full لتمكين تقييم RLS على صف الحذف القديم
--     (إخفاء قصة محذوفة فوراً)، مع بقاء سياسات القراءة كما هي.
--   * لا يغيّر RLS ولا الخصوصية ولا الصلاحيات ولا أي بيانات.
--   * idempotent: إعادة تطبيقه آمنة.
-- =====================================================================

begin;

do $$
declare
  v_publication_oid oid;
  v_publish_all boolean;
begin
  select oid, puballtables
    into v_publication_oid, v_publish_all
  from pg_catalog.pg_publication
  where pubname = 'supabase_realtime';

  if v_publication_oid is null then
    raise notice 'publication supabase_realtime is absent; nothing to publish';
    return;
  end if;

  if to_regclass('public.stories') is null then
    raise notice 'public.stories does not exist; nothing to publish';
    return;
  end if;

  -- منشور FOR ALL TABLES ينشر الجدول ضمناً، وإضافة عضوية صريحة له خطأ.
  if not v_publish_all and not exists (
    select 1
    from pg_catalog.pg_publication_rel rel
    join pg_catalog.pg_class cls on cls.oid = rel.prrelid
    join pg_catalog.pg_namespace ns on ns.oid = cls.relnamespace
    where rel.prpubid = v_publication_oid
      and ns.nspname = 'public'
      and cls.relname = 'stories'
  ) then
    execute 'alter publication supabase_realtime add table public.stories';
    raise notice 'public.stories added to publication supabase_realtime';
  end if;
end $$;

do $$
begin
  if to_regclass('public.stories') is not null then
    alter table public.stories replica identity full;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
