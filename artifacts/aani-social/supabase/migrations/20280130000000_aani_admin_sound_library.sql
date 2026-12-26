-- =====================================================================
-- 20280130000000 — مكتبة الأصوات في لوحة الإدارة
--
-- قراءة أصوات public.sounds مع صاحبها وبحث فوري في العنوان واسم الصاحب،
-- وحذف إداري آمن عبر دالة واحدة تتحقق خادمياً من admin.content.moderate
-- وتسجّل في سجل التدقيق. الحذف يمس سجل الصوت وحده؛ posts.sound_id و
-- stories.sound_id مضبوطان أصلاً بـ ON DELETE SET NULL فلا تُحذف المنشورات
-- أو القصص، ولا تُلمس ملفات الوسائط المشتركة لأن الملف قد يكون مستخدماً في منشور آخر.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.sounds') is null or to_regclass('public.profiles') is null then
    raise exception 'apply the sounds migrations before 20280130000000';
  end if;
  if to_regprocedure('public._aani_admin_require(text)') is null
     or to_regprocedure('public._aani_admin_write_audit(text, text, uuid, text, text, text, text, boolean)') is null then
    raise exception 'apply the admin panel migrations before 20280130000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;
end
$$;

create or replace function public.aani_admin_list_sounds(
  p_search text default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := lower(btrim(coalesce(p_search, '')));
  v_total bigint;
  v_rows jsonb;
begin
  perform public._aani_admin_require('admin.content.moderate');

  select count(*) into v_total
  from public.sounds s
  left join public.profiles p on p.id = s.creator_id
  where v_search = ''
     or position(v_search in lower(coalesce(s.title, ''))) > 0
     or position(v_search in lower(coalesce(p.full_name, ''))) > 0
     or position(v_search in lower(coalesce(p.display_name, ''))) > 0
     or position(v_search in lower(coalesce(p.username, ''))) > 0;

  select coalesce(jsonb_agg(page.row_json order by page.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      jsonb_build_object(
        'id', s.id,
        'title', s.title,
        'creator_id', s.creator_id,
        'creator_username', p.username,
        'creator_full_name', p.full_name,
        'creator_display_name', p.display_name,
        'source_video_url', s.source_video_url,
        'preview_url', s.preview_url,
        'created_at', s.created_at
      ) as row_json,
      s.created_at
    from public.sounds s
    left join public.profiles p on p.id = s.creator_id
    where v_search = ''
       or position(v_search in lower(coalesce(s.title, ''))) > 0
       or position(v_search in lower(coalesce(p.full_name, ''))) > 0
       or position(v_search in lower(coalesce(p.display_name, ''))) > 0
       or position(v_search in lower(coalesce(p.username, ''))) > 0
    order by s.created_at desc
    limit v_limit offset v_offset
  ) as page;

  return jsonb_build_object(
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows
  );
end;
$$;

create or replace function public.aani_admin_delete_sound(
  p_sound_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sound public.sounds;
begin
  perform public._aani_admin_require('admin.content.moderate');

  if p_sound_id is null then
    raise exception 'sound id required' using errcode = '22023';
  end if;

  select * into v_sound
  from public.sounds
  where id = p_sound_id
  for update;

  -- آمن عند تكرار الطلب أو انقطاع الاتصال: الحذف الأول يزيل السجل، والتكرار
  -- يعيد نجاحاً صريحاً بلا أثر جديد ولا حذف لمنشورات/قصص.
  if not found then
    perform public._aani_admin_write_audit(
      'delete_sound', 'sound', p_sound_id, 'already deleted or missing', 'ok', null, null, false
    );
    return jsonb_build_object(
      'ok', true,
      'sound_id', p_sound_id,
      'deleted', false,
      'already_deleted', true
    );
  end if;

  delete from public.sounds where id = v_sound.id;

  perform public._aani_admin_write_audit(
    'delete_sound', 'sound', v_sound.id, coalesce(v_sound.title, ''), 'ok', null, null, false
  );

  return jsonb_build_object(
    'ok', true,
    'sound_id', v_sound.id,
    'deleted', true,
    'already_deleted', false
  );
end;
$$;

revoke all on function public.aani_admin_list_sounds(text, integer, integer) from public, anon;
grant execute on function public.aani_admin_list_sounds(text, integer, integer) to authenticated;

revoke all on function public.aani_admin_delete_sound(uuid) from public, anon;
grant execute on function public.aani_admin_delete_sound(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
