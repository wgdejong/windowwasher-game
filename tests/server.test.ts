import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import WebSocket from 'ws';
import { Store } from '../server/store.ts';
import { CLOSE, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';
import { isThisPc, parseAddress, startApp } from '../server/app.ts';

const dir = mkdtempSync(join(tmpdir(), 'windowwasher-'));
const password = randomBytes(12).toString('hex');
let app: Awaited<ReturnType<typeof startApp>>;
let origin = '';

before(async () => {
  const distDir = mkdtempSync(join(dir, 'dist-'));
  for (const f of ['index.html', 'beheer.html']) writeFileSync(join(distDir, f), 'dicht');
  app = await startApp({ port: 0, host: '127.0.0.1', dataDir: join(dir, 'data'), distDir, quiet: true });
  await app.store.setPassword(password);
  origin = `http://127.0.0.1:${app.port}`;
});
after(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); });

const post = (path: string, body: object, headers: Record<string, string> = {}) =>
  fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, ...headers }, body: JSON.stringify(body) });

async function login() {
  const res = await post('/api/beheer/login', { password });
  assert.equal(res.status, 200);
  return { Cookie: res.headers.get('set-cookie')!.split(';')[0]! };
}

class Client {
  msgs: ServerMsg[] = [];
  ws: WebSocket;
  closed: Promise<{ code: number; reason: string }>;
  private wake: (() => void)[] = [];
  constructor(key: string, from = origin) {
    this.ws = new WebSocket(`${origin.replace('http', 'ws')}/ws`, { origin: from });
    this.ws.on('open', () => this.send({ t: 'hello', key, color: 1 }));
    this.ws.on('message', (d) => { this.msgs.push(JSON.parse(String(d))); this.wake.splice(0).forEach((f) => f()); });
    this.ws.on('error', () => {});
    this.closed = new Promise((ok) => this.ws.on('close', (code, r) => ok({ code, reason: String(r) })));
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  async until<T extends ServerMsg>(f: (m: ServerMsg) => m is T): Promise<T>;
  async until(f: (m: ServerMsg) => boolean): Promise<ServerMsg>;
  async until(f: (m: ServerMsg) => boolean) {
    for (;;) {
      const m = this.msgs.find(f);
      if (m) return m;
      await new Promise<void>((ok, fail) => { this.wake.push(ok); setTimeout(() => fail(new Error('geen antwoord')), 3000).unref(); });
    }
  }
  joined() { return this.until((m) => m.t === 'welcome'); }
  async stop() { this.ws.close(); await this.closed; }
}

test('zonder geldige sleutel kom je niet binnen', async () => {
  assert.equal((await post('/api/check', { key: 'verzonnen' })).status, 403);
  const c = new Client('verzonnen');
  assert.equal((await c.closed).code, CLOSE.badKey);
  assert.equal(c.msgs.length, 0);
});

test('verbinden vanaf een andere website wordt geweigerd', async () => {
  const { key } = app.store.add('Vreemd');
  const c = new Client(key, 'http://kwaad.example');
  assert.equal((await c.closed).code, 1006);
  assert.equal((await post('/api/check', { key }, { Origin: 'http://kwaad.example' })).status, 403);
});

test('beheer start en stopt een ronde, en de ronde gebruikt de instellingen', async () => {
  const c = await login();
  assert.equal((await post('/api/beheer/round', { action: 'start' })).status, 401, 'niet zonder inloggen');
  assert.equal((await post('/api/beheer/settings', { minutes: 99, dirt: 'veel' }, c)).status, 400);
  assert.equal((await post('/api/beheer/settings', { minutes: 2, dirt: 'weinig', mishaps: false, bots: 2 }, c)).status, 200);
  assert.equal((await post('/api/beheer/settings', { minutes: 2, dirt: 'weinig', bots: 4 }, c)).status, 400);
  assert.equal(app.store.settings.bots, 2);
  await post('/api/beheer/settings', { minutes: 2, dirt: 'weinig', bots: 0 }, c);
  assert.equal(app.store.settings.mishaps, false);

  const a = new Client(app.store.add('Rondestarter').key);
  await a.joined();
  assert.equal((await post('/api/beheer/round', { action: 'start' }, c)).status, 200);
  const begin = await a.until((m) => m.t === 'round' && m.event === 'begin') as Extract<ServerMsg, { t: 'round' }>;
  const snap = await a.until((m) => m.t === 'snap') as Extract<ServerMsg, { t: 'snap' }>;
  assert.ok(begin.playing && begin.endsAt - snap.time > 100 && begin.endsAt - snap.time < 130);
  await a.until((m) => m.t === 'ladders' && m.l.length === 1);

  assert.equal((await post('/api/beheer/round', { action: 'stop' }, c)).status, 200);
  await a.until((m) => m.t === 'round' && m.event === 'end');
  assert.equal((await post('/api/beheer/round', { action: 'stop' }, c)).status, 409);
  await a.stop();
});

test('twee spelers zien elkaar lopen en chatten', async () => {
  const a = new Client(app.store.add('Anna').key);
  await a.joined();
  const b = new Client(app.store.add('Bram').key);
  await b.joined();
  await a.until((m) => m.t === 'join' && m.p.name === 'Bram');
  a.send({ t: 'chat', m: ' <b>hoi</b> ' });
  assert.equal((await b.until((m): m is Extract<ServerMsg, { t: 'chat' }> => m.t === 'chat')).m, '<b>hoi</b>');
  const start = (await b.until((m): m is Extract<ServerMsg, { t: 'snap' }> => m.t === 'snap')).p[0]!;
  for (let s = 1; s <= 10; s++) a.send({ t: 'in', s, x: 0, z: 1, r: 0, j: 0 });
  await b.until((m) => m.t === 'snap' && m.p[0]![3] > start[3] + 0.5);
  await a.stop();
  await b.until((m) => m.t === 'leave');
  await b.stop();
});

test('dezelfde link in een tweede venster sluit het eerste', async () => {
  const { key } = app.store.add('Dubbel');
  const a = new Client(key);
  await a.joined();
  const b = new Client(key);
  await b.joined();
  assert.equal((await a.closed).code, CLOSE.replaced);
  assert.equal(app.room.players.size, 1);
  await b.stop();
});

test('de zevende speler wordt geweigerd', async () => {
  const six = Array.from({ length: 6 }, (_, i) => new Client(app.store.add(`Vol${i}`).key));
  await Promise.all(six.map((c) => c.joined()));
  assert.equal((await new Client(app.store.add('Zeven').key).closed).code, CLOSE.full);
  await Promise.all(six.map((c) => c.stop()));
});

test('rommel of een stortvloed aan berichten verbreekt de verbinding', async () => {
  const a = new Client(app.store.add('Rommel').key);
  await a.joined();
  a.ws.send('geen json');
  assert.equal((await a.closed).code, CLOSE.abuse);
  const b = new Client(app.store.add('Vloed').key);
  await b.joined();
  for (let i = 0; i < 400; i++) b.send({ t: 'push' });
  assert.equal((await b.closed).code, CLOSE.abuse);
});

test('beheer: link maken, kicken, vervangen en intrekken', async () => {
  assert.equal((await fetch(origin + '/api/beheer/status')).status, 401);
  assert.equal((await post('/api/beheer/friends', { name: 'X' })).status, 401);
  const auth = await login();
  assert.equal((await post('/api/beheer/friends', { name: 'X' }, { ...auth, Origin: 'http://kwaad.example' })).status, 403);

  const made = await (await post('/api/beheer/friends', { name: 'Sanne' }, auth)).json() as { id: string; key: string };
  assert.equal((await post('/api/beheer/friends', { name: 'sanne' }, auth)).status, 400);
  const linkOf = async () => (await (await fetch(origin + '/api/beheer/status', { headers: auth })).json() as { friends: { id: string; key: string | null }[] }).friends.find((f) => f.id === made.id)?.key;
  assert.equal(await linkOf(), made.key);
  // Een link van een oudere versie kent alleen de hash, tot de speler er weer mee binnenkomt.
  delete app.store.friends.find((f) => f.id === made.id)!.key;
  assert.equal(await linkOf(), null);

  const c = new Client(made.key);
  await c.joined();
  assert.equal(await linkOf(), made.key);
  assert.equal((await post(`/api/beheer/friends/${made.id}/kick`, {}, auth)).status, 200);
  assert.equal((await c.closed).code, CLOSE.kicked);

  const renewed = await (await post(`/api/beheer/friends/${made.id}/link`, {}, auth)).json() as { key: string };
  assert.equal(await linkOf(), renewed.key);
  assert.equal((await post('/api/check', { key: made.key })).status, 403);
  const d = new Client(renewed.key);
  await d.joined();
  assert.equal((await post(`/api/beheer/friends/${made.id}/revoke`, {}, auth)).status, 200);
  assert.equal((await d.closed).code, CLOSE.kicked);
  assert.equal((await post('/api/check', { key: renewed.key })).status, 403);
});

test('een nieuw wachtwoord beëindigt bestaande beheersessies', async () => {
  const auth = await login();
  await app.store.setPassword(password);
  assert.equal((await fetch(origin + '/api/beheer/status', { headers: auth })).status, 401);
});

test('adres voor vrienden: herkennen, bewaren en weigeren', async () => {
  for (const [text, want] of [
    ['', ''], ['84.1.2.3', 'http://84.1.2.3:3000'], ['84.1.2.3:8080', 'http://84.1.2.3:8080'], ['ramen.example', 'http://ramen.example:3000'],
    ['ramen.example:80', 'http://ramen.example'], ['http://ramen.example/', 'http://ramen.example'], ['https://ramen.example', 'https://ramen.example'],
    ['ramen.example/pad', null], ['a b', null], ['javascript:alert(1)', null], ['https://x@ramen.example', null],
  ] as const) assert.equal(parseAddress(text, 3000), want, text);
  const auth = await login();
  assert.equal((await post('/api/beheer/address', { address: 'a b' }, auth)).status, 400);
  assert.equal((await post('/api/beheer/address', { address: '84.1.2.3:3000' }, auth)).status, 200);
  assert.equal(new Store(join(dir, 'data')).address, 'http://84.1.2.3:3000');
  assert.equal((await post('/api/beheer/address', { address: '84.1.2.3' })).status, 401);
});

/** Een verzoek met een zelfgekozen Host, zoals vrienden die via je internetadres sturen. */
const viaHost = (path: string, host: string, body?: object) => new Promise<number>((ok, fail) => {
  const headers = { Host: host, Origin: `http://${host}`, 'Content-Type': 'application/json' };
  request(origin + path, { method: body ? 'POST' : 'GET', headers }, (r) => { r.resume(); ok(r.statusCode!); }).on('error', fail).end(body && JSON.stringify(body));
});

// Deze test opent bewust geen poort op het netwerk: Windows Firewall zou Node dan kunnen blokkeren.
test('beheer is alleen op de pc zelf te bereiken, het spel wel van buitenaf', async () => {
  for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.ok(isThisPc(ip, 'localhost:3000'), ip);
  for (const ip of ['192.168.1.5', '::ffff:192.168.1.5', '84.1.2.3', '', undefined]) assert.ok(!isThisPc(ip, 'localhost:3000'), ip);
  for (const host of ['ramen.example', 'localhost.kwaad.example', '84.1.2.3:3000', '', undefined]) assert.ok(!isThisPc('127.0.0.1', host), host);

  const far = '84.1.2.3:3000';
  assert.equal(await viaHost('/beheer', 'localhost:3000'), 200);
  assert.equal(await viaHost('/api/beheer/status', 'localhost:3000'), 401);
  assert.equal(await viaHost('/api/status', 'localhost:3000'), 200);
  for (const p of ['/beheer', '/beheer.html', '/api/beheer/status', '/api/status']) assert.equal(await viaHost(p, far), 404, p);
  assert.equal(await viaHost('/api/beheer/login', far, { password }), 404);
  const { key } = app.store.add('Ver');
  assert.equal(await viaHost('/', far), 200);
  assert.equal(await viaHost('/api/check', far, { key }), 200);
  const ws = new WebSocket(`${origin.replace('http', 'ws')}/ws`, { origin: `http://${far}`, headers: { Host: far } });
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', key, color: 1 })));
  const first = await new Promise<string>((ok, fail) => { ws.once('message', (d) => ok(String(d))); ws.once('close', () => fail(new Error('geweigerd'))); ws.once('error', fail); });
  assert.equal(JSON.parse(first).t, 'welcome');
  ws.terminate();
});

test('bestanden buiten de spelmap zijn niet op te vragen', async () => {
  for (const p of ['/../data/beheer.json', '/%2e%2e/data/beheer.json', '/data/spelers.json']) assert.equal((await fetch(origin + p)).status, 404);
});

// Als laatste: hierna is inloggen vanaf dit adres geblokkeerd.
test('na vijf foute wachtwoorden is inloggen geblokkeerd, ook met het goede', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post('/api/beheer/login', { password: 'fout' })).status, 403);
  assert.equal((await post('/api/beheer/login', { password })).status, 429);
});
