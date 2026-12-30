'use strict';

const { CHAT_CONFIG, DRAW_RATE_LIMIT, VOICE_RATE_LIMIT } = require('../config/constants');
const { registerLobbyHandlers } = require('./lobbyHandlers');
const { registerDrawHandlers } = require('./drawHandlers');
const { registerChatHandlers } = require('./chatHandlers');
const { registerVoiceHandlers } = require('./voiceHandlers');

/**
 * Simple sliding-window rate limiter scoped per socket.
 */
function createRateLimiter(maxEvents, windowMs) {
  let timestamps = [];
  return function allow() {
    const now = Date.now();
    timestamps = timestamps.filter((t) => now - t < windowMs);
    if (timestamps.length >= maxEvents) return false;
    timestamps.push(now);
    return true;
  };
}

/**
 * Creates Room callback hooks wired to broadcast through Socket.IO.
 */
function createRoomCallbacks(io) {
  return (code) => ({
    onStateChange(room) {
      io.to(code).emit('room:state', room.toPublicState());
    },
    onWordChoices(_room, drawer, words, expiresAt) {
      io.to(drawer.socketId).emit('word:choices', { words, expiresAt });
    },
    onWordAssigned(_room, drawer, word) {
      io.to(drawer.socketId).emit('word:assigned', { word });
    },
    onWordHint(room, mask) {
      for (const p of room.players.values()) {
        if (p.id !== room.currentDrawerId) {
          io.to(p.socketId).emit('word:hint', { mask });
        }
      }
    },
    onTurnEnd(_room, payload) {
      io.to(code).emit('turn:end', payload);
    },
    onGameEnd(_room, leaderboard) {
      io.to(code).emit('game:end', { leaderboard });
    },
    onSystemMessage(_room, text) {
      io.to(code).emit('chat:message', {
        playerId: null,
        name: 'System',
        text,
        kind: 'system',
      });
    },
    onCanvasSync(room) {
      io.to(code).emit('draw:sync', { canvasHistory: room.canvasHistory });
    },
  });
}

function registerSocketHandlers(io, roomManager, getIceConfig) {
  io.on('connection', (socket) => {
    socket.data = { roomCode: null, playerId: null };

    const allowChatEvent = createRateLimiter(
      CHAT_CONFIG.RATE_LIMIT.MAX,
      CHAT_CONFIG.RATE_LIMIT.WINDOW_MS,
    );
    const allowDrawEvent = createRateLimiter(
      DRAW_RATE_LIMIT.MAX,
      DRAW_RATE_LIMIT.WINDOW_MS,
    );
    const allowVoiceEvent = createRateLimiter(
      VOICE_RATE_LIMIT.MAX,
      VOICE_RATE_LIMIT.WINDOW_MS,
    );

    const { leaveCurrentRoom } = registerLobbyHandlers(io, socket, roomManager, getIceConfig);
    registerDrawHandlers(io, socket, roomManager, allowDrawEvent);
    registerChatHandlers(io, socket, roomManager, allowChatEvent);
    const { leaveVoice } = registerVoiceHandlers(io, socket, roomManager, allowVoiceEvent, getIceConfig);

    socket.on('disconnect', () => {
      const { roomCode, playerId } = socket.data;
      const room = roomCode ? roomManager.getRoom(roomCode) : null;
      const player = room && playerId ? room.getPlayer(playerId) : null;
      const name = player ? player.name : null;

      leaveVoice();
      leaveCurrentRoom();

      if (room && name && room.playerCount > 0) {
        io.to(room.code).emit('chat:message', {
          playerId: null,
          name: 'System',
          text: `${name} disconnected.`,
          kind: 'system',
        });
      }
    });
  });
}

module.exports = {
  createRoomCallbacks,
  registerSocketHandlers,
};
