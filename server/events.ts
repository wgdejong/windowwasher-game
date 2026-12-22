// Surprises during a round: a storm, a heatwave, a bird invasion or a rush job.
import { PAY } from '../shared/gear.ts';
import { DT } from '../shared/movement.ts';
import type { EventKind } from '../shared/protocol.ts';
import { houses, inFront, panes } from '../shared/street.ts';
import { dryOut, workLeft } from '../shared/wash.ts';
import type { Room } from './room.ts';

const LASTS: Record<EventKind, number> = { storm: 90, heat: 50, birds: 50, rush: 120 };
/** How long a soaped window may be left in the heat. */
const DRY = 7;
const GUST_EVERY = 3.5;
/** Rain fills the bucket: this fraction per second. */
const RAIN = 0.03;

export class Events {
  now: { kind: EventKind; until: number; house: number } | null = null;
  random: () => number = Math.random;
  private nextAt = 0;
  private last: EventKind | null = null;
  private gustAt = 0;
  private wind = 0;
  private dryAt = 0;
  private touched = new Map<number, number>();
  private room: Room;
  constructor(room: Room) { this.room = room; }

  reset() {
    this.now = null;
    this.touched.clear();
    this.dryAt = 0;
    this.nextAt = this.room.time + 40 + this.random() * 25;
  }
  touch(w: number) { this.touched.set(w, this.room.time); }
  msg(e: 'sync' | 'begin' | 'end' | 'won' | 'lost' = 'sync') {
    return { t: 'event' as const, e, kind: this.now?.kind ?? null, until: this.now?.until ?? 0, house: this.now?.house ?? -1 };
  }

  private dirtyIn(house: number) {
    let n = 0;
    for (const p of panes) if (p.house === house) { const c = this.room.round.cells[p.index]; if (c && workLeft(c) > 0) n++; }
    return n;
  }

  /** Which surprises make sense right now. */
  private options(): { kind: EventKind; house: number }[] {
    const { round, time } = this.room, left = round.endsAt - time, list: { kind: EventKind; house: number }[] = [];
    // Not right before the end, or the storm would be over almost at once.
    if (left > 60) list.push({ kind: 'storm', house: -1 });
    if (left > 30) list.push({ kind: 'heat', house: -1 });
    if (left > 40 && round.cells.some((c) => c && workLeft(c) === 0)) list.push({ kind: 'birds', house: -1 });
    if (left > LASTS.rush) {
      const jobs = houses.filter((h) => this.dirtyIn(h.id) >= 2);
      if (jobs.length) list.push({ kind: 'rush', house: jobs[Math.floor(this.random() * jobs.length)]!.id });
    }
    const fresh = list.filter((o) => o.kind !== this.last);
    return fresh.length ? fresh : list;
  }

  start(kind?: EventKind) {
    if (kind) this.last = null;
    const list = this.options().filter((o) => !kind || o.kind === kind), pick = list[Math.floor(this.random() * list.length)];
    if (!pick) { this.nextAt = this.room.time + 15; return false; }
    const { time } = this.room;
    this.now = { ...pick, until: time + LASTS[pick.kind] };
    this.last = pick.kind;
    this.gustAt = time + 2;
    this.wind = this.random() * Math.PI * 2;
    if (pick.kind === 'birds') this.room.mishaps.hurry();
    this.room.broadcast(this.msg('begin'));
    return true;
  }
  stop(e: 'end' | 'won' | 'lost' = 'end') {
    if (!this.now) return;
    const m = this.msg(e);
    this.now = null;
    this.nextAt = this.room.time + 70 + this.random() * 50;
    this.room.broadcast(m);
  }

  /** The round is over; if the last window belonged to the rush job, it still counts. */
  finish() {
    if (this.now?.kind !== 'rush') { this.stop(); return; }
    const won = !this.dirtyIn(this.now.house);
    if (won) this.room.earn(PAY.rush);
    this.stop(won ? 'won' : 'end');
  }

  tick() {
    const { room } = this, { round, time } = room;
    if (!round.playing || !room.settings.mishaps) { this.stop(); return; }
    if (!this.now) { if (time >= this.nextAt) this.start(); return; }
    const { kind, until, house } = this.now;
    if (kind === 'rush' && !this.dirtyIn(house)) { room.earn(PAY.rush); this.stop('won'); return; }
    if (time >= until) { this.stop(kind === 'rush' ? 'lost' : 'end'); return; }
    if (kind === 'storm') this.storm();
    if (kind === 'heat' && time >= this.dryAt) this.dry();
  }

  private storm() {
    const { room } = this;
    for (const p of room.players.values()) p.water = Math.min(1, p.water + RAIN * DT);
    if (room.time < this.gustAt) return;
    this.gustAt = room.time + GUST_EVERY;
    const a = this.wind + (this.random() - 0.5), x = Math.sin(a), z = Math.cos(a);
    for (const { state: s, wash } of room.players.values()) {
      if (s.held || s.ladder >= 0 || s.stun > 0 || wash >= 0) continue;
      // With a ladder you catch much more wind.
      const force = s.carry ? 7 : 3.5;
      s.kx += x * force;
      s.kz += z * force;
    }
    let fell = false;
    for (const l of room.ladders) {
      if (l.pane < 0 || this.random() < 0.6 || [...room.players.values()].some((p) => p.state.ladder === l.pane)) continue;
      Object.assign(l, { ...inFront(panes[l.pane]!, 0, 1.6), pane: -1, yaw: l.yaw + (this.random() - 0.5) });
      fell = true;
    }
    if (fell) room.sendLadders();
  }

  private dry() {
    const { room } = this;
    this.dryAt = room.time + 1;
    room.round.cells.forEach((cells, w) => {
      if (!cells || room.time - (this.touched.get(w) ?? 0) < DRY) return;
      const added = dryOut(cells);
      if (!added) return;
      room.round.left += added;
      room.broadcast({ t: 'dry', w });
    });
  }
}
