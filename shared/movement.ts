// Bewegingsregels. De server beslist; de client draait dezelfde code vooruit zodat lopen direct reageert.
import { SHOES_FASTER } from './gear.ts';
import { CLIMB_SPEED, CLIMB_TOP, climbSpot } from './ladder.ts';
import { HELD, JAIL } from './stone.ts';
import { CENTER, colliders, EDGE, panes } from './street.ts';

export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;
export const RADIUS = 0.35;
const WALK = 3.6, RUN = 6.2, GRAVITY = 20, JUMP = 6.6, TURN = 14, KNOCK_DRAG = 4.5;

export interface MoveInput { mx: number; mz: number; run: boolean; jump: boolean }
export interface MoveState {
  x: number; y: number; z: number; yaw: number; vy: number;
  /** Snelheid door een duw. */
  kx: number; kz: number;
  /** Seconden dat je nog omver ligt. */
  stun: number;
  /** Bovenraam van de ladder waar je op staat, of -1. */
  ladder: number;
  /** Je draagt een ladder: dan kun je niet rennen of springen. */
  carry: boolean;
  /** Door de politie vastgehouden, zie HELD. */
  held: number;
  /** Niveau van de schoenen uit de winkel. */
  shoes: number;
}

export const NO_INPUT: MoveInput = { mx: 0, mz: 0, run: false, jump: false };

export function newState(x: number, z: number): MoveState {
  return { x, y: 0, z, yaw: 0, vy: 0, kx: 0, kz: 0, stun: 0, ladder: -1, carry: false, held: HELD.free, shoes: 0 };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Kortste draai van `from` naar `to`, tussen -pi en pi. */
export function angleDelta(from: number, to: number) {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
}

/** Hoogte van het hoogste waar je op deze plek op kunt staan. */
function groundHeight(x: number, z: number, y: number) {
  let g = 0;
  for (const b of colliders) {
    if (b.h > g && y >= b.h - 0.05 && x > b.minX - 0.2 && x < b.maxX + 0.2 && z > b.minZ - 0.2 && z < b.maxZ + 0.2) g = b.h;
  }
  return g;
}

/** Op een ladder telt alleen naar de gevel toe (omhoog) of ervan af (omlaag). Springen is loslaten. */
function climb(s: MoveState, input: MoveInput) {
  const p = panes[s.ladder]!;
  const up = clamp(input.mx * Math.sin(p.yaw) + input.mz * Math.cos(p.yaw), -1, 1);
  s.y = clamp(s.y + up * CLIMB_SPEED * DT, 0, CLIMB_TOP);
  Object.assign(s, climbSpot(p, s.y));
  s.vy = s.kx = s.kz = 0;
  if (input.jump || (s.y === 0 && up < 0)) s.ladder = -1;
}

/** In de cel kun je alleen heen en weer lopen en springen. */
function pace(s: MoveState, input: MoveInput) {
  const len = Math.hypot(input.mx, input.mz), k = (len > 1 ? 1 / len : 1) * WALK * 0.6 * DT;
  if (len > 0.05) s.yaw = Math.atan2(input.mx, input.mz);
  s.x = clamp(s.x + input.mx * k, JAIL.x - JAIL.half, JAIL.x + JAIL.half);
  s.z = clamp(s.z + input.mz * k, JAIL.z - JAIL.half, JAIL.z + JAIL.half);
  if (input.jump && s.y <= 0) s.vy = JUMP * 0.7;
  s.vy -= GRAVITY * DT;
  s.y = Math.max(0, s.y + s.vy * DT);
  if (s.y === 0) s.vy = 0;
}

/** Eén vaste tijdstap; past `s` aan. */
export function step(s: MoveState, input: MoveInput) {
  if (s.held) { if (s.held === HELD.cell) pace(s, input); return; } // anders bepaalt de politie waar je bent
  if (s.ladder >= 0) { climb(s, input); return; }
  let { mx, mz } = input;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  const free = s.stun <= 0;
  const speed = free ? (input.run && !s.carry ? RUN : WALK) * (SHOES_FASTER[s.shoes] ?? 1) : 0;

  if (free && len > 0.05) {
    const d = angleDelta(s.yaw, Math.atan2(mx, mz));
    s.yaw = angleDelta(0, s.yaw + clamp(d, -TURN * DT, TURN * DT));
  }

  const ground = groundHeight(s.x, s.z, s.y);
  if (free && !s.carry && input.jump && s.y <= ground + 0.001 && s.vy <= 0) s.vy = JUMP;

  s.x += (mx * speed + s.kx) * DT;
  s.z += (mz * speed + s.kz) * DT;
  const drag = Math.exp(-KNOCK_DRAG * DT);
  s.kx = Math.abs(s.kx) < 0.05 ? 0 : s.kx * drag;
  s.kz = Math.abs(s.kz) < 0.05 ? 0 : s.kz * drag;
  s.stun = Math.max(0, s.stun - DT);

  // Verticaal vóór de botsingen: zo land je niet een tik te laat op een heg of auto.
  const prevY = s.y;
  s.vy -= GRAVITY * DT;
  s.y += s.vy * DT;
  const floor = groundHeight(s.x, s.z, prevY);
  if (s.y <= floor) { s.y = floor; s.vy = 0; }

  for (const b of colliders) {
    if (s.y >= b.h - 0.05) continue;
    const nx = clamp(s.x, b.minX, b.maxX), nz = clamp(s.z, b.minZ, b.maxZ);
    const dx = s.x - nx, dz = s.z - nz, d2 = dx * dx + dz * dz;
    if (d2 >= RADIUS * RADIUS) continue;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      s.x = nx + (dx / d) * RADIUS;
      s.z = nz + (dz / d) * RADIUS;
    } else {
      const left = s.x - b.minX, right = b.maxX - s.x, back = s.z - b.minZ, front = b.maxZ - s.z;
      const m = Math.min(left, right, back, front);
      if (m === left) s.x = b.minX - RADIUS;
      else if (m === right) s.x = b.maxX + RADIUS;
      else if (m === back) s.z = b.minZ - RADIUS;
      else s.z = b.maxZ + RADIUS;
    }
  }
  s.x = clamp(s.x, CENTER.x - EDGE, CENTER.x + EDGE);
  s.z = clamp(s.z, CENTER.z - EDGE, CENTER.z + EDGE);
}
