// Admin page: create and revoke links, see who is online, remove players.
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
    res = await fetch(`/api/admin/${path}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new ApiError(0, 'The server cannot be reached.'); }
  const data = await res.json();
  if (!res.ok) throw new ApiError(res.status, data.error);
  return data as T;
}

function showError(text: string | null) { $('error').hidden = !text; $('error').textContent = text ?? ''; }

/** Runs an action and shows the error if there is one. */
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
  $('friends').replaceChildren(); // the links should not stay visible
  shown = shownSettings = '';
  address = null;
}

/** After creating a link it is selected in the list, ready to copy. */
function selectLink({ id }: NewLink) {
  const url = document.getElementById(`link-${id}`) as HTMLInputElement | null;
  url?.scrollIntoView({ block: 'nearest' });
  url?.select();
}

function linkRow(f: Friend) {
  const div = document.createElement('div');
  if (!f.key) {
    div.className = 'hint';
    div.textContent = `The link for ${f.name} is from an older version. It will appear here as soon as ${f.name} plays again.`;
    return div;
  }
  div.className = 'row link';
  const url = document.createElement('input'), copy = document.createElement('button');
  url.id = `link-${f.id}`;
  url.readOnly = true;
  url.value = `${address || location.origin}/#${f.key}`;
  url.setAttribute('aria-label', `Link for ${f.name}`);
  url.onfocus = () => url.select();
  copy.type = 'button';
  copy.textContent = 'Copy';
  copy.onclick = async () => {
    url.select();
    try { await navigator.clipboard.writeText(url.value); copy.textContent = 'Copied'; }
    catch { copy.textContent = 'Press Ctrl+C'; } // without https the page is not allowed to copy by itself
    setTimeout(() => { copy.textContent = 'Copy'; }, 2000);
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

const when = (t: number) => new Date(t).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });

function row(f: Friend) {
  const li = document.createElement('li');
  li.className = f.online ? 'online' : '';
  const who = document.createElement('div');
  who.className = 'who';
  const small = document.createElement('small');
  small.textContent = f.online ? 'Online' : f.lastSeen ? `Last seen: ${when(f.lastSeen)}` : 'Has not visited yet';
  who.append(f.name, small);
  li.append(who);
  if (f.online) li.append(button('Remove from game', 'quiet', () => call(`friends/${f.id}/kick`, {})));
  li.append(
    button('New link', 'quiet', async () => {
      if (!confirm(`Create a new link for ${f.name}? The old one will stop working.`)) return;
      const made = await call<NewLink>(`friends/${f.id}/link`, {});
      await refresh();
      selectLink(made);
    }),
    button('Revoke', 'danger', async () => {
      if (confirm(`Revoke the link for ${f.name}? ${f.name} will no longer be able to join.`)) await call(`friends/${f.id}/revoke`, {});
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
  $('health').textContent = `${s.friends.filter((f) => f.online).length} of ${s.max} players online. Server running for ${min >= 60 ? `${Math.floor(min / 60)} h ` : ''}${min % 60} min, using ${s.memoryMb} MB of memory.`;

  $('round').textContent = s.round
    ? `In progress: ${s.round.percent}% clean, ${Math.floor(s.round.left / 60)}:${String(s.round.left % 60).padStart(2, '0')} left.`
    : 'No round in progress. Players can also start one themselves at the van.';
  $('round-start').textContent = s.round ? 'Restart round' : 'Start round';
  $('round-stop').hidden = !s.round;
  if (s.address !== address) { address = s.address; $<HTMLInputElement>('address').value = address; }
  // Do not overwrite what you are typing.
  if (JSON.stringify(s.settings) !== shownSettings) {
    shownSettings = JSON.stringify(s.settings);
    $<HTMLInputElement>('minutes').value = String(s.settings.minutes);
    $<HTMLSelectElement>('dirt').value = s.settings.dirt;
    $<HTMLSelectElement>('mishaps').value = s.settings.mishaps ? 'on' : 'off';
    $<HTMLSelectElement>('bots').value = String(s.settings.bots);
  }

  // Only rebuild when something changed, so buttons do not vanish from under your mouse.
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
  if (!$('round-stop').hidden && !confirm('Stop the current round and start over?')) return;
  await call('round', { action: 'start' });
  await refresh();
}));
$('round-stop').addEventListener('click', () => run(async () => { await call('round', { action: 'stop' }); await refresh(); }));
$('settings').addEventListener('submit', (e) => {
  e.preventDefault();
  void run(async () => {
    await call('settings', { minutes: $<HTMLInputElement>('minutes').valueAsNumber, dirt: $<HTMLSelectElement>('dirt').value, mishaps: $<HTMLSelectElement>('mishaps').value === 'on', bots: Number($<HTMLSelectElement>('bots').value) });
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
  refresh().then(() => { if ($('error').textContent === 'The server cannot be reached.') showError(null); }, (e) => {
    if (e.status === 401) showLogin();
    showError(e.message);
  });
}, 3000);
