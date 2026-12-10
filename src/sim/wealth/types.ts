/** A town where people trade with each other, year after year. */
export interface WealthConfig {
  readonly seed: number;
  readonly people: number;
  /** Money everybody starts with. */
  readonly startWealth: number;
  readonly years: number;
  /** Rounds in a year. In one round everybody is paired with one other person and they trade once. */
  readonly roundsPerYear: number;
  /** Share of the poorer trader's money that changes hands in a trade. */
  readonly stake: number;
  /**
   * How much talent tilts a trade. Talent is a standard normal number; the chance of winning is
   * one half plus this number times the difference in talent. 0 means every trade is a fair coin.
   */
  readonly talentEdge: number;
  /** Money paid to every person at the end of each year. */
  readonly wagePerYear: number;
  /** Share of everybody's money collected at the end of each year and handed back in equal parts. */
  readonly taxRate: number;
  /** Talents given to the first people instead of drawn ones, so the same person can be followed over many runs. */
  readonly fixedTalents?: readonly number[];
  /** Keep everybody's money for every year, for replays. Off by default: it is a lot of numbers. */
  readonly recordWealth?: boolean;
  /** Keep every round (who met whom, and everybody's money after it), for replays of single trades. */
  readonly recordRounds?: boolean;
}

export interface YearStats {
  readonly year: number;
  /** 0 when everybody has the same, close to 1 when one person has everything. */
  readonly gini: number;
  /** Share of all money held by the richest 1%. */
  readonly top1Share: number;
  readonly top10Share: number;
  readonly bottomHalfShare: number;
  /** Share of all money held by the single richest person. */
  readonly richestShare: number;
}

/** One round of trades. */
export interface RoundRecord {
  /** People in the order they were paired: the first with the second, the third with the fourth, and so on. */
  readonly order: readonly number[];
  /** Money of each person after the round (and after the tax and the wage, for the last round of a year). */
  readonly wealth: readonly number[];
}

export interface WealthResult {
  /** Talent of each person, in the order of `wealth`. */
  readonly talents: readonly number[];
  /** Money of each person at the end. */
  readonly wealth: readonly number[];
  /** One entry per year, starting with year 0 (before any trade). */
  readonly history: readonly YearStats[];
  /** Money of each person in each year, from year 0. Empty unless `recordWealth` is set. */
  readonly wealthByYear: readonly (readonly number[])[];
  /** Every round in order. Empty unless `recordRounds` is set. */
  readonly rounds: readonly RoundRecord[];
}
