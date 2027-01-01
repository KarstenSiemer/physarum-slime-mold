import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { presetById } from '../../src/model/presets';
import { decodeLink, encodeLink } from '../../src/model/url';
import { openSmallScene, smallScene, strokesPainted, watchErrors } from './helpers';

/**
 * Fleeing light in its version on the model Extended, as it was before ADR 0147: light, food and a quarter of the cells
 * of today, which SwiftShader in CI runs faster. Its strength of the light is not the default. The engine builds a new
 * simulation after it took the settings: this waits for the end of the build.
 */
async function fleeingLight(page: Page) {
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('light');
  await page.getByRole('combobox', { name: 'Model' }).selectOption('extended');
  await page.waitForFunction(
    () => {
      const e = globalThis.physarum;
      return e?.settings.lightStrength === 0.2 && !e.busy && e.sim.width === 384;
    },
    undefined,
    { timeout: 120_000 },
  );
}

test.beforeEach(async ({ page }) => {
  await openSmallScene(page);
});

test('has no serious accessibility violations', async ({ page }) => {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
});

test('Learn dialog opens, switches tabs and closes', async ({ page }) => {
  await page.getByRole('button', { name: 'Learn' }).click();
  const dialog = page.getByRole('dialog', { name: 'Learn' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('tab', { name: 'The model' }).click();
  await expect(dialog.getByText('Every step has six parts')).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('dialog').analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('a preset reaches the engine and updates the shareable link', async ({ page }) => {
  const errors = watchErrors(page);
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('spots');
  await page.waitForFunction(() => globalThis.physarum?.settings.collisions === true);
  const s = await page.evaluate(() => globalThis.physarum?.settings);
  expect(s?.strains[0]?.attraction[0]).toBe(-1);
  // The settings, and the scene with its food, light and walls (docs/adr/0021).
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#s=[\w-]+&e=[\w-]+$/);
  expect(errors).toEqual([]);
});

// Owner decision 2026-11-11 (ADR 0022): the Jones model offers only Jones' settings. The extended model shows its
// own settings beside the choice, and a switch back to Jones drops them from the settings and from the link.
test('the Jones model offers only Jones’ settings, and a switch back to it drops the extended ones', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('network');
  await page.waitForFunction(() => globalThis.physarum?.settings.model === 'jones');
  const model = page.getByRole('combobox', { name: 'Model' });
  const saturation = page.getByLabel('Trail saturation', { exact: true });
  const light = page.getByRole('radio', { name: 'Light' });
  const rule = page.getByRole('checkbox', { name: /^One agent per cell/ });
  const covered = page.getByRole('checkbox', { name: 'Covered food releases less' });
  const changed = page.getByRole('region', { name: 'Scene', exact: true }).getByText('changed', { exact: true });
  await expect(model).toHaveValue('jones');
  await expect(saturation).toHaveCount(0);
  await expect(page.getByLabel('Scent decay', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Scent reach', { exact: true })).toHaveCount(0);
  // Light is a repellent source in the Jones model (ADR 0044).
  await expect(light).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'Repellent' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add strain' })).toHaveCount(0);
  // Jones always has the rule: only Extended has the switch (ADR 0138).
  await expect(rule).toHaveCount(0);
  await page.locator('summary', { hasText: 'Environment' }).click();
  await expect(covered).toBeVisible();
  // Extended shows its settings beside the choice.
  await model.selectOption('extended');
  await expect(saturation).toBeVisible();
  await expect(page.getByLabel('Scent decay', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Scent reach', { exact: true })).toBeVisible();
  await expect(light).toBeVisible();
  await expect(rule).toBeEnabled();
  await page.getByLabel('Trail saturation value').fill('30');
  await page.getByLabel('Trail saturation value').press('Enter');
  await covered.check();
  await page.waitForFunction(() => {
    const s = globalThis.physarum?.settings;
    return s?.trailSaturation === 30 && s.coveredFood;
  });
  // The page address follows the settings a little later.
  const link = async () => {
    const s = (await decodeLink((await page.evaluate(() => location.hash)).slice(1)))?.settings;
    return [s?.model, s?.trailSaturation, s?.coveredFood];
  };
  await expect.poll(link).toEqual(['extended', 30, true]);
  await covered.uncheck();
  // Back to Jones: K goes from the settings and the link, and the scene is the scene again.
  await model.selectOption('jones');
  await page.waitForFunction(() => {
    const s = globalThis.physarum?.settings;
    return s?.model === 'jones' && s.trailSaturation === 0;
  });
  await expect(saturation).toHaveCount(0);
  await expect(changed).toBeHidden();
  await expect.poll(link).toEqual(['jones', 0, false]);
  expect(errors).toEqual([]);
});

// ADR 0138: the third choice. Slime mold has sliders and no switch for a rule, and the scene comes back on its own model.
test('Slime mold sets the values of the model, hides what it fixes, and Jones brings the scene back', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('network');
  await page.waitForFunction(() => globalThis.physarum?.settings.model === 'jones');
  const model = page.getByRole('combobox', { name: 'Model' });
  const scene = page.getByRole('region', { name: 'Scene', exact: true });
  await expect(model.getByRole('option')).toHaveText([/^Slime mold /, /^Extended /, /^Jones /]);
  for (const name of ['Growth', 'Environment']) await page.locator('summary', { hasText: name }).click();
  // The version on Slime mold has 768 × 768 cells: a step of it takes seconds with the software graphics of CI.
  await page.evaluate(() => {
    if (globalThis.physarum) globalThis.physarum.paused = true;
  });
  await model.selectOption('joined');
  await expect(page.getByRole('status')).toContainText('runs on Slime mold now, with settings that the app made');
  await page.waitForFunction(() => {
    const s = globalThis.physarum?.settings;
    return s?.trailGrowth === 0.01 && s.flow && !s.collisions && s.stepOrder === 'move-first';
  });
  await expect(model).toHaveValue('joined');
  // A version of the scene is no change: the card and the label on the canvas name its model.
  await expect(scene.getByText('changed', { exact: true })).toBeHidden();
  await expect(scene.getByText('This is the scene on the model Slime mold.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Scene: .*Slime mold$/ })).toBeVisible();
  expect(await page.evaluate(() => globalThis.physarum?.settings.lattice)).toEqual([768, 768]);
  await page.locator('summary', { hasText: 'Flow' }).click();
  for (const name of ['Growth on the trail', 'Light stops growth', 'Capacity', 'Flow strength', 'Supply reach'])
    await expect(page.getByLabel(name, { exact: true })).toBeVisible();
  // At 0 each of the two turns the rules of the model off, so its slider starts above it (ADR 0143).
  for (const [name, least] of [
    ['Growth on the trail', '0.001'],
    ['Supply reach', '50'],
  ] as const)
    await expect(page.getByLabel(name, { exact: true })).toHaveAttribute('min', least);
  for (const name of ['Trail saturation', 'Diffusion passes', 'Random shrinkage', 'Base conductance', 'Mean window'])
    await expect(page.getByLabel(name, { exact: true })).toHaveCount(0);
  for (const name of [/^One agent per cell/, /^Growth and shrinkage/, /^Flow/, /^Covered food/])
    await expect(page.getByRole('checkbox', { name })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Step order' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add strain' }).click();
  await expect(page.getByText('Two strains break into fine threads where they meet.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Presets for the new strain' }).getByRole('button')).toHaveCount(1);
  // The way back is the scene of the paper again.
  await model.selectOption('jones');
  await page.waitForFunction(() => globalThis.physarum?.settings.model === 'jones');
  await expect(scene.getByText('changed', { exact: true })).toBeHidden();
  expect(errors).toEqual([]);
});

// A link of the day before the three choices can hold Growth on the trail beside other rules than those of the model.
test('a link with other rules than Slime mold keeps them, and the panel names them', async ({ page }) => {
  const dish = presetById('living-dish');
  if (!dish?.env) throw new Error('no scene');
  const drawing = { scene: dish.id, revision: 0, origins: [0], shapes: dish.env.map(() => true), strokes: [] };
  const old = {
    ...dish.settings(),
    lattice: [160, 160] as [number, number],
    diffusion: 2,
    flowFull: 0.5,
    flowEdges: 4 as const,
  };
  await page.goto(`/#${(await encodeLink(old, drawing)).hash}`);
  await page.waitForFunction(() => globalThis.physarum?.sim.width === 160);
  const rules = () =>
    page.evaluate(() => {
      const s = globalThis.physarum?.settings;
      return [s?.diffusion, s?.flowFull, s?.flowEdges, s?.trailGrowth];
    });
  expect(await rules()).toEqual([2, 0.5, 4, 0.01]);
  // The neighbours of the flow are not named: Slime mold has 8 of its own and reads no setting (ADR 0143).
  await expect(page.getByText('here: Diffusion passes and Trail of a full tube.')).toBeVisible();
  const fix = page.getByRole('button', { name: 'Use the rules of Slime mold' });
  await fix.click();
  await expect.poll(rules).toEqual([1, 1, 8, 0.01]);
  await expect(fix).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Model' })).toBeFocused();
});

// The growth can rest behind One agent per cell in an old link. The switch must not change the model under the pointer.
test('a link with growth behind One agent per cell stays on Extended when the switch goes off', async ({ page }) => {
  const dish = presetById('living-dish');
  if (!dish?.env) throw new Error('no scene');
  const drawing = { scene: dish.id, revision: 0, origins: [0], shapes: dish.env.map(() => true), strokes: [] };
  const old = { ...dish.settings(), lattice: [160, 160] as [number, number], collisions: true, density: 0.15 };
  await page.goto(`/#${(await encodeLink(old, drawing)).hash}`);
  await page.waitForFunction(() => globalThis.physarum?.sim.width === 160);
  const rule = page.getByRole('checkbox', { name: /^One agent per cell/ });
  await rule.focus();
  await rule.uncheck();
  await page.waitForFunction(() => {
    const s = globalThis.physarum?.settings;
    return s && !s.collisions && s.trailGrowth === 0;
  });
  await expect(page.getByRole('combobox', { name: 'Model' })).toHaveValue('extended');
  await expect(rule).toBeFocused();
  await expect(page.getByRole('status')).toContainText('only Slime mold has it');
});

// The way back loads the scene: Back in the browser has the settings that the user changed.
test('Back brings back the settings that the choice Slime mold replaced', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('network');
  await page.waitForFunction(() => globalThis.physarum?.settings.model === 'jones');
  const angle = () => page.evaluate(() => globalThis.physarum?.settings.strains[0]?.sensorAngle);
  const field = page.getByRole('article', { name: 'Strain A' }).getByLabel('Sensor angle value');
  await field.fill('61');
  await field.press('Enter');
  await expect.poll(angle).toBe(61);
  const model = page.getByRole('combobox', { name: 'Model' });
  // The version on Slime mold has 768 × 768 cells: a step of it takes seconds with the software graphics of CI.
  await page.evaluate(() => {
    if (globalThis.physarum) globalThis.physarum.paused = true;
  });
  await model.selectOption('joined');
  await expect.poll(angle).toBe(37);
  await expect(page.getByRole('status')).toContainText('Back in the browser brings back the settings of before.');
  await page.goBack();
  await expect.poll(angle).toBe(61);
  await expect(model).toHaveValue('jones');
});

// ADR 0036: Scent reach is Scent decay in cells, and no setting of its own.
test('Scent reach sets Scent decay, and follows it', async ({ page }) => {
  const reach = page.getByLabel('Scent reach value');
  const decay = page.getByLabel('Scent decay value');
  // 24.2 cells is a decay of 0.003007, which the field keeps to three digits (0.003 itself gives 24.24 cells).
  await reach.fill('24.2');
  await reach.press('Enter');
  await expect.poll(() => page.evaluate(() => globalThis.physarum?.settings.scentDecay)).toBe(0.00301);
  await expect(decay).toHaveValue('0.00301');
  await expect(reach).toHaveValue('24.2');
  await decay.fill('0.1');
  await decay.press('Enter');
  await expect(reach).toHaveValue('4.04');
  // Without diffusion the scent stays on the food: no reach to set.
  await page.locator('summary', { hasText: 'Environment' }).click();
  await page.getByLabel('Diffusion passes value').fill('0');
  await page.getByLabel('Diffusion passes value').press('Enter');
  await expect(page.getByLabel('Scent reach', { exact: true })).toHaveCount(0);
});

test('a switch to Jones keeps strain A and says what went', async ({ page }) => {
  const errors = watchErrors(page);
  // The small scene: two strains without the rule, on the extended model.
  await expect(page.getByRole('combobox', { name: 'Model' })).toHaveValue('extended');
  await page.getByRole('combobox', { name: 'Model' }).selectOption('jones');
  await expect(page.getByRole('status')).toContainText('This model has one strain.');
  await page.waitForFunction(() => {
    const s = globalThis.physarum?.settings;
    return s?.model === 'jones' && s.strains.length === 1 && s.collisions;
  });
  expect(errors).toEqual([]);
});

// ADR 0109: the settings of agents that share cells. The card shows them only where they act.
test('a strain offers the settings of shared cells only while agents share cells', async ({ page }) => {
  const errors = watchErrors(page);
  // The small scene: two strains without the rule, on the extended model.
  const card = page.getByRole('article', { name: 'Strain A' });
  const slider = (name: string) => card.getByLabel(name, { exact: true });
  await card.getByRole('button', { name: 'More settings' }).click();
  for (const name of ['Crowd limit', 'Extra sensor distance', 'Extra step', 'Uneven steps'])
    await expect(slider(name)).toBeVisible();
  // Thick trail and Look ahead act only on the two extras.
  await expect(slider('Thick trail')).toHaveCount(0);
  await expect(slider('Look ahead')).toHaveCount(0);
  await card.getByLabel('Extra step value').fill('3');
  await card.getByLabel('Extra step value').press('Enter');
  await expect(slider('Thick trail')).toBeVisible();
  await expect(slider('Look ahead')).toBeVisible();
  // The rule reaches the engine and the link; the other strain keeps its settings.
  await expect
    .poll(() => page.evaluate(() => globalThis.physarum?.settings.strains.map((st) => st.stepAdd)))
    .toEqual([3, 0]);
  await expect
    .poll(async () => {
      const s = (await decodeLink((await page.evaluate(() => location.hash)).slice(1)))?.settings;
      return s?.strains.map((st) => st.stepAdd);
    })
    .toEqual([3, 0]);
  // With One agent per cell they do nothing, so the card hides them.
  await page.getByRole('checkbox', { name: /^One agent per cell/ }).check();
  for (const name of [
    'Crowd limit',
    'Extra sensor distance',
    'Extra step',
    'Thick trail',
    'Look ahead',
    'Uneven steps',
  ])
    await expect(slider(name)).toHaveCount(0);
  await expect(slider('Deposit')).toBeVisible();
  expect(errors).toEqual([]);
});

// ADR 0044: the Jones model reads drawn light as a repellent source of its trail map, as Jones' papers have it, and
// names it so. The tool stays selected through a change of the preset and of the model, and the strength stays.
test('the Jones model names light a repellent, and drawn light acts as a repellent source', async ({ page }) => {
  const errors = watchErrors(page);
  const preset = page.getByRole('combobox', { name: 'Preset' });
  const light = page.getByRole('radio', { name: 'Light' });
  const repellent = page.getByRole('radio', { name: 'Repellent' });
  await light.click();
  await expect(repellent).toHaveCount(0);
  await preset.selectOption('network');
  await expect(light).toHaveCount(0);
  await expect(repellent).toHaveAttribute('aria-checked', 'true');
  await expect(repellent).toHaveAttribute('aria-description', /salt or a current source/);
  await fleeingLight(page);
  await expect(light).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('combobox', { name: 'Model' }).selectOption('jones');
  await expect(page.getByRole('status')).toContainText('The light acts as a repellent source in Jones’ trail map.');
  await expect(page.getByRole('status')).not.toContainText('Light strength');
  await expect(light).toHaveCount(0);
  await expect(repellent).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => globalThis.physarum?.settings.lightStrength)).toBe(0.2);
  await page.locator('summary', { hasText: 'Environment' }).click();
  await expect(page.getByLabel('Repellent strength', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Light strength', { exact: true })).toHaveCount(0);
  // The legend of the scent names the repellent too.
  await page.getByRole('button', { name: 'Scent', exact: true }).click();
  const legend = page.getByRole('figure', { name: 'Scent per cell' });
  await expect(legend.getByText(/^Repellent \(pink glow\)$/)).toBeVisible();
  await page.getByRole('button', { name: 'Clear food, repellent, walls and electrodes' }).click();
  await expect(legend).toContainText('no food, no repellent and no electrode');
  await page.getByRole('combobox', { name: 'Model' }).selectOption('extended');
  await expect(page.getByLabel('Light strength', { exact: true })).toBeVisible();
  // The extended model has slime, and Clear removes it too (ADR 0055).
  await expect(page.getByRole('button', { name: 'Clear food, light, walls, electrodes and slime' })).toBeVisible();
  expect(errors).toEqual([]);
});

// A key can select another tool while the inoculate or cut tool is held: the held tool then stops (decision 31).
test('a held agent tool acts only while it is selected', async ({ page }) => {
  await page.evaluate(() => {
    const e = globalThis.physarum;
    if (!e) throw new Error('no engine');
    const agentTool = e.agentTool.bind(e);
    const g = globalThis as unknown as { held: number };
    g.held = 0;
    e.agentTool = (t) => {
      g.held++;
      agentTool(t);
    };
  });
  const held = () => page.evaluate(() => (globalThis as unknown as { held: number }).held);
  await page.getByRole('radio', { name: 'Inoculate' }).click();
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await expect.poll(held, { timeout: 60_000 }).toBeGreaterThan(2);
  await page.keyboard.press('3');
  await expect(page.getByRole('radio', { name: 'Food' })).toHaveAttribute('aria-checked', 'true');
  const stopped = await held();
  // Longer than a few frames, also on SwiftShader.
  await page.waitForTimeout(1000);
  expect(await held()).toBe(stopped);
  await page.keyboard.press('7');
  await expect.poll(held, { timeout: 60_000 }).toBeGreaterThan(stopped);
  await page.mouse.up();
});

test('the food tool paints food into the environment', async ({ page }) => {
  await page.getByRole('radio', { name: 'Food' }).click();
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5, { steps: 5 });
  await page.mouse.up();
  await strokesPainted(page);
  const foodCells = await page.evaluate(async () => {
    const env = await globalThis.physarum?.sim.readEnv();
    if (!env) throw new Error('no engine');
    let n = 0;
    for (let i = 1; i < env.length; i += 4) if ((env[i] ?? 0) > 0) n++;
    return n;
  });
  expect(foodCells).toBeGreaterThan(50);
});

// ADR 0047: the Electrode tool paints the pole that the toolbar selects into a byte of its own, in both models, and the
// page address holds the strokes and the strength.
test('the Electrode tool paints a cathode and an anode, and the link holds them', async ({ page }) => {
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.keyboard.press('8');
  await expect(page.getByRole('radio', { name: 'Electrode' })).toHaveAttribute('aria-checked', 'true');
  const cathode = page.getByRole('radio', { name: 'Cathode −' });
  const anode = page.getByRole('radio', { name: 'Anode +' });
  await expect(cathode).toHaveAttribute('aria-checked', 'true');
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  const drag = async (y: number) => {
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * y, { steps: 5 });
    await page.mouse.up();
  };
  await drag(0.4);
  await anode.click();
  await expect(anode).toHaveAttribute('aria-checked', 'true');
  await drag(0.6);
  await strokesPainted(page);
  const cells = await page.evaluate(async () => {
    const env = await globalThis.physarum?.sim.readEnv();
    if (!env) throw new Error('no engine');
    const n = { cathode: 0, anode: 0, other: 0, food: 0 };
    for (let i = 0; i < env.length; i += 4) {
      const pole = env[i + 3] ?? 0;
      if (pole === 255) n.cathode++;
      else if (pole === 128) n.anode++;
      else if (pole !== 0) n.other++;
      if ((env[i + 1] ?? 0) > 0) n.food++;
    }
    return n;
  });
  expect(cells.cathode).toBeGreaterThan(50);
  expect(cells.anode).toBeGreaterThan(50);
  expect([cells.other, cells.food]).toEqual([0, 0]);
  expect(await page.evaluate(() => globalThis.physarum?.sim.hasElectrodes)).toBe(true);
  // The address follows the drawing 400 ms after its last change (App.svelte), so a read can come before the anode.
  // A drag records a dab and its segments: a wait for more than one stroke ended with the cathode alone, in both runs
  // of this test in the image of CI on 2026-11-16.
  const kinds = async () => {
    const link = await decodeLink(await page.evaluate(() => location.hash.slice(1)));
    return [...new Set(link?.drawing?.strokes.map((e) => e.kind))].sort();
  };
  await expect.poll(kinds).toEqual(['anode', 'cathode']);
  // The strength is a setting of both models, and the link holds it once it is not 1.
  await page.locator('summary', { hasText: 'Environment' }).click();
  await expect(page.getByLabel('Electrode strength', { exact: true })).toBeVisible();
  const strength = page.getByLabel('Electrode strength value');
  await strength.fill('0.5');
  await strength.press('Enter');
  await expect
    .poll(async () => (await decodeLink(await page.evaluate(() => location.hash.slice(1))))?.settings.electrodeStrength)
    .toBe(0.5);
  // The link opens with the poles: the scent of the cathode and the repellent of the anode build up.
  await page.goto('about:blank');
  await page.goBack();
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, { timeout: 120_000 });
  const scent = await page.evaluate(async () => {
    const sim = globalThis.physarum?.sim;
    if (!sim) throw new Error('no engine');
    const [s, env] = [await sim.readScent(), await sim.readEnv()];
    let [attract, repel, poles] = [0, 0, 0];
    for (let c = 0; c < s.length / 2; c++) {
      attract = Math.max(attract, s[c * 2] ?? 0);
      repel = Math.max(repel, s[c * 2 + 1] ?? 0);
      if ((env[c * 4 + 3] ?? 0) > 0) poles++;
    }
    return { attract, repel, poles };
  });
  expect(scent.poles).toBe(cells.cathode + cells.anode);
  expect(scent.attract).toBeGreaterThan(10);
  expect(scent.repel).toBeGreaterThan(10);
  // Clear takes the poles away.
  await page.locator('summary', { hasText: 'Environment' }).click();
  await page.getByRole('button', { name: 'Clear food, light, walls, electrodes and slime' }).click();
  expect(await page.evaluate(() => globalThis.physarum?.sim.hasElectrodes)).toBe(false);
});

// ADR 0055, decision 7: the Slime tool coats ground with slime. It is in the toolbar while the model has slime, in the
// extended model with a Slime life time above 0. The page address holds its strokes. Decision 8, and ADR 0057: the
// picture shows the slime as a wet film, and the switch Show slime hides it.
test('the Slime tool paints slime, the picture shows it, the link holds it, and the tool goes with the slime of the model', async ({
  page,
}) => {
  const errors = watchErrors(page);
  // Paused, no step writes a stamp: a cell with the stamp of the next step is one that the tool painted.
  await page.getByRole('button', { name: 'Pause' }).click();
  // At the start the agents lie in nearly every cell, and the picture draws them all, so their plasm hides the film
  // (ADR 0145). After 80 steps the net is open. A slow runner pauses at step 9, so the test makes the steps itself.
  await page.evaluate(async () => {
    const sim = globalThis.physarum?.sim;
    if (!sim) throw new Error('no engine');
    while (sim.step < 120) {
      sim.run(Math.min(10, 120 - sim.step));
      await sim.finish();
    }
  });
  await page.keyboard.press('9');
  const slime = page.getByRole('radio', { name: 'Slime' });
  await expect(slime).toHaveAttribute('aria-checked', 'true');
  await expect(slime).toHaveAttribute('aria-description', /Slime life time/);
  const painted = () =>
    page.evaluate(async () => {
      const sim = globalThis.physarum?.sim;
      if (!sim) throw new Error('no engine');
      const [field, stamp] = [await sim.readSlime(), sim.step + 1];
      return field.reduce((n, v) => n + (v === stamp ? 1 : 0), 0);
    });
  expect(await painted()).toBe(0);
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  const drag = async () => {
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5, { steps: 5 });
    await page.mouse.up();
  };
  await drag();
  // Strokes are painted in the next frame, and on SwiftShader a frame can take a second.
  await expect.poll(painted, { timeout: 30_000 }).toBeGreaterThan(50);
  // Slime is no food, light or wall: the environment stays empty.
  expect(await page.evaluate(() => globalThis.physarum?.sim.hasEnvironment)).toBe(false);
  const kinds = async () => {
    const link = await decodeLink(await page.evaluate(() => location.hash.slice(1)));
    return [...new Set(link?.drawing?.strokes.map((e) => e.kind))].sort();
  };
  await expect.poll(kinds).toEqual(['slime']);
  // The picture draws the slime as a wet film on the ground (decision 8; ADR 0057). The film is translucent, so the
  // measure is the area that it changes: the pixels of the picture that the app draws with a channel 3 or more of 255
  // away from the same picture without the film. Both pictures have the same levels and the same dither. The levels
  // are measured now: the plasm hides the film (ADR 0060), and the levels say how much plasm the picture shows. The
  // levels of the frames follow a new picture over about 60 frames. That is a minute on SwiftShader.
  const film = () =>
    page.evaluate(async () => {
      const e = globalThis.physarum;
      if (!e) throw new Error('no engine');
      const levels = await e.settle();
      const { width, height } = e.canvas;
      const shot = (settings: typeof e.settings) => e.backend.capture(e.sim, settings, e.view, width, height, levels);
      const [shown, bare] = [await shot(e.settings), await shot({ ...e.settings, showSlime: false })];
      let pixels = 0;
      for (let i = 0; i < shown.data.length; i += 4)
        if ([0, 1, 2].some((c) => Math.abs((shown.data[i + c] ?? 0) - (bare.data[i + c] ?? 0)) >= 3)) pixels++;
      return pixels;
    });
  expect(await film()).toBeGreaterThan(1000);
  // The section Slime of the panel has the life time and the switch of the film.
  await page.locator('summary', { hasText: /^Slime$/ }).click();
  await expect(page.getByLabel('Slime life time', { exact: true })).toHaveValue('144');
  // The switch Show slime hides the film, and the field keeps its stamps.
  const show = page.getByRole('checkbox', { name: 'Show slime', exact: true });
  await expect(show).toBeChecked();
  await show.uncheck();
  await expect.poll(film, { timeout: 30_000 }).toBe(0);
  expect(await painted()).toBeGreaterThan(50);
  await show.check();
  await expect.poll(film, { timeout: 30_000 }).toBeGreaterThan(1000);
  // The eraser on the same path clears the painted slime.
  await page.keyboard.press('6');
  await drag();
  await expect.poll(painted, { timeout: 30_000 }).toBe(0);
  // The Jones model has no slime and no Slime tool: the first tool is selected, and the key selects nothing.
  await page.keyboard.press('9');
  await expect(slime).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('combobox', { name: 'Model' }).selectOption('jones');
  await expect(slime).toHaveCount(0);
  // Its panel has no section Slime: no row for the life time of the slime, and no switch for the film.
  await expect(page.locator('summary', { hasText: /^Slime$/ })).toHaveCount(0);
  await expect(page.getByLabel('Slime life time', { exact: true })).toHaveCount(0);
  await expect(show).toHaveCount(0);
  const move = page.getByRole('radio', { name: 'Move' });
  await expect(move).toHaveAttribute('aria-checked', 'true');
  await page.locator('canvas').click();
  await page.keyboard.press('9');
  await expect(move).toHaveAttribute('aria-checked', 'true');
  // Back in the extended model the tool is there again, and the selection stays.
  await page.getByRole('combobox', { name: 'Model' }).selectOption('extended');
  await expect(slime).toHaveAttribute('aria-checked', 'false');
  await expect(move).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});

// Every new grid paints all recorded strokes again (ADR 0019): a slow drag must not record one per pointer event.
test('a slow drag records a segment only once the pointer moved half a brush radius', async ({ page }) => {
  // Paused, a frame only draws: on SwiftShader in CI a pointer move can wait for a frame.
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('radio', { name: 'Food' }).click();
  await page.evaluate(() => {
    const e = globalThis.physarum;
    if (!e) throw new Error('no engine');
    const paint = e.paint.bind(e);
    const g = globalThis as unknown as { strokes: Parameters<typeof paint>[0][] };
    g.strokes = [];
    e.paint = (s) => {
      g.strokes.push(s);
      paint(s);
    };
  });
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  const [x, y] = [box.x + box.width * 0.3, box.y + box.height * 0.5];
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 24; i++) await page.mouse.move(x + i, y);
  await page.mouse.up();
  const strokes = await page.evaluate(
    () => (globalThis as unknown as { strokes: { from: number[]; to: number[]; radius: number }[] }).strokes,
  );
  // The first stroke is a dab where the drag starts; each later one is at least half a radius long.
  const [first, ...rest] = strokes;
  expect(first?.from).toEqual(first?.to);
  expect(rest.length).toBeGreaterThan(0);
  for (const s of rest)
    expect(Math.hypot((s.to[0] ?? 0) - (s.from[0] ?? 0), (s.to[1] ?? 0) - (s.from[1] ?? 0))).toBeGreaterThanOrEqual(
      s.radius / 2,
    );
  // 24 moves of one pixel, half a radius about 9 pixels: a dab and two strokes, not 25.
  expect(strokes.length).toBeLessThan(8);
});

/** Records every stroke the page paints, in the cells of the grid on screen, before the engine snaps it. */
async function spyStrokes(page: Page) {
  await page.evaluate(() => {
    const e = globalThis.physarum;
    if (!e) throw new Error('no engine');
    const paint = e.paint.bind(e);
    const g = globalThis as unknown as { strokes: Parameters<typeof paint>[0][] };
    g.strokes = [];
    e.paint = (s) => {
      g.strokes.push(s);
      paint(s);
    };
  });
  return () =>
    page.evaluate(
      () => (globalThis as unknown as { strokes: { kind: string; from: number[]; to: number[] }[] }).strokes,
    );
}

/** The grid position under a point of the page, as the canvas maps it (App.svelte pos() and Engine.toGrid()). */
const gridAt = (page: Page, [x, y]: [number, number]) =>
  page.evaluate(
    ([x, y]) => {
      const e = globalThis.physarum;
      const c = document.querySelector('canvas');
      if (!e || !c) throw new Error('no engine');
      const r = c.getBoundingClientRect();
      const k = c.width / r.width;
      return e.toGrid((x - r.left) * k, (y - r.top) * k);
    },
    [x, y] as const,
  );

const near = (a: number[] | undefined, b: number[]) => {
  expect(a?.[0]).toBeCloseTo(b[0] ?? NaN, 6);
  expect(a?.[1]).toBeCloseTo(b[1] ?? NaN, 6);
};

// ADR 0035: with Shift, a click sets the start and the next click paints the line from it as one stroke.
for (const tool of ['Food', 'Light', 'Wall', 'Erase', 'Electrode'] as const)
  test(`Shift and two clicks paint a straight line with ${tool} as one stroke`, async ({ page }) => {
    // Paused, a frame only draws: on SwiftShader in CI a pointer move can wait for a frame.
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('radio', { name: tool }).click();
    const strokes = await spyStrokes(page);
    const box = await page.locator('canvas').boundingBox();
    if (!box) throw new Error('no canvas');
    const a: [number, number] = [box.x + box.width * 0.3, box.y + box.height * 0.4];
    const b: [number, number] = [box.x + box.width * 0.6, box.y + box.height * 0.55];
    const before = await page.evaluate(() => globalThis.physarum?.envList().length ?? -1);
    await page.keyboard.down('Shift');
    await page.mouse.click(...a);
    expect(await strokes()).toEqual([]);
    // Until the pointer moves, the preview is a dot at the start: a line of length 0, which Playwright calls hidden.
    const preview = page.locator('.line-preview .band');
    await expect(preview).toHaveCount(1);
    // The preview runs from the start to the pointer, and its drag paints nothing.
    await page.mouse.move(...b, { steps: 4 });
    const canvasBox = await page.locator('.line-preview').boundingBox();
    if (!canvasBox) throw new Error('no preview');
    expect(Number(await preview.getAttribute('x2')) + canvasBox.x).toBeCloseTo(b[0], 0);
    expect(Number(await preview.getAttribute('y2')) + canvasBox.y).toBeCloseTo(b[1], 0);
    expect(await strokes()).toEqual([]);
    await page.mouse.click(...b);
    await page.keyboard.up('Shift');
    await expect(page.locator('.line-preview')).toHaveCount(0);
    const list = await strokes();
    expect(list).toHaveLength(1);
    // The Electrode tool paints its pole: the cathode, until the toolbar selects the anode (ADR 0047).
    expect(list[0]?.kind).toBe(tool === 'Electrode' ? 'cathode' : tool.toLowerCase());
    near(list[0]?.from, await gridAt(page, a));
    near(list[0]?.to, await gridAt(page, b));
    // The sweep deletes an erase that clears nothing (Engine.paint()): only the others stay in the edit list.
    if (tool !== 'Erase') expect(await page.evaluate(() => globalThis.physarum?.envList().length)).toBe(before + 1);
  });

test('a straight erase along a straight wall removes the wall', async ({ page }) => {
  await page.getByRole('button', { name: 'Pause' }).click();
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  const a: [number, number] = [box.x + box.width * 0.3, box.y + box.height * 0.5];
  const b: [number, number] = [box.x + box.width * 0.6, box.y + box.height * 0.5];
  const walls = () =>
    page.evaluate(async () => {
      const env = await globalThis.physarum?.sim.readEnv();
      if (!env) throw new Error('no engine');
      let n = 0;
      for (let i = 0; i < env.length; i += 4) if ((env[i] ?? 0) > 0) n++;
      return n;
    });
  for (const tool of ['Wall', 'Erase']) {
    await page.getByRole('radio', { name: tool }).click();
    await page.keyboard.down('Shift');
    await page.mouse.click(...a);
    await page.mouse.click(...b);
    await page.keyboard.up('Shift');
    // A frame paints what the clicks recorded.
    if (tool === 'Wall') await expect.poll(walls, { timeout: 60_000 }).toBeGreaterThan(50);
  }
  await expect.poll(walls, { timeout: 60_000 }).toBe(0);
});

test('clicks in a row with Shift draw a line with corners, and Escape or letting go of Shift ends it', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('radio', { name: 'Wall' }).click();
  const strokes = await spyStrokes(page);
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  const at = (u: number, v: number): [number, number] => [box.x + box.width * u, box.y + box.height * v];
  await page.keyboard.down('Shift');
  for (const p of [at(0.3, 0.3), at(0.6, 0.3), at(0.6, 0.6)]) await page.mouse.click(...p);
  let list = await strokes();
  expect(list).toHaveLength(2);
  // The second line starts exactly where the first one ends, so the edits join.
  expect(list[1]?.from).toEqual(list[0]?.to);
  // Escape: the next press only sets a start, and its drag paints nothing.
  await page.keyboard.press('Escape');
  await expect(page.locator('.line-preview')).toHaveCount(0);
  await page.mouse.move(...at(0.4, 0.7));
  await page.mouse.down();
  await page.mouse.move(...at(0.5, 0.8), { steps: 5 });
  await page.mouse.up();
  expect(await strokes()).toHaveLength(2);
  await expect(page.locator('.line-preview')).toHaveCount(1);
  // Letting go of Shift ends the start too, and a click without Shift paints a dab at once.
  await page.keyboard.up('Shift');
  await expect(page.locator('.line-preview')).toHaveCount(0);
  await page.mouse.click(...at(0.7, 0.7));
  list = await strokes();
  expect(list).toHaveLength(3);
  expect(list[2]?.from).toEqual(list[2]?.to);
  // Another tool ends a start as well.
  await page.keyboard.down('Shift');
  await page.mouse.click(...at(0.2, 0.2));
  await expect(page.locator('.line-preview')).toHaveCount(1);
  await page.getByRole('radio', { name: 'Food' }).click();
  await expect(page.locator('.line-preview')).toHaveCount(0);
  await page.keyboard.up('Shift');
});

test('the agent tools ignore Shift: a held Cut acts at once and paints nothing', async ({ page }) => {
  await page.evaluate(() => {
    const e = globalThis.physarum;
    if (!e) throw new Error('no engine');
    const agentTool = e.agentTool.bind(e);
    const g = globalThis as unknown as { held: number };
    g.held = 0;
    e.agentTool = (t) => {
      g.held++;
      agentTool(t);
    };
  });
  const strokes = await spyStrokes(page);
  await page.getByRole('radio', { name: 'Cut' }).click();
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  await page.keyboard.down('Shift');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as { held: number }).held), { timeout: 60_000 })
    .toBeGreaterThan(2);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  expect(await strokes()).toEqual([]);
  await expect(page.locator('.line-preview')).toHaveCount(0);
});

// Paused, a frame draws only what is new (ADR 0028): the stats then give no rate of frames or steps, which would read
// 0 or the rate of the loop. The stats tick every 500 ms.
test('the stats say paused in place of the rates while the simulation is paused', async ({ page }) => {
  const stats = page.locator('.stats');
  await expect(stats).toContainText('fps', { timeout: 60_000 });
  await expect(stats).toContainText('steps/s');
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(stats).toContainText('paused');
  await expect(stats).not.toContainText('fps');
  await expect(stats).toContainText(/step \d+/);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(stats).toContainText('fps');
  await expect(stats).not.toContainText('paused');
});

test('keyboard shortcuts pause, step and switch tools', async ({ page }) => {
  await page.locator('canvas').click();
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => globalThis.physarum?.paused)).toBe(true);
  const before = await page.evaluate(() => globalThis.physarum?.sim.step ?? 0);
  await page.keyboard.press('.');
  await expect.poll(() => page.evaluate(() => globalThis.physarum?.sim.step ?? 0)).toBe(before + 1);
  await page.keyboard.press('5');
  await expect(page.getByRole('radio', { name: 'Wall' })).toHaveAttribute('aria-checked', 'true');
});

// The scent view (ADR 0009, amendments of 2026-11-11): a switch of the look, with a key and a legend. It goes into the
// link as the style does, changes no scene and does not restart the simulation. The legend names what the scene holds.
test('the Scent switch and the S key show the scent with its legend, and go into the link', async ({ page }) => {
  const errors = watchErrors(page);
  const button = page.getByRole('button', { name: 'Scent', exact: true });
  const legend = page.getByRole('figure', { name: 'Scent per cell' });
  // The small scene has no food and no light: the legend says so.
  await button.click();
  await expect(legend).toContainText('no food, no light and no electrode');
  await button.click();
  // The wait for the end of its build comes before the count of the restarts.
  await fleeingLight(page);
  const changed = page.getByRole('region', { name: 'Scene', exact: true }).getByText('changed', { exact: true });
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(legend).toHaveCount(0);
  const restarts = await page.evaluate(() => globalThis.physarum?.restarts);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(legend).toBeVisible();
  // Fleeing light has light and food (ADR 0064).
  await expect(legend.getByText(/^Light \(pink glow\)$/)).toBeVisible();
  await expect(legend.getByText(/^Food \(green glow\)$/)).toBeVisible();
  await expect(legend).toHaveAccessibleDescription(/Pink glow/);
  await page.waitForFunction(() => globalThis.physarum?.settings.showScent === true);
  await expect(changed).toHaveCount(0);
  await expect
    .poll(async () => (await decodeLink(await page.evaluate(() => location.hash.slice(1))))?.settings.showScent)
    .toBe(true);
  const axe = await new AxeBuilder({ page }).include('figure').analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  // The key works right after a click on a toolbar button, and not in a number field.
  await button.focus();
  await page.keyboard.press('s');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(legend).toHaveCount(0);
  await page.waitForFunction(() => globalThis.physarum?.settings.showScent === false);
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.keyboard.press('s');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Agents per cell value').focus();
  await page.keyboard.press('s');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => globalThis.physarum?.restarts)).toBe(restarts);
  expect(errors).toEqual([]);
});

// Shortcuts work whenever the focus is not on a control that uses the key: before, a click on a toolbar button kept
// every key from the app until the canvas was clicked.
test('shortcuts work after a click on a toolbar button', async ({ page }) => {
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.keyboard.press('5');
  await expect(page.getByRole('radio', { name: 'Wall' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: 'Move' }).click();
  await page.keyboard.press('h');
  await expect(page.getByRole('toolbar', { name: 'Simulation controls' })).toBeHidden();
  await page.keyboard.press('h');
  await expect(page.getByRole('toolbar', { name: 'Simulation controls' })).toBeVisible();
  // With the keyboard, Space presses the focused button, not the shortcut.
  await page.keyboard.press('Tab');
  const paused = await page.evaluate(() => globalThis.physarum?.paused);
  await page.getByRole('button', { name: 'Fit' }).focus();
  await page.keyboard.press(' ');
  expect(await page.evaluate(() => globalThis.physarum?.paused)).toBe(paused);
});

// The legend never covers the toolbar or the stats: the toolbar wraps into two rows on a tablet with the panel open
// (review of 2026-11-11). On a phone the legend is small, it hides while the panel covers the picture, and the toolbar
// scrolls to the Scent button.
for (const [width, height] of [
  [375, 812],
  [812, 375],
  [721, 900],
  [768, 1024],
  [1280, 800],
] as const)
  test(`the scent legend stays clear of the toolbar and the stats (${width} × ${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const settings = page.getByRole('button', { name: 'Settings', exact: true });
    if (await settings.isVisible()) await settings.click();
    // A scene with food, without light, on a small grid.
    await page.getByRole('combobox', { name: 'Preset' }).selectOption('two-networks');
    await page.waitForFunction(() => globalThis.physarum?.settings.foodStrength === 0.03);
    const button = page.getByRole('button', { name: 'Scent', exact: true });
    await button.click(); // scrolls the toolbar to it on a phone
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    const legend = page.getByRole('figure', { name: 'Scent per cell' });
    if (width <= 720) {
      await expect(legend).toBeHidden(); // the panel covers the picture
      await page.getByRole('button', { name: 'Hide settings' }).click();
    }
    await expect(legend).toBeVisible();
    // What the line means, read after the bars (the review of 2026-11-11 heard "a strand" before "Food"). The row
    // shows once the auto levels measured a strand of the scene's own simulation (ScentLegend.svelte reads it every
    // 500 ms): on SwiftShader on an M3 Pro 2.5 to 4.5 s after the switch, on GitHub's runners more (ADR 0010).
    await page.waitForFunction(
      () => {
        const e = globalThis.physarum;
        return !!e && !e.busy && e.levels().strand > 0;
      },
      undefined,
      { timeout: 90_000 },
    );
    const line = legend.getByText('Inside the line, food steers an agent more than a strand holds it.');
    await expect(line).toBeVisible({ timeout: 10_000 });
    await expect(legend).toHaveText(/^Scent per cell\s*Food/);
    const box = await legend.boundingBox();
    if (!box) throw new Error('no legend');
    const others = [page.locator('.stats'), ...(await page.locator('.toolbar .group').all())];
    for (const other of others) {
      const o = await other.boundingBox();
      if (!o || !(await other.isVisible())) continue;
      const apart =
        box.y + box.height <= o.y || o.y + o.height <= box.y || box.x + box.width <= o.x || o.x + o.width <= box.x;
      expect(apart, `${JSON.stringify(box)} against ${JSON.stringify(o)}`).toBe(true);
    }
    if (width <= 720 || height <= 500) expect(box.height).toBeLessThan(130); // compact
    // The numbers below the bar keep at least 3 px apart (the review of 2026-11-11 read "0.010.1" and "1k10k+").
    const ticks = await legend.locator('.ticks > span').evaluateAll((spans) =>
      spans
        .filter((s) => s.checkVisibility())
        .map((s) => s.getBoundingClientRect())
        .map((r) => [r.left, r.right] as const)
        .sort((a, b) => a[0] - b[0]),
    );
    expect(ticks.length).toBeGreaterThanOrEqual(4);
    for (let k = 1; k < ticks.length; k++)
      expect((ticks[k]?.[0] ?? 0) - (ticks[k - 1]?.[1] ?? 0), JSON.stringify(ticks)).toBeGreaterThanOrEqual(3);
  });

// A lost device stays the message: the scent view asked for afterwards compiles nothing and reports no error of its
// own (review of 2026-11-11: WebGL2 replaced the loss by "GLSL compile error: ."). A device that something else
// destroys is a loss too (WebGPU reported nothing).
for (const [name, query] of [
  ['WebGPU', ''],
  ['WebGL2', '?backend=webgl2'],
] as const)
  test(`a lost device stays reported when the scent view is asked for (${name})`, async ({ page }) => {
    await page.goto((await smallScene()).replace('/#', `/${query}#`));
    await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, { timeout: 120_000 });
    await page.evaluate(() => {
      const backend = globalThis.physarum?.backend as unknown as {
        gpu?: { device: GPUDevice };
        gl?: WebGL2RenderingContext;
      };
      if (backend.gpu) backend.gpu.device.destroy();
      else backend.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    });
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('The graphics device was lost');
    await page.keyboard.press('s');
    await page.waitForFunction(() => globalThis.physarum?.settings.showScent === true);
    await page.waitForTimeout(1000); // a build of the view would fail within this
    await expect(alert).toContainText('The graphics device was lost');
    await expect(alert).not.toContainText('error');
  });

// The colour of the gel is a choice of the look (ADR 0009, amendment 2026-11-14): shown with the gel style only, it
// reaches the engine and the link, it changes no scene, and it stays when a scene loads.
test('the gel color is a choice of the look in the gel style', async ({ page }) => {
  const errors = watchErrors(page);
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('two-networks');
  // The engine builds a new simulation for this scene: wait for it to end before counting restarts.
  await page.waitForFunction(() => globalThis.physarum?.settings.flow === true && !globalThis.physarum.busy);
  const changed = page.getByRole('region', { name: 'Scene', exact: true }).getByText('changed', { exact: true });
  await page.locator('summary', { hasText: 'Look' }).click();
  const color = page.getByRole('combobox', { name: 'Gel color' });
  // A scene starts in the gel style (ADR 0060, decision 12). Another style has no gel color.
  await expect(color).toHaveValue('mild');
  await page.getByRole('combobox', { name: 'Style' }).selectOption('glow');
  await expect(color).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Style' }).selectOption('gel');
  await expect(color).toHaveValue('mild');
  const restarts = await page.evaluate(() => globalThis.physarum?.restarts);
  await color.selectOption('strong');
  await page.waitForFunction(() => globalThis.physarum?.settings.gelColor === 'strong');
  await expect(changed).toHaveCount(0);
  await expect
    .poll(async () => (await decodeLink(await page.evaluate(() => location.hash.slice(1))))?.settings.gelColor)
    .toBe('strong');
  expect(await page.evaluate(() => globalThis.physarum?.restarts)).toBe(restarts);
  // A new scene brings its own style, and the color of the gel stays.
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('spots');
  await page.waitForFunction(() => globalThis.physarum?.settings.model === 'jones');
  expect(await page.evaluate(() => globalThis.physarum?.settings.gelColor)).toBe('strong');
  expect(errors).toEqual([]);
});

// The legend lies on the glass of the other panels, without a backdrop blur (ADR 0028), and its text keeps WCAG 2.2
// contrast (1.4.3: 4.5:1) over a white canvas, as glass.test.ts asks of the panels: the worst case of the paper style.
test('the scent legend keeps its text readable on the glass over a white canvas', async ({ page }) => {
  await page.locator('summary', { hasText: 'Look' }).click();
  await page.getByRole('combobox', { name: 'Style' }).selectOption('paper');
  await fleeingLight(page);
  await page.getByRole('button', { name: 'Scent', exact: true }).click();
  const legend = page.getByRole('figure', { name: 'Scent per cell' });
  await expect(legend).toBeVisible();
  const { glass, blur, texts } = await legend.evaluate((figure) => {
    const rgba = (v: string) => (v.match(/[\d.]+/g) ?? []).map(Number);
    const style = getComputedStyle(figure);
    const texts = [...figure.querySelectorAll('*')]
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()))
      .filter((el) => el.checkVisibility())
      .map((el) => ({ text: el.textContent.trim(), color: rgba(getComputedStyle(el).color) }));
    return { glass: rgba(style.backgroundColor), blur: style.backdropFilter, texts };
  });
  expect(blur).toBe('none');
  const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const luminance = ([r = 0, g = 0, b = 0]: number[]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const [r = 0, g = 0, b = 0, a = 1] = glass;
  const panel = [r, g, b].map((v) => a * v + (1 - a) * 255); // the glass over white
  expect(texts.length).toBeGreaterThan(5);
  for (const { text, color } of texts) {
    const [cr = 0, cg = 0, cb = 0, ca = 1] = color;
    const shown = [cr, cg, cb].map((v, k) => ca * v + (1 - ca) * (panel[k] ?? 0)); // a text colour with alpha
    const [hi, lo] = [luminance(shown), luminance(panel)].sort((x, y) => y - x);
    expect(((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05), text).toBeGreaterThanOrEqual(4.5);
  }
});

// Inoculate places only dead agents (docs/adr/0023). In the small scene every agent is alive: the tool places nothing
// and says so. The alive count in the stats is at most 500 ms old.
test('the inoculate tool says so when no dead agents of its strain are left', async ({ page }) => {
  await page.getByRole('radio', { name: 'Inoculate' }).click();
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await expect(page.getByRole('status')).toContainText('All agents of strain A are alive.', { timeout: 60_000 });
  await page.mouse.up();
});

// Paused, a hold runs steps only while a dead agent of the strain is known (docs/adr/0023). Here every agent lives:
// the steps would only move the paused scene.
test('a paused hold of the inoculate tool runs no step while every agent of its strain lives', async ({ page }) => {
  await expect(page.locator('.stats')).toContainText('agents', { timeout: 60_000 }); // a count of this run
  await page.locator('canvas').click();
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => globalThis.physarum?.paused)).toBe(true);
  await page.getByRole('radio', { name: 'Inoculate' }).click();
  const step = await page.evaluate(() => globalThis.physarum?.sim.step);
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await expect(page.getByRole('status')).toContainText('All agents of strain A are alive.', { timeout: 60_000 });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => globalThis.physarum?.sim.step)).toBe(step);
  await page.mouse.up();
});

// The start layout Empty restarts a scene where every agent lived. For up to 500 ms the stats still hold the count of
// the run before: the tool must not take it for this one (docs/adr/0023). Paused, the hold waits for the count of the
// new run, which WebGPU must take after the reset: before, it gave the count of the last step before it.
for (const paused of [false, true])
  test(`the inoculate tool places agents right after a restart into the empty start layout (paused ${paused})`, async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await expect(page.locator('.stats')).toContainText('agents', { timeout: 60_000 });
    if (paused) {
      await page.locator('canvas').click();
      await page.keyboard.press('Space');
      await expect.poll(() => page.evaluate(() => globalThis.physarum?.paused)).toBe(true);
    }
    await page.getByRole('radio', { name: 'Inoculate' }).click();
    const box = await page.locator('canvas').boundingBox();
    if (!box) throw new Error('no canvas');
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    const restarts = await page.evaluate(() => globalThis.physarum?.restarts ?? 0);
    await page.getByLabel('Start layout').selectOption('empty');
    await page.waitForFunction((r) => (globalThis.physarum?.restarts ?? 0) > r, restarts);
    await page.mouse.down();
    // The agents themselves: on WebGPU the alive count of the old code still said that every agent lives.
    const alive = () =>
      page.evaluate(async () => (await globalThis.physarum?.sim.readAgents())?.filter((a) => a.bits & 4).length);
    await expect.poll(alive, { timeout: 60_000 }).toBeGreaterThan(50);
    // Longer than the stats interval (500 ms): a count that said every agent lives would have shown the notice.
    await page.waitForTimeout(700);
    await page.mouse.up();
    await expect(page.getByRole('status').filter({ hasText: 'are alive' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

test('the inoculate tool brings dead agents to life in the empty start layout', async ({ page }) => {
  const errors = watchErrors(page);
  // A new hash alone would not load the page again.
  await page.goto('about:blank');
  await page.goto(await smallScene({ layout: 'empty' }));
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, { timeout: 120_000 });
  const alive = () => page.evaluate(async () => (await globalThis.physarum?.sim.alive())?.reduce((a, b) => a + b, 0));
  expect(await alive()).toBe(0);
  await page.getByRole('radio', { name: 'Inoculate' }).click();
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await expect.poll(alive, { timeout: 60_000 }).toBeGreaterThan(50);
  await page.mouse.up();
  await expect(page.getByRole('status').filter({ hasText: 'are alive' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

// The real rail network over a scene (Preset.rails, ui/Rails.svelte): a view option of the scenes that have one, with
// the credit that the licence of OpenStreetMap asks for.
test('the real rail network shows over the Tokyo scene with its credit and goes again', async ({ page }) => {
  const errors = watchErrors(page);
  const show = page.getByRole('checkbox', { name: 'Show the real rail network' });
  await expect(show).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('tokyo');
  await show.check();
  const overlay = page.locator('canvas.rails');
  const drawn = () =>
    overlay.evaluate((c: HTMLCanvasElement) => {
      const data = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data ?? [];
      let n = 0;
      for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 0) > 0) n++;
      return n;
    });
  await expect.poll(drawn, { timeout: 30_000 }).toBeGreaterThan(100);
  await expect(page.locator('p.credit')).toHaveText('Map and rails: © OpenStreetMap contributors (ODbL 1.0)');
  // A view option: the settings of the scene, and so its link, do not hold it.
  expect(await page.evaluate(() => JSON.stringify(globalThis.physarum?.settings))).not.toContain('rails');
  await show.uncheck();
  await expect(overlay).toHaveCount(0);
  // The coast of the scene comes from OpenStreetMap too (ADR 0123).
  await expect(page.locator('p.credit')).toHaveText('Map: © OpenStreetMap contributors (ODbL 1.0)');
  expect(errors).toEqual([]);
});
