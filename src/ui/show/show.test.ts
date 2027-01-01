import { describe, expect, it } from 'vitest';
import { CIRCUITS, flipped } from '../../model/circuits';
import { constrain, longSide, reachOn, ruleSet, type Settings } from '../../model/params';
import { presetById } from '../../model/presets';
import { presetOf } from '../../model/strain-presets';
import { nebulaHash, parseNebula } from '../../nebula/address';
import { KINDS, PALETTE_NAMES } from '../../nebula/kinds';
import { SHARP } from '../film/film';
import {
  after,
  Camera,
  changesOf,
  DARK_MS,
  entryAt,
  Faults,
  FADE_MS,
  flipsAt,
  gridOf,
  inputOf,
  leftOut,
  LONGEST,
  lost,
  minutesOf,
  MOST_ZOOM_SPEED,
  NO_LOSSES,
  parseShow,
  PATIENCE_MS,
  PROGRAM,
  readLosses,
  sceneOf,
  secondsOf,
  ShowClock,
  showHash,
  TINY,
  titleOf,
  lineOf,
  netOf,
  COLORS,
  TINY_NET,
  WAIT,
  type Entry,
  type SceneEntry,
} from './show';

const FRAME = 1000 / 60;
const entry: SceneEntry = { kind: 'scene', id: 'maze', pace: 60, from: 30, best: [100, 500], ends: 630, camera: 'in' };
const scenes = (program: readonly Entry[]) => program.filter((e) => e.kind === 'scene');
const list = ['a', 'b', 'c'].map((id): Entry => ({ ...entry, id }));

describe('the program', () => {
  it.each(scenes([...PROGRAM, ...TINY]))('$id is a scene that shows its best steps', (e) => {
    const p = sceneOf(e);
    if (!p) throw new Error('no scene');
    expect(e.from).toBeLessThanOrEqual(e.best[0]);
    expect(e.best[0]).toBeLessThan(e.best[1]);
    expect(e.ends).toBeGreaterThanOrEqual(e.best[1]);
    expect(e.flips !== undefined).toBe(p.circuit !== undefined);
    // The settings that the show changes are such as the app runs.
    const own = p.settings();
    const s = { ...own, ...changesOf(e, own) };
    expect(constrain(s)).toEqual(s);
    // Another grid of a scene on Slime mold needs another Supply reach (ADR 0143).
    if (ruleSet(s) === 'joined') expect(s.supplyReach).toBe(reachOn(own.supplyReach, longSide(own), longSide(s)));
    expect(titleOf(e)).not.toBe('');
    if (e.strain) expect(presetOf(s, 0)?.id).toBe(e.strain);
    if (e.rails) expect(p.rails).toBeDefined();
  });

  // The device took a smaller lattice in the first turn. The next turn starts on it, with the reach of that lattice.
  it('keeps the Supply reach with the grid that a scene ran on', () => {
    const own = presetById('city-paris')?.settings();
    if (!own) throw new Error('no scene');
    const ran: Settings = { ...own, lattice: [800, 800], supplyReach: reachOn(own.supplyReach, longSide(own), 800) };
    expect(ran.supplyReach).toBeLessThan(own.supplyReach);
    expect({ ...own, ...gridOf(ran) }).toEqual(ran);
  });

  // On Slime mold a colony stays a dense mesh for longer, so these two end later than before: at 3,300 and 6,000 (ADR 0147).
  it('runs the two scenes on Slime mold for these steps', () => {
    const joined = scenes(PROGRAM).filter((e) => {
      const s = sceneOf(e)?.settings();
      return s && ruleSet(s) === 'joined';
    });
    expect(joined.map((e) => [e.id, e.ends])).toEqual([
      ['maze', 24_000],
      ['city-paris', 12_000],
    ]);
  });

  it('has each scene once, and a round of about ten minutes', () => {
    expect(new Set(PROGRAM.map((e) => e.id)).size).toBe(PROGRAM.length);
    expect(PROGRAM.length).toBeGreaterThanOrEqual(8);
    expect(minutesOf(PROGRAM, 7)).toBeGreaterThan(7);
    expect(minutesOf(PROGRAM, 7)).toBeLessThan(14);
  });

  it('puts no two scenes side by side that look alike, the last one and the first one too', () => {
    // What a person takes for the same picture, by eye.
    const looks = [
      ['closed-rim', 'silk', 'city-paris'], // a yellow net that grows from the middle
      ['maze', 'two-of-three'], // thick yellow tubes between walls
      ['wide-weave', 'three-networks'], // three colours
      ['siege'],
      ['cyclones'],
      ['growing-net'], // the only one in space
    ];
    const lookOf = (e: Entry) => looks.findIndex((l) => l.includes(e.id));
    for (const e of PROGRAM) {
      expect(lookOf(e), e.id).toBeGreaterThanOrEqual(0);
      expect(lookOf(e), e.id).not.toBe(lookOf(after(PROGRAM, e.id)));
    }
  });

  it('gives every scene a new seed each time', () => {
    const seeds = scenes(PROGRAM).flatMap((e) => [1, 2].map(() => sceneOf(e)?.settings().seed));
    expect(new Set(seeds).size).toBe(seeds.length);
  });

  it('has the growing net with the words of the view Nebula, and each time with other colors and another seed', () => {
    const nets = PROGRAM.filter((e) => e.kind === 'net');
    expect(nets.map((e) => e.id)).toEqual(['growing-net']);
    for (const e of [...nets, ...TINY_NET.filter((e) => e.kind === 'net')]) {
      expect(titleOf(e)).toBe(KINDS.growing.name);
      expect(lineOf(e)).toBe(KINDS.growing.art);
    }
    for (const e of scenes(PROGRAM)) expect(lineOf(e)).toBeUndefined();
    expect([...COLORS].sort()).toEqual(Object.keys(PALETTE_NAMES).sort());
    expect([0, 1, 2, 3, 4].map((n) => netOf(n, 0, true).palette)).toEqual([...COLORS, COLORS[0]]);
    // Every seed is one that the address of the view can name.
    for (const random of [0, 0.5, 1 - Number.EPSILON]) {
      const { seed } = netOf(0, random, true);
      expect(parseNebula(nebulaHash('growing', seed))).toEqual({ kind: 'growing', seed });
    }
    expect(netOf(0, 0.2, true).seed).not.toBe(netOf(0, 0.7, true).seed);
    // The camera flies in only when it may move.
    expect([true, false].map((moves) => netOf(0, 0, moves).still)).toEqual([false, true]);
  });

  it('gives the net another try after a fault, and a rest that doubles after more of them in a row', () => {
    const [faults, hour] = [new Faults(), 3_600_000];
    expect(faults.rests(0)).toBe(false);
    faults.add(0);
    expect(faults.rests(0)).toBe(false);
    faults.add(10);
    expect([10, hour + 9, hour + 10].map((now) => faults.rests(now))).toEqual([true, true, false]);
    faults.add(2 * hour);
    expect([4 * hour - 1, 4 * hour].map((now) => faults.rests(now))).toEqual([true, false]);
    // Its turn came: two faults days apart are not two in a row.
    faults.clear();
    expect(faults.rests(2 * hour)).toBe(false);
    faults.add(3 * hour);
    expect(faults.rests(3 * hour)).toBe(false);
  });

  it('goes round in its order, and leaves out what failed', () => {
    expect(after(list, 'a').id).toBe('b');
    expect(after(list, 'c').id).toBe('a');
    expect(after(list, undefined).id).toBe('a');
    expect(after(list, 'a', new Set(['b'])).id).toBe('c');
    expect(after(list, 'b', new Set(['c', 'a'])).id).toBe('b');
    // With all of them out it goes on: a stream must not end.
    expect(after(list, 'b', new Set(['a', 'b', 'c'])).id).toBe('c');
    expect(entryAt(list, 'b').id).toBe('b');
    expect(entryAt(list, 'b', new Set(['b'])).id).toBe('c');
    expect(entryAt(list, 'nonsense').id).toBe('a');
  });
});

describe('the clock', () => {
  /** Runs the clock until it is over; the step follows `pace`. */
  function play(pace: number, clock = new ShowClock(entry, FADE_MS)) {
    const seen: { t: number; step: number; phase: string; curtain: number }[] = [];
    let step = entry.from;
    clock.rise();
    for (let t = 0; clock.phase !== 'over' && t < 1e6; t += FRAME) {
      step += (pace * FRAME) / 1000;
      const phase = clock.tick(FRAME, Math.floor(step));
      seen.push({ t, step, phase, curtain: clock.curtain });
    }
    return seen;
  }

  it('waits in the dark until the picture is ready', () => {
    const clock = new ShowClock(entry, FADE_MS);
    expect(clock.tick(60_000, 5000)).toBe('dark');
    expect(clock.curtain).toBe(1);
  });

  it('shows an entry after 8 s in the dark whatever its step is, and leaves it after 60 s', () => {
    const clock = new ShowClock(entry, FADE_MS);
    const wait = (ms: number) => {
      for (let t = 0; t < ms; t += 100) clock.tick(100, 0);
    };
    expect(clock.from).toBe(entry.from);
    wait(DARK_MS - 500);
    expect(clock.from).toBe(entry.from);
    wait(1000);
    expect(clock.from).toBe(1);
    // A pause and a hidden tab take no time of it.
    for (let i = 0; i < 1000; i++) clock.tick(0, 0);
    clock.tick(PATIENCE_MS, 0);
    wait(PATIENCE_MS - DARK_MS - 1500);
    expect([clock.phase, clock.late]).toEqual(['dark', false]);
    wait(1500);
    expect([clock.phase, clock.late]).toEqual(['over', true]);
    expect(clock.curtain).toBe(1);
  });

  it('comes out of the dark only from the dark', () => {
    const clock = new ShowClock(entry, FADE_MS);
    clock.rise();
    clock.skip();
    clock.rise();
    expect(clock.phase).toBe('out');
  });

  it('comes out of the dark, shows its steps and goes back into the dark while the run goes on', () => {
    const seen = play(entry.pace);
    const out = seen.find((s) => s.phase === 'out');
    expect(out?.step).toBeCloseTo(entry.ends, -1);
    const end = seen.at(-1);
    expect(end?.phase).toBe('over');
    expect(end?.curtain).toBe(1);
    expect((end?.t ?? 0) / 1000).toBeCloseTo(secondsOf(entry) + FADE_MS / 1000, 0);
    // No jump in the brightness: no picture changes by more than 2 %.
    const curtains = [1, ...seen.map((s) => s.curtain)];
    for (const [i, c] of curtains.slice(1).entries()) expect(Math.abs(c - (curtains[i] ?? 0))).toBeLessThan(0.02);
    expect(seen.filter((s) => s.phase === 'run').every((s) => s.curtain === 0)).toBe(true);
    expect(seen.filter((s) => s.phase === 'in').length * FRAME).toBeCloseTo(FADE_MS, -2);
  });

  it('leaves a scene after its longest time on a slow computer', () => {
    const out = play(1).find((s) => s.phase === 'out');
    expect((out?.t ?? 0) / 1000).toBeCloseTo(LONGEST * secondsOf(entry), 0);
  });

  it('says how far the entry is, by its steps or on a slow computer by its time', () => {
    const clock = new ShowClock(entry, FADE_MS);
    clock.rise();
    expect(clock.share(entry.from)).toBe(0);
    expect(clock.share((entry.from + entry.ends) / 2)).toBeCloseTo(0.5, 2);
    for (let t = 0; t < (LONGEST * secondsOf(entry) * 1000) / 2; t += FRAME) clock.tick(FRAME, entry.from);
    expect(clock.share(entry.from)).toBeCloseTo(0.5, 2);
    expect(clock.share(entry.ends)).toBe(1);
  });

  it('rests while no time passes, and a hidden tab counts as one picture', () => {
    const clock = new ShowClock(entry, FADE_MS);
    clock.rise();
    for (let i = 0; i < 1000; i++) clock.tick(0, 100);
    expect(clock.seconds).toBe(0);
    expect(clock.curtain).toBe(1);
    clock.tick(3_600_000, 100);
    expect(clock.seconds).toBe(0.25);
    expect(clock.phase).toBe('in');
  });

  it('goes on to the next scene when asked, from the brightness of that moment', () => {
    const clock = new ShowClock(entry, FADE_MS);
    clock.rise();
    for (let i = 0; i < 30; i++) clock.tick(FRAME, 40);
    const before = clock.curtain;
    clock.skip();
    clock.tick(FRAME, 40);
    expect(clock.phase).toBe('out');
    expect(Math.abs(clock.curtain - before)).toBeLessThan(0.02);
    // A second press changes nothing, and in the dark the turn goes on at once.
    clock.skip();
    expect(clock.phase).toBe('out');
    const dark = new ShowClock(entry, FADE_MS);
    dark.skip();
    expect(dark.tick(FRAME, 0)).toBe('over');
  });
});

describe('the camera', () => {
  /** 3,072 cells on 2,560 pixels. */
  const scale = 1.2;
  function path(e: SceneEntry, share: (seconds: number) => number, cells = scale) {
    const camera = new Camera(e);
    const zooms = [camera.tick(0, 0, cells)];
    for (let t = FRAME; t <= secondsOf(e) * 1000 * LONGEST; t += FRAME)
      zooms.push(camera.tick(FRAME, Math.min(1, share(t / 1000)), cells));
    return zooms;
  }
  const steady = (e: SceneEntry) => (t: number) => t / secondsOf(e);
  const long: SceneEntry = { ...entry, ends: 30 + 60 * 80 };
  const speeds = (zooms: number[]) => zooms.slice(1).map((z, i) => (Math.log(z / (zooms[i] ?? 1)) / FRAME) * 1000);

  it.each(['in', 'out'] as const)('moves %s, starts and ends at rest, and stays sharp', (move) => {
    const e = { ...long, camera: move };
    const zooms = path(e, steady(e));
    const [first, last] = [zooms[0] ?? 0, zooms.at(-1) ?? 0];
    const [small, large] = move === 'in' ? [first, last] : [last, first];
    expect(small).toBeCloseTo(1, 3);
    expect(scale / large).toBeCloseTo(SHARP, 3); // as close as the picture stays sharp
    for (const z of zooms) {
      expect(z).toBeGreaterThanOrEqual(1);
      expect(scale / z).toBeGreaterThanOrEqual(SHARP - 1e-9);
    }
    const v = speeds(zooms).map(Math.abs);
    expect(Math.max(...v)).toBeLessThanOrEqual(MOST_ZOOM_SPEED * 1.001);
    expect(Math.max(...v.slice(0, 30))).toBeLessThan(0.0005);
    expect(Math.max(...v.slice(-30))).toBeLessThan(0.0005);
  });

  it('keeps its speed when the steps come all at once', () => {
    const v = speeds(path(long, (t) => (t < 20 ? 0 : 1))).map(Math.abs);
    expect(Math.max(...v)).toBeLessThanOrEqual(MOST_ZOOM_SPEED * 1.001);
  });

  it('goes a shorter way in a short scene', () => {
    const zooms = path(entry, steady(entry));
    expect(Math.max(...speeds(zooms))).toBeLessThanOrEqual(MOST_ZOOM_SPEED * 1.001);
    expect(Math.max(...zooms)).toBeLessThan(1.1);
  });

  it('rests where the whole picture is not sharper than it must be, and in an entry without a move', () => {
    expect(new Set(path(long, steady(long), 0.79))).toEqual(new Set([1]));
    const { camera: _camera, ...still } = long;
    expect(new Set(path(still, steady(still)))).toEqual(new Set([1]));
  });
});

describe('the switches of a circuit', () => {
  it.each([2, 3, 4])('walk through all positions of %i switches, one at a time, and come back', (inputs) => {
    let row = '0'.repeat(inputs);
    const rows = [row];
    for (let n = 0; n < 2 ** inputs; n++) rows.push((row = flipped(row, inputOf(n, inputs))));
    expect(rows.at(-1)).toBe(rows[0]);
    expect(new Set(rows).size).toBe(2 ** inputs);
  });

  it('turns at its steps', () => {
    const flips = { first: 1500, every: 400 };
    expect([0, 1499, 1500, 1899, 1900, 4300].map((step) => flipsAt(flips, step))).toEqual([0, 0, 1, 1, 2, 8]);
  });

  it('every circuit of the program shows all its positions', () => {
    for (const e of scenes(PROGRAM)) {
      const id = sceneOf(e)?.circuit;
      if (!id || !e.flips) continue;
      expect(flipsAt(e.flips, e.ends)).toBeGreaterThanOrEqual(2 ** CIRCUITS[id].inputs.length - 1);
    }
  });
});

describe('the address', () => {
  it.each([
    ['#show', { names: true, camera: true }],
    ['#show&names=off&camera=off', { names: false, camera: false }],
    ['#show&from=siege', { names: true, camera: true, from: 'siege' }],
  ])('%s there and back', (hash, options) => {
    expect(parseShow(hash)).toEqual(options);
    expect(showHash(options)).toBe(hash);
  });

  it('reads nonsense as nothing', () => {
    expect(parseShow('')).toBeUndefined();
    expect(parseShow('#showing')).toBeUndefined();
    expect(parseShow('#s=show')).toBeUndefined();
    const plain = { names: true, camera: true };
    expect(parseShow('#show&names=maybe&&=&camera&nebula=off')).toEqual(plain);
    expect(parseShow('#show&from=%3Cscript%3E')).toEqual(plain);
    expect(parseShow('#show&from=')).toEqual(plain);
  });
});

describe('a lost graphics device', () => {
  it('waits 3 s after the first loss, and longer after another one within ten minutes', () => {
    const waits: number[] = [];
    let losses = NO_LOSSES;
    for (const minute of [0, 1, 2, 5, 9]) {
      const next = lost(losses, minute * 60_000, 'a');
      waits.push(next.wait);
      ({ losses } = next);
    }
    expect(waits).toEqual([WAIT.first, WAIT.again, WAIT.again, WAIT.again, WAIT.again]);
    // An hour later it is a first one again.
    expect(lost(losses, 3_600_000, 'a').wait).toBe(WAIT.first);
  });

  it('leaves out an entry that ran at two losses, also hours apart', () => {
    const one = lost(NO_LOSSES, 0, 'a').losses;
    expect(leftOut(one)).toEqual(new Set());
    const other = lost(one, 1000, 'b').losses;
    expect(leftOut(other)).toEqual(new Set());
    expect(leftOut(lost(other, 9e6, 'a').losses)).toEqual(new Set(['a']));
    expect(leftOut(lost(one, 0, undefined).losses)).toEqual(new Set());
  });

  it('comes back over a reload, and nonsense counts as nothing', () => {
    const { losses } = lost(NO_LOSSES, 1000, 'a');
    expect(readLosses(JSON.stringify(losses))).toEqual(losses);
    for (const text of [null, '', '{', 'null', '7', '{"at":3}', '{"at":[],"ran":null}'])
      expect(readLosses(text)).toEqual(NO_LOSSES);
    expect(readLosses('{"at":["x",5],"ran":{"a":"b","c":2}}')).toEqual({ at: [5], ran: { c: 2 } });
  });

  it('keeps over the next loss that Full power went off, until somebody read it', () => {
    const told = { ...lost(NO_LOSSES, 1000, 'a').losses, power: true };
    expect(readLosses(JSON.stringify(told))).toEqual(told);
    expect(lost(told, 2000, 'b').losses.power).toBe(true);
    expect(readLosses('{"at":[],"ran":{},"power":"yes"}')).toEqual(NO_LOSSES);
  });
});
