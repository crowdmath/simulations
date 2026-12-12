import { createRng, type Rng } from '../rng';
import { isBlocked, isSightBlocked, moveOut, separate, settle, type Point, type Rect } from './obstacles';
import {
  BEHAVIORS,
  type Behavior,
  type DayRecord,
  type Human,
  type OutbreakConfig,
  type OutbreakResult,
  type OutbreakState,
  type Outcome,
  type Zombie,
} from './types';

const FULL_TURN = Math.PI * 2;
/** Largest change of direction per tick for a zombie with no human in sight. */
const ZOMBIE_TURN = 0.6;
/** A gatherer stops walking once this close to the middle of the group. */
const GROUP_RADIUS = 2;
/** Reach that no distance satisfies. */
const NOT_REACHABLE = -1;
/** Tries to find a free spot for a new body before giving up. */
const MAX_PLACE_ATTEMPTS = 1000;
const HELPER_BEHAVIORS: readonly Behavior[] = ['gather', 'fight'];

const NON_NEGATIVE_FIELDS = [
  'initialZombies', 'humanSpeed', 'zombieSpeed', 'humanSight', 'zombieSight', 'hiddenSight',
  'contactRadius', 'supportRadius', 'supportBonus', 'incubationTicks', 'recoveryTicks', 'zombieSpacing',
] as const;

const isProbability = (value: number): boolean => Number.isFinite(value) && value >= 0 && value <= 1;
const isCount = (value: number): boolean => Number.isInteger(value) && value >= 0;

export function validateOutbreakConfig(config: OutbreakConfig): void {
  const fail = (name: string): never => {
    throw new Error(`invalid outbreak config: ${name}`);
  };
  if (!Number.isInteger(config.seed)) fail('seed');
  if (!Number.isInteger(config.days) || config.days < 1) fail('days');
  if (!Number.isInteger(config.ticksPerDay) || config.ticksPerDay < 1) fail('ticksPerDay');
  if (!Number.isFinite(config.size) || config.size <= 0) fail('size');
  for (const name of NON_NEGATIVE_FIELDS) {
    if (!Number.isFinite(config[name]) || config[name] < 0) fail(name);
  }
  if (!isCount(config.initialZombies)) fail('initialZombies');
  if (!isCount(config.incubationTicks)) fail('incubationTicks');
  if (!isCount(config.recoveryTicks)) fail('recoveryTicks');
  if (!isProbability(config.maxKillChance)) fail('maxKillChance');
  // A building may reach past the edge of the world (that blocks the edge itself), but part of it must lie inside.
  const isInside = (rect: OutbreakConfig['buildings'][number]): boolean =>
    [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) &&
    rect.width > 0 && rect.height > 0 && rect.x < config.size && rect.y < config.size &&
    rect.x + rect.width > 0 && rect.y + rect.height > 0;
  if (!config.buildings.every(isInside)) fail('buildings');
  if (!(config.doors ?? []).every(isInside)) fail('doors');
  if (config.doorsShutAfter !== undefined && !isCount(config.doorsShutAfter)) fail('doorsShutAfter');
  if (config.evacuate && config.doorsShutAfter === undefined) fail('evacuate without doorsShutAfter');
  if (!isCount(config.initialBitten ?? 0)) fail('initialBitten');
  if (!['everybody', 'zombies'].includes(config.shutDoorsStop ?? 'everybody')) fail('shutDoorsStop');
  for (const behavior of BEHAVIORS) {
    if (!isCount(config.humans[behavior] ?? 0)) fail('humans');
    if (!isProbability(config.killChance[behavior])) fail('killChance');
  }
  if ((config.initialBitten ?? 0) > plansOf(config).length) fail('initialBitten');
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (value: number, size: number): number => Math.min(size, Math.max(0, value));

/** Point reached by walking from `from` toward `to` (or away from it), at most `step` far. */
function walk(from: Point, to: Point, step: number, size: number, away = false): Point {
  const gap = distance(from, to);
  if (gap === 0) return from;
  const length = away ? -step : Math.min(step, gap);
  return {
    x: clamp(from.x + ((to.x - from.x) / gap) * length, size),
    y: clamp(from.y + ((to.y - from.y) / gap) * length, size),
  };
}

/** Walls nobody sees through. Empty when walls do not block sight. */
type Screens = readonly Rect[];
const NO_SCREENS: Screens = [];

function nearest<T extends Point>(
  from: Point,
  others: readonly T[],
  reach: (other: T) => number,
  screens: Screens = NO_SCREENS,
): T | null {
  let best: T | null = null;
  let bestGap = Infinity;
  for (const other of others) {
    const gap = distance(from, other);
    if (gap <= reach(other) && gap < bestGap && !isSightBlocked(from, other, screens)) {
      best = other;
      bestGap = gap;
    }
  }
  return best;
}

const plansOf = (config: Pick<OutbreakConfig, 'humans'>): readonly Behavior[] =>
  BEHAVIORS.flatMap((behavior) => Array.from({ length: config.humans[behavior] ?? 0 }, () => behavior));

/** `count` places out of `total`, evenly spread from the first. */
const spreadOver = (total: number, count: number): readonly number[] =>
  Array.from({ length: count }, (_, index) => Math.floor((index * total) / count));

/** The plans the first zombies had as residents: spread evenly over the plans of the town. */
export function firstZombieOrigins(config: Pick<OutbreakConfig, 'humans' | 'initialZombies'>): readonly Behavior[] {
  const plans = plansOf(config);
  if (plans.length === 0) return [];
  return spreadOver(plans.length, config.initialZombies).map((index) => plans[index]!);
}

export function createOutbreak(config: OutbreakConfig, rng: Rng): OutbreakState {
  validateOutbreakConfig(config);
  const place = (): Point => {
    for (let attempt = 0; attempt < MAX_PLACE_ATTEMPTS; attempt += 1) {
      const point = { x: rng.next() * config.size, y: rng.next() * config.size };
      if (!isBlocked(point, config.buildings)) return point;
    }
    throw new Error('invalid outbreak config: buildings leave no room to stand');
  };
  const behaviors = plansOf(config);
  const origins = firstZombieOrigins(config);
  const bitten = new Set(spreadOver(behaviors.length, config.initialBitten ?? 0));
  const humans = behaviors.map((behavior, id): Human => ({
    id, ...place(), behavior, bittenAt: bitten.has(id) ? 0 : null,
  }));
  const zombies = Array.from({ length: config.initialZombies }, (_, index): Zombie => ({
    id: humans.length + index,
    ...place(),
    heading: rng.next() * FULL_TURN,
    // The first zombies were residents too: their plans are spread evenly over the plans of the town.
    origin: origins[index],
    turnedAt: 0,
  }));
  return { tick: 0, humans, zombies };
}

function moveZombie(
  zombie: Zombie,
  humans: readonly Human[],
  config: OutbreakConfig,
  rng: Rng,
  screens: Screens,
): Zombie {
  const sightOf = (human: Human): number => (human.behavior === 'hide' ? config.hiddenSight : config.zombieSight);
  const target = nearest(zombie, humans, sightOf, screens);
  if (target) return { ...zombie, ...walk(zombie, target, config.zombieSpeed, config.size) };

  const heading = zombie.heading + (rng.next() - 0.5) * ZOMBIE_TURN;
  const x = zombie.x + Math.cos(heading) * config.zombieSpeed;
  const y = zombie.y + Math.sin(heading) * config.zombieSpeed;
  const hitWall = x < 0 || x > config.size || y < 0 || y > config.size;
  return {
    ...zombie,
    x: clamp(x, config.size),
    y: clamp(y, config.size),
    heading: hitWall ? rng.next() * FULL_TURN : heading,
  };
}

function wander(from: Point, config: OutbreakConfig, rng: Rng): Point {
  const angle = rng.next() * FULL_TURN;
  return {
    x: clamp(from.x + Math.cos(angle) * config.humanSpeed, config.size),
    y: clamp(from.y + Math.sin(angle) * config.humanSpeed, config.size),
  };
}

function moveHuman(human: Human, state: OutbreakState, config: OutbreakConfig, rng: Rng, screens: Screens): Human {
  const inSight = (): number => config.humanSight;
  const moved = (to: Point): Human => ({ ...human, ...to });
  switch (human.behavior) {
    case 'hide':
      return human;
    case 'run': {
      const threat = nearest(human, state.zombies, inSight, screens);
      return threat ? moved(walk(human, threat, config.humanSpeed, config.size, true)) : human;
    }
    case 'fight': {
      const prey = nearest(human, state.zombies, inSight, screens);
      return moved(prey ? walk(human, prey, config.humanSpeed, config.size) : wander(human, config, rng));
    }
    case 'gather': {
      // Bitten humans look healthy to the others, so they still count as part of the group.
      const others = state.humans.filter(
        (other) =>
          other.id !== human.id &&
          distance(human, other) <= config.humanSight &&
          !isSightBlocked(human, other, screens),
      );
      if (others.length === 0) return moved(wander(human, config, rng));
      const middle = {
        x: others.reduce((sum, other) => sum + other.x, 0) / others.length,
        y: others.reduce((sum, other) => sum + other.y, 0) / others.length,
      };
      return distance(human, middle) <= GROUP_RADIUS
        ? human
        : moved(walk(human, middle, config.humanSpeed, config.size));
    }
  }
}

interface ContactResult {
  readonly killed: ReadonlySet<number>;
  readonly bitten: ReadonlySet<number>;
}

/**
 * Each zombie, in random order, attacks the nearest healthy human in reach: the human kills it, or is bitten.
 * A human bitten earlier in the same tick is no longer attacked and no longer helps.
 */
function resolveContacts(
  humans: readonly Human[],
  zombies: readonly Zombie[],
  config: OutbreakConfig,
  rng: Rng,
): ContactResult {
  const killed = new Set<number>();
  const bitten = new Set<number>();
  const isHealthy = (human: Human): boolean => human.bittenAt === null && !bitten.has(human.id);
  for (const zombie of rng.shuffle(zombies)) {
    const victim = nearest(zombie, humans, (human) => (isHealthy(human) ? config.contactRadius : NOT_REACHABLE));
    if (!victim) continue;
    const helpers = humans.filter(
      (other) =>
        other.id !== victim.id &&
        isHealthy(other) &&
        HELPER_BEHAVIORS.includes(other.behavior) &&
        distance(victim, other) <= config.supportRadius,
    ).length;
    const chance = Math.min(config.maxKillChance, config.killChance[victim.behavior] + config.supportBonus * helpers);
    if (rng.chance(chance)) killed.add(zombie.id);
    else bitten.add(victim.id);
  }
  return { killed, bitten };
}

type FormerResident = Zombie & { readonly origin: Behavior; readonly turnedAt: number };

const canRecover = (zombie: Zombie, config: OutbreakConfig): zombie is FormerResident =>
  config.recoveryTicks > 0 && zombie.origin !== undefined && zombie.turnedAt !== undefined;

/** How far past a door somebody leaving walks, so they end up clear of it when it shuts. */
const PAST_THE_DOOR = 4;

interface Exits {
  /** True for a place between the same doors as the first zombie, up to the points past those doors. */
  holds(x: number): boolean;
  /** The point just past the nearest door out. */
  nearest(from: Point): Point;
}

/** The ways out of the stretch between two doors that holds `alarmX`. */
function exitsFrom(alarmX: number, doors: readonly Rect[]): Exits | null {
  // A doorway belongs half to each side, as the sections do: somebody who turns inside one is on the side of its middle.
  const middle = (door: Rect): number => door.x + door.width / 2;
  const before = doors.filter((door) => middle(door) <= alarmX);
  const after = doors.filter((door) => middle(door) > alarmX);
  const low = before.length > 0 ? before.reduce((a, b) => (b.x > a.x ? b : a)) : null;
  const high = after.length > 0 ? after.reduce((a, b) => (b.x < a.x ? b : a)) : null;
  if (!low && !high) return null;
  const points: readonly Point[] = [
    ...(low ? [{ x: low.x - PAST_THE_DOOR, y: low.y + low.height / 2 }] : []),
    ...(high ? [{ x: high.x + high.width + PAST_THE_DOOR, y: high.y + high.height / 2 }] : []),
  ];
  const from = low ? low.x - PAST_THE_DOOR : -Infinity;
  const to = high ? high.x + high.width + PAST_THE_DOOR : Infinity;
  return {
    // Somebody who has reached the point past the door is out, and behaves as usual again.
    holds: (x) => x > from && x < to,
    nearest: (point) => points.reduce((a, b) => (distance(point, b) < distance(point, a) ? b : a)),
  };
}

/** A shut door reaches this far into the walls around it, so nobody slips through along its edge. */
const DOOR_SEAL = 0.01;
const sealed = (door: Rect): Rect => ({
  x: door.x - DOOR_SEAL,
  y: door.y - DOOR_SEAL,
  width: door.width + DOOR_SEAL * 2,
  height: door.height + DOOR_SEAL * 2,
});

interface DoorState {
  readonly alarmAt: number | undefined;
  readonly alarmX: number | undefined;
  readonly doorsShut: true | undefined;
  /** True in the one step in which the doors go from open to shut. */
  readonly isShutting: boolean;
}

/** The alarm and the doors for this step: the alarm is raised once, by the first zombie on board. */
function doorsAt(state: OutbreakState, everybody: OutbreakState, config: OutbreakConfig): DoorState {
  const canShut = config.doorsShutAfter !== undefined;
  const firstZombie = everybody.zombies[0];
  const isAlarm = canShut && state.alarmAt === undefined && firstZombie !== undefined;
  const alarmAt = isAlarm ? state.tick : state.alarmAt;
  const alarmX = isAlarm ? firstZombie.x : state.alarmX;
  const isDue = alarmAt !== undefined && state.tick - alarmAt >= (config.doorsShutAfter ?? 0);
  const doorsShut = state.doorsShut ?? (isDue ? true : undefined);
  return { alarmAt, alarmX, doorsShut, isShutting: doorsShut === true && !state.doorsShut };
}

/** Advances one tick: bitten humans turn, recovered zombies are human again, everybody moves, then zombies attack. */
export function stepOutbreak(state: OutbreakState, config: OutbreakConfig, rng: Rng): OutbreakState {
  const hasTurned = (human: Human): boolean =>
    human.bittenAt !== null && state.tick - human.bittenAt >= config.incubationTicks;
  const turned = state.humans.filter(hasTurned);
  const hasRecovered = (zombie: Zombie): zombie is FormerResident =>
    canRecover(zombie, config) && state.tick - zombie.turnedAt >= config.recoveryTicks;
  const recovered = state.zombies.filter(hasRecovered);
  const everybody: OutbreakState = {
    tick: state.tick,
    humans: [
      ...state.humans.filter((human) => !hasTurned(human)),
      ...recovered.map((zombie): Human => ({
        id: zombie.id, x: zombie.x, y: zombie.y, behavior: zombie.origin, bittenAt: null,
      })),
    ],
    zombies: [
      ...state.zombies.filter((zombie) => !hasRecovered(zombie)),
      ...turned.map((human): Zombie => ({
        id: human.id,
        x: human.x,
        y: human.y,
        heading: rng.next() * FULL_TURN,
        origin: human.behavior,
        turnedAt: state.tick,
      })),
    ],
  };

  const { alarmAt, alarmX, doorsShut, isShutting } = doorsAt(state, everybody, config);
  const doors = config.doors ?? [];
  const shutDoors = doorsShut ? doors.map(sealed) : [];
  const walls = doorsShut ? [...config.buildings, ...shutDoors] : config.buildings;
  const screens = config.wallsBlockSight ? walls : NO_SCREENS;
  // Whoever stands in a doorway as it shuts is put just clear of the shut door, free to walk on.
  const before: OutbreakState = isShutting
    ? {
        tick: everybody.tick,
        humans: everybody.humans.map((human) => moveOut(human, shutDoors)),
        zombies: everybody.zombies.map((zombie) => moveOut(zombie, shutDoors)),
      }
    : everybody;

  const exits = config.evacuate && alarmX !== undefined && !doorsShut ? exitsFrom(alarmX, doors) : null;
  const leaving = (human: Human): Point | null =>
    exits && human.behavior === 'run' && exits.holds(human.x) ? exits.nearest(human) : null;

  const targets = before.humans.filter((human) => human.bittenAt === null);
  const humanWalls = config.shutDoorsStop === 'zombies' ? config.buildings : walls;
  const around = <T extends Point & { readonly id: number }>(from: T, to: T, blocks: readonly Rect[] = walls): T => ({
    ...to,
    ...settle(from, to, from.id, config.size, blocks),
  });
  // A zombie turned aside by a building keeps walking the way it actually went.
  const redirected = (from: Zombie, wanted: Zombie): Zombie => {
    const to = around(from, wanted);
    const wasTurned = to.x !== wanted.x || to.y !== wanted.y;
    const hasMoved = to.x !== from.x || to.y !== from.y;
    return wasTurned && hasMoved ? { ...to, heading: Math.atan2(to.y - from.y, to.x - from.x) } : to;
  };
  const walked = before.zombies.map((zombie) => redirected(zombie, moveZombie(zombie, targets, config, rng, screens)));
  const zombies = separate(walked, config.zombieSpacing, config.size, walls);
  const humans = before.humans.map((human) => {
    const exit = leaving(human);
    const wanted = exit
      ? { ...human, ...walk(human, exit, config.humanSpeed, config.size) }
      : moveHuman(human, before, config, rng, screens);
    return around(human, wanted, humanWalls);
  });
  const { killed, bitten } = resolveContacts(humans, zombies, config, rng);

  return {
    tick: state.tick + 1,
    humans: humans.map((human) => (bitten.has(human.id) ? { ...human, bittenAt: state.tick } : human)),
    zombies: zombies.filter((zombie) => !killed.has(zombie.id)),
    ...(alarmAt === undefined ? {} : { alarmAt, alarmX }),
    ...(doorsShut ? { doorsShut } : {}),
  };
}

function record(day: number, state: OutbreakState, bodies: number): DayRecord {
  const count = (behavior: Behavior): number =>
    state.humans.filter((human) => human.behavior === behavior && human.bittenAt === null).length;
  return {
    day,
    healthy: { run: count('run'), hide: count('hide'), gather: count('gather'), fight: count('fight') },
    incubating: state.humans.filter((human) => human.bittenAt !== null).length,
    zombies: state.zombies.length,
    dead: bodies - state.humans.length - state.zombies.length,
  };
}

export function outcomeOf(state: OutbreakState, config: OutbreakConfig): Outcome {
  const isLost = state.humans.length === 0 && !state.zombies.some((zombie) => canRecover(zombie, config));
  if (isLost) return 'overrun';
  const isClean = state.zombies.length === 0 && state.humans.every((human) => human.bittenAt === null);
  return isClean ? 'contained' : 'ongoing';
}

/** Every state from the start, one per tick, until one side is gone at the end of a day or the days run out. */
export function traceOutbreak(config: OutbreakConfig): readonly OutbreakState[] {
  const rng = createRng(config.seed);
  const states: OutbreakState[] = [createOutbreak(config, rng)];
  const latest = (): OutbreakState => states[states.length - 1]!;
  for (let day = 0; day < config.days && outcomeOf(latest(), config) === 'ongoing'; day += 1) {
    for (let tick = 0; tick < config.ticksPerDay; tick += 1) {
      states.push(stepOutbreak(latest(), config, rng));
    }
  }
  return states;
}

/** Runs day by day until one side is gone or the days run out. */
export function runOutbreak(config: OutbreakConfig): OutbreakResult {
  const states = traceOutbreak(config);
  const bodies = states[0]!.humans.length + states[0]!.zombies.length;
  const history = states
    .filter((_, index) => index % config.ticksPerDay === 0)
    .map((state, day) => record(day, state, bodies));
  return { history, outcome: outcomeOf(states[states.length - 1]!, config), endedOnDay: history.length - 1 };
}
