import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BIRD_WAIT, splat } from '../shared/mishap.ts';
import { inFront, panes, taps } from '../shared/street.ts';
import { decode, isDone, workLeft } from '../shared/wash.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { Room } from '../server/room.ts';

function setup(n = 1, random = Math.random) {
  const room = new Room(), msgs: ServerMsg[] = [];
  const players = Array.from({ length: n }, (_, i) => room.join(`P${i}`, i, (m) => { if (i === 0 && m.t !== 'snap') msgs.push(structuredClone(m)); }));
  room.mishaps.random = random;
  room.events.random = () => 1e6; // no storm or heat; see fun.test.ts
  room.beginRound();
  return { room, msgs, players, p: players[0]! };
}
const run = (room: Room, seconds: number, stop: () => boolean = () => false) => {
  for (let i = 0; i < seconds * 30; i++) { if (stop()) return true; room.tick(); }
  return stop();
};
/** Cleans one window, so the bird has something to do. */
function cleanOne(room: Room, ground = true) {
  const w = panes.find((q) => q.ground === ground && room.round.cells[q.index])!, cells = room.round.cells[w.index]!;
  room.round.left -= workLeft(cells);
  cells.fill(0);
  return w;
}

test('a splat fits on every window, is too much to ignore and only soils clean cells', () => {
  for (const p of panes) {
    for (const u of [0.35, p.w / 2, p.w - 0.35]) {
      const cells = new Uint8Array(p.cols * p.rows);
      const added = splat(cells, p, u);
      assert.equal(added, workLeft(cells));
      assert.ok(!isDone(cells), `window ${p.index}`);
      assert.equal(splat(cells, p, u), 0);
    }
  }
});

test('the bird picks a clean window and client and server keep the same state', () => {
  const { room, msgs } = setup();
  assert.ok(!run(room, 60, () => !!room.mishaps.bird), 'no clean window, no bird');
  const w = cleanOne(room), before = { left: room.round.left, work: room.round.work };
  assert.ok(run(room, 10, () => msgs.some((m) => m.t === 'poop')));
  const bird = msgs.find((m) => m.t === 'bird'), poop = msgs.find((m) => m.t === 'poop');
  assert.ok(bird?.t === 'bird' && poop?.t === 'poop' && bird.w === w.index && poop.w === w.index);
  const begin = msgs.find((m) => m.t === 'round' && m.event === 'begin');
  assert.ok(begin?.t === 'round');
  const mine = decode(begin.cells[w.index]!)!.fill(0), added = splat(mine, w, poop.u);
  assert.deepEqual(mine, room.round.cells[w.index]);
  assert.deepEqual({ left: room.round.left, work: room.round.work }, { left: before.left + added, work: before.work + added });
});

test('pushing chases the bird away, but not from a distance', () => {
  const { room, msgs, p } = setup();
  const w = cleanOne(room);
  assert.ok(run(room, 60, () => !!room.mishaps.bird));
  Object.assign(p.state, inFront(w, 12, 5));
  room.push(p);
  assert.ok(room.mishaps.bird);
  run(room, 1);
  Object.assign(p.state, inFront(w, 0, 1.5));
  room.push(p);
  assert.equal(room.mishaps.bird, null);
  run(room, BIRD_WAIT + 1);
  assert.ok(!msgs.some((m) => m.t === 'poop'));
  assert.equal(workLeft(room.round.cells[w.index]!), 0);
});

test('the dog finds everyone: at every ground-floor window, at every tap and at the van, from both sides', () => {
  const spots = [...panes.filter((q) => q.ground).map((q) => inFront(q, 0, 1)), ...taps.map((t) => inFront(t, 0, 0.8)), { x: 0, z: 0.2 }, { x: 3.2, z: -2.3 }, { x: 4, z: 27 }];
  for (const { x, z } of spots) {
    for (const side of [0.1, 0.9]) {
      const { room, msgs, p } = setup(1, () => side);
      const stay = () => { if (p.state.stun <= 0) Object.assign(p.state, { x, z }); return msgs.some((m) => m.t === 'dog' && m.e === 'hit'); };
      assert.ok(run(room, 110, stay), `not hit at ${x}, ${z} from side ${side}`);
      assert.equal(p.water, 0.5);
      assert.ok(p.state.stun > 0);
      assert.ok(run(room, 20, () => !room.mishaps.dog), `dog gets stuck at ${x}, ${z}`);
    }
  }
});

test('the dog can be chased away, leaves climbers alone and runs underneath jumpers', () => {
  const { room, msgs, p } = setup();
  assert.ok(run(room, 100, () => { const d = room.mishaps.dog?.state; return !!d && Math.hypot(d.x - p.state.x, d.z - p.state.z) < 2.2; }));
  const d = room.mishaps.dog!.state;
  p.state.yaw = Math.atan2(d.x - p.state.x, d.z - p.state.z);
  room.push(p);
  assert.ok(room.mishaps.dog!.leaving && msgs.some((m) => m.t === 'dog' && m.e === 'away'));
  run(room, 20);
  assert.ok(!msgs.some((m) => m.t === 'dog' && m.e === 'hit'));

  const b = setup();
  assert.ok(run(b.room, 100, () => !!b.room.mishaps.dog));
  b.p.state.y = 1.5;
  run(b.room, 14, () => { if (b.room.mishaps.dog?.leaving) return true; b.p.state.y = 1.5; b.p.state.vy = 0; return false; });
  assert.ok(!b.msgs.some((m) => m.t === 'dog' && m.e === 'hit'));

  const c = setup();
  c.p.state.ladder = panes.find((q) => !q.ground)!.index;
  assert.ok(!run(c.room, 100, () => !!c.room.mishaps.dog));
});

test('turning mishaps off works right away, and nothing happens outside a round', () => {
  const { room, msgs } = setup();
  cleanOne(room);
  assert.ok(run(room, 60, () => !!room.mishaps.bird));
  msgs.length = 0; // the dog may already have come by
  room.settings.mishaps = false;
  run(room, 200);
  assert.ok(!msgs.some((m) => m.t === 'poop' || m.t === 'dog') && msgs.some((m) => m.t === 'shoo'));

  const b = setup();
  assert.ok(run(b.room, 100, () => !!b.room.mishaps.dog));
  b.room.endRound();
  run(b.room, 1);
  assert.equal(b.room.mishaps.dog, null);
});

test('emotes: only existing ones, not too often and not while you are on the ground', () => {
  const { room, msgs, p } = setup();
  const count = () => msgs.filter((m) => m.t === 'emote').length;
  for (const e of [-1, 4, 1.5, NaN, 'length' as unknown as number]) room.emote(p, e);
  assert.equal(count(), 0);
  room.emote(p, 0);
  room.emote(p, 1);
  assert.equal(count(), 1);
  run(room, 1);
  p.state.stun = 1;
  room.emote(p, 1);
  assert.equal(count(), 1);
});
