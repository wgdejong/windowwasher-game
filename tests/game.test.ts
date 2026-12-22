import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT, newState, NO_INPUT, RADIUS, step, TICK_RATE } from '../shared/movement.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { CENTER, colliders, EDGE, FACADE_Z, spawnPoint, turn } from '../shared/street.ts';
import { Room } from '../server/room.ts';

const go = (mx: number, mz: number, run = false, jump = false) => ({ mx, mz, run, jump });

test('you cannot walk through a wall', () => {
  const s = newState(-15.5, 6.5);
  for (let i = 0; i < 90; i++) step(s, go(0, 1, true));
  assert.ok(Math.abs(s.z - (FACADE_Z - RADIUS)) < 0.001, `z = ${s.z}`);
});

test('a hedge stops you, but you can jump over it', () => {
  const walk = newState(-13.5, 7.5), jump = newState(-13.5, 7.5);
  for (let i = 0; i < 60; i++) { step(walk, go(1, 0, true)); step(jump, go(1, 0, true, true)); }
  assert.ok(walk.x < -12.5, `walking: ${walk.x}`);
  assert.ok(jump.x > -11.5, `jumping: ${jump.x}`);
});

test('walking diagonally or oversized input is not faster', () => {
  const s = newState(-20, 0);
  for (let i = 0; i < TICK_RATE; i++) step(s, go(50, 0, true));
  assert.ok(Math.abs(s.x + 20 - 6.2) < 0.01, `distance: ${s.x + 20}`);
});

test('walking around at random and being pushed never ends inside a wall or outside the world', () => {
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let run = 0; run < 40; run++) {
    const start = run % 2 ? spawnPoint(run % 6) : turn(run / 2 % 4, 0, run % 4 ? 0 : 20), s = newState(start.x, start.z);
    let input = NO_INPUT;
    for (let i = 0; i < 1500; i++) {
      if (i % 20 === 0) input = go(rnd() * 2 - 1, rnd() * 2 - 1, rnd() > 0.3, rnd() > 0.6);
      if (i % 97 === 0) { s.kx = (rnd() - 0.5) * 22; s.kz = (rnd() - 0.5) * 22; s.vy = 4; }
      step(s, input);
      assert.ok(Math.abs(s.x - CENTER.x) <= EDGE && Math.abs(s.z - CENTER.z) <= EDGE && s.y >= 0);
      const inside = colliders.find((b) => s.y < b.h - 0.06 && s.x > b.minX + 0.01 && s.x < b.maxX - 0.01 && s.z > b.minZ + 0.01 && s.z < b.maxZ - 0.01);
      assert.equal(inside, undefined, `inside an obstacle at ${s.x}, ${s.y}, ${s.z}`);
    }
  }
});

function roomWith(n: number) {
  const room = new Room();
  const msgs: ServerMsg[] = [];
  const players = Array.from({ length: n }, (_, i) => room.join(`P${i}`, i, (m) => { if (i === 0) msgs.push(m); }));
  return { room, msgs, players };
}

test('pushing knocks over someone in front of you, not behind you, and not twice in a row', () => {
  const { room, msgs, players: [a, b, c] } = roomWith(3);
  Object.assign(a!.state, { x: -20, z: 0, yaw: Math.PI / 2 });
  Object.assign(b!.state, { x: -19, z: 0 });
  Object.assign(c!.state, { x: -21, z: 0 });
  room.push(a!);
  room.push(a!);
  const pushes = msgs.filter((m) => m.t === 'push');
  assert.deepEqual(pushes, [{ t: 'push', by: a!.id, hit: [b!.id] }]);
  for (let i = 0; i < 60; i++) room.tick();
  assert.ok(b!.state.x > -18, `pushed away to ${b!.state.x}`);
  assert.equal(b!.state.stun, 0);
  assert.equal(c!.state.x, -21);
});

test('sending extra messages does not make you faster', () => {
  const { room, players: [p] } = roomWith(1);
  Object.assign(p!.state, { x: -20, z: 0 });
  let seq = 0;
  for (let t = 0; t < TICK_RATE * 3; t++) {
    for (let i = 0; i < 4; i++) room.input(p!, ++seq, go(1, 0, true));
    room.tick();
  }
  const normal = 6.2 * 3;
  assert.ok(p!.state.x + 20 < normal * 1.08 + 6.2 * DT * 4, `distance ${p!.state.x + 20}`);
});
