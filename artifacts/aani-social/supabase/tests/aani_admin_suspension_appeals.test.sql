-- اختبار نظام التعطيل والطعون الكامل (PostgreSQL 17، بيئة معزولة).
--
-- يُشغَّل بعد تطبيق الترحيلات 20271201000000 … 20271206000000 على harness
-- aani_admin_panel_schema.sql. لا يستخدم Supabase الإنتاجي ولا بيانات حقيقية،
-- ولا ينفّذ حذف حساب حقيقي.
--
-- يثبت: الصلاحية الخادمية، حماية الحسابات الأساسية، سبب التعطيل الحقيقي، منع
-- الكتابة للمعطّل (fail-closed)، نص ومرفق الطعن، منع الطعن المكرر، قرار واحد،
-- القبول يعيد التفعيل، الرفض يبقيه مع سبب مرئي، والتعطيل المنتهي لا يُعرض فعّالاً.

\set ON_ERROR_STOP on

\set fin 'a0000000-0000-0000-0000-000000000001'
\set adm1 'a0000000-0000-0000-0000-000000000002'
\set off 'a0000000-0000-0000-0000-000000000003'
\set usr 'a0000000-0000-0000-0000-000000000004'

-- 1) الواجهات والقيود: الجديدة موجودة، والقديمة أُزيلت، والصلاحيات كما هي.
do $$
begin
  if to_regprocedure('public.aani_admin_submit_appeal(text,text)') is null then
    raise exception 'ASSERT: the new submit_appeal(text,text) is missing';
  end if;
  if to_regprocedure('public.aani_admin_submit_appeal(uuid,text,text)') is not null then
    raise exception 'ASSERT: the old submit_appeal(uuid,text,text) must be dropped';
  end if;
  if to_regclass('public.aani_admin_appeals_one_open_per_user') is null then
    raise exception 'ASSERT: the one-open-appeal-per-user index is missing';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_submit_appeal(text,text)', 'execute') then
    raise exception 'ASSERT: anon must NOT execute submit_appeal';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_my_suspension()', 'execute') then
    raise exception 'ASSERT: authenticated must read my_suspension';
  end if;
  if has_function_privilege('authenticated', 'public.aani_admin_effective_suspension_state(uuid)', 'execute') then
    raise exception 'ASSERT: the internal effective-state helper must NOT be executable by clients';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_current_account_suspended()', 'execute') then
    raise exception 'ASSERT: the self guard must be executable by the session user';
  end if;
end
$$;

-- 2) سياسة RLS تقييدية على قراءة المحتوى للحساب المعطّل (لا تُوسّع أي صلاحية).
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'messages'
      and policyname = 'aani_block_suspended_select'
      and permissive = 'RESTRICTIVE'
  ) then
    raise exception 'ASSERT: the restrictive suspended select policy is missing';
  end if;
end
$$;

-- 3) من لا يملك admin.users.suspend لا يعطّل حساباً (المالي).
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);

do $$
begin
  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000004', 'محاولة', null);
    raise exception 'ASSERT: the financial account suspended a user';
  exception when insufficient_privilege then null;
  end;
end
$$;

reset role;

-- 4) التعطيل من الإدارة: الحسابات المحمية ممنوعة، والحساب العادي يُعطّل بسبب محفوظ.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

do $$
declare v jsonb;
begin
  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000001', 'محاولة', null);
    raise exception 'ASSERT: a protected account was suspended';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000003', 'محاولة', null);
    raise exception 'ASSERT: an official account was suspended';
  exception when insufficient_privilege then null;
  end;

  v := public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000004', 'إساءة متكررة في النشر', null);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: suspending a normal account failed: %', v;
  end if;
end
$$;

-- 5) تفاصيل الحساب تعرض التعطيل الفعّال وحده مع سببه الحقيقي.
do $$
declare v jsonb;
begin
  v := public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004');
  if (v -> 'suspended')::boolean is not true then
    raise exception 'ASSERT: user details must report an effective suspension';
  end if;
  if v ->> 'suspensionState' is distinct from 'active' then
    raise exception 'ASSERT: suspensionState must be active, got %', v ->> 'suspensionState';
  end if;
  if (v -> 'suspension' ->> 'reason') is distinct from 'إساءة متكررة في النشر' then
    raise exception 'ASSERT: the real suspension reason must be shown';
  end if;
end
$$;

reset role;

-- 6) المستخدم المعطّل: شاشة التعطيل من الخادم، والطعن يتحقق من النص والمرفق.
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

do $$
declare v jsonb;
begin
  v := public.aani_admin_my_suspension();
  if (v -> 'suspended')::boolean is not true then
    raise exception 'ASSERT: the suspended user must read suspended=true';
  end if;
  if (v -> 'canAppeal')::boolean is not true then
    raise exception 'ASSERT: one appeal must be possible';
  end if;
  if (v -> 'suspension' ->> 'reason') is null then
    raise exception 'ASSERT: the suspension reason must reach its owner';
  end if;

  -- نص أقل من 5 أحرف بعد إزالة المسافات مرفوض.
  begin
    perform public.aani_admin_submit_appeal('  أ ب  ', 'a0000000-0000-0000-0000-000000000004/photo.png');
    raise exception 'ASSERT: a short appeal reason was accepted';
  exception when sqlstate '22023' then null;
  end;

  -- مرفق غائب مرفوض.
  begin
    perform public.aani_admin_submit_appeal('سبب اعتراض واضح', '');
    raise exception 'ASSERT: an appeal without an attachment was accepted';
  exception when sqlstate '22023' then null;
  end;

  -- مسار مرفق لمستخدم آخر مرفوض (لا استبدال مرفقات الآخرين).
  begin
    perform public.aani_admin_submit_appeal('سبب اعتراض واضح', 'a0000000-0000-0000-0000-000000000003/photo.png');
    raise exception 'ASSERT: an attachment path of another user was accepted';
  exception when sqlstate '22023' then null;
  end;

  -- طلب صالح: النص والمرفق محفوظان والحالة new.
  v := public.aani_admin_submit_appeal('سبب اعتراض واضح', 'a0000000-0000-0000-0000-000000000004/photo.png');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: a valid appeal was refused: %', v;
  end if;

  -- منع طعن ثانٍ أثناء وجود طلب مفتوح.
  begin
    perform public.aani_admin_submit_appeal('سبب اعتراض واضح', 'a0000000-0000-0000-0000-000000000004/photo.png');
    raise exception 'ASSERT: a duplicate open appeal was accepted';
  exception when sqlstate '22023' then null;
  end;

  v := public.aani_admin_my_suspension();
  if (v -> 'canAppeal')::boolean is not false then
    raise exception 'ASSERT: canAppeal must be false while an appeal is open';
  end if;
  if v -> 'appeal' ->> 'status' is distinct from 'new' then
    raise exception 'ASSERT: the new appeal must be readable';
  end if;
  if v -> 'appeal' -> 'attachments' -> 0 ->> 'path' is null then
    raise exception 'ASSERT: the appeal attachment path must be stored';
  end if;

  -- الكتابة الاجتماعية محجوبة على الحساب المعطّل (fail-closed).
  begin
    perform public.aani_guard_not_suspended();
    raise exception 'ASSERT: a suspended account was allowed to write';
  exception when insufficient_privilege then null;
  end;
end
$$;

reset role;

-- 7) قرار المراجعة: الرفض بلا سبب مرفوض، والقرار مكرر ممنوع، والرفض يبقي التعطيل.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

do $$
declare
  v_id uuid;
  v jsonb;
begin
  select a.id into v_id
  from public.aani_admin_appeals a
  where a.user_id = 'a0000000-0000-0000-0000-000000000004'
  order by a.created_at desc
  limit 1;
  if v_id is null then
    raise exception 'ASSERT: the submitted appeal is missing';
  end if;

  begin
    perform public.aani_admin_review_appeal(v_id, 'rejected', null);
    raise exception 'ASSERT: a rejection without a reason was accepted';
  exception when sqlstate '22023' then null;
  end;

  v := public.aani_admin_review_appeal(v_id, 'rejected', 'مخالفة سياسة النشر');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: rejecting the appeal failed: %', v;
  end if;
  if (v ->> 'still_suspended')::boolean is not true then
    raise exception 'ASSERT: a rejection must keep the suspension';
  end if;

  -- القرار الثاني على الطعن نفسه ممنوع.
  begin
    perform public.aani_admin_review_appeal(v_id, 'accepted', 'قرار ثانٍ');
    raise exception 'ASSERT: a second decision on the same appeal was applied';
  exception when sqlstate '22023' then null;
  end;

  v := public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004');
  if (v -> 'suspended')::boolean is not true then
    raise exception 'ASSERT: a rejected appeal must keep the account suspended';
  end if;
end
$$;

reset role;

-- 8) المستخدم يرى نتيجة الرفض وسبب القرار، ويبقى معطّلاً، ويستطيع طعناً جديداً.
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

do $$
declare v jsonb;
begin
  v := public.aani_admin_my_suspension();
  if (v -> 'suspended')::boolean is not true then
    raise exception 'ASSERT: a rejected appeal must keep the account suspended';
  end if;
  if v -> 'appeal' ->> 'status' is distinct from 'rejected' then
    raise exception 'ASSERT: the rejection must reach the user';
  end if;
  if v -> 'appeal' ->> 'review_note' is distinct from 'مخالفة سياسة النشر' then
    raise exception 'ASSERT: the decision reason must reach the user';
  end if;

  if (public.aani_admin_submit_appeal('طعن ثانٍ بعد الرفض', 'a0000000-0000-0000-0000-000000000004/photo2.png') ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: a new appeal after a resolved one was refused';
  end if;
end
$$;

reset role;

-- 9) قبول الطعن يعيد التفعيل خادمياً ويُسجّل القرار في التدقيق.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

do $$
declare
  v_id uuid;
  v jsonb;
begin
  select a.id into v_id
  from public.aani_admin_appeals a
  where a.user_id = 'a0000000-0000-0000-0000-000000000004'
    and a.status = 'new'
  order by a.created_at desc
  limit 1;
  if v_id is null then
    raise exception 'ASSERT: the second appeal is missing';
  end if;

  v := public.aani_admin_review_appeal(v_id, 'accepted', 'قبول الطعن');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: accepting the appeal failed: %', v;
  end if;
  if (v ->> 'still_suspended')::boolean is not false then
    raise exception 'ASSERT: the account must not stay suspended after acceptance';
  end if;

  v := public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004');
  if (v -> 'suspended')::boolean is not false then
    raise exception 'ASSERT: the reinstated account must not be reported suspended';
  end if;
  if v ->> 'suspensionState' is distinct from 'reinstated' then
    raise exception 'ASSERT: suspensionState must be reinstated, got %', v ->> 'suspensionState';
  end if;

  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'review_appeal' and target_id = v_id
  ) then
    raise exception 'ASSERT: the review decision must be audited';
  end if;
end
$$;

reset role;

-- 10) المستخدم بعد القبول: لا شاشة تعطيل، والطعن مقبول، والكتابة مسموحة.
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

do $$
declare v jsonb;
begin
  v := public.aani_admin_my_suspension();
  if (v -> 'suspended')::boolean is not false then
    raise exception 'ASSERT: the reinstated account must read suspended=false';
  end if;
  if v -> 'appeal' ->> 'status' is distinct from 'accepted' then
    raise exception 'ASSERT: the accepted decision must reach the user';
  end if;

  -- الكتابة لم تعد محجوبة.
  perform public.aani_guard_not_suspended();
end
$$;

reset role;

-- 11) التعطيل المؤقت المنتهي: لا يُعرض فعّالاً في اللوحة ولا يمنع المستخدم.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

select (public.aani_admin_suspend_user(
  'a0000000-0000-0000-0000-000000000004',
  'تعطيل مؤقت للاختبار',
  now() + interval '2 hours'
) ->> 'suspension_id') as temp_susp_id \gset

reset role;

-- تُنهي القاعدة المدة كما تفعل الساعة (بلا تغيير حالة الصف نفسه).
update public.aani_admin_suspensions
  set end_at = now() - interval '1 minute'
  where id = :'temp_susp_id'::uuid;

set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

do $$
declare v jsonb;
begin
  v := public.aani_admin_my_suspension();
  if (v -> 'suspended')::boolean is not false then
    raise exception 'ASSERT: an expired suspension must not block the account';
  end if;
end
$$;

reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

do $$
declare v jsonb;
begin
  v := public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004');
  if (v -> 'suspended')::boolean is not false then
    raise exception 'ASSERT: the admin panel must not show an expired suspension as active';
  end if;
  if (v -> 'suspension')::text is distinct from 'null' then
    raise exception 'ASSERT: no effective suspension row must be returned';
  end if;
  if v ->> 'suspensionState' is distinct from 'expired' then
    raise exception 'ASSERT: suspensionState must be expired, got %', v ->> 'suspensionState';
  end if;
end
$$;

reset role;

-- 12) حساب بلا تعطيل فعّال لا يقدّم طعناً.
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);

do $$
begin
  begin
    perform public.aani_admin_submit_appeal('سبب اعتراض واضح', 'a0000000-0000-0000-0000-000000000001/photo.png');
    raise exception 'ASSERT: an appeal was accepted for an account without an active suspension';
  exception when sqlstate '22023' then null;
  end;
end
$$;

reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 13) لا يمسّ RBAC ولا الحسابات المالية أو الرسمية في هذه الترحيلة.
do $$
begin
  if public.aani_admin_has_permission('financial.balance.read') then
    raise exception 'ASSERT: financial permissions leaked to the admin scope';
  end if;
  if public.aani_admin_has_permission('core.official.publish') then
    raise exception 'ASSERT: official publishing leaked to the admin scope';
  end if;
end
$$;
