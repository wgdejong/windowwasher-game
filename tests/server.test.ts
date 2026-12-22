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
  for (const f of ['index.html', 'admin.html']) writeFileSync(join(distDir, f), 'closed');
  app = await startApp({ port: 0, host: '127.0.0.1', dataDir: join(dir, 'data'), distDir, quiet: true });
  await app.store.setPassword(password);
  origin = `http://127.0.0.1:${app.port}`;
});
after(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); });

const post = (path: string, body: object, headers: Record<string, string> = {}) =>
  fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, ...headers }, body: JSON.stringify(body) });

async function login() {
  const res = await post('/api/admin/login', { password });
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
      await new Promise<void>((ok, fail) => { this.wake.push(ok); setTimeout(() => fail(new Error('no answer')), 3000).unref(); });
    }
  }
  joined() { return this.until((m) => m.t === 'welcome'); }
  async stop() { this.ws.close(); await this.closed; }
}

test('you cannot get in without a valid key', async () => {
  assert.equal((await post('/api/check', { key: 'made-up' })).status, 403);
  const c = new Client('made-up');
  assert.equal((await c.closed).code, CLOSE.badKey);
  assert.equal(c.msgs.length, 0);
});

test('connecting from another website is refused', async () => {
  const { key } = app.store.add('Stranger');
  const c = new Client(key, 'http://evil.example');
  assert.equal((await c.closed).code, 1006);
  assert.equal((await post('/api/check', { key }, { Origin: 'http://evil.example' })).status, 403);
});

test('admin starts and stops a round, and the round uses the settings', async () => {
  const c = await login();
  assert.equal((await post('/api/admin/round', { action: 'start' })).status, 401, 'not without logging in');
  assert.equal((await post('/api/admin/settings', { minutes: 99, dirt: 'high' }, c)).status, 400);
  assert.equal((await post('/api/admin/settings', { minutes: 2, dirt: 'low', mishaps: false, bots: 2 }, c)).status, 200);
  assert.equal((await post('/api/admin/settings', { minutes: 2, dirt: 'low', bots: 4 }, c)).status, 400);
  assert.equal(app.store.settings.bots, 2);
  await post('/api/admin/settings', { minutes: 2, dirt: 'low', bots: 0 }, c);
  assert.equal(app.store.settings.mishaps, false);

  const a = new Client(app.store.add('Starter').key);
  await a.joined();
  assert.equal((await post('/api/admin/round', { action: 'start' }, c)).status, 200);
  const begin = await a.until((m) => m.t === 'round' && m.event === 'begin') as Extract<ServerMsg, { t: 'round' }>;
  const snap = await a.until((m) => m.t === 'snap') as Extract<ServerMsg, { t: 'snap' }>;
  assert.ok(begin.playing && begin.endsAt - snap.time > 100 && begin.endsAt - snap.time < 130);
  await a.until((m) => m.t === 'ladders' && m.l.length === 1);

  assert.equal((await post('/api/admin/round', { action: 'stop' }, c)).status, 200);
  await a.until((m) => m.t === 'round' && m.event === 'end');
  assert.equal((await post('/api/admin/round', { action: 'stop' }, c)).status, 409);
  await a.stop();
});

test('two players see each other walk and chat', async () => {
  const a = new Client(app.store.add('Anna').key);
  await a.joined();
  const b = new Client(app.store.add('Bram').key);
  await b.joined();
  await a.until((m) => m.t === 'join' && m.p.name === 'Bram');
  a.send({ t: 'chat', m: ' <b>hello</b> ' });
  assert.equal((await b.until((m): m is Extract<ServerMsg, { t: 'chat' }> => m.t === 'chat')).m, '<b>hello</b>');
  const start = (await b.until((m): m is Extract<ServerMsg, { t: 'snap' }> => m.t === 'snap')).p[0]!;
  for (let s = 1; s <= 10; s++) a.send({ t: 'in', s, x: 0, z: 1, r: 0, j: 0 });
  await b.until((m) => m.t === 'snap' && m.p[0]![3] > start[3] + 0.5);
  await a.stop();
  await b.until((m) => m.t === 'leave');
  await b.stop();
});

test('the same link in a second window closes the first', async () => {
  const { key } = app.store.add('Double');
  const a = new Client(key);
  await a.joined();
  const b = new Client(key);
  await b.joined();
  assert.equal((await a.closed).code, CLOSE.replaced);
  assert.equal(app.room.players.size, 1);
  await b.stop();
});

test('the seventh player is refused', async () => {
  const six = Array.from({ length: 6 }, (_, i) => new Client(app.store.add(`Full${i}`).key));
  await Promise.all(six.map((c) => c.joined()));
  assert.equal((await new Client(app.store.add('Seventh').key).closed).code, CLOSE.full);
  await Promise.all(six.map((c) => c.stop()));
});

test('garbage or a flood of messages closes the connection', async () => {
  const a = new Client(app.store.add('Garbage').key);
  await a.joined();
  a.ws.send('not json');
  assert.equal((await a.closed).code, CLOSE.abuse);
  const b = new Client(app.store.add('Flood').key);
  await b.joined();
  for (let i = 0; i < 400; i++) b.send({ t: 'push' });
  assert.equal((await b.closed).code, CLOSE.abuse);
});

test('admin: create a link, kick, replace and revoke', async () => {
  assert.equal((await fetch(origin + '/api/admin/status')).status, 401);
  assert.equal((await post('/api/admin/friends', { name: 'X' })).status, 401);
  const auth = await login();
  assert.equal((await post('/api/admin/friends', { name: 'X' }, { ...auth, Origin: 'http://evil.example' })).status, 403);

  const made = await (await post('/api/admin/friends', { name: 'Sanne' }, auth)).json() as { id: string; key: string };
  assert.equal((await post('/api/admin/friends', { name: 'sanne' }, auth)).status, 400);
  const linkOf = async () => (await (await fetch(origin + '/api/admin/status', { headers: auth })).json() as { friends: { id: string; key: string | null }[] }).friends.find((f) => f.id === made.id)?.key;
  assert.equal(await linkOf(), made.key);
  // A link from an older version only has the hash, until the player joins with it again.
  delete app.store.friends.find((f) => f.id === made.id)!.key;
  assert.equal(await linkOf(), null);

  const c = new Client(made.key);
  await c.joined();
  assert.equal(await linkOf(), made.key);
  assert.equal((await post(`/api/admin/friends/${made.id}/kick`, {}, auth)).status, 200);
  assert.equal((await c.closed).code, CLOSE.kicked);

  const renewed = await (await post(`/api/admin/friends/${made.id}/link`, {}, auth)).json() as { key: string };
  assert.equal(await linkOf(), renewed.key);
  assert.equal((await post('/api/check', { key: made.key })).status, 403);
  const d = new Client(renewed.key);
  await d.joined();
  assert.equal((await post(`/api/admin/friends/${made.id}/revoke`, {}, auth)).status, 200);
  assert.equal((await d.closed).code, CLOSE.kicked);
  assert.equal((await post('/api/check', { key: renewed.key })).status, 403);
});

test('a new password ends existing admin sessions', async () => {
  const auth = await login();
  await app.store.setPassword(password);
  assert.equal((await fetch(origin + '/api/admin/status', { headers: auth })).status, 401);
});

test('address for friends: recognise, store and refuse', async () => {
  for (const [text, want] of [
    ['', ''], ['84.1.2.3', 'http://84.1.2.3:3000'], ['84.1.2.3:8080', 'http://84.1.2.3:8080'], ['windows.example', 'http://windows.example:3000'],
    ['windows.example:80', 'http://windows.example'], ['http://windows.example/', 'http://windows.example'], ['https://windows.example', 'https://windows.example'],
    ['windows.example/path', null], ['a b', null], ['javascript:alert(1)', null], ['https://x@windows.example', null],
  ] as const) assert.equal(parseAddress(text, 3000), want, text);
  const auth = await login();
  assert.equal((await post('/api/admin/address', { address: 'a b' }, auth)).status, 400);
  assert.equal((await post('/api/admin/address', { address: '84.1.2.3:3000' }, auth)).status, 200);
  assert.equal(new Store(join(dir, 'data')).address, 'http://84.1.2.3:3000');
  assert.equal((await post('/api/admin/address', { address: '84.1.2.3' })).status, 401);
});

/** A request with a custom Host, like the ones friends send through your internet address. */
const viaHost = (path: string, host: string, body?: object) => new Promise<number>((ok, fail) => {
  const headers = { Host: host, Origin: `http://${host}`, 'Content-Type': 'application/json' };
  request(origin + path, { method: body ? 'POST' : 'GET', headers }, (r) => { r.resume(); ok(r.statusCode!); }).on('error', fail).end(body && JSON.stringify(body));
});

// This test deliberately does not open a port on the network: Windows Firewall might block Node then.
test('admin can only be reached on the PC itself, the game also from outside', async () => {
  for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.ok(isThisPc(ip, 'localhost:3000'), ip);
  for (const ip of ['192.168.1.5', '::ffff:192.168.1.5', '84.1.2.3', '', undefined]) assert.ok(!isThisPc(ip, 'localhost:3000'), ip);
  for (const host of ['windows.example', 'localhost.evil.example', '84.1.2.3:3000', '', undefined]) assert.ok(!isThisPc('127.0.0.1', host), host);

  const far = '84.1.2.3:3000';
  assert.equal(await viaHost('/admin', 'localhost:3000'), 200);
  assert.equal(await viaHost('/api/admin/status', 'localhost:3000'), 401);
  assert.equal(await viaHost('/api/status', 'localhost:3000'), 200);
  for (const p of ['/admin', '/admin.html', '/api/admin/status', '/api/status']) assert.equal(await viaHost(p, far), 404, p);
  assert.equal(await viaHost('/api/admin/login', far, { password }), 404);
  const { key } = app.store.add('Far');
  assert.equal(await viaHost('/', far), 200);
  assert.equal(await viaHost('/api/check', far, { key }), 200);
  const ws = new WebSocket(`${origin.replace('http', 'ws')}/ws`, { origin: `http://${far}`, headers: { Host: far } });
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', key, color: 1 })));
  const first = await new Promise<string>((ok, fail) => { ws.once('message', (d) => ok(String(d))); ws.once('close', () => fail(new Error('refused'))); ws.once('error', fail); });
  assert.equal(JSON.parse(first).t, 'welcome');
  ws.terminate();
});

test('files outside the game folder cannot be requested', async () => {
  for (const p of ['/../data/admin.json', '/%2e%2e/data/admin.json', '/data/players.json']) assert.equal((await fetch(origin + p)).status, 404);
});

// Last: after this, logging in from this address is blocked.
test('after five wrong passwords logging in is blocked, even with the right one', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post('/api/admin/login', { password: 'wrong' })).status, 403);
  assert.equal((await post('/api/admin/login', { password })).status, 429);
});

test('data from version 1.1, with Dutch file names and values, is taken over', () => {
  const old = mkdtempSync(join(dir, 'old-')), put = (name: string, data: object) => writeFileSync(join(old, name), JSON.stringify(data));
  put('spelers.json', [{ id: 'a', name: 'Sanne', hash: 'x', createdAt: 1, lastSeen: null }]);
  put('instellingen.json', { minutes: 7, dirt: 'veel', mishaps: false, bots: 2 });
  put('adres.json', { address: 'http://84.1.2.3:3000' });
  put('winkel.json', { money: 255, levels: { trekker: 1, emmer: 2, schoenen: 0, ladder: 1 }, hats: [['Sanne', [3], 3]] });
  put('beheer.json', { salt: 'aa', hash: 'bb' });
  for (let i = 0; i < 2; i++) {
    const s = new Store(old);
    assert.equal(s.friends[0]!.name, 'Sanne');
    assert.deepEqual(s.settings, { minutes: 7, dirt: 'high', mishaps: false, bots: 2 });
    assert.equal(s.address, 'http://84.1.2.3:3000');
    assert.deepEqual(s.shop, { money: 255, levels: { squeegee: 1, bucket: 2, shoes: 0, ladder: 1 }, hats: [['Sanne', [3], 3]] });
    assert.equal(s.adminRecord()!.hash, 'bb');
  }
});
