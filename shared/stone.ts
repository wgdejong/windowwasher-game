// Throwing stones and sponges, and the cell you end up in for breaking a pane. Server and client compute the same throw.
import { buildings, colliders, panes, relative, STATION, turn, turnYaw } from './street.ts';

/** Piles of stones in the alleys. */
export const stonePiles = [turn(0, 0, -11), turn(2, 0, -11), turn(3, 0, -11), turn(0, 8, 12), turn(2, 8, 12), turn(1, 33, -12)];
export const stoneNear = (x: number, z: number, slack = 0) => stonePiles.some((p) => Math.hypot(x - p.x, z - p.z) < 1.6 + slack);

/** Middle of the cell in the police station. `half` is how far you can walk from the middle. */
export const JAIL = { ...turn(STATION.k, STATION.cell, -11.15), half: 2, yaw: turnYaw(STATION.k) };
/** This is where you are when released: on the square in front of the station. */
export const freeSpot = (slot: number) => turn(STATION.k, 18.5 + slot * 0.85, -6.8);
export const SENTENCE = 10;
/** Held: free, led by the officer, in the car, or in the cell. */
export const HELD = { free: 0, led: 1, car: 2, cell: 3 } as const;
/** How long it takes before a new pane is in. */
export const REPAIR = 25;

const SPEED = 15, GRAVITY = 9.8;

export interface Flight { t: number; x: number; y: number; z: number; hit: 'glass' | 'wall' | 'thing' | 'ground'; w: number; u: number; v: number; at: (t: number) => [number, number, number] }

/** The whole throw: `pitch` is the camera's viewing angle (positive is down). */
export function throwStone(px: number, py: number, pz: number, yaw: number, pitch: number): Flight {
  const up = Math.max(-0.9, Math.min(1.2, 0.32 - pitch)), flat = Math.cos(up) * SPEED;
  const vx = Math.sin(yaw) * flat, vz = Math.cos(yaw) * flat, vy = Math.sin(up) * SPEED;
  const x0 = px + Math.sin(yaw) * 0.3, y0 = py + 1.5, z0 = pz + Math.cos(yaw) * 0.3;
  const at = (t: number): [number, number, number] => [x0 + vx * t, y0 + vy * t - GRAVITY * t * t / 2, z0 + vz * t];
  const end = (t: number, hit: Flight['hit'], w = -1, u = 0, v = 0): Flight => { const [x, y, z] = at(t); return { t, x, y, z, hit, w, u, v, at }; };
  const M = 0.15; // this is how far window frames stick out
  for (let t = 1 / 60; t < 6; t += 1 / 60) {
    const [x, y, z] = at(t);
    if (buildings.some((b) => y < b.h && x > b.minX - M && x < b.maxX + M && z > b.minZ - M && z < b.maxZ + M)) {
      for (const p of panes) {
        const { right, out } = relative(p, x, z);
        if (Math.abs(out) < 0.4 && Math.abs(right) < p.w / 2 && Math.abs(y - p.y) < p.h / 2) return end(t, 'glass', p.index, p.w / 2 + right, y - p.y + p.h / 2);
      }
      return end(t, 'wall');
    }
    if (y < 0.06) return end(t, 'ground');
    if (colliders.some((b) => b.h < 10 && y < b.h && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ)) return end(t, 'thing');
  }
  return end(6, 'ground');
}
