-- =====================================================================
-- 20280131000000 — تغيير اسم الصوت إدارياً (مكتبة الأصوات)
--
-- دالة RPC واحدة تتحقق خادمياً من admin.content.moderate، تقبل معرف الصوت
-- واسمه الجديد بعد trim، ترفض الفراغ والمسافات البيضاء غير التقليدية والطول
-- الزائد والصوت غير الموجود،
-- وتحدّث public.sounds.title للسجل المحدد وحده ثم تسجّل في سجل التدقيق
-- الإداري. لا تغيّر صاحب الصوت ولا روابطه ولا ملفاته ولا معرفه، ولا تمس
-- المنشورات أو القصص (عناوينها المحفوظة تبقى كما هي).
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.sounds') is null then
    raise exception 'apply the sounds migrations before 20280131000000';
  end if;
  if to_regprocedure('public._aani_admin_require(text)') is null
     or to_regprocedure('public._aani_admin_write_audit(text, text, uuid, text, text, text, text, boolean)') is null then
    raise exception 'apply the admin panel migrations before 20280131000000';
  end if;
end
$$;

create or replace function public.aani_admin_rename_sound(
  p_sound_id uuid,
  p_new_title text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- btrim الافتراضي يزيل المسافة ASCII فقط؛ هذه المجموعة تغطي كل محارف
  -- المسافات البيضاء القياسية في Unicode (بما فيها NBSP والمحارف العريضة)
  -- ومحارف شائعة شبيهة بها مثل zero-width space وBOM.
  v_ws constant text := chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || chr(32)
    || chr(133) || chr(160) || chr(5760)
    || chr(8192) || chr(8193) || chr(8194) || chr(8195)
    || chr(8196) || chr(8197) || chr(8198) || chr(8199)
    || chr(8200) || chr(8201) || chr(8202) || chr(8203)
    || chr(8232) || chr(8233) || chr(8239) || chr(8287)
    || chr(12288) || chr(65279);
  v_title text;
  v_sound public.sounds;
begin
  perform public._aani_admin_require('admin.content.moderate');

  if p_sound_id is null then
    raise exception 'معرّف الصوت مطلوب.' using errcode = '22023';
  end if;
  v_title := btrim(coalesce(p_new_title, ''), v_ws);
  if v_title = '' or v_title ~ '^[[:space:]]*$' then
    raise exception 'عنوان الصوت فارغ.' using errcode = '22023';
  end if;
  if char_length(v_title) > 120 then
    raise exception 'عنوان الصوت أطول من 120 حرفاً.' using errcode = '22023';
  end if;

  select * into v_sound
  from public.sounds
  where id = p_sound_id
  for update;

  if not found then
    raise exception 'الصوت غير موجود.' using errcode = 'P0002';
  end if;

  update public.sounds
    set title = v_title
    where id = v_sound.id;

  perform public._aani_admin_write_audit(
    'rename_sound', 'sound', v_sound.id, v_title, 'ok', null, null, false
  );

  return jsonb_build_object(
    'ok', true,
    'sound_id', v_sound.id,
    'title', v_title
  );
end;
$$;

revoke all on function public.aani_admin_rename_sound(uuid, text) from public, anon;
grant execute on function public.aani_admin_rename_sound(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;
