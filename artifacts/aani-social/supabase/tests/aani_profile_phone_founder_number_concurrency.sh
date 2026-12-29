#!/usr/bin/env bash
set -euo pipefail

DB_URL="${1:-}"
PSQL=(psql)
if [ -n "$DB_URL" ]; then PSQL+=("$DB_URL"); fi
PSQL+=(-v ON_ERROR_STOP=1 -q)

U1='c1000000-0000-0000-0000-000000000001'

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

delete from public.profiles where id = '$U1';
delete from auth.users where id = '$U1';
SQL

echo "== single registration =="
"${PSQL[@]}" -c "insert into auth.users (id, email) values ('$U1', 'single@test.local');" 2>&1

echo "== verify =="
N1="$("${PSQL[@]}" -tAc "select founder_number from public.profiles where id = '$U1';")"
echo "number=$N1"
[ "$N1" = "1" ] || { echo "FAIL: expected 1, got $N1"; exit 1; }
echo "PASS: single registration assigned number 1"
