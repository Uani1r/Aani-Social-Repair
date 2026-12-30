#!/usr/bin/env bash
# =====================================================================
# اختبار توافق أعمدة public.user_blocks في الترحيل 20270204000000:
#   A. قاعدة فيها blocked_user_id فقط: يُضاف blocked_id ويُملأ.
#   B. قاعدة فيها blocked_id فقط ببيانات قديمة: يُضاف blocked_user_id وتبقى
#      كل الصفوف كما هي.
#   C. قاعدة فيها العمودان بقيم متطابقة: ينجح الترحيل ولا تُفقد صفوف.
#   D. قاعدة فيها العمودان بقيم مختلفة: يفشل الترحيل برسالة واضحة تتضمن عدد
#      الصفوف المتعارضة، ولا تتغيّر البيانات ولا يبقى تطبيق جزئي.
#   هـ/و/ز. الإدراج بأي من الاسمين والتحديث على أي منهما يُزامن العمود الآخر.
# يعمل على PostgreSQL المؤقت في CI فقط؛ لا إنتاج ولا Supabase.
# =====================================================================
set -euo pipefail

MIGRATION="artifacts/aani-social/supabase/migrations/20270204000000_follow_request_accept_rpc.sql"
HARNESS="artifacts/aani-social/supabase/tests/harness/aani_user_blocks_compat_schema.sql"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)

A='a0000000-0000-4000-8000-0000000000a1'
B='b0000000-0000-4000-8000-0000000000b1'
C='c0000000-0000-4000-8000-0000000000c1'
D='d0000000-0000-4000-8000-0000000000d1'

fail() {
  echo "::error::$1"
  exit 1
}

reset_db() {
  "${PSQL[@]}" -c "drop schema if exists public cascade; drop schema if exists auth cascade; create schema public; grant usage on schema public to anon, authenticated, service_role;" >/dev/null
  "${PSQL[@]}" -f "$HARNESS" >/dev/null
}

# يتأكد من وجود العمودين وأن كل صف متطابق وأن blocked_user_id ليس فارغاً.
assert_columns_synced() {
  local label="$1"
  local expected_rows="$2"
  "${PSQL[@]}" <<SQL
do \$\$
declare
  v_rows bigint;
  v_mismatch bigint;
  v_null bigint;
  v_not_null text;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'user_blocks' and column_name = 'blocked_id'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'user_blocks' and column_name = 'blocked_user_id'
  ) then
    raise exception 'FAIL (${label}): both blocked_id and blocked_user_id must exist';
  end if;

  select count(*) into v_rows from public.user_blocks;
  if v_rows <> ${expected_rows} then
    raise exception 'FAIL (${label}): expected ${expected_rows} rows, got %', v_rows;
  end if;

  select count(*) into v_mismatch from public.user_blocks
  where blocked_id is distinct from blocked_user_id;
  if v_mismatch <> 0 then
    raise exception 'FAIL (${label}): % rows have mismatched blocked_id / blocked_user_id', v_mismatch;
  end if;

  select count(*) into v_null from public.user_blocks where blocked_user_id is null;
  if v_null <> 0 then
    raise exception 'FAIL (${label}): % rows have a null blocked_user_id', v_null;
  end if;

  select is_nullable into v_not_null
  from information_schema.columns
  where table_schema = 'public' and table_name = 'user_blocks' and column_name = 'blocked_user_id';
  if v_not_null <> 'NO' then
    raise exception 'FAIL (${label}): blocked_user_id must be NOT NULL (is_nullable=%)', v_not_null;
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'user_blocks'
      and indexname in ('aani_user_blocks_blocker_blocked_user_uidx', 'aani_user_blocks_blocked_user_idx')
    having count(*) = 2
  ) then
    raise exception 'FAIL (${label}): the user_blocks compatibility indexes are missing';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.user_blocks'::regclass
      and tgname = 'aani_user_blocks_sync_blocked_columns_trg'
      and not tgisinternal
  ) then
    raise exception 'FAIL (${label}): the column sync trigger is missing';
  end if;

  raise notice 'PASS (${label}): rows=%, mismatch=0, blocked_user_id NOT NULL, indexes and trigger present', v_rows;
end \$\$;
SQL
}

# يجري فحوص المزامنة هـ/و/ز على قاعدة نجح ترحيلها: الإدراج بأي اسم، والتحديث
# على أي من العمودين.
assert_write_sync() {
  local label="$1"
  "${PSQL[@]}" <<SQL
insert into public.user_blocks (blocker_id, blocked_id) values ('${A}', '${C}');
insert into public.user_blocks (blocker_id, blocked_user_id) values ('${C}', '${A}');
update public.user_blocks set blocked_user_id = '${D}'
 where blocker_id = '${A}' and blocked_user_id = '${B}';
update public.user_blocks set blocked_id = '${B}'
 where blocker_id = '${A}' and blocked_user_id = '${D}';

do \$\$
declare
  v_bigint bigint;
  v_mismatch bigint;
begin
  -- الإدراج بـblocked_id وحده ملأ blocked_user_id، والإدراج بـblocked_user_id
  -- وحده ملأ blocked_id.
  select count(*) into v_bigint from public.user_blocks
  where (blocker_id, blocked_id, blocked_user_id) in (
    ('${A}', '${C}', '${C}'),
    ('${C}', '${A}', '${A}')
  );
  if v_bigint <> 2 then
    raise exception 'FAIL (${label}): inserting with either column name did not sync the other (% of 2)', v_bigint;
  end if;

  -- تحديث blocked_user_id انعكس على blocked_id (B -> D) ثم تحديث blocked_id
  -- انعكس على blocked_user_id (D -> B).
  select count(*) into v_bigint from public.user_blocks
  where blocker_id = '${A}' and blocked_id = '${B}' and blocked_user_id = '${B}';
  if v_bigint <> 1 then
    raise exception 'FAIL (${label}): updating either column did not mirror into the other';
  end if;

  select count(*) into v_mismatch from public.user_blocks
  where blocked_id is distinct from blocked_user_id;
  if v_mismatch <> 0 then
    raise exception 'FAIL (${label}): % rows out of sync after writes', v_mismatch;
  end if;

  raise notice 'PASS (${label}): insert and update through either column sync the other';
end \$\$;
SQL
}

# ---------------------------------------------------------------------
# A) blocked_user_id فقط
# ---------------------------------------------------------------------
echo "== A: blocked_user_id only =="
reset_db
"${PSQL[@]}" <<SQL
create table public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_user_id),
  constraint aani_user_blocks_not_self check (blocker_id <> blocked_user_id)
);
insert into public.user_blocks (blocker_id, blocked_user_id, created_at) values
  ('${A}', '${B}', '2026-01-01T00:00:00Z'),
  ('${B}', '${C}', '2026-01-02T00:00:00Z');
SQL
"${PSQL[@]}" -f "$MIGRATION" >/dev/null
assert_columns_synced "A blocked_user_id only" 2
"${PSQL[@]}" <<SQL
do \$\$
begin
  if (select count(*) from public.user_blocks
      where (blocker_id, blocked_id) in (('${A}', '${B}'), ('${B}', '${C}'))) <> 2 then
    raise exception 'FAIL (A): blocked_id was not backfilled from blocked_user_id';
  end if;
end \$\$;
SQL
assert_write_sync "A write sync"

# ---------------------------------------------------------------------
# B) blocked_id فقط (شكل الإنتاج القديم) ببيانات قديمة
# ---------------------------------------------------------------------
echo "== B: blocked_id only (legacy rows) =="
reset_db
"${PSQL[@]}" <<SQL
create table public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
insert into public.user_blocks (blocker_id, blocked_id, created_at) values
  ('${A}', '${B}', '2025-12-01T00:00:00Z'),
  ('${B}', '${C}', '2025-12-02T00:00:00Z'),
  ('${C}', '${D}', '2025-12-03T00:00:00Z');
SQL
"${PSQL[@]}" -f "$MIGRATION" >/dev/null
assert_columns_synced "B blocked_id only" 3
"${PSQL[@]}" <<SQL
do \$\$
declare
  v_rows bigint;
begin
  select count(*) into v_rows from public.user_blocks
  where (blocker_id, blocked_id, blocked_user_id) in (
    ('${A}', '${B}', '${B}'),
    ('${B}', '${C}', '${C}'),
    ('${C}', '${D}', '${D}')
  );
  if v_rows <> 3 then
    raise exception 'FAIL (B): legacy rows were not preserved and copied to blocked_user_id (% of 3)', v_rows;
  end if;
end \$\$;
SQL

# ---------------------------------------------------------------------
# C) العمودان متطابقان
# ---------------------------------------------------------------------
echo "== C: both columns matching =="
reset_db
"${PSQL[@]}" <<SQL
create table public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid references public.profiles (id) on delete cascade,
  blocked_user_id uuid references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
insert into public.user_blocks (blocker_id, blocked_id, blocked_user_id, created_at) values
  ('${A}', '${B}', '${B}', '2026-02-01T00:00:00Z'),
  ('${B}', '${C}', '${C}', '2026-02-02T00:00:00Z');
SQL
"${PSQL[@]}" -f "$MIGRATION" >/dev/null
assert_columns_synced "C both columns matching" 2

# ---------------------------------------------------------------------
# D) العمودان مختلفان: يفشل الترحيل بوضوح ولا يغيّر البيانات
# ---------------------------------------------------------------------
echo "== D: both columns conflicting =="
reset_db
"${PSQL[@]}" <<SQL
create table public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid references public.profiles (id) on delete cascade,
  blocked_user_id uuid references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
insert into public.user_blocks (blocker_id, blocked_id, blocked_user_id, created_at) values
  ('${A}', '${B}', '${C}', '2026-03-01T00:00:00Z'),
  ('${B}', '${C}', '${D}', '2026-03-02T00:00:00Z'),
  ('${C}', '${D}', '${D}', '2026-03-03T00:00:00Z');
SQL
LOG="$(mktemp)"
if "${PSQL[@]}" -f "$MIGRATION" >"$LOG" 2>&1; then
  rm -f "$LOG"
  fail "the migration succeeded although 2 user_blocks rows were conflicting"
fi
if ! grep -q 'تختلف فيه قيمتا blocked_id و blocked_user_id' "$LOG" \
   || ! grep -q '2' "$LOG"; then
  cat "$LOG"
  rm -f "$LOG"
  fail "the conflicting migration failure message is missing the conflict count"
fi
rm -f "$LOG"
"${PSQL[@]}" <<SQL
do \$\$
declare
  v_rows bigint;
  v_exact bigint;
  v_nullable text;
begin
  select count(*) into v_rows from public.user_blocks;
  if v_rows <> 3 then
    raise exception 'FAIL (D): rows changed after the failed migration (% instead of 3)', v_rows;
  end if;

  select count(*) into v_exact from public.user_blocks
  where (blocker_id, blocked_id, blocked_user_id, created_at) in (
    ('${A}', '${B}', '${C}', '2026-03-01T00:00:00Z'),
    ('${B}', '${C}', '${D}', '2026-03-02T00:00:00Z'),
    ('${C}', '${D}', '${D}', '2026-03-03T00:00:00Z')
  );
  if v_exact <> 3 then
    raise exception 'FAIL (D): the conflicting migration modified rows (% of 3 unchanged)', v_exact;
  end if;

  select is_nullable into v_nullable
  from information_schema.columns
  where table_schema = 'public' and table_name = 'user_blocks' and column_name = 'blocked_user_id';
  if v_nullable <> 'YES' then
    raise exception 'FAIL (D): a partial migration applied (blocked_user_id is_nullable=%)', v_nullable;
  end if;

  if to_regprocedure('public.aani_user_blocks_sync_blocked_columns()') is not null then
    raise exception 'FAIL (D): the sync function was left behind by a partial migration';
  end if;

  if exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'user_blocks'
      and indexname in ('aani_user_blocks_blocker_blocked_user_uidx', 'aani_user_blocks_blocked_user_idx')
  ) then
    raise exception 'FAIL (D): compatibility indexes were left behind by a partial migration';
  end if;

  raise notice 'PASS (D): the migration failed with the conflict count and rolled back completely';
end \$\$;
SQL

echo "OK: all user_blocks compatibility scenarios passed"
