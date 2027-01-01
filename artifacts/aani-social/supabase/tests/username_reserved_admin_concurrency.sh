#!/usr/bin/env bash
# =====================================================================
# اختبار تزامن حقيقي لمنح الأسماء المميزة وحجزها اليدوي: جلستان مسؤولان
# تنفّذان في اللحظة نفسها عبر حاجز (barrier) وتتداخلان فعلياً.
#
# يتحقق (ويفشل عند أي إخلال):
#   * منح الاسم المميز نفسه لحسابين متزامنين: واحدة فقط تنجح، والأخرى تُرفض.
#   * حجز الاسم اليدوي نفسه من مسؤولين متزامنين: واحدة فقط تنجح، صف واحد،
#     وسطر تدقيق واحد (لا تكرار ولا سجل جزئي).
#
# الاستخدام:
#   supabase/tests/username_reserved_admin_concurrency.sh <database_url>
# أو عبر متغيرات PG* (PGDATABASE=...). يُشغَّل بعد اختبار SQL على القاعدة نفسها.
# =====================================================================
set -euo pipefail

DB_URL="${1:-}"
PSQL=(psql)
if [ -n "$DB_URL" ]; then PSQL+=( "$DB_URL" ); fi
PSQL+=( -v ON_ERROR_STOP=1 -q )

ADMIN_ONE='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
ADMIN_TWO='bbbbbbbb-bbbb-4bbb-8bbb-000000000002'
OUT_DIR="$(mktemp -d)"
trap 'rm -rf "$OUT_DIR"' EXIT

echo "== reset =="
"${PSQL[@]}" <<SQL
insert into auth.users (id, email) values
  ('$ADMIN_TWO', 'admin2@example.com')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name) values
  ('$ADMIN_TWO', 'admin_two', 'Admin Two')
on conflict (id) do nothing;
insert into public.aani_admin_accounts (user_id, capability) values
  ('$ADMIN_TWO', 'admin')
on conflict (user_id) do update set capability = excluded.capability;

delete from public.username_registry where username = 'concurrent_reserve';
delete from public.username_registry_audit where username = 'concurrent_reserve';

-- حجز إداري يدوي موثّق لاختبار تزامن المنح (20280212000001): صف reserved بلا
-- مالك ولا reserved_until، وآخر حدث تاريخي هو الحجز الإداري اليدوي نفسه.
delete from public.username_registry where username = 'concurrent_manual';
delete from public.username_registry_audit where username = 'concurrent_manual';
insert into public.username_registry
  (username, state, user_id, actor_id, actor_kind, reason, reserved_until)
values
  ('concurrent_manual', 'reserved', null, '$ADMIN_ONE', 'admin',
   'حجز يدوي من الإدارة', null);
insert into public.username_registry_audit
  (username, previous_state, new_state, actor_id, actor_kind, reason)
values
  ('concurrent_manual', 'available', 'reserved', '$ADMIN_ONE', 'admin',
   'حجز يدوي من الإدارة');

-- حسابان مستهدفان بأسماء عادية للاختبار وحده.
insert into auth.users (id, email) values
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000011', 'cc_target_one@example.com'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000012', 'cc_target_two@example.com')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name) values
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000011', 'cc_target_one', 'CC Target One'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-000000000012', 'cc_target_two', 'CC Target Two')
on conflict (id) do nothing;

-- إعادة الحسابين إلى اسميهما العاديين قبل كل تشغيل (لو سبق أن مُنح أحدهما 'f').
update public.profiles set username = 'cc_target_one'
where id = 'bbbbbbbb-bbbb-4bbb-8bbb-000000000011';
update public.profiles set username = 'cc_target_two'
where id = 'bbbbbbbb-bbbb-4bbb-8bbb-000000000012';

-- الاسم المميز 'f' يعود reserved بلا مالك قبل الاختبار.
update public.username_registry
set state = 'reserved', user_id = null, reserved_until = null
where username = 'f';
delete from public.username_registry_audit where username = 'f' and new_state = 'claimed';

create table if not exists public.aani_username_test_barrier (id text primary key);
delete from public.aani_username_test_barrier;
SQL

wait_for_barrier() {
  local i n
  for i in $(seq 1 250); do
    n="$("${PSQL[@]}" -tAc "select count(*) from public.aani_username_test_barrier;")"
    if [ "$n" = "2" ]; then return 0; fi
    sleep 0.02
  done
  echo "FAIL: barrier timeout (count=$n)"; return 1
}

echo "== two concurrent premium grants (same premium name, two admins) =="
grant_session() {
  local id="$1" admin="$2" target="$3"
  "${PSQL[@]}" -c "insert into public.aani_username_test_barrier (id) values ('$id') on conflict do nothing;" >/dev/null
  wait_for_barrier || return 1
  "${PSQL[@]}" -c "
    select set_config('request.jwt.claim.sub', '$admin', false);
    select public.aani_admin_grant_premium_username('f', '$target')::text;
    select pg_sleep(0.5);
  " >"$OUT_DIR/grant_$id.out" 2>&1
}

grant_session a "$ADMIN_ONE" 'cc_target_one' & PID_A=$!
grant_session b "$ADMIN_TWO" 'cc_target_two' & PID_B=$!
RC=0
wait "$PID_A" || RC=1
wait "$PID_B" || RC=1
if [ "$RC" != "0" ]; then echo "FAIL: a grant session errored"; cat "$OUT_DIR"/grant_*.out; exit 1; fi

echo "---- session A ----"; cat "$OUT_DIR/grant_a.out"
echo "---- session B ----"; cat "$OUT_DIR/grant_b.out"

count_matches() {
  grep -c -- "$1" "$OUT_DIR"/grant_*.out 2>/dev/null | awk -F: '{s+=$2} END{print s+0}' || true
}

GRANT_OK=$(count_matches '"ok": true')
GRANT_DENIED=$(count_matches '"ok": false')
PREMIUM_OWNERS=$("${PSQL[@]}" -tAc "select count(*) from public.username_registry where username = 'f' and state = 'claimed' and user_id is not null;")
GRANT_AUDITS=$("${PSQL[@]}" -tAc "select count(*) from public.username_registry_audit where username = 'f' and new_state = 'claimed';")
echo "grant_ok=$GRANT_OK denied=$GRANT_DENIED owners=$PREMIUM_OWNERS audits=$GRANT_AUDITS"

FAIL=0
[ "$GRANT_OK" = "1" ]     || { echo "FAIL: expected exactly one successful grant, got '$GRANT_OK'"; FAIL=1; }
[ "$GRANT_DENIED" = "1" ] || { echo "FAIL: expected exactly one refused grant, got '$GRANT_DENIED'"; FAIL=1; }
[ "$PREMIUM_OWNERS" = "1" ] || { echo "FAIL: the premium name must have exactly one owner, got '$PREMIUM_OWNERS'"; FAIL=1; }
[ "$GRANT_AUDITS" = "1" ] || { echo "FAIL: expected exactly one claim audit row, got '$GRANT_AUDITS'"; FAIL=1; }

"${PSQL[@]}" -c "delete from public.aani_username_test_barrier;" >/dev/null

echo "== two concurrent manual reservations (same new username, two admins) =="
reserve_session() {
  local id="$1" admin="$2"
  "${PSQL[@]}" -c "insert into public.aani_username_test_barrier (id) values ('$id') on conflict do nothing;" >/dev/null
  wait_for_barrier || return 1
  "${PSQL[@]}" -c "
    select set_config('request.jwt.claim.sub', '$admin', false);
    select public.aani_admin_reserve_username('concurrent_reserve')::text;
    select pg_sleep(0.5);
  " >"$OUT_DIR/reserve_$id.out" 2>&1
}

reserve_session a "$ADMIN_ONE" & PID_A=$!
reserve_session b "$ADMIN_TWO" & PID_B=$!
RC=0
wait "$PID_A" || RC=1
wait "$PID_B" || RC=1
if [ "$RC" != "0" ]; then echo "FAIL: a reserve session errored"; cat "$OUT_DIR"/reserve_*.out; exit 1; fi

echo "---- session A ----"; cat "$OUT_DIR/reserve_a.out"
echo "---- session B ----"; cat "$OUT_DIR/reserve_b.out"

RESERVE_OK=$(grep -c -- '"ok": true' "$OUT_DIR"/reserve_*.out 2>/dev/null | awk -F: '{s+=$2} END{print s+0}' || true)
RESERVE_DENIED=$(grep -c -- '"ok": false' "$OUT_DIR"/reserve_*.out 2>/dev/null | awk -F: '{s+=$2} END{print s+0}' || true)
RESERVE_ROWS=$("${PSQL[@]}" -tAc "select count(*) from public.username_registry where username = 'concurrent_reserve' and state = 'reserved' and user_id is null;")
RESERVE_AUDITS=$("${PSQL[@]}" -tAc "select count(*) from public.username_registry_audit where username = 'concurrent_reserve' and new_state = 'reserved';")
echo "reserve_ok=$RESERVE_OK denied=$RESERVE_DENIED rows=$RESERVE_ROWS audits=$RESERVE_AUDITS"

[ "$RESERVE_OK" = "1" ]     || { echo "FAIL: expected exactly one successful reservation, got '$RESERVE_OK'"; FAIL=1; }
[ "$RESERVE_DENIED" = "1" ] || { echo "FAIL: expected exactly one refused reservation, got '$RESERVE_DENIED'"; FAIL=1; }
[ "$RESERVE_ROWS" = "1" ]   || { echo "FAIL: expected exactly one reserved row, got '$RESERVE_ROWS'"; FAIL=1; }
[ "$RESERVE_AUDITS" = "1" ] || { echo "FAIL: expected exactly one reservation audit row, got '$RESERVE_AUDITS'"; FAIL=1; }

if [ "$FAIL" != "0" ]; then exit 1; fi

# ---------------------------------------------------------------------
# 3) تزامن منح الحجز الإداري اليدوي: جلستان تمنحان الحجز نفسه لحسابين
#    مختلفين في اللحظة نفسها ⇒ واحدة فقط تنجح، والحجز لا يُمنح مرتين.
# ---------------------------------------------------------------------
echo "== two concurrent manual reservation grants (same reservation, two targets) =="
"${PSQL[@]}" <<SQL
update public.profiles set username = 'cc_target_one'
where id = 'bbbbbbbb-bbbb-4bbb-8bbb-000000000011';
update public.profiles set username = 'cc_target_two'
where id = 'bbbbbbbb-bbbb-4bbb-8bbb-000000000012';
delete from public.username_registry where username = 'concurrent_manual';
delete from public.username_registry_audit where username = 'concurrent_manual';
insert into public.username_registry
  (username, state, user_id, actor_id, actor_kind, reason, reserved_until)
values
  ('concurrent_manual', 'reserved', null, '$ADMIN_ONE', 'admin',
   'حجز يدوي من الإدارة', null);
insert into public.username_registry_audit
  (username, previous_state, new_state, actor_id, actor_kind, reason)
values
  ('concurrent_manual', 'available', 'reserved', '$ADMIN_ONE', 'admin',
   'حجز يدوي من الإدارة');
delete from public.aani_username_test_barrier;
SQL

manual_grant_session() {
  local id="$1" admin="$2" target="$3"
  "${PSQL[@]}" -c "insert into public.aani_username_test_barrier (id) values ('$id') on conflict do nothing;" >/dev/null
  wait_for_barrier || return 1
  "${PSQL[@]}" -c "
    select set_config('request.jwt.claim.sub', '$admin', false);
    select public.aani_admin_grant_premium_username('concurrent_manual', '$target')::text;
    select pg_sleep(0.5);
  " >"$OUT_DIR/manual_$id.out" 2>&1
}

manual_grant_session a "$ADMIN_ONE" 'cc_target_one' & PID_A=$!
manual_grant_session b "$ADMIN_TWO" 'cc_target_two' & PID_B=$!
RC=0
wait "$PID_A" || RC=1
wait "$PID_B" || RC=1
if [ "$RC" != "0" ]; then echo "FAIL: a manual grant session errored"; cat "$OUT_DIR"/manual_*.out; exit 1; fi

echo "---- session A ----"; cat "$OUT_DIR/manual_a.out"
echo "---- session B ----"; cat "$OUT_DIR/manual_b.out"

MANUAL_OK=$(grep -c -- '"ok": true' "$OUT_DIR"/manual_*.out 2>/dev/null | awk -F: '{s+=$2} END{print s+0}' || true)
MANUAL_DENIED=$(grep -c -- '"ok": false' "$OUT_DIR"/manual_*.out 2>/dev/null | awk -F: '{s+=$2} END{print s+0}' || true)
MANUAL_OWNERS=$("${PSQL[@]}" -tAc "select count(*) from public.username_registry where username = 'concurrent_manual' and state = 'claimed' and user_id is not null;")
MANUAL_AUDITS=$("${PSQL[@]}" -tAc "select count(*) from public.username_registry_audit where username = 'concurrent_manual' and new_state = 'claimed';")
echo "manual_ok=$MANUAL_OK denied=$MANUAL_DENIED owners=$MANUAL_OWNERS audits=$MANUAL_AUDITS"

[ "$MANUAL_OK" = "1" ]     || { echo "FAIL: expected exactly one successful manual grant, got '$MANUAL_OK'"; FAIL=1; }
[ "$MANUAL_DENIED" = "1" ] || { echo "FAIL: expected exactly one refused manual grant, got '$MANUAL_DENIED'"; FAIL=1; }
[ "$MANUAL_OWNERS" = "1" ] || { echo "FAIL: the manual reservation must have exactly one owner, got '$MANUAL_OWNERS'"; FAIL=1; }
[ "$MANUAL_AUDITS" = "1" ] || { echo "FAIL: expected exactly one manual claim audit row, got '$MANUAL_AUDITS'"; FAIL=1; }

if [ "$FAIL" != "0" ]; then exit 1; fi
echo "PASS: concurrent premium grant, manual reservation and manual grant each have exactly one winner"
