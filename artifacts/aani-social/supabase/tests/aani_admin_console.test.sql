-- اختبار لوحة الإدارة الجديدة (الترحيل 20261129155915) على PostgreSQL مؤقت.
--
-- يُشغَّل بعد: harness/aani_admin_console_schema.sql ثم الترحيلات 20271201000000،
-- 20271201000001، 20261129155915. لا يلمس أي مشروع Supabase حقيقي.
--
-- يثبت أن كل شيء في اللوحة حقيقي أو مرفوض صراحةً:
--   * الأعداد من الجداول، البحث خادمي، والصفحات (لا كل الحسابات).
--   * تفاصيل الحساب: الحقول المسموحة فقط + تدقيق لكل عرض حساس، ولا توثيق/دولة/IP
--     مخترع، ولا كلمة مرور ولا رمز جهاز.
--   * التعطيل وإعادة التفعيل، وحماية الحسابات الأساسية ومنع تعطيل الذات.
--   * محادثة الطعن: تخزين الرد وقراءته، والقرار يقبل فيعيد التفعيل خادمياً.
--   * سجل الترويج الحقيقي، وحسم البلاغ مرة واحدة فقط.
--   * مراجعة الرسائل: لا محتوى، ولا منحة، ورفض خادمي منظّم.
--   * صلاحيات: التفويض معطّل (مالي/أدوار/ذات) ويُسجّل رفضه.
--   * سجل التدقيق: أسماء عرض وأسماء منفّذ وهدف، فلاتر وبحث وصفحات.
--   * فحص النظام: أرقام حقيقية، وعلامات معطّلة معلنة، بلا أي سرّ.
--   * المالي والرسمي والعادي ممنوعون من كل دالة جديدة (fail-closed).
--   * لا قراءة مباشرة لأي جدول حساس من العميل.

\set ON_ERROR_STOP on

\set fin 'a0000000-0000-0000-0000-000000000001'
\set adm 'a0000000-0000-0000-0000-000000000002'
\set off 'a0000000-0000-0000-0000-000000000003'
\set usr 'a0000000-0000-0000-0000-000000000004'
\set tgt 'a0000000-0000-0000-0000-000000000005'
\set post1 'c0000000-0000-0000-0000-000000000001'
\set report1 'e0000000-0000-0000-0000-000000000001'
\set storyreport1 'f0000000-0000-0000-0000-000000000001'

-- 0) إعادة الحالة القابلة للتغيّر حتى يبقى الاختبار قابلاً لإعادة التشغيل بعد
--    تطبيق الترحيلات مرة ثانية (idempotency) في نفس المهمة.
--    (psql لا يستبدل المتغيّرات داخل النصوص المقتبسة بـ$$، لذلك تُمرّر المعرّفات
--    إلى كتل plpgsql عبر إعدادات جلسة: test.*.)
select set_config('test.report1', :'report1', false);

truncate table
  public.aani_admin_audit_log,
  public.aani_admin_suspension_history,
  public.aani_admin_suspensions,
  public.aani_admin_appeals,
  public.aani_admin_appeal_messages,
  public.aani_admin_post_recommendations,
  public.aani_admin_message_review_grants,
  public.aani_admin_message_review_log;

update public.reports
  set status = 'pending', resolved_at = null, resolved_by = null,
      resolution = null, resolution_note = '', details = ''
  where id = :'report1';

update public.story_reports
  set status = 'pending', resolved_at = null, resolved_by = null,
      resolution = null, resolution_note = '', details = ''
  where id = :'storyreport1';

-- 1) الصلاحيات: الدوال الجديدة مُنحت لـauthenticated وحدها، ولا جدول حساس مقروء.
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.aani_admin_console_counts()',
    'public.aani_admin_list_users(text,integer,integer)',
    'public.aani_admin_user_details(uuid)',
    'public.aani_admin_list_appeal_threads(text,integer,integer)',
    'public.aani_admin_appeal_messages(uuid)',
    'public.aani_admin_appeal_reply(uuid,text)',
    'public.aani_admin_promotion_log(integer,integer)',
    'public.aani_admin_list_reports(text,integer,integer,text)',
    'public.aani_admin_resolve_report(text,uuid,text,text)',
    'public.aani_admin_report_details(text,uuid)',
    'public.aani_admin_decide_report(text,uuid,text,text,integer)',
    'public.aani_admin_message_review_queue(text,integer,integer)',
    'public.aani_admin_read_audit_page(integer,integer,text,text)',
    'public.aani_admin_system_health()',
    'public.aani_admin_list_admin_accounts()'
  ] loop
    if not has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception 'ASSERT: authenticated must execute %', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'execute') then
      raise exception 'ASSERT: anon must NOT execute %', v_fn;
    end if;
  end loop;

  if has_function_privilege('authenticated', 'public._aani_admin_require(text)', 'execute') then
    raise exception 'ASSERT: internal guard must not be callable by clients';
  end if;
  if has_function_privilege('authenticated', 'public._aani_admin_write_audit(text,text,uuid,text,text,text,text,boolean)', 'execute') then
    raise exception 'ASSERT: audit writer must not be callable by clients';
  end if;

  -- لا قراءة مباشرة لأي جدول حساس (الحماية بالدوال وحدها).
  if has_table_privilege('authenticated', 'public.aani_admin_audit_log', 'select') then
    raise exception 'ASSERT: audit log must not be readable directly';
  end if;
  if has_table_privilege('authenticated', 'public.aani_admin_accounts', 'select') then
    raise exception 'ASSERT: admin accounts must not be readable directly';
  end if;
  if has_table_privilege('authenticated', 'public.aani_admin_suspensions', 'select') then
    raise exception 'ASSERT: suspensions must not be readable directly';
  end if;
  if has_table_privilege('authenticated', 'public.aani_admin_appeals', 'select') then
    raise exception 'ASSERT: appeals must not be readable directly';
  end if;
  if has_table_privilege('authenticated', 'public.aani_admin_appeal_messages', 'select') then
    raise exception 'ASSERT: appeal conversation must not be readable directly';
  end if;
  if has_table_privilege('authenticated', 'public.aani_admin_message_review_grants', 'select') then
    raise exception 'ASSERT: review grants must not be readable directly';
  end if;
end
$$;

-- 2) المالي والرسمي والعادي ممنوعون من كل دالة جديدة.
set role authenticated;

do $$
declare
  v_sub text;
  v_call text;
  v_subs text[] := array[
    'a0000000-0000-0000-0000-000000000001',
    'a0000000-0000-0000-0000-000000000003',
    'a0000000-0000-0000-0000-000000000005'
  ];
  v_calls text[] := array[
    'select public.aani_admin_console_counts()',
    'select public.aani_admin_list_users(null, 20, 0)',
    'select public.aani_admin_user_details(''a0000000-0000-0000-0000-000000000004'')',
    'select public.aani_admin_list_appeal_threads(null, 20, 0)',
    'select public.aani_admin_appeal_messages(''00000000-0000-0000-0000-000000000000'')',
    'select public.aani_admin_appeal_reply(''00000000-0000-0000-0000-000000000000'', ''نص'')',
    'select public.aani_admin_promotion_log(20, 0)',
    'select public.aani_admin_list_reports(''pending'', 20, 0, null)',
    'select public.aani_admin_resolve_report(''post'', ''00000000-0000-0000-0000-000000000000'', ''resolved'', ''ملاحظة'')',
    'select public.aani_admin_message_review_queue(null, 20, 0)',
    'select public.aani_admin_read_audit_page(20, 0, ''all'', null)',
    'select public.aani_admin_system_health()',
    'select public.aani_admin_list_admin_accounts()'
  ];
begin
  foreach v_sub in array v_subs loop
    perform set_config('request.jwt.claim.sub', v_sub, false);
    foreach v_call in array v_calls loop
      begin
        execute v_call;
        raise exception 'ASSERT: % succeeded for a non-admin session (%)', v_call, v_sub;
      exception
        when insufficient_privilege then
          null;
      end;
    end loop;
  end loop;

  -- بلا جلسة إطلاقاً.
  perform set_config('request.jwt.claim.sub', '', false);
  begin
    perform public.aani_admin_console_counts();
    raise exception 'ASSERT: counts must fail without a session';
  exception
    when insufficient_privilege then
      null;
  end;
end
$$;

-- 3) جلسة إدارية: الأعداد الحقيقية من الجداول.
select set_config('request.jwt.claim.sub', :'adm', false);

do $$
declare
  v jsonb;
begin
  v := public.aani_admin_console_counts();
  if (v ->> 'users')::int <> 5 then
    raise exception 'ASSERT: users count expected 5, got %', v ->> 'users';
  end if;
  if (v ->> 'reports')::int <> 1 then
    raise exception 'ASSERT: pending post reports must be counted from the table, got %', v ->> 'reports';
  end if;
  if (v ->> 'messageReviewEligible')::int <> 1 then
    raise exception 'ASSERT: review-eligible accounts must come from pending reports, got %', v ->> 'messageReviewEligible';
  end if;
  if (v ->> 'devices')::int <> 1 then
    raise exception 'ASSERT: active devices must exclude revoked ones, got %', v ->> 'devices';
  end if;
  if (v ->> 'promotions')::int <> 0 then
    raise exception 'ASSERT: no promotion yet, got %', v ->> 'promotions';
  end if;
  if (v ->> 'appeals')::int <> 0 then
    raise exception 'ASSERT: no appeal yet, got %', v ->> 'appeals';
  end if;
end
$$;

-- 4) قائمة الحسابات: بحث خادمي بالاسم الكامل واسم المستخدم، وصفحات.
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_list_users(null, 1, 0);
  if (v ->> 'total')::int <> 5 then
    raise exception 'ASSERT: total must come from the table, got %', v ->> 'total';
  end if;
  if jsonb_array_length(v -> 'rows') <> 1 then
    raise exception 'ASSERT: the server must page, not return every account';
  end if;

  v := public.aani_admin_list_users('target_user', 20, 0);
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: search by username must find exactly one account';
  end if;
  if jsonb_array_length(v -> 'rows') <> 1 then
    raise exception 'ASSERT: search must return the matching row';
  end if;

  v := public.aani_admin_list_users('حساب هدف', 20, 0);
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: search by full name must work, got %', v ->> 'total';
  end if;

  v := public.aani_admin_list_users(null, 500, 0);
  if (v ->> 'limit')::int > 50 then
    raise exception 'ASSERT: limit must be clamped on the server, got %', v ->> 'limit';
  end if;
end
$$;

-- 5) تفاصيل المستخدم: الحقول المسموحة فقط، وكل عرض يُسجَّل.
do $$
declare
  v_before jsonb;
  v_after jsonb;
  v jsonb;
  v_device jsonb;
begin
  v_before := public.aani_admin_read_audit_page(50, 0, 'all', null);
  v := public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004');

  if v ->> 'email' is distinct from 'normal@example.com' then
    raise exception 'ASSERT: email must come from the server, got %', v ->> 'email';
  end if;
  if v ->> 'fullName' is distinct from 'مستخدم عادي' then
    raise exception 'ASSERT: full name expected, got %', v ->> 'fullName';
  end if;
  if (v ->> 'country') is not null then
    raise exception 'ASSERT: country has no source in the schema and must stay null';
  end if;
  if (v ->> 'ipAddress') is not null then
    raise exception 'ASSERT: no IP address may be invented or collected';
  end if;
  if (v ->> 'verified') is not null then
    raise exception 'ASSERT: verification badge must not be invented';
  end if;
  if v ? 'password' or v ? 'encrypted_password' then
    raise exception 'ASSERT: details must never expose credentials';
  end if;

  if jsonb_array_length(v -> 'devices') <> 2 then
    raise exception 'ASSERT: both devices expected, got %', jsonb_array_length(v -> 'devices');
  end if;
  for v_device in select * from jsonb_array_elements(v -> 'devices') loop
    if v_device ? 'token' then
      raise exception 'ASSERT: device token must never be exposed';
    end if;
  end loop;

  v_after := public.aani_admin_read_audit_page(50, 0, 'all', null);
  if (v_after ->> 'total')::int <= (v_before ->> 'total')::int then
    raise exception 'ASSERT: reading sensitive details must be audited';
  end if;
  if (v ->> 'suspension') is not null then
    raise exception 'ASSERT: no suspension expected yet';
  end if;
end
$$;

-- 6) التعطيل: حماية الحسابات الأساسية، ومنع تعطيل الذات.
do $$
begin
  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000003', 'محاولة', null);
    raise exception 'ASSERT: a protected account must not be suspended';
  exception
    when insufficient_privilege then null;
  end;

  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000001', 'محاولة', null);
    raise exception 'ASSERT: the financial account must not be suspended';
  exception
    when insufficient_privilege then null;
  end;

  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000002', 'محاولة', null);
    raise exception 'ASSERT: an admin must not suspend their own account';
  exception
    when sqlstate '22023' then null;
  end;

  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000004', 'بدون تاريخ صالح', now() - interval '1 hour');
    raise exception 'ASSERT: a past end date must be refused';
  exception
    when sqlstate '22023' then null;
  end;
end
$$;

-- 7) تعطيل مؤقت ثم إعادة تفعيل، ويظهر ذلك في القائمة.
select (public.aani_admin_suspend_user(
  'a0000000-0000-0000-0000-000000000004',
  'إساءة متكررة',
  now() + interval '2 days'
) ->> 'suspension_id') as temp_susp_id \gset

do $$
declare
  v jsonb;
begin
  v := public.aani_admin_list_users('normal_user', 20, 0);
  if (v -> 'rows' -> 0 ->> 'suspended')::boolean is not true then
    raise exception 'ASSERT: an active suspension must show in the account list';
  end if;
end
$$;

select public.aani_admin_reinstate_user(:'temp_susp_id', 'تعطيل خاطئ') ->> 'ok' as reinstate_ok \gset

select set_config('test.reinstate_ok', :'reinstate_ok', false);

do $$
declare
  v jsonb;
begin
  if current_setting('test.reinstate_ok', true) is distinct from 'true' then
    raise exception 'ASSERT: reinstatement must succeed';
  end if;
  v := public.aani_admin_list_users('normal_user', 20, 0);
  if (v -> 'rows' -> 0 ->> 'suspended')::boolean then
    raise exception 'ASSERT: a reinstated account must not be suspended';
  end if;
end
$$;

-- 8) محادثة الطعن: تعطيل دائم، ثم طعن من المستخدم، ثم محادثة حقيقية.
select (public.aani_admin_suspend_user(
  'a0000000-0000-0000-0000-000000000004',
  'مخالفة شروط النشر',
  null
) ->> 'suspension_id') as perm_susp_id \gset

-- الطعن يقدّمه المستخدم نفسه (auth.uid() = صاحب التعطيل).
select set_config('request.jwt.claim.sub', :'usr', false);

select (public.aani_admin_submit_appeal(
  :'perm_susp_id',
  'لم أخالف الشروط، أرجو المراجعة',
  'أرفقت توضيحاً'
) ->> 'appeal_id') as appeal_id \gset

select set_config('test.appeal_id', :'appeal_id', false);

do $$
begin
  if coalesce(current_setting('test.appeal_id', true), '') = '' then
    raise exception 'ASSERT: the appeal must be stored for the suspended user';
  end if;
end
$$;

-- العودة إلى الجلسة الإدارية للقراءة والقرار.
select set_config('request.jwt.claim.sub', :'adm', false);

do $$
declare
  v jsonb;
  v_count jsonb;
begin
  v_count := public.aani_admin_console_counts();
  if (v_count ->> 'appeals')::int <> 1 then
    raise exception 'ASSERT: the open appeal must be counted, got %', v_count ->> 'appeals';
  end if;

  v := public.aani_admin_list_appeal_threads('normal_user', 20, 0);
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: the appeal thread must be listed';
  end if;
  if v -> 'rows' -> 0 ->> 'appeal_reason' is distinct from 'لم أخالف الشروط، أرجو المراجعة' then
    raise exception 'ASSERT: the appeal text must come from the database';
  end if;
  if v -> 'rows' -> 0 ->> 'suspension_reason' is distinct from 'مخالفة شروط النشر' then
    raise exception 'ASSERT: the ban reason must come from the suspension';
  end if;
  if (v -> 'rows' -> 0 ->> 'message_count')::int <> 0 then
    raise exception 'ASSERT: no admin message yet';
  end if;
  if v -> 'rows' -> 0 ->> 'avatar_url' is not null then
    raise exception 'ASSERT: avatar comes from the profile (null here), never invented';
  end if;
end
$$;

do $$
declare
  v jsonb;
begin
  v := public.aani_admin_appeal_messages(current_setting('test.appeal_id')::uuid);
  if v -> 'appeal' ->> 'reason' is distinct from 'لم أخالف الشروط، أرجو المراجعة' then
    raise exception 'ASSERT: the conversation must carry the original appeal text';
  end if;
  if v -> 'user' ->> 'username' is distinct from 'normal_user' then
    raise exception 'ASSERT: the conversation must identify the account';
  end if;
  if jsonb_array_length(v -> 'messages') <> 0 then
    raise exception 'ASSERT: no admin messages yet';
  end if;
end
$$;

-- الرد يُحفظ فعلاً ويُقرأ من الخادم بعد الحفظ.
select public.aani_admin_appeal_reply(:'appeal_id', 'راجعنا الطعن، سنفك الحظر') ->> 'ok' as reply_ok \gset

select set_config('test.reply_ok', :'reply_ok', false);

do $$
declare
  v jsonb;
  v_msg jsonb;
begin
  if current_setting('test.reply_ok', true) is distinct from 'true' then
    raise exception 'ASSERT: the admin reply must be persisted';
  end if;
  v := public.aani_admin_appeal_messages(current_setting('test.appeal_id')::uuid);
  if jsonb_array_length(v -> 'messages') <> 1 then
    raise exception 'ASSERT: the stored reply must be read back from the database';
  end if;
  v_msg := v -> 'messages' -> 0;
  if v_msg ->> 'body' is distinct from 'راجعنا الطعن، سنفك الحظر' then
    raise exception 'ASSERT: stored message body mismatch: %', v_msg ->> 'body';
  end if;
  if v_msg ->> 'senderRole' is distinct from 'admin' then
    raise exception 'ASSERT: the reply must be attributed to the admin';
  end if;
  if v_msg ->> 'senderUsername' is distinct from 'admin_one' then
    raise exception 'ASSERT: the admin identity must be stored with the message';
  end if;
  if v_msg ->> 'createdAt' is null then
    raise exception 'ASSERT: the message timestamp must be stored';
  end if;
end
$$;

-- نص فارغ مرفوض (لا رسالة فارغة في المحادثة).
do $$
begin
  begin
    perform public.aani_admin_appeal_reply(current_setting('test.appeal_id')::uuid, '   ');
    raise exception 'ASSERT: an empty reply must be refused';
  exception
    when sqlstate '22023' then null;
  end;
end
$$;

-- 8b) الدالتان volatile وتكتبان التدقيق في المعاملة نفسها.
--     aani_admin_user_details وaani_admin_appeal_messages تقرأ وتكتب معاً،
--     فالتصنيف volatile إلزامي (دالة stable لا يجوز أن تُنفّذ INSERT)، والصف
--     المكتوب يزول مع تراجع المستدعي، ولا يُكتب أي صف عند الرفض أو الفشل.
do $$
declare
  v_details jsonb;
  v_conv jsonb;
  v_before jsonb;
  v_after jsonb;
  v_row jsonb;
begin
  ------------------------------------------------------------------
  -- (أ) قراءة ناجحة: البيانات الصحيحة + صف تدقيق واحد مطابق
  ------------------------------------------------------------------
  v_before := public.aani_admin_read_audit_page(50, 0, 'all', null);

  v_details := public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004');
  if v_details ->> 'email' is distinct from 'normal@example.com' then
    raise exception 'ASSERT: user_details must return the real account data';
  end if;

  v_after := public.aani_admin_read_audit_page(50, 0, 'all', null);
  if (v_after ->> 'total')::int <> (v_before ->> 'total')::int + 1 then
    raise exception 'ASSERT: user_details must add exactly one audit row (% -> %)',
      v_before ->> 'total', v_after ->> 'total';
  end if;

  select r into v_row
  from jsonb_array_elements(v_after -> 'rows') r
  where r ->> 'action' = 'view_user_details'
    and r ->> 'target_id' = 'a0000000-0000-0000-0000-000000000004'
  limit 1;
  if v_row is null then
    raise exception 'ASSERT: the sensitive read must be audited with its target';
  end if;
  if v_row ->> 'target_type' is distinct from 'user' then
    raise exception 'ASSERT: audit target type mismatch: %', v_row ->> 'target_type';
  end if;
  if v_row ->> 'result' is distinct from 'ok' then
    raise exception 'ASSERT: the audited read must be recorded as ok';
  end if;
  if (v_row ->> 'sensitive')::boolean is not true then
    raise exception 'ASSERT: the account details read must be recorded as sensitive';
  end if;
  if v_row ->> 'ref_type' is distinct from 'user_details' then
    raise exception 'ASSERT: audit ref type mismatch: %', v_row ->> 'ref_type';
  end if;
  if v_row ->> 'actor_username' is distinct from 'admin_one' then
    raise exception 'ASSERT: the audit must name the acting admin';
  end if;

  ------------------------------------------------------------------
  -- (ب) التراجع: الصف المكتوب يزول مع تراجع المستدعي (لا commit ذاتي)
  ------------------------------------------------------------------
  v_before := v_after;
  begin
    perform public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004');
    raise exception 'force caller rollback' using errcode = 'P0001';
  exception
    when raise_exception then null;
  end;
  v_after := public.aani_admin_read_audit_page(50, 0, 'all', null);
  if (v_after ->> 'total')::int <> (v_before ->> 'total')::int then
    raise exception 'ASSERT: the audit row must be written in the caller transaction, not committed alone';
  end if;

  ------------------------------------------------------------------
  -- (ج) الفشل لا يُسجّل تدقيقاً: مستخدم غير موجود
  ------------------------------------------------------------------
  v_before := v_after;
  begin
    perform public.aani_admin_user_details('00000000-0000-0000-0000-0000000000ff');
    raise exception 'ASSERT: an unknown user must not return details';
  exception
    when no_data_found then null;
  end;
  v_after := public.aani_admin_read_audit_page(50, 0, 'all', null);
  if (v_after ->> 'total')::int <> (v_before ->> 'total')::int then
    raise exception 'ASSERT: a refused read must not write an audit row';
  end if;

  ------------------------------------------------------------------
  -- (د) محادثة الطعن: البيانات الصحيحة + تدقيق read_appeal_thread
  ------------------------------------------------------------------
  v_before := v_after;
  v_conv := public.aani_admin_appeal_messages(current_setting('test.appeal_id')::uuid);
  if (v_conv -> 'appeal' ->> 'id') is distinct from current_setting('test.appeal_id') then
    raise exception 'ASSERT: appeal_messages must return the requested appeal';
  end if;
  if (v_conv -> 'messages' -> 0 ->> 'body') is distinct from 'راجعنا الطعن، سنفك الحظر' then
    raise exception 'ASSERT: appeal_messages must return the stored reply';
  end if;

  v_after := public.aani_admin_read_audit_page(50, 0, 'all', null);
  if (v_after ->> 'total')::int <> (v_before ->> 'total')::int + 1 then
    raise exception 'ASSERT: opening the appeal conversation must add exactly one audit row';
  end if;

  select r into v_row
  from jsonb_array_elements(v_after -> 'rows') r
  where r ->> 'action' = 'read_appeal_thread'
    and r ->> 'target_id' = current_setting('test.appeal_id')
  limit 1;
  if v_row is null then
    raise exception 'ASSERT: opening the appeal conversation must be audited';
  end if;
  if v_row ->> 'target_type' is distinct from 'appeal' then
    raise exception 'ASSERT: appeal audit target type mismatch: %', v_row ->> 'target_type';
  end if;
  if v_row ->> 'ref_type' is distinct from 'appeal' then
    raise exception 'ASSERT: appeal audit ref type mismatch: %', v_row ->> 'ref_type';
  end if;
  if (v_row ->> 'sensitive')::boolean is not true then
    raise exception 'ASSERT: the appeal conversation read must be recorded as sensitive';
  end if;

  ------------------------------------------------------------------
  -- (هـ) التراجع في محادثة الطعن أيضاً
  ------------------------------------------------------------------
  v_before := v_after;
  begin
    perform public.aani_admin_appeal_messages(current_setting('test.appeal_id')::uuid);
    raise exception 'force caller rollback' using errcode = 'P0001';
  exception
    when raise_exception then null;
  end;
  v_after := public.aani_admin_read_audit_page(50, 0, 'all', null);
  if (v_after ->> 'total')::int <> (v_before ->> 'total')::int then
    raise exception 'ASSERT: the appeal audit row must roll back with the caller';
  end if;

  ------------------------------------------------------------------
  -- (و) طعن غير موجود: رفض بلا تدقيق
  ------------------------------------------------------------------
  v_before := v_after;
  begin
    perform public.aani_admin_appeal_messages('00000000-0000-0000-0000-0000000000ff');
    raise exception 'ASSERT: an unknown appeal must not return a conversation';
  exception
    when no_data_found then null;
  end;
  v_after := public.aani_admin_read_audit_page(50, 0, 'all', null);
  if (v_after ->> 'total')::int <> (v_before ->> 'total')::int then
    raise exception 'ASSERT: a refused appeal read must not write an audit row';
  end if;
end
$$;

-- 8c) غياب الصلاحية: رفض قبل القراءة وقبل التدقيق، وبلا تسريب بيانات.
do $$
declare
  v_before jsonb;
  v_after jsonb;
  v_msg text;
begin
  v_before := public.aani_admin_read_audit_page(50, 0, 'all', null);

  -- حساب عادي (none) لا يملك إدارة المستخدمين ولا التعطيل والطعون.
  perform set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000005', false);

  begin
    perform public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004');
    raise exception 'ASSERT: a normal account must not read user details';
  exception
    when insufficient_privilege then
      get stacked diagnostics v_msg = message_text;
  end;
  if v_msg like '%normal@example.com%' or v_msg like '%مستخدم عادي%' then
    raise exception 'ASSERT: a refused read must not leak account data: %', v_msg;
  end if;

  begin
    perform public.aani_admin_appeal_messages(current_setting('test.appeal_id')::uuid);
    raise exception 'ASSERT: a normal account must not open an appeal conversation';
  exception
    when insufficient_privilege then
      get stacked diagnostics v_msg = message_text;
  end;
  if v_msg like '%راجعنا الطعن%' or v_msg like '%لم أخالف%' then
    raise exception 'ASSERT: a refused appeal read must not leak the conversation: %', v_msg;
  end if;

  -- العودة إلى الجلسة الإدارية والتأكد أن الرفضين لم يضيفا أي صف تدقيق.
  perform set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
  v_after := public.aani_admin_read_audit_page(50, 0, 'all', null);
  if (v_after ->> 'total')::int <> (v_before ->> 'total')::int then
    raise exception 'ASSERT: a refused read must not write an audit row (% -> %)',
      v_before ->> 'total', v_after ->> 'total';
  end if;
end
$$;

-- 9) القرار: القبول يعيد التفعيل خادمياً، وبعده لا قرار ثانٍ.
select public.aani_admin_review_appeal(:'appeal_id', 'accepted', 'الطعن مقبول') ->> 'ok' as accept_ok \gset

select set_config('test.accept_ok', :'accept_ok', false);

do $$
declare
  v jsonb;
  v_users jsonb;
begin
  if current_setting('test.accept_ok', true) is distinct from 'true' then
    raise exception 'ASSERT: accepting the appeal must succeed';
  end if;

  v := public.aani_admin_appeal_messages(current_setting('test.appeal_id')::uuid);
  if v -> 'appeal' ->> 'status' is distinct from 'accepted' then
    raise exception 'ASSERT: the appeal status must be stored as accepted';
  end if;

  v_users := public.aani_admin_list_users('normal_user', 20, 0);
  if (v_users -> 'rows' -> 0 ->> 'suspended')::boolean then
    raise exception 'ASSERT: accepting the appeal must lift the suspension on the server';
  end if;

  begin
    perform public.aani_admin_review_appeal(current_setting('test.appeal_id')::uuid, 'rejected', 'قرار ثانٍ');
    raise exception 'ASSERT: an already resolved appeal must not be decided twice';
  exception
    when sqlstate '22023' then null;
  end;
end
$$;

-- 10) الترويج: سجل حقيقي، ثم إلغاء.
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_recommend_post(
    'c0000000-0000-0000-0000-000000000001', 'منشور مهم للمجتمع', 80, 24);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: promotion must be stored';
  end if;
end
$$;

do $$
declare
  v jsonb;
  v_row jsonb;
begin
  v := public.aani_admin_promotion_log(20, 0);
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: the promotion log must show the new entry';
  end if;
  v_row := v -> 'rows' -> 0;
  if (v_row ->> 'priority')::int <> 80 then
    raise exception 'ASSERT: priority must be stored';
  end if;
  if v_row ->> 'admin_username' is distinct from 'admin_one' then
    raise exception 'ASSERT: the promotion log must name the admin';
  end if;
  if v_row ->> 'owner_username' is distinct from 'normal_user' then
    raise exception 'ASSERT: the promotion log must name the post owner';
  end if;
  if v_row ->> 'post_excerpt' is null then
    raise exception 'ASSERT: the promotion log must show the promoted content excerpt';
  end if;
  if v_row ->> 'state' is distinct from 'recommended' then
    raise exception 'ASSERT: the promotion must be active';
  end if;
  if v_row ->> 'promoted_until' is null then
    raise exception 'ASSERT: no permanent promotion is allowed';
  end if;
end
$$;

do $$
declare
  v jsonb;
begin
  v := public.aani_admin_unrecommend_post('c0000000-0000-0000-0000-000000000001', 'انتهت الحاجة');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: cancelling the promotion must succeed';
  end if;
  v := public.aani_admin_promotion_log(20, 0);
  if v -> 'rows' -> 0 ->> 'state' is distinct from 'removed' then
    raise exception 'ASSERT: the cancelled promotion must show as removed in the log';
  end if;
end
$$;

-- 11) مراجعة الرسائل: لا محتوى ولا منحة، والرفض من الخادم.
do $$
declare
  v jsonb;
  v_row jsonb;
begin
  v := public.aani_admin_message_review_queue(null, 20, 0);
  if (v ->> 'enabled')::boolean then
    raise exception 'ASSERT: message review must stay disabled';
  end if;
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: the account linked to the pending report expected, got %', v ->> 'total';
  end if;
  for v_row in select * from jsonb_array_elements(v -> 'rows') loop
    if v_row ? 'content' or v_row ? 'body' then
      raise exception 'ASSERT: the review queue must never carry message content';
    end if;
  end loop;

  v := public.aani_admin_message_review_fetch('00000000-0000-0000-0000-000000000000');
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: opening a message log must be refused';
  end if;
  if v ->> 'result' is distinct from 'denied' then
    raise exception 'ASSERT: the refusal must be a structured denial';
  end if;
  if coalesce(v ->> 'reason', '') = '' then
    raise exception 'ASSERT: the refusal must state a reason';
  end if;
  if v ? 'message' then
    raise exception 'ASSERT: no message content may be returned';
  end if;
end
$$;

do $$
declare
  v jsonb;
begin
  -- لا تُنشأ أي منحة مراجعة عبر أي مسار متاح للعميل.
  if has_table_privilege('authenticated', 'public.aani_admin_message_review_grants', 'insert') then
    raise exception 'ASSERT: clients must not insert review grants';
  end if;
  begin
    v := public.aani_admin_message_review_open(
      'a0000000-0000-0000-0000-000000000004',
      'a0000000-0000-0000-0000-000000000005',
      null, 'بلاغ موثّق', 'مراجعة أمنية', 24);
    if (v ->> 'ok')::boolean then
      raise exception 'ASSERT: message review must stay disabled even with a reference';
    end if;
  exception
    when sqlstate '22023' then
      raise exception 'ASSERT: a documented legal reference must not be refused as missing input';
  end;
end
$$;

-- 12) البلاغات: قائمة موحّدة، بحث خادمي، وحسم مرة واحدة.
do $$
declare
  v jsonb;
  v_row jsonb;
begin
  v := public.aani_admin_list_reports('pending', 20, 0, null);
  if (v ->> 'state') is distinct from 'pending' then
    raise exception 'ASSERT: the requested state must be echoed';
  end if;
  if (v ->> 'total')::int <> 2 then
    raise exception 'ASSERT: two pending reports expected, got %', v ->> 'total';
  end if;

  v := public.aani_admin_list_reports('pending', 20, 0, 'قصة');
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: server-side search must narrow the reports';
  end if;

  v := public.aani_admin_list_reports('pending', 20, 0, 'target_user');
  if (v ->> 'total')::int <> 2 then
    raise exception 'ASSERT: search must match the reporter and the target names (%), got %', 'target_user', v ->> 'total';
  end if;

  v := public.aani_admin_list_reports('resolved', 20, 0, null);
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: the previously resolved report must be listed, got %', v ->> 'total';
  end if;

  v := public.aani_admin_list_reports('pending', 20, 0, null);
  v_row := v -> 'rows' -> 0;
  if v_row ->> 'reporter_username' is null then
    raise exception 'ASSERT: the report must show the reporter';
  end if;
  if v_row ->> 'reason' is null or v_row ->> 'details' is null then
    raise exception 'ASSERT: the report reason and details must be present';
  end if;
  if v_row ->> 'created_at' is null then
    raise exception 'ASSERT: the report timestamp must be present';
  end if;
end
$$;

do $$
declare
  v jsonb;
begin
  -- القرار عبر الدالة الجديدة وحدها: رفض بلا أي أثر على المحتوى أو الحساب.
  v := public.aani_admin_decide_report(
    'post', current_setting('test.report1')::uuid, 'reject', 'محتوى مخالف');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: deciding the report must succeed';
  end if;
  if v ->> 'action' is distinct from 'reject' then
    raise exception 'ASSERT: the decision action must be echoed';
  end if;

  v := public.aani_admin_list_reports('pending', 20, 0, null);
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: the decided report must leave the pending list';
  end if;

  v := public.aani_admin_list_reports('resolved', 20, 0, null);
  if (v ->> 'total')::int <> 2 then
    raise exception 'ASSERT: the decided report must appear in the resolved list';
  end if;

  -- قرار ثانٍ على البلاغ نفسه: مرفوض بلا تغيير ولا حذف.
  v := public.aani_admin_decide_report(
    'post', current_setting('test.report1')::uuid, 'delete_content', 'قرار ثانٍ');
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: a decided report must not be decided twice';
  end if;
  if coalesce(v ->> 'code', '') = '' then
    raise exception 'ASSERT: the duplicate decision must state why it was refused';
  end if;
end
$$;

-- 13) تفويض الصلاحيات: معطّل ومُسجَّل الرفض، ولا صلاحية مالية ولا منح ذات.
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000003', 'admin.users.manage', 'محاولة تفويض', null);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: delegation must stay disabled';
  end if;
  if coalesce(v ->> 'error', '') = '' then
    raise exception 'ASSERT: the delegation refusal must state a reason';
  end if;

  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000004', 'financial.balance.read', 'محاولة مالية', null);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: financial permissions must never be delegated';
  end if;

  v := public.aani_admin_grant_permission(
    'a0000000-0000-0000-0000-000000000002', 'admin.audit.read', 'منح الذات', null);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: an admin must not grant a permission to themselves';
  end if;

  v := public.aani_admin_revoke_permission(
    'a0000000-0000-0000-0000-000000000003', 'admin.users.manage', 'محاولة سحب');
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: revocation must stay disabled';
  end if;
end
$$;

-- 14) الحسابات الإدارية المعتمدة (قسم الأدوار).
do $$
declare
  v jsonb;
  v_row jsonb;
  v_caps text[] := array[]::text[];
begin
  v := public.aani_admin_list_admin_accounts();
  if jsonb_typeof(v) is distinct from 'array' then
    raise exception 'ASSERT: admin accounts must be returned as a list';
  end if;
  if jsonb_array_length(v) <> 3 then
    raise exception 'ASSERT: the three approved accounts expected, got %', jsonb_array_length(v);
  end if;
  for v_row in select * from jsonb_array_elements(v) loop
    v_caps := v_caps || (v_row ->> 'capability');
  end loop;
  if not (v_caps @> array['financial', 'admin', 'official']) then
    raise exception 'ASSERT: capabilities must match the approved matrix, got %', v_caps;
  end if;
  if not (v_caps @> array['admin']) or (select count(*) from unnest(v_caps) c where c = 'admin') <> 1 then
    raise exception 'ASSERT: exactly one community admin expected';
  end if;
  if not (v_caps @> array['financial']) or (select count(*) from unnest(v_caps) c where c = 'financial') <> 1 then
    raise exception 'ASSERT: exactly one financial account expected';
  end if;
end
$$;

-- 15) سجل التدقيق: أسماء عرض، فلاتر، بحث، صفحات، وبلا معرّفات عارية.
do $$
declare
  v jsonb;
  v_row jsonb;
  v_page jsonb;
begin
  v := public.aani_admin_read_audit_page(50, 0, 'all', null);
  if (v ->> 'total')::int < 10 then
    raise exception 'ASSERT: every action above must be audited, total %', v ->> 'total';
  end if;
  if (v ->> 'filter') is distinct from 'all' then
    raise exception 'ASSERT: the applied filter must be echoed';
  end if;

  select r into v_row
  from jsonb_array_elements(v -> 'rows') r
  where r ->> 'action' = 'suspend_user'
  limit 1;
  if v_row is null then
    raise exception 'ASSERT: the suspension must be audited';
  end if;
  if v_row ->> 'actor_username' is distinct from 'admin_one' then
    raise exception 'ASSERT: the audit must show the actor display name, got %', v_row ->> 'actor_username';
  end if;
  if v_row ->> 'actor_full_name' is distinct from 'المشرف الإداري' then
    raise exception 'ASSERT: the audit must show the actor full name';
  end if;
  if v_row ->> 'target_username' is distinct from 'normal_user' then
    raise exception 'ASSERT: the audit must show the target account name, got %', v_row ->> 'target_username';
  end if;
  if v_row ->> 'created_at' is null or v_row ->> 'result' is null then
    raise exception 'ASSERT: the audit needs a timestamp and a result';
  end if;

  v := public.aani_admin_read_audit_page(50, 0, 'moderation', null);
  if (v ->> 'total')::int = 0 then
    raise exception 'ASSERT: the moderation filter must match suspend/reinstate/appeal/report actions';
  end if;
  for v_row in select * from jsonb_array_elements(v -> 'rows') loop
    if (v_row ->> 'action') not like '%suspend%'
       and (v_row ->> 'action') not like '%reinstate%'
       and (v_row ->> 'action') not like '%appeal%'
       and (v_row ->> 'action') not like '%report%'
       and (v_row ->> 'action') not like '%ban%'
       and (v_row ->> 'action') not like '%delete%'
       and (v_row ->> 'action') not like '%content%' then
      raise exception 'ASSERT: moderation filter returned an unrelated action: %', v_row ->> 'action';
    end if;
  end loop;

  v := public.aani_admin_read_audit_page(50, 0, 'permissions', null);
  if (v ->> 'total')::int = 0 then
    raise exception 'ASSERT: the blocked delegation must be audited under permissions';
  end if;

  v := public.aani_admin_read_audit_page(50, 0, 'promotion', null);
  if (v ->> 'total')::int = 0 then
    raise exception 'ASSERT: promotion actions must be audited';
  end if;

  v := public.aani_admin_read_audit_page(50, 0, 'all', 'إساءة متكررة');
  if (v ->> 'total')::int <> 1 then
    raise exception 'ASSERT: server-side audit search must work, got %', v ->> 'total';
  end if;

  v_page := public.aani_admin_read_audit_page(1, 0, 'all', null);
  if jsonb_array_length(v_page -> 'rows') <> 1 then
    raise exception 'ASSERT: the audit must page on the server';
  end if;
  if (v_page ->> 'limit')::int <> 1 then
    raise exception 'ASSERT: the requested limit must be echoed';
  end if;

  v_page := public.aani_admin_read_audit_page(500, 0, 'all', null);
  if (v_page ->> 'limit')::int > 50 then
    raise exception 'ASSERT: the audit limit must be clamped';
  end if;
end
$$;

-- 16) فحص النظام: حالة حقيقية بلا أسرار وبلا نجاح افتراضي.
do $$
declare
  v jsonb;
  v_text text;
begin
  v := public.aani_admin_system_health();
  v_text := v::text;

  if (v ->> 'database')::boolean is not true then
    raise exception 'ASSERT: the database connection must be reported';
  end if;
  if (v ->> 'devicesActive')::int <> 1 then
    raise exception 'ASSERT: active devices must be real, got %', v ->> 'devicesActive';
  end if;
  if (v -> 'outbox' ->> 'pending')::int <> 1 then
    raise exception 'ASSERT: the outbox must be counted from the table';
  end if;
  if (v -> 'outbox' ->> 'failed')::int <> 1 then
    raise exception 'ASSERT: failed sends must be counted';
  end if;
  if v ->> 'lastOutboxError' is null then
    raise exception 'ASSERT: the last send error must be shown';
  end if;
  if (v ->> 'messageReviewEnabled')::boolean then
    raise exception 'ASSERT: message review must be reported as disabled';
  end if;
  if (v ->> 'finalDeleteEnabled')::boolean then
    raise exception 'ASSERT: final delete must be reported as disabled';
  end if;
  if (v ->> 'delegationEnabled')::boolean then
    raise exception 'ASSERT: delegation must be reported as disabled';
  end if;
  if v ->> 'checkedAt' is null then
    raise exception 'ASSERT: the check time must come from the server';
  end if;

  if v_text like '%service_role%'
     or v_text like '%fcm_token%'
     or v_text like '%private_key%'
     or v_text like '%api_key%' then
    raise exception 'ASSERT: the health check must never expose secrets';
  end if;
end
$$;

-- 17) لا تُقرأ الجداول الحساسة من العميل (يفشل الطلب نفسه).
do $$
begin
  begin
    perform 1 from public.aani_admin_audit_log limit 1;
    raise exception 'ASSERT: the audit log must not be readable by authenticated';
  exception
    when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.aani_admin_suspensions limit 1;
    raise exception 'ASSERT: suspensions must not be readable by authenticated';
  exception
    when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.aani_admin_appeals limit 1;
    raise exception 'ASSERT: appeals must not be readable by authenticated';
  exception
    when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.aani_admin_message_review_grants limit 1;
    raise exception 'ASSERT: review grants must not be readable by authenticated';
  exception
    when insufficient_privilege then null;
  end;
end
$$;

reset role;

-- 18) التصنيف مطابق للسلوك: كل دالة تكتب سجل تدقيق متقلّبة (volatile)،
--     ولا دالة غير متقلّبة (stable/immutable) تحتوي أي بيان كتابة.
--     يُشغَّل كمالك المخطط حتى تُرى أجسام الدوال الداخلية أيضاً.
do $$
declare
  v_vol text;
  v_bad text;
begin
  select p.provolatile::text into v_vol
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'aani_admin_user_details'
    and p.pronargs = 1;
  if v_vol is distinct from 'v' then
    raise exception 'ASSERT: aani_admin_user_details must be volatile (got %)', coalesce(v_vol, 'missing');
  end if;

  select p.provolatile::text into v_vol
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'aani_admin_appeal_messages'
    and p.pronargs = 1;
  if v_vol is distinct from 'v' then
    raise exception 'ASSERT: aani_admin_appeal_messages must be volatile (got %)', coalesce(v_vol, 'missing');
  end if;

  -- كل دالة إجراء في الترحيل الجديد متقلّبة.
  select string_agg(p.proname, ', ' order by p.proname) into v_bad
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in (
      'aani_admin_user_details',
      'aani_admin_appeal_messages',
      'aani_admin_appeal_reply',
      'aani_admin_resolve_report',
      'aani_admin_report_details',
      'aani_admin_decide_report'
    )
    and p.provolatile <> 'v';
  if v_bad is not null then
    raise exception 'ASSERT: write-auditing functions must be volatile: %', v_bad;
  end if;

  -- الدوال القرائية تبقى stable.
  select string_agg(p.proname, ', ' order by p.proname) into v_bad
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in (
      'aani_admin_console_counts',
      'aani_admin_list_users',
      'aani_admin_list_appeal_threads',
      'aani_admin_promotion_log',
      'aani_admin_list_reports',
      'aani_admin_message_review_queue',
      'aani_admin_read_audit_page',
      'aani_admin_system_health',
      'aani_admin_list_admin_accounts'
    )
    and p.provolatile <> 's';
  if v_bad is not null then
    raise exception 'ASSERT: read-only list functions must be stable: %', v_bad;
  end if;

  -- ولا دالة غير متقلّبة تنفّذ بيان كتابة (insert/update/delete/truncate).
  select string_agg(p.proname, ', ' order by p.proname) into v_bad
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname like 'aani\_admin\_%'
    and p.provolatile <> 'v'
    and p.prosrc ~* '(insert\s+into|update\s+public\.|delete\s+from|truncate\s+table)';
  if v_bad is not null then
    raise exception 'ASSERT: non-volatile functions must not write: %', v_bad;
  end if;
end
$$;

-- 19) إثبات سلوكي داخل معاملة قراءة فقط:
--     * الدوال القرائية تعمل بلا أي كتابة (نجاحها دليل أنها لا تكتب).
--     * الدالتان الكاتبتان للتدقيق تفشلان بـ25006 (دليل أنها تكتب فعلاً،
--       ولذلك يجب أن تكون volatile).
begin transaction read only;

-- كل دالة قرائية تُستدعى فعلاً هنا؛ نجاحها بلا كتابة = لا كتابة في جسمها.
select set_config('test.readers_ok', (
  select case when
    public.aani_admin_console_counts() is not null
    and public.aani_admin_list_users(null, 20, 0) is not null
    and public.aani_admin_list_appeal_threads(null, 20, 0) is not null
    and public.aani_admin_promotion_log(20, 0) is not null
    and public.aani_admin_list_reports('pending', 20, 0, null) is not null
    and public.aani_admin_message_review_queue(null, 20, 0) is not null
    and public.aani_admin_read_audit_page(20, 0, 'all', null) is not null
    and public.aani_admin_system_health() is not null
    and public.aani_admin_list_admin_accounts() is not null
  then 'ok' else 'fail' end
)::text, false);

do $$
begin
  if current_setting('test.readers_ok', true) is distinct from 'ok' then
    raise exception 'ASSERT: every read-only function must work in a read-only transaction';
  end if;
end
$$;

do $$
begin
  begin
    perform public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004');
    raise exception 'ASSERT: user_details must write the audit row, so it must fail in a read-only transaction';
  exception
    when read_only_sql_transaction then null;
    when no_data_found then
      raise exception 'ASSERT: user_details must reach the audit write, not fail before it';
  end;

  begin
    perform public.aani_admin_appeal_messages(current_setting('test.appeal_id')::uuid);
    raise exception 'ASSERT: appeal_messages must write the audit row, so it must fail in a read-only transaction';
  exception
    when read_only_sql_transaction then null;
    when no_data_found then
      raise exception 'ASSERT: appeal_messages must reach the audit write, not fail before it';
  end;

  begin
    perform public.aani_admin_appeal_reply(current_setting('test.appeal_id')::uuid, 'محاولة في معاملة قراءة فقط');
    raise exception 'ASSERT: appeal_reply must write, so it must fail in a read-only transaction';
  exception
    when read_only_sql_transaction then null;
  end;
end
$$;

commit;

\echo 'aani_admin_console: all assertions passed'
