-- =====================================================================
-- Aani Social — لوحة الإدارة: الجداول والإجراءات الخادمية الآمنة
-- الإصدار: 20271201000001
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271201000000_aani_admin_panel_rbac.sql (الدوال والجداول الأساسية).
--
-- كل دالة إجراء:
--   1) تتحقق من الجلسة (auth.uid())، 2) تستخرج النطاق/الصلاحية خادمياً،
--   3) تتحقق من نوع الإجراء والهدف والمدخلات، 4) تنفّذ ضمن حدود الصلاحية،
--   5) تسجّل التدقيق في نفس المعاملة، 6) تعيد نتيجة واضحة بلا تسريب.
-- لا تُدرج سجلات تدقيق من العميل، ولا يمكن تعديل/حذف السجلات من الواجهة.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1) سجل التدقيق الإداري الموحّد
-- ---------------------------------------------------------------------
create table if not exists public.aani_admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users (id) on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid,
  reason text not null default '',
  result text not null check (result in ('ok', 'error')),
  ref_type text,
  ref_id text,
  sensitive boolean not null default false,
  created_at timestamptz not null default now()
);

comment on table public.aani_admin_audit_log is
  'Unified admin audit log. Actor from auth.uid() only. Append-only; no client insert/update/delete.';

create index if not exists aani_admin_audit_log_created_idx
  on public.aani_admin_audit_log (created_at desc);
create index if not exists aani_admin_audit_log_actor_idx
  on public.aani_admin_audit_log (actor_user_id, created_at desc);

alter table public.aani_admin_audit_log enable row level security;
-- لا سياسة للعميل: الكتابة عبر الدوال فقط، والقراءة عبر aani_admin_read_audit.
revoke all on table public.aani_admin_audit_log from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) التعطيل القابل للطعن
-- ---------------------------------------------------------------------
create table if not exists public.aani_admin_suspensions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  state text not null default 'active' check (state in ('active', 'reinstated', 'revoked')),
  start_at timestamptz not null default now(),
  end_at timestamptz,
  reason text not null,
  admin_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists aani_admin_suspensions_user_idx
  on public.aani_admin_suspensions (user_id, state, start_at desc);

alter table public.aani_admin_suspensions enable row level security;
revoke all on table public.aani_admin_suspensions from public, anon, authenticated;

create table if not exists public.aani_admin_suspension_history (
  id uuid primary key default gen_random_uuid(),
  suspension_id uuid not null references public.aani_admin_suspensions (id) on delete cascade,
  user_id uuid not null,
  from_state text not null,
  to_state text not null,
  admin_id uuid references auth.users (id) on delete set null,
  reason text not null default '',
  created_at timestamptz not null default now()
);

alter table public.aani_admin_suspension_history enable row level security;
revoke all on table public.aani_admin_suspension_history from public, anon, authenticated;

create table if not exists public.aani_admin_appeals (
  id uuid primary key default gen_random_uuid(),
  suspension_id uuid not null references public.aani_admin_suspensions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'new' check (status in ('new', 'under_review', 'accepted', 'rejected')),
  reason text not null,
  notes text,
  attachments jsonb not null default '[]'::jsonb,
  reviewer_id uuid references auth.users (id) on delete set null,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists aani_admin_appeals_status_idx
  on public.aani_admin_appeals (status, created_at desc);

alter table public.aani_admin_appeals enable row level security;
revoke all on table public.aani_admin_appeals from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3) مراجعة الرسائل (حساسة — أقل نطاق، أقصر مدة، لا نص الرسائل في التدقيق)
-- ---------------------------------------------------------------------
create table if not exists public.aani_admin_message_review_grants (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users (id) on delete set null,
  conversation_id uuid,
  user_a uuid not null,
  user_b uuid not null,
  message_ref text,
  legal_ref text not null,
  reason text not null,
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create index if not exists aani_admin_msg_review_grants_conv_idx
  on public.aani_admin_message_review_grants (conversation_id, granted_at desc);

alter table public.aani_admin_message_review_grants enable row level security;
revoke all on table public.aani_admin_message_review_grants from public, anon, authenticated;

create table if not exists public.aani_admin_message_review_log (
  id uuid primary key default gen_random_uuid(),
  grant_id uuid references public.aani_admin_message_review_grants (id) on delete set null,
  admin_id uuid not null,
  conversation_id uuid not null,
  message_ref text,
  legal_ref text not null,
  access_result text not null check (access_result in ('granted', 'denied')),
  created_at timestamptz not null default now()
);

comment on table public.aani_admin_message_review_log is
  'Higher-sensitivity access log for message review. Records who/when/why/which messages — never message text.';

create index if not exists aani_admin_msg_review_log_created_idx
  on public.aani_admin_message_review_log (created_at desc);

alter table public.aani_admin_message_review_log enable row level security;
revoke all on table public.aani_admin_message_review_log from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4) توصية/ترويج المنشورات (إشارة ترتيب محددة المدة، لا زيادة مصطنعة)
-- ---------------------------------------------------------------------
create table if not exists public.aani_admin_post_recommendations (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null,
  admin_id uuid references auth.users (id) on delete set null,
  reason text not null default '',
  priority integer not null default 0 check (priority between 0 and 100),
  promoted_until timestamptz,
  state text not null default 'recommended' check (state in ('recommended', 'removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (post_id)
);

create index if not exists aani_admin_post_recommendations_state_idx
  on public.aani_admin_post_recommendations (state, promoted_until);

alter table public.aani_admin_post_recommendations enable row level security;
revoke all on table public.aani_admin_post_recommendations from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5) دوال مساعدة داخلية (تدقيق + قراءة نطاق الهدف + شرط الصلاحية)
-- ---------------------------------------------------------------------

-- كتابة تدقيق (داخل نفس معاملة الإجراء). الفاعل من auth.uid() حصراً.
create or replace function public._aani_admin_write_audit(
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_reason text,
  p_result text,
  p_ref_type text,
  p_ref_id text,
  p_sensitive boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'auth required' using errcode = '42501';
  end if;
  if p_result not in ('ok', 'error') then
    raise exception 'invalid audit result' using errcode = '22023';
  end if;
  insert into public.aani_admin_audit_log
    (actor_user_id, action, target_type, target_id, reason, result, ref_type, ref_id, sensitive)
  values
    (auth.uid(), p_action, p_target_type, p_target_id, coalesce(p_reason, ''), p_result, p_ref_type, p_ref_id, coalesce(p_sensitive, false));
end;
$$;

-- نطاق أي مستخدم (لمنع التفويض/التعطيل عبر النطاقات).
create or replace function public._aani_admin_capability_of(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.capability from public.aani_admin_accounts a where a.user_id = p_user_id limit 1;
$$;

-- يرفع استثناء إذا لم يملك auth.uid() الصلاحية (fail-closed).
create or replace function public._aani_admin_require(p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.aani_admin_has_permission(p_permission) then
    raise exception 'not authorized: %', p_permission using errcode = '42501';
  end if;
end;
$$;

revoke all on function public._aani_admin_write_audit(text, text, uuid, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public._aani_admin_capability_of(uuid) from public, anon, authenticated;
revoke all on function public._aani_admin_require(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 6) إجراءات الحسابات والتعطيل والطعون
-- ---------------------------------------------------------------------

-- تعطيل مؤقت/دائم (مع حماية الحسابات الأساسية والحذف الذاتي).
create or replace function public.aani_admin_suspend_user(
  p_user_id uuid,
  p_reason text,
  p_end_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public._aani_admin_require('admin.users.suspend');

  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'cannot suspend self' using errcode = '22023';
  end if;
  if public._aani_admin_is_protected(p_user_id) then
    raise exception 'target account is protected' using errcode = '42501';
  end if;
  if p_end_at is not null and p_end_at <= now() then
    raise exception 'end_at must be in the future' using errcode = '22023';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'reason required' using errcode = '22023';
  end if;

  insert into public.aani_admin_suspensions (user_id, state, end_at, reason, admin_id)
  values (p_user_id, 'active', p_end_at, p_reason, auth.uid())
  returning id into v_id;

  insert into public.aani_admin_suspension_history (suspension_id, user_id, from_state, to_state, admin_id, reason)
  values (v_id, p_user_id, 'none', 'active', auth.uid(), p_reason);

  perform public._aani_admin_write_audit('suspend_user', 'user', p_user_id, p_reason, 'ok', null, null, true);

  return jsonb_build_object('ok', true, 'suspension_id', v_id);
end;
$$;

-- إعادة تفعيل حساب.
create or replace function public.aani_admin_reinstate_user(
  p_suspension_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.aani_admin_suspensions;
begin
  perform public._aani_admin_require('admin.users.suspend');

  select * into v_s from public.aani_admin_suspensions where id = p_suspension_id for update;
  if not found then
    raise exception 'suspension not found' using errcode = 'P0002';
  end if;
  if v_s.state <> 'active' then
    raise exception 'suspension is not active' using errcode = '22023';
  end if;

  update public.aani_admin_suspensions
    set state = 'reinstated', updated_at = now()
    where id = p_suspension_id;

  insert into public.aani_admin_suspension_history (suspension_id, user_id, from_state, to_state, admin_id, reason)
  values (p_suspension_id, v_s.user_id, 'active', 'reinstated', auth.uid(), coalesce(p_reason, ''));

  perform public._aani_admin_write_audit('reinstate_user', 'user', v_s.user_id, coalesce(p_reason, ''), 'ok', 'suspension', p_suspension_id::text, true);

  return jsonb_build_object('ok', true, 'suspension_id', p_suspension_id);
end;
$$;

-- تقديم طعن من المستخدم المعطّل نفسه.
create or replace function public.aani_admin_submit_appeal(
  p_suspension_id uuid,
  p_reason text,
  p_notes text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.aani_admin_suspensions;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'auth required' using errcode = '42501';
  end if;

  select * into v_s from public.aani_admin_suspensions where id = p_suspension_id for update;
  if not found then
    raise exception 'suspension not found' using errcode = 'P0002';
  end if;
  if v_s.user_id <> auth.uid() then
    raise exception 'not your suspension' using errcode = '42501';
  end if;
  if v_s.state <> 'active' then
    raise exception 'suspension is not active' using errcode = '22023';
  end if;
  if exists (select 1 from public.aani_admin_appeals a where a.suspension_id = p_suspension_id and a.status in ('new', 'under_review')) then
    raise exception 'an appeal is already pending' using errcode = '22023';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'reason required' using errcode = '22023';
  end if;

  insert into public.aani_admin_appeals (suspension_id, user_id, status, reason, notes)
  values (p_suspension_id, auth.uid(), 'new', p_reason, p_notes)
  returning id into v_id;

  perform public._aani_admin_write_audit('submit_appeal', 'suspension', p_suspension_id, p_reason, 'ok', 'appeal', v_id::text, false);

  return jsonb_build_object('ok', true, 'appeal_id', v_id);
end;
$$;

-- مراجعة طعن (قبول يعيد التفعيل، رفض يبقي التعطيل).
create or replace function public.aani_admin_review_appeal(
  p_appeal_id uuid,
  p_decision text,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.aani_admin_appeals;
begin
  perform public._aani_admin_require('admin.users.suspend');

  if p_decision not in ('accepted', 'rejected', 'under_review') then
    raise exception 'invalid decision' using errcode = '22023';
  end if;

  select * into v_a from public.aani_admin_appeals where id = p_appeal_id for update;
  if not found then
    raise exception 'appeal not found' using errcode = 'P0002';
  end if;
  if v_a.status not in ('new', 'under_review') then
    raise exception 'appeal already resolved' using errcode = '22023';
  end if;

  update public.aani_admin_appeals
    set status = p_decision, reviewer_id = auth.uid(), review_note = p_note, updated_at = now()
    where id = p_appeal_id;

  if p_decision = 'accepted' then
    update public.aani_admin_suspensions
      set state = 'reinstated', updated_at = now()
      where id = v_a.suspension_id and state = 'active';
    insert into public.aani_admin_suspension_history (suspension_id, user_id, from_state, to_state, admin_id, reason)
    values (v_a.suspension_id, v_a.user_id, 'active', 'reinstated', auth.uid(), 'appeal accepted');
  end if;

  perform public._aani_admin_write_audit('review_appeal', 'appeal', p_appeal_id, coalesce(p_note, p_decision), 'ok', 'suspension', v_a.suspension_id::text, true);

  return jsonb_build_object('ok', true, 'appeal_id', p_appeal_id, 'decision', p_decision);
end;
$$;

-- حذف نهائي آمن مع تأكيد صريح وحماية الحسابات الأساسية.
create or replace function public.aani_admin_delete_user(
  p_user_id uuid,
  p_confirm text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._aani_admin_require('admin.users.delete');

  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'cannot delete self' using errcode = '22023';
  end if;
  if public._aani_admin_is_protected(p_user_id) then
    raise exception 'protected account cannot be deleted' using errcode = '42501';
  end if;
  if p_confirm is distinct from 'DELETE' then
    raise exception 'explicit confirmation required' using errcode = '22023';
  end if;

  -- يُسجَّل التدقيق قبل الحذف (الممثل ما زال موجوداً) ثم يُحذف الحساب.
  perform public._aani_admin_write_audit('delete_user', 'user', p_user_id, 'explicit admin deletion', 'ok', null, null, true);

  delete from auth.users where id = p_user_id;

  return jsonb_build_object('ok', true, 'deleted', true);
end;
$$;

-- ---------------------------------------------------------------------
-- 7) التوصية/الترويج
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_recommend_post(
  p_post_id uuid,
  p_reason text,
  p_priority integer,
  p_duration_hours integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_until timestamptz;
begin
  perform public._aani_admin_require('admin.posts.recommend');

  if p_priority is null or p_priority < 0 or p_priority > 100 then
    raise exception 'priority must be 0..100' using errcode = '22023';
  end if;
  if p_duration_hours is not null and p_duration_hours <= 0 then
    raise exception 'duration must be positive' using errcode = '22023';
  end if;

  v_until := case when p_duration_hours is null then null else now() + make_interval(hours => p_duration_hours) end;

  insert into public.aani_admin_post_recommendations (post_id, admin_id, reason, priority, promoted_until, state)
  values (p_post_id, auth.uid(), coalesce(p_reason, ''), p_priority, v_until, 'recommended')
  on conflict (post_id) do update
    set admin_id = excluded.admin_id,
        reason = excluded.reason,
        priority = excluded.priority,
        promoted_until = excluded.promoted_until,
        state = 'recommended',
        updated_at = now();

  perform public._aani_admin_write_audit('recommend_post', 'post', p_post_id, coalesce(p_reason, ''), 'ok', null, null, false);

  return jsonb_build_object('ok', true, 'post_id', p_post_id, 'promoted_until', v_until);
end;
$$;

create or replace function public.aani_admin_unrecommend_post(
  p_post_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._aani_admin_require('admin.posts.recommend');

  update public.aani_admin_post_recommendations
    set state = 'removed', updated_at = now()
    where post_id = p_post_id;

  perform public._aani_admin_write_audit('unrecommend_post', 'post', p_post_id, coalesce(p_reason, ''), 'ok', null, null, false);

  return jsonb_build_object('ok', true, 'post_id', p_post_id);
end;
$$;

-- ---------------------------------------------------------------------
-- 8) مراجعة الرسائل (حساسة)
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_message_review_open(
  p_user_a uuid,
  p_user_b uuid,
  p_message_ref text,
  p_legal_ref text,
  p_reason text,
  p_duration_hours integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_exp timestamptz;
begin
  perform public._aani_admin_require('admin.messages.review');

  if p_user_a is null or p_user_b is null or p_user_a = p_user_b then
    raise exception 'two distinct participants required' using errcode = '22023';
  end if;
  if coalesce(trim(p_legal_ref), '') = '' then
    raise exception 'legal/report reference required' using errcode = '22023';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'reason required' using errcode = '22023';
  end if;
  if p_duration_hours is null or p_duration_hours <= 0 or p_duration_hours > 72 then
    raise exception 'duration must be 1..72 hours' using errcode = '22023';
  end if;

  v_exp := now() + make_interval(hours => p_duration_hours);

  insert into public.aani_admin_message_review_grants
    (admin_id, conversation_id, user_a, user_b, message_ref, legal_ref, reason, expires_at)
  values (auth.uid(), null, p_user_a, p_user_b, p_message_ref, p_legal_ref, p_reason, v_exp)
  returning id into v_id;

  -- يُسجَّل الوصول (المحتوى لا يُسجَّل) كنتيجة granted.
  insert into public.aani_admin_message_review_log
    (grant_id, admin_id, conversation_id, message_ref, legal_ref, access_result)
  values (v_id, auth.uid(), null, p_message_ref, p_legal_ref, 'granted');

  perform public._aani_admin_write_audit('message_review_open', 'conversation', null, p_reason, 'ok', 'legal_ref', p_legal_ref, true);

  return jsonb_build_object('ok', true, 'grant_id', v_id, 'expires_at', v_exp, 'user_a', p_user_a, 'user_b', p_user_b);
end;
$$;

-- جلب محتوى الرسائل داخل منحة نشطة فقط (نطاق Conversation = (user_a,user_b)).
-- يسجّل كل وصول، ولا يسجّل نص الرسائل في أي سجل.
create or replace function public.aani_admin_message_review_fetch(
  p_grant_id uuid,
  p_limit integer
)
returns table (
  id uuid,
  sender_id uuid,
  recipient_id uuid,
  content text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_g public.aani_admin_message_review_grants;
begin
  perform public._aani_admin_require('admin.messages.review');

  select * into v_g from public.aani_admin_message_review_grants where id = p_grant_id;
  if not found then
    raise exception 'grant not found' using errcode = 'P0002';
  end if;
  -- المنحة نشطة فقط (غير ملغاة، غير منتهية، وتملكها هذه الجلسة).
  if v_g.admin_id <> auth.uid() or v_g.revoked_at is not null or v_g.expires_at <= now() then
    insert into public.aani_admin_message_review_log
      (grant_id, admin_id, conversation_id, message_ref, legal_ref, access_result)
    values (v_g.id, auth.uid(), null, v_g.message_ref, v_g.legal_ref, 'denied');
    raise exception 'grant not active' using errcode = '42501';
  end if;

  -- تسجيل محاولة وصول ناجحة (دون نص الرسائل).
  insert into public.aani_admin_message_review_log
    (grant_id, admin_id, conversation_id, message_ref, legal_ref, access_result)
  values (v_g.id, auth.uid(), null, v_g.message_ref, v_g.legal_ref, 'granted');

  return query
    select m.id, m.sender_id, m.recipient_id, m.content, m.created_at
    from public.messages m
    where (m.sender_id = v_g.user_a and m.recipient_id = v_g.user_b)
       or (m.sender_id = v_g.user_b and m.recipient_id = v_g.user_a)
    order by m.created_at asc
    limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

create or replace function public.aani_admin_message_review_close(
  p_grant_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_g public.aani_admin_message_review_grants;
begin
  perform public._aani_admin_require('admin.messages.review');

  select * into v_g from public.aani_admin_message_review_grants where id = p_grant_id for update;
  if not found then
    raise exception 'grant not found' using errcode = 'P0002';
  end if;

  update public.aani_admin_message_review_grants
    set revoked_at = now()
    where id = p_grant_id and revoked_at is null;

  perform public._aani_admin_write_audit('message_review_close', 'conversation', v_g.conversation_id, 'review closed', 'ok', 'legal_ref', v_g.legal_ref, true);

  return jsonb_build_object('ok', true, 'grant_id', p_grant_id);
end;
$$;

-- ---------------------------------------------------------------------
-- 9) تفويض الصلاحيات (مضبوط)
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_grant_permission(
  p_user_id uuid,
  p_permission text,
  p_reason text,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target_cap text;
begin
  perform public._aani_admin_require('admin.roles.delegate');

  if p_user_id = auth.uid() then
    raise exception 'cannot grant to self' using errcode = '22023';
  end if;

  v_target_cap := public._aani_admin_capability_of(p_user_id);
  if v_target_cap is distinct from 'admin' then
    raise exception 'can only delegate to admin accounts' using errcode = '42501';
  end if;

  -- لا تفويض للمالية ولا لإدارة الأدوار؛ فقط صلاحيات admin القابلة للتفويض.
  if p_permission not in (
    'admin.users.manage', 'admin.users.suspend', 'admin.users.delete',
    'admin.content.moderate', 'admin.posts.recommend', 'admin.reports.review',
    'admin.messages.review', 'admin.system.diagnostics', 'admin.audit.read'
  ) then
    raise exception 'permission not delegable' using errcode = '42501';
  end if;

  -- المفوّض لا يمنح ما لا يملكه.
  if not public.aani_admin_has_permission(p_permission) then
    raise exception 'delegator lacks this permission' using errcode = '42501';
  end if;

  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'expires_at must be in the future' using errcode = '22023';
  end if;

  insert into public.aani_admin_permissions (user_id, permission, granted_by, reason, expires_at, revoked_at)
  values (p_user_id, p_permission, auth.uid(), coalesce(p_reason, ''), p_expires_at, null)
  on conflict (user_id, permission) do update
    set granted_by = excluded.granted_by,
        reason = excluded.reason,
        expires_at = excluded.expires_at,
        revoked_at = null,
        granted_at = now();

  perform public._aani_admin_write_audit('grant_permission', 'user', p_user_id, coalesce(p_reason, ''), 'ok', 'permission', p_permission, true);

  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'permission', p_permission);
end;
$$;

create or replace function public.aani_admin_revoke_permission(
  p_user_id uuid,
  p_permission text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._aani_admin_require('admin.roles.delegate');

  update public.aani_admin_permissions
    set revoked_at = now()
    where user_id = p_user_id and permission = p_permission and revoked_at is null;

  perform public._aani_admin_write_audit('revoke_permission', 'user', p_user_id, coalesce(p_reason, ''), 'ok', 'permission', p_permission, true);

  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'permission', p_permission);
end;
$$;

-- ---------------------------------------------------------------------
-- 10) القراءة (التدقيق والقوائم) — عبر RPC فقط، لا سياسة عميل مباشرة
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_read_audit(p_limit integer)
returns setof public.aani_admin_audit_log
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public._aani_admin_require('admin.audit.read');
  return query
    select * from public.aani_admin_audit_log
    order by created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

create or replace function public.aani_admin_list_suspensions(p_limit integer)
returns setof public.aani_admin_suspensions
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public._aani_admin_require('admin.users.suspend');
  return query
    select * from public.aani_admin_suspensions
    order by start_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

create or replace function public.aani_admin_list_appeals(p_limit integer)
returns setof public.aani_admin_appeals
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public._aani_admin_require('admin.users.suspend');
  return query
    select * from public.aani_admin_appeals
    order by created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

create or replace function public.aani_admin_list_recommendations(p_limit integer)
returns setof public.aani_admin_post_recommendations
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public._aani_admin_require('admin.posts.recommend');
  return query
    select * from public.aani_admin_post_recommendations
    order by created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

-- ---------------------------------------------------------------------
-- 11) قراءة الذات: حالة تعطيل المستخدم الحالي + طعنه (لشاشة المستخدم المعطّل)
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_my_suspension()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_s public.aani_admin_suspensions;
  v_a public.aani_admin_appeals;
begin
  if v_uid is null then
    return jsonb_build_object('suspended', false, 'suspension', null, 'appeal', null);
  end if;

  select * into v_s
  from public.aani_admin_suspensions
  where user_id = v_uid and state = 'active'
  order by start_at desc
  limit 1;

  if not found then
    return jsonb_build_object('suspended', false, 'suspension', null, 'appeal', null);
  end if;

  select * into v_a
  from public.aani_admin_appeals
  where suspension_id = v_s.id
  order by created_at desc
  limit 1;

  return jsonb_build_object(
    'suspended', true,
    'suspension', to_jsonb(v_s),
    'appeal', case when v_a.id is null then null else to_jsonb(v_a) end
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 12) منح التنفيذ (authenticated فقط)
-- ---------------------------------------------------------------------
revoke all on function public.aani_admin_suspend_user(uuid, text, timestamptz) from public, anon;
revoke all on function public.aani_admin_reinstate_user(uuid, text) from public, anon;
revoke all on function public.aani_admin_submit_appeal(uuid, text, text) from public, anon;
revoke all on function public.aani_admin_review_appeal(uuid, text, text) from public, anon;
revoke all on function public.aani_admin_delete_user(uuid, text) from public, anon;
revoke all on function public.aani_admin_recommend_post(uuid, text, integer, integer) from public, anon;
revoke all on function public.aani_admin_unrecommend_post(uuid, text) from public, anon;
revoke all on function public.aani_admin_message_review_open(uuid, uuid, text, text, text, integer) from public, anon;
revoke all on function public.aani_admin_message_review_fetch(uuid, integer) from public, anon;
revoke all on function public.aani_admin_message_review_close(uuid) from public, anon;
revoke all on function public.aani_admin_grant_permission(uuid, text, text, timestamptz) from public, anon;
revoke all on function public.aani_admin_revoke_permission(uuid, text, text) from public, anon;
revoke all on function public.aani_admin_read_audit(integer) from public, anon;
revoke all on function public.aani_admin_list_suspensions(integer) from public, anon;
revoke all on function public.aani_admin_list_appeals(integer) from public, anon;
revoke all on function public.aani_admin_list_recommendations(integer) from public, anon;
revoke all on function public.aani_admin_my_suspension() from public, anon;

grant execute on function public.aani_admin_suspend_user(uuid, text, timestamptz) to authenticated;
grant execute on function public.aani_admin_reinstate_user(uuid, text) to authenticated;
grant execute on function public.aani_admin_submit_appeal(uuid, text, text) to authenticated;
grant execute on function public.aani_admin_review_appeal(uuid, text, text) to authenticated;
grant execute on function public.aani_admin_delete_user(uuid, text) to authenticated;
grant execute on function public.aani_admin_recommend_post(uuid, text, integer, integer) to authenticated;
grant execute on function public.aani_admin_unrecommend_post(uuid, text) to authenticated;
grant execute on function public.aani_admin_message_review_open(uuid, uuid, text, text, text, integer) to authenticated;
grant execute on function public.aani_admin_message_review_fetch(uuid, integer) to authenticated;
grant execute on function public.aani_admin_message_review_close(uuid) to authenticated;
grant execute on function public.aani_admin_grant_permission(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.aani_admin_revoke_permission(uuid, text, text) to authenticated;
grant execute on function public.aani_admin_read_audit(integer) to authenticated;
grant execute on function public.aani_admin_list_suspensions(integer) to authenticated;
grant execute on function public.aani_admin_list_appeals(integer) to authenticated;
grant execute on function public.aani_admin_list_recommendations(integer) to authenticated;
grant execute on function public.aani_admin_my_suspension() to authenticated;

commit;