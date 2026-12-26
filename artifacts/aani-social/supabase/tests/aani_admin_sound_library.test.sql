-- اختبار مكتبة الأصوات الإدارية (الترحيلان 20280130000000 و20280131000000) على PostgreSQL مؤقت.
--
-- يُشغَّل بعد: harness/aani_admin_sound_library_schema.sql، ثم ترحيل RBAC
-- 20271201000000، ثم ترحيل الأفعال والتدقيق 20271201000001، ثم الترحيل
-- 20280130000000، ثم الترحيل 20280131000000، ويعاد تطبيق الترحيلين (idempotency).
-- لا Supabase حقيقي ولا شبكة.
--
-- يثبت:
--   * منح التنفيذ لـauthenticated وحده، ومنع anon وpublic من الدوال.
--   * رفض القراءة والبحث والحذف وتغيير الاسم لحساب بلا admin.content.moderate (42501) بلا أي أثر.
--   * نجاح البحث في العنوان واسم صاحب الصوت ونجاح قراءة القائمة للإداري.
--   * رفض تغيير الاسم الفارغ/المسافات (بما فيها NBSP ومحارف Unicode البيضاء)
--     والطويل والصوت غير الموجود دون أثر.
--   * نجاح تغيير الاسم وحفظه في public.sounds.title وظهوره في القائمة والبحث،
--     مع بقاء معرف الصوت وصاحبه وروابطه وملفاته والمنشورات والقصص دون تغيير.
--   * نجاح الحذف المصرّح به لسجل الصوت وحده.
--   * بقاء المنشورات والقصص وتصفير sound_id للمرتبط بالصوت المحذوف فقط.
--   * بقاء ملفات الوسائط المشتركة كما هي.
--   * تسجيل الحذف في سجل التدقيق بالفاعل والهدف والنتيجة.
--   * تكرار الحذف آمن: نجاح بلا حذف إضافي ولا مساس بالمنشورات أو القصص.
--
-- يعمل داخل معاملة ويُعيد التراجع؛ لا يغيّر بيانات دائمة.

\set ON_ERROR_STOP on

\set adm 'a0000000-0000-4000-8000-00000000b002'
\set usr 'a0000000-0000-4000-8000-00000000b004'
\set creator 'a0000000-0000-4000-8000-00000000b005'
\set sound_a '50000000-0000-4000-8000-000000000001'
\set sound_b '50000000-0000-4000-8000-000000000002'
\set post_a '60000000-0000-4000-8000-000000000001'
\set post_b '60000000-0000-4000-8000-000000000002'
\set story_a '70000000-0000-4000-8000-000000000001'
\set story_b '70000000-0000-4000-8000-000000000002'

begin;

-- ---------------------------------------------------------------------
-- 1) الصلاحيات: الدالتان لـauthenticated وحدهما، ولا anon
-- ---------------------------------------------------------------------
do $$
begin
  if not has_function_privilege(
    'authenticated', 'public.aani_admin_list_sounds(text,integer,integer)', 'EXECUTE'
  ) then
    raise exception 'ASSERT: authenticated must execute aani_admin_list_sounds';
  end if;
  if not has_function_privilege(
    'authenticated', 'public.aani_admin_delete_sound(uuid)', 'EXECUTE'
  ) then
    raise exception 'ASSERT: authenticated must execute aani_admin_delete_sound';
  end if;
  if has_function_privilege(
    'anon', 'public.aani_admin_list_sounds(text,integer,integer)', 'EXECUTE'
  ) then
    raise exception 'ASSERT: anon must not execute aani_admin_list_sounds';
  end if;
  if has_function_privilege(
    'anon', 'public.aani_admin_delete_sound(uuid)', 'EXECUTE'
  ) then
    raise exception 'ASSERT: anon must not execute aani_admin_delete_sound';
  end if;
  if not has_function_privilege(
    'authenticated', 'public.aani_admin_rename_sound(uuid,text)', 'EXECUTE'
  ) then
    raise exception 'ASSERT: authenticated must execute aani_admin_rename_sound';
  end if;
  if has_function_privilege(
    'anon', 'public.aani_admin_rename_sound(uuid,text)', 'EXECUTE'
  ) then
    raise exception 'ASSERT: anon must not execute aani_admin_rename_sound';
  end if;
  if exists (
    select 1
    from pg_proc p,
      aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'public.aani_admin_rename_sound(uuid,text)'::regprocedure
      and a.grantee = 0
      and a.privilege_type = 'EXECUTE'
  ) then
    raise exception 'ASSERT: public must not execute aani_admin_rename_sound';
  end if;
  if not exists (
    select 1 from pg_proc
    where oid = 'public.aani_admin_rename_sound(uuid,text)'::regprocedure
      and prosecdef
      and 'search_path=""' = any(coalesce(proconfig, array[]::text[]))
  ) then
    raise exception 'ASSERT: aani_admin_rename_sound must be security definer with an empty search_path';
  end if;
  if has_function_privilege(
    'authenticated', 'public._aani_admin_require(text)', 'EXECUTE'
  ) then
    raise exception 'ASSERT: internal guard must not be callable by clients';
  end if;
  if has_function_privilege(
    'authenticated', 'public._aani_admin_write_audit(text,text,uuid,text,text,text,text,boolean)', 'EXECUTE'
  ) then
    raise exception 'ASSERT: audit writer must not be callable by clients';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) حساب بلا admin.content.moderate: تُرفض القراءة والحذف بلا أثر
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', :'usr', true);

do $$
declare
  v_refused boolean;
begin
  if public.aani_admin_has_permission('admin.content.moderate') then
    raise exception 'ASSERT: the normal account must not hold admin.content.moderate';
  end if;

  -- القراءة مرفوضة.
  v_refused := false;
  begin
    perform public.aani_admin_list_sounds(null, 20, 0);
    raise exception 'ASSERT: unauthorized list_sounds succeeded';
  exception when sqlstate '42501' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: unauthorized list_sounds was not refused with 42501';
  end if;

  -- البحث مرفوض أيضاً.
  v_refused := false;
  begin
    perform public.aani_admin_list_sounds('المطر', 20, 0);
    raise exception 'ASSERT: unauthorized searched sounds';
  exception when sqlstate '42501' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: unauthorized sound search was not refused with 42501';
  end if;

  -- الحذف مرفوض.
  v_refused := false;
  begin
    perform public.aani_admin_delete_sound('50000000-0000-4000-8000-000000000001');
    raise exception 'ASSERT: unauthorized delete_sound succeeded';
  exception when sqlstate '42501' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: unauthorized delete_sound was not refused with 42501';
  end if;

  -- تغيير الاسم مرفوض.
  v_refused := false;
  begin
    perform public.aani_admin_rename_sound('50000000-0000-4000-8000-000000000002', 'اسم غير مصرح');
    raise exception 'ASSERT: unauthorized rename_sound succeeded';
  exception when sqlstate '42501' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: unauthorized rename_sound was not refused with 42501';
  end if;

  raise notice 'PASS: an account without admin.content.moderate is refused read, search, rename and delete';
end
$$;
reset role;

do $$
begin
  if (select count(*) from public.sounds) <> 2 then
    raise exception 'ASSERT: refused calls must leave both sounds in place';
  end if;
  if exists (
    select 1 from public.sounds
    where id = '50000000-0000-4000-8000-000000000002'
      and title <> 'صوت البحر'
  ) then
    raise exception 'ASSERT: refused rename must leave the sound title unchanged';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_sound' and target_type = 'sound'
  ) then
    raise exception 'ASSERT: refused calls must not write a delete_sound audit record';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log
    where action = 'rename_sound' and target_type = 'sound'
  ) then
    raise exception 'ASSERT: refused calls must not write a rename_sound audit record';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) الحساب الإداري: القراءة والبحث ينجحان
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', :'adm', true);

do $$
declare
  v_result jsonb;
begin
  if not public.aani_admin_has_permission('admin.content.moderate') then
    raise exception 'ASSERT: the admin account must hold admin.content.moderate';
  end if;

  -- قراءة القائمة كاملة: صوتان مع صاحب الصوت.
  v_result := public.aani_admin_list_sounds(null, 20, 0);
  if (v_result ->> 'total')::bigint <> 2 then
    raise exception 'ASSERT: list_sounds total must be 2, got %', v_result ->> 'total';
  end if;
  if jsonb_array_length(v_result -> 'rows') <> 2 then
    raise exception 'ASSERT: list_sounds must return both rows';
  end if;
  if not (v_result -> 'rows') @> jsonb_build_array(
    jsonb_build_object(
      'id', '50000000-0000-4000-8000-000000000002',
      'title', 'صوت البحر',
      'creator_id', 'a0000000-0000-4000-8000-00000000b005',
      'creator_username', 'creator_user',
      'creator_full_name', 'منشئ الأصوات',
      'creator_display_name', 'صانع المحتوى',
      'source_video_url', 'https://media.example/audio/sea-original.mp4',
      'preview_url', 'https://media.example/audio/sea-preview.m4a'
    )
  ) then
    raise exception 'ASSERT: list_sounds row must carry the sound and its creator fields: %', v_result;
  end if;

  -- البحث في العنوان.
  v_result := public.aani_admin_list_sounds('المطر', 20, 0);
  if (v_result ->> 'total')::bigint <> 1
     or v_result -> 'rows' -> 0 ->> 'id' <> '50000000-0000-4000-8000-000000000001' then
    raise exception 'ASSERT: title search must return the rain sound only: %', v_result;
  end if;

  -- البحث باسم صاحب الصوت (username وdisplay_name وfull_name).
  foreach v_result in array array[
    public.aani_admin_list_sounds('creator_user', 20, 0),
    public.aani_admin_list_sounds('صانع المحتوى', 20, 0),
    public.aani_admin_list_sounds('منشئ الأصوات', 20, 0)
  ] loop
    if (v_result ->> 'total')::bigint <> 2 then
      raise exception 'ASSERT: creator search must return both sounds: %', v_result;
    end if;
  end loop;

  raise notice 'PASS: the admin account reads and searches the sound library';
end
$$;
reset role;

-- ---------------------------------------------------------------------
-- 3ب) تغيير الاسم: رفض المدخلات غير الصالحة ثم حفظ الاسم في sounds.title
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', :'adm', true);

do $$
declare
  v_refused boolean;
  v_case text;
  v_cases text[] := array[
    '   ',
    chr(9) || chr(10) || chr(13),
    chr(9) || chr(11) || chr(12) || chr(32),
    chr(160),
    ' ' || chr(160) || ' ',
    chr(5760),
    chr(8192) || chr(8195) || chr(8199),
    chr(8203),
    chr(12288),
    chr(65279),
    chr(10) || chr(160) || chr(12288) || chr(9)
  ];
begin
  -- كل محارف المسافات فقط (بما فيها ما لا يزيله btrim الافتراضي) تُرفض.
  foreach v_case in array v_cases loop
    v_refused := false;
    begin
      perform public.aani_admin_rename_sound('50000000-0000-4000-8000-000000000002', v_case);
      raise exception 'ASSERT: whitespace-only rename succeeded for hex %',
        encode(convert_to(v_case, 'UTF8'), 'hex');
    exception when sqlstate '22023' then
      v_refused := true;
    end;
    if not v_refused then
      raise exception 'ASSERT: whitespace-only title must be refused with 22023: hex %',
        encode(convert_to(v_case, 'UTF8'), 'hex');
    end if;
  end loop;

  -- معرّف فارغ.
  v_refused := false;
  begin
    perform public.aani_admin_rename_sound(null, 'اسم جديد');
    raise exception 'ASSERT: null id rename succeeded';
  exception when sqlstate '22023' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: null sound id must be refused with 22023';
  end if;

  -- اسم أطول من 120 حرفاً.
  v_refused := false;
  begin
    perform public.aani_admin_rename_sound(
      '50000000-0000-4000-8000-000000000002',
      repeat('ا', 121)
    );
    raise exception 'ASSERT: too-long rename succeeded';
  exception when sqlstate '22023' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: title longer than 120 characters must be refused with 22023';
  end if;

  -- صوت غير موجود.
  v_refused := false;
  begin
    perform public.aani_admin_rename_sound('50000000-0000-4000-8000-000000000099', 'اسم جديد');
    raise exception 'ASSERT: missing-sound rename succeeded';
  exception when sqlstate 'P0002' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: missing sound must be refused with P0002';
  end if;

  raise notice 'PASS: whitespace-only, blank, null-id, too-long and missing-sound renames are refused';
end
$$;
reset role;

do $$
begin
  if not exists (
    select 1 from public.sounds
    where id = '50000000-0000-4000-8000-000000000002'
      and title = 'صوت البحر'
  ) then
    raise exception 'ASSERT: refused renames must leave the sound title unchanged';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log
    where action = 'rename_sound' and target_type = 'sound'
  ) then
    raise exception 'ASSERT: refused renames must not write any rename_sound audit record';
  end if;
  raise notice 'PASS: refused renames change neither the title nor the audit log';
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', :'adm', true);

do $$
declare
  v_result jsonb;
begin
  -- الاسم الجديد مع مسافات طرفية: يُحفظ مقصوصاً ويظهر في القائمة والبحث.
  v_result := public.aani_admin_rename_sound(
    '50000000-0000-4000-8000-000000000002',
    '  موج الليل  '
  );
  if (v_result ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: the admin rename must succeed: %', v_result;
  end if;
  if (v_result ->> 'sound_id') is distinct from '50000000-0000-4000-8000-000000000002' then
    raise exception 'ASSERT: the rename result must name the sound: %', v_result;
  end if;
  if (v_result ->> 'title') is distinct from 'موج الليل' then
    raise exception 'ASSERT: the rename result must return the trimmed title: %', v_result;
  end if;

  v_result := public.aani_admin_list_sounds('موج الليل', 20, 0);
  if (v_result ->> 'total')::bigint <> 1
     or v_result -> 'rows' -> 0 ->> 'id' <> '50000000-0000-4000-8000-000000000002'
     or v_result -> 'rows' -> 0 ->> 'title' <> 'موج الليل' then
    raise exception 'ASSERT: the renamed sound must be found by its new title: %', v_result;
  end if;
  v_result := public.aani_admin_list_sounds('صوت البحر', 20, 0);
  if (v_result ->> 'total')::bigint <> 0 then
    raise exception 'ASSERT: the old title must no longer match after rename: %', v_result;
  end if;

  raise notice 'PASS: invalid renames are refused and the new title is persisted and searchable';
end
$$;
reset role;

do $$
begin
  if not exists (
    select 1 from public.sounds
    where id = '50000000-0000-4000-8000-000000000002'
      and title = 'موج الليل'
      and creator_id = 'a0000000-0000-4000-8000-00000000b005'
      and source_video_url = 'https://media.example/audio/sea-original.mp4'
      and preview_url = 'https://media.example/audio/sea-preview.m4a'
  ) then
    raise exception 'ASSERT: rename must update only title and keep id, owner, links and media URLs';
  end if;
  if not exists (
    select 1 from public.sounds
    where id = '50000000-0000-4000-8000-000000000001'
      and title = 'صوت المطر'
  ) then
    raise exception 'ASSERT: renaming one sound must not rename the other';
  end if;

  if (select count(*) from public.posts) <> 2
     or not exists (
       select 1 from public.posts
       where id = '60000000-0000-4000-8000-000000000002'
         and sound_id = '50000000-0000-4000-8000-000000000002'
     ) then
    raise exception 'ASSERT: rename must not delete posts or alter their sound links';
  end if;
  if (select count(*) from public.stories) <> 2
     or not exists (
       select 1 from public.stories
       where id = '70000000-0000-4000-8000-000000000002'
         and sound_id = '50000000-0000-4000-8000-000000000002'
     ) then
    raise exception 'ASSERT: rename must not delete stories or alter their sound links';
  end if;
  if (select count(*) from public.media_assets) <> 3 then
    raise exception 'ASSERT: rename must not delete media files';
  end if;

  if (
    select count(*) from public.aani_admin_audit_log
    where action = 'rename_sound'
      and target_type = 'sound'
      and target_id = '50000000-0000-4000-8000-000000000002'
  ) <> 1 then
    raise exception 'ASSERT: the rename must write exactly one audit record';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'rename_sound'
      and target_type = 'sound'
      and target_id = '50000000-0000-4000-8000-000000000002'
      and actor_user_id = 'a0000000-0000-4000-8000-00000000b002'
      and reason = 'موج الليل'
      and result = 'ok'
      and sensitive is false
  ) then
    raise exception 'ASSERT: the rename audit record must carry actor, new title and ok result';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log
    where action = 'rename_sound'
      and target_id = '50000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'ASSERT: refused/invalid renames must not audit the other sound';
  end if;

  raise notice 'PASS: rename updated sounds.title only, kept posts/stories/media, and audited the actor';
end
$$;

-- ---------------------------------------------------------------------
-- 4) الحذف المصرح به للصوت الأول: نجاح وحذف سجل الصوت وحده
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', :'adm', true);

do $$
declare
  v_deleted jsonb := public.aani_admin_delete_sound('50000000-0000-4000-8000-000000000001');
begin
  if (v_deleted ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: the admin delete must succeed: %', v_deleted;
  end if;
  if (v_deleted ->> 'sound_id') is distinct from '50000000-0000-4000-8000-000000000001' then
    raise exception 'ASSERT: the delete result must name the sound: %', v_deleted;
  end if;
  if (v_deleted ->> 'deleted')::boolean is not true then
    raise exception 'ASSERT: the first delete must mark deleted true: %', v_deleted;
  end if;
  if (v_deleted ->> 'already_deleted')::boolean is not false then
    raise exception 'ASSERT: the first delete must not be flagged already_deleted: %', v_deleted;
  end if;

  raise notice 'PASS: the authorized sound delete succeeds';
end
$$;
reset role;

-- ---------------------------------------------------------------------
-- 5) بعد الحذف الأول: الصوت وحده اختفى، والمنشورات والقصص والوسائط بقيت
-- ---------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from public.sounds where id = '50000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'ASSERT: the deleted sound row must be gone';
  end if;
  if not exists (
    select 1 from public.sounds where id = '50000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: the other sound must remain';
  end if;
  if (select count(*) from public.sounds) <> 1 then
    raise exception 'ASSERT: exactly one sound must remain after the first delete';
  end if;

  -- المنشورات: بقيت كلها، وتصفّر sound_id للمرتبط بالصوت المحذوف وحده.
  if (select count(*) from public.posts) <> 2 then
    raise exception 'ASSERT: posts must not be deleted with the sound';
  end if;
  if not exists (
    select 1 from public.posts
    where id = '60000000-0000-4000-8000-000000000001' and sound_id is null
  ) then
    raise exception 'ASSERT: the post of the deleted sound must remain with sound_id null';
  end if;
  if not exists (
    select 1 from public.posts
    where id = '60000000-0000-4000-8000-000000000002'
      and sound_id = '50000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: the post of the other sound must keep its sound_id';
  end if;

  -- القصص: بقيت كلها، وتصفّر sound_id للمرتبطة بالصوت المحذوف وحده.
  if (select count(*) from public.stories) <> 2 then
    raise exception 'ASSERT: stories must not be deleted with the sound';
  end if;
  if not exists (
    select 1 from public.stories
    where id = '70000000-0000-4000-8000-000000000001' and sound_id is null
  ) then
    raise exception 'ASSERT: the story of the deleted sound must remain with sound_id null';
  end if;
  if not exists (
    select 1 from public.stories
    where id = '70000000-0000-4000-8000-000000000002'
      and sound_id = '50000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: the story of the other sound must keep its sound_id';
  end if;

  -- ملفات الوسائط المشتركة لم تُحذف ولم تتغير.
  if (select count(*) from public.media_assets) <> 3 then
    raise exception 'ASSERT: media files must not be deleted with the sound';
  end if;
  if not exists (
    select 1 from public.media_assets
    where id = '80000000-0000-4000-8000-000000000001'
      and original_path = 'audio/rain-original.mp4'
      and video_url = 'https://media.example/audio/rain-original.mp4'
      and status = 'ready'
      and processing_status = 'ready'
  ) then
    raise exception 'ASSERT: the deleted sound source media file must remain untouched';
  end if;
  if not exists (
    select 1 from public.media_assets
    where id = '80000000-0000-4000-8000-000000000002'
      and original_path = 'audio/rain-preview.m4a'
      and video_url = 'https://media.example/audio/rain-preview.m4a'
      and status = 'ready'
      and processing_status = 'ready'
  ) then
    raise exception 'ASSERT: the deleted sound preview media file must remain untouched';
  end if;
  if not exists (
    select 1 from public.media_assets
    where id = '80000000-0000-4000-8000-000000000003'
      and original_path = 'audio/sea-original.mp4'
      and video_url = 'https://media.example/audio/sea-original.mp4'
  ) then
    raise exception 'ASSERT: the other sound media file must remain untouched';
  end if;

  -- سجل التدقيق: سجل حذف واحد بالفاعل والهدف والنتيجة واسم الصوت.
  if (
    select count(*) from public.aani_admin_audit_log
    where action = 'delete_sound'
      and target_type = 'sound'
      and target_id = '50000000-0000-4000-8000-000000000001'
  ) <> 1 then
    raise exception 'ASSERT: the first delete must write exactly one audit record';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_sound'
      and target_type = 'sound'
      and target_id = '50000000-0000-4000-8000-000000000001'
      and actor_user_id = 'a0000000-0000-4000-8000-00000000b002'
      and reason = 'صوت المطر'
      and result = 'ok'
      and sensitive is false
  ) then
    raise exception 'ASSERT: the delete audit record must carry actor, sound title and ok result';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_sound'
      and target_type = 'sound'
      and target_id = '50000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: the other sound must not be audited as deleted';
  end if;

  raise notice 'PASS: delete removed the sound only, kept posts/stories/media, and audited the actor';
end
$$;

-- ---------------------------------------------------------------------
-- 6) تكرار الحذف: نجاح صريح بلا حذف إضافي
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', :'adm', true);

do $$
declare
  v_repeat jsonb := public.aani_admin_delete_sound('50000000-0000-4000-8000-000000000001');
begin
  if (v_repeat ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: the repeated delete must succeed: %', v_repeat;
  end if;
  if (v_repeat ->> 'sound_id') is distinct from '50000000-0000-4000-8000-000000000001' then
    raise exception 'ASSERT: the repeated delete must echo the sound id: %', v_repeat;
  end if;
  if (v_repeat ->> 'deleted')::boolean is not false then
    raise exception 'ASSERT: the repeated delete must report deleted false: %', v_repeat;
  end if;
  if (v_repeat ->> 'already_deleted')::boolean is not true then
    raise exception 'ASSERT: the repeated delete must report already_deleted true: %', v_repeat;
  end if;

  raise notice 'PASS: repeating the delete is safe and explicit';
end
$$;
reset role;

do $$
begin
  if (select count(*) from public.sounds) <> 1
     or not exists (
       select 1 from public.sounds where id = '50000000-0000-4000-8000-000000000002'
     ) then
    raise exception 'ASSERT: the repeated delete must not remove another sound';
  end if;

  if (select count(*) from public.posts) <> 2 then
    raise exception 'ASSERT: the repeated delete must not touch posts';
  end if;
  if not exists (
    select 1 from public.posts
    where id = '60000000-0000-4000-8000-000000000001' and sound_id is null
  ) or not exists (
    select 1 from public.posts
    where id = '60000000-0000-4000-8000-000000000002'
      and sound_id = '50000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: post sound_id links must stay as after the first delete';
  end if;

  if (select count(*) from public.stories) <> 2 then
    raise exception 'ASSERT: the repeated delete must not touch stories';
  end if;
  if not exists (
    select 1 from public.stories
    where id = '70000000-0000-4000-8000-000000000001' and sound_id is null
  ) or not exists (
    select 1 from public.stories
    where id = '70000000-0000-4000-8000-000000000002'
      and sound_id = '50000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: story sound_id links must stay as after the first delete';
  end if;

  if (select count(*) from public.media_assets) <> 3 then
    raise exception 'ASSERT: the repeated delete must not touch media files';
  end if;

  if (
    select count(*) from public.aani_admin_audit_log
    where action = 'delete_sound'
      and target_type = 'sound'
      and target_id = '50000000-0000-4000-8000-000000000001'
  ) <> 2 then
    raise exception 'ASSERT: the repeated delete must be audited as already deleted';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_sound'
      and target_type = 'sound'
      and target_id = '50000000-0000-4000-8000-000000000001'
      and actor_user_id = 'a0000000-0000-4000-8000-00000000b002'
      and reason = 'already deleted or missing'
      and result = 'ok'
  ) then
    raise exception 'ASSERT: the repeated delete audit record must say already deleted or missing';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log
    where action = 'delete_sound'
      and target_type = 'sound'
      and target_id = '50000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: the repeated delete must not audit the remaining sound';
  end if;

  raise notice 'PASS: the repeated delete changes nothing beyond its audit record';
end
$$;

rollback;
