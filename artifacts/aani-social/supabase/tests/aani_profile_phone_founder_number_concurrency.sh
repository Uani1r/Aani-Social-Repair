#!/usr/bin/env bash
# اختبار تزامن تخصيص الرقم التأسيسي: جلستان متزامنتان تُنشئان حسابين.
# يعمل فقط على قاعدة اختبار معزولة ومؤقتة، ولا يعدّل Trigger التسجيل.
# يحفظ حالة الإعدادات الأصلية ويستعيدها عند النجاح أو الفشل، وينظّف كل بياناته.
set -euo pipefail

DB_URL="${1:-}"
PSQL=(psql)
if [ -n "$DB_URL" ]; then PSQL+=("$DB_URL"); fi
PSQL+=(-v ON_ERROR_STOP=1 -q)

# حماية أقوى من اسم قاعدة البيانات وحده:
#   1) موافقة صريحة بمتغير بيئة تُضبط في CI فقط لقاعدة الاختبار المؤقتة.
#   2) اسم قاعدة اختبارية مخصّصة بالضبط (لا أي قاعدة تحوي test في الاسم).
#   3) رفض أي رابط يشير إلى مشروع Supabase أو مشروع الإنتاج.
if [ "${AANI_PF_CONCURRENCY_ISOLATED_DB:-}" != "1" ]; then
  echo "FAIL: refusing to run concurrency test: set AANI_PF_CONCURRENCY_ISOLATED_DB=1 only for a dedicated disposable test database"
  exit 1
fi
if [ -n "$DB_URL" ]; then
  case "$DB_URL" in
    *supabase.co*|*auqqqwfjxrxizlmeweka*)
      echo "FAIL: refusing to run concurrency test against a Supabase/production URL"
      exit 1
      ;;
  esac
fi
DB_NAME="$("${PSQL[@]}" -tAc "select current_database();" | tr -d '[:space:]')"
case "$DB_NAME" in
  aani_public_profile_test|aani_pf_concurrency_test) ;;
  *)
    echo "FAIL: refusing to run concurrency test on non-dedicated database: $DB_NAME"
    exit 1
    ;;
esac

U1='c1000000-0000-0000-0000-000000000001'
U2='c1000000-0000-0000-0000-000000000002'
U3='c1000000-0000-0000-0000-000000000003'
U4='c1000000-0000-0000-0000-000000000004'
OUT_DIR="$(mktemp -d)"
CLEANED_UP=0

cleanup() {
  set +e
  local rc=0
  if [ -n "${LOCK_PID:-}" ]; then
    wait "$LOCK_PID" 2>/dev/null
  fi
  "${PSQL[@]}" >/dev/null 2>&1 <<'SQL'
begin;
delete from public.profiles where id in (
  'c1000000-0000-0000-0000-000000000001',
  'c1000000-0000-0000-0000-000000000002',
  'c1000000-0000-0000-0000-000000000003',
  'c1000000-0000-0000-0000-000000000004'
);
delete from auth.users where id in (
  'c1000000-0000-0000-0000-000000000001',
  'c1000000-0000-0000-0000-000000000002',
  'c1000000-0000-0000-0000-000000000003',
  'c1000000-0000-0000-0000-000000000004'
);
update public.aani_founder_number_settings s
set founder_numbers_enabled = b.founder_numbers_enabled,
    last_founder_number = b.last_founder_number,
    updated_at = b.updated_at,
    updated_by = b.updated_by
from public.pf_concurrency_backup b
where s.id = 1 and b.id = 1;
do $$
declare
  b public.pf_concurrency_backup%rowtype;
  s public.aani_founder_number_settings%rowtype;
begin
  select * into b from public.pf_concurrency_backup where id = 1;
  if not found then
    raise exception 'AANI_CONCURRENCY_BACKUP_MISSING';
  end if;
  select * into s from public.aani_founder_number_settings where id = 1;
  if not found then
    raise exception 'AANI_CONCURRENCY_SETTINGS_MISSING';
  end if;
  if s.founder_numbers_enabled is distinct from b.founder_numbers_enabled
     or s.last_founder_number is distinct from b.last_founder_number
     or s.updated_at is distinct from b.updated_at
     or s.updated_by is distinct from b.updated_by then
    raise exception 'AANI_CONCURRENCY_RESTORE_MISMATCH';
  end if;
end
$$;
drop table if exists public.pf_concurrency_barrier;
drop table if exists public.pf_concurrency_backup;
commit;
SQL
  local crc=$?
  rm -rf "$OUT_DIR"
  if [ "$crc" -ne 0 ]; then
    echo "FAIL: cleanup or settings restore failed"
    rc=1
  fi
  return "$rc"
}

on_exit() {
  local rc=$?
  if [ "$CLEANED_UP" != "1" ]; then
    cleanup || rc=1
  fi
  exit "$rc"
}
trap on_exit EXIT

# لا نغيّر Trigger التسجيل: نتحقق من وجوده على auth.users وكونه مفعّلاً
# ويستدعي public.create_profile_for_new_user()، ثم نختبر الدالة القائمة.
TRIGGER_OK="$("${PSQL[@]}" -tAc "select count(*) from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = 'auth.users'::regclass and t.tgname = 'on_auth_user_created_profile' and not t.tgisinternal and t.tgenabled = 'O' and p.proname = 'create_profile_for_new_user' and p.pronamespace = 'public'::regnamespace;")"
if [ "$TRIGGER_OK" != "1" ]; then
  echo "FAIL: the auth.users registration trigger on_auth_user_created_profile must exist, be enabled, and call public.create_profile_for_new_user()"
  exit 1
fi

ROWS="$("${PSQL[@]}" -tAc "select count(*) from public.aani_founder_number_settings where id = 1;")"
if [ "$ROWS" != "1" ]; then
  echo "FAIL: expected exactly one founder number settings row (got $ROWS)"
  exit 1
fi

echo "== backup settings and clean own leftovers =="
"${PSQL[@]}" <<'SQL'
drop table if exists public.pf_concurrency_barrier;
drop table if exists public.pf_concurrency_backup;
create table public.pf_concurrency_backup as
select id, founder_numbers_enabled, last_founder_number, updated_at, updated_by
from public.aani_founder_number_settings
where id = 1;
SQL
delete_from_barrier() {
  "${PSQL[@]}" -c "delete from public.pf_concurrency_barrier;" >/dev/null
}

wait_for_barrier() {
  local expected="$1" i n
  for i in $(seq 1 250); do
    n="$("${PSQL[@]}" -tAc "select count(*) from public.pf_concurrency_barrier;")"
    if [ "$n" = "$expected" ]; then return 0; fi
    sleep 0.02
  done
  echo "FAIL: barrier timeout (expected=$expected count=$n)"
  return 1
}

session() {
  local barrier_id="$1" uid="$2" email="$3" out="$4"
  "${PSQL[@]}" -c "insert into public.pf_concurrency_barrier (id) values ('$barrier_id') on conflict do nothing;" >/dev/null
  wait_for_barrier 2 || return 1
  "${PSQL[@]}" -c "insert into auth.users (id, email) values ('$uid', '$email');" >"$out" 2>&1
}

assert_no_duplicate_numbers() {
  local dups
  dups="$("${PSQL[@]}" -tAc "select count(*) from (select founder_number from public.profiles where founder_number > 0 group by founder_number having count(*) > 1) d;")"
  if [ "$dups" != "0" ]; then
    echo "FAIL: duplicate positive founder numbers found ($dups)"
    exit 1
  fi
}

echo "== setup enabled counter from real current state (never reset to zero) =="
# لا نفترض أن العداد صفر ولا أن الجدول خالٍ: نبدأ بعد أكبر رقم موجود حتى لا
# يتصادم رقم الاختبار مع بيانات قائمة، ونستعيد القيمة الأصلية في cleanup.
"${PSQL[@]}" <<'SQL'
update public.aani_founder_number_settings s
set founder_numbers_enabled = true,
    last_founder_number = greatest(
      s.last_founder_number,
      coalesce((select max(p.founder_number) from public.profiles p where p.founder_number > 0), 0)
    ),
    updated_at = now(),
    updated_by = null
where s.id = 1;
create table public.pf_concurrency_barrier (id text primary key);
delete from public.pf_concurrency_barrier;
SQL
START="$("${PSQL[@]}" -tAc "select last_founder_number from public.aani_founder_number_settings where id = 1;" | tr -d '[:space:]')"

echo "== 1) two concurrent registrations (barrier-synchronized) =="
session a "$U1" 'pf_conc_a@test.local' "$OUT_DIR/conc_a.out" & PID_A=$!
session b "$U2" 'pf_conc_b@test.local' "$OUT_DIR/conc_b.out" & PID_B=$!
RC=0
wait "$PID_A" || RC=1
wait "$PID_B" || RC=1
if [ "$RC" != "0" ]; then
  echo "FAIL: a concurrent session errored"
  cat "$OUT_DIR"/conc_*.out
  exit 1
fi

N1="$("${PSQL[@]}" -tAc "select founder_number from public.profiles where id = '$U1';" | tr -d '[:space:]')"
N2="$("${PSQL[@]}" -tAc "select founder_number from public.profiles where id = '$U2';" | tr -d '[:space:]')"
LAST="$("${PSQL[@]}" -tAc "select last_founder_number from public.aani_founder_number_settings where id = 1;" | tr -d '[:space:]')"
echo "start=$START numbers=$N1,$N2 last=$LAST"

EXPECTED_A=$((START + 1))
EXPECTED_B=$((START + 2))
[ "$N1" != "0" ] || { echo "FAIL: first number is 0"; exit 1; }
[ "$N2" != "0" ] || { echo "FAIL: second number is 0"; exit 1; }
[ "$N1" != "$N2" ] || { echo "FAIL: duplicate numbers"; exit 1; }
[ "$LAST" = "$EXPECTED_B" ] || { echo "FAIL: expected last=$EXPECTED_B, got $LAST"; exit 1; }
SORTED="$(printf '%s\n%s\n' "$N1" "$N2" | sort -n | tr '\n' ',')"
[ "$SORTED" = "$EXPECTED_A,$EXPECTED_B," ] || { echo "FAIL: expected {$EXPECTED_A,$EXPECTED_B}, got {$SORTED}"; exit 1; }
assert_no_duplicate_numbers

echo "== 2) one concurrent session fails (duplicate auth user), the other keeps its number =="
delete_from_barrier
session c "$U3" 'pf_conc_c1@test.local' "$OUT_DIR/conc_c1.out" & PID_C1=$!
session d "$U3" 'pf_conc_c2@test.local' "$OUT_DIR/conc_c2.out" & PID_C2=$!
RC1=0; RC2=0
wait "$PID_C1" || RC1=$?
wait "$PID_C2" || RC2=$?
if [ "$RC1" = "0" ] && [ "$RC2" = "0" ]; then
  echo "FAIL: both duplicate sessions succeeded"
  exit 1
fi
if [ "$RC1" != "0" ] && [ "$RC2" != "0" ]; then
  echo "FAIL: both duplicate sessions failed"
  cat "$OUT_DIR"/conc_c*.out
  exit 1
fi
C_COUNT="$("${PSQL[@]}" -tAc "select count(*) from public.profiles where id = '$U3';" | tr -d '[:space:]')"
C_NUM="$("${PSQL[@]}" -tAc "select coalesce(max(founder_number), 0) from public.profiles where id = '$U3';" | tr -d '[:space:]')"
LAST="$("${PSQL[@]}" -tAc "select last_founder_number from public.aani_founder_number_settings where id = 1;" | tr -d '[:space:]')"
EXPECTED_C=$((START + 3))
[ "$C_COUNT" = "1" ] || { echo "FAIL: expected exactly one profile for the duplicate race (got $C_COUNT)"; exit 1; }
[ "$C_NUM" = "$EXPECTED_C" ] || { echo "FAIL: expected surviving session number $EXPECTED_C, got $C_NUM"; exit 1; }
[ "$LAST" = "$EXPECTED_C" ] || { echo "FAIL: counter lost after failed session (expected $EXPECTED_C, got $LAST)"; exit 1; }
assert_no_duplicate_numbers

echo "== 3) registration timeout leaves no profile and does not advance the counter =="
delete_from_barrier
"${PSQL[@]}" -c "begin; select founder_numbers_enabled from public.aani_founder_number_settings where id = 1 for update; select pg_sleep(5); rollback;" >/dev/null 2>&1 &
LOCK_PID=$!
LOCKED=0
for i in $(seq 1 200); do
  n="$("${PSQL[@]}" -tAc "select count(*) from pg_locks l join pg_class c on c.oid = l.relation where c.relname = 'aani_founder_number_settings' and c.relnamespace = 'public'::regnamespace and l.granted and l.mode = 'RowShareLock' and l.pid <> pg_backend_pid();" | tr -d '[:space:]')"
  if [ "$n" -ge 1 ]; then LOCKED=1; break; fi
  sleep 0.02
done
if [ "$LOCKED" != "1" ]; then
  kill "$LOCK_PID" 2>/dev/null || true
  wait "$LOCK_PID" 2>/dev/null || true
  LOCK_PID=""
  echo "FAIL: could not acquire the settings row lock for the timeout scenario"
  exit 1
fi
set +e
"${PSQL[@]}" -c "set statement_timeout = '1200ms'; insert into auth.users (id, email) values ('$U4', 'pf_conc_timeout@test.local');" >"$OUT_DIR/timeout.out" 2>&1
TRC=$?
set -e
wait "$LOCK_PID" || true
LOCK_PID=""
if [ "$TRC" = "0" ]; then
  echo "FAIL: the timed-out registration unexpectedly succeeded"
  exit 1
fi
if ! grep -qi 'statement timeout' "$OUT_DIR/timeout.out"; then
  echo "FAIL: expected a statement timeout failure"
  cat "$OUT_DIR/timeout.out"
  exit 1
fi
T_USERS="$("${PSQL[@]}" -tAc "select count(*) from auth.users where id = '$U4';" | tr -d '[:space:]')"
T_PROFILES="$("${PSQL[@]}" -tAc "select count(*) from public.profiles where id = '$U4';" | tr -d '[:space:]')"
LAST="$("${PSQL[@]}" -tAc "select last_founder_number from public.aani_founder_number_settings where id = 1;" | tr -d '[:space:]')"
[ "$T_USERS" = "0" ] || { echo "FAIL: timed-out auth user was not rolled back"; exit 1; }
[ "$T_PROFILES" = "0" ] || { echo "FAIL: timed-out profile was not rolled back"; exit 1; }
[ "$LAST" = "$EXPECTED_C" ] || { echo "FAIL: counter advanced on timeout (expected $EXPECTED_C, got $LAST)"; exit 1; }

echo "== restore original settings and clean up =="
if cleanup; then
  CLEANED_UP=1
else
  CLEANED_UP=1
  exit 1
fi
echo "PASS: concurrent registration assigned distinct numbers, failure and timeout left no duplicates or lost counter, and original state was restored"
