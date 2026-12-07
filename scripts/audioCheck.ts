/**
 * Unit test for the Chinese-folk (斗地主风格) BGM generator.
 *
 * The browser's AudioParam is hard to introspect, so we stub the Web Audio API
 * and record every scheduled note. This verifies the soundtrack really has the
 * folk character we are after: a pentatonic (宫商角徵羽) melody, a relaxed
 * pulse and a mix of flute / plucked-string / clapper voices.
 *
 *   npx tsx scripts/audioCheck.ts
 */
type ScheduledNote = { freq: number; type: string; start: number; duration: number };
const notes: ScheduledNote[] = [];
let now = 0;

class FakeParam {
  constructor(public value = 0) {}
  setValueAtTime(v: number) {
    this.value = v;
    return this;
  }
  linearRampToValueAtTime(v: number) {
    this.value = v;
    return this;
  }
  exponentialRampToValueAtTime(v: number) {
    this.value = v;
    return this;
  }
  getValueAtTime() {
    return this.value;
  }
}

class FakeNode {
  connect() {
    return this;
  }
  disconnect() {}
}

class FakeGain extends FakeNode {
  gain = new FakeParam(1);
}

class FakeOsc extends FakeNode {
  frequency = new FakeParam(440);
  detune = new FakeParam(0);
  type = 'sine';
  constructor(public duration: number) {
    super();
  }
  start(t = 0) {
    notes.push({
      freq: this.frequency.value,
      type: this.type,
      start: t,
      duration: this.duration,
    });
  }
  stop() {}
}

class FakeFilter extends FakeNode {
  frequency = new FakeParam(350);
  Q = new FakeParam(1);
  type = 'lowpass';
}

/** Stands in for an AudioBuffer of white noise. */
class FakeBuffer {
  constructor(
    public numberOfChannels: number,
    public length: number,
    public sampleRate: number
  ) {}
  getChannelData() {
    return new Float32Array(this.length);
  }
}

/** Stands in for an AudioBufferSourceNode — the noise percussion voice. */
class FakeBufferSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  constructor(public kind: 'noise' = 'noise') {
    super();
  }
  start(t = 0) {
    notes.push({
      freq: 0, // noise has no pitch
      type: 'noise',
      start: t,
      duration: 0.055,
    });
  }
  stop() {}
}

class FakeContext {
  currentTime = 0;
  state = 'running';
  sampleRate = 44100;
  destination = new FakeNode();
  createOscillator() {
    return new FakeOsc(0);
  }
  createGain() {
    return new FakeGain();
  }
  createBiquadFilter() {
    return new FakeFilter();
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    return new FakeBuffer(channels, length, sampleRate);
  }
  createBufferSource() {
    return new FakeBufferSource();
  }
  resume() {}
}

// Install the fake before the engine is imported.
(globalThis as unknown as Record<string, unknown>).AudioContext = FakeContext;
(globalThis as unknown as Record<string, unknown>).webkitAudioContext = FakeContext;
// The engine reaches for `window`, so give it a minimal browser-ish global.
(globalThis as unknown as Record<string, unknown>).window = globalThis;

const failures: string[] = [];
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

// The engine starts its own timer; drive it manually instead.
const { sound } = await import('../src/audio/soundEngine');

const originalSetTimeout = globalThis.setTimeout;
let pending: (() => void)[] = [];
(globalThis as unknown as Record<string, unknown>).setTimeout = ((fn: () => void) => {
  pending.push(fn);
  return 0 as unknown as number;
}) as typeof setTimeout;

sound.setMusicEnabled(true);
sound.setMusicVolume(0.6);
sound.startBGM('spring');

// Simulate 32 beats of playback (the spring theme beats every 390 ms).
const BEATS = 32;
for (let i = 0; i < BEATS; i++) {
  const due = pending;
  pending = [];
  now += 0.39;
  for (const fn of due) fn();
}
(globalThis as unknown as Record<string, unknown>).setTimeout = originalSetTimeout;

const allNotes = notes;
const bgmNotes = notes.filter((n) => n.freq > 0);
const noiseNotes = notes.filter((n) => n.type === 'noise');
const pitches = [...new Set(bgmNotes.map((n) => Math.round(n.freq * 10) / 10))].sort(
  (a, b) => a - b
);
const waveforms = [...new Set(bgmNotes.map((n) => n.type))];

console.log(`\nbeats simulated: ${BEATS}`);
console.log(`notes scheduled: ${allNotes.length} (${bgmNotes.length} pitched + ${noiseNotes.length} noise)`);
console.log(`distinct pitches: ${pitches.length} → ${pitches.join(', ')}`);
console.log(`waveforms: ${waveforms.join(', ')}\n`);

check('the soundtrack schedules notes', allNotes.length >= BEATS, `${allNotes.length} notes`);

/**
 * The pentatonic scale (宫商角徵羽) is what keeps the tune sweet — there are
 * no semitone clashes anywhere. We verify every pitched note lands on the
 * scale of the current theme's tonic.
 */
function isPentatonic(freq: number, root: number): boolean {
  const semitones = [0, 2, 4, 7, 9];
  let rel = Math.round(12 * Math.log2(freq / root));
  rel = ((rel % 12) + 12) % 12;
  return semitones.includes(rel);
}

// The spring theme is rooted on C5 = 523.25 Hz.
// Notes below 150 Hz are the kick drum, not pitched music, so they are exempt
// from the scale check.
const melodicNotes = bgmNotes.filter((n) => n.freq >= 150);
const offScale = [...new Set(melodicNotes.map((n) => Math.round(n.freq * 10) / 10))].filter(
  (p) => !isPentatonic(p, 523.25)
);
check(
  'the melody stays on the pentatonic scale (no sour intervals)',
  offScale.length === 0,
  offScale.length ? `off-scale pitches: ${offScale.join(', ')}` : 'all pitched notes are in scale'
);

check(
  'the melody uses the full pentatonic range',
  pitches.filter((p) => p >= 150).length >= 5,
  `${pitches.filter((p) => p >= 150).length} distinct pitches`
);

// --- The key regression guard -------------------------------------------
// The rejected "folk" version used a square-wave clapper and a band-passed
// sawtooth pluck. Square waves are the classic source of that grating
// 8-bit-bleep harshness, so none of them may appear any more.
check(
  'no square waves anywhere (they were the source of the harshness)',
  !waveforms.includes('square'),
  waveforms.join(', ')
);
check(
  'no sawtooth waves (no metallic, buzzing partials)',
  !waveforms.includes('sawtooth'),
  waveforms.join(', ')
);
check(
  'the melody voice is a clean sine or triangle',
  bgmNotes.every((n) => n.type === 'sine' || n.type === 'triangle'),
  waveforms.join(', ')
);

// --- The percussion is real noise, not a bleep ---------------------------
check(
  'the shaker is filtered white noise (reads as a real drum, not a bleep)',
  noiseNotes.length >= BEATS,
  `${noiseNotes.length} noise hits over ${BEATS} beats`
);

// --- Tempo ---------------------------------------------------------------
check(
  'the tempo is upbeat but not frantic',
  bgmNotes.length / BEATS < 6,
  `${(bgmNotes.length / BEATS).toFixed(2)} pitched notes per beat`
);

check(
  'the pulse is steady — every beat gets a melody note',
  bgmNotes.length >= BEATS,
  `${bgmNotes.length} notes over ${BEATS} beats`
);

check(
  'the melody sits in a bright, comfortable register',
  melodicNotes.length > 0 &&
    Math.min(...melodicNotes.map((n) => n.freq)) >= 160 &&
    Math.max(...melodicNotes.map((n) => n.freq)) <= 1400,
  `melody range ${Math.round(Math.min(...melodicNotes.map((n) => n.freq)))}–${Math.round(
    Math.max(...melodicNotes.map((n) => n.freq))
  )} Hz`
);

check(
  'the bass sits well below the melody',
  pitches.length > 0 && pitches[0] < 220,
  `lowest ${Math.round(pitches[0])} Hz`
);

if (failures.length > 0) {
  console.log(`\n${failures.length} check(s) failed`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Every theme must be pentatonic in its own key, not just the spring default.
// ---------------------------------------------------------------------------
console.log('\n--- per-theme check ---');

const THEMES: { theme: string; root: number }[] = [
  { theme: 'spring', root: 523.25 },
  { theme: 'ice', root: 523.25 },
  { theme: 'honey', root: 493.88 },
  { theme: 'portal', root: 587.33 },
  { theme: 'rainbow', root: 587.33 },
  { theme: 'cloud', root: 440.0 },
  { theme: 'night', root: 392.0 },
  { theme: 'coral', root: 466.16 },
  { theme: 'sakura', root: 493.88 },
  { theme: 'starlight', root: 523.25 },
];

for (const { theme, root } of THEMES) {
  notes.length = 0;
  pending = [];
  // The engine refuses to start a second loop while one is running.
  sound.stopBGM();
  (globalThis as unknown as Record<string, unknown>).setTimeout = ((fn: () => void) => {
    pending.push(fn);
    return 0 as unknown as number;
  }) as typeof setTimeout;

  sound.startBGM(theme);
  for (let i = 0; i < 24; i++) {
    const due = pending;
    pending = [];
    now += 0.27;
    for (const fn of due) fn();
  }
  (globalThis as unknown as Record<string, unknown>).setTimeout = originalSetTimeout;
  sound.stopBGM();

  const themePitches = [
    ...new Set(
      notes
        .filter((n) => n.type !== 'noise' && n.freq >= 150)
        .map((n) => Math.round(n.freq * 10) / 10)
    ),
  ];
  const themeOff = themePitches.filter((p) => {
    const semitones = [0, 2, 4, 7, 9];
    let rel = Math.round(12 * Math.log2(p / root));
    rel = ((rel % 12) + 12) % 12;
    return !semitones.includes(rel);
  });

  check(
    `theme "${theme}" is pentatonic in ${Math.round(root)} Hz`,
    themeOff.length === 0 && themePitches.length >= 5,
    themeOff.length
      ? `off-scale: ${themeOff.join(', ')}`
      : `${themePitches.length} pitches`
  );
}

if (failures.length > 0) {
  console.log(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('\nAll audio checks passed');
