-- =====================================================================
-- Aani Social — منح الحجوزات الإدارية اليدوية من قسم «اليوزرات»
-- الإصدار: 20280212000001
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- الإصدار 20280212000000 مأخوذ بترحيل آخر في main (إعادة تعيين سجل التدقيق)،
-- فهذا الترحيل يحمل إصداراً فريداً 20280212000001 بلا تغيير في سلوكه.
--
-- يعتمد على:
--   * 20280203000000_aani_username_reserved_and_admin_grant (السجل والتدقيق
--     والحارس والمزامنة وسياق المنح)
--   * 20280205000000_aani_official_username_ani (تعريف المنح الحالي)
--   * 20280210000000_aani_admin_reserved_usernames_list (قائمة اليوزرات)
--
-- ما يفعله هذا الترحيل (ولا شيء غيره):
--   1) مساعدان خادميان (بلا وصول للعميل):
--        _aani_username_manual_reservation_grantable(username) → boolean
--        _aani_username_manual_reservation_owner(username) → uuid | null
--      يثبتان أن الاسم «حجز إداري يدوي حقيقي» من username_registry الحالي
--      ومن username_registry_audit التاريخي معاً، لا من مجرد وجود صف reserved.
--      وإثبات المالك يفحص تسلسل الأحداث: آخر حدث هو الانتقال إلى claimed من
--      reserved بواسطة الإدارة للحساب نفسه، والحدث الذي يسبقه مباشرة هو حجز
--      إداري يدوي موثّق، مع تطابق username_registry مع profiles.
--   2) يعيد تعريف aani_admin_grant_premium_username بالسلوك نفسه للأسماء
--      المميزة الـ36 واسم الحساب الرسمي، ويضيف مساراً منفصلاً للحجز الإداري
--      اليدوي الموثّق وحده. القوائم المحمية A/B/C تبقى مرفوضة، والمملوك
--      لحساب آخر مرفوض، والحساب الذي يملك اسماً مميزاً آخر مرفوض، وكل الأقفال
--      وسياق المنح (txid_current) وتنظيفه والتدقيق ومشغّلات الحارس والمزامنة
--      تبقى كما هي.
--      وبعد قفل صف username_registry يُعاد إثبات الحجز من الصف المقفول نفسه
--      (لا من نتيجة تحقق سابقة للقفل)، فتُمحى سباقات تغيّر الحالة، وتُدعم
--      إعادة المحاولة الآمنة (changed=false) إذا كان الحجز اليدوي نفسه ممنوحاً
--      للحساب المستهدف بموجب إثبات المالك التاريخي.
--   3) يعيد تعريف aani_admin_premium_usernames: الأسماء المميزة الـ36 أولاً
--      ثم الحجوزات اليدوية. الحجز غير الممنوح: granted=false وownerUsername=null.
--      والممنوح لصاحبه: granted=true وownerUsername=username المالك الحالي.
--      العدّادات كما هي حرفياً: total = 36 + الحجوزات المعروضة،
--      granted = الممنوح من الأسماء المميزة الـ36 فقط، available = 36 - granted.
--
-- لا يُعدَّل أي ترحيل سابق، ولا aani_claim_username، ولا أي صف قائم، ولا
-- يُمنح أي حساب صلاحية إدارية جديدة.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة صريحة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public._aani_admin_require(text)') is null then
    raise exception 'apply admin panel migrations first: _aani_admin_require missing';
  end if;
  if to_regprocedure('public._aani_admin_write_audit(text,text,uuid,text,text,text,text,boolean)') is null then
    raise exception 'apply admin panel migrations first: _aani_admin_write_audit missing';
  end if;
  if to_regprocedure('public.aani_admin_grant_premium_username(text,text,text)') is null then
    raise exception 'apply 20280203000000 (admin grant) before 20280212000001';
  end if;
  if to_regprocedure('public.aani_admin_premium_usernames()') is null then
    raise exception 'apply 20280210000000 (usernames list) before 20280212000001';
  end if;
  if to_regclass('public.username_registry') is null
     or to_regclass('public.username_registry_audit') is null then
    raise exception 'apply 20270314000000 (username registry) before 20280212000001';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) إثبات الحجز الإداري اليدوي من السجل الحالي ومن التاريخ معاً
-- ---------------------------------------------------------------------
-- شروط الحجز اليدوي الحقيقي كما تكتبها aani_admin_reserve_username:
--   * الصف الحالي: state = 'reserved' و user_id is null و reserved_until is null
--     و actor_kind = 'admin' و actor_id مضبوط و reason = 'حجز يدوي من الإدارة'.
--   * التاريخ: آخر حدث في username_registry_audit لهذا الاسم هو نفسه الانتقال
--     إلى reserved بواسطة admin وبالسبب نفسه وبالجهة الإدارية نفسها؛ فلا يُقبل
--     اسم أُتيح لاحقاً أو مُنع أو انتقلت ملكيته بطريقة أخرى بعد الحجز.
--   * خارج القوائم المحمية A/B/C وخارج الأسماء المميزة الـ36 (مسارها مستقل).
create or replace function public._aani_username_manual_reservation_grantable(p_username text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text := public.aani_normalize_username(p_username);
  v_registry public.username_registry%rowtype;
  v_last_audit_id bigint;
begin
  if v_name is null then
    return false;
  end if;

  if public._aani_username_is_protected(v_name)
     or public._aani_username_is_premium(v_name)
     or public._aani_username_is_official_account_name(v_name) then
    return false;
  end if;

  select * into v_registry
  from public.username_registry as registry
  where registry.username = v_name;
  if not found then
    return false;
  end if;

  if v_registry.state <> 'reserved'
     or v_registry.user_id is not null
     or v_registry.reserved_until is not null
     or v_registry.actor_kind <> 'admin'
     or v_registry.actor_id is null
     or v_registry.reason is distinct from 'حجز يدوي من الإدارة' then
    return false;
  end if;

  select audit.id into v_last_audit_id
  from public.username_registry_audit as audit
  where audit.username = v_name
  order by audit.id desc
  limit 1;

  if v_last_audit_id is null then
    return false;
  end if;

  return exists (
    select 1
    from public.username_registry_audit as audit
    where audit.id = v_last_audit_id
      and audit.username = v_name
      and audit.new_state = 'reserved'
      and audit.actor_kind = 'admin'
      and audit.actor_id = v_registry.actor_id
      and audit.reason = 'حجز يدوي من الإدارة'
      and audit.new_user_id is null
  );
end;
$$;

-- مالك الحجز اليدوي بعد منحه: إثبات تسلسل الأحداث من username_registry_audit:
--   * الصف الحالي claimed بمالك، وusername المالك في profiles يطابق الاسم تماماً
--     (تطابق username_registry مع profiles؛ وإلا فالسجل متناقض).
--   * آخر حدث للاسم هو الانتقال إلى claimed من reserved، للمالك نفسه، بواسطة
--     الإدارة (actor_kind = 'admin')، وبالجهة الإدارية نفسها المسجلة في الصف
--     الحالي (audit.actor_id = registry.actor_id)، وبلا مالك سابق.
--   * الحدث الذي يسبقه مباشرة (أكبر id أصغر) هو حجز إداري يدوي موثّق: الانتقال
--     إلى reserved بواسطة admin، بلا مالك، وبسبب «حجز يدوي من الإدارة». فلا
--     يكفي وجود حجز يدوي قديم ثم انتقالات أخرى قبل المطالبة.
-- غير ذلك ⇒ null (لا يُعرض حجزاً يدوياً، ولا يُقبل كإثبات منح).
create or replace function public._aani_username_manual_reservation_owner(p_username text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text := public.aani_normalize_username(p_username);
  v_registry public.username_registry%rowtype;
  v_owner_username text;
  v_last_audit_id bigint;
  v_previous_audit_id bigint;
begin
  if v_name is null then
    return null;
  end if;

  if public._aani_username_is_protected(v_name)
     or public._aani_username_is_premium(v_name)
     or public._aani_username_is_official_account_name(v_name) then
    return null;
  end if;

  select * into v_registry
  from public.username_registry as registry
  where registry.username = v_name;
  if not found then
    return null;
  end if;

  if v_registry.state <> 'claimed' or v_registry.user_id is null then
    return null;
  end if;

  -- تطابق السجل مع الحساب: المالك الحالي في profiles يحمل الاسم نفسه.
  select profile.username into v_owner_username
  from public.profiles as profile
  where profile.id = v_registry.user_id;
  if v_owner_username is null
     or public.aani_normalize_username(v_owner_username) is distinct from v_name then
    return null;
  end if;

  -- آخر حدث للاسم ثم الحدث الذي يسبقه مباشرة.
  select audit.id into v_last_audit_id
  from public.username_registry_audit as audit
  where audit.username = v_name
  order by audit.id desc
  limit 1;

  if v_last_audit_id is null then
    return null;
  end if;

  select audit.id into v_previous_audit_id
  from public.username_registry_audit as audit
  where audit.username = v_name
    and audit.id < v_last_audit_id
  order by audit.id desc
  limit 1;

  if v_previous_audit_id is null then
    return null;
  end if;

  -- 1) الانتقال الأخير: reserved → claimed للمالك نفسه وبواسطة الإدارة نفسها.
  if not exists (
    select 1
    from public.username_registry_audit as audit
    where audit.id = v_last_audit_id
      and audit.username = v_name
      and audit.new_state = 'claimed'
      and audit.previous_state = 'reserved'
      and audit.new_user_id = v_registry.user_id
      and audit.previous_user_id is null
      and audit.actor_kind = 'admin'
      and audit.actor_kind = v_registry.actor_kind
      and audit.actor_id is not null
      and audit.actor_id = v_registry.actor_id
  ) then
    return null;
  end if;

  -- 2) الحدث السابق مباشرة: الحجز الإداري اليدوي الموثّق نفسه.
  if not exists (
    select 1
    from public.username_registry_audit as audit
    where audit.id = v_previous_audit_id
      and audit.username = v_name
      and audit.new_state = 'reserved'
      and audit.new_user_id is null
      and audit.actor_kind = 'admin'
      and audit.actor_id is not null
      and audit.reason = 'حجز يدوي من الإدارة'
      and audit.previous_state is distinct from 'claimed'
  ) then
    return null;
  end if;

  return v_registry.user_id;
end;
$$;

comment on function public._aani_username_manual_reservation_grantable(text) is
  'هل هذا الاسم حجز إداري يدوي حقيقي قابل للمنح الآن؟ يُثبت ذلك من صف username_registry الحالي (reserved/admin/user_id null/reserved_until null/السبب) ومن آخر حدث في username_registry_audit (الانتقال إلى reserved بواسطة admin بالسبب نفسه وبنفس الجهة). Boolean فقط.';
comment on function public._aani_username_manual_reservation_owner(text) is
  'مالك الحجز الإداري اليدوي الممنوح (uuid) إن كان الاسم الآن claimed ومطابقاً لاسم مالكه في profiles، وآخر حدث تاريخي هو الانتقال إلى claimed من reserved بواسطة الإدارة نفسها وبلا مالك سابق، والحدث السابق مباشرة هو حجز إداري يدوي موثّق. غير ذلك null.';

revoke all on function public._aani_username_manual_reservation_grantable(text)
  from public, anon, authenticated;
revoke all on function public._aani_username_manual_reservation_owner(text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) المنح الإداري: الأسماء المميزة والرسمية كما هي، ومسار جديد للحجز اليدوي
-- ---------------------------------------------------------------------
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
  v_manual boolean := false;
  v_manual_owner uuid;
begin
  perform public._aani_admin_require('admin.users.manage');
  if v_admin is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if v_name is null then
    return jsonb_build_object('ok', false, 'error', 'هذا الاسم ليس من الأسماء المميزة.');
  end if;

  -- تصنيف أولي قبل الأقفال: مساران فقط — الأسماء المميزة الـ36 واسم الحساب
  -- الرسمي (كما هي)، أو حجز إداري يدوي موثّق بالسجل (غير ممنوح أو ممنوح
  -- لمالكه لإعادة المحاولة). أي اسم آخر — بما فيه المحمي والقوائم A/B/C —
  -- يُرفض. هذا التصنيف لا يُعتمد للتنفيذ: يُعاد إثباته بعد قفل الصف.
  if not (v_name = any (public._aani_username_premium_names()))
     and not public._aani_username_is_official_account_name(v_name) then
    if public._aani_username_is_protected(v_name) then
      return jsonb_build_object('ok', false, 'error', 'هذا الاسم ضمن الأسماء المحمية ولا يُمنح.');
    end if;
    if public._aani_username_manual_reservation_grantable(v_name) then
      v_manual := true;
    else
      v_manual_owner := public._aani_username_manual_reservation_owner(v_name);
      if v_manual_owner is null then
        return jsonb_build_object('ok', false, 'error', 'هذا الاسم ليس من الأسماء المميزة ولا حجزاً إدارياً يدوياً معتمداً.');
      end if;
      v_manual := true;
    end if;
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

  -- صف الاسم مضمون للمميز من الترحيل؛ يُنشأ احتياطاً إن غاب ثم يُقفل. الحجز
  -- اليدوي يجب أن يكون صفّه موجوداً أصلاً (المساعد أثبت ذلك).
  if not v_manual then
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
  end if;

  -- قفل صف السجل ثم إعادة الإثبات (20280212000001).
  select * into v_registry
  from public.username_registry
  where username = v_name
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'هذا الاسم ليس من الأسماء المميزة ولا حجزاً إدارياً يدوياً معتمداً.');
  end if;

  -- بعد قفل الصف: إعادة إثبات الحجز اليدوي من الصف المقفول نفسه ومن تاريخه،
  -- فلا تُستخدم نتيجة تحقق سابقة للقفل لو تغيّرت الحالة بالتزامن (أُتيح الاسم
  -- أو مُنع أو مُنح لغيره). المنح يُرفض قبل إنشاء سياق المنح وقبل لمس profiles.
  if v_manual then
    if v_registry.state = 'reserved' then
      if not public._aani_username_manual_reservation_grantable(v_name) then
        return jsonb_build_object('ok', false, 'error', 'تغيّرت حالة الحجز الإداري اليدوي أثناء العملية، أعد المحاولة.');
      end if;
    elsif v_registry.state = 'claimed' then
      -- الممنوح: لا يُقبل إلا بإثبات مالك تاريخي كامل (وإلا فهو سجل متناقض).
      v_manual_owner := public._aani_username_manual_reservation_owner(v_name);
      if v_manual_owner is null then
        return jsonb_build_object('ok', false, 'error', 'تغيّرت حالة الحجز الإداري اليدوي أثناء العملية، أعد المحاولة.');
      end if;
    else
      return jsonb_build_object('ok', false, 'error', 'تغيّرت حالة الحجز الإداري اليدوي أثناء العملية، أعد المحاولة.');
    end if;
  end if;

  -- idempotent: الاسم ممنوح للهدف نفسه بالفعل، فلا تدقيق مكرر ولا تغيير.
  -- في المسار اليدوي يجب أن يثبت المالك التاريخي أنه الحساب المستهدف نفسه.
  if v_registry.state = 'claimed'
     and v_registry.user_id = v_target.id
     and public.aani_normalize_username(v_target.username) = v_name then
    if v_manual and v_manual_owner is distinct from v_target.id then
      return jsonb_build_object('ok', false, 'error', 'هذا الاسم المميز ممنوح لحساب آخر.');
    end if;
    return jsonb_build_object(
      'ok', true,
      'username', v_name,
      'targetUsername', v_target.username,
      'previousUsername', v_target.username,
      'changed', false);
  end if;

  -- المملوك لحساب آخر مرفوض في المسارين.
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
    case when v_manual then 'grant_manual_reserved_username' else 'grant_premium_username' end,
    'user', v_target.id, v_reason,
    'ok', 'username', v_name, true);

  return jsonb_build_object(
    'ok', true,
    'username', v_name,
    'targetUsername', v_name,
    'previousUsername', v_previous,
    'changed', true);
end;
$$;

revoke all on function public.aani_admin_grant_premium_username(text, text, text) from public, anon;
grant execute on function public.aani_admin_grant_premium_username(text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3) قائمة اليوزرات: الـ36 أولاً ثم الحجوزات اليدوية بحالتها الحقيقية
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_premium_usernames()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_names text[] := public._aani_username_premium_names();
  v_premium_rows jsonb := '[]'::jsonb;
  v_manual_rows jsonb := '[]'::jsonb;
  v_premium_count integer := cardinality(v_names);
  v_manual_count integer := 0;
  v_granted integer := 0;
begin
  perform public._aani_admin_require('admin.users.manage');

  -- أولاً: الأسماء المميزة الـ36 وحدها بترتيبها a-z ثم 0-9.
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'kind', 'premium',
          'username', res.name,
          'granted', res.owner_username is not null,
          'ownerUsername', res.owner_username
        ) order by res.ordinality
      ),
      '[]'::jsonb
    ),
    count(*) filter (where res.owner_username is not null)
  into v_premium_rows, v_granted
  from (
    select r.name, r.ordinality, p.username as owner_username
    from unnest(v_names) with ordinality as r(name, ordinality)
    left join public.profiles as p on p.username = r.name
  ) as res;

  -- ثانياً: الحجوزات الإدارية اليدوية فقط: غير الممنوحة والمنوحة على السواء،
  -- وبإثبات من السجل والتاريخ معاً (لا من مجرد صف reserved).
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'kind', 'manual_reserved',
          'username', manual.username,
          'granted', manual.owner_username is not null,
          'ownerUsername', manual.owner_username
        ) order by manual.created_at asc, manual.username asc
      ),
      '[]'::jsonb
    ),
    count(*)
  into v_manual_rows, v_manual_count
  from (
    select registry.username, registry.created_at, null::text as owner_username
    from public.username_registry as registry
    where public._aani_username_manual_reservation_grantable(registry.username)
    union all
    select registry.username, registry.created_at, owner.username
    from public.username_registry as registry
    join public.profiles as owner on owner.id = registry.user_id
    where public._aani_username_manual_reservation_owner(registry.username) is not null
  ) as manual;

  return jsonb_build_object(
    'ok', true,
    'total', v_premium_count + v_manual_count,
    'granted', v_granted,
    'available', v_premium_count - v_granted,
    'rows', v_premium_rows || v_manual_rows);
end;
$$;

revoke all on function public.aani_admin_premium_usernames() from public, anon;
grant execute on function public.aani_admin_premium_usernames() to authenticated;

-- ---------------------------------------------------------------------
-- 4) تحقق داخلي: العقد والصلاحيات وعدم المساس بالقوائم المحمية
-- ---------------------------------------------------------------------
do $$
declare
  v_helper text;
  v_oid oid;
  v_proc record;
  v_grant_source text;
  v_list_source text;
  v_owner_source text;
begin
  foreach v_helper in array array[
    'public._aani_username_manual_reservation_grantable(text)',
    'public._aani_username_manual_reservation_owner(text)'
  ] loop
    v_oid := to_regprocedure(v_helper);
    if v_oid is null then
      raise exception 'ASSERT: % is missing', v_helper;
    end if;
    select proc.prosecdef, proc.provolatile, proc.proconfig into v_proc
    from pg_proc as proc
    where proc.oid = v_oid;
    if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
      raise exception 'ASSERT: % must be definer and stable', v_helper;
    end if;
    if v_proc.proconfig is null
       or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
      raise exception 'ASSERT: % must pin search_path', v_helper;
    end if;
    if has_function_privilege('authenticated', v_helper, 'EXECUTE')
       or has_function_privilege('anon', v_helper, 'EXECUTE') then
      raise exception 'ASSERT: % must not be client-callable', v_helper;
    end if;
  end loop;

  if cardinality(public._aani_username_premium_names()) <> 36 then
    raise exception 'ASSERT: the premium list must stay exactly 36 names';
  end if;
  if public._aani_username_manual_reservation_grantable('a')
     or public._aani_username_manual_reservation_grantable('google')
     or public._aani_username_manual_reservation_grantable('admin') then
    raise exception 'ASSERT: premium or protected names must not be manual reservations';
  end if;

  select proc.prosrc into v_grant_source
  from pg_proc as proc
  where proc.oid = 'public.aani_admin_grant_premium_username(text,text,text)'::regprocedure;
  if position('_aani_username_manual_reservation_grantable' in coalesce(v_grant_source, '')) = 0 then
    raise exception 'ASSERT: the grant must route manual reservations through the verifier';
  end if;
  if position('_aani_username_is_protected' in coalesce(v_grant_source, '')) = 0 then
    raise exception 'ASSERT: the grant must keep refusing protected names';
  end if;
  if position('txid_current()' in coalesce(v_grant_source, '')) = 0 then
    raise exception 'ASSERT: the grant must keep the transaction grant context';
  end if;
  if position('delete from public.aani_username_grant_context' in lower(coalesce(v_grant_source, ''))) = 0 then
    raise exception 'ASSERT: the grant must keep cleaning the grant context';
  end if;

  -- إعادة الإثبات بعد القفل: لا يكفي تحقق سابق عليه. يُفحص ترتيب النص فعلياً:
  -- قفل صف username_registry ثم إعادة إثبات الحجز اليدوي بعده.
  if position('_aani_username_manual_reservation_owner' in coalesce(v_grant_source, '')) = 0 then
    raise exception 'ASSERT: the grant must prove manual ownership for retries';
  end if;
  if coalesce(
       position('قفل صف السجل ثم إعادة الإثبات (20280212000001)' in coalesce(v_grant_source, '')),
       0
     ) = 0
     or coalesce(
       position('تغيّرت حالة الحجز الإداري اليدوي أثناء العملية، أعد المحاولة.' in coalesce(v_grant_source, '')),
       0
     ) <= position('قفل صف السجل ثم إعادة الإثبات (20280212000001)' in coalesce(v_grant_source, '')) then
    raise exception 'ASSERT: the grant must re-prove the manual reservation after locking the registry row';
  end if;
  if coalesce(
       position('aani_username_grant_context' in coalesce(v_grant_source, '')), 0
     ) <= coalesce(
       position('تغيّرت حالة الحجز الإداري اليدوي أثناء العملية، أعد المحاولة.' in coalesce(v_grant_source, '')), 0
     ) then
    raise exception 'ASSERT: the re-proof must happen before the grant context is created';
  end if;

  -- إثبات المالك يفحص الحدث الأخير والحدث الذي يسبقه مباشرة وتطابق profiles.
  select proc.prosrc into v_owner_source
  from pg_proc as proc
  where proc.oid = 'public._aani_username_manual_reservation_owner(text)'::regprocedure;
  if position('order by audit.id desc' in lower(coalesce(v_owner_source, ''))) = 0
     or position('and audit.id < v_last_audit_id' in lower(coalesce(v_owner_source, ''))) = 0 then
    raise exception 'ASSERT: the owner proof must inspect the last and immediately preceding audit events';
  end if;
  if position('from public.profiles' in lower(coalesce(v_owner_source, ''))) = 0 then
    raise exception 'ASSERT: the owner proof must match the registry row against profiles';
  end if;
  if position('audit.previous_state = ''reserved''' in lower(coalesce(v_owner_source, ''))) = 0 then
    raise exception 'ASSERT: the owner proof must require the reserved -> claimed transition';
  end if;
  if position('audit.id = v_previous_audit_id' in lower(coalesce(v_owner_source, ''))) = 0 then
    raise exception 'ASSERT: the owner proof must require the immediately preceding manual reservation event';
  end if;

  select proc.prosrc into v_list_source
  from pg_proc as proc
  where proc.oid = 'public.aani_admin_premium_usernames()'::regprocedure;
  if position('_aani_username_manual_reservation_grantable' in coalesce(v_list_source, '')) = 0
     or position('_aani_username_manual_reservation_owner' in coalesce(v_list_source, '')) = 0 then
    raise exception 'ASSERT: the list must report proven manual reservations only';
  end if;

  if not has_function_privilege('authenticated', 'public.aani_admin_premium_usernames()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.aani_admin_grant_premium_username(text,text,text)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must keep executing the admin username RPCs';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_grant_premium_username(text,text,text)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the admin grant';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
