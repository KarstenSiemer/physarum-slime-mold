import { describe, expect, it } from 'vitest';
import { at } from '../../engine/at';
import { OutOfMemoryError } from '../../engine/gpu';
import type { Vec3 } from '../agent-reference';
import { KINDS } from '../kinds';
import { RimCamera } from './camera';
import { DEFAULTS, PALETTES, RULES, TINY } from './plans';
import { dot, lay, move, unpackHeading } from './reference';
import { RimNebula } from './rim';
import { half, inside, number, readable } from './test-device';

/** Mean difference of two pictures, in steps of a screen colour. */
const apart = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + Math.abs(v - at(b, i)), 0) / a.length;
/** A mean of the brightest channel, of all pixels or of those that `where` takes. */
const light = (p: number[], width: number, where: (x: number, y: number) => boolean = () => true) => {
  let [sum, count] = [0, 0];
  for (let i = 0; i < p.length / 4; i++) {
    if (!where(i % width, Math.floor(i / width))) continue;
    sum += Math.max(at(p, 4 * i), at(p, 4 * i + 1), at(p, 4 * i + 2));
    count++;
  }
  return sum / count;
};

// The name of the backend puts these tests into a part of CI (ADR 0061). A slow runner takes twice as long as a fast one.
describe('the growing net on webgpu', { timeout: 180_000 }, () => {
  it('the same seed gives the same agents, camera and film picture, live or not', async () => {
    const { device, errors, list, eye, screen, pixels } = await readable();
    const [w, h] = [96, 64];
    const target = screen(w, h);
    const view = target.createView();
    // One sort of the agents lies before it, and one more in the colony that ran before.
    const steps = 27;
    /** A run that comes to the same time in another way, its agents, its camera and its picture. */
    const result = async (seed: number, way: (n: RimNebula) => void | Promise<void>) => {
      const n = await RimNebula.create(device, 'rgba8unorm', seed, TINY.settings);
      await way(n);
      n.advance(steps - n.now);
      n.picture(view, w, h, 2);
      const out = { agents: await list(n), camera: (await eye(n)).slice(0, 15), picture: await pixels(target) };
      n.destroy();
      return out;
    };
    const once = await result(3, (n) => n.run(steps - n.now));
    // Another colony ran before in the same volumes, and the pictures come unevenly, as on a busy machine.
    const live = await result(9, (n) => {
      n.advance(20);
      n.seed(3);
      n.resize(48, 32);
      for (let k = 0; n.now < steps - 2; k++) n.frame(at([0.01, 0.05, 0.2], k % 3), view);
    });
    expect(live).toEqual(once);
    expect(once.agents.length).toBe(TINY.settings.agents);
    expect(errors).toEqual([]);
    target.destroy();
    device.destroy();
  });

  it('draws the net, the stars and the clouds without an error, pauses, and frees all it made', async () => {
    const { device, live, errors, screen, pixels, eye } = await readable();
    const [w, h] = [96, 64];
    const target = screen(w, h);
    const view = target.createView();
    const look = { ...DEFAULTS.look };
    const nebula = await RimNebula.create(device, 'rgba8unorm', 5, { ...TINY.settings, look });
    nebula.resize(w, h);
    await nebula.run(40);
    for (let i = 0; i < 4; i++) nebula.frame(1 / 60, view);
    const { now } = nebula;
    const place = (await eye(nebula)).slice(0, 15);
    for (let i = 0; i < 8; i++) nebula.frame(1 / 60, view, true);
    expect(nebula.now).toBe(now);
    expect((await eye(nebula)).slice(0, 15)).toEqual(place);

    /** The mean of the brightest channel with only these lights. */
    const only = async (parts: Partial<typeof look>) => {
      Object.assign(look, { gain: 0, stars: 0, clouds: 0, ...parts });
      nebula.picture(view, w, h, 1);
      return light(await pixels(target), w);
    };
    const { gain, stars, clouds } = DEFAULTS.look;
    const dark = await only({});
    for (const part of [{ gain }, { stars: 20 * stars }, { clouds: 4 * clouds }])
      expect(await only(part), Object.keys(part)[0]).toBeGreaterThan(dark + 1);

    // A light may change while a film runs.
    Object.assign(look, { gain, glow: 0 });
    nebula.picture(view, w, h, 1);
    const plain = await pixels(target);
    look.glow = 1;
    nebula.picture(view, w, h, 1);
    expect(light(await pixels(target), w)).toBeGreaterThan(light(plain, w) + 1);

    // Every part of the light changes the picture: the colours, that of young parts, the shades, the rim and the wet shine.
    const bare = { ...DEFAULTS.look, glow: 0, stars: 0, clouds: 0 };
    const film = async (change: Partial<typeof look> = {}) => {
      Object.assign(look, bare, change);
      nebula.picture(view, w, h, 1);
      return pixels(target);
    };
    const young = [...bare.colors.slice(0, 6), [1, 0, 0]] as unknown as typeof bare.colors;
    const net = await film();
    for (const part of [
      { colors: PALETTES.ember },
      { colors: young },
      { shade: 0 },
      { dark: 0 },
      { rim: 0 },
      { wet: 0 },
    ])
      expect(apart(await film(part), net), Object.keys(part)[0]).toBeGreaterThan(0.1);

    // The live picture of the colony goes to the left, beside an open text. A film does not.
    const middle = (p: number[]) => {
      let [sum, all] = [0, 0];
      for (let i = 0; i < w * h; i++) {
        const v = at(p, 4 * i) + at(p, 4 * i + 1) + at(p, 4 * i + 2);
        [sum, all] = [sum + v * (i % w), all + v];
      }
      return sum / all;
    };
    const settled = async () => {
      for (let i = 0; i < 8; i++) nebula.frame(0, view, true);
      return middle(await pixels(target));
    };
    await film();
    const straight = await settled();
    nebula.camera.hand.aim(-0.2, 0, true);
    expect(straight - (await settled())).toBeGreaterThan(8);
    expect(await film()).toEqual(net);
    // Nothing of the film goes into the next live picture.
    expect([inside(nebula).fresh, inside(nebula).before]).toEqual([true, undefined]);

    // A tall picture sees a wider angle, from farther away: the whole colony fits.
    const seen = () => new Float32Array(inside(nebula).viewData);
    const wideOne = seen()[29] ?? 0;
    nebula.picture(view, 32, 96, 1);
    expect(seen()[3]).toBeCloseTo((48 / Math.tan(Math.PI / 6)) * 0.5, 3);
    expect(seen()[29]).toBeGreaterThan(1.2 * wideOne);

    nebula.seed(6);
    nebula.resize(0, 0);
    nebula.resize(48, 32);
    nebula.frame(1 / 60, view);
    expect(live.size).toBeGreaterThan(20);
    nebula.destroy();
    // A loop that waits for the graphics card may still ask for more.
    nebula.picture(view, w, h, 1);
    nebula.advance(3);
    nebula.resize(48, 32);
    nebula.frame(1 / 60, view);
    nebula.seed(7);
    await nebula.run(3);
    expect(nebula.gone).toBe(true);
    expect([...live].map((r) => r.label)).toEqual([]);
    expect(errors).toEqual([]);
    target.destroy();
    device.destroy();
  });

  it('the class runs each step by its rules: early, with the slow stream, and with the late flights', async () => {
    const { device, errors, readBuffer, cells } = await readable();
    // Half the side of TINY: on SwiftShader a step takes a seventh of the time. Dense, or no agent begins a flight.
    const dense = { ...TINY.settings, cells: 32, agents: 24_000 };
    const { cells: n, agents } = dense;
    const nebula = await RimNebula.create(device, 'rgba8unorm', 5, dense);
    const parts = inside(nebula);
    let left = 0;
    // In a small volume all comes earlier: the stream from step 18 to 47, the late flights from step 60 to 117.
    for (const s of [12, 33, 90]) {
      await nebula.run(s - 1.5 - nebula.now);
      expect(parts.halves).toBe(2 * s);
      const { held } = parts;
      const agentsNow = async () => {
        const b = await readBuffer(at(parts.agents, parts.held));
        return [Array.from(new Float32Array(b)), Array.from(new Uint32Array(b))] as const;
      };
      const [places, words] = await agentsNow();
      const old = await cells(at(parts.volume, s % 2));
      nebula.advance(1);
      // No sort in this step, so each agent keeps its place in the list.
      expect(parts.held).toBe(held);
      const [moved, headings] = await agentsNow();
      const marks = new Uint16Array(await readBuffer(parts.marks));
      const next = await cells(at(parts.volume, 1 - (s % 2)));

      const grown = (s * 224) / n;
      const share = ([a, b]: readonly [number, number]) => Math.min(1, Math.max(0, (grown - a) / (b - a)));
      const late = share(RULES.flyChange);
      const turn = (k: number, i: number) => (2 * Math.PI * s * k) / RULES.driftTurn + 2 * i;
      const rules = {
        ...RULES,
        n,
        above: RULES.flyAbove[0] * (1 - late) + RULES.flyAbove[1] * late,
        chance: RULES.flyChance[0] * (1 - late) + RULES.flyChance[1] * late,
        drift: RULES.drift * share(RULES.driftChange),
        wave: (2 * Math.PI) / n,
        phase: [turn(1, 0), turn(0.83, 1), turn(0.71, 2)] as const,
      };
      const trail = Array.from({ length: n ** 3 }, (_, i) => number(old[4 * i] ?? 0));
      const cell = (x: number, y: number, z: number) => at(trail, (z * n + y) * n + x);
      const counts = new Uint16Array(n ** 3);
      let [other, flown] = [0, 0];
      for (let i = 0; i < agents; i++) {
        const o = i * 4;
        const p: Vec3 = [at(places, o), at(places, o + 1), at(places, o + 2)];
        const m = move(p, [at(words, o), at(words, o + 1), at(words, o + 2)], at(words, o + 3), s, rules, cell);
        const now = unpackHeading(at(headings, o + 3));
        const q = [0, 1, 2].map((c) => at(moved, o + c));
        const off = m.place.map((v, c) => Math.abs(((v - at(q, c) + 1.5 * n) % n) - 0.5 * n));
        other += Number(!(Math.max(...off) < 0.01 && dot(m.heading, now.heading) > Math.cos(0.003)));
        left += Number(m.leaves);
        flown += Number(now.flight > 0) - Number(m.left > 0);
        const [x, y, z] = q.map(Math.floor) as [number, number, number];
        const k = (z * n + y) * n + x;
        counts[k] = (counts[k] ?? 0) + 1;
      }
      expect(other / agents, `step ${s}`).toBeLessThan(0.002);
      expect(Math.abs(flown), `flights at step ${s}`).toBeLessThan(3);
      expect(marks).toEqual(counts);
      const wanted = lay(trail, counts, n, RULES);
      let worst = 0;
      for (let i = 0; i < n ** 3; i++) {
        const [t, was] = [wanted[i] ?? 0, number(old[4 * i + 1] ?? 0)];
        const got = [0, 1, 2].map((c) => number(next[4 * i + c] ?? 0));
        [t, (was + t) / 2, was].forEach((v, c) => (worst = Math.max(worst, Math.abs(at(got, c) - v) / (0.01 + v))));
      }
      expect(worst).toBeLessThan(0.004);
    }
    expect(left).toBeGreaterThan(40);
    expect(errors).toEqual([]);
    device.destroy();
  });

  it('a film goes evenly, also when its parts of a step add up to a hair less than a step', async () => {
    const { device, errors, eye, screen, pixels, readBuffer } = await readable();
    const [w, h] = [96, 64];
    const target = screen(w, h);
    const view = target.createView();
    const nebula = await RimNebula.create(device, 'rgba8unorm', 2, TINY.settings);
    // 24 steps in 60 pictures. Up to step 74 many of the sums fall short.
    for (let i = 0; i < 110; i++) nebula.advance(24 / 60);
    const uniforms = async () => Array.from(new Float32Array(await readBuffer(inside(nebula).stepBuffer)));
    // On the way in it goes to the emptiest side.
    expect((await uniforms())[40]).toBeGreaterThan(0.5);
    const ways: number[] = [];
    const changes: number[] = [];
    let last: { at: number[]; picture: number[] } | undefined;
    for (let i = 0; i < 30; i++) {
      nebula.picture(view, w, h, 2);
      const now = { at: (await eye(nebula)).slice(12, 15), picture: await pixels(target) };
      if (last) {
        ways.push(Math.hypot(...now.at.map((v, c) => v - at(last?.at ?? [], c))));
        changes.push(apart(now.picture, last.picture));
      }
      last = now;
      nebula.advance(24 / 60);
    }
    // Just before a whole step, at it, and a little later: another volume shows, and nothing jumps.
    const around: number[][] = [];
    for (const part of [Math.ceil(nebula.now) + 1 - 1e-3 - nebula.now, 1e-3, 0.4]) {
      nebula.advance(part);
      nebula.picture(view, w, h, 2);
      around.push(await pixels(target));
    }
    expect(apart(at(around, 0), at(around, 1))).toBeLessThan(0.3 * apart(at(around, 1), at(around, 2)));
    // The flight gets a way, a speed and a push to the side.
    await nebula.run(90 - nebula.now);
    const step = await uniforms();
    const pose = nebula.camera.pose(at(Array.from(new Uint32Array(new Float32Array(step).buffer)), 2));
    const [speed, dodge, ...way] = step.slice(26, 31);
    expect(speed).toBeGreaterThan(0.4 * pose.inside);
    expect(dodge).toBeGreaterThan(0.5);
    RimCamera.axes(pose).forward.forEach((v, i) => {
      expect(at(way, i)).toBeCloseTo(v, 5);
    });
    nebula.destroy();
    device.destroy();
    expect(errors).toEqual([]);
    const middle = (v: number[]) =>
      at(
        [...v].sort((a, b) => a - b),
        v.length >> 1,
      );
    expect(middle(ways)).toBeGreaterThan(0.05);
    expect(Math.max(...ways) / middle(ways)).toBeLessThan(1.5);
    expect(Math.min(...ways) / middle(ways)).toBeGreaterThan(0.5);
    expect(middle(changes)).toBeGreaterThan(0.3);
    expect(Math.max(...changes) / middle(changes)).toBeLessThan(1.6);
  });

  it('a live picture comes to the film picture of the same time, standing and on its flight while a hand turns, and pinned from near to far', async () => {
    const { device, errors, screen, pixels } = await readable();
    const [w, h] = [160, 104];
    const target = screen(w, h);
    const view = target.createView();
    const nebula = await RimNebula.create(device, 'rgba8unorm', 5, TINY.settings);
    nebula.resize(w, h);
    await nebula.run(70);
    const film = async () => {
      nebula.picture(view, w, h, 8);
      return pixels(target);
    };
    nebula.frame(0, view, true);
    const first = await pixels(target);
    for (let i = 0; i < 24; i++) nebula.frame(1 / 60, view, true);
    const still = await pixels(target);
    nebula.frame(1 / 60, view, true);
    const again = await pixels(target);
    // The pictures before go in at their place: so the next one is almost the same.
    expect(apart(still, again)).toBeLessThan(0.2);
    // A last picture that is wrong stays inside the light that the new rays see near by: here it is all white.
    const white = new Uint16Array(w * h * 4).fill(half(20));
    for (const texture of inside(nebula).live?.kept ?? [])
      device.queue.writeTexture({ texture }, white, { bytesPerRow: w * 8 }, [w, h]);
    nebula.frame(1 / 60, view, true);
    expect(apart(await pixels(target), still)).toBeLessThan(40);
    for (let i = 0; i < 24; i++) nebula.frame(1 / 60, view, true);
    const wanted = await film();
    // The first live picture has a ray for four pixels. The next ones fill the rest.
    expect(light(wanted, w)).toBeGreaterThan(20);
    expect(apart(still, wanted)).toBeLessThan(apart(first, wanted));
    expect(apart(still, wanted)).toBeLessThan(2.9);
    nebula.frame(0, view, true);
    for (let i = 0; i < 24; i++) {
      nebula.camera.hand.rotate(0.02, 0.004);
      nebula.frame(1 / 25, view);
    }
    const moving = await pixels(target);
    const there = await film();
    expect(apart(there, wanted)).toBeGreaterThan(8);
    expect(apart(moving, there)).toBeLessThan(8.5);
    nebula.frame(0, view, true);
    for (let i = 0; i < 12; i++) {
      nebula.camera.hand.rotate(0.12, 0.01);
      nebula.frame(1 / 60, view);
    }
    // After a quick turn the last picture counts little: it is soft for a moment, not torn.
    const quick = await pixels(target);
    expect(apart(quick, await film())).toBeLessThan(4);
    // The wheel goes out of the net until the whole colony shows, in the middle of a dark sky.
    for (let i = 0; i < 90; i++) {
      if (i < 20) nebula.camera.key('-');
      nebula.frame(1 / 25, view);
    }
    expect(nebula.camera.pinned).toBe(true);
    const out = await pixels(target);
    expect(apart(out, await film())).toBeLessThan(4);
    const off = (x: number, y: number) => Math.hypot(x - w / 2, y - h / 2) / h;
    const middle = light(out, w, (x, y) => off(x, y) < 0.15);
    expect(middle).toBeGreaterThan(4 * light(out, w, (x, y) => off(x, y) > 0.45));
    nebula.destroy();
    device.destroy();
    expect(errors).toEqual([]);
  });

  it('a film picture is the same in parts, takes the mean of its samples, and misses nothing in its jumps', async () => {
    const { device, errors, screen, pixels, cells, paint } = await readable();
    const [w, h] = [96, 64];
    const target = screen(w, h);
    const nebula = await RimNebula.create(device, 'rgba8unorm', 5, TINY.settings);
    const parts = inside(nebula);
    // Late enough for empty blocks beside full ones.
    await nebula.run(90);
    const film = async (samples: number) => {
      nebula.picture(target.createView(), w, h, samples);
      return pixels(target);
    };
    const [one, four] = [await film(1), await film(4)];
    expect(apart(one, four)).toBeGreaterThan(0.2);
    expect(light(four, w) / light(one, w)).toBeCloseTo(1, 1);
    // Near the eye the reads stay close, however far apart they are elsewhere: else a tube shows a knitted grid.
    nebula.picture(target.createView(), w, h, 4, 4);
    expect(apart(await pixels(target), four)).toBeLessThan(7.3);
    parts.part = 10 * w;
    expect(await film(4)).toEqual(four);
    // Without the marks of the empty blocks a ray reads everywhere.
    for (const t of parts.wide) {
      const v = await cells(t);
      for (let i = 2; i < v.length; i += 4) v[i] = 0;
      paint(t, v);
    }
    expect(apart(await film(4), four)).toBeLessThan(0.45);
    nebula.destroy();
    device.destroy();
    expect(errors).toEqual([]);
  });

  it('a body shows where it is, at its time, inside of the window, and hides the stars behind it', async () => {
    const { device, errors, screen, pixels, paint } = await readable();
    const [w, h] = [96, 64];
    const target = screen(w, h);
    const look = { ...DEFAULTS.look, clouds: 0, stars: 0, glow: 0 };
    const nebula = await RimNebula.create(device, 'rgba8unorm', 5, { ...TINY.settings, look });
    const parts = inside(nebula);
    // The steps are done; from here on the test sets the time and the cells.
    nebula.advance(24);
    const start = nebula.now;
    const n = TINY.settings.cells;
    const { right, up } = RimCamera.axes(nebula.camera.pose(start));
    /** A ball of trail, so many cells to the right and up; `then` and `before` are its strength at the two steps. */
    const ball = (x: number, y: number, then: number, before: number) => {
      const middle = right.map((v, i) => n / 2 + v * x + at(up, i) * y);
      const make = (size: number, texel: (d: number) => number[]) => {
        const out = new Uint16Array(size ** 3 * 4);
        for (let i = 0; i < size ** 3; i++) {
          const p = [i % size, Math.floor(i / size) % size, Math.floor(i / size ** 2)].map(
            (v) => ((v + 0.5) * n) / size,
          );
          // The volume repeats.
          const d = Math.hypot(...p.map((v, c) => ((v - at(middle, c) + 2.5 * n) % n) - n / 2));
          out.set(
            texel(d).map((v) => half(v < 1e-3 ? 0 : v)),
            i * 4,
          );
        }
        return out;
      };
      const trail = make(n, (d) => [0, then, before, 0].map((v) => v * 40 * Math.exp(-((d / 6) ** 4))));
      const wide = make(n / 4, (d) => [then, before, 0, 0].map((v) => v * 20 * Math.exp(-((d / 7) ** 2))));
      for (const t of parts.volume) paint(t, trail);
      for (const t of parts.wide) paint(t, wide);
    };
    const film = async (now: number) => {
      nebula.now = now;
      nebula.picture(target.createView(), w, h, 2);
      return pixels(target);
    };
    const quarter = (p: number[], x: boolean, y: boolean) => light(p, w, (a, b) => a < w / 2 === x && b < h / 2 === y);

    ball(0, 0, 0, 0);
    const dark = light(await film(start), w);
    ball(12, 9, 1, 1);
    const body = await film(start);
    const [there, ...others] = [
      quarter(body, false, true),
      quarter(body, true, true),
      quarter(body, false, false),
      quarter(body, true, false),
    ];
    expect(there).toBeGreaterThan(dark + 12);
    for (const v of others) expect(v).toBeLessThan(dark + 1);

    // Many bright stars, but none in front of the body.
    Object.assign(look, { stars: 400, gain: 0 });
    ball(0, 0, 1, 1);
    const near = (a: number, b: number) => Math.hypot(a - w / 2, b - h / 2) < 3;
    const stars = await film(start);
    expect(light(stars, w, (a, b) => !near(a, b))).toBeGreaterThan(60);
    expect(light(stars, w, near)).toBeLessThan(dark + 8);
    Object.assign(look, { stars: 0, gain: DEFAULTS.look.gain });

    // It grows from the last step but one to the last.
    ball(0, 0, 1, 0);
    const [early, late] = [light(await film(start + 0.05), w), light(await film(start + 0.95), w)];
    expect(late - dark).toBeGreaterThan(3 * (early - dark));

    // A body at the right edge of the box: the same body of the next box, at the left, does not show.
    ball(24, 0, 1, 1);
    const edge = await film(start);
    const lit = (p: number[]) => light(p, w) - dark;
    // Near the window it gets thin, and in the first steps it comes out of the dark.
    ball(0, 0, 1, 1);
    const middle = await film(start);
    expect(lit(edge)).toBeLessThan(0.95 * lit(middle));
    expect(lit(await film(start - 20))).toBeLessThan(0.5 * lit(middle));
    const half2 = (left: boolean) => light(edge, w, (a) => a < w / 2 === left);
    expect(half2(false)).toBeGreaterThan(half2(true) + 1);
    expect(half2(true)).toBeLessThan(dark + 0.2);
    nebula.destroy();
    device.destroy();
    expect(errors).toEqual([]);
  });

  it('another seed keeps the listeners and the speed of the camera, and sizes that do not fit are refused', async () => {
    const { device, errors } = await readable();
    const { settings } = TINY;
    const nebula = await RimNebula.create(device, 'rgba8unorm', 5, settings);
    for (const { usage } of inside(nebula).volume)
      // Else Chromium needs a buffer as large as the volume to empty it, and loses the device at 384 cells.
      expect(usage & GPUTextureUsage.RENDER_ATTACHMENT).not.toBe(0);
    const canvas = document.createElement('canvas');
    nebula.camera.attach(canvas);
    nebula.camera.setSpeed(0.5, nebula.now);
    nebula.seed(6);
    expect(nebula.camera.speed).toBe(0.5);
    expect(nebula.camera.moving).toBe(false);
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -60, cancelable: true }));
    expect(nebula.camera.moving).toBe(true);
    nebula.seed(7);
    expect(nebula.camera.moving).toBe(false);
    await expect(RimNebula.create(device, 'rgba8unorm', 5, { ...settings, cells: 200 })).rejects.toThrow('200 cells');
    // Too little memory is an error of its own: the view then takes a smaller plan.
    device.popErrorScope = () => Promise.resolve(new GPUOutOfMemoryError('full'));
    await expect(RimNebula.create(device, 'rgba8unorm', 5, settings)).rejects.toThrow(OutOfMemoryError);
    nebula.destroy();
    device.destroy();
    expect(errors).toEqual([]);
  });

  it('both kinds take the palette, the speed and the wish for little motion from the view', async () => {
    const { device, errors, live } = await readable();
    const card = { budget: 2 ** 30, touch: false, fullPower: false, tiny: true };
    for (const kind of Object.values(KINDS)) {
      const nebula = await kind.plans(card).own.create(device, 'rgba8unorm', 4);
      const { core } = nebula;
      nebula.resize(32, 24);
      nebula.setSpeed(2);
      if (core instanceof RimNebula) {
        expect(core.settings.pace).toBe(2 * TINY.settings.pace);
        nebula.setPalette?.('ice');
        expect(core.settings.look.colors).toBe(PALETTES.ice);
        // The other nebulas keep their colours.
        expect(TINY.settings.look.colors).toBe(PALETTES.nebula);
        expect(nebula.heavy).toBe(true);
      } else expect(core.speed).toBe(2);
      await nebula.finish(() => false);
      const turn = core instanceof RimNebula ? core.camera.speed : core.camera.turn;
      expect(turn, `${kind.id} stands still`).toBe(0);
      nebula.destroy();
    }
    expect(errors).toEqual([]);
    expect(live.size).toBe(0);
    device.destroy();
  });
});
