import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colliders, FACADE_Z, houses, paneAt, panes, taps, waterAt, type Pane } from '../shared/street.ts';
import { applyStroke, decode, encode, isDone, workLeft, type Segment, type Tool } from '../shared/wash.ts';
import { climbZ, CLIMB_TOP } from '../shared/ladder.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { Room, type Player } from '../server/room.ts';
import { plan } from '../server/round.ts';

/** Rijen heen en weer over het hele raam. */
function* sweep(p: Pane): Generator<Segment> {
  for (let y = 0.1; y < p.h; y += 0.15) {
    for (let x = 0; x < p.w; x += 0.2) yield [x, Math.min(y, p.h), Math.min(x + 0.2, p.w), Math.min(y, p.h)];
  }
}

function setup(n: number) {
  const room = new Room();
  room.settings.mishaps = false; // toeval hoort hier niet thuis; zie mishap.test.ts
  const msgs: ServerMsg[] = [];
  const players = Array.from({ length: n }, (_, i) => room.join(`P${i}`, i, (m) => { if (i === 0) msgs.push(structuredClone(m)); }));
  return { room, msgs, players };
}
function standAt(room: Room, p: Player, w: Pane) {
  // Voor een bovenraam: meteen boven op een ladder.
  const at = w.ground ? { y: 0, z: w.side * (FACADE_Z - 1), ladder: -1 } : { y: CLIMB_TOP, z: climbZ(w, CLIMB_TOP), ladder: w.index };
  Object.assign(p.state, { x: w.x, ...at, vy: 0, kx: 0, kz: 0, stun: 0 });
  room.wash(p, w.index);
}
const dirty = (room: Room) => panes.filter((p) => { const c = room.round.cells[p.index]; return c && workLeft(c) > 0; });
const firstDirty = (room: Room) => dirty(room).find((p) => p.ground)!;
let n = 0;
function cover(room: Room, p: Player, w: Pane, tool: Tool) {
  for (const seg of sweep(w)) {
    if (tool === 0 && p.water < 0.01) p.water = 1;
    room.wipe(p, ++n, w.index, tool, seg);
    room.tick();
  }
}

test('elk raam is eerst vuil, dan gesopt, dan schoon; trekken zonder sop doet niets', () => {
  const p = panes[0]!, cells = new Uint8Array(p.cols * p.rows).fill(2);
  for (const s of sweep(p)) applyStroke(cells, p, 1, s, 9999);
  assert.ok(cells.every((v) => v === 2));
  for (const s of sweep(p)) applyStroke(cells, p, 0, s, 9999);
  assert.ok(cells.every((v) => v === 1));
  for (const s of sweep(p)) applyStroke(cells, p, 1, s, 9999);
  assert.ok(isDone(cells) && workLeft(cells) === 0);
  assert.deepEqual(decode(encode(cells)), cells);
});

test('bij elk raam op de begane grond en elke kraan kun je staan', () => {
  const free = (x: number, z: number) => !colliders.some((b) => x > b.minX - 0.35 && x < b.maxX + 0.35 && z > b.minZ - 0.35 && z < b.maxZ + 0.35);
  for (const p of panes.filter((q) => q.ground)) {
    assert.ok(free(p.x, p.side * (FACADE_Z - 1)), `raam ${p.index}`);
    assert.equal(paneAt(p.x, 0, p.side * (FACADE_Z - 1)), p);
  }
  for (const t of taps) {
    assert.ok(free(t.x, t.side * (FACADE_Z - 0.8)));
    assert.equal(waterAt(t.x, t.side * (FACADE_Z - 0.8)), 'tap');
  }
  assert.equal(panes.filter((p) => p.ground).length, houses.length);
  assert.equal(waterAt(0, 0), 'van');
});

test('meer spelers betekent meer werk', () => {
  const work = [1, 2, 3, 4, 5, 6].map((k) => { const { ground, upper, double } = plan(k, 'normaal'); return ground + upper + double; });
  for (let i = 1; i < work.length; i++) assert.ok(work[i]! > work[i - 1]!, work.join());
  assert.ok(plan(2, 'weinig').upper < plan(2, 'normaal').upper && plan(2, 'normaal').upper < plan(2, 'veel').upper);
});

test('een hele ronde spelen: alle ramen schoon is gewonnen, met 100%', () => {
  const { room, msgs, players: [p] } = setup(1);
  Object.assign(p!.state, { x: 0, z: 0 });
  room.use(p!);
  assert.ok(room.round.playing, 'starten bij de bus');
  while (room.round.playing) {
    const w = dirty(room)[0]!;
    standAt(room, p!, w);
    cover(room, p!, w, 0);
    cover(room, p!, w, 1);
  }
  const end = msgs.find((m) => m.t === 'round' && m.event === 'end');
  assert.ok(end?.t === 'round' && end.result?.won && end.result.percent === 100);
  assert.equal(end.result.rows[0]!.name, 'P0');
});

test('de client komt met dezelfde berichten op precies hetzelfde raam uit, ook met twee spelers door elkaar', () => {
  const { room, msgs, players: [a, b] } = setup(2);
  room.beginRound();
  const w = firstDirty(room);
  standAt(room, a!, w);
  standAt(room, b!, w);
  const soap = [...sweep(w)], wipe = [...sweep(w)];
  for (let i = 0; i < soap.length; i++) {
    room.wipe(a!, ++n, w.index, 0, soap[i]!);
    if (i > 8) room.wipe(b!, ++n, w.index, 1, wipe[i - 8]!);
    room.tick();
  }
  const begin = msgs.find((m) => m.t === 'round' && m.event === 'begin');
  assert.ok(begin?.t === 'round');
  const mine = begin.cells.map(decode);
  let left = begin.work;
  for (const m of msgs) {
    if (m.t === 'wipe') left -= applyStroke(mine[m.w]!, panes[m.w]!, m.tool, m.seg, m.max);
    if (m.t === 'clean') { left -= workLeft(mine[m.w]!); mine[m.w]!.fill(0); }
  }
  assert.deepEqual(mine[w.index], room.round.cells[w.index]);
  assert.equal(left, room.round.left);
});

test('de emmer raakt leeg, duwen morst de helft en onderbreekt het zemen', () => {
  const { room, players: [a, b] } = setup(2);
  room.beginRound();
  const w = firstDirty(room);
  standAt(room, a!, w);
  a!.water = 0.05;
  for (const s of sweep(w)) { room.wipe(a!, ++n, w.index, 0, s); room.tick(); }
  assert.ok(a!.water < 0.001);
  assert.equal(room.round.cells[w.index]!.filter((v) => v % 2).length, 40);

  a!.water = 1;
  Object.assign(b!.state, { x: w.x - 1, z: a!.state.z, yaw: Math.PI / 2 });
  room.push(b!);
  assert.equal(a!.water, 0.5);
  assert.equal(a!.wash, -1);
  const before = room.round.left;
  room.wipe(a!, ++n, w.index, 0, [0, 0, 1, 1]);
  assert.equal(room.round.left, before);
});

test('valsspelen met zemen wordt geweigerd', () => {
  const { room, players: [p] } = setup(1);
  room.beginRound();
  const w = firstDirty(room), before = room.round.left;
  room.wash(p!, w.index); // te ver weg
  room.wipe(p!, ++n, w.index, 0, [0, 0, 1, 1]);
  assert.equal(room.round.left, before, 'op afstand');
  standAt(room, p!, w);
  room.wipe(p!, ++n, w.index, 0, [-50, 0, 50, 0]);
  assert.equal(room.round.left, before, 'buiten het raam');
  for (let i = 0; i < 50; i++) room.wipe(p!, ++n, w.index, 0, [0, 0.5, w.w, 0.5]);
  const rows = new Set([...room.round.cells[w.index]!.keys()].filter((i) => room.round.cells[w.index]![i]! % 2).map((i) => Math.floor(i / w.cols)));
  assert.ok(rows.size <= 4);
  assert.ok(p!.reach < w.w, 'niet oneindig snel');
});

test('de tijd loopt af en een ronde stopt als iedereen weg is', () => {
  const { room, players: [p] } = setup(1);
  room.settings.minutes = 1;
  room.beginRound();
  for (let i = 0; i < 30 * 60 + 1; i++) room.tick();
  assert.ok(!room.round.playing && room.round.result!.percent === 0 && !room.round.result!.won);
  room.beginRound();
  room.leave(p!);
  assert.ok(!room.round.playing);
  assert.equal(room.beginRound(), false);
});
