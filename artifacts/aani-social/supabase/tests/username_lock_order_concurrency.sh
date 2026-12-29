#!/usr/bin/env bash
# =====================================================================
# اختبار تزامن حقيقي لترتيب الأقفال الموحّد (profiles ← advisory ← registry)
# ولمنع الجمود (Deadlock) في مسارات الاسم:
#   1) aani_claim_username بالتزامن مع REST UPDATE على الحساب نفسه (الاسم نفسه
#      واسمين مختلفين).
#   2) aani_admin_grant_premium_username بالتزامن مع REST UPDATE على الحساب
#      المستهدف نفسه: رفض آمن إن تغيّر الاسم قبل قفل الحساب، أو منح ناجح تتبعه
#      كتابة REST باتساق كامل.
#   3) مطالبتان متزامنتان لنفس الحساب.
#   4) تغيير اسم الحساب بالتزامن مع حذف مالك اسم مميز.
# وتُكرَّر السيناريوهات لاكتشاف أي انعكاس في ترتيب الأقفال، مع فشل مباشر عند
# أي SQLSTATE 40P01 أو Deadlock (بلا إعادة محاولة وبلا إخفاء للخطأ).
#
# الاستخدام:
#   supabase/tests/username_lock_order_concurrency.sh <database_url>
# أو عبر متغيرات PG* (PGDATABASE=...). يُشغَّل بعد اختبار SQL على القاعدة نفسها.
# =====================================================================
set -euo pipefail

DB_URL="${1:-}"
PSQL=(psql)
if [ -n "$DB_URL" ]; then PSQL+=( "$DB_URL" ); fi
PSQL+=( -v ON_ERROR_STOP=1 -q )

ADMIN='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
CLAIM_USER='d1d1d1d1-0000-4000-8000-000000000001'
GRANT_TARGET='d2d2d2d2-0000-4000-8000-000000000002'
TWO_CLAIM_USER='d3d3d3d3-0000-4000-8000-000000000003'
DELETE_OWNER='d4d4d4d4-0000-4000-8000-000000000004'

CLAIM_BASE='racelock_claim_base'
CLAIM_NAME='racelock_claim_one'
CLAIM_OTHER='racelock_claim_other'
GRANT_BASE='racelock_grant_target'
GRANT_MOVED='racelock_grant_moved'
TWO_BASE='racelock_two_base'
TWO_A='racelock_two_a'
TWO_B='racelock_two_b'
DELETE_BASE='racelock_del_owner'
DELETE_RENAMED='racelock_del_renamed'
GRANT_PREMIUM='k'
DELETE_PREMIUM='j'

ITER_MAIN=8
ITER_GRANT=6
OUT_DIR="$(mktemp -d)"
trap 'rm -rf "$OUT_DIR"' EXIT
FAIL=0
FAIL_LOG="$OUT_DIR/failures.txt"
: > "$FAIL_LOG"

q() { "${PSQL[@]}" -tAc "$1" | tr -d '[:space:]'; }

record_fail() {
  echo "FAIL: $1"
  echo "FAIL: $1" >> "$FAIL_LOG"
  FAIL=1
}

assert_eq() {
  local actual="$1" expected="$2" label="$3"
  if [ "$actual" != "$expected" ]; then
    record_fail "$label (expected '$expected', got '$actual')"
  fi
}

assert_no_deadlock() {
  local label="$1"
  local hits
  hits="$(grep -l -i -E 'deadlock|40P01' "$OUT_DIR"/*.out 2>/dev/null || true)"
  if [ -n "$hits" ]; then
    record_fail "$label detected a deadlock / 40P01: $(grep -i -E 'deadlock|40P01' $hits | tr '\n' ' ')"
  fi
}

clear_outputs() {
  rm -f "$OUT_DIR"/*.out "$OUT_DIR"/*.rc 2>/dev/null || true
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
  barrier_wait || { echo "99" > "${OUT_DIR}/$id.out.rc"; return 1; }
}

read_rc() { cat "$OUT_DIR/$1.out.rc" 2>/dev/null || echo "missing"; }

reset_all() {
  "${PSQL[@]}" <<SQL
delete from public.aani_username_test_barrier;
update public.username_registry
set state = 'reserved', user_id = null, reserved_until = null,
    actor_id = null, actor_kind = 'system', reason = 'premium username reserved'
where username in ('$GRANT_PREMIUM', '$DELETE_PREMIUM');
delete from auth.users where id in
  ('$CLAIM_USER', '$GRANT_TARGET', '$TWO_CLAIM_USER', '$DELETE_OWNER');
delete from public.username_registry
where lower(username) like 'racelock\_%';
delete from public.username_registry_audit
where username in ('$GRANT_PREMIUM', '$DELETE_PREMIUM')
   or lower(username) like 'racelock\_%';
delete from public.aani_admin_audit_log
where ref_id in ('$GRANT_PREMIUM', '$DELETE_PREMIUM')
   or lower(ref_id) like 'racelock\_%';
insert into auth.users (id, email) values
  ('$CLAIM_USER', 'racelock_claim@example.com'),
  ('$GRANT_TARGET', 'racelock_grant@example.com'),
  ('$TWO_CLAIM_USER', 'racelock_two@example.com'),
  ('$DELETE_OWNER', 'racelock_del@example.com');
insert into public.profiles (id, username, full_name) values
  ('$CLAIM_USER', '$CLAIM_BASE', 'Race Lock Claim'),
  ('$GRANT_TARGET', '$GRANT_BASE', 'Race Lock Grant Target'),
  ('$TWO_CLAIM_USER', '$TWO_BASE', 'Race Lock Two Claims'),
  ('$DELETE_OWNER', '$DELETE_BASE', 'Race Lock Delete Owner');
SQL
}

claim_session() {
  local id="$1" user="$2" raw_name="$3"
  barrier_enter "$id" || return 0
  local rc=0
  "${PSQL[@]}" -c "
    select set_config('request.jwt.claim.sub', '$user', false);
    set role authenticated;
    select public.aani_claim_username('$raw_name');
    select pg_sleep(0.5);
  " >"$OUT_DIR/$id.out" 2>&1 || rc=$?
  echo "$rc" > "$OUT_DIR/$id.out.rc"
}

rest_session() {
  local id="$1" user="$2" raw_name="$3"
  barrier_enter "$id" || return 0
  local rc=0
  "${PSQL[@]}" -c "
    select set_config('request.jwt.claim.sub', '$user', false);
    set role authenticated;
    update public.profiles set username = '$raw_name' where id = '$user';
    select pg_sleep(0.5);
  " >"$OUT_DIR/$id.out" 2>&1 || rc=$?
  echo "$rc" > "$OUT_DIR/$id.out.rc"
}

rest_delayed_session() {
  local id="$1" user="$2" raw_name="$3" delay="$4"
  barrier_enter "$id" || return 0
  local rc=0
  "${PSQL[@]}" -c "
    select set_config('request.jwt.claim.sub', '$user', false);
    set role authenticated;
    select pg_sleep($delay);
    update public.profiles set username = '$raw_name' where id = '$user';
    select pg_sleep(0.5);
  " >"$OUT_DIR/$id.out" 2>&1 || rc=$?
  echo "$rc" > "$OUT_DIR/$id.out.rc"
}

grant_session() {
  local id="$1" premium="$2" target_username="$3"
  barrier_enter "$id" || return 0
  local rc=0
  "${PSQL[@]}" -c "
    select set_config('request.jwt.claim.sub', '$ADMIN', false);
    set role authenticated;
    select public.aani_admin_grant_premium_username('$premium', '$target_username')::text;
    select pg_sleep(0.5);
  " >"$OUT_DIR/$id.out" 2>&1 || rc=$?
  echo "$rc" > "$OUT_DIR/$id.out.rc"
}

grant_delayed_session() {
  local id="$1" premium="$2" target_username="$3" delay="$4"
  barrier_enter "$id" || return 0
  local rc=0
  "${PSQL[@]}" -c "
    select set_config('request.jwt.claim.sub', '$ADMIN', false);
    set role authenticated;
    select pg_sleep($delay);
    select public.aani_admin_grant_premium_username('$premium', '$target_username')::text;
    select pg_sleep(0.5);
  " >"$OUT_DIR/$id.out" 2>&1 || rc=$?
  echo "$rc" > "$OUT_DIR/$id.out.rc"
}

delete_session() {
  local id="$1" user="$2"
  barrier_enter "$id" || return 0
  local rc=0
  "${PSQL[@]}" -c "
    delete from auth.users where id = '$user';
    select pg_sleep(0.5);
  " >"$OUT_DIR/$id.out" 2>&1 || rc=$?
  echo "$rc" > "$OUT_DIR/$id.out.rc"
}

# ——— الحالة 1أ: المطالبة وتحديث REST على الحساب نفسه للاسم نفسه ———
run_claim_vs_rest_same_name() {
  local i label="claim_vs_rest_same_name#$i"
  clear_outputs
  reset_all
  claim_session claim "$CLAIM_USER" "$CLAIM_NAME" &
  local pid_a=$!
  rest_session rest "$CLAIM_USER" "$CLAIM_NAME" &
  local pid_b=$!
  wait "$pid_a" || true
  wait "$pid_b" || true
  echo "== case 1a ($label): claim vs REST on the same account and name =="
  cat "$OUT_DIR/claim.out" "$OUT_DIR/rest.out"

  assert_eq "$(read_rc claim)" "0" "$label claim session must succeed"
  assert_eq "$(read_rc rest)" "0" "$label REST session must succeed"
  assert_no_deadlock "$label"
  assert_eq "$(q "select username from public.profiles where id = '$CLAIM_USER';")" "$CLAIM_NAME" \
    "$label final profile must hold the claimed name"
  assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') from public.username_registry where username = '$CLAIM_NAME';")" \
    "claimed:$CLAIM_USER" "$label registry must be claimed by the account"
  assert_eq "$(q "select count(*) from public.username_registry where username = '$CLAIM_NAME';")" "1" \
    "$label one registry row only"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$CLAIM_NAME' and new_state = 'claimed' and new_user_id = '$CLAIM_USER';")" "1" \
    "$label exactly one claim audit"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$CLAIM_NAME' and new_state = 'available';")" "0" \
    "$label the final name must not be released"
}

# ——— الحالة 1ب: المطالبة وتحديث REST على الحساب نفسه لاسمين مختلفين ———
run_claim_vs_rest_two_names() {
  local i label="claim_vs_rest_two_names#$i"
  clear_outputs
  reset_all
  claim_session claim "$CLAIM_USER" "$CLAIM_NAME" &
  local pid_a=$!
  rest_session rest "$CLAIM_USER" "$CLAIM_OTHER" &
  local pid_b=$!
  wait "$pid_a" || true
  wait "$pid_b" || true
  echo "== case 1b ($label): claim vs REST on the same account, different names =="
  cat "$OUT_DIR/claim.out" "$OUT_DIR/rest.out"

  assert_eq "$(read_rc claim)" "0" "$label claim session must succeed"
  assert_eq "$(read_rc rest)" "0" "$label REST session must succeed"
  assert_no_deadlock "$label"

  local final_name other_name
  final_name="$(q "select username from public.profiles where id = '$CLAIM_USER';")"
  if [ "$final_name" = "$CLAIM_NAME" ]; then
    other_name="$CLAIM_OTHER"
  elif [ "$final_name" = "$CLAIM_OTHER" ]; then
    other_name="$CLAIM_NAME"
  else
    echo "FAIL: $label final profile has unexpected name '$final_name'"
    FAIL=1
    return 0
  fi

  assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') from public.username_registry where username = '$final_name';")" \
    "claimed:$CLAIM_USER" "$label final name registry must be claimed by the account"
  assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') from public.username_registry where username = '$other_name';")" \
    "available:" "$label the earlier name must be released to available"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$CLAIM_NAME' and new_state = 'claimed' and new_user_id = '$CLAIM_USER';")" "1" \
    "$label claim A audited once"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$CLAIM_OTHER' and new_state = 'claimed' and new_user_id = '$CLAIM_USER';")" "1" \
    "$label claim B audited once"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$other_name' and new_state = 'available' and previous_user_id = '$CLAIM_USER';")" "1" \
    "$label only the earlier name has one release audit"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$final_name' and new_state = 'available';")" "0" \
    "$label the final name is not released"
}

# ——— الحالة 2أ: REST يغيّر الاسم قبل أن يقفل grant الحساب ———
run_rest_before_grant() {
  local i label="rest_before_grant#$i"
  clear_outputs
  reset_all
  rest_session rest "$GRANT_TARGET" "$GRANT_MOVED" &
  local pid_a=$!
  grant_delayed_session grant "$GRANT_PREMIUM" "$GRANT_BASE" 0.3 &
  local pid_b=$!
  wait "$pid_a" || true
  wait "$pid_b" || true
  echo "== case 2a ($label): REST changes the target name before the grant locks it =="
  cat "$OUT_DIR/rest.out" "$OUT_DIR/grant.out"

  assert_eq "$(read_rc rest)" "0" "$label REST session must succeed"
  assert_eq "$(read_rc grant)" "0" "$label grant session must return a safe refusal, not an error"
  assert_no_deadlock "$label"
  assert_eq "$(q "select username from public.profiles where id = '$GRANT_TARGET';")" "$GRANT_MOVED" \
    "$label the profile keeps the REST name"
  assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') || ':' || coalesce(reserved_until::text, '') from public.username_registry where username = '$GRANT_PREMIUM';")" \
    "reserved::" "$label the premium name stays permanently reserved"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$GRANT_PREMIUM' and new_state = 'claimed';")" "0" \
    "$label a refused grant writes no claim audit"
  assert_eq "$(q "select count(*) from public.aani_admin_audit_log where action = 'grant_premium_username' and ref_id = '$GRANT_PREMIUM' and result = 'ok';")" "0" \
    "$label a refused grant writes no admin audit"
  assert_eq "$(q "select count(*) from public.aani_username_grant_context;")" "0" \
    "$label a refused grant must not leave a grant context row"

  local grant_line
  grant_line="$(grep -m1 '"ok"' "$OUT_DIR/grant.out" 2>/dev/null || true)"
  if ! printf '%s' "$grant_line" | grep -q '"ok": false'; then
    echo "FAIL: $label grant must be refused with ok:false (got: $grant_line)"
    FAIL=1
  fi
  if ! printf '%s' "$grant_line" | grep -q 'تغيّر'; then
    echo "FAIL: $label grant must refuse because the target username changed (got: $grant_line)"
    FAIL=1
  fi
  if printf '%s' "$grant_line" | grep -q -E "$GRANT_TARGET|@|example\.com"; then
    echo "FAIL: $label refusal leaked an internal identifier or email (got: $grant_line)"
    FAIL=1
  fi
}

# ——— الحالة 2ب: grant يقفل الحساب أولاً ثم يتبعه REST ———
run_grant_before_rest() {
  local i label="grant_before_rest#$i"
  clear_outputs
  reset_all
  rest_delayed_session rest "$GRANT_TARGET" "$GRANT_MOVED" 0.4 &
  local pid_a=$!
  grant_session grant "$GRANT_PREMIUM" "$GRANT_BASE" &
  local pid_b=$!
  wait "$pid_a" || true
  wait "$pid_b" || true
  echo "== case 2b ($label): the grant locks the target first, then REST follows =="
  cat "$OUT_DIR/rest.out" "$OUT_DIR/grant.out"

  assert_eq "$(read_rc rest)" "0" "$label REST session must succeed after the grant"
  assert_eq "$(read_rc grant)" "0" "$label grant session must succeed"
  assert_no_deadlock "$label"

  local grant_line
  grant_line="$(grep -m1 '"ok"' "$OUT_DIR/grant.out" 2>/dev/null || true)"
  if ! printf '%s' "$grant_line" | grep -q '"ok": true'; then
    echo "FAIL: $label grant must succeed when it locks the target first (got: $grant_line)"
    FAIL=1
  fi
  if ! printf '%s' "$grant_line" | grep -q '"changed": true'; then
    echo "FAIL: $label grant must report changed:true (got: $grant_line)"
    FAIL=1
  fi

  assert_eq "$(q "select username from public.profiles where id = '$GRANT_TARGET';")" "$GRANT_MOVED" \
    "$label the profile ends at the REST name"
  assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') || ':' || coalesce(reserved_until::text, '') from public.username_registry where username = '$GRANT_PREMIUM';")" \
    "reserved::" "$label the premium name returns to permanent reserved after the rename"
  assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') from public.username_registry where username = '$GRANT_MOVED';")" \
    "claimed:$GRANT_TARGET" "$label the REST name is claimed by the account"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$GRANT_PREMIUM' and new_state = 'claimed' and new_user_id = '$GRANT_TARGET' and actor_kind = 'admin';")" "1" \
    "$label the grant claim is audited once as admin"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$GRANT_PREMIUM' and new_state = 'reserved' and previous_user_id = '$GRANT_TARGET' and reason like 'username released by rename%';")" "1" \
    "$label the premium release by rename is audited once"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$GRANT_MOVED' and new_state = 'claimed' and new_user_id = '$GRANT_TARGET';")" "1" \
    "$label the REST claim is audited once"
  assert_eq "$(q "select count(*) from public.aani_admin_audit_log where action = 'grant_premium_username' and ref_id = '$GRANT_PREMIUM' and result = 'ok';")" "1" \
    "$label exactly one admin grant audit"
  assert_eq "$(q "select count(*) from public.aani_username_grant_context;")" "0" \
    "$label the grant must clear its context row"
}

# ——— الحالة 3: مطالبتان متزامنتان لنفس الحساب ———
run_two_claims_same_account() {
  local i label="two_claims_same_account#$i"
  clear_outputs
  reset_all
  claim_session claim_one "$TWO_CLAIM_USER" "$TWO_A" &
  local pid_a=$!
  claim_session claim_two "$TWO_CLAIM_USER" "$TWO_B" &
  local pid_b=$!
  wait "$pid_a" || true
  wait "$pid_b" || true
  echo "== case 3 ($label): two concurrent claims on the same account =="
  cat "$OUT_DIR/claim_one.out" "$OUT_DIR/claim_two.out"

  assert_eq "$(read_rc claim_one)" "0" "$label first claim session must succeed"
  assert_eq "$(read_rc claim_two)" "0" "$label second claim session must succeed"
  assert_no_deadlock "$label"

  local final_name other_name
  final_name="$(q "select username from public.profiles where id = '$TWO_CLAIM_USER';")"
  if [ "$final_name" = "$TWO_A" ]; then
    other_name="$TWO_B"
  elif [ "$final_name" = "$TWO_B" ]; then
    other_name="$TWO_A"
  else
    echo "FAIL: $label final profile has unexpected name '$final_name'"
    FAIL=1
    return 0
  fi

  assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') from public.username_registry where username = '$final_name';")" \
    "claimed:$TWO_CLAIM_USER" "$label final name registry must be claimed by the account"
  assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') from public.username_registry where username = '$other_name';")" \
    "available:" "$label the earlier name must be released to available"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$TWO_A' and new_state = 'claimed' and new_user_id = '$TWO_CLAIM_USER';")" "1" \
    "$label claim A audited once"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$TWO_B' and new_state = 'claimed' and new_user_id = '$TWO_CLAIM_USER';")" "1" \
    "$label claim B audited once"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$other_name' and new_state = 'available' and previous_user_id = '$TWO_CLAIM_USER';")" "1" \
    "$label only the earlier name has one release audit"
}

# ——— الحالة 4: تغيير اسم المالك بالتزامن مع حذف حسابه (اسم مميز) ———
run_rename_vs_delete_premium_owner() {
  local i label="rename_vs_delete_premium_owner#$i"
  clear_outputs
  reset_all
  "${PSQL[@]}" -c "
    select set_config('request.jwt.claim.sub', '$ADMIN', false);
    set role authenticated;
    select public.aani_admin_grant_premium_username('$DELETE_PREMIUM', '$DELETE_BASE')::text;
  " >/dev/null
  local grant_state
  grant_state="$(q "select state || ':' || coalesce(user_id::text, '') from public.username_registry where username = '$DELETE_PREMIUM';")"
  assert_eq "$grant_state" "claimed:$DELETE_OWNER" "$label setup must grant the premium name to the owner"

  rest_session rename "$DELETE_OWNER" "$DELETE_RENAMED" &
  local pid_a=$!
  delete_session delete "$DELETE_OWNER" &
  local pid_b=$!
  wait "$pid_a" || true
  wait "$pid_b" || true
  echo "== case 4 ($label): rename of a premium owner vs deletion of the account =="
  cat "$OUT_DIR/rename.out" "$OUT_DIR/delete.out"

  assert_eq "$(read_rc rename)" "0" "$label rename session must not error"
  assert_eq "$(read_rc delete)" "0" "$label delete session must not error"
  assert_no_deadlock "$label"
  assert_eq "$(q "select count(*) from public.profiles where id = '$DELETE_OWNER';")" "0" \
    "$label the account profile must be deleted"
  assert_eq "$(q "select count(*) from auth.users where id = '$DELETE_OWNER';")" "0" \
    "$label the auth user must be deleted"
  assert_eq "$(q "select state || ':' || coalesce(user_id::text, '') || ':' || coalesce(reserved_until::text, '') from public.username_registry where username = '$DELETE_PREMIUM';")" \
    "reserved::" "$label the premium name must stay permanently reserved"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$DELETE_PREMIUM' and new_state = 'claimed' and new_user_id = '$DELETE_OWNER';")" "1" \
    "$label the setup grant claim audit exists once"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$DELETE_PREMIUM' and new_state = 'reserved' and previous_user_id = '$DELETE_OWNER' and (reason like 'username released by rename%' or reason like '%retained%');")" "1" \
    "$label exactly one premium release/retention audit"
  assert_eq "$(q "select count(*) from public.username_registry_audit where username = '$DELETE_PREMIUM' and new_state = 'reserved';")" "1" \
    "$label no duplicate reserved audit rows for the premium name"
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

for i in $(seq 1 "$ITER_MAIN"); do
  run_claim_vs_rest_same_name "$i"
  run_claim_vs_rest_two_names "$i"
  run_two_claims_same_account "$i"
  run_rename_vs_delete_premium_owner "$i"
done

for i in $(seq 1 "$ITER_GRANT"); do
  run_rest_before_grant "$i"
  run_grant_before_rest "$i"
done

if [ "$FAIL" != "0" ]; then
  echo "---- failure summary ----"
  cat "$FAIL_LOG"
  echo "FAIL: lock-order concurrency assertions failed (no retries were used)"
  exit 1
fi
echo "PASS: lock order (profiles, advisory, registry) holds with no deadlock across claim, REST, grant, rename and delete"
