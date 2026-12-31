-- =====================================================================
-- Aani Social — إخفاء الحسابات بالكامل من لوحة الإدارة (مستقل عن التعطيل)
-- الإصدار: 20280213000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- إخفاء الحساب قرار إداري يدوي صريح (لا إخفاء تلقائي ولا صفوف افتراضية).
-- الحساب المخفي يبقى قائماً بكل بياناته وصلاحياته ويسجّل الدخول ويستعمل
-- حسابه؛ ويُحجب عن بقية المستخدمين فقط حتى إلغاء الإخفاء يدوياً.
--
-- ما يفعله هذا الترحيل:
--   1) جدول مستقل public.aani_hidden_accounts (لا يستخدم aani_admin_suspensions):
--      صف واحد لكل حساب (user_id مفتاح أساسي) مع حالة صريحة hidden/visible
--      وفهرس فريد جزئي يمنع أكثر من سجل فعال للحساب نفسه. RLS مفعّل، ولا
--      صلاحية مباشرة لـpublic/anon/authenticated (REST لا يغيّر السجل).
--   2) مساعد خادمي aani_account_hidden_by_admin(uuid) (definer/stable،
--      search_path = '') تُستدعى من سياسات RLS ومن الدوال الإدارية.
--   3) ثلاث RPC إدارية بصلاحية admin.users.manage خادمياً:
--        aani_admin_search_hidden_accounts(text, integer)
--        aani_admin_hide_account(uuid)
--        aani_admin_unhide_account(uuid)
--      كل إخفاء/إلغاء يُسجَّل في سجل تدقيق الإدارة عبر _aani_admin_write_audit.
--   4) حُرّاس RLS تقييدية (تُجمع بـAND مع السياسات القائمة، بلا توسيع أي قراءة):
--        profiles / posts / stories / comments: صاحب الحساب يرى صفوفه دائماً،
--        وغيره لا يرى صفوف الحساب المخفي.
--   5) منع المراسلة في الاتجاهين بمشغّل BEFORE INSERT على public.messages
--      (الحساب المخفي لا يبدأ محادثة ولا يستقبل رسالة جديدة).
--   6) aani_conversation_partner_hidden(uuid): Boolean للواجهة وحدها (بمحادثة
--      قائمة) لعرض «هذا الحساب غير متاح» وتعطيل الإرسال.
--   7) بوابة وسائط جديدة aani_can_read_media_object_visible(text) تغلّف البوابة
--      المبوَّبة القائمة (بلا تعديل سلوكها) وترفض وسائط صاحبها المخفي لغير
--      صاحبها، وتُستدعى من سياسات storage.objects ومن مسار ImageKit.
--   8) إعادة تعريف aani_public_profile وaani_get_user_suggestions بالعمود نفسه
--      والسلوك نفسه مع شرط الإخفاء (لا تُكشف بيانات الحساب المخفي).
--
-- لا يُعدَّل نظام التعطيل المؤقت ولا الطعنات ولا تُحذف أي بيانات.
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
  if to_regclass('public.profiles') is null
     or to_regclass('public.posts') is null
     or to_regclass('public.stories') is null
     or to_regclass('public.comments') is null
     or to_regclass('public.messages') is null then
    raise exception 'apply the social features migrations before 20280213000000';
  end if;
  if to_regprocedure('public.aani_public_profile(uuid)') is null then
    raise exception 'apply 20271224000000 (public profile) before 20280213000000';
  end if;
  if to_regprocedure('public.aani_can_read_media_object_gated(text)') is null then
    raise exception 'apply 20271221000000 (media gate) before 20280213000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) سجل الإخفاء المستقل
-- ---------------------------------------------------------------------
-- إعادة التطبيق بعد الاستخدام لا تُفشل فحص «يبدأ فارغاً».
do $$
begin
  if to_regclass('public.aani_hidden_accounts') is not null then
    perform set_config('aani.hidden_accounts_preexisting', '1', true);
  end if;
end
$$;

create table if not exists public.aani_hidden_accounts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  state text not null default 'hidden' check (state in ('hidden', 'visible')),
  hidden_at timestamptz,
  hidden_by uuid references public.profiles (id) on delete set null,
  unhidden_at timestamptz,
  unhidden_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

comment on table public.aani_hidden_accounts is
  'إخفاء الحساب عن بقية المستخدمين بقرار إداري صريح (مستقل عن التعطيل). صف واحد لكل حساب، والحالة hidden/visible تحدد الإخفاء الفعال. لا وصول مباشر للعميل: الكتابة عبر RPC الإدارية وحدها.';

-- لا يبقى أكثر من سجل فعال (hidden) للحساب نفسه.
create unique index if not exists aani_hidden_accounts_one_active_idx
  on public.aani_hidden_accounts (user_id)
  where state = 'hidden';

alter table public.aani_hidden_accounts enable row level security;
revoke all on table public.aani_hidden_accounts from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select, insert, update, delete on table public.aani_hidden_accounts to service_role';
  end if;
end
$$;

drop policy if exists aani_hidden_accounts_service_role on public.aani_hidden_accounts;
create policy aani_hidden_accounts_service_role on public.aani_hidden_accounts
  for all to service_role
  using (true)
  with check (true);

-- ---------------------------------------------------------------------
-- 2) مساعد الإخفاء: Boolean لسياسات RLS وللدوال الإدارية
-- ---------------------------------------------------------------------
create or replace function public.aani_account_hidden_by_admin(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    exists (
      select 1
      from public.aani_hidden_accounts as hidden
      where hidden.user_id = p_user_id
        and hidden.state = 'hidden'
    ),
    false
  );
$$;

comment on function public.aani_account_hidden_by_admin(uuid) is
  'هل هذا الحساب مخفي إدارياً الآن (سجل فعال بحالة hidden في aani_hidden_accounts)؟ Boolean فقط لسياسات RLS؛ لا يكشف من نفّذ الإخفاء ولا وقته.';

revoke all on function public.aani_account_hidden_by_admin(uuid)
  from public, anon, authenticated;
grant execute on function public.aani_account_hidden_by_admin(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 3) RPC إدارية بصلاحية admin.users.manage
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_search_hidden_accounts(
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
      public.aani_account_hidden_by_admin(p.id) as is_hidden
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

create or replace function public.aani_admin_hide_account(p_user_id uuid)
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
  if not exists (select 1 from public.profiles where id = p_user_id) then
    return jsonb_build_object('ok', false, 'error', 'لا يوجد حساب بهذا المعرّف.');
  end if;
  insert into public.aani_hidden_accounts
    (user_id, state, hidden_at, hidden_by, unhidden_at, unhidden_by, updated_at)
  values
    (p_user_id, 'hidden', now(), v_actor, null, null, now())
  on conflict (user_id) do update
    set state = 'hidden',
        hidden_at = now(),
        hidden_by = v_actor,
        unhidden_at = null,
        unhidden_by = null,
        updated_at = now();
  perform public._aani_admin_write_audit(
    'hide_account', 'user', p_user_id, 'قرار إداري', 'ok', 'user', p_user_id::text, false
  );
  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'hidden', true);
end $$;

create or replace function public.aani_admin_unhide_account(p_user_id uuid)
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
  if not exists (select 1 from public.profiles where id = p_user_id) then
    return jsonb_build_object('ok', false, 'error', 'لا يوجد حساب بهذا المعرّف.');
  end if;
  insert into public.aani_hidden_accounts
    (user_id, state, hidden_at, hidden_by, unhidden_at, unhidden_by, updated_at)
  values
    (p_user_id, 'visible', null, null, now(), v_actor, now())
  on conflict (user_id) do update
    set state = 'visible',
        hidden_at = null,
        hidden_by = null,
        unhidden_at = now(),
        unhidden_by = v_actor,
        updated_at = now();
  perform public._aani_admin_write_audit(
    'unhide_account', 'user', p_user_id, 'قرار إداري', 'ok', 'user', p_user_id::text, false
  );
  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'hidden', false);
end $$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'aani_admin_search_hidden_accounts(text,integer)',
    'aani_admin_hide_account(uuid)',
    'aani_admin_unhide_account(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end
$$;

-- ---------------------------------------------------------------------
-- 4) حُرّاس القراءة التقييدية: صاحب الحساب يرى صفوفه، وغيره لا يرى المخفي
-- ---------------------------------------------------------------------
drop policy if exists aani_hidden_account_profile_guard on public.profiles;
create policy aani_hidden_account_profile_guard on public.profiles
  as restrictive for select to authenticated
  using (
    id = (select auth.uid())
    or not public.aani_account_hidden_by_admin(id)
  );

drop policy if exists aani_hidden_account_content_guard on public.posts;
create policy aani_hidden_account_content_guard on public.posts
  as restrictive for select to authenticated
  using (
    user_id = (select auth.uid())
    or not public.aani_account_hidden_by_admin(user_id)
  );

drop policy if exists aani_hidden_account_content_guard on public.stories;
create policy aani_hidden_account_content_guard on public.stories
  as restrictive for select to authenticated
  using (
    user_id = (select auth.uid())
    or not public.aani_account_hidden_by_admin(user_id)
  );

drop policy if exists aani_hidden_account_content_guard on public.comments;
create policy aani_hidden_account_content_guard on public.comments
  as restrictive for select to authenticated
  using (
    user_id = (select auth.uid())
    or not public.aani_account_hidden_by_admin(user_id)
  );

-- ---------------------------------------------------------------------
-- 5) منع المراسلة في الاتجاهين (خادمياً، لطلبات REST المباشرة أيضاً)
-- ---------------------------------------------------------------------
create or replace function public.aani_block_hidden_account_messaging()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.aani_account_hidden_by_admin(new.sender_id) then
    raise exception 'the sender account is hidden; sending messages is not allowed'
      using errcode = '42501';
  end if;
  if new.recipient_id is not null
     and public.aani_account_hidden_by_admin(new.recipient_id) then
    raise exception 'the recipient account is hidden; messages cannot be delivered'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.aani_block_hidden_account_messaging() from public, anon, authenticated;

drop trigger if exists aani_block_hidden_message_insert on public.messages;
create trigger aani_block_hidden_message_insert
  before insert on public.messages
  for each row execute function public.aani_block_hidden_account_messaging();

-- ---------------------------------------------------------------------
-- 6) حكم محدود للواجهة: شريك محادثة قائمة مخفي إدارياً؟
-- ---------------------------------------------------------------------
create or replace function public.aani_conversation_partner_hidden(p_partner_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_viewer uuid := auth.uid();
begin
  if v_viewer is null or p_partner_id is null or p_partner_id = v_viewer then
    return false;
  end if;
  if not exists (
    select 1
    from public.messages as message
    where (message.sender_id = v_viewer and message.recipient_id = p_partner_id)
       or (message.sender_id = p_partner_id and message.recipient_id = v_viewer)
  ) then
    return false;
  end if;
  return coalesce(public.aani_account_hidden_by_admin(p_partner_id), false);
end;
$$;

comment on function public.aani_conversation_partner_hidden(uuid) is
  'هل شريك محادثة قائمة (بين المستدعي وهذا المعرّف) مخفي إدارياً؟ Boolean للواجهة فقط: تعرض «هذا الحساب غير متاح» وتُعطّل الإرسال. لا تكشف إخفاء من لا محادثة معك.';

revoke all on function public.aani_conversation_partner_hidden(uuid)
  from public, anon, authenticated;
grant execute on function public.aani_conversation_partner_hidden(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 7) بوابة قراءة الوسائط: رفض وسائط الحساب المخفي لغير صاحبه
-- ---------------------------------------------------------------------
create or replace function public.aani_can_read_media_object_visible(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_viewer uuid := auth.uid();
  v_owner text;
  v_asset_owner uuid;
  v_post_owner uuid;
begin
  if v_viewer is null then
    return false;
  end if;

  v_owner := public.aani_media_owner_id(p_object_name);
  if v_owner is not null then
    if public.aani_account_hidden_by_admin(v_owner::uuid)
       and v_owner::uuid <> v_viewer then
      return false;
    end if;
  else
    v_asset_owner := public.aani_media_content_owner(p_object_name);
    if v_asset_owner is null then
      return false;
    end if;
    v_post_owner := public.aani_media_content_post_owner(p_object_name);
    if public.aani_account_hidden_by_admin(v_asset_owner)
       and v_asset_owner <> v_viewer then
      return false;
    end if;
    if v_post_owner is not null
       and public.aani_account_hidden_by_admin(v_post_owner)
       and v_post_owner <> v_viewer then
      return false;
    end if;
  end if;

  return coalesce(public.aani_can_read_media_object_gated(p_object_name), false);
end;
$$;

comment on function public.aani_can_read_media_object_visible(text) is
  'بوابة قراءة الوسائط النهائية: ترفض وسائط صاحبها المخفي إدارياً لغير صاحبه، ثم تُفوّض إلى البوابة المبوَّبة القائمة (التعطيل والملكية والخصوصية) كما هي.';

revoke all on function public.aani_can_read_media_object_visible(text)
  from public, anon, authenticated;
grant execute on function public.aani_can_read_media_object_visible(text)
  to authenticated;

do $$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage.objects غائب — مسار ImageKit وحده مُغطّى في هذه القاعدة';
    return;
  end if;

  execute 'drop policy if exists "Aani media is readable by signed-in users" on storage.objects';
  execute $policy$
    create policy "Aani media is readable by signed-in users" on storage.objects
      for select to authenticated
      using (
        bucket_id = 'aani-media'
        and public.aani_can_read_media_object_visible(name)
      )
  $policy$;

  execute 'drop policy if exists aani_media_objects_read_guard on storage.objects';
  execute $policy$
    create policy aani_media_objects_read_guard on storage.objects
      as restrictive for select to authenticated
      using (
        bucket_id <> 'aani-media'
        or public.aani_can_read_media_object_visible(name)
      )
  $policy$;
end
$$;

-- ---------------------------------------------------------------------
-- 8) الملف العام: نفس الأعمدة الـ22 والسلوك نفسه + شرط الإخفاء
-- ---------------------------------------------------------------------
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
  -- الحساب المعطّل لا يقرأ ملف أي حساب — ولا ملفه — قبل أي بيانات.
  perform public.aani_assert_not_suspended();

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
    -- المهنة: لصاحب الحساب دائماً، ولغيره فقط عندما show_job = true.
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
    -- المدينة/الموقع وتاريخ الميلاد: لصاحب الحساب دائماً، ولغيره حسب الإظهار.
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
    -- الملف المعطّل: لا يُعرض لغيره (ولا شريك محادثة قائمة) — والسبب والمدة
    -- لا يظهران في أي عمود.
    and public.aani_account_profile_visible(profile.id)
    -- الحساب المخفي إدارياً: لا يُعرض الملف العام لغيره؛ صاحبه يراه دائماً.
    and (
      profile.id = auth.uid()
      or not public.aani_account_hidden_by_admin(profile.id)
    );
end;
$$;

revoke all on function public.aani_public_profile(uuid) from public, anon;
grant execute on function public.aani_public_profile(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 9) الاقتراحات: استبعاد الحسابات المخفية من المصدر نفسه
-- ---------------------------------------------------------------------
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
      -- الحساب المخفي إدارياً لا يظهر في الاقتراحات.
      and not public.aani_account_hidden_by_admin(p.id)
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

-- ---------------------------------------------------------------------
-- 10) تحقق داخلي: الجدول والسجل الفارغ والحُرّاس والصلاحيات
-- ---------------------------------------------------------------------
do $$
declare
  v_fn text;
  v_proc record;
  v_policy record;
begin
  -- السجل يبدأ فارغاً عند التطبيق الأول: لا إخفاء تلقائي لأي حساب.
  if coalesce(current_setting('aani.hidden_accounts_preexisting', true), '') <> '1'
     and exists (select 1 from public.aani_hidden_accounts) then
    raise exception 'ASSERT: the hidden accounts registry must start empty';
  end if;

  -- RLS مفعّل ولا صلاحية مباشرة للعميل.
  if not exists (
    select 1 from pg_class
    where oid = 'public.aani_hidden_accounts'::regclass and relrowsecurity
  ) then
    raise exception 'ASSERT: RLS must be enabled on aani_hidden_accounts';
  end if;
  if has_table_privilege('authenticated', 'public.aani_hidden_accounts', 'SELECT')
     or has_table_privilege('authenticated', 'public.aani_hidden_accounts', 'INSERT')
     or has_table_privilege('authenticated', 'public.aani_hidden_accounts', 'UPDATE')
     or has_table_privilege('authenticated', 'public.aani_hidden_accounts', 'DELETE') then
    raise exception 'ASSERT: authenticated must not read or write aani_hidden_accounts directly';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_table_privilege('anon', 'public.aani_hidden_accounts', 'SELECT') then
    raise exception 'ASSERT: anon must not read aani_hidden_accounts';
  end if;

  -- سجل فريد فعال لكل حساب.
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'aani_hidden_accounts'
      and indexname = 'aani_hidden_accounts_one_active_idx'
  ) then
    raise exception 'ASSERT: the single active hidden row index is missing';
  end if;

  foreach v_fn in array array[
    'public.aani_account_hidden_by_admin(uuid)',
    'public.aani_admin_search_hidden_accounts(text,integer)',
    'public.aani_admin_hide_account(uuid)',
    'public.aani_admin_unhide_account(uuid)',
    'public.aani_conversation_partner_hidden(uuid)',
    'public.aani_can_read_media_object_visible(text)'
  ] loop
    if to_regprocedure(v_fn) is null then
      raise exception 'ASSERT: % is missing', v_fn;
    end if;
    select proc.prosecdef, proc.provolatile, proc.proconfig into v_proc
    from pg_proc as proc
    where proc.oid = to_regprocedure(v_fn);
    if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
      raise exception 'ASSERT: % must be definer and stable', v_fn;
    end if;
    if v_proc.proconfig is null
       or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
      raise exception 'ASSERT: % must pin search_path', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'EXECUTE') then
      raise exception 'ASSERT: anon must not execute %', v_fn;
    end if;
    if not has_function_privilege('authenticated', v_fn, 'EXECUTE') then
      raise exception 'ASSERT: authenticated must execute %', v_fn;
    end if;
  end loop;

  -- الحُرّاس الأربعة تقييدية على القراءة للمستخدم المصادق.
  for v_policy in
    select policyname, tablename, permissive, cmd, roles, coalesce(qual, '') as qual
    from pg_policies
    where schemaname = 'public'
      and policyname in ('aani_hidden_account_profile_guard', 'aani_hidden_account_content_guard')
  loop
    if v_policy.permissive is distinct from 'RESTRICTIVE'
       or v_policy.cmd is distinct from 'SELECT' then
      raise exception 'ASSERT: % on % must be a restrictive select policy',
        v_policy.policyname, v_policy.tablename;
    end if;
    if not ('authenticated' = any(v_policy.roles))
       or 'anon' = any(v_policy.roles) or 'public' = any(v_policy.roles) then
      raise exception 'ASSERT: % on % must target authenticated only',
        v_policy.policyname, v_policy.tablename;
    end if;
    if position('aani_account_hidden_by_admin' in v_policy.qual) = 0 then
      raise exception 'ASSERT: % on % must call the hidden helper',
        v_policy.policyname, v_policy.tablename;
    end if;
  end loop;

  if (
    select count(*)
    from pg_policies
    where schemaname = 'public'
      and policyname = 'aani_hidden_account_content_guard'
  ) <> 3 then
    raise exception 'ASSERT: the content guards must exist on posts, stories and comments';
  end if;

  -- مشغّل منع المراسلة موجود ولم يُمسّ مشغّل التعطيل.
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.messages'::regclass
      and tgname = 'aani_block_hidden_message_insert'
      and not tgisinternal
  ) then
    raise exception 'ASSERT: the hidden account messaging guard is missing';
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.messages'::regclass
      and tgname = 'aani_block_suspended_message_insert'
  ) then
    raise exception 'ASSERT: the suspension messaging guard must stay untouched';
  end if;

  -- aani_public_profile حافظ على الأعمدة الـ22 وأضاف شرط الإخفاء.
  if (
    select count(*)
    from pg_proc as proc
    cross join lateral generate_series(
      0, coalesce(array_length(proc.proargmodes::text[], 1), 0) - 1
    ) as index_value(index)
    where proc.oid = 'public.aani_public_profile(uuid)'::regprocedure
      and proc.proargmodes is not null
      and (proc.proargmodes::text[])[index_value.index + 1] in ('o', 't')
  ) <> 22 then
    raise exception 'ASSERT: aani_public_profile must keep its 22 columns';
  end if;
  if position(
    'aani_account_hidden_by_admin'
    in coalesce((
      select proc.prosrc from pg_proc as proc
      where proc.oid = 'public.aani_public_profile(uuid)'::regprocedure
    ), '')
  ) = 0 then
    raise exception 'ASSERT: aani_public_profile must exclude hidden accounts';
  end if;

  -- الاقتراحات تستبعد الحساب المخفي.
  if position(
    'aani_account_hidden_by_admin'
    in coalesce((
      select proc.prosrc from pg_proc as proc
      where proc.oid = 'public.aani_get_user_suggestions(integer,integer,text)'::regprocedure
    ), '')
  ) = 0 then
    raise exception 'ASSERT: user suggestions must exclude hidden accounts';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
