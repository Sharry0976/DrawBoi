import { decryptTurnConfig, fetchEncryptedTurnBlob } from './turnCrypto.js';

const FALLBACK_ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

const MODE_STORAGE_KEY = 'drawboi_voice_mode';
const VOLUME_STORAGE_KEY = 'drawboi_voice_volume';
const PASSPHRASE_SESSION_KEY = 'drawboi_turn_passphrase';

export class VoiceManager {
  constructor(socket, {
    onStateChange,
    onSpeakingChange,
    onNotice,
  } = {}) {
    this.socket = socket;
    this.onStateChange = onStateChange || (() => {});
    this.onSpeakingChange = onSpeakingChange || (() => {});
    this.onNotice = onNotice || (() => {});

    this.rtcConfig = { iceServers: FALLBACK_ICE_SERVERS, iceTransportPolicy: 'all' };
    this.turnConfigured = false;
    this.serverTurnConfigured = false;
    this.encryptedTurnAvailable = false;
    this.iceProvider = 'stun-default';
    this.unlockedTurnServer = null;

    this.myPlayerId = null;
    this.joined = false;
    this.listenOnly = false;
    this.muted = false;
    this.deafened = false;
    this.pttActive = false;
    this.mode = this._loadMode(); // 'open' | 'ptt'
    this.masterVolume = this._loadVolume();

    this.localStream = null;
    this.peers = new Map(); // playerId -> { pc, audioEl, remoteStream, pendingIce, localMuted, volume, analyser, source }
    this.audioCtx = null;
    this.localAnalyser = null;
    this.localSource = null;
    this.speakingIds = new Set();
    this.speakingTimer = null;

    this.audioContainer = document.createElement('div');
    this.audioContainer.id = 'voice-audio-pool';
    // Avoid `display: none` — some browsers suspend <audio> playback inside hidden containers.
    this.audioContainer.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none;';
    document.body.appendChild(this.audioContainer);

    this._playbackRetryBound = () => this.resumeAudioPlayback();
    window.addEventListener('pointerdown', this._playbackRetryBound, { passive: true });
    window.addEventListener('keydown', this._playbackRetryBound, { passive: true });

    this._bindSocketEvents();
  }

  _loadMode() {
    try {
      return localStorage.getItem(MODE_STORAGE_KEY) === 'ptt' ? 'ptt' : 'open';
    } catch {
      return 'open';
    }
  }

  _loadVolume() {
    try {
      const val = Number(localStorage.getItem(VOLUME_STORAGE_KEY));
      if (Number.isFinite(val) && val >= 0 && val <= 1) return val;
    } catch {
      // ignore
    }
    return 0.85;
  }

  setMyPlayerId(playerId) {
    this.myPlayerId = playerId;
  }

  getState() {
    return {
      joined: this.joined,
      listenOnly: this.listenOnly,
      muted: this.isEffectivelyMuted(),
      deafened: this.deafened,
      mode: this.mode,
      pttActive: this.pttActive,
      masterVolume: this.masterVolume,
      turnConfigured: this.turnConfigured,
      serverTurnConfigured: this.serverTurnConfigured,
      encryptedTurnAvailable: this.encryptedTurnAvailable,
      unlockedLocally: Boolean(this.unlockedTurnServer),
      iceProvider: this.iceProvider,
      peerCount: this.peers.size,
      peers: [...this.peers.entries()].map(([id, peer]) => ({
        playerId: id,
        localMuted: peer.localMuted,
        volume: peer.volume,
        speaking: this.speakingIds.has(id),
        connState: peer.connState || 'new',
        route: peer.route || '',
      })),
    };
  }

  isEffectivelyMuted() {
    if (this.listenOnly) return true;
    if (this.mode === 'ptt') return !this.pttActive;
    return this.muted;
  }

  _emitState() {
    this.onStateChange(this.getState());
  }

  _ensureAudioContext() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.audioCtx = new AudioCtx();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  _createAnalyser(stream) {
    const ctx = this._ensureAudioContext();
    if (!ctx || !stream) return { source: null, analyser: null };
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.5;
      source.connect(analyser);
      return { source, analyser };
    } catch {
      return { source: null, analyser: null };
    }
  }

  _measureLevel(analyser) {
    if (!analyser) return 0;
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i];
    return sum / data.length;
  }

  _startSpeakingMonitor() {
    if (this.speakingTimer) return;
    this.speakingTimer = setInterval(() => {
      const next = new Set();
      const threshold = 18;

      if (this.joined && !this.isEffectivelyMuted() && this.localAnalyser && this.myPlayerId) {
        if (this._measureLevel(this.localAnalyser) > threshold) {
          next.add(this.myPlayerId);
        }
      }

      for (const [id, peer] of this.peers.entries()) {
        if (peer.analyser && !this.deafened && !peer.localMuted) {
          if (this._measureLevel(peer.analyser) > threshold) {
            next.add(id);
          }
        }
      }

      let changed = next.size !== this.speakingIds.size;
      if (!changed) {
        for (const id of next) {
          if (!this.speakingIds.has(id)) {
            changed = true;
            break;
          }
        }
      }
      if (changed) {
        this.speakingIds = next;
        this.onSpeakingChange(new Set(next));
      }
    }, 120);
  }

  _stopSpeakingMonitor() {
    if (this.speakingTimer) {
      clearInterval(this.speakingTimer);
      this.speakingTimer = null;
    }
    if (this.speakingIds.size > 0) {
      this.speakingIds.clear();
      this.onSpeakingChange(new Set());
    }
  }

  async unlockEncryptedTurn(passphrase, { persistInSession = true } = {}) {
    const blob = await fetchEncryptedTurnBlob();
    const decoded = await decryptTurnConfig(blob, passphrase);
    const turnEntry = {
      urls: decoded.urls,
      ...(decoded.username ? { username: decoded.username } : {}),
      ...(decoded.credential ? { credential: decoded.credential } : {}),
    };
    this.unlockedTurnServer = turnEntry;
    this.rtcConfig = {
      iceServers: [...FALLBACK_ICE_SERVERS, turnEntry],
      iceTransportPolicy: 'all',
    };
    this.turnConfigured = true;
    this.iceProvider = 'encrypted-passphrase';

    if (persistInSession) {
      try {
        sessionStorage.setItem(PASSPHRASE_SESSION_KEY, String(passphrase));
      } catch { /* ignore */ }
    }
    this._emitState();
    return decoded;
  }

  lockEncryptedTurn() {
    this.unlockedTurnServer = null;
    try {
      sessionStorage.removeItem(PASSPHRASE_SESSION_KEY);
    } catch { /* ignore */ }
    if (!this.serverTurnConfigured) {
      this.rtcConfig = { iceServers: FALLBACK_ICE_SERVERS, iceTransportPolicy: 'all' };
      this.turnConfigured = false;
      this.iceProvider = 'stun-default';
    }
    this._emitState();
  }

  setIceStatus(status) {
    if (!status || typeof status !== 'object') return;
    this.encryptedTurnAvailable = Boolean(status.encryptedTurnAvailable);
    this.serverTurnConfigured = Boolean(status.turnConfigured);
    if (this.serverTurnConfigured) {
      this.turnConfigured = true;
      this.iceProvider = typeof status.provider === 'string' ? status.provider : 'static-turn';
    } else if (!this.unlockedTurnServer) {
      this.turnConfigured = false;
      this.iceProvider = 'stun-default';
    }
    this._emitState();
  }

  _requestIceConfigFromServer() {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 5000);
      this.socket.emit('voice:get_ice', (res) => {
        clearTimeout(timer);
        if (res && res.ok) resolve(res);
        else resolve(null);
      });
    });
  }

  async _loadIceConfig() {
    try {
      const data = await this._requestIceConfigFromServer();
      if (!data) return;
      this.encryptedTurnAvailable = Boolean(data.encryptedTurnAvailable);
      this.serverTurnConfigured = Boolean(data.turnConfigured);

      if (data.turnConfigured && Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
        this.rtcConfig = {
          iceServers: data.iceServers,
          iceTransportPolicy: data.iceTransportPolicy === 'relay' ? 'relay' : 'all',
        };
        this.turnConfigured = true;
        this.iceProvider = typeof data.provider === 'string' ? data.provider : 'static-turn';
        return;
      }

      if (this.unlockedTurnServer) {
        this.rtcConfig = {
          iceServers: [...FALLBACK_ICE_SERVERS, this.unlockedTurnServer],
          iceTransportPolicy: 'all',
        };
        this.turnConfigured = true;
        this.iceProvider = 'encrypted-passphrase';
        return;
      }

      if (this.encryptedTurnAvailable) {
        try {
          const savedPass = sessionStorage.getItem(PASSPHRASE_SESSION_KEY);
          if (savedPass) {
            await this.unlockEncryptedTurn(savedPass, { persistInSession: false });
            return;
          }
        } catch {
          try { sessionStorage.removeItem(PASSPHRASE_SESSION_KEY); } catch { /* ignore */ }
        }
      }

      this.rtcConfig = { iceServers: FALLBACK_ICE_SERVERS, iceTransportPolicy: 'all' };
      this.turnConfigured = false;
      this.iceProvider = 'stun-default';
    } catch {
      this.rtcConfig = { iceServers: FALLBACK_ICE_SERVERS, iceTransportPolicy: 'all' };
      this.turnConfigured = false;
      this.iceProvider = 'stun-default';
    }
  }

  resumeAudioPlayback() {
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    for (const peer of this.peers.values()) {
      if (peer.audioEl && peer.audioEl.srcObject && peer.audioEl.paused) {
        peer.audioEl.play().catch(() => {});
      }
    }
  }

  _updatePeerRoute(playerId, peer) {
    if (!peer?.pc?.getStats) return;
    peer.pc.getStats().then((stats) => {
      let selectedPair = null;
      stats.forEach((report) => {
        if (report.type === 'transport' && report.selectedCandidatePairId) {
          selectedPair = stats.get(report.selectedCandidatePairId);
        } else if (!selectedPair && report.type === 'candidate-pair' && report.state === 'succeeded' && report.nominated) {
          selectedPair = report;
        }
      });
      if (!selectedPair) return;
      const local = stats.get(selectedPair.localCandidateId);
      const remote = stats.get(selectedPair.remoteCandidateId);
      const isRelay = local?.candidateType === 'relay' || remote?.candidateType === 'relay';
      const nextRoute = isRelay ? 'relay' : 'direct';
      if (peer.route !== nextRoute && this.peers.get(playerId) === peer) {
        peer.route = nextRoute;
        this._emitState();
      }
    }).catch(() => {});
  }

  async joinVoice() {
    if (this.joined) return;
    this._ensureAudioContext();
    this.resumeAudioPlayback();

    this.listenOnly = false;
    this.localStream = null;

    const icePromise = this._loadIceConfig();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.listenOnly = true;
      this.onNotice('Microphone API unavailable — joined voice in listen-only mode.', 'info');
    } else {
      try {
        this.localStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } catch {
        this.listenOnly = true;
        this.onNotice('Mic blocked or missing — joined voice in listen-only mode.', 'info');
      }
    }

    await icePromise;

    this.joined = true;
    this.muted = false;
    this.pttActive = false;

    if (this.localStream) {
      this._applyTrackEnabled();
      const { source, analyser } = this._createAnalyser(this.localStream);
      this.localSource = source;
      this.localAnalyser = analyser;
    }

    this._startSpeakingMonitor();
    this.socket.emit('voice:join', {
      muted: this.isEffectivelyMuted(),
      listenOnly: this.listenOnly,
    });
    this._emitState();
  }

  leaveVoice({ notifyServer = true } = {}) {
    if (!this.joined && this.peers.size === 0 && !this.localStream) return;

    if (this.joined && notifyServer) {
      this.socket.emit('voice:leave');
    }

    this.joined = false;
    this.listenOnly = false;
    this.pttActive = false;
    this._stopSpeakingMonitor();

    if (this.localSource) {
      try { this.localSource.disconnect(); } catch { /* ignore */ }
      this.localSource = null;
    }
    this.localAnalyser = null;

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) track.stop();
      this.localStream = null;
    }

    for (const playerId of [...this.peers.keys()]) {
      this._closePeer(playerId);
    }

    this._emitState();
  }

  _applyTrackEnabled() {
    if (!this.localStream) return;
    const enabled = !this.isEffectivelyMuted();
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = enabled;
    }
  }

  toggleMute() {
    if (!this.joined || this.listenOnly) return;
    if (this.mode === 'ptt') {
      this.setMode('open');
      this.muted = false;
    } else {
      this.muted = !this.muted;
    }
    this._applyTrackEnabled();
    this.socket.emit('voice:mute', { muted: this.isEffectivelyMuted() });
    this._emitState();
  }

  setMode(mode) {
    const next = mode === 'ptt' ? 'ptt' : 'open';
    if (this.mode === next) return;
    this.mode = next;
    this.pttActive = false;
    try {
      localStorage.setItem(MODE_STORAGE_KEY, next);
    } catch { /* ignore */ }
    if (this.joined) {
      this._applyTrackEnabled();
      this.socket.emit('voice:mute', { muted: this.isEffectivelyMuted() });
    }
    this._emitState();
  }

  setPttActive(active) {
    if (!this.joined || this.listenOnly || this.mode !== 'ptt') return;
    const next = Boolean(active);
    if (this.pttActive === next) return;
    this.pttActive = next;
    this._applyTrackEnabled();
    this.socket.emit('voice:mute', { muted: this.isEffectivelyMuted() });
    this._emitState();
  }

  toggleDeafen() {
    this.deafened = !this.deafened;
    this._applyAllVolumes();
    this._emitState();
  }

  setMasterVolume(vol) {
    const clamped = Math.min(1, Math.max(0, Number(vol)));
    if (!Number.isFinite(clamped)) return;
    this.masterVolume = clamped;
    try {
      localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
    } catch { /* ignore */ }
    this._applyAllVolumes();
    this._emitState();
  }

  togglePeerLocalMute(playerId) {
    const peer = this.peers.get(playerId);
    if (!peer) return;
    peer.localMuted = !peer.localMuted;
    this._applyPeerVolume(peer);
    this._emitState();
  }

  setPeerVolume(playerId, vol) {
    const peer = this.peers.get(playerId);
    if (!peer) return;
    peer.volume = Math.min(1, Math.max(0, Number(vol) || 0));
    this._applyPeerVolume(peer);
    this._emitState();
  }

  _applyPeerVolume(peer) {
    if (!peer.audioEl) return;
    peer.audioEl.volume = this.deafened || peer.localMuted
      ? 0
      : this.masterVolume * peer.volume;
  }

  _applyAllVolumes() {
    for (const peer of this.peers.values()) {
      this._applyPeerVolume(peer);
    }
  }

  _createPeer(targetPlayerId) {
    if (this.peers.has(targetPlayerId)) {
      return this.peers.get(targetPlayerId);
    }

    const pc = new RTCPeerConnection(this.rtcConfig);
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.playsInline = true;
    audioEl.muted = false;
    this.audioContainer.appendChild(audioEl);

    const peer = {
      pc,
      audioEl,
      remoteStream: null,
      analyserStream: null,
      pendingIce: [],
      localMuted: false,
      volume: 1,
      source: null,
      analyser: null,
      connState: 'connecting',
      route: '',
    };
    this._applyPeerVolume(peer);
    this.peers.set(targetPlayerId, peer);

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.socket.emit('voice:ice', {
          targetPlayerId,
          candidate: {
            candidate: e.candidate.candidate,
            sdpMid: e.candidate.sdpMid,
            sdpMLineIndex: e.candidate.sdpMLineIndex,
          },
        });
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams && e.streams[0] ? e.streams[0] : new MediaStream([e.track]);
      peer.remoteStream = stream;
      audioEl.srcObject = stream;
      audioEl.muted = false;
      this._applyPeerVolume(peer);
      audioEl.play().catch(() => {
        this.onNotice('Click anywhere to enable voice audio playback.', 'info');
      });

      // Use a cloned stream for the analyser so Web Audio doesn't interfere with <audio> output in Chromium.
      if (peer.source) {
        try { peer.source.disconnect(); } catch { /* ignore */ }
      }
      if (peer.analyserStream) {
        for (const t of peer.analyserStream.getTracks()) t.stop();
        peer.analyserStream = null;
      }
      try {
        peer.analyserStream = stream.clone();
        const { source, analyser } = this._createAnalyser(peer.analyserStream);
        peer.source = source;
        peer.analyser = analyser;
      } catch {
        peer.source = null;
        peer.analyser = null;
      }
    };

    const syncConnState = () => {
      const state = pc.connectionState || pc.iceConnectionState || 'new';
      if (peer.connState !== state) {
        peer.connState = state;
        if (state === 'connected' || state === 'completed') {
          this._updatePeerRoute(targetPlayerId, peer);
          this.resumeAudioPlayback();
        } else if (state === 'failed') {
          this.onNotice('Voice connection to a peer failed — check TURN/firewall.', 'error');
        }
        this._emitState();
      }
    };
    pc.onconnectionstatechange = syncConnState;
    pc.oniceconnectionstatechange = syncConnState;

    this._emitState();
    return peer;
  }

  _closePeer(playerId) {
    const peer = this.peers.get(playerId);
    if (!peer) return;
    this.peers.delete(playerId);

    if (peer.source) {
      try { peer.source.disconnect(); } catch { /* ignore */ }
    }
    if (peer.analyserStream) {
      for (const t of peer.analyserStream.getTracks()) t.stop();
      peer.analyserStream = null;
    }
    try { peer.pc.close(); } catch { /* ignore */ }
    if (peer.audioEl) {
      peer.audioEl.srcObject = null;
      peer.audioEl.remove();
    }
    if (this.speakingIds.delete(playerId)) {
      this.onSpeakingChange(new Set(this.speakingIds));
    }
    this._emitState();
  }

  async _flushPendingIce(peer) {
    while (peer.pendingIce.length > 0) {
      const cand = peer.pendingIce.shift();
      try {
        await peer.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // Ignore stale candidate errors
      }
    }
  }

  _bindSocketEvents() {
    this.socket.on('voice:peers', async ({ peers }) => {
      if (!this.joined || !Array.isArray(peers)) return;
      for (const info of peers) {
        const peer = this._createPeer(info.playerId);
        if (peer.pc.signalingState !== 'stable') continue;
        try {
          const offer = await peer.pc.createOffer({ offerToReceiveAudio: true });
          await peer.pc.setLocalDescription(offer);
          this.socket.emit('voice:offer', {
            targetPlayerId: info.playerId,
            sdp: { type: offer.type, sdp: offer.sdp },
          });
        } catch {
          this._closePeer(info.playerId);
        }
      }
      this._emitState();
    });

    this.socket.on('voice:peer_joined', ({ playerId }) => {
      if (!this.joined || !playerId || playerId === this.myPlayerId) return;
      // Wait for the newly joined peer to initiate the offer (avoids glare).
      this._createPeer(playerId);
    });

    this.socket.on('voice:peer_left', ({ playerId }) => {
      if (this.peers.has(playerId)) {
        this._closePeer(playerId);
      }
    });

    this.socket.on('voice:offer', async ({ fromPlayerId, sdp }) => {
      if (!this.joined || !fromPlayerId || !sdp) return;
      const peer = this._createPeer(fromPlayerId);
      try {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await this._flushPendingIce(peer);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        this.socket.emit('voice:answer', {
          targetPlayerId: fromPlayerId,
          sdp: { type: answer.type, sdp: answer.sdp },
        });
      } catch {
        this._closePeer(fromPlayerId);
      }
    });

    this.socket.on('voice:answer', async ({ fromPlayerId, sdp }) => {
      const peer = this.peers.get(fromPlayerId);
      if (!peer || !sdp) return;
      try {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await this._flushPendingIce(peer);
      } catch {
        // Ignore stale answer
      }
    });

    this.socket.on('voice:ice', async ({ fromPlayerId, candidate }) => {
      const peer = this.peers.get(fromPlayerId);
      if (!peer || !candidate || !candidate.candidate) return;
      if (!peer.pc.remoteDescription) {
        peer.pendingIce.push(candidate);
        return;
      }
      try {
        await peer.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore invalid/late ICE candidate
      }
    });
  }
}
