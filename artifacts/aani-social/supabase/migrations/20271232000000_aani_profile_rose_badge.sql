-- =====================================================================
-- Aani Social — وسام الوردة (Rose Badge): التخزين + صلاحيات العميل + إجراء إداري
-- الإصدار: 20271232000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على مشروع Supabase الإنتاجي من هذه المهمة.
-- يعتمد على 20271201000000 (RBAC) و20271201000001 (الإجراءات وسجل التدقيق)
-- و20271201000005 (نمط منح الأعمدة وحارس العمود).
--
-- 1) أعمدة الوسام في public.profiles:
--      rose_badge_enabled boolean not null default false
--      rose_badge_x       numeric  — مركز الوردة أفقياً، نسبة من مساحة الرأس (0..100)
--      rose_badge_y       numeric  — مركز الوردة عمودياً، نسبة من مساحة الرأس (0..100)
--      rose_badge_scale   numeric not null default 1   (0.6..2.2)
--    * الحالة الافتراضية عدم الامتلاك (default false + not null).
--    * x/y فارغان = الموضع الافتراضي بجانب الاسم بعد شارة التوثيق، فتُحفظ
--      إحداثيات نسبية فقط بعد أن يحرّك صاحب الحساب وردته.
--    * الإحداثيات نسبية إلى مساحة رأس الملف (النسب تُحفظ لا البكسل)، فمكان
--      الوردة لا يتغيّر خطأً بين أحجام الشاشات.
--    * قيود CHECK تمنع القيم الخارجة عن مساحة العرض (0..100 و0.6..2.2).
--    * الحالة لا تتغيّر إلا من إجراء إداري خادمي: لا منح UPDATE على
--      rose_badge_enabled لأي دور عميل، ومعه حارس BEFORE INSERT/UPDATE يرفض
--      أي تغيير من جلسة عميل (current_user ≠ مالك الدوال).
--    * صاحب الحساب يكتب الإحداثيات والحجم لصفّه وحده: منح UPDATE على
--      (rose_badge_x, rose_badge_y, rose_badge_scale) لـauthenticated فقط،
--      وسياسة RLS القائمة "Users can update their own profile" تحصر الصف.
--    * لا منح UPDATE على مستوى جدول profiles، ولا أعمدة أخرى تُمسّ.
--
-- 2) الإجراء الإداري: aani_admin_grant_rose_badge / aani_admin_revoke_rose_badge
--    * الصلاحية admin.users.manage عبر آلية الصلاحيات الحالية (_aani_admin_require).
--    * الهوية من auth.uid() حصراً، لا من قيمة يرسلها العميل.
--    * الحسابات المحمية (المالية/الإدارية/الرسمية) لا تُغيَّر حالتها دون سياسة
--      معتمدة → رفض صريح 42501، كما في التوثيق والحذف.
--    * سبب إلزامي، وتدقيق كامل (المسؤول، الهدف، العملية، النتيجة) في المعاملة.
--    * idempotent: تكرار العملية يعيد changed=false ويُسجَّل بلا تغيير.
--    * الاستجابة تحمل حالة الوسام الفعلية من الخادم بعد التنفيذ.
--
-- 3) قراءة حالة الوسام للوحة: aani_admin_rose_badge_state
--    * نفس الصلاحية، قراءة فقط، وتُعيد الحالة الفعلية من العمود وحده.
--
-- 4) هذا الترحيل لا يمسّ بيانات المستخدمين: لا UPDATE ولا DELETE على الصفوف،
--    ولا إعادة ضبط أي عمود قائم، ولا حذف أي عمود.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0) شرط مسبق واضح بدل فشل غامض
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'apply the profiles schema before 20271232000000';
  end if;
  if to_regprocedure('public._aani_admin_require(text)') is null
     or to_regprocedure('public._aani_admin_is_protected(uuid)') is null
     or to_regprocedure('public._aani_admin_write_audit(text,text,uuid,text,text,text,text,boolean)') is null
     or to_regclass('public.aani_admin_audit_log') is null then
    raise exception 'apply 20271201000000 and 20271201000001 before 20271232000000';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) أعمدة الوسام + قيود المدى
-- ---------------------------------------------------------------------
alter table public.profiles
  add column if not exists rose_badge_enabled boolean not null default false;

alter table public.profiles
  add column if not exists rose_badge_x numeric(6, 3);

alter table public.profiles
  add column if not exists rose_badge_y numeric(6, 3);

alter table public.profiles
  add column if not exists rose_badge_scale numeric(4, 3) not null default 1;

comment on column public.profiles.rose_badge_enabled is
  'Rose badge ownership flag. Written only by the admin RPCs (aani_admin_grant_rose_badge / aani_admin_revoke_rose_badge). Never client-writable.';
comment on column public.profiles.rose_badge_x is
  'Rose badge centre on the horizontal axis, as a percentage of the profile header area (0..100). NULL = the default placement after the name.';
comment on column public.profiles.rose_badge_y is
  'Rose badge centre on the vertical axis, as a percentage of the profile header area (0..100). NULL = the default placement after the name.';
comment on column public.profiles.rose_badge_scale is
  'Rose badge zoom factor applied to the badge size (0.6..2.2). Never distorts the aspect ratio.';

-- القيود تُضاف مرة واحدة (إعادة التطبيق لا تُفشل الترحيل).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'aani_profiles_rose_badge_x_range'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint aani_profiles_rose_badge_x_range
      check (rose_badge_x is null or (rose_badge_x >= 0 and rose_badge_x <= 100));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'aani_profiles_rose_badge_y_range'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint aani_profiles_rose_badge_y_range
      check (rose_badge_y is null or (rose_badge_y >= 0 and rose_badge_y <= 100));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'aani_profiles_rose_badge_scale_range'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint aani_profiles_rose_badge_scale_range
      check (rose_badge_scale >= 0.6 and rose_badge_scale <= 2.2);
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) القراءة: تُضاف إلى منح الأعمدة القائم (لا تُوسَّع منح الجدول)
-- ---------------------------------------------------------------------
grant select (rose_badge_enabled, rose_badge_x, rose_badge_y, rose_badge_scale)
  on table public.profiles to authenticated;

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
    execute 'grant select (rose_badge_x, rose_badge_y, rose_badge_scale) on table public.profiles to anon';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) الكتابة: الإحداثيات والحجم لصاحب الحساب وحده، والحالة لا تُكتب أبداً
-- ---------------------------------------------------------------------
-- anon لا يكتب profiles إطلاقاً (ولا حتى الإحداثيات).
revoke update on table public.profiles from anon;

-- تُسحب الكتابة على أعمدة الوسام من الدورين القائمين أولاً (إعادة تطبيق آمنة)،
-- ثم يُعاد منح الإحداثيات والحجم لـauthenticated وحده.
revoke update (rose_badge_enabled, rose_badge_x, rose_badge_y, rose_badge_scale)
  on table public.profiles from anon, authenticated;

grant update (rose_badge_x, rose_badge_y, rose_badge_scale)
  on table public.profiles to authenticated;

-- حارس العمود: SECURITY INVOKER صراحةً.
-- المهم: دور المستدعي الفعلي هو ما يُفحص. في دالة definer يصبح current_user
-- مالك الدالة (postgres) فيمرّ الفحص دائماً — لذلك لا يجوز أن تكون definer.
-- مع INVOKER: تحديث مباشر من العميل يرى current_user = authenticated فيُرفض،
-- بينما استدعاء RPC إداري (security definer خاصته) يرى current_user = postgres.
create or replace function public.aani_guard_rose_badge_flag()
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
    if coalesce(new.rose_badge_enabled, false) and not v_trusted then
      raise exception 'rose badge ownership is admin-only' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.rose_badge_enabled is distinct from old.rose_badge_enabled and not v_trusted then
    raise exception 'rose badge ownership is admin-only' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.aani_guard_rose_badge_flag() from public, anon, authenticated;

drop trigger if exists aani_guard_rose_badge_flag on public.profiles;
create trigger aani_guard_rose_badge_flag
  before insert or update of rose_badge_enabled on public.profiles
  for each row execute function public.aani_guard_rose_badge_flag();

-- ---------------------------------------------------------------------
-- 4) الإجراء الإداري: منح / سحب (خادمي فقط، مُدقَّق، idempotent)
-- ---------------------------------------------------------------------
create or replace function public._aani_admin_set_rose_badge(
  p_user_id uuid,
  p_enabled boolean,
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
  v_action text := case when p_enabled then 'grant_rose_badge' else 'revoke_rose_badge' end;
begin
  perform public._aani_admin_require('admin.users.manage');

  if p_user_id is null then
    raise exception 'target user required' using errcode = '22023';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'reason required' using errcode = '22023';
  end if;
  -- الحسابات المحمية: لا تغيير حالتها دون سياسة معتمدة (كما في التوثيق والحذف).
  if public._aani_admin_is_protected(p_user_id) then
    raise exception 'protected account: rose badge changes require an approved policy'
      using errcode = '42501';
  end if;

  select p.rose_badge_enabled into v_old
  from public.profiles p
  where p.id = p_user_id
  for update;
  if not found then
    raise exception 'user not found' using errcode = 'P0002';
  end if;

  if v_old is distinct from p_enabled then
    -- الحالة وحدها تتغيّر هنا. إحداثيات صاحب الحساب وحجمه لا تُمسّ، فلا يفقد
    -- ترتيبه إن مُنح الوسام مرة أخرى.
    update public.profiles
      set rose_badge_enabled = p_enabled
      where id = p_user_id;
    v_changed := true;
  end if;

  perform public._aani_admin_write_audit(
    v_action, 'user', p_user_id, btrim(p_reason), 'ok',
    'changed', case when v_changed then 'true' else 'false' end, true);

  return jsonb_build_object(
    'ok', true,
    'user_id', p_user_id,
    'rose_badge_enabled', p_enabled,
    'changed', v_changed
  );
end;
$$;

create or replace function public.aani_admin_grant_rose_badge(p_user_id uuid, p_reason text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public._aani_admin_set_rose_badge(p_user_id, true, p_reason);
$$;

create or replace function public.aani_admin_revoke_rose_badge(p_user_id uuid, p_reason text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public._aani_admin_set_rose_badge(p_user_id, false, p_reason);
$$;

revoke all on function public._aani_admin_set_rose_badge(uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.aani_admin_grant_rose_badge(uuid, text) from public, anon;
revoke all on function public.aani_admin_revoke_rose_badge(uuid, text) from public, anon;
grant execute on function public.aani_admin_grant_rose_badge(uuid, text) to authenticated;
grant execute on function public.aani_admin_revoke_rose_badge(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 5) قراءة الحالة الفعلية للوحة (تحدّد الزر: منح أو سحب)
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_rose_badge_state(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
begin
  perform public._aani_admin_require('admin.users.manage');

  if p_user_id is null then
    raise exception 'target user required' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'enabled', coalesce(p.rose_badge_enabled, false),
    'x', p.rose_badge_x,
    'y', p.rose_badge_y,
    'scale', p.rose_badge_scale
  ) into v_row
  from public.profiles p
  where p.id = p_user_id;

  if v_row is null then
    raise exception 'user not found' using errcode = 'P0002';
  end if;

  return jsonb_build_object('ok', true, 'user_id', p_user_id) || v_row;
end;
$$;

revoke all on function public.aani_admin_rose_badge_state(uuid) from public, anon;
grant execute on function public.aani_admin_rose_badge_state(uuid) to authenticated;

commit;
