-- =====================================================================
-- Aani Social — لوحة الإدارة: التوثيق الحقيقي + الحذف الإداري الآمن
-- الإصدار: 20271201000005
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على مشروع Supabase الإنتاجي من هذه المهمة.
-- يعتمد على 20271201000000 (RBAC) و20271201000001 (الإجراءات والتدقيق)
-- و20261129155915 (قوائم اللوحة وبيانات المستخدم).
--
-- 1) عمود التوثيق:
--    profiles.is_verified boolean not null default false
--    * كل حساب موجود أو جديد غير موثّق افتراضياً (default false + not null).
--    * لا يُمنح المستخدم كتابة على العمود: منح UPDATE على مستوى الجدول يُسحب
--      ويعاد منح الأعمدة المسموحة فقط (النمط المعتمد في 20270308000000)،
--      ومعه حارس BEFORE INSERT/UPDATE يرفض أي تغيير من جلسة عميل
--      (current_user لا يساوي مالك الدوال). فلا توثيق بيد المستخدم ولا بيد
--      user_metadata أو أي قيمة من العميل.
--    * المصدر الوحيد للحالة هو هذا العمود، ويُقرأ عبر RLS/الدوال القائمة.
--
-- 2) التوثيق وإلغاؤه: aani_admin_verify_user / aani_admin_unverify_user
--    * الصلاحية admin.users.manage، والهوية من auth.uid() حصراً.
--    * الحسابات المحمية (المالية/الإدارية/الرسمية) لا تُوثّق ولا يُنزع توثيقها
--      دون سياسة معتمدة → رفض صريح 42501.
--    * سبب إلزامي، وتدقيق كامل (المسؤول، الهدف، السبب، النتيجة) في المعاملة.
--    * idempotent: تكرار العملية يعيد changed=false ويُسجَّل بلا تغيير.
--
-- 3) الحذف الإداري: aani_admin_delete_user
--    * الصلاحية admin.users.delete، وعبارة تأكيد خادمية إلزامية، ومنع حذف
--      النفس، ومنع الحسابات المحمية.
--    * لا CASCADE عشوائي من هذه الدالة: لا تُحذف صفوف مالية ولا سجلات تدقيق
--      (aani_admin_audit_log بلا مفتاح أجنبي فلا يُمسّ).
--    * التنفيذ: إخفاء هوية (anonymization) + تعطيل دائم + إزالة الوسائط من
--      الملف الشخصي (طابور الحذف القائم) + تدقيق. ثم يبقى حذف سجل الدخول
--      (auth.users) عبر Supabase Admin API من دالة Edge واحدة
--      (admin-delete-user) تستدعي aani_admin_delete_user_finalize للتحقق من
--      أن الحساب اختفى فعلاً قبل تسجيل النجاح. لا يُدّعى نجاح قبل ذلك.
--
-- 4) قراءة الحالة في اللوحة: تُعاد is_verified مع القائمة وبيانات المستخدم،
--    وتُعرض الشارة من هذه القيمة وحدها.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1) عمود التوثيق + منح القراءة + حارس الكتابة
-- ---------------------------------------------------------------------
alter table public.profiles
  add column if not exists is_verified boolean not null default false;

comment on column public.profiles.is_verified is
  'Verified account flag. Written only by admin RPCs (aani_admin_verify_user / aani_admin_unverify_user). Never client-writable.';

-- القراءة: تُضاف إلى منح الأعمدة القائم (schema.sql يمنح select بأعمدة محددة،
-- فبدون هذا المنح تفشل استعلامات العميل التي تطلب كل الأعمدة).
grant select (is_verified) on table public.profiles to authenticated;

do $$
begin
  if exists (
    select 1
    from information_schema.column_privileges
    where table_schema = 'public'
      and table_name = 'profiles'
      and grantee = 'anon'
      and privilege_type = 'SELECT'
  ) then
    execute 'grant select (is_verified) on table public.profiles to anon';
  end if;
end
$$;

-- لا كتابة من العميل على أي عمود محمي. الإنتاج يمنح UPDATE على **أعمدة منفردة**
-- لـanon وauthenticated، وسحب منح الجدول وحده لا يزيلها. لذلك:
--   1) يُسحب منح UPDATE على مستوى الجدول من anon وauthenticated معاً.
--   2) تُقرأ كل أعمدة public.profiles الفعلية من pg_attribute (لا قائمة ثابتة)
--      ويُسحب UPDATE عليها جميعاً من الدورين.
--   3) يُعاد منح UPDATE لأعمدة الملف المسموح بها لـauthenticated وحدها،
--      باستثناء is_verified وis_deactivated والمعرّف وأعمدة الوقت.
--   4) anon لا يُمنح أي UPDATE على الإطلاق.
revoke update on table public.profiles from anon, authenticated;

do $$
declare
  v_all_columns text;
  v_allowed_columns text;
begin
  select string_agg(format('%I', a.attname), ', ')
    into v_all_columns
  from pg_attribute a
  where a.attrelid = 'public.profiles'::regclass
    and a.attnum > 0
    and not a.attisdropped;

  if v_all_columns is not null then
    execute format(
      'revoke update (%s) on table public.profiles from anon, authenticated',
      v_all_columns);
  end if;

  select string_agg(format('%I', a.attname), ', ')
    into v_allowed_columns
  from pg_attribute a
  where a.attrelid = 'public.profiles'::regclass
    and a.attnum > 0
    and not a.attisdropped
    and a.attname not in ('is_verified', 'is_deactivated', 'id', 'created_at', 'updated_at');

  if v_allowed_columns is not null then
    execute format(
      'grant update (%s) on public.profiles to authenticated',
      v_allowed_columns);
  end if;
end
$$;

-- حارس العمود: SECURITY INVOKER صراحةً.
-- المهم: دور المستدعي الفعلي هو ما يُفحص. في دالة definer يصبح current_user
-- مالك الدالة (postgres) فيمرّ الفحص دائماً — لذلك لا يجوز أن تكون definer.
-- مع INVOKER: تحديث مباشر من العميل يرى current_user = authenticated فيُرفض،
-- بينما استدعاء RPC إداري (security definer خاصته) يرى current_user = postgres.
create or replace function public.aani_guard_verified_flag()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_trusted boolean := current_user in (
    'postgres', 'supabase_admin', 'service_role', 'supabase_auth_admin'
  );
begin
  if tg_op = 'INSERT' then
    if coalesce(new.is_verified, false) and not v_trusted then
      raise exception 'verification is admin-only' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.is_verified is distinct from old.is_verified and not v_trusted then
    raise exception 'verification is admin-only' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.aani_guard_verified_flag() from public, anon, authenticated;

drop trigger if exists aani_guard_verified_flag on public.profiles;
create trigger aani_guard_verified_flag
  before insert or update of is_verified on public.profiles
  for each row execute function public.aani_guard_verified_flag();

-- ---------------------------------------------------------------------
-- 2) توثيق / إلغاء توثيق — خادمياً فقط
-- ---------------------------------------------------------------------
create or replace function public._aani_admin_set_verification(
  p_user_id uuid,
  p_verified boolean,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old boolean;
  v_changed boolean := false;
  v_action text := case when p_verified then 'verify_user' else 'unverify_user' end;
begin
  perform public._aani_admin_require('admin.users.manage');

  if p_user_id is null then
    raise exception 'target user required' using errcode = '22023';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'reason required' using errcode = '22023';
  end if;
  -- الحسابات المحمية: لا تغيير توثيقها دون سياسة معتمدة.
  if public._aani_admin_is_protected(p_user_id) then
    raise exception 'protected account: verification changes require an approved policy' using errcode = '42501';
  end if;

  select p.is_verified into v_old from public.profiles p where p.id = p_user_id for update;
  if not found then
    raise exception 'user not found' using errcode = 'P0002';
  end if;

  if v_old is distinct from p_verified then
    update public.profiles set is_verified = p_verified where id = p_user_id;
    v_changed := true;
  end if;

  perform public._aani_admin_write_audit(
    v_action, 'user', p_user_id, btrim(p_reason), 'ok', 'changed',
    case when v_changed then 'true' else 'false' end, true);

  return jsonb_build_object(
    'ok', true,
    'user_id', p_user_id,
    'verified', p_verified,
    'changed', v_changed
  );
end;
$$;

create or replace function public.aani_admin_verify_user(p_user_id uuid, p_reason text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public._aani_admin_set_verification(p_user_id, true, p_reason);
$$;

create or replace function public.aani_admin_unverify_user(p_user_id uuid, p_reason text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public._aani_admin_set_verification(p_user_id, false, p_reason);
$$;

revoke all on function public._aani_admin_set_verification(uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.aani_admin_verify_user(uuid, text) from public, anon;
revoke all on function public.aani_admin_unverify_user(uuid, text) from public, anon;
grant execute on function public.aani_admin_verify_user(uuid, text) to authenticated;
grant execute on function public.aani_admin_unverify_user(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3) الحذف الإداري الآمن
-- ---------------------------------------------------------------------
-- التوقيع القديم (uuid, text) كان معطّلاً ويعيد ok=false؛ يُزال حتى لا يبقى
-- تحميل مزدوج للدالة بنفس الاسم.
drop function if exists public.aani_admin_delete_user(uuid, text);

-- المرحلة 1: تحقّق + إخفاء هوية + تعطيل دائم + إزالة وسائط الملف الشخصي.
-- لا حذف صفوف مالية ولا سجلات تدقيق، ولا CASCADE عشوائي.
create or replace function public.aani_admin_delete_user(
  p_user_id uuid,
  p_confirm text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_username text;
  v_tombstone text;
  v_profile jsonb;
begin
  perform public._aani_admin_require('admin.users.delete');

  if p_user_id is null then
    raise exception 'target user required' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'cannot delete self' using errcode = '22023';
  end if;
  if public._aani_admin_is_protected(p_user_id) then
    raise exception 'target account is protected' using errcode = '42501';
  end if;
  -- عبارة التأكيد الحرفية: لا حذف بلا تأكيد صريح مطابق.
  if coalesce(p_confirm, '') <> 'DELETE_ACCOUNT' then
    raise exception 'confirmation phrase mismatch' using errcode = '22023';
  end if;

  select to_jsonb(p) into v_profile from public.profiles p where p.id = p_user_id for update;
  if v_profile is null then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
  v_old_username := v_profile ->> 'username';

  -- اسم بديل فريد وصالح وفق قيد profiles_username_format_check
  -- (md5 يتجنّب تصادم الحسابات التي تشترك في أول معرّفاتها).
  v_tombstone := 'deleted_' || substr(md5(p_user_id::text), 1, 16);

  -- إخفاء الهوية: لا اسم ولا وسائط ولا بيانات شخصية. الوسائط القديمة تُدرج في
  -- طابور الحذف عبر المشغّل القائم (aani_queue_media_if_replaced).
  update public.profiles
    set username = v_tombstone,
        full_name = '',
        display_name = null,
        avatar_url = null,
        cover_url = null,
        bio = '',
        city = null,
        location = null,
        fcm_token = null,
        is_private = true,
        is_nearby_visible = false,
        is_verified = false,
        is_deactivated = true,
        updated_at = now()
    where id = p_user_id;

  -- تعطيل دائم: كل الكتابات الاجتماعية تُرفض بالمشغّلات، وتظهر شاشة التعطيل.
  -- إعادة المحاولة آمنة: لا تُضاف تعطيلات مكرّرة إن كان هناك تعطيل فعّال.
  insert into public.aani_admin_suspensions (user_id, state, end_at, reason, admin_id)
  select p_user_id, 'active', null,
         coalesce(nullif(btrim(p_reason), ''), 'admin deletion'), auth.uid()
  where not exists (
    select 1 from public.aani_admin_suspensions s
    where s.user_id = p_user_id and s.state = 'active'
  );

  perform public._aani_admin_write_audit(
    'delete_user', 'user', p_user_id,
    coalesce(nullif(btrim(p_reason), ''), 'admin deletion'), 'ok',
    'phase', 'anonymized', true);

  return jsonb_build_object(
    'ok', true,
    'user_id', p_user_id,
    'previous_username', v_old_username,
    'phase', 'anonymized',
    'pending_auth_deletion', true
  );
end;
$$;

-- المرحلة 2: يؤكدها الخادم بعد إزالة سجل الدخول عبر Admin API.
-- لا تُسجَّل النجاح إن كان الحساب ما زال موجوداً في auth.users.
create or replace function public.aani_admin_delete_user_finalize(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exists boolean;
begin
  perform public._aani_admin_require('admin.users.delete');

  if p_user_id is null then
    raise exception 'target user required' using errcode = '22023';
  end if;

  select exists (select 1 from auth.users u where u.id = p_user_id) into v_exists;

  if v_exists then
    perform public._aani_admin_write_audit(
      'delete_user_finalize', 'user', p_user_id,
      'auth user still present', 'error', null, null, true);
    return jsonb_build_object('ok', false, 'error', 'auth user still present');
  end if;

  perform public._aani_admin_write_audit(
    'delete_user_finalize', 'user', p_user_id,
    'auth user removed via admin api', 'ok', null, null, true);

  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'deleted', true);
end;
$$;

revoke all on function public.aani_admin_delete_user(uuid, text, text) from public, anon;
revoke all on function public.aani_admin_delete_user_finalize(uuid) from public, anon;
grant execute on function public.aani_admin_delete_user(uuid, text, text) to authenticated;
grant execute on function public.aani_admin_delete_user_finalize(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 4) قائمة المستخدمين وبيانات المستخدم: إرجاع is_verified الحقيقي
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
      p.is_verified,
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
    'country', null,
    'lastSignInAt', nullif(v_auth ->> 'last_sign_in_at', ''),
    'ipAddress', null,
    'devices', v_devices,
    'suspension', v_suspension,
    'isDeactivated', (v_profile ->> 'is_deactivated') = 'true',
    'verified', coalesce((v_profile ->> 'is_verified') = 'true', false)
  );
end;
$$;

revoke all on function public.aani_admin_list_users(text, integer, integer) from public, anon;
revoke all on function public.aani_admin_user_details(uuid) from public, anon;
grant execute on function public.aani_admin_list_users(text, integer, integer) to authenticated;
grant execute on function public.aani_admin_user_details(uuid) to authenticated;

commit;
