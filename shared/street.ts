// The layout of the neighbourhood. Server (collisions) and client (drawing) use the same data.
// Four identical streets form a square loop. Each street is drawn as if it lies along the
// x axis with z = 0 as the middle of the road, and is then turned with `turn` by one or more quarter turns around the middle
// of the neighbourhood. On the inside (z > 0) there are houses around a courtyard, and on the outside (z < 0) as well.

export interface Box { minX: number; maxX: number; minZ: number; maxZ: number; h: number }
export interface WindowSpec { id: string; u: number; y: number; w: number; h: number }
/** A spot against a wall. `yaw` is the viewing direction of someone standing in front of it and facing it. */
export interface Wall { x: number; z: number; yaw: number }
/** `a` and `side` are the position in its own street `k`; `x` and `z` the middle of the wall in the world. */
export interface House extends Wall { id: number; k: number; a: number; side: 1 | -1; variant: number; windows: WindowSpec[] }
export type PropKind = 'car' | 'van' | 'tree' | 'lamp' | 'bin' | 'hedge' | 'bench' | 'fountain';
/** `a` and `b` are the position in street `k`, `x` and `z` the one in the world. */
export interface Prop { kind: PropKind; k: number; a: number; b: number; x: number; z: number; variant: number }

export const HOUSE_W = 6;
export const HOUSE_D = 8;
export const HOUSE_H = 6;
export const FACADE_Z = 8.5;
export const ROAD_Z = 3.5;
export const SIDEWALK_Z = 5.6;
/** From the middle of the neighbourhood to the middle of every road. */
export const HALF = 27;
export const CENTER = { x: 0, z: HALF };
/** You can walk up to here, measured from the middle. */
export const EDGE = 43.3;
export const STREETS = [0, 1, 2, 3] as const;

const COS = [1, 0, -1, 0], SIN = [0, 1, 0, -1];
/** From street `k` to the world. */
export function turn(k: number, a: number, b: number): { x: number; z: number } {
  const c = COS[k]!, s = SIN[k]!, d = b - HALF;
  return { x: a * c + d * s + 0, z: d * c - a * s + HALF };
}
/** From the world to street `k`. */
export function unturn(k: number, x: number, z: number): { a: number; b: number } {
  const c = COS[k]!, s = SIN[k]!, d = z - HALF;
  return { a: x * c - d * s + 0, b: x * s + d * c + HALF };
}
export const turnYaw = (k: number, yaw = 0) => { const y = yaw + k * Math.PI / 2; return y > Math.PI + 1e-6 ? y - Math.PI * 2 : y; };
function turnBox(k: number, a0: number, a1: number, b0: number, b1: number, h: number): Box {
  const p = turn(k, a0, b0), q = turn(k, a1, b1);
  return { minX: Math.min(p.x, q.x), maxX: Math.max(p.x, q.x), minZ: Math.min(p.z, q.z), maxZ: Math.max(p.z, q.z), h };
}

/** The spot `right` metres to the right and `out` metres in front of a wall, as seen by someone facing it. */
export const inFront = (w: Wall, right: number, out: number) => ({
  x: w.x - Math.cos(w.yaw) * right - Math.sin(w.yaw) * out,
  z: w.z + Math.sin(w.yaw) * right - Math.cos(w.yaw) * out,
});
/** The reverse: how far to the right and to the front a spot is. */
export function relative(w: Wall, x: number, z: number) {
  const dx = x - w.x, dz = z - w.z, s = Math.sin(w.yaw), c = Math.cos(w.yaw);
  return { right: dz * s - dx * c, out: -dx * s - dz * c };
}

// ---------- Houses ----------

/** Rows per street: start, number of houses and side. The inner row starts at the corner; the last one is followed by an alley to the courtyard. */
export interface Row { k: number; a: number; count: number; side: 1 | -1 }
/** In this street the police station takes the place of the last outer row. */
export const STATION = { k: 1, from: 3, to: 27, depth: 8, h: 4.3, garage: 6.5, cell: 14, office: 22 };
export const rows: Row[] = STREETS.flatMap((k): Row[] => [
  { k, a: FACADE_Z - HALF, count: 4, side: 1 },
  { k, a: -27, count: 4, side: -1 },
  ...(k === STATION.k ? [] : [{ k, a: 3, count: 4, side: -1 } as Row]),
]);

export const houses: House[] = [];
for (const row of rows) {
  for (let i = 0; i < row.count; i++) {
    const id = houses.length, a = row.a + HOUSE_W * (i + 0.5);
    houses.push({
      id, k: row.k, a, side: row.side, ...turn(row.k, a, row.side * FACADE_Z), yaw: turnYaw(row.k, row.side > 0 ? 0 : Math.PI), variant: (id * 7 + 3) % 5,
      windows: [
        { id: `${id}-living`, u: -1.2, y: 1.55, w: 2.4, h: 1.5 },
        { id: `${id}-bedroom`, u: -1.5, y: 4.3, w: 1.6, h: 1.3 },
        { id: `${id}-guestroom`, u: 1.5, y: 4.3, w: 1.6, h: 1.3 },
      ],
    });
  }
}

// ---------- Loose objects ----------

export const HEDGE = { w: 0.4, d: FACADE_Z - SIDEWALK_Z, h: 0.8 };
/** Trees and street lamps stand at the edge of the pavement, so you can get past. */
const KERB = 4.1;

export const props: Prop[] = [];
const put = (k: number, kind: PropKind, a: number, b: number, variant = 0) => props.push({ kind, k, a, b, ...turn(k, a, b), variant });
put(0, 'van', 0, -2.3);
const CARS: [number, number][][] = [
  [[-17, 2.4], [11, 2.4], [-11, -2.4], [15, -2.4]],
  [[-12, 2.4], [18, 2.4], [-16, -2.4]],
  [[-15, 2.4], [4, 2.4], [-6, -2.4], [13, -2.4]],
  [[-9, 2.4], [14, 2.4], [-18, -2.4], [6, -2.4]],
];
for (const k of STREETS) {
  CARS[k]!.forEach(([a, b], i) => put(k, 'car', a, b, k * 3 + i));
  [-14, -2, 14].forEach((a, i) => put(k, 'tree', a, KERB, k * 3 + i));
  put(k, 'tree', -8.5, -KERB, k + 5);
  if (k !== STATION.k) put(k, 'tree', 21, -KERB, k + 9);
  [-20, 0.3, k === STATION.k ? 25.5 : 15].forEach((a) => put(k, 'lamp', a, -KERB));
  // The outer corner is a small green, and in the courtyard there is a bench at every alley.
  put(k, 'tree', 32.5, -9, k + 2);
  put(k, 'tree', 37.5, -13, k + 7);
  put(k, 'tree', 39, -4.5, k + 4);
  put(k, 'bench', 34.5, -7.2, 0);
  put(k, 'tree', 6.5, 23.5, k + 1);
  put(k, 'bench', 0, 21.2, 0);
}
put(0, 'fountain', 0, HALF);
for (const row of rows) {
  // Hedge between the front gardens, also at both ends of a row.
  for (let i = 0; i <= row.count; i++) put(row.k, 'hedge', row.a + i * HOUSE_W, row.side * (SIDEWALK_Z + HEDGE.d / 2));
}
for (const h of houses) if (h.id % 3 === 0) put(h.k, 'bin', h.a + 2.4, h.side * 6.2, h.id % 2);

export const van = props.find((p) => p.kind === 'van')!;
export const fountain = { ...props.find((p) => p.kind === 'fountain')!, r: 1.7 };

/** Full width (along the street), depth and height of what you bump into. */
const SIZE: Record<PropKind, [number, number, number]> = {
  car: [4, 1.8, 1.35], van: [5, 2, 2.3], tree: [0.5, 0.5, 6], lamp: [0.25, 0.25, 6],
  bin: [0.6, 0.6, 1], hedge: [HEDGE.w, HEDGE.d, HEDGE.h], bench: [1.8, 0.6, 0.5], fountain: [3.2, 3.2, 0.6],
};

/** Rows of houses and the police station; `h` is the real height of the wall here. */
export const buildings: Box[] = [
  ...rows.map((r) => turnBox(r.k, r.a, r.a + r.count * HOUSE_W, r.side * FACADE_Z, r.side * (FACADE_Z + HOUSE_D), HOUSE_H)),
  turnBox(STATION.k, STATION.from, STATION.to, -FACADE_Z, -FACADE_Z - STATION.depth, STATION.h),
];

export const colliders: Box[] = [
  // On the outside they extend well past the edge of the world, otherwise a collision pushes you there and the edge puts you back into the wall.
  ...rows.map((r) => turnBox(r.k, r.a, r.a + r.count * HOUSE_W, r.side * FACADE_Z, r.side * (FACADE_Z + HOUSE_D + (r.side > 0 ? 0 : 10)), 20)),
  turnBox(STATION.k, STATION.from, STATION.to, -FACADE_Z, -FACADE_Z - HOUSE_D - 10, 20),
  ...props.map((p): Box => {
    const [w, d, h] = SIZE[p.kind];
    return turnBox(p.k, p.a - w / 2, p.a + w / 2, p.b - d / 2, p.b + d / 2, h);
  }),
];

export function spawnPoint(slot: number) {
  // Between the van and a parked car, so the camera behind you has a clear view.
  return { x: -7.3 + slot * 0.85, z: 1.2 };
}

// ---------- The loop along the road ----------

/** Length of the whole loop along the middle of the road. */
export const RING = HALF * 8;
const CORNER = 3.2;
/** Streets in the order you meet them on the loop. */
const ORDER = [0, 3, 2, 1];
const wrap = (s: number) => ((s % RING) + RING) % RING;

/** The position on the loop, with rounded corners. `yaw` is the forward driving direction. */
export function ringAt(s: number): Wall {
  const len = HALF * 2, at = wrap(s), i = Math.floor(at / len), a = at - i * len - HALF;
  const near = HALF - Math.abs(a);
  if (near >= CORNER) return { ...turn(ORDER[i]!, a, 0), yaw: turnYaw(ORDER[i]!, Math.PI / 2) };
  // Bend: from CORNER metres before to CORNER metres after the corner point.
  const first = a > 0 ? i : (i + 3) % 4, k0 = ORDER[first]!, k1 = ORDER[(first + 1) % 4]!;
  const t = ((a > 0 ? -near : near) + CORNER) / (2 * CORNER), u = 1 - t;
  const p = turn(k0, HALF - CORNER, 0), q = turn(k0, HALF, 0), r = turn(k1, CORNER - HALF, 0);
  const dx = u * (q.x - p.x) + t * (r.x - q.x), dz = u * (q.z - p.z) + t * (r.z - q.z);
  return { x: u * u * p.x + 2 * u * t * q.x + t * t * r.x, z: u * u * p.z + 2 * u * t * q.z + t * t * r.z, yaw: Math.atan2(dx, dz) };
}
/** How far it is from here to the nearest corner. */
export const toCorner = (s: number) => { const a = wrap(s) % (HALF * 2); return Math.min(a, HALF * 2 - a); };
/** Which street a spot is in, and where on the loop. */
export function ringOf(x: number, z: number) {
  let best = { k: 0, s: 0, away: Infinity };
  ORDER.forEach((k, i) => {
    const { a, b } = unturn(k, x, z), on = Math.max(-HALF, Math.min(HALF, a)), away = Math.hypot(a - on, b);
    if (away < best.away - 1e-9) best = { k, s: wrap(i * HALF * 2 + on + HALF), away };
  });
  return best;
}
/** Distance along the loop in direction `dir`. */
export const ringAhead = (from: number, to: number, dir: number) => wrap((to - from) * dir);
/** Rough walking distance between two spots; assumes you walk along the street. */
export function walkDistance(x0: number, z0: number, x1: number, z1: number) {
  const p = ringOf(x0, z0), q = ringOf(x1, z1), d = Math.min(ringAhead(p.s, q.s, 1), ringAhead(p.s, q.s, -1));
  const straight = Math.hypot(x1 - x0, z1 - z0);
  return straight < 6 ? straight : Math.max(straight, d);
}

// ---------- Windows to wash and places with water ----------

/** One cell of dirt is 10 by 10 cm. */
export const CELL = 0.1;
export interface Pane extends Wall { index: number; house: number; k: number; y: number; w: number; h: number; ground: boolean; cols: number; rows: number }

export const panes: Pane[] = houses.flatMap((h) => h.windows.map((w) => ({ h, w }))).map(({ h, w }, index) => ({
  index, house: h.id, k: h.k, ...turn(h.k, h.a + w.u, h.side * FACADE_Z), yaw: h.yaw, y: w.y, w: w.w, h: w.h, ground: w.y < 2.5,
  cols: Math.round(w.w / CELL), rows: Math.round(w.h / CELL),
}));

/** Outdoor taps on the wall of every second house, between window and front door. */
export interface Tap extends Wall { k: number; a: number; side: 1 | -1 }
export const taps: Tap[] = houses.filter((h) => h.id % 2 === 1).map((h) => ({ k: h.k, a: h.a + 0.6, side: h.side, ...turn(h.k, h.a + 0.6, h.side * FACADE_Z), yaw: h.yaw }));

/**
 * The window you are standing at, if you can reach it with your sponge.
 * The server passes `slack`, because it may not have processed your last steps yet.
 */
export function paneAt(x: number, y: number, z: number, slack = 0): Pane | undefined {
  if (y > 0.5) return undefined;
  return panes.find((p) => {
    if (!p.ground) return false;
    const { right, out } = relative(p, x, z);
    return out > 0 && out < 1.8 + slack && Math.abs(right) < p.w / 2 + 0.3 + slack;
  });
}

export function waterAt(x: number, z: number, slack = 0): 'van' | 'tap' | null {
  const dx = Math.max(0, Math.abs(x - van.x) - 2.5), dz = Math.max(0, Math.abs(z - van.z) - 1);
  if (Math.hypot(dx, dz) < 1.5 + slack) return 'van';
  if (Math.hypot(x - fountain.x, z - fountain.z) < fountain.r + 1.5 + slack) return 'tap';
  return taps.some((t) => Math.hypot(x - t.x, z - t.z) < 1.5 + slack) ? 'tap' : null;
}
