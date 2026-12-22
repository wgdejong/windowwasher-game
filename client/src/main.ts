// Access and start screen. The game itself only loads once the server approves the key.
import { COLORS } from '../../shared/protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** The key comes after # in the link, so it is never sent to the server as part of a web address. */
function readKey() {
  const fromLink = location.hash.slice(1);
  if (fromLink) {
    sessionStorage.setItem('key', fromLink);
    history.replaceState(null, '', '/');
  }
  // Per tab, so you can test with two links in two windows; localStorage remembers the last valid one.
  return sessionStorage.getItem('key') ?? localStorage.getItem('key');
}

async function enter() {
  const key = readKey();
  if (!key) return;
  const closed = $('closed');
  let res: Response;
  try {
    res = await fetch('/api/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) });
  } catch {
    closed.textContent = 'The server cannot be reached. Refresh the page to try again.';
    return;
  }
  if (!res.ok) {
    if (res.status === 403) {
      sessionStorage.removeItem('key');
      if (localStorage.getItem('key') === key) localStorage.removeItem('key');
    } else closed.textContent = 'One moment please: try again in a minute.';
    return;
  }
  const { name } = await res.json() as { name: string };
  sessionStorage.setItem('key', key);
  localStorage.setItem('key', key);
  showStart(key, name);
}

function showStart(key: string, name: string) {
  document.title = 'Windowwasher';
  $('closed').hidden = true;
  $('start-name').textContent = name;
  const saved = Number(localStorage.getItem('color') ?? 0);
  COLORS.forEach((c, i) => {
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'color';
    input.value = String(i);
    input.checked = i === saved;
    input.style.setProperty('--c', c);
    input.setAttribute('aria-label', `Colour ${i + 1}`);
    $('colors').append(input);
  });
  const form = $<HTMLFormElement>('start'), quality = $<HTMLSelectElement>('quality');
  const stored = localStorage.getItem('quality') ?? 'auto', old: Record<string, string> = { laag: 'low', normaal: 'normal', hoog: 'high' }; // values used up to version 1.1
  quality.value = old[stored] ?? stored;
  if (!quality.value) quality.value = 'auto';
  form.hidden = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const color = Number(new FormData(form).get('color') ?? 0);
    localStorage.setItem('color', String(color));
    localStorage.setItem('quality', quality.value);
    const { startGame } = await import('./game.ts');
    form.hidden = true;
    $('game').hidden = false;
    startGame(key, color);
  });
}

// A new link in a tab that is already open only changes the part after #.
addEventListener('hashchange', () => { if (location.hash.length > 1) location.reload(); });
void enter();
