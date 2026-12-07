import { CellData, FruitType, SpecialType } from '../types/game';
import {
  DropAnimation,
  applyGravityAndRefill,
  clearCellFruit,
  damageNeighborObstacles,
  ensurePlayable,
  expandSpecialChain,
  findMatches,
  getSpecialComboExplosion,
  getSpecialExplosionCells,
  hasPossibleMove,
  shuffleBoard,
} from './matchLogic';

export interface TurnSpecial {
  r: number;
  c: number;
  type: SpecialType;
  fruit: FruitType;
}

export interface TurnStep {
  /** Fruits removed in this cascade (already de-duplicated). */
  cleared: { r: number; c: number; fruit: FruitType }[];
  /** Special fruits born in this cascade. */
  specials: TurnSpecial[];
  ice: { r: number; c: number }[];
  honey: { r: number; c: number; destroyed: boolean }[];
  drops: DropAnimation[];
  points: number;
  combo: number;
}

export interface TurnOutcome {
  valid: boolean;
  steps: TurnStep[];
  scoreGain: number;
  fruitCounts: Partial<Record<FruitType, number>>;
  iceHits: number;
  honeyDestroyed: number;
  maxCombo: number;
  shuffled: boolean;
}

export interface ResolveOptions {
  /** Cheat: allow a swap that makes no match (free-swap wand). */
  allowNoMatch?: boolean;
  /** Cheat: when a no-match swap happens, blast a 3x3 and leave a bomb behind. */
  godBlast?: boolean;
}

function emptyOutcome(): TurnOutcome {
  return {
    valid: false,
    steps: [],
    scoreGain: 0,
    fruitCounts: {},
    iceHits: 0,
    honeyDestroyed: 0,
    maxCombo: 0,
    shuffled: false,
  };
}

function swapCells(grid: CellData[][], r1: number, c1: number, r2: number, c2: number) {
  const a = grid[r1][c1];
  const b = grid[r2][c2];

  const fruit = a.fruit;
  const special = a.special;
  const id = a.id;

  a.fruit = b.fruit;
  a.special = b.special;
  a.id = b.id;

  b.fruit = fruit;
  b.special = special;
  b.id = id;
}

function dedupe(cells: { r: number; c: number }[]): { r: number; c: number }[] {
  const map = new Map<string, { r: number; c: number }>();
  for (const pt of cells) map.set(`${pt.r}_${pt.c}`, pt);
  return Array.from(map.values());
}

/**
 * Pure turn resolver: validates a swap, then runs the whole cascade
 * (match → special chain → obstacle damage → gravity → new matches …).
 *
 * It mutates `grid` in place and returns an ordered list of animation steps so
 * the view layer can replay them while the logic has already settled.
 */
export function resolveTurn(
  grid: CellData[][],
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  options: ResolveOptions = {}
): TurnOutcome {
  const outcome = emptyOutcome();
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  if (!rows || !cols) return outcome;
  if (r1 < 0 || r1 >= rows || r2 < 0 || r2 >= rows || c1 < 0 || c1 >= cols || c2 < 0 || c2 >= cols) {
    return outcome;
  }
  if (r1 === r2 && c1 === c2) return outcome;

  const a = grid[r1][c1];
  const b = grid[r2][c2];
  if (!a?.fruit || !b?.fruit) return outcome;
  if (a.tile === 'empty' || b.tile === 'empty') return outcome;

  const isSpecialCombo = a.special !== 'none' && b.special !== 'none';
  const isRainbowSwap = a.special === 'rainbow' || b.special === 'rainbow';

  // --- Validate: try the swap, look for a match, roll back if illegal ---
  swapCells(grid, r1, c1, r2, c2);
  const probe = findMatches(grid, { r1, c1, r2, c2 });
  const isLegal =
    isSpecialCombo || isRainbowSwap || probe.length > 0 || Boolean(options.allowNoMatch);

  if (!isLegal) {
    swapCells(grid, r1, c1, r2, c2);
    return outcome;
  }

  outcome.valid = true;

  // --- Cascade loop (grid is already swapped) ---
  let combo = 0;
  let firstCascade = true;

  // The cascade must always run until the board is settled (no leftover lines).
  // Runaway reactions are prevented by (a) minting specials only on the first
  // cascade step and (b) bounding how many specials may chain-detonate.
  const MAX_COMBO = 40;

  while (combo < MAX_COMBO) {
    combo += 1;

    let cells: { r: number; c: number }[] = [];
    let specialsToCreate: TurnSpecial[] = [];

    if (firstCascade && isSpecialCombo) {
      cells = getSpecialComboExplosion(
        grid,
        r1,
        c1,
        r2,
        c2,
        grid[r1][c1].special,
        grid[r2][c2].special
      );
      // A special-vs-special swap can *also* complete an ordinary line (e.g. two
      // same-colour specials). Fold those matches in so nothing is left pending.
      const alsoMatched = findMatches(grid, { r1, c1, r2, c2 });
      for (const group of alsoMatched) {
        cells.push(...group.cells);
        if (group.specialProduced) {
          specialsToCreate.push({
            r: group.specialProduced.r,
            c: group.specialProduced.c,
            type: group.specialProduced.type,
            fruit: group.fruit,
          });
        }
      }
    } else if (firstCascade && isRainbowSwap) {
      const rainbowHere = grid[r1][c1].special === 'rainbow';
      const rainbowR = rainbowHere ? r1 : r2;
      const rainbowC = rainbowHere ? c1 : c2;
      const partnerR = rainbowHere ? r2 : r1;
      const partnerC = rainbowHere ? c2 : c1;
      const partnerFruit = grid[partnerR][partnerC].fruit;
      cells = getSpecialExplosionCells(grid, rainbowR, rainbowC, 'rainbow', partnerFruit);
      const alsoMatched = findMatches(grid, { r1, c1, r2, c2 });
      for (const group of alsoMatched) {
        cells.push(...group.cells);
      }
    } else {
      const found = findMatches(grid, firstCascade ? { r1, c1, r2, c2 } : undefined);
      for (const group of found) {
        cells.push(...group.cells);
        // Once the cascade is already deep, stop minting new specials. Otherwise a
        // freshly created special gets detonated by the very next cascade step and
        // the board feeds itself an endless chain reaction.
        if (group.specialProduced && combo === 1) {
          specialsToCreate.push({
            r: group.specialProduced.r,
            c: group.specialProduced.c,
            type: group.specialProduced.type,
            fruit: group.fruit,
          });
        }
      }
    }

    // Cheat: a swap that makes no match still blasts a small area.
    if (cells.length === 0 && firstCascade && options.allowNoMatch && options.godBlast) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const rr = r2 + dr;
          const cc = c2 + dc;
          if (rr >= 0 && rr < rows && cc >= 0 && cc < cols && grid[rr][cc].tile !== 'empty') {
            cells.push({ r: rr, c: cc });
          }
        }
      }
      specialsToCreate.push({ r: r2, c: c2, type: 'bomb', fruit: 'peach' });
    }

    if (cells.length === 0) break;

    // Matching a special fruit detonates it (and can chain into more specials).
    const expanded = expandSpecialChain(grid, cells);
    const unique = dedupe(expanded);
    if (unique.length === 0) break;

    const cleared: { r: number; c: number; fruit: FruitType }[] = [];
    for (const pt of unique) {
      const cell = grid[pt.r][pt.c];
      if (cell.fruit) cleared.push({ r: pt.r, c: pt.c, fruit: cell.fruit });
    }

    const { damagedIce, damagedHoney } = damageNeighborObstacles(grid, unique);

    for (const item of cleared) {
      outcome.fruitCounts[item.fruit] = (outcome.fruitCounts[item.fruit] ?? 0) + 1;
    }
    outcome.iceHits += damagedIce.length;
    outcome.honeyDestroyed += damagedHoney.filter(
      (pt) => grid[pt.r][pt.c].tile !== 'honey'
    ).length;

    const points = unique.length * 50 * combo;
    outcome.scoreGain += points;

    // Clear the fruits (keep tile / obstacles).
    // The cell id must change as well: the 3D scene keys its fruit meshes by id,
    // so reusing the id of a cleared fruit would make the renderer believe the
    // mesh still exists and leave a hole on the board.
    for (const pt of unique) {
      clearCellFruit(grid[pt.r][pt.c]);
    }

    // Re-create the special fruits that were earned by this cascade.
    for (const sp of specialsToCreate) {
      if (sp.r >= 0 && sp.r < rows && sp.c >= 0 && sp.c < cols) {
        if (grid[sp.r][sp.c].tile !== 'empty') {
          grid[sp.r][sp.c].fruit = sp.fruit;
          grid[sp.r][sp.c].special = sp.type;
          grid[sp.r][sp.c].id = `${sp.r}_${sp.c}_special_${Date.now()}_${Math.random()
            .toString(36)
            .slice(2, 7)}`;
        }
      }
    }

    const drops = applyGravityAndRefill(grid);

    outcome.steps.push({
      cleared,
      specials: specialsToCreate,
      ice: damagedIce,
      honey: damagedHoney.map((pt) => ({
        ...pt,
        destroyed: grid[pt.r][pt.c].tile !== 'honey',
      })),
      drops,
      points,
      combo,
    });

    outcome.maxCombo = Math.max(outcome.maxCombo, combo);
    firstCascade = false;
  }

  // Never leave the player with a dead board.
  if (!hasPossibleMove(grid)) {
    ensurePlayable(grid);
    outcome.shuffled = true;
  }

  return outcome;
}

/** Fallback used when a level starts on a dead board. */
export function prepareBoard(grid: CellData[][]): void {
  if (!hasPossibleMove(grid)) {
    ensurePlayable(grid);
  } else if (findMatches(grid).length > 0) {
    // Extremely rare with createInitialGrid, but keeps the opening fair.
    shuffleBoard(grid);
    ensurePlayable(grid);
  }
}
