'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const { RoomManager } = require('./game/RoomManager');
const { createRoomCallbacks, registerSocketHandlers } = require('./socket/registerHandlers');
const { createIceServerProvider } = require('./utils/iceServers');

function createAppServer() {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, {
    pingInterval: 25_000,
    pingTimeout: 20_000,
  });

  const roomManager = new RoomManager(createRoomCallbacks(io));
  const getIceConfig = createIceServerProvider();

  app.disable('x-powered-by');
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      rooms: roomManager.count,
      uptime: Math.floor(process.uptime()),
    });
  });

  // Never expose /api/ice-servers publicly; TURN creds are gated behind an active room via Socket.IO.
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Fallback to SPA entry for client-side routes like /?room=CODE
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
  });

  registerSocketHandlers(io, roomManager, getIceConfig);

  return { app, server, io, roomManager };
}

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  const HOST = '0.0.0.0';
  const { server, io, roomManager } = createAppServer();

  server.listen(PORT, HOST, () => {
    console.log(`DrawBoi server listening on http://${HOST}:${PORT}`);
  });

  function shutdown(signal) {
    console.log(`Received ${signal}, shutting down gracefully...`);
    roomManager.destroyAll();
    io.close(() => {
      server.close(() => {
        process.exit(0);
      });
    });
    // Safety fallback if connections hang
    setTimeout(() => process.exit(1), 5000).unref();
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = { createAppServer };
