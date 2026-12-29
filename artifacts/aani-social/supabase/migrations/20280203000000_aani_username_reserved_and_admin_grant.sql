-- =====================================================================
-- Aani Social — إدارة أسماء المستخدمين: القوائم المحمية، الأسماء المميزة الستة
-- والثلاثون، حجز الإدارة، ومنح الأسماء المميزة، والاحتفاظ بها بعد حذف الحساب.
-- الإصدار: 20280203000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- يعتمد على:
--   * 20270314000000_profile_onboarding_and_username_registry (السجل والمشغّلات)
--   * 20271202000000_fix_onboarding_guard_security_context
--   * 20271201000000/20271201000001 و20280102000000 (RBAC: _aani_admin_require
--     و_aani_admin_write_audit)
--
-- ما يفعله هذا الترحيل (ولا شيء غيره):
--   1) القوائم المحمية الثلاث (A: رسمية وإدارية، B: تقنية ووظيفية، C: علامات
--      تجارية) مصدر خادمي موحّد في PostgreSQL وحده. لا تُرسل إلى العميل ولا
--      تُعرض في لوحة الإدارة ولا في أي API، وصلاحية تنفيذ دوالها مسحوبة من
--      anon وauthenticated. تُطبَّق في المشغّل ودوال الحالة والمطالبة معاً.
--   2) الأسماء المميزة الستة والثلاثون (a-z ثم 0-9) تُسجَّل في username_registry
--      نفسها (لا جدول موازٍ) بحالة reserved ما لم تكن مملوكة لحساب قائم.
--   3) حذف الحساب المالك لاسم مميز لا يُحرّره: مشغّل BEFORE DELETE على
--      auth.users يحوّل الصف إلى reserved (user_id = null) قبل حذف السلسلة،
--      فيبقى الاسم محجوزاً دائماً ولا يفشل الحذف على username_registry_claim_shape.
--   4) قسم «اليوزرات»: RPC إدارية محمية بـadmin.users.manage خادمياً:
--        aani_admin_premium_usernames()            قائمة الـ36 وعدّاداتها ومالكوها
--        aani_admin_search_username_owners(text)  بحث خادمي بالـusername فقط
--        aani_admin_grant_premium_username(...)   منح ذرّي في معاملة واحدة
--        aani_admin_reserve_username(text)         حجز إداري يدوي
--   5) المسار الإداري الموثوق للمنح: المشغّل aani_profiles_username_guard يرفض
--      الاسم المميز المحجوز لأي كتابة، فلا يكفي UPDATE عادي. لذلك يكتب المنح
--      سياقاً مؤقتاً في جدول داخلي لا وصول للعميل إليه (aani_username_grant_context)
--      مقترناً بـtxid_current() ومعرّف الحساب والاسم، ويُحذف في نهاية الدالة نفسها.
--      لا GUC ولا متغيّر جلسة يستطيع العميل ضبطه. الحارس يمنح الاستثناء لهذا
--      السياق وحده، ومشغّل المزامنة يسجّل المنح والتحرير بـactor_kind='admin'.
--
-- ملاحظات تصميم:
--   * لا تعديل لأي ترحيل سابق ولا لنظام username_registry الموازي.
--   * الأسماء الحالية لا تُعاد تسميتها ولا تُحوَّل صفوفها المملوكة إلى reserved.
--   * الحجوزات اليدوية (reserved) والقوائم المحمية (دوال خادمية) والأسماء
--     المميزة (صفوف reserved دائمة) منفصلة دلالياً ولا تخلط بينها الاستجابات.
--   * القائمة C تحتوي الحرف 'x' وهو أيضاً من الأسماء المميزة الـ36؛ الأسبقية
--     للأسماء المميزة في المنح، والحارس يعتبره محمياً/محجوزاً في كل الأحوال.
--   * التزامن: ترتيب الأقفال الموحّد في كل المسارات: قفل صف profiles أولاً (صف
--     المستدعي في المطالبة، وصف الحساب المستهدف في المنح وفي حذف الحساب، وصف
--     الحساب الذي يقفله REST UPDATE قبل مشغّله)، ثم قفل advisory واحد للمعاملة
--     على الاسم المطبَّع عبر _aani_username_lock_name/_pair بترتيب ثابت للاسمين
--     (الأصغر فالأكبر)، ثم أقفال صفوف username_registry. فلا سباق ولا جمود حتى
--     لو لم يكن للاسم صف بعد في السجل.
--   * التدقيق: كل انتقال حقيقي إلى claimed أو تحرير يُسجَّل سطراً جديداً؛ إعادة
--     حفظ الاسم المملوك حالياً أو إعادة منحه لمالكه الحالي idempotent بلا سطر
--     مكرر، وإعادة منحه لمالكه بعد فقدانه سطر جديد. لا يُحذف سجل تاريخي.
-- =====================================================================

begin;

-- =====================================================================
-- 1) القوائم المحمية الخادمية (لا تُصدَّر إلى العميل)
-- =====================================================================

-- الفئة A: الأسماء الرسمية والإدارية (61 عنصراً).
create or replace function public._aani_username_official_list()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'admin', 'administrator', 'root', 'system', 'sysadmin', 'superuser', 'owner',
    'founder', 'cofounder', 'ceo', 'cto', 'cfo', 'exec', 'support', 'help',
    'helpdesk', 'service', 'services', 'care', 'contact', 'official', 'verified',
    'verify', 'team', 'staff', 'mod', 'moderator', 'security', 'safety', 'abuse',
    'trust', 'privacy', 'legal', 'terms', 'policy', 'policies', 'rules',
    'guidelines', 'copyright', 'dmca', 'info', 'news', 'blog', 'updates', 'press',
    'media', 'status', 'feedback', 'report', 'reports', 'complaints', 'noreply',
    'no-reply', 'billing', 'finance', 'sales', 'marketing', 'pr', 'hr', 'jobs',
    'careers'
  ]::text[];
$$;

-- الفئة B: الأسماء التقنية والوظيفية (115 عنصراً).
create or replace function public._aani_username_technical_list()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'login', 'logout', 'signin', 'signout', 'signup', 'register', 'auth', 'oauth',
    'sso', 'password', 'reset', 'forgot', 'confirm', 'activate', 'settings',
    'setting', 'config', 'profile', 'account', 'accounts', 'dashboard', 'panel',
    'home', 'index', 'main', 'explore', 'discover', 'search', 'find', 'browse',
    'feed', 'trending', 'popular', 'new', 'messages', 'message', 'chat', 'inbox',
    'notifications', 'alerts', 'pay', 'payment', 'payments', 'checkout', 'cart',
    'shop', 'store', 'order', 'orders', 'invoice', 'invoices', 'wallet',
    'balance', 'vip', 'premium', 'pro', 'plus', 'upgrade', 'subscribe',
    'subscription', 'pricing', 'api', 'v1', 'v2', 'v3', 'graphql', 'webhook',
    'webhooks', 'dev', 'developer', 'developers', 'docs', 'documentation', 'sdk',
    'app', 'apps', 'web', 'mobile', 'ios', 'android', 'download', 'downloads',
    'upload', 'static', 'assets', 'cdn', 'img', 'images', 'video', 'videos',
    'audio', 'files', 'file', 'public', 'private', 'www', 'mail', 'email', 'smtp',
    'ftp', 'ssh', 'dns', 'localhost', 'null', 'undefined', 'true', 'false',
    'about', 'faq', 'faqs', 'tos', 'eula', 'sitemap', 'robots', 'favicon'
  ]::text[];
$$;

-- الفئة C: العلامات التجارية (51 عنصراً).
create or replace function public._aani_username_trademark_list()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'google', 'youtube', 'gmail', 'android', 'chrome', 'apple', 'iphone', 'ipad',
    'mac', 'icloud', 'meta', 'facebook', 'instagram', 'whatsapp', 'threads',
    'messenger', 'microsoft', 'windows', 'xbox', 'linkedin', 'github', 'openai',
    'chatgpt', 'x', 'twitter', 'tiktok', 'snapchat', 'telegram', 'discord',
    'reddit', 'amazon', 'aws', 'netflix', 'spotify', 'uber', 'airbnb', 'paypal',
    'visa', 'mastercard', 'stripe', 'binance', 'tesla', 'nike', 'adidas',
    'samsung', 'sony', 'playstation', 'nintendo', 'bmw', 'mercedes', 'toyota'
  ]::text[];
$$;

-- الأسماء المميزة الستة والثلاثون بالترتيب: a-z ثم 0-9.
create or replace function public._aani_username_premium_names()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm',
    'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z',
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'
  ]::text[];
$$;

-- اتحاد القوائم المحمية الثلاث (بلا تكرار داخلها أو بينها بعد المطابقة).
create or replace function public._aani_username_protected_list()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    array(
      select distinct value
      from unnest(
        public._aani_username_official_list()
        || public._aani_username_technical_list()
        || public._aani_username_trademark_list()
      ) as value
      order by value
    ),
    '{}'::text[]);
$$;

-- فحص خادمي: القائمة المحمية بعد التطبيع نفسه المستخدم في كل الفحوص.
create or replace function public._aani_username_is_protected(p_username text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    public.aani_normalize_username(p_username) = any (public._aani_username_protected_list()),
    false);
$$;

create or replace function public._aani_username_is_premium(p_username text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    public.aani_normalize_username(p_username) = any (public._aani_username_premium_names()),
    false);
$$;

-- =====================================================================
-- 1ب) قفل ذرّي على مستوى الاسم المطبَّع (transaction-scoped advisory lock)
-- =====================================================================
-- مفتاح واحد ثابت لكل اسم بعد aani_normalize_username، تستخدمه كل المسارات
-- المتنافسة قبل فحص التوفر أو الإدراج أو التحديث:
--   * aani_admin_reserve_username (الحجز اليدوي)
--   * aani_claim_username (المطالبة العادية)
--   * aani_profiles_username_guard (أي UPDATE/INSERT مباشر عبر REST أو غيره)
--   * aani_admin_grant_premium_username (المنح الإداري)
--   * aani_retain_premium_username_on_account_delete (الاحتفاظ عند الحذف)
-- القفل داخل المعاملة نفسها، ولا يعتمد على وجود صف مسبق في username_registry،
-- ولا على GUC أو متغيّر جلسة يمكن للعميل ضبطه. الاسم المغيّر يقفل الاسمين
-- (القديم والجديد) بترتيب ثابت (الأصغر فالأكبر) منعاً للجمود.
create or replace function public._aani_username_lock_name(p_username text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := public.aani_normalize_username(p_username);
begin
  if v_name is null then
    return;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('aani:username:' || v_name, 0));
end;
$$;

create or replace function public._aani_username_lock_pair(p_first text, p_second text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_first text := public.aani_normalize_username(p_first);
  v_second text := public.aani_normalize_username(p_second);
begin
  if v_first is null then
    if v_second is not null then
      perform public._aani_username_lock_name(v_second);
    end if;
    return;
  end if;
  if v_second is null or v_first = v_second then
    perform public._aani_username_lock_name(v_first);
    return;
  end if;
  -- ترتيب ثابت للأسماء يمنع الجمود عند تبادل اسمين أو تغييرهما معاً.
  if v_first < v_second then
    perform public._aani_username_lock_name(v_first);
    perform public._aani_username_lock_name(v_second);
  else
    perform public._aani_username_lock_name(v_second);
    perform public._aani_username_lock_name(v_first);
  end if;
end;
$$;

-- لا وصول للعميل إلى القوائم المخفية: تُسحب صلاحية التنفيذ من anon وauthenticated
-- فلا يمكن قراءتها عبر RPC مباشرة، وتبقى متاحة لدوال security definer وحدها.
revoke all on function public._aani_username_official_list() from public, anon, authenticated;
revoke all on function public._aani_username_technical_list() from public, anon, authenticated;
revoke all on function public._aani_username_trademark_list() from public, anon, authenticated;
revoke all on function public._aani_username_protected_list() from public, anon, authenticated;
revoke all on function public._aani_username_is_protected(text) from public, anon, authenticated;
revoke all on function public._aani_username_is_premium(text) from public, anon, authenticated;
revoke all on function public._aani_username_premium_names() from public, anon, authenticated;
revoke all on function public._aani_username_lock_name(text) from public, anon, authenticated;
revoke all on function public._aani_username_lock_pair(text, text) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public._aani_username_official_list() to service_role';
    execute 'grant execute on function public._aani_username_technical_list() to service_role';
    execute 'grant execute on function public._aani_username_trademark_list() to service_role';
    execute 'grant execute on function public._aani_username_protected_list() to service_role';
    execute 'grant execute on function public._aani_username_is_protected(text) to service_role';
    execute 'grant execute on function public._aani_username_is_premium(text) to service_role';
    execute 'grant execute on function public._aani_username_premium_names() to service_role';
    execute 'grant execute on function public._aani_username_lock_name(text) to service_role';
    execute 'grant execute on function public._aani_username_lock_pair(text, text) to service_role';
  end if;
end $$;

-- تحقق خادمي من القوائم: 36 قيمة فريدة بالضبط، وبلا تكرار داخل كل فئة.
do $$
declare
  premium text[] := public._aani_username_premium_names();
  official text[] := public._aani_username_official_list();
  technical text[] := public._aani_username_technical_list();
  trademark text[] := public._aani_username_trademark_list();
  expected text[] := array[
    'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm',
    'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z',
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'
  ];
  distinct_premium integer;
begin
  if cardinality(premium) <> 36 then
    raise exception 'ASSERT: the premium list must hold exactly 36 names (got %)', cardinality(premium);
  end if;
  select count(distinct value) into distinct_premium from unnest(premium) as value;
  if distinct_premium <> 36 then
    raise exception 'ASSERT: the premium list must be 36 unique names (got %)', distinct_premium;
  end if;
  if premium is distinct from expected then
    raise exception 'ASSERT: the premium list must be a-z then 0-9 in order';
  end if;

  if cardinality(official) <> 61 then
    raise exception 'ASSERT: category A must hold 61 names (got %)', cardinality(official);
  end if;
  if cardinality(technical) <> 115 then
    raise exception 'ASSERT: category B must hold 115 names (got %)', cardinality(technical);
  end if;
  if cardinality(trademark) <> 51 then
    raise exception 'ASSERT: category C must hold 51 names (got %)', cardinality(trademark);
  end if;

  if (select count(distinct value) from unnest(official) as value) <> cardinality(official) then
    raise exception 'ASSERT: category A must not contain duplicates';
  end if;
  if (select count(distinct value) from unnest(technical) as value) <> cardinality(technical) then
    raise exception 'ASSERT: category B must not contain duplicates';
  end if;
  if (select count(distinct value) from unnest(trademark) as value) <> cardinality(trademark) then
    raise exception 'ASSERT: category C must not contain duplicates';
  end if;
end $$;

-- =====================================================================
-- 2) سياق المنح الإداري: جدول داخلي لا وصول للعميل إليه ولا يُضبط من الجلسة
-- =====================================================================
create table if not exists public.aani_username_grant_context (
  txid bigint not null,
  username text not null,
  user_id uuid not null,
  actor_id uuid,
  reason text,
  created_at timestamptz not null default now(),
  primary key (txid, username)
);

comment on table public.aani_username_grant_context is
  'سياق مؤقت داخل معاملة aani_admin_grant_premium_username وحدها: يسمح للحارس بتجاوز حجز الاسم المميز للحساب والاسم المحددين، ويُحذف في نهاية الدالة. لا وصول لأي دور عميل.';

alter table public.aani_username_grant_context enable row level security;
revoke all on table public.aani_username_grant_context from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select, insert, delete on table public.aani_username_grant_context to service_role';
  end if;
end $$;

drop policy if exists aani_username_grant_context_service_role on public.aani_username_grant_context;
create policy aani_username_grant_context_service_role on public.aani_username_grant_context
  for all to service_role
  using (true)
  with check (true);

-- =====================================================================
-- 3) تسجيل الأسماء المميزة الـ36 في السجل نفسه (بلا جدول موازٍ)
--    كل اسم غير مملوك يصبح reserved دائماً (reserved_until = null).
--    الصف المملوك (state = 'claimed') لا يُمسّ: لا إعادة تسمية ولا تحويل.
-- =====================================================================
insert into public.username_registry (username, state, user_id, actor_kind, reason)
select name, 'reserved', null, 'system', 'premium username reserved'
from unnest(public._aani_username_premium_names()) as name
on conflict (username) do nothing;

update public.username_registry
set state = 'reserved', user_id = null, reserved_until = null, updated_at = now()
where username = any (public._aani_username_premium_names())
  and state <> 'claimed'
  and (state <> 'reserved' or user_id is not null);

insert into public.username_registry_audit (username, previous_state, new_state, actor_kind, reason)
select r.username, null, 'reserved', 'system', 'premium username reserved'
from public.username_registry as r
where r.username = any (public._aani_username_premium_names())
  and r.state = 'reserved'
  and r.user_id is null
  and not exists (
    select 1 from public.username_registry_audit as audit
    where audit.username = r.username
      and audit.new_state = 'reserved'
  );

-- =====================================================================
-- 3ب) المفتاح الأجنبي لمالك الاسم إلى profiles بدلاً من auth.users
-- =====================================================================
-- سبب التغيير (تزامن/جمود): حذف الحساب يقفل صف auth.users ثم ينتظر قفل صف
-- profiles في مشغّل الاحتفاظ، بينما تغيير الاسم يقفل صف profiles ثم يكتب صف
-- username_registry المملوك. لو كان FK السجل يشير إلى auth.users لانتظر
-- كاتب السجل قفل صف auth.users الذي يحمله الحذف فيقع Deadlock. الإسناد إلى
-- profiles (وهو مقفل أصلاً في معاملة التغيير) يحفظ ON DELETE CASCADE عبر
-- السلسلة نفسها: auth.users → profiles → username_registry.
do $$
declare
  v_constraint text;
begin
  -- إزالة أي FK قديم لـuser_id يشير إلى auth.users (أياً كان اسمه).
  for v_constraint in
    select con.conname
    from pg_constraint as con
    where con.conrelid = 'public.username_registry'::regclass
      and con.contype = 'f'
      and con.confrelid = 'auth.users'::regclass
      and con.conkey = array[
        (select attnum from pg_attribute
         where attrelid = 'public.username_registry'::regclass
           and attname = 'user_id')
      ]::smallint[]
  loop
    execute format(
      'alter table public.username_registry drop constraint %I',
      v_constraint);
  end loop;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.username_registry'::regclass
      and contype = 'f'
      and confrelid = 'public.profiles'::regclass
      and confdeltype = 'c'
      and conkey = array[
        (select attnum from pg_attribute
         where attrelid = 'public.username_registry'::regclass
           and attname = 'user_id')
      ]::smallint[]
  ) then
    alter table public.username_registry
      add constraint username_registry_user_id_profiles_fkey
      foreign key (user_id) references public.profiles (id) on delete cascade;
  end if;
end $$;

-- =====================================================================
-- 4) الحارس: منع القوائم المحمية + الاستثناء الإداري الموثوق الوحيد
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
-- 5) المزامنة: الاسم المميز لا يُحرَّر إلى available عند تغيير الاسم،
--    والمنح الإداري يُسجَّل بـactor_kind='admin' من هوية auth.uid().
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
    -- الاسم المميز يبقى محجوزاً دائماً ولا يعود available أبداً.
    v_released_state := case
      when previous_name = any (public._aani_username_premium_names()) then 'reserved'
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
-- 6) حالة الاسم والمطالبة: القوائم المحمية غير متاحة، والمالك يرى self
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
      return 'reserved';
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

  -- قفل السجل إن وُجد: يمنع حجزين متزامنين لنفس الاسم.
  select * into registry from public.username_registry where username = candidate for update;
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
-- 7) حذف الحساب: الاسم المميز يبقى محجوزاً دائماً
--    مشغّل BEFORE DELETE على auth.users يحوّل صف الاسم المميز إلى reserved
--    (user_id = null) قبل حذف السلسلة، فلا يمحو ON DELETE CASCADE الحجز.
--    الأسماء العادية تبقى على سلوكها الحالي (تُحذف ويُحرَّر الاسم).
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
     or not (retained = any (public._aani_username_premium_names())) then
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

drop trigger if exists aani_users_retain_premium_username_trg on auth.users;
create trigger aani_users_retain_premium_username_trg
  before delete on auth.users
  for each row execute function public.aani_retain_premium_username_on_account_delete();

-- =====================================================================
-- 8) RPC إدارية للوحة الإدارة (admin.users.manage خادمياً في كل واحدة)
-- =====================================================================

-- 8أ) قائمة الأسماء المميزة الـ36 فقط، بالترتيب، مع مالك كل اسم وعدّاداتها.
--     لا أسماء أخرى من registry، ولا UUID، ولا بريد، ولا قوائم محمية.
create or replace function public.aani_admin_premium_usernames()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_names text[] := public._aani_username_premium_names();
  v_rows jsonb := '[]'::jsonb;
  v_total integer := cardinality(v_names);
  v_granted integer := 0;
begin
  perform public._aani_admin_require('admin.users.manage');

  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'username', res.name,
          'granted', res.owner_username is not null,
          'ownerUsername', res.owner_username
        ) order by res.ordinality
      ),
      '[]'::jsonb
    ),
    count(*) filter (where res.owner_username is not null)
  into v_rows, v_granted
  from (
    -- القائمة تأتي من دالة الخادم وحدها: لا أسماء أخرى من السجل.
    select r.name, r.ordinality, p.username as owner_username
    from unnest(v_names) with ordinality as r(name, ordinality)
    left join public.profiles as p on p.username = r.name
  ) as res;

  return jsonb_build_object(
    'ok', true,
    'total', v_total,
    'granted', v_granted,
    'available', v_total - v_granted,
    'rows', v_rows);
end;
$$;

revoke all on function public.aani_admin_premium_usernames() from public, anon;
grant execute on function public.aani_admin_premium_usernames() to authenticated;

-- 8ب) البحث عن الحساب المستهدف بusername الحالي فقط، وبحد أقصى 20 نتيجة.
--     لا يعيد إلا حسابات لها profiles وauth.users، ولا يعيد بريداً ولا UUID.
create or replace function public.aani_admin_search_username_owners(
  p_query text,
  p_limit integer default 10
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query text := public.aani_normalize_username(p_query);
  v_limit integer := least(greatest(coalesce(p_limit, 10), 1), 20);
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.users.manage');

  if v_query is null then
    return jsonb_build_object('ok', true, 'rows', '[]'::jsonb);
  end if;

  select coalesce(
    jsonb_agg(jsonb_build_object('username', matched.username) order by matched.username),
    '[]'::jsonb
  )
  into v_rows
  from (
    select p.username
    from public.profiles as p
    join auth.users as u on u.id = p.id
    where p.username is not null
      and left(p.username, char_length(v_query)) = v_query
    order by p.username
    limit v_limit
  ) as matched;

  return jsonb_build_object('ok', true, 'rows', v_rows);
end;
$$;

revoke all on function public.aani_admin_search_username_owners(text, integer) from public, anon;
grant execute on function public.aani_admin_search_username_owners(text, integer) to authenticated;

-- 8ج) منح اسم مميز لحساب: معاملة واحدة ذرّية، idempotent للمالك نفسه.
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

  if v_name is null or not (v_name = any (public._aani_username_premium_names())) then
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

  -- بعد قفل الحساب: أقفال advisory للاسم المميز واسم الحساب (بترتيب ثابت)، ثم
  -- أقفال صفوف username_registry.
  perform public._aani_username_lock_pair(v_name, v_target_name);

  -- صف الاسم المميز مضمون من الترحيل؛ يُنشأ احتياطاً إن غاب ثم يُقفل.
  insert into public.username_registry (username, state, user_id, actor_kind, reason)
  values (v_name, 'reserved', null, 'system', 'premium username reserved')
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

revoke all on function public.aani_admin_grant_premium_username(text, text, text) from public, anon;
grant execute on function public.aani_admin_grant_premium_username(text, text, text) to authenticated;

-- 8د) حجز إداري يدوي لاسم واحد (بلا حد عددي). يحجز reserved دائماً (reserved_until = null).
create or replace function public.aani_admin_reserve_username(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := auth.uid();
  v_name text := public.aani_normalize_username(p_username);
  v_registry public.username_registry%rowtype;
  v_inserted boolean := false;
  v_previous text := null;
  v_reason constant text := 'حجز يدوي من الإدارة';
begin
  perform public._aani_admin_require('admin.users.manage');
  if v_admin is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if p_username is null or btrim(p_username) = '' then
    return jsonb_build_object('ok', false, 'error', 'أدخل اسم مستخدم.');
  end if;
  if v_name is null then
    return jsonb_build_object('ok', false, 'error', 'اسم المستخدم غير صالح.');
  end if;

  -- قفل الاسم قبل أي فحص أو إدخال: يمنع سباق الحجز مع مطالبة أو تحديث REST.
  perform public._aani_username_lock_name(v_name);

  -- الأسماء المميزة تُمنح بآلية المنح وحدها، والقوائم المحمية لا تُحجز يدوياً.
  if public._aani_username_is_premium(v_name) then
    return jsonb_build_object('ok', false, 'error', 'هذا الاسم من الأسماء المميزة.');
  end if;
  if public._aani_username_is_protected(v_name) then
    return jsonb_build_object('ok', false, 'error', 'اسم المستخدم هذا مستخدم بالفعل');
  end if;
  if exists (select 1 from public.profiles where username = v_name) then
    return jsonb_build_object('ok', false, 'error', 'اسم المستخدم هذا مستخدم بالفعل');
  end if;

  insert into public.username_registry
    (username, state, user_id, actor_id, actor_kind, reason, reserved_until)
  values
    (v_name, 'reserved', null, v_admin, 'admin', v_reason, null)
  on conflict (username) do nothing;
  v_inserted := found;

  if not v_inserted then
    select * into v_registry
    from public.username_registry
    where username = v_name
    for update;
    v_previous := v_registry.state;

    if v_registry.state = 'claimed' and v_registry.user_id is not null then
      return jsonb_build_object('ok', false, 'error', 'اسم المستخدم هذا مستخدم بالفعل');
    end if;
    if v_registry.state = 'reserved'
       and (v_registry.reserved_until is null or v_registry.reserved_until > now()) then
      return jsonb_build_object('ok', false, 'error', 'اسم المستخدم هذا مستخدم بالفعل');
    end if;
    if v_registry.state = 'blocked' then
      return jsonb_build_object('ok', false, 'error', 'اسم المستخدم هذا مستخدم بالفعل');
    end if;

    update public.username_registry
    set state = 'reserved',
        user_id = null,
        actor_id = v_admin,
        actor_kind = 'admin',
        reason = v_reason,
        reserved_until = null,
        updated_at = now()
    where username = v_name;
  end if;

  insert into public.username_registry_audit
    (username, previous_state, new_state, actor_id, actor_kind, reason)
  values
    (v_name, v_previous, 'reserved', v_admin, 'admin', v_reason);

  perform public._aani_admin_write_audit(
    'reserve_username', 'username', null, v_reason,
    'ok', 'username', v_name, false);

  return jsonb_build_object('ok', true, 'username', v_name, 'state', 'reserved');
end;
$$;

revoke all on function public.aani_admin_reserve_username(text) from public, anon;
grant execute on function public.aani_admin_reserve_username(text) to authenticated;

notify pgrst, 'reload schema';

commit;
