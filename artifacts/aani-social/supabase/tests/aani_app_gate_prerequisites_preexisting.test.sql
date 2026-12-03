\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- متطلبات بوابة التطبيق (20271216000000) — حالة "الكائنات موجودة مسبقاً".
--
-- يُبنى المخطط المصغّر (بجداولها وأعمدة إضافية وإعداد fillfactor وصلاحيات
-- إضافية لـservice_role) **قبل** تطبيق الترحيل، ثم يُطبَّق الترحيل، ثم هذا
-- الاختبار. يُثبت:
--   1. الترحيل لم يُعِد إنشاء الجداول أو الدوال (المعرّفات نفسها).
--   2. لم يغيّر إعداداتها (العمود الإضافي وfillfactor باقيان) ولا صلاحياتها
--      (منحة service_role الإضافية للجداول والدوال باقية).
--   3. لم يُغيّر صلاحيات العملاء: anon/authenticated لا يصلان إلى الجداول،
--      وauthenticated وحده يستدعي aani_admin_my_suspension، وaani_admin_is_suspended
--      غير قابلة للاستدعاء من العميل.
--   4. السلوك نفسه: الحساب المعطّل true، السليم false، بلا جلسة false.
--   5. إعادة تطبيق الترحيل لا تغيّر أي صلاحية أو إعداد (لقطة قبل/بعد).
-- لا Supabase ولا شبكة ولا بيانات إنتاج.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) الكائنات القائمة لم تُعَد إنشاءً ولم تتغيّر إعداداتها
-- ---------------------------------------------------------------------
do $$
declare
  v_ids record;
begin
  for v_ids in select kind, object_oid from public.aani_test_preexisting_ids order by kind loop
    if v_ids.kind in ('suspensions_table', 'appeals_table') then
      if to_regclass(
        case v_ids.kind
          when 'suspensions_table' then 'public.aani_admin_suspensions'
          else 'public.aani_admin_appeals'
        end
      ) is distinct from v_ids.object_oid then
        raise exception 'ASSERT: % was recreated by the migration', v_ids.kind;
      end if;
    else
      if to_regprocedure(
        case v_ids.kind
          when 'is_suspended_function' then 'public.aani_admin_is_suspended(uuid)'
          else 'public.aani_admin_my_suspension()'
        end
      ) is distinct from v_ids.object_oid then
        raise exception 'ASSERT: % was recreated by the migration', v_ids.kind;
      end if;
    end if;
  end loop;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'aani_admin_suspensions'
      and column_name = 'pre_existing_marker'
  ) then
    raise exception 'ASSERT: the migration recreated aani_admin_suspensions';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'aani_admin_appeals'
      and column_name = 'pre_existing_marker'
  ) then
    raise exception 'ASSERT: the migration recreated aani_admin_appeals';
  end if;

  if not exists (
    select 1 from pg_class
    where oid = 'public.aani_admin_suspensions'::regclass
      and array_to_string(reloptions, ',') like '%fillfactor=70%'
  ) then
    raise exception 'ASSERT: the migration changed the fillfactor option of aani_admin_suspensions';
  end if;
  if not exists (
    select 1 from pg_class
    where oid = 'public.aani_admin_appeals'::regclass
      and array_to_string(reloptions, ',') like '%fillfactor=70%'
  ) then
    raise exception 'ASSERT: the migration changed the fillfactor option of aani_admin_appeals';
  end if;

  -- منحة service_role الإضافية باقية (لم يسحبها الترحيل) — دليل عدم تغيير الصلاحيات.
  if not has_function_privilege('service_role', 'public.aani_admin_my_suspension()', 'EXECUTE') then
    raise exception 'ASSERT: the migration revoked the pre-existing service_role grant';
  end if;
  if not has_table_privilege('service_role', 'public.aani_admin_suspensions', 'SELECT') then
    raise exception 'ASSERT: the migration revoked the pre-existing table grant';
  end if;
  if not has_table_privilege('service_role', 'public.aani_admin_appeals', 'SELECT') then
    raise exception 'ASSERT: the migration revoked the pre-existing table grant';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) صلاحيات العملاء كما هي: الجداول محجوبة، والدالة لـauthenticated
-- ---------------------------------------------------------------------
do $$
begin
  if has_table_privilege('authenticated', 'public.aani_admin_suspensions', 'SELECT')
     or has_table_privilege('anon', 'public.aani_admin_suspensions', 'SELECT') then
    raise exception 'ASSERT: clients must not read the suspension table directly';
  end if;
  if has_table_privilege('authenticated', 'public.aani_admin_appeals', 'SELECT')
     or has_table_privilege('anon', 'public.aani_admin_appeals', 'SELECT') then
    raise exception 'ASSERT: clients must not read the appeal table directly';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_my_suspension()', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute aani_admin_my_suspension';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_my_suspension()', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute aani_admin_my_suspension';
  end if;
  if has_function_privilege('authenticated', 'public.aani_admin_is_suspended(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: the internal suspension check must not be client-callable';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) السلوك: المعطّل true، السليم false، بلا جلسة false
-- ---------------------------------------------------------------------
insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003');

insert into public.profiles (id, username) values
  ('00000000-0000-4000-8000-000000000003', 'admin_name');

insert into public.aani_admin_suspensions (user_id, state, start_at, reason, admin_id)
values ('00000000-0000-4000-8000-000000000001', 'active', now(), 'test', '00000000-0000-4000-8000-000000000003');

select set_config('aani.test_uid', '', false);
do $$
begin
  if public.aani_admin_my_suspension() ->> 'suspended' <> 'false' then
    raise exception 'ASSERT: without a session the gate must read suspended:false';
  end if;
end
$$;

select set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);
do $$
begin
  if public.aani_admin_my_suspension() ->> 'suspended' <> 'true' then
    raise exception 'ASSERT: a suspended account must read suspended:true';
  end if;
  if public.aani_admin_is_suspended('00000000-0000-4000-8000-000000000001') is not true then
    raise exception 'ASSERT: the suspended account must stay blocked server-side';
  end if;
end
$$;

select set_config('aani.test_uid', '00000000-0000-4000-8000-000000000002', false);
do $$
begin
  if public.aani_admin_my_suspension() ->> 'suspended' <> 'false' then
    raise exception 'ASSERT: an ordinary account must read suspended:false';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) إعادة تطبيق الترحيل لا تغيّر صلاحيات أو إعدادات الكائنات القائمة
-- ---------------------------------------------------------------------
create temp table aani_preexisting_snapshot (id integer primary key, snapshot jsonb);

insert into aani_preexisting_snapshot (id, snapshot)
select 1, jsonb_build_object(
  'functions', (select jsonb_agg(jsonb_build_object(
      'name', proc.proname,
      'oid', proc.oid,
      'definer', proc.prosecdef,
      'volatile', proc.provolatile,
      'config', proc.proconfig,
      'acl', (
        select jsonb_agg(jsonb_build_object(
          'grantee', coalesce(role.rolname, case when acl.grantee = 0 then 'PUBLIC' else acl.grantee::text end),
          'privilege', acl.privilege_type
        ) order by coalesce(role.rolname, case when acl.grantee = 0 then 'PUBLIC' else acl.grantee::text end), acl.privilege_type)
        from lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
        left join pg_roles as role on role.oid = acl.grantee
      )
    ) order by proc.proname)
    from pg_proc as proc
    where proc.oid in (
      'public.aani_admin_is_suspended(uuid)'::regprocedure,
      'public.aani_admin_my_suspension()'::regprocedure
    )),
  'tables', (select jsonb_agg(jsonb_build_object(
      'oid', class.oid,
      'rls', class.relrowsecurity,
      'options', class.reloptions,
      'acl', class.relacl
    ) order by class.oid)
    from pg_class as class
    where class.oid in (
      'public.aani_admin_suspensions'::regclass,
      'public.aani_admin_appeals'::regclass
    ))
);

\ir ../migrations/20271216000000_aani_app_gate_prerequisites.sql

insert into aani_preexisting_snapshot (id, snapshot)
select 2, jsonb_build_object(
  'functions', (select jsonb_agg(jsonb_build_object(
      'name', proc.proname,
      'oid', proc.oid,
      'definer', proc.prosecdef,
      'volatile', proc.provolatile,
      'config', proc.proconfig,
      'acl', (
        select jsonb_agg(jsonb_build_object(
          'grantee', coalesce(role.rolname, case when acl.grantee = 0 then 'PUBLIC' else acl.grantee::text end),
          'privilege', acl.privilege_type
        ) order by coalesce(role.rolname, case when acl.grantee = 0 then 'PUBLIC' else acl.grantee::text end), acl.privilege_type)
        from lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
        left join pg_roles as role on role.oid = acl.grantee
      )
    ) order by proc.proname)
    from pg_proc as proc
    where proc.oid in (
      'public.aani_admin_is_suspended(uuid)'::regprocedure,
      'public.aani_admin_my_suspension()'::regprocedure
    )),
  'tables', (select jsonb_agg(jsonb_build_object(
      'oid', class.oid,
      'rls', class.relrowsecurity,
      'options', class.reloptions,
      'acl', class.relacl
    ) order by class.oid)
    from pg_class as class
    where class.oid in (
      'public.aani_admin_suspensions'::regclass,
      'public.aani_admin_appeals'::regclass
    ))
);

do $$
begin
  if (select snapshot from aani_preexisting_snapshot where id = 1)
     is distinct from (select snapshot from aani_preexisting_snapshot where id = 2) then
    raise exception 'ASSERT: re-applying the migration changed a pre-existing object (oid, ACL or setting)';
  end if;
end
$$;

\echo 'app gate prerequisites on a pre-existing database: all assertions passed'
