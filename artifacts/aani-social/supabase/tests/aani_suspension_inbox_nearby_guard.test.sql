\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- حارس التعطيل على صندوق الرسائل والأشخاص القريبين — PostgreSQL فقط.
--
-- يثبت أن الترحيل 20271213000000:
--   1) يحفظ التوقيع والأعمدة والقيم الافتراضية والصلاحيات،
--   2) يضع aani_assert_not_suspended() قبل أي قراءة،
--   3) يُبقي الدالتين تعملان للحساب الطبيعي،
--   4) يرفض الحساب المعطّل ب42501، ثم يعود العمل بعد رفع التعطيل،
--   5) قابل لإعادة التطبيق بلا ازدواج (يشغّله CI مرتين).
-- لا Supabase ولا شبكة ولا سرّ: الأدوار والجداول من مخطط الاختبار المصغّر.
-- =====================================================================

-- 0) إعادة ضبط البيانات (قابل لإعادة التنفيذ)
truncate table
  public.aani_admin_suspensions,
  public.message_hides,
  public.messages,
  public.user_blocks,
  public.profiles;

insert into public.profiles
  (id, username, full_name, display_name, avatar_url, city, city_key, show_city, is_nearby_visible, is_deactivated, created_at)
values
  ('00000000-0000-4000-8000-000000000001', 'u1', 'U1', 'U1', null, 'الرياض', 'riyadh', true, true, false, '2027-01-01T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000002', 'u2', 'U2', 'U2', null, 'الرياض', 'riyadh', true, true, false, '2027-01-02T00:00:00Z'),
  ('00000000-0000-4000-8000-000000000003', 'u3', 'U3', 'U3', null, 'جدة', 'jeddah', true, true, false, '2027-01-03T00:00:00Z');

-- رسالة غير مقروءة من u2 إلى u1 (ملخص واحد، عدّاد واحد).
insert into public.messages (id, sender_id, recipient_id, content, created_at)
values
  ('00000000-0000-4000-8000-0000000000a1',
   '00000000-0000-4000-8000-000000000002',
   '00000000-0000-4000-8000-000000000001',
   'مرحبا', '2027-01-05T10:00:00Z');

-- =====================================================================
-- 1) التوقيع والأعمدة والقيم الافتراضية والصلاحيات
-- =====================================================================
do $$
declare
  v_columns text;
  v_out text;
begin
  -- (1.1) التوقيع (الوسائط بالاسم والنوع) لم يتغير
  if pg_get_function_identity_arguments(
       'public.aani_get_messages_inbox_summaries(jsonb, timestamptz)'::regprocedure
     ) <> 'p_read_at_by_contact jsonb, p_request_tab_read_at timestamp with time zone' then
    raise exception 'ASSERT: inbox summary signature changed';
  end if;

  if pg_get_function_identity_arguments('public.aani_nearby_people(integer)'::regprocedure)
     <> 'p_limit integer' then
    raise exception 'ASSERT: nearby people signature changed';
  end if;

  -- (1.2) القيم الافتراضية محفوظة
  v_columns := pg_get_function_arguments(
    'public.aani_get_messages_inbox_summaries(jsonb, timestamptz)'::regprocedure
  );
  if position('p_read_at_by_contact jsonb DEFAULT' in v_columns) = 0
     or position('p_request_tab_read_at timestamp with time zone DEFAULT' in v_columns) = 0 then
    raise exception 'ASSERT: inbox summary defaults were lost';
  end if;
  if position('DEFAULT' in pg_get_function_arguments('public.aani_nearby_people(integer)'::regprocedure)) = 0 then
    raise exception 'ASSERT: nearby people default limit was lost';
  end if;

  -- (1.3) أعمدة الإخراج بنفس الترتيب
  select string_agg(parameter_name || ':' || data_type, ',' order by ordinal_position)
    into v_out
  from information_schema.parameters
  where specific_schema = 'public'
    and specific_name in (
      select specific_name from information_schema.routines
      where routine_schema = 'public'
        and routine_name = 'aani_get_messages_inbox_summaries'
    )
    and parameter_mode = 'OUT';

  if v_out is distinct from 'contact_id:uuid,last_message:jsonb,unread_count:bigint' then
    raise exception 'ASSERT: inbox summary columns changed (%)', v_out;
  end if;

  select string_agg(parameter_name || ':' || data_type, ',' order by ordinal_position)
    into v_out
  from information_schema.parameters
  where specific_schema = 'public'
    and specific_name in (
      select specific_name from information_schema.routines
      where routine_schema = 'public'
        and routine_name = 'aani_nearby_people'
    )
    and parameter_mode = 'OUT';

  if v_out is distinct from 'id:uuid,username:text,full_name:text,display_name:text,avatar_url:text,city:text' then
    raise exception 'ASSERT: nearby people columns changed (%)', v_out;
  end if;

  -- (1.4) الصلاحيات: anon ممنوع، authenticated مسموح
  if has_function_privilege('anon', 'public.aani_get_messages_inbox_summaries(jsonb, timestamptz)', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_nearby_people(integer)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the guarded functions';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_get_messages_inbox_summaries(jsonb, timestamptz)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.aani_nearby_people(integer)', 'EXECUTE') then
    raise exception 'ASSERT: the normal account lost its execute privileges';
  end if;

  -- (1.5) SECURITY DEFINER مع search_path مثبت
  if exists (
    select 1
    from pg_proc as proc
    where proc.oid in (
      'public.aani_get_messages_inbox_summaries(jsonb, timestamptz)'::regprocedure,
      'public.aani_nearby_people(integer)'::regprocedure
    )
    and (
      proc.prosecdef is not true
      or cardinality(proc.proconfig) = 0
      or not (array_to_string(proc.proconfig, ',') ~ '^search_path=(""|)$')
    )
  ) then
    raise exception 'ASSERT: both functions must stay SECURITY DEFINER with a pinned search_path';
  end if;

  -- (1.6) الحارس أولاً، وقبل أي قراءة جدول
  v_columns := lower(pg_get_functiondef(
    'public.aani_get_messages_inbox_summaries(jsonb, timestamptz)'::regprocedure
  ));
  if position('aani_assert_not_suspended' in v_columns) = 0 then
    raise exception 'ASSERT: the inbox summary must call the suspension guard';
  end if;
  if position('aani_assert_not_suspended' in v_columns) > position('from public.messages' in v_columns) then
    raise exception 'ASSERT: the inbox summary must guard before reading messages';
  end if;

  v_columns := lower(pg_get_functiondef('public.aani_nearby_people(integer)'::regprocedure));
  if position('aani_assert_not_suspended' in v_columns) = 0 then
    raise exception 'ASSERT: nearby people must call the suspension guard';
  end if;
  if position('aani_assert_not_suspended' in v_columns) > position('from public.profiles' in v_columns) then
    raise exception 'ASSERT: nearby people must guard before reading profiles';
  end if;

  -- (1.7) لا نسخة داخلية بلا حارس
  if to_regprocedure('public.aani_get_messages_inbox_summaries__suspended_impl(jsonb, timestamptz)') is not null
     or to_regprocedure('public.aani_nearby_people__suspended_impl(integer)') is not null then
    raise exception 'ASSERT: the wrapper copies must be gone';
  end if;
end
$$;

-- =====================================================================
-- 2) الحساب الطبيعي: الدالتان تعملان
-- =====================================================================
do $$
declare
  v_nearby bigint;
  v_summaries bigint;
  v_contact uuid;
  v_unread bigint;
  v_last jsonb;
begin
  perform set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);

  select count(*) into v_nearby from public.aani_nearby_people(200);
  if v_nearby <> 1 then
    raise exception 'ASSERT: the normal account must see exactly one nearby account (got %)', v_nearby;
  end if;

  if exists (
    select 1 from public.aani_nearby_people(200) where id <> '00000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: nearby people returned an account outside the same city or the account itself';
  end if;

  select count(*) into v_summaries
  from public.aani_get_messages_inbox_summaries('{}'::jsonb, null);
  if v_summaries <> 1 then
    raise exception 'ASSERT: the normal account must get exactly one inbox summary (got %)', v_summaries;
  end if;

  select contact_id, unread_count, last_message
    into v_contact, v_unread, v_last
  from public.aani_get_messages_inbox_summaries('{}'::jsonb, null);

  if v_contact <> '00000000-0000-4000-8000-000000000002' then
    raise exception 'ASSERT: the inbox summary contact changed';
  end if;
  if v_unread <> 1 then
    raise exception 'ASSERT: the unread counter changed (got %)', v_unread;
  end if;
  if v_last ->> 'id' <> '00000000-0000-4000-8000-0000000000a1' then
    raise exception 'ASSERT: the inbox summary last message changed';
  end if;
end
$$;

-- =====================================================================
-- 3) الحساب المعطّل: رفض 42501 من الدالتين
-- =====================================================================
insert into public.aani_admin_suspensions (user_id, state, start_at)
values ('00000000-0000-4000-8000-000000000001', 'active', now());

do $$
declare
  v_allowed boolean;
begin
  perform set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);

  v_allowed := false;
  begin
    perform 1 from public.aani_nearby_people(200);
    v_allowed := true;
  exception when sqlstate '42501' then
    v_allowed := false;
  end;
  if v_allowed then
    raise exception 'ASSERT: a suspended account was allowed to list nearby people';
  end if;

  v_allowed := false;
  begin
    perform 1 from public.aani_get_messages_inbox_summaries('{}'::jsonb, null);
    v_allowed := true;
  exception when sqlstate '42501' then
    v_allowed := false;
  end;
  if v_allowed then
    raise exception 'ASSERT: a suspended account was allowed to read its inbox summaries';
  end if;
end
$$;

-- =====================================================================
-- 4) بعد رفع التعطيل يعود العمل (لا انحدار دائم)
-- =====================================================================
update public.aani_admin_suspensions
   set state = 'inactive'
 where user_id = '00000000-0000-4000-8000-000000000001';

do $$
declare
  v_nearby bigint;
  v_summaries bigint;
begin
  perform set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);

  select count(*) into v_nearby from public.aani_nearby_people(200);
  if v_nearby <> 1 then
    raise exception 'ASSERT: lifting the suspension must restore nearby people (got %)', v_nearby;
  end if;

  select count(*) into v_summaries
  from public.aani_get_messages_inbox_summaries('{}'::jsonb, null);
  if v_summaries <> 1 then
    raise exception 'ASSERT: lifting the suspension must restore the inbox summaries (got %)', v_summaries;
  end if;
end
$$;

-- =====================================================================
-- 5) حساب غير مصادَق: يبقى الرفض كما هو (42501)
-- =====================================================================
do $$
declare
  v_refused boolean;
begin
  perform set_config('aani.test_uid', '', false);

  v_refused := false;
  begin
    perform 1 from public.aani_get_messages_inbox_summaries('{}'::jsonb, null);
  exception when sqlstate '42501' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: an unauthenticated caller must still be refused';
  end if;
end
$$;

\echo 'suspension guard — inbox and nearby: all assertions passed'
