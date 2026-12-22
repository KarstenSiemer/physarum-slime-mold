#!/usr/bin/env python3
"""The red net and the tone of pictures of the scene Siege (ADR 0112). Needs Python 3 and ffmpeg, nothing else.

The pictures come from the pictures project of Playwright in the style Agents only, in a window of 1,200 × 1,200 pixels
(tests/pictures/look.spec.ts with SCENE=siege and a PATCH, as list-1.sh and list-2.sh in logs/engine/siege-0112).
Then:

  python3 research/front/siege.py holes <png>...   per picture: the red share of the dish, the share lit by the other
                                                   strains, and the holes of the red net (300 × 300 pixels)
  python3 research/front/siege.py tone <png>...    per picture: the lit share, the mean and the median of the brightest
                                                   channel of the lit pixels, the share of them that is white, and the
                                                   mean red of the red pixels (600 × 600 pixels)

Red is a pixel with r > 110 and g, b below 0.45 r; lit is a pixel whose brightest channel is above 40. The dish is the
circle around the middle of the picture through the farthest lit pixel. A hole is a region of the dish, 4-connected,
of at least 30 pixels, that no red pixel holds and that does not touch the edge of the dish. The red net is grown by one
pixel first, so that a gap of one pixel does not open a hole. The lines of ADR 0112 are in the research archive,
logs/engine/siege-0112/.
"""
import subprocess
import sys
from collections import deque


def pixels(path, n):
    return subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vf', f'scale={n}:{n}:flags=area', '-f', 'rawvideo',
                           '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True).stdout


def is_red(r, g, b):
    return r > 110 and g < 0.45 * r and b < 0.45 * r


def holes(path):
    n = 300
    raw = pixels(path, n)
    red = bytearray(n * n)
    lit = bytearray(n * n)
    for i in range(n * n):
        r, g, b = raw[3 * i], raw[3 * i + 1], raw[3 * i + 2]
        if is_red(r, g, b):
            red[i] = 1
        if max(r, g, b) > 40:
            lit[i] = 1
    grown = bytearray(n * n)
    for i in range(n * n):
        if red[i]:
            x, y = i % n, i // n
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if 0 <= x + dx < n and 0 <= y + dy < n:
                        grown[i + dy * n + dx] = 1
    c = (n - 1) / 2
    rad = max((((i % n - c) ** 2 + (i // n - c) ** 2) ** 0.5 for i in range(n * n) if lit[i]), default=0.0)
    inside = bytearray(n * n)
    for i in range(n * n):
        if ((i % n - c) ** 2 + (i // n - c) ** 2) ** 0.5 < rad - 2:
            inside[i] = 1
    dish = sum(inside)
    red_share = sum(1 for i in range(n * n) if red[i] and inside[i]) / dish
    other = sum(1 for i in range(n * n) if lit[i] and not red[i] and inside[i]) / dish
    seen = bytearray(n * n)
    found = []
    for s in range(n * n):
        if seen[s] or grown[s] or not inside[s]:
            continue
        q = deque([s])
        seen[s] = 1
        size, edge = 0, False
        while q:
            i = q.popleft()
            size += 1
            x, y = i % n, i // n
            for j in (i - 1 if x > 0 else -1, i + 1 if x < n - 1 else -1, i - n if y > 0 else -1,
                      i + n if y < n - 1 else -1):
                if j < 0:
                    continue
                if not inside[j]:
                    edge = True
                    continue
                if seen[j] or grown[j]:
                    continue
                seen[j] = 1
                q.append(j)
        if not edge and size >= 30:
            found.append(size)
    found.sort(reverse=True)
    mean = sum(found) / len(found) / dish if found else 0
    largest = found[0] / dish if found else 0
    name = path.split('/')[-1]
    print(f'{name:32s} red {red_share:.2f} other {other:.2f} holes {len(found):2d} mean {mean:.3f} largest {largest:.3f}')


def tone(path):
    n = 600
    raw = pixels(path, n)
    lit, reds, white = [], [], 0
    for i in range(n * n):
        r, g, b = raw[3 * i], raw[3 * i + 1], raw[3 * i + 2]
        m = max(r, g, b)
        if m > 40:
            lit.append(m)
            white += m >= 250
            if is_red(r, g, b):
                reds.append(r)
    lit.sort()
    name = path.split('/')[-1]
    print(f'{name:32s} lit {len(lit) / n / n:.3f} mean {sum(lit) / len(lit):.0f} median {lit[len(lit) // 2]} '
          f'white {white / len(lit):.2f} red {sum(reds) / max(1, len(reds)):.0f}')


if __name__ == '__main__':
    if len(sys.argv) < 3 or sys.argv[1] not in ('holes', 'tone'):
        sys.exit(__doc__)
    for p in sys.argv[2:]:
        (holes if sys.argv[1] == 'holes' else tone)(p)
