\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- بوابة قراءة الوسائط (20271215000000) — PostgreSQL فقط.
--
-- يثبت المسار الفعلي لقراءة الوسائط: مسار توقيع ImageKit يستدعي
-- `aani_can_read_media_object_gated(text)`، وهي تفحص الجلسة وحالة التعطيل ثم
-- تفوّض القرار كاملاً إلى `aani_can_read_media_object(text)`.
--
-- ما يُثبت هنا:
--   1. العقد (boolean / definer / stable / search_path مثبت) والصلاحيات
--      (authenticated فقط، ولا anon ولا PUBLIC)، وأن الدالة الأصلية لم تُعَد
--      كتابتها ولا تنادي البوابة.
--   2. قراءة مسموحة بحساب عادي ⇒ true، والدالة الأصلية استُدعيت فعلاً.
--   3. قراءة ملف خاص/لطرف آخر ⇒ false، ولا تُقرأ الملفات الخاصة.
--   4. حساب موقوف ⇒ false حتى للملف المسموح، ولا يُستدعى القرار أصلاً.
--   5. بلا جلسة ⇒ false ولا يُستدعى القرار (لا قراءة بلا هوية).
--   6. مطابقة المصفوفة: البوابة = (جلسة && غير موقوف && قرار الدالة الأصلية).
--
-- CI يبني المخطط المصغّر ثم يطبّق الترحيل مرتين قبل هذا الملف (إعادة التطبيق).
-- لا Supabase ولا شبكة: كل شيء PostgreSQL محلي وبيانات اختبار ثابتة.
-- =====================================================================

truncate table public.aani_test_media_calls;
truncate table public.aani_test_media_objects;

-- ملفات مسموحة (صاحبها/عامة) وملفات مرفوضة (خاصة أو لطرف آخر).
insert into public.aani_test_media_objects (object_name, readable) values
  ('/community/owner/visible.jpg', true),
  ('/community/owner/visible.mp4', true),
  ('/community/stranger/private.jpg', false),
  ('/community/owner/private.jpg', false);

-- ---------------------------------------------------------------------
-- 1) العقد والصلاحيات، والدالة الأصلية لم تُمسّ
-- ---------------------------------------------------------------------
do $$
declare
  v_oid oid := to_regprocedure('public.aani_can_read_media_object_gated(text)');
  v_proc record;
  v_source text;
  v_original text;
begin
  if v_oid is null then
    raise exception 'ASSERT: public.aani_can_read_media_object_gated() is missing';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig, proc.prosrc
    into v_proc
  from pg_proc as proc
  where proc.oid = v_oid;

  if v_proc.prosecdef is not true then
    raise exception 'ASSERT: the media gate must be SECURITY DEFINER';
  end if;
  if v_proc.provolatile <> 's' then
    raise exception 'ASSERT: the media gate must be STABLE';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: the media gate must return boolean';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: the media gate must pin search_path to an empty value';
  end if;

  v_source := coalesce(v_proc.prosrc, '');
  if v_source not like '%auth.uid()%' then
    raise exception 'ASSERT: the media gate must read the session user';
  end if;
  if v_source not like '%aani_current_account_suspended%' then
    raise exception 'ASSERT: the media gate must check the account suspension first';
  end if;
  if v_source not like '%aani_can_read_media_object(%' then
    raise exception 'ASSERT: the media gate must delegate the read decision';
  end if;

  if has_function_privilege('anon', 'public.aani_can_read_media_object_gated(text)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the media gate';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_can_read_media_object_gated(text)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the media gate';
  end if;
  if exists (
    select 1
    from pg_proc as proc,
         lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = v_oid
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'
  ) then
    raise exception 'ASSERT: PUBLIC must not execute the media gate';
  end if;

  select proc.prosrc into v_original
  from pg_proc as proc
  where proc.oid = 'public.aani_can_read_media_object(text)'::regprocedure;
  if v_original is null then
    raise exception 'ASSERT: the original media decision is missing';
  end if;
  if v_original like '%aani_can_read_media_object_gated%' then
    raise exception 'ASSERT: the original media decision must not be rewritten to call the gate';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) بلا جلسة: لا قراءة ولا نداء للقرار
-- ---------------------------------------------------------------------
select set_config('aani.test_uid', '', false);
select set_config('aani.test_suspended', 'false', false);

do $$
begin
  if public.aani_can_read_media_object_gated('/community/owner/visible.jpg') is not false then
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
-- 3) حساب عادي: قراءة مسموحة true وقراءة خاصة false (قرار الدالة الأصلية)
-- ---------------------------------------------------------------------
set role authenticated;
select set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);
select set_config('aani.test_suspended', 'false', false);

do $$
begin
  if public.aani_can_read_media_object_gated('/community/owner/visible.jpg') is not true then
    raise exception 'ASSERT: an allowed object must be readable by an ordinary account';
  end if;
  if public.aani_can_read_media_object_gated('/community/owner/visible.mp4') is not true then
    raise exception 'ASSERT: an allowed video must be readable by an ordinary account';
  end if;
  if public.aani_can_read_media_object_gated('/community/stranger/private.jpg') is not false then
    raise exception 'ASSERT: another user''s private object must be refused';
  end if;
  if public.aani_can_read_media_object_gated('/community/owner/private.jpg') is not false then
    raise exception 'ASSERT: a private object must be refused';
  end if;
  if public.aani_can_read_media_object_gated('/community/owner/unknown.jpg') is not false then
    raise exception 'ASSERT: an unknown object must be refused';
  end if;
end
$$;

-- الدالة الأصلية استُدعيت فعلاً (بعد الجلسة، ولملفات مسموحة فقط).
-- العدّ يُقرأ بصلاحيات المخطّط الاختباري لا بصلاحيات المستخدم المسجّل.
reset role;

do $$
declare
  v_calls integer;
begin
  select count(*) into v_calls
  from public.aani_test_media_calls as calls;
  if v_calls <> 5 then
    raise exception 'ASSERT: the gate must delegate exactly once per object (got %)', v_calls;
  end if;
  if exists (
    select 1
    from public.aani_test_media_calls as calls
    where calls.viewer is distinct from '00000000-0000-4000-8000-000000000001'::uuid
  ) then
    raise exception 'ASSERT: the decision must be consulted for the session user';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) حساب موقوف: false حتى للملف المسموح، ولا يُستدعى القرار
-- ---------------------------------------------------------------------
truncate table public.aani_test_media_calls;

set role authenticated;
select set_config('aani.test_uid', '00000000-0000-4000-8000-000000000002', false);
select set_config('aani.test_suspended', 'true', false);

do $$
begin
  if public.aani_can_read_media_object_gated('/community/owner/visible.jpg') is not false then
    raise exception 'ASSERT: a suspended account must not read community media';
  end if;
  if public.aani_can_read_media_object_gated('/community/stranger/private.jpg') is not false then
    raise exception 'ASSERT: a suspended account must not read private media';
  end if;
end
$$;

reset role;

do $$
begin
  if exists (select 1 from public.aani_test_media_calls) then
    raise exception 'ASSERT: the decision must not be consulted for a suspended account';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) مطابقة المصفوفة: لا مسار يُعيد true بلا جلسة أو مع حساب موقوف أو بقرار رفض
-- ---------------------------------------------------------------------
do $$
declare
  v_object text;
  v_suspended boolean;
  v_uid text;
  v_decision boolean;
  v_gate boolean;
begin
  foreach v_object in array array[
    '/community/owner/visible.jpg',
    '/community/stranger/private.jpg',
    '/community/owner/private.jpg',
    '/community/owner/unknown.jpg'
  ] loop
    foreach v_suspended in array array[false, true] loop
      foreach v_uid in array array['', '00000000-0000-4000-8000-000000000001'] loop
        perform set_config('aani.test_uid', v_uid, false);
        perform set_config('aani.test_suspended', v_suspended::text, false);

        select coalesce(media.readable, false) into v_decision
        from public.aani_test_media_objects as media
        where media.object_name = v_object;
        v_decision := coalesce(v_decision, false);

        v_gate := public.aani_can_read_media_object_gated(v_object);

        if v_gate is distinct from (v_uid <> '' and not v_suspended and v_decision) then
          raise exception
            'ASSERT: the gate disagrees with (session && not suspended && decision) for % (uid=%, suspended=%, decision=%, gate=%)',
            v_object, coalesce(nullif(v_uid, ''), 'none'), v_suspended, v_decision, v_gate;
        end if;

        -- خصوصية الملفات: لا تُقرأ ملفات خاصة أو لطرف آخر بأي حال.
        if v_gate and not v_decision then
          raise exception 'ASSERT: the gate allowed an object the decision refused: %', v_object;
        end if;
      end loop;
    end loop;
  end loop;
end
$$;

\echo 'media read gate: all assertions passed'
