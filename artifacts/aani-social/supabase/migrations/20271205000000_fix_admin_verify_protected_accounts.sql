-- =====================================================================
-- Aani Social — توثيق الحسابات المحمية: إزالة مانع الهدف فقط
-- الإصدار: 20271205000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271201000005 (aani_admin_verify_user/unverify_user و
-- _aani_admin_set_verification) و20271201000001 (التدقيق).
--
-- المشكلة: `_aani_admin_set_verification` ترفض أي حساب موجود في
-- aani_admin_accounts بـ42501 «protected account: verification changes require
-- an approved policy»، فيتعذّر توثيق الحساب الإداري أو المالي أو الرسمي أو حساب
-- المسؤول نفسه من اللوحة، مع أن قرار التوثيق صلاحية إدارية (`admin.users.manage`).
--
-- الإصلاح: إزالة فحص حماية *الهدف* من مسار التوثيق وحده، والسماح للمسؤول الذي
-- تجاوز `_aani_admin_require('admin.users.manage')` بتوثيق أو إلغاء توثيق أي حساب.
-- سبب العميل غير مطلوب: القيمة الافتراضية الآمنة 'قرار إداري' تُستخدم إن غاب
-- السبب أو كان فارغاً/NULL، وهي نفسها التي تُكتب في التدقيق.
--
-- ما لا يفعله هذا الملف:
--   * لا يغيّر `_aani_admin_is_protected` نفسها، فالحذف والتعطيل يبقيان يرفضان
--     الحسابات المحمية كما هما.
--   * لا يغيّر aani_admin_delete_user ولا suspend/reinstate ولا finalize.
--   * لا يغيّر aani_guard_verified_flag، ولا يمنح العميل أي كتابة على is_verified.
--   * لا يغيّر التوقيع ولا نوع الإرجاع ولا منح EXECUTE.
-- إعادة التطبيق آمنة: create or replace.

begin;

-- 0) شرط مسبق واضح بدل فشل غامض.
do $$
begin
  if to_regprocedure('public._aani_admin_set_verification(uuid,boolean,text)') is null
     or to_regprocedure('public.aani_admin_verify_user(uuid,text)') is null
     or to_regprocedure('public.aani_admin_unverify_user(uuid,text)') is null then
    raise exception 'apply 20271201000005 before 20271205000000';
  end if;
  if to_regclass('public.aani_admin_audit_log') is null then
    raise exception 'public.aani_admin_audit_log must exist before 20271205000000';
  end if;
end $$;

-- 1) نفس الدالة والتوقيع، بلا فحص حماية الهدف، وبسبب افتراضي آمن.
create or replace function public._aani_admin_set_verification(
  p_user_id uuid,
  p_verified boolean,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old boolean;
  v_changed boolean := false;
  v_action text := case when p_verified then 'verify_user' else 'unverify_user' end;
  v_reason text := coalesce(nullif(btrim(p_reason), ''), 'قرار إداري');
begin
  perform public._aani_admin_require('admin.users.manage');

  if p_user_id is null then
    raise exception 'target user required' using errcode = '22023';
  end if;

  select p.is_verified into v_old from public.profiles p where p.id = p_user_id for update;
  if not found then
    raise exception 'user not found' using errcode = 'P0002';
  end if;

  if v_old is distinct from p_verified then
    update public.profiles set is_verified = p_verified where id = p_user_id;
    v_changed := true;
  end if;

  -- كل عملية تُسجَّل، بما فيها التكرار الذي لا يغيّر الحالة (changed=false).
  perform public._aani_admin_write_audit(
    v_action, 'user', p_user_id, v_reason, 'ok', 'changed',
    case when v_changed then 'true' else 'false' end, true);

  return jsonb_build_object(
    'ok', true,
    'user_id', p_user_id,
    'verified', p_verified,
    'changed', v_changed
  );
end;
$$;

-- 2) المنح كما هي: الدالة الداخلية ليست قابلة للتنفيذ من أي دور عميل،
--    والغلافان verify/unverify يبقيان لـauthenticated كما في 20271201000005.
revoke all on function public._aani_admin_set_verification(uuid, boolean, text)
  from public, anon, authenticated;
revoke all on function public.aani_admin_verify_user(uuid, text) from public, anon;
revoke all on function public.aani_admin_unverify_user(uuid, text) from public, anon;
grant execute on function public.aani_admin_verify_user(uuid, text) to authenticated;
grant execute on function public.aani_admin_unverify_user(uuid, text) to authenticated;

-- تغيّر نص الدالة: يُطلب من PostgREST إعادة تحميل المخطط.
notify pgrst, 'reload schema';

commit;
