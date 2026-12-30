-- قبول اللغة الكردية السورانية (ckb) في profiles.language_preference فقط.
-- لا يمسّ أي عمود آخر ولا Trigger ولا Function ولا RLS ولا بيانات المستخدمين،
-- ويُبقي NOT NULL وDEFAULT 'ar'. تُكتشف قيود CHECK أحادية العمود الخاصة بعمود
-- language_preference عبر pg_attribute.attnum ومقارنة pg_constraint.conkey،
-- ولا تُحذف القيود المركبة ولا أي قيد مختلف. الترحيل idempotent.
begin;

do $$
declare
  v_lang_attnum smallint;
  v_constraint record;
begin
  select a.attnum
    into v_lang_attnum
  from pg_attribute a
  where a.attrelid = 'public.profiles'::regclass
    and a.attname = 'language_preference'
    and a.attnum > 0
    and not a.attisdropped;

  if v_lang_attnum is null then
    raise exception 'profiles.language_preference column not found; refusing to change constraints';
  end if;

  -- احذف فقط قيود CHECK أحادية العمود التي يشير conkey فيها إلى عمود اللغة وحده.
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'c'
      and array_length(conkey, 1) = 1
      and conkey[1] = v_lang_attnum
  loop
    execute format('alter table public.profiles drop constraint %I', v_constraint.conname);
  end loop;

  -- إن بقي قيد بهذا الاسم فهو مركّب أو يخصّ عموداً آخر: لا تحذفه وأوقف الترحيل.
  if exists (
    select 1
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_language_preference_check'
  ) then
    raise exception 'constraint profiles_language_preference_check exists but is not a single-column check on language_preference; refusing to replace it';
  end if;
end $$;

alter table public.profiles
  add constraint profiles_language_preference_check
  check (language_preference in ('ar', 'ckb', 'en'));

commit;
