begin;

-- =====================================================================
-- 20271215000000 — إعادة public.aani_can_read_media_object_gated() وحدها
--
-- السبب الجذري لاختفاء صور وفيديوهات المنشورات في الإنتاج:
-- `artifacts/api-server/src/routes/imagekitSign.ts` يطلب توقيع الرابط من مسار
-- `/api/media/imagekit-sign` بعد فحص `POST /rest/v1/rpc/<media decision>`،
-- والاسم الذي يستدعيه هو `aani_can_read_media_object_gated` (انظر
-- `MEDIA_ACCESS_RPC` في المسار). فحص الإنتاج أظهر وجود
-- `aani_can_read_media_object` وغياب الدالة المبوَّبة: الترحيل
-- 20271210000000 الذي يعرّفها مُعلَّم «للمراجعة فقط» ولم يُطبَّق على الإنتاج.
-- فكان PostgREST يردّ 404/PGRST202، والمسار يعتبر ذلك رفضاً (fail-closed)
-- فيردّ 403 على كل رابط، فتختفي الصور والفيديوهات في التطبيق كأنها غير موجودة.
--
-- هذا الترحيل ترحيل مستقل جديد (لا يعيد تعريف 20271210000000 ولا يلمسه)،
-- ولا يغيّر سياسات التخزين ولا الترحيلات القديمة:
--   * يُنشئ الدالة المبوَّبة بعقدها الصحيح: boolean، plpgsql، STABLE،
--     SECURITY DEFINER، search_path = ''، معرّف text واحد.
--   * تفحص حالة الحساب أولاً: بلا جلسة (auth.uid() = null) ⇒ false،
--     والحساب المعطّل ⇒ false، قبل أي قرار قراءة.
--   * ثم تفوّض القرار كاملاً إلى الدالة الأصلية `aani_can_read_media_object`:
--     الملكية والخصوصية والمتابعة والستوري والمحادثة والصوت والمرفقات تبقى
--     قرار الدالة الأصلية وحده — لا قاعدة بديلة هنا.
--   * الصلاحيات: revoke من public و anon، وgrant لـauthenticated فقط (نفس
--     عقد الدالة الأصلية، وRLS يحتاجها للمستخدم المسجّل).
--   * تحقق داخلي عند التطبيق، وإعادة التطبيق آمنة (create or replace).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة: لا يُعاد تعريف دالة أمنية مشتركة هنا
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_can_read_media_object(text)') is null then
    raise exception 'apply the media decision migrations (20270206000000/20270207000000/20270208000000) before 20271215000000';
  end if;
  if to_regprocedure('public.aani_current_account_suspended()') is null then
    raise exception 'apply 20271206000000 or 20271214000000 before 20271215000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) البوابة: فحص الحساب أولاً، ثم قرار الدالة الأصلية وحده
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
begin
  -- بلا جلسة: لا قراءة موقّعة لأي ملف.
  if v_viewer is null then
    return false;
  end if;

  -- الحساب المعطّل: لا وسائط مجتمع مهما كان قرار الدالة الأصلية.
  if public.aani_current_account_suspended() then
    return false;
  end if;

  -- القرار كله للدالة الأصلية: ملفات المستخدم الظاهرة، وملفات المتابَعين،
  -- والستوري والتفاعلات، ووسائط المحادثات. الملفات الخاصة وملفات الآخرين
  -- تبقى مرفوضة بقرارها، ولا تُقرأ هنا بلا إذن.
  return coalesce(public.aani_can_read_media_object(p_object_name), false);
end;
$$;

comment on function public.aani_can_read_media_object_gated(text) is
  'بوابة قراءة وسائط المجتمع: false بلا جلسة أو لحساب معطّل، وإلا قرار aani_can_read_media_object نفسه. تستخدمها سياسات التخزين ومسار توقيع ImageKit.';

-- ---------------------------------------------------------------------
-- 2) الصلاحيات: مستخدم مسجّل فقط، كما في الدالة الأصلية
-- ---------------------------------------------------------------------
revoke all on function public.aani_can_read_media_object_gated(text) from public, anon, authenticated;
grant execute on function public.aani_can_read_media_object_gated(text) to authenticated;

-- ---------------------------------------------------------------------
-- 3) تحقق داخلي: العقد والتفويض، والدالة الأصلية لم تُمسّ
-- ---------------------------------------------------------------------
do $$
declare
  v_oid oid := to_regprocedure('public.aani_can_read_media_object_gated(text)');
  v_proc record;
  v_source text;
begin
  if v_oid is null then
    raise exception 'ASSERT: public.aani_can_read_media_object_gated() was not created';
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
    raise exception 'ASSERT: the media gate must delegate the read decision to the existing function';
  end if;
  if position('if v_viewer is null' in v_source) = 0 then
    raise exception 'ASSERT: the media gate must refuse a read without a session';
  end if;

  if has_function_privilege('anon', 'public.aani_can_read_media_object_gated(text)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the media gate';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_can_read_media_object_gated(text)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the media gate for RLS and signed URLs';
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

  -- الدالة الأصلية كما هي: موجودة بالعقد، ولم تُعَد كتابتها لتنادي البوابة
  -- (منع أي حلقة أو تحويل قرار القراءة).
  select proc.prosrc into v_source
  from pg_proc as proc
  where proc.oid = 'public.aani_can_read_media_object(text)'::regprocedure;
  if v_source is null then
    raise exception 'ASSERT: the original media decision disappeared';
  end if;
  if v_source like '%aani_can_read_media_object_gated%' then
    raise exception 'ASSERT: the original media decision must not be rewritten to call the gate';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
