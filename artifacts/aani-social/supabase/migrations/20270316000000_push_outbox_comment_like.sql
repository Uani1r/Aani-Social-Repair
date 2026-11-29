-- إعجاب التعليق: تمرير معرّف التعليق في حمولة Outbox.
--
-- إعجاب التعليق حدث إشعار مستقل في public.notifications: النوع `like` مع
-- `comment_id` غير فارغ ونصّه «أعجب بتعليقك» (20270128). لكن حمولة Outbox في
-- 20270312000002 كانت تحمل `notification_id/type/reference_id/actor_id` فقط،
-- فيصل Push إلى عامل الإرسال بلا ما يفرّقه عن إعجاب المنشور، ويختلف نص Push
-- عن نص البطاقة داخل التطبيق للحدث نفسه.
--
-- هذا الترحيل يعيد تعريف aani_enqueue_notification_push نفسها ويضيف
-- `comment_id` إلى الحمولة. لا يغيّر أي شرط آخر: نفس حجب الرسائل والمكالمات،
-- ونفس احترام إعدادات الإشعارات، ونفس on conflict do nothing.
--
-- **لم يُطبَّق على أي مشروع.** بتطبيق يدوي بعد المراجعة (كبقية ترحيلات هذا
-- المستودع). قبل تطبيقه: Push يبقى بنص «أعجب بمنشورك» لإعجاب التعليق،
-- والبطاقة داخل التطبيق بالنص الأدق. بعد تطبيقه: النصان متطابقان.

begin;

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
    )
  )
  on conflict (dedupe_key) do nothing;

  return new;
end
$$;

revoke all on function public.aani_enqueue_notification_push() from public, anon, authenticated;

-- المشغّل نفسه: يبقى كما في 20270312000002، فلا مشغّل ثانٍ ولا حدث مزدوج.
drop trigger if exists aani_enqueue_notification_push on public.notifications;
create trigger aani_enqueue_notification_push
after insert on public.notifications
for each row execute function public.aani_enqueue_notification_push();

notify pgrst, 'reload schema';

commit;

-- تحقق (قراءة فقط) بعد التطبيق:
--   select payload -> 'comment_id' as comment_id, payload -> 'type' as type
--   from public.notification_outbox
--   where event_type = 'notification'
--   order by created_at desc
--   limit 20;
