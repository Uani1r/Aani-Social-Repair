-- اختبارات إشعار الإدارة العام على قاعدة CI مؤقتة فقط.
-- يُشغَّل بعد harness/notifications_foundation_schema.sql ثم:
--   20270312000001_notification_outbox.sql
--   20270316000000_push_outbox_comment_like.sql
--   20280117000000_aani_admin_broadcast_notifications.sql

\set ON_ERROR_STOP on

create or replace function public.aani_admin_has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_permission = 'admin.system.diagnostics'
    and auth.uid() in (
      '11111111-1111-4111-a111-111111111111'::uuid,
      '44444444-4444-4444-a444-444444444444'::uuid
    );
$$;
grant execute on function public.aani_admin_has_permission(text) to authenticated;

-- عقد الحارس الحقيقي: صلاحية + عدم تعطيل الحساب.
create or replace function public.aani_admin_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_user_id = '44444444-4444-4444-a444-444444444444'::uuid;
$$;
grant execute on function public.aani_admin_is_suspended(uuid) to authenticated;

create or replace function public._aani_admin_require(p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.aani_admin_has_permission(p_permission) then
    raise exception 'not authorized: %', p_permission using errcode = '42501';
  end if;
  if public.aani_admin_is_suspended(auth.uid()) then
    raise exception 'account suspended' using errcode = '42501';
  end if;
end
$$;
grant execute on function public._aani_admin_require(text) to authenticated;

delete from public.notification_outbox;
delete from public.notifications;
delete from public.profiles;

insert into public.profiles (id, username, notification_settings) values
  ('11111111-1111-4111-a111-111111111111', 'admin', '{}'::jsonb),
  ('22222222-2222-4222-a222-222222222222', 'user_1', '{}'::jsonb),
  ('33333333-3333-4333-a333-333333333333', 'user_2', '{}'::jsonb),
  ('44444444-4444-4444-a444-444444444444', 'suspended_admin', '{}'::jsonb);

do $$
begin
  if not has_function_privilege('authenticated', 'public.aani_admin_broadcast_notification(text)', 'execute') then
    raise exception 'authenticated must be able to execute the broadcast RPC';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_broadcast_notification(text)', 'execute') then
    raise exception 'anon must not be able to execute the broadcast RPC';
  end if;
end
$$;

set role authenticated;

do $$
declare
  v_result jsonb;
  v_message text;
  v_rejected boolean;
begin
  -- رفض غير المسجل: auth.uid() = null.
  perform set_config('request.jwt.claim.sub', '', true);
  v_rejected := false;
  begin
    perform public.aani_admin_broadcast_notification('test');
  exception when sqlstate '42501' then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'unauthenticated caller must be rejected';
  end if;

  -- رفض المستخدم العادي رغم أنه مصادق.
  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-a222-222222222222', true);
  v_rejected := false;
  begin
    perform public.aani_admin_broadcast_notification('test');
  exception when sqlstate '42501' then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'non-admin caller must be rejected';
  end if;

  -- رفض المسؤول المعطّل رغم امتلاكه الصلاحية.
  perform set_config('request.jwt.claim.sub', '44444444-4444-4444-a444-444444444444', true);
  v_rejected := false;
  begin
    perform public.aani_admin_broadcast_notification('test');
  exception when sqlstate '42501' then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'suspended admin caller must be rejected';
  end if;

  -- قبول المسؤول المخوّل وغير المعطّل بنص طويل ومتعدد الأسطر (ضمن 500 حرف و1200 بايت).
  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-a111-111111111111', true);
  v_message := 'إشعار إداري تجريبي' || chr(10) || repeat('ا', 300) || ' ✅';
  v_result := public.aani_admin_broadcast_notification(v_message);
  if nullif(v_result ->> 'broadcast_id', '') is null then
    raise exception 'broadcast_id must be returned';
  end if;
  if (v_result ->> 'recipients')::integer <> 4 then
    raise exception 'expected 4 recipients, got %', v_result ->> 'recipients';
  end if;

  -- الحد الدقيق: 300 إيموجي = 1200 بايت مقبول (مع إرجاع المعاملة الجزئية كي لا تؤثر على العدّ).
  begin
    perform public.aani_admin_broadcast_notification(repeat('😀', 300));
    raise exception 'rollback_exact_emoji_boundary' using errcode = 'P0001';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'rollback_exact_emoji_boundary' then
      raise;
    end if;
  end;

  v_rejected := false;
  begin
    perform public.aani_admin_broadcast_notification(E' \t\n\r  ');
  exception when sqlstate '22023' then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'whitespace-only message must be rejected';
  end if;

  v_rejected := false;
  begin
    perform public.aani_admin_broadcast_notification(repeat('x', 501));
  exception when sqlstate '22023' then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'too-long characters message must be rejected';
  end if;

  v_rejected := false;
  begin
    perform public.aani_admin_broadcast_notification(repeat('😀', 301));
  exception when sqlstate '22023' then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'too-many UTF-8 bytes message must be rejected';
  end if;
end
$$;

reset role;

do $$
declare
  v_broadcast_id text;
  v_message text;
  v_count integer;
begin
  v_message := 'إشعار إداري تجريبي' || chr(10) || repeat('ا', 300) || ' ✅';

  select count(*) into v_count
  from public.notifications
  where type = 'admin_broadcast';
  if v_count <> 4 then
    raise exception 'expected one notification per profile, got %', v_count;
  end if;

  select metadata ->> 'broadcast_id' into v_broadcast_id
  from public.notifications
  where type = 'admin_broadcast'
  limit 1;
  if v_broadcast_id is null then
    raise exception 'broadcast_id must be stored in metadata';
  end if;

  select count(*) into v_count
  from public.notifications
  where type = 'admin_broadcast'
    and content = v_message
    and is_read = false
    and actor_id is null
    and metadata ->> 'source' = 'admin_panel'
    and metadata ->> 'title' = 'اني | Ani'
    and metadata ->> 'broadcast_id' = v_broadcast_id
    and metadata ->> 'created_by' = '11111111-1111-4111-a111-111111111111';
  if v_count <> 4 then
    raise exception 'notification rows must preserve full content and metadata';
  end if;

  select count(*) into v_count
  from public.notification_outbox
  where event_type = 'notification'
    and payload ->> 'type' = 'admin_broadcast'
    and payload ->> 'broadcast_title' = 'اني | Ani'
    and payload ->> 'broadcast_body' = v_message;
  if v_count <> 4 then
    raise exception 'expected 4 outbox tasks with full broadcast payload, got %', v_count;
  end if;

  -- إشعار اجتماعي عادي: يبقى بلا حقول broadcast في حمولة outbox.
  insert into public.notifications (user_id, actor_id, type, content)
  values (
    '22222222-2222-4222-a222-222222222222',
    '11111111-1111-4111-a111-111111111111',
    'like',
    null
  );
  select count(*) into v_count
  from public.notification_outbox
  where payload ->> 'type' = 'like'
    and payload -> 'broadcast_body' is null
    and payload -> 'broadcast_title' is null;
  if v_count <> 1 then
    raise exception 'social notification payload must remain unchanged';
  end if;
end
$$;
