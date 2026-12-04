\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- شريك المحادثة (20271223000000)
--
-- 1. العقد: definer/stable/boolean/search_path مثبت، ومستخدم مصادق وحده
--    (لا anon ولا PUBLIC)، ولا قراءة مباشرة لصفوف التعطيل.
-- 2. بلا جلسة ⇒ false؛ ومع النفس ⇒ false؛ ومع حساب بلا محادثة (ولو كان
--    معطّلاً) ⇒ false: لا استعلام عن الغرباء.
-- 3. شريك محادثة قائمة معطّل ⇒ true، ونشط ⇒ false؛ وانتهاء التعطيل أو
--    رفعه ⇒ false، وعودته ⇒ true.
-- =====================================================================

-- المحادثات القائمة تُزرع **قبل** التعطيل: حارس المراسلة (20271219000000)
-- يرفض أي رسالة جديدة إلى حساب معطّل — وهذا مطلوب لا يُتجاوز في الاختبار.
insert into public.messages (sender_id, recipient_id, content) values
  ('83838383-8383-4383-8383-838383838383', '81818181-8181-4181-8181-818181818181', 'محادثة قائمة'),
  ('83838383-8383-4383-8383-838383838383', '82828282-8282-4282-8282-828282828282', 'محادثة قائمة');

insert into public.aani_admin_suspensions (user_id, state, start_at, end_at, reason) values
  ('81818181-8181-4181-8181-818181818181', 'active', now(), null, 'إساءة متكررة'),
  ('84848484-8484-4484-8484-848484848484', 'active', now(), null, 'إساءة متكررة');

-- ---------------------------------------------------------------------
-- 1) العقد والصلاحيات
-- ---------------------------------------------------------------------
do $$
declare
  v_oid oid := to_regprocedure('public.aani_conversation_partner_suspended(uuid)');
  v_proc record;
  v_source text;
begin
  if v_oid is null then
    raise exception 'ASSERT: the partner suspension function is missing';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig, proc.prosrc
    into v_proc
  from pg_proc as proc
  where proc.oid = v_oid;

  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: the partner suspension function must be definer and stable';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: the partner suspension function must return boolean';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: the partner suspension function must pin search_path';
  end if;

  v_source := lower(coalesce(v_proc.prosrc, ''));
  if position('auth.uid()' in v_source) = 0
     or position('from public.messages' in v_source) = 0
     or position('aani_account_is_hidden' in v_source) = 0 then
    raise exception 'ASSERT: the function must scope by conversation and forward to the helper';
  end if;
  if position('aani_admin_suspensions' in v_source) > 0 then
    raise exception 'ASSERT: the function must not read the suspension rows directly';
  end if;

  if has_function_privilege('anon', 'public.aani_conversation_partner_suspended(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the partner suspension function';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_conversation_partner_suspended(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the partner suspension function';
  end if;
  if exists (
    select 1
    from pg_proc as proc,
         aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = v_oid
      and acl.privilege_type = 'EXECUTE'
      and acl.grantee = 0
  ) then
    raise exception 'ASSERT: PUBLIC must not execute the partner suspension function';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) بلا جلسة: false بلا فحص
-- ---------------------------------------------------------------------
select set_config('aani.test_uid', '', false);

do $$
begin
  if public.aani_conversation_partner_suspended('81818181-8181-4181-8181-818181818181') is not false then
    raise exception 'ASSERT: no session must read as false';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) الهوية: النفس، والغريب بلا محادثة، والمحادثة القائمة
-- ---------------------------------------------------------------------
begin;
select set_config('aani.test_uid', '83838383-8383-4383-8383-838383838383', true);
set local role authenticated;
do $$
begin
  -- مع النفس: لا حكم.
  if public.aani_conversation_partner_suspended('83838383-8383-4383-8383-838383838383') is not false then
    raise exception 'ASSERT: the session user itself must read as false';
  end if;

  -- معطّل بلا محادثة قائمة: لا استعلام عن الغرباء.
  if public.aani_conversation_partner_suspended('84848484-8484-4484-8484-848484848484') is not false then
    raise exception 'ASSERT: a stranger without a conversation must read as false';
  end if;

  -- شريك محادثة قائمة ومعطّل.
  if public.aani_conversation_partner_suspended('81818181-8181-4181-8181-818181818181') is not true then
    raise exception 'ASSERT: a suspended conversation partner must read as true';
  end if;

  -- شريك محادثة قائمة ونشط.
  if public.aani_conversation_partner_suspended('82828282-8282-4282-8282-828282828282') is not false then
    raise exception 'ASSERT: an active conversation partner must read as false';
  end if;
end
$$;
reset role;
commit;

-- ---------------------------------------------------------------------
-- 4) انتهاء التعطيل ورفعه وعودته
-- ---------------------------------------------------------------------
update public.aani_admin_suspensions
   set end_at = now() - interval '1 minute'
 where user_id = '81818181-8181-4181-8181-818181818181';

begin;
select set_config('aani.test_uid', '83838383-8383-4383-8383-838383838383', true);
set local role authenticated;
do $$
begin
  if public.aani_conversation_partner_suspended('81818181-8181-4181-8181-818181818181') is not false then
    raise exception 'ASSERT: an ended suspension must read as false';
  end if;
end
$$;
reset role;
commit;

update public.aani_admin_suspensions
   set state = 'reinstated', end_at = null
 where user_id = '81818181-8181-4181-8181-818181818181';

begin;
select set_config('aani.test_uid', '83838383-8383-4383-8383-838383838383', true);
set local role authenticated;
do $$
begin
  if public.aani_conversation_partner_suspended('81818181-8181-4181-8181-818181818181') is not false then
    raise exception 'ASSERT: a reinstated partner must read as false (composer stays)';
  end if;
end
$$;
reset role;
commit;

update public.aani_admin_suspensions
   set state = 'active', start_at = now(), end_at = null
 where user_id = '81818181-8181-4181-8181-818181818181';

begin;
select set_config('aani.test_uid', '83838383-8383-4383-8383-838383838383', true);
set local role authenticated;
do $$
begin
  if public.aani_conversation_partner_suspended('81818181-8181-4181-8181-818181818181') is not true then
    raise exception 'ASSERT: a new suspension must hide the composer again';
  end if;
end
$$;
reset role;
commit;

\echo 'conversation partner suspension: all assertions passed'
