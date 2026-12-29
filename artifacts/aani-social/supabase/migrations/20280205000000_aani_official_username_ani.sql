-- =====================================================================
-- Aani Social — اسم الحساب الرسمي ani: استثناء واحد للحساب الرسمي الموثوق
-- الإصدار: 20280205000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- يعتمد على 20280203000000_aani_username_reserved_and_admin_grant (الحارس
-- والمزامنة والمنح) وعلى 20271201000000_aani_admin_panel_rbac (جدول
-- aani_admin_accounts الذي يحمل نطاق official).
--
-- ما يفعله هذا الترحيل (ولا شيء غيره):
--   1) يعرّف اسم الحساب الرسمي 'ani' خارج قائمة الأسماء المميزة الـ36
--      وخارج القوائم المحمية (A/B/C): لا تتغير أي قائمة ولا أي اسم آخر.
--   2) الحساب الموثوق الوحيد الذي يملكه هو الحساب ذو النطاق 'official' في
--      aani_admin_accounts (المصدر الخادمي المعتمد للأدوار).
--   3) سجل ani الحالي لا يُمسّ إن كان claimed: لا حذف ولا تحويل إلى available
--      ولا تغيير مالك. إن لم يكن له صف يُنشأ reserved دائماً.
--   4) المستخدم العادي لا يطالب به ولا يكتبه عبر REST ولا يراه متاحاً، وعند
--      تركه من صاحبه أو حذف الحساب يبقى reserved ولا يعود available أبداً.
--   5) المنح الإداري يقبل 'ani' للحساب الرسمي وحده، وقائمة الـ36 تبقى 36.
--
-- ملاحظة: نقل ملكية ani من حساب قائم إلى آخر لا يُنفَّذ هنا؛ الحساب الحالي
-- يبقى مالكه كما هو حتى مراجعة هويته وموافقة صريحة.
-- =====================================================================

begin;

-- =====================================================================
-- 1) اسم الحساب الرسمي ونطاق الحساب الرسمي (خادميان، بلا وصول للعميل)
-- =====================================================================
create or replace function public._aani_username_official_account_names()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['ani']::text[];
$$;

create or replace function public._aani_username_is_official_account_name(p_username text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    public.aani_normalize_username(p_username) = any (public._aani_username_official_account_names()),
    false);
$$;

-- الحساب الرسمي الموثوق: نطاق official في جدول الأدوار الخادمي وحده.
create or replace function public._aani_username_account_is_official(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    exists (
      select 1
      from public.aani_admin_accounts as account
      where account.user_id = p_user_id
        and account.capability = 'official'
    ),
    false);
$$;

revoke all on function public._aani_username_official_account_names() from public, anon, authenticated;
revoke all on function public._aani_username_is_official_account_name(text) from public, anon, authenticated;
revoke all on function public._aani_username_account_is_official(uuid) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public._aani_username_official_account_names() to service_role';
    execute 'grant execute on function public._aani_username_is_official_account_name(text) to service_role';
    execute 'grant execute on function public._aani_username_account_is_official(uuid) to service_role';
  end if;
end $$;

-- =====================================================================
-- 2) تسجيل ani في السجل نفسه: reserved إن غاب، وبلا مساس بالصف المملوك
-- =====================================================================
insert into public.username_registry (username, state, user_id, actor_kind, reason)
values ('ani', 'reserved', null, 'system', 'official account username reserved')
on conflict (username) do nothing;

-- إن كان الصف available (لا claimed) يُثبَّت reserved؛ المملوك والحالة
-- الأخرى (reserved/blocked) تبقى كما هي.
with converted as (
  update public.username_registry
  set state = 'reserved',
      user_id = null,
      reserved_until = null,
      updated_at = now()
  where username = 'ani'
    and state = 'available'
  returning username
)
insert into public.username_registry_audit
  (username, previous_state, new_state, actor_kind, reason)
select username, 'available', 'reserved', 'system', 'official account username reserved'
from converted;

-- =====================================================================
-- 3) الحارس: اسم الحساب الرسمي للحساب الرسمي وحده
-- =====================================================================
create or replace function public.aani_profiles_username_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  candidate text := public.aani_normalize_username(new.username);
  v_previous text;
  registry public.username_registry%rowtype;
begin
  if new.username is null then
    return new;
  end if;

  if candidate is null then
    raise exception 'invalid_username' using errcode = '22023';
  end if;

  new.username := candidate;

  -- قفل الاسم القديم والجديد (بترتيب ثابت) قبل أي فحص أو تحديث، حتى لا يتسابق
  -- UPDATE مباشر عبر REST مع الحجز اليدوي أو المطالبة أو المنح على الاسم نفسه.
  if tg_op = 'UPDATE' then
    v_previous := public.aani_normalize_username(old.username);
  end if;
  perform public._aani_username_lock_pair(v_previous, candidate);

  -- إعادة حفظ الاسم نفسه: لا مطالبة جديدة، فلا يُقفل الملف بسبب حجز لاحق.
  if tg_op = 'UPDATE' and old.username is not distinct from new.username then
    return new;
  end if;

  -- المسار الإداري الموثوق: سياق مكتوب في نفس المعاملة من دالة المنح وحدها.
  -- الجدول بلا صلاحيات لأي دور عميل، فلا يستطيع مستخدم عادي إنشاء سياق.
  if exists (
    select 1
    from public.aani_username_grant_context as ctx
    where ctx.txid = pg_catalog.txid_current()
      and ctx.user_id = new.id
      and ctx.username = new.username
  ) then
    return new;
  end if;

  -- اسم الحساب الرسمي ('ani'): للحساب الرسمي الموثوق وحده، ويبقى محجوزاً عن
  -- أي مستخدم عادي؛ لا يدخل قائمة الأسماء المميزة ولا القوائم المحمية.
  if public._aani_username_is_official_account_name(candidate) then
    if not public._aani_username_account_is_official(new.id) then
      raise exception 'username reserved' using errcode = '42501';
    end if;
    select * into registry from public.username_registry where username = candidate;
    if found then
      if registry.state = 'blocked' then
        raise exception 'username blocked' using errcode = '42501';
      end if;
      if registry.state = 'claimed'
         and registry.user_id is not null
         and registry.user_id <> new.id then
        raise exception 'username already claimed' using errcode = '23505';
      end if;
    end if;
    return new;
  end if;

  -- القوائم المحمية الخادمية: الاسم غير متاح للمستخدمين، والسبب لا يُرسل للعميل.
  if public._aani_username_is_protected(candidate) then
    raise exception 'username reserved' using errcode = '42501';
  end if;

  select * into registry from public.username_registry where username = candidate;
  if found then
    if registry.state = 'blocked' then
      raise exception 'username blocked' using errcode = '42501';
    end if;
    if registry.state = 'reserved'
       and (registry.reserved_until is null or registry.reserved_until > now()) then
      raise exception 'username reserved' using errcode = '42501';
    end if;
    if registry.state = 'claimed'
       and registry.user_id is not null
       and registry.user_id <> new.id then
      raise exception 'username already claimed' using errcode = '23505';
    end if;
  end if;

  return new;
end;
$$;

-- =====================================================================
-- 4) المزامنة: عند ترك ani أو تغيير الاسم يبقى reserved لا available
-- =====================================================================
create or replace function public.aani_profiles_username_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_name text;
  v_actor uuid;
  v_actor_kind text := 'system';
  v_reason text := 'username claimed';
  v_context public.aani_username_grant_context%rowtype;
  v_released_state text;
  v_release_reason text;
  v_previous_state text;
  v_previous_owner uuid;
  v_already_owned boolean := false;
begin
  if tg_op = 'UPDATE' then
    previous_name := public.aani_normalize_username(old.username);
  end if;

  select * into v_context
  from public.aani_username_grant_context as ctx
  where ctx.txid = pg_catalog.txid_current()
    and ctx.user_id = new.id
    and ctx.username = new.username;

  if found then
    v_actor := coalesce(v_context.actor_id, auth.uid());
    v_actor_kind := 'admin';
    v_reason := coalesce(nullif(btrim(coalesce(v_context.reason, '')), ''), 'admin username grant');
  else
    v_actor := new.id;
  end if;

  if previous_name is not null and previous_name <> new.username then
    -- الاسم المميز واسم الحساب الرسمي يبقيان محجوزين دائماً ولا يعودان available أبداً.
    v_released_state := case
      when previous_name = any (public._aani_username_premium_names())
        or public._aani_username_is_official_account_name(previous_name) then 'reserved'
      else 'available'
    end;
    v_release_reason := case
      when v_actor_kind = 'admin'
        then 'username released by rename: ' || v_reason
      else 'username released by rename'
    end;

    update public.username_registry
    set state = v_released_state,
        user_id = null,
        reserved_until = null,
        actor_id = v_actor,
        actor_kind = v_actor_kind,
        reason = v_release_reason,
        updated_at = now()
    where username = previous_name and state = 'claimed' and user_id = new.id;
    if found then
      insert into public.username_registry_audit
        (username, previous_state, new_state, previous_user_id, actor_id, actor_kind, reason)
      values
        (previous_name, 'claimed', v_released_state, new.id, v_actor, v_actor_kind,
         v_release_reason);
    end if;
  end if;

  -- صف الاسم الجديد (إن وُجد) يُقرأ مقفولاً: إعادة حفظ الاسم المملوك حالياً لنفس
  -- الحساب ليست انتقالاً جديداً فلا تُنتج سجلاً مكرراً. أما أي انتقال حقيقي إلى
  -- claimed — بما فيه إعادة منح اسم سبق لهذا الحساب امتلاكه ثم فقده — فيُسجَّل
  -- دائماً سجلاً جديداً، بلا الاعتماد على وجود سجل تاريخي سابق.
  select state, user_id into v_previous_state, v_previous_owner
  from public.username_registry
  where username = new.username
  for update;

  if v_previous_state = 'claimed' and v_previous_owner = new.id then
    v_already_owned := true;
  end if;

  if not v_already_owned then
    insert into public.username_registry (username, state, user_id, actor_id, actor_kind, reason)
    values (new.username, 'claimed', new.id, v_actor, v_actor_kind, v_reason)
    on conflict (username) do update
      set state = 'claimed',
          user_id = excluded.user_id,
          reserved_until = null,
          actor_id = excluded.actor_id,
          actor_kind = excluded.actor_kind,
          reason = excluded.reason,
          updated_at = now();

    insert into public.username_registry_audit
      (username, previous_state, new_state, previous_user_id, new_user_id, actor_id, actor_kind, reason)
    values
      (new.username, v_previous_state, 'claimed', v_previous_owner, new.id, v_actor, v_actor_kind, v_reason);
  end if;

  return null;
end;
$$;

-- =====================================================================
-- 5) الحالة: ani محجوز عن المستخدم العادي ومتاح للحساب الرسمي وحده
-- =====================================================================
create or replace function public.aani_username_status(p_username text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  candidate text := public.aani_normalize_username(p_username);
  registry public.username_registry%rowtype;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if candidate is null then
    return 'invalid';
  end if;

  -- إعادة حفظ الاسم الحالي لصاحبه تبقى self (حتى لو كان محمياً أو مميزاً).
  if exists (
    select 1 from public.profiles where username = candidate and id = caller
  ) then
    return 'self';
  end if;

  -- اسم الحساب الرسمي يبقى محجوزاً/مأخوذاً لكل مستخدم عادي، ومتاحاً للحساب الرسمي.
  if public._aani_username_is_official_account_name(candidate)
     and not public._aani_username_account_is_official(caller) then
    if exists (
      select 1 from public.username_registry
      where username = candidate and state = 'claimed'
    ) then
      return 'claimed';
    end if;
    return 'reserved';
  end if;

  -- القوائم المحمية الخادمية: تُعرض كغير متاحة بلا كشف الفئة أو السبب.
  if public._aani_username_is_protected(candidate) then
    return 'reserved';
  end if;

  select * into registry from public.username_registry where username = candidate;
  if found then
    if registry.state = 'blocked' then
      return 'blocked';
    end if;
    if registry.state = 'reserved'
       and (registry.reserved_until is null or registry.reserved_until > now()) then
      if not (
        public._aani_username_is_official_account_name(candidate)
        and public._aani_username_account_is_official(caller)
      ) then
        return 'reserved';
      end if;
    end if;
    if registry.state = 'claimed' then
      return case
        when registry.user_id is not distinct from caller then 'self'
        else 'claimed'
      end;
    end if;
  end if;

  -- اسم موجود في الملفات بلا سجل (قبل التهيئة أو صف طارئ): مأخوذ لغيره.
  if exists (
    select 1 from public.profiles where username = candidate and id <> caller
  ) then
    return 'claimed';
  end if;

  return 'available';
end;
$$;

-- =====================================================================
-- 6) المطالبة: الحساب الرسمي وحده يستطيع أخذ ani
-- =====================================================================
create or replace function public.aani_claim_username(p_username text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  candidate text := public.aani_normalize_username(p_username);
  registry public.username_registry%rowtype;
  v_previous text;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if candidate is null then
    raise exception 'invalid_username' using errcode = '22023';
  end if;

  -- ترتيب الأقفال الموحّد: قفل صف المستخدم في profiles أولاً، ثم قراءة اسمه
  -- الحالي من الصف المقفول، ثم أقفال advisory للاسمين القديم والجديد بترتيب
  -- ثابت، ثم أقفال صفوف username_registry. كل المسارات تتبع الترتيب نفسه.
  select username into v_previous
  from public.profiles
  where id = caller
  for update;
  if not found then
    raise exception 'profile row missing' using errcode = 'P0002';
  end if;

  perform public._aani_username_lock_pair(v_previous, candidate);

  -- القوائم المحمية: لا مطالبة بها لمستخدم، ومالكها الحالي يحتفظ بها.
  if public._aani_username_is_protected(candidate)
     and not exists (
       select 1 from public.profiles where username = candidate and id = caller
     ) then
    raise exception 'username reserved' using errcode = '42501';
  end if;

  -- اسم الحساب الرسمي للحساب الرسمي الموثوق وحده.
  if public._aani_username_is_official_account_name(candidate)
     and not public._aani_username_account_is_official(caller) then
    raise exception 'username reserved' using errcode = '42501';
  end if;

  -- قفل السجل إن وُجد: يمنع حجزين متزامنين لنفس الاسم.
  select * into registry from public.username_registry where username = candidate for update;
  if found then
    if registry.state = 'blocked' then
      raise exception 'username blocked' using errcode = '42501';
    end if;
    if registry.state = 'reserved'
       and (registry.reserved_until is null or registry.reserved_until > now()) then
      if not (
        public._aani_username_is_official_account_name(candidate)
        and public._aani_username_account_is_official(caller)
      ) then
        raise exception 'username reserved' using errcode = '42501';
      end if;
    end if;
    if registry.state = 'claimed'
       and registry.user_id is not null
       and registry.user_id <> caller then
      raise exception 'username already claimed' using errcode = '23505';
    end if;
  end if;

  if exists (
    select 1 from public.profiles where username = candidate and id <> caller
  ) then
    raise exception 'username already claimed' using errcode = '23505';
  end if;

  update public.profiles set username = candidate where id = caller;
  return candidate;
end;
$$;

-- =====================================================================
-- 7) حذف الحساب: ani يبقى reserved ولا يُحرَّر إلى available
-- =====================================================================
create or replace function public.aani_retain_premium_username_on_account_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  retained text;
  v_registry public.username_registry%rowtype;
begin
  -- ترتيب الأقفال الموحّد: قفل صف الحساب في profiles أولاً ثم قراءة اسمه من
  -- الصف المقفول، ثم advisory lock للاسم، ثم إعادة قراءة سجل الاسم بعد القفل.
  select * into v_profile
  from public.profiles
  where id = old.id
  for update;
  if not found or v_profile.username is null then
    return old;
  end if;

  retained := public.aani_normalize_username(v_profile.username);
  if retained is null
     or not (
       retained = any (public._aani_username_premium_names())
       or public._aani_username_is_official_account_name(retained)
     ) then
    -- الأسماء العادية تبقى على سلوك الحذف الحالي (CASCADE) بلا تعديل.
    return old;
  end if;

  perform public._aani_username_lock_name(retained);

  select * into v_registry
  from public.username_registry
  where username = retained
  for update;
  if not found
     or v_registry.state <> 'claimed'
     or v_registry.user_id is distinct from old.id then
    -- سبق لمشغّل تغيير الاسم تحرير الاسم أو تغيّرت ملكيته: لا حدث جديد.
    return old;
  end if;

  update public.username_registry
  set state = 'reserved',
      user_id = null,
      reserved_until = null,
      actor_id = null,
      actor_kind = 'system',
      reason = 'premium username retained after account deletion',
      updated_at = now()
  where username = retained
    and state = 'claimed'
    and user_id = old.id;
  if found then
    insert into public.username_registry_audit
      (username, previous_state, new_state, previous_user_id, new_user_id, actor_kind, reason)
    values
      (retained, 'claimed', 'reserved', old.id, null, 'system',
       'premium username retained after account deletion');
  end if;
  return old;
end;
$$;

-- =====================================================================
-- 8) المنح الإداري: يقبل ani للحساب الرسمي وحده، وقائمة الـ36 بلا تغيير
-- =====================================================================
create or replace function public.aani_admin_grant_premium_username(
  p_username text,
  p_target_username text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := auth.uid();
  v_name text := public.aani_normalize_username(p_username);
  v_target_name text := public.aani_normalize_username(p_target_username);
  v_reason text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'منح اسم مستخدم مميز');
  v_registry public.username_registry%rowtype;
  v_target public.profiles%rowtype;
  v_previous text;
begin
  perform public._aani_admin_require('admin.users.manage');
  if v_admin is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if v_name is null then
    return jsonb_build_object('ok', false, 'error', 'هذا الاسم ليس من الأسماء المميزة.');
  end if;
  if not (v_name = any (public._aani_username_premium_names()))
     and not public._aani_username_is_official_account_name(v_name) then
    return jsonb_build_object('ok', false, 'error', 'هذا الاسم ليس من الأسماء المميزة.');
  end if;
  if v_target_name is null then
    return jsonb_build_object('ok', false, 'error', 'اسم المستخدم المستهدف غير صالح.');
  end if;

  -- البحث عن الحساب المستهدف ثم قفل صف الحساب في profiles أولاً (قبل أي قفل
  -- advisory)، وإعادة قراءة اسمه من الصف المقفول ومقارنته بالاسم المطلوب بعد
  -- التطبيع. إن تغيّر الاسم قبل الحصول على القفل تُرفض العملية برسالة آمنة فلا
  -- يُمنح الاسم لحساب تغيّر اسمه.
  select * into v_target
  from public.profiles
  where username = v_target_name;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'لا يوجد حساب بهذا اسم المستخدم.');
  end if;

  select * into v_target
  from public.profiles
  where id = v_target.id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'لا يوجد حساب بهذا اسم المستخدم.');
  end if;

  if not exists (select 1 from auth.users where id = v_target.id) then
    return jsonb_build_object('ok', false, 'error', 'لا يوجد حساب بهذا اسم المستخدم.');
  end if;

  if public.aani_normalize_username(v_target.username) is distinct from v_target_name then
    return jsonb_build_object('ok', false, 'error', 'تغيّر اسم المستخدم المستهدف أثناء العملية، أعد المحاولة.');
  end if;

  -- استثناء ani الوحيد: لا يُمنح إلا لحساب له نطاق official الخادمي.
  if public._aani_username_is_official_account_name(v_name)
     and not public._aani_username_account_is_official(v_target.id) then
    return jsonb_build_object('ok', false, 'error', 'هذا الاسم الرسمي مخصص للحساب الرسمي.');
  end if;

  -- بعد قفل الحساب: أقفال advisory للاسم المميز واسم الحساب (بترتيب ثابت)، ثم
  -- أقفال صفوف username_registry.
  perform public._aani_username_lock_pair(v_name, v_target_name);

  -- صف الاسم مضمون من الترحيل؛ يُنشأ احتياطاً إن غاب ثم يُقفل.
  insert into public.username_registry (username, state, user_id, actor_kind, reason)
  values (
    v_name,
    'reserved',
    null,
    'system',
    case
      when public._aani_username_is_official_account_name(v_name)
        then 'official account username reserved'
      else 'premium username reserved'
    end
  )
  on conflict (username) do nothing;

  select * into v_registry
  from public.username_registry
  where username = v_name
  for update;

  -- idempotent: الاسم ممنوح للهدف نفسه بالفعل، فلا تدقيق مكرر ولا تغيير.
  if v_registry.state = 'claimed'
     and v_registry.user_id = v_target.id
     and public.aani_normalize_username(v_target.username) = v_name then
    return jsonb_build_object(
      'ok', true,
      'username', v_name,
      'targetUsername', v_target.username,
      'previousUsername', v_target.username,
      'changed', false);
  end if;

  if v_registry.state = 'claimed'
     and v_registry.user_id is not null
     and v_registry.user_id <> v_target.id then
    return jsonb_build_object('ok', false, 'error', 'هذا الاسم المميز ممنوح لحساب آخر.');
  end if;

  if exists (
    select 1 from public.username_registry as other
    where other.user_id = v_target.id
      and other.state = 'claimed'
      and other.username <> v_name
      and other.username = any (public._aani_username_premium_names())
  ) then
    return jsonb_build_object('ok', false, 'error', 'هذا الحساب يملك اسماً مميزاً آخر.');
  end if;

  v_previous := v_target.username;

  insert into public.aani_username_grant_context (txid, username, user_id, actor_id, reason)
  values (pg_catalog.txid_current(), v_name, v_target.id, v_admin, v_reason)
  on conflict (txid, username) do update
    set user_id = excluded.user_id,
        actor_id = excluded.actor_id,
        reason = excluded.reason;

  begin
    update public.profiles
    set username = v_name,
        updated_at = now()
    where id = v_target.id;
  exception
    when others then
      delete from public.aani_username_grant_context
      where txid = pg_catalog.txid_current() and username = v_name;
      raise;
  end;

  delete from public.aani_username_grant_context
  where txid = pg_catalog.txid_current() and username = v_name;

  perform public._aani_admin_write_audit(
    'grant_premium_username', 'user', v_target.id, v_reason,
    'ok', 'username', v_name, true);

  return jsonb_build_object(
    'ok', true,
    'username', v_name,
    'targetUsername', v_name,
    'previousUsername', v_previous,
    'changed', true);
end;
$$;

-- تأكيد أن قائمة الأسماء المميزة العامة لم تتغير: 36 اسماً وحده.
do $$
begin
  if cardinality(public._aani_username_premium_names()) <> 36 then
    raise exception 'ASSERT: the premium list must stay exactly 36 names';
  end if;
  if public._aani_username_is_premium('ani') then
    raise exception 'ASSERT: ani must not become a general premium name';
  end if;
  if public._aani_username_is_protected('ani') then
    raise exception 'ASSERT: ani must not be added to the protected lists';
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
