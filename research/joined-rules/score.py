# The score of the Y-mazes of run.sh: python3 research/joined-rules/score.py [folder of the runs]
# Food 0 is the left one. y1 has slime on the left arm, y1r on the right one, y2 on both and y0 on none.
import glob, json, statistics, sys

out = sys.argv[1] if len(sys.argv) > 1 else 'research/worlds/out/joined-rules/runs'


def runs(name):
    """For each run the step at which each food was found: 9,999 for one that nobody found."""
    rows = []
    for file in sorted(glob.glob(f'{out}/{name}-s[0-9]*.jsonl')):
        found = {r['touched']: r['step'] for r in map(json.loads, open(file)) if 'touched' in r}
        if found:
            rows.append((found.get(0, 9999), found.get(1, 9999)))
    return rows


rows = [(right, left) for left, right in runs('y1')] + runs('y1r')  # (blank arm, arm with slime)
if rows:
    lead = [slimed - blank for blank, slimed in rows]
    print(f'slime on one arm, {len(rows)} runs: blank arm first {sum(v > 0 for v in lead)}, slimed arm first '
          f'{sum(v < 0 for v in lead)}, both at once {sum(v == 0 for v in lead)}, median lead {statistics.median(lead):.0f}')
for name, what in (('y2', 'slime on both arms'), ('y0', 'no slime')):
    rows = runs(name)
    if rows:
        print(f'{what}, {len(rows)} runs: right first {sum(r < l for l, r in rows)}, left first {sum(l < r for l, r in rows)}, '
              f'both at once {sum(l == r for l, r in rows)}, median first arrival {statistics.median(min(r) for r in rows):.0f}')
