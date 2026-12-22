// Residents: they wave and grumble, sometimes tip, and swing the window open while you are in front of it on the ladder.
import { PAY } from '../shared/gear.ts';
import type { ResidentAct } from '../shared/protocol.ts';
import { panes } from '../shared/street.ts';
import { workLeft } from '../shared/wash.ts';
import type { Player, Room } from './room.ts';

/** The window swings open this many seconds after the warning. */
export const AIR_WAIT = 3;
const TIP_CHANCE = 0.3;

export class Residents {
  air: { w: number; at: number } | null = null;
  random: () => number = Math.random;
  private airAt = 0;
  private chatAt = 0;
  private room: Room;
  constructor(room: Room) { this.room = room; }

  reset() {
    this.air = null;
    this.airAt = this.room.time + 30 + this.random() * 20;
    this.chatAt = this.room.time + 8 + this.random() * 6;
  }
  private say(w: number, e: ResidentAct) { this.room.broadcast({ t: 'resident', w, e, n: Math.floor(this.random() * 100) }); }
  /** High enough on the ladder to get the window in your face. */
  private high(p: Player) { return p.state.ladder >= 0 && p.state.y > 1.4; }

  tick() {
    const { room } = this, { time, round } = room;
    if (!round.playing) { this.air = null; return; }
    if (this.air) {
      if (time < this.air.at) return;
      const { w } = this.air;
      this.air = null;
      this.airAt = time + 35 + this.random() * 30;
      this.say(w, 'bonk');
      for (const p of room.players.values()) {
        if (p.state.ladder !== w || !this.high(p)) continue;
        room.knock(p, 0, 0);
        room.broadcast({ t: 'push', by: 0, hit: [p.id] });
      }
      return;
    }
    if (room.settings.mishaps && time >= this.airAt) {
      const up = [...room.players.values()].filter((p) => this.high(p) && !room.police.broken.has(p.state.ladder));
      if (up.length) {
        this.air = { w: up[Math.floor(this.random() * up.length)]!.state.ladder, at: time + AIR_WAIT };
        this.say(this.air.w, 'air');
        return;
      }
    }
    if (time < this.chatAt) return;
    this.chatAt = time + 12 + this.random() * 12;
    const everyone = [...room.players.values()], people = everyone.filter((p) => !p.bot && !p.state.held), p = people[Math.floor(this.random() * people.length)];
    if (!p) return;
    const near = panes.filter((w) => Math.hypot(w.x - p.state.x, w.z - p.state.z) < 11 && !room.police.broken.has(w.index) && !everyone.some((o) => o.wash === w.index));
    const w = near[Math.floor(this.random() * near.length)];
    if (!w) return;
    const cells = round.cells[w.index], dirty = !!cells && workLeft(cells) > 0;
    this.say(w.index, dirty && time - round.startedAt > 60 ? 'grump' : 'wave');
  }

  /** A window is clean: sometimes that earns something extra. */
  cleaned(w: number, by: Player) {
    if (by.bot || this.random() >= TIP_CHANCE) return;
    this.room.earn(PAY.tip);
    this.say(w, 'tip');
  }
  /** Someone else in the house comes to see who did that. */
  angry(w: number) {
    const o = panes.find((p) => p.house === panes[w]!.house && p.index !== w && !this.room.police.broken.has(p.index));
    if (o) this.say(o.index, 'angry');
  }
}
