-- =====================================================================
-- خصوصية سجل هدايا «وسم الشعبية»: إعداد إخفاء + تحديث سياسة القراءة
-- =====================================================================
-- إضافة عمود منطقي hide_received_gift_history إلى profiles (NOT NULL DEFAULT false)
-- وتحديث دالة aani_can_read_received_gifts وسياسة aani_gift_transactions_select_received
-- لمنع الزوار من قراءة سجل الحساب المخفي، مع بقاء صاحب الحساب قادراً على
-- قراءة سجله دائماً. لا تغيير للأسعار/النقاط/الإرسال/السجل/Supabase/Render.
begin;

-- 1) عمود إعداد الإخفاء
alter table public.profiles
  add column if not exists hide_received_gift_history boolean not null default false;

-- 2) منح صاحب الحساب قراءة/تحديث الإعداد (column-level، وفق نموذج 20270206)
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name = 'hide_received_gift_history'
  ) then
    raise exception 'العمود hide_received_gift_history غير موجود';
  end if;
end $$;

grant select (id, hide_received_gift_history) on table public.profiles to authenticated;
grant update (hide_received_gift_history) on table public.profiles to authenticated;

-- 3) إعادة تعريف دالة قراءة الهدايا المستلمة
create or replace function public.aani_can_read_received_gifts(
  p_recipient_id uuid,
  p_viewer_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles as owner
    where owner.id = p_recipient_id
      and (
        -- صاحب الحساب يقرأ سجله دائماً، حتى عند تفعيل الإخفاء.
        (
          p_viewer_id is not null
          and p_viewer_id = auth.uid()
          and p_recipient_id = p_viewer_id
        )
        or (
          -- الإخفاء مُفعّل: منع الجميع (بما فيهم المتابعون) من قراءة السجل.
          coalesce(owner.hide_received_gift_history, false) = false
          and p_viewer_id is not null
          and p_viewer_id = auth.uid()
          and (
            not owner.is_private
            or exists (
              select 1
              from public.follows as accepted
              where accepted.follower_id = p_viewer_id
                and accepted.following_id = p_recipient_id
            )
          )
        )
      )
  );
$$;
revoke all on function public.aani_can_read_received_gifts(uuid, uuid) from public, anon, authenticated;
grant execute on function public.aani_can_read_received_gifts(uuid, uuid) to authenticated;

-- 4) سياسة القراءة (إعادة إنشاء لضمان الربط بالدالة المحدّثة)
drop policy if exists aani_gift_transactions_select_received on public.gift_transactions;
create policy aani_gift_transactions_select_received on public.gift_transactions
  for select to authenticated
  using (public.aani_can_read_received_gifts(recipient_id, (select auth.uid())));

-- حارس الحظر (restrictive) يُعاد إنشاؤه إن وُجدت الدالة.
do $$
begin
  if not exists (
    select 1
    from pg_proc as proc
    join pg_namespace as namespace on namespace.oid = proc.pronamespace
    where namespace.nspname = 'public'
      and proc.proname = 'aani_is_user_blocked'
  ) then
    raise warning 'الدالة aani_is_user_blocked غائبة: تم تخطي حارس الحظر على gift_transactions.';
    return;
  end if;

  execute 'drop policy if exists aani_gift_transactions_block_guard on public.gift_transactions';
  execute $policy$
    create policy aani_gift_transactions_block_guard on public.gift_transactions
      as restrictive for select to authenticated
      using (not public.aani_is_user_blocked((select auth.uid()), recipient_id))
  $policy$;
end $$;

commit;
