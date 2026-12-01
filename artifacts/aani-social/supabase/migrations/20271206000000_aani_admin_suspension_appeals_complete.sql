-- =====================================================================
-- Aani Social — إكمال نظام التعطيل والطعون (السبب الجذري + الطعن بالمرفق)
-- الإصدار: 20271206000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- يعتمد على: 20271201000000 (RBAC)، 20271201000001 (التعطيل/الطعون)،
--            20271201000004 (فرض التعطيل على الكتابة)،
--            20271201000005 و20271203000000 (تفاصيل الحساب وقائمته).
--
-- السبب الجذري الذي تعالجه هذه الترحيلة:
--   انتهاء التعطيل المؤقت لم يكن يغيّر `aani_admin_suspensions.state`، فبقي
--   الصف `state = 'active'` بعد انتهاء `end_at`. `aani_admin_is_suspended()`
--   و`aani_admin_my_suspension()` تعتبران الوقت (فتسمحان للمستخدم بالدخول بعد
--   الانتهاء)، بينما `aani_admin_user_details()` كانت تُعيد **آخر صف تعطيل
--   بغضّ النظر عن حالته أو انتهائه**، فتعرضه لوحة الإدارة «معطّلاً» ويستمر
--   صاحبه في استخدام التطبيق. الآن كل قراءة تستخدم التوقيت نفسه:
--   'none' | 'active' | 'expired' | 'reinstated' | 'revoked'.
--
-- ما تضيفه أيضاً:
--   * طعن بمرفق صورة واحد إلزامي في bucket خاص (PNG/JPG/WEBP، ≤10MB)،
--     مع مسار يبدأ بمعرّف صاحب الطعن وحده، وسياسات RLS على storage.objects.
--   * رفض النص الأقل من 5 أحرف، ومنع طعن ثانٍ مفتوح (فهرس فريد جزئي + قفل
--     الصف) فلا سباق بين طلبين متزامنين.
--   * قرار مراجعة واحد لكل طعن (قفل FOR UPDATE + منع القرار المكرر)، ورفض
--     قرار على تعطيل رُفع بالفعل، ورفض الرفض بلا سبب مكتوب.
--   * حجب قراءة محتوى المجتمع عن الحساب المعطّل بسياسات RLS تقييدية (لا تُوسّع
--     أي سياسة قائمة، ولا تمسّ المستخدم الطبيعي)، والكتابة محجوبة أصلاً
--     بمشغّلات 20271201000004.
--   * دالة `aani_current_account_suspended()` لصاحب الجلسة وحده، بدل منح
--     `aani_admin_is_suspended(uuid)` للمستخدمين (فلا يُستعلم عن غيرهم).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1) الحالة الفعّالة للتعطيل (مصدر واحد لكل قراءة)
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_effective_suspension_state(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when s.state = 'active' and (s.end_at is null or s.end_at > now()) then 'active'
      when s.state = 'active' then 'expired'
      else s.state
    end
    from public.aani_admin_suspensions s
    where s.user_id = p_user_id
    order by s.start_at desc
    limit 1
  ), 'none');
$$;

revoke all on function public.aani_admin_effective_suspension_state(uuid) from public, anon, authenticated;

-- هل الحساب الحالي (auth.uid) معطّل فعّالاً الآن؟ تُمنح للمستخدم وحده حتى
-- تُستخدم في سياسات RLS بلا كشف حالة حساب آخر.
create or replace function public.aani_current_account_suspended()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.aani_admin_is_suspended(auth.uid()), false);
$$;

revoke all on function public.aani_current_account_suspended() from public, anon;
grant execute on function public.aani_current_account_suspended() to authenticated;

-- ---------------------------------------------------------------------
-- 2) طعن واحد مفتوح لكل حساب (منع السباق على مستوى القاعدة)
-- ---------------------------------------------------------------------
create unique index if not exists aani_admin_appeals_one_open_per_user
  on public.aani_admin_appeals (user_id)
  where status in ('new', 'under_review');

create index if not exists aani_admin_appeals_user_created_idx
  on public.aani_admin_appeals (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- 3) تقديم طعن: النص + مرفق صورة إلزامي، ومسار يخص صاحبه وحده
-- ---------------------------------------------------------------------
-- الواجهة القديمة (suspension_id + notes) كانت تسمح للعميل باختيار التعطيل
-- وتُسقط المرفق. تُزال لتُحل محلها الواجهة التي تستمد التعطيل من auth.uid().
drop function if exists public.aani_admin_submit_appeal(uuid, text, text);

create or replace function public.aani_admin_submit_appeal(
  p_reason text,
  p_attachment_path text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_path text := btrim(coalesce(p_attachment_path, ''));
  v_s public.aani_admin_suspensions;
  v_att jsonb;
  v_attachments jsonb;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'auth required' using errcode = '42501';
  end if;

  -- الحد الأدنى للنص: 5 أحرف بعد إزالة كل المسافات (مطابق لتحقق الواجهة).
  if length(regexp_replace(v_reason, '\s', '', 'g')) < 5 then
    raise exception 'appeal reason must be at least 5 characters' using errcode = '22023';
  end if;

  -- المرفق إلزامي: طعن بلا صورة مدعمة لا يُقبل.
  if v_path = '' then
    raise exception 'supporting image required' using errcode = '22023';
  end if;

  -- التعطيل نفسه: يُستمد من الهوية لا من العميل، ويُقفل الصف فيُسلسل الطلبات
  -- المتزامنة فلا يُنشأ طعنان مفتوحان.
  select * into v_s
  from public.aani_admin_suspensions
  where user_id = v_uid
    and state = 'active'
    and (end_at is null or end_at > now())
  order by start_at desc
  limit 1
  for update;

  if not found then
    raise exception 'no active suspension for this account' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.aani_admin_appeals a
    where a.user_id = v_uid and a.status in ('new', 'under_review')
  ) then
    raise exception 'an appeal is already pending' using errcode = '22023';
  end if;

  -- المسار يبدأ بمعرّف صاحب الطعن وحده: لا كتابة أو استبدال لمرفق غيره.
  if v_path !~ ('^' || v_uid::text || '/[A-Za-z0-9._-]{1,120}$') then
    raise exception 'invalid attachment path' using errcode = '22023';
  end if;

  v_att := jsonb_build_object('bucket', 'appeal-attachments', 'path', v_path);

  -- التحقق النهائي من الملف من الخادم: النوع والحجم من بيانات التخزين نفسها،
  -- لا من المتصفح. يُتخطّى في بيئة اختبار بلا مخطط storage.
  if to_regclass('storage.objects') is not null then
    select jsonb_build_object(
      'bucket', o.bucket_id,
      'path', o.name,
      'mime', o.metadata->>'mimetype',
      'size', nullif(o.metadata->>'size', '')::bigint
    )
    into v_att
    from storage.objects o
    where o.bucket_id = 'appeal-attachments'
      and o.name = v_path
      -- owner_id في storage.objects نصّي في Supabase، فيُقارن كنص.
      and o.owner_id = v_uid::text;

    if v_att is null then
      raise exception 'attachment not found' using errcode = '22023';
    end if;
    if coalesce(v_att->>'mime', '') not in ('image/png', 'image/jpeg', 'image/webp') then
      raise exception 'unsupported attachment type' using errcode = '22023';
    end if;
    if coalesce((v_att->>'size')::bigint, 0) <= 0 or (v_att->>'size')::bigint > 10485760 then
      raise exception 'attachment must be between 1 byte and 10 MB' using errcode = '22023';
    end if;
  end if;

  v_attachments := jsonb_build_array(v_att || jsonb_build_object('uploaded_by', v_uid));

  insert into public.aani_admin_appeals (suspension_id, user_id, status, reason, notes, attachments)
  values (v_s.id, v_uid, 'new', v_reason, null, v_attachments)
  returning id into v_id;

  perform public._aani_admin_write_audit(
    'submit_appeal', 'suspension', v_s.id, v_reason, 'ok', 'appeal', v_id::text, false);

  return jsonb_build_object('ok', true, 'appeal_id', v_id, 'status', 'new');
end;
$$;

revoke all on function public.aani_admin_submit_appeal(text, text) from public, anon;
grant execute on function public.aani_admin_submit_appeal(text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4) مراجعة الطعن: قرار واحد، وسبب مكتوب للرفض، ولا قبول لتعطيل مرفوع
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_review_appeal(
  p_appeal_id uuid,
  p_decision text,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.aani_admin_appeals;
  v_s public.aani_admin_suspensions;
  v_note text := btrim(coalesce(p_note, ''));
  v_remaining integer := 0;
begin
  perform public._aani_admin_require('admin.users.suspend');

  if p_decision not in ('accepted', 'rejected', 'under_review') then
    raise exception 'invalid decision' using errcode = '22023';
  end if;

  -- الرفض بلا سبب يترك المستخدم بلا تفسير: يُرفض القرار.
  if p_decision = 'rejected' and v_note = '' then
    raise exception 'rejection reason required' using errcode = '22023';
  end if;

  -- قفل الطعن: قراران متزامنان لا يُطبَّقان معاً، والثاني يجد الحالة محسومة.
  select * into v_a from public.aani_admin_appeals where id = p_appeal_id for update;
  if not found then
    raise exception 'appeal not found' using errcode = 'P0002';
  end if;
  if v_a.status not in ('new', 'under_review') then
    raise exception 'appeal already resolved' using errcode = '22023';
  end if;

  select * into v_s
  from public.aani_admin_suspensions
  where id = v_a.suspension_id
  for update;

  if p_decision = 'accepted' then
    -- لا قبول لطعن انتهى تعطيله أو رُفع: القرار سيكون مضلِّلاً.
    if v_s.id is null
       or v_s.state <> 'active'
       or (v_s.end_at is not null and v_s.end_at <= now()) then
      raise exception 'suspension is no longer active' using errcode = '22023';
    end if;

    update public.aani_admin_suspensions
      set state = 'reinstated', updated_at = now()
      where id = v_s.id;

    insert into public.aani_admin_suspension_history
      (suspension_id, user_id, from_state, to_state, admin_id, reason)
    values (v_s.id, v_s.user_id, 'active', 'reinstated', auth.uid(),
            coalesce(nullif(v_note, ''), 'appeal accepted'));
  end if;

  update public.aani_admin_appeals
    set status = p_decision,
        reviewer_id = auth.uid(),
        review_note = nullif(v_note, ''),
        updated_at = now()
    where id = p_appeal_id;

  select count(*) into v_remaining
  from public.aani_admin_suspensions s
  where s.user_id = v_a.user_id
    and s.state = 'active'
    and (s.end_at is null or s.end_at > now());

  perform public._aani_admin_write_audit(
    'review_appeal', 'appeal', p_appeal_id,
    coalesce(nullif(v_note, ''), p_decision), 'ok',
    'suspension', v_a.suspension_id::text, true);

  return jsonb_build_object(
    'ok', true,
    'appeal_id', p_appeal_id,
    'decision', p_decision,
    'still_suspended', v_remaining > 0,
    'suspension_state', public.aani_admin_effective_suspension_state(v_a.user_id)
  );
end;
$$;

revoke all on function public.aani_admin_review_appeal(uuid, text, text) from public, anon;
grant execute on function public.aani_admin_review_appeal(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 5) قراءة الذات: طعن معلّق/محسوم + إمكان الطعن (لشاشات المستخدم المعطّل)
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_my_suspension()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_s public.aani_admin_suspensions;
  v_a public.aani_admin_appeals;
  v_admin_username text;
  v_pending boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('suspended', false, 'suspension', null, 'appeal', null, 'canAppeal', false);
  end if;

  -- التعطيل الفعّال وفق توقيت قاعدة البيانات (now())، لا ساعة جهاز المستخدم.
  select * into v_s
  from public.aani_admin_suspensions
  where user_id = v_uid
    and state = 'active'
    and (end_at is null or end_at > now())
  order by start_at desc
  limit 1;

  if not found then
    -- بلا تعطيل فعّال: يُعرض آخر طعن محسوم (نتيجة المراجعة) إن وُجد، بلا حجب.
    select * into v_a
    from public.aani_admin_appeals
    where user_id = v_uid
    order by created_at desc
    limit 1;

    return jsonb_build_object(
      'suspended', false,
      'suspension', null,
      'appeal', case when v_a.id is null then null else to_jsonb(v_a) end,
      'canAppeal', false
    );
  end if;

  -- هوية المسؤول تُعرض كاسم مستخدم فقط (لا بريد ولا بيانات شخصية).
  select p.username into v_admin_username
  from public.profiles p
  where p.id = v_s.admin_id;

  select * into v_a
  from public.aani_admin_appeals
  where suspension_id = v_s.id
  order by created_at desc
  limit 1;

  v_pending := coalesce(v_a.status in ('new', 'under_review'), false);

  return jsonb_build_object(
    'suspended', true,
    'suspension', to_jsonb(v_s) || jsonb_build_object(
      'admin_username', v_admin_username,
      'effective_state', 'active'
    ),
    'appeal', case when v_a.id is null then null else to_jsonb(v_a) end,
    'canAppeal', not v_pending
  );
end;
$$;

revoke all on function public.aani_admin_my_suspension() from public, anon;
grant execute on function public.aani_admin_my_suspension() to authenticated;

-- ---------------------------------------------------------------------
-- 6) تفاصيل الحساب: تُظهر التعطيل الفعّال وحده فلا تتناقض مع ما يعيشه المستخدم
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_user_details(p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_profile jsonb;
  v_auth jsonb;
  v_devices jsonb := '[]'::jsonb;
  v_suspension jsonb;
  v_last_suspension jsonb;
  v_state text;
begin
  perform public._aani_admin_require('admin.users.manage');

  select to_jsonb(p) into v_profile from public.profiles p where p.id = p_user_id;
  if v_profile is null then
    raise exception 'user not found' using errcode = 'P0002';
  end if;

  select to_jsonb(u) into v_auth from auth.users u where u.id = p_user_id;

  if to_regclass('public.device_tokens') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object(
        'platform', d.platform,
        'device_name', d.device_name,
        'installation_id', d.installation_id,
        'last_seen_at', d.last_seen_at,
        'revoked', d.revoked_at is not null
      ) order by d.last_seen_at desc), '[]'::jsonb)
      from public.device_tokens d
      where d.user_id = $1
    $q$ into v_devices using p_user_id;
  end if;

  -- التعطيل الفعّال وحده (دائم، أو مؤقت لم ينتهِ). التعطيل المنتهي يُعرض في
  -- lastSuspension بحالته 'expired' ولا يُقرأ كتعطيل قائم.
  select to_jsonb(s) into v_suspension
  from public.aani_admin_suspensions s
  where s.user_id = p_user_id
    and s.state = 'active'
    and (s.end_at is null or s.end_at > now())
  order by s.start_at desc
  limit 1;

  select to_jsonb(s) into v_last_suspension
  from public.aani_admin_suspensions s
  where s.user_id = p_user_id
  order by s.start_at desc
  limit 1;

  v_state := public.aani_admin_effective_suspension_state(p_user_id);

  perform public._aani_admin_write_audit(
    'view_user_details', 'user', p_user_id,
    'admin viewed the allowed account fields', 'ok', 'user_details', null, true);

  return jsonb_build_object(
    'id', p_user_id,
    'username', v_profile ->> 'username',
    'fullName', v_profile ->> 'full_name',
    'avatarUrl', v_profile ->> 'avatar_url',
    'email', v_auth ->> 'email',
    'phone', nullif(v_auth ->> 'phone', ''),
    'birthDate', v_profile ->> 'birth_date',
    'createdAt', v_profile ->> 'created_at',
    'city', v_profile ->> 'city',
    'location', v_profile ->> 'location',
    'country', null,
    'lastSignInAt', nullif(v_auth ->> 'last_sign_in_at', ''),
    'ipAddress', null,
    'devices', v_devices,
    'suspension', v_suspension,
    'lastSuspension', v_last_suspension,
    'suspended', v_suspension is not null,
    'suspensionState', v_state,
    'isDeactivated', (v_profile ->> 'is_deactivated') = 'true',
    'verified', coalesce((v_profile ->> 'is_verified') = 'true', false)
  );
end;
$$;

revoke all on function public.aani_admin_user_details(uuid) from public, anon;
grant execute on function public.aani_admin_user_details(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 7) حجب قراءة محتوى المجتمع عن الحساب المعطّل (سياسات تقييدية)
-- ---------------------------------------------------------------------
-- RESTRICTIVE: تُضاف إلى السياسات القائمة بـAND ولا تُوسّع أي صلاحية. المستخدم
-- الطبيعي لا يتأثر (الدالة تُعيد false له)، والحساب المعطّل يفقد قراءة المحتوى
-- والكتابة (المشغّلات في 20271201000004). الاستثناءات: profiles (شاشة التعطيل
-- تقرأ اسم صاحبها وصورته) وreports (السلامة) وnotifications/device_tokens.
do $$
declare
  spec record;
begin
  for spec in
    select * from (values
      ('posts'), ('comments'), ('messages'), ('stories'), ('story_views'),
      ('story_likes'), ('story_mentions'), ('likes'), ('comment_likes'),
      ('comment_dislikes'), ('reposts'), ('post_shares'), ('follows'),
      ('follow_requests'), ('bookmarks'), ('profile_highlights'),
      ('profile_highlight_collections'), ('profile_highlight_likes')
    ) as guard(table_name)
  loop
    if to_regclass(format('public.%I', spec.table_name)) is null then
      continue;
    end if;
    execute format('drop policy if exists aani_block_suspended_select on public.%I', spec.table_name);
    execute format(
      'create policy aani_block_suspended_select on public.%I'
      || ' as restrictive for select to authenticated'
      || ' using (not public.aani_current_account_suspended())',
      spec.table_name
    );
  end loop;
end
$$;

-- ---------------------------------------------------------------------
-- 8) مرفقات الطعون: bucket خاص + سياسات قراءة/كتابة مضبوطة
-- ---------------------------------------------------------------------
-- يُتخطّى كامل هذا القسم في بيئة اختبار بلا مخطط storage.
do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('appeal-attachments', 'appeal-attachments', false, 10485760,
          array['image/png', 'image/jpeg', 'image/webp'])
  on conflict (id) do update
    set public = false,
        file_size_limit = 10485760,
        allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

  -- رفع: صاحب الجلسة وحده، وفي مجلده (أول مقطع من المسار = auth.uid()).
  execute 'drop policy if exists aani_appeal_attachment_insert on storage.objects';
  execute $p$
    create policy aani_appeal_attachment_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'appeal-attachments'
        and (storage.foldername(name))[1] = auth.uid()::text
      )
  $p$;

  -- حذف/استبدال مرفق لم يُرسل بعد: صاحبه وحده (لا يصل إلى مجلد غيره).
  execute 'drop policy if exists aani_appeal_attachment_delete on storage.objects';
  execute $p$
    create policy aani_appeal_attachment_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'appeal-attachments'
        and (storage.foldername(name))[1] = auth.uid()::text
      )
  $p$;

  -- قراءة صاحب المرفق وحده.
  execute 'drop policy if exists aani_appeal_attachment_select_own on storage.objects';
  execute $p$
    create policy aani_appeal_attachment_select_own on storage.objects
      for select to authenticated
      using (
        bucket_id = 'appeal-attachments'
        and (storage.foldername(name))[1] = auth.uid()::text
      )
  $p$;

  -- قراءة المسؤول المخوّل بمراجعة الطعون فقط (تُنشئ رابطاً موقعاً قصير العمر).
  execute 'drop policy if exists aani_appeal_attachment_select_admin on storage.objects';
  execute $p$
    create policy aani_appeal_attachment_select_admin on storage.objects
      for select to authenticated
      using (
        bucket_id = 'appeal-attachments'
        and public.aani_admin_has_permission('admin.users.suspend')
      )
  $p$;
end
$$;

-- مرفقات طعن واحد للمسؤول المخوّل: تُقرأ بعد التحقق من الصلاحية، ويُنشئ
-- العميل رابطاً موقعاً قصير الصلاحية من التخزين (لا رابط عام).
create or replace function public.aani_admin_appeal_attachments(p_appeal_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_attachments jsonb;
begin
  perform public._aani_admin_require('admin.users.suspend');

  select coalesce(a.attachments, '[]'::jsonb) into v_attachments
  from public.aani_admin_appeals a
  where a.id = p_appeal_id;

  if v_attachments is null then
    raise exception 'appeal not found' using errcode = 'P0002';
  end if;

  return v_attachments;
end;
$$;

revoke all on function public.aani_admin_appeal_attachments(uuid) from public, anon;
grant execute on function public.aani_admin_appeal_attachments(uuid) to authenticated;

commit;
