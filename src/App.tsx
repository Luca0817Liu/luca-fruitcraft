import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { GameScene } from './three/GameScene';
import { ALL_LEVELS } from './game/levels';
import {
  CellData,
  FruitType,
  SpecialType,
  LevelConfig,
  LevelTarget,
  UserSaveData,
  BoardSkin,
  GameMode,
} from './types/game';
import {
  createInitialGrid,
  findMatches,
  findObjectiveMove,
  applyGravityAndRefill,
  clearCellFruit,
  hasPossibleMove,
  shuffleBoard,
  setFruitWeights,
  FRUIT_TYPES,
} from './game/matchLogic';
import { levelFruitWeights, levelOpeningFruitCounts, seedObjectiveFruits } from './game/levelBalance';
import { prepareBoard, resolveTurn, TurnStep } from './game/turnEngine';
import { loadSaveData, saveSaveData, FRUIT_STICKER_INFO } from './game/storage';
import { sound } from './audio/soundEngine';

// Components
import { HeaderBar } from './components/HeaderBar';
import { MiniHUD } from './components/MiniHUD';
import { BottomZenDock } from './components/BottomZenDock';
import { LevelSelectModal } from './components/LevelSelectModal';
import { VictoryModal } from './components/VictoryModal';
import { StickerBookModal } from './components/StickerBookModal';
import { SettingsModal } from './components/SettingsModal';
import { SecretUnlockToast } from './components/SecretUnlockToast';
import { ManualModal } from './components/ManualModal';
import { CheatsDock } from './components/CheatsDock';
import { ModePanel } from './components/ModePanel';
import { PlayTutorialModal } from './components/PlayTutorialModal';
import { LevelIntroToast } from './components/LevelIntroToast';

const TUTORIAL_KEY = 'fruitcraft_play_tutorial_seen_v1';

/** Apply one cascade step to the running level objectives. */
function applyStepToTargets(
  list: LevelTarget[],
  step: TurnStep,
  runningScore: number
): LevelTarget[] {
  return list.map((target) => {
    if (target.type === 'fruit' && target.fruitType) {
      const gained = step.cleared.filter((c) => c.fruit === target.fruitType).length;
      return gained > 0
        ? { ...target, currentCount: target.currentCount + gained }
        : target;
    }
    if (target.type === 'ice') {
      return step.ice.length > 0
        ? { ...target, currentCount: target.currentCount + step.ice.length }
        : target;
    }
    if (target.type === 'honey') {
      const destroyed = step.honey.filter((h) => h.destroyed).length;
      return destroyed > 0
        ? { ...target, currentCount: target.currentCount + destroyed }
        : target;
    }
    if (target.type === 'score') {
      return { ...target, currentCount: runningScore };
    }
    return target;
  });
}

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GameScene | null>(null);
  const handlersRef = useRef<{
    onSwapAttempt: (r1: number, c1: number, r2: number, c2: number) => void;
    onCellClick: (r: number, c: number) => boolean;
  }>({ onSwapAttempt: () => {}, onCellClick: () => false });
  const busyRef = useRef(false);
  const gameOverRef = useRef(false);
  const hintTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Persistence State
  const [saveData, setSaveData] = useState<UserSaveData>(loadSaveData);

  // Game mode: player-controlled progression vs. cheat sandbox.
  // The game always starts in player mode — the cheat sandbox is opt-in from
  // the side panel, so nobody can accidentally play a "cheated" run.
  const [mode, setMode] = useState<GameMode>('play');

  // Active Level State
  const [currentLevelId, setCurrentLevelId] = useState<string>('main_1');
  const currentLevel =
    ALL_LEVELS.find((l) => l.id === currentLevelId) || ALL_LEVELS[0];

  // In-Game Grid & Stats
  const [grid, setGrid] = useState<CellData[][]>([]);
  const [movesLeft, setMovesLeft] = useState<number>(currentLevel.moves);
  const [targets, setTargets] = useState<LevelTarget[]>(
    currentLevel.targets.map((t) => ({ ...t, currentCount: 0 }))
  );
  const [score, setScore] = useState<number>(0);
  const [combo, setCombo] = useState<number>(0);
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [turnCount, setTurnCount] = useState<number>(0);
  const [introLevelId, setIntroLevelId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Cheats & Boosters State
  const [isHammerActive, setIsHammerActive] = useState<boolean>(false);
  const [isFreeSwapActive, setIsFreeSwapActive] = useState<boolean>(false);
  const [isTeleportSwapActive, setIsTeleportSwapActive] = useState<boolean>(false);
  const [isTapToPopActive, setIsTapToPopActive] = useState<boolean>(false);
  const [isInfiniteMoves, setIsInfiniteMoves] = useState<boolean>(false);
  const [isAutoPlayActive, setIsAutoPlayActive] = useState<boolean>(false);
  const [isTurboAutoPlay, setIsTurboAutoPlay] = useState<boolean>(false);
  const [isGodMode, setIsGodMode] = useState<boolean>(false);

  // Session Tracking for Hidden Level Unlocks
  const sessionStatsRef = useRef({
    honeySmashed: 0,
    maxCombo: 0,
    usedPortal: false,
    rainbowCreated: false,
    bombCreated: false,
    watermelonMatchedInIce: false,
  });

  // UI Modals
  const [isModePanelOpen, setIsModePanelOpen] = useState<boolean>(false);
  const [isTutorialOpen, setIsTutorialOpen] = useState<boolean>(() => {
    try {
      return !localStorage.getItem(TUTORIAL_KEY);
    } catch {
      return true;
    }
  });
  const [isLevelSelectOpen, setIsLevelSelectOpen] = useState(false);
  const [isStickerBookOpen, setIsStickerBookOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isManualOpen, setIsManualOpen] = useState(false);
  const [secretToastName, setSecretToastName] = useState<string | null>(null);
  const [victoryModal, setVictoryModal] = useState<{
    isOpen: boolean;
    isWin: boolean;
    stars: number;
    score: number;
    movesLeft: number;
    juiceEarned: number;
    droppedSticker?: { name: string; icon: string };
    unlockedSecretLevelName?: string;
    isCheat?: boolean;
  } | null>(null);

  const isAnyModalOpen =
    isTutorialOpen ||
    isLevelSelectOpen ||
    isStickerBookOpen ||
    isSettingsOpen ||
    isManualOpen ||
    Boolean(victoryModal?.isOpen);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 1900);
  }, []);

  // Save changes to localStorage whenever saveData updates
  const updateSave = useCallback(
    (updater: (prev: UserSaveData) => UserSaveData) => {
      setSaveData((prev) => {
        const next = updater(prev);
        saveSaveData(next);
        return next;
      });
    },
    []
  );

  // Unlock secret level helper
  const unlockSecretLevel = useCallback((secretId: string) => {
    const targetLvl = ALL_LEVELS.find((l) => l.id === secretId);
    if (!targetLvl) return;

    setSaveData((prev) => {
      if (prev.unlockedLevels.includes(secretId)) return prev;
      sound.playUnlockSecret();
      setSecretToastName(targetLvl.name);
      const next = {
        ...prev,
        unlockedLevels: [...prev.unlockedLevels, secretId],
      };
      saveSaveData(next);
      return next;
    });
  }, []);

  // Initialize or Reset Level
  const initLevel = useCallback(
    (level: LevelConfig, skinOverride?: BoardSkin) => {
      const skin = skinOverride || saveData.activeSkin || level.boardSkin || 'wood';

      // Weight the fruit pool towards the level objectives so a target like
      // "15 bananas in 26 moves" is actually achievable by a human player.
      const weights = levelFruitWeights(level);
      const newGrid = createInitialGrid(level.rows, level.cols, level.initialBoard, weights);
      setFruitWeights(newGrid, weights);
      seedObjectiveFruits(newGrid, levelOpeningFruitCounts(level), weights);
      prepareBoard(newGrid);

      busyRef.current = false;
      gameOverRef.current = false;

      setGrid(newGrid);
      setMovesLeft(level.moves);
      setTargets(level.targets.map((t) => ({ ...t, currentCount: 0 })));
      setScore(0);
      setCombo(0);
      setIsLocked(false);
      setVictoryModal(null);
      setTurnCount(0);
      setIntroLevelId(level.id);

      // Reset session trackers
      sessionStatsRef.current = {
        honeySmashed: 0,
        maxCombo: 0,
        usedPortal: false,
        rainbowCreated: false,
        bombCreated: false,
        watermelonMatchedInIce: false,
      };

      // Sync 3D Scene
      if (sceneRef.current) {
        sceneRef.current.syncGrid(newGrid, level.theme, skin);
        sceneRef.current.clearSelection();
      }

      // Play themed BGM
      sound.startBGM(level.theme);
    },
    [saveData.activeSkin]
  );

  // Mount 3D Three.js Scene
  useEffect(() => {
    if (!mountRef.current) return;

    const scene = new GameScene(mountRef.current, {
      // Always delegate through the latest-ref bridge: the scene lives for the whole
      // session, while React handlers are re-created every render. Without this the
      // board used the *first* render's empty grid and player swaps silently did nothing.
      onSwapAttempt: (r1, c1, r2, c2) => {
        handlersRef.current.onSwapAttempt(r1, c1, r2, c2);
      },
      onSelectCell: () => {
        sound.playSwap();
      },
      onCellClick: (r, c) => {
        return handlersRef.current.onCellClick(r, c);
      },
    });

    sceneRef.current = scene;
    scene.setAnimationSpeed(saveData.settings.animationSpeed);
    scene.setQuality(saveData.settings.quality);
    scene.isTeleportSwapAllowed = isTeleportSwapActive;

    // Initialize initial level
    initLevel(currentLevel);

    return () => {
      scene.dispose();
      sceneRef.current = null;
      sound.stopBGM();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync teleport swap state to scene
  useEffect(() => {
    if (sceneRef.current) {
      sceneRef.current.isTeleportSwapAllowed = isTeleportSwapActive;
    }
  }, [isTeleportSwapActive]);

  // Diagnostics hook for the automated smoke test: lets it compare the number
  // of fruits the logic thinks are on the board with the number of meshes the
  // renderer actually holds. A mismatch means a hole is visible to the player.
  useEffect(() => {
    (window as unknown as Record<string, unknown>).__fruitcraft = {
      getFruitCount: () => grid.reduce((n, row) => n + row.filter((c) => c.fruit).length, 0),
      getMeshCount: () => sceneRef.current?.getFruitMeshCount() ?? -1,
      getGrid: () => grid,
      getState: () => ({ movesLeft, score, targets, mode, levelId: currentLevelId }),
      getLevelMoves: () => currentLevel.moves,
      /** A legal swap the test can turn into a real drag on the canvas. */
      findLegalSwap: () => {
        const move = hasPossibleMove(grid);
        return move ? { ...move } : null;
      },
      /** A legal swap that advances the level objective — what a player aims for. */
      findObjectiveSwap: () => {
        const move = findObjectiveMove(grid, targets);
        return move ? { ...move } : null;
      },
      /** Screen position of a board cell, so the test can drag precisely. */
      cellToScreen: (r: number, c: number) => {
        const el = sceneRef.current;
        if (!el) return null;
        const canvas = document.querySelector('canvas');
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        const world = el.cellToWorldPos(r, c);
        const projected = el.projectToScreen(world, rect);
        return projected;
      },
    };
  }, [grid, movesLeft, score, targets, mode, currentLevelId]);

  // Board accepts input only when the turn is settled and no overlay is up.
  useEffect(() => {
    const canPlay =
      !isLocked &&
      !isAnyModalOpen &&
      !isAutoPlayActive &&
      !isTurboAutoPlay &&
      (movesLeft > 0 || isInfiniteMoves);
    sceneRef.current?.setInputEnabled(canPlay);
  }, [
    isLocked,
    isAnyModalOpen,
    isAutoPlayActive,
    isTurboAutoPlay,
    movesLeft,
    isInfiniteMoves,
  ]);

  // Level switch
  const handleSelectLevel = useCallback(
    (levelId: string) => {
      setCurrentLevelId(levelId);
      const targetLvl = ALL_LEVELS.find((l) => l.id === levelId) || ALL_LEVELS[0];
      initLevel(targetLvl);
    },
    [initLevel]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'p' || e.key === 'P') {
        setIsSettingsOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setIsModePanelOpen(false);
        setIsTutorialOpen(false);
        setIsManualOpen(false);
        setIsSettingsOpen(false);
        setIsLevelSelectOpen(false);
        setIsStickerBookOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Check Win/Loss conditions
  const checkGameEnd = useCallback(
    (currentTargets: LevelTarget[], remainingMoves: number, currentScore: number) => {
      if (gameOverRef.current) return;
      const isWin = currentTargets.every((t) => t.currentCount >= t.targetCount);
      const countsForProgress = mode === 'play';

      if (isWin) {
        gameOverRef.current = true;
        sound.playVictory();
        // 3 stars with >= 6 moves left, 2 stars with >= 2, otherwise 1
        let stars = 1;
        if (remainingMoves >= 6) stars = 3;
        else if (remainingMoves >= 2) stars = 2;

        const juiceEarned = countsForProgress ? 20 + remainingMoves * 5 + stars * 10 : 0;

        // Random fruit sticker drop (only for honest runs)
        const pickedFruit = FRUIT_TYPES[Math.floor(Math.random() * FRUIT_TYPES.length)];
        const stickerInfo = FRUIT_STICKER_INFO[pickedFruit];

        const mainLevels = ALL_LEVELS.filter((l) => l.category === 'main');
        const currentIndex = mainLevels.findIndex((l) => l.id === currentLevel.id);
        const nextMainId =
          currentIndex !== -1 && currentIndex + 1 < mainLevels.length
            ? mainLevels[currentIndex + 1].id
            : undefined;

        let unlockedSecret: string | undefined;

        if (countsForProgress) {
          if (currentLevel.id === 'main_1' && remainingMoves >= 8) {
            unlockSecretLevel('hidden_starlight');
            unlockedSecret = '星光浅滩';
          }

          const allMainThreeStars = mainLevels.every((l) => {
            if (l.id === currentLevel.id) return stars >= 3;
            return (saveData.records[l.id]?.stars ?? 0) >= 3;
          });
          if (allMainThreeStars && !saveData.unlockedLevels.includes('hidden_rainbow')) {
            unlockedSecret = '彩虹秘境终极关';
          }

          updateSave((prev) => {
            const prevRec = prev.records[currentLevel.id] || {
              stars: 0,
              highScore: 0,
              completed: false,
            };
            const newRecords = {
              ...prev.records,
              [currentLevel.id]: {
                stars: Math.max(prevRec.stars, stars),
                highScore: Math.max(prevRec.highScore, currentScore),
                completed: true,
              },
            };

            const newUnlockedLevels = [...prev.unlockedLevels];
            const pushUnique = (id: string) => {
              if (!newUnlockedLevels.includes(id)) newUnlockedLevels.push(id);
            };
            if (nextMainId) pushUnique(nextMainId);
            if (allMainThreeStars) pushUnique('hidden_rainbow');

            return {
              ...prev,
              records: newRecords,
              unlockedLevels: newUnlockedLevels,
              stickers: {
                ...prev.stickers,
                [pickedFruit]: (prev.stickers[pickedFruit] || 0) + 1,
              },
              totalJuice: prev.totalJuice + juiceEarned,
            };
          });
        }

        setVictoryModal({
          isOpen: true,
          isWin: true,
          stars,
          score: currentScore,
          movesLeft: remainingMoves,
          juiceEarned,
          droppedSticker:
            countsForProgress && stickerInfo
              ? { name: stickerInfo.name, icon: stickerInfo.icon }
              : undefined,
          unlockedSecretLevelName: unlockedSecret,
          isCheat: !countsForProgress,
        });
      } else if (remainingMoves <= 0) {
        gameOverRef.current = true;
        setVictoryModal({
          isOpen: true,
          isWin: false,
          stars: 0,
          score: currentScore,
          movesLeft: 0,
          juiceEarned: 0,
          isCheat: mode === 'cheat',
        });
      }
    },
    [currentLevel, mode, saveData.records, saveData.unlockedLevels, unlockSecretLevel, updateSave]
  );

  // ================= CHEAT / SANDBOX HANDLERS =================
  const executeHammerSmash = async (r: number, c: number) => {
    const cell = grid[r]?.[c];
    if (!cell || cell.tile === 'empty') return;

    setIsLocked(true);
    try {
      const clearedFruit: { r: number; c: number; fruit: FruitType }[] = [];
      if (cell.fruit) {
        clearedFruit.push({ r, c, fruit: cell.fruit });
        sound.playBomb();
      }

      if (cell.tile === 'ice1' || cell.tile === 'ice2') {
        sound.playIceBreak();
        cell.tile = 'normal';
        sceneRef.current?.triggerIceBreak(r, c, 0);
        setTargets((prev) =>
          prev.map((t) =>
            t.type === 'ice' ? { ...t, currentCount: t.currentCount + 1 } : t
          )
        );
      } else if (cell.tile === 'honey') {
        sound.playHoneyBreak();
        cell.tile = 'normal';
        cell.honeyHp = undefined;
        sceneRef.current?.triggerHoneyBreak(r, c, true);
        setTargets((prev) =>
          prev.map((t) =>
            t.type === 'honey' ? { ...t, currentCount: t.currentCount + 1 } : t
          )
        );
      }

      if (clearedFruit.length > 0) {
        const fType = cell.fruit!;
        setTargets((prev) =>
          prev.map((t) =>
            t.type === 'fruit' && t.fruitType === fType
              ? { ...t, currentCount: t.currentCount + 1 }
              : t
          )
        );
        await new Promise<void>((resolve) => {
          sceneRef.current?.animateClear(clearedFruit, undefined, resolve);
        });
        clearCellFruit(cell);
      }

      const drops = applyGravityAndRefill(grid);
      await new Promise<void>((resolve) => {
        sceneRef.current?.animateDrops(drops, resolve);
      });
    } finally {
      setIsLocked(false);
      sceneRef.current?.syncPositionsFromGrid(grid);
    }
  };

  const handleTapToPop = async (r: number, c: number) => {
    if (isLocked) return;
    const targetCell = grid[r]?.[c];
    if (!targetCell || !targetCell.fruit || targetCell.tile === 'empty') return;

    setIsLocked(true);
    try {
      sound.playBomb();
      const fruitType = targetCell.fruit;
      const clearedFruit: { r: number; c: number; fruit: FruitType }[] = [];

      for (let row = 0; row < grid.length; row++) {
        for (let col = 0; col < grid[row].length; col++) {
          const cell = grid[row][col];
          if (cell.fruit === fruitType && cell.tile !== 'empty') {
            clearedFruit.push({ r: row, c: col, fruit: cell.fruit });
            clearCellFruit(cell);
          }
          if (Math.abs(row - r) <= 1 && Math.abs(col - c) <= 1) {
            if (cell.tile === 'ice1' || cell.tile === 'ice2') {
              cell.tile = 'normal';
              sceneRef.current?.triggerIceBreak(row, col, 0);
            } else if (cell.tile === 'honey') {
              cell.tile = 'normal';
              cell.honeyHp = undefined;
              sceneRef.current?.triggerHoneyBreak(row, col, true);
            }
          }
        }
      }

      setTargets((prev) =>
        prev.map((t) =>
          t.type === 'fruit' && t.fruitType === fruitType
            ? { ...t, currentCount: t.currentCount + clearedFruit.length }
            : t
        )
      );
      setScore((prev) => prev + clearedFruit.length * 150);

      await new Promise<void>((resolve) => {
        sceneRef.current?.animateClear(clearedFruit, undefined, resolve);
      });

      const drops = applyGravityAndRefill(grid);
      await new Promise<void>((resolve) => {
        sceneRef.current?.animateDrops(drops, resolve);
      });
    } finally {
      setIsLocked(false);
      sceneRef.current?.syncPositionsFromGrid(grid);
    }
  };

  const handleDirectCellClick = (r: number, c: number): boolean => {
    if (isHammerActive) {
      setIsHammerActive(false);
      executeHammerSmash(r, c);
      return true;
    }
    if (isTapToPopActive) {
      handleTapToPop(r, c);
      return true;
    }
    return false;
  };

  const handleSpawnRainbow = () => {
    if (isLocked) return;
    const candidates: { r: number; c: number }[] = [];
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (grid[r][c].fruit && grid[r][c].tile !== 'empty' && grid[r][c].tile !== 'honey') {
          candidates.push({ r, c });
        }
      }
    }
    if (candidates.length === 0) return;
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    candidates.slice(0, 8).forEach((pt) => {
      grid[pt.r][pt.c].special = 'rainbow';
    });
    sound.playSpecialCreate();
    sceneRef.current?.syncGrid(grid, currentLevel.theme, saveData.activeSkin);
    unlockSecretLevel('egg_night');
  };

  const handleSpawnBombRain = () => {
    if (isLocked) return;
    const candidates: { r: number; c: number }[] = [];
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (grid[r][c].fruit && grid[r][c].tile !== 'empty' && grid[r][c].tile !== 'honey') {
          candidates.push({ r, c });
        }
      }
    }
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    candidates.slice(0, 8).forEach((pt) => {
      grid[pt.r][pt.c].special = 'bomb';
    });
    sound.playSpecialCreate();
    sceneRef.current?.syncGrid(grid, currentLevel.theme, saveData.activeSkin);
    unlockSecretLevel('egg_sakura');
  };

  const handleSpawnCrossLaser = () => {
    if (isLocked) return;
    const candidates: { r: number; c: number }[] = [];
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (grid[r][c].fruit && grid[r][c].tile !== 'empty' && grid[r][c].tile !== 'honey') {
          candidates.push({ r, c });
        }
      }
    }
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    candidates.slice(0, 8).forEach((pt) => {
      grid[pt.r][pt.c].special = 'cross';
    });
    sound.playSpecialCreate();
    sceneRef.current?.syncGrid(grid, currentLevel.theme, saveData.activeSkin);
  };

  const handleStripedMatrix = () => {
    if (isLocked) return;
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (grid[r][c].fruit && grid[r][c].tile !== 'empty' && grid[r][c].tile !== 'honey') {
          grid[r][c].special = (r + c) % 2 === 0 ? 'striped_h' : 'striped_v';
        }
      }
    }
    sound.playSpecialCreate();
    sceneRef.current?.syncGrid(grid, currentLevel.theme, saveData.activeSkin);
  };

  const handleRainbowDuo = () => {
    if (isLocked) return;
    const midR = Math.floor(grid.length / 2);
    const midC = Math.floor(grid[0].length / 2);
    if (grid[midR]?.[midC]) grid[midR][midC].special = 'rainbow';
    if (grid[midR]?.[midC + 1]) grid[midR][midC + 1].special = 'rainbow';
    sound.playRainbow();
    sceneRef.current?.syncGrid(grid, currentLevel.theme, saveData.activeSkin);
  };

  const handleTargetFruitTransmute = () => {
    if (isLocked) return;
    const needed =
      targets.find((t) => t.type === 'fruit' && t.currentCount < t.targetCount)?.fruitType ||
      'strawberry';
    let changed = 0;
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (grid[r][c].fruit && grid[r][c].tile !== 'empty' && changed < 10) {
          grid[r][c].fruit = needed;
          changed++;
        }
      }
    }
    sound.playSpecialCreate();
    sceneRef.current?.syncGrid(grid, currentLevel.theme, saveData.activeSkin);
  };

  const handleRowLaser = async () => {
    if (isLocked) return;
    setIsLocked(true);
    try {
      sound.playMatch(4);
      const clearedFruit: { r: number; c: number; fruit: FruitType }[] = [];
      for (let r = 0; r < grid.length; r++) {
        for (let c = 0; c < grid[r].length; c++) {
          const cell = grid[r][c];
          if (cell.fruit && cell.tile !== 'empty') {
            clearedFruit.push({ r, c, fruit: cell.fruit });
            clearCellFruit(cell);
          }
        }
      }
      setScore((prev) => prev + 2200);
      await new Promise<void>((resolve) => {
        sceneRef.current?.animateClear(clearedFruit, undefined, resolve);
      });
      const drops = applyGravityAndRefill(grid);
      await new Promise<void>((resolve) => {
        sceneRef.current?.animateDrops(drops, resolve);
      });
    } finally {
      setIsLocked(false);
      sceneRef.current?.syncPositionsFromGrid(grid);
    }
  };

  const handleColLaser = async () => {
    if (isLocked) return;
    await handleRowLaser();
  };

  const handleShockwave = async () => {
    if (isLocked) return;
    setIsLocked(true);
    try {
      sound.playBomb();
      const cleared: { r: number; c: number; fruit: FruitType }[] = [];
      const rows = grid.length;
      const cols = grid[0].length;
      const keyPoints = [
        { r: 0, c: 0 },
        { r: 0, c: cols - 1 },
        { r: rows - 1, c: 0 },
        { r: rows - 1, c: cols - 1 },
        { r: Math.floor(rows / 2), c: Math.floor(cols / 2) },
      ];
      for (const pt of keyPoints) {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const gr = pt.r + dr;
            const gc = pt.c + dc;
            if (gr >= 0 && gr < rows && gc >= 0 && gc < cols) {
              const cell = grid[gr][gc];
              if (cell.fruit && cell.tile !== 'empty') {
                cleared.push({ r: gr, c: gc, fruit: cell.fruit });
                clearCellFruit(cell);
              }
              if (cell.tile === 'ice1' || cell.tile === 'ice2') {
                cell.tile = 'normal';
                sceneRef.current?.triggerIceBreak(gr, gc, 0);
              } else if (cell.tile === 'honey') {
                cell.tile = 'normal';
                cell.honeyHp = undefined;
                sceneRef.current?.triggerHoneyBreak(gr, gc, true);
              }
            }
          }
        }
      }
      setScore((prev) => prev + 1800);
      await new Promise<void>((resolve) => {
        sceneRef.current?.animateClear(cleared, undefined, resolve);
      });
      const drops = applyGravityAndRefill(grid);
      await new Promise<void>((resolve) => {
        sceneRef.current?.animateDrops(drops, resolve);
      });
    } finally {
      setIsLocked(false);
      sceneRef.current?.syncPositionsFromGrid(grid);
    }
  };

  const handleInstantMeltIce = () => {
    sound.playIceBreak();
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        const cell = grid[r][c];
        if (cell.tile === 'ice1' || cell.tile === 'ice2') {
          cell.tile = 'normal';
          sceneRef.current?.triggerIceBreak(r, c, 0);
        }
      }
    }
    setTargets((prev) =>
      prev.map((t) => (t.type === 'ice' ? { ...t, currentCount: t.targetCount } : t))
    );
    sound.playSpecialCreate();
  };

  const handleInstantPurgeHoney = () => {
    sound.playHoneyBreak();
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        const cell = grid[r][c];
        if (cell.tile === 'honey') {
          cell.tile = 'normal';
          cell.honeyHp = undefined;
          sceneRef.current?.triggerHoneyBreak(r, c, true);
        }
      }
    }
    setTargets((prev) =>
      prev.map((t) => (t.type === 'honey' ? { ...t, currentCount: t.targetCount } : t))
    );
    sound.playSpecialCreate();
  };

  const handleLuckyShuffle = () => {
    sound.playSpecialCreate();
    shuffleBoard(grid);
    const candidates: { r: number; c: number }[] = [];
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (grid[r][c].fruit && grid[r][c].tile !== 'empty' && grid[r][c].tile !== 'honey') {
          candidates.push({ r, c });
        }
      }
    }
    if (candidates.length >= 2) {
      grid[candidates[0].r][candidates[0].c].special = 'rainbow';
      grid[candidates[1].r][candidates[1].c].special = 'bomb';
    }
    sceneRef.current?.syncGrid(grid, currentLevel.theme, saveData.activeSkin);
  };

  const handleMaxStickers = () => {
    sound.playVictory();
    updateSave((prev) => {
      const allStickers: Record<string, number> = {};
      FRUIT_TYPES.forEach((f) => {
        allStickers[f] = 99;
      });
      return { ...prev, stickers: allStickers };
    });
  };

  const handleMaxJuice = () => {
    sound.playRainbow();
    updateSave((prev) => ({ ...prev, totalJuice: prev.totalJuice + 88888 }));
  };

  const handleUnlockAllLevels = () => {
    sound.playVictory();
    updateSave((prev) => ({
      ...prev,
      unlockedLevels: ALL_LEVELS.map((l) => l.id),
    }));
  };

  const handleUnlockAllSkins = () => {
    sound.playSpecialCreate();
    updateSave((prev) => ({ ...prev, activeSkin: 'starlight' }));
    sceneRef.current?.syncGrid(grid, currentLevel.theme, 'starlight');
  };

  const handleOneClickAllGod = () => {
    sound.playVictory();
    setIsAutoPlayActive(true);
    setIsTurboAutoPlay(true);
    setIsTapToPopActive(true);
    setIsFreeSwapActive(true);
    setIsTeleportSwapActive(true);
    setIsInfiniteMoves(true);
    setIsGodMode(true);
    handleMaxJuice();
    handleMaxStickers();
    handleUnlockAllLevels();
    handleSpawnRainbow();
  };

  const handleFullBoardNova = async () => {
    if (isLocked) return;
    setIsLocked(true);
    try {
      sound.playRainbow();
      const cleared: { r: number; c: number; fruit: FruitType }[] = [];
      for (let r = 0; r < grid.length; r++) {
        for (let c = 0; c < grid[r].length; c++) {
          const cell = grid[r][c];
          if (cell.fruit) {
            cleared.push({ r, c, fruit: cell.fruit });
            clearCellFruit(cell);
          }
          if (cell.tile === 'ice1' || cell.tile === 'ice2') {
            cell.tile = 'normal';
            sceneRef.current?.triggerIceBreak(r, c, 0);
          }
          if (cell.tile === 'honey') {
            cell.tile = 'normal';
            cell.honeyHp = undefined;
            sceneRef.current?.triggerHoneyBreak(r, c, true);
          }
        }
      }

      setTargets((prev) => prev.map((t) => ({ ...t, currentCount: t.targetCount })));
      setScore((prev) => prev + 2500);

      await new Promise<void>((resolve) => {
        sceneRef.current?.animateClear(cleared, undefined, resolve);
      });

      const drops = applyGravityAndRefill(grid);
      await new Promise<void>((resolve) => {
        sceneRef.current?.animateDrops(drops, resolve);
      });
    } finally {
      setIsLocked(false);
      sceneRef.current?.syncPositionsFromGrid(grid);
    }
  };

  const handleAddMoves = (count: number) => {
    sound.playSpecialCreate();
    setMovesLeft((prev) => prev + count);
  };

  const handleInstantWin = () => {
    sound.playVictory();
    const fulfilledTargets = targets.map((t) => ({ ...t, currentCount: t.targetCount }));
    setTargets(fulfilledTargets);
    checkGameEnd(fulfilledTargets, Math.max(movesLeft, 12), score + 6666);
  };

  // ================= PLAYER TURN =================
  const handlePlayerSwap = async (r1: number, c1: number, r2: number, c2: number) => {
    if (busyRef.current || gameOverRef.current) return;
    if (!grid.length || !grid[r1] || !grid[r2]) return;
    if (movesLeft <= 0 && !isInfiniteMoves) return;

    // Hammer mode intercept
    if (isHammerActive) {
      setIsHammerActive(false);
      await executeHammerSmash(r1, c1);
      return;
    }

    const f1 = grid[r1][c1];
    const f2 = grid[r2][c2];
    if (!f1 || !f2 || !f1.fruit || !f2.fruit) return;

    if (f1.tile === 'portal_in' || f2.tile === 'portal_in') {
      sessionStatsRef.current.usedPortal = true;
    }

    // Resolve the whole cascade up-front (pure logic), then replay animations.
    const outcome = resolveTurn(grid, r1, c1, r2, c2, {
      allowNoMatch: isFreeSwapActive || isGodMode,
      godBlast: isGodMode,
    });

    if (!outcome.valid) {
      sound.playInvalid();
      sceneRef.current?.animateInvalidSwap(r1, c1, r2, c2);
      showToast('这一步无法消除，换个方向试试');
      return;
    }

    busyRef.current = true;
    setIsLocked(true);
    sound.playSwap();

    let newMoves = movesLeft;
    if (!isInfiniteMoves && !isGodMode) {
      newMoves = Math.max(0, movesLeft - 1);
      setMovesLeft(newMoves);
    }

    try {
      // Slide the two fruits past each other.
      await new Promise<void>((resolve) => {
        if (sceneRef.current) sceneRef.current.animateSwap(r1, c1, r2, c2, resolve);
        else resolve();
      });

      // Portal-related secret unlock
      if (
        (f1.tile === 'portal_in' || f2.tile === 'portal_in') &&
        currentLevel.id === 'main_4'
      ) {
        unlockSecretLevel('hidden_cloud');
      }

      let runningScore = score;
      let currentTargets: LevelTarget[] = targets.map((t) => ({ ...t }));

      for (const step of outcome.steps) {
        runningScore += step.points;

        if (step.ice.length > 0) {
          sound.playIceBreak();
          for (const pt of step.ice) {
            const iceLevel = grid[pt.r][pt.c].tile === 'ice1' ? 1 : 0;
            sceneRef.current?.triggerIceBreak(pt.r, pt.c, iceLevel as 0 | 1);
          }
        }

        if (step.honey.length > 0) {
          sound.playHoneyBreak();
          for (const pt of step.honey) {
            sceneRef.current?.triggerHoneyBreak(pt.r, pt.c, pt.destroyed);
          }
          const destroyed = step.honey.filter((h) => h.destroyed).length;
          if (destroyed > 0) {
            sessionStatsRef.current.honeySmashed += destroyed;
            if (
              currentLevel.id === 'main_3' &&
              sessionStatsRef.current.honeySmashed >= 6
            ) {
              unlockSecretLevel('hidden_honeycomb');
            }
          }
        }

        if (step.specials.length > 0) {
          sound.playSpecialCreate();
          if (step.specials.some((s) => s.type === 'rainbow')) {
            sessionStatsRef.current.rainbowCreated = true;
            unlockSecretLevel('egg_night');
          }
          if (step.specials.some((s) => s.type === 'bomb')) {
            sessionStatsRef.current.bombCreated = true;
            unlockSecretLevel('egg_sakura');
          }
        }

        if (currentLevel.id === 'main_2' && step.combo >= 4) {
          unlockSecretLevel('hidden_ice_lake');
        }
        if (
          currentLevel.theme === 'ice' &&
          step.cleared.some((item) => item.fruit === 'watermelon')
        ) {
          sessionStatsRef.current.watermelonMatchedInIce = true;
          unlockSecretLevel('egg_coral');
        }

        sessionStatsRef.current.maxCombo = Math.max(
          sessionStatsRef.current.maxCombo,
          step.combo
        );

        sound.playMatch(step.combo);
        setCombo(step.combo);

        currentTargets = applyStepToTargets(currentTargets, step, runningScore);
        setTargets(currentTargets);
        setScore(runningScore);

        const firstSpecial = step.specials[0];
        await new Promise<void>((resolve) => {
          if (sceneRef.current) {
            sceneRef.current.animateClear(
              step.cleared,
              firstSpecial ? { r: firstSpecial.r, c: firstSpecial.c, type: firstSpecial.type } : undefined,
              resolve
            );
          } else {
            resolve();
          }
        });

        await new Promise<void>((resolve) => {
          if (sceneRef.current) sceneRef.current.animateDrops(step.drops, resolve);
          else resolve();
        });

        await new Promise((r) =>
          setTimeout(r, 50 / Math.max(0.5, saveData.settings.animationSpeed))
        );
      }

      setCombo(0);

      if (outcome.shuffled) {
        sceneRef.current?.syncGrid(grid, currentLevel.theme, saveData.activeSkin);
        showToast('没有可消除的组合，已自动洗牌');
      } else {
        sceneRef.current?.syncPositionsFromGrid(grid);
      }

      setTargets(currentTargets);
      checkGameEnd(currentTargets, newMoves, runningScore);
    } finally {
      busyRef.current = false;
      setIsLocked(false);
      sceneRef.current?.syncPositionsFromGrid(grid);
      setTurnCount((n) => n + 1);
    }
  };

  // Bridge the long-lived 3D scene to the latest React handlers.
  useLayoutEffect(() => {
    handlersRef.current.onSwapAttempt = handlePlayerSwap;
    handlersRef.current.onCellClick = handleDirectCellClick;
  });

  // Hint button handler — points at a swap that actually advances the objective
  const handleGetHint = () => {
    if (isLocked || gameOverRef.current) return;
    const move = findObjectiveMove(grid, targets);
    if (move && sceneRef.current) {
      sound.playSpecialCreate();
      sceneRef.current.setHint({ r: move.r1, c: move.c1 });
      const wanted = targets
        .filter((t) => t.type === 'fruit' && t.currentCount < t.targetCount)
        .map((t) => t.fruitType);
      showToast(
        wanted.length > 0
          ? '提示：跳动的水果换一下就能推进目标'
          : '提示：跳动的水果可以交换'
      );
      if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
      hintTimerRef.current = window.setTimeout(() => {
        sceneRef.current?.setHint(null);
      }, 3500);
    } else {
      showToast('暂时没有可消除的位置，正在自动洗牌');
      shuffleBoard(grid);
      sceneRef.current?.syncGrid(grid, currentLevel.theme, saveData.activeSkin);
    }
  };

  // Gently surface a hint if the player idles in play mode.
  useEffect(() => {
    if (mode !== 'play') return;
    if (isLocked || isAnyModalOpen || gameOverRef.current) return;
    if (!grid.length || movesLeft <= 0) return;
    const timer = window.setTimeout(() => {
      handleGetHint();
    }, 9000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, isLocked, isAnyModalOpen, turnCount, movesLeft, grid.length]);

  // Auto-Play Bot Loop (cheat sandbox only)
  useEffect(() => {
    if (mode !== 'cheat') return;
    if (!isAutoPlayActive && !isTurboAutoPlay) return;

    const intervalTime = isTurboAutoPlay ? 220 : 620;

    const timer = setInterval(() => {
      if (victoryModal?.isOpen) {
        if (victoryModal.isWin) {
          const mainLevels = ALL_LEVELS.filter((l) => l.category === 'main');
          const idx = mainLevels.findIndex((l) => l.id === currentLevel.id);
          if (idx !== -1 && idx + 1 < mainLevels.length) {
            handleSelectLevel(mainLevels[idx + 1].id);
          } else {
            initLevel(currentLevel);
          }
        } else {
          initLevel(currentLevel);
        }
        return;
      }

      if (isLocked) return;

      let bestMove: { r1: number; c1: number; r2: number; c2: number } | null = null;

      for (let r = 0; r < grid.length && !bestMove; r++) {
        for (let c = 0; c < grid[r].length && !bestMove; c++) {
          const cell = grid[r][c];
          if (!cell.fruit || cell.special === 'none') continue;
          const neighbors = [
            { r: r, c: c + 1 },
            { r: r + 1, c: c },
          ];
          for (const n of neighbors) {
            if (n.r < grid.length && n.c < grid[0].length) {
              const nCell = grid[n.r][n.c];
              if (
                nCell.fruit &&
                (cell.special === 'rainbow' ||
                  nCell.special === 'rainbow' ||
                  nCell.special !== 'none')
              ) {
                bestMove = { r1: r, c1: c, r2: n.r, c2: n.c };
                break;
              }
            }
          }
        }
      }

      if (!bestMove) {
        const rows = grid.length;
        const cols = grid[0]?.length || 0;

        for (let r = 0; r < rows && !bestMove; r++) {
          for (let c = 0; c < cols && !bestMove; c++) {
            const cell = grid[r][c];
            if (!cell.fruit || cell.tile === 'empty' || cell.tile === 'honey') continue;

            const neighbors = [
              { r: r, c: c + 1 },
              { r: r + 1, c: c },
            ];

            for (const n of neighbors) {
              if (n.r < rows && n.c < cols) {
                const nCell = grid[n.r][n.c];
                if (!nCell.fruit || nCell.tile === 'empty' || nCell.tile === 'honey') continue;

                const testFruit: FruitType = cell.fruit;
                const testSpec: SpecialType = cell.special;
                cell.fruit = nCell.fruit;
                cell.special = nCell.special;
                nCell.fruit = testFruit;
                nCell.special = testSpec;

                const matches = findMatches(grid);

                nCell.fruit = cell.fruit;
                nCell.special = cell.special;
                cell.fruit = testFruit;
                cell.special = testSpec;

                if (matches.length > 0) {
                  bestMove = { r1: r, c1: c, r2: n.r, c2: n.c };
                  break;
                }
              }
            }
          }
        }
      }

      if (bestMove) {
        handlePlayerSwap(bestMove.r1, bestMove.c1, bestMove.r2, bestMove.c2);
      } else {
        handleFullBoardNova();
      }
    }, intervalTime);

    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, isAutoPlayActive, isTurboAutoPlay, isLocked, grid, victoryModal, currentLevel]);

  // ================= MODE SWITCHING =================
  const resetCheatToggles = useCallback(() => {
    setIsHammerActive(false);
    setIsFreeSwapActive(false);
    setIsTeleportSwapActive(false);
    setIsTapToPopActive(false);
    setIsInfiniteMoves(false);
    setIsAutoPlayActive(false);
    setIsTurboAutoPlay(false);
    setIsGodMode(false);
  }, []);

  /**
   * Switch between the two modes from the side panel.
   *
   * The two modes share one board, one save file and one session — the panel is
   * just a switch. Leaving 闯关 mode resets the cheat toggles and restarts the
   * level so a cheated run can never leak into the honest leaderboard.
   */
  const applyMode = (next: GameMode) => {
    const changed = next !== mode;
    if (!changed) return;

    if (next === 'play') {
      resetCheatToggles();
    }

    setMode(next);
    updateSave((prev) => ({ ...prev, mode: next }));
    sound.playSpecialCreate();
    // Restart the current level so the leaderboard stays honest after switching.
    initLevel(currentLevel);

    if (next === 'play') {
      let seen = false;
      try {
        seen = Boolean(localStorage.getItem(TUTORIAL_KEY));
      } catch {
        seen = false;
      }
      if (!seen) setIsTutorialOpen(true);
      showToast('已切回闯关模式 · 本关重新开始');
    } else {
      showToast('外挂模式已开启 · 本局不计入战绩');
    }
  };

  const closeTutorial = () => {
    try {
      localStorage.setItem(TUTORIAL_KEY, '1');
    } catch {
      /* ignore */
    }
    setIsTutorialOpen(false);
  };

  // Footer stats for the start menu
  const mainLevels = ALL_LEVELS.filter((l) => l.category === 'main');
  const mainStars = mainLevels.reduce(
    (sum, l) => sum + (saveData.records[l.id]?.stars ?? 0),
    0
  );
  const clearedLevels = Object.values(saveData.records).filter((r) => r.completed).length;
  const bestScore = saveData.records[currentLevel.id]?.highScore ?? 0;
  const canHint = !isLocked && !isAnyModalOpen && (movesLeft > 0 || isInfiniteMoves);

  return (
    <main className="relative w-full h-full overflow-hidden bg-slate-950 select-none">
      {/* 3D WebGL Canvas Viewport */}
      <div
        ref={mountRef}
        className="w-full h-full absolute inset-0 z-0 touch-none cursor-pointer"
      />

      {/* Top Narrow Navigation Header */}
      <HeaderBar
        currentLevel={currentLevel}
        soundEnabled={saveData.settings.soundEnabled}
        onToggleSound={() => {
          const next = !saveData.settings.soundEnabled;
          sound.setSoundEnabled(next);
          sound.setMusicEnabled(next);
          updateSave((prev) => ({
            ...prev,
            settings: { ...prev.settings, soundEnabled: next, musicEnabled: next },
          }));
        }}
        onOpenManual={() => setIsManualOpen(true)}
        onOpenLevels={() => setIsLevelSelectOpen(true)}
        onOpenStickers={() => setIsStickerBookOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onRestart={() => initLevel(currentLevel)}
      />

      {/* Cheat sandbox dock is only mounted in cheat mode */}
      {mode === 'cheat' && (
        <CheatsDock
          isInfiniteMoves={isInfiniteMoves}
          onToggleInfiniteMoves={() => setIsInfiniteMoves(!isInfiniteMoves)}
          onAddMoves={handleAddMoves}
          onInstantWin={handleInstantWin}
          onFullBoardNova={handleFullBoardNova}
          onRowLaser={handleRowLaser}
          onColLaser={handleColLaser}
          onShockwave={handleShockwave}
          onSpawnRainbow={handleSpawnRainbow}
          onSpawnBombRain={handleSpawnBombRain}
          onSpawnCrossLaser={handleSpawnCrossLaser}
          onStripedMatrix={handleStripedMatrix}
          onRainbowDuo={handleRainbowDuo}
          onTargetFruitTransmute={handleTargetFruitTransmute}
          onInstantMeltIce={handleInstantMeltIce}
          onInstantPurgeHoney={handleInstantPurgeHoney}
          isHammerActive={isHammerActive}
          onToggleHammer={() => {
            setIsHammerActive(!isHammerActive);
            if (isFreeSwapActive) setIsFreeSwapActive(false);
          }}
          isFreeSwapActive={isFreeSwapActive}
          onToggleFreeSwap={() => {
            setIsFreeSwapActive(!isFreeSwapActive);
            if (isHammerActive) setIsHammerActive(false);
          }}
          isTeleportSwapActive={isTeleportSwapActive}
          onToggleTeleportSwap={() => setIsTeleportSwapActive(!isTeleportSwapActive)}
          isTapToPopActive={isTapToPopActive}
          onToggleTapToPop={() => setIsTapToPopActive(!isTapToPopActive)}
          isAutoPlayActive={isAutoPlayActive}
          onToggleAutoPlay={() => setIsAutoPlayActive(!isAutoPlayActive)}
          isTurboAutoPlay={isTurboAutoPlay}
          onToggleTurboAutoPlay={() => setIsTurboAutoPlay(!isTurboAutoPlay)}
          isGodMode={isGodMode}
          onToggleGodMode={() => {
            const next = !isGodMode;
            setIsGodMode(next);
            if (next) {
              setIsInfiniteMoves(true);
              setIsFreeSwapActive(true);
              setIsTapToPopActive(true);
            }
          }}
          onLuckyShuffle={handleLuckyShuffle}
          onMaxStickers={handleMaxStickers}
          onMaxJuice={handleMaxJuice}
          onUnlockAllLevels={handleUnlockAllLevels}
          onUnlockAllSkins={handleUnlockAllSkins}
          onOneClickAllGod={handleOneClickAllGod}
        />
      )}

      {/* Mini Floating HUD */}
      <MiniHUD
        targets={targets}
        movesLeft={movesLeft}
        score={score}
        combo={combo}
        isInfiniteMoves={isInfiniteMoves}
        bestScore={bestScore}
        mode={mode}
      />

      {/* Collapsible Bottom Zen Dock */}
      <BottomZenDock
        speed={saveData.settings.animationSpeed}
        onSetSpeed={(spd) => {
          sceneRef.current?.setAnimationSpeed(spd);
          updateSave((prev) => ({
            ...prev,
            settings: { ...prev.settings, animationSpeed: spd },
          }));
        }}
        boardSkin={saveData.activeSkin}
        onSetBoardSkin={(sk) => {
          updateSave((prev) => ({ ...prev, activeSkin: sk }));
          sceneRef.current?.syncGrid(grid, currentLevel.theme, sk);
        }}
        quality={saveData.settings.quality}
        onSetQuality={(q) => {
          sceneRef.current?.setQuality(q);
          updateSave((prev) => ({
            ...prev,
            settings: { ...prev.settings, quality: q },
          }));
        }}
        onGetHint={handleGetHint}
        canHint={canHint}
        onOpenManual={() => setIsManualOpen(true)}
      />

      {/* Level start banner */}
      {introLevelId && (
        <LevelIntroToast
          key={introLevelId}
          level={currentLevel}
          onClose={() => setIntroLevelId(null)}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className="pointer-events-none absolute bottom-24 left-1/2 -translate-x-1/2 z-40 rounded-full bg-slate-900/90 border border-white/10 px-3.5 py-1.5 text-[11px] text-slate-200 shadow-lg backdrop-blur-md animate-in fade-in slide-in-from-bottom-1 duration-200">
          {toast}
        </div>
      )}

      {/* Secret Level Discovery Toast */}
      {secretToastName && (
        <SecretUnlockToast
          levelName={secretToastName}
          onClose={() => setSecretToastName(null)}
        />
      )}

      {/* Start / Mode Menu */}
      {/* Side mode panel — the two modes live side by side, player mode first */}
      <ModePanel
        mode={mode}
        isOpen={isModePanelOpen}
        onToggleOpen={() => setIsModePanelOpen((prev) => !prev)}
        onSelectMode={applyMode}
        mainStars={mainStars}
        clearedLevels={clearedLevels}
      />

      {/* First-time play tutorial */}
      {isTutorialOpen && <PlayTutorialModal onClose={closeTutorial} />}

      {/* Level Select Modal */}
      {isLevelSelectOpen && (
        <LevelSelectModal
          levels={ALL_LEVELS}
          currentLevelId={currentLevelId}
          unlockedLevelIds={saveData.unlockedLevels}
          records={saveData.records}
          onSelectLevel={handleSelectLevel}
          onClose={() => setIsLevelSelectOpen(false)}
        />
      )}

      {/* Fruit Stickers Modal */}
      {isStickerBookOpen && (
        <StickerBookModal
          stickers={saveData.stickers}
          totalJuice={saveData.totalJuice}
          onClose={() => setIsStickerBookOpen(false)}
        />
      )}

      {/* Game Manual Modal */}
      {isManualOpen && (
        <ManualModal
          onClose={() => setIsManualOpen(false)}
          onOpenLevelSelect={() => {
            setIsManualOpen(false);
            setIsLevelSelectOpen(true);
          }}
        />
      )}

      {/* Settings Modal */}
      {isSettingsOpen && (
        <SettingsModal
          settings={saveData.settings}
          mode={mode}
          onUpdateSettings={(newSet) => {
            if (newSet.soundVolume !== undefined) sound.setSoundVolume(newSet.soundVolume);
            if (newSet.musicVolume !== undefined) sound.setMusicVolume(newSet.musicVolume);
            if (newSet.soundEnabled !== undefined) sound.setSoundEnabled(newSet.soundEnabled);
            if (newSet.musicEnabled !== undefined) sound.setMusicEnabled(newSet.musicEnabled);

            updateSave((prev) => ({
              ...prev,
              settings: { ...prev.settings, ...newSet },
            }));
          }}
          onResetProgress={() => {
            localStorage.clear();
            window.location.reload();
          }}
          onOpenManual={() => setIsManualOpen(true)}
          onOpenModeMenu={() => {
            setIsSettingsOpen(false);
            setIsModePanelOpen(true);
          }}
          onClose={() => setIsSettingsOpen(false)}
        />
      )}

      {/* Victory / Game Over Modal */}
      {victoryModal && victoryModal.isOpen && (
        <VictoryModal
          isWin={victoryModal.isWin}
          level={currentLevel}
          stars={victoryModal.stars}
          score={victoryModal.score}
          movesLeft={victoryModal.movesLeft}
          juiceEarned={victoryModal.juiceEarned}
          droppedSticker={victoryModal.droppedSticker}
          unlockedSecretLevelName={victoryModal.unlockedSecretLevelName}
          isCheat={victoryModal.isCheat}
          onNextLevel={(() => {
            const idx = mainLevels.findIndex((l) => l.id === currentLevel.id);
            if (idx !== -1 && idx + 1 < mainLevels.length) {
              return () => handleSelectLevel(mainLevels[idx + 1].id);
            }
            return undefined;
          })()}
          onRestart={() => initLevel(currentLevel)}
          onOpenLevelSelect={() => {
            setVictoryModal(null);
            setIsLevelSelectOpen(true);
          }}
        />
      )}
    </main>
  );
}
