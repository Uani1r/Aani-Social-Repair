-- اختبار «زوار الملف» (20280207000000) وسياسة الاحتفاظ (20280208000000) وصلاحية profile.visitors.read.
--
-- يُشغَّل على بيئة harness/aani_profile_visitors_schema.sql بعد تطبيق
-- 20271201000000 + 20271201000001 + 20280102000000 + 20280120000000 + 20280207000000
-- + 20280208000000 (كل منهما مرتين في CI لإثبات إعادة التطبيق).
-- يثبت: RLS ومنع قراءة زوار الآخرين، منع انتحال هوية الزائر، منع الزيارة الذاتية،
-- upsert بلا تكرار وتحديث آخر وقت فقط (بلا زيادة visit_count ولا تغيير created_at)،
-- احترام الحظر في الاتجاهين، سياسة الاحتفاظ بسبعة أيام (ظهور/اختفاء/تجديد)،
-- عرض جميع الزوار المؤهلين في استجابة واحدة وتجاهل p_limit/p_offset،
-- المنح والسحب عبر نظام الصلاحيات القائم، وأن profile.visitors.read وحدها
-- وadmin.gifts.grant وحدها لا تفتحان لوحة الإدارة، والصلاحية الإدارية الحقيقية تفتحها.

\set ON_ERROR_STOP on

\set admin  'b0000000-0000-4000-8000-000000000001'
\set owner1 'b0000000-0000-4000-8000-000000000002'
\set owner2 'b0000000-0000-4000-8000-000000000003'
\set vis1   'b0000000-0000-4000-8000-000000000004'
\set vis2   'b0000000-0000-4000-8000-000000000005'
\set blocker 'b0000000-0000-4000-8000-000000000006'
\set blocked_by_owner 'b0000000-0000-4000-8000-000000000007'
\set visread 'b0000000-0000-4000-8000-000000000008'
\set giftonly 'b0000000-0000-4000-8000-000000000009'
\set vis_old 'b0000000-0000-4000-8000-00000000000a'
\set vis_boundary 'b0000000-0000-4000-8000-00000000000b'

-- 0) بيانات الاختبار (حسابات مستقلة حتى لا تجمع صلاحيات مختلفة في حساب واحد)
insert into auth.users (id, email) values
  (:'admin', 'admin-visitors@example.com'),
  (:'owner1', 'owner1@example.com'),
  (:'owner2', 'owner2@example.com'),
  (:'vis1', 'vis1@example.com'),
  (:'vis2', 'vis2@example.com'),
  (:'blocker', 'blocker@example.com'),
  (:'blocked_by_owner', 'blockedbyowner@example.com'),
  (:'visread', 'visread@example.com'),
  (:'giftonly', 'giftonly@example.com'),
  (:'vis_old', 'visold@example.com'),
  (:'vis_boundary', 'visboundary@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name, is_private) values
  (:'admin', 'admin_visitors', 'مشرف الاختبار', false),
  (:'owner1', 'owner_one', 'صاحب الملف الأول', false),
  (:'owner2', 'owner_two', 'صاحب الملف الثاني', false),
  (:'vis1', 'visitor_one', 'الزائر الأول', true),
  (:'vis2', 'visitor_two', 'الزائر الثاني', false),
  (:'blocker', 'blocker_user', 'زائر حاظر', false),
  (:'blocked_by_owner', 'blocked_by_owner', 'محظور من صاحب الملف', false),
  (:'visread', 'visitors_reader', 'قارئ الزوار', false),
  (:'giftonly', 'gift_only', 'صاحب صلاحية الهدايا', false),
  (:'vis_old', 'visitor_old', 'زائر قديم', false),
  (:'vis_boundary', 'visitor_boundary', 'زائر على الحد', false)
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
  -- سياسة الاحتفاظ (20280208000000) حاضرة بعقدها نفسه.
  if to_regprocedure('public.aani_profile_visitors(integer,integer)') is null then
    raise exception 'ASSERT: aani_profile_visitors(integer,integer) is missing';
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

-- admin (حساب إداري يملك admin.roles.delegate) يمنح owner1 وowner2 وvisread
-- صلاحية الزوار، ويمنح giftonly صلاحية الهدايا وحدها (حساب مستقل تماماً).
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
  v := public.aani_admin_grant_permission(
    'b0000000-0000-4000-8000-000000000008', 'profile.visitors.read', 'قارئ الزوار فقط', null);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: admin must grant profile.visitors.read to visread, got %', v;
  end if;
  v := public.aani_admin_grant_permission(
    'b0000000-0000-4000-8000-000000000009', 'admin.gifts.grant', 'صلاحية الهدايا فقط', null);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: admin must grant admin.gifts.grant to giftonly, got %', v;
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

-- panelAccess: لا صلاحية الزوار وحدها ولا صلاحية الهدايا وحدها تفتح لوحة الإدارة.
set role authenticated;
select set_config('request.jwt.claim.sub', :'visread', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_actor();
  if (v ->> 'capability') is distinct from 'none' then
    raise exception 'ASSERT: visread must have no admin capability, got %', v;
  end if;
  if ((v -> 'permissions') ? 'profile.visitors.read') is not true then
    raise exception 'ASSERT: visread must hold profile.visitors.read, got %', v;
  end if;
  if (v ->> 'panelAccess')::boolean is not false then
    raise exception 'ASSERT: profile.visitors.read alone must not open the admin panel, got %', v;
  end if;
end
$$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', :'giftonly', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_actor();
  if (v ->> 'capability') is distinct from 'none' then
    raise exception 'ASSERT: giftonly must have no admin capability, got %', v;
  end if;
  if ((v -> 'permissions') ? 'admin.gifts.grant') is not true then
    raise exception 'ASSERT: giftonly must hold admin.gifts.grant, got %', v;
  end if;
  if ((v -> 'permissions') ? 'profile.visitors.read') then
    raise exception 'ASSERT: giftonly must not hold profile.visitors.read, got %', v;
  end if;
  if (v ->> 'panelAccess')::boolean is not false then
    raise exception 'ASSERT: admin.gifts.grant alone must not open the admin panel, got %', v;
  end if;
end
$$;
reset role;

-- الحساب الإداري الحقيقي يحتفظ بوصوله.
set role authenticated;
select set_config('request.jwt.claim.sub', :'admin', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_actor();
  if (v ->> 'capability') is distinct from 'admin' then
    raise exception 'ASSERT: the real admin account must keep its capability, got %', v;
  end if;
  if (v ->> 'panelAccess')::boolean is not true then
    raise exception 'ASSERT: the real admin account must keep panel access, got %', v;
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
end
$$;
reset role;

-- اجعل الزيارة الأولى قديمة بساعتين (حتى يكون التحديث قابلاً للقياس) واحفظ قيمها.
update public.profile_visits
set last_visited_at = now() - interval '2 hours'
where profile_owner_id = :'owner1' and visitor_id = :'vis1';

create temp table visit_snapshot as
select created_at, visit_count, last_visited_at
from public.profile_visits
where profile_owner_id = :'owner1' and visitor_id = :'vis1';

-- الزيارة الثانية في معاملة مستقلة: now() أحدث من الوقت القديم.
set role authenticated;
select set_config('request.jwt.claim.sub', :'vis1', false);
do $$
declare
  v jsonb;
begin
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
  v_count_before integer;
  v_created timestamptz;
  v_created_before timestamptz;
  v_last timestamptz;
begin
  select count(*), max(visit_count), max(created_at), max(last_visited_at)
    into v_rows, v_count, v_created, v_last
  from public.profile_visits
  where profile_owner_id = 'b0000000-0000-4000-8000-000000000002'
    and visitor_id = 'b0000000-0000-4000-8000-000000000004';
  if v_rows <> 1 then
    raise exception 'ASSERT: repeated visit must keep a single row, got %', v_rows;
  end if;
  select created_at, visit_count into v_created_before, v_count_before from visit_snapshot;
  if v_count <> 1 then
    raise exception 'ASSERT: repeated visit must not increment visit_count, got %', v_count;
  end if;
  if v_count <> v_count_before then
    raise exception 'ASSERT: visit_count must stay unchanged on repeat visit';
  end if;
  if v_created <> v_created_before then
    raise exception 'ASSERT: created_at must not change on repeat visit (% vs %)', v_created, v_created_before;
  end if;
  if v_last < now() - interval '1 minute' then
    raise exception 'ASSERT: repeated visit must refresh last_visited_at, got %', v_last;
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

-- زائر قديم (8 أيام) وزائر على حد السبعة أيام (أقل من 7 أيام) لاختبار الاحتفاظ.
set role authenticated;
select set_config('request.jwt.claim.sub', :'vis_old', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_record_profile_visit('b0000000-0000-4000-8000-000000000002');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: vis_old must record a visit, got %', v;
  end if;
end
$$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', :'vis_boundary', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_record_profile_visit('b0000000-0000-4000-8000-000000000002');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: vis_boundary must record a visit, got %', v;
  end if;
end
$$;
reset role;

-- 5) ترتيب القائمة وحالة المتابعة وقائمة صاحب الملف فقط + سياسة الاحتفاظ.
-- أوقات نسبية من now() (لا تواريخ ثابتة تصبح قديمة).
update public.profile_visits
set last_visited_at = now() - interval '3 days'
where profile_owner_id = :'owner1' and visitor_id = :'vis1';
update public.profile_visits
set last_visited_at = now() - interval '2 days'
where profile_owner_id = :'owner1' and visitor_id = :'vis2';
update public.profile_visits
set last_visited_at = now() - interval '1 day'
where profile_owner_id = :'owner1' and visitor_id = :'blocker';
update public.profile_visits
set last_visited_at = now() - interval '8 days'
where profile_owner_id = :'owner1' and visitor_id = :'vis_old';
update public.profile_visits
set last_visited_at = now() - interval '6 days 23 hours'
where profile_owner_id = :'owner1' and visitor_id = :'vis_boundary';

create temp table old_visitor_snapshot as
select created_at, visit_count from public.profile_visits
where profile_owner_id = :'owner1' and visitor_id = :'vis_old';

set role authenticated;
select set_config('request.jwt.claim.sub', :'owner1', false);
do $$
declare
  v jsonb;
  v_rows jsonb;
  v_first jsonb;
  v_second jsonb;
  v_third jsonb;
  v_rows_count integer;
  v_row_count integer;
  v_old_hits integer;
begin
  v := public.aani_profile_visitors(30, 0);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: granted owner must list visitors, got %', v;
  end if;
  -- blocker حظر owner1 (لا يُكشف له)، وvis_old آخر زيارة قبل 8 أيام (انتهت مدة الاحتفاظ)،
  -- ويبقى vis2 (الأحدث) ثم vis1 ثم vis_boundary (أقل من 7 أيام).
  if (v ->> 'total')::int <> 3 then
    raise exception 'ASSERT: only visits within the last 7 days must count, total=%', v ->> 'total';
  end if;
  if (v ->> 'limit')::int <> (v ->> 'total')::int then
    raise exception 'ASSERT: limit must equal total, got %', v;
  end if;
  if (v ->> 'offset')::int <> 0 then
    raise exception 'ASSERT: offset must be 0, got %', v ->> 'offset';
  end if;
  v_rows := v -> 'rows';
  if jsonb_array_length(v_rows) <> 3 then
    raise exception 'ASSERT: all eligible visitors must be returned, got %', jsonb_array_length(v_rows);
  end if;
  v_first := v_rows -> 0;
  v_second := v_rows -> 1;
  v_third := v_rows -> 2;
  if (v_first ->> 'userId') is distinct from 'b0000000-0000-4000-8000-000000000005' then
    raise exception 'ASSERT: newest visitor must be first, got %', v_first;
  end if;
  if (v_second ->> 'userId') is distinct from 'b0000000-0000-4000-8000-000000000004' then
    raise exception 'ASSERT: second newest visitor must be vis1, got %', v_second;
  end if;
  if (v_third ->> 'userId') is distinct from 'b0000000-0000-4000-8000-00000000000b' then
    raise exception 'ASSERT: a visit younger than 7 days must still appear, got %', v_third;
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
  if (v_second ->> 'lastVisitedAt') is null
     or (v_second ->> 'visitCount')::int <> 1 then
    raise exception 'ASSERT: visitor fields must keep their shape and values, got %', v_second;
  end if;

  -- الزائر القديم (8 أيام) غير موجود في rows ولا يُحتسب في total.
  select count(*) into v_old_hits
  from jsonb_array_elements(v_rows) as r
  where r ->> 'userId' = 'b0000000-0000-4000-8000-00000000000a';
  if v_old_hits <> 0 then
    raise exception 'ASSERT: a visit older than 7 days must be hidden';
  end if;

  -- لا تكرار لأي visitorId في الصفوف.
  select count(*) into v_row_count from jsonb_array_elements(v_rows);
  select count(distinct (r ->> 'userId')) into v_rows_count from jsonb_array_elements(v_rows) as r;
  if v_row_count <> v_rows_count then
    raise exception 'ASSERT: visitors list must not contain duplicate visitorId';
  end if;

  -- تجاهل p_limit وp_offset: حتى بطلب صفحة واحدة تُعاد جميع الصفوف المؤهلة.
  v := public.aani_profile_visitors(1, 1);
  if (v ->> 'total')::int <> 3 or jsonb_array_length(v -> 'rows') <> 3 then
    raise exception 'ASSERT: p_limit/p_offset must not slice the visitors list, got %', v;
  end if;
  if ((v -> 'rows' -> 0) ->> 'userId') is distinct from 'b0000000-0000-4000-8000-000000000005' then
    raise exception 'ASSERT: the order must stay newest first regardless of p_offset, got %', v;
  end if;

  -- RLS المباشر: صفوف صاحب الملف وحده (لا زوار owner2 ولا المحظور).
  select count(*) into v_rows_count from public.profile_visits;
  if v_rows_count <> 4 then
    raise exception 'ASSERT: owner must read exactly his own non-blocked rows, got %', v_rows_count;
  end if;
  if exists (select 1 from public.profile_visits where profile_owner_id <> auth.uid()) then
    raise exception 'ASSERT: owner must never read another profile''s visitors';
  end if;
end
$$;
reset role;

-- حد السبعة أيام: زيارة عمرها أكثر من 7 أيام تختفي من القائمة.
update public.profile_visits
set last_visited_at = now() - interval '7 days 1 minute'
where profile_owner_id = :'owner1' and visitor_id = :'vis_boundary';

set role authenticated;
select set_config('request.jwt.claim.sub', :'owner1', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_profile_visitors(30, 0);
  if (v ->> 'total')::int <> 2 then
    raise exception 'ASSERT: a visit older than 7 days must be hidden, total=%', v ->> 'total';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v -> 'rows') as r
    where r ->> 'userId' = 'b0000000-0000-4000-8000-00000000000b'
  ) then
    raise exception 'ASSERT: expired boundary visitor must not be listed, got %', v;
  end if;
end
$$;
reset role;

-- 6) عودة الزائر بعد انتهاء مدة الاحتفاظ: زيارة جديدة تجدد آخر وقت بلا صف ثانٍ،
--    وتعيده إلى أعلى القائمة.
set role authenticated;
select set_config('request.jwt.claim.sub', :'vis_old', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_record_profile_visit('b0000000-0000-4000-8000-000000000002');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: returning visitor must record a new visit, got %', v;
  end if;
end
$$;
reset role;

do $$
declare
  v_rows integer;
  v_created timestamptz;
  v_count integer;
  v_created_before timestamptz;
  v_count_before integer;
  v_last timestamptz;
begin
  select count(*), max(created_at), max(visit_count), max(last_visited_at)
    into v_rows, v_created, v_count, v_last
  from public.profile_visits
  where profile_owner_id = 'b0000000-0000-4000-8000-000000000002'
    and visitor_id = 'b0000000-0000-4000-8000-00000000000a';
  if v_rows <> 1 then
    raise exception 'ASSERT: returning visitor must not create a second row, got %', v_rows;
  end if;
  select created_at, visit_count into v_created_before, v_count_before from old_visitor_snapshot;
  if v_created <> v_created_before then
    raise exception 'ASSERT: created_at must not change when an expired visitor returns';
  end if;
  if v_count <> v_count_before or v_count <> 1 then
    raise exception 'ASSERT: visit_count must stay unchanged when an expired visitor returns, got %', v_count;
  end if;
  if v_last < now() - interval '1 minute' then
    raise exception 'ASSERT: returning visit must refresh last_visited_at, got %', v_last;
  end if;
end
$$;

-- والزيارة المتكررة لزائر قائم (vis1) تعيده إلى أعلى القائمة أيضاً.
set role authenticated;
select set_config('request.jwt.claim.sub', :'vis1', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_record_profile_visit('b0000000-0000-4000-8000-000000000002');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: repeat visit for vis1 must succeed, got %', v;
  end if;
end
$$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', :'owner1', false);
do $$
declare
  v jsonb;
  v_first jsonb;
  v_second jsonb;
  v_vis1_rows integer;
begin
  v := public.aani_profile_visitors(30, 0);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: owner must list visitors after the return visits, got %', v;
  end if;
  -- عاد vis_old (8 أيام سابقاً) ثم vis1 (زيارة جديدة الآن)، فالأحدث أولاً vis1 ثم vis_old ثم
  -- vis2 (قبل يومين)؛ وvis_boundary انتهت مدة احتفاظه (أكثر من 7 أيام) فبقي غير ظاهر.
  if (v ->> 'total')::int <> 3 then
    raise exception 'ASSERT: both the returning and the repeat visitor must be listed, total=%', v ->> 'total';
  end if;
  v_first := v -> 'rows' -> 0;
  v_second := v -> 'rows' -> 1;
  if (v_first ->> 'userId') is distinct from 'b0000000-0000-4000-8000-000000000004' then
    raise exception 'ASSERT: the repeat visitor must return to the top of the list, got %', v_first;
  end if;
  if (v_second ->> 'userId') is distinct from 'b0000000-0000-4000-8000-00000000000a' then
    raise exception 'ASSERT: the renewed visitor must come second, got %', v_second;
  end if;
  select count(*) into v_vis1_rows
  from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'userId' = 'b0000000-0000-4000-8000-000000000004';
  if v_vis1_rows <> 1 then
    raise exception 'ASSERT: repeat visitor must appear exactly once, got %', v_vis1_rows;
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

-- 7) سحب الصلاحية يمنع الوصول فوراً.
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

-- 8) مستخدم بلا صلاحية لا يقرأ زوار غيره (vis1 ليس صاحب ملف ولا يملك الصلاحية).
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
