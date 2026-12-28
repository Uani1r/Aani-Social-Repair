-- SQL/RLS proof for 20280202000000_message_delivery_proof_and_call_sessions.sql
-- on a throwaway CI database only. Runs inside one transaction and rolls back.
-- Covers: anon token confirmation (delivered_at once, read_at untouched), token
-- expiry/binding, authenticated-only call lifecycle, expiry/decline/accept rules,
-- ICE candidate storage/ordering/dedupe and participant-only access for A, B, C.

\set ON_ERROR_STOP on

begin;

insert into public.profiles (id) values
  ('a0000000-0000-0000-0000-00000000000a'),
  ('b0000000-0000-0000-0000-00000000000b'),
  ('c0000000-0000-0000-0000-00000000000c');

insert into public.device_tokens (id, user_id, platform, provider, token) values
  ('d0000000-0000-0000-0000-00000000000b', 'b0000000-0000-0000-0000-00000000000b', 'android', 'fcm', 'tok-b'),
  ('d0000000-0000-0000-0000-00000000000c', 'c0000000-0000-0000-0000-00000000000c', 'android', 'fcm', 'tok-c');

insert into public.messages (id, sender_id, recipient_id, content) values
  ('10000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000b', 'A to B'),
  ('10000000-0000-0000-0000-0000000000a2', 'a0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000b', 'A to B 2');

-- 0) Schema, policy and privilege assertions ---------------------------------
do $$
declare
  v_policies integer;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.call_sessions'::regclass) then
    raise exception 'RLS must be enabled on call_sessions';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.call_ice_candidates'::regclass) then
    raise exception 'RLS must be enabled on call_ice_candidates';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.message_delivery_tokens'::regclass) then
    raise exception 'RLS must be enabled on message_delivery_tokens';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.message_delivery_receipts'::regclass) then
    raise exception 'RLS must be enabled on message_delivery_receipts';
  end if;
  if not (select relreplident = 'f' from pg_class where oid = 'public.call_sessions'::regclass) then
    raise exception 'call_sessions must use REPLICA IDENTITY FULL';
  end if;

  select count(*) into v_policies from pg_policy where polrelid = 'public.call_sessions'::regclass;
  if v_policies <> 1 then raise exception 'call_sessions must have exactly one participant select policy, got %', v_policies; end if;
  select count(*) into v_policies from pg_policy where polrelid = 'public.call_ice_candidates'::regclass;
  if v_policies <> 1 then raise exception 'call_ice_candidates must have exactly one participant select policy, got %', v_policies; end if;
  select count(*) into v_policies from pg_policy where polrelid = 'public.message_delivery_tokens'::regclass;
  if v_policies <> 0 then raise exception 'message_delivery_tokens must have no user policy, got %', v_policies; end if;

  if has_table_privilege('anon', 'public.call_sessions', 'select') then
    raise exception 'anon must not read call_sessions';
  end if;
  if has_table_privilege('authenticated', 'public.message_delivery_tokens', 'select') then
    raise exception 'authenticated must not read message_delivery_tokens directly';
  end if;
  if not has_function_privilege('anon', 'public.aani_confirm_message_delivery(text)', 'execute') then
    raise exception 'anon must be able to confirm message delivery with its token';
  end if;
  if has_function_privilege('anon', 'public.aani_issue_message_delivery_token(uuid, uuid, text, integer)', 'execute') then
    raise exception 'anon must not issue delivery tokens';
  end if;
  if has_function_privilege('anon', 'public.aani_create_call_session(text, uuid, text, jsonb, text, text, text)', 'execute') then
    raise exception 'anon must not create call sessions';
  end if;
  if has_function_privilege('authenticated', 'public.aani_issue_message_delivery_token(uuid, uuid, text, integer)', 'execute') then
    raise exception 'authenticated must not issue delivery tokens';
  end if;
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'call_ice_candidates_unique_key'
  ) then
    raise exception 'call_ice_candidates unique key must exist';
  end if;
end
$$;

-- 1) Delivery proof: per-device token, idempotent, never rewrites delivered_at,
--    never touches read_at, cannot confirm another user's message without token.
set local role service_role;
do $$
declare
  v_hash text := repeat('a', 64);
  v_expires timestamptz;
begin
  v_expires := public.aani_issue_message_delivery_token(
    '10000000-0000-0000-0000-0000000000a1',
    'd0000000-0000-0000-0000-00000000000b',
    v_hash,
    3600
  );
  if v_expires is null then raise exception 'token must be issued for recipient device'; end if;

  -- Device belonging to another user is refused (returns null).
  if public.aani_issue_message_delivery_token(
    '10000000-0000-0000-0000-0000000000a1',
    'd0000000-0000-0000-0000-00000000000c',
    repeat('b', 64),
    3600
  ) is not null then
    raise exception 'token must not be issued for a device of another user';
  end if;
end
$$;
reset role;

set local role anon;
do $$
declare
  v_hash text := repeat('a', 64);
  v_ok boolean;
  v_delivered timestamptz;
  v_read timestamptz;
begin
  -- Invalid hash is false.
  if public.aani_confirm_message_delivery('not-a-hash') then
    raise exception 'invalid token hash must be false';
  end if;
  -- Unknown hash is false.
  if public.aani_confirm_message_delivery(repeat('f', 64)) then
    raise exception 'unknown token hash must be false';
  end if;
  -- Valid token confirms exactly once.
  v_ok := public.aani_confirm_message_delivery(v_hash);
  if not v_ok then raise exception 'valid token must confirm delivery'; end if;
end
$$;
reset role;

do $$
declare
  v_delivered timestamptz;
  v_read timestamptz;
begin
  select delivered_at, read_at into v_delivered, v_read
  from public.messages where id = '10000000-0000-0000-0000-0000000000a1';
  if v_delivered is null then raise exception 'delivered_at must be set by confirmation'; end if;
  if v_read is not null then raise exception 'read_at must stay untouched by delivery'; end if;
  -- Pin delivered_at, then a repeated confirmation must not rewrite it.
  update public.messages set delivered_at = '2020-01-01T00:00:00Z', read_at = null
  where id = '10000000-0000-0000-0000-0000000000a1';
end
$$;

set local role anon;
do $$
begin
  if not public.aani_confirm_message_delivery(repeat('a', 64)) then
    raise exception 'repeat confirmation must remain true';
  end if;
end
$$;
reset role;

do $$
declare
  v_delivered timestamptz;
  v_receipts integer;
begin
  select delivered_at into v_delivered from public.messages
  where id = '10000000-0000-0000-0000-0000000000a1';
  if v_delivered <> '2020-01-01T00:00:00Z'::timestamptz then
    raise exception 'delivered_at must never be rewritten once set, got %', v_delivered;
  end if;
  select count(*) into v_receipts from public.message_delivery_receipts
  where message_id = '10000000-0000-0000-0000-0000000000a1';
  if v_receipts <> 1 then raise exception 'one receipt per (message, device), got %', v_receipts; end if;
end
$$;

-- Expired token is refused and sets nothing.
set local role service_role;
do $$
begin
  perform public.aani_issue_message_delivery_token(
    '10000000-0000-0000-0000-0000000000a2',
    'd0000000-0000-0000-0000-00000000000b',
    repeat('d', 64),
    60
  );
  update public.message_delivery_tokens set expires_at = now() - interval '1 second'
  where token_hash = repeat('d', 64);
end
$$;
reset role;
set local role anon;
do $$
begin
  if public.aani_confirm_message_delivery(repeat('d', 64)) then
    raise exception 'expired token must not confirm delivery';
  end if;
end
$$;
reset role;
do $$
begin
  if (select delivered_at from public.messages where id = '10000000-0000-0000-0000-0000000000a2') is not null then
    raise exception 'expired token must not set delivered_at';
  end if;
end
$$;

-- 2) Call sessions: create, ringing-ack != accepted, accept once, expiry missed,
--    declined cannot be accepted, outsider cannot accept or read.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000a', true);
do $$
declare
  v_row public.call_sessions;
begin
  v_row := public.aani_create_call_session(
    'call-sql-0001',
    'b0000000-0000-0000-0000-00000000000b',
    'audio',
    '{"type":"offer","sdp":"v=0 offer"}'::jsonb,
    'سارة',
    'sara',
    null
  );
  if v_row.call_id <> 'call-sql-0001' or v_row.status <> 'ringing' then
    raise exception 'create must return the ringing session';
  end if;
  -- Creating the same call_id again does not change the row.
  v_row := public.aani_create_call_session(
    'call-sql-0001', 'b0000000-0000-0000-0000-00000000000b', 'audio', '{"type":"offer","sdp":"other"}'::jsonb
  );
  if v_row.offer ->> 'sdp' <> 'v=0 offer' then
    raise exception 're-creating the same call_id must not overwrite';
  end if;
end
$$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-00000000000b', true);
do $$
declare
  v_ack boolean;
  v_row public.call_sessions;
begin
  v_ack := public.aani_ringing_ack_call_session('call-sql-0001');
  if not v_ack then raise exception 'recipient ack must succeed'; end if;
  select * into v_row from public.call_sessions where call_id = 'call-sql-0001';
  if v_row.status <> 'ringing' then
    raise exception 'ringing_ack must never mean accepted';
  end if;
  if v_row.ringing_ack_at is null then raise exception 'ringing_ack_at must be set'; end if;

  v_row := public.aani_accept_call_session('call-sql-0001', '{"type":"answer","sdp":"v=0 answer"}'::jsonb);
  if v_row.status <> 'accepted' then raise exception 'accept must move ringing to accepted'; end if;
  if v_row.answer ->> 'sdp' <> 'v=0 answer' then raise exception 'answer must be stored on accept'; end if;
  -- Second accept is idempotent and does not rewrite accepted_at/answer.
  v_row := public.aani_accept_call_session('call-sql-0001', '{"type":"answer","sdp":"v=0 other"}'::jsonb);
  if v_row.status <> 'accepted' or v_row.answer ->> 'sdp' <> 'v=0 answer' then
    raise exception 'second accept must be idempotent';
  end if;
end
$$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'c0000000-0000-0000-0000-00000000000c', true);
do $$
declare
  v_code text;
begin
  begin
    perform public.aani_accept_call_session('call-sql-0001', '{"type":"answer","sdp":"v=0"}'::jsonb);
    raise exception 'outsider accept must fail';
  exception when insufficient_privilege then
    v_code := SQLSTATE;
  end;
  if v_code <> '42501' then raise exception 'outsider accept must be 42501, got %', v_code; end if;

  if (select count(*) from public.call_sessions) <> 0 then
    raise exception 'outsider must not read call_sessions via RLS';
  end if;
  if (select count(*) from public.call_ice_candidates) <> 0 then
    raise exception 'outsider must not read call_ice_candidates via RLS';
  end if;
end
$$;
reset role;

-- Expired ringing becomes missed and cannot be accepted; declined stays declined.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000a', true);
do $$
begin
  perform public.aani_create_call_session(
    'call-sql-expired', 'b0000000-0000-0000-0000-00000000000b', 'video', '{"type":"offer","sdp":"v=0 exp"}'::jsonb
  );
  perform public.aani_create_call_session(
    'call-sql-declined', 'b0000000-0000-0000-0000-00000000000b', 'audio', '{"type":"offer","sdp":"v=0 dec"}'::jsonb
  );
end
$$;
reset role;

update public.call_sessions set ringing_expires_at = now() - interval '1 second'
where call_id = 'call-sql-expired';

set local role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-00000000000b', true);
do $$
declare
  v_row public.call_sessions;
begin
  v_row := public.aani_accept_call_session('call-sql-expired', '{"type":"answer","sdp":"v=0 late"}'::jsonb);
  if v_row.status <> 'missed' then raise exception 'expired call must become missed, got %', v_row.status; end if;

  v_row := public.aani_decline_call_session('call-sql-declined');
  if v_row.status <> 'declined' then raise exception 'decline must set declined'; end if;
  v_row := public.aani_accept_call_session('call-sql-declined', '{"type":"answer","sdp":"v=0 nope"}'::jsonb);
  if v_row.status <> 'declined' or v_row.answer is not null then
    raise exception 'declined call must not be accepted';
  end if;

  -- Active call list returns only accepted/ringing and marks expired missed.
  if exists (select 1 from public.aani_get_active_call_session() where call_id in ('call-sql-expired', 'call-sql-declined')) then
    raise exception 'only live sessions may be returned as active';
  end if;
end
$$;
reset role;

-- 3) ICE candidates: participant-only write, ordered read, no duplicates,
--    no cross-call or outsider access, late candidates after end are ignored.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000a', true);
do $$
declare
  v_first text;
  v_dup text;
begin
  perform public.aani_create_call_session(
    'call-sql-ice', 'b0000000-0000-0000-0000-00000000000b', 'audio', '{"type":"offer","sdp":"v=0 ice"}'::jsonb
  );
  v_first := public.aani_add_call_ice_candidate('call-sql-ice', '{"candidate":"candidate:1","sdpMid":"0","sdpMLineIndex":0}'::jsonb, false);
  if v_first <> 'inserted' then raise exception 'first candidate must be inserted, got %', v_first; end if;
  v_dup := public.aani_add_call_ice_candidate('call-sql-ice', '{"candidate":"candidate:1","sdpMid":"0","sdpMLineIndex":0}'::jsonb, false);
  if v_dup <> 'duplicate' then raise exception 'duplicate candidate must be duplicate, got %', v_dup; end if;
  perform public.aani_add_call_ice_candidate('call-sql-ice', '{"candidate":"candidate:2","sdpMid":"0","sdpMLineIndex":0}'::jsonb, false);
  -- Same text in a new renegotiation round is allowed.
  v_first := public.aani_add_call_ice_candidate('call-sql-ice', '{"candidate":"candidate:1","sdpMid":"0","sdpMLineIndex":0}'::jsonb, true);
  if v_first <> 'inserted' then raise exception 'renegotiation candidate with same text must be allowed'; end if;
end
$$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-00000000000b', true);
do $$
declare
  v_candidates text;
begin
  select string_agg(candidate ->> 'candidate', ',' order by seq)
  into v_candidates
  from public.aani_list_call_ice_candidates('call-sql-ice');
  if v_candidates <> 'candidate:1,candidate:2,candidate:1' then
    raise exception 'recipient must read all candidates in server order, got %', v_candidates;
  end if;
  begin
    perform public.aani_add_call_ice_candidate('call-sql-ice', '{"candidate":""}'::jsonb, false);
    raise exception 'empty candidate must fail validation';
  exception when invalid_parameter_value then null;
  end;
end
$$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'c0000000-0000-0000-0000-00000000000c', true);
do $$
declare
  v_code text;
  v_status text;
begin
  v_status := public.aani_add_call_ice_candidate('call-sql-ice', '{"candidate":"candidate:foreign"}'::jsonb, false);
  if v_status <> 'unauthorized' then raise exception 'outsider add must be unauthorized, got %', v_status; end if;
  begin
    perform 1 from public.aani_list_call_ice_candidates('call-sql-ice');
    raise exception 'outsider list must fail';
  exception when insufficient_privilege then
    v_code := SQLSTATE;
  end;
  if v_code <> '42501' then raise exception 'outsider list must be 42501, got %', v_code; end if;
end
$$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'b0000000-0000-0000-0000-00000000000b', true);
do $$
declare
  v_late text;
begin
  perform public.aani_decline_call_session('call-sql-ice');
  v_late := public.aani_add_call_ice_candidate('call-sql-ice', '{"candidate":"candidate:late"}'::jsonb, false);
  if v_late <> 'inactive' then raise exception 'candidate on a declined call must be inactive, got %', v_late; end if;
end
$$;
reset role;

-- 4) Call push outbox: creating a call session writes exactly one call event in
--    the same transaction; duplicate create does not duplicate; block in either
--    direction and disabled message notifications suppress it; no fake message
--    or public notification row; payload carries the native fields.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000a', true);
do $$
declare
  v_row public.call_sessions;
begin
  v_row := public.aani_create_call_session(
    'call-sql-outbox-1',
    'b0000000-0000-0000-0000-00000000000b',
    'audio',
    '{"type":"offer","sdp":"v=0 outbox"}'::jsonb,
    'سارة',
    'sara',
    null
  );
  if v_row.call_id <> 'call-sql-outbox-1' then raise exception 'outbox call must be created'; end if;
  perform public.aani_create_call_session(
    'call-sql-outbox-1',
    'b0000000-0000-0000-0000-00000000000b',
    'audio',
    '{"type":"offer","sdp":"v=0 again"}'::jsonb,
    'سارة',
    'sara',
    null
  );
end
$$;
reset role;

-- Block direction A -> B suppresses the call event.
insert into public.user_blocks (blocker_id, blocked_id)
values ('a0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000b');
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000a', true);
select public.aani_create_call_session(
  'call-sql-block-ab',
  'b0000000-0000-0000-0000-00000000000b',
  'audio',
  '{"type":"offer","sdp":"v=0 block-ab"}'::jsonb
);
reset role;
delete from public.user_blocks
where blocker_id = 'a0000000-0000-0000-0000-00000000000a'
  and blocked_id = 'b0000000-0000-0000-0000-00000000000b';

-- Block direction B -> A suppresses the call event.
insert into public.user_blocks (blocker_id, blocked_id)
values ('b0000000-0000-0000-0000-00000000000b', 'a0000000-0000-0000-0000-00000000000a');
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000a', true);
select public.aani_create_call_session(
  'call-sql-block-ba',
  'b0000000-0000-0000-0000-00000000000b',
  'audio',
  '{"type":"offer","sdp":"v=0 block-ba"}'::jsonb
);
reset role;
delete from public.user_blocks
where blocker_id = 'b0000000-0000-0000-0000-00000000000b'
  and blocked_id = 'a0000000-0000-0000-0000-00000000000a';

-- Disabled message notifications for the recipient suppress the call event.
update public.profiles
set notification_settings = '{"messages":"false"}'::jsonb
where id = 'b0000000-0000-0000-0000-00000000000b';
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000a', true);
select public.aani_create_call_session(
  'call-sql-muted',
  'b0000000-0000-0000-0000-00000000000b',
  'video',
  '{"type":"offer","sdp":"v=0 muted"}'::jsonb
);
reset role;
update public.profiles
set notification_settings = '{}'::jsonb
where id = 'b0000000-0000-0000-0000-00000000000b';

do $$
declare
  v_count integer;
  v_row public.notification_outbox;
  v_messages integer;
  v_notifications integer;
begin
  select count(*) into v_count
  from public.notification_outbox
  where dedupe_key = 'call:call-sql-outbox-1';
  if v_count <> 1 then
    raise exception 'creating a call session must enqueue exactly one call outbox event, got %', v_count;
  end if;

  select * into v_row
  from public.notification_outbox
  where dedupe_key = 'call:call-sql-outbox-1';
  if v_row.event_type <> 'call' then
    raise exception 'call outbox event_type must be call, got %', v_row.event_type;
  end if;
  if v_row.recipient_user_id <> 'b0000000-0000-0000-0000-00000000000b' then
    raise exception 'call outbox must target the recipient';
  end if;
  if v_row.aggregate_type <> 'call' then
    raise exception 'call outbox aggregate_type must be call, got %', v_row.aggregate_type;
  end if;
  if v_row.payload ->> 'call_id' <> 'call-sql-outbox-1'
    or v_row.payload ->> 'mode' <> 'audio'
    or v_row.payload ->> 'sender_id' <> 'a0000000-0000-0000-0000-00000000000a'
    or v_row.payload ->> 'recipient_id' <> 'b0000000-0000-0000-0000-00000000000b'
    or v_row.payload ->> 'actor_name' <> 'سارة' then
    raise exception 'call outbox payload is incomplete: %', v_row.payload;
  end if;

  if exists (
    select 1 from public.notification_outbox
    where dedupe_key in ('call:call-sql-block-ab', 'call:call-sql-block-ba', 'call:call-sql-muted')
  ) then
    raise exception 'blocked or muted call must not enqueue an outbox event';
  end if;

  -- No public notification row and no fake message row was written.
  select count(*) into v_notifications from public.notifications;
  if v_notifications <> 0 then
    raise exception 'calls must not write public notifications rows, got %', v_notifications;
  end if;
  select count(*) into v_messages from public.messages;
  if v_messages <> 2 then
    raise exception 'calls must not write fake messages rows, got %', v_messages;
  end if;
end
$$;

rollback;
