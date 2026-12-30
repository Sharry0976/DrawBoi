'use strict';

const {
  PHASES,
  PLAYER_LIMITS,
  GAME_SETTINGS,
  HINT_REMAINING_RATIOS,
  CANVAS_CONFIG,
} = require('../config/constants');
const { Player } = require('./Player');
const Scorer = require('./Scorer');
const WordService = require('./WordService');
const { normalizeGuess } = require('../utils/sanitize');
const { validateSettings } = require('../utils/validators');

class Room {
  constructor(code, callbacks = {}) {
    this.code = code;
    this.callbacks = callbacks;

    this.hostId = null;
    this.players = new Map(); // playerId -> Player (preserves join order)

    this.settings = {
      rounds: GAME_SETTINGS.ROUNDS.DEFAULT,
      drawTime: GAME_SETTINGS.DRAW_TIME.DEFAULT,
      maxHints: GAME_SETTINGS.MAX_HINTS.DEFAULT,
      customWords: [],
      customWordsOnly: false,
    };

    this.phase = PHASES.LOBBY;
    this.round = 0;
    this.turnOrder = [];
    this.drawerIndex = 0;
    this.currentDrawerId = null;

    this.wordChoices = [];
    this.currentWord = null;
    this.usedWords = new Set();
    this.revealedIndices = new Set();

    this.canvasHistory = [];
    this.turnEndsAt = null;
    this.turnStartedAt = null;
    this.eligibleGuessersAtTurnStart = 0;

    this.phaseTimer = null;
    this.hintTimers = [];
    this.emptySince = Date.now();
  }

  // ---- Lifecycle & Timer Helpers ----

  clearTimers() {
    if (this.phaseTimer) {
      clearTimeout(this.phaseTimer);
      this.phaseTimer = null;
    }
    for (const t of this.hintTimers) {
      clearTimeout(t);
    }
    this.hintTimers = [];
  }

  destroy() {
    this.clearTimers();
  }

  emit(name, ...args) {
    const fn = this.callbacks[name];
    if (typeof fn === 'function') fn(this, ...args);
  }

  // ---- Player Management ----

  get isFull() {
    return this.players.size >= PLAYER_LIMITS.MAX;
  }

  get playerCount() {
    return this.players.size;
  }

  getPlayer(playerId) {
    return this.players.get(playerId) || null;
  }

  getDrawer() {
    return this.currentDrawerId ? this.players.get(this.currentDrawerId) || null : null;
  }

  addPlayer({ socketId, name, avatar }) {
    if (this.isFull) {
      return { ok: false, code: 'ROOM_FULL', message: 'Room is full (max 12 players).' };
    }

    // Ensure display names are unique inside the room by appending a numeric suffix if needed.
    const existingLower = new Set([...this.players.values()].map((p) => p.name.toLowerCase()));
    let finalName = name;
    let suffix = 2;
    while (existingLower.has(finalName.toLowerCase())) {
      const tail = ` ${suffix}`;
      finalName = name.slice(0, Math.max(1, 16 - tail.length)) + tail;
      suffix += 1;
    }

    const player = new Player({ socketId, name: finalName, avatar });
    this.players.set(player.id, player);
    this.emptySince = null;

    if (!this.hostId) {
      this.hostId = player.id;
    }

    // If joining mid-game, include the newcomer in the remaining turn order.
    if (this.phase !== PHASES.LOBBY && this.phase !== PHASES.GAME_END) {
      if (!this.turnOrder.includes(player.id)) {
        this.turnOrder.push(player.id);
      }
      if (this.phase === PHASES.DRAWING) {
        this.eligibleGuessersAtTurnStart += 1;
      }
    }

    this.emit('onStateChange');
    return { ok: true, player };
  }

  removePlayer(playerId) {
    const player = this.players.get(playerId);
    if (!player) return { removed: false, becameEmpty: this.players.size === 0 };

    const wasHost = this.hostId === playerId;
    const wasDrawer = this.currentDrawerId === playerId;

    this.players.delete(playerId);

    if (this.players.size === 0) {
      this.clearTimers();
      this.hostId = null;
      this.currentDrawerId = null;
      this.emptySince = Date.now();
      return { removed: true, player, becameEmpty: true };
    }

    if (wasHost) {
      const nextHost = this.players.values().next().value;
      this.hostId = nextHost.id;
      this.emit('onSystemMessage', `${nextHost.name} is now the host.`);
    }

    const inActiveMatch = this.phase === PHASES.WORD_SELECT
      || this.phase === PHASES.DRAWING
      || this.phase === PHASES.TURN_END;

    if (inActiveMatch && this.players.size < PLAYER_LIMITS.MIN) {
      this.abortToLobby('Waiting for at least 2 players.');
      return { removed: true, player, becameEmpty: false };
    }

    if (wasDrawer && this.phase === PHASES.DRAWING) {
      this.endTurn('drawer_left', player);
      return { removed: true, player, becameEmpty: false };
    }

    if (wasDrawer && this.phase === PHASES.WORD_SELECT) {
      this.clearTimers();
      this.emit('onSystemMessage', `${player.name} left before picking a word.`);
      this.drawerIndex += 1;
      this.startNextTurn();
      return { removed: true, player, becameEmpty: false };
    }

    if (this.phase === PHASES.DRAWING && this.haveAllEligibleGuessed()) {
      this.endTurn('all_guessed');
      return { removed: true, player, becameEmpty: false };
    }

    this.emit('onStateChange');
    return { removed: true, player, becameEmpty: false };
  }

  // ---- Settings & Match Control ----

  updateSettings(playerId, rawSettings) {
    if (playerId !== this.hostId) {
      return { ok: false, code: 'NOT_HOST', message: 'Only the host can change settings.' };
    }
    if (this.phase !== PHASES.LOBBY) {
      return { ok: false, code: 'INVALID_PHASE', message: 'Settings can only be changed in the lobby.' };
    }
    this.settings = validateSettings(rawSettings, this.settings);
    this.emit('onStateChange');
    return { ok: true, settings: { ...this.settings } };
  }

  startGame(playerId) {
    if (playerId !== this.hostId) {
      return { ok: false, code: 'NOT_HOST', message: 'Only the host can start the game.' };
    }
    if (this.phase !== PHASES.LOBBY) {
      return { ok: false, code: 'INVALID_PHASE', message: 'Game is already in progress.' };
    }
    if (this.players.size < PLAYER_LIMITS.MIN) {
      return { ok: false, code: 'NOT_ENOUGH_PLAYERS', message: `Need at least ${PLAYER_LIMITS.MIN} players to start.` };
    }

    this.clearTimers();
    for (const p of this.players.values()) p.resetForNewGame();

    this.round = 1;
    this.turnOrder = [...this.players.keys()];
    this.drawerIndex = 0;
    this.usedWords.clear();
    this.canvasHistory = [];
    this.currentWord = null;
    this.wordChoices = [];
    this.revealedIndices.clear();

    this.startNextTurn();
    return { ok: true };
  }

  playAgain(playerId) {
    if (playerId !== this.hostId) {
      return { ok: false, code: 'NOT_HOST', message: 'Only the host can restart the lobby.' };
    }
    if (this.phase !== PHASES.GAME_END) {
      return { ok: false, code: 'INVALID_PHASE', message: 'Game has not ended yet.' };
    }
    this.resetToLobby();
    return { ok: true };
  }

  abortToLobby(message) {
    this.resetToLobby();
    if (message) this.emit('onSystemMessage', message);
  }

  resetToLobby() {
    this.clearTimers();
    this.phase = PHASES.LOBBY;
    this.round = 0;
    this.turnOrder = [];
    this.drawerIndex = 0;
    this.currentDrawerId = null;
    this.wordChoices = [];
    this.currentWord = null;
    this.revealedIndices.clear();
    this.canvasHistory = [];
    this.turnEndsAt = null;
    this.turnStartedAt = null;
    this.eligibleGuessersAtTurnStart = 0;
    for (const p of this.players.values()) p.resetForNewGame();
    this.emit('onCanvasSync');
    this.emit('onStateChange');
  }

  // ---- Turn State Machine ----

  startNextTurn() {
    this.clearTimers();

    // Advance past any players who left the room.
    while (this.round <= this.settings.rounds) {
      while (this.drawerIndex < this.turnOrder.length) {
        const candidateId = this.turnOrder[this.drawerIndex];
        if (this.players.has(candidateId)) {
          return this.beginWordSelect(candidateId);
        }
        this.drawerIndex += 1;
      }
      this.round += 1;
      this.drawerIndex = 0;
      this.turnOrder = [...this.players.keys()];
    }

    return this.finishGame();
  }

  beginWordSelect(drawerId) {
    this.phase = PHASES.WORD_SELECT;
    this.currentDrawerId = drawerId;
    this.currentWord = null;
    this.revealedIndices.clear();
    this.canvasHistory = [];
    for (const p of this.players.values()) p.resetForNewTurn();

    this.wordChoices = WordService.pickChoices(
      GAME_SETTINGS.WORD_CHOICES_COUNT,
      this.settings,
      this.usedWords,
    );

    const ms = GAME_SETTINGS.WORD_SELECT_SECONDS * 1000;
    this.turnStartedAt = Date.now();
    this.turnEndsAt = this.turnStartedAt + ms;

    this.phaseTimer = setTimeout(() => {
      if (this.phase !== PHASES.WORD_SELECT) return;
      const autoIndex = Math.floor(Math.random() * this.wordChoices.length);
      this.selectWord(this.currentDrawerId, autoIndex);
    }, ms);

    this.emit('onCanvasSync');
    this.emit('onStateChange');

    const drawer = this.getDrawer();
    if (drawer) {
      this.emit('onWordChoices', drawer, [...this.wordChoices], this.turnEndsAt);
    }
  }

  selectWord(playerId, wordIndex) {
    if (this.phase !== PHASES.WORD_SELECT) {
      return { ok: false, code: 'INVALID_PHASE', message: 'Not in word selection phase.' };
    }
    if (playerId !== this.currentDrawerId) {
      return { ok: false, code: 'NOT_DRAWER', message: 'Only the active drawer can pick a word.' };
    }
    const idx = Number(wordIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= this.wordChoices.length) {
      return { ok: false, code: 'INVALID_WORD', message: 'Invalid word choice.' };
    }

    this.clearTimers();

    this.currentWord = this.wordChoices[idx];
    this.usedWords.add(normalizeGuess(this.currentWord));
    this.wordChoices = [];
    this.revealedIndices.clear();
    this.canvasHistory = [];

    this.phase = PHASES.DRAWING;
    const drawMs = this.settings.drawTime * 1000;
    this.turnStartedAt = Date.now();
    this.turnEndsAt = this.turnStartedAt + drawMs;
    this.eligibleGuessersAtTurnStart = Math.max(0, this.players.size - 1);

    this.scheduleHints(drawMs);

    this.phaseTimer = setTimeout(() => {
      if (this.phase === PHASES.DRAWING) {
        this.endTurn('time_up');
      }
    }, drawMs);

    this.emit('onStateChange');

    const drawer = this.getDrawer();
    if (drawer) {
      this.emit('onWordAssigned', drawer, this.currentWord);
    }
    this.emit('onWordHint', this.getHintMask());

    return { ok: true, word: this.currentWord };
  }

  scheduleHints(drawMs) {
    const ratios = HINT_REMAINING_RATIOS[this.settings.maxHints] || [];
    for (const remainingRatio of ratios) {
      const delayMs = Math.max(1000, Math.round(drawMs * (1 - remainingRatio)));
      const timer = setTimeout(() => {
        if (this.phase !== PHASES.DRAWING || !this.currentWord) return;
        const revealed = WordService.revealNextIndex(this.currentWord, this.revealedIndices);
        if (revealed !== null) {
          this.emit('onWordHint', this.getHintMask());
        }
      }, delayMs);
      this.hintTimers.push(timer);
    }
  }

  getHintMask() {
    if (!this.currentWord) return '';
    return WordService.createMask(this.currentWord, this.revealedIndices);
  }

  haveAllEligibleGuessed() {
    const guessers = [...this.players.values()].filter((p) => p.id !== this.currentDrawerId);
    if (guessers.length === 0) return false;
    return guessers.every((p) => p.hasGuessed);
  }

  getTimeRemainingSeconds() {
    if (!this.turnEndsAt) return 0;
    return Math.max(0, (this.turnEndsAt - Date.now()) / 1000);
  }

  // ---- Guessing ----

  evaluateChatMessage(playerId, rawText) {
    const player = this.players.get(playerId);
    if (!player) return { kind: 'ignore' };

    if (this.phase !== PHASES.DRAWING) {
      return { kind: 'chat', text: rawText, player };
    }

    if (playerId === this.currentDrawerId) {
      return { kind: 'drawer_blocked', player };
    }

    if (player.hasGuessed) {
      return { kind: 'guessed_chat', text: rawText, player };
    }

    const result = WordService.evaluateGuess(rawText, this.currentWord);
    if (result === 'exact') {
      player.hasGuessed = true;
      const points = Scorer.calculateGuesserPoints(
        this.getTimeRemainingSeconds(),
        this.settings.drawTime,
      );
      player.turnScore = points;
      player.score += points;
      return {
        kind: 'correct',
        player,
        points,
        allGuessed: this.haveAllEligibleGuessed(),
      };
    }

    if (result === 'close') {
      return { kind: 'close', player, text: rawText };
    }

    return { kind: 'chat', text: rawText, player };
  }

  // ---- Turn End & Game End ----

  endTurn(reason = 'time_up', departedDrawer = null) {
    if (this.phase !== PHASES.DRAWING) return;
    this.clearTimers();

    const revealedWord = this.currentWord;
    const correctGuessers = [...this.players.values()]
      .filter((p) => p.id !== this.currentDrawerId && p.hasGuessed)
      .length;
    const eligibleCount = Math.max(
      correctGuessers,
      this.players.size - (departedDrawer ? 0 : 1),
    );

    const drawer = this.getDrawer() || departedDrawer;
    if (drawer && this.players.has(drawer.id)) {
      const drawerPoints = Scorer.calculateDrawerPoints(correctGuessers, eligibleCount);
      drawer.turnScore = drawerPoints;
      drawer.score += drawerPoints;
    }

    const scores = [...this.players.values()]
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        avatar: p.avatar,
        delta: p.turnScore,
        total: p.score,
      }))
      .sort((a, b) => b.total - a.total);

    this.phase = PHASES.TURN_END;
    const pauseMs = GAME_SETTINGS.TURN_END_SECONDS * 1000;
    this.turnStartedAt = Date.now();
    this.turnEndsAt = this.turnStartedAt + pauseMs;

    this.emit('onStateChange');
    this.emit('onTurnEnd', {
      word: revealedWord,
      reason,
      drawerName: drawer ? drawer.name : null,
      scores,
    });

    this.drawerIndex += 1;
    this.phaseTimer = setTimeout(() => {
      if (this.phase === PHASES.TURN_END) {
        this.startNextTurn();
      }
    }, pauseMs);
  }

  finishGame() {
    this.clearTimers();
    this.phase = PHASES.GAME_END;
    this.currentDrawerId = null;
    this.currentWord = null;
    this.revealedIndices.clear();
    this.turnEndsAt = null;

    const leaderboard = [...this.players.values()]
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        avatar: p.avatar,
        score: p.score,
      }))
      .sort((a, b) => b.score - a.score);

    this.emit('onStateChange');
    this.emit('onGameEnd', leaderboard);
  }

  // ---- Canvas History ----

  appendStroke(action) {
    if (this.phase !== PHASES.DRAWING) return false;
    const last = this.canvasHistory[this.canvasHistory.length - 1];
    if (
      last
      && last.type === action.type
      && last.strokeId === action.strokeId
    ) {
      const remaining = CANVAS_CONFIG.MAX_POINTS_PER_STROKE - last.points.length;
      if (remaining > 0) {
        const toAppend = action.points.slice(0, remaining);
        // Avoid duplicating the connecting point sent across chunks.
        for (const pt of toAppend) {
          const prev = last.points[last.points.length - 1];
          if (!prev || prev.x !== pt.x || prev.y !== pt.y) {
            last.points.push(pt);
          }
        }
      }
      return true;
    }

    if (this.canvasHistory.length >= CANVAS_CONFIG.MAX_HISTORY) {
      this.canvasHistory.shift();
    }
    this.canvasHistory.push({
      type: action.type,
      strokeId: action.strokeId,
      color: action.color,
      size: action.size,
      points: [...action.points],
    });
    return true;
  }

  appendFill(action) {
    if (this.phase !== PHASES.DRAWING) return false;
    if (this.canvasHistory.length >= CANVAS_CONFIG.MAX_HISTORY) {
      this.canvasHistory.shift();
    }
    this.canvasHistory.push({
      type: 'fill',
      x: action.x,
      y: action.y,
      color: action.color,
    });
    return true;
  }

  undoCanvas() {
    if (this.phase !== PHASES.DRAWING) return false;
    if (this.canvasHistory.length === 0) return false;
    this.canvasHistory.pop();
    this.emit('onCanvasSync');
    return true;
  }

  clearCanvas() {
    if (this.phase !== PHASES.DRAWING) return false;
    if (this.canvasHistory.length === 0) return false;
    this.canvasHistory = [];
    this.emit('onCanvasSync');
    return true;
  }

  // ---- Serialization (never leaks currentWord!) ----

  toPublicState() {
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      settings: {
        rounds: this.settings.rounds,
        drawTime: this.settings.drawTime,
        maxHints: this.settings.maxHints,
        customWordsCount: this.settings.customWords.length,
        customWords: this.phase === PHASES.LOBBY ? this.settings.customWords : [],
        customWordsOnly: this.settings.customWordsOnly,
      },
      players: [...this.players.values()].map((p) =>
        p.toPublicJSON(p.id === this.hostId, p.id === this.currentDrawerId),
      ),
      round: this.round,
      maxRounds: this.settings.rounds,
      drawerId: this.currentDrawerId,
      turnEndsAt: this.turnEndsAt,
    };
  }
}

module.exports = { Room };
