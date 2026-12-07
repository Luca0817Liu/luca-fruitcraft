/**
 * Progression test: play the main line like a real player would and verify that
 * levels unlock, stars are awarded and the save data persists.
 *
 *   node scripts/progression.mjs
 */
import { chromium } from 'playwright-core';

const URL = process.env.APP_URL || 'http://127.0.0.1:3000';
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(2500);

// The game boots straight into player mode; only the tutorial needs skipping.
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
  await page.waitForTimeout(400);
}

async function playLevel(maxMoves = 40) {
  for (let i = 0; i < maxMoves; i++) {
    const done = await page.evaluate(() => {
      const api = window.__fruitcraft;
      if (!api) return { error: 'no hook' };
      const s = api.getState();
      const allDone = s.targets.every((t) => t.currentCount >= t.targetCount);
      return { allDone, movesLeft: s.movesLeft, score: s.score };
    });
    if (done?.allDone) return { won: true, ...done };

    const moved = await page.evaluate(() => {
      const api = window.__fruitcraft;
      // A real player aims at the objective, so the bot does the same.
      const move = api.findObjectiveSwap() || api.findLegalSwap();
      if (!move) return null;
      return move;
    });
    if (!moved) break;

    const dragged = await page.evaluate(
      ([r1, c1, r2, c2]) => {
        const api = window.__fruitcraft;
        const a = api.cellToScreen(r1, c1);
        const b = api.cellToScreen(r2, c2);
        return a && b ? { a, b } : null;
      },
      [moved.r1, moved.c1, moved.r2, moved.c2]
    );
    if (!dragged) break;

    await page.mouse.move(dragged.a.x, dragged.a.y);
    await page.mouse.down();
    await page.mouse.move(dragged.b.x, dragged.b.y, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(650);
  }
  const state = await page.evaluate(() => window.__fruitcraft.getState());
  return { won: false, ...state };
}

// --- play level 1 ---
const level1 = await playLevel(40);
check('level 1 can be completed by a player', level1.won, `score ${level1.score ?? 0}`);

// the victory modal should be up
const victory = page.locator('text=顺利通关！');
check('victory modal appears', await victory.isVisible().catch(() => false));

// --- the save data must record the win ---
const save = await page.evaluate(() => {
  const raw = localStorage.getItem('zen_fruit_match_3d_save_v1');
  return raw ? JSON.parse(raw) : null;
});
check(
  'level 1 is recorded as completed with stars',
  !!save?.records?.main_1?.completed && save.records.main_1.stars >= 1,
  save ? `stars=${save.records.main_1?.stars} score=${save.records.main_1?.highScore}` : 'no save'
);
check(
  'level 2 is unlocked',
  Array.isArray(save?.unlockedLevels) && save.unlockedLevels.includes('main_2'),
  save?.unlockedLevels?.join(',')
);
check(
  'player mode is remembered in the save',
  save?.mode === 'play',
  `mode=${save?.mode}`
);

// --- continue to the next level ---
const nextBtn = page.locator('button', { hasText: '下一关' }).first();
const hasNext = await nextBtn.isVisible().catch(() => false);
check('"next level" button is offered', hasNext);
if (hasNext) {
  await nextBtn.click();
  await page.waitForTimeout(1200);
  const state = await page.evaluate(() => window.__fruitcraft.getState());
  check('the next level starts', state.levelId === 'main_2', `level=${state.levelId}`);
  check('the next level resets the score', state.score === 0, `score=${state.score}`);
  // The move budget comes from the level configuration, so read it from the
  // level list instead of hard-coding a number that goes stale.
  const expectedMoves = await page.evaluate(() => {
    const api = window.__fruitcraft;
    return api.getLevelMoves ? api.getLevelMoves() : null;
  });
  check(
    'the next level resets the moves',
    expectedMoves === null ? state.movesLeft > 0 : state.movesLeft === expectedMoves,
    `moves=${state.movesLeft} expected=${expectedMoves}`
  );

  const l2 = await playLevel(40);
  check('level 2 can be completed by a player', l2.won, `score ${l2.score ?? 0}`);
}

// --- the board must never show a hole, even after a full level ---
const integrity = await page.evaluate(() => {
  const api = window.__fruitcraft;
  return { fruits: api.getFruitCount(), meshes: api.getMeshCount() };
});
check(
  'board has no holes after full levels',
  integrity.fruits === integrity.meshes,
  `logic ${integrity.fruits} vs meshes ${integrity.meshes}`
);

check('no runtime errors', errors.length === 0, errors.slice(0, 2).join(' | '));

await page.screenshot({ path: 'scripts/progression-screenshot.png' });
await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) {
  console.log('FAILED:');
  for (const f of failed) console.log(`  - ${f.name}${f.detail ? ` (${f.detail})` : ''}`);
  process.exit(1);
}
