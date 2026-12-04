-- مخطط اختباري مصغّر لبلاغات المرحلة الثانية (20271220000000).
--
-- يُعيد استخدام مخطط لوحة الإدارة نفسه (نفس الجداول والأعمدة الإنتاجية التي
-- تلمسها اللوحة)، فلا يُكرَّر التعريف في مكانين. يُضاف هنا شيء واحد فقط:
-- دالة جمهور القصة aani_can_view_story كما تعرّفها الترحيلات الإنتاجية
-- (قصة المقرّبين تُرى بصاحبها وحده)، ليُختبر حاجز المعاينة.
--
-- الترتيب في CI: هذا الملف، ثم 20271201000000، ثم 20271201000001، ثم
-- 20261129155915، ثم 20271220000000 (مرتين)، ثم aani_admin_reports_stage2.test.sql.

\set ON_ERROR_STOP on

\i artifacts/aani-social/supabase/tests/harness/aani_admin_console_schema.sql

-- جمهور القصة: قصة المقرّبين لصاحبها وحده، وغير ذلك مرئية للحسابات النشطة.
create or replace function public.aani_can_view_story(p_story_id uuid, p_viewer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    p_viewer_id is not null
    and exists (
      select 1
      from public.stories story
      where story.id = p_story_id
        and (not story.is_close_friends or story.user_id = p_viewer_id)
    ),
    false
  )
$$;

revoke all on function public.aani_can_view_story(uuid, uuid) from public, anon;
grant execute on function public.aani_can_view_story(uuid, uuid) to authenticated, service_role;
