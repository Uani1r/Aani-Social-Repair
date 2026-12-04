\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- وسائط الحساب المعطّل (20271221000000) — PostgreSQL 17 فقط.
--
-- يثبت المسار الفعلي: كل قراءة لملف (توقيع ImageKit في api-server ومسار
-- التخزين في storage.objects) تمرّ على aani_can_read_media_object_gated،
-- وأن البوابة: جلسة ← حساب القارئ ← صاحب الملف ← قرار الدالة الأصلية.
--   1. بلا جلسة أو مع حساب معطّل ⇒ false بلا استدعاء القرار.
--   2. صاحب الملف المعطّل ⇒ false قبل القرار (المطلب الجديد)، بلا استدعاء.
--   3. صاحب الملف النشط ⇒ قرار الدالة الأصلية وحده (ملكية/خصوصية) كما كان.
--   4. مسار بلا معرّف صاحب (NULL) لا يسقط بخطأ تنسيق (22P02) ولا يُحجب.
--   5. انتهاء التعطيل أو رفعه يعيد الملف فوراً، وعودته تحجبه فوراً.
-- =====================================================================

truncate table public.aani_test_media_calls;
truncate table public.aani_test_media_objects;

insert into public.aani_test_media_objects (object_name, readable) values
  ('endpoint/aani/61616161-6161-4161-8161-616161616161/posts/suspended.jpg', true),
  ('aani/62626262-6262-4262-8262-626262626262/posts/active.jpg', true),
  ('aani/62626262-6262-4262-8262-626262626262/posts/private.jpg', false),
  ('legacy/readable.jpg', true),
  ('legacy/refused.jpg', false);

insert into public.aani_admin_suspensions (user_id, state, start_at, end_at, reason)
values ('61616161-6161-4161-8161-616161616161', 'active', now(), null, 'إساءة متكررة');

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
  v_decision := position('aani_can_read_media_object(p_object_name)' in v_source);

  if v_session = 0 or v_viewer = 0 or v_owner = 0 or v_decision = 0 then
    raise exception 'ASSERT: the media gate lost one of its four checks';
  end if;
  if not (v_session < v_viewer and v_viewer < v_owner and v_owner < v_decision) then
    raise exception 'ASSERT: the media gate checks are out of order';
  end if;
  if position('aani_account_is_hidden' in v_source) = 0 then
    raise exception 'ASSERT: the media gate must check the object owner suspension';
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
-- 3) قارئ نشط: صاحب ملف معطّل ⇒ false بلا استدعاء، وغيره قرار الدالة نفسه
-- ---------------------------------------------------------------------
set role authenticated;
select set_config('aani.test_uid', '63636363-6363-4363-8363-636363636363', false);
select set_config('aani.test_suspended', 'false', false);

do $$
begin
  -- صاحب الملف المعطّل: مرفوض قبل القرار (ولا يُسجَّل نداء).
  if public.aani_can_read_media_object_gated(
       'endpoint/aani/61616161-6161-4161-8161-616161616161/posts/suspended.jpg'
     ) is not false then
    raise exception 'ASSERT: a suspended author''s media must be refused';
  end if;

  -- صاحب نشط: القرار الأصلي نفسه (مسموح نعم، وخاص لا).
  if public.aani_can_read_media_object_gated(
       'aani/62626262-6262-4262-8262-626262626262/posts/active.jpg'
     ) is not true then
    raise exception 'ASSERT: an active author''s allowed media must be readable';
  end if;
  if public.aani_can_read_media_object_gated(
       'aani/62626262-6262-4262-8262-626262626262/posts/private.jpg'
     ) is not false then
    raise exception 'ASSERT: an active author''s refused media must be refused';
  end if;

  -- مسار بلا معرّف صاحب (NULL): لا خطأ تنسيق، والقرار هو الفاصل.
  if public.aani_can_read_media_object_gated('legacy/readable.jpg') is not true then
    raise exception 'ASSERT: an ownerless path must fall through to the decision';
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
  if v_calls <> 4 then
    raise exception 'ASSERT: the gate must consult the decision four times, got %', v_calls;
  end if;
  if exists (
    select 1 from public.aani_test_media_calls
    where object_name like '%/61616161-6161-4161-8161-616161616161/%'
  ) then
    raise exception 'ASSERT: the suspended author''s media reached the decision';
  end if;
  if exists (
    select 1 from public.aani_test_media_calls
    where viewer is distinct from '63636363-6363-4363-8363-636363636363'::uuid
  ) then
    raise exception 'ASSERT: the decision was consulted for another viewer';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) قارئ معطّل: false لكل ملف، ولا نداء للقرار
-- ---------------------------------------------------------------------
truncate table public.aani_test_media_calls;

set role authenticated;
select set_config('aani.test_uid', '61616161-6161-4161-8161-616161616161', false);
select set_config('aani.test_suspended', 'true', false);

do $$
begin
  if public.aani_can_read_media_object_gated(
       'aani/62626262-6262-4262-8262-626262626262/posts/active.jpg'
     ) is not false then
    raise exception 'ASSERT: a suspended viewer must not read community media';
  end if;
  if public.aani_can_read_media_object_gated('legacy/readable.jpg') is not false then
    raise exception 'ASSERT: a suspended viewer must not read any file';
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
-- 5) انتهاء التعطيل: ملف صاحبها يعود؛ ورفعه كذلك؛ وعودته تحجبه
-- ---------------------------------------------------------------------
update public.aani_admin_suspensions
   set end_at = now() - interval '1 minute'
 where user_id = '61616161-6161-4161-8161-616161616161';

do $$
begin
  if public.aani_account_is_hidden('61616161-6161-4161-8161-616161616161') is not false then
    raise exception 'ASSERT: an ended suspension must not hide the account';
  end if;
end
$$;

set role authenticated;
select set_config('aani.test_uid', '63636363-6363-4363-8363-636363636363', false);
select set_config('aani.test_suspended', 'false', false);

do $$
begin
  if public.aani_can_read_media_object_gated(
       'endpoint/aani/61616161-6161-4161-8161-616161616161/posts/suspended.jpg'
     ) is not true then
    raise exception 'ASSERT: the ended suspension must restore the media';
  end if;
end
$$;

reset role;

update public.aani_admin_suspensions
   set state = 'reinstated', end_at = null
 where user_id = '61616161-6161-4161-8161-616161616161';

set role authenticated;
do $$
begin
  if public.aani_can_read_media_object_gated(
       'endpoint/aani/61616161-6161-4161-8161-616161616161/posts/suspended.jpg'
     ) is not true then
    raise exception 'ASSERT: a reinstated account must show its media';
  end if;
end
$$;
reset role;

update public.aani_admin_suspensions
   set state = 'active', start_at = now(), end_at = null
 where user_id = '61616161-6161-4161-8161-616161616161';

truncate table public.aani_test_media_calls;

set role authenticated;
do $$
begin
  if public.aani_can_read_media_object_gated(
       'endpoint/aani/61616161-6161-4161-8161-616161616161/posts/suspended.jpg'
     ) is not false then
    raise exception 'ASSERT: a new suspension must hide the media again';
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
-- 6) مطابقة المصفوفة: جلسة && !قارئ معطّل && !صاحب معطّل && القرار
-- ---------------------------------------------------------------------
do $$
declare
  v_object text;
  v_owner uuid;
  v_owner_suspended boolean;
  v_caller_suspended boolean;
  v_uid text;
  v_decision boolean;
  v_gate boolean;
begin
  foreach v_object in array array[
    'endpoint/aani/61616161-6161-4161-8161-616161616161/posts/suspended.jpg',
    'aani/62626262-6262-4262-8262-626262626262/posts/active.jpg',
    'aani/62626262-6262-4262-8262-626262626262/posts/private.jpg',
    'legacy/readable.jpg'
  ] loop
    v_owner := public.aani_media_owner_id(v_object)::uuid;
    v_owner_suspended := coalesce(public.aani_account_is_hidden(v_owner), false);

    foreach v_uid in array array['', '63636363-6363-4363-8363-636363636363'] loop
      foreach v_caller_suspended in array array[false, true] loop
        perform set_config('aani.test_uid', v_uid, false);
        perform set_config('aani.test_suspended', v_caller_suspended::text, false);

        select coalesce(media.readable, false) into v_decision
        from public.aani_test_media_objects as media
        where media.object_name = v_object;
        v_decision := coalesce(v_decision, false);

        v_gate := public.aani_can_read_media_object_gated(v_object);

        if v_gate is distinct from (
          v_uid <> '' and not v_caller_suspended and not v_owner_suspended and v_decision
        ) then
          raise exception
            'ASSERT: the gate disagrees with (session && not caller suspended && not owner suspended && decision) for % (uid=%, caller=%, owner=%, decision=%)',
            v_object,
            coalesce(nullif(v_uid, ''), 'none'),
            v_caller_suspended, v_owner_suspended, v_decision;
        end if;
      end loop;
    end loop;
  end loop;
end
$$;

\echo 'suspended media gate: all assertions passed'
