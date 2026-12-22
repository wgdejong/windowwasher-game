// Ladders: they lie on the ground, are carried, or stand below an upstairs window.
import { inFront, panes, relative, type Pane } from './street.ts';

export interface Ladder {
  /** Player carrying it, or 0. */
  by: number;
  /** Upstairs window it stands below, or -1. */
  pane: number;
  x: number; z: number; yaw: number;
}

export const LADDER_LENGTH = 3.6;
/** Distance from the foot to the wall, and the height at which the ladder touches the wall. */
export const LADDER_FOOT = 1.1, LADDER_LEAN = 3.45;
/** Highest position of your feet; your face is then in front of the window. */
export const CLIMB_TOP = 2.6;
export const CLIMB_SPEED = 2.4;

/** Fewer ladders than players, so you have to work together. `extra` are the ones bought. */
export const ladderCount = (players: number, extra = 0) => Math.ceil(players / 2) + extra;

export const ladderFoot = (p: Pane) => ({ ...inFront(p, 0, LADDER_FOOT), yaw: p.yaw });

/** Where you are on the ladder at a given height. */
export const climbSpot = (p: Pane, y: number) => inFront(p, 0, LADDER_FOOT + 0.3 - (LADDER_FOOT - 0.15) * (y / LADDER_LEAN));

/** The upstairs window you can place a ladder below. */
export function upperPaneAt(x: number, y: number, z: number, slack = 0): Pane | undefined {
  if (y > 0.5) return undefined;
  return panes.find((p) => {
    if (p.ground) return false;
    const { right, out } = relative(p, x, z);
    return out > 0 && out < 2.4 + slack && Math.abs(right) < 1 + slack;
  });
}

/** The nearest ladder nobody is carrying, if you can reach it. */
export function ladderNear(ladders: Ladder[], x: number, y: number, z: number, slack = 0): Ladder | undefined {
  if (y > 0.5) return undefined;
  let best: Ladder | undefined, min = Infinity;
  for (const l of ladders) {
    const d = Math.hypot(l.x - x, l.z - z);
    if (l.by === 0 && d < (l.pane >= 0 ? 1.2 : 1.8) + slack && d < min) { best = l; min = d; }
  }
  return best;
}
