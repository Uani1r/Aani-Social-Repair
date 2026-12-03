\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- تسليم الطعن (20271217000000) — PostgreSQL 17 فقط.
--
-- يُثبت المسار الحقيقي بين العميل والخادم والتخزين:
--   1. العقد: aani_admin_submit_appeal(text, text) و
--      aani_admin_appeal_attachments(uuid) موجودتان (definer/بحث_path/صلاحيات)،
--      والتوقيع القديم (uuid, text, text) لم يبقَ قابلَ استدعاء من العملاء.
--   2. الحاوية appeal-attachments موجودة **خاصة** بحد 10MB ونوع يشمل الصور
--      (PNG/JPG/WEBP) والمستندات (PDF/DOC/DOCX)، وسياساتها الأربع محصورة
--      بها وبمجلد صاحب الجلسة والمسؤول المخوّل.
--   3. تقديم الطعن: صورة أو مستند مقبول ⇒ صف طعن جديد في قاعدة البيانات
--      مرتبط بالتعطيل وبه المرفق نفسه (bucket/path) وتدقيق مكتوب.
--   4. منع التكرار: سبب قصير، مسار غيره، ملف غير موجود، نوع غير مسموح،
--      حجم أكبر من الحد، بلا جلسة، وطعن مفتوح مكرر — كلها مرفوضة برسائل.
--   5. المرفقات: المسؤول المخوّل يقرأ مرفق الطعن المطلوب وحده، وغير المخوّل
--      يُرفض (42501)، وطعن غير موجود يُرفض.
-- لا Supabase ولا شبكة ولا بيانات إنتاج.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) العقد والصلاحيات والتوقيع القديم
-- ---------------------------------------------------------------------
do $$
declare
  v_submit oid := to_regprocedure('public.aani_admin_submit_appeal(text, text)');
  v_attach oid := to_regprocedure('public.aani_admin_appeal_attachments(uuid)');
  v_proc record;
begin
  if v_submit is null then
    raise exception 'ASSERT: aani_admin_submit_appeal(text, text) is missing';
  end if;
  if v_attach is null then
    raise exception 'ASSERT: aani_admin_appeal_attachments(uuid) is missing';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc where proc.oid = v_submit;
  if v_proc.prosecdef is not true then
    raise exception 'ASSERT: submit_appeal must be SECURITY DEFINER';
  end if;
  if v_proc.prorettype <> 'jsonb'::regtype then
    raise exception 'ASSERT: submit_appeal must return jsonb';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: submit_appeal must pin search_path';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype
    into v_proc
  from pg_proc as proc where proc.oid = v_attach;
  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: appeal_attachments must be definer and stable';
  end if;

  if has_function_privilege('anon', 'public.aani_admin_submit_appeal(text, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_admin_appeal_attachments(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the appeal functions';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_submit_appeal(text, text)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute submit_appeal';
  end if;
  if to_regprocedure('public.aani_admin_submit_appeal(uuid, text, text)') is not null
     and has_function_privilege('authenticated', 'public.aani_admin_submit_appeal(uuid, text, text)', 'EXECUTE') then
    raise exception 'ASSERT: the legacy submit_appeal(uuid, text, text) is still client-callable';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) الحاوية الخاصة وسياساتها
-- ---------------------------------------------------------------------
do $$
declare
  v_bucket record;
begin
  select * into v_bucket from storage.buckets where id = 'appeal-attachments';
  if not found then
    raise exception 'ASSERT: the appeal-attachments bucket is missing';
  end if;
  if v_bucket.public is not false then
    raise exception 'ASSERT: the appeal-attachments bucket must be private';
  end if;
  if v_bucket.file_size_limit is distinct from 10485760 then
    raise exception 'ASSERT: the bucket size limit must be 10 MB';
  end if;
  if v_bucket.allowed_mime_types is null
     or not ('image/png' = any(v_bucket.allowed_mime_types))
     or not ('image/jpeg' = any(v_bucket.allowed_mime_types))
     or not ('image/webp' = any(v_bucket.allowed_mime_types))
     or not ('application/pdf' = any(v_bucket.allowed_mime_types))
     or not ('application/msword' = any(v_bucket.allowed_mime_types))
     or not ('application/vnd.openxmlformats-officedocument.wordprocessingml.document' = any(v_bucket.allowed_mime_types)) then
    raise exception 'ASSERT: the bucket must allow images and PDF/DOC/DOCX';
  end if;

  if (
    select count(*) from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname in (
        'aani_appeal_attachment_insert',
        'aani_appeal_attachment_select_own',
        'aani_appeal_attachment_delete_own',
        'aani_appeal_attachment_select_admin'
      )
  ) <> 4 then
    raise exception 'ASSERT: the four attachment policies are missing';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname like 'aani_appeal_attachment_%'
      -- سياسة الإدراج بلا qual لها with_check، فتُفحص السياستان معاً.
      and coalesce(qual, '') || coalesce(with_check, '') not ilike '%appeal-attachments%'
  ) then
    raise exception 'ASSERT: a policy is not scoped to the appeal bucket';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) البيانات: ثلاثة حسابات، تعطيلان، وملفات في التخزين
-- ---------------------------------------------------------------------
insert into auth.users (id) values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222'),
  ('33333333-3333-4333-8333-333333333333');

insert into public.profiles (id, username) values
  ('11111111-1111-4111-8111-111111111111', 'user_one'),
  ('22222222-2222-4222-8222-222222222222', 'user_two');

insert into public.aani_admin_suspensions (user_id, state, start_at, reason, admin_id)
values
  ('11111111-1111-4111-8111-111111111111', 'active', now(), 'إساءة متكررة', '33333333-3333-4333-8333-333333333333'),
  ('22222222-2222-4222-8222-222222222222', 'active', now(), 'مخالفة أخرى', '33333333-3333-4333-8333-333333333333');

insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('appeal-attachments', '11111111-1111-4111-8111-111111111111/photo.png',
   '11111111-1111-4111-8111-111111111111', '{"mimetype":"image/png","size":"1024"}'),
  ('appeal-attachments', '11111111-1111-4111-8111-111111111111/report.pdf',
   '11111111-1111-4111-8111-111111111111', '{"mimetype":"application/pdf","size":"2048"}'),
  ('appeal-attachments', '11111111-1111-4111-8111-111111111111/big.pdf',
   '11111111-1111-4111-8111-111111111111', '{"mimetype":"application/pdf","size":"20971520"}'),
  ('appeal-attachments', '11111111-1111-4111-8111-111111111111/note.txt',
   '11111111-1111-4111-8111-111111111111', '{"mimetype":"text/plain","size":"64"}'),
  ('appeal-attachments', '22222222-2222-4222-8222-222222222222/other.png',
   '22222222-2222-4222-8222-222222222222', '{"mimetype":"image/png","size":"512"}');

-- ---------------------------------------------------------------------
-- 4) تقديم الطعن بصورة: يصل صف الطعن إلى قاعدة البيانات بالمرفق نفسه
-- ---------------------------------------------------------------------
select set_config('aani.test_uid', '11111111-1111-4111-8111-111111111111', false);
select set_config('aani.test_admin', 'off', false);

do $$
declare
  v_result jsonb;
  v_row record;
  v_audit integer;
begin
  v_result := public.aani_admin_submit_appeal(
    'سبب اعتراض واضح على التعطيل',
    '11111111-1111-4111-8111-111111111111/photo.png'
  );
  if v_result->>'ok' <> 'true' or v_result->>'status' <> 'new' then
    raise exception 'ASSERT: the appeal was not accepted, got %', v_result;
  end if;

  select * into v_row
  from public.aani_admin_appeals
  where id = (v_result->>'appeal_id')::uuid;

  if not found then
    raise exception 'ASSERT: no appeal row reached the database';
  end if;
  if v_row.user_id <> '11111111-1111-4111-8111-111111111111'::uuid then
    raise exception 'ASSERT: the appeal belongs to another account';
  end if;
  if v_row.suspension_id is null then
    raise exception 'ASSERT: the appeal is not linked to the suspension';
  end if;
  if v_row.reason <> 'سبب اعتراض واضح على التعطيل' then
    raise exception 'ASSERT: the appeal reason was altered: %', v_row.reason;
  end if;
  if jsonb_array_length(v_row.attachments) <> 1 then
    raise exception 'ASSERT: the attachment was not saved with the appeal: %', v_row.attachments;
  end if;
  if v_row.attachments->0->>'bucket' <> 'appeal-attachments'
     or v_row.attachments->0->>'path' <> '11111111-1111-4111-8111-111111111111/photo.png' then
    raise exception 'ASSERT: the saved attachment is not the uploaded one: %', v_row.attachments;
  end if;

  select count(*) into v_audit
  from public.aani_test_audit
  where action = 'submit_appeal' and target_id = v_row.suspension_id;
  if v_audit <> 1 then
    raise exception 'ASSERT: the submission was not audited (% rows)', v_audit;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) منع التكرار: طعن مفتوح مكرر لا يُنشأ
-- ---------------------------------------------------------------------
do $$
declare
  v_failed boolean := false;
begin
  begin
    perform public.aani_admin_submit_appeal(
      'سبب ثانٍ لنفس الحساب',
      '11111111-1111-4111-8111-111111111111/photo.png'
    );
  exception when others then
    v_failed := true;
    if sqlerrm not like '%already pending%' then
      raise exception 'ASSERT: unexpected duplicate error: %', sqlerrm;
    end if;
  end;
  if not v_failed then
    raise exception 'ASSERT: a duplicate open appeal was accepted';
  end if;
  if (select count(*) from public.aani_admin_appeals
      where user_id = '11111111-1111-4111-8111-111111111111') <> 1 then
    raise exception 'ASSERT: a duplicate appeal row was created';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) المستند: PDF مقبول بعد حسم الطعن السابق
-- ---------------------------------------------------------------------
update public.aani_admin_appeals
   set status = 'rejected', review_note = 'اختبار', updated_at = now()
 where user_id = '11111111-1111-4111-8111-111111111111';

do $$
declare
  v_result jsonb;
  v_row record;
begin
  v_result := public.aani_admin_submit_appeal(
    'طعن ثانٍ بعد الحسم مع مستند',
    '11111111-1111-4111-8111-111111111111/report.pdf'
  );
  if v_result->>'ok' <> 'true' then
    raise exception 'ASSERT: a document appeal was not accepted: %', v_result;
  end if;

  select * into v_row from public.aani_admin_appeals
  where id = (v_result->>'appeal_id')::uuid;
  if v_row.attachments->0->>'mime' <> 'application/pdf' then
    raise exception 'ASSERT: the document type was not saved: %', v_row.attachments;
  end if;
  if v_row.status <> 'new' then
    raise exception 'ASSERT: the new appeal must start as new';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 7) الرفض: سبب قصير، مسار غيره، ملف غائب، نوع غير مسموح، حجم كبير، بلا جلسة
-- ---------------------------------------------------------------------
update public.aani_admin_appeals
   set status = 'rejected', updated_at = now()
 where user_id = '11111111-1111-4111-8111-111111111111';

do $$
declare
  v_cases integer := 0;
begin
  -- سبب قصير.
  begin
    perform public.aani_admin_submit_appeal('abc', '11111111-1111-4111-8111-111111111111/photo.png');
  exception when others then
    v_cases := v_cases + 1;
    if sqlerrm not like '%at least 5 characters%' then
      raise exception 'ASSERT: unexpected short reason error: %', sqlerrm;
    end if;
  end;

  -- مسار حساب آخر.
  begin
    perform public.aani_admin_submit_appeal(
      'سبب اعتراض واضح على التعطيل',
      '22222222-2222-4222-8222-222222222222/other.png'
    );
  exception when others then
    v_cases := v_cases + 1;
    if sqlerrm not like '%invalid attachment path%' then
      raise exception 'ASSERT: unexpected foreign path error: %', sqlerrm;
    end if;
  end;

  -- ملف غير موجود.
  begin
    perform public.aani_admin_submit_appeal(
      'سبب اعتراض واضح على التعطيل',
      '11111111-1111-4111-8111-111111111111/missing.png'
    );
  exception when others then
    v_cases := v_cases + 1;
    if sqlerrm not like '%attachment not found%' then
      raise exception 'ASSERT: unexpected missing file error: %', sqlerrm;
    end if;
  end;

  -- نوع غير مسموح.
  begin
    perform public.aani_admin_submit_appeal(
      'سبب اعتراض واضح على التعطيل',
      '11111111-1111-4111-8111-111111111111/note.txt'
    );
  exception when others then
    v_cases := v_cases + 1;
    if sqlerrm not like '%unsupported attachment type%' then
      raise exception 'ASSERT: unexpected type error: %', sqlerrm;
    end if;
  end;

  -- أكبر من 10MB.
  begin
    perform public.aani_admin_submit_appeal(
      'سبب اعتراض واضح على التعطيل',
      '11111111-1111-4111-8111-111111111111/big.pdf'
    );
  exception when others then
    v_cases := v_cases + 1;
    if sqlerrm not like '%10 MB%' then
      raise exception 'ASSERT: unexpected size error: %', sqlerrm;
    end if;
  end;

  if v_cases <> 5 then
    raise exception 'ASSERT: expected 5 refusals, got %', v_cases;
  end if;
  if (select count(*) from public.aani_admin_appeals) <> 2 then
    raise exception 'ASSERT: a refused submission created a row';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 8) بلا جلسة: لا طعن
-- ---------------------------------------------------------------------
select set_config('aani.test_uid', '', false);

do $$
declare
  v_failed boolean := false;
begin
  begin
    perform public.aani_admin_submit_appeal(
      'سبب اعتراض واضح على التعطيل',
      '11111111-1111-4111-8111-111111111111/photo.png'
    );
  exception when others then
    v_failed := true;
    if sqlstate <> '42501' then
      raise exception 'ASSERT: expected 42501 without a session, got % (%)', sqlstate, sqlerrm;
    end if;
  end;
  if not v_failed then
    raise exception 'ASSERT: an anonymous submission was accepted';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 9) المرفقات: المسؤول المخوّل يقرأ مرفق الطعن المطلوب، وغير المخوّل مرفوض
-- ---------------------------------------------------------------------
select set_config('aani.test_uid', '33333333-3333-4333-8333-333333333333', false);

do $$
declare
  v_appeal_id uuid;
  v_attachments jsonb;
  v_failed boolean := false;
begin
  select id into v_appeal_id from public.aani_admin_appeals
  where user_id = '11111111-1111-4111-8111-111111111111'
  order by created_at desc
  limit 1;

  -- غير مخوّل: رفض fail-closed.
  perform set_config('aani.test_admin', 'off', false);
  begin
    perform public.aani_admin_appeal_attachments(v_appeal_id);
  exception when others then
    v_failed := true;
    if sqlstate <> '42501' then
      raise exception 'ASSERT: expected 42501 for an unauthorised reader, got % (%)', sqlstate, sqlerrm;
    end if;
  end;
  if not v_failed then
    raise exception 'ASSERT: an unauthorised account read the appeal attachments';
  end if;

  -- مخوّل: يقرأ مرفق هذا الطعن وحده.
  perform set_config('aani.test_admin', 'on', false);
  v_attachments := public.aani_admin_appeal_attachments(v_appeal_id);
  if jsonb_array_length(v_attachments) <> 1 then
    raise exception 'ASSERT: the admin must read exactly one attachment, got %', v_attachments;
  end if;
  if v_attachments->0->>'path' <> '11111111-1111-4111-8111-111111111111/report.pdf' then
    raise exception 'ASSERT: the admin read another attachment: %', v_attachments;
  end if;

  -- طعن غير موجود: رفض صريح (لا قائمة فارغة مضللة).
  begin
    perform public.aani_admin_appeal_attachments('99999999-9999-4999-8999-999999999999');
    raise exception 'ASSERT: a missing appeal returned instead of raising';
  exception when others then
    if sqlerrm like 'ASSERT:%' then
      raise;
    end if;
    if sqlerrm not like '%appeal not found%' then
      raise exception 'ASSERT: unexpected missing appeal error: %', sqlerrm;
    end if;
  end;
end
$$;

\echo 'appeal delivery: all assertions passed'
