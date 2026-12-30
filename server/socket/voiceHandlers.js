'use strict';

const { VOICE_CONFIG } = require('../config/constants');
const { DEFAULT_STUN_SERVERS } = require('../utils/iceServers');

function isValidSdp(sdp, expectedType) {
  if (!sdp || typeof sdp !== 'object') return false;
  if (sdp.type !== expectedType) return false;
  if (typeof sdp.sdp !== 'string' || sdp.sdp.length === 0 || sdp.sdp.length > VOICE_CONFIG.MAX_SDP_LENGTH) {
    return false;
  }
  return true;
}

function isValidCandidate(candidate) {
  if (!candidate || typeof candidate !== 'object') return false;
  if (typeof candidate.candidate !== 'string' || candidate.candidate.length > VOICE_CONFIG.MAX_CANDIDATE_LENGTH) {
    return false;
  }
  return true;
}

function registerVoiceHandlers(io, socket, roomManager, allowVoiceEvent, getIceConfig) {
  function getRoomAndPlayer() {
    const { roomCode, playerId } = socket.data;
    if (!roomCode || !playerId) return { room: null, player: null };
    const room = roomManager.getRoom(roomCode);
    if (!room) return { room: null, player: null };
    const player = room.getPlayer(playerId);
    if (!player) return { room: null, player: null };
    return { room, player };
  }

  function getValidatedPeerPair(targetPlayerId) {
    if (typeof targetPlayerId !== 'string' || !targetPlayerId) return null;
    const { room, player } = getRoomAndPlayer();
    if (!room || !player || !player.voiceJoined) return null;
    if (targetPlayerId === player.id) return null;
    const target = room.getPlayer(targetPlayerId);
    if (!target || !target.voiceJoined) return null;
    return { room, sender: player, target };
  }

  function leaveVoice() {
    const { room, player } = getRoomAndPlayer();
    if (!room || !player || !player.voiceJoined) return;

    player.voiceJoined = false;
    player.voiceMuted = true;
    socket.to(room.code).emit('voice:peer_left', { playerId: player.id });
    io.to(room.code).emit('room:state', room.toPublicState());
  }

  // Deliver ICE/TURN credentials only to sockets inside an active room (never publicly over HTTP).
  socket.on('voice:get_ice', async (ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (!allowVoiceEvent()) {
      respond({ ok: false, error: 'Rate limited.' });
      return;
    }
    const { room, player } = getRoomAndPlayer();
    if (!room || !player) {
      respond({ ok: false, error: 'Join a room first.' });
      return;
    }

    if (typeof getIceConfig !== 'function') {
      respond({
        ok: true,
        iceServers: DEFAULT_STUN_SERVERS,
        iceTransportPolicy: 'all',
        turnConfigured: false,
        encryptedTurnAvailable: false,
        provider: 'stun-default',
      });
      return;
    }

    try {
      const cfg = await getIceConfig();
      respond({ ok: true, ...cfg });
    } catch {
      respond({
        ok: true,
        iceServers: DEFAULT_STUN_SERVERS,
        iceTransportPolicy: 'all',
        turnConfigured: false,
        encryptedTurnAvailable: false,
        provider: 'stun-default',
      });
    }
  });

  socket.on('voice:join', (data = {}) => {
    const { room, player } = getRoomAndPlayer();
    if (!room || !player) return;

    const muted = Boolean(data.muted);
    const listenOnly = Boolean(data.listenOnly);

    const existingPeers = [];
    for (const p of room.players.values()) {
      if (p.id !== player.id && p.voiceJoined) {
        existingPeers.push({ playerId: p.id, muted: p.voiceMuted });
      }
    }

    player.voiceJoined = true;
    player.voiceMuted = listenOnly ? true : muted;

    console.log(`[voice] ${player.name} joined voice in ${room.code} (listenOnly=${listenOnly}, peers=${existingPeers.length})`);

    // Tell the newcomer which voice peers to initiate WebRTC offers toward.
    socket.emit('voice:peers', { peers: existingPeers });

    // Notify everyone else in the room.
    socket.to(room.code).emit('voice:peer_joined', {
      playerId: player.id,
      muted: player.voiceMuted,
    });
    io.to(room.code).emit('room:state', room.toPublicState());
  });

  socket.on('voice:leave', () => {
    leaveVoice();
  });

  socket.on('voice:mute', (data = {}) => {
    const { room, player } = getRoomAndPlayer();
    if (!room || !player || !player.voiceJoined) return;

    player.voiceMuted = Boolean(data.muted);
    socket.to(room.code).emit('voice:peer_muted', {
      playerId: player.id,
      muted: player.voiceMuted,
    });
    io.to(room.code).emit('room:state', room.toPublicState());
  });

  socket.on('voice:offer', (data = {}) => {
    if (!allowVoiceEvent()) return;
    const pair = getValidatedPeerPair(data.targetPlayerId);
    if (!pair) return;
    if (!isValidSdp(data.sdp, 'offer')) return;

    io.to(pair.target.socketId).emit('voice:offer', {
      fromPlayerId: pair.sender.id,
      sdp: { type: 'offer', sdp: data.sdp.sdp },
    });
  });

  socket.on('voice:answer', (data = {}) => {
    if (!allowVoiceEvent()) return;
    const pair = getValidatedPeerPair(data.targetPlayerId);
    if (!pair) return;
    if (!isValidSdp(data.sdp, 'answer')) return;

    io.to(pair.target.socketId).emit('voice:answer', {
      fromPlayerId: pair.sender.id,
      sdp: { type: 'answer', sdp: data.sdp.sdp },
    });
  });

  socket.on('voice:ice', (data = {}) => {
    if (!allowVoiceEvent()) return;
    const pair = getValidatedPeerPair(data.targetPlayerId);
    if (!pair) return;
    if (!isValidCandidate(data.candidate) || !data.candidate.candidate) return;

    const candidateOut = {
      candidate: data.candidate.candidate,
      sdpMid: typeof data.candidate.sdpMid === 'string' ? data.candidate.sdpMid : null,
      sdpMLineIndex: Number.isInteger(data.candidate.sdpMLineIndex)
        ? data.candidate.sdpMLineIndex
        : null,
    };
    if (typeof data.candidate.usernameFragment === 'string') {
      candidateOut.usernameFragment = data.candidate.usernameFragment;
    }

    io.to(pair.target.socketId).emit('voice:ice', {
      fromPlayerId: pair.sender.id,
      candidate: candidateOut,
    });
  });

  return { leaveVoice };
}

module.exports = { registerVoiceHandlers };
