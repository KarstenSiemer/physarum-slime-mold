"""Reads the dumps of room.c, and of joined/run.gpu.test.ts, for the other scripts of this folder. Needs Python 3 and numpy."""
import json
import os
import subprocess
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
RUNS = os.environ.get('RUNS', os.path.join(OUT, 'runs'))


def dump(run):
    """The path of a dump: "scene-s1-t01000", or a path."""
    return run if run.endswith('.bin') else os.path.join(RUNS, run + '.bin')


def head(run):
    """The cells on a side of the grid, and the step."""
    return [int(v) for v in np.fromfile(dump(run), np.int32, 3)[1:]]


def square(run, half):
    """The agents per cell and the trail in a square of side 2 * half around the middle of the grid."""
    raw = open(dump(run), 'rb').read()
    _, grid, _, x0, y0, w, h, _ = np.frombuffer(raw, np.int32, 8)
    fields = []
    for part in (0, 1):
        f = np.frombuffer(raw, np.uint16, w * h, 32 + part * 2 * w * h).reshape(h, w) / (200 if part else 1)
        o = np.zeros((2 * half, 2 * half))
        x, y = x0 - (grid // 2 - half), y0 - (grid // 2 - half)
        l, t, r, b = max(0, x), max(0, y), min(2 * half, x + w), min(2 * half, y + h)
        if r > l and b > t:
            o[t:b, l:r] = f[t - y:b - y, l - x:r - x]
        fields.append(o)
    return fields


def measure(run, thick=30, wide=5):
    """The line of measure.c. `thick` is Thick trail; a cell is a thick part from a third of it."""
    args = [os.path.join(OUT, 'measure'), dump(run), f'body={thick / 3:.6g}', f'open={wide}']
    return json.loads(subprocess.run(args, capture_output=True, text=True, check=True).stdout.replace('nan', '0'))


def per_rim(m):
    """The heads per 1,000 cells of rim."""
    return 1000 * m['heads'] / m['rim']


def disc(f, r):
    """The mean of f in the disc of radius r of room.c, around each cell."""
    h, w = f.shape
    total, area = np.zeros((h, w)), 0
    sums = np.pad(np.cumsum(np.pad(f, ((0, 0), (r + 1, r))), 1, dtype=np.float64), ((r, r), (0, 0)))
    for d in range(-r, r + 1):
        k = int(np.sqrt((r + .3) ** 2 - d * d))
        area += 2 * k + 1
        row = sums[r + d:r + d + h]
        total += row[:, r + 1 + k:r + 1 + k + w] - row[:, r - k:r - k + w]
    return total / area
