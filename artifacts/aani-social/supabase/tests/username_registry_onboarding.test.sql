-- أثباتات ترحيل سجل أسماء المستخدمين وإكمال التسجيل على قاعدة مؤقتة.
--
-- ما يثبته: قيد 1–32 بعد إلغاء الحد الأدنى (3)، تطبيع الأحرف الكبيرة،
-- رفض المسافات والمحارف غير المسموحة، التفرد بلا حساسية لحالة الأحرف،
-- المطالبة الذرية ومنع السباق، رفض المحجوز والممنوع، عدم تجاوز ذلك بتحديث
-- مباشر من authenticated، تسجيل الموافقة ووقت الإكمال، سجل التدقيق، وتهيئة
-- الحسابات القائمة مرة واحدة فقط.
--
-- ويضيف: الحارس معلن SECURITY INVOKER (فقياس current_user صحيح)، والرفض يأتي
-- من المشغّل نفسه لا من غياب منح العمود (يُمنح العمود مؤقتاً ثم يُسحب)،
-- وaani_complete_onboarding تنجح من دور authenticated، وبيانات الموافقة ووقت
-- الإكمال لا تُزوَّر بتحديث مباشر.
--
-- والقسم 7ج يختبر الترحيل التصحيحي 20271202000000 على حالة الإنتاج المفحوصة:
-- حارس definer وUPDATE على مستوى الجدول لـanon وauthenticated. يُثبت أن الترحيل
-- يحوّل التعريف إلى invoker وحده، دون أي تغيير في المنح أو RLS أو السياسات،
-- وأن anon لا يصل إلى الصف بلا سياسة، وأن الحارس يرفضه إذا وصل، وأن الاختبار
-- يعيد المنح والسياسات إلى ما كانتا عليه.
--
-- ما لا يثبته: تزامن اتصالين حقيقيين (الحسم هو القيد الفريد على
-- lower(username) والمطالبة داخل معاملة واحدة)، ولا سلوك Edge Functions.

set client_min_messages = warning;

-- =====================================================================
-- 1) البنية: الأعمدة والقيد والفهرس والجداول وRLS والصلاحيات
-- =====================================================================
do $$
declare
  columns_layout text;
  constraint_definition text;
  has_index boolean;
begin
  select string_agg(column_name || ':' || data_type, ',' order by column_name)
    into columns_layout
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'profiles'
    and column_name in ('onboarding_completed_at', 'terms_accepted_at', 'terms_version');

  if columns_layout is distinct from
     'onboarding_completed_at:timestamp with time zone,terms_accepted_at:timestamp with time zone,terms_version:text' then
    raise exception 'ASSERT: missing onboarding/consent columns (%)', columns_layout;
  end if;

  select pg_get_constraintdef(oid) into constraint_definition
  from pg_constraint
  where conrelid = 'public.profiles'::regclass
    and conname = 'profiles_username_format_check';

  if constraint_definition is null then
    raise exception 'ASSERT: profiles_username_format_check is missing';
  end if;
  if position('{1,32}' in constraint_definition) = 0 then
    raise exception 'ASSERT: the username check must allow 1–32 characters (%)', constraint_definition;
  end if;
  if position('{3,32}' in constraint_definition) > 0 then
    raise exception 'ASSERT: the old 3-character minimum is still in the check (%)', constraint_definition;
  end if;
  if position('lower(username)' in constraint_definition) = 0 then
    raise exception 'ASSERT: the check must require lower-case usernames (%)', constraint_definition;
  end if;

  select exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'profiles_username_lower_idx'
  ) into has_index;
  if not has_index then
    raise exception 'ASSERT: the case-insensitive unique index is missing';
  end if;

  if not (select relrowsecurity from pg_class where oid = 'public.username_registry'::regclass) then
    raise exception 'ASSERT: row level security must be enabled on the registry';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.username_registry_audit'::regclass) then
    raise exception 'ASSERT: row level security must be enabled on the audit log';
  end if;

  if has_table_privilege('anon', 'public.username_registry', 'SELECT')
     or has_table_privilege('authenticated', 'public.username_registry', 'SELECT')
     or has_table_privilege('authenticated', 'public.username_registry', 'INSERT')
     or has_table_privilege('authenticated', 'public.username_registry', 'UPDATE')
     or has_table_privilege('authenticated', 'public.username_registry', 'DELETE') then
    raise exception 'ASSERT: no client role may touch the registry directly';
  end if;

  if has_table_privilege('anon', 'public.username_registry_audit', 'SELECT')
     or has_table_privilege('authenticated', 'public.username_registry_audit', 'SELECT')
     or has_table_privilege('authenticated', 'public.username_registry_audit', 'UPDATE')
     or has_table_privilege('authenticated', 'public.username_registry_audit', 'DELETE') then
    raise exception 'ASSERT: the audit log must not be reachable from a client role';
  end if;

  if (select count(*) from pg_policies
      where schemaname = 'public'
        and tablename in ('username_registry', 'username_registry_audit')
        and 'authenticated' = any(roles)) <> 0 then
    raise exception 'ASSERT: no policy may grant authenticated access to the registry or the audit log';
  end if;

  if not has_function_privilege('authenticated', 'public.aani_username_status(text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.aani_claim_username(text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.aani_complete_onboarding(text,text,date,text,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.aani_my_onboarding_state()', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the registry and onboarding functions';
  end if;

  if has_function_privilege('anon', 'public.aani_claim_username(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_complete_onboarding(text,text,date,text,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_my_onboarding_state()', 'EXECUTE') then
    raise exception 'ASSERT: anon must not claim usernames nor complete onboarding';
  end if;

  -- الحارس يعمل بسياق المستدعي: داخل definer لا يتحقق شرط current_user أبداً.
  if (select p.prosecdef from pg_proc p
      where p.oid = 'public.aani_profiles_onboarding_guard()'::regprocedure) then
    raise exception 'ASSERT: the onboarding guard must be SECURITY INVOKER (current_user is the caller)';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.profiles'::regclass
      and tgname = 'aani_profiles_onboarding_guard_trg'
      and not tgisinternal
      and (tgtype & 1) = 1
      and (tgtype & 2) = 2
      and (tgtype & 16) = 16
  ) then
    raise exception 'ASSERT: the onboarding guard must stay a BEFORE UPDATE ROW trigger';
  end if;
end $$;

-- =====================================================================
-- 2) التهيئة: الأسماء القائمة محفوظة ومُسجَّلة، والحسابات القائمة مكتملة
-- =====================================================================
do $$
declare
  claimed integer;
begin
  if exists (select 1 from public.profiles where onboarding_completed_at is null) then
    raise exception 'ASSERT: existing accounts must not be asked to sign up again';
  end if;

  if exists (select 1 from public.profiles where username <> lower(username)) then
    raise exception 'ASSERT: existing usernames must be lower-cased, never renamed to another person';
  end if;

  if (select username from public.profiles where id = '11111111-1111-1111-1111-111111111111') <> 'a' then
    raise exception 'ASSERT: a one-character username must survive the migration';
  end if;

  select count(*) into claimed from public.username_registry where state = 'claimed';
  if claimed <> 3 then
    raise exception 'ASSERT: every existing username must be registered as claimed (got %)', claimed;
  end if;

  if exists (
    select 1 from public.profiles as profile
    left join public.username_registry as registry
      on registry.username = profile.username and registry.user_id = profile.id
    where registry.username is null
  ) then
    raise exception 'ASSERT: every existing username must have a registry row owned by its account';
  end if;
end $$;

-- =====================================================================
-- 3) الأسماء المقبولة: محرف واحد، رقم واحد، حرفان، رقمان، ثلاثة أرقام،
--    20 رقماً، 20 حرفاً، مختلط — والأحرف الكبيرة تُخزَّن صغيرة
-- =====================================================================
do $$
declare
  account_a constant uuid := '11111111-1111-1111-1111-111111111111';
  candidate text;
  stored text;
begin
  foreach candidate in array array[
    'x',
    '7',
    'ab',
    '12',
    '123',
    '12345678901234567890',
    'abcdefghijklmnopqrst',
    'a1.b_2',
    repeat('z', 32)
  ] loop
    update public.profiles set username = candidate where id = account_a;
    select username into stored from public.profiles where id = account_a;
    if stored is distinct from candidate then
      raise exception 'ASSERT: % must be accepted as a username (stored %)', candidate, stored;
    end if;
  end loop;

  update public.profiles set username = 'MiXeD' where id = account_a;
  select username into stored from public.profiles where id = account_a;
  if stored is distinct from 'mixed' then
    raise exception 'ASSERT: usernames must be stored lower-case (got %)', stored;
  end if;

  update public.profiles set username = 'a' where id = account_a;
end $$;

-- =====================================================================
-- 4) الأسماء المرفوضة: مسافة، محرف غير مسموح، عربي، أكثر من 32
-- =====================================================================
do $$
declare
  account_a constant uuid := '11111111-1111-1111-1111-111111111111';
  candidate text;
  rejected boolean;
begin
  foreach candidate in array array[
    'a b',
    'user-name',
    'user@name',
    'مستخدم',
    repeat('x', 33),
    ' '
  ] loop
    rejected := false;
    begin
      update public.profiles set username = candidate where id = account_a;
    exception
      when check_violation or invalid_parameter_value or not_null_violation then
        rejected := true;
    end;
    if not rejected then
      raise exception 'ASSERT: % must be refused as a username', candidate;
    end if;
  end loop;

  -- المسافة الطرفية تُطبَّع (تُحذف) ولا تُنشئ اسماً ثانياً.
  update public.profiles set username = '  user  ' where id = account_a;
  select username into candidate from public.profiles where id = account_a;
  if candidate is distinct from 'user' then
    raise exception 'ASSERT: surrounding spaces must be trimmed (got %)', candidate;
  end if;

  update public.profiles set username = 'a' where id = account_a;
  select username into candidate from public.profiles where id = account_a;
  if candidate <> 'a' then
    raise exception 'ASSERT: a refused username must not change the stored one (got %)', candidate;
  end if;
end $$;

-- =====================================================================
-- 5) التفرد بلا حساسية لحالة الأحرف + المطالبة الذرية (لا اسم مزدوج)
-- =====================================================================
do $$
declare
  account_a constant uuid := '11111111-1111-1111-1111-111111111111';
  account_b constant uuid := '22222222-2222-2222-2222-222222222222';
begin
  -- B يحاول أخذ اسم A بأحرف كبيرة.
  begin
    update public.profiles set username = 'A' where id = account_b;
    raise exception 'ASSERT: a duplicate username (different case) must be refused';
  exception
    when unique_violation then null;
  end;

  -- مطالبتان متتاليتان لنفس الاسم الحرّ: الثانية تفشل.
  perform set_config('request.jwt.claim.sub', account_a::text, false);
  if public.aani_claim_username('race.name') <> 'race.name' then
    raise exception 'ASSERT: the first claim must succeed';
  end if;

  perform set_config('request.jwt.claim.sub', account_b::text, false);
  begin
    perform public.aani_claim_username('race.name');
    raise exception 'ASSERT: the second claim of the same username must fail';
  exception
    when unique_violation then null;
  end;

  -- صاحب الاسم الحالي يحتفظ به.
  perform set_config('request.jwt.claim.sub', account_a::text, false);
  if public.aani_claim_username('race.name') <> 'race.name' then
    raise exception 'ASSERT: the owner must keep its own username';
  end if;
  if public.aani_username_status('race.name') <> 'self' then
    raise exception 'ASSERT: the owner must see its own username as self';
  end if;

  perform set_config('request.jwt.claim.sub', account_b::text, false);
  if public.aani_username_status('race.name') <> 'claimed' then
    raise exception 'ASSERT: another account must see the username as claimed';
  end if;
end $$;

-- =====================================================================
-- 6) المحجوز والممنوع: لا مطالبة ولا تجاوز، وانتهاء الحجز يُتيح
-- =====================================================================
do $$
declare
  account_a constant uuid := '11111111-1111-1111-1111-111111111111';
begin
  insert into public.username_registry (username, state, actor_kind, reason)
  values ('vip', 'reserved', 'admin', 'reserved for a brand account')
  on conflict (username) do update set state = 'reserved', user_id = null;

  insert into public.username_registry (username, state, actor_kind, reason)
  values ('banned', 'blocked', 'admin', 'blocked by policy')
  on conflict (username) do update set state = 'blocked', user_id = null;

  perform set_config('request.jwt.claim.sub', account_a::text, false);

  if public.aani_username_status('vip') <> 'reserved' then
    raise exception 'ASSERT: a reserved username must be reported as reserved';
  end if;
  if public.aani_username_status('banned') <> 'blocked' then
    raise exception 'ASSERT: a blocked username must be reported as blocked';
  end if;

  begin
    perform public.aani_claim_username('vip');
    raise exception 'ASSERT: a reserved username must not be claimed';
  exception
    when insufficient_privilege then null;
  end;

  begin
    perform public.aani_claim_username('banned');
    raise exception 'ASSERT: a blocked username must not be claimed';
  exception
    when insufficient_privilege then null;
  end;

  -- حجز مؤقت منتهٍ: الاسم متاح من جديد.
  update public.username_registry set reserved_until = now() - interval '1 day' where username = 'vip';
  if public.aani_username_status('vip') <> 'available' then
    raise exception 'ASSERT: an expired reservation must free the username';
  end if;
  update public.username_registry set reserved_until = null where username = 'vip';

  if public.aani_username_status('free.name') <> 'available' then
    raise exception 'ASSERT: an unused username must be reported as available';
  end if;
  if public.aani_username_status('a b') <> 'invalid' then
    raise exception 'ASSERT: an invalid username must be reported as invalid';
  end if;
end $$;

-- =====================================================================
-- 7) لا تجاوز من REST: المستخدم العادي لا يكتب الاسم المحجوز/الممنوع ولا
--    أعمدة الموافقة، ولا يقرأ السجل ولا التدقيق
-- =====================================================================
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
set role authenticated;

do $$
begin
  begin
    update public.profiles set username = 'vip' where id = auth.uid();
    raise exception 'ASSERT: a direct update must not bypass a reservation';
  exception
    when insufficient_privilege then null;
  end;

  begin
    update public.profiles set username = 'banned' where id = auth.uid();
    raise exception 'ASSERT: a direct update must not bypass a block';
  exception
    when insufficient_privilege then null;
  end;

  begin
    update public.profiles set username = 'user.b' where id = auth.uid();
    raise exception 'ASSERT: a direct update must not take another account username';
  exception
    when unique_violation then null;
  end;

  begin
    perform 1 from public.username_registry limit 1;
    raise exception 'ASSERT: authenticated must not read the registry';
  exception
    when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.username_registry_audit limit 1;
    raise exception 'ASSERT: authenticated must not read the audit log';
  exception
    when insufficient_privilege then null;
  end;

  begin
    update public.profiles set onboarding_completed_at = now() where id = auth.uid();
    raise exception 'ASSERT: onboarding_completed_at must not be writable directly';
  exception
    when insufficient_privilege then null;
  end;

  begin
    update public.profiles set terms_accepted_at = now() where id = auth.uid();
    raise exception 'ASSERT: terms_accepted_at must not be writable directly';
  exception
    when insufficient_privilege then null;
  end;
end $$;

reset role;

-- =====================================================================
-- 7ب) الحارس نفسه هو المانع: منح الأعمدة المؤقت لا يفتح الكتابة، والإكمال
--     ينجح من دور authenticated، والموافقة ووقت الإكمال لا يُزوَّران مباشرة.
-- =====================================================================
-- يمنح المالك أعمدة الموافقة مؤقتاً: لو كان الرفض من غياب المنح لما أثبت
-- الاختبار شيئاً عن المشغّل. يُسحب المنح في نهاية القسم فيعود شكل الترحيل.
insert into auth.users (id, email) values
  ('55555555-5555-5555-5555-555555555555', 'd@example.com')
on conflict (id) do nothing;

grant update (onboarding_completed_at, terms_accepted_at, terms_version)
  on table public.profiles to authenticated;

select set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', false);
set role authenticated;

do $$
declare
  account_d constant uuid := '55555555-5555-5555-5555-555555555555';
  guard_call constant text := 'aani_complete_onboarding';
  v_column text;
  v_message text;
  v_rejected boolean;
begin
  -- (أ) الإكمال ينجح من دور العميل: الدالة definer، فـcurrent_user داخلها مالكها.
  if public.aani_complete_onboarding(
       'd1', 'Account D', date '1991-02-03', 'male', 'aani-terms-2026-11') <> 'd1' then
    raise exception 'ASSERT: an authenticated completion must succeed';
  end if;

  -- (ب) كل عمود من أعمدة الموافقة: الوصول إلى المشغّل يُرفض برسالته لا بمنح.
  foreach v_column in array array[
    'onboarding_completed_at', 'terms_accepted_at', 'terms_version'
  ] loop
    v_rejected := false;
    v_message := null;
    begin
      update public.profiles
      set onboarding_completed_at =
            case when v_column = 'onboarding_completed_at'
                 then now() + interval '1 day'
                 else onboarding_completed_at end,
          terms_accepted_at =
            case when v_column = 'terms_accepted_at'
                 then now() + interval '2 days'
                 else terms_accepted_at end,
          terms_version =
            case when v_column = 'terms_version'
                 then 'forged-terms'
                 else terms_version end
      where id = account_d;
    exception
      when insufficient_privilege then
        v_rejected := true;
        get stacked diagnostics v_message = message_text;
    end;

    if not v_rejected then
      raise exception 'ASSERT: the guard must refuse a direct write of %', v_column;
    end if;
    if v_message is null or strpos(v_message, guard_call) = 0 then
      raise exception 'ASSERT: % must be refused by the onboarding guard (got %)',
        v_column, v_message;
    end if;
  end loop;

  -- (ج) التحديث العادي يبقى مسموحاً: الحارس يقيّد أعمدة الموافقة وحدها.
  update public.profiles set full_name = 'Account D confirmed' where id = account_d;

  if (select count(*) from public.aani_my_onboarding_state()) <> 1 then
    raise exception 'ASSERT: the onboarding state must stay readable by its owner';
  end if;
end $$;

reset role;

do $$
declare
  account_d constant uuid := '55555555-5555-5555-5555-555555555555';
  v_completed timestamptz;
  v_consented timestamptz;
  v_version text;
  v_full_name text;
begin
  select onboarding_completed_at, terms_accepted_at, terms_version, full_name
    into v_completed, v_consented, v_version, v_full_name
  from public.profiles
  where id = account_d;

  if v_completed is null or v_consented is null then
    raise exception 'ASSERT: the completion must record the onboarding and consent times';
  end if;
  if v_version is distinct from 'aani-terms-2026-11' then
    raise exception 'ASSERT: the consent version must not be forgeable (got %)', v_version;
  end if;
  if v_completed > now() or v_consented > now() then
    raise exception 'ASSERT: a refused direct write must leave the consent record unchanged';
  end if;
  if v_full_name is distinct from 'Account D confirmed' then
    raise exception 'ASSERT: a normal profile update must still succeed';
  end if;
end $$;

-- إعادة المنح إلى شكل الترحيل: لا منح مؤقت يبقى بعد الاختبار.
revoke update (onboarding_completed_at, terms_accepted_at, terms_version)
  on table public.profiles from authenticated;

do $$
begin
  if has_column_privilege('authenticated', 'public.profiles', 'onboarding_completed_at', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'terms_accepted_at', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'terms_version', 'UPDATE') then
    raise exception 'ASSERT: the temporary consent-column grant must be revoked';
  end if;
end $$;

-- =====================================================================
-- 7ج) الإصلاح التصحيحي 20271202000000 على حالة الإنتاج الفعلية:
--     الحارس definer، وUPDATE على مستوى الجدول لـanon وauthenticated.
-- =====================================================================
-- يثبت أن الترحيل التصحيحي يحوّل التعريف إلى invoker ويمنع التزوير، وأنه لا
-- يمس أي منح أو RLS أو سياسة، وأن الاختبار يعيد الحالة إلى ما كانت عليه.

create or replace temp view aani_profiles_state as
select jsonb_build_object(
  'table_anon', has_table_privilege('anon', 'public.profiles', 'UPDATE'),
  'table_authenticated', has_table_privilege('authenticated', 'public.profiles', 'UPDATE'),
  'columns_anon', (
    select coalesce(jsonb_agg(a.attname order by a.attname), '[]'::jsonb)
    from pg_attribute a
    where a.attrelid = 'public.profiles'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege('anon', 'public.profiles', a.attname::text, 'UPDATE')
  ),
  'columns_authenticated', (
    select coalesce(jsonb_agg(a.attname order by a.attname), '[]'::jsonb)
    from pg_attribute a
    where a.attrelid = 'public.profiles'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege('authenticated', 'public.profiles', a.attname::text, 'UPDATE')
  ),
  'policies', (
    select coalesce(
      jsonb_agg(p.policyname || ':' || p.cmd || ':' || array_to_string(p.roles, ',')
                order by p.policyname),
      '[]'::jsonb)
    from pg_policies p
    where p.schemaname = 'public' and p.tablename = 'profiles'
  )
) as state;

create temp table if not exists aani_profiles_state_log (
  label text primary key,
  state jsonb not null
);

insert into aani_profiles_state_log values ('initial', (select state from aani_profiles_state))
on conflict (label) do update set state = excluded.state;

-- منح الإنتاج: UPDATE على الجدول نفسه، لا على أعمدة فقط.
grant update on table public.profiles to anon, authenticated;

-- تعريف الإنتاج قبل الإصلاح: definer، فشرط current_user لا يتحقق أبداً.
create or replace function public.aani_profiles_onboarding_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if new.onboarding_completed_at is distinct from old.onboarding_completed_at then
      raise exception 'onboarding_completed_at changes only through aani_complete_onboarding'
        using errcode = '42501';
    end if;
    if new.terms_accepted_at is distinct from old.terms_accepted_at
       or new.terms_version is distinct from old.terms_version then
      raise exception 'the consent record changes only through aani_complete_onboarding'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

insert into aani_profiles_state_log values ('baseline', (select state from aani_profiles_state))
on conflict (label) do update set state = excluded.state;

do $$
begin
  if (select p.prosecdef from pg_proc p
      where p.oid = 'public.aani_profiles_onboarding_guard()'::regprocedure) is not true then
    raise exception 'ASSERT: the production definer guard must be simulated before the fix';
  end if;
end $$;

-- الترحيل التصحيحي نفسه، مرتين: الأولى تصلح، والثانية تثبت idempotency.
\i artifacts/aani-social/supabase/migrations/20271202000000_fix_onboarding_guard_security_context.sql
\i artifacts/aani-social/supabase/migrations/20271202000000_fix_onboarding_guard_security_context.sql

insert into aani_profiles_state_log values ('fixed', (select state from aani_profiles_state))
on conflict (label) do update set state = excluded.state;

do $$
declare
  v_baseline jsonb;
  v_fixed jsonb;
  v_args text;
  v_rettype text;
begin
  select state into v_baseline from aani_profiles_state_log where label = 'baseline';
  select state into v_fixed from aani_profiles_state_log where label = 'fixed';

  if (select p.prosecdef from pg_proc p
      where p.oid = 'public.aani_profiles_onboarding_guard()'::regprocedure) then
    raise exception 'ASSERT: the corrective migration must make the guard SECURITY INVOKER';
  end if;

  select pg_get_function_identity_arguments(p.oid), pg_get_function_result(p.oid)
    into v_args, v_rettype
  from pg_proc p
  where p.oid = 'public.aani_profiles_onboarding_guard()'::regprocedure;

  if v_args is distinct from '' then
    raise exception 'ASSERT: the guard must stay argument-free (got %)', v_args;
  end if;
  if v_rettype is distinct from 'trigger' then
    raise exception 'ASSERT: the guard must stay a trigger function (got %)', v_rettype;
  end if;

  if not exists (
    select 1
    from pg_proc p
    cross join lateral unnest(p.proconfig) as cfg(value)
    where p.oid = 'public.aani_profiles_onboarding_guard()'::regprocedure
      and cfg.value ~ '^search_path=(""|)$'
  ) then
    raise exception 'ASSERT: the guard must keep an empty search_path (proconfig: %)',
      (select array_to_string(p.proconfig, ',') from pg_proc p
        where p.oid = 'public.aani_profiles_onboarding_guard()'::regprocedure);
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.profiles'::regclass
      and tgname = 'aani_profiles_onboarding_guard_trg'
      and not tgisinternal
      and (tgtype & 1) = 1
      and (tgtype & 2) = 2
      and (tgtype & 16) = 16
  ) then
    raise exception 'ASSERT: the guard must stay a BEFORE UPDATE ROW trigger';
  end if;

  if v_fixed is distinct from v_baseline then
    raise exception 'ASSERT: the corrective migration must not change grants or policies (% vs %)',
      v_baseline, v_fixed;
  end if;

  if (select p.prosrc from pg_proc p
      where p.oid = 'public.aani_profiles_onboarding_guard()'::regprocedure)
     not like '%current_user in (''anon'', ''authenticated'')%' then
    raise exception 'ASSERT: the guard must keep checking both client roles';
  end if;
end $$;

-- (أ) الإكمال من دور العميل ينجح رغم منح الجدول الكامل: الدالة definer.
insert into auth.users (id, email) values
  ('66666666-6666-6666-6666-666666666666', 'e@example.com')
on conflict (id) do nothing;

select set_config('request.jwt.claim.sub', '66666666-6666-6666-6666-666666666666', false);
set role authenticated;

do $$
declare
  account_e constant uuid := '66666666-6666-6666-6666-666666666666';
  guard_call constant text := 'aani_complete_onboarding';
  v_column text;
  v_message text;
  v_rejected boolean;
begin
  if public.aani_complete_onboarding(
       'e1', 'Account E', date '1992-03-04', 'female', 'aani-terms-2026-11') <> 'e1' then
    raise exception 'ASSERT: an authenticated completion must succeed with table-level UPDATE';
  end if;

  -- (ب) أعمدة الموافقة الثلاثة تُرفض من الحارس، لا من غياب المنح.
  foreach v_column in array array[
    'onboarding_completed_at', 'terms_accepted_at', 'terms_version'
  ] loop
    v_rejected := false;
    v_message := null;
    begin
      update public.profiles
      set onboarding_completed_at =
            case when v_column = 'onboarding_completed_at'
                 then now() + interval '3 days' else onboarding_completed_at end,
          terms_accepted_at =
            case when v_column = 'terms_accepted_at'
                 then now() + interval '4 days' else terms_accepted_at end,
          terms_version =
            case when v_column = 'terms_version'
                 then 'forged-with-grant' else terms_version end
      where id = account_e;
    exception
      when insufficient_privilege then
        v_rejected := true;
        get stacked diagnostics v_message = message_text;
    end;

    if not v_rejected then
      raise exception 'ASSERT: the guard must refuse % even with table-level UPDATE', v_column;
    end if;
    if v_message is null or strpos(v_message, guard_call) = 0 then
      raise exception 'ASSERT: % must fail in the guard, not in the grants (got %)',
        v_column, v_message;
    end if;
  end loop;

  -- (ج) تحديث حقول الملف العادية يبقى مسموحاً.
  update public.profiles set full_name = 'Account E confirmed' where id = account_e;
end $$;

reset role;

-- (د) anon: بلا سياسة تصل إليه لا صف، فلا يصل إلى المشغّل ولا يتغير شيء.
--     (بلا WHERE: لا يحتاج SELECT على أي عمود، والمنع هنا من RLS لا من المنح.)
select set_config('request.jwt.claim.sub', '', false);
set role anon;

do $$
declare
  v_rows integer := -1;
  v_denied boolean := false;
begin
  begin
    update public.profiles set terms_version = 'forged-anon';
    get diagnostics v_rows = row_count;
  exception
    when insufficient_privilege then
      v_denied := true;
  end;

  if not v_denied and v_rows <> 0 then
    raise exception 'ASSERT: anon must not change a profile row without a policy (got %)', v_rows;
  end if;
end $$;

reset role;

-- (هـ) سياسة اختبار مؤقتة في قاعدة الاختبار وحدها حتى يصل تحديث anon إلى
--      المشغّل؛ تُحذف فوراً، ويُثبت في النهاية أن السياسات عادت كما كانت.
drop policy if exists aani_test_anon_profiles_update on public.profiles;
create policy aani_test_anon_profiles_update on public.profiles
  for update to anon using (true) with check (true);

set role anon;

do $$
declare
  v_rejected boolean := false;
  v_message text;
begin
  begin
    update public.profiles set terms_version = 'forged-anon';
  exception
    when insufficient_privilege then
      v_rejected := true;
      get stacked diagnostics v_message = message_text;
  end;

  if not v_rejected then
    raise exception 'ASSERT: the guard must refuse a direct write from anon';
  end if;
  if v_message is null or strpos(v_message, 'aani_complete_onboarding') = 0 then
    raise exception 'ASSERT: the anon refusal must come from the guard (got %)', v_message;
  end if;
end $$;

reset role;

drop policy if exists aani_test_anon_profiles_update on public.profiles;

-- (و) إعادة الحالة: سحب منح الجدول المؤقتة، ثم إعادة منح الأعمدة التي كانت في
--      اللقطة الأولى (سحب منح الجدول يسحب معه منح الأعمدة). لا شيء مفترض هنا:
--      ما كان في البداية يعود كما كان، واللقطة النهائية تتحقق من ذلك.
revoke update on table public.profiles from anon, authenticated;

do $$
declare
  v_role text;
  v_columns jsonb;
  v_list text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    select state -> case when v_role = 'anon' then 'columns_anon' else 'columns_authenticated' end
      into v_columns
    from aani_profiles_state_log
    where label = 'initial';

    if v_columns is not null and jsonb_array_length(v_columns) > 0 then
      select string_agg(quote_ident(value), ', ')
        into v_list
      from jsonb_array_elements_text(v_columns) as value;

      execute format('grant update (%s) on public.profiles to %I', v_list, v_role);
    end if;
  end loop;
end $$;

insert into aani_profiles_state_log values ('final', (select state from aani_profiles_state))
on conflict (label) do update set state = excluded.state;

do $$
declare
  account_e constant uuid := '66666666-6666-6666-6666-666666666666';
  v_initial jsonb;
  v_final jsonb;
  v_completed timestamptz;
  v_consented timestamptz;
  v_version text;
  v_full_name text;
begin
  select state into v_initial from aani_profiles_state_log where label = 'initial';
  select state into v_final from aani_profiles_state_log where label = 'final';

  if v_final is distinct from v_initial then
    raise exception 'ASSERT: the test must restore grants and policies (% vs %)',
      v_initial, v_final;
  end if;

  select onboarding_completed_at, terms_accepted_at, terms_version, full_name
    into v_completed, v_consented, v_version, v_full_name
  from public.profiles
  where id = account_e;

  if v_completed is null or v_consented is null then
    raise exception 'ASSERT: the completion must record the consent and onboarding times';
  end if;
  if v_version is distinct from 'aani-terms-2026-11' then
    raise exception 'ASSERT: no direct write may forge the consent version (got %)', v_version;
  end if;
  if v_full_name is distinct from 'Account E confirmed' then
    raise exception 'ASSERT: a normal profile update must persist';
  end if;
end $$;

-- =====================================================================
-- 8) إكمال التسجيل: الموافقة إلزامية وتسجّل وقتها، والجنس صريح،
--    والاسم يُطالب به، وحالة الإكمال تُقرأ لصاحبها
-- =====================================================================
do $$
declare
  account_c constant uuid := '33333333-3333-3333-3333-333333333333';
  completed_at timestamptz;
  consented_at timestamptz;
  stored_version text;
  rejected boolean;
begin
  perform set_config('request.jwt.claim.sub', account_c::text, false);

  -- بلا موافقة: رفض.
  rejected := false;
  begin
    perform public.aani_complete_onboarding('c1', 'Account C', date '1990-05-06', 'female', '');
  exception
    when invalid_parameter_value then rejected := true;
  end;
  if not rejected then
    raise exception 'ASSERT: a completion without consent must be refused';
  end if;

  -- بلا جنس صريح: رفض.
  rejected := false;
  begin
    perform public.aani_complete_onboarding('c1', 'Account C', date '1990-05-06', null, 'aani-terms-2026-11');
  exception
    when invalid_parameter_value then rejected := true;
  end;
  if not rejected then
    raise exception 'ASSERT: a completion without an explicit gender must be refused';
  end if;

  -- تاريخ ميلاد غير صالح: رفض.
  rejected := false;
  begin
    perform public.aani_complete_onboarding('c1', 'Account C', current_date + 1, 'female', 'aani-terms-2026-11');
  exception
    when invalid_parameter_value then rejected := true;
  end;
  if not rejected then
    raise exception 'ASSERT: a future birth date must be refused';
  end if;

  if public.aani_complete_onboarding('c1', 'Account C', date '1990-05-06', 'female', 'aani-terms-2026-11') <> 'c1' then
    raise exception 'ASSERT: a valid completion must claim the username';
  end if;

  select onboarding_completed_at, terms_accepted_at, terms_version
    into completed_at, consented_at, stored_version
  from public.profiles
  where id = account_c;

  if completed_at is null then
    raise exception 'ASSERT: completion must record onboarding_completed_at';
  end if;
  if consented_at is null or stored_version <> 'aani-terms-2026-11' then
    raise exception 'ASSERT: completion must record the consent time and version';
  end if;

  if (select username from public.profiles where id = account_c) <> 'c1' then
    raise exception 'ASSERT: completion must store the claimed username';
  end if;
  if (select full_name from public.profiles where id = account_c) <> 'Account C' then
    raise exception 'ASSERT: completion must store the full name';
  end if;
  if (select birth_date from public.profiles where id = account_c) <> date '1990-05-06' then
    raise exception 'ASSERT: completion must store birth_date';
  end if;
  if (select gender from public.profiles where id = account_c) <> 'female' then
    raise exception 'ASSERT: completion must store an explicit gender';
  end if;
  if (select state from public.username_registry where username = 'c1') is distinct from 'claimed' then
    raise exception 'ASSERT: the claimed username must be registered as claimed';
  end if;
  if (select username from public.aani_my_onboarding_state()) is distinct from 'c1' then
    raise exception 'ASSERT: the onboarding state must be readable by its owner';
  end if;
end $$;

-- =====================================================================
-- 9) سجل التدقيق: مطالبة وإتاحة مسجّلتان مع من فعلهما
-- =====================================================================
do $$
begin
  if not exists (
    select 1 from public.username_registry_audit
    where new_state = 'claimed' and actor_kind = 'system'
  ) then
    raise exception 'ASSERT: claims must be audited';
  end if;

  if not exists (
    select 1 from public.username_registry_audit
    where new_state = 'available' and reason like '%rename%'
  ) then
    raise exception 'ASSERT: releasing a username on rename must be audited';
  end if;

  if not exists (
    select 1 from public.username_registry_audit
    where username = 'c1' and new_user_id = '33333333-3333-3333-3333-333333333333'
  ) then
    raise exception 'ASSERT: the audit entry must record the owning account';
  end if;
end $$;

-- =====================================================================
-- 10) إعادة تطبيق الترحيل لا تُكمل حساباً جديداً (التهيئة مرة واحدة)
-- =====================================================================
insert into auth.users (id, email)
values ('44444444-4444-4444-4444-444444444444', 'late@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name)
values ('44444444-4444-4444-4444-444444444444', 'late', 'Late Account')
on conflict (id) do nothing;

\i artifacts/aani-social/supabase/migrations/20270314000000_profile_onboarding_and_username_registry.sql

do $$
begin
  if (select onboarding_completed_at from public.profiles
      where id = '44444444-4444-4444-4444-444444444444') is not null then
    raise exception 'ASSERT: re-applying the migration must not grandfather a new account';
  end if;
end $$;

-- =====================================================================
-- 11) حذف الحساب يُحرّر اسمه (سجل الاسم يُحذف معه، فلا اسم مملوك لحساب
--     محذوف، ولا يفشل الحذف على قيد username_registry_claim_shape)
-- =====================================================================
delete from auth.users where id = '44444444-4444-4444-4444-444444444444';

do $$
begin
  if exists (select 1 from public.profiles where id = '44444444-4444-4444-4444-444444444444') then
    raise exception 'ASSERT: deleting the account must delete its profile';
  end if;
  if exists (select 1 from public.username_registry where username = 'late') then
    raise exception 'ASSERT: deleting the account must free its username';
  end if;
end $$;

\echo 'username_registry_onboarding: all assertions passed'
