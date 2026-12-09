import type { Rect } from './obstacles';

export const BEHAVIORS = ['run', 'hide', 'gather', 'fight'] as const;
export type Behavior = (typeof BEHAVIORS)[number];

export interface OutbreakConfig {
  readonly seed: number;
  readonly days: number;
  readonly ticksPerDay: number;
  /** Side length of the square town. Positions are clamped to [0, size]. */
  readonly size: number;
  /** Buildings nobody can enter. They do not block sight. */
  readonly buildings: readonly Rect[];
  /** Zombies closer than this to each other are pushed apart. 0 turns it off. Humans are not pushed apart. */
  readonly zombieSpacing: number;
  readonly humans: Readonly<Partial<Record<Behavior, number>>>;
  readonly initialZombies: number;
  /** Distance moved per tick. */
  readonly humanSpeed: number;
  readonly zombieSpeed: number;
  /** How far a human notices zombies and other humans. */
  readonly humanSight: number;
  /** How far a zombie notices a human who is not hiding. */
  readonly zombieSight: number;
  /** How far a zombie notices a hiding human. */
  readonly hiddenSight: number;
  /** A zombie attacks the nearest human within this distance. */
  readonly contactRadius: number;
  /** Gatherers and fighters within this distance help the attacked human. */
  readonly supportRadius: number;
  /** Chance that an attacked human kills the zombie when alone. */
  readonly killChance: Readonly<Record<Behavior, number>>;
  /** Added to the kill chance per helper. */
  readonly supportBonus: number;
  readonly maxKillChance: number;
  /** Ticks between a bite and turning. The bitten human behaves as before until then. */
  readonly incubationTicks: number;
  /** Ticks after turning until a zombie is the person it was again. 0: zombies never recover. */
  readonly recoveryTicks: number;
}

export interface Human {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly behavior: Behavior;
  /** Tick of the bite, or null when healthy. */
  readonly bittenAt: number | null;
}

export interface Zombie {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  /** Direction of travel in radians while no human is in sight. */
  readonly heading: number;
  /** The plan this zombie followed as a human. Without one it never recovers. */
  readonly origin?: Behavior;
  /** Tick it turned. */
  readonly turnedAt?: number;
}

export interface OutbreakState {
  readonly tick: number;
  readonly humans: readonly Human[];
  readonly zombies: readonly Zombie[];
}

export interface DayRecord {
  readonly day: number;
  readonly healthy: Readonly<Record<Behavior, number>>;
  readonly incubating: number;
  readonly zombies: number;
  /** Zombies killed so far. They never come back. */
  readonly dead: number;
}

/** contained: no zombies and no bitten humans. overrun: no healthy humans. */
export type Outcome = 'contained' | 'overrun' | 'ongoing';

export interface OutbreakResult {
  readonly history: readonly DayRecord[];
  readonly outcome: Outcome;
  readonly endedOnDay: number;
}
