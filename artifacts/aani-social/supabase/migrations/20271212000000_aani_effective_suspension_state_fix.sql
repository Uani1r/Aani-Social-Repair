-- =====================================================================
-- Aani Social — تصحيح: التعطيل الفعّال يُقدَّم على صف منتهٍ أحدث
-- الإصدار: 20271212000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- العطب الذي يُصلحه (أثبته aani_admin_suspension_appeals.test.sql §13):
--   `aani_admin_effective_suspension_state(uuid)` كانت تقرأ **أحدث صف** وحده
--   بترتيب `start_at` ثم تشتق منه الحالة. فحساب عليه تعطيل مؤقت منتهٍ (أحدث)
--   وتعطيل فعّال أقدم كان يُقرأ «expired»: تعرض لوحة الإدارة «انتهت مدة
--   التعطيل» والحساب معطّل فعلاً، وتُعيد قرارات الطعن `suspension_state`
--   مضلِّلاً بعد قبول طعن يبقى معه تعطيل آخر.
--
--   الحارس نفسه `aani_admin_is_suspended(uuid)` لم يكن مصاباً: يستخدم
--   `exists` على كل الصفوف، فالحجب (الكتابة، قراءة المحتوى، قراءة الملف العام،
--   رفع الوسائط، ودوال SECURITY DEFINER المغلَّفة) بقي كما هو. العطب في
--   تسمية الحالة وحدها، وهي تُضلّل المسؤول ونتيجة القبول، فتُصلح هنا.
--
-- الإصلاح: يُرتَّب التعطيل الفعّال (state = 'active' و end_at غائب أو مستقبلي)
-- قبل غيره، ثم الأحدث `start_at`. وبلا تعطيل فعّال تُعاد حالة أحدث صف كما كانت
-- (expired / reinstated / revoked)، وبلا صفوف 'none'.
begin;

do $$
begin
  if to_regprocedure('public.aani_admin_effective_suspension_state(uuid)') is null then
    raise exception 'apply 20271206000000 before 20271212000000';
  end if;
  if to_regclass('public.aani_admin_suspensions') is null then
    raise exception 'apply 20271201000001 before 20271212000000';
  end if;
end
$$;

create or replace function public.aani_admin_effective_suspension_state(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when s.state = 'active' and (s.end_at is null or s.end_at > now()) then 'active'
      when s.state = 'active' then 'expired'
      else s.state
    end
    from public.aani_admin_suspensions s
    where s.user_id = p_user_id
    order by
      -- الفعّال أولاً: صف منتهٍ أحدث لا يخفي تعطيلاً قائماً.
      case when s.state = 'active' and (s.end_at is null or s.end_at > now()) then 0 else 1 end,
      s.start_at desc
    limit 1
  ), 'none');
$$;

-- نفس الصلاحيات: دالة داخلية، لا مسار عميل لها إطلاقاً.
revoke all on function public.aani_admin_effective_suspension_state(uuid)
  from public, anon, authenticated;

-- التحقق: الشكل الجديد مقروء من الدالة نفسها، وحساب بلا صفوف يقرأ 'none'.
do $$
declare
  v_result text;
  v_source text;
begin
  if not exists (
    select 1
    from pg_proc as proc
    join pg_namespace as namespace on namespace.oid = proc.pronamespace
    where namespace.nspname = 'public'
      and proc.proname = 'aani_admin_effective_suspension_state'
      and proc.prosecdef
      and proc.provolatile = 's'
      -- search_path مثبَّت على سلسلة فارغة (الصيغتان المقبولتان في proconfig).
      and coalesce(array_to_string(proc.proconfig, ','), '') ~ '^search_path=(""|)$'
  ) then
    raise exception 'ASSERT: the effective state helper must stay a definer, stable, empty-search_path function';
  end if;

  v_source := pg_get_functiondef(
    to_regprocedure('public.aani_admin_effective_suspension_state(uuid)')
  );
  if position('end_at > now()' in v_source) = 0 then
    raise exception 'ASSERT: the effective suspension must be time-aware';
  end if;

  -- حساب بلا تعطيل: 'none' (لا صفوف تعني لا تعطيل).
  v_result := public.aani_admin_effective_suspension_state(
    'a0000000-0000-0000-0000-0000000000ff'
  );
  if v_result <> 'none' then
    raise exception 'ASSERT: an account without suspensions must read none, got %', v_result;
  end if;
end
$$;

commit;
