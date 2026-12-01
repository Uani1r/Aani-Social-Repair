-- اختبار نظام التعطيل والطعون الكامل (PostgreSQL 17، بيئة معزولة).
--
-- يُشغَّل بعد تطبيق الترحيلات 20271201000000 … 20271206000000 على harness
-- aani_admin_panel_schema.sql. لا يستخدم Supabase الإنتاجي ولا بيانات حقيقية،
-- ولا ينفّذ حذف حساب حقيقي.
--
-- يثبت: الصلاحية الخادمية، حماية الحسابات الأساسية، سبب التعطيل الحقيقي، منع
-- الكتابة للمعطّل (fail-closed)، نص ومرفق الطعن، منع الطعن المكرر، قرار واحد،
-- القبول يعيد التفعيل، الرفض يبقيه مع سبب مرئي، والتعطيل المنتهي لا يُعرض فعّالاً.
--
-- جداول الإدارة ليست ممنوحة للعميل (revoke)، فكل القراءة هنا عبر الدوال
-- المصرّح بها (my_suspension / user_details / read_audit) لا عبر الجداول.

\set ON_ERROR_STOP on

\set fin 'a0000000-0000-0000-0000-000000000001'
\set adm1 'a0000000-0000-0000-0000-000000000002'
\set off 'a0000000-0000-0000-0000-000000000003'
\set usr 'a0000000-0000-0000-0000-000000000004'

-- ——— أدوات الاختبار (تعمل بصلاحية المستدعي: SECURITY INVOKER افتراضياً) ———
create or replace function public.aani_test_assert(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is not true then
    raise exception 'ASSERT: %', p_message;
  end if;
end
$$;

create or replace function public.aani_test_expect_suspend(
  p_user_id uuid, p_reason text, p_end_at timestamptz, p_state text
)
returns void
language plpgsql
as $$
begin
  begin
    perform public.aani_admin_suspend_user(p_user_id, p_reason, p_end_at);
  exception when others then
    if sqlstate <> p_state then
      raise exception 'ASSERT: suspend expected %, got % (%)', p_state, sqlstate, sqlerrm;
    end if;
    return;
  end;
  raise exception 'ASSERT: suspend succeeded but % was expected', p_state;
end
$$;

create or replace function public.aani_test_expect_submit(
  p_reason text, p_path text, p_state text
)
returns void
language plpgsql
as $$
begin
  begin
    perform public.aani_admin_submit_appeal(p_reason, p_path);
  exception when others then
    if sqlstate <> p_state then
      raise exception 'ASSERT: submit expected %, got % (%)', p_state, sqlstate, sqlerrm;
    end if;
    return;
  end;
  raise exception 'ASSERT: submit succeeded but % was expected', p_state;
end
$$;

create or replace function public.aani_test_expect_review(
  p_appeal_id uuid, p_decision text, p_note text, p_state text
)
returns void
language plpgsql
as $$
begin
  begin
    perform public.aani_admin_review_appeal(p_appeal_id, p_decision, p_note);
  exception when others then
    if sqlstate <> p_state then
      raise exception 'ASSERT: review expected %, got % (%)', p_state, sqlstate, sqlerrm;
    end if;
    return;
  end;
  raise exception 'ASSERT: review succeeded but % was expected', p_state;
end
$$;

create or replace function public.aani_test_expect_write(p_state text)
returns void
language plpgsql
as $$
begin
  begin
    insert into public.aani_test_guarded (note) values ('محاولة كتابة');
  exception when others then
    if sqlstate <> p_state then
      raise exception 'ASSERT: write expected %, got % (%)', p_state, sqlstate, sqlerrm;
    end if;
    return;
  end;
  raise exception 'ASSERT: write passed but % was expected', p_state;
end
$$;

-- جدول اختباري يحمل المشغّل نفسه الذي تحمله جداول المحتوى، فالاختبار يقيس
-- الفرض الحقيقي (BEFORE ROW + security definer) لا نداءً مباشراً للدالة.
create table if not exists public.aani_test_guarded (
  id integer primary key default 1,
  note text
);
drop trigger if exists aani_test_guarded_all on public.aani_test_guarded;
create trigger aani_test_guarded_all
  before insert or update or delete on public.aani_test_guarded
  for each row execute function public.aani_guard_not_suspended();
grant select, insert, update, delete on public.aani_test_guarded to authenticated;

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

  -- سياسة RLS تقييدية على قراءة المحتوى للحساب المعطّل (لا تُوسّع أي صلاحية).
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

-- 2) من لا يملك admin.users.suspend لا يعطّل حساباً (المالي).
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
select public.aani_test_expect_suspend('a0000000-0000-0000-0000-000000000004', 'محاولة', null, '42501');

-- 3) الحسابات المحمية/الرسمية لا تُعطّل، والحساب العادي يُعطّل بسبب محفوظ.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

select public.aani_test_expect_suspend('a0000000-0000-0000-0000-000000000001', 'محاولة', null, '42501');
select public.aani_test_expect_suspend('a0000000-0000-0000-0000-000000000003', 'محاولة', null, '42501');

select public.aani_test_assert(
  (public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000004', 'إساءة متكررة في النشر', null) ->> 'ok')::boolean,
  'suspending a normal account must succeed'
);

-- 4) تفاصيل الحساب تعرض التعطيل الفعّال وحده مع سببه الحقيقي.
select public.aani_test_assert(
  (public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004') -> 'suspended')::boolean,
  'user details must report an effective suspension'
);
select public.aani_test_assert(
  (public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004') ->> 'suspensionState') = 'active',
  'suspensionState must be active'
);
select public.aani_test_assert(
  (public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004') -> 'suspension' ->> 'reason') = 'إساءة متكررة في النشر',
  'the real suspension reason must be shown'
);

-- 5) المستخدم المعطّل: شاشة التعطيل من الخادم، والطعن يتحقق من النص والمرفق.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

select public.aani_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean,
  'the suspended user must read suspended=true'
);
select public.aani_test_assert(
  (public.aani_admin_my_suspension() ->> 'canAppeal')::boolean,
  'one appeal must be possible'
);
select public.aani_test_assert(
  (public.aani_admin_my_suspension() -> 'suspension' ->> 'reason') is not null,
  'the suspension reason must reach its owner'
);

-- نص أقل من 5 أحرف بعد إزالة المسافات مرفوض.
select public.aani_test_expect_submit('  أ ب  ', 'a0000000-0000-0000-0000-000000000004/photo.png', '22023');
-- مرفق غائب مرفوض.
select public.aani_test_expect_submit('سبب اعتراض واضح', '', '22023');
-- مسار مرفق لمستخدم آخر مرفوض (لا استبدال مرفقات الآخرين).
select public.aani_test_expect_submit('سبب اعتراض واضح', 'a0000000-0000-0000-0000-000000000003/photo.png', '22023');

-- طلب صالح: النص والمرفق محفوظان والحالة new.
select (public.aani_admin_submit_appeal(
  'سبب اعتراض واضح', 'a0000000-0000-0000-0000-000000000004/photo.png'
) ->> 'appeal_id') as appeal1 \gset

select public.aani_test_assert(:'appeal1' is not null, 'a valid appeal must be created');

-- منع طعن ثانٍ أثناء وجود طلب مفتوح.
select public.aani_test_expect_submit('سبب اعتراض واضح', 'a0000000-0000-0000-0000-000000000004/photo2.png', '22023');

select public.aani_test_assert(
  (public.aani_admin_my_suspension() ->> 'canAppeal')::boolean is false,
  'canAppeal must be false while an appeal is open'
);
select public.aani_test_assert(
  (public.aani_admin_my_suspension() -> 'appeal' ->> 'status') = 'new',
  'the new appeal must be readable'
);
select public.aani_test_assert(
  (public.aani_admin_my_suspension() -> 'appeal' -> 'attachments' -> 0 ->> 'path') is not null,
  'the appeal attachment path must be stored'
);

-- الكتابة الاجتماعية محجوبة على الحساب المعطّل (fail-closed) عبر المشغّل.
select public.aani_test_assert(
  exists (select 1 from pg_trigger where tgfoid = 'public.aani_guard_not_suspended'::regproc),
  'the suspend guard triggers must exist on the content tables'
);
select public.aani_test_expect_write('42501');

-- 6) قرار المراجعة: الرفض بلا سبب مرفوض، والقرار مكرر ممنوع، والرفض يبقي التعطيل.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

select public.aani_test_expect_review(:'appeal1'::uuid, 'rejected', null, '22023');

select public.aani_test_assert(
  (public.aani_admin_review_appeal(:'appeal1'::uuid, 'rejected', 'مخالفة سياسة النشر') ->> 'still_suspended')::boolean,
  'a rejection must keep the suspension'
);
-- القرار الثاني على الطعن نفسه ممنوع.
select public.aani_test_expect_review(:'appeal1'::uuid, 'accepted', 'قرار ثانٍ', '22023');
select public.aani_test_assert(
  (public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004') -> 'suspended')::boolean,
  'a rejected appeal must keep the account suspended'
);

-- 7) المستخدم يرى نتيجة الرفض وسبب القرار، ويستطيع طعناً جديداً.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

select public.aani_test_assert(
  (public.aani_admin_my_suspension() -> 'appeal' ->> 'status') = 'rejected',
  'the rejection must reach the user'
);
select public.aani_test_assert(
  (public.aani_admin_my_suspension() -> 'appeal' ->> 'review_note') = 'مخالفة سياسة النشر',
  'the decision reason must reach the user'
);

select (public.aani_admin_submit_appeal(
  'طعن ثانٍ بعد الرفض', 'a0000000-0000-0000-0000-000000000004/photo3.png'
) ->> 'appeal_id') as appeal2 \gset
select public.aani_test_assert(:'appeal2' is not null, 'a new appeal after a resolved one must be accepted');

-- 8) قبول الطعن يعيد التفعيل خادمياً.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

select public.aani_test_assert(
  (public.aani_admin_review_appeal(:'appeal2'::uuid, 'accepted', 'قبول الطعن') ->> 'still_suspended')::boolean is false,
  'the account must not stay suspended after acceptance'
);
select public.aani_test_assert(
  (public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004') -> 'suspended')::boolean is false,
  'the reinstated account must not be reported suspended'
);
select public.aani_test_assert(
  (public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004') ->> 'suspensionState') = 'reinstated',
  'suspensionState must be reinstated'
);

-- القرار مسجّل في التدقيق (يُقرأ من الجدول بصلاحية المالك، فالعميل لا يقرأه).
reset role;
do $$
begin
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'review_appeal'
      and target_id = (
        select id from public.aani_admin_appeals
        where user_id = 'a0000000-0000-0000-0000-000000000004'
        order by created_at desc
        limit 1
      )
  ) then
    raise exception 'ASSERT: the review decision must be audited';
  end if;
end
$$;

-- 9) المستخدم بعد القبول: لا شاشة تعطيل، والطعن مقبول، والكتابة مسموحة.
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

select public.aani_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean is false,
  'the reinstated account must read suspended=false'
);
select public.aani_test_assert(
  (public.aani_admin_my_suspension() -> 'appeal' ->> 'status') = 'accepted',
  'the accepted decision must reach the user'
);
-- الكتابة لم تعد محجوبة.
insert into public.aani_test_guarded (note) values ('كتابة بعد إعادة التفعيل');

-- 10) التعطيل المؤقت المنتهي: لا يُعرض فعّالاً في اللوحة ولا يمنع المستخدم.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

select (public.aani_admin_suspend_user(
  'a0000000-0000-0000-0000-000000000004',
  'تعطيل مؤقت للاختبار',
  now() + interval '2 hours'
) ->> 'suspension_id') as temp_susp \gset

reset role;

-- تُنهي القاعدة المدة كما تفعل الساعة (بلا تغيير حالة الصف نفسه).
update public.aani_admin_suspensions
  set end_at = now() - interval '1 minute'
  where id = :'temp_susp'::uuid;

set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
select public.aani_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean is false,
  'an expired suspension must not block the account'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

select public.aani_test_assert(
  (public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004') ->> 'suspended')::boolean is false,
  'the admin panel must not show an expired suspension as active'
);
select public.aani_test_assert(
  (public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004') -> 'suspension') = 'null'::jsonb,
  'no effective suspension row must be returned'
);
select public.aani_test_assert(
  (public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004') ->> 'suspensionState') = 'expired',
  'suspensionState must be expired'
);

-- 11) حساب بلا تعطيل فعّال لا يقدّم طعناً.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
select public.aani_test_expect_submit('سبب اعتراض واضح', 'a0000000-0000-0000-0000-000000000001/photo.png', '22023');

reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 12) لا يمسّ RBAC ولا الحسابات المالية أو الرسمية في هذه الترحيلة.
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


-- 13) قبول طعن والحساب يحمل تعطيلاً فعّالاً آخر: القبول لا يوحي بالاستعادة.
-- المسار العادي يمنع تعطيلين متزامنين؛ هنا يُحاكى صف تعطيل قديم قائم (بيانات
-- ترحيل) لاختبار قرار القبول وحده: يُرفع التعطيل الذي يخص الطعن، ويبقى الآخر
-- فعّالاً، فيبقى الحساب معطّلاً وتعود الكتابة محجوبة.
reset role;
insert into public.aani_admin_suspensions (user_id, admin_id, reason, state, start_at, end_at)
values
  ('a0000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000002',
   'تعطيل قائم أول', 'active', now() - interval '2 days', null),
  ('a0000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000002',
   'تعطيل قائم ثانٍ', 'active', now() - interval '1 day', null);

set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

select public.aani_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean,
  'two effective suspensions must block the account'
);
select public.aani_test_assert(
  (public.aani_admin_my_suspension() -> 'suspension' ->> 'reason') = 'تعطيل قائم ثانٍ',
  'the newest effective suspension must be the one shown to its owner'
);

-- الطعن يُقدَّم على التعطيل الأحدث (ترتيب start_at تنازلياً).
select (public.aani_admin_submit_appeal(
  'طعن على التعطيل الأحدث', 'a0000000-0000-0000-0000-000000000004/multi.png'
) ->> 'appeal_id') as appeal3 \gset
select public.aani_test_assert(:'appeal3' is not null, 'the appeal on the newest suspension must be created');

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

-- القبول يرفع تعطيلاً واحداً فقط، ويُعلن بقاء التعطيل في النتيجة نفسها.
select public.aani_admin_review_appeal(
  :'appeal3'::uuid, 'accepted', 'قبول الأول فقط'
) as review3 \gset
select public.aani_test_assert(
  (:'review3'::jsonb ->> 'still_suspended')::boolean,
  'accepting one appeal must report the remaining suspension'
);
select public.aani_test_assert(
  (:'review3'::jsonb ->> 'suspension_state') = 'active',
  'the state returned with the acceptance must stay active'
);
select public.aani_test_assert(
  (public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004') ->> 'suspensionState') = 'active',
  'the admin panel must still show an active suspension'
);
select public.aani_test_assert(
  (public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004') -> 'suspension' ->> 'reason') = 'تعطيل قائم أول',
  'the remaining suspension must be shown, not the lifted one'
);

-- المستخدم: لا استعادة، والتعطيل المتبقي هو المعروض، وطعن جديد ممكن عليه.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

select public.aani_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean,
  'the user must still read suspended=true after one acceptance'
);
select public.aani_test_assert(
  (public.aani_admin_my_suspension() -> 'suspension' ->> 'reason') = 'تعطيل قائم أول',
  'the remaining suspension must be the one shown to the user'
);
select public.aani_test_assert(
  (public.aani_admin_my_suspension() ->> 'canAppeal')::boolean,
  'a new appeal must be possible for the remaining suspension'
);
-- الكتابة الاجتماعية تبقى محجوبة (fail-closed).
select public.aani_test_expect_write('42501');

-- تنظيف: يُرفع التعطيل المتبقي مباشرة بصلاحية المالك، فيبقى المخطط للاختبار
-- التالي كما كان قبل هذا القسم.
reset role;
update public.aani_admin_suspensions
  set state = 'reinstated', updated_at = now()
  where user_id = 'a0000000-0000-0000-0000-000000000004'
    and state = 'active';

select set_config('request.jwt.claim.sub', '', false);
