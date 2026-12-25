// Milliseconds of a step and of its passes, unthrottled:  node steps.mjs '{"cells":224,"agents":1500000}'
const { open } = await import('./browser.mjs');
const { page, close } = await open({ port: 4257 });
await page.evaluate(
  async (o) => {
    const n = await RimNebula.create(device, 'rgba8unorm', 8, settings(o));
    await n.run(600);
    const all = [],
      only = {};
    for (let k = 0; k < 6; k++) {
      const a = performance.now();
      await n.run(48);
      await device.queue.onSubmittedWorkDone();
      all.push((performance.now() - a) / 48);
    }
    const G = n.groups,
      P = n.pipelines,
      c = n.settings.cells;
    const jobs = {
      lay: (e) => n.compute(e, 'lay', P.lay, G.lay[0], c / 8, c / 8, c / 4),
      wide: (e) => n.compute(e, 'wide', P.wide, G.wide[0], c / 16, c / 16, c / 16),
      clear: (e) => e.clearBuffer(n.marks),
      go: (e) => n.compute(e, 'go', P.go, G.go[n.held][0], n.agentGroups),
      sort: (e) => n.sort(e),
    };
    for (const [k, j] of Object.entries(jobs)) {
      let best = 1e9;
      for (let r = 0; r < 6; r++) {
        const a = performance.now();
        for (let i = 0; i < 24; i++) n.submit(j);
        await device.queue.onSubmittedWorkDone();
        best = Math.min(best, (performance.now() - a) / 24);
      }
      only[k] = best.toFixed(2);
    }
    console.log('step', Math.min(...all).toFixed(2), JSON.stringify(only));
  },
  JSON.parse(process.argv[2] ?? '{}'),
);
await close();
