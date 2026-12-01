-- فحص اعتماديات إثبات Storage HTTP — قراءة فقط، قبل التطبيق وبعده.
--
--   psql "$DATABASE_URL" -v phase=before -f .../tests/storage/preflight.sql
--   psql "$DATABASE_URL" -v phase=after  -f .../tests/storage/preflight.sql
--
-- before: يتحقق من الأساس الذي تحتاجه الترحيلات السبعة قبل تطبيق أي منها.
-- after:  يتحقق أن الترحيلات أنتجت ما يحتاجه إثبات HTTP (جداول، دوال، حاويتان
--         غير عامتين، سياسات التخزين، وحدود المرفقات).
-- لا يكتب شيئاً خارج جدول مؤقت. لا يستخدم الإنتاج.

\set ON_ERROR_STOP on
\pset pager off

\if :{?phase}
\else
  \set phase before
\endif

create temp table aani_preflight_result (
  phase text not null,
  check_name text not null,
  ok boolean not null,
  detail text
);

-- 1) الأساس قبل أي ترحيل -------------------------------------------------
do $$
declare
  v_missing text[] := array[]::text[];
begin
  if to_regrole('anon') is null then v_missing := v_missing || 'دور anon'::text; end if;
  if to_regrole('authenticated') is null then v_missing := v_missing || 'دور authenticated'::text; end if;
  if to_regrole('service_role') is null then v_missing := v_missing || 'دور service_role'::text; end if;
  if to_regprocedure('auth.uid()') is null then v_missing := v_missing || 'auth.uid()'::text; end if;
  if to_regclass('auth.users') is null then v_missing := v_missing || 'auth.users'::text; end if;
  if to_regclass('public.profiles') is null then v_missing := v_missing || 'public.profiles'::text; end if;
  if to_regclass('public.media_assets') is null then
    v_missing := v_missing || 'public.media_assets (20270206000000)'::text;
  end if;
  if to_regprocedure('public.aani_public_profile(uuid)') is null then
    v_missing := v_missing || 'aani_public_profile(uuid) (20270206000000 ثم 20270219000000)'::text;
  end if;
  if to_regclass('storage.buckets') is null then v_missing := v_missing || 'storage.buckets'::text; end if;
  if to_regclass('storage.objects') is null then v_missing := v_missing || 'storage.objects'::text; end if;
  if to_regprocedure('storage.foldername(text)') is null then
    v_missing := v_missing || 'storage.foldername(text)'::text;
  end if;

  insert into aani_preflight_result (phase, check_name, ok, detail)
  values ('before', 'الأساس: أدوار، auth.uid، auth.users، profiles، media_assets، storage',
          cardinality(v_missing) = 0, array_to_string(v_missing, ' | '));

  if cardinality(v_missing) > 0 then
    raise exception 'preflight(before): ناقص %', array_to_string(v_missing, ' | ');
  end if;
end
$$;

do $$
declare
  v_missing text[] := array[]::text[];
  v_spec record;
begin
  for v_spec in
    select * from (values
      ('public.profiles', 'id'),
      ('public.profiles', 'username'),
      ('public.profiles', 'display_name'),
      ('public.profiles', 'is_deactivated'),
      ('auth.users', 'email'),
      ('public.media_assets', 'user_id'),
      ('public.media_assets', 'storage_path')
    ) as spec (table_name, column_name)
  loop
    if not exists (
      select 1 from information_schema.columns c
      where c.table_schema = split_part(v_spec.table_name, '.', 1)
        and c.table_name = split_part(v_spec.table_name, '.', 2)
        and c.column_name = v_spec.column_name
    ) then
      v_missing := v_missing || (v_spec.table_name || '.' || v_spec.column_name)::text;
    end if;
  end loop;

  insert into aani_preflight_result (phase, check_name, ok, detail)
  values ('before', 'الأعمدة التي تقرأها الترحيلات السبعة',
          cardinality(v_missing) = 0, array_to_string(v_missing, ' | '));

  if cardinality(v_missing) > 0 then
    raise exception 'preflight(before): أعمدة ناقصة %', array_to_string(v_missing, ' | ');
  end if;
end
$$;

-- 2) بعد التطبيق --------------------------------------------------------
\if :'phase' = 'after'

do $$
declare
  v_missing text[] := array[]::text[];
begin
  if to_regclass('public.aani_admin_accounts') is null then
    v_missing := v_missing || 'aani_admin_accounts (20271201000000)'::text;
  end if;
  if to_regclass('public.aani_admin_permissions') is null then
    v_missing := v_missing || 'aani_admin_permissions (20271201000000)'::text;
  end if;
  if to_regclass('public.aani_admin_suspensions') is null then
    v_missing := v_missing || 'aani_admin_suspensions (20271201000001)'::text;
  end if;
  if to_regclass('public.aani_admin_appeals') is null then
    v_missing := v_missing || 'aani_admin_appeals (20271201000001)'::text;
  end if;
  if to_regprocedure('public.aani_admin_has_permission(text)') is null then
    v_missing := v_missing || 'aani_admin_has_permission(text)'::text;
  end if;
  if to_regprocedure('public.aani_current_account_suspended()') is null then
    v_missing := v_missing || 'aani_current_account_suspended()'::text;
  end if;
  if to_regprocedure('public.aani_admin_effective_suspension_state(uuid)') is null then
    v_missing := v_missing || 'aani_admin_effective_suspension_state(uuid) (20271212000000)'::text;
  end if;

  insert into aani_preflight_result (phase, check_name, ok, detail)
  values ('after', 'جداول ودوال الترحيلات السبعة',
          cardinality(v_missing) = 0, array_to_string(v_missing, ' | '));

  if cardinality(v_missing) > 0 then
    raise exception 'preflight(after): الترحيلات لم تكتمل %', array_to_string(v_missing, ' | ');
  end if;
end
$$;

do $$
declare
  v_bucket text;
  v_policy text;
begin
  foreach v_bucket in array array['appeal-attachments', 'aani-media']
  loop
    insert into aani_preflight_result (phase, check_name, ok, detail)
    values ('after', format('الحاوية %s خاصة وموجودة', v_bucket),
            exists (select 1 from storage.buckets b where b.id = v_bucket and b.public = false),
            coalesce((select string_agg(format('public=%s', b.public), ', ')
                      from storage.buckets b where b.id = v_bucket), 'الحاوية غير موجودة'));

    if not exists (select 1 from storage.buckets b where b.id = v_bucket and b.public = false) then
      raise exception 'preflight(after): الحاوية % غير موجودة أو عامة', v_bucket;
    end if;
  end loop;

  foreach v_policy in array array[
    'aani_appeal_attachment_insert',
    'aani_appeal_attachment_select_own',
    'aani_appeal_attachment_select_admin',
    'aani_appeal_attachment_delete',
    'aani_media_suspended_upload_block'
  ]
  loop
    insert into aani_preflight_result (phase, check_name, ok, detail)
    values ('after', format('سياسة %s على storage.objects', v_policy),
            exists (select 1 from pg_policies p
                    where p.schemaname = 'storage' and p.tablename = 'objects'
                      and p.policyname = v_policy), null);

    if not exists (select 1 from pg_policies p
                   where p.schemaname = 'storage' and p.tablename = 'objects'
                     and p.policyname = v_policy) then
      raise exception 'preflight(after): سياسة التخزين % ناقصة', v_policy;
    end if;
  end loop;

  insert into aani_preflight_result (phase, check_name, ok, detail)
  values ('after', 'حدّ حجم وأنواع مرفقات الطعون',
          exists (select 1 from storage.buckets b
                  where b.id = 'appeal-attachments'
                    and b.file_size_limit is not null
                    and b.allowed_mime_types is not null), null);

  if not exists (select 1 from storage.buckets b
                 where b.id = 'appeal-attachments'
                   and b.file_size_limit is not null
                   and b.allowed_mime_types is not null) then
    raise exception 'preflight(after): appeal-attachments بلا حدّ حجم أو أنواع';
  end if;
end
$$;

\endif

select check_name as "الفحص", ok as "النتيجة", coalesce(detail, '') as "التفصيل"
from aani_preflight_result
order by case phase when 'before' then 0 else 1 end, check_name;

do $$
declare
  v_failed integer;
begin
  select count(*) into v_failed from aani_preflight_result where ok is not true;
  if v_failed > 0 then
    raise exception 'preflight: % فحصاً فاشلاً', v_failed;
  end if;
end
$$;

drop table aani_preflight_result;
