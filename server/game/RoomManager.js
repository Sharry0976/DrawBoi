'use strict';

const crypto = require('crypto');
const { ROOM_CONFIG } = require('../config/constants');
const { Room } = require('./Room');

class RoomManager {
  constructor(roomCallbacksFactory) {
    this.rooms = new Map(); // code -> Room
    this.cleanupTimers = new Map(); // code -> Timeout
    this.roomCallbacksFactory = typeof roomCallbacksFactory === 'function'
      ? roomCallbacksFactory
      : () => ({});
  }

  get count() {
    return this.rooms.size;
  }

  generateCode() {
    const alphabet = ROOM_CONFIG.CODE_ALPHABET;
    const len = ROOM_CONFIG.CODE_LENGTH;
    for (let attempt = 0; attempt < ROOM_CONFIG.MAX_CODE_ATTEMPTS; attempt++) {
      let code = '';
      for (let i = 0; i < len; i++) {
        code += alphabet[crypto.randomInt(alphabet.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Failed to generate unique room code.');
  }

  createRoom() {
    const code = this.generateCode();
    const callbacks = this.roomCallbacksFactory(code);
    const room = new Room(code, callbacks);
    this.rooms.set(code, room);
    return room;
  }

  getRoom(code) {
    if (typeof code !== 'string') return null;
    return this.rooms.get(code.toUpperCase()) || null;
  }

  cancelCleanup(code) {
    const timer = this.cleanupTimers.get(code);
    if (timer) {
      clearTimeout(timer);
      this.cleanupTimers.delete(code);
    }
  }

  scheduleCleanup(code, ttlMs = ROOM_CONFIG.IDLE_TTL_MS) {
    this.cancelCleanup(code);
    const timer = setTimeout(() => {
      const room = this.rooms.get(code);
      if (room && room.playerCount === 0) {
        room.destroy();
        this.rooms.delete(code);
      }
      this.cleanupTimers.delete(code);
    }, ttlMs);
    this.cleanupTimers.set(code, timer);
  }

  destroyAll() {
    for (const timer of this.cleanupTimers.values()) clearTimeout(timer);
    this.cleanupTimers.clear();
    for (const room of this.rooms.values()) room.destroy();
    this.rooms.clear();
  }
}

module.exports = { RoomManager };
