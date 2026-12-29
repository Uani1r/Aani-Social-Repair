#!/usr/bin/env bash
# =====================================================================
# اختبار تزامن حقيقي بين المطالبة العادية (aani_claim_username)، وتحديث
# profiles.username المباشر (REST عبر الحارس والمزامنة)، والحجز اليدوي
# الإداري (aani_admin_reserve_username) — على الاسم المطبَّع نفسه.
#
# الحالات (وتُعاد بأشكال إدخال مختلفة: أحرف كبيرة و@ ومسافات):
#   1) مستخدم عادي يطالب باسم غير موجود في registry بالتوازي مع حجز المسؤول
#      الاسم نفسه يدوياً: يجب أن يفوز واحد فقط، والحالة النهائية claimed أو
#      reserved وفق الفائز، ولا يكتب الخاسر فوق الفائز ولا يترك أثراً جزئياً.
#   2) تحديث مباشر لـprofiles.username عبر REST بالتوازي مع حجز المسؤول:
#      يجب أن يفوز واحد فقط.
#   3) مطالبتان عاديتان متزامنتان لاسم غير موجود في registry: مستخدم واحد فقط
#      يحصل على الاسم.
#
# الاستخدام:
#   supabase/tests/username_claim_reserve_concurrency.sh <database_url>
# أو عبر متغيرات PG* (PGDATABASE=...). يُشغَّل بعد اختبار SQL على القاعدة نفسها.
# =====================================================================
set -euo pipefail

DB_URL="${1:-}"
PSQL=(psql)
if [ -n "$DB_URL" ]; then PSQL+=( "$DB_URL" ); fi
PSQL+=( -v ON_ERROR_STOP=1 -q )

ADMIN='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
USER_ONE='a1a1a1a1-0000-4000-8000-000000000001'
USER_TWO='a1a1a1a1-0000-4000-8000-000000000002'
BASE_ONE='race_base_one'
BASE_TWO='race_base_two'
OUT_DIR="$(mktemp -d)"
trap 'rm -rf "$OUT_DIR"' EXIT
FAIL=0

q() { "${PSQL[@]}" -tAc "$1" | tr -d '[:space:]'; }

assert_eq() {
  local actual="$1" expected="$2" label="$3"
  if [ "$actual" != "$expected" ]; then
    echo "FAIL: $label (expected '$expected', got '$actual')"
    FAIL=1
  fi
}

# إعادة حسابي الاختبار (والأسماء الاختبارية وحدها) إلى حالة نظيفة قبل كل سيناريو.
reset_race() {
  "${PSQL[@]}" <<SQL
delete from public.username_registry_audit where username like 'race\_%' or username like 'RACE\_%';
delete from public.aani_admin_audit_log where ref_id like 'race\_%' or ref_id like 'RACE\_%';
delete from public.aani_username_test_barrier;
delete from auth.users where id in ('$USER_ONE', '$USER_TWO');
delete from public.username_registry where lower(username) like 'race\_%';
insert into auth.users (id, email) values
  ('$USER_ONE', 'race1@example.com'),
  ('$USER_TWO', 'race2@example.com')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name) values
  ('$USER_ONE', '$BASE_ONE', 'Race One'),
  ('$USER_TWO', '$BASE_TWO', 'Race Two')
on conflict (id) do nothing;
SQL
}

barrier_wait() {
  local i n
  for i in $(seq 1 250); do
    n="$(q "select count(*) from public.aani_username_test_barrier;")"
    if [ "$n" = "2" ]; then return 0; fi
    sleep 0.02
  done
  echo "FAIL: barrier timeout (count=$n)"
  return 1
}

barrier_enter() {
  local id="$1"
  q "insert into public.aani_username_test_barrier (id) values ('$id') on conflict do nothing;" >/dev/null
  barrier_wait || { echo "99" > "${OUT_DIR}/$id.rc"; return 1; }
}

claim_session() {
  local id="$1" user="$2" raw_name="$3"
  local out="$OUT_DIR/$id.out"
  barrier_enter "$id" || return 0
  local rc=0
  "${PSQL[@]}" -c "
    select set_config('request.jwt.claim.sub', '$user', false);
    set role authenticated;
    select public.aani_claim_username('$raw_name');
    select pg_sleep(0.5);
  " >"$out" 2>&1 || rc=$?
  echo "$rc" > "$out.rc"
}

rest_session() {
  local id="$1" user="$2" raw_name="$3"
  local out="$OUT_DIR/$id.out"
  barrier_enter "$id" || return 0
  local rc=0
  "${PSQL[@]}" -c "
    select set_config('request.jwt.claim.sub', '$user', false);
    set role authenticated;
    update public.profiles set username = '$raw_name' where id = '$user';
    select pg_sleep(0.5);
  " >"$out" 2>&1 || rc=$?
  echo "$rc" > "$out.rc"
}

reserve_session() {
  local id="$1" raw_name="$2"
  local out="$OUT_DIR/$id.out"
  barrier_enter "$id" || return 0
  local rc=0
  "${PSQL[@]}" -c "
    select set_config('request.jwt.claim.sub', '$ADMIN', false);
    set role authenticated;
    select public.aani_admin_reserve_username('$raw_name')::text;
    select pg_sleep(0.5);
  " >"$out" 2>&1 || rc=$?
  echo "$rc" > "$out.rc"
}

read_rc() { cat "$OUT_DIR/$1.out.rc" 2>/dev/null || echo "missing"; }

# ——— الحالة 1: مطالبة عادية ضد حجز إداري لنفس الاسم غير الموجود في السجل ———
run_claim_vs_reserve() {
  local label="$1" name="$2" claim_input="$3" reserve_input="$4"
  echo "== case 1 ($label): claim vs admin reserve on '$name' =="
  reset_race
  claim_session claim "$USER_ONE" "$claim_input" &
  local pid_a=$!
  reserve_session reserve "$reserve_input" &
  local pid_b=$!
  wait "$pid_a" || true
  wait "$pid_b" || true

  local claim_rc reserve_rc reserve_ok
  claim_rc="$(read_rc claim)"
  reserve_rc="$(read_rc reserve)"
  reserve_ok="$(grep -c -- '"ok": true' "$OUT_DIR/reserve.out" 2>/dev/null || true)"
  echo "claim_rc=$claim_rc reserve_rc=$reserve_rc reserve_ok=$reserve_ok"
  cat "$OUT_DIR/claim.out" "$OUT_DIR/reserve.out"

  assert_eq "$reserve_rc" "0" "case1($label) reserve session must not error"
  if [ "$claim_rc" = "0" ]; then
    assert_eq "$reserve_ok" "0" "case1($label) claim won so reserve must be refused"
    assert_eq "$(q "select username from public.profiles where id = '$USER_ONE';")" "$name" \
      "case1($label) winner profile must hold the name"
    assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') from public.username_registry where username = '$name';")" \
      "claimed:$USER_ONE" "case1($label) registry must be claimed by the claimant"
    assert_eq "$(q "select count(*) from public.username_registry where username = '$name';")" "1" \
      "case1($label) one registry row only"
    assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$name' and new_state = 'claimed' and new_user_id = '$USER_ONE';")" "1" \
      "case1($label) exactly one claim audit"
    assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$name' and new_state = 'reserved';")" "0" \
      "case1($label) losing reserve must not write a reserve audit"
    assert_eq "$(q "select count(*) from public.aani_admin_audit_log where action = 'reserve_username' and ref_id = '$name' and result = 'ok';")" "0" \
      "case1($label) losing reserve must not write an admin audit"
  else
    assert_eq "$reserve_ok" "1" "case1($label) claim failed so reserve must be the single winner"
    assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') || ':' || coalesce(reserved_until::text, '') from public.username_registry where username = '$name';")" \
      "reserved:::" "case1($label) registry must be a permanent reserved row"
    assert_eq "$(q "select username from public.profiles where id = '$USER_ONE';")" "$BASE_ONE" \
      "case1($label) losing claimant profile must stay unchanged"
    assert_eq "$(q "select count(*) from public.profiles where username = '$name';")" "0" \
      "case1($label) losing claimant must not leave a profile with the name"
    assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$name' and new_state = 'claimed';")" "0" \
      "case1($label) losing claim must not write a claim audit"
    assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$name' and new_state = 'reserved';")" "1" \
      "case1($label) exactly one reserve audit"
  fi
}

# ——— الحالة 2: تحديث REST مباشر لـprofiles.username ضد حجز إداري ———
run_rest_vs_reserve() {
  local label="$1" name="$2" rest_input="$3" reserve_input="$4"
  echo "== case 2 ($label): REST update vs admin reserve on '$name' =="
  reset_race
  rest_session rest "$USER_ONE" "$rest_input" &
  local pid_a=$!
  reserve_session reserve "$reserve_input" &
  local pid_b=$!
  wait "$pid_a" || true
  wait "$pid_b" || true

  local rest_rc reserve_rc reserve_ok
  rest_rc="$(read_rc rest)"
  reserve_rc="$(read_rc reserve)"
  reserve_ok="$(grep -c -- '"ok": true' "$OUT_DIR/reserve.out" 2>/dev/null || true)"
  echo "rest_rc=$rest_rc reserve_rc=$reserve_rc reserve_ok=$reserve_ok"
  cat "$OUT_DIR/rest.out" "$OUT_DIR/reserve.out"

  assert_eq "$reserve_rc" "0" "case2($label) reserve session must not error"
  if [ "$rest_rc" = "0" ]; then
    assert_eq "$reserve_ok" "0" "case2($label) REST won so reserve must be refused"
    assert_eq "$(q "select username from public.profiles where id = '$USER_ONE';")" "$name" \
      "case2($label) winning REST update must hold the name"
    assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') from public.username_registry where username = '$name';")" \
      "claimed:$USER_ONE" "case2($label) registry must be claimed by the REST writer"
    assert_eq "$(q "select count(*) from public.username_registry where username = '$name';")" "1" \
      "case2($label) one registry row only"
    assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$name' and new_state = 'claimed' and new_user_id = '$USER_ONE';")" "1" \
      "case2($label) exactly one claim audit for the REST write"
    assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$name' and new_state = 'reserved';")" "0" \
      "case2($label) losing reserve must not write a reserve audit"
  else
    assert_eq "$reserve_ok" "1" "case2($label) REST failed so reserve must be the single winner"
    assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') || ':' || coalesce(reserved_until::text, '') from public.username_registry where username = '$name';")" \
      "reserved:::" "case2($label) registry must be a permanent reserved row"
    assert_eq "$(q "select username from public.profiles where id = '$USER_ONE';")" "$BASE_ONE" \
      "case2($label) losing REST update must leave the profile unchanged"
    assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$name' and new_state = 'claimed';")" "0" \
      "case2($label) losing REST update must not write a claim audit"
    assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$name' and new_state = 'reserved';")" "1" \
      "case2($label) exactly one reserve audit"
  fi
}

# ——— الحالة 3: مطالبتان عاديتان متزامنتان لاسم غير موجود في السجل ———
run_claim_vs_claim() {
  local label="$1" name="$2" input_one="$3" input_two="$4"
  echo "== case 3 ($label): two normal claims on '$name' =="
  reset_race
  claim_session claim_one "$USER_ONE" "$input_one" &
  local pid_a=$!
  claim_session claim_two "$USER_TWO" "$input_two" &
  local pid_b=$!
  wait "$pid_a" || true
  wait "$pid_b" || true

  local rc_one rc_two
  rc_one="$(read_rc claim_one)"
  rc_two="$(read_rc claim_two)"
  echo "claim_one_rc=$rc_one claim_two_rc=$rc_two"
  cat "$OUT_DIR/claim_one.out" "$OUT_DIR/claim_two.out"

  local winner loser winner_base loser_base
  if [ "$rc_one" = "0" ] && [ "$rc_two" != "0" ]; then
    winner="$USER_ONE"; loser="$USER_TWO"; winner_base="$BASE_ONE"; loser_base="$BASE_TWO"
  elif [ "$rc_two" = "0" ] && [ "$rc_one" != "0" ]; then
    winner="$USER_TWO"; loser="$USER_ONE"; winner_base="$BASE_TWO"; loser_base="$BASE_ONE"
  else
    echo "FAIL: case3($label) exactly one claim must win (got rc $rc_one and $rc_two)"
    FAIL=1
    return 0
  fi

  assert_eq "$(q "select username from public.profiles where id = '$winner';")" "$name" \
    "case3($label) winner profile must hold the name"
  assert_eq "$(q "select username from public.profiles where id = '$loser';")" "$loser_base" \
    "case3($label) loser profile must stay unchanged"
  assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') from public.username_registry where username = '$name';")" \
    "claimed:$winner" "case3($label) registry must be claimed by the single winner"
  assert_eq "$(q "select count(*) from public.username_registry where username = '$name';")" "1" \
    "case3($label) one registry row only"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$name' and new_state = 'claimed';")" "1" \
    "case3($label) exactly one claim audit"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$name' and new_state = 'claimed' and new_user_id = '$winner';")" "1" \
    "case3($label) the single claim audit must belong to the winner"
}

echo "== prepare =="
"${PSQL[@]}" <<SQL
insert into auth.users (id, email) values ('$ADMIN', 'admin@example.com')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name) values
  ('$ADMIN', 'adminuser', 'Admin Account')
on conflict (id) do nothing;
insert into public.aani_admin_accounts (user_id, capability) values
  ('$ADMIN', 'admin')
on conflict (user_id) do update set capability = excluded.capability;
create table if not exists public.aani_username_test_barrier (id text primary key);
SQL

run_claim_vs_reserve plain 'race_claim_one' 'race_claim_one' 'race_claim_one'
run_claim_vs_reserve normalized 'race_claim_mix' '  Race_Claim_Mix  ' '@RACE_CLAIM_MIX'

run_rest_vs_reserve plain 'race_rest_one' 'race_rest_one' 'race_rest_one'
run_rest_vs_reserve normalized 'race_rest_mix' ' @RACE_REST_MIX ' 'Race_Rest_Mix'

run_claim_vs_claim plain 'race_two_one' 'race_two_one' 'race_two_one'
run_claim_vs_claim normalized 'race_two_mix' '@Race_Two_Mix' '  race_two_mix  '

if [ "$FAIL" != "0" ]; then
  echo "FAIL: claim / REST / reserve concurrency assertions failed"
  exit 1
fi
echo "PASS: claim, REST update and manual reserve are serialized on the normalized username"
