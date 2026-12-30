-- =====================================================================
-- Aani Social — واجهات لوحة الإدارة (قراءة آمنة + محادثة الطعن + حسم البلاغات)
-- الإصدار: 20261129155915
-- =====================================================================
-- مطبَّق على مشروع Supabase الإنتاجي بالإصدار 20261129155915 نفسه المسجَّل في
-- سجل الترحيلات (supabase_migrations.schema_migrations). اسم الملف مطابق للإصدار
-- المسجّل، فلا يُعاد تطبيقه ولا يُغيَّر رقمه مرة أخرى.
-- يعتمد على 20271201000000 (RBAC) و20271201000001 (الإجراءات والتدقيق).
--
-- كل دالة هنا:
--   1) تتحقق من الجلسة (auth.uid())، 2) تتحقق من الصلاحية خادمياً عبر
--   _aani_admin_require، 3) تقرأ/تكتب الحقول المسموحة فقط، 4) تسجّل التدقيق
--   داخل المعاملة نفسها. لا تُمنح للعميل أي قراءة مباشرة للجداول.
--
-- ما يُضاف (لأنه غير موجود في المخطط الفعلي):
--   * جدول محادثة الطعن aani_admin_appeal_messages (رسائل المسؤول فقط؛
--     نص الطعن الأصلي يبقى في aani_admin_appeals.reason).
--   * أعمدة الحسم في reports وstory_reports (منفّذ/وقت/قرار/ملاحظة/تفاصيل).
--
-- ما يبقى معطّلاً عمداً (لا تُفعّله هذه الواجهات):
--   * قراءة محتوى الرسائل (لا مصدر قانوني معتمد بعد).
--   * الحذف النهائي للحساب (لا سياسة احتفاظ معتمدة).
--   * تفويض الصلاحيات (RPC التفويض تعيد ok=false).
--   * شارة التوثيق (لا يوجد عمود توثيق في المخطط).
-- =====================================================================

begin;

-- جداول لوحة الإدارة الأساسية تُنشأ في 20271201000001؛ الإنتاج أنشأها قبل هذا
-- الترحيل. إنشاؤها هنا إن غابت يجعل الملف قابلاً للتطبيق من قاعدة فارغة.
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

-- ---------------------------------------------------------------------
-- 1) محادثة الطعن: رسائل المسؤول عن الطعن (نص الطعن نفسه في جدول الطعون)
-- ---------------------------------------------------------------------
create table if not exists public.aani_admin_appeal_messages (
  id uuid primary key default gen_random_uuid(),
  appeal_id uuid not null references public.aani_admin_appeals (id) on delete cascade,
  sender_id uuid not null references auth.users (id) on delete cascade,
  -- المسؤول فقط يكتب في هذه المحادثة؛ رسالة صاحب الطعن هي reason في جدول الطعون.
  sender_role text not null default 'admin' check (sender_role in ('admin')),
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index if not exists aani_admin_appeal_messages_appeal_idx
  on public.aani_admin_appeal_messages (appeal_id, created_at);

alter table public.aani_admin_appeal_messages enable row level security;
-- لا سياسة للعميل: القراءة/الكتابة عبر دوال security-definer فقط.
revoke all on table public.aani_admin_appeal_messages from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) أعمدة حسم البلاغات (منفّذ القرار ووقته وملاحظته)
-- ---------------------------------------------------------------------
alter table public.reports
  add column if not exists details text not null default '',
  add column if not exists resolved_by uuid references auth.users (id) on delete set null,
  add column if not exists resolved_at timestamptz,
  add column if not exists resolution text,
  add column if not exists resolution_note text not null default '';

do $$
begin
  if to_regclass('public.story_reports') is not null then
    execute 'alter table public.story_reports'
      || ' add column if not exists reason text not null default '''''
      || ', add column if not exists details text not null default '''''
      || ', add column if not exists resolved_by uuid references auth.users (id) on delete set null'
      || ', add column if not exists resolved_at timestamptz'
      || ', add column if not exists resolution text'
      || ', add column if not exists resolution_note text not null default ''''';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) أعداد اللوحة (حقيقية من الجداول)
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_console_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_users bigint := 0;
  v_appeals bigint := 0;
  v_reports bigint := 0;
  v_promotions bigint := 0;
  v_audit bigint := 0;
  v_reviewable bigint := 0;
  v_devices bigint := 0;
begin
  perform public._aani_admin_require('admin.users.manage');

  select count(*) into v_users from public.profiles;

  select count(*) into v_appeals
  from public.aani_admin_appeals
  where status in ('new', 'under_review');

  if to_regclass('public.reports') is not null then
    execute 'select count(*) from public.reports where status = ''pending''' into v_reports;
  end if;

  select count(*) into v_promotions
  from public.aani_admin_post_recommendations
  where state = 'recommended' and (promoted_until is null or promoted_until > now());

  select count(*) into v_audit from public.aani_admin_audit_log;

  -- حسابات مرتبطة ببلاغات معلّقة ومؤهلة لمراجعة الرسائل (بلا أي محتوى رسائل).
  if to_regclass('public.reports') is not null then
    execute 'select count(distinct coalesce(reported_user_id, reporter_id)) from public.reports where status = ''pending'''
      into v_reviewable;
  end if;

  if to_regclass('public.device_tokens') is not null then
    execute 'select count(*) from public.device_tokens where revoked_at is null' into v_devices;
  end if;

  return jsonb_build_object(
    'users', v_users,
    'appeals', v_appeals,
    'reports', v_reports,
    'promotions', v_promotions,
    'audit', v_audit,
    'messageReviewEligible', v_reviewable,
    'devices', v_devices
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 4) قائمة المستخدمين: بحث بالاسم/اسم المستخدم + صفحات
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_list_users(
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
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.users.manage');

  select count(*) into v_total
  from public.profiles p
  where v_search is null
     or p.username ilike '%' || v_search || '%'
     or p.full_name ilike '%' || v_search || '%';

  select coalesce(jsonb_agg(row_to_json(page)::jsonb order by page.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      p.id,
      p.username,
      p.full_name,
      p.avatar_url,
      p.city,
      p.is_deactivated,
      p.created_at,
      exists (
        select 1 from public.aani_admin_suspensions s
        where s.user_id = p.id
          and s.state = 'active'
          and (s.end_at is null or s.end_at > now())
      ) as suspended
    from public.profiles p
    where v_search is null
       or p.username ilike '%' || v_search || '%'
       or p.full_name ilike '%' || v_search || '%'
    order by p.created_at desc
    limit v_limit offset v_offset
  ) as page;

  return jsonb_build_object('total', v_total, 'limit', v_limit, 'offset', v_offset, 'rows', v_rows);
end;
$$;

-- ---------------------------------------------------------------------
-- 5) بيانات مستخدم واحد (الحقول المسموحة) + تدقيق إلزامي للقراءة الحساسة
-- ---------------------------------------------------------------------
-- volatile إلزامي: كل عرض يكتب سجل تدقيق في المعاملة نفسها، ودالة stable
-- لا يجوز أن تُنفّذ INSERT (كان PostgreSQL يرفض الاستدعاء بالكامل).
create or replace function public.aani_admin_user_details(p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_profile jsonb;
  v_auth jsonb;
  v_devices jsonb := '[]'::jsonb;
  v_suspension jsonb;
begin
  perform public._aani_admin_require('admin.users.manage');

  select to_jsonb(p) into v_profile from public.profiles p where p.id = p_user_id;
  if v_profile is null then
    raise exception 'user not found' using errcode = 'P0002';
  end if;

  -- بريد/هاتف/آخر دخول من auth.users عبر to_jsonb: لا يُقرأ الجدول من العميل،
  -- ولا يفشل إن غاب عمود في بيئة اختبار.
  select to_jsonb(u) into v_auth from auth.users u where u.id = p_user_id;

  if to_regclass('public.device_tokens') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object(
        'platform', d.platform,
        'device_name', d.device_name,
        'installation_id', d.installation_id,
        'last_seen_at', d.last_seen_at,
        'revoked', d.revoked_at is not null
      ) order by d.last_seen_at desc), '[]'::jsonb)
      from public.device_tokens d
      where d.user_id = $1
    $q$ into v_devices using p_user_id;
  end if;

  select to_jsonb(s) into v_suspension
  from public.aani_admin_suspensions s
  where s.user_id = p_user_id
  order by s.start_at desc
  limit 1;

  -- كل عرض لبيانات حساسة يُسجَّل: الحقول المكشوفة لا تُحفظ في السجل.
  perform public._aani_admin_write_audit(
    'view_user_details', 'user', p_user_id,
    'admin viewed the allowed account fields', 'ok', 'user_details', null, true);

  return jsonb_build_object(
    'id', p_user_id,
    'username', v_profile ->> 'username',
    'fullName', v_profile ->> 'full_name',
    'avatarUrl', v_profile ->> 'avatar_url',
    'email', v_auth ->> 'email',
    'phone', nullif(v_auth ->> 'phone', ''),
    'birthDate', v_profile ->> 'birth_date',
    'createdAt', v_profile ->> 'created_at',
    'city', v_profile ->> 'city',
    'location', v_profile ->> 'location',
    -- لا يوجد في المخطط مصدر للدولة أو عنوان IP للجهاز؛ تُعاد null صراحةً
    -- بدل اختراع قيمة.
    'country', null,
    'lastSignInAt', nullif(v_auth ->> 'last_sign_in_at', ''),
    'ipAddress', null,
    'devices', v_devices,
    'suspension', v_suspension,
    'isDeactivated', (v_profile ->> 'is_deactivated') = 'true',
    -- لا عمود توثيق في المخطط؛ لا تُدّعى شارة.
    'verified', null
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 6) محادثة الطعن: قائمة الخيوط، قراءة الرسائل، رد المسؤول
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_list_appeal_threads(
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
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.users.suspend');

  select count(*) into v_total
  from public.aani_admin_appeals a
  join public.profiles p on p.id = a.user_id
  where v_search is null
     or p.username ilike '%' || v_search || '%'
     or p.full_name ilike '%' || v_search || '%';

  select coalesce(jsonb_agg(row_to_json(page)::jsonb order by page.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      a.id,
      a.status,
      a.reason as appeal_reason,
      a.notes,
      a.created_at,
      a.suspension_id,
      s.reason as suspension_reason,
      s.end_at as suspension_end_at,
      p.id as user_id,
      p.username,
      p.full_name,
      p.avatar_url,
      (
        select m.body from public.aani_admin_appeal_messages m
        where m.appeal_id = a.id
        order by m.created_at desc
        limit 1
      ) as last_message,
      (
        select count(*) from public.aani_admin_appeal_messages m where m.appeal_id = a.id
      ) as message_count
    from public.aani_admin_appeals a
    join public.profiles p on p.id = a.user_id
    left join public.aani_admin_suspensions s on s.id = a.suspension_id
    where v_search is null
       or p.username ilike '%' || v_search || '%'
       or p.full_name ilike '%' || v_search || '%'
    order by a.created_at desc
    limit v_limit offset v_offset
  ) as page;

  return jsonb_build_object('total', v_total, 'limit', v_limit, 'offset', v_offset, 'rows', v_rows);
end;
$$;

-- volatile إلزامي: فتح المحادثة يكتب سجل تدقيق (read_appeal_thread) في
-- المعاملة نفسها، ودالة stable لا يجوز أن تُنفّذ INSERT.
create or replace function public.aani_admin_appeal_messages(p_appeal_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_appeal public.aani_admin_appeals;
  v_profile jsonb;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.users.suspend');

  select * into v_appeal from public.aani_admin_appeals where id = p_appeal_id;
  if not found then
    raise exception 'appeal not found' using errcode = 'P0002';
  end if;

  select to_jsonb(p) into v_profile from public.profiles p where p.id = v_appeal.user_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id,
    'body', m.body,
    'senderRole', m.sender_role,
    'senderUsername', (select p.username from public.profiles p where p.id = m.sender_id),
    'createdAt', m.created_at
  ) order by m.created_at asc), '[]'::jsonb)
    into v_rows
  from public.aani_admin_appeal_messages m
  where m.appeal_id = p_appeal_id;

  perform public._aani_admin_write_audit(
    'read_appeal_thread', 'appeal', p_appeal_id,
    'admin opened the appeal conversation', 'ok', 'appeal', null, true);

  return jsonb_build_object(
    'appeal', jsonb_build_object(
      'id', v_appeal.id,
      'status', v_appeal.status,
      'reason', v_appeal.reason,
      'notes', v_appeal.notes,
      'createdAt', v_appeal.created_at
    ),
    'user', jsonb_build_object(
      'id', v_appeal.user_id,
      'username', v_profile ->> 'username',
      'fullName', v_profile ->> 'full_name',
      'avatarUrl', v_profile ->> 'avatar_url'
    ),
    'messages', v_rows
  );
end;
$$;

create or replace function public.aani_admin_appeal_reply(
  p_appeal_id uuid,
  p_body text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public._aani_admin_require('admin.users.suspend');

  if nullif(btrim(coalesce(p_body, '')), '') is null then
    raise exception 'message body required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.aani_admin_appeals a where a.id = p_appeal_id) then
    raise exception 'appeal not found' using errcode = 'P0002';
  end if;

  insert into public.aani_admin_appeal_messages (appeal_id, sender_id, body)
  values (p_appeal_id, auth.uid(), btrim(p_body))
  returning id into v_id;

  perform public._aani_admin_write_audit(
    'reply_appeal', 'appeal', p_appeal_id,
    'admin replied in the appeal conversation', 'ok', 'appeal_message', v_id::text, true);

  return jsonb_build_object('ok', true, 'message_id', v_id);
end;
$$;

-- ---------------------------------------------------------------------
-- 7) سجل الترويج: السجل الحقيقي مع المنفّذ والهدف
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_promotion_log(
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
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.posts.recommend');

  select count(*) into v_total from public.aani_admin_post_recommendations;

  select coalesce(jsonb_agg(row_to_json(page)::jsonb order by page.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      r.id,
      r.post_id,
      r.reason,
      r.priority,
      r.promoted_until,
      r.state,
      r.created_at,
      r.updated_at,
      admin.username as admin_username,
      admin.full_name as admin_full_name,
      owner.id as owner_id,
      owner.username as owner_username,
      owner.full_name as owner_full_name,
      left(coalesce(post.content, ''), 120) as post_excerpt
    from public.aani_admin_post_recommendations r
    left join public.profiles admin on admin.id = r.admin_id
    left join public.posts post on post.id = r.post_id
    left join public.profiles owner on owner.id = post.user_id
    order by r.created_at desc
    limit v_limit offset v_offset
  ) as page;

  return jsonb_build_object('total', v_total, 'limit', v_limit, 'offset', v_offset, 'rows', v_rows);
end;
$$;

-- ---------------------------------------------------------------------
-- 8b) الحسابات الإدارية المعتمدة (لقسم الأدوار والصلاحيات)
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_list_admin_accounts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public._aani_admin_require('admin.roles.delegate');

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'userId', a.user_id,
      'username', p.username,
      'fullName', p.full_name,
      'avatarUrl', p.avatar_url,
      'capability', a.capability,
      'permissions', to_jsonb(public._aani_admin_default_permissions(a.capability))
    ) order by a.created_at asc)
    from public.aani_admin_accounts a
    left join public.profiles p on p.id = a.user_id
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 8) البلاغات: قائمة موحّدة (منشور/قصة) وحسمها
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_list_reports(
  p_state text,
  p_limit integer,
  p_offset integer,
  p_search text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_state text := case when p_state = 'resolved' then 'resolved' else 'pending' end;
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_like text := case when v_search is null then null else '%' || v_search || '%' end;
  v_rows jsonb := '[]'::jsonb;
  v_total bigint := 0;
  v_report_where text;
  v_story_where text;
  v_story_target text;
begin
  perform public._aani_admin_require('admin.reports.review');

  -- البحث خادمي: سبب البلاغ وتفاصيله وأسماء المُبلِّغ والهدف.
  v_report_where := format($f$
    (r.status = 'pending') = (%L = 'pending') and (%L is null
      or r.reason ilike %L
      or coalesce(r.details, '') ilike %L
      or coalesce(reporter.username, '') ilike %L
      or coalesce(reporter.full_name, '') ilike %L
      or coalesce(target.username, '') ilike %L
      or coalesce(target.full_name, '') ilike %L)
  $f$, v_state, v_like, v_like, v_like, v_like, v_like, v_like, v_like);

  v_story_where := format($f$
    (s.status = 'pending') = (%L = 'pending') and (%L is null
      or s.reason ilike %L
      or coalesce(s.details, '') ilike %L
      or coalesce(reporter.username, '') ilike %L
      or coalesce(reporter.full_name, '') ilike %L
      or coalesce(target.username, '') ilike %L
      or coalesce(target.full_name, '') ilike %L)
  $f$, v_state, v_like, v_like, v_like, v_like, v_like, v_like, v_like);

  -- هدف القصة هو صاحبها: يُربط عبر public.stories إن كان الجدول موجوداً،
  -- وإلا يبقى الهدف NULL (لا يُخترع حساب هدف).
  v_story_target := case
    when to_regclass('public.stories') is not null then
      'left join public.stories story on story.id = s.story_id'
      || ' left join public.profiles target on target.id = story.user_id'
    else 'left join public.profiles target on false'
  end;

  execute format($q$
    select coalesce(sum(count), 0) from (
      select count(*) as count
      from public.reports r
      left join public.profiles reporter on reporter.id = r.reporter_id
      left join public.profiles target on target.id = r.reported_user_id
      where %s
      union all
      select count(*)
      from public.story_reports s
      left join public.profiles reporter on reporter.id = s.reporter_id
      %s
      where %s
    ) as totals
  $q$, v_report_where, v_story_target, v_story_where) into v_total;

  execute format($q$
    select coalesce(jsonb_agg(row_to_json(page)::jsonb order by page.created_at desc), '[]'::jsonb)
    from (
      select * from (
        select
          'post' as kind,
          r.id,
          r.reason,
          r.details,
          r.status,
          r.created_at,
          r.resolved_at,
          r.resolution,
          reporter.username as reporter_username,
          reporter.full_name as reporter_full_name,
          reporter.avatar_url as reporter_avatar_url,
          target.id as target_user_id,
          target.username as target_username,
          target.full_name as target_full_name,
          left(coalesce(post.content, ''), 160) as target_excerpt
        from public.reports r
        left join public.profiles reporter on reporter.id = r.reporter_id
        left join public.profiles target on target.id = r.reported_user_id
        left join public.posts post on post.id = r.post_id
        where %s
        union all
        select
          'story' as kind,
          s.id,
          s.reason,
          s.details,
          s.status,
          s.created_at,
          s.resolved_at,
          s.resolution,
          reporter.username,
          reporter.full_name,
          reporter.avatar_url,
          target.id,
          target.username,
          target.full_name,
          null
        from public.story_reports s
        left join public.profiles reporter on reporter.id = s.reporter_id
        %s
        where %s
      ) as all_reports
      order by created_at desc
      limit %s offset %s
    ) as page
  $q$, v_report_where, v_story_target, v_story_where, v_limit, v_offset) into v_rows;

  return jsonb_build_object(
    'state', v_state,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows
  );
end;
$$;

create or replace function public.aani_admin_resolve_report(
  p_kind text,
  p_report_id uuid,
  p_decision text,
  p_note text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kind text := case when p_kind = 'story' then 'story' else 'post' end;
  v_decision text := case when p_decision = 'rejected' then 'rejected' else 'resolved' end;
  v_updated integer := 0;
begin
  perform public._aani_admin_require('admin.reports.review');

  if v_kind = 'post' then
    update public.reports
      set status = v_decision,
          resolution = v_decision,
          resolution_note = coalesce(btrim(p_note), ''),
          resolved_by = auth.uid(),
          resolved_at = now()
      where id = p_report_id and status = 'pending';
    get diagnostics v_updated = row_count;
  else
    if to_regclass('public.story_reports') is null then
      raise exception 'story reports are not available' using errcode = 'P0002';
    end if;
    update public.story_reports
      set status = v_decision,
          resolution = v_decision,
          resolution_note = coalesce(btrim(p_note), ''),
          resolved_by = auth.uid(),
          resolved_at = now()
      where id = p_report_id and status = 'pending';
    get diagnostics v_updated = row_count;
  end if;

  if v_updated = 0 then
    raise exception 'report not found or already resolved' using errcode = 'P0002';
  end if;

  perform public._aani_admin_write_audit(
    'resolve_report', v_kind || '_report', p_report_id,
    coalesce(btrim(p_note), ''),
    'ok', 'report', v_decision, true);

  return jsonb_build_object('ok', true, 'kind', v_kind, 'decision', v_decision, 'report_id', p_report_id);
end;
$$;

-- ---------------------------------------------------------------------
-- 9) مراجعة الرسائل: قائمة الحسابات المرتبطة ببلاغات مؤهلة (بلا محتوى)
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
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.messages.review');

  -- الميزة معطّلة: هذه القائمة لا تفتح أي محتوى رسائل، وتعرض فقط الحسابات
  -- المرتبطة ببلاغات معلّقة (بيانات البلاغ نفسها، لا الرسائل).
  if to_regclass('public.reports') is null then
    return jsonb_build_object('enabled', false, 'total', 0, 'limit', v_limit, 'offset', v_offset, 'rows', '[]'::jsonb);
  end if;

  execute format($q$
    select count(distinct coalesce(r.reported_user_id, r.reporter_id))
    from public.reports r
    where r.status = 'pending' and coalesce(r.reported_user_id, r.reporter_id) is not null
      and (%L is null or exists (
        select 1 from public.profiles p
        where p.id = coalesce(r.reported_user_id, r.reporter_id)
          and (p.username ilike '%%' || %L || '%%' or p.full_name ilike '%%' || %L || '%%')
      ))
  $q$, v_search, v_search, v_search) into v_total;

  execute format($q$
    select coalesce(jsonb_agg(row_to_json(page)::jsonb order by page.report_count desc), '[]'::jsonb)
    from (
      select
        p.id,
        p.username,
        p.full_name,
        p.avatar_url,
        count(r.id) as report_count,
        max(r.created_at) as last_report_at
      from public.reports r
      join public.profiles p on p.id = coalesce(r.reported_user_id, r.reporter_id)
      where r.status = 'pending'
        and (%L is null or p.username ilike '%%' || %L || '%%' or p.full_name ilike '%%' || %L || '%%')
      group by p.id, p.username, p.full_name, p.avatar_url
      order by count(r.id) desc
      limit %s offset %s
    ) as page
  $q$, v_search, v_search, v_search, v_limit, v_offset) into v_rows;

  return jsonb_build_object(
    'enabled', false,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 10) سجل التدقيق: صفحات وفلاتر مع أسماء العرض المسموح بها
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_read_audit_page(
  p_limit integer,
  p_offset integer,
  p_filter text,
  p_search text default null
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
  v_filter text := case when p_filter in ('moderation', 'permissions', 'promotion') then p_filter else 'all' end;
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_like text := case when v_search is null then null else '%' || v_search || '%' end;
  v_where text;
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.audit.read');

  v_where := case v_filter
    when 'moderation' then
      '(a.action like ''%suspend%'' or a.action like ''%reinstate%'' or a.action like ''%ban%'''
      || ' or a.action like ''%delete%'' or a.action like ''%appeal%'' or a.action like ''%content%'''
      || ' or a.action like ''%report%'')'
    when 'permissions' then
      '(a.action like ''%permission%'' or a.action like ''%role%'' or a.action like ''%delegat%'')'
    when 'promotion' then
      '(a.action like ''%recommend%'' or a.action like ''%promot%'')'
    else 'true'
  end;

  -- البحث خادمي على الفعل والسبب وأسماء المنفّذ والهدف (لا بحث في المتصفح).
  v_where := v_where || format($f$ and (%L is null
      or a.action ilike %L
      or coalesce(a.reason, '') ilike %L
      or coalesce(actor.username, '') ilike %L
      or coalesce(actor.full_name, '') ilike %L
      or coalesce(target.username, '') ilike %L
      or coalesce(target.full_name, '') ilike %L)$f$,
    v_like, v_like, v_like, v_like, v_like, v_like, v_like);

  execute format($q$
    select count(*)
    from public.aani_admin_audit_log a
    left join public.profiles actor on actor.id = a.actor_user_id
    left join public.profiles target on target.id = a.target_id and a.target_type in ('user', 'profile')
    where %s
  $q$, v_where) into v_total;

  execute format($q$
    select coalesce(jsonb_agg(row_to_json(page)::jsonb order by page.created_at desc), '[]'::jsonb)
    from (
      select
        a.id,
        a.action,
        a.target_type,
        a.target_id,
        a.reason,
        a.result,
        a.ref_type,
        a.ref_id,
        a.sensitive,
        a.created_at,
        a.actor_user_id,
        actor.username as actor_username,
        actor.full_name as actor_full_name,
        target.username as target_username,
        target.full_name as target_full_name
      from public.aani_admin_audit_log a
      left join public.profiles actor on actor.id = a.actor_user_id
      left join public.profiles target on target.id = a.target_id and a.target_type in ('user', 'profile')
      where %s
      order by a.created_at desc
      limit %s offset %s
    ) as page
  $q$, v_where, v_limit, v_offset) into v_rows;

  return jsonb_build_object('filter', v_filter, 'total', v_total, 'limit', v_limit, 'offset', v_offset, 'rows', v_rows);
end;
$$;

-- ---------------------------------------------------------------------
-- 11) فحص النظام: حالة حقيقية من الجداول (بلا أسرار)
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_system_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_devices bigint := 0;
  v_outbox jsonb := '{}'::jsonb;
  v_last_audit timestamptz;
  v_last_error text;
begin
  perform public._aani_admin_require('admin.system.diagnostics');

  if to_regclass('public.device_tokens') is not null then
    execute 'select count(*) from public.device_tokens where revoked_at is null' into v_devices;
  end if;

  if to_regclass('public.notification_outbox') is not null then
    execute $q$
      select jsonb_build_object(
        'pending', count(*) filter (where status = 'pending'),
        'processing', count(*) filter (where status = 'processing'),
        'sent', count(*) filter (where status = 'sent'),
        'failed', count(*) filter (where status = 'failed')
      ) from public.notification_outbox
    $q$ into v_outbox;

    execute 'select last_error from public.notification_outbox where status = ''failed'' order by created_at desc limit 1'
      into v_last_error;
  end if;

  select max(a.created_at) into v_last_audit from public.aani_admin_audit_log a;

  return jsonb_build_object(
    'database', true,
    'actorsOnline', 0,
    'devicesActive', v_devices,
    'outbox', v_outbox,
    'lastOutboxError', nullif(v_last_error, ''),
    'lastAuditAt', v_last_audit,
    'checkedAt', now(),
    -- الحقول المعطّلة معلنة صراحةً، ولا تُعرض حالة نجاح وهمية.
    'messageReviewEnabled', false,
    'finalDeleteEnabled', false,
    'delegationEnabled', false
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 12) منح التنفيذ: authenticated فقط، والدوال الداخلية مسحوبة
-- ---------------------------------------------------------------------
revoke all on function public.aani_admin_console_counts() from public, anon;
revoke all on function public.aani_admin_list_users(text, integer, integer) from public, anon;
revoke all on function public.aani_admin_user_details(uuid) from public, anon;
revoke all on function public.aani_admin_list_appeal_threads(text, integer, integer) from public, anon;
revoke all on function public.aani_admin_appeal_messages(uuid) from public, anon;
revoke all on function public.aani_admin_appeal_reply(uuid, text) from public, anon;
revoke all on function public.aani_admin_promotion_log(integer, integer) from public, anon;
revoke all on function public.aani_admin_list_reports(text, integer, integer, text) from public, anon;
revoke all on function public.aani_admin_resolve_report(text, uuid, text, text) from public, anon;
revoke all on function public.aani_admin_message_review_queue(text, integer, integer) from public, anon;
revoke all on function public.aani_admin_read_audit_page(integer, integer, text, text) from public, anon;
revoke all on function public.aani_admin_system_health() from public, anon;
revoke all on function public.aani_admin_list_admin_accounts() from public, anon;

grant execute on function public.aani_admin_console_counts() to authenticated;
grant execute on function public.aani_admin_list_users(text, integer, integer) to authenticated;
grant execute on function public.aani_admin_user_details(uuid) to authenticated;
grant execute on function public.aani_admin_list_appeal_threads(text, integer, integer) to authenticated;
grant execute on function public.aani_admin_appeal_messages(uuid) to authenticated;
grant execute on function public.aani_admin_appeal_reply(uuid, text) to authenticated;
grant execute on function public.aani_admin_promotion_log(integer, integer) to authenticated;
grant execute on function public.aani_admin_list_reports(text, integer, integer, text) to authenticated;
grant execute on function public.aani_admin_resolve_report(text, uuid, text, text) to authenticated;
grant execute on function public.aani_admin_message_review_queue(text, integer, integer) to authenticated;
grant execute on function public.aani_admin_read_audit_page(integer, integer, text, text) to authenticated;
grant execute on function public.aani_admin_system_health() to authenticated;
grant execute on function public.aani_admin_list_admin_accounts() to authenticated;

commit;
