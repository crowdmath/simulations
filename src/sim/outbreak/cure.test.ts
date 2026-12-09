import { describe, expect, test } from 'vitest';
import { biteRate, cureMarkdown, cureScenario, EP003_CURE_DAYS, EP003_ROBUSTNESS, EP003_SCENARIOS, EP003_TOWNS, firstZombiesByPlan, summarizeCure } from './cure';

const small = { days: 20, size: 40, buildings: [] };

describe('cureScenario', () => {
  test('turns the days of the cure into ticks', () => {
    const scenario = cureScenario('all-run', 3);
    expect(scenario.config.recoveryTicks).toBe(30);
    expect(scenario.config.humans).toEqual({ run: 200 });
    expect(scenario.id).toBe('all-run-cure-3');
  });

  test('rejects a town it does not know', () => {
    expect(() => cureScenario('nowhere', 3)).toThrow('unknown town');
  });

  test('the episode has every town at every cure time', () => {
    expect(EP003_SCENARIOS).toHaveLength(Object.keys(EP003_TOWNS).length * EP003_CURE_DAYS.length);
    expect(new Set(EP003_SCENARIOS.map((scenario) => scenario.id)).size).toBe(EP003_SCENARIOS.length);
  });
});

describe('EP003_ROBUSTNESS', () => {
  test('changes one setting at a time for three towns and two cure times', () => {
    expect(EP003_ROBUSTNESS).toHaveLength(7 * 3 * 2);
    expect(new Set(EP003_ROBUSTNESS.map((scenario) => scenario.id)).size).toBe(EP003_ROBUSTNESS.length);
    const open = EP003_ROBUSTNESS.find((scenario) => scenario.id === 'open-field-all-run-cure-10');
    expect(open?.config.buildings).toEqual([]);
    expect(open?.config.recoveryTicks).toBe(100);
    expect(EP003_ROBUSTNESS.find((scenario) => scenario.id === 'many-zombies-mixed-cure-3')?.config.initialZombies).toBe(20);
  });
});

describe('firstZombiesByPlan', () => {
  test('spreads the first zombies evenly over the plans', () => {
    expect(firstZombiesByPlan(cureScenario('mixed', 0).config)).toEqual({ run: 2, hide: 1, gather: 1, fight: 1 });
    expect(firstZombiesByPlan(cureScenario('all-run', 0).config)).toEqual({ run: 5, hide: 0, gather: 0, fight: 0 });
  });

  test('counts none in a town without humans', () => {
    expect(firstZombiesByPlan({ ...cureScenario('all-run', 0).config, humans: {} })).toEqual({ run: 0, hide: 0, gather: 0, fight: 0 });
  });
});

describe('summarizeCure', () => {
  test('the shares of healthy, zombies and dead add up to everybody', () => {
    const summary = summarizeCure(cureScenario('mixed', 3, small), [1, 2, 3]);
    expect(summary.runs).toBe(3);
    expect(summary.healthy + summary.zombies + summary.dead).toBeCloseTo(1, 10);
  });

  test('a town of fighters clears the outbreak, and those it kills stay dead', () => {
    const summary = summarizeCure(cureScenario('all-fight', 3, small), [1, 2]);
    expect(summary.clearedRuns).toBe(2);
    expect(summary.meanClearDay).not.toBeNull();
    expect(summary.zombies).toBe(0);
    expect(summary.dead).toBeGreaterThan(0);
    expect(summary.healthyByPlan.run).toBeNull();
  });

  test('everybody is healthy again when zombies recover and nobody can be bitten', () => {
    const summary = summarizeCure(cureScenario('all-hide', 1, { ...small, contactRadius: 0, hiddenSight: 0 }), [1, 2]);
    expect(summary).toMatchObject({ clearedRuns: 2, meanClearDay: 2, healthy: 1, zombies: 0, dead: 0 });
    expect(summary.healthyByPlan.hide).toBe(1);
  });

  test('reports no clear day when no run cleared, and zero shares without runs', () => {
    const lost = summarizeCure(cureScenario('all-hide', 0, { ...small, days: 1, size: 100 }), [1]);
    expect(lost.clearedRuns).toBe(0);
    expect(lost.meanClearDay).toBeNull();
    expect(summarizeCure(cureScenario('all-run', 3, small), [])).toMatchObject({ runs: 0, healthy: 0, dead: 0 });
  });
});

describe('cureMarkdown', () => {
  test('has a row per summary and names the town without a cure', () => {
    const table = cureMarkdown([summarizeCure(cureScenario('all-run', 0, small), [1])]);
    expect(table.split('\n')).toHaveLength(3);
    expect(table).toContain('| all-run | none | 1 |');
  });
});

describe('biteRate', () => {
  test('counts bites and zombie days over the first days', () => {
    const rate = biteRate('all-hide', 0, 2, [1, 2]);
    expect(rate).toMatchObject({ town: 'all-hide', cureDays: 0, runs: 2, days: 2 });
    expect(rate.bites).toBeGreaterThan(0);
    expect(rate.zombieDays).toBeGreaterThanOrEqual(2 * 2 * 5 * 0.5);
    expect(rate.daysPerBite).toBeCloseTo(rate.zombieDays / rate.bites, 10);
  });

  test('has no rate without runs', () => {
    expect(biteRate('all-run', 3, 2, [])).toMatchObject({ bites: 0, zombieDays: 0, daysPerBite: null });
  });
});
