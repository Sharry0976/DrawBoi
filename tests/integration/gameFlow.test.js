'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { io: ioClient } = require('socket.io-client');
const { createAppServer } = require('../../server/index');

function onceEvent(socket, event, predicate = null) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, 5000);
    function handler(payload) {
      if (predicate && !predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }
    socket.on(event, handler);
  });
}

test('full multiplayer room, draw sync, undo, close-guess and anti-spoiler flow', async () => {
  const { server, io, roomManager } = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  // Health endpoint check
  const healthRes = await fetch(`${baseUrl}/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, 'ok');

  const c1 = ioClient(baseUrl, { transports: ['websocket'] });
  const c2 = ioClient(baseUrl, { transports: ['websocket'] });
  let c3 = null;

  try {
    await Promise.all([onceEvent(c1, 'connect'), onceEvent(c2, 'connect')]);

    // Create room
    c1.emit('room:create', { name: 'Alice', avatar: { color: '#EF4444', icon: 'fox' } });
    const joined1 = await onceEvent(c1, 'room:joined');
    assert.equal(joined1.code.length, 6);

    // Join room
    c2.emit('room:join', { code: joined1.code, name: 'Bob', avatar: { color: '#3B82F6', icon: 'cat' } });
    const joined2 = await onceEvent(c2, 'room:joined');
    assert.equal(joined2.roomState.players.length, 2);

    // Set predictable custom word
    const settingsUpdated = onceEvent(c2, 'room:state', (s) => s.settings.customWordsOnly === true);
    c1.emit('room:settings', { rounds: 2, drawTime: 60, maxHints: 1, customWords: 'banana, castle, robot', customWordsOnly: true });
    await settingsUpdated;

    // Start game
    const choicesPromise = onceEvent(c1, 'word:choices');
    c1.emit('game:start');
    const choices = await choicesPromise;
    assert.equal(choices.words.length, 3);

    // Pick word 0
    const assignedPromise = onceEvent(c1, 'word:assigned');
    const hintPromise = onceEvent(c2, 'word:hint');
    c1.emit('word:select', { wordIndex: 0 });
    const assigned = await assignedPromise;
    const hint = await hintPromise;
    assert.ok(assigned.word.length >= 3);
    assert.ok(hint.mask.includes('_'));

    // Draw stroke and verify live relay to c2
    const drawPromise = onceEvent(c2, 'draw:action');
    c1.emit('draw:stroke', {
      type: 'brush',
      strokeId: 'str_1',
      color: '#111827',
      size: 6,
      points: [{ x: 0.1, y: 0.2 }, { x: 0.4, y: 0.5 }],
      isStart: true,
      isEnd: true,
    });
    const relayed = await drawPromise;
    assert.equal(relayed.strokeId, 'str_1');

    // Late joiner c3 gets full canvasHistory + hint mask
    c3 = ioClient(baseUrl, { transports: ['websocket'] });
    await onceEvent(c3, 'connect');
    c3.emit('room:join', { code: joined1.code, name: 'Cara', avatar: { color: '#22C55E', icon: 'frog' } });
    const joined3 = await onceEvent(c3, 'room:joined');
    assert.equal(joined3.canvasHistory.length, 1);
    assert.ok(joined3.mask.includes('_'));

    // Undo clears the stroke for everyone
    const syncPromise = onceEvent(c2, 'draw:sync');
    c1.emit('draw:undo');
    const synced = await syncPromise;
    assert.equal(synced.canvasHistory.length, 0);

    // Close guess stays private to c2
    const closePromise = onceEvent(c2, 'chat:message', (m) => m.kind === 'close');
    const leakedMessages = [];
    const leakWatcher = (m) => {
      if (m.kind === 'chat') leakedMessages.push(m);
    };
    c1.on('chat:message', leakWatcher);
    c3.on('chat:message', leakWatcher);

    const tweaked = `${assigned.word.slice(0, -1)}${assigned.word.endsWith('z') ? 'a' : 'z'}`;
    c2.emit('chat:guess', { text: tweaked });
    const closeMsg = await closePromise;
    assert.equal(closeMsg.kind, 'close');

    // Allow a tick to confirm the close guess was not echoed publicly
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(leakedMessages.length, 0);
    c1.off('chat:message', leakWatcher);
    c3.off('chat:message', leakWatcher);

    // Correct guesses from both c2 & c3 end the turn immediately
    const turnEndPromise = onceEvent(c1, 'turn:end');
    c2.emit('chat:guess', { text: assigned.word });
    c3.emit('chat:guess', { text: assigned.word });
    const turnEnd = await turnEndPromise;
    assert.equal(turnEnd.word, assigned.word);
    assert.equal(turnEnd.reason, 'all_guessed');
  } finally {
    c1.disconnect();
    c2.disconnect();
    if (c3) c3.disconnect();
    roomManager.destroyAll();
    io.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
