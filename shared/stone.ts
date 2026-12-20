// Stenen gooien, en de cel waar je dan in belandt. Server en client rekenen dezelfde worp uit.
import { BLOCK_STARTS, colliders, FACADE_Z, HOUSE_H, HOUSE_W, HOUSES_PER_BLOCK, panes } from './street.ts';

/** Hoopjes stenen in de steegjes tussen en naast de huizenblokken. */
export const stonePiles = [{ x: -2, z: 7 }, { x: 2, z: -7 }, { x: 36.5, z: 7 }, { x: -36.5, z: -7 }];
export const stoneNear = (x: number, z: number, slack = 0) => stonePiles.some((p) => Math.hypot(x - p.x, z - p.z) < 1.6 + slack);

/** Midden van de cel, ver buiten de straat. `half` is hoe ver je van het midden kunt lopen. */
export const JAIL = { x: 300, z: 0, half: 2 };
export const SENTENCE = 10;
/** Vastgehouden: vrij, aan de hand van de agent, in de auto, of in de cel. */
export const HELD = { free: 0, led: 1, car: 2, cell: 3 } as const;
/** Zo lang duurt het voordat er een nieuwe ruit in zit. */
export const REPAIR = 25;

const SPEED = 15, GRAVITY = 9.8;

export interface Flight { t: number; x: number; y: number; z: number; hit: 'glass' | 'wall' | 'thing' | 'ground'; w: number; u: number; v: number; at: (t: number) => [number, number, number] }

/** De hele worp: `pitch` is de kijkhoek van de camera (positief is omlaag). */
export function throwStone(px: number, py: number, pz: number, yaw: number, pitch: number): Flight {
  const up = Math.max(-0.9, Math.min(1.2, 0.32 - pitch)), flat = Math.cos(up) * SPEED;
  const vx = Math.sin(yaw) * flat, vz = Math.cos(yaw) * flat, vy = Math.sin(up) * SPEED;
  const x0 = px + Math.sin(yaw) * 0.3, y0 = py + 1.5, z0 = pz + Math.cos(yaw) * 0.3;
  const at = (t: number): [number, number, number] => [x0 + vx * t, y0 + vy * t - GRAVITY * t * t / 2, z0 + vz * t];
  const end = (t: number, hit: Flight['hit'], w = -1, u = 0, v = 0): Flight => { const [x, y, z] = at(t); return { t, x, y, z, hit, w, u, v, at }; };
  for (let t = 1 / 60; t < 6; t += 1 / 60) {
    const [x, y, z] = at(t);
    if (Math.abs(z) >= FACADE_Z - 0.15 && y < HOUSE_H && BLOCK_STARTS.some((s) => x > s && x < s + HOUSE_W * HOUSES_PER_BLOCK)) {
      const side = Math.sign(z), p = panes.find((q) => q.side === side && Math.abs(x - q.x) < q.w / 2 && Math.abs(y - q.y) < q.h / 2);
      return p ? end(t, 'glass', p.index, p.w / 2 - side * (x - p.x), y - p.y + p.h / 2) : end(t, 'wall');
    }
    if (y < 0.06) return end(t, 'ground');
    if (colliders.some((b) => b.h < 10 && y < b.h && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ)) return end(t, 'thing');
  }
  return end(6, 'ground');
}
