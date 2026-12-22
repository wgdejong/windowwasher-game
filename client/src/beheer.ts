// Beheerpagina: links maken en intrekken, zien wie online is, spelers verwijderen.
interface Friend { id: string; name: string; lastSeen: number | null; online: boolean; key: string | null }
interface Status {
  settings: { minutes: number; dirt: string; mishaps: boolean; bots: number };
  round: { left: number; percent: number } | null;
  address: string;
  uptime: number; memoryMb: number; max: number; friends: Friend[]; log: { time: number; text: string }[];
}
interface NewLink { id: string }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function call<T>(path: string, body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/beheer/${path}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new ApiError(0, 'De server is niet bereikbaar.'); }
  const data = await res.json();
  if (!res.ok) throw new ApiError(res.status, data.error);
  return data as T;
}

function showError(text: string | null) { $('error').hidden = !text; $('error').textContent = text ?? ''; }

/** Voert een handeling uit en toont een eventuele fout. */
async function run(action: () => Promise<void>) {
  try { showError(null); await action(); } catch (e) {
    if (e instanceof ApiError && e.status === 401) showLogin();
    showError((e as Error).message);
  }
}

let shown = '', shownSettings = '', address: string | null = null;
function showLogin() {
  $('login').hidden = false;
  $('panel').hidden = true;
  $('friends').replaceChildren(); // de links horen niet zichtbaar te blijven
  shown = shownSettings = '';
  address = null;
}

/** Na het maken van een link staat die geselecteerd klaar in de lijst. */
function selectLink({ id }: NewLink) {
  const url = document.getElementById(`link-${id}`) as HTMLInputElement | null;
  url?.scrollIntoView({ block: 'nearest' });
  url?.select();
}

function linkRow(f: Friend) {
  const div = document.createElement('div');
  if (!f.key) {
    div.className = 'hint';
    div.textContent = `De link van ${f.name} is nog van een oudere versie. Hij verschijnt hier zodra ${f.name} weer meespeelt.`;
    return div;
  }
  div.className = 'row link';
  const url = document.createElement('input'), copy = document.createElement('button');
  url.id = `link-${f.id}`;
  url.readOnly = true;
  url.value = `${address || location.origin}/#${f.key}`;
  url.setAttribute('aria-label', `Link van ${f.name}`);
  url.onfocus = () => url.select();
  copy.type = 'button';
  copy.textContent = 'Kopiëren';
  copy.onclick = async () => {
    url.select();
    try { await navigator.clipboard.writeText(url.value); copy.textContent = 'Gekopieerd'; }
    catch { copy.textContent = 'Druk op Ctrl+C'; } // zonder https mag de pagina niet zelf kopiëren
    setTimeout(() => { copy.textContent = 'Kopiëren'; }, 2000);
  };
  div.append(url, copy);
  return div;
}

function button(text: string, cls: string, action: () => Promise<void>) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = text;
  b.onclick = () => run(async () => { await action(); await refresh(); });
  return b;
}

const when = (t: number) => new Date(t).toLocaleString('nl-NL', { dateStyle: 'short', timeStyle: 'short' });

function row(f: Friend) {
  const li = document.createElement('li');
  li.className = f.online ? 'online' : '';
  const who = document.createElement('div');
  who.className = 'who';
  const small = document.createElement('small');
  small.textContent = f.online ? 'Online' : f.lastSeen ? `Laatst gezien: ${when(f.lastSeen)}` : 'Nog niet geweest';
  who.append(f.name, small);
  li.append(who);
  if (f.online) li.append(button('Uit spel zetten', 'quiet', () => call(`friends/${f.id}/kick`, {})));
  li.append(
    button('Nieuwe link', 'quiet', async () => {
      if (!confirm(`Nieuwe link maken voor ${f.name}? De oude werkt dan niet meer.`)) return;
      const made = await call<NewLink>(`friends/${f.id}/link`, {});
      await refresh();
      selectLink(made);
    }),
    button('Intrekken', 'danger', async () => {
      if (confirm(`Link van ${f.name} intrekken? ${f.name} kan dan niet meer meedoen.`)) await call(`friends/${f.id}/revoke`, {});
    }),
    linkRow(f),
  );
  return li;
}

async function refresh() {
  const s = await call<Status>('status');
  $('login').hidden = true;
  $('panel').hidden = false;
  const min = Math.floor(s.uptime / 60);
  $('health').textContent = `${s.friends.filter((f) => f.online).length} van ${s.max} spelers online. Server draait ${min >= 60 ? `${Math.floor(min / 60)} uur en ` : ''}${min % 60} min, ${s.memoryMb} MB geheugen.`;

  $('round').textContent = s.round
    ? `Bezig: ${s.round.percent}% schoon, nog ${Math.floor(s.round.left / 60)}:${String(s.round.left % 60).padStart(2, '0')}.`
    : 'Er is geen ronde bezig. Spelers kunnen er ook zelf een starten bij de bus.';
  $('round-start').textContent = s.round ? 'Opnieuw beginnen' : 'Ronde starten';
  $('round-stop').hidden = !s.round;
  if (s.address !== address) { address = s.address; $<HTMLInputElement>('address').value = address; }
  // Niet overschrijven wat je net aan het invullen bent.
  if (JSON.stringify(s.settings) !== shownSettings) {
    shownSettings = JSON.stringify(s.settings);
    $<HTMLInputElement>('minutes').value = String(s.settings.minutes);
    $<HTMLSelectElement>('dirt').value = s.settings.dirt;
    $<HTMLSelectElement>('mishaps').value = s.settings.mishaps ? 'aan' : 'uit';
    $<HTMLSelectElement>('bots').value = String(s.settings.bots);
  }

  // Alleen opnieuw opbouwen als er iets is veranderd, zodat knoppen niet onder je muis verdwijnen.
  const next = JSON.stringify([s.friends, s.log, s.address]);
  if (next === shown) return;
  shown = next;
  $('empty').hidden = s.friends.length > 0;
  $('friends').replaceChildren(...s.friends.map(row));
  $('log').replaceChildren(...s.log.map((l) => {
    const li = document.createElement('li'), t = document.createElement('time');
    t.textContent = when(l.time);
    li.append(t, l.text);
    return li;
  }));
}

$('login').addEventListener('submit', (e) => {
  e.preventDefault();
  const pw = $<HTMLInputElement>('password');
  void run(async () => {
    const password = pw.value;
    pw.value = '';
    await call('login', { password });
    await refresh();
  });
});
$('add').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $<HTMLInputElement>('name');
  void run(async () => {
    const made = await call<NewLink>('friends', { name: name.value });
    name.value = '';
    await refresh();
    selectLink(made);
  });
});
$('round-start').addEventListener('click', () => run(async () => {
  if (!$('round-stop').hidden && !confirm('De huidige ronde afbreken en opnieuw beginnen?')) return;
  await call('round', { action: 'start' });
  await refresh();
}));
$('round-stop').addEventListener('click', () => run(async () => { await call('round', { action: 'stop' }); await refresh(); }));
$('settings').addEventListener('submit', (e) => {
  e.preventDefault();
  void run(async () => {
    await call('settings', { minutes: $<HTMLInputElement>('minutes').valueAsNumber, dirt: $<HTMLSelectElement>('dirt').value, mishaps: $<HTMLSelectElement>('mishaps').value === 'aan', bots: Number($<HTMLSelectElement>('bots').value) });
    await refresh();
  });
});
$('address-form').addEventListener('submit', (e) => {
  e.preventDefault();
  void run(async () => {
    address = (await call<{ address: string }>('address', { address: $<HTMLInputElement>('address').value })).address;
    $<HTMLInputElement>('address').value = address;
    await refresh();
  });
});
$('logout').addEventListener('click', () => run(async () => { await call('logout', {}); showLogin(); }));

refresh().catch((e) => { showLogin(); if (e.status !== 401) showError(e.message); });
setInterval(() => {
  if ($('panel').hidden || document.hidden) return;
  refresh().then(() => { if ($('error').textContent === 'De server is niet bereikbaar.') showError(null); }, (e) => {
    if (e.status === 401) showLogin();
    showError(e.message);
  });
}, 3000);
