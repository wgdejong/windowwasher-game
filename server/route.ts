// De weg vinden door de straat, voor de hond en de computerspelers.
import { DT, type MoveInput, type MoveState } from '../shared/movement.ts';
import { BOUNDS, colliders, houses, HOUSE_W } from '../shared/street.ts';

/** Vanaf hier (z) ben je voorbij auto's, bomen en lantaarnpalen. */
const KERB = 4.9;
/** Over de stoep loop je hier precies tussen de bomen en de heggen door. */
const LANE = 5.18;
/** Vanaf hier sta je in een voortuin, tussen de heggen. */
const GARDEN = 5.4;

/** Dichtstbijzijnde plek (x) waar je van de rijbaan recht naar de stoep kunt. */
export function crossing(x: number, side: number) {
  const free = (at: number) => Math.abs(at) < BOUNDS.x - 1 && !colliders.some((b) => at > b.minX - 0.45 && at < b.maxX + 0.45 && (side > 0 ? b.minZ < KERB && b.maxZ > 0 : b.maxZ > -KERB && b.minZ < 0));
  for (let d = 0; d < 12; d += 0.25) for (const at of [x + d, x - d]) if (free(at)) return at;
  return x;
}

const gardenOf = (x: number, side: number) => houses.find((h) => h.side === side && Math.abs(h.x - x) < HOUSE_W / 2)?.id ?? -1;

/** Het volgende punt om recht op af te lopen: tuin uit, stoep, oversteken, stoep, tuin in. */
function nextPoint(x: number, z: number, tx: number, tz: number): [number, number] {
  const side = Math.sign(z), tSide = Math.sign(tz), same = side === tSide && Math.abs(tz) > KERB;
  if (Math.abs(z) > GARDEN) {
    if (same && Math.abs(tz) > GARDEN && gardenOf(x, side) === gardenOf(tx, side) && Math.abs(tx - x) < 8) return [tx, tz];
    return [x, side * LANE];
  }
  if (Math.abs(z) > KERB) {
    const at = same ? tx : crossing(x, side);
    if (Math.abs(at - x) > 0.12) return [at, side * LANE];
    return same ? [tx, tz] : [at, 0];
  }
  if (Math.abs(tz) <= KERB) return Math.abs(tx - x) > 2 ? [Math.abs(z) > 1 ? x : tx, 0] : [tx, tz];
  const at = crossing(tx, tSide);
  if (Math.abs(at - x) > 0.4) return [Math.abs(z) > 1 ? x : at, 0];
  return [at, tSide * (LANE + 0.02)];
}

/** Loopt naar een plek toe en redt zichzelf als hij ergens achter blijft hangen. */
export class Walker {
  private lastX = NaN;
  private lastZ = NaN;
  private stuck = 0;
  private dodge = 1;
  private dodgeFor = 0;

  /** Invoer voor de volgende stap. `pace` is de snelheid als deel van gewoon lopen. */
  to(s: MoveState, x: number, z: number, run: boolean, pace = 1): MoveInput {
    const moved = Math.hypot(s.x - this.lastX, s.z - this.lastZ);
    this.lastX = s.x;
    this.lastZ = s.z;
    const [px, pz] = nextPoint(s.x, s.z, x, z);
    let mx = px - s.x, mz = pz - s.z;
    const len = Math.hypot(mx, mz);
    // Vlak bij het doel staat hij stil omdat hij er is, niet omdat hij vastzit.
    this.stuck = len > 0.4 && moved < 1.2 * pace * DT ? this.stuck + 1 : Math.max(0, this.stuck - 1);
    const k = (len > 0.15 ? 1 : len / 0.15) * pace / (len || 1);
    mx *= k;
    mz *= k;
    // Springen hielp niet: een stukje opzij.
    if (this.stuck > 20) {
      this.stuck = 0;
      this.dodge = -this.dodge;
      this.dodgeFor = 18;
    }
    if (this.dodgeFor > 0) {
      this.dodgeFor--;
      [mx, mz] = [mz * this.dodge + mx * 0.2, -mx * this.dodge + mz * 0.2];
    }
    return { mx, mz, run, jump: this.stuck > 4 };
  }
}
