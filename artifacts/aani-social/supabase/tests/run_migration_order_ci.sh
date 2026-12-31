#!/usr/bin/env bash
# =====================================================================
# اختبار ترتيب الترحيلات الحقيقي: Supabase CLI يطبّق كل ملفات migrations/
# من قاعدة محلية جديدة وفارغة (لا قائمة انتقائية ولا ترتيب يدوي).
#
# كيف يعمل:
#   1. يتحقق من المتطلبات: supabase CLI + Docker + psql + config.toml + migrations.
#   2. يتحقق أن كل الملفات لها إصدار 14 رقماً فريداً (أي تكرار يفشل).
#   3. يتحقق أن 20261230082052_aani_hide_follow_lists.sql ملف توافق بلا SQL
#      تنفيذي، وأن جسم الترحيل موجود في 20280208000000_aani_hide_follow_lists_apply.sql.
#   4. ينشئ مشروع Supabase محلي مؤقت خارج المستودع: ينسخ config.toml الفعلي
#      للمشروع ومجلد migrations كاملاً (ومجلد functions). يضيف project_id المحلي
#      فقط إن غاب، وهو المعرّف الذي ينشئه supabase init عادة ولا يغيّر أي إعداد آخر.
#      يبدأ Supabase المحلي بمجلد migrations فارغ مؤقتاً لأن supabase start يطبّق
#      ملفات migrations تلقائياً قبل أن يتاح إنشاء المخطط الأساسي؛ ثم يوضع مجلد
#      المستودع كاملاً قبل تطبيق الترحيلات بـ supabase db push فيُطبَّق كل ملف منه.
#   5. supabase start ثم تطبيق المخطط الأساسي السابق لأول ترحيل
#      (harness/pre_migrations_base_schema.sql: نسخة schema.sql عند أول إيداع في
#      المستودع 4f592ed قبل بدء سلسلة migrations؛ أول ترحيل 20261025000000 يفترض
#      وجود profiles/posts/follows التي ينشئها) عبر psql على القاعدة المحلية.
#      ملاحظة: fresh_schema_cloudflare_r2.sql هو الحالة النهائية، فلا يصلح أساساً
#      لإعادة تشغيل السلسلة التاريخية (تعريفات دوال فيه تغيّر نوع إرجاعها لاحقاً).
#   6. supabase db push — محرك الترحيلات الفعلي في Supabase CLI: ينشئ
#      supabase_migrations.schema_migrations بنفسه ويطبّق كل الملفات غير المسجلة
#      بترتيب إصداراتها (14 رقماً) حتى نهاية المجلد، ويسجّل كل إصدار.
#   7. يتحقق من السجل: إصدارات كل ملفات migrations موجودة بالضبط بلا زيادة ولا
#      نقصان (أي ملف تُجوهل أو فُقد يُفشل الاختبار)، وأن 20280208000000 سُجّل باسمه.
#   8. يتحقق أن 20280208000000 يأتي في ترتيب الإصدارات بعد اعتمادياته الفعلية
#      (20271201000001 يوفّر _aani_admin_require/_aani_admin_write_audit،
#      و20271201000000 يوفّر جداول RBAC، و20280102000000/20280120000000 يكملانها)،
#      وأن جسمه يشترط وجودها فلا يمرّ لو تقدم عليها.
#   9. يتحقق من وجود جدول الإخفاء ودواله وسياسة RLS والمنح وغياب القراءة المباشرة.
#  10. يعيد تطبيق 20280212000001 (منح الحجز اليدوي) و20280213000001 (إخفاء
#      الحسابات) و20280213000002 (مسارات الحماية) و20280213000003 (بوابة تفويض
#      Push وسباق الإخفاء) و20280213000004 (ملكية قفل العامل في إنهاء التسليم)
#      على قاعدة تحمل بيانات، ثم يشغّل اختبار
#      aani_hidden_accounts الفعلي بأدوار authenticated و anon (RLS، الوسائط،
#      الرسائل، الإشعارات)، ثم اختبار aani_hidden_account_security_paths (بوابات
#      الوسائط، المكالمات وICE وPush، قوائم الحظر والتعليق)، ثم اختبار تزامن
#      الإخفاء مع إنشاء/قبول المكالمة، ثم اختبار
#      aani_hidden_push_dispatch_security (صلاحيات بوابة التفويض ورفض/قبول
#      الإرسال وإلغاء الإخفاء لمهام المكالمات وملكية قفل العامل)، ثم اختبار
#      تزامن الإخفاء مع عامل Push (السباقات A-H).
#
# أي فشل => خروج غير صفري. لا اتصال بأي مشروع Supabase سحابي/إنتاج ولا شبكة.
# =====================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUPABASE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
MIGRATIONS_DIR="$SUPABASE_DIR/migrations"

TARGET_VERSION="20280208000000"
TARGET_FILE="20280208000000_aani_hide_follow_lists_apply.sql"
COMPAT_VERSION="20261230082052"
COMPAT_FILE="20261230082052_aani_hide_follow_lists.sql"

# اعتماديات الترحيل الفعلية — تُستخدم للتحقق من الترتيب فقط، لا لاختيار ملفات:
# كل الملفات في migrations/ تُطبَّق بواسطة Supabase CLI.
DEPENDENCY_VERSIONS=(
  "20271201000000"
  "20271201000001"
  "20280102000000"
  "20280120000000"
)

for tool in supabase psql docker; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Missing required tool: $tool"
    exit 1
  fi
done
if ! docker info >/dev/null 2>&1; then
  echo "Docker daemon is not available"
  exit 1
fi

if [ ! -f "$SUPABASE_DIR/config.toml" ]; then
  echo "Missing project config: $SUPABASE_DIR/config.toml"
  exit 1
fi

# 1) كل ملفات migrations/: إصدار 14 رقماً وفريد، ولا ملف يُتجاهل بلا علم.
shopt -s nullglob
files=("$MIGRATIONS_DIR"/*.sql)
if [ "${#files[@]}" -eq 0 ]; then
  echo "No migration files found in $MIGRATIONS_DIR"
  exit 1
fi
stray="$(find "$MIGRATIONS_DIR" -mindepth 1 -maxdepth 1 ! -name '*.sql' -print)"
if [ -n "$stray" ]; then
  echo "Unexpected non-.sql entries in $MIGRATIONS_DIR:"
  echo "$stray"
  exit 1
fi

total_files="${#files[@]}"
declare -A seen=()
versions_file="$(mktemp)"
trap 'rm -f "$versions_file"' EXIT

for f in "${files[@]}"; do
  name="$(basename "$f")"
  version="${name%%_*}"
  if [[ ! "$version" =~ ^[0-9]{14}$ ]]; then
    echo "Invalid migration name (missing 14-digit version prefix): $name"
    exit 1
  fi
  if [ -n "${seen[$version]:-}" ]; then
    echo "Duplicate migration version $version: ${seen[$version]} and $name"
    exit 1
  fi
  seen["$version"]="$name"
  printf '%s\n' "$version" >> "$versions_file"
done
LC_ALL=C sort "$versions_file" -o "$versions_file"
echo "Found $total_files migration files, all with unique 14-digit versions."

# 2) ملف التوافق التاريخي موجود وتعليقات/فراغات فقط بلا SQL تنفيذي.
if [ ! -f "$MIGRATIONS_DIR/$COMPAT_FILE" ]; then
  echo "Missing compatibility file: $COMPAT_FILE"
  exit 1
fi
if awk '
  { line = $0; sub(/^[ \t]+/, "", line) }
  line == "" || substr(line, 1, 2) == "--" { next }
  { bad = 1 }
  END { exit bad ? 0 : 1 }
' "$MIGRATIONS_DIR/$COMPAT_FILE"; then
  echo "Compatibility file must stay comments only, found executable SQL in: $COMPAT_FILE"
  exit 1
fi

# 3) جسم الترحيل الفعلي موجود في ملف التنفيذ ذي الإصدار 20280208000000.
if [ ! -f "$MIGRATIONS_DIR/$TARGET_FILE" ]; then
  echo "Missing target migration file: $TARGET_FILE"
  exit 1
fi
if ! grep -q 'create table if not exists public\.aani_follow_list_visibility' \
  "$MIGRATIONS_DIR/$TARGET_FILE"; then
  echo "The executable body is missing from: $TARGET_FILE"
  exit 1
fi

# 4) ترتيب الإصدارات (ترتيب Supabase CLI = اسم الملف/الإصدار تصاعدياً).
target_line="$(grep -nx "$TARGET_VERSION" "$versions_file" | head -n1 | cut -d: -f1)"
if [ -z "$target_line" ]; then
  echo "Target migration $TARGET_VERSION is missing from $MIGRATIONS_DIR"
  exit 1
fi
for dep in "${DEPENDENCY_VERSIONS[@]}"; do
  if [ -z "${seen[$dep]:-}" ]; then
    echo "Dependency migration $dep is missing from $MIGRATIONS_DIR"
    exit 1
  fi
  dep_line="$(grep -nx "$dep" "$versions_file" | head -n1 | cut -d: -f1)"
  if [ "$dep_line" -ge "$target_line" ]; then
    echo "Migration order is wrong: $dep (line $dep_line) must come before $TARGET_VERSION (line $target_line)"
    exit 1
  fi
done
echo "Version order puts $TARGET_VERSION at line $target_line of $total_files, after its dependencies: ${DEPENDENCY_VERSIONS[*]}."

# 5) مشروع Supabase محلي مؤقت بإعداد المشروع الفعلي وكل ملفات migrations.
PROJECT_DIR="$(mktemp -d)"
cleanup() {
  (cd "$PROJECT_DIR" && supabase stop --no-backup) >/dev/null 2>&1 || true
  rm -rf "$PROJECT_DIR"
}
trap 'cleanup; rm -f "$versions_file"' EXIT

mkdir -p "$PROJECT_DIR/supabase"
cp "$SUPABASE_DIR/config.toml" "$PROJECT_DIR/supabase/config.toml"
if ! grep -qE '^[[:space:]]*project_id[[:space:]]*=' "$PROJECT_DIR/supabase/config.toml"; then
  {
    printf 'project_id = "aani-social-migration-order-ci"\n\n'
    cat "$PROJECT_DIR/supabase/config.toml"
  } > "$PROJECT_DIR/supabase/config.toml.tmp"
  mv "$PROJECT_DIR/supabase/config.toml.tmp" "$PROJECT_DIR/supabase/config.toml"
fi
mkdir -p "$PROJECT_DIR/supabase/migrations"
if [ -d "$SUPABASE_DIR/functions" ]; then
  cp -R "$SUPABASE_DIR/functions" "$PROJECT_DIR/supabase/functions"
fi
echo "Using project config: $SUPABASE_DIR/config.toml (copied to $PROJECT_DIR/supabase/config.toml)."

echo "===== STEP: supabase start (local stack) ====="
(cd "$PROJECT_DIR" && supabase start --ignore-health-check)
echo "===== OK: supabase start ====="

# الآن مجلد migrations كامل من المستودع قبل أي تطبيق للترحيلات.
rm -rf "$PROJECT_DIR/supabase/migrations"
cp -R "$MIGRATIONS_DIR" "$PROJECT_DIR/supabase/migrations"

DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
PSQL=(psql "$DB_URL" -v ON_ERROR_STOP=1 -q)

# 6) القاعدة المحلية جديدة وفارغة من مخطط التطبيق، ثم المخطط الأساسي السابق
#    لأول ترحيل (نسخة schema.sql عند أول إيداع 4f592ed قبل بدء سلسلة migrations).
empty_check="$("${PSQL[@]}" -At -c "select to_regclass('public.profiles') is null")"
if [ "$empty_check" != "t" ]; then
  echo "The local Supabase database is not empty: public.profiles already exists"
  exit 1
fi
BASE_SCHEMA="$SCRIPT_DIR/harness/pre_migrations_base_schema.sql"
echo "===== STEP: base schema before the first migration ($BASE_SCHEMA) ====="
"${PSQL[@]}" -f "$BASE_SCHEMA"
echo "===== OK: base schema before the first migration ====="

# 7) Supabase CLI يطبّق كل migrations/ بنفسه (ينشئ سجل schema_migrations ويديره).
echo "===== STEP: supabase db push --yes (all migrations, CLI order) ====="
set +e
(cd "$PROJECT_DIR" && supabase db push --yes) 2>&1 | tee "$PROJECT_DIR/push.log"
push_status="${PIPESTATUS[0]}"
set -e
if [ "$push_status" -ne 0 ]; then
  echo "===== FAILED: supabase db push (exit $push_status) ====="
  echo "Last migration(s) reported by the CLI:"
  grep 'Applying migration' "$PROJECT_DIR/push.log" | tail -n 5 || true
  echo "Error reported by the CLI:"
  grep -E '^ERROR:|^At statement:|^DETAIL:|^HINT:|^CONTEXT:' "$PROJECT_DIR/push.log" | tail -n 10 || true
  echo "Diagnostic: public.aani_user_popularity definition left in the database:"
  "${PSQL[@]}" -At -c "select pg_get_functiondef('public.aani_user_popularity(uuid)'::regprocedure)" 2>/dev/null | head -n 30 || true
  exit 1
fi
echo "===== OK: supabase db push ====="

# 8) سجل الترحيلات يطابق ملفات migrations/ بالضبط: لا ملف مُتجاوَز ولا زائد.
recorded="$("${PSQL[@]}" -At -c "select version from supabase_migrations.schema_migrations order by version")"
expected="$(cat "$versions_file")"
if [ "$recorded" != "$expected" ]; then
  echo "Recorded migration versions do not match the migration files."
  echo "--- expected ($total_files) ---"
  echo "$expected"
  echo "--- recorded ---"
  echo "$recorded"
  exit 1
fi
recorded_count="$("${PSQL[@]}" -At -c "select count(*) from supabase_migrations.schema_migrations")"
distinct_count="$("${PSQL[@]}" -At -c "select count(distinct version) from supabase_migrations.schema_migrations")"
if [ "$recorded_count" != "$total_files" ] || [ "$distinct_count" != "$total_files" ]; then
  echo "Migration history count mismatch: recorded=$recorded_count distinct=$distinct_count files=$total_files"
  exit 1
fi
target_name="$("${PSQL[@]}" -At -c "select name from supabase_migrations.schema_migrations where version = '$TARGET_VERSION'")"
if [ "$target_name" != "aani_hide_follow_lists_apply" ]; then
  echo "Unexpected migration name recorded for $TARGET_VERSION: $target_name"
  exit 1
fi
echo "supabase_migrations.schema_migrations records all $recorded_count migration files (no gaps, no duplicates)."

# 9) النتيجة الفعلية في القاعدة: الاعتماديات والترحيل الفعلي موجودة وصحيحة.
echo "===== STEP: assert dependencies and the hide-follow-lists objects exist ====="
"${PSQL[@]}" <<'SQL'
do $$
begin
  if to_regprocedure('public._aani_admin_require(text)') is null then
    raise exception '_aani_admin_require(text) is missing after the ordered migrations';
  end if;
  if to_regprocedure('public._aani_admin_write_audit(text,text,uuid,text,text,text,text,boolean)') is null then
    raise exception '_aani_admin_write_audit(...) is missing after the ordered migrations';
  end if;
  if to_regclass('public.aani_follow_list_visibility') is null then
    raise exception 'aani_follow_list_visibility is missing after the ordered migrations';
  end if;
  if to_regprocedure('public.aani_is_follow_list_hidden(uuid)') is null then
    raise exception 'aani_is_follow_list_hidden(uuid) is missing after the ordered migrations';
  end if;
  if to_regprocedure('public.aani_profile_follow_counts(uuid)') is null then
    raise exception 'aani_profile_follow_counts(uuid) is missing after the ordered migrations';
  end if;
  if to_regprocedure('public.aani_admin_hide_follow_lists(uuid)') is null
     or to_regprocedure('public.aani_admin_unhide_follow_lists(uuid)') is null then
    raise exception 'the hide/unhide admin RPCs are missing after the ordered migrations';
  end if;
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'follows'
      and policyname = 'aani_follow_list_hide_select_guard'
  ) then
    raise exception 'aani_follow_list_hide_select_guard is missing on public.follows';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_is_follow_list_hidden(uuid)', 'execute') then
    raise exception 'authenticated cannot execute aani_is_follow_list_hidden(uuid)';
  end if;
  if has_table_privilege('authenticated', 'public.aani_follow_list_visibility', 'select') then
    raise exception 'authenticated must not read public.aani_follow_list_visibility directly';
  end if;
end $$;
SQL
echo "===== OK: assert dependencies and the hide-follow-lists objects exist ====="

# 10) إخفاء الحسابات (20280213000001) ومسارات الحماية (20280213000002) ومنح
#     الحجز اليدوي (20280212000001): إعادة تطبيق الترحيلات فوق قاعدة تحمل
#     بيانات (idempotency) ثم اختبار SQL فعلي يشغّل استعلامات حقيقية بأدوار
#     authenticated و anon، ثم اختبار تزامن الإخفاء مع إنشاء/قبول المكالمة.
echo "===== STEP: re-apply the manual grant and hidden accounts migrations (idempotency) ====="
"${PSQL[@]}" -f "$MIGRATIONS_DIR/20280212000001_aani_admin_manual_reserved_username_grant.sql"
"${PSQL[@]}" -f "$MIGRATIONS_DIR/20280213000001_aani_admin_hidden_accounts.sql"
"${PSQL[@]}" -f "$MIGRATIONS_DIR/20280213000002_aani_hidden_account_security_paths.sql"
"${PSQL[@]}" -f "$MIGRATIONS_DIR/20280213000002_aani_hidden_account_security_paths.sql"
"${PSQL[@]}" -f "$MIGRATIONS_DIR/20280213000003_aani_hidden_push_dispatch_security.sql"
"${PSQL[@]}" -f "$MIGRATIONS_DIR/20280213000003_aani_hidden_push_dispatch_security.sql"
"${PSQL[@]}" -f "$MIGRATIONS_DIR/20280213000004_aani_push_worker_lock_ownership.sql"
"${PSQL[@]}" -f "$MIGRATIONS_DIR/20280213000004_aani_push_worker_lock_ownership.sql"
echo "===== OK: re-applied the migrations ====="

echo "===== STEP: hidden accounts SQL proof (roles, RLS, media, messaging, definer paths) ====="
"${PSQL[@]}" -f "$SCRIPT_DIR/aani_hidden_accounts.test.sql"
echo "===== OK: hidden accounts SQL proof ====="

echo "===== STEP: hidden account security paths SQL proof (media gates, calls, ICE, push, blocks, comments) ====="
"${PSQL[@]}" -f "$SCRIPT_DIR/aani_hidden_account_security_paths.test.sql"
echo "===== OK: hidden account security paths SQL proof ====="

echo "===== STEP: hiding an account vs creating/accepting a call (concurrency) ====="
bash "$SCRIPT_DIR/aani_hidden_call_race.sh" "$DB_URL"
echo "===== OK: hidden account call race ====="

echo "===== STEP: hidden push dispatch security SQL proof (gateway, cancellation, completion) ====="
"${PSQL[@]}" -f "$SCRIPT_DIR/aani_hidden_push_dispatch_security.test.sql"
echo "===== OK: hidden push dispatch security SQL proof ====="

echo "===== STEP: hiding an account vs the push worker (concurrency races A-F) ====="
bash "$SCRIPT_DIR/aani_hidden_push_race.sh" "$DB_URL"
echo "===== OK: hidden account push race ====="

echo "RESULT: PASS ($total_files migration files applied from an empty local Supabase database by supabase db push; schema_migrations has $recorded_count versions)"
