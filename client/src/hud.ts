// Alles wat als gewone HTML over het 3D-beeld ligt: spelerslijst, chat en meldingen.
// Teksten van spelers gaan altijd via textContent, nooit als HTML.
import { COLORS, type PlayerInfo, type Result } from '../../shared/protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = $<HTMLInputElement>('chat-input');
const log = $('chat-log');

export function showPlayers(players: Iterable<PlayerInfo>, me: number) {
  $('players').replaceChildren(...[...players].map((p) => {
    const li = document.createElement('li');
    const dot = document.createElement('i');
    dot.style.setProperty('--c', COLORS[p.color]!);
    li.append(dot, p.id === me ? `${p.name} (jij)` : p.name);
    return li;
  }));
}

export function addChat(text: string, from?: string) {
  const p = document.createElement('p');
  if (from) {
    const b = document.createElement('b');
    b.textContent = `${from}: `;
    p.append(b);
  } else p.className = 'system';
  p.append(text);
  log.append(p);
  while (log.children.length > 8) log.firstChild!.remove();
}

export const chatOpen = () => !input.hidden;

export function setupChat(send: (m: string) => void) {
  addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.hidden && !(e.target instanceof HTMLButtonElement)) {
      input.hidden = false;
      input.focus();
      e.preventDefault();
    }
  });
  const close = () => { input.value = ''; input.hidden = true; };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      const m = input.value.trim();
      if (m) send(m);
      close();
    } else if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', close);
}

export function notice(text: string | null, retry = false) {
  $('notice').hidden = text === null;
  $('notice-text').textContent = text ?? '';
  $('notice-button').hidden = !retry;
}
$('notice-button').addEventListener('click', () => location.reload());

const clockText = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Alleen aanpassen bij een verschil: deze functies draaien elk beeldje. */
function setText(el: HTMLElement, text: string) { if (el.textContent !== text) el.textContent = text; }
function setWidth(el: Element, percent: number) { (el as HTMLElement).style.width = `${percent}%`; }

/** `left` is het aantal seconden dat nog over is, of null als er geen ronde bezig is. */
export function showRound(left: number | null, percent: number) {
  const bar = $('round-bar'), time = $('round-time');
  bar.hidden = $('round-percent').hidden = left === null;
  setText(time, left === null ? 'Druk bij de witte bus op E om een ronde te starten' : clockText(left));
  time.className = left === null ? '' : left <= 30 ? 'clock hurry' : 'clock';
  setText($('round-percent'), `${percent}%`);
  bar.setAttribute('aria-valuenow', String(percent));
  setWidth(bar.firstElementChild!, percent);
}

export function showPrompt(text: string | null) { $('prompt').hidden = !text; setText($('prompt'), text ?? ''); }

export function showWater(level: number) {
  setWidth($('bucket-bar').firstElementChild!, Math.round(level * 100));
  $('bucket').className = level < 0.01 ? 'empty' : '';
}

/** Bordje dat ergens naar wijst. Plek in beeldpunten; aan de rand van het beeld komt er een pijl bij. */
export function showMarker(id: 'water-marker' | 'bird-marker' | 'dog-marker' | 'police-marker' | 'dirt-marker' | 'rush-marker', label: string, m: { x: number; y: number; meters: number } | null) {
  const el = $(id);
  el.hidden = !m;
  if (!m) return;
  // Langs de randen, maar niet over het kaartje linksboven of de uitleg rechtsonder.
  const edge = 24 + label.length * 5 + 40, x = Math.max(edge, Math.min(innerWidth - edge, m.x)), y = Math.max(m.x < 330 ? 270 : 130, Math.min(innerHeight - (m.x > innerWidth - 300 ? 230 : 150), m.y));
  setText(el, `${m.x < edge ? '◀ ' : ''}${label} ${m.meters} m${m.x > innerWidth - edge ? ' ▶' : ''}`);
  el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
}

/** Aftellen in de cel; null als je vrij bent. */
export function showJail(left: number | null) {
  $('jail').hidden = left === null;
  if (left !== null) setText($('jail-left'), String(left));
}
/** Even zwart, zodat je niet door de wereld springt. */
export function blink() {
  $('fade').getAnimations().forEach((a) => a.cancel());
  $('fade').animate([{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: 900, easing: 'ease-out' });
}

/** Balkje met de verrassing die nu bezig is; null als er niets is. */
export function showEvent(text: string | null, left = 0) {
  $('event').hidden = !text;
  if (text) setText($('event'), `${text} ${clockText(left)}`);
}
/** Schuim in je ogen: het beeld trekt langzaam weer open. */
export function foam() {
  const el = $('foam');
  el.getAnimations().forEach((a) => a.cancel());
  el.style.backgroundPosition = Array.from({ length: 6 }, () => `${Math.round(Math.random() * 60)}px ${Math.round(Math.random() * 60)}px`).join(', ');
  el.animate([{ opacity: 0.97, transform: 'translateY(0)' }, { opacity: 0.92, transform: 'translateY(2%)', offset: 0.45 }, { opacity: 0, transform: 'translateY(14%)' }], { duration: 3200, easing: 'ease-in' });
}
/** Een bedrag dat bij de kas omhoog zweeft. */
export function showEarned(amount: number) {
  const el = document.createElement('span');
  el.className = amount < 0 ? 'earned loss' : 'earned';
  el.textContent = `${amount < 0 ? '−' : '+'} € ${Math.abs(amount)}`;
  $('cash-row').append(el);
  el.animate([{ opacity: 1, transform: 'translateY(0)' }, { opacity: 1, transform: 'translateY(4px)', offset: 0.7 }, { opacity: 0, transform: 'translateY(16px)' }], { duration: 2200 }).onfinish = () => el.remove();
}

let toastTimer = 0;
export function toast(text: string, ms = 3000) {
  setText($('toast'), text);
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { $('toast').hidden = true; }, ms);
}

export function showResult(r: Result | null) {
  $('result').hidden = !r;
  if (!r) return;
  $('result-title').textContent = r.won ? 'Alles schoon!' : `${r.percent}% schoon`;
  $('result-text').textContent = r.won ? `De hele wijk blinkt, in ${clockText(r.seconds)}.` : 'De ronde is voorbij. Er zit nog vuil op de ramen.';
  $('result-money').textContent = `Deze ronde verdiend: € ${r.money.toLocaleString('nl-NL')}`;
  $('result-awards').replaceChildren(...r.awards.map((a) => {
    const li = document.createElement('li'), b = document.createElement('b');
    b.textContent = a.title;
    li.append(b, `${a.name} ${a.why}`);
    return li;
  }));
  const m2 = (n: number) => `${n.toLocaleString('nl-NL')} m²`;
  $('result-rows').replaceChildren(...r.rows.map((p) => {
    const tr = document.createElement('tr');
    tr.append(...[p.name, m2(p.soap), m2(p.wipe), `${p.pushes}x`].map((t) => {
      const td = document.createElement('td');
      td.textContent = t;
      return td;
    }));
    return tr;
  }));
}
export const resultOpen = () => !$('result').hidden;
$('result-close').addEventListener('click', () => showResult(null));

export class Label {
  private el = document.createElement('div');
  private bubble = document.createElement('div');
  private timer = 0;

  constructor(name: string) {
    this.el.className = 'label';
    this.bubble.className = 'bubble';
    this.bubble.hidden = true;
    const n = document.createElement('div');
    n.className = 'name';
    n.textContent = name;
    n.hidden = !name;
    this.el.append(this.bubble, n);
    $('labels').append(this.el);
  }
  say(text: string) {
    this.bubble.textContent = text;
    this.bubble.hidden = false;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { this.bubble.hidden = true; }, 3000 + text.length * 50);
  }
  place(x: number, y: number, visible: boolean) {
    this.el.style.visibility = visible ? 'visible' : 'hidden';
    if (visible) this.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateY(-100%)`;
  }
  remove() { clearTimeout(this.timer); this.el.remove(); }
}
