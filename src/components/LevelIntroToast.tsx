import React, { useEffect } from 'react';
import { Target } from 'lucide-react';
import { LevelConfig } from '../types/game';
import { FRUIT_STICKER_INFO } from '../game/storage';

interface LevelIntroToastProps {
  level: LevelConfig;
  onClose: () => void;
}

function targetLabel(type: string, fruitType?: string) {
  if (type === 'fruit' && fruitType) {
    return FRUIT_STICKER_INFO[fruitType]?.name ?? '水果';
  }
  if (type === 'ice') return '冰块';
  if (type === 'honey') return '蜜罐';
  return '得分';
}

export const LevelIntroToast: React.FC<LevelIntroToastProps> = ({ level, onClose }) => {
  useEffect(() => {
    const timer = setTimeout(onClose, 3200);
    return () => clearTimeout(timer);
  }, [level.id, onClose]);

  return (
    <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-20 animate-in fade-in slide-in-from-top-2 duration-300">
      <div className="pointer-events-auto rounded-2xl bg-slate-900/90 backdrop-blur-md border border-emerald-400/30 shadow-xl px-4 py-2.5 text-center text-slate-100">
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-emerald-300 font-semibold">
          <Target className="w-3.5 h-3.5" />
          <span>{level.subtitle}</span>
        </div>
        <div className="mt-1 flex items-center justify-center gap-2 text-[11px] text-slate-300">
          <span className="font-bold text-white">{level.moves} 步</span>
          <span className="text-slate-500">·</span>
          {level.targets.map((t, i) => (
            <span key={i} className="whitespace-nowrap">
              {targetLabel(t.type, t.fruitType)} ×{t.targetCount}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
