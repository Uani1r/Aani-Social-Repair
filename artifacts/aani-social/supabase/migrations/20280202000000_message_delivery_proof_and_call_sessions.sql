-- إثبات تسليم الرسائل لكل جهاز + سجل جلسات المكالمات الموثوق
--
-- 20280201000000 — يبني المسار الخادمي الذي تحتاجه المهمتان الأولى والثانية:
--
-- 1) إثبات التسليم (delivered_at):
--    * push-outbox يُصدر لكل (رسالة، جهاز) رمز تأكيد عشوائياً محدود الصلاحية
--      (message_delivery_tokens) ويحفظ تجزئته SHA-256 فقط، ويحمل الرمز في
--      حمولة الإشعار data.delivery_token.
--    * الجهاز (عامل خدمة Web Push أو التطبيق الأصلي) يؤكد وصول الإشعار
--      باستدعاء aani_confirm_message_delivery(p_token_hash) بلا أي جلسة
--      Supabase، لأن الرمز نفسه هو الإذن: مقيد برسالة واحدة وجهاز واحد
--      ومستلم واحد (المستلم يُقرأ من صف الرسالة لا من الطلب) وصالح لمدة محددة.
--    * لكل (رسالة، جهاز) صف تسليم مستقل في message_delivery_receipts، والكتابة
--      idempotent: تكرار التأكيد لا يغيّر شيئاً.
--    * delivered_at يُضبط بـcoalesce فقط (لا يُكتب فوق قيمة قائمة)، وread_at
--      لا يُمَس إطلاقاً: القراءة تبقى مرتبطة بفتح المحادثة وحده.
--    * aani_confirm_message_delivery مفتوحة لـanon لأن عامل الخدمة لا يملك
--      جلسة مستخدم؛ صلاحيتها محصورة في رمز التأكيد وحده ولا تكشف أي بيانات
--      (تعيد boolean فقط)، ولا تستطيع تأكيد رسالة مستخدم آخر بلا رمزها.
--
-- 2) سجل جلسات المكالمات
--    * Broadcast في Realtime يبقى مسار الإشارة السريع، لكن السجل هو مصدر
--      الحقيقة: عند تشغيل التطبيق من جديد أو إيقاظه تُقرأ الجلسة من الخادم
--      (aani_get_active_call_session) فتُستعاد واجهة المكالمة الواردة ببيانات
--      التفاوض (offer) دون الاعتماد على إشارة لحظية فائتة.
--    * الحالات محددة: ringing / accepted / declined / busy / missed / ended.
--    * ringing_expires_at تحدّ صلاحية الرنين؛ قبول مكالمة انتهت صلاحيتها أو
--      مرفوضة أو لمستخدم غير مشارك لا يغيّر الحالة.
--    * ringing_ack_at دليل وصول الرنين فقط ولا يعني القبول أبداً.
--    * call_ice_candidates تحفظ مرشحات ICE على الخادم لكل مكالمة ومرسل بترتيبها
--      فلا تضيع مرشحات أُرسلت أثناء إغلاق تطبيق المستلم.
--    * إنشاء جلسة المكالمة (INSERT في call_sessions) يسجّل حدث Push واحداً
--      event_type='call' في notification_outbox داخل المعاملة نفسها (trigger)،
--      بمعرّف call_id الفريد (dedupe_key='call:<call_id>')، ويحترم الحظر في
--      الاتجاهين وتعطيل إشعارات الرسائل للمستلم، بلا سجل رسالة وهمي ولا إشعار
--      عام في public.notifications. عامل push-outbox يرسله إلى Android عبر FCM
--      وإلى iOS عبر APNs/PushKit (موضوع <bundle>.voip).
--
-- لم يُطبَّق هذا الترحيل على أي مشروع Supabase؛ يُطبَّق يدوياً بعد المراجعة.
-- لا يعدّل أي جدول قائم ولا يحذف أي بيانات.

begin;

-- ============================================================================
-- 1) إثبات تسليم الرسائل
-- ============================================================================

-- رمز تأكيد لكل (رسالة، جهاز): تُحفظ تجزئته فقط (SHA-256 hex).
create table if not exists public.message_delivery_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  message_id uuid not null references public.messages (id) on delete cascade,
  recipient_user_id uuid not null references public.profiles (id) on delete cascade,
  device_token_id uuid references public.device_tokens (id) on delete set null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists message_delivery_tokens_message_idx
  on public.message_delivery_tokens (message_id);

create index if not exists message_delivery_tokens_expires_idx
  on public.message_delivery_tokens (expires_at);

-- دليل تسليم مستقل لكل جهاز: (رسالة، جهاز) مرة واحدة.
create table if not exists public.message_delivery_receipts (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  recipient_user_id uuid not null references public.profiles (id) on delete cascade,
  device_token_id uuid references public.device_tokens (id) on delete set null,
  source text not null default 'web_push'
    check (source in ('web_push', 'android', 'ios', 'realtime')),
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- فهرس فريد يعامل device_token_id = null كقيمة واحدة، فلا يتكرر صف التأكيد
-- نفسه عند إعادة المحاولة أو عند غياب الجهاز.
create unique index if not exists message_delivery_receipts_device_key
  on public.message_delivery_receipts (
    message_id,
    coalesce(device_token_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

create index if not exists message_delivery_receipts_recipient_idx
  on public.message_delivery_receipts (recipient_user_id, received_at desc);

alter table public.message_delivery_tokens enable row level security;
alter table public.message_delivery_receipts enable row level security;

-- لا سياسات RLS: الجدولان للخادم ولدالة التأكيد (SECURITY DEFINER) وحدهما.
revoke all on table public.message_delivery_tokens from public, anon, authenticated;
revoke all on table public.message_delivery_receipts from public, anon, authenticated;
grant select, insert, update, delete on table public.message_delivery_tokens to service_role;
grant select, insert, update on table public.message_delivery_receipts to service_role;

-- إصدار رمز تأكيد لرسالة وجهاز بعينهما (service_role وحده: عامل الإرسال).
-- يعيد وقت انتهاء الصلاحية، أو null إن كانت الرسالة غير موجودة أو الجهاز ليس
-- جهاز المستلم النشط.
create or replace function public.aani_issue_message_delivery_token(
  p_message_id uuid,
  p_device_token_id uuid,
  p_token_hash text,
  p_ttl_seconds integer default 604800
) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
  v_hash text := lower(btrim(coalesce(p_token_hash, '')));
  v_ttl integer := greatest(60, least(coalesce(p_ttl_seconds, 604800), 2592000));
  v_expires timestamptz;
begin
  if p_message_id is null or p_device_token_id is null then
    raise exception 'aani_issue_message_delivery_token: message and device are required'
      using errcode = '22023';
  end if;
  if v_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'aani_issue_message_delivery_token: invalid token hash'
      using errcode = '22023';
  end if;

  select message.recipient_id into v_recipient
  from public.messages as message
  where message.id = p_message_id;

  if v_recipient is null then
    return null;
  end if;

  -- الجهاز يجب أن يكون جهاز المستلم نفسه وما زال نشطاً.
  if not exists (
    select 1
    from public.device_tokens as device
    where device.id = p_device_token_id
      and device.user_id = v_recipient
      and device.revoked_at is null
  ) then
    return null;
  end if;

  v_expires := now() + make_interval(secs => v_ttl);

  insert into public.message_delivery_tokens (
    token_hash, message_id, recipient_user_id, device_token_id, expires_at
  ) values (
    v_hash, p_message_id, v_recipient, p_device_token_id, v_expires
  )
  on conflict (token_hash) do nothing;

  return v_expires;
end
$$;

revoke all on function public.aani_issue_message_delivery_token(uuid, uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.aani_issue_message_delivery_token(uuid, uuid, text, integer)
  to service_role;

-- تأكيد وصول الإشعار إلى الجهاز: بالرمز وحده، بلا جلسة.
-- آمن للتكرار: صف التسليم فريد، وdelivered_at لا يُكتب فوق قيمة قائمة،
-- وread_at لا يُمَس.
create or replace function public.aani_confirm_message_delivery(
  p_token_hash text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text := lower(btrim(coalesce(p_token_hash, '')));
  v_token public.message_delivery_tokens;
  v_recipient uuid;
  v_source text;
begin
  if v_hash !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  select token.* into v_token
  from public.message_delivery_tokens as token
  where token.token_hash = v_hash
    and token.expires_at > now()
  for update;

  if not found then
    return false;
  end if;

  -- المستلم من صف الرسالة نفسه، لا من الطلب.
  select message.recipient_id into v_recipient
  from public.messages as message
  where message.id = v_token.message_id;

  if v_recipient is null or v_recipient <> v_token.recipient_user_id then
    return false;
  end if;

  -- مصدر الدليل من نوع الجهاز المسجّل (لا من الطلب).
  select case
    when device.platform = 'android' then 'android'
    when device.platform = 'ios' then 'ios'
    else 'web_push'
  end into v_source
  from public.device_tokens as device
  where device.id = v_token.device_token_id;
  v_source := coalesce(v_source, 'web_push');

  insert into public.message_delivery_receipts (
    message_id, recipient_user_id, device_token_id, source, received_at
  ) values (
    v_token.message_id, v_recipient, v_token.device_token_id, v_source, now()
  )
  on conflict do nothing;

  update public.message_delivery_tokens as token
  set used_at = coalesce(token.used_at, now())
  where token.token_hash = v_token.token_hash;

  -- التسليم يثبت مرة واحدة: لا يُعاد تغيير time التسليم بعد تثبيته.
  update public.messages as message
  set delivered_at = coalesce(message.delivered_at, now())
  where message.id = v_token.message_id
    and message.recipient_id = v_recipient;

  return true;
end
$$;

-- anon مقصود: عامل الخدمة والتطبيق الأصلي يؤكدان بلا جلسة مستخدم، والرمز
-- نفسه هو الإذن. الدالة تعيد boolean فقط ولا تكشف أي محتوى.
revoke all on function public.aani_confirm_message_delivery(text) from public;
grant execute on function public.aani_confirm_message_delivery(text) to anon, authenticated, service_role;

-- ============================================================================
-- 2) سجل جلسات المكالمات
-- ============================================================================

create table if not exists public.call_sessions (
  call_id text primary key check (length(btrim(call_id)) between 8 and 160),
  caller_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  mode text not null check (mode in ('audio', 'video')),
  status text not null default 'ringing'
    check (status in ('ringing', 'accepted', 'declined', 'busy', 'missed', 'ended')),
  -- بيانات التفاوض اللازمة لاستعادة WebRTC بأمان (offer من المتصل، answer من المستلم).
  offer jsonb,
  answer jsonb,
  caller_name text,
  caller_username text,
  caller_avatar_url text,
  ringing_expires_at timestamptz not null default (now() + interval '45 seconds'),
  ringing_ack_at timestamptz,
  accepted_at timestamptz,
  ended_at timestamptz,
  ended_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint call_sessions_participants_differ check (caller_id <> recipient_id)
);

create index if not exists call_sessions_recipient_idx
  on public.call_sessions (recipient_id, created_at desc);

create index if not exists call_sessions_caller_idx
  on public.call_sessions (caller_id, created_at desc);

create index if not exists call_sessions_active_idx
  on public.call_sessions (status, ringing_expires_at);

-- مرشحات ICE لكل مكالمة: تُحفظ على الخادم مع ترتيبها وصاحبها، فيقرأها الطرف
-- الآخر كاملة عند القبول أو عند وصول الإجابة حتى لو أُرسلت أثناء إغلاق تطبيقه.
create table if not exists public.call_ice_candidates (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  call_id text not null references public.call_sessions (call_id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  candidate jsonb not null,
  renegotiate boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists call_ice_candidates_call_seq_idx
  on public.call_ice_candidates (call_id, seq);

-- لا تكرار للمرشح نفسه من المرسل نفسه في المكالمة نفسها (مع تمييز مرشحات
-- إعادة التفاوض كي لا تُحجب مرشحات جولة جديدة مطابقة).
create unique index if not exists call_ice_candidates_unique_key
  on public.call_ice_candidates (
    call_id,
    sender_id,
    md5(candidate::text || '|' || renegotiate::text)
  );

alter table public.call_ice_candidates enable row level security;
revoke all on table public.call_ice_candidates from public, anon, authenticated;
grant select on table public.call_ice_candidates to authenticated;
grant select, insert, update, delete on table public.call_ice_candidates to service_role;

drop policy if exists "Participants read own call ice candidates" on public.call_ice_candidates;
create policy "Participants read own call ice candidates"
  on public.call_ice_candidates for select to authenticated
  using (
    exists (
      select 1
      from public.call_sessions as session
      where session.call_id = call_ice_candidates.call_id
        and (
          session.caller_id = (select auth.uid())
          or session.recipient_id = (select auth.uid())
        )
    )
  );

-- replica identity كامل: اشتراك Realtime يُصفّي على recipient_id/caller_id،
-- وبلا هذا لا تحمل أحداث UPDATE الأعمدة كاملة.
alter table public.call_sessions replica identity full;

create or replace function public.aani_touch_call_session_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

revoke all on function public.aani_touch_call_session_updated_at() from public, anon, authenticated;

drop trigger if exists aani_touch_call_session_updated_at on public.call_sessions;
create trigger aani_touch_call_session_updated_at
before update on public.call_sessions
for each row execute function public.aani_touch_call_session_updated_at();

alter table public.call_sessions enable row level security;
revoke all on table public.call_sessions from public, anon, authenticated;
-- القراءة للمشاركين فقط عبر RLS؛ كل الكتابة عبر الدوال أدناه.
grant select on table public.call_sessions to authenticated;
grant select, insert, update on table public.call_sessions to service_role;

drop policy if exists "Participants read own call sessions" on public.call_sessions;
create policy "Participants read own call sessions"
  on public.call_sessions for select to authenticated
  using (caller_id = (select auth.uid()) or recipient_id = (select auth.uid()));

-- التحقق من شكل وصف تفاوض SDP: كائن فيه sdp نصي بطول معقول فقط.
create or replace function public.aani_call_description_valid(p_description jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_typeof(p_description) = 'object', false)
    and coalesce(jsonb_typeof(p_description -> 'sdp') = 'string', false)
    and length(coalesce(p_description ->> 'sdp', '')) between 1 and 200000;
$$;

revoke all on function public.aani_call_description_valid(jsonb) from public, anon, authenticated;

-- إنشاء جلسة مكالمة صادرة (المتصل وحده). مكالمة بالمعرّف نفسه مرة ثانية لا
-- تنشئ صفاً جديداً ولا تغيّر الحالة.
create or replace function public.aani_create_call_session(
  p_call_id text,
  p_recipient_id uuid,
  p_mode text,
  p_offer jsonb,
  p_caller_name text default null,
  p_caller_username text default null,
  p_caller_avatar_url text default null
) returns public.call_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_call text := btrim(coalesce(p_call_id, ''));
  v_mode text := lower(btrim(coalesce(p_mode, '')));
  v_row public.call_sessions;
begin
  if v_actor is null then
    raise exception 'aani_create_call_session: authentication required' using errcode = '42501';
  end if;
  if length(v_call) < 8 or length(v_call) > 160 then
    raise exception 'aani_create_call_session: invalid call id' using errcode = '22023';
  end if;
  if p_recipient_id is null or p_recipient_id = v_actor then
    raise exception 'aani_create_call_session: invalid recipient' using errcode = '22023';
  end if;
  if v_mode not in ('audio', 'video') then
    raise exception 'aani_create_call_session: invalid mode' using errcode = '22023';
  end if;
  if not public.aani_call_description_valid(p_offer) then
    raise exception 'aani_create_call_session: invalid offer' using errcode = '22023';
  end if;

  insert into public.call_sessions (
    call_id, caller_id, recipient_id, mode, status, offer,
    caller_name, caller_username, caller_avatar_url
  ) values (
    v_call, v_actor, p_recipient_id, v_mode, 'ringing', p_offer,
    nullif(left(btrim(coalesce(p_caller_name, '')), 80), ''),
    nullif(left(btrim(coalesce(p_caller_username, '')), 40), ''),
    case when coalesce(p_caller_avatar_url, '') ~* '^https?://' then left(btrim(p_caller_avatar_url), 2048) end
  )
  on conflict (call_id) do nothing;

  select session.* into v_row
  from public.call_sessions as session
  where session.call_id = v_call
    and session.caller_id = v_actor;

  return v_row;
end
$$;

revoke all on function public.aani_create_call_session(text, uuid, text, jsonb, text, text, text)
  from public, anon;
grant execute on function public.aani_create_call_session(text, uuid, text, jsonb, text, text, text)
  to authenticated, service_role;

-- قبول المكالمة (المستلم وحده): من ringing فقط، وضمن صلاحية الرنين.
-- مكالمة انتهت صلاحيتها تصبح missed، ومكالمة منتهية أو مرفوضة لا تتغير.
create or replace function public.aani_accept_call_session(
  p_call_id text,
  p_answer jsonb default null
) returns public.call_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.call_sessions;
begin
  if v_actor is null then
    raise exception 'aani_accept_call_session: authentication required' using errcode = '42501';
  end if;

  select session.* into v_row
  from public.call_sessions as session
  where session.call_id = btrim(coalesce(p_call_id, ''))
  for update;

  if not found then
    raise exception 'aani_accept_call_session: call not found' using errcode = 'P0002';
  end if;

  -- مستخدم غير مشارك لا يقبل مكالمة غيره.
  if v_row.recipient_id <> v_actor then
    raise exception 'aani_accept_call_session: not the recipient' using errcode = '42501';
  end if;

  if v_row.status = 'ringing' and v_row.ringing_expires_at <= now() then
    update public.call_sessions as session
    set status = 'missed', ended_at = now(), ended_reason = 'expired'
    where session.call_id = v_row.call_id
    returning session.* into v_row;
    return v_row;
  end if;

  if v_row.status = 'ringing' then
    if p_answer is not null and not public.aani_call_description_valid(p_answer) then
      raise exception 'aani_accept_call_session: invalid answer' using errcode = '22023';
    end if;
    update public.call_sessions as session
    set status = 'accepted',
        accepted_at = coalesce(session.accepted_at, now()),
        answer = coalesce(p_answer, session.answer)
    where session.call_id = v_row.call_id
    returning session.* into v_row;
  end if;

  return v_row;
end
$$;

revoke all on function public.aani_accept_call_session(text, jsonb) from public, anon;
grant execute on function public.aani_accept_call_session(text, jsonb) to authenticated, service_role;

-- التحقق من شكل مرشح ICE: كائن فيه candidate نصي بطول معقول فقط.
create or replace function public.aani_call_candidate_valid(p_candidate jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_typeof(p_candidate) = 'object', false)
    and coalesce(jsonb_typeof(p_candidate -> 'candidate') = 'string', false)
    and length(btrim(coalesce(p_candidate ->> 'candidate', ''))) between 1 and 4096;
$$;

revoke all on function public.aani_call_candidate_valid(jsonb) from public, anon, authenticated;

-- حفظ مرشح ICE للمكالمة (المشارك وحده، والجلسة ما زالت ringing أو accepted).
-- النتيجة حالة صريحة: inserted أو duplicate أو inactive أو unauthorized، فلا
-- يُفسَّر false على أنه نجاح أو فشل بلا تمييز.
create or replace function public.aani_add_call_ice_candidate(
  p_call_id text,
  p_candidate jsonb,
  p_renegotiate boolean default false
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_call text := btrim(coalesce(p_call_id, ''));
  v_session public.call_sessions;
  v_count integer := 0;
begin
  if v_actor is null then
    raise exception 'aani_add_call_ice_candidate: authentication required' using errcode = '42501';
  end if;
  if not public.aani_call_candidate_valid(p_candidate) then
    raise exception 'aani_add_call_ice_candidate: invalid candidate' using errcode = '22023';
  end if;

  select session.* into v_session
  from public.call_sessions as session
  where session.call_id = v_call;

  if not found then
    raise exception 'aani_add_call_ice_candidate: call not found' using errcode = 'P0002';
  end if;
  if v_session.caller_id <> v_actor and v_session.recipient_id <> v_actor then
    return 'unauthorized';
  end if;
  if v_session.status not in ('ringing', 'accepted') then
    return 'inactive';
  end if;

  insert into public.call_ice_candidates (call_id, sender_id, candidate, renegotiate)
  values (v_call, v_actor, p_candidate, coalesce(p_renegotiate, false))
  on conflict do nothing;
  get diagnostics v_count = row_count;

  return case when v_count > 0 then 'inserted' else 'duplicate' end;
end
$$;

revoke all on function public.aani_add_call_ice_candidate(text, jsonb, boolean) from public, anon;
grant execute on function public.aani_add_call_ice_candidate(text, jsonb, boolean)
  to authenticated, service_role;

-- قراءة مرشحات المكالمة للمشارك وحده، بترتيب حفظها. غير المشارك لا يقرأ شيئاً.
create or replace function public.aani_list_call_ice_candidates(
  p_call_id text
) returns setof public.call_ice_candidates
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_call text := btrim(coalesce(p_call_id, ''));
  v_session public.call_sessions;
begin
  if v_actor is null then
    raise exception 'aani_list_call_ice_candidates: authentication required' using errcode = '42501';
  end if;

  select session.* into v_session
  from public.call_sessions as session
  where session.call_id = v_call;

  if not found then
    raise exception 'aani_list_call_ice_candidates: call not found' using errcode = 'P0002';
  end if;
  if v_session.caller_id <> v_actor and v_session.recipient_id <> v_actor then
    raise exception 'aani_list_call_ice_candidates: not a participant' using errcode = '42501';
  end if;

  return query
  select candidate.*
  from public.call_ice_candidates as candidate
  where candidate.call_id = v_call
  order by candidate.seq asc
  limit 500;
end
$$;

revoke all on function public.aani_list_call_ice_candidates(text) from public, anon;
grant execute on function public.aani_list_call_ice_candidates(text)
  to authenticated, service_role;

-- رفض المكالمة (المستلم وحده): من ringing فقط.
create or replace function public.aani_decline_call_session(
  p_call_id text
) returns public.call_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.call_sessions;
begin
  if v_actor is null then
    raise exception 'aani_decline_call_session: authentication required' using errcode = '42501';
  end if;

  select session.* into v_row
  from public.call_sessions as session
  where session.call_id = btrim(coalesce(p_call_id, ''))
  for update;

  if not found then
    raise exception 'aani_decline_call_session: call not found' using errcode = 'P0002';
  end if;

  if v_row.recipient_id <> v_actor then
    raise exception 'aani_decline_call_session: not the recipient' using errcode = '42501';
  end if;

  if v_row.status = 'ringing' then
    update public.call_sessions as session
    set status = 'declined', ended_at = now(), ended_reason = 'declined'
    where session.call_id = v_row.call_id
    returning session.* into v_row;
  end if;

  return v_row;
end
$$;

revoke all on function public.aani_decline_call_session(text) from public, anon;
grant execute on function public.aani_decline_call_session(text) to authenticated, service_role;

-- إنهاء المكالمة (أي مشارك): من أي حالة غير منتهية.
create or replace function public.aani_end_call_session(
  p_call_id text,
  p_reason text default 'ended'
) returns public.call_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := lower(btrim(coalesce(p_reason, 'ended')));
  v_status text;
  v_row public.call_sessions;
begin
  if v_actor is null then
    raise exception 'aani_end_call_session: authentication required' using errcode = '42501';
  end if;

  select session.* into v_row
  from public.call_sessions as session
  where session.call_id = btrim(coalesce(p_call_id, ''))
  for update;

  if not found then
    raise exception 'aani_end_call_session: call not found' using errcode = 'P0002';
  end if;

  if v_row.caller_id <> v_actor and v_row.recipient_id <> v_actor then
    raise exception 'aani_end_call_session: not a participant' using errcode = '42501';
  end if;

  if v_row.status not in ('ringing', 'accepted') then
    return v_row;
  end if;

  v_status := case
    when v_reason = 'busy' and v_row.status = 'ringing' then 'busy'
    when v_reason = 'declined' and v_row.status = 'ringing' then 'declined'
    when v_reason in ('no-answer', 'expired') and v_row.status = 'ringing' then 'missed'
    else 'ended'
  end;

  update public.call_sessions as session
  set status = v_status, ended_at = now(), ended_reason = v_reason
  where session.call_id = v_row.call_id
  returning session.* into v_row;

  return v_row;
end
$$;

revoke all on function public.aani_end_call_session(text, text) from public, anon;
grant execute on function public.aani_end_call_session(text, text) to authenticated, service_role;

-- دليل وصول الرنين فقط (المستلم وحده): لا يغيّر الحالة إلى accepted أبداً.
create or replace function public.aani_ringing_ack_call_session(
  p_call_id text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_count integer := 0;
begin
  if v_actor is null then
    raise exception 'aani_ringing_ack_call_session: authentication required' using errcode = '42501';
  end if;

  update public.call_sessions as session
  set ringing_ack_at = coalesce(session.ringing_ack_at, now())
  where session.call_id = btrim(coalesce(p_call_id, ''))
    and session.recipient_id = v_actor
    and session.status = 'ringing';
  get diagnostics v_count = row_count;

  return v_count > 0;
end
$$;

revoke all on function public.aani_ringing_ack_call_session(text) from public, anon;
grant execute on function public.aani_ringing_ack_call_session(text) to authenticated, service_role;

-- الجلسات النشطة للمستخدم الحالي (للاستعادة عند تشغيل التطبيق أو إيقاظه).
-- مكالمات الرنين المنتهية صلاحيتها تُغلق إلى missed أولاً، فلا تُعرض واجهة
-- اتصال لمكالمة انتهت.
create or replace function public.aani_get_active_call_session()
returns setof public.call_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'aani_get_active_call_session: authentication required' using errcode = '42501';
  end if;

  update public.call_sessions as session
  set status = 'missed', ended_at = now(), ended_reason = 'expired'
  where session.status = 'ringing'
    and session.ringing_expires_at <= now()
    and (session.caller_id = v_actor or session.recipient_id = v_actor);

  return query
  select session.*
  from public.call_sessions as session
  where (session.caller_id = v_actor or session.recipient_id = v_actor)
    and (
      session.status = 'accepted'
      or (session.status = 'ringing' and session.ringing_expires_at > now())
    )
  order by session.created_at desc
  limit 3;
end
$$;

revoke all on function public.aani_get_active_call_session() from public, anon;
grant execute on function public.aani_get_active_call_session() to authenticated, service_role;

-- ============================================================================
-- 3) أحداث Push للمكالمات الواردة (notification_outbox)
-- ============================================================================

-- إدراج حدث outbox واحد لكل جلسة مكالمة جديدة داخل معاملة الإنشاء نفسها.
-- لا يُنشئ صفاً في messages ولا في notifications؛ الحمولة تحمل الحقول التي
-- تحتاجها الخدمة الأصلية (Android) وPushKit/CallKit (iOS).
-- يُحترم الحظر في الاتجاهين، وإعداد إشعارات الرسائل للمستلم (لا مفتاح calls
-- مستقل في التطبيق)، وdedupe_key يمنع التكرار لنفس call_id.
create or replace function public.aani_enqueue_call_session_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_name text;
  v_disabled boolean := false;
begin
  if new.caller_id is null or new.recipient_id is null or new.caller_id = new.recipient_id then
    return new;
  end if;

  -- الحظر في أي اتجاه يمنع الحدث (يدعم blocked_id وblocked_user_id).
  if exists (
    select 1
    from public.user_blocks as blocked
    where (
      blocked.blocker_id = new.recipient_id
      and coalesce(
        to_jsonb(blocked) ->> 'blocked_user_id',
        to_jsonb(blocked) ->> 'blocked_id'
      ) = new.caller_id::text
    )
    or (
      blocked.blocker_id = new.caller_id
      and coalesce(
        to_jsonb(blocked) ->> 'blocked_user_id',
        to_jsonb(blocked) ->> 'blocked_id'
      ) = new.recipient_id::text
    )
  ) then
    return new;
  end if;

  select coalesce(profile.notification_settings -> 'messages' = 'false'::jsonb, false)
    into v_disabled
  from public.profiles as profile
  where profile.id = new.recipient_id;

  if coalesce(v_disabled, false) then
    return new;
  end if;

  select coalesce(
    nullif(btrim(coalesce(new.caller_name, '')), ''),
    nullif(btrim(coalesce(to_jsonb(profile) ->> 'display_name', '')), ''),
    nullif(btrim(coalesce(to_jsonb(profile) ->> 'full_name', '')), ''),
    nullif(btrim(coalesce(to_jsonb(profile) ->> 'username', '')), ''),
    ''
  )
    into v_actor_name
  from public.profiles as profile
  where profile.id = new.caller_id;

  v_actor_name := coalesce(
    nullif(btrim(coalesce(v_actor_name, '')), ''),
    nullif(btrim(coalesce(new.caller_name, '')), ''),
    ''
  );

  insert into public.notification_outbox (
    recipient_user_id, event_type, aggregate_type, aggregate_id, reference_id, dedupe_key, payload
  ) values (
    new.recipient_id,
    'call',
    'call',
    null,
    null,
    'call:' || new.call_id,
    jsonb_build_object(
      'call_id', new.call_id,
      'mode', new.mode,
      'sender_id', new.caller_id,
      'actor_name', v_actor_name,
      'recipient_id', new.recipient_id,
      'caller_name', coalesce(new.caller_name, '')
    )
  )
  on conflict (dedupe_key) do nothing;

  return new;
end
$$;

revoke all on function public.aani_enqueue_call_session_push() from public, anon, authenticated;

drop trigger if exists aani_enqueue_call_session_push on public.call_sessions;
create trigger aani_enqueue_call_session_push
after insert on public.call_sessions
for each row execute function public.aani_enqueue_call_session_push();

-- عامل الإرسال يسلّم أيضاً إلى أجهزة iOS الأصلية (APNs/PushKit) لا FCM وحده:
-- توسيع الصفوف النشطة من provider='fcm' وحدها إلى كل المزوّدين المدعومين.
create or replace function public.aani_ensure_notification_deliveries(
  p_outbox_id uuid
) returns setof public.notification_outbox_deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
begin
  if p_outbox_id is null then
    raise exception 'aani_ensure_notification_deliveries: outbox id required' using errcode = '22023';
  end if;

  select task.recipient_user_id into v_recipient
  from public.notification_outbox as task
  where task.id = p_outbox_id;

  if v_recipient is null then
    return;
  end if;

  insert into public.notification_outbox_deliveries (
    outbox_id, device_token_id, recipient_user_id
  )
  select p_outbox_id, device.id, v_recipient
  from public.device_tokens as device
  where device.user_id = v_recipient
    and device.provider in ('fcm', 'apns', 'pushkit')
    and device.revoked_at is null
  on conflict on constraint notification_outbox_deliveries_pair_key do nothing;

  return query
  select delivery.*
  from public.notification_outbox_deliveries as delivery
  where delivery.outbox_id = p_outbox_id
  order by delivery.created_at asc, delivery.id asc;
end
$$;

revoke all on function public.aani_ensure_notification_deliveries(uuid) from public, anon, authenticated;
grant execute on function public.aani_ensure_notification_deliveries(uuid) to service_role;

-- بثّ تغييرات السجل للعملاء (إشارة إضافية فوق Broadcast، لا بديل عنه).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'call_sessions'
     ) then
    alter publication supabase_realtime add table public.call_sessions;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
