'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Room } = require('../../server/game/Room');
const { PHASES, PLAYER_LIMITS } = require('../../server/config/constants');

function makeAvatar() {
  return { color: '#EF4444', icon: 'fox' };
}

test('Room enforces player limits (2 to 12) and migrates host on leave', () => {
  const room = new Room('TEST23');
  const p1 = room.addPlayer({ socketId: 's1', name: 'Alice', avatar: makeAvatar() }).player;
  assert.equal(room.startGame(p1.id).ok, false);

  const p2 = room.addPlayer({ socketId: 's2', name: 'Bob', avatar: makeAvatar() }).player;
  assert.equal(room.hostId, p1.id);

  for (let i = 3; i <= PLAYER_LIMITS.MAX; i++) {
    assert.equal(room.addPlayer({ socketId: `s${i}`, name: `P${i}`, avatar: makeAvatar() }).ok, true);
  }
  const overflow = room.addPlayer({ socketId: 's13', name: 'Extra', avatar: makeAvatar() });
  assert.equal(overflow.ok, false);
  assert.equal(overflow.code, 'ROOM_FULL');

  room.removePlayer(p1.id);
  assert.equal(room.hostId, p2.id);
  room.destroy();
});

test('Room runs state machine cleanly and never leaks currentWord in public state', () => {
  const events = [];
  const room = new Room('GAME23', {
    onWordChoices: (_r, _d, words) => events.push({ type: 'choices', words }),
    onWordAssigned: (_r, _d, word) => events.push({ type: 'assigned', word }),
    onTurnEnd: (_r, payload) => events.push({ type: 'turn_end', payload }),
  });

  const p1 = room.addPlayer({ socketId: 's1', name: 'Alice', avatar: makeAvatar() }).player;
  const p2 = room.addPlayer({ socketId: 's2', name: 'Bob', avatar: makeAvatar() }).player;

  assert.equal(room.startGame(p1.id).ok, true);
  assert.equal(room.phase, PHASES.WORD_SELECT);

  const pickedWord = room.wordChoices[0];
  assert.equal(room.selectWord(p2.id, 0).ok, false); // Not drawer
  assert.equal(room.selectWord(p1.id, 0).ok, true);
  assert.equal(room.phase, PHASES.DRAWING);

  const publicStateJson = JSON.stringify(room.toPublicState());
  assert.equal(publicStateJson.includes(pickedWord), false);

  // Drawer cannot guess
  assert.equal(room.evaluateChatMessage(p1.id, pickedWord).kind, 'drawer_blocked');

  // Guesser solves
  const guessRes = room.evaluateChatMessage(p2.id, pickedWord.toUpperCase());
  assert.equal(guessRes.kind, 'correct');
  assert.equal(guessRes.allGuessed, true);
  assert.ok(guessRes.points >= 100 && guessRes.points <= 500);

  room.endTurn('all_guessed');
  assert.equal(room.phase, PHASES.TURN_END);
  assert.ok(p1.score > 0);
  assert.ok(p2.score >= 100);

  room.destroy();
});

test('Room aborts cleanly to LOBBY if active match drops below 2 players', () => {
  const room = new Room('ABRT23');
  const p1 = room.addPlayer({ socketId: 's1', name: 'Alice', avatar: makeAvatar() }).player;
  const p2 = room.addPlayer({ socketId: 's2', name: 'Bob', avatar: makeAvatar() }).player;
  room.startGame(p1.id);
  room.selectWord(p1.id, 0);

  room.removePlayer(p2.id);
  assert.equal(room.phase, PHASES.LOBBY);
  assert.equal(room.currentWord, null);
  room.destroy();
});

test('Room groups stroke packets by strokeId so undo removes the whole gesture', () => {
  const room = new Room('DRAW23');
  const p1 = room.addPlayer({ socketId: 's1', name: 'Alice', avatar: makeAvatar() }).player;
  room.addPlayer({ socketId: 's2', name: 'Bob', avatar: makeAvatar() });
  room.startGame(p1.id);
  room.selectWord(p1.id, 0);

  room.appendStroke({ type: 'brush', strokeId: 'st1', color: '#111827', size: 6, points: [{ x: 0.1, y: 0.1 }] });
  room.appendStroke({ type: 'brush', strokeId: 'st1', color: '#111827', size: 6, points: [{ x: 0.2, y: 0.2 }] });
  room.appendFill({ type: 'fill', x: 0.5, y: 0.5, color: '#EF4444' });

  assert.equal(room.canvasHistory.length, 2);
  assert.equal(room.canvasHistory[0].points.length, 2);

  room.undoCanvas();
  assert.equal(room.canvasHistory.length, 1);
  room.undoCanvas();
  assert.equal(room.canvasHistory.length, 0);

  room.destroy();
});
