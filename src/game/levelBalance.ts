import { CellData, FruitType, LevelConfig } from '../types/game';
import { FRUIT_TYPES, FruitWeights } from './matchLogic';

/**
 * Derive the weighted fruit pool for a level from its objectives.
 *
 * Without this, a level that asks for "15 bananas" is a coin flip: the board is
 * filled uniformly from 8 fruit types, so bananas show up far too rarely and the
 * objective can never be reached inside the move budget.
 *
 * The weighting keeps the board readable (all 8 fruits stay in rotation) while
 * making sure the fruits the level actually asks for show up often enough to be
 * collectable — and stay common in the gravity refill so the player can always
 * keep working on the objective.
 */
export function levelFruitWeights(level: LevelConfig): FruitWeights {
  const weights: FruitWeights = {};

  // Baseline: every fruit appears with a small, equal weight.
  for (const fruit of FRUIT_TYPES) weights[fruit] = 1;

  // Collect the fruit objectives and how many of each are required.
  const wanted = new Map<FruitType, number>();
  for (const target of level.targets) {
    if (target.type === 'fruit' && target.fruitType) {
      wanted.set(target.fruitType, (wanted.get(target.fruitType) ?? 0) + target.targetCount);
    }
  }

  // A level that only asks for points / obstacles doesn't need a bias.
  if (wanted.size === 0) return weights;

  const totalWanted = Array.from(wanted.values()).reduce((a, b) => a + b, 0);

  for (const [fruit, count] of wanted) {
    // A clear but controlled bias. The objective fruits must show up often
    // enough that the player can always work on them — otherwise a level that
    // asks for 12 strawberries in 18 moves is a coin flip. The bias stays well
    // below the point where same-colour clusters trigger runaway cascades.
    const share = count / Math.max(1, totalWanted);
    weights[fruit] = 1 + share * 2.2;
  }

  // Non-target fruits keep the baseline weight so the board still plays like a
  // real match-3 and cascades stay under control.
  for (const fruit of FRUIT_TYPES) {
    if (!wanted.has(fruit)) weights[fruit] = 1;
  }

  return weights;
}

/**
 * How many of each target fruit should be pre-placed on the opening board?
 *
 * Roughly a third of the objective is expected to come from the board the player
 * starts with; the rest has to be cleared during the run.
 */
export function levelOpeningFruitCounts(level: LevelConfig): Partial<Record<FruitType, number>> {
  const counts: Partial<Record<FruitType, number>> = {};
  for (const target of level.targets) {
    if (target.type === 'fruit' && target.fruitType) {
      // A solid starting presence: the player should find the objective fruit
      // on the board from the first move, without the board starting pre-clustered.
      counts[target.fruitType] = Math.max(4, Math.ceil(target.targetCount * 0.3));
    }
  }
  return counts;
}

/**
 * Plant a guaranteed amount of each objective fruit on the opening board.
 *
 * The placement is spread out so the player never starts with a free match
 * (which would look like a bug and cost them nothing), and never leaves a
 * 3-in-a-row behind.
 */
export function seedObjectiveFruits(
  grid: CellData[][],
  counts: Partial<Record<FruitType, number>>,
  weights: FruitWeights
): void {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;

  // Candidate cells: normal tiles that can hold a fruit.
  const candidates: { r: number; c: number }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c].tile === 'normal' && grid[r][c].fruit) candidates.push({ r, c });
    }
  }

  // Shuffle so the same fruit isn't always in the same corner.
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  const wouldMatch = (r: number, c: number, fruit: FruitType): boolean => {
    const same = (rr: number, cc: number) =>
      rr >= 0 && rr < rows && cc >= 0 && cc < cols && grid[rr][cc].fruit === fruit;

    // Horizontal: both neighbours on one side, or one on each side.
    if (same(r, c - 1) && same(r, c - 2)) return true;
    if (same(r, c + 1) && same(r, c + 2)) return true;
    if (same(r, c - 1) && same(r, c + 1)) return true;
    // Vertical.
    if (same(r - 1, c) && same(r - 2, c)) return true;
    if (same(r + 1, c) && same(r + 2, c)) return true;
    if (same(r - 1, c) && same(r + 1, c)) return true;
    return false;
  };

  const fruits = Object.keys(counts) as FruitType[];
  let cursor = 0;

  for (const fruit of fruits) {
    let remaining = counts[fruit] ?? 0;
    let guard = 0;

    while (remaining > 0 && guard < candidates.length * 4) {
      guard += 1;
      if (cursor >= candidates.length) {
        cursor = 0;
        // Ran out of safe spots — restart the sweep.
        for (let i = candidates.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
        }
      }

      const spot = candidates[cursor];
      cursor += 1;
      if (!spot) break;

      const cell = grid[spot.r][spot.c];
      if (!cell.fruit) continue;

      // Check the neighbours we'd be overwriting are not part of a 3-line.
      const oldFruit = cell.fruit;
      cell.fruit = fruit;
      const createsMatch = wouldMatch(spot.r, spot.c, fruit);
      cell.fruit = oldFruit;

      if (createsMatch) continue;

      cell.fruit = fruit;
      remaining -= 1;
    }
  }

  // Keep the pool in sync with the board.
  void weights;
}
