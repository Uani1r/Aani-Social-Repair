#!/usr/bin/env python3
"""
مولّد أصول شعار آني الرسمي (public/branding/aani-logo.svg) — مصدر واحد.
يُشغّل يدوياً: python3 scripts/branding/render-aani-branding.py
ويكتب:
  - Android mipmap-*/ic_launcher.png وic_launcher_round.png
  - Android drawable-v24/ic_launcher_foreground.xml (vector من المسارين الرسميين)
  - Android drawable/splash.png (خلفية سوداء + شعار أبيض)
  - iOS AppIcon-512@2x.png (1024x1024)
  - Web public/icons/*.png (Apple touch 180، 192، 512، maskable، notification)
يفشل بوضوح إذا غاب المصدر أو فشل التوليد. لا يعدّل المصدر أبداً.
"""

from __future__ import annotations

import os
import sys

try:
    from PIL import Image
except ImportError:
    print("Pillow is required: pip install Pillow", file=sys.stderr)
    sys.exit(1)

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PUBLIC_DIR = os.path.join(APP_DIR, "public")
ANDROID_RES = os.path.join(APP_DIR, "android", "app", "src", "main", "res")
IOS_APPICON = os.path.join(
    APP_DIR, "ios", "App", "App", "Assets.xcassets", "AppIcon.appiconset"
)

LOGO = os.path.join(PUBLIC_DIR, "branding", "aani-logo.svg")

DENSITIES = {
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}


def require_source() -> None:
    if not os.path.isfile(LOGO):
        print("missing logo source: " + LOGO, file=sys.stderr)
        sys.exit(1)


def render(src: str, size: tuple[int, int], target: str) -> None:
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with Image.open(src) as img:
        canvas = Image.new("RGBA", img.size, (0, 0, 0, 255))
        canvas.alpha_composite(img.convert("RGBA"))
        canvas = canvas.resize(size, Image.Resampling.LANCZOS)
        canvas.save(target, "PNG")
    print(f"rendered {os.path.relpath(target, APP_DIR)} ({size[0]}x{size[1]})")


def render_adaptive_foreground(size: int, target: str) -> None:
    """الرمز وحده بخلفية شفافة: خلفية الصورة (أسود) تُستبدل شفافة."""
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with Image.open(LOGO) as img:
        rgba = img.convert("RGBA")
        pixels = rgba.load()
        for y in range(rgba.height):
            for x in range(rgba.width):
                r, g, b, a = pixels[x, y]
                if r < 16 and g < 16 and b < 16:
                    pixels[x, y] = (0, 0, 0, 0)
        # داخل المنطقة الآمنة (66 من 108 = 61% من دائرة القناع) نضع الشعار 80%.
        inset = round(rgba.width * 0.10)
        inner = rgba.crop((inset, inset, rgba.width - inset, rgba.height - inset))
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        inner = inner.resize((round(size * 0.8), round(size * 0.8)), Image.Resampling.LANCZOS)
        offset = (size - inner.width) // 2
        canvas.alpha_composite(inner, (offset, offset))
        canvas.save(target, "PNG")
    print(f"rendered {os.path.relpath(target, APP_DIR)} ({size}x{size}, transparent)")


def write_vector_foreground() -> None:
    target = os.path.join(ANDROID_RES, "drawable-v24", "ic_launcher_foreground.xml")
    os.makedirs(os.path.dirname(target), exist_ok=True)
    xml = """<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="1080"
    android:viewportHeight="1080">
    <group
        android:translateX="65.8"
        android:translateY="65.8"
        android:scaleX="0.878"
        android:scaleY="0.878">
        <path
            android:fillColor="#FFFFFF"
            android:fillType="nonZero"
            android:pathData="M 454 188 C 459 178, 471 178, 476 188 L 761 800 C 766 810, 759 818, 748 818 H 633 C 624 818, 616 813, 613 804 L 465 480 L 317 804 C 314 813, 306 818, 297 818 H 182 C 171 818, 164 810, 169 800 L 454 188 Z" />
        <path
            android:fillColor="#FFFFFF"
            android:fillType="nonZero"
            android:pathData="M 556 184 C 584 214, 615 244, 652 272 C 674 289, 672 321, 646 333 L 636 338 L 827 803 C 830 810, 825 818, 817 818 H 794 C 789 818, 786 815, 784 810 L 533 266 C 526 250, 526 232, 533 216 L 543 188 C 546 181, 552 180, 556 184 Z" />
    </group>
</vector>
"""
    with open(target, "w", encoding="utf-8") as fh:
        fh.write(xml)
    print(f"wrote {os.path.relpath(target, APP_DIR)}")


def write_notification_vector() -> None:
    target = os.path.join(ANDROID_RES, "drawable", "ic_stat_aani.xml")
    os.makedirs(os.path.dirname(target), exist_ok=True)
    xml = """<?xml version="1.0" encoding="utf-8"?>
<!-- أيقونة الإشعار: الرمز الأبيض فقط بخلفية شفافة (بلا مستطيل أسود). -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="1080"
    android:viewportHeight="1080">
    <group
        android:translateX="32"
        android:translateY="32"
        android:scaleX="1.016"
        android:scaleY="1.016">
        <path
            android:fillColor="#FFFFFF"
            android:fillType="nonZero"
            android:pathData="M 454 188 C 459 178, 471 178, 476 188 L 761 800 C 766 810, 759 818, 748 818 H 633 C 624 818, 616 813, 613 804 L 465 480 L 317 804 C 314 813, 306 818, 297 818 H 182 C 171 818, 164 810, 169 800 L 454 188 Z" />
        <path
            android:fillColor="#FFFFFF"
            android:fillType="nonZero"
            android:pathData="M 556 184 C 584 214, 615 244, 652 272 C 674 289, 672 321, 646 333 L 636 338 L 827 803 C 830 810, 825 818, 817 818 H 794 C 789 818, 786 815, 784 810 L 533 266 C 526 250, 526 232, 533 216 L 543 188 C 546 181, 552 180, 556 184 Z" />
    </group>
</vector>
"""
    with open(target, "w", encoding="utf-8") as fh:
        fh.write(xml)
    print(f"wrote {os.path.relpath(target, APP_DIR)}")


def main() -> None:
    require_source()

    # 1) Android mipmap (ic_launcher وic_launcher_round).
    for density, size in DENSITIES.items():
        base = os.path.join(ANDROID_RES, f"mipmap-{density}")
        render(LOGO, (size, size), os.path.join(base, "ic_launcher.png"))
        render(LOGO, (size, size), os.path.join(base, "ic_launcher_round.png"))

    # 2) Android adaptive foreground XML (من المسارين الرسميين).
    write_vector_foreground()
    write_notification_vector()

    # 3) Android splash/splash-land/splash-port الحالية تُعاد من المصدر.
    splash_targets = [
        "drawable/splash.png",
        "drawable-land-mdpi/splash.png",
        "drawable-land-hdpi/splash.png",
        "drawable-land-xhdpi/splash.png",
        "drawable-land-xxhdpi/splash.png",
        "drawable-land-xxxhdpi/splash.png",
        "drawable-port-mdpi/splash.png",
        "drawable-port-hdpi/splash.png",
        "drawable-port-xhdpi/splash.png",
        "drawable-port-xxhdpi/splash.png",
        "drawable-port-xxxhdpi/splash.png",
    ]
    for rel in splash_targets:
        target = os.path.join(ANDROID_RES, rel)
        if os.path.isfile(target):
            with Image.open(target) as im:
                size = im.size
        else:
            size = (480, 320)
        render(LOGO, size, target)

    # 4) iOS AppIcon 1024x1024.
    render(LOGO, (1024, 1024), os.path.join(IOS_APPICON, "AppIcon-512@2x.png"))

    # 5) Web PNG icons.
    web = os.path.join(PUBLIC_DIR, "icons")
    render(LOGO, (180, 180), os.path.join(web, "apple-touch-icon-180.png"))
    render(LOGO, (192, 192), os.path.join(web, "icon-192.png"))
    render(LOGO, (512, 512), os.path.join(web, "icon-512.png"))
    render_adaptive_foreground(512, os.path.join(web, "icon-512-maskable.png"))
    render_adaptive_foreground(192, os.path.join(web, "aani-notification.png"))

    print("done: all Aani icons derived from " + LOGO)


if __name__ == "__main__":
    main()
