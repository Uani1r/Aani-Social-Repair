-- إشعار الإدارة العام (Admin Broadcast Notification).
--
-- يضيف دالة RPC خادمية ترسل إشعاراً واحداً لجميع الحسابات في public.notifications
-- بنوع admin_broadcast، مع صلاحية admin.system.diagnostics، ويحدّث trigger
-- aani_enqueue_notification_push لتمرير عنوان/نص الإشعار الإداري إلى outbox
-- دون تغيير سلوك بقية الأنواع.
--
-- لا ينشئ جدولاً جديداً ولا يغيّر بنية الجداول القائمة.

begin;

-- 1) إرسال إشعار إداري لجميع الحسابات ---------------------------------------
create or replace function public.aani_admin_broadcast_notification(p_message text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_broadcast_id uuid := gen_random_uuid();
  v_recipients integer := 0;
  v_message text := p_message;
begin
  if v_uid is null then
    raise exception 'aani_admin_broadcast_notification: authentication required'
      using errcode = '42501';
  end if;

  if not public.aani_admin_has_permission('admin.system.diagnostics') then
    raise exception 'aani_admin_broadcast_notification: admin.system.diagnostics required'
      using errcode = '42501';
  end if;

  if v_message is null or btrim(v_message) = '' then
    raise exception 'aani_admin_broadcast_notification: message required'
      using errcode = '22023';
  end if;

  if char_length(v_message) > 500 or octet_length(v_message) > 1200 then
    raise exception 'aani_admin_broadcast_notification: message too long (max 500 chars / 1200 bytes)'
      using errcode = '22023';
  end if;

  insert into public.notifications (user_id, actor_id, type, content, is_read, metadata)
  select
    p.id,
    null,
    'admin_broadcast',
    v_message,
    false,
    jsonb_build_object(
      'source', 'admin_panel',
      'title', 'اني | Ani',
      'broadcast_id', v_broadcast_id,
      'created_by', v_uid
    )
  from public.profiles as p;

  get diagnostics v_recipients = row_count;

  return jsonb_build_object(
    'broadcast_id', v_broadcast_id,
    'recipients', v_recipients
  );
end
$$;

revoke all on function public.aani_admin_broadcast_notification(text) from public, anon;
grant execute on function public.aani_admin_broadcast_notification(text) to authenticated;

-- 2) Trigger outbox: نفس تعريف 20270316000000 مع حقلي الإشعار الإداري --------
create or replace function public.aani_enqueue_notification_push()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  category text;
  disabled boolean := false;
  reference_value uuid := null;
  comment_value uuid := null;
  broadcast_title text := null;
  broadcast_body text := null;
begin
  if new.user_id is null then
    return new;
  end if;
  -- حارس الإشعارات العامة يمنع الرسائل والمكالمات من هذا الجدول،
  -- وهذا فحص إضافي إن غاب الـtrigger لأي سبب.
  if lower(coalesce(new.type, '')) in (
    'message', 'new_message', 'chat_message', 'call', 'incoming_call', 'missed_call'
  ) then
    return new;
  end if;
  -- لا Push لفعل المستخدم على نفسه.
  if to_jsonb(new) ->> 'actor_id' = new.user_id::text then
    return new;
  end if;

  -- reference_id يُقرأ من الصف بأمان، فلا تُفشل الحمولة غير المتوقعة الإدراج.
  begin
    reference_value := nullif(to_jsonb(new) ->> 'reference_id', '')::uuid;
  exception
    when others then
      reference_value := null;
  end;

  -- معرّف التعليق: يسافر ليُفرَّق إعجاب التعليق عن إعجاب المنشور ويوحَّد النص.
  begin
    comment_value := nullif(to_jsonb(new) ->> 'comment_id', '')::uuid;
  exception
    when others then
      comment_value := null;
  end;

  -- الإشعار الإداري العام: النص كاملاً والعنوان الثابت من metadata.
  if lower(coalesce(new.type, '')) = 'admin_broadcast' then
    broadcast_body := coalesce(new.content, '');
    broadcast_title := coalesce(
      nullif((to_jsonb(new) -> 'metadata') ->> 'title', ''),
      'اني | Ani'
    );
  end if;

  category := public.aani_notification_preference_category(new.type);
  if category is not null then
    select coalesce(p.notification_settings -> category = 'false'::jsonb, false)
      into disabled
    from public.profiles as p
    where p.id = new.user_id;
    if disabled then
      return new;
    end if;
  end if;

  insert into public.notification_outbox (
    recipient_user_id, event_type, aggregate_type, aggregate_id, reference_id, dedupe_key, payload
  ) values (
    new.user_id,
    'notification',
    'notification',
    new.id,
    reference_value,
    'notification:' || new.id::text,
    jsonb_build_object(
      'notification_id', new.id,
      'type', new.type,
      'preference_category', category,
      'actor_id', to_jsonb(new) ->> 'actor_id',
      'reference_id', reference_value,
      'comment_id', comment_value
    ) || case
      when broadcast_body is not null then jsonb_build_object(
        'broadcast_title', broadcast_title,
        'broadcast_body', broadcast_body
      )
      else '{}'::jsonb
    end
  )
  on conflict (dedupe_key) do nothing;

  return new;
end
$$;

revoke all on function public.aani_enqueue_notification_push() from public, anon, authenticated;

drop trigger if exists aani_enqueue_notification_push on public.notifications;
create trigger aani_enqueue_notification_push
after insert on public.notifications
for each row execute function public.aani_enqueue_notification_push();

notify pgrst, 'reload schema';

commit;
