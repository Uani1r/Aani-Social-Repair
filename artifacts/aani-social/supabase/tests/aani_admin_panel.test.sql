-- اختبار لوحة الإدارة: RBAC الدقيق، الفصل المالي/الإداري، التعطيل/الطعون،
-- التفويض المضبوط، مراجعة الرسائل، وسجل التدقيق غير القابل للتلاعب.
--
-- يُشغَّل على بيئة harness/aani_admin_panel_schema.sql بعد تطبيق الترحيل
-- 20271201000000 + 20271201000001. لا يلمس أي مشروع Supabase حقيقي.
--
-- يثبت:
--   * المالي يملك وظائفه المالية فقط ويفشل في كل وظائف المجتمع.
--   * الإداري يملك وظائف المجتمع ويفشل في المالية.
--   * الحساب العادي (none) يفشل في كل شيء.
--   * التزوير (لا jwt claim) → fail-closed.
--   * التعطيل يمنع ويتيح الطعن، وقبول الطعن يعيد التفعيل.
--   * حماية الحسابات الأساسية من التعطيل/الحذف.
--   * لا تفويض للمالية ولا لغير الإداريين ولا منح الذات.
--   * مراجعة الرسائل تتطلب مرجعاً قانونياً.
--   * العميل لا يستطيع إدراج/تعديل سجل التدقيق.

\set ON_ERROR_STOP on

-- متغيّرات الحسابات
\set fin 'a0000000-0000-0000-0000-000000000001'
\set adm1 'a0000000-0000-0000-0000-000000000002'
\set adm2 'a0000000-0000-0000-0000-000000000003'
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
select set_config('request.jwt.claim.sub', :'adm2', false);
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
select set_config('request.jwt.claim.sub', :'adm2', false);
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
insert into public.aani_admin_message_review_grants
  (id, admin_id, conversation_id, user_a, user_b, message_ref, legal_ref, reason, expires_at)
values
  ('d0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002',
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

-- 8c) مسؤول آخر لا يستطيع إغلاق منحة لا يملكها → نتيجة رفض منظمة تحفظ السجل.
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm2', false);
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
select set_config('request.jwt.claim.sub', :'adm2', false);
do $$
begin
  if public.aani_current_account_role() is distinct from 'admin' then
    raise exception 'ASSERT: second admin old role must be admin';
  end if;
  if public.aani_has_permission('core.founder.financial.read') then
    raise exception 'ASSERT: second admin must NOT have financial perm (old)';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- الحساب الرسمي السابق (usr) → مستخدم عادي: لا صلاحيات إدارية/مالية قديمة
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
    raise exception 'ASSERT: no official role anymore (old)';
  end if;
  if public.aani_has_permission('core.admin.users.manage') then
    raise exception 'ASSERT: normal user must not have admin perm (old)';
  end if;
  if public.aani_has_permission('core.official.posts.create') then
    raise exception 'ASSERT: normal user must not have official perm (old)';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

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