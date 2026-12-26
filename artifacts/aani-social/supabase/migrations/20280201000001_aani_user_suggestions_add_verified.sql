-- إضافة is_verified (من profiles.is_verified) إلى نتيجة RPC الاقتراحات
-- لتظهر شارة التوثيق في بطاقة الاقتراح. لا عمود جديد ولا مصدر توثيق بديل.
-- إعادة إنشاء الدالة مطلوبة لأن نوع الإرجاع (returns table) يتغير.
begin;

drop function if exists public.aani_get_user_suggestions(integer, integer, text);

create or replace function public.aani_get_user_suggestions(
  p_limit integer default 20,
  p_offset integer default 0,
  p_seed text default ''
)
returns table (
  id uuid,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  is_verified boolean,
  is_private boolean,
  follows_me boolean,
  mutual_count integer,
  reason text,
  reason_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_seed text := coalesce(p_seed, '');
begin
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  return query
  with
  my_following as (
    select f.following_id as user_id
    from public.follows as f
    where f.follower_id = v_user_id
  ),
  my_followers as (
    select f.follower_id as user_id
    from public.follows as f
    where f.following_id = v_user_id
  ),
  friend_of_friend as (
    select
      graph.following_id as candidate_id,
      graph.follower_id as via_id
    from my_following as mine
    join public.follows as graph
      on graph.follower_id = mine.user_id
  ),
  follower_connection as (
    select
      graph.following_id as candidate_id,
      graph.follower_id as via_id
    from my_followers as mine
    join public.follows as graph
      on graph.follower_id = mine.user_id
  ),
  social_links as (
    select link.candidate_id, link.via_id
    from friend_of_friend as link
    union
    select link.candidate_id, link.via_id
    from follower_connection as link
  ),
  social_counts as (
    select
      link.candidate_id,
      count(distinct link.via_id)::integer as mutual_count,
      exists (
        select 1 from friend_of_friend as fof
        where fof.candidate_id = link.candidate_id
      ) as from_friend_of_friend
    from social_links as link
    group by link.candidate_id
  ),
  eligible as (
    select
      p.id,
      p.username,
      coalesce(p.full_name, '') as full_name,
      coalesce(p.display_name, p.full_name, '') as display_name,
      p.avatar_url,
      coalesce(p.is_verified, false) as is_verified,
      coalesce(p.is_private, false) as is_private,
      exists (
        select 1
        from public.follows as back
        where back.follower_id = p.id
          and back.following_id = v_user_id
      ) as follows_me
    from public.profiles as p
    where p.id <> v_user_id
      and p.is_deactivated = false
      and not exists (
        select 1
        from public.follows as existing
        where existing.follower_id = v_user_id
          and existing.following_id = p.id
      )
      and not exists (
        select 1
        from public.follow_requests as pending
        where pending.requester_id = v_user_id
          and pending.recipient_id = p.id
      )
      and not exists (
        select 1
        from public.user_blocks as b
        where
          (
            b.blocker_id = v_user_id
            and (
              b.blocked_id = p.id
              or b.blocked_user_id = p.id
            )
          )
          or
          (
            b.blocker_id = p.id
            and (
              b.blocked_id = v_user_id
              or b.blocked_user_id = v_user_id
            )
          )
      )
  ),
  social_ranked as (
    select
      eligible.id,
      eligible.username,
      eligible.full_name,
      eligible.display_name,
      eligible.avatar_url,
      eligible.is_verified,
      eligible.is_private,
      eligible.follows_me,
      counts.mutual_count,
      case
        when counts.from_friend_of_friend then 'mutual'
        else 'follower_connection'
      end as reason,
      row_number() over (
        order by
          counts.mutual_count desc,
          md5(v_user_id::text || eligible.id::text || v_seed),
          eligible.id
      ) as rn
    from eligible
    join social_counts as counts on counts.candidate_id = eligible.id
  ),
  discovery_ranked as (
    select
      eligible.id,
      eligible.username,
      eligible.full_name,
      eligible.display_name,
      eligible.avatar_url,
      eligible.is_verified,
      eligible.is_private,
      eligible.follows_me,
      0::integer as mutual_count,
      'discovery'::text as reason,
      row_number() over (
        order by
          md5(v_user_id::text || eligible.id::text || v_seed),
          eligible.id
      ) as rn
    from eligible
    where not exists (
      select 1 from social_counts as counts
      where counts.candidate_id = eligible.id
    )
  ),
  mixed as (
    select
      ranked.*,
      (ranked.rn - 1) / 2 as bucket,
      0::integer as side,
      (ranked.rn - 1) % 2 as slot
    from social_ranked as ranked
    union all
    select
      ranked.*,
      ranked.rn - 1 as bucket,
      1::integer as side,
      0::integer as slot
    from discovery_ranked as ranked
  ),
  ordered as (
    select
      mixed.*,
      row_number() over (
        order by mixed.bucket, mixed.side, mixed.slot, mixed.id
      ) as position
    from mixed
  )
  select
    ordered.id,
    ordered.username,
    ordered.full_name,
    ordered.display_name,
    ordered.avatar_url,
    ordered.is_verified,
    ordered.is_private,
    ordered.follows_me,
    ordered.mutual_count,
    ordered.reason,
    (case ordered.reason
      when 'mutual' then 'لديكم أصدقاء مشتركون'
      when 'follower_connection' then 'يتابعه شخص من دائرتك'
      else 'حساب مقترح لك'
    end)::text as reason_name
  from ordered
  order by ordered.position
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.aani_get_user_suggestions(integer, integer, text) from public;
revoke all on function public.aani_get_user_suggestions(integer, integer, text) from anon;
grant execute on function public.aani_get_user_suggestions(integer, integer, text) to authenticated;

notify pgrst, 'reload schema';

commit;
