// Ladders: ze liggen op de grond, worden gedragen, of staan onder een bovenraam.
import { FACADE_Z, panes, type Pane } from './street.ts';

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

/** Minder ladders dan spelers, dus er moet overlegd worden. */
export const ladderCount = (players: number) => Math.ceil(players / 2);

export const ladderFoot = (p: Pane) => ({ x: p.x, z: p.side * (FACADE_Z - LADDER_FOOT), yaw: p.side > 0 ? 0 : Math.PI });

/** Afstand van de klimmer tot de gevel (als z-waarde) bij een bepaalde hoogte. */
export const climbZ = (p: Pane, y: number) => p.side * (FACADE_Z - LADDER_FOOT + (LADDER_FOOT - 0.15) * (y / LADDER_LEAN) - 0.3);

/** Het bovenraam waar je een ladder onder kunt zetten. */
export function upperPaneAt(x: number, y: number, z: number, slack = 0): Pane | undefined {
  if (y > 0.5) return undefined;
  return panes.find((p) => !p.ground && p.side * z > FACADE_Z - 2.4 - slack && p.side * z < FACADE_Z && Math.abs(x - p.x) < 1 + slack);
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
