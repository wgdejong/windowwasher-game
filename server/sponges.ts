// Wet sponges: they fly like a stone, but make things wet instead of broken.
import { DT } from '../shared/movement.ts';
import { HELD, throwStone, type Flight } from '../shared/stone.ts';
import { panes } from '../shared/street.ts';
import { soak, SPONGE_WATER } from '../shared/wash.ts';
import type { Player, Room } from './room.ts';

const COOLDOWN = 0.9;

export class Sponges {
  private flying: { by: Player; f: Flight; since: number }[] = [];
  private readyAt = new Map<number, number>();
  private room: Room;
  constructor(room: Room) { this.room = room; }

  throw(p: Player, yaw: number, pitch: number) {
    const { room } = this, s = p.state;
    if (s.held || s.stun > 0 || s.carry || s.ladder >= 0 || p.wash >= 0 || p.water < SPONGE_WATER || room.time < (this.readyAt.get(p.id) ?? 0)) return;
    this.readyAt.set(p.id, room.time + COOLDOWN);
    p.water -= SPONGE_WATER;
    s.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    const from: [number, number, number] = [s.x, s.y, s.z];
    this.flying.push({ by: p, f: throwStone(...from, s.yaw, pitch), since: room.time });
    room.broadcast({ t: 'throw', by: p.id, from, yaw: s.yaw, pitch, sponge: true });
  }

  tick() {
    this.flying = this.flying.filter((o) => !this.fly(o));
    for (const id of this.readyAt.keys()) if (!this.room.players.has(id)) this.readyAt.delete(id);
  }

  /** One tick further; returns true when it has hit something. */
  private fly({ by, f, since }: { by: Player; f: Flight; since: number }) {
    const { room } = this, age = room.time - since;
    for (let k = 1; k <= 3; k++) {
      const t = Math.min(f.t, age - DT + k * DT / 3), [x, y, z] = f.at(t);
      const near = (o: { x: number; y: number; z: number }, high: number) => Math.hypot(o.x - x, o.z - z) < 0.6 && y > o.y - 0.1 && y < o.y + high;
      const hit = (id: number) => {
        room.broadcast({ t: 'splat', by: by.id, id, at: [x, y, z].map((v) => Math.round(v * 100) / 100) as [number, number, number] });
        return true;
      };
      for (const p of room.players.values()) {
        if (p === by || p.state.held === HELD.car || p.state.held === HELD.cell || !near(p.state, 1.9)) continue;
        if (room.round.playing) { room.round.row(by).hits++; room.round.row(p).wet++; }
        return hit(p.id);
      }
      const { dog } = room.mishaps, { cop } = room.police;
      if (dog && !dog.leaving && near(dog.state, 1.1)) { room.mishaps.shooDog(by); return hit(0); }
      if (cop && near(cop.state, 1.9)) { room.police.splash(); return hit(0); }
      if (t < f.t) continue;
      if (f.hit === 'glass') this.window(by, f);
      return true;
    }
    return false;
  }

  private window(by: Player, f: Flight) {
    const { room } = this, cells = room.round.cells[f.w];
    if (!room.round.playing) return;
    if (room.mishaps.bird?.w === f.w) room.mishaps.shooBird(by);
    if (!cells || room.police.broken.has(f.w)) return;
    const changed = soak(cells, panes[f.w]!, f.u, f.v);
    if (!changed) return;
    room.round.left -= changed;
    room.round.row(by).soap += changed;
    room.events.touch(f.w);
    room.broadcast({ t: 'soak', by: by.id, w: f.w, u: f.u, v: f.v });
  }
}
