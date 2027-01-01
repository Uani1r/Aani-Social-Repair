-- =====================================================================
-- اختبار فعلي لإخفاء الحسابات (الترحيل 20280213000001)
-- =====================================================================
-- يُشغَّل على قاعدة PostgreSQL مؤقتة طُبِّقت عليها كل الترحيلات (وظيفة
-- migration-order-empty-db) ثم أُعيد تطبيق 20280213000001 عليها. لا Supabase
-- إنتاجي ولا بيانات حقيقية. كل البيانات اصطناعية وتُنشأ هنا.
--
-- يغطي:
--   1) الجدول: RLS، لا وصول مباشر لـanon/authenticated، السجل يبدأ فارغاً.
--   2) الصلاحيات: مستخدم عادي لا يخفي ولا يلغي، وذو admin.users.manage يفعل.
--   3) السلوك: hide/unhide/التكرار والتدقيق وبقاء البيانات.
--   4) RLS لكل دور: صاحب الحساب المخفي وغيره والزائر anon.
--   5) الرسائل: منع الاتجاهين مع بقاء القديم.
--   6) الوسائط: بوابة القراءة النهائية وحدودها.
--   7) المسارات التي تتجاوز RLS: الملف العام والاقتراحات والقريبون والأعداد
--      والتفاعلات.
--   8) الإشعارات: لا إشعار جديد لفاعل مخفي، والسجل التاريخي لا يُعرض لغير فاعله.
-- =====================================================================

\set ON_ERROR_STOP on
set client_min_messages = warning;
-- توافق مخطط قاعدة الاختبار المؤقتة مع الأعمدة التي تقرؤها
-- aani_enqueue_push_outbox في سلسلة الترحيلات.
-- الترحيل التاريخي ينشئ user_a/user_b، بينما دالة الإشعارات
-- تقرأ user_id/other_user_id/is_muted.
-- هذه الأعمدة للاختبار المؤقت فقط، ولا تعدّل أي مخطط إنتاجي.
alter table public.message_conversation_settings
  add column if not exists user_id uuid,
  add column if not exists other_user_id uuid,
  add column if not exists is_muted boolean not null default false;

-- منح قراءة anon لجداول المحتوى العامة كما في قاعدة Supabase الفعلية،
-- حتى تختبر سياسات anon بدل رفض الصلاحية.
-- هذا منح لقاعدة الاختبار المؤقتة فقط، ولا يعدّل أي ترحيل إنتاجي.
grant select on public.posts, public.stories, public.comments to anon;
-- منح تنفيذ بوابة الوسائط لـanon في قاعدة الاختبار فقط، لتُختبر حالة
-- «بلا جلسة» في سلوك البوابة بدل رفض الصلاحية.
grant execute on function public.aani_can_read_media_object_visible(text) to anon;

-- ---------------------------------------------------------------------
-- 0) الجدول يبدأ فارغاً، والصلاحيات وحدود الوصول
-- ---------------------------------------------------------------------
do $$
begin
  if (select count(*) from public.aani_hidden_accounts) <> 0 then
    raise exception 'ASSERT: the hidden accounts registry must start empty';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.aani_hidden_accounts'::regclass) then
    raise exception 'ASSERT: RLS must be enabled on aani_hidden_accounts';
  end if;
  if has_table_privilege('authenticated', 'public.aani_hidden_accounts', 'SELECT')
     or has_table_privilege('authenticated', 'public.aani_hidden_accounts', 'INSERT')
     or has_table_privilege('authenticated', 'public.aani_hidden_accounts', 'UPDATE')
     or has_table_privilege('authenticated', 'public.aani_hidden_accounts', 'DELETE') then
    raise exception 'ASSERT: authenticated must not read or write aani_hidden_accounts directly';
  end if;
  if has_table_privilege('anon', 'public.aani_hidden_accounts', 'SELECT')
     or has_table_privilege('anon', 'public.aani_hidden_accounts', 'INSERT') then
    raise exception 'ASSERT: anon must not read or write aani_hidden_accounts directly';
  end if;

  -- المساعد الداخلي ليس واجهة RPC عامة.
  if to_regprocedure('public.aani_account_hidden_by_admin(uuid)') is not null then
    raise exception 'ASSERT: the hidden helper must not be exposed in public';
  end if;
  if to_regprocedure('aani_internal.aani_account_hidden_by_admin(uuid)') is null then
    raise exception 'ASSERT: aani_internal.aani_account_hidden_by_admin(uuid) is missing';
  end if;

  -- التصنيف الصحيح للتذبذب: الكاتبتان volatile والقرائيات stable.
  if (select provolatile from pg_proc where oid = 'public.aani_admin_hide_account(uuid)'::regprocedure) <> 'v' then
    raise exception 'ASSERT: aani_admin_hide_account must stay VOLATILE';
  end if;
  if (select provolatile from pg_proc where oid = 'public.aani_admin_unhide_account(uuid)'::regprocedure) <> 'v' then
    raise exception 'ASSERT: aani_admin_unhide_account must stay VOLATILE';
  end if;
  if (select provolatile from pg_proc where oid = 'public.aani_admin_search_hidden_accounts(text,integer)'::regprocedure) <> 's' then
    raise exception 'ASSERT: the hidden accounts search must be STABLE';
  end if;
  if (select provolatile from pg_proc where oid = 'aani_internal.aani_account_hidden_by_admin(uuid)'::regprocedure) <> 's' then
    raise exception 'ASSERT: the hidden helper must be STABLE';
  end if;
  if (select provolatile from pg_proc where oid = 'public.aani_can_read_media_object_visible(text)'::regprocedure) <> 's' then
    raise exception 'ASSERT: the media visibility gate must be STABLE';
  end if;
  if (select provolatile from pg_proc where oid = 'public.aani_conversation_partner_hidden(uuid)'::regprocedure) <> 's' then
    raise exception 'ASSERT: the conversation partner helper must be STABLE';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1) البيانات: صاحب مخفي، وحساب آخر، ومشاهد، وإداري
-- ---------------------------------------------------------------------
-- UUIDs ثابتة خاصة بهذا الاختبار:
--   H = 11111111-...  صاحب الحساب الذي سيُخفى
--   O = 22222222-...  حساب آخر (غير مخفي)
--   V = 33333333-...  المشاهد
--   A = 44444444-...  الإداري (admin.users.manage)
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'hid_owner@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'hid_other@example.test'),
  ('33333333-3333-4333-8333-333333333333', 'hid_viewer@example.test'),
  ('44444444-4444-4444-8444-444444444444', 'hid_admin@example.test')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name, is_private, is_deactivated, show_city)
values
  ('11111111-1111-4111-8111-111111111111', 'hid_owner', 'Hidden Owner', false, false, true),
  ('22222222-2222-4222-8222-222222222222', 'hid_other', 'Other Account', false, false, true),
  ('33333333-3333-4333-8333-333333333333', 'hid_viewer', 'Viewer Account', false, false, true),
  ('44444444-4444-4444-8444-444444444444', 'hid_admin', 'Admin Account', false, false, true)
on conflict (id) do update
  set username = excluded.username,
      is_private = excluded.is_private,
      is_deactivated = excluded.is_deactivated,
      show_city = excluded.show_city;

-- المدينة نفسها للثلاثة: مفتاح المدينة (city_key) عمود مُولَّد من city.
update public.profiles
set is_nearby_visible = true,
    city = 'Hidden Accounts Test City'
where id in (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333'
);

insert into public.aani_admin_accounts (user_id, capability)
values ('44444444-4444-4444-8444-444444444444', 'admin')
on conflict (user_id) do update set capability = 'admin';

-- المنشورات والقصص والتعليقات (منشورات نصية: لا تشترط وسائط في قيد النوع).
insert into public.posts (id, user_id, content, type, destination, visibility) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'منشور صاحب مخفي', 'text', 'feed', 'public'),
  ('aaaaaaaa-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222',
   'منشور حساب آخر', 'text', 'feed', 'public'),
  ('aaaaaaaa-0000-4000-8000-000000000003', '33333333-3333-4333-8333-333333333333',
   'منشور المشاهد', 'text', 'feed', 'public')
on conflict (id) do update set content = excluded.content;

insert into public.stories (id, user_id, media_url, media_type) values
  ('bbbbbbbb-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
   'https://example.test/story-hidden.jpg', 'image'),
  ('bbbbbbbb-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222',
   'https://example.test/story-other.jpg', 'image')
on conflict (id) do update set media_url = excluded.media_url;

insert into public.comments (id, post_id, user_id, content) values
  ('cccccccc-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000003',
   '11111111-1111-4111-8111-111111111111', 'تعليق صاحب مخفي'),
  ('cccccccc-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000002',
   '22222222-2222-4222-8222-222222222222', 'تعليق حساب آخر')
on conflict (id) do update set content = excluded.content;

-- متابعات: V يتابع O، وH يتابع V، وO يتابع V.
insert into public.follows (follower_id, following_id) values
  ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333'),
  ('22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'),
  ('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222')
on conflict do nothing;

-- الرسائل: محادثة قديمة بين H وV (تبقى)، وقناة O-V (تبقى).
insert into public.messages (sender_id, recipient_id, content) values
  ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333',
   'رسالة قديمة من المخفي'),
  ('22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333',
   'رسالة عادية');

-- مواقع قريبة: الثلاثة في النقطة نفسها تقريباً.
insert into public.user_nearby_locations (user_id, latitude, longitude) values
  ('11111111-1111-4111-8111-111111111111', 33.3152, 44.3661),
  ('22222222-2222-4222-8222-222222222222', 33.3153, 44.3662),
  ('33333333-3333-4333-8333-333333333333', 33.3154, 44.3663)
on conflict (user_id) do update
  set latitude = excluded.latitude, longitude = excluded.longitude;

-- إشعار تاريخي فاعله H (يُنشأ قبل الإخفاء: بعده يُسقط المشغّل الجديد أي إشعار
-- جديد فاعله حساب مخفي).
delete from public.notifications
where actor_id = '11111111-1111-4111-8111-111111111111'
  and user_id = '22222222-2222-4222-8222-222222222222';
insert into public.notifications (user_id, actor_id, type, content)
values ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111',
        'follow', 'بدأ بمتابعتك');

-- لقطات قبل الإخفاء: لا حذف بيانات.
select set_config('test.posts', (select count(*)::text from public.posts), false);
select set_config('test.stories', (select count(*)::text from public.stories), false);
select set_config('test.comments', (select count(*)::text from public.comments), false);
select set_config('test.messages', (select count(*)::text from public.messages), false);

-- ---------------------------------------------------------------------
-- 2) الصلاحيات: مستخدم عادي لا يخفي، والإداري يفعل
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
set role authenticated;

do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.aani_admin_search_hidden_accounts('hid', 20);
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: a normal user must not search hidden accounts';
  end if;

  v_rejected := false;
  begin
    perform public.aani_admin_hide_account('11111111-1111-4111-8111-111111111111');
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: a normal user must not hide an account';
  end if;

  v_rejected := false;
  begin
    perform public.aani_admin_unhide_account('11111111-1111-4111-8111-111111111111');
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: a normal user must not unhide an account';
  end if;
end $$;

reset role;

do $$
begin
  if (select count(*) from public.aani_hidden_accounts) <> 0 then
    raise exception 'ASSERT: a refused hide must not create a row';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 3) السلوك: hide ثم hide مرة أخرى ثم unhide، والتدقيق، ولا حذف بيانات
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', false);
set role authenticated;

do $$
declare
  v_result jsonb;
  v_search jsonb;
begin
  v_result := public.aani_admin_hide_account('11111111-1111-4111-8111-111111111111');
  if (v_result ->> 'ok') is distinct from 'true'
     or (v_result ->> 'hidden')::boolean is not true
     or (v_result ->> 'user_id') is distinct from '11111111-1111-4111-8111-111111111111' then
    raise exception 'ASSERT: hide must return ok=true, hidden=true and the user id (%)', v_result;
  end if;

  -- التكرار لا يفسد السجل.
  v_result := public.aani_admin_hide_account('11111111-1111-4111-8111-111111111111');
  if (v_result ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT: a repeated hide must still succeed (%)', v_result;
  end if;

  v_search := public.aani_admin_search_hidden_accounts('hid_owner', 20);
  if jsonb_array_length(v_search -> 'rows') <> 1 then
    raise exception 'ASSERT: the search must return exactly the matched account (%)', v_search;
  end if;
  if ((v_search -> 'rows') -> 0 ->> 'is_hidden')::boolean is not true then
    raise exception 'ASSERT: the search must report is_hidden=true (%)', v_search;
  end if;
  if jsonb_array_length(public.aani_admin_search_hidden_accounts('   ', 20) -> 'rows') <> 0 then
    raise exception 'ASSERT: an empty search must return no rows';
  end if;
end $$;

reset role;

do $$
begin
  if (select count(*) from public.aani_hidden_accounts
        where user_id = '11111111-1111-4111-8111-111111111111') <> 1 then
    raise exception 'ASSERT: exactly one hidden row must exist per account';
  end if;
  if (select state from public.aani_hidden_accounts
        where user_id = '11111111-1111-4111-8111-111111111111') <> 'hidden' then
    raise exception 'ASSERT: the row must be hidden after hide';
  end if;
  if (select count(*) from public.aani_admin_audit_log
        where action = 'hide_account'
          and target_id = '11111111-1111-4111-8111-111111111111') <> 2 then
    raise exception 'ASSERT: each hide call must be audited';
  end if;

  -- لا حذف بيانات.
  if (select count(*)::text from public.posts) <> current_setting('test.posts')
     or (select count(*)::text from public.stories) <> current_setting('test.stories')
     or (select count(*)::text from public.comments) <> current_setting('test.comments')
     or (select count(*)::text from public.messages) <> current_setting('test.messages') then
    raise exception 'ASSERT: hiding must not delete any content';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 4) RLS لكل دور: المشاهد لا يرى المخفي، وصاحبه يراه
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
set role authenticated;

do $$
declare
  v_owner_id uuid := '11111111-1111-4111-8111-111111111111';
  v_other_id uuid := '22222222-2222-4222-8222-222222222222';
  v_viewer_id uuid := '33333333-3333-4333-8333-333333333333';
begin
  if exists (select 1 from public.profiles where id = v_owner_id) then
    raise exception 'ASSERT: another user must not read the hidden profile';
  end if;
  if not exists (select 1 from public.profiles where id = v_other_id) then
    raise exception 'ASSERT: a non-hidden profile must stay readable';
  end if;
  if exists (select 1 from public.posts where user_id = v_owner_id) then
    raise exception 'ASSERT: another user must not read the hidden account posts';
  end if;
  if not exists (select 1 from public.posts where user_id = v_other_id) then
    raise exception 'ASSERT: non-hidden posts must stay readable';
  end if;
  if not exists (select 1 from public.posts where user_id = v_viewer_id) then
    raise exception 'ASSERT: the viewer must keep seeing their own posts';
  end if;
  if exists (select 1 from public.stories where user_id = v_owner_id) then
    raise exception 'ASSERT: another user must not read the hidden account stories';
  end if;
  if not exists (select 1 from public.stories where user_id = v_other_id) then
    raise exception 'ASSERT: non-hidden stories must stay readable';
  end if;
  if exists (select 1 from public.comments where user_id = v_owner_id) then
    raise exception 'ASSERT: another user must not read the hidden account comments';
  end if;
  if not exists (
    select 1 from public.comments
    where id = 'cccccccc-0000-4000-8000-000000000002' and user_id = v_other_id
  ) then
    raise exception 'ASSERT: non-hidden comments must stay readable';
  end if;
  -- صفوف نشاط الحساب المخفي (المتابعة) لا تظهر لغيره.
  if exists (
    select 1 from public.follows
    where follower_id = v_owner_id and following_id = v_viewer_id
  ) then
    raise exception 'ASSERT: the hidden account follow row must not be visible to others';
  end if;
end $$;

reset role;

-- صاحب الحساب المخفي يرى بياناته كما كان.
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
set role authenticated;

do $$
declare
  v_owner_id uuid := '11111111-1111-4111-8111-111111111111';
begin
  if not exists (select 1 from public.profiles where id = v_owner_id) then
    raise exception 'ASSERT: the owner must keep seeing their profile';
  end if;
  if not exists (select 1 from public.posts where user_id = v_owner_id) then
    raise exception 'ASSERT: the owner must keep seeing their posts';
  end if;
  if not exists (select 1 from public.stories where user_id = v_owner_id) then
    raise exception 'ASSERT: the owner must keep seeing their stories';
  end if;
  if not exists (select 1 from public.comments where user_id = v_owner_id) then
    raise exception 'ASSERT: the owner must keep seeing their comments';
  end if;
  if not exists (
    select 1 from public.follows
    where follower_id = v_owner_id and following_id = '33333333-3333-4333-8333-333333333333'
  ) then
    raise exception 'ASSERT: the owner must keep seeing their own follow rows';
  end if;
end $$;

reset role;

-- الزائر anon لا يتجاوز الحماية عبر السياسات القديمة.
select set_config('request.jwt.claim.sub', '', false);
set role anon;

do $$
begin
  if exists (select 1 from public.posts where user_id = '11111111-1111-4111-8111-111111111111') then
    raise exception 'ASSERT: anon must not read the hidden account posts';
  end if;
  if not exists (select 1 from public.posts where user_id = '22222222-2222-4222-8222-222222222222') then
    raise exception 'ASSERT: anon must keep reading public non-hidden posts';
  end if;
  if exists (select 1 from public.stories where user_id = '11111111-1111-4111-8111-111111111111') then
    raise exception 'ASSERT: anon must not read the hidden account stories';
  end if;
  if exists (select 1 from public.comments where user_id = '11111111-1111-4111-8111-111111111111') then
    raise exception 'ASSERT: anon must not read the hidden account comments';
  end if;
end $$;

reset role;

-- ---------------------------------------------------------------------
-- 5) الرسائل: منع الإرسال من المخفي وإليه، وبقاء المحادثات القديمة
-- ---------------------------------------------------------------------
do $$
declare
  v_blocked boolean;
begin
  v_blocked := false;
  begin
    insert into public.messages (sender_id, recipient_id, content)
    values ('11111111-1111-4111-8111-111111111111',
            '22222222-2222-4222-8222-222222222222', 'من حساب مخفي');
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'ASSERT: a hidden account must not start a new message';
  end if;

  v_blocked := false;
  begin
    insert into public.messages (sender_id, recipient_id, content)
    values ('22222222-2222-4222-8222-222222222222',
            '11111111-1111-4111-8111-111111111111', 'إلى حساب مخفي');
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'ASSERT: a hidden account must not receive a new message';
  end if;

  -- محادثة بين حسابين غير مخفيين تعمل كما هي.
  insert into public.messages (sender_id, recipient_id, content)
  values ('22222222-2222-4222-8222-222222222222',
          '33333333-3333-4333-8333-333333333333', 'رسالة جديدة عادية');

  if (select count(*) from public.messages) <> current_setting('test.messages')::integer + 1 then
    raise exception 'ASSERT: only the normal message may be added';
  end if;
  if not exists (
    select 1 from public.messages
    where sender_id = '11111111-1111-4111-8111-111111111111'
      and content = 'رسالة قديمة من المخفي'
  ) then
    raise exception 'ASSERT: old messages must stay';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
set role authenticated;

do $$
begin
  if public.aani_conversation_partner_hidden('11111111-1111-4111-8111-111111111111') is not true then
    raise exception 'ASSERT: the UI helper must report a hidden conversation partner';
  end if;
  if public.aani_conversation_partner_hidden('22222222-2222-4222-8222-222222222222') is not false then
    raise exception 'ASSERT: a non-hidden conversation partner must report false';
  end if;
  -- من لا محادثة معه لا يُكشف إخفاؤه.
  if public.aani_conversation_partner_hidden('44444444-4444-4444-8444-444444444444') is not false then
    raise exception 'ASSERT: the helper must not reveal hidden state without a conversation';
  end if;
end $$;

reset role;

-- ---------------------------------------------------------------------
-- 6) الوسائط: البوابة النهائية ترفض وسائط المخفي وتُبقي سلوك غيره
-- ---------------------------------------------------------------------
-- بعد الترحيل 20280213000002 لم تعُد البوابتان القديمتان (aani_can_read_media_object
-- وaani_can_read_media_object_gated) قابلتين للاستدعاء المباشر من authenticated:
-- القرار المرجعي يُحسب هنا بصفة مالك الدالة ثم تُقارن به نتيجة البوابة النهائية.
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
select set_config(
  'test.media_other_decision',
  public.aani_can_read_media_object_gated('22222222-2222-4222-8222-222222222222/aani/cover.jpg')::text,
  false
);
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
select set_config(
  'test.media_hidden_owner_decision',
  public.aani_can_read_media_object_gated('11111111-1111-4111-8111-111111111111/aani/cover.jpg')::text,
  false
);

select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
set role authenticated;

do $$
declare
  v_hidden_path text := '11111111-1111-4111-8111-111111111111/aani/cover.jpg';
  v_other_path text := '22222222-2222-4222-8222-222222222222/aani/cover.jpg';
begin
  -- وسائط الحساب المخفي مرفوضة لغير صاحبه.
  if public.aani_can_read_media_object_visible(v_hidden_path) then
    raise exception 'ASSERT: media of a hidden account must be refused to others';
  end if;
  -- وسائط غيره كما قرّرتها البوابة القائمة (بلا تغيير).
  if public.aani_can_read_media_object_visible(v_other_path)
     is distinct from current_setting('test.media_other_decision')::boolean then
    raise exception 'ASSERT: the visibility gate must not change non-hidden media decisions';
  end if;
  -- مسار لا يُنسب إلى صاحب معروف (وسائط معالجة بلا سجل مطابق): رفض آمن، فلا
  -- يصبح مسار وسائط آخر باباً خلفياً يتجاوز البوابة.
  if public.aani_can_read_media_object_visible(
       'processed/11111111-1111-4111-8111-111111111111/99999999-9999-4999-8999-999999999999.mp4'
     ) then
    raise exception 'ASSERT: an unresolvable media path must fail closed';
  end if;
end $$;

reset role;

select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
set role authenticated;

do $$
declare
  v_hidden_path text := '11111111-1111-4111-8111-111111111111/aani/cover.jpg';
begin
  -- صاحب الحساب المخفي يبقى على قرار البوابة القائم لوسائطه.
  if public.aani_can_read_media_object_visible(v_hidden_path)
     is distinct from current_setting('test.media_hidden_owner_decision')::boolean then
    raise exception 'ASSERT: the owner must keep the original media decision';
  end if;
end $$;

reset role;

-- بلا جلسة: هوية فارغة.
select set_config('request.jwt.claim.sub', '', false);
set role anon;

do $$
begin
  -- بلا جلسة: رفض آمن.
  if public.aani_can_read_media_object_visible('22222222-2222-4222-8222-222222222222/aani/cover.jpg') then
    raise exception 'ASSERT: the media gate must fail closed without a session';
  end if;
end $$;

reset role;

-- ---------------------------------------------------------------------
-- 7) المسارات التي تتجاوز RLS
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
set role authenticated;

do $$
declare
  v_hidden_id uuid := '11111111-1111-4111-8111-111111111111';
  v_other_id uuid := '22222222-2222-4222-8222-222222222222';
  v_hidden_post uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
begin
  -- الملف العام.
  if exists (select 1 from public.aani_public_profile(v_hidden_id)) then
    raise exception 'ASSERT: the public profile must not expose a hidden account';
  end if;
  if not exists (select 1 from public.aani_public_profile(v_other_id)) then
    raise exception 'ASSERT: a non-hidden public profile must stay readable';
  end if;

  -- الاقتراحات.
  if exists (select 1 from public.aani_get_user_suggestions(50, 0, 'seed') as s where s.id = v_hidden_id) then
    raise exception 'ASSERT: suggestions must not include the hidden account';
  end if;

  -- الأعداد: أعداد الحساب المخفي تظهر أصفاراً لغير صاحبه.
  if (public.aani_profile_follow_counts(v_hidden_id) ->> 'followers_count')::integer <> 0
     or (public.aani_profile_follow_counts(v_hidden_id) ->> 'following_count')::integer <> 0 then
    raise exception 'ASSERT: the hidden account follow counts must be zero for others';
  end if;

  -- التفاعلات: قاعدة القراءة المشتركة ترفض منشور الحساب المخفي.
  if public.aani_can_read_post_interactions(v_hidden_post, auth.uid()) then
    raise exception 'ASSERT: the interaction read rule must refuse a hidden account post';
  end if;
  if exists (select 1 from public.post_interaction_summaries(array[v_hidden_post])) then
    raise exception 'ASSERT: interaction summaries must be empty for a hidden account post';
  end if;

  -- الأشخاص القريبون.
  if exists (
    select 1 from public.aani_nearby_people_by_location(null, null, null, 200) as n
    where n.id = v_hidden_id
  ) then
    raise exception 'ASSERT: nearby people by location must exclude the hidden account';
  end if;
  if not exists (
    select 1 from public.aani_nearby_people_by_location(null, null, null, 200) as n
    where n.id = v_other_id
  ) then
    raise exception 'ASSERT: nearby people by location must keep non-hidden accounts';
  end if;
  if exists (
    select 1 from public.aani_nearby_people(200) as n
    where n.id = v_hidden_id
  ) then
    raise exception 'ASSERT: nearby people must exclude the hidden account';
  end if;
  if not exists (
    select 1 from public.aani_nearby_people(200) as n
    where n.id = v_other_id
  ) then
    raise exception 'ASSERT: nearby people must keep non-hidden accounts';
  end if;

  -- الإشعارات: سجل تاريخي فاعله مخفي لا يُعرض لغيره.
  if exists (
    select 1 from public.notifications
    where actor_id = v_hidden_id
      and user_id = v_other_id
  ) then
    raise exception 'ASSERT: historical notifications from a hidden actor must not be shown to others';
  end if;
end $$;

reset role;

select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
set role authenticated;

do $$
declare
  v_hidden_id uuid := '11111111-1111-4111-8111-111111111111';
  v_hidden_post uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
begin
  if not exists (select 1 from public.aani_public_profile(v_hidden_id)) then
    raise exception 'ASSERT: the owner must keep reading their own public profile';
  end if;
  if (public.aani_profile_follow_counts(v_hidden_id) ->> 'followers_count')::integer
     is distinct from (select count(*) from public.follows where following_id = v_hidden_id)::integer then
    raise exception 'ASSERT: the owner must keep seeing their real follow counts';
  end if;
  if not public.aani_can_read_post_interactions(v_hidden_post, auth.uid()) then
    raise exception 'ASSERT: the owner must keep reading interactions of their own post';
  end if;
end $$;

reset role;

-- إشعار جديد فاعله حساب مخفي لا يُنشأ أصلاً (ومعه حدث Push)، والسجل القديم يبقى.
do $$
declare
  v_before integer;
  v_after integer;
begin
  select count(*) into v_before from public.notifications
  where actor_id = '11111111-1111-4111-8111-111111111111';
  if v_before < 1 or not exists (
    select 1 from public.notifications
    where actor_id = '11111111-1111-4111-8111-111111111111'
      and user_id = '22222222-2222-4222-8222-222222222222'
      and content = 'بدأ بمتابعتك'
  ) then
    raise exception 'ASSERT: the historical notification must still exist (%)', v_before;
  end if;

  insert into public.notifications (user_id, actor_id, type, content)
  values ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111',
          'like', 'أعجب بمنشورك');
  select count(*) into v_after from public.notifications
  where actor_id = '11111111-1111-4111-8111-111111111111';
  if v_after <> v_before then
    raise exception 'ASSERT: a new notification whose actor is hidden must not be created (%)', v_after;
  end if;

  insert into public.notifications (user_id, actor_id, type, content)
  values ('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222',
          'like', 'أعجب بمنشورك');
  if not exists (
    select 1 from public.notifications
    where actor_id = '22222222-2222-4222-8222-222222222222'
      and user_id = '33333333-3333-4333-8333-333333333333'
  ) then
    raise exception 'ASSERT: a notification from a non-hidden actor must still be created';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 8) إلغاء الإخفاء يعيد الحالة والظهور، والتكرار لا يفسد السجل
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', false);
set role authenticated;

do $$
declare
  v_result jsonb;
  v_search jsonb;
begin
  v_result := public.aani_admin_unhide_account('11111111-1111-4111-8111-111111111111');
  if (v_result ->> 'ok') is distinct from 'true'
     or (v_result ->> 'hidden')::boolean is not false then
    raise exception 'ASSERT: unhide must return ok=true and hidden=false (%)', v_result;
  end if;
  v_result := public.aani_admin_unhide_account('11111111-1111-4111-8111-111111111111');
  if (v_result ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT: a repeated unhide must succeed (%)', v_result;
  end if;
  v_search := public.aani_admin_search_hidden_accounts('hid_owner', 20);
  if ((v_search -> 'rows') -> 0 ->> 'is_hidden')::boolean is not false then
    raise exception 'ASSERT: the search must report is_hidden=false after unhide (%)', v_search;
  end if;
end $$;

reset role;

do $$
begin
  if (select state from public.aani_hidden_accounts
        where user_id = '11111111-1111-4111-8111-111111111111') <> 'visible' then
    raise exception 'ASSERT: the row must be visible after unhide';
  end if;
  if (select count(*) from public.aani_hidden_accounts
        where user_id = '11111111-1111-4111-8111-111111111111') <> 1 then
    raise exception 'ASSERT: unhide must not create a second row';
  end if;
  if (select count(*) from public.aani_admin_audit_log
        where action = 'unhide_account'
          and target_id = '11111111-1111-4111-8111-111111111111') <> 2 then
    raise exception 'ASSERT: each unhide call must be audited';
  end if;
end $$;

-- بعد إلغاء الإخفاء يعود الظهور للآخرين.
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
set role authenticated;

do $$
begin
  if not exists (select 1 from public.profiles where id = '11111111-1111-4111-8111-111111111111') then
    raise exception 'ASSERT: the profile must be visible again after unhide';
  end if;
  if not exists (select 1 from public.posts where user_id = '11111111-1111-4111-8111-111111111111') then
    raise exception 'ASSERT: the posts must be visible again after unhide';
  end if;
end $$;

reset role;
