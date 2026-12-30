const STORAGE_KEY = 'drawboi_muted';

class SoundManager {
  constructor() {
    this.ctx = null;
    this.muted = this._loadMuted();
  }

  _loadMuted() {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  _ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Unlocks Web Audio inside a user gesture so later game SFX play reliably
   * across Chrome, Safari, and mobile browsers.
   */
  unlock() {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;
    try {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore unlock failures
    }
  }

  isMuted() {
    return this.muted;
  }

  toggleMute() {
    this.muted = !this.muted;
    try {
      localStorage.setItem(STORAGE_KEY, String(this.muted));
    } catch {
      // Ignore storage errors
    }
    return this.muted;
  }

  _tone({ freq, endFreq = null, duration = 0.12, type = 'sine', volume = 0.12, delay = 0 }) {
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playTurnStart() {
    this._tone({ freq: 523.25, duration: 0.12, type: 'triangle', volume: 0.13, delay: 0 });
    this._tone({ freq: 659.25, duration: 0.16, type: 'triangle', volume: 0.13, delay: 0.09 });
  }

  playCorrectGuess() {
    this._tone({ freq: 587.33, duration: 0.1, type: 'triangle', volume: 0.14, delay: 0 });
    this._tone({ freq: 783.99, duration: 0.12, type: 'triangle', volume: 0.14, delay: 0.08 });
    this._tone({ freq: 1046.5, duration: 0.22, type: 'triangle', volume: 0.15, delay: 0.16 });
  }

  playCloseGuess() {
    this._tone({ freq: 392, endFreq: 440, duration: 0.12, type: 'sine', volume: 0.1 });
  }

  playTick() {
    this._tone({ freq: 880, duration: 0.045, type: 'square', volume: 0.04 });
  }

  playTurnEnd() {
    this._tone({ freq: 440, duration: 0.14, type: 'triangle', volume: 0.12, delay: 0 });
    this._tone({ freq: 349.23, duration: 0.24, type: 'triangle', volume: 0.12, delay: 0.12 });
  }

  playGameEnd() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this._tone({ freq, duration: 0.22, type: 'triangle', volume: 0.14, delay: i * 0.1 });
    });
  }
}

export const sound = new SoundManager();
