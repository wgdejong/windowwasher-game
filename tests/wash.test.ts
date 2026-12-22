import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colliders, houses, inFront, paneAt, panes, taps, waterAt, type Pane } from '../shared/street.ts';
import { applyStroke, decode, encode, isDone, workLeft, type Segment, type Tool } from '../shared/wash.ts';
import { climbSpot, CLIMB_TOP } from '../shared/ladder.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { Room, type Player } from '../server/room.ts';
import { plan } from '../server/round.ts';

/** Rows back and forth across the whole window. */
function* sweep(p: Pane): Generator<Segment> {
  for (let y = 0.1; y < p.h; y += 0.15) {
    for (let x = 0; x < p.w; x += 0.2) yield [x, Math.min(y, p.h), Math.min(x + 0.2, p.w), Math.min(y, p.h)];
  }
}

function setup(n: number) {
  const room = new Room();
  room.settings.mishaps = false; // chance has no place here; see mishap.test.ts
  const msgs: ServerMsg[] = [];
  const players = Array.from({ length: n }, (_, i) => room.join(`P${i}`, i, (m) => { if (i === 0) msgs.push(structuredClone(m)); }));
  return { room, msgs, players };
}
function standAt(room: Room, p: Player, w: Pane) {
  // For an upstairs window: straight to the top of a ladder.
  const at = w.ground ? { y: 0, ...inFront(w, 0, 1), ladder: -1 } : { y: CLIMB_TOP, ...climbSpot(w, CLIMB_TOP), ladder: w.index };
  Object.assign(p.state, { ...at, vy: 0, kx: 0, kz: 0, stun: 0 });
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

test('every window is first dirty, then soaped, then clean; squeegeeing without suds does nothing', () => {
  const p = panes[0]!, cells = new Uint8Array(p.cols * p.rows).fill(2);
  for (const s of sweep(p)) applyStroke(cells, p, 1, s, 9999);
  assert.ok(cells.every((v) => v === 2));
  for (const s of sweep(p)) applyStroke(cells, p, 0, s, 9999);
  assert.ok(cells.every((v) => v === 1));
  for (const s of sweep(p)) applyStroke(cells, p, 1, s, 9999);
  assert.ok(isDone(cells) && workLeft(cells) === 0);
  assert.deepEqual(decode(encode(cells)), cells);
});

test('you can stand at every ground-floor window and every tap', () => {
  const free = (x: number, z: number) => !colliders.some((b) => x > b.minX - 0.35 && x < b.maxX + 0.35 && z > b.minZ - 0.35 && z < b.maxZ + 0.35);
  for (const p of panes.filter((q) => q.ground)) {
    const { x, z } = inFront(p, 0, 1);
    assert.ok(free(x, z), `window ${p.index}`);
    assert.equal(paneAt(x, 0, z), p);
  }
  for (const t of taps) {
    const { x, z } = inFront(t, 0, 0.8);
    assert.ok(free(x, z));
    assert.equal(waterAt(x, z), 'tap');
  }
  assert.equal(panes.filter((p) => p.ground).length, houses.length);
  assert.equal(waterAt(0, 0), 'van');
});

test('more players means more work', () => {
  const work = [1, 2, 3, 4, 5, 6].map((k) => { const { ground, upper, double } = plan(k, 'normal'); return ground + upper + double; });
  for (let i = 1; i < work.length; i++) assert.ok(work[i]! > work[i - 1]!, work.join());
  assert.ok(plan(2, 'low').upper < plan(2, 'normal').upper && plan(2, 'normal').upper < plan(2, 'high').upper);
});

test('playing a whole round: all windows clean is a win, with 100%', () => {
  const { room, msgs, players: [p] } = setup(1);
  Object.assign(p!.state, { x: 0, z: 0 });
  room.use(p!);
  assert.ok(room.round.playing, 'start at the van');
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

test('with the same messages the client ends up with exactly the same window, even with two players at once', () => {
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
    if (m.t === 'wipe') left -= applyStroke(mine[m.w]!, panes[m.w]!, m.tool, m.seg, m.max, m.wide);
    if (m.t === 'clean') { left -= workLeft(mine[m.w]!); mine[m.w]!.fill(0); }
  }
  assert.deepEqual(mine[w.index], room.round.cells[w.index]);
  assert.equal(left, room.round.left);
});

test('the bucket runs empty, pushing spills half of it and interrupts washing', () => {
  const { room, players: [a, b] } = setup(2);
  room.beginRound();
  const w = firstDirty(room);
  standAt(room, a!, w);
  a!.water = 0.05;
  for (const s of sweep(w)) { room.wipe(a!, ++n, w.index, 0, s); room.tick(); }
  assert.ok(a!.water < 0.001);
  assert.equal(room.round.cells[w.index]!.filter((v) => v % 2).length, 40);

  a!.water = 1;
  Object.assign(b!.state, inFront(w, 1, 1), { yaw: w.yaw + Math.PI / 2 });
  room.push(b!);
  assert.equal(a!.water, 0.5);
  assert.equal(a!.wash, -1);
  const before = room.round.left;
  room.wipe(a!, ++n, w.index, 0, [0, 0, 1, 1]);
  assert.equal(room.round.left, before);
});

test('cheating at washing is refused', () => {
  const { room, players: [p] } = setup(1);
  room.beginRound();
  const w = firstDirty(room), before = room.round.left;
  room.wash(p!, w.index); // too far away
  room.wipe(p!, ++n, w.index, 0, [0, 0, 1, 1]);
  assert.equal(room.round.left, before, 'from a distance');
  standAt(room, p!, w);
  room.wipe(p!, ++n, w.index, 0, [-50, 0, 50, 0]);
  assert.equal(room.round.left, before, 'outside the window');
  for (let i = 0; i < 50; i++) room.wipe(p!, ++n, w.index, 0, [0, 0.5, w.w, 0.5]);
  const rows = new Set([...room.round.cells[w.index]!.keys()].filter((i) => room.round.cells[w.index]![i]! % 2).map((i) => Math.floor(i / w.cols)));
  assert.ok(rows.size <= 4);
  assert.ok(p!.reach < w.w, 'not infinitely fast');
});

test('time runs out and a round stops when everyone has left', () => {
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
