// Mishaps: a bird that soils a clean window and a dog that knocks you over. Plus the emotes.
import { CELL, relative, type Pane } from './street.ts';

/** The bird strikes this many seconds after it is announced; until then you can chase it away. */
export const BIRD_WAIT = 6;
const SPLAT_TOP = 0.26, SPLAT_TIP = 0.09, SPLAT_LENGTH = 0.7;

/** The cells below a splat that starts at the top of the window and drips down. */
export function splatCells(p: Pane, u: number) {
  const top = p.h - 0.1, bottom = top - SPLAT_LENGTH, out: number[] = [];
  for (let row = 0; row < p.rows; row++) {
    const y = (row + 0.5) * CELL, on = Math.max(bottom, Math.min(top, y)), dy = y - on;
    const radius = SPLAT_TIP + (SPLAT_TOP - SPLAT_TIP) * (on - bottom) / SPLAT_LENGTH;
    for (let col = 0; col < p.cols; col++) if (Math.hypot((col + 0.5) * CELL - u, dy) <= radius) out.push(row * p.cols + col);
  }
  return out;
}

/** Makes clean cells below the splat dirty again; returns how much work is added. */
export function splat(cells: Uint8Array, p: Pane, u: number) {
  let added = 0;
  for (const i of splatCells(p, u)) if (cells[i] === 0) { cells[i] = 2; added += 2; }
  return added;
}

/** Are you close enough to this window to chase away the bird above it? */
export const nearBird = (p: Pane, x: number, z: number, slack = 0) => {
  const { right, out } = relative(p, x, z);
  return Math.abs(right) < 3 + slack && out > 0 && out < 4 + slack;
};

export const EMOTES = ['wave', 'cheer', 'dance', 'laugh'] as const;
