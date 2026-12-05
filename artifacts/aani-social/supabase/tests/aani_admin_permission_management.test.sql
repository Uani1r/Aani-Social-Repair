-- اختبار إدارة الصلاحيات الفردية (20280102000000).
--
-- يُشغَّل على بيئة harness/aani_admin_permission_management_schema.sql بعد تطبيق
-- 20271201000000 + 20271201000001 + 20280102000000. لا يلمس أي مشروع Supabase
-- حقيقي، ولا يستخدم بيانات حقيقية.
--
-- يثبت:
--   * البحث يغطي كل الحسابات المسجّلة لا الحسابات الإدارية وحدها.
--   * المنح صار فعلاً: صف واحد في aani_admin_permissions وصلاحية فعلية للهدف.
--   * الصلاحيات مستقلة: منح/سحب واحدة لا يمسّ الأخرى.
--   * لا تُمنح المالية ولا الرسمية ولا إدارة الأدوار من اللوحة.
--   * لا منح الذات، ولا منح لحساب محمي، ولا منح بلا الصلاحية (لا تصعيد).
--   * حساب غير مصرّح له لا يعدّل الصلاحيات (رفض خادمي 42501).
--   * كل تغيير يُكتب في سجل التدقيق (فاعل، هدف، صلاحية، نتيجة).
--   * النطاقان المالي والرسمي لا يقبلان صف تفويض حتى لو كُتب يدوياً.
--   * فحص النظام يعلن التفويض مفعّلاً الآن (لا حالة معطّلة كاذبة).

\set ON_ERROR_STOP on

\set fin 'a0000000-0000-0000-0000-000000000001'
\set adm 'a0000000-0000-0000-0000-000000000002'
\set off 'a0000000-0000-0000-0000-000000000003'
\set usr 'a0000000-0000-0000-0000-000000000004'
\set usr2 'a0000000-0000-0000-0000-000000000005'
\set usr3 'a0000000-0000-0000-0000-000000000006'

-- 1) منح التنفيذ: authenticated وحده، والدوال الداخلية مسحوبة من كل الأدوار.
do $$
begin
  if not has_function_privilege('authenticated', 'public.aani_admin_grant_permission(uuid,text,text,timestamptz)', 'execute') then
    raise exception 'ASSERT: authenticated must grant permissions';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_revoke_permission(uuid,text,text)', 'execute') then
    raise exception 'ASSERT: authenticated must revoke permissions';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_search_permission_accounts(text,integer,integer)', 'execute') then
    raise exception 'ASSERT: authenticated must search registered accounts';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_grant_permission(uuid,text,text,timestamptz)', 'execute')
     or has_function_privilege('anon', 'public.aani_admin_revoke_permission(uuid,text,text)', 'execute')
     or has_function_privilege('anon', 'public.aani_admin_search_permission_accounts(text,integer,integer)', 'execute') then
    raise exception 'ASSERT: anon must NOT execute the permission RPCs';
  end if;
  -- الدوال الداخلية لا تُستدعى من أي دور عميل.
  if has_function_privilege('authenticated', 'public._aani_admin_effective_permissions(uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public._aani_admin_override_state(uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public._aani_admin_delegable_permissions()', 'execute') then
    raise exception 'ASSERT: the internal helpers must not be callable by a client role';
  end if;
  -- سجل التدقيق لا يُكتب من العميل.
  if has_table_privilege('authenticated', 'public.aani_admin_audit_log', 'insert')
     or has_table_privilege('authenticated', 'public.aani_admin_permissions', 'insert') then
    raise exception 'ASSERT: the client must not write the audit log or the delegated rows';
  end if;
end
$$;

-- 2) المنح الفعلي: صلاحية واحدة لحساب عادي (لا نطاق إداري) → تُصبح فعّالة.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000004', 'admin.audit.read', 'حاجة إلى مراجعة السجل', null);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: granting one permission must succeed, got %', v;
  end if;
  if (v ->> 'granted')::boolean is not true then
    raise exception 'ASSERT: the grant result must say granted';
  end if;
  if (v ->> 'permission') is distinct from 'admin.audit.read' then
    raise exception 'ASSERT: the granted permission must be echoed';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
declare
  v_state text;
  v_perms text[];
begin
  v_state := public._aani_admin_override_state(
    'a0000000-0000-0000-0000-000000000004', 'admin.audit.read');
  if v_state is distinct from 'granted' then
    raise exception 'ASSERT: the grant row must be active, got %', v_state;
  end if;
  v_perms := public._aani_admin_effective_permissions(
    'a0000000-0000-0000-0000-000000000004', 'none');
  if v_perms is distinct from array['admin.audit.read'] then
    raise exception 'ASSERT: the normal account must have exactly the granted permission, got %', v_perms;
  end if;
end
$$;

-- 3) الحساب العادي: الصلاحية الممنوحة فعّالة خادمياً، ودخول اللوحة لأجلها.
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
declare
  v jsonb;
begin
  if not public.aani_admin_has_permission('admin.audit.read') then
    raise exception 'ASSERT: the granted permission must be effective on the server';
  end if;
  if public.aani_admin_has_permission('admin.users.manage') then
    raise exception 'ASSERT: a normal account must not gain un-granted permissions';
  end if;
  if public.aani_admin_has_permission('financial.balance.read') then
    raise exception 'ASSERT: a normal account must never reach the treasury';
  end if;
  v := public.aani_admin_actor();
  if (v ->> 'capability') is distinct from 'none' then
    raise exception 'ASSERT: delegation must not change the capability, got %', v ->> 'capability';
  end if;
  if jsonb_array_length(v -> 'permissions') <> 1 then
    raise exception 'ASSERT: the actor must carry exactly one effective permission, got %', v -> 'permissions';
  end if;
  if (v ->> 'panelAccess')::boolean is not true then
    raise exception 'ASSERT: a granted account must be able to use the permission';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 4) الاستقلال: منح ثانية من قسم آخر، ثم سحب الأولى → الثانية تبقى وحدها.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000004', 'admin.reports.review', 'مراجعة البلاغات', null);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: the second grant must succeed, got %', v;
  end if;

  v := public.aani_admin_revoke_permission(
    'a0000000-0000-0000-0000-000000000004', 'admin.audit.read', 'انتهت الحاجة');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: revoking one permission must succeed, got %', v;
  end if;
  if (v ->> 'granted')::boolean is not false then
    raise exception 'ASSERT: the revoke result must say not granted';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
declare
  v_perms text[];
  v_rows integer;
begin
  v_perms := public._aani_admin_effective_permissions(
    'a0000000-0000-0000-0000-000000000004', 'none');
  if v_perms is distinct from array['admin.reports.review'] then
    raise exception 'ASSERT: only the untouched permission must remain, got %', v_perms;
  end if;
  -- الصف المسحوب يبقى سجلاً (revoked_at) ولا يُحذف، فالتدقيق قابل للمراجعة.
  select count(*) into v_rows
  from public.aani_admin_permissions
  where user_id = 'a0000000-0000-0000-0000-000000000004';
  if v_rows <> 2 then
    raise exception 'ASSERT: both permission rows must be kept, got %', v_rows;
  end if;
end
$$;

set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
begin
  if public.aani_admin_has_permission('admin.audit.read') then
    raise exception 'ASSERT: the revoked permission must stop being effective';
  end if;
  if not public.aani_admin_has_permission('admin.reports.review') then
    raise exception 'ASSERT: the other permission must stay effective';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 5) المالية والرسمية وإدارة الأدوار: لا تُمنح من اللوحة أبداً.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000004', 'financial.balance.read', 'محاولة مالية', null);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: financial permissions must never be granted';
  end if;
  if coalesce(v ->> 'error', '') = '' then
    raise exception 'ASSERT: the financial refusal must state a reason';
  end if;

  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000004', 'core.official.posts.create', 'محاولة رسمية', null);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: official publishing must never be granted';
  end if;

  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000004', 'admin.roles.delegate', 'محاولة إدارة أدوار', null);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: role delegation must never be granted';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
begin
  if exists (
    select 1 from public.aani_admin_permissions
    where permission in ('financial.balance.read', 'core.official.posts.create', 'admin.roles.delegate')
  ) then
    raise exception 'ASSERT: no refused permission may leave a row';
  end if;
end
$$;

-- 6) الحسابات الثلاثة المعتمدة محمية: لا منح لها ولا إليها (ولا منح ذات).
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm', false);
do $$
declare
  v jsonb;
begin
  -- منح للذات (الحساب الإداري نفسه) → مرفوض.
  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000002', 'admin.audit.read', 'منح الذات', null);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: an admin must not grant a permission to themselves';
  end if;

  -- منح إلى الحساب المالي → مرفوض (محمي).
  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000001', 'admin.audit.read', 'منح للمالي', null);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: the protected financial account must be refused';
  end if;

  -- منح إلى الحساب الرسمي → مرفوض (محمي).
  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000003', 'admin.audit.read', 'منح للرسمي', null);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: the protected official account must be refused';
  end if;

  -- سحب من الحساب الإداري نفسه → مرفوض.
  v := public.aani_admin_revoke_permission(
    'a0000000-0000-0000-0000-000000000002', 'admin.audit.read', 'سحب ذاتي');
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: an admin must not revoke a permission from themselves';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
begin
  if exists (
    select 1 from public.aani_admin_permissions
    where user_id in (
      'a0000000-0000-0000-0000-000000000001',
      'a0000000-0000-0000-0000-000000000002',
      'a0000000-0000-0000-0000-000000000003')
  ) then
    raise exception 'ASSERT: the protected accounts must stay untouched';
  end if;
end
$$;

-- 7) حساب بلا صلاحية لا يعدّل الصلاحيات: رفض خادمي صريح (42501).
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
do $$
begin
  begin
    perform public.aani_admin_grant_permission(
      'a0000000-0000-0000-0000-000000000005', 'admin.content.moderate', 'محاولة مالي', null);
    raise exception 'ASSERT: the financial account must not grant permissions';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_revoke_permission(
      'a0000000-0000-0000-0000-000000000004', 'admin.reports.review', 'محاولة مالي');
    raise exception 'ASSERT: the financial account must not revoke permissions';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_search_permission_accounts(null, 20, 0);
    raise exception 'ASSERT: the financial account must not list permission accounts';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
begin
  -- الحساب العادي الممنوح صلاحية لا يصبح مفوّضاً.
  begin
    perform public.aani_admin_grant_permission(
      'a0000000-0000-0000-0000-000000000006', 'admin.users.manage', 'محاولة عادي', null);
    raise exception 'ASSERT: a delegated account must not become a delegator';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
begin
  if exists (
    select 1 from public.aani_admin_permissions
    where user_id in (
      'a0000000-0000-0000-0000-000000000005',
      'a0000000-0000-0000-0000-000000000006')
  ) then
    raise exception 'ASSERT: a refused actor must not create a row';
  end if;
end
$$;

-- 8) السحب لا يُنشئ صفاً بلا أثر: سحب صلاحية غير ممنوحة → رفض مع سبب.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_revoke_permission(
    'a0000000-0000-0000-0000-000000000005', 'admin.users.manage', 'لا منحة');
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: revoking a permission that is not granted must be refused';
  end if;
  if coalesce(v ->> 'error', '') = '' then
    raise exception 'ASSERT: the refusal must state why';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
begin
  if exists (
    select 1 from public.aani_admin_permissions
    where user_id = 'a0000000-0000-0000-0000-000000000005'
  ) then
    raise exception 'ASSERT: a refused revoke must not write a row';
  end if;
end
$$;

-- 9) المنح بمدة منتهية غير فعّال، ولا يُسحب عندئذ.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000005', 'admin.system.diagnostics',
    'مدة منتهية', now() - interval '1 hour');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: the expiring grant must be recorded, got %', v;
  end if;

  v := public.aani_admin_revoke_permission(
    'a0000000-0000-0000-0000-000000000005', 'admin.system.diagnostics', 'منتهية');
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: an expired grant must not be reported as effective';
  end if;

  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000005', 'admin.system.diagnostics',
    'بلا انتهاء', null);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: re-granting without an end must succeed, got %', v;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

set role authenticated;
select set_config('request.jwt.claim.sub', :'usr2', false);
do $$
begin
  if not public.aani_admin_has_permission('admin.system.diagnostics') then
    raise exception 'ASSERT: the re-granted permission must be effective';
  end if;
  if public.aani_admin_has_permission('admin.audit.read') then
    raise exception 'ASSERT: the expiring grant must not stay effective';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 10) البحث يغطي كل الحسابات المسجّلة (لا الإدارية وحدها) مع النطاق والصلاحيات.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm', false);
do $$
declare
  v jsonb;
  v_row jsonb;
  v_total integer;
  v_normal jsonb;
  v_third jsonb;
  v_protected integer := 0;
begin
  v := public.aani_admin_search_permission_accounts(null, 20, 0);
  v_total := (v ->> 'total')::int;
  if v_total <> 6 then
    raise exception 'ASSERT: every registered account must be listed, got %', v_total;
  end if;

  for v_row in select * from jsonb_array_elements(v -> 'rows') loop
    if (v_row ->> 'protected')::boolean then
      v_protected := v_protected + 1;
    end if;
    if v_row ->> 'userId' = 'a0000000-0000-0000-0000-000000000004' then
      v_normal := v_row;
    elsif v_row ->> 'userId' = 'a0000000-0000-0000-0000-000000000006' then
      v_third := v_row;
    end if;
    if coalesce(v_row ->> 'username', '') = '' and coalesce(v_row ->> 'fullName', '') = '' then
      raise exception 'ASSERT: a result row must show the profile, the name and the username';
    end if;
  end loop;

  if v_protected <> 3 then
    raise exception 'ASSERT: the three approved accounts must be flagged as protected, got %', v_protected;
  end if;
  if v_normal is null or v_third is null then
    raise exception 'ASSERT: the normal accounts must appear in the list';
  end if;
  if (v_normal ->> 'capability') is distinct from 'none' then
    raise exception 'ASSERT: a normal account keeps the none capability, got %', v_normal ->> 'capability';
  end if;
  if not (v_normal -> 'permissions') @> '["admin.reports.review"]'::jsonb then
    raise exception 'ASSERT: the granted permission must be shown in the list';
  end if;
  if jsonb_array_length(v_normal -> 'permissions') <> 1 then
    raise exception 'ASSERT: only the effective permissions must be listed, got %', v_normal -> 'permissions';
  end if;

  -- بحث باسم المستخدم + بالاسم الكامل + بالبريد.
  v := public.aani_admin_search_permission_accounts('normal_user', 20, 0);
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: searching by username must find exactly one account';
  end if;
  v := public.aani_admin_search_permission_accounts('مستخدم ثان', 20, 0);
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: searching by full name must find the account';
  end if;
  v := public.aani_admin_search_permission_accounts('third@example.com', 20, 0);
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: searching by email must find the account';
  end if;
  if (v -> 'rows' -> 0 ->> 'userId') is distinct from 'a0000000-0000-0000-0000-000000000006' then
    raise exception 'ASSERT: the email search must return that account';
  end if;

  -- لا حسابات إدارية فقط: البحث الفارغ يعيد الحسابات العادية أيضاً.
  if jsonb_array_length(v -> 'rows') = 0 then
    raise exception 'ASSERT: the search must return rows';
  end if;

  -- الصفحة والإزاحة: total حقيقي مع صفر صفوف للإزاحة البعيدة.
  v := public.aani_admin_search_permission_accounts(null, 20, 100);
  if (v ->> 'total')::int <> 6 or jsonb_array_length(v -> 'rows') <> 0 then
    raise exception 'ASSERT: an offset beyond the end must keep the real total with no rows';
  end if;
  v := public.aani_admin_search_permission_accounts(null, 500, 0);
  if (v ->> 'limit')::int <> 50 then
    raise exception 'ASSERT: the limit must be clamped to 50, got %', v ->> 'limit';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 10b) الحسابات المعتمدة الثلاثة: الصلاحيات الفعلية نفسها لا الافتراضية وحدها.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm', false);
do $$
declare
  v jsonb;
  v_row jsonb;
begin
  v := public.aani_admin_list_admin_accounts();
  if jsonb_typeof(v) is distinct from 'array' or jsonb_array_length(v) <> 3 then
    raise exception 'ASSERT: the three approved accounts must be listed, got %', v;
  end if;
  for v_row in select * from jsonb_array_elements(v) loop
    if (v_row ->> 'capability') = 'admin'
       and jsonb_array_length(v_row -> 'permissions') <> 10 then
      raise exception 'ASSERT: the admin account must keep its ten effective permissions, got %',
        v_row -> 'permissions';
    end if;
    if (v_row ->> 'capability') = 'financial'
       and jsonb_array_length(v_row -> 'permissions') <> 5 then
      raise exception 'ASSERT: the financial account must stay treasury-only, got %',
        v_row -> 'permissions';
    end if;
    if (v_row ->> 'capability') = 'official'
       and jsonb_array_length(v_row -> 'permissions') <> 3 then
      raise exception 'ASSERT: the official account must stay publishing-only, got %',
        v_row -> 'permissions';
    end if;
  end loop;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 11) الفصل محفوظ: صف تفويض مكتوب يدوياً لا يوسّع المالي ولا الرسمي.
insert into public.aani_admin_permissions (user_id, permission, reason)
values
  ('a0000000-0000-0000-0000-000000000001', 'admin.audit.read', 'صف يدوي غير مسموح'),
  ('a0000000-0000-0000-0000-000000000003', 'admin.users.manage', 'صف يدوي غير مسموح');

do $$
declare
  v_fin text[] := public._aani_admin_effective_permissions(
    'a0000000-0000-0000-0000-000000000001', 'financial');
  v_off text[] := public._aani_admin_effective_permissions(
    'a0000000-0000-0000-0000-000000000003', 'official');
begin
  if v_fin <> array[
    'financial.balance.read',
    'financial.payments.read',
    'financial.records.read',
    'financial.transfers.write',
    'financial.withdrawals.manage'] then
    raise exception 'ASSERT: the financial account stays treasury-only, got %', v_fin;
  end if;
  if v_off <> array[
    'core.official.announcements.create',
    'core.official.notifications.send',
    'core.official.posts.create'] then
    raise exception 'ASSERT: the official account stays publishing-only, got %', v_off;
  end if;
end
$$;

set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
do $$
begin
  if public.aani_admin_has_permission('admin.audit.read') then
    raise exception 'ASSERT: a raw row must not grant admin permissions to the financial account';
  end if;
  if public.aani_admin_has_permission('admin.users.manage') then
    raise exception 'ASSERT: the financial account must stay out of community management';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

set role authenticated;
select set_config('request.jwt.claim.sub', :'off', false);
do $$
begin
  if public.aani_admin_has_permission('admin.users.manage') then
    raise exception 'ASSERT: a raw row must not grant admin permissions to the official account';
  end if;
  if public.aani_admin_is_admin() then
    raise exception 'ASSERT: the official account must stay out of the admin panel';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 12) فحص النظام: التفويض مفعّل الآن، والباقي كما هو (لا نجاح وهمي).
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_system_health();
  if (v ->> 'delegationEnabled')::boolean is not true then
    raise exception 'ASSERT: the health check must report delegation as enabled';
  end if;
  if (v ->> 'messageReviewEnabled')::boolean then
    raise exception 'ASSERT: message review must stay reported as disabled';
  end if;
  if (v ->> 'finalDeleteEnabled')::boolean then
    raise exception 'ASSERT: final deletion must stay reported as disabled';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 13) سجل التدقيق: كل منح/سحب والتغيير المرفوض مكتوب بالفاعل والهدف والصلاحية.
do $$
declare
  v_ok integer;
  v_refused integer;
begin
  select count(*) into v_ok
  from public.aani_admin_audit_log
  where action in ('grant_permission', 'revoke_permission')
    and result = 'ok'
    and actor_user_id = 'a0000000-0000-0000-0000-000000000002'
    and ref_type = 'permission'
    and ref_id in ('admin.audit.read', 'admin.reports.review', 'admin.system.diagnostics');
  if v_ok < 4 then
    raise exception 'ASSERT: every applied change must be audited, got %', v_ok;
  end if;

  select count(*) into v_refused
  from public.aani_admin_audit_log
  where action in ('grant_permission', 'revoke_permission')
    and result = 'error'
    and sensitive is true;
  if v_refused < 3 then
    raise exception 'ASSERT: every refused change must be audited, got %', v_refused;
  end if;

  -- كل سطر ناجح يحمل الهدف الحقيقي والصلاحية والسبب، لا صفاً بلا هدف.
  if exists (
    select 1 from public.aani_admin_audit_log
    where action in ('grant_permission', 'revoke_permission')
      and result = 'ok'
      and (
        target_type is distinct from 'user'
        or target_id is null
        or coalesce(ref_id, '') = ''
      )
  ) then
    raise exception 'ASSERT: every applied change must record the actor, the target and the permission';
  end if;
end
$$;
