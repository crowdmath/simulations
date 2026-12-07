import { EP001_SCENARIOS } from './experiments';
import type { SimulationResult, Strategy } from './types';
import { runSimulation } from './world';

/** How a leaver village fares when one cheat arrives after a given number of peaceful generations. */
export interface PeaceSweepCell {
  readonly vigilanceCost: number;
  readonly arrival: number;
  readonly runs: number;
  /** Runs that ended extinct after the cheat arrived in a living village. */
  readonly extinctRuns: number;
  /** Runs in which the village was already empty when the cheat arrived (not counted as extinct). */
  readonly diedBeforeArrival: number;
  /** Mean share of leavers in the village when the cheat arrives. */
  readonly meanLeaverShareAtArrival: number;
  /** Mean of the smallest population seen after the arrival, among surviving runs; null if none survived. */
  readonly meanSurvivorLowestPopulation: number | null;
  /** Mean share of leavers at the end, among surviving runs; null if none survived. */
  readonly meanSurvivorFinalLeaverShare: number | null;
}

const mean = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;

const BASE_SCENARIO_ID = '5b-peace-late-cheat';
/** Generations simulated after the cheat arrives; collapses in the base runs take about 20. */
const GENERATIONS_AFTER_ARRIVAL = 120;

export function sweepPeace(
  vigilanceCosts: readonly number[],
  arrivals: readonly number[],
  seeds: readonly number[],
  /**
   * Strategies a mutant child can switch to. The base scenario only allows 'kind'.
   * A mutant picks from the pool at random, own strategy included, so with ['kind', 'leaver']
   * each direction happens at half the mutation rate.
   */
  mutationPool?: readonly Strategy[],
): PeaceSweepCell[] {
  const base = EP001_SCENARIOS.find((scenario) => scenario.id === BASE_SCENARIO_ID);
  if (!base) throw new Error(`missing scenario ${BASE_SCENARIO_ID}`);

  return vigilanceCosts.flatMap((vigilanceCost) =>
    arrivals.map((arrival) => {
      const results = seeds.map((seed) =>
        runSimulation({
          ...base.config,
          seed,
          vigilanceCost,
          mutationPool: mutationPool ?? base.config.mutationPool,
          generations: arrival + GENERATIONS_AFTER_ARRIVAL,
          introductions: [{ generation: arrival, strategy: 'cheat', count: 1 }],
        }),
      );
      const shares = results.map((result) => {
        const record = result.history[arrival];
        return record && record.population > 0 ? record.counts.leaver / record.population : 0;
      });
      const emptyAtArrival = results.filter((result) => (result.history[arrival - 1]?.population ?? 1) === 0).length;
      const survivors = results.filter((result) => result.extinctAt === null);
      return {
        vigilanceCost,
        arrival,
        runs: seeds.length,
        extinctRuns: results.length - survivors.length - emptyAtArrival,
        diedBeforeArrival: emptyAtArrival,
        meanLeaverShareAtArrival: mean(shares) ?? 0,
        meanSurvivorLowestPopulation: mean(
          survivors.map((result) => Math.min(...result.history.slice(arrival).map((record) => record.population))),
        ),
        meanSurvivorFinalLeaverShare: mean(
          survivors.map((result) => {
            const last = result.history[result.history.length - 1];
            return last && last.population > 0 ? last.counts.leaver / last.population : 0;
          }),
        ),
      };
    }),
  );
}

export function sweepToMarkdown(cells: readonly PeaceSweepCell[]): string {
  const arrivals = [...new Set(cells.map((cell) => cell.arrival))];
  const costs = [...new Set(cells.map((cell) => cell.vigilanceCost))];
  const header = `| vigilance cost | ${arrivals.map((arrival) => `gen ${arrival}`).join(' | ')} |\n|---|${arrivals.map(() => '---').join('|')}|`;
  const rows = costs.map((cost) => {
    const row = arrivals.map((arrival) => {
      const cell = cells.find((item) => item.vigilanceCost === cost && item.arrival === arrival);
      if (!cell) return '-';
      const low = cell.meanSurvivorLowestPopulation?.toFixed(0) ?? '-';
      const after = cell.meanSurvivorFinalLeaverShare === null ? '-' : `${(cell.meanSurvivorFinalLeaverShare * 100).toFixed(0)}%`;
      return `${cell.extinctRuns}/${cell.runs} (leavers ${(cell.meanLeaverShareAtArrival * 100).toFixed(0)}%, low ${low}, after ${after})`;
    });
    return `| ${cost} | ${row.join(' | ')} |`;
  });
  return [header, ...rows].join('\n');
}

/** What happened to each village after the cheat arrived. */
export interface InvasionBreakdown {
  readonly runs: number;
  /** The cheat line never grew past a handful and died out. */
  readonly fizzled: number;
  /** Cheats spread, then the village recovered. */
  readonly recovered: number;
  /** Cheats spread and the village died out. */
  readonly extinct: number;
  /** Smallest population seen in any recovered village; null if none recovered. */
  readonly lowestRecoveredPopulation: number | null;
  /** Smallest peak share of leavers among recovered villages; null if none recovered. */
  readonly lowestRecoveredPeakLeaverShare: number | null;
}

/** A cheat line counts as having spread once it reaches this share of the village capacity. */
const SPREAD_SHARE = 0.1;

export type InvasionOutcome = 'fizzled' | 'recovered' | 'extinct';

export interface InvasionRun {
  readonly seed: number;
  readonly outcome: InvasionOutcome;
  readonly lowestPopulation: number;
  readonly peakLeaverShare: number;
  readonly result: SimulationResult;
}

/** One village: `arrival` peaceful generations, then a single cheat. */
export function runInvasion(vigilanceCost: number, arrival: number, seed: number, mutationPool: readonly Strategy[]): InvasionRun {
  const base = EP001_SCENARIOS.find((scenario) => scenario.id === BASE_SCENARIO_ID);
  if (!base) throw new Error(`missing scenario ${BASE_SCENARIO_ID}`);

  const result = runSimulation({
    ...base.config,
    seed,
    vigilanceCost,
    mutationPool,
    generations: arrival + GENERATIONS_AFTER_ARRIVAL,
    introductions: [{ generation: arrival, strategy: 'cheat', count: 1 }],
  });
  const after = result.history.slice(arrival);
  const isExtinct = result.extinctAt !== null;
  const hasSpread = Math.max(...after.map((record) => record.counts.cheat)) >= base.config.capacity * SPREAD_SHARE;
  return {
    seed,
    outcome: isExtinct ? 'extinct' : hasSpread ? 'recovered' : 'fizzled',
    lowestPopulation: Math.min(...after.map((record) => record.population)),
    peakLeaverShare: Math.max(...after.map((record) => (record.population > 0 ? record.counts.leaver / record.population : 0))),
    result,
  };
}

export function breakDownInvasion(
  vigilanceCost: number,
  arrival: number,
  seeds: readonly number[],
  mutationPool: readonly Strategy[],
): InvasionBreakdown {
  const runs = seeds.map((seed) => runInvasion(vigilanceCost, arrival, seed, mutationPool));
  const recovered = runs.filter((run) => run.outcome === 'recovered');
  const count = (outcome: InvasionOutcome): number => runs.filter((run) => run.outcome === outcome).length;
  return {
    runs: seeds.length,
    fizzled: count('fizzled'),
    recovered: recovered.length,
    extinct: count('extinct'),
    lowestRecoveredPopulation: recovered.length === 0 ? null : Math.min(...recovered.map((run) => run.lowestPopulation)),
    lowestRecoveredPeakLeaverShare: recovered.length === 0 ? null : Math.min(...recovered.map((run) => run.peakLeaverShare)),
  };
}
