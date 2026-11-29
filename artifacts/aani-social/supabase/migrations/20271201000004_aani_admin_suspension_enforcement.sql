-- =====================================================================
-- Aani Social — فرض التعطيل خادمياً على نشاط الحساب الاجتماعي
-- الإصدار: 20271201000004
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271201000001 (aani_admin_is_suspended).
--
-- المبدأ: التعطيل مفروض في الخادم لا في الواجهة. الحساب المعطّل (فعّال وفق
-- توقيت قاعدة البيانات) ممنوع من إنشاء نشاط اجتماعي أو تغييره أو حذفه.
--
-- الجداول والأحداث — مستخرجة من المخطط الفعلي للمستودع:
--   posts              INSERT, UPDATE   منشور
--   comments           INSERT, UPDATE   تعليق
--   messages           INSERT, UPDATE   رسالة
--   stories            INSERT, UPDATE   نشر/تعديل قصة
--   story_views        INSERT, UPDATE   مشاهدة قصة (upsert)
--   story_likes        INSERT, DELETE   إعجاب قصة/إلغاء
--   story_mentions     INSERT, DELETE   إشارة في قصة
--   likes              INSERT, DELETE   إعجاب منشور/إلغاء (الحذف يعدّل العدّاد)
--   comment_likes      INSERT, DELETE   إعجاب تعليق/إلغاء
--   comment_dislikes   INSERT, DELETE   عدم إعجاب تعليق/إلغاء
--   reposts            INSERT, DELETE   إعادة نشر/إلغاء
--   post_shares        INSERT           مشاركة منشور في رسالة
--   follows            INSERT, UPDATE, DELETE   متابعة/قبول طلب/إلغاء
--   follow_requests    INSERT, UPDATE, DELETE   طلب متابعة/قبول/إلغاء
--   bookmarks          INSERT, DELETE   حفظ/إزالة حفظ
--   profile_highlights INSERT           محتوى مبرز في الملف الشخصي
--
-- لا تُحجب عمداً:
--   reports / post_reports (سلامة)، gift وwallet (مالي)، notifications
--   (يكتبها الخادم)، device_tokens (تسجيل جهاز)، وكل كتابة بـ service_role أو
--   داخل مهمة نظامية حيث auth.uid() فارغ.
--
-- التنفيذ: BEFORE row trigger مشترك (security definer) يرفع 42501 فيُرجَع كل
-- شيء (fail-closed) ويغطي INSERT/UPDATE/DELETE. ويعمل داخل RPC لأن auth.uid()
-- يقرأ هوية المستدعي لا مالك الدالة. الجداول غير الموجودة في القاعدة تُتخطّى
-- (to_regclass)، فالتطبيق idempotent على أي بيئة.
-- =====================================================================

begin;

-- دالة الحارس: ترفع 42501 إذا كان المستدعي (auth.uid) معطّلاً.
create or replace function public.aani_guard_not_suspended()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and public.aani_admin_is_suspended(auth.uid()) then
    raise exception 'account suspended: operation blocked' using errcode = '42501';
  end if;
  -- BEFORE DELETE يجب أن يعيد OLD؛ إعادة NEW (NULL) تُلغي الحذف بصمت.
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.aani_guard_not_suspended() from public, anon, authenticated;

-- أسماء المشغّلات من النسخة السابقة (مفردة): تُزال حتى لا تبقى نسخة قديمة.
drop trigger if exists aani_block_suspended_post_insert on public.posts;
drop trigger if exists aani_block_suspended_post_update on public.posts;
drop trigger if exists aani_block_suspended_message_insert on public.messages;
drop trigger if exists aani_block_suspended_message_update on public.messages;
drop trigger if exists aani_block_suspended_comment_insert on public.comments;
drop trigger if exists aani_block_suspended_comment_update on public.comments;

-- مصفوفة الحماية: جدول + أحداثه. الأسماء من المخطط الفعلي حرفياً.
do $$
declare
  spec record;
  guard_event text;
  guard_trigger text;
begin
  for spec in
    select *
    from (values
      ('posts', 'insert,update'),
      ('comments', 'insert,update'),
      ('messages', 'insert,update'),
      ('stories', 'insert,update'),
      ('story_views', 'insert,update'),
      ('story_likes', 'insert,delete'),
      ('story_mentions', 'insert,delete'),
      ('likes', 'insert,delete'),
      ('comment_likes', 'insert,delete'),
      ('comment_dislikes', 'insert,delete'),
      ('reposts', 'insert,delete'),
      ('post_shares', 'insert'),
      ('follows', 'insert,update,delete'),
      ('follow_requests', 'insert,update,delete'),
      ('bookmarks', 'insert,delete'),
      ('profile_highlights', 'insert')
    ) as guard(table_name, events)
  loop
    if to_regclass(format('public.%I', spec.table_name)) is null then
      continue;
    end if;
    foreach guard_event in array string_to_array(spec.events, ',')
    loop
      guard_trigger := format('aani_block_suspended_%s_%s', spec.table_name, guard_event);
      execute format('drop trigger if exists %I on public.%I', guard_trigger, spec.table_name);
      execute format(
        'create trigger %I before %s on public.%I'
        || ' for each row execute function public.aani_guard_not_suspended()',
        guard_trigger, guard_event, spec.table_name
      );
    end loop;
  end loop;
end
$$;

commit;
