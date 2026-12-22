# The looks of the gel and the glow, and the style Agents

This folder belongs to [ADR 0113](../../docs/adr/0113-looks-that-keep-the-detail-of-shared-cells.md) and
[ADR 0114](../../docs/adr/0114-the-agents-style-with-one-agent-per-cell.md). The ADRs tell what was found and decided.
This page says which script gives which number.

Each script runs scenes in the real engine, seed 1, in a headless browser. Run it from the root of the repository:

```bash
npx vitest run --config research/vitest.config.ts research/look/<script>.gpu.test.ts
```

| Script    | What it measures                                                                  | Writes to `out/`          |
| --------- | --------------------------------------------------------------------------------- | ------------------------- |
| `detail`  | how much detail of Agents only the gel and the glow keep, before and now          | `detail.jsonl`, PNG files |
| `veil`    | why the dropped setting Detail from agents drew a veil into the holes of a net    | `veil.jsonl`              |
| `flicker` | the jitter of the gel and the glow while a scene runs, before and now             | `flicker.jsonl`           |
| `gaps`    | how full the colonies with one agent per cell are                                 | `gaps.jsonl`              |
| `time`    | the time of a frame, before and now; `VITE_LOOK_CASE=agents` for the style Agents | `time-<case>.jsonl`       |

- "Before" is the picture of the settings of the looks at their defaults (`BEFORE` in `run.ts`), and for the style Agents
  the shader with one cell per pixel. `looks.gpu.test.ts` checks that the defaults change no pixel.
- The variables of each script stand in its first lines. To try a look:

  ```bash
  VITE_LOOK_SCENES=cyclones VITE_LOOK_LOOKS='{"clear":{"clearGel":1}}' \
    npx vitest run --config research/vitest.config.ts research/look/detail.gpu.test.ts
  ```

- `time` needs a quiet machine: nothing else on the GPU, and no heavy work on the CPU. The other scripts do not.
- `measure.ts` holds the numbers as plain functions, `measure.test.ts` checks them in `npm test`, and `run.ts` starts a
  scene and writes the files.

The logs behind the ADRs are in the archive of the research, `logs/engine/looks-0113/`
([research/flow/README.md](../flow/README.md), "What you need", says how to unpack it). `prototype.txt` there comes from
a prototype of the shader that is not in the repository: it compares the variants of the section "Options" of ADR 0113.
Its lines hold the numbers of `detailOf()` in `measure.ts`, and `bare`, the share of the ground at most 12 above the
background. The names: `gel0` and `glow0` are the looks of before, `gel.2` and `glow.2` have Detail from agents 0.2,
`iso-h` has the mean in the height only and `iso-white` no white, `gate`, `factor`, `relief` and `reliefT` are the other
ways to use the mean, `k2b.mix.4` is clear gel with the mean, `t1.2` is the clear gel of the build (`t1.0` and `t1.5`:
another thickness that hides all), `g` a Gel depth, `b` a Balance strains, and `gl.b.3` in Closed rim is Bloom 0.3.
