begin;

-- =====================================================================
-- 20271216000000 — متطلبات بوابة التطبيق (الخيار أ: بيانات فقط)
--
-- السبب الجذري المؤكد بالكود لاختفاء المنشورات والصور والفيديوهات معاً:
--   * الشاشة الأولى في App.tsx هي بوابة التعطيل: أي «تعذّر تحقق» يعرض شاشة
--     تحقق بدل Shell (App.tsx:332–349)، فلا تُركَّب FeedPage ولا ReelsPage
--     ولا ProfilePage إطلاقاً.
--   * البوابة تقرأ `aani_admin_my_suspension()` (rpc.ts:51 و503–513،
--     useMySuspension.ts:70–73، suspensionGate.ts:46–48 و117–134).
--   * هذه الدالة وجداولها معرَّفة **فقط** في ترحيلات مُعلَّمة «للمراجعة فقط —
--     لا يُطبَّق على الإنتاج»: 20271201000001 (جداول aani_admin_suspensions
--     وaani_admin_appeals ودالة aani_admin_is_suspended) و20271206000000
--     (دالة aani_admin_my_suspension). فإذا لم تُطبَّق على الإنتاج غابت الدالة
--     فصار كل مستخدم مصادق في شاشة تعذّر تحقق، فاختفى كل المحتوى.
--
-- هذا الترحيل مستقل ويُنشئ **الحد الأدنى فقط** الذي يحتاجه كود الإنتاج:
--   1. جدولا التعطيل والطعون (create table if not exists، بنفس أعمدتهما
--      وقيودهما تماماً) مع RLS وسحب صلاحيات الجداول من العملاء.
--   2. aani_admin_is_suspended(uuid) إن كانت غائبة (تعريفها الموجود نفسه).
--   3. aani_admin_my_suspension() إن كانت غائبة (تعريفها الموجود نفسه).
--
-- لا يُعاد تعريف أي دالة أو جدول موجود في الإنتاج (كل إنشاء محميّ بـ
-- to_regprocedure/to_regclass is null)، ولا تُغيَّر صلاحيات أي كائن قائم.
-- لا يمسّ aani_assert_not_suspended ولا منطق fail-closed ولا مصفوفة الأدوار ولا
-- قواعد عزل الإدارة، ولا تطبيقات الواجهة.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) الجدولان: يُنشآن فقط إن كانا غائبين
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.aani_admin_suspensions') is null then
    execute $t$
      create table public.aani_admin_suspensions (
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null references auth.users (id) on delete cascade,
        state text not null default 'active' check (state in ('active', 'reinstated', 'revoked')),
        start_at timestamptz not null default now(),
        end_at timestamptz,
        reason text not null,
        admin_id uuid references auth.users (id) on delete set null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      )
    $t$;
    raise notice 'created public.aani_admin_suspensions';
  end if;

  execute 'alter table public.aani_admin_suspensions enable row level security';
  execute 'revoke all on table public.aani_admin_suspensions from public, anon, authenticated';

  if to_regclass('public.aani_admin_appeals') is null then
    execute $t$
      create table public.aani_admin_appeals (
        id uuid primary key default gen_random_uuid(),
        suspension_id uuid not null references public.aani_admin_suspensions (id) on delete cascade,
        user_id uuid not null references auth.users (id) on delete cascade,
        status text not null default 'new' check (status in ('new', 'under_review', 'accepted', 'rejected')),
        reason text not null,
        notes text,
        attachments jsonb not null default '[]'::jsonb,
        reviewer_id uuid references auth.users (id) on delete set null,
        review_note text,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      )
    $t$;
    raise notice 'created public.aani_admin_appeals';
  end if;

  execute 'create index if not exists aani_admin_appeals_status_idx on public.aani_admin_appeals (status, created_at desc)';
  execute 'create index if not exists aani_admin_appeals_user_created_idx on public.aani_admin_appeals (user_id, created_at desc)';
  execute 'alter table public.aani_admin_appeals enable row level security';
  execute 'revoke all on table public.aani_admin_appeals from public, anon, authenticated';
end
$$;

-- ---------------------------------------------------------------------
-- 2) aani_admin_is_suspended(uuid): يُنشأ فقط إن كان غائباً
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_admin_is_suspended(uuid)') is null then
    execute $fn$
      create function public.aani_admin_is_suspended(p_user_id uuid)
      returns boolean
      language sql
      stable
      security definer
      set search_path = ''
      as $body$
        select exists (
          select 1
          from public.aani_admin_suspensions s
          where s.user_id = p_user_id
            and s.state = 'active'
            and (s.end_at is null or s.end_at > now())
        );
      $body$
    $fn$;
    raise notice 'created public.aani_admin_is_suspended(uuid)';
  end if;

  execute 'revoke all on function public.aani_admin_is_suspended(uuid) from public, anon, authenticated';
end
$$;

-- ---------------------------------------------------------------------
-- 3) aani_admin_my_suspension(): تُنشأ فقط إن كانت غائبة (تعريفها الموجود)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_admin_my_suspension()') is null then
    execute $fn$
      create function public.aani_admin_my_suspension()
      returns jsonb
      language plpgsql
      stable
      security definer
      set search_path = ''
      as $body$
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

        select * into v_s
        from public.aani_admin_suspensions
        where user_id = v_uid
          and state = 'active'
          and (end_at is null or end_at > now())
        order by start_at desc
        limit 1;

        if not found then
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
      $body$
    $fn$;
    raise notice 'created public.aani_admin_my_suspension()';
  end if;

  execute 'revoke all on function public.aani_admin_my_suspension() from public, anon';
  execute 'grant execute on function public.aani_admin_my_suspension() to authenticated';
end
$$;

-- ---------------------------------------------------------------------
-- 4) تحقق داخلي: العقد والصلاحيات (بلا تغيير أي كائن قائم)
-- ---------------------------------------------------------------------
do $$
declare
  v_is_suspended oid := to_regprocedure('public.aani_admin_is_suspended(uuid)');
  v_my_suspension oid := to_regprocedure('public.aani_admin_my_suspension()');
  v_proc record;
begin
  if to_regclass('public.aani_admin_suspensions') is null
     or to_regclass('public.aani_admin_appeals') is null then
    raise exception 'ASSERT: the suspension and appeal tables are missing';
  end if;
  if v_is_suspended is null or v_my_suspension is null then
    raise exception 'ASSERT: the app gate functions are missing';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = v_my_suspension;
  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: aani_admin_my_suspension must be SECURITY DEFINER and STABLE';
  end if;
  if v_proc.prorettype <> 'jsonb'::regtype then
    raise exception 'ASSERT: aani_admin_my_suspension must return jsonb';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: aani_admin_my_suspension must pin search_path to an empty value';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = v_is_suspended;
  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: aani_admin_is_suspended must be SECURITY DEFINER and STABLE';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: aani_admin_is_suspended must return boolean';
  end if;

  if has_function_privilege('anon', 'public.aani_admin_my_suspension()', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute aani_admin_my_suspension';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_my_suspension()', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute aani_admin_my_suspension';
  end if;
  if has_function_privilege('authenticated', 'public.aani_admin_is_suspended(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: the internal suspension check must not be client-callable';
  end if;

  if not (select relrowsecurity from pg_class where oid = 'public.aani_admin_suspensions'::regclass) then
    raise exception 'ASSERT: RLS must stay enabled on aani_admin_suspensions';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.aani_admin_appeals'::regclass) then
    raise exception 'ASSERT: RLS must stay enabled on aani_admin_appeals';
  end if;
  if has_table_privilege('authenticated', 'public.aani_admin_suspensions', 'SELECT, INSERT, UPDATE, DELETE')
     or has_table_privilege('anon', 'public.aani_admin_suspensions', 'SELECT, INSERT, UPDATE, DELETE') then
    raise exception 'ASSERT: clients must not read or write the suspension table directly';
  end if;
  if has_table_privilege('authenticated', 'public.aani_admin_appeals', 'SELECT, INSERT, UPDATE, DELETE')
     or has_table_privilege('anon', 'public.aani_admin_appeals', 'SELECT, INSERT, UPDATE, DELETE') then
    raise exception 'ASSERT: clients must not read or write the appeal table directly';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
