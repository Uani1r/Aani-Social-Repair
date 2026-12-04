-- بلاغات المرحلة الثانية (20271225000000) — PostgreSQL 17 فقط.
--
-- يُشغَّل بعد: harness/aani_admin_reports_stage2_schema.sql ثم 20271201000000
-- ثم 20271201000001 ثم 20261129155915 ثم 20271225000000 (مرتين).
--
-- يثبت:
--   1) العقد: محدِّد الأمان/التقلّب/بحث_path، والصلاحيات (authenticated وحدها).
--   2) القائمة الموحّدة للمصادر الثلاثة بمصادرها وأنواعها ومعرّفاتها الأصلية.
--   3) هوية الهدف: من reported_user_id أو صاحب المحتوى، وبلا تخمين عند الغياب
--      أو التعارض أو الحذف، والبلاغ القديم بلا reported_user_id. وبلاغ المنشور
--      الذي يخالف فيه المسجّل صاحب المنشور يُعلن mismatch وغير متاح، ويُرفض
--      تعطيل الحساب عليه بلا نداء لمسار التعطيل المعتمد؛ والذي يغيب منشوره ولا
--      تُثبت ملكيته يُعلن unverified وغير متاح ويُرفض تعطيله كذلك.
--   4) التفاصيل: المُبلِّغ والهدف (اسم/اسم مستخدم/صورة/رابط)، والنوع والسبب
--      والتفاصيل والوقت والحالة وسجل القرارات.
--   5) المعاينة بحسب النوع: منشور/ريل/قصة/حساب، مع عدم فتح محتوى خاص/مخفي.
--   6) القرارات الثلاثة: حذف المحتوى الهدف وحده، تعطيل الحساب الهدف وحده
--      عبر المسار المعتمد، ورفض بلا أثر؛ والسبب إلزامي خادمياً.
--   7) منع القرار المكرّر والمتزامن، وتدقيق كل قرار (نجاحاً وفشلاً).
--   8) الحسابات النشطة لا تتأثر. لا Supabase ولا شبكة.

\set ON_ERROR_STOP on
\pset pager off

\set adm 'a0000000-0000-0000-0000-000000000002'
\set usr 'a0000000-0000-0000-0000-000000000004'
\set fin 'a0000000-0000-0000-0000-000000000001'

-- ---------------------------------------------------------------------
-- 1) العقد والصلاحيات
-- ---------------------------------------------------------------------
do $$
declare
  v_proc record;
  v_fn text;
begin
  foreach v_fn in array array[
    'public.aani_admin_list_reports(text, integer, integer, text)',
    'public.aani_admin_report_details(text, uuid)',
    'public.aani_admin_decide_report(text, uuid, text, text, integer)',
    'public.aani_admin_resolve_report(text, uuid, text, text)'
  ] loop
    if not has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception 'ASSERT: authenticated must execute %', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'execute') then
      raise exception 'ASSERT: anon must never execute %', v_fn;
    end if;
  end loop;

  foreach v_fn in array array[
    'public._aani_admin_report_rows()',
    'public._aani_admin_report_owner(text, uuid)'
  ] loop
    if has_function_privilege('authenticated', v_fn, 'execute')
       or has_function_privilege('anon', v_fn, 'execute') then
      raise exception 'ASSERT: the internal helper % must stay internal', v_fn;
    end if;
  end loop;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = to_regprocedure('public.aani_admin_report_details(text, uuid)');
  if v_proc.prosecdef is not true or v_proc.provolatile <> 'v' then
    raise exception 'ASSERT: the details RPC must be definer and volatile';
  end if;
  if v_proc.prorettype <> 'jsonb'::regtype then
    raise exception 'ASSERT: the details RPC must return jsonb';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: the details RPC must pin search_path';
  end if;

  select proc.provolatile into v_proc
  from pg_proc as proc
  where proc.oid = to_regprocedure('public.aani_admin_list_reports(text, integer, integer, text)');
  if v_proc.provolatile is distinct from 's'::"char" then
    raise exception 'ASSERT: the unified list must stay STABLE';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) البيانات: مصدران للمنشورات (عام/ريل) وقصص وحساب، وهدف ثانٍ
-- ---------------------------------------------------------------------
truncate table
  public.reports,
  public.story_reports,
  public.user_reports,
  public.aani_admin_message_review_log,
  public.aani_admin_message_review_grants,
  public.aani_admin_post_recommendations,
  public.aani_admin_appeal_messages,
  public.aani_admin_appeals,
  public.aani_admin_suspension_history,
  public.aani_admin_suspensions,
  public.aani_admin_audit_log;

insert into auth.users (id) values
  ('81000000-0000-4000-8000-000000000001'),
  ('81000000-0000-4000-8000-000000000002'),
  ('81000000-0000-4000-8000-000000000003'),
  ('81000000-0000-4000-8000-000000000004');

insert into public.profiles (id, username, full_name, avatar_url) values
  ('81000000-0000-4000-8000-000000000001', 'reporter_one', 'المُبلِّغ الأول', 'https://cdn.test/r1.png'),
  ('81000000-0000-4000-8000-000000000002', 'target_one', 'الحساب الهدف', 'https://cdn.test/t1.png'),
  ('81000000-0000-4000-8000-000000000003', 'other_target', 'حساب آخر', null),
  ('81000000-0000-4000-8000-000000000004', 'reporter_two', 'المُبلِّغ الثاني', null);

insert into public.posts (id, user_id, content, type, destination, visibility, media_url, media_urls) values
  ('91000000-0000-4000-8000-000000000001',
   '81000000-0000-4000-8000-000000000002', 'منشور هدف أول', 'text', 'feed', 'public', null, null),
  ('91000000-0000-4000-8000-000000000002',
   '81000000-0000-4000-8000-000000000002', 'ريل هدف', 'reel', 'reels', 'public',
   'https://cdn.test/reel.mp4', array['https://cdn.test/reel.mp4']),
  ('91000000-0000-4000-8000-000000000003',
   '81000000-0000-4000-8000-000000000001', 'منشور خاص', 'photo', 'feed', 'private',
   'https://cdn.test/private.png', array['https://cdn.test/private.png']),
  ('91000000-0000-4000-8000-000000000004',
   '81000000-0000-4000-8000-000000000002', 'منشور غير مُبلَّغ عنه', 'text', 'feed', 'public', null, null);

insert into public.stories (id, user_id, caption, media_url, media_type, is_close_friends) values
  ('92000000-0000-4000-8000-000000000001',
   '81000000-0000-4000-8000-000000000002', 'قصة مرئية', 'https://cdn.test/story1.png', 'image', false),
  ('92000000-0000-4000-8000-000000000002',
   '81000000-0000-4000-8000-000000000002', 'قصة مقرّبين', 'https://cdn.test/story2.png', 'image', true),
  ('92000000-0000-4000-8000-000000000003',
   '81000000-0000-4000-8000-000000000003', 'قصة حساب آخر', 'https://cdn.test/story3.png', 'image', false);

insert into public.reports (id, post_id, reporter_id, reported_user_id, reason, details, status) values
  ('a1000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001',
   '81000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000002',
   'منشور مخالف', 'تفاصيل المنشور المخالف', 'pending'),
  ('a1000000-0000-4000-8000-000000000002', '91000000-0000-4000-8000-000000000002',
   '81000000-0000-4000-8000-000000000004', null,
   'ريل مخالف', 'بلاغ قديم بلا هدف مسجّل', 'pending'),
  ('a1000000-0000-4000-8000-000000000003', '91000000-0000-4000-8000-000000000003',
   '81000000-0000-4000-8000-000000000004', '81000000-0000-4000-8000-000000000003',
   'بلاغ بهدف خاطئ', '', 'pending'),
  ('a1000000-0000-4000-8000-000000000004', null,
   '81000000-0000-4000-8000-000000000001', null,
   'بلاغ بلا محتوى', '', 'pending');

insert into public.story_reports (id, story_id, reporter_id, reported_user_id, reason, details, status) values
  ('b1000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001',
   '81000000-0000-4000-8000-000000000004', '81000000-0000-4000-8000-000000000002',
   'قصة مخالفة', 'تفاصيل القصة', 'pending'),
  ('b1000000-0000-4000-8000-000000000002', '92000000-0000-4000-8000-000000000002',
   '81000000-0000-4000-8000-000000000004', '81000000-0000-4000-8000-000000000002',
   'قصة مقرّبين مخالفة', '', 'pending'),
  ('b1000000-0000-4000-8000-000000000003', '92000000-0000-4000-8000-000000000003',
   '81000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000002',
   'قصة بهدف مخالف', '', 'pending');

insert into public.user_reports (id, reporter_id, reported_user_id, category, details, status) values
  ('c1000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000004',
   '81000000-0000-4000-8000-000000000002', 'harassment', 'إساءة في المحادثة', 'pending'),
  ('c1000000-0000-4000-8000-000000000002', '81000000-0000-4000-8000-000000000001',
   '81000000-0000-4000-8000-000000000003', 'spam', 'بلاغ حساب محسوم', 'resolved');

-- ---------------------------------------------------------------------
-- 3) جلسة إدارية + القائمة الموحّدة: المصادر والأنواع والمعرّفات
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', :'adm', false);

do $$
declare
  v jsonb;
  v_row jsonb;
  v_kinds jsonb := '{}'::jsonb;
  v_sources jsonb := '{}'::jsonb;
begin
  v := public.aani_admin_list_reports('pending', 50, 0, null);
  if (v ->> 'total')::int <> 8 then
    raise exception 'ASSERT: eight pending reports across three sources expected, got %', v ->> 'total';
  end if;
  if jsonb_array_length(v -> 'rows') <> 8 then
    raise exception 'ASSERT: the page must carry every row';
  end if;

  for v_row in select value from jsonb_array_elements(v -> 'rows') loop
    if v_row ->> 'source' not in ('reports', 'story_reports', 'user_reports') then
      raise exception 'ASSERT: unexpected report source %', v_row ->> 'source';
    end if;
    if v_row ->> 'kind' not in ('post', 'reel', 'story', 'account') then
      raise exception 'ASSERT: unexpected report kind %', v_row ->> 'kind';
    end if;
    if coalesce(v_row ->> 'reporter_username', '') = '' then
      raise exception 'ASSERT: every row must show its reporter';
    end if;
    if v_row ->> 'created_at' is null then
      raise exception 'ASSERT: every row must show its timestamp';
    end if;
    -- المعرّف الأصلي يخصّ مصدره وحده: لا يُخلط بين الجداول.
    if v_row ->> 'source' = 'reports'
       and not exists (select 1 from public.reports r where r.id = (v_row ->> 'id')::uuid) then
      raise exception 'ASSERT: a post report id must come from public.reports';
    end if;
    if v_row ->> 'source' = 'story_reports'
       and (exists (select 1 from public.reports r where r.id = (v_row ->> 'id')::uuid)
            or not exists (select 1 from public.story_reports s where s.id = (v_row ->> 'id')::uuid)) then
      raise exception 'ASSERT: a story report id must come from public.story_reports only';
    end if;
    if v_row ->> 'source' = 'user_reports'
       and (exists (select 1 from public.story_reports s where s.id = (v_row ->> 'id')::uuid)
            or not exists (select 1 from public.user_reports u where u.id = (v_row ->> 'id')::uuid)) then
      raise exception 'ASSERT: an account report id must come from public.user_reports only';
    end if;

    v_sources := jsonb_set(v_sources, array[v_row ->> 'source'], to_jsonb(coalesce((v_sources ->> (v_row ->> 'source'))::int, 0) + 1));
    v_kinds := jsonb_set(v_kinds, array[v_row ->> 'kind'], to_jsonb(coalesce((v_kinds ->> (v_row ->> 'kind'))::int, 0) + 1));
  end loop;

  if (v_sources ->> 'reports')::int <> 4
     or (v_sources ->> 'story_reports')::int <> 3
     or (v_sources ->> 'user_reports')::int <> 1 then
    raise exception 'ASSERT: the three sources must be unified in one list, got %', v_sources;
  end if;
  if (v_kinds ->> 'post')::int <> 3 or (v_kinds ->> 'reel')::int <> 1
     or (v_kinds ->> 'story')::int <> 3 or (v_kinds ->> 'account')::int <> 1 then
    raise exception 'ASSERT: the kinds must match their source rows, got %', v_kinds;
  end if;

  -- بحث خادمي بأسماء المُبلِّغين، والبلاغ القديم بلا محتوى.
  v := public.aani_admin_list_reports('pending', 50, 0, 'reporter_two');
  if (v ->> 'total')::int <> 5 then
    raise exception 'ASSERT: search by the reporter name expected 5, got %', v ->> 'total';
  end if;
  v := public.aani_admin_list_reports('pending', 50, 0, 'بلاغ بلا محتوى');
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: search by the reason expected 1, got %', v ->> 'total';
  end if;
  v := public.aani_admin_list_reports('pending', 50, 0, 'target_one');
  if (v ->> 'total')::int <> 5 then
    raise exception 'ASSERT: search by the target name expected 5, got %', v ->> 'total';
  end if;

  -- تبويب المحسومة يقرأ المصادر الثلاثة كذلك.
  v := public.aani_admin_list_reports('resolved', 50, 0, null);
  if (v ->> 'total')::int <> 1 or (v -> 'rows' -> 0 ->> 'source') is distinct from 'user_reports' then
    raise exception 'ASSERT: the resolved account report must be listed, got %', v ->> 'total';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) هوية الهدف: مسجّل، أو صاحب المحتوى، أو غير متاح بلا تخمين
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_row jsonb;
begin
  v := public.aani_admin_list_reports('pending', 50, 0, null);

  select value into v_row from jsonb_array_elements(v -> 'rows')
   where value ->> 'id' = 'a1000000-0000-4000-8000-000000000001';
  if (v_row ->> 'target_user_id') is distinct from '81000000-0000-4000-8000-000000000002'
     or (v_row ->> 'target_source') is distinct from 'reported' then
    raise exception 'ASSERT: the recorded target must be used as-is';
  end if;

  select value into v_row from jsonb_array_elements(v -> 'rows')
   where value ->> 'id' = 'a1000000-0000-4000-8000-000000000002';
  if (v_row ->> 'target_user_id') is distinct from '81000000-0000-4000-8000-000000000002'
     or (v_row ->> 'target_source') is distinct from 'content_owner' then
    raise exception 'ASSERT: a legacy post report must infer the content owner';
  end if;
  if (v_row ->> 'kind') is distinct from 'reel' then
    raise exception 'ASSERT: a reels post report must be typed as a reel';
  end if;

  select value into v_row from jsonb_array_elements(v -> 'rows')
   where value ->> 'id' = 'a1000000-0000-4000-8000-000000000004';
  if (v_row ->> 'target_source') is distinct from 'missing'
     or (v_row ->> 'target_available')::boolean
     or (v_row ->> 'target_user_id') is not null then
    raise exception 'ASSERT: a report without any trustworthy relation must show no target';
  end if;

  select value into v_row from jsonb_array_elements(v -> 'rows')
   where value ->> 'id' = 'b1000000-0000-4000-8000-000000000003';
  if (v_row ->> 'target_source') is distinct from 'mismatch'
     or (v_row ->> 'target_available')::boolean
     or (v_row ->> 'target_user_id') is not null then
    raise exception 'ASSERT: a story report whose target differs from the owner must not guess one';
  end if;

  if public._aani_admin_report_owner('story_reports', 'b1000000-0000-4000-8000-000000000003') is not null then
    raise exception 'ASSERT: the owner helper must never guess a mismatched target';
  end if;
  if public._aani_admin_report_owner('reports', 'a1000000-0000-4000-8000-000000000002')
     is distinct from '81000000-0000-4000-8000-000000000002' then
    raise exception 'ASSERT: the owner helper must infer the legacy content owner';
  end if;

  -- بلاغ منشور/ريل مسجّل فيه هدف يخالف صاحب المنشور: لا هدف، ولا حساب معروض.
  select value into v_row from jsonb_array_elements(v -> 'rows')
   where value ->> 'id' = 'a1000000-0000-4000-8000-000000000003';
  if (v_row ->> 'target_source') is distinct from 'mismatch'
     or (v_row ->> 'target_available')::boolean
     or (v_row ->> 'target_user_id') is not null
     or (v_row ->> 'target_username') is not null then
    raise exception 'ASSERT: a post report whose target differs from the post owner must show no account';
  end if;
  if public._aani_admin_report_owner('reports', 'a1000000-0000-4000-8000-000000000003') is not null then
    raise exception 'ASSERT: the owner helper must return nothing for a mismatched post report';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4ب) تعارض هوية الهدف: هدف غير متاح، وتعطيل الحساب مرفوض بلا أثر
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_status text;
begin
  v := public.aani_admin_report_details('post', 'a1000000-0000-4000-8000-000000000003');
  if (v -> 'target' ->> 'available')::boolean
     or (v -> 'target' ->> 'id') is not null
     or (v -> 'target' ->> 'href') is not null
     or (v -> 'target' ->> 'source') is distinct from 'mismatch' then
    raise exception 'ASSERT: the details must not show an untrusted target account';
  end if;

  v := public.aani_admin_decide_report(
    'post', 'a1000000-0000-4000-8000-000000000003', 'suspend_account', 'تعطيل بهدف متعارض');
  if (v ->> 'ok')::boolean or (v ->> 'code') is distinct from 'target_mismatch' then
    raise exception 'ASSERT: suspending through a mismatched target must be refused';
  end if;

  -- لا تعطيل لأي حساب (المسجّل ولا صاحب المنشور)، ولا نداء لمسار التعطيل المعتمد.
  if exists (
    select 1 from public.aani_admin_suspensions
    where state = 'active'
      and user_id in ('81000000-0000-4000-8000-000000000001',
                      '81000000-0000-4000-8000-000000000003',
                      '81000000-0000-4000-8000-000000000004')
  ) then
    raise exception 'ASSERT: neither the reporter nor the recorded target nor the post owner may be suspended';
  end if;
  if exists (select 1 from public.aani_admin_audit_log a where a.action = 'suspend_user') then
    raise exception 'ASSERT: the approved suspension path must not be called at all';
  end if;

  select status into v_status from public.reports
   where id = 'a1000000-0000-4000-8000-000000000003';
  if v_status is distinct from 'pending' then
    raise exception 'ASSERT: a refused suspend must not decide the report';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log a
    where a.action = 'decide_report' and a.result = 'error'
      and a.target_id = 'a1000000-0000-4000-8000-000000000003'
      and a.ref_id = 'suspend_account'
  ) then
    raise exception 'ASSERT: the refused suspend must be audited';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) التفاصيل: الأطراف والروابط والمعاينة وسجل القرارات
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_report_details('post', 'a1000000-0000-4000-8000-000000000001');
  if (v ->> 'source') is distinct from 'reports' then
    raise exception 'ASSERT: the details must keep the source';
  end if;
  if (v -> 'report' ->> 'reason') is distinct from 'منشور مخالف'
     or (v -> 'report' ->> 'details') is distinct from 'تفاصيل المنشور المخالف' then
    raise exception 'ASSERT: the report kind, reason and details must be shown';
  end if;
  if (v -> 'reporter' ->> 'username') is distinct from 'reporter_one'
     or (v -> 'reporter' ->> 'full_name') is distinct from 'المُبلِّغ الأول'
     or (v -> 'reporter' ->> 'avatar_url') is distinct from 'https://cdn.test/r1.png' then
    raise exception 'ASSERT: the reporter name, handle and avatar must be shown';
  end if;
  if (v -> 'target' ->> 'username') is distinct from 'target_one'
     or (v -> 'target' ->> 'full_name') is distinct from 'الحساب الهدف'
     or (v -> 'target' ->> 'avatar_url') is distinct from 'https://cdn.test/t1.png' then
    raise exception 'ASSERT: the target name, handle and avatar must be shown';
  end if;
  if (v -> 'reporter' ->> 'href') is distinct from '/profile/81000000-0000-4000-8000-000000000001'
     or (v -> 'target' ->> 'href') is distinct from '/profile/81000000-0000-4000-8000-000000000002' then
    raise exception 'ASSERT: both parties must link to their profiles';
  end if;
  if (v -> 'content' -> 'preview' ->> 'available')::boolean is not true
     or (v -> 'content' -> 'preview' ->> 'content') is distinct from 'منشور هدف أول' then
    raise exception 'ASSERT: a public post preview must be shown';
  end if;
  if not ((v -> 'allowed_actions') @> '["delete_content", "suspend_account", "reject"]'::jsonb) then
    raise exception 'ASSERT: a content report allows the three decisions';
  end if;

  -- ريل: الفيديو ومعلومات المنشور.
  v := public.aani_admin_report_details('reports', 'a1000000-0000-4000-8000-000000000002');
  if (v -> 'content' -> 'preview' ->> 'type') is distinct from 'reel'
     or (v -> 'content' -> 'preview' ->> 'media_url') is distinct from 'https://cdn.test/reel.mp4' then
    raise exception 'ASSERT: a reel preview must carry the video and its post info';
  end if;

  -- منشور خاص: لا يُفتح لمجرّد وجود البلاغ.
  v := public.aani_admin_report_details('post', 'a1000000-0000-4000-8000-000000000003');
  if (v -> 'content' -> 'preview' ->> 'available')::boolean then
    raise exception 'ASSERT: a private post must not be previewed for an admin';
  end if;
  if (v -> 'content' ->> 'excerpt') is not null then
    raise exception 'ASSERT: a private post excerpt must never be exposed in a report';
  end if;

  -- قصة مرئية، وقصة مقرّبين لا تُفتح.
  v := public.aani_admin_report_details('story', 'b1000000-0000-4000-8000-000000000001');
  if (v -> 'content' -> 'preview' ->> 'available')::boolean is not true
     or (v -> 'content' -> 'preview' ->> 'media_url') is distinct from 'https://cdn.test/story1.png'
     or (v -> 'content' -> 'preview' ->> 'caption') is distinct from 'قصة مرئية' then
    raise exception 'ASSERT: a story preview must carry the story and its attachments';
  end if;

  v := public.aani_admin_report_details('story_reports', 'b1000000-0000-4000-8000-000000000002');
  if (v -> 'content' -> 'preview' ->> 'available')::boolean then
    raise exception 'ASSERT: a close-friends story must stay closed to a report reader';
  end if;

  -- حساب: معاينة الملف الشخصي بلا بريد ولا هاتف.
  v := public.aani_admin_report_details('user_reports', 'c1000000-0000-4000-8000-000000000001');
  if (v -> 'content' -> 'preview' ->> 'type') is distinct from 'account'
     or (v -> 'content' -> 'preview' ->> 'username') is distinct from 'target_one' then
    raise exception 'ASSERT: an account report must carry its profile preview';
  end if;
  if v::text like '%email%' or v::text like '%phone%' then
    raise exception 'ASSERT: a profile preview must never expose contact data';
  end if;
  if not ((v -> 'allowed_actions') @> '["suspend_account", "reject"]'::jsonb)
     or ((v -> 'allowed_actions') @> '["delete_content"]'::jsonb) then
    raise exception 'ASSERT: an account report has nothing to delete';
  end if;

  -- كل عرض للتفاصيل يُسجَّل في التدقيق.
  if not exists (
    select 1 from public.aani_admin_audit_log a
    where a.action = 'view_report_details' and a.result = 'ok'
      and a.actor_user_id = current_setting('request.jwt.claim.sub')::uuid
      and a.target_id = 'c1000000-0000-4000-8000-000000000001'
      and a.target_type = 'account_report'
  ) then
    raise exception 'ASSERT: every report reading must be audited';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) مستخدم عادي وحساب مالي: الرفض الخادمي (لا اعتماد على الواجهة)
-- ---------------------------------------------------------------------
do $$
declare
  v_actor text;
  v_call text;
  v_calls text[] := array[
    'select public.aani_admin_list_reports(''pending'', 20, 0, null)',
    'select public.aani_admin_report_details(''post'', ''a1000000-0000-4000-8000-000000000001'')',
    'select public.aani_admin_decide_report(''post'', ''a1000000-0000-4000-8000-000000000001'', ''reject'', ''سبب'')'
  ];
  v_subs text[] := array[
    'a0000000-0000-0000-0000-000000000004',
    'a0000000-0000-0000-0000-000000000001'
  ];
begin
  foreach v_actor in array v_subs loop
    perform set_config('request.jwt.claim.sub', v_actor, false);
    foreach v_call in array v_calls loop
      begin
        execute v_call;
        raise exception 'ASSERT: % succeeded without admin.reports.review', v_call;
      exception
        when insufficient_privilege then null;
      end;
    end loop;
  end loop;

  perform set_config('request.jwt.claim.sub', '', false);
  begin
    perform public.aani_admin_list_reports('pending', 20, 0, null);
    raise exception 'ASSERT: the list must fail without a session';
  exception
    when insufficient_privilege then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub', :'adm', false);

-- ---------------------------------------------------------------------
-- 7) قرار مقبول + حذف المحتوى الهدف وحده، والسبب إلزامي
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_posts bigint;
begin
  begin
    perform public.aani_admin_decide_report(
      'post', 'a1000000-0000-4000-8000-000000000001', 'delete_content', '   ');
    raise exception 'ASSERT: a decision without a reason must be refused';
  exception
    when sqlstate '22023' then null;
  end;

  -- بلاغ حساب: لا محتوى ليُحذف.
  v := public.aani_admin_decide_report(
    'user_reports', 'c1000000-0000-4000-8000-000000000001', 'delete_content', 'حذف محتوى حساب');
  if (v ->> 'ok')::boolean or (v ->> 'code') is distinct from 'no_content' then
    raise exception 'ASSERT: an account report has no content to delete';
  end if;

  select count(*) into v_posts from public.posts;

  v := public.aani_admin_decide_report(
    'post', 'a1000000-0000-4000-8000-000000000001', 'delete_content', 'محتوى مخالف مؤكّد');
  if (v ->> 'ok')::boolean is not true
     or (v ->> 'action') is distinct from 'delete_content'
     or (v ->> 'content_id') is distinct from '91000000-0000-4000-8000-000000000001' then
    raise exception 'ASSERT: accepting with a deletion must report the deleted content';
  end if;

  if exists (select 1 from public.posts where id = '91000000-0000-4000-8000-000000000001') then
    raise exception 'ASSERT: the targeted post must be deleted';
  end if;
  if (select count(*) from public.posts) <> v_posts - 1 then
    raise exception 'ASSERT: only the targeted post may be deleted';
  end if;
  if not exists (select 1 from public.posts where id = '91000000-0000-4000-8000-000000000004')
     or not exists (select 1 from public.posts where id = '91000000-0000-4000-8000-000000000002')
     or not exists (select 1 from public.posts where id = '91000000-0000-4000-8000-000000000003') then
    raise exception 'ASSERT: non-targeted content must never be deleted';
  end if;
  if exists (select 1 from public.reports where id = 'a1000000-0000-4000-8000-000000000001') then
    raise exception 'ASSERT: the report row must leave with its deleted content';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 8) هدف خاطئ: لا حذف، والرفض مُسجَّل بلا تغيير
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_status text;
begin
  v := public.aani_admin_decide_report(
    'post', 'a1000000-0000-4000-8000-000000000003', 'delete_content', 'هدف مخالف');
  if (v ->> 'ok')::boolean or (v ->> 'code') is distinct from 'target_mismatch' then
    raise exception 'ASSERT: a mismatched target must never be deleted';
  end if;

  select status into v_status from public.reports
   where id = 'a1000000-0000-4000-8000-000000000003';
  if v_status is distinct from 'pending' then
    raise exception 'ASSERT: a refused decision must not change the report';
  end if;
  if not exists (select 1 from public.posts where id = '91000000-0000-4000-8000-000000000003') then
    raise exception 'ASSERT: the mismatched post must survive';
  end if;

  if not exists (
    select 1 from public.aani_admin_audit_log a
    where a.action = 'decide_report' and a.result = 'error'
      and a.target_id = 'a1000000-0000-4000-8000-000000000003'
      and a.ref_id = 'delete_content'
      and a.reason = 'هدف مخالف'
  ) then
    raise exception 'ASSERT: a refused decision must be audited as a failure';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 9) الرفض بلا أثر + تعطيل الحساب الهدف وحده + قرار مكرّر
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_before jsonb;
  v_after jsonb;
  v_end timestamptz;
begin
  select jsonb_build_object(
    'profiles', (select count(*) from public.profiles),
    'posts', (select count(*) from public.posts),
    'stories', (select count(*) from public.stories),
    'suspensions', (select count(*) from public.aani_admin_suspensions)
  ) into v_before;

  v := public.aani_admin_decide_report(
    'story_reports', 'b1000000-0000-4000-8000-000000000002', 'reject', 'ليست مخالفة');
  if (v ->> 'ok')::boolean is not true or (v ->> 'decision') is distinct from 'rejected' then
    raise exception 'ASSERT: rejecting the report must succeed';
  end if;

  select jsonb_build_object(
    'profiles', (select count(*) from public.profiles),
    'posts', (select count(*) from public.posts),
    'stories', (select count(*) from public.stories),
    'suspensions', (select count(*) from public.aani_admin_suspensions)
  ) into v_after;
  if v_after is distinct from v_before then
    raise exception 'ASSERT: a rejection must change nothing: % vs %', v_before, v_after;
  end if;
  if not exists (select 1 from public.stories where id = '92000000-0000-4000-8000-000000000002') then
    raise exception 'ASSERT: a rejection must keep the story';
  end if;

  -- تعطيل الحساب الهدف عبر المسار المعتمد، بمدة 24 ساعة.
  v := public.aani_admin_decide_report(
    'user_reports', 'c1000000-0000-4000-8000-000000000001', 'suspend_account',
    'إساءة في المحادثة', 24);
  if (v ->> 'ok')::boolean is not true
     or (v ->> 'suspended')::boolean is not true
     or (v ->> 'target_user_id') is distinct from '81000000-0000-4000-8000-000000000002' then
    raise exception 'ASSERT: suspending the target account must succeed, got %', v;
  end if;

  select end_at into v_end from public.aani_admin_suspensions
   where user_id = '81000000-0000-4000-8000-000000000002' and state = 'active';
  if v_end is null or v_end <= now() or v_end > now() + interval '25 hours' then
    raise exception 'ASSERT: the duration must set a future end on the suspension';
  end if;

  if (select status from public.user_reports where id = 'c1000000-0000-4000-8000-000000000001')
     is distinct from 'resolved' then
    raise exception 'ASSERT: the accepted account report must be marked resolved';
  end if;
  if exists (
    select 1 from public.aani_admin_suspensions
    where state = 'active' and user_id <> '81000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: only the targeted account may be suspended';
  end if;
  if not exists (select 1 from public.posts where id = '91000000-0000-4000-8000-000000000004')
     or not exists (select 1 from public.posts where id = '91000000-0000-4000-8000-000000000002') then
    raise exception 'ASSERT: suspending an account must not delete its content';
  end if;

  -- قرار مكرّر: البلاغ المحسوم لا يُحسم ثانياً.
  v := public.aani_admin_decide_report(
    'user_reports', 'c1000000-0000-4000-8000-000000000001', 'reject', 'قرار ثانٍ');
  if (v ->> 'ok')::boolean or (v ->> 'code') is distinct from 'already_decided' then
    raise exception 'ASSERT: a decided report must not be decided twice';
  end if;

  v := public.aani_admin_decide_report(
    'post', 'a1000000-0000-4000-8000-000000000001', 'reject', 'قرار على بلاغ محذوف');
  if (v ->> 'ok')::boolean or (v ->> 'code') is distinct from 'not_found' then
    raise exception 'ASSERT: a report deleted with its content must not be decided';
  end if;

  -- حسابات نشطة: لا تعطيل ولا حذف بسبب بلاغ آخر.
  if exists (
    select 1 from public.aani_admin_suspensions
    where state = 'active'
      and user_id in ('81000000-0000-4000-8000-000000000001',
                      '81000000-0000-4000-8000-000000000003',
                      '81000000-0000-4000-8000-000000000004')
  ) then
    raise exception 'ASSERT: no unrelated account may be suspended';
  end if;
  if (select count(*) from public.profiles) <> 9 then
    raise exception 'ASSERT: the accounts must stay intact';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 10) حساب محمي: التعطيل مرفوض ولا تغيير
-- ---------------------------------------------------------------------
insert into public.user_reports (id, reporter_id, reported_user_id, category, details, status) values
  ('c1000000-0000-4000-8000-000000000003', '81000000-0000-4000-8000-000000000004',
   'a0000000-0000-0000-0000-000000000001', 'harassment', 'بلاغ على حساب محمي', 'pending');

do $$
declare
  v jsonb;
begin
  v := public.aani_admin_decide_report(
    'user_reports', 'c1000000-0000-4000-8000-000000000003', 'suspend_account', 'محاولة تعطيل محمي');
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: a protected account must never be suspended from a report';
  end if;
  if (select status from public.user_reports where id = 'c1000000-0000-4000-8000-000000000003')
     is distinct from 'pending' then
    raise exception 'ASSERT: a refused suspension must not decide the report';
  end if;
  if exists (
    select 1 from public.aani_admin_suspensions
    where state = 'active' and user_id = 'a0000000-0000-0000-0000-000000000001'
  ) then
    raise exception 'ASSERT: the protected account must stay active';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 11) التدقيق: كل قرار بفاعله وسببه ونتيجته وفعله المنفّذ
-- ---------------------------------------------------------------------
do $$
declare
  v_ok bigint;
  v_error bigint;
  v_row record;
begin
  select count(*) into v_ok
  from public.aani_admin_audit_log a
  where a.action = 'decide_report' and a.result = 'ok';

  select count(*) into v_error
  from public.aani_admin_audit_log a
  where a.action = 'decide_report' and a.result = 'error';

  -- ثلاثة قرارات ناجحة (حذف محتوى، رفض، تعطيل حساب) والرفض بلا تغيير.
  if v_ok <> 3 then
    raise exception 'ASSERT: three successful decisions expected in the audit, got %', v_ok;
  end if;
  if v_error < 2 then
    raise exception 'ASSERT: the refused decisions must be audited too, got %', v_error;
  end if;

  select a.action, a.result, a.ref_type, a.ref_id, a.reason, a.actor_user_id, a.created_at
    into v_row
  from public.aani_admin_audit_log a
  where a.action = 'decide_report' and a.result = 'ok' and a.ref_id = 'delete_content'
  order by a.created_at asc
  limit 1
  offset 0;
  if v_row is null then
    raise exception 'ASSERT: the content deletion must be audited with its performed action';
  end if;
  if v_row.ref_type is distinct from 'decision'
     or v_row.actor_user_id is distinct from current_setting('request.jwt.claim.sub')::uuid then
    raise exception 'ASSERT: the audit must record the acting admin and the performed action';
  end if;
  if v_row.reason is distinct from 'محتوى مخالف مؤكّد' or v_row.created_at is null then
    raise exception 'ASSERT: the audit must record the reason and the execution time';
  end if;

  if not exists (
    select 1 from public.aani_admin_audit_log a
    where a.action = 'decide_report' and a.result = 'ok'
      and a.ref_id = 'suspend_account'
      and a.target_id = 'c1000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'ASSERT: the suspension decision must be audited as such';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log a
    where a.action = 'suspend_user'
      and a.target_id = '81000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: the approved suspension path must keep its own audit';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 12) بلاغ فيه reported_user_id ومنشوره غير موجود: لا هدف، ولا تعطيل
-- ---------------------------------------------------------------------
insert into public.reports (id, post_id, reporter_id, reported_user_id, reason, details, status) values
  ('a1000000-0000-4000-8000-000000000005', null,
   '81000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000003',
   'بلاغ بلا منشور', 'هدف مسجّل بلا منشور مرتبط', 'pending');

do $$
declare
  v jsonb;
  v_row jsonb;
  v_status text;
begin
  v := public.aani_admin_list_reports('pending', 50, 0, 'بلاغ بلا منشور');
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: the unlinked report must be listed, got %', v ->> 'total';
  end if;

  v_row := v -> 'rows' -> 0;
  if (v_row ->> 'target_source') is distinct from 'unverified'
     or (v_row ->> 'target_available')::boolean
     or (v_row ->> 'target_user_id') is not null
     or (v_row ->> 'target_username') is not null then
    raise exception 'ASSERT: a recorded target without its post must stay unverified';
  end if;

  if public._aani_admin_report_owner('reports', 'a1000000-0000-4000-8000-000000000005') is not null then
    raise exception 'ASSERT: the owner helper must not use reported_user_id without the post';
  end if;

  v := public.aani_admin_report_details('post', 'a1000000-0000-4000-8000-000000000005');
  if (v -> 'target' ->> 'available')::boolean
     or (v -> 'target' ->> 'href') is not null
     or (v -> 'target' ->> 'source') is distinct from 'unverified' then
    raise exception 'ASSERT: the details must not show an unverified target account';
  end if;

  v := public.aani_admin_decide_report(
    'post', 'a1000000-0000-4000-8000-000000000005', 'suspend_account', 'تعطيل بلا منشور');
  if (v ->> 'ok')::boolean or (v ->> 'code') is distinct from 'target_unverified' then
    raise exception 'ASSERT: suspending without the post must be refused';
  end if;

  -- لا تعطيل لأي حساب، ولا نداء لمسار التعطيل المعتمد، ولا حسم للبلاغ.
  if exists (
    select 1 from public.aani_admin_suspensions
    where state = 'active' and user_id = '81000000-0000-4000-8000-000000000003'
  ) then
    raise exception 'ASSERT: the recorded target without its post must stay active';
  end if;
  select status into v_status from public.reports
   where id = 'a1000000-0000-4000-8000-000000000005';
  if v_status is distinct from 'pending' then
    raise exception 'ASSERT: a refused suspend must not decide the report';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log a
    where a.action = 'decide_report' and a.result = 'error'
      and a.target_id = 'a1000000-0000-4000-8000-000000000005'
      and a.ref_id = 'suspend_account'
  ) then
    raise exception 'ASSERT: the refused suspend must be audited';
  end if;

  -- البلاغات القديمة ما زالت تستنتج مالك المنشور حين تكون العلاقة موجودة.
  if public._aani_admin_report_owner('reports', 'a1000000-0000-4000-8000-000000000002')
     is distinct from '81000000-0000-4000-8000-000000000002' then
    raise exception 'ASSERT: the legacy content owner must still be inferred';
  end if;
  v_row := null;
  v := public.aani_admin_list_reports('pending', 50, 0, null);
  select value into v_row from jsonb_array_elements(v -> 'rows')
   where value ->> 'id' = 'a1000000-0000-4000-8000-000000000002';
  if (v_row ->> 'target_source') is distinct from 'content_owner'
     or (v_row ->> 'target_user_id') is distinct from '81000000-0000-4000-8000-000000000002' then
    raise exception 'ASSERT: the legacy report must keep its inferred owner';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 13) البلاغ القديم بلا reported_user_id: القرار يستنتج مالك المنشور
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_decide_report(
    'post', 'a1000000-0000-4000-8000-000000000002', 'delete_content', 'بلاغ قديم بلا هدف مسجّل');
  if (v ->> 'ok')::boolean is not true
     or (v ->> 'target_user_id') is distinct from '81000000-0000-4000-8000-000000000002'
     or (v ->> 'content_id') is distinct from '91000000-0000-4000-8000-000000000002' then
    raise exception 'ASSERT: a legacy report must still infer the post owner, got %', v;
  end if;
  if exists (select 1 from public.posts where id = '91000000-0000-4000-8000-000000000002') then
    raise exception 'ASSERT: the legacy report targeted content must be deleted';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log a
    where a.action = 'decide_report' and a.result = 'ok'
      and a.target_id = 'a1000000-0000-4000-8000-000000000002'
      and a.ref_id = 'delete_content'
  ) then
    raise exception 'ASSERT: the legacy decision must be audited'
      ;
  end if;
end
$$;

\echo 'aani_admin_reports_stage2: all assertions passed'
