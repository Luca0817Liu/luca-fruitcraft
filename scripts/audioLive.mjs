/**
 * Live measurement of the BGM in a real browser.
 *
 * The unit test stubs the Web Audio API, which proves what the engine
 * *schedules*. This script proves the browser actually plays it, and measures
 * the real tempo and timbre mix.
 *
 *   node scripts/audioLive.mjs
 */
import { chromium } from 'playwright-core';

const URL = process.env.APP_URL || 'http://127.0.0.1:3000';
const CHROME =
  process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--autoplay-policy=no-user-gesture-required',
  ],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

await page.addInitScript(() => {
  window.__audio = { starts: [], types: [], buffers: 0, bufferSources: 0 };
  const OrigCtx = window.AudioContext;
  window.AudioContext = class extends OrigCtx {
    constructor(...args) {
      super(...args);
      const origOsc = this.createOscillator.bind(this);
      this.createOscillator = () => {
        const osc = origOsc();
        const origStart = osc.start.bind(osc);
        osc.start = (t) => {
          window.__audio.starts.push(t ?? 0);
          window.__audio.types.push(osc.type);
          return origStart(t);
        };
        return osc;
      };
      const origBuf = this.createBuffer.bind(this);
      this.createBuffer = (...a) => {
        window.__audio.buffers++;
        return origBuf(...a);
      };
      const origSrc = this.createBufferSource.bind(this);
      this.createBufferSource = () => {
        window.__audio.bufferSources++;
        return origSrc();
      };
    }
  };
});

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(2500);

// Skip the first-run tutorial.
for (let i = 0; i < 2; i++) {
  const nx = page.locator('button', { hasText: '下一步' }).first();
  if (await nx.isVisible().catch(() => false)) {
    await nx.click();
    await page.waitForTimeout(250);
  }
}
const startBtn = page.locator('button', { hasText: '开始消除' }).first();
if (await startBtn.isVisible().catch(() => false)) {
  await startBtn.click();
  await page.waitForTimeout(300);
}

// Audio may only start after a user gesture.
await page.mouse.click(640, 400);
await page.waitForTimeout(1200);

const before = await page.evaluate(() => window.__audio.starts.length);
await page.waitForTimeout(6000);
const after = await page.evaluate(() => window.__audio.starts.length);

const gaps = await page.evaluate(() => {
  const s = window.__audio.starts;
  if (s.length < 3) return null;
  // Several voices are scheduled on the same beat, so the raw gap list is full
  // of zeros. Collapse identical timestamps first to get one entry per beat.
  const unique = [];
  for (const t of s) {
    if (unique.length === 0 || t - unique[unique.length - 1] > 0.001) {
      unique.push(t);
    }
  }
  const g = [];
  for (let i = 1; i < unique.length; i++) g.push(Math.round((unique[i] - unique[i - 1]) * 1000));
  g.sort((a, b) => a - b);
  return {
    beats: unique.length,
    median: g[Math.floor(g.length / 2)],
    min: g[0],
    max: g[g.length - 1],
  };
});

const waveforms = await page.evaluate(() => [...new Set(window.__audio.types)]);
const buffers = await page.evaluate(() => window.__audio.buffers);
const bufferSources = await page.evaluate(() => window.__audio.bufferSources);

console.log(`notes in 6 s: ${after - before} (${((after - before) / 6).toFixed(2)}/sec)`);
console.log(`distinct beats: ${gaps?.beats}, beat gap (ms): ${JSON.stringify(gaps)}`);
console.log(`waveforms: ${JSON.stringify(waveforms)}`);
console.log(`noise buffers: ${buffers}, buffer sources: ${bufferSources}`);

const failures = [];
if (after - before < 30) failures.push('too few notes scheduled');
if (!gaps || gaps.median < 180 || gaps.median > 340) {
  failures.push(`unexpected beat gap: ${gaps?.median} ms`);
}
if (waveforms.includes('square')) failures.push('square wave present (harsh)');
if (waveforms.includes('sawtooth')) failures.push('sawtooth present (harsh)');
if (bufferSources === 0) failures.push('no noise percussion — the shaker is missing');

await browser.close();

if (failures.length > 0) {
  console.log('\nFAILED:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
console.log('\nLive BGM check passed');
