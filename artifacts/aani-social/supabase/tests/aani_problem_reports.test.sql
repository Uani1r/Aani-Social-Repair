begin;

do $$
declare
  v_defaults text[] := public._aani_admin_default_permissions('admin');
  v_delegable text[] := public._aani_admin_delegable_permissions();
begin
  if to_regclass('public.aani_problem_reports') is null then
    raise exception 'جدول بلاغات المشاكل ناقص بعد التطبيق';
  end if;
  if not coalesce((select relrowsecurity from pg_class where oid = 'public.aani_problem_reports'::regclass), false) then
    raise exception 'RLS غير مفعّل على بلاغات المشاكل';
  end if;
  if (select count(*) from public.aani_problem_reports) <> 0 then
    raise exception 'الجدول يجب أن يبدأ فارغاً';
  end if;
  if 'admin.problem_reports.read' = any (v_defaults) then
    raise exception 'المفتاح يجب ألّا يُمنح افتراضياً لجميع الإداريين';
  end if;
  if not ('admin.problem_reports.read' = any (v_delegable)) then
    raise exception 'المفتاح يجب أن يبقى قابلاً للتفويض فردياً';
  end if;
  if 'admin.problem_reports.read' = any (public._aani_admin_default_permissions('financial'))
     or 'admin.problem_reports.read' = any (public._aani_admin_default_permissions('official')) then
    raise exception 'المفتاح الجديد يجب ألّا يُمنح للنطاق المالي أو الرسمي';
  end if;
  if 'admin.reports.review' <> all (v_defaults) then
    raise exception 'صلاحية بلاغات المنشورات تغيّرت';
  end if;
  if 'admin.problem_reports.read' = 'admin.reports.review' then
    raise exception 'المفتاح الجديد مرادف لصلاحية بلاغات المنشورات';
  end if;
  if to_regclass('storage.objects') is not null then
    raise exception 'المخطط المصغّر يجب أن يكون بلا storage';
  end if;
  if (select count(*) from public.reports) <> 0 then
    raise exception 'بلاغات المنشورات يجب أن تبدأ فارغة';
  end if;
end;
$$;

do $$
begin
  if not has_function_privilege('authenticated', 'public.aani_problem_report_submit(text, text)', 'EXECUTE') then
    raise exception 'المستخدم يجب أن يرسل بلاغه';
  end if;
  if has_function_privilege('anon', 'public.aani_problem_report_submit(text, text)', 'EXECUTE') then
    raise exception 'anon لا يرسل بلاغاً';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_problem_reports(text, integer, integer)', 'EXECUTE') then
    raise exception 'anon لا يقرأ البلاغات الإدارية';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_problem_reports(text, integer, integer)', 'EXECUTE') then
    raise exception 'لوحة الإدارة تُدعى من جلسة المستخدم ثم تُرفض خادمياً';
  end if;
  if has_table_privilege('authenticated', 'public.aani_problem_reports', 'INSERT') then
    raise exception 'الإرسال المباشر في الجدول يجب أن يُمنع';
  end if;
  if not has_table_privilege('authenticated', 'public.aani_problem_reports', 'SELECT') then
    raise exception 'المستخدم يقرأ بلاغه وحده';
  end if;
end;
$$;

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a@example.com'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b@example.com'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'c@example.com'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'd@example.com');

insert into public.aani_admin_accounts (user_id, capability) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'admin'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'admin'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'admin');

insert into public.profiles (id, full_name, username) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'المستخدم أ', 'user_a');

set local role authenticated;
select set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select public.aani_problem_report_submit('المشكلة الأولى بلا صورة', null);
select public.aani_problem_report_submit(
  'المشكلة الثانية مع صورة',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/image-1.jpg'
);
do $$
begin
  if (select count(*) from public.aani_problem_reports) <> 2 then
    raise exception 'يجب حفظ بلاغَي المستخدم';
  end if;
end;
$$;
reset role;

select set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
do $$
declare
  v_rejected boolean := false;
begin
  if public.aani_admin_has_permission('admin.problem_reports.read') then
    raise exception 'الإداري لا يحصل عليها تلقائياً';
  end if;
  if not public.aani_admin_has_permission('admin.users.manage') then
    raise exception 'بقية صلاحيات الإداري يجب ألّا تتغيّر';
  end if;
  begin
    perform public.aani_admin_problem_reports(null, 50, 0);
  exception when others then v_rejected := true;
  end;
  if not v_rejected then raise exception 'لا قراءة قبل منحها'; end if;
end;
$$;

do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_grant_permission(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin.problem_reports.read', 'نفسه', null
  );
  if (v_result ->> 'ok')::boolean then raise exception 'لا منح لنفسه'; end if;

  v_result := public.aani_admin_grant_permission(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'admin.problem_reports.read', 'محمي', null
  );
  if (v_result ->> 'ok')::boolean then raise exception 'لا منح لحساب محمي'; end if;

  v_result := public.aani_admin_grant_permission(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'admin.problem_reports.read', 'منح فردي', null
  );
  if not (v_result ->> 'ok')::boolean then
    raise exception 'المنح الفردي يجب أن ينجح: %', v_result;
  end if;
  if (select count(*) from public.aani_admin_permissions where permission = 'admin.problem_reports.read') <> 1 then
    raise exception 'المنح الفردي يُكتب مرة واحدة';
  end if;
end;
$$;

select set_config('aani.test_uid', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
do $$
declare
  v_page jsonb;
begin
  if not public.aani_admin_has_permission('admin.problem_reports.read') then
    raise exception 'بعد المنح يجب أن يقرأ';
  end if;
  v_page := public.aani_admin_problem_reports(null, 50, 0);
  if (v_page ->> 'total')::int <> 2 then
    raise exception 'بعد المنح يجب أن تُقرأ البلاغات: %', v_page;
  end if;
end;
$$;

select set_config('aani.test_uid', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', true);
do $$
declare
  v_rejected boolean := false;
begin
  if public.aani_admin_has_permission('admin.problem_reports.read') then
    raise exception 'إداري آخر لا يحصل عليها بلا منح';
  end if;
  begin
    perform public.aani_admin_problem_reports(null, 50, 0);
  exception when others then v_rejected := true;
  end;
  if not v_rejected then raise exception 'لا قراءة لإداري آخر بلا منح'; end if;
end;
$$;

select set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_revoke_permission(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'admin.problem_reports.read', 'سحب فردي'
  );
  if not (v_result ->> 'ok')::boolean then
    raise exception 'السحب الفردي يجب أن ينجح: %', v_result;
  end if;
  v_result := public.aani_admin_revoke_permission(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'admin.problem_reports.read', 'سحب مكرر'
  );
  if (v_result ->> 'ok')::boolean then
    raise exception 'السحب المكرر يجب أن يُرفض';
  end if;
  if not public.aani_admin_has_permission('admin.users.manage') then
    raise exception 'السحب يجب ألّا يمس بقية صلاحيات الإداري';
  end if;
end;
$$;

select set_config('aani.test_uid', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
do $$
declare
  v_rejected boolean := false;
begin
  if public.aani_admin_has_permission('admin.problem_reports.read') then
    raise exception 'بعد السحب يجب أن يفقدها فوراً';
  end if;
  begin
    perform public.aani_admin_problem_reports(null, 50, 0);
  exception when others then v_rejected := true;
  end;
  if not v_rejected then raise exception 'بعد السحب لا قراءة'; end if;
end;
$$;

do $$
begin
  if (select count(*) from public.reports) <> 0 then
    raise exception 'بلاغات المنشورات يجب ألّا تتغيّر';
  end if;
end;
$$;

rollback;
