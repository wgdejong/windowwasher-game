// Computer players. They do exactly what a human can do, through the same rules: walking, fetching water,
// moving ladders and washing. Just a little slower.
import { CLIMB_TOP, ladderNear, upperPaneAt, type Ladder } from '../shared/ladder.ts';
import { NO_INPUT, TICK_RATE, type MoveInput } from '../shared/movement.ts';
import { nearBird } from '../shared/mishap.ts';
import { MAX_PLAYERS } from '../shared/protocol.ts';
import { CELL, fountain, inFront, panes, taps, van, walkDistance, type Pane } from '../shared/street.ts';
import { TOOL_RADIUS, workLeft, type Segment, type Tool } from '../shared/wash.ts';
import type { Player, Room } from './room.ts';
import { Walker } from './route.ts';

export const BOT_NAMES = ['Robo Henk', 'Robo Truus', 'Robo Koos'];
/** A human walks at 1 and reaches up to 6 m/s with the sponge. */
const PACE = 0.88, HAND_SPEED = 2.6;
/** One stroke per this many ticks, just often enough to look smooth. */
const STROKE_TICKS = 2;
const GIVE_UP = 45;

type Point = [number, number];

class Bot {
  player: Player;
  private room: Room;
  private walker = new Walker();
  private seq = 0;
  private n = 0;
  /** Window it is working on. */
  pane: Pane | null = null;
  private path: Point[] = [];
  private tool: Tool = 0;
  private hand: Point = [0, 0];
  private thinkUntil = 0;
  private since = 0;
  private progress = 0;
  private avoid = new Map<number, number>();
  private scareAt = 0;

  constructor(room: Room, player: Player) { this.room = room; this.player = player; }

  reset() {
    this.pane = null;
    this.path = [];
    this.avoid.clear();
    this.pause(0.5, 1.5);
  }

  private pause(min: number, max: number) { this.thinkUntil = this.room.time + min + Math.random() * (max - min); }
  private cells(p: Pane) { return this.room.round.cells[p.index]!; }
  private go(x: number, z: number) { return this.walker.to(this.player.state, x, z, false, PACE); }
  private near(x: number, z: number, d: number) { return Math.hypot(this.player.state.x - x, this.player.state.z - z) < d; }

  tick() { this.room.input(this.player, ++this.seq, this.act()); }

  private act(): MoveInput {
    const { room, player: p } = this, s = p.state;
    if (s.stun > 0) { this.path = []; this.pause(0.3, 0.8); return NO_INPUT; }
    if (!room.round.playing) return this.wait();
    this.scareBird();
    if (room.time < this.thinkUntil) return NO_INPUT;

    if (this.pane && (workLeft(this.cells(this.pane)) === 0 || this.taken(this.pane) || room.police.broken.has(this.pane.index))) this.finish(0.3, 1);
    if (!this.pane) {
      this.pane = this.choose();
      this.since = room.time;
      this.progress = 0;
      this.path = [];
      if (!this.pane) return this.idle();
    }
    // If there is no progress, try something else first.
    if (room.time - this.since > GIVE_UP) { this.avoid.set(this.pane.index, room.time + 20); this.finish(0.2, 0.5); return NO_INPUT; }

    const pane = this.pane;
    if (!this.hasWater(pane)) return this.fetchWater();
    if (pane.ground) {
      if (s.ladder >= 0) return this.climbDown();
      if (s.carry) { room.ladder(p, 'drop'); return NO_INPUT; }
      const at = inFront(pane, 0, 0.9);
      if (p.wash !== pane.index && !this.near(at.x, at.z, 0.35)) return this.go(at.x, at.z);
      return this.wash(pane);
    }
    return this.washUpper(pane);
  }

  private finish(min: number, max: number) {
    if (this.player.wash >= 0) this.room.wash(this.player, -1);
    this.pane = null;
    this.path = [];
    this.pause(min, max);
  }

  // ---------- Choosing ----------

  private ladderFree(l: Ladder) {
    return (l.by === 0 || l.by === this.player.id) && ![...this.room.players.values()].some((o) => o !== this.player && l.pane >= 0 && o.state.ladder === l.pane);
  }
  private taken(p: Pane) { return [...this.room.players.values()].some((o) => o !== this.player && o.wash === p.index); }

  /** Nearest dirty window that nobody is doing. An upstairs window needs a free ladder. */
  private choose() {
    const { room, player: { state: s } } = this;
    const claimed = new Set(room.bots.list.filter((b) => b !== this).map((b) => b.pane?.index));
    let best: Pane | null = null, min = Infinity;
    for (const p of panes) {
      const cells = room.round.cells[p.index];
      if (!cells || claimed.has(p.index) || (this.avoid.get(p.index) ?? 0) > room.time || workLeft(cells) === 0 || this.taken(p) || room.police.broken.has(p.index)) continue;
      let cost = walkDistance(p.x, p.z, s.x, s.z);
      if (!p.ground) {
        const l = this.ladderFor(p);
        if (!l) continue;
        // Fetching a ladder takes time, so do what can be done on the ground first.
        cost += l.by === this.player.id ? 0 : l.pane === p.index ? 2 : 14 + walkDistance(l.x, l.z, s.x, s.z);
      } else if (s.carry) cost += 6;
      if (cost < min) { best = p; min = cost; }
    }
    return best;
  }
  private ladderFor(p: Pane) {
    const free = this.room.ladders.filter((l) => this.ladderFree(l));
    const here = this.room.ladders.find((l) => l.pane === p.index);
    if (here) return free.includes(here) ? here : undefined;
    const s = this.player.state, far = (l: Ladder) => (l.by ? -1 : Math.hypot(l.x - s.x, l.z - s.z));
    return free.sort((a, b) => far(a) - far(b))[0];
  }

  // ---------- Water ----------

  private hasWater(pane: Pane) {
    if (this.player.water * this.room.shop.bucket >= 1 && (this.player.wash === pane.index || this.player.water > 0.15)) return true;
    // What is already soaped can still be squeegeed with an empty bucket.
    return this.cells(pane).some((v) => v % 2 === 1);
  }

  private fetchWater(): MoveInput {
    const { room, player: p } = this, s = p.state;
    if (p.wash >= 0) { room.wash(p, -1); this.path = []; }
    if (s.ladder >= 0) return this.climbDown();
    const angle = Math.atan2(s.x - fountain.x, s.z - fountain.z);
    const spots: Point[] = [
      ...taps.map((t): Point => { const at = inFront(t, 0, 0.9); return [at.x, at.z]; }),
      [Math.max(van.x - 2, Math.min(van.x + 2, s.x)), -0.3], [fountain.x + Math.sin(angle) * 2.9, fountain.z + Math.cos(angle) * 2.9],
    ];
    const far = ([x, z]: Point) => walkDistance(x, z, s.x, s.z);
    const [x, z] = spots.reduce((a, b) => (far(b) < far(a) ? b : a));
    if (!this.near(x, z, 0.5)) return this.go(x, z);
    room.use(p);
    this.since = room.time;
    this.pause(0.6, 1.2);
    return NO_INPUT;
  }

  // ---------- Ladder ----------

  private climbDown(): MoveInput {
    const s = this.player.state;
    if (this.player.wash >= 0) this.room.wash(this.player, -1);
    return this.climb(panes[s.ladder]!, -0.9);
  }
  private climb(w: Pane, k: number): MoveInput { return { mx: Math.sin(w.yaw) * k, mz: Math.cos(w.yaw) * k, run: false, jump: false }; }

  private washUpper(pane: Pane): MoveInput {
    const { room, player: p } = this, s = p.state;
    if (s.ladder === pane.index) {
      if (s.y < CLIMB_TOP - 0.05) return this.climb(pane, 0.8);
      return this.wash(pane);
    }
    if (s.ladder >= 0) return this.climbDown();
    const foot = inFront(pane, 0, 1.5);
    if (s.carry) {
      if (!this.near(foot.x, foot.z, 0.4)) return this.go(foot.x, foot.z);
      if (upperPaneAt(s.x, s.y, s.z) === pane) room.ladder(p, 'place');
      this.pause(0.4, 0.8);
      return NO_INPUT;
    }
    const l = this.ladderFor(pane);
    if (!l) { this.finish(0.2, 0.6); return NO_INPUT; }
    const { x, z } = l.pane >= 0 ? inFront(l, 0, 0.3) : l;
    if (!this.near(x, z, l.pane >= 0 ? 0.6 : 1) || ladderNear(room.ladders, s.x, s.y, s.z) !== l) return this.go(x, z);
    room.ladder(p, l.pane === pane.index ? 'climb' : 'take');
    this.pause(0.3, 0.6);
    return NO_INPUT;
  }

  // ---------- Washing ----------

  /** Row by row over the cells that need this tool, from top to bottom. */
  private plan(pane: Pane) {
    const cells = this.cells(pane), soap = cells.some((v) => v > 0 && v % 2 === 0) && this.player.water * this.room.shop.bucket >= 1;
    this.tool = soap ? 0 : 1;
    const step = Math.round(TOOL_RADIUS[this.tool] * 1.5 / CELL), need = (v: number) => v > 0 && v % 2 === this.tool;
    this.path = [];
    let right = true;
    for (let top = pane.rows; top > 0; top -= step) {
      let from = pane.cols, to = -1;
      for (let row = Math.max(0, top - step); row < top; row++) {
        for (let col = 0; col < pane.cols; col++) if (need(cells[row * pane.cols + col]!)) { from = Math.min(from, col); to = Math.max(to, col); }
      }
      if (to < 0) continue;
      const y = Math.max(0, (top - step / 2) * CELL), a: Point = [from * CELL, y], b: Point = [Math.min(pane.w, (to + 1) * CELL), y];
      this.path.push(...(right ? [a, b] : [b, a]));
      right = !right;
    }
  }

  private wash(pane: Pane): MoveInput {
    const { room, player: p } = this;
    if (p.wash !== pane.index) {
      room.wash(p, pane.index);
      if (p.wash !== pane.index) { this.finish(0.3, 0.8); return NO_INPUT; }
      this.path = [];
      this.pause(0.3, 0.6);
      return NO_INPUT;
    }
    if (!this.path.length) {
      const left = workLeft(this.cells(pane));
      if (left !== this.progress) this.since = room.time;
      this.progress = left;
      this.plan(pane);
      const start = this.path.shift();
      if (start) this.hand = start;
      this.pause(0.15, 0.35);
      return NO_INPUT;
    }
    if (++this.n % STROKE_TICKS) return NO_INPUT;
    let left = HAND_SPEED * STROKE_TICKS / TICK_RATE;
    const from = this.hand, to = this.path[0]!, d = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const k = d > left ? left / d : 1, next: Point = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
    if (k === 1) this.path.shift();
    const seg = [...from, ...next].map((v) => Math.round(v * 1e4) / 1e4) as Segment;
    room.wipe(p, this.n, pane.index, this.tool, seg);
    this.hand = [seg[2], seg[3]];
    // Ran out while soaping: check again what can still be done.
    if (this.tool === 0 && p.water * room.shop.bucket < 1) this.path = [];
    return NO_INPUT;
  }

  // ---------- Other ----------

  private scareBird() {
    const { room, player: p } = this, bird = room.mishaps.bird;
    if (!bird || p.state.ladder >= 0 || !nearBird(panes[bird.w]!, p.state.x, p.state.z)) { this.scareAt = 0; return; }
    if (!this.scareAt) { this.scareAt = room.time + 1.5 + Math.random() * 2; return; }
    // Not when someone is standing next to it who would be knocked over.
    if (room.time < this.scareAt || [...room.players.values()].some((o) => o !== p && Math.hypot(o.state.x - p.state.x, o.state.z - p.state.z) < 2.2)) return;
    this.scareAt = 0;
    room.push(p);
  }

  /** Nothing to do: put the ladder down and stay out of the way. */
  private idle(): MoveInput {
    const { room, player: p } = this;
    if (p.state.ladder >= 0) return this.climbDown();
    if (p.state.carry) room.ladder(p, 'drop');
    this.pause(0.5, 1);
    return NO_INPUT;
  }

  /** Between rounds: wait at the van. */
  private wait(): MoveInput {
    const { room, player: p } = this, s = p.state, x = -4.5 - p.slot * 0.7;
    this.pane = null;
    if (s.ladder >= 0) return this.climbDown();
    if (s.carry) { room.ladder(p, 'drop'); return NO_INPUT; }
    if (!this.near(x, 0, 0.5)) return this.go(x, 0);
    if (room.time > this.thinkUntil) {
      room.emote(p, Math.floor(Math.random() * 3));
      this.pause(6, 16);
    }
    return NO_INPUT;
  }
}

export class Bots {
  list: Bot[] = [];
  private room: Room;
  constructor(room: Room) { this.room = room; }

  /** Makes sure there are exactly as many computer players as configured, but friends always come first. */
  private sync() {
    const { room } = this, humans = room.humans;
    const want = humans ? Math.min(room.settings.bots, MAX_PLAYERS - humans) : 0;
    while (this.list.length > want) this.dismiss();
    while (this.list.length < want) {
      const name = BOT_NAMES.find((n) => !this.list.some((b) => b.player.name === n))!;
      const bot = new Bot(room, room.join(name, 4 + BOT_NAMES.indexOf(name), () => {}, true));
      this.list.push(bot);
    }
  }
  dismiss() {
    const bot = this.list.pop();
    if (bot) this.room.leave(bot.player);
  }
  reset() { for (const b of this.list) b.reset(); }
  tick() {
    this.sync();
    for (const b of this.list) b.tick();
  }
}
