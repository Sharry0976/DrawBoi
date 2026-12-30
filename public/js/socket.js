export function createSocketClient() {
  if (typeof window.io !== 'function') {
    throw new Error('Socket.IO client library failed to load.');
  }
  const socket = window.io({
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 600,
    reconnectionDelayMax: 4000,
  });
  return socket;
}
