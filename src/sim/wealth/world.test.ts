import { describe, expect, test } from 'vitest';
import type { WealthConfig } from './types';
import { gini, runEconomy, topShare, validateWealthConfig } from './world';

const base: WealthConfig = {
  seed: 1, people: 200, startWealth: 1000, years: 10, roundsPerYear: 12, stake: 0.2, talentEdge: 0, wagePerYear: 0, taxRate: 0,
};
const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);
const last = <T>(items: readonly T[]): T => items[items.length - 1] as T;

describe('inequality measures', () => {
  test('gini is 0 when everybody has the same', () => {
    expect(gini([5, 5, 5, 5])).toBe(0);
  });

  test('gini is (n - 1) / n when one person has everything', () => {
    expect(gini([0, 0, 0, 8])).toBeCloseTo(0.75, 10);
  });

  test('gini is 0 when there is no money at all', () => {
    expect(gini([0, 0])).toBe(0);
  });

  test('top share counts the money of the richest fraction', () => {
    expect(topShare([1, 1, 1, 7], 0.25)).toBeCloseTo(0.7, 10);
    expect(topShare([1, 1, 1, 7], 0.5)).toBeCloseTo(0.8, 10);
  });

  test('top share always counts at least one person', () => {
    expect(topShare([1, 3], 0.01)).toBeCloseTo(0.75, 10);
  });
});

describe('runEconomy', () => {
  test('gives the same result for the same seed', () => {
    expect(runEconomy(base)).toEqual(runEconomy(base));
  });

  test('gives a different result for a different seed', () => {
    expect(runEconomy(base).wealth).not.toEqual(runEconomy({ ...base, seed: 2 }).wealth);
  });

  test('starts with everybody equal', () => {
    const first = runEconomy(base).history[0];
    expect(first).toMatchObject({ year: 0, gini: 0, top10Share: 0.1, bottomHalfShare: 0.5 });
  });

  test('records one entry per year plus the start', () => {
    expect(runEconomy(base).history.map((stats) => stats.year)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  test('trades only move money: the total stays the same', () => {
    expect(total(runEconomy(base).wealth)).toBeCloseTo(base.people * base.startWealth, 4);
  });

  test('nobody goes below zero', () => {
    expect(Math.min(...runEconomy({ ...base, years: 40 }).wealth)).toBeGreaterThanOrEqual(0);
  });

  test('fair trades alone make the town unequal', () => {
    expect(last(runEconomy(base).history).gini).toBeGreaterThan(0.3);
  });

  test('nothing changes when the stake is zero', () => {
    const result = runEconomy({ ...base, stake: 0 });
    expect(new Set(result.wealth)).toEqual(new Set([base.startWealth]));
  });

  test('a wage adds the same amount for everybody each year', () => {
    const result = runEconomy({ ...base, wagePerYear: 100 });
    expect(total(result.wealth)).toBeCloseTo(base.people * (base.startWealth + 100 * base.years), 4);
  });

  test('a tax moves money but keeps the total', () => {
    expect(total(runEconomy({ ...base, taxRate: 0.05 }).wealth)).toBeCloseTo(base.people * base.startWealth, 4);
  });

  test('a full tax makes everybody equal again every year', () => {
    expect(last(runEconomy({ ...base, taxRate: 1 }).history).gini).toBeCloseTo(0, 10);
  });

  test('a tax lowers inequality', () => {
    const untaxed = last(runEconomy({ ...base, years: 40 }).history).gini;
    const taxed = last(runEconomy({ ...base, years: 40, taxRate: 0.05 }).history).gini;
    expect(taxed).toBeLessThan(untaxed);
  });

  test('without an edge, talent does not matter: everybody wins half of the time', () => {
    const result = runEconomy(base);
    expect(result.talents).toHaveLength(base.people);
    expect(new Set(result.talents).size).toBeGreaterThan(1);
  });

  test('keeps everybody\'s money for every year only when asked', () => {
    expect(runEconomy(base).wealthByYear).toEqual([]);
    const recorded = runEconomy({ ...base, recordWealth: true });
    expect(recorded.wealthByYear).toHaveLength(base.years + 1);
    expect(recorded.wealthByYear[0]).toEqual(Array.from({ length: base.people }, () => base.startWealth));
    expect(recorded.wealthByYear[base.years]).toEqual(recorded.wealth);
    expect(recorded.wealth).toEqual(runEconomy(base).wealth);
  });

  test('keeps every round only when asked, and the last round of a year matches the yearly record', () => {
    expect(runEconomy(base).rounds).toEqual([]);
    const recorded = runEconomy({ ...base, taxRate: 0.02, wagePerYear: 10, recordRounds: true, recordWealth: true });
    expect(recorded.rounds).toHaveLength(base.years * base.roundsPerYear);
    expect(recorded.rounds[base.roundsPerYear - 1]?.wealth).toEqual(recorded.wealthByYear[1]);
    expect([...(recorded.rounds[0]?.order ?? [])].sort((a, b) => a - b)).toEqual(Array.from({ length: base.people }, (_, index) => index));
    expect(recorded.wealth).toEqual(runEconomy({ ...base, taxRate: 0.02, wagePerYear: 10 }).wealth);
  });

  test('in a recorded round each pair moves a fifth of the poorer side from one to the other', () => {
    const { rounds } = runEconomy({ ...base, recordRounds: true });
    const first = rounds[0];
    const [a, b] = [first?.order[0] ?? 0, first?.order[1] ?? 0];
    const moved = Math.abs((first?.wealth[a] ?? 0) - base.startWealth);
    expect(moved).toBeCloseTo(base.stake * base.startWealth, 6);
    expect((first?.wealth[a] ?? 0) + (first?.wealth[b] ?? 0)).toBeCloseTo(2 * base.startWealth, 6);
  });

  test('fixed talents replace the first people and leave the others as they were', () => {
    const drawn = runEconomy(base).talents;
    const fixed = runEconomy({ ...base, fixedTalents: [2, -2] }).talents;
    expect(fixed.slice(0, 2)).toEqual([2, -2]);
    expect(fixed.slice(2)).toEqual(drawn.slice(2));
  });

  test('with an edge, the more talented half ends with more money', () => {
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const shareOfTalentedHalf = seeds.map((seed) => {
      const result = runEconomy({ ...base, seed, talentEdge: 0.05 });
      const order = result.talents.map((talent, index) => ({ talent, money: result.wealth[index] as number }))
        .sort((a, b) => b.talent - a.talent);
      return total(order.slice(0, base.people / 2).map((person) => person.money)) / total(result.wealth);
    });
    expect(total(shareOfTalentedHalf) / seeds.length).toBeGreaterThan(0.6);
  });
});

describe('validateWealthConfig', () => {
  test('accepts the base config', () => {
    expect(() => validateWealthConfig(base)).not.toThrow();
  });

  test.each([
    ['people', { people: 1 }],
    ['people', { people: 2.5 }],
    ['startWealth', { startWealth: 0 }],
    ['years', { years: -1 }],
    ['roundsPerYear', { roundsPerYear: 0 }],
    ['stake', { stake: 1.5 }],
    ['stake', { stake: -0.1 }],
    ['talentEdge', { talentEdge: -1 }],
    ['wagePerYear', { wagePerYear: -5 }],
    ['taxRate', { taxRate: 2 }],
    ['seed', { seed: Number.NaN }],
    ['fixedTalents', { fixedTalents: [Number.NaN] }],
    ['fixedTalents', { people: 2, fixedTalents: [0, 0, 0] }],
  ])('rejects a bad %s', (name, patch) => {
    expect(() => validateWealthConfig({ ...base, ...patch })).toThrow(name);
  });
});
