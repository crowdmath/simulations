import { createRng, type Rng } from '../rng';
import type { RoundRecord, WealthConfig, WealthResult, YearStats } from './types';

const FAIR = 0.5;
/** No trade is ever a sure thing, however far apart the talents are. */
const MIN_WIN_CHANCE = 0.05;
const MAX_WIN_CHANCE = 1 - MIN_WIN_CHANCE;
const TOP_1 = 0.01;
const TOP_10 = 0.1;
const HALF = 0.5;

const isCount = (value: number): boolean => Number.isInteger(value) && value >= 0;
const isShare = (value: number): boolean => Number.isFinite(value) && value >= 0 && value <= 1;

export function validateWealthConfig(config: WealthConfig): void {
  const fixed = config.fixedTalents ?? [];
  const checks: readonly (readonly [string, boolean])[] = [
    ['seed', Number.isFinite(config.seed)],
    ['people', Number.isInteger(config.people) && config.people >= 2],
    ['startWealth', Number.isFinite(config.startWealth) && config.startWealth > 0],
    ['years', isCount(config.years)],
    ['roundsPerYear', Number.isInteger(config.roundsPerYear) && config.roundsPerYear >= 1],
    ['stake', isShare(config.stake)],
    ['talentEdge', Number.isFinite(config.talentEdge) && config.talentEdge >= 0],
    ['wagePerYear', Number.isFinite(config.wagePerYear) && config.wagePerYear >= 0],
    ['taxRate', isShare(config.taxRate)],
    ['fixedTalents', fixed.length <= config.people && fixed.every((talent) => Number.isFinite(talent))],
  ];
  const bad = checks.filter(([, ok]) => !ok).map(([name]) => name);
  if (bad.length > 0) throw new Error(`invalid wealth config: ${bad.join(', ')}`);
}

const sum = (values: ArrayLike<number>): number => {
  let total = 0;
  for (let index = 0; index < values.length; index += 1) total += values[index] as number;
  return total;
};

const ascending = (values: ArrayLike<number>): Float64Array => Float64Array.from(values).sort();

/** Gini coefficient: 0 when everybody has the same, (n - 1) / n when one person has everything. */
export function gini(values: ArrayLike<number>): number {
  const sorted = ascending(values);
  const total = sum(sorted);
  if (total === 0) return 0;
  const count = sorted.length;
  let weighted = 0;
  for (let index = 0; index < count; index += 1) weighted += (index + 1) * (sorted[index] as number);
  return (2 * weighted) / (count * total) - (count + 1) / count;
}

/** Share of all money held by the richest `fraction` of people (at least one person). */
export function topShare(values: ArrayLike<number>, fraction: number): number {
  const sorted = ascending(values);
  const total = sum(sorted);
  if (total === 0) return 0;
  const holders = Math.max(1, Math.round(sorted.length * fraction));
  return sum(sorted.subarray(sorted.length - holders)) / total;
}

function yearStats(year: number, wealth: Float64Array): YearStats {
  const sorted = ascending(wealth);
  const total = sum(sorted);
  const share = (from: number, to: number): number => (total === 0 ? 0 : sum(sorted.subarray(from, to)) / total);
  const count = sorted.length;
  const holders = (fraction: number): number => Math.max(1, Math.round(count * fraction));
  return {
    year,
    gini: gini(sorted),
    top1Share: share(count - holders(TOP_1), count),
    top10Share: share(count - holders(TOP_10), count),
    bottomHalfShare: share(0, Math.round(count * HALF)),
    richestShare: share(count - 1, count),
  };
}

/** Standard normal number (Box-Muller). */
function normal(rng: Rng): number {
  const u = 1 - rng.next();
  const v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function shuffledOrder(count: number, rng: Rng): Int32Array {
  const order = Int32Array.from({ length: count }, (_, index) => index);
  for (let i = count - 1; i > 0; i -= 1) {
    const j = rng.int(i + 1);
    const kept = order[i] as number;
    order[i] = order[j] as number;
    order[j] = kept;
  }
  return order;
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** One round: everybody is paired at random (one person sits out if the number is odd) and each pair trades once. */
function tradeRound(wealth: Float64Array, talents: Float64Array, config: WealthConfig, rng: Rng): Int32Array {
  const order = shuffledOrder(wealth.length, rng);
  for (let index = 0; index + 1 < order.length; index += 2) {
    const a = order[index] as number;
    const b = order[index + 1] as number;
    const amount = config.stake * Math.min(wealth[a] as number, wealth[b] as number);
    const tilt = config.talentEdge * ((talents[a] as number) - (talents[b] as number));
    const aWins = rng.chance(clamp(FAIR + tilt, MIN_WIN_CHANCE, MAX_WIN_CHANCE));
    wealth[a] = (wealth[a] as number) + (aWins ? amount : -amount);
    wealth[b] = (wealth[b] as number) + (aWins ? -amount : amount);
  }
  return order;
}

/** End of the year: collect the tax, hand it back in equal parts, then pay the wage. */
function settleYear(wealth: Float64Array, config: WealthConfig): void {
  const handout = (sum(wealth) * config.taxRate) / wealth.length + config.wagePerYear;
  for (let index = 0; index < wealth.length; index += 1) {
    wealth[index] = (wealth[index] as number) * (1 - config.taxRate) + handout;
  }
}

export function runEconomy(config: WealthConfig): WealthResult {
  validateWealthConfig(config);
  const rng = createRng(config.seed);
  // The state is local to this run and updated in place for speed; callers only get copies.
  const fixed = config.fixedTalents ?? [];
  // Every person draws a talent, also the ones who get a fixed one, so the rest of the run does not shift.
  const talents = Float64Array.from({ length: config.people }, (_, index) => {
    const drawn = normal(rng);
    return fixed[index] ?? drawn;
  });
  const wealth = new Float64Array(config.people).fill(config.startWealth);
  const history: YearStats[] = [yearStats(0, wealth)];
  const wealthByYear: number[][] = config.recordWealth ? [Array.from(wealth)] : [];
  const rounds: RoundRecord[] = [];
  for (let year = 1; year <= config.years; year += 1) {
    for (let round = 1; round <= config.roundsPerYear; round += 1) {
      const order = tradeRound(wealth, talents, config, rng);
      if (round === config.roundsPerYear) settleYear(wealth, config);
      if (config.recordRounds) rounds.push({ order: Array.from(order), wealth: Array.from(wealth) });
    }
    history.push(yearStats(year, wealth));
    if (config.recordWealth) wealthByYear.push(Array.from(wealth));
  }
  return { talents: Array.from(talents), wealth: Array.from(wealth), history, wealthByYear, rounds };
}
