-- قبول اللغة الكردية السورانية (ckb) في profiles.language_preference فقط.
-- لا يمسّ أي عمود آخر ولا Trigger ولا Function ولا RLS ولا بيانات المستخدمين،
-- ويُبقي DEFAULT 'ar'. القيد الحقيقي يُكتشف من pg_constraint ثم يُستبدل، فيعمل
-- الترحيل مرة واحدة أو مرات متعددة (idempotent) ولا يفترض اسم القيد.
begin;

do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%language_preference%'
  loop
    execute format('alter table public.profiles drop constraint %I', v_constraint.conname);
  end loop;
end $$;

alter table public.profiles
  add constraint profiles_language_preference_check
  check (language_preference in ('ar', 'ckb', 'en'));

comment on column public.profiles.language_preference is
  'Interface language preference: ar (default), ckb (Central Kurdish / Sorani), en.';

commit;
