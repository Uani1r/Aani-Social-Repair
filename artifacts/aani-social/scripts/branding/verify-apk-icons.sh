#!/usr/bin/env bash
# التحقق من موارد أيقونات شعار آني داخل APK المبني فعلاً — بعد `assembleDebug`.
#
# الاستخدام (من جذر المستودع):
#   bash artifacts/aani-social/scripts/branding/verify-apk-icons.sh \
#     <path/to/app-debug.apk> [path/to/merged/AndroidManifest.xml]
#
# يقرأ جدول الموارد المعبأ بـaapt2 (Android SDK build-tools) ويفشل بوضوح إذا غاب
# aapt2 أو غاب أي مورد مطلوب (mipmap/ic_launcher، mipmap/ic_launcher_round،
# drawable/ic_launcher_foreground، drawable/ic_stat_aani، color/ic_launcher_background
# باللون الأسود #ff000000) أو ظهر مرجع قديم (mipmap/ic_launcher_foreground)،
# ويتحقق من البيان المدمج (icon وroundIcon وdefault_notification_icon) ومن بكسل
# أيقونة التطبيق المعبأة (زاوية سوداء معتمة ورمز أبيض).
#
# ملاحظة: تُكتب مخرجات aapt2 في ملفات مؤقتة ثم تُقرأ (لا `| grep -q` مع pipefail:
# إغلاق grep المبكر للأنبوب كان يُفشل printf بـBroken pipe).

set -euo pipefail

APK="${1:-}"
MANIFEST="${2:-}"

fail() {
  echo "::error::$*" >&2
  exit 1
}

[[ -n "$APK" ]] || fail "usage: verify-apk-icons.sh <app-debug.apk> [AndroidManifest.xml]"
[[ -f "$APK" ]] || fail "APK not found: $APK"

# aapt2 من Android SDK (build-tools). نفضّل 36.0.0 ثم أحدث نسخة متاحة.
find_aapt2() {
  local root version
  for root in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}"; do
    [[ -n "$root" && -d "$root/build-tools" ]] || continue
    if [[ -x "$root/build-tools/36.0.0/aapt2" ]]; then
      printf '%s\n' "$root/build-tools/36.0.0/aapt2"
      return 0
    fi
    for version in $(ls -1 "$root/build-tools" 2>/dev/null | sort -Vr); do
      if [[ -x "$root/build-tools/$version/aapt2" ]]; then
        printf '%s\n' "$root/build-tools/$version/aapt2"
        return 0
      fi
    done
  done
  return 1
}

AAPT2="${AAPT2:-$(find_aapt2 || true)}"
[[ -n "$AAPT2" && -x "$AAPT2" ]] || fail "aapt2 not found in ANDROID_HOME/build-tools (Android SDK build-tools)"
echo "aapt2: $AAPT2"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

RESOURCES="$WORK/resources.txt"
"$AAPT2" dump resources "$APK" > "$RESOURCES"
test -s "$RESOURCES" || fail "aapt2 dump resources produced no output"

show_icon_resources() {
  echo "--- packaged icon resources ---" >&2
  grep -iE 'ic_launcher|ic_stat_aani' "$RESOURCES" >&2 || true
}

# 1) الموارد المعبأة المطلوبة موجودة فعلاً في جدول الموارد.
require_resource() {
  local name="$1"
  if ! grep -qE "resource 0x[0-9a-f]+ ${name}\$" "$RESOURCES"; then
    show_icon_resources
    fail "missing packaged resource: ${name}"
  fi
  echo "OK: packaged resource ${name}"
}

require_resource "mipmap/ic_launcher"
require_resource "mipmap/ic_launcher_round"
require_resource "drawable/ic_launcher_foreground"
require_resource "drawable/ic_stat_aani"
require_resource "color/ic_launcher_background"

# 2) لا مورد قديم mipmap/ic_launcher_foreground في الحزمة (المرجع انتقل إلى @drawable).
if grep -qE "resource 0x[0-9a-f]+ mipmap/ic_launcher_foreground\$" "$RESOURCES"; then
  show_icon_resources
  fail "old mipmap/ic_launcher_foreground is still packaged"
fi
echo "OK: no old mipmap/ic_launcher_foreground"

# 3) لون خلفية الأيقونة التكيفية أسود معتم #ff000000 في الموارد المعبأة.
if ! awk '
  /resource 0x[0-9a-f]+ color\/ic_launcher_background$/ { found = 1; next }
  found && /#ff000000/ { ok = 1; exit }
  found && /resource 0x/ { exit }
  END { exit ok ? 0 : 1 }
' "$RESOURCES"; then
  echo "--- color/ic_launcher_background entry ---" >&2
  grep -A3 'color/ic_launcher_background' "$RESOURCES" >&2 || true
  fail "color/ic_launcher_background is not #ff000000 in the packaged APK"
fi
echo "OK: packaged color/ic_launcher_background = #ff000000"

# 4) البيان المعبأ: icon وroundIcon وmeta-data لأيقونة الإشعارات مراجع موارد (0x7f…).
XMLTREE="$WORK/manifest.xmltree"
"$AAPT2" dump xmltree --file AndroidManifest.xml "$APK" > "$XMLTREE"
test -s "$XMLTREE" || fail "aapt2 dump xmltree produced no output for AndroidManifest.xml"

if ! grep -qE 'android:icon\(0x[0-9a-f]+\)=[^"]*0x7f[0-9a-f]+' "$XMLTREE"; then
  grep -E 'android:icon' "$XMLTREE" >&2 || true
  fail "the packaged manifest android:icon is not a resource reference"
fi
echo "OK: packaged manifest android:icon -> resource reference"
if ! grep -qE 'android:roundIcon\(0x[0-9a-f]+\)=[^"]*0x7f[0-9a-f]+' "$XMLTREE"; then
  grep -E 'android:roundIcon' "$XMLTREE" >&2 || true
  fail "the packaged manifest android:roundIcon is not a resource reference"
fi
echo "OK: packaged manifest android:roundIcon -> resource reference"

META="$WORK/meta-data.txt"
grep -A4 'com.google.firebase.messaging.default_notification_icon' "$XMLTREE" > "$META" || true
if ! grep -qE 'android:resource\(0x[0-9a-f]+\)=[^"]*0x7f[0-9a-f]+' "$META"; then
  cat "$META" >&2 || true
  fail "default_notification_icon is missing or is not a resource reference in the packaged manifest"
fi
echo "OK: packaged manifest default_notification_icon -> resource reference"

# 5) البيان المدمج (إن وُجد): المراجع الصحيحة ولا مرجع قديم.
if [[ -n "$MANIFEST" && -f "$MANIFEST" ]]; then
  grep -Eq 'android:icon="@mipmap/ic_launcher"|android:icon="@0x7f' "$MANIFEST" \
    || fail "merged manifest android:icon is not the launcher icon"
  grep -Eq 'android:roundIcon="@mipmap/ic_launcher_round"|android:roundIcon="@0x7f' "$MANIFEST" \
    || fail "merged manifest android:roundIcon is not the round launcher icon"
  grep -q 'com.google.firebase.messaging.default_notification_icon' "$MANIFEST" \
    || fail "merged manifest lost default_notification_icon"
  grep -Eq '@drawable/ic_stat_aani|@0x7f' "$MANIFEST" \
    || fail "merged manifest lost the notification icon reference"
  if grep -q '@mipmap/ic_launcher_foreground' "$MANIFEST"; then
    fail "merged manifest still references @mipmap/ic_launcher_foreground"
  fi
  echo "OK: merged manifest references the packaged launcher icons"
else
  echo "note: merged manifest path not provided; the packaged manifest was checked with aapt2"
fi

# 6) بكسل أيقونة التطبيق المعبأة: زاوية سوداء معتمة ورمز أبيض (من الشعار الرسمي).
LAUNCHER_PNG="$(awk '
  /resource 0x[0-9a-f]+ mipmap\/ic_launcher$/ { found = 1; next }
  found && /\(file\) res\/.*\.png/ {
    if (match($0, /res\/[^ ]+\.png/)) { print substr($0, RSTART, RLENGTH); exit }
  }
  found && /resource 0x/ { exit }
' "$RESOURCES")"
[[ -n "$LAUNCHER_PNG" ]] || fail "no packaged PNG entry for mipmap/ic_launcher"
echo "packaged launcher png: $LAUNCHER_PNG"

unzip -p "$APK" "$LAUNCHER_PNG" > "$WORK/launcher.png"
python3 - "$WORK/launcher.png" <<'PY'
import sys

try:
    from PIL import Image
except ImportError:
    print("Pillow is required to read the packaged PNG", file=sys.stderr)
    sys.exit(1)

path = sys.argv[1]
with Image.open(path) as opened:
    image = opened.convert("RGBA")

width, height = image.size
corner = image.getpixel((0, 0))
if not (corner[3] > 250 and corner[0] < 16 and corner[1] < 16 and corner[2] < 16):
    raise SystemExit(f"packaged launcher corner is not opaque black: {corner}")

step = max(1, min(width, height) // 64)
white = 0
total = 0
for y in range(0, height, step):
    for x in range(0, width, step):
        red, green, blue, alpha = image.getpixel((x, y))
        total += 1
        if alpha > 250 and red > 240 and green > 240 and blue > 240:
            white += 1
if white / max(1, total) < 0.02:
    raise SystemExit("packaged launcher has no white mark")

print(f"OK: packaged launcher.png {width}x{height} is black with the white mark")
PY

echo "OK: packaged APK icon resources verified with aapt2"
