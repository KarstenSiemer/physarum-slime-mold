#!/usr/bin/env python3
"""Where the agents are, from the rim inward, in both worlds (README.md, table 1). Needs Python 3 and numpy.

  python3 research/worlds/profiles.py rim scene-s1-t01000 scene-s2-t01000 ...
        Closed rim, dumps of room.c: agents per cell of ground in rings behind the rim, holes included.
  python3 research/worlds/profiles.py tubes scene-s1-t01000 ...
        The same runs along the tubes: from each head inward, at every 4 cells the densest place within 5 cells to
        each side, as the mean of 7 x 7 cells.
  python3 research/worlds/profiles.py crown research/front/out/e5b/c1/webgpu/s1-state/s1-16000.bin.gz ...
        Crown of veins, the fields that research/front/e5b.sh saves (ADR 0087): the share of the ground that the colony
        reached and that holds an agent. A cell holds one agent at most, so this too is agents per cell of ground.
        The rings start at the open ground that the front has not reached. The neck of 44 rows does not count.
"""
import gzip
import sys
import numpy as np
from fields import measure, square


def rim(runs):
    p = [measure(r)['agents'] for r in runs]
    n = min(map(len, p))
    p = np.array([q[:n] for q in p])
    for k in (0, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 25, 30, 40):
        if k < n:
            print(f'{5 * k:4} to {5 * k + 5:4} cells: mean {p[:, k].mean():6.2f}   each run '
                  + ' '.join(f'{v:.2f}' for v in p[:, k]))


def tubes(runs, length=240):
    lines = []
    for run in runs:
        n, t = square(run, 700)
        c = np.pad(n, 4)[:-1, :-1].cumsum(0).cumsum(1)
        box = np.zeros_like(n)
        box[3:-4, 3:-4] = ((c[7:, 7:] - c[:-7, 7:] - c[7:, :-7] + c[:-7, :-7]) / 49)[3:-3, 3:-3][:1393, :1393]
        a, r = np.arange(1440) * 2 * np.pi / 1440, np.arange(699)
        rays = t[(700 + np.outer(np.sin(a), r)).astype(int), (700 + np.outer(np.cos(a), r)).astype(int)]
        reach = np.array([np.flatnonzero(q > .5).max() for q in rays])
        # A head: the farthest ray within 6 degrees to each side, near the median radius or beyond it
        tips = [i for i in range(1440) if reach[i] == reach[np.arange(i - 24, i + 25) % 1440].max()
                and reach[i] > .98 * np.median(reach)]
        tips = [i for j, i in enumerate(tips) if j == 0 or i - tips[j - 1] > 12]
        for i in tips:
            p = np.array([np.cos(a[i]), np.sin(a[i])]) * reach[i]
            way, line = -p / np.linalg.norm(p), []
            for _ in range(0, length, 4):
                side = np.array([-way[1], way[0]])
                at = [p + side * s for s in range(-5, 6)]
                dense = [box[int(700 + q[1]), int(700 + q[0])] - 1e-3 * abs(s) for q, s in zip(at, range(-5, 6))]
                best = int(np.argmax(dense))
                p = at[best]
                line.append(dense[best])
                # On: mostly ahead, bent to the side of the tube and a little to the middle
                way = way * 4 + side * (best - 5) * .7 - p / (np.linalg.norm(p) + 1e-6) * .8
                way /= np.linalg.norm(way)
                p = p + way * 4
                if np.linalg.norm(p) < 60:
                    break
            lines.append(line + [np.nan] * (length // 4 - len(line)))
    print(len(runs), 'runs,', len(lines), 'heads: cells behind the tip, mean agents per cell')
    for k in (0, 2, 4, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50):
        print(f'{4 * k:4} {np.nanmean([q[k] for q in lines]):6.1f}')


def flood(starts, ground):
    """The steps (8 neighbours) from the cells `starts` over `ground`, -1 where they do not come."""
    d = np.full(ground.shape, -1)
    d[starts] = 0
    todo = list(zip(*np.nonzero(starts)))
    for y, x in todo:
        for v in range(max(0, y - 1), min(ground.shape[0], y + 2)):
            for u in range(max(0, x - 1), min(ground.shape[1], x + 2)):
                if ground[v, u] and d[v, u] < 0:
                    d[v, u] = d[y, x] + 1
                    todo.append((v, u))
    return d


def crown(files, neck=44):
    rings = [0, 5, 10, 15, 20, 30, 40, 60, 80, 120]
    print(' ' * 28 + 'agents ' + ' '.join(f'{f"{a}-{b}":>7}' for a, b in zip(rings, rings[1:])))
    for file in files:
        raw = gzip.open(file).read()
        w, h, _ = np.frombuffer(raw, '<f8', 3).astype(int)
        field = lambda at, kind: np.frombuffer(raw, kind, w * h, 40 + at * w * h).reshape(h, w)
        opened, agents, front = field(0, 'u1') == 1, field(1, 'u1') > 0, field(2, '<u4')
        fresh, outside = opened & (front == 0), np.zeros((h, w), bool)
        left = fresh.copy()
        while left.any():  # the parts of fresh ground of 100 cells and more; a smaller one is a hole in the colony
            y, x = np.argwhere(left)[0]
            one = np.zeros((h, w), bool)
            one[y, x] = True
            part = flood(one, left) >= 0
            left &= ~part
            if part.sum() >= 100:
                outside |= part
        d = flood(outside, opened)
        ground = opened & (front > 0) & (d > 0)
        ground[:neck] = False
        share = [agents[ground & (d > a) & (d <= b)] for a, b in zip(rings, rings[1:])]
        print(f'{"/".join(file.split("/")[-3:]):28}{agents.sum():6d} '
              + ' '.join(f'{s.mean():7.3f}' if s.size else '      -' for s in share))


if __name__ == '__main__':
    kinds = {'rim': rim, 'tubes': tubes, 'crown': crown}
    if len(sys.argv) < 3 or sys.argv[1] not in kinds:
        sys.exit(__doc__)
    kinds[sys.argv[1]](sys.argv[2:])
