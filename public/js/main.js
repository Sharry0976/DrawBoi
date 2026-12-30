import { createSocketClient } from './socket.js';
import { DrawCanvas, BRUSH_SIZES, PALETTE } from './canvas.js';
import { ChatFeed } from './chat.js';
import { sound } from './audio.js';
import { VoiceManager } from './voice.js';
import {
  AVATAR_COLORS,
  AVATAR_ICONS,
  createAvatarSvg,
  showToast,
  renderLobbyPlayers,
  renderScoreboard,
  renderTurnEndScores,
  renderGameEndStandings,
} from './ui.js';

const PROFILE_STORAGE_KEY = 'drawboi_profile';

// ---- App State ----
const state = {
  playerId: null,
  roomCode: null,
  room: null,
  assignedWord: null,
  currentMask: '',
  wordChoices: [],
  profile: loadProfile(),
  timerInterval: null,
  lastTickSecond: null,
  lastPhase: null,
  remoteLastPoints: new Map(),
  speakingIds: new Set(),
};

function loadProfile() {
  const fallback = {
    name: '',
    avatar: {
      color: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
      icon: AVATAR_ICONS[Math.floor(Math.random() * AVATAR_ICONS.length)],
    },
  };
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY));
    if (!raw || typeof raw !== 'object') return fallback;
    return {
      name: typeof raw.name === 'string' ? raw.name.slice(0, 16) : '',
      avatar: {
        color: AVATAR_COLORS.includes(raw.avatar?.color) ? raw.avatar.color : fallback.avatar.color,
        icon: AVATAR_ICONS.includes(raw.avatar?.icon) ? raw.avatar.icon : fallback.avatar.icon,
      },
    };
  } catch {
    return fallback;
  }
}

function saveProfile() {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(state.profile));
  } catch {
    // Ignore storage errors
  }
}

// ---- DOM References ----
const els = {
  connectionBanner: document.getElementById('connection-banner'),
  viewLanding: document.getElementById('view-landing'),
  viewLobby: document.getElementById('view-lobby'),
  viewGame: document.getElementById('view-game'),

  // Landing
  avatarPreview: document.getElementById('avatar-preview'),
  avatarColorGrid: document.getElementById('avatar-color-grid'),
  avatarIconGrid: document.getElementById('avatar-icon-grid'),
  inputName: document.getElementById('input-name'),
  inputRoomCode: document.getElementById('input-room-code'),
  btnCreateRoom: document.getElementById('btn-create-room'),
  btnJoinRoom: document.getElementById('btn-join-room'),
  landingError: document.getElementById('landing-error'),

  // Lobby
  lobbyRoomCode: document.getElementById('lobby-room-code'),
  btnCopyLink: document.getElementById('btn-copy-link'),
  btnLobbyLeave: document.getElementById('btn-lobby-leave'),
  lobbyPlayerCount: document.getElementById('lobby-player-count'),
  lobbyPlayersList: document.getElementById('lobby-players-list'),
  settingsRoleBadge: document.getElementById('settings-role-badge'),
  settingRounds: document.getElementById('setting-rounds'),
  settingDrawTime: document.getElementById('setting-draw-time'),
  settingMaxHints: document.getElementById('setting-max-hints'),
  settingCustomWords: document.getElementById('setting-custom-words'),
  customWordsCount: document.getElementById('custom-words-count'),
  settingCustomOnly: document.getElementById('setting-custom-only'),
  btnStartGame: document.getElementById('btn-start-game'),
  lobbyStartHint: document.getElementById('lobby-start-hint'),
  lobbyChatMessages: document.getElementById('lobby-chat-messages'),
  lobbyChatForm: document.getElementById('lobby-chat-form'),
  lobbyChatInput: document.getElementById('lobby-chat-input'),

  // Game
  gameTimer: document.getElementById('game-timer'),
  gameRound: document.getElementById('game-round'),
  gameMaxRounds: document.getElementById('game-max-rounds'),
  wordBannerLabel: document.getElementById('word-banner-label'),
  wordBannerText: document.getElementById('word-banner-text'),
  btnGameLeave: document.getElementById('btn-game-leave'),
  gamePlayersList: document.getElementById('game-players-list'),
  drawCanvas: document.getElementById('draw-canvas'),
  drawToolbar: document.getElementById('draw-toolbar'),
  brushSizeGroup: document.getElementById('brush-size-group'),
  colorPalette: document.getElementById('color-palette'),
  btnUndo: document.getElementById('btn-undo'),
  btnClear: document.getElementById('btn-clear'),
  guesserHintBar: document.getElementById('guesser-hint-bar'),

  // Overlays
  overlayWordSelect: document.getElementById('overlay-word-select'),
  wordSelectDrawerView: document.getElementById('word-select-drawer-view'),
  wordSelectWaitView: document.getElementById('word-select-wait-view'),
  wordChoicesContainer: document.getElementById('word-choices-container'),
  choosingPlayerName: document.getElementById('choosing-player-name'),
  overlayTurnEnd: document.getElementById('overlay-turn-end'),
  turnEndReason: document.getElementById('turn-end-reason'),
  turnEndWord: document.getElementById('turn-end-word'),
  turnEndScores: document.getElementById('turn-end-scores'),
  overlayGameEnd: document.getElementById('overlay-game-end'),
  podiumContainer: document.getElementById('podium-container'),
  finalLeaderboard: document.getElementById('final-leaderboard'),
  btnPlayAgain: document.getElementById('btn-play-again'),
  playAgainWait: document.getElementById('play-again-wait'),

  // Game chat
  gameChatMessages: document.getElementById('game-chat-messages'),
  gameChatForm: document.getElementById('game-chat-form'),
  gameChatInput: document.getElementById('game-chat-input'),
  gameChatSend: document.getElementById('game-chat-send'),

  // Voice chat dock
  voiceDock: document.getElementById('voice-dock'),
  voicePopover: document.getElementById('voice-popover'),
  btnVoicePopoverClose: document.getElementById('btn-voice-popover-close'),
  voiceMasterVolume: document.getElementById('voice-master-volume'),
  voiceMasterVolumeVal: document.getElementById('voice-master-volume-val'),
  voicePeersList: document.getElementById('voice-peers-list'),
  voiceUnlockBox: document.getElementById('voice-unlock-box'),
  voicePassphraseInput: document.getElementById('voice-passphrase-input'),
  btnVoiceUnlock: document.getElementById('btn-voice-unlock'),
  voiceRelayStatus: document.getElementById('voice-relay-status'),
  btnVoiceRetry: document.getElementById('btn-voice-retry'),
  btnVoiceEnableAudio: document.getElementById('btn-voice-enable-audio'),
  btnVoiceJoin: document.getElementById('btn-voice-join'),
  voiceActiveControls: document.getElementById('voice-active-controls'),
  btnVoiceMute: document.getElementById('btn-voice-mute'),
  btnVoicePtt: document.getElementById('btn-voice-ptt'),
  btnVoiceMode: document.getElementById('btn-voice-mode'),
  btnVoiceDeafen: document.getElementById('btn-voice-deafen'),
  btnVoicePeers: document.getElementById('btn-voice-peers'),
  voiceCountLabel: document.getElementById('voice-count-label'),
  btnVoiceLeave: document.getElementById('btn-voice-leave'),
};

// ---- Helpers ----
const chatFeed = new ChatFeed([els.lobbyChatMessages, els.gameChatMessages]);
const socket = createSocketClient();
const drawCanvas = new DrawCanvas(els.drawCanvas, {
  onStroke(payload) {
    socket.emit('draw:stroke', payload);
  },
  onFill(payload) {
    socket.emit('draw:fill', payload);
  },
});

const voice = new VoiceManager(socket, {
  onStateChange() {
    renderVoiceDock();
  },
  onSpeakingChange(ids) {
    state.speakingIds = ids;
    updateSpeakingRings();
    renderVoicePeersList();
  },
  onNotice(message, variant) {
    showToast(message, variant || 'info');
  },
});

function isHost() {
  return Boolean(state.room && state.playerId && state.room.hostId === state.playerId);
}

function isDrawer() {
  return Boolean(state.room && state.playerId && state.room.drawerId === state.playerId);
}

function getMyPlayer() {
  if (!state.room || !state.playerId) return null;
  return state.room.players.find((p) => p.id === state.playerId) || null;
}

function showView(name) {
  els.viewLanding.classList.toggle('hidden', name !== 'landing');
  els.viewLobby.classList.toggle('hidden', name !== 'lobby');
  els.viewGame.classList.toggle('hidden', name !== 'game');
  els.voiceDock.classList.toggle('hidden', name === 'landing');
  if (name === 'landing') {
    els.voicePopover.classList.add('hidden');
  }
}

function setLandingError(msg) {
  if (!msg) {
    els.landingError.textContent = '';
    els.landingError.classList.add('hidden');
  } else {
    els.landingError.textContent = msg;
    els.landingError.classList.remove('hidden');
  }
}

function updateMuteButtons() {
  const muted = sound.isMuted();
  const label = muted ? 'Sound Off' : 'Sound On';
  document.querySelectorAll('.mute-label').forEach((el) => {
    el.textContent = label;
  });
}

function renderAvatarStudio() {
  els.avatarPreview.style.backgroundColor = state.profile.avatar.color;
  els.avatarPreview.replaceChildren(createAvatarSvg(state.profile.avatar.icon));

  els.avatarColorGrid.replaceChildren();
  for (const color of AVATAR_COLORS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `swatch-btn ${state.profile.avatar.color === color ? 'active' : ''}`.trim();
    btn.style.backgroundColor = color;
    btn.setAttribute('aria-label', `Color ${color}`);
    btn.addEventListener('click', () => {
      state.profile.avatar.color = color;
      saveProfile();
      renderAvatarStudio();
    });
    els.avatarColorGrid.appendChild(btn);
  }

  els.avatarIconGrid.replaceChildren();
  for (const icon of AVATAR_ICONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `icon-btn ${state.profile.avatar.icon === icon ? 'active' : ''}`.trim();
    btn.setAttribute('aria-label', icon);
    btn.appendChild(createAvatarSvg(icon));
    btn.addEventListener('click', () => {
      state.profile.avatar.icon = icon;
      saveProfile();
      renderAvatarStudio();
    });
    els.avatarIconGrid.appendChild(btn);
  }
}

function initToolbar() {
  // Brush sizes
  els.brushSizeGroup.replaceChildren();
  BRUSH_SIZES.forEach((size, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `size-btn ${idx === 1 ? 'active' : ''}`.trim();
    btn.dataset.size = String(size);
    btn.title = `Size ${size}`;

    const dot = document.createElement('span');
    dot.className = 'size-dot';
    const px = Math.min(22, Math.max(5, Math.round(size * 0.72)));
    dot.style.width = `${px}px`;
    dot.style.height = `${px}px`;
    btn.appendChild(dot);

    btn.addEventListener('click', () => {
      drawCanvas.setSize(size);
      els.brushSizeGroup.querySelectorAll('.size-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
    els.brushSizeGroup.appendChild(btn);
  });

  // Colors
  els.colorPalette.replaceChildren();
  PALETTE.forEach((hex, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `color-swatch ${idx === 0 ? 'active' : ''}`.trim();
    btn.style.backgroundColor = hex;
    btn.dataset.color = hex;
    btn.title = hex;
    btn.addEventListener('click', () => {
      drawCanvas.setColor(hex);
      if (drawCanvas.tool === 'eraser') selectTool('brush');
      els.colorPalette.querySelectorAll('.color-swatch').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
    els.colorPalette.appendChild(btn);
  });

  // Tool buttons
  document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => selectTool(btn.dataset.tool));
  });

  els.btnUndo.addEventListener('click', () => socket.emit('draw:undo'));
  els.btnClear.addEventListener('click', () => socket.emit('draw:clear'));

  // Keyboard shortcuts while drawing
  window.addEventListener('keydown', (e) => {
    if (!state.room || state.room.phase !== 'DRAWING' || !isDrawer()) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      socket.emit('draw:undo');
    } else if (e.key.toLowerCase() === 'b') {
      selectTool('brush');
    } else if (e.key.toLowerCase() === 'e') {
      selectTool('eraser');
    } else if (e.key.toLowerCase() === 'g') {
      selectTool('fill');
    }
  });
}

function selectTool(tool) {
  drawCanvas.setTool(tool);
  document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });
}

// ---- Timer Loop ----
function startTimerLoop() {
  if (state.timerInterval) clearInterval(state.timerInterval);
  state.timerInterval = setInterval(updateTimerDisplay, 200);
  updateTimerDisplay();
}

function stopTimerLoop() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
  state.lastTickSecond = null;
}

function updateTimerDisplay() {
  if (!state.room || !state.room.turnEndsAt) {
    els.gameTimer.textContent = '--';
    els.gameTimer.classList.remove('urgent');
    return;
  }
  const secs = Math.max(0, Math.ceil((state.room.turnEndsAt - Date.now()) / 1000));
  els.gameTimer.textContent = String(secs);
  const urgent = state.room.phase === 'DRAWING' && secs > 0 && secs <= 10;
  els.gameTimer.classList.toggle('urgent', urgent);

  if (urgent && state.lastTickSecond !== secs) {
    state.lastTickSecond = secs;
    sound.playTick();
  }
}

// ---- Rendering Room State ----
let settingsSyncGuard = false;

function renderRoomState(room) {
  const prevPhase = state.lastPhase;
  state.room = room;
  state.lastPhase = room.phase;

  if (room.phase === 'LOBBY') {
    state.assignedWord = null;
    state.currentMask = '';
    state.wordChoices = [];
    drawCanvas.setCanDraw(false);
    stopTimerLoop();
    showView('lobby');
    renderLobby(room);
    return;
  }

  showView('game');
  startTimerLoop();
  renderGame(room, prevPhase);
}

function renderLobby(room) {
  els.lobbyRoomCode.textContent = room.code;
  els.lobbyPlayerCount.textContent = `${room.players.length} / 12`;
  renderLobbyPlayers(els.lobbyPlayersList, room.players, state.playerId, state.speakingIds);

  const host = isHost();
  els.settingsRoleBadge.textContent = host ? 'Host Controls' : 'Guest View';
  els.settingsRoleBadge.classList.toggle('is-host', host);

  // Sync settings controls without clobbering active typing for host
  settingsSyncGuard = true;
  els.settingRounds.value = String(room.settings.rounds);
  els.settingDrawTime.value = String(room.settings.drawTime);
  els.settingMaxHints.value = String(room.settings.maxHints);
  els.settingCustomOnly.checked = Boolean(room.settings.customWordsOnly);

  if (document.activeElement !== els.settingCustomWords) {
    els.settingCustomWords.value = (room.settings.customWords || []).join(', ');
  }
  const cwCount = room.settings.customWordsCount || (room.settings.customWords || []).length;
  els.customWordsCount.textContent = cwCount > 0 ? `(${cwCount} loaded)` : '(optional)';
  settingsSyncGuard = false;

  [
    els.settingRounds,
    els.settingDrawTime,
    els.settingMaxHints,
    els.settingCustomWords,
    els.settingCustomOnly,
  ].forEach((input) => {
    input.disabled = !host;
  });

  const canStart = host && room.players.length >= 2;
  els.btnStartGame.disabled = !canStart;
  els.btnStartGame.classList.toggle('hidden', !host);
  if (!host) {
    els.lobbyStartHint.textContent = 'Waiting for the host to start the game...';
  } else if (room.players.length < 2) {
    els.lobbyStartHint.textContent = 'Share the invite link so at least 1 more player joins.';
  } else {
    els.lobbyStartHint.textContent = `${room.players.length} players ready!`;
  }
}

function renderGame(room, prevPhase) {
  els.gameRound.textContent = String(Math.max(1, room.round));
  els.gameMaxRounds.textContent = String(room.maxRounds);
  renderScoreboard(els.gamePlayersList, room.players, state.playerId, state.speakingIds);

  const drawer = isDrawer();
  const drawerPlayer = room.players.find((p) => p.id === room.drawerId);
  const myPlayer = getMyPlayer();

  // Overlays visibility
  els.overlayWordSelect.classList.toggle('hidden', room.phase !== 'WORD_SELECT');
  els.overlayTurnEnd.classList.toggle('hidden', room.phase !== 'TURN_END');
  els.overlayGameEnd.classList.toggle('hidden', room.phase !== 'GAME_END');

  // Canvas & toolbar state
  const activeDraw = room.phase === 'DRAWING' && drawer;
  drawCanvas.setCanDraw(activeDraw);
  els.drawToolbar.classList.toggle('hidden', !activeDraw);
  els.guesserHintBar.classList.toggle('hidden', !(room.phase === 'DRAWING' && !drawer && !myPlayer?.hasGuessed));

  // Word banner
  els.wordBannerText.classList.remove('secret');
  if (room.phase === 'WORD_SELECT') {
    els.wordBannerLabel.textContent = 'WORD SELECTION';
    els.wordBannerText.textContent = drawer ? 'Pick a word!' : `${drawerPlayer?.name || 'Drawer'} is choosing...`;
    els.wordSelectDrawerView.classList.toggle('hidden', !drawer);
    els.wordSelectWaitView.classList.toggle('hidden', drawer);
    els.choosingPlayerName.textContent = drawerPlayer?.name || 'Player';
    if (prevPhase !== 'WORD_SELECT') {
      state.assignedWord = null;
      state.currentMask = '';
      state.remoteLastPoints.clear();
      drawCanvas.clearLocal();
    }
  } else if (room.phase === 'DRAWING') {
    if (drawer) {
      els.wordBannerLabel.textContent = 'DRAW THIS WORD';
      els.wordBannerText.textContent = state.assignedWord || '...';
      els.wordBannerText.classList.add('secret');
    } else {
      const lettersCount = state.currentMask
        ? state.currentMask.replace(/[^\p{L}\p{N}_]/gu, '').length
        : 0;
      els.wordBannerLabel.textContent = lettersCount > 0 ? `GUESS THE WORD (${lettersCount})` : 'GUESS THE WORD';
      els.wordBannerText.textContent = state.currentMask || '...';
    }
    if (prevPhase !== 'DRAWING') {
      sound.playTurnStart();
    }
  } else if (room.phase === 'TURN_END') {
    els.wordBannerLabel.textContent = 'TURN COMPLETE';
    els.wordBannerText.textContent = state.assignedWord || '...';
  } else if (room.phase === 'GAME_END') {
    els.wordBannerLabel.textContent = 'MATCH FINISHED';
    els.wordBannerText.textContent = 'Final Scores';
    els.btnPlayAgain.classList.toggle('hidden', !isHost());
    els.playAgainWait.classList.toggle('hidden', isHost());
  }

  // Chat input state
  if (room.phase === 'DRAWING' && drawer) {
    els.gameChatInput.disabled = true;
    els.gameChatSend.disabled = true;
    els.gameChatInput.placeholder = 'You are drawing — shhh!';
  } else if (room.phase === 'DRAWING' && myPlayer?.hasGuessed) {
    els.gameChatInput.disabled = false;
    els.gameChatSend.disabled = false;
    els.gameChatInput.placeholder = 'Chat with other solvers...';
  } else {
    els.gameChatInput.disabled = false;
    els.gameChatSend.disabled = false;
    els.gameChatInput.placeholder = room.phase === 'DRAWING' ? 'Type your guess here...' : 'Chat...';
  }
}

function renderWordChoices(words) {
  els.wordChoicesContainer.replaceChildren();
  words.forEach((word, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'word-choice-btn';
    btn.textContent = word;
    btn.addEventListener('click', () => {
      socket.emit('word:select', { wordIndex: index });
    });
    els.wordChoicesContainer.appendChild(btn);
  });
}

function updateSpeakingRings() {
  document.querySelectorAll('.avatar-badge[data-player-id]').forEach((badge) => {
    badge.classList.toggle('is-speaking', state.speakingIds.has(badge.dataset.playerId));
  });
}

function renderVoicePeersList() {
  if (!els.voicePeersList) return;
  // Avoid tearing down DOM range inputs while a user is actively dragging a peer slider.
  if (
    document.activeElement
    && document.activeElement.type === 'range'
    && els.voicePeersList.contains(document.activeElement)
  ) {
    els.voicePeersList.querySelectorAll('.voice-peer-row[data-player-id]').forEach((row) => {
      row.classList.toggle('is-speaking', state.speakingIds.has(row.dataset.playerId));
    });
    return;
  }
  const v = voice.getState();
  els.voicePeersList.replaceChildren();

  const playerMap = new Map((state.room?.players || []).map((p) => [p.id, p]));
  const voicePlayers = (state.room?.players || []).filter((p) => p.voiceJoined);

  if (voicePlayers.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted-note center-text';
    empty.textContent = 'No one in voice yet.';
    els.voicePeersList.appendChild(empty);
    return;
  }

  for (const player of voicePlayers) {
    const isMe = player.id === state.playerId;
    const peerState = v.peers.find((p) => p.playerId === player.id);

    const row = document.createElement('div');
    row.className = 'voice-peer-row';
    row.dataset.playerId = player.id;
    if (state.speakingIds.has(player.id)) row.classList.add('is-speaking');

  const name = document.createElement('span');
    name.className = 'voice-peer-name';
    name.textContent = isMe ? `${player.name} (you)` : player.name;
    row.appendChild(name);

    if (!isMe && peerState) {
      const conn = document.createElement('span');
      conn.className = `voice-conn-tag ${peerState.connState === 'connected' || peerState.connState === 'completed' ? 'ok' : (peerState.connState === 'failed' ? 'err' : '')}`.trim();
      conn.textContent = peerState.connState === 'connected' || peerState.connState === 'completed'
        ? (peerState.route === 'relay' ? 'relay' : 'direct')
        : peerState.connState;
      row.appendChild(conn);
    }

    const status = document.createElement('span');
    status.textContent = player.voiceMuted ? '🔇' : '🎙';
    status.title = player.voiceMuted ? 'Muted' : 'Mic open';
    row.appendChild(status);

    if (!isMe && peerState) {
      const volSlider = document.createElement('input');
      volSlider.type = 'range';
      volSlider.min = '0';
      volSlider.max = '100';
      volSlider.value = String(Math.round(peerState.volume * 100));
      volSlider.title = `Volume for ${playerMap.get(player.id)?.name || 'player'}`;
      volSlider.addEventListener('input', () => {
        voice.setPeerVolume(player.id, Number(volSlider.value) / 100);
      });
      row.appendChild(volSlider);

      const mutePeerBtn = document.createElement('button');
      mutePeerBtn.type = 'button';
      mutePeerBtn.className = 'voice-mini-btn';
      mutePeerBtn.textContent = peerState.localMuted ? 'Unmute' : 'Mute';
      mutePeerBtn.addEventListener('click', () => {
        voice.togglePeerLocalMute(player.id);
      });
      row.appendChild(mutePeerBtn);
    }

    els.voicePeersList.appendChild(row);
  }
}

function renderVoiceDock() {
  const v = voice.getState();
  const roomVoiceCount = (state.room?.players || []).filter((p) => p.voiceJoined).length;
  const displayCount = Math.max(v.joined ? v.peerCount + 1 : 0, roomVoiceCount);

  els.btnVoiceJoin.classList.toggle('hidden', v.joined);
  els.voiceActiveControls.classList.toggle('hidden', !v.joined);

  if (!v.joined) {
    els.btnVoiceJoin.querySelector('span').textContent = roomVoiceCount > 0
      ? `Join Voice (${roomVoiceCount})`
      : 'Join Voice';
    els.voicePopover.classList.add('hidden');
    return;
  }

  els.voiceCountLabel.textContent = String(displayCount);

  const isPtt = v.mode === 'ptt';
  els.btnVoiceMode.textContent = isPtt ? 'PTT (V)' : 'Open';
  els.btnVoicePtt.classList.toggle('hidden', !isPtt || v.listenOnly);
  els.btnVoicePtt.classList.toggle('btn-voice-ptt-active', v.pttActive);
  els.btnVoicePtt.textContent = v.pttActive ? 'Talking...' : 'Hold to Talk';

  els.btnVoiceMute.classList.toggle('hidden', isPtt && !v.listenOnly);
  els.btnVoiceEnableAudio?.classList.toggle('hidden', !v.needsAudioUnlock);
  els.btnVoiceMute.disabled = v.listenOnly;
  els.btnVoiceMute.classList.toggle('btn-voice-muted', v.muted);
  els.btnVoiceMute.classList.toggle('btn-voice-live', !v.muted);
  els.btnVoiceMute.textContent = v.listenOnly ? 'Listen Only' : (v.muted ? 'Mic Off' : 'Mic On');

  els.btnVoiceDeafen.textContent = v.deafened ? 'Deafened' : 'Hear On';
  els.btnVoiceDeafen.classList.toggle('btn-voice-muted', v.deafened);

  const volPct = Math.round(v.masterVolume * 100);
  els.voiceMasterVolume.value = String(volPct);
  els.voiceMasterVolumeVal.textContent = `${volPct}%`;
  if (els.voiceRelayStatus) {
    els.voiceRelayStatus.textContent = v.turnConfigured
      ? `Relay: TURN active (${v.iceProvider})`
      : (v.encryptedTurnAvailable
        ? 'Relay: STUN only — enter passphrase to unlock TURN'
        : 'Relay: STUN only (add TURN env vars for strict Wi-Fi)');
  }
  if (els.voiceUnlockBox) {
    const showUnlock = Boolean(v.encryptedTurnAvailable && !v.serverTurnConfigured && !v.unlockedLocally);
    els.voiceUnlockBox.classList.toggle('hidden', !showUnlock);
  }

  renderVoicePeersList();
}

function bindVoiceEvents() {
  els.btnVoiceJoin.addEventListener('click', () => voice.joinVoice());
  els.btnVoiceLeave.addEventListener('click', () => voice.leaveVoice());
  els.btnVoiceMute.addEventListener('click', () => voice.toggleMute());
  els.btnVoiceEnableAudio?.addEventListener('click', () => voice.resumeAudioPlayback());
  els.btnVoiceRetry?.addEventListener('click', () => voice.retryAudio());
  els.btnVoiceMode.addEventListener('click', () => {
    const next = voice.getState().mode === 'open' ? 'ptt' : 'open';
    voice.setMode(next);
  });
  els.btnVoiceDeafen.addEventListener('click', () => voice.toggleDeafen());
  els.btnVoicePeers.addEventListener('click', () => {
    els.voicePopover.classList.toggle('hidden');
    renderVoicePeersList();
  });
  els.btnVoicePopoverClose.addEventListener('click', () => {
    els.voicePopover.classList.add('hidden');
  });
  els.voiceMasterVolume.addEventListener('input', () => {
    voice.setMasterVolume(Number(els.voiceMasterVolume.value) / 100);
  });
  els.btnVoiceUnlock?.addEventListener('click', async () => {
    const passphrase = els.voicePassphraseInput?.value || '';
    try {
      await voice.unlockEncryptedTurn(passphrase);
      if (els.voicePassphraseInput) els.voicePassphraseInput.value = '';
      showToast(
        voice.getState().joined
          ? 'TURN relay unlocked! Rejoin voice to apply.'
          : 'TURN relay unlocked!',
        'success',
      );
    } catch (err) {
      showToast(err.message || 'Could not unlock relay.', 'error');
    }
  });
  els.voicePassphraseInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      els.btnVoiceUnlock?.click();
    }
  });

  // On-screen Hold-to-Talk button (mouse + touch)
  const startPtt = (e) => {
    e.preventDefault();
    voice.setPttActive(true);
  };
  const stopPtt = () => voice.setPttActive(false);
  els.btnVoicePtt.addEventListener('pointerdown', startPtt);
  window.addEventListener('pointerup', stopPtt);
  window.addEventListener('pointercancel', stopPtt);

  // Keyboard PTT: hold V when not typing in an input
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() !== 'v') return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    voice.setPttActive(true);
  });
  window.addEventListener('keyup', (e) => {
    if (e.key.toLowerCase() === 'v') {
      voice.setPttActive(false);
    }
  });
  window.addEventListener('blur', stopPtt);
}

// ---- Settings Emit Helper ----
let customWordsDebounce = null;

function emitSettings() {
  if (settingsSyncGuard || !isHost() || state.room?.phase !== 'LOBBY') return;
  socket.emit('room:settings', {
    rounds: Number(els.settingRounds.value),
    drawTime: Number(els.settingDrawTime.value),
    maxHints: Number(els.settingMaxHints.value),
    customWords: els.settingCustomWords.value,
    customWordsOnly: els.settingCustomOnly.checked,
  });
}

// ---- Event Listeners ----
function bindUiEvents() {
  els.inputName.value = state.profile.name;

  // Prefill room code from URL ?room=CODE
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room');
  if (urlRoom) {
    els.inputRoomCode.value = urlRoom.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }

  els.inputRoomCode.addEventListener('input', () => {
    els.inputRoomCode.value = els.inputRoomCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  });

  function readNameOrWarn() {
    const name = els.inputName.value.trim();
    if (name.length < 2) {
      setLandingError('Please enter a nickname between 2 and 16 characters.');
      els.inputName.focus();
      return null;
    }
    setLandingError('');
    state.profile.name = name;
    saveProfile();
    return name;
  }

  let joiningInFlight = false;
  function setJoinButtonsDisabled(disabled) {
    joiningInFlight = disabled;
    els.btnCreateRoom.disabled = disabled;
    els.btnJoinRoom.disabled = disabled;
  }

  els.btnCreateRoom.addEventListener('click', () => {
    if (joiningInFlight) return;
    sound.unlock();
    const name = readNameOrWarn();
    if (!name) return;
    setJoinButtonsDisabled(true);
    socket.emit('room:create', { name, avatar: state.profile.avatar });
  });

  els.btnJoinRoom.addEventListener('click', () => {
    if (joiningInFlight) return;
    sound.unlock();
    const name = readNameOrWarn();
    if (!name) return;
    const code = els.inputRoomCode.value.trim().toUpperCase();
    if (code.length !== 6) {
      setLandingError('Enter a valid 6-character room code.');
      els.inputRoomCode.focus();
      return;
    }
    setJoinButtonsDisabled(true);
    socket.emit('room:join', { code, name, avatar: state.profile.avatar });
  });

  // Expose reset helper for socket events
  state.resetJoinButtons = () => setJoinButtonsDisabled(false);

  // Unlock game SFX on first user interaction anywhere in the app
  const unlockSfxOnce = () => {
    sound.unlock();
    window.removeEventListener('pointerdown', unlockSfxOnce);
    window.removeEventListener('keydown', unlockSfxOnce);
  };
  window.addEventListener('pointerdown', unlockSfxOnce, { passive: true });
  window.addEventListener('keydown', unlockSfxOnce, { passive: true });

  els.inputName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      if (els.inputRoomCode.value.trim().length === 6) els.btnJoinRoom.click();
      else els.btnCreateRoom.click();
    }
  });

  els.inputRoomCode.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') els.btnJoinRoom.click();
  });

  // Copy invite link
  els.btnCopyLink.addEventListener('click', async () => {
    if (!state.roomCode) return;
    const url = `${window.location.origin}/?room=${state.roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Invite link copied!', 'success');
    } catch {
      window.prompt('Copy invite link:', url);
    }
  });

  // Leave buttons
  const handleLeave = () => {
    socket.emit('room:leave');
  };
  els.btnLobbyLeave.addEventListener('click', handleLeave);
  els.btnGameLeave.addEventListener('click', handleLeave);

  // Mute toggles
  ['btn-landing-mute', 'btn-lobby-mute', 'btn-game-mute'].forEach((id) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener('click', () => {
      sound.toggleMute();
      updateMuteButtons();
    });
  });

  // Lobby settings
  els.settingRounds.addEventListener('change', emitSettings);
  els.settingDrawTime.addEventListener('change', emitSettings);
  els.settingMaxHints.addEventListener('change', emitSettings);
  els.settingCustomOnly.addEventListener('change', emitSettings);
  els.settingCustomWords.addEventListener('input', () => {
    clearTimeout(customWordsDebounce);
    customWordsDebounce = setTimeout(emitSettings, 450);
  });

  els.btnStartGame.addEventListener('click', () => {
    socket.emit('game:start');
  });

  els.btnPlayAgain.addEventListener('click', () => {
    socket.emit('game:play_again');
  });

  // Chat forms
  els.lobbyChatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = els.lobbyChatInput.value.trim();
    if (!text) return;
    socket.emit('chat:guess', { text });
    els.lobbyChatInput.value = '';
  });

  els.gameChatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = els.gameChatInput.value.trim();
    if (!text) return;
    socket.emit('chat:guess', { text });
    els.gameChatInput.value = '';
  });
}

// ---- Socket Event Handlers ----
function bindSocketEvents() {
  socket.on('connect', () => {
    els.connectionBanner.classList.add('hidden');
    // If the socket reconnected after a brief drop/restart while viewing a room,
    // rejoin automatically so the client never sits in a stale ghost room.
    if (state.roomCode && state.profile.name && socket.recovered !== true) {
      const code = state.roomCode;
      state.resetJoinButtons?.();
      socket.emit('room:join', {
        code,
        name: state.profile.name,
        avatar: state.profile.avatar,
      });
    }
  });

  socket.on('disconnect', () => {
    state.resetJoinButtons?.();
    voice.leaveVoice({ notifyServer: false });
    if (state.roomCode) {
      els.connectionBanner.classList.remove('hidden');
    }
  });

  socket.on('voice:status', (status) => {
    voice.setIceStatus(status);
  });

  socket.on('room:joined', ({ code, playerId, roomState, canvasHistory, mask, voiceStatus }) => {
    state.resetJoinButtons?.();
    state.roomCode = code;
    state.playerId = playerId;
    voice.setMyPlayerId(playerId);
    voice.setIceStatus(voiceStatus);
    state.currentMask = mask || '';
    state.assignedWord = null;
    state.remoteLastPoints.clear();
    chatFeed.clear();
    setLandingError('');

    // Keep shareable URL in sync without reloading
    const nextUrl = `${window.location.pathname}?room=${code}`;
    window.history.replaceState({}, '', nextUrl);

    renderRoomState(roomState);
    renderVoiceDock();
    if (Array.isArray(canvasHistory) && canvasHistory.length > 0) {
      drawCanvas.replayHistory(canvasHistory);
    } else {
      drawCanvas.clearLocal();
    }
  });

  socket.on('room:left', () => {
    voice.leaveVoice({ notifyServer: false });
    voice.setMyPlayerId(null);
    state.roomCode = null;
    state.playerId = null;
    state.room = null;
    state.assignedWord = null;
    state.currentMask = '';
    state.lastPhase = null;
    stopTimerLoop();
    drawCanvas.setCanDraw(false);
    drawCanvas.clearLocal();
    window.history.replaceState({}, '', window.location.pathname);
    showView('landing');
  });

  socket.on('room:state', (roomState) => {
    if (!state.playerId || !roomState || roomState.code !== state.roomCode) return;
    renderRoomState(roomState);
    renderVoiceDock();
  });

  socket.on('word:choices', ({ words }) => {
    state.wordChoices = words || [];
    renderWordChoices(state.wordChoices);
  });

  socket.on('word:assigned', ({ word }) => {
    state.assignedWord = word;
    if (state.room && state.room.phase === 'DRAWING' && isDrawer()) {
      els.wordBannerLabel.textContent = 'DRAW THIS WORD';
      els.wordBannerText.textContent = word;
      els.wordBannerText.classList.add('secret');
    }
  });

  socket.on('word:hint', ({ mask }) => {
    state.currentMask = mask || '';
    if (state.room && state.room.phase === 'DRAWING' && !isDrawer()) {
      const lettersCount = state.currentMask.replace(/[^\p{L}\p{N}_]/gu, '').length;
      els.wordBannerLabel.textContent = lettersCount > 0 ? `GUESS THE WORD (${lettersCount})` : 'GUESS THE WORD';
      els.wordBannerText.textContent = state.currentMask;
    }
  });

  socket.on('draw:action', (action) => {
    drawCanvas.applyRemoteAction(action, state.remoteLastPoints);
  });

  socket.on('draw:sync', ({ canvasHistory }) => {
    state.remoteLastPoints.clear();
    drawCanvas.replayHistory(canvasHistory || []);
  });

  socket.on('chat:message', (msg) => {
    chatFeed.appendMessage(msg);
    if (msg.kind === 'correct') {
      sound.playCorrectGuess();
    } else if (msg.kind === 'close') {
      sound.playCloseGuess();
    }
  });

  socket.on('turn:end', ({ word, reason, scores }) => {
    const reasonText = {
      time_up: "TIME'S UP!",
      all_guessed: 'EVERYONE GUESSED IT!',
      drawer_left: 'DRAWER LEFT!',
    }[reason] || 'TURN OVER';

    els.turnEndReason.textContent = reasonText;
    els.turnEndWord.textContent = word || '---';
    els.wordBannerText.textContent = word || '---';
    renderTurnEndScores(els.turnEndScores, scores || []);
    sound.playTurnEnd();
  });

  socket.on('game:end', ({ leaderboard }) => {
    renderGameEndStandings(els.podiumContainer, els.finalLeaderboard, leaderboard || []);
    sound.playGameEnd();
  });

  socket.on('error:notice', ({ code, message }) => {
    state.resetJoinButtons?.();
    if (code === 'NOT_FOUND' && state.roomCode) {
      // Room vanished (e.g., server restart/redeploy) — exit stale room cleanly.
      state.roomCode = null;
      state.playerId = null;
      state.room = null;
      state.lastPhase = null;
      stopTimerLoop();
      drawCanvas.setCanDraw(false);
      drawCanvas.clearLocal();
      window.history.replaceState({}, '', window.location.pathname);
      showView('landing');
    }
    if (!state.roomCode) {
      setLandingError(message);
    }
    showToast(message || 'Something went wrong.', 'error');
  });
}

// ---- Bootstrap ----
renderAvatarStudio();
updateMuteButtons();
initToolbar();
bindUiEvents();
bindVoiceEvents();
bindSocketEvents();
renderVoiceDock();
showView('landing');
