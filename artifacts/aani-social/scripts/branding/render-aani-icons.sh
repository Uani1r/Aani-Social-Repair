#!/usr/bin/env bash
# توليد أيقونات آني PNG من مصدر الشعار الوحيد (public/branding/aani-logo.svg).
#
# لماذا هذا الملف؟ PNG لا يمكن كتابتها باليد: يجب أن تُرسم من الـSVG بأداة
# تحويل حقيقية. لا بيئة تنفيذ في الجلسة التي عُدِّل فيها الشعار، فبقيت ملفات
# PNG القديمة كما هي، وهذا السكربت هو الطريقة الموثوقة لإعادة توليدها.
#
# الاستخدام (من جذر المستودع):
#   bash artifacts/aani-social/scripts/branding/render-aani-icons.sh
#
# المتطلبات: rsvg-convert (من حزمة librsvg). إن لم يكن مثبتاً:
#   macOS:  brew install librsvg
#   Debian: sudo apt-get install -y librsvg2-bin
#
# لا يعدّل هذا السكربت الشعار ولا ألوانه: يرسم المصدر نفسه بالمقاسات المطلوبة.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
PUBLIC_DIR="${APP_DIR}/public"
LOGO="${PUBLIC_DIR}/branding/aani-logo.svg"
MASKABLE="${PUBLIC_DIR}/icons/icon-maskable.svg"
NOTIFICATION="${PUBLIC_DIR}/icons/aani-notification.svg"

if ! command -v rsvg-convert >/dev/null 2>&1; then
  echo "rsvg-convert is required (librsvg). See the header of this script." >&2
  exit 1
fi

for file in "${LOGO}" "${MASKABLE}" "${NOTIFICATION}"; do
  if [[ ! -f "${file}" ]]; then
    echo "missing source: ${file}" >&2
    exit 1
  fi
done

render() {
  local source="$1" size="$2" target="$3"
  rsvg-convert --width "${size}" --height "${size}" --output "${PUBLIC_DIR}/${target}" "${source}"
  echo "rendered ${target} (${size}x${size}) from $(basename "${source}")"
}

# أيقونات التطبيق: خلفية سوداء (#000000) وشعار أبيض، من المصدر نفسه.
render "${LOGO}" 180 "icons/apple-touch-icon-180.png"
render "${LOGO}" 192 "icons/icon-192.png"
render "${LOGO}" 512 "icons/icon-512.png"

# النسخة maskable: الشعار داخل المنطقة الآمنة (80%) والخلفية تملأ الإطار.
render "${MASKABLE}" 512 "icons/icon-512-maskable.png"

# أيقونة الإشعار: شعار أبيض بخلفية شفافة (بلا المستطيل الأسود).
render "${NOTIFICATION}" 192 "icons/aani-notification.png"

echo "done: the PNG icons are now derived from public/branding/aani-logo.svg"

# أيقونات المنصات الأصلية (Android mipmap وadaptive وsplash، وiOS AppIcon وSplash)
# من الشعار الرسمي نفسه (Pillow) — تُشغَّل قبل كل بناء للـAPK أوiOS.
if command -v python3 >/dev/null 2>&1 && python3 -c 'import PIL' >/dev/null 2>&1; then
  python3 "${SCRIPT_DIR}/render-aani-branding.py"
else
  echo "python3 with Pillow is required for the Android/iOS app icons (pip install Pillow)." >&2
  exit 1
fi
