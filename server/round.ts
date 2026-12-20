// Eén ronde: welke ramen vies zijn, hoeveel werk er nog is en wie wat heeft gedaan.
import type { Dirt, PlayerInfo, Result, ScoreRow, Settings } from '../shared/protocol.ts';
import { CELL, panes, type Pane } from '../shared/street.ts';
import { applyStroke, isDone, workLeft, type Segment, type Tool } from '../shared/wash.ts';

const GROUND = panes.filter((p) => p.ground), UPPER = panes.filter((p) => !p.ground);

/** Meer spelers: meer vieze ramen, en vanaf vier spelers ook ramen met een dubbele laag vuil. */
export function plan(players: number, dirt: Dirt) {
  const factor = { weinig: 0.6, normaal: 1, veel: 1.5 }[dirt];
  const extra = { weinig: -0.4, normaal: 0, veel: 0.4 }[dirt];
  const ground = Math.min(GROUND.length, Math.round((5 + 4 * players) * factor));
  const upper = Math.min(UPPER.length, Math.round(6 * players * factor));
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
  private rows = new Map<string, ScoreRow>();

  begin(time: number, players: number, s: Settings, random = Math.random) {
    const shuffle = (list: Pane[]) => {
      const a = [...list];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [a[i], a[j]] = [a[j]!, a[i]!];
      }
      return a;
    };
    const { ground, upper, double } = plan(players, s.dirt);
    const dirty = shuffle([...shuffle(GROUND).slice(0, ground), ...shuffle(UPPER).slice(0, upper)]);
    this.cells = panes.map(() => null);
    dirty.forEach((p, i) => { this.cells[p.index] = new Uint8Array(p.cols * p.rows).fill(i < double ? 4 : 2); });
    this.work = this.left = this.cells.reduce((a, c) => a + (c ? workLeft(c) : 0), 0);
    this.playing = true;
    this.startedAt = time;
    this.endsAt = time + s.minutes * 60;
    this.result = null;
    this.rows.clear();
  }

  /** Op naam, zodat je score blijft staan als je verbinding even wegvalt. */
  row(p: PlayerInfo) {
    let r = this.rows.get(p.name);
    if (!r) this.rows.set(p.name, r = { name: p.name, color: p.color, soap: 0, wipe: 0, pushes: 0 });
    r.color = p.color;
    return r;
  }

  wipe(by: PlayerInfo, w: number, tool: Tool, seg: Segment, max: number) {
    const cells = this.cells[w]!;
    const changed = applyStroke(cells, panes[w]!, tool, seg, max);
    this.left -= changed;
    const row = this.row(by);
    if (tool === 0) row.soap += changed; else row.wipe += changed;
    const done = tool === 1 && changed > 0 && isDone(cells);
    if (done) { this.left -= workLeft(cells); cells.fill(0); }
    return { changed, done };
  }

  end(time: number) {
    this.playing = false;
    const m2 = (n: number) => Math.round(n * CELL * CELL * 10) / 10;
    this.result = {
      won: this.left === 0,
      // Naar beneden afronden: 100% alleen als echt alles schoon is.
      percent: Math.floor((1 - this.left / this.work) * 100),
      seconds: Math.round(time - this.startedAt),
      rows: [...this.rows.values()].map((r) => ({ ...r, soap: m2(r.soap), wipe: m2(r.wipe) })).sort((a, b) => b.soap + b.wipe - a.soap - a.wipe),
    };
  }
}
