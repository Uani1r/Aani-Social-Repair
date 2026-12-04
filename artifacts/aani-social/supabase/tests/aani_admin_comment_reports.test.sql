-- بلاغات التعليقات في لوحة الإدارة (20271226000000) — PostgreSQL 17 فقط.
--
-- يُشغَّل بعد: harness/aani_admin_comment_reports_schema.sql، ثم 20271201000000،
-- 20271201000001، 20261129155915، 20271225000000، ثم 20271226000000 (مرتين).
--
-- يثبت: القائمة تقرأ تعليقات حقيقية مع معرّف التعليق ومنشوره، والتحقق من أن
-- التعليق يخص المنشور وكاتبه هو الهدف، ورفض التعارض والمفقود، ومعاينة التعليق
-- وفق صلاحية القراءة، وأن غياب دالة القراءة يمنع المعاينة والنصّ (منع آمن)،
-- وعدم تغيير أي حساب، وعدم تغيير القرارات أو التدقيق.

\set ON_ERROR_STOP on
\pset pager off

\set adm 'a0000000-0000-4000-8000-000000000002'

-- ---------------------------------------------------------------------
-- 1) العقد: القائمة والتفاصيل والمصدر الرابع
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public._aani_admin_report_rows()') is null
     or to_regprocedure('public.aani_admin_report_details(text, uuid)') is null then
    raise exception 'ASSERT: the report functions are missing';
  end if;
  if has_function_privilege('authenticated', 'public._aani_admin_report_rows()', 'EXECUTE') then
    raise exception 'ASSERT: the rows helper must stay internal';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_report_details(text, uuid)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must read the report details';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) بيانات حقيقية: منشوران وتعليقاتهما وبلاغاتها
-- ---------------------------------------------------------------------
truncate table
  public.comment_reports,
  public.comments,
  public.reports,
  public.story_reports,
  public.user_reports,
  public.aani_admin_message_review_log,
  public.aani_admin_message_review_grants,
  public.aani_admin_post_recommendations,
  public.aani_admin_appeal_messages,
  public.aani_admin_appeals,
  public.aani_admin_suspension_history,
  public.aani_admin_suspensions,
  public.aani_admin_audit_log;

-- الحسابات الخمسة من المخطط المصغّر: تُضمن هنا صراحةً (on conflict) حتى لا يعتمد
-- الاختبار على ترتيب تعبئة المخطط.
insert into auth.users (id) values
  ('a0000000-0000-4000-8000-000000000001'),
  ('a0000000-0000-4000-8000-000000000002'),
  ('a0000000-0000-4000-8000-000000000003'),
  ('a0000000-0000-4000-8000-000000000004'),
  ('a0000000-0000-4000-8000-000000000005')
on conflict (id) do nothing;

insert into public.profiles (id, username) values
  ('a0000000-0000-4000-8000-000000000001', 'founder_fin'),
  ('a0000000-0000-4000-8000-000000000002', 'admin_one'),
  ('a0000000-0000-4000-8000-000000000003', 'official_account'),
  ('a0000000-0000-4000-8000-000000000004', 'normal_user'),
  ('a0000000-0000-4000-8000-000000000005', 'target_user')
on conflict (id) do nothing;

-- الحساب الإداري (a…002) صاحب admin.reports.review: يُضمن وجوده بلا اعتماد على
-- ترتيب تعبئة RBAC (لا يتغيّر أي شيء في الأدوار، فقط يُضمن الفاعل في الاختبار).
insert into public.aani_admin_accounts (user_id, capability, source_email)
values ('a0000000-0000-4000-8000-000000000002', 'admin', 'ani.mohammed2000@gmail.com')
on conflict (user_id) do update set capability = excluded.capability;

insert into public.posts (id, user_id, content, visibility) values
  ('91000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000004',
   'منشور للتعليقات', 'public'),
  ('91000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000005',
   'منشور خاص للتعليقات', 'private');

insert into public.comments (id, post_id, user_id, content) values
  ('92000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000004', 'تعليق مبلّغ عنه'),
  ('92000000-0000-4000-8000-000000000002', '91000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000004', 'تعليق على منشور آخر'),
  ('92000000-0000-4000-8000-000000000003', '91000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000004', 'تعليق كاتبه غير الهدف'),
  ('92000000-0000-4000-8000-000000000004', '91000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000005', 'تعليق على منشور خاص');

insert into public.comment_reports
  (id, comment_id, post_id, reporter_id, reported_user_id, category, details, status) values
  ('93000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001',
   '91000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000004', 'harassment', 'إساءة في تعليق', 'pending'),
  ('93000000-0000-4000-8000-000000000002', '92000000-0000-4000-8000-000000000002',
   '91000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000004', 'spam', '', 'pending'),
  ('93000000-0000-4000-8000-000000000003', '92000000-0000-4000-8000-000000000003',
   '91000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000005', 'other', '', 'pending'),
  ('93000000-0000-4000-8000-000000000004', '92000000-0000-4000-8000-000000000004',
   '91000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000005', 'hate', 'تعليق على منشور خاص', 'pending'),
  ('93000000-0000-4000-8000-000000000005', '9f000000-0000-4000-8000-000000000001',
   '91000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000004', 'other', 'تعليق محذوف', 'pending');

insert into public.reports (id, post_id, reporter_id, reported_user_id, reason, status) values
  ('94000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000004',
   'منشور مخالف', 'pending');

select set_config('request.jwt.claim.sub', :'adm', false);

-- ---------------------------------------------------------------------
-- 3) القائمة: تعليقات ومصدرها ومعرّفاها، والتحقق من التعليق والمنشور
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_row jsonb;
begin
  v := public.aani_admin_list_reports('pending', 50, 0, null);
  if (v ->> 'total')::int <> 6 then
    raise exception 'ASSERT: five comment reports and one post report expected, got %', v ->> 'total';
  end if;

  select value into v_row from jsonb_array_elements(v -> 'rows')
   where value ->> 'id' = '93000000-0000-4000-8000-000000000001';
  if (v_row ->> 'source') is distinct from 'comment_reports'
     or (v_row ->> 'kind') is distinct from 'comment' then
    raise exception 'ASSERT: the comment report must keep its source and kind';
  end if;
  if (v_row ->> 'target_comment_id') is distinct from '92000000-0000-4000-8000-000000000001'
     or (v_row ->> 'target_post_id') is distinct from '91000000-0000-4000-8000-000000000001' then
    raise exception 'ASSERT: the comment and its post must be the report target ids';
  end if;
  if (v_row ->> 'target_user_id') is distinct from 'a0000000-0000-4000-8000-000000000004'
     or (v_row ->> 'target_source') is distinct from 'reported'
     or not (v_row ->> 'target_available')::boolean then
    raise exception 'ASSERT: the comment author recorded in the report is the target';
  end if;

  -- تعليق على منشور آخر، أو كاتبه غير الهدف المسجّل: لا هدف موثوق.
  select value into v_row from jsonb_array_elements(v -> 'rows')
   where value ->> 'id' = '93000000-0000-4000-8000-000000000002';
  if (v_row ->> 'target_source') is distinct from 'mismatch'
     or (v_row ->> 'target_available')::boolean
     or (v_row ->> 'target_user_id') is not null then
    raise exception 'ASSERT: a comment on another post must not resolve a target';
  end if;

  select value into v_row from jsonb_array_elements(v -> 'rows')
   where value ->> 'id' = '93000000-0000-4000-8000-000000000003';
  if (v_row ->> 'target_source') is distinct from 'mismatch'
     or (v_row ->> 'target_available')::boolean then
    raise exception 'ASSERT: a comment whose author differs from the recorded target must not resolve';
  end if;

  select value into v_row from jsonb_array_elements(v -> 'rows')
   where value ->> 'id' = '93000000-0000-4000-8000-000000000005';
  if (v_row ->> 'target_source') is distinct from 'missing'
     or (v_row ->> 'target_available')::boolean
     or (v_row ->> 'target_comment_id') is not null then
    raise exception 'ASSERT: a missing comment must leave the target missing';
  end if;

  if public._aani_admin_report_owner('comment_reports', '93000000-0000-4000-8000-000000000001')
     is distinct from 'a0000000-0000-4000-8000-000000000004' then
    raise exception 'ASSERT: the verified comment author must be the owner';
  end if;
  if public._aani_admin_report_owner('comment_reports', '93000000-0000-4000-8000-000000000002') is not null
     or public._aani_admin_report_owner('comment_reports', '93000000-0000-4000-8000-000000000003') is not null
     or public._aani_admin_report_owner('comment_reports', '93000000-0000-4000-8000-000000000005') is not null then
    raise exception 'ASSERT: the owner helper must not guess an unverified comment target';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) التفاصيل: تعليق ومنشوره، معاينة مقروءة، ولا قرارات لبلاغ التعليق
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_report_details('comment_reports', '93000000-0000-4000-8000-000000000001');
  if (v -> 'comment' ->> 'id') is distinct from '92000000-0000-4000-8000-000000000001'
     or (v -> 'comment' ->> 'post_id') is distinct from '91000000-0000-4000-8000-000000000001' then
    raise exception 'ASSERT: the details must carry the comment and its post';
  end if;
  if (v -> 'content' -> 'preview' ->> 'type') is distinct from 'comment'
     or (v -> 'content' -> 'preview' ->> 'available')::boolean is not true
     or (v -> 'content' -> 'preview' ->> 'content') is distinct from 'تعليق مبلّغ عنه' then
    raise exception 'ASSERT: a readable comment preview must be shown';
  end if;
  if jsonb_array_length(v -> 'allowed_actions') <> 0 then
    raise exception 'ASSERT: the comment report decisions must stay unchanged (none here)';
  end if;

  -- منشور خاص لغير المشرف: لا معاينة نصّ التعليق.
  v := public.aani_admin_report_details('comment_reports', '93000000-0000-4000-8000-000000000004');
  if (v -> 'content' -> 'preview' ->> 'available')::boolean then
    raise exception 'ASSERT: a comment on a private post must not be previewed';
  end if;
  if (v -> 'content' -> 'preview' ->> 'reason') is null then
    raise exception 'ASSERT: the hidden preview must state why';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) القرار: بلاغ التعليق لا يُحسم من هذه الشاشة (المسار لم يتغيّر)
-- ---------------------------------------------------------------------
do $$
declare
  v_status text;
begin
  begin
    perform public.aani_admin_decide_report(
      'comment_reports', '93000000-0000-4000-8000-000000000001', 'reject', 'سبب');
    raise exception 'ASSERT: a comment report must not be decided from this screen';
  exception
    when sqlstate '22023' then null;
  end;

  select status into v_status from public.comment_reports
   where id = '93000000-0000-4000-8000-000000000001';
  if v_status is distinct from 'pending' then
    raise exception 'ASSERT: the refused decision must not change the comment report';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log a
    where a.target_id = '93000000-0000-4000-8000-000000000001'
      and a.action = 'decide_report'
  ) then
    raise exception 'ASSERT: no decision audit row may be written for the comment report';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) لا تراجع: قرار بلاغ المنشور يعمل كما كان، وخياراته باقية
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_report_details('comment_reports', '93000000-0000-4000-8000-000000000001');
  if not ((v -> 'allowed_actions') = '[]'::jsonb) then
    raise exception 'ASSERT: the comment report must not offer decisions';
  end if;

  v := public.aani_admin_decide_report(
    'post', '94000000-0000-4000-8000-000000000001', 'delete_content', 'محتوى مخالف');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: the post report decision must keep working';
  end if;

  -- حذف المنشور يحذف تعليقاته وبلاغاتها (cascade)، وبلاغ المنشور الآخر يبقى.
  if exists (select 1 from public.comment_reports where id = '93000000-0000-4000-8000-000000000001') then
    raise exception 'ASSERT: the comment report of the deleted post must be gone';
  end if;
  if not exists (select 1 from public.comment_reports where id = '93000000-0000-4000-8000-000000000004') then
    raise exception 'ASSERT: the other post comment report must stay';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', :'adm', false);

-- ---------------------------------------------------------------------
-- 7) غياب دالة قراءة التعليقات: منع آمن، لا معاينة ولا نصّ
-- ---------------------------------------------------------------------
insert into public.posts (id, user_id, content, visibility) values
  ('91000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000004',
   'منشور بلا بوابة قراءة', 'public');

insert into public.comments (id, post_id, user_id, content) values
  ('92000000-0000-4000-8000-000000000005', '91000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000004', 'تعليق بلا بوابة قراءة');

insert into public.comment_reports
  (id, comment_id, post_id, reporter_id, reported_user_id, category, details, status) values
  ('93000000-0000-4000-8000-000000000006', '92000000-0000-4000-8000-000000000005',
   '91000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000004', 'spam', 'غياب الدالة', 'pending');

do $$
declare
  v jsonb;
begin
  -- البوابة موجودة: المنشور عام فيُعرض النصّ (فالغياب وحده هو سبب المنع لاحقاً).
  v := public.aani_admin_report_details('comment_reports', '93000000-0000-4000-8000-000000000006');
  if coalesce((v -> 'content' -> 'preview' ->> 'available')::boolean, false) is not true
     or (v -> 'content' -> 'preview' ->> 'content') is distinct from 'تعليق بلا بوابة قراءة' then
    raise exception 'ASSERT: a public comment must be previewable while the read gate exists';
  end if;
end
$$;

drop function public.aani_can_view_post_comments(uuid, uuid);

do $$
declare
  v jsonb;
  v_row jsonb;
begin
  if to_regprocedure('public.aani_can_view_post_comments(uuid, uuid)') is not null then
    raise exception 'ASSERT: the read gate function must be absent for this check';
  end if;

  v := public.aani_admin_report_details('comment_reports', '93000000-0000-4000-8000-000000000006');
  if coalesce((v -> 'content' -> 'preview' ->> 'available')::boolean, false) then
    raise exception 'ASSERT: a missing read gate must not allow the comment preview';
  end if;
  if (v -> 'content' -> 'preview' ->> 'type') is distinct from 'comment' then
    raise exception 'ASSERT: the denied preview must keep the comment type';
  end if;
  if (v -> 'content' -> 'preview' ->> 'content') is not null then
    raise exception 'ASSERT: a missing read gate must not return the comment text';
  end if;
  if (v -> 'content' ->> 'excerpt') is not null then
    raise exception 'ASSERT: a missing read gate must not return a comment excerpt';
  end if;
  if (v -> 'content' -> 'preview' ->> 'reason') is null then
    raise exception 'ASSERT: the denied preview must state why';
  end if;
  if (v -> 'comment' ->> 'id') is distinct from '92000000-0000-4000-8000-000000000005'
     or (v -> 'comment' ->> 'post_id') is distinct from '91000000-0000-4000-8000-000000000003' then
    raise exception 'ASSERT: the comment ids must stay available for the open button';
  end if;
  if jsonb_array_length(v -> 'allowed_actions') <> 0 then
    raise exception 'ASSERT: a missing read gate must not enable decisions';
  end if;

  -- القائمة تبقى تعمل بلا الدالة، وتُخرج معرّف التعليق ومنشوره.
  v := public.aani_admin_list_reports('pending', 50, 0, null);
  if (v ->> 'total')::int <> 2 then
    raise exception 'ASSERT: the list must keep working without the read gate, got %', v ->> 'total';
  end if;
  select value into v_row from jsonb_array_elements(v -> 'rows')
   where value ->> 'id' = '93000000-0000-4000-8000-000000000006';
  if (v_row ->> 'source') is distinct from 'comment_reports'
     or (v_row ->> 'target_comment_id') is distinct from '92000000-0000-4000-8000-000000000005'
     or (v_row ->> 'target_post_id') is distinct from '91000000-0000-4000-8000-000000000003' then
    raise exception 'ASSERT: the list must keep the comment ids without the read gate';
  end if;

  -- القرارات لا تتغيّر بغياب الدالة أيضاً.
  begin
    perform public.aani_admin_decide_report(
      'comment_reports', '93000000-0000-4000-8000-000000000006', 'reject', 'سبب');
    raise exception 'ASSERT: a comment report must never be decided from this screen';
  exception
    when sqlstate '22023' then null;
  end;
end
$$;

\echo 'aani_admin_comment_reports: all assertions passed'
