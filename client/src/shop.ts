// Het winkelscherm bij de bus. De server beslist of je iets kunt kopen; hier staat alleen wat het kost.
import { HATS, UPGRADES, type Levels } from '../../shared/gear.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
export const euro = (n: number) => `€ ${n.toLocaleString('nl-NL')}`;

export class ShopView {
  private money = 0;
  private levels: Levels;
  private owned: number[] = [];
  private wearing = 0;
  private buy: (item: string) => void;
  private wear: (hat: number) => void;

  constructor(levels: Levels, buy: (item: string) => void, wear: (hat: number) => void) {
    this.levels = levels;
    this.buy = buy;
    this.wear = wear;
    $('shop-close').addEventListener('click', () => this.close());
  }

  get open() { return !$('shop').hidden; }
  show() { $('shop').hidden = false; this.draw(); $('shop-close').focus(); }
  close() { $('shop').hidden = true; if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); }

  /** Nieuwe stand van de kas; geeft terug hoeveel er bij of af ging. */
  set(money: number, levels: Levels) {
    const change = money - this.money;
    this.money = money;
    this.levels = levels;
    $('cash').textContent = `Kas ${euro(money)}`;
    if (this.open) this.draw();
    return change;
  }
  setHats(owned: number[]) { this.owned = owned; if (this.open) this.draw(); }
  setWearing(hat: number) { this.wearing = hat; if (this.open) this.draw(); }

  private row(name: string, text: string, label: string, enabled: boolean, click: () => void) {
    const li = document.createElement('li'), info = document.createElement('div'), b = document.createElement('b'), small = document.createElement('span'), button = document.createElement('button');
    b.textContent = name;
    small.textContent = text;
    info.append(b, small);
    button.type = 'button';
    button.textContent = label;
    button.disabled = !enabled;
    button.setAttribute('aria-label', `${name}: ${label}`);
    button.addEventListener('click', click);
    li.append(info, button);
    return li;
  }

  private draw() {
    // Na een aankoop worden de rijen opnieuw gemaakt; houd de knop vast waar je op stond.
    const buttons = [...$('shop').querySelectorAll('button')], at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    $('shop-money').textContent = euro(this.money);
    $('shop-gear').replaceChildren(...UPGRADES.map((u) => {
      const level = this.levels[u.id], price = u.prices[level];
      if (price === undefined) return this.row(u.name, u.text[level - 1]!, 'Beste versie', false, () => {});
      return this.row(u.name, u.text[level]!, euro(price), this.money >= price, () => this.buy(u.id));
    }));
    $('shop-hats').replaceChildren(...HATS.map((h, i) => {
      const mine = i === 0 || this.owned.includes(i);
      if (i === this.wearing) return this.row(h.name, '', 'Op je hoofd', false, () => {});
      return this.row(h.name, '', mine ? 'Opzetten' : euro(h.price), mine || this.money >= h.price, () => this.wear(i));
    }));
    if (at >= 0) $('shop').querySelectorAll('button')[at]?.focus();
  }
}
