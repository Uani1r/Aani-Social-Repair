#!/usr/bin/env bash
# اختبار حارس مشروع إثبات Storage HTTP — بلا أسرار حقيقية وبلا أي اتصال.
#
# يُشغَّل في CI: يغطي الصيغتين المدعومتين، ورفض مشروع الإنتاج
# auqqqwfjxrxizlmeweka (مباشر ومجمّع)، واختلاف المشروع، والصيغ غير المدعومة،
# والعناوين الفارغة. أي حالة لا تطابق المتوقع تُفشل السكربت.

set -uo pipefail

here=$(dirname "$0")
guard="${here}/proof-guard.sh"
failures=0
total=0

expect() { # <exit> <substring|""> <api> <db> <label>
  local want_exit="$1" want_text="$2" api="$3" db="$4" label="$5"
  local out status
  total=$((total + 1))
  out=$(bash "$guard" "$api" "$db" 2>&1)
  status=$?

  if [ "$status" -ne "$want_exit" ]; then
    printf 'FAIL  %s — exit %s, expected %s\n      %s\n' "$label" "$status" "$want_exit" "$out"
    failures=$((failures + 1))
    return
  fi
  if [ -n "$want_text" ] && ! printf '%s' "$out" | grep -qF -- "$want_text"; then
    printf 'FAIL  %s — output must contain "%s"\n      %s\n' "$label" "$want_text" "$out"
    failures=$((failures + 1))
    return
  fi
  printf 'PASS  %s\n' "$label"
}

ref_ok=abcdefghijklmnopqrst
ref_other=zyxwvutsrqponmlkjihg
prod=auqqqwfjxrxizlmeweka
pooler=aws-0-eu-central-1.pooler.supabase.com

# 1) الصيغتان المدعومتان — مشروع واحد غير الإنتاج
expect 0 "target project: ${ref_ok}" \
  "https://${ref_ok}.supabase.co" \
  "postgresql://postgres:s3cret@db.${ref_ok}.supabase.co:5432/postgres" \
  'supported: direct db.<ref>.supabase.co'

expect 0 "target project: ${ref_ok}" \
  "https://${ref_ok}.supabase.co" \
  "postgresql://postgres.${ref_ok}:s3cret@${pooler}:6543/postgres" \
  'supported: pooler postgres.<ref>@'

expect 0 "not production" \
  "https://${ref_ok}.supabase.co/" \
  "postgres://postgres:s3cret@db.${ref_ok}.supabase.co:5432/postgres" \
  'supported: trailing slash + postgres:// scheme'

# 2) مشروع الإنتاج: يُرفض ولو تطابق العنوانان
expect 1 "is the production project" \
  "https://${prod}.supabase.co" \
  "postgresql://postgres:s3cret@db.${prod}.supabase.co:5432/postgres" \
  'refused: production ref (direct)'

expect 1 "is the production project" \
  "https://${prod}.supabase.co" \
  "postgresql://postgres.${prod}:s3cret@${pooler}:6543/postgres" \
  'refused: production ref (pooler)'

# 3) اختلاف المشروع بين API وDatabase
expect 1 "belongs to '${ref_other}'" \
  "https://${ref_ok}.supabase.co" \
  "postgresql://postgres:s3cret@db.${ref_other}.supabase.co:5432/postgres" \
  'refused: project mismatch (direct)'

expect 1 "belongs to '${ref_other}'" \
  "https://${ref_ok}.supabase.co" \
  "postgresql://postgres.${ref_other}:s3cret@${pooler}:6543/postgres" \
  'refused: project mismatch (pooler)'

# 4) الصيغ غير المدعومة
expect 1 "must start with https://" \
  "http://${ref_ok}.supabase.co" \
  "postgresql://postgres:s3cret@db.${ref_ok}.supabase.co:5432/postgres" \
  'refused: plain http API URL'

expect 1 "must be https://<ref>.supabase.co" \
  "https://${ref_ok}.example.com" \
  "postgresql://postgres:s3cret@db.${ref_ok}.supabase.co:5432/postgres" \
  'refused: API host is not <ref>.supabase.co'

expect 1 "must use postgres" \
  "https://${ref_ok}.supabase.co" \
  "mysql://user:s3cret@db.${ref_ok}.supabase.co:3306/postgres" \
  'refused: database URL is not postgres'

expect 1 "must be db.<ref>.supabase.co" \
  "https://${ref_ok}.supabase.co" \
  "postgresql://postgres:s3cret@localhost:5432/postgres" \
  'refused: database host is not Supabase'

expect 1 "must be db.<ref>.supabase.co" \
  "https://${ref_ok}.supabase.co" \
  "postgresql://postgres:s3cret@${pooler}:6543/postgres" \
  'refused: pooler user without postgres.<ref>'

# 5) العناوين الفارغة
expect 1 "PROOF_SUPABASE_URL is empty" \
  "" \
  "postgresql://postgres:s3cret@db.${ref_ok}.supabase.co:5432/postgres" \
  'refused: empty API URL'

expect 1 "PROOF_DATABASE_URL is empty" \
  "https://${ref_ok}.supabase.co" \
  "" \
  'refused: empty database URL'

# 6) لا تُطبع كلمة المرور في أي مخرج
secret_output=$(bash "$guard" "https://${ref_ok}.supabase.co" \
  "postgresql://postgres:s3cret@db.${ref_ok}.supabase.co:5432/postgres" 2>&1)
total=$((total + 1))
if printf '%s' "$secret_output" | grep -qF 's3cret'; then
  printf 'FAIL  the guard must never print the password\n      %s\n' "$secret_output"
  failures=$((failures + 1))
else
  printf 'PASS  the guard never prints the password\n'
fi

printf '\n%d/%d guard case(s) passed\n' "$((total - failures))" "$total"
[ "$failures" -eq 0 ]
