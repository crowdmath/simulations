import { describe, expect, test } from 'vitest';
import { createRng } from '../rng';
import { OUTBREAK_DEFAULTS } from './experiments';
import {
  neutralModels, nextMix, runImitation, summarizeImitation,
  type GenerationRecord, type ImitationConfig,
} from './imitation';
import { BEHAVIORS } from './types';

const total = (mix: Readonly<Record<string, number>>): number => Object.values(mix).reduce((sum, value) => sum + value, 0);

const config: ImitationConfig = {
  seed: 1,
  generations: 4,
  exploreChance: 0,
  copy: 'survivors',
  start: { run: 10, hide: 10, gather: 10, fight: 10 },
  town: { ...OUTBREAK_DEFAULTS, days: 5, size: 40, buildings: [] },
};

describe('nextMix', () => {
  test('keeps the population size', () => {
    const mix = nextMix({ run: 3, hide: 1, gather: 0, fight: 2 }, { run: 50, hide: 50, gather: 50, fight: 50 }, 0.1, createRng(1));
    expect(total(mix)).toBe(200);
  });

  test('copies only behaviours that survived when nobody explores', () => {
    const mix = nextMix({ run: 5, hide: 0, gather: 0, fight: 1 }, { run: 25, hide: 25, gather: 25, fight: 25 }, 0, createRng(2));
    expect(mix.hide).toBe(0);
    expect(mix.gather).toBe(0);
    expect(mix.run).toBeGreaterThan(mix.fight);
  });

  test('keeps the previous mix when nobody survived', () => {
    const previous = { run: 7, hide: 1, gather: 0, fight: 2 };
    expect(nextMix({ run: 0, hide: 0, gather: 0, fight: 0 }, previous, 0, createRng(3))).toEqual(previous);
  });

  test('lets every behaviour come back when everybody explores', () => {
    const mix = nextMix({ run: 1, hide: 0, gather: 0, fight: 0 }, { run: 400, hide: 0, gather: 0, fight: 0 }, 1, createRng(4));
    for (const behavior of BEHAVIORS) expect(mix[behavior]).toBeGreaterThan(50);
  });

  test('rejects an explore chance outside 0 to 1', () => {
    const one = { run: 1, hide: 0, gather: 0, fight: 0 };
    expect(() => nextMix(one, one, 1.5, createRng(1))).toThrow('exploreChance');
  });

  test('copies behaviours in proportion to the survivors', () => {
    const previous = { run: 10000, hide: 0, gather: 0, fight: 10000 };
    const mix = nextMix({ run: 3, hide: 0, gather: 0, fight: 1 }, previous, 0, createRng(5));
    expect(mix.run / 20000).toBeCloseTo(0.75, 1);
  });

  test('spreads evenly over the behaviours when everybody explores', () => {
    const previous = { run: 20000, hide: 0, gather: 0, fight: 0 };
    const mix = nextMix({ run: 1, hide: 0, gather: 0, fight: 0 }, previous, 1, createRng(6));
    for (const behavior of BEHAVIORS) expect(mix[behavior] / 20000).toBeCloseTo(0.25, 1);
  });
});

describe('neutralModels', () => {
  test('picks as many residents as survived, from the previous town', () => {
    const previous = { run: 30, hide: 0, gather: 0, fight: 10 };
    const models = neutralModels({ run: 0, hide: 0, gather: 0, fight: 8 }, previous, createRng(1));
    expect(total(models)).toBe(8);
    expect(models.hide + models.gather).toBe(0);
    expect(models.run).toBeGreaterThan(0);
  });

  test('picks nobody when nobody survived', () => {
    const none = { run: 0, hide: 0, gather: 0, fight: 0 };
    expect(total(neutralModels(none, { run: 5, hide: 5, gather: 0, fight: 0 }, createRng(1)))).toBe(0);
  });
});

describe('runImitation', () => {
  test('records one row per generation, starting from the given mix', () => {
    const history = runImitation(config);
    expect(history).toHaveLength(4);
    expect(history[0]!.humans).toEqual(config.start);
    for (const row of history) expect(total(row.humans)).toBe(40);
  });

  test('a behaviour with no survivors is gone from the next generation', () => {
    // No zombies: everybody survives, so the absent behaviours can never appear.
    const history = runImitation({
      ...config, start: { run: 20, hide: 0, gather: 0, fight: 20 }, town: { ...config.town, initialZombies: 0 },
    });
    for (const row of history) expect(row.humans.hide + row.humans.gather).toBe(0);
  });

  test('keeps the mix after a town with no survivors', () => {
    const doomed = {
      ...config.town, days: 100, hiddenSight: 100, zombieSpeed: 2, supportBonus: 0,
      killChance: { run: 0, hide: 0, gather: 0, fight: 0 },
    };
    const history = runImitation({ ...config, start: { run: 0, hide: 10, gather: 0, fight: 0 }, town: doomed });
    expect(total(history[0]!.survivors)).toBe(0);
    expect(history[1]!.humans).toEqual(history[0]!.humans);
  });

  test('the neutral rule runs and keeps the town size', () => {
    const history = runImitation({ ...config, copy: 'neutral' });
    for (const row of history) expect(total(row.humans)).toBe(40);
  });

  test('is repeatable for a seed and differs across seeds', () => {
    expect(runImitation(config)).toEqual(runImitation(config));
    const other = runImitation({ ...config, seed: 2 });
    expect(other).not.toEqual(runImitation(config));
  });

  test('rejects bad settings before running anything', () => {
    expect(() => runImitation({ ...config, generations: 0 })).toThrow('generations');
    expect(() => runImitation({ ...config, exploreChance: -0.1 })).toThrow('exploreChance');
    expect(() => runImitation({ ...config, start: { run: 0, hide: 0, gather: 0, fight: 0 } })).toThrow('start');
    expect(() => runImitation({ ...config, start: { run: 1.5, hide: 0, gather: 0, fight: 0 } })).toThrow('start');
  });
});

describe('summarizeImitation', () => {
  const row = (humans: GenerationRecord['humans'], survivors: GenerationRecord['survivors']): GenerationRecord => ({
    generation: 0, humans, survivors, outcome: 'ongoing',
  });
  const none = { run: 0, hide: 0, gather: 0, fight: 0 };

  test('averages shares and survival over towns and counts leaders and dead towns', () => {
    const [summary] = summarizeImitation([
      [row({ ...none, run: 10 }, { ...none, run: 5 })],
      [row({ ...none, fight: 6, run: 4 }, none)],
    ]);
    expect(summary!.share.run).toBeCloseTo(0.7);
    expect(summary!.share.fight).toBeCloseTo(0.3);
    expect(summary!.survival).toBeCloseTo(0.25);
    expect(summary!.townsWithoutSurvivors).toBe(1);
    expect(summary!.leading).toEqual({ run: 1, hide: 0, gather: 0, fight: 1 });
  });

  test('rejects towns of different lengths', () => {
    expect(() => summarizeImitation([[row(none, none)], []])).toThrow('length');
  });
});
