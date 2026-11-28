-- =====================================================================
-- Aani Social — فرض التعطيل خادمياً على العمليات الحساسة
-- الإصدار: 20271201000004
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271201000001 (aani_admin_is_suspended).
--
-- المبدأ: التعطيل مفروض في الخادم لا في الواجهة. الحساب المعطّل (فعّال وفق
-- توقيت قاعدة البيانات) ممنوع من العمليات التي تغيّر البيانات الحساسة:
--   * إنشاء منشور (public.posts)
--   * إرسال رسالة (public.messages)
--   * إنشاء تعليق (public.comments)
-- تبقى متاحة: تسجيل الخروج، تقديم الطعن، قراءة حالة التعطيل/الطعن (لا تمس
-- هذه الجداول). لا يُحذف أي محتوى أو محادثة بسبب التعطيل.
--
-- التنفيذ عبر BEFORE INSERT trigger (security definer) يفشل مع إبقاء المعاملة
-- دون تغيير (fail-closed). لا يُعتمد على RLS وحده ولا على إخفاء الأزرار.
-- =====================================================================

begin;

-- دالة الحارس: ترفع استثناء إذا كان المستخدم الحالي معطّلاً.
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
  return null; -- BEFORE INSERT: القيمة المُعادة غير مستخدمة.
end;
$$;

revoke all on function public.aani_guard_not_suspended() from public, anon, authenticated;

-- المنشورات: امنع الإنشاء من حساب معطّل.
drop trigger if exists aani_block_suspended_post_insert on public.posts;
create trigger aani_block_suspended_post_insert
  before insert on public.posts
  for each row execute function public.aani_guard_not_suspended();

-- الرسائل: امنع الإرسال من حساب معطّل.
drop trigger if exists aani_block_suspended_message_insert on public.messages;
create trigger aani_block_suspended_message_insert
  before insert on public.messages
  for each row execute function public.aani_guard_not_suspended();

-- التعليقات: امنع الإنشاء من حساب معطّل.
drop trigger if exists aani_block_suspended_comment_insert on public.comments;
create trigger aani_block_suspended_comment_insert
  before insert on public.comments
  for each row execute function public.aani_guard_not_suspended();

commit;