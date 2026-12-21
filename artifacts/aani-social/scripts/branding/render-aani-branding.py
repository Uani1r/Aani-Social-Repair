#!/usr/bin/env python3
"""
مولّد أصول شعار آني الرسمية — المصدر الوحيد public/branding/aani-logo.svg (512×512).

التحويل SVG → PNG بمحوّل حقيقي (rsvg-convert من librsvg)، وPillow يعالج صور
PNG الناتجة فقط (لا يفتح SVG إطلاقاً). يُشغّل يدوياً أو عبر GitHub Actions:

    bash artifacts/aani-social/scripts/branding/render-aani-icons.sh

ويكتب (كل الأصول المطلوبة):
  - Android mipmap-{mdpi..xxxhdpi}/ic_launcher.png وic_launcher_round.png
  - Android drawable/ic_launcher_foreground.xml (Adaptive Icon: الرمز في Safe Zone)
  - Android drawable/ic_stat_aani.xml (أيقونة إشعارات بيضاء بخلفية شفافة)
  - Android mipmap-anydpi-v26/ic_launcher*.xml → @drawable/ic_launcher_foreground
  - Android values/ic_launcher_background.xml = #000000
  - Android splash: drawable/splash.png وdrawable-land-*/splash.png وdrawable-port-*/splash.png
  - iOS AppIcon.appiconset/AppIcon-512@2x.png (1024×1024 بخلفية سوداء صلبة)
  - iOS Splash.imageset/كل الصور في Contents.json (خلفية سوداء، الشعار في المركز بلا تمديد)
  - Web icons: apple-touch-icon-180.png، icon-192.png، icon-512.png،
    icon-512-maskable.png (Safe Zone 80%)، aani-notification.png (شفافة)
  - src/components/aaniBrandGeometry.ts (هندسة الرمز لمكوّن الواجهة AaniBrandLogo)

يفشل بوضوح (رمز خروج غير صفري) إذا غاب المصدر أو غاب rsvg-convert أو Pillow،
أو فشل أي تحويل، أو غاب أي ملف ناتج، أو لم يطابق أي ناتج الشرط (`verify_png`).
لا يعدّل هذا السكربت المصدر الرسمي أبداً.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile

try:
    from PIL import Image
except ImportError:  # pragma: no cover - يُختبر بالتشغيل
    print("branding: Pillow is required (pip install Pillow)", file=sys.stderr)
    sys.exit(1)

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PUBLIC_DIR = os.path.join(APP_DIR, "public")
ANDROID_RES = os.path.join(APP_DIR, "android", "app", "src", "main", "res")
IOS_ASSETS = os.path.join(APP_DIR, "ios", "App", "App", "Assets.xcassets")
IOS_APP_ICON = os.path.join(IOS_ASSETS, "AppIcon.appiconset")
IOS_SPLASH = os.path.join(IOS_ASSETS, "Splash.imageset")

LOGO = os.path.join(PUBLIC_DIR, "branding", "aani-logo.svg")
NOTIFICATION_SVG = os.path.join(PUBLIC_DIR, "icons", "aani-notification.svg")
GEOMETRY_TS = os.path.join(APP_DIR, "src", "components", "aaniBrandGeometry.ts")

# هندسة المصدر الرسمي 512×512 (تُتحقق من ملف المصدر قبل أي توليد).
VIEWBOX = "0 0 512 512"
STROKE_PATH = (
    "M 196 336 L 196 210 A 60 60 0 0 1 316 210 L 316 306 A 30 30 0 0 1 256 306 L 256 272"
)
CAP_PATH = "M 240 248 L 240 214 A 16 16 0 0 1 272 214 L 272 248 Z"
CUT_RECT = (240, 256, 32, 22)
STROKE_WIDTH = 32

DENSITIES = {
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}
WEB_APP_ICONS = (
    ("icons/apple-touch-icon-180.png", 180),
    ("icons/icon-192.png", 192),
    ("icons/icon-512.png", 512),
)
WEB_MASKABLE = ("icons/icon-512-maskable.png", 512)
WEB_NOTIFICATION = ("icons/aani-notification.png", 192)
MASKABLE_SAFE_ZONE = 0.80
SPLASH_FIT = 0.45
ADAPTIVE_SCALE = 1.15
ADAPTIVE_CENTER = (256.0, 243.0)
ANDROID_SPLASH_TARGETS = (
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
)
OBSOLETE_ANDROID_FILES = (
    "drawable-v24/ic_launcher_foreground.xml",
    "drawable/ic_launcher_background.xml",
    *(
        f"mipmap-{density}/ic_launcher_foreground.png"
        for density in DENSITIES
    ),
)

GENERATED: list[tuple[str, str]] = []


def fail(message: str) -> None:
    print(f"branding: {message}", file=sys.stderr)
    sys.exit(1)


def rel(path: str) -> str:
    return os.path.relpath(path, APP_DIR)


def read_text(path: str) -> str:
    if not os.path.isfile(path):
        fail(f"missing required file: {rel(path)}")
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def write_text(path: str, content: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(content)
    print(f"wrote {rel(path)}")


def verify_svg_derivatives() -> None:
    """النسخ المتجهية المشتقة لازم تطابق هندسة المصدر الرسمي (لا انحراف صامت)."""
    source = read_text(LOGO).strip()
    any_source = read_text(os.path.join(PUBLIC_DIR, "icons", "icon.svg")).strip()
    favicon = read_text(os.path.join(PUBLIC_DIR, "favicon.svg")).strip()
    if any_source != source:
        fail("icons/icon.svg is not a verbatim copy of public/branding/aani-logo.svg")
    if favicon != source:
        fail("favicon.svg is not a verbatim copy of public/branding/aani-logo.svg")

    maskable = read_text(os.path.join(PUBLIC_DIR, "icons", "icon-maskable.svg"))
    for path, what in ((STROKE_PATH, "stroke path"), (CAP_PATH, "cap path")):
        if f'd="{path}"' not in maskable:
            fail(f"icons/icon-maskable.svg lost the official {what}")
    if '<rect width="512" height="512" fill="#000000"/>' not in maskable:
        fail("icons/icon-maskable.svg lost its 512×512 black background")
    if '<g transform="translate(51.2 51.2) scale(0.8)">' not in maskable:
        fail("icons/icon-maskable.svg is outside the 80% safe zone")

    notification = read_text(NOTIFICATION_SVG)
    if "<rect" in notification or "<g " in notification:
        fail("icons/aani-notification.svg must stay transparent (no rect, no group)")
    if "#000000" in notification:
        fail("icons/aani-notification.svg must be white only (the cut is a transparent gap)")
    first_line = STROKE_PATH.split(" L 256 272")[0]
    if f'd="{first_line}"' not in notification:
        fail("icons/aani-notification.svg lost the official stroke geometry")
    if f'd="M 256 306 L 256 {CUT_RECT[1] + CUT_RECT[3]}"' not in notification:
        fail("icons/aani-notification.svg lost the flat cut at the rect bottom")
    if f'd="{CAP_PATH}"' not in notification:
        fail("icons/aani-notification.svg lost the official cap path")


def require_tools() -> None:
    source = read_text(LOGO)
    for needle, what in (
        (f'viewBox="{VIEWBOX}"', "the 512×512 viewBox"),
        (f'd="{STROKE_PATH}"', "the official stroke path"),
        (f'd="{CAP_PATH}"', "the official cap path"),
        (
            f'<rect x="{CUT_RECT[0]}" y="{CUT_RECT[1]}" width="{CUT_RECT[2]}" '
            f'height="{CUT_RECT[3]}" fill="#000000"/>',
            "the official cut rect",
        ),
    ):
        if needle not in source:
            fail(f"source logo lost {what}: {rel(LOGO)}")
    verify_svg_derivatives()
    if shutil.which("rsvg-convert") is None:
        fail(
            "rsvg-convert is required to rasterize the SVG (librsvg): "
            "apt-get install -y librsvg2-bin / brew install librsvg"
        )


def rasterize(svg_path: str, size: int) -> Image.Image:
    """SVG → PNG مربّع بمحوّل rsvg-convert الحقيقي، ثم يقرأه Pillow كصورة PNG."""
    with tempfile.TemporaryDirectory() as folder:
        out = os.path.join(folder, "render.png")
        result = subprocess.run(
            [
                "rsvg-convert",
                "--width",
                str(size),
                "--height",
                str(size),
                "--output",
                out,
                svg_path,
            ],
            capture_output=True,
            text=True,
        )
        if result.returncode != 0 or not os.path.isfile(out):
            fail(
                f"rsvg-convert failed for {rel(svg_path)} at {size}px: "
                f"{result.stderr.strip() or f'exit {result.returncode}'}"
            )
        with Image.open(out) as rendered:
            rendered.load()
            if rendered.size != (size, size):
                fail(
                    f"rsvg-convert produced {rendered.size[0]}×{rendered.size[1]} "
                    f"instead of {size}×{size} for {rel(svg_path)}"
                )
            return rendered.convert("RGBA")


def save_opaque_black(mark: Image.Image, target: str) -> None:
    """خلفية سوداء #000000 صلبة (RGB بلا قناة alpha) مع الرمز الأبيض في مركزه."""
    os.makedirs(os.path.dirname(target), exist_ok=True)
    canvas = Image.new("RGBA", mark.size, (0, 0, 0, 255))
    canvas.alpha_composite(mark)
    canvas.convert("RGB").save(target, "PNG")
    GENERATED.append((target, "opaque"))


def save_transparent(mark: Image.Image, target: str) -> None:
    """الرمز وحده على خلفية شفافة فعلياً (RGBA)."""
    os.makedirs(os.path.dirname(target), exist_ok=True)
    canvas = Image.new("RGBA", mark.size, (0, 0, 0, 0))
    canvas.alpha_composite(mark)
    canvas.save(target, "PNG")
    GENERATED.append((target, "transparent"))


def compose_on_black(size: tuple[int, int], mark: Image.Image, target: str) -> None:
    """
    Splash: Canvas أسود #000000 بالمقاس المطلوب، والشعار في المركز مصغّراً داخل
    مربّع 45% من الضلع الأصغر — بلا تمديد أفقي ولا عمودي (يحفظ نسبة الرمز).
    """
    width, height = size
    box = max(1, round(min(width, height) * SPLASH_FIT))
    logo = mark.resize((box, box), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 255))
    canvas.alpha_composite(logo, ((width - box) // 2, (height - box) // 2))
    os.makedirs(os.path.dirname(target), exist_ok=True)
    canvas.convert("RGB").save(target, "PNG")
    GENERATED.append((target, "splash"))


def sample_ratio(image: Image.Image, predicate) -> float:
    step = max(1, min(image.width, image.height) // 96)
    matched = 0
    total = 0
    pixels = image.load()
    for y in range(0, image.height, step):
        for x in range(0, image.width, step):
            total += 1
            if predicate(pixels[x, y]):
                matched += 1
    return matched / total if total else 0.0


def is_opaque_black(pixel: tuple[int, ...]) -> bool:
    red, green, blue = pixel[0], pixel[1], pixel[2]
    alpha = pixel[3] if len(pixel) > 3 else 255
    return alpha > 250 and red < 16 and green < 16 and blue < 16


def is_white_mark(pixel: tuple[int, ...]) -> bool:
    red, green, blue = pixel[0], pixel[1], pixel[2]
    alpha = pixel[3] if len(pixel) > 3 else 255
    return alpha > 250 and red > 240 and green > 240 and blue > 240


def is_transparent(pixel: tuple[int, ...]) -> bool:
    return len(pixel) > 3 and pixel[3] < 8


def verify_png(target: str, size: tuple[int, int], kind: str) -> None:
    """يتحقق من كل ملف ناتج فعلياً — لا يكفي نجاح ملف واحد دليلاً على الباقي."""
    if not os.path.isfile(target):
        fail(f"missing generated file: {rel(target)}")
    with Image.open(target) as image:
        image.load()
        if image.size != size:
            fail(f"{rel(target)}: {image.size[0]}×{image.size[1]} instead of {size[0]}×{size[1]}")
        if kind == "transparent":
            if image.mode != "RGBA":
                fail(f"{rel(target)}: transparent icon must keep alpha, got {image.mode}")
            if not is_transparent(image.getpixel((0, 0))):
                fail(f"{rel(target)}: corner must be fully transparent")
            if sample_ratio(image.convert("RGBA"), is_white_mark) < 0.02:
                fail(f"{rel(target)}: the white mark is missing")
            if sample_ratio(image.convert("RGBA"), is_opaque_black) > 0.01:
                fail(f"{rel(target)}: an opaque black background is present")
            return
        if image.mode != "RGB":
            fail(f"{rel(target)}: opaque icon must be RGB without alpha, got {image.mode}")
        if not is_opaque_black(image.getpixel((0, 0))):
            fail(f"{rel(target)}: corner must be opaque black")
        if sample_ratio(image, is_opaque_black) < 0.25:
            fail(f"{rel(target)}: the black background is too small")
        white_ratio = sample_ratio(image, is_white_mark)
        if kind == "splash":
            # الشعار مصغّر داخل الصورة (45% من الضلع الأصغر) فلا يكبر النص.
            width, height = image.size
            pixels = image.load()
            for x, y in ((width - 1, height - 1), (width // 2, 2), (2, height // 2)):
                if not is_opaque_black(pixels[x, y]):
                    fail(f"{rel(target)}: the splash border is not black at {x},{y}")
            if white_ratio < 0.004:
                fail(f"{rel(target)}: the splash logo is missing")
            return
        if white_ratio < 0.01:
            fail(f"{rel(target)}: the white mark is missing")


def remove_obsolete_android_files() -> None:
    for relative in OBSOLETE_ANDROID_FILES:
        target = os.path.join(ANDROID_RES, relative)
        if os.path.isfile(target):
            os.remove(target)
            print(f"removed obsolete {rel(target)}")


def adaptive_translation() -> tuple[float, float]:
    center_x, center_y = ADAPTIVE_CENTER
    translate_x = 256.0 - center_x * ADAPTIVE_SCALE
    translate_y = 256.0 - center_y * ADAPTIVE_SCALE
    return round(translate_x, 2), round(translate_y, 2)


def write_android_vectors() -> None:
    translate_x, translate_y = adaptive_translation()
    write_text(
        os.path.join(ANDROID_RES, "drawable", "ic_launcher_foreground.xml"),
        f"""<?xml version="1.0" encoding="utf-8"?>
<!-- الأيقونة التكيفية: الرمز الرسمي وحده من public/branding/aani-logo.svg داخل
     المنطقة الآمنة (دائرة 66dp من 108dp) والخلفية السوداء من @color/ic_launcher_background. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="512"
    android:viewportHeight="512">
    <group
        android:translateX="{translate_x}"
        android:translateY="{translate_y}"
        android:scaleX="{ADAPTIVE_SCALE}"
        android:scaleY="{ADAPTIVE_SCALE}">
        <path
            android:fillColor="#00000000"
            android:strokeColor="#FFFFFF"
            android:strokeWidth="{STROKE_WIDTH}"
            android:strokeLineCap="round"
            android:strokeLineJoin="round"
            android:pathData="{STROKE_PATH}" />
        <path
            android:fillColor="#000000"
            android:pathData="M {CUT_RECT[0]} {CUT_RECT[1]} H {CUT_RECT[0] + CUT_RECT[2]} V {CUT_RECT[1] + CUT_RECT[3]} H {CUT_RECT[0]} Z" />
        <path
            android:fillColor="#FFFFFF"
            android:fillType="nonZero"
            android:pathData="{CAP_PATH}" />
    </group>
</vector>
""",
    )
    write_text(
        os.path.join(ANDROID_RES, "drawable", "ic_stat_aani.xml"),
        f"""<?xml version="1.0" encoding="utf-8"?>
<!-- أيقونة الإشعارات: الرمز الرسمي الأبيض وحده بخلفية شفافة (بلا مربع ولا خلفية
     سوداء). المنطقة السوداء التي تقصّ الرمز في المصدر فراغ شفاف هنا: ينتهي العمود
     الأوسط السفلي بقطع مسطح عند y=278. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="512"
    android:viewportHeight="512">
    <group
        android:translateX="-288.87"
        android:translateY="-261.2"
        android:scaleX="2.1284"
        android:scaleY="2.1284">
        <path
            android:fillColor="#00000000"
            android:strokeColor="#FFFFFF"
            android:strokeWidth="{STROKE_WIDTH}"
            android:strokeLineCap="round"
            android:strokeLineJoin="round"
            android:pathData="M 196 336 L 196 210 A 60 60 0 0 1 316 210 L 316 306 A 30 30 0 0 1 256 306" />
        <path
            android:fillColor="#00000000"
            android:strokeColor="#FFFFFF"
            android:strokeWidth="{STROKE_WIDTH}"
            android:strokeLineCap="butt"
            android:pathData="M 256 306 L 256 278" />
        <path
            android:fillColor="#FFFFFF"
            android:fillType="nonZero"
            android:pathData="{CAP_PATH}" />
    </group>
</vector>
""",
    )
    write_text(
        os.path.join(ANDROID_RES, "values", "ic_launcher_background.xml"),
        """<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#000000</color>
</resources>
""",
    )
    for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
        write_text(
            os.path.join(ANDROID_RES, "mipmap-anydpi-v26", name),
            """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
</adaptive-icon>
""",
        )


def write_geometry_module() -> None:
    """يكتب هندسة الرمز لمكوّن الواجهة من المصدر نفسه (لا نسخ يدوياً في TSX)."""
    write_text(
        GEOMETRY_TS,
        f"""/**
 * مولَّد آلياً من المصدر الرسمي public/branding/aani-logo.svg — لا تعدّله يدوياً.
 * أعِد التوليد: bash artifacts/aani-social/scripts/branding/render-aani-icons.sh
 */
export const AANI_LOGO_VIEWBOX = '{VIEWBOX}';
export const AANI_LOGO_BACKGROUND = '#000000';
export const AANI_LOGO_MARK = '#FFFFFF';
export const AANI_LOGO_STROKE_WIDTH = {STROKE_WIDTH};
export const AANI_LOGO_STROKE_PATH = '{STROKE_PATH}';
export const AANI_LOGO_CAP_PATH = '{CAP_PATH}';
export const AANI_LOGO_CUT_RECT = {{
  x: {CUT_RECT[0]},
  y: {CUT_RECT[1]},
  width: {CUT_RECT[2]},
  height: {CUT_RECT[3]},
}} as const;
""",
    )


def ios_app_icon_name() -> str:
    contents_path = os.path.join(IOS_APP_ICON, "Contents.json")
    contents = json.loads(read_text(contents_path))
    for entry in contents.get("images") or []:
        if entry.get("size") == "1024x1024" and entry.get("filename"):
            return str(entry["filename"])
    fail(f"iOS AppIcon Contents.json has no 1024x1024 image: {rel(contents_path)}")


def ios_splash_files() -> list[str]:
    contents_path = os.path.join(IOS_SPLASH, "Contents.json")
    contents = json.loads(read_text(contents_path))
    files = [str(entry["filename"]) for entry in contents.get("images") or [] if entry.get("filename")]
    if not files:
        fail(f"iOS Splash.imageset/Contents.json lists no images: {rel(contents_path)}")
    return files


def existing_png_size(path: str) -> tuple[int, int]:
    with Image.open(path) as image:
        return image.width, image.height


def main() -> None:
    require_tools()

    # 1) Android mipmap: ic_launcher.png وic_launcher_round.png لكل كثافة.
    for density, size in DENSITIES.items():
        base = os.path.join(ANDROID_RES, f"mipmap-{density}")
        mark = rasterize(LOGO, size)
        save_opaque_black(mark, os.path.join(base, "ic_launcher.png"))
        save_opaque_black(mark, os.path.join(base, "ic_launcher_round.png"))

    # 2) Web app icons: خلفية سوداء صلبة وشعار أبيض (180، 192، 512).
    for relative, size in WEB_APP_ICONS:
        save_opaque_black(rasterize(LOGO, size), os.path.join(PUBLIC_DIR, relative))

    # 3) Web maskable: النسخة نفسها داخل المنطقة الآمنة 80% والخلفية تملأ الإطار.
    relative, size = WEB_MASKABLE
    box = round(size * MASKABLE_SAFE_ZONE)
    logo = rasterize(LOGO, box)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 255))
    canvas.alpha_composite(logo, ((size - box) // 2, (size - box) // 2))
    target = os.path.join(PUBLIC_DIR, relative)
    os.makedirs(os.path.dirname(target), exist_ok=True)
    canvas.convert("RGB").save(target, "PNG")
    GENERATED.append((target, "opaque"))

    # 4) أيقونة الإشعارات Web: شفافة من ملف الرمز نفسه.
    relative, size = WEB_NOTIFICATION
    save_transparent(rasterize(NOTIFICATION_SVG, size), os.path.join(PUBLIC_DIR, relative))

    # 5) iOS AppIcon 1024×1024 (خلفية سوداء صلبة، بلا alpha).
    save_opaque_black(rasterize(LOGO, 1024), os.path.join(IOS_APP_ICON, ios_app_icon_name()))

    # 6) iOS Splash.imageset: كل الصور التي يعلنها Contents.json.
    for name in ios_splash_files():
        target = os.path.join(IOS_SPLASH, name)
        size = existing_png_size(target) if os.path.isfile(target) else (2732, 2732)
        compose_on_black(size, rasterize(LOGO, round(min(size) * SPLASH_FIT)), target)

    # 7) Android splash: drawable/splash.png وdrawable-{land,port}-*/splash.png.
    for relative in ANDROID_SPLASH_TARGETS:
        target = os.path.join(ANDROID_RES, relative)
        if not os.path.isfile(target):
            fail(f"missing Android splash target: {rel(target)}")
        size = existing_png_size(target)
        compose_on_black(size, rasterize(LOGO, round(min(size) * SPLASH_FIT)), target)

    # 8) موارد Android المتجهية وملفات Adaptive Icon (مرجع @drawable فعلي) والتنظيف.
    write_android_vectors()
    remove_obsolete_android_files()

    # 9) هندسة الرمز لمكوّن الواجهة (من المصدر نفسه).
    write_geometry_module()

    # 10) التحقق من كل ملف ناتج (لا يكفي نجاح ملف واحد).
    for target, kind in GENERATED:
        with Image.open(target) as image:
            size = image.size
        verify_png(target, size, kind)
        print(f"verified {rel(target)} ({size[0]}×{size[1]}, {kind})")

    print(f"done: {len(GENERATED)} PNG assets derived from {rel(LOGO)} with rsvg-convert")


if __name__ == "__main__":
    main()
