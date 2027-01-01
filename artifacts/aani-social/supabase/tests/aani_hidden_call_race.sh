#!/usr/bin/env bash
# =====================================================================
# اختبار تزامن فعلي بين إخفاء الحساب وإنشاء/قبول المكالمة (20280213000002).
#
# السيناريو: جلسة مسؤول تُخفي الحساب داخل معاملة مفتوحة (قفل صف الحساب) ثم
# تنام، وبعد بدء النوم تبدأ جلسة أخرى محاولة إنشاء مكالمة مع الحساب نفسه أو
# قبول مكالمة قائمة معه. بلا قفل صف الحساب في aani_create_call_session /
# aani_accept_call_session كانت الجلسة تُنشأ وتُقبل رغم الإخفاء.
#
# يتحقق (ويفشل عند أي إخلال):
#   * إنشاء المكالمة بعد الإخفاء يُرفض بـ42501 ولا يبقى صف جلسة.
#   * قبول مكالمة قائمة بعد الإخفاء يُغلقها ended/ended_reason='hidden' ولا يقبلها.
#
# الاستخدام:
#   supabase/tests/aani_hidden_call_race.sh <database_url>
# =====================================================================
set -euo pipefail

DB_URL="${1:-}"
PSQL=(psql)
if [ -n "$DB_URL" ]; then PSQL+=( "$DB_URL" ); fi
PSQL+=( -v ON_ERROR_STOP=1 -q )

OWNER='56666666-6666-4666-8666-666666666666'
OTHER='57777777-7777-4777-8777-777777777777'
ADMIN='58888888-8888-4888-8888-888888888888'
OUT_DIR="$(mktemp -d)"
trap 'rm -rf "$OUT_DIR"' EXIT

cleanup_rows() {
  "${PSQL[@]}" <<SQL
delete from public.call_ice_candidates where call_id in ('race-call-create-1', 'race-call-accept-1');
delete from public.call_sessions where call_id in ('race-call-create-1', 'race-call-accept-1');
delete from public.notification_outbox where dedupe_key in ('call:race-call-create-1', 'call:race-call-accept-1');
delete from public.aani_admin_audit_log where target_id = '$OWNER';
delete from public.aani_hidden_accounts where user_id = '$OWNER';
SQL
}

cleanup_rows

echo "== setup =="
"${PSQL[@]}" <<SQL
insert into auth.users (id, email) values
  ('$OWNER', 'race_owner@example.test'),
  ('$OTHER', 'race_other@example.test'),
  ('$ADMIN', 'race_admin@example.test')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name) values
  ('$OWNER', 'race_owner', 'Race Owner'),
  ('$OTHER', 'race_other', 'Race Other'),
  ('$ADMIN', 'race_admin', 'Race Admin')
on conflict (id) do update
  set username = excluded.username,
      full_name = excluded.full_name;
insert into public.aani_admin_accounts (user_id, capability) values ('$ADMIN', 'admin')
on conflict (user_id) do update set capability = excluded.capability;
SQL

echo "== race 1: create while the account is hidden in an open transaction =="
"${PSQL[@]}" >"$OUT_DIR/hide1.log" 2>&1 <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN', false);
set local role authenticated;
select public.aani_admin_hide_account('$OWNER');
select pg_sleep(3);
commit;
SQL
hide_pid=$!
sleep 1

set +e
"${PSQL[@]}" -At >"$OUT_DIR/create.log" 2>&1 <<SQL
select set_config('request.jwt.claim.sub', '$OTHER', false);
set local role authenticated;
select public.aani_create_call_session(
  'race-call-create-1', '$OWNER', 'audio', '{"type":"offer","sdp":"v=0 race"}'::jsonb
);
SQL
create_status=$?
set -e
wait "$hide_pid"
cat "$OUT_DIR/hide1.log"

if [ "$create_status" -eq 0 ]; then
  echo "FAIL: creating a call after the hide committed must be refused"
  cat "$OUT_DIR/create.log"
  cleanup_rows
  exit 1
fi
if ! grep -q 'the recipient account is hidden' "$OUT_DIR/create.log"; then
  echo "FAIL: the refusal must report the hidden recipient"
  cat "$OUT_DIR/create.log"
  cleanup_rows
  exit 1
fi
remaining="$("${PSQL[@]}" -At -c "select count(*) from public.call_sessions where call_id = 'race-call-create-1'")"
if [ "$remaining" != "0" ]; then
  echo "FAIL: no call session row may remain after the refused create, found $remaining"
  cleanup_rows
  exit 1
fi
echo "OK: the create blocked on the profile lock and was refused with the hidden rule"

echo "== race 2: accept while the account is hidden in an open transaction =="
"${PSQL[@]}" -c "delete from public.aani_hidden_accounts where user_id = '$OWNER';" >/dev/null
"${PSQL[@]}" <<SQL
insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
values (
  'race-call-accept-1', '$OTHER', '$OWNER', 'audio', 'ringing',
  '{"type":"offer","sdp":"v=0 race accept"}'::jsonb
);
SQL

"${PSQL[@]}" >"$OUT_DIR/hide2.log" 2>&1 <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN', false);
set local role authenticated;
select public.aani_admin_hide_account('$OWNER');
select pg_sleep(3);
commit;
SQL
hide_pid=$!
sleep 1

"${PSQL[@]}" -At >"$OUT_DIR/accept.log" 2>&1 <<SQL
select set_config('request.jwt.claim.sub', '$OWNER', false);
set local role authenticated;
select (public.aani_accept_call_session('race-call-accept-1', '{"type":"answer","sdp":"v=0 race"}'::jsonb)).status;
SQL
wait "$hide_pid"

state="$("${PSQL[@]}" -At -c "select status || '/' || coalesce(ended_reason, '') from public.call_sessions where call_id = 'race-call-accept-1'")"
if [ "$state" != "ended/hidden" ]; then
  echo "FAIL: accepting after the hide must end the session, got $state"
  cat "$OUT_DIR/accept.log"
  cleanup_rows
  exit 1
fi
echo "OK: the accept blocked on the profile lock and closed the session (ended/hidden)"

cleanup_rows
echo "RESULT: PASS (hidden account vs call create/accept race)"
