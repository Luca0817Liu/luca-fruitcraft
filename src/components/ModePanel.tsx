import React from 'react';
import { Gamepad2, Wand2, ChevronRight, ChevronLeft, Sparkles, Zap } from 'lucide-react';
import { GameMode } from '../types/game';

interface ModePanelProps {
  mode: GameMode;
  isOpen: boolean;
  onToggleOpen: () => void;
  onSelectMode: (mode: GameMode) => void;
  mainStars: number;
  clearedLevels: number;
}

/**
 * A slim, always-available side panel that merges the two modes into one game.
 *
 * The player starts in 闯关 mode; the cheat sandbox is a switch right here
 * instead of a separate app or a blocking menu. The panel collapses to a tab so
 * it never covers the board.
 */
export const ModePanel: React.FC<ModePanelProps> = ({
  mode,
  isOpen,
  onToggleOpen,
  onSelectMode,
  mainStars,
  clearedLevels,
}) => {
  const isCheat = mode === 'cheat';

  return (
    <div className="absolute top-14 left-2 z-30 pointer-events-auto select-none flex items-start gap-1.5">
      {/* Collapsed tab */}
      {!isOpen && (
        <button
          onClick={onToggleOpen}
          className={`flex items-center gap-1 px-2 py-1.5 rounded-xl text-[11px] font-bold border shadow-md backdrop-blur-md transition-all cursor-pointer hover:brightness-110 ${
            isCheat
              ? 'bg-purple-500/25 border-purple-400/50 text-purple-200'
              : 'bg-slate-900/80 border-white/10 text-slate-200'
          }`}
          title="展开模式面板"
        >
          {isCheat ? (
            <Wand2 className="w-3.5 h-3.5" />
          ) : (
            <Gamepad2 className="w-3.5 h-3.5" />
          )}
          <span>{isCheat ? '外挂' : '闯关'}</span>
          <ChevronRight className="w-3 h-3" />
        </button>
      )}

      {/* Expanded panel */}
      {isOpen && (
        <div
          data-testid="mode-panel"
          className="w-[248px] max-w-[80vw] rounded-2xl bg-slate-900/90 backdrop-blur-xl border border-white/10 shadow-2xl overflow-hidden flex flex-col animate-in slide-in-from-left-2 duration-200"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-3 py-2.5 border-b border-white/10 bg-slate-950/40">
            <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>游戏模式</span>
            </span>
            <button
              onClick={onToggleOpen}
              className="p-1 text-slate-400 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer"
              title="收起面板"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          {/* Mode switch */}
          <div className="p-2.5 flex flex-col gap-2">
            <button
              onClick={() => onSelectMode('play')}
              className={`w-full rounded-xl p-2.5 border text-left transition-all cursor-pointer ${
                !isCheat
                  ? 'bg-emerald-500/20 border-emerald-400/60 shadow-md shadow-emerald-500/10'
                  : 'bg-white/5 border-white/10 hover:bg-white/10'
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`p-1.5 rounded-lg ${
                    !isCheat ? 'bg-emerald-500/25 text-emerald-300' : 'bg-white/5 text-slate-400'
                  }`}
                >
                  <Gamepad2 className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <span className="block text-xs font-bold text-white">闯关模式</span>
                  <span className="block text-[10px] text-slate-400">
                    {isCheat ? '点此切回正经存档' : '当前模式 · 计星级与解锁'}
                  </span>
                </div>
              </div>
            </button>

            <button
              onClick={() => onSelectMode('cheat')}
              className={`w-full rounded-xl p-2.5 border text-left transition-all cursor-pointer ${
                isCheat
                  ? 'bg-purple-500/20 border-purple-400/60 shadow-md shadow-purple-500/10'
                  : 'bg-white/5 border-white/10 hover:bg-white/10'
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`p-1.5 rounded-lg ${
                    isCheat ? 'bg-purple-500/25 text-purple-300' : 'bg-white/5 text-slate-400'
                  }`}
                >
                  <Wand2 className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <span className="block text-xs font-bold text-white">外挂模式</span>
                  <span className="block text-[10px] text-slate-400">
                    {isCheat ? '已开启 · 不计战绩' : '点此开启 30 项解压特权'}
                  </span>
                </div>
              </div>
            </button>
          </div>

          {/* Stats */}
          <div className="px-3 pb-2.5 -mt-1 flex items-center gap-3 text-[10px] text-slate-400">
            <span className="flex items-center gap-1">
              <span className="text-amber-400">★</span>
              {mainStars}/15
            </span>
            <span className="w-px h-2.5 bg-white/10" />
            <span>已通 {clearedLevels} 关</span>
          </div>

          {/* Cheat hint */}
          {isCheat && (
            <div className="px-3 pb-3 -mt-1">
              <div className="rounded-xl bg-purple-500/10 border border-purple-400/25 px-2.5 py-2 text-[10px] text-purple-200 leading-relaxed">
                <Zap className="w-3 h-3 inline mb-0.5" />{' '}
                外挂已开启，左上角会出现特权工具栏。本局<strong>不计星级、不解锁关卡</strong>。
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
