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

test('WebRTC voice signaling relays within room, isolates rooms, and cleans up on leave', async () => {
  const { server, io, roomManager } = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const a1 = ioClient(baseUrl, { transports: ['websocket'] });
  const a2 = ioClient(baseUrl, { transports: ['websocket'] });
  const b1 = ioClient(baseUrl, { transports: ['websocket'] });

  try {
    await Promise.all([
      onceEvent(a1, 'connect'),
      onceEvent(a2, 'connect'),
      onceEvent(b1, 'connect'),
    ]);

    // Public HTTP /api/ice-servers must NOT expose credentials (returns 404)
    const publicIceRes = await fetch(`${baseUrl}/api/ice-servers`);
    assert.equal(publicIceRes.status, 404);

    // Requesting ICE config outside a room must be denied
    const outsideIce = await new Promise((resolve) => a1.emit('voice:get_ice', resolve));
    assert.equal(outsideIce.ok, false);
    assert.equal(outsideIce.iceServers, undefined);

    // Room A: a1 + a2
    a1.emit('room:create', { name: 'Alice', avatar: { color: '#EF4444', icon: 'fox' } });
    const joinedA1 = await onceEvent(a1, 'room:joined');
    assert.equal(typeof joinedA1.voiceStatus?.turnConfigured, 'boolean');
    assert.equal(joinedA1.voiceStatus?.iceServers, undefined);

    // Requesting ICE config inside a room succeeds
    const insideIce = await new Promise((resolve) => a1.emit('voice:get_ice', resolve));
    assert.equal(insideIce.ok, true);
    assert.ok(Array.isArray(insideIce.iceServers));

    a2.emit('room:join', { code: joinedA1.code, name: 'Bob', avatar: { color: '#3B82F6', icon: 'cat' } });
    const joinedA2 = await onceEvent(a2, 'room:joined');

    // Room B: b1 (separate room for isolation test)
    b1.emit('room:create', { name: 'Eve', avatar: { color: '#22C55E', icon: 'owl' } });
    await onceEvent(b1, 'room:joined');

    // a1 joins voice first
    const peersA1Promise = onceEvent(a1, 'voice:peers');
    a1.emit('voice:join', { muted: false });
    const peersA1 = await peersA1Promise;
    assert.deepEqual(peersA1.peers, []);

    // a2 joins voice -> receives a1 in voice:peers, a1 receives voice:peer_joined
    const peersA2Promise = onceEvent(a2, 'voice:peers');
    const peerJoinedPromise = onceEvent(a1, 'voice:peer_joined');
    a2.emit('voice:join', { muted: false });
    const peersA2 = await peersA2Promise;
    const peerJoined = await peerJoinedPromise;
    assert.equal(peersA2.peers.length, 1);
    assert.equal(peersA2.peers[0].playerId, joinedA1.playerId);
    assert.equal(peerJoined.playerId, joinedA2.playerId);

    // b1 joins voice in Room B
    b1.emit('voice:join', { muted: false });
    await onceEvent(b1, 'voice:peers');

    // Same-room offer/answer/ICE relay
    const offerPromise = onceEvent(a1, 'voice:offer');
    a2.emit('voice:offer', {
      targetPlayerId: joinedA1.playerId,
      sdp: { type: 'offer', sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n' },
    });
    const relayedOffer = await offerPromise;
    assert.equal(relayedOffer.fromPlayerId, joinedA2.playerId);
    assert.equal(relayedOffer.sdp.type, 'offer');

    const answerPromise = onceEvent(a2, 'voice:answer');
    a1.emit('voice:answer', {
      targetPlayerId: joinedA2.playerId,
      sdp: { type: 'answer', sdp: 'v=0\r\no=- 456 2 IN IP4 127.0.0.1\r\n' },
    });
    const relayedAnswer = await answerPromise;
    assert.equal(relayedAnswer.fromPlayerId, joinedA1.playerId);
    assert.equal(relayedAnswer.sdp.type, 'answer');

    const icePromise = onceEvent(a1, 'voice:ice');
    a2.emit('voice:ice', {
      targetPlayerId: joinedA1.playerId,
      candidate: { candidate: 'candidate:1 1 UDP 2122260223 127.0.0.1 50000 typ host', sdpMid: '0', sdpMLineIndex: 0 },
    });
    const relayedIce = await icePromise;
    assert.equal(relayedIce.fromPlayerId, joinedA2.playerId);
    assert.equal(relayedIce.candidate.sdpMid, '0');

    // Cross-room signaling must be dropped silently
    let crossRoomLeak = false;
    a1.on('voice:offer', () => { crossRoomLeak = true; });
    b1.emit('voice:offer', {
      targetPlayerId: joinedA1.playerId,
      sdp: { type: 'offer', sdp: 'v=0\r\ninvalid-cross-room\r\n' },
    });
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(crossRoomLeak, false);

    // Mute state broadcast
    const mutePromise = onceEvent(a1, 'voice:peer_muted');
    a2.emit('voice:mute', { muted: true });
    const mutedEvent = await mutePromise;
    assert.equal(mutedEvent.playerId, joinedA2.playerId);
    assert.equal(mutedEvent.muted, true);

    // Leaving room auto-emits voice:peer_left
    const peerLeftPromise = onceEvent(a1, 'voice:peer_left');
    a2.emit('room:leave');
    const peerLeft = await peerLeftPromise;
    assert.equal(peerLeft.playerId, joinedA2.playerId);
  } finally {
    a1.disconnect();
    a2.disconnect();
    b1.disconnect();
    roomManager.destroyAll();
    io.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
