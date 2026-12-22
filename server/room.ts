// The game state: who is there, where everyone is and who knocks over whom. Knows nothing about networking.
import { CLIMB_TOP, ladderCount, ladderFoot, ladderNear, upperPaneAt, type Ladder } from '../shared/ladder.ts';
import { angleDelta, NO_INPUT, newState, step, TICK_RATE, type MoveInput, type MoveState } from '../shared/movement.ts';
import { COLORS, MAX_PLAYERS, type LadderAction, type PlayerInfo, type ServerMsg, type Settings, type SnapPlayer, type Spot } from '../shared/protocol.ts';
import { paneAt, panes, spawnPoint, van, waterAt } from '../shared/street.ts';
import { encode, TOOL_SPEED, type Segment, type Tool } from '../shared/wash.ts';
import { EMOTES } from '../shared/mishap.ts';
import { PAY } from '../shared/gear.ts';
import { Bots } from './bots.ts';
import { Events } from './events.ts';
import { Mishaps } from './mishaps.ts';
import { Police } from './police.ts';
import { Residents } from './residents.ts';
import { Round } from './round.ts';
import { Shop } from './shop.ts';
import { Sponges } from './sponges.ts';

const PUSH_RANGE = 1.9, PUSH_COOLDOWN = 0.8, PUSH_SPEED = 11, PUSH_STUN = 1.1, PUSH_SAFE = 0.9;
const MAX_QUEUE = 15;
const IDLE_TICKS = 10;
/** Share of your water that you spill when knocked over. */
const SPILL = 0.5;
const SLACK = 0.5;
const EMOTE_COOLDOWN = 0.6;
/** How fast (radians per tick) you must turn to knock someone over with a ladder. */
const SWING = 0.2, SWING_REACH = 2;
const REACH_TICK = (TOOL_SPEED * 1.25) / TICK_RATE, REACH_MAX = 4;

export interface Player extends PlayerInfo {
  slot: number;
  state: MoveState;
  queue: { seq: number; input: MoveInput }[];
  ack: number;
  /** How many steps this player may still take; prevents walking faster by sending extra messages. */
  budget: number;
  idle: number;
  pushReadyAt: number;
  safeUntil: number;
  water: number;
  /** Window you are working on, or -1. */
  wash: number;
  /** How many metres your tool may still travel; prevents cleaning a window in one message. */
  reach: number;
  lastYaw: number;
  emoteReadyAt: number;
  /** Is holding a stone. */
  stone: boolean;
  send: (m: ServerMsg) => void;
}

const r = (v: number) => Math.round(v * 1000) / 1000;
const info = (p: Player): PlayerInfo => ({ id: p.id, name: p.name, color: p.color, ...(p.bot && { bot: true }), ...(p.hat && { hat: p.hat }) });

export class Room {
  players = new Map<number, Player>();
  round = new Round();
  mishaps = new Mishaps(this);
  settings: Settings = { minutes: 10, dirt: 'normal', mishaps: true, bots: 0 };
  bots = new Bots(this);
  police = new Police(this);
  events = new Events(this);
  residents = new Residents(this);
  sponges = new Sponges(this);
  shop = new Shop(this);
  ladders: Ladder[] = [];
  onEvent: (text: string) => void = () => {};
  time = 0;
  private ticks = 0;
  private nextId = 1;

  get humans() { let n = 0; for (const p of this.players.values()) if (!p.bot) n++; return n; }
  /** Computer players make room for a friend. */
  get full() { return this.humans >= MAX_PLAYERS; }

  broadcast(m: ServerMsg) { for (const p of this.players.values()) p.send(m); }

  join(name: string, color: number, send: Player['send'], bot = false): Player {
    if (this.players.size >= MAX_PLAYERS) this.bots.dismiss();
    const used = new Set([...this.players.values()].map((p) => p.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    const at = spawnPoint(slot);
    const p: Player = {
      id: this.nextId++, name, color: ((color % COLORS.length) + COLORS.length) % COLORS.length, slot,
      state: newState(at.x, at.z), queue: [], ack: 0, budget: 3, idle: 0, pushReadyAt: 0, safeUntil: 0,
      water: 1, wash: -1, reach: REACH_MAX, lastYaw: 0, emoteReadyAt: 0, stone: false, bot, hat: bot ? 0 : this.shop.hatOf(name), send,
    };
    p.state.shoes = this.shop.levels.shoes;
    this.broadcast({ t: 'join', p: info(p) });
    this.players.set(p.id, p);
    send({ t: 'welcome', you: p.id, players: [...this.players.values()].map(info) });
    send(this.roundMsg('sync'));
    send(this.ladderMsg());
    send(this.police.brokenMsg());
    send(this.shop.msg());
    send({ t: 'hats', owned: this.shop.owned(name) });
    send(this.events.msg());
    if (this.mishaps.bird) send({ t: 'bird', ...this.mishaps.bird });
    this.police.back(p);
    return p;
  }

  leave(p: Player) {
    if (!this.players.delete(p.id)) return;
    this.dropLadder(p);
    this.police.gone(p);
    this.broadcast({ t: 'leave', id: p.id, name: p.name });
    if (p.bot || this.humans) return;
    this.endRound();
    while (this.bots.list.length) this.bots.dismiss();
  }

  // ---------- Round, water and washing ----------

  private roundMsg(event: 'sync' | 'begin' | 'end'): ServerMsg {
    const r = this.round;
    return { t: 'round', event, playing: r.playing, endsAt: r.endsAt, work: r.work, cells: r.cells.map(encode), result: r.result };
  }

  private ladderMsg(): ServerMsg { return { t: 'ladders', l: this.ladders }; }

  sendLadders() { this.broadcast(this.ladderMsg()); }

  earn(amount: number) {
    if (this.round.playing) this.round.money += amount;
    this.shop.earn(amount);
  }

  /** Next to the van, in a row. */
  private spare(i: number): Ladder { return { by: 0, pane: -1, x: van.x + 1.6 * Math.floor(i / 3), z: -0.8 + (i % 3) * 0.5, yaw: Math.PI / 2 }; }
  addLadder() {
    if (!this.round.playing) return;
    this.ladders.push(this.spare(this.ladders.length));
    this.sendLadders();
  }

  dropLadder(p: Player) {
    p.state.carry = false;
    const l = this.ladders.find((o) => o.by === p.id);
    if (!l) return;
    Object.assign(l, { by: 0, pane: -1, x: r(p.state.x), z: r(p.state.z), yaw: r(p.state.yaw) });
    this.broadcast(this.ladderMsg());
  }

  ladder(p: Player, action: LadderAction) {
    const s = p.state;
    if (s.held || s.stun > 0 || s.ladder >= 0 || p.wash >= 0) return;
    if (action === 'drop') { this.dropLadder(p); return; }
    if (action === 'place') {
      const l = this.ladders.find((o) => o.by === p.id), pane = upperPaneAt(s.x, s.y, s.z, SLACK);
      if (!l || !pane || this.ladders.some((o) => o.pane === pane.index)) return;
      Object.assign(l, { by: 0, pane: pane.index, ...ladderFoot(pane) });
      s.carry = false;
      this.broadcast(this.ladderMsg());
      return;
    }
    const l = s.carry ? undefined : ladderNear(this.ladders, s.x, s.y, s.z, SLACK);
    if (!l || (l.pane >= 0 && [...this.players.values()].some((o) => o.state.ladder === l.pane))) return;
    if (action === 'take') {
      Object.assign(l, { by: p.id, pane: -1 });
      s.carry = true;
      this.broadcast(this.ladderMsg());
    } else if (l.pane >= 0) {
      s.ladder = l.pane;
      s.yaw = l.yaw;
    }
  }

  beginRound() {
    if (!this.humans) return false;
    // A computer player is slower and counts for just over half a human in extra work.
    this.round.begin(this.time, this.humans + this.bots.list.length * 0.6, this.settings);
    for (const p of this.players.values()) {
      p.water = 1;
      p.wash = -1;
      p.state.ladder = -1;
      p.state.carry = false;
      this.round.row(p);
    }
    this.mishaps.reset();
    this.police.repairAll();
    this.bots.reset();
    this.events.reset();
    this.residents.reset();
    this.ladders = Array.from({ length: ladderCount(this.players.size, this.shop.levels.ladder) }, (_, i) => this.spare(i));
    this.broadcast(this.ladderMsg());
    this.broadcast(this.roundMsg('begin'));
    this.onEvent('Round started');
    return true;
  }

  endRound() {
    if (!this.round.playing) return false;
    if (this.round.left === 0) this.earn(PAY.won);
    this.events.finish();
    this.round.end(this.time);
    for (const p of this.players.values()) p.wash = -1;
    this.broadcast(this.roundMsg('end'));
    this.onEvent(`Round finished: ${this.round.result!.percent}% clean`);
    return true;
  }

  use(p: Player) {
    const source = p.state.stun > 0 || p.state.held ? null : waterAt(p.state.x, p.state.z, SLACK);
    if (source === 'van' && !this.round.playing) this.beginRound();
    else if (source) p.water = 1;
  }

  wash(p: Player, w: number) {
    const s = p.state;
    const pane = s.ladder < 0 ? paneAt(s.x, s.y, s.z, SLACK) : s.y > CLIMB_TOP - SLACK ? panes[s.ladder] : undefined;
    if (s.carry || s.held || this.police.broken.has(w) || !this.round.playing || p.state.stun > 0 || !pane || pane.index !== w || !this.round.cells[w]) { p.wash = -1; return; }
    p.wash = w;
    p.state.yaw = pane.yaw;
  }

  wipe(p: Player, n: number, w: number, tool: Tool, seg: Segment) {
    const pane = panes[w];
    const length = Math.hypot(seg[2] - seg[0], seg[3] - seg[1]);
    const inside = !!pane && [seg[0], seg[2]].every((x) => x >= 0 && x <= pane.w) && [seg[1], seg[3]].every((y) => y >= 0 && y <= pane.h);
    const max = tool === 0 ? Math.floor(p.water * this.shop.bucket + 1e-6) : 9999;
    if (!this.round.playing || p.wash !== w || !inside || length > p.reach || max <= 0) { p.send({ t: 'nowipe', n }); return; }
    p.reach -= length;
    const wide = this.shop.levels.squeegee, { changed, done, pay } = this.round.wipe(p, w, tool, seg, max, wide);
    this.events.touch(w);
    if (tool === 0) p.water = Math.max(0, p.water - changed / this.shop.bucket);
    this.broadcast({ t: 'wipe', by: p.id, n, w, tool, seg, max, wide });
    if (!done) return;
    this.broadcast({ t: 'clean', w, by: p.id });
    if (pay) { this.earn(pay); this.residents.cleaned(w, p); }
    if (this.round.left === 0) this.endRound();
  }

  input(p: Player, seq: number, input: MoveInput) {
    if (seq <= (p.queue.at(-1)?.seq ?? p.ack)) return;
    p.queue.push({ seq, input });
    if (p.queue.length > MAX_QUEUE) p.ack = p.queue.shift()!.seq;
  }

  push(p: Player) {
    if (this.time < p.pushReadyAt || p.state.held || p.state.stun > 0 || p.state.ladder >= 0) return;
    p.pushReadyAt = this.time + PUSH_COOLDOWN;
    const fx = Math.sin(p.state.yaw), fz = Math.cos(p.state.yaw);
    const hit: number[] = [];
    for (const o of this.players.values()) {
      if (o === p || o.state.held || this.time < o.safeUntil) continue;
      const dx = o.state.x - p.state.x, dz = o.state.z - p.state.z, d = Math.hypot(dx, dz);
      // Anyone on a ladder can be shaken off from below.
      if (d > PUSH_RANGE || (o.state.ladder < 0 && Math.abs(o.state.y - p.state.y) > 1.2)) continue;
      if (d > 0.3 && (dx * fx + dz * fz) / d < 0.4) continue;
      this.knock(o, fx, fz);
      hit.push(o.id);
    }
    if (this.round.playing) this.round.row(p).pushes += hit.length;
    this.broadcast({ t: 'push', by: p.id, hit });
    this.mishaps.scare(p);
  }

  emote(p: Player, e: number) {
    if (!Number.isInteger(e) || !EMOTES[e] || this.time < p.emoteReadyAt || p.state.stun > 0 || p.state.ladder >= 0 || p.wash >= 0) return;
    p.emoteReadyAt = this.time + EMOTE_COOLDOWN;
    if (this.round.playing) this.round.row(p).dances++;
    this.broadcast({ t: 'emote', id: p.id, e });
  }

  knock(o: Player, fx: number, fz: number, force = 1) {
    const s = o.state, wall = panes[s.ladder];
    if (this.round.playing) this.round.row(o).falls++;
    this.dropLadder(o);
    s.ladder = -1;
    // Off a ladder you fall away from the wall; otherwise in the direction you are pushed.
    s.kx = wall ? -Math.sin(wall.yaw) * 5 : fx * PUSH_SPEED * force;
    s.kz = wall ? -Math.cos(wall.yaw) * 5 : fz * PUSH_SPEED * force;
    s.vy = wall ? 2 : 4;
    s.stun = PUSH_STUN;
    o.wash = -1;
    o.water *= 1 - SPILL;
    o.safeUntil = this.time + PUSH_STUN + PUSH_SAFE;
  }

  /** Slapstick: turning quickly with a ladder on your shoulder knocks others over. */
  private swing(p: Player) {
    const turn = angleDelta(p.lastYaw, p.state.yaw);
    p.lastYaw = p.state.yaw;
    if (!p.state.carry || Math.abs(turn) < SWING) return;
    const hit: number[] = [];
    for (const o of this.players.values()) {
      if (o === p || o.state.held || this.time < o.safeUntil || o.state.ladder >= 0) continue;
      const dx = o.state.x - p.state.x, dz = o.state.z - p.state.z, d = Math.hypot(dx, dz);
      if (d < 0.5 || d > SWING_REACH || Math.abs(o.state.y - p.state.y) > 1) continue;
      // Angle to the ladder, which sticks out both in front of and behind you.
      const a = angleDelta(p.state.yaw, Math.atan2(dx, dz)), off = Math.abs(a) > Math.PI / 2 ? Math.PI - Math.abs(a) : Math.abs(a);
      if (off > 0.45) continue;
      const way = Math.sign(turn);
      this.knock(o, dz / d * way, -dx / d * way);
      hit.push(o.id);
    }
    if (!hit.length) return;
    if (this.round.playing) this.round.row(p).pushes += hit.length;
    this.broadcast({ t: 'push', by: p.id, hit });
  }

  tick() {
    this.ticks++;
    this.time = this.ticks / TICK_RATE;
    this.bots.tick();
    for (const p of this.players.values()) {
      p.budget = Math.min(p.budget + 1.05, 10);
      p.reach = Math.min(p.reach + REACH_TICK, REACH_MAX);
      p.idle = p.queue.length ? 0 : p.idle + 1;
      while (p.queue.length && p.budget >= 1) {
        const { seq, input } = p.queue.shift()!;
        step(p.state, p.wash >= 0 ? NO_INPUT : input);
        p.ack = seq;
        p.budget--;
      }
      // No input (tab in the background): keep falling and sliding though.
      if (p.idle > IDLE_TICKS) { step(p.state, NO_INPUT); p.budget = Math.min(p.budget, 3); }
    }
    for (const p of this.players.values()) this.swing(p);
    this.mishaps.tick();
    this.police.tick();
    this.events.tick();
    this.residents.tick();
    this.sponges.tick();
    if (this.round.playing && this.time >= this.round.endsAt) this.endRound();
    if (this.ticks % 2 === 0) this.snapshot();
  }

  private snapshot() {
    const all = [...this.players.values()].map((p): SnapPlayer =>
      [p.id, r(p.state.x), r(p.state.y), r(p.state.z), r(p.state.yaw), p.state.stun > 0 ? 1 : 0, p.wash, r(p.water), p.state.ladder, p.state.held, p.stone ? 1 : 0]);
    const spot = (s?: MoveState): Spot | null => (s ? [r(s.x), r(s.y), r(s.z), r(s.yaw)] : null);
    const { car } = this.police, shared = { dog: spot(this.mishaps.dog?.state), cop: spot(this.police.cop?.state), car: car ? [r(car.x), r(car.z), r(car.yaw)] as [number, number, number] : null };
    for (const p of this.players.values()) {
      p.send({ t: 'snap', time: this.time, ack: p.ack, me: p.state, water: p.water, wash: p.wash, stone: p.stone, p: all.filter((s) => s[0] !== p.id), ...shared });
    }
  }
}
