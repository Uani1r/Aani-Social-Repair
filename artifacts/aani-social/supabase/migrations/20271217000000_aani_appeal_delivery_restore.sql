begin;

-- =====================================================================
-- 20271217000000 — تسليم الطعن: تقديم الطعن ومرفقاته من العميل إلى الخادم
--
-- المشكلات المثبتة في إنتاج Supabase (فحص المخطط الفعلي):
--   * aani_admin_submit_appeal(text, text) الجديدة غير موجودة؛ الموجود هو
--     التوقيع القديم aani_admin_submit_appeal(uuid, text, text) الذي يسمح
--     للعميل باختيار التعطيل ويُسقط المرفق، فيرفض العميل الجديد (404) ولا
--     يصل الطعن إلى قاعدة البيانات إطلاقاً.
--   * حاوية Storage باسم appeal-attachments غير موجودة، فلا رفع للمرفق.
--   * aani_admin_appeal_attachments(uuid) غير موجودة، فلا يقرأ المسؤول
--     المرفق ولا يعرضه.
--   * الترحيل 20271206000000 غير مطبَّق في الإنتاج.
--
-- هذا الترحيل مستقل ويُنشئ **الحد الأدنى فقط** الذي يحتاجه كود الإنتاج:
--   1. حاوية appeal-attachments خاصة (غير عامة) بحد 10MB ونوع مسموح يشمل
--      الصور (PNG/JPG/WEBP) والمستندات (PDF/DOC/DOCX).
--   2. سياسات storage.objects: رفع وقراءة وحذف **لمجلد صاحبه وحده**، وقراءة
--      للمسؤول المخوّل (admin.users.suspend) وحده، كلها على هذه الحاوية فقط.
--   3. aani_admin_submit_appeal(text, text): التعطيل من auth.uid()، والنص
--      والمرفق إلزاميان، والمسار يبدأ بمعرّف صاحبه، ويُتحقق من نوع الملف
--      وحجمه **من بيانات التخزين نفسها** لا من المتصفح، وطعن مفتوح واحد لكل
--      حساب (قفل الصف + منع طعن مفتوح مكرر)، وربط المرفق بالطعن نفسه، وتدقيق.
--   4. aani_admin_appeal_attachments(uuid): للمسؤول المخوّل وحده، ويُعيد
--      مرفقات الطعن المطلوب وحده (روابط موقّعة قصيرة يُنشئها العميل).
--
-- **قاعدة صارمة — الكائن الموجود مسبقاً لا يُغيَّر:** كل كائن يُنشأ فقط إن كان
-- غائباً؛ الحاوية الموجودة لا تُغيَّر إعداداتها (وحاوية عامة قائمة = انحراف
-- حقيقي يُعلن بخطأ صريح بدل تغييرها بصمت)، والسياسات لا تُعاد إن كانت موجودة.
-- الاستثناء الوحيد المُعلن: سحب تنفيذ التوقيع القديم (uuid, text, text) من
-- العملاء، لأنه يتجاوز المرفق ومنع التكرار — قرار أمني صريح هنا، لا تغيير خفي.
-- إعادة التطبيق آمنة، ولا يُلمس أي شيء آخر.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة: جداول التعطيل والطعون ودوال الإدارة القائمة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.aani_admin_suspensions') is null
     or to_regclass('public.aani_admin_appeals') is null then
    raise exception 'apply 20271201000001 (suspension tables) before 20271217000000';
  end if;
  if to_regprocedure('public._aani_admin_require(text)') is null then
    raise exception 'apply 20271201000001 (admin actions) before 20271217000000';
  end if;
  if to_regprocedure('public._aani_admin_write_audit(text, text, uuid, text, text, text, text, boolean)') is null then
    raise exception 'apply 20271201000001 (admin audit) before 20271217000000';
  end if;
  if to_regprocedure('public.aani_admin_has_permission(text)') is null then
    raise exception 'apply 20271201000000 (admin rbac) before 20271217000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) الحاوية: تُنشأ فقط إن كانت غائبة، وتبقى خاصة دائماً
-- ---------------------------------------------------------------------
do $$
declare
  v_public boolean;
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage.buckets is missing: the bucket is skipped';
    return;
  end if;

  select b.public into v_public from storage.buckets b where b.id = 'appeal-attachments';
  if found then
    if v_public then
      raise exception 'ASSERT: appeal-attachments exists as a public bucket; make it private before applying 20271217000000';
    end if;
    raise notice 'storage bucket appeal-attachments already exists: nothing was altered';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values (
    'appeal-attachments', 'appeal-attachments', false, 10485760,
    array[
      'image/png', 'image/jpeg', 'image/webp',
      'application/pdf', 'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]
  );
  raise notice 'created the private storage bucket appeal-attachments';
end
$$;

-- ---------------------------------------------------------------------
-- 2) سياسات التخزين: مجلد صاحب الجلسة وحده، والمسؤول المخوّل وحده
--    (تُنشأ فقط إن كانت غائبة، ولا تُلمس سياسة قائمة)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage.objects is missing: the storage policies are skipped';
    return;
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_appeal_attachment_insert'
  ) then
    execute $p$
      create policy aani_appeal_attachment_insert on storage.objects
        for insert to authenticated
        with check (
          bucket_id = 'appeal-attachments'
          and (storage.foldername(name))[1] = auth.uid()::text
        )
    $p$;
    raise notice 'created storage policy aani_appeal_attachment_insert';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_appeal_attachment_select_own'
  ) then
    execute $p$
      create policy aani_appeal_attachment_select_own on storage.objects
        for select to authenticated
        using (
          bucket_id = 'appeal-attachments'
          and (storage.foldername(name))[1] = auth.uid()::text
        )
    $p$;
    raise notice 'created storage policy aani_appeal_attachment_select_own';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_appeal_attachment_delete_own'
  ) then
    execute $p$
      create policy aani_appeal_attachment_delete_own on storage.objects
        for delete to authenticated
        using (
          bucket_id = 'appeal-attachments'
          and (storage.foldername(name))[1] = auth.uid()::text
        )
    $p$;
    raise notice 'created storage policy aani_appeal_attachment_delete_own';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_appeal_attachment_select_admin'
  ) then
    execute $p$
      create policy aani_appeal_attachment_select_admin on storage.objects
        for select to authenticated
        using (
          bucket_id = 'appeal-attachments'
          and public.aani_admin_has_permission('admin.users.suspend')
        )
    $p$;
    raise notice 'created storage policy aani_appeal_attachment_select_admin';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) تقديم الطعن: التعطيل من auth.uid()، والمرفق إلزامي ويُتحقق منه خادمياً
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_admin_submit_appeal(text, text)') is null then
    execute $fn$
      create function public.aani_admin_submit_appeal(
        p_reason text,
        p_attachment_path text
      )
      returns jsonb
      language plpgsql
      security definer
      set search_path = ''
      as $body$
      declare
        v_uid uuid := auth.uid();
        v_reason text := btrim(coalesce(p_reason, ''));
        v_path text := btrim(coalesce(p_attachment_path, ''));
        v_s public.aani_admin_suspensions;
        v_att jsonb;
        v_attachments jsonb;
        v_id uuid;
      begin
        if v_uid is null then
          raise exception 'auth required' using errcode = '42501';
        end if;

        -- النص: 5 أحرف على الأقل بعد إزالة كل المسافات (مطابق للواجهة).
        if length(regexp_replace(v_reason, '\s', '', 'g')) < 5 then
          raise exception 'appeal reason must be at least 5 characters' using errcode = '22023';
        end if;

        -- المرفق إلزامي: طعن بلا مستند داعم لا يُقبل.
        if v_path = '' then
          raise exception 'supporting attachment required' using errcode = '22023';
        end if;

        -- التعطيل من الهوية لا من العميل، والصـف مقفول فلا يُنشأ طعنان متزامنان.
        select * into v_s
        from public.aani_admin_suspensions
        where user_id = v_uid
          and state = 'active'
          and (end_at is null or end_at > now())
        order by start_at desc
        limit 1
        for update;

        if not found then
          raise exception 'no active suspension for this account' using errcode = '22023';
        end if;

        -- طعن مفتوح واحد لكل حساب: لا تكرار ولا طعن مفتوح مكرر.
        if exists (
          select 1 from public.aani_admin_appeals a
          where a.user_id = v_uid and a.status in ('new', 'under_review')
        ) then
          raise exception 'an appeal is already pending' using errcode = '22023';
        end if;

        -- المسار يبدأ بمعرّف صاحب الطعن وحده: لا قراءة ولا استبدال لمرفق غيره.
        if v_path !~ ('^' || v_uid::text || '/[A-Za-z0-9._-]{1,120}$') then
          raise exception 'invalid attachment path' using errcode = '22023';
        end if;

        v_att := jsonb_build_object('bucket', 'appeal-attachments', 'path', v_path);

        -- التحقق النهائي من نوع الملف وحجمه من بيانات التخزين نفسها، لا من المتصفح.
        if to_regclass('storage.objects') is not null then
          select jsonb_build_object(
            'bucket', o.bucket_id,
            'path', o.name,
            'mime', o.metadata->>'mimetype',
            'size', nullif(o.metadata->>'size', '')::bigint
          )
          into v_att
          from storage.objects o
          where o.bucket_id = 'appeal-attachments'
            and o.name = v_path
            -- owner_id نصّي في Supabase وقد يكون uuid: تُقارن كنص.
            and o.owner_id::text = v_uid::text;

          if v_att is null then
            raise exception 'attachment not found' using errcode = '22023';
          end if;
          if coalesce(v_att->>'mime', '') not in (
            'image/png', 'image/jpeg', 'image/webp',
            'application/pdf', 'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          ) then
            raise exception 'unsupported attachment type' using errcode = '22023';
          end if;
          if coalesce((v_att->>'size')::bigint, 0) <= 0
             or (v_att->>'size')::bigint > 10485760 then
            raise exception 'attachment must be between 1 byte and 10 MB' using errcode = '22023';
          end if;
        end if;

        v_attachments := jsonb_build_array(v_att || jsonb_build_object('uploaded_by', v_uid));

        insert into public.aani_admin_appeals (suspension_id, user_id, status, reason, notes, attachments)
        values (v_s.id, v_uid, 'new', v_reason, null, v_attachments)
        returning id into v_id;

        perform public._aani_admin_write_audit(
          'submit_appeal', 'suspension', v_s.id, v_reason, 'ok', 'appeal', v_id::text, false);

        return jsonb_build_object('ok', true, 'appeal_id', v_id, 'status', 'new');
      end;
      $body$
    $fn$;
    raise notice 'created public.aani_admin_submit_appeal(text, text)';
  end if;
end
$$;

revoke all on function public.aani_admin_submit_appeal(text, text) from public, anon;
grant execute on function public.aani_admin_submit_appeal(text, text) to authenticated;

-- التوقيع القديم (uuid, text, text) يتجاوز المرفق ومنع التكرار: يُسحب تنفيذه من
-- العملاء صراحةً (قرار أمني معلن)، ولا يُحذف كائن قائم.
do $$
begin
  if to_regprocedure('public.aani_admin_submit_appeal(uuid, text, text)') is not null then
    execute 'revoke execute on function public.aani_admin_submit_appeal(uuid, text, text) from public, anon, authenticated';
    raise notice 'revoked the legacy submit_appeal(uuid, text, text) from clients';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) مرفقات طعن واحد: للمسؤول المخوّل وحده، وطعن محدَّد وحده
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_admin_appeal_attachments(uuid)') is null then
    execute $fn$
      create function public.aani_admin_appeal_attachments(p_appeal_id uuid)
      returns jsonb
      language plpgsql
      stable
      security definer
      set search_path = ''
      as $body$
      declare
        v_attachments jsonb;
      begin
        perform public._aani_admin_require('admin.users.suspend');

        select a.attachments into v_attachments
        from public.aani_admin_appeals a
        where a.id = p_appeal_id;

        if not found then
          raise exception 'appeal not found' using errcode = 'P0002';
        end if;

        return coalesce(v_attachments, '[]'::jsonb);
      end;
      $body$
    $fn$;
    raise notice 'created public.aani_admin_appeal_attachments(uuid)';
  end if;
end
$$;

revoke all on function public.aani_admin_appeal_attachments(uuid) from public, anon;
grant execute on function public.aani_admin_appeal_attachments(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 5) تحقق داخلي: العقد والصلاحيات والحاوية والسياسات (فحص فقط، لا تعديل)
-- ---------------------------------------------------------------------
do $$
declare
  v_submit oid := to_regprocedure('public.aani_admin_submit_appeal(text, text)');
  v_attach oid := to_regprocedure('public.aani_admin_appeal_attachments(uuid)');
  v_proc record;
  v_rls boolean;
  v_limit bigint;
begin
  if v_submit is null or v_attach is null then
    raise exception 'ASSERT: the appeal delivery functions were not created';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = v_submit;
  if v_proc.prosecdef is not true or v_proc.provolatile <> 'v' then
    raise exception 'ASSERT: submit_appeal must be SECURITY DEFINER and VOLATILE';
  end if;
  if v_proc.prorettype <> 'jsonb'::regtype then
    raise exception 'ASSERT: submit_appeal must return jsonb';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: submit_appeal must pin search_path to an empty value';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype
    into v_proc
  from pg_proc as proc
  where proc.oid = v_attach;
  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: appeal_attachments must be SECURITY DEFINER and STABLE';
  end if;
  if v_proc.prorettype <> 'jsonb'::regtype then
    raise exception 'ASSERT: appeal_attachments must return jsonb';
  end if;

  if has_function_privilege('anon', 'public.aani_admin_submit_appeal(text, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_admin_appeal_attachments(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the appeal delivery functions';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_submit_appeal(text, text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.aani_admin_appeal_attachments(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the appeal delivery functions';
  end if;
  if to_regprocedure('public.aani_admin_submit_appeal(uuid, text, text)') is not null
     and (
       has_function_privilege('authenticated', 'public.aani_admin_submit_appeal(uuid, text, text)', 'EXECUTE')
       or has_function_privilege('anon', 'public.aani_admin_submit_appeal(uuid, text, text)', 'EXECUTE')
     ) then
    raise exception 'ASSERT: the legacy submit_appeal(uuid, text, text) must not stay client-callable';
  end if;

  if to_regclass('storage.buckets') is not null then
    if not exists (
      select 1 from storage.buckets b
      where b.id = 'appeal-attachments' and b.public is false
    ) then
      raise exception 'ASSERT: the appeal-attachments bucket must exist and stay private';
    end if;
    select b.file_size_limit into v_limit
    from storage.buckets b where b.id = 'appeal-attachments';
    if v_limit is not null and v_limit > 10485760 then
      raise exception 'ASSERT: the appeal-attachments bucket limit must not exceed 10 MB';
    end if;
  end if;

  if to_regclass('storage.objects') is not null then
    select c.relrowsecurity into v_rls
    from pg_class c where c.oid = 'storage.objects'::regclass;
    if v_rls is not true then
      raise exception 'ASSERT: the storage policies need RLS on storage.objects';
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
      raise exception 'ASSERT: the four appeal attachment policies are missing';
    end if;
    if exists (
      select 1 from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and policyname like 'aani_appeal_attachment_%'
        -- سياسة الإدراج بلا qual لها with_check، فتُفحص السياستان معاً.
        and coalesce(qual, '') || coalesce(with_check, '') not ilike '%appeal-attachments%'
    ) then
      raise exception 'ASSERT: an appeal attachment policy must stay scoped to its bucket';
    end if;
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
