#!/usr/bin/env bash
# اختبار تزامن تخصيص الرقم التأسيسي: جلستان متزامنتان تُنشئان حسابين.
set -euo pipefail

DB_URL="${1:-}"
PSQL=(psql)
if [ -n "$DB_URL" ]; then PSQL+=("$DB_URL"); fi
PSQL+=(-v ON_ERROR_STOP=1 -q)

U1='c1000000-0000-0000-0000-000000000001'
U2='c1000000-0000-0000-0000-000000000002'
OUT_DIR="$(mktemp -d)"
trap 'rm -rf "$OUT_DIR"' EXIT

echo "== setup =="
"${PSQL[@]}" <<SQL
drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.create_profile_for_new_user();

update public.aani_founder_number_settings
set founder_numbers_enabled = true,
    last_founder_number = 0
where id = 1;

delete from public.profiles where id in ('$U1','$U2');
delete from auth.users where id in ('$U1','$U2');

create table if not exists public.pf_concurrency_barrier (id text primary key);
delete from public.pf_concurrency_barrier;
SQL

wait_for_barrier() {
  local i n
  for i in $(seq 1 500); do
    n="$("${PSQL[@]}" -tAc "select count(*) from public.pf_concurrency_barrier;" 2>/dev/null || echo 0)"
    if [ "$n" = "2" ]; then return 0; fi
    sleep 0.02
  done
  echo "FAIL: barrier timeout (count=$n)"
  "${PSQL[@]}" -tAc "select * from public.pf_concurrency_barrier;" || true
  return 1
}

session() {
  local id="$1" uid="$2"
  "${PSQL[@]}" -c "insert into public.pf_concurrency_barrier (id) values ('$id') on conflict do nothing;" >/dev/null
  wait_for_barrier || return 1
  "${PSQL[@]}" -c "insert into auth.users (id, email) values ('$uid', '$id@test.local');" \
    >"$OUT_DIR/conc_$id.out" 2>&1
}

echo "== two concurrent registrations (barrier-synchronized) =="
session a "$U1" & PID_A=$!
session b "$U2" & PID_B=$!
RC=0
wait "$PID_A" || RC=1
wait "$PID_B" || RC=1
if [ "$RC" != "0" ]; then echo "FAIL: a session errored"; cat "$OUT_DIR"/conc_*.out; exit 1; fi

echo "== verify =="
N1="$("${PSQL[@]}" -tAc "select founder_number from public.profiles where id = '$U1';")"
N2="$("${PSQL[@]}" -tAc "select founder_number from public.profiles where id = '$U2';")"
LAST="$("${PSQL[@]}" -tAc "select last_founder_number from public.aani_founder_number_settings where id = 1;")"
echo "numbers=$N1,$N2 last=$LAST"

FAIL=0
# Both must be non-zero and distinct.
[ "$N1" != "0" ] || { echo "FAIL: first number is 0"; FAIL=1; }
[ "$N2" != "0" ] || { echo "FAIL: second number is 0"; FAIL=1; }
[ "$N1" != "$N2" ] || { echo "FAIL: duplicate numbers"; FAIL=1; }
[ "$LAST" = "2" ] || { echo "FAIL: expected last=2, got $LAST"; FAIL=1; }

# The two numbers must be exactly 1 and 2 in some order.
SORTED="$(printf '%s\n%s\n' "$N1" "$N2" | sort -n | tr '\n' ',' )"
[ "$SORTED" = "1,2," ] || { echo "FAIL: expected {1,2}, got {$SORTED}"; FAIL=1; }

if [ "$FAIL" != "0" ]; then exit 1; fi
echo "PASS: concurrent registration assigned distinct numbers 1 and 2"