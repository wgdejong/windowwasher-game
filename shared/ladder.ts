// Ladders: ze liggen op de grond, worden gedragen, of staan onder een bovenraam.
import { inFront, panes, relative, type Pane } from './street.ts';

export interface Ladder {
  /** Speler die hem draagt, of 0. */
  by: number;
  /** Bovenraam waar hij onder staat, of -1. */
  pane: number;
  x: number; z: number; yaw: number;
}

export const LADDER_LENGTH = 3.6;
/** Afstand van de voet tot de gevel, en hoogte waarop de ladder de gevel raakt. */
export const LADDER_FOOT = 1.1, LADDER_LEAN = 3.45;
/** Hoogste stand van je voeten; je staat dan met je gezicht voor het raam. */
export const CLIMB_TOP = 2.6;
export const CLIMB_SPEED = 2.4;

/** Minder ladders dan spelers, dus er moet overlegd worden. `extra` zijn er bijgekocht. */
export const ladderCount = (players: number, extra = 0) => Math.ceil(players / 2) + extra;

export const ladderFoot = (p: Pane) => ({ ...inFront(p, 0, LADDER_FOOT), yaw: p.yaw });

/** Waar je op de ladder staat bij een bepaalde hoogte. */
export const climbSpot = (p: Pane, y: number) => inFront(p, 0, LADDER_FOOT + 0.3 - (LADDER_FOOT - 0.15) * (y / LADDER_LEAN));

/** Het bovenraam waar je een ladder onder kunt zetten. */
export function upperPaneAt(x: number, y: number, z: number, slack = 0): Pane | undefined {
  if (y > 0.5) return undefined;
  return panes.find((p) => {
    if (p.ground) return false;
    const { right, out } = relative(p, x, z);
    return out > 0 && out < 2.4 + slack && Math.abs(right) < 1 + slack;
  });
}

/** De dichtstbijzijnde ladder die niemand draagt, als je erbij kunt. */
export function ladderNear(ladders: Ladder[], x: number, y: number, z: number, slack = 0): Ladder | undefined {
  if (y > 0.5) return undefined;
  let best: Ladder | undefined, min = Infinity;
  for (const l of ladders) {
    const d = Math.hypot(l.x - x, l.z - z);
    if (l.by === 0 && d < (l.pane >= 0 ? 1.2 : 1.8) + slack && d < min) { best = l; min = d; }
  }
  return best;
}
