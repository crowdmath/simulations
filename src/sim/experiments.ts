import { STRATEGIES, type Strategy, type WorldConfig } from './types';
import { runSimulation } from './world';

export interface Scenario {
  readonly id: string;
  readonly title: string;
  readonly config: Omit<WorldConfig, 'seed'>;
}

export interface ScenarioSummary {
  readonly id: string;
  readonly title: string;
  readonly runs: number;
  readonly extinctRuns: number;
  /** Median generation of extinction among extinct runs, or null. */
  readonly medianExtinctAt: number | null;
  /** Mean final population among surviving runs, or null if none survived. */
  readonly meanSurvivorPopulation: number | null;
  /** Mean final help rate among surviving runs, or null if none survived. */
  readonly meanSurvivorHelpRate: number | null;
  /** Mean share of each strategy at the end among surviving runs, or null if none survived. */
  readonly meanSurvivorShare: Readonly<Record<Strategy, number>> | null;
}

const DEFAULTS: Omit<WorldConfig, 'seed'> = {
  generations: 400,
  capacity: 400,
  initial: {},
  ticksPerGeneration: 50,
  benefit: 3,
  cost: 1,
  livingCost: 1,
  noise: 0,
  pairStickiness: 0,
  vigilanceCost: 0,
  lyingCost: 0,
  mutationRate: 0,
  mutationPool: [],
  introductions: [],
};

const NOISE = 0.05;
const VIGILANCE = 0.1;
const RARE = 0.002;
const LASTING = 0.95;

export const EP001_SCENARIOS: readonly Scenario[] = [
  {
    id: '1-kind-only',
    title: 'Kind village, one cheat arrives',
    config: { ...DEFAULTS, initial: { kind: 400 }, introductions: [{ generation: 20, strategy: 'cheat', count: 1 }] },
  },
  {
    id: '2a-retaliators',
    title: 'Retaliators, cheats arrive, no mistakes',
    config: {
      ...DEFAULTS,
      initial: { retaliator: 400 },
      pairStickiness: LASTING,
      introductions: [{ generation: 20, strategy: 'cheat', count: 20 }],
    },
  },
  {
    id: '2b-retaliators-noise',
    title: 'Retaliators with mistakes',
    config: { ...DEFAULTS, initial: { retaliator: 400 }, pairStickiness: LASTING, noise: NOISE },
  },
  {
    id: '2c-retaliators-noise-cheats',
    title: 'Retaliators with mistakes, cheats arrive',
    config: {
      ...DEFAULTS,
      initial: { retaliator: 400 },
      pairStickiness: LASTING,
      noise: NOISE,
      introductions: [{ generation: 20, strategy: 'cheat', count: 20 }],
    },
  },
  {
    id: '3a-judges',
    title: 'Judges with mistakes, cheats arrive',
    config: {
      ...DEFAULTS,
      initial: { judge: 400 },
      noise: NOISE,
      introductions: [{ generation: 20, strategy: 'cheat', count: 20 }],
    },
  },
  {
    id: '3b-judges-liars',
    title: 'Judges, liars appear by mutation',
    config: {
      ...DEFAULTS,
      initial: { judge: 400 },
      noise: NOISE,
      lyingCost: 0.2,
      mutationRate: RARE,
      mutationPool: ['liar'],
    },
  },
  {
    id: '4-leavers',
    title: 'Leavers, cheats and liars appear by mutation',
    config: {
      ...DEFAULTS,
      initial: { leaver: 400 },
      pairStickiness: 1,
      noise: NOISE,
      vigilanceCost: VIGILANCE,
      lyingCost: 0.2,
      mutationRate: RARE,
      mutationPool: ['cheat', 'liar'],
    },
  },
  {
    id: '5a-peace-early-cheat',
    title: 'Leavers, one cheat arrives early',
    config: {
      ...DEFAULTS,
      initial: { leaver: 400 },
      pairStickiness: 1,
      noise: NOISE,
      vigilanceCost: VIGILANCE,
      mutationRate: RARE,
      mutationPool: ['kind'],
      introductions: [{ generation: 5, strategy: 'cheat', count: 1 }],
    },
  },
  {
    id: '5b-peace-late-cheat',
    title: 'Leavers, long peace, then one cheat',
    config: {
      ...DEFAULTS,
      generations: 800,
      initial: { leaver: 400 },
      pairStickiness: 1,
      noise: NOISE,
      vigilanceCost: VIGILANCE,
      mutationRate: RARE,
      mutationPool: ['kind'],
      introductions: [{ generation: 400, strategy: 'cheat', count: 1 }],
    },
  },
];

const mean = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;

const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] as number;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] as number) + upper) / 2;
};

export function summarize(scenario: Scenario, seeds: readonly number[]): ScenarioSummary {
  const results = seeds.map((seed) => runSimulation({ ...scenario.config, seed }));
  const finals = results.map((result) => result.history[result.history.length - 1]!);
  const extinctAt = results.flatMap((result) => (result.extinctAt === null ? [] : [result.extinctAt]));
  const survivors = finals.filter((record) => record.population > 0);

  const meanSurvivorShare =
    survivors.length === 0
      ? null
      : (Object.fromEntries(
          STRATEGIES.map((strategy) => [
            strategy,
            mean(survivors.map((record) => record.counts[strategy] / record.population)) ?? 0,
          ]),
        ) as Record<Strategy, number>);

  return {
    id: scenario.id,
    title: scenario.title,
    runs: seeds.length,
    extinctRuns: extinctAt.length,
    medianExtinctAt: median(extinctAt),
    meanSurvivorPopulation: mean(survivors.map((record) => record.population)),
    meanSurvivorHelpRate: mean(survivors.map((record) => record.helpRate)),
    meanSurvivorShare,
  };
}

export function toMarkdown(summaries: readonly ScenarioSummary[]): string {
  const header =
    '| scenario | extinct | median extinct gen | survivor population | survivor help rate | survivor shares |\n|---|---|---|---|---|---|';
  const rows = summaries.map((summary) => {
    const share = summary.meanSurvivorShare;
    const shares = share
      ? STRATEGIES.filter((strategy) => share[strategy] >= 0.005)
          .map((strategy) => `${strategy} ${(share[strategy] * 100).toFixed(0)}%`)
          .join(', ')
      : '-';
    return `| ${summary.id} ${summary.title} | ${summary.extinctRuns}/${summary.runs} | ${summary.medianExtinctAt ?? '-'} | ${summary.meanSurvivorPopulation?.toFixed(0) ?? '-'} | ${summary.meanSurvivorHelpRate?.toFixed(2) ?? '-'} | ${shares} |`;
  });
  return [header, ...rows].join('\n');
}
