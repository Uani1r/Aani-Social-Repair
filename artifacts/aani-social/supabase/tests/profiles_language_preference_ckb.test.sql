-- اختبار ترحيل 20280206000100_profiles_language_preference_ckb.sql
-- يثبت: ar وckb وen مقبولة، الافتراضي ar، القيم غير المسموحة مرفوضة،
-- وبقية التفضيلات لا تتغير.

\set ON_ERROR_STOP on

create or replace function public.aani_lang_test_assert(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is not true then
    raise exception 'ASSERT: %', p_message;
  end if;
end
$$;

create or replace function public.aani_lang_test_expect_check(p_sql text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
  exception when check_violation then
    return;
  end;
  raise exception 'ASSERT: statement passed but check_violation was expected: %', p_sql;
end
$$;

create or replace function public.aani_lang_test_expect_not_null(p_sql text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
  exception when not_null_violation then
    return;
  end;
  raise exception 'ASSERT: statement passed but not_null_violation was expected: %', p_sql;
end
$$;

-- الافتراضي ar مع بقية القيم الافتراضية كما هي.
insert into public.profiles (id, username) values
  ('10000000-0000-0000-0000-000000000001', 'lang_default');
select public.aani_lang_test_assert(
  (select language_preference = 'ar'
      and appearance_preference = 'dark'
      and hd_uploads = true
      and data_saver = false
      and notification_settings = '{"messages": true, "followers": true, "interactions": true, "stories": true}'::jsonb
   from public.profiles
   where id = '10000000-0000-0000-0000-000000000001'),
  'default language is ar and other preferences keep their defaults'
);

-- ar وckb وen مقبولة.
insert into public.profiles (id, username, language_preference) values
  ('10000000-0000-0000-0000-000000000002', 'lang_ar', 'ar'),
  ('10000000-0000-0000-0000-000000000003', 'lang_ckb', 'ckb'),
  ('10000000-0000-0000-0000-000000000004', 'lang_en', 'en');

select public.aani_lang_test_assert(
  (select count(*) = 3 from public.profiles
   where id in (
     '10000000-0000-0000-0000-000000000002',
     '10000000-0000-0000-0000-000000000003',
     '10000000-0000-0000-0000-000000000004'
   ) and language_preference in ('ar', 'ckb', 'en')),
  'ar, ckb and en are accepted'
);

-- القيم غير المسموحة مرفوضة.
select public.aani_lang_test_expect_check(
  $sql$insert into public.profiles (id, username, language_preference) values ('10000000-0000-0000-0000-000000000005', 'lang_bad1', 'fr')$sql$
);
select public.aani_lang_test_expect_check(
  $sql$insert into public.profiles (id, username, language_preference) values ('10000000-0000-0000-0000-000000000006', 'lang_bad2', 'ku')$sql$
);
select public.aani_lang_test_expect_check(
  $sql$insert into public.profiles (id, username, language_preference) values ('10000000-0000-0000-0000-000000000007', 'lang_bad3', '')$sql$
);
select public.aani_lang_test_expect_check(
  $sql$update public.profiles set language_preference = 'ar-IQ' where id = '10000000-0000-0000-0000-000000000003'$sql$
);

-- تبديل اللغة لا يغيّر بقية التفضيلات.
update public.profiles
set language_preference = 'ckb',
    notification_settings = '{"messages": false, "followers": true, "interactions": false, "stories": true}'::jsonb,
    appearance_preference = 'light',
    hd_uploads = false,
    data_saver = true
where id = '10000000-0000-0000-0000-000000000002';

update public.profiles set language_preference = 'ckb'
where id = '10000000-0000-0000-0000-000000000002';

select public.aani_lang_test_assert(
  (select language_preference = 'ckb'
      and notification_settings = '{"messages": false, "followers": true, "interactions": false, "stories": true}'::jsonb
      and appearance_preference = 'light'
      and hd_uploads = false
      and data_saver = true
   from public.profiles
   where id = '10000000-0000-0000-0000-000000000002'),
  'changing language keeps notifications, appearance, hd_uploads and data_saver unchanged'
);

-- الافتراضي ما زال ar.
select public.aani_lang_test_assert(
  (select column_default = '''ar''::text'
   from information_schema.columns
   where table_schema = 'public'
     and table_name = 'profiles'
     and column_name = 'language_preference'),
  'language_preference default remains ar'
);

select public.aani_lang_test_assert(
  (select count(*) = 1 from pg_constraint
   where conrelid = 'public.profiles'::regclass
     and contype = 'c'
     and conname = 'profiles_language_preference_check'
     and array_length(conkey, 1) = 1
     and conkey[1] = (select attnum from pg_attribute
                      where attrelid = 'public.profiles'::regclass
                        and attname = 'language_preference'
                        and not attisdropped)),
  'exactly one single-column language_preference check constraint exists'
);

-- 1. profiles_language_preference_check قيد أحادي العمود على language_preference.
select public.aani_lang_test_assert(
  (select count(*) = 1 from pg_constraint c
   join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
   where c.conrelid = 'public.profiles'::regclass
     and c.contype = 'c'
     and c.conname = 'profiles_language_preference_check'
     and cardinality(c.conkey) = 1
     and a.attname = 'language_preference'),
  'profiles_language_preference_check is a single-column check on language_preference'
);

-- 2. القيد المركب ما زال موجوداً.
select public.aani_lang_test_assert(
  (select count(*) = 1 from pg_constraint
   where conrelid = 'public.profiles'::regclass
     and contype = 'c'
     and conname = 'profiles_language_username_pair_test_check'),
  'profiles_language_username_pair_test_check still exists'
);

-- 3. cardinality(conkey) للقيد المركب تساوي 2.
select public.aani_lang_test_assert(
  (select cardinality(conkey) = 2 from pg_constraint
   where conrelid = 'public.profiles'::regclass
     and contype = 'c'
     and conname = 'profiles_language_username_pair_test_check'),
  'profiles_language_username_pair_test_check has cardinality(conkey) = 2'
);

-- 4. القيد المركب فعال ويرفض ckb مع username فارغ.
select public.aani_lang_test_expect_check(
  $sql$insert into public.profiles (id, username, language_preference) values ('10000000-0000-0000-0000-000000000008', '', 'ckb')$sql$
);
select public.aani_lang_test_expect_check(
  $sql$update public.profiles set username = '' where id = '10000000-0000-0000-0000-000000000003'$sql$
);

-- 5. Migration لم يحذف القيد المركب: يرفض ckb مع username فارغ بعد الترحيل أيضاً.
select public.aani_lang_test_assert(
  (select count(*) = 0 from public.profiles
   where language_preference = 'ckb' and username = ''),
  'no ckb row with empty username exists after migration'
);

-- NOT NULL ما زال مفروضاً على language_preference.
select public.aani_lang_test_expect_not_null(
  $sql$insert into public.profiles (id, username, language_preference) values ('10000000-0000-0000-0000-000000000009', 'lang_null', null)$sql$
);

\echo 'profiles_language_preference_ckb: all assertions passed'
