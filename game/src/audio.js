// audio.js — every sound is synthesized with WebAudio: no audio files.
// A slow clockwork-garden pad (root + fifth + drifting scale tones per
// biome), soft ticking, and one-shot effects for keys, shards, gates,
// thorns, portals and sentinels. Starts on first user gesture.

export class GardenAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.muted = false;
    this.musicTimer = null;
    this.musicStep = 0;
    this.biome = null;
    this.started = false;
  }

  /** Create the context inside a user gesture; safe to call repeatedly. */
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.ratio.value = 6;
    this.master.connect(compressor);
    compressor.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.32;
    this.musicGain.connect(this.master);
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.9;
    this.sfxGain.connect(this.master);
    this.started = true;
    return true;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.05);
    }
  }

  /** One enveloped oscillator voice. */
  tone({ freq, type = 'sine', at = 0, dur = 0.3, gain = 0.2, glideTo = null, dest = null }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + at;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, glideTo), t0 + dur);
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.03, dur * 0.2));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(env);
    env.connect(dest ?? this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  /** Filtered noise burst (leaves, shattering, thorn rustle). */
  noise({ at = 0, dur = 0.25, gain = 0.15, freq = 1200, q = 0.8 }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + at;
    const length = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(gain, t0);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    source.connect(filter);
    filter.connect(env);
    env.connect(this.sfxGain);
    source.start(t0);
  }

  // ---- one-shot effects -------------------------------------------------
  step(sprinting) {
    this.noise({ dur: 0.07, gain: sprinting ? 0.05 : 0.03, freq: sprinting ? 900 : 650, q: 0.6 });
  }

  shard(combo = 0) {
    const base = 880 * Math.pow(2, Math.min(combo, 8) / 12);
    this.tone({ freq: base, type: 'sine', dur: 0.22, gain: 0.16 });
    this.tone({ freq: base * 1.5, type: 'sine', at: 0.05, dur: 0.26, gain: 0.1 });
  }

  key() {
    [659.25, 987.77, 1318.5].forEach((freq, i) => {
      this.tone({ freq, type: 'triangle', at: i * 0.09, dur: 0.34, gain: 0.16 });
    });
    this.noise({ dur: 0.12, gain: 0.05, freq: 4200, q: 2 });
  }

  heart() {
    this.tone({ freq: 523.25, type: 'sine', dur: 0.3, gain: 0.16 });
    this.tone({ freq: 783.99, type: 'sine', at: 0.1, dur: 0.42, gain: 0.14 });
  }

  gateLocked() {
    this.tone({ freq: 164.81, type: 'square', dur: 0.16, gain: 0.06 });
    this.tone({ freq: 155.56, type: 'square', at: 0.13, dur: 0.22, gain: 0.06 });
    this.noise({ dur: 0.1, gain: 0.08, freq: 300, q: 1.4 });
  }

  gateOpen() {
    [392, 523.25, 659.25, 783.99].forEach((freq, i) => {
      this.tone({ freq, type: 'triangle', at: i * 0.11, dur: 0.7, gain: 0.15 });
    });
    this.noise({ dur: 0.7, gain: 0.05, freq: 2400, q: 0.5 });
  }

  hurt() {
    this.tone({ freq: 220, type: 'sawtooth', dur: 0.24, gain: 0.1, glideTo: 110 });
    this.noise({ dur: 0.18, gain: 0.1, freq: 500, q: 1 });
  }

  thorn() {
    this.noise({ dur: 0.16, gain: 0.12, freq: 2800, q: 1.6 });
    this.tone({ freq: 311, type: 'triangle', dur: 0.18, gain: 0.08, glideTo: 196 });
  }

  portal() {
    this.tone({ freq: 440, type: 'sine', dur: 0.5, gain: 0.14, glideTo: 1320 });
    this.tone({ freq: 660, type: 'sine', at: 0.08, dur: 0.45, gain: 0.09, glideTo: 1760 });
  }

  switchPress() {
    this.tone({ freq: 196, type: 'square', dur: 0.1, gain: 0.07 });
    this.noise({ at: 0.06, dur: 0.5, gain: 0.06, freq: 700, q: 0.7 });
    this.tone({ freq: 587.33, type: 'triangle', at: 0.22, dur: 0.4, gain: 0.12 });
  }

  shatter() {
    this.noise({ dur: 0.4, gain: 0.2, freq: 1800, q: 0.6 });
    this.noise({ at: 0.05, dur: 0.3, gain: 0.12, freq: 900, q: 0.8 });
    this.tone({ freq: 98, type: 'sine', dur: 0.35, gain: 0.18, glideTo: 55 });
  }

  dash() {
    this.noise({ dur: 0.22, gain: 0.09, freq: 1600, q: 0.7 });
  }

  sentinelAlert() {
    this.tone({ freq: 1046.5, type: 'square', dur: 0.12, gain: 0.05 });
    this.tone({ freq: 1046.5, type: 'square', at: 0.16, dur: 0.12, gain: 0.05 });
  }

  marker() {
    this.tone({ freq: 1174.66, type: 'sine', dur: 0.18, gain: 0.1 });
  }

  uiMove() {
    this.tone({ freq: 740, type: 'sine', dur: 0.07, gain: 0.05 });
  }

  uiSelect() {
    this.tone({ freq: 587.33, type: 'triangle', dur: 0.14, gain: 0.09 });
    this.tone({ freq: 880, type: 'triangle', at: 0.06, dur: 0.2, gain: 0.07 });
  }

  victory() {
    [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5].forEach((freq, i) => {
      this.tone({ freq, type: 'triangle', at: i * 0.16, dur: 0.8, gain: 0.15 });
    });
  }

  defeat() {
    [392, 370, 349.23, 311.13].forEach((freq, i) => {
      this.tone({ freq, type: 'triangle', at: i * 0.24, dur: 0.7, gain: 0.13 });
    });
  }

  // ---- ambient music ----------------------------------------------------
  /**
   * Start (or retune) the ambient loop for a biome: a low root/fifth pad
   * with slow scale tones and a faint clockwork tick every other beat.
   */
  startMusic(biome) {
    this.biome = biome;
    if (!this.ctx || this.musicTimer) return;
    const tick = () => {
      if (!this.ctx || !this.biome) return;
      const { ambientRoot, scale } = this.biome;
      const step = this.musicStep++;
      if (step % 8 === 0) {
        // Pad chord: root, fifth, octave, very slow attack.
        for (const ratio of [1, 1.5, 2]) {
          this.tone({
            freq: ambientRoot * ratio, type: 'triangle', dur: 4.6,
            gain: ratio === 1 ? 0.11 : 0.055, dest: this.musicGain,
          });
        }
      }
      if (step % 2 === 0 && Math.random() < 0.82) {
        const degree = scale[Math.floor(Math.random() * scale.length)];
        const octave = Math.random() < 0.25 ? 4 : 2;
        this.tone({
          freq: ambientRoot * octave * Math.pow(2, degree / 12),
          type: 'sine', dur: 1.7, gain: 0.045, dest: this.musicGain,
        });
      }
      if (step % 4 === 2) {
        // The clockwork heart of the hedge, barely audible.
        this.noise({ dur: 0.03, gain: 0.012, freq: 5200, q: 6 });
      }
    };
    tick();
    this.musicTimer = setInterval(tick, 1150);
  }

  stopMusic() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
  }
}
