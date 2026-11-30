-- =====================================================================
-- Aani Social — إصلاح إخفاء الهوية: display_name غير قابل لـNULL
-- الإصدار: 20271204000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271201000005 (aani_admin_delete_user) و20271201000001 (التدقيق).
--
-- المشكلة: `aani_admin_delete_user` تضبط `display_name = null`، والعمود في
-- الإنتاج `display_name text not null default 'New member'` (schema.sql، السطر
-- 22/60)، فتفشل المرحلة الأولى من الحذف بـ23502 قبل إخفاء الهوية والتدقيق
-- والتعطيل — أي أن الحذف لا يعمل أصلاً على حساب له display_name.
--
-- الإصلاح: نفس الدالة بنفس الخطوات والرسائل وتوقيع الصلاحية، ويُضبط
-- `display_name = 'New member'` — قيمة العمود الافتراضية نفسها: غير شخصية
-- (لا تُبقي الاسم)، ومتوافقة مع NOT NULL وأي قيد يمرّ عليه الافتراضي.
--
-- ما لا يفعله هذا الملف:
--   * لا يغيّر المرحلة الثانية aani_admin_delete_user_finalize.
--   * لا يغيّر التوثيق (verify/unverify) ولا التعطيل (suspend/reinstate).
--   * لا يغيّر RBAC ولا الحسابات المحمية ولا المالية/الرسمية.
--   * لا يغيّر الجداول أو المشغّلات أو RLS أو أي منح آخر.
-- إعادة التطبيق آمنة: create or replace بنفس الاسم والتوقيع.

begin;

-- 0) شرط مسبق واضح بدل فشل غامض.
do $$
begin
  if to_regprocedure('public.aani_admin_delete_user(uuid,text,text)') is null then
    raise exception 'apply 20271201000005 before 20271204000000';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'display_name'
  ) then
    raise exception 'public.profiles.display_name must exist before 20271204000000';
  end if;
end $$;

-- 1) نفس دالة الحذف، مع display_name بقيمة غير فارغة متوافقة مع NOT NULL.
create or replace function public.aani_admin_delete_user(
  p_user_id uuid,
  p_confirm text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_username text;
  v_tombstone text;
  v_profile jsonb;
begin
  perform public._aani_admin_require('admin.users.delete');

  if p_user_id is null then
    raise exception 'target user required' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'cannot delete self' using errcode = '22023';
  end if;
  if public._aani_admin_is_protected(p_user_id) then
    raise exception 'target account is protected' using errcode = '42501';
  end if;
  -- عبارة التأكيد الحرفية: لا حذف بلا تأكيد صريح مطابق.
  if coalesce(p_confirm, '') <> 'DELETE_ACCOUNT' then
    raise exception 'confirmation phrase mismatch' using errcode = '22023';
  end if;

  select to_jsonb(p) into v_profile from public.profiles p where p.id = p_user_id for update;
  if v_profile is null then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
  v_old_username := v_profile ->> 'username';

  -- اسم بديل فريد وصالح وفق قيد profiles_username_format_check
  -- (md5 يتجنّب تصادم الحسابات التي تشترك في أول معرّفاتها).
  v_tombstone := 'deleted_' || substr(md5(p_user_id::text), 1, 16);

  -- إخفاء الهوية: لا اسم ولا وسائط ولا بيانات شخصية. الوسائط القديمة تُدرج في
  -- طابور الحذف عبر المشغّل القائم (aani_queue_media_if_replaced).
  -- display_name غير قابل لـNULL في الإنتاج، و'New member' هو افتراضي العمود
  -- نفسه: يُبقي NOT NULL ولا يُبقي أي اسم شخصي.
  update public.profiles
    set username = v_tombstone,
        full_name = '',
        display_name = 'New member',
        avatar_url = null,
        cover_url = null,
        bio = '',
        city = null,
        location = null,
        fcm_token = null,
        is_private = true,
        is_nearby_visible = false,
        is_verified = false,
        is_deactivated = true,
        updated_at = now()
    where id = p_user_id;

  -- تعطيل دائم: كل الكتابات الاجتماعية تُرفض بالمشغّلات، وتظهر شاشة التعطيل.
  -- إعادة المحاولة آمنة: لا تُضاف تعطيلات مكرّرة إن كان هناك تعطيل فعّال.
  insert into public.aani_admin_suspensions (user_id, state, end_at, reason, admin_id)
  select p_user_id, 'active', null,
         coalesce(nullif(btrim(p_reason), ''), 'admin deletion'), auth.uid()
  where not exists (
    select 1 from public.aani_admin_suspensions s
    where s.user_id = p_user_id and s.state = 'active'
  );

  perform public._aani_admin_write_audit(
    'delete_user', 'user', p_user_id,
    coalesce(nullif(btrim(p_reason), ''), 'admin deletion'), 'ok',
    'phase', 'anonymized', true);

  return jsonb_build_object(
    'ok', true,
    'user_id', p_user_id,
    'previous_username', v_old_username,
    'phase', 'anonymized',
    'pending_auth_deletion', true
  );
end;
$$;

-- 2) نفس منح التنفيذ: authenticated وحده (كما في 20271201000005).
revoke all on function public.aani_admin_delete_user(uuid, text, text) from public, anon;
grant execute on function public.aani_admin_delete_user(uuid, text, text) to authenticated;

-- تغيّر نص الدالة: يُطلب من PostgREST إعادة تحميل المخطط.
notify pgrst, 'reload schema';

commit;
