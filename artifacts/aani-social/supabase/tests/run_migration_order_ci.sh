#!/usr/bin/env bash
# =====================================================================
# ترتيب الترحيلات من قاعدة فارغة (PostgreSQL 17 — لا Supabase سحابي ولا إنتاج).
#
# Supabase CLI يُطبّق ملفات migrations/ بترتيب إصدارها (أول 14 رقماً) كما هي في
# المجلد، ويسجّل كل إصدار مفتاحاً أساسياً في supabase_migrations.schema_migrations.
# هذا المشغّل يفعل الشيء نفسه من قاعدة فارغة تماماً، بلا ترتيب يدوي يتجاوز
# ترتيب المجلد:
#   1. متطلبات Supabase المحلية اللازمة (sandbox_bootstrap.sql): الأدوار
#      anon/authenticated/service_role، ومخططات auth/storage/extensions/realtime
#      ودوال auth.uid()/auth.role()/realtime.topic().
#   2. مخطط التطبيق الأساسي (fresh_schema_cloudflare_r2.sql): الجداول التي سبقت
#      سجل الترحيلات (profiles، follows، posts ...).
#   3. supabase_migrations.schema_migrations كما ينشئها CLI: version مفتاح أساسي.
#   4. المرور على ملفات migrations/ بترتيب المجلد (الإصدار تصاعدياً) وتطبيق
#      الترحيلات المطلوبة لهذه الميزة بذلك الترتيب نفسه: ملف التوافق 20261230082052
#      (تعليقات فقط)، ثم اعتماديات الإدارة الأربعة، ثم ملف التنفيذ الفعلي
#      20280208000000_aani_hide_follow_lists_apply.sql.
#   5. إثبات أن ترتيب المجلد يضع التنفيذ الفعلي بعد اعتمادياته، وأنه يُطبَّق بنجاح
#      وأن إصداراته سُجّلت بلا تكرار.
#
# أي فشل في أي خطوة => خروج غير صفري (لا || true ولا إخفاء أخطاء).
# المتطلبات: psql، DATABASE_URL (اتصال إداري بقاعدة اختبار فارغة).
# =====================================================================
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required (admin connection to an empty test DB)}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATIONS_DIR="$SCRIPT_DIR/../migrations"
PSQL=(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q)

TARGET_VERSION="20280208000000"
TARGET_FILE="20280208000000_aani_hide_follow_lists_apply.sql"
COMPAT_VERSION="20261230082052"
COMPAT_FILE="20261230082052_aani_hide_follow_lists.sql"

# الترحيلات المطلوبة لهذه الميزة (الاعتماديات + التوافق + التنفيذ الفعلي).
# الاختيار هنا فقط؛ الترتيب يأتي من المجلد في الخطوة 4.
declare -A required=(
  [20261230082052]="compat"
  [20271201000000]="admin rbac"
  [20271201000001]="admin actions and audit"
  [20280102000000]="admin permission management"
  [20280120000000]="admin gifts grant delegation"
  [20280208000000]="hide follow lists apply"
)

run_step() {
  local name="$1"; shift
  echo "===== STEP: $name ====="
  "$@"
  echo "===== OK: $name ====="
}

# 1) متطلبات Supabase المحلية اللازمة.
run_step "supabase local prerequisites" \
  "${PSQL[@]}" -f "$SCRIPT_DIR/sandbox_bootstrap.sql"

# 2) مخطط التطبيق الأساسي (ما سبق سجل الترحيلات).
run_step "base application schema" \
  "${PSQL[@]}" -f "$SCRIPT_DIR/../fresh_schema_cloudflare_r2.sql"

# 3) سجل الترحيلات كما ينشئه Supabase CLI (version مفتاح أساسي).
run_step "supabase_migrations.schema_migrations" \
  "${PSQL[@]}" -c "
    create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (
      version text primary key,
      statements text[],
      name text
    );"

# ملف التوافق التاريخي بلا SQL تنفيذي: تعليقات وأسطر فارغة فقط.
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

# التنفيذ الفعلي يحمل جسم الترحيل.
if ! grep -q 'create table if not exists public\.aani_follow_list_visibility' \
  "$MIGRATIONS_DIR/$TARGET_FILE"; then
  echo "The executable body is missing from: $TARGET_FILE"
  exit 1
fi

# ترتيب المجلد نفسه: أسماء الملفات مرتبة كما يُرتّبها Supabase CLI (الإصدار).
shopt -s nullglob
files=("$MIGRATIONS_DIR"/*.sql)
if [ "${#files[@]}" -eq 0 ]; then
  echo "No migration files found in $MIGRATIONS_DIR"
  exit 1
fi
names=()
while IFS= read -r name; do
  names+=("$name")
done < <(for f in "${files[@]}"; do basename "$f"; done | LC_ALL=C sort)

declare -A index_of=()
position=0
for name in "${names[@]}"; do
  position=$((position + 1))
  version="${name%%_*}"
  if [[ ! "$version" =~ ^[0-9]{14}$ ]]; then
    echo "Invalid migration name (missing 14-digit version prefix): $name"
    exit 1
  fi
  index_of["$version"]=$position
done

for version in "${!required[@]}"; do
  if [ -z "${index_of[$version]:-}" ]; then
    echo "Required migration $version is missing from $MIGRATIONS_DIR"
    exit 1
  fi
done

target_index="${index_of[$TARGET_VERSION]}"
echo "Folder order puts $TARGET_FILE at position $target_index of ${#names[@]}."
for version in "${!required[@]}"; do
  if [ "$version" != "$TARGET_VERSION" ] && [ "${index_of[$version]}" -ge "$target_index" ]; then
    echo "Migration order is wrong: $version sorts at ${index_of[$version]}, after the target at $target_index"
    exit 1
  fi
done

# 4) التطبيق بترتيب المجلد (وليس بترتيب مكتوب في هذا الملف).
applied=0
position=0
for name in "${names[@]}"; do
  position=$((position + 1))
  version="${name%%_*}"
  if [ -z "${required[$version]:-}" ]; then
    continue
  fi
  stem="${name%.sql}"
  migration_name="${stem#*_}"
  echo "===== APPLY (folder position $position): $name ====="
  "${PSQL[@]}" -f "$MIGRATIONS_DIR/$name"
  "${PSQL[@]}" -c "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$migration_name');"
  applied=$((applied + 1))
done
echo "Applied $applied migrations in folder order."

# 5) إثبات النتيجة: الإصدارات مسجّلة بلا تكرار، والتنفيذ الفعلي أنشأ كائناً فعلياً.
recorded="$("${PSQL[@]}" -At -c "select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations")"
expected="20261230082052,20271201000000,20271201000001,20280102000000,20280120000000,20280208000000"
if [ "$recorded" != "$expected" ]; then
  echo "Recorded migration versions are unexpected: $recorded (expected $expected)"
  exit 1
fi

target_name="$("${PSQL[@]}" -At -c "select name from supabase_migrations.schema_migrations where version = '$TARGET_VERSION'")"
if [ "$target_name" != "aani_hide_follow_lists_apply" ]; then
  echo "Unexpected migration name recorded for $TARGET_VERSION: $target_name"
  exit 1
fi

echo "===== STEP: assert the hide-follow-lists objects exist ====="
"${PSQL[@]}" <<'SQL'
do $$
begin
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
echo "===== OK: assert the hide-follow-lists objects exist ====="

echo "RESULT: PASS (migrations applied from an empty database in folder order)"
