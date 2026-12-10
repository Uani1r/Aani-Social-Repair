#!/usr/bin/env bash
# =====================================================================
# اختبار تزامن حقيقي لحجوزات الظهور: جلستان تحجزان في اللحظة نفسها والسقف 1.
#
# آلية الحاجز (barrier): جدول aani_ads_test_barrier — كل جلسة تُدرج صفها
# (committed) ثم تنتظر حتى يصبح عدد الصفوف = 2، فتبدأ الجلستان الحجز في
# اللحظة نفسها تقريباً وتتداخلان فعلياً: القفل التسلسلي لكل (مستخدم، موضع)
# يُدخل واحدة، والأخرى تنتظر ثم ترى السقف ممتلئاً.
#
# يتحقق (ويفشل عند أي إخلال):
#   * واحدة فقط allowed=true، والأخرى reason=daily_cap.
#   * صف واحد فقط في اليوم (لا تجاوز للسقف تحت التزامن)، وseq = 1، وreserved.
#
# الاستخدام:
#   supabase/tests/aani_ads_reservations_concurrency.sh <database_url>
# أو عبر متغيرات PG* (PGDATABASE=...).
# =====================================================================
set -euo pipefail

DB_URL="${1:-}"
PSQL=(psql)
if [ -n "$DB_URL" ]; then PSQL+=( "$DB_URL" ); fi
PSQL+=( -v ON_ERROR_STOP=1 -q )

USER_A='aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'
OUT_DIR="$(mktemp -d)"
trap 'rm -rf "$OUT_DIR"' EXIT

echo "== reset =="
"${PSQL[@]}" <<SQL
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('$USER_A', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c_ads_a@test.local', '', now(), now(), now())
on conflict (id) do nothing;
insert into public.profiles (id, username, is_private) values ('$USER_A', 'c_ads_a', false)
on conflict (id) do nothing;
delete from public.aani_ads_impressions where user_id = '$USER_A';
update public.aani_ads_settings set global_enabled = true where id = 1;
update public.aani_ads_placements
set enabled = true, max_ads_per_user_per_day = 1, insert_after_items = 3, min_interval_items = 2
where placement = 'home_feed';
create table if not exists public.aani_ads_test_barrier (id text primary key);
delete from public.aani_ads_test_barrier;
SQL

wait_for_barrier() {
  local i n
  for i in $(seq 1 250); do
    n="$("${PSQL[@]}" -tAc "select count(*) from public.aani_ads_test_barrier;")"
    if [ "$n" = "2" ]; then return 0; fi
    sleep 0.02
  done
  echo "FAIL: barrier timeout (count=$n)"; return 1
}

# كل جلسة: الحجز ثم إبقاء المعاملة مفتوحة نصف ثانية، فالثانية تنتظر القفل
# ثم ترى حجز الأولى داخل نفس اليوم.
session() {
  local id="$1"
  "${PSQL[@]}" -c "insert into public.aani_ads_test_barrier (id) values ('$id') on conflict do nothing;" >/dev/null
  wait_for_barrier || return 1
  "${PSQL[@]}" -c "
    set request.jwt.claims = '{\"sub\":\"$USER_A\"}';
    select public.aani_ads_reserve_impression('home_feed','gam');
    select pg_sleep(0.5);
  " >"$OUT_DIR/res_$id.out" 2>&1
}

echo "== two concurrent reservations (barrier-synchronized, cap 1) =="
session a & PID_A=$!
session b & PID_B=$!
RC=0
wait "$PID_A" || RC=1
wait "$PID_B" || RC=1
if [ "$RC" != "0" ]; then echo "FAIL: a session errored"; cat "$OUT_DIR"/res_*.out; exit 1; fi

echo "---- session A ----"; cat "$OUT_DIR/res_a.out"
echo "---- session B ----"; cat "$OUT_DIR/res_b.out"

echo "== verify =="
# `grep -c` يعيد 1 عند غياب أي تطابق، و`|| true` يمنع pipefail من إنهاء
# السكربت قبل حساب القيم (المقارنة بعدها تُفشل الاختبار برسالة واضحة).
count_matches() {
  grep -c -- "$1" "$OUT_DIR"/res_*.out 2>/dev/null | awk -F: '{s+=$2} END{print s+0}' || true
}

ALLOWED=$(count_matches '"allowed": true')
DENIED=$(count_matches 'daily_cap')
ROWS=$("${PSQL[@]}" -tAc "select count(*) from public.aani_ads_impressions where user_id = '$USER_A';")
RESERVED=$("${PSQL[@]}" -tAc "select count(*) from public.aani_ads_impressions where user_id = '$USER_A' and status = 'reserved';")
SEQ=$("${PSQL[@]}" -tAc "select coalesce(min(seq), 0) from public.aani_ads_impressions where user_id = '$USER_A';")
echo "allowed=$ALLOWED denied=$DENIED rows=$ROWS reserved=$RESERVED seq=$SEQ"

FAIL=0
[ "$ALLOWED" = "1" ]  || { echo "FAIL: expected exactly one allowed reservation, got '$ALLOWED'"; FAIL=1; }
[ "$DENIED" = "1" ]   || { echo "FAIL: expected exactly one daily_cap denial, got '$DENIED'"; FAIL=1; }
[ "$ROWS" = "1" ]     || { echo "FAIL: the concurrent cap was exceeded (rows='$ROWS')"; FAIL=1; }
[ "$RESERVED" = "1" ] || { echo "FAIL: the single row must stay reserved (reserved='$RESERVED')"; FAIL=1; }
[ "$SEQ" = "1" ]      || { echo "FAIL: the first reservation of the day must take seq 1, got '$SEQ'"; FAIL=1; }
if [ "$FAIL" != "0" ]; then exit 1; fi
echo "PASS: two concurrent reservations at cap 1 -> one allowed, one daily_cap, one row"
