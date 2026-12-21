// Eén ronde: welke ramen vies zijn, hoeveel werk er nog is en wie wat heeft gedaan.
import type { Award, Dirt, PlayerInfo, Result, ScoreRow, Settings } from '../shared/protocol.ts';
import { PAY } from '../shared/gear.ts';
import { CELL, panes, type Pane } from '../shared/street.ts';
import { applyStroke, isDone, workLeft, type Segment, type Tool } from '../shared/wash.ts';

/** Straten in de volgorde van het rondje; de bus staat in straat 0. Met weinig spelers doen niet alle straten mee, anders loop je vooral. */
const ORDER = [0, 3, 2, 1];
export function chooseStreets(players: number, random = Math.random) {
  const n = players <= 2 ? 2 : players <= 4 ? 3 : 4, first = -Math.floor(random() * n);
  return Array.from({ length: n }, (_, i) => ORDER[(first + i + 4) % 4]!);
}

/** Alles wat we bijhouden voor de prijzen. */
export interface Row extends ScoreRow { falls: number; glass: number; dog: number; birds: number; hits: number; wet: number; dances: number; windows: number }
const m2 = (n: number) => Math.round(n * CELL * CELL * 10) / 10;

/** Prijzen, de leukste eerst. `min` is wat je er minstens voor gedaan moet hebben. */
const AWARDS: { title: string; key: keyof Row; min: number; why: (n: number) => string }[] = [
  { title: 'Grootste kluns', key: 'falls', min: 2, why: (n) => `ging ${n} keer onderuit` },
  { title: 'Ruitentikker', key: 'glass', min: 1, why: (n) => (n === 1 ? 'gooide een ruit in' : `gooide ${n} ruiten in`) },
  { title: 'Vriend van de hond', key: 'dog', min: 1, why: (n) => (n === 1 ? 'kreeg een warme begroeting' : `werd ${n} keer besprongen`) },
  { title: 'Scherpschutter', key: 'hits', min: 2, why: (n) => `gooide ${n} keer raak met de spons` },
  { title: 'Natte dweil', key: 'wet', min: 2, why: (n) => `kreeg ${n} sponzen tegen zich aan` },
  { title: 'Bulldozer', key: 'pushes', min: 2, why: (n) => `duwde ${n} keer iemand om` },
  { title: 'Vogelverschrikker', key: 'birds', min: 1, why: (n) => (n === 1 ? 'joeg een vogel weg' : `joeg ${n} vogels weg`) },
  { title: 'Feestbeest', key: 'dances', min: 5, why: (n) => `stond ${n} keer te dansen of te zwaaien` },
  { title: 'Glansmeester', key: 'windows', min: 1, why: (n) => (n === 1 ? 'maakte een raam streeploos' : `maakte ${n} ramen streeploos`) },
  { title: 'Sopkoning', key: 'soap', min: 100, why: (n) => `sopte ${m2(n).toLocaleString('nl-NL')} m²` },
];

/** Per prijs één winnaar, hoogstens vijf prijzen, en zoveel mogelijk verschillende winnaars. */
export function awards(rows: Row[]): Award[] {
  const list = AWARDS.flatMap(({ title, key, min, why }) => {
    const best = Math.max(0, ...rows.map((r) => Number(r[key]))), top = rows.filter((r) => r[key] === best);
    return best >= min && top.length === 1 ? [{ title, name: top[0]!.name, why: why(best) }] : []; // gelijkspel is geen prijs
  });
  const picked = new Set<Award>(), limit = rows.length === 1 ? 3 : 2;
  for (let turn = 0; turn < limit; turn++) for (const a of list) {
    if (picked.size < 5 && !picked.has(a) && [...picked].filter((b) => b.name === a.name).length <= turn) picked.add(a);
  }
  return list.filter((a) => picked.has(a));
}

/** Meer spelers: meer vieze ramen, en vanaf vier spelers ook ramen met een dubbele laag vuil. */
export function plan(players: number, dirt: Dirt) {
  const factor = { weinig: 0.6, normaal: 1, veel: 1.5 }[dirt];
  const extra = { weinig: -0.4, normaal: 0, veel: 0.4 }[dirt];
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
  /** Wat deze ronde tot nu toe heeft opgeleverd. */
  money = 0;
  /** Ramen waar al voor betaald is; vogelpoep wegpoetsen telt niet nog een keer. */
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

  /** Op naam, zodat je score blijft staan als je verbinding even wegvalt. */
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
      // Naar beneden afronden: 100% alleen als echt alles schoon is.
      percent: Math.floor((1 - this.left / this.work) * 100),
      seconds: Math.round(time - this.startedAt),
      rows: [...this.rows.values()].map(({ name, color, soap, wipe, pushes }) => ({ name, color, soap: m2(soap), wipe: m2(wipe), pushes })).sort((a, b) => b.soap + b.wipe - a.soap - a.wipe),
      awards: awards([...this.rows.values()]),
      money: this.money,
    };
  }
}
