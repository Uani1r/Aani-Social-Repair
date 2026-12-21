\set ON_ERROR_STOP on
\pset pager off

-- ============================================================================
-- اختبار إصلاح حفظ التعليقات (20280114000000)
--
-- 1. العقد: RLS مفعّلة، الدالة definer/stable/search_path مغلق، الحراس
--    تقييدية، وسياسات INSERT تحفظ user_id = auth.uid() و
--    aani_can_comment_on_post.
-- 2. INSERT ... RETURNING لتعليق جديد يعيد الصف (لا تحجبه سياسة القراءة).
-- 3. التعليق يظهر بعد إعادة تحميل المنشور، وكذلك الردود وتعليقات الصور.
-- 4. غير المصرح له لا يعلّق: حساب خاص بلا متابعة، hide_comments،
--    visibility = private، comments_disabled، وuser_id غير المطابق.
-- 5. خصوصية المنشورات والحسابات الخاصة والمقيّدة تبقى لبقية المستخدمين،
--    وصاحب التعليق يقرأ تعليقه حتى بعد زوال المتابعة.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0) العقد والسياسات
-- ============================================================================
do $$
declare
  v_definer boolean;
  v_volatile "char";
  v_rettype oid;
  v_config text[];
  v_qual text;
  v_check text;
  v_roles name[];
  v_count integer;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.comments'::regclass) then
    raise exception 'ASSERT: RLS على public.comments يجب أن تبقى مفعّلة';
  end if;

  select prosecdef, provolatile, prorettype, proconfig
    into v_definer, v_volatile, v_rettype, v_config
  from pg_proc
  where oid = 'public.aani_comment_visible_under_restriction(uuid, uuid)'::regprocedure;

  if not found then
    raise exception 'ASSERT: النسخة ذات المعاملين من aani_comment_visible_under_restriction غائبة';
  end if;
  if v_definer is not true or v_volatile <> 's' or v_rettype <> 'boolean'::regtype then
    raise exception 'ASSERT: aani_comment_visible_under_restriction يجب أن تكون definer/stable/boolean';
  end if;
  if v_config is null or not (array_to_string(v_config, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: aani_comment_visible_under_restriction يجب أن تثبّت search_path';
  end if;
  if has_function_privilege(
    'authenticated',
    'public.aani_comment_visible_under_restriction(uuid, uuid)'::regprocedure,
    'EXECUTE'
  ) is not true then
    raise exception 'ASSERT: authenticated يجب أن تملك EXECUTE على دالة التقييد';
  end if;
  if has_function_privilege(
    'anon',
    'public.aani_comment_visible_under_restriction(uuid, uuid)'::regprocedure,
    'EXECUTE'
  ) then
    raise exception 'ASSERT: anon يجب ألا تملك EXECUTE على دالة التقييد';
  end if;

  select coalesce(qual, ''), roles into v_qual, v_roles
  from pg_policies
  where schemaname = 'public'
    and tablename = 'comments'
    and policyname = 'aani_comments_restriction_read_guard'
    and permissive = 'RESTRICTIVE'
    and cmd = 'SELECT';
  if v_qual is null or v_qual = '' then
    raise exception 'ASSERT: aani_comments_restriction_read_guard يجب أن تبقى restrictive select';
  end if;
  if v_roles is distinct from array['authenticated']::name[] then
    raise exception 'ASSERT: aani_comments_restriction_read_guard موجّهة إلى % بدل authenticated', v_roles;
  end if;
  if position('user_id' in v_qual) = 0
     or position('auth.uid()' in v_qual) = 0
     or position('aani_comment_visible_under_restriction' in v_qual) = 0 then
    raise exception 'ASSERT: aani_comments_restriction_read_guard لا تسمح لصاحب التعليق: %', v_qual;
  end if;

  select coalesce(qual, ''), roles into v_qual, v_roles
  from pg_policies
  where schemaname = 'public'
    and tablename = 'comments'
    and policyname = 'aani_comments_privacy_read_guard'
    and permissive = 'RESTRICTIVE'
    and cmd = 'SELECT';
  if v_qual is null or v_qual = '' then
    raise exception 'ASSERT: aani_comments_privacy_read_guard يجب أن تبقى restrictive select';
  end if;
  if v_roles is distinct from array['authenticated']::name[] then
    raise exception 'ASSERT: aani_comments_privacy_read_guard موجّهة إلى % بدل authenticated', v_roles;
  end if;
  if position('user_id' in v_qual) = 0
     or position('auth.uid()' in v_qual) = 0
     or position('aani_can_view_post_comments' in v_qual) = 0 then
    raise exception 'ASSERT: aani_comments_privacy_read_guard لا تسمح لصاحب التعليق: %', v_qual;
  end if;

  select count(*) into v_count
  from pg_policies
  where schemaname = 'public'
    and tablename = 'comments'
    and cmd = 'SELECT'
    and permissive = 'PERMISSIVE'
    and 'authenticated' = any(roles)
    and coalesce(qual, '') <> '';
  if v_count < 1 then
    raise exception 'ASSERT: لا توجد سياسة قراءة permissive للمصادقين تُجمع معها الحراس';
  end if;

  select coalesce(with_check, ''), roles into v_check, v_roles
  from pg_policies
  where schemaname = 'public'
    and tablename = 'comments'
    and policyname = 'Users can create comments as themselves'
    and permissive = 'PERMISSIVE'
    and cmd = 'INSERT';
  if v_check is null or v_check = '' then
    raise exception 'ASSERT: سياسة INSERT المتساهلة غائبة';
  end if;
  if v_roles is distinct from array['authenticated']::name[] then
    raise exception 'ASSERT: سياسة INSERT المتساهلة موجّهة إلى % بدل authenticated', v_roles;
  end if;
  if position('user_id' in v_check) = 0 or position('auth.uid()' in v_check) = 0 then
    raise exception 'ASSERT: سياسة INSERT المتساهلة لا تشترط user_id = auth.uid(): %', v_check;
  end if;

  select coalesce(with_check, ''), roles into v_check, v_roles
  from pg_policies
  where schemaname = 'public'
    and tablename = 'comments'
    and policyname = 'aani_comments_privacy_insert_guard'
    and permissive = 'RESTRICTIVE'
    and cmd = 'INSERT';
  if v_check is null or v_check = '' then
    raise exception 'ASSERT: حارس INSERT التقييدي غائب';
  end if;
  if v_roles is distinct from array['authenticated']::name[] then
    raise exception 'ASSERT: حارس INSERT موجّه إلى % بدل authenticated', v_roles;
  end if;
  if position('user_id' in v_check) = 0
     or position('auth.uid()' in v_check) = 0
     or position('aani_can_comment_on_post' in v_check) = 0 then
    raise exception 'ASSERT: حارس INSERT لا يشترط user_id = auth.uid() و aani_can_comment_on_post: %', v_check;
  end if;

  -- الدالة: صاحب التعليق يقرأ تعليقه دائماً، والتقييد يمنع غيره.
  perform set_config('request.jwt.claim.sub', '77777777-7777-4777-8777-777777777777', true);
  if public.aani_comment_visible_under_restriction(
    'a0000000-0000-4000-8000-000000000001',
    '66666666-6666-4666-8666-666666666666'
  ) is not false then
    raise exception 'ASSERT: التقييد يجب أن يحجب تعليق الحساب المقيّد عن القارئ الآخر';
  end if;

  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
  if public.aani_comment_visible_under_restriction(
    'a0000000-0000-4000-8000-000000000001',
    '66666666-6666-4666-8666-666666666666'
  ) is not true then
    raise exception 'ASSERT: صاحب المنشور يجب أن يرى تعليق الحساب المقيّد';
  end if;

  perform set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', true);
  if public.aani_comment_visible_under_restriction(
    'a0000000-0000-4000-8000-000000000001',
    '66666666-6666-4666-8666-666666666666'
  ) is not true then
    raise exception 'ASSERT: صاحب التعليق المقيّد يجب أن يرى تعليقه';
  end if;

  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
  if public.aani_comment_visible_under_restriction(
    'a0000000-0000-4000-8000-000000000001',
    '55555555-5555-4555-8555-555555555555'
  ) is not false then
    raise exception 'ASSERT: الزوج (post_id, author_id) بلا تعليق حقيقي يجب أن يُرفض';
  end if;
  if public.aani_comment_visible_under_restriction(
    'a0000000-0000-4000-8000-000000000001',
    '22222222-2222-4222-8222-222222222222'
  ) is not true then
    raise exception 'ASSERT: صاحب التعليق العادي يجب أن يرى تعليقه';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 1) تعليق جديد: INSERT ... RETURNING يعيد الصف ثم يظهر بعد إعادة التحميل
-- ----------------------------------------------------------------------------
begin;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
set local role authenticated;
do $$
declare
  v_id uuid;
  v_post_id uuid;
  v_user_id uuid;
  v_content text;
  v_created_at timestamptz;
begin
  insert into public.comments (id, post_id, user_id, content)
  values (
    'e0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000001',
    '22222222-2222-4222-8222-222222222222',
    'تعليق جديد بعد الإصلاح'
  )
  returning id, post_id, user_id, content, created_at
    into v_id, v_post_id, v_user_id, v_content, v_created_at;

  if v_id is null then
    raise exception 'ASSERT: INSERT ... RETURNING لم يُعِد الصف الجديد — سياسة القراءة تحجبه';
  end if;
  if v_id <> 'e0000000-0000-4000-8000-000000000001'::uuid
     or v_post_id <> 'a0000000-0000-4000-8000-000000000001'::uuid
     or v_user_id <> '22222222-2222-4222-8222-222222222222'::uuid
     or v_content <> 'تعليق جديد بعد الإصلاح'
     or v_created_at is null then
    raise exception 'ASSERT: الصف المُعاد من INSERT لا يطابق المُدرَج';
  end if;
end
$$;
reset role;
commit;

begin;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
set local role authenticated;
do $$
begin
  if not exists (
    select 1
    from public.comments
    where id = 'e0000000-0000-4000-8000-000000000001'::uuid
      and post_id = 'a0000000-0000-4000-8000-000000000001'::uuid
      and user_id = '22222222-2222-4222-8222-222222222222'::uuid
      and content = 'تعليق جديد بعد الإصلاح'
  ) then
    raise exception 'ASSERT: التعليق الجديد لا يظهر بعد إعادة تحميل المنشور';
  end if;
end
$$;
reset role;
commit;

-- ----------------------------------------------------------------------------
-- 2) الرد: يُحفظ ويعود صاحبه في RETURNING ويظهر في القائمة
-- ----------------------------------------------------------------------------
begin;
select set_config('request.jwt.claim.sub', '77777777-7777-4777-8777-777777777777', true);
set local role authenticated;
do $$
declare
  v_id uuid;
  v_parent_id uuid;
begin
  insert into public.comments (id, post_id, user_id, parent_id, content)
  values (
    'e0000000-0000-4000-8000-000000000002',
    'a0000000-0000-4000-8000-000000000001',
    '77777777-7777-4777-8777-777777777777',
    'e0000000-0000-4000-8000-000000000001',
    'رد على تعليق'
  )
  returning id, parent_id into v_id, v_parent_id;

  if v_id is null then
    raise exception 'ASSERT: INSERT ... RETURNING للرد لم يُعِد الصف';
  end if;
  if v_parent_id <> 'e0000000-0000-4000-8000-000000000001'::uuid then
    raise exception 'ASSERT: parent_id للرد غير محفوظ: %', v_parent_id;
  end if;
end
$$;
reset role;
commit;

begin;
select set_config('request.jwt.claim.sub', '77777777-7777-4777-8777-777777777777', true);
set local role authenticated;
do $$
begin
  if not exists (
    select 1
    from public.comments
    where id = 'e0000000-0000-4000-8000-000000000002'::uuid
      and parent_id = 'e0000000-0000-4000-8000-000000000001'::uuid
      and content = 'رد على تعليق'
  ) then
    raise exception 'ASSERT: الرد لا يظهر بعد إعادة تحميل المنشور';
  end if;
end
$$;
reset role;
commit;

-- ----------------------------------------------------------------------------
-- 3) تعليق مصحوب بصورة: يُحفظ ويعود في RETURNING مع image_url
-- ----------------------------------------------------------------------------
begin;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
set local role authenticated;
do $$
declare
  v_id uuid;
  v_image_url text;
begin
  insert into public.comments (id, post_id, user_id, content, image_url)
  values (
    'e0000000-0000-4000-8000-000000000003',
    'a0000000-0000-4000-8000-000000000001',
    '22222222-2222-4222-8222-222222222222',
    'تعليق مصحوب بصورة',
    'https://example.test/comments/photo.jpg'
  )
  returning id, image_url into v_id, v_image_url;

  if v_id is null then
    raise exception 'ASSERT: INSERT ... RETURNING لتعليق الصورة لم يُعِد الصف';
  end if;
  if v_image_url <> 'https://example.test/comments/photo.jpg' then
    raise exception 'ASSERT: image_url لم يُحفظ في تعليق الصورة: %', v_image_url;
  end if;
end
$$;
reset role;
commit;

begin;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
set local role authenticated;
do $$
begin
  if not exists (
    select 1
    from public.comments
    where id = 'e0000000-0000-4000-8000-000000000003'::uuid
      and image_url = 'https://example.test/comments/photo.jpg'
  ) then
    raise exception 'ASSERT: تعليق الصورة لا يظهر بعد إعادة تحميل المنشور';
  end if;
end
$$;
reset role;
commit;

-- ----------------------------------------------------------------------------
-- 3ب) تعليقان متطابقان تماماً: معرّفان مستقلان ولا خلط في RETURNING
-- ----------------------------------------------------------------------------
begin;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
set local role authenticated;
do $$
declare
  v_first uuid;
  v_second uuid;
begin
  insert into public.comments (id, post_id, user_id, content)
  values (
    'e0000000-0000-4000-8000-000000000006',
    'a0000000-0000-4000-8000-000000000001',
    '22222222-2222-4222-8222-222222222222',
    'تعليق مكرر متزامن'
  )
  returning id into v_first;

  insert into public.comments (id, post_id, user_id, content)
  values (
    'e0000000-0000-4000-8000-000000000007',
    'a0000000-0000-4000-8000-000000000001',
    '22222222-2222-4222-8222-222222222222',
    'تعليق مكرر متزامن'
  )
  returning id into v_second;

  if v_first is null or v_second is null then
    raise exception 'ASSERT: INSERT ... RETURNING لأحد التعليقين المتطابقين لم يُعِد الصف';
  end if;
  if v_first = v_second then
    raise exception 'ASSERT: تعليقان متطابقان أعادا المعرّف نفسه: %', v_first;
  end if;
  if v_first <> 'e0000000-0000-4000-8000-000000000006'::uuid
     or v_second <> 'e0000000-0000-4000-8000-000000000007'::uuid then
    raise exception 'ASSERT: RETURNING خلط بين التعليقين المتطابقين: % / %', v_first, v_second;
  end if;
end
$$;
reset role;
commit;

begin;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
set local role authenticated;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.comments
  where id in (
      'e0000000-0000-4000-8000-000000000006'::uuid,
      'e0000000-0000-4000-8000-000000000007'::uuid
    )
    and post_id = 'a0000000-0000-4000-8000-000000000001'::uuid
    and user_id = '22222222-2222-4222-8222-222222222222'::uuid
    and content = 'تعليق مكرر متزامن';
  if v_count <> 2 then
    raise exception 'ASSERT: يجب أن يبقى التعليقان المتطابقان صفين مستقلين (وجد %)', v_count;
  end if;
end
$$;
reset role;
commit;

-- ----------------------------------------------------------------------------
-- 4) الحساب الخاص: غير المتابع لا يعلّق، والمتابع يعلّق ويقرأ، ثم يبقى
--    تعليقه مقروءاً لصاحبه بعد إلغاء المتابعة، ومخفيّاً عن الغير
-- ----------------------------------------------------------------------------
begin;
select set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', true);
set local role authenticated;
do $$
declare
  v_rejected boolean := false;
begin
  begin
    insert into public.comments (id, post_id, user_id, content)
    values (
      'e0000000-0000-4000-8000-000000000010',
      'a0000000-0000-4000-8000-000000000002',
      '55555555-5555-4555-8555-555555555555',
      'تعليق غير متابع'
    );
    raise exception 'ASSERT: غير المتابع يجب أن يُمنع من التعليق على حساب خاص';
  exception
    when insufficient_privilege then
      v_rejected := true;
    when others then
      if sqlerrm like 'ASSERT:%' then
        raise;
      end if;
      raise;
  end;
  if not v_rejected then
    raise exception 'ASSERT: غير المتابع لم يُمنع بسياسة RLS';
  end if;
end
$$;
reset role;
commit;

begin;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
set local role authenticated;
do $$
declare
  v_id uuid;
begin
  insert into public.comments (id, post_id, user_id, content)
  values (
    'e0000000-0000-4000-8000-000000000004',
    'a0000000-0000-4000-8000-000000000002',
    '44444444-4444-4444-8444-444444444444',
    'تعليق متابع جديد'
  )
  returning id into v_id;

  if v_id is null then
    raise exception 'ASSERT: المتابع المعتمد يجب أن يعلّق ويُعيد صفه في RETURNING';
  end if;
end
$$;
reset role;
commit;

begin;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
set local role authenticated;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.comments
  where post_id = 'a0000000-0000-4000-8000-000000000002'::uuid
    and id in (
      'b0000000-0000-4000-8000-000000000004'::uuid,
      'e0000000-0000-4000-8000-000000000004'::uuid
    );
  if v_count <> 2 then
    raise exception 'ASSERT: المتابع لا يرى تعليقاته على الحساب الخاص (وجد %)', v_count;
  end if;
end
$$;
reset role;
commit;

begin;
select set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', true);
set local role authenticated;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.comments
  where post_id = 'a0000000-0000-4000-8000-000000000002'::uuid;
  if v_count <> 0 then
    raise exception 'ASSERT: غير المتابع لا يقرأ تعليقات الحساب الخاص (وجد %)', v_count;
  end if;
end
$$;
reset role;
commit;

-- إلغاء المتابعة: صاحب التعليق يبقى قارئاً لتعليقه، والغير يبقى محجوباً.
delete from public.follows
where follower_id = '44444444-4444-4444-8444-444444444444'
  and following_id = '33333333-3333-4333-8333-333333333333';

begin;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
set local role authenticated;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.comments
  where post_id = 'a0000000-0000-4000-8000-000000000002'::uuid
    and user_id = '44444444-4444-4444-8444-444444444444'::uuid;
  if v_count <> 2 then
    raise exception 'ASSERT: صاحب التعليق يجب أن يقرأ تعليقاته بعد إلغاء المتابعة (وجد %)', v_count;
  end if;
end
$$;
reset role;
commit;

begin;
select set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', true);
set local role authenticated;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.comments
  where post_id = 'a0000000-0000-4000-8000-000000000002'::uuid;
  if v_count <> 0 then
    raise exception 'ASSERT: الحساب الخاص يجب أن يبقى محجوباً عن غير المتابع (وجد %)', v_count;
  end if;
end
$$;
reset role;
commit;

-- ----------------------------------------------------------------------------
-- 5) منع غير المصرح له: hide_comments وvisibility = private و
--    comments_disabled وuser_id غير المطابق
-- ----------------------------------------------------------------------------
begin;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
set local role authenticated;
do $$
declare
  v_rejected boolean;
begin
  -- hide_comments
  v_rejected := false;
  begin
    insert into public.comments (id, post_id, user_id, content)
    values (
      'e0000000-0000-4000-8000-000000000012',
      'a0000000-0000-4000-8000-000000000004',
      '22222222-2222-4222-8222-222222222222',
      'تعليق على منشور مخفي التعليقات'
    );
  exception
    when insufficient_privilege then
      v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: hide_comments يجب أن يمنع غير المالك من التعليق';
  end if;

  -- visibility = private
  v_rejected := false;
  begin
    insert into public.comments (id, post_id, user_id, content)
    values (
      'e0000000-0000-4000-8000-000000000013',
      'a0000000-0000-4000-8000-000000000003',
      '22222222-2222-4222-8222-222222222222',
      'تعليق على منشور خاص'
    );
  exception
    when insufficient_privilege then
      v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: visibility = private يجب أن يمنع غير المالك من التعليق';
  end if;

  -- comments_disabled
  v_rejected := false;
  begin
    insert into public.comments (id, post_id, user_id, content)
    values (
      'e0000000-0000-4000-8000-000000000011',
      'a0000000-0000-4000-8000-000000000005',
      '22222222-2222-4222-8222-222222222222',
      'تعليق مع تعطيل التعليقات'
    );
  exception
    when insufficient_privilege then
      v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: comments_disabled يجب أن يمنع التعليق';
  end if;

  -- user_id غير مطابق لهوية الجلسة
  v_rejected := false;
  begin
    insert into public.comments (id, post_id, user_id, content)
    values (
      'e0000000-0000-4000-8000-000000000014',
      'a0000000-0000-4000-8000-000000000001',
      '55555555-5555-4555-8555-555555555555',
      'تعليق باسم حساب آخر'
    );
  exception
    when insufficient_privilege then
      v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: user_id غير المطابق يجب أن يُرفض';
  end if;
end
$$;
reset role;
commit;

-- ----------------------------------------------------------------------------
-- 6) الخصوصية تبقى: hide_comments وvisibility = private لغير المالك
-- ----------------------------------------------------------------------------
begin;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
set local role authenticated;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.comments
  where post_id = 'a0000000-0000-4000-8000-000000000004'::uuid;
  if v_count <> 0 then
    raise exception 'ASSERT: تعليقات منشور hide_comments يجب أن تبقى مخفية عن غير المالك (وجد %)', v_count;
  end if;

  select count(*) into v_count
  from public.comments
  where post_id = 'a0000000-0000-4000-8000-000000000003'::uuid;
  if v_count <> 0 then
    raise exception 'ASSERT: تعليقات المنشور private يجب أن تبقى مخفية عن غير المالك (وجد %)', v_count;
  end if;
end
$$;
reset role;
commit;

begin;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
set local role authenticated;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.comments
  where post_id = 'a0000000-0000-4000-8000-000000000004'::uuid;
  if v_count <> 1 then
    raise exception 'ASSERT: صاحب المنشور يرى تعليقات hide_comments (وجد %)', v_count;
  end if;

  select count(*) into v_count
  from public.comments
  where post_id = 'a0000000-0000-4000-8000-000000000003'::uuid;
  if v_count <> 1 then
    raise exception 'ASSERT: صاحب المنشور يرى تعليقات المنشور private (وجد %)', v_count;
  end if;
end
$$;
reset role;
commit;

-- ----------------------------------------------------------------------------
-- 7) الحساب المقيّد: يعلّق بنجاح ويعيد صفه، ويبقى تعليقه مخفياً عن الغير
-- ----------------------------------------------------------------------------
begin;
select set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', true);
set local role authenticated;
do $$
declare
  v_id uuid;
begin
  insert into public.comments (id, post_id, user_id, content)
  values (
    'e0000000-0000-4000-8000-000000000005',
    'a0000000-0000-4000-8000-000000000001',
    '66666666-6666-4666-8666-666666666666',
    'تعليق حساب مقيّد جديد'
  )
  returning id into v_id;

  if v_id is null then
    raise exception 'ASSERT: الحساب المقيّد يجب أن يعلّق ويعيد صفه في RETURNING';
  end if;
end
$$;
reset role;
commit;

begin;
select set_config('request.jwt.claim.sub', '77777777-7777-4777-8777-777777777777', true);
set local role authenticated;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.comments
  where post_id = 'a0000000-0000-4000-8000-000000000001'::uuid
    and user_id = '66666666-6666-4666-8666-666666666666'::uuid;
  if v_count <> 0 then
    raise exception 'ASSERT: تعليقات الحساب المقيّد يجب أن تبقى مخفية عن القارئ الآخر (وجد %)', v_count;
  end if;

  select count(*) into v_count
  from public.comments
  where id = 'b0000000-0000-4000-8000-000000000002'::uuid;
  if v_count <> 1 then
    raise exception 'ASSERT: القارئ الآخر يجب أن يرى التعليق العام على المنشور العام (وجد %)', v_count;
  end if;
end
$$;
reset role;
commit;

begin;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
set local role authenticated;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.comments
  where post_id = 'a0000000-0000-4000-8000-000000000001'::uuid
    and user_id = '66666666-6666-4666-8666-666666666666'::uuid;
  if v_count <> 2 then
    raise exception 'ASSERT: صاحب المنشور يجب أن يرى تعليقات الحساب المقيّد كلها (وجد %)', v_count;
  end if;
end
$$;
reset role;
commit;

begin;
select set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', true);
set local role authenticated;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.comments
  where post_id = 'a0000000-0000-4000-8000-000000000001'::uuid
    and user_id = '66666666-6666-4666-8666-666666666666'::uuid;
  if v_count <> 2 then
    raise exception 'ASSERT: الحساب المقيّد يجب أن يقرأ تعليقاته (وجد %)', v_count;
  end if;
end
$$;
reset role;
commit;

-- ----------------------------------------------------------------------------
-- 8) الاستدلال الأخير: محاولات الرفض لم تُدخل صفوفاً وهمية
-- ============================================================================
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.comments
  where id in (
    'e0000000-0000-4000-8000-000000000010'::uuid,
    'e0000000-0000-4000-8000-000000000011'::uuid,
    'e0000000-0000-4000-8000-000000000012'::uuid,
    'e0000000-0000-4000-8000-000000000013'::uuid,
    'e0000000-0000-4000-8000-000000000014'::uuid
  );
  if v_count <> 0 then
    raise exception 'ASSERT: محاولة مرفوضة تركت صفاً في public.comments (وجد %)', v_count;
  end if;
end
$$;

\echo 'comments save RLS fix: all assertions passed'
