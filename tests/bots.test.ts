import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_PLAYERS } from '../shared/protocol.ts';
import { panes } from '../shared/street.ts';
import { Room } from '../server/room.ts';

const human = (room: Room, name = 'Mens') => room.join(name, 0, () => {});
const ticks = (room: Room, n: number) => { for (let i = 0; i < n; i++) room.tick(); };

for (const bots of [1, 3]) {
  test(`${bots} computerspeler(s) krijgen de hele straat schoon, boven en beneden, ook met tegenslag`, () => {
    const room = new Room();
    Object.assign(room.settings, { minutes: 30, bots });
    const p = human(room);
    ticks(room, 5);
    assert.equal(room.bots.list.length, bots);
    room.beginRound();
    const cells = room.round.cells;
    assert.ok(cells.some((c, i) => c && panes[i]!.ground) && cells.some((c, i) => c && !panes[i]!.ground));
    ticks(room, 30 * 60 * 30 + 2);
    const result = room.round.result!;
    assert.ok(result.won, `${result.percent}%`);
    assert.equal(result.rows.find((r) => r.name === p.name)!.soap, 0, 'de mens deed niets');
    assert.ok(result.rows.filter((r) => r.soap > 0 && r.wipe > 0).length === bots);
  });
}

test('computerspelers zijn er alleen als er een mens is', () => {
  const room = new Room();
  room.settings.bots = 2;
  ticks(room, 5);
  assert.equal(room.players.size, 0);
  assert.equal(room.beginRound(), false);
  const p = human(room);
  ticks(room, 5);
  assert.equal(room.players.size, 3);
  room.beginRound();
  room.leave(p);
  assert.equal(room.players.size, 0);
  assert.ok(!room.round.playing);
});

test('computerspelers maken plaats voor vrienden en het aantal is meteen aan te passen', () => {
  const room = new Room();
  room.settings.bots = 3;
  for (let i = 0; i < MAX_PLAYERS; i++) {
    assert.ok(!room.full);
    human(room, `P${i}`);
    ticks(room, 3);
    assert.equal(room.players.size, Math.min(MAX_PLAYERS, i + 1 + 3));
  }
  assert.ok(room.full);
  assert.equal(room.humans, MAX_PLAYERS);
  assert.equal(new Set([...room.players.values()].map((p) => p.slot)).size, MAX_PLAYERS);
  room.leave([...room.players.values()][0]!);
  ticks(room, 3);
  assert.equal(room.bots.list.length, 1);
  room.settings.bots = 0;
  ticks(room, 3);
  assert.equal(room.bots.list.length, 0);
});
