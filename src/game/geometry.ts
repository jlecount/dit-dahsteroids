export interface Vec {
  x: number;
  y: number;
}

export interface World {
  width: number;
  height: number;
}

/** Shortest signed offset from `from` to `to` along one wrapping axis. */
export function wrapDelta(from: number, to: number, size: number): number {
  const d = to - from;
  return d - size * Math.round(d / size);
}

/** Offset from `a` to `b` taking the shortest route across the wrapped field. */
export function wrappedOffset(a: Vec, b: Vec, w: World): Vec {
  return { x: wrapDelta(a.x, b.x, w.width), y: wrapDelta(a.y, b.y, w.height) };
}

export function wrappedDistance(a: Vec, b: Vec, w: World): number {
  const o = wrappedOffset(a, b, w);
  return Math.hypot(o.x, o.y);
}

export function wrap(v: number, size: number): number {
  return ((v % size) + size) % size;
}
