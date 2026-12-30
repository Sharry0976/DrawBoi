'use strict';

const {
  validatePlayerName,
  validateAvatar,
  validateRoomCode,
} = require('../utils/validators');
const { PHASES } = require('../config/constants');

function registerLobbyHandlers(io, socket, roomManager, getIceConfig) {
  function emitError(code, message) {
    socket.emit('error:notice', { code, message });
  }

  function leaveCurrentRoom() {
    const { roomCode, playerId } = socket.data;
    if (!roomCode || !playerId) return;

    const room = roomManager.getRoom(roomCode);
    const leavingPlayer = room ? room.getPlayer(playerId) : null;
    if (leavingPlayer && leavingPlayer.voiceJoined) {
      leavingPlayer.voiceJoined = false;
      leavingPlayer.voiceMuted = true;
      socket.to(roomCode).emit('voice:peer_left', { playerId });
    }

    socket.leave(roomCode);
    socket.data.roomCode = null;
    socket.data.playerId = null;

    if (!room) return;

    const { becameEmpty } = room.removePlayer(playerId);
    if (becameEmpty) {
      roomManager.scheduleCleanup(roomCode);
    }
  }

  async function attachToRoom(room, player) {
    socket.data.roomCode = room.code;
    socket.data.playerId = player.id;
    socket.join(room.code);
    roomManager.cancelCleanup(room.code);

    // Non-secret relay status only (no TURN URLs/credentials sent until Join Voice).
    let voiceStatus = { turnConfigured: false, encryptedTurnAvailable: false, provider: 'stun-default' };
    if (typeof getIceConfig === 'function') {
      try {
        const cfg = await getIceConfig();
        voiceStatus = {
          turnConfigured: Boolean(cfg.turnConfigured),
          encryptedTurnAvailable: Boolean(cfg.encryptedTurnAvailable),
          provider: String(cfg.provider || 'stun-default'),
        };
      } catch {
        // Keep safe defaults
      }
    }

    const payload = {
      code: room.code,
      playerId: player.id,
      roomState: room.toPublicState(),
      canvasHistory: room.phase === PHASES.DRAWING ? room.canvasHistory : [],
      mask: room.phase === PHASES.DRAWING ? room.getHintMask() : '',
      voiceStatus,
    };
    socket.emit('room:joined', payload);
  }

  socket.on('room:create', (data = {}) => {
    const nameCheck = validatePlayerName(data.name);
    if (!nameCheck.ok) return emitError('INVALID_NAME', nameCheck.error);

    leaveCurrentRoom();

    const room = roomManager.createRoom();
    const avatar = validateAvatar(data.avatar);
    const result = room.addPlayer({
      socketId: socket.id,
      name: nameCheck.value,
      avatar,
    });

    if (!result.ok) return emitError(result.code, result.message);
    attachToRoom(room, result.player);
  });

  socket.on('room:join', (data = {}) => {
    const codeCheck = validateRoomCode(data.code);
    if (!codeCheck.ok) return emitError('INVALID_CODE', codeCheck.error);

    const nameCheck = validatePlayerName(data.name);
    if (!nameCheck.ok) return emitError('INVALID_NAME', nameCheck.error);

    const room = roomManager.getRoom(codeCheck.value);
    if (!room) return emitError('NOT_FOUND', `Room "${codeCheck.value}" was not found.`);

    leaveCurrentRoom();

    const avatar = validateAvatar(data.avatar);
    const result = room.addPlayer({
      socketId: socket.id,
      name: nameCheck.value,
      avatar,
    });

    if (!result.ok) return emitError(result.code, result.message);
    attachToRoom(room, result.player);

    io.to(room.code).emit('chat:message', {
      playerId: null,
      name: 'System',
      text: `${result.player.name} joined the room.`,
      kind: 'system',
    });
  });

  socket.on('room:leave', () => {
    const { roomCode, playerId } = socket.data;
    const room = roomCode ? roomManager.getRoom(roomCode) : null;
    const player = room && playerId ? room.getPlayer(playerId) : null;
    const name = player ? player.name : null;

    leaveCurrentRoom();

    if (room && name && room.playerCount > 0) {
      io.to(room.code).emit('chat:message', {
        playerId: null,
        name: 'System',
        text: `${name} left the room.`,
        kind: 'system',
      });
    }
    socket.emit('room:left');
  });

  socket.on('room:settings', (data = {}) => {
    const room = socket.data.roomCode ? roomManager.getRoom(socket.data.roomCode) : null;
    if (!room) return emitError('NOT_IN_ROOM', 'You are not in a room.');

    const res = room.updateSettings(socket.data.playerId, data);
    if (!res.ok) return emitError(res.code, res.message);
  });

  socket.on('game:start', () => {
    const room = socket.data.roomCode ? roomManager.getRoom(socket.data.roomCode) : null;
    if (!room) return emitError('NOT_IN_ROOM', 'You are not in a room.');

    const res = room.startGame(socket.data.playerId);
    if (!res.ok) return emitError(res.code, res.message);
  });

  socket.on('game:play_again', () => {
    const room = socket.data.roomCode ? roomManager.getRoom(socket.data.roomCode) : null;
    if (!room) return emitError('NOT_IN_ROOM', 'You are not in a room.');

    const res = room.playAgain(socket.data.playerId);
    if (!res.ok) return emitError(res.code, res.message);
  });

  socket.on('word:select', (data = {}) => {
    const room = socket.data.roomCode ? roomManager.getRoom(socket.data.roomCode) : null;
    if (!room) return emitError('NOT_IN_ROOM', 'You are not in a room.');

    const res = room.selectWord(socket.data.playerId, data.wordIndex);
    if (!res.ok) return emitError(res.code, res.message);
  });

  return { leaveCurrentRoom };
}

module.exports = { registerLobbyHandlers };
