// Anyone who breaks a window gets picked up: the police car arrives, an officer arrests you and you are locked up for a while.
import { angleDelta, DT, step, type MoveState, newState } from '../shared/movement.ts';
import { PAY } from '../shared/gear.ts';
import { freeSpot, HELD, JAIL, REPAIR, SENTENCE, stoneNear, throwStone } from '../shared/stone.ts';
import { inFront, relative, RING, ringAhead, ringAt, ringOf, STATION, toCorner, turn, turnYaw, type Wall } from '../shared/street.ts';
import type { Player, Room } from './room.ts';
import { Walker } from './route.ts';

const TOP_SPEED = 16, STOP_BEFORE = 2.9;
/** Where the garage driveway meets the loop, and how many metres further the car is in the middle of the road. */
const EXIT = turn(STATION.k, STATION.garage, 0), GATE = ringOf(EXIT.x, EXIT.z).s, MERGE = 4;
const STRAIGHT = 9, DRIVEWAY = STRAIGHT + 6;

/** From inside the garage (0) to the road (DRIVEWAY). `dir` is the way it turns. */
function driveway(d: number, dir: number): Wall {
  const k = STATION.k, a = STATION.garage;
  if (d < STRAIGHT) return { ...turn(k, a, -13 + d), yaw: turnYaw(k) };
  const t = Math.min(1, (d - STRAIGHT) / (DRIVEWAY - STRAIGHT)), u = 1 - t;
  return { ...turn(k, a + dir * MERGE * t * t, -4 * u * u), yaw: turnYaw(k, Math.atan2(dir * MERGE * 2 * t, 8 * u)) };
}
const CHASE_TIME = 14, CHASE_MAX = 25, LEAD_TIME = 10;

/** `s` is the position on the loop, `d` the one on the driveway. */
interface Car { x: number; z: number; yaw: number; s: number; d: number; dir: 1 | -1; v: number; phase: 'out' | 'come' | 'chase' | 'lead' | 'go' | 'in'; target: number; side: number; since: number }

export class Police {
  broken = new Map<number, { u: number; v: number; until: number }>();
  wanted: number[] = [];
  car: Car | null = null;
  cop: { state: MoveState; walker: Walker } | null = null;
  private flying: { by: number; w: number; u: number; v: number; at: number }[] = [];
  private release = new Map<number, number>();
  /** Anyone who refreshes the page while serving time, by name: how many seconds are left and until when we remember it. */
  private escaped = new Map<string, { left: number; until: number }>();
  private room: Room;

  constructor(room: Room) { this.room = room; }

  // ---------- Stones and panes ----------

  /** One button: pick up a stone, or throw what you are holding. */
  stone(p: Player, yaw: number, pitch: number) {
    const { room } = this, s = p.state;
    if (s.held || s.stun > 0 || s.carry || s.ladder >= 0 || p.wash >= 0) return;
    if (!p.stone) { p.stone = stoneNear(s.x, s.z, 0.5); return; }
    p.stone = false;
    s.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    const from: [number, number, number] = [s.x, s.y, s.z], f = throwStone(...from, s.yaw, pitch);
    room.broadcast({ t: 'throw', by: p.id, from, yaw: s.yaw, pitch, sponge: false });
    if (f.hit === 'glass') this.flying.push({ by: p.id, w: f.w, u: f.u, v: f.v, at: room.time + f.t });
  }

  brokenMsg() { return { t: 'broken' as const, l: [...this.broken].map(([w, b]): [number, number, number] => [w, b.u, b.v]) }; }

  /** A sponge in the face: the officer needs a moment to recover. */
  splash() { if (this.car?.phase === 'chase' && this.cop) this.cop.state.stun = 1.4; }

  /** New round: everything is whole again. */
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
      room.onEvent(`${by.name} broke a window`);
      room.earn(PAY.glass);
      if (room.round.playing) room.round.row(by).glass++;
      room.residents.angry(f.w);
      if (!by.state.held && !this.wanted.includes(by.id)) this.wanted.push(by.id);
    }
    this.flying = this.flying.filter((o) => o.at > time);
    for (const [w, b] of this.broken) if (b.until <= time) { this.broken.delete(w); changed = true; }
    if (changed) room.broadcast(this.brokenMsg());
  }

  // ---------- Police ----------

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
      const id = this.wanted[0]!, { x, z } = this.room.players.get(id)!.state, { s } = ringOf(x, z);
      const dir = ringAhead(GATE, s, 1) < ringAhead(GATE, s, -1) ? 1 : -1;
      this.car = { ...driveway(0, dir), s: GATE, d: 0, dir, v: 0, phase: 'out', target: id, side: 1, since: this.room.time };
      this.say('come', id);
    }
  }

  private say(e: 'come' | 'arrest' | 'drive' | 'free', id: number) { this.room.broadcast({ t: 'police', e, id }); }
  private phase(car: Car, phase: Car['phase']) { car.phase = phase; car.since = this.room.time; }

  /** Puts the car in place; turning is smooth, so a U-turn becomes a skid. */
  private place(car: Car, at: Wall, flip: number) {
    car.x = at.x;
    car.z = at.z;
    car.yaw = angleDelta(0, car.yaw + Math.max(-8 * DT, Math.min(8 * DT, angleDelta(car.yaw, at.yaw + flip))));
  }

  /** Drives `left` metres along the loop and brakes neatly; returns true once it has arrived. */
  private drive(car: Car, left: number) {
    if (left < 0.15) { car.v = 0; return true; }
    const corner = Math.max(0, toCorner(car.s) - 3);
    car.v = Math.min(TOP_SPEED, car.v + 13 * DT, Math.sqrt(2 * 12 * left), Math.sqrt(81 + 2 * 12 * corner));
    car.s = (car.s + car.dir * Math.min(left, car.v * DT) + RING) % RING;
    this.place(car, ringAt(car.s), car.dir > 0 ? 0 : Math.PI);
    // Anyone who stays on the road rolls over the bonnet.
    if (car.v > 4) {
      for (const p of this.room.players.values()) {
        const { x, y, z } = p.state, { right, out } = relative(car, x, z);
        if (p.state.held || p.state.ladder >= 0 || this.room.time < p.safeUntil || Math.abs(out) > 2.4 || Math.abs(right) > 1.25 || y > 1.2) continue;
        const to = inFront({ x: 0, z: 0, yaw: car.yaw }, right < 0 ? -1 : 1, -0.4);
        this.room.knock(p, to.x, to.z, 0.7);
        this.room.broadcast({ t: 'push', by: 0, hit: [p.id] });
      }
    }
    return false;
  }

  private tickCar(car: Car) {
    const { room } = this, target = room.players.get(car.target), since = room.time - car.since;
    if (!target && !['out', 'go', 'in'].includes(car.phase)) this.home(car);

    if (car.phase === 'out') {
      car.v = Math.min(9, car.v + 9 * DT);
      car.d += car.v * DT;
      this.place(car, driveway(car.d, car.dir), 0);
      if (car.d < DRIVEWAY) return;
      car.s = GATE + car.dir * MERGE;
      if (target) this.phase(car, 'come'); else this.home(car);
    } else if (car.phase === 'come') {
      const { s } = ringOf(target!.state.x, target!.state.z), ahead = ringAhead(car.s, s, car.dir);
      // If the culprit has already slipped past behind it, it stops here.
      if (!this.drive(car, ahead > RING / 2 ? 0 : Math.max(0, ahead - STOP_BEFORE))) return;
      car.side = relative(car, target!.state.x, target!.state.z).right < 0 ? -1 : 1;
      const at = this.door(car);
      this.cop = { state: newState(at.x, at.z), walker: new Walker() };
      this.phase(car, 'chase');
    } else if (car.phase === 'chase') {
      const s = this.cop!.state, o = target!.state;
      // Just a bit faster than you, and after a while he has had enough.
      const steps = since > CHASE_TIME ? 2 : Math.floor(since * 10) % 3 ? 1 : 2;
      for (let i = 0; i < steps; i++) step(s, this.cop!.walker.to(s, o.x, o.z, true));
      if ((s.stun <= 0 && Math.hypot(o.x - s.x, o.z - s.z) < (o.y > 0.6 ? 1.6 : 1.1)) || since > CHASE_MAX) this.arrest(car, target!);
    } else if (car.phase === 'lead') {
      const s = this.cop!.state, o = target!.state, at = this.door(car);
      step(s, this.cop!.walker.to(s, at.x, at.z, true, 0.75));
      const dx = s.x - o.x, dz = s.z - o.z, d = Math.hypot(dx, dz);
      if (d > 0.9) { o.x += dx / d * (d - 0.9); o.z += dz / d * (d - 0.9); o.yaw = Math.atan2(dx, dz); }
      o.y += (s.y - o.y) * 0.25;
      if (Math.hypot(s.x - at.x, s.z - at.z) > 0.6 && since < LEAD_TIME) return;
      o.held = HELD.car;
      this.home(car);
      this.ride(car, target!);
      this.say('drive', target!.id);
    } else if (car.phase === 'go') {
      const there = this.drive(car, ringAhead(car.s, GATE - car.dir * MERGE, car.dir));
      if (target) this.ride(car, target);
      if (!there) return;
      car.d = DRIVEWAY;
      car.v = 5;
      this.phase(car, 'in');
    } else {
      car.v = Math.min(7, car.v + 6 * DT);
      car.d -= car.v * DT;
      this.place(car, driveway(car.d, -car.dir), Math.PI);
      if (target) this.ride(car, target);
      if (car.d > 0) return;
      this.car = null;
      if (!target || target.state.held !== HELD.car) return;
      this.lock(target, SENTENCE);
    }
  }

  /** Next to the car door on the culprit's side. */
  private door(car: Car) { return inFront(car, car.side * 1.4, 0); }

  /** Back to the station, along the shortest side. */
  private home(car: Car) {
    this.cop = null;
    const far = (dir: 1 | -1) => ringAhead(car.s, GATE - dir * MERGE, dir);
    car.dir = far(1) < far(-1) ? 1 : -1;
    this.phase(car, 'go');
  }

  private ride(car: Car, p: Player) { Object.assign(p.state, { x: car.x, y: 0, z: car.z, yaw: car.yaw }); }

  private arrest(car: Car, p: Player) {
    this.wanted = this.wanted.filter((id) => id !== p.id);
    this.room.dropLadder(p);
    Object.assign(p.state, { ladder: -1, stun: 0, kx: 0, kz: 0, vy: 0, held: HELD.led });
    p.wash = -1;
    p.stone = false;
    this.phase(car, 'lead');
    this.say('arrest', p.id);
  }

  gone(p: Player) {
    const at = this.release.get(p.id);
    if (!p.state.held) return;
    this.escaped.set(p.name, { left: at === undefined ? SENTENCE : Math.max(1, at - this.room.time), until: this.room.time + 120 });
  }
  back(p: Player) {
    const e = this.escaped.get(p.name);
    this.escaped.delete(p.name);
    if (e && this.room.time < e.until) this.lock(p, e.left);
  }
  private lock(p: Player, left: number) {
    const at = turn(STATION.k, STATION.cell - 1.5 + p.slot * 0.6, -11.15);
    Object.assign(p.state, { ...at, y: 0, yaw: JAIL.yaw, held: HELD.cell });
    this.release.set(p.id, this.room.time + left);
    this.room.broadcast({ t: 'police', e: 'jail', id: p.id, left });
  }

  private free(p: Player) {
    const at = freeSpot(p.slot);
    Object.assign(p.state, { ...newState(at.x, at.z), yaw: JAIL.yaw, shoes: p.state.shoes });
    p.safeUntil = this.room.time + 2;
    this.say('free', p.id);
  }
}
