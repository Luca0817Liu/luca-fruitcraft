import React from 'react';
import { LevelTarget, GameMode } from '../types/game';
import { FRUIT_STICKER_INFO } from '../game/storage';
import { Footprints, Trophy, Infinity as InfinityIcon } from 'lucide-react';

interface MiniHUDProps {
  targets: LevelTarget[];
  movesLeft: number;
  score: number;
  combo: number;
  isInfiniteMoves?: boolean;
  bestScore?: number;
  mode?: GameMode;
}

function targetMeta(target: LevelTarget) {
  if (target.type === 'fruit' && target.fruitType) {
    return {
      icon: FRUIT_STICKER_INFO[target.fruitType]?.icon || '🍎',
      label: FRUIT_STICKER_INFO[target.fruitType]?.name || '水果',
    };
  }
  if (target.type === 'ice') return { icon: '🧊', label: '破冰' };
  if (target.type === 'honey') return { icon: '🍯', label: '蜜罐' };
  return { icon: '⭐', label: '得分' };
}

export const MiniHUD: React.FC<MiniHUDProps> = ({
  targets,
  movesLeft,
  score,
  combo,
  isInfiniteMoves,
  bestScore = 0,
  mode = 'play',
}) => {
  const movesDanger = !isInfiniteMoves && movesLeft <= 5;

  return (
    <div className="absolute top-14 right-2 z-10 pointer-events-none select-none flex flex-col items-end gap-1.5">
      <div className="pointer-events-auto w-[164px] bg-slate-900/80 backdrop-blur-md border border-white/10 rounded-2xl p-2.5 shadow-lg flex flex-col gap-2">
        {/* Moves */}
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 text-[11px] font-medium text-slate-300">
            <Footprints className="w-3.5 h-3.5 text-amber-300" />
            <span>剩余步数</span>
          </span>
          <span
            className={`flex items-center gap-0.5 text-lg leading-none font-black tabular-nums ${
              isInfiniteMoves
                ? 'text-emerald-400'
                : movesDanger
                ? 'text-rose-400 animate-pulse'
                : 'text-amber-300'
            }`}
          >
            {isInfiniteMoves ? <InfinityIcon className="w-5 h-5" /> : movesLeft}
          </span>
        </div>

        {/* Targets */}
        <div className="flex flex-col gap-1.5 border-t border-white/10 pt-1.5">
          <span className="text-[10px] text-slate-400">本关目标</span>
          {targets.map((tgt, i) => {
            const meta = targetMeta(tgt);
            const done = tgt.currentCount >= tgt.targetCount;
            const ratio = Math.max(0, Math.min(1, tgt.currentCount / Math.max(1, tgt.targetCount)));
            return (
              <div key={i} className={done ? 'opacity-70' : ''}>
                <div className="flex items-center justify-between gap-1 text-[11px]">
                  <span className="flex items-center gap-1 text-slate-200 min-w-0">
                    <span>{meta.icon}</span>
                    <span className="truncate">{meta.label}</span>
                  </span>
                  <span
                    className={`tabular-nums font-semibold shrink-0 ${
                      done ? 'text-emerald-400' : 'text-slate-300'
                    }`}
                  >
                    {done ? '✓' : `${Math.min(tgt.currentCount, tgt.targetCount)}/${tgt.targetCount}`}
                  </span>
                </div>
                <div className="mt-0.5 h-1 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      done ? 'bg-emerald-400' : 'bg-gradient-to-r from-amber-400 to-pink-400'
                    }`}
                    style={{ width: `${ratio * 100}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Score */}
        <div className="flex items-center justify-between text-[11px] text-slate-400 border-t border-white/10 pt-1.5">
          <span className="flex items-center gap-1">
            <Trophy className="w-3 h-3 text-amber-400" />
            <span>得分</span>
          </span>
          <span className="font-bold text-slate-100 tabular-nums">{score}</span>
        </div>
        {mode === 'play' && bestScore > 0 && (
          <div className="flex items-center justify-between text-[10px] text-slate-500 -mt-1">
            <span>最佳</span>
            <span className="tabular-nums">{Math.max(bestScore, score)}</span>
          </div>
        )}
      </div>

      {combo > 1 && (
        <div className="bg-amber-500/90 text-slate-950 font-bold text-xs px-2.5 py-1 rounded-full shadow-md animate-bounce flex items-center gap-1">
          <span>✨ 连锁 x{combo}</span>
        </div>
      )}
    </div>
  );
};
