/**
 * Strategies an agent can follow.
 * - kind: always helps.
 * - cheat: never helps.
 * - retaliator: helps first, then copies what the partner did last time (tit for tat).
 *   It only remembers the current partner, so among strangers it behaves like kind.
 * - judge: helps partners with a good reputation only.
 * - liar: never helps, but always shows a good reputation.
 * - leaver: always helps, and walks away from a partner who did not help.
 */
export const STRATEGIES = ['kind', 'cheat', 'retaliator', 'judge', 'liar', 'leaver'] as const;
export type Strategy = (typeof STRATEGIES)[number];

export type StrategyCounts = Readonly<Record<Strategy, number>>;

export interface Introduction {
  /** Generation at whose start the newcomers arrive (0-based). */
  readonly generation: number;
  readonly strategy: Strategy;
  readonly count: number;
}

export interface WorldConfig {
  readonly seed: number;
  readonly generations: number;
  /** Population the world can feed. Offspring are drawn at random, so the actual size varies around it. */
  readonly capacity: number;
  readonly initial: Partial<StrategyCounts>;
  /** Encounters per generation. */
  readonly ticksPerGeneration: number;
  /** What the receiver gains when helped. */
  readonly benefit: number;
  /** What the helper pays. */
  readonly cost: number;
  /** Income per tick needed to leave one offspring. */
  readonly livingCost: number;
  /** Probability that an intended help fails. */
  readonly noise: number;
  /** Probability that a pair stays together for the next tick. */
  readonly pairStickiness: number;
  /** Cost of staying watchful, paid every tick, paired or not (retaliator, judge, leaver). */
  readonly vigilanceCost: number;
  /** Cost of faking a reputation, paid every tick, paired or not (liar). */
  readonly lyingCost: number;
  /** Probability that an offspring switches to a random strategy from the pool. */
  readonly mutationRate: number;
  readonly mutationPool: readonly Strategy[];
  readonly introductions: readonly Introduction[];
}

export interface GenerationRecord {
  readonly generation: number;
  readonly population: number;
  readonly counts: StrategyCounts;
  /** Share of encounters in which help was actually given (0 when nobody met). */
  readonly helpRate: number;
}

export interface SimulationResult {
  readonly config: WorldConfig;
  /** One record per generation played, plus a closing record with population 0 if the world died out. */
  readonly history: readonly GenerationRecord[];
  /** Generation at which the population reached zero for good, or null if it is alive at the end. */
  readonly extinctAt: number | null;
}
