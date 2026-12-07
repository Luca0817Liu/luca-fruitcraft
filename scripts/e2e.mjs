/**
 * End-to-end smoke test of the player mode.
 *
 *   node scripts/e2e.mjs
 *
 * Drives a real Chrome instance against the dev server:
 *  1. the start menu appears and offers both modes
 *  2. choosing 玩家模式 closes the menu and shows the tutorial
 *  3. the board accepts a drag swap and the move counter goes down
 *  4. the HUD targets react to the swap
 *  5. switching to 外挂乐园 mounts the cheat dock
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
const failedRequests = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('response', (r) => {
  if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`);
});

// Start from a clean slate so the first-run flow is exercised.
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(2500);

// --- 1. the game starts directly in player mode ---
const startMenu = page.locator('text=今天想怎么玩？');
check('no blocking start menu on boot', !(await startMenu.isVisible().catch(() => false)));

const modeState = await page.evaluate(() => window.__fruitcraft?.getState().mode);
check('the game boots in player mode', modeState === 'play', `mode=${modeState}`);

// --- 2. first-time tutorial (it covers the panel, so it goes first) ---
const tutorial = page.locator('text=第一步 · 交换水果');
check('tutorial opens for new players', await tutorial.isVisible().catch(() => false));

for (let i = 0; i < 2; i++) {
  const next = page.locator('button', { hasText: '下一步' }).first();
  if (await next.isVisible().catch(() => false)) {
    await next.click();
    await page.waitForTimeout(300);
  }
}
const startBtn = page.locator('button', { hasText: '开始消除' }).first();
if (await startBtn.isVisible().catch(() => false)) {
  await startBtn.click();
  await page.waitForTimeout(400);
}
check('tutorial can be completed', !(await tutorial.isVisible().catch(() => false)));

// --- 3. the side mode panel is available ---
const panelTab = page.locator('button[title="展开模式面板"]');
check('mode panel tab is present', await panelTab.isVisible().catch(() => false));

if (await panelTab.isVisible().catch(() => false)) {
  await panelTab.click();
  await page.waitForTimeout(500);
}
const panel = page.locator('text=游戏模式');
check('mode panel opens', await panel.isVisible().catch(() => false));

const cheatEntry = page.locator('button').filter({ hasText: '外挂模式' }).first();
check('cheat mode entry is in the panel', await cheatEntry.isVisible().catch(() => false));

// --- 3. the board renders ---
const canvas = page.locator('canvas');
check('3D canvas is mounted', (await canvas.count()) > 0);

const canvasBox = await canvas.first().boundingBox();
check('canvas has a size', !!canvasBox && canvasBox.width > 100 && canvasBox.height > 100,
  canvasBox ? `${Math.round(canvasBox.width)}x${Math.round(canvasBox.height)}` : 'none');

// --- 4. HUD present ---
const movesBefore = await page.locator('text=剩余步数').first().isVisible();
check('HUD shows the move counter', movesBefore);

// --- 5. perform a real, precise drag on the board ---
async function readMoves() {
  const txt = await page
    .locator('span', { hasText: /^\d+$/ })
    .first()
    .textContent()
    .catch(() => null);
  const n = Number((txt || '').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

const before = await readMoves();

/** Drag from one board cell to an adjacent one, using projected coordinates. */
async function dragCell(fromR, fromC, toR, toC) {
  const pts = await page.evaluate(
    ([r1, c1, r2, c2]) => {
      const api = window.__fruitcraft;
      if (!api) return null;
      const a = api.cellToScreen(r1, c1);
      const b = api.cellToScreen(r2, c2);
      if (!a || !b) return null;
      return { a, b };
    },
    [fromR, fromC, toR, toC]
  );
  if (!pts) return false;
  await page.mouse.move(pts.a.x, pts.a.y);
  await page.mouse.down();
  await page.mouse.move(pts.b.x, pts.b.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(1100);
  return true;
}

/** Perform one legal swap (found by the game itself) and wait for it to settle. */
async function playOneLegalMove() {
  const move = await page.evaluate(() => {
    const api = window.__fruitcraft;
    return api ? api.findLegalSwap() : null;
  });
  if (!move) return false;
  return dragCell(move.r1, move.c1, move.r2, move.c2);
}

let movesAfter = before;
for (let attempt = 0; attempt < 6; attempt++) {
  const dragged = await playOneLegalMove();
  movesAfter = await readMoves();
  if (movesAfter !== null && before !== null && movesAfter < before) break;
  if (!dragged) break;
}

check(
  'a legal board swap consumes a move',
  before !== null && movesAfter !== null && movesAfter < before,
  `moves ${before} -> ${movesAfter}`
);

// --- 6. the level reacts (score or target progress changed) ---
const scoreText = await page.locator('text=得分').first().isVisible();
check('HUD shows the score', scoreText);

// --- 6b. play several more moves so a full cascade happens ---
for (let i = 0; i < 5; i++) {
  await playOneLegalMove();
}
const movesAfterMany = await readMoves();
check(
  'several moves can be played in a row',
  movesAfterMany !== null && before !== null && movesAfterMany < before - 1,
  `moves ${before} -> ${movesAfterMany}`
);

// The objective counters must have moved too.
const targetProgress = await page.evaluate(() => {
  const api = window.__fruitcraft;
  if (!api) return null;
  return api.getState().targets.map((t) => `${t.type}:${t.currentCount}/${t.targetCount}`);
});
check(
  'level objectives progress during play',
  !!targetProgress && targetProgress.some((t) => {
    const [, frac] = t.split(':');
    const [cur, goal] = frac.split('/').map(Number);
    return cur > 0;
  }),
  targetProgress ? targetProgress.join('  ') : 'no hook'
);

// The board must not end up with holes: every non-empty tile needs a fruit.
// Compare the number of fruits the logic thinks are on the board with the
// number of meshes the renderer actually holds.
const meshStats = await page.evaluate(() => {
  const api = window.__fruitcraft;
  if (!api) return null;
  return { fruits: api.getFruitCount(), meshes: api.getMeshCount() };
});
check(
  'no holes in the 3D board (logic fruit count == rendered mesh count)',
  !!meshStats && meshStats.meshes === meshStats.fruits,
  meshStats ? `logic ${meshStats.fruits} vs meshes ${meshStats.meshes}` : 'no hook'
);

// --- 7. switch to cheat mode from the side panel ---
const reopenTab = page.locator('button[title="展开模式面板"]');
if (await reopenTab.isVisible().catch(() => false)) {
  await reopenTab.click();
  await page.waitForTimeout(500);
}
const cheatSwitch = page.locator('button').filter({ hasText: '外挂模式' }).first();
const cheatVisible = await cheatSwitch.isVisible().catch(() => false);
check('mode panel can be reopened', cheatVisible);
if (cheatVisible) {
  await cheatSwitch.click();
  await page.waitForTimeout(1000);
}
const cheatDock = page.locator('text=开挂大全');
check('cheat dock appears in cheat mode', await cheatDock.isVisible().catch(() => false));

const modeAfter = await page.evaluate(() => window.__fruitcraft?.getState().mode);
check('the game switches to cheat mode', modeAfter === 'cheat', `mode=${modeAfter}`);

// The cheat dock must not overlap the mode panel.
const overlap = await page.evaluate(() => {
  const dock = document.querySelector('button[title="展开全部 30 大解压开挂神技特权"]');
  // The panel is either expanded (a container) or collapsed (a small tab).
  const panel =
    document.querySelector('[data-testid="mode-panel"]') ||
    document.querySelector('button[title="展开模式面板"]');
  if (!dock || !panel) return { missing: !dock ? 'dock' : 'panel' };
  const a = dock.getBoundingClientRect();
  const b = panel.getBoundingClientRect();
  const intersects = !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
  return { intersects, dockLeft: Math.round(a.left), panelRight: Math.round(b.right) };
});
check(
  'cheat dock does not overlap the mode panel',
  !!overlap && !overlap.missing && !overlap.intersects,
  overlap?.missing
    ? `missing: ${overlap.missing}`
    : overlap
    ? `dock left ${overlap.dockLeft} vs panel right ${overlap.panelRight}`
    : 'not found'
);

await page.screenshot({ path: 'scripts/e2e-cheat-mode.png' });

// --- 7b. and back to player mode ---
const backTab = page.locator('button[title="展开模式面板"]');
if (await backTab.isVisible().catch(() => false)) {
  await backTab.click();
  await page.waitForTimeout(500);
}
const playSwitch = page.locator('button').filter({ hasText: '闯关模式' }).first();
if (await playSwitch.isVisible().catch(() => false)) {
  await playSwitch.click();
  await page.waitForTimeout(1000);
}
const modeBack = await page.evaluate(() => window.__fruitcraft?.getState().mode);
check('the game switches back to player mode', modeBack === 'play', `mode=${modeBack}`);
const dockGone = !(await cheatDock.isVisible().catch(() => false));
check('the cheat dock is hidden again in player mode', dockGone);

// --- 8. no runtime errors ---
const realErrors = errors.filter(
  (e) => !/favicon|DevTools|Download the React|status of 404/i.test(e)
);
check('no runtime errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
check('no failed network requests', failedRequests.length === 0, failedRequests.slice(0, 3).join(' | '));

await page.screenshot({ path: 'scripts/e2e-screenshot.png', fullPage: false });

await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) {
  console.log('FAILED:');
  for (const f of failed) console.log(`  - ${f.name}${f.detail ? ` (${f.detail})` : ''}`);
  process.exit(1);
}
