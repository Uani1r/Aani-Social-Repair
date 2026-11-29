-- =====================================================================
-- Aani Social — فرض التعطيل خادمياً على كل كتابة اجتماعية للحساب
-- الإصدار: 20271201000004
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271201000001 (aani_admin_is_suspended).
--
-- المبدأ: التعطيل يمنع **كل كتابة اجتماعية** للحساب المعطّل (فعّال وفق توقيت
-- قاعدة البيانات): إنشاء، تعديل، وحذف — فيبقى الحساب للقراءة والطعن فقط.
--
-- حجب DELETE مقصود: الحذف يغيّر حالة مشتركة (عدّادات الإعجابات والمتابعات،
-- وإشعارات الآخرين) ويمحو أثراً قد يلزم للمراجعة، وليس شرطاً للطعن. لذلك كل
-- جدول محمي يحجب الحذف أيضاً، ويعود مسموحاً فور إعادة التفعيل.
--
-- الجداول والأحداث — مستخرجة من المخطط الفعلي للمستودع:
--   posts                       INSERT, UPDATE, DELETE
--   comments                    INSERT, UPDATE, DELETE
--   messages                    INSERT, UPDATE, DELETE
--   stories                     INSERT, UPDATE, DELETE
--   story_views                 INSERT, UPDATE, DELETE
--   story_likes                 INSERT, DELETE
--   story_mentions              INSERT, DELETE
--   likes                       INSERT, DELETE
--   comment_likes               INSERT, DELETE
--   comment_dislikes            INSERT, DELETE
--   reposts                     INSERT, DELETE
--   post_shares                 INSERT, DELETE
--   follows                     INSERT, UPDATE, DELETE
--   follow_requests             INSERT, UPDATE, DELETE
--   bookmarks                   INSERT, DELETE
--   profile_highlights          INSERT, UPDATE, DELETE
--   profile_highlight_collections INSERT, UPDATE, DELETE  (ومنها إعادة الترتيب)
--   profile_highlight_likes     INSERT, DELETE
--
-- مسارات RPC: `aani_reorder_profile_content` يعدّل `posts.display_order` أو
-- `profile_highlight_collections.display_order`، وكلاهما محمي بـUPDATE، فيُرفض
-- داخل الدالة (security definer) لأن auth.uid() يقرأ هوية المستدعي. وكذلك
-- `aani_update_profile_highlight_collection` و`aani_delete_profile_highlight_collection`.
--
-- استثناءات مقصودة (خارج الحجب) مع سبب واضح:
--   * reports / post_reports: السلامة والإبلاغ عن المخالفات تبقى متاحة.
--   * gift وwallet: مالي لا اجتماعي (ويحتاج مساراً مستقلاً).
--   * notifications: يكتبها الخادم.
--   * device_tokens: تسجيل جهاز/إلغاء تسجيل، لا نشاط اجتماعي.
--   * أي كتابة بـ service_role أو داخل مهمة نظامية حيث auth.uid() فارغ.
--
-- التنفيذ: BEFORE ROW trigger مشترك (security definer) يرفع 42501 فيُرجَع كل
-- شيء (fail-closed)، ويعيد OLD في DELETE (إعادة NEW تُلغي الحذف بصمت).
-- الجداول غير الموجودة في القاعدة تُتخطّى (to_regclass)، فالتطبيق idempotent.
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

-- أسماء المشغّلات من النسخ السابقة: تُزال حتى لا تبقى نسخة قديمة.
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
      ('posts', 'insert,update,delete'),
      ('comments', 'insert,update,delete'),
      ('messages', 'insert,update,delete'),
      ('stories', 'insert,update,delete'),
      ('story_views', 'insert,update,delete'),
      ('story_likes', 'insert,delete'),
      ('story_mentions', 'insert,delete'),
      ('likes', 'insert,delete'),
      ('comment_likes', 'insert,delete'),
      ('comment_dislikes', 'insert,delete'),
      ('reposts', 'insert,delete'),
      ('post_shares', 'insert,delete'),
      ('follows', 'insert,update,delete'),
      ('follow_requests', 'insert,update,delete'),
      ('bookmarks', 'insert,delete'),
      ('profile_highlights', 'insert,update,delete'),
      ('profile_highlight_collections', 'insert,update,delete'),
      ('profile_highlight_likes', 'insert,delete')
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
