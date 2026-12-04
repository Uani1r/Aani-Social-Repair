-- =====================================================================
-- Aani Social — منع قراءة وسائط الحساب المعطّل (الصور والفيديو والمرفقات)
-- الإصدار: 20271221000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271215000000 (بوابة قراءة الوسائط) و20271219000000
-- (aani_account_is_hidden) و20270207000000 (aani_media_owner_id).
--
-- الفجوة: البوابة كانت تحجب الحساب المعطّل **نفسه** عن الوسائط فقط
-- (aani_current_account_suspended)، ولا تفحص **صاحب الملف**: فصوره وفيديوهاته
-- ومرفقاته (منشور/ريل/قصة/أبرز قصة/تعليق/صوت/صورة ملف) كانت تُوقَّع وتُقرأ
-- من أي مستخدم نشط، في مسار التخزين (/storage/v1/object/sign) وفي مسار
-- ImageKit (/api/media/imagekit-sign) على السواء — لأن كليهما يمرّان على هذه
-- البوابة نفسها.
--
-- الإصلاح: شرط واحد يُضاف بعد فحص الحساب وقبل قرار الدالة الأصلية:
--   * صاحب الملف يُقرأ من مسار التخزين بـaani_media_owner_id (المسارات
--     التي لا تحمل معرّف صاحب لا تُنسب إلى أحد: لا خطأ ولا حجب).
--   * إن كان صاحبه معطّلاً فعّالاً (aani_account_is_hidden) ⇒ false،
--     فلا قراءة ولا توقيع لأي ملف له، ومنهم صورة ملفه وغلافه.
--   * القرار الخاص (ملكية/خصوصية/متابعة/ستوري/محادثة/إشعار) يبقى للدالة
--     الأصلية وحدها، ولم تُعَد كتابتها ولا تنادي البوابة.
--
-- ما لا يلمسه هذا الترحيل: عقد البوابة وصلاحياتها (authenticated فقط)،
-- وسياسات التخزين (20271210000000 كما هي)، ووسائط المحادثات القديمة تبقى
-- مقروءة بأطرافها وفق قرار الدالة الأصلية حين لا يكون صاحبها معطّلاً —
-- والحجب هنا على صاحب الملف لا على قارئه (قارئه المعطّل محجوب أصلاً).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة صريحة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_can_read_media_object_gated(text)') is null then
    raise exception 'apply 20271215000000 (media read gate) before 20271221000000';
  end if;
  if to_regprocedure('public.aani_media_owner_id(text)') is null then
    raise exception 'apply 20270207000000 (media owner id) before 20271221000000';
  end if;
  if to_regprocedure('public.aani_account_is_hidden(uuid)') is null then
    raise exception 'apply 20271219000000 (suspension helper) before 20271221000000';
  end if;
  if to_regprocedure('public.aani_current_account_suspended()') is null then
    raise exception 'apply 20271206000000 (viewer suspension) before 20271221000000';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) البوابة: قارئ معطّل ⇒ false، ثم صاحب ملف معطّل ⇒ false، ثم القرار
--    نفس التوقيع ونفس العقد (definer / stable / search_path = '').
-- ---------------------------------------------------------------------
create or replace function public.aani_can_read_media_object_gated(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_viewer uuid := auth.uid();
  v_owner text;
begin
  -- بلا جلسة: لا قراءة ولا توقيع لأي ملف (fail-closed).
  if v_viewer is null then
    return false;
  end if;

  -- الحساب المعطّل: لا وسائط مجتمع مهما كان قرار الدالة الأصلية.
  if public.aani_current_account_suspended() then
    return false;
  end if;

  -- صاحب الملف المعطّل: لا وسائط له لأي مستدعٍ، قبل أي قرار قراءة.
  -- المسارات التي لا تحمل معرّف صاحب صحيح (NULL) لا تُحجب بهذا الشرط.
  v_owner := public.aani_media_owner_id(p_object_name);
  if v_owner ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and public.aani_account_is_hidden(v_owner::uuid) then
    return false;
  end if;

  -- القرار كله للدالة الأصلية: الملكية والخصوصية والمتابعة والستوري
  -- والمحادثة والأصوات والمرفقات — لا قاعدة بديلة هنا.
  return coalesce(public.aani_can_read_media_object(p_object_name), false);
end;
$$;

revoke all on function public.aani_can_read_media_object_gated(text)
  from public, anon, authenticated;
grant execute on function public.aani_can_read_media_object_gated(text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 2) تحقق داخلي: العقد والترتيب والصلاحيات، والدالة الأصلية لم تُمسّ
-- ---------------------------------------------------------------------
do $$
declare
  v_oid oid := to_regprocedure('public.aani_can_read_media_object_gated(text)');
  v_proc record;
  v_source text;
  v_original text;
  v_session integer;
  v_viewer integer;
  v_owner integer;
  v_decision integer;
begin
  if v_oid is null then
    raise exception 'ASSERT: the media gate was not created';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig, proc.prosrc
    into v_proc
  from pg_proc as proc
  where proc.oid = v_oid;

  if v_proc.prosecdef is not true then
    raise exception 'ASSERT: the media gate must stay SECURITY DEFINER';
  end if;
  if v_proc.provolatile <> 's' then
    raise exception 'ASSERT: the media gate must stay STABLE';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: the media gate must return boolean';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: the media gate must pin search_path';
  end if;

  v_source := lower(coalesce(v_proc.prosrc, ''));
  if position('auth.uid()' in v_source) = 0 then
    raise exception 'ASSERT: the media gate must read the session user';
  end if;

  -- الترتيب: الجلسة ← حساب القارئ ← صاحب الملف ← القرار.
  v_session := position('if v_viewer is null' in v_source);
  v_viewer := position('aani_current_account_suspended' in v_source);
  v_owner := position('aani_media_owner_id' in v_source);
  v_decision := position('aani_can_read_media_object(p_object_name)' in v_source);

  if v_session = 0 or v_viewer = 0 or v_owner = 0 or v_decision = 0 then
    raise exception 'ASSERT: the media gate lost one of its four checks';
  end if;
  if not (v_session < v_viewer and v_viewer < v_owner and v_owner < v_decision) then
    raise exception 'ASSERT: the media gate checks are out of order (%/%)', v_owner, v_decision;
  end if;
  if position('aani_account_is_hidden' in v_source) = 0 then
    raise exception 'ASSERT: the media gate must check the object owner suspension';
  end if;
  if position('aani_media_owner_id(text)' in v_source) > 0 then
    raise exception 'ASSERT: the media gate must not call the owner helper by signature';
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
         aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = v_oid
      and acl.privilege_type = 'EXECUTE'
      and acl.grantee = 0
  ) then
    raise exception 'ASSERT: PUBLIC must not execute the media gate';
  end if;

  select proc.prosrc into v_original
  from pg_proc as proc
  where proc.oid = 'public.aani_can_read_media_object(text)'::regprocedure;

  if coalesce(v_original, '') = '' then
    raise exception 'ASSERT: the original media decision is missing';
  end if;
  if v_original like '%aani_can_read_media_object_gated%' then
    raise exception 'ASSERT: the original media decision must not call the gate';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- تحقق يدوي اختياري بعد التطبيق (قراءة فقط، لا يُنفَّذ هنا):
--
-- 1) بصفتك مستخدماً نشطاً، اطلب توقيعاً لملف صاحبه معطّل: 403 من المسار.
--    select public.aani_can_read_media_object_gated(
--      '<endpoint>/aani/<suspended_user_id>/posts/cover.jpg');
--
-- 2) الصف نفسه في storage.objects يُقرأ بالحارس: صف الملف يختفي لقارئ نشط.
-- 3) بعد انتهاء التعطيل أو رفعه يعود الملف مقروءاً فوراً (لا نسخ ولا حذف).
-- =====================================================================
