-- =====================================================================
-- 20271227000000 — مراجعة الرسائل بنطاق البلاغ (Report-Scoped Moderation)
--
-- القاعدة غير القابلة للتجاوز: لا فتح لأي محادثة خاصة إلا من بلاغ رسالة
-- حقيقي في public.message_reports. لا قائمة محادثات، ولا بحث بأسماء يفتح
-- رسائل، ولا فتح من طعن وحده. فتح المحادثة عبر المسار القديم
-- (aani_admin_message_review_open بنطاق مستخدمين) يبقى مرفوضاً كما هو ولا
-- يُنشئ منحة ولا يعيد محتوى: لا نظام مواز.
--
-- يُوسَّع ما هو موجود (لا جدول تدقيق ثانٍ):
--   1. aani_admin_message_review_log: أعمدة البلاغ والرسالة والطرفين والسبب
--      ووقت الوصول، مع حماية السجل من التعديل والحذف.
--   2. aani_admin_message_review_grants: report_id وmessage_id.
--   3. aani_admin_message_review_queue: تقرأ public.message_reports حصراً.
--   4. aani_admin_message_report_open(report_id, reason, hours): التحقق كله
--      من قاعدة البيانات، ثم تسجيل الوصول قبل إعادة أي محتوى.
--   5. aani_admin_message_review_fetch(grant_id): سياق محدود (25 رسالة).
--   6. aani_admin_message_report_purge(): حذف نسخة message_content بعد
--      ساعة كاملة من الحسم فقط (لا يحذف البلاغ ولا التدقيق ولا الرسالة
--      الأصلية)، ويُجدول عبر pg_cron كل 10 دقائق عند توفره (وظيفة واحدة).
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.message_reports') is null
     or to_regclass('public.messages') is null
     or to_regclass('public.profiles') is null then
    raise exception 'apply 20261025000000 and 20261205000000 before 20271227000000';
  end if;
  if to_regclass('public.aani_admin_message_review_grants') is null
     or to_regclass('public.aani_admin_message_review_log') is null then
    raise exception 'apply 20271201000001 (admin actions) before 20271227000000';
  end if;
  if to_regprocedure('public._aani_admin_require(text)') is null
     or to_regprocedure('public.aani_admin_has_permission(text)') is null
     or to_regprocedure('public.aani_admin_is_suspended(uuid)') is null
     or to_regprocedure('public._aani_admin_write_audit(text, text, uuid, text, text, text, text, boolean)') is null then
    raise exception 'apply 20271201000000 and 20271201000001 before 20271227000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) توسيع سجل المراجعة القائم (لا جدول موازٍ)
--    الأعمدة الجديدة تُضاف بـif not exists، والسجلات القديمة تبقى كما هي.
-- ---------------------------------------------------------------------
alter table public.aani_admin_message_review_log
  add column if not exists report_id uuid references public.message_reports (id) on delete set null,
  add column if not exists message_id uuid,
  add column if not exists user_a uuid,
  add column if not exists user_b uuid,
  add column if not exists reason text not null default '',
  add column if not exists accessed_at timestamptz not null default now();

create index if not exists aani_admin_msg_review_log_report_idx
  on public.aani_admin_message_review_log (report_id, accessed_at desc);

comment on column public.aani_admin_message_review_log.report_id is
  'بلاغ الرسالة الذي فُتح بسببه. لا نص رسائل في السجل.';
comment on column public.aani_admin_message_review_log.message_id is
  'الرسالة المرجعية للبلاغ فقط (مرجع، لا نص).';
comment on column public.aani_admin_message_review_log.reason is
  'سبب المراجعة الذي كتبه المسؤول (نص السبب فقط، لا نص الرسالة).';

-- السجل للإضافة فقط: لا تعديل ولا حذف من أي عميل. يُسمح فقط بأثر حذف
-- البلاغ/المنحة (SET NULL) الذي لا يغيّر أي قيمة أخرى (فيبقى السجل قائماً).
create or replace function public._aani_admin_message_review_log_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and new.id = old.id
     and new.admin_id = old.admin_id
     and new.access_result = old.access_result
     and new.legal_ref = old.legal_ref
     and new.message_ref is not distinct from old.message_ref
     and new.reason is not distinct from old.reason
     and new.user_a is not distinct from old.user_a
     and new.user_b is not distinct from old.user_b
     and new.message_id is not distinct from old.message_id
     and new.created_at = old.created_at
     and (new.report_id is not distinct from old.report_id
          or (old.report_id is not null and new.report_id is null))
     and (new.grant_id is not distinct from old.grant_id
          or (old.grant_id is not null and new.grant_id is null)) then
    return new;
  end if;
  raise exception 'message review log is append-only' using errcode = '42501';
end;
$$;

drop trigger if exists aani_admin_message_review_log_append_only
  on public.aani_admin_message_review_log;
create trigger aani_admin_message_review_log_append_only
  before update or delete on public.aani_admin_message_review_log
  for each row execute function public._aani_admin_message_review_log_immutable();

-- ---------------------------------------------------------------------
-- 2) توسيع منح المراجعة: بلاغ الرسالة ورسالتها المرجعية
-- ---------------------------------------------------------------------
alter table public.aani_admin_message_review_grants
  add column if not exists report_id uuid references public.message_reports (id) on delete set null,
  add column if not exists message_id uuid;

create index if not exists aani_admin_msg_review_grants_report_idx
  on public.aani_admin_message_review_grants (report_id);

comment on column public.aani_admin_message_review_grants.report_id is
  'منحة المراجعة مرتبطة ببلاغ رسالة حقيقي. لا منحة بلا بلاغ.';

-- ---------------------------------------------------------------------
-- 3) القائمة: بلاغات الرسائل فقط (لا public.reports، ولا محتوى رسائل)
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_message_review_queue(
  p_search text,
  p_limit integer,
  p_offset integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_like text := case
    when nullif(btrim(coalesce(p_search, '')), '') is null then null
    else '%' || btrim(p_search) || '%'
  end;
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.messages.review');

  -- قاعدة بلا جدول بلاغات رسائل: لا قائمة، ولا بحث، ولا فتح (منع آمن).
  if to_regclass('public.message_reports') is null then
    return jsonb_build_object('enabled', false, 'total', 0, 'limit', v_limit, 'offset', v_offset, 'rows', '[]'::jsonb);
  end if;

  select count(*) into v_total
  from public.message_reports r
  join public.profiles reporter on reporter.id = r.reporter_id
  join public.profiles reported on reported.id = r.reported_user_id
  where r.status in ('pending', 'reviewing')
    and (v_like is null
      or coalesce(reporter.username, '') ilike v_like
      or coalesce(reporter.full_name, '') ilike v_like
      or coalesce(reported.username, '') ilike v_like
      or coalesce(reported.full_name, '') ilike v_like);

  select coalesce(jsonb_agg(row_to_json(page)::jsonb order by page.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      r.id,
      r.id as report_id,
      r.message_id,
      r.category,
      r.details,
      r.status,
      r.created_at,
      jsonb_build_object(
        'id', reporter.id,
        'username', reporter.username,
        'full_name', reporter.full_name,
        'avatar_url', reporter.avatar_url
      ) as reporter,
      jsonb_build_object(
        'id', reported.id,
        'username', reported.username,
        'full_name', reported.full_name,
        'avatar_url', reported.avatar_url
      ) as reported
    from public.message_reports r
    join public.profiles reporter on reporter.id = r.reporter_id
    join public.profiles reported on reported.id = r.reported_user_id
    where r.status in ('pending', 'reviewing')
      and (v_like is null
        or coalesce(reporter.username, '') ilike v_like
        or coalesce(reporter.full_name, '') ilike v_like
        or coalesce(reported.username, '') ilike v_like
        or coalesce(reported.full_name, '') ilike v_like)
    order by r.created_at desc
    limit v_limit offset v_offset
  ) as page;

  return jsonb_build_object(
    'enabled', true,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 4) فتح مراجعة البلاغ: التحقق كله من قاعدة البيانات، ثم تسجيل ثم محتوى
-- ---------------------------------------------------------------------
create or replace function public._aani_admin_message_report_deny(
  p_report_id uuid,
  p_message_id uuid,
  p_user_a uuid,
  p_user_b uuid,
  p_reason text,
  p_out_reason text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- يُسجَّل الرفض أولاً في معاملة مستقلة عن أي استثناء لاحق: الاستدعاء
  -- نفسه لا يرمي بعد الآن، فيبقى السجل محفوظاً (لا rollback يمحو الرفض).
  insert into public.aani_admin_message_review_log
    (grant_id, admin_id, conversation_id, message_ref, legal_ref,
     access_result, report_id, message_id, user_a, user_b, reason, accessed_at)
  values (
    null,
    auth.uid(),
    null,
    case when p_message_id is null then null else p_message_id::text end,
    case when p_report_id is null then '' else 'message_report:' || p_report_id::text end,
    'denied',
    p_report_id,
    p_message_id,
    p_user_a,
    p_user_b,
    left(coalesce(p_reason, ''), 500),
    now()
  );

  return jsonb_build_object(
    'ok', false,
    'result', 'denied',
    'report_id', p_report_id,
    'message_id', p_message_id,
    'reason', p_out_reason
  );
end;
$$;

-- سياق محدود: 12 سابقة + الرسالة المبلّغ عنها + 12 لاحقة كحد أقصى (25).
-- الطرفان نفسهما والمحادثة نفسها (زوج المرسل/المستلم) وبالترتيب الزمني.
create or replace function public._aani_admin_message_report_context(
  p_message_id uuid,
  p_user_a uuid,
  p_user_b uuid
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with reference as (
    select m.id, m.created_at
    from public.messages m
    where m.id = p_message_id
      and ((m.sender_id = p_user_a and m.recipient_id = p_user_b)
        or (m.sender_id = p_user_b and m.recipient_id = p_user_a))
  ),
  before as (
    select m.id, m.sender_id, m.recipient_id, m.content, m.created_at
    from public.messages m, reference ref
    where ((m.sender_id = p_user_a and m.recipient_id = p_user_b)
        or (m.sender_id = p_user_b and m.recipient_id = p_user_a))
      and (m.created_at, m.id) < (ref.created_at, ref.id)
    order by m.created_at desc, m.id desc
    limit 12
  ),
  after as (
    select m.id, m.sender_id, m.recipient_id, m.content, m.created_at
    from public.messages m, reference ref
    where ((m.sender_id = p_user_a and m.recipient_id = p_user_b)
        or (m.sender_id = p_user_b and m.recipient_id = p_user_a))
      and (m.created_at, m.id) > (ref.created_at, ref.id)
    order by m.created_at asc, m.id asc
    limit 12
  ),
  reference_row as (
    select m.id, m.sender_id, m.recipient_id, m.content, m.created_at
    from public.messages m, reference ref
    where m.id = ref.id
  ),
  bounded as (
    select * from before
    union all
    select * from reference_row
    union all
    select * from after
  )
  select jsonb_build_object(
    'message_id', p_message_id,
    'user_a', p_user_a,
    'user_b', p_user_b,
    'count', count(*),
    'messages', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', b.id,
          'sender_id', b.sender_id,
          'recipient_id', b.recipient_id,
          'content', b.content,
          'created_at', b.created_at,
          'reported', b.id = p_message_id
        ) order by b.created_at, b.id
      ),
      '[]'::jsonb
    )
  )
  from bounded b;
$$;

create or replace function public.aani_admin_message_report_open(
  p_report_id uuid,
  p_reason text,
  p_duration_hours integer default 2
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_report public.message_reports;
  v_message public.messages;
  v_context jsonb;
  v_grant uuid;
  v_expires timestamptz;
begin
  if v_uid is null then
    raise exception 'auth required' using errcode = '42501';
  end if;
  if v_reason = '' or char_length(v_reason) > 500 then
    raise exception 'a review reason is required (max 500 chars)' using errcode = '22023';
  end if;
  if p_duration_hours is null or p_duration_hours < 1 or p_duration_hours > 24 then
    raise exception 'review duration must be 1..24 hours' using errcode = '22023';
  end if;
  if p_report_id is null then
    return public._aani_admin_message_report_deny(
      null, null, null, null, v_reason, 'بلاغ الرسالة مطلوب: لا فتح بلا بلاغ.');
  end if;

  -- الصلاحية والتعطيل يُسجَّلان كرفض منظّم (لا استثناء يمحو السجل).
  if not public.aani_admin_has_permission('admin.messages.review')
     or public.aani_admin_is_suspended(v_uid) then
    return public._aani_admin_message_report_deny(
      p_report_id, null, null, null, v_reason,
      'غير مصرّح بمراجعة الرسائل: لا صلاحية فتح ولا محتوى.');
  end if;

  select * into v_report from public.message_reports where id = p_report_id;
  if not found then
    return public._aani_admin_message_report_deny(
      null, null, null, null, v_reason,
      'بلاغ الرسالة غير موجود: لا يُفتح أي محتوى.');
  end if;

  if v_report.status not in ('pending', 'reviewing') then
    return public._aani_admin_message_report_deny(
      p_report_id, v_report.message_id, v_report.reporter_id, v_report.reported_user_id,
      v_reason, 'البلاغ محسوم أو غير مؤهل للمراجعة.');
  end if;

  select * into v_message from public.messages where id = v_report.message_id;
  if not found then
    return public._aani_admin_message_report_deny(
      p_report_id, v_report.message_id, v_report.reporter_id, v_report.reported_user_id,
      v_reason, 'الرسالة المرجعية غير موجودة: لا يُفتح أي محتوى.');
  end if;

  -- الطرفان في الرسالة هما نفس طرفَي البلاغ المسجّلين في قاعدة البيانات.
  if v_report.reporter_id = v_report.reported_user_id
     or v_message.sender_id is distinct from v_report.reported_user_id
     or v_message.recipient_id is distinct from v_report.reporter_id then
    return public._aani_admin_message_report_deny(
      p_report_id, v_report.message_id, v_report.reporter_id, v_report.reported_user_id,
      v_reason, 'الرسالة لا تطابق طرفَي البلاغ: لا يُفتح أي محتوى.');
  end if;

  v_expires := now() + make_interval(hours => p_duration_hours);

  insert into public.aani_admin_message_review_grants
    (admin_id, conversation_id, user_a, user_b, message_ref, legal_ref, reason,
     expires_at, report_id, message_id)
  values (
    v_uid, null, v_report.reporter_id, v_report.reported_user_id,
    v_report.message_id::text, 'message_report:' || p_report_id::text, v_reason,
    v_expires, p_report_id, v_report.message_id)
  returning id into v_grant;

  -- تسجيل الوصول قبل إعادة أي محتوى (نفس المعاملة): النتيجة granted.
  insert into public.aani_admin_message_review_log
    (grant_id, admin_id, conversation_id, message_ref, legal_ref,
     access_result, report_id, message_id, user_a, user_b, reason, accessed_at)
  values (
    v_grant, v_uid, null, v_report.message_id::text,
    'message_report:' || p_report_id::text, 'granted',
    p_report_id, v_report.message_id, v_report.reporter_id, v_report.reported_user_id,
    v_reason, now());

  perform public._aani_admin_write_audit(
    'message_review_open', 'message', v_report.message_id,
    v_reason, 'ok', 'report', p_report_id::text, true);

  select public._aani_admin_message_report_context(
    v_report.message_id, v_report.reporter_id, v_report.reported_user_id)
    into v_context;

  return jsonb_build_object(
    'ok', true,
    'result', 'granted',
    'grant_id', v_grant,
    'expires_at', v_expires,
    'report_id', p_report_id,
    'message_id', v_report.message_id,
    'reporter_id', v_report.reporter_id,
    'reported_user_id', v_report.reported_user_id,
    'reason', v_reason,
    'context', v_context
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 5) الجلب: منحة صالحة يملكها المسؤول نفسه فقط، وسياق 25 رسالة كحد أقصى
-- ---------------------------------------------------------------------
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
  v_message public.messages;
  v_report public.message_reports;
  v_context jsonb;
begin
  perform public._aani_admin_require('admin.messages.review');

  select * into v_g
  from public.aani_admin_message_review_grants
  where id = p_grant_id
  for update;

  if not found then
    return public._aani_admin_message_report_deny(
      null, null, null, null, '', 'منحة المراجعة غير موجودة.');
  end if;
  if v_g.admin_id <> auth.uid() then
    return public._aani_admin_message_report_deny(
      v_g.report_id, v_g.message_id, v_g.user_a, v_g.user_b,
      v_g.reason, 'المنحة لا تملكها هذه الجلسة.');
  end if;
  if v_g.revoked_at is not null or v_g.expires_at <= now() then
    return public._aani_admin_message_report_deny(
      v_g.report_id, v_g.message_id, v_g.user_a, v_g.user_b,
      v_g.reason, 'انتهت صلاحية المنحة أو أُغلقت.');
  end if;

  -- المنحة القديمة (بلا بلاغ) لا تفتح شيئاً: لا نظام مواز.
  if v_g.report_id is null or v_g.message_id is null then
    return public._aani_admin_message_report_deny(
      v_g.report_id, v_g.message_id, v_g.user_a, v_g.user_b,
      v_g.reason, 'منحة قديمة بلا بلاغ رسالة: لا يُعاد أي محتوى.');
  end if;

  select * into v_report from public.message_reports where id = v_g.report_id;
  if not found then
    return public._aani_admin_message_report_deny(
      v_g.report_id, v_g.message_id, v_g.user_a, v_g.user_b,
      v_g.reason, 'بلاغ الرسالة لم يعد موجوداً: لا يُعاد أي محتوى.');
  end if;
  if v_report.status not in ('pending', 'reviewing') then
    return public._aani_admin_message_report_deny(
      v_g.report_id, v_g.message_id, v_g.user_a, v_g.user_b,
      v_g.reason, 'البلاغ محسوم أو غير مؤهل للمراجعة.');
  end if;

  select * into v_message from public.messages where id = v_g.message_id;
  if not found then
    return public._aani_admin_message_report_deny(
      v_g.report_id, v_g.message_id, v_g.user_a, v_g.user_b,
      v_g.reason, 'الرسالة المرجعية غير موجودة: لا يُعاد أي محتوى.');
  end if;
  if v_message.sender_id is distinct from v_report.reported_user_id
     or v_message.recipient_id is distinct from v_report.reporter_id then
    return public._aani_admin_message_report_deny(
      v_g.report_id, v_g.message_id, v_g.user_a, v_g.user_b,
      v_g.reason, 'الرسالة لا تطابق طرفَي البلاغ: لا يُعاد أي محتوى.');
  end if;

  -- تسجيل كل وصول ناجح قبل إعادة المحتوى (لا رسائل قبل السجل).
  insert into public.aani_admin_message_review_log
    (grant_id, admin_id, conversation_id, message_ref, legal_ref,
     access_result, report_id, message_id, user_a, user_b, reason, accessed_at)
  values (
    v_g.id, auth.uid(), null, v_g.message_id::text, v_g.legal_ref, 'granted',
    v_g.report_id, v_g.message_id, v_g.user_a, v_g.user_b, v_g.reason, now());

  perform public._aani_admin_write_audit(
    'message_review_fetch', 'message', v_message.id,
    v_g.reason, 'ok', 'report', v_g.report_id::text, true);

  select public._aani_admin_message_report_context(
    v_message.id, v_g.user_a, v_g.user_b) into v_context;

  return jsonb_build_object(
    'ok', true,
    'result', 'granted',
    'grant_id', v_g.id,
    'report_id', v_g.report_id,
    'message_id', v_g.message_id,
    'reporter_id', v_g.user_a,
    'reported_user_id', v_g.user_b,
    'expires_at', v_g.expires_at,
    'reason', v_g.reason,
    'context', v_context
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 6) الحذف بعد ساعة من الحسم: نسخة message_content فقط
-- ---------------------------------------------------------------------
alter table public.message_reports
  add column if not exists resolved_at timestamptz,
  add column if not exists content_purged_at timestamptz;

-- وقت الحسم يُثبَّت مرة واحدة عند الانتقال إلى resolved/rejected.
create or replace function public._aani_message_report_stamp_resolved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('resolved', 'rejected') then
    if new.resolved_at is null then
      new.resolved_at := now();
    end if;
  else
    new.resolved_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists aani_message_reports_stamp_resolved on public.message_reports;
create trigger aani_message_reports_stamp_resolved
  before insert or update on public.message_reports
  for each row execute function public._aani_message_report_stamp_resolved();

-- الصفوف المحسومة سابقاً: يُثبَّت لها وقت حسم (لا يُحذف أي شيء غير المحتوى).
update public.message_reports
  set resolved_at = now()
  where status in ('resolved', 'rejected') and resolved_at is null;

create or replace function public.aani_admin_message_report_purge(p_limit integer default 500)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 2000);
  v_purged integer := 0;
begin
  -- لا يحذف البلاغ ولا هوية الطرفين ولا التصنيف ولا القرار ولا وقته، ولا
  -- الرسالة الأصلية في public.messages، ولا أي سجل تدقيق أو سجل مراجعة.
  with due as (
    select id from public.message_reports
    where status in ('resolved', 'rejected')
      and resolved_at is not null
      and resolved_at <= now() - interval '1 hour'
      and message_content <> ''
    order by resolved_at asc
    limit v_limit
  )
  update public.message_reports r
    set message_content = '', content_purged_at = now()
  from due
  where r.id = due.id;

  get diagnostics v_purged = row_count;

  return jsonb_build_object('ok', true, 'purged', v_purged, 'limit', v_limit, 'purged_at', now());
end;
$$;

revoke all on function public._aani_admin_message_report_deny(uuid, uuid, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public._aani_admin_message_report_context(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public._aani_admin_message_review_log_immutable() from public, anon, authenticated;
revoke all on function public._aani_message_report_stamp_resolved() from public, anon, authenticated;
revoke all on function public.aani_admin_message_report_purge(integer) from public, anon, authenticated;
revoke all on function public.aani_admin_message_report_open(uuid, text, integer) from public, anon;
revoke all on function public.aani_admin_message_review_fetch(uuid) from public, anon;

grant execute on function public.aani_admin_message_report_open(uuid, text, integer) to authenticated;
grant execute on function public.aani_admin_message_review_fetch(uuid) to authenticated;
grant execute on function public.aani_admin_message_report_purge(integer) to service_role;

do $$
begin
  if has_function_privilege('authenticated', 'public._aani_admin_message_report_deny(uuid, uuid, uuid, uuid, text, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_admin_message_report_context(uuid, uuid, uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.aani_admin_message_report_purge(integer)', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_admin_message_report_open(uuid, text, integer)', 'EXECUTE') then
    raise exception 'ASSERT: the message review helpers must stay internal';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_message_report_open(uuid, text, integer)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.aani_admin_message_review_fetch(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must reach the report-scoped review RPCs';
  end if;
end
$$;

-- مجدول موثوق إن كان pg_cron متاحاً: كل 10 دقائق، والشرط نفسه (لا حذف إلا
-- بعد ساعة كاملة من الحسم) داخل الدالة. إعادة التطبيق آمنة: تُزال أي وظيفة
-- بالاسم نفسه أولاً ثم تُنشأ واحدة فقط، فلا وظائف cron مكررة.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'aani-message-report-content-purge') then
      perform cron.unschedule(job.jobid)
      from cron.job job
      where job.jobname = 'aani-message-report-content-purge';
    end if;
    perform cron.schedule(
      'aani-message-report-content-purge',
      '*/10 * * * *',
      $cron$select public.aani_admin_message_report_purge(500)$cron$
    );
  end if;
end
$$;

-- إعادة التطبيق لا تُكرر الوظيفة: وظيفة واحدة فقط بالاسم نفسه، وكل 10 دقائق.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if (select count(*) from cron.job where jobname = 'aani-message-report-content-purge') <> 1 then
      raise exception 'ASSERT: exactly one message report purge job may exist';
    end if;
    if not exists (
      select 1 from cron.job
      where jobname = 'aani-message-report-content-purge'
        and schedule = '*/10 * * * *'
    ) then
      raise exception 'ASSERT: the message report purge must run every 10 minutes';
    end if;
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
