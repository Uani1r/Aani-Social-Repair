\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- إثبات SQL حقيقي على PostgreSQL معزول لترحيلات:
--   20280201000000_aani_admin_delete_post.sql
--   20280201000001_aani_user_suggestions_add_verified.sql
--   20280201000002_aani_admin_console_verified_identities.sql
--   20280214000000_aani_admin_delete_story_and_comment.sql
--
-- يُشغَّل بعد harness/aani_admin_post_delete_verified_identities_schema.sql
-- والترحيلات التمهيدية المسجّلة في وظيفة CI، ثم الترحيلات الثلاثة.
-- لا Supabase إنتاجي ولا بيانات إنتاج.
--
-- الحسابات من fixtures الـharness:
--   ...0002 المشرف الإداري (admin.content.moderate)
--   ...0004 مستخدم عادي (بلا صلاحية)
--   ...0005 حساب هدف
-- =====================================================================

begin;

-- ——— 1) العقد والصلاحيات: RPC الحذف الإداري ———
do $$
declare
  v_proc record;
begin
  if to_regprocedure('public.aani_admin_delete_post(uuid)') is null then
    raise exception 'ASSERT: aani_admin_delete_post(uuid) is missing';
  end if;
  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = to_regprocedure('public.aani_admin_delete_post(uuid)');
  if v_proc.prosecdef is not true then
    raise exception 'ASSERT: aani_admin_delete_post must be SECURITY DEFINER';
  end if;
  if v_proc.prorettype <> 'jsonb'::regtype then
    raise exception 'ASSERT: aani_admin_delete_post must return jsonb';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: aani_admin_delete_post must pin search_path';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_delete_post(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute aani_admin_delete_post';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_delete_post(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute aani_admin_delete_post';
  end if;
  if exists (
    select 1
    from pg_proc as proc,
         lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = to_regprocedure('public.aani_admin_delete_post(uuid)')
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'
  ) then
    raise exception 'ASSERT: PUBLIC still holds EXECUTE on aani_admin_delete_post';
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgname = 'aani_queue_deleted_media'
      and tgrelid = 'public.posts'::regclass
      and tgenabled = 'O'
  ) then
    raise exception 'ASSERT: media deletion trigger on public.posts is not active';
  end if;
end
$$;

-- ——— 2) البيانات: حسابات موثّقة/غير موثّقة ومنشورات وبلاغات وطعون ———
insert into auth.users (id, email) values
  ('b0000000-0000-4000-8000-000000000001', 'verified@example.com'),
  ('b0000000-0000-4000-8000-000000000002', 'unverified@example.com')
on conflict (id) do nothing;

update public.profiles set is_verified = true
 where id = 'a0000000-0000-0000-0000-000000000002';
update public.profiles set is_verified = false
 where id = 'a0000000-0000-0000-0000-000000000004';
update public.profiles set is_verified = true
 where id = 'a0000000-0000-0000-0000-000000000005';

insert into public.profiles
  (id, username, full_name, display_name, is_verified, is_private, is_deactivated)
values
  ('b0000000-0000-4000-8000-000000000001', 'verified_friend', 'حساب موثّق',
   'حساب موثّق', true, false, false),
  ('b0000000-0000-4000-8000-000000000002', 'unverified_friend', 'حساب غير موثّق',
   'حساب غير موثّق', false, false, false)
on conflict (id) do update
set username = excluded.username,
    full_name = excluded.full_name,
    display_name = excluded.display_name,
    is_verified = excluded.is_verified,
    is_private = excluded.is_private,
    is_deactivated = excluded.is_deactivated;

insert into public.posts
  (id, user_id, content, type, destination, visibility, media_url, media_urls, created_at)
values
  ('c1000000-0000-4000-8000-000000000001',
   'a0000000-0000-0000-0000-000000000005',
   'SQLPROOF delete target post', 'image', 'feed', 'public',
   'https://cdn.example/admin-target.jpg',
   array['https://cdn.example/admin-target-2.jpg'],
   now()),
  ('c1000000-0000-4000-8000-000000000002',
   'a0000000-0000-0000-0000-000000000004',
   'SQLPROOF-LIST unverified author post', 'image', 'feed', 'public',
   'https://cdn.example/keep.jpg', null, now()),
  ('c1000000-0000-4000-8000-000000000003',
   'a0000000-0000-0000-0000-000000000005',
   'SQLPROOF-LIST verified author post', 'text', 'feed', 'public',
   null, null, now())
on conflict (id) do nothing;

insert into public.aani_admin_post_recommendations
  (post_id, admin_id, reason, priority, promoted_until, state)
values
  ('c1000000-0000-4000-8000-000000000003',
   'a0000000-0000-0000-0000-000000000002',
   'توصية اختبار', 5, null, 'recommended')
on conflict (post_id) do update
set admin_id = excluded.admin_id, state = excluded.state;

-- روابط اجتماعية للاقتراحات: الهدف يتابع المستخدم العادي والموثّق.
insert into public.follows (follower_id, following_id) values
  ('a0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000004'),
  ('a0000000-0000-0000-0000-000000000005', 'b0000000-0000-4000-8000-000000000001')
on conflict do nothing;

-- تدقيق: فاعل وهدف موثّقان، وآخران غير موثّقين.
insert into public.aani_admin_audit_log
  (actor_user_id, action, target_type, target_id, reason, result, sensitive)
values
  ('a0000000-0000-0000-0000-000000000002', 'delete_post', 'user',
   'a0000000-0000-0000-0000-000000000005', 'sql-proof-audit-verified', 'ok', true),
  ('a0000000-0000-0000-0000-000000000004', 'delete_post', 'user',
   'a0000000-0000-0000-0000-000000000004', 'sql-proof-audit-unverified', 'ok', false);

-- تعليقان مُعادان + طعنان (لأن الطعن يشير إلى تعليق).
insert into public.aani_admin_suspensions (id, user_id, state, reason, admin_id) values
  ('d1000000-0000-4000-8000-000000000001',
   'a0000000-0000-0000-0000-000000000005', 'reinstated', 'تعليق اختبار', 'a0000000-0000-0000-0000-000000000002'),
  ('d1000000-0000-4000-8000-000000000002',
   'a0000000-0000-0000-0000-000000000004', 'reinstated', 'تعليق اختبار', 'a0000000-0000-0000-0000-000000000002');

insert into public.aani_admin_appeals (id, suspension_id, user_id, status, reason) values
  ('e1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001',
   'a0000000-0000-0000-0000-000000000005', 'new', 'طعن حساب موثّق اختبار'),
  ('e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002',
   'a0000000-0000-0000-0000-000000000004', 'new', 'طعن حساب غير موثّق اختبار');

insert into public.message_reports
  (id, message_id, reporter_id, reported_user_id, category, details, status)
values
  ('f1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001',
   'a0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000004',
   'spam', 'SQLPROOF رسالة اختبار', 'pending');

insert into public.aani_problem_reports (id, user_id, description, status) values
  ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-0000-0000-000000000005',
   'SQLPROOF verified problem report', 'new'),
  ('a1000000-0000-4000-8000-000000000002', 'a0000000-0000-0000-0000-000000000004',
   'SQLPROOF unverified problem report', 'new');

-- صلاحية قراءة بلاغات المشاكل غير الافتراضية: تُمنح للمشرف في العيّنة.
insert into public.aani_admin_permissions (user_id, permission, granted_by, reason)
values ('a0000000-0000-0000-0000-000000000002', 'admin.problem_reports.read',
        'a0000000-0000-0000-0000-000000000002', 'sql-proof')
on conflict (user_id, permission) do update
set revoked_at = null, expires_at = null;

delete from public.media_deletion_jobs;
create temp table aani_sql_proof_results (
  label text primary key,
  payload jsonb
);
grant insert on aani_sql_proof_results to authenticated;

-- ——— 3) رفض RPC عند غياب الصلاحية (مستخدم عادي) ———
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', true);
do $$
declare v_denied boolean := false;
begin
  begin
    perform public.aani_admin_delete_post('c1000000-0000-4000-8000-000000000001');
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'ASSERT: a non-admin user deleted a post through the admin RPC';
  end if;
  insert into aani_sql_proof_results values ('normal_denied', jsonb_build_object('denied', true));
end
$$;
reset role;

do $$
begin
  if exists (select 1 from public.posts where id = 'c1000000-0000-4000-8000-000000000001') is not true then
    raise exception 'ASSERT: the target post disappeared after a denied call';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_post'
      and target_type = 'post'
      and target_id = 'c1000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'ASSERT: a denied call wrote an audit row';
  end if;
  if exists (select 1 from public.media_deletion_jobs) then
    raise exception 'ASSERT: a denied call queued media deletion jobs';
  end if;
end
$$;

-- ——— 4) نجاح الحذف بصلاحية admin.content.moderate ———
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);
insert into aani_sql_proof_results values
  ('admin_delete', public.aani_admin_delete_post('c1000000-0000-4000-8000-000000000001')),
  ('admin_delete_missing', public.aani_admin_delete_post('c1000000-0000-4000-8000-0000000000ff'));
reset role;

do $$
declare
  v jsonb;
begin
  select payload into v from aani_sql_proof_results where label = 'admin_delete';
  if (v ->> 'ok')::boolean is not true
     or v ->> 'post_id' <> 'c1000000-0000-4000-8000-000000000001' then
    raise exception 'ASSERT: admin delete must succeed with the post id: %', v;
  end if;

  if exists (select 1 from public.posts where id = 'c1000000-0000-4000-8000-000000000001') then
    raise exception 'ASSERT: target post still exists after admin delete';
  end if;
  if not exists (select 1 from public.posts where id = 'c1000000-0000-4000-8000-000000000002') then
    raise exception 'ASSERT: another post was deleted';
  end if;
  if not exists (select 1 from public.posts where id = 'c1000000-0000-4000-8000-000000000003') then
    raise exception 'ASSERT: another post was deleted';
  end if;

  -- التدقيق: صف نجاح كامل بهوية الفاعل والهدف.
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_post'
      and target_type = 'post'
      and target_id = 'c1000000-0000-4000-8000-000000000001'
      and result = 'ok'
      and sensitive = true
      and actor_user_id = 'a0000000-0000-0000-0000-000000000002'
      and ref_type = 'owner_id'
      and ref_id = 'a0000000-0000-0000-0000-000000000005'
      and reason = 'قرار إداري'
  ) then
    raise exception 'ASSERT: delete_post success audit row is missing or wrong';
  end if;

  -- طلب حذف غير موجود: رفض مسجّل في التدقيق.
  select payload into v from aani_sql_proof_results where label = 'admin_delete_missing';
  if (v ->> 'ok')::boolean is not false or v ->> 'error' <> 'post_not_found' then
    raise exception 'ASSERT: missing post must return post_not_found: %', v;
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_post'
      and target_id = 'c1000000-0000-4000-8000-0000000000ff'
      and result = 'error'
      and ref_type = 'result'
      and ref_id = 'not_found'
      and sensitive = true
  ) then
    raise exception 'ASSERT: delete_post error audit row is missing';
  end if;

  -- Trigger تنظيف الوسائط: الصفوف المطلوبة فقط.
  if not exists (
    select 1 from public.media_deletion_jobs
    where media_url = 'https://cdn.example/admin-target.jpg' and status = 'pending'
  ) then
    raise exception 'ASSERT: media_url was not queued by the delete trigger';
  end if;
  if not exists (
    select 1 from public.media_deletion_jobs
    where media_url = 'https://cdn.example/admin-target-2.jpg' and status = 'pending'
  ) then
    raise exception 'ASSERT: media_urls entry was not queued by the delete trigger';
  end if;
  if exists (
    select 1 from public.media_deletion_jobs
    where media_url = 'https://cdn.example/keep.jpg'
  ) then
    raise exception 'ASSERT: a non-deleted post media url was queued';
  end if;
  if exists (
    select 1 from public.media_deletion_jobs
    where media_url not in ('https://cdn.example/admin-target.jpg', 'https://cdn.example/admin-target-2.jpg')
  ) then
    raise exception 'ASSERT: unexpected media deletion jobs were queued';
  end if;
end
$$;

-- ——— 5) اقتراحات المستخدمين: is_verified من profiles.is_verified ———
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', true);
insert into aani_sql_proof_results
select 'suggestions', coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb)
from public.aani_get_user_suggestions(50, 0, 'sql-proof-seed') as s;
reset role;

do $$
declare
  v_rows jsonb;
  v_verified boolean;
  v_unverified boolean;
begin
  select payload into v_rows from aani_sql_proof_results where label = 'suggestions';
  if jsonb_typeof(v_rows) <> 'array' then
    raise exception 'ASSERT: suggestions did not return an array: %', v_rows;
  end if;
  if not exists (
    select 1 from pg_proc
    where oid = to_regprocedure('public.aani_get_user_suggestions(integer, integer, text)')
      and pg_get_function_result(oid) like '%is_verified boolean%'
  ) then
    raise exception 'ASSERT: suggestions return type lacks is_verified';
  end if;
  select (r ->> 'is_verified')::boolean into v_verified
  from jsonb_array_elements(v_rows) as r
  where r ->> 'id' = 'b0000000-0000-4000-8000-000000000001';
  select (r ->> 'is_verified')::boolean into v_unverified
  from jsonb_array_elements(v_rows) as r
  where r ->> 'id' = 'b0000000-0000-4000-8000-000000000002';
  if v_verified is not true then
    raise exception 'ASSERT: verified suggestion must carry is_verified=true (got %)', v_verified;
  end if;
  if v_unverified is not false then
    raise exception 'ASSERT: unverified suggestion must carry is_verified=false (got %)', v_unverified;
  end if;
end
$$;

-- ——— 6) دوال لوحة الإدارة المعدلة تُرجع حقول التوثيق الصحيحة ———
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);
insert into aani_sql_proof_results values
  ('list_posts', public.aani_admin_list_posts('SQLPROOF-LIST', 50, 0)),
  ('audit_page', public.aani_admin_read_audit_page(50, 0, 'all', 'sql-proof-audit')),
  ('appeal_threads', public.aani_admin_list_appeal_threads(null, 50, 0)),
  ('reports', public.aani_admin_list_reports('pending', 50, 0, null)),
  ('message_queue', public.aani_admin_message_review_queue(null, 50, 0)),
  ('problem_reports', public.aani_admin_problem_reports('SQLPROOF', 50, 0)),
  ('user_details_verified', public.aani_admin_user_details('a0000000-0000-0000-0000-000000000005')),
  ('user_details_unverified', public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004')),
  ('permission_accounts', public.aani_admin_search_permission_accounts(null, 50, 0));
reset role;

do $$
declare
  v jsonb;
  v_row jsonb;
  v_author boolean;
  v_admin boolean;
begin
  -- 6.1 قائمة المنشورات: author_is_verified و admin_is_verified.
  select payload into v from aani_sql_proof_results where label = 'list_posts';
  select r into v_row from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'id' = 'c1000000-0000-4000-8000-000000000003';
  if v_row is null then
    raise exception 'ASSERT: verified-author post is missing from list_posts';
  end if;
  if (v_row ->> 'author_is_verified')::boolean is not true then
    raise exception 'ASSERT: list_posts author_is_verified must be true';
  end if;
  if (v_row -> 'recommendation' ->> 'admin_is_verified')::boolean is not true then
    raise exception 'ASSERT: list_posts recommendation.admin_is_verified must be true';
  end if;
  select r into v_row from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'id' = 'c1000000-0000-4000-8000-000000000002';
  if v_row is null then
    raise exception 'ASSERT: unverified-author post is missing from list_posts';
  end if;
  if (v_row ->> 'author_is_verified')::boolean is not false then
    raise exception 'ASSERT: list_posts author_is_verified must be false';
  end if;

  -- 6.2 سجل التدقيق: actor_is_verified و target_is_verified.
  select payload into v from aani_sql_proof_results where label = 'audit_page';
  select r into v_row from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'reason' = 'sql-proof-audit-verified';
  if v_row is null
     or (v_row ->> 'actor_is_verified')::boolean is not true
     or (v_row ->> 'target_is_verified')::boolean is not true then
    raise exception 'ASSERT: audit verified row flags are wrong: %', v_row;
  end if;
  select r into v_row from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'reason' = 'sql-proof-audit-unverified';
  if v_row is null
     or (v_row ->> 'actor_is_verified')::boolean is not false
     or (v_row ->> 'target_is_verified')::boolean is not false then
    raise exception 'ASSERT: audit unverified row flags are wrong: %', v_row;
  end if;

  -- 6.3 خيوط الطعون: is_verified.
  select payload into v from aani_sql_proof_results where label = 'appeal_threads';
  select r into v_row from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'id' = 'e1000000-0000-4000-8000-000000000001';
  if v_row is null or (v_row ->> 'is_verified')::boolean is not true then
    raise exception 'ASSERT: verified appeal row is wrong: %', v_row;
  end if;
  select r into v_row from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'id' = 'e1000000-0000-4000-8000-000000000002';
  if v_row is null or (v_row ->> 'is_verified')::boolean is not false then
    raise exception 'ASSERT: unverified appeal row is wrong: %', v_row;
  end if;

  -- 6.4 قائمة البلاغات الموحّدة: reporter_is_verified و target_is_verified.
  select payload into v from aani_sql_proof_results where label = 'reports';
  select r into v_row from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'id' = 'e0000000-0000-0000-0000-000000000001';
  if v_row is null
     or (v_row ->> 'reporter_is_verified')::boolean is not true
     or (v_row ->> 'target_is_verified')::boolean is not false then
    raise exception 'ASSERT: report verified flags are wrong: %', v_row;
  end if;

  -- 6.5 قائمة بلاغات الرسائل: is_verified داخل reporter و reported.
  select payload into v from aani_sql_proof_results where label = 'message_queue';
  if (v ->> 'enabled')::boolean is not true then
    raise exception 'ASSERT: message review queue must be enabled: %', v;
  end if;
  select r into v_row from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'id' = 'f1000000-0000-4000-8000-000000000001';
  if v_row is null
     or (v_row -> 'reporter' ->> 'is_verified')::boolean is not true
     or (v_row -> 'reported' ->> 'is_verified')::boolean is not false then
    raise exception 'ASSERT: message queue verified flags are wrong: %', v_row;
  end if;

  -- 6.6 بلاغات المشاكل: isVerified داخل reporter.
  select payload into v from aani_sql_proof_results where label = 'problem_reports';
  select r into v_row from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'id' = 'a1000000-0000-4000-8000-000000000001';
  if v_row is null or (v_row -> 'reporter' ->> 'isVerified')::boolean is not true then
    raise exception 'ASSERT: verified problem report reporter is wrong: %', v_row;
  end if;
  select r into v_row from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'id' = 'a1000000-0000-4000-8000-000000000002';
  if v_row is null or (v_row -> 'reporter' ->> 'isVerified')::boolean is not false then
    raise exception 'ASSERT: unverified problem report reporter is wrong: %', v_row;
  end if;

  -- 6.7 تفاصيل المستخدم: verified من profiles.is_verified (true/false لا null).
  select payload into v from aani_sql_proof_results where label = 'user_details_verified';
  if (v ->> 'verified') is distinct from 'true' then
    raise exception 'ASSERT: verified user details must return verified=true, got %', v ->> 'verified';
  end if;
  select payload into v from aani_sql_proof_results where label = 'user_details_unverified';
  if (v ->> 'verified') is distinct from 'false' then
    raise exception 'ASSERT: unverified user details must return verified=false, got %', v ->> 'verified';
  end if;

  -- 6.8 بحث حسابات الأدوار والصلاحيات: is_verified من profiles.is_verified.
  select payload into v from aani_sql_proof_results where label = 'permission_accounts';
  select r into v_row from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'userId' = 'b0000000-0000-4000-8000-000000000001';
  if v_row is null or (v_row ->> 'is_verified') is distinct from 'true' then
    raise exception 'ASSERT: verified permission account must return is_verified=true: %', v_row;
  end if;
  select r into v_row from jsonb_array_elements(v -> 'rows') as r
  where r ->> 'userId' = 'b0000000-0000-4000-8000-000000000002';
  if v_row is null or (v_row ->> 'is_verified') is distinct from 'false' then
    raise exception 'ASSERT: unverified permission account must return is_verified=false: %', v_row;
  end if;
end
$$;

-- ——— 7) الحالة الفعّالة للتعطيل: التعطيل القائم يتقدّم على المنتهي الأحدث ———
-- يثبت أن الدالة المستعادة تُقيّم التعطيل بالوقت وترتيب الأولوية، وأنها ليست
-- قابلة للتنفيذ من العميل (PUBLIC/anon/authenticated).
do $$
declare
  v_state text;
begin
  if has_function_privilege('anon', 'public.aani_admin_effective_suspension_state(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.aani_admin_effective_suspension_state(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: clients must NOT execute aani_admin_effective_suspension_state';
  end if;
  if exists (
    select 1
    from pg_proc as proc,
         lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = to_regprocedure('public.aani_admin_effective_suspension_state(uuid)')
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'
  ) then
    raise exception 'ASSERT: PUBLIC still holds EXECUTE on aani_admin_effective_suspension_state';
  end if;

  -- سجل فعّال أقدم + سجل منتهٍ أحدث: الفعّال هو المعتمد.
  insert into public.aani_admin_suspensions (user_id, admin_id, state, start_at, end_at, reason)
  values
    ('a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000002',
     'active', now() - interval '2 days', null, 'تعطيل فعّال أقدم'),
    ('a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000002',
     'active', now() - interval '1 day', now() - interval '1 hour', 'تعطيل منتهٍ أحدث');

  v_state := public.aani_admin_effective_suspension_state(
    'a0000000-0000-0000-0000-000000000004'
  );
  if v_state <> 'active' then
    raise exception 'ASSERT: an effective suspension must win over a newer expired row, got %', v_state;
  end if;
end
$$;

-- ——— 8) الحذف الإداري للتعليقات والقصص (20280214000000) ———
insert into public.comments (id, post_id, user_id, parent_id, content, image_url)
values
  ('d2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000002',
   'a0000000-0000-0000-0000-000000000005', null, 'SQLPROOF parent comment', null),
  ('d2000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000002',
   'a0000000-0000-0000-0000-000000000005', 'd2000000-0000-4000-8000-000000000001',
   'SQLPROOF reply comment', null)
on conflict (id) do nothing;

insert into public.stories (id, user_id, media_url, media_type, caption, expires_at)
values
  ('c2000000-0000-4000-8000-000000000001', 'a0000000-0000-0000-0000-000000000005',
   'https://cdn.example/story-target.jpg', 'image', 'SQLPROOF story target', now() + interval '1 day'),
  ('c2000000-0000-4000-8000-000000000002', 'a0000000-0000-0000-0000-000000000002',
   'https://cdn.example/story-keep.jpg', 'image', 'SQLPROOF story keep', now() + interval '1 day')
on conflict (id) do nothing;

do $$
declare
  v_proc record;
begin
  for v_proc in
    select proc.oid, proc.proname, proc.prosecdef, proc.prorettype, proc.proconfig
    from pg_proc as proc
    where proc.oid in (
      to_regprocedure('public.aani_admin_delete_comment(uuid)'),
      to_regprocedure('public.aani_admin_delete_story(uuid)')
    )
  loop
    if v_proc.prosecdef is not true
       or v_proc.prorettype <> 'jsonb'::regtype
       or v_proc.proconfig is null
       or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
      raise exception 'ASSERT: % contract is wrong', v_proc.proname;
    end if;
    if has_function_privilege('anon', v_proc.oid, 'EXECUTE') then
      raise exception 'ASSERT: anon must not execute %', v_proc.proname;
    end if;
    if not has_function_privilege('authenticated', v_proc.oid, 'EXECUTE') then
      raise exception 'ASSERT: authenticated must execute %', v_proc.proname;
    end if;
    if exists (
      select 1
      from pg_proc as proc,
           lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
      where proc.oid = v_proc.oid
        and acl.grantee = 0
        and acl.privilege_type = 'EXECUTE'
    ) then
      raise exception 'ASSERT: PUBLIC still holds EXECUTE on %', v_proc.proname;
    end if;
  end loop;
  if not exists (
    select 1 from pg_trigger
    where tgname = 'aani_queue_deleted_media'
      and tgrelid = 'public.stories'::regclass
      and tgenabled = 'O'
  ) then
    raise exception 'ASSERT: media deletion trigger on public.stories is not active';
  end if;
end
$$;

-- مستخدم عادي بلا admin.content.moderate: رفض بلا أثر.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', true);
do $$
declare
  v_comment_denied boolean := false;
  v_story_denied boolean := false;
begin
  begin
    perform public.aani_admin_delete_comment('d2000000-0000-4000-8000-000000000001');
  exception when insufficient_privilege then
    v_comment_denied := true;
  end;
  begin
    perform public.aani_admin_delete_story('c2000000-0000-4000-8000-000000000001');
  exception when insufficient_privilege then
    v_story_denied := true;
  end;
  if not v_comment_denied or not v_story_denied then
    raise exception 'ASSERT: a normal user deleted admin content';
  end if;
end
$$;
reset role;

do $$
begin
  if not exists (select 1 from public.comments where id = 'd2000000-0000-4000-8000-000000000001') then
    raise exception 'ASSERT: comment disappeared after denied admin delete';
  end if;
  if not exists (select 1 from public.stories where id = 'c2000000-0000-4000-8000-000000000001') then
    raise exception 'ASSERT: story disappeared after denied admin delete';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log
    where action in ('delete_comment', 'delete_story')
      and actor_user_id = 'a0000000-0000-0000-0000-000000000004'
  ) then
    raise exception 'ASSERT: a denied admin delete wrote an audit row';
  end if;
end
$$;

-- المشرف المخوّل: حذف التعليق الأب يُبقي الرد (parent_id = null) والمنشور الأب.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);
insert into aani_sql_proof_results values
  ('admin_delete_comment', public.aani_admin_delete_comment('d2000000-0000-4000-8000-000000000001')),
  ('admin_delete_comment_missing', public.aani_admin_delete_comment('d2000000-0000-4000-8000-0000000000ff')),
  ('admin_delete_story', public.aani_admin_delete_story('c2000000-0000-4000-8000-000000000001')),
  ('admin_delete_story_missing', public.aani_admin_delete_story('c2000000-0000-4000-8000-0000000000ff'));
reset role;

do $$
declare
  v jsonb;
begin
  select payload into v from aani_sql_proof_results where label = 'admin_delete_comment';
  if (v ->> 'ok')::boolean is not true or v ->> 'comment_id' <> 'd2000000-0000-4000-8000-000000000001' then
    raise exception 'ASSERT: admin delete comment must succeed: %', v;
  end if;
  select payload into v from aani_sql_proof_results where label = 'admin_delete_comment_missing';
  if (v ->> 'ok')::boolean is not false or v ->> 'error' <> 'comment_not_found' then
    raise exception 'ASSERT: missing comment must return comment_not_found: %', v;
  end if;
  if exists (select 1 from public.comments where id = 'd2000000-0000-4000-8000-000000000001') then
    raise exception 'ASSERT: target comment still exists';
  end if;
  if not exists (
    select 1 from public.comments
    where id = 'd2000000-0000-4000-8000-000000000002' and parent_id is null
  ) then
    raise exception 'ASSERT: deleting a parent comment must keep the reply and clear parent_id';
  end if;
  if not exists (select 1 from public.posts where id = 'c1000000-0000-4000-8000-000000000002') then
    raise exception 'ASSERT: deleting a comment must not delete its post';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_comment' and target_type = 'comment'
      and target_id = 'd2000000-0000-4000-8000-000000000001'
      and result = 'ok' and sensitive = true
      and actor_user_id = 'a0000000-0000-0000-0000-000000000002'
      and ref_type = 'owner_id' and ref_id = 'a0000000-0000-0000-0000-000000000005'
      and reason = 'قرار إداري'
  ) then
    raise exception 'ASSERT: delete_comment success audit row is missing';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_comment' and target_id = 'd2000000-0000-4000-8000-0000000000ff'
      and result = 'error' and ref_type = 'result' and ref_id = 'not_found'
  ) then
    raise exception 'ASSERT: delete_comment not-found audit row is missing';
  end if;

  select payload into v from aani_sql_proof_results where label = 'admin_delete_story';
  if (v ->> 'ok')::boolean is not true or v ->> 'story_id' <> 'c2000000-0000-4000-8000-000000000001' then
    raise exception 'ASSERT: admin delete story must succeed: %', v;
  end if;
  select payload into v from aani_sql_proof_results where label = 'admin_delete_story_missing';
  if (v ->> 'ok')::boolean is not false or v ->> 'error' <> 'story_not_found' then
    raise exception 'ASSERT: missing story must return story_not_found: %', v;
  end if;
  if exists (select 1 from public.stories where id = 'c2000000-0000-4000-8000-000000000001') then
    raise exception 'ASSERT: target story still exists';
  end if;
  if not exists (select 1 from public.stories where id = 'c2000000-0000-4000-8000-000000000002') then
    raise exception 'ASSERT: another story was deleted';
  end if;
  if not exists (
    select 1 from public.media_deletion_jobs
    where media_url = 'https://cdn.example/story-target.jpg' and status = 'pending'
  ) then
    raise exception 'ASSERT: deleted story media was not queued';
  end if;
  if exists (
    select 1 from public.media_deletion_jobs where media_url = 'https://cdn.example/story-keep.jpg'
  ) then
    raise exception 'ASSERT: non-deleted story media was queued';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_story' and target_type = 'story'
      and target_id = 'c2000000-0000-4000-8000-000000000001'
      and result = 'ok' and sensitive = true
      and actor_user_id = 'a0000000-0000-0000-0000-000000000002'
      and ref_type = 'owner_id' and ref_id = 'a0000000-0000-0000-0000-000000000005'
      and reason = 'قرار إداري'
  ) then
    raise exception 'ASSERT: delete_story success audit row is missing';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_story' and target_id = 'c2000000-0000-4000-8000-0000000000ff'
      and result = 'error' and ref_type = 'result' and ref_id = 'not_found'
  ) then
    raise exception 'ASSERT: delete_story not-found audit row is missing';
  end if;
end
$$;

-- حذف رد وحده لا يحذف التعليق الأب.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);
insert into aani_sql_proof_results values
  ('admin_delete_reply', public.aani_admin_delete_comment('d2000000-0000-4000-8000-000000000002'));
reset role;

do $$
declare
  v jsonb;
begin
  select payload into v from aani_sql_proof_results where label = 'admin_delete_reply';
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: admin delete reply must succeed: %', v;
  end if;
  if exists (select 1 from public.comments where id = 'd2000000-0000-4000-8000-000000000002') then
    raise exception 'ASSERT: target reply still exists';
  end if;
  if not exists (select 1 from public.posts where id = 'c1000000-0000-4000-8000-000000000002') then
    raise exception 'ASSERT: deleting a reply must not delete its post';
  end if;
end
$$;

rollback;

\echo 'admin delete + verified identities SQL proof: all assertions passed'
