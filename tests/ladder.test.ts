import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLIMB_TOP, ladderCount, ladderFoot, upperPaneAt } from '../shared/ladder.ts';
import { NO_INPUT, RADIUS } from '../shared/movement.ts';
import { colliders, inFront, panes, type Pane } from '../shared/street.ts';
import { Room, type Player } from '../server/room.ts';

function setup(n: number) {
  const room = new Room();
  const players = Array.from({ length: n }, (_, i) => room.join(`P${i}`, i, () => {}));
  room.beginRound();
  return { room, players };
}
const at = (p: Player, x: number, z: number, yaw = 0) => Object.assign(p.state, { x, y: 0, z, yaw, vy: 0, kx: 0, kz: 0, stun: 0 });
let seq = 0;
function hold(room: Room, p: Player, ticks: number, mx: number, mz: number, jump = false) {
  for (let i = 0; i < ticks; i++) { room.input(p, ++seq, { mx, mz, run: false, jump }); room.tick(); }
}
const upperDirty = (room: Room) => panes.find((p) => !p.ground && room.round.cells[p.index])!;
/** Omhoog (of omlaag) op de ladder onder dit raam. */
const up = (w: Pane, k = 1): [number, number] => [Math.sin(w.yaw) * k, Math.cos(w.yaw) * k];
function placeAt(room: Room, p: Player, w: Pane) {
  at(p, room.ladders[0]!.x, room.ladders[0]!.z);
  room.ladder(p, 'take');
  const f = ladderFoot(w);
  at(p, f.x, f.z);
  room.ladder(p, 'place');
}

test('onder elk bovenraam past een ladder en kun je staan', () => {
  for (const p of panes.filter((q) => !q.ground)) {
    const f = ladderFoot(p);
    assert.equal(upperPaneAt(f.x, 0, f.z), p);
    assert.ok(!colliders.some((b) => f.x > b.minX - RADIUS && f.x < b.maxX + RADIUS && f.z > b.minZ - RADIUS && f.z < b.maxZ + RADIUS), `raam ${p.index}`);
  }
  for (let n = 2; n <= 6; n++) assert.ok(ladderCount(n) < n);
  assert.equal(ladderCount(1), 1);
});

test('ladder pakken, dragen, neerzetten, beklimmen, zemen en weer afdalen', () => {
  const { room, players: [p] } = setup(1);
  const w = upperDirty(room);
  room.wash(p!, w.index);
  assert.equal(p!.wash, -1, 'zonder ladder kom je er niet bij');
  placeAt(room, p!, w);
  assert.deepEqual([room.ladders[0]!.by, room.ladders[0]!.pane, p!.state.carry], [0, w.index, false]);

  room.ladder(p!, 'climb');
  assert.equal(p!.state.ladder, w.index);
  room.wash(p!, w.index);
  assert.equal(p!.wash, -1, 'onderaan de ladder kun je nog niet zemen');
  hold(room, p!, 60, ...up(w));
  assert.equal(p!.state.y, CLIMB_TOP);
  room.wash(p!, w.index);
  assert.equal(p!.wash, w.index);
  const before = room.round.left;
  room.wipe(p!, 1, w.index, 0, [0.5, 0.5, 1, 0.5]);
  assert.ok(room.round.left < before);

  room.wash(p!, -1);
  hold(room, p!, 60, ...up(w, -1));
  assert.deepEqual([p!.state.ladder, p!.state.y], [-1, 0]);
});

test('loslaten laat je vallen tot op de grond', () => {
  const { room, players: [p] } = setup(1);
  const w = upperDirty(room);
  placeAt(room, p!, w);
  room.ladder(p!, 'climb');
  hold(room, p!, 60, ...up(w));
  hold(room, p!, 1, 0, 0, true);
  assert.equal(p!.state.ladder, -1);
  hold(room, p!, 30, 0, 0);
  assert.equal(p!.state.y, 0);
});

test('een ladder is voor één: niet samen klimmen en niet onder iemand weghalen', () => {
  const { room, players: [a, b] } = setup(2);
  const w = upperDirty(room);
  placeAt(room, a!, w);
  room.ladder(a!, 'climb');
  at(b!, ladderFoot(w).x, ladderFoot(w).z);
  room.ladder(b!, 'climb');
  room.ladder(b!, 'take');
  assert.deepEqual([b!.state.ladder, b!.state.carry, room.ladders[0]!.pane], [-1, false, w.index]);
});

test('van onderaf duwen schudt iemand van de ladder en hij blijft niet in de gevel hangen', () => {
  const { room, players: [a, b] } = setup(2);
  const w = upperDirty(room);
  placeAt(room, a!, w);
  room.ladder(a!, 'climb');
  hold(room, a!, 60, ...up(w));
  room.wash(a!, w.index);
  const below = inFront(w, 0, 1.9);
  at(b!, below.x, below.z, w.yaw);
  room.push(b!);
  assert.deepEqual([a!.state.ladder, a!.wash, a!.water], [-1, -1, 0.5]);
  for (let i = 0; i < 90; i++) room.tick();
  assert.equal(a!.state.y, 0);
  assert.equal(a!.state.stun, 0);
});

test('snel draaien met een ladder maait anderen omver, rustig lopen niet', () => {
  const { room, players: [a, b] } = setup(2);
  at(a!, room.ladders[0]!.x, room.ladders[0]!.z);
  room.ladder(a!, 'take');
  at(a!, -20, 0, 0);
  at(b!, -18.6, 0);
  a!.lastYaw = 0;
  hold(room, a!, 5, 0, 1);
  assert.equal(b!.state.stun, 0, 'rechtdoor lopen');
  at(a!, -20, 0, 0);
  hold(room, a!, 5, 1, 0);
  assert.ok(b!.state.stun > 0, 'draaien');
});

test('een drager laat de ladder vallen als hij wordt geduwd of weggaat', () => {
  const { room, players: [a, b] } = setup(2);
  at(a!, room.ladders[0]!.x, room.ladders[0]!.z);
  room.ladder(a!, 'take');
  at(a!, -20, 0);
  at(b!, -21, 0, Math.PI / 2);
  room.push(b!);
  assert.deepEqual([room.ladders[0]!.by, room.ladders[0]!.x, a!.state.carry], [0, -20, false]);

  at(b!, -20, 0);
  room.ladder(b!, 'take');
  assert.equal(room.ladders[0]!.by, b!.id);
  room.leave(b!);
  assert.equal(room.ladders[0]!.by, 0);
});

test('met een ladder kun je niet rennen, en een ronde opnieuw starten zet alles terug', () => {
  const { room, players: [p] } = setup(1);
  at(p!, room.ladders[0]!.x, room.ladders[0]!.z);
  room.ladder(p!, 'take');
  at(p!, -20, 0);
  for (let i = 0; i < 30; i++) { room.input(p!, ++seq, { mx: 1, mz: 0, run: true, jump: true }); room.tick(); }
  assert.ok(p!.state.x < -16 && p!.state.y === 0);
  room.beginRound();
  assert.deepEqual([p!.state.carry, room.ladders[0]!.by], [false, 0]);
  room.tick();
  assert.ok(NO_INPUT.mx === 0);
});
