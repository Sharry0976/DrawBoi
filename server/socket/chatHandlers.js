'use strict';

const { CHAT_CONFIG } = require('../config/constants');
const { sanitizeChatText } = require('../utils/sanitize');

function registerChatHandlers(io, socket, roomManager, allowChatEvent) {
  socket.on('chat:guess', (data = {}) => {
    const { roomCode, playerId } = socket.data;
    if (!roomCode || !playerId) return;

    const room = roomManager.getRoom(roomCode);
    if (!room) return;

    if (!allowChatEvent()) {
      socket.emit('error:notice', {
        code: 'RATE_LIMITED',
        message: 'Slow down! Too many messages.',
      });
      return;
    }

    const text = sanitizeChatText(data.text, CHAT_CONFIG.MAX_LENGTH);
    if (!text) return;

    const outcome = room.evaluateChatMessage(playerId, text);

    switch (outcome.kind) {
      case 'drawer_blocked':
        socket.emit('chat:message', {
          playerId: null,
          name: 'System',
          text: 'You cannot send guesses while drawing.',
          kind: 'system',
        });
        break;

      case 'correct':
        io.to(room.code).emit('chat:message', {
          playerId: outcome.player.id,
          name: outcome.player.name,
          text: `${outcome.player.name} guessed the word! (+${outcome.points})`,
          kind: 'correct',
          points: outcome.points,
        });
        io.to(room.code).emit('room:state', room.toPublicState());
        if (outcome.allGuessed) {
          room.endTurn('all_guessed');
        }
        break;

      case 'close':
        // Private hint only to the guesser — never leak the close guess to others.
        socket.emit('chat:message', {
          playerId: null,
          name: 'System',
          text: `"${outcome.text}" is close!`,
          kind: 'close',
        });
        break;

      case 'guessed_chat':
        // Players who already guessed can chat with each other and the drawer without spoiling.
        for (const p of room.players.values()) {
          if (p.hasGuessed || p.id === room.currentDrawerId) {
            io.to(p.socketId).emit('chat:message', {
              playerId: outcome.player.id,
              name: outcome.player.name,
              text: outcome.text,
              kind: 'guessed',
            });
          }
        }
        break;

      case 'chat':
        io.to(room.code).emit('chat:message', {
          playerId: outcome.player.id,
          name: outcome.player.name,
          text: outcome.text,
          kind: 'chat',
        });
        break;

      default:
        break;
    }
  });
}

module.exports = { registerChatHandlers };
