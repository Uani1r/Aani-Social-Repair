-- =====================================================================
-- خيار خصوصية إظهار مشاهدات المنشورات في الملف الشخصي.
--
-- يضيف profiles.show_post_views boolean NOT NULL DEFAULT false:
--   * مطفأ افتراضياً لكل الحسابات القائمة والجديدة (العرض فقط، لا يمسّ
--     تسجيل المشاهدات أو عدّها).
--   * قراءة العمود متاحة للمستخدمين المسجّلين لعرضه للزوار وفق PUBLIC_PROFILE_COLUMNS.
--   * الكتابة على العمود لصاحب الحساب وحده: منح UPDATE على العمود لـauthenticated
--     مع سياسة UPDATE القائمة (id = auth.uid())، ولا منح لـanon.
-- آمن للتكرار.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles غير موجود — لا يمكن تطبيق ترحيل إظهار مشاهدات المنشورات';
  end if;
end $$;

alter table public.profiles
  add column if not exists show_post_views boolean not null default false;

comment on column public.profiles.show_post_views is
  'Whether the profile owner shows the views badge on original profile posts. Display-only; defaults to false.';

-- القراءة اللازمة لعرض الخيار وقيمة الملف للزوار المسجّلين.
revoke select (show_post_views) on table public.profiles from public, anon, authenticated;
grant select (show_post_views) on table public.profiles to authenticated;

-- الكتابة لصاحب الحساب وحده: منح العمود لـauthenticated + سياسة UPDATE الحالية
-- (id = auth.uid()) تمنع تعديل ملف حساب آخر. anon لا يكتب.
revoke update (show_post_views) on table public.profiles from public, anon, authenticated;
grant update (show_post_views) on table public.profiles to authenticated;

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'show_post_views'
      and data_type = 'boolean'
      and is_nullable = 'NO'
      and column_default like 'false%'
  ) then
    raise exception 'العمود profiles.show_post_views يجب أن يكون boolean NOT NULL DEFAULT false';
  end if;

  if not has_column_privilege('authenticated', 'public.profiles', 'show_post_views', 'select') then
    raise exception 'قراءة show_post_views غير ممنوحة لـauthenticated';
  end if;

  if not has_column_privilege('authenticated', 'public.profiles', 'show_post_views', 'update') then
    raise exception 'تعديل show_post_views غير ممنوح لـauthenticated';
  end if;

  if has_column_privilege('anon', 'public.profiles', 'show_post_views', 'update') then
    raise exception 'تعديل show_post_views يجب أن يكون لصاحب الحساب لا لـanon';
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
