import { BEHAVIORS, type Behavior, type OutbreakConfig } from './types';
import { EP002_BUILDINGS } from './town';
import { runOutbreak } from './world';

export interface OutbreakScenario {
  readonly id: string;
  readonly title: string;
  readonly config: Omit<OutbreakConfig, 'seed'>;
}

export interface OutbreakSummary {
  readonly id: string;
  readonly title: string;
  readonly runs: number;
  readonly containedRuns: number;
  readonly overrunRuns: number;
  /** Mean day the run ended (one side gone, or the last day). */
  readonly meanEndDay: number;
  /** Healthy humans at the end divided by the starting number, over all runs. Null if none started. */
  readonly survival: Readonly<Record<Behavior, number | null>>;
  readonly overallSurvival: number;
}

export const OUTBREAK_DEFAULTS: Omit<OutbreakConfig, 'seed'> = {
  days: 100,
  ticksPerDay: 10,
  size: 100,
  buildings: EP002_BUILDINGS,
  zombieSpacing: 1,
  humans: {},
  initialZombies: 5,
  humanSpeed: 1.2,
  zombieSpeed: 1,
  humanSight: 12,
  zombieSight: 12,
  hiddenSight: 3,
  contactRadius: 1.5,
  supportRadius: 4,
  killChance: { run: 0.1, hide: 0.1, gather: 0.2, fight: 0.5 },
  supportBonus: 0.1,
  maxKillChance: 0.9,
  incubationTicks: 0,
  recoveryTicks: 0,
};

const TOWN = 200;
const QUARTER = TOWN / BEHAVIORS.length;
const ONE_DAY = OUTBREAK_DEFAULTS.ticksPerDay;
const SMALL_OUTBREAK = 5;
const LARGE_OUTBREAK = 20;
/** Fighters in a town where everybody else runs. */
const FIGHTER_COUNTS = [0, 10, 20, 40, 80, 120, 160] as const;

type Patch = Partial<Omit<OutbreakConfig, 'seed'>>;

const scenario = (id: string, title: string, patch: Patch): OutbreakScenario => ({
  id,
  title,
  config: { ...OUTBREAK_DEFAULTS, ...patch },
});

const MIXED = { run: QUARTER, hide: QUARTER, gather: QUARTER, fight: QUARTER };

const scenariosFor = (zombies: number): readonly OutbreakScenario[] => {
  const named = (id: string, title: string, patch: Patch): OutbreakScenario =>
    scenario(`z${zombies}-${id}`, `${title} (${zombies} zombies)`, { initialZombies: zombies, ...patch });
  return [
    named('mixed', 'Mixed town', { humans: MIXED }),
    ...BEHAVIORS.map((behavior) => named(`all-${behavior}`, `Everybody: ${behavior}`, { humans: { [behavior]: TOWN } })),
    ...FIGHTER_COUNTS.map((fighters) =>
      named(`fighters-${fighters}`, `${fighters} fighters, ${TOWN - fighters} runners`, {
        humans: { fight: fighters, run: TOWN - fighters },
      }),
    ),
    named('mixed-incubation', 'Mixed town, bites take a day to show', { humans: MIXED, incubationTicks: ONE_DAY }),
  ];
};

export const EP002_SCENARIOS: readonly OutbreakScenario[] = [
  ...scenariosFor(SMALL_OUTBREAK),
  ...scenariosFor(LARGE_OUTBREAK),
];

/** One setting changed at a time, to see whether the main findings depend on it. */
const VARIATIONS: readonly (readonly [string, string, Patch])[] = [
  ['base', 'As in the episode', {}],
  ['slow-humans', 'Humans as fast as zombies', { humanSpeed: OUTBREAK_DEFAULTS.zombieSpeed }],
  ['fast-humans', 'Humans 1.5x as fast', { humanSpeed: 1.5 }],
  ['short-sight', 'Everybody sees half as far', { humanSight: 6, zombieSight: 6 }],
  ['long-sight', 'Everybody sees twice as far', { humanSight: 24, zombieSight: 24 }],
  ['weak-fighters', 'Fighters win 30% alone', { killChance: { ...OUTBREAK_DEFAULTS.killChance, fight: 0.3 } }],
  ['strong-fighters', 'Fighters win 70% alone', { killChance: { ...OUTBREAK_DEFAULTS.killChance, fight: 0.7 } }],
  ['no-help', 'Helpers add nothing', { supportBonus: 0 }],
  ['more-help', 'Helpers add twice as much', { supportBonus: 0.2 }],
  ['no-buildings', 'Open field', { buildings: [] }],
  ['incubation', 'Bites take a day to show', { incubationTicks: ONE_DAY }],
  ['long', '300 days', { days: 300 }],
];

const HALF = TOWN / 2;

export const EP002_ROBUSTNESS: readonly OutbreakScenario[] = VARIATIONS.flatMap(([id, title, patch]) => [
  scenario(`${id}-mixed`, `${title}: mixed town`, { humans: MIXED, ...patch }),
  scenario(`${id}-all-run`, `${title}: everybody runs`, { humans: { run: TOWN }, ...patch }),
  scenario(`${id}-half-fight`, `${title}: ${HALF} fighters, ${HALF} runners`, {
    humans: { fight: HALF, run: HALF },
    ...patch,
  }),
]);

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

export function summarizeOutbreak(scenarioToRun: OutbreakScenario, seeds: readonly number[]): OutbreakSummary {
  const results = seeds.map((seed) => runOutbreak({ ...scenarioToRun.config, seed }));
  const finals = results.map((result) => result.history[result.history.length - 1]!);
  const started = (behavior: Behavior): number => (scenarioToRun.config.humans[behavior] ?? 0) * seeds.length;
  const survived = (behavior: Behavior): number => sum(finals.map((final) => final.healthy[behavior]));
  const rate = (behavior: Behavior): number | null =>
    started(behavior) === 0 ? null : survived(behavior) / started(behavior);
  const totalStarted = sum(BEHAVIORS.map(started));
  return {
    id: scenarioToRun.id,
    title: scenarioToRun.title,
    runs: seeds.length,
    containedRuns: results.filter((result) => result.outcome === 'contained').length,
    overrunRuns: results.filter((result) => result.outcome === 'overrun').length,
    meanEndDay: seeds.length === 0 ? 0 : sum(results.map((result) => result.endedOnDay)) / seeds.length,
    survival: { run: rate('run'), hide: rate('hide'), gather: rate('gather'), fight: rate('fight') },
    overallSurvival: totalStarted === 0 ? 0 : sum(BEHAVIORS.map(survived)) / totalStarted,
  };
}

const percent = (value: number | null): string => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

export function outbreakMarkdown(summaries: readonly OutbreakSummary[]): string {
  const header = [
    '| Scenario | Runs | Contained | Overrun | Mean end day | Run | Hide | Gather | Fight | All |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  const rows = summaries.map((summary) =>
    [
      '',
      summary.title,
      summary.runs,
      summary.containedRuns,
      summary.overrunRuns,
      summary.meanEndDay.toFixed(1),
      ...BEHAVIORS.map((behavior) => percent(summary.survival[behavior])),
      percent(summary.overallSurvival),
      '',
    ].join(' | ').trim(),
  );
  return [...header, ...rows].join('\n');
}
