-- =====================================================================
-- اختبارات SQL حقيقية على PostgreSQL 17 — الترحيل 20271201000005
-- =====================================================================
-- تُشغَّل بعد harness/aani_admin_panel_schema.sql وبعد الترحيلات
-- 20271201000000/0001/0003/0004/0005 (في وظيفة admin-panel-sql).
-- كل شيء داخل معاملة واحدة تُلغى في نهايتها: لا بيانات متبقية.
--
-- الهويات من fixtures الـharness:
--   ...0001 الحساب المالي (محمي)   ...0002 المسؤول الإداري
--   ...0003 الحساب الرسمي (محمي)   ...0004 مستخدم عادي
--   ...0005 حساب هدف
-- =====================================================================

begin;

-- ——— 1) التوثيق: ينجح، يغيّر القيمة، ويكتب التدقيق ———
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);
set local role authenticated;

do $$
declare
  v_result jsonb;
  v_flag boolean;
begin
  select public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000005', 'تحقق يدوي') into v_result;
  if (v_result ->> 'ok')::boolean is not true then
    raise exception 'verify must succeed: %', v_result;
  end if;
  if (v_result ->> 'changed')::boolean is not true then
    raise exception 'first verify must report changed=true: %', v_result;
  end if;

  select is_verified into v_flag from public.profiles
   where id = 'a0000000-0000-0000-0000-000000000005';
  if v_flag is not true then
    raise exception 'is_verified must become true';
  end if;

  if not exists (
    select 1 from public.aani_admin_audit_log
     where action = 'verify_user'
       and target_id = 'a0000000-0000-0000-0000-000000000005'
       and result = 'ok'
       and sensitive
       and actor_user_id = 'a0000000-0000-0000-0000-000000000002'
  ) then
    raise exception 'verify audit row missing';
  end if;

  -- تكرار العملية: بلا تغيير، ويُسجَّل بلا ادعاء تغيير.
  select public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000005', 'تكرار') into v_result;
  if (v_result ->> 'changed')::boolean is not false then
    raise exception 'second verify must report changed=false: %', v_result;
  end if;
end
$$;

-- ——— 2) إلغاء التوثيق ———
do $$
declare
  v_result jsonb;
  v_flag boolean;
begin
  select public.aani_admin_unverify_user('a0000000-0000-0000-0000-000000000005', 'إلغاء إداري') into v_result;
  if (v_result ->> 'changed')::boolean is not true then
    raise exception 'unverify must report changed=true: %', v_result;
  end if;

  select is_verified into v_flag from public.profiles
   where id = 'a0000000-0000-0000-0000-000000000005';
  if v_flag is not false then
    raise exception 'is_verified must become false';
  end if;

  if not exists (
    select 1 from public.aani_admin_audit_log
     where action = 'unverify_user'
       and target_id = 'a0000000-0000-0000-0000-000000000005'
       and result = 'ok'
  ) then
    raise exception 'unverify audit row missing';
  end if;
end
$$;

-- ——— 3) حماية العمود من تعديل العميل مباشرة ———
do $$
declare v_denied boolean := false;
begin
  begin
    update public.profiles set is_verified = true
     where id = 'a0000000-0000-0000-0000-000000000005';
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'a client must not write profiles.is_verified directly';
  end if;
end
$$;

-- ——— 4) مستخدم عادي لا يوثّق ولا يحذف ———
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', true);

do $$
declare v_verify_denied boolean := false;
        v_delete_denied boolean := false;
begin
  begin
    perform public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000005', 'محاولة');
  exception when insufficient_privilege then
    v_verify_denied := true;
  end;
  if not v_verify_denied then
    raise exception 'a normal account must not verify users';
  end if;

  begin
    perform public.aani_admin_delete_user(
      'a0000000-0000-0000-0000-000000000005', 'DELETE_ACCOUNT', 'محاولة');
  exception when insufficient_privilege then
    v_delete_denied := true;
  end;
  if not v_delete_denied then
    raise exception 'a normal account must not delete users';
  end if;
end
$$;

-- ——— 5) الحسابات المحمية والحذف الذاتي وعبارة التأكيد ———
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);

do $$
declare v_protected boolean := false;
        v_self boolean := false;
        v_phrase boolean := false;
begin
  begin
    perform public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000001', 'محاولة');
  exception when insufficient_privilege then
    v_protected := true;
  end;
  if not v_protected then
    raise exception 'protected accounts must not be verified';
  end if;

  begin
    perform public.aani_admin_delete_user(
      'a0000000-0000-0000-0000-000000000002', 'DELETE_ACCOUNT', 'محاولة');
  exception when invalid_parameter_value then
    v_self := true;
  end;
  if not v_self then
    raise exception 'an admin must not delete itself';
  end if;

  begin
    perform public.aani_admin_delete_user(
      'a0000000-0000-0000-0000-000000000005', 'delete', 'محاولة');
  exception when invalid_parameter_value then
    v_phrase := true;
  end;
  if not v_phrase then
    raise exception 'a wrong confirmation phrase must be refused';
  end if;

  begin
    perform public.aani_admin_delete_user(
      'a0000000-0000-0000-0000-000000000003', 'DELETE_ACCOUNT', 'محاولة');
    raise exception 'protected accounts must not be deleted';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

-- ——— 6) الحذف: إخفاء هوية + تعطيل واحد + تدقيق + إعادة محاولة آمنة ———
do $$
declare
  v_result jsonb;
  v_username text;
  v_active integer;
begin
  select public.aani_admin_delete_user(
    'a0000000-0000-0000-0000-000000000005', 'DELETE_ACCOUNT', 'إساءة استخدام') into v_result;
  if (v_result ->> 'ok')::boolean is not true or (v_result ->> 'phase') <> 'anonymized' then
    raise exception 'delete must anonymize: %', v_result;
  end if;

  select username into v_username from public.profiles
   where id = 'a0000000-0000-0000-0000-000000000005';
  if v_username not like 'deleted_%' then
    raise exception 'username must be replaced by a tombstone: %', v_username;
  end if;

  if exists (
    select 1 from public.profiles
     where id = 'a0000000-0000-0000-0000-000000000005'
       and (avatar_url is not null
            or coalesce(bio, '') <> ''
            or is_verified
            or not is_deactivated)
  ) then
    raise exception 'profile must be anonymized, unverified and disabled';
  end if;

  if not exists (
    select 1 from public.aani_admin_audit_log
     where action = 'delete_user'
       and target_id = 'a0000000-0000-0000-0000-000000000005'
       and result = 'ok'
       and sensitive
  ) then
    raise exception 'delete audit row missing';
  end if;

  select count(*) into v_active from public.aani_admin_suspensions
   where user_id = 'a0000000-0000-0000-0000-000000000005'
     and state = 'active'
     and end_at is null;
  if v_active <> 1 then
    raise exception 'exactly one permanent suspension expected, got %', v_active;
  end if;

  -- إعادة المحاولة (فشل جزئي سابق): لا تكرار ولا فساد.
  select public.aani_admin_delete_user(
    'a0000000-0000-0000-0000-000000000005', 'DELETE_ACCOUNT', 'إعادة محاولة') into v_result;
  if (v_result ->> 'ok')::boolean is not true then
    raise exception 'retry must stay safe: %', v_result;
  end if;

  select count(*) into v_active from public.aani_admin_suspensions
   where user_id = 'a0000000-0000-0000-0000-000000000005' and state = 'active';
  if v_active <> 1 then
    raise exception 'retry must not duplicate suspensions, got %', v_active;
  end if;

  -- لا نجاح نهائي وسجل الدخول ما زال موجوداً.
  select public.aani_admin_delete_user_finalize('a0000000-0000-0000-0000-000000000005') into v_result;
  if (v_result ->> 'ok')::boolean is not false then
    raise exception 'finalize must not claim success while auth user exists: %', v_result;
  end if;

  if not exists (
    select 1 from public.aani_admin_audit_log
     where action = 'delete_user_finalize'
       and target_id = 'a0000000-0000-0000-0000-000000000005'
       and result = 'error'
  ) then
    raise exception 'failed finalize must be audited';
  end if;
end
$$;

-- ——— 7) نجاح المرحلة الثانية بعد اختفاء سجل الدخول ———
-- حذف صف Auth يتطلب دور المالك، ثم يعود التنفيذ للمسؤول.
reset role;
delete from auth.users where id = 'a0000000-0000-0000-0000-000000000005';
set local role authenticated;

do $$
declare v_result jsonb;
begin
  select public.aani_admin_delete_user_finalize('a0000000-0000-0000-0000-000000000005') into v_result;
  if (v_result ->> 'deleted')::boolean is not true then
    raise exception 'finalize must confirm the deletion: %', v_result;
  end if;

  if not exists (
    select 1 from public.aani_admin_audit_log
     where action = 'delete_user_finalize'
       and target_id = 'a0000000-0000-0000-0000-000000000005'
       and result = 'ok'
  ) then
    raise exception 'successful finalize must be audited';
  end if;
end
$$;

-- ——— 8) القائمة والتفاصيل تعرضان is_verified الحقيقي ———
do $$
declare v_list jsonb;
        v_details jsonb;
begin
  select public.aani_admin_list_users('target_user', 10, 0) into v_list;
  if jsonb_typeof(v_list -> 'rows') <> 'array' then
    raise exception 'list users must return rows';
  end if;

  select public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004') into v_details;
  if (v_details ->> 'verified') is null then
    raise exception 'user details must expose the real verified flag';
  end if;
end
$$;

rollback;
