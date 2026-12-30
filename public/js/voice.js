import { decryptTurnConfig, fetchEncryptedTurnBlob } from './turnCrypto.js';

const FALLBACK_ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

const MODE_STORAGE_KEY = 'drawboi_voice_mode';
const VOLUME_STORAGE_KEY = 'drawboi_voice_volume';
const PASSPHRASE_SESSION_KEY = 'drawboi_turn_passphrase';
const DISCONNECT_GRACE_MS = 4000;

function serializeSdp(desc) {
  if (!desc) return null;
  if (typeof desc.toJSON === 'function') {
    const json = desc.toJSON();
    if (json?.type && json?.sdp) return { type: json.type, sdp: json.sdp };
  }
  if (desc.type && typeof desc.sdp === 'string') {
    return { type: desc.type, sdp: desc.sdp };
  }
  return null;
}

function serializeIceCandidate(candidate) {
  if (!candidate) return null;
  if (typeof candidate.toJSON === 'function') {
    const json = candidate.toJSON();
    if (json && typeof json.candidate === 'string' && json.candidate.length > 0) {
      return json;
    }
    return null;
  }
  if (typeof candidate.candidate === 'string' && candidate.candidate.length > 0) {
    const out = {
      candidate: candidate.candidate,
      sdpMid: candidate.sdpMid ?? null,
      sdpMLineIndex: candidate.sdpMLineIndex ?? null,
    };
    if (candidate.usernameFragment != null) {
      out.usernameFragment = candidate.usernameFragment;
    }
    return out;
  }
  return null;
}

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
    this.needsAudioUnlock = false;
    this.mode = this._loadMode(); // 'open' | 'ptt'
    this.masterVolume = this._loadVolume();

    this.localStream = null;
    this.peers = new Map();
    this.audioCtx = null;
    this.localAnalyser = null;
    this.localSource = null;
    this.speakingIds = new Set();
    this.speakingTimer = null;

    this.audioContainer = document.createElement('div');
    this.audioContainer.id = 'voice-audio-pool';
    // Visually hidden without `display: none` so browsers never suspend <audio> output.
    this.audioContainer.style.cssText = 'position:fixed;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;left:-9999px;top:0;';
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
      const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
      if (raw === null || raw === '') return 0.85;
      const val = Number(raw);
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
      needsAudioUnlock: this.needsAudioUnlock,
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
      source.connect(analyser);
      return { source, analyser, data: new Uint8Array(analyser.frequencyBinCount) };
    } catch (err) {
      console.warn('[voice] Analyser setup failed:', err?.message || err);
      return { source: null, analyser: null, data: null };
    }
  }

  _measureRms(analyser, data) {
    if (!analyser || !data) return 0;
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / data.length);
  }

  _startSpeakingMonitor() {
    if (this.speakingTimer) return;
    this.speakingTimer = setInterval(() => {
      const next = new Set();
      const threshold = 0.03;

      if (this.joined && !this.isEffectivelyMuted() && this.localAnalyser && this.myPlayerId) {
        if (this._measureRms(this.localAnalyser, this.localAnalyserData) > threshold) {
          next.add(this.myPlayerId);
        }
      }

      for (const [id, peer] of this.peers.entries()) {
        if (peer.analyser && !this.deafened && !peer.localMuted) {
          if (this._measureRms(peer.analyser, peer.analyserData) > threshold) {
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

  _tryPlayAudio(audioEl) {
    if (!audioEl || !audioEl.srcObject) return;
    audioEl.muted = false;
    const p = audioEl.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (this.needsAudioUnlock) {
          this.needsAudioUnlock = false;
          this._emitState();
        }
      }).catch((err) => {
        console.warn('[voice] Audio playback blocked:', err?.name || err?.message || err);
        if (!this.needsAudioUnlock) {
          this.needsAudioUnlock = true;
          this.onNotice('Browser blocked voice playback — tap "Enable Audio".', 'info');
          this._emitState();
        }
      });
    }
  }

  resumeAudioPlayback() {
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    for (const peer of this.peers.values()) {
      if (peer.audioEl && peer.audioEl.srcObject && peer.audioEl.paused) {
        this._tryPlayAudio(peer.audioEl);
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
        console.log(`[voice] peer ${playerId.slice(0, 6)} connected via ${nextRoute}`);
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
    this.needsAudioUnlock = false;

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
      } catch (err) {
        this.listenOnly = true;
        console.warn('[voice] Mic unavailable, joining listen-only:', err?.name || err?.message || err);
        this.onNotice('Mic blocked or missing — joined voice in listen-only mode.', 'info');
      }
    }

    await icePromise;

    this.joined = true;
    this.muted = false;
    this.pttActive = false;

    console.log(
      `[voice] joined (provider=${this.iceProvider}, policy=${this.rtcConfig.iceTransportPolicy}, listenOnly=${this.listenOnly}, tracks=${this.localStream ? this.localStream.getAudioTracks().length : 0})`,
    );

    if (this.localStream) {
      this._applyTrackEnabled();
      const { source, analyser, data } = this._createAnalyser(this.localStream);
      this.localSource = source;
      this.localAnalyser = analyser;
      this.localAnalyserData = data;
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
    this.needsAudioUnlock = false;
    this._stopSpeakingMonitor();

    if (this.localSource) {
      try { this.localSource.disconnect(); } catch { /* ignore */ }
      this.localSource = null;
    }
    this.localAnalyser = null;
    this.localAnalyserData = null;

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) track.stop();
      this.localStream = null;
    }

    for (const playerId of [...this.peers.keys()]) {
      this._closePeer(playerId);
    }

    this._emitState();
  }

  async retryAudio() {
    if (!this.joined) return;
    this.resumeAudioPlayback();
    const targets = [...this.peers.keys()];
    for (const playerId of targets) {
      const peer = this.peers.get(playerId);
      if (!peer) continue;
      if (peer.connState === 'failed' || peer.connState === 'disconnected') {
        this._triggerIceRestart(playerId, peer, true);
      } else if (peer.audioEl?.srcObject) {
        this._tryPlayAudio(peer.audioEl);
      }
    }
    this.onNotice('Retrying voice audio connections...', 'info');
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

  async _triggerIceRestart(targetPlayerId, peer, force = false) {
    if (!this.joined || this.peers.get(targetPlayerId) !== peer) return;
    if (!force && peer.iceRestartAttempts >= 2) {
      peer.connState = 'failed';
      this.onNotice('Voice connection failed between networks — check TURN relay.', 'error');
      this._emitState();
      return;
    }
    peer.iceRestartAttempts += 1;
    peer.signalQueue = peer.signalQueue.then(async () => {
      if (!this.joined || this.peers.get(targetPlayerId) !== peer) return;
      try {
        peer.pc.restartIce?.();
        peer.makingOffer = true;
        const offer = await peer.pc.createOffer({ iceRestart: true });
        await peer.pc.setLocalDescription(offer);
        const sdp = serializeSdp(peer.pc.localDescription || offer);
        if (sdp) {
          this.socket.emit('voice:offer', { targetPlayerId, sdp });
        }
      } catch (err) {
        console.warn('[voice] ICE restart failed:', err?.message || err);
      } finally {
        peer.makingOffer = false;
      }
    });
  }

  _handleConnStateChange(targetPlayerId, peer) {
    if (this.peers.get(targetPlayerId) !== peer) return;
    const connState = peer.pc.connectionState;
    const iceState = peer.pc.iceConnectionState;
    const effective = (connState && connState !== 'new') ? connState : (iceState || 'new');

    if (peer.connState !== effective) {
      peer.connState = effective;
      console.log(`[voice] peer ${targetPlayerId.slice(0, 6)} state: conn=${connState}, ice=${iceState}`);
    }

    if (effective === 'connected' || effective === 'completed') {
      if (peer.disconnectTimer) {
        clearTimeout(peer.disconnectTimer);
        peer.disconnectTimer = null;
      }
      peer.iceRestartAttempts = 0;
      this._updatePeerRoute(targetPlayerId, peer);
      this.resumeAudioPlayback();
      this._emitState();
      return;
    }

    if (effective === 'failed') {
      if (peer.disconnectTimer) {
        clearTimeout(peer.disconnectTimer);
        peer.disconnectTimer = null;
      }
      this._triggerIceRestart(targetPlayerId, peer);
      this._emitState();
      return;
    }

    if (effective === 'disconnected') {
      if (!peer.disconnectTimer) {
        peer.disconnectTimer = setTimeout(() => {
          peer.disconnectTimer = null;
          if (this.peers.get(targetPlayerId) !== peer) return;
          if (peer.pc.connectionState === 'disconnected' || peer.pc.iceConnectionState === 'disconnected') {
            this._triggerIceRestart(targetPlayerId, peer);
          }
        }, DISCONNECT_GRACE_MS);
      }
    }

    this._emitState();
  }

  _createPeer(targetPlayerId) {
    if (this.peers.has(targetPlayerId)) {
      return this.peers.get(targetPlayerId);
    }

    const myId = this.myPlayerId || '';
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
      isPolite: myId > targetPlayerId,
      makingOffer: false,
      ignoreOffer: false,
      remoteDescriptionSet: false,
      pendingIce: [],
      signalQueue: Promise.resolve(),
      iceRestartAttempts: 0,
      disconnectTimer: null,
      localMuted: false,
      volume: 1,
      source: null,
      analyser: null,
      analyserData: null,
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
      const candidate = serializeIceCandidate(e.candidate);
      if (candidate) {
        this.socket.emit('voice:ice', { targetPlayerId, candidate });
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams?.[0] || (e.track ? new MediaStream([e.track]) : null);
      if (!stream) return;
      peer.remoteStream = stream;
      audioEl.srcObject = stream;
      this._applyPeerVolume(peer);
      this._tryPlayAudio(audioEl);
      console.log(`[voice] received remote audio track from ${targetPlayerId.slice(0, 6)} (readyState=${e.track?.readyState}, muted=${e.track?.muted})`);

      if (e.track && typeof e.track.addEventListener === 'function') {
        e.track.addEventListener('unmute', () => {
          console.log(`[voice] remote audio track unmuted from ${targetPlayerId.slice(0, 6)}`);
          this._tryPlayAudio(audioEl);
        });
      }

      if (peer.source) {
        try { peer.source.disconnect(); } catch { /* ignore */ }
      }
      const { source, analyser, data } = this._createAnalyser(stream);
      peer.source = source;
      peer.analyser = analyser;
      peer.analyserData = data;
    };

    pc.onconnectionstatechange = () => this._handleConnStateChange(targetPlayerId, peer);
    pc.oniceconnectionstatechange = () => this._handleConnStateChange(targetPlayerId, peer);

    this._emitState();
    return peer;
  }

  _closePeer(playerId) {
    const peer = this.peers.get(playerId);
    if (!peer) return;
    this.peers.delete(playerId);

    if (peer.disconnectTimer) {
      clearTimeout(peer.disconnectTimer);
      peer.disconnectTimer = null;
    }
    if (peer.source) {
      try { peer.source.disconnect(); } catch { /* ignore */ }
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
    if (!peer.remoteDescriptionSet || peer.pendingIce.length === 0) return;
    const queued = peer.pendingIce.splice(0, peer.pendingIce.length);
    for (const cand of queued) {
      try {
        await peer.pc.addIceCandidate(cand);
      } catch (err) {
        console.warn('[voice] Failed to add buffered ICE candidate:', err?.message || err);
      }
    }
  }

  _initiateOffer(targetPlayerId) {
    const peer = this._createPeer(targetPlayerId);
    peer.signalQueue = peer.signalQueue.then(async () => {
      if (!this.joined || this.peers.get(targetPlayerId) !== peer) return;
      try {
        peer.makingOffer = true;
        const offer = await peer.pc.createOffer();
        await peer.pc.setLocalDescription(offer);
        const sdp = serializeSdp(peer.pc.localDescription || offer);
        if (sdp) {
          this.socket.emit('voice:offer', { targetPlayerId, sdp });
        }
      } catch (err) {
        console.warn('[voice] Offer creation failed:', err?.message || err);
      } finally {
        peer.makingOffer = false;
      }
    });
  }

  _bindSocketEvents() {
    this.socket.on('voice:peers', ({ peers }) => {
      if (!this.joined || !Array.isArray(peers)) return;
      for (const info of peers) {
        if (!info?.playerId || info.playerId === this.myPlayerId) continue;
        this._initiateOffer(info.playerId);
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

    this.socket.on('voice:offer', ({ fromPlayerId, sdp }) => {
      if (!this.joined || !fromPlayerId || !sdp) return;
      const peer = this._createPeer(fromPlayerId);
      peer.signalQueue = peer.signalQueue.then(async () => {
        if (!this.joined || this.peers.get(fromPlayerId) !== peer) return;
        const pc = peer.pc;
        try {
          const offerCollision = peer.makingOffer || pc.signalingState !== 'stable';
          peer.ignoreOffer = !peer.isPolite && offerCollision;
          if (peer.ignoreOffer) return;

          if (offerCollision && peer.isPolite && pc.signalingState !== 'stable') {
            try { await pc.setLocalDescription({ type: 'rollback' }); } catch { /* ignore */ }
          }

          await pc.setRemoteDescription(sdp);
          peer.remoteDescriptionSet = true;
          await this._flushPendingIce(peer);

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          const outSdp = serializeSdp(pc.localDescription || answer);
          if (outSdp) {
            this.socket.emit('voice:answer', { targetPlayerId: fromPlayerId, sdp: outSdp });
          }
        } catch (err) {
          console.warn('[voice] Offer handling failed:', err?.message || err);
        }
      });
    });

    this.socket.on('voice:answer', ({ fromPlayerId, sdp }) => {
      const peer = this.peers.get(fromPlayerId);
      if (!peer || !sdp) return;
      peer.signalQueue = peer.signalQueue.then(async () => {
        if (this.peers.get(fromPlayerId) !== peer) return;
        try {
          await peer.pc.setRemoteDescription(sdp);
          peer.remoteDescriptionSet = true;
          await this._flushPendingIce(peer);
        } catch (err) {
          console.warn('[voice] Answer handling failed:', err?.message || err);
        }
      });
    });

    this.socket.on('voice:ice', ({ fromPlayerId, candidate }) => {
      const peer = this.peers.get(fromPlayerId);
      if (!peer || !candidate || !candidate.candidate) return;
      peer.signalQueue = peer.signalQueue.then(async () => {
        if (this.peers.get(fromPlayerId) !== peer || peer.ignoreOffer) return;
        if (!peer.remoteDescriptionSet) {
          peer.pendingIce.push(candidate);
          return;
        }
        try {
          await peer.pc.addIceCandidate(candidate);
        } catch (err) {
          console.warn('[voice] ICE add failed:', err?.message || err);
        }
      });
    });
  }
}
