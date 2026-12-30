\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- سلوك aani_create_story وaani_can_reshare_story — PostgreSQL فقط، بعد تطبيق
-- الترحيلات الفعلية:
--   20261108000000_story_followers_reshare_security.sql
--   20261113000000_story_create_security_definer.sql
--   20270113000000_story_sound_columns.sql
-- يثبت:
--   1. قصة عادية بلا مرجع أصل تُنشأ بـshare_type='original'.
--   2. إعادة المشاركة المسموحة (الوسائط مطابقة والأصل مرئي) تنجح وترتبط بالأصل.
--   3. إعادة المشاركة الممنوعة تفشل بـ42501 ولا تنشئ صفاً.
--   4. المرجع مع share_type غير 'reshare' تفشل بـ22023 ولا تنشئ صفاً.
-- يعمل داخل معاملة ويتراجع؛ لا يغيّر بيانات دائمة ولا يتصل بأي Supabase.
-- =====================================================================

begin;

select set_config('test.owner', 'a0000000-0000-4000-8000-0000000000a1', true);
select set_config('test.viewer', 'b0000000-0000-4000-8000-0000000000b1', true);

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-0000000000a1', 'reshare_owner@test.local'),
  ('b0000000-0000-4000-8000-0000000000b1', 'reshare_viewer@test.local');

insert into public.profiles (id, username, is_private) values
  ('a0000000-0000-4000-8000-0000000000a1', 'reshare_owner', false),
  ('b0000000-0000-4000-8000-0000000000b1', 'reshare_viewer', false);

insert into public.stories (
  id, user_id, media_url, media_type, is_close_friends, created_at, expires_at
) values (
  '61000000-0000-4000-8000-000000000001',
  'a0000000-0000-4000-8000-0000000000a1',
  '/media/story-original.jpg', 'photo', false,
  now() - interval '1 minute', now() + interval '23 hours'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.viewer'), true);

-- 1) قصة عادية بلا مرجع أصل.
do $$
declare
  v_id uuid;
begin
  v_id := public.aani_create_story(
    '/media/plain.jpg', 'photo', 'plain story', false, 30, '[]'::jsonb,
    null, null, 'original', 3600, null::uuid, null::real, null::real
  );
  if v_id is null then
    raise exception 'ASSERT 1: a plain story must be created';
  end if;
end
$$;

-- 2) إعادة المشاركة المسموحة.
do $$
declare
  v_id uuid;
begin
  v_id := public.aani_create_story(
    '/media/story-original.jpg', 'photo', 'allowed reshare', false, 30, '[]'::jsonb,
    null, '61000000-0000-4000-8000-000000000001', 'reshare', 3600,
    null::uuid, null::real, null::real
  );
  if v_id is null then
    raise exception 'ASSERT 2: an allowed reshare must be created';
  end if;
end
$$;

-- 3) إعادة المشاركة الممنوعة: الوسائط لا تطابق الأصل ⇒ 42501 ولا صف جديد.
do $$
declare
  v_before bigint;
  v_after bigint;
begin
  select count(*) into v_before from public.stories
  where user_id = current_setting('test.viewer')::uuid;

  begin
    perform public.aani_create_story(
      '/media/does-not-match.jpg', 'photo', 'forbidden reshare', false, 30, '[]'::jsonb,
      null, '61000000-0000-4000-8000-000000000001', 'reshare', 3600,
      null::uuid, null::real, null::real
    );
    raise exception 'ASSERT 3: the forbidden reshare must fail with 42501';
  exception
    when insufficient_privilege then
      null;
    when others then
      raise exception 'ASSERT 3: expected SQLSTATE 42501, got % (%)', sqlstate, sqlerrm;
  end;

  select count(*) into v_after from public.stories
  where user_id = current_setting('test.viewer')::uuid;
  if v_after <> v_before then
    raise exception 'ASSERT 3: the failed reshare inserted a row (% -> %)', v_before, v_after;
  end if;
end
$$;

-- 4) المرجع مع share_type غير صحيح ⇒ 22023 ولا صف جديد.
do $$
declare
  v_before bigint;
  v_after bigint;
begin
  select count(*) into v_before from public.stories
  where user_id = current_setting('test.viewer')::uuid;

  begin
    perform public.aani_create_story(
      '/media/story-original.jpg', 'photo', 'wrong share type', false, 30, '[]'::jsonb,
      null, '61000000-0000-4000-8000-000000000001', 'original', 3600,
      null::uuid, null::real, null::real
    );
    raise exception 'ASSERT 4: a reference with share_type=original must fail with 22023';
  exception
    when invalid_parameter_value then
      null;
    when others then
      raise exception 'ASSERT 4: expected SQLSTATE 22023, got % (%)', sqlstate, sqlerrm;
  end;

  select count(*) into v_after from public.stories
  where user_id = current_setting('test.viewer')::uuid;
  if v_after <> v_before then
    raise exception 'ASSERT 4: the wrong-share-type call inserted a row (% -> %)', v_before, v_after;
  end if;
end
$$;

reset role;
do $$
declare
  v_plain bigint;
  v_reshare bigint;
begin
  select count(*) into v_plain from public.stories
  where user_id = 'b0000000-0000-4000-8000-0000000000b1'
    and original_story_id is null and share_type = 'original';
  if v_plain <> 1 then
    raise exception 'ASSERT 1: expected exactly one plain story, got %', v_plain;
  end if;

  select count(*) into v_reshare from public.stories
  where user_id = 'b0000000-0000-4000-8000-0000000000b1'
    and original_story_id = '61000000-0000-4000-8000-000000000001'
    and share_type = 'reshare';
  if v_reshare <> 1 then
    raise exception 'ASSERT 2: expected exactly one allowed reshare, got %', v_reshare;
  end if;
end
$$;

rollback;
