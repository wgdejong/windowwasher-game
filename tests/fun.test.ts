import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Store } from '../server/store.ts';
import { HATS, PAY, UPGRADES } from '../shared/gear.ts';
import { CLIMB_TOP, climbSpot } from '../shared/ladder.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { HELD, JAIL } from '../shared/stone.ts';
import { CENTER, colliders, EDGE, houses, inFront, panes, relative, RING, ringAt, ringOf, STATION, STREETS, turn, turnYaw, unturn, walkDistance, type Pane } from '../shared/street.ts';
import { applyStroke, decode, dryOut, soak, workLeft } from '../shared/wash.ts';
import { AIR_WAIT } from '../server/residents.ts';
import { Room, type Player } from '../server/room.ts';
import { awards, chooseStreets, type Row } from '../server/round.ts';
import { clear, findPath } from '../server/route.ts';

function setup(n = 1, mishaps = false) {
  const room = new Room(), msgs: ServerMsg[] = [];
  room.settings.mishaps = mishaps;
  const players = Array.from({ length: n }, (_, i) => room.join(`P${i}`, i, (m) => { if (i === 0 && m.t !== 'snap') msgs.push(structuredClone(m)); }));
  return { room, msgs, players, p: players[0]! };
}
const run = (room: Room, seconds: number, stop: () => boolean = () => false) => {
  for (let i = 0; i < seconds * 30; i++) { if (stop()) return true; room.tick(); }
  return stop();
};
const dirty = (room: Room, ground = true) => panes.filter((p) => p.ground === ground && room.round.cells[p.index] && workLeft(room.round.cells[p.index]!) > 0);
/** Cleans a window in one go through the normal route. */
function cleanNow(room: Room, p: Player, w: Pane) {
  const at = w.ground ? { y: 0, ...inFront(w, 0, 1), ladder: -1 } : { y: CLIMB_TOP, ...climbSpot(w, CLIMB_TOP), ladder: w.index };
  Object.assign(p.state, { ...at, vy: 0, kx: 0, kz: 0, stun: 0 });
  const cells = room.round.cells[w.index]!;
  while (workLeft(cells) > 0) for (const tool of [0, 1] as const) for (let y = 0.1; y < w.h; y += 0.15) {
    room.wash(p, w.index);
    Object.assign(p, { water: 1, reach: 4 });
    room.wipe(p, 1, w.index, tool, [0, y, w.w, y]);
    if (!workLeft(cells)) return;
  }
}

// ---------- The neighbourhood ----------

test('turning between street and world works both ways, also for viewing directions', () => {
  for (const k of STREETS) {
    const p = turn(k, 7, -3), back = unturn(k, p.x, p.z);
    assert.ok(Math.abs(back.a - 7) < 1e-9 && Math.abs(back.b + 3) < 1e-9);
    const q = turn(k, 7, -2), yaw = turnYaw(k);
    assert.ok(Math.abs(q.x - p.x - Math.sin(yaw)) < 1e-9 && Math.abs(q.z - p.z - Math.cos(yaw)) < 1e-9);
  }
  for (const w of panes) {
    const at = inFront(w, 0.4, 2), r = relative(w, at.x, at.z);
    assert.ok(Math.abs(r.right - 0.4) < 1e-9 && Math.abs(r.out - 2) < 1e-9);
  }
});

test('you can walk and drive the whole loop, and get everywhere', () => {
  let last = ringAt(0);
  for (let s = 0.25; s <= RING; s += 0.25) {
    const p = ringAt(s);
    assert.ok(Math.hypot(p.x - last.x, p.z - last.z) < 0.4, `jump at ${s}`);
    // A car 1.8 metres wide hits nothing.
    assert.ok(!colliders.some((b) => p.x > b.minX - 0.95 && p.x < b.maxX + 0.95 && p.z > b.minZ - 0.95 && p.z < b.maxZ + 0.95), `obstacle at ${s}`);
    const off = Math.abs(ringOf(p.x, p.z).s - s % RING);
    assert.ok(Math.min(off, RING - off) < 1.6);
    last = p;
  }
  const goals = [...panes.filter((w) => w.ground).map((w) => inFront(w, 0, 0.9)), { x: 3, z: CENTER.z }, ...STREETS.map((k) => turn(k, 40, -13)), turn(STATION.k, 22, -7)];
  for (const g of goals) {
    const path = findPath(-7, 1.2, g.x, g.z), end = path.at(-1)!;
    assert.ok(end && Math.hypot(end[0] - g.x, end[1] - g.z) < 0.4, `no way to ${g.x}, ${g.z}`);
  }
  assert.ok(!clear(0, 0, 0, CENTER.z), 'not straight through the houses');
  assert.ok(walkDistance(0, 0, 0, CENTER.z * 2) > 100 && walkDistance(0, 0, 10, 0) < 11);
});

test('houses, windows and the cell are inside the world and not inside each other', () => {
  assert.equal(new Set(houses.map((h) => `${h.x.toFixed(1)},${h.z.toFixed(1)}`)).size, houses.length);
  for (const w of panes) assert.ok(!panes.some((o) => o !== w && Math.hypot(o.x - w.x, o.z - w.z) < 0.5 && Math.abs(o.y - w.y) < 0.5));
  assert.ok(Math.abs(JAIL.x - CENTER.x) < EDGE && Math.abs(JAIL.z - CENTER.z) < EDGE);
  const { b } = unturn(STATION.k, JAIL.x, JAIL.z);
  assert.ok(b < -8.5 - JAIL.half, 'the cell is behind the wall of the station');
});

test('with few players fewer streets take part, and always the one with the van', () => {
  for (const r of [0, 0.3, 0.6, 0.99]) {
    for (const [n, want] of [[1, 2], [2, 2], [3, 3], [6, 4]] as const) {
      const s = chooseStreets(n, () => r);
      assert.equal(new Set(s).size, want);
      assert.ok(s.includes(0));
    }
  }
  const { room } = setup();
  room.beginRound();
  assert.equal(new Set(panes.filter((p) => room.round.cells[p.index]).map((p) => p.k)).size, 2);
});

// ---------- Money and shop ----------

test('a clean window pays once, a broken pane costs money and cleaning everything gives a bonus', () => {
  const { room, p } = setup();
  room.residents.random = () => 0.99; // no tip
  room.beginRound();
  const [g] = dirty(room), [u] = dirty(room, false);
  cleanNow(room, p, g!);
  assert.equal(room.shop.money, PAY.ground);
  cleanNow(room, p, u!);
  assert.equal(room.shop.money, PAY.ground + PAY.upper);
  room.round.cells[g!.index]!.fill(2);
  room.round.left += workLeft(room.round.cells[g!.index]!);
  cleanNow(room, p, g!);
  assert.equal(room.shop.money, PAY.ground + PAY.upper, 'not paid twice');
  for (const w of [...dirty(room), ...dirty(room, false)]) cleanNow(room, p, w);
  assert.ok(!room.round.playing && room.round.result!.won);
  assert.equal(room.round.result!.money, room.shop.money);
  assert.ok(room.shop.money > 9 * PAY.ground + 6 * PAY.upper);
  room.shop.earn(-1e6);
  assert.equal(room.shop.money, 0, 'never below zero');
});

test('you can only buy at the van, with enough money, and not beyond the highest level', () => {
  const { room, msgs, p } = setup();
  room.shop.earn(149);
  Object.assign(p.state, { x: 0, z: 0 });
  room.shop.buy(p, 'bucket');
  assert.equal(room.shop.levels.bucket, 0, 'not enough money');
  room.shop.earn(10_000);
  Object.assign(p.state, turn(2, 0, 0));
  room.shop.buy(p, 'bucket');
  assert.equal(room.shop.levels.bucket, 0, 'too far away');
  Object.assign(p.state, { x: 0, z: 0 });
  for (const item of ['nonsense', '__proto__', undefined as unknown as string]) room.shop.buy(p, item);
  for (const u of UPGRADES) for (let i = 0; i < 4; i++) room.shop.buy(p, u.id);
  assert.deepEqual(room.shop.levels, { squeegee: 2, bucket: 2, shoes: 2, ladder: 2 });
  assert.equal(room.shop.money, 10_149 - UPGRADES.flatMap((u) => u.prices).reduce((a, b) => a + b, 0));
  assert.equal(p.state.shoes, 2);
  assert.equal(room.shop.bucket, 1600);
  room.beginRound();
  assert.equal(room.ladders.length, 3);

  for (const h of [-1, 99, 1.5, NaN]) room.shop.wear(p, h);
  room.shop.wear(p, 3);
  room.shop.wear(p, 0);
  const after = room.shop.money;
  room.shop.wear(p, 3);
  assert.equal(room.shop.money, after, 'you pay for a hat once');
  assert.deepEqual(msgs.filter((m) => m.t === 'hats').at(-1), { t: 'hats', owned: [3] });

  const again = new Room();
  again.shop.load(JSON.parse(JSON.stringify(room.shop.data)));
  const q = again.join('P0', 0, () => {});
  assert.deepEqual([again.shop.money, q.hat, q.state.shoes, HATS[q.hat!]!.name], [after, 3, 2, 'Rubber duck']);
});

test('wider tools: client and server stay equal', () => {
  const { room, msgs, p } = setup();
  room.shop.levels.squeegee = 2;
  room.beginRound();
  const [w] = dirty(room);
  Object.assign(p.state, inFront(w!, 0, 1));
  room.wash(p, w!.index);
  room.wipe(p, 1, w!.index, 0, [0.3, 0.7, 2, 0.7]);
  const begin = msgs.find((m) => m.t === 'round' && m.event === 'begin'), wipe = msgs.find((m) => m.t === 'wipe');
  assert.ok(begin?.t === 'round' && wipe?.t === 'wipe' && wipe.wide === 2);
  const mine = decode(begin.cells[w!.index]!)!;
  const n = applyStroke(mine, w!, wipe.tool, wipe.seg, wipe.max, wipe.wide);
  assert.deepEqual(mine, room.round.cells[w!.index]);
  assert.ok(n > applyStroke(decode(begin.cells[w!.index]!)!, w!, wipe.tool, wipe.seg, wipe.max));
});

// ---------- Surprises ----------

test('a storm blows over loose ladders, pushes you aside and fills your bucket', () => {
  const { room, msgs, p } = setup(1, true);
  room.beginRound();
  const w = panes.find((q) => !q.ground)!;
  Object.assign(room.ladders[0]!, { pane: w.index });
  Object.assign(p.state, { x: 0, z: 0 });
  p.water = 0.2;
  assert.ok(room.events.start('storm'));
  const began = room.time;
  assert.ok(run(room, 40, () => room.ladders[0]!.pane < 0));
  assert.ok(msgs.some((m) => m.t === 'event' && m.e === 'begin' && m.kind === 'storm'));
  assert.ok(p.water > 0.2);
  run(room, 1);
  assert.ok(Math.hypot(p.state.x, p.state.z) > 0.3);
  assert.ok(run(room, 100, () => msgs.some((m) => m.t === 'event' && m.e === 'end')));
  assert.ok(room.time - began >= 89);
  room.round.endsAt = room.time + 50;
  assert.ok(!room.events.start('storm'), 'no storm right before the end');
});

test('in the heat suds dry up and client and server keep the same state', () => {
  const { room, msgs, p } = setup(1, true);
  room.beginRound();
  const [w] = dirty(room), before = room.round.left;
  Object.assign(p.state, inFront(w!, 0, 1));
  room.events.start('heat');
  room.wash(p, w!.index);
  room.wipe(p, 1, w!.index, 0, [0.3, 0.7, 2, 0.7]);
  const mine = room.round.cells[w!.index]!.slice();
  assert.ok(room.round.left < before);
  run(room, 5);
  assert.ok(room.round.left < before, 'not dry right away');
  assert.ok(run(room, 6, () => msgs.some((m) => m.t === 'dry' && m.w === w!.index)));
  dryOut(mine);
  assert.deepEqual(mine, room.round.cells[w!.index]);
  assert.equal(room.round.left, before);
});

test('rush job: a house cleaned in time pays, too late does not; a bird invasion brings more birds', () => {
  const { room, msgs, p } = setup(1, true);
  room.residents.random = () => 0.99;
  room.beginRound();
  assert.ok(!room.events.start('birds'), 'without a clean window no birds');
  assert.ok(room.events.start('rush'));
  const { house } = room.events.now!, jobs = panes.filter((q) => q.house === house && room.round.cells[q.index]);
  assert.ok(jobs.length >= 2);
  for (const w of jobs) cleanNow(room, p, w);
  const money = room.shop.money;
  run(room, 0.1);
  assert.equal(room.shop.money, money + PAY.rush);
  assert.ok(msgs.some((m) => m.t === 'event' && m.e === 'won' && m.house === house));

  for (const w of dirty(room).slice(1)) cleanNow(room, p, w);
  assert.ok(room.events.start('birds'));
  const birds = () => msgs.filter((m) => m.t === 'bird').length, was = birds();
  run(room, 45);
  assert.ok(birds() - was >= 4, `${birds() - was} birds`);

  const b = setup(1, true);
  b.room.beginRound();
  b.room.events.start('rush');
  run(b.room, 121);
  assert.ok(b.msgs.some((m) => m.t === 'event' && m.e === 'lost'));
});

test('surprises come by themselves, stop with the round and are off when mishaps are off', () => {
  const { room, msgs } = setup(1, true);
  room.beginRound();
  assert.ok(run(room, 80, () => !!room.events.now));
  room.endRound();
  assert.equal(room.events.now, null);
  assert.ok(msgs.some((m) => m.t === 'event' && m.e === 'end'));
  const b = setup();
  b.room.beginRound();
  assert.ok(!run(b.room, 200, () => !!b.room.events.now));
});

// ---------- Residents ----------

test('a resident swings the window open: whoever stays falls, whoever leaves in time does not', () => {
  for (const flee of [false, true]) {
    const { room, msgs, p } = setup(1, true);
    room.beginRound();
    const w = panes.find((q) => !q.ground)!;
    const stay = () => { if (!flee || !room.residents.air) Object.assign(p.state, { y: CLIMB_TOP, ...climbSpot(w, CLIMB_TOP), ladder: w.index }); else p.state.ladder = -1; };
    stay();
    assert.ok(run(room, 60, () => !!room.residents.air));
    assert.equal(room.residents.air!.w, w.index);
    let fell = false;
    run(room, AIR_WAIT + 0.2, () => { if (p.state.stun > 0) fell = true; else if (flee) stay(); return false; });
    assert.equal(fell, !flee);
    assert.ok(msgs.some((m) => m.t === 'resident' && m.e === 'bonk' && m.w === w.index));
  }
});

test('residents wave, tip and are angry about a broken pane', () => {
  const { room, msgs, p } = setup();
  room.residents.random = () => 0;
  room.beginRound();
  const [w] = dirty(room);
  cleanNow(room, p, w!);
  assert.equal(room.shop.money, PAY.ground + PAY.tip);
  Object.assign(p.state, inFront(w!, 0, 2));
  run(room, 20);
  room.residents.angry(w!.index);
  const acts = new Set(msgs.flatMap((m) => (m.t === 'resident' ? [m.e] : [])));
  assert.ok(acts.has('tip') && acts.has('wave') && acts.has('angry'));
});

// ---------- Sponges and awards ----------

test('a sponge hits a friend, soaps a window, chases the bird away and delays the officer', () => {
  const { room, msgs, players: [a, b] } = setup(2);
  room.beginRound();
  Object.assign(a!.state, { x: -20, z: 0 });
  Object.assign(b!.state, { x: -15, z: 0 });
  room.sponges.throw(a!, Math.PI / 2, 0.22);
  room.sponges.throw(a!, Math.PI / 2, 0.22);
  assert.equal(msgs.filter((m) => m.t === 'throw').length, 1, 'not two at once');
  assert.ok(run(room, 2, () => msgs.some((m) => m.t === 'splat' && m.id === b!.id && m.by === a!.id)));
  assert.ok(a!.water < 1 && b!.state.stun === 0);

  const [w] = dirty(room), mine = room.round.cells[w!.index]!.slice(), left = room.round.left, at = inFront(w!, 0, 4);
  Object.assign(b!.state, { x: 0, z: 0 });
  Object.assign(a!.state, at);
  run(room, 1);
  Object.assign(a!.state, at);
  room.sponges.throw(a!, w!.yaw, 0.35);
  assert.ok(run(room, 2, () => msgs.some((m) => m.t === 'soak')));
  const m = msgs.find((o) => o.t === 'soak');
  assert.ok(m?.t === 'soak' && m.w === w!.index);
  const n = soak(mine, w!, m.u, m.v);
  assert.ok(n > 20);
  assert.deepEqual(mine, room.round.cells[w!.index]);
  assert.equal(room.round.left, left - n);

  a!.water = 0.01;
  run(room, 1);
  const count = msgs.filter((o) => o.t === 'throw').length;
  room.sponges.throw(a!, 0, 0);
  assert.equal(msgs.filter((o) => o.t === 'throw').length, count, 'empty bucket');
  a!.water = 1;
  a!.state.held = HELD.cell;
  room.sponges.throw(a!, 0, 0);
  assert.equal(msgs.filter((o) => o.t === 'throw').length, count, 'not from the cell');
});

test('awards: five at most, spread over the players, and none for a tie', () => {
  const row = (name: string, o: Partial<Row>): Row => ({ name, color: 0, soap: 0, wipe: 0, pushes: 0, falls: 0, glass: 0, dog: 0, birds: 0, hits: 0, wet: 0, dances: 0, windows: 0, ...o });
  const list = awards([row('A', { falls: 5, glass: 2, dog: 1, hits: 9, wet: 4, pushes: 6, windows: 9, soap: 900 }), row('B', { birds: 1 }), row('C', { dances: 7, windows: 2 })]);
  assert.ok(list.length <= 5);
  assert.deepEqual([...new Set(list.map((a) => a.name))].sort(), ['A', 'B', 'C']);
  assert.equal(list.filter((a) => a.name === 'A').length, 2);
  assert.deepEqual(awards([row('A', { falls: 3 }), row('B', { falls: 3 })]), []);
  assert.deepEqual(awards([]), []);
});

// ---------- Edge cases ----------

test('if the last window of the round is also that of the rush job, it still counts', () => {
  const { room, p, msgs } = setup(1, true);
  room.beginRound();
  assert.ok(room.events.start('rush'));
  const { house } = room.events.now!;
  for (const w of [...panes].sort((a, b) => Number(a.house === house) - Number(b.house === house))) if (room.round.cells[w.index] && workLeft(room.round.cells[w.index]!)) cleanNow(room, p, w);
  assert.equal(room.round.playing, false);
  assert.ok(room.round.result!.won);
  assert.ok(msgs.some((m) => m.t === 'event' && m.e === 'won'));
  assert.ok(room.round.result!.money >= PAY.won + PAY.rush);
});

test('refreshing the page does not get you out of the cell', () => {
  const { room, players } = setup(2);
  const [a, b] = players as [Player, Player];
  a.stone = true;
  const w = panes.find((q) => q.k === 1 && q.ground)!;
  Object.assign(a.state, inFront(w, 0, 5), { yaw: w.yaw });
  room.police.stone(a, w.yaw, 0.17);
  assert.ok(run(room, 60, () => a.state.held === HELD.cell));
  run(room, 4);
  room.leave(a);
  run(room, 2);
  const got: ServerMsg[] = [], again = room.join(a.name, 0, (m) => got.push(structuredClone(m)));
  assert.equal(again.state.held, HELD.cell);
  const jail = got.find((m) => m.t === 'police' && m.e === 'jail');
  assert.ok(jail && 'left' in jail && jail.left > 5 && jail.left < 7);
  assert.ok(run(room, 8, () => again.state.held === HELD.free));
  assert.equal(b.state.held, HELD.free);
  room.leave(again);
  assert.equal(room.join(a.name, 0, () => {}).state.held, HELD.free);
});

test('the cash survives a failed save and a damaged file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ww-')), file = join(dir, 'shop.json'), error = console.error;
  console.error = () => {};
  try {
    const store = new Store(dir), data = { money: 70, levels: { squeegee: 1, bucket: 0, shoes: 0, ladder: 0 }, hats: [] };
    mkdirSync(join(file, 'taken'), { recursive: true }); // so nothing can be written here
    store.setShop(data);
    store.flush();
    rmSync(file, { recursive: true });
    store.flush();
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), data);
    writeFileSync(file, '{ broken');
    assert.deepEqual(new Store(dir).shop, {});
    assert.ok(existsSync(file + '.broken'));
  } finally { console.error = error; rmSync(dir, { recursive: true, force: true }); }
});
