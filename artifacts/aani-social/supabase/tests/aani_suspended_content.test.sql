\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- إخفاء محتوى الحساب المعطّل (20271220000000) — PostgreSQL 17 فقط.
--
-- 1) العقد: aani_account_content_hidden(uuid) definer/STABLE/boolean/
--    search_path = ''، ويُنفَّذ من authenticated وحده (لا PUBLIC ولا anon)،
--    ومساعد المرحلة الأولى (aani_account_is_hidden) ما زال غير قابل
--    لاستدعاء العميل.
-- 2) الحارسان: سياستان تقييديتان للقراءة على public.posts وpublic.stories
--    بصيغة `not aani_account_content_hidden(user_id)`، وللمستخدم المصادق
--    وحده، ولا سياسة على public.profiles.
-- 3) الحساب النشط: يرى كل منشورات صاحب نشط وريلزه وقصص قصته — لا شيء
--    من محتوى الحسابات النشطة يُفقد (مجموعات النتائج المتوقعة حرفياً).
-- 4) الحساب المعطّل: منشوراته وريلزه وقصصه لا تُقرأ من مستخدم مصادق:
--    لا في القائمة، ولا في الرابط المباشر، ولا في البحث، ولا في الريلز.
-- 5) صاحب الحساب المعطّل نفسه: محتواه مخفي عنه أيضاً (الحارس لا يستثنيه)،
--    ومحتوى الحسابات النشطة يبقى مرئياً كما هو؛ أما حجبه هو عن كل محتوى
--    المجتمع فهو aani_block_suspended_select في 20271206000000 (خارج المخطط
--    المصغّر هنا).
-- 6) انتهاء مدة التعطيل، ثم الحالة 'reinstated'، ثم عودته فعّالة: المحتوى
--    يعود مسموحاً فوراً بلا نسخ ولا حذف (إعادة إلى النشاط تعمل).
-- لا Supabase ولا شبكة: جداول مصغّرة + RLS حقيقي + auth.uid() من إعداد.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) العقد والحارسان
-- ---------------------------------------------------------------------
do $$
declare
  v_proc record;
  v_guard_count integer;
  v_policy record;
  v_trig integer;
begin
  if to_regprocedure('public.aani_account_content_hidden(uuid)') is null then
    raise exception 'ASSERT: aani_account_content_hidden(uuid) is missing';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = to_regprocedure('public.aani_account_content_hidden(uuid)');

  if v_proc.prosecdef is not true then
    raise exception 'ASSERT: the content guard helper must be SECURITY DEFINER';
  end if;
  if v_proc.provolatile <> 's' then
    raise exception 'ASSERT: the content guard helper must be STABLE';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: the content guard helper must return boolean';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: the content guard helper must pin search_path';
  end if;

  if has_function_privilege('authenticated', 'public.aani_account_content_hidden(uuid)', 'EXECUTE') is not true then
    raise exception 'ASSERT: authenticated must execute the content guard helper';
  end if;
  if has_function_privilege('anon', 'public.aani_account_content_hidden(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the content guard helper';
  end if;

  -- المرحلة الأولى لم تتراجع: مساعد التعطيل نفسه غير قابل لاستدعاء العميل.
  if public.aani_account_is_hidden('11111111-1111-4111-8111-111111111111') is distinct from false then
    raise exception 'ASSERT: the stage-1 helper must answer false for an account without suspensions';
  end if;
  if has_function_privilege('anon', 'public.aani_account_is_hidden(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.aani_account_is_hidden(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: aani_account_is_hidden must stay non-client-callable';
  end if;

  if not (select relrowsecurity from pg_class where oid = 'public.posts'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.stories'::regclass) then
    raise exception 'ASSERT: RLS must stay enabled on public.posts and public.stories';
  end if;

  -- الاسم نفسه يُستخدم لاحقاً على public.comments (20271222000000)، فحارسا
  -- هذه المرحلة هما المنشورات والقصص وحدهما.
  select count(*) into v_guard_count
  from pg_policies
  where schemaname = 'public'
    and policyname = 'aani_suspended_author_read_guard'
    and tablename in ('posts', 'stories')
    and permissive = 'RESTRICTIVE'
    and cmd = 'SELECT'
    and coalesce(qual, '') ilike '%aani_account_content_hidden%'
    and coalesce(qual, '') ilike '%user_id%'
    and not coalesce(qual, '') ilike '%auth.uid()%';
  if v_guard_count <> 2 then
    raise exception 'ASSERT: expected two restrictive content guards, got %', v_guard_count;
  end if;

  for v_policy in
    select tablename, roles, coalesce(qual, '') as qual
    from pg_policies
    where schemaname = 'public'
      and policyname = 'aani_suspended_author_read_guard'
  loop
    if not ('authenticated' = any(v_policy.roles)) then
      raise exception 'ASSERT: % must target authenticated', v_policy.tablename;
    end if;
    if 'anon' = any(v_policy.roles) or 'public' = any(v_policy.roles) then
      raise exception 'ASSERT: % must not target anon or PUBLIC', v_policy.tablename;
    end if;
  end loop;

  -- الملف الشخصي لا يُمسّ في هذه المرحلة، وحارسان الرسائل من المرحلة الأولى باقيان.
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'profiles'
      and policyname = 'aani_suspended_author_read_guard'
  ) then
    raise exception 'ASSERT: the profile visibility must stay untouched in this stage';
  end if;

  select count(*) into v_trig
  from pg_trigger
  where tgrelid = 'public.messages'::regclass
    and tgname in ('aani_block_suspended_message_insert', 'aani_block_suspended_message_update')
    and not tgisinternal;
  if v_trig <> 2 then
    raise exception 'ASSERT: the stage-1 messaging guards must stay in place';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) البيانات: صاحب نشط، وصاحب معطّل، ومشاهد مصادق
-- ---------------------------------------------------------------------
insert into auth.users (id) values
  ('33333333-3333-4333-8333-333333333333'),
  ('44444444-4444-4444-8444-444444444444'),
  ('55555555-5555-4555-8555-555555555555');

insert into public.profiles (id, username) values
  ('33333333-3333-4333-8333-333333333333', 'suspended_author'),
  ('44444444-4444-4444-8444-444444444444', 'viewer'),
  ('55555555-5555-4555-8555-555555555555', 'active_author');

insert into public.posts (id, user_id, content, type, destination) values
  ('b0000000-0000-4000-8000-000000000001',
   '55555555-5555-4555-8555-555555555555', 'منشور صاحب نشط', 'photo', 'feed'),
  ('b0000000-0000-4000-8000-000000000002',
   '33333333-3333-4333-8333-333333333333', 'منشور صاحب معطّل للرابط المباشر', 'photo', 'feed'),
  ('b0000000-0000-4000-8000-000000000003',
   '33333333-3333-4333-8333-333333333333', 'ريل صاحب معطّل', 'reel', 'reels');

insert into public.stories (id, user_id, media_url) values
  ('c0000000-0000-4000-8000-000000000001',
   '55555555-5555-4555-8555-555555555555', 'stories/active.jpg'),
  ('c0000000-0000-4000-8000-000000000002',
   '33333333-3333-4333-8333-333333333333', 'stories/suspended.jpg');

insert into public.aani_admin_suspensions (user_id, state, start_at, end_at, reason)
values ('33333333-3333-4333-8333-333333333333', 'active', now(), null, 'إساءة متكررة');

do $$
begin
  if public.aani_account_content_hidden('33333333-3333-4333-8333-333333333333') is not true then
    raise exception 'ASSERT: an actively suspended account must be hidden';
  end if;
  if public.aani_account_content_hidden('55555555-5555-4555-8555-555555555555') is not false then
    raise exception 'ASSERT: an active account must not be hidden';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) المشاهد: يرى محتوى الحساب النشط وحده (لا شيء من النشط يُفقد)
-- ---------------------------------------------------------------------
begin;
select set_config('aani.test_uid', '44444444-4444-4444-8444-444444444444', true);
set local role authenticated;
do $$
declare
  v_posts uuid[];
  v_reels uuid[];
  v_stories uuid[];
begin
  select array_agg(post.id order by post.id) into v_posts
  from public.posts as post
  where post.user_id in (
    '33333333-3333-4333-8333-333333333333',
    '55555555-5555-4555-8555-555555555555'
  );
  if v_posts is distinct from array['b0000000-0000-4000-8000-000000000001']::uuid[] then
    raise exception 'ASSERT: the viewer must read exactly the active post, got %', coalesce(v_posts::text, 'nothing');
  end if;

  -- الرابط المباشر لمنشور الحساب المعطّل: لا صف.
  if exists (
    select 1 from public.posts
    where id = 'b0000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: a direct link to the suspended post is still readable';
  end if;

  -- البحث في النص: محتوى المعطّل لا يظهر، ومحتوى النشط يظهر (لا فقدان بحث).
  if exists (
    select 1 from public.posts where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555') and content ilike '%صاحب معطّل%'
  ) then
    raise exception 'ASSERT: searching found suspended content';
  end if;
  if not exists (
    select 1 from public.posts where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555') and content ilike '%صاحب نشط%'
  ) then
    raise exception 'ASSERT: searching lost active content';
  end if;

  -- الريلز: ريل الحساب المعطّل لا يظهر في القائمة.
  select array_agg(post.id order by post.id) into v_reels
  from public.posts as post
  where post.user_id in (
    '33333333-3333-4333-8333-333333333333',
    '55555555-5555-4555-8555-555555555555'
  )
    and (post.type = 'reel' or post.destination = 'reels');
  if v_reels is not null then
    raise exception 'ASSERT: suspended reels leaked into the reader, got %', v_reels::text;
  end if;

  -- القصص: قصة النشط تظهر، وقصة المعطّل لا تظهر.
  select array_agg(story.id order by story.id) into v_stories
  from public.stories as story
  where story.user_id in (
    '33333333-3333-4333-8333-333333333333',
    '55555555-5555-4555-8555-555555555555'
  );
  if v_stories is distinct from array['c0000000-0000-4000-8000-000000000001']::uuid[] then
    raise exception 'ASSERT: the story reader must return only the active story, got %', coalesce(v_stories::text, 'nothing');
  end if;

  -- الملف الشخصي لا يُحكم عليه هنا: إخفاؤه مرحلته 20271224000000، ويُختبر
  -- في aani_suspended_profile.test.sql (حيث تُطبَّق سياسة الملفات فعلاً).
end
$$;
reset role;
commit;

-- ---------------------------------------------------------------------
-- 4) صاحب الحساب المعطّل: محتواه مخفي عنه أيضاً، ومحتوى الغير النشط يبقى
--    كما هو. حجب الحساب المعطّل نفسه عن **كل** محتوى المجتمع هو
--    20271206000000 (aani_block_suspended_select)، وهو ليس في هذا المخطط
--    المصغّر؛ هذا الترحيل يحجب محتواه هو عن أي مستدعٍ مصادق، ومنهم صاحبه.
-- ---------------------------------------------------------------------
begin;
select set_config('aani.test_uid', '33333333-3333-4333-8333-333333333333', true);
set local role authenticated;
do $$
declare
  v_posts uuid[];
  v_stories uuid[];
begin
  select array_agg(post.id order by post.id) into v_posts
  from public.posts as post
  where post.user_id in (
    '33333333-3333-4333-8333-333333333333',
    '55555555-5555-4555-8555-555555555555'
  );
  if v_posts is distinct from array['b0000000-0000-4000-8000-000000000001']::uuid[] then
    raise exception 'ASSERT: a suspended author read their own content, got %', coalesce(v_posts::text, 'nothing');
  end if;
  select array_agg(story.id order by story.id) into v_stories
  from public.stories as story
  where story.user_id in (
    '33333333-3333-4333-8333-333333333333',
    '55555555-5555-4555-8555-555555555555'
  );
  if v_stories is distinct from array['c0000000-0000-4000-8000-000000000001']::uuid[] then
    raise exception 'ASSERT: a suspended author read their own story, got %', coalesce(v_stories::text, 'nothing');
  end if;
end
$$;
reset role;
commit;

-- ---------------------------------------------------------------------
-- 5) صاحب الحساب النشط: يرى محتواه وحده، ومحتوى المعطّل يبقى مخفياً عنه
-- ---------------------------------------------------------------------
begin;
select set_config('aani.test_uid', '55555555-5555-4555-8555-555555555555', true);
set local role authenticated;
do $$
declare
  v_posts uuid[];
begin
  select array_agg(post.id order by post.id) into v_posts
  from public.posts as post
  where post.user_id in (
    '33333333-3333-4333-8333-333333333333',
    '55555555-5555-4555-8555-555555555555'
  );
  if v_posts is distinct from array['b0000000-0000-4000-8000-000000000001']::uuid[] then
    raise exception 'ASSERT: the active author must read exactly the active post, got %', coalesce(v_posts::text, 'nothing');
  end if;
end
$$;
reset role;
commit;

-- ---------------------------------------------------------------------
-- 6) انتهاء مدة التعطيل: يعود المحتوى (نفس الصفوف، بلا نسخ ولا حذف)
-- ---------------------------------------------------------------------
update public.aani_admin_suspensions
   set end_at = now() - interval '1 minute'
 where user_id = '33333333-3333-4333-8333-333333333333';

do $$
begin
  if public.aani_account_content_hidden('33333333-3333-4333-8333-333333333333') is not false then
    raise exception 'ASSERT: an ended suspension must not hide the account content';
  end if;
  if (select count(*) from public.posts where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555')) <> 3 then
    raise exception 'ASSERT: the expired suspension must keep the same three posts, got %',
      (select count(*) from public.posts where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555'));
  end if;
end
$$;

begin;
select set_config('aani.test_uid', '44444444-4444-4444-8444-444444444444', true);
set local role authenticated;
do $$
declare
  v_posts uuid[];
  v_stories uuid[];
begin
  select array_agg(post.id order by post.id) into v_posts
  from public.posts as post
  where post.user_id in (
    '33333333-3333-4333-8333-333333333333',
    '55555555-5555-4555-8555-555555555555'
  );
  if v_posts is distinct from array[
    'b0000000-0000-4000-8000-000000000001',
    'b0000000-0000-4000-8000-000000000002',
    'b0000000-0000-4000-8000-000000000003'
  ]::uuid[] then
    raise exception 'ASSERT: the ended suspension did not restore every post, got %', coalesce(v_posts::text, 'nothing');
  end if;

  if not exists (
    select 1 from public.posts
    where id = 'b0000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: the direct link stayed blocked after the suspension ended';
  end if;

  if not exists (
    select 1 from public.posts
    where type = 'reel' or destination = 'reels'
  ) then
    raise exception 'ASSERT: the reels stayed blocked after the suspension ended';
  end if;

  if not exists (
    select 1 from public.posts where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555') and content ilike '%صاحب معطّل%'
  ) then
    raise exception 'ASSERT: the search stayed blocked after the suspension ended';
  end if;

  select array_agg(story.id order by story.id) into v_stories
  from public.stories as story
  where story.user_id in (
    '33333333-3333-4333-8333-333333333333',
    '55555555-5555-4555-8555-555555555555'
  );
  if v_stories is distinct from array[
    'c0000000-0000-4000-8000-000000000001',
    'c0000000-0000-4000-8000-000000000002'
  ]::uuid[] then
    raise exception 'ASSERT: the ended suspension did not restore the stories, got %', coalesce(v_stories::text, 'nothing');
  end if;
end
$$;
reset role;
commit;

-- ---------------------------------------------------------------------
-- 7) 'reinstated' (رفع التعطيل): المحتوى مسموح، ثم عودة 'active' تحجبه
-- ---------------------------------------------------------------------
update public.aani_admin_suspensions
   set state = 'reinstated', end_at = null
 where user_id = '33333333-3333-4333-8333-333333333333';

begin;
select set_config('aani.test_uid', '44444444-4444-4444-8444-444444444444', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.posts where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555')) <> 3 then
    raise exception 'ASSERT: a reinstated account must show every post, got %', (select count(*) from public.posts where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555'));
  end if;
  if (select count(*) from public.stories where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555')) <> 2 then
    raise exception 'ASSERT: a reinstated account must show every story, got %', (select count(*) from public.stories where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555'));
  end if;
end
$$;
reset role;
commit;

update public.aani_admin_suspensions
   set state = 'active', start_at = now(), end_at = null
 where user_id = '33333333-3333-4333-8333-333333333333';

begin;
select set_config('aani.test_uid', '44444444-4444-4444-8444-444444444444', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.posts where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555')) <> 1 then
    raise exception 'ASSERT: a new suspension leaked % posts', (select count(*) from public.posts where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555'));
  end if;
  if (select count(*) from public.stories where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555')) <> 1 then
    raise exception 'ASSERT: a new suspension leaked % stories', (select count(*) from public.stories where user_id in ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555'));
  end if;
end
$$;
reset role;
commit;

\echo 'suspended content visibility guard: all assertions passed'
