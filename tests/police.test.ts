import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLIMB_TOP, climbZ } from '../shared/ladder.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { HELD, JAIL, REPAIR, SENTENCE, stoneNear, stonePiles, throwStone } from '../shared/stone.ts';
import { BOUNDS, colliders, FACADE_Z, panes, taps, type Pane } from '../shared/street.ts';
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
/** Kijkhoek waarmee je dit raam raakt vanaf een plek ervoor. */
function aim(w: Pane) {
  const x = w.x, z = w.side * (FACADE_Z - 4), yaw = w.side > 0 ? 0 : Math.PI;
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

test('elk raam is te raken en bij elk hoopje stenen kun je komen', () => {
  for (const w of panes) assert.ok(aim(w), `raam ${w.index}`);
  for (const s of stonePiles) {
    assert.ok(Math.abs(s.x) < BOUNDS.x && Math.abs(s.z) < BOUNDS.z);
    assert.ok(!colliders.some((b) => s.x > b.minX - 0.35 && s.x < b.maxX + 0.35 && s.z > b.minZ - 0.35 && s.z < b.maxZ + 0.35));
  }
  assert.equal(throwStone(0, 0, 0, Math.PI / 2, 0.22).hit, 'ground');
});

test('je pakt alleen een steen bij een hoopje en gooit hem één keer', () => {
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
  assert.deepEqual(events(msgs), [], 'mis is geen misdaad');
});

test('ruit kapot: politie komt, pakt je op, tien seconden cel en weer vrij; de ruit wordt gemaakt', () => {
  const { room, msgs, p } = setup();
  const w = panes[7]!;
  smash(room, p, w);
  assert.ok(run(room, 3, () => room.police.broken.has(w.index)));
  assert.ok(run(room, 30, () => p.state.held === HELD.led));
  for (const f of [() => room.push(p), () => room.use(p), () => room.ladder(p, 'take')]) f();
  assert.ok(run(room, 12, () => p.state.held === HELD.car));
  assert.ok(run(room, 12, () => p.state.held === HELD.cell));
  const t0 = room.time;
  // Uitbreken lukt niet.
  let seq = 0;
  assert.ok(run(room, 12, () => {
    if (p.state.held !== HELD.cell) return true;
    assert.ok(Math.abs(p.state.x - JAIL.x) <= JAIL.half && Math.abs(p.state.z - JAIL.z) <= JAIL.half);
    room.input(p, ++seq, { mx: 1, mz: 1, run: true, jump: true });
    return false;
  }));
  assert.ok(Math.abs(room.time - t0 - SENTENCE) < 0.1);
  assert.equal(p.state.held, HELD.free);
  assert.ok(Math.abs(p.state.x) < BOUNDS.x && Math.abs(p.state.z) < 3);
  assert.deepEqual(events(msgs), ['come', 'arrest', 'drive', 'jail', 'free']);
  run(room, REPAIR);
  assert.equal(room.police.broken.size, 0);
  assert.deepEqual(msgs.filter((m) => m.t === 'broken').at(-1), { t: 'broken', l: [] });
  run(room, 5);
  assert.equal(room.police.car, null);
});

test('je kunt je nergens verstoppen: op een ladder, op een auto, in elke tuin', () => {
  const upper = panes.filter((w) => !w.ground);
  const spots: Partial<Player['state']>[] = [
    ...panes.filter((w) => w.ground).map((w) => ({ x: w.x, z: w.side * (FACADE_Z - 0.9) })), ...taps.map((t) => ({ x: t.x, z: t.side * (FACADE_Z - 0.8) })),
    ...upper.slice(0, 4).map((w) => ({ x: w.x, y: CLIMB_TOP, z: climbZ(w, CLIMB_TOP), ladder: w.index })),
    { x: 0, y: 2.3, z: -2.3 }, { x: 24, y: 1.35, z: 2.4 }, { x: 38, z: 15 }, { x: -38, z: -15 }, { x: 0, z: 0 },
  ];
  for (const spot of spots) {
    const { room, p } = setup();
    smash(room, p, panes[0]!);
    assert.ok(run(room, 34, () => { if (!p.state.held) Object.assign(p.state, spot); return p.state.held === HELD.led; }), JSON.stringify(spot));
    assert.equal(p.state.ladder, -1);
    assert.ok(run(room, 25, () => p.state.held === HELD.cell), `niet in de cel vanaf ${JSON.stringify(spot)}`);
  }
});

test('twee daders worden na elkaar opgehaald en weglopen uit het spel laat niets hangen', () => {
  const { room, players: [a, b] } = setup(2);
  smash(room, a!, panes[0]!);
  smash(room, b!, panes[30]!);
  const seen = new Set<number>();
  assert.ok(run(room, 150, () => { for (const q of [a!, b!]) if (q.state.held === HELD.cell) seen.add(q.id); return seen.size === 2 && !a!.state.held && !b!.state.held; }));
  for (const phase of [HELD.free, HELD.led, HELD.car, HELD.cell]) {
    const c = setup(2);
    smash(c.room, c.p, panes[0]!);
    assert.ok(run(c.room, 60, () => c.p.state.held === phase && (phase > 0 || !!c.room.police.car)));
    c.room.leave(c.p);
    assert.ok(run(c.room, 15, () => !c.room.police.car && !c.room.police.cop), `blijft hangen in fase ${phase}`);
  }
});

test('een kapot raam kun je niet zemen, en een ronde met computerspelers komt toch af', () => {
  const { room, p } = setup();
  Object.assign(room.settings, { minutes: 30, bots: 2 });
  run(room, 0.2);
  room.beginRound();
  const w = panes.find((q) => q.ground && room.round.cells[q.index])!;
  smash(room, p, w);
  assert.ok(run(room, 3, () => room.police.broken.has(w.index)));
  Object.assign(p.state, { x: w.x, z: w.side * (FACADE_Z - 1) });
  room.wash(p, w.index);
  assert.equal(p.wash, -1);
  run(room, 30 * 60 + 1, () => !room.round.playing);
  assert.ok(room.round.result!.won);
});
