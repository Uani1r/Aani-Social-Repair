-- اختبار «إخفاء قوائم المتابعين» (20280208000000) على PostgreSQL حقيقي.
-- يتحقق من تنفيذ 20280208000000_aani_hide_follow_lists_apply.sql.
--
-- يُشغَّل على بيئة harness/aani_hide_follow_lists_schema.sql بعد تطبيق
-- 20271201000000 + 20271201000001 + 20280102000000 + 20280120000000 +
-- 20280208000000_aani_hide_follow_lists_apply.sql (مرتين في CI). يثبت فعلياً:
--   A) صلاحيات RPC: الإداري يبحث ويخفي ويُلغي، الحساب العادي يُرفض، anon يُرفض،
--      ولا صلاحية قراءة/كتابة مباشرة على جدول حالة الإخفاء.
--   B) حد البحث: 1 و20 و50 و500 (بحد أقصى 50)، بحث فارغ = صفوف فارغة، بلا تكرار،
--      وترتيب ثابت عند تساوي created_at.
--   C) RLS: قبل الإخفاء تُقرأ القوائم العامة، وبعده لا يقرأ مستخدم آخر علاقات
--      الحساب المخفي في الاتجاهين، وصاحب الحساب يقرأ علاقاته، ومعرفة «هل أتابع
--      الحساب» تبقى تعمل، وسياسة الخصوصية/الحظر القائمة تبقى فعّالة.
--   D) أعداد المتابعين: صاحب الحساب، الحساب العام، المتابع المعتمد للحساب الخاص،
--      غير المتابع (صفر)، المعطّل (صفر)، غير الموجود (صفر)، وanon ممنوع.
--   E) الإخفاء والإلغاء: تغيّر الحالة، لا تتغير صفوف follows ولا أعدادها،
--      كل نجاح يُسجَّل في التدقيق، وفشل الصلاحية لا يغيّر ولا يُسجَّل نجاحاً.
--   F) إعادة التطبيق: لا سياسات ولا دوال مكررة.

\set ON_ERROR_STOP on

-- 0) بيانات الاختبار (بصلاحية المالك: RLS لا تُطبَّق على postgres)
insert into auth.users (id, email) values
  ('c1000000-0000-4000-8000-000000000001', 'admin-hfl@example.com'),
  ('c1000000-0000-4000-8000-000000000002', 'normal-hfl@example.com'),
  ('c1000000-0000-4000-8000-000000000003', 'target-hfl@example.com'),
  ('c1000000-0000-4000-8000-000000000004', 'f1-hfl@example.com'),
  ('c1000000-0000-4000-8000-000000000005', 'f2-hfl@example.com'),
  ('c1000000-0000-4000-8000-000000000006', 'outsider-hfl@example.com'),
  ('c1000000-0000-4000-8000-000000000007', 'private-hfl@example.com'),
  ('c1000000-0000-4000-8000-000000000008', 'deactivated-hfl@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name, display_name, is_private, is_deactivated, created_at) values
  ('c1000000-0000-4000-8000-000000000001', 'admin_hfl', 'مشرف الإخفاء', 'مشرف الإخفاء', false, false, '2026-01-01T00:00:00Z'),
  ('c1000000-0000-4000-8000-000000000002', 'normal_hfl', 'حساب عادي', 'حساب عادي', false, false, '2026-01-01T00:00:00Z'),
  ('c1000000-0000-4000-8000-000000000003', 'target_hfl', 'هدف الاخفاء', 'هدف الاخفاء', false, false, '2026-01-02T00:00:00Z'),
  ('c1000000-0000-4000-8000-000000000004', 'follower_one_hfl', 'المتابع الأول', 'المتابع الأول', false, false, '2026-01-03T00:00:00Z'),
  ('c1000000-0000-4000-8000-000000000005', 'follower_two_hfl', 'المتابع الثاني', 'المتابع الثاني', false, false, '2026-01-04T00:00:00Z'),
  ('c1000000-0000-4000-8000-000000000006', 'outsider_hfl', 'غير متابع', 'غير متابع', false, false, '2026-01-05T00:00:00Z'),
  ('c1000000-0000-4000-8000-000000000007', 'private_hfl', 'حساب خاص', 'حساب خاص', true, false, '2026-01-06T00:00:00Z'),
  ('c1000000-0000-4000-8000-000000000008', 'deactivated_hfl', 'حساب معطل', 'حساب معطل', false, true, '2026-01-07T00:00:00Z')
on conflict (id) do nothing;

-- حساب إداري حقيقي يملك admin.users.manage (النطاق admin في ترحيل RBAC)
insert into public.aani_admin_accounts (user_id, capability, source_email)
values ('c1000000-0000-4000-8000-000000000001', 'admin', 'admin-hfl@example.com')
on conflict (user_id) do update set capability = 'admin';

-- علاقات الاختبار:
--   follower1 وfollower2 يتابعان target، وtarget يتابع follower1.
--   follower1 يتابع الحساب الخاص، والحساب الخاص يتابع follower2.
--   outsider يتابع follower2 (علاقة لا تخص الحساب الهدف).
--   (follower2 → outsider) علاقة «محظورة» تشبه حظر/خصوصية قائمة.
insert into public.follows (follower_id, following_id) values
  ('c1000000-0000-4000-8000-000000000004', 'c1000000-0000-4000-8000-000000000003'),
  ('c1000000-0000-4000-8000-000000000005', 'c1000000-0000-4000-8000-000000000003'),
  ('c1000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000004'),
  ('c1000000-0000-4000-8000-000000000006', 'c1000000-0000-4000-8000-000000000005'),
  ('c1000000-0000-4000-8000-000000000004', 'c1000000-0000-4000-8000-000000000007'),
  ('c1000000-0000-4000-8000-000000000007', 'c1000000-0000-4000-8000-000000000005'),
  ('c1000000-0000-4000-8000-000000000005', 'c1000000-0000-4000-8000-000000000006')
on conflict do nothing;

insert into public.aani_blocked_pairs (follower_id, following_id) values
  ('c1000000-0000-4000-8000-000000000005', 'c1000000-0000-4000-8000-000000000006')
on conflict do nothing;

-- 60 حساباً إضافياً لاختبار حد البحث (created_at متساوٍ قصداً لاختبار الترتيب الثابت)
insert into auth.users (id, email)
select ('d0000000-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid,
       'limit-' || n || '@example.com'
from generate_series(1, 60) as n
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name, display_name, created_at)
select ('d0000000-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid,
       'limit_match_' || lpad(n::text, 2, '0'),
       'Limit Match ' || lpad(n::text, 2, '0'),
       'Limit Match ' || lpad(n::text, 2, '0'),
       '2026-01-01T00:00:00Z'
from generate_series(1, 60) as n
on conflict (id) do nothing;

-- 1) بنية الحماية: سياسة restrictive، دوال SECURITY DEFINER بـsearch_path مغلق،
--    ولا صلاحية مباشرة على جدول حالة الإخفاء.
do $$
declare
  v_count integer;
begin
  if to_regclass('public.aani_follow_list_visibility') is null then
    raise exception 'ASSERT: aani_follow_list_visibility table missing';
  end if;
  if not exists (
    select 1 from pg_class c
    where c.oid = 'public.aani_follow_list_visibility'::regclass and c.relrowsecurity
  ) then
    raise exception 'ASSERT: aani_follow_list_visibility must have RLS enabled';
  end if;

  select count(*) into v_count
  from pg_policies
  where schemaname = 'public'
    and tablename = 'follows'
    and policyname = 'aani_follow_list_hide_select_guard'
    and permissive = 'RESTRICTIVE'
    and cmd = 'SELECT';
  if v_count <> 1 then
    raise exception 'ASSERT: expected exactly one restrictive SELECT policy aani_follow_list_hide_select_guard, got %', v_count;
  end if;

  -- سياسات الخصوصية/الحظر القائمة باقية (لم تُحذف ولم تُستبدل)
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'follows' and policyname = 'aani_follows_privacy_guard'
  ) then
    raise exception 'ASSERT: the existing privacy/block policy must be kept';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'follows' and policyname = 'follows_select_authenticated'
  ) then
    raise exception 'ASSERT: the existing follows select policy must be kept';
  end if;

  -- كل الدوال SECURITY DEFINER في هذا الترحيل بـsearch_path مغلق
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'aani_is_follow_list_hidden',
        'aani_admin_get_follow_list_hidden',
        'aani_admin_search_follow_list_accounts',
        'aani_admin_hide_follow_lists',
        'aani_admin_unhide_follow_lists',
        'aani_profile_follow_counts'
      )
      and (
        not p.prosecdef
        or p.proconfig is null
        or not exists (select 1 from unnest(p.proconfig) as cfg where cfg like 'search_path=%')
      )
  ) then
    raise exception 'ASSERT: every follow-list function must be SECURITY DEFINER with a closed search_path';
  end if;

  -- لا صلاحية قراءة/كتابة مباشرة على جدول حالة الإخفاء
  if has_table_privilege('authenticated', 'public.aani_follow_list_visibility', 'select')
     or has_table_privilege('authenticated', 'public.aani_follow_list_visibility', 'insert')
     or has_table_privilege('authenticated', 'public.aani_follow_list_visibility', 'update')
     or has_table_privilege('authenticated', 'public.aani_follow_list_visibility', 'delete') then
    raise exception 'ASSERT: authenticated must not read or write aani_follow_list_visibility directly';
  end if;
  if has_table_privilege('anon', 'public.aani_follow_list_visibility', 'select')
     or has_table_privilege('anon', 'public.aani_follow_list_visibility', 'insert')
     or has_table_privilege('anon', 'public.aani_follow_list_visibility', 'update')
     or has_table_privilege('anon', 'public.aani_follow_list_visibility', 'delete') then
    raise exception 'ASSERT: anon must not read or write aani_follow_list_visibility directly';
  end if;

  -- دوال هذا الترحيل: authenticated فقط، ولا anon
  if has_function_privilege('anon', 'public.aani_is_follow_list_hidden(uuid)', 'execute')
     or has_function_privilege('anon', 'public.aani_admin_get_follow_list_hidden(uuid)', 'execute')
     or has_function_privilege('anon', 'public.aani_admin_search_follow_list_accounts(text,integer)', 'execute')
     or has_function_privilege('anon', 'public.aani_admin_hide_follow_lists(uuid)', 'execute')
     or has_function_privilege('anon', 'public.aani_admin_unhide_follow_lists(uuid)', 'execute')
     or has_function_privilege('anon', 'public.aani_profile_follow_counts(uuid)', 'execute') then
    raise exception 'ASSERT: anon must not execute the follow-list functions';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_is_follow_list_hidden(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.aani_admin_search_follow_list_accounts(text,integer)', 'execute')
     or not has_function_privilege('authenticated', 'public.aani_admin_hide_follow_lists(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.aani_admin_unhide_follow_lists(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.aani_profile_follow_counts(uuid)', 'execute') then
    raise exception 'ASSERT: authenticated must execute the follow-list functions';
  end if;

  if to_regrole('anon') is not null and exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) as a
    where n.nspname = 'public'
      and p.proname in (
        'aani_is_follow_list_hidden',
        'aani_admin_get_follow_list_hidden',
        'aani_admin_search_follow_list_accounts',
        'aani_admin_hide_follow_lists',
        'aani_admin_unhide_follow_lists',
        'aani_profile_follow_counts'
      )
      and a.grantee = 0
  ) then
    raise exception 'ASSERT: public must not execute the follow-list functions';
  end if;
end
$$;

-- 2) C) قبل الإخفاء: القوائم العامة تُقرأ، وسياسة الخصوصية/الحظر القائمة تعمل
set role authenticated;
select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000006', false); -- outsider
do $$
declare
  v_rows integer;
begin
  -- 7 علاقات في الجدول، وعلاقة محظورة واحدة لا تُقرأ ⇒ 6 ظاهرة.
  select count(*) into v_rows from public.follows;
  if v_rows <> 6 then
    raise exception 'ASSERT: before hiding, an outsider must read 6 public follows (privacy guard hides the blocked pair), got %', v_rows;
  end if;
  if not exists (
    select 1 from public.follows
    where follower_id = 'c1000000-0000-4000-8000-000000000004'
      and following_id = 'c1000000-0000-4000-8000-000000000003'
  ) then
    raise exception 'ASSERT: before hiding, a public account follows list must be readable';
  end if;
  if exists (
    select 1 from public.follows
    where follower_id = 'c1000000-0000-4000-8000-000000000005'
      and following_id = 'c1000000-0000-4000-8000-000000000006'
  ) then
    raise exception 'ASSERT: the privacy/block guard must keep hiding the blocked pair';
  end if;
end
$$;
reset role;

-- 3) A) صلاحيات RPC: anon ممنوع من كل دوال الإدارة
set role anon;
do $$
begin
  begin
    perform public.aani_admin_search_follow_list_accounts('target', 20);
    raise exception 'ASSERT: anon must not search follow list accounts';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_hide_follow_lists('c1000000-0000-4000-8000-000000000003');
    raise exception 'ASSERT: anon must not hide follow lists';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_unhide_follow_lists('c1000000-0000-4000-8000-000000000003');
    raise exception 'ASSERT: anon must not unhide follow lists';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_profile_follow_counts('c1000000-0000-4000-8000-000000000003');
    raise exception 'ASSERT: anon must not call the follow counts function';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.aani_follow_list_visibility;
    raise exception 'ASSERT: anon must not read aani_follow_list_visibility directly';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;

-- حساب عادي بلا admin.users.manage: لا يبحث ولا يخفي ولا يُلغي
set role authenticated;
select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000002', false); -- normal
do $$
begin
  if public.aani_admin_has_permission('admin.users.manage') then
    raise exception 'ASSERT: the normal account must not hold admin.users.manage';
  end if;
  begin
    perform public.aani_admin_search_follow_list_accounts('target', 20);
    raise exception 'ASSERT: a normal account must not search follow list accounts';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_hide_follow_lists('c1000000-0000-4000-8000-000000000003');
    raise exception 'ASSERT: a normal account must not hide follow lists';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_unhide_follow_lists('c1000000-0000-4000-8000-000000000003');
    raise exception 'ASSERT: a normal account must not unhide follow lists';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_get_follow_list_hidden('c1000000-0000-4000-8000-000000000003');
    raise exception 'ASSERT: a normal account must not read the hidden status';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.aani_follow_list_visibility;
    raise exception 'ASSERT: authenticated must not read aani_follow_list_visibility directly';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;

-- فشل الصلاحية لا يغيّر الحالة ولا يكتب سجل نجاح
do $$
begin
  if exists (select 1 from public.aani_follow_list_visibility where is_hidden) then
    raise exception 'ASSERT: a refused hide must not change the hidden state';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log
    where action in ('hide_follow_lists', 'unhide_follow_lists')
      and actor_user_id <> 'c1000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'ASSERT: a refused hide/unhide must not write a success audit row';
  end if;
end
$$;

-- 4) B) حد البحث (بحساب إداري يملك admin.users.manage)
set role authenticated;
select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000001', false); -- admin
do $$
declare
  v jsonb;
  v_rows jsonb;
  v_ids text[];
  v_id text;
  v_prev text := null;
  v_count integer;
begin
  if not public.aani_admin_has_permission('admin.users.manage') then
    raise exception 'ASSERT: the admin account must hold admin.users.manage';
  end if;

  v := public.aani_admin_search_follow_list_accounts('limit_match', 1);
  v_rows := v -> 'rows';
  if jsonb_array_length(v_rows) <> 1 then
    raise exception 'ASSERT: p_limit = 1 must return exactly one row, got %', jsonb_array_length(v_rows);
  end if;

  v := public.aani_admin_search_follow_list_accounts('limit_match', 20);
  v_rows := v -> 'rows';
  if jsonb_array_length(v_rows) <> 20 then
    raise exception 'ASSERT: p_limit = 20 must return 20 rows, got %', jsonb_array_length(v_rows);
  end if;

  v := public.aani_admin_search_follow_list_accounts('limit_match', 50);
  v_rows := v -> 'rows';
  if jsonb_array_length(v_rows) <> 50 then
    raise exception 'ASSERT: p_limit = 50 must return 50 rows, got %', jsonb_array_length(v_rows);
  end if;

  v := public.aani_admin_search_follow_list_accounts('limit_match', 500);
  v_rows := v -> 'rows';
  if jsonb_array_length(v_rows) <> 50 then
    raise exception 'ASSERT: p_limit = 500 must be capped at 50 rows, got %', jsonb_array_length(v_rows);
  end if;

  -- لا تكرار: عدد المعرّفات الفريدة = عدد الصفوف
  select count(distinct (entry ->> 'id')), array_agg(entry ->> 'id')
    into v_count, v_ids
  from jsonb_array_elements(v_rows) as entry;
  if v_count <> 50 then
    raise exception 'ASSERT: search rows must not repeat ids, distinct=% of %', v_count, jsonb_array_length(v_rows);
  end if;

  -- ترتيب ثابت عند تساوي created_at: تصاعدي بالمعرّف
  foreach v_id in array v_ids loop
    if v_prev is not null and v_id < v_prev then
      raise exception 'ASSERT: search order must be stable (created_at desc, id asc), % came after %', v_id, v_prev;
    end if;
    v_prev := v_id;
  end loop;

  -- كل صف يحمل is_hidden منطقياً
  if exists (
    select 1 from jsonb_array_elements(v_rows) as entry
    where jsonb_typeof(entry -> 'is_hidden') <> 'boolean'
  ) then
    raise exception 'ASSERT: every search row must carry a boolean is_hidden';
  end if;

  -- البحث الفارغ لا يعيد قائمة الحسابات كلها
  v := public.aani_admin_search_follow_list_accounts('', 20);
  if jsonb_array_length(v -> 'rows') <> 0 then
    raise exception 'ASSERT: an empty search must return no rows, got %', jsonb_array_length(v -> 'rows');
  end if;
  v := public.aani_admin_search_follow_list_accounts('   ', 20);
  if jsonb_array_length(v -> 'rows') <> 0 then
    raise exception 'ASSERT: a whitespace search must return no rows, got %', jsonb_array_length(v -> 'rows');
  end if;

  -- البحث بالاسم يعيد الحساب المستهدف بحالة إخفاء منطقية
  v := public.aani_admin_search_follow_list_accounts('target_hfl', 20);
  v_rows := v -> 'rows';
  if jsonb_array_length(v_rows) <> 1 then
    raise exception 'ASSERT: admin search must find the target account, got %', v_rows;
  end if;
  if (v_rows -> 0 ->> 'id') <> 'c1000000-0000-4000-8000-000000000003' then
    raise exception 'ASSERT: admin search returned the wrong account: %', v_rows -> 0;
  end if;
  if jsonb_typeof(v_rows -> 0 -> 'is_hidden') <> 'boolean' then
    raise exception 'ASSERT: is_hidden must be a boolean, got %', v_rows -> 0 -> 'is_hidden';
  end if;
  if (v_rows -> 0 ->> 'is_hidden')::boolean then
    raise exception 'ASSERT: the target account must not be hidden before the admin hides it';
  end if;
end
$$;

-- 5) D) أعداد المتابعين
do $$
declare
  v jsonb;
begin
  -- الحساب العام: صاحبه يرى أعداده (2 متابعون، 1 يتابعه)
  v := public.aani_profile_follow_counts('c1000000-0000-4000-8000-000000000003');
  if (v ->> 'followers_count')::int <> 2 or (v ->> 'following_count')::int <> 1 then
    raise exception 'ASSERT: the target owner must read their own counts (2/1), got %', v;
  end if;

  -- الحساب المعطّل وغير الموجود يعيدان صفراً
  v := public.aani_profile_follow_counts('c1000000-0000-4000-8000-000000000008');
  if (v ->> 'followers_count')::int <> 0 or (v ->> 'following_count')::int <> 0 then
    raise exception 'ASSERT: a deactivated account counts must be 0/0, got %', v;
  end if;
  v := public.aani_profile_follow_counts('c1000000-0000-4000-8000-0000000000ff');
  if (v ->> 'followers_count')::int <> 0 or (v ->> 'following_count')::int <> 0 then
    raise exception 'ASSERT: a missing account counts must be 0/0, got %', v;
  end if;
  v := public.aani_profile_follow_counts(null);
  if (v ->> 'followers_count')::int <> 0 or (v ->> 'following_count')::int <> 0 then
    raise exception 'ASSERT: a null account counts must be 0/0, got %', v;
  end if;

  -- صاحب الحساب الخاص يرى أعداده (1 متابع، 1 يتابعه)
  v := public.aani_profile_follow_counts('c1000000-0000-4000-8000-000000000007');
  if v ->> 'followers_count' <> '0' then
    raise exception 'ASSERT: another user must not read a private account counts, got %', v;
  end if;
end
$$;
reset role;

-- مستخدم آخر يقرأ أعداد الحساب العام
set role authenticated;
select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000006', false); -- outsider
do $$
declare
  v jsonb;
begin
  v := public.aani_profile_follow_counts('c1000000-0000-4000-8000-000000000003');
  if (v ->> 'followers_count')::int <> 2 or (v ->> 'following_count')::int <> 1 then
    raise exception 'ASSERT: another user must read a public account counts (2/1), got %', v;
  end if;
  -- غير المتابع للحساب الخاص يحصل على صفر
  v := public.aani_profile_follow_counts('c1000000-0000-4000-8000-000000000007');
  if (v ->> 'followers_count')::int <> 0 or (v ->> 'following_count')::int <> 0 then
    raise exception 'ASSERT: a non-follower must get 0/0 for a private account, got %', v;
  end if;
  -- الحساب المعطّل صفر
  v := public.aani_profile_follow_counts('c1000000-0000-4000-8000-000000000008');
  if (v ->> 'followers_count')::int <> 0 or (v ->> 'following_count')::int <> 0 then
    raise exception 'ASSERT: a deactivated account counts must be 0/0, got %', v;
  end if;
  -- الحساب غير الموجود صفر
  v := public.aani_profile_follow_counts('c1000000-0000-4000-8000-0000000000ff');
  if (v ->> 'followers_count')::int <> 0 or (v ->> 'following_count')::int <> 0 then
    raise exception 'ASSERT: a missing account counts must be 0/0, got %', v;
  end if;
end
$$;

-- المتابع المعتمد للحساب الخاص يرى أعداده، وصاحبه يرى أعداده أيضاً
select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000004', false); -- follower1 (follows private)
do $$
declare
  v jsonb;
begin
  v := public.aani_profile_follow_counts('c1000000-0000-4000-8000-000000000007');
  if (v ->> 'followers_count')::int <> 1 or (v ->> 'following_count')::int <> 1 then
    raise exception 'ASSERT: an approved follower must read a private account counts (1/1), got %', v;
  end if;
end
$$;

select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000007', false); -- private owner
do $$
declare
  v jsonb;
begin
  v := public.aani_profile_follow_counts('c1000000-0000-4000-8000-000000000007');
  if (v ->> 'followers_count')::int <> 1 or (v ->> 'following_count')::int <> 1 then
    raise exception 'ASSERT: the private account owner must read their own counts (1/1), got %', v;
  end if;
end
$$;

-- 6) E) الإخفاء والإلغاء + التدقيق + ثبات follows
do $$
begin
  if public.aani_is_follow_list_hidden('c1000000-0000-4000-8000-000000000003') then
    raise exception 'ASSERT: the target account must not be hidden yet';
  end if;
end
$$;

reset role;
create temporary table follows_snapshot as
  select follower_id, following_id, created_at from public.follows order by follower_id, following_id;

-- hide: الحالة true، والتدقيق يُسجَّل، وfollows لا تتغير
set role authenticated;
select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000001', false); -- admin
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_hide_follow_lists('c1000000-0000-4000-8000-000000000003');
  if (v ->> 'ok')::boolean is not true or (v ->> 'hidden')::boolean is not true then
    raise exception 'ASSERT: hide must return ok:true hidden:true, got %', v;
  end if;
  if (v ->> 'user_id') <> 'c1000000-0000-4000-8000-000000000003' then
    raise exception 'ASSERT: hide must echo the target user id, got %', v;
  end if;
  if public.aani_is_follow_list_hidden('c1000000-0000-4000-8000-000000000003') is not true then
    raise exception 'ASSERT: hide must set the hidden state to true';
  end if;
  if public.aani_admin_get_follow_list_hidden('c1000000-0000-4000-8000-000000000003') is not true then
    raise exception 'ASSERT: the admin status RPC must report the hidden state';
  end if;
  v := public.aani_admin_search_follow_list_accounts('target_hfl', 20);
  if (v -> 'rows' -> 0 ->> 'is_hidden')::boolean is not true then
    raise exception 'ASSERT: admin search must report is_hidden true after hiding, got %', v;
  end if;
end
$$;
reset role;

do $$
declare
  v_changed integer;
begin
  -- الصف المخزَّن: is_hidden = true بفاعل ووقت (يُقرأ بصلاحية المالك: لا صلاحية
  -- مباشرة للمستخدم على جدول حالة الإخفاء).
  if not exists (
    select 1 from public.aani_follow_list_visibility
    where user_id = 'c1000000-0000-4000-8000-000000000003'
      and is_hidden is true
      and hidden_by = 'c1000000-0000-4000-8000-000000000001'
      and hidden_at is not null
  ) then
    raise exception 'ASSERT: hide must persist the visibility row with actor and timestamp';
  end if;
  if exists (
    (select follower_id, following_id, created_at from public.follows
     except
     select follower_id, following_id, created_at from follows_snapshot)
    union all
    (select follower_id, following_id, created_at from follows_snapshot
     except
     select follower_id, following_id, created_at from public.follows)
  ) then
    raise exception 'ASSERT: hiding must not change any follows row';
  end if;
  select count(*) into v_changed from public.follows;
  if v_changed <> 7 then
    raise exception 'ASSERT: follows row count must stay 7 after hiding, got %', v_changed;
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'hide_follow_lists'
      and target_type = 'user'
      and target_id = 'c1000000-0000-4000-8000-000000000003'
      and actor_user_id = 'c1000000-0000-4000-8000-000000000001'
      and result = 'ok'
  ) then
    raise exception 'ASSERT: every successful hide must be audited';
  end if;
end
$$;

-- 7) C) بعد الإخفاء: مستخدم آخر لا يقرأ علاقات الحساب المخفي في الاتجاهين
set role authenticated;
select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000006', false); -- outsider
do $$
declare
  v_rows integer;
begin
  -- كانت 6 قبل الإخفاء؛ المخفي الآن: (f1→target) و(f2→target) و(target→f1) ⇒ 3
  select count(*) into v_rows from public.follows;
  if v_rows <> 3 then
    raise exception 'ASSERT: after hiding, an outsider must read only 3 unrelated follows, got %', v_rows;
  end if;
  if exists (
    select 1 from public.follows where following_id = 'c1000000-0000-4000-8000-000000000003'
  ) then
    raise exception 'ASSERT: an outsider must not read the followers of a hidden account';
  end if;
  if exists (
    select 1 from public.follows where follower_id = 'c1000000-0000-4000-8000-000000000003'
  ) then
    raise exception 'ASSERT: an outsider must not read the following list of a hidden account';
  end if;
end
$$;

-- صاحب الحساب المخفي يقرأ علاقاته الشخصية (وهي 3 علاقات خاصة به)
select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000003', false); -- target owner
do $$
declare
  v_own integer;
begin
  select count(*) into v_own from public.follows
  where follower_id = 'c1000000-0000-4000-8000-000000000003'
     or following_id = 'c1000000-0000-4000-8000-000000000003';
  if v_own <> 3 then
    raise exception 'ASSERT: the owner must still read their own 3 relations while hidden, got %', v_own;
  end if;
end
$$;

-- معرفة «هل أنا أتابع هذا الحساب» تبقى تعمل رغم الإخفاء
select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000004', false); -- follower1
do $$
begin
  if not exists (
    select 1 from public.follows
    where follower_id = 'c1000000-0000-4000-8000-000000000004'
      and following_id = 'c1000000-0000-4000-8000-000000000003'
  ) then
    raise exception 'ASSERT: the viewer must still read their own follow of the hidden account';
  end if;
  if exists (
    select 1 from public.follows
    where follower_id = 'c1000000-0000-4000-8000-000000000005'
      and following_id = 'c1000000-0000-4000-8000-000000000003'
  ) then
    raise exception 'ASSERT: another follower must not read a relation of the hidden account';
  end if;
end
$$;

-- الإخفاء لا يغيّر الأعداد (الحساب المخفي ما زال يعرض أعداده الحقيقية)
do $$
declare
  v jsonb;
begin
  v := public.aani_profile_follow_counts('c1000000-0000-4000-8000-000000000003');
  if (v ->> 'followers_count')::int <> 2 or (v ->> 'following_count')::int <> 1 then
    raise exception 'ASSERT: hiding must not change the follow counts (2/1), got %', v;
  end if;
end
$$;

select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000006', false); -- outsider
do $$
declare
  v jsonb;
begin
  v := public.aani_profile_follow_counts('c1000000-0000-4000-8000-000000000003');
  if (v ->> 'followers_count')::int <> 2 or (v ->> 'following_count')::int <> 1 then
    raise exception 'ASSERT: hiding must not change the counts another user reads (2/1), got %', v;
  end if;
end
$$;

-- 8) E) إلغاء الإخفاء: الحالة false، التدقيق يُسجَّل، والقوائم تعود مقروءة
select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000001', false); -- admin
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_unhide_follow_lists('c1000000-0000-4000-8000-000000000003');
  if (v ->> 'ok')::boolean is not true or (v ->> 'hidden')::boolean is not false then
    raise exception 'ASSERT: unhide must return ok:true hidden:false, got %', v;
  end if;
  if public.aani_is_follow_list_hidden('c1000000-0000-4000-8000-000000000003') is not false then
    raise exception 'ASSERT: unhide must set the hidden state to false';
  end if;
  if public.aani_admin_get_follow_list_hidden('c1000000-0000-4000-8000-000000000003') is not false then
    raise exception 'ASSERT: the admin status RPC must report false after unhiding';
  end if;
end
$$;
reset role;

do $$
begin
  if exists (
    select 1 from public.aani_follow_list_visibility
    where user_id = 'c1000000-0000-4000-8000-000000000003'
      and (is_hidden is not false or hidden_by is not null or hidden_at is not null)
  ) then
    raise exception 'ASSERT: unhide must clear the visibility row';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'unhide_follow_lists'
      and target_id = 'c1000000-0000-4000-8000-000000000003'
      and actor_user_id = 'c1000000-0000-4000-8000-000000000001'
      and result = 'ok'
  ) then
    raise exception 'ASSERT: every successful unhide must be audited';
  end if;
  -- صفوف follows لم تتغير بعد الإخفاء والإلغاء
  if exists (
    (select follower_id, following_id, created_at from public.follows
     except
     select follower_id, following_id, created_at from follows_snapshot)
    union all
    (select follower_id, following_id, created_at from follows_snapshot
     except
     select follower_id, following_id, created_at from public.follows)
  ) then
    raise exception 'ASSERT: hide/unhide must not change any follows row';
  end if;
end
$$;

-- القوائم تعود مقروءة للآخرين بعد الإلغاء
set role authenticated;
select set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000006', false); -- outsider
do $$
declare
  v_rows integer;
begin
  select count(*) into v_rows from public.follows;
  if v_rows <> 6 then
    raise exception 'ASSERT: after unhiding, an outsider must read 6 follows again, got %', v_rows;
  end if;
end
$$;
reset role;

-- 9) F) إعادة التطبيق: لا سياسات ولا دوال مكررة
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from pg_policies
  where schemaname = 'public'
    and tablename = 'follows'
    and policyname = 'aani_follow_list_hide_select_guard';
  if v_count <> 1 then
    raise exception 'ASSERT: re-applying the migration must not duplicate the policy, got %', v_count;
  end if;

  select count(*) into v_count
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in (
      'aani_is_follow_list_hidden',
      'aani_admin_get_follow_list_hidden',
      'aani_admin_search_follow_list_accounts',
      'aani_admin_hide_follow_lists',
      'aani_admin_unhide_follow_lists',
      'aani_profile_follow_counts'
    );
  if v_count <> 6 then
    raise exception 'ASSERT: expected exactly 6 follow-list functions (no overloads), got %', v_count;
  end if;
end
$$;
