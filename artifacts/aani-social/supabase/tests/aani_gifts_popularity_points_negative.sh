#!/usr/bin/env bash
# =====================================================================
# حالات الفشل الآمن للترحيل 20280113000000_aani_gifts_popularity_points.sql:
#   غياب هدية، وتكرار اسمها، واختلاف سعرها (في أول قائمة الهدايا وآخرها).
# كل حالة في معاملة واحدة (`psql -1`) ثم الترحيل نفسه:
#   - يجب أن يفشل الترحيل برسالة واضحة؛
#   - وبعد التراجع يجب أن تبقى النقاط القديمة (1/2/5/12/30) والأسعار والصور
#     وحالة التفعيل كما هي — لا تحديث جزئي ولا تعديل على غير popularity_points.
# لا يتصل بأي Supabase حقيقي: يعمل على PostgreSQL المؤقت في CI وحده.
# =====================================================================
set -euo pipefail

MIGRATION="artifacts/aani-social/supabase/migrations/20280113000000_aani_gifts_popularity_points.sql"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)

fail() {
  echo "::error::$1"
  exit 1
}

# يتأكد أن البيانات عادت كما كانت قبل المحاولة الفاشلة (النقاط القديمة).
assert_unchanged() {
  local label="$1"
  psql -X -q -v ON_ERROR_STOP=1 <<SQL
do \$\$
declare
  v_points integer;
  v_prices integer;
  v_images integer;
  v_inactive integer;
begin
  select count(*) into v_points
  from public.gifts
  where (name, popularity_points) in (
    ('وردة', 1), ('قلب', 2), ('تاج', 5), ('جوهرة', 12), ('تاج ذهبي', 30)
  );
  if v_points <> 5 then
    raise exception 'FAIL (${label}): partial update left % old-points rows', v_points;
  end if;

  select count(*) into v_prices
  from public.gifts
  where (name, price) in (
    ('وردة', 5), ('قلب', 10), ('تاج', 25), ('جوهرة', 50), ('تاج ذهبي', 100)
  );
  if v_prices <> 5 then
    raise exception 'FAIL (${label}): prices changed to % expected rows', v_prices;
  end if;

  select count(*) into v_images
  from public.gifts
  where image_url = 'gift-fixture/' || name || '.png';
  if v_images <> 5 then
    raise exception 'FAIL (${label}): image_url changed (% rows)', v_images;
  end if;

  select count(*) into v_inactive
  from public.gifts where is_active = false;
  if v_inactive <> 1 then
    raise exception 'FAIL (${label}): is_active changed (% inactive rows)', v_inactive;
  end if;

  raise notice 'PASS (${label}): the failed migration rolled back with no partial update';
end \$\$;
SQL
}

# يشغّل الترحيل بعد إدخال الخلل في معاملة واحدة: يجب أن يفشل.
run_expect_failure() {
  local label="$1"
  local fixture="$2"
  local log
  if log=$("${PSQL[@]}" -1 <<SQL 2>&1
$fixture
\i $MIGRATION
SQL
  ); then
    fail "the migration did not fail for ${label}"
  fi
  if ! grep -q 'gift\|must\|price\|expected' <<<"$log"; then
    echo "$log"
    fail "the failure for ${label} has no clear gift/price message"
  fi
  echo "OK (${label}): the migration failed safely"
  assert_unchanged "$label"
}

# 1) غياب هدية: تُحذف «تاج» — يفشل الترحيل بعد تحديث الهدايا السابقة عليه،
#    والتراجع يعيد حتى الهدايا التي سبق تحديثها.
run_expect_failure "missing gift" \
  "delete from public.gifts where name = 'تاج';"

# 2) تكرار الاسم: صف ثانٍ باسم «وردة» — يفشل الترحيل قبل أي تحديث.
run_expect_failure "duplicate name" \
  "insert into public.gifts (name, price, popularity_points, image_url, is_active)
   values ('وردة', 5, 1, 'gift-fixture/وردة.png', true);"

# 3) اختلاف السعر في أول هدية — يفشل الترحيل قبل أي تحديث.
run_expect_failure "price mismatch (first gift)" \
  "update public.gifts set price = 7 where name = 'وردة';"

# 4) اختلاف السعر في آخر هدية — تحديث الهدايا الأربع السابقة ثم يفشل،
#    والتراجع يعيدها كلها (لا تحديث جزئي).
run_expect_failure "price mismatch (last gift)" \
  "update public.gifts set price = 120 where name = 'تاج ذهبي';"

echo "OK: every failed migration case rolled back with no partial update"
