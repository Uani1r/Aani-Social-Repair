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
  -- هوية المنفذ محفوظة نهائياً: NOT NULL بلا مفتاح أجنبي بـ ON DELETE SET NULL
  -- (كان التعارض يجمع NOT NULL مع SET NULL). تبقى الهوية حتى لو حُذف الحساب.
  actor_user_id uuid not null,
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

-- ضمان إزالة أي قيد FK قديم (إن طُبّق ترحيل سابق) يجمع SET NULL مع NOT NULL.
alter table public.aani_admin_audit_log
  drop constraint if exists aani_admin_audit_log_actor_user_id_fkey;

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
-- message_ref نصّي كما هو في المخطط (ليس UUID إلزامياً): قد يكون معرّف رسالة
-- أو مرجع بلاغ/طلب نصي. لا يُحوَّل إلى uuid إلا عبر _aani_admin_try_uuid بعد
-- تحقق صريح من الصيغة، فلا يرمي 22P02 ولا يُلغي سجل الرفض. الميزة تبقى
-- معطّلة: لا فتح محتوى ولا منحة مراجعة فعلية حتى اعتماد مصدر قانوني خادمي.
-- مُصدِر المنحة مطلوب دائماً (NOT NULL): لا منحة مراجعة بلا مسؤول مسجّل.
-- لذلك لا يجوز أن يكون مفتاحه الخارجي ON DELETE SET NULL: حذف حساب المسؤول
-- كان يُحاول كتابة NULL في عمود NOT NULL فيفشل الحذف (تعارض قيدين). صار
-- ON DELETE CASCADE: منحة صادرة عن حساب محذوف تُزال، بينما سجل المراجعة
-- aani_admin_message_review_log يبقى كاملاً: grant_id يصبح NULL (عمود يقبل
-- NULL أصلاً) وadmin_id فيه بلا مفتاح خارجي فيُحفظ معرّف المُصدِر للتدقيق.
create table if not exists public.aani_admin_message_review_grants (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users (id) on delete cascade,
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

-- إعادة بناء المفتاح أيضاً على قاعدة سبق أن طُبِّق عليها الترحيل بالقيد
-- المتناقض (NOT NULL + SET NULL)، فالتطبيق idempotent ويصحّح القيد.
alter table public.aani_admin_message_review_grants
  drop constraint if exists aani_admin_message_review_grants_admin_id_fkey;
alter table public.aani_admin_message_review_grants
  add constraint aani_admin_message_review_grants_admin_id_fkey
  foreign key (admin_id) references auth.users (id) on delete cascade;

create index if not exists aani_admin_msg_review_grants_conv_idx
  on public.aani_admin_message_review_grants (conversation_id, granted_at desc);

alter table public.aani_admin_message_review_grants enable row level security;
revoke all on table public.aani_admin_message_review_grants from public, anon, authenticated;

create table if not exists public.aani_admin_message_review_log (
  id uuid primary key default gen_random_uuid(),
  grant_id uuid references public.aani_admin_message_review_grants (id) on delete set null,
  admin_id uuid not null,
  -- لا يوجد معرّف محادثة فعلي في public.messages (زوج sender/recipient)؛
  -- العمود اختياري ولا يُخترع له بديل.
  conversation_id uuid,
  message_ref text,
  legal_ref text not null,
  access_result text not null check (access_result in ('granted', 'denied')),
  created_at timestamptz not null default now()
);

-- ضمان بقاء سجل الرفض: لا يجوز تعديل أو حذف سجلات المراجعة من أي عميل.
alter table public.aani_admin_message_review_log enable row level security;
revoke all on table public.aani_admin_message_review_log from public, anon, authenticated;

comment on table public.aani_admin_message_review_log is
  'Higher-sensitivity access log for message review. Records who/when/why/which messages — never message text.';

create index if not exists aani_admin_msg_review_log_created_idx
  on public.aani_admin_message_review_log (created_at desc);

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

-- تحويل آمن للنص إلى uuid: لا يُطبَّق ::uuid إلا بعد تحقّق صريح من الصيغة
-- القانونية (8-4-4-4-12 ست عشري). أي نص آخر يعيد NULL بدل خطأ 22P02،
-- فمرجع الرسالة يبقى نصياً ولا يُفترض أنه UUID، ولا يتراجع سجل الرفض.
create or replace function public._aani_admin_try_uuid(p_value text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_value text := lower(btrim(coalesce(p_value, '')));
begin
  if v_value !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return v_value::uuid;
end;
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
  -- الحساب المعطّل (فعّال وفق توقيت قاعدة البيانات) ممنوع من أي إجراء إداري.
  if public.aani_admin_is_suspended(auth.uid()) then
    raise exception 'account suspended' using errcode = '42501';
  end if;
end;
$$;

-- هل الحساب معطّل فعّالاً الآن؟ (دائم، أو مؤقت لم ينتهِ وفق now()).
create or replace function public.aani_admin_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.aani_admin_suspensions s
    where s.user_id = p_user_id
      and s.state = 'active'
      and (s.end_at is null or s.end_at > now())
  );
$$;

revoke all on function public._aani_admin_write_audit(text, text, uuid, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public._aani_admin_capability_of(uuid) from public, anon, authenticated;
revoke all on function public._aani_admin_require(text) from public, anon, authenticated;
revoke all on function public._aani_admin_try_uuid(text) from public, anon, authenticated;
revoke all on function public.aani_admin_is_suspended(uuid) from public, anon, authenticated;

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

  -- غير مفعّل: لا توجد سياسة احتفاظ/حذف معتمدة في المستودع، والحذف المباشر
  -- من auth.users مع cascade قد يحذف منشورات/محادثات/بيانات مالية دون ضابط.
  -- يُترك معطّلاً بوضوح بدلاً من تنفيذ حذف شامل غير مدروس.
  insert into public.aani_admin_audit_log
    (actor_user_id, action, target_type, target_id, reason, result, sensitive)
  values (auth.uid(), 'delete_user_blocked', 'user', p_user_id,
          'no approved retention/deletion policy', 'error', true);

  return jsonb_build_object(
    'ok', false,
    'error', 'الحذف النهائي غير مفعّل: لا توجد سياسة احتفاظ/حذف معتمدة.'
  );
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
  -- لا توصية دائمة: المدة إلزامية وموجبة (NULL/0/سالب → مرفوض).
  if p_duration_hours is null or p_duration_hours <= 0 then
    raise exception 'duration_hours is required and must be positive (no permanent recommendation)' using errcode = '22023';
  end if;

  v_until := now() + make_interval(hours => p_duration_hours);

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

  -- معطّل إلى حين وجود مصدر خادمي معتمد للبلاغات/الطلبات القانونية. لا تُنشأ
  -- أي منحة، ولا يُفتح أي محتوى. يُسجَّل رفض الوصول (دون نص الرسائل).
  insert into public.aani_admin_message_review_log
    (grant_id, admin_id, conversation_id, message_ref, legal_ref, access_result)
  values (null, auth.uid(), null, p_message_ref, coalesce(p_legal_ref, ''), 'denied');

  perform public._aani_admin_write_audit(
    'message_review_open_blocked', 'message',
    -- message_ref نصّي: التحويل إلى uuid يتم فقط بعد تحقق صريح من الصيغة،
    -- فأي نص حر يُسجَّل بـtarget_id = NULL بدل رمي 22P02 وإرجاع السجل.
    public._aani_admin_try_uuid(p_message_ref),
    coalesce(p_reason, ''), 'error', 'legal_ref', coalesce(p_legal_ref, ''), true);

  return jsonb_build_object(
    'ok', false,
    'error', 'مراجعة الرسائل معطّلة إلى حين وجود مصدر خادمي معتمد للبلاغات/الطلبات القانونية.'
  );
end;
$$;

-- جلب الرسالة المفوّضة: معطّل كلياً (لا محتوى) حتى وجود مصدر قانوني معتمد.
-- يسجّل محاولة الوصول المرفوضة دون نص الرسائل، ويعيد نتيجة رفض منظمة.
create or replace function public.aani_admin_message_review_fetch(
  p_grant_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_g public.aani_admin_message_review_grants;
begin
  perform public._aani_admin_require('admin.messages.review');

  select * into v_g from public.aani_admin_message_review_grants where id = p_grant_id;

  -- معطّل: لا يُعاد أي محتوى رسالة. يُسجَّل رفض الوصول (دون نص الرسالة).
  insert into public.aani_admin_message_review_log
    (grant_id, admin_id, conversation_id, message_ref, legal_ref, access_result)
  values (
    case when v_g.id is null then null else v_g.id end,
    auth.uid(), null,
    case when v_g.id is null then null else v_g.message_ref end,
    case when v_g.id is null then '' else v_g.legal_ref end,
    'denied');

  return jsonb_build_object(
    'ok', false, 'result', 'denied',
    'reason', 'مراجعة الرسائل معطّلة إلى حين وجود مصدر خادمي معتمد للبلاغات/الطلبات القانونية.'
  );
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

  -- التحقق من ملكية المنحة قبل أي تغيير. عند عدم الملكية: نتيجة رفض منظمة
  -- (لا استثناء) حتى يبقى سجل الرفض محفوظاً دون تراجع المعاملة.
  if v_g.admin_id <> auth.uid() then
    insert into public.aani_admin_message_review_log
      (grant_id, admin_id, conversation_id, message_ref, legal_ref, access_result)
    values (v_g.id, auth.uid(), null, v_g.message_ref, v_g.legal_ref, 'denied');
    return jsonb_build_object(
      'ok', false, 'result', 'denied',
      'reason', 'المنحة لا تملكها هذه الجلسة'
    );
  end if;

  update public.aani_admin_message_review_grants
    set revoked_at = now()
    where id = p_grant_id and revoked_at is null;

  perform public._aani_admin_write_audit(
    'message_review_close', 'message',
    -- نفس القاعدة: لا ::uuid مباشر على مرجع نصي قادم من منحة قديمة/حرة.
    public._aani_admin_try_uuid(v_g.message_ref),
    'review closed', 'ok', 'legal_ref', v_g.legal_ref, true);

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
begin
  perform public._aani_admin_require('admin.roles.delegate');

  -- معطّل: لا يوجد نموذج تفويض حقيقي متوافق مع مصفوفة الحسابات المعتمدة
  -- (الحساب الإداري يملك صلاحياته افتراضياً؛ لا دور رابع ولا توسيع بصف تفويض).
  -- لا يُعاد نجاح لعملية لا تغيّر الصلاحية الفعلية.
  insert into public.aani_admin_audit_log
    (actor_user_id, action, target_type, target_id, reason, result, ref_type, ref_id, sensitive)
  values (auth.uid(), 'grant_permission_blocked', 'user', p_user_id,
          'delegation disabled: no compatible delegation model', 'error', 'permission', p_permission, true);

  return jsonb_build_object(
    'ok', false,
    'error', 'التفويض غير مفعّل: لا يوجد نموذج تفويض متوافق مع مصفوفة الحسابات المعتمدة.'
  );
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

  -- معطّل: لا يوجد نموذج تفويض حقيقي؛ لا يُعاد نجاح لعملية لا تغيّر شيئاً.
  insert into public.aani_admin_audit_log
    (actor_user_id, action, target_type, target_id, reason, result, ref_type, ref_id, sensitive)
  values (auth.uid(), 'revoke_permission_blocked', 'user', p_user_id,
          'delegation disabled: no compatible delegation model', 'error', 'permission', p_permission, true);

  return jsonb_build_object(
    'ok', false,
    'error', 'التفويض غير مفعّل: لا يوجد نموذج تفويض متوافق مع مصفوفة الحسابات المعتمدة.'
  );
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
  v_admin_username text;
begin
  if v_uid is null then
    return jsonb_build_object('suspended', false, 'suspension', null, 'appeal', null);
  end if;

  -- التعطيل الفعّال: إما دائم (end_at null) أو مؤقت لم ينتهِ بعد وفق توقيت
  -- قاعدة البيانات (now()) — لا يُعتمد على ساعة جهاز المستخدم.
  select * into v_s
  from public.aani_admin_suspensions
  where user_id = v_uid
    and state = 'active'
    and (end_at is null or end_at > now())
  order by start_at desc
  limit 1;

  if not found then
    return jsonb_build_object('suspended', false, 'suspension', null, 'appeal', null);
  end if;

  -- هوية المسؤول تُعرض كاسم مستخدم فقط (لا بريد ولا بيانات شخصية).
  select p.username into v_admin_username
  from public.profiles p
  where p.id = v_s.admin_id;

  select * into v_a
  from public.aani_admin_appeals
  where suspension_id = v_s.id
  order by created_at desc
  limit 1;

  return jsonb_build_object(
    'suspended', true,
    'suspension', to_jsonb(v_s) || jsonb_build_object('admin_username', v_admin_username),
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
revoke all on function public.aani_admin_message_review_fetch(uuid) from public, anon;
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
grant execute on function public.aani_admin_message_review_fetch(uuid) to authenticated;
grant execute on function public.aani_admin_message_review_close(uuid) to authenticated;
grant execute on function public.aani_admin_grant_permission(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.aani_admin_revoke_permission(uuid, text, text) to authenticated;
grant execute on function public.aani_admin_read_audit(integer) to authenticated;
grant execute on function public.aani_admin_list_suspensions(integer) to authenticated;
grant execute on function public.aani_admin_list_appeals(integer) to authenticated;
grant execute on function public.aani_admin_list_recommendations(integer) to authenticated;
grant execute on function public.aani_admin_my_suspension() to authenticated;

commit;