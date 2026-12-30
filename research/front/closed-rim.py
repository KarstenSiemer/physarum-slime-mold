#!/usr/bin/env python3
"""How closed the rim of a colony is, from pictures of tests/pictures/rim.spec.ts (ADR 0110). Needs Python 3 and numpy.

Make the pictures in the style agents, one name per kind of run and seed, then measure all files of the folder:

  npm run build
  NAME=rt06-s1 SEED=1 STYLES=agents OUT=<dir> npx playwright test --project=pictures tests/pictures/rim.spec.ts
  python3 research/front/closed-rim.py <dir>            one line per kind and step, over its seeds
  python3 research/front/closed-rim.py <dir> each       one line per picture
  python3 research/front/closed-rim.py <dir> band       the outer band, one line per kind and step (ADR 0111)
  python3 research/front/closed-rim.py <dir> band each  the outer band, one line per picture

A file is named <kind>-s<seed>-<step>-agents.png. The pictures show the whole grid in a square, with the start in the
middle. The measure casts 1,440 rays from the middle. The rim of a ray is its farthest bright pixel (mean of red, green
and blue above 40 of 255).

  closed   the share of the rays whose rim lies at most 6 % of the median radius below the farthest rim within 5 degrees
           to each side. A smooth closed rim gives 1, bays and single arms lower it.
  longest  the longest ray over the median radius: a long arm raises it.
  reach    how far the colony reaches from the middle to the left, right, up or down, in cells of a grid of 1,536.

Do not use it once the colony reaches the edges of the picture (from about step 2,500): the rays then end at the edge,
and closed goes to 1 for an open net.

The outer band shows how full the rim is, not how smooth. It is the outer 5 % of half the picture (30 of 600 pixels, 38
cells) on every ray, inside the farthest rim within 5 degrees to each side. A ray whose farthest rim lies within 10
pixels of the edge of the picture does not count.

  band     the mean brightness of the band (0 to 255), over the rays that count.
  lit      the share of bright pixels in the band, over the rays that count.
  at edge  the share of the rays that do not count. band and lit are nan when no ray counts in one of the pictures.
  radius   the median radius of the colony, in cells of a grid of 1,536.
"""
import collections, glob, os, re, struct, sys, zlib
import numpy as np

RAYS, BRIGHT, BAY, GRID = 1440, 40, 0.06, 1536
SIDE = 5 * RAYS // 360
BAND, EDGE = 0.05, 10


def read_png(path):
    """The mean of red, green and blue of every pixel. Reads PNG files with 8 bits per channel, without interlace."""
    with open(path, 'rb') as f:
        data = f.read()
    at, packed = 8, b''
    while at < len(data):
        size, kind = struct.unpack('>I4s', data[at:at + 8])
        body = data[at + 8:at + 8 + size]
        if kind == b'IHDR':
            w, h, depth, color, _, _, interlace = struct.unpack('>IIBBBBB', body)
        elif kind == b'IDAT':
            packed += body
        at += size + 12
    if depth != 8 or color not in (2, 6) or interlace:
        sys.exit(f'{path}: not an RGB or RGBA picture with 8 bits per channel')
    n = 3 if color == 2 else 4
    raw = np.frombuffer(zlib.decompress(packed), np.uint8).reshape(h, 1 + w * n)
    out = np.zeros((h, w * n), np.uint8)
    up = np.zeros(w * n, np.uint8)
    for y in range(h):
        rule, row = raw[y, 0], raw[y, 1:]
        if rule == 1:
            row = np.cumsum(row.reshape(w, n), 0, np.uint8).ravel()
        elif rule == 2:
            row = row + up
        elif rule > 2:
            row = unfilter(rule, row.tolist(), up.tolist(), n)
        out[y] = up = np.asarray(row, np.uint8)
    return out.reshape(h, w, n)[:, :, :3].mean(2)


def unfilter(rule, row, up, n):
    """The filters 3 (average) and 4 (nearest neighbour) of PNG: each byte needs the one before it, so numpy cannot help."""
    for i, b in enumerate(up):
        a, c = (row[i - n], up[i - n]) if i >= n else (0, 0)
        if rule == 3:
            guess = (a + b) >> 1
        else:
            pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
            guess = a if pa <= pb and pa <= pc else b if pb <= pc else c
        row[i] = (row[i] + guess) & 255
    return row


def rays_of(picture):
    """The brightness along every ray from the middle, the rim of each ray, and the farthest rim near each ray."""
    mid = picture.shape[0] // 2
    angle = np.arange(RAYS) * 2 * np.pi / RAYS
    r = np.arange(mid - 1)
    rays = picture[(mid + np.outer(np.sin(angle), r)).astype(int), (mid + np.outer(np.cos(angle), r)).astype(int)]
    bright = rays > BRIGHT
    rim = np.where(bright.any(1), rays.shape[1] - 1 - np.argmax(bright[:, ::-1], 1), 0).astype(float)
    if np.median(rim) == 0:
        sys.exit('no colony in the middle of a picture')
    return rays, rim, np.max([np.roll(rim, k) for k in range(-SIDE, SIDE + 1)], 0)


def measure_band(picture):
    rays, rim, farthest = rays_of(picture)
    mid = picture.shape[0] // 2
    width = round(BAND * mid)
    bands = [ray[max(0, int(e) - width):int(e) + 1] for ray, e in zip(rays, farthest) if e < mid - EDGE]
    band = np.mean([b.mean() for b in bands]) if bands else np.nan
    lit = np.mean([(b > BRIGHT).mean() for b in bands]) if bands else np.nan
    return band, lit, 1 - len(bands) / RAYS, np.median(rim) * GRID / picture.shape[1]


def measure(picture):
    _, rim, farthest = rays_of(picture)
    radius = np.median(rim)
    bright = picture > BRIGHT
    mid = bright.shape[0] // 2
    y, x = np.nonzero(bright)
    reach = max(mid - x.min(), x.max() + 1 - mid, mid - y.min(), y.max() + 1 - mid) * GRID / bright.shape[1]
    return (rim > farthest - BAY * radius).mean(), rim.max() / radius, reach


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    band, each = 'band' in sys.argv[2:], 'each' in sys.argv[2:]
    runs = collections.defaultdict(list)
    for path in sorted(glob.glob(os.path.join(sys.argv[1], '*-agents.png'))):
        name = re.fullmatch(r'(.+)-s(\d+)-(\d{6})-agents\.png', os.path.basename(path))
        if not name:
            continue
        kind, seed, step = name[1], int(name[2]), int(name[3])
        row = (measure_band if band else measure)(read_png(path))
        runs[kind, step].append(row)
        if each and band:
            print(f'{kind} seed {seed} step {step} ' + band_line(row), flush=True)
        elif each:
            closed, longest, reach = row
            print(f'{kind} seed {seed} step {step} closed {closed:.3f} longest {longest:.3f} reach {reach:.0f}', flush=True)
    if each:
        return
    for (kind, step), rows in sorted(runs.items()):
        if band:
            print(f'{kind:12} step {step:5} runs {len(rows)}  ' + band_line(np.mean(rows, 0)))
            continue
        c, l, r = np.array(rows).T
        print(f'{kind:12} step {step:5} runs {len(rows)}  closed {c.mean():.2f} ({c.min():.2f}-{c.max():.2f})'
              f'  longest {l.mean():.2f}, at most {l.max():.2f}  reach {r.min():.0f}-{r.max():.0f}')


def band_line(row):
    band, lit, edge, radius = row
    return f'band {band:.1f} lit {lit:.2f} at edge {edge:.2f} radius {radius:.0f}'


if __name__ == '__main__':
    main()
