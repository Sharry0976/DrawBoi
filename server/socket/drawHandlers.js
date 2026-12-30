'use strict';

const { PHASES } = require('../config/constants');
const { validateStrokePayload, validateFillPayload } = require('../utils/validators');

function registerDrawHandlers(io, socket, roomManager, allowDrawEvent) {
  function getActiveDrawerRoom() {
    const { roomCode, playerId } = socket.data;
    if (!roomCode || !playerId) return null;
    const room = roomManager.getRoom(roomCode);
    if (!room) return null;
    if (room.phase !== PHASES.DRAWING) return null;
    if (room.currentDrawerId !== playerId) return null;
    return room;
  }

  socket.on('draw:stroke', (data) => {
    if (!allowDrawEvent()) return;
    const room = getActiveDrawerRoom();
    if (!room) return;

    const action = validateStrokePayload(data);
    if (!action) return;

    const stored = room.appendStroke(action);
    if (!stored) return;

    socket.to(room.code).emit('draw:action', action);
  });

  socket.on('draw:fill', (data) => {
    if (!allowDrawEvent()) return;
    const room = getActiveDrawerRoom();
    if (!room) return;

    const action = validateFillPayload(data);
    if (!action) return;

    const stored = room.appendFill(action);
    if (!stored) return;

    socket.to(room.code).emit('draw:action', action);
  });

  socket.on('draw:undo', () => {
    const room = getActiveDrawerRoom();
    if (!room) return;
    room.undoCanvas();
  });

  socket.on('draw:clear', () => {
    const room = getActiveDrawerRoom();
    if (!room) return;
    room.clearCanvas();
  });
}

module.exports = { registerDrawHandlers };
