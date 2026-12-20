// Toegang en startscherm. Het spel zelf wordt pas geladen als de server de sleutel goedkeurt.
import { COLORS } from '../../shared/protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** De sleutel staat achter # in de link en gaat daardoor nooit mee in een webadres naar de server. */
function readKey() {
  const fromLink = location.hash.slice(1);
  if (fromLink) {
    sessionStorage.setItem('key', fromLink);
    history.replaceState(null, '', '/');
  }
  // Per tabblad, zodat je met twee links in twee vensters kunt testen; localStorage onthoudt de laatste geldige.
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
    closed.textContent = 'De server is niet bereikbaar. Ververs de pagina om het opnieuw te proberen.';
    return;
  }
  if (!res.ok) {
    if (res.status === 403) {
      sessionStorage.removeItem('key');
      if (localStorage.getItem('key') === key) localStorage.removeItem('key');
    } else closed.textContent = 'Even geduld: probeer het over een minuut opnieuw.';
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
    input.setAttribute('aria-label', `Kleur ${i + 1}`);
    $('colors').append(input);
  });
  const form = $<HTMLFormElement>('start'), quality = $<HTMLSelectElement>('quality');
  quality.value = localStorage.getItem('quality') ?? 'auto';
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

// Een nieuwe link in een al geopend tabblad verandert alleen het deel achter #.
addEventListener('hashchange', () => { if (location.hash.length > 1) location.reload(); });
void enter();
