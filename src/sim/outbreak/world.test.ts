import { describe, expect, test } from 'vitest';
import { createRng } from '../rng';
import type { OutbreakConfig, OutbreakState } from './types';
import { createOutbreak, runOutbreak, traceOutbreak, stepOutbreak, validateOutbreakConfig } from './world';

const base: OutbreakConfig = {
  seed: 1,
  days: 30,
  ticksPerDay: 10,
  size: 60,
  buildings: [],
  zombieSpacing: 0,
  humans: { run: 20, hide: 20, gather: 20, fight: 20 },
  initialZombies: 4,
  humanSpeed: 1.2,
  zombieSpeed: 1,
  humanSight: 12,
  zombieSight: 12,
  hiddenSight: 3,
  contactRadius: 1.5,
  supportRadius: 4,
  killChance: { run: 0.1, hide: 0.1, gather: 0.2, fight: 0.5 },
  supportBonus: 0.1,
  maxKillChance: 0.9,
  incubationTicks: 0,
  recoveryTicks: 0,
};

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const lastDay = (config: OutbreakConfig) => {
  const result = runOutbreak(config);
  return { result, final: result.history[result.history.length - 1]! };
};
const healthyTotal = (record: { healthy: Record<string, number> }) =>
  Object.values(record.healthy).reduce((sum, value) => sum + value, 0);

describe('validateOutbreakConfig', () => {
  test('accepts the base config', () => {
    expect(() => validateOutbreakConfig(base)).not.toThrow();
  });

  test.each([
    ['seed', { seed: 1.5 }],
    ['days', { days: 0 }],
    ['buildings', { buildings: [{ x: 70, y: 50, width: 20, height: 5 }] }],
    ['buildings', { buildings: [{ x: -20, y: 50, width: 20, height: 5 }] }],
    ['buildings', { buildings: [{ x: 5, y: 5, width: 0, height: 5 }] }],
    ['zombieSpacing', { zombieSpacing: -1 }],
    ['buildings', { buildings: [{ x: Number.NaN, y: 5, width: 5, height: 5 }] }],
    ['ticksPerDay', { ticksPerDay: 0 }],
    ['size', { size: -1 }],
    ['initialZombies', { initialZombies: -1 }],
    ['humans', { humans: { run: -1 } }],
    ['humans', { humans: { run: 1.5 } }],
    ['humanSpeed', { humanSpeed: -1 }],
    ['maxKillChance', { maxKillChance: 1.5 }],
    ['killChance', { killChance: { ...base.killChance, fight: 2 } }],
    ['incubationTicks', { incubationTicks: -1 }],
    ['recoveryTicks', { recoveryTicks: -1 }],
    ['recoveryTicks', { recoveryTicks: 1.5 }],
  ])('rejects an invalid %s', (name, patch) => {
    expect(() => validateOutbreakConfig({ ...base, ...patch } as OutbreakConfig)).toThrow(name);
  });
});

test('a building may reach past the edge of the town when part of it is inside', () => {
  expect(() => validateOutbreakConfig({ ...base, buildings: [{ x: -1, y: 20, width: 6, height: 5 }, { x: 50, y: 55, width: 20, height: 10 }] })).not.toThrow();
});

describe('createOutbreak', () => {
  test('places every human and zombie inside the town', () => {
    const state = createOutbreak(base, createRng(base.seed));
    expect(state.humans).toHaveLength(80);
    expect(state.zombies).toHaveLength(4);
    for (const body of [...state.humans, ...state.zombies]) {
      expect(body.x).toBeGreaterThanOrEqual(0);
      expect(body.x).toBeLessThanOrEqual(base.size);
      expect(body.y).toBeGreaterThanOrEqual(0);
      expect(body.y).toBeLessThanOrEqual(base.size);
    }
    expect(new Set([...state.humans, ...state.zombies].map((body) => body.id)).size).toBe(84);
  });
});

describe('stepOutbreak', () => {
  const one = (state: Omit<OutbreakState, 'tick'>, patch: Partial<OutbreakConfig> = {}) =>
    stepOutbreak({ tick: 0, ...state }, { ...base, ...patch }, createRng(3));

  test('does not change the state it was given', () => {
    const state = createOutbreak(base, createRng(base.seed));
    const snapshot = JSON.stringify(state);
    stepOutbreak(state, base, createRng(2));
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  test('a hiding human stays in place', () => {
    const next = one({
      humans: [{ id: 0, x: 10, y: 10, behavior: 'hide', bittenAt: null }],
      zombies: [{ id: 1, x: 30, y: 30, heading: 0 }],
    });
    expect(next.humans[0]).toMatchObject({ x: 10, y: 10 });
  });

  test('a runner moves away from a zombie in sight', () => {
    const human = { id: 0, x: 30, y: 30, behavior: 'run' as const, bittenAt: null };
    const zombie = { id: 1, x: 35, y: 30, heading: 0 };
    const next = one({ humans: [human], zombies: [zombie] });
    expect(next.humans[0]!.x).toBeCloseTo(30 - base.humanSpeed);
    expect(next.zombies[0]!.x).toBeCloseTo(35 - base.zombieSpeed);
  });

  test('a fighter moves toward a zombie in sight', () => {
    const next = one({
      humans: [{ id: 0, x: 30, y: 30, behavior: 'fight', bittenAt: null }],
      zombies: [{ id: 1, x: 40, y: 30, heading: 0 }],
    });
    expect(next.humans[0]!.x).toBeCloseTo(30 + base.humanSpeed);
  });

  test('a gatherer moves toward another human in sight', () => {
    const next = one({
      humans: [
        { id: 0, x: 30, y: 30, behavior: 'gather', bittenAt: null },
        { id: 1, x: 38, y: 30, behavior: 'hide', bittenAt: null },
      ],
      zombies: [],
    });
    expect(next.humans[0]!.x).toBeCloseTo(30 + base.humanSpeed);
  });

  test('a zombie does not notice a hiding human outside the hidden sight', () => {
    const state = {
      humans: [{ id: 0, x: 30, y: 30, behavior: 'hide' as const, bittenAt: null }],
      zombies: [{ id: 1, x: 38, y: 30, heading: Math.PI / 2 }],
    };
    const next = one(state);
    expect(distance(next.zombies[0]!, state.humans[0]!)).toBeGreaterThan(7.5);
  });

  test('a human who cannot kill is bitten on contact and turns after the incubation', () => {
    const config = { killChance: { run: 0, hide: 0, gather: 0, fight: 0 }, incubationTicks: 2 };
    const start = {
      humans: [{ id: 0, x: 30, y: 30, behavior: 'hide' as const, bittenAt: null }],
      zombies: [{ id: 1, x: 31, y: 30, heading: 0 }],
    };
    const bitten = one(start, config);
    expect(bitten.humans[0]!.bittenAt).toBe(0);
    expect(bitten.zombies).toHaveLength(1);
    const waiting = stepOutbreak(bitten, { ...base, ...config }, createRng(4));
    expect(waiting.humans).toHaveLength(1);
    const turned = stepOutbreak(waiting, { ...base, ...config }, createRng(5));
    expect(turned.humans).toHaveLength(0);
    expect(turned.zombies.map((zombie) => zombie.id).sort()).toEqual([0, 1]);
  });

  test('a zombie does not attack a human who is already bitten', () => {
    const next = one({
      humans: [{ id: 0, x: 30, y: 30, behavior: 'hide', bittenAt: 0 }],
      zombies: [{ id: 1, x: 31, y: 30, heading: 0 }],
    }, { incubationTicks: 50, killChance: { run: 1, hide: 1, gather: 1, fight: 1 }, maxKillChance: 1 });
    expect(next.zombies).toHaveLength(1);
    expect(next.humans[0]!.bittenAt).toBe(0);
  });

  test('two zombies on one human who cannot kill bite once and leave the neighbor to the other', () => {
    const next = one({
      humans: [
        { id: 0, x: 30, y: 30, behavior: 'hide', bittenAt: null },
        { id: 1, x: 30, y: 31, behavior: 'hide', bittenAt: null },
      ],
      zombies: [{ id: 2, x: 31, y: 30, heading: 0 }, { id: 3, x: 29, y: 30, heading: 0 }],
    }, { killChance: { run: 0, hide: 0, gather: 0, fight: 0 }, supportBonus: 0, incubationTicks: 5 });
    expect(next.humans.map((human) => human.bittenAt)).toEqual([0, 0]);
  });

  test('a bitten human does not help', () => {
    const next = one({
      humans: [
        { id: 0, x: 30, y: 30, behavior: 'hide', bittenAt: null },
        { id: 1, x: 30, y: 33, behavior: 'fight', bittenAt: 0 },
      ],
      zombies: [{ id: 2, x: 31, y: 30, heading: 0 }],
    }, { killChance: { run: 0, hide: 0, gather: 0, fight: 0 }, supportBonus: 1, maxKillChance: 1, incubationTicks: 50, humanSpeed: 0 });
    expect(next.zombies).toHaveLength(1);
    expect(next.humans[0]!.bittenAt).toBe(0);
  });

  test('a human who always kills removes the zombie and stays healthy', () => {
    const next = one(
      {
        humans: [{ id: 0, x: 30, y: 30, behavior: 'fight', bittenAt: null }],
        zombies: [{ id: 1, x: 31, y: 30, heading: 0 }],
      },
      { killChance: { run: 1, hide: 1, gather: 1, fight: 1 }, maxKillChance: 1 },
    );
    expect(next.zombies).toHaveLength(0);
    expect(next.humans[0]!.bittenAt).toBeNull();
  });

  test('helpers nearby raise the kill chance', () => {
    const kills = (helpers: number) => {
      let count = 0;
      for (let seed = 1; seed <= 400; seed += 1) {
        const humans = [
          { id: 0, x: 30, y: 30, behavior: 'hide' as const, bittenAt: null },
          ...Array.from({ length: helpers }, (_, index) => ({
            id: index + 10, x: 29, y: 30 + index, behavior: 'hide' as const, bittenAt: null,
          })),
        ].map((human, index) => (index === 0 ? human : { ...human, behavior: 'gather' as const }));
        const next = stepOutbreak(
          { tick: 0, humans, zombies: [{ id: 1, x: 31, y: 30, heading: 0 }] },
          { ...base, humanSpeed: 0, supportBonus: 0.3 },
          createRng(seed),
        );
        if (next.zombies.length === 0) count += 1;
      }
      return count;
    };
    expect(kills(2)).toBeGreaterThan(kills(0) + 100);
  });
});

describe('runOutbreak', () => {
  test('returns the same result for the same seed', () => {
    expect(runOutbreak(base)).toEqual(runOutbreak(base));
  });

  test('is contained on day 0 when there are no zombies', () => {
    const { result, final } = lastDay({ ...base, initialZombies: 0 });
    expect(result.outcome).toBe('contained');
    expect(result.endedOnDay).toBe(0);
    expect(healthyTotal(final)).toBe(80);
  });

  test('is contained without losses when every human always kills', () => {
    const { result, final } = lastDay({
      ...base,
      killChance: { run: 1, hide: 1, gather: 1, fight: 1 },
      maxKillChance: 1,
      humans: { fight: 80 },
    });
    expect(result.outcome).toBe('contained');
    expect(final.healthy.fight).toBe(80);
  });

  test('is overrun when nobody can kill and zombies are faster', () => {
    const { result, final } = lastDay({
      ...base,
      days: 200,
      zombieSpeed: 2,
      zombieSight: 100,
      hiddenSight: 100,
      killChance: { run: 0, hide: 0, gather: 0, fight: 0 },
      supportBonus: 0,
    });
    expect(result.outcome).toBe('overrun');
    expect(healthyTotal(final)).toBe(0);
    expect(final.zombies).toBe(84);
  });

  test('never has more bodies than it started with', () => {
    const { result } = lastDay({ ...base, incubationTicks: 20 });
    for (const record of result.history) {
      expect(healthyTotal(record) + record.incubating + record.zombies).toBeLessThanOrEqual(84);
    }
    expect(result.history[0]!.day).toBe(0);
  });

  test('reports ongoing when both sides remain at the end', () => {
    const { result } = lastDay({ ...base, days: 1, size: 500, humans: { hide: 10 }, initialZombies: 1 });
    expect(result.outcome).toBe('ongoing');
    expect(result.endedOnDay).toBe(1);
  });
});

describe('traceOutbreak', () => {
  test('has one state per tick and matches the daily history', () => {
    const states = traceOutbreak(base);
    const result = runOutbreak(base);
    expect(states).toHaveLength(result.endedOnDay * base.ticksPerDay + 1);
    expect(states.map((state) => state.tick)).toEqual(states.map((_, index) => index));
    expect(states[states.length - 1]!.zombies).toHaveLength(result.history[result.history.length - 1]!.zombies);
  });
});

describe('a town with buildings', () => {
  const town: OutbreakConfig = {
    ...base,
    buildings: [{ x: 10, y: 10, width: 12, height: 12 }, { x: 35, y: 30, width: 10, height: 15 }],
    zombieSpacing: 1,
  };
  const inside = (body: { x: number; y: number }) =>
    town.buildings.some((b) => body.x > b.x && body.x < b.x + b.width && body.y > b.y && body.y < b.y + b.height);

  test('nobody ever stands inside a building', () => {
    for (const state of traceOutbreak(town)) {
      expect([...state.humans, ...state.zombies].filter(inside)).toEqual([]);
    }
  });

  test('zombies chasing the same human do not end on the same spot', () => {
    const next = stepOutbreak(
      {
        tick: 0,
        humans: [{ id: 0, x: 50, y: 50, behavior: 'hide', bittenAt: null }],
        zombies: [{ id: 1, x: 50, y: 52, heading: 0 }, { id: 2, x: 50, y: 52, heading: 0 }],
      },
      { ...town, killChance: { run: 0, hide: 0, gather: 0, fight: 0 }, incubationTicks: 9 },
      createRng(1),
    );
    expect(distance(next.zombies[0]!, next.zombies[1]!)).toBeGreaterThan(0.5);
  });

  test('a wandering zombie turned aside by a building heads the way it went', () => {
    const next = stepOutbreak(
      { tick: 0, humans: [], zombies: [{ id: 2, x: 9.5, y: 16, heading: 0 }] },
      town,
      createRng(1),
    );
    const zombie = next.zombies[0]!;
    expect(inside(zombie)).toBe(false);
    expect(Math.abs(Math.sin(zombie.heading))).toBeGreaterThan(0.9);
  });

  test('a zombie finds its way round a building to a human it can see', () => {
    let state: OutbreakState = {
      tick: 0,
      humans: [{ id: 0, x: 16, y: 26, behavior: 'hide', bittenAt: null }],
      zombies: [{ id: 1, x: 16, y: 6, heading: 0 }],
    };
    const config = { ...town, zombieSight: 100, hiddenSight: 100, killChance: { run: 0, hide: 0, gather: 0, fight: 0 }, incubationTicks: 999 };
    for (let tick = 0; tick < 60 && state.humans[0]!.bittenAt === null; tick += 1) {
      state = stepOutbreak(state, config, createRng(tick));
    }
    expect(state.humans[0]!.bittenAt).not.toBeNull();
  });
});

describe('a town where zombies recover', () => {
  const harmless = { killChance: { run: 0, hide: 0, gather: 0, fight: 0 }, contactRadius: 0 };

  test('the first zombies were residents, spread evenly over the plans of the town', () => {
    const state = createOutbreak({ ...base, humans: { run: 30, fight: 10 }, initialZombies: 4 }, createRng(1));
    expect(state.zombies.map((zombie) => zombie.origin)).toEqual(['run', 'run', 'run', 'fight']);
    expect(state.zombies.every((zombie) => zombie.turnedAt === 0)).toBe(true);
  });

  test('the first zombies have no plan to return to in a town without humans', () => {
    const state = createOutbreak({ ...base, humans: {}, initialZombies: 2 }, createRng(1));
    expect(state.zombies.map((zombie) => zombie.origin)).toEqual([undefined, undefined]);
  });

  test('placing the first zombies does not depend on recovery', () => {
    const places = (recoveryTicks: number) =>
      createOutbreak({ ...base, recoveryTicks }, createRng(7)).zombies.map(({ x, y, heading }) => ({ x, y, heading }));
    expect(places(30)).toEqual(places(0));
  });

  test('a zombie turns back into the person it was once the recovery time has passed', () => {
    const config = { ...base, ...harmless, recoveryTicks: 3 };
    const state: OutbreakState = {
      tick: 5,
      humans: [],
      zombies: [
        { id: 4, x: 20, y: 20, heading: 0, origin: 'hide', turnedAt: 2 },
        { id: 5, x: 40, y: 40, heading: 0, origin: 'run', turnedAt: 3 },
      ],
    };
    const next = stepOutbreak(state, config, createRng(1));
    expect(next.humans).toEqual([{ id: 4, x: 20, y: 20, behavior: 'hide', bittenAt: null }]);
    expect(next.zombies.map((zombie) => zombie.id)).toEqual([5]);
  });

  test('a bitten human remembers the plan and the tick of turning', () => {
    const config = { ...base, killChance: harmless.killChance, recoveryTicks: 50 };
    const state: OutbreakState = {
      tick: 0,
      humans: [{ id: 0, x: 30, y: 30, behavior: 'hide', bittenAt: null }],
      zombies: [{ id: 1, x: 31, y: 30, heading: 0 }],
    };
    const bitten = stepOutbreak(state, config, createRng(3));
    const turned = stepOutbreak(bitten, config, createRng(4));
    expect(turned.zombies.find((zombie) => zombie.id === 0)).toMatchObject({ origin: 'hide', turnedAt: 1 });
  });

  test('nobody recovers when the recovery time is 0, or without a plan to return to', () => {
    const state: OutbreakState = {
      tick: 100,
      humans: [],
      zombies: [{ id: 1, x: 20, y: 20, heading: 0, origin: 'run', turnedAt: 0 }, { id: 2, x: 40, y: 40, heading: 0 }],
    };
    expect(stepOutbreak(state, { ...base, ...harmless }, createRng(1)).humans).toHaveLength(0);
    const next = stepOutbreak(state, { ...base, ...harmless, recoveryTicks: 10 }, createRng(1));
    expect(next.humans.map((human) => human.id)).toEqual([1]);
  });

  test('is contained with everybody healthy when zombies recover before they bite', () => {
    const { result, final } = lastDay({ ...base, ...harmless, humans: { hide: 20 }, recoveryTicks: 5 });
    expect(result.outcome).toBe('contained');
    expect(result.endedOnDay).toBe(1);
    expect(final.healthy.hide).toBe(24);
    expect(final.dead).toBe(0);
  });

  test('is not overrun while zombies can still recover', () => {
    const config = {
      ...base, humans: { hide: 1 }, initialZombies: 3, size: 4, zombieSight: 100, hiddenSight: 100,
      killChance: harmless.killChance, recoveryTicks: 15,
    };
    const { result } = lastDay(config);
    expect(result.history[1]).toMatchObject({ zombies: 4 });
    expect(result.endedOnDay).toBe(30);
  });

  test('counts the zombies that were killed as dead', () => {
    const { result, final } = lastDay({
      ...base, killChance: { run: 1, hide: 1, gather: 1, fight: 1 }, zombieSight: 100, hiddenSight: 100,
    });
    expect(result.outcome).toBe('contained');
    expect(final.dead).toBe(4);
    expect(result.history[0]!.dead).toBe(0);
  });
});
