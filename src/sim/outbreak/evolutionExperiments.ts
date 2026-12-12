import { OUTBREAK_DEFAULTS } from './experiments';
import type { TownRules, WorldConfig } from './evolution';
import type { Mix } from './imitation';
import { BEHAVIORS } from './types';

export interface WorldScenario {
  readonly id: string;
  readonly title: string;
  readonly config: WorldConfig;
}

const TOWN = 200;
const QUARTER = TOWN / 4;
const MIXED: Mix = { run: QUARTER, hide: QUARTER, gather: QUARTER, fight: QUARTER };
/** One child in a hundred is born with a plan of its own. */
const MUTATION = 0.01;
const ONE_DAY = OUTBREAK_DEFAULTS.ticksPerDay;

const world = (id: string, title: string, patch: Partial<WorldConfig> = {}, town: Partial<TownRules> = {}): WorldScenario => ({
  id,
  title,
  config: {
    seed: 1,
    towns: 20,
    generations: 1000,
    mutationChance: MUTATION,
    start: MIXED,
    ...patch,
    town: { ...OUTBREAK_DEFAULTS, ...town },
  },
});

/** Towns with no neighbours: a town that loses everybody starts again with the people it had. */
const ALONE_SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const;

export const EP006_SCENARIOS: readonly WorldScenario[] = [
  world('world', '20 towns, 1,000 outbreaks each'),
  ...ALONE_SEEDS.map((seed) => world(`alone-${seed}`, `A town alone (${seed})`, { seed, towns: 1 })),
];

const SMALL = { towns: 12, generations: 300 } as const;
const HALF = QUARTER / 2;

/** One setting changed at a time, to see whether the findings depend on it. */
export const EP006_ROBUSTNESS: readonly WorldScenario[] = [
  world('base', 'As in the episode', SMALL),
  world('rare-mutation', '1 child in 500 picks a plan at random', { ...SMALL, mutationChance: 0.002 }),
  world('common-mutation', '1 child in 20 picks a plan at random', { ...SMALL, mutationChance: 0.05 }),
  world('small-town', 'Towns of 100', { ...SMALL, start: { run: HALF, hide: HALF, gather: HALF, fight: HALF } }),
  world('fighters-first', 'Every town starts with 200 fighters', { ...SMALL, start: { run: 0, hide: 0, gather: 0, fight: TOWN } }),
  world('many-zombies', '20 zombies', SMALL, { initialZombies: 20 }),
  world('incubation', 'Bites take a day to show', SMALL, { incubationTicks: ONE_DAY }),
  world('slow-humans', 'People as fast as zombies', SMALL, { humanSpeed: OUTBREAK_DEFAULTS.zombieSpeed }),
  world('fast-humans', 'People 1.5 times as fast', SMALL, { humanSpeed: 1.5 }),
  world('short-sight', 'Everybody sees half as far', SMALL, { humanSight: 6, zombieSight: 6 }),
  world('long-sight', 'Everybody sees twice as far', SMALL, { humanSight: 24, zombieSight: 24 }),
  world('strong-fighters', 'Fighters win 70% alone', SMALL, { killChance: { ...OUTBREAK_DEFAULTS.killChance, fight: 0.7 } }),
  world('no-help', 'Helpers add nothing', SMALL, { supportBonus: 0 }),
  world('more-help', 'Helpers add twice as much', SMALL, { supportBonus: 0.2 }),
  world('no-buildings', 'Open field', SMALL, { buildings: [] }),
];

/** Towns nobody evolved: every way to split 200 people over the four plans in steps of `step`. */
export function designedMixes(step: number, size: number = TOWN): readonly Mix[] {
  if (!Number.isInteger(step) || step <= 0 || size % step !== 0) throw new Error(`step must divide ${size}, got ${step}`);
  const mixes: Mix[] = [];
  for (let run = 0; run <= size; run += step) {
    for (let hide = 0; run + hide <= size; hide += step) {
      for (let gather = 0; run + hide + gather <= size; gather += step) {
        mixes.push({ run, hide, gather, fight: size - run - hide - gather });
      }
    }
  }
  return mixes;
}

/** Survivors by plan, from their places in the town: people stand plan by plan, in the order of BEHAVIORS. */
export function survivorsByPlan(humans: Mix, survivorIds: readonly number[]): Mix {
  let first = 0;
  const counts = BEHAVIORS.map((plan) => {
    const end = first + humans[plan];
    const count = survivorIds.filter((id) => id >= first && id < end).length;
    first = end;
    return [plan, count] as const;
  });
  return Object.fromEntries(counts) as unknown as Mix;
}

export const DESIGNED = { step: 40, runs: 100, seed: 1, town: OUTBREAK_DEFAULTS as TownRules } as const;
