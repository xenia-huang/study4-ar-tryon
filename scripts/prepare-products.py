"""Build lightweight transparent product PNGs for the try-on catalog.

Mint.gg CC0 front renders supply the photographed items. Wayfarer, cat-eye,
and oversized-square sunglasses are original product renders made here, because
that library has no unbranded model for those three styles.
"""

from __future__ import annotations

import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "assets" / "products"
RAW = ROOT / "scripts" / ".product-src"
OUT.mkdir(parents=True, exist_ok=True)
RAW.mkdir(parents=True, exist_ok=True)

MINT = {
    "sunglass-aviator": "aviator-sunglasses-front",
    "sunglass-round": "round-tortoiseshell-eyeglasses-front",
    "sunglass-sport": "lab-safety-goggles-front",
    "hat-cap": "black-baseball-cap-front",
    "hat-fedora": "gray-felt-fedora-hat-front",
    "hat-beanie": "knitted-winter-beanie-front",
    "hat-bucket": "blue-bucket-hat-front",
    "hat-western": "brown-cowboy-hat-front",
    "hat-beret": "wool-beret-front",
}

# Anchor is the image point placed on the eyes (glasses) or the crown/forehead line (hats).
ANCHORS = {
    "sunglass-aviator": [0.5, 0.5],
    "sunglass-wayfarer": [0.5, 0.5],
    "sunglass-round": [0.5, 0.5],
    "sunglass-cateye": [0.5, 0.48],
    "sunglass-sport": [0.5, 0.52],
    "sunglass-oversized": [0.5, 0.5],
    "hat-cap": [0.5, 0.62],
    "hat-fedora": [0.5, 0.58],
    "hat-beanie": [0.5, 0.86],
    "hat-bucket": [0.5, 0.46],
    "hat-western": [0.5, 0.5],
    "hat-beret": [0.5, 0.78],
}


def download(slug: str) -> Path:
    dest = RAW / f"{slug}.webp"
    if not dest.exists():
        url = f"https://mint.gg/free-3d-models/{slug}.webp"
        req = urllib.request.Request(url, headers={"User-Agent": "study4-ar-tryon"})
        dest.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    return dest


def cut_out(im: Image.Image, drop_white_stand: bool = False) -> Image.Image:
    rgb = np.asarray(im.convert("RGB")).astype(np.float32)
    bg = np.array([224.0, 225.0, 226.0])
    dist = np.linalg.norm(rgb - bg, axis=2)
    alpha = np.clip((dist - 14.0) / 18.0, 0.0, 1.0)
    if drop_white_stand:
        luma = rgb.mean(axis=2)
        sat = rgb.max(axis=2) - rgb.min(axis=2)
        rows = np.arange(rgb.shape[0])[:, None]
        stand = (rows > rgb.shape[0] * 0.62) & (luma > 180) & (sat < 22)
        alpha = np.where(stand, 0.0, alpha)
    out = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    ys, xs = np.where(out[:, :, 3] > 20)
    if len(xs) == 0:
        raise RuntimeError("cut-out removed the whole image")
    pad = 8
    y0, y1 = max(0, ys.min() - pad), min(out.shape[0], ys.max() + pad)
    x0, x1 = max(0, xs.min() - pad), min(out.shape[1], xs.max() + pad)
    cropped = Image.fromarray(out[y0:y1, x0:x1], "RGBA")
    cropped.thumbnail((520, 520), Image.Resampling.LANCZOS)
    return cropped


def darken_sport_lenses(im: Image.Image) -> Image.Image:
    arr = np.asarray(im).astype(np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    lens = (a > 20) & (b > r + 8) & ((r + g + b) / 3 > 150)
    arr[:, :, 0] = np.where(lens, r * 0.22, r)
    arr[:, :, 1] = np.where(lens, g * 0.26, g)
    arr[:, :, 2] = np.where(lens, b * 0.30, b)
    # Pull the pale frame toward charcoal so the default color reads as black.
    frame = (a > 20) & ~lens
    arr[:, :, 0] = np.where(frame, r * 0.28, arr[:, :, 0])
    arr[:, :, 1] = np.where(frame, g * 0.30, arr[:, :, 1])
    arr[:, :, 2] = np.where(frame, b * 0.34, arr[:, :, 2])
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def _mask_rounded(h: int, w: int, box, radius: float) -> np.ndarray:
    x0, y0, x1, y1 = box
    ys, xs = np.mgrid[0:h, 0:w]
    cx = np.clip(xs, x0 + radius, x1 - radius)
    cy = np.clip(ys, y0 + radius, y1 - radius)
    inside = ((xs - cx) ** 2 + (ys - cy) ** 2) <= radius**2
    inside &= (xs >= x0) & (xs <= x1) & (ys >= y0) & (ys <= y1)
    return inside


def _shade(mask: np.ndarray, base: tuple[int, int, int], light: float = 0.22) -> np.ndarray:
    h, w = mask.shape
    ys, xs = np.mgrid[0:h, 0:w]
    grad = 1 + light * (1 - ys / h) - 0.08 * (xs / w)
    rgb = np.zeros((h, w, 4), np.float32)
    for i, channel in enumerate(base):
        rgb[:, :, i] = channel * grad
    rgb[:, :, 3] = mask.astype(np.float32) * 255
    return rgb


def render_glasses(kind: str) -> Image.Image:
    scale = 4
    h = w = 220 * scale
    canvas = np.zeros((h, w, 4), np.float32)
    frame = (28, 30, 32)
    lens = (36, 48, 46)

    def add(mask, color, light=0.2):
        layer = _shade(mask, color, light)
        a = layer[:, :, 3:4] / 255
        canvas[:, :, :3] = layer[:, :, :3] * a + canvas[:, :, :3] * (1 - a)
        canvas[:, :, 3] = np.maximum(canvas[:, :, 3], layer[:, :, 3])

    def lens_reflect(mask):
        ys, xs = np.mgrid[0:h, 0:w]
        # A short specular streak near the top of the lens, not a flat bar.
        band = np.abs((ys - h * 0.34) - (xs * 0.08)) < 2.2 * scale
        fade = (xs > w * 0.18) & (xs < w * 0.82)
        streak = band & fade & mask
        canvas[:, :, :3] = np.where(streak[:, :, None], np.minimum(255, canvas[:, :, :3] * 0.45 + 150), canvas[:, :, :3])

    if kind == "wayfarer":
        boxes = [((18, 70), (100, 150)), ((120, 70), (202, 150))]
        for (x0, y0), (x1, y1) in boxes:
            outer = _mask_rounded(h, w, (x0 * scale, y0 * scale, x1 * scale, y1 * scale), 10 * scale)
            inner = _mask_rounded(h, w, ((x0 + 7) * scale, (y0 + 7) * scale, (x1 - 7) * scale, (y1 - 7) * scale), 6 * scale)
            add(outer & ~inner, frame, 0.18)
            add(inner, lens, 0.12)
            lens_reflect(inner)
        bridge = _mask_rounded(h, w, (96 * scale, 96 * scale, 124 * scale, 108 * scale), 3 * scale)
        add(bridge, frame, 0.1)
    elif kind == "cateye":
        for side in (-1, 1):
            cx = w * (0.5 + side * 0.24)
            cy = h * 0.52
            ys, xs = np.mgrid[0:h, 0:w]
            dx = (xs - cx) / (46 * scale)
            dy = (ys - cy) / (32 * scale)
            # Outer corner lifts.
            dy = dy - 0.35 * np.clip(side * dx, 0, 1)
            outer = dx**2 + dy**2 <= 1
            inner = (dx * 1.18) ** 2 + (dy * 1.22) ** 2 <= 0.72
            add(outer & ~inner, frame, 0.2)
            add(inner, lens, 0.1)
            lens_reflect(inner)
        bridge = _mask_rounded(h, w, (98 * scale, 108 * scale, 122 * scale, 118 * scale), 2 * scale)
        add(bridge, frame, 0.05)
    else:
        boxes = [((8, 58), (104, 162)), ((116, 58), (212, 162))]
        for (x0, y0), (x1, y1) in boxes:
            outer = _mask_rounded(h, w, (x0 * scale, y0 * scale, x1 * scale, y1 * scale), 12 * scale)
            inner = _mask_rounded(h, w, ((x0 + 8) * scale, (y0 + 8) * scale, (x1 - 8) * scale, (y1 - 8) * scale), 7 * scale)
            add(outer & ~inner, frame, 0.16)
            add(inner, lens, 0.1)
            lens_reflect(inner)
        bridge = _mask_rounded(h, w, (100 * scale, 100 * scale, 120 * scale, 112 * scale), 3 * scale)
        add(bridge, frame, 0.08)
    image = Image.fromarray(canvas.astype(np.uint8), "RGBA")
    image.thumbnail((520, 520), Image.Resampling.LANCZOS)
    return cut_out(image) if False else crop_alpha(image)


def crop_alpha(im: Image.Image) -> Image.Image:
    arr = np.asarray(im)
    ys, xs = np.where(arr[:, :, 3] > 20)
    pad = 8
    y0, y1 = max(0, ys.min() - pad), min(arr.shape[0], ys.max() + pad)
    x0, x1 = max(0, xs.min() - pad), min(arr.shape[1], xs.max() + pad)
    cropped = Image.fromarray(arr[y0:y1, x0:x1], "RGBA")
    cropped.thumbnail((520, 520), Image.Resampling.LANCZOS)
    return cropped


def save(im: Image.Image, name: str) -> None:
    path = OUT / f"{name}.png"
    im.save(path, "PNG", optimize=True)
    print(f"{name}: {path.stat().st_size // 1024} KB {im.size}")


def main() -> None:
    for item_id, slug in MINT.items():
        src = Image.open(download(slug))
        cut = cut_out(src, drop_white_stand=item_id == "hat-western")
        if item_id == "sunglass-sport":
            cut = darken_sport_lenses(cut)
        save(cut, item_id)
    save(render_glasses("wayfarer"), "sunglass-wayfarer")
    save(render_glasses("cateye"), "sunglass-cateye")
    save(render_glasses("oversized"), "sunglass-oversized")


if __name__ == "__main__":
    main()
