import { describe, expect, test } from 'vitest';
import { createRng } from './rng';
import type { WorldConfig } from './types';
import { EP001_SCENARIOS, summarize, toMarkdown } from './experiments';
import { buildPopulation, countStrategies, runSimulation, validateConfig } from './world';

const base: WorldConfig = {
  seed: 1,
  generations: 60,
  capacity: 300,
  initial: { kind: 100 },
  ticksPerGeneration: 40,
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

const last = (config: WorldConfig) => {
  const result = runSimulation(config);
  return { result, final: result.history[result.history.length - 1]! };
};

describe('rng', () => {
  test('returns the same sequence for the same seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    expect([a.next(), a.next(), a.int(10)]).toEqual([b.next(), b.next(), b.int(10)]);
  });

  test('poisson sample mean is close to the requested mean', () => {
    const rng = createRng(7);
    const samples = Array.from({ length: 20000 }, () => rng.poisson(2));
    const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
    expect(mean).toBeGreaterThan(1.95);
    expect(mean).toBeLessThan(2.05);
    expect(rng.poisson(0)).toBe(0);
  });

  test('shuffle keeps every item and does not change the input', () => {
    const input = [1, 2, 3, 4, 5];
    const output = createRng(3).shuffle(input);
    expect(input).toEqual([1, 2, 3, 4, 5]);
    expect([...output].sort()).toEqual(input);
  });
});

describe('population helpers', () => {
  test('buildPopulation and countStrategies are inverse', () => {
    const counts = countStrategies(buildPopulation({ kind: 3, cheat: 2 }));
    expect(counts.kind).toBe(3);
    expect(counts.cheat).toBe(2);
    expect(counts.judge).toBe(0);
  });
});

describe('validateConfig', () => {
  test('throws when a probability is out of range', () => {
    expect(() => validateConfig({ ...base, noise: 1.5 })).toThrow(/noise/);
  });
  test('throws when capacity is not positive', () => {
    expect(() => validateConfig({ ...base, capacity: 0 })).toThrow(/capacity/);
  });
  test('throws when a cost is negative or a count is not an integer', () => {
    expect(() => validateConfig({ ...base, cost: -1 })).toThrow(/cost/);
    expect(() => validateConfig({ ...base, capacity: 1.5 })).toThrow(/capacity/);
  });
  test('throws when mutation is on with an empty pool', () => {
    expect(() => validateConfig({ ...base, mutationRate: 0.1 })).toThrow(/mutationPool/);
  });
});

describe('runSimulation', () => {
  test('is reproducible for the same seed', () => {
    const config = { ...base, initial: { kind: 80, cheat: 20 } };
    expect(runSimulation(config).history).toEqual(runSimulation(config).history);
  });

  test('a world of kind agents grows to capacity and keeps helping', () => {
    const { result, final } = last(base);
    expect(result.extinctAt).toBeNull();
    expect(final.population).toBeGreaterThan(250);
    expect(final.helpRate).toBe(1);
  });

  test('a world of cheats dies out immediately', () => {
    const { result } = last({ ...base, initial: { cheat: 100 } });
    expect(result.extinctAt).toBe(1);
    expect(result.history[result.history.length - 1]!.population).toBe(0);
  });

  test('cheats entering a kind world drive everyone extinct', () => {
    const { result } = last({ ...base, generations: 200, initial: { kind: 290, cheat: 10 } });
    expect(result.extinctAt).not.toBeNull();
  });

  test('retaliators in lasting pairs keep cheats out', () => {
    const { result, final } = last({ ...base, pairStickiness: 0.95, initial: { retaliator: 270, cheat: 30 } });
    expect(result.extinctAt).toBeNull();
    expect(final.counts.cheat).toBe(0);
    expect(final.counts.retaliator).toBeGreaterThan(250);
  });

  test('noise makes retaliators help less often', () => {
    const quiet = last({ ...base, pairStickiness: 0.95, initial: { retaliator: 300 } }).final;
    const noisy = last({ ...base, pairStickiness: 0.95, noise: 0.05, initial: { retaliator: 300 } }).final;
    expect(quiet.helpRate).toBe(1);
    expect(noisy.helpRate).toBeLessThan(0.8);
  });

  test('judges keep cheats out among strangers but liars get through', () => {
    const cheats = last({ ...base, initial: { judge: 270, cheat: 30 } }).final;
    const liars = last({ ...base, generations: 200, initial: { judge: 270, liar: 30 } });
    expect(cheats.counts.cheat).toBe(0);
    expect(cheats.counts.judge).toBeGreaterThan(250);
    expect(liars.result.extinctAt).not.toBeNull();
  });

  test('leavers keep cheats and liars out', () => {
    const { result, final } = last({ ...base, pairStickiness: 1, initial: { leaver: 240, cheat: 30, liar: 30 } });
    expect(result.extinctAt).toBeNull();
    expect(final.counts.cheat + final.counts.liar).toBe(0);
  });

  test('newcomers arrive at the configured generation', () => {
    const { result } = last({ ...base, introductions: [{ generation: 5, strategy: 'cheat', count: 7 }] });
    expect(result.history[4]!.counts.cheat).toBe(0);
    expect(result.history[5]!.counts.cheat).toBe(7);
  });

  test('mutation brings in strategies from the pool', () => {
    const { result } = last({ ...base, mutationRate: 0.05, mutationPool: ['retaliator'] });
    expect(result.history.some((record) => record.counts.retaliator > 0)).toBe(true);
  });
});

describe('summarize', () => {
  const scenario = { id: 'x', title: 'test', config: { ...base, generations: 30 } };

  test('reports survivors when the world lives', () => {
    const summary = summarize(scenario, [1, 2, 3]);
    expect(summary.extinctRuns).toBe(0);
    expect(summary.medianExtinctAt).toBeNull();
    expect(summary.meanSurvivorShare?.kind).toBe(1);
    expect(toMarkdown([summary])).toContain('kind 100%');
  });

  test('reports no survivor figures when every run dies', () => {
    const summary = summarize({ ...scenario, config: { ...scenario.config, initial: { cheat: 50 } } }, [1, 2]);
    expect(summary.extinctRuns).toBe(2);
    expect(summary.medianExtinctAt).toBe(1);
    expect(summary.meanSurvivorPopulation).toBeNull();
    expect(summary.meanSurvivorShare).toBeNull();
  });

  test('counts a world revived by newcomers as alive', () => {
    const { result } = last({
      ...base,
      initial: { cheat: 10 },
      introductions: [{ generation: 5, strategy: 'kind', count: 50 }],
    });
    expect(result.extinctAt).toBeNull();
  });

  test('every episode scenario has a valid config', () => {
    for (const item of EP001_SCENARIOS) expect(() => validateConfig({ ...item.config, seed: 1 })).not.toThrow();
  });
});
