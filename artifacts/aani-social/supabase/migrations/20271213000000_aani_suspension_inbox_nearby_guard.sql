begin;

-- =====================================================================
-- 20271213000000 — حارس التعطيل على صندوق الرسائل والأشخاص القريبين
--
-- الثغرتان: public.aani_get_messages_inbox_summaries(jsonb, timestamptz) و
-- public.aani_nearby_people(integer) كانتا خارج غلاف 20271207000000، فالحساب
-- المعطّل يستدعيهما من PostgREST ويقرأ ملخّص محادثاته أو قائمة الحسابات
-- القريبة، رغم منعه من قراءة المجتمع (20271208000000 و20271210000000).
--
-- الإصلاح: نفس التوقيع ونفس الأعمدة ونفس القيم الافتراضية ونفس الصلاحيات،
-- مع perform public.aani_assert_not_suspended() كأول عبارة تنفيذ — قبل أي
-- قراءة جدول. لا تعديل لملف ترحيل مسجّل، ولا اعتماد على بيانات العميل، ولا
-- إخفاء واجهة: الرفض خادمي برمز 42501.
--
-- هذا الترحيل تصحيحي ولاحق: لا يمسّ أي ملف سابق، ويعيد التطبيق آمناً.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.aani_assert_not_suspended()') is null then
    raise exception 'apply 20271207000000 before 20271213000000';
  end if;
  if to_regprocedure('public.aani_get_messages_inbox_summaries(jsonb, timestamptz)') is null then
    raise exception 'apply 20270301000000 before 20271213000000';
  end if;
  if to_regprocedure('public.aani_nearby_people(integer)') is null then
    raise exception 'apply 20270220000000 before 20271213000000';
  end if;
end
$$;

-- إن كانت الدالة قد غُلّفت سابقاً (نسخة داخلية __suspended_impl) تُزال تلك
-- النسخة: الحارس صار داخل الدالة نفسها، فلا يبقى مسار بلا فحص.
drop function if exists public.aani_get_messages_inbox_summaries__suspended_impl(jsonb, timestamptz);
drop function if exists public.aani_nearby_people__suspended_impl(integer);

-- ---------------------------------------------------------------------
-- 1) صندوق الرسائل: نفس الجسد، مع الحارس أولاً
-- ---------------------------------------------------------------------
create or replace function public.aani_get_messages_inbox_summaries(
  p_read_at_by_contact jsonb default '{}'::jsonb,
  p_request_tab_read_at timestamptz default null
)
returns table (
  contact_id uuid,
  last_message jsonb,
  unread_count bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
begin
  -- الحساب المعطّل لا يقرأ ملخّص محادثاته: رفض خادمي قبل أي صف.
  perform public.aani_assert_not_suspended();

  if actor_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  return query
  with visible_messages as (
    select
      message.id,
      message.sender_id,
      message.recipient_id,
      message.content,
      message.created_at,
      message.delivered_at,
      message.read_at,
      case
        when message.sender_id = actor_id then message.recipient_id
        else message.sender_id
      end as contact_id
    from public.messages as message
    where (message.sender_id = actor_id or message.recipient_id = actor_id)
      and not public.aani_is_user_blocked(
        actor_id,
        case
          when message.sender_id = actor_id then message.recipient_id
          else message.sender_id
        end
      )
      and not exists (
        select 1
        from public.message_hides as hidden
        where hidden.user_id = actor_id
          and hidden.message_id = message.id
      )
  ), latest_messages as (
    select distinct on (visible.contact_id)
      visible.contact_id,
      visible.id,
      visible.sender_id,
      visible.recipient_id,
      visible.content,
      visible.created_at,
      visible.delivered_at,
      visible.read_at
    from visible_messages as visible
    order by visible.contact_id, visible.created_at desc, visible.id desc
  ), unread_messages as (
    select
      message.sender_id as contact_id,
      count(*) as unread_count
    from public.messages as message
    where message.recipient_id = actor_id
      and message.read_at is null
      and not public.aani_is_user_blocked(actor_id, message.sender_id)
      and message.created_at > greatest(
        coalesce(
          public.aani_try_parse_messages_inbox_cutoff(p_read_at_by_contact ->> message.sender_id::text),
          'epoch'::timestamptz
        ),
        coalesce(p_request_tab_read_at, 'epoch'::timestamptz)
      )
      and not exists (
        select 1
        from public.message_hides as hidden
        where hidden.user_id = actor_id
          and hidden.message_id = message.id
      )
    group by message.sender_id
  )
  select
    latest.contact_id,
    jsonb_build_object(
      'id', latest.id,
      'sender_id', latest.sender_id,
      'recipient_id', latest.recipient_id,
      'content', latest.content,
      'created_at', latest.created_at,
      'delivered_at', latest.delivered_at,
      'read_at', latest.read_at
    ),
    coalesce(unread.unread_count, 0)::bigint
  from latest_messages as latest
  left join unread_messages as unread on unread.contact_id = latest.contact_id
  order by latest.created_at desc, latest.id desc;
end;
$$;

revoke all on function public.aani_get_messages_inbox_summaries(jsonb, timestamptz) from public, anon;
grant execute on function public.aani_get_messages_inbox_summaries(jsonb, timestamptz) to authenticated;

-- ---------------------------------------------------------------------
-- 2) الأشخاص القريبون: نفس الأعمدة والترتيب والحد، مع الحارس أولاً
-- ---------------------------------------------------------------------
create or replace function public.aani_nearby_people(p_limit integer default 200)
returns table (
  id uuid,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  city text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- الحساب المعطّل لا يرى قائمة الاكتشاف: رفض خادمي قبل أي صف.
  perform public.aani_assert_not_suspended();

  return query
  with me as (
    select profile.id, profile.city_key
    from public.profiles as profile
    where profile.id = (select auth.uid())
      and coalesce(profile.show_city, true)
  )
  select
    other.id,
    other.username,
    other.full_name,
    other.display_name,
    other.avatar_url,
    case when coalesce(other.show_city, true) then other.city else null end
  from public.profiles as other
  cross join me
  where (select auth.uid()) is not null
    and other.id <> me.id
    and me.city_key is not null
    and other.city_key = me.city_key
    and coalesce(other.show_city, true)
    and coalesce(other.is_nearby_visible, true)
    and not coalesce(other.is_deactivated, false)
    and not exists (
      select 1
      from public.user_blocks as blocked
      where (
        blocked.blocker_id = me.id
        and coalesce(to_jsonb(blocked) ->> 'blocked_user_id', to_jsonb(blocked) ->> 'blocked_id') = other.id::text
      ) or (
        blocked.blocker_id = other.id
        and coalesce(to_jsonb(blocked) ->> 'blocked_user_id', to_jsonb(blocked) ->> 'blocked_id') = me.id::text
      )
    )
  order by other.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

revoke all on function public.aani_nearby_people(integer) from public, anon;
grant execute on function public.aani_nearby_people(integer) to authenticated;

-- ---------------------------------------------------------------------
-- 3) تحقق داخلي: التوقيع والأعمدة والقيم الافتراضية والحارس أولاً
-- ---------------------------------------------------------------------
do $$
declare
  v_definition text;
begin
  if pg_get_function_identity_arguments('public.aani_get_messages_inbox_summaries(jsonb, timestamptz)'::regprocedure)
     <> 'p_read_at_by_contact jsonb, p_request_tab_read_at timestamp with time zone' then
    raise exception 'ASSERT: the inbox summary signature changed';
  end if;

  if pg_get_function_identity_arguments('public.aani_nearby_people(integer)'::regprocedure)
     <> 'p_limit integer' then
    raise exception 'ASSERT: the nearby people signature changed';
  end if;

  if position('DEFAULT' in pg_get_function_arguments('public.aani_nearby_people(integer)'::regprocedure)) = 0 then
    raise exception 'ASSERT: the nearby people default limit was lost';
  end if;

  if position('p_read_at_by_contact jsonb DEFAULT' in pg_get_function_arguments('public.aani_get_messages_inbox_summaries(jsonb, timestamptz)'::regprocedure)) = 0 then
    raise exception 'ASSERT: the inbox summary defaults were lost';
  end if;

  v_definition := lower(pg_get_functiondef('public.aani_get_messages_inbox_summaries(jsonb, timestamptz)'::regprocedure));
  if position('aani_assert_not_suspended' in v_definition) = 0 then
    raise exception 'ASSERT: the inbox summary must check the suspension';
  end if;
  if position('aani_assert_not_suspended' in v_definition) > position('from public.messages' in v_definition) then
    raise exception 'ASSERT: the inbox summary must check the suspension before reading messages';
  end if;

  v_definition := lower(pg_get_functiondef('public.aani_nearby_people(integer)'::regprocedure));
  if position('aani_assert_not_suspended' in v_definition) = 0 then
    raise exception 'ASSERT: the nearby people must check the suspension';
  end if;
  if position('aani_assert_not_suspended' in v_definition) > position('from public.profiles' in v_definition) then
    raise exception 'ASSERT: the nearby people must check the suspension before reading profiles';
  end if;

  if to_regprocedure('public.aani_get_messages_inbox_summaries__suspended_impl(jsonb, timestamptz)') is not null
     or to_regprocedure('public.aani_nearby_people__suspended_impl(integer)') is not null then
    raise exception 'ASSERT: the internal wrapper copies must be gone';
  end if;

  if has_function_privilege('anon', 'public.aani_get_messages_inbox_summaries(jsonb, timestamptz)', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_nearby_people(integer)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute these functions';
  end if;

  if not has_function_privilege('authenticated', 'public.aani_get_messages_inbox_summaries(jsonb, timestamptz)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.aani_nearby_people(integer)', 'EXECUTE') then
    raise exception 'ASSERT: the normal account must keep its execute privileges';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
