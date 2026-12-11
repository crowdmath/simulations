import { describe, expect, test } from 'vitest';
import { createRng } from '../rng';
import type { OutbreakConfig, OutbreakState } from './types';
import { createOutbreak, stepOutbreak, traceOutbreak, validateOutbreakConfig } from './world';

/**
 * A world cut in two by a wall at x 19..22. The only way through is a door at y 15..25.
 * Rails along the top and bottom overlap the wall: a wall that only touches the edge of the world can be passed there.
 */
const WALL = [
  { x: 19, y: 0, width: 3, height: 15 },
  { x: 19, y: 25, width: 3, height: 15 },
  { x: 0, y: 0, width: 40, height: 2 },
  { x: 0, y: 38, width: 40, height: 2 },
];
const DOOR = { x: 19, y: 15, width: 3, height: 10 };

const base: OutbreakConfig = {
  seed: 1,
  days: 30,
  ticksPerDay: 10,
  size: 40,
  buildings: WALL,
  doors: [DOOR],
  zombieSpacing: 0,
  humans: { fight: 1 },
  initialZombies: 1,
  humanSpeed: 1.2,
  zombieSpeed: 1,
  humanSight: 30,
  zombieSight: 30,
  hiddenSight: 3,
  contactRadius: 1.5,
  supportRadius: 4,
  killChance: { run: 0.1, hide: 0.1, gather: 0.2, fight: 0.5 },
  supportBonus: 0.1,
  maxKillChance: 0.9,
  incubationTicks: 0,
  recoveryTicks: 0,
};

const facing = (overrides: Partial<OutbreakState> = {}): OutbreakState => ({
  tick: 0,
  humans: [{ id: 0, x: 10, y: 20, behavior: 'fight', bittenAt: null }],
  zombies: [{ id: 1, x: 30, y: 20, heading: 0 }],
  ...overrides,
});

const advance = (start: OutbreakState, config: OutbreakConfig, ticks: number): OutbreakState => {
  const rng = createRng(config.seed);
  let state = start;
  for (let tick = 0; tick < ticks; tick += 1) state = stepOutbreak(state, config, rng);
  return state;
};

describe('doors', () => {
  test('an open door lets the two sides meet', () => {
    const end = advance(facing(), base, 30);

    const untouched = end.zombies.length === 1 && end.humans.length === 1 && end.humans[0]!.bittenAt === null;
    expect(untouched).toBe(false);
  });

  test('shut doors keep everybody on their own side', () => {
    const config = { ...base, doorsShutAfter: 0 };
    const rng = createRng(1);
    let state = facing();

    for (let tick = 0; tick < 60; tick += 1) {
      state = stepOutbreak(state, config, rng);
      expect(state.humans[0]!.x).toBeLessThanOrEqual(19);
      expect(state.zombies[0]!.x).toBeGreaterThanOrEqual(22);
    }
    expect(state.doorsShut).toBe(true);
    expect(state.humans[0]!.bittenAt).toBeNull();
  });

  test('the doors shut the given time after the first zombie is on board', () => {
    const config: OutbreakConfig = {
      ...base, humans: { run: 30 }, initialZombies: 0, initialBitten: 1, incubationTicks: 5, doorsShutAfter: 3,
    };

    const states = traceOutbreak(config);

    const alarm = states.find((state) => state.zombies.length > 0)!.tick;
    const shut = states.find((state) => state.doorsShut)!.tick;
    expect(alarm).toBe(6);
    expect(shut).toBe(alarm + 3);
  });

  test('without the setting the doors stay open', () => {
    const states = traceOutbreak({ ...base, humans: { run: 30 }, initialZombies: 2 });

    expect(states.some((state) => state.doorsShut)).toBe(false);
  });

  test('somebody standing in a doorway is moved out when it shuts', () => {
    const start = facing({ humans: [{ id: 0, x: 20, y: 20, behavior: 'hide', bittenAt: null }] });

    const next = stepOutbreak(start, { ...base, doorsShutAfter: 0 }, createRng(1));

    const { x } = next.humans[0]!;
    expect(x <= 19 || x >= 22).toBe(true);
  });

  test('whoever is moved out stands clear of the shut door, so they can walk along it', () => {
    const start = facing({ humans: [{ id: 0, x: 20, y: 20, behavior: 'hide', bittenAt: null }] });

    const next = stepOutbreak(start, { ...base, doorsShutAfter: 0 }, createRng(1));

    const { x } = next.humans[0]!;
    expect(x < 19 || x > 22).toBe(true);
  });
});

describe('shut doors that let people through', () => {
  const config: OutbreakConfig = { ...base, doorsShutAfter: 0, shutDoorsStop: 'zombies', zombieSpeed: 0, contactRadius: 0 };

  test('a human walks through the shut door', () => {
    const end = advance(facing(), config, 15);

    expect(end.doorsShut).toBe(true);
    expect(end.humans[0]!.x).toBeGreaterThan(22);
  });

  test('a zombie does not', () => {
    const chase = { ...config, zombieSpeed: 1, humanSpeed: 0 };
    const start = facing({ humans: [{ id: 0, x: 10, y: 20, behavior: 'hide', bittenAt: null }] });

    const end = advance(start, { ...chase, hiddenSight: 30 }, 40);

    expect(end.zombies[0]!.x).toBeGreaterThanOrEqual(22);
  });
});

describe('evacuation', () => {
  /** The first zombie stands at the far left. The doors shut after 40 ticks. */
  const config: OutbreakConfig = {
    ...base, evacuate: true, doorsShutAfter: 40, zombieSpeed: 0, contactRadius: 0, humanSight: 5, zombieSight: 0,
  };
  const start = (): OutbreakState => ({
    tick: 0,
    humans: [
      { id: 0, x: 8, y: 30, behavior: 'run', bittenAt: null },
      { id: 1, x: 8, y: 10, behavior: 'hide', bittenAt: null },
      { id: 2, x: 30, y: 30, behavior: 'run', bittenAt: null },
    ],
    zombies: [{ id: 3, x: 3, y: 20, heading: 0 }],
  });
  const human = (state: OutbreakState, id: number) => state.humans.find((candidate) => candidate.id === id)!;

  test('a runner on the side of the first zombie leaves through the door before it shuts', () => {
    const end = advance(start(), config, 45);

    expect(end.doorsShut).toBe(true);
    expect(human(end, 0).x).toBeGreaterThan(22);
  });

  test('somebody hiding stays where they are', () => {
    const end = advance(start(), config, 45);

    expect(human(end, 1)).toMatchObject({ x: 8, y: 10 });
  });

  test('a runner on the other side does not walk to the door', () => {
    const end = advance(start(), config, 45);

    expect(human(end, 2)).toMatchObject({ x: 30, y: 30 });
  });

  test('without the order the runner stays on the side of the first zombie', () => {
    const end = advance(start(), { ...config, evacuate: false }, 45);

    expect(human(end, 0).x).toBeLessThan(19);
  });
});

describe('walls that block sight', () => {
  const hidden = (): OutbreakState => ({
    tick: 0,
    humans: [{ id: 0, x: 17, y: 5, behavior: 'run', bittenAt: null }],
    zombies: [{ id: 1, x: 24, y: 5, heading: Math.PI / 2 }],
  });
  const calm = { ...base, zombieSpeed: 0, contactRadius: 0 };

  test('a runner does not flee from a zombie behind a wall', () => {
    const next = stepOutbreak(hidden(), { ...calm, wallsBlockSight: true }, createRng(1));

    expect(next.humans[0]).toMatchObject({ x: 17, y: 5 });
  });

  test('a runner flees from the same zombie when walls do not block sight', () => {
    const next = stepOutbreak(hidden(), calm, createRng(1));

    expect(next.humans[0]!.x).toBeLessThan(17);
  });

  test('an open doorway does not block sight, a shut one does', () => {
    const throughDoor = (): OutbreakState => ({
      tick: 0,
      humans: [{ id: 0, x: 17, y: 20, behavior: 'run', bittenAt: null }],
      zombies: [{ id: 1, x: 24, y: 20, heading: 0 }],
    });
    const config = { ...calm, wallsBlockSight: true };

    const open = stepOutbreak(throughDoor(), config, createRng(1));
    const shut = stepOutbreak(throughDoor(), { ...config, doorsShutAfter: 0 }, createRng(1));

    expect(open.humans[0]!.x).toBeLessThan(17);
    expect(shut.humans[0]!.x).toBe(17);
  });
});

describe('passengers bitten before the start', () => {
  const config: OutbreakConfig = {
    ...base, doors: [], humans: { run: 10, fight: 10 }, initialZombies: 0, initialBitten: 2, incubationTicks: 4,
  };

  test('start as humans with a bite and turn after the incubation time', () => {
    const start = createOutbreak(config, createRng(1));
    const states = traceOutbreak(config);

    expect(start.zombies).toHaveLength(0);
    expect(start.humans.filter((human) => human.bittenAt === 0)).toHaveLength(2);
    expect(states[4]!.zombies).toHaveLength(0);
    expect(states[4]!.humans.filter((human) => human.bittenAt === 0)).toHaveLength(2);
    expect(states[5]!.humans.filter((human) => human.bittenAt === 0)).toHaveLength(0);
  });

  test('are spread over the plans on board', () => {
    const start = createOutbreak(config, createRng(1));

    const plans = start.humans.filter((human) => human.bittenAt === 0).map((human) => human.behavior);
    expect(plans).toEqual(['run', 'fight']);
  });
});

describe('validateOutbreakConfig', () => {
  test.each([
    ['doors', { doors: [{ x: 45, y: 0, width: 10, height: 5 }] }],
    ['doorsShutAfter', { doorsShutAfter: -1 }],
    ['doorsShutAfter', { doorsShutAfter: 1.5 }],
    ['initialBitten', { initialBitten: -1 }],
    ['initialBitten', { initialBitten: 5 }],
    ['shutDoorsStop', { shutDoorsStop: 'nobody' as never }],
    ['evacuate without doorsShutAfter', { evacuate: true }],
  ])('rejects a bad %s', (name, patch) => {
    expect(() => validateOutbreakConfig({ ...base, ...patch })).toThrow(`invalid outbreak config: ${name}`);
  });
});
