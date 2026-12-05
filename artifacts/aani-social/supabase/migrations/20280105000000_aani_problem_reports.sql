-- =====================================================================
-- بلاغات المشاكل (Problem Reports) — ترحيل مستقل، قابل لإعادة التطبيق.
--
-- * جدول مستقل تماماً عن بلاغات المنشورات والمحتوى (public.reports
--   وpublic.story_reports وpublic.user_reports): لا يقرأها ولا يكتب فيها.
-- * المستخدم يرسل بلاغه فقط ويقرأ بلاغه (الحالة)، ولا يقرأ بلاغ غيره (RLS).
-- * القراءة الإدارية محكومة بصلاحية جديدة مستقلة: admin.problem_reports.read
--   تُفرض خادمياً في كل دالة، لا عبر إخفاء عناصر الواجهة.
-- * الصور في حاوية خاصة `problem-reports` مقيدة بمجلد صاحبها، مع حدّ حجم
--   ونوع (5 ميغابايت؛ JPEG/PNG/WebP).
-- * لا يمنح هذا الترحيل أي صلاحية إضافية أو مالية، ولا يعدّل RBAC القائم
--   عدا إضافة المفتاح الجديد إلى قائمة الصلاحيات الافتراضية للإداريين.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1) المفتاح الجديد في كتالوج الصلاحيات الافتراضية (إضافة فقط)
--    نفس قائمة 20271201000000 + 'admin.problem_reports.read'.
-- ---------------------------------------------------------------------
create or replace function public._aani_admin_default_permissions(p_capability text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_capability
    when 'financial' then array[
      'financial.balance.read',
      'financial.payments.read',
      'financial.transfers.write',
      'financial.withdrawals.manage',
      'financial.records.read'
    ]
    when 'admin' then array[
      'admin.users.manage',
      'admin.users.suspend',
      'admin.users.delete',
      'admin.content.moderate',
      'admin.posts.recommend',
      'admin.reports.review',
      'admin.messages.review',
      'admin.roles.delegate',
      'admin.system.diagnostics',
      'admin.audit.read'
    ]
    when 'official' then array[
      'core.official.posts.create',
      'core.official.announcements.create',
      'core.official.notifications.send'
    ]
    else array[]::text[]
  end;
$$;
revoke all on function public._aani_admin_default_permissions(text)
  from public, anon, authenticated;

-- 1ب) صلاحيات اختيارية: قابلة للتفويض فردياً لكن لا تُمنح افتراضياً لأي
--     حساب إداري. قراءة بلاغات المشاكل أولها: كل إداري لا يقرأها حتى يُمنحها
--     صراحةً (fail-closed)، وتبقى في الكتالوج ومجموعة التفويض المستقلة.
create or replace function public._aani_admin_opt_in_permissions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['admin.problem_reports.read']::text[]
$$;
revoke all on function public._aani_admin_opt_in_permissions()
  from public, anon, authenticated;

create or replace function public._aani_admin_is_opt_in(p_permission text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_permission = any (public._aani_admin_opt_in_permissions())
$$;
revoke all on function public._aani_admin_is_opt_in(text)
  from public, anon, authenticated;

-- 1ج) التفويض: الافتراضية (دون إدارة الأدوار) + الصلاحيات الاختيارية،
--     فيبقى المفتاح قابلاً للمنح والسحب فردياً عبر نظام RBAC الحالي.
create or replace function public._aani_admin_delegable_permissions()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(d.permission order by d.permission), '{}'::text[])
  from (
    select defaulted.permission
    from unnest(public._aani_admin_default_permissions('admin')) as defaulted (permission)
    where defaulted.permission <> 'admin.roles.delegate'
    union
    select opted.permission
    from unnest(public._aani_admin_opt_in_permissions()) as opted (permission)
  ) as d;
$$;
revoke all on function public._aani_admin_delegable_permissions()
  from public, anon, authenticated;

-- 1د) التحقق الفعلي: الافتراضي ما لم يُسحب، والممنوح صراحةً، والاختياري
--     يحتاج منحاً صريحاً دائماً (لا افتراضي حتى للحساب الإداري).
create or replace function public.aani_admin_has_permission(p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_cap text;
  v_state text;
begin
  if v_uid is null then
    return false;
  end if;

  v_cap := coalesce(public._aani_admin_capability(), 'none');

  -- المالي والرسمي: افتراضيان فقط، ولا يقبلان أي تفويض.
  if v_cap in ('financial', 'official') then
    return p_permission = any (public._aani_admin_default_permissions(v_cap));
  end if;

  -- إدارة الأدوار لا تُفوَّض أبداً: للحساب الإداري افتراضاً فقط.
  if p_permission = 'admin.roles.delegate' then
    return v_cap = 'admin';
  end if;

  -- صلاحية خارج نطاق اللوحة (مالية/رسمية) لا تُمنح لحساب إداري أو عادي.
  if not public._aani_admin_is_delegable(p_permission) then
    return false;
  end if;

  v_state := public._aani_admin_override_state(v_uid, p_permission);

  if v_state = 'revoked' then
    return false;
  end if;
  if v_state = 'granted' then
    return true;
  end if;

  -- الصلاحية الاختيارية لا تُمنح افتراضياً لجميع الإداريين: تحتاج منحاً فردياً.
  if public._aani_admin_is_opt_in(p_permission) then
    return false;
  end if;

  -- بلا قرار صريح: الافتراضي للحساب الإداري وحده.
  return v_cap = 'admin';
end;
$$;

-- 1هـ) المنح: الاختياري يمكن منحه من حامل إدارة الأدوار دون أن يملكه هو،
--     وإلا لا يمكن منحه أول مرة أبداً. يبقى محظوراً منحه لنفسه أو لحساب
--     محمي أو معطّل، ويُسجَّل كل منح/رفض في التدقيق.
create or replace function public.aani_admin_grant_permission(
  p_user_id uuid,
  p_permission text,
  p_reason text,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_target uuid := p_user_id;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'الجلسة غير موثقة: لا تُعدَّل الصلاحيات.');
  end if;

  if not public.aani_admin_has_permission('admin.roles.delegate') then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'لا تملك صلاحية إدارة الأدوار: لا منح ولا تغيير.');
  end if;
  if public._aani_admin_is_suspended(auth.uid()) then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'الحساب معطّل: لا منح للصلاحيات حتى يُلغى التعطيل.');
  end if;

  if not public._aani_admin_is_delegable(p_permission) then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'هذه الصلاحية غير قابلة للتفويض: المالية والرسمية وإدارة الأدوار لا تُمنح من اللوحة.');
  end if;

  if v_target is null
     or not exists (select 1 from auth.users u where u.id = v_target) then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'الحساب الهدف غير مسجّل: لا يُمنح صلاحية.');
  end if;

  -- لا منح الذات: المسؤول يمنح غيره فقط.
  if v_target = auth.uid() then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'لا يمنح المسؤول صلاحية لنفسه: المنح لغيره وحده.');
  end if;

  -- الحسابات الثلاثة المعتمدة محمية: نطاقها ثابت ولا يُمس من اللوحة.
  if public._aani_admin_is_protected(v_target) then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'الحسابات المعتمدة الثلاثة محمية: لا تُمنح ولا تُسحب صلاحياتها من اللوحة.');
  end if;

  -- لا تصعيد: المفوّض لا يمنح ما لا يملكه هو، إلا الصلاحيات الاختيارية
  -- التي لا يملكها أحد افتراضياً: منحها الأول ممكن لحامل إدارة الأدوار.
  if not public.aani_admin_has_permission(p_permission)
     and not public._aani_admin_is_opt_in(p_permission) then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'المفوّض لا يملك هذه الصلاحية ليمنحها.');
  end if;

  insert into public.aani_admin_permissions
    (user_id, permission, granted_by, reason, granted_at, expires_at, revoked_at)
  values
    (v_target, p_permission, auth.uid(), coalesce(v_reason, ''), now(), p_expires_at, null)
  on conflict (user_id, permission) do update
    set granted_by = excluded.granted_by,
        reason = excluded.reason,
        granted_at = now(),
        expires_at = excluded.expires_at,
        revoked_at = null;

  perform public._aani_admin_write_audit(
    'grant_permission', 'user', v_target, coalesce(v_reason, ''),
    'ok', 'permission', p_permission, true);

  return jsonb_build_object(
    'ok', true,
    'userId', v_target,
    'permission', p_permission,
    'granted', true,
    'expiresAt', p_expires_at);
end;
$$;

-- ---------------------------------------------------------------------
-- 2) جدول بلاغات المشاكل — مستقل عن كل جدول بلاغات قائم
-- ---------------------------------------------------------------------
create table if not exists public.aani_problem_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  description text not null,
  image_path text,
  status text not null default 'new'
    check (status in ('new', 'in_review', 'resolved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint aani_problem_reports_description_length
    check (length(btrim(description)) between 5 and 2000),
  constraint aani_problem_reports_image_path
    check (image_path is null or (length(btrim(image_path)) > 0 and image_path like '%/%'))
);

comment on table public.aani_problem_reports is
  'Problem reports submitted by signed-in users. Separate from post/story/account reports; server-side read is gated by admin.problem_reports.read.';

create index if not exists aani_problem_reports_user_idx
  on public.aani_problem_reports (user_id, created_at desc);
create index if not exists aani_problem_reports_status_idx
  on public.aani_problem_reports (status, created_at desc);

alter table public.aani_problem_reports enable row level security;

-- المستخدم يقرأ بلاغه فقط (ليرى حالته بعد الإرسال)، ولا يقرأ بلاغ غيره.
drop policy if exists aani_problem_reports_select_own on public.aani_problem_reports;
create policy aani_problem_reports_select_own on public.aani_problem_reports
  for select to authenticated
  using (auth.uid() = user_id);

-- لا سياسة إدراج/تحديث/حذف: الإرسال عبر الدالة الخادمية وحدها.
revoke all on table public.aani_problem_reports
  from public, anon, authenticated;
grant select on table public.aani_problem_reports to authenticated;

-- ---------------------------------------------------------------------
-- 3) إرسال بلاغ مشكلة — المستخدم المسجّل وحده، بلا تكرار من العميل
-- ---------------------------------------------------------------------
create or replace function public.aani_problem_report_submit(
  p_description text,
  p_image_path text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_description text := btrim(coalesce(p_description, ''));
  v_image_path text := nullif(btrim(coalesce(p_image_path, '')), '');
  v_report_id uuid;
begin
  if v_user_id is null then
    raise exception 'AANI_PROBLEM_REPORT_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if length(v_description) < 5 or length(v_description) > 2000 then
    raise exception 'AANI_PROBLEM_REPORT_DESCRIPTION_INVALID' using errcode = '22023';
  end if;
  if v_image_path is not null then
    -- مسار مكتبة خاصة داخل مجلد صاحب البلاغ وحده: لا مسار مستخدم آخر ولا
    -- مجلدات متداخلة. المسار نفسه (لا الرابط) يُحفظ، ويُقرأ برابط موقّع.
    if not (
      v_image_path like (v_user_id::text || '/%')
      and length(v_image_path) > length(v_user_id::text) + 1
      and position('/' in substring(v_image_path from length(v_user_id::text) + 2)) = 0
    ) then
      raise exception 'AANI_PROBLEM_REPORT_IMAGE_FORBIDDEN' using errcode = '42501';
    end if;
  end if;

  insert into public.aani_problem_reports (user_id, description, image_path)
  values (v_user_id, v_description, v_image_path)
  returning id into v_report_id;

  return jsonb_build_object(
    'ok', true,
    'report_id', v_report_id,
    'status', 'new'
  );
end;
$$;
revoke all on function public.aani_problem_report_submit(text, text)
  from public, anon, authenticated;
grant execute on function public.aani_problem_report_submit(text, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 4) قراءة البلاغات للإدارة — تتطلب admin.problem_reports.read خادمياً
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_problem_reports(
  p_search text default null,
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
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.problem_reports.read');

  select count(*) into v_total
  from public.aani_problem_reports r
  left join public.profiles p on p.id = r.user_id
  where v_search is null
     or r.description ilike '%' || v_search || '%'
     or coalesce(p.username, '') ilike '%' || v_search || '%'
     or coalesce(p.full_name, '') ilike '%' || v_search || '%';

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', row.id,
      'description', row.description,
      'imagePath', row.image_path,
      'status', row.status,
      'createdAt', row.created_at,
      'reporter', jsonb_build_object(
        'userId', row.user_id,
        'fullName', row.full_name,
        'username', row.username,
        'avatarUrl', row.avatar_url
      )
    ) order by row.created_at desc
  ), '[]'::jsonb)
  into v_rows
  from (
    select r.id, r.description, r.image_path, r.status, r.created_at, r.user_id,
           p.full_name, p.username, p.avatar_url
    from public.aani_problem_reports r
    left join public.profiles p on p.id = r.user_id
    where v_search is null
       or r.description ilike '%' || v_search || '%'
       or coalesce(p.username, '') ilike '%' || v_search || '%'
       or coalesce(p.full_name, '') ilike '%' || v_search || '%'
    order by r.created_at desc
    limit v_limit offset v_offset
  ) as row;

  return jsonb_build_object(
    'total', v_total,
    'rows', v_rows,
    'limit', v_limit,
    'offset', v_offset
  );
end;
$$;
revoke all on function public.aani_admin_problem_reports(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.aani_admin_problem_reports(text, integer, integer)
  to authenticated;

-- تفاصيل بلاغ واحد — الصلاحية نفسها تُفرض قبل أي قراءة.
create or replace function public.aani_admin_problem_report_details(p_report_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row jsonb := null;
begin
  perform public._aani_admin_require('admin.problem_reports.read');

  if p_report_id is null then
    raise exception 'AANI_PROBLEM_REPORT_ID_REQUIRED' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'id', r.id,
    'description', r.description,
    'imagePath', r.image_path,
    'status', r.status,
    'createdAt', r.created_at,
    'reporter', jsonb_build_object(
      'userId', r.user_id,
      'fullName', p.full_name,
      'username', p.username,
      'avatarUrl', p.avatar_url
    )
  )
  into v_row
  from public.aani_problem_reports r
  left join public.profiles p on p.id = r.user_id
  where r.id = p_report_id;

  if v_row is null then
    raise exception 'AANI_PROBLEM_REPORT_NOT_FOUND' using errcode = '42704';
  end if;
  return v_row;
end;
$$;
revoke all on function public.aani_admin_problem_report_details(uuid)
  from public, anon, authenticated;
grant execute on function public.aani_admin_problem_report_details(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 5) حاوية الصور الخاصة — تُنشأ فقط إن كان مخطط storage موجوداً
--    (في قاعدة بلا storage يُتخطى الصف بصراحة، ولا يُدّعى حماية صور).
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is null
     or to_regclass('storage.objects') is null then
    raise warning
      'مخطط storage غير موجود: لم تُنشأ حاوية problem-reports. يجب إنشاؤها يدوياً على Supabase (private + 5MB + JPEG/PNG/WebP).';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values (
    'problem-reports',
    'problem-reports',
    false,
    5242880,
    array['image/jpeg', 'image/png', 'image/webp']
  )
  on conflict (id) do update
    set public = false,
        file_size_limit = 5242880,
        allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

  execute 'drop policy if exists "aani problem report images insert own folder" on storage.objects';
  execute $policy$
    create policy "aani problem report images insert own folder"
      on storage.objects for insert to authenticated
      with check (
        bucket_id = 'problem-reports'
        and (storage.foldername(name))[1] = (select auth.uid())::text
      )
  $policy$;

  execute 'drop policy if exists "aani problem report images read owner or admin" on storage.objects';
  execute $policy$
    create policy "aani problem report images read owner or admin"
      on storage.objects for select to authenticated
      using (
        bucket_id = 'problem-reports'
        and (
          (storage.foldername(name))[1] = (select auth.uid())::text
          or public.aani_admin_has_permission('admin.problem_reports.read')
        )
      )
  $policy$;

  raise notice 'حاوية problem-reports خاصة: الإدراج لمجلد صاحبها، والقراءة للمالك أو حامل صلاحية بلاغات المشاكل.';
end $$;

commit;
