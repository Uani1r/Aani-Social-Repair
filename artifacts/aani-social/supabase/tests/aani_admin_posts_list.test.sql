\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- قائمة منشورات لوحة الإدارة (20271218000000) — PostgreSQL 17 فقط.
--
-- يُثبت أن قسم المحتوى يختار المنشورات الحقيقية بدل معرّف UUID يدوي:
--   1. العقد: aani_admin_list_posts(text, integer, integer) موجودة وحدها،
--      definer/STABLE/jsonb/بحث_path مثبّت، ولا جدول جديد يُنشأ، وقراءة
--      الجداول المباشرة ممنوعة، والصلاحيات كما يجب.
--   2. الصلاحية: admin.posts.recommend وحده يُمرّر — حساب عادي، صلاحية
--      بادئة (admin.posts)، وبلا صلاحية تُرفض 42501 ولا تُقرأ صفوف.
--   3. البحث: في نص المنشور واسم المستخدم والاسم الكامل، بلا نتيجة،
--      وبمسافة فقط التي تُعامل كبحث فارغ.
--   4. الترصيف: p_limit ضمن [1, 50]، p_offset ≥ 0، والمجموع لا يتأثر بهما.
--   5. الصف: صاحب المنشور ووسائطه ووجهته ورؤيته وتاريخه.
--   6. التوصية: الفعّالة وحدها (داخل المدة) تظهر بحالتها وأولويّتها
--      وسببها ومدّتها ومسؤولها، والمنتهية والمزالة تظهران null.
-- لا Supabase ولا شبكة ولا بيانات إنتاج.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) العقد والكائنات والصلاحيات
-- ---------------------------------------------------------------------
do $$
declare
  v_proc record;
begin
  if to_regprocedure('public.aani_admin_list_posts(text, integer, integer)') is null then
    raise exception 'ASSERT: aani_admin_list_posts(text, integer, integer) is missing';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = to_regprocedure('public.aani_admin_list_posts(text, integer, integer)');

  if v_proc.prosecdef is not true then
    raise exception 'ASSERT: aani_admin_list_posts must be SECURITY DEFINER';
  end if;
  if v_proc.provolatile <> 's' then
    raise exception 'ASSERT: aani_admin_list_posts must be STABLE';
  end if;
  if v_proc.prorettype <> 'jsonb'::regtype then
    raise exception 'ASSERT: aani_admin_list_posts must return jsonb';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: aani_admin_list_posts must pin search_path';
  end if;

  -- الترحيل دالة قراءة فقط: لا جدول ولا عمود جديد.
  if to_regclass('public.aani_admin_posts') is not null then
    raise exception 'ASSERT: the migration created a posts table';
  end if;
  if to_regclass('public.aani_admin_post_recommendations') is null then
    raise exception 'ASSERT: the existing recommendation table disappeared';
  end if;

  -- لا قراءة مباشرة للجداول: الاستدعاء عبر definer وحده.
  if has_table_privilege('authenticated', 'public.posts', 'SELECT')
     or has_table_privilege('authenticated', 'public.profiles', 'SELECT')
     or has_table_privilege('authenticated', 'public.aani_admin_post_recommendations', 'SELECT') then
    raise exception 'ASSERT: clients still read the tables directly';
  end if;

  if has_function_privilege('anon', 'public.aani_admin_list_posts(text, integer, integer)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the posts list';
  end if;
  -- PUBLIC لا يبقى على الدالة (grantee = 0 في aclitem).
  if exists (
    select 1
    from pg_proc as proc,
         lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = to_regprocedure('public.aani_admin_list_posts(text, integer, integer)')
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'
  ) then
    raise exception 'ASSERT: PUBLIC still holds EXECUTE on the posts list';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_list_posts(text, integer, integer)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the posts list';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) البيانات: ثلاثة حسابات، خمسة منشورات، وأربع توصيات
-- ---------------------------------------------------------------------
insert into auth.users (id) values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222'),
  ('33333333-3333-4333-8333-333333333333');

insert into public.profiles (id, username, full_name, avatar_url) values
  ('11111111-1111-4111-8111-111111111111', 'user_one', 'سارة العلي', 'https://cdn.example/one.jpg'),
  ('22222222-2222-4222-8222-222222222222', 'user_two', 'خالد المنصور', null),
  ('33333333-3333-4333-8333-333333333333', 'admin_three', 'مسؤول المتابعة', null);

-- المنشور الأول: وسائطه في media_urls وحده (media_url فارغ) لاختبار الدمج.
insert into public.posts
  (id, user_id, content, type, destination, visibility, media_url, media_urls, created_at)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-000000000001', '11111111-1111-4111-8111-111111111111',
   'صورة الغروب على الشاطئ', 'image', 'feed', 'public', null,
   array['https://cdn.example/sunset.jpg'], '2027-12-18 10:00:00+00'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-000000000002', '11111111-1111-4111-8111-111111111111',
   'منشور قديم عن القهوة', 'text', 'feed', 'public', null, null,
   '2027-12-17 10:00:00+00'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-000000000003', '22222222-2222-4222-8222-222222222222',
   'مقطع قصير عن الرحلة', 'reel', 'reels', 'public', 'https://cdn.example/trip.mp4', null,
   '2027-12-16 10:00:00+00'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-000000000004', '22222222-2222-4222-8222-222222222222',
   'نصّ عادي بلا وسائط', 'text', 'feed', 'followers', null, null,
   '2027-12-15 10:00:00+00'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-000000000005', '11111111-1111-4111-8111-111111111111',
   'تغطية المباراة أمس', 'image', 'feed', 'public', 'https://cdn.example/match.jpg', null,
   '2027-12-14 10:00:00+00');

-- توصية فعّالة على الأول، منتهية على الثاني، مزالة على الثالث، دائمة على الرابع.
insert into public.aani_admin_post_recommendations
  (post_id, admin_id, reason, priority, promoted_until, state)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-000000000001', '33333333-3333-4333-8333-333333333333',
   'محتوى مميز للشاطئ', 5, now() + interval '2 days', 'recommended'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-000000000002', '33333333-3333-4333-8333-333333333333',
   'ترويج منتهٍ', 1, now() - interval '1 day', 'recommended'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-000000000003', '33333333-3333-4333-8333-333333333333',
   'إزالة إدارية', 0, null, 'removed'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-000000000004', '33333333-3333-4333-8333-333333333333',
   'قهوة مختصة', 9, null, 'recommended');

-- ---------------------------------------------------------------------
-- 3) مصفوفة الصلاحية: admin.posts.recommend وحده يُمرّر
-- ---------------------------------------------------------------------
-- مثّل جلسة المسؤول المخوّل.
select set_config('aani.test_permission', 'admin.posts.recommend', false);

do $$
declare
  v_result jsonb;
  v_row jsonb;
begin
  v_result := public.aani_admin_list_posts();

  if (v_result->>'total')::integer <> 5 then
    raise exception 'ASSERT: expected 5 posts in total, got %', v_result->>'total';
  end if;
  if (v_result->>'limit')::integer <> 20 or (v_result->>'offset')::integer <> 0 then
    raise exception 'ASSERT: unexpected default paging: %', v_result;
  end if;
  if jsonb_typeof(v_result->'rows') <> 'array'
     or jsonb_array_length(v_result->'rows') <> 5 then
    raise exception 'ASSERT: expected 5 posts on the first page, got %', v_result->'rows';
  end if;

  -- الأحدث أولاً: الأول ثم الخامس.
  if v_result->'rows'->0->>'id' <> 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001'
     or v_result->'rows'->4->>'id' <> 'aaaaaaaa-aaaa-4aaa-8aaa-000000000005' then
    raise exception 'ASSERT: the posts are not ordered newest first: %', v_result->'rows';
  end if;

  -- الصف الكامل: صاحب المنشور ووسائطه ووجهته ورؤيته وتاريخه.
  select r into v_row
  from jsonb_array_elements(v_result->'rows') as r
  where r->>'id' = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001';

  if v_row is null then
    raise exception 'ASSERT: the newest post is missing from the page';
  end if;
  if v_row->>'user_id' <> '11111111-1111-4111-8111-111111111111'
     or v_row->>'author_username' is distinct from 'user_one'
     or v_row->>'author_full_name' is distinct from 'سارة العلي'
     or v_row->>'author_avatar_url' is distinct from 'https://cdn.example/one.jpg' then
    raise exception 'ASSERT: the author fields are wrong: %', v_row;
  end if;
  if v_row->>'content' <> 'صورة الغروب على الشاطئ'
     or v_row->>'post_type' <> 'image'
     or v_row->>'destination' <> 'feed'
     or v_row->>'visibility' <> 'public' then
    raise exception 'ASSERT: the post fields are wrong: %', v_row;
  end if;
  -- media_url فارغ في الجدول ويُملأ من media_urls.
  if v_row->>'media_url' is distinct from 'https://cdn.example/sunset.jpg' then
    raise exception 'ASSERT: the media url was not merged from the media list: %', v_row;
  end if;
  if v_row->>'created_at' is null then
    raise exception 'ASSERT: the post has no creation date';
  end if;
end
$$;

do $$
declare
  v_failed boolean;
begin
  -- حساب عادي بصلاحية أخرى: رفض.
  perform set_config('aani.test_permission', 'admin.posts.suspend', false);
  v_failed := false;
  begin
    perform public.aani_admin_list_posts();
  exception when others then
    v_failed := true;
    if sqlstate <> '42501' then
      raise exception 'ASSERT: expected 42501 for an ordinary user, got % (%)', sqlstate, sqlerrm;
    end if;
  end;
  if not v_failed then
    raise exception 'ASSERT: an ordinary user read the posts list';
  end if;

  -- صلاحية بادئة: لا تكفي.
  perform set_config('aani.test_permission', 'admin.posts', false);
  v_failed := false;
  begin
    perform public.aani_admin_list_posts();
  exception when others then
    v_failed := true;
    if sqlstate <> '42501' then
      raise exception 'ASSERT: expected 42501 for a prefix permission, got % (%)', sqlstate, sqlerrm;
    end if;
  end;
  if not v_failed then
    raise exception 'ASSERT: a prefix permission read the posts list';
  end if;

  -- بلا صلاحية (وبلا جلسة): رفض fail-closed.
  perform set_config('aani.test_permission', '', false);
  perform set_config('aani.test_uid', '', false);
  v_failed := false;
  begin
    perform public.aani_admin_list_posts('الغروب', 5, 0);
  exception when others then
    v_failed := true;
    if sqlstate <> '42501' then
      raise exception 'ASSERT: expected 42501 without a permission, got % (%)', sqlstate, sqlerrm;
    end if;
  end;
  if not v_failed then
    raise exception 'ASSERT: a session without a permission read the posts list';
  end if;

  -- الصلاحية وحدها تكفي: لا يعتمد على جلسة (auth.uid فارغ هنا).
  perform set_config('aani.test_permission', 'admin.posts.recommend', false);
  if (public.aani_admin_list_posts()->>'total')::integer <> 5 then
    raise exception 'ASSERT: an authorised session could not read the posts list';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) البحث: النص واسم المستخدم والاسم الكامل
-- ---------------------------------------------------------------------
do $$
declare
  v_result jsonb;
begin
  perform set_config('aani.test_permission', 'admin.posts.recommend', false);

  -- نص المنشور.
  v_result := public.aani_admin_list_posts('الغروب', 20, 0);
  if (v_result->>'total')::integer <> 1
     or jsonb_array_length(v_result->'rows') <> 1
     or v_result->'rows'->0->>'id' <> 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001' then
    raise exception 'ASSERT: the content search returned the wrong rows: %', v_result;
  end if;

  -- اسم مستخدم المؤلف (وبأحرف لاتينية كبيرة: البحث يُصغَّر خادمياً).
  v_result := public.aani_admin_list_posts('USER_TWO', 20, 0);
  if (v_result->>'total')::integer <> 2
     or jsonb_array_length(v_result->'rows') <> 2
     or v_result->'rows'->0->>'id' <> 'aaaaaaaa-aaaa-4aaa-8aaa-000000000003'
     or v_result->'rows'->1->>'id' <> 'aaaaaaaa-aaaa-4aaa-8aaa-000000000004' then
    raise exception 'ASSERT: the username search returned the wrong rows: %', v_result;
  end if;

  -- الاسم الكامل للمؤلف.
  v_result := public.aani_admin_list_posts('خالد', 20, 0);
  if (v_result->>'total')::integer <> 2 then
    raise exception 'ASSERT: the full name search matched % posts', v_result->>'total';
  end if;

  -- بلا نتيجة: قائمة فارغة صريحة لا null.
  v_result := public.aani_admin_list_posts('لا يوجد منشور بهذا النص', 20, 0);
  if (v_result->>'total')::integer <> 0 then
    raise exception 'ASSERT: an unmatched search reported % posts', v_result->>'total';
  end if;
  if jsonb_typeof(v_result->'rows') <> 'array'
     or jsonb_array_length(v_result->'rows') <> 0 then
    raise exception 'ASSERT: an unmatched search must return an empty array: %', v_result->'rows';
  end if;

  -- مسافة فقط: بحث فارغ يعيد الكل.
  v_result := public.aani_admin_list_posts('   ', 20, 0);
  if (v_result->>'total')::integer <> 5
     or jsonb_array_length(v_result->'rows') <> 5 then
    raise exception 'ASSERT: a blank search did not return every post: %', v_result;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) الترصيف: الحد ضمن [1, 50]، الإزاحة ≥ 0، والمجموع ثابت
-- ---------------------------------------------------------------------
do $$
declare
  v_result jsonb;
begin
  perform set_config('aani.test_permission', 'admin.posts.recommend', false);

  -- الشريحة الوسطى بترتيب ثابت.
  v_result := public.aani_admin_list_posts(null, 2, 2);
  if (v_result->>'limit')::integer <> 2 or (v_result->>'offset')::integer <> 2 then
    raise exception 'ASSERT: the paging echo is wrong: %', v_result;
  end if;
  if (v_result->>'total')::integer <> 5 then
    raise exception 'ASSERT: paging changed the total: %', v_result->>'total';
  end if;
  if jsonb_array_length(v_result->'rows') <> 2
     or v_result->'rows'->0->>'id' <> 'aaaaaaaa-aaaa-4aaa-8aaa-000000000003'
     or v_result->'rows'->1->>'id' <> 'aaaaaaaa-aaaa-4aaa-8aaa-000000000004' then
    raise exception 'ASSERT: the second page is wrong: %', v_result->'rows';
  end if;

  -- الحد الأقصى 50.
  v_result := public.aani_admin_list_posts(null, 999, 0);
  if (v_result->>'limit')::integer <> 50 then
    raise exception 'ASSERT: the page limit was not clamped to 50: %', v_result->>'limit';
  end if;
  if jsonb_array_length(v_result->'rows') <> 5 then
    raise exception 'ASSERT: the clamped page lost posts';
  end if;

  -- الحد الأدنى 1.
  v_result := public.aani_admin_list_posts(null, 0, 0);
  if (v_result->>'limit')::integer <> 1
     or jsonb_array_length(v_result->'rows') <> 1
     or v_result->'rows'->0->>'id' <> 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001' then
    raise exception 'ASSERT: the minimum page is wrong: %', v_result;
  end if;

  -- الإزاحة السالبة تُصفَّر.
  v_result := public.aani_admin_list_posts(null, 20, -10);
  if (v_result->>'offset')::integer <> 0
     or jsonb_array_length(v_result->'rows') <> 5 then
    raise exception 'ASSERT: a negative offset was not zeroed: %', v_result;
  end if;

  -- ما بعد النهاية: لا صفوف، والمجموع كما هو.
  v_result := public.aani_admin_list_posts(null, 20, 50);
  if jsonb_array_length(v_result->'rows') <> 0
     or (v_result->>'total')::integer <> 5 then
    raise exception 'ASSERT: the page past the end is wrong: %', v_result;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) التوصية: الفعّالة وحدها تظهر، والمنتهية والمزالة null
-- ---------------------------------------------------------------------
do $$
declare
  v_result jsonb;
  v_row jsonb;
  v_recommendation jsonb;
begin
  perform set_config('aani.test_permission', 'admin.posts.recommend', false);
  v_result := public.aani_admin_list_posts(null, 20, 0);

  -- الأول: توصية فعّالة كاملة.
  select r into v_row
  from jsonb_array_elements(v_result->'rows') as r
  where r->>'id' = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
  v_recommendation := v_row->'recommendation';
  if v_recommendation is null or jsonb_typeof(v_recommendation) = 'null' then
    raise exception 'ASSERT: the active recommendation is missing: %', v_row;
  end if;
  if v_recommendation->>'state' <> 'recommended'
     or (v_recommendation->>'priority')::integer <> 5
     or v_recommendation->>'reason' <> 'محتوى مميز للشاطئ'
     or v_recommendation->>'promoted_until' is null
     or v_recommendation->>'admin_username' is distinct from 'admin_three'
     or v_recommendation->>'admin_full_name' is distinct from 'مسؤول المتابعة' then
    raise exception 'ASSERT: the active recommendation fields are wrong: %', v_recommendation;
  end if;

  -- الثاني: انتهت مدّته ⇒ بلا توصية.
  select r into v_row
  from jsonb_array_elements(v_result->'rows') as r
  where r->>'id' = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002';
  if jsonb_typeof(v_row->'recommendation') <> 'null' then
    raise exception 'ASSERT: an expired recommendation is still shown: %', v_row->'recommendation';
  end if;

  -- الثالث: حالته removed ⇒ بلا توصية.
  select r into v_row
  from jsonb_array_elements(v_result->'rows') as r
  where r->>'id' = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000003';
  if jsonb_typeof(v_row->'recommendation') <> 'null' then
    raise exception 'ASSERT: a removed recommendation is still shown: %', v_row->'recommendation';
  end if;

  -- الرابع: استثناء دائم (بلا مدّة) يظهر بلا تاريخ انتهاء.
  select r into v_row
  from jsonb_array_elements(v_result->'rows') as r
  where r->>'id' = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000004';
  v_recommendation := v_row->'recommendation';
  if v_recommendation is null
     or jsonb_typeof(v_recommendation) = 'null'
     or v_recommendation->>'state' <> 'recommended'
     or jsonb_typeof(v_recommendation->'promoted_until') <> 'null' then
    raise exception 'ASSERT: the permanent recommendation is wrong: %', v_recommendation;
  end if;

  -- الصفوف محفوظة: التصفية في القراءة وحدها، ولا حذف.
  if (select count(*) from public.aani_admin_post_recommendations) <> 4 then
    raise exception 'ASSERT: the listing removed recommendation rows';
  end if;
end
$$;

\echo 'admin posts list: all assertions passed'
