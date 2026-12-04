-- =====================================================================
-- Aani Social — منع قراءة وسائط الحساب المعطّل (الصور والفيديو والمرفقات)
-- الإصدار: 20271221000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271215000000 (بوابة قراءة الوسائط) و20271219000000
-- (aani_account_is_hidden) و20270207000000 (aani_media_owner_id)
-- و20270115000000 (media_assets وposts.media_asset_id).
--
-- الفجوة الأولى: البوابة كانت تحجب الحساب المعطّل **نفسه** فقط، ولا تفحص
-- صاحب الملف، فصوره وفيديوهاته ومرفقاته تُوقَّع وتُقرأ من أي مستخدم نشط.
--
-- الفجوة الثانية (الأخطر): مخرجات المعالجة `processed/<userId>/<assetId>.mp4`
-- لا يستخرج منها `aani_media_owner_id` أي هوية (المقطع الأول `processed`
-- ليس UUID)، فكانت تمرّ إلى قرار الدالة الأصلية بلا فحص تعطيل إطلاقاً؛
-- وكذلك أي مسار بلا هوية صاحب كان يفلت من الحارس بالطريقة نفسها.
--
-- الإصلاح (قبل تفويض القرار، وبلا أي توسيع لصلاحيات القراءة):
--   1. صاحب الملف من المسار مباشرة (aani/<userId>/… أو <userId>/…).
--   2. وإن غاب: مخرجات المعالجة تُربط بسجل `media_assets` **وبمنشوره**
--      (posts.media_asset_id)؛ فتُقرأ ملكية السجل وملكية المنشور من قاعدة
--      البيانات لا من المسار، ويُشترط تطابق معرّف المسار مع السجل (وإلا
--      فهو مسار مزوّر/غير مطابق ⇒ رفض).
--   3. يُفحص تعطيل `asset.user_id` و`post.user_id` قبل القرار.
--   4. مسار بلا هوية صاحب مُثبتة (لا في المسار ولا في سجل مطابق) ⇒ رفض،
--      فلا يبقى أي طريق يفلت من فحص التعطيل.
--   5. قرار `aani_can_read_media_object` يبقى كما هو ويُعاد حرفياً حين يمرّ
--      كل ما سبق (ملكية/خصوصية/متابعة/ستوري/محادثة/إشعار).
--
-- مسارات التطبيق الفعلية: ImageKit (`/api/media/imagekit-sign` يستدعي
-- aani_can_read_media_object_gated بجلسة المستدعي) وStorage (سياسات
-- storage.objects أدناه). لا تغيير لترتيب Feed/Reels ولا للبلاغات ولا
-- للإشعارات ولا للنظام المالي. إعادة التطبيق آمنة.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة صريحة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_can_read_media_object_gated(text)') is null then
    raise exception 'apply 20271215000000 (media read gate) before 20271221000000';
  end if;
  if to_regprocedure('public.aani_media_owner_id(text)') is null then
    raise exception 'apply 20270207000000 (media owner id) before 20271221000000';
  end if;
  if to_regprocedure('public.aani_account_is_hidden(uuid)') is null then
    raise exception 'apply 20271219000000 (suspension helper) before 20271221000000';
  end if;
  if to_regprocedure('public.aani_current_account_suspended()') is null then
    raise exception 'apply 20271206000000 (viewer suspension) before 20271221000000';
  end if;
  if to_regclass('public.media_assets') is null or to_regclass('public.posts') is null then
    raise exception 'apply 20270115000000 (media_assets and posts.media_asset_id) before 20271221000000';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) مساعدا مخرجات المعالجة: الملكية من media_assets ومنشوره، لا من المسار
--    (definer/stable، ولا يُستدعيان من العميل؛ تستدعيهما البوابة وحدها)
-- ---------------------------------------------------------------------
create or replace function public.aani_media_content_owner(p_object_name text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_segments text[];
  v_asset_id uuid;
  v_asset_user uuid;
begin
  -- المسار المتوقع: processed/<userId>/<assetId>.mp4 (مع استعلام اختياري).
  v_segments := string_to_array(
    split_part(btrim(coalesce(p_object_name, ''), '/'), '?', 1), '/'
  );
  if cardinality(v_segments) < 3 or v_segments[1] <> 'processed' then
    return null;
  end if;
  if v_segments[2] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;

  v_asset_id := (regexp_match(
    v_segments[3],
    '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'
  ))[1]::uuid;
  if v_asset_id is null then
    return null;
  end if;

  -- سجل حقيقي مطابق: معرّف السجل وصاحبه في المسار نفسه، وإلا فلا نسبة.
  select asset.user_id into v_asset_user
  from public.media_assets as asset
  where asset.id = v_asset_id
    and asset.user_id = v_segments[2]::uuid;

  if v_asset_user is null then
    return null;
  end if;

  return v_asset_user;
end;
$$;

create or replace function public.aani_media_content_post_owner(p_object_name text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_segments text[];
  v_asset_id uuid;
  v_post_user uuid;
begin
  v_segments := string_to_array(
    split_part(btrim(coalesce(p_object_name, ''), '/'), '?', 1), '/'
  );
  if cardinality(v_segments) < 3 or v_segments[1] <> 'processed' then
    return null;
  end if;
  if v_segments[2] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;

  v_asset_id := (regexp_match(
    v_segments[3],
    '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'
  ))[1]::uuid;
  if v_asset_id is null then
    return null;
  end if;

  select post.user_id into v_post_user
  from public.posts as post
  where post.media_asset_id = v_asset_id
  limit 1;

  return v_post_user;
end;
$$;

comment on function public.aani_media_content_owner(text) is
  'صاحب سجل media_assets لمسار processed/<userId>/<assetId>.mp4 (ويشترط تطابق معرّف المسار مع السجل). null إن لم يُثبت السجل — فلا نسبة بلا دليل.';
comment on function public.aani_media_content_post_owner(text) is
  'صاحب المنشور المرتبط بسجل media_assets للمسار processed/<userId>/<assetId>.mp4. null إن لم يوجد منشور مرتبط.';

revoke all on function public.aani_media_content_owner(text) from public, anon, authenticated;
revoke all on function public.aani_media_content_post_owner(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) البوابة: جلسة ← قارئ معطّل ← صاحب الملف (مسار/سجل/منشور) ← القرار
--    الملكية بلا دليل ⇒ رفض؛ والقرار الأصلي يُعاد كما هو ولا يُوسَّع.
-- ---------------------------------------------------------------------
create or replace function public.aani_can_read_media_object_gated(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_viewer uuid := auth.uid();
  v_owner text;
  v_asset_owner uuid;
  v_post_owner uuid;
begin
  -- بلا جلسة: لا قراءة ولا توقيع لأي ملف (fail-closed).
  if v_viewer is null then
    return false;
  end if;

  -- الحساب المعطّل: لا وسائط مجتمع مهما كان قرار الدالة الأصلية.
  if public.aani_current_account_suspended() then
    return false;
  end if;

  -- صاحب الملف المعطّل: لا وسائط له لأي مستدعٍ، قبل أي قرار قراءة.
  v_owner := public.aani_media_owner_id(p_object_name);

  if v_owner is not null then
    if public.aani_account_is_hidden(v_owner::uuid) then
      return false;
    end if;
  else
    -- مخرجات المعالجة processed/<userId>/<assetId>.mp4: الملكية من السجل
    -- ومن المنشور المرتبط به، ويُفحص تعطيل الاثنين.
    v_asset_owner := public.aani_media_content_owner(p_object_name);
    if v_asset_owner is null then
      -- بلا هوية صاحب مُثبتة (مسار مزوّر أو غير مطابق أو غير معروف): رفض.
      return false;
    end if;

    v_post_owner := public.aani_media_content_post_owner(p_object_name);
    if v_post_owner is not null and v_post_owner <> v_asset_owner then
      -- سجل ومنشور مختلفا الملكية: مسار غير مطابق ⇒ رفض.
      return false;
    end if;

    if public.aani_account_is_hidden(v_asset_owner) then
      return false;
    end if;
    if v_post_owner is not null and public.aani_account_is_hidden(v_post_owner) then
      return false;
    end if;
  end if;

  -- القرار كله للدالة الأصلية: الملكية والخصوصية والمتابعة والستوري
  -- والمحادثة والأصوات والمرفقات — لا قاعدة بديلة هنا.
  return coalesce(public.aani_can_read_media_object(p_object_name), false);
end;
$$;

revoke all on function public.aani_can_read_media_object_gated(text)
  from public, anon, authenticated;
grant execute on function public.aani_can_read_media_object_gated(text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 3) مسار التخزين المباشر: السياسات تمرّ على البوابة نفسها
--    (يُتخطّى إن لم يوجد storage.objects — قاعدة CI بلا storage هنا،
--    ويُغطّى في مخطط اختبار التخزين المستقل).
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage.objects غائب — مسار ImageKit وحده مُغطّى في هذه القاعدة';
    return;
  end if;

  if to_regclass('storage.buckets') is not null then
    update storage.buckets set public = false where id = 'aani-media';
  end if;

  execute 'drop policy if exists "Aani media is readable by signed-in users" on storage.objects';
  execute $policy$
    create policy "Aani media is readable by signed-in users" on storage.objects
      for select to authenticated
      using (
        bucket_id = 'aani-media'
        and public.aani_can_read_media_object_gated(name)
      )
  $policy$;

  execute 'drop policy if exists aani_media_objects_read_guard on storage.objects';
  execute $policy$
    create policy aani_media_objects_read_guard on storage.objects
      as restrictive for select to authenticated
      using (
        bucket_id <> 'aani-media'
        or public.aani_can_read_media_object_gated(name)
      )
  $policy$;

  execute 'drop policy if exists aani_media_suspended_block on storage.objects';
  execute $policy$
    create policy aani_media_suspended_block on storage.objects
      as restrictive for select to authenticated
      using (
        bucket_id <> 'aani-media'
        or not public.aani_current_account_suspended()
      )
  $policy$;
end
$$;

-- ---------------------------------------------------------------------
-- 4) تحقق مستقل (1): عقد البوابة وترتيب الفحوص والصلاحيات، والأصلية لم تُمسّ
-- ---------------------------------------------------------------------
do $$
declare
  v_oid oid := to_regprocedure('public.aani_can_read_media_object_gated(text)');
  v_proc record;
  v_source text;
  v_original text;
  v_session integer;
  v_viewer integer;
  v_owner integer;
  v_asset integer;
  v_decision integer;
begin
  if v_oid is null then
    raise exception 'ASSERT: the media gate was not created';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig, proc.prosrc
    into v_proc
  from pg_proc as proc
  where proc.oid = v_oid;

  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: the media gate must stay definer and stable';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: the media gate must return boolean';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: the media gate must pin search_path';
  end if;

  v_source := lower(coalesce(v_proc.prosrc, ''));
  v_session := position('if v_viewer is null' in v_source);
  v_viewer := position('aani_current_account_suspended' in v_source);
  v_owner := position('aani_media_owner_id' in v_source);
  v_asset := position('aani_media_content_owner' in v_source);
  v_decision := position('aani_can_read_media_object(p_object_name)' in v_source);

  if v_session = 0 or v_viewer = 0 or v_owner = 0 or v_asset = 0 or v_decision = 0 then
    raise exception 'ASSERT: the media gate lost one of its checks';
  end if;
  if not (v_session < v_viewer and v_viewer < v_owner and v_owner < v_asset and v_asset < v_decision) then
    raise exception 'ASSERT: the media gate checks are out of order';
  end if;
  if position('aani_media_content_post_owner' in v_source) = 0 then
    raise exception 'ASSERT: the media gate must check the linked post owner';
  end if;
  if position('aani_account_is_hidden' in v_source) = 0 then
    raise exception 'ASSERT: the media gate must check the object owner suspension';
  end if;
  if position('if v_asset_owner is null then' in v_source) = 0 then
    raise exception 'ASSERT: the media gate must refuse a path without a proven owner';
  end if;

  if has_function_privilege('anon', 'public.aani_can_read_media_object_gated(text)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the media gate';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_can_read_media_object_gated(text)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the media gate';
  end if;

  select proc.prosrc into v_original
  from pg_proc as proc
  where proc.oid = 'public.aani_can_read_media_object(text)'::regprocedure;

  if coalesce(v_original, '') = '' then
    raise exception 'ASSERT: the original media decision is missing';
  end if;
  if v_original like '%aani_can_read_media_object_gated%' then
    raise exception 'ASSERT: the original media decision must not call the gate';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) تحقق مستقل (2): مساعدا مخرجات المعالجة (definer/stable/بحث مثبت/غير عميلية)
-- ---------------------------------------------------------------------
do $$
declare
  v_helper text;
  v_oid oid;
  v_proc record;
begin
  foreach v_helper in array array[
    'public.aani_media_content_owner(text)',
    'public.aani_media_content_post_owner(text)'
  ] loop
    v_oid := to_regprocedure(v_helper);
    if v_oid is null then
      raise exception 'ASSERT: % is missing', v_helper;
    end if;

    select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
      into v_proc
    from pg_proc as proc
    where proc.oid = v_oid;

    if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
      raise exception 'ASSERT: % must be definer and stable', v_helper;
    end if;
    if v_proc.prorettype <> 'uuid'::regtype then
      raise exception 'ASSERT: % must return uuid', v_helper;
    end if;
    if v_proc.proconfig is null
       or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
      raise exception 'ASSERT: % must pin search_path', v_helper;
    end if;
    if has_function_privilege('authenticated', v_helper, 'EXECUTE')
       or has_function_privilege('anon', v_helper, 'EXECUTE') then
      raise exception 'ASSERT: % must not be client-callable', v_helper;
    end if;
  end loop;
end
$$;

-- ---------------------------------------------------------------------
-- 6) تحقق مستقل (3): البقّة خاصة، وسياسة القراءة المتساهلة وحدها
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage.objects غائب — لا سياسات تخزين للتحقق منها';
    return;
  end if;

  if to_regclass('storage.buckets') is not null
     and exists (select 1 from storage.buckets where id = 'aani-media')
     and (select bucket.public from storage.buckets as bucket where bucket.id = 'aani-media') then
    raise exception 'ASSERT: bucket aani-media must be private (public URLs bypass RLS)';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'Aani media is readable by signed-in users'
  ) then
    raise exception 'ASSERT: the storage read policy is missing';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'Aani media is readable by signed-in users'
      and (permissive <> 'PERMISSIVE' or cmd <> 'SELECT')
  ) then
    raise exception 'ASSERT: the storage read policy must be a permissive SELECT policy';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'Aani media is readable by signed-in users'
      and coalesce(qual, '') not ilike '%aani_can_read_media_object_gated%'
  ) then
    raise exception 'ASSERT: the storage read policy must call the media gate';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 7) تحقق مستقل (4): aani_media_objects_read_guard وحدها
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_objects_read_guard'
  ) then
    raise exception 'ASSERT: aani_media_objects_read_guard is missing';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_objects_read_guard'
      and (permissive <> 'RESTRICTIVE' or cmd <> 'SELECT')
  ) then
    raise exception 'ASSERT: aani_media_objects_read_guard must be a restrictive SELECT policy';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_objects_read_guard'
      and coalesce(qual, '') not ilike '%aani_can_read_media_object_gated%'
  ) then
    raise exception 'ASSERT: aani_media_objects_read_guard must call the media gate';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 8) تحقق مستقل (5): aani_media_suspended_block وحدها
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_suspended_block'
  ) then
    raise exception 'ASSERT: aani_media_suspended_block is missing';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_suspended_block'
      and (permissive <> 'RESTRICTIVE' or cmd <> 'SELECT')
  ) then
    raise exception 'ASSERT: aani_media_suspended_block must be a restrictive SELECT policy';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_suspended_block'
      and coalesce(qual, '') not ilike '%aani_current_account_suspended%'
  ) then
    raise exception 'ASSERT: aani_media_suspended_block must check the viewer suspension';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- تحقق يدوي اختياري بعد التطبيق (قراءة فقط، لا يُنفَّذ هنا):
--
-- 1) بصفتك مستخدماً نشطاً، اطلب توقيعاً لملف صاحبه معطّل: 403 من المسار.
--    select public.aani_can_read_media_object_gated(
--      '<endpoint>/aani/<suspended_user_id>/posts/cover.jpg');
-- 2) مخرجات المعالجة لصاحب معطّل:
--    select public.aani_can_read_media_object_gated(
--      'processed/<suspended_user_id>/<asset_id>.mp4');   -- false
-- 3) مسار بلا هوية صاحب:
--    select public.aani_can_read_media_object_gated(
--      'processed/not-a-uuid/<asset_id>.mp4');             -- false
-- 4) بعد انتهاء التعطيل أو رفعه: الملف يعود مقروءاً فوراً (لا نسخ ولا حذف).
-- =====================================================================
