-- أثباتات نظام إدارة أسماء المستخدمين 20280203000000 على قاعدة CI مؤقتة:
-- القوائم المحمية الخادمية (A/B/C)، الأسماء المميزة الـ36، رفض المطالبة بها عبر
-- RPC وREST، لوحة «اليوزرات» (القائمة والبحث والمنح والحجز اليدوي)، RBAC خادمياً،
-- سجل التدقيق، القيود والفهارس، وحذف الحساب وتعطيله مع الاحتفاظ بالاسم المميز.
--
-- لا يُشغَّل على الإنتاج: قاعدة PostgreSQL مؤقتة وحدها (harness + ترحيل 20270314
-- + إصلاح الحارس 20271202 + هذا الترحيل مرتين).
--
-- ملاحظة الأدوار: العميل (authenticated) لا يملك صلاحية قراءة السجلات الداخلية؛
-- لذلك كل فحص على username_registry/_audit/aani_admin_audit_log/grant_context
-- يجري بدور المالك بعد reset role، والعميل يستدعي RPC الإدارية وحدها.

set client_min_messages = warning;

-- جداول مساعدة للاختبار وحده: القوائم المخفية لا يقرأها العميل عبر RPC، لكن
-- الاختبار يحتاج تعدادها ليثبت أن كل عنصر مرفوض فعلاً.
create table public.aani_test_protected_names (name text primary key);
insert into public.aani_test_protected_names (name)
select unnest(public._aani_username_protected_list());
grant select on public.aani_test_protected_names to authenticated;

create table public.aani_test_premium_names (name text primary key);
insert into public.aani_test_premium_names (name)
select unnest(public._aani_username_premium_names());
grant select on public.aani_test_premium_names to authenticated;

-- نقاط تفتيش لعدّادات التدقيق (يكتبها المالك ويقرأها لاحقاً: العميل لا يقرأها).
create table public.aani_test_counts (
  label text primary key,
  registry_count bigint not null,
  admin_count bigint not null
);
revoke all on table public.aani_test_counts from public, anon, authenticated;

-- =====================================================================
-- 1) البنية والقوائم الخادمية والصلاحيات
-- =====================================================================
do $$
declare
  premium text[] := public._aani_username_premium_names();
  official text[] := public._aani_username_official_list();
  technical text[] := public._aani_username_technical_list();
  trademark text[] := public._aani_username_trademark_list();
  expected_premium text[] := array[
    'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm',
    'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z',
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'
  ];
  expected_official text[] := array[
    'admin', 'administrator', 'root', 'system', 'sysadmin', 'superuser', 'owner',
    'founder', 'cofounder', 'ceo', 'cto', 'cfo', 'exec', 'support', 'help',
    'helpdesk', 'service', 'services', 'care', 'contact', 'official', 'verified',
    'verify', 'team', 'staff', 'mod', 'moderator', 'security', 'safety', 'abuse',
    'trust', 'privacy', 'legal', 'terms', 'policy', 'policies', 'rules',
    'guidelines', 'copyright', 'dmca', 'info', 'news', 'blog', 'updates', 'press',
    'media', 'status', 'feedback', 'report', 'reports', 'complaints', 'noreply',
    'no-reply', 'billing', 'finance', 'sales', 'marketing', 'pr', 'hr', 'jobs',
    'careers'
  ];
  expected_technical text[] := array[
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
  ];
  expected_trademark text[] := array[
    'google', 'youtube', 'gmail', 'android', 'chrome', 'apple', 'iphone', 'ipad',
    'mac', 'icloud', 'meta', 'facebook', 'instagram', 'whatsapp', 'threads',
    'messenger', 'microsoft', 'windows', 'xbox', 'linkedin', 'github', 'openai',
    'chatgpt', 'x', 'twitter', 'tiktok', 'snapchat', 'telegram', 'discord',
    'reddit', 'amazon', 'aws', 'netflix', 'spotify', 'uber', 'airbnb', 'paypal',
    'visa', 'mastercard', 'stripe', 'binance', 'tesla', 'nike', 'adidas',
    'samsung', 'sony', 'playstation', 'nintendo', 'bmw', 'mercedes', 'toyota'
  ];
begin
  -- الأسماء المميزة: 36 بالضبط بالترتيب، وبلا تكرار.
  if cardinality(premium) <> 36 then
    raise exception 'ASSERT: the premium list must hold 36 names (got %)', cardinality(premium);
  end if;
  if premium is distinct from expected_premium then
    raise exception 'ASSERT: the premium list must be a-z then 0-9 exactly';
  end if;

  -- القوائم الثلاث: كل فئة تطابق قائمتها حرفياً بلا نقص ولا زيادة ولا تكرار.
  if cardinality(official) <> 61 then
    raise exception 'ASSERT: category A must hold 61 names (got %)', cardinality(official);
  end if;
  if cardinality(technical) <> 115 then
    raise exception 'ASSERT: category B must hold 115 names (got %)', cardinality(technical);
  end if;
  if cardinality(trademark) <> 51 then
    raise exception 'ASSERT: category C must hold 51 names (got %)', cardinality(trademark);
  end if;
  if (select array_agg(x order by x) from unnest(official) as x)
     is distinct from (select array_agg(x order by x) from unnest(expected_official) as x) then
    raise exception 'ASSERT: category A must match its list exactly';
  end if;
  if (select array_agg(x order by x) from unnest(technical) as x)
     is distinct from (select array_agg(x order by x) from unnest(expected_technical) as x) then
    raise exception 'ASSERT: category B must match its list exactly';
  end if;
  if (select array_agg(x order by x) from unnest(trademark) as x)
     is distinct from (select array_agg(x order by x) from unnest(expected_trademark) as x) then
    raise exception 'ASSERT: category C must match its list exactly';
  end if;
  if (select count(distinct x) from unnest(official) as x) <> 61
     or (select count(distinct x) from unnest(technical) as x) <> 115
     or (select count(distinct x) from unnest(trademark) as x) <> 51 then
    raise exception 'ASSERT: no category may contain a duplicate';
  end if;

  if (select count(*) from public.aani_test_protected_names) <> cardinality(public._aani_username_protected_list()) then
    raise exception 'ASSERT: the protected list must be deduplicated';
  end if;

  -- الأسماء المميزة الـ36 مسجّلة في السجل نفسه: 36 صفاً، غير المملوك reserved دائم،
  -- والمملوك ('a') بقي claimed بلا تحويل ولا إعادة تسمية.
  if (select count(*) from public.username_registry where username = any (premium)) <> 36 then
    raise exception 'ASSERT: every premium name must have one registry row';
  end if;
  if exists (
    select 1 from public.username_registry
    where username = any (premium) and state <> 'claimed'
      and (state <> 'reserved' or user_id is not null or reserved_until is not null)
  ) then
    raise exception 'ASSERT: unowned premium names must be permanent reserved rows';
  end if;
  if (select state from public.username_registry where username = 'a') <> 'claimed'
     or (select user_id from public.username_registry where username = 'a')
        is distinct from '11111111-1111-1111-1111-111111111111' then
    raise exception 'ASSERT: an owned premium name must stay claimed by its owner';
  end if;
  if (select username from public.profiles where id = '11111111-1111-1111-1111-111111111111') <> 'a' then
    raise exception 'ASSERT: existing accounts must not be renamed by the migration';
  end if;

  -- القوائم المخفية خادمية وحدها: لا صلاحية تنفيذ للعميل.
  if has_function_privilege('authenticated', 'public._aani_username_official_list()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_username_technical_list()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_username_trademark_list()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_username_protected_list()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_username_premium_names()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_username_is_protected(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_username_is_premium(text)', 'EXECUTE') then
    raise exception 'ASSERT: the hidden lists must not be executable by authenticated';
  end if;
  if has_function_privilege('anon', 'public._aani_username_protected_list()', 'EXECUTE')
     or has_function_privilege('anon', 'public._aani_username_premium_names()', 'EXECUTE') then
    raise exception 'ASSERT: the hidden lists must not be executable by anon';
  end if;

  -- قفل الاسم الذرّي: دوال داخلية بلا وصول للعميل، definer وبsearch_path فارغ.
  if has_function_privilege('authenticated', 'public._aani_username_lock_name(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_username_lock_pair(text, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public._aani_username_lock_name(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public._aani_username_lock_pair(text, text)', 'EXECUTE') then
    raise exception 'ASSERT: the username advisory lock helpers must not be executable by clients';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.oid = 'public._aani_username_lock_name(text)'::regprocedure
      and p.prosecdef
      and exists (
        select 1 from unnest(coalesce(p.proconfig, array[]::text[])) as cfg(value)
        where cfg.value ~ '^search_path=(""|''''|)$'
      )
  ) or not exists (
    select 1 from pg_proc p
    where p.oid = 'public._aani_username_lock_pair(text, text)'::regprocedure
      and p.prosecdef
      and exists (
        select 1 from unnest(coalesce(p.proconfig, array[]::text[])) as cfg(value)
        where cfg.value ~ '^search_path=(""|''''|)$'
      )
  ) then
    raise exception 'ASSERT: the username advisory lock helpers must be security definer with an empty search_path';
  end if;

  -- سياق المنح: جدول داخلي محمي بـRLS وبلا أي صلاحية لدور عميل.
  if not (select relrowsecurity from pg_class where oid = 'public.aani_username_grant_context'::regclass) then
    raise exception 'ASSERT: row level security must be enabled on the grant context';
  end if;
  if has_table_privilege('authenticated', 'public.aani_username_grant_context', 'SELECT')
     or has_table_privilege('authenticated', 'public.aani_username_grant_context', 'INSERT')
     or has_table_privilege('authenticated', 'public.aani_username_grant_context', 'UPDATE')
     or has_table_privilege('authenticated', 'public.aani_username_grant_context', 'DELETE')
     or has_table_privilege('anon', 'public.aani_username_grant_context', 'SELECT') then
    raise exception 'ASSERT: no client role may touch the grant context';
  end if;

  -- RPC الإدارة: authenticated ينفّذها، anon لا، وكلها definer بsearch_path محدد.
  if not has_function_privilege('authenticated', 'public.aani_admin_premium_usernames()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.aani_admin_search_username_owners(text, integer)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.aani_admin_grant_premium_username(text, text, text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.aani_admin_reserve_username(text)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the admin username RPCs';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_premium_usernames()', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_admin_reserve_username(text)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the admin username RPCs';
  end if;

  if not exists (
    select 1 from pg_proc p
    where p.oid = 'public.aani_admin_premium_usernames()'::regprocedure
      and p.prosecdef
      and exists (
        select 1 from unnest(coalesce(p.proconfig, array[]::text[])) as cfg(value)
        where cfg.value ~ '^search_path=(""|''''|)$'
      )
  ) then
    raise exception 'ASSERT: the admin list RPC must be security definer with an empty search_path';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.oid = 'public.aani_admin_grant_premium_username(text, text, text)'::regprocedure
      and p.prosecdef
  ) then
    raise exception 'ASSERT: the grant RPC must be security definer';
  end if;

  -- قيود السجل لم تُكسر: القيدان موجودان.
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.username_registry'::regclass
      and conname = 'username_registry_claim_shape'
  ) then
    raise exception 'ASSERT: username_registry_claim_shape must stay in place';
  end if;
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'username_registry_one_claim_per_user_idx'
  ) then
    raise exception 'ASSERT: username_registry_one_claim_per_user_idx must stay in place';
  end if;
end $$;

-- =====================================================================
-- 2) المستخدم العادي: كل الأسماء المحمية والمميزة مرفوضة، والحالة لا تكشف الفئة،
--    والمطالبة عبر RPC وREST تفشل معاً
-- =====================================================================
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
set role authenticated;

do $$
declare
  account_b constant uuid := '22222222-2222-2222-2222-222222222222';
  hidden record;
  rejected boolean;
  state text;
begin
  -- كل اسم محمي: لا مطالبة به ولا تحديث مباشر عليه.
  for hidden in select name from public.aani_test_protected_names loop
    rejected := false;
    begin
      perform public.aani_claim_username(hidden.name);
    exception
      when insufficient_privilege or unique_violation or invalid_parameter_value then rejected := true;
    end;
    if not rejected then
      raise exception 'ASSERT: protected name % must not be claimable', hidden.name;
    end if;

    state := public.aani_username_status(hidden.name);
    -- 'no-reply' يحمل شرطة فلا يقبله تطبيع النظام أصلاً فيُعدّ غير صالح؛ وما سواه
    -- يجب ألا يُعرض متاحاً أبداً.
    if hidden.name = 'no-reply' then
      if state <> 'invalid' then
        raise exception 'ASSERT: the hyphenated list entry must read as invalid (got %)', state;
      end if;
    elsif state not in ('reserved', 'blocked', 'claimed', 'unknown') then
      raise exception 'ASSERT: protected name % must never be reported as selectable (got %)',
        hidden.name, state;
    end if;

    rejected := false;
    begin
      update public.profiles set username = hidden.name where id = account_b;
    exception
      when insufficient_privilege or unique_violation or invalid_parameter_value then rejected := true;
    end;
    if not rejected then
      raise exception 'ASSERT: a direct update must not take the protected name %', hidden.name;
    end if;
  end loop;

  -- كل اسم مميز: مرفوض للمستخدم العادي (المملوك لغيري 23505 وغيره reserved).
  for hidden in select name from public.aani_test_premium_names loop
    rejected := false;
    begin
      perform public.aani_claim_username(hidden.name);
    exception
      when insufficient_privilege or unique_violation then rejected := true;
    end;
    if not rejected then
      raise exception 'ASSERT: premium name % must not be claimable by a normal user', hidden.name;
    end if;
  end loop;

  -- الحالة لا تكشف الفئة: القيم المسموحة وحدها، والمحمي والمميز واليدوي either
  -- reserved أو claimed — لا فرق ظاهر في الاستجابة.
  if public.aani_username_status('google') <> 'reserved'
     or public.aani_username_status('admin') <> 'reserved'
     or public.aani_username_status('b') <> 'reserved'
     or public.aani_username_status('GOOGLE') <> 'reserved'
     or public.aani_username_status('  google  ') <> 'reserved' then
    raise exception 'ASSERT: protected and premium names must read as unavailable after normalization';
  end if;
  if public.aani_username_status('@google') <> 'reserved' then
    raise exception 'ASSERT: a leading @ must be normalised before the check';
  end if;
  if public.aani_username_status('a') <> 'claimed' then
    raise exception 'ASSERT: a premium name owned by another account must read as claimed';
  end if;
  if public.aani_username_status('target_one') <> 'claimed' then
    raise exception 'ASSERT: an existing username must read as claimed for another account';
  end if;
  if public.aani_username_status('fresh.name') <> 'available' then
    raise exception 'ASSERT: an ordinary unused username must stay available';
  end if;
  if public.aani_username_status('a b') <> 'invalid' then
    raise exception 'ASSERT: an invalid username must read as invalid';
  end if;
end $$;

-- الرسالة العامة الموحدة حرفياً (استجابة الرفض لا تحمل الفئة).
do $$
declare
  v_message text;
  v_rejected boolean := false;
begin
  begin
    perform public.aani_claim_username('google');
  exception
    when insufficient_privilege then
      v_rejected := true;
      get stacked diagnostics v_message = message_text;
  end;
  if not v_rejected then
    raise exception 'ASSERT: claiming a protected name must be refused';
  end if;
  if v_message is null or position('google' in lower(v_message)) > 0 then
    raise exception 'ASSERT: the refusal must not reveal the protected name or its category (got %)', v_message;
  end if;
end $$;

reset role;

-- =====================================================================
-- 3) المسارات العادية: اسم متاح يُطالب به، التطبيع يعمل، وإعادة حفظ الاسم
--    الحالي لا تفشل (self)، ولا إعادة تسمية تلقائية لحساب قائم
-- =====================================================================
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
set role authenticated;

do $$
declare
  account_c constant uuid := '33333333-3333-3333-3333-333333333333';
  stored text;
begin
  if public.aani_claim_username('  Fresh.Name  ') <> 'fresh.name' then
    raise exception 'ASSERT: an available ordinary username must be claimable after normalisation';
  end if;
  select username into stored from public.profiles where id = account_c;
  if stored <> 'fresh.name' then
    raise exception 'ASSERT: the claimed username must be stored normalised (got %)', stored;
  end if;
  if public.aani_username_status('fresh.name') <> 'self' then
    raise exception 'ASSERT: the owner must see its own username as self';
  end if;
  if public.aani_claim_username('fresh.name') <> 'fresh.name' then
    raise exception 'ASSERT: re-claiming the current username must succeed';
  end if;
  update public.profiles set username = 'fresh.name' where id = account_c;
end $$;

reset role;

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
set role authenticated;

do $$
declare
  account_a constant uuid := '11111111-1111-1111-1111-111111111111';
begin
  -- صاحب الاسم المميز 'a' يحتفظ به ويعيد حفظه بلا مطالبة جديدة.
  if public.aani_username_status('a') <> 'self' then
    raise exception 'ASSERT: the premium owner must see its own name as self';
  end if;
  if public.aani_claim_username('a') <> 'a' then
    raise exception 'ASSERT: the premium owner must keep its own name';
  end if;
  update public.profiles set username = 'a' where id = account_a;
  if public.aani_username_status('a') <> 'self' then
    raise exception 'ASSERT: re-saving the current premium name must keep ownership';
  end if;
end $$;

reset role;

do $$
begin
  if (select username from public.profiles where id = '22222222-2222-2222-2222-222222222222') <> 'user.b' then
    raise exception 'ASSERT: existing accounts must not be renamed automatically';
  end if;
  if (select username from public.profiles where id = '11111111-1111-1111-1111-111111111111') <> 'a' then
    raise exception 'ASSERT: the premium owner must not be renamed automatically';
  end if;
end $$;

-- =====================================================================
-- 4) رفض غير المخوّل: RPC الإدارة محمية admin.users.manage خادمياً
-- =====================================================================
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
set role authenticated;

do $$
declare
  v_rejected boolean;
begin
  v_rejected := false;
  begin
    perform public.aani_admin_premium_usernames();
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: a normal user must not read the admin usernames list';
  end if;

  v_rejected := false;
  begin
    perform public.aani_admin_search_username_owners('target');
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: a normal user must not search accounts through the admin RPC';
  end if;

  v_rejected := false;
  begin
    perform public.aani_admin_reserve_username('nonauthorized');
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: a normal user must not reserve a username';
  end if;

  v_rejected := false;
  begin
    perform public.aani_admin_grant_premium_username('b', 'target_one');
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: a normal user must not grant a premium username';
  end if;

  -- القوائم المخفية غير قابلة للاستدعاء من العميل.
  v_rejected := false;
  begin
    perform public._aani_username_protected_list();
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: the hidden protected list must not be callable by a client role';
  end if;
end $$;

reset role;

-- =====================================================================
-- 5) لوحة الإدارة: القائمة 36 فقط بالترتيب، والعدّادات، والمالك username فقط
-- =====================================================================
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_result jsonb;
  v_rows jsonb;
  v_row jsonb;
  v_index integer;
  v_expected_first text[] := array['a', 'b', 'c', 'd'];
  v_expected_last text[] := array['7', '8', '9'];
begin
  v_result := public.aani_admin_premium_usernames();

  if (v_result ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT: the premium list must succeed for an admin';
  end if;
  if (v_result ->> 'total')::integer <> 36 then
    raise exception 'ASSERT: the admin list must report 36 names (got %)', v_result ->> 'total';
  end if;
  if (v_result ->> 'granted')::integer <> 1 or (v_result ->> 'available')::integer <> 35 then
    raise exception 'ASSERT: the counters must be granted=1 available=35 (got % / %)',
      v_result ->> 'granted', v_result ->> 'available';
  end if;
  if jsonb_array_length(v_result -> 'rows') <> 36 then
    raise exception 'ASSERT: the admin list must return exactly 36 rows';
  end if;

  v_rows := v_result -> 'rows';
  for v_index in 0..35 loop
    v_row := v_rows -> v_index;
    if not exists (
      select 1 from public.aani_test_premium_names t where t.name = v_row ->> 'username'
    ) then
      raise exception 'ASSERT: row % is outside the 36 premium names (%)', v_index, v_row;
    end if;
    -- لا UUID ولا بريد ولا قوائم محمية: ثلاثة مفاتيح فقط.
    if (v_row - 'username' - 'granted' - 'ownerUsername') <> '{}'::jsonb then
      raise exception 'ASSERT: the admin row must expose only username/granted/ownerUsername (%)', v_row;
    end if;
  end loop;

  -- الترتيب الحرفي: a-z ثم 0-9.
  for v_index in 1..4 loop
    if (v_rows -> (v_index - 1) ->> 'username') <> v_expected_first[v_index] then
      raise exception 'ASSERT: the list order must start a,b,c,d (got %)', v_rows -> (v_index - 1);
    end if;
  end loop;
  for v_index in 1..3 loop
    if (v_rows -> (32 + v_index) ->> 'username') <> v_expected_last[v_index] then
      raise exception 'ASSERT: the list order must end 7,8,9 (got %)', v_rows -> (32 + v_index);
    end if;
  end loop;

  -- المالك يُقرأ من الخادم: 'a' مملوك لحسابه، وغيره بلا مالك.
  if (v_rows -> 0 ->> 'granted')::boolean is not true
     or (v_rows -> 0 ->> 'ownerUsername') is distinct from 'a' then
    raise exception 'ASSERT: the owned premium name must be reported with its owner username';
  end if;
  if (v_rows -> 1 ->> 'granted')::boolean is not false
     or (v_rows -> 1 -> 'ownerUsername') <> 'null'::jsonb then
    raise exception 'ASSERT: an unowned premium name must be reported without an owner';
  end if;

  -- لا UUID ولا بريد في أي مكان من الاستجابة.
  if (v_result::text ~ '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}') then
    raise exception 'ASSERT: the admin list must not expose any UUID';
  end if;
  if (v_result::text like '%@%') then
    raise exception 'ASSERT: the admin list must not expose any email';
  end if;
end $$;

-- =====================================================================
-- 6) البحث عن الحساب المستهدف: بالـusername فقط، محدود، وبلا بريد أو UUID
-- =====================================================================
do $$
declare
  v_result jsonb;
  v_rows jsonb;
  v_row jsonb;
begin
  v_result := public.aani_admin_search_username_owners('target');
  if (v_result ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT: the account search must succeed for an admin';
  end if;
  v_rows := v_result -> 'rows';
  if jsonb_array_length(v_rows) <> 2 then
    raise exception 'ASSERT: the prefix search must return the two target accounts (got %)',
      jsonb_array_length(v_rows);
  end if;
  if (v_rows -> 0 ->> 'username') <> 'target_one' or (v_rows -> 1 ->> 'username') <> 'target_two' then
    raise exception 'ASSERT: the search results must be ordered usernames only (%)', v_rows;
  end if;
  for v_row in select * from jsonb_array_elements(v_rows) loop
    if (v_row - 'username') <> '{}'::jsonb then
      raise exception 'ASSERT: a search row must expose the username only (%)', v_row;
    end if;
  end loop;
  if (v_result::text ~ '[0-9a-f]{8}-[0-9a-f]{4}-') or (v_result::text like '%@%') then
    raise exception 'ASSERT: the search must not expose UUID or email (%)', v_result;
  end if;

  -- التطبيع: الأحرف الكبيرة والمسافات.
  if jsonb_array_length(public.aani_admin_search_username_owners('  TARGET_ONE ') -> 'rows') <> 1 then
    raise exception 'ASSERT: the search must normalise the term';
  end if;

  -- الحد الأقصى للنتائج (20) مفروض على الخادم.
  if jsonb_array_length(public.aani_admin_search_username_owners('t', 999) -> 'rows') > 20 then
    raise exception 'ASSERT: the search must cap the rows at 20';
  end if;

  -- البريد ليس حقل بحث.
  if jsonb_array_length(public.aani_admin_search_username_owners('target1@example.com') -> 'rows') <> 0 then
    raise exception 'ASSERT: the search must not match by email';
  end if;

  -- حساب بلا ملف شخصي لا يظهر.
  if jsonb_array_length(public.aani_admin_search_username_owners('noprofile') -> 'rows') <> 0 then
    raise exception 'ASSERT: an account without a profile must not appear';
  end if;

  -- مدخل غير صالح: نتيجة فارغة لا خطأ.
  if jsonb_array_length(public.aani_admin_search_username_owners('') -> 'rows') <> 0
     or jsonb_array_length(public.aani_admin_search_username_owners('a b') -> 'rows') <> 0 then
    raise exception 'ASSERT: an invalid or empty search must return no rows';
  end if;
end $$;

-- =====================================================================
-- 7) الحجز اليدوي: النداءات والرفض من جهة العميل، ثم التدقيق من دور المالك
-- =====================================================================
do $$
declare
  v_result jsonb;
  v_index integer;
  v_name text;
begin
  v_result := public.aani_admin_reserve_username('  Manual.One  ');
  if (v_result ->> 'ok') is distinct from 'true' or (v_result ->> 'username') <> 'manual.one' then
    raise exception 'ASSERT: reserving a valid free username must succeed (%)', v_result;
  end if;

  -- رفض الحجز المكرر.
  v_result := public.aani_admin_reserve_username('manual.one');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: reserving the same username twice must be refused';
  end if;

  -- عدة حجوزات متتابعة بلا حد عددي ثابت.
  for v_index in 1..12 loop
    v_name := 'manual' || v_index::text;
    v_result := public.aani_admin_reserve_username(v_name);
    if (v_result ->> 'ok') is distinct from 'true' then
      raise exception 'ASSERT: manual reservation % must succeed (%)', v_name, v_result;
    end if;
  end loop;

  -- الاسم المستخدم حالياً من حساب مرفوض.
  v_result := public.aani_admin_reserve_username('target_one');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: reserving a username used by an account must be refused';
  end if;

  -- الاسم المحمي ضمن القوائم المخفية مرفوض بالرسالة العامة الموحدة.
  v_result := public.aani_admin_reserve_username('google');
  if (v_result ->> 'ok') is distinct from 'false'
     or (v_result ->> 'error') <> 'اسم المستخدم هذا مستخدم بالفعل' then
    raise exception 'ASSERT: reserving a protected name must fail with the unified message (%)', v_result;
  end if;
  if (v_result::text like '%category%' or v_result::text like '%فئة%') then
    raise exception 'ASSERT: the refusal must not reveal the hidden category';
  end if;

  -- الأسماء المميزة مخصصة لآلية المنح وحدها.
  v_result := public.aani_admin_reserve_username('b');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: reserving a premium name must be refused';
  end if;

  -- الفارغ وغير الصالح.
  v_result := public.aani_admin_reserve_username('   ');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: an empty username must be refused';
  end if;
  v_result := public.aani_admin_reserve_username('bad name!');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: an invalid username must be refused';
  end if;

  -- لا تغيير في أسماء الحسابات القائمة نتيجة أي حجز.
  if (select username from public.profiles where id = '11111111-1111-1111-1111-111111111111') <> 'a'
     or (select username from public.profiles where id = '22222222-2222-2222-2222-222222222222') <> 'user.b'
     or (select username from public.profiles where id = '33333333-3333-3333-3333-333333333333') <> 'fresh.name' then
    raise exception 'ASSERT: manual reservations must not change existing usernames';
  end if;
end $$;

reset role;

do $$
declare
  v_admin constant uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_row public.username_registry%rowtype;
begin
  select * into v_row from public.username_registry where username = 'manual.one';
  if not found then
    raise exception 'ASSERT: the manual reservation must persist in the registry';
  end if;
  if v_row.state <> 'reserved' or v_row.user_id is not null or v_row.reserved_until is not null then
    raise exception 'ASSERT: a manual reservation must be a permanent reserved row (%)', v_row;
  end if;
  if v_row.actor_kind <> 'admin' or v_row.actor_id is distinct from v_admin then
    raise exception 'ASSERT: the manual reservation must record the admin actor';
  end if;
  if (select count(*) from public.username_registry
      where username like 'manual%' and state = 'reserved' and user_id is null) <> 13 then
    raise exception 'ASSERT: every sequential manual reservation must persist';
  end if;

  if (select count(*) from public.username_registry_audit
      where username = 'manual.one' and new_state = 'reserved'
        and actor_kind = 'admin' and actor_id = v_admin) <> 1 then
    raise exception 'ASSERT: the manual reservation must be audited once with actor_kind=admin';
  end if;
  if (select count(*) from public.aani_admin_audit_log
      where action = 'reserve_username' and ref_id = 'manual.one'
        and actor_user_id = v_admin and result = 'ok') <> 1 then
    raise exception 'ASSERT: the manual reservation must be written to the admin audit log';
  end if;
  if (select count(*) from public.aani_admin_audit_log
      where action = 'reserve_username' and result = 'ok') <> 13 then
    raise exception 'ASSERT: each successful reservation must have exactly one admin audit row';
  end if;
end $$;

-- الحجز اليدوي يبقى محجوزاً: مستخدم آخر يراه غير متاح ولا يطالب به ولا يكتبه REST.
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
set role authenticated;

do $$
declare
  account_b constant uuid := '22222222-2222-2222-2222-222222222222';
  rejected boolean;
begin
  if public.aani_username_status('manual.one') <> 'reserved' then
    raise exception 'ASSERT: a manual reservation must stay visible to users as unavailable';
  end if;

  rejected := false;
  begin
    perform public.aani_claim_username('manual.one');
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then
    raise exception 'ASSERT: a manual reservation must not be claimable';
  end if;

  rejected := false;
  begin
    update public.profiles set username = 'manual.one' where id = account_b;
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then
    raise exception 'ASSERT: a manual reservation must not be bypassed by a direct update';
  end if;
end $$;

reset role;

-- =====================================================================
-- 8) منح الأسماء المميزة: معاملة واحدة، تحرير الاسم السابق، التدقيق،
--    idempotency، الرفض، والتراجع الكامل
-- =====================================================================
insert into public.aani_test_counts (label, registry_count, admin_count)
select 'before_grant',
       (select count(*) from public.username_registry_audit),
       (select count(*) from public.aani_admin_audit_log);

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_result jsonb;
  v_target_one constant uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
begin
  -- منح 'B' (أحرف كبيرة) إلى target_one.
  v_result := public.aani_admin_grant_premium_username('B', 'target_one');
  if (v_result ->> 'ok') is distinct from 'true'
     or (v_result ->> 'changed')::boolean is not true
     or (v_result ->> 'username') <> 'b'
     or (v_result ->> 'previousUsername') <> 'target_one' then
    raise exception 'ASSERT: granting a premium name must succeed (%)', v_result;
  end if;
  if (select username from public.profiles where id = v_target_one) <> 'b' then
    raise exception 'ASSERT: profiles.username must be updated by the grant';
  end if;
end $$;

reset role;

do $$
declare
  v_admin constant uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_target_one constant uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
begin
  if (select state from public.username_registry where username = 'b') <> 'claimed'
     or (select user_id from public.username_registry where username = 'b') is distinct from v_target_one then
    raise exception 'ASSERT: the registry must mark the premium name claimed by the target';
  end if;
  if (select state from public.username_registry where username = 'target_one') <> 'available'
     or (select user_id from public.username_registry where username = 'target_one') is not null then
    raise exception 'ASSERT: the previous ordinary username must be released';
  end if;
  if (select count(*) from public.aani_username_grant_context) <> 0 then
    raise exception 'ASSERT: the grant context must be removed at the end of the grant';
  end if;

  -- تدقيق التحرير والمنح بـactor_kind=admin وهوية auth.uid().
  if (select count(*) from public.username_registry_audit
      where username = 'target_one' and previous_state = 'claimed' and new_state = 'available'
        and previous_user_id = v_target_one and actor_kind = 'admin' and actor_id = v_admin
        and reason like '%rename%') <> 1 then
    raise exception 'ASSERT: releasing the previous username must be audited as an admin action';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'b' and previous_state = 'reserved' and new_state = 'claimed'
        and new_user_id = v_target_one and actor_kind = 'admin' and actor_id = v_admin) <> 1 then
    raise exception 'ASSERT: granting the premium name must be audited as an admin action';
  end if;
  if (select count(*) from public.aani_admin_audit_log
      where action = 'grant_premium_username' and actor_user_id = v_admin
        and target_id = v_target_one and ref_id = 'b' and result = 'ok') <> 1 then
    raise exception 'ASSERT: the grant must be written to the admin audit log';
  end if;
end $$;

insert into public.aani_test_counts (label, registry_count, admin_count)
select 'after_grant',
       (select count(*) from public.username_registry_audit),
       (select count(*) from public.aani_admin_audit_log)
on conflict (label) do update
  set registry_count = excluded.registry_count,
      admin_count = excluded.admin_count;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_result jsonb;
  v_account_c constant uuid := '33333333-3333-3333-3333-333333333333';
begin
  -- idempotent: المنح نفسه للمالك نفسه يعيد changed=false.
  v_result := public.aani_admin_grant_premium_username('b', 'b');
  if (v_result ->> 'ok') is distinct from 'true' or (v_result ->> 'changed')::boolean is not false then
    raise exception 'ASSERT: re-granting to the same owner must be idempotent (%)', v_result;
  end if;

  -- اسم مميز ثانٍ للحساب نفسه مرفوض.
  v_result := public.aani_admin_grant_premium_username('c', 'b');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: an account must not own two premium names';
  end if;

  -- الاسم الممنوح لحساب آخر مرفوض.
  v_result := public.aani_admin_grant_premium_username('a', 'fresh.name');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: a premium name owned by another account must not be re-granted';
  end if;

  -- اسم خارج القائمة الـ36 مرفوض.
  v_result := public.aani_admin_grant_premium_username('google', 'target_two');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: a name outside the 36 must not be granted as premium';
  end if;

  -- مستخدم غير موجود أو بلا ملف شخصي مرفوض.
  v_result := public.aani_admin_grant_premium_username('d', 'ghost');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: granting to a missing account must be refused';
  end if;
  v_result := public.aani_admin_grant_premium_username('d', 'noprofile');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: granting to an account without a profile must be refused';
  end if;
  v_result := public.aani_admin_grant_premium_username('d', '');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: granting without a target username must be refused';
  end if;

  -- 'x' اسم مميز وهو أيضاً في القائمة المحمية C: المنح يتجاوز الحجز الإداري الموثوق.
  v_result := public.aani_admin_grant_premium_username('x', 'fresh.name');
  if (v_result ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT: granting a premium name that is also listed as protected must work (%)', v_result;
  end if;
  if (select username from public.profiles where id = v_account_c) <> 'x' then
    raise exception 'ASSERT: the target must own the granted premium name';
  end if;

  -- حساب آخر لا يراه متاحاً ولا self (يُعرض محجوزاً/مملوكاً بلا كشف الفئة).
  if public.aani_username_status('x') not in ('reserved', 'claimed') then
    raise exception 'ASSERT: a granted premium name must read as unavailable to others';
  end if;
end $$;

reset role;

do $$
declare
  v_before jsonb;
begin
  -- الرفضات وإعادة المنح لم تضف أي سطر تدقيق قبل منح 'x'.
  select to_jsonb(t) into v_before from public.aani_test_counts t where label = 'after_grant';
  -- سطرا منح 'x' (تحرير fresh.name + منح x) وسطرًا تدقيق إداري: ثلاثة إضافات فقط.
  if (select count(*) from public.username_registry_audit) <> (v_before ->> 'registry_count')::bigint + 2 then
    raise exception 'ASSERT: only the x grant may add registry audit rows (refusals and idempotent grants stay silent)';
  end if;
  if (select count(*) from public.aani_admin_audit_log) <> (v_before ->> 'admin_count')::bigint + 1 then
    raise exception 'ASSERT: only the x grant may add an admin audit row';
  end if;
  if (select state from public.username_registry where username = 'fresh.name') <> 'available' then
    raise exception 'ASSERT: an ordinary previous username must be released on a premium grant';
  end if;
  if (select state from public.username_registry where username = 'x') <> 'claimed'
     or (select user_id from public.username_registry where username = 'x')
        is distinct from '33333333-3333-3333-3333-333333333333' then
    raise exception 'ASSERT: the granted premium name must be claimed by its new owner';
  end if;
  if (select count(*) from public.aani_username_grant_context) <> 0 then
    raise exception 'ASSERT: the grant context must never be left behind';
  end if;
end $$;

-- التراجع الكامل: فشل داخل المعاملة بعد خطوات المنح لا يترك أي تغيير.
insert into public.aani_test_counts (label, registry_count, admin_count)
select 'before_rollback',
       (select count(*) from public.username_registry_audit),
       (select count(*) from public.aani_admin_audit_log)
on conflict (label) do update
  set registry_count = excluded.registry_count,
      admin_count = excluded.admin_count;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
begin
  begin
    perform public.aani_admin_grant_premium_username('e', 'b');
    raise exception 'forced rollback';
  exception
    when others then
      if sqlerrm <> 'forced rollback' then raise; end if;
  end;
end $$;

reset role;

do $$
declare
  v_target constant uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_before jsonb;
begin
  select to_jsonb(t) into v_before from public.aani_test_counts t where label = 'before_rollback';
  if (select username from public.profiles where id = v_target) <> 'b' then
    raise exception 'ASSERT: a failed grant must roll back the profile change';
  end if;
  if (select state from public.username_registry where username = 'e') <> 'reserved'
     or (select user_id from public.username_registry where username = 'e') is not null then
    raise exception 'ASSERT: a failed grant must roll back the premium registry row';
  end if;
  if (select state from public.username_registry where username = 'b') <> 'claimed' then
    raise exception 'ASSERT: a failed grant must keep the previous ownership';
  end if;
  if (select count(*) from public.username_registry_audit) <> (v_before ->> 'registry_count')::bigint
     or (select count(*) from public.aani_admin_audit_log) <> (v_before ->> 'admin_count')::bigint then
    raise exception 'ASSERT: a failed grant must not leave audit rows';
  end if;
  if (select count(*) from public.aani_username_grant_context) <> 0 then
    raise exception 'ASSERT: a failed grant must clear the grant context';
  end if;
end $$;

-- =====================================================================
-- 9) حذف الحساب وتعطيله: الاسم المميز يبقى محجوزاً دائماً، والعادي يتحرر
-- =====================================================================
insert into auth.users (id, email) values
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'delpremium@example.com'),
  ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'delnormal@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name) values
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'normal_del_pre', 'Del Premium'),
  ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'normal_del', 'Del Normal')
on conflict (id) do nothing;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_result jsonb;
begin
  -- منح 'd' لحساب ثم حذفه، ومنح 'c' لحساب target_two لاختبار التعطيل.
  v_result := public.aani_admin_grant_premium_username('d', 'normal_del_pre');
  if (v_result ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT: the premium grant before deletion must succeed (%)', v_result;
  end if;
  v_result := public.aani_admin_grant_premium_username('c', 'target_two');
  if (v_result ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT: the premium grant to target_two must succeed (%)', v_result;
  end if;
end $$;

reset role;

do $$
begin
  -- تعطيل/تعديل بيانات الحساب المالك لـ'c' (target_two) لا يحرر الاسم المميز.
  update public.profiles
  set full_name = 'Target Two Suspended', updated_at = now()
  where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  if (select state from public.username_registry where username = 'c') <> 'claimed'
     or (select user_id from public.username_registry where username = 'c')
        is distinct from 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' then
    raise exception 'ASSERT: deactivating or editing an account must not release its premium name';
  end if;
  if (select username from public.profiles where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc') <> 'c' then
    raise exception 'ASSERT: editing a profile must not change the granted premium name';
  end if;
end $$;

delete from auth.users where id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

do $$
begin
  if exists (select 1 from public.profiles where id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') then
    raise exception 'ASSERT: deleting the account must delete its profile';
  end if;
  if (select state from public.username_registry where username = 'd') <> 'reserved' then
    raise exception 'ASSERT: deleting the owner must keep the premium name reserved';
  end if;
  if (select user_id from public.username_registry where username = 'd') is not null
     or (select reserved_until from public.username_registry where username = 'd') is not null then
    raise exception 'ASSERT: the retained premium name must have no owner and no expiry';
  end if;
  if not exists (
    select 1 from public.username_registry_audit
    where username = 'd' and previous_state = 'claimed' and new_state = 'reserved'
      and previous_user_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
      and reason like '%retained%'
  ) then
    raise exception 'ASSERT: retaining the premium name after deletion must be audited';
  end if;
end $$;

-- الاسم المميز المحتفظ به لا يُطالب به ولا يُكتب REST.
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
set role authenticated;

do $$
declare
  account_b constant uuid := '22222222-2222-2222-2222-222222222222';
  rejected boolean;
begin
  if public.aani_username_status('d') <> 'reserved' then
    raise exception 'ASSERT: a retained premium name must stay unavailable to users';
  end if;
  rejected := false;
  begin
    perform public.aani_claim_username('d');
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then
    raise exception 'ASSERT: a retained premium name must not be claimable';
  end if;
  rejected := false;
  begin
    update public.profiles set username = 'd' where id = account_b;
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then
    raise exception 'ASSERT: a retained premium name must not be taken by a direct update';
  end if;
end $$;

reset role;

-- حذف حساب باسم عادي يبقى على سلوكه: السجل يُحذف معه ويُحرَّر الاسم.
delete from auth.users where id = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

do $$
begin
  if exists (select 1 from public.profiles where id = 'ffffffff-ffff-4fff-8fff-ffffffffffff') then
    raise exception 'ASSERT: deleting the ordinary account must delete its profile';
  end if;
  if exists (select 1 from public.username_registry where username = 'normal_del') then
    raise exception 'ASSERT: an ordinary username must still be freed on account deletion';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
set role authenticated;
do $$
begin
  if public.aani_username_status('normal_del') <> 'available' then
    raise exception 'ASSERT: an ordinary freed username must be available again';
  end if;
end $$;
reset role;

-- =====================================================================
-- 10) القيود والفهارس وسجل التدقيق: لا كسر ولا وصول للعميل
-- =====================================================================
do $$
declare
  account_b uuid := '22222222-2222-2222-2222-222222222222';
begin
  -- username_registry_one_claim_per_user_idx: لا مطالبتان لنفس الحساب.
  begin
    insert into public.username_registry (username, state, user_id, actor_kind)
    values ('second_claim_check', 'claimed', account_b, 'system');
    raise exception 'ASSERT: a second claimed row for the same account must violate the unique index';
  exception
    when unique_violation then null;
  end;

  -- username_registry_claim_shape: صف claimed بلا مالك مرفوض، وreserved بمالك مرفوض.
  begin
    insert into public.username_registry (username, state, user_id, actor_kind)
    values ('shape_check_one', 'claimed', null, 'system');
    raise exception 'ASSERT: claimed without an owner must violate the claim shape';
  exception
    when check_violation then null;
  end;
  begin
    insert into public.username_registry (username, state, user_id, actor_kind)
    values ('shape_check_two', 'reserved', account_b, 'system');
    raise exception 'ASSERT: reserved with an owner must violate the claim shape';
  exception
    when check_violation then null;
  end;

  -- المفتاح الأجنبي ما زال ON DELETE CASCADE لكنه يشير إلى profiles (المقفل
  -- أصلاً في معاملة تغيير الاسم) لمنع الجمود مع حذف الحساب، مع بقاء سلسلة
  -- الحذف auth.users → profiles → username_registry.
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.username_registry'::regclass
      and contype = 'f'
      and confrelid = 'public.profiles'::regclass
      and confdeltype = 'c'
  ) then
    raise exception 'ASSERT: the registry must keep its cascade foreign key to profiles';
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'f'
      and confrelid = 'auth.users'::regclass
      and confdeltype = 'c'
  ) then
    raise exception 'ASSERT: profiles must keep its cascade foreign key to auth.users';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
set role authenticated;

do $$
begin
  begin
    perform 1 from public.username_registry limit 1;
    raise exception 'ASSERT: authenticated must not read the registry';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.username_registry_audit limit 1;
    raise exception 'ASSERT: authenticated must not read the registry audit log';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.aani_username_grant_context limit 1;
    raise exception 'ASSERT: authenticated must not read the grant context';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.aani_admin_audit_log limit 1;
    raise exception 'ASSERT: authenticated must not read the admin audit log directly';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.username_registry (username, state, actor_kind)
    values ('client_written', 'reserved', 'admin');
    raise exception 'ASSERT: authenticated must not write the registry directly';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.username_registry set state = 'available' where username = 'b';
    raise exception 'ASSERT: authenticated must not update the registry directly';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;

-- =====================================================================
-- 11) دورة حياة سجل التدقيق: كل انتقال حقيقي يُسجَّل، وإعادة المنح بعد
--     الفقد تُسجَّل من جديد، وإعادة الحفظ/المنح الحالي idempotent بلا تكرار،
--     وسجلات التدقيق التاريخية لا تُمسّ.
-- =====================================================================
insert into auth.users (id, email) values
  ('a2a2a2a2-0000-4000-8000-000000000001', 'lifecycle_owner@example.com'),
  ('a2a2a2a2-0000-4000-8000-000000000002', 'lifecycle_other@example.com'),
  ('a2a2a2a2-0000-4000-8000-000000000003', 'lifecycle_new@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name) values
  ('a2a2a2a2-0000-4000-8000-000000000001', 'lifecycle_owner', 'Lifecycle Owner'),
  ('a2a2a2a2-0000-4000-8000-000000000002', 'lifecycle_other', 'Lifecycle Other'),
  ('a2a2a2a2-0000-4000-8000-000000000003', 'lifecycle_new', 'Lifecycle New')
on conflict (id) do nothing;

create table if not exists public.aani_test_audit_baseline (
  label text primary key,
  max_id bigint not null,
  row_count bigint not null,
  fingerprint text not null
);
revoke all on table public.aani_test_audit_baseline from public, anon, authenticated;

do $$
declare
  v_max bigint;
  v_count bigint;
  v_fp text;
begin
  select coalesce(max(id), 0), count(*) into v_max, v_count
  from public.username_registry_audit;
  select coalesce(md5(string_agg(row_to_json(t)::text, '|' order by t.id)), '')
    into v_fp
  from public.username_registry_audit as t
  where t.id <= v_max;
  insert into public.aani_test_audit_baseline (label, max_id, row_count, fingerprint)
  values ('pre_lifecycle', v_max, v_count, v_fp)
  on conflict (label) do update
    set max_id = excluded.max_id,
        row_count = excluded.row_count,
        fingerprint = excluded.fingerprint;
end $$;

-- (أ) منح أول مرة لاسم عادي + إعادة حفظ الاسم نفسه بلا تكرار.
select set_config('request.jwt.claim.sub', 'a2a2a2a2-0000-4000-8000-000000000001', false);
set role authenticated;
do $$
declare
  v_owner constant uuid := 'a2a2a2a2-0000-4000-8000-000000000001';
begin
  if public.aani_claim_username('lifecycle_first') <> 'lifecycle_first' then
    raise exception 'ASSERT: the first claim must succeed';
  end if;
  -- إعادة المطالبة وإعادة حفظ الاسم نفسه: ليستا انتقالاً جديداً.
  perform public.aani_claim_username('lifecycle_first');
  update public.profiles set username = 'lifecycle_first' where id = v_owner;
end $$;
reset role;

do $$
declare
  v_owner constant uuid := 'a2a2a2a2-0000-4000-8000-000000000001';
begin
  if (select count(*) from public.username_registry_audit
      where username = 'lifecycle_first' and new_state = 'claimed'
        and new_user_id = v_owner and previous_state is null
        and previous_user_id is null and actor_kind = 'system' and actor_id = v_owner) <> 1 then
    raise exception 'ASSERT: the first claim must add exactly one correct audit row';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'lifecycle_first' and new_state = 'claimed') <> 1 then
    raise exception 'ASSERT: re-saving the same held username must not duplicate the audit row';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'lifecycle_owner' and previous_state = 'claimed' and new_state = 'available'
        and previous_user_id = v_owner and new_user_id is null) <> 1 then
    raise exception 'ASSERT: releasing the previous username on the first claim must be audited once';
  end if;
  if (select state from public.username_registry where username = 'lifecycle_first') <> 'claimed'
     or (select user_id from public.username_registry where username = 'lifecycle_first') is distinct from v_owner then
    raise exception 'ASSERT: lifecycle_first must be claimed by its owner';
  end if;
  if (select state from public.username_registry where username = 'lifecycle_owner') <> 'available' then
    raise exception 'ASSERT: the previous ordinary username must be released';
  end if;
end $$;

-- (ب) تحرير الاسم بتغيير الاسم، ثم إعادة منحه للمالك نفسه بعد الفقد: سطر جديد.
select set_config('request.jwt.claim.sub', 'a2a2a2a2-0000-4000-8000-000000000001', false);
set role authenticated;
do $$
declare
  v_owner constant uuid := 'a2a2a2a2-0000-4000-8000-000000000001';
begin
  update public.profiles set username = 'lifecycle_second' where id = v_owner;
  update public.profiles set username = 'lifecycle_first' where id = v_owner;
end $$;
reset role;

do $$
declare
  v_owner constant uuid := 'a2a2a2a2-0000-4000-8000-000000000001';
begin
  if (select count(*) from public.username_registry_audit
      where username = 'lifecycle_first' and previous_state = 'claimed' and new_state = 'available'
        and previous_user_id = v_owner and actor_id = v_owner and actor_kind = 'system'
        and reason = 'username released by rename') <> 1 then
    raise exception 'ASSERT: releasing lifecycle_first must be audited exactly once';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'lifecycle_second' and previous_state = 'claimed' and new_state = 'available'
        and previous_user_id = v_owner) <> 1 then
    raise exception 'ASSERT: releasing lifecycle_second must be audited exactly once';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'lifecycle_first' and new_state = 'claimed' and new_user_id = v_owner) <> 2 then
    raise exception 'ASSERT: re-granting a previously held name to the same owner must add a new claim audit row';
  end if;
  if (select count(distinct id) from public.username_registry_audit
      where username = 'lifecycle_first' and new_state = 'claimed' and new_user_id = v_owner) <> 2 then
    raise exception 'ASSERT: the two claim audit rows must be distinct genuine events';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'lifecycle_second' and new_state = 'claimed' and new_user_id = v_owner) <> 1 then
    raise exception 'ASSERT: the intermediate claim must be audited once';
  end if;
end $$;

-- (ج) منح اسم مميز إداريًا: تحرير الاسم السابق بـactor_kind=admin والسبب الإداري.
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;
do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_grant_premium_username('g', 'lifecycle_other', 'سبب اختباري للمنح');
  if (v_result ->> 'ok') is distinct from 'true'
     or (v_result ->> 'changed')::boolean is not true
     or (v_result ->> 'previousUsername') <> 'lifecycle_other' then
    raise exception 'ASSERT: the lifecycle premium grant must succeed (%)', v_result;
  end if;
end $$;
reset role;

do $$
declare
  v_admin constant uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_other constant uuid := 'a2a2a2a2-0000-4000-8000-000000000002';
begin
  if (select state || ':' || coalesce(user_id::text, '') from public.username_registry where username = 'g')
     is distinct from 'claimed:' || v_other then
    raise exception 'ASSERT: g must be claimed by lifecycle_other';
  end if;
  if (select state from public.username_registry where username = 'lifecycle_other') <> 'available' then
    raise exception 'ASSERT: the previous ordinary name must be released by the premium grant';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'lifecycle_other' and previous_state = 'claimed' and new_state = 'available'
        and previous_user_id = v_other and new_user_id is null
        and actor_kind = 'admin' and actor_id = v_admin
        and reason = 'username released by rename: سبب اختباري للمنح') <> 1 then
    raise exception 'ASSERT: the released previous name must record previous/actor/reason correctly';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'g' and previous_state = 'reserved' and new_state = 'claimed'
        and previous_user_id is null and new_user_id = v_other
        and actor_kind = 'admin' and actor_id = v_admin
        and reason = 'سبب اختباري للمنح') <> 1 then
    raise exception 'ASSERT: the premium grant must record the new owner, admin actor and reason';
  end if;
end $$;

-- (د) إعادة منح g للمالك الحالي: idempotent بلا أي سطر تدقيق إضافي.
insert into public.aani_test_counts (label, registry_count, admin_count)
select 'lifecycle_before_idempotent_grant',
       (select count(*) from public.username_registry_audit),
       (select count(*) from public.aani_admin_audit_log)
on conflict (label) do update
  set registry_count = excluded.registry_count,
      admin_count = excluded.admin_count;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;
do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_grant_premium_username('g', 'g');
  if (v_result ->> 'ok') is distinct from 'true' or (v_result ->> 'changed')::boolean is not false then
    raise exception 'ASSERT: re-granting the held premium name must be idempotent (%)', v_result;
  end if;
end $$;
reset role;
do $$
declare
  v_other constant uuid := 'a2a2a2a2-0000-4000-8000-000000000002';
  v_before jsonb;
begin
  select to_jsonb(t) into v_before
  from public.aani_test_counts as t
  where t.label = 'lifecycle_before_idempotent_grant';
  if (select count(*) from public.username_registry_audit) <> (v_before ->> 'registry_count')::bigint
     or (select count(*) from public.aani_admin_audit_log) <> (v_before ->> 'admin_count')::bigint then
    raise exception 'ASSERT: the idempotent re-grant must not add any audit row';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'g' and new_state = 'claimed' and new_user_id = v_other) <> 1 then
    raise exception 'ASSERT: the held premium name must still have exactly one claim audit row';
  end if;
end $$;

-- (هـ) المالك يترك الاسم المميز: يبقى reserved، ثم يُعاد منحه للمالك نفسه بعد الفقد
--      فيُسجَّل حدث منح جديد (سطر ثانٍ) بلا أي ازدواج.
select set_config('request.jwt.claim.sub', 'a2a2a2a2-0000-4000-8000-000000000002', false);
set role authenticated;
do $$
declare
  v_other constant uuid := 'a2a2a2a2-0000-4000-8000-000000000002';
begin
  update public.profiles set username = 'lifecycle_other2' where id = v_other;
end $$;
reset role;

do $$
declare
  v_other constant uuid := 'a2a2a2a2-0000-4000-8000-000000000002';
begin
  if (select state from public.username_registry where username = 'g') <> 'reserved'
     or (select user_id from public.username_registry where username = 'g') is not null
     or (select reserved_until from public.username_registry where username = 'g') is not null then
    raise exception 'ASSERT: a premium name left by its owner must stay permanently reserved';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'g' and previous_state = 'claimed' and new_state = 'reserved'
        and previous_user_id = v_other and new_user_id is null) <> 1 then
    raise exception 'ASSERT: leaving the premium name must be audited once as a release';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'g' and new_state = 'claimed' and new_user_id = v_other) <> 1 then
    raise exception 'ASSERT: leaving the premium name must not duplicate its claim audit';
  end if;
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;
do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_grant_premium_username('g', 'lifecycle_other2', 'إعادة منح اختبارية');
  if (v_result ->> 'ok') is distinct from 'true'
     or (v_result ->> 'changed')::boolean is not true
     or (v_result ->> 'previousUsername') <> 'lifecycle_other2' then
    raise exception 'ASSERT: re-granting the premium name after loss must succeed (%)', v_result;
  end if;
end $$;
reset role;

do $$
declare
  v_admin constant uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_other constant uuid := 'a2a2a2a2-0000-4000-8000-000000000002';
begin
  if (select state || ':' || coalesce(user_id::text, '') from public.username_registry where username = 'g')
     is distinct from 'claimed:' || v_other then
    raise exception 'ASSERT: g must be claimed by its original owner again';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'g' and previous_state = 'reserved' and new_state = 'claimed'
        and new_user_id = v_other and actor_kind = 'admin' and actor_id = v_admin
        and reason = 'إعادة منح اختبارية') <> 1 then
    raise exception 'ASSERT: the re-grant after loss must add a new admin claim audit row';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'g' and new_state = 'claimed' and new_user_id = v_other) <> 2 then
    raise exception 'ASSERT: g must hold exactly two genuine claim events for the same owner';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'lifecycle_other2' and previous_state = 'claimed' and new_state = 'available'
        and previous_user_id = v_other and actor_kind = 'admin' and actor_id = v_admin
        and reason = 'username released by rename: إعادة منح اختبارية') <> 1 then
    raise exception 'ASSERT: the re-grant must record the released previous name correctly';
  end if;
  if (select count(*) from public.aani_admin_audit_log
      where action = 'grant_premium_username' and ref_id = 'g' and result = 'ok') <> 2 then
    raise exception 'ASSERT: two real grants must add exactly two admin audit rows';
  end if;
end $$;

-- (و) منح الاسم المميز لمستخدم جديد، ثم مطالبة مستخدم آخر باسم عادي سبق لغيره.
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;
do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_grant_premium_username('h', 'lifecycle_new', 'منح مستخدم جديد');
  if (v_result ->> 'ok') is distinct from 'true'
     or (v_result ->> 'changed')::boolean is not true
     or (v_result ->> 'previousUsername') <> 'lifecycle_new' then
    raise exception 'ASSERT: granting a premium name to a new account must succeed (%)', v_result;
  end if;
end $$;
reset role;

do $$
declare
  v_admin constant uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_other constant uuid := 'a2a2a2a2-0000-4000-8000-000000000002';
  v_new constant uuid := 'a2a2a2a2-0000-4000-8000-000000000003';
begin
  if (select count(*) from public.username_registry_audit
      where username = 'h' and previous_state = 'reserved' and new_state = 'claimed'
        and previous_user_id is null and new_user_id = v_new
        and actor_kind = 'admin' and actor_id = v_admin
        and reason = 'منح مستخدم جديد') <> 1 then
    raise exception 'ASSERT: the grant to a new owner must record the new owner and reason';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'lifecycle_new' and previous_state = 'claimed' and new_state = 'available'
        and previous_user_id = v_new and actor_kind = 'admin' and actor_id = v_admin) <> 1 then
    raise exception 'ASSERT: the new owner''s previous name must be released and recorded';
  end if;
  -- lifecycle_other2 سبق أنه كان لـlifecycle_other ثم صار متاحاً: منحه لمستخدم
  -- آخر يسجل المالك السابق في سطر التحرير والمالك الجديد في سطر المطالبة.
  if (select count(*) from public.username_registry_audit
      where username = 'lifecycle_other2' and previous_state = 'claimed' and new_state = 'available'
        and previous_user_id = v_other) <> 1 then
    raise exception 'ASSERT: the previous owner of lifecycle_other2 must be recorded';
  end if;
end $$;

select set_config('request.jwt.claim.sub', 'a2a2a2a2-0000-4000-8000-000000000001', false);
set role authenticated;
do $$
declare
  v_owner constant uuid := 'a2a2a2a2-0000-4000-8000-000000000001';
begin
  update public.profiles set username = 'lifecycle_other2' where id = v_owner;
end $$;
reset role;

do $$
declare
  v_owner constant uuid := 'a2a2a2a2-0000-4000-8000-000000000001';
begin
  if (select count(*) from public.username_registry_audit
      where username = 'lifecycle_other2' and previous_state = 'available' and new_state = 'claimed'
        and previous_user_id is null and new_user_id = v_owner
        and actor_kind = 'system' and actor_id = v_owner) <> 1 then
    raise exception 'ASSERT: claiming a previously owned free name must record the new owner once';
  end if;
  if (select username from public.profiles where id = v_owner) <> 'lifecycle_other2' then
    raise exception 'ASSERT: the new owner must hold lifecycle_other2';
  end if;
end $$;

-- (ز) سجلات التدقيق التاريخية لم تُحذف ولم تتغير قيمها.
do $$
declare
  v_baseline public.aani_test_audit_baseline%rowtype;
  v_count bigint;
  v_fp text;
begin
  select * into v_baseline from public.aani_test_audit_baseline where label = 'pre_lifecycle';
  if not found then
    raise exception 'ASSERT: the audit baseline snapshot is missing';
  end if;
  select count(*), coalesce(md5(string_agg(row_to_json(t)::text, '|' order by t.id)), '')
    into v_count, v_fp
  from public.username_registry_audit as t
  where t.id <= v_baseline.max_id;
  if v_count <> v_baseline.row_count or v_fp <> v_baseline.fingerprint then
    raise exception 'ASSERT: historical audit rows must stay unchanged (count % vs %, fingerprint % vs %)',
      v_count, v_baseline.row_count, v_fp, v_baseline.fingerprint;
  end if;
  if (select count(*) from public.username_registry_audit) <= v_baseline.row_count then
    raise exception 'ASSERT: the lifecycle must add audit rows without deleting old ones';
  end if;
end $$;

-- =====================================================================
-- 12) اسم الحساب الرسمي ani (20280205000000): للحساب الرسمي الموثوق وحده،
--     ويبقى محجوزاً عن المستخدم العادي من دون تغيير قوائم الأسماء الأخرى.
-- =====================================================================
insert into auth.users (id, email) values
  ('0f0f0f0f-0f0f-4f0f-8f0f-000000000001', 'official_holder@example.com')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name) values
  ('0f0f0f0f-0f0f-4f0f-8f0f-000000000001', 'official_holder', 'Official Holder')
on conflict (id) do nothing;
insert into public.aani_admin_accounts (user_id, capability) values
  ('0f0f0f0f-0f0f-4f0f-8f0f-000000000001', 'official')
on conflict (user_id) do update set capability = excluded.capability;

do $$
declare
  v_premium text[] := public._aani_username_premium_names();
  v_protected text[] := public._aani_username_protected_list();
  v_official_names text[] := public._aani_username_official_account_names();
begin
  -- ani ليس من الأسماء المميزة الـ36 ولا من القوائم المحمية، والقوائم الأخرى كما هي.
  if cardinality(v_premium) <> 36 or public._aani_username_is_premium('ani') then
    raise exception 'ASSERT: ani must not be added to the premium list';
  end if;
  if v_official_names is distinct from array['ani']::text[] then
    raise exception 'ASSERT: ani must be the only official-account name (got %)', v_official_names;
  end if;
  if public._aani_username_is_protected('ani') then
    raise exception 'ASSERT: ani must stay outside the protected lists';
  end if;
  if not public._aani_username_is_protected('admin')
     or not public._aani_username_is_protected('google')
     or not public._aani_username_is_protected('instagram')
     or not public._aani_username_is_premium('a')
     or cardinality(v_protected) = 0 then
    raise exception 'ASSERT: other protected and premium names must remain unchanged';
  end if;
  -- السجل يبدأ reserved بلا مالك (لا يوجد ani سابق في قاعدة الاختبار).
  if (select state from public.username_registry where username = 'ani') <> 'reserved'
     or (select user_id from public.username_registry where username = 'ani') is not null then
    raise exception 'ASSERT: ani must start as a permanent reserved row';
  end if;
end $$;

-- المستخدم العادي: ani محجوز عنه بكل صيغ التطبيع، ولا يطالب به ولا يكتبه REST.
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
set role authenticated;

do $$
declare
  account_b constant uuid := '22222222-2222-2222-2222-222222222222';
  rejected boolean;
begin
  if public.aani_username_status('ani') <> 'reserved'
     or public.aani_username_status('ANI') <> 'reserved'
     or public.aani_username_status('Ani') <> 'reserved' then
    raise exception 'ASSERT: ani must read as reserved to a normal user in every case';
  end if;

  rejected := false;
  begin
    perform public.aani_claim_username('ani');
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then
    raise exception 'ASSERT: a normal user must not claim ani';
  end if;

  rejected := false;
  begin
    update public.profiles set username = 'ani' where id = account_b;
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then
    raise exception 'ASSERT: a normal user must not take ani by direct update';
  end if;
end $$;

-- الحساب الرسمي الموثوق: يرى ani متاحاً ثم يطالب به ويصبح مالكه.
select set_config('request.jwt.claim.sub', '0f0f0f0f-0f0f-4f0f-8f0f-000000000001', false);
set role authenticated;

do $$
declare
  v_official constant uuid := '0f0f0f0f-0f0f-4f0f-8f0f-000000000001';
begin
  if public.aani_username_status('ani') <> 'available' then
    raise exception 'ASSERT: the official account must see ani as selectable';
  end if;
  if public.aani_claim_username('Ani') <> 'ani' then
    raise exception 'ASSERT: the official account must claim ani with normalisation';
  end if;
  if (select username from public.profiles where id = v_official) <> 'ani' then
    raise exception 'ASSERT: the official account must hold ani';
  end if;
  if public.aani_username_status('ani') <> 'self' then
    raise exception 'ASSERT: the official owner must see ani as self';
  end if;
end $$;

reset role;

do $$
declare
  v_official constant uuid := '0f0f0f0f-0f0f-4f0f-8f0f-000000000001';
begin
  if (select state from public.username_registry where username = 'ani') <> 'claimed'
     or (select user_id from public.username_registry where username = 'ani') is distinct from v_official then
    raise exception 'ASSERT: ani must be claimed by the official account';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'ani' and previous_state = 'reserved' and new_state = 'claimed'
        and new_user_id = v_official) <> 1 then
    raise exception 'ASSERT: the official claim must be audited once';
  end if;
end $$;

-- بعد امتلاك الحساب الرسمي: يبقى محجوزاً/مأخوذاً عن المستخدم العادي.
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
set role authenticated;

do $$
declare
  account_b constant uuid := '22222222-2222-2222-2222-222222222222';
  rejected boolean;
begin
  if public.aani_username_status('ani') <> 'claimed' then
    raise exception 'ASSERT: ani must read as claimed to a normal user once owned';
  end if;
  rejected := false;
  begin
    perform public.aani_claim_username('ani');
  exception when insufficient_privilege or unique_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'ASSERT: a normal user must not take ani from the official account';
  end if;
end $$;

-- الحساب الرسمي يترك ani: يبقى reserved ولا يعود available.
select set_config('request.jwt.claim.sub', '0f0f0f0f-0f0f-4f0f-8f0f-000000000001', false);
set role authenticated;

do $$
declare
  v_official constant uuid := '0f0f0f0f-0f0f-4f0f-8f0f-000000000001';
begin
  update public.profiles set username = 'official_second' where id = v_official;
end $$;

reset role;

do $$
begin
  if (select state from public.username_registry where username = 'ani') <> 'reserved'
     or (select user_id from public.username_registry where username = 'ani') is not null
     or (select reserved_until from public.username_registry where username = 'ani') is not null then
    raise exception 'ASSERT: ani must stay permanently reserved after the owner renames';
  end if;
  if (select count(*) from public.username_registry_audit
      where username = 'ani' and previous_state = 'claimed' and new_state = 'reserved') <> 1 then
    raise exception 'ASSERT: leaving ani must be audited once as reserved release';
  end if;
end $$;

-- المستخدم العادي لا يستطيع أخذه بعد تركه.
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
set role authenticated;

do $$
declare
  rejected boolean;
begin
  if public.aani_username_status('ani') <> 'reserved' then
    raise exception 'ASSERT: ani must stay unavailable to a normal user after release';
  end if;
  rejected := false;
  begin
    perform public.aani_claim_username('ani');
  exception when insufficient_privilege then rejected := true;
  end;
  if not rejected then
    raise exception 'ASSERT: a normal user must not claim ani after release';
  end if;
end $$;

-- المنح الإداري: ani لا يُمنح إلا لحساب له نطاق official الخادمي.
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_grant_premium_username('ani', 'user.b');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: granting ani to a non-official account must be refused (%)', v_result;
  end if;

  v_result := public.aani_admin_grant_premium_username('ani', 'official_second');
  if (v_result ->> 'ok') is distinct from 'true'
     or (v_result ->> 'changed')::boolean is not true
     or (v_result ->> 'username') <> 'ani' then
    raise exception 'ASSERT: granting ani to the official account must succeed (%)', v_result;
  end if;
end $$;

reset role;

do $$
declare
  v_official constant uuid := '0f0f0f0f-0f0f-4f0f-8f0f-000000000001';
begin
  if (select username from public.profiles where id = v_official) <> 'ani'
     or (select state from public.username_registry where username = 'ani') <> 'claimed'
     or (select user_id from public.username_registry where username = 'ani') is distinct from v_official then
    raise exception 'ASSERT: the official account must own ani after the admin grant';
  end if;
  -- قائمة الأسماء المميزة العامة لم تتغير بعد المنح.
  if (select count(*) from public.username_registry where username = any (public._aani_username_premium_names())) <> 36 then
    raise exception 'ASSERT: the premium registry rows must stay exactly 36';
  end if;
end $$;

-- حذف الحساب الرسمي: ani يبقى reserved ولا يُحرَّر إلى available.
delete from auth.users where id = '0f0f0f0f-0f0f-4f0f-8f0f-000000000001';

do $$
begin
  if (select state from public.username_registry where username = 'ani') <> 'reserved'
     or (select user_id from public.username_registry where username = 'ani') is not null then
    raise exception 'ASSERT: deleting the official account must keep ani reserved';
  end if;
  if not exists (
    select 1 from public.username_registry_audit
    where username = 'ani' and previous_state = 'claimed' and new_state = 'reserved'
      and previous_user_id = '0f0f0f0f-0f0f-4f0f-8f0f-000000000001'
      and reason like '%retained%'
  ) then
    raise exception 'ASSERT: retaining ani after deletion must be audited';
  end if;
  if not public._aani_username_is_protected('admin')
     or not public._aani_username_is_protected('google')
     or public._aani_username_is_protected('ani')
     or public._aani_username_is_premium('ani')
     or cardinality(public._aani_username_premium_names()) <> 36 then
    raise exception 'ASSERT: other protected and premium names must stay unchanged';
  end if;
end $$;

\echo 'username_reserved_admin: all assertions passed'
