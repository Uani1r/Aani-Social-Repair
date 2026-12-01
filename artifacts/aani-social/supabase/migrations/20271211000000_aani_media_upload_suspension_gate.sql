-- =====================================================================
-- 20271211000000 — رفع وسائط المجتمع ممنوع على الحساب المعطّل
-- =====================================================================
-- الثغرة: بوابة التعطيل كانت على القراءة وحدها. الحساب المعطّل لا يقرأ صفوف
-- الوسائط، لكنه يظل قادراً على **الرفع** إلى bucket `aani-media` ما دامت سياسة
-- الإدراج لا تفحص التعطيل، فيملأ bucketاً لا يقرأه.
--
-- الإصلاح: سياسة **restrictive** للإدراج على storage.objects تُقصر على
-- `authenticated`، فتُضاف (AND) إلى سياسات الإدراج القائمة ولا تلغيها:
--   - bucket آخر (ومنه `appeal-attachments`) لا يمسّه هذا الحارس، فيبقى تقديم
--     الطعن ممكناً للحساب المعطّل.
--   - bucket `aani-media` يُرفض فيه الإدراج حين يكون المستدعي معطّلاً.
-- وكذلك إدراج سجلات `media_assets` يُرفض للمعطّل (restrictive).
--
-- لا مسّ بمنح الإدراج ولا بالسياسات القائمة: الحارس يُضاف وحده.
-- =====================================================================

do $$
begin
  if to_regclass('storage.objects') is null then
    raise warning 'storage.objects غير موجود — تم تخطي حارس رفع الوسائط';
    return;
  end if;

  execute 'drop policy if exists aani_media_suspended_upload_block on storage.objects';
  execute $policy$
    create policy aani_media_suspended_upload_block on storage.objects
      as restrictive for insert to authenticated
      with check (
        bucket_id <> 'aani-media'
        or not public.aani_current_account_suspended()
      )
  $policy$;
end
$$;

do $$
begin
  if to_regclass('public.media_assets') is null then
    raise warning 'public.media_assets غير موجود — تم تخطي حارس إدراج سجلات الوسائط';
    return;
  end if;

  execute 'drop policy if exists aani_block_suspended_insert on public.media_assets';
  execute $policy$
    create policy aani_block_suspended_insert on public.media_assets
      as restrictive for insert to authenticated
      with check (not public.aani_current_account_suspended())
  $policy$;
end
$$;

-- ---------------------------------------------------------------------
-- تحقق داخل الترحيل
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_suspended_upload_block'
      and permissive = 'RESTRICTIVE' and cmd = 'INSERT'
  ) then
    raise exception 'ASSERT: the suspended upload block on storage.objects is missing';
  end if;

  if to_regclass('public.media_assets') is not null and not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'media_assets'
      and policyname = 'aani_block_suspended_insert'
      and permissive = 'RESTRICTIVE' and cmd = 'INSERT'
  ) then
    raise exception 'ASSERT: the suspended insert block on media_assets is missing';
  end if;

  -- الحارس لا يُلغي سياسات الإدراج القائمة: يبقى عدد السياسات المسموحة كما هو.
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and cmd = 'INSERT'
      and permissive = 'PERMISSIVE'
  ) then
    raise notice 'no permissive INSERT policy on storage.objects in this database — uploads stay closed by default';
  end if;
end
$$;

notify pgrst, 'reload schema';
