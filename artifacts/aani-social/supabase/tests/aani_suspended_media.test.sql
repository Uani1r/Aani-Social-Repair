\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- وسائط الحساب المعطّل، ومنها مخرجات المعالجة (20271221000000)
-- PostgreSQL 17 فقط. البوابة: جلسة ← قارئ معطّل ← صاحب الملف ← القرار.
--
-- 1) العقد وترتيب الفحوص والصلاحيات، والأصلية لم تُمسّ.
-- 2) مسار التخزين المباشر: صاحب معطّل ⇒ رفض بلا استدعاء القرار.
-- 3) مخرجات المعالجة processed/<userId>/<assetId>.mp4:
--    * الملكية من media_assets، ومنشوره من posts.media_asset_id.
--    * تعطيل صاحب السجل أو صاحب المنشور ⇒ رفض قبل القرار.
--    * مسار مزوّر (معرّف لا يطابق السجل) أو سجل غير موجود ⇒ رفض.
--    * صاحب مجهول في المسار (لا هوية) ⇒ رفض، لا تفويض للقرار.
-- 4) قارئ معطّل أو بلا جلسة ⇒ رفض بلا استدعاء القرار.
-- 5) إعادة التفعيل تعيد الملف فوراً، وعودة التعطيل تحجبه فوراً.
-- =====================================================================

truncate table public.aani_test_media_calls;
truncate table public.aani_test_media_objects;

-- الحسابات: a1 معطّل، a2 نشط، a3 قارئ نشط.
insert into public.aani_admin_suspensions (user_id, state, start_at, end_at, reason)
values ('a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1', 'active', now(), null, 'إساءة متكررة');

-- سجلات المعالجة: e1 لصاحب معطّل، e2 لصاحب نشط ومنشور معطّل، e3 نشط كاملاً.
insert into public.media_assets (id, user_id) values
  ('e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1',
   'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1'),
  ('e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2',
   'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2'),
  ('e3e3e3e3-e3e3-43e3-83e3-e3e3e3e3e3e3',
   'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2');

insert into public.posts (id, user_id, media_asset_id, content) values
  ('f1f1f1f1-f1f1-41f1-81f1-f1f1f1f1f1f1',
   'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1',
   'e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1', 'منشور صاحب معطّل'),
  ('f2f2f2f2-f2f2-42f2-82f2-f2f2f2f2f2f2',
   'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1',
   'e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2', 'منشور صاحب معطّل بسجل نشط'),
  ('f3f3f3f3-f3f3-43f3-83f3-f3f3f3f3f3f3',
   'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2',
   'e3e3e3e3-e3e3-43e3-83e3-e3e3e3e3e3e3', 'منشور صاحب نشط');

-- قرار القراءة الأصلي (ملكية/خصوصية): ثابت، وكل نداء يُسجَّل.
insert into public.aani_test_media_objects (object_name, readable) values
  ('aani/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/posts/x.jpg', true),
  ('aani/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/posts/y.jpg', true),
  ('aani/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/posts/private.jpg', false),
  ('processed/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1.mp4', true),
  ('processed/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2.mp4', true),
  ('processed/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/e3e3e3e3-e3e3-43e3-83e3-e3e3e3e3e3e3.mp4', true),
  ('processed/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/e3e3e3e3-e3e3-43e3-83e3-e3e3e3e3e3e3.mp4', true),
  ('processed/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/e9e9e9e9-e9e9-49e9-89e9-e9e9e9e9e9e9.mp4', true),
  ('legacy/readable.jpg', true),
  ('legacy/refused.jpg', false);

-- ---------------------------------------------------------------------
-- 1) العقد والترتيب والصلاحيات
-- ---------------------------------------------------------------------
do $$
declare
  v_oid oid := to_regprocedure('public.aani_can_read_media_object_gated(text)');
  v_proc record;
  v_source text;
  v_session integer;
  v_viewer integer;
  v_owner integer;
  v_asset integer;
  v_decision integer;
begin
  if v_oid is null then
    raise exception 'ASSERT: the media gate is missing';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig, proc.prosrc
    into v_proc
  from pg_proc as proc
  where proc.oid = v_oid;

  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: the media gate must stay definer and stable';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: the media gate must return boolean';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: the media gate must pin search_path';
  end if;

  v_source := lower(coalesce(v_proc.prosrc, ''));
  v_session := position('if v_viewer is null' in v_source);
  v_viewer := position('aani_current_account_suspended' in v_source);
  v_owner := position('aani_media_owner_id' in v_source);
  v_asset := position('aani_media_content_owner' in v_source);
  v_decision := position('aani_can_read_media_object(p_object_name)' in v_source);

  if v_session = 0 or v_viewer = 0 or v_owner = 0 or v_asset = 0 or v_decision = 0 then
    raise exception 'ASSERT: the media gate lost one of its four checks';
  end if;
  if not (v_session < v_viewer and v_viewer < v_owner and v_owner < v_asset and v_asset < v_decision) then
    raise exception 'ASSERT: the media gate checks are out of order';
  end if;
  if position('aani_media_content_post_owner' in v_source) = 0 then
    raise exception 'ASSERT: the media gate must check the linked post owner';
  end if;
  if position('if v_asset_owner is null then' in v_source) = 0 then
    raise exception 'ASSERT: the media gate must refuse a path without a proven owner';
  end if;

  if has_function_privilege('anon', 'public.aani_can_read_media_object_gated(text)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the media gate';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_can_read_media_object_gated(text)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the media gate';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) بلا جلسة: لا قراءة ولا استدعاء للقرار
-- ---------------------------------------------------------------------
select set_config('aani.test_uid', '', false);
select set_config('aani.test_suspended', 'false', false);

do $$
begin
  if public.aani_can_read_media_object_gated('legacy/readable.jpg') is not false then
    raise exception 'ASSERT: no session must read as false';
  end if;
end
$$;

do $$
begin
  if exists (select 1 from public.aani_test_media_calls) then
    raise exception 'ASSERT: the decision must not be consulted without a session';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) قارئ نشط: مسار التخزين + مخرجات المعالجة + المسارات المزوّرة
-- ---------------------------------------------------------------------
set role authenticated;
select set_config('aani.test_uid', 'a3a3a3a3-a3a3-43a3-83a3-a3a3a3a3a3a3', false);
select set_config('aani.test_suspended', 'false', false);

do $$
begin
  -- (أ) مسار التخزين: صاحب معطّل ⇒ رفض قبل القرار.
  if public.aani_can_read_media_object_gated(
       'aani/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/posts/x.jpg'
     ) is not false then
    raise exception 'ASSERT: a suspended author''s media must be refused';
  end if;

  -- (ب) صاحب نشط: القرار الأصلي نفسه (مسموح نعم، وخاص لا).
  if public.aani_can_read_media_object_gated(
       'aani/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/posts/y.jpg'
     ) is not true then
    raise exception 'ASSERT: an active author''s allowed media must be readable';
  end if;
  if public.aani_can_read_media_object_gated(
       'aani/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/posts/private.jpg'
     ) is not false then
    raise exception 'ASSERT: an active author''s refused media must be refused';
  end if;

  -- (ج) مخرجات المعالجة: صاحب السجل معطّل ⇒ رفض قبل القرار.
  if public.aani_can_read_media_object_gated(
       'processed/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1.mp4'
     ) is not false then
    raise exception 'ASSERT: a processed asset of a suspended owner must be refused';
  end if;

  -- (د) صاحب السجل نشط وصاحب المنشور معطّل ⇒ رفض قبل القرار.
  if public.aani_can_read_media_object_gated(
       'processed/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2.mp4'
     ) is not false then
    raise exception 'ASSERT: a processed asset of a suspended post owner must be refused';
  end if;

  -- (هـ) سجل ومنشور نشطان والقرار مسموح ⇒ يُقرأ.
  if public.aani_can_read_media_object_gated(
       'processed/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/e3e3e3e3-e3e3-43e3-83e3-e3e3e3e3e3e3.mp4'
     ) is not true then
    raise exception 'ASSERT: an active processed asset must be readable';
  end if;

  -- (و) مسار مزوّر: معرّف المسار لا يطابق صاحب السجل ⇒ رفض.
  if public.aani_can_read_media_object_gated(
       'processed/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/e3e3e3e3-e3e3-43e3-83e3-e3e3e3e3e3e3.mp4'
     ) is not false then
    raise exception 'ASSERT: a mismatched processed path must be refused';
  end if;

  -- (ز) سجل غير موجود ⇒ رفض (لا هوية مُثبتة).
  if public.aani_can_read_media_object_gated(
       'processed/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/e9e9e9e9-e9e9-49e9-89e9-e9e9e9e9e9e9.mp4'
     ) is not false then
    raise exception 'ASSERT: a processed path without a matching asset must be refused';
  end if;

  -- (ح) مسار بلا هوية صاحب ⇒ رفض، لا تفويض للقرار.
  if public.aani_can_read_media_object_gated('legacy/readable.jpg') is not false then
    raise exception 'ASSERT: an ownerless path must be refused';
  end if;
  if public.aani_can_read_media_object_gated('legacy/refused.jpg') is not false then
    raise exception 'ASSERT: an ownerless refused path must stay refused';
  end if;
end
$$;

reset role;

do $$
declare
  v_calls integer;
begin
  select count(*) into v_calls from public.aani_test_media_calls;
  if v_calls <> 3 then
    raise exception 'ASSERT: the gate must consult the decision three times, got %', v_calls;
  end if;
  if exists (
    select 1 from public.aani_test_media_calls
    where object_name like '%a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/%'
  ) then
    raise exception 'ASSERT: a suspended author''s media reached the decision';
  end if;
  if exists (
    select 1 from public.aani_test_media_calls
    where object_name like '%e2e2e2e2%' or object_name like '%e9e9e9e9%'
  ) then
    raise exception 'ASSERT: a refused processed path reached the decision';
  end if;
  if exists (
    select 1 from public.aani_test_media_calls
    where viewer is distinct from 'a3a3a3a3-a3a3-43a3-83a3-a3a3a3a3a3a3'::uuid
  ) then
    raise exception 'ASSERT: the decision was consulted for another viewer';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) قارئ معطّل: رفض لكل ملف، بلا نداء للقرار
-- ---------------------------------------------------------------------
truncate table public.aani_test_media_calls;

set role authenticated;
select set_config('aani.test_uid', 'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1', false);
select set_config('aani.test_suspended', 'true', false);

do $$
begin
  if public.aani_can_read_media_object_gated(
       'aani/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/posts/y.jpg'
     ) is not false then
    raise exception 'ASSERT: a suspended viewer must not read community media';
  end if;
  if public.aani_can_read_media_object_gated(
       'processed/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/e3e3e3e3-e3e3-43e3-83e3-e3e3e3e3e3e3.mp4'
     ) is not false then
    raise exception 'ASSERT: a suspended viewer must not read processed media';
  end if;
end
$$;

reset role;

do $$
begin
  if exists (select 1 from public.aani_test_media_calls) then
    raise exception 'ASSERT: the decision must not be consulted for a suspended viewer';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) إعادة التفعيل تعيد المحتوى، وعودة التعطيل تحجبه
-- ---------------------------------------------------------------------
update public.aani_admin_suspensions
   set state = 'reinstated', end_at = null
 where user_id = 'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1';

set role authenticated;
select set_config('aani.test_uid', 'a3a3a3a3-a3a3-43a3-83a3-a3a3a3a3a3a3', false);
select set_config('aani.test_suspended', 'false', false);

do $$
begin
  if public.aani_can_read_media_object_gated(
       'aani/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/posts/x.jpg'
     ) is not true then
    raise exception 'ASSERT: a reinstated account must get its media back';
  end if;
  if public.aani_can_read_media_object_gated(
       'processed/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1.mp4'
     ) is not true then
    raise exception 'ASSERT: a reinstated asset owner must get processed media back';
  end if;
  if public.aani_can_read_media_object_gated(
       'processed/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2.mp4'
     ) is not true then
    raise exception 'ASSERT: a reinstated post owner must get processed media back';
  end if;
end
$$;

reset role;

update public.aani_admin_suspensions
   set state = 'active', start_at = now(), end_at = null
 where user_id = 'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1';

truncate table public.aani_test_media_calls;

set role authenticated;
do $$
begin
  if public.aani_can_read_media_object_gated(
       'processed/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2.mp4'
     ) is not false then
    raise exception 'ASSERT: a new suspension must hide the post owner''s processed media again';
  end if;
end
$$;
reset role;

do $$
begin
  if exists (select 1 from public.aani_test_media_calls) then
    raise exception 'ASSERT: a new suspension consulted the decision';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) مطابقة المصفوفة: جلسة && !قارئ && صاحب مُثبت && !صاحب سجل && !منشور && القرار
-- ---------------------------------------------------------------------
do $$
declare
  v_object text;
  v_owner text;
  v_asset uuid;
  v_asset_owner uuid;
  v_post_owner uuid;
  v_owner_known boolean;
  v_suspended boolean;
  v_uid text;
  v_decision boolean;
  v_gate boolean;
begin
  foreach v_object in array array[
    'aani/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/posts/x.jpg',
    'aani/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/posts/y.jpg',
    'processed/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1.mp4',
    'processed/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/e3e3e3e3-e3e3-43e3-83e3-e3e3e3e3e3e3.mp4',
    'processed/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/e3e3e3e3-e3e3-43e3-83e3-e3e3e3e3e3e3.mp4',
    'legacy/readable.jpg'
  ] loop
    v_owner := public.aani_media_owner_id(v_object);
    v_asset := public.aani_media_content_owner(v_object);
    v_asset_owner := v_asset;
    v_post_owner := public.aani_media_content_post_owner(v_object);
    v_owner_known := v_owner is not null or v_asset_owner is not null;

    foreach v_uid in array array['', 'a3a3a3a3-a3a3-43a3-83a3-a3a3a3a3a3a3'] loop
      foreach v_suspended in array array[false, true] loop
        perform set_config('aani.test_uid', v_uid, false);
        perform set_config('aani.test_suspended', v_suspended::text, false);

        select coalesce(media.readable, false) into v_decision
        from public.aani_test_media_objects as media
        where media.object_name = v_object;
        v_decision := coalesce(v_decision, false);

        v_gate := public.aani_can_read_media_object_gated(v_object);

        if v_gate is distinct from (
          v_uid <> ''
          and not v_suspended
          and v_owner_known
          and not coalesce(public.aani_account_is_hidden(
            coalesce(v_owner::uuid, v_asset_owner)
          ), false)
          and (v_post_owner is null or not coalesce(public.aani_account_is_hidden(v_post_owner), false))
          and v_decision
        ) then
          raise exception
            'ASSERT: the gate disagrees with (session && not caller && owner proven && owners active && decision) for % (uid=%, caller=%, owner known=%, decision=%)',
            v_object, coalesce(nullif(v_uid, ''), 'none'), v_suspended, v_owner_known, v_decision;
        end if;
      end loop;
    end loop;
  end loop;
end
$$;

\echo 'suspended media gate: all assertions passed'
