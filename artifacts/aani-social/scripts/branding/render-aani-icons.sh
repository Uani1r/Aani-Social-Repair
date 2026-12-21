#!/usr/bin/env bash
# توليد كل أصول شعار آني من المصدر الوحيد (public/branding/aani-logo.svg).
#
# الاستخدام (من جذر المستودع):
#   bash artifacts/aani-social/scripts/branding/render-aani-icons.sh
#
# المتطلبات:
#   - rsvg-convert (librsvg) لتحويل SVG إلى PNG:
#       Debian/Ubuntu: sudo apt-get install -y librsvg2-bin
#       macOS:         brew install librsvg
#   - python3 مع Pillow لمعالجة صور PNG الناتجة:
#       pip install Pillow
#
# لا يعدّل هذا السكربت المصدر، ولا يعتبر نجاح ملف واحد دليلاً على نجاح الباقي:
# كل ملفات PNG تُولَّد وتُتحقق (الأبعاد والبكسلات) ويفشل السكربت عند أي نقص.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v rsvg-convert >/dev/null 2>&1; then
  echo "rsvg-convert is required (librsvg): apt-get install -y librsvg2-bin / brew install librsvg" >&2
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 is required to render the Aani brand icons." >&2
  exit 1
fi

if ! python3 -c 'import PIL' >/dev/null 2>&1; then
  echo "python3 with Pillow is required (pip install Pillow)." >&2
  exit 1
fi

python3 "${SCRIPT_DIR}/render-aani-branding.py"

echo "done: every Aani icon comes from public/branding/aani-logo.svg"
