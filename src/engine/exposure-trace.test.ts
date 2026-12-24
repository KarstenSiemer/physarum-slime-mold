import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  crowdGroup,
  LIGHT_BYTES,
  packLight,
  smear,
  TRACE,
  traceHistory,
  traceOn,
  tracePad,
  traceParts,
  tracePieces,
  tracePlaces,
  traceSpan,
  traceWeights,
  type TraceArena,
  type TracedAgent,
} from './exposure-trace';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const box: TraceArena = { width: 200, height: 200, wrap: false, strains: [{ stepSize: 1 }] };

describe('the uniform of the light of the agents', () => {
  /** The members of a block of `source`, in order, with their types in one spelling. */
  const members = (source: string, open: RegExp, member: RegExp) =>
    [...(open.exec(source)?.[1] ?? '').matchAll(member)].map((m) => {
      const type = m.groups?.type ?? '';
      const same: Record<string, string> = { float: 'f32', uint: 'u32', vec2: 'vec2f', vec4: 'vec4f' };
      return [m.groups?.name ?? '', same[type] ?? type, Number(m.groups?.count ?? 1)] as const;
    });
  const glsl = (file: string) =>
    members(read(file), /uniform Light \{([\s\S]*?)\n\} L;/, /^\s*(?<type>\w+) (?<name>\w+)(?:\[(?<count>\d+)\])?;/gm);

  it('has the same members in both shader languages, and as many bytes as packLight() fills', () => {
    const wgsl = members(
      read('./shaders/agent-light.wgsl'),
      /struct Light \{([\s\S]*?)\n\}/,
      /^\s*(?<name>\w+): (?:array<)?(?<type>\w+)(?:, (?<count>\d+)>)?,/gm,
    );
    expect(glsl('./gl/glsl/agent-light.vert')).toEqual(wgsl);
    expect(glsl('./gl/glsl/agent-light.frag')).toEqual(wgsl);
    const words: Record<string, number> = { f32: 1, u32: 1, vec2f: 2, vec4f: 4 };
    expect(wgsl.reduce((sum, [, type, count]) => sum + (words[type] ?? NaN) * count, 0) * 4).toBe(LIGHT_BYTES);
  });

  it('counts the quads: a dot and the parts of a line for each slot', () => {
    const quads = (slots: number, px: number) =>
      packLight(new ArrayBuffer(LIGHT_BYTES), {
        canvas: [2400, 1500],
        view: { center: [100, 100], scale: 1 / px },
        grid: [200, 200],
        wrap: true,
        slots,
        places: tracePlaces(slots),
        head: 0,
        strains: [{ stepSize: 1 }],
      });
    expect(quads(6000, 7.5)).toBe(6000 * 16);
    // Zoomed in a step has more parts, zoomed out several steps share one.
    expect(quads(6000, 20)).toBe(6000 * (1 + 15 * 3));
    expect(quads(262_144, 1500 / 1024)).toBe(262_144 * 3);
    // The most slots of the look, at every zoom: no more quads than the budget and the dots.
    for (const px of [0.2, 1, 3, 8, 60])
      expect(quads(TRACE.slots, px)).toBeLessThanOrEqual(TRACE.quads + TRACE.slots * tracePlaces(TRACE.slots));
  });
});

describe('the rule of the light of the agents', () => {
  it('is on in the style Agents only with one agent per cell, up to a number of slots and of cells', () => {
    const on = { style: 'agents', collisions: true };
    expect(traceOn(on, TRACE.slots, TRACE.cells)).toBe(true);
    expect(traceOn(on, TRACE.slots + 1, 1e6)).toBe(false);
    // Resolution 3,072 with few agents: the maps alone would take 189 MB.
    expect(traceOn(on, 1000, 3072 * 1920)).toBe(false);
    expect(traceOn({ ...on, collisions: false }, 1000, 1e6)).toBe(false);
    expect(traceOn({ ...on, style: 'gel' }, 1000, 1e6)).toBe(false);
  });

  it('gives each agent the same light in all: a share now, and the rest along its way', () => {
    for (const places of [tracePlaces(TRACE.slots), 8, 16]) {
      const w = traceWeights(places);
      expect(w).toHaveLength(places);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
      expect(w[0]).toBe(TRACE.now);
      for (let i = 2; i < places; i++) expect(w[i]).toBeLessThan(w[i - 1] ?? 0);
    }
  });

  it('keeps fewer places, parts and points where there are many slots', () => {
    expect([6000, 262_144, TRACE.slots].map(tracePlaces)).toEqual([16, 8, 5]);
    expect([6000, 262_144, TRACE.slots].map((n) => crowdGroup(n, tracePlaces(n)))).toEqual([1, 2, 2]);
    expect([7.5, 20, 100].map((px) => traceParts(px, 6000, 16))).toEqual([1, 3, 6]);
    expect(traceParts(100, TRACE.slots, 5)).toBe(1);
    expect([0.1, 1.46, 2.9, 3.1].map((px) => traceSpan(px, 8))).toEqual([7, 4, 2, 1]);
  });

  it('lets the light end at 0 at the edge of a quad, and keeps it the same at every length', () => {
    for (const sigma of [0.6, 3])
      for (const length of [0, 0.04, 0.06, 8]) {
        expect(smear(-3 * sigma, 0, length, sigma)).toBeCloseTo(0, 5);
        expect(smear(length + 3 * sigma, 0, length, sigma)).toBeCloseTo(0, 5);
        expect(smear(length / 2, 3 * sigma, length, sigma)).toBeCloseTo(0, 12);
        let sum = 0;
        const d = sigma / 20;
        for (let u = -3 * sigma; u < length + 3 * sigma; u += d)
          for (let v = -3 * sigma; v < 3 * sigma; v += d) sum += smear(u, v, length, sigma) * d * d;
        // 2 pi sigma² for a whole Gaussian: 1 to 7 % lie outside the quad or were taken off its edge.
        const share = sum / (2 * Math.PI * sigma * sigma);
        expect(share).toBeGreaterThan(0.92);
        expect(share).toBeLessThan(0.995);
      }
  });

  it('adds pixels beside the canvas only where the edge of a periodic arena can lie near it', () => {
    // Network in a window of 2,400 × 1,500 pixels: the arena is as high as the canvas, and narrower.
    expect(tracePad(1500, 200, 7.5, 16, 1)).toBe(13);
    expect(tracePad(2400, 200, 7.5, 16, 1)).toBe(0);
    expect(tracePad(1500, 200, 30, 16, 1)).toBe(0);
  });
});

describe('the last places of an agent', () => {
  const path = (states: [number, number][], start = 0) =>
    traceHistory(
      states.map(([x, bits]): TracedAgent[] => [{ x, y: 5.5, bits }]),
      box,
      start,
    )[0]?.map(([x]) => x);

  it('count as rested at the first state, for no longer than the run lasts, and then follow the agent', () => {
    expect(path([[5.5, 4]], 1500)).toEqual(Array(16).fill(5.5));
    expect(path([[5.5, 4]])).toEqual([5.5]);
    expect(path([[5.5, 4]], 2)).toEqual([5.5, 5.5, 5.5]);
    const moved: [number, number][] = [
      [5.5, 4],
      [6.5, 4],
    ];
    expect(path(moved)).toEqual([6.5, 5.5]);
    expect(path(moved, 1500)).toEqual([6.5, ...Array<number>(15).fill(5.5)]);
  });

  it('are gone when it dies, and start anew when it is born or moved farther than a step', () => {
    expect(
      path([
        [5.5, 4],
        [5.5, 0],
      ]),
    ).toEqual([]);
    expect(
      path([
        [5.5, 0],
        [5.5, 4],
      ]),
    ).toEqual([5.5]);
    expect(
      path([
        [5.5, 4],
        [9.5, 4],
      ]),
    ).toEqual([9.5]);
  });

  it('go on across the edge of a periodic arena, and the line takes the short way', () => {
    const wrapped = { ...box, wrap: true };
    const held = traceHistory(
      [199.5, 0.5].map((x): TracedAgent[] => [{ x, y: 5.5, bits: 4 }]),
      wrapped,
      1500,
    )[0];
    expect(held?.slice(0, 2)).toEqual([
      [0.5, 5.5],
      [199.5, 5.5],
    ]);
    const reach = Math.max(...tracePieces(held ?? [], wrapped, 7.5, 6000).flatMap((p) => p.to.map(Math.abs)));
    expect(reach).toBeCloseTo(7.5, 6);
  });
});
