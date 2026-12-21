// Zemen. Elk raam is een raster van vakjes met een getal:
//   0 = schoon, even = vuil (2 = één laag, 4 = twee lagen), oneven = vuil met sop erop.
// Soppen én trekken halen er steeds één af, dus elke laag vuil moet je eerst soppen en dan trekken.
// Server en client gebruiken dezelfde functie en komen daardoor altijd op hetzelfde raam uit.
import { TOOL_WIDER } from './gear.ts';
import { CELL, type Pane } from './street.ts';

export type Tool = 0 | 1; // 0 = spons, 1 = trekker
export type Segment = [number, number, number, number]; // x0, y0, x1, y1 in meters vanaf linksonder
export const TOOL_RADIUS = [0.16, 0.2] as const;
/** Zoveel vakjes kun je soppen met één volle emmer. */
export const BUCKET_CELLS = 800;
/** Sneller dan dit (m/s) beweegt het gereedschap niet. */
export const TOOL_SPEED = 6;
/** Zijn er minder vakjes over dan dit deel, dan telt het raam als schoon. */
const DONE_SHARE = 0.03;

/** Past `cells` aan en geeft terug hoeveel vakjes zijn veranderd (hoogstens `max`). `wide` is het niveau van het gereedschap uit de winkel. */
export function applyStroke(cells: Uint8Array, p: Pane, tool: Tool, [x0, y0, x1, y1]: Segment, max: number, wide = 0) {
  const r = TOOL_RADIUS[tool] * (TOOL_WIDER[wide] ?? 1), dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy;
  const c0 = Math.max(0, Math.floor((Math.min(x0, x1) - r) / CELL)), c1 = Math.min(p.cols - 1, Math.floor((Math.max(x0, x1) + r) / CELL));
  const r0 = Math.max(0, Math.floor((Math.min(y0, y1) - r) / CELL)), r1 = Math.min(p.rows - 1, Math.floor((Math.max(y0, y1) + r) / CELL));
  let changed = 0;
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      const i = row * p.cols + col, v = cells[i]!;
      if (v === 0 || v % 2 !== tool) continue;
      const px = (col + 0.5) * CELL, py = (row + 0.5) * CELL;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / len2)) : 0;
      const ex = px - x0 - t * dx, ey = py - y0 - t * dy;
      if (ex * ex + ey * ey > r * r) continue;
      if (changed >= max) return changed;
      cells[i] = v - 1;
      changed++;
    }
  }
  return changed;
}

/** Zoveel van je emmer gaat er in een spons die je gooit. */
export const SPONGE_WATER = 0.08;
/** Straal van de plek die een gegooide spons nat maakt. */
export const SPONGE_SPOT = 0.45;
/** Een natte spons tegen het raam: een rond stuk vuil is meteen gesopt. Geeft terug hoeveel vakjes. */
export function soak(cells: Uint8Array, p: Pane, u: number, v: number) {
  let changed = 0;
  for (let i = 0; i < cells.length; i++) {
    const x = (i % p.cols + 0.5) * CELL, y = (Math.floor(i / p.cols) + 0.5) * CELL;
    if (cells[i]! > 0 && cells[i]! % 2 === 0 && Math.hypot(x - u, y - v) < SPONGE_SPOT) { cells[i]!--; changed++; }
  }
  return changed;
}
/** In de hitte droogt sop op: dan moet het opnieuw. Geeft terug hoeveel werk erbij komt. */
export function dryOut(cells: Uint8Array) {
  let added = 0;
  for (let i = 0; i < cells.length; i++) if (cells[i]! % 2) { cells[i]!++; added++; }
  return added;
}

export const workLeft = (cells: Uint8Array) => cells.reduce((a, v) => a + v, 0);
export const isDone = (cells: Uint8Array) => cells.reduce((a, v) => a + (v ? 1 : 0), 0) <= cells.length * DONE_SHARE;
export const encode = (cells: Uint8Array | null) => (cells ? cells.join('') : '');
export const decode = (s: string) => (s ? Uint8Array.from(s, Number) : null);
