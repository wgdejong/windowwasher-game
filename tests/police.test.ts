import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLIMB_TOP, climbSpot } from '../shared/ladder.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { freeSpot, HELD, JAIL, REPAIR, SENTENCE, stoneNear, stonePiles, throwStone } from '../shared/stone.ts';
import { CENTER, colliders, EDGE, inFront, panes, taps, turn, type Pane } from '../shared/street.ts';
import { Room, type Player } from '../server/room.ts';

function setup(n = 1) {
  const room = new Room(), msgs: ServerMsg[] = [];
  room.settings.mishaps = false;
  const players = Array.from({ length: n }, (_, i) => room.join(`P${i}`, i, (m) => { if (i === 0 && m.t !== 'snap') msgs.push(structuredClone(m)); }));
  return { room, msgs, players, p: players[0]! };
}
const run = (room: Room, seconds: number, stop: () => boolean = () => false) => {
  for (let i = 0; i < seconds * 30; i++) { if (stop()) return true; room.tick(); }
  return stop();
};
/** Viewing angle that hits this window from a spot in front of it. */
function aim(w: Pane) {
  const { x, z } = inFront(w, 0, 4), { yaw } = w;
  for (let pitch = -0.6; pitch < 0.6; pitch += 0.02) if (throwStone(x, 0, z, yaw, pitch).w === w.index) return { x, z, yaw, pitch };
  return undefined;
}
function smash(room: Room, p: Player, w: Pane) {
  const a = aim(w)!;
  Object.assign(p.state, { x: a.x, y: 0, z: a.z });
  p.stone = true;
  room.police.stone(p, a.yaw, a.pitch);
}
const events = (msgs: ServerMsg[]) => msgs.flatMap((m) => (m.t === 'police' ? [m.e] : []));

test('every window can be hit and every pile of stones can be reached', () => {
  for (const w of panes) assert.ok(aim(w), `window ${w.index}`);
  for (const s of stonePiles) {
    assert.ok(Math.abs(s.x - CENTER.x) < EDGE && Math.abs(s.z - CENTER.z) < EDGE);
    assert.ok(!colliders.some((b) => s.x > b.minX - 0.35 && s.x < b.maxX + 0.35 && s.z > b.minZ - 0.35 && s.z < b.maxZ + 0.35));
  }
  assert.equal(throwStone(0, 0, 0, Math.PI / 2, 0.22).hit, 'ground');
});

test('you can only pick up a stone at a pile, and throw it once', () => {
  const { room, msgs, p } = setup();
  assert.ok(!stoneNear(p.state.x, p.state.z, 0.5));
  room.police.stone(p, 0, 0);
  assert.ok(!p.stone);
  Object.assign(p.state, stonePiles[0]);
  room.police.stone(p, 0, 0);
  assert.ok(p.stone && !msgs.some((m) => m.t === 'throw'));
  Object.assign(p.state, { x: 0, z: 0 });
  room.police.stone(p, 0, 1.2);
  room.police.stone(p, 0, 1.2);
  assert.equal(msgs.filter((m) => m.t === 'throw').length, 1);
  run(room, 5);
  assert.deepEqual(events(msgs), [], 'missing is not a crime');
});

test('pane broken: the police come, arrest you, ten seconds in the cell and free again; the pane is repaired', () => {
  const { room, msgs, p } = setup();
  const w = panes[7]!;
  smash(room, p, w);
  assert.ok(run(room, 3, () => room.police.broken.has(w.index)));
  assert.ok(run(room, 45, () => p.state.held === HELD.led));
  for (const f of [() => room.push(p), () => room.use(p), () => room.ladder(p, 'take')]) f();
  assert.ok(run(room, 12, () => p.state.held === HELD.car));
  assert.ok(run(room, 20, () => p.state.held === HELD.cell));
  const t0 = room.time;
  // Breaking out does not work.
  let seq = 0;
  assert.ok(run(room, 12, () => {
    if (p.state.held !== HELD.cell) return true;
    assert.ok(Math.abs(p.state.x - JAIL.x) <= JAIL.half && Math.abs(p.state.z - JAIL.z) <= JAIL.half);
    room.input(p, ++seq, { mx: 1, mz: 1, run: true, jump: true });
    return false;
  }));
  assert.ok(Math.abs(room.time - t0 - SENTENCE) < 0.1);
  assert.equal(p.state.held, HELD.free);
  assert.ok(Math.hypot(p.state.x - freeSpot(0).x, p.state.z - freeSpot(0).z) < 0.5);
  assert.deepEqual(events(msgs), ['come', 'arrest', 'drive', 'jail', 'free']);
  run(room, REPAIR);
  assert.equal(room.police.broken.size, 0);
  assert.deepEqual(msgs.filter((m) => m.t === 'broken').at(-1), { t: 'broken', l: [] });
  run(room, 5);
  assert.equal(room.police.car, null);
});

test('there is nowhere to hide: on a ladder, on a car, in any garden', () => {
  const upper = panes.filter((w) => !w.ground);
  const spots: Partial<Player['state']>[] = [
    ...panes.filter((w) => w.ground).map((w) => inFront(w, 0, 0.9)), ...taps.map((t) => inFront(t, 0, 0.8)),
    ...upper.slice(0, 4).map((w) => ({ y: CLIMB_TOP, ...climbSpot(w, CLIMB_TOP), ladder: w.index })),
    { x: 0, y: 2.3, z: -2.3 }, { x: 11, y: 1.35, z: 2.4 }, { x: 42, z: -15 }, { x: -42, z: 69 }, { x: 0, z: 0 }, { x: 3, z: 30 }, turn(0, 0, -16), turn(1, 22, -7),
  ];
  for (const spot of spots) {
    const { room, p } = setup();
    smash(room, p, panes[0]!);
    assert.ok(run(room, 48, () => { if (!p.state.held) Object.assign(p.state, spot); return p.state.held === HELD.led; }), JSON.stringify(spot));
    assert.equal(p.state.ladder, -1);
    assert.ok(run(room, 25, () => p.state.held === HELD.cell), `not in the cell from ${JSON.stringify(spot)}`);
  }
});

test('two culprits are picked up one after the other and leaving the game leaves nothing hanging', () => {
  const { room, players: [a, b] } = setup(2);
  smash(room, a!, panes[0]!);
  smash(room, b!, panes[30]!);
  const seen = new Set<number>();
  assert.ok(run(room, 190, () => { for (const q of [a!, b!]) if (q.state.held === HELD.cell) seen.add(q.id); return seen.size === 2 && !a!.state.held && !b!.state.held; }));
  for (const phase of [HELD.free, HELD.led, HELD.car, HELD.cell]) {
    const c = setup(2);
    smash(c.room, c.p, panes[0]!);
    assert.ok(run(c.room, 60, () => c.p.state.held === phase && (phase > 0 || !!c.room.police.car)));
    c.room.leave(c.p);
    assert.ok(run(c.room, 25, () => !c.room.police.car && !c.room.police.cop), `gets stuck in phase ${phase}`);
  }
});

test('a broken window cannot be washed, and a round with computer players still gets finished', () => {
  const { room, p } = setup();
  Object.assign(room.settings, { minutes: 30, bots: 2 });
  run(room, 0.2);
  room.beginRound();
  const w = panes.find((q) => q.ground && room.round.cells[q.index])!;
  smash(room, p, w);
  assert.ok(run(room, 3, () => room.police.broken.has(w.index)));
  Object.assign(p.state, inFront(w, 0, 1));
  room.wash(p, w.index);
  assert.equal(p.wash, -1);
  run(room, 30 * 60 + 1, () => !room.round.playing);
  assert.ok(room.round.result!.won);
});
