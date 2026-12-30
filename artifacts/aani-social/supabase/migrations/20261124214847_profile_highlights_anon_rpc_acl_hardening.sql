begin;

-- الإنتاج أنشأ هذه الدوال يدوياً قبل تسجيل ترحيلات إنشاء الـhighlights؛
-- الحراسة تجعل الملف قابلاً للتطبيق من قاعدة فارغة قبل الترحيلات التي تنشئها.
do $$
begin
  if to_regprocedure('public.aani_add_profile_highlight(uuid, text, text, text, text, uuid)') is not null then
    execute 'revoke all on function public.aani_add_profile_highlight(uuid, text, text, text, text, uuid) from public, anon';
    execute 'grant execute on function public.aani_add_profile_highlight(uuid, text, text, text, text, uuid) to authenticated';
  end if;
  if to_regprocedure('public.aani_can_view_profile_highlight(uuid, boolean)') is not null then
    execute 'revoke all on function public.aani_can_view_profile_highlight(uuid, boolean) from public, anon';
    execute 'grant execute on function public.aani_can_view_profile_highlight(uuid, boolean) to authenticated';
  end if;
  if to_regprocedure('public.aani_reorder_profile_content(text, uuid[])') is not null then
    execute 'revoke all on function public.aani_reorder_profile_content(text, uuid[]) from public, anon';
    execute 'grant execute on function public.aani_reorder_profile_content(text, uuid[]) to authenticated';
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
