import { CellData, FruitType, SpecialType, TileType, MatchGroup } from '../types/game';

export const FRUIT_TYPES: FruitType[] = [
  'strawberry',
  'orange',
  'grapes',
  'watermelon',
  'banana',
  'peach',
  'apple',
  'mango',
];

export function getRandomFruit(exclude?: FruitType[]): FruitType {
  const choices = exclude ? FRUIT_TYPES.filter((f) => !exclude.includes(f)) : FRUIT_TYPES;
  return choices[Math.floor(Math.random() * choices.length)];
}

/**
 * ================= WEIGHTED FRUIT POOL =================
 *
 * The classic bug of this game: 8 fruit types are spawned at random, but a level
 * asks the player to collect e.g. 15 bananas in 26 moves. Random spawning simply
 * never delivers that many bananas, so the level is unwinnable no matter how well
 * the player plays.
 *
 * The fix is a weighted pool: the fruit types a level asks for are far more
 * likely to show up (and to be replenished by gravity), while the remaining types
 * stay in the mix so the board still looks and plays like a real match-3.
 *
 * The pool is attached to a specific grid instance, so `applyGravityAndRefill`
 * can keep using the same distribution when it refills the board.
 */
export type FruitWeights = Partial<Record<FruitType, number>>;

const fruitPoolByGrid = new WeakMap<CellData[][], FruitWeights>();

/** Attach (or replace) the weighted fruit pool used by this grid. */
export function setFruitWeights(grid: CellData[][], weights: FruitWeights | undefined): void {
  if (!weights) {
    fruitPoolByGrid.delete(grid);
    return;
  }
  fruitPoolByGrid.set(grid, weights);
}

export function getFruitWeights(grid: CellData[][]): FruitWeights | undefined {
  return fruitPoolByGrid.get(grid);
}

/** Pick a fruit honouring the grid's weighted pool (and the 3-in-a-row guard). */
function pickWeightedFruit(
  grid: CellData[][],
  weights: FruitWeights | undefined,
  exclude: FruitType[]
): FruitType {
  if (!weights || Object.keys(weights).length === 0) {
    return getRandomFruit(exclude.length > 0 ? exclude : undefined);
  }

  const entries = FRUIT_TYPES.filter((f) => !exclude.includes(f)).map(
    (f) => [f, weights[f] ?? 1] as [FruitType, number]
  );
  const total = entries.reduce((sum, [, w]) => sum + Math.max(0, w), 0);
  if (total <= 0) return getRandomFruit(exclude.length > 0 ? exclude : undefined);

  let roll = Math.random() * total;
  for (const [fruit, w] of entries) {
    roll -= Math.max(0, w);
    if (roll <= 0) return fruit;
  }
  return entries[entries.length - 1][0];
}

/**
 * The rainbow fruit wipes *every* fruit of one colour off the board. On a board
 * where that colour is common this removes half the grid in one move, which
 * breaks both the pacing and the level objectives.
 *
 * Real match-3 games cap this. We cap the rainbow at a reasonable slice of the
 * board, which keeps it the strongest special without making it a board wipe.
 */
export function getRainbowClearLimit(cellCount: number): number {
  return Math.max(6, Math.floor(cellCount * 0.45));
}

let nextIdCounter = 1;
export function makeCellId(): string {
  return `cell_${nextIdCounter++}_${Math.random().toString(36).substring(2, 7)}`;
}

/**
 * Remove the fruit from a cell *and* give the cell a fresh id.
 *
 * The 3D scene keys its fruit meshes by cell id. If a cleared fruit keeps its
 * id, the renderer still finds a (stale) mesh entry for that id and skips
 * creating the new one — the board ends up showing a hole where a fruit should
 * be. Always clearing the id keeps the mesh map in sync with the logic.
 */
export function clearCellFruit(cell: CellData): void {
  cell.fruit = null;
  cell.special = 'none';
  cell.id = makeCellId();
}

/**
 * Creates an initial board preventing automatic 3-in-a-row matches
 */
export function createInitialGrid(
  rows: number,
  cols: number,
  layoutTemplate?: (TileType | { tile: TileType; fruit?: FruitType; special?: SpecialType; honeyHp?: number; portalTarget?: { r: number; c: number } } | null)[][],
  fruitWeights?: FruitWeights
): CellData[][] {
  const grid: CellData[][] = [];

  for (let r = 0; r < rows; r++) {
    const row: CellData[] = [];
    for (let c = 0; c < cols; c++) {
      let tile: TileType = 'normal';
      let honeyHp: number | undefined = undefined;
      let portalTarget: { r: number; c: number } | undefined = undefined;
      let preFruit: FruitType | undefined = undefined;
      let preSpecial: SpecialType = 'none';

      if (layoutTemplate && layoutTemplate[r] && layoutTemplate[r][c] !== undefined) {
        const item = layoutTemplate[r][c];
        if (item === null) {
          tile = 'empty';
        } else if (typeof item === 'string') {
          tile = item;
          if (tile === 'honey') honeyHp = 2;
        } else if (typeof item === 'object') {
          tile = item.tile;
          honeyHp = item.honeyHp ?? (tile === 'honey' ? 2 : undefined);
          portalTarget = item.portalTarget;
          preFruit = item.fruit;
          preSpecial = item.special || 'none';
        }
      }

      if (tile === 'empty' || tile === 'honey') {
        row.push({
          id: makeCellId(),
          r,
          c,
          fruit: null,
          special: 'none',
          tile,
          honeyHp,
          portalTarget,
        });
        continue;
      }

      // Avoid creating 3-in-a-row initially
      const forbidden: FruitType[] = [];
      if (c >= 2 && row[c - 1]?.fruit && row[c - 2]?.fruit && row[c - 1].fruit === row[c - 2].fruit) {
        forbidden.push(row[c - 1].fruit as FruitType);
      }
      if (r >= 2 && grid[r - 1]?.[c]?.fruit && grid[r - 2]?.[c]?.fruit && grid[r - 1][c].fruit === grid[r - 2][c].fruit) {
        forbidden.push(grid[r - 1][c].fruit as FruitType);
      }

      const fruit = preFruit || pickWeightedFruit(grid, fruitWeights, forbidden);

      row.push({
        id: makeCellId(),
        r,
        c,
        fruit,
        special: preSpecial,
        tile,
        honeyHp,
        portalTarget,
      });
    }
    grid.push(row);
  }

  if (fruitWeights) setFruitWeights(grid, fruitWeights);

  return grid;
}

/**
 * Scan grid for matches and detect special formations
 */
export function findMatches(
  grid: CellData[][],
  lastSwap?: { r1: number; c1: number; r2: number; c2: number }
): MatchGroup[] {
  const rows = grid.length;
  const cols = grid[0].length;
  const hRuns: { r: number; c: number }[][] = [];
  const vRuns: { r: number; c: number }[][] = [];

  // 1. Horizontal runs
  for (let r = 0; r < rows; r++) {
    let matchLen = 1;
    for (let c = 0; c < cols; c++) {
      const current = grid[r][c];
      const next = c + 1 < cols ? grid[r][c + 1] : null;

      if (
        current.fruit &&
        next &&
        next.fruit &&
        current.fruit === next.fruit &&
        current.tile !== 'empty' &&
        next.tile !== 'empty'
      ) {
        matchLen++;
      } else {
        if (matchLen >= 3) {
          const run: { r: number; c: number }[] = [];
          for (let k = c - matchLen + 1; k <= c; k++) {
            run.push({ r, c: k });
          }
          hRuns.push(run);
        }
        matchLen = 1;
      }
    }
  }

  // 2. Vertical runs
  for (let c = 0; c < cols; c++) {
    let matchLen = 1;
    for (let r = 0; r < rows; r++) {
      const current = grid[r][c];
      const next = r + 1 < rows ? grid[r + 1][c] : null;

      if (
        current.fruit &&
        next &&
        next.fruit &&
        current.fruit === next.fruit &&
        current.tile !== 'empty' &&
        next.tile !== 'empty'
      ) {
        matchLen++;
      } else {
        if (matchLen >= 3) {
          const run: { r: number; c: number }[] = [];
          for (let k = r - matchLen + 1; k <= r; k++) {
            run.push({ r: k, c });
          }
          vRuns.push(run);
        }
        matchLen = 1;
      }
    }
  }

  if (hRuns.length === 0 && vRuns.length === 0) {
    return [];
  }

  // Combine overlapping horizontal and vertical runs
  const groups: MatchGroup[] = [];
  const allRuns = [...hRuns.map((r) => ({ run: r, dir: 'h' as const })), ...vRuns.map((r) => ({ run: r, dir: 'v' as const }))];
  const usedRuns = new Set<number>();

  for (let i = 0; i < allRuns.length; i++) {
    if (usedRuns.has(i)) continue;
    usedRuns.add(i);

    const cluster = [...allRuns[i].run];
    let hasH = allRuns[i].dir === 'h';
    let hasV = allRuns[i].dir === 'v';
    let maxLen = allRuns[i].run.length;

    // Expand connected runs of same fruit
    let added = true;
    while (added) {
      added = false;
      for (let j = 0; j < allRuns.length; j++) {
        if (usedRuns.has(j)) continue;
        const other = allRuns[j];
        const sameFruit = grid[cluster[0].r][cluster[0].c].fruit === grid[other.run[0].r][other.run[0].c].fruit;
        if (!sameFruit) continue;

        // Check if overlaps
        const intersects = other.run.some((pt) => cluster.some((c) => c.r === pt.r && c.c === pt.c));
        if (intersects) {
          usedRuns.add(j);
          if (other.dir === 'h') hasH = true;
          if (other.dir === 'v') hasV = true;
          maxLen = Math.max(maxLen, other.run.length);
          for (const pt of other.run) {
            if (!cluster.some((c) => c.r === pt.r && c.c === pt.c)) {
              cluster.push(pt);
            }
          }
          added = true;
        }
      }
    }

    const fruit = grid[cluster[0].r][cluster[0].c].fruit!;
    let specialProduced: { r: number; c: number; type: SpecialType } | undefined = undefined;

    // Pick pivot position for special fruit (prefer swapped position if inside cluster)
    let pivot = cluster[0];
    if (lastSwap) {
      const inSwap1 = cluster.find((pt) => pt.r === lastSwap.r1 && pt.c === lastSwap.c1);
      const inSwap2 = cluster.find((pt) => pt.r === lastSwap.r2 && pt.c === lastSwap.c2);
      if (inSwap1) pivot = inSwap1;
      else if (inSwap2) pivot = inSwap2;
      else pivot = cluster[Math.floor(cluster.length / 2)];
    } else {
      pivot = cluster[Math.floor(cluster.length / 2)];
    }

    // Determine special fruit type:
    // 5 in line -> Rainbow
    // Cross (+: both h and v >= 3) -> Cross bomb
    // T or L shape -> Bomb
    // 4 in line -> Striped (h or v)
    if (maxLen >= 5 && !hasH && hasV) {
      specialProduced = { r: pivot.r, c: pivot.c, type: 'rainbow' };
    } else if (maxLen >= 5 && hasH && !hasV) {
      specialProduced = { r: pivot.r, c: pivot.c, type: 'rainbow' };
    } else if (hasH && hasV) {
      // Intersection shape
      if (cluster.length >= 6) {
        specialProduced = { r: pivot.r, c: pivot.c, type: 'cross' };
      } else {
        specialProduced = { r: pivot.r, c: pivot.c, type: 'bomb' };
      }
    } else if (maxLen === 4) {
      const isH = hasH;
      specialProduced = {
        r: pivot.r,
        c: pivot.c,
        type: isH ? 'striped_v' : 'striped_h',
      };
    }

    groups.push({
      cells: cluster,
      fruit,
      specialProduced,
    });
  }

  return groups;
}

/**
 * Handle special fruit activations: computes all cells that should explode
 */
export function getSpecialExplosionCells(
  grid: CellData[][],
  triggerR: number,
  triggerC: number,
  specialType: SpecialType,
  partnerFruit?: FruitType | null
): { r: number; c: number }[] {
  const rows = grid.length;
  const cols = grid[0].length;
  const result: { r: number; c: number }[] = [];
  const visited = new Set<string>();

  function add(r: number, c: number) {
    if (r >= 0 && r < rows && c >= 0 && c < cols && grid[r][c].tile !== 'empty') {
      const key = `${r}_${c}`;
      if (!visited.has(key)) {
        visited.add(key);
        result.push({ r, c });
      }
    }
  }

  if (specialType === 'striped_h') {
    for (let c = 0; c < cols; c++) add(triggerR, c);
  } else if (specialType === 'striped_v') {
    for (let r = 0; r < rows; r++) add(r, triggerC);
  } else if (specialType === 'bomb') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        add(triggerR + dr, triggerC + dc);
      }
    }
  } else if (specialType === 'cross') {
    for (let c = 0; c < cols; c++) add(triggerR, c);
    for (let r = 0; r < rows; r++) add(r, triggerC);
  } else if (specialType === 'rainbow') {
    // Clear every instance of the partner fruit — capped so the rainbow stays
    // the strongest special instead of wiping half the board.
    const targetFruit = partnerFruit || getRandomFruit();
    const matches: { r: number; c: number }[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c].fruit === targetFruit) matches.push({ r, c });
      }
    }
    const limit = getRainbowClearLimit(rows * cols);
    // Prefer cells close to the trigger so the effect reads as a local blast.
    matches.sort((a, b) => {
      const da = Math.abs(a.r - triggerR) + Math.abs(a.c - triggerC);
      const db = Math.abs(b.r - triggerR) + Math.abs(b.c - triggerC);
      return da - db;
    });
    for (const pt of matches.slice(0, limit)) add(pt.r, pt.c);
    add(triggerR, triggerC);
  }

  return result;
}

/**
 * Handle combo of two special fruits swapped together
 */
export function getSpecialComboExplosion(
  grid: CellData[][],
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  s1: SpecialType,
  s2: SpecialType
): { r: number; c: number }[] {
  const rows = grid.length;
  const cols = grid[0].length;
  const result: { r: number; c: number }[] = [];
  const visited = new Set<string>();

  function add(r: number, c: number) {
    if (r >= 0 && r < rows && c >= 0 && c < cols && grid[r][c].tile !== 'empty') {
      const key = `${r}_${c}`;
      if (!visited.has(key)) {
        visited.add(key);
        result.push({ r, c });
      }
    }
  }

  // Rainbow + Rainbow: a massive, board-wide blast. Capped so it stays a
  // spectacular payoff instead of erasing the entire level in one move.
  if (s1 === 'rainbow' && s2 === 'rainbow') {
    const limit = getRainbowClearLimit(rows * cols) * 2;
    for (let r = 0; r < rows && result.length < limit; r++) {
      for (let c = 0; c < cols && result.length < limit; c++) {
        add(r, c);
      }
    }
    return result;
  }

  // Rainbow + Striped/Bomb: convert all fruits of same type into special and detonate
  if (s1 === 'rainbow' || s2 === 'rainbow') {
    const specialPartner = s1 === 'rainbow' ? s2 : s1;
    const normalPartner = (s1 === 'rainbow' ? grid[r2][c2].fruit : grid[r1][c1].fruit) || getRandomFruit();
    const limit = getRainbowClearLimit(rows * cols) * 2;

    for (let r = 0; r < rows && result.length < limit; r++) {
      for (let c = 0; c < cols && result.length < limit; c++) {
        if (grid[r][c].fruit === normalPartner) {
          if (specialPartner === 'bomb') {
            for (let dr = -1; dr <= 1; dr++) {
              for (let dc = -1; dc <= 1; dc++) add(r + dr, c + dc);
            }
          } else {
            for (let cc = 0; cc < cols; cc++) add(r, cc);
            for (let rr = 0; rr < rows; rr++) add(rr, c);
          }
        }
      }
    }
    add(r1, c1);
    add(r2, c2);
    return result;
  }

  // Cross lasers combos (T/L special + anything)
  if (s1 === 'cross' || s2 === 'cross') {
    const other = s1 === 'cross' ? s2 : s1;
    const midR = Math.round((r1 + r2) / 2);
    const midC = Math.round((c1 + c2) / 2);

    if (other === 'bomb') {
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) add(midR + dr, midC + dc);
      }
      return result;
    }

    // cross + cross / striped: three rows + three columns
    for (let dr = -1; dr <= 1; dr++) {
      for (let c = 0; c < cols; c++) add(midR + dr, c);
    }
    for (let dc = -1; dc <= 1; dc++) {
      for (let r = 0; r < rows; r++) add(r, midC + dc);
    }
    return result;
  }

  // Bomb + Bomb: 5x5 massive explosion
  if (s1 === 'bomb' && s2 === 'bomb') {
    const midR = Math.round((r1 + r2) / 2);
    const midC = Math.round((c1 + c2) / 2);
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        add(midR + dr, midC + dc);
      }
    }
    return result;
  }

  // Striped + Bomb: 3 rows and 3 columns
  if (
    (s1 === 'bomb' && (s2 === 'striped_h' || s2 === 'striped_v')) ||
    (s2 === 'bomb' && (s1 === 'striped_h' || s1 === 'striped_v'))
  ) {
    const midR = Math.round((r1 + r2) / 2);
    const midC = Math.round((c1 + c2) / 2);
    for (let dr = -1; dr <= 1; dr++) {
      for (let c = 0; c < cols; c++) add(midR + dr, c);
    }
    for (let dc = -1; dc <= 1; dc++) {
      for (let r = 0; r < rows; r++) add(r, midC + dc);
    }
    return result;
  }

  // Striped + Striped: 1 full row and 1 full col
  if (
    (s1 === 'striped_h' || s1 === 'striped_v') &&
    (s2 === 'striped_h' || s2 === 'striped_v')
  ) {
    for (let c = 0; c < cols; c++) add(r2, c);
    for (let r = 0; r < rows; r++) add(r, c2);
    return result;
  }

  return result;
}

/**
 * Damage ice & honey on the cleared cells themselves and on their direct neighbors.
 * (Clearing a fruit that sits on ice now breaks that ice — previously only neighbors were hit,
 * which made ice levels feel impossible to finish.)
 */
export function damageNeighborObstacles(
  grid: CellData[][],
  clearedCells: { r: number; c: number }[]
): { damagedIce: { r: number; c: number }[]; damagedHoney: { r: number; c: number }[] } {
  const rows = grid.length;
  const cols = grid[0].length;
  const damagedIce: { r: number; c: number }[] = [];
  const damagedHoney: { r: number; c: number }[] = [];
  const checked = new Set<string>();

  const directions = [
    { dr: 0, dc: 0 },
    { dr: -1, dc: 0 },
    { dr: 1, dc: 0 },
    { dr: 0, dc: -1 },
    { dr: 0, dc: 1 },
  ];

  for (const { r, c } of clearedCells) {
    for (const { dr, dc } of directions) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      const key = `${nr}_${nc}`;
      if (checked.has(key)) continue;
      checked.add(key);

      const cell = grid[nr][nc];
      if (cell.tile === 'ice1') {
        cell.tile = 'normal';
        damagedIce.push({ r: nr, c: nc });
      } else if (cell.tile === 'ice2') {
        cell.tile = 'ice1';
        damagedIce.push({ r: nr, c: nc });
      } else if (cell.tile === 'honey' && cell.honeyHp) {
        cell.honeyHp--;
        damagedHoney.push({ r: nr, c: nc });
        if (cell.honeyHp <= 0) {
          cell.tile = 'normal';
          cell.honeyHp = undefined;
        }
      }
    }
  }

  return { damagedIce, damagedHoney };
}

/**
 * Walk a set of cells that are about to be cleared and chain-detonate every special
 * fruit found inside it. This is what makes striped / bomb / cross / rainbow fruits
 * actually useful when the player matches them instead of swapping them directly.
 *
 * The chain is deliberately bounded: without a limit, a dense board where one
 * detonation lands next to another special produces an unbounded reaction that
 * clears half the board in a single turn.
 */
export function expandSpecialChain(
  grid: CellData[][],
  initial: { r: number; c: number }[],
  rainbowPartner?: FruitType | null,
  maxDetonations = 4
): { r: number; c: number }[] {
  const rows = grid.length;
  const cols = grid[0].length;
  const result = new Map<string, { r: number; c: number }>();
  const queue: { r: number; c: number }[] = [];
  const activated = new Set<string>();

  const push = (r: number, c: number) => {
    if (r < 0 || r >= rows || c < 0 || c >= cols) return;
    if (grid[r][c].tile === 'empty') return;
    const key = `${r}_${c}`;
    if (!result.has(key)) {
      result.set(key, { r, c });
      queue.push({ r, c });
    }
  };

  for (const pt of initial) push(pt.r, pt.c);

  let detonations = 0;

  while (queue.length > 0) {
    const { r, c } = queue.shift()!;
    const cell = grid[r][c];
    if (!cell.fruit || cell.special === 'none') continue;
    const key = `${r}_${c}`;
    if (activated.has(key)) continue;
    if (detonations >= maxDetonations) continue;
    activated.add(key);
    detonations += 1;

    const partner = cell.special === 'rainbow' ? rainbowPartner ?? cell.fruit : cell.fruit;
    const blast = getSpecialExplosionCells(grid, r, c, cell.special, partner);
    for (const pt of blast) push(pt.r, pt.c);
  }

  return Array.from(result.values());
}

/**
 * Shuffle until the board has at least one legal move and no free 3-in-a-row.
 */
export function ensurePlayable(grid: CellData[][]): void {
  for (let attempt = 0; attempt < 200; attempt++) {
    const hasMove = hasPossibleMove(grid) !== null;
    const hasMatch = findMatches(grid).length > 0;
    if (hasMove && !hasMatch) return;
    shuffleBoard(grid);
  }
}

/**
 * Gravity and tile refilling with portal support
 * Returns details about movement paths for animations
 */
export interface DropAnimation {
  id: string;
  fromR: number;
  fromC: number;
  toR: number;
  toC: number;
  isNew: boolean;
  fruit: FruitType;
  special: SpecialType;
}

export function applyGravityAndRefill(grid: CellData[][]): DropAnimation[] {
  const rows = grid.length;
  const cols = grid[0].length;
  const drops: DropAnimation[] = [];

  // Drop existing fruits downwards column by column
  for (let c = 0; c < cols; c++) {
    for (let r = rows - 1; r >= 0; r--) {
      // If this cell is valid and empty, find the fruit directly above
      if (grid[r][c].tile !== 'empty' && grid[r][c].tile !== 'honey' && grid[r][c].fruit === null) {
        // Look up for a fruit
        let sourceR = r - 1;
        let found = false;

        while (sourceR >= 0) {
          const sourceCell = grid[sourceR][c];
          if (sourceCell.tile === 'empty' || sourceCell.tile === 'honey') {
            // Cannot drop through empty gap or solid honey
            break;
          }
          if (sourceCell.fruit !== null) {
            // Transfer fruit down. The fruit keeps its id so the renderer can
            // animate the same mesh falling; the vacated cell gets a fresh id.
            const movedId = sourceCell.id;
            grid[r][c].fruit = sourceCell.fruit;
            grid[r][c].special = sourceCell.special;
            grid[r][c].id = movedId;

            drops.push({
              id: movedId,
              fromR: sourceR,
              fromC: c,
              toR: r,
              toC: c,
              isNew: false,
              fruit: sourceCell.fruit,
              special: sourceCell.special,
            });

            sourceCell.fruit = null;
            sourceCell.special = 'none';
            sourceCell.id = makeCellId();
            found = true;
            break;
          }
          sourceR--;
        }

        // If not found from above, check if this column receives from a portal_in
        if (!found) {
          // Check for portal connection to this column
          for (let pr = 0; pr < rows; pr++) {
            for (let pc = 0; pc < cols; pc++) {
              const pCell = grid[pr][pc];
              if (pCell.tile === 'portal_in' && pCell.portalTarget) {
                if (pCell.portalTarget.r === r && pCell.portalTarget.c === c && pCell.fruit) {
                  grid[r][c].fruit = pCell.fruit;
                  grid[r][c].special = pCell.special;
                  grid[r][c].id = pCell.id;

                  drops.push({
                    id: pCell.id,
                    fromR: pr,
                    fromC: pc,
                    toR: r,
                    toC: c,
                    isNew: false,
                    fruit: pCell.fruit,
                    special: pCell.special,
                  });

                  pCell.fruit = null;
                  pCell.special = 'none';
                  pCell.id = makeCellId();
                  found = true;
                  break;
                }
              }
            }
            if (found) break;
          }
        }
      }
    }
  }

  // Refill top empty cells with fresh fruits
  const weights = getFruitWeights(grid);
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const cell = grid[r][c];
      if (cell.tile !== 'empty' && cell.tile !== 'honey' && cell.fruit === null) {
        const newFruit = pickWeightedFruit(grid, weights, []);
        const newId = makeCellId();
        cell.fruit = newFruit;
        cell.special = 'none';
        cell.id = newId;

        drops.push({
          id: newId,
          fromR: -1 - r,
          fromC: c,
          toR: r,
          toC: c,
          isNew: true,
          fruit: newFruit,
          special: 'none',
        });
      }
    }
  }

  return drops;
}

/**
 * Check if the board has at least one possible valid move
 */
export function hasPossibleMove(grid: CellData[][]): { r1: number; c1: number; r2: number; c2: number } | null {
  const rows = grid.length;
  const cols = grid[0].length;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const current = grid[r][c];
      if (!current.fruit || current.tile === 'empty' || current.tile === 'honey') continue;

      // Check right swap
      if (c + 1 < cols && grid[r][c + 1].fruit && grid[r][c + 1].tile !== 'empty' && grid[r][c + 1].tile !== 'honey') {
        if (testSwap(grid, r, c, r, c + 1)) {
          return { r1: r, c1: c, r2: r, c2: c + 1 };
        }
      }

      // Check down swap
      if (r + 1 < rows && grid[r + 1][c].fruit && grid[r + 1][c].tile !== 'empty' && grid[r + 1][c].tile !== 'honey') {
        if (testSwap(grid, r, c, r + 1, c)) {
          return { r1: r, c1: c, r2: r + 1, c2: c };
        }
      }
    }
  }

  return null;
}

/**
 * Find a legal swap that actively works towards the level objectives.
 *
 * The plain "find any move" hint is technically correct but useless for a
 * player who has to collect 12 strawberries: it points at a swap that clears
 * three apples while the strawberry counter stays put. This ranks the legal
 * moves by how much they advance the objective so the hint is actually
 * actionable.
 */
export function findObjectiveMove(
  grid: CellData[][],
  targets: { type: string; fruitType?: string; currentCount: number; targetCount: number }[]
): { r1: number; c1: number; r2: number; c2: number } | null {
  const rows = grid.length;
  const cols = grid[0].length;

  const wantsFruit = new Set(
    targets
      .filter((t) => t.type === 'fruit' && t.fruitType && t.currentCount < t.targetCount)
      .map((t) => t.fruitType as string)
  );
  const wantsIce = targets.some((t) => t.type === 'ice' && t.currentCount < t.targetCount);
  const wantsHoney = targets.some((t) => t.type === 'honey' && t.currentCount < t.targetCount);

  if (wantsFruit.size === 0 && !wantsIce && !wantsHoney) {
    return hasPossibleMove(grid);
  }

  let best: { r1: number; c1: number; r2: number; c2: number } | null = null;
  let bestScore = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const current = grid[r][c];
      if (!current.fruit || current.tile === 'empty' || current.tile === 'honey') continue;

      const neighbours = [
        { r, c: c + 1 },
        { r: r + 1, c },
      ];

      for (const n of neighbours) {
        if (n.r >= rows || n.c >= cols) continue;
        const other = grid[n.r][n.c];
        if (!other.fruit || other.tile === 'empty' || other.tile === 'honey') continue;

        // Score the candidate swap without keeping the change.
        const swappedFruit: FruitType | null = current.fruit;
        const swappedSpecial: SpecialType = current.special;
        current.fruit = other.fruit;
        current.special = other.special;
        other.fruit = swappedFruit;
        other.special = swappedSpecial;

        const matches = findMatches(grid);
        let score = 0;
        for (const group of matches) {
          if (wantsFruit.has(group.fruit)) score += group.cells.length * 10;
          else score += group.cells.length;
          if (group.specialProduced) score += 4;
          for (const pt of group.cells) {
            const tile = grid[pt.r][pt.c].tile;
            if (wantsIce && (tile === 'ice1' || tile === 'ice2')) score += 6;
            if (wantsHoney) {
              const around = [
                [pt.r - 1, pt.c],
                [pt.r + 1, pt.c],
                [pt.r, pt.c - 1],
                [pt.r, pt.c + 1],
              ];
              for (const [nr, nc] of around) {
                if (grid[nr]?.[nc]?.tile === 'honey') score += 6;
              }
            }
          }
        }

        // Restore.
        other.fruit = current.fruit;
        other.special = current.special;
        current.fruit = swappedFruit;
        current.special = swappedSpecial;

        if (score > bestScore) {
          bestScore = score;
          best = { r1: r, c1: c, r2: n.r, c2: n.c };
        }
      }
    }
  }

  return best ?? hasPossibleMove(grid);
}

function testSwap(grid: CellData[][], r1: number, c1: number, r2: number, c2: number): boolean {
  const f1 = grid[r1][c1];
  const f2 = grid[r2][c2];

  // If either is rainbow, it's always a valid move
  if (f1.special === 'rainbow' || f2.special === 'rainbow') return true;
  // If both are special, swapping them produces a combo explosion
  if (f1.special !== 'none' && f2.special !== 'none') return true;

  // Swap fruits temporarily
  const tempFruit = f1.fruit;
  const tempSpec = f1.special;
  f1.fruit = f2.fruit;
  f1.special = f2.special;
  f2.fruit = tempFruit;
  f2.special = tempSpec;

  const matches = findMatches(grid);

  // Restore
  f2.fruit = f1.fruit;
  f2.special = f1.special;
  f1.fruit = tempFruit;
  f1.special = tempSpec;

  return matches.length > 0;
}

/**
 * Shuffle all fruits on board without altering obstacle tiles
 */
export function shuffleBoard(grid: CellData[][]): void {
  const fruits: { fruit: FruitType; special: SpecialType; id: string }[] = [];
  const cells: CellData[] = [];

  for (const row of grid) {
    for (const cell of row) {
      if (cell.tile !== 'empty' && cell.tile !== 'honey' && cell.fruit) {
        fruits.push({ fruit: cell.fruit, special: cell.special, id: cell.id });
        cells.push(cell);
      }
    }
  }

  // Fisher-Yates shuffle
  for (let i = fruits.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [fruits[i], fruits[j]] = [fruits[j], fruits[i]];
  }

  cells.forEach((cell, idx) => {
    cell.fruit = fruits[idx].fruit;
    cell.special = fruits[idx].special;
    cell.id = fruits[idx].id;
  });
}
