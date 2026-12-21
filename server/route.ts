// De weg vinden door de wijk, voor de hond, de agent en de computerspelers: A* over een fijn raster van vaste obstakels.
import { DT, RADIUS, type MoveInput, type MoveState } from '../shared/movement.ts';
import { CENTER, colliders, EDGE } from '../shared/street.ts';

const GRID = 0.25, N = Math.floor(EDGE * 2 / GRID) + 1, X0 = CENTER.x - EDGE, Z0 = CENTER.z - EDGE;
const ROOM = RADIUS + 0.03;
type Point = [number, number];

const free = new Uint8Array(N * N).fill(1);
for (const b of colliders) {
  const lo = (v: number, from: number) => Math.max(0, Math.floor((v - ROOM - from) / GRID)), hi = (v: number, from: number) => Math.min(N - 1, Math.ceil((v + ROOM - from) / GRID));
  for (let j = lo(b.minZ, Z0); j <= hi(b.maxZ, Z0); j++) for (let i = lo(b.minX, X0); i <= hi(b.maxX, X0); i++) {
    const x = X0 + i * GRID, z = Z0 + j * GRID;
    if (Math.hypot(x - Math.max(b.minX, Math.min(b.maxX, x)), z - Math.max(b.minZ, Math.min(b.maxZ, z))) < ROOM) free[j * N + i] = 0;
  }
}
const px = (c: number) => X0 + (c % N) * GRID, pz = (c: number) => Z0 + Math.floor(c / N) * GRID;

/** Dichtstbijzijnde vrije vakje. */
function snap(x: number, z: number) {
  const ci = Math.max(0, Math.min(N - 1, Math.round((x - X0) / GRID))), cj = Math.max(0, Math.min(N - 1, Math.round((z - Z0) / GRID)));
  let best = -1, min = Infinity;
  for (let r = 0; r < 40 && (best < 0 || r * GRID <= min + GRID); r++) {
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i += j === cj - r || j === cj + r ? 1 : Math.max(1, 2 * r)) {
      if (i < 0 || j < 0 || i >= N || j >= N || !free[j * N + i]) continue;
      const d = Math.hypot(X0 + i * GRID - x, Z0 + j * GRID - z);
      if (d < min) { min = d; best = j * N + i; }
    }
  }
  return best;
}

/** Kun je hier in een rechte lijn lopen? */
export function clear(x0: number, z0: number, x1: number, z1: number) {
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 0.12);
  for (let k = 0; k <= n; k++) {
    const t = n ? k / n : 0, i = Math.round((x0 + (x1 - x0) * t - X0) / GRID), j = Math.round((z0 + (z1 - z0) * t - Z0) / GRID);
    if (i < 0 || j < 0 || i >= N || j >= N || !free[j * N + i]) return false;
  }
  return true;
}

const cost = new Float32Array(N * N), from = new Int32Array(N * N), seen = new Uint32Array(N * N), closed = new Uint32Array(N * N);
let stamp = 0;

/** Een route als lijst punten, zonder het begin; het laatste punt is het vrije vakje het dichtst bij het doel. */
export function findPath(x0: number, z0: number, x1: number, z1: number): Point[] {
  const start = snap(x0, z0), goal = snap(x1, z1);
  if (start < 0 || goal < 0) return [];
  stamp++;
  const gi = goal % N, gj = Math.floor(goal / N);
  const guess = (c: number) => { const dx = Math.abs(c % N - gi), dz = Math.abs(Math.floor(c / N) - gj); return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz); };
  const heap: number[] = [], rank: number[] = []; // hoop met de beste schatting bovenaan
  const push = (c: number, f: number) => {
    let i = heap.length;
    while (i > 0) { const up = (i - 1) >> 1; if (rank[up]! <= f) break; heap[i] = heap[up]!; rank[i] = rank[up]!; i = up; }
    heap[i] = c; rank[i] = f;
  };
  const pop = () => {
    const top = heap[0]!, c = heap.pop()!, f = rank.pop()!, len = heap.length;
    if (!len) return top;
    let i = 0;
    for (;;) {
      let k = 2 * i + 1;
      if (k >= len) break;
      if (k + 1 < len && rank[k + 1]! < rank[k]!) k++;
      if (rank[k]! >= f) break;
      heap[i] = heap[k]!; rank[i] = rank[k]!; i = k;
    }
    heap[i] = c; rank[i] = f;
    return top;
  };
  cost[start] = 0;
  from[start] = -1;
  seen[start] = stamp;
  push(start, guess(start));
  while (heap.length) {
    const c = pop();
    if (c === goal) break;
    if (closed[c] === stamp) continue;
    closed[c] = stamp;
    const i = c % N, j = Math.floor(c / N);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if ((!di && !dj) || i + di < 0 || j + dj < 0 || i + di >= N || j + dj >= N) continue;
      const n = c + dj * N + di;
      if (!free[n] || (di && dj && (!free[c + di] || !free[c + dj * N]))) continue;
      const g = cost[c]! + (di && dj ? 1.4142 : 1);
      if (seen[n] === stamp && cost[n]! <= g) continue;
      seen[n] = stamp;
      cost[n] = g;
      from[n] = c;
      push(n, g + guess(n));
    }
  }
  if (seen[goal] !== stamp) return [];
  const cells: number[] = [];
  for (let c = goal; c >= 0; c = from[c]!) cells.push(c);
  cells.reverse();
  // Overbodige knikken eruit.
  const out: Point[] = [];
  for (let i = 0; i < cells.length - 1;) {
    let to = i + 1;
    for (let step = 64; step >= 1; step >>= 1) while (to + step < cells.length && clear(px(cells[i]!), pz(cells[i]!), px(cells[to + step]!), pz(cells[to + step]!))) to += step;
    out.push([px(cells[to]!), pz(cells[to]!)]);
    i = to;
  }
  return out;
}

/** Loopt naar een plek toe en redt zichzelf als hij ergens achter blijft hangen. */
export class Walker {
  private lastX = NaN;
  private lastZ = NaN;
  private stuck = 0;
  private dodge = 1;
  private dodgeFor = 0;
  private path: Point[] = [];
  private goal: Point = [NaN, NaN];
  private planIn = 0;

  private next(s: MoveState, x: number, z: number): Point {
    this.planIn--;
    const moved = !(Math.hypot(x - this.goal[0], z - this.goal[1]) < 0.7);
    if (moved && this.planIn <= 0) {
      this.goal = [x, z];
      this.path = clear(s.x, s.z, x, z) ? [] : findPath(s.x, s.z, x, z);
      this.planIn = 8;
    }
    while (this.path.length && Math.hypot(this.path[0]![0] - s.x, this.path[0]![1] - s.z) < 0.3) this.path.shift();
    return this.path[0] ?? [x, z];
  }

  /** Invoer voor de volgende stap. `pace` is de snelheid als deel van gewoon lopen. */
  to(s: MoveState, x: number, z: number, run: boolean, pace = 1): MoveInput {
    const moved = Math.hypot(s.x - this.lastX, s.z - this.lastZ);
    this.lastX = s.x;
    this.lastZ = s.z;
    // Flink verplaatst zonder te lopen (geduwd, opgepakt): opnieuw de weg zoeken.
    if (moved > 0.35) this.goal = [NaN, NaN];
    const [px, pz] = this.next(s, x, z);
    let mx = px - s.x, mz = pz - s.z;
    const len = Math.hypot(mx, mz);
    // Vlak bij het doel staat hij stil omdat hij er is, niet omdat hij vastzit.
    this.stuck = len > 0.4 && moved < 1.2 * pace * DT ? this.stuck + 1 : Math.max(0, this.stuck - 1);
    const k = (len > 0.15 ? 1 : len / 0.15) * pace / (len || 1);
    mx *= k;
    mz *= k;
    // Springen hielp niet: een stukje opzij, en dan opnieuw zoeken.
    if (this.stuck > 20) {
      this.stuck = 0;
      this.dodge = -this.dodge;
      this.dodgeFor = 18;
      this.goal = [NaN, NaN];
    }
    if (this.dodgeFor > 0) {
      this.dodgeFor--;
      [mx, mz] = [mz * this.dodge + mx * 0.2, -mx * this.dodge + mz * 0.2];
    }
    return { mx, mz, run, jump: this.stuck > 4 };
  }
}
