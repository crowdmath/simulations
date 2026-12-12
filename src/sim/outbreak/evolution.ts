import { createRng, type Rng } from '../rng';
import type { Mix } from './imitation';
import { BEHAVIORS, type Behavior, type OutbreakConfig, type Outcome } from './types';
import { outcomeOf, traceOutbreak } from './world';

/**
 * Towns that live through one outbreak after another. After each outbreak a town is refilled:
 * every newcomer is the child of somebody who came through healthy, and takes that parent's plan.
 */
export interface Resident {
  readonly plan: Behavior;
  /** The first resident this one descends from, numbered over the whole world. */
  readonly founder: number;
}

export type TownRules = Omit<OutbreakConfig, 'seed' | 'humans'>;

export interface WorldConfig {
  readonly seed: number;
  readonly towns: number;
  /** Outbreaks in a row. Every town has one per generation. */
  readonly generations: number;
  /** Chance that a child picks any of the four plans instead of the plan of its parent. */
  readonly mutationChance: number;
  /** The people of every town before the first outbreak. */
  readonly start: Mix;
  readonly town: TownRules;
}

/** One outbreak to run: the town it happens in is given apart, since it is the same for all. */
export interface TownJob {
  readonly humans: Mix;
  readonly seed: number;
}

export interface TownResult {
  /** Residents healthy at the end, by their place in the town (plans in the order of BEHAVIORS). */
  readonly survivorIds: readonly number[];
  readonly outcome: Outcome;
  readonly endedOnDay: number;
}

export interface TownRecord {
  readonly humans: Mix;
  readonly survivors: Mix;
  readonly outcome: Outcome;
  /** With `humans` it replays the outbreak. */
  readonly seed: number;
  /** The town whose survivors resettled this one after the outbreak, or null. */
  readonly resettledFrom: number | null;
  /** Different founders the residents descend from. */
  readonly foundersLeft: number;
  /** Every founder with descendants here, and how many: the largest line first, then by founder. */
  readonly lines: readonly (readonly [founder: number, residents: number])[];
}

export interface WorldRecord {
  readonly generation: number;
  readonly towns: readonly TownRecord[];
  /** Different founders over all towns, before the outbreak. */
  readonly foundersLeft: number;
}

export interface NextTown {
  readonly residents: readonly Resident[];
  readonly resettledFrom: number | null;
}

/** Runs the outbreaks of one generation. Another one may spread them over several processes. */
export type RunTowns = (jobs: readonly TownJob[], town: TownRules) => readonly TownResult[] | Promise<readonly TownResult[]>;

export interface GenerationSummary {
  readonly generation: number;
  /** Mean over towns of each plan's share of the town. */
  readonly share: Mix;
  /** Mean over towns of the residents healthy at the end. */
  readonly survival: number;
  /** Towns nobody came out of healthy. */
  readonly townsLost: number;
}

const SEED_RANGE = 2147483647;
const NOBODY: Mix = { run: 0, hide: 0, gather: 0, fight: 0 };

const sizeOf = (mix: Mix): number => BEHAVIORS.reduce((sum, plan) => sum + mix[plan], 0);
const isCount = (value: number): boolean => Number.isInteger(value) && value >= 0;
const isChance = (value: number): boolean => Number.isFinite(value) && value >= 0 && value <= 1;

export const mixOf = (residents: readonly Resident[]): Mix =>
  residents.reduce<Mix>((mix, resident) => ({ ...mix, [resident.plan]: mix[resident.plan] + 1 }), NOBODY);

/** The outbreak numbers the people of a town plan by plan, so the residents are kept in that order. */
const inPlanOrder = (residents: readonly Resident[]): readonly Resident[] =>
  BEHAVIORS.flatMap((plan) => residents.filter((resident) => resident.plan === plan));

const foundersIn = (residents: readonly Resident[]): number => new Set(residents.map((resident) => resident.founder)).size;

function linesOf(residents: readonly Resident[]): TownRecord['lines'] {
  const counts = new Map<number, number>();
  for (const { founder } of residents) counts.set(founder, (counts.get(founder) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
}

/** The first residents of a town: each is the founder of a line of their own, numbered from `firstFounder`. */
export function foundTown(start: Mix, firstFounder: number): readonly Resident[] {
  return BEHAVIORS.flatMap((plan) => Array.from({ length: start[plan] }, () => plan)).map(
    (plan, index): Resident => ({ plan, founder: firstFounder + index }),
  );
}

/** `size` children, each of a parent picked at random. With `mutationChance` a child picks any plan. */
export function children(parents: readonly Resident[], size: number, mutationChance: number, rng: Rng): readonly Resident[] {
  if (parents.length === 0) throw new Error('invalid evolution: no parents');
  if (!isChance(mutationChance)) throw new Error('invalid evolution: mutationChance');
  const born = Array.from({ length: size }, (): Resident => {
    const parent = parents[rng.int(parents.length)]!;
    return rng.chance(mutationChance) ? { plan: BEHAVIORS[rng.int(BEHAVIORS.length)]!, founder: parent.founder } : parent;
  });
  return inPlanOrder(born);
}

/** One outbreak, and who is healthy at the end of it. */
export function runTown(job: TownJob, town: TownRules): TownResult {
  const config: OutbreakConfig = { ...town, humans: job.humans, seed: job.seed };
  const states = traceOutbreak(config);
  const last = states[states.length - 1]!;
  return {
    survivorIds: last.humans.filter((human) => human.bittenAt === null).map((human) => human.id).sort((a, b) => a - b),
    outcome: outcomeOf(last, config),
    endedOnDay: (states.length - 1) / config.ticksPerDay,
  };
}

const runTownsHere: RunTowns = (jobs, town) => jobs.map((job) => runTown(job, town));

/**
 * The towns after an outbreak each. A town is refilled by the children of its own survivors. A town with
 * no survivors is resettled by the children of the survivors of another town, picked at random among those
 * that have some. When no town has survivors, every town starts again with the people it had.
 */
export function nextTowns(
  towns: readonly (readonly Resident[])[],
  results: readonly TownResult[],
  mutationChance: number,
  rng: Rng,
): readonly NextTown[] {
  if (results.length !== towns.length) throw new Error(`${towns.length} towns but ${results.length} results`);
  const survivors = towns.map((town, index) => results[index]!.survivorIds.map((id) => town[id]!));
  const living = survivors.flatMap((group, index) => (group.length > 0 ? [index] : []));
  return towns.map((town, index): NextTown => {
    const own = survivors[index]!;
    if (own.length > 0) return { residents: children(own, town.length, mutationChance, rng), resettledFrom: null };
    if (living.length === 0) return { residents: town, resettledFrom: null };
    const from = living[rng.int(living.length)]!;
    return { residents: children(survivors[from]!, town.length, mutationChance, rng), resettledFrom: from };
  });
}

export function validateWorldConfig(config: WorldConfig): void {
  const fail = (name: string): never => {
    throw new Error(`invalid world config: ${name}`);
  };
  if (!Number.isInteger(config.seed)) fail('seed');
  if (!Number.isInteger(config.towns) || config.towns < 1) fail('towns');
  if (!Number.isInteger(config.generations) || config.generations < 1) fail('generations');
  if (!isChance(config.mutationChance)) fail('mutationChance');
  if (!BEHAVIORS.every((plan) => isCount(config.start[plan])) || sizeOf(config.start) === 0) fail('start');
}

/** One record per generation. `runTowns` may run the outbreaks elsewhere; the history does not depend on how. */
export async function runWorld(config: WorldConfig, runTowns: RunTowns = runTownsHere): Promise<readonly WorldRecord[]> {
  validateWorldConfig(config);
  const rng = createRng(config.seed);
  const townSize = sizeOf(config.start);
  const history: WorldRecord[] = [];
  let towns: readonly (readonly Resident[])[] = Array.from({ length: config.towns }, (_, index) =>
    foundTown(config.start, index * townSize),
  );
  for (let generation = 0; generation < config.generations; generation += 1) {
    const jobs = towns.map((town): TownJob => ({ humans: mixOf(town), seed: rng.int(SEED_RANGE) }));
    const results = await runTowns(jobs, config.town);
    if (results.length !== jobs.length) throw new Error('invalid evolution: an outbreak is missing');
    const next = nextTowns(towns, results, config.mutationChance, rng);
    const before = towns;
    history.push({
      generation,
      foundersLeft: foundersIn(before.flat()),
      towns: before.map((town, index): TownRecord => ({
        humans: jobs[index]!.humans,
        survivors: mixOf(results[index]!.survivorIds.map((id) => town[id]!)),
        outcome: results[index]!.outcome,
        seed: jobs[index]!.seed,
        resettledFrom: next[index]!.resettledFrom,
        foundersLeft: foundersIn(town),
        lines: linesOf(town),
      })),
    });
    towns = next.map((town) => town.residents);
  }
  return history;
}

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

export function summarizeWorld(history: readonly WorldRecord[]): readonly GenerationSummary[] {
  return history.map(({ generation, towns }): GenerationSummary => {
    const shareOf = (plan: Behavior): number => mean(towns.map((town) => town.humans[plan] / sizeOf(town.humans)));
    return {
      generation,
      share: { run: shareOf('run'), hide: shareOf('hide'), gather: shareOf('gather'), fight: shareOf('fight') },
      survival: mean(towns.map((town) => sizeOf(town.survivors) / sizeOf(town.humans))),
      townsLost: towns.filter((town) => sizeOf(town.survivors) === 0).length,
    };
  });
}
