\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- متطلبات بوابة التطبيق (20271216000000) — PostgreSQL فقط.
--
-- يثبت السبب الجذري لاختفاء المنشورات والصور والفيديوهات معاً: بوابة
-- App.tsx تقرأ aani_admin_my_suspension()، فإذا غابت أو تعذّر التحقق عُرضت
-- شاشة تعذّر تحقق بدل Shell. هذا الاختبار يُثبت أن متطلباتها الدنيا تعمل:
--   * الجدولان موجودان بـRLS ولا يقرأهما العميل مباشرة.
--   * aani_admin_my_suspension() تُرجع jsonb (definer/stable/search_path)
--     وتُمنح لـauthenticated فقط.
--   * بلا جلسة ⇒ suspended:false.
--   * الحساب السليم ⇒ suspended:false (يستطيع الوصول إلى التطبيق).
--   * الحساب المعطّل ⇒ suspended:true (يبقى محجوباً)، بلا كشف بياناته لغيره.
--   * التعطيل المنتهي ⇒ suspended:false.
--   * طعن معلّق ⇒ canAppeal:false.
--   * الجداول غير مقروءة من العميل: الصلاحيات النهائية تبقى داخل الدوال.
--
-- CI يبني المخطط المصغّر ثم يطبّق الترحيل مرتين قبل هذا الملف (إعادة التطبيق).
-- لا Supabase ولا شبكة ولا بيانات إنتاج.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) البنية: الجدولان بالعقد والـRLS وسحب صلاحيات العملاء
-- ---------------------------------------------------------------------
do $$
declare
  v_table text;
  v_class oid;
begin
  foreach v_table in array array['public.aani_admin_suspensions', 'public.aani_admin_appeals'] loop
    v_class := to_regclass(v_table);
    if v_class is null then
      raise exception 'ASSERT: % is missing', v_table;
    end if;
    if not (select relrowsecurity from pg_class where oid = v_class) then
      raise exception 'ASSERT: RLS must be enabled on %', v_table;
    end if;
    if has_table_privilege('authenticated', v_table, 'SELECT, INSERT, UPDATE, DELETE')
       or has_table_privilege('anon', v_table, 'SELECT, INSERT, UPDATE, DELETE') then
      raise exception 'ASSERT: clients must not access % directly', v_table;
    end if;
  end loop;
end
$$;

-- ---------------------------------------------------------------------
-- 2) العقد والصلاحيات للدالتين
-- ---------------------------------------------------------------------
do $$
declare
  v_proc record;
begin
  if to_regprocedure('public.aani_admin_is_suspended(uuid)') is null then
    raise exception 'ASSERT: aani_admin_is_suspended(uuid) is missing';
  end if;
  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = 'public.aani_admin_is_suspended(uuid)'::regprocedure;
  if v_proc.prosecdef is not true or v_proc.provolatile <> 's'
     or v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: aani_admin_is_suspended must be definer, stable and boolean';
  end if;
  if has_function_privilege('authenticated', 'public.aani_admin_is_suspended(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: the internal suspension check must not be client-callable';
  end if;

  if to_regprocedure('public.aani_admin_my_suspension()') is null then
    raise exception 'ASSERT: aani_admin_my_suspension() is missing';
  end if;
  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = 'public.aani_admin_my_suspension()'::regprocedure;
  if v_proc.prosecdef is not true or v_proc.provolatile <> 's'
     or v_proc.prorettype <> 'jsonb'::regtype then
    raise exception 'ASSERT: aani_admin_my_suspension must be definer, stable and jsonb';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: aani_admin_my_suspension must pin search_path to an empty value';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_my_suspension()', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute aani_admin_my_suspension';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_my_suspension()', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute aani_admin_my_suspension';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) بلا جلسة: suspended:false (بوابة الجلسة وحدها)
-- ---------------------------------------------------------------------
select set_config('aani.test_uid', '', false);

do $$
declare
  v_state jsonb := public.aani_admin_my_suspension();
begin
  if v_state ->> 'suspended' <> 'false' then
    raise exception 'ASSERT: without a session the gate must read suspended:false, got %', v_state;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) الحساب السليم: suspended:false (يستطيع الوصول إلى التطبيق)
-- ---------------------------------------------------------------------
insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003');

insert into public.profiles (id, username) values
  ('00000000-0000-4000-8000-000000000003', 'admin_name');

select set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);

do $$
declare
  v_state jsonb := public.aani_admin_my_suspension();
begin
  if v_state ->> 'suspended' <> 'false' then
    raise exception 'ASSERT: an ordinary account must read suspended:false, got %', v_state;
  end if;
  if public.aani_admin_is_suspended('00000000-0000-4000-8000-000000000001') is not false then
    raise exception 'ASSERT: an ordinary account must not be suspended';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) الحساب المعطّل: suspended:true (يبقى محجوباً) بلا كشف بياناته لغيره
-- ---------------------------------------------------------------------
insert into public.aani_admin_suspensions (user_id, state, start_at, reason, admin_id)
values ('00000000-0000-4000-8000-000000000001', 'active', now(), 'test', '00000000-0000-4000-8000-000000000003');

do $$
declare
  v_state jsonb := public.aani_admin_my_suspension();
begin
  if v_state ->> 'suspended' <> 'true' then
    raise exception 'ASSERT: a suspended account must read suspended:true, got %', v_state;
  end if;
  if v_state -> 'suspension' ->> 'effective_state' <> 'active' then
    raise exception 'ASSERT: the effective state must be active, got %', v_state -> 'suspension';
  end if;
  if v_state -> 'suspension' ->> 'admin_username' is distinct from 'admin_name' then
    raise exception 'ASSERT: only the admin username may be shown, got %', v_state -> 'suspension';
  end if;
  if public.aani_admin_is_suspended('00000000-0000-4000-8000-000000000001') is not true then
    raise exception 'ASSERT: the suspended account must stay blocked server-side';
  end if;
end
$$;

-- حساب آخر سليم لا يتأثر بتعطيل غيره.
select set_config('aani.test_uid', '00000000-0000-4000-8000-000000000002', false);

do $$
begin
  if public.aani_admin_my_suspension() ->> 'suspended' <> 'false' then
    raise exception 'ASSERT: another suspended account must not affect the session user';
  end if;
end
$$;

-- طعن معلّق: canAppeal:false مع بقاء التعطيل.
insert into public.aani_admin_appeals (suspension_id, user_id, status, reason)
select id, user_id, 'under_review', 'test appeal'
from public.aani_admin_suspensions
where user_id = '00000000-0000-4000-8000-000000000001';

select set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);

do $$
declare
  v_state jsonb := public.aani_admin_my_suspension();
begin
  if v_state ->> 'suspended' <> 'true' then
    raise exception 'ASSERT: a pending appeal must not lift the suspension';
  end if;
  if v_state ->> 'canAppeal' <> 'false' then
    raise exception 'ASSERT: a pending appeal must not be appealable again';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) تعطيل منتهٍ: suspended:false
-- ---------------------------------------------------------------------
update public.aani_admin_suspensions
   set end_at = now() - interval '1 minute'
 where user_id = '00000000-0000-4000-8000-000000000001';

do $$
begin
  if public.aani_admin_my_suspension() ->> 'suspended' <> 'false' then
    raise exception 'ASSERT: an ended suspension must read suspended:false';
  end if;
  if public.aani_admin_is_suspended('00000000-0000-4000-8000-000000000001') is not false then
    raise exception 'ASSERT: an ended suspension must not stay blocked';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 7) إعادة تطبيق الترحيل لا تغيّر صلاحيات أو إعدادات الكائنات القائمة:
--    لقطة (المعرّفات + ACL + RLS + الإعدادات) قبل إعادة التطبيق وبعده.
-- ---------------------------------------------------------------------
create temp table aani_gate_snapshot (id integer primary key, snapshot jsonb);

insert into aani_gate_snapshot (id, snapshot)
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

insert into aani_gate_snapshot (id, snapshot)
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
  if (select snapshot from aani_gate_snapshot where id = 1)
     is distinct from (select snapshot from aani_gate_snapshot where id = 2) then
    raise exception 'ASSERT: re-applying the migration changed a pre-existing object (oid, ACL or setting)';
  end if;
end
$$;

\echo 'app gate prerequisites: all assertions passed'
