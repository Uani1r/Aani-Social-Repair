-- =====================================================================
-- اختبارات SQL حقيقية على PostgreSQL 17 — الترحيل 20271201000005
-- =====================================================================
-- تُشغَّل بعد harness/aani_admin_panel_schema.sql وبعد الترحيلات
-- 20271201000000/0001/0003/0004/0005 في وظيفة admin-panel-sql.
--
-- سبب استخدام تبديل الأدوار: العمليات تُستدعى بجلسة مسؤول حقيقية
-- (authenticated + request.jwt.claim.sub)، بينما تُقرأ النتائج من الجداول
-- بدور المالك: profiles/RPC محمية بـRLS، وجدول التدقيق مسحوب من authenticated
-- كلياً. قراءة الأثر بدور العميل كانت تُرجع NULL فتُظهر «لم يتغيّر» وهي قد
-- تغيّرت في المعاملة نفسها.
--
-- الهويات من fixtures الـharness:
--   ...0001 الحساب المالي (محمي)   ...0002 المسؤول الإداري
--   ...0003 الحساب الرسمي (محمي)   ...0004 مستخدم عادي
--   ...0005 حساب هدف
-- =====================================================================

begin;

create temp table if not exists aani_results (label text primary key, payload jsonb);
grant insert on aani_results to authenticated;

-- ——— 1) التوثيق وإلغاؤه بجلسة المسؤول ———
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);

insert into aani_results values
  ('verify_first', public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000005', 'تحقق يدوي'));
insert into aani_results values
  ('verify_again', public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000005', 'تكرار'));

reset role;

do $$
declare v jsonb;
begin
  select payload into v from aani_results where label = 'verify_first';
  if (v ->> 'ok')::boolean is not true then
    raise exception 'verify must succeed: %', v;
  end if;
  if (v ->> 'changed')::boolean is not true then
    raise exception 'first verify must report changed=true: %', v;
  end if;
  if not exists (
    select 1 from public.profiles
     where id = 'a0000000-0000-0000-0000-000000000005' and is_verified
  ) then
    raise exception 'is_verified must be true after verify';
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

  select payload into v from aani_results where label = 'verify_again';
  if (v ->> 'changed')::boolean is not false then
    raise exception 'second verify must report changed=false: %', v;
  end if;
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);
insert into aani_results values
  ('unverify', public.aani_admin_unverify_user('a0000000-0000-0000-0000-000000000005', 'إلغاء إداري'));
reset role;

do $$
declare v jsonb;
begin
  select payload into v from aani_results where label = 'unverify';
  if (v ->> 'changed')::boolean is not true then
    raise exception 'unverify must report changed=true: %', v;
  end if;
  if exists (
    select 1 from public.profiles
     where id = 'a0000000-0000-0000-0000-000000000005' and is_verified
  ) then
    raise exception 'is_verified must be false after unverify';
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

-- ——— 2) حماية العمود من تعديل العميل مباشرة ———
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', true);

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

-- ——— 3) حساب عادي لا يوثّق ولا يحذف ———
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

-- ——— 4) الحسابات المحمية، حذف الذات، وعبارة التأكيد ———
-- التوثيق لم يبقَ يرفض الحسابات المحمية (الترحيل 20271205000000)؛ الحماية
-- الباقية هنا هي حماية الحذف والتعطيل، وهي لم تتغير.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);

do $$
declare v_self boolean := false;
        v_phrase boolean := false;
begin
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

  -- الحذف محمي: المالي ...0001 والرسمي ...0003.
  begin
    perform public.aani_admin_delete_user(
      'a0000000-0000-0000-0000-000000000001', 'DELETE_ACCOUNT', 'محاولة');
    raise exception 'protected accounts must not be deleted';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.aani_admin_delete_user(
      'a0000000-0000-0000-0000-000000000003', 'DELETE_ACCOUNT', 'محاولة');
    raise exception 'protected accounts must not be deleted';
  exception when insufficient_privilege then
    null;
  end;

  -- التعطيل محمي: المالي ...0001.
  begin
    perform public.aani_admin_suspend_user(
      'a0000000-0000-0000-0000-000000000001', 'محاولة', null);
    raise exception 'protected accounts must not be suspended';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

-- ——— 5) الحذف: إخفاء هوية + تعطيل واحد + تدقيق ———
insert into aani_results values
  ('delete_first', public.aani_admin_delete_user(
    'a0000000-0000-0000-0000-000000000005', 'DELETE_ACCOUNT', 'إساءة استخدام'));
insert into aani_results values
  ('delete_retry', public.aani_admin_delete_user(
    'a0000000-0000-0000-0000-000000000005', 'DELETE_ACCOUNT', 'إعادة محاولة'));

reset role;

do $$
declare v jsonb;
begin
  select payload into v from aani_results where label = 'delete_first';
  if (v ->> 'ok')::boolean is not true or (v ->> 'phase') <> 'anonymized' then
    raise exception 'delete must anonymize: %', v;
  end if;

  if not exists (
    select 1 from public.profiles
     where id = 'a0000000-0000-0000-0000-000000000005'
       and username like 'deleted_%'
       and avatar_url is null
       and coalesce(bio, '') = ''
       and not is_verified
       and is_deactivated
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

  if (select count(*) from public.aani_admin_suspensions
       where user_id = 'a0000000-0000-0000-0000-000000000005'
         and state = 'active' and end_at is null) <> 1 then
    raise exception 'exactly one permanent suspension expected';
  end if;

  select payload into v from aani_results where label = 'delete_retry';
  if (v ->> 'ok')::boolean is not true then
    raise exception 'retry must stay safe: %', v;
  end if;
  if (select count(*) from public.aani_admin_suspensions
       where user_id = 'a0000000-0000-0000-0000-000000000005'
         and state = 'active') <> 1 then
    raise exception 'retry must not duplicate suspensions';
  end if;
end
$$;

-- ——— 6) لا نجاح نهائي وسجل الدخول موجود ———
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);
insert into aani_results values
  ('finalize_present', public.aani_admin_delete_user_finalize('a0000000-0000-0000-0000-000000000005'));
reset role;

do $$
declare v jsonb;
begin
  select payload into v from aani_results where label = 'finalize_present';
  if (v ->> 'ok')::boolean is not false then
    raise exception 'finalize must not claim success while auth user exists: %', v;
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
delete from auth.users where id = 'a0000000-0000-0000-0000-000000000005';

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);
insert into aani_results values
  ('finalize_gone', public.aani_admin_delete_user_finalize('a0000000-0000-0000-0000-000000000005'));
insert into aani_results values
  ('details', public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004'));
insert into aani_results values
  ('list', public.aani_admin_list_users('normal_user', 10, 0));
reset role;

do $$
declare v jsonb;
begin
  select payload into v from aani_results where label = 'finalize_gone';
  if (v ->> 'deleted')::boolean is not true then
    raise exception 'finalize must confirm the deletion: %', v;
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
     where action = 'delete_user_finalize'
       and target_id = 'a0000000-0000-0000-0000-000000000005'
       and result = 'ok'
  ) then
    raise exception 'successful finalize must be audited';
  end if;

  -- التفاصيل تعرض الحالة الحقيقية (غير موثّق => false) لا null.
  select payload into v from aani_results where label = 'details';
  if (v ->> 'verified') is null or (v ->> 'verified')::boolean is not false then
    raise exception 'user details must expose the real verified flag: %', v ->> 'verified';
  end if;

  -- القائمة تُرجع is_verified الحقيقي لكل صف.
  select payload into v from aani_results where label = 'list';
  if jsonb_typeof(v -> 'rows') <> 'array' then
    raise exception 'list users must return rows';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v -> 'rows') as row
     where row ? 'is_verified' and jsonb_typeof(row -> 'is_verified') <> 'boolean'
  ) then
    raise exception 'every list row must carry a boolean is_verified';
  end if;
end
$$;

-- ——— 8) صرامة الصلاحيات بعد الترحيل (anon) ———
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', true);
set local role anon;

do $$
declare v_denied boolean := false;
begin
  begin
    update public.profiles set username = 'anon_change'
     where id = 'a0000000-0000-0000-0000-000000000004';
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'anon must not update any column of profiles after the migration';
  end if;
end
$$;
reset role;

-- ——— 9) authenticated: is_verified ممنوع، والحارس يرفض الإدخال بـtrue ———
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000009', 'client.probe@example.com')
on conflict (id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000009', true);

do $$
declare v_insert_true_denied boolean := false;
        v_insert_false_ok boolean := false;
begin
  -- الحارس: إدخال بقيمة true يُرفض رغم أن INSERT ممنوح للعميل.
  begin
    insert into public.profiles (id, username, is_verified)
    values ('a0000000-0000-0000-0000-000000000009', 'client_probe_true', true);
  exception when insufficient_privilege then
    v_insert_true_denied := true;
  end;
  if not v_insert_true_denied then
    raise exception 'the guard must reject a client insert with is_verified = true';
  end if;

  -- الإدخال العادي يمرّ: يثبت أن الرفض من الحارس لا من غياب INSERT.
  begin
    insert into public.profiles (id, username, is_verified)
    values ('a0000000-0000-0000-0000-000000000009', 'client_probe_plain', false);
    v_insert_false_ok := true;
  exception when others then
    raise exception 'a client insert with is_verified = false must be allowed: %', sqlerrm;
  end;
  if not v_insert_false_ok then
    raise exception 'client insert with is_verified = false must succeed';
  end if;
end
$$;

reset role;

-- ——— 10) authenticated: is_verified ممنوع والأعمدة المسموحة تعمل ———
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', true);
set local role authenticated;

do $$
declare v_verified_denied boolean := false;
        v_allowed_update boolean := false;
begin
  begin
    update public.profiles set is_verified = true
     where id = 'a0000000-0000-0000-0000-000000000004';
  exception when insufficient_privilege then
    v_verified_denied := true;
  end;
  if not v_verified_denied then
    raise exception 'authenticated must not update is_verified directly';
  end if;

  begin
    update public.profiles set bio = 'نبذة مسموحة'
     where id = 'a0000000-0000-0000-0000-000000000004';
    v_allowed_update := true;
  exception when others then
    v_allowed_update := false;
  end;
  if not v_allowed_update then
    raise exception 'authenticated must keep UPDATE on the allowed profile columns';
  end if;
end
$$;
reset role;

do $$
begin
  if not exists (
    select 1 from public.profiles
     where id = 'a0000000-0000-0000-0000-000000000004'
       and bio = 'نبذة مسموحة'
       and not is_verified
  ) then
    raise exception 'the allowed column update must persist and is_verified stay false';
  end if;
end
$$;

-- ——— 11) منح الأعمدة المنفردة: anon صفر، authenticated محدود ———
do $$
begin
  -- anon: لا UPDATE على أي عمود فعلي في profiles.
  if exists (
    select 1
    from pg_attribute a
    where a.attrelid = 'public.profiles'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege('anon', 'public.profiles', a.attname, 'UPDATE')
  ) then
    raise exception 'anon must not hold UPDATE on any profiles column';
  end if;

  -- authenticated: الأعمدة المحمية مسحوبة.
  if has_column_privilege('authenticated', 'public.profiles', 'is_verified', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'is_deactivated', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'id', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'created_at', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'updated_at', 'UPDATE') then
    raise exception 'authenticated must not hold UPDATE on the protected columns';
  end if;

  -- authenticated: الأعمدة المسموحة باقية.
  if not has_column_privilege('authenticated', 'public.profiles', 'bio', 'UPDATE') then
    raise exception 'authenticated must keep UPDATE on the allowed columns';
  end if;

  -- لا صلاحية UPDATE على مستوى الجدول بعد الترحيل.
  if has_table_privilege('anon', 'public.profiles', 'UPDATE')
     or has_table_privilege('authenticated', 'public.profiles', 'UPDATE') then
    raise exception 'table-level UPDATE must be gone after the migration';
  end if;
end
$$;

-- ——— 12) الحذف مع مشغّلات profiles الفعلية وسجل الأسماء ———
-- المشغّلات هنا محاكاة مشغّلات الإنتاج (حارس الاسم + مزامنة السجل + حارس
-- الموافقة). الهدف ...0005 حُذف سجل الدخول عنه في القسم 7، فسجل اسمه زال
-- بالمفتاح الخارجي ON DELETE CASCADE (سلوك الإنتاج الموثّق). لذلك يتحقق هذا
-- القسم من سجل الأسماء على هدف جديد، قبل حذف سجل الدخول عنه.
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000008', 'registry.probe@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username) values
  ('a0000000-0000-0000-0000-000000000008', 'target_user_2')
on conflict (id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);
insert into aani_results values
  ('delete_probe', public.aani_admin_delete_user(
    'a0000000-0000-0000-0000-000000000008', 'DELETE_ACCOUNT', 'إساءة استخدام'));
reset role;

do $$
declare
  v_tombstone text;
  v_state text;
  v_owner uuid;
  v_claimed integer;
  v_result jsonb;
begin
  select payload into v_result from aani_results where label = 'delete_probe';
  if (v_result ->> 'ok')::boolean is not true or (v_result ->> 'phase') <> 'anonymized' then
    raise exception 'delete must anonymize with the triggers present: %', v_result;
  end if;

  -- الحساب المحذوف يملك مطالبة واحدة فقط، وهي الاسم البديل.
  select count(*) into v_claimed
  from public.username_registry
  where user_id = 'a0000000-0000-0000-0000-000000000008' and state = 'claimed';

  if v_claimed <> 1 then
    raise exception 'the deleted account must own exactly one claimed name, got %', v_claimed;
  end if;

  select username, state, user_id into v_tombstone, v_state, v_owner
  from public.username_registry
  where user_id = 'a0000000-0000-0000-0000-000000000008' and state = 'claimed';

  if v_tombstone is null or v_tombstone not like 'deleted_%' then
    raise exception 'the claimed name must be the tombstone, got %', v_tombstone;
  end if;
  if v_state <> 'claimed' or v_owner <> 'a0000000-0000-0000-0000-000000000008' then
    raise exception 'the tombstone must be claimed by the deleted account';
  end if;

  -- الاسم القديم عاد متاحاً (لا اسم متعارض يبقى مملوكاً).
  if exists (
    select 1 from public.username_registry
    where username = 'target_user_2' and state = 'claimed'
  ) then
    raise exception 'the previous username must not stay claimed';
  end if;
  if not exists (
    select 1 from public.username_registry
    where username = 'target_user_2' and state = 'available' and user_id is null
  ) then
    raise exception 'the previous username must be released to available';
  end if;

  -- لا مطالبتان لنفس الحساب (الفهرس الفريد يمنعها أصلاً).
  if exists (
    select 1 from (
      select user_id from public.username_registry
      where state = 'claimed' and user_id is not null
      group by user_id having count(*) > 1
    ) as duplicates
  ) then
    raise exception 'no account may hold two claimed usernames';
  end if;

  -- مزامنة السجل سجّلت التحرير والمطالبة بالاسم البديل.
  if not exists (
    select 1 from public.username_registry_audit
    where username = 'target_user_2' and new_state = 'available'
  ) then
    raise exception 'the previous username release must be audited';
  end if;
  if not exists (
    select 1 from public.username_registry_audit
    where new_user_id = 'a0000000-0000-0000-0000-000000000008'
      and new_state = 'claimed'
      and username like 'deleted_%'
  ) then
    raise exception 'the tombstone claim must be audited';
  end if;

  -- الحساب ليس نشطاً: لا ملف نشط باسم صالح ولا شارة.
  if exists (
    select 1 from public.profiles
    where id = 'a0000000-0000-0000-0000-000000000008'
      and (not is_deactivated or is_verified or username = 'target_user_2')
  ) then
    raise exception 'the deleted profile must stay anonymized and disabled';
  end if;

  -- الهدف السابق (...0005) زال سجل اسمه بحذف سجل الدخول: لا يتيم يبقى.
  if exists (
    select 1 from public.username_registry
    where user_id = 'a0000000-0000-0000-0000-000000000005'
  ) then
    raise exception 'the registry rows of a deleted auth user must be gone';
  end if;
end
$$;

-- ——— 13) قسم الحسابات: بحث بالبريد + تصفية + ترتيب + صفحات ———
-- يطبّق CI الترحيل 20271203000000 قبل هذا الاختبار مرتين (idempotency).
-- الجلسة هنا ...0002 (المسؤول)، وبعد القسم 12 صار ...0008 مخفياً ومعطّلاً.

-- (أ) المنح: anon بلا تنفيذ، وauthenticated وحده يملكه.
do $$
begin
  if has_function_privilege('anon', 'public.aani_admin_list_users(text,integer,integer,text,text)', 'EXECUTE') then
    raise exception 'anon must not execute the accounts list';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_list_users(text,integer,integer,text,text)', 'EXECUTE') then
    raise exception 'authenticated must execute the accounts list';
  end if;
end $$;

-- (ب) الحساب العادي (...0004) لا يملك admin.users.manage: رفض خادمي.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', true);

do $$
declare v_denied boolean := false;
begin
  begin
    perform public.aani_admin_list_users(null, 20, 0, 'all', 'newest');
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then
    raise exception 'a normal account must not list users';
  end if;
end $$;

-- (ج) المسؤول: بحث وتصفية وترتيب وصفحات عبر الدالة نفسها.
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);

-- كل استدعاء في عبارة مستقلة: صفوف INSERT المتعددة تشترك في لقطة واحدة، فلا
-- ترى قائمةٌ أُجريت في العبارة نفسها أثرَ التوثيق/التعطيل الذي سبقها فيها.
insert into aani_results values
  ('users_by_email', public.aani_admin_list_users('normal@example.com', 50, 0, 'all', 'newest'));

insert into aani_results values
  ('users_by_username', public.aani_admin_list_users('normal_user', 50, 0));

insert into aani_results values
  ('users_all', public.aani_admin_list_users(null, 50, 0));

insert into aani_results values
  ('users_deactivated', public.aani_admin_list_users(null, 50, 0, 'deactivated', 'newest'));

insert into aani_results values
  ('users_name_sort', public.aani_admin_list_users(null, 50, 0, 'all', 'name'));

insert into aani_results values
  ('users_oldest_sort', public.aani_admin_list_users(null, 50, 0, 'all', 'oldest'));

insert into aani_results values
  ('users_zero_limit', public.aani_admin_list_users(null, 0, 0));

insert into aani_results values
  ('users_big_limit', public.aani_admin_list_users(null, 500, 0));

insert into aani_results values
  ('users_far_offset', public.aani_admin_list_users(null, 20, 1000));

insert into aani_results values
  ('verify_normal', public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000004', 'توثيق للاختبار'));

insert into aani_results values
  ('users_verified', public.aani_admin_list_users(null, 50, 0, 'verified', 'newest'));

insert into aani_results values
  ('unverify_normal', public.aani_admin_unverify_user('a0000000-0000-0000-0000-000000000004', 'إلغاء للاختبار'));

insert into aani_results values
  ('suspend_normal', public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000004', 'تعطيل للاختبار', null));

insert into aani_results values
  ('users_suspended', public.aani_admin_list_users(null, 50, 0, 'suspended', 'newest'));

reset role;

-- إعادة التفعيل: معرف التعطيل من تفاصيل الحساب نفسها (بلا قراءة جدول
-- النتائج بدور العميل، فلا منحة قراءة جديدة).
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);

do $$
declare
  v_details jsonb;
  v_id uuid;
begin
  v_details := public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004');
  v_id := (v_details -> 'suspension' ->> 'id')::uuid;
  if v_id is null then
    raise exception 'the suspended account must have a suspension row: %', v_details;
  end if;
  insert into aani_results values ('details_suspended', v_details);
  insert into aani_results values
    ('reinstate_normal', public.aani_admin_reinstate_user(v_id, 'إعادة للاختبار'));
  insert into aani_results values
    ('details_normal', public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004'));
end $$;

-- (د) قيمة تصفية أو ترتيب غير مدعومة → 22023، لا تصفية صامتة ولا نتيجة مضلِّلة.
do $$
declare v_bad_filter boolean := false;
        v_bad_sort boolean := false;
begin
  begin
    perform public.aani_admin_list_users(null, 20, 0, 'owner', 'newest');
  exception when invalid_parameter_value then v_bad_filter := true;
  end;
  if not v_bad_filter then
    raise exception 'an unsupported filter must be refused (22023)';
  end if;

  begin
    perform public.aani_admin_list_users(null, 20, 0, 'all', 'random');
  exception when invalid_parameter_value then v_bad_sort := true;
  end;
  if not v_bad_sort then
    raise exception 'an unsupported sort must be refused (22023)';
  end if;
end $$;

reset role;

do $$
declare
  v jsonb;
  v_expected bigint;
  v_row jsonb;
  v_prev text;
  v_cur text;
  v_prev_at timestamptz;
  v_cur_at timestamptz;
begin
  -- (1) البحث بالبريد يطابق ...0004 وحده.
  select payload into v from aani_results where label = 'users_by_email';
  if (v ->> 'total')::bigint <> 1
     or (v -> 'rows' -> 0 ->> 'id') <> 'a0000000-0000-0000-0000-000000000004' then
    raise exception 'email search must find the account: %', v;
  end if;

  -- (2) البحث باسم المستخدم.
  select payload into v from aani_results where label = 'users_by_username';
  if (v ->> 'total')::bigint <> 1
     or (v -> 'rows' -> 0 ->> 'id') <> 'a0000000-0000-0000-0000-000000000004' then
    raise exception 'username search must find the account: %', v;
  end if;

  -- (3) الكل: total = عدد الملفات، والفلتر والترتيب المطبّقان معلنان.
  select payload into v from aani_results where label = 'users_all';
  select count(*) into v_expected from public.profiles;
  if (v ->> 'total')::bigint <> v_expected then
    raise exception 'all must return every profile (% of %)', v ->> 'total', v_expected;
  end if;
  if (v ->> 'filter') <> 'all' or (v ->> 'sort') <> 'newest' then
    raise exception 'the applied filter/sort must be reported: %', v;
  end if;

  -- (4) تصفية المعطّل ذاتياً: كل صف معطّل، و...0008 المخفي موجود.
  select payload into v from aani_results where label = 'users_deactivated';
  select count(*) into v_expected from public.profiles where is_deactivated;
  if (v ->> 'total')::bigint <> v_expected then
    raise exception 'deactivated filter must match the count (% vs %)', v ->> 'total', v_expected;
  end if;
  if exists (
    select 1 from jsonb_array_elements(v -> 'rows') r
    where (r ->> 'is_deactivated')::boolean is not true
  ) then
    raise exception 'every deactivated row must be deactivated';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v -> 'rows') r
    where r ->> 'id' = 'a0000000-0000-0000-0000-000000000008'
  ) then
    raise exception 'the deleted account must appear in the deactivated filter';
  end if;

  -- (5) تصفية الموثّق: بعد توثيق ...0004 كل صف موثّق وهو موجود.
  select payload into v from aani_results where label = 'users_verified';
  if (v ->> 'total')::bigint < 1 then
    raise exception 'the verified filter must return the verified account: %', v;
  end if;
  if exists (
    select 1 from jsonb_array_elements(v -> 'rows') r
    where (r ->> 'is_verified')::boolean is not true
  ) then
    raise exception 'every verified row must be verified';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v -> 'rows') r
    where r ->> 'id' = 'a0000000-0000-0000-0000-000000000004'
  ) then
    raise exception 'the verified account must appear in the verified filter';
  end if;

  -- (6) الترتيب بالاسم تصاعدي، وبالأقدم تصاعدي بالتاريخ.
  select payload into v from aani_results where label = 'users_name_sort';
  v_prev := null;
  for v_row in select * from jsonb_array_elements(v -> 'rows') loop
    v_cur := coalesce(nullif(btrim(v_row ->> 'full_name'), ''), v_row ->> 'username', '');
    if v_prev is not null and v_cur < v_prev then
      raise exception 'name sort must be ascending (% after %)', v_cur, v_prev;
    end if;
    v_prev := v_cur;
  end loop;

  select payload into v from aani_results where label = 'users_oldest_sort';
  v_prev_at := null;
  for v_row in select * from jsonb_array_elements(v -> 'rows') loop
    v_cur_at := (v_row ->> 'created_at')::timestamptz;
    if v_prev_at is not null and v_cur_at < v_prev_at then
      raise exception 'oldest sort must be ascending by created_at';
    end if;
    v_prev_at := v_cur_at;
  end loop;

  -- (7) حدود الصفحة: 1..50، والإزاحة البعيدة صفر صفوف مع total حقيقي.
  select payload into v from aani_results where label = 'users_zero_limit';
  if (v ->> 'limit')::integer <> 1 then
    raise exception 'limit must be clamped to 1, got %', v ->> 'limit';
  end if;
  select payload into v from aani_results where label = 'users_big_limit';
  if (v ->> 'limit')::integer <> 50 then
    raise exception 'limit must be clamped to 50, got %', v ->> 'limit';
  end if;
  select payload into v from aani_results where label = 'users_far_offset';
  if jsonb_array_length(v -> 'rows') <> 0 or (v ->> 'total')::bigint < 1 then
    raise exception 'a far offset must be empty with a real total: %', v;
  end if;

  -- (8) التعطيل يظهر في تصفية الموقوف، وإعادة التفعيل تنجح.
  select payload into v from aani_results where label = 'users_suspended';
  if exists (
    select 1 from jsonb_array_elements(v -> 'rows') r
    where (r ->> 'suspended')::boolean is not true
  ) then
    raise exception 'every suspended row must be suspended';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v -> 'rows') r
    where r ->> 'id' = 'a0000000-0000-0000-0000-000000000004'
  ) then
    raise exception 'the suspended account must appear in the suspended filter';
  end if;
  select payload into v from aani_results where label = 'reinstate_normal';
  if (v ->> 'ok')::boolean is not true then
    raise exception 'reinstate must succeed: %', v;
  end if;

  -- (9) التفاصيل بعد إعادة التفعيل: آخر تعطيل في حالة reinstated.
  select payload into v from aani_results where label = 'details_normal';
  if (v -> 'suspension' ->> 'state') is distinct from 'reinstated' then
    raise exception 'the details must show the reinstated suspension: %', v -> 'suspension';
  end if;
  if (v ->> 'verified')::boolean is not false then
    raise exception 'the details must expose the real verified flag';
  end if;

  -- (10) كل إجراء إداري سُجّل في سجل التدقيق.
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'view_user_details'
      and target_id = 'a0000000-0000-0000-0000-000000000004'
  ) then
    raise exception 'view_user_details must be audited';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'verify_user'
      and target_id = 'a0000000-0000-0000-0000-000000000004'
  ) then
    raise exception 'verify must be audited';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'unverify_user'
      and target_id = 'a0000000-0000-0000-0000-000000000004'
  ) then
    raise exception 'unverify must be audited';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'suspend_user'
      and target_id = 'a0000000-0000-0000-0000-000000000004'
  ) then
    raise exception 'suspend must be audited';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'reinstate_user'
      and target_id = 'a0000000-0000-0000-0000-000000000004'
      and ref_id = (
        select payload -> 'suspension' ->> 'id'
        from aani_results
        where label = 'details_suspended'
      )
  ) then
    raise exception 'reinstate must be audited against its suspension';
  end if;

  -- (11) بعد إعادة التفعيل: لا تعطيل فعّال يبقى لهذا الحساب.
  if exists (
    select 1 from public.aani_admin_suspensions
    where user_id = 'a0000000-0000-0000-0000-000000000004'
      and state = 'active'
  ) then
    raise exception 'reinstate must end the active suspension';
  end if;
end $$;

\echo 'admin accounts section: all assertions passed'

-- ——— 14) التوثيق وإلغاؤه: لا مانع لحماية الهدف، وسبب افتراضي ———
-- الترحيل 20271205000000 يزيل فحص حماية الهدف من مسار التوثيق وحده. كل نداء
-- هنا بجلسة المسؤول ...0002 (admin.users.manage)، والنتائج تُقرأ بدور المالك.
-- الأسباب فارغة/NULL عمداً: تتحول إلى 'قرار إداري' ولا ترفض العملية.

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);

insert into aani_results values
  ('v_normal_on', public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000004', ''));
insert into aani_results values
  ('v_normal_repeat', public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000004', null));
insert into aani_results values
  ('v_normal_off', public.aani_admin_unverify_user('a0000000-0000-0000-0000-000000000004', 'قرار إداري'));

insert into aani_results values
  ('v_admin_self_on', public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000002', '   '));
insert into aani_results values
  ('v_admin_self_off', public.aani_admin_unverify_user('a0000000-0000-0000-0000-000000000002', ''));

insert into aani_results values
  ('v_financial_on', public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000001', null));
insert into aani_results values
  ('v_financial_off', public.aani_admin_unverify_user('a0000000-0000-0000-0000-000000000001', 'قرار إداري'));

insert into aani_results values
  ('v_official_on', public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000003', 'قرار إداري'));
insert into aani_results values
  ('v_official_off', public.aani_admin_unverify_user('a0000000-0000-0000-0000-000000000003', ''));

reset role;

-- (7) مستخدم لا يملك admin.users.manage: يُرفض حتى على حساب عادي.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', true);

do $$
declare v_denied boolean := false;
begin
  begin
    perform public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000005', 'محاولة');
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then
    raise exception 'a normal account must not verify users';
  end if;
end $$;

reset role;

-- (8) غير المسجل: لا يملك تنفيذ الدالة أصلاً.
do $$
begin
  if has_function_privilege('anon', 'public.aani_admin_verify_user(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_admin_unverify_user(uuid,text)', 'EXECUTE') then
    raise exception 'anon must not execute the verification functions';
  end if;
end $$;

set local role anon;
do $$
declare v_denied boolean := false;
begin
  begin
    perform public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000005', 'محاولة');
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then
    raise exception 'an anonymous request must not verify users';
  end if;
end $$;
reset role;

-- (12) العميل لا يكتب is_verified مباشرة (الحارس/المنح كما هي).
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', true);
do $$
declare v_denied boolean := false;
begin
  begin
    update public.profiles set is_verified = true
    where id = 'a0000000-0000-0000-0000-000000000004';
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then
    raise exception 'a client must not write profiles.is_verified directly';
  end if;
end $$;
reset role;

do $$
declare v jsonb;
begin
  -- (1) العادي: توثيق changed=true، تكرار changed=false، إلغاء changed=true.
  select payload into v from aani_results where label = 'v_normal_on';
  if (v ->> 'ok')::boolean is not true or (v ->> 'changed')::boolean is not true then
    raise exception 'a normal account must be verified: %', v;
  end if;
  select payload into v from aani_results where label = 'v_normal_repeat';
  if (v ->> 'changed')::boolean is not false then
    raise exception 'a repeated verification must report changed=false: %', v;
  end if;
  select payload into v from aani_results where label = 'v_normal_off';
  if (v ->> 'changed')::boolean is not true then
    raise exception 'a normal account must be unverified: %', v;
  end if;

  -- (2) حساب المسؤول نفسه (محمي) يُوثّق ويُلغى.
  select payload into v from aani_results where label = 'v_admin_self_on';
  if (v ->> 'changed')::boolean is not true then
    raise exception 'the admin must verify its own account: %', v;
  end if;
  select payload into v from aani_results where label = 'v_admin_self_off';
  if (v ->> 'changed')::boolean is not true then
    raise exception 'the admin must unverify its own account: %', v;
  end if;

  -- (3) المالي المحمي ...0001.
  select payload into v from aani_results where label = 'v_financial_on';
  if (v ->> 'changed')::boolean is not true then
    raise exception 'a protected financial account must be verified: %', v;
  end if;
  select payload into v from aani_results where label = 'v_financial_off';
  if (v ->> 'changed')::boolean is not true then
    raise exception 'a protected financial account must be unverified: %', v;
  end if;

  -- (4) الرسمي المحمي ...0003.
  select payload into v from aani_results where label = 'v_official_on';
  if (v ->> 'changed')::boolean is not true then
    raise exception 'a protected official account must be verified: %', v;
  end if;
  select payload into v from aani_results where label = 'v_official_off';
  if (v ->> 'changed')::boolean is not true then
    raise exception 'a protected official account must be unverified: %', v;
  end if;

  -- الحالات النهائية عادت غير موثّقة.
  if exists (
    select 1 from public.profiles
    where id in (
      'a0000000-0000-0000-0000-000000000001',
      'a0000000-0000-0000-0000-000000000002',
      'a0000000-0000-0000-0000-000000000003',
      'a0000000-0000-0000-0000-000000000004')
      and is_verified
  ) then
    raise exception 'the verification states must be restored before the section ends';
  end if;

  -- (10) كل عملية ناجحة سُجّلت بهوية المسؤول والنتيجة ok والسبب الافتراضي.
  if (select count(*) from public.aani_admin_audit_log
      where actor_user_id = 'a0000000-0000-0000-0000-000000000002'
        and target_id in (
          'a0000000-0000-0000-0000-000000000001',
          'a0000000-0000-0000-0000-000000000002',
          'a0000000-0000-0000-0000-000000000003',
          'a0000000-0000-0000-0000-000000000004')
        and action in ('verify_user', 'unverify_user')
        and result = 'ok'
        and reason = 'قرار إداري') < 9 then
    raise exception 'every verification action must be audited with the default reason';
  end if;

  -- (11) التكرار سُجّل changed=false أيضاً.
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'verify_user'
      and target_id = 'a0000000-0000-0000-0000-000000000004'
      and actor_user_id = 'a0000000-0000-0000-0000-000000000002'
      and ref_type = 'changed'
      and ref_id = 'false'
      and reason = 'قرار إداري'
  ) then
    raise exception 'a repeated verification must be audited with changed=false';
  end if;

  -- (13) دالة الحماية نفسها لم تتغير: الحسابات الثلاثة محمية للحذف والتعطيل.
  if not public._aani_admin_is_protected('a0000000-0000-0000-0000-000000000001')
     or not public._aani_admin_is_protected('a0000000-0000-0000-0000-000000000002')
     or not public._aani_admin_is_protected('a0000000-0000-0000-0000-000000000003')
     or public._aani_admin_is_protected('a0000000-0000-0000-0000-000000000004') then
    raise exception 'the protection function must stay unchanged';
  end if;
end $$;

-- ——— 15) display_name غير قابل لـNULL: إخفاء الهوية ينجح ———
-- العمود في الإنتاج `display_name text not null default 'New member'`
-- (schema.sql)، والترحيل 20271201000005 يضبط NULL فيفشل الحذف بـ23502.
-- الترحيل 20271204000000 يصلح القيمة، وهذا القسم يثبت:
-- القيد فعّال في القاعدة، والقيمة الشخصية لا تبقى، والناتج غير فارغ، والتدقيق يُكتب.

do $$
begin
  if (select is_nullable from information_schema.columns
      where table_schema = 'public'
        and table_name = 'profiles'
        and column_name = 'display_name') <> 'NO' then
    raise exception 'ASSERT: display_name must be NOT NULL in the test schema';
  end if;

  -- القيد يرفض NULL فعلاً في القاعدة، لا في افتراض الكود.
  begin
    update public.profiles
    set display_name = null
    where id = 'a0000000-0000-0000-0000-000000000001';
    raise exception 'ASSERT: display_name must reject NULL';
  exception when not_null_violation then null;
  end;
end $$;

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'display.name@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, display_name, full_name) values
  ('a0000000-0000-0000-0000-00000000000a', 'display_target', 'اسم شخصي', 'اسم شخصي كامل')
on conflict (id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);
insert into aani_results values
  ('delete_display_name', public.aani_admin_delete_user(
    'a0000000-0000-0000-0000-00000000000a', 'DELETE_ACCOUNT', 'إساءة استخدام'));
reset role;

do $$
declare
  v jsonb;
  v_display text;
begin
  select payload into v from aani_results where label = 'delete_display_name';
  if (v ->> 'ok')::boolean is not true or (v ->> 'phase') <> 'anonymized' then
    raise exception 'delete must anonymize when display_name is NOT NULL: %', v;
  end if;

  select display_name into v_display
  from public.profiles
  where id = 'a0000000-0000-0000-0000-00000000000a';

  if v_display is null then
    raise exception 'display_name must stay NOT NULL after anonymization';
  end if;
  if v_display = 'اسم شخصي' then
    raise exception 'the personal display name must not survive the deletion';
  end if;
  if v_display <> 'New member' then
    raise exception 'display_name must be the neutral default, got %', v_display;
  end if;

  if (select username from public.profiles
      where id = 'a0000000-0000-0000-0000-00000000000a') not like 'deleted_%' then
    raise exception 'the deleted account must keep the tombstone username';
  end if;

  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_user'
      and target_id = 'a0000000-0000-0000-0000-00000000000a'
      and result = 'ok'
  ) then
    raise exception 'the deletion with NOT NULL display_name must be audited';
  end if;
end $$;

rollback;
