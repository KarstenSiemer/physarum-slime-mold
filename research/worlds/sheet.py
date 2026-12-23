#!/usr/bin/env python3
"""Pictures of runs side by side, as one HTML page. Needs Python 3 and numpy.

  python3 research/worlds/sheet.py research/worlds/out/sheet.html 4 "Room 8 and 16, step 1,000" \\
      "scene-s1-t01000|no room" "n8-order-s1-t01000|room 8, one after the other" "n8-exact-s1-t01000|room 8, exact"

The number after the file is the count of columns. A tile shows the agents per cell: 1 - exp(-n / s), with a scale s of
its own, from the 97th percentile of the tile. So compare the forms of two tiles, not their brightness. A third field
of a tile, "|420", is half the side of the square around the middle of the grid that it shows, in cells (470).
"""
import base64
import html
import struct
import sys
import zlib
import numpy as np
from fields import square

SIZE = 380


def png(im):
    h, w, _ = im.shape
    rows = np.zeros((h, 1 + 3 * w), np.uint8)
    rows[:, 1:] = im.reshape(h, -1)
    part = lambda kind, b: struct.pack('>I', len(b)) + kind + b + struct.pack('>I', zlib.crc32(kind + b))
    return (b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
            + part(b'IDAT', zlib.compress(rows.tobytes(), 6)) + part(b'IEND', b''))


def tile(run, half):
    n, _ = square(run, half)
    # The mean of the cells under each pixel, by sums along both axes
    at = np.linspace(0, 2 * half, SIZE + 1)
    for _ in range(2):
        sums = np.vstack([np.zeros((1, n.shape[1])), np.cumsum(n, 0)])
        low = np.minimum(at.astype(int), 2 * half - 1)
        n = (np.diff(sums[low] + (at - low)[:, None] * n[low], axis=0) * SIZE / (2 * half)).T
    x = 1 - np.exp(-n / (np.percentile(n[n > .02], 97) / 2.6))
    light = x[..., None] * np.array([235, 188, 78]) + np.clip(x[..., None] - .8, 0, 1) * np.array([20, 50, 130])
    return np.clip(light + np.array([4, 5, 9]), 0, 255).astype(np.uint8)


if __name__ == '__main__':
    if len(sys.argv) < 5:
        sys.exit(__doc__)
    path, columns, title, *tiles = sys.argv[1:]
    figures = []
    for t in tiles:
        run, label, half = (t.split('|') + ['', ''])[:3]
        data = base64.b64encode(png(tile(run, int(half or 470)))).decode()
        figures.append(f'<figure><img src="data:image/png;base64,{data}"><figcaption>{html.escape(label or run)}'
                       '</figcaption></figure>')
    open(path, 'w').write(
        f'<!doctype html><meta charset="utf-8"><title>{html.escape(title)}</title><style>body{{background:#101014;'
        'color:#eee;font:15px/1.4 sans-serif;margin:12px}main{display:grid;gap:10px;'
        f'grid-template-columns:repeat({int(columns)},{SIZE}px)}}figure{{margin:0}}img{{display:block}}</style>'
        f'<h1>{html.escape(title)}</h1><main>{"".join(figures)}</main>')
