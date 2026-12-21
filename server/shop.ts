// De gezamenlijke kas, de spullen van het bedrijf en ieders hoeden. Blijft bewaard tussen de rondes en na een herstart.
import { BUCKET_BIGGER, HATS, NO_GEAR, UPGRADES, type Levels } from '../shared/gear.ts';
import { waterAt } from '../shared/street.ts';
import { BUCKET_CELLS } from '../shared/wash.ts';
import type { Player, Room } from './room.ts';

export interface ShopData { money: number; levels: Levels; hats: [name: string, owned: number[], wearing: number][] }

export class Shop {
  money = 0;
  levels: Levels = { ...NO_GEAR };
  /** Per spelersnaam. */
  private hats = new Map<string, { owned: number[]; wearing: number }>();
  onChange: () => void = () => {};
  private room: Room;
  constructor(room: Room) { this.room = room; }

  get data(): ShopData { return { money: this.money, levels: this.levels, hats: [...this.hats].map(([n, h]) => [n, h.owned, h.wearing]) }; }
  load(d: Partial<ShopData>) {
    this.money = Math.max(0, Math.floor(Number(d.money) || 0));
    for (const u of UPGRADES) this.levels[u.id] = Math.max(0, Math.min(u.prices.length, Math.floor(Number(d.levels?.[u.id]) || 0)));
    for (const [name, owned, wearing] of d.hats ?? []) this.hats.set(name, { owned: owned.filter((h) => HATS[h]), wearing: HATS[wearing] ? wearing : 0 });
  }

  get bucket() { return BUCKET_CELLS * BUCKET_BIGGER[this.levels.emmer]!; }
  hatOf(name: string) { return this.hats.get(name)?.wearing ?? 0; }
  owned(name: string) { return this.hats.get(name)?.owned ?? []; }
  msg() { return { t: 'shop' as const, money: this.money, levels: { ...this.levels } }; }

  earn(amount: number) {
    this.money = Math.max(0, this.money + Math.round(amount));
    this.changed();
  }
  private changed() { this.room.broadcast(this.msg()); this.onChange(); }
  private pay(p: Player, price: number, what: string) {
    if (this.money < price) return false;
    this.money -= price;
    this.room.onEvent(`${p.name} koopt: ${what} (€ ${price})`);
    return true;
  }
  private at(p: Player) { return !p.state.held && waterAt(p.state.x, p.state.z, 1) === 'van'; }

  buy(p: Player, item: string) {
    const u = UPGRADES.find((o) => o.id === item);
    if (!u || !this.at(p)) return;
    const price = u.prices[this.levels[u.id]];
    if (price === undefined || !this.pay(p, price, u.name)) return;
    this.levels[u.id]++;
    for (const o of this.room.players.values()) o.state.shoes = this.levels.schoenen;
    if (u.id === 'ladder') this.room.addLadder();
    this.changed();
  }

  wear(p: Player, hat: number) {
    const h = Number.isInteger(hat) ? HATS[hat] : undefined;
    if (!h || p.bot || !this.at(p)) return;
    const mine = this.hats.get(p.name) ?? { owned: [], wearing: 0 };
    if (hat && !mine.owned.includes(hat)) {
      if (!this.pay(p, h.price, h.name)) return;
      mine.owned.push(hat);
    }
    mine.wearing = hat;
    this.hats.set(p.name, mine);
    p.hat = hat;
    p.send({ t: 'hats', owned: mine.owned });
    this.room.broadcast({ t: 'hat', id: p.id, hat });
    this.changed();
  }
}
