import type { Rect } from './obstacles';

/** The ship seen from above: a long hull cut into sections by walls, each wall with one doorway in the middle. */
export const SHIP_LENGTH = 300;
/** The hull lies between these two lines. The sea is on both sides. */
export const HULL_PORT = 10;
export const HULL_STARBOARD = 54;
export const SHIP_MIDLINE = (HULL_PORT + HULL_STARBOARD) / 2;
export const WALL_THICKNESS = 3;

export const STANDARD_SECTIONS = 5;
export const STANDARD_DOOR_WIDTH = 8;

/** Walls and the sea overlap by this much, so nobody slips along the line where they meet. */
const OVERLAP = 1;

/**
 * The sea on both sides. It reaches past the edge of the world: the edge itself would otherwise be a line
 * anybody could walk along, round the outside of the hull and of every wall.
 */
export const SHIP_SEA: readonly Rect[] = [
  { x: -OVERLAP, y: -OVERLAP, width: SHIP_LENGTH + OVERLAP * 2, height: HULL_PORT + OVERLAP },
  { x: -OVERLAP, y: HULL_STARBOARD, width: SHIP_LENGTH + OVERLAP * 2, height: SHIP_LENGTH - HULL_STARBOARD + OVERLAP },
];

/** Blocks of cabins: a corridor down the middle, a walkway along each side, a passage across between the blocks. */
const CABIN_BLOCK = { length: 20, depth: 10, fromSide: 6 } as const;
const CABIN_BLOCK_STARTS = [68, 92, 188, 212] as const;

const CABINS: readonly Rect[] = CABIN_BLOCK_STARTS.flatMap((x) =>
  [HULL_PORT + CABIN_BLOCK.fromSide, HULL_STARBOARD - CABIN_BLOCK.fromSide - CABIN_BLOCK.depth].map(
    (y): Rect => ({ x, y, width: CABIN_BLOCK.length, height: CABIN_BLOCK.depth }),
  ),
);

/** The galley amidships and the pool near the stern. People walk round them. */
export const SHIP_GALLEY: Rect = { x: 127, y: 27, width: 16, height: 10 };
export const SHIP_POOL: Rect = { x: 247, y: 26, width: 16, height: 12 };
export const SHIP_CABINS: readonly Rect[] = CABINS;
export const SHIP_FITTINGS: readonly Rect[] = [...CABINS, SHIP_GALLEY, SHIP_POOL];

export interface ShipOptions {
  /** Sections along the ship. 1: no walls across. */
  readonly sections?: number;
  readonly doorWidth?: number;
  /** False: an empty hull, without cabins, galley and pool. */
  readonly fittings?: boolean;
}

export interface Ship {
  readonly sections: number;
  /** Everything nobody can walk through while the doors are open: the sea, the walls across, the fittings. */
  readonly buildings: readonly Rect[];
  readonly doors: readonly Rect[];
  /** The walls across, without the doorways. */
  readonly walls: readonly Rect[];
}

export function buildShip(options: ShipOptions = {}): Ship {
  const sections = options.sections ?? STANDARD_SECTIONS;
  const doorWidth = options.doorWidth ?? STANDARD_DOOR_WIDTH;
  if (!Number.isInteger(sections) || sections < 1) throw new Error('invalid ship: sections');
  if (!(doorWidth > 0) || doorWidth >= HULL_STARBOARD - HULL_PORT) throw new Error('invalid ship: doorWidth');
  const wallXs = Array.from(
    { length: sections - 1 },
    (_, index) => ((index + 1) * SHIP_LENGTH) / sections - WALL_THICKNESS / 2,
  );
  const doorTop = SHIP_MIDLINE - doorWidth / 2;
  const doorBottom = SHIP_MIDLINE + doorWidth / 2;
  const walls = wallXs.flatMap((x): Rect[] => [
    { x, y: HULL_PORT - OVERLAP, width: WALL_THICKNESS, height: doorTop - HULL_PORT + OVERLAP },
    { x, y: doorBottom, width: WALL_THICKNESS, height: HULL_STARBOARD - doorBottom + OVERLAP },
  ]);
  const doors = wallXs.map((x): Rect => ({ x, y: doorTop, width: WALL_THICKNESS, height: doorWidth }));
  const fittings = options.fittings === false ? [] : SHIP_FITTINGS;
  return { sections, buildings: [...SHIP_SEA, ...walls, ...fittings], doors, walls };
}

/** Section (0 at the bow) that holds this point along a ship with that many sections. */
export const sectionOf = (x: number, sections: number = STANDARD_SECTIONS): number =>
  Math.min(sections - 1, Math.max(0, Math.floor((x / SHIP_LENGTH) * sections)));
