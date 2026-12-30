\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- سلوك RLS وaani_record_story_view على story_views وstory_viewer_entries —
-- PostgreSQL فقط، بعد تطبيق الترحيلات الفعلية:
--   20261108000000 (الدوال والسياسات الأساسية للقصص)
--   20261109000000_story_views.sql
--   20261116000000_story_view_recording.sql
--   20270215000000_harden_story_viewer_entries_and_notification_emit.sql
--   20270227000000_fix_aani_record_story_view_viewer_id_ambiguity.sql
--   20280202000000_aani_blocking_system.sql (سياسات story_views النهائية)
-- يعمل داخل معاملة ويتراجع؛ لا يغيّر بيانات دائمة ولا يتصل بأي Supabase.
-- =====================================================================

begin;

select set_config('test.owner', 'a1000000-0000-4000-8000-0000000000a1', true);
select set_config('test.viewer', 'b2000000-0000-4000-8000-0000000000b2', true);
select set_config('test.other', 'c3000000-0000-4000-8000-0000000000c3', true);
select set_config('test.blocked', 'd4000000-0000-4000-8000-0000000000d4', true);

insert into auth.users (id, email) values
  ('a1000000-0000-4000-8000-0000000000a1', 'sv_owner@test.local'),
  ('b2000000-0000-4000-8000-0000000000b2', 'sv_viewer@test.local'),
  ('c3000000-0000-4000-8000-0000000000c3', 'sv_other@test.local'),
  ('d4000000-0000-4000-8000-0000000000d4', 'sv_blocked@test.local');

insert into public.profiles (id, username, is_private) values
  ('a1000000-0000-4000-8000-0000000000a1', 'sv_owner', false),
  ('b2000000-0000-4000-8000-0000000000b2', 'sv_viewer', false),
  ('c3000000-0000-4000-8000-0000000000c3', 'sv_other', false),
  ('d4000000-0000-4000-8000-0000000000d4', 'sv_blocked', false);

-- قصة عامة نشطة لصاحبها O.
insert into public.stories (
  id, user_id, media_url, media_type, is_close_friends, created_at, expires_at
) values (
  '51000000-0000-4000-8000-000000000001',
  'a1000000-0000-4000-8000-0000000000a1',
  '/media/story-owner.jpg', 'photo', false,
  now() - interval '1 minute', now() + interval '23 hours'
);

-- O حظر L (المشاهد المحظور)، مع ملء العمودين كما في الإنتاج المتوافق.
insert into public.user_blocks (blocker_id, blocked_id, blocked_user_id) values (
  'a1000000-0000-4000-8000-0000000000a1',
  'd4000000-0000-4000-8000-0000000000d4',
  'd4000000-0000-4000-8000-0000000000d4'
);

-- مشاهدتان محفوظتان: V مشاهد عادي، وL مشاهد محظور.
insert into public.story_views (story_id, viewer_id) values
  ('51000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-0000000000b2'),
  ('51000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-0000000000d4');

-- ---------------------------------------------------------------------
-- 0) الـview يعمل بصلاحيات المستدعي (security_invoker=true)
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_class
    where oid = 'public.story_viewer_entries'::regclass
      and 'security_invoker=true' = any (coalesce(reloptions, '{}'::text[]))
  ) then
    raise exception 'ASSERT: story_viewer_entries must have security_invoker=true';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) مالك القصة يقرأ مشاهدي قصته، والمشاهد المحظور لا يظهر له
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.owner'), true);

do $$
declare
  v_count integer;
  v_blocked_count integer;
  v_viewer uuid;
begin
  select count(*) into v_count from public.story_views
  where story_id = '51000000-0000-4000-8000-000000000001';
  if v_count <> 1 then
    raise exception 'ASSERT 1: the owner must read exactly the unblocked viewer (got %)', v_count;
  end if;

  select viewer_id into v_viewer from public.story_views
  where story_id = '51000000-0000-4000-8000-000000000001';
  if v_viewer <> 'b2000000-0000-4000-8000-0000000000b2' then
    raise exception 'ASSERT 1: the owner must see viewer V, got %', v_viewer;
  end if;

  select count(*) into v_blocked_count from public.story_views
  where viewer_id = 'd4000000-0000-4000-8000-0000000000d4';
  if v_blocked_count <> 0 then
    raise exception 'ASSERT 4: a blocked viewer must not appear to the story owner';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) غير المالك لا يقرأ المشاهدين
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', current_setting('test.other'), true);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.story_views;
  if v_count <> 0 then
    raise exception 'ASSERT 2: a non-owner must not read story_views (got % rows)', v_count;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) المستخدم لا يستطيع إدراج مشاهدة باسم مستخدم آخر، والفشل لا يترك صفاً
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', current_setting('test.viewer'), true);

do $$
begin
  begin
    insert into public.story_views (story_id, viewer_id) values (
      '51000000-0000-4000-8000-000000000001',
      'c3000000-0000-4000-8000-0000000000c3'
    );
    raise exception 'ASSERT 3: inserting a view as another user must fail';
  exception
    when insufficient_privilege then
      null; -- 42501 من سياسة الإدراج
  end;
end
$$;

reset role;
do $$
declare
  v_forged integer;
begin
  select count(*) into v_forged from public.story_views
  where viewer_id = 'c3000000-0000-4000-8000-0000000000c3';
  if v_forged <> 0 then
    raise exception 'ASSERT 6: a failed unauthorized insert left % rows', v_forged;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) aani_record_story_view يستخدم auth.uid() ولا يقبل هوية بديلة
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.viewer'), true);

select public.aani_record_story_view('51000000-0000-4000-8000-000000000001');

reset role;
do $$
declare
  v_viewer uuid;
begin
  select viewer_id into v_viewer from public.story_views
  where story_id = '51000000-0000-4000-8000-000000000001'
    and viewer_id = 'b2000000-0000-4000-8000-0000000000b2';
  if v_viewer is null then
    raise exception 'ASSERT 5: aani_record_story_view must record auth.uid() as viewer_id';
  end if;
end
$$;

-- بلا هوية (auth.uid() فارغ) تفشل الدالة بـ42501 ولا تنشئ صفاً.
set local role authenticated;
select set_config('request.jwt.claim.sub', '', true);
do $$
begin
  begin
    perform public.aani_record_story_view('51000000-0000-4000-8000-000000000001');
    raise exception 'ASSERT 5: aani_record_story_view must require auth.uid()';
  exception
    when insufficient_privilege then
      null; -- 42501
  end;
end
$$;

-- مشاهدة المحظور L للقصة تفشل بـ42501 ولا تنشئ صفاً.
select set_config('request.jwt.claim.sub', current_setting('test.blocked'), true);
do $$
begin
  begin
    perform public.aani_record_story_view('51000000-0000-4000-8000-000000000001');
    raise exception 'ASSERT 6: a blocked viewer must not record a view';
  exception
    when insufficient_privilege then
      null; -- 42501
  end;
end
$$;

reset role;
do $$
declare
  v_l integer;
begin
  select count(*) into v_l from public.story_views
  where story_id = '51000000-0000-4000-8000-000000000001'
    and viewer_id = 'd4000000-0000-4000-8000-0000000000d4';
  if v_l <> 1 then
    raise exception 'ASSERT 6: the failed blocked-viewer call changed rows (got %)', v_l;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 7) story_viewer_entries لا يتجاوز RLS بسبب صلاحيات مالك الـview
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.other'), true);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.story_viewer_entries;
  if v_count <> 0 then
    raise exception 'ASSERT 7: story_viewer_entries leaked % rows to a non-owner', v_count;
  end if;
end
$$;

select set_config('request.jwt.claim.sub', current_setting('test.owner'), true);

do $$
declare
  v_count integer;
  v_viewer uuid;
begin
  select count(*) into v_count from public.story_viewer_entries;
  if v_count <> 1 then
    raise exception 'ASSERT 7: the owner must read the one unblocked viewer through the view (got %)', v_count;
  end if;

  select viewer_id into v_viewer from public.story_viewer_entries;
  if v_viewer <> 'b2000000-0000-4000-8000-0000000000b2' then
    raise exception 'ASSERT 7: story_viewer_entries must respect the block filter (got %)', v_viewer;
  end if;
end
$$;

reset role;
rollback;
