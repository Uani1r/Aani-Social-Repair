-- يتحقق من بلاغات المشاكل على قاعدة CI مؤقتة (لا Supabase حقيقي).
-- المخطط المصغّر يعرّف بديلاً مطابقاً لتحقق الصلاحية القائم، والترحيل طُبّق
-- مرتين. يثبت: المستخدم يرسل بلاغه فقط (بلا صورة ومع صورة)، ولا يقرأ بلاغ
-- غيره، والإدارة بلا الصلاحية لا تقرأ ولو استدعت الدالة مباشرة، والسحب يمنع
-- فوراً، وصلاحية admin.reports.review لا تكفي، ولا مساس ببلاغات المنشورات.

begin;

do $$
declare
  v_cap text;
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
  if 'admin.problem_reports.read' <> all (public._aani_admin_default_permissions('admin')) then
    raise exception 'المفتاح الجديد ليس في صلاحيات الإداريين الافتراضية';
  end if;
  if 'admin.problem_reports.read' = any (public._aani_admin_default_permissions('financial'))
     or 'admin.problem_reports.read' = any (public._aani_admin_default_permissions('official')) then
    raise exception 'المفتاح الجديد يجب ألّا يُمنح للنطاق المالي أو الرسمي';
  end if;
  if 'admin.problem_reports.read' = 'admin.reports.review' then
    raise exception 'المفتاح الجديد مرادف لصلاحية بلاغات المنشورات';
  end if;
  if to_regclass('storage.objects') is not null then
    raise exception 'المخطط المصغّر يجب أن يكون بلا storage (فرع الحاوية لا يُنفّذ هنا)';
  end if;
  select count(*)::text into v_cap from public.reports;
  if v_cap <> '0' then
    raise exception 'بلاغات المنشورات يجب أن تبدأ فارغة';
  end if;
end;
$$;

-- الصلاحيات: الإرسال والقراءة للمستخدم، والقراءة الإدارية خادمية داخل الدالة.
do $$
begin
  if not has_function_privilege('authenticated', 'public.aani_problem_report_submit(text, text)', 'EXECUTE') then
    raise exception 'المستخدم يجب أن يرسل بلاغه';
  end if;
  if has_function_privilege('anon', 'public.aani_problem_report_submit(text, text)', 'EXECUTE') then
    raise exception 'anon لا يرسل بلاغاً';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_problem_reports(text, integer, integer)', 'EXECUTE') then
    raise exception 'لوحة الإدارة تُدعى من جلسة المستخدم ثم تُرفض خادمياً';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_problem_reports(text, integer, integer)', 'EXECUTE') then
    raise exception 'anon لا يقرأ البلاغات الإدارية';
  end if;
  if has_table_privilege('authenticated', 'public.aani_problem_reports', 'INSERT') then
    raise exception 'الإرسال المباشر في الجدول يجب أن يُمنع';
  end if;
  if not has_table_privilege('authenticated', 'public.aani_problem_reports', 'SELECT') then
    raise exception 'المستخدم يقرأ بلاغه وحده';
  end if;
end;
$$;

-- مستخدم A يرسل بلاغه: بلا صورة، ثم مع صورة في مجلده.
insert into auth.users (id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

insert into public.profiles (id, full_name, username) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'المستخدم أ', 'user_a'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'المستخدم ب', 'user_b');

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
  if exists (select 1 from public.aani_problem_reports where status <> 'new') then
    raise exception 'كل بلاغ جديد يبدأ بحالة new';
  end if;
end;
$$;

-- الوصف القصير/الطويل وصورة مستخدم آخر تُرفض، ولا يُحفظ صف.
do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.aani_problem_report_submit('قصير', null);
  exception when others then v_rejected := true;
  end;
  if not v_rejected then raise exception 'الوصف القصير يجب أن يُرفض'; end if;
end;
$$;
do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.aani_problem_report_submit(repeat('x', 2001), null);
  exception when others then v_rejected := true;
  end;
  if not v_rejected then raise exception 'الوصف الطويل يجب أن يُرفض'; end if;
end;
$$;
do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.aani_problem_report_submit(
      'صورة مستخدم آخر', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/image-1.jpg'
    );
  exception when others then v_rejected := true;
  end;
  if not v_rejected then raise exception 'مسار صورة مستخدم آخر يجب أن يُرفض'; end if;
  if (select count(*) from public.aani_problem_reports) <> 2 then
    raise exception 'المرفوض لا يُحفظ';
  end if;
end;
$$;

-- مستخدم B لا يقرأ بلاغات A (RLS)، ولا يكتب في الجدول مباشرة.
reset role;
set local role authenticated;
select set_config('aani.test_uid', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
do $$
begin
  if (select count(*) from public.aani_problem_reports) <> 0 then
    raise exception 'RLS يجب أن يخفي بلاغات الآخرين';
  end if;
  begin
    insert into public.aani_problem_reports (user_id, description)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'إرسال مباشر ممنوع');
    raise exception 'الكتابة المباشرة في الجدول يجب أن تُمنع';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- الإدارة: بلا الصلاحية لا قراءة ولو باستدعاء الدالة مباشرة.
reset role;
select set_config('aani.test_permission', '', true);
do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.aani_admin_problem_reports(null, 50, 0);
  exception when others then v_rejected := true;
  end;
  if not v_rejected then raise exception 'الإدارة بلا الصلاحية يجب أن تُرفض'; end if;
end;
$$;

-- صلاحية بلاغات المنشورات لا تكفي (ليست مرادفة).
select set_config('aani.test_permission', 'admin.reports.review', true);
do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.aani_admin_problem_report_details(
      (select id from public.aani_problem_reports order by created_at limit 1)
    );
  exception when others then v_rejected := true;
  end;
  if not v_rejected then raise exception 'admin.reports.review لا يقرأ بلاغات المشاكل'; end if;
end;
$$;

-- بالصلاحية الجديدة: القائمة والتفاصيل تُقرأ (باسم صاحبها وتاريخها).
select set_config('aani.test_permission', 'admin.problem_reports.read', true);
do $$
declare
  v_page jsonb;
  v_details jsonb;
  v_id uuid;
begin
  v_page := public.aani_admin_problem_reports(null, 50, 0);
  if (v_page ->> 'total')::int <> 2 then
    raise exception 'الإدارة يجب أن تقرأ البلاغين: %', v_page;
  end if;
  if v_page -> 'rows' -> 0 -> 'reporter' ->> 'username' <> 'user_a' then
    raise exception 'اسم صاحب البلاغ يجب أن يُعرض: %', v_page;
  end if;

  v_page := public.aani_admin_problem_reports('user_b', 50, 0);
  if (v_page ->> 'total')::int <> 0 then
    raise exception 'البحث باسم مستخدم آخر يجب ألّا يجد شيئاً';
  end if;

  select id into v_id from public.aani_problem_reports
  where image_path is not null limit 1;
  v_details := public.aani_admin_problem_report_details(v_id);
  if v_details ->> 'imagePath' <> 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/image-1.jpg' then
    raise exception 'تفاصيل البلاغ يجب أن تحمل مسار الصورة: %', v_details;
  end if;

  begin
    perform public.aani_admin_problem_report_details(gen_random_uuid());
    raise exception 'بلاغ غير موجود يجب أن يُرفض';
  exception when others then null;
  end;
end;
$$;

-- سحب الصلاحية يمنع القراءة فوراً.
select set_config('aani.test_permission', '', true);
do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.aani_admin_problem_reports(null, 50, 0);
  exception when others then v_rejected := true;
  end;
  if not v_rejected then raise exception 'السحب يجب أن يمنع القراءة فوراً'; end if;
end;
$$;

-- بلاغات المنشورات لم تُمسّ.
do $$
begin
  if (select count(*) from public.reports) <> 0 then
    raise exception 'بلاغات المنشورات يجب ألّا تتغيّر';
  end if;
end;
$$;

rollback;
