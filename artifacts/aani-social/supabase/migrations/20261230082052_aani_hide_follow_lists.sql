-- =====================================================================
-- Aani Social — إخفاء قوائم المتابعين (Hide Followers)
-- الإصدار: 20261230082052
-- =====================================================================
-- الرقم 20261230082052 هو الرقم المسجَّل في schema_migrations في الإنتاج.
--
-- الترقيم: 20280207000000 محجوز لترحيل زوار الملف الشخصي (main)، فلكل ملف
-- إصدار 14 رقماً فريد (Supabase يسجّله مفتاحاً أساسياً في schema_migrations).

begin;

-- 0) شروط مسبقة: الدوال الإدارية الأساسية موجودة
do $$
begin
  if to_regprocedure('public._aani_admin_require(text)') is null then
    raise exception 'apply admin panel migrations first: _aani_admin_require missing';
  end if;
  if to_regprocedure('public._aani_admin_write_audit(text,text,uuid,text,text,text,text,boolean)') is null then
    raise exception 'apply admin panel migrations first: _aani_admin_write_audit missing';
  end if;
  if to_regclass('public.profiles') is null then
    raise exception 'apply base migrations first: profiles missing';
  end if;
  if to_regclass('public.follows') is null then
    raise exception 'apply base migrations first: follows missing';
  end if;
end $$;

-- 1) جدول حالة الإخفاء: سجل واحد لكل حساب.
-- لا صلاحية قراءة أو كتابة مباشرة للعميل: الحالة تُقرأ عبر الدالة الخادمية
-- وحدها وتُكتب عبر RPC الإدارية وحدها.
create table if not exists public.aani_follow_list_visibility (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  is_hidden boolean not null default false,
  hidden_by uuid references public.profiles (id) on delete set null,
  hidden_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.aani_follow_list_visibility enable row level security;
revoke all on table public.aani_follow_list_visibility from public, anon, authenticated;

-- 2) دالة خادمية: هل قوائم الحساب مخفية؟ تعمل داخل سياسة RLS على follows،
-- لذلك يبقى تنفيذها لـauthenticated وحده (لا anon ولا public).
create or replace function public.aani_is_follow_list_hidden(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select v.is_hidden from public.aani_follow_list_visibility v where v.user_id = p_user_id),
    false
  );
$$;

revoke all on function public.aani_is_follow_list_hidden(uuid) from public, anon;
grant execute on function public.aani_is_follow_list_hidden(uuid) to authenticated;

-- 3) دالة RPC إدارية: قراءة الحالة
create or replace function public.aani_admin_get_follow_list_hidden(p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public._aani_admin_require('admin.users.manage');
  return public.aani_is_follow_list_hidden(p_user_id);
end $$;

-- 4) بحث خادمي مخصص لقسم إخفاء المتابعين.
-- الحد يُطبَّق على الحسابات قبل التجميع (matched)، لأن LIMIT بعد jsonb_agg
-- لا يحدّ عدد الحسابات الداخلة إلى التجميع.
create or replace function public.aani_admin_search_follow_list_accounts(
  p_search text,
  p_limit integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.users.manage');
  if v_search is null then
    return jsonb_build_object('rows', '[]'::jsonb);
  end if;
  with matched as (
    select
      p.id,
      p.username,
      p.full_name,
      p.display_name,
      p.avatar_url,
      p.created_at,
      public.aani_is_follow_list_hidden(p.id) as is_hidden
    from public.profiles p
    where p.username ilike '%' || v_search || '%'
       or p.full_name ilike '%' || v_search || '%'
       or p.display_name ilike '%' || v_search || '%'
    order by p.created_at desc nulls last, p.id asc
    limit v_limit
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', matched.id,
        'username', matched.username,
        'full_name', matched.full_name,
        'display_name', matched.display_name,
        'avatar_url', matched.avatar_url,
        'is_hidden', matched.is_hidden
      )
      order by matched.created_at desc nulls last, matched.id asc
    ),
    '[]'::jsonb
  )
  into v_rows
  from matched;
  return jsonb_build_object('rows', v_rows);
end $$;

-- 5) إخفاء القوائم
create or replace function public.aani_admin_hide_follow_lists(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  perform public._aani_admin_require('admin.users.manage');
  if p_user_id is null then
    raise exception 'user id required' using errcode = '22023';
  end if;
  insert into public.aani_follow_list_visibility (user_id, is_hidden, hidden_by, hidden_at, updated_at)
  values (p_user_id, true, v_actor, now(), now())
  on conflict (user_id) do update
    set is_hidden = true,
        hidden_by = v_actor,
        hidden_at = now(),
        updated_at = now();
  perform public._aani_admin_write_audit(
    'hide_follow_lists', 'user', p_user_id, 'قرار إداري', 'ok', 'user', p_user_id::text, false
  );
  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'hidden', true);
end $$;

-- 6) إلغاء إخفاء القوائم
create or replace function public.aani_admin_unhide_follow_lists(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  perform public._aani_admin_require('admin.users.manage');
  if p_user_id is null then
    raise exception 'user id required' using errcode = '22023';
  end if;
  insert into public.aani_follow_list_visibility (user_id, is_hidden, hidden_by, hidden_at, updated_at)
  values (p_user_id, false, null, null, now())
  on conflict (user_id) do update
    set is_hidden = false,
        hidden_by = null,
        hidden_at = null,
        updated_at = now();
  perform public._aani_admin_write_audit(
    'unhide_follow_lists', 'user', p_user_id, 'قرار إداري', 'ok', 'user', p_user_id::text, false
  );
  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'hidden', false);
end $$;

-- 7) دالة الأعداد للملف الشخصي (counts only, no identities).
-- SECURITY DEFINER يقرأ follows كاملة، فتُطبَّق هنا قيود رؤية الحساب الخاص:
-- صاحب الحساب والمتابع المعتمد يريان الأعداد، وغيرهما على حساب خاص يحصل على
-- صفر (لا تُسرَّب أعداد حساب خاص عبر نداء RPC مباشر).
create or replace function public.aani_profile_follow_counts(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_viewer_id uuid := auth.uid();
  v_is_private boolean;
  v_is_deactivated boolean;
  v_followers bigint := 0;
  v_following bigint := 0;
begin
  if p_user_id is null or v_viewer_id is null then
    return jsonb_build_object(
      'followers_count', 0,
      'following_count', 0
    );
  end if;
  select p.is_private, p.is_deactivated
    into v_is_private, v_is_deactivated
  from public.profiles p
  where p.id = p_user_id;
  if not found or v_is_deactivated then
    return jsonb_build_object(
      'followers_count', 0,
      'following_count', 0
    );
  end if;
  if v_is_private
     and v_viewer_id is distinct from p_user_id
     and not exists (
       select 1
       from public.follows f
       where f.follower_id = v_viewer_id
         and f.following_id = p_user_id
     )
  then
    return jsonb_build_object(
      'followers_count', 0,
      'following_count', 0
    );
  end if;
  select count(*)
    into v_followers
  from public.follows f
  where f.following_id = p_user_id;
  select count(*)
    into v_following
  from public.follows f
  where f.follower_id = p_user_id;
  return jsonb_build_object(
    'followers_count', v_followers,
    'following_count', v_following
  );
end
$$;
revoke all on function public.aani_profile_follow_counts(uuid)
  from public, anon;
grant execute on function public.aani_profile_follow_counts(uuid)
  to authenticated;

-- 8) حماية follows: restrictive select guard
do $$
begin
  if to_regclass('public.follows') is not null then
    execute 'drop policy if exists aani_follow_list_hide_select_guard on public.follows';
    execute $p$create policy aani_follow_list_hide_select_guard on public.follows
      as restrictive for select to authenticated
      using (
        follower_id = (select auth.uid())
        or following_id = (select auth.uid())
        or (
          not public.aani_is_follow_list_hidden(follower_id)
          and not public.aani_is_follow_list_hidden(following_id)
        )
      )$p$;
  end if;
end $$;

-- grants
do $$
declare f text;
begin
  for f in select unnest(array[
    'aani_admin_get_follow_list_hidden(uuid)',
    'aani_admin_search_follow_list_accounts(text,integer)',
    'aani_admin_hide_follow_lists(uuid)',
    'aani_admin_unhide_follow_lists(uuid)'
  ]) loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- 9) تحقق داخل الترحيل: يفشل إن لم توجد الحماية بالشكل الصحيح
do $$
declare
  v_policy record;
  v_qual text;
  v_fn record;
begin
  -- 9.1 سياسة RLS restrictive على SELECT للمستخدمين authenticated
  select p.policyname, p.permissive, p.cmd, p.roles, p.qual
    into v_policy
  from pg_policies p
  where p.schemaname = 'public'
    and p.tablename = 'follows'
    and p.policyname = 'aani_follow_list_hide_select_guard';
  if not found then
    raise exception 'aani_follow_list_hide_select_guard policy is missing on public.follows';
  end if;
  if upper(coalesce(v_policy.permissive, '')) <> 'RESTRICTIVE' then
    raise exception 'aani_follow_list_hide_select_guard must be RESTRICTIVE, found %', v_policy.permissive;
  end if;
  if upper(coalesce(v_policy.cmd, '')) <> 'SELECT' then
    raise exception 'aani_follow_list_hide_select_guard must be for SELECT, found %', v_policy.cmd;
  end if;
  if not ('authenticated' = any (v_policy.roles)) then
    raise exception 'aani_follow_list_hide_select_guard must apply to authenticated, found %', v_policy.roles;
  end if;
  if 'anon' = any (v_policy.roles) or 'public' = any (v_policy.roles) then
    raise exception 'aani_follow_list_hide_select_guard must not apply to anon/public, found %', v_policy.roles;
  end if;
  v_qual := lower(coalesce(v_policy.qual, ''));
  if v_qual = '' then
    raise exception 'aani_follow_list_hide_select_guard has no USING expression';
  end if;
  if position('auth.uid()' in v_qual) = 0
     or position('follower_id' in v_qual) = 0
     or position('following_id' in v_qual) = 0 then
    raise exception 'aani_follow_list_hide_select_guard must keep the viewer''s own rows readable: %', v_qual;
  end if;
  if position('aani_is_follow_list_hidden(follower_id)' in v_qual) = 0
     or position('aani_is_follow_list_hidden(following_id)' in v_qual) = 0 then
    raise exception 'aani_follow_list_hide_select_guard must deny hidden accounts in both directions: %', v_qual;
  end if;
  if position('not ' in v_qual) = 0 then
    raise exception 'aani_follow_list_hide_select_guard must negate the hidden check: %', v_qual;
  end if;

  -- 9.2 الدوال SECURITY DEFINER هنا كلها بـsearch_path مغلق
  for v_fn in
    select p.proname, p.prosecdef, p.proconfig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'aani_is_follow_list_hidden',
        'aani_admin_get_follow_list_hidden',
        'aani_admin_search_follow_list_accounts',
        'aani_admin_hide_follow_lists',
        'aani_admin_unhide_follow_lists',
        'aani_profile_follow_counts'
      )
  loop
    if not v_fn.prosecdef then
      raise exception '% must stay SECURITY DEFINER', v_fn.proname;
    end if;
    if v_fn.proconfig is null or not exists (
      select 1 from unnest(v_fn.proconfig) as cfg where cfg like 'search_path=%'
    ) then
      raise exception '% must keep a closed search_path', v_fn.proname;
    end if;
  end loop;

  -- 9.3 aani_is_follow_list_hidden: authenticated فقط
  if not has_function_privilege('authenticated', 'public.aani_is_follow_list_hidden(uuid)', 'execute') then
    raise exception 'authenticated must be able to execute aani_is_follow_list_hidden(uuid)';
  end if;
  if to_regrole('anon') is not null
     and has_function_privilege('anon', 'public.aani_is_follow_list_hidden(uuid)', 'execute') then
    raise exception 'anon must not execute aani_is_follow_list_hidden(uuid)';
  end if;
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) as a
    where n.nspname = 'public'
      and p.proname = 'aani_is_follow_list_hidden'
      and a.grantee = 0
  ) then
    raise exception 'public must not execute aani_is_follow_list_hidden(uuid)';
  end if;

  -- 9.4 لا صلاحية مباشرة على جدول حالة الإخفاء
  if has_table_privilege('authenticated', 'public.aani_follow_list_visibility', 'select')
     or has_table_privilege('authenticated', 'public.aani_follow_list_visibility', 'insert')
     or has_table_privilege('authenticated', 'public.aani_follow_list_visibility', 'update')
     or has_table_privilege('authenticated', 'public.aani_follow_list_visibility', 'delete') then
    raise exception 'authenticated must not read or write public.aani_follow_list_visibility directly';
  end if;
  if to_regrole('anon') is not null
     and has_table_privilege('anon', 'public.aani_follow_list_visibility', 'select') then
    raise exception 'anon must not read public.aani_follow_list_visibility directly';
  end if;
end $$;

commit;
