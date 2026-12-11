-- =====================================================================
-- Aani Social — وسام الوردة: عمود الدوران
-- الإصدار: 20271232000200
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على مشروع Supabase الإنتاجي من هذه المهمة.
-- ترحيل يمضي إلى الأمام فقط، يعتمد على 20271232000000 و20271232000100.
--
-- لماذا：
--   تعديل الملصق في الواجهة يدعم التدوير (بإصبعين أو بمقبض الزاوية)، ولا بدّ
--   أن يبقى الدوران بعد إعادة التحميل وعلى كل الأجهزة، فلا يكفي حفظه في الذاكرة.
--
-- ما يفعله هذا الملف:
--   1) `profiles.rose_badge_rotation numeric(5,1) not null default 0` بحدود
--      [-180, 180] (قيد CHECK)، وغيابه يعني صفراً فلا تُدوَّر وردة قائمة.
--   2) لا يمسّ صفوفاً قائمة: القيمة الافتراضية 0 لكل صف بلا إعادة كتابة.
--   3) المنح: SELECT لـauthenticated، وUPDATE على عمود الدوران لصاحب الحساب
--      وحده (كما في أعمدة الإحداثيات والحجم)، ولا منح لـanon.
--   4) idempotent: `if not exists` وقيد يُضاف مرة واحدة.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'apply the profiles schema before 20271232000200';
  end if;
  if not exists (
    select 1 from pg_attribute
    where attrelid = 'public.profiles'::regclass
      and attname = 'rose_badge_scale'
      and not attisdropped
  ) then
    raise exception 'apply 20271232000000 before 20271232000200';
  end if;
end
$$;

alter table public.profiles
  add column if not exists rose_badge_rotation numeric(5, 1) not null default 0;

comment on column public.profiles.rose_badge_rotation is
  'Rose badge rotation in degrees (-180..180). Saved by the account owner with the placement columns; never client-writable state.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'aani_profiles_rose_badge_rotation_range'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint aani_profiles_rose_badge_rotation_range
      check (rose_badge_rotation >= -180 and rose_badge_rotation <= 180);
  end if;
end
$$;

-- القراءة: تُضاف إلى منح الأعمدة القائم.
grant select (rose_badge_rotation) on table public.profiles to authenticated;

-- الكتابة: عمود الدوران لصاحب الحساب وحده (سحب أولاً، فإعادة التطبيق آمنة).
revoke update (rose_badge_rotation) on table public.profiles from anon, authenticated;
grant update (rose_badge_rotation) on table public.profiles to authenticated;

commit;
