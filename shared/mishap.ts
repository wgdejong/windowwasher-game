// Tegenslag: een vogel die een schoon raam bevuilt en een hond die je omver loopt. Plus de emotes.
import { CELL, relative, type Pane } from './street.ts';

/** Zoveel seconden na de aankondiging is het raak; tot die tijd kun je de vogel wegjagen. */
export const BIRD_WAIT = 6;
const SPLAT_TOP = 0.26, SPLAT_TIP = 0.09, SPLAT_LENGTH = 0.7;

/** De vakjes onder een klodder die bovenaan het raam begint en naar beneden druipt. */
export function splatCells(p: Pane, u: number) {
  const top = p.h - 0.1, bottom = top - SPLAT_LENGTH, out: number[] = [];
  for (let row = 0; row < p.rows; row++) {
    const y = (row + 0.5) * CELL, on = Math.max(bottom, Math.min(top, y)), dy = y - on;
    const radius = SPLAT_TIP + (SPLAT_TOP - SPLAT_TIP) * (on - bottom) / SPLAT_LENGTH;
    for (let col = 0; col < p.cols; col++) if (Math.hypot((col + 0.5) * CELL - u, dy) <= radius) out.push(row * p.cols + col);
  }
  return out;
}

/** Maakt schone vakjes onder de klodder weer vuil; geeft terug hoeveel werk erbij komt. */
export function splat(cells: Uint8Array, p: Pane, u: number) {
  let added = 0;
  for (const i of splatCells(p, u)) if (cells[i] === 0) { cells[i] = 2; added += 2; }
  return added;
}

/** Sta je dicht genoeg bij dit raam om de vogel erboven weg te jagen? */
export const nearBird = (p: Pane, x: number, z: number, slack = 0) => {
  const { right, out } = relative(p, x, z);
  return Math.abs(right) < 3 + slack && out > 0 && out < 4 + slack;
};

export const EMOTES = ['zwaaien', 'juichen', 'dansen', 'uitlachen'] as const;
