"""The look of a round colony (look.c), one line per dump, and whether its outline leans to a square (ADR 0119).

  python3 research/worlds/look.py <dump.bin> ...

axis4: how far the outline swings with four corners on the axes of the grid, as a share of the radius. A diamond is
above 0, a square with sides along the axes below it: a full square gives -0.139. outer: the agents per cell of ground in
the outer 40 cells. peak: how many cells behind the edge a band of 5 cells holds the most agents. Both take the edge of
measure.c, which follows the gaps. The other columns: look.c, whose edge is smooth.
"""
import json
import os
import subprocess
import sys
import numpy as np
from fields import HERE, OUT, head, measure, square

LOOK = os.path.join(OUT, 'look')


def axis4(run):
    half = head(run)[0] // 2
    cx = cy = half
    ys, xs = np.nonzero(square(run, half)[0])
    angles = np.radians(np.arange(720) / 2)
    for _ in range(3):  # the middle of the outline
        at = ((np.degrees(np.arctan2(ys - cy, xs - cx)) + 360) % 360 * 2).astype(int) % 720
        far = np.zeros(720)
        np.maximum.at(far, at, np.hypot(xs - cx, ys - cy))
        far = np.median([np.roll(far, k) for k in range(-3, 4)], 0)
        cx += (far * np.cos(angles)).mean()
        cy += (far * np.sin(angles)).mean()
    return 2 * (far / far.mean() * np.cos(4 * angles)).mean()


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name in ('look', 'measure'):
        source = os.path.join(HERE, name + '.c')
        subprocess.run([os.environ.get('CC', 'cc'), '-O2', '-o', os.path.join(OUT, name), source, '-lm'], check=True)
    print(f'{"dump":<30} step    r arc cover straight  low  lead edge next  mid   net empty  axis4 outer peak heads')
    for f in sys.argv[1:]:
        m = json.loads(subprocess.run([LOOK, f], capture_output=True, text=True, check=True).stdout)
        bands = measure(f)['agents']
        name = os.path.basename(f)[:-4]
        print(f'{name:<30}{m["step"]:>5} {m["r"]:>4} {m["arc"]:>3} {m["cover"]:.2f} {m["straight"]:>8} {m["low"]:>5.2f} '
              f'{m["lead"]:>5.1f} {m["edge"]:>4} {m["next"]:>4} {m["mid"]:>5.2f} {m["net"]:.3f} {m["empty"]:.3f} '
              f'{axis4(f):+.3f} {np.mean(bands[:8]):>5.2f} {5 * np.argmax(bands) + 2.5:>4.0f} {" ".join(str(v) for v in m["heads"])}')
