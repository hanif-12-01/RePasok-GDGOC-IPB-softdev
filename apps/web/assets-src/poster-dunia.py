"""Memudarkan tepi gambar diam dunia 3D lalu menyimpannya sebagai WebP.

python assets-src/poster-dunia.py <folder berisi PNG dari poster-dunia.mjs>
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[1] / "public/landing/dunia"


def ramp(size: int, start: float, end: float) -> np.ndarray:
    """Nol di kedua tepi, penuh setelah pecahan `start` dan sebelum `end`, dengan lengkung halus."""
    x = (np.arange(size) + 0.5) / size
    t = np.clip(np.minimum(x / start, (1 - x) / end), 0, 1)
    return t * t * (3 - 2 * t)


for file in sorted(Path(sys.argv[1]).glob("*.png")):
    image = np.array(Image.open(file).convert("RGBA"), dtype=float)
    height, width = image.shape[:2]
    image[..., 3] *= ramp(height, 0.1, 0.16)[:, None] * ramp(width, 0.12, 0.12)[None, :]
    Image.fromarray(image.astype("uint8")).save(OUT / f"{file.stem}.webp", quality=82, method=6)
    print(file.stem)
