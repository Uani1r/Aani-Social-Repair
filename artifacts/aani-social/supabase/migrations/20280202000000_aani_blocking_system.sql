-- =====================================================================
-- نظام الحظر الشامل — Aani Social
--
-- يعتمد على public.user_blocks الموجود، ويحافظ على توافق العمودين
-- (blocked_user_id القياسي و blocked_id القديم في الإنتاج) بلا تغيير
-- بنية الجدول. يعيد إنشاء الدوال والسياسات والمشغلات التي قد تكون
-- غائبة عن الإنتاج (منها aani_block_user الغائبة فعلاً) بصورة idempotent.
--
-- لا يلمس الإشعارات الموجودة ولا يحذف المحادثات. لا يُطبَّق تلقائياً.
-- آمن لإعادة التطبيق.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة
-- ---------------------------------------------------------------------
do $$
declare
  has_blocker boolean;
  has_blocked_user boolean;
  has_blocked_legacy boolean;
begin
  if to_regclass('public.user_blocks') is null then
    raise exception 'public.user_blocks غير موجود — أوقف الترحيل.' using errcode = '42P01';
  end if;
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles غير موجود — أوقف الترحيل.' using errcode = '42P01';
  end if;

  select coalesce(bool_or(column_name = 'blocker_id'), false),
         coalesce(bool_or(column_name = 'blocked_user_id'), false),
         coalesce(bool_or(column_name = 'blocked_id'), false)
    into has_blocker, has_blocked_user, has_blocked_legacy
  from information_schema.columns
  where table_schema = 'public' and table_name = 'user_blocks';

  if not has_blocker then
    raise exception 'public.user_blocks.blocker_id مفقود.' using errcode = '42703';
  end if;
  if not has_blocked_user and not has_blocked_legacy then
    raise exception 'public.user_blocks لا يحتوي blocked_user_id ولا blocked_id.' using errcode = '42703';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1) الدالة المركزية: هل حظر p_blocker_id المستخدم p_blocked_id؟
--    داخلية (SECURITY DEFINER) وتتعامل مع العمود القياسي والقديم معاً.
-- ---------------------------------------------------------------------
do $$
declare
  has_blocked_user boolean;
  has_blocked_legacy boolean;
  v_predicate text;
  v_body text;
begin
  select coalesce(bool_or(column_name = 'blocked_user_id'), false),
         coalesce(bool_or(column_name = 'blocked_id'), false)
    into has_blocked_user, has_blocked_legacy
  from information_schema.columns
  where table_schema = 'public' and table_name = 'user_blocks';

  if has_blocked_user and has_blocked_legacy then
    v_predicate := '(b.blocked_user_id = p_blocked_id or b.blocked_id = p_blocked_id)';
  elsif has_blocked_user then
    v_predicate := '(b.blocked_user_id = p_blocked_id)';
  else
    v_predicate := '(b.blocked_id = p_blocked_id)';
  end if;

  v_body := format($func$
  create or replace function public.aani_blocks_exist(p_blocker_id uuid, p_blocked_id uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
  as $body$
    select p_blocker_id is not null
      and p_blocked_id is not null
      and exists (
        select 1
        from public.user_blocks as b
        where b.blocker_id = p_blocker_id
          and %s
      );
  $body$;
  $func$, v_predicate);

  execute v_body;
  execute 'revoke all on function public.aani_blocks_exist(uuid, uuid) from public, anon, authenticated';
end $$;

-- aani_is_user_blocked: نفس العقد (المستدعي أحد الطرفين فقط) مع تصحيح
-- قراءة العمود القديم blocked_id أيضاً.
create or replace function public.aani_is_user_blocked(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    auth.uid() is not null
    and auth.uid() in (p_user_a, p_user_b)
    and (
      public.aani_blocks_exist(p_user_a, p_user_b)
      or public.aani_blocks_exist(p_user_b, p_user_a)
    ),
    false
  );
$$;
revoke all on function public.aani_is_user_blocked(uuid, uuid) from public, anon;
grant execute on function public.aani_is_user_blocked(uuid, uuid) to authenticated;
grant execute on function public.aani_is_user_blocked(uuid, uuid) to service_role;

-- هل حظر صاحب الملف viewer؟ (اتجاه واحد: يخفي ملف الحاظر عن المحظور،
-- ويترك للحاظر فتح ملف من حظره من أجل إلغاء الحظر.)
create or replace function public.aani_profile_blocked_for_viewer(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    auth.uid() is not null
    and p_profile_id is not null
    and p_profile_id <> auth.uid()
    and public.aani_blocks_exist(p_profile_id, auth.uid()),
    false
  );
$$;
revoke all on function public.aani_profile_blocked_for_viewer(uuid) from public, anon;
grant execute on function public.aani_profile_blocked_for_viewer(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2) aani_block_user / aani_unblock_user
-- ---------------------------------------------------------------------
do $$
declare
  has_blocked_user boolean;
  has_blocked_legacy boolean;
  v_columns text;
  v_values text;
begin
  select coalesce(bool_or(column_name = 'blocked_user_id'), false),
         coalesce(bool_or(column_name = 'blocked_id'), false)
    into has_blocked_user, has_blocked_legacy
  from information_schema.columns
  where table_schema = 'public' and table_name = 'user_blocks';

  if has_blocked_user and has_blocked_legacy then
    v_columns := 'blocker_id, blocked_user_id, blocked_id';
    v_values := '$1, $2, $2';
  elsif has_blocked_user then
    v_columns := 'blocker_id, blocked_user_id';
    v_values := '$1, $2';
  else
    v_columns := 'blocker_id, blocked_id';
    v_values := '$1, $2';
  end if;

  execute format($fn$
  create or replace function public.aani_block_user(p_blocked_user_id uuid)
  returns void
  language plpgsql
  security definer
  set search_path = ''
  as $body$
  declare
    actor_id uuid := auth.uid();
  begin
    if actor_id is null then
      raise exception 'Authentication is required' using errcode = '42501';
    end if;
    if p_blocked_user_id is null or p_blocked_user_id = actor_id then
      raise exception 'Invalid user to block' using errcode = '22023';
    end if;
    if not exists (
      select 1 from public.profiles as profile where profile.id = p_blocked_user_id
    ) then
      raise exception 'Invalid user to block' using errcode = '22023';
    end if;

    execute 'insert into public.user_blocks (%s) values (%s) on conflict do nothing'
      using actor_id, p_blocked_user_id;

    -- إلغاء المتابعة في الاتجاهين
    if to_regclass('public.follows') is not null then
      execute 'delete from public.follows
               where (follower_id = $1 and following_id = $2)
                  or (follower_id = $2 and following_id = $1)'
        using actor_id, p_blocked_user_id;
    end if;

    -- حذف طلبات المتابعة المعلّقة في الاتجاهين
    if to_regclass('public.follow_requests') is not null then
      execute 'delete from public.follow_requests
               where (requester_id = $1 and recipient_id = $2)
                  or (requester_id = $2 and recipient_id = $1)'
        using actor_id, p_blocked_user_id;
    end if;

    -- إزالة الأصدقاء المقربين في الاتجاهين (سلوك الحظر الحالي)
    if to_regclass('public.close_friends') is not null then
      execute 'delete from public.close_friends
               where (user_id = $1 and friend_id = $2)
                  or (user_id = $2 and friend_id = $1)'
        using actor_id, p_blocked_user_id;
    end if;
  end;
  $body$;
  $fn$, v_columns, v_values);
end $$;

revoke all on function public.aani_block_user(uuid) from public, anon;
grant execute on function public.aani_block_user(uuid) to authenticated;
alter function public.aani_block_user(uuid) owner to postgres;

do $$
declare
  has_blocked_user boolean;
  has_blocked_legacy boolean;
  v_predicate text;
begin
  select coalesce(bool_or(column_name = 'blocked_user_id'), false),
         coalesce(bool_or(column_name = 'blocked_id'), false)
    into has_blocked_user, has_blocked_legacy
  from information_schema.columns
  where table_schema = 'public' and table_name = 'user_blocks';

  if has_blocked_user and has_blocked_legacy then
    v_predicate := '(blocked_user_id = $2 or blocked_id = $2)';
  elsif has_blocked_user then
    v_predicate := '(blocked_user_id = $2)';
  else
    v_predicate := '(blocked_id = $2)';
  end if;

  execute format($fn$
  create or replace function public.aani_unblock_user(p_blocked_user_id uuid)
  returns void
  language plpgsql
  security definer
  set search_path = ''
  as $body$
  declare
    actor_id uuid := auth.uid();
    remaining_rows bigint := 0;
    contradictions bigint := 0;
  begin
    if actor_id is null then
      raise exception 'Authentication is required' using errcode = '42501';
    end if;
    if p_blocked_user_id is null or p_blocked_user_id = actor_id then
      raise exception 'Invalid user to unblock' using errcode = '22023';
    end if;

    -- حارس الصفوف المتناقضة بين العمودين: لا حذف خاطئ لعلاقة مستخدم آخر.
    select count(*) into contradictions
    from public.user_blocks as b
    where b.blocker_id = actor_id
      and (
        (
          (to_jsonb(b) ->> 'blocked_user_id') = p_blocked_user_id::text
          and nullif(to_jsonb(b) ->> 'blocked_id', '') is not null
          and (to_jsonb(b) ->> 'blocked_id') <> p_blocked_user_id::text
        )
        or (
          (to_jsonb(b) ->> 'blocked_id') = p_blocked_user_id::text
          and nullif(to_jsonb(b) ->> 'blocked_user_id', '') is not null
          and (to_jsonb(b) ->> 'blocked_user_id') <> p_blocked_user_id::text
        )
      );
    if contradictions > 0 then
      raise exception 'public.user_blocks: %% صفاً متناقضاً بين blocked_user_id وblocked_id', contradictions
        using errcode = '23514';
    end if;

    -- رفع الحظر فقط: لا يُعيد المتابعة ولا طلباتها.
    execute 'delete from public.user_blocks where blocker_id = $1 and %s'
      using actor_id, p_blocked_user_id;

    execute 'select count(*) from public.user_blocks where blocker_id = $1 and %s'
      into remaining_rows
      using actor_id, p_blocked_user_id;

    if remaining_rows > 0 then
      raise exception 'public.user_blocks: %% صفاً بقي بعد الحذف', remaining_rows
        using errcode = '42501';
    end if;
  end;
  $body$;
  $fn$, v_predicate, v_predicate);
end $$;

revoke all on function public.aani_unblock_user(uuid) from public, anon;
grant execute on function public.aani_unblock_user(uuid) to authenticated;
alter function public.aani_unblock_user(uuid) owner to postgres;

-- ---------------------------------------------------------------------
-- 3) RPCs للواجهة: حالة العلاقة، قائمة المحظورين، معرفات الحظر
-- ---------------------------------------------------------------------
create or replace function public.aani_get_block_state(p_other_user_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  if p_other_user_id is null or p_other_user_id = actor_id then
    return 'none';
  end if;
  if public.aani_blocks_exist(actor_id, p_other_user_id) then
    return 'blocked';
  end if;
  if public.aani_blocks_exist(p_other_user_id, actor_id) then
    return 'blocked_by';
  end if;
  return 'none';
end;
$$;
revoke all on function public.aani_get_block_state(uuid) from public, anon;
grant execute on function public.aani_get_block_state(uuid) to authenticated;

do $$
declare
  has_blocked_user boolean;
  has_blocked_legacy boolean;
  v_target text;
begin
  select coalesce(bool_or(column_name = 'blocked_user_id'), false),
         coalesce(bool_or(column_name = 'blocked_id'), false)
    into has_blocked_user, has_blocked_legacy
  from information_schema.columns
  where table_schema = 'public' and table_name = 'user_blocks';

  if has_blocked_user and has_blocked_legacy then
    v_target := 'coalesce(b.blocked_user_id, b.blocked_id)';
  elsif has_blocked_user then
    v_target := 'b.blocked_user_id';
  else
    v_target := 'b.blocked_id';
  end if;

  execute format($fn$
  create or replace function public.aani_get_blocked_user_ids()
  returns uuid[]
  language plpgsql
  stable
  security definer
  set search_path = ''
  as $body$
  declare
    actor_id uuid := auth.uid();
    v_result uuid[];
  begin
    if actor_id is null then
      raise exception 'Authentication is required' using errcode = '42501';
    end if;
    execute 'select coalesce(array_agg(distinct %s), array[]::uuid[])
             from public.user_blocks as b
             where b.blocker_id = $1' into v_result using actor_id;
    return coalesce(v_result, array[]::uuid[]);
  end;
  $body$;
  $fn$, v_target);

  execute format($fn$
  create or replace function public.aani_list_blocked_users()
  returns table (
    id uuid,
    username text,
    full_name text,
    display_name text,
    avatar_url text,
    gender text,
    is_verified boolean,
    bio text,
    is_private boolean
  )
  language plpgsql
  stable
  security definer
  set search_path = ''
  as $body$
  declare
    actor_id uuid := auth.uid();
  begin
    if actor_id is null then
      raise exception 'Authentication is required' using errcode = '42501';
    end if;
    return query execute 'select distinct p.id, p.username, p.full_name, p.display_name, p.avatar_url,
        p.gender, p.is_verified, p.bio, p.is_private
      from public.user_blocks as b
      join public.profiles as p on p.id = %s
      where b.blocker_id = $1
      order by p.username nulls last, p.id' using actor_id;
  end;
  $body$;
  $fn$, v_target);
end $$;

revoke all on function public.aani_get_blocked_user_ids() from public, anon;
grant execute on function public.aani_get_blocked_user_ids() to authenticated;
revoke all on function public.aani_list_blocked_users() from public, anon;
grant execute on function public.aani_list_blocked_users() to authenticated;

-- ---------------------------------------------------------------------
-- 4) الملف الشخصي: RLS + aani_public_profile
-- ---------------------------------------------------------------------
alter table public.profiles enable row level security;

drop policy if exists aani_profiles_block_guard on public.profiles;
create policy aani_profiles_block_guard on public.profiles
  as restrictive for select to authenticated
  using (not public.aani_profile_blocked_for_viewer(id));

create or replace function public.aani_public_profile(p_user_id uuid)
returns table (
  id uuid,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  cover_url text,
  cover_position_x real,
  cover_position_y real,
  bio text,
  job text,
  website text,
  gender text,
  is_private boolean,
  is_deactivated boolean,
  show_city boolean,
  show_job boolean,
  show_birth_date boolean,
  city text,
  location text,
  birth_date date,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- الحفاظ على بوابة التعطيل إن وُجدت في هذه القاعدة.
  if to_regprocedure('public.aani_assert_not_suspended()') is not null then
    perform public.aani_assert_not_suspended();
  end if;
  if to_regprocedure('public.aani_account_profile_visible(uuid)') is not null then
    if not public.aani_account_profile_visible(p_user_id) then
      return;
    end if;
  end if;

  return query
  select
    profile.id,
    profile.username,
    profile.full_name,
    profile.display_name,
    profile.avatar_url,
    profile.cover_url,
    profile.cover_position_x,
    profile.cover_position_y,
    profile.bio,
    case
      when profile.id = auth.uid() or coalesce(profile.show_job, false) then profile.job
      else null
    end as job,
    profile.website,
    profile.gender,
    profile.is_private,
    profile.is_deactivated,
    profile.show_city,
    profile.show_job,
    profile.show_birth_date,
    case
      when profile.id = auth.uid() or coalesce(profile.show_city, true) then profile.city
      else null
    end as city,
    case
      when profile.id = auth.uid() or coalesce(profile.show_city, true) then profile.location
      else null
    end as location,
    case
      when profile.id = auth.uid() or coalesce(profile.show_birth_date, false) then profile.birth_date
      else null
    end as birth_date,
    profile.created_at,
    profile.updated_at
  from public.profiles as profile
  where profile.id = p_user_id
    and (
      profile.id = auth.uid()
      or auth.uid() is not null
    )
    and (
      profile.id = auth.uid()
      or not public.aani_profile_blocked_for_viewer(profile.id)
    );
end;
$$;
revoke all on function public.aani_public_profile(uuid) from public, anon;
grant execute on function public.aani_public_profile(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 5) المنشورات والتفاعلات: قاعدة قراءة موحّدة + سياسات restrictive
-- ---------------------------------------------------------------------
create or replace function public.aani_can_read_post(p_post_id uuid, p_viewer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.posts as post
    join public.profiles as owner on owner.id = post.user_id
    where post.id = p_post_id
      and (
        (
          p_viewer_id is not null
          and p_viewer_id = auth.uid()
          and post.user_id = p_viewer_id
        )
        or (
          p_viewer_id is not null
          and p_viewer_id = auth.uid()
          and coalesce(post.visibility, 'public') <> 'private'
          and (
            not owner.is_private
            or exists (
              select 1
              from public.follows as accepted
              where accepted.follower_id = p_viewer_id
                and accepted.following_id = post.user_id
            )
          )
          and not public.aani_blocks_exist(p_viewer_id, post.user_id)
          and not public.aani_blocks_exist(post.user_id, p_viewer_id)
        )
        or (
          auth.uid() is null
          and p_viewer_id is null
          and coalesce(post.visibility, 'public') <> 'private'
          and not owner.is_private
        )
      )
  );
$$;
revoke all on function public.aani_can_read_post(uuid, uuid) from public, anon, authenticated;
grant execute on function public.aani_can_read_post(uuid, uuid) to authenticated, anon;

create or replace function public.aani_can_read_post_interactions(p_post_id uuid, p_viewer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.posts as post
    where post.id = p_post_id
      and public.aani_can_read_post(p_post_id, p_viewer_id)
      and (
        p_viewer_id is null
        or post.user_id = p_viewer_id
        or (
          not public.aani_blocks_exist(p_viewer_id, post.user_id)
          and not public.aani_blocks_exist(post.user_id, p_viewer_id)
        )
      )
  );
$$;
revoke all on function public.aani_can_read_post_interactions(uuid, uuid) from public, anon, authenticated;
grant execute on function public.aani_can_read_post_interactions(uuid, uuid) to authenticated;

create or replace function public.aani_can_view_post_comments(p_post_id uuid, p_viewer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.posts as post
    join public.profiles as owner on owner.id = post.user_id
    where post.id = p_post_id
      and p_viewer_id = auth.uid()
      and (
        post.user_id = p_viewer_id
        or (
          not post.hide_comments
          and coalesce(post.visibility, 'public') <> 'private'
          and (
            not owner.is_private
            or exists (
              select 1
              from public.follows as accepted
              where accepted.follower_id = p_viewer_id
                and accepted.following_id = post.user_id
            )
          )
          and not public.aani_blocks_exist(p_viewer_id, post.user_id)
          and not public.aani_blocks_exist(post.user_id, p_viewer_id)
        )
      )
  );
$$;
revoke all on function public.aani_can_view_post_comments(uuid, uuid) from public, anon;
grant execute on function public.aani_can_view_post_comments(uuid, uuid) to authenticated;

create or replace function public.aani_can_comment_on_post(p_post_id uuid, p_commenter_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.posts as post
    join public.profiles as owner on owner.id = post.user_id
    where post.id = p_post_id
      and coalesce(post.comments_disabled, false) = false
      and (p_commenter_id = auth.uid() or auth.uid() is null)
      and (
        post.user_id = p_commenter_id
        or (
          coalesce(post.visibility, 'public') <> 'private'
          and not post.hide_comments
          and (
            not owner.is_private
            or exists (
              select 1
              from public.follows as accepted
              where accepted.follower_id = p_commenter_id
                and accepted.following_id = post.user_id
            )
          )
          and not public.aani_blocks_exist(p_commenter_id, post.user_id)
          and not public.aani_blocks_exist(post.user_id, p_commenter_id)
          and (
            coalesce(post.comment_privacy, 'public') = 'public'
            or (
              post.comment_privacy = 'followers'
              and exists (
                select 1
                from public.follows as follower
                where follower.follower_id = p_commenter_id
                  and follower.following_id = post.user_id
              )
            )
          )
        )
      )
  );
$$;
revoke all on function public.aani_can_comment_on_post(uuid, uuid) from public, anon;
grant execute on function public.aani_can_comment_on_post(uuid, uuid) to authenticated;

do $$
begin
  if to_regclass('public.posts') is not null then
    execute $p$drop policy if exists aani_posts_block_guard on public.posts$p$;
    execute $p$create policy aani_posts_block_guard on public.posts
      as restrictive for select to authenticated
      using (not public.aani_is_user_blocked((select auth.uid()), user_id))$p$;
  end if;
end $$;

do $$
declare
  target text;
begin
  foreach target in array array['comments', 'likes', 'comment_likes', 'comment_dislikes', 'reposts', 'post_shares']
  loop
    if to_regclass('public.' || target) is null then
      continue;
    end if;
    if exists (
      select 1 from pg_attribute
      where attrelid = ('public.' || target)::regclass
        and attname = 'user_id' and attnum > 0 and not attisdropped
    ) then
      execute format('drop policy if exists aani_%s_block_guard on public.%I', target, target);
      execute format(
        'create policy aani_%s_block_guard on public.%I
           as restrictive for select to authenticated
           using (not public.aani_is_user_blocked((select auth.uid()), user_id))',
        target, target
      );
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 6) القصص وأبرز القصص ومشتقاتها
-- ---------------------------------------------------------------------
create or replace function public.aani_can_view_story(p_story_id uuid, p_viewer_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_result boolean;
begin
  -- aani-guard:viewer-identity — لا يُسمح بفحص الصلاحية إلا لهوية المستدعي نفسه
  if p_viewer_id is not null and p_viewer_id is distinct from v_actor then
    raise exception 'Story visibility can only be evaluated for the authenticated viewer'
      using errcode = '42501';
  end if;

  with recursive story_chain (
    id,
    user_id,
    is_close_friends,
    original_story_id,
    media_url,
    media_type,
    created_at,
    expires_at,
    share_type,
    parent_link_valid,
    audience
  ) as (
    select
      story.id,
      story.user_id,
      story.is_close_friends,
      story.original_story_id,
      story.media_url,
      story.media_type,
      story.created_at,
      story.expires_at,
      story.share_type,
      true,
      coalesce(
        nullif(to_jsonb(story) ->> 'audience', ''),
        case when story.is_close_friends then 'close_friends' else 'all' end
      )
    from public.stories as story
    where story.id = p_story_id

    union all

    select
      original.id,
      original.user_id,
      original.is_close_friends,
      original.original_story_id,
      original.media_url,
      original.media_type,
      original.created_at,
      original.expires_at,
      original.share_type,
      (
        child.share_type = 'reshare'
        and child.media_url is not distinct from original.media_url
        and child.media_type = original.media_type
      ),
      coalesce(
        nullif(to_jsonb(original) ->> 'audience', ''),
        case when original.is_close_friends then 'close_friends' else 'all' end
      )
    from public.stories as original
    join story_chain as child on child.original_story_id = original.id
  )
  select
    p_viewer_id is not null
    and exists (select 1 from story_chain where id = p_story_id)
    and not exists (
      select 1
      from story_chain as story
      join public.profiles as owner on owner.id = story.user_id
      where story.created_at < now() - interval '24 hours'
        or story.created_at > now() + interval '5 minutes'
        or story.expires_at <= now()
        or story.expires_at > story.created_at + interval '24 hours'
        or not story.parent_link_valid
        or (
          story.user_id <> p_viewer_id
          and (
            exists (
              select 1 from public.user_blocks as blocked
              where (
                blocked.blocker_id = story.user_id
                and coalesce(
                  to_jsonb(blocked) ->> 'blocked_user_id',
                  to_jsonb(blocked) ->> 'blocked_id'
                ) = p_viewer_id::text
              )
              or (
                blocked.blocker_id = p_viewer_id
                and coalesce(
                  to_jsonb(blocked) ->> 'blocked_user_id',
                  to_jsonb(blocked) ->> 'blocked_id'
                ) = story.user_id::text
              )
            )
            or (owner.is_private and not exists (
              select 1
              from public.follows as accepted
              where accepted.follower_id = p_viewer_id
                and accepted.following_id = story.user_id
            ))
            or (
              story.is_close_friends
              and not exists (
                select 1
                from public.close_friends as listed
                where listed.user_id = story.user_id
                  and listed.friend_id = p_viewer_id
                  and public.aani_is_mutual_follow(p_viewer_id, story.user_id)
              )
            )
            or (
              not story.is_close_friends
              and case lower(coalesce(story.audience, 'all'))
                when 'all' then false
                when 'public' then false
                when 'close_friends' then not exists (
                  select 1
                  from public.close_friends as listed
                  where listed.user_id = story.user_id
                    and listed.friend_id = p_viewer_id
                    and public.aani_is_mutual_follow(p_viewer_id, story.user_id)
                )
                when 'followers' then not exists (
                  select 1
                  from public.follows as accepted
                  where accepted.follower_id = p_viewer_id
                    and accepted.following_id = story.user_id
                )
                else true
              end
            )
          )
        )
    )
  into v_result;

  return coalesce(v_result, false);
end;
$$;
revoke all on function public.aani_can_view_story(uuid, uuid) from public, anon;
grant execute on function public.aani_can_view_story(uuid, uuid) to authenticated;
grant execute on function public.aani_can_view_story(uuid, uuid) to service_role;

do $$
begin
  if to_regclass('public.stories') is not null then
    execute $p$drop policy if exists aani_stories_followers_guard on public.stories$p$;
    execute $p$create policy aani_stories_followers_guard on public.stories
      as restrictive for select to authenticated
      using (public.aani_can_view_story(id, (select auth.uid())))$p$;
  end if;
end $$;

create or replace function public.aani_can_view_profile_highlight(
  p_owner_id uuid,
  p_is_close_friends boolean
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and (
      p_owner_id = (select auth.uid())
      or (
        not public.aani_blocks_exist(p_owner_id, (select auth.uid()))
        and not public.aani_blocks_exist((select auth.uid()), p_owner_id)
        and exists (
          select 1
          from public.profiles as owner
          where owner.id = p_owner_id
            and (
              not owner.is_private
              or exists (
                select 1
                from public.follows as accepted
                where accepted.follower_id = (select auth.uid())
                  and accepted.following_id = p_owner_id
              )
            )
        )
        and (
          not coalesce(p_is_close_friends, false)
          or (
            public.aani_is_mutual_follow(p_owner_id, (select auth.uid()))
            and exists (
              select 1
              from public.close_friends as listed
              where listed.user_id = p_owner_id
                and listed.friend_id = (select auth.uid())
            )
          )
        )
      )
    );
$$;
revoke all on function public.aani_can_view_profile_highlight(uuid, boolean) from public, anon;
grant execute on function public.aani_can_view_profile_highlight(uuid, boolean) to authenticated;

do $$
begin
  if to_regclass('public.profile_highlights') is not null then
    execute $p$drop policy if exists aani_profile_highlights_select_visible on public.profile_highlights$p$;
    execute $p$create policy aani_profile_highlights_select_visible on public.profile_highlights
      for select to authenticated
      using (public.aani_can_view_profile_highlight(user_id, is_close_friends))$p$;
    execute $p$drop policy if exists aani_profile_highlights_block_guard on public.profile_highlights$p$;
    execute $p$create policy aani_profile_highlights_block_guard on public.profile_highlights
      as restrictive for select to authenticated
      using (not public.aani_is_user_blocked((select auth.uid()), user_id))$p$;
  end if;
  if to_regclass('public.profile_highlight_collections') is not null then
    execute $p$drop policy if exists aani_profile_highlight_collections_block_guard on public.profile_highlight_collections$p$;
    execute $p$create policy aani_profile_highlight_collections_block_guard on public.profile_highlight_collections
      as restrictive for select to authenticated
      using (not public.aani_is_user_blocked((select auth.uid()), user_id))$p$;
  end if;
  if to_regclass('public.profile_highlight_likes') is not null then
    execute $p$drop policy if exists aani_profile_highlight_likes_block_guard on public.profile_highlight_likes$p$;
    execute $p$create policy aani_profile_highlight_likes_block_guard on public.profile_highlight_likes
      as restrictive for select to authenticated
      using (not public.aani_is_user_blocked((select auth.uid()), user_id))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 7) الرسائل: إبقاء قراءة السجل القديم، ومنع أي إرسال جديد
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.messages') is not null then
    execute $p$alter table public.messages enable row level security$p$;

    execute $p$drop policy if exists "Users can read their own messages" on public.messages$p$;
    execute $p$create policy "Users can read their own messages" on public.messages
      for select to authenticated
      using (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()))$p$;

    execute $p$drop policy if exists aani_messages_block_select_guard on public.messages$p$;
    execute $p$create policy aani_messages_block_select_guard on public.messages
      as restrictive for select to authenticated
      using (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()))$p$;

    execute $p$drop policy if exists "Users can send messages as themselves" on public.messages$p$;
    execute $p$create policy "Users can send messages as themselves" on public.messages
      for insert to authenticated
      with check (
        sender_id = (select auth.uid())
        and sender_id <> recipient_id
        and not public.aani_is_user_blocked(sender_id, recipient_id)
      )$p$;

    execute $p$drop policy if exists aani_messages_block_insert_guard on public.messages$p$;
    execute $p$create policy aani_messages_block_insert_guard on public.messages
      as restrictive for insert to authenticated
      with check (
        sender_id = (select auth.uid())
        and sender_id <> recipient_id
        and not public.aani_is_user_blocked(sender_id, recipient_id)
      )$p$;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 7b) تفاعلات الرسائل وطلبات المحادثة وعضويتها
--     منع الكتابة/التعديل الجديد بين المحظورين، وإخفاء القديم مع
--     الحفاظ على سجل المحادثة القديم وإمكانية الحذف المشروع.
-- ---------------------------------------------------------------------

-- هل التفاعل (message_id, user_id) بين طرفين بينهما حظر؟
-- لا تكشف علاقة مستخدمين آخرين: إن لم يكن المستدعي أحد طرفي الرسالة ترجع false.
create or replace function public.aani_message_reaction_blocked(p_message_id uuid, p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_other uuid;
begin
  if v_actor is null or p_message_id is null or p_user_id is null then
    return false;
  end if;
  select case when message.sender_id = p_user_id then message.recipient_id else message.sender_id end
    into v_other
  from public.messages as message
  where message.id = p_message_id;
  if v_other is null or v_actor not in (p_user_id, v_other) then
    return false;
  end if;
  return public.aani_blocks_exist(p_user_id, v_other)
    or public.aani_blocks_exist(v_other, p_user_id);
end;
$$;
revoke all on function public.aani_message_reaction_blocked(uuid, uuid) from public, anon;
grant execute on function public.aani_message_reaction_blocked(uuid, uuid) to authenticated;

do $$
begin
  if to_regclass('public.message_reactions') is not null then
    execute $p$alter table public.message_reactions enable row level security$p$;

    -- إخفاء تفاعلات الطرف الآخر القديمة؛ تبقى تفاعلات المستخدم نفسه
    -- مرئية كي يظل حذفها المشروع ممكناً.
    execute $p$drop policy if exists aani_message_reactions_block_select on public.message_reactions$p$;
    execute $p$create policy aani_message_reactions_block_select on public.message_reactions
      as restrictive for select to authenticated
      using (
        user_id = (select auth.uid())
        or not public.aani_message_reaction_blocked(message_id, user_id)
      )$p$;

    execute $p$drop policy if exists aani_message_reactions_block_insert on public.message_reactions$p$;
    execute $p$create policy aani_message_reactions_block_insert on public.message_reactions
      as restrictive for insert to authenticated
      with check (not public.aani_message_reaction_blocked(message_id, user_id))$p$;

    execute $p$drop policy if exists aani_message_reactions_block_update on public.message_reactions$p$;
    execute $p$create policy aani_message_reactions_block_update on public.message_reactions
      as restrictive for update to authenticated
      using (not public.aani_message_reaction_blocked(message_id, user_id))
      with check (not public.aani_message_reaction_blocked(message_id, user_id))$p$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.message_conversation_requests') is not null then
    execute $p$alter table public.message_conversation_requests enable row level security$p$;
    -- إخفاء الطلبات القديمة بين الطرفين المحظورين عن كليهما.
    execute $p$drop policy if exists aani_message_requests_block_select on public.message_conversation_requests$p$;
    execute $p$create policy aani_message_requests_block_select on public.message_conversation_requests
      as restrictive for select to authenticated
      using (not public.aani_is_user_blocked(participant_one_id, participant_two_id))$p$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.aani_message_conversation_members') is not null then
    execute $p$alter table public.aani_message_conversation_members enable row level security$p$;
    -- لا عضوية جديدة ولا تحديث لمحادثة مباشرة بين محظورين؛ السجل القديم يبقى.
    execute $p$drop policy if exists aani_message_conversation_members_block_insert on public.aani_message_conversation_members$p$;
    execute $p$create policy aani_message_conversation_members_block_insert on public.aani_message_conversation_members
      as restrictive for insert to authenticated
      with check (not public.aani_is_user_blocked(user_a, user_b))$p$;
    execute $p$drop policy if exists aani_message_conversation_members_block_update on public.aani_message_conversation_members$p$;
    execute $p$create policy aani_message_conversation_members_block_update on public.aani_message_conversation_members
      as restrictive for update to authenticated
      using (not public.aani_is_user_blocked(user_a, user_b))
      with check (not public.aani_is_user_blocked(user_a, user_b))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 8) المتابعة وطلباتها والمقربون: حراس الإدراج والتحديث والقراءة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.follows') is not null then
    execute $p$drop policy if exists aani_follows_block_guard on public.follows$p$;
    execute $p$create policy aani_follows_block_guard on public.follows
      as restrictive for insert to authenticated
      with check (not public.aani_is_user_blocked(follower_id, following_id))$p$;
    execute $p$drop policy if exists aani_follows_block_select_guard on public.follows$p$;
    execute $p$create policy aani_follows_block_select_guard on public.follows
      as restrictive for select to authenticated
      using (not public.aani_is_user_blocked(follower_id, following_id))$p$;
    execute $p$drop policy if exists aani_follows_block_update_guard on public.follows$p$;
    execute $p$create policy aani_follows_block_update_guard on public.follows
      as restrictive for update to authenticated
      using (not public.aani_is_user_blocked(follower_id, following_id))
      with check (not public.aani_is_user_blocked(follower_id, following_id))$p$;
  end if;
  if to_regclass('public.follow_requests') is not null then
    execute $p$drop policy if exists aani_follow_requests_block_guard on public.follow_requests$p$;
    execute $p$create policy aani_follow_requests_block_guard on public.follow_requests
      as restrictive for insert to authenticated
      with check (not public.aani_is_user_blocked(requester_id, recipient_id))$p$;
    execute $p$drop policy if exists aani_follow_requests_block_select_guard on public.follow_requests$p$;
    execute $p$create policy aani_follow_requests_block_select_guard on public.follow_requests
      as restrictive for select to authenticated
      using (not public.aani_is_user_blocked(requester_id, recipient_id))$p$;
    execute $p$drop policy if exists aani_follow_requests_block_update_guard on public.follow_requests$p$;
    execute $p$create policy aani_follow_requests_block_update_guard on public.follow_requests
      as restrictive for update to authenticated
      using (not public.aani_is_user_blocked(requester_id, recipient_id))
      with check (not public.aani_is_user_blocked(requester_id, recipient_id))$p$;
  end if;
  if to_regclass('public.close_friends') is not null then
    execute $p$drop policy if exists aani_close_friends_block_guard on public.close_friends$p$;
    execute $p$create policy aani_close_friends_block_guard on public.close_friends
      as restrictive for insert to authenticated
      with check (not public.aani_is_user_blocked(user_id, friend_id))$p$;
    execute $p$drop policy if exists aani_close_friends_block_select_guard on public.close_friends$p$;
    execute $p$create policy aani_close_friends_block_select_guard on public.close_friends
      as restrictive for select to authenticated
      using (not public.aani_is_user_blocked(user_id, friend_id))$p$;
    execute $p$drop policy if exists aani_close_friends_block_update_guard on public.close_friends$p$;
    execute $p$create policy aani_close_friends_block_update_guard on public.close_friends
      as restrictive for update to authenticated
      using (not public.aani_is_user_blocked(user_id, friend_id))
      with check (not public.aani_is_user_blocked(user_id, friend_id))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 9) الإشعارات و outbox
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.notifications') is not null then
    execute $p$drop policy if exists aani_notifications_block_guard on public.notifications$p$;
    execute $p$create policy aani_notifications_block_guard on public.notifications
      as restrictive for insert to authenticated
      with check (
        actor_id is null
        or user_id is null
        or not public.aani_is_user_blocked(actor_id, user_id)
      )$p$;
    execute $p$drop policy if exists aani_notifications_block_read_guard on public.notifications$p$;
    execute $p$create policy aani_notifications_block_read_guard on public.notifications
      as restrictive for select to authenticated
      using (actor_id is null or not public.aani_is_user_blocked((select auth.uid()), actor_id))$p$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.story_mentions') is not null then
    execute $p$drop policy if exists aani_story_mentions_block_guard on public.story_mentions$p$;
    execute $p$create policy aani_story_mentions_block_guard on public.story_mentions
      as restrictive for insert to authenticated
      with check (not public.aani_is_user_blocked(author_id, mentioned_id))$p$;
    execute $p$drop policy if exists aani_story_mentions_block_read_guard on public.story_mentions$p$;
    execute $p$create policy aani_story_mentions_block_read_guard on public.story_mentions
      as restrictive for select to authenticated
      using (not public.aani_is_user_blocked((select auth.uid()), author_id))$p$;
  end if;
  if to_regclass('public.story_likes') is not null then
    execute $p$drop policy if exists aani_story_likes_insert_guard on public.story_likes$p$;
    execute $p$create policy aani_story_likes_insert_guard on public.story_likes
      as restrictive for insert to authenticated
      with check (
        user_id = (select auth.uid())
        and public.aani_can_view_story(story_id, (select auth.uid()))
      )$p$;
  end if;
  if to_regclass('public.story_views') is not null then
    execute $p$drop policy if exists aani_story_views_select_story_owner on public.story_views$p$;
    execute $p$create policy aani_story_views_select_story_owner on public.story_views
      for select to authenticated using (
        exists (
          select 1 from public.stories as story
          where story.id = story_views.story_id
            and story.user_id = (select auth.uid())
            and not public.aani_is_user_blocked(story.user_id, story_views.viewer_id)
        )
      )$p$;
    execute $p$drop policy if exists aani_story_views_insert_guard on public.story_views$p$;
    execute $p$create policy aani_story_views_insert_guard on public.story_views
      as restrictive for insert to authenticated with check (
        viewer_id = (select auth.uid())
        and exists (
          select 1 from public.stories as story
          where story.id = story_views.story_id
            and story.user_id <> (select auth.uid())
            and public.aani_can_view_story(story.id, (select auth.uid()))
        )
      )$p$;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 10) المشغلات: منع أي كتابة/تواصل بين الطرفين حتى عبر REST مباشرة
-- ---------------------------------------------------------------------
create or replace function public.aani_prevent_blocked_interaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
  target_id uuid;
  parent_author_id uuid;
  force_check boolean := false;
begin
  -- تحديثات الإشعارات (مثل تعليمها مقروءة عند حذف طلب المتابعة أثناء الحظر)
  -- ليست تفاعلاً جديداً ولا يجوز أن تُفشل عملية الحظر نفسها.
  if tg_op = 'UPDATE' and tg_table_name = 'notifications' then
    return new;
  end if;

  case tg_table_name
    when 'messages' then
      actor_id := new.sender_id;
      target_id := new.recipient_id;
    when 'message_reactions' then
      actor_id := new.user_id;
      force_check := true;
      select case when message.sender_id = new.user_id then message.recipient_id else message.sender_id end
        into target_id
      from public.messages as message
      where message.id = new.message_id;
    when 'message_conversation_requests' then
      actor_id := new.requester_id;
      target_id := new.recipient_id;
      force_check := true;
    when 'aani_message_conversation_members' then
      actor_id := new.user_a;
      target_id := new.user_b;
      force_check := true;
    when 'follows' then
      actor_id := new.follower_id;
      target_id := new.following_id;
    when 'follow_requests' then
      actor_id := new.requester_id;
      target_id := new.recipient_id;
    when 'close_friends' then
      actor_id := new.user_id;
      target_id := new.friend_id;
    when 'story_mentions' then
      actor_id := new.author_id;
      target_id := new.mentioned_id;
    when 'notifications' then
      actor_id := new.actor_id;
      target_id := new.user_id;
    when 'likes' then
      actor_id := new.user_id;
      select post.user_id into target_id from public.posts as post where post.id = new.post_id;
    when 'comments' then
      actor_id := new.user_id;
      select post.user_id into target_id from public.posts as post where post.id = new.post_id;
      if new.parent_id is not null then
        select parent.user_id into parent_author_id
        from public.comments as parent
        where parent.id = new.parent_id;
      end if;
    when 'comment_likes' then
      actor_id := new.user_id;
      select comment.user_id into target_id from public.comments as comment where comment.id = new.comment_id;
    when 'comment_dislikes' then
      actor_id := new.user_id;
      select comment.user_id into target_id from public.comments as comment where comment.id = new.comment_id;
    when 'story_likes' then
      actor_id := new.user_id;
      select story.user_id into target_id from public.stories as story where story.id = new.story_id;
    when 'post_feedback' then
      actor_id := new.user_id;
      select post.user_id into target_id from public.posts as post where post.id = new.post_id;
    when 'post_shares' then
      actor_id := new.user_id;
      select post.user_id into target_id from public.posts as post where post.id = new.post_id;
    when 'reposts' then
      actor_id := new.user_id;
      select post.user_id into target_id from public.posts as post where post.id = new.post_id;
    when 'profile_highlight_likes' then
      actor_id := new.user_id;
      select highlight.user_id into target_id
      from public.profile_highlights as highlight
      where highlight.id = new.highlight_id;
    else
      return new;
  end case;

  if actor_id is not null
     and (
       force_check
       or actor_id = auth.uid()
       or auth.uid() is null
     )
     and (
       (
         target_id is not null
         and (
           public.aani_blocks_exist(actor_id, target_id)
           or public.aani_blocks_exist(target_id, actor_id)
         )
       )
       or (
         parent_author_id is not null
         and (
           public.aani_blocks_exist(actor_id, parent_author_id)
           or public.aani_blocks_exist(parent_author_id, actor_id)
         )
       )
     ) then
    raise exception 'Interaction is not allowed between blocked accounts' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.aani_prevent_blocked_interaction() from public, anon, authenticated;

do $$
declare
  target text;
  trigger_table text;
begin
  foreach trigger_table in array array[
    'messages', 'follows', 'follow_requests', 'close_friends',
    'story_mentions', 'notifications', 'likes', 'comments',
    'comment_likes', 'comment_dislikes', 'story_likes', 'post_feedback',
    'post_shares', 'reposts', 'profile_highlight_likes',
    'message_reactions', 'message_conversation_requests',
    'aani_message_conversation_members'
  ]
  loop
    if to_regclass('public.' || trigger_table) is null then
      continue;
    end if;
    execute format('drop trigger if exists aani_blocked_%s_trg on public.%I', trigger_table, trigger_table);
    execute format(
      'create trigger aani_blocked_%s_trg before insert or update on public.%I
         for each row execute function public.aani_prevent_blocked_interaction()',
      trigger_table, trigger_table
    );
  end loop;
end $$;

-- outbox: لا يُسجَّل حدث Push بين طرفين بينهما حظر (حتى لو أتى من مسار قديم).
do $$
begin
  if to_regclass('public.notification_outbox') is null then
    return;
  end if;

  execute $fn$
    create or replace function public.aani_block_outbox_between_blocked()
    returns trigger
    language plpgsql
    security definer
    set search_path = ''
    as $body$
    declare
      actor_id uuid;
      payload jsonb;
    begin
      payload := coalesce(new.payload, '{}'::jsonb);
      if new.recipient_user_id is null then
        return new;
      end if;
      begin
        actor_id := coalesce(
          nullif(payload ->> 'actor_id', '')::uuid,
          nullif(payload ->> 'sender_id', '')::uuid
        );
      exception when others then
        actor_id := null;
      end;
      if actor_id is not null then
        if public.aani_blocks_exist(actor_id, new.recipient_user_id)
           or public.aani_blocks_exist(new.recipient_user_id, actor_id) then
          return null;
        end if;
      end if;
      return new;
    end;
    $body$;
  $fn$;

  execute 'revoke all on function public.aani_block_outbox_between_blocked() from public, anon, authenticated';
  execute 'drop trigger if exists aani_block_outbox_between_blocked on public.notification_outbox';
  execute $trg$
    create trigger aani_block_outbox_between_blocked
      before insert on public.notification_outbox
      for each row execute function public.aani_block_outbox_between_blocked()
  $trg$;
end $$;

-- ---------------------------------------------------------------------
-- 10b) حماية Realtime: قناة المحادثة الخاصة ومكالمات inbox
--      (تعمل مع القنوات الخاصة private التي تمر بسياسات realtime.messages)
-- ---------------------------------------------------------------------
create or replace function public.aani_call_topic_target(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^aani-call-user-[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then substring(p_topic from 16)::uuid
    else null
  end;
$$;
revoke all on function public.aani_call_topic_target(text) from public, anon;
grant execute on function public.aani_call_topic_target(text) to authenticated;

-- قراءة صندوق المكالمات: صاحبه وحده (لا يكفي أن يكون المستدعي غير محظور).
create or replace function public.aani_call_topic_read_allowed(p_target uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and p_target is not null
    and p_target = (select auth.uid());
$$;
revoke all on function public.aani_call_topic_read_allowed(uuid) from public, anon;
grant execute on function public.aani_call_topic_read_allowed(uuid) to authenticated;

-- إرسال إشارة إلى صندوق target: بلا حظر في الاتجاهين (الهوية والاتجاه يفرضان
-- في سياسة realtime.messages على payload).
create or replace function public.aani_call_topic_write_allowed(p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and p_target is not null
    and (
      p_target = (select auth.uid())
      or (
        not public.aani_blocks_exist((select auth.uid()), p_target)
        and not public.aani_blocks_exist(p_target, (select auth.uid()))
      )
    );
$$;
revoke all on function public.aani_call_topic_write_allowed(uuid) from public, anon;
grant execute on function public.aani_call_topic_write_allowed(uuid) to authenticated;
alter function public.aani_call_topic_write_allowed(uuid) owner to postgres;

-- أُلغيت الدالة القديمة التي كانت تمنح القراءة والكتابة معاً لكل غير محظور
-- (تُحذف بعد إسقاط السياسات القديمة المعتمدة عليها في القسم 10b).

-- مسار إرسال الإشارات: لا ينضم المرسل إلى صندوق المستلم إطلاقاً. يتحقق الخادم
-- من هوية المرسل واتجاه الإشارة والحظر في الاتجاهين، ثم ينشرها private=true
-- فلا تصل إلا القنوات الخاصة (التي يجتاز انضمامها سياسة القراءة لصاحب الصندوق).
create or replace function public.aani_send_call_signal(p_recipient uuid, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sender uuid := auth.uid();
  v_topic text;
  v_payload jsonb;
begin
  if v_sender is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  if p_recipient is null or p_recipient = v_sender then
    raise exception 'Invalid call recipient' using errcode = '22023';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid call signal payload' using errcode = '22023';
  end if;
  if octet_length(p_payload::text) > 262144 then
    raise exception 'Call signal payload is too large' using errcode = '22023';
  end if;
  if public.aani_blocks_exist(v_sender, p_recipient)
     or public.aani_blocks_exist(p_recipient, v_sender) then
    raise exception 'Call signal is not allowed between blocked accounts' using errcode = '42501';
  end if;

  v_payload := p_payload || jsonb_build_object('from', v_sender::text, 'to', p_recipient::text);
  v_topic := 'aani-call-user-' || p_recipient::text;
  perform set_config('realtime.topic', v_topic, true);

  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    perform realtime.send(v_payload, 'signal', v_topic, true);
  elsif to_regclass('realtime.messages') is not null then
    insert into realtime.messages (topic, extension, payload, event, private)
    values (v_topic, 'broadcast', v_payload, 'signal', true);
  else
    raise exception 'Realtime is unavailable' using errcode = '55000';
  end if;
end;
$$;
revoke all on function public.aani_send_call_signal(uuid, jsonb) from public, anon;
grant execute on function public.aani_send_call_signal(uuid, jsonb) to authenticated;
alter function public.aani_send_call_signal(uuid, jsonb) owner to postgres;

do $$
begin
  if to_regclass('realtime.messages') is null then
    return;
  end if;
  if to_regprocedure('realtime.topic()') is null then
    return;
  end if;

  -- قناة المحادثة: العضوية القديمة تبقى للقراءة، لكن لا نشر بين طرفين محظورين.
  if to_regclass('public.aani_message_conversation_members') is not null then
    execute $p$drop policy if exists aani_conversation_broadcast_block_write on realtime.messages$p$;
    execute $p$create policy aani_conversation_broadcast_block_write on realtime.messages
      as restrictive for insert to authenticated
      with check (
        extension <> 'broadcast'
        or coalesce(realtime.topic(), '') not like 'aani-conversation:%'
        or not exists (
          select 1 from public.aani_message_conversation_members as member
          where (member.user_a = (select auth.uid()) or member.user_b = (select auth.uid()))
            and 'aani-conversation:' || member.user_a || ':' || member.user_b = realtime.topic()
            and public.aani_is_user_blocked(member.user_a, member.user_b)
        )
      )$p$;
  end if;

  -- صندوق المكالمات (aani-call-user-<owner>): القراءة/الانضمام لصاحبه وحده،
  -- والإرسال بهوية المرسل (payload.from) واتجاهه (payload.to) وبلا حظر في الاتجاهين.
  -- الرسائل تُنشر private=true فلا تصل قناة عامة ولا تُقرأ إلا عبر سياسة القراءة.
  execute $p$drop policy if exists aani_call_inbox_broadcast_block_write on realtime.messages$p$;
  execute $p$drop policy if exists aani_call_inbox_broadcast_block_read on realtime.messages$p$;
  execute $p$drop policy if exists aani_call_inbox_broadcast_read on realtime.messages$p$;
  execute $p$drop policy if exists aani_call_inbox_broadcast_write on realtime.messages$p$;

  execute $p$drop policy if exists aani_call_inbox_read_owner on realtime.messages$p$;
  execute $p$create policy aani_call_inbox_read_owner on realtime.messages
    for select to authenticated
    using (
      realtime.messages.extension = 'broadcast'
      and coalesce(realtime.messages.topic, '') like 'aani-call-user-%'
      and public.aani_call_topic_read_allowed(public.aani_call_topic_target(realtime.messages.topic))
    )$p$;
  execute $p$drop policy if exists aani_call_inbox_read_owner_guard on realtime.messages$p$;
  execute $p$create policy aani_call_inbox_read_owner_guard on realtime.messages
    as restrictive for select to authenticated
    using (
      realtime.messages.extension <> 'broadcast'
      or coalesce(realtime.messages.topic, '') not like 'aani-call-user-%'
      or public.aani_call_topic_read_allowed(public.aani_call_topic_target(realtime.messages.topic))
    )$p$;

  execute $p$drop policy if exists aani_call_inbox_write_sender on realtime.messages$p$;
  execute $p$create policy aani_call_inbox_write_sender on realtime.messages
    for insert to authenticated
    with check (
      realtime.messages.extension = 'broadcast'
      and coalesce(realtime.messages.topic, '') like 'aani-call-user-%'
      and public.aani_call_topic_target(realtime.messages.topic) is not null
      and public.aani_call_topic_write_allowed(public.aani_call_topic_target(realtime.messages.topic))
      and realtime.messages.payload is not null
      and realtime.messages.payload ->> 'from' = (select auth.uid())::text
      and realtime.messages.payload ->> 'to' = public.aani_call_topic_target(realtime.messages.topic)::text
    )$p$;
  execute $p$drop policy if exists aani_call_inbox_write_sender_guard on realtime.messages$p$;
  execute $p$create policy aani_call_inbox_write_sender_guard on realtime.messages
    as restrictive for insert to authenticated
    with check (
      realtime.messages.extension <> 'broadcast'
      or coalesce(realtime.messages.topic, '') not like 'aani-call-user-%'
      or (
        public.aani_call_topic_target(realtime.messages.topic) is not null
        and public.aani_call_topic_write_allowed(public.aani_call_topic_target(realtime.messages.topic))
        and realtime.messages.payload is not null
        and realtime.messages.payload ->> 'from' = (select auth.uid())::text
        and realtime.messages.payload ->> 'to' = public.aani_call_topic_target(realtime.messages.topic)::text
      )
    )$p$;
end $$;

drop function if exists public.aani_call_topic_allowed(uuid);

-- ---------------------------------------------------------------------
-- 11) تحقق سريع بعد التطبيق
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_block_user(uuid)') is null then
    raise exception 'ASSERT: aani_block_user(uuid) missing after migration';
  end if;
  if to_regprocedure('public.aani_unblock_user(uuid)') is null then
    raise exception 'ASSERT: aani_unblock_user(uuid) missing after migration';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'profiles'
      and policyname = 'aani_profiles_block_guard' and permissive = 'RESTRICTIVE'
  ) then
    raise exception 'ASSERT: profile block guard missing';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'aani_block_user' and p.prosecdef
  ) then
    raise exception 'ASSERT: aani_block_user must be security definer';
  end if;
  if to_regclass('public.follows') is not null and not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'follows'
      and policyname = 'aani_follows_block_select_guard' and permissive = 'RESTRICTIVE'
  ) then
    raise exception 'ASSERT: follows select block guard missing';
  end if;
  if to_regclass('public.message_reactions') is not null and not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'message_reactions'
      and policyname = 'aani_message_reactions_block_select' and permissive = 'RESTRICTIVE'
  ) then
    raise exception 'ASSERT: message_reactions block guard missing';
  end if;
  if to_regclass('public.message_conversation_requests') is not null and not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'message_conversation_requests'
      and policyname = 'aani_message_requests_block_select' and permissive = 'RESTRICTIVE'
  ) then
    raise exception 'ASSERT: message request block guard missing';
  end if;
  if to_regclass('public.aani_message_conversation_members') is not null then
    if not exists (
      select 1 from pg_trigger
      where tgrelid = 'public.aani_message_conversation_members'::regclass
        and tgname = 'aani_blocked_aani_message_conversation_members_trg'
        and not tgisinternal
    ) then
      raise exception 'ASSERT: conversation members block trigger missing';
    end if;
  end if;
  if to_regclass('public.message_reactions') is not null and not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.message_reactions'::regclass
      and tgname = 'aani_blocked_message_reactions_trg'
      and not tgisinternal
  ) then
    raise exception 'ASSERT: message reactions block trigger missing';
  end if;
  if to_regclass('public.message_conversation_requests') is not null and not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.message_conversation_requests'::regclass
      and tgname = 'aani_blocked_message_conversation_requests_trg'
      and not tgisinternal
  ) then
    raise exception 'ASSERT: message requests block trigger missing';
  end if;
  if to_regprocedure('public.aani_call_topic_allowed(uuid)') is not null then
    raise exception 'ASSERT: legacy aani_call_topic_allowed must be dropped';
  end if;
  if to_regprocedure('public.aani_call_topic_read_allowed(uuid)') is null
     or to_regprocedure('public.aani_call_topic_write_allowed(uuid)') is null
     or to_regprocedure('public.aani_send_call_signal(uuid, jsonb)') is null then
    raise exception 'ASSERT: call signal functions missing after migration';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'aani_send_call_signal' and p.prosecdef
  ) then
    raise exception 'ASSERT: aani_send_call_signal must be security definer';
  end if;
  if has_function_privilege('anon', 'public.aani_send_call_signal(uuid,jsonb)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute aani_send_call_signal';
  end if;
  if to_regclass('realtime.messages') is not null and to_regprocedure('realtime.topic()') is not null then
    if not exists (
      select 1 from pg_policies
      where schemaname = 'realtime' and tablename = 'messages'
        and policyname = 'aani_call_inbox_read_owner_guard' and permissive = 'RESTRICTIVE'
    ) then
      raise exception 'ASSERT: call inbox read owner guard missing';
    end if;
    if not exists (
      select 1 from pg_policies
      where schemaname = 'realtime' and tablename = 'messages'
        and policyname = 'aani_call_inbox_write_sender_guard' and permissive = 'RESTRICTIVE'
    ) then
      raise exception 'ASSERT: call inbox write sender guard missing';
    end if;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
