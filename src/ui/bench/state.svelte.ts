// The state of the test of this computer (ADR 0124).
import { tick } from 'svelte';
import { version } from '../../../package.json';
import { app, getEngine, leaveFullScreen } from '../state.svelte';
import { cellsText, fullPlan, reportText, runBench, tinyPlan, type Case, type Plan, type Report } from './bench';

const query = typeof location === 'undefined' ? '' : location.search;
const TINY = new URLSearchParams(query).get('bench') === 'tiny';

interface Bench {
  /** While the test runs: the scene, its number, how many there are, the share that is done, and a stop that waits. */
  run: { name: string; at: number; of: number; share: number; stopping: boolean } | undefined;
  result: { report: Report; plan: Plan; text: string } | undefined;
}
export const bench = $state<Bench>({ run: undefined, result: undefined });

const nameOf = (c: Case | undefined) => (c?.settings.lattice ? `${c.name}, ${cellsText(c.settings.lattice)}` : '');

export function stopBench() {
  if (bench.run) bench.run.stopping = true;
}

/** What the text says of the app and the computer: no name, no address. Nothing is sent. */
function about(): string[] {
  const e = getEngine();
  if (!e) return [];
  const { backend, canvas } = e;
  const { deviceMemory } = navigator as { deviceMemory?: number };
  const count = (n: number) => n.toLocaleString('en-US');
  return [
    // The name of the script tells one build of the app from another.
    `App ${version}, ${import.meta.url.split('/').pop()?.split('?')[0] ?? ''}, ${new Date().toISOString().slice(0, 10)}`,
    `Graphics: ${backend.description}`,
    `Browser: ${navigator.userAgent}`,
    `Limits: ${count(backend.maxAgents)} agents, ${count(backend.maxGridSide)} cells on a side, ` +
      `${count(Math.round(backend.maxBufferBytes / 2 ** 20))} MiB in a buffer`,
    `Memory of the computer: ${deviceMemory === undefined ? 'not known' : `${deviceMemory} GB or more`}`,
    `Window: ${canvas.width} × ${canvas.height} pixels, pixel ratio ${devicePixelRatio}`,
  ];
}

/** Runs the test. The page starts the frame loop again when `app.testing` is false (App.svelte). */
export async function startBench() {
  const e = getEngine();
  if (!e || e.busy || app.testing || app.filming || app.error) return;
  const plan = TINY ? tinyPlan() : fullPlan();
  const of = plan.cases.length;
  bench.result = undefined;
  app.testing = true;
  leaveFullScreen();
  bench.run = { name: nameOf(plan.cases[0]), at: 0, of, share: 0, stopping: false };
  e.stop();
  const lines = about();
  try {
    const report = await runBench({
      engine: e,
      plan,
      stopped: () => bench.run?.stopping === true,
      onprogress: (at, share) => {
        const { run } = bench;
        if (run) [run.at, run.name, run.share] = [at, nameOf(plan.cases[at]), share];
      },
    });
    bench.result = { report, plan, text: reportText(report, plan, lines) };
  } finally {
    bench.run = undefined;
    app.testing = false;
  }
  if (bench.result.report.end === 'device') return;
  // The settings were hidden until now, and the picture of a circuit leaves room for them (covered() in App.svelte).
  await tick();
  e.refit();
}
