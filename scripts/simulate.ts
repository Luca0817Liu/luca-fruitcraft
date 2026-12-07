/**
 * Balance / integrity simulator for the player mode.
 *
 *   npx tsx scripts/simulate.ts [gamesPerLevel]
 *
 * Plays every level with a simple greedy bot that always picks the most
 * objective-friendly legal swap, then reports win rate + average stars.
 * It also asserts the board invariants after every single turn.
 */
import { ALL_LEVELS } from '../src/game/levels';
import { createInitialGrid, findMatches, setFruitWeights } from '../src/game/matchLogic';
import {
  levelFruitWeights,
  levelOpeningFruitCounts,
  seedObjectiveFruits,
} from '../src/game/levelBalance';
import { prepareBoard, resolveTurn } from '../src/game/turnEngine';
import { CellData, FruitType, LevelConfig, LevelTarget } from '../src/types/game';

const GAMES_PER_LEVEL = Number(process.argv[2] ?? 30);

function cloneTargets(level: LevelConfig): LevelTarget[] {
  return level.targets.map((t) => ({ ...t, currentCount: 0 }));
}

function scoreSwap(
  grid: CellData[][],
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  level: LevelConfig
): number {
  const a = grid[r1][c1];
  const b = grid[r2][c2];
  if (!a.fruit || !b.fruit) return -1;
  if (a.tile === 'empty' || b.tile === 'empty') return -1;

  if (a.special !== 'none' && b.special !== 'none') return 100;
  if (a.special === 'rainbow' || b.special === 'rainbow') return 90;

  // Try the swap without mutating the real board.
  const fruit = a.fruit;
  const special = a.special;
  a.fruit = b.fruit;
  a.special = b.special;
  b.fruit = fruit;
  b.special = special;

  const groups = findMatches(grid);

  a.fruit = b.fruit;
  a.special = b.special;
  b.fruit = fruit;
  b.special = special;

  if (groups.length === 0) return -1;

  let score = 0;
  for (const group of groups) {
    score += group.cells.length;
    const isTargetFruit = level.targets.some(
      (t) => t.type === 'fruit' && t.fruitType === group.fruit
    );
    if (isTargetFruit) {
      score += group.cells.length * 4;
    } else {
      // Non-target fruit is *not* wasted in a match-3: it is fuel for cascades
      // and for building specials, but it must rank below target fruit.
      score += group.cells.length * 0.4;
    }
    if (group.specialProduced) score += group.specialProduced.type === 'rainbow' ? 10 : 6;
    for (const pt of group.cells) {
      const tile = grid[pt.r][pt.c].tile;
      // Breaking the ice the fruit is sitting on counts fully.
      if (level.targets.some((t) => t.type === 'ice') && (tile === 'ice1' || tile === 'ice2')) {
        score += 6;
      }
      if (level.targets.some((t) => t.type === 'honey')) {
        const neighbours = [
          [pt.r - 1, pt.c],
          [pt.r + 1, pt.c],
          [pt.r, pt.c - 1],
          [pt.r, pt.c + 1],
        ];
        for (const [nr, nc] of neighbours) {
          if (grid[nr]?.[nc]?.tile === 'honey') score += 6;
        }
      }
    }
  }
  return score;
}

function findBestMove(
  grid: CellData[][],
  level: LevelConfig
): { r1: number; c1: number; r2: number; c2: number } | null {
  let best: { r1: number; c1: number; r2: number; c2: number } | null = null;
  let bestScore = 0;
  const rows = grid.length;
  const cols = grid[0].length;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const neighbours = [
        { r, c: c + 1 },
        { r: r + 1, c },
      ];
      for (const n of neighbours) {
        if (n.r >= rows || n.c >= cols) continue;
        const score = scoreSwap(grid, r, c, n.r, n.c, level);
        if (score > bestScore) {
          bestScore = score;
          best = { r1: r, c1: c, r2: n.r, c2: n.c };
        }
      }
    }
  }
  return best;
}

function isWin(targets: LevelTarget[]) {
  return targets.every((t) => t.currentCount >= t.targetCount);
}

interface LevelReport {
  level: string;
  games: number;
  wins: number;
  stars: number[];
  movesLeftOnWin: number[];
  lossProgress?: LevelTarget[];
}

function validateBoard(grid: CellData[][], level: LevelConfig): string | null {
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      const cell = grid[r][c];
      if (cell.tile === 'empty') {
        if (cell.fruit) return `fruit on empty tile ${r},${c}`;
      } else if (cell.tile === 'honey') {
        if (cell.fruit) return `fruit on honey tile ${r},${c}`;
      } else if (!cell.fruit) {
        return `hole at ${r},${c} (tile=${cell.tile})`;
      }
    }
  }
  if (findMatches(grid).length > 0) return 'board settled with a free match';
  if (!level) return null;
  return null;
}

function playGame(level: LevelConfig): {
  win: boolean;
  stars: number;
  movesLeft: number;
  targets: LevelTarget[];
} {
  const grid = createInitialGrid(
    level.rows,
    level.cols,
    level.initialBoard,
    levelFruitWeights(level)
  );
  setFruitWeights(grid, levelFruitWeights(level));
  seedObjectiveFruits(grid, levelOpeningFruitCounts(level), levelFruitWeights(level));
  prepareBoard(grid);

  let targets = cloneTargets(level);
  let movesLeft = level.moves;
  let score = 0;
  let guard = 0;

  while (movesLeft > 0 && !isWin(targets) && guard < 400) {
    guard += 1;
    const move = findBestMove(grid, level);
    if (!move) {
      // Engine auto-shuffles; a freshly prepared board should never get here.
      throw new Error(`${level.id}: no legal move at turn ${level.moves - movesLeft}`);
    }

    const outcome = resolveTurn(grid, move.r1, move.c1, move.r2, move.c2);
    if (!outcome.valid) {
      throw new Error(`${level.id}: engine rejected an allegedly legal move`);
    }

    movesLeft -= 1;
    score += outcome.scoreGain;

    targets = targets.map((t) => {
      if (t.type === 'fruit' && t.fruitType) {
        const gained = outcome.fruitCounts[t.fruitType as FruitType] ?? 0;
        return { ...t, currentCount: t.currentCount + gained };
      }
      if (t.type === 'ice') return { ...t, currentCount: t.currentCount + outcome.iceHits };
      if (t.type === 'honey') {
        return { ...t, currentCount: t.currentCount + outcome.honeyDestroyed };
      }
      if (t.type === 'score') return { ...t, currentCount: score };
      return t;
    });

    const invalid = validateBoard(grid, level);
    if (invalid) throw new Error(`${level.id}: ${invalid}`);
  }

  const win = isWin(targets);
  const stars = !win ? 0 : movesLeft >= 6 ? 3 : movesLeft >= 2 ? 2 : 1;
  return { win, stars, movesLeft, targets };
}

const reports: LevelReport[] = [];

/**
 * Design audit: an objective that asks for more obstacles than the board actually
 * contains is impossible to complete, no matter how well the player plays.
 */
function auditLevel(level: LevelConfig): string[] {
  const grid = createInitialGrid(level.rows, level.cols, level.initialBoard);
  let ice1 = 0;
  let ice2 = 0;
  let honey = 0;
  for (const row of grid) {
    for (const cell of row) {
      if (cell.tile === 'ice1') ice1++;
      else if (cell.tile === 'ice2') ice2++;
      else if (cell.tile === 'honey') honey++;
    }
  }

  // Every ice layer counts as one hit; a honey jar counts once when fully broken.
  const iceHitsAvailable = ice1 + ice2 * 2;
  const honeyAvailable = honey;

  const issues: string[] = [];
  const iceTarget = level.targets.find((t) => t.type === 'ice')?.targetCount ?? 0;
  const honeyTarget = level.targets.find((t) => t.type === 'honey')?.targetCount ?? 0;

  if (iceTarget > iceHitsAvailable) {
    issues.push(`冰块目标 ${iceTarget} > 盘面可破冰次数 ${iceHitsAvailable} (ice1=${ice1}, ice2=${ice2})`);
  }
  if (honeyTarget > honeyAvailable) {
    issues.push(`蜜罐目标 ${honeyTarget} > 盘面蜜罐数 ${honeyAvailable}`);
  }

  // Rough sanity check on the move budget: a match yields roughly 3-6 target fruits.
  const fruitTargets = level.targets.filter((t) => t.type === 'fruit');
  for (const t of fruitTargets) {
    const needed = t.targetCount ?? 0;
    const optimistic = level.moves * 5;
    if (needed > optimistic) {
      issues.push(`水果目标 ${needed} 超出步数预算上限 ${optimistic}`);
    }
  }

  return issues;
}

console.log('\n=== Design audit ===');
let auditFailed = false;
for (const level of ALL_LEVELS) {
  const issues = auditLevel(level);
  if (issues.length > 0) {
    auditFailed = true;
    console.log(`✗ ${level.id} ${level.name}`);
    for (const issue of issues) console.log(`    - ${issue}`);
  }
}
if (!auditFailed) console.log('✓ 所有关卡目标均可在盘面上完成');

for (const level of ALL_LEVELS) {
  const report: LevelReport = {
    level: `${level.id} ${level.name}`,
    games: GAMES_PER_LEVEL,
    wins: 0,
    stars: [0, 0, 0, 0],
    movesLeftOnWin: [],
  };

  let lossProgress: LevelTarget[] | null = null;

  for (let i = 0; i < GAMES_PER_LEVEL; i++) {
    const result = playGame(level);
    if (result.win) {
      report.wins += 1;
      report.stars[result.stars] += 1;
      report.movesLeftOnWin.push(result.movesLeft);
    } else if (!lossProgress) {
      lossProgress = result.targets;
    }
  }

  report.lossProgress = lossProgress ?? undefined;
  reports.push(report);
}

console.log('\n=== FruitCraft balance report (greedy bot) ===\n');
for (const r of reports) {
  const rate = ((r.wins / r.games) * 100).toFixed(0);
  const avgLeft =
    r.movesLeftOnWin.length > 0
      ? (r.movesLeftOnWin.reduce((a, b) => a + b, 0) / r.movesLeftOnWin.length).toFixed(1)
      : '-';
  console.log(
    `${r.level.padEnd(28)} win ${String(r.wins).padStart(3)}/${r.games} (${rate.padStart(3)}%)  ` +
      `stars 1★:${r.stars[1]} 2★:${r.stars[2]} 3★:${r.stars[3]}  avg moves left: ${avgLeft}`
  );
  if (r.lossProgress) {
    const detail = r.lossProgress
      .map((t) => `${t.type}${t.fruitType ? `:${t.fruitType}` : ''} ${t.currentCount}/${t.targetCount}`)
      .join('  ');
    console.log(`${''.padEnd(28)} loss progress → ${detail}`);
  }
}
