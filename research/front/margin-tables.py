#!/usr/bin/env python3
"""The tables of margin-rules-numbers.md from the settings (.jsonl) and the scores (.csv) of the study of the closed rim.

Unpack the logs first (README.md, The study of the closed rim). <dir> is research/flow/logs/engine/closed-rim-0108:

  python3 research/front/margin-tables.py <dir> means rc rd ab fi   the mean scores per value of each setting
  python3 research/front/margin-tables.py <dir> ablation            ab against the same runs in rd, at the same steps
  python3 research/front/margin-tables.py <dir> confirm             the four forms of fi
  python3 research/front/margin-tables.py <dir> spread              how far two seeds of one case differ
  python3 research/front/margin-tables.py <dir> lists               the cases, the runs in range and the best of each list
  python3 research/front/margin-tables.py <dir> app                 the runs in the app: the look ahead, more seeds, B
  python3 research/front/margin-tables.py <dir> sheet               the depth of the sheet behind the rim (margins.csv)
  python3 research/front/margin-tables.py <runs> margins            writes margins.csv from <runs>/*/margin.jsonl (margin.ts)

A dump counts when its radius is 1.3 to 3.14 times the start disc and no part of the colony is at the edge of the
grid. A run is the mean over its dumps, a row the mean over its runs. Lower is nearer to the video.
"""
import collections, csv, glob, json, os, statistics as st, sys

COLS = ['total', 'fans', 'spectrum', 'net', 'symmetry']
# The words of the lists for the names in the .jsonl files.
WORDS = dict(so='Sensor distance on bare ground', add='Extra sensor distance', p='Power of the share, sensors',
             full='Full trail', low='Step on bare ground', high='Step on full trail', pm='Power of the share, step',
             sa='Sensor angle', ra='Rotation angle', decay='Decay', dens='Agents per cell', root='Crowd limit',
             rt='Random turn', cap='Cap of the trail, times the full trail (0: none)',
             tsa='Sensor angle on full trail (0: as on bare ground)',
             tra='Rotation angle on full trail (0: as on bare ground)', ahead='Look ahead', order='Step order',
             seed='Seed', smooth='Sensors read between the cells', base='Run of rc that it starts from', label='Case')
LABEL = {'ohne Rauschen': 'no noise of the step', 'ohne Wurzel': 'deposit by the count, no root',
         'cap aus': 'no cap', 'cap 1.5': 'cap at 1.5 times the full trail', 'Winkel fest': 'fixed angles',
         'eine Potenz': 'power 2 for sensors and step', 'Schritt p1': 'power 1 for the step',
         'dens .7': '0.7 agents per cell', 'low .45': '0.45 cells on bare ground', 'A': 'A', 'B voll 30': 'B',
         'C low.45 dens.6': 'C: B with a step of 0.45 and 0.6 agents per cell',
         'D RA45 SA45 dens.6': 'D: C with a sensor angle of 45'}


def settings(d, p):
    with open(os.path.join(d, p + '.jsonl')) as f:
        return {r['name']: r for r in map(json.loads, f)}


def scores(d, p, steps=None):
    b = collections.defaultdict(list)
    with open(os.path.join(d, p + '.csv')) as f:
        for r in csv.DictReader(f):
            if 1.3 <= float(r['r']) <= 3.14 and float(r['border']) == 0 and (steps is None or int(r['step']) in steps):
                b[r['run']].append(r)
    return {k: {c: st.mean(float(x[c]) for x in v) for c in COLS} for k, v in b.items()}


def load(d, p, steps=None):
    return settings(d, p), scores(d, p, steps)


def table(head, rows):
    w = [max(len(str(r[i])) for r in [head, *rows]) for i in range(len(head))]
    line = lambda r: '| ' + ' | '.join(str(c).ljust(w[i]) for i, c in enumerate(r)) + ' |'
    print('\n'.join([line(head), '| ' + ' | '.join('-' * n for n in w) + ' |', *map(line, rows)]) + '\n')


mean = lambda rs: [f'{st.mean(r[c] for r in rs):.2f}' for c in COLS]


def means(d, p):
    P, R = load(d, p)
    print(f'{p}: {len(R)} of {len(P)} runs have a dump in range\n')
    rows = []
    for k in next(iter(P.values())):
        g = collections.defaultdict(list)
        for n in P:
            if n in R: g[P[n][k]].append(R[n])
        if k == 'name' or len(g) < 2: continue
        for i, (v, rs) in enumerate(sorted(g.items(), key=lambda x: str(x[0]) if isinstance(x[0], str) else x[0])):
            rows.append([WORDS.get(k, k) if i == 0 else '', LABEL.get(v, v), len(rs), *mean(rs)])
    table(['Setting', 'Value', 'Runs', 'Total', 'Fans', 'Spectrum', 'Net', 'Symmetry'], rows)


def ablation(d):
    PD, D = load(d, 'rd', (300, 500))
    PA, A = load(d, 'ab', (300, 500))
    rows = []
    for b in (57, 12):
        x = [D[n] for n in PD if PD[n]['base'] == b and PD[n]['smooth'] == 0]
        rows.append([f'rc-{b}', 'all rules', ', '.join(f"{r['total']:.2f}" for r in x), *mean(x)])
        for l in dict.fromkeys(q['label'] for q in PA.values() if q['base'] == b):
            x = [A[n] for n in PA if PA[n]['base'] == b and PA[n]['label'] == l]
            # The lever of the root at rc-57 holds the cap too, so the run without it lost both.
            label = 'no root and no cap' if (b, l) == (57, 'ohne Wurzel') else LABEL[l]
            rows.append(['', label, ', '.join(f"{r['total']:.2f}" for r in x), *mean(x)])
    table(['Start', 'Change', 'Total, seeds 1, 2', 'Total', 'Fans', 'Spectrum', 'Net', 'Symmetry'], rows)


def confirm(d):
    P, R = load(d, 'fi')
    rows = []
    for l in dict.fromkeys(q['label'] for q in P.values()):
        x = [R[n] for n in P if P[n]['label'] == l]
        rows.append([LABEL[l], ', '.join(f"{r['total']:.2f}" for r in x), *mean(x)])
    table(['Form', 'Total, seeds 1, 2, 3', 'Total', 'Fans', 'Spectrum', 'Net', 'Symmetry'], rows)


def spread(d):
    rows = []
    for p in ('rd', 'ab', 'fi'):
        P, R = load(d, p)
        g = collections.defaultdict(list)
        for n in R: g[json.dumps({k: v for k, v in P[n].items() if k not in ('name', 'seed')})].append(R[n]['total'])
        s = [max(v) - min(v) for v in g.values() if len(v) > 1]
        rows.append([p, len(s), f'{st.median(s):.2f}', f'{max(s):.2f}'])
    table(['List', 'Cases with 2 or 3 seeds', 'Median range of the total', 'Largest range'], rows)


def of_lists(d):
    rows = []
    for p in 'v w x y z aa bb cc dd ee ra rb rc rd ab fi'.split():
        with open(os.path.join(d, 'cases', p + '.txt')) as f:
            cases = {l.split()[0].removeprefix('VITE_NAME=') for l in f if l.startswith('VITE_NAME=')}
        first = p in ('v', 'w', 'x', 'y', 'z')
        with open(os.path.join(d, 'v-z.csv' if first else p + '.csv')) as f:
            n = collections.Counter(r['run'] for r in csv.DictReader(f) if 1.3 <= float(r['r']) <= 3.14 and float(r['border']) == 0)
        R = {k: v['total'] for k, v in scores(d, 'v-z' if first else p).items() if k in cases}
        best = min(R, key=R.get)
        rows.append([p, len(cases), len(R), f'{st.median(R.values()):.2f}, {best} {R[best]:.2f} ({n[best]})'])
    table(['List', 'Cases', 'In range', 'Median, best total'], rows)


def app(d):
    rows = []
    for name, run, seeds, steps in (('A', 'app-gpu', (1, 2, 3), (400, 700)),
                                    ('A with a look ahead of 0', 'app-la0', (1, 2, 3), (400, 700)),
                                    ('A', 'app-gpu', (1, 2, 3, 4, 5, 6), (400, 1000)),
                                    ('A', 'app-gpu', (1, 2, 3), (400, 700, 1000)),
                                    ('B', 'app-b', (1,), (400, 700, 1000))):
        R = scores(d, 'app', steps)
        x = [R[f'{run}-s{s}'] for s in seeds]
        rows.append([name, ', '.join(map(str, steps)), ', '.join(f"{r['total']:.2f}" for r in x), *mean(x)])
    table(['Form', 'Steps', 'Total per seed, from seed 1', 'Total', 'Fans', 'Spectrum', 'Net', 'Symmetry'], rows)


# One line per run, dump and strain: W is the median depth of the sheet over the arcs of the rim, in cells.
MARGINS = ['run', 'scene', 'step', 'strain', 'alive', 'W', 'cm_per_hour', 'empty_behind']


def margins(d):
    out = csv.writer(sys.stdout, lineterminator='\n')
    out.writerow(MARGINS)
    for file in sorted(glob.glob(os.path.join(d, '*', 'margin.jsonl'))):
        with open(file) as f:
            for r in map(json.loads, f):
                v = r.get('speed')
                out.writerow([r['name'], r['scene'], r['step'], r['strain'], r.get('alive'), r.get('Wmedian'),
                              round(v['mmPerHour'] / 10, 3) if v else None, r.get('emptyBehind')])


def sheet(d):
    g = collections.defaultdict(list)
    with open(os.path.join(d, 'margins.csv')) as f:
        for r in csv.DictReader(f):
            if r['scene'] == 'crown': g[r['run'].rsplit('-s', 1)[0], round(int(r['step']), -3)].append(r)
    def span(rs, k, n):
        v = sorted(float(r[k]) for r in rs if r[k])
        ends = list(dict.fromkeys(f'{x:.{n}f}' for x in (v[0], v[-1]))) if v else ['-']
        return ' to '.join(ends)
    rows = [[run, step, len(rs), span(rs, 'W', 1), span(rs, 'cm_per_hour', 1), span(rs, 'empty_behind', 2)]
            for (run, step), rs in sorted(g.items()) if step in (8000, 16000, 32000)]
    table(['Runs', 'Step', 'Seeds', 'Depth of the sheet', 'Speed of the front, cm/h', 'Empty ground behind'], rows)


if __name__ == '__main__':
    if len(sys.argv) < 3: sys.exit(__doc__)
    d, cmd, *lists = sys.argv[1:]
    if cmd == 'means':
        for p in lists: means(d, p)
    else: {'ablation': ablation, 'confirm': confirm, 'spread': spread, 'lists': of_lists, 'app': app, 'sheet': sheet, 'margins': margins}[cmd](d)
