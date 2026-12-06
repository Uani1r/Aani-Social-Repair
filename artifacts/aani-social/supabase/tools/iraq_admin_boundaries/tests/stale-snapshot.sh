#!/usr/bin/env bash
# اللقطة القديمة: إذا تغيّر اسم صف بعد تصدير اللقطة، يجب أن يُفشل الاستيراد
# المعاملة كلها ويتراجع — لا أن يمرّ بتحديث صفر صفوف لأن boundary القديم صالح
# كافٍ للفحص الختامي. ثم يُعاد الاسم ويُقبل الاستيراد على البيانات المطابقة.
#
# يتطلب: قاعدة postgis محلية عليها المخطط والبذور (harness) واستيراد مطبَّق مرة.
# متغيرات الاتصال: PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE كما في psql.
#
# الاستخدام: stale-snapshot.sh <import.sql> <out dir>
#   <import.sql> ملف الاستيراد المولَّد (out/import.sql)
#   <out dir>    مجلد مؤقت لملف الخطأ

set -euo pipefail

sql_file="${1:?missing import.sql path}"
out_dir="${2:?missing out directory}"
mkdir -p "$out_dir"

BOX="POLYGON((10 10, 10.1 10, 10.1 10.1, 10 10.1, 10 10))"
WA_LABEL="واسط (بعد اللقطة)"
err="$out_dir/stale-snapshot.err"

run() {
  psql -X -q -v ON_ERROR_STOP=1 "$@"
}

fail() {
  echo "iraq_admin_boundaries_stale_snapshot: $1" >&2
  exit 1
}

box_sql="st_setsrid(st_multi(st_geomfromtext('$BOX', 4326)), 4326)"

# أ) إعادة تطبيق الاستيراد على بيانات مطابقة تنجح (حتمية، بلا فشل).
run -f "$sql_file"

# ب) محاكاة لقطة قديمة: اسم واسط تغيّر بعد التصدير، وبغداد لها حدود صالحة قديمة
#    (مربّع 10/10) فلا يكفي الفحص الختامي وحده. معرّف واسط (…019) الأخير في
#    الترتيب، فتحديث بغداد يسبقه ويُكتب، ثم يجب أن يتراجع هو أيضاً.
run -c "update public.iq_governorates set boundary = $box_sql where code = 'BG'"
run -c "update public.iq_governorates set name_ar = '$WA_LABEL' where code = 'WA'"

# ج) الاستيراد يجب أن يفشل: صفر صفوف لواسط (اسمه تغيّر) يُلغي المعاملة.
if psql -X -v ON_ERROR_STOP=1 -f "$sql_file" 2>"$err"; then
  fail "the import must fail when the snapshot no longer matches the database"
fi
grep -q "boundary import: governorate" "$err" || fail "the import did not report the failing governorate"
grep -q "affected 0 rows" "$err" || fail "the import did not report zero affected rows"

# د) التراجع: بغداد عادت إلى مربّع اللقطة القديمة، وواسط باسمه بعد اللقطة،
#    والحدود المستوردة سابقاً لم تُمسّ.
equals=$(psql -X -At -c "select st_equals(boundary, $box_sql) from public.iq_governorates where code = 'BG'")
[ "$equals" = "t" ] || fail "the failed import did not roll back Baghdad's boundary"

name=$(psql -X -At -c "select name_ar from public.iq_governorates where code = 'WA'")
[ "$name" = "$WA_LABEL" ] || fail "the failed import changed Wasit's name"

kept=$(psql -X -At -c "select count(*) from public.iq_governorates where boundary is not null")
[ "$kept" = "18" ] || fail "expected 18 imported governorate boundaries after the rollback, got $kept"

# هـ) بعد إعادة الاسم يقبل الاستيراد، وتُكتب حدود بغداد الحقيقية.
run -c "update public.iq_governorates set name_ar = 'واسط' where code = 'WA'"
run -f "$sql_file"

equals=$(psql -X -At -c "select st_equals(boundary, $box_sql) from public.iq_governorates where code = 'BG'")
[ "$equals" = "f" ] || fail "the import did not rewrite Baghdad's boundary after the name was restored"

valid=$(psql -X -At -c "select count(*) from public.iq_governorates where boundary is not null and st_isvalid(boundary)")
[ "$valid" = "18" ] || fail "expected 18 valid governorate boundaries after re-applying the import, got $valid"

echo "iraq_admin_boundaries_stale_snapshot: all assertions passed"
