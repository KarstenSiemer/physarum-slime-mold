import { describe, expect, it } from 'vitest';
import {
  choosePlaces,
  clipToCircle,
  clipToRings,
  countryScale,
  cutCorridor,
  EARTH_RADIUS_KM,
  joinWays,
  moveInland,
  nearestWall,
  type Point,
  project,
  roundLine,
  segmentDistance,
  simplify,
  unproject,
} from './geo.ts';

/** The great-circle distance by the haversine formula, in km: a check of the projection that does not share its code. */
function haversine([lon1, lat1]: Point, [lon2, lat2]: Point): number {
  const r = Math.PI / 180;
  const h =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

describe('the azimuthal equidistant projection', () => {
  it('puts a point at its great-circle distance from the centre, east to +x and north to −y', () => {
    // One degree along the equator and along a meridian: 2π R / 360 = 111.195 km.
    const degree = (2 * Math.PI * EARTH_RADIUS_KM) / 360;
    expect(project([1, 0], [0, 0], 1)[0]).toBeCloseTo(degree, 6);
    expect(project([1, 0], [0, 0], 1)[1]).toBeCloseTo(0, 9);
    expect(project([0, 1], [0, 0], 1)[1]).toBeCloseTo(-degree, 6);
    expect(project([10, 20], [10, 20], 7)).toEqual([0, 0]);
    // Paris (Wikidata Q90, P625) from Berlin Hauptbahnhof (Q1097, P625): west and south, at the haversine distance
    // (about 878 km).
    const berlin: Point = [13.369389, 52.525083];
    const paris: Point = [2.352222, 48.856667];
    const [x, y] = project(paris, berlin, 1);
    expect(Math.hypot(x, y)).toBeCloseTo(haversine(berlin, paris), 6);
    expect(Math.hypot(x, y)).toBeGreaterThan(870);
    expect(Math.hypot(x, y)).toBeLessThan(885);
    expect(x).toBeLessThan(0);
    expect(y).toBeGreaterThan(0);
    // The scale divides.
    expect(project(paris, berlin, 100)[0]).toBeCloseTo(x / 100, 9);
  });

  it('has an inverse', () => {
    const center: Point = [139.7671, 35.6812];
    for (const p of [
      [139.0, 36.4],
      [141.2, 34.9],
      [-179.5, 50],
      [139.7671, 35.6812],
    ] as Point[]) {
      const back = unproject(project(p, center, 3.3), center, 3.3);
      expect(back[0]).toBeCloseTo(p[0], 9);
      expect(back[1]).toBeCloseTo(p[1], 9);
    }
  });
});

describe('the distance of a point to a segment', () => {
  it('is the distance to the nearest end beyond the ends and the perpendicular between them', () => {
    expect(segmentDistance([0, 1], [-1, 0], [1, 0])).toBe(1);
    expect(segmentDistance([3, 4], [-1, 0], [0, 0])).toBe(5);
    expect(segmentDistance([2, 0], [0, 0], [0, 0])).toBe(2);
  });
});

describe('Douglas–Peucker', () => {
  it('drops the points within the tolerance and keeps the ends and the corners', () => {
    const line: Point[] = [
      [0, 0],
      [1, 0.0004],
      [2, 0],
      [3, 1],
      [4, 0],
    ];
    expect(simplify(line, 0.001)).toEqual([
      [0, 0],
      [2, 0],
      [3, 1],
      [4, 0],
    ]);
    expect(simplify(line, 2)).toEqual([
      [0, 0],
      [4, 0],
    ]);
  });
});

describe('the clipping of a line to the dish', () => {
  it('keeps the parts inside the circle and cuts at the circle', () => {
    const pieces = clipToCircle(
      [
        [-2, 0],
        [0, 0],
        [0, 2],
      ],
      1,
    );
    expect(pieces).toEqual([
      [
        [-1, 0],
        [0, 0],
        [0, 1],
      ],
    ]);
  });

  it('keeps the chord of a segment whose two ends lie outside, and drops a line outside', () => {
    const chord = clipToCircle(
      [
        [-2, 0.6],
        [2, 0.6],
      ],
      1,
    );
    expect(chord).toHaveLength(1);
    expect(chord[0]?.flat().map((v) => Math.round(v * 1e12) / 1e12)).toEqual([-0.8, 0.6, 0.8, 0.6]);
    expect(
      clipToCircle(
        [
          [2, 0],
          [2, 1],
        ],
        1,
      ),
    ).toEqual([]);
  });

  it('gives two pieces for a line that leaves and comes back, and one piece for a ring across its start', () => {
    const out = clipToCircle(
      [
        [0, 0],
        [2, 0],
        [2, 0.5],
        [0, 0.5],
      ],
      1,
    );
    expect(out).toHaveLength(2);
    // A square ring around the origin whose corners stick out: four pieces, as the corners cut it.
    const ring: Point[] = [
      [-0.9, 0],
      [-0.9, -0.9],
      [0.9, -0.9],
      [0.9, 0.9],
      [-0.9, 0.9],
      [-0.9, 0],
    ];
    const pieces = clipToCircle(ring, 1);
    expect(pieces).toHaveLength(4);
    // The piece across the start of the ring runs from the corner (−0.9, 0.9) through (−0.9, 0) to (−0.9, −0.9).
    expect(pieces.some((p) => p.some(([x, y]) => x === -0.9 && y === 0))).toBe(true);
    expect(pieces.filter((p) => p.some(([x, y]) => x === -0.9 && y === 0))).toHaveLength(1);
    for (const p of pieces) for (const [x, y] of p) expect(Math.hypot(x, y)).toBeLessThanOrEqual(1 + 1e-12);
  });
});

describe('the clipping of a line to rings', () => {
  const square: Point[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [0, 0],
  ];
  const line: Point[] = [
    [-1, 0.5],
    [2, 0.5],
  ];
  it('keeps the part inside or the parts outside', () => {
    expect(clipToRings(line, [square])).toEqual([
      [
        [0, 0.5],
        [1, 0.5],
      ],
    ]);
    expect(clipToRings(line, [square], 'outside')).toEqual([
      [
        [-1, 0.5],
        [0, 0.5],
      ],
      [
        [1, 0.5],
        [2, 0.5],
      ],
    ]);
  });
});

describe('the choice of places', () => {
  const candidates = [
    { name: 'Big', at: [0.1, 0] as Point, population: 900 },
    { name: 'Near Big', at: [0.12, 0] as Point, population: 800 },
    { name: 'Near hub', at: [0.02, 0.02] as Point, population: 700 },
    { name: 'Far away', at: [0.45, 0] as Point, population: 600 },
    { name: 'B', at: [-0.1, 0] as Point, population: 500 },
    { name: 'A', at: [0, 0.1] as Point, population: 500 },
    { name: 'Small', at: [0, -0.1] as Point, population: 100 },
  ];

  it('takes the largest first, ties by name, and gives the reason of every skip', () => {
    const { taken, skipped } = choosePlaces([0, 0], candidates, 3);
    expect(taken.map((t) => t.name)).toEqual(['Big', 'A', 'B']);
    expect(skipped).toEqual([
      { name: 'Near Big', reason: '0.0200 from Big, below 0.03' },
      { name: 'Near hub', reason: '0.0283 from the hub, below 0.05' },
      { name: 'Far away', reason: '0.4500 from the centre, beyond 0.44' },
      { name: 'Small', reason: 'the list is full (maxPlaces 3)' },
    ]);
  });

  it('keeps the spacing and the distance from the hub that the config gives', () => {
    const wide = choosePlaces([0, 0], candidates, 10, undefined, { apart: 0.15 });
    expect(wide.taken.map((t) => t.name)).toEqual(['Big', 'B']);
    expect(wide.skipped[0]).toEqual({ name: 'Near Big', reason: '0.0200 from Big, below 0.15' });
    const near = choosePlaces([0, 0], candidates, 10, undefined, { hubApart: 0.025 });
    expect(near.taken.map((t) => t.name)).toEqual(['Big', 'Near hub', 'A', 'B', 'Small']);
  });

  it('tests the place where settle() moved it, and skips one that settle() refuses', () => {
    const settle = (at: Point): Point | string => (at[1] < -0.05 ? 'no room' : [at[0], at[1] + 0.001]);
    const { taken, skipped } = choosePlaces([0, 0], candidates, 10, settle);
    expect(taken.find((t) => t.name === 'Big')).toEqual({
      name: 'Big',
      at: [0.1, 0.001],
      from: [0.1, 0],
      population: 900,
    });
    expect(skipped.find((s) => s.name === 'Small')?.reason).toBe('no room');
  });

  it('skips a candidate beyond the limit for that reason, before settle() sees it', () => {
    const seen: string[] = [];
    const settle = (at: Point): Point | string => {
      seen.push(at.join());
      return 'not reachable';
    };
    const { skipped } = choosePlaces([0, 0], candidates, 10, settle);
    expect(skipped.find((s) => s.name === 'Far away')?.reason).toBe('0.4500 from the centre, beyond 0.44');
    expect(seen).not.toContain('0.45,0');
  });
});

describe('the move of a place away from a wall', () => {
  const coast: Point[][] = [
    [
      [-1, 0],
      [1, 0],
    ],
  ];
  it('moves a place near a wall along the shortest way to the clearance, and leaves one far away', () => {
    const moved = moveInland([0.2, -0.005], coast, 0.016);
    expect(moved?.[0]).toBeCloseTo(0.2, 12);
    expect(moved?.[1]).toBeCloseTo(-0.016, 12);
    expect(moveInland([0.2, -0.1], coast, 0.016)).toEqual([0.2, -0.1]);
    expect(nearestWall([0.2, -0.1], coast).d).toBeCloseTo(0.1, 12);
  });

  it('moves a place in the tip of a narrow bay out along the bay to the nearest free point', () => {
    // A V of walls with its tip at the origin, open to −y, half its angle atan(0.5): the free point on the axis lies
    // 0.016 / sin(26.57°) = 0.0358 from the tip.
    const bay: Point[][] = [
      [
        [-0.05, -0.1],
        [0, 0],
        [0.05, -0.1],
      ],
    ];
    const moved = moveInland([0, -0.01], bay, 0.016);
    expect(moved).toBeDefined();
    expect(nearestWall(moved ?? [0, 0], bay).d).toBeGreaterThanOrEqual(0.016);
    expect(moved?.[0]).toBeCloseTo(0, 3);
    expect(moved?.[1]).toBeCloseTo(-0.016 / Math.sin(Math.atan(0.5)), 3);
  });

  it('finds no room between two walls closer than twice the clearance', () => {
    const strip: Point[][] = [
      ...coast,
      [
        [-1, -0.02],
        [1, -0.02],
      ],
    ];
    expect(moveInland([0, -0.01], strip, 0.016)).toBeUndefined();
  });
});

describe('a corridor', () => {
  // Two islands, the squares x −1 to −0.1 and 0.1 to 1, y −0.5 to 0.5, and a corridor between them along y = 0.
  const west: Point[] = [
    [-1, -0.5],
    [-0.1, -0.5],
    [-0.1, 0.5],
    [-1, 0.5],
    [-1, -0.5],
  ];
  const east: Point[] = west.map(([x, y]) => [-x, y]);
  const corridor = { name: 'test', from: [-0.3, 0] as Point, to: [0.3, 0] as Point, width: 0.04 };

  it('opens the coasts inside its rectangle and closes its long sides from coast to coast', () => {
    const walls = cutCorridor([west, east], corridor);
    // Each island's ring is cut once: one open line each, then the two sides.
    expect(walls).toHaveLength(4);
    const sides = walls.slice(2);
    for (const side of sides) {
      expect(side).toHaveLength(2);
      expect(side[0]?.[0]).toBeCloseTo(-0.1, 12);
      expect(side[1]?.[0]).toBeCloseTo(0.1, 12);
    }
    expect(sides.map((s) => s[0]?.[1]).sort()).toEqual([-0.02, 0.02]);
    // No wall is left inside the corridor.
    for (const w of walls.slice(0, 2))
      for (const [x, y] of w) expect(Math.abs(y) < 0.02 - 1e-12 && Math.abs(x) <= 0.3).toBe(false);
  });

  it('with the land, gives the same sides, and closes a short side that crosses a coast over the sea', () => {
    const r9 = (v: number) => Math.round(v * 1e9) / 1e9;
    const text = (ws: Point[][]) =>
      ws.map((w) => w.map(([x, y]) => `${String(r9(x))},${String(r9(y))}`).join(' ')).sort();
    // The long sides run from the coast of one island to the coast of the other, as without the land.
    expect(text(cutCorridor([west, east], corridor, [west, east]).slice(2))).toEqual(
      ['0.1,-0.02 -0.1,-0.02', '-0.1,0.02 0.1,0.02'].sort(),
    );
    // An island narrower than the corridor: its end at x = 0.3 crosses the coast at y = ±0.01.
    const narrow: Point[] = [
      [0.1, -0.01],
      [1, -0.01],
      [1, 0.01],
      [0.1, 0.01],
      [0.1, -0.01],
    ];
    expect(() => cutCorridor([west, narrow], corridor)).toThrow(/crosses its end/);
    const walls = cutCorridor([west, narrow], corridor, [west, narrow]);
    // The land's rings, each cut once, and the sea part of the rectangle: one line from the west coast along y = 0.02
    // to x = 0.3, down to the island's coast at y = 0.01, and the same on the side of y = −0.02.
    expect(walls).toHaveLength(4);
    expect(text(walls.slice(2))).toEqual(['0.3,-0.01 0.3,-0.02 -0.1,-0.02', '-0.1,0.02 0.3,0.02 0.3,0.01'].sort());
  });

  it('refuses a corridor whose end lies in the sea', () => {
    expect(() => cutCorridor([west, east], { ...corridor, to: [0.05, 0] })).toThrow(/fewer than two walls/);
    expect(() => cutCorridor([west, east], { ...corridor, to: [0.05, 0] }, [west, east])).toThrow(
      /"to" lies in the sea/,
    );
  });
});

describe('the scale of a country', () => {
  it('puts the farthest point of the land at 0.455', () => {
    const center: Point = [10, 50];
    const ring: Point[] = [
      [10, 50],
      [12, 50],
      [10, 53],
    ];
    const k = countryScale([ring], center);
    const far = Math.max(...ring.map((p) => Math.hypot(...project(p, center, k))));
    expect(far).toBeLessThanOrEqual(0.455);
    expect(far).toBeGreaterThan(0.4549);
    // Three degrees of latitude: 333.6 km.
    expect(k).toBeCloseTo(333.585 / 0.455, 0);
  });
});

describe('rounding and the joins of ways', () => {
  it('rounds to 4 decimals and drops the points that became equal', () => {
    expect(
      roundLine([
        [0.12344, -0.00001],
        [0.12341, 0],
        [0.2, 0.3],
      ]),
    ).toEqual([
      [0.1234, 0],
      [0.2, 0.3],
    ]);
  });

  it('joins ways where two ends meet and stops at a junction of three', () => {
    const p = (n: number): Point => [n, 0];
    const lines = joinWays([
      { id: 2, nodes: [3, 2], line: [p(3), p(2)] },
      { id: 1, nodes: [1, 2], line: [p(1), p(2)] },
      { id: 3, nodes: [0, 1], line: [p(0), p(1)] },
      { id: 4, nodes: [3, 4], line: [p(3), p(4)] },
      { id: 5, nodes: [4, 5], line: [p(4), p(5)] },
      { id: 6, nodes: [4, 6], line: [p(4), p(6)] },
    ]);
    expect(lines).toEqual([
      [p(0), p(1), p(2), p(3), p(4)],
      [p(4), p(5)],
      [p(4), p(6)],
    ]);
  });
});
