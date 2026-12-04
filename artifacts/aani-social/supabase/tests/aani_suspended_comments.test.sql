\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- تعليقات الحساب المعطّل + إغلاق المسار العام (20271222000000)
--
-- 1. حارس تقييدي واحد على public.comments بنفس مساعد المحتوى، لقارئ مصادق
--    فقط، ولا سياسة جديدة على الملف الشخصي.
-- 2. تعليقات صاحب الحساب المعطّل لا تُقرأ من قارئ نشط (ولا من صاحبها)،
--    وتعليقات الحسابات النشطة تبقى كما هي حرفياً.
-- 3. انتهاء التعطيل أو رفعه يعيد التعليقات فوراً، وعودته تحجبها فوراً.
-- 4. anon (بلا جلسة) لا يقرأ posts/stories/comments: لا جدول ولا عمود،
--    ويملك authenticated القراءة كما كانت (لا كسر للحسابات النشطة).
-- =====================================================================

insert into public.aani_admin_suspensions (user_id, state, start_at, end_at, reason)
values ('71717171-7171-4171-8171-717171717171', 'active', now(), null, 'إساءة متكررة');

insert into public.comments (id, post_id, user_id, content) values
  ('d0000000-0000-4000-8000-000000000001', null,
   '71717171-7171-4171-8171-717171717171', 'تعليق صاحب معطّل'),
  ('d0000000-0000-4000-8000-000000000002', null,
   '73737373-7373-4373-8373-737373737373', 'تعليق صاحب نشط');

-- ---------------------------------------------------------------------
-- 1) العقد والسياسة وصلاحيات anon
-- ---------------------------------------------------------------------
do $$
declare
  v_policy record;
  v_table text;
begin
  select permissive, cmd, roles, coalesce(qual, '') as qual
    into v_policy
  from pg_policies
  where schemaname = 'public'
    and tablename = 'comments'
    and policyname = 'aani_suspended_author_read_guard';

  if v_policy.permissive is distinct from 'RESTRICTIVE'
     or v_policy.cmd is distinct from 'SELECT' then
    raise exception 'ASSERT: the comments guard must be a restrictive select policy';
  end if;
  if coalesce(v_policy.qual, '') not ilike '%aani_account_content_hidden%'
     or coalesce(v_policy.qual, '') not ilike '%user_id%' then
    raise exception 'ASSERT: the comments guard must check the author suspension';
  end if;
  if not ('authenticated' = any(v_policy.roles))
     or 'anon' = any(v_policy.roles) or 'public' = any(v_policy.roles) then
    raise exception 'ASSERT: the comments guard must target authenticated only';
  end if;

  foreach v_table in array array['posts', 'stories', 'comments'] loop
    if not has_table_privilege('authenticated', format('public.%I', v_table), 'SELECT') then
      raise exception 'ASSERT: authenticated lost SELECT on public.%', v_table;
    end if;
    if has_table_privilege('anon', format('public.%I', v_table), 'SELECT') then
      raise exception 'ASSERT: anon can still read public.%', v_table;
    end if;
    if has_any_column_privilege('anon', format('public.%I', v_table), 'SELECT') then
      raise exception 'ASSERT: anon can still read columns of public.%', v_table;
    end if;
  end loop;

  if has_function_privilege('anon', 'public.aani_account_content_hidden(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: the content guard helper must stay non-anon-callable';
  end if;

  -- لا سياسة على الملف الشخصي من هذا الترحيل (حالته المرئية مرحلة تالية).
  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'profiles'
      and policyname = 'aani_suspended_author_read_guard'
  ) then
    raise exception 'ASSERT: the comments stage must not touch profile visibility';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) قارئ نشط: تعليق المعطّل لا يظهر، وتعليق النشط يظهر
-- ---------------------------------------------------------------------
begin;
select set_config('aani.test_uid', '72727272-7272-4272-8272-727272727272', true);
set local role authenticated;
do $$
declare
  v_comments uuid[];
begin
  select array_agg(comment.id order by comment.id) into v_comments
  from public.comments as comment;
  if v_comments is distinct from array['d0000000-0000-4000-8000-000000000002']::uuid[] then
    raise exception 'ASSERT: the reader must see only the active comment, got %', coalesce(v_comments::text, 'nothing');
  end if;

  if exists (
    select 1 from public.comments
    where id = 'd0000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'ASSERT: a suspended comment is readable by its direct id';
  end if;
  if exists (select 1 from public.comments where content ilike '%معطّل%') then
    raise exception 'ASSERT: searching found a suspended comment';
  end if;
end
$$;
reset role;
commit;

-- ---------------------------------------------------------------------
-- 3) صاحب التعليق المعطّل: تعليقه مخفي عنه أيضاً، وتعليق النشط يبقى
-- ---------------------------------------------------------------------
begin;
select set_config('aani.test_uid', '71717171-7171-4171-8171-717171717171', true);
set local role authenticated;
do $$
declare
  v_comments uuid[];
begin
  select array_agg(comment.id order by comment.id) into v_comments
  from public.comments as comment;
  if v_comments is distinct from array['d0000000-0000-4000-8000-000000000002']::uuid[] then
    raise exception 'ASSERT: a suspended author read their own comment, got %', coalesce(v_comments::text, 'nothing');
  end if;
end
$$;
reset role;
commit;

-- ---------------------------------------------------------------------
-- 4) انتهاء التعطيل: يعود التعليق؛ ثم عودته تحجبه
-- ---------------------------------------------------------------------
update public.aani_admin_suspensions
   set end_at = now() - interval '1 minute'
 where user_id = '71717171-7171-4171-8171-717171717171';

begin;
select set_config('aani.test_uid', '72727272-7272-4272-8272-727272727272', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.comments) <> 2 then
    raise exception 'ASSERT: the ended suspension must restore the comment, got %', (select count(*) from public.comments);
  end if;
end
$$;
reset role;
commit;

update public.aani_admin_suspensions
   set state = 'reinstated', end_at = null
 where user_id = '71717171-7171-4171-8171-717171717171';

begin;
select set_config('aani.test_uid', '72727272-7272-4272-8272-727272727272', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.comments) <> 2 then
    raise exception 'ASSERT: a reinstated account must show its comment';
  end if;
end
$$;
reset role;
commit;

update public.aani_admin_suspensions
   set state = 'active', start_at = now(), end_at = null
 where user_id = '71717171-7171-4171-8171-717171717171';

begin;
select set_config('aani.test_uid', '72727272-7272-4272-8272-727272727272', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.comments) <> 1 then
    raise exception 'ASSERT: a new suspension must hide the comment again, got %', (select count(*) from public.comments);
  end if;
end
$$;
reset role;
commit;

\echo 'suspended comments and anonymous closure: all assertions passed'
