#!/usr/bin/env python3
"""The tables of README.md from the dumps of run.sh. Needs Python 3 and numpy.

  python3 research/worlds/tables.py check                        the runs of `run.sh check` against the logs
  python3 research/worlds/tables.py heads [open=9] n8-order-s1-t01000:30 ...
                                                                 heads per 1,000 rim cells and the agents per cell of
                                                                 each kind; `near` is the tubes 70 to 120 cells behind
                                                                 the rim; after the colon stands Thick trail
  python3 research/worlds/tables.py trail both1-order-s1-t01000 ...
                                                                 the trail of a cell in thick plasm and in the net
  python3 research/worlds/tables.py band plain-s1-t02500 ...     the agents in the outer 38 cells of the colony
"""
import re
import sys
import numpy as np
from fields import OUT, disc, measure, per_rim, square

# From the logs of the program before it was cleaned, 2026-12-22 (logs/engine/worlds-0115/room.txt): the cells with
# trail above 0.5, and the radius.
LOGGED = {
    ('scene-s7', 500): (158685, 216),
    ('scene-s7', 700): (226353, 263),
    ('n8-order-s7', 500): (216955, 267),
    ('n8-order-s7', 1000): (318919, 342),
    ('n8-exact-s7', 500): (202956, 255),
    ('n8-exact-s7', 1000): (275172, 317),
    ('both1-order-s7', 500): (253413, 353),
    ('both1-order-s7', 700): (273616, 388),
    ('both1-exact-s7', 500): (272575, 290),
    ('both1-exact-s7', 700): (278203, 293),
}


def check():
    ok = True
    for (run, step), want in LOGGED.items():
        text = open(f'{OUT}/log/{run}.txt').read()
        got = re.search(rf'step {step} t\d+ .*heldcells (\d+) .*radius (\d+)', text)
        got = tuple(int(v) for v in got.groups()) if got else None
        ok &= got == want
        print(f'{run:14} step {step:5}  logged {want}  now {got}  {"equal" if got == want else "DIFFERENT"}')
    return ok


def heads(args):
    wide = 5
    print(f'{"dump":28} heads/1000   head   near   tube    net fringe   agents per cell of each kind')
    for a in args:
        if a.startswith('open='):
            wide = float(a[5:])
            continue
        run, _, thick = a.partition(':')
        m = measure(run, float(thick or 30), wide)
        print(f'{run:28} {per_rim(m):10.1f} ' + ' '.join(f'{m[k]["mean"]:6.2f}' for k in ('head', 'near', 'tube', 'net', 'fringe')))


def trail(runs):
    """Thick plasm lies in a disc of radius 4 inside the plasm, the net in no disc of radius 2. Plasm: cells with an
    agent, closed by one cell. So the kinds come from the agents, and the trail does not decide its own test."""
    grow = lambda m, r: disc(m.astype(float), r) > 1e-6
    shrink = lambda m, r: disc(m.astype(float), r) > 1 - 1e-6
    fits = lambda m, r: grow(shrink(m, r), r)
    for run in runs:
        n, t = square(run, 768)
        plasm = shrink(grow(n > 0, 1), 1)
        for name, kind in (('thick plasm', fits(plasm, 4)), ('net', plasm & ~fits(plasm, 2))):
            kind = kind & (n > 0)
            print(f'{run:28} {name:12} {kind.sum():7d} cells, median trail {np.median(t[kind]):6.2f}, '
                  f'in a disc of radius 3 {np.median(disc(t, 3)[kind]):6.2f}')


def band(runs):
    for run in runs:
        m = measure(run)
        print(f'{run:28} {m["count"]:9d} agents, radius {m["radius"]:4d}, in the band {m["band"][0]:6.2f} per cell with '
              f'agents, {m["band"][1]:6.2f} per cell of ground')


if __name__ == '__main__':
    what, args = (sys.argv[1:2] or [''])[0], sys.argv[2:]
    if what == 'check':
        sys.exit(0 if check() else 1)
    elif what == 'heads':
        heads(args)
    elif what == 'trail':
        trail(args)
    elif what == 'band':
        band(args)
    else:
        sys.exit(__doc__)
