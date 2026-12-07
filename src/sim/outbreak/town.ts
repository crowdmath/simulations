import type { Rect } from './obstacles';

/** The town is cut into square blocks by roads. Buildings stand in every other block; the middle stays open. */
const BLOCKS_PER_SIDE = 5;
const BLOCK_SPACING = 20;
const FIRST_BLOCK_CENTRE = 10;
const MIN_BUILDING_SIDE = 8;
const SIDE_STEPS = 4;

const blockIndexes = Array.from({ length: BLOCKS_PER_SIDE }, (_, index) => index);

export const EP002_BUILDINGS: readonly Rect[] = blockIndexes.flatMap((column) =>
  blockIndexes
    .filter((row) => (column + row) % 2 === 1)
    .map((row): Rect => {
      const width = MIN_BUILDING_SIDE + ((column * 3 + row * 5) % SIDE_STEPS);
      const height = MIN_BUILDING_SIDE + ((column * 5 + row * 3) % SIDE_STEPS);
      return {
        x: FIRST_BLOCK_CENTRE + column * BLOCK_SPACING - width / 2,
        y: FIRST_BLOCK_CENTRE + row * BLOCK_SPACING - height / 2,
        width,
        height,
      };
    }),
);
