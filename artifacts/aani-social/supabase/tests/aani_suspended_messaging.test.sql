\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- منع مراسلة الحساب المعطّل (20271219000000) — PostgreSQL 17 فقط.
--
-- 1) العقد: aani_account_is_hidden(uuid) definer/STABLE/boolean/بحث_path
--    مثبّت، ولا يُستدعى من العميل، والحارسان موجودان على public.messages.
-- 2) حسابان نشطان: الرسالة تمرّ (لا تغيير لسلوك الحسابات النشطة).
-- 3) مُرسل معطّل: 42501 ولا صف.
-- 4) مستلم معطّل: 42501 ولا صف (في الاتجاهين).
-- 5) انتهاء مدة التعطيل: الرسالة تعود مسموحة (إعادة التفعيل).
-- 6) الصفوف القائمة لا تُمسّ، وتعديل النص من حساب معطّل مرفوض.
-- لا Supabase ولا شبكة.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) العقد والحارسان
-- ---------------------------------------------------------------------
do $$
declare
  v_proc record;
  v_trig integer;
begin
  if to_regprocedure('public.aani_account_is_hidden(uuid)') is null then
    raise exception 'ASSERT: aani_account_is_hidden(uuid) is missing';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = to_regprocedure('public.aani_account_is_hidden(uuid)');

  if v_proc.prosecdef is not true then
    raise exception 'ASSERT: the helper must be SECURITY DEFINER';
  end if;
  if v_proc.provolatile <> 's' then
    raise exception 'ASSERT: the helper must be STABLE';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: the helper must return boolean';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: the helper must pin search_path';
  end if;

  if has_function_privilege('anon', 'public.aani_account_is_hidden(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.aani_account_is_hidden(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: the helper must not be client-callable';
  end if;

  select count(*) into v_trig
  from pg_trigger
  where tgrelid = 'public.messages'::regclass
    and tgname in ('aani_block_suspended_message_insert', 'aani_block_suspended_message_update')
    and not tgisinternal;
  if v_trig <> 2 then
    raise exception 'ASSERT: the two messaging guards are missing';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) البيانات: حسابان نشطان
-- ---------------------------------------------------------------------
insert into auth.users (id) values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222');

insert into public.profiles (id, username) values
  ('11111111-1111-4111-8111-111111111111', 'user_one'),
  ('22222222-2222-4222-8222-222222222222', 'user_two');

insert into public.messages (sender_id, recipient_id, content) values
  ('11111111-1111-4111-8111-111111111111',
   '22222222-2222-4222-8222-222222222222',
   'رسالة قبل التعطيل');

-- ---------------------------------------------------------------------
-- 3) حسابات نشطة: الرسائل تمرّ كما كانت
-- ---------------------------------------------------------------------
do $$
begin
  if public.aani_account_is_hidden('11111111-1111-4111-8111-111111111111') is not false then
    raise exception 'ASSERT: an active account must not be hidden';
  end if;

  insert into public.messages (sender_id, recipient_id, content) values
    ('22222222-2222-4222-8222-222222222222',
     '11111111-1111-4111-8111-111111111111',
     'رسالة حساب نشط');
end
$$;

-- ---------------------------------------------------------------------
-- 4) مُرسل معطّل: 42501 ولا صف جديد
-- ---------------------------------------------------------------------
insert into public.aani_admin_suspensions (user_id, state, start_at, end_at, reason)
values ('11111111-1111-4111-8111-111111111111', 'active', now(), null, 'إساءة متكررة');

do $$
declare
  v_refused boolean := false;
  v_before bigint;
  v_after bigint;
begin
  select count(*) into v_before from public.messages;

  if public.aani_account_is_hidden('11111111-1111-4111-8111-111111111111') is not true then
    raise exception 'ASSERT: the suspended account must be hidden';
  end if;

  begin
    insert into public.messages (sender_id, recipient_id, content) values
      ('11111111-1111-4111-8111-111111111111',
       '22222222-2222-4222-8222-222222222222',
       'محاولة من حساب معطّل');
  exception when others then
    v_refused := true;
    if sqlstate <> '42501' then
      raise exception 'ASSERT: expected 42501 from a suspended sender, got % (%)', sqlstate, sqlerrm;
    end if;
  end;
  if not v_refused then
    raise exception 'ASSERT: a suspended sender wrote a message';
  end if;

  select count(*) into v_after from public.messages;
  if v_after <> v_before then
    raise exception 'ASSERT: a blocked send created a row (% -> %)', v_before, v_after;
  end if;

  -- الصفوف القائمة لا تُمسّ: الرسالة السابقة باقية وقابلة للقراءة.
  if not exists (
    select 1 from public.messages where content = 'رسالة قبل التعطيل'
  ) then
    raise exception 'ASSERT: the guard touched a message that already existed';
  end if;

  -- تعديل نصّ رسالة من حساب معطّل: مرفوض.
  begin
    update public.messages set content = 'تعديل من معطّل'
     where sender_id = '11111111-1111-4111-8111-111111111111';
    raise exception 'ASSERT: a suspended account edited a message';
  exception when others then
    if sqlstate <> '42501' then
      raise exception 'ASSERT: expected 42501 from a suspended edit, got % (%)', sqlstate, sqlerrm;
    end if;
  end;
end
$$;

-- ---------------------------------------------------------------------
-- 5) مستلم معطّل: 42501 (لا استقبال رسائل جديدة)
-- ---------------------------------------------------------------------
do $$
declare
  v_refused boolean := false;
begin
  begin
    insert into public.messages (sender_id, recipient_id, content) values
      ('22222222-2222-4222-8222-222222222222',
       '11111111-1111-4111-8111-111111111111',
       'محاولة إلى حساب معطّل');
  exception when others then
    v_refused := true;
    if sqlstate <> '42501' then
      raise exception 'ASSERT: expected 42501 for a suspended recipient, got % (%)', sqlstate, sqlerrm;
    end if;
  end;
  if not v_refused then
    raise exception 'ASSERT: a message was delivered to a suspended account';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) إعادة التفعيل: انتهاء مدة التعطيل يعيد الإرسال
-- ---------------------------------------------------------------------
update public.aani_admin_suspensions
   set end_at = now() - interval '1 minute'
 where user_id = '11111111-1111-4111-8111-111111111111';

do $$
begin
  if public.aani_account_is_hidden('11111111-1111-4111-8111-111111111111') is not false then
    raise exception 'ASSERT: an ended suspension must not hide the account';
  end if;

  insert into public.messages (sender_id, recipient_id, content) values
    ('11111111-1111-4111-8111-111111111111',
     '22222222-2222-4222-8222-222222222222',
     'رسالة بعد إعادة التفعيل');

  update public.messages set content = 'تعديل بعد إعادة التفعيل'
   where sender_id = '11111111-1111-4111-8111-111111111111';
end
$$;

\echo 'suspended messaging guard: all assertions passed'
