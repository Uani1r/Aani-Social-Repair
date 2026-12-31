-- =====================================================================
-- نظام محادثات الدعم (Support Chat) — ترحيل مستقل (20280211000000)
-- =====================================================================
-- * للزائر (هوية زائر برمز عشوائي قوي يُخزَّن بصمته فقط) وللمستخدم المسجل.
-- * كل الوصول للجداول من الخادم الموثوق (service_role) أو دوال SECURITY
--   DEFINER فقط: RLS مغلق بلا أي سياسة، ولا صلاحيات مباشرة لـanon/authenticated.
-- * ترحيب واحد لكل محادثة عبر قيد idempotency_key فريد لكل محادثة.
-- * دمج محادثة الزائر بالحساب ذرّي (idempotent) دون حذف قبل النقل.
-- * انتهاء الصلاحية بعد 7 أيام محسوب خادمياً من إعداد
--   SUPPORT_RETENTION_MODE ('created_at' أو 'last_activity_at').
-- * حذف الملفات الفعلية عبر outbox مستقل (نفس مبدأ media_deletion_outbox).
-- * صلاحية إدارة مستقلة: admin.support_chats.manage (اختيارية، لا تُمنح
--   افتراضياً لأي حساب).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1) إعداد الاحتفاظ وصلاحية الإدارة الجديدة
-- ---------------------------------------------------------------------
create table if not exists public.support_settings (
  id boolean primary key default true check (id),
  retention_mode text not null default 'last_activity_at'
    check (retention_mode in ('created_at', 'last_activity_at')),
  updated_at timestamptz not null default now()
);
insert into public.support_settings (id, retention_mode)
values (true, 'last_activity_at')
on conflict (id) do nothing;

alter table public.support_settings enable row level security;
revoke all on table public.support_settings from public, anon, authenticated;
grant all on table public.support_settings to service_role;

-- الصلاحية الجديدة اختيارية: لا تُمنح افتراضياً لأي حساب إداري.
create or replace function public._aani_admin_opt_in_permissions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'admin.problem_reports.read',
    'admin.gifts.grant',
    'profile.visitors.read',
    'admin.support_chats.manage'
  ]::text[]
$$;
revoke all on function public._aani_admin_opt_in_permissions()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) الجداول
-- ---------------------------------------------------------------------
create table if not exists public.support_guest_identities (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  linked_user_id uuid references auth.users (id) on delete set null,
  platform text not null default 'web'
    check (platform in ('web', 'android', 'ios'))
);

create table if not exists public.support_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  guest_identity_id uuid references public.support_guest_identities (id) on delete set null,
  created_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'open'
    check (status in ('open', 'pending', 'closed')),
  welcome_created_at timestamptz,
  merged_into uuid references public.support_threads (id) on delete set null,
  created_via text not null default 'web'
    check (created_via in ('web', 'android', 'ios', 'account')),
  closed_at timestamptz,
  channel_secret text not null
    default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  constraint support_threads_owner
    check (user_id is not null or guest_identity_id is not null)
);

comment on table public.support_threads is
  'Support chat threads (guest or account). RLS closed; server and SECURITY DEFINER functions only.';

create index if not exists support_threads_user_idx
  on public.support_threads (user_id, created_at desc);
create index if not exists support_threads_guest_idx
  on public.support_threads (guest_identity_id, created_at desc);
create index if not exists support_threads_expires_idx
  on public.support_threads (expires_at);

-- محادثة نشطة واحدة فقط لكل هوية (زائر أو حساب) في وقت واحد.
create unique index if not exists support_threads_active_user_uidx
  on public.support_threads (user_id)
  where user_id is not null and merged_into is null and closed_at is null and status <> 'closed';
create unique index if not exists support_threads_active_guest_uidx
  on public.support_threads (guest_identity_id)
  where guest_identity_id is not null and merged_into is null and closed_at is null and status <> 'closed';

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.support_threads (id) on delete cascade,
  sender_type text not null check (sender_type in ('user', 'support', 'system')),
  body text not null default '',
  created_at timestamptz not null default now(),
  idempotency_key text,
  attachment_id uuid,
  constraint support_messages_body_length check (length(body) <= 5000),
  constraint support_messages_has_content
    check (length(btrim(body)) > 0 or attachment_id is not null)
);

create unique index if not exists support_messages_idempotency_uidx
  on public.support_messages (thread_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists support_messages_thread_idx
  on public.support_messages (thread_id, created_at asc);

create table if not exists public.support_attachments (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.support_threads (id) on delete cascade,
  message_id uuid references public.support_messages (id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 5242880),
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.support_messages'::regclass
      and conname = 'support_messages_attachment_fk'
  ) then
    alter table public.support_messages
      add constraint support_messages_attachment_fk
      foreign key (attachment_id) references public.support_attachments (id) on delete set null;
  end if;
end $$;

create index if not exists support_attachments_thread_idx
  on public.support_attachments (thread_id, created_at asc);

create table if not exists public.support_attachment_deletion_outbox (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null unique,
  created_at timestamptz not null default now(),
  attempts integer not null default 0,
  processed_at timestamptz,
  last_error text,
  claim_token uuid,
  claimed_at timestamptz
);

-- كل مرفق محذوف (حذف محادثة أو تنظيف منتهية) يُسجَّل مساره لحذف الملف الفعلي.
create or replace function public.aani_support_queue_attachment_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.support_attachment_deletion_outbox (storage_path)
  values (old.storage_path)
  on conflict (storage_path) do update
    set processed_at = null,
        last_error = null,
        claim_token = null,
        claimed_at = null;
  return old;
end;
$$;

drop trigger if exists support_attachments_queue_deletion on public.support_attachments;
create trigger support_attachments_queue_deletion
  after delete on public.support_attachments
  for each row execute function public.aani_support_queue_attachment_deletion();

alter table public.support_guest_identities enable row level security;
alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;
alter table public.support_attachments enable row level security;
alter table public.support_attachment_deletion_outbox enable row level security;

revoke all on table public.support_guest_identities from public, anon, authenticated;
revoke all on table public.support_threads from public, anon, authenticated;
revoke all on table public.support_messages from public, anon, authenticated;
revoke all on table public.support_attachments from public, anon, authenticated;
revoke all on table public.support_attachment_deletion_outbox from public, anon, authenticated;

grant all on table public.support_guest_identities to service_role;
grant all on table public.support_threads to service_role;
grant all on table public.support_messages to service_role;
grant all on table public.support_attachments to service_role;
grant all on table public.support_attachment_deletion_outbox to service_role;

-- ---------------------------------------------------------------------
-- 3) حساب الانتهاء (7 أيام وفق إعداد الاحتفاظ، بلا ساعة عميل)
-- ---------------------------------------------------------------------
create or replace function public.aani_support_compute_expires(
  p_mode text,
  p_created_at timestamptz,
  p_last_activity_at timestamptz
)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select (case when p_mode = 'created_at' then p_created_at else p_last_activity_at end)
    + interval '7 days'
$$;

create or replace function public.aani_support_expiry_for(
  p_created_at timestamptz,
  p_last_activity_at timestamptz
)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_mode text;
begin
  select retention_mode into v_mode from public.support_settings where id = true;
  return public.aani_support_compute_expires(
    coalesce(v_mode, 'last_activity_at'),
    coalesce(p_created_at, now()),
    coalesce(p_last_activity_at, p_created_at, now())
  );
end;
$$;
revoke all on function public.aani_support_expiry_for(timestamptz, timestamptz)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4) الترحيب الواحد + تحديث النشاط + بث Realtime الخاص
-- ---------------------------------------------------------------------
create or replace function public.aani_support_broadcast(
  p_topic text,
  p_event text,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_topic is null or p_topic = '' or p_topic not like 'support:%' then
    return;
  end if;
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    perform realtime.send(p_payload, p_event, p_topic, true);
  elsif to_regclass('realtime.messages') is not null then
    insert into realtime.messages (topic, extension, payload, event, private)
    values (p_topic, 'broadcast', p_payload, p_event, true);
  end if;
exception
  when others then
    null; -- غياب Realtime لا يفشل رسالة مستخدم
end;
$$;

create or replace function public.aani_support_welcome_body()
returns text
language sql
immutable
set search_path = ''
as $$
  select 'أهلاً بك في آني' || E'\n\n' ||
    'شكراً لتواصلك معنا. ستبقى هذه المحادثة محفوظة تلقائياً لمتابعة رسائلك، يرجى الانتظار لحين الرد من قبل الدعم.'
$$;

create or replace function public.aani_support_ensure_welcome(p_thread_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_thread public.support_threads%rowtype;
begin
  select * into v_thread from public.support_threads where id = p_thread_id for update;
  if not found then
    raise exception 'SUPPORT_THREAD_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_thread.welcome_created_at is not null then
    return;
  end if;
  insert into public.support_messages (thread_id, sender_type, body, idempotency_key)
  values (p_thread_id, 'system', public.aani_support_welcome_body(), 'welcome')
  on conflict do nothing;
  update public.support_threads
  set welcome_created_at = coalesce(welcome_created_at, now())
  where id = p_thread_id;
end;
$$;

create or replace function public.aani_support_touch_thread_on_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_thread public.support_threads%rowtype;
  v_now timestamptz := now();
begin
  select * into v_thread from public.support_threads where id = new.thread_id for update;
  if not found then
    return new;
  end if;

  update public.support_threads
  set last_activity_at = greatest(last_activity_at, v_now),
      expires_at = public.aani_support_expiry_for(
        created_at,
        greatest(last_activity_at, v_now)
      ),
      status = case
        when new.sender_type = 'user' then 'pending'
        when new.sender_type = 'support' then 'open'
        else status
      end,
      closed_at = case
        when new.sender_type = 'support' then null
        else closed_at
      end
  where id = v_thread.id
  returning * into v_thread;

  perform public.aani_support_broadcast(
    'support:' || v_thread.id::text || ':' || v_thread.channel_secret,
    'support-message',
    jsonb_build_object(
      'threadId', v_thread.id,
      'messageId', new.id,
      'senderType', new.sender_type,
      'body', new.body,
      'attachmentId', new.attachment_id,
      'createdAt', new.created_at
    )
  );
  perform public.aani_support_broadcast(
    'support:admin',
    'support-thread-updated',
    jsonb_build_object(
      'threadId', v_thread.id,
      'status', v_thread.status,
      'lastActivityAt', v_thread.last_activity_at,
      'messageId', new.id,
      'senderType', new.sender_type
    )
  );
  return new;
end;
$$;

drop trigger if exists support_messages_touch_thread on public.support_messages;
create trigger support_messages_touch_thread
  after insert on public.support_messages
  for each row execute function public.aani_support_touch_thread_on_message();

-- ---------------------------------------------------------------------
-- 5) إنشاء/جلب المحادثة النشطة (تنتهي المنتهية أولاً وتنشئ ترحيباً واحداً)
-- ---------------------------------------------------------------------
create or replace function public.aani_support_ensure_thread(
  p_user_id uuid,
  p_guest_identity_id uuid,
  p_created_via text default 'web'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_thread public.support_threads%rowtype;
  v_via text := coalesce(nullif(btrim(coalesce(p_created_via, '')), ''), 'web');
  v_lock_key bigint;
begin
  if p_user_id is null and p_guest_identity_id is null then
    raise exception 'SUPPORT_OWNER_REQUIRED' using errcode = '22023';
  end if;
  if p_user_id is not null and p_guest_identity_id is not null then
    raise exception 'SUPPORT_OWNER_AMBIGUOUS' using errcode = '22023';
  end if;

  v_lock_key := hashtextextended(
    case when p_user_id is not null then 'user:' || p_user_id::text
         else 'guest:' || p_guest_identity_id::text end,
    0
  );
  perform pg_advisory_xact_lock(v_lock_key);

  -- إنهاء المحادثات المنتهية للهوية نفسها قبل إنشاء/إعادة استخدام نشطة.
  update public.support_threads
  set status = 'closed', closed_at = v_now
  where closed_at is null
    and merged_into is null
    and expires_at <= v_now
    and ((p_user_id is not null and user_id = p_user_id)
      or (p_guest_identity_id is not null and guest_identity_id = p_guest_identity_id));

  select * into v_thread
  from public.support_threads
  where closed_at is null
    and merged_into is null
    and status <> 'closed'
    and expires_at > v_now
    and ((p_user_id is not null and user_id = p_user_id)
      or (p_guest_identity_id is not null and guest_identity_id = p_guest_identity_id))
  order by created_at desc
  limit 1;

  if not found then
    insert into public.support_threads (user_id, guest_identity_id, created_via, expires_at)
    values (
      p_user_id,
      p_guest_identity_id,
      v_via,
      public.aani_support_compute_expires('created_at', v_now, v_now)
    )
    returning * into v_thread;
  end if;

  perform public.aani_support_ensure_welcome(v_thread.id);

  select * into v_thread from public.support_threads where id = v_thread.id;

  return jsonb_build_object(
    'id', v_thread.id,
    'userId', v_thread.user_id,
    'guestIdentityId', v_thread.guest_identity_id,
    'createdAt', v_thread.created_at,
    'lastActivityAt', v_thread.last_activity_at,
    'expiresAt', v_thread.expires_at,
    'status', v_thread.status,
    'createdVia', v_thread.created_via,
    'welcomeCreatedAt', v_thread.welcome_created_at,
    'channelTopic', 'support:' || v_thread.id::text || ':' || v_thread.channel_secret
  );
end;
$$;
revoke all on function public.aani_support_ensure_thread(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.aani_support_ensure_thread(uuid, uuid, text)
  to service_role;

-- ---------------------------------------------------------------------
-- 6) دمج محادثة الزائر بالحساب — ذرّي وIdempotent وبلا حذف قبل النقل
-- ---------------------------------------------------------------------
create or replace function public.aani_support_link_guest(
  p_token_hash text,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_identity public.support_guest_identities%rowtype;
  v_source public.support_threads%rowtype;
  v_target public.support_threads%rowtype;
  v_dup record;
  v_result jsonb;
begin
  if p_user_id is null then
    raise exception 'SUPPORT_USER_REQUIRED' using errcode = '22023';
  end if;
  if p_token_hash is null or length(btrim(p_token_hash)) < 16 then
    raise exception 'SUPPORT_GUEST_TOKEN_INVALID' using errcode = '22023';
  end if;

  select * into v_identity
  from public.support_guest_identities
  where token_hash = p_token_hash
  for update;

  if not found or v_identity.revoked_at is not null then
    -- رمز زائر غير معروف/ملغى: أنشئ/أرجع محادثة الحساب وحدها.
    v_result := public.aani_support_ensure_thread(p_user_id, null, 'account');
    return v_result || jsonb_build_object('linked', false);
  end if;
  if v_identity.linked_user_id is not null and v_identity.linked_user_id <> p_user_id then
    raise exception 'SUPPORT_GUEST_TOKEN_OWNED_BY_ANOTHER_USER' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('support-link:' || p_user_id::text, 0));

  -- محادثة الحساب النشطة (الأساسية إن وُجدت).
  update public.support_threads
  set status = 'closed', closed_at = v_now
  where user_id = p_user_id and closed_at is null and merged_into is null
    and expires_at <= v_now;

  select * into v_target
  from public.support_threads
  where user_id = p_user_id and closed_at is null and merged_into is null
    and status <> 'closed' and expires_at > v_now
  order by created_at asc
  limit 1;

  -- محادثة الزائر النشطة.
  update public.support_threads
  set status = 'closed', closed_at = v_now
  where guest_identity_id = v_identity.id and closed_at is null and merged_into is null
    and expires_at <= v_now;

  select * into v_source
  from public.support_threads
  where guest_identity_id = v_identity.id and user_id is null
    and closed_at is null and merged_into is null
    and status <> 'closed' and expires_at > v_now
  order by created_at desc
  limit 1;

  if v_source.id is not null and v_target.id is null then
    -- ترقية محادثة الزائر إلى محادثة الحساب الأساسية (بلا حذف).
    update public.support_threads
    set user_id = p_user_id,
        guest_identity_id = null,
        last_activity_at = greatest(last_activity_at, v_now),
        expires_at = public.aani_support_expiry_for(created_at, greatest(last_activity_at, v_now))
    where id = v_source.id
    returning * into v_target;
  elsif v_source.id is not null and v_target.id is not null and v_source.id <> v_target.id then
    -- دمج رسائل الزائر في محادثة الحساب: إزالة التكرار بـidempotency_key مع
    -- نقل مرفقات الرسالة المكررة إلى رسالة الحساب المطابقة، ثم نقل الباقي.
    for v_dup in
      select m.id as duplicate_id, t.id as target_id
      from public.support_messages m
      join public.support_messages t
        on t.thread_id = v_target.id
       and m.idempotency_key is not null
       and t.idempotency_key = m.idempotency_key
      where m.thread_id = v_source.id
    loop
      update public.support_attachments
      set thread_id = v_target.id, message_id = v_dup.target_id
      where thread_id = v_source.id and message_id = v_dup.duplicate_id;
      update public.support_messages t
      set attachment_id = (
        select a.id from public.support_attachments a
        where a.message_id = t.id
        order by a.created_at asc limit 1
      )
      where t.id = v_dup.target_id;
      delete from public.support_messages where id = v_dup.duplicate_id;
    end loop;

    update public.support_attachments
    set thread_id = v_target.id
    where thread_id = v_source.id;

    update public.support_messages
    set thread_id = v_target.id
    where thread_id = v_source.id
      and not exists (
        select 1 from public.support_messages t
        where t.thread_id = v_target.id
          and t.idempotency_key is not null
          and t.idempotency_key = support_messages.idempotency_key
      );

    -- ما تبقى (تعارض فريد غير متوقع) يُترك في المصدر ولا يُحذف بصمت.
    if exists (select 1 from public.support_messages where thread_id = v_source.id) then
      raise exception 'SUPPORT_LINK_DUPLICATE_UNRESOLVED' using errcode = '23505';
    end if;

    update public.support_threads
    set merged_into = v_target.id,
        closed_at = v_now,
        status = 'closed',
        expires_at = v_target.expires_at
    where id = v_source.id;

    update public.support_threads
    set last_activity_at = greatest(last_activity_at, v_now),
        expires_at = public.aani_support_expiry_for(created_at, greatest(last_activity_at, v_now))
    where id = v_target.id
    returning * into v_target;
  elsif v_target.id is null then
    -- لا توجد محادثة زائر نشطة ولا محادثة حساب: أنشئ محادثة الحساب وأبطل الرمز.
    update public.support_guest_identities
    set linked_user_id = p_user_id,
        revoked_at = coalesce(revoked_at, v_now),
        last_seen_at = v_now
    where id = v_identity.id;
    v_result := public.aani_support_ensure_thread(p_user_id, null, 'account');
    return v_result || jsonb_build_object('linked', true);
  end if;

  -- إبطال رمز الزائر بعد الربط (يمنع وصول جلسة زائر جديدة لمحادثة الحساب).
  update public.support_guest_identities
  set linked_user_id = p_user_id,
      revoked_at = coalesce(revoked_at, v_now),
      last_seen_at = v_now
  where id = v_identity.id;

  select * into v_target from public.support_threads where id = v_target.id;
  perform public.aani_support_ensure_welcome(v_target.id);
  select * into v_target from public.support_threads where id = v_target.id;

  return jsonb_build_object(
    'id', v_target.id,
    'userId', v_target.user_id,
    'guestIdentityId', v_target.guest_identity_id,
    'createdAt', v_target.created_at,
    'lastActivityAt', v_target.last_activity_at,
    'expiresAt', v_target.expires_at,
    'status', v_target.status,
    'createdVia', v_target.created_via,
    'welcomeCreatedAt', v_target.welcome_created_at,
    'channelTopic', 'support:' || v_target.id::text || ':' || v_target.channel_secret,
    'linked', true
  );
end;
$$;
revoke all on function public.aani_support_link_guest(text, uuid)
  from public, anon, authenticated;
grant execute on function public.aani_support_link_guest(text, uuid)
  to service_role;

-- إلغاء صلاحية رمز زائر عند تسجيل الخروج.
create or replace function public.aani_support_revoke_guest(p_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
begin
  update public.support_guest_identities
  set revoked_at = coalesce(revoked_at, now())
  where token_hash = p_token_hash and revoked_at is null;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;
revoke all on function public.aani_support_revoke_guest(text)
  from public, anon, authenticated;
grant execute on function public.aani_support_revoke_guest(text)
  to service_role;

-- ---------------------------------------------------------------------
-- 6ب) إرسال رسالة المستخدم/الزائر ذرّياً مع ربط المرفق (Idempotent)
-- ---------------------------------------------------------------------
create or replace function public.aani_support_post_user_message(
  p_thread_id uuid,
  p_body text,
  p_idempotency_key text default null,
  p_attachment_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_thread public.support_threads%rowtype;
  v_attachment public.support_attachments%rowtype;
  v_message public.support_messages%rowtype;
begin
  if p_thread_id is null then
    raise exception 'SUPPORT_THREAD_ID_REQUIRED' using errcode = '22023';
  end if;
  if length(v_body) > 5000 then
    raise exception 'SUPPORT_MESSAGE_INVALID' using errcode = '22023';
  end if;
  if length(v_body) = 0 and p_attachment_id is null then
    raise exception 'SUPPORT_MESSAGE_INVALID' using errcode = '22023';
  end if;

  select * into v_thread
  from public.support_threads
  where id = p_thread_id
    and expires_at > now()
    and merged_into is null
    and closed_at is null
  for update;
  if not found then
    raise exception 'SUPPORT_THREAD_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_key is not null then
    select * into v_message
    from public.support_messages
    where thread_id = p_thread_id and idempotency_key = v_key;
    if found then
      return jsonb_build_object(
        'id', v_message.id,
        'createdAt', v_message.created_at,
        'duplicate', true
      );
    end if;
  end if;

  if p_attachment_id is not null then
    select * into v_attachment
    from public.support_attachments
    where id = p_attachment_id
      and thread_id = p_thread_id
      and message_id is null
    for update;
    if not found then
      raise exception 'SUPPORT_ATTACHMENT_INVALID' using errcode = '42501';
    end if;
  end if;

  insert into public.support_messages
    (thread_id, sender_type, body, idempotency_key, attachment_id)
  values
    (p_thread_id, 'user', v_body, v_key, p_attachment_id)
  returning * into v_message;

  if p_attachment_id is not null then
    update public.support_attachments
    set message_id = v_message.id
    where id = p_attachment_id;
  end if;

  return jsonb_build_object(
    'id', v_message.id,
    'createdAt', v_message.created_at,
    'duplicate', false
  );
end;
$$;
revoke all on function public.aani_support_post_user_message(uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.aani_support_post_user_message(uuid, text, text, uuid)
  to service_role;

-- ---------------------------------------------------------------------
-- 7) دوال الإدارة — تفرض admin.support_chats.manage خادمياً
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_support_threads(
  p_status text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.support_chats.manage');

  if v_status is not null and v_status not in ('open', 'pending', 'closed') then
    raise exception 'SUPPORT_STATUS_INVALID' using errcode = '22023';
  end if;

  select count(*) into v_total
  from public.support_threads t
  where t.merged_into is null
    and t.expires_at > now()
    and (v_status is null or t.status = v_status);

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', row.id,
      'status', row.status,
      'createdAt', row.created_at,
      'lastActivityAt', row.last_activity_at,
      'expiresAt', row.expires_at,
      'createdVia', row.created_via,
      'messageCount', row.message_count,
      'lastMessage', row.last_message,
      'waitingForSupport', row.waiting_for_support,
      'requester', jsonb_build_object(
        'kind', case when row.user_id is null then 'guest' else 'account' end,
        'userId', row.user_id,
        'fullName', row.full_name,
        'username', row.username,
        'avatarUrl', row.avatar_url
      )
    ) order by row.last_activity_at desc
  ), '[]'::jsonb)
  into v_rows
  from (
    select t.id, t.status, t.created_at, t.last_activity_at, t.expires_at, t.created_via,
           t.user_id, p.full_name, p.username, p.avatar_url,
           (select count(*) from public.support_messages m where m.thread_id = t.id) as message_count,
           (select case when m.sender_type = 'system' then null else left(m.body, 140) end
            from public.support_messages m where m.thread_id = t.id
            order by m.created_at desc, m.id desc limit 1) as last_message,
           exists (
             select 1 from public.support_messages m
             where m.thread_id = t.id
               and m.sender_type = 'user'
               and m.created_at > coalesce(
                 (select max(s.created_at) from public.support_messages s
                  where s.thread_id = t.id and s.sender_type = 'support'),
                 '-infinity'::timestamptz
               )
           ) as waiting_for_support
    from public.support_threads t
    left join public.profiles p on p.id = t.user_id
    where t.merged_into is null
      and t.expires_at > now()
      and (v_status is null or t.status = v_status)
    order by t.last_activity_at desc
    limit v_limit offset v_offset
  ) as row;

  return jsonb_build_object(
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows
  );
end;
$$;

create or replace function public.aani_admin_support_thread(p_thread_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_thread record;
  v_messages jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.support_chats.manage');
  if p_thread_id is null then
    raise exception 'SUPPORT_THREAD_ID_REQUIRED' using errcode = '22023';
  end if;

  select t.id, t.status, t.created_at, t.last_activity_at, t.expires_at, t.created_via,
         t.user_id, p.full_name, p.username, p.avatar_url
  into v_thread
  from public.support_threads t
  left join public.profiles p on p.id = t.user_id
  where t.id = p_thread_id
    and t.expires_at > now()
    and t.merged_into is null;

  if not found then
    raise exception 'SUPPORT_THREAD_NOT_FOUND' using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', m.id,
      'senderType', m.sender_type,
      'body', m.body,
      'createdAt', m.created_at,
      'idempotencyKey', m.idempotency_key,
      'attachment', case when a.id is null then null else jsonb_build_object(
        'id', a.id,
        'fileName', a.file_name,
        'mimeType', a.mime_type,
        'fileSize', a.file_size,
        'storagePath', a.storage_path
      ) end
    ) order by m.created_at asc, m.id asc
  ), '[]'::jsonb)
  into v_messages
  from public.support_messages m
  left join public.support_attachments a on a.id = m.attachment_id
  where m.thread_id = p_thread_id;

  return jsonb_build_object(
    'id', v_thread.id,
    'status', v_thread.status,
    'createdAt', v_thread.created_at,
    'lastActivityAt', v_thread.last_activity_at,
    'expiresAt', v_thread.expires_at,
    'createdVia', v_thread.created_via,
    'requester', jsonb_build_object(
      'kind', case when v_thread.user_id is null then 'guest' else 'account' end,
      'userId', v_thread.user_id,
      'fullName', v_thread.full_name,
      'username', v_thread.username,
      'avatarUrl', v_thread.avatar_url
    ),
    'messages', v_messages
  );
end;
$$;

create or replace function public.aani_admin_support_reply(
  p_thread_id uuid,
  p_body text,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_thread public.support_threads%rowtype;
  v_message public.support_messages%rowtype;
begin
  perform public._aani_admin_require('admin.support_chats.manage');
  if p_thread_id is null then
    raise exception 'SUPPORT_THREAD_ID_REQUIRED' using errcode = '22023';
  end if;
  if length(v_body) < 1 or length(v_body) > 5000 then
    raise exception 'SUPPORT_MESSAGE_INVALID' using errcode = '22023';
  end if;
  -- قفل صف المحادثة يمنع طلبي رد متزامنين بالمفتاح نفسه من إنشاء رسالتين.
  select * into v_thread
  from public.support_threads
  where id = p_thread_id and expires_at > now() and merged_into is null
  for update;
  if not found then
    raise exception 'SUPPORT_THREAD_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_key is not null then
    select * into v_message from public.support_messages
    where thread_id = p_thread_id and idempotency_key = v_key;
    if found then
      return jsonb_build_object('id', v_message.id, 'createdAt', v_message.created_at, 'duplicate', true);
    end if;
  end if;

  insert into public.support_messages (thread_id, sender_type, body, idempotency_key)
  values (p_thread_id, 'support', v_body, v_key)
  returning * into v_message;

  return jsonb_build_object('id', v_message.id, 'createdAt', v_message.created_at, 'duplicate', false);
end;
$$;

create or replace function public.aani_admin_support_set_status(
  p_thread_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_thread public.support_threads%rowtype;
begin
  perform public._aani_admin_require('admin.support_chats.manage');
  if p_thread_id is null then
    raise exception 'SUPPORT_THREAD_ID_REQUIRED' using errcode = '22023';
  end if;
  if p_status not in ('open', 'pending', 'closed') then
    raise exception 'SUPPORT_STATUS_INVALID' using errcode = '22023';
  end if;

  update public.support_threads
  set status = p_status,
      closed_at = case when p_status = 'closed' then now() else null end
  where id = p_thread_id
    and expires_at > now()
    and merged_into is null
  returning * into v_thread;

  if not found then
    raise exception 'SUPPORT_THREAD_NOT_FOUND' using errcode = 'P0002';
  end if;

  perform public.aani_support_broadcast(
    'support:admin',
    'support-thread-updated',
    jsonb_build_object('threadId', v_thread.id, 'status', v_thread.status, 'lastActivityAt', v_thread.last_activity_at)
  );
  return jsonb_build_object('id', v_thread.id, 'status', v_thread.status);
end;
$$;

-- بيانات مرفق لإدارة الدعم (لإنشاء رابط موقّع من الخادم بعد التحقق).
create or replace function public.aani_admin_support_attachment(p_attachment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row record;
begin
  perform public._aani_admin_require('admin.support_chats.manage');
  select a.id, a.thread_id, a.storage_path, a.file_name, a.mime_type, a.file_size
  into v_row
  from public.support_attachments a
  join public.support_threads t on t.id = a.thread_id
  where a.id = p_attachment_id
    and t.expires_at > now();
  if not found then
    raise exception 'SUPPORT_ATTACHMENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'id', v_row.id,
    'threadId', v_row.thread_id,
    'storagePath', v_row.storage_path,
    'fileName', v_row.file_name,
    'mimeType', v_row.mime_type,
    'fileSize', v_row.file_size
  );
end;
$$;

revoke all on function public.aani_admin_support_threads(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.aani_admin_support_threads(text, integer, integer)
  to authenticated;
revoke all on function public.aani_admin_support_thread(uuid)
  from public, anon, authenticated;
grant execute on function public.aani_admin_support_thread(uuid)
  to authenticated;
revoke all on function public.aani_admin_support_reply(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.aani_admin_support_reply(uuid, text, text)
  to authenticated;
revoke all on function public.aani_admin_support_set_status(uuid, text)
  from public, anon, authenticated;
grant execute on function public.aani_admin_support_set_status(uuid, text)
  to authenticated;
revoke all on function public.aani_admin_support_attachment(uuid)
  from public, anon, authenticated;
grant execute on function public.aani_admin_support_attachment(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 8) التنظيف الآمن: المنتهية ورسائلها ومرفقاتها + طابور حذف الملفات
-- ---------------------------------------------------------------------
create or replace function public.aani_support_cleanup_expired(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 100), 500));
  v_threads bigint := 0;
  v_messages bigint := 0;
  v_attachments bigint := 0;
  v_ids uuid[];
begin
  select array_agg(id) into v_ids
  from (
    select id from public.support_threads
    where expires_at <= now()
    order by expires_at asc
    limit v_limit
  ) expired;

  if v_ids is null then
    return jsonb_build_object('threads', 0, 'messages', 0, 'attachments', 0);
  end if;

  select count(*) into v_messages from public.support_messages where thread_id = any(v_ids);
  select count(*) into v_attachments from public.support_attachments where thread_id = any(v_ids);

  -- حذف الصفوف: trigger المرفقات يسجّل المسارات في outbox (لا يُفقد أي ملف).
  delete from public.support_threads where id = any(v_ids);
  get diagnostics v_threads = row_count;

  return jsonb_build_object(
    'threads', v_threads,
    'messages', v_messages,
    'attachments', v_attachments
  );
end;
$$;
revoke all on function public.aani_support_cleanup_expired(integer)
  from public, anon, authenticated;
grant execute on function public.aani_support_cleanup_expired(integer)
  to service_role;

-- حجز ذرّي لدفعة من طابور حذف مرفقات Support: FOR UPDATE SKIP LOCKED مع إيجار
-- (claim_token + claimed_at) يمنع عاملين من معالجة الصف نفسه، ويسترجع الصفوف
-- التي انتهى إيجارها بعد تعطل عامل. الدفعات محدودة وقابلة لإعادة التشغيل.
create or replace function public.aani_support_claim_deletion_outbox(
  p_batch integer default 50,
  p_lease_minutes integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch integer := greatest(1, least(coalesce(p_batch, 50), 200));
  v_lease integer := greatest(1, least(coalesce(p_lease_minutes, 30), 1440));
  v_rows jsonb := '[]'::jsonb;
begin
  with candidates as (
    select o.id
    from public.support_attachment_deletion_outbox o
    where o.processed_at is null
      and (
        o.claim_token is null
        or o.claimed_at is null
        or o.claimed_at < now() - make_interval(mins => v_lease)
      )
    order by o.created_at asc
    limit v_batch
    for update skip locked
  ), claimed as (
    update public.support_attachment_deletion_outbox o
    set claim_token = gen_random_uuid(),
        claimed_at = now()
    from candidates c
    where o.id = c.id
    returning o.id, o.storage_path, o.attempts, o.claim_token
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', claimed.id,
      'storagePath', claimed.storage_path,
      'attempts', claimed.attempts,
      'claimToken', claimed.claim_token
    ) order by claimed.id
  ), '[]'::jsonb)
  into v_rows
  from claimed;

  return v_rows;
end;
$$;
revoke all on function public.aani_support_claim_deletion_outbox(integer, integer)
  from public, anon, authenticated;
grant execute on function public.aani_support_claim_deletion_outbox(integer, integer)
  to service_role;

-- جدولة pg_cron إن توفرت (تنظيف الصفوف المنتهية؛ حذف الملفات عبر طابور
-- outbox ودورة الصيانة الدورية للخادم أو نقطة الخادم /api/support/purge-expired).
-- غياب pg_cron لا يفشل الترحيل.
do $cron$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    if not exists (select 1 from pg_extension where extname = 'pg_cron') then
      create extension if not exists pg_cron;
    end if;
    if exists (select 1 from cron.job where jobname = 'aani-support-expired-cleanup') then
      perform cron.unschedule('aani-support-expired-cleanup');
    end if;
    perform cron.schedule(
      'aani-support-expired-cleanup',
      '23 * * * *',
      'select public.aani_support_cleanup_expired(200);'
    );
  end if;
exception
  when others then
    null;
end $cron$;

-- ---------------------------------------------------------------------
-- 9) Realtime: قنوات خاصة فقط (support:<thread>:<secret> و support:admin)
-- ---------------------------------------------------------------------
create or replace function public.aani_support_channel_allowed(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parts text[];
  v_thread_id uuid;
  v_secret text;
begin
  if p_topic is null then
    return false;
  end if;
  if p_topic = 'support:admin' then
    if auth.uid() is null then
      return false;
    end if;
    return public.aani_admin_has_permission('admin.support_chats.manage');
  end if;
  v_parts := string_to_array(p_topic, ':');
  if coalesce(array_length(v_parts, 1), 0) <> 3 or v_parts[1] <> 'support' then
    return false;
  end if;
  begin
    v_thread_id := v_parts[2]::uuid;
  exception when others then
    return false;
  end;
  v_secret := v_parts[3];
  if v_secret is null or length(v_secret) < 32 then
    return false;
  end if;
  return exists (
    select 1 from public.support_threads t
    where t.id = v_thread_id
      and t.channel_secret = v_secret
      and t.expires_at > now()
      and t.closed_at is null
      and (
        (t.user_id is null and auth.uid() is null)
        or (t.user_id is not null and t.user_id = auth.uid())
      )
  );
end;
$$;
revoke all on function public.aani_support_channel_allowed(text)
  from public;
grant execute on function public.aani_support_channel_allowed(text)
  to anon, authenticated;

do $$
begin
  if to_regclass('realtime.messages') is null then
    return;
  end if;
  execute 'drop policy if exists aani_support_broadcast_read on realtime.messages';
  execute $policy$
    create policy aani_support_broadcast_read on realtime.messages
      for select to anon, authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and coalesce(realtime.messages.topic, '') like 'support:%'
        and public.aani_support_channel_allowed(realtime.messages.topic)
      )
  $policy$;
end $$;

-- ---------------------------------------------------------------------
-- 10) حاوية المرفقات الخاصة (تُنشأ فقط إن وُجد مخطط storage)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is null
     or to_regclass('storage.objects') is null then
    raise warning
      'مخطط storage غير موجود: لم تُنشأ حاوية support-attachments. يجب إنشاؤها يدوياً على Supabase (private + 5MB + الأنواع المسموحة).';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values (
    'support-attachments',
    'support-attachments',
    false,
    5242880,
    array[
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv'
    ]
  )
  on conflict (id) do update
    set public = false,
        file_size_limit = 5242880,
        allowed_mime_types = excluded.allowed_mime_types;

  -- الوصول من الخادم وحده (service_role)؛ لا سياسات لـanon/authenticated.
  execute 'drop policy if exists "aani support attachments owner read" on storage.objects';
  raise notice 'حاوية support-attachments خاصة: الوصول من خادم الدعم وحده بروابط موقّعة قصيرة.';
end $$;

notify pgrst, 'reload schema';

commit;
