import { describe, expect, test } from 'vitest';
import { createRng } from '../rng';
import { OUTBREAK_DEFAULTS } from './experiments';
import {
  children, foundTown, mixOf, nextTowns, runTown, runWorld, summarizeWorld,
  type Resident, type TownResult, type WorldConfig,
} from './evolution';
import { BEHAVIORS } from './types';
import { runOutbreak } from './world';

const SMALL_TOWN = { ...OUTBREAK_DEFAULTS, days: 5, size: 40, buildings: [] };
const TEN_EACH = { run: 10, hide: 10, gather: 10, fight: 10 };

const config: WorldConfig = {
  seed: 1,
  towns: 3,
  generations: 4,
  mutationChance: 0,
  start: TEN_EACH,
  town: SMALL_TOWN,
};

const order = (residents: readonly Resident[]): readonly number[] =>
  residents.map((resident) => BEHAVIORS.indexOf(resident.plan));
const isSorted = (values: readonly number[]): boolean => values.every((value, index) => index === 0 || values[index - 1]! <= value);

describe('foundTown', () => {
  test('gives every first resident a founder number of their own, in the order of the plans', () => {
    const town = foundTown({ run: 2, hide: 1, gather: 0, fight: 3 }, 100);
    expect(town.map((resident) => resident.plan)).toEqual(['run', 'run', 'hide', 'fight', 'fight', 'fight']);
    expect(town.map((resident) => resident.founder)).toEqual([100, 101, 102, 103, 104, 105]);
  });
});

describe('children', () => {
  const parents: readonly Resident[] = [
    { plan: 'gather', founder: 7 },
    { plan: 'run', founder: 9 },
  ];

  test('fills the town with children who take the plan and the founder of a parent', () => {
    const town = children(parents, 50, 0, createRng(1));
    expect(town).toHaveLength(50);
    expect(town.every((child) => (child.plan === 'gather' && child.founder === 7) || (child.plan === 'run' && child.founder === 9))).toBe(true);
    expect(new Set(town.map((child) => child.founder)).size).toBe(2);
  });

  test('keeps the residents in the order of the plans, as the outbreak numbers them', () => {
    expect(isSorted(order(children(parents, 50, 0.5, createRng(2))))).toBe(true);
  });

  test('a child born different picks any plan but keeps its founder', () => {
    const town = children([{ plan: 'gather', founder: 7 }], 400, 1, createRng(3));
    expect(new Set(town.map((child) => child.plan)).size).toBe(BEHAVIORS.length);
    expect(town.every((child) => child.founder === 7)).toBe(true);
  });

  test('refuses a town without parents and a chance outside 0 to 1', () => {
    expect(() => children([], 10, 0, createRng(4))).toThrow('parents');
    expect(() => children(parents, 10, 1.5, createRng(4))).toThrow('mutationChance');
  });
});

describe('runTown', () => {
  test('names the residents who are healthy at the end, and agrees with the outbreak itself', () => {
    const residents = foundTown(TEN_EACH, 0);
    const result = runTown({ humans: mixOf(residents), seed: 11 }, SMALL_TOWN);
    const outbreak = runOutbreak({ ...SMALL_TOWN, humans: TEN_EACH, seed: 11 });
    const healthy = outbreak.history[outbreak.history.length - 1]!.healthy;
    const survivors = result.survivorIds.map((id) => residents[id]!);
    expect(mixOf(survivors)).toEqual(healthy);
    expect(result.outcome).toBe(outbreak.outcome);
    expect(result.endedOnDay).toBe(outbreak.endedOnDay);
  });

  test('a town where everybody runs leaves nobody', () => {
    const result = runTown({ humans: { run: 200, hide: 0, gather: 0, fight: 0 }, seed: 1 }, OUTBREAK_DEFAULTS);
    expect(result.survivorIds).toEqual([]);
    expect(result.outcome).toBe('overrun');
  });
});

describe('nextTowns', () => {
  const towns = [foundTown(TEN_EACH, 0), foundTown(TEN_EACH, 40)];
  const alive = (ids: readonly number[]): TownResult => ({ survivorIds: ids, outcome: 'contained', endedOnDay: 3 });

  test('each town is refilled by the children of its own survivors', () => {
    const next = nextTowns(towns, [alive([0, 1]), alive([39])], 0, createRng(5));
    expect(next.map((town) => town.residents.length)).toEqual([40, 40]);
    expect(next[0]!.residents.every((child) => child.founder <= 1)).toBe(true);
    expect(next[1]!.residents.every((child) => child.founder === 79 && child.plan === 'fight')).toBe(true);
    expect(next.map((town) => town.resettledFrom)).toEqual([null, null]);
  });

  test('a town with no survivors is resettled by the children of another town that has some', () => {
    const next = nextTowns(towns, [alive([]), alive([20, 21])], 0, createRng(6));
    expect(next[0]!.resettledFrom).toBe(1);
    expect(next[0]!.residents.every((child) => child.founder === 60 || child.founder === 61)).toBe(true);
    expect(next[0]!.residents).toHaveLength(40);
  });

  test('when no town has survivors, every town starts again with the people it had', () => {
    const next = nextTowns(towns, [alive([]), alive([])], 0, createRng(7));
    expect(next.map((town) => town.residents)).toEqual(towns);
    expect(next.map((town) => town.resettledFrom)).toEqual([null, null]);
  });
});

describe('runWorld', () => {
  test('gives the same history for the same seed, and another one for another seed', async () => {
    const first = await runWorld(config);
    expect(await runWorld(config)).toEqual(first);
    expect(await runWorld({ ...config, seed: 2 })).not.toEqual(first);
  });

  test('records every town in every generation, with the seed that replays its outbreak', async () => {
    const history = await runWorld(config);
    expect(history).toHaveLength(config.generations);
    for (const generation of history) {
      expect(generation.towns).toHaveLength(config.towns);
      for (const town of generation.towns) {
        const replay = runTown({ humans: town.humans, seed: town.seed }, SMALL_TOWN);
        expect(replay.survivorIds).toHaveLength(BEHAVIORS.reduce((sum, plan) => sum + town.survivors[plan], 0));
      }
    }
  });

  test('founders only ever die out', async () => {
    const history = await runWorld({ ...config, generations: 8 });
    const lines = history.map((generation) => generation.foundersLeft);
    expect(lines[0]).toBe(config.towns * 40);
    expect(isSorted([...lines].reverse())).toBe(true);
  });

  test('refuses a world it cannot run', async () => {
    await expect(runWorld({ ...config, towns: 0 })).rejects.toThrow('towns');
    await expect(runWorld({ ...config, generations: 0 })).rejects.toThrow('generations');
    await expect(runWorld({ ...config, mutationChance: -1 })).rejects.toThrow('mutationChance');
    await expect(runWorld({ ...config, start: { run: 0, hide: 0, gather: 0, fight: 0 } })).rejects.toThrow('start');
  });
});

describe('summarizeWorld', () => {
  test('averages the towns of each generation and counts the towns that were lost', async () => {
    const history = await runWorld(config);
    const summary = summarizeWorld(history);
    expect(summary).toHaveLength(config.generations);
    const [first] = summary;
    expect(BEHAVIORS.reduce((sum, plan) => sum + first!.share[plan], 0)).toBeCloseTo(1);
    expect(first!.share.run).toBeCloseTo(0.25);
    expect(first!.survival).toBeGreaterThanOrEqual(0);
    expect(first!.survival).toBeLessThanOrEqual(1);
    expect(first!.townsLost).toBe(history[0]!.towns.filter((town) => BEHAVIORS.every((plan) => town.survivors[plan] === 0)).length);
  });
});

describe('designed towns', () => {
  test('lists every split of the town in steps, each adding up to the town', async () => {
    const { designedMixes } = await import('./evolutionExperiments');

    const mixes = designedMixes(100);

    expect(mixes).toHaveLength(10);
    expect(mixes.every((mix) => mix.run + mix.hide + mix.gather + mix.fight === 200)).toBe(true);
    expect(new Set(mixes.map((mix) => JSON.stringify(mix))).size).toBe(10);
  });

  test('refuses a step that does not divide the town', async () => {
    const { designedMixes } = await import('./evolutionExperiments');

    expect(() => designedMixes(30)).toThrow('step must divide');
  });

  test('counts survivors by the plan their place in the town stands for', async () => {
    const { survivorsByPlan } = await import('./evolutionExperiments');

    const survivors = survivorsByPlan({ run: 2, hide: 0, gather: 3, fight: 1 }, [0, 2, 4, 5]);

    expect(survivors).toEqual({ run: 1, hide: 0, gather: 2, fight: 1 });
  });
});

describe('family lines', () => {
  test('records for every town how many residents descend from each founder, largest line first', async () => {
    const { runWorld } = await import('./evolution');
    const { OUTBREAK_DEFAULTS } = await import('./experiments');
    const start = { run: 5, hide: 0, gather: 10, fight: 5 };

    const history = await runWorld({ seed: 3, towns: 2, generations: 3, mutationChance: 0.01, start, town: { ...OUTBREAK_DEFAULTS, days: 10 } });

    for (const record of history) {
      for (const town of record.towns) {
        const counts = town.lines.map(([, count]) => count);
        expect(counts.reduce((sum, count) => sum + count, 0)).toBe(20);
        expect(town.lines).toHaveLength(town.foundersLeft);
        expect(counts).toEqual([...counts].sort((a, b) => b - a));
      }
    }
    expect(history[0]!.towns[1]!.lines.map(([founder]) => founder).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, index) => 20 + index));
  });
});
