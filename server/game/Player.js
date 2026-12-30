'use strict';

const crypto = require('crypto');

class Player {
  constructor({ id = crypto.randomUUID(), socketId, name, avatar }) {
    this.id = id;
    this.socketId = socketId;
    this.name = name;
    this.avatar = avatar;
    this.score = 0;
    this.turnScore = 0;
    this.hasGuessed = false;
    this.connected = true;
    this.voiceJoined = false;
    this.voiceMuted = true;
    this.joinedAt = Date.now();
  }

  resetForNewGame() {
    this.score = 0;
    this.turnScore = 0;
    this.hasGuessed = false;
  }

  resetForNewTurn() {
    this.turnScore = 0;
    this.hasGuessed = false;
  }

  toPublicJSON(isHost = false, isDrawer = false) {
    return {
      id: this.id,
      name: this.name,
      avatar: this.avatar,
      score: this.score,
      turnScore: this.turnScore,
      hasGuessed: this.hasGuessed,
      connected: this.connected,
      voiceJoined: this.voiceJoined,
      voiceMuted: this.voiceMuted,
      isHost,
      isDrawer,
    };
  }
}

module.exports = { Player };
