// When the bird and the dog come by and what they do. Only during a round.
import { angleDelta, newState, step, type MoveState } from '../shared/movement.ts';
import { BIRD_WAIT, nearBird, splat } from '../shared/mishap.ts';
import { CENTER, HALF, panes } from '../shared/street.ts';
import { workLeft } from '../shared/wash.ts';
import type { Player, Room } from './room.ts';
import { Walker } from './route.ts';

/** The dog comes out of the bushes in one of the four outer corners of the neighbourhood. */
const BUSH = HALF + 14.5;
const CHASE_TIME = 20, LEAVE_TIME = 20, BITE = 0.95;

interface Dog { state: MoveState; target: number; until: number; leaving: boolean; walker: Walker; home: { x: number; z: number } }

export class Mishaps {
  bird: { w: number; u: number; at: number } | null = null;
  dog: Dog | null = null;
  random: () => number = Math.random;
  private birdAt = 0;
  private dogAt = 0;
  private room: Room;

  constructor(room: Room) { this.room = room; }

  /** New round: some peace and quiet first. */
  reset() {
    this.bird = this.dog = null;
    this.planBird();
    this.planDog();
  }
  /** More players: more frequent mishaps. */
  private planBird() {
    if (this.room.events.now?.kind === 'birds') { this.birdAt = this.room.time + 1 + this.random() * 2; return; }
    this.birdAt = this.room.time + (30 + this.random() * 20) / (0.75 + 0.25 * this.room.players.size);
  }
  /** Bird invasion: the next one comes right away. */
  hurry() { this.birdAt = Math.min(this.birdAt, this.room.time + 1); }
  private planDog() { this.dogAt = this.room.time + (45 + this.random() * 35) / (0.85 + 0.15 * this.room.players.size); }

  tick() {
    const { room } = this;
    if (!room.round.playing || !room.settings.mishaps) {
      if (this.bird) room.broadcast({ t: 'shoo', by: 0 });
      this.bird = this.dog = null;
      return;
    }
    this.tickBird();
    this.tickDog();
  }

  // ---------- Bird ----------

  private tickBird() {
    const { room } = this, { round, time } = room;
    if (this.bird) {
      if (time < this.bird.at) return;
      const { w, u } = this.bird, added = splat(round.cells[w]!, panes[w]!, u);
      round.left += added;
      round.work += added;
      this.bird = null;
      this.planBird();
      room.broadcast({ t: 'poop', w, u });
      return;
    }
    if (time < this.birdAt || round.endsAt - time < 20) return;
    const clean = panes.filter((p) => {
      const c = round.cells[p.index];
      return c && workLeft(c) === 0 && !room.police.broken.has(p.index);
    });
    if (!clean.length) { this.birdAt = time + 3; return; }
    const p = clean[Math.floor(this.random() * clean.length)]!;
    this.bird = { w: p.index, u: Math.round((0.35 + this.random() * (p.w - 0.7)) * 100) / 100, at: time + BIRD_WAIT };
    room.broadcast({ t: 'bird', ...this.bird });
  }

  // ---------- Dog ----------

  private tickDog() {
    const { room } = this, { time } = room;
    const dog = this.dog;
    if (!dog) {
      if (time < this.dogAt) return;
      const free = [...room.players.values()].filter((p) => this.canCatch(p));
      if (!free.length) { this.dogAt = time + 3; return; }
      const target = free[Math.floor(this.random() * free.length)]!;
      // From one of the two nearest corners.
      const home = this.corners(target.state.x, target.state.z)[this.random() < 0.5 ? 0 : 1]!;
      this.dog = { state: newState(home.x, home.z), target: target.id, until: time + CHASE_TIME, leaving: false, walker: new Walker(), home };
      room.broadcast({ t: 'dog', e: 'come', id: target.id });
      return;
    }
    const s = dog.state, target = room.players.get(dog.target);
    if (!dog.leaving && (!target || !this.canCatch(target) || time > dog.until)) this.leave(dog);
    if (dog.leaving && (Math.hypot(s.x - dog.home.x, s.z - dog.home.z) < 1 || time > dog.until)) { this.dog = null; this.planDog(); return; }

    step(s, dog.walker.to(s, dog.leaving ? dog.home.x : target!.state.x, dog.leaving ? dog.home.z : target!.state.z, true));

    if (dog.leaving) return;
    const o = target!.state, dx = o.x - s.x, dz = o.z - s.z, d = Math.hypot(dx, dz);
    // So jumping over the dog works.
    if (d > BITE || Math.abs(o.y - s.y) > 0.6 || time < target!.safeUntil) return;
    room.knock(target!, d > 0.01 ? dx / d : Math.sin(s.yaw), d > 0.01 ? dz / d : Math.cos(s.yaw), 0.6);
    room.round.row(target!).dog++;
    room.broadcast({ t: 'dog', e: 'hit', id: target!.id });
    this.leave(dog);
  }

  private canCatch(p: Player) { return p.state.ladder < 0 && p.state.stun <= 0 && !p.state.held; }
  /** The outer corners, nearest first. */
  private corners(x: number, z: number) {
    return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => ({ x: CENTER.x + i! * BUSH, z: CENTER.z + j! * BUSH }))
      .sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z));
  }
  private leave(dog: Dog) {
    dog.leaving = true;
    dog.until = this.room.time + LEAVE_TIME;
    dog.home = this.corners(dog.state.x, dog.state.z)[0]!;
  }

  shooBird(p: Player) {
    if (!this.bird) return;
    this.bird = null;
    this.planBird();
    this.room.round.row(p).birds++;
    this.room.broadcast({ t: 'shoo', by: p.id });
  }
  shooDog(p: Player) {
    if (!this.dog || this.dog.leaving) return;
    this.leave(this.dog);
    this.room.broadcast({ t: 'dog', e: 'away', id: p.id });
  }

  /** Someone pushes: chases away a bird above the window or a dog right in front of you. */
  scare(p: Player) {
    const { x, z, yaw } = p.state;
    if (this.bird && nearBird(panes[this.bird.w]!, x, z, 0.5)) this.shooBird(p);
    const dog = this.dog;
    if (!dog || dog.leaving) return;
    const dx = dog.state.x - x, dz = dog.state.z - z;
    if (Math.hypot(dx, dz) > 2.6 || Math.abs(angleDelta(yaw, Math.atan2(dx, dz))) > 1.2) return;
    this.shooDog(p);
  }
}
