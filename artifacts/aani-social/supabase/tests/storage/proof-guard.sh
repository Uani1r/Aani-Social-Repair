#!/usr/bin/env bash
# حارس مشروع إثبات Storage HTTP — يُشغَّل قبل أي اتصال بقاعدة أو Storage.
#
#   bash proof-guard.sh <proof_supabase_url> <proof_database_url>
#
# يقبل صيغتين فقط لعنوان القاعدة، ويستخرج منهما مرجع المشروع (ref):
#   postgresql://postgres:<pass>@db.<ref>.supabase.co:5432/postgres
#   postgresql://postgres.<ref>:<pass>@<region>.pooler.supabase.com:6543/postgres
#
# ويرفض، بخروج 1 ورسالة تسمّي السبب:
#   * مشروع الإنتاج auqqqwfjxrxizlmeweka — حتى لو تطابق العنوانان،
#   * اختلاف مرجع القاعدة عن مرجع الواجهة،
#   * عنوان واجهة ليس https://<ref>.supabase.co،
#   * عنوان قاعدة ليس postgres/postgresql أو ليس مضيف Supabase بالصيغتين أعلاه،
#   * أي عنوان فارغ.
#
# عند النجاح يطبع "target project: <ref>" ويخرج 0. لا يطبع أي كلمة مرور.

set -uo pipefail

PRODUCTION_REF="${PROOF_PRODUCTION_REF:-auqqqwfjxrxizlmeweka}"

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

api_url="${1:-}"
db_url="${2:-}"

[ -n "$api_url" ] || fail 'refuse: PROOF_SUPABASE_URL is empty'
[ -n "$db_url" ] || fail 'refuse: PROOF_DATABASE_URL is empty'

case "$api_url" in
  https://*) ;;
  *) fail 'refuse: PROOF_SUPABASE_URL must start with https://' ;;
esac

api_host=$(printf '%s' "$api_url" | sed -E 's#^[A-Za-z][A-Za-z0-9+.-]*://([^/:?#]+).*#\1#')
api_ref=$(printf '%s' "$api_host" | sed -nE 's#^([a-z0-9]+)\.supabase\.co$#\1#p')
if [ -z "$api_ref" ]; then
  fail "refuse: PROOF_SUPABASE_URL must be https://<ref>.supabase.co (got host '${api_host}')"
fi

db_scheme=$(printf '%s' "$db_url" | sed -E 's#^([A-Za-z][A-Za-z0-9+.-]*)://.*#\1#')
case "$db_scheme" in
  postgres | postgresql) ;;
  *) fail "refuse: PROOF_DATABASE_URL must use postgres:// or postgresql:// (got '${db_scheme}')" ;;
esac

db_host=$(printf '%s' "$db_url" | sed -E 's#^[A-Za-z][A-Za-z0-9+.-]*://([^/@]*@)?([^/:?]+).*#\2#')
db_user=$(printf '%s' "$db_url" | sed -E 's#^[A-Za-z][A-Za-z0-9+.-]*://([^:/@]+).*#\1#')

db_ref=''
case "$db_host" in
  db.*.supabase.co)
    db_ref=${db_host#db.}
    db_ref=${db_ref%%.supabase.co}
    ;;
  *.pooler.supabase.com)
    case "$db_user" in
      postgres.*) db_ref=${db_user#postgres.} ;;
    esac
    ;;
esac
if [ -z "$db_ref" ]; then
  fail "refuse: PROOF_DATABASE_URL must be db.<ref>.supabase.co or postgres.<ref>@<region>.pooler.supabase.com (got host '${db_host}')"
fi

# مشروع الإنتاج: يُرفض دائماً، ولو تطابق عنوان API مع عنوان القاعدة.
if [ "$api_ref" = "$PRODUCTION_REF" ] || [ "$db_ref" = "$PRODUCTION_REF" ]; then
  fail "refuse: '${PRODUCTION_REF}' is the production project; this proof runs on an isolated project only"
fi

if [ "$db_ref" != "$api_ref" ]; then
  fail "refuse: PROOF_DATABASE_URL belongs to '${db_ref}' but PROOF_SUPABASE_URL is '${api_ref}'"
fi

printf 'target project: %s (database and API match, not production)\n' "$api_ref"
