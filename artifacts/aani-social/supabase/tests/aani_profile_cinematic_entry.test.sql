-- اختبار Profile Cinematic Entry (20280125000000).
-- يُشغَّل بعد: بيئة الاختبار + RBAC + أفعال اللوحة + إدارة الصلاحيات + الترحيل.
-- لا Supabase حقيقي.

\set ON_ERROR_STOP on

\set fin 'a0000000-0000-0000-0000-000000000001'
\set adm 'a0000000-0000-0000-0000-000000000002'
\set off 'a0000000-0000-0000-0000-000000000003'
\set usr 'a0000000-0000-0000-0000-000000000004'
\set usr2 'a0000000-0000-0000-0000-000000000005'
\set noprof 'a0000000-0000-0000-0000-000000000006'

-- 1) لا يُمنح الأنيميشن افتراضياً لأي حساب (ولا حتى للحساب الإداري).
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', true);
  set role authenticated;
  if public.aani_profile_cinematic_entry_eligible('a0000000-0000-0000-0000-000000000002') then
    raise exception 'FAIL: admin must not be eligible by default';
  end if;
  if public.aani_profile_cinematic_entry_eligible('a0000000-0000-0000-0000-000000000004') then
    raise exception 'FAIL: normal account must not be eligible by default';
  end if;
  reset role;

  -- جلسة غير موثقة: false دائماً.
  perform set_config('request.jwt.claims', '{}', true);
  set role authenticated;
  if public.aani_profile_cinematic_entry_eligible('a0000000-0000-0000-0000-000000000004') then
    raise exception 'FAIL: anonymous session must get false';
  end if;
  reset role;
  raise notice 'PASS: no default entitlement, anonymous gets false';
end $$;

-- 2) الاستعلام يعيد Boolean فقط (جلسة بلا هوية: claims فارغة).
do $$
declare v_type text;
begin
  perform set_config('request.jwt.claims', '{}', true);
  select pg_typeof(public.aani_profile_cinematic_entry_eligible('a0000000-0000-0000-0000-000000000004'))::text into v_type;
  if v_type <> 'boolean' then
    raise exception 'FAIL: eligibility must return boolean, got %', v_type;
  end if;
  select pg_typeof(public.aani_admin_profile_cinematic_entry_state('a0000000-0000-0000-0000-000000000004'))::text into v_type;
  if v_type <> 'boolean' then
    raise exception 'FAIL: admin state must return boolean, got %', v_type;
  end if;
  raise notice 'PASS: eligibility and admin state return boolean only';
end $$;

-- 3) المنح: حساب عادي بلا admin.roles.delegate يُرفض، والمنح الذاتي يُرفض.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', false);
set role authenticated;
do $$
declare v jsonb;
begin
  v := public.aani_admin_grant_profile_cinematic_entry('a0000000-0000-0000-0000-000000000005', 'test');
  if (v ->> 'ok')::boolean is not false then
    raise exception 'FAIL: normal account must not grant: %', v;
  end if;
end
$$;
reset role;

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
declare v jsonb;
begin
  -- منح ذاتي مرفوض.
  v := public.aani_admin_grant_profile_cinematic_entry('a0000000-0000-0000-0000-000000000002', 'self');
  if (v ->> 'ok')::boolean is not false then
    raise exception 'FAIL: self grant must be refused: %', v;
  end if;
  -- منح لحساب مسجّل بلا صف profiles ينجح (الاستحقاق للحساب لا للملف).
  v := public.aani_admin_grant_profile_cinematic_entry('a0000000-0000-0000-0000-000000000006', 'no profile');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'FAIL: registered account without profile should be grantable: %', v;
  end if;
end
$$;
reset role;
do $$ begin raise notice 'PASS: only admin.roles.delegate grants, no self grant'; end $$;

-- 4) بعد المنح: الحساب الممنوح true وغيره false.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
declare v jsonb;
begin
  v := public.aani_admin_grant_profile_cinematic_entry('a0000000-0000-0000-0000-000000000004', 'cinematic entry');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'FAIL: grant failed: %', v;
  end if;
  if not public.aani_admin_profile_cinematic_entry_state('a0000000-0000-0000-0000-000000000004') then
    raise exception 'FAIL: admin state should read true after grant';
  end if;
end
$$;
reset role;

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', false);
set role authenticated;
do $$
begin
  if not public.aani_profile_cinematic_entry_eligible('a0000000-0000-0000-0000-000000000004') then
    raise exception 'FAIL: granted account must be eligible';
  end if;
end
$$;
reset role;

select set_config(
  'request.jwt.claims',
  '{"sub":"a0000000-0000-0000-0000-000000000004"}',
  false
);
set role authenticated;
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_actor();
  if coalesce((v ->> 'panelAccess')::boolean, false) then
    raise exception
      'FAIL: cinematic-only beneficiary must not access admin panel: %', v;
  end if;
  if not public.aani_profile_cinematic_entry_eligible(
    'a0000000-0000-0000-0000-000000000004'
  ) then
    raise exception
      'FAIL: cinematic-only beneficiary must retain cinematic entry';
  end if;
  raise notice
    'PASS: cinematic-only account has no panel access and retains entitlement';
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000005"}', false);
set role authenticated;
do $$
begin
  -- الاستحقاق صفة الحساب المعروض لا صفة المشاهد: قراءة استحقاق 004 تعيد true
  -- من أي جلسة موثقة (كشارة الحساب)، أما حساب غير ممنوح فيبقى false.
  if not public.aani_profile_cinematic_entry_eligible('a0000000-0000-0000-0000-000000000004') then
    raise exception 'FAIL: eligibility belongs to the granted account itself';
  end if;
  if public.aani_profile_cinematic_entry_eligible('a0000000-0000-0000-0000-000000000005') then
    raise exception 'FAIL: ungranted account must stay false';
  end if;
end
$$;
reset role;
do $$ begin raise notice 'PASS: grant turns eligibility on for the granted account only'; end $$;

-- 5) المنح لا يمنح المستفيد أي صلاحية إدارية ولا نطاقاً إدارياً.
do $$
declare v_cap text;
begin
  if exists (
    select 1 from public.aani_admin_permissions
    where user_id = 'a0000000-0000-0000-0000-000000000004'
  ) then
    raise exception 'FAIL: entitlement must not write admin permission rows';
  end if;
  select coalesce(public._aani_admin_capability_of('a0000000-0000-0000-0000-000000000004'), 'none')
    into v_cap;
  if v_cap <> 'none' then
    raise exception 'FAIL: beneficiary capability must stay none, got %', v_cap;
  end if;
  perform set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', true);
  set role authenticated;
  if public.aani_admin_has_permission('admin.users.manage')
     or public.aani_admin_has_permission('admin.roles.delegate')
     or public.aani_admin_has_permission('admin.gifts.grant') then
    raise exception 'FAIL: beneficiary must not gain admin permissions';
  end if;
  reset role;
  -- ومَن لا يملك إدارة الأدوار لا يقرأ حالة الاستحقاق من لوحة الإدارة.
  if public.aani_admin_profile_cinematic_entry_state('a0000000-0000-0000-0000-000000000004') then
    raise exception 'FAIL: admin state must be false for non-delegators';
  end if;
  raise notice 'PASS: entitlement is separate from admin.* permissions';
end $$;

-- 6) السحب: يعيد الاستحقاق إلى false بلا مسّ أي صلاحية إدارية.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
declare v jsonb;
begin
  v := public.aani_admin_revoke_profile_cinematic_entry('a0000000-0000-0000-0000-000000000004', 'revoke test');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'FAIL: revoke failed: %', v;
  end if;
  -- سحب ثانٍ بلا استحقاق فعّال يُرفض بلا تغيير، برسالة سبب عربية غير فارغة.
  v := public.aani_admin_revoke_profile_cinematic_entry('a0000000-0000-0000-0000-000000000004', 'again');
  if (v ->> 'ok')::boolean is not false then
    raise exception 'FAIL: revoking a missing entitlement must be refused: %', v;
  end if;
  if coalesce(btrim(v ->> 'error'), '') = '' then
    raise exception 'FAIL: refusal must carry a server error message: %', v;
  end if;
end
$$;
reset role;

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', false);
set role authenticated;
do $$
begin
  if public.aani_profile_cinematic_entry_eligible('a0000000-0000-0000-0000-000000000004') then
    raise exception 'FAIL: revoked account must be ineligible';
  end if;
end
$$;
reset role;
do $$ begin raise notice 'PASS: revoke turns eligibility off'; end $$;

-- 7) سجل التدقيق: كل منح/سحب مسجَّل، والناجح والمرفوض مفصولان بـresult.
do $$
declare v_ok integer; v_err integer;
begin
  select count(*) into v_ok from public.aani_admin_audit_log
  where action = 'grant_cinematic_entry' and result = 'ok';
  if v_ok < 2 then
    raise exception 'FAIL: successful grants must be audited, got %', v_ok;
  end if;
  select count(*) into v_ok from public.aani_admin_audit_log
  where action = 'revoke_cinematic_entry' and result = 'ok';
  if v_ok < 1 then
    raise exception 'FAIL: successful revoke must be audited, got %', v_ok;
  end if;
  select count(*) into v_err from public.aani_admin_audit_log
  where action in ('grant_cinematic_entry', 'revoke_cinematic_entry') and result = 'error';
  if v_err < 3 then
    raise exception 'FAIL: refused attempts must be audited too, got %', v_err;
  end if;
  raise notice 'PASS: grant and revoke are audited (ok and refused)';
end $$;

-- 8) الكتابة المباشرة من العميل ممنوعة، وRLS مفعّل بلا أي سياسة.
do $$
declare v_count integer;
begin
  select count(*) into v_count from pg_policies
  where schemaname = 'public' and tablename = 'aani_profile_cinematic_entries';
  if v_count <> 0 then
    raise exception 'FAIL: entitlement table must have no RLS policies, got %', v_count;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.aani_profile_cinematic_entries'::regclass) then
    raise exception 'FAIL: RLS must be enabled';
  end if;
  if has_table_privilege('authenticated', 'public.aani_profile_cinematic_entries', 'insert')
     or has_table_privilege('authenticated', 'public.aani_profile_cinematic_entries', 'update')
     or has_table_privilege('authenticated', 'public.aani_profile_cinematic_entries', 'delete')
     or has_table_privilege('authenticated', 'public.aani_profile_cinematic_entries', 'select') then
    raise exception 'FAIL: authenticated must have no direct table privileges';
  end if;
  raise notice 'PASS: RLS enabled, no policies, no direct client writes';
end $$;

-- 9) الكتابة المباشرة تفشل فعلاً لجلسة موثقة.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', false);
do $$
begin
  set role authenticated;
  begin
    insert into public.aani_profile_cinematic_entries (user_id) values ('a0000000-0000-0000-0000-000000000004');
    raise exception 'FAIL: direct insert should be denied';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform 1 from public.aani_profile_cinematic_entries;
    raise exception 'FAIL: direct select should be denied';
  exception when insufficient_privilege then
    null;
  end;
  reset role;
  raise notice 'PASS: direct client write/read denied';
end $$;

-- 10) الأهلية تختفي بحذف الحساب (cascade) بلا صفوف معلّقة.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
declare v jsonb;
begin
  v := public.aani_admin_grant_profile_cinematic_entry('a0000000-0000-0000-0000-000000000005', 'cascade');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'FAIL: grant for cascade test failed: %', v;
  end if;
end
$$;
reset role;
delete from auth.users where id = 'a0000000-0000-0000-0000-000000000005';
do $$
begin
  if exists (select 1 from public.aani_profile_cinematic_entries where user_id = 'a0000000-0000-0000-0000-000000000005') then
    raise exception 'FAIL: entitlement row must cascade with the account';
  end if;
  raise notice 'PASS: entitlement cascades with account deletion';
end $$;
