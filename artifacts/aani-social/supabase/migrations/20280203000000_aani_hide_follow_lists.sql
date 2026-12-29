-- =====================================================================
-- Aani Social — إخفاء قوائم المتابعين (Hide Followers)
-- الإصدار: 20280203000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.

begin;

-- 0) شرط مسبق: _aani_admin_require موجود
do $$
begin
  if to_regprocedure('public._aani_admin_require(text)') is null then
    raise exception 'apply admin panel migrations first';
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

-- 3) دوال RPC إدارية: قراءة الحالة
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

create or replace function public.aani_admin_is_follow_list_hidden(p_user_id uuid)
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

create or replace function public.aani_admin_follow_list_hidden_status(p_user_id uuid)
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

create or replace function public.aani_admin_follow_list_status(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public._aani_admin_require('admin.users.manage');
  return jsonb_build_object('hidden', public.aani_is_follow_list_hidden(p_user_id));
end $$;

-- aliases for naming variants
create or replace function public.aani_admin_get_follow_list_visibility(p_user_id uuid)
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

-- 4) إخفاء القوائم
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

-- aliases
create or replace function public.aani_admin_hide_followers(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.aani_admin_hide_follow_lists(p_user_id);
end $$;

create or replace function public.aani_admin_hide_follow_list(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.aani_admin_hide_follow_lists(p_user_id);
end $$;

-- 5) إلغاء إخفاء القوائم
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
  values (p_user_id, false, v_actor, null, now())
  on conflict (user_id) do update
    set is_hidden = false,
        updated_at = now();
  perform public._aani_admin_write_audit(
    'unhide_follow_lists', 'user', p_user_id, 'قرار إداري', 'ok', 'user', p_user_id::text, false
  );
  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'hidden', false);
end $$;

create or replace function public.aani_admin_unhide_followers(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.aani_admin_unhide_follow_lists(p_user_id);
end $$;

create or replace function public.aani_admin_unhide_follow_list(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.aani_admin_unhide_follow_lists(p_user_id);
end $$;

-- 6) تحديث aani_admin_list_users للبحث بـ display_name أيضاً
create or replace function public.aani_admin_list_users(
  p_search text,
  p_limit integer,
  p_offset integer,
  p_filter text default 'all',
  p_sort text default 'newest'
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
  v_filter text := lower(btrim(coalesce(p_filter, 'all')));
  v_sort text := lower(btrim(coalesce(p_sort, 'newest')));
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.users.manage');

  if v_filter not in ('all', 'verified', 'unverified', 'suspended', 'deactivated') then
    raise exception 'unsupported account filter' using errcode = '22023';
  end if;
  if v_sort not in ('newest', 'oldest', 'name') then
    raise exception 'unsupported account sort' using errcode = '22023';
  end if;

  with matched as (
    select
      p.id,
      p.username,
      p.full_name,
      p.display_name,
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
       or p.display_name ilike '%' || v_search || '%'
       or exists (
         select 1 from auth.users u
         where u.id = p.id
           and u.email ilike '%' || v_search || '%'
       )
  ),
  filtered as (
    select * from matched
    where v_filter = 'all'
       or (v_filter = 'verified' and is_verified)
       or (v_filter = 'unverified' and not is_verified)
       or (v_filter = 'suspended' and suspended)
       or (v_filter = 'deactivated' and is_deactivated)
  ),
  ordered as (
    select
      filtered.*,
      row_number() over (
        order by
          case when v_sort = 'name'
               then coalesce(nullif(btrim(full_name), ''), username, '') end asc nulls last,
          case when v_sort = 'oldest' then created_at end asc,
          case when v_sort = 'newest' then created_at end desc,
          id asc
      ) as rn,
      count(*) over () as total
    from filtered
  )
  select
    coalesce(max(ordered.total), 0),
    coalesce(
      jsonb_agg(to_jsonb(ordered) - 'rn' - 'total' order by ordered.rn)
        filter (where ordered.rn > v_offset
                  and ordered.rn <= v_offset + v_limit),
      '[]'::jsonb)
    into v_total, v_rows
  from ordered;

  return jsonb_build_object(
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows
  );
end $$;

-- 7) حماية follows: restrictive select guard
do $$
begin
  if to_regclass('public.follows') is not null then
    execute $p$drop policy if exists aani_follow_list_hide_select_guard on public.follows$p$;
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
    'aani_admin_is_follow_list_hidden(uuid)',
    'aani_admin_follow_list_hidden_status(uuid)',
    'aani_admin_follow_list_status(uuid)',
    'aani_admin_get_follow_list_visibility(uuid)',
    'aani_admin_hide_follow_lists(uuid)',
    'aani_admin_hide_followers(uuid)',
    'aani_admin_hide_follow_list(uuid)',
    'aani_admin_unhide_follow_lists(uuid)',
    'aani_admin_unhide_followers(uuid)',
    'aani_admin_unhide_follow_list(uuid)'
  ]) loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
