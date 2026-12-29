-- =====================================================================
-- Aani Social — إخفاء قوائم المتابعين (Hide Followers)
-- الإصدار: 20280207000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.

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

-- 1) جدول حالة الإخفاء: سجل واحد لكل حساب
create table if not exists public.aani_follow_list_visibility (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  is_hidden boolean not null default false,
  hidden_by uuid references public.profiles (id) on delete set null,
  hidden_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.aani_follow_list_visibility enable row level security;
revoke all on table public.aani_follow_list_visibility from public, anon, authenticated;

-- 2) دالة خادمية: هل قوائم الحساب مخفية؟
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

-- 4) بحث خادمي مخصص لقسم إخفاء المتابعين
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
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'full_name', p.full_name,
    'display_name', p.display_name,
    'avatar_url', p.avatar_url,
    'is_hidden', public.aani_is_follow_list_hidden(p.id)
  ) order by p.created_at desc), '[]'::jsonb)
  into v_rows
  from public.profiles p
  where p.username ilike '%' || v_search || '%'
     or p.full_name ilike '%' || v_search || '%'
     or p.display_name ilike '%' || v_search || '%'
  limit v_limit;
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

-- 7) دالة الأعداد للملف الشخصي (counts only, no identities)
create or replace function public.aani_profile_follow_counts(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_followers bigint;
  v_following bigint;
begin
  if p_user_id is null then
    return jsonb_build_object('followers_count', 0, 'following_count', 0);
  end if;
  select count(*) into v_followers from public.follows where following_id = p_user_id;
  select count(*) into v_following from public.follows where follower_id = p_user_id;
  return jsonb_build_object('followers_count', v_followers, 'following_count', v_following);
end $$;

revoke all on function public.aani_profile_follow_counts(uuid) from public, anon;
grant execute on function public.aani_profile_follow_counts(uuid) to authenticated;

-- 8) حماية follows: restrictive select guard
do $$
begin
  if to_regclass('public.follows') is not null then
    execute 'drop policy if exists aani_follow_list_hide_select_guard on public.follows';
    execute $p$create policy aani_follow_list_hide_select_guard on public.follows
      as restrictive for select to authenticated
      using (
        (follower_id = (select auth.uid()) or following_id = (select auth.uid()))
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

commit;
