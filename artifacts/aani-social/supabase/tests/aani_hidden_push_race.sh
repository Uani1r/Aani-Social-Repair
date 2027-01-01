#!/usr/bin/env bash
# =====================================================================
# اختبار تزامن فعلي بين إخفاء الحساب وعامل Push (الترحيل 20280213000003).
#
# جلستان منفصلتان على PostgreSQL المحلي: مسؤول يُخفي الحساب داخل معاملة مفتوحة
# تحمل قفل صف المهمة، وعامل Push ينفّذ ensureDeliveries أو بوابة التفويض أو
# complete في اللحظة نفسها. يتحقق (ويفشل عند أي إخلال):
#
#   السباق A: العامل يحجز المهمة، ثم يُنفَّذ الإخفاء، ثم يجهّز العامل التسليمات:
#             لا صفوف تسليم جديدة ولا تفويض.
#   السباق B: العامل يجهّز التسليمات ويقرأ قائمة pending، ثم يُنفَّذ الإخفاء،
#             ثم تستدعي البوابة الصف القديم: رفض بلا تفويض.
#   السباق C: العامل يحاول إنهاء التسليم بعد الإخفاء: تبقى الحالة failed.
#   السباق D: العامل يحاول إنهاء المهمة بعد الإخفاء: لا تعود إلى sent/pending.
#   السباق E: مهمتان متزامنتان (مكالمة وإشعار عادي) مع إخفاء طرف المكالمة:
#             إلغاء مكالمة الحساب المخفي وحده وبقاء الإشعار العادي سليماً.
#   السباق F: مكالمة صالحة بين حسابين غير مخفيين بلا إخفاء: يستمر التفويض
#             والإرسال والإنهاء كما هما.
#   السباق G: تشغيلان بالبادئة نفسها وUUID مختلف: بعد انتهاء قفل A يعيد B الحجز،
#             فلا ينهي A التسليم ولا يغيّر صفّه، ويفاوض B ويكمل وحده.
#   السباق H: الإخفاء الإداري يظل صاحب الأولوية: عامل قديم يحاول الإنهاء أثناء
#             معاملة الإخفاء فلا يغيّر حالة التسليم ولا المهمة ولا يعيد أي شيء
#             قابلاً للإرسال.
#
# كل نداء psql محدود بمهلة (timeout 30) فلا يتعطّل CI إلى أجل غير محدد.
#
# الاستخدام:
#   supabase/tests/aani_hidden_push_race.sh <database_url>
# =====================================================================
set -euo pipefail

DB_URL="${1:-}"
PSQL=(timeout 30 psql)
if [ -n "$DB_URL" ]; then PSQL+=( "$DB_URL" ); fi
PSQL+=( -v ON_ERROR_STOP=1 -q -At )

CALLER='81111111-8111-4111-8111-111111111111'
RECEIVER='82222222-8222-4222-8222-222222222222'
OTHER='83333333-8333-4333-8333-333333333333'
ADMIN='84444444-8444-4444-8444-444444444444'

OUT_DIR="$(mktemp -d)"
trap 'rm -rf "$OUT_DIR"' EXIT

cleanup_rows() {
  "${PSQL[@]}" <<SQL
delete from public.call_ice_candidates where call_id like 'push-race-%';
delete from public.notification_outbox
  where dedupe_key like 'call:push-race-%' or dedupe_key like 'push-race:%';
delete from public.call_sessions where call_id like 'push-race-%';
delete from public.aani_admin_audit_log where target_id in ('$CALLER', '$RECEIVER');
delete from public.aani_hidden_accounts where user_id in ('$CALLER', '$RECEIVER');
delete from public.device_tokens where token like 'push-race-token-%';
SQL
}

fail() {
  echo "FAIL: $1"
  exit 1
}

cleanup_rows

echo "== setup =="
"${PSQL[@]}" <<SQL
insert into auth.users (id, email) values
  ('$CALLER', 'push_race_caller@example.test'),
  ('$RECEIVER', 'push_race_receiver@example.test'),
  ('$OTHER', 'push_race_other@example.test'),
  ('$ADMIN', 'push_race_admin@example.test')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name, notification_settings) values
  ('$CALLER', 'push_race_caller', 'Push Race Caller', '{}'::jsonb),
  ('$RECEIVER', 'push_race_receiver', 'Push Race Receiver', '{}'::jsonb),
  ('$OTHER', 'push_race_other', 'Push Race Other', '{}'::jsonb),
  ('$ADMIN', 'push_race_admin', 'Push Race Admin', '{}'::jsonb)
on conflict (id) do update
  set username = excluded.username,
      full_name = excluded.full_name,
      notification_settings = '{}'::jsonb;
insert into public.aani_admin_accounts (user_id, capability) values ('$ADMIN', 'admin')
on conflict (user_id) do update set capability = 'admin';
insert into public.device_tokens (user_id, platform, provider, token, installation_id, device_name)
values ('$RECEIVER', 'web', 'fcm', 'push-race-token-receiver', 'push-race-inst-receiver', 'Chrome');
SQL

unhide_all() {
  "${PSQL[@]}" -c "delete from public.aani_hidden_accounts where user_id in ('$CALLER', '$RECEIVER');" >/dev/null
}

HIDE_PID=""
start_hide() {
  # hides $1 inside an open transaction, then sleeps so another session runs
  # while the hide transaction still holds its locks.
  local target="$1"
  local log="$2"
  "${PSQL[@]}" >"$log" 2>&1 <<SQL &
begin;
select set_config('request.jwt.claim.sub', '$ADMIN', false);
set local role authenticated;
select public.aani_admin_hide_account('$target');
select pg_sleep(3);
commit;
SQL
  HIDE_PID=$!
}

echo "== race A: worker claims, admin hides, worker then ensures deliveries =="
"${PSQL[@]}" -c "
insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
values ('push-race-call-a', '$CALLER', '$RECEIVER', 'audio', 'ringing',
        '{\"type\":\"offer\",\"sdp\":\"v=0 race a\"}'::jsonb);" >/dev/null
TASK_A="$("${PSQL[@]}" -c "
select claimed.id from public.aani_claim_notification_outbox('push-race-worker-a', 100) as claimed
where claimed.dedupe_key = 'call:push-race-call-a';")"
[ -n "$TASK_A" ] || fail "race A: the call task was not claimed"

HIDE_PID=""
start_hide "$CALLER" "$OUT_DIR/hide-a.log"
sleep 1
DELIVERIES_A="$("${PSQL[@]}" -c "select count(*) from public.aani_ensure_notification_deliveries('$TASK_A');")"
wait "$HIDE_PID"
[ "$DELIVERIES_A" = "0" ] || fail "race A: a cancelled task must create no delivery row, found $DELIVERIES_A"
AUTH_A="$("${PSQL[@]}" -c "
select (public.aani_authorize_push_dispatch('$TASK_A', gen_random_uuid(), 'push-race-worker-a') ->> 'allowed');")"
[ "$AUTH_A" = "false" ] || fail "race A: the gateway must refuse a task cancelled by the hide, got '$AUTH_A'"
echo "OK: race A (ensure waited on the hide lock and created no delivery; no dispatch authorization)"
unhide_all

echo "== race B: worker reads pending rows, admin hides, gateway is consulted with the stale row =="
"${PSQL[@]}" -c "
insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
values ('push-race-call-b', '$CALLER', '$RECEIVER', 'audio', 'ringing',
        '{\"type\":\"offer\",\"sdp\":\"v=0 race b\"}'::jsonb);" >/dev/null
TASK_B="$("${PSQL[@]}" -c "
select claimed.id from public.aani_claim_notification_outbox('push-race-worker-b', 100) as claimed
where claimed.dedupe_key = 'call:push-race-call-b';")"
[ -n "$TASK_B" ] || fail "race B: the call task was not claimed"
DELIVERY_B="$("${PSQL[@]}" -c "
select id from public.aani_ensure_notification_deliveries('$TASK_B') where status = 'pending' limit 1;")"
[ -n "$DELIVERY_B" ] || fail "race B: the pending delivery is missing"
PENDING_B="$("${PSQL[@]}" -c "
select count(*) from public.notification_outbox_deliveries
where outbox_id = '$TASK_B' and status = 'pending';")"
[ "$PENDING_B" = "1" ] || fail "race B: the worker must read one pending row, found $PENDING_B"

HIDE_PID=""
start_hide "$CALLER" "$OUT_DIR/hide-b.log"
sleep 1
AUTH_B="$("${PSQL[@]}" -c "
select public.aani_authorize_push_dispatch('$TASK_B', '$DELIVERY_B', 'push-race-worker-b') ->> 'reason';")"
wait "$HIDE_PID"
[ "$AUTH_B" = "task_not_processing" ] || fail "race B: the stale row must be refused, got reason '$AUTH_B'"
DELIVERY_B_STATE="$("${PSQL[@]}" -c "
select status || '/' || coalesce(last_error, '') from public.notification_outbox_deliveries where id = '$DELIVERY_B';")"
[ "$DELIVERY_B_STATE" = "failed/hidden_account" ] || fail "race B: the cancellation must win, got $DELIVERY_B_STATE"
echo "OK: race B (the gateway blocked on the hide lock and refused the stale pending row)"
unhide_all

echo "== race C: the worker completes the delivery after the hide =="
"${PSQL[@]}" -c "
insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
values ('push-race-call-c', '$CALLER', '$RECEIVER', 'audio', 'ringing',
        '{\"type\":\"offer\",\"sdp\":\"v=0 race c\"}'::jsonb);" >/dev/null
TASK_C="$("${PSQL[@]}" -c "
select claimed.id from public.aani_claim_notification_outbox('push-race-worker-c', 100) as claimed
where claimed.dedupe_key = 'call:push-race-call-c';")"
DELIVERY_C="$("${PSQL[@]}" -c "
select id from public.aani_ensure_notification_deliveries('$TASK_C') where status = 'pending' limit 1;")"
[ -n "$DELIVERY_C" ] || fail "race C: the pending delivery is missing"
"${PSQL[@]}" >/dev/null <<SQL
select set_config('request.jwt.claim.sub', '$ADMIN', false);
begin;
set local role authenticated;
select public.aani_admin_hide_account('$CALLER');
commit;
SQL
COMPLETE_C="$("${PSQL[@]}" -c "
select public.aani_complete_notification_delivery('$DELIVERY_C', 'push-race-worker-c', 'sent', null, null, false);")"
[ "$COMPLETE_C" = "f" ] || fail "race C: an old completion must not update a cancelled delivery"
DELIVERY_C_STATE="$("${PSQL[@]}" -c "
select status from public.notification_outbox_deliveries where id = '$DELIVERY_C';")"
[ "$DELIVERY_C_STATE" = "failed" ] || fail "race C: the cancelled delivery must stay failed, got $DELIVERY_C_STATE"
echo "OK: race C (complete after the hide leaves the delivery failed)"
unhide_all

echo "== race D: the worker completes the task after the hide =="
"${PSQL[@]}" -c "
insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
values ('push-race-call-d', '$CALLER', '$RECEIVER', 'audio', 'ringing',
        '{\"type\":\"offer\",\"sdp\":\"v=0 race d\"}'::jsonb);" >/dev/null
TASK_D="$("${PSQL[@]}" -c "
select claimed.id from public.aani_claim_notification_outbox('push-race-worker-d', 100) as claimed
where claimed.dedupe_key = 'call:push-race-call-d';")"
"${PSQL[@]}" -c "select count(*) from public.aani_ensure_notification_deliveries('$TASK_D');" >/dev/null
"${PSQL[@]}" >/dev/null <<SQL
select set_config('request.jwt.claim.sub', '$ADMIN', false);
begin;
set local role authenticated;
select public.aani_admin_hide_account('$CALLER');
commit;
SQL
COMPLETE_D="$("${PSQL[@]}" -c "
select public.aani_complete_notification_outbox('$TASK_D', 'sent', 'push-race-worker-d', null, null, null);")"
[ "$COMPLETE_D" = "f" ] || fail "race D: an old completion must not finish a cancelled task"
TASK_D_STATE="$("${PSQL[@]}" -c "
select status from public.notification_outbox where id = '$TASK_D';")"
[ "$TASK_D_STATE" = "failed" ] || fail "race D: the cancelled task must stay failed, got $TASK_D_STATE"
echo "OK: race D (complete after the hide never revives the cancelled task)"
unhide_all

echo "== race E: one hide, a call task and a normal notification task =="
"${PSQL[@]}" -c "
insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
values ('push-race-call-e', '$CALLER', '$RECEIVER', 'audio', 'ringing',
        '{\"type\":\"offer\",\"sdp\":\"v=0 race e\"}'::jsonb);
insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
values ('$OTHER', 'notification', 'push-race:notif-e',
        jsonb_build_object('notification_id', 'notification-push-race-e', 'type', 'follow',
                           'actor_id', '$CALLER'::text));" >/dev/null
"${PSQL[@]}" >/dev/null <<SQL
select set_config('request.jwt.claim.sub', '$ADMIN', false);
begin;
set local role authenticated;
select public.aani_admin_hide_account('$CALLER');
commit;
SQL
CALL_E_STATE="$("${PSQL[@]}" -c "
select status || '/' || coalesce(last_error, '') from public.notification_outbox
where dedupe_key = 'call:push-race-call-e';")"
NOTIF_E_STATE="$("${PSQL[@]}" -c "
select status from public.notification_outbox where dedupe_key = 'push-race:notif-e';")"
[ "$CALL_E_STATE" = "failed/hidden_account" ] || fail "race E: the hidden account call push must be cancelled, got $CALL_E_STATE"
[ "$NOTIF_E_STATE" = "pending" ] || fail "race E: the other user notification must stay pending, got $NOTIF_E_STATE"
echo "OK: race E (only the hidden account's call push is cancelled)"
unhide_all

echo "== race F: a valid call between two non-hidden accounts keeps working =="
"${PSQL[@]}" -c "
insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
values ('push-race-call-f', '$CALLER', '$RECEIVER', 'audio', 'ringing',
        '{\"type\":\"offer\",\"sdp\":\"v=0 race f\"}'::jsonb);" >/dev/null
TASK_F="$("${PSQL[@]}" -c "
select claimed.id from public.aani_claim_notification_outbox('push-race-worker-f', 100) as claimed
where claimed.dedupe_key = 'call:push-race-call-f';")"
[ -n "$TASK_F" ] || fail "race F: the call task was not claimed"
DELIVERY_F="$("${PSQL[@]}" -c "
select id from public.aani_ensure_notification_deliveries('$TASK_F') where status = 'pending' limit 1;")"
[ -n "$DELIVERY_F" ] || fail "race F: the pending delivery is missing"
AUTH_F="$("${PSQL[@]}" -c "
select public.aani_authorize_push_dispatch('$TASK_F', '$DELIVERY_F', 'push-race-worker-f') ->> 'allowed';")"
[ "$AUTH_F" = "true" ] || fail "race F: a valid call must be authorized, got '$AUTH_F'"
SENT_F="$("${PSQL[@]}" -c "
select public.aani_complete_notification_delivery('$DELIVERY_F', 'push-race-worker-f', 'sent', null, 'projects/x/messages/f', false);")"
[ "$SENT_F" = "t" ] || fail "race F: the delivery must complete as sent"
DONE_F="$("${PSQL[@]}" -c "
select public.aani_complete_notification_outbox('$TASK_F', 'sent', 'push-race-worker-f', null, 'projects/x/messages/f', null);")"
[ "$DONE_F" = "t" ] || fail "race F: the task must complete as sent"
echo "OK: race F (valid call authorized, sent and completed as before)"

echo "== race G: two runs with the same worker prefix but different UUIDs =="
WORKER_G_A='push-outbox-edge:10101010-1010-4010-8010-101010101010'
WORKER_G_B='push-outbox-edge:20202020-2020-4020-8020-202020202020'
[ "$WORKER_G_A" != "$WORKER_G_B" ] || fail "race G: the two run identities must differ"
"${PSQL[@]}" -c "
insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
values ('push-race-call-g', '$CALLER', '$RECEIVER', 'audio', 'ringing',
        '{\"type\":\"offer\",\"sdp\":\"v=0 race g\"}'::jsonb);" >/dev/null
TASK_G="$("${PSQL[@]}" -c "
select claimed.id from public.aani_claim_notification_outbox('$WORKER_G_A', 100) as claimed
where claimed.dedupe_key = 'call:push-race-call-g';")"
[ -n "$TASK_G" ] || fail "race G: the call task was not claimed by run A"
DELIVERY_G="$("${PSQL[@]}" -c "
select id from public.aani_ensure_notification_deliveries('$TASK_G') where status = 'pending' limit 1;")"
[ -n "$DELIVERY_G" ] || fail "race G: the pending delivery is missing"

# نافذة قفل التشغيل A تنتهي، ثم التشغيل B (بادئة واحدة، UUID آخر) يعيد الحجز في جلسة مستقلة.
"${PSQL[@]}" -c "
update public.notification_outbox set locked_at = now() - interval '5 minutes'
where id = '$TASK_G';" >/dev/null
CLAIMED_G_B="$("${PSQL[@]}" -c "
select claimed.id from public.aani_claim_notification_outbox('$WORKER_G_B', 100) as claimed
where claimed.id = '$TASK_G';")"
[ "$CLAIMED_G_B" = "$TASK_G" ] || fail "race G: run B must re-claim the expired task"
TASK_G_OWNER="$("${PSQL[@]}" -c "
select status || '/' || coalesce(locked_by, '') from public.notification_outbox where id = '$TASK_G';")"
[ "$TASK_G_OWNER" = "processing/$WORKER_G_B" ] || fail "race G: run B must own the lock, got $TASK_G_OWNER"

# التشغيل A لا ينهي التسليم ولا يغيّر الصف.
COMPLETE_G_A="$("${PSQL[@]}" -c "
select public.aani_complete_notification_delivery('$DELIVERY_G', '$WORKER_G_A', 'sent', null, null, false);")"
[ "$COMPLETE_G_A" = "f" ] || fail "race G: run A must not complete the delivery after losing the lock"
DELIVERY_G_STATE="$("${PSQL[@]}" -c "
select status || '/' || attempts || '/' || coalesce(provider_message_id, '')
from public.notification_outbox_deliveries where id = '$DELIVERY_G';")"
[ "$DELIVERY_G_STATE" = "pending/0/" ] || fail "race G: run A must leave the delivery untouched, got $DELIVERY_G_STATE"
AUTH_G_A="$("${PSQL[@]}" -c "
select public.aani_authorize_push_dispatch('$TASK_G', '$DELIVERY_G', '$WORKER_G_A') ->> 'reason';")"
[ "$AUTH_G_A" = "worker_mismatch" ] || fail "race G: run A must be refused by the gateway, got '$AUTH_G_A'"

# التشغيل B وحده يفاوض ويكمل.
AUTH_G_B="$("${PSQL[@]}" -c "
select public.aani_authorize_push_dispatch('$TASK_G', '$DELIVERY_G', '$WORKER_G_B') ->> 'allowed';")"
[ "$AUTH_G_B" = "true" ] || fail "race G: run B must be authorized, got '$AUTH_G_B'"
SENT_G_B="$("${PSQL[@]}" -c "
select public.aani_complete_notification_delivery('$DELIVERY_G', '$WORKER_G_B', 'sent', null, 'projects/x/messages/g', false);")"
[ "$SENT_G_B" = "t" ] || fail "race G: run B must complete the delivery"
DONE_G_B="$("${PSQL[@]}" -c "
select public.aani_complete_notification_outbox('$TASK_G', 'sent', '$WORKER_G_B', null, 'projects/x/messages/g', null);")"
[ "$DONE_G_B" = "t" ] || fail "race G: run B must complete the task"
TASK_G_STATE="$("${PSQL[@]}" -c "
select status || '/' || coalesce(locked_by, '') from public.notification_outbox where id = '$TASK_G';")"
[ "$TASK_G_STATE" = "sent/" ] || fail "race G: the task must end sent, got $TASK_G_STATE"
echo "OK: race G (run A lost the lock to run B; only the current owner completed delivery and task)"

echo "== race H: the admin hide keeps priority while the old worker completes =="
WORKER_H='push-outbox-edge:30303030-3030-4030-8030-303030303030'
"${PSQL[@]}" -c "
insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
values ('push-race-call-h', '$CALLER', '$RECEIVER', 'audio', 'ringing',
        '{\"type\":\"offer\",\"sdp\":\"v=0 race h\"}'::jsonb);" >/dev/null
TASK_H="$("${PSQL[@]}" -c "
select claimed.id from public.aani_claim_notification_outbox('$WORKER_H', 100) as claimed
where claimed.dedupe_key = 'call:push-race-call-h';")"
[ -n "$TASK_H" ] || fail "race H: the call task was not claimed"
DELIVERY_H="$("${PSQL[@]}" -c "
select id from public.aani_ensure_notification_deliveries('$TASK_H') where status = 'pending' limit 1;")"
[ -n "$DELIVERY_H" ] || fail "race H: the pending delivery is missing"
AUTH_H="$("${PSQL[@]}" -c "
select public.aani_authorize_push_dispatch('$TASK_H', '$DELIVERY_H', '$WORKER_H') ->> 'allowed';")"
[ "$AUTH_H" = "true" ] || fail "race H: the old worker must be authorized before the hide"
HIDE_PID=""
start_hide "$CALLER" "$OUT_DIR/hide-h.log"
sleep 1
COMPLETE_H="$("${PSQL[@]}" -c "
select public.aani_complete_notification_delivery('$DELIVERY_H', '$WORKER_H', 'sent', null, null, false);")"
wait "$HIDE_PID"
[ "$COMPLETE_H" = "f" ] || fail "race H: the old worker must not complete a delivery cancelled by the hide"
TASK_H_STATE="$("${PSQL[@]}" -c "
select status || '/' || coalesce(last_error, '') from public.notification_outbox where id = '$TASK_H';")"
[ "$TASK_H_STATE" = "failed/hidden_account" ] || fail "race H: the hide must keep the task cancelled, got $TASK_H_STATE"
DELIVERY_H_STATE="$("${PSQL[@]}" -c "
select status || '/' || coalesce(last_error, '') from public.notification_outbox_deliveries where id = '$DELIVERY_H';")"
[ "$DELIVERY_H_STATE" = "failed/hidden_account" ] || fail "race H: the hide must keep the delivery cancelled, got $DELIVERY_H_STATE"
DONE_H="$("${PSQL[@]}" -c "
select public.aani_complete_notification_outbox('$TASK_H', 'sent', '$WORKER_H', null, null, null);")"
[ "$DONE_H" = "f" ] || fail "race H: the old worker must not finish the cancelled task"
PENDING_H="$("${PSQL[@]}" -c "
select count(*) from public.aani_ensure_notification_deliveries('$TASK_H') where status = 'pending';")"
[ "$PENDING_H" = "0" ] || fail "race H: the cancelled task must not become dispatchable again, found $PENDING_H pending"
AUTH_H_AFTER="$("${PSQL[@]}" -c "
select public.aani_authorize_push_dispatch('$TASK_H', '$DELIVERY_H', '$WORKER_H') ->> 'reason';")"
[ "$AUTH_H_AFTER" = "task_not_processing" ] || fail "race H: the gateway must refuse the cancelled task, got '$AUTH_H_AFTER'"
echo "OK: race H (the hide held its lock; the old worker could not complete or revive anything)"

cleanup_rows
echo "RESULT: PASS (hidden account vs push dispatch races A-H)"
