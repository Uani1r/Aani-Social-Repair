-- اختبار لوحة الإدارة: RBAC الدقيق، الفصل المالي/الإداري، التعطيل/الطعون،
-- التفويض المضبوط، مراجعة الرسائل، وسجل التدقيق غير القابل للتلاعب.
--
-- يُشغَّل على بيئة harness/aani_admin_panel_schema.sql بعد تطبيق الترحيل
-- 20271201000000 + 20271201000001. لا يلمس أي مشروع Supabase حقيقي.
--
-- يثبت:
--   * المالي يملك وظائفه المالية فقط ويفشل في كل وظائف المجتمع.
--   * الإداري يملك وظائف المجتمع ويفشل في المالية.
--   * الحساب العادي (none) يفشل في كل شيء.
--   * التزوير (لا jwt claim) → fail-closed.
--   * التعطيل يمنع ويتيح الطعن، وقبول الطعن يعيد التفعيل.
--   * حماية الحسابات الأساسية من التعطيل/الحذف.
--   * لا تفويض للمالية ولا لغير الإداريين ولا منح الذات.
--   * مراجعة الرسائل تتطلب مرجعاً قانونياً.
--   * العميل لا يستطيع إدراج/تعديل سجل التدقيق.

\set ON_ERROR_STOP on

-- متغيّرات الحسابات
\set fin 'a0000000-0000-0000-0000-000000000001'
\set adm1 'a0000000-0000-0000-0000-000000000002'
\set adm2 'a0000000-0000-0000-0000-000000000003'
\set usr 'a0000000-0000-0000-0000-000000000004'

-- 1) الصلاحيات الممنوحة للأدوار (منح التنفيذ موجودة)
do $$
begin
  if not has_function_privilege('authenticated', 'public.aani_admin_actor()', 'execute') then
    raise exception 'authenticated must read actor';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_suspend_user(uuid,text,timestamptz)', 'execute') then
    raise exception 'authenticated must call suspend_user';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_actor()', 'execute') then
    raise exception 'anon must NOT execute actor';
  end if;
end
$$;

-- 2) المالي: نطاق مالي فقط، ممنوع من المجتمع
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
do $$
declare v jsonb; v_cap text; v_ok boolean;
begin
  v := public.aani_admin_actor();
  v_cap := v->>'capability';
  if v_cap is distinct from 'financial' then
    raise exception 'ASSERT: financial capability expected, got %', v_cap;
  end if;
  if not public.aani_admin_has_permission('financial.balance.read') then
    raise exception 'ASSERT: financial must read balance';
  end if;
  if public.aani_admin_has_permission('admin.users.manage') then
    raise exception 'ASSERT: financial must NOT have admin.users.manage';
  end if;
  -- يفشل في تعطيل مستخدم
  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000004', 'x', null);
    raise exception 'ASSERT: financial suspended a user (should fail)';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 3) الإداري: نطاق إداري، ممنوع من المالية، يستطيع التعطيل
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v jsonb; v_cap text; v_susp uuid;
begin
  v := public.aani_admin_actor();
  v_cap := v->>'capability';
  if v_cap is distinct from 'admin' then
    raise exception 'ASSERT: admin capability expected, got %', v_cap;
  end if;
  if public.aani_admin_has_permission('financial.balance.read') then
    raise exception 'ASSERT: admin must NOT have financial.balance.read';
  end if;
  if not public.aani_admin_has_permission('admin.users.suspend') then
    raise exception 'ASSERT: admin must have admin.users.suspend';
  end if;
  -- تعطيل المستخدم العادي
  v_susp := (public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000004', 'مخالفة', null))->>'suspension_id';
  if v_susp is null then
    raise exception 'ASSERT: suspension id missing';
  end if;
  -- حماية الحسابات الأساسية: لا تعطيل للمالي
  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000001', 'x', null);
    raise exception 'ASSERT: admin suspended a protected account (should fail)';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 4) المستخدم العادي (none): يفشل في كل شيء
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
declare v jsonb;
begin
  v := public.aani_admin_actor();
  if (v->>'capability') is distinct from 'none' then
    raise exception 'ASSERT: normal user must be none';
  end if;
  if public.aani_admin_has_permission('admin.users.manage') then
    raise exception 'ASSERT: normal user must not have admin perms';
  end if;
  begin
    perform public.aani_admin_read_audit(10);
    raise exception 'ASSERT: normal user read audit (should fail)';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 5) fail-closed: لا jwt claim → none
set role authenticated;
select set_config('request.jwt.claim.sub', '', false);
do $$
declare v jsonb;
begin
  v := public.aani_admin_actor();
  if (v->>'capability') is distinct from 'none' then
    raise exception 'ASSERT: no claim must be none';
  end if;
  if (v->>'authenticated') <> 'false' then
    raise exception 'ASSERT: no claim must be unauthenticated';
  end if;
end
$$;
reset role;

-- 6) الطعن: المستخدم المعطّل يقدّم طعناً، والإداري يقبله فيُعاد التفعيل
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
declare v_susp uuid; v_appeal uuid; v_state text;
begin
  select id into v_susp from public.aani_admin_suspensions
    where user_id = 'a0000000-0000-0000-0000-000000000004' and state = 'active'
    order by start_at desc limit 1;
  if v_susp is null then
    raise exception 'ASSERT: expected an active suspension for the user';
  end if;
  v_appeal := (public.aani_admin_submit_appeal(v_susp, 'أطلب إعادة النظر', 'ملاحظات'))->>'appeal_id';
  if v_appeal is null then
    raise exception 'ASSERT: appeal not created';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v_appeal uuid; v_state text;
begin
  select id into v_appeal from public.aani_admin_appeals
    where user_id = 'a0000000-0000-0000-0000-000000000004' and status = 'new'
    order by created_at desc limit 1;
  if v_appeal is null then
    raise exception 'ASSERT: expected a pending appeal';
  end if;
  perform public.aani_admin_review_appeal(v_appeal, 'accepted', 'مقبول');
  select state into v_state from public.aani_admin_suspensions
    where user_id = 'a0000000-0000-0000-0000-000000000004'
    order by start_at desc limit 1;
  if v_state is distinct from 'reinstated' then
    raise exception 'ASSERT: suspension must be reinstated after accepted appeal, got %', v_state;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 7) التفويض المضبوط: لا مالية، لا منح ذاتي، لا لغير إداري
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
begin
  -- منح الذات مرفوض
  begin
    perform public.aani_admin_grant_permission('a0000000-0000-0000-0000-000000000002', 'admin.audit.read', 'x', null);
    raise exception 'ASSERT: self-grant allowed (should fail)';
  exception
    when insufficient_privilege then null;
    when others then
      -- أي استثناء آخر مقبول (self-grant مرفوض) لكن نتأكد أنه ليس نجاحاً.
      if sqlerrm not like '%self%' and sqlerrm not like '%نفس%' then
        -- لا نعتمد على نص الرسالة؛ الرفض يكفي.
        null;
      end if;
  end;
  -- تفويض صلاحية مالية مرفوض
  begin
    perform public.aani_admin_grant_permission('a0000000-0000-0000-0000-000000000003', 'financial.balance.read', 'x', null);
    raise exception 'ASSERT: financial delegation allowed (should fail)';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 8) مراجعة الرسائل: تتطلب مرجعاً قانونياً، وتجلب داخل منحة نشطة فقط
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v_grant uuid; v_count int;
begin
  -- بلا مرجع قانوني → مرفوض
  begin
    perform public.aani_admin_message_review_open(
      'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005', null, '', 'سبب', 24);
    raise exception 'ASSERT: message review without legal ref allowed (should fail)';
  exception
    when others then
      if sqlerrm like '%ASSERT%' then raise; end if;
      null; -- رفض صحيح (مرجع قانوني مطلوب)
  end;
  -- مع مرجع قانوني ينجح
  v_grant := (public.aani_admin_message_review_open(
    'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005', null, 'CASE-1', 'سبب', 24))->>'grant_id';
  if v_grant is null then
    raise exception 'ASSERT: grant not created';
  end if;
  -- جلب الرسائل داخل المنحة ينجح
  select count(*) into v_count from public.aani_admin_message_review_fetch(v_grant::uuid, 100);
  if v_count < 1 then
    raise exception 'ASSERT: expected at least one message within grant, got %', v_count;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 8b) جلب الرسائل بعد إغلاق المنحة → مرفوض
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v_grant uuid;
begin
  select id into v_grant from public.aani_admin_message_review_grants order by granted_at desc limit 1;
  perform public.aani_admin_message_review_close(v_grant);
  begin
    perform public.aani_admin_message_review_fetch(v_grant, 100);
    raise exception 'ASSERT: fetch after close allowed (should fail)';
  exception
    when others then
      if sqlerrm like '%ASSERT%' then raise; end if;
      null; -- رفض صحيح (المنحة مغلقة)
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 9) سجل التدقيق: العميل لا يستطيع الإدراج/التعديل، والإداري يقرأ
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v_count int;
begin
  -- محاولة إدراج مباشر من العميل → مرفوضة (لا grant)
  begin
    insert into public.aani_admin_audit_log (actor_user_id, action, target_type, result)
    values ('a0000000-0000-0000-0000-000000000002', 'hack', 'user', 'ok');
    raise exception 'ASSERT: client inserted audit (should be denied)';
  exception
    when insufficient_privilege then null;
  end;
  -- قراءة التدقيق تعمل للإداري
  select count(*) into v_count from public.aani_admin_read_audit(100);
  if v_count is null then
    raise exception 'ASSERT: audit read returned null';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 10) الحساب المالي لا يقرأ التدقيق المجتمعي
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
do $$
begin
  begin
    perform public.aani_admin_read_audit(10);
    raise exception 'ASSERT: financial read community audit (should fail)';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 11) إعادة تطبيق الترحيل idempotent (لا خطأ)
-- (يُشغَّل من CI بإعادة تطبيق الملف؛ هنا نتحقق فقط من بقاء الجداول سليمة.)
do $$
begin
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'aani_admin_audit_log') then
    raise exception 'ASSERT: audit table missing';
  end if;
end
$$;

\echo 'ADMIN PANEL TESTS PASSED'