begin;

-- =====================================================================
-- 20271219000000 — منع مراسلة الحساب المعطّل (خادمياً)
--
-- الفجوة: الإرسال إلى حساب معطّل (والكتابة منه) كان يمرّ من قاعدة البيانات؛
-- والإخفاء في الواجهة وحده لا يمنع الطلب (عميل آخر، REST مباشر، أو Edge Function).
--
-- هذا الترحيل **إضافي فقط** ولا يعيد تعريف أي دالة أو سياسة قائمة:
--   1. aani_account_is_hidden(uuid): هل الحساب معطّل **فعّال الآن**؟
--      (state = 'active' و(end_at is null or end_at > now())).
--   2. حارس BEFORE INSERT على public.messages: يرفض 42501 إرسال رسالة من
--      حساب معطّل أو إلى حساب معطّل — في الاتجاهين، بما يشمل طلبات الرسائل.
--   3. حارس BEFORE UPDATE: يمنع الحساب المعطّل من تعديل رسالة (نصها).
--   4. صفوف الرسائل القائمة لا تُمسّ: المحادثات السابقة تبقى للقراءة وفق
--      سياسات الخصوصية الحالية؛ الحارس على الكتابة الجديدة وحده.
--
-- لا تعطيل لرسائل الحسابات النشطة، ولا مساس بالإشعارات، ولا بحذف محتوى.
-- الشرط الوحيد المضاف هو التعطيل الفعّال وقت الكتابة.
-- =====================================================================

do $$
begin
  if to_regclass('public.messages') is null then
    raise exception 'apply the social features migration (20261025000000) before 20271219000000';
  end if;
  if to_regclass('public.aani_admin_suspensions') is null then
    raise exception 'apply 20271201000004 (suspension enforcement) before 20271219000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) الحساب المعطّل فعّالاً الآن (definer/stable، ولا يُستدعى من العميل)
-- ---------------------------------------------------------------------
create or replace function public.aani_account_is_hidden(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    exists (
      select 1
      from public.aani_admin_suspensions s
      where s.user_id = p_user_id
        and s.state = 'active'
        and (s.end_at is null or s.end_at > now())
    ),
    false
  )
$$;

revoke all on function public.aani_account_is_hidden(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) الحارس: إرسال/تعديل من أو إلى حساب معطّل يُرفض 42501
-- ---------------------------------------------------------------------
create or replace function public.aani_block_suspended_messaging()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- مُرسل معطّل: لا رسائل جديدة ولا تعديل نصّ رسالة قائمة.
  if public.aani_account_is_hidden(new.sender_id) then
    raise exception 'the account is suspended; sending messages is not allowed'
      using errcode = '42501';
  end if;

  -- مستلم معطّل: لا استقبال رسائل جديدة حتى من حساب نشط.
  if new.recipient_id is not null and public.aani_account_is_hidden(new.recipient_id) then
    raise exception 'the recipient account is suspended; messages cannot be delivered'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.aani_block_suspended_messaging() from public, anon, authenticated;

drop trigger if exists aani_block_suspended_message_insert on public.messages;
create trigger aani_block_suspended_message_insert
  before insert on public.messages
  for each row execute function public.aani_block_suspended_messaging();

drop trigger if exists aani_block_suspended_message_update on public.messages;
create trigger aani_block_suspended_message_update
  before update on public.messages
  for each row execute function public.aani_block_suspended_messaging();

-- ---------------------------------------------------------------------
-- 3) تحقق داخلي: العقد والحارس والصلاحيات (لا مساس بصف قائم)
-- ---------------------------------------------------------------------
do $$
declare
  v_proc record;
  v_trig integer;
begin
  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = to_regprocedure('public.aani_account_is_hidden(uuid)');
  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: aani_account_is_hidden must be definer and stable';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: aani_account_is_hidden must return boolean';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: aani_account_is_hidden must pin search_path';
  end if;

  if has_function_privilege('authenticated', 'public.aani_account_is_hidden(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_account_is_hidden(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: the suspension helper must not be client-callable';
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

commit;
