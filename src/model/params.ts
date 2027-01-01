// Single source of truth for every parameter: UI controls, URL validation and GPU packing read this.
import { growsOnTrail, joinedOn } from '../engine/joined';
import type { EnvTool } from '../engine/types';

export const MAX_STRAINS = 4;

export interface Spec {
  label: string;
  help: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  log?: boolean;
  /** Where the parameter comes from, e.g. "Jones 2010, Table 1". */
  ref?: string;
}

export const strainSpec = {
  share: {
    label: 'Population share',
    help: 'Relative number of agents in this strain.',
    min: 0.05,
    max: 1,
    step: 0.05,
  },
  sensorAngle: {
    label: 'Sensor angle',
    unit: '°',
    help: 'Angle between the front sensor and the left/right sensors (SA). Low values give connected networks, high values isolated islands.',
    min: 0,
    max: 180,
    step: 0.5,
    ref: 'Jones 2010, Table 1 and Fig. 13',
  },
  sensorOffset: {
    label: 'Sensor distance',
    unit: 'cells',
    help: 'How far ahead the sensors are (SO). This sets the scale of the pattern: small values give a fine mesh, large values a coarse one.',
    min: 1,
    max: 64,
    step: 0.5,
    ref: 'Jones 2010, Fig. 10',
  },
  sensorAdd: {
    label: 'Extra sensor distance',
    unit: 'cells',
    help: 'Only where agents share a cell: in Slime mold, and in Extended without One agent per cell. On thick trail the sensors of an agent lie this many cells farther ahead. On bare ground they keep the Sensor distance. In between the extra distance grows slowly at first: at half of Thick trail it is an eighth. So an agent looks near at a thin edge and far in a thick tube. Only the strain’s own trail counts. The sensors never lie farther than 64 cells away. In Slime mold a tube older than 50 minutes allows 15 cells at most, which is an invention of this app. 0 turns it off.',
    min: 0,
    max: 63,
    step: 0.5,
  },
  rotationAngle: {
    label: 'Rotation angle',
    unit: '°',
    help: 'How far an agent turns toward the strongest sensor in one step (RA). RA larger than SA keeps the network changing; RA = SA lets it settle.',
    min: 0,
    max: 180,
    step: 0.5,
    ref: 'Jones 2010, Fig. 4 and 5',
  },
  stepSize: {
    label: 'Step size',
    unit: 'cells',
    help: 'How far an agent moves in one step (SS).',
    min: 0.1,
    max: 8,
    step: 0.05,
    ref: 'Jones 2010, Table 1',
  },
  stepAdd: {
    label: 'Extra step',
    unit: 'cells',
    help: 'Only where agents share a cell: in Slime mold, and in Extended without One agent per cell. On thick trail an agent moves this many cells farther in each step. On bare ground it moves by the Step size, and in between the extra step grows in proportion to the trail. With a small Step size, agents creep at the edge and run in a thick tube. Only the strain’s own trail counts. A step is never longer than 8 cells. 0 turns it off.',
    min: 0,
    max: 7.9,
    step: 0.05,
  },
  thickTrail: {
    label: 'Thick trail',
    help: 'Only where agents share a cell: in Slime mold, and in Extended without One agent per cell. The trail from which Extra sensor distance and Extra step act in full. At half of it the extra step is half, and the extra sensor distance an eighth. Only the strain’s own trail counts. A higher Deposit and a lower Decay leave more trail, so they need a higher value here.',
    min: 1,
    max: 1000,
    step: 1,
  },
  lookAhead: {
    label: 'Look ahead',
    unit: 'cells',
    help: 'Only where agents share a cell: in Slime mold, and in Extended without One agent per cell. How far ahead of itself an agent reads the trail for Extra sensor distance and Extra step. At 0 it reads the cell that it is in. With a few cells an agent slows down before it leaves a thick tube. Walls do not block this look. It changes only the speed and the reach of an agent: walls still stop its moves and block its sensors.',
    min: 0,
    max: 16,
    step: 0.5,
  },
  stepNoise: {
    label: 'Uneven steps',
    help: 'Only where agents share a cell: in Slime mold, and in Extended without One agent per cell. Each step of an agent gets a random length, up to this share shorter or longer. At 0.5 a step is between half and one and a half times as long. So agents that walk side by side spread out along their way. A step is never longer than 8 cells. 0 turns it off.',
    min: 0,
    max: 1,
    step: 0.05,
  },
  deposit: {
    label: 'Deposit',
    help: 'Chemoattractant an agent leaves after a successful move (depT).',
    min: 0,
    max: 50,
    step: 0.5,
    ref: 'Jones 2010, Table 1',
  },
  crowdLimit: {
    label: 'Crowd limit',
    unit: 'agents',
    help: 'Only where agents share a cell: in Slime mold, and in Extended without One agent per cell. Agents of a strain that move into the same cell leave less trail each. With a limit of 16, for example, 4 agents together leave the deposit of 2, and 16 agents or more leave that of 4: agents above the limit add no more trail. Without a limit the trail of a crowd grows with every agent. At 1 a cell with a crowd gets the deposit of one agent. 0 turns it off.',
    min: 0,
    max: 1000,
    step: 1,
  },
  decay: {
    label: 'Decay',
    help: 'Fraction of the trail that disappears every step (decayT). Low decay gives strong, long-lived gradients. In the Jones model the food scent decays with it, because Jones puts food into the trail map.',
    min: 0.0001,
    max: 0.9,
    step: 0.0001,
    log: true,
    ref: 'Jones 2010, Fig. 12',
  },
  randomTurn: {
    label: 'Random turn',
    help: 'Chance per step that an agent picks a random new heading (pCD).',
    min: 0,
    max: 0.5,
    step: 0.005,
    ref: 'Jones 2010, Table 1',
  },
  food: {
    label: 'Food attraction',
    help: 'How strongly the strain follows the scent of food. Negative values make food repel. Jones does not have this setting: there a strain weighs food as it weighs its own trail.',
    min: -2,
    max: 2,
    step: 0.05,
  },
  light: {
    label: 'Light avoidance',
    help: 'How strongly the strain flees light. Physarum avoids light. Jones does not have this setting: there a strain weighs the repellent as it weighs its own trail, with the opposite sign.',
    min: -2,
    max: 2,
    step: 0.05,
  },
} as const satisfies Record<string, Spec>;

export type StrainKey = keyof typeof strainSpec;

export interface Strain extends Record<StrainKey, number> {
  color: string;
  /** Row of the attraction matrix: weight of each strain's trail (−2 … +2). */
  attraction: number[];
}

export const attractionSpec = {
  label: 'Attraction',
  help: 'How strongly a strain follows (positive) or flees (negative) the trail of another strain. +1 on itself is chemoattraction, −1 chemorepulsion.',
  min: -2,
  max: 2,
  step: 0.05,
  ref: 'Fogleman 2020; Jones 2010, Fig. 15',
} as const satisfies Spec;

/**
 * Start layouts. 'food': every agent starts dead, and the engine places about FOOD_START agents of each strain on a
 * food of its own, strain A on the first food, strain B on the second (ADR 0025, ADR 0032): a small colony to grow
 * from, as Jones starts his foraging runs at a food source. 'line': a vertical strip through the middle of the grid, as
 * Tsuda, Jones et al. 2011 (p. 11) start their agents (ADR 0047; init.wgsl LINE).
 */
export const LAYOUTS = ['mixed', 'bands', 'sectors', 'colonies', 'ring', 'center', 'empty', 'food', 'line'] as const;

/** Agents of a strain that the start layout 'food' places on the food of the strain (ADR 0025). */
export const FOOD_START = 50;
export const BOUNDARIES = ['wrap', 'box', 'dish'] as const;
export const STYLES = ['glow', 'gel', 'paper', 'agents'] as const;
/** How the gel style colours thin gel against thick gel (ADR 0009 of 2026-11-14, ADR 0107; GEL_FX in render.ts). */
export const GEL_COLORS = ['mild', 'strong'] as const;
/** Cells on the long side of a grid shaped like the screen. 3,840 is one cell for each pixel of a 4K picture (ADR 0124). */
export const RESOLUTIONS = [256, 512, 768, 1024, 1536, 2048, 3072, 3840, 4096] as const;
/**
 * A grid of fixed size, width × height cells, that does not follow the screen (ADR 0026). Its sides are those of the
 * grids that gridSize() gives (engine/sizing.ts): 16 to 4096.
 */
export type Lattice = [width: number, height: number];
export const LATTICE_SIDE = { min: 16, max: 4096 } as const;
/** The rule set (ADR 0022): only Jones' published rules, or Jones' rules and this app's additions. */
export const MODELS = ['jones', 'extended'] as const;
/**
 * The order of a step (ADR 0027). Move first: every agent moves and deposits, then every agent senses and turns, then
 * the map diffuses (Jones 2010, p. 133). Sense first: every agent senses and turns, then moves and deposits, then the
 * map diffuses (Jones 2011, p. 1350, and his later papers; Fogleman 2020). A scene from a paper uses the order of its
 * paper. The scene Closed rim moves first, the order in which its values were found (ADR 0110), and so do Siege
 * and Living dish, which were made from it (ADR 0112, ADR 0133).
 */
export const STEP_ORDERS = ['move-first', 'sense-first'] as const;
export type StepOrder = (typeof STEP_ORDERS)[number];
/**
 * The neighbours of a cell in the flow in the tubes (ADR 0086): 4, the cells that share a side with it, or 8, also the
 * cells at its corners (ADR 0081). Only with the flow; every scene has 4.
 */
export const FLOW_EDGES = [4, 8] as const;
export type FlowEdges = (typeof FLOW_EDGES)[number];

export type Layout = (typeof LAYOUTS)[number];
export type Boundary = (typeof BOUNDARIES)[number];
export type Style = (typeof STYLES)[number];
export type GelColor = (typeof GEL_COLORS)[number];
export type Model = (typeof MODELS)[number];

export const globalSpec = {
  density: {
    label: 'Agents per cell',
    help: 'Agents per cell of the grid. In a dish it counts the cells of the square around the dish, as Jones counts his population (%p) over a square lattice. His dish spans 0.945 of its side, and so does this app’s. Jones uses 0.03–0.15 (%p 3–15) with one agent per cell; GPU versions without the rule use 1–5. With One agent per cell, a value near 1 blocks almost every agent. Jones’ networks need free cells: a blocked agent turns, and its turns start new branches. With Growth or Growth on the trail, this value sets only the start: that growth then sets the size of the colony, up to Capacity.',
    min: 0.01,
    max: 8,
    step: 0.01,
    log: true,
    ref: 'Jones 2010, Table 1 (%p)',
  },
  diffusion: {
    label: 'Diffusion passes',
    help: 'How many 3 × 3 mean filters run per step. Jones uses 1, Fogleman 2; 0 turns diffusion off. The Jones model always runs 1.',
    min: 0,
    max: 4,
    step: 1,
    ref: 'Jones 2010, p. 132',
  },
  // The mean window of Jones' later papers (ADR 0046): the Jones model only (meanWindowOf()).
  meanWindow: {
    label: 'Mean window',
    unit: 'cells wide',
    help: 'Only the Jones model has this setting. It is the side of the square over which the trail map spreads in each step: 3 is the mean of 3 × 3 cells, as in Jones 2010. A wider window spreads the trail and the food scent farther in one step, so a food pulls from farther away and the network gets coarser and smoother. Jones’ later papers use 5 × 5 as their usual window, and 15 × 15 for a field between electrodes. The window reaches through walls, as every mean of the Jones model does. With Move first and a window above 3, the view needs more memory. The extended model always uses 3 × 3; it has Diffusion passes instead.',
    min: 3,
    max: 15,
    step: 2,
    ref: 'Jones and Adamatzky 2015, arXiv:1503.06973, p. 7; Tsuda, Jones et al. 2011, arXiv:1204.1752, p. 10',
  },
  foodStrength: {
    label: 'Food strength',
    help: 'Scent that each food cell releases per step (wProj): 255 × this value. In the Jones model the scent spreads and decays like the trail, as food in Jones’ trail map does. In the other models, Scent decay scales it. With a decay of 0.1 the scent fades within a few cells, so agents find food only when a sensor comes close. In a dense network, food becomes a hub with paths that lead in, and the rest goes on as before. With few agents, higher values pull the network tighter onto the food.',
    min: 0,
    max: 0.5,
    step: 0.005,
    ref: 'Jones 2010, Fig. 17 and 20',
  },
  lightStrength: {
    label: 'Light strength',
    help: 'Each lit cell releases a repellent per step: 255 × this value, scaled with Scent decay. It spreads and fades like the food scent, with the same Scent decay. The rule is the repellent source of Jones’ papers. To treat light as such a repellent is this app’s choice: Jones’ own light rule of 2012 makes the sensors of a lit agent weaker, and this app does not have it.',
    min: 0,
    max: 0.5,
    step: 0.005,
  },
  // Light stops growth (ADR 0050), a rule of the extended model. 0 is the code before: growth does not read light.
  // The default is 1 (the owner, 2026-11-16): no agent is born on a fully lit cell.
  lightGrowth: {
    label: 'Light stops growth',
    help: 'Jones does not have this setting. A birth onto a lit cell fails with this chance, times the brightness of the cell. At 0 growth does not read light, and a colony grows over lit ground as over dark ground. At 1, the default, no agent is born on a fully lit cell, so the colony grows around the light. Agents can still walk onto lit ground: Light avoidance of a strain turns them at the edge. The real plasmodium grows away from bright light. The rule is this app’s own: Jones’ papers have none for growth and light.',
    min: 0,
    max: 1,
    step: 0.01,
  },
  // The Electrode tool (ADR 0047). 1 is the ±255 of Tsuda, Jones et al. 2011, which the ranges of the food and of the
  // repellent do not reach: so the electrodes have a strength of their own.
  electrodeStrength: {
    label: 'Electrode strength',
    help: 'Each cell of an electrode releases 255 × this value per step: the cathode an attractant and the anode a repellent. At 1 these are the +255 of a current sink and the −255 of a current source in the model of Tsuda, Jones and colleagues. In the Jones model both go into Jones’ trail map, above and below 0. In the other models the field of the cathode spreads with the food scent and that of the anode with the repellent of light, Scent decay scales them, and a strain weighs them with Food attraction and Light avoidance. An electrode is no food: the flow in the tubes, Covered food and the start on food do not count it. Paint the poles with the Electrode tool.',
    min: 0,
    max: 1,
    step: 0.01,
    ref: 'Tsuda, Jones et al. 2011, arXiv:1204.1752, p. 10',
  },
  // The range of the strain's Decay: the Jones model sets the scent decay to it, and a switch to the extended model
  // keeps it (ADR 0022, decision 26).
  scentDecay: {
    label: 'Scent decay',
    help: 'Jones does not have this setting: there the scent decays with the strain’s Decay. It is the fraction of the food and light scent that disappears every step. Lower values spread the scent farther. With one diffusion pass, the scent beside a long food falls to a tenth within 4 cells at 0.1 and within 24 cells at 0.003: Scent reach shows it in cells. Food and light release less at a lower decay. So the scent on a large food stays as strong as at 0.1, and the scent on a small food gets weaker.',
    min: 0.0001,
    max: 0.9,
    step: 0.0001,
    log: true,
  },
  coveredFoodFactor: {
    label: 'Covered food factor',
    help: 'The share of its scent that a food cell releases while an agent covers it, if Covered food releases less is on. Adamatzky and Jones 2010 use 0.001 for food areas. Jones and Adamatzky 2014 use 0.01 for food at a point.',
    min: 0.0001,
    max: 1,
    step: 0.0001,
    log: true,
    ref: 'Adamatzky and Jones 2010; Jones and Adamatzky 2014, Sec. 7.2',
  },
  trailSaturation: {
    label: 'Trail saturation',
    help: 'Only the extended model has this setting. Each sensor reads the trail t of each strain as t / (1 + t / K), with K this value. A trail far above K counts about as much as K, so a weak food scent can still turn an agent on a dense trail. Without food, one strain makes the same turns at every K. With food, most straight paths out of a food then run along the grid axes, because each sensor reads one grid cell. 0 turns it off.',
    min: 0,
    max: 1000,
    step: 1,
  },
  shrink: {
    label: 'Random shrinkage',
    help: 'Chance per step that an agent dies. A full sheet then shrinks onto the food, as in Jones’ Fig. 21. Growth and shrinkage is the rule of Jones’ later papers: there an agent dies only where agents crowd.',
    min: 0,
    max: 0.002,
    step: 0.00001,
    ref: 'Jones 2010, Fig. 21 (0.00025)',
  },
  // Growth and shrinkage (Jones 2011, Sec. 5.1; ADR 0025). The defaults are the values of Jones 2011. Each window
  // count includes the agent itself (ADR 0024, decision 6).
  capacity: {
    label: 'Capacity',
    help: 'The most agents that the simulation holds per cell, alive and dead. Agents per cell sets how many live at the start. The others wait as dead agents, and Growth and the Inoculate tool bring them to life. Capacity is never below Agents per cell. With one agent per cell, Capacity is at most 1: then there is room for an agent in every cell. Each strain gets the part of the agents that its Population share gives it. Growth stops at the capacity only when every agent of a strain lives. In the scenes with one agent per cell no strain filled more than 87 % of its part, and twice the capacity left the most agents of Three strains as they were. More capacity uses more memory. A change restarts the scene.',
    min: 0.01,
    max: 8,
    step: 0.01,
    log: true,
  },
  growthEvery: {
    label: 'Growth test every',
    unit: 'steps',
    help: 'How often each agent tests whether it divides (Gf). 0 turns the growth test off: then no agent divides, and the Cut tool and a wall painted onto agents move them back into their colony, in the Jones model to random places, as without Growth and shrinkage. Jones uses 3 (2011, 2017), 5 (2014) and 10 (2015).',
    min: 0,
    max: 100,
    step: 1,
    ref: 'Jones 2011, Sec. 5.1',
  },
  growthWindow: {
    label: 'Growth window',
    unit: 'cells wide',
    help: 'The square around an agent in which it counts the agents for the growth test, given by its side (Gw): 9 is a square of 9 × 9 cells. The count includes the agent itself. Jones uses 9 × 9.',
    min: 3,
    max: 15,
    step: 2,
    ref: 'Jones 2011, Sec. 5.1',
  },
  growthMin: {
    label: 'Growth minimum',
    help: 'An agent that moved divides only if its growth window holds at least this many agents (Gmin). The count includes the agent itself, so 0 and 1 have the same effect. It is at most Growth maximum. Jones uses 1 (2011 to 2015) and 0 (2017).',
    min: 0,
    max: 225,
    step: 1,
    ref: 'Jones 2011, Sec. 5.1',
  },
  growthMax: {
    label: 'Growth maximum',
    help: 'An agent that moved divides only if its growth window holds at most this many agents (Gmax). So agents divide where the colony is thin, at its edge. It is at least 1 and at most the cells of the window. Jones uses 10 (2011 to 2015) and 15 (2017).',
    min: 1,
    max: 225,
    step: 1,
    ref: 'Jones 2011, Sec. 5.1',
  },
  shrinkEvery: {
    label: 'Shrinkage test every',
    unit: 'steps',
    help: 'How often each agent tests whether it survives (Sf). 0 turns the shrinkage test off. Jones uses 3 (2011, 2017), 10 (2014) and 2 (2015).',
    min: 0,
    max: 100,
    step: 1,
    ref: 'Jones 2011, Sec. 5.1',
  },
  shrinkWindow: {
    label: 'Shrinkage window',
    unit: 'cells wide',
    help: 'The square around an agent in which it counts the agents for the shrinkage test, given by its side (Sw): 5 is a square of 5 × 5 cells. The count includes the agent itself. Jones uses 5 × 5 (2011, 2017) and 9 × 9 (2014, 2015).',
    min: 3,
    max: 15,
    step: 2,
    ref: 'Jones 2011, Sec. 5.1',
  },
  shrinkMin: {
    label: 'Shrinkage minimum',
    help: 'An agent survives the shrinkage test only if its shrinkage window holds at least this many agents (Smin). The count includes the agent itself. It is at most Shrinkage maximum. Jones uses 0.',
    min: 0,
    max: 225,
    step: 1,
    ref: 'Jones 2011, Sec. 5.1',
  },
  shrinkMax: {
    label: 'Shrinkage maximum',
    help: 'An agent survives the shrinkage test only if its shrinkage window holds at most this many agents (Smax). More agents delete it, so crowded paths stay thin. It is at least 1, because the count includes the agent itself, and at most the cells of the window. Jones uses 20 of 25 (2011), 24 of 25 (2017), 80 of 81 (2014) and 79 of 81 (2015).',
    min: 1,
    max: 225,
    step: 1,
    ref: 'Jones 2011, Sec. 5.1',
  },
  // The slime field (ADR 0055): the extended model only. The default is the time that ADR 0054 took for the mark of
  // starved ground, 6 days. The same setting gives that mark its time (engine/flow.ts recoverShare()).
  slimeLife: {
    label: 'Slime life time',
    unit: 'hours',
    help: 'Jones does not have this setting. Slime is the layer that a slime mold leaves on the ground where it was. A cell gets slime in every step in which it holds plasmodium: the trail of a strain there is strong enough for a tube to grow. The slime stays for this many hours of model time after the last such step. An hour is 1,800 steps. At 0 the model has no slime. The picture shows the slime as a wet film on the ground, which gets thinner until this time is over (the switch Show slime). Two rules read the slime, and without them it changes no run. With Slime repels every cell with slime gives off a repellent that the colony flees. With the rules of the growth front, that front takes less flux on slime (Weight on slime). With Flow in the tubes the setting does one more thing: it says how long the ground that a starved tube left stays marked. That ground is fresh again after about this time, and children can be born onto it after about six tenths of this time: after 6 days and 3.7 days at the default of 144 hours. At 0 the mark keeps these times. A shorter time lets a colony grow back sooner: Food ring on Extended held 2,809 agents at step 20,000 with 12 hours, and 2,085 with 144. The papers report no life time of slime: 144 hours is the longest time for which one of them reports that a slime mold avoids slime.',
    min: 0,
    max: 240,
    step: 1,
    ref: 'Reid et al. 2012, PNAS 109: 17490; Reid et al. 2013, Behav. Ecol. 24: 812, as Tröger et al. 2024 cite it',
  },
  // Slime repels (ADR 0134; engine/repel.ts): with one or several agents per cell, and without the rules of stage 4 too.
  // 0 is the code before. With slime on both arms of a Y-maze the first food comes 8 % later at 0.08, 5 % later at 0.1 and
  // 3 % earlier at 0.3 than without slime.
  slimeRepels: {
    label: 'Slime repels',
    help: 'Jones does not have this setting, and it needs a Slime life time above 0. A real slime mold avoids the slime that it left. Here every cell with slime gives off this much of a repellent in each step. It spreads, one hundredth of it decays in each step, and the sensors of every strain flee it. Beside the slime it falls to about a third every 6 cells. Where slime lies everywhere the repellent is even and turns nobody. So the colony turns to fresh ground first, and it still crosses slime when there is no other way. In a Y-maze with slime on one arm, 40 of 40 colonies that shared cells took the other arm first. With slime on both arms the first food came 8 % later than without slime. That slime works through a repellent that spreads is an invention of this app. This is another rule than Weight on slime, which acts only on the growth front. At 0, the default, the setting is off. The scenes on Slime mold have 0.08.',
    min: 0,
    max: 0.3,
    step: 0.01,
    ref: 'Reid et al. 2012, PNAS 109: 17490',
  },
  // The avoidance of slime of the rules of stage 4 (ADR 0088): the weight of a sink on slime (ADR 0065, decision 5)
  // and the reach of its test for ground without slime (ADR 0067, decision 10), only with the rules. The panel shows
  // both in the Slime section below Slime life time while the rules run. One value for all strains.
  slimeWeight: {
    label: 'Weight on slime',
    help: 'Only the extended model has this setting, and only with the rules of the growth front. It is another rule than Slime repels, which acts on the sensors of every agent. The growth front takes flux from the foods at its parts with free ground beside them. A part near ground without slime (Reach to fresh ground) takes it with the weight 1, and a part with only slime around it with this weight. So at 0.025 a part on slime takes 40 times less flux than a part near fresh ground, and the plasm streams to the fresh ground: the colony avoids slime. In a Y-maze with slime on one arm it takes the other arm. At 1 the slime changes nothing. The weight sets only the shares: where every part of the front lies on slime, as in a dish with slime everywhere, each takes as much as without slime, and the colony grows as fast. 0.025 is the value of the rules.',
    min: 0.001,
    max: 1,
    step: 0.001,
    log: true,
    ref: 'Reid et al. 2012, PNAS 109: 17490',
  },
  freshReach: {
    label: 'Reach to fresh ground',
    unit: 'cells',
    help: 'Only the extended model has this setting, and only with the rules of the growth front. A part of the growth front counts as near fresh ground, ground without slime, when a path of at most this many cells reaches such ground. A path goes from a cell to one of its 8 neighbours and not past the corner of a wall. A part near fresh ground takes flux with the weight 1, and a part with only slime around it with the Weight on slime. The colony leaves fresh slime right around its front: on blank ground about a sixth of the front sees fresh ground within 2 cells, three quarters within 4, and nearly all within 6. 2 is the least reach: a part of the front lies at most 2 cells from ground outside the colony, and within 1 cell every part sees only its own slime. 6 is the value of the rules and the most that the passes on the GPU hold.',
    min: 2,
    max: 6,
    step: 1,
  },
  // Flow in the tubes (ADR 0029): the extended model only. Tero et al. 2010 call the total flux between a source
  // and a sink I0, in units of the flux at which a tube grows at half its top rate.
  flowStrength: {
    label: 'Flow strength',
    help: 'The flux that each food gives or takes while Flow in the tubes is on (I0 of Tero et al.). A low value keeps only the tubes that the network needs, so it gets close to a tree. A high value also keeps side routes, so the network has more loops and survives a cut tube. The unit is the flux through one cell at which the flow memory of the cell goes to one half. Dead agents come back to life only where that memory is above one half. So without Growth and shrinkage a tube needs enough flux for each of its cells: in the Maze on Extended a strength of 2 is too low, and 4 is enough. With Growth and shrinkage a higher value keeps more of a colony after the pruning: Food ring on Extended held 2,994 agents at step 20,000 with 8, and 2,085 with 2. With the rules of the growth front the value also sets how fast the colony grows: every birth costs one from a budget, and the flux that the front takes adds a tenth of the value to it in each step for each food that the colony covers. Food ring with the rules and the levers of the Crown of veins held 13,825 agents at step 10,000 with 8, and 1,806 with 2.',
    min: 0.1,
    max: 32,
    step: 0.1,
    log: true,
    ref: 'Tero et al. 2010, Science 327: 439, Fig. 3 and S1',
  },
  // The base conductance of a tube (ADR 0086): a lever of the crown of the prototype (ADR 0083, ADR 0084), in every
  // scene with the flow. The panel shows it below Flow strength, and the scene Crown of veins has 0.002 (ADR 0087).
  flowBase: {
    label: 'Base conductance',
    help: 'Only the extended model has this setting, and only with Flow in the tubes. The conductivity of a cell with a tube is its tube body times the sum of this value and its flow memory. The flow memory grows where much flux runs. So at a low value a tube with much flux conducts far better than the thin sheet beside it, and the flux gathers in fewer veins. At a high value the sheet carries more of the flux. 0.02 is the default. Slime mold always has 0.005. With the rules of the growth front, the flow over 8 neighbours and twice the flux to the front, 0.002 gives a growing colony a few main veins that fork toward its rim, as in the scene Crown of veins.',
    min: 0.001,
    max: 0.1,
    step: 0.0001,
    log: true,
  },
  // The trail of a full tube (ADR 0132; engine/flow.ts trailLevels()), in the unit of FLOW.trailFull, whose value is the
  // default. Its least value stays above the low level of a tube, 0.2.
  flowFull: {
    label: 'Trail of a full tube',
    help: 'Only the extended model has this setting, and only with Flow in the tubes. A cell holds a full tube from this much trail on. At a decay of 0.1 the unit is the trail that one agent leaves in one step; at another decay it changes with the trail that a cell then holds. A tube begins at 0.2 of this unit. At a low value a thin tube already counts as full, so it conducts well, and Supply reach passes through it without the extra loss of thin trail. At a high value only thick tubes count as full. 1 is the value of the model. The scenes with light switches have 0.5: there the wire comes back a little sooner after a rest.',
    min: 0.25,
    max: 12,
    step: 0.25,
  },
  // The supply from the foods (ADR 0132; engine/supply.ts), a rule of this app. 0 is the code before. The most is above
  // the reach of 2,200 cells of the joined rules (ADR 0133) on a grid of 2,048 in place of 896 cells.
  supplyReach: {
    label: 'Supply reach',
    unit: 'cells',
    help: 'Jones does not have this setting, and it needs Flow in the tubes. It is an invention of this app: no paper gives such a rule. Plasm that no way of plasm joins to a food within this many cells starves. Each food that the colony covers gives full supply. From there the supply goes through the plasm, 3 cells in each step, and it falls with every step on its way, much faster where the trail is thin. Plasm without supply starves with the full chance, and nothing is born there. After a cut the supply of the part that is cut off runs out in about a third of this many steps, and then its agents die within a few hundred steps, at half that speed with Growth on the trail. While the colony covers no food, all of its plasm has supply. At 0, the default, the rule is off; Slime mold always has it. The value must be larger than the longest way from a food along the plasm, or the far end of the colony dies too. The scenes with light switches have 900, those on Slime mold 1,050 to 4,450, and with another grid the app sets the value that fits it. A piece of a real slime mold lives much longer: it can go on for days.',
    min: 0,
    max: 6000,
    step: 50,
  },
  // The joined rules of the body (ADR 0133; engine/joined.ts): one setting for five rules, because they were measured as one
  // set. 0 is the code before.
  trailGrowth: {
    label: 'Growth on the trail',
    help: 'Only Slime mold has this setting. It is an invention of this app: no paper gives such a rule. In each step every dead agent picks a random cell. If plasm of its strain lies there and the ground is not starved, it comes to life with this chance. So the colony grows where it already is, up to its Capacity. Light stops growth makes the chance smaller on a lit cell. The setting turns on the other rules of Slime mold too. Plasm starves at half the speed. Plasm that would starve streams back through its tube toward the food and lives again where flow passes or on food, so a dead end empties from its tip, as in the real slime mold. How it finds its way is an invention too. Such a tube closes: plasm goes out, and the longer it has no flow, the less comes in. In the real slime mold such tubes close and shrink until they are gone. New food smells up to 300 cells far, and the tube opens where the plasm smells it, so one arm grows to the food, as in the real one. That smell is an invention. Tubes have walls. A tube grows where the plasm streams hard along its wall and shrinks where it streams little, and a tube with more plasm conducts more. That copies the real slime mold, but its numbers are fitted. Three things about the walls are inventions: the wall of a thick tube lets little plasm step into a much thinner one, a new arm has a wall of its own at once, and the agents in an old tube look less far ahead. A tube starves after about 4 hours without flow (7,500 steps), a time that this app chose. And while the colony covers fewer than two foods, its tubes recover and do not starve, since no flow then says which ones it needs. That is also an invention. The choice Extended turns all of them off. The scenes on Slime mold have 0.01.',
    min: 0,
    max: 0.02,
    step: 0.001,
  },
  // The drift of the rules of stage 4 (ADR 0065, decision 6; ADR 0070): the weight of the pressure of the flow in the
  // sensors of an agent. The panel shows it with the rules (ADR 0087). Whether each strain gets a weight of its own
  // stays open (part E4 of the engine, research/front/ENGINE.md). The forms that the help names are those that the
  // drift `take` gives in the neck (ADR 0076, finding 3; ADR 0087).
  drift: {
    label: 'Drift',
    help: 'Only the extended model has this setting, and only with the rules of the growth front. Each sensor of an agent reads the pressure of the flow of its strain as a repellent, with this weight: the plasm streams down the pressure, to the growth front that takes the flux. The weight sets the form of the front: 0 gives a tree of tubes, and 1.25 to 5 a sheet at the head of a tube, whose width the weight sets. No weight gave a crown that moves on ahead of its tube. The weight is divided by the number of foods that the colony covers, because each covered food adds its flux to the front: so the plasm reads the pressure of one food, and the zone behind the front stays narrow.',
    min: 0,
    max: 5,
    step: 0.05,
  },
  // The flux that the front of a strain takes, k (ADR 0086; ADR 0083): a lever of the crown of the prototype, only with
  // the rules of stage 4. The panel shows it with the rules, and the scene Crown of veins has 2 (ADR 0087).
  frontFlux: {
    label: 'Flux to the front',
    help: 'Only the extended model has this setting, and only with the rules of the growth front. The growth front of a strain takes this many times twice the Flow strength from each food that it covers, and the tubes carry it to the front. The births that this flux pays stay as many: one birth costs this many times more flux. So the flux changes the tubes and the sheet toward the front, and not the number of the births that it pays: Flow strength sets that number. 1 is the value of the rules. With the base conductance 0.002 and the flow over 8 neighbours, 2 gives a growing colony a few main veins that fork toward its rim, as in the scene Crown of veins.',
    min: 0.25,
    max: 16,
    step: 0.05,
    log: true,
  },
  speed: {
    label: 'Speed',
    unit: 'steps/s',
    help: 'Simulation steps per second (limited by the GPU).',
    min: 1,
    max: 960,
    step: 1,
    log: true,
  },
  exposure: {
    label: 'Exposure',
    unit: 'EV',
    help: 'Brightness offset on top of the automatic exposure.',
    min: -4,
    max: 4,
    step: 0.1,
  },
  bloom: {
    label: 'Glow',
    help: 'Strength of the soft glow around bright filaments.',
    min: 0,
    max: 2,
    step: 0.05,
  },
  balance: {
    label: 'Balance strains',
    help: 'Display only. At 1 each strain is drawn against its own brightest trail, so a strain with little trail shows as clearly as one with much. At 0 all strains share one scale, and a strain with little trail looks faint. Values between mix the two. It changes nothing with one strain.',
    min: 0,
    max: 1,
    step: 0.05,
  },
  gelDepth: {
    label: 'Gel depth',
    help: 'Display only, in the gel style. How high the gel is. Above 1 thin lines show clearer and the light and shade get stronger. Below 1 the gel is flatter, and thin lines fade.',
    min: 0.5,
    max: 3,
    step: 0.05,
  },
  clearGel: {
    label: 'Clear thin gel',
    help: 'Display only, in the gel style. At 1 gel is as clear as it is thin, and holds no white: thick tubes stand out from the thin sheet around them, and the holes of a fine net stay open. At 0 almost all gel hides the ground, and the Gel color says how pale thin gel is. While agents share cells the gel is always clear.',
    min: 0,
    max: 1,
    step: 0.05,
  },
  fineTraces: {
    label: 'Fine traces',
    help: 'Display only, in the gel and glow styles. Draws the thin lines that single agents walk higher and brighter, so that they stand out from the thin gel around them. While agents share cells every line shows, also at 0. Then it makes the ridge of each line higher.',
    min: 0,
    max: 1,
    step: 0.05,
  },
  relief: {
    label: 'Light and shade',
    help: 'Display only, in the gel style. Lights the gel by its shape over a wider area: thick tubes look round, throw a soft shadow, and the gel in the hollows beside them is darker. At 0 it is off.',
    min: 0,
    max: 1,
    step: 0.05,
  },
} as const satisfies Record<string, Spec>;

export type GlobalKey = keyof typeof globalSpec;

/**
 * The settings of the looks (ADR 0113, ADR 0116): display only, and at their defaults the picture is the one of before
 * them. A link holds them only when they are not at their defaults (linkSettings() in url.ts).
 */
export const LOOK_KEYS = [
  'balance',
  'gelDepth',
  'clearGel',
  'fineTraces',
  'relief',
] as const satisfies readonly GlobalKey[];

/**
 * The reach of the food scent and the light repellent in the extended model (ADR 0036): the cells over which the scent
 * beside a long food falls to a tenth, ln(10) / κ. A 3 × 3 mean filter scales the mode e^(−κ x), the same along y, by
 * (1 + 2 cosh κ) / 3; once the scent no longer changes, the decay d and p passes leave the mode as it is:
 * (1 − d) ((1 + 2 cosh κ) / 3)^p = 1. Both backends measure this κ to four digits beside a line of food
 * (research/scent/README.md). Around a small dab the scent falls faster, as it spreads in two directions. 0 without
 * diffusion: the scent then stays on the food.
 */
export function scentReach(decay: number, passes: number): number {
  if (passes <= 0) return 0;
  return Math.LN10 / Math.acosh((3 * (1 - decay) ** (-1 / passes) - 1) / 2);
}

/** The scent decay whose reach is `reach` cells with `passes` diffusion passes: the inverse of scentReach(). */
export function decayForReach(reach: number, passes: number): number {
  return 1 - ((1 + 2 * Math.cosh(Math.LN10 / reach)) / 3) ** -passes;
}

/**
 * Scent reach, a second way to set Scent decay (ADR 0036): no setting of its own, so a link and a scene hold only the
 * decay. Its range follows from the range of Scent decay and the diffusion passes (scentReachSpec()); the range here is
 * that of one pass, for Learn.
 */
export function scentReachSpec(passes = 1): Spec {
  return {
    label: 'Scent reach',
    help: 'Jones does not have this setting. It sets Scent decay in another way: as the number of cells over which the scent beside a long food falls to a tenth. Around a small dab the scent falls faster, because it spreads in all directions. More diffusion passes give a longer reach at the same decay, and the repellent of light has the same reach. A longer reach widens the scent, but it hardly steers agents from farther away: in the measurements, food steered agents only up to about 12 to 14 cells from it, at every decay. A higher Trail saturation lets food steer agents from farther away.',
    min: scentReach(globalSpec.scentDecay.max, passes),
    max: scentReach(globalSpec.scentDecay.min, passes),
    step: 0.1,
    unit: 'cells',
    log: true,
  };
}

/**
 * The setting `lightStrength` as the Jones model shows it (ADR 0044): the strength of a repellent source. Jones'
 * papers project a repellent as a value below 0 onto the lattice that also holds the trail and the food (Jones and
 * Adamatzky 2015, Sec. 4.1; Tsuda et al. 2012, p. 10). The same key and range as Light strength, so a link and a
 * switch of the model keep the value.
 */
export const repellentSpec = {
  ...globalSpec.lightStrength,
  label: 'Repellent strength',
  help: 'A repellent source, such as salt or a current source. Each of its cells puts a value below 0 into Jones’ trail map per step: −255 × this value. It spreads and decays like the trail and the food, and agents turn away from it. A strain that flees its own trail turns toward it. Paint a source with the Repellent tool.',
  ref: 'Jones and Adamatzky 2015, Sec. 4.1',
} as const;

/** Help for the model choice (ADR 0022); Learn → Controls lists it with the sliders. */
export const modelHelp = {
  label: 'Model',
  help: 'Three models. Slime mold is this app’s own model of the organism, with one fixed set of rules: agents share cells, the colony grows, the flow in the tubes decides which of them stay, and the colony turns away from its own slime. That a colony grows on its own trail is an invention of this app: no paper gives such a rule. Most scenes that ask what the organism does start with it: the four mazes, Shortest path, Steiner tree, Tokyo, the cities, Fleeing light and the Y-maze. In a Y-maze it takes the arm without slime first, as the organism does. Between many foods it keeps more tubes than the organism, and in the Foraging maze it often takes a detour. What it does not show yet starts with Extended or Jones, such as the scenes with several strains. Extended has every other rule as a switch, to try things: Jones’ rules and those of this app, with one agent per cell or with agents that share a cell. Jones has only the rules that Jeff Jones published: one strain, one agent per cell, and food and repellents in the trail map. Your food, light and walls stay when you change the model. All other settings change, so that the scene runs on the model: the scene loads its own settings for it, or the app makes them from those of the scene. Settings that the app made can show less than the scene was made for, and the card says so. Back in the browser brings your settings back. With Scent decay 0.1, a strain decay of 0.1 and Trail saturation 0, Extended runs a scene of Jones exactly as Jones does, until you paint a wall or use the Cut tool. Every scene of Jones has a decay of 0.1.',
  ref: 'Jones 2010; Adamatzky and Jones 2010; Jones and Adamatzky 2014; Jones and Adamatzky 2015',
} as const;

/** Help for the choice "Step order" (ADR 0027); Learn → Controls lists it with the sliders. */
export const stepOrderHelp = {
  label: 'Step order',
  help: 'Move first: all agents move and leave trail, then all sense and turn, then the trail spreads. The agents then sense fresh trail before it spreads, as in Jones 2010. Sense first: all agents sense and turn, then move and leave trail, then the trail spreads, as in Jones’ later papers and in Michael Fogleman’s version. A scene on the model Jones uses the order of its paper: the patterns of Jones 2010 move first. So do all scenes on Slime mold, and Closed rim and Siege. All other scenes and the default settings sense first.',
  ref: 'Jones 2010, p. 133; Jones 2011, p. 1350; Fogleman 2020',
} as const;

/**
 * Help for the switch "Light shuts the way" (`lightShuts`, ADR 0132) below Light strength; Learn → Controls lists it with
 * the sliders.
 */
export const lightShutsHelp = {
  label: 'Light shuts the way',
  help: 'Jones does not have this rule. It is an invention of this app: a lit cell works as a closed door. No agent moves onto a cell that is lit at half brightness or more, none jumps over it, no child is born there, and no tool puts an agent there. When light comes on over agents, they do what agents under a new wall do: with Growth and shrinkage they die, and without it they go back into their own colony. The sensors still read over the light, and the trail still spreads into it. The real slime mold flees light, and strong light harms it, but light is no closed door for it: in one experiment a thick tube between two foods stayed in the light. Without the rule, light only pushes agents away, and some of them walk through it. The scenes with light switches have the rule.',
  ref: 'Nakagaki et al. 2007, Phys. Rev. Lett. 99: 068104 (a tube that stays in the light)',
} as const;

/** Help for the switch "Covered food releases less"; Learn → Controls lists it with the sliders. */
export const coveredFoodHelp = {
  label: 'Covered food releases less',
  help: 'A food cell releases less scent while an agent is on it or on one of its 8 neighbour cells. It then releases only the Covered food factor of its scent. With one agent per cell, covered food then pulls in almost no more agents, and food without agents pulls with full strength. Jones uses this rule in later papers with Adamatzky. The Jones model always has one agent per cell. In the extended model without that rule, agents stack on a food and hold each other there with their own trail. Then more agents can gather on covered food than without this option. Without the rule the option also costs time: up to 38 % of the steps per second on WebGL2, and up to 24 % on WebGPU.',
  ref: 'Adamatzky and Jones 2010; Jones and Adamatzky 2014, Sec. 7.2',
} as const;

/** Help for the switch "Flow in the tubes" (ADR 0029); Learn → Controls lists it with the sliders. */
export const flowHelp = {
  label: 'Flow in the tubes',
  help: 'Slime mold always has this rule, and Extended has a switch for it. It follows the slime mold: a tube that carries much flow gets thicker, and a tube with little flow decays. Each food that the colony covers gives or takes a fixed flux, and as many foods give as take. The flux runs through the tubes from the foods that give to the foods that take (Kirchhoff’s law, as in the model of Tero, Kobayashi and Nakagaki). Each strain is a slime mold of its own and has its own flow: its flux runs only through its own tubes, between the foods that it covers. With two foods, the first one gives and the other takes. With more, the app draws again every ten minutes of model time which foods give and which take. Each cell remembers the flux that passed it. Where that memory is low, the tube starves: its agents die. With Growth and shrinkage they do not divide there, and no child is born there. A tube without any flux starves after about half an hour of model time, on Slime mold after about 4 hours. The ground that it leaves stays closed for children for about six tenths of the Slime life time: for 3.7 days of model time at 144 hours. On Extended this ends the growth of most scenes: after its peak a colony loses the tubes that carry no flux, and it cannot grow back onto their ground. A shorter Slime life time lets it grow back sooner. Where the memory is high, dead agents come back to life, so the tube gets wider. Thirty steps are one minute of model time. With two foods, one thick tube along a short route remains. With many foods, a network with loops remains. While the colony covers fewer than two foods, no flux runs between foods, and the memory stays as it is. On fresh ground few agents starve: without Growth and shrinkage, half of a colony is gone after about 8 hours of model time. In the picture small grains move in each tube with the flow of the plasm, and they move faster where the flow is faster. They go back and forth, as the plasm of the real slime mold does about every 2 minutes; the model holds only the mean flow, so this swing is in the picture alone. The grains show with Draw the tubes by their flow on or off, in every style but Agents only. The rule costs time: at each step and for each strain, the app goes over the tubes again and again until the pressure fits: 12 times on Slime mold, 16 times on Extended.',
  ref: 'Tero, Kobayashi and Nakagaki 2007, J. Theor. Biol. 244: 553; Tero et al. 2010, Science 327: 439; Marbach et al. 2023, eLife 12: e78100',
} as const;

/** Help for the switch "Flow over 8 neighbours" (`flowEdges`, ADR 0086) below Flow strength (ADR 0087). */
export const flowEdgesHelp = {
  label: 'Flow over 8 neighbours',
  help: 'Only the extended model has this setting, and only with Flow in the tubes. With 4 neighbours the flux runs from each cell to the 4 cells that share a side with it. With 8 it also runs to the 4 cells at its corners, but not past the corner of a wall. With 4, a broad flow reads up to 1.41 times more flux along a diagonal of the grid than along an axis, and a thin vein on a diagonal is a staircase, so the veins prefer the directions of the grid. With 8, a broad flow and a thin vein read their flux the same in every direction to within 8 %, and the veins follow the flow, not the grid. Slime mold always has 8. Of the scenes on Extended only the Crown of veins has 8.',
} as const;

/**
 * Help for the switch "Rules of the growth front" (`territory`, ADR 0068 to ADR 0075) below the switch of the flow over
 * 8 neighbours (ADR 0087): the rules of stage 4 of docs/model.md, 6.10, 6.11, 8.7 and 9.1.
 */
export const territoryHelp = {
  label: 'Rules of the growth front',
  help: 'Only the extended model has these rules, and only with Growth and shrinkage and Flow in the tubes. They follow the growth front of the slime mold. Each strain has a ground of its own: its agents move, come back to life and are born only there. The agents at the edge push the ground open: a cell beside it joins it with a chance of about 0.4 % per step for each agent of the strain next to the cell, so the front moves faster where more plasm lies at it. The agents at the edge with free ground beside them take flux from the foods, 40 times less on slime than near ground without slime by default (Weight on slime and Reach to fresh ground, in the Slime section). The tubes carry this flux to the front, and it pays the growth: every birth costs one from a budget, the births at the front first and then those of Jones’ rule, and an agent that dies gives one back. An agent at the front is paid in the share of the flux that it takes, so an agent on slime is paid seldom even when the budget could pay every agent, and a colony takes the arm of a Y-maze without slime. Each food that the colony covers adds a tenth of the Flow strength to the budget in each step, but never more than the agents at the front can spend. So the colony grows with its food, and its sheet thins behind the front. Once the colony fills its dish, the front has no room and the food pays nothing: in Food ring the colony then falls from about 16,000 to 17,000 agents to 2,800 to 5,200 at step 20,000, and the budget keeps the rest. The flow still starves the tubes without flux and closes their ground for children: in the Y-mazes and in Slime everywhere, in their versions on Extended, this stops the growth. The plasm streams down the pressure of the flow, to the front (Drift). When you switch the rules on here, the panel also sets the levers of the scene Crown of veins: Flow over 8 neighbours, a Base conductance of 0.002, a Flux to the front of 2, and a Flow strength of 8 or more (a higher value stays). With these levers a colony grows faster and forms veins that run from the food to its rim and fork there. In Food ring with the rules it held 8,845 to 9,008 agents at step 8,000 (3 runs), and 1,214 without the levers. When you switch the rules off, these levers do not change. A scene and a link keep their own values. A switch of the rules restarts the scene.',
  ref: 'Kuroda et al. 2015, J. Exp. Biol. 218: 3729',
} as const;

/**
 * The levers of the Crown of veins (ADR 0087) that the panel's switch of the rules of the growth front sets when it
 * turns them on (ADR 0098, the owner's decision of 2026-11-26): with them a colony grows faster and forms veins. The Flow
 * strength is at least `CROWN_LEVERS.flowStrength`; a higher one stays. A scene and a link keep their own values.
 */
export const CROWN_LEVERS = { flowEdges: 8, flowBase: 0.002, frontFlux: 2, flowStrength: 8 } as const;

/** The values that the switch of the rules sets when it turns them on (CROWN_LEVERS, ADR 0098). */
export function crownLevers(
  s: Pick<Settings, 'flowStrength'>,
): Pick<Settings, 'flowEdges' | 'flowBase' | 'frontFlux' | 'flowStrength'> {
  const { flowEdges, flowBase, frontFlux, flowStrength } = CROWN_LEVERS;
  return { flowEdges, flowBase, frontFlux, flowStrength: Math.max(s.flowStrength, flowStrength) };
}

/** Help for the switch "Draw the tubes by their flow" below Flow in the tubes (ADR 0034); Learn → Controls lists it. */
export const tubeViewHelp = {
  label: 'Draw the tubes by their flow',
  help: 'Changes only the tubes in the picture, not the simulation. Each tube is as wide and as bright as its flow memory says. The flow memory is the conductivity of a tube: it grows where much flow runs, and it falls where little flow runs. So a tube that keeps much flow stays thick, and a tube with little flow gets thin and faint. A new tube starts with a middle value: it is thick at first, until its flow memory follows its flow. For the flow of a liquid in a round tube the conductivity grows with the fourth power of the radius (Poiseuille’s law), so the picture draws a radius that grows with the fourth root of the conductivity. A tube with the largest value is 3 cells wider on each side. Plasmodium without a tube stays in the picture at a quarter of its brightness. A wall stops a tube: no tube is drawn across it. A tube of strong flow is a vein: it is drawn in a deeper, darker shade of the colour of its strain, and in the Gel style as a low ridge. Without the switch the picture shows the trail alone, as it does without the flow. The switch does not change the grains that move with the flow (Flow in the tubes): they show with the switch on or off, and without it they move over the trail.',
} as const;

/** Help for the view switch "Scent" (ADR 0009, amendments of 2026-11-11 and 2026-11-12); Learn → Controls lists it. */
export const scentViewHelp = {
  label: 'Scent',
  help: 'Shows the scent of food as a green glow and the repellent as a pink glow over the picture. The glow is stronger where the scent is stronger, from 0.01 to 10,000 per cell. The scale does not change, so you can compare two scenes or two models. A green line shows where food steers an agent as strongly as a strand of trail holds it: inside the line, food steers it more. The simulation does not change.',
} as const;

/** Help for the view switch "Show slime" (ADR 0055, decision 8); Learn → Controls lists it. */
export const slimeViewHelp = {
  label: 'Show slime',
  help: 'Changes only the picture, not the simulation. The picture shows the slime as a wet film on the ground: where the colony was, and where you painted slime. The film is thick where a tube stayed for a long time, and thin where the colony only passed. So the film keeps the shape of the tube that made it, as the slime track of a real slime mold does: a tube leaves its coat of slime behind. A tube that stays for 2.3 hours of model time leaves the thickest film. The food, the trail, the tubes, the light, the walls and the electrodes lie on the film. The film gets thinner in a straight line as the slime gets older, and it is gone after the Slime life time. The Scent view does not draw it. Without the switch the ground is plain.',
} as const;

export const frontViewHelp = {
  label: 'Show growth front',
  help: 'Changes only the picture, not the simulation, and only while growth is on. Where the colony grows onto ground without slime, the picture draws a thin, clear veil of slime around the young tube: the skirt of the growth front. The veil lies below the tube and goes within a few minutes of model time. Plasm that comes back onto slime is no growth front.',
} as const;

/** The scent decay at which the extended model releases as much scent as the Jones model (emissionScale()). */
export const REFERENCE_SCENT_DECAY = 0.1;

/**
 * Factor on the food and light sources of the extended model (ADR 0022, decision 13; ADR 0027, decision 5). The scent
 * of a food much larger than its spread settles where the decay removes what the source adds, in the map that the
 * agents sense. Moving first, they sense it after the step's sources and before its diffusion:
 * s = (1 − d) · s + source, so s = source / d, and the factor is d relative to REFERENCE_SCENT_DECAY. Sensing first,
 * they sense it after the diffusion: s = (1 − d) · (s + source), so s = source · (1 − d) / d, and the factor is
 * d / (1 − d) relative to the reference, the factor of the code before ADR 0027. Either way that level is the same at
 * every decay, and the factor is exactly 1 at the reference: x / x for the same x.
 */
export function emissionScale(scentDecay: number, order: StepOrder): number {
  if (order === 'sense-first')
    return scentDecay / (1 - scentDecay) / (REFERENCE_SCENT_DECAY / (1 - REFERENCE_SCENT_DECAY));
  return scentDecay / REFERENCE_SCENT_DECAY;
}

/** Help for the switch "Growth and shrinkage"; Learn → Controls lists it with the sliders (ADR 0025). */
export const growthHelp = {
  label: 'Growth and shrinkage',
  help: 'Jones’ rule from 2011 for the size of the population. Every few steps, each agent that moved counts the agents in a square around it, itself included. If the count lies between Growth minimum and Growth maximum, the agent divides: a dead agent comes to life in a random empty cell next to it. Every few steps, each agent also counts the agents in its shrinkage square. If that count is below Shrinkage minimum or above Shrinkage maximum, the agent dies. So a colony grows at its thin edge, and crowded paths stay thin. The rule holds a density, not a mass: a colony stops growing when it covers its ground, as in the Crown of veins without the rules of the growth front. With Flow in the tubes the growth ends sooner. Once the colony covers two foods, the tubes without flux starve, and their ground stays closed for children. So the count falls after its peak: in the scenes of this app, to between a fifth and four fifths of the peak by step 20,000. The rules of the growth front let a colony go on growing, at a rate that Flow strength sets. A child needs a dead agent: Capacity sets how many agents the simulation holds. No scene with growth filled it. In a full scene with the default Capacity, growth only replaces the agents that shrinkage removes, and in a dense scene of Jones shrinkage first removes many agents. With the rule, the Cut tool and a wall painted onto agents kill them, as a wound takes away the plasm of the slime mold, and the colony grows back from the edge; without it, they move the agents back into their colony, in the Jones model to random places. The rule needs one agent per cell, because the counts assume it. On a device with little memory, the switch can lower the grid, which restarts the scene. The scene Three strains uses the rule.',
  ref: 'Jones 2011, Nat. Comput. 10: 1345, Sec. 5.1; Jones and Adamatzky 2014; Jones 2015; Jones, Mayne and Adamatzky 2017',
} as const;

/** Help for the switch "One agent per cell (Jones 2010)"; Learn → Controls lists it with the sliders. */
export const collisionsHelp = {
  label: 'One agent per cell',
  help: 'Jones’ rule: a cell holds at most one agent. A blocked agent leaves no trail and turns to a random direction. These turns start new branches, so Jones’ networks need the rule: without it, agents pile up and the Transport network contracts into a few straight lines within a few thousand steps. The Jones model always has the rule, Slime mold never has it, and Extended has a switch for it. A switch restarts the population. With the rule, Agents per cell is the share of the cells that hold an agent, 1 at most. At 1 every cell is full and no agent can move. So a switch to the rule from 1 agent per cell or more sets Agents per cell to 0.15, Jones’ value, and a switch back puts the value of before back. Without the rule, More settings of a strain card shows the settings for agents that share cells, such as Crowd limit and Extra step.',
  ref: 'Jones 2010, p. 133 and 135',
} as const;

export interface Settings extends Record<GlobalKey, number> {
  seed: number;
  /** Cells on the long side of a grid shaped like the screen. A `lattice` replaces it. */
  resolution: number;
  /**
   * A grid of fixed size in place of one shaped like the screen, or null (ADR 0026). The scenes of Jones' papers run
   * on the lattice of their figure, because Jones' lengths are in cells.
   */
  lattice: Lattice | null;
  layout: Layout;
  boundary: Boundary;
  collisions: boolean;
  /**
   * The rule set (ADR 0022). 'jones' holds only Jones' published rules (constrain()); an old link without it loads as
   * 'jones' when its values fit.
   */
  model: Model;
  /** Food under agents releases `coveredFoodFactor` of its scent (coveredFoodHelp). */
  coveredFood: boolean;
  /**
   * Growth and shrinkage of the population (growthHelp, ADR 0025), with the growth* and shrink* values. Only with
   * one agent per cell (constrain()).
   */
  growth: boolean;
  /** The order of a step (STEP_ORDERS, stepOrderHelp), in both models: each scene sets its own. */
  stepOrder: StepOrder;
  /** Flow in the tubes (flowHelp, ADR 0029), with `flowStrength`. Only in the extended model (constrain()). */
  flow: boolean;
  /**
   * A lit cell works as a wall for moves and births (lightShutsHelp, ADR 0132). Only in the extended model
   * (constrain()).
   */
  lightShuts: boolean;
  /**
   * The neighbours of a cell in the flow (flowEdgesHelp, ADR 0086), with `flowBase`: in force while the flow is on.
   * The Jones model binds it to 4 (constrain()).
   */
  flowEdges: FlowEdges;
  /**
   * The rules of stage 4 (ADR 0065, ADR 0067, ADR 0068), named for their first rule: each strain has a territory,
   * agents move, come to life and are born only onto the territory of their strain, and the agents push it open. They
   * run only in the extended model with growth and the flow (engine/territory.ts territoryOn()). The scene Crown of
   * veins has them (ADR 0087).
   */
  territory: boolean;
  style: Style;
  /** In the gel style: how pale and how clear thin gel is against thick gel. Display only. */
  gelColor: GelColor;
  /** The view draws the food scent and the light repellent over the picture (scentViewHelp). Display only. */
  showScent: boolean;
  /**
   * While the flow in the tubes is on, the view draws every tube as wide and as bright as its flow memory says
   * (tubeViewHelp, ADR 0034). Display only. The grains that move with the flow show with it on or off (ADR 0095).
   */
  showTubes: boolean;
  /**
   * The view draws the slime as a wet film on the ground, while the model has slime (slimeViewHelp, ADR 0055,
   * decision 8). Display only.
   */
  showSlime: boolean;
  /**
   * The view draws a skirt around young ground, a thin clear veil below the tube, while the model has slime
   * (frontViewHelp, ADR 0060). Display only.
   */
  showFront: boolean;
  strains: Strain[];
}

export const PALETTE = ['#f2c14e', '#3fc1c9', '#f25f5c', '#9b7fe6'];

export function defaultStrain(index: number, count = MAX_STRAINS): Strain {
  return {
    color: PALETTE[index % PALETTE.length] ?? '#ffffff',
    share: 1,
    sensorAngle: 22.5,
    sensorOffset: 9,
    sensorAdd: 0,
    rotationAngle: 45,
    stepSize: 1,
    stepAdd: 0,
    thickTrail: 40,
    lookAhead: 0,
    stepNoise: 0,
    deposit: 5,
    crowdLimit: 0,
    decay: 0.1,
    randomTurn: 0,
    food: 1,
    light: 1,
    attraction: Array.from({ length: count }, (_, j) => (j === index ? 1 : -1)),
  };
}

/**
 * The settings of a strain that act only where agents share cells (sharesCells()): the reach and the step on thick
 * trail, the uneven steps and the limit of a crowd (ADR 0109). The Jones model has none of them (asJones()).
 */
export const SHARED_CELL_KEYS = [
  'sensorAdd',
  'stepAdd',
  'thickTrail',
  'lookAhead',
  'stepNoise',
  'crowdLimit',
] as const satisfies readonly StrainKey[];

/** Whether agents share cells under the rules of the extended model: the gate of the settings in SHARED_CELL_KEYS. */
export const sharesCells = (s: Pick<Settings, 'model' | 'collisions'>) => s.model === 'extended' && !s.collisions;

/** The three models that the app offers (ADR 0138). A link and the engine know only the two of `model`. */
export const RULE_SETS = [...MODELS, 'joined'] as const;
export type RuleSet = (typeof RULE_SETS)[number];

/** The model that settings run: the joined one is the extended model with the joined rules on (ADR 0133, ADR 0138). */
export const ruleSet = (s: Settings): RuleSet => (joinedOn(s) ? 'joined' : s.model);

/** The names of the models in the panel (ADR 0138). */
export const RULE_SET_NAME: Record<RuleSet, string> = { joined: 'Slime mold', extended: 'Extended', jones: 'Jones' };

/**
 * The joined model (ADR 0133, ADR 0134, ADR 0138): the scene Living dish and the versions on Slime mold (toJoined(), derive.ts) read
 * this one table.
 * - `fixed`: what the model fixes. The panel offers no control for it under Slime mold.
 * - `start`: the values that the runs of the model chose. The panel shows a slider for each.
 * - `side`: the long side of the grid of those runs, for the Supply reach on another grid (reachOn()).
 * - `agent`: the behaviour of a strain. The scene Closed rim has it too (ADR 0110), so a change here changes that scene.
 */
export const JOINED_MODEL = {
  fixed: {
    collisions: false,
    growth: false,
    territory: false,
    stepOrder: 'move-first',
    diffusion: 1,
    trailSaturation: 0,
    shrink: 0,
    coveredFood: false,
    flow: true,
    flowEdges: 8,
    flowBase: 0.02,
    flowFull: 1,
  },
  start: {
    density: 1.2,
    capacity: 1.68,
    foodStrength: 0.03,
    scentDecay: 0.1,
    flowStrength: 24,
    supplyReach: 2200,
    trailGrowth: 0.01,
    slimeLife: 144,
    slimeRepels: 0.08,
  },
  side: 896,
  agent: {
    sensorAngle: 37,
    rotationAngle: 35,
    randomTurn: 0.06,
    sensorOffset: 1,
    sensorAdd: 30,
    stepSize: 0.3,
    stepAdd: 4.7,
    thickTrail: 30,
    lookAhead: 5,
    stepNoise: 0.7,
    crowdLimit: 64,
    decay: 0.3,
    deposit: 5,
  },
} as const satisfies { fixed: Partial<Settings>; start: Partial<Settings>; side: number; agent: Partial<Strain> };

/**
 * The look of the scenes Closed rim and Living dish (ADR 0113): in clear gel the thick tubes and the crown stand out from the thin sheet around them, and
 * the net in the holes is open. A weak bloom keeps the holes dark in the glow. The finest lines of the net show as lines
 * and not as little balls, and the tubes look round (ADR 0116).
 */
export const RIM_LOOK = { clearGel: 1, fineTraces: 1, relief: 1, bloom: 0.3 };

/**
 * The view of the joined model. The picture does not show the slime: its film turns the holes grey (ADR 0110). Nor does it
 * colour the tubes by their flow.
 */
export const JOINED_LOOK = {
  ...RIM_LOOK,
  showSlime: false,
  showTubes: false,
  speed: 60,
} as const satisfies Partial<Settings>;

/** The cells on the long side of the grid, or of its lattice. */
export const longSide = ({ lattice, resolution }: Pick<Settings, 'lattice' | 'resolution'>) =>
  lattice ? Math.max(...lattice) : resolution;

/**
 * A Supply reach that was chosen for a grid of `from` cells on the long side, on a grid of `to` cells: the ways of a plan
 * get longer in cells with the grid (ADR 0132, ADR 0133).
 */
export function reachOn(reach: number, from: number, to: number): number {
  const { min, max, step } = globalSpec.supplyReach;
  return Math.min(max, Math.max(min + step, Math.ceil((reach * to) / from / step) * step));
}

/**
 * The names of the rules that Slime mold fixes and that these settings hold in another way. A link from before the three
 * choices can hold them, and it keeps them (ADR 0136). The panel names them, as it shows no control for them. The
 * neighbours and the base conductance of the flow are not here: Slime mold has its own and reads no setting (ADR 0143).
 */
export function offJoined(s: Settings): string[] {
  const { fixed } = JOINED_MODEL;
  const names = [
    [s.stepOrder !== fixed.stepOrder, stepOrderHelp.label],
    [s.diffusion !== fixed.diffusion, globalSpec.diffusion.label],
    [s.trailSaturation !== fixed.trailSaturation, globalSpec.trailSaturation.label],
    [s.shrink !== fixed.shrink, globalSpec.shrink.label],
    [s.coveredFood !== fixed.coveredFood, coveredFoodHelp.label],
    [s.flowFull !== fixed.flowFull, globalSpec.flowFull.label],
  ] as const;
  return ruleSet(s) === 'joined' ? names.flatMap(([off, name]) => (off ? [name] : [])) : [];
}

type Shared = Pick<Settings, 'model' | 'collisions' | 'strains'>;
const someStrain = (s: Shared, test: (st: Strain) => boolean) =>
  sharesCells(s) && s.strains.slice(0, MAX_STRAINS).some(test);

/** Whether the agent passes run the rules of thick trail and of the uneven steps: built with THICK then. */
export const thickOn = (s: Shared) => someStrain(s, (st) => st.sensorAdd > 0 || st.stepAdd > 0 || st.stepNoise > 0);

/** Whether the deposit of a crowd has a limit: the diffusion is built with CROWD then. A limit below 1 is off. */
export const crowdOn = (s: Shared) => someStrain(s, (st) => st.crowdLimit >= 1);

/**
 * Extra sensor distance and Extra step as the engine runs them: the sensors lie at most 64 cells away and a step is
 * at most 8 cells long, the limits of Sensor distance and Step size. The settings keep the values that the user set,
 * so a move of Sensor distance up and back does not lose the extra. Whatever shows or uses a sum takes it from here.
 */
export function thickAdds(st: Pick<Strain, 'sensorOffset' | 'sensorAdd' | 'stepSize' | 'stepAdd'>) {
  const room = (add: number, base: number, max: number) => Math.max(0, Math.min(add, max - base));
  return {
    sensor: room(st.sensorAdd, st.sensorOffset, strainSpec.sensorOffset.max),
    step: room(st.stepAdd, st.stepSize, strainSpec.stepSize.max),
  };
}

/**
 * A strain for slot `index` with the numbers of `base` (strain A of the scene) and the color of its slot.
 * It weighs its own trail as `base` weighs its own, and every other trail as `base` weighs the trail in
 * slot `index`. The other strains keep the weight their rows already hold for slot `index`: in Fogleman's
 * scenes each strain flees all others with its own factor, so there the new strain and the others can flee
 * each other with different weights. The defaults of defaultStrain() are Jones' values without the
 * one-agent-per-cell rule, which contract into a few lines.
 */
export function strainLike(base: Strain, index: number): Strain {
  const self = base.attraction[0] ?? 1;
  const other = base.attraction[index] ?? -1;
  return {
    ...base,
    color: PALETTE[index % PALETTE.length] ?? '#ffffff',
    attraction: Array.from({ length: MAX_STRAINS }, (_, j) => (j === index ? self : other)),
  };
}

export function defaultSettings(): Settings {
  return {
    seed: 1,
    resolution: 1536,
    lattice: null,
    layout: 'mixed',
    boundary: 'wrap',
    collisions: false,
    model: 'extended',
    coveredFood: false,
    growth: false,
    stepOrder: 'sense-first',
    flow: false,
    lightShuts: false,
    flowEdges: 4,
    territory: false,
    style: 'gel',
    gelColor: 'mild',
    showScent: false,
    showTubes: true,
    showSlime: true,
    showFront: true,
    density: 1,
    diffusion: 1,
    meanWindow: 3,
    foodStrength: 0.05,
    lightStrength: 0.05,
    electrodeStrength: 1,
    lightGrowth: 1,
    scentDecay: 0.1,
    // Adamatzky and Jones 2010 (arXiv:0912.3967): each pixel of a food area releases 0.001 of its projection while a
    // particle lies in the 3 × 3 neighbourhood around it, as this app checks each food cell (ADR 0022).
    coveredFoodFactor: 0.001,
    trailSaturation: 0,
    shrink: 0,
    // 0: as many as Agents per cell (capacityOf()), so the buffer holds the start population and no more.
    capacity: 0,
    // Jones 2011 (Nat. Comput. 10: 1345, Sec. 5.1): both tests every 3 steps; divide with 1 to 10 agents in the
    // 9 × 9 window, survive with 0 to 20 in the 5 × 5 window. Off until `growth` is on.
    growthEvery: 3,
    growthWindow: 9,
    growthMin: 1,
    growthMax: 10,
    shrinkEvery: 3,
    shrinkWindow: 5,
    shrinkMin: 0,
    shrinkMax: 20,
    // 6 days (ADR 0055): the time of the mark of starved ground of ADR 0054.
    slimeLife: 144,
    // Tero et al. 2010 use I0 = 2 per tube (Fig. 4); a tube of this app is about 4 cells wide (ADR 0029).
    flowStrength: 8,
    // The base conductance of ADR 0029 (engine/flow.ts FLOW.base; ADR 0086).
    flowBase: 0.02,
    // The full level of ADR 0029 (engine/flow.ts FLOW.trailFull), and no supply from the foods (ADR 0132).
    flowFull: 1,
    supplyReach: 0,
    // No joined rules of the body (ADR 0133), and slime that repels nothing (ADR 0134).
    trailGrowth: 0,
    slimeRepels: 0,
    // The crown of ADR 0065, decision 6: provisional until the scenes take the rules of stage 4 up (ADR 0070).
    drift: 1.5,
    // The sinks take 2 · I0 together (ADR 0065, decision 1; ADR 0086).
    frontFlux: 1,
    // A sink on slime has the weight 0.025, the owner's decision of 2026-11-19 (ADR 0065, decision 5), and ground
    // without slime counts within 6 steps (ADR 0067, decision 10; ADR 0088).
    slimeWeight: 0.025,
    freshReach: 6,
    speed: 120,
    exposure: 0,
    bloom: 1,
    // The looks of ADR 0113 at the values that draw the picture of before them.
    balance: 0,
    gelDepth: 1,
    clearGel: 0,
    fineTraces: 0,
    relief: 0,
    strains: [defaultStrain(0)],
  };
}

const clamp = (v: number, s: Spec) => Math.min(s.max, Math.max(s.min, v));

/** Decimals of a spec's step: 0.05 gives 2. */
const stepDecimals = (s: Spec) => Math.min(5, Math.max(0, -Math.floor(Math.log10(s.step))));

/**
 * A value as a slider or its number field takes it. A log range spans orders of magnitude, so it keeps 3
 * significant digits: its step of 0.01 would turn a density of 0.012 into 0.01. A linear range snaps to its step,
 * counted from its minimum when the minimum is off the steps: a window of 3 to 15 cells in steps of 2 stays odd.
 */
export function snap(v: number, s: Spec): number {
  const base = Number.isInteger(s.min / s.step) ? 0 : s.min;
  const r = s.log
    ? Number(v.toPrecision(3))
    : Number((base + Math.round((v - base) / s.step) * s.step).toFixed(stepDecimals(s)));
  return clamp(r, s);
}

/** A value as the number field shows it: 3 significant digits on a log range, the step's decimals otherwise. */
export function fieldText(v: number, s: Spec): string {
  return s.log ? String(Number(v.toPrecision(3))) : v.toFixed(stepDecimals(s));
}

const num = (v: unknown, fallback: number, s: Spec) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, s) : fallback;
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T =>
  list.includes(v as T) ? (v as T) : fallback;
const obj = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** The settings of growth and shrinkage that are whole numbers: the test intervals and the count limits. */
const GROWTH_COUNTS = ['growthEvery', 'growthMin', 'growthMax', 'shrinkEvery', 'shrinkMin', 'shrinkMax'] as const;

/** The kinds of edit that a shared link's food, light and walls hold (kindsOf() in link.ts). */
export type Drawn = ReadonlySet<EnvTool>;

/**
 * The mark `rules` that a shared link holds beside its settings (encodeSettings() in url.ts): the number of the
 * newest ADR that changed what the settings of a link mean. A link without the mark was made before ADR 0044, when
 * drawn light had no effect in the Jones model (sanitize()).
 */
export const LINK_RULES = 44;

/**
 * Builds valid Settings from untrusted input (the URL). Only known keys are read,
 * numbers are clamped to their spec, everything else falls back to the default. `drawn`: what the link's drawing
 * holds, which decides the model of a link made before the model switch (runsAsJones()), and the repellent of a Jones
 * link made before ADR 0044. `order`: the step order of a link that names none, the one of its scene (stepOrderOf()).
 */
export function sanitize(input: unknown, drawn: Drawn = new Set(), order: StepOrder = 'sense-first'): Settings {
  const raw = obj(input);
  const d = defaultSettings();
  const out = { ...d };
  for (const k of Object.keys(globalSpec) as GlobalKey[]) out[k] = num(raw[k], d[k], globalSpec[k]);
  out.diffusion = Math.round(out.diffusion);
  // A link from before the mean window holds none: it keeps the 3 × 3 mean (ADR 0046). The side is odd.
  out.meanWindow = snap(out.meanWindow, globalSpec.meanWindow);
  out.seed = typeof raw.seed === 'number' && Number.isInteger(raw.seed) ? raw.seed >>> 0 : d.seed;
  out.resolution = RESOLUTIONS.includes(raw.resolution as never) ? (raw.resolution as number) : d.resolution;
  // A link made before lattices holds none: it opens on the grid shaped like the screen that it was made on (ADR 0026).
  out.lattice = latticeOf(raw.lattice);
  out.layout = oneOf(raw.layout, LAYOUTS, d.layout);
  out.boundary = oneOf(raw.boundary, BOUNDARIES, d.boundary);
  out.style = oneOf(raw.style, STYLES, d.style);
  out.gelColor = oneOf(raw.gelColor, GEL_COLORS, d.gelColor);
  out.showScent = raw.showScent === true;
  // A link from before the picture of the tubes holds no switch for it: the picture is on, as for a new scene. It
  // changes no result (ADR 0034).
  out.showTubes = raw.showTubes !== false;
  // So with the film of the slime (ADR 0055, decision 8): a link from before it holds no switch for it, and the film
  // is on. It changes no result.
  out.showSlime = raw.showSlime !== false;
  // So with the skirt of the growth front (ADR 0060): on without a switch in the link. It changes no result.
  out.showFront = raw.showFront !== false;
  out.collisions = raw.collisions === true;
  // A link made before the model switch holds no model. That code ran every link with this app's additions, so the
  // link opens with the extended model, and with Jones' model only if that runs it as it was made (ADR 0022).
  const old = !MODELS.includes(raw.model as Model);
  out.model = old ? 'extended' : (raw.model as Model);
  // K is a whole number (its step): a tiny K such as 1e-300 would pick the saturating passes and pack as 0 in f32.
  out.trailSaturation = Math.round(out.trailSaturation);
  out.coveredFood = raw.coveredFood === true;
  // A link of the extended model holds Light stops growth only when it is not 0 (linkSettings() in url.ts). So a link
  // without it runs with 0: a link made before the rule runs as it was made, with growth that does not read light
  // (ADR 0050). A link of the Jones model gets the default back below (asJones() in constrain()).
  if (typeof raw.lightGrowth !== 'number') out.lightGrowth = 0;
  // So with Slime life time (ADR 0055, decision 10): a link without it, or with a value that is no number, has no
  // slime, and its starved ground keeps the time of ADR 0054, so the link runs as it was made. Whole hours, the step of
  // the setting: a time such as 1e-300 would be above 0 and give the mark of starved ground a share that f32 cannot
  // hold (engine/flow.ts recoverShare()).
  out.slimeLife = Number.isFinite(raw.slimeLife) ? Math.round(out.slimeLife) : 0;
  // Growth and shrinkage (ADR 0025): whole steps and counts, and windows of an odd side, so that the agent sits in the
  // middle of its window. A link without them keeps growth off.
  out.growth = raw.growth === true;
  for (const k of GROWTH_COUNTS) out[k] = Math.round(out[k]);
  for (const k of ['growthWindow', 'shrinkWindow'] as const) out[k] = snap(out[k], globalSpec[k]);
  // Capacity 0 stands for as many as Agents per cell (capacityOf()): a link keeps it 0, not the range's minimum.
  if (typeof raw.capacity !== 'number' || !(raw.capacity > 0)) out.capacity = 0;
  // A link from before the step orders holds none: the order of its scene, or sense first without a scene, the order of
  // the code before (ADR 0027).
  out.stepOrder = oneOf(raw.stepOrder, STEP_ORDERS, order);
  // A link from before the flow holds none: it stays off (ADR 0029).
  out.flow = raw.flow === true;
  // So with the neighbours of the flow (ADR 0086): a link without them runs with 4, as it was made.
  out.flowEdges = raw.flowEdges === 8 ? 8 : 4;
  // So with the two rules of ADR 0132: a link without them runs without them, and with the full level of a tube of
  // before. The reach is a whole number of cells: 1e-300 would be a supply that no cell passes on.
  out.lightShuts = raw.lightShuts === true;
  out.supplyReach = Math.round(out.supplyReach);
  // So with the rules of stage 4 (ADR 0068): a link without the setting runs without them, as it was made.
  out.territory = raw.territory === true;
  // The reach to fresh ground counts the steps of a path, a whole number (ADR 0088). A link without it, or without the
  // weight on slime, runs with the default, the constant of before.
  out.freshReach = Math.round(out.freshReach);

  const strains = Array.isArray(raw.strains) ? raw.strains.slice(0, MAX_STRAINS) : [];
  const n = Math.max(1, strains.length);
  out.strains = Array.from({ length: n }, (_, i) => {
    const s = obj(strains[i]);
    const def = defaultStrain(i);
    const st = { ...def };
    for (const k of Object.keys(strainSpec) as StrainKey[]) st[k] = num(s[k], def[k], strainSpec[k]);
    // Whole numbers, as K. A link without the settings of shared cells runs without their rules.
    st.thickTrail = Math.round(st.thickTrail);
    st.crowdLimit = Math.round(st.crowdLimit);
    st.color = typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color) ? s.color.toLowerCase() : def.color;
    const row = Array.isArray(s.attraction) ? s.attraction : [];
    st.attraction = def.attraction.map((v, j) => num(row[j], v, attractionSpec));
    return st;
  });
  if (old && runsAsJones(out, drawn)) out.model = 'jones';
  // A Jones link made before ADR 0044 ran its drawn light without an effect (ADR 0022, decision 8). The Jones model
  // now reads drawn light as a repellent source, so such a link opens with a repellent strength of 0 and runs as it
  // was made. A link made since holds the mark `rules`.
  const before44 = !(typeof raw.rules === 'number' && raw.rules >= LINK_RULES);
  if (out.model === 'jones' && before44 && drawn.has('light')) out.lightStrength = 0;
  return constrain(out);
}

/** A lattice from untrusted input: two whole numbers of cells from LATTICE_SIDE, else null. */
function latticeOf(v: unknown): Lattice | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const ok = v.every(
    (n) => Number.isInteger(n) && (n as number) >= LATTICE_SIDE.min && (n as number) <= LATTICE_SIDE.max,
  );
  return ok ? [v[0] as number, v[1] as number] : null;
}

/** Whether two lattices are the same; null for a grid shaped like the screen. */
export const sameLattice = (a: Lattice | null, b: Lattice | null) => a?.[0] === b?.[0] && a?.[1] === b?.[1];

/**
 * Whether the Jones model runs the settings of a link made before the model switch as that code ran them (owner rule of
 * 2026-11-11, ADR 0022, decision 24). That code ran every link with this app's additions, as the extended model at a
 * source factor of 1 does. The link must fit Jones' model (jonesFits()), and what Jones' model binds or leaves out must
 * have had no effect: food weighed as the strain's own trail with the strain's decay, no light with an effect, no trail
 * saturation, no flow in the tubes, which only the extended model has (ADR 0029), no rule of shared cells
 * (SHARED_CELL_KEYS), and no walls, because only the extended model's sensors check walls on their way. A link whose
 * light had an effect stays extended, as before ADR 0044: there its light keeps the weight and the scent decay that the
 * link holds.
 */
export function runsAsJones(s: Settings, drawn: Drawn = new Set()): boolean {
  const st = s.strains[0];
  if (!st || !jonesFits(s) || s.trailSaturation !== 0 || s.flow || drawn.has('wall')) return false;
  if (st.sensorAdd > 0 || st.stepAdd > 0 || st.stepNoise > 0 || st.crowdLimit > 0) return false;
  const food =
    !drawn.has('food') || s.foodStrength === 0 || (st.food === st.attraction[0] && s.scentDecay === st.decay);
  const light = !drawn.has('light') || s.lightStrength === 0 || st.light === 0;
  return food && light;
}

/**
 * Invariants between parameters, applied to URL input and to UI changes alike. A Jones model that holds a value Jones
 * does not have becomes the extended model (jonesFits()), and its other values are bound to Jones' (asJones()).
 */
export function constrain(s: Settings): Settings {
  const density = s.collisions ? Math.min(s.density, 1) : s.density; // one agent per cell at most
  const strains = s.strains.length > MAX_STRAINS ? s.strains.slice(0, MAX_STRAINS) : s.strains;
  // The window counts of growth and shrinkage assume one agent per cell (Jones 2011, Sec. 5.1).
  const growth = s.growth && s.collisions;
  const limits = growthLimits(s);
  const same = density === s.density && strains === s.strains && growth === s.growth && limits === undefined;
  const out = same ? s : { ...s, density, strains, growth, ...limits };
  if (out.model !== 'jones') return withReach(asExtended(out));
  return jonesFits(out) ? asJones(out) : withReach(asExtended({ ...out, model: 'extended' }));
}

/**
 * The joined rules need the supply (ADR 0143). A link that grows on the trail without a Supply reach gets the one of the
 * model for its grid: without it the link would run on Extended, where nothing grows.
 */
function withReach(s: Settings): Settings {
  if (!growsOnTrail(s) || joinedOn(s)) return s;
  return { ...s, supplyReach: reachOn(JOINED_MODEL.start.supplyReach, JOINED_MODEL.side, longSide(s)) };
}

/** The 3 × 3 mean window: the window of Jones 2010, and the only one of the extended model (ADR 0046). */
export const MEAN_WINDOW = 3;

/**
 * The side of the mean window that a step runs (ADR 0046): the setting in the Jones model, 3 in the extended model,
 * whatever the settings hold. Odd, from 3 to the largest side of the setting.
 */
export function meanWindowOf(s: Pick<Settings, 'model' | 'meanWindow'>): number {
  if (s.model !== 'jones') return MEAN_WINDOW;
  const { min, max } = globalSpec.meanWindow;
  const side = Math.min(max, Math.max(min, Math.round(s.meanWindow)));
  return side % 2 === 1 ? side : side - 1;
}

/**
 * The extended model's value of the setting that only the Jones model has (ADR 0046): the mean window returns to
 * 3 × 3, and a link holds none of it. Returns `s` itself when it holds that value already.
 */
function asExtended(s: Settings): Settings {
  return s.meanWindow === MEAN_WINDOW ? s : { ...s, meanWindow: MEAN_WINDOW };
}

/**
 * The limits of growth and shrinkage (ADR 0025, review of 2026-11-11), or undefined when the settings keep them: each
 * maximum from 1 to the cells of its window, and each minimum at most its maximum. Shrinkage maximum 0 or a minimum
 * above the maximum deletes every agent, and a growth maximum below 1 or below the minimum never divides one.
 */
function growthLimits(s: Settings) {
  const gMax = Math.min(Math.max(s.growthMax, 1), s.growthWindow ** 2);
  const sMax = Math.min(Math.max(s.shrinkMax, 1), s.shrinkWindow ** 2);
  const [gMin, sMin] = [Math.min(s.growthMin, gMax), Math.min(s.shrinkMin, sMax)];
  if (gMax === s.growthMax && sMax === s.shrinkMax && gMin === s.growthMin && sMin === s.shrinkMin) return undefined;
  return { growthMax: gMax, shrinkMax: sMax, growthMin: gMin, shrinkMin: sMin };
}

/**
 * The most agents per cell that the simulation holds, alive and dead (ADR 0025): Capacity, at least the start
 * population (Agents per cell), and at most one agent per cell with the rule. Capacity keeps the value the user set,
 * also while Agents per cell lies above it or the rule caps it: it acts again when they change back. 0 means as many
 * as Agents per cell.
 */
export const capacityOf = (s: Pick<Settings, 'capacity' | 'density' | 'collisions'>) =>
  Math.min(Math.max(s.capacity, s.density), s.collisions ? 1 : Infinity);

/**
 * Whether the settings fit Jones' model (owner decision 2026-11-11, ADR 0022): one strain that follows (+1) or flees
 * (−1) its own trail (Jones 2010, Sec. 3.5), one agent per cell (p. 133) and one mean per step (Table 1). Jones
 * has no other value for these settings, so the panel offers none in the Jones model. The window of that mean is a
 * setting of the Jones model (Mean window, ADR 0046).
 */
export function jonesFits(s: Settings): boolean {
  const self = s.strains[0]?.attraction[0];
  return s.strains.length === 1 && s.collisions && s.diffusion === 1 && (self === 1 || self === -1);
}

/**
 * The Jones model's values of the settings that are not Jones' own (ADR 0022). Food goes into his one trail map (Jones
 * 2010, p. 144): its scent decays with the strain's decay, and the strain weighs it as its own trail. A repellent
 * source goes into the same map with a value below 0 (Jones and Adamatzky 2015, Sec. 4.1; ADR 0044): the strain weighs
 * it as its own trail too, and its strength stays the user's. Jones' papers have neither trail saturation, nor a flow
 * in the tubes, nor light that stops growth, nor slime, nor a territory, nor the rules of shared cells
 * (SHARED_CELL_KEYS), so their values return to the defaults, and a link holds none of them. Returns `s` itself when it
 * holds these values already.
 */
function asJones(s: Settings): Settings {
  const d = defaultSettings();
  const st = s.strains[0];
  if (!st) return s;
  const self = st.attraction[0] ?? 1;
  // One population: a share means nothing for one strain, and the panel offers none in the Jones model.
  const plain = defaultStrain(0);
  const unshared = SHARED_CELL_KEYS.every((k) => st[k] === plain[k]);
  const strainOk = st.food === self && st.light === self && st.share === 1 && unshared;
  const bound = s.scentDecay === st.decay && s.trailSaturation === 0;
  // The flow in the tubes is this app's rule (ADR 0029): the Jones model never has it, and a link holds none of it.
  // Light stops growth is this app's rule too (ADR 0050): the Jones model packs none of it (packParams()).
  // So is the slime (ADR 0055): the Jones model has none, and packs a life time of 0 (engine/slime.ts slimeSteps()).
  // So are the rules of stage 4 (ADR 0068): they need the flow, and a link of the Jones model holds none of them, nor
  // their drift (ADR 0070), nor the flux of their front (ADR 0086), nor their weight on slime and reach to fresh ground
  // (ADR 0088). Nor the neighbours and the base conductance of the flow (ADR 0086), nor the full level of a tube, the
  // supply and the light that shuts the way (ADR 0132), nor the joined rules (ADR 0133) and slime that repels (ADR 0134).
  const slime = s.slimeWeight === d.slimeWeight && s.freshReach === d.freshReach;
  const stage4 = !s.territory && s.drift === d.drift && s.frontFlux === d.frontFlux && slime;
  const own = s.lightGrowth === d.lightGrowth && s.slimeLife === d.slimeLife && stage4;
  const flow = !s.flow && s.flowStrength === d.flowStrength && s.flowEdges === d.flowEdges && s.flowBase === d.flowBase;
  const supply = !s.lightShuts && s.flowFull === d.flowFull && s.supplyReach === d.supplyReach;
  const joined = s.trailGrowth === d.trailGrowth && s.slimeRepels === d.slimeRepels;
  const ok = strainOk && bound && flow && own && supply && joined;
  if (ok) return s;
  const strain = { ...st, food: self, light: self, share: 1 };
  for (const k of SHARED_CELL_KEYS) strain[k] = plain[k];
  return {
    ...s,
    scentDecay: st.decay,
    trailSaturation: 0,
    flow: false,
    flowEdges: d.flowEdges,
    flowBase: d.flowBase,
    flowFull: d.flowFull,
    supplyReach: d.supplyReach,
    trailGrowth: d.trailGrowth,
    slimeRepels: d.slimeRepels,
    lightShuts: false,
    territory: false,
    drift: d.drift,
    frontFlux: d.frontFlux,
    slimeWeight: d.slimeWeight,
    freshReach: d.freshReach,
    flowStrength: d.flowStrength,
    lightGrowth: d.lightGrowth,
    slimeLife: d.slimeLife,
    strains: strainOk ? s.strains : [strain],
  };
}

/** Jones' population of his networks: 15 % of the cells hold an agent (Jones 2010, Fig. 4 and 5; Table 1, %p). */
export const JONES_DENSITY = 0.15;

/**
 * The settings with the rule of one agent per cell switched on (ADR 0063). With the rule, Agents per cell is the share
 * of the cells that hold an agent, 1 at most (constrain()). Settings without the rule that hold 1 agent per cell or
 * more would start with an agent in every cell: no cell is free, so no agent moves to another cell, and with growth
 * the first shrinkage test kills every agent but those at the rim. Such settings get Jones' population. A value below
 * 1 is a share of the cells with the rule too, and stays. Returns `s` itself when the rule is on already.
 */
export function withRule(s: Settings): Settings {
  if (s.collisions) return s;
  return { ...s, collisions: true, density: s.density >= 1 ? JONES_DENSITY : s.density };
}

/**
 * The settings as a browser runs them that cannot run one agent per cell (ADR 0008). A strain can hold rules of shared
 * cells that rest behind that rule (SHARED_CELL_KEYS). They go back to their defaults with it: otherwise they would act
 * in this browser alone, in a scene or a link that never ran them (ADR 0109). Settings without the rule keep theirs.
 */
export function withoutRule(s: Settings): Settings {
  if (!s.collisions) return constrain(s);
  const plain = defaultStrain(0);
  const strains = s.strains.map((st) => {
    const next = { ...st };
    for (const k of SHARED_CELL_KEYS) next[k] = plain[k];
    return next;
  });
  return constrain({ ...s, collisions: false, strains });
}

/**
 * The settings in Jones' model: strain A alone, which follows or flees its own trail with weight 1, one agent per
 * cell (withRule()), one mean per step, and the bound values of asJones(). derive.ts uses it for the version of a scene on Jones (ADR 0144).
 */
export function toJones(s: Settings): Settings {
  const st = s.strains[0] ?? defaultStrain(0);
  const self = (st.attraction[0] ?? 1) < 0 ? -1 : 1;
  const attraction = st.attraction.map((v, j) => (j === 0 ? self : v));
  return constrain({ ...withRule(s), model: 'jones', diffusion: 1, strains: [{ ...st, attraction }] });
}

/**
 * The settings in the joined model (ADR 0138): its rules and its values (JOINED_MODEL), and its agent in every strain. A
 * strain keeps its color, its share of the agents and its weights on the other strains, and it follows its own trail.
 * A scene without settings for the model gets them from derive.ts, which uses it (ADR 0144).
 */
export function toJoined(s: Settings): Settings {
  const { fixed, start, side, agent } = JOINED_MODEL;
  const { food, light } = defaultStrain(0);
  const strains = s.strains.map((st, i) => {
    const attraction = st.attraction.map((v, j) => (j === i ? 1 : v));
    return { ...st, ...agent, food, light, attraction };
  });
  const supplyReach = reachOn(start.supplyReach, side, longSide(s));
  return constrain({ ...s, ...fixed, ...start, model: 'extended', supplyReach, strains });
}
