-- =====================================================================
-- دالة قراءة مجتمع غير مصنَّفة: يُثبت الاختبار أن الترحيل يفشل بأمان
-- =====================================================================
-- تُنشأ بعد 20271208000000، فتصبح دالة SECURITY DEFINER قابلة للاستدعاء من
-- العميل بلا صف تصنيف. إعادة تطبيق الترحيل يجب أن تفشل وتتراجع، لا أن تمرّ
-- وتترك مسار قراءة مفتوحاً. تُحذف بعد إثبات الفشل.
-- =====================================================================

create or replace function public.aani_coverage_test_new_read()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(post) order by post.body), '[]'::jsonb)
  from public.aani_guard_test_posts as post;
$$;

revoke all on function public.aani_coverage_test_new_read() from public, anon;
grant execute on function public.aani_coverage_test_new_read() to authenticated;
