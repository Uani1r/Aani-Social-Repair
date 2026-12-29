-- اختبار «زوار الملف» (20280207000000) وصلاحية profile.visitors.read.
--
-- يُشغَّل على بيئة harness/aani_profile_visitors_schema.sql بعد تطبيق
-- 20271201000000 + 20271201000001 + 20280102000000 + 20280120000000 + هذا الترحيل.
-- يثبت: RLS ومنع قراءة زوار الآخرين، منع انتحال هوية الزائر، منع الزيارة الذاتية،
-- upsert بلا تكرار وتحديث آخر وقت، احترام الحظر في الاتجاهين، منح/سحب الصلاحية
-- عبر نظام الصلاحيات القائم، وأن الصلاحية وحدها لا تفتح لوحة الإدارة.

\set ON_ERROR_STOP on

\set admin  'b0000000-0000-4000-8000-000000000001'
\set owner1 'b0000000-0000-4000-8000-000000000002'
\set owner2 'b0000000-0000-4000-8000-000000000003'
\set vis1   'b0000000-0000-4000-8000-000000000004'
\set vis2   'b0000000-0000-4000-8000-000000000005'
\set blocker 'b0000000-0000-4000-8000-000000000006'
\set blocked_by_owner 'b0000000-0000-4000-8000-000000000007'

-- 0) بيانات الاختبار
insert into auth.users (id, email) values
  (:'admin', 'admin-visitors@example.com'),
  (:'owner1', 'owner1@example.com'),
  (:'owner2', 'owner2@example.com'),
  (:'vis1', 'vis1@example.com'),
  (:'vis2', 'vis2@example.com'),
  (:'blocker', 'blocker@example.com'),
  (:'blocked_by_owner', 'blockedbyowner@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name, is_private) values
  (:'admin', 'admin_visitors', 'مشرف الاختبار', false),
  (:'owner1', 'owner_one', 'صاحب الملف الأول', false),
  (:'owner2', 'owner_two', 'صاحب الملف الثاني', false),
  (:'vis1', 'visitor_one', 'الزائر الأول', true),
  (:'vis2', 'visitor_two', 'الزائر الثاني', false),
  (:'blocker', 'blocker_user', 'زائر حاظر', false),
  (:'blocked_by_owner', 'blocked_by_owner', 'محظور من صاحب الملف', false)
on conflict (id) do nothing;

insert into public.aani_admin_accounts (user_id, capability, source_email)
values (:'admin', 'admin', 'admin-visitors@example.com')
on conflict (user_id) do update set capability = 'admin';

-- visitor1 يتابع owner1 (يظهر «رد المتابعة» لصاحب الملف)، وowner1 يتابع visitor2.
insert into public.follows (follower_id, following_id) values
  (:'vis1', :'owner1'),
  (:'owner1', :'vis2')
on conflict do nothing;

-- owner1 أرسل طلب متابعة إلى visitor1 (حساب خاص): requestPending.
insert into public.follow_requests (requester_id, recipient_id) values
  (:'owner1', :'vis1')
on conflict do nothing;

-- 1) بنية الجدول والقيود والصلاحيات
do $$
begin
  if to_regclass('public.profile_visits') is null then
    raise exception 'ASSERT: profile_visits table missing';
  end if;
  if not exists (
    select 1 from pg_class c where c.oid = 'public.profile_visits'::regclass and c.relrowsecurity
  ) then
    raise exception 'ASSERT: profile_visits must have RLS enabled';
  end if;
  if has_table_privilege('anon', 'public.profile_visits', 'SELECT') then
    raise exception 'ASSERT: anon must not read profile_visits';
  end if;
  if has_table_privilege('authenticated', 'public.profile_visits', 'INSERT')
     or has_table_privilege('authenticated', 'public.profile_visits', 'UPDATE')
     or has_table_privilege('authenticated', 'public.profile_visits', 'DELETE') then
    raise exception 'ASSERT: authenticated must not write profile_visits directly';
  end if;
  if has_function_privilege('anon', 'public.aani_record_profile_visit(uuid)', 'execute')
     or has_function_privilege('anon', 'public.aani_profile_visitors(integer,integer)', 'execute') then
    raise exception 'ASSERT: anon must not execute the visitors RPCs';
  end if;
  if not has_function_privilege('authenticated', 'public._aani_profile_visitors_allowed()', 'execute') then
    raise exception 'ASSERT: RLS policy needs execute on _aani_profile_visitors_allowed for authenticated';
  end if;
  if has_function_privilege('anon', 'public._aani_profile_visitors_allowed()', 'execute') then
    raise exception 'ASSERT: anon must not execute the permission helper';
  end if;
end
$$;

-- 2) منح الصلاحية عبر نظام الصلاحيات القائم: لا تُمنح افتراضياً، والمفوّض يمنحها
--    دون أن يملكها (مثل admin.gifts.grant)، والحساب العادي لا يمنحها لغيره.
set role authenticated;
select set_config('request.jwt.claim.sub', :'owner1', false);
do $$
begin
  if public.aani_admin_has_permission('profile.visitors.read') then
    raise exception 'ASSERT: permission must not be granted by default';
  end if;
end
$$;
reset role;

-- owner1 بلا صلاحية بعد: قائمة الزوار تفشل مغلقة.
set role authenticated;
select set_config('request.jwt.claim.sub', :'owner1', false);
do $$
declare
  v jsonb;
  v_rows integer;
begin
  v := public.aani_profile_visitors(30, 0);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: un-granted owner must not list visitors, got %', v;
  end if;
  select count(*) into v_rows from public.profile_visits;
  if v_rows <> 0 then
    raise exception 'ASSERT: un-granted owner must read zero rows via RLS, got %', v_rows;
  end if;
end
$$;
reset role;

-- admin (حساب إداري يملك admin.roles.delegate) يمنح owner1 وowner2.
set role authenticated;
select set_config('request.jwt.claim.sub', :'admin', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_grant_permission(
    'b0000000-0000-4000-8000-000000000002', 'profile.visitors.read', 'اتاحة زوار الملف', null);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: admin must grant profile.visitors.read, got %', v;
  end if;
  v := public.aani_admin_grant_permission(
    'b0000000-0000-4000-8000-000000000003', 'profile.visitors.read', 'اتاحة زوار الملف', null);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: admin must grant profile.visitors.read to owner2, got %', v;
  end if;
end
$$;
reset role;

-- owner1 الممنوح لا يمنح الصلاحية لغيره (لا يملك admin.roles.delegate).
set role authenticated;
select set_config('request.jwt.claim.sub', :'owner1', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_grant_permission(
    'b0000000-0000-4000-8000-000000000004', 'profile.visitors.read', 'محاولة منح', null);
  if (v ->> 'ok')::boolean is true then
    raise exception 'ASSERT: a granted normal account must not grant the permission, got %', v;
  end if;
end
$$;
reset role;

-- 3) تسجيل الزيارة: هوية الزائر من الجلسة، upsert بلا تكرار، ومنع الزيارة الذاتية.
set role authenticated;
select set_config('request.jwt.claim.sub', :'vis1', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_record_profile_visit('b0000000-0000-4000-8000-000000000002');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: visitor must record a visit, got %', v;
  end if;
  v := public.aani_record_profile_visit('b0000000-0000-4000-8000-000000000002');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: repeated visit must still succeed, got %', v;
  end if;
end
$$;
reset role;

do $$
declare
  v_rows integer;
  v_count integer;
begin
  select count(*), max(visit_count) into v_rows, v_count
  from public.profile_visits
  where profile_owner_id = 'b0000000-0000-4000-8000-000000000002'
    and visitor_id = 'b0000000-0000-4000-8000-000000000004';
  if v_rows <> 1 then
    raise exception 'ASSERT: repeated visit must keep a single row, got %', v_rows;
  end if;
  if v_count <> 2 then
    raise exception 'ASSERT: repeated visit must increment visit_count to 2, got %', v_count;
  end if;
end
$$;

-- زيارة ذاتية: يرفضها الخادم ولا تُنشئ صفاً.
set role authenticated;
select set_config('request.jwt.claim.sub', :'owner1', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_record_profile_visit('b0000000-0000-4000-8000-000000000002');
  if (v ->> 'ok')::boolean is true then
    raise exception 'ASSERT: self visit must be rejected, got %', v;
  end if;
end
$$;
reset role;
do $$
begin
  if exists (
    select 1 from public.profile_visits
    where profile_owner_id = visitor_id
  ) then
    raise exception 'ASSERT: self visit must not create a row';
  end if;
end
$$;

-- انتحال هوية الزائر: لا INSERT مباشر، وزيارة vis2 تُكتب بمعرّفه من الجلسة.
set role authenticated;
select set_config('request.jwt.claim.sub', :'vis2', false);
do $$
declare
  v jsonb;
begin
  begin
    insert into public.profile_visits (profile_owner_id, visitor_id)
    values ('b0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000004');
    raise exception 'ASSERT: direct insert must not be allowed';
  exception
    when insufficient_privilege then null;
  end;

  v := public.aani_record_profile_visit('b0000000-0000-4000-8000-000000000002');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: vis2 must record a visit, got %', v;
  end if;
  v := public.aani_record_profile_visit('b0000000-0000-4000-8000-000000000003');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: vis2 must record a visit to owner2, got %', v;
  end if;
end
$$;
reset role;

do $$
begin
  if not exists (
    select 1 from public.profile_visits
    where profile_owner_id = 'b0000000-0000-4000-8000-000000000002'
      and visitor_id = 'b0000000-0000-4000-8000-000000000005'
  ) then
    raise exception 'ASSERT: the visit must be attributed to the session visitor (vis2)';
  end if;
end
$$;

-- 4) الحظر: الزائر الذي حظر صاحب الملف لا يظهر له، والمحظور من صاحب الملف
--    لا تُسجَّل زيارته (الملف غير مرئي له أصلاً).
insert into public.user_blocks (blocker_id, blocked_user_id) values
  (:'blocker', :'owner1'),
  (:'owner1', :'blocked_by_owner')
on conflict do nothing;

set role authenticated;
select set_config('request.jwt.claim.sub', :'blocker', false);
do $$
declare
  v jsonb;
begin
  -- الحاظر يرى ملف المحظور (owner1 لم يحظر blocker) → تُسجَّل زيارته.
  v := public.aani_record_profile_visit('b0000000-0000-4000-8000-000000000002');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: blocker can still open owner1 profile and be recorded, got %', v;
  end if;
end
$$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', :'blocked_by_owner', false);
do $$
declare
  v jsonb;
begin
  -- owner1 حظر blocked_by_owner → ملف owner1 غير مرئي له → لا تُسجَّل زيارة.
  v := public.aani_record_profile_visit('b0000000-0000-4000-8000-000000000002');
  if (v ->> 'ok')::boolean is true then
    raise exception 'ASSERT: visit to a profile that blocked the visitor must be rejected, got %', v;
  end if;
end
$$;
reset role;

-- 5) ترتيب القائمة وحالة المتابعة وقائمة صاحب الملف فقط.
update public.profile_visits
set last_visited_at = '2026-02-01T10:00:00+00:00'
where profile_owner_id = :'owner1' and visitor_id = :'vis1';
update public.profile_visits
set last_visited_at = '2026-02-02T10:00:00+00:00'
where profile_owner_id = :'owner1' and visitor_id = :'vis2';
update public.profile_visits
set last_visited_at = '2026-02-03T10:00:00+00:00'
where profile_owner_id = :'owner1' and visitor_id = :'blocker';

set role authenticated;
select set_config('request.jwt.claim.sub', :'owner1', false);
do $$
declare
  v jsonb;
  v_rows jsonb;
  v_first jsonb;
  v_second jsonb;
  v_rows_count integer;
begin
  -- actor: الصلاحية وحدها لا تفتح لوحة الإدارة.
  v := public.aani_admin_actor();
  if (v ->> 'panelAccess')::boolean is true then
    raise exception 'ASSERT: profile.visitors.read alone must not open the admin panel, got %', v;
  end if;

  v := public.aani_profile_visitors(30, 0);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: granted owner must list visitors, got %', v;
  end if;
  -- blocker حظر owner1 → لا يُكشف له؛ يبقى vis2 (الأحدث) ثم vis1.
  if (v ->> 'total')::int <> 2 then
    raise exception 'ASSERT: blocked-by-visitor account must be hidden, total=%', v ->> 'total';
  end if;
  v_rows := v -> 'rows';
  v_first := v_rows -> 0;
  v_second := v_rows -> 1;
  if (v_first ->> 'userId') is distinct from 'b0000000-0000-4000-8000-000000000005' then
    raise exception 'ASSERT: newest visitor must be first, got %', v_first;
  end if;
  if (v_second ->> 'userId') is distinct from 'b0000000-0000-4000-8000-000000000004' then
    raise exception 'ASSERT: second newest visitor must be vis1, got %', v_second;
  end if;
  if (v_second ->> 'isPrivate')::boolean is not true
     or (v_second ->> 'followsMe')::boolean is not true
     or (v_second ->> 'isFollowing')::boolean is true
     or (v_second ->> 'requestPending')::boolean is not true then
    raise exception 'ASSERT: follow relationship state for vis1 is wrong: %', v_second;
  end if;
  if (v_first ->> 'isFollowing')::boolean is not true
     or (v_first ->> 'followsMe')::boolean is true then
    raise exception 'ASSERT: follow relationship state for vis2 is wrong: %', v_first;
  end if;

  -- RLS المباشر: صفوف صاحب الملف وحده (لا زوار owner2 ولا المحظور).
  select count(*) into v_rows_count from public.profile_visits;
  if v_rows_count <> 2 then
    raise exception 'ASSERT: owner must read exactly his own non-blocked rows, got %', v_rows_count;
  end if;
  if exists (select 1 from public.profile_visits where profile_owner_id <> auth.uid()) then
    raise exception 'ASSERT: owner must never read another profile''s visitors';
  end if;
end
$$;
reset role;

-- مستخدم منح الصلاحية admin.audit.read يصبح له panelAccess (السلوك القائم محفوظ).
set role authenticated;
select set_config('request.jwt.claim.sub', :'admin', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_grant_permission(
    'b0000000-0000-4000-8000-000000000002', 'admin.audit.read', 'اختبار الوصول', null);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: granting admin.audit.read must succeed, got %', v;
  end if;
end
$$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'owner1', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_actor();
  if (v ->> 'panelAccess')::boolean is not true then
    raise exception 'ASSERT: an admin permission must still open the panel, got %', v;
  end if;
end
$$;
reset role;

-- 6) سحب الصلاحية يمنع الوصول فوراً.
set role authenticated;
select set_config('request.jwt.claim.sub', :'admin', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_revoke_permission(
    'b0000000-0000-4000-8000-000000000002', 'profile.visitors.read', 'سحب الصلاحية');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: revoking profile.visitors.read must succeed, got %', v;
  end if;
end
$$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', :'owner1', false);
do $$
declare
  v jsonb;
  v_rows_count integer;
begin
  if public.aani_admin_has_permission('profile.visitors.read') then
    raise exception 'ASSERT: revoked permission must be ineffective immediately';
  end if;
  v := public.aani_profile_visitors(30, 0);
  if (v ->> 'ok')::boolean is true then
    raise exception 'ASSERT: revoked owner must not list visitors, got %', v;
  end if;
  select count(*) into v_rows_count from public.profile_visits;
  if v_rows_count <> 0 then
    raise exception 'ASSERT: revoked owner must read zero rows via RLS, got %', v_rows_count;
  end if;
end
$$;
reset role;

-- 7) مستخدم بلا صلاحية لا يقرأ زوار غيره (vis1 ليس صاحب ملف ولا يملك الصلاحية).
set role authenticated;
select set_config('request.jwt.claim.sub', :'vis1', false);
do $$
declare
  v_rows_count integer;
begin
  select count(*) into v_rows_count from public.profile_visits;
  if v_rows_count <> 0 then
    raise exception 'ASSERT: visitor must not read visits rows, got %', v_rows_count;
  end if;
end
$$;
reset role;
