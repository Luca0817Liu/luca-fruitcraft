/**
 * Procedural Web Audio Sound & Music Synthesizer
 * Zero external audio assets (100% procedurally synthesized, zero 404 risk).
 * Provides gentle, warm, relaxing sounds tailored for low-stress decompression.
 */

class SoundEngine {
  private ctx: AudioContext | null = null;
  private soundVolume: number = 0.7;
  private musicVolume: number = 0.5;
  private soundEnabled: boolean = true;
  private musicEnabled: boolean = true;
  private isBgmPlaying: boolean = false;
  private bgmTimer: number | null = null;
  private bgmTheme: string = 'spring';
  private bgmStep: number = 0;
  private noiseNode: AudioNode | null = null;
  /** Cached white-noise buffer, reused for every percussive hit. */
  private noiseBuffer: AudioBuffer | null = null;

  constructor() {
    // AudioContext will be initialized on first user interaction
  }

  private initContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  /**
   * A one-second white-noise buffer.
   *
   * Percussion built from filtered noise sounds like a real drum or shaker;
   * the same hit made from a square wave sounds like a cheap 8-bit bleep. This
   * buffer is what makes the rhythm section feel warm instead of electronic.
   */
  private getNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (this.noiseBuffer) return this.noiseBuffer;

    const length = Math.floor(this.ctx.sampleRate * 0.5);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  public setSoundVolume(vol: number) {
    this.soundVolume = Math.max(0, Math.min(1, vol));
  }

  public setMusicVolume(vol: number) {
    this.musicVolume = Math.max(0, Math.min(1, vol));
  }

  public setSoundEnabled(enabled: boolean) {
    this.soundEnabled = enabled;
  }

  public setMusicEnabled(enabled: boolean) {
    this.musicEnabled = enabled;
    if (!enabled) {
      this.stopBGM();
    } else {
      this.startBGM(this.bgmTheme);
    }
  }

  public playSwap() {
    if (!this.soundEnabled) return;
    this.initContext();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(540, t + 0.08);

    gain.gain.setValueAtTime(this.soundVolume * 0.25, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(t);
    osc.stop(t + 0.09);
  }

  public playInvalid() {
    if (!this.soundEnabled) return;
    this.initContext();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(180, t);
    osc.frequency.linearRampToValueAtTime(120, t + 0.12);

    gain.gain.setValueAtTime(this.soundVolume * 0.2, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(t);
    osc.stop(t + 0.13);
  }

  /**
   * Ascending joyful pentatonic notes for match combos
   */
  public playMatch(combo: number = 1) {
    if (!this.soundEnabled) return;
    this.initContext();
    if (!this.ctx) return;

    // Pentatonic scale frequencies starting around C5
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];
    const index = Math.min(combo - 1, pentatonic.length - 1);
    const freq = pentatonic[index];

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.9, t);
    osc.frequency.exponentialRampToValueAtTime(freq, t + 0.04);

    gain.gain.setValueAtTime(this.soundVolume * 0.35, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);

    // Add a harmonic chime overtone for warmth
    const overtone = this.ctx.createOscillator();
    const overGain = this.ctx.createGain();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, t);
    overGain.gain.setValueAtTime(this.soundVolume * 0.12, t);
    overGain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    overtone.connect(overGain);
    overGain.connect(this.ctx.destination);

    osc.start(t);
    overtone.start(t);
    osc.stop(t + 0.28);
    overtone.stop(t + 0.2);
  }

  public playSpecialCreate() {
    if (!this.soundEnabled) return;
    this.initContext();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const notes = [659.25, 880.0, 1046.5, 1318.51];
    notes.forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const noteTime = t + i * 0.05;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, noteTime);

      gain.gain.setValueAtTime(this.soundVolume * 0.2, noteTime);
      gain.gain.exponentialRampToValueAtTime(0.001, noteTime + 0.22);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(noteTime);
      osc.stop(noteTime + 0.22);
    });
  }

  public playLineExplode() {
    if (!this.soundEnabled) return;
    this.initContext();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(300, t);
    osc.frequency.exponentialRampToValueAtTime(1200, t + 0.15);
    osc.frequency.exponentialRampToValueAtTime(400, t + 0.35);

    // Filter to soften the harshness of sawtooth
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, t);

    gain.gain.setValueAtTime(this.soundVolume * 0.25, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(t);
    osc.stop(t + 0.38);
  }

  public playBomb() {
    if (!this.soundEnabled) return;
    this.initContext();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    // Deep warm bass thud
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.3);

    gain.gain.setValueAtTime(this.soundVolume * 0.45, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(t);
    osc.stop(t + 0.4);
  }

  public playRainbow() {
    if (!this.soundEnabled) return;
    this.initContext();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    // Shimmering celestial arpeggio
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0];
    chord.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const noteTime = t + idx * 0.04;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, noteTime);

      gain.gain.setValueAtTime(this.soundVolume * 0.22, noteTime);
      gain.gain.exponentialRampToValueAtTime(0.001, noteTime + 0.5);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(noteTime);
      osc.stop(noteTime + 0.5);
    });
  }

  public playIceBreak() {
    if (!this.soundEnabled) return;
    this.initContext();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1600, t);
    osc.frequency.exponentialRampToValueAtTime(800, t + 0.12);

    gain.gain.setValueAtTime(this.soundVolume * 0.25, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(t);
    osc.stop(t + 0.14);
  }

  public playHoneyBreak() {
    if (!this.soundEnabled) return;
    this.initContext();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(180, t + 0.18);

    gain.gain.setValueAtTime(this.soundVolume * 0.35, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(t);
    osc.stop(t + 0.2);
  }

  public playVictory() {
    if (!this.soundEnabled) return;
    this.initContext();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    // Major chord fanfare: C - E - G - C5
    const fanfare = [
      { f: 523.25, time: 0 },
      { f: 659.25, time: 0.12 },
      { f: 783.99, time: 0.24 },
      { f: 1046.5, time: 0.36 },
      { f: 1318.51, time: 0.52 },
    ];

    fanfare.forEach(({ f, time }) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const noteTime = t + time;

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, noteTime);

      gain.gain.setValueAtTime(this.soundVolume * 0.3, noteTime);
      gain.gain.exponentialRampToValueAtTime(0.001, noteTime + 0.6);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(noteTime);
      osc.stop(noteTime + 0.6);
    });
  }

  public playUnlockSecret() {
    if (!this.soundEnabled) return;
    this.initContext();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const notes = [440, 554.37, 659.25, 830.61, 880, 1108.73, 1318.51];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const noteTime = t + idx * 0.08;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, noteTime);

      gain.gain.setValueAtTime(this.soundVolume * 0.25, noteTime);
      gain.gain.exponentialRampToValueAtTime(0.001, noteTime + 0.7);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(noteTime);
      osc.stop(noteTime + 0.7);
    });
  }

/**
   * Procedural BGM Loop — bright & bouncy
   *
   * Design notes: an earlier attempt at a "folk" soundtrack used a bamboo
   * flute voice with portamento slides, a band-passed sawtooth pluck and a
   * square-wave clapper. Every one of those choices is a recipe for a cheap,
   * grating 8-bit bleep. This version keeps only what sounds sweet:
   *
   *  - the melody is a pure sine with a soft attack (round, bell-like)
   *  - the harmony is a triangle through a low-pass (no metallic partials)
   *  - the drums are filtered white noise, which reads as a real shaker
   *  - no pitch slides anywhere
   *
   * The result is a warm, cheerful loop that stays out of the way.
   */
  public startBGM(theme: string = 'spring') {
    this.bgmTheme = theme;
    if (!this.musicEnabled) return;
    this.initContext();
    if (!this.ctx || this.isBgmPlaying) return;

    this.isBgmPlaying = true;
    this.bgmStep = 0;
    this.scheduleNextBgmChord();
  }

  public stopBGM() {
    this.isBgmPlaying = false;
    if (this.bgmTimer) {
      window.clearTimeout(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  /**
   * Per-theme musical material.
   *
   * `root` is the tonic, `scale` is the major pentatonic, `beatMs` the pulse
   * and `phrase` the melodic contour that gives each theme its character.
   */
  private getThemeMusic(): {
    root: number;
    scale: number[];
    beatMs: number;
    phrase: number[];
  } {
    // 宫商角徵羽 — the pentatonic, which is both Chinese and universally happy.
    const PENTATONIC = [0, 2, 4, 7, 9];

    switch (this.bgmTheme) {
      case 'ice':
      case 'starlight':
        return {
          root: 523.25, // C5 — crystalline and light
          scale: PENTATONIC,
          beatMs: 250,
          phrase: [0, 2, 4, 3, 2, 0, 1, 3, 4, 3, 1, 0],
        };
      case 'honey':
      case 'sakura':
        return {
          root: 493.88, // B4 — warm and sweet
          scale: PENTATONIC,
          beatMs: 235,
          phrase: [4, 3, 2, 3, 4, 4, 2, 1, 2, 3, 4, 3],
        };
      case 'portal':
      case 'rainbow':
        return {
          root: 587.33, // D5 — sparkly
          scale: PENTATONIC,
          beatMs: 215,
          phrase: [0, 4, 2, 4, 3, 1, 0, 2, 4, 3, 2, 1],
        };
      case 'cloud':
        return {
          root: 440.0, // A4 — soft and floating
          scale: PENTATONIC,
          beatMs: 265,
          phrase: [2, 3, 4, 3, 2, 4, 3, 1, 2, 3, 4, 2],
        };
      case 'night':
        return {
          root: 392.0, // G4 — calm
          scale: PENTATONIC,
          beatMs: 280,
          phrase: [0, 1, 2, 4, 3, 2, 1, 0, 2, 4, 3, 1],
        };
      case 'coral':
        return {
          root: 466.16, // A#4 — gentle sway
          scale: PENTATONIC,
          beatMs: 255,
          phrase: [4, 3, 4, 2, 3, 2, 4, 3, 1, 2, 3, 4],
        };
      default:
        // spring — the cheerful default
        return {
          root: 523.25, // C5
          scale: PENTATONIC,
          beatMs: 240,
          phrase: [0, 2, 3, 4, 3, 2, 0, 1, 2, 4, 3, 2],
        };
    }
  }

  /**
   * A single soft, round voice.
   *
   * `bell` is the pure-sine melody voice, `pad` the triangle harmony,
   * `bass` the low root and `noise` the filtered-noise percussion.
   */
  private playBrightNote(
    freq: number,
    at: number,
    duration: number,
    volume: number,
    flavor: 'bell' | 'pad' | 'bass' | 'noise'
  ) {
    if (!this.ctx) return;
    const ctx = this.ctx;

    if (flavor === 'noise') {
      // A shaker: a burst of white noise through a high-pass, decaying fast.
      const buffer = this.getNoiseBuffer();
      if (!buffer) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const highPass = ctx.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.setValueAtTime(5200, at);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(volume, at + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);

      source.connect(highPass);
      highPass.connect(gain);
      gain.connect(ctx.destination);
      source.start(at);
      source.stop(at + duration + 0.02);
      return;
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    if (flavor === 'bell') {
      // Pure sine with a soft attack — round and sweet, no metallic partials.
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, at);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(4200, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(volume, at + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    } else if (flavor === 'pad') {
      // Triangle through a gentle low-pass: soft body without any buzz.
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, at);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1500, at);
      filter.Q.setValueAtTime(0.5, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(volume, at + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    } else {
      // Rounded low root — a gentle, warm bass.
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, at);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(700, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(volume, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    }

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(at);
    osc.stop(at + duration + 0.03);
  }

  private scheduleNextBgmChord() {
    if (!this.isBgmPlaying || !this.musicEnabled || !this.ctx) return;

    const { root, scale, beatMs, phrase } = this.getThemeMusic();
    const step = this.bgmStep++;
    const t = this.ctx.currentTime;
    const beat = beatMs / 1000;

    const phraseIndex = step % phrase.length;
    const degree = phrase[phraseIndex];
    const melodyFreq = root * Math.pow(2, scale[degree % scale.length] / 12);

    // --- Melody: the round bell voice ---
    this.playBrightNote(melodyFreq, t, beat * 1.35, this.musicVolume * 0.075, 'bell');

    // --- Harmony: a soft chord pad under the melody, refreshed every bar ---
    if (step % 4 === 0) {
      // An I–vi–IV–V style progression keeps the loop feeling forward-moving.
      // These are scale *degrees*, so they have to be looked up in the scale to
      // get a semitone offset — using the degree directly puts the chord
      // outside the pentatonic and the harmony clashes with the melody.
      const progression = [0, 3, 4, 2];
      const chordDegree = degree % scale.length;
      const chordRoot = scale[chordDegree];
      const third = scale[(chordDegree + 2) % scale.length];
      const fifth = scale[(chordDegree + 4) % scale.length];
      const bassDegree = progression[(step / 4) % progression.length];

      const bassFreq = (root / 2) * Math.pow(2, scale[bassDegree % scale.length] / 12);
      this.playBrightNote(bassFreq, t, beat * 3.4, this.musicVolume * 0.05, 'bass');

      this.playBrightNote(
        root * Math.pow(2, chordRoot / 12),
        t,
        beat * 3.2,
        this.musicVolume * 0.022,
        'pad'
      );
      this.playBrightNote(
        root * Math.pow(2, third / 12),
        t,
        beat * 3.2,
        this.musicVolume * 0.016,
        'pad'
      );
      this.playBrightNote(
        root * Math.pow(2, fifth / 12),
        t,
        beat * 3.2,
        this.musicVolume * 0.016,
        'pad'
      );
    }

    // --- Rhythm: a light shaker on every beat plus a soft kick ---
    this.playBrightNote(0, t, 0.055, this.musicVolume * 0.02, 'noise');
    if (step % 4 === 0) {
      // A rounded kick: a short sine drop, no click.
      if (this.ctx) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(110, t);
        osc.frequency.exponentialRampToValueAtTime(58, t + 0.1);
        gain.gain.setValueAtTime(this.musicVolume * 0.07, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.15);
      }
    }

    // Schedule the next beat.
    this.bgmTimer = window.setTimeout(() => {
      this.scheduleNextBgmChord();
    }, beatMs);
  }
}

export const sound = new SoundEngine();
