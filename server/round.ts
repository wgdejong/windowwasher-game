// One round: which windows are dirty, how much work is left and who did what.
import type { Award, Dirt, PlayerInfo, Result, ScoreRow, Settings } from '../shared/protocol.ts';
import { PAY } from '../shared/gear.ts';
import { CELL, panes, type Pane } from '../shared/street.ts';
import { applyStroke, isDone, workLeft, type Segment, type Tool } from '../shared/wash.ts';

/** Streets in the order of the loop; the van is in street 0. With few players not all streets take part, otherwise you mostly walk. */
const ORDER = [0, 3, 2, 1];
export function chooseStreets(players: number, random = Math.random) {
  const n = players <= 2 ? 2 : players <= 4 ? 3 : 4, first = -Math.floor(random() * n);
  return Array.from({ length: n }, (_, i) => ORDER[(first + i + 4) % 4]!);
}

/** Everything we keep track of for the awards. */
export interface Row extends ScoreRow { falls: number; glass: number; dog: number; birds: number; hits: number; wet: number; dances: number; windows: number }
const m2 = (n: number) => Math.round(n * CELL * CELL * 10) / 10;

/** Awards, the most fun ones first. `min` is what you must have done at the very least. */
const AWARDS: { title: string; key: keyof Row; min: number; why: (n: number) => string }[] = [
  { title: 'Biggest klutz', key: 'falls', min: 2, why: (n) => `fell over ${n} times` },
  { title: 'Window breaker', key: 'glass', min: 1, why: (n) => (n === 1 ? 'broke a window' : `broke ${n} windows`) },
  { title: 'Friend of the dog', key: 'dog', min: 1, why: (n) => (n === 1 ? 'got a warm welcome' : `was jumped on ${n} times`) },
  { title: 'Sharpshooter', key: 'hits', min: 2, why: (n) => `landed ${n} sponge hits` },
  { title: 'Wet mop', key: 'wet', min: 2, why: (n) => `was hit by ${n} sponges` },
  { title: 'Bulldozer', key: 'pushes', min: 2, why: (n) => `knocked someone over ${n} times` },
  { title: 'Scarecrow', key: 'birds', min: 1, why: (n) => (n === 1 ? 'chased a bird away' : `chased ${n} birds away`) },
  { title: 'Party animal', key: 'dances', min: 5, why: (n) => `danced or waved ${n} times` },
  { title: 'Shine master', key: 'windows', min: 1, why: (n) => (n === 1 ? 'made one window streak-free' : `made ${n} windows streak-free`) },
  { title: 'Suds king', key: 'soap', min: 100, why: (n) => `soaped ${m2(n).toLocaleString('en-GB')} m²` },
];

/** One winner per award, five awards at most, and as many different winners as possible. */
export function awards(rows: Row[]): Award[] {
  const list = AWARDS.flatMap(({ title, key, min, why }) => {
    const best = Math.max(0, ...rows.map((r) => Number(r[key]))), top = rows.filter((r) => r[key] === best);
    return best >= min && top.length === 1 ? [{ title, name: top[0]!.name, why: why(best) }] : []; // a tie is not an award
  });
  const picked = new Set<Award>(), limit = rows.length === 1 ? 3 : 2;
  for (let turn = 0; turn < limit; turn++) for (const a of list) {
    if (picked.size < 5 && !picked.has(a) && [...picked].filter((b) => b.name === a.name).length <= turn) picked.add(a);
  }
  return list.filter((a) => picked.has(a));
}

/** More players: more dirty windows, and from four players also windows with a double layer of dirt. */
export function plan(players: number, dirt: Dirt) {
  const factor = { low: 0.6, normal: 1, high: 1.5 }[dirt];
  const extra = { low: -0.4, normal: 0, high: 0.4 }[dirt];
  const ground = Math.round((5 + 4 * players) * factor);
  const upper = Math.round(6 * players * factor);
  const double = Math.round((ground + upper) * Math.max(0, Math.min(1, (players - 3) / 3 + extra)));
  return { ground, upper, double };
}

export class Round {
  playing = false;
  startedAt = 0;
  endsAt = 0;
  work = 0;
  left = 0;
  cells: (Uint8Array | null)[] = panes.map(() => null);
  result: Result | null = null;
  /** What this round has earned so far. */
  money = 0;
  /** Windows already paid for; wiping off bird droppings does not count again. */
  private paid = new Set<number>();
  private doubles = new Set<number>();
  private rows = new Map<string, Row>();

  begin(time: number, players: number, s: Settings, random = Math.random) {
    const shuffle = (list: Pane[]) => {
      const a = [...list];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [a[i], a[j]] = [a[j]!, a[i]!];
      }
      return a;
    };
    const streets = chooseStreets(players, random), here = panes.filter((p) => streets.includes(p.k));
    const { ground, upper, double } = plan(players, s.dirt);
    const dirty = shuffle([...shuffle(here.filter((p) => p.ground)).slice(0, ground), ...shuffle(here.filter((p) => !p.ground)).slice(0, upper)]);
    this.doubles = new Set(dirty.slice(0, double).map((p) => p.index));
    this.paid.clear();
    this.money = 0;
    this.cells = panes.map(() => null);
    dirty.forEach((p, i) => { this.cells[p.index] = new Uint8Array(p.cols * p.rows).fill(i < double ? 4 : 2); });
    this.work = this.left = this.cells.reduce((a, c) => a + (c ? workLeft(c) : 0), 0);
    this.playing = true;
    this.startedAt = time;
    this.endsAt = time + s.minutes * 60;
    this.result = null;
    this.rows.clear();
  }

  /** By name, so your score remains if your connection drops for a moment. */
  row(p: PlayerInfo) {
    let r = this.rows.get(p.name);
    if (!r) this.rows.set(p.name, r = { name: p.name, color: p.color, soap: 0, wipe: 0, pushes: 0, falls: 0, glass: 0, dog: 0, birds: 0, hits: 0, wet: 0, dances: 0, windows: 0 });
    r.color = p.color;
    return r;
  }

  wipe(by: PlayerInfo, w: number, tool: Tool, seg: Segment, max: number, wide = 0) {
    const cells = this.cells[w]!;
    const changed = applyStroke(cells, panes[w]!, tool, seg, max, wide);
    this.left -= changed;
    const row = this.row(by);
    if (tool === 0) row.soap += changed; else row.wipe += changed;
    const done = tool === 1 && changed > 0 && isDone(cells);
    if (!done) return { changed, done, pay: 0 };
    this.left -= workLeft(cells);
    cells.fill(0);
    row.windows++;
    const pay = this.paid.has(w) ? 0 : Math.round((panes[w]!.ground ? PAY.ground : PAY.upper) * (this.doubles.has(w) ? PAY.double : 1));
    this.paid.add(w);
    return { changed, done, pay };
  }

  end(time: number) {
    this.playing = false;
    this.result = {
      won: this.left === 0,
      // Round down: 100% only when everything really is clean.
      percent: Math.floor((1 - this.left / this.work) * 100),
      seconds: Math.round(time - this.startedAt),
      rows: [...this.rows.values()].map(({ name, color, soap, wipe, pushes }) => ({ name, color, soap: m2(soap), wipe: m2(wipe), pushes })).sort((a, b) => b.soap + b.wipe - a.soap - a.wipe),
      awards: awards([...this.rows.values()]),
      money: this.money,
    };
  }
}
