// Washing. Every window is a grid of cells holding a number:
//   0 = clean, even = dirty (2 = one layer, 4 = two layers), odd = dirty with suds on it.
// Soaping and squeegeeing each take off one, so every layer of dirt must first be soaped and then squeegeed.
// Server and client use the same function and therefore always end up with the same window.
import { TOOL_WIDER } from './gear.ts';
import { CELL, type Pane } from './street.ts';

export type Tool = 0 | 1; // 0 = sponge, 1 = squeegee
export type Segment = [number, number, number, number]; // x0, y0, x1, y1 in metres from the bottom left
export const TOOL_RADIUS = [0.16, 0.2] as const;
/** How many cells you can soap with one full bucket. */
export const BUCKET_CELLS = 800;
/** The tool does not move faster than this (m/s). */
export const TOOL_SPEED = 6;
/** When fewer cells than this fraction are left, the window counts as clean. */
const DONE_SHARE = 0.03;

/** Modifies `cells` and returns how many cells changed (at most `max`). `wide` is the level of the tool from the shop. */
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

/** This much of your bucket goes into a sponge you throw. */
export const SPONGE_WATER = 0.08;
/** Radius of the spot that a thrown sponge wets. */
export const SPONGE_SPOT = 0.45;
/** A wet sponge against the window: a round patch of dirt is soaped at once. Returns how many cells. */
export function soak(cells: Uint8Array, p: Pane, u: number, v: number) {
  let changed = 0;
  for (let i = 0; i < cells.length; i++) {
    const x = (i % p.cols + 0.5) * CELL, y = (Math.floor(i / p.cols) + 0.5) * CELL;
    if (cells[i]! > 0 && cells[i]! % 2 === 0 && Math.hypot(x - u, y - v) < SPONGE_SPOT) { cells[i]!--; changed++; }
  }
  return changed;
}
/** In the heat suds dry up: then it has to be done again. Returns how much work is added. */
export function dryOut(cells: Uint8Array) {
  let added = 0;
  for (let i = 0; i < cells.length; i++) if (cells[i]! % 2) { cells[i]!++; added++; }
  return added;
}

export const workLeft = (cells: Uint8Array) => cells.reduce((a, v) => a + v, 0);
export const isDone = (cells: Uint8Array) => cells.reduce((a, v) => a + (v ? 1 : 0), 0) <= cells.length * DONE_SHARE;
export const encode = (cells: Uint8Array | null) => (cells ? cells.join('') : '');
export const decode = (s: string) => (s ? Uint8Array.from(s, Number) : null);
