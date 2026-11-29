-- اختبار لوحة الإدارة: RBAC الدقيق، الفصل المالي/الإداري، التعطيل/الطعون،
-- التفويض المضبوط، مراجعة الرسائل، وسجل التدقيق غير القابل للتلاعب.
--
-- يُشغَّل على بيئة harness/aani_admin_panel_schema.sql بعد تطبيق الترحيل
-- 20271201000000 + 20271201000001. لا يلمس أي مشروع Supabase حقيقي.
--
-- يثبت:
--   * المالي (financial) يملك وظائفه المالية فقط ويفشل في كل وظائف المجتمع
--     وفي كل صلاحيات النشر الرسمي، ولا يدخل لوحة الإدارة.
--   * الإداري الشخصي (admin) يملك وظائف المجتمع ويفشل في المالية ولا يملك
--     صلاحيات النشر الرسمي (نطاق official مستقل).
--   * الحساب الرسمي (official) ينشر رسمياً فقط ويفشل في كل صلاحية إدارية
--     مجتمعية أو مالية، ولا يدخل لوحة الإدارة.
--   * الحساب العادي (none) يفشل في كل شيء.
--   * التزوير (لا jwt claim) → fail-closed.
--   * التعطيل يمنع ويتيح الطعن، وقبول الطعن يعيد التفعيل.
--   * حماية الحسابات الأساسية (المالي/الإداري/الرسمي) من التعطيل/الحذف.
--   * لا تفويض للمالية ولا لغير الإداريين ولا منح الذات.
--   * مراجعة الرسائل تتطلب مرجعاً قانونياً، ومنحة المراجعة لا تُنشأ بلا مُصدِر
--     وسجلها يبقى بعد حذف حساب المسؤول.
--   * العميل لا يستطيع إدراج/تعديل سجل التدقيق.

\set ON_ERROR_STOP on

-- متغيّرات الحسابات (مطابقة لتوزيع الترحيل: مالي / إداري / رسمي / عادي)
\set fin 'a0000000-0000-0000-0000-000000000001'
\set adm1 'a0000000-0000-0000-0000-000000000002'
\set off 'a0000000-0000-0000-0000-000000000003'
\set usr 'a0000000-0000-0000-0000-000000000004'

-- 1) الصلاحيات الممنوحة للأدوار (منح التنفيذ موجودة)
do $$
begin
  if not has_function_privilege('authenticated', 'public.aani_admin_actor()', 'execute') then
    raise exception 'authenticated must read actor';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_suspend_user(uuid,text,timestamptz)', 'execute') then
    raise exception 'authenticated must call suspend_user';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_actor()', 'execute') then
    raise exception 'anon must NOT execute actor';
  end if;
end
$$;

-- 2) المالي: نطاق مالي فقط، ممنوع من المجتمع
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
do $$
declare v jsonb; v_cap text; v_ok boolean;
begin
  v := public.aani_admin_actor();
  v_cap := v->>'capability';
  if v_cap is distinct from 'financial' then
    raise exception 'ASSERT: financial capability expected, got %', v_cap;
  end if;
  if not public.aani_admin_has_permission('financial.balance.read') then
    raise exception 'ASSERT: financial must read balance';
  end if;
  if public.aani_admin_has_permission('admin.users.manage') then
    raise exception 'ASSERT: financial must NOT have admin.users.manage';
  end if;
  -- المالي ممنوع من إدارة الأدوار والحسابات الإدارية (قديم + جديد).
  if public.aani_has_permission('core.founder.roles.manage') then
    raise exception 'ASSERT: financial must NOT manage roles (old)';
  end if;
  if public.aani_has_permission('core.accounts.write') then
    raise exception 'ASSERT: financial must NOT write accounts (old)';
  end if;
  if public.aani_has_permission('core.admin.users.manage') then
    raise exception 'ASSERT: financial must NOT have community admin (old)';
  end if;
  if public.aani_admin_has_permission('admin.roles.delegate') then
    raise exception 'ASSERT: financial must NOT delegate roles (new)';
  end if;
  -- يفشل في تعطيل مستخدم
  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000004', 'x', null);
    raise exception 'ASSERT: financial suspended a user (should fail)';
  exception
    when insufficient_privilege then null;
  end;
  -- يفشل في منح/سحب صلاحية إدارية
  begin
    perform public.aani_admin_grant_permission('a0000000-0000-0000-0000-000000000003', 'admin.audit.read', 'x', null);
    raise exception 'ASSERT: financial granted an admin permission (should fail)';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 3) الإداري: نطاق إداري، ممنوع من المالية، يستطيع التعطيل
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v jsonb; v_cap text; v_susp uuid;
begin
  v := public.aani_admin_actor();
  v_cap := v->>'capability';
  if v_cap is distinct from 'admin' then
    raise exception 'ASSERT: admin capability expected, got %', v_cap;
  end if;
  if public.aani_admin_has_permission('financial.balance.read') then
    raise exception 'ASSERT: admin must NOT have financial.balance.read';
  end if;
  if not public.aani_admin_has_permission('admin.users.suspend') then
    raise exception 'ASSERT: admin must have admin.users.suspend';
  end if;
  -- تعطيل المستخدم العادي
  v_susp := (public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000004', 'مخالفة', null))->>'suspension_id';
  if v_susp is null then
    raise exception 'ASSERT: suspension id missing';
  end if;
  -- حماية الحسابات الأساسية: لا تعطيل للمالي
  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000001', 'x', null);
    raise exception 'ASSERT: admin suspended a protected account (should fail)';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 4) المستخدم العادي (none): يفشل في كل شيء
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
declare v jsonb;
begin
  v := public.aani_admin_actor();
  if (v->>'capability') is distinct from 'none' then
    raise exception 'ASSERT: normal user must be none';
  end if;
  if public.aani_admin_has_permission('admin.users.manage') then
    raise exception 'ASSERT: normal user must not have admin perms';
  end if;
  begin
    perform public.aani_admin_read_audit(10);
    raise exception 'ASSERT: normal user read audit (should fail)';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 5) fail-closed: لا jwt claim → none
set role authenticated;
select set_config('request.jwt.claim.sub', '', false);
do $$
declare v jsonb;
begin
  v := public.aani_admin_actor();
  if (v->>'capability') is distinct from 'none' then
    raise exception 'ASSERT: no claim must be none';
  end if;
  if (v->>'authenticated') <> 'false' then
    raise exception 'ASSERT: no claim must be unauthenticated';
  end if;
end
$$;
reset role;

-- 5a) شروط مسبقة للتعديل: الصلاحية ممنوحة والمشغّلات موجودة، فالمنع من الحارس.
do $$
declare missing text;
begin
  if not has_table_privilege('authenticated', 'public.posts', 'update')
    or not has_table_privilege('authenticated', 'public.messages', 'update')
    or not has_table_privilege('authenticated', 'public.comments', 'update')
    or not has_table_privilege('authenticated', 'public.posts', 'delete')
    or not has_table_privilege('authenticated', 'public.messages', 'delete')
    or not has_table_privilege('authenticated', 'public.comments', 'delete') then
    raise exception 'ASSERT: harness must grant UPDATE and DELETE so the guard is what blocks';
  end if;

  -- كل مشغّل في مصفوفة الحماية يجب أن يكون موجوداً فعلاً.
  select string_agg(expected.name, ', ')
    into missing
  from (values
    ('aani_block_suspended_posts_insert'),
    ('aani_block_suspended_posts_update'),
    ('aani_block_suspended_posts_delete'),
    ('aani_block_suspended_comments_insert'),
    ('aani_block_suspended_comments_update'),
    ('aani_block_suspended_comments_delete'),
    ('aani_block_suspended_messages_insert'),
    ('aani_block_suspended_messages_update'),
    ('aani_block_suspended_messages_delete'),
    ('aani_block_suspended_stories_insert'),
    ('aani_block_suspended_stories_update'),
    ('aani_block_suspended_stories_delete'),
    ('aani_block_suspended_story_views_insert'),
    ('aani_block_suspended_story_views_update'),
    ('aani_block_suspended_story_views_delete'),
    ('aani_block_suspended_story_likes_insert'),
    ('aani_block_suspended_story_likes_delete'),
    ('aani_block_suspended_story_mentions_insert'),
    ('aani_block_suspended_story_mentions_delete'),
    ('aani_block_suspended_likes_insert'),
    ('aani_block_suspended_likes_delete'),
    ('aani_block_suspended_comment_likes_insert'),
    ('aani_block_suspended_comment_likes_delete'),
    ('aani_block_suspended_comment_dislikes_insert'),
    ('aani_block_suspended_comment_dislikes_delete'),
    ('aani_block_suspended_reposts_insert'),
    ('aani_block_suspended_reposts_delete'),
    ('aani_block_suspended_post_shares_insert'),
    ('aani_block_suspended_post_shares_delete'),
    ('aani_block_suspended_follows_insert'),
    ('aani_block_suspended_follows_update'),
    ('aani_block_suspended_follows_delete'),
    ('aani_block_suspended_follow_requests_insert'),
    ('aani_block_suspended_follow_requests_update'),
    ('aani_block_suspended_follow_requests_delete'),
    ('aani_block_suspended_bookmarks_insert'),
    ('aani_block_suspended_bookmarks_delete'),
    ('aani_block_suspended_profile_highlights_insert'),
    ('aani_block_suspended_profile_highlights_update'),
    ('aani_block_suspended_profile_highlights_delete'),
    ('aani_block_suspended_profile_highlight_collections_insert'),
    ('aani_block_suspended_profile_highlight_collections_update'),
    ('aani_block_suspended_profile_highlight_collections_delete'),
    ('aani_block_suspended_profile_highlight_likes_insert'),
    ('aani_block_suspended_profile_highlight_likes_delete')
  ) as expected(name)
  where not exists (
    select 1 from pg_trigger
    where tgname = expected.name and not tgisinternal
  );
  if missing is not null then
    raise exception 'ASSERT: suspension guards missing: %', missing;
  end if;
end
$$;

-- صفوف أُنشئت قبل التعطيل ليُثبت الاختبار أنها لا تُعدّل أثناءه.
insert into public.posts (id, user_id, content) values
  ('e0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000004', 'منشور قبل التعطيل')
on conflict (id) do nothing;
insert into public.comments (id, user_id, content) values
  ('e0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000004', 'تعليق قبل التعطيل')
on conflict (id) do nothing;

-- مسارا RPC (security definer) لاختبار التجاوز: الحارس يعمل داخل الدالة أيضاً،
-- لأن auth.uid() يقرأ هوية المستدعي لا هوية مالك الدالة.
create or replace function public.aani_test_insert_post_via_rpc(p_content text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.posts (user_id, content) values (auth.uid(), p_content) returning id into v_id;
  return v_id;
end;
$$;
grant execute on function public.aani_test_insert_post_via_rpc(text) to authenticated;

create or replace function public.aani_test_update_post_via_rpc(p_id uuid, p_content text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.posts set content = p_content where id = p_id;
  return found;
end;
$$;
grant execute on function public.aani_test_update_post_via_rpc(uuid, text) to authenticated;

-- مسارا RPC للنشاط الاجتماعي (security definer) لاختبار تجاوز التعطيل.
create or replace function public.aani_test_like_via_rpc()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.likes (user_id) values (auth.uid()) returning id into v_id;
  return v_id;
end;
$$;
grant execute on function public.aani_test_like_via_rpc() to authenticated;

-- RPC يحذف إعجاباً موجوداً (لصاحب محدد) لاختبار تجاوز التعطيل عبر الحذف.
create or replace function public.aani_test_unlike_via_rpc(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer := 0;
begin
  delete from public.likes where user_id = p_user_id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
grant execute on function public.aani_test_unlike_via_rpc(uuid) to authenticated;

-- يقابل aani_reorder_profile_content('highlights', ids): تعريف security definer
-- يعدّل display_order في مجموعات المبرزات (نفس مسار الإنتاج) لاختبار التعطيل.
create or replace function public.aani_test_reorder_highlights_via_rpc(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer := 0;
begin
  update public.profile_highlight_collections as collection
  set display_order = requested.ordinality::integer - 1
  from unnest(p_ids) with ordinality as requested(id, ordinality)
  where collection.id = requested.id
    and collection.user_id = auth.uid();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
grant execute on function public.aani_test_reorder_highlights_via_rpc(uuid[]) to authenticated;

-- 5b) فرض التعطيل خادمياً: الحساب المعطّل ممنوع من العمليات الحساسة (posts/messages/comments)
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
begin
  -- إنشاء منشور → مرفوض
  begin
    insert into public.posts (user_id, content) values ('a0000000-0000-0000-0000-000000000004', 'x');
    raise exception 'ASSERT: suspended user created a post (should fail)';
  exception
    when insufficient_privilege then null;
  end;
  -- إرسال رسالة → مرفوض
  begin
    insert into public.messages (sender_id, recipient_id, content)
    values ('a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005', 'x');
    raise exception 'ASSERT: suspended user sent a message (should fail)';
  exception
    when insufficient_privilege then null;
  end;
  -- إنشاء تعليق → مرفوض
  begin
    insert into public.comments (user_id, content) values ('a0000000-0000-0000-0000-000000000004', 'x');
    raise exception 'ASSERT: suspended user created a comment (should fail)';
  exception
    when insufficient_privilege then null;
  end;
  -- تعديل منشور موجود → مرفوض (42501)
  begin
    update public.posts set content = 'تعديل من قبل المعطّل'
      where id = 'e0000000-0000-0000-0000-000000000001';
    raise exception 'ASSERT: suspended user updated a post (should fail)';
  exception
    when insufficient_privilege then null;
  end;
  -- تعديل رسالة موجودة → مرفوض
  begin
    update public.messages set content = 'تعديل من قبل المعطّل'
      where id = 'b0000000-0000-0000-0000-000000000001';
    raise exception 'ASSERT: suspended user updated a message (should fail)';
  exception
    when insufficient_privilege then null;
  end;
  -- تعديل تعليق موجود → مرفوض
  begin
    update public.comments set content = 'تعديل من قبل المعطّل'
      where id = 'e0000000-0000-0000-0000-000000000002';
    raise exception 'ASSERT: suspended user updated a comment (should fail)';
  exception
    when insufficient_privilege then null;
  end;
  -- تجاوز عبر RPC: إدراج منشور من داخل دالة security definer → مرفوض
  begin
    perform public.aani_test_insert_post_via_rpc('x');
    raise exception 'ASSERT: suspended user inserted a post via RPC (should fail)';
  exception
    when insufficient_privilege then null;
  end;
  -- تجاوز عبر RPC: تعديل منشور من داخل دالة security definer → مرفوض
  begin
    perform public.aani_test_update_post_via_rpc('e0000000-0000-0000-0000-000000000001', 'x');
    raise exception 'ASSERT: suspended user updated a post via RPC (should fail)';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 5b2) التحقق كـ superuser: محاولات التعديل من الحساب المعطّل لم تغيّر أي قيمة،
-- ولم يُنشئ مسار RPC أي صف.
do $$
begin
  if (select content from public.posts where id = 'e0000000-0000-0000-0000-000000000001')
       is distinct from 'منشور قبل التعطيل' then
    raise exception 'ASSERT: suspended update changed the post';
  end if;
  if (select content from public.messages where id = 'b0000000-0000-0000-0000-000000000001')
       is distinct from 'رسالة تجريبية 1' then
    raise exception 'ASSERT: suspended update changed the message';
  end if;
  if (select content from public.comments where id = 'e0000000-0000-0000-0000-000000000002')
       is distinct from 'تعليق قبل التعطيل' then
    raise exception 'ASSERT: suspended update changed the comment';
  end if;
  if exists (
    select 1 from public.posts
    where user_id = 'a0000000-0000-0000-0000-000000000004'
      and content in ('x', 'تعديل من قبل المعطّل')
  ) then
    raise exception 'ASSERT: a blocked suspended write reached the post table';
  end if;
end
$$;

-- 5d) مستخدم غير معطّل لا يُمنع: المشغّل يخصّ المعطّل وحده.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
begin
  update public.messages set content = 'تعديل من مستخدم غير معطّل'
    where id = 'b0000000-0000-0000-0000-000000000002';
  if (select content from public.messages where id = 'b0000000-0000-0000-0000-000000000002')
       is distinct from 'تعديل من مستخدم غير معطّل' then
    raise exception 'ASSERT: non-suspended update was not persisted';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 5e) النشاط الاجتماعي: الحساب المعطّل مرفوض في كل الجداول المحمية.
-- صف مسبق واحد لكل جدول (كـ superuser) ليُختبر الحذف أيضاً، ومجموعتا مبرزات:
-- واحدة للمستخدم المعطّل (لاختبار إعادة الترتيب) وواحدة لغيره.
do $$
declare guard_table text;
begin
  foreach guard_table in array array[
    'stories','story_views','story_likes','story_mentions','likes',
    'comment_likes','comment_dislikes','reposts','post_shares',
    'follows','follow_requests','bookmarks','profile_highlights',
    'profile_highlight_likes'
  ] loop
    execute format('insert into public.%I (user_id) values (%L::uuid)',
      guard_table, 'a0000000-0000-0000-0000-000000000005');
  end loop;
  insert into public.profile_highlight_collections (id, user_id, display_order) values
    ('f0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000004', 0),
    ('f0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000005', 1)
  on conflict (id) do nothing;
end
$$;

-- لقطة أعداد الصفوف قبل محاولات الحساب المعطّل، لمقارنتها بعدها.
drop table if exists public.aani_test_snapshot;
create table public.aani_test_snapshot (table_name text primary key, row_count bigint not null);
do $$
declare guard_table text;
begin
  foreach guard_table in array array[
    'posts','comments','messages','stories','story_views','story_likes','story_mentions',
    'likes','comment_likes','comment_dislikes','reposts','post_shares','follows',
    'follow_requests','bookmarks','profile_highlights','profile_highlight_collections',
    'profile_highlight_likes'
  ] loop
    execute format(
      'insert into public.aani_test_snapshot (table_name, row_count) select %L, count(*) from public.%I',
      guard_table, guard_table
    );
  end loop;
end
$$;

set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
declare guard_table text; delete_predicate text;
begin
  -- إنشاء أي نشاط اجتماعي → مرفوض
  foreach guard_table in array array[
    'stories','story_views','story_likes','story_mentions','likes',
    'comment_likes','comment_dislikes','reposts','post_shares',
    'follows','follow_requests','bookmarks','profile_highlights',
    'profile_highlight_likes','profile_highlight_collections'
  ] loop
    begin
      execute format('insert into public.%I (user_id) values (%L::uuid)',
        guard_table, 'a0000000-0000-0000-0000-000000000004');
      raise exception 'ASSERT: suspended insert reached %', guard_table;
    exception
      when insufficient_privilege then null;
    end;
  end loop;
  -- حذف أي نشاط أو محتوى → مرفوض (كل الجداول المحمية تحجب DELETE).
  -- كل صف مستهدف موجود فعلاً: مشغّل BEFORE DELETE لا يُطلق إلا على صف يُحذف،
  -- وposts/comments/messages لها أعمدة ملكية مختلفة (user_id/sender_id) فتُستهدف بمعرّفها.
  foreach guard_table in array array[
    'posts','comments','messages','stories','story_views','story_likes','story_mentions',
    'likes','comment_likes','comment_dislikes','reposts','post_shares','follows',
    'follow_requests','bookmarks','profile_highlights','profile_highlight_collections',
    'profile_highlight_likes'
  ] loop
    delete_predicate := case guard_table
      when 'posts' then format('id = %L::uuid', 'e0000000-0000-0000-0000-000000000001')
      when 'comments' then format('id = %L::uuid', 'e0000000-0000-0000-0000-000000000002')
      when 'messages' then format('id = %L::uuid', 'b0000000-0000-0000-0000-000000000001')
      else format('user_id = %L::uuid', 'a0000000-0000-0000-0000-000000000005')
    end;
    begin
      execute format('delete from public.%I where %s', guard_table, delete_predicate);
      raise exception 'ASSERT: suspended delete reached %', guard_table;
    exception
      when insufficient_privilege then null;
    end;
  end loop;
  -- تعديل قصة/مشاهدة/متابعة/طلب/مبرز → مرفوض
  foreach guard_table in array array[
    'stories','story_views','follows','follow_requests','profile_highlights'
  ] loop
    begin
      execute format('update public.%I set created_at = created_at where user_id = %L::uuid',
        guard_table, 'a0000000-0000-0000-0000-000000000005');
      raise exception 'ASSERT: suspended update reached %', guard_table;
    exception
      when insufficient_privilege then null;
    end;
  end loop;
  -- RPC إعادة ترتيب مجموعات المبرزات (security definer) → مرفوض
  begin
    perform public.aani_test_reorder_highlights_via_rpc(
      array['f0000000-0000-0000-0000-000000000001']::uuid[]
    );
    raise exception 'ASSERT: suspended user reordered highlights via RPC';
  exception
    when insufficient_privilege then null;
  end;
  -- تجاوز عبر RPC (security definer): الإدراج والحذف مرفوضان.
  begin
    perform public.aani_test_like_via_rpc();
    raise exception 'ASSERT: suspended user created a like via RPC';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_test_unlike_via_rpc('a0000000-0000-0000-0000-000000000005');
    raise exception 'ASSERT: suspended user deleted a like via RPC';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 5e2) التحقق كـ superuser: أعداد الصفوف كما كانت، ولا صف محذوف.
do $$
declare snapshot_row record; actual bigint;
begin
  for snapshot_row in select table_name, row_count from public.aani_test_snapshot loop
    execute format('select count(*) from public.%I', snapshot_row.table_name) into actual;
    if actual <> snapshot_row.row_count then
      raise exception 'ASSERT: % changed by a blocked suspended write (before=%, after=%)',
        snapshot_row.table_name, snapshot_row.row_count, actual;
    end if;
  end loop;
  if not exists (select 1 from public.stories where user_id = 'a0000000-0000-0000-0000-000000000005')
     or not exists (select 1 from public.post_shares where user_id = 'a0000000-0000-0000-0000-000000000005')
     or not exists (select 1 from public.profile_highlight_collections where id = 'f0000000-0000-0000-0000-000000000002') then
    raise exception 'ASSERT: a blocked suspended delete removed a row';
  end if;
end
$$;

-- 5f) مستخدم غير معطّل: النشاط الاجتماعي مسموح (الحارس يخصّ المعطّل وحده).
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
begin
  insert into public.likes (user_id) values ('a0000000-0000-0000-0000-000000000003');
  if not exists (select 1 from public.likes where user_id = 'a0000000-0000-0000-0000-000000000003') then
    raise exception 'ASSERT: non-suspended like was not persisted';
  end if;
  insert into public.bookmarks (user_id) values ('a0000000-0000-0000-0000-000000000003');
  delete from public.likes where user_id = 'a0000000-0000-0000-0000-000000000003';
  delete from public.bookmarks where user_id = 'a0000000-0000-0000-0000-000000000003';
  if exists (select 1 from public.likes where user_id = 'a0000000-0000-0000-0000-000000000003') then
    raise exception 'ASSERT: non-suspended unlike was not persisted';
  end if;
  -- حذف محتوى صف موجود (post_shares) مسموح لغير المعطّل
  delete from public.post_shares where user_id = 'a0000000-0000-0000-0000-000000000005';
  if exists (select 1 from public.post_shares where user_id = 'a0000000-0000-0000-0000-000000000005') then
    raise exception 'ASSERT: non-suspended content delete was not persisted';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 5g) مسار الخادم/المهام (service_role بلا jwt claim) لا يُحجب.
set role service_role;
select set_config('request.jwt.claim.sub', '', false);
do $$
begin
  insert into public.likes (user_id) values ('a0000000-0000-0000-0000-000000000004');
  if not exists (select 1 from public.likes where user_id = 'a0000000-0000-0000-0000-000000000004') then
    raise exception 'ASSERT: service_role write was blocked';
  end if;
  delete from public.likes where user_id = 'a0000000-0000-0000-0000-000000000004';
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 5c) بعد إعادة التفعيل (نهاية الاختبار 6) يُسمح بالعمليات الحساسة مرة أخرى.
-- (يُتحقق لاحقاً بعد reinstated؛ هنا نثبت أن التعطيل وحده هو سبب المنع.)

-- 6) الطعن: المستخدم المعطّل يقدّم طعناً، والإداري يقبله فيُعاد التفعيل
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
declare v_susp uuid; v_appeal uuid; v_state text; v_my jsonb;
begin
  -- يقرأ حالة تعطيله عبر RPC الآمن (لا وصول مباشر للجدول).
  v_my := public.aani_admin_my_suspension();
  if (v_my->>'suspended')::boolean is not true then
    raise exception 'ASSERT: expected suspended=true for the user';
  end if;
  v_susp := (v_my->'suspension'->>'id')::uuid;
  if v_susp is null then
    raise exception 'ASSERT: expected an active suspension id';
  end if;
  v_appeal := (public.aani_admin_submit_appeal(v_susp, 'أطلب إعادة النظر', 'ملاحظات'))->>'appeal_id';
  if v_appeal is null then
    raise exception 'ASSERT: appeal not created';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v_appeal uuid; v_state text;
begin
  -- يقرأ الطعون/التعطيلات عبر RPC آمن (لا وصول مباشر للجدول).
  select id into v_appeal from public.aani_admin_list_appeals(100)
    where user_id = 'a0000000-0000-0000-0000-000000000004' and status = 'new'
    order by created_at desc limit 1;
  if v_appeal is null then
    raise exception 'ASSERT: expected a pending appeal';
  end if;
  perform public.aani_admin_review_appeal(v_appeal, 'accepted', 'مقبول');
  select state into v_state from public.aani_admin_list_suspensions(100)
    where user_id = 'a0000000-0000-0000-0000-000000000004'
    order by start_at desc limit 1;
  if v_state is distinct from 'reinstated' then
    raise exception 'ASSERT: suspension must be reinstated after accepted appeal, got %', v_state;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 6b) بعد إعادة التفعيل: الحساب لم يعد معطّلاً → العمليات الحساسة مسموحة ويجب أن تُدرج الصفوف فعلياً.
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
begin
  -- منشور
  insert into public.posts (user_id, content) values ('a0000000-0000-0000-0000-000000000004', 'بعد إعادة التفعيل');
  if not exists (select 1 from public.posts where user_id = 'a0000000-0000-0000-0000-000000000004' and content = 'بعد إعادة التفعيل') then
    raise exception 'ASSERT: post not persisted after reinstatement';
  end if;
  -- رسالة
  insert into public.messages (sender_id, recipient_id, content)
    values ('a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005', 'msg-ok');
  if not exists (select 1 from public.messages where sender_id = 'a0000000-0000-0000-0000-000000000004' and content = 'msg-ok') then
    raise exception 'ASSERT: message not persisted after reinstatement';
  end if;
  -- تعليق
  insert into public.comments (user_id, content) values ('a0000000-0000-0000-0000-000000000004', 'cmt-ok');
  if not exists (select 1 from public.comments where user_id = 'a0000000-0000-0000-0000-000000000004' and content = 'cmt-ok') then
    raise exception 'ASSERT: comment not persisted after reinstatement';
  end if;
  -- تعديل منشور موجود → مسموح، والقيمة الجديدة محفوظة فعلاً
  update public.posts set content = 'منشور بعد إعادة التفعيل'
    where id = 'e0000000-0000-0000-0000-000000000001';
  if (select content from public.posts where id = 'e0000000-0000-0000-0000-000000000001')
       is distinct from 'منشور بعد إعادة التفعيل' then
    raise exception 'ASSERT: post update not persisted after reinstatement';
  end if;
  -- تعديل رسالة موجودة → مسموح، والقيمة الجديدة محفوظة فعلاً
  update public.messages set content = 'رسالة بعد إعادة التفعيل'
    where id = 'b0000000-0000-0000-0000-000000000001';
  if (select content from public.messages where id = 'b0000000-0000-0000-0000-000000000001')
       is distinct from 'رسالة بعد إعادة التفعيل' then
    raise exception 'ASSERT: message update not persisted after reinstatement';
  end if;
  -- تعديل تعليق موجود → مسموح، والقيمة الجديدة محفوظة فعلاً
  update public.comments set content = 'تعليق بعد إعادة التفعيل'
    where id = 'e0000000-0000-0000-0000-000000000002';
  if (select content from public.comments where id = 'e0000000-0000-0000-0000-000000000002')
       is distinct from 'تعليق بعد إعادة التفعيل' then
    raise exception 'ASSERT: comment update not persisted after reinstatement';
  end if;
  -- النشاط الاجتماعي يعود بعد إعادة التفعيل: قصة وإعجاب وإعادة نشر ومتابعة
  -- وطلب متابعة وحفظ — كلها تُحفظ فعلاً.
  insert into public.stories (user_id) values ('a0000000-0000-0000-0000-000000000004');
  if (select count(*) from public.stories where user_id = 'a0000000-0000-0000-0000-000000000004') <> 1 then
    raise exception 'ASSERT: story not persisted after reinstatement';
  end if;
  insert into public.likes (user_id) values ('a0000000-0000-0000-0000-000000000004');
  insert into public.reposts (user_id) values ('a0000000-0000-0000-0000-000000000004');
  insert into public.follows (user_id) values ('a0000000-0000-0000-0000-000000000004');
  insert into public.follow_requests (user_id) values ('a0000000-0000-0000-0000-000000000004');
  insert into public.bookmarks (user_id) values ('a0000000-0000-0000-0000-000000000004');
  if (select count(*) from public.likes where user_id = 'a0000000-0000-0000-0000-000000000004') <> 1
     or (select count(*) from public.reposts where user_id = 'a0000000-0000-0000-0000-000000000004') <> 1
     or (select count(*) from public.bookmarks where user_id = 'a0000000-0000-0000-0000-000000000004') <> 1
     or (select count(*) from public.follows where user_id = 'a0000000-0000-0000-0000-000000000004') <> 1
     or (select count(*) from public.follow_requests where user_id = 'a0000000-0000-0000-0000-000000000004') <> 1 then
    raise exception 'ASSERT: social activity not persisted after reinstatement';
  end if;
  -- تعديل القصة المنشورة → مسموح بعد إعادة التفعيل
  update public.stories set created_at = created_at
    where user_id = 'a0000000-0000-0000-0000-000000000004';
  -- إلغاء الإعجاب/الحفظ يعود مسموحاً أيضاً
  delete from public.likes where user_id = 'a0000000-0000-0000-0000-000000000004';
  delete from public.bookmarks where user_id = 'a0000000-0000-0000-0000-000000000004';
  if exists (select 1 from public.likes where user_id = 'a0000000-0000-0000-0000-000000000004')
     or exists (select 1 from public.bookmarks where user_id = 'a0000000-0000-0000-0000-000000000004') then
    raise exception 'ASSERT: social activity removal not persisted after reinstatement';
  end if;
  -- الحذف يعود مسموحاً بعد إعادة التفعيل: القصة والطلب والمتابعة وإعادة النشر
  delete from public.stories where user_id = 'a0000000-0000-0000-0000-000000000004';
  delete from public.follow_requests where user_id = 'a0000000-0000-0000-0000-000000000004';
  delete from public.follows where user_id = 'a0000000-0000-0000-0000-000000000004';
  delete from public.reposts where user_id = 'a0000000-0000-0000-0000-000000000004';
  if exists (select 1 from public.stories where user_id = 'a0000000-0000-0000-0000-000000000004')
     or exists (select 1 from public.follow_requests where user_id = 'a0000000-0000-0000-0000-000000000004')
     or exists (select 1 from public.follows where user_id = 'a0000000-0000-0000-0000-000000000004')
     or exists (select 1 from public.reposts where user_id = 'a0000000-0000-0000-0000-000000000004') then
    raise exception 'ASSERT: delete not persisted after reinstatement';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 7) التفويض معطّل: يعيد ok=false ولا يغيّر صلاحية (لا منح ذاتي/مالي)
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v jsonb;
begin
  -- التفويض معطّل كلياً؛ يجب أن يعيد ok=false لا نجاحاً.
  v := public.aani_admin_grant_permission('a0000000-0000-0000-0000-000000000002', 'admin.audit.read', 'x', null);
  if (v->>'ok')::boolean then
    raise exception 'ASSERT: self-grant returned ok=true (delegation must be disabled)';
  end if;
  -- محاولة تفويض صلاحية مالية → ok=false أيضاً.
  v := public.aani_admin_grant_permission('a0000000-0000-0000-0000-000000000003', 'financial.balance.read', 'x', null);
  if (v->>'ok')::boolean then
    raise exception 'ASSERT: financial delegation returned ok=true (must be disabled)';
  end if;
  -- السحب معطّل أيضاً.
  v := public.aani_admin_revoke_permission('a0000000-0000-0000-0000-000000000003', 'admin.audit.read', 'x');
  if (v->>'ok')::boolean then
    raise exception 'ASSERT: revoke returned ok=true (delegation must be disabled)';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 8) مراجعة الرسائل معطّلة: لا منحة تُنشأ مهما كان المرجع (حتى نصي أو غير موجود)
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v jsonb;
begin
  -- مرجع نصي اعتباطي (CASE-1) → معطّل، لا منحة.
  v := public.aani_admin_message_review_open(
    'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
    'b0000000-0000-0000-0000-000000000001', 'CASE-1', 'سبب', 24);
  if (v->>'ok')::boolean then
    raise exception 'ASSERT: message review open returned ok=true (feature must be disabled)';
  end if;
  -- رسالة مرجعية غير موجودة → معطّل أيضاً.
  v := public.aani_admin_message_review_open(
    'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
    'c0000000-0000-0000-0000-000000000009', 'CASE-X', 'سبب', 24);
  if (v->>'ok')::boolean then
    raise exception 'ASSERT: message review open with nonexistent ref returned ok=true';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- التحقق كـ superuser: لا منحة أُنشئت، ومحاولة الرفض سُجّلت (دون نص الرسائل).
do $$
declare v_grants int; v_denied int;
begin
  select count(*) into v_grants from public.aani_admin_message_review_grants;
  if v_grants <> 0 then
    raise exception 'ASSERT: a grant was created despite disabled feature (count=%)', v_grants;
  end if;
  select count(*) into v_denied from public.aani_admin_message_review_log
    where admin_id = 'a0000000-0000-0000-0000-000000000002' and access_result = 'denied';
  if v_denied < 1 then
    raise exception 'ASSERT: denied open attempt must be logged';
  end if;
end
$$;

-- 8b) الجلب معطّل: لا محتوى، ونتيجة رفض منظمة، والسجل يبقى محفوظاً.
-- (نزرع منحة مباشرة كـ superuser لاختبار الجلب/الإغلاق دون إنشاء عبر RPC.)
-- مالكها حساب آخر (المالي) حتى يبقى اختبار «غير المالك» في 8c ممكناً دون
-- افتراض وجود مسؤول ثانٍ: التوزيع المعتمد فيه مسؤول مجتمعي واحد فقط.
insert into public.aani_admin_message_review_grants
  (id, admin_id, conversation_id, user_a, user_b, message_ref, legal_ref, reason, expires_at)
values
  ('d0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001',
   null, 'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
   'b0000000-0000-0000-0000-000000000001', 'CASE-1', 'سبب', now() + interval '24 hours');

set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v_msg jsonb;
begin
  v_msg := public.aani_admin_message_review_fetch('d0000000-0000-0000-0000-000000000001');
  if (v_msg->>'ok')::boolean then
    raise exception 'ASSERT: fetch returned content (feature must be disabled)';
  end if;
  if v_msg->'message' is not null then
    raise exception 'ASSERT: fetch returned a message body';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- التحقق كـ superuser: سجل الرفض محفوظ (لا تراجع).
do $$
declare v_denied int;
begin
  select count(*) into v_denied from public.aani_admin_message_review_log
    where grant_id = 'd0000000-0000-0000-0000-000000000001' and access_result = 'denied';
  if v_denied < 1 then
    raise exception 'ASSERT: denied fetch log must persist';
  end if;
end
$$;

-- 8c) الإداري لا يستطيع إغلاق منحة لا يملكها → نتيجة رفض منظمة تحفظ السجل.
-- (ملكية المنحة تُفحص، لا نطاق المالك: مالكها هنا حساب آخر.)
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v jsonb;
begin
  v := public.aani_admin_message_review_close('d0000000-0000-0000-0000-000000000001');
  if (v->>'ok')::boolean then
    raise exception 'ASSERT: another admin closed a grant they do not own';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- التحقق كـ superuser: المنحة لم تُغلق، وسجل الرفض محفوظ.
do $$
declare v_denied int; v_revoked timestamptz;
begin
  select revoked_at into v_revoked from public.aani_admin_message_review_grants
    where id = 'd0000000-0000-0000-0000-000000000001';
  if v_revoked is not null then
    raise exception 'ASSERT: grant was revoked by a non-owner';
  end if;
  select count(*) into v_denied from public.aani_admin_message_review_log
    where grant_id = 'd0000000-0000-0000-0000-000000000001' and access_result = 'denied';
  if v_denied < 1 then
    raise exception 'ASSERT: denied close attempt must persist';
  end if;
end
$$;

-- 8e) لا يُسجَّل نص الرسالة في أي سجل مراجعة أو تدقيق.
do $$
begin
  if exists (
    select 1 from public.aani_admin_message_review_log
    where legal_ref like '%رسالة تجريبية%' or message_ref like '%رسالة تجريبية%'
  ) then
    raise exception 'ASSERT: message text leaked into review log';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log
    where reason like '%رسالة تجريبية%' or ref_id like '%رسالة تجريبية%'
  ) then
    raise exception 'ASSERT: message text leaked into audit log';
  end if;
end
$$;

-- 8d) المالي/العادي لا ينفّذ أي عملية مراجعة رسائل
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
do $$
begin
  begin
    perform public.aani_admin_message_review_open(
      'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
      'b0000000-0000-0000-0000-000000000001', 'CASE-1', 'سبب', 24);
    raise exception 'ASSERT: financial opened message review (should fail)';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 9) سجل التدقيق: العميل لا يستطيع الإدراج/التعديل، والإداري يقرأ
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v_count int;
begin
  -- محاولة إدراج مباشر من العميل → مرفوضة (لا grant)
  begin
    insert into public.aani_admin_audit_log (actor_user_id, action, target_type, result)
    values ('a0000000-0000-0000-0000-000000000002', 'hack', 'user', 'ok');
    raise exception 'ASSERT: client inserted audit (should be denied)';
  exception
    when insufficient_privilege then null;
  end;
  -- قراءة التدقيق تعمل للإداري
  select count(*) into v_count from public.aani_admin_read_audit(100);
  if v_count is null then
    raise exception 'ASSERT: audit read returned null';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 10) الحساب المالي لا يقرأ التدقيق المجتمعي
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
do $$
begin
  begin
    perform public.aani_admin_read_audit(10);
    raise exception 'ASSERT: financial read community audit (should fail)';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 9b) سجل التدقيق: العميل لا يستطيع التعديل أو الحذف
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
begin
  begin
    update public.aani_admin_audit_log set reason = 'tamper';
    raise exception 'ASSERT: client updated audit (should be denied)';
  exception
    when insufficient_privilege then null;
  end;
  begin
    delete from public.aani_admin_audit_log;
    raise exception 'ASSERT: client deleted audit (should be denied)';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 9c) الترويج/التوصية: رفض المدة الدائمة (NULL/0/سالب)
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
begin
  begin
    perform public.aani_admin_recommend_post('b0000000-0000-0000-0000-000000000001', 'x', 50, null);
    raise exception 'ASSERT: permanent recommendation (null duration) allowed';
  exception
    when others then
      if sqlerrm like '%ASSERT%' then raise; end if;
      null;
  end;
  begin
    perform public.aani_admin_recommend_post('b0000000-0000-0000-0000-000000000001', 'x', 50, 0);
    raise exception 'ASSERT: zero duration recommendation allowed';
  exception
    when others then
      if sqlerrm like '%ASSERT%' then raise; end if;
      null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 12) توحيد RBAC القديم مع الجديد: الدوال الأربع القديمة تطابق المصفوفة
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
do $$
begin
  if public.aani_current_account_role() is distinct from 'founder' then
    raise exception 'ASSERT: financial old role must be founder';
  end if;
  if public.aani_is_admin() then
    raise exception 'ASSERT: financial must not be admin (old)';
  end if;
  if not public.aani_has_permission('core.founder.financial.write') then
    raise exception 'ASSERT: financial must keep financial perm (old)';
  end if;
  if public.aani_has_permission('core.admin.users.manage') then
    raise exception 'ASSERT: financial must NOT have community admin perm (old)';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
begin
  if public.aani_current_account_role() is distinct from 'admin' then
    raise exception 'ASSERT: admin old role must be admin';
  end if;
  if not public.aani_is_admin() then
    raise exception 'ASSERT: admin must be admin (old)';
  end if;
  if public.aani_has_permission('core.founder.financial.read') then
    raise exception 'ASSERT: admin must NOT have financial perm (old)';
  end if;
  if not public.aani_has_permission('core.admin.users.manage') then
    raise exception 'ASSERT: admin must have community admin perm (old)';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

set role authenticated;
select set_config('request.jwt.claim.sub', :'off', false);
do $$
begin
  -- الحساب الرسمي يعود دوراً رسمياً في التوافق القديم (لا admin).
  if public.aani_current_account_role() is distinct from 'official' then
    raise exception 'ASSERT: official old role must be official';
  end if;
  if not public.aani_is_official() then
    raise exception 'ASSERT: official account must be official (old)';
  end if;
  if public.aani_is_admin() then
    raise exception 'ASSERT: official account must not be admin (old)';
  end if;
  if not public.aani_has_permission('core.official.posts.create') then
    raise exception 'ASSERT: official account must keep official publish perm (old)';
  end if;
  if public.aani_has_permission('core.admin.users.manage') then
    raise exception 'ASSERT: official account must NOT have community admin perm (old)';
  end if;
  if public.aani_has_permission('core.founder.financial.read') then
    raise exception 'ASSERT: official account must NOT have financial perm (old)';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- الحساب العادي (usr) → none: لا صلاحيات إدارية/مالية/رسمية قديمة
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
begin
  if public.aani_current_account_role() is distinct from 'user' then
    raise exception 'ASSERT: normal user old role must be user';
  end if;
  if public.aani_is_admin() then
    raise exception 'ASSERT: normal user must not be admin (old)';
  end if;
  if public.aani_is_official() then
    raise exception 'ASSERT: normal user must not be official (old)';
  end if;
  if public.aani_has_permission('core.admin.users.manage') then
    raise exception 'ASSERT: normal user must not have admin perm (old)';
  end if;
  if public.aani_has_permission('core.official.posts.create')
     or public.aani_has_permission('core.official.announcements.create')
     or public.aani_has_permission('core.official.notifications.send') then
    raise exception 'ASSERT: normal user must not have official perm (old)';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 13) مصفوفة الصلاحيات بعد التصحيح: financial / admin / official / none
-- (المصدر الخادمي واحد: aani_admin_accounts؛ والقرار خادمي بالكامل.)

-- 13a) المالي: مالية فقط — لا مجتمع، ولا نشر رسمي، ولا دخول لوحة الإدارة.
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
do $$
declare v jsonb;
begin
  v := public.aani_admin_actor();
  if (v->>'capability') is distinct from 'financial' then
    raise exception 'ASSERT: financial capability expected, got %', v->>'capability';
  end if;
  if not public.aani_admin_is_financial() then
    raise exception 'ASSERT: financial must be financial';
  end if;
  if public.aani_admin_is_admin() or public.aani_admin_is_official() then
    raise exception 'ASSERT: financial must be neither admin nor official';
  end if;
  if public.aani_is_admin() or public.aani_is_official() then
    raise exception 'ASSERT: financial must be neither admin nor official (old)';
  end if;
  if public.aani_admin_has_permission('admin.users.manage')
     or public.aani_admin_has_permission('admin.users.suspend')
     or public.aani_admin_has_permission('admin.content.moderate')
     or public.aani_admin_has_permission('admin.messages.review')
     or public.aani_admin_has_permission('admin.roles.delegate')
     or public.aani_admin_has_permission('admin.audit.read') then
    raise exception 'ASSERT: financial must NOT hold any community permission';
  end if;
  if public.aani_has_permission('core.official.posts.create')
     or public.aani_has_permission('core.official.announcements.create')
     or public.aani_has_permission('core.official.notifications.send') then
    raise exception 'ASSERT: financial must NOT hold official publish permissions';
  end if;
  if public.aani_has_permission('core.admin.users.manage')
     or public.aani_has_permission('core.admin.content.moderate') then
    raise exception 'ASSERT: financial must NOT hold community permissions (old)';
  end if;
  -- لا يدخل لوحة الإدارة: عملياتها تُرفض بـ42501.
  begin
    perform public.aani_admin_read_audit(10);
    raise exception 'ASSERT: financial read the admin audit log';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_list_suspensions(10);
    raise exception 'ASSERT: financial listed suspensions';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000004', 'x', null);
    raise exception 'ASSERT: financial suspended a user';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 13b) الإداري الشخصي: مجتمع فقط — لا مالية، ولا نشر رسمي.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v jsonb;
begin
  v := public.aani_admin_actor();
  if (v->>'capability') is distinct from 'admin' then
    raise exception 'ASSERT: admin capability expected, got %', v->>'capability';
  end if;
  if not public.aani_admin_is_admin() then
    raise exception 'ASSERT: admin must be admin';
  end if;
  if public.aani_admin_is_financial() or public.aani_admin_is_official() then
    raise exception 'ASSERT: admin must be neither financial nor official';
  end if;
  if public.aani_is_official() then
    raise exception 'ASSERT: admin must not be official (old)';
  end if;
  if not public.aani_admin_has_permission('admin.users.manage')
     or not public.aani_admin_has_permission('admin.users.suspend')
     or not public.aani_admin_has_permission('admin.content.moderate')
     or not public.aani_admin_has_permission('admin.messages.review')
     or not public.aani_admin_has_permission('admin.audit.read') then
    raise exception 'ASSERT: admin must hold the community permissions';
  end if;
  if not public.aani_has_permission('core.admin.users.manage')
     or not public.aani_has_permission('core.admin.audit.read') then
    raise exception 'ASSERT: admin must hold the community permissions (old)';
  end if;
  if public.aani_admin_has_permission('financial.balance.read')
     or public.aani_admin_has_permission('financial.transfers.write') then
    raise exception 'ASSERT: admin must NOT hold financial permissions';
  end if;
  if public.aani_has_permission('core.founder.financial.read')
     or public.aani_has_permission('core.founder.financial.write') then
    raise exception 'ASSERT: admin must NOT hold founder financial permissions';
  end if;
  -- نطاق النشر الرسمي مستقل: الإداري لا يملكه.
  if public.aani_has_permission('core.official.posts.create')
     or public.aani_has_permission('core.official.announcements.create')
     or public.aani_has_permission('core.official.notifications.send') then
    raise exception 'ASSERT: admin must NOT hold official publish permissions';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 13c) الرسمي: نشر رسمي فقط — لا إدارة مجتمعية، لا تعطيل، لا حذف محتوى،
-- لا مراجعة رسائل، لا مالية، ولا دخول لوحة الإدارة.
set role authenticated;
select set_config('request.jwt.claim.sub', :'off', false);
do $$
declare v jsonb;
begin
  v := public.aani_admin_actor();
  if (v->>'capability') is distinct from 'official' then
    raise exception 'ASSERT: official capability expected, got %', v->>'capability';
  end if;
  if not public.aani_admin_is_official() then
    raise exception 'ASSERT: official must be official (new)';
  end if;
  if not public.aani_is_official() then
    raise exception 'ASSERT: official must be official (old)';
  end if;
  if public.aani_admin_is_admin() or public.aani_is_admin() or public.aani_admin_is_financial() then
    raise exception 'ASSERT: official must be neither admin nor financial';
  end if;
  -- ينشر رسمياً فقط: الصلاحيات الرسمية الثلاث.
  if not public.aani_has_permission('core.official.posts.create')
     or not public.aani_has_permission('core.official.announcements.create')
     or not public.aani_has_permission('core.official.notifications.send') then
    raise exception 'ASSERT: official must hold the three official publish permissions';
  end if;
  -- لا تفويض للنطاق الرسمي: قائمة صلاحيات الـactor (صفوف التفويض) تبقى فارغة،
  -- والصلاحيات الافتراضية تُقرأ عبر aani_admin_has_permission وحدها.
  -- (13c3 يزرع صفوف تفويض ويُثبت أنها تُتجاهل.)
  if jsonb_array_length(coalesce(v->'permissions', '[]'::jsonb)) <> 0 then
    raise exception 'ASSERT: official actor must not resolve delegated permissions, got %', v->'permissions';
  end if;
  -- لا صلاحية إدارية مجتمعية (جديدة أو قديمة) ولا مالية.
  if public.aani_admin_has_permission('admin.users.manage')
     or public.aani_admin_has_permission('admin.users.suspend')
     or public.aani_admin_has_permission('admin.users.delete')
     or public.aani_admin_has_permission('admin.content.moderate')
     or public.aani_admin_has_permission('admin.reports.review')
     or public.aani_admin_has_permission('admin.messages.review')
     or public.aani_admin_has_permission('admin.roles.delegate')
     or public.aani_admin_has_permission('admin.audit.read')
     or public.aani_admin_has_permission('financial.balance.read') then
    raise exception 'ASSERT: official must NOT hold any admin or financial permission';
  end if;
  if public.aani_has_permission('core.admin.users.manage')
     or public.aani_has_permission('core.admin.reports.manage')
     or public.aani_has_permission('core.admin.content.moderate')
     or public.aani_has_permission('core.admin.audit.read')
     or public.aani_has_permission('core.accounts.read')
     or public.aani_has_permission('core.founder.financial.read')
     or public.aani_has_permission('core.founder.financial.write') then
    raise exception 'ASSERT: official must NOT hold community or financial permissions (old)';
  end if;
  -- كل عملية إدارية → 42501 (لا دخول للوحة).
  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000004', 'x', null);
    raise exception 'ASSERT: official suspended a user';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_list_suspensions(10);
    raise exception 'ASSERT: official listed suspensions';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_read_audit(10);
    raise exception 'ASSERT: official read the audit log';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_recommend_post('b0000000-0000-0000-0000-000000000001', 'x', 50, 24);
    raise exception 'ASSERT: official recommended a post';
  exception
    when insufficient_privilege then null;
  end;
  begin
    perform public.aani_admin_message_review_open(
      'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
      'b0000000-0000-0000-0000-000000000001', 'CASE-O', 'سبب', 24);
    raise exception 'ASSERT: official opened message review';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 13c2) لا خزينة للحساب الرسمي: لا صلاحية مالية ولا عملية مالية ناجحة.
set role authenticated;
select set_config('request.jwt.claim.sub', :'off', false);
do $$
begin
  if public.aani_admin_is_financial() or public.aani_admin_is_admin() then
    raise exception 'ASSERT: official must not reach the treasury scope';
  end if;
  if public.aani_admin_has_permission('financial.records.read')
     or public.aani_admin_has_permission('financial.withdrawals.manage')
     or public.aani_admin_has_permission('financial.payments.read') then
    raise exception 'ASSERT: official must NOT hold any treasury permission';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 13c3) صفوف تفويض مزروعة خادمياً للحساب الرسمي لا توسّع نطاقه:
-- لا صلاحية إدارية مجتمعية ولا مالية، ولا تظهر في قائمة صلاحيات الـactor.
insert into public.aani_admin_permissions (user_id, permission, granted_by, reason)
values
  ('a0000000-0000-0000-0000-000000000003', 'admin.users.manage', 'a0000000-0000-0000-0000-000000000002', 'اختبار'),
  ('a0000000-0000-0000-0000-000000000003', 'financial.balance.read', 'a0000000-0000-0000-0000-000000000002', 'اختبار')
on conflict (user_id, permission) do nothing;

set role authenticated;
select set_config('request.jwt.claim.sub', :'off', false);
do $$
begin
  if jsonb_array_length(coalesce(public.aani_admin_actor()->'permissions', '[]'::jsonb)) <> 0 then
    raise exception 'ASSERT: a delegation row extended the official actor permissions';
  end if;
  if public.aani_admin_has_permission('admin.users.manage')
     or public.aani_admin_has_permission('financial.balance.read') then
    raise exception 'ASSERT: a delegation row granted the official an admin/financial permission';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

delete from public.aani_admin_permissions
where user_id = 'a0000000-0000-0000-0000-000000000003';

-- 13d) الحساب العادي: none — لا شيء.
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
declare v jsonb;
begin
  v := public.aani_admin_actor();
  if (v->>'capability') is distinct from 'none' then
    raise exception 'ASSERT: normal user must be none, got %', v->>'capability';
  end if;
  if public.aani_admin_is_admin()
     or public.aani_admin_is_financial()
     or public.aani_admin_is_official()
     or public.aani_is_admin()
     or public.aani_is_official() then
    raise exception 'ASSERT: normal user must hold no scope';
  end if;
  if public.aani_has_permission('core.official.posts.create')
     or public.aani_has_permission('core.admin.users.manage')
     or public.aani_has_permission('core.founder.financial.read') then
    raise exception 'ASSERT: normal user must hold no permission';
  end if;
  if public.aani_admin_has_permission('admin.users.manage')
     or public.aani_admin_has_permission('financial.balance.read') then
    raise exception 'ASSERT: normal user must hold no permission (new)';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 13e) الحسابات الثلاثة محمية: الإداري لا يعطّل الحساب الرسمي،
-- ولا يُسجَّل أي إجراء من الحساب الرسمي بعد محاولاته المرفوضة.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
begin
  begin
    perform public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000003', 'x', null);
    raise exception 'ASSERT: admin suspended the official account';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
begin
  if exists (select 1 from public.aani_admin_suspensions where admin_id = 'a0000000-0000-0000-0000-000000000003')
     or exists (select 1 from public.aani_admin_audit_log where actor_user_id = 'a0000000-0000-0000-0000-000000000003')
     or exists (select 1 from public.aani_admin_post_recommendations where admin_id = 'a0000000-0000-0000-0000-000000000003') then
    raise exception 'ASSERT: a blocked official action reached the database';
  end if;
end
$$;

-- 13f) منحة مراجعة الرسائل: admin_id إلزامي (لا منحة بلا مُصدِر)، وحذف حساب
-- المسؤول لا يخلق NULL في NOT NULL، وسجل المراجعة يبقى كاملاً بعده.
do $$
declare v_grant uuid; v_log uuid;
begin
  insert into auth.users (id, email)
  values ('a0000000-0000-0000-0000-000000000009', 'temp.reviewer@example.com')
  on conflict (id) do nothing;

  -- admin_id إلزامي: الإدراج بلا مُصدِر مرفوض.
  begin
    insert into public.aani_admin_message_review_grants
      (conversation_id, user_a, user_b, message_ref, legal_ref, reason, expires_at)
    values
      (null, 'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
       'b0000000-0000-0000-0000-000000000001', 'CASE-T', 'سبب', now() + interval '1 hour');
    raise exception 'ASSERT: a review grant without an issuer was accepted';
  exception
    when not_null_violation then null;
  end;

  insert into public.aani_admin_message_review_grants
    (admin_id, conversation_id, user_a, user_b, message_ref, legal_ref, reason, expires_at)
  values
    ('a0000000-0000-0000-0000-000000000009', null,
     'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
     'b0000000-0000-0000-0000-000000000001', 'CASE-T', 'سبب', now() + interval '1 hour')
  returning id into v_grant;

  insert into public.aani_admin_message_review_log
    (grant_id, admin_id, legal_ref, access_result)
  values (v_grant, 'a0000000-0000-0000-0000-000000000009', 'CASE-T', 'denied')
  returning id into v_log;

  -- حذف حساب المسؤول: لا فشل قيد (لا NOT NULL + SET NULL متناقضان).
  delete from auth.users where id = 'a0000000-0000-0000-0000-000000000009';

  if exists (select 1 from public.aani_admin_message_review_grants where id = v_grant) then
    raise exception 'ASSERT: a grant of a deleted admin must be removed (cascade)';
  end if;
  if not exists (
    select 1 from public.aani_admin_message_review_log
    where id = v_log
      and admin_id = 'a0000000-0000-0000-0000-000000000009'
      and grant_id is null
  ) then
    raise exception 'ASSERT: the review log must survive the deleted admin (actor kept, grant null)';
  end if;
end
$$;

-- 14) مرجع الرسالة النصي (message_ref): لا تحويل UUID غير آمن، ولا 22P02،
-- والرفض يُسجَّل دائماً (سجل المراجعة + التدقيق) ولا يتراجع بإرجاع العملية.
-- الميزة تبقى معطّلة: لا فتح محتوى ولا منحة مراجعة فعلية.

-- 14a) صيغة UUID صحيحة: رفض منظم، والمرجع يُحفظ كما هو، والتدقيق يربط
-- معرّف الرسالة نفسه.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v jsonb;
begin
  v := public.aani_admin_message_review_open(
    'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
    'b0000000-0000-0000-0000-000000000002', 'CASE-U1', 'سبب', 24);
  if (v->>'ok')::boolean then
    raise exception 'ASSERT: a uuid message_ref opened message review (feature must be disabled)';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
begin
  if not exists (
    select 1 from public.aani_admin_message_review_log
    where message_ref = 'b0000000-0000-0000-0000-000000000002'
      and legal_ref = 'CASE-U1' and access_result = 'denied'
  ) then
    raise exception 'ASSERT: a uuid message_ref denial must be logged';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'message_review_open_blocked'
      and target_id = 'b0000000-0000-0000-0000-000000000002'
      and ref_id = 'CASE-U1' and result = 'error'
  ) then
    raise exception 'ASSERT: a uuid message_ref must be audited with its id';
  end if;
end
$$;

-- 14b) نص عادي غير صالح لـUUID: لا 22P02، رفض منظم، والرفض يُسجَّل ويبقى،
-- والتدقيق يسجّل target_id = NULL (لا تحويل قسري).
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v jsonb;
begin
  begin
    v := public.aani_admin_message_review_open(
      'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
      'REF-2027-ABC', 'CASE-U2', 'سبب', 24);
  exception
    when invalid_text_representation then
      raise exception 'ASSERT: free-text message_ref raised 22P02 instead of a structured refusal';
  end;
  if (v->>'ok')::boolean then
    raise exception 'ASSERT: a free-text message_ref opened message review';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
begin
  -- الصيغة النصية محفوظة حرفياً في سجل المراجعة (لا تحويل، لا بتر).
  if not exists (
    select 1 from public.aani_admin_message_review_log
    where message_ref = 'REF-2027-ABC'
      and legal_ref = 'CASE-U2' and access_result = 'denied'
  ) then
    raise exception 'ASSERT: a free-text message_ref denial must be logged verbatim';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'message_review_open_blocked'
      and target_id is null and ref_id = 'CASE-U2' and result = 'error'
  ) then
    raise exception 'ASSERT: a free-text message_ref must be audited with target_id null';
  end if;
end
$$;

-- 14c) مرجع فارغ وNULL: لا خطأ، رفض منظم، وسجل دائم.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v jsonb;
begin
  v := public.aani_admin_message_review_open(
    'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
    '', 'CASE-U3', 'سبب', 24);
  if (v->>'ok')::boolean then
    raise exception 'ASSERT: an empty message_ref opened message review';
  end if;
  v := public.aani_admin_message_review_open(
    'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
    null, 'CASE-U4', 'سبب', 24);
  if (v->>'ok')::boolean then
    raise exception 'ASSERT: a null message_ref opened message review';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
begin
  if not exists (
    select 1 from public.aani_admin_message_review_log
    where message_ref = '' and legal_ref = 'CASE-U3' and access_result = 'denied'
  ) then
    raise exception 'ASSERT: an empty message_ref denial must be logged';
  end if;
  if not exists (
    select 1 from public.aani_admin_message_review_log
    where message_ref is null and legal_ref = 'CASE-U4' and access_result = 'denied'
  ) then
    raise exception 'ASSERT: a null message_ref denial must be logged';
  end if;
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'message_review_open_blocked' and target_id is null
      and ref_id in ('CASE-U3', 'CASE-U4') and result = 'error'
  ) then
    raise exception 'ASSERT: empty/null message_ref attempts must be audited';
  end if;
end
$$;

-- 14d) لا تسريب نص الرسائل: لا نص الرسالة في سجل المراجعة ولا في التدقيق،
-- ولا يُنشأ أي محتوى حتى مع مرجع صالح.
do $$
begin
  if exists (
    select 1 from public.aani_admin_message_review_log
    where legal_ref like '%رسالة تجريبية%' or message_ref like '%رسالة تجريبية%'
  ) then
    raise exception 'ASSERT: message text leaked into the review log';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log
    where reason like '%رسالة تجريبية%' or ref_id like '%رسالة تجريبية%'
  ) then
    raise exception 'ASSERT: message text leaked into the audit log';
  end if;
end
$$;

-- 14e) لا منحة مراجعة فعلية: كل المحاولات لا تُدرج صفاً في جدول المنح.
do $$
declare v_created int;
begin
  select count(*) into v_created from public.aani_admin_message_review_grants
    where legal_ref in ('CASE-U1', 'CASE-U2', 'CASE-U3', 'CASE-U4');
  if v_created <> 0 then
    raise exception 'ASSERT: a disabled message review created % grant(s)', v_created;
  end if;
end
$$;

-- 14f/14g) ثبات سجل الرفض والتدقيق بعد إعادة الدور: كل المحاولات السابقة
-- (بما فيها النص الحر) بقيت مسجّلة ولم تتراجع مع الرفض.
do $$
declare v_logged int; v_audited int;
begin
  select count(*) into v_logged from public.aani_admin_message_review_log
    where legal_ref in ('CASE-U1', 'CASE-U2', 'CASE-U3', 'CASE-U4')
      and access_result = 'denied';
  if v_logged <> 4 then
    raise exception 'ASSERT: expected 4 durable denials, found %', v_logged;
  end if;
  select count(*) into v_audited from public.aani_admin_audit_log
    where action = 'message_review_open_blocked'
      and ref_id in ('CASE-U1', 'CASE-U2', 'CASE-U3', 'CASE-U4')
      and result = 'error';
  if v_audited <> 4 then
    raise exception 'ASSERT: expected 4 durable audit rows, found %', v_audited;
  end if;
end
$$;

-- 14h) فحص جميع دوال الإدارة: لا تحويل ::uuid مباشر على message_ref،
-- والتحويل الوحيد داخل _aani_admin_try_uuid بعد تحقق صريح، وهو غير قابل
-- للتنفيذ من anon/authenticated.
do $$
declare v_bad text;
begin
  select string_agg(p.proname, ', ') into v_bad
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname ~ '^_?aani_admin_'
    and p.proname <> '_aani_admin_try_uuid'
    and p.prosrc ~* 'message_ref[[:space:]]*::[[:space:]]*uuid';
  if v_bad is not null then
    raise exception 'ASSERT: unsafe message_ref::uuid casts remain in: %', v_bad;
  end if;

  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = '_aani_admin_try_uuid'
  ) then
    raise exception 'ASSERT: the safe uuid helper is missing';
  end if;
  if has_function_privilege('anon', 'public._aani_admin_try_uuid(text)', 'execute')
     or has_function_privilege('authenticated', 'public._aani_admin_try_uuid(text)', 'execute') then
    raise exception 'ASSERT: the safe uuid helper must not be executable by clients';
  end if;

  -- السلوك: صالح → uuid، غير صالح/فارغ/NULL → NULL (بلا أي استثناء).
  if public._aani_admin_try_uuid('REF-2027-ABC') is not null
     or public._aani_admin_try_uuid('b0000000-0000-0000-0000-00000000000') is not null
     or public._aani_admin_try_uuid('zzzzzzzz-0000-0000-0000-000000000000') is not null then
    raise exception 'ASSERT: invalid uuid text must resolve to null';
  end if;
  if public._aani_admin_try_uuid('') is not null
     or public._aani_admin_try_uuid(null) is not null
     or public._aani_admin_try_uuid('   ') is not null then
    raise exception 'ASSERT: empty uuid text must resolve to null';
  end if;
  if public._aani_admin_try_uuid('B0000000-0000-0000-0000-000000000002')
       is distinct from 'b0000000-0000-0000-0000-000000000002'::uuid then
    raise exception 'ASSERT: a valid uuid text must resolve to its uuid';
  end if;
end
$$;

-- 14i) مصفوفة #146 كما هي: النطاقات الأربعة بلا تغيير (مالي/إداري/رسمي/عادي).
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
do $$
begin
  if not public.aani_admin_has_permission('financial.balance.read')
     or public.aani_admin_has_permission('admin.users.manage')
     or public.aani_admin_is_admin() or public.aani_admin_is_official() then
    raise exception 'ASSERT: financial scope changed';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
begin
  if not public.aani_admin_has_permission('admin.users.manage')
     or public.aani_admin_has_permission('financial.balance.read')
     or public.aani_admin_is_official() then
    raise exception 'ASSERT: admin scope changed';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

set role authenticated;
select set_config('request.jwt.claim.sub', :'off', false);
do $$
begin
  if not public.aani_admin_has_permission('core.official.posts.create')
     or public.aani_admin_has_permission('admin.users.manage')
     or public.aani_admin_has_permission('financial.balance.read')
     or public.aani_admin_is_admin() then
    raise exception 'ASSERT: official scope changed';
  end if;
  begin
    perform public.aani_admin_list_suspensions(10);
    raise exception 'ASSERT: official reached the community admin panel';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
begin
  if public.aani_admin_has_permission('admin.users.manage')
     or public.aani_admin_has_permission('core.official.posts.create')
     or public.aani_admin_has_permission('financial.balance.read') then
    raise exception 'ASSERT: normal user scope changed';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 14j) المسار الثاني (الإغلاق) بمرجع نصي غير UUID: منحة اختبارية يملكها
-- المسؤول المنفِّذ نفسه، فيغلقها بنجاح منظم — لا 22P02، وتُحدَّث revoked_at،
-- ويُسجَّل التدقيق message_review_close بـtarget_id = NULL، دون نص الرسائل.
-- المنحة بيانات اختبار تُزرع كـsuperuser (الميزة تبقى معطّلة للعميل).
insert into public.aani_admin_message_review_grants
  (id, admin_id, conversation_id, user_a, user_b, message_ref, legal_ref, reason, expires_at)
values
  ('d0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000002',
   null, 'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
   'REF-CLOSE-2027', 'CASE-C1', 'سبب', now() + interval '24 hours')
on conflict (id) do nothing;

set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v jsonb;
begin
  begin
    v := public.aani_admin_message_review_close('d0000000-0000-0000-0000-000000000002');
  exception
    when invalid_text_representation then
      raise exception 'ASSERT: close cast a free-text message_ref to uuid (22P02)';
  end;
  if v is null or (v->>'ok')::boolean is not true then
    raise exception 'ASSERT: the owner must close its grant with a structured success, got %', v;
  end if;
  if (v->>'grant_id') is distinct from 'd0000000-0000-0000-0000-000000000002' then
    raise exception 'ASSERT: close returned the wrong grant id: %', v->>'grant_id';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
begin
  -- المنحة مغلقة (revoked_at) ومرجعها النصي محفوظ حرفياً.
  if not exists (
    select 1 from public.aani_admin_message_review_grants
    where id = 'd0000000-0000-0000-0000-000000000002'
      and revoked_at is not null
  ) then
    raise exception 'ASSERT: close must set revoked_at on the grant';
  end if;
  if (select message_ref from public.aani_admin_message_review_grants
      where id = 'd0000000-0000-0000-0000-000000000002') is distinct from 'REF-CLOSE-2027' then
    raise exception 'ASSERT: close must keep the text message_ref verbatim';
  end if;

  -- التدقيق: message_review_close بـtarget_id = NULL (لا تحويل قسري).
  if not exists (
    select 1 from public.aani_admin_audit_log
    where action = 'message_review_close' and target_id is null
      and ref_id = 'CASE-C1' and ref_type = 'legal_ref'
      and result = 'ok'
  ) then
    raise exception 'ASSERT: message_review_close must be audited with target_id null';
  end if;

  -- لا تسريب محتوى الرسالة في تدقيق الإغلاق ولا في سجل المراجعة.
  if exists (
    select 1 from public.aani_admin_audit_log
    where (reason like '%رسالة تجريبية%' or ref_id like '%رسالة تجريبية%')
  ) then
    raise exception 'ASSERT: message text leaked into the audit log on close';
  end if;
  if exists (
    select 1 from public.aani_admin_message_review_log
    where message_ref like '%رسالة تجريبية%' or legal_ref like '%رسالة تجريبية%'
  ) then
    raise exception 'ASSERT: message text leaked into the review log on close';
  end if;
end
$$;

-- 14k) الميزة ما زالت معطّلة بعد الإغلاق: لا فتح محتوى ولا إنشاء منحة عبر
-- RPC، والمنح الموجودة هي بيانات الاختبار المزروعة فقط.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
do $$
declare v jsonb;
begin
  v := public.aani_admin_message_review_open(
    'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
    'REF-CLOSE-2027', 'CASE-C2', 'سبب', 24);
  if (v->>'ok')::boolean then
    raise exception 'ASSERT: message review open is no longer disabled after close';
  end if;
  if not (v ? 'error') then
    raise exception 'ASSERT: the disabled response must carry a structured error';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
declare v_grants int;
begin
  select count(*) into v_grants from public.aani_admin_message_review_grants;
  if v_grants <> 2 then
    raise exception 'ASSERT: only the two test grants must exist, found %', v_grants;
  end if;
  if exists (
    select 1 from public.aani_admin_message_review_grants
    where legal_ref in ('CASE-C2', 'CASE-U1', 'CASE-U2', 'CASE-U3', 'CASE-U4')
  ) then
    raise exception 'ASSERT: the open RPC created a review grant while disabled';
  end if;
end
$$;

-- 11) إعادة تطبيق الترحيل idempotent (لا خطأ)
-- (يُشغَّل من CI بإعادة تطبيق الملف؛ هنا نتحقق فقط من بقاء الجداول سليمة.)
do $$
begin
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'aani_admin_audit_log') then
    raise exception 'ASSERT: audit table missing';
  end if;
end
$$;

\echo 'ADMIN PANEL TESTS PASSED'