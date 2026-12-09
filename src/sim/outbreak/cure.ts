import { OUTBREAK_DEFAULTS } from './experiments';
import { BEHAVIORS, type Behavior, type OutbreakConfig } from './types';
import { firstZombieOrigins, runOutbreak, traceOutbreak } from './world';

/** Episode 3: a zombie is the person it was again after some days. */
export interface CureScenario {
  readonly id: string;
  readonly town: string;
  /** Days from turning to recovery. 0: no cure. */
  readonly cureDays: number;
  readonly config: Omit<OutbreakConfig, 'seed'>;
}

export interface CureSummary {
  readonly id: string;
  readonly town: string;
  readonly cureDays: number;
  readonly runs: number;
  /** Runs that ended with no zombies and nobody bitten. */
  readonly clearedRuns: number;
  /** Mean day the town was clear, over the cleared runs. Null if none cleared. */
  readonly meanClearDay: number | null;
  /** Shares of all residents (the first zombies included) on the last day, over all runs. */
  readonly healthy: number;
  readonly zombies: number;
  readonly dead: number;
  /** Healthy at the end divided by the number who started with that plan (the first zombies included). */
  readonly healthyByPlan: Readonly<Record<Behavior, number | null>>;
}

const TOWN = 200;
const HALF = TOWN / 2;
const QUARTER = TOWN / BEHAVIORS.length;
const TICKS_PER_DAY = OUTBREAK_DEFAULTS.ticksPerDay;

export const EP003_CURE_DAYS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 14] as const;

export const EP003_TOWNS: Readonly<Record<string, OutbreakConfig['humans']>> = {
  'all-run': { run: TOWN },
  'all-hide': { hide: TOWN },
  'all-gather': { gather: TOWN },
  'all-fight': { fight: TOWN },
  mixed: { run: QUARTER, hide: QUARTER, gather: QUARTER, fight: QUARTER },
  'half-fight': { run: HALF, fight: HALF },
};

export const cureScenario = (town: string, cureDays: number, patch: Partial<Omit<OutbreakConfig, 'seed'>> = {}): CureScenario => {
  const humans = EP003_TOWNS[town];
  if (!humans) throw new Error(`unknown town: ${town}`);
  return {
    id: `${town}-cure-${cureDays}`,
    town,
    cureDays,
    config: { ...OUTBREAK_DEFAULTS, humans, recoveryTicks: cureDays * TICKS_PER_DAY, ...patch },
  };
};

export const EP003_SCENARIOS: readonly CureScenario[] = Object.keys(EP003_TOWNS).flatMap((town) =>
  EP003_CURE_DAYS.map((cureDays) => cureScenario(town, cureDays)),
);

type Patch = Partial<Omit<OutbreakConfig, 'seed'>>;
const MANY_FIRST_ZOMBIES = 20;

/** One setting changed at a time, to see whether the findings of episode 3 depend on it. */
const VARIATIONS: readonly (readonly [string, string, Patch])[] = [
  ['base', 'As in the episode', {}],
  ['same-speed', 'Humans as fast as zombies', { humanSpeed: OUTBREAK_DEFAULTS.zombieSpeed }],
  ['short-sight', 'Everybody sees half as far', { humanSight: 6, zombieSight: 6 }],
  ['long-sight', 'Everybody sees twice as far', { humanSight: 24, zombieSight: 24 }],
  ['open-field', 'No buildings', { buildings: [] }],
  ['many-zombies', `${MANY_FIRST_ZOMBIES} zombies at the start`, { initialZombies: MANY_FIRST_ZOMBIES }],
  ['incubation', 'Bites take a day to show', { incubationTicks: TICKS_PER_DAY }],
];
const ROBUSTNESS_TOWNS = ['all-run', 'all-fight', 'mixed'] as const;
export const EP003_FAST_CURE = 3;
export const EP003_SLOW_CURE = 10;

export interface CureVariation extends CureScenario {
  readonly variation: string;
  readonly title: string;
}

export const EP003_ROBUSTNESS: readonly CureVariation[] = VARIATIONS.flatMap(([variation, title, patch]) =>
  ROBUSTNESS_TOWNS.flatMap((town) =>
    [EP003_FAST_CURE, EP003_SLOW_CURE].map((cureDays): CureVariation => {
      const scenario = cureScenario(town, cureDays, patch);
      return { ...scenario, id: `${variation}-${scenario.id}`, variation, title };
    }),
  ),
);

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** How many of the first zombies followed each plan: the same even spread the model uses. */
export function firstZombiesByPlan(config: Omit<OutbreakConfig, 'seed'>): Readonly<Record<Behavior, number>> {
  const origins = firstZombieOrigins(config);
  const count = (behavior: Behavior): number => origins.filter((origin) => origin === behavior).length;
  return { run: count('run'), hide: count('hide'), gather: count('gather'), fight: count('fight') };
}

export function summarizeCure(scenario: CureScenario, seeds: readonly number[]): CureSummary {
  const results = seeds.map((seed) => runOutbreak({ ...scenario.config, seed }));
  const finals = results.map((result) => result.history[result.history.length - 1]!);
  const cleared = results.filter((result) => result.outcome === 'contained');
  const firstZombies = firstZombiesByPlan(scenario.config);
  const started = (behavior: Behavior): number => (scenario.config.humans[behavior] ?? 0) + firstZombies[behavior];
  const residents = sum(BEHAVIORS.map(started)) * seeds.length;
  const share = (count: number): number => (residents === 0 ? 0 : count / residents);
  const healthyOf = (behavior: Behavior): number => sum(finals.map((final) => final.healthy[behavior]));
  const byPlan = (behavior: Behavior): number | null =>
    started(behavior) === 0 || seeds.length === 0 ? null : healthyOf(behavior) / (started(behavior) * seeds.length);
  return {
    id: scenario.id,
    town: scenario.town,
    cureDays: scenario.cureDays,
    runs: seeds.length,
    clearedRuns: cleared.length,
    meanClearDay: cleared.length === 0 ? null : sum(cleared.map((result) => result.endedOnDay)) / cleared.length,
    healthy: share(sum(BEHAVIORS.map(healthyOf))),
    zombies: share(sum(finals.map((final) => final.zombies))),
    dead: share(sum(finals.map((final) => final.dead))),
    healthyByPlan: { run: byPlan('run'), hide: byPlan('hide'), gather: byPlan('gather'), fight: byPlan('fight') },
  };
}

export interface BiteRate {
  readonly town: string;
  readonly cureDays: number;
  readonly runs: number;
  /** Longest a run may last. */
  readonly days: number;
  readonly bites: number;
  /** Days spent as a zombie, added up over all zombies and runs. */
  readonly zombieDays: number;
  /** Days one zombie takes, on average, to bite one person. Null if nobody was bitten. */
  readonly daysPerBite: number | null;
}

/** How many people are bitten, and how often one zombie bites, in runs of at most `days` days. */
export function biteRate(town: string, cureDays: number, days: number, seeds: readonly number[]): BiteRate {
  const scenario = cureScenario(town, cureDays, { days });
  const ticksPerDay = scenario.config.ticksPerDay;
  const counts = seeds.map((seed) => {
    const states = traceOutbreak({ ...scenario.config, seed });
    const steps = states.slice(1).map((state, index) => ({ before: states[index]!, after: state }));
    return {
      bites: sum(steps.map(({ before, after }) => after.humans.filter((human) => human.bittenAt === before.tick).length)),
      zombieDays: sum(steps.map(({ before }) => before.zombies.length)) / ticksPerDay,
    };
  });
  const bites = sum(counts.map((count) => count.bites));
  const zombieDays = sum(counts.map((count) => count.zombieDays));
  return { town, cureDays, runs: seeds.length, days, bites, zombieDays, daysPerBite: bites === 0 ? null : zombieDays / bites };
}

const percent = (value: number | null): string => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

export function cureMarkdown(summaries: readonly CureSummary[]): string {
  const header = [
    '| Town | Cure (days) | Runs | Cleared | Mean clear day | Healthy | Zombies | Dead | Run | Hide | Gather | Fight |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  const rows = summaries.map((summary) =>
    [
      '',
      summary.town,
      summary.cureDays === 0 ? 'none' : summary.cureDays,
      summary.runs,
      summary.clearedRuns,
      summary.meanClearDay === null ? '—' : summary.meanClearDay.toFixed(1),
      percent(summary.healthy),
      percent(summary.zombies),
      percent(summary.dead),
      ...BEHAVIORS.map((behavior) => percent(summary.healthyByPlan[behavior])),
      '',
    ].join(' | ').trim(),
  );
  return [...header, ...rows].join('\n');
}
