export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A building seen from above. Nobody can stand strictly inside it. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const GOLDEN_ANGLE = 2.399963;
const NO_PROGRESS = 1e-9;
/** A slide along a wall counts only if it keeps at least this share of the step. Otherwise the body steps sideways. */
const MIN_SLIDE_SHARE = 0.5;

const clamp = (value: number, size: number): number => Math.min(size, Math.max(0, value));

export const isBlocked = (point: Point, buildings: readonly Rect[]): boolean =>
  buildings.some(
    (rect) => point.x > rect.x && point.x < rect.x + rect.width && point.y > rect.y && point.y < rect.y + rect.height,
  );

/**
 * Where a body ends up when it tries to go from `from` to `to`.
 * It slides along a wall it meets at an angle, and steps sideways (on a side fixed by its id)
 * when it walks straight into one, so it finds its way round the corner.
 */
export function settle(from: Point, to: Point, id: number, size: number, buildings: readonly Rect[]): Point {
  if (!isBlocked(to, buildings)) return to;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const slides: readonly Point[] =
    Math.abs(dx) >= Math.abs(dy)
      ? [{ x: to.x, y: from.y }, { x: from.x, y: to.y }]
      : [{ x: from.x, y: to.y }, { x: to.x, y: from.y }];
  const step = Math.hypot(dx, dy);
  const moved = (point: Point): number => Math.hypot(point.x - from.x, point.y - from.y);
  const hasProgress = (point: Point): boolean => moved(point) > NO_PROGRESS && !isBlocked(point, buildings);
  const slide = slides.find((point) => hasProgress(point) && moved(point) >= step * MIN_SLIDE_SHARE);
  if (slide) return slide;

  // Sideways along the wall: first at a right angle to the step, then straight along the nearer axis.
  const side = id % 2 === 0 ? 1 : -1;
  const sideX = -dy * side;
  const sideY = dx * side;
  const alongAxis: Point =
    Math.abs(sideX) >= Math.abs(sideY)
      ? { x: from.x + Math.sign(sideX) * step, y: from.y }
      : { x: from.x, y: from.y + Math.sign(sideY) * step };
  const sidesteps = [{ x: from.x + sideX, y: from.y + sideY }, alongAxis].map((point) => ({
    x: clamp(point.x, size),
    y: clamp(point.y, size),
  }));
  return sidesteps.find(hasProgress) ?? from;
}

/**
 * Pushes bodies closer than `spacing` apart, each by half the overlap.
 * A push that would end inside a building is dropped.
 */
export function separate<T extends Point & { readonly id: number }>(
  bodies: readonly T[],
  spacing: number,
  size: number,
  buildings: readonly Rect[],
): readonly T[] {
  if (spacing <= 0) return bodies;
  return bodies.map((body) => {
    let pushX = 0;
    let pushY = 0;
    for (const other of bodies) {
      if (other.id === body.id) continue;
      const gap = Math.hypot(body.x - other.x, body.y - other.y);
      if (gap >= spacing) continue;
      // Two bodies on the very same spot part along one line fixed by their ids, in opposite directions.
      const angle = (body.id + other.id) * GOLDEN_ANGLE;
      const sign = body.id > other.id ? 1 : -1;
      const awayX = gap > 0 ? (body.x - other.x) / gap : Math.cos(angle) * sign;
      const awayY = gap > 0 ? (body.y - other.y) / gap : Math.sin(angle) * sign;
      pushX += (awayX * (spacing - gap)) / 2;
      pushY += (awayY * (spacing - gap)) / 2;
    }
    if (pushX === 0 && pushY === 0) return body;
    const pushed = { x: clamp(body.x + pushX, size), y: clamp(body.y + pushY, size) };
    return isBlocked(pushed, buildings) ? body : { ...body, ...pushed };
  });
}
