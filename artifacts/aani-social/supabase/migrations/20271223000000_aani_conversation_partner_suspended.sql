-- =====================================================================
-- Aani Social — حالة شريك المحادثة (لإخفاء الكتابة والإرسال في الواجهة)
-- الإصدار: 20271223000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271219000000 (aani_account_is_hidden).
--
-- الحاجة: الإرسال إلى حساب معطّل يُرفض خادمياً (42501 في 20271219000000)،
-- لكن الواجهة لا تعرف أن الشريك معطّل قبل الإرسال، فتُظهر صندوق الكتابة
-- وزر الإرسال ثم يفشل الطلب بلا تفسير. هذه الدالة تعطي الواجهة **حكماً
-- واحداً محدوداً**: هل شريكي في محادثة قائمة معطّل الآن؟
--
-- الحدود (لا استعلام عن أي حساب):
--   * بلا جلسة، أو بلا معرّف، أو معرّف المستدعي نفسه ⇒ false.
--   * بلا رسالة قائمة بين الطرفين (أي اتجاه) ⇒ false: لا يُكشف تعطيل
--     غريب، ولا يُستعلم عن حساب لمحادثته معك.
--   * بعد وجود المحادثة ⇒ حالة التعطيل الفعلية بأمانة (aani_account_is_hidden).
--   * SECURITY DEFINER + STABLE + search_path = ''، وتُمنح لـauthenticated
--     وحدها (لا anon ولا PUBLIC). لا تُعيد سوى Boolean، ولا سبب ولا تواريخ.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_account_is_hidden(uuid)') is null then
    raise exception 'apply 20271219000000 (suspension helper) before 20271223000000';
  end if;
  if to_regclass('public.messages') is null then
    raise exception 'apply the social features migrations (public.messages) before 20271223000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) الحكم المحدود: شريك محادثة قائمة معطّل الآن؟
-- ---------------------------------------------------------------------
create or replace function public.aani_conversation_partner_suspended(p_partner_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_viewer uuid := auth.uid();
begin
  -- بلا جلسة أو بلا شريك أو مع النفس: لا حكم، ولا مساس بأي حساب.
  if v_viewer is null or p_partner_id is null or p_partner_id = v_viewer then
    return false;
  end if;

  -- بلا رسالة قائمة بين الطرفين (أي اتجاه) لا يُكشف تعطيل صاحبها.
  if not exists (
    select 1
    from public.messages as message
    where (message.sender_id = v_viewer and message.recipient_id = p_partner_id)
       or (message.sender_id = p_partner_id and message.recipient_id = v_viewer)
  ) then
    return false;
  end if;

  -- الحكم الوحيد: التعطيل الفعّال وفق توقيت قاعدة البيانات (نفس المساعد).
  return coalesce(public.aani_account_is_hidden(p_partner_id), false);
end;
$$;

comment on function public.aani_conversation_partner_suspended(uuid) is
  'هل شريك محادثة قائمة (بين المستدعي وهذا المعرّف) معطّل فعّالاً الآن؟ Boolean للواجهة فقط: تخفي صندوق الكتابة والإرسال وتُظهر «هذا الحساب معطّل». لا تكشف تعطيل من لا محادثة معك، ولا السبب ولا المدة.';

revoke all on function public.aani_conversation_partner_suspended(uuid)
  from public, anon, authenticated;
grant execute on function public.aani_conversation_partner_suspended(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 2) تحقق داخلي: العقد والحدود والصلاحيات
-- ---------------------------------------------------------------------
do $$
declare
  v_oid oid := to_regprocedure('public.aani_conversation_partner_suspended(uuid)');
  v_proc record;
  v_source text;
begin
  if v_oid is null then
    raise exception 'ASSERT: the partner suspension function was not created';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig, proc.prosrc
    into v_proc
  from pg_proc as proc
  where proc.oid = v_oid;

  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: the partner suspension function must be definer and stable';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: the partner suspension function must return boolean';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: the partner suspension function must pin search_path';
  end if;

  v_source := lower(coalesce(v_proc.prosrc, ''));
  if position('auth.uid()' in v_source) = 0 then
    raise exception 'ASSERT: the function must read the session user';
  end if;
  if position('from public.messages' in v_source) = 0 then
    raise exception 'ASSERT: the function must require an existing conversation';
  end if;
  if position('aani_account_is_hidden' in v_source) = 0 then
    raise exception 'ASSERT: the function must forward to the suspension helper';
  end if;
  if position('p_partner_id = v_viewer' in v_source) = 0 then
    raise exception 'ASSERT: the function must refuse the session user itself';
  end if;
  -- لا كشف لسبب أو تاريخ أو صف تعطيل: Boolean فقط.
  if position('aani_admin_suspensions' in v_source) > 0 then
    raise exception 'ASSERT: the function must not read the suspension rows directly';
  end if;

  if has_function_privilege('anon', 'public.aani_conversation_partner_suspended(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the partner suspension function';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_conversation_partner_suspended(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the partner suspension function';
  end if;
  if exists (
    select 1
    from pg_proc as proc,
         aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = v_oid
      and acl.privilege_type = 'EXECUTE'
      and acl.grantee = 0
  ) then
    raise exception 'ASSERT: PUBLIC must not execute the partner suspension function';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- تحقق يدوي اختياري بعد التطبيق (قراءة فقط، لا يُنفَّذ هنا):
--
-- 1) شريك بمحادثة قائمة ومُعطّل: select public.aani_conversation_partner_suspended(
--    '<suspended_partner_id>');   -- true
-- 2) حساب بلا محادثة (ولو كان معطّلاً): false — لا استعلام عن الغرباء.
-- 3) الحساب النشط: false، ويبقى الإرسال والإرسال الجماعي كما هو.
-- =====================================================================
