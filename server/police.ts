// Wie een ruit ingooit, wordt opgehaald: de politieauto komt, een agent pakt je op en je zit even vast.
import { DT, step, type MoveState, newState } from '../shared/movement.ts';
import { HELD, JAIL, REPAIR, SENTENCE, stoneNear, throwStone } from '../shared/stone.ts';
import { spawnPoint } from '../shared/street.ts';
import type { Player, Room } from './room.ts';
import { Walker } from './route.ts';

/** Hier komt de auto uit de heg aan het eind van de straat, en hier verdwijnt hij weer. */
const FAR = 54, TOP_SPEED = 16, STOP_BEFORE = 2.9;
const CHASE_TIME = 14, CHASE_MAX = 25, LEAD_TIME = 10;

interface Car { x: number; dir: 1 | -1; v: number; phase: 'come' | 'chase' | 'lead' | 'go' | 'leave'; target: number; side: number; since: number }

export class Police {
  broken = new Map<number, { u: number; v: number; until: number }>();
  wanted: number[] = [];
  car: Car | null = null;
  cop: { state: MoveState; walker: Walker } | null = null;
  private flying: { by: number; w: number; u: number; v: number; at: number }[] = [];
  private release = new Map<number, number>();
  private room: Room;

  constructor(room: Room) { this.room = room; }

  // ---------- Stenen en ruiten ----------

  /** Eén knop: een steen pakken, of gooien wat je vasthebt. */
  stone(p: Player, yaw: number, pitch: number) {
    const { room } = this, s = p.state;
    if (s.held || s.stun > 0 || s.carry || s.ladder >= 0 || p.wash >= 0) return;
    if (!p.stone) { p.stone = stoneNear(s.x, s.z, 0.5); return; }
    p.stone = false;
    s.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    const from: [number, number, number] = [s.x, s.y, s.z], f = throwStone(...from, s.yaw, pitch);
    room.broadcast({ t: 'throw', by: p.id, from, yaw: s.yaw, pitch });
    if (f.hit === 'glass') this.flying.push({ by: p.id, w: f.w, u: f.u, v: f.v, at: room.time + f.t });
  }

  brokenMsg() { return { t: 'broken' as const, l: [...this.broken].map(([w, b]): [number, number, number] => [w, b.u, b.v]) }; }

  /** Nieuwe ronde: alles weer heel. */
  repairAll() {
    if (!this.broken.size) return;
    this.broken.clear();
    this.room.broadcast(this.brokenMsg());
  }

  private tickGlass() {
    const { room } = this, { time } = room;
    let changed = false;
    for (const f of this.flying.filter((o) => o.at <= time)) {
      if (this.broken.has(f.w)) continue;
      this.broken.set(f.w, { u: f.u, v: f.v, until: time + REPAIR });
      changed = true;
      for (const p of room.players.values()) if (p.wash === f.w) p.wash = -1;
      const by = room.players.get(f.by);
      if (!by) continue;
      room.onEvent(`${by.name} gooit een ruit in`);
      if (!by.state.held && !this.wanted.includes(by.id)) this.wanted.push(by.id);
    }
    this.flying = this.flying.filter((o) => o.at > time);
    for (const [w, b] of this.broken) if (b.until <= time) { this.broken.delete(w); changed = true; }
    if (changed) room.broadcast(this.brokenMsg());
  }

  // ---------- Politie ----------

  tick() {
    this.tickGlass();
    this.wanted = this.wanted.filter((id) => this.room.players.has(id));
    for (const [id, at] of this.release) {
      const p = this.room.players.get(id);
      if (p && this.room.time < at) continue;
      this.release.delete(id);
      if (p) this.free(p);
    }
    if (this.car) this.tickCar(this.car);
    else if (this.wanted.length) {
      const dir = Math.random() < 0.5 ? 1 : -1, id = this.wanted[0]!;
      this.car = { x: -dir * FAR, dir, v: TOP_SPEED, phase: 'come', target: id, side: 1, since: this.room.time };
      this.say('come', id);
    }
  }

  private say(e: 'come' | 'arrest' | 'drive' | 'jail' | 'free', id: number) { this.room.broadcast({ t: 'police', e, id }); }
  private phase(car: Car, phase: Car['phase']) { car.phase = phase; car.since = this.room.time; }

  /** Rijdt vooruit en remt netjes af; geeft true als hij er is. */
  private drive(car: Car, to: number, stop: boolean) {
    const left = (to - car.x) * car.dir;
    if (left < 0.15) { car.v = 0; return true; }
    car.v = Math.min(TOP_SPEED, car.v + 13 * DT, stop ? Math.sqrt(2 * 12 * left) : TOP_SPEED);
    car.x += car.dir * Math.min(left, car.v * DT);
    // Wie op de rijbaan blijft staan, rolt over de motorkap.
    if (car.v > 4) {
      for (const p of this.room.players.values()) {
        const { x, y, z } = p.state;
        if (p.state.held || p.state.ladder >= 0 || this.room.time < p.safeUntil || Math.abs(x - car.x) > 2.4 || Math.abs(z) > 1.25 || y > 1.2) continue;
        this.room.knock(p, car.dir * 0.4, z < 0 ? -1 : 1, 0.7);
        this.room.broadcast({ t: 'push', by: 0, hit: [p.id] });
      }
    }
    return false;
  }

  private tickCar(car: Car) {
    const { room } = this, target = room.players.get(car.target), since = room.time - car.since;
    if (!target && car.phase !== 'leave') { this.cop = null; this.phase(car, 'leave'); }

    if (car.phase === 'come') {
      const stop = Math.max(-35, Math.min(35, target!.state.x - car.dir * STOP_BEFORE));
      if (!this.drive(car, stop, true)) return;
      car.side = target!.state.z < 0 ? -1 : 1;
      this.cop = { state: newState(car.x, car.side * 1.4), walker: new Walker() };
      this.phase(car, 'chase');
    } else if (car.phase === 'chase') {
      const s = this.cop!.state, o = target!.state;
      // Net iets sneller dan jij, en na een tijdje is hij het zat.
      const steps = since > CHASE_TIME ? 2 : Math.floor(since * 10) % 3 ? 1 : 2;
      for (let i = 0; i < steps; i++) step(s, this.cop!.walker.to(s, o.x, o.z, true));
      if (Math.hypot(o.x - s.x, o.z - s.z) < (o.y > 0.6 ? 1.6 : 1.1) || since > CHASE_MAX) this.arrest(car, target!);
    } else if (car.phase === 'lead') {
      const s = this.cop!.state, o = target!.state, z = car.side * 1.4;
      step(s, this.cop!.walker.to(s, car.x, z, true, 0.75));
      const dx = s.x - o.x, dz = s.z - o.z, d = Math.hypot(dx, dz);
      if (d > 0.9) { o.x += dx / d * (d - 0.9); o.z += dz / d * (d - 0.9); o.yaw = Math.atan2(dx, dz); }
      o.y += (s.y - o.y) * 0.25;
      if (Math.hypot(s.x - car.x, s.z - z) > 0.6 && since < LEAD_TIME) return;
      this.cop = null;
      o.held = HELD.car;
      this.phase(car, 'go');
      this.ride(car, target!);
      this.say('drive', target!.id);
    } else if (car.phase === 'go') {
      const there = this.drive(car, car.dir * FAR, false);
      this.ride(car, target!);
      if (!there) return;
      this.car = null;
      Object.assign(target!.state, { x: JAIL.x - 1.5 + target!.slot * 0.6, y: 0, z: JAIL.z, yaw: 0, held: HELD.cell });
      this.release.set(target!.id, room.time + SENTENCE);
      this.say('jail', target!.id);
    } else if (this.drive(car, car.dir * FAR, false)) this.car = null;
  }

  private ride(car: Car, p: Player) { Object.assign(p.state, { x: car.x, y: 0, z: 0, yaw: car.dir * Math.PI / 2 }); }

  private arrest(car: Car, p: Player) {
    this.wanted = this.wanted.filter((id) => id !== p.id);
    this.room.dropLadder(p);
    Object.assign(p.state, { ladder: -1, stun: 0, kx: 0, kz: 0, vy: 0, held: HELD.led });
    p.wash = -1;
    p.stone = false;
    this.phase(car, 'lead');
    this.say('arrest', p.id);
  }

  private free(p: Player) {
    const at = spawnPoint(p.slot);
    Object.assign(p.state, { ...newState(at.x, at.z) });
    p.safeUntil = this.room.time + 2;
    this.say('free', p.id);
  }
}
