"""The network between the foods of the open dish, on the dumps of run.gpu.test.ts from step 4,000 on, at half the
resolution. go.sh calls it. Needs Python 3 and numpy.

  python3 research/worlds/joined/net.py <folder> <name> ...

foods: how many of the six foods one piece of the network joins (the piece with the most). ground: the share of the dish
with trail above LEVEL. length: the network, smoothed, small holes filled, thinned and without twigs below 80 cells, over
the shortest tree that joins the foods straight. width: the ground of the piece over its length, in cells.
"""
import glob
import os
import sys
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from fields import head, square  # noqa: E402

LEVEL = 5.0
PLACES = ((0, 0), (.36, 20), (.4, 95), (.34, 160), (.42, 230), (.37, 300))  # as FOODS in jobs.ts


def tree(points):
    """The length of the shortest tree that joins the points."""
    left, length, joined = set(range(1, len(points))), 0, [0]
    while left:
        d, j = min((np.hypot(*np.subtract(points[i], points[j])), j) for i in joined for j in left)
        length += d
        joined.append(j)
        left.remove(j)
    return length


def around(m):
    """The eight cells around each cell, in a circle."""
    q = np.pad(m, 1)
    return [q[:-2, 1:-1], q[:-2, 2:], q[1:-1, 2:], q[2:, 2:], q[2:, 1:-1], q[2:, :-2], q[1:-1, :-2], q[:-2, :-2]]


def thin(m):
    """The middle lines of m (Zhang and Suen)."""
    m = m.astype(np.uint8)
    while True:
        before = m.sum()
        for k in (0, 1):
            p = around(m)
            n = sum(p)
            turns = sum((p[i] == 0) & (p[(i + 1) % 8] == 1) for i in range(8))
            a, b = (p[4], p[2] * p[4] * p[6]) if k == 0 else (p[6], p[0] * p[4] * p[6])
            m = m & ~((m == 1) & (n >= 2) & (n <= 6) & (turns == 1) & (p[0] * p[2] * a == 0) & (b == 0))
        if m.sum() == before:
            return m


def prune(lines, k):
    """Cuts the ends k times, then lets the ends that are left grow back as far."""
    c = lines.copy()
    for _ in range(k):
        c = c & ~((c == 1) & (sum(around(c)) <= 1))
    ends = (c == 1) & (sum(around(c)) <= 1)
    for _ in range(k):
        ends = (ends | (sum(around(ends.astype(np.uint8))) > 0)) & (lines == 1)
    return c | (ends & (sum(around(c)) > 0))


def flood(m, start, seen):
    """The cells of m that hang together with `start`, over 8 neighbours. Marks them in `seen`."""
    stack, found = [start], [start]
    seen[start] = True
    while stack:
        y, x = stack.pop()
        for b in range(max(0, y - 1), min(m.shape[0], y + 2)):
            for a in range(max(0, x - 1), min(m.shape[1], x + 2)):
                if m[b, a] and not seen[b, a]:
                    seen[b, a] = True
                    stack.append((b, a))
                    found.append((b, a))
    return found


def piece(m, foods):
    """The piece of m that holds the most foods, and their number."""
    labels, hits = np.zeros(m.shape, np.int32), []
    for food in foods:
        x, y = int(food[0]), int(food[1])
        near = np.argwhere(m[y - 12:y + 13, x - 12:x + 13])
        if len(near) == 0:
            continue
        cell = tuple(near[np.argmin(((near - 12) ** 2).sum(1))] + (y - 12, x - 12))
        if not labels[cell]:
            cells = np.array(flood(m, cell, np.zeros(m.shape, bool)))
            labels[cells[:, 0], cells[:, 1]] = labels.max() + 1
        hits.append(labels[cell])
    if not hits:
        return 0, np.zeros_like(m)
    n, best = max((hits.count(v), v) for v in set(hits))
    return n, labels == best


def smooth(t, r=3):
    """Two box means, so that hairs and the grain of a tube make no branch."""
    for _ in range(2):
        for axis in (0, 1):
            t = sum(np.roll(t, k, axis) for k in range(-r, r + 1)) / (2 * r + 1)
    return t


def fill(m, most=300):
    """Holes below `most` cells belong to the tube. Holes hang together over 4 neighbours."""
    seen, o = m.copy(), m.copy()
    for start in map(tuple, np.argwhere(~m)):
        if seen[start]:
            continue
        stack, hole = [start], [start]
        seen[start] = True
        while stack:
            y, x = stack.pop()
            for b, a in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= b < m.shape[0] and 0 <= a < m.shape[1] and not seen[b, a]:
                    seen[b, a] = True
                    stack.append((b, a))
                    hole.append((b, a))
        if len(hole) < most:
            for cell in hole:
                o[cell] = True
    return o


if __name__ == '__main__':
    print(f'{"run":<24} step foods ground length width agents')
    for name in sys.argv[2:]:
        for path in sorted(glob.glob(os.path.join(sys.argv[1], name + '-t[0-9]*.bin'))):
            side, step = head(path)
            if step < 4000:
                continue
            agents, trail = square(path, side // 2)
            trail = trail.reshape(side // 2, 2, side // 2, 2).mean((1, 3))
            turn = [(r * np.cos(np.radians(a)), r * np.sin(np.radians(a))) for r, a in PLACES]
            foods = [(side * (.5 + x) / 2, side * (.5 + y) / 2) for x, y in turn]
            m = trail > LEVEL
            joined, big = piece(m, foods)
            lines = prune(thin(fill(piece(smooth(trail) > LEVEL, foods)[1])), 40)
            p = around(lines)
            length = (lines * (sum(p[::2]) + 1.414 * sum(p[1::2]))).sum()
            ground = m.sum() / (np.pi * (.4725 * side / 2) ** 2)
            print(f'{name:<24}{step:>5} {joined:>5} {ground:.4f} {length / 2 / tree(foods):>6.2f} '
                  f'{4 * big.sum() / max(length, 1):>5.0f} {int(agents.sum()):>6}')
