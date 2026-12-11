\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- وسام الوردة (20271232000000) — PostgreSQL فقط، بلا Supabase حقيقي.
--
-- التشغيل (وظيفة aani-profile-rose-badge-sql في CI، PostgreSQL مؤقت):
--   harness/aani_admin_permission_management_schema.sql  (auth + profiles + RBAC)
--   -> 20271201000000_aani_admin_panel_rbac.sql
--   -> 20271201000001_aani_admin_panel_actions.sql      (سجل التدقيق)
--   -> 20280102000000_aani_admin_permission_management.sql
--   -> مسار القاعدة الجديدة: أعمدة الملف (display_name, bio) تُضاف، ثم
--      20271201000005 يُطبَّق فعلياً (منح UPDATE على أعمدة الملف لـauthenticated
--      وحدها، بلا is_verified) ويُتحقق منه قبل أي منح جدول
--   -> سيناريو الانحدار: منح UPDATE على مستوى الجدول لـPUBLIC وanon
--      وauthenticated (ما كان schema.sql يمنحه، وصار grant insert وحده)
--   -> 20271232000000_aani_profile_rose_badge.sql
--   -> إعادة تطبيق الترحيل نفسه (idempotency)
--   -> 20271232000100_aani_profile_rose_badge_table_update_revoke.sql
--   -> إعادة تطبيق الترحيل التصحيحي (idempotency)
--   -> 20271232000200_aani_profile_rose_badge_rotation.sql
--   -> إعادة تطبيق ترحيل الدوران (idempotency)
--   -> هذا الملف
--
-- يثبت:
--   1. الأعمدة الأربعة وافتراضياتها (غير مملوك، بلا إحداثيات، حجم 1).
--   1-ب. مسار القاعدة الجديدة: 20271201000005 وحده يمنح authenticated UPDATE
--        على أعمدة الملف، بلا is_verified وبلا أي منح لـanon، فلا يعتمد تعديل
--        الملف على منح الجدول الذي أُزيل من schema.sql.
--   2. حدود الإحداثيات والحجم ترفض القيم الخارجة (23514).
--   2-ب. عمود الدوران (20271232000200): numeric(5,1) not null افتراضه 0، وحدوده
--        [-180, 180] ترفض ما خرج عنهما (23514)، ومنحه لصاحب الحساب وحده.
--   3. منح الأعمدة: قراءة للجميع، وكتابة الإحداثيات والحجم لصاحب الحساب وحده،
--      ولا منح على rose_badge_enabled لأي دور عميل، ولا منح UPDATE على مستوى
--      الجدول لـPUBLIC أو anon أو authenticated (20271232000100): منح الجدول
--      يمنح كل الأعمدة، فلا يكفي سحب منح العمود وحده.
--   3-ب. التوافق مع 20271201000005: منح UPDATE على أعمدة تعديل الملف التي
--      يمنحها ذلك الترحيل (الاسم والسيرة والمدينة والوسائط والإعدادات) بقي
--      كما هو بعد سحب منح الجدول، وis_verified وعمود الوسام لم يُمنحا لأي
--      دور عميل رغم أن منح الجدول كان يمنحهما قبل التصحيحي.
--   4. الحارس يرفض تغيير الحالة من جلسة عميل (42501) حتى لو مُنح العمود.
--   5. صاحب الحساب يحدّث إحداثياته وحده، ولا يمسّ صفّ حساب آخر.
--   6. المنح والسحب من إجراء إداري واحد: الصلاحية، والحسابات المحمية، والتدقيق.
--   7. الحالة الفعلية تُقرأ من الخادم بعد التنفيذ، والموضع يبقى محفوظاً.
--   8. لا تراجع في بيانات الملفات القائمة (لا إعادة ضبط أي عمود).
--
-- يعمل داخل معاملة ويُعيد التراجع؛ لا يغيّر بيانات دائمة.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- الحسابات: إداري (نطاق admin)، عادي (هدف المنح)، ومحمي مالي ورسمي
-- ---------------------------------------------------------------------
insert into auth.users (id, email, created_at) values
  ('a0000000-0000-4000-8000-0000000c0002', 'rose_admin@test.local', now() - interval '80 days'),
  ('a0000000-0000-4000-8000-0000000c0004', 'rose_normal@test.local', now() - interval '30 days'),
  ('a0000000-0000-4000-8000-0000000c0005', 'rose_other@test.local', now() - interval '20 days'),
  ('a0000000-0000-4000-8000-0000000c0001', 'rose_fin@test.local', now() - interval '90 days'),
  ('a0000000-0000-4000-8000-0000000c0003', 'rose_official@test.local', now() - interval '70 days')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name) values
  ('a0000000-0000-4000-8000-0000000c0002', 'rose_admin', 'المشرف الإداري'),
  ('a0000000-0000-4000-8000-0000000c0004', 'rose_normal', 'مستخدم عادي'),
  ('a0000000-0000-4000-8000-0000000c0005', 'rose_other', 'مستخدم آخر'),
  ('a0000000-0000-4000-8000-0000000c0001', 'rose_fin', 'الحساب المالي'),
  ('a0000000-0000-4000-8000-0000000c0003', 'rose_official', 'الحساب الرسمي')
on conflict (id) do nothing;

insert into public.aani_admin_accounts (user_id, capability, source_email) values
  ('a0000000-0000-4000-8000-0000000c0002', 'admin', 'rose_admin@test.local'),
  ('a0000000-0000-4000-8000-0000000c0001', 'financial', 'rose_fin@test.local'),
  ('a0000000-0000-4000-8000-0000000c0003', 'official', 'rose_official@test.local')
on conflict (user_id) do update set capability = excluded.capability;

-- ---------------------------------------------------------------------
-- 1) الأعمدة والافتراضيات: لا وسام افتراضياً، ولا إعادة ضبط لبيانات قائمة
-- ---------------------------------------------------------------------
do $$
declare
  v_column record;
  v_enabled boolean;
  v_scale numeric;
begin
  -- الأعمدة الأربعة موجودة وبالأنواع المطلوبة.
  for v_column in
    select column_name, data_type, is_nullable, column_default
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name in ('rose_badge_enabled', 'rose_badge_x', 'rose_badge_y', 'rose_badge_scale')
  loop
    if v_column.column_name in ('rose_badge_enabled', 'rose_badge_scale')
       and v_column.is_nullable <> 'NO' then
      raise exception 'ASSERT: % must be NOT NULL', v_column.column_name;
    end if;
    if v_column.column_name in ('rose_badge_x', 'rose_badge_y')
       and v_column.is_nullable <> 'YES' then
      raise exception 'ASSERT: % must stay optional until the owner places the badge', v_column.column_name;
    end if;
  end loop;

  if (select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'profiles'
        and column_name in ('rose_badge_enabled', 'rose_badge_x', 'rose_badge_y', 'rose_badge_scale')) <> 4 then
    raise exception 'ASSERT: the four rose badge columns must exist';
  end if;

  -- الافتراضي: غير مملوك، الحجم 1، وبلا إحداثيات.
  if (select column_default from information_schema.columns
      where table_schema = 'public' and table_name = 'profiles'
        and column_name = 'rose_badge_enabled') not like 'false%' then
    raise exception 'ASSERT: the rose badge must default to not owned';
  end if;

  select p.rose_badge_enabled, p.rose_badge_scale
    into v_enabled, v_scale
  from public.profiles p
  where p.id = 'a0000000-0000-4000-8000-0000000c0004';

  if v_enabled is not false or v_scale is distinct from 1 then
    raise exception 'ASSERT: existing profiles must keep the default (false, 1), got (%, %)', v_enabled, v_scale;
  end if;

  -- الترحيل لم يُعِد ضبط أي بيانات قائمة.
  if not exists (
    select 1 from public.profiles p
    where p.id = 'a0000000-0000-4000-8000-0000000c0004'
      and p.username = 'rose_normal'
      and p.full_name = 'مستخدم عادي'
  ) then
    raise exception 'ASSERT: the migration must not reset existing profile data';
  end if;

  raise notice 'PASS: the four columns exist with the safe defaults and no existing data was reset';
end $$;

-- ---------------------------------------------------------------------
-- 2) حدود الإحداثيات والحجم
-- ---------------------------------------------------------------------
do $$
declare
  v_refused boolean := false;
begin
  v_refused := false;
  begin
    update public.profiles set rose_badge_x = 150
     where id = 'a0000000-0000-4000-8000-0000000c0004';
  exception when sqlstate '23514' then v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: rose_badge_x above 100 must be refused';
  end if;

  v_refused := false;
  begin
    update public.profiles set rose_badge_y = -1
     where id = 'a0000000-0000-4000-8000-0000000c0004';
  exception when sqlstate '23514' then v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: rose_badge_y below 0 must be refused';
  end if;

  v_refused := false;
  begin
    update public.profiles set rose_badge_scale = 5
     where id = 'a0000000-0000-4000-8000-0000000c0004';
  exception when sqlstate '23514' then v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: rose_badge_scale outside 0.6..2.2 must be refused';
  end if;

  raise notice 'PASS: the coordinates and the scale stay inside the safe bounds';
end $$;

-- ---------------------------------------------------------------------
-- 2-ب) عمود الدوران: النوع والافتراضي وحدوده ومنحه
-- ---------------------------------------------------------------------
do $$
declare
  v_type text;
  v_nullable text;
  v_default text;
  v_rotation numeric;
  v_refused boolean;
begin
  select data_type, is_nullable, column_default
    into v_type, v_nullable, v_default
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'profiles'
    and column_name = 'rose_badge_rotation';

  if v_type is null then
    raise exception 'ASSERT: rose_badge_rotation must exist';
  end if;
  if v_type <> 'numeric' or v_nullable <> 'NO' or v_default not like '0%' then
    raise exception 'ASSERT: rose_badge_rotation must be numeric NOT NULL default 0, got (%, %, %)',
      v_type, v_nullable, v_default;
  end if;

  -- الصفوف القائمة: صفر، فلا تُدوَّر وردة كانت بلا دوران.
  select p.rose_badge_rotation into v_rotation
  from public.profiles p
  where p.id = 'a0000000-0000-4000-8000-0000000c0004';
  if v_rotation is distinct from 0 then
    raise exception 'ASSERT: existing rows must keep rotation 0, got %', v_rotation;
  end if;

  -- ما خرج عن [-180, 180] يُرفض بالقيد نفسه.
  v_refused := false;
  begin
    update public.profiles set rose_badge_rotation = 181
     where id = 'a0000000-0000-4000-8000-0000000c0004';
  exception when sqlstate '23514' then v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: rose_badge_rotation above 180 must be refused';
  end if;

  v_refused := false;
  begin
    update public.profiles set rose_badge_rotation = -180.1
     where id = 'a0000000-0000-4000-8000-0000000c0004';
  exception when sqlstate '23514' then v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: rose_badge_rotation below -180 must be refused';
  end if;

  -- الحدّان نفسهما مقبولان (قيد مغلق)، ثم يُعاد الصفر.
  update public.profiles set rose_badge_rotation = 180
   where id = 'a0000000-0000-4000-8000-0000000c0004';
  update public.profiles set rose_badge_rotation = -180
   where id = 'a0000000-0000-4000-8000-0000000c0004';
  update public.profiles set rose_badge_rotation = 0
   where id = 'a0000000-0000-4000-8000-0000000c0004';

  -- المنح: قراءة وكتابة عمود الدوران لصاحب الحساب وحده، ولا كتابة لـanon.
  if not has_column_privilege('authenticated', 'public.profiles', 'rose_badge_rotation', 'SELECT') then
    raise exception 'ASSERT: the rotation column must be readable to render the badge';
  end if;
  if not has_column_privilege('authenticated', 'public.profiles', 'rose_badge_rotation', 'UPDATE') then
    raise exception 'ASSERT: the account owner must be able to save the rotation';
  end if;
  if has_column_privilege('anon', 'public.profiles', 'rose_badge_rotation', 'UPDATE') then
    raise exception 'ASSERT: anon must not write the rotation column';
  end if;

  raise notice 'PASS: the rotation column keeps its type, default, bounds and column grants';
end $$;

-- ---------------------------------------------------------------------
-- 3) منح الأعمدة: لا كتابة الحالة من أي دور عميل
-- ---------------------------------------------------------------------
do $$
declare
  v_column record;
begin
  if not has_column_privilege('authenticated', 'public.profiles', 'rose_badge_x', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.profiles', 'rose_badge_y', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.profiles', 'rose_badge_scale', 'UPDATE') then
    raise exception 'ASSERT: the account owner must be able to save the placement';
  end if;

  if has_column_privilege('authenticated', 'public.profiles', 'rose_badge_enabled', 'UPDATE') then
    raise exception 'ASSERT: no client role may write rose_badge_enabled';
  end if;
  if has_column_privilege('anon', 'public.profiles', 'rose_badge_x', 'UPDATE')
     or has_column_privilege('anon', 'public.profiles', 'rose_badge_y', 'UPDATE')
     or has_column_privilege('anon', 'public.profiles', 'rose_badge_scale', 'UPDATE')
     or has_column_privilege('anon', 'public.profiles', 'rose_badge_enabled', 'UPDATE') then
    raise exception 'ASSERT: anon must not write any rose badge column';
  end if;
  -- منح الجدول يقوم مقام منح كل الأعمدة، فسحب منح العمود وحده لا يكفي.
  -- يُفحص ACL الجدول نفسه: PUBLIC (grantee = 0) وanon وauthenticated.
  -- (هنا يمرّ الفحص لأن الترحيل التصحيحي 20271232000100 سحب المنح بعد أن
  -- منحته CI قبل ترحيل الوسام، لا لخلوّ قاعدة الاختبار منه ابتداءً.)
  if exists (
    select 1
    from pg_class c
    cross join lateral aclexplode(coalesce(c.relacl, '{}'::aclitem[])) a
    left join pg_roles r on r.oid = a.grantee
    where c.oid = 'public.profiles'::regclass
      and a.privilege_type = 'UPDATE'
      and coalesce(r.rolname, 'PUBLIC') in ('PUBLIC', 'anon', 'authenticated')
  ) then
    raise exception 'ASSERT: no table-level UPDATE privilege may be granted on profiles to PUBLIC, anon or authenticated';
  end if;

  -- ولا منح على أعمدة الوسام لـPUBLIC (منح الجدول يُسحب أعلاه، والعمود بلا منح).
  if exists (
    select 1
    from pg_attribute
    cross join lateral aclexplode(coalesce(pg_attribute.attacl, '{}'::aclitem[])) a
    where pg_attribute.attrelid = 'public.profiles'::regclass
      and pg_attribute.attname in ('rose_badge_enabled', 'rose_badge_x', 'rose_badge_y', 'rose_badge_scale')
      and a.privilege_type = 'UPDATE'
      and a.grantee = 0
  ) then
    raise exception 'ASSERT: PUBLIC must not write any rose badge column';
  end if;

  -- 20271201000005 منح authenticated UPDATE على أعمدة تعديل الملف (الاسم
  -- والسيرة والمدينة والوسائط والإعدادات...). الترحيل التصحيحي سحب منح الجدول
  -- وحده، فيجب أن تبقى هذه المنح كما هي، وأن لا يعود is_verified ولا عمود
  -- الوسام ولا المعرّف ولا أعمدة الوقت ممنوحاً لأي دور عميل.
  for v_column in
    select a.attname
    from pg_attribute a
    where a.attrelid = 'public.profiles'::regclass
      and a.attnum > 0
      and not a.attisdropped
  loop
    if v_column.attname in ('id', 'created_at', 'updated_at', 'is_verified',
                            'is_deactivated', 'rose_badge_enabled') then
      if has_column_privilege('authenticated', 'public.profiles', v_column.attname, 'UPDATE') then
        raise exception 'ASSERT: authenticated must not hold UPDATE on %', v_column.attname;
      end if;
    elsif not has_column_privilege('authenticated', 'public.profiles', v_column.attname, 'UPDATE') then
      raise exception 'ASSERT: the profile edit grant on % must survive the corrective migration', v_column.attname;
    end if;

    -- anon لا يكتب أي عمود: لا منح جدول ولا منح أعمدة.
    if has_column_privilege('anon', 'public.profiles', v_column.attname, 'UPDATE') then
      raise exception 'ASSERT: anon must not hold UPDATE on %', v_column.attname;
    end if;
  end loop;

  if not has_column_privilege('authenticated', 'public.profiles', 'rose_badge_enabled', 'SELECT') then
    raise exception 'ASSERT: the badge state must be readable to render it';
  end if;

  raise notice 'PASS: the profile edit grants survive, and the flag, the verified column and the table grant are gone';
end $$;

-- ---------------------------------------------------------------------
-- 4) صاحب الحساب يحدّث موضعه وحقوله، والحارس والمنح يرفضان الحالة والتوثيق
-- ---------------------------------------------------------------------
-- سياسة اختبارية تحاكي سياسة الإنتاج "Users can update their own profile".
create policy aani_test_profiles_read on public.profiles
  for select to authenticated using (true);
create policy aani_test_profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000c0004', true);

-- منح اختباري للعمود المحمي: يثبت أن الحارس يرفض حتى مع وجود المنح.
grant update (rose_badge_enabled) on public.profiles to authenticated;

set local role authenticated;

do $$
declare
  v_rows integer := 0;
  v_refused boolean := false;
begin
  -- (أ) صاحب الحساب يحدّث إحداثياته وحجمه: مسموح لصفّه.
  update public.profiles
     set rose_badge_x = 40, rose_badge_y = 60, rose_badge_scale = 1.5
   where id = 'a0000000-0000-4000-8000-0000000c0004';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'ASSERT: the owner must update his own placement, rows=%', v_rows;
  end if;

  -- (أ-2) تعديل الملف الشخصي العادي بمنح 20271201000005 (الاسم الظاهر
  --       والسيرة والمدينة): بقي مسموحاً بعد الترحيل التصحيحي — منح الأعمدة
  --       لم تُمسّ، ولا يعتمد على منح الجدول.
  update public.profiles
     set full_name = 'مستخدم عادي', display_name = 'أهلاً',
         bio = 'سيرة قصيرة', city = 'البصرة'
   where id = 'a0000000-0000-4000-8000-0000000c0004';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'ASSERT: the profile edit columns must stay writable, rows=%', v_rows;
  end if;

  -- (ب) صف حساب آخر: لا صف يتغيّر (RLS يحصر الصف بصاحبه).
  update public.profiles
     set rose_badge_x = 95, rose_badge_y = 95
   where id = 'a0000000-0000-4000-8000-0000000c0005';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'ASSERT: a client must not update another account placement, rows=%', v_rows;
  end if;

  -- (ج) تغيير الحالة من جلسة عميل: يرفضه الحارس 42501.
  begin
    update public.profiles set rose_badge_enabled = true
     where id = 'a0000000-0000-4000-8000-0000000c0004';
  exception when sqlstate '42501' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: a client session must not change rose_badge_enabled';
  end if;

  -- (د) عمود التوثيق محمي أيضاً: منح الجدول الواسع كان يمنحه، وبعد سحبه لا
  --     منح للعميل، فالكتابة مرفوضة (42501) قبل أي مشغّل.
  v_refused := false;
  begin
    update public.profiles set is_verified = true
     where id = 'a0000000-0000-4000-8000-0000000c0004';
  exception when sqlstate '42501' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: a client session must not change is_verified';
  end if;

  raise notice 'PASS: the owner saves his placement and profile fields, cannot touch another account, and cannot flip the flag or the verified badge';
end $$;

reset role;

-- يُسحب المنح الاختباري فوراً حتى تبقى الصلاحيات الفعلية كما كتبها الترحيل.
revoke update (rose_badge_enabled) on public.profiles from authenticated;

do $$
begin
  if exists (
    select 1 from public.profiles p
    where p.id = 'a0000000-0000-4000-8000-0000000c0004'
      and (p.rose_badge_enabled or p.rose_badge_x is distinct from 40
           or p.rose_badge_y is distinct from 60 or p.rose_badge_scale is distinct from 1.5)
  ) then
    raise exception 'ASSERT: the refused flag change must not alter the row';
  end if;
  -- الحقول المسموحة احتفظت بما كتبه صاحب الحساب (لا تُلغى ولا تُعاد ضبطاً).
  if not exists (
    select 1 from public.profiles p
    where p.id = 'a0000000-0000-4000-8000-0000000c0004'
      and p.display_name = 'أهلاً' and p.bio = 'سيرة قصيرة'
  ) then
    raise exception 'ASSERT: the allowed profile fields must keep the owner values';
  end if;
  if exists (
    select 1 from public.profiles p
    where p.id = 'a0000000-0000-4000-8000-0000000c0005'
      and (p.rose_badge_x is not null or p.rose_badge_y is not null)
  ) then
    raise exception 'ASSERT: another account placement must stay untouched';
  end if;
  -- عمود التوثيق لم يتغيّر: محاولة العميل رُفضت ولم تُكتب.
  if exists (
    select 1 from public.profiles p
    where p.id = 'a0000000-0000-4000-8000-0000000c0004' and p.is_verified
  ) then
    raise exception 'ASSERT: the refused verified change must not alter the row';
  end if;
  if has_column_privilege('authenticated', 'public.profiles', 'rose_badge_enabled', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'is_verified', 'UPDATE') then
    raise exception 'ASSERT: the permanent ACL must not grant the flag or the verified column';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 5) الإجراء الإداري: منح أول مرة، ثم idempotent، ثم سحب
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000c0002', true);

do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_grant_rose_badge(
    'a0000000-0000-4000-8000-0000000c0004', 'قرار إداري');

  if (v_result ->> 'ok')::boolean is not true
     or (v_result ->> 'rose_badge_enabled')::boolean is not true
     or (v_result ->> 'changed')::boolean is not true then
    raise exception 'ASSERT: the first grant must apply and report the real state, got %', v_result;
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = 'a0000000-0000-4000-8000-0000000c0004'
      and p.rose_badge_enabled
  ) then
    raise exception 'ASSERT: the grant must persist the badge ownership';
  end if;

  -- التدقيق: المسؤول، الحساب المستهدف، العملية، والنتيجة.
  if not exists (
    select 1 from public.aani_admin_audit_log a
    where a.action = 'grant_rose_badge'
      and a.target_type = 'user'
      and a.target_id = 'a0000000-0000-4000-8000-0000000c0004'
      and a.actor_user_id = 'a0000000-0000-4000-8000-0000000c0002'
      and a.result = 'ok'
      and a.sensitive
  ) then
    raise exception 'ASSERT: the grant must be audited with its actor, target and result';
  end if;

  -- المنح مرة أخرى: لا تغيير، لكن يُسجَّل في التدقيق أيضاً.
  v_result := public.aani_admin_grant_rose_badge(
    'a0000000-0000-4000-8000-0000000c0004', 'قرار إداري');
  if (v_result ->> 'changed')::boolean is not false
     or (v_result ->> 'rose_badge_enabled')::boolean is not true then
    raise exception 'ASSERT: a repeated grant must stay idempotent, got %', v_result;
  end if;

  -- الموضع الذي حفظه صاحب الحساب لم يُمسّ بالمنح.
  if not exists (
    select 1 from public.profiles p
    where p.id = 'a0000000-0000-4000-8000-0000000c0004'
      and p.rose_badge_x = 40 and p.rose_badge_y = 60 and p.rose_badge_scale = 1.5
  ) then
    raise exception 'ASSERT: granting the badge must not reset the owner placement';
  end if;

  raise notice 'PASS: the admin grant applies, is idempotent, keeps the placement and is audited';
end $$;

do $$
declare
  v_state jsonb;
  v_refused boolean := false;
begin
  -- الحالة الفعلية من الخادم (يحدّد الزر في اللوحة).
  v_state := public.aani_admin_rose_badge_state('a0000000-0000-4000-8000-0000000c0004');
  if (v_state ->> 'ok')::boolean is not true
     or (v_state ->> 'enabled')::boolean is not true
     or (v_state ->> 'x')::numeric is distinct from 40
     or (v_state ->> 'y')::numeric is distinct from 60
     or (v_state ->> 'scale')::numeric is distinct from 1.5 then
    raise exception 'ASSERT: the panel must read the real state and placement, got %', v_state;
  end if;

  -- السحب.
  v_state := public.aani_admin_revoke_rose_badge(
    'a0000000-0000-4000-8000-0000000c0004', 'قرار إداري');
  if (v_state ->> 'ok')::boolean is not true
     or (v_state ->> 'rose_badge_enabled')::boolean is not false
     or (v_state ->> 'changed')::boolean is not true then
    raise exception 'ASSERT: the revoke must apply and report the real state, got %', v_state;
  end if;

  if exists (
    select 1 from public.profiles p
    where p.id = 'a0000000-0000-4000-8000-0000000c0004' and p.rose_badge_enabled
  ) then
    raise exception 'ASSERT: the revoke must clear the badge ownership';
  end if;

  if not exists (
    select 1 from public.aani_admin_audit_log a
    where a.action = 'revoke_rose_badge'
      and a.target_id = 'a0000000-0000-4000-8000-0000000c0004'
      and a.actor_user_id = 'a0000000-0000-4000-8000-0000000c0002'
      and a.result = 'ok'
  ) then
    raise exception 'ASSERT: the revoke must be audited';
  end if;

  -- السحب لا يمحو موضع صاحب الحساب (فيعود كما كان عند المنح القادم).
  if not exists (
    select 1 from public.profiles p
    where p.id = 'a0000000-0000-4000-8000-0000000c0004'
      and p.rose_badge_x = 40 and p.rose_badge_y = 60
  ) then
    raise exception 'ASSERT: revoking must not wipe the owner placement';
  end if;

  raise notice 'PASS: the revoke clears the ownership, keeps the placement and is audited';
end $$;

-- ---------------------------------------------------------------------
-- 6) الحسابات المحمية لا تُمنح ولا تُسحب (42501)
-- ---------------------------------------------------------------------
do $$
declare
  v_refused boolean;
  v_uid text;
begin
  foreach v_uid in array array[
    'a0000000-0000-4000-8000-0000000c0001'::text,
    'a0000000-0000-4000-8000-0000000c0002'::text,
    'a0000000-0000-4000-8000-0000000c0003'::text
  ] loop
    v_refused := false;
    begin
      perform public.aani_admin_grant_rose_badge(v_uid::uuid, 'قرار إداري');
    exception when sqlstate '42501' then
      v_refused := true;
    end;
    if not v_refused then
      raise exception 'ASSERT: the protected account % must be refused', v_uid;
    end if;
  end loop;

  if exists (
    select 1 from public.profiles p
    where p.id in (
      'a0000000-0000-4000-8000-0000000c0001',
      'a0000000-0000-4000-8000-0000000c0002',
      'a0000000-0000-4000-8000-0000000c0003')
      and p.rose_badge_enabled
  ) then
    raise exception 'ASSERT: a protected account must not hold the rose badge';
  end if;

  raise notice 'PASS: protected accounts are refused and unchanged';
end $$;

-- ---------------------------------------------------------------------
-- 7) حساب عادي: لا يمنح ولا يقرأ حالة الوسام (42501)
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000c0005', true);

do $$
declare
  v_refused boolean;
begin
  v_refused := false;
  begin
    perform public.aani_admin_grant_rose_badge('a0000000-0000-4000-8000-0000000c0005', 'قرار إداري');
  exception when sqlstate '42501' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: a normal account must not grant the rose badge';
  end if;

  v_refused := false;
  begin
    perform public.aani_admin_revoke_rose_badge('a0000000-0000-4000-8000-0000000c0004', 'قرار إداري');
  exception when sqlstate '42501' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: a normal account must not revoke the rose badge';
  end if;

  v_refused := false;
  begin
    perform public.aani_admin_rose_badge_state('a0000000-0000-4000-8000-0000000c0004');
  exception when sqlstate '42501' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: a normal account must not read another account rose badge state';
  end if;

  -- ولا تنفيذ للدالة الداخلية من أي دور عميل.
  if has_function_privilege('authenticated',
       'public._aani_admin_set_rose_badge(uuid, boolean, text)', 'EXECUTE')
     or has_function_privilege('anon',
       'public._aani_admin_set_rose_badge(uuid, boolean, text)', 'EXECUTE') then
    raise exception 'ASSERT: the internal setter must not be executable by a client role';
  end if;

  -- ولا سجل تدقيق من محاولة مرفوضة.
  if exists (
    select 1 from public.aani_admin_audit_log a
    where a.action in ('grant_rose_badge', 'revoke_rose_badge')
      and a.actor_user_id = 'a0000000-0000-4000-8000-0000000c0005'
  ) then
    raise exception 'ASSERT: a refused attempt must not write an audit row';
  end if;

  raise notice 'PASS: a normal account is refused everywhere with no audit row';
end $$;

-- ---------------------------------------------------------------------
-- 8) بعد كل الرفض: الإداري وحده ما زال قادراً (لا تراجع للصلاحية)
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000c0002', true);

do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_grant_rose_badge(
    'a0000000-0000-4000-8000-0000000c0005', 'قرار إداري');
  if (v_result ->> 'ok')::boolean is not true
     or (v_result ->> 'rose_badge_enabled')::boolean is not true then
    raise exception 'ASSERT: the admin must still grant after the refusals, got %', v_result;
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = 'a0000000-0000-4000-8000-0000000c0005' and p.rose_badge_enabled
  ) then
    raise exception 'ASSERT: the second grant was not persisted';
  end if;

  raise notice 'PASS: only the admin account keeps the grant path after the refusals';
end $$;

rollback;
