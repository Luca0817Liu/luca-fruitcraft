import React, { useState } from 'react';
import { X, ArrowRight, ArrowLeft, Hand, Sparkles, Target, Check } from 'lucide-react';

interface PlayTutorialModalProps {
  onClose: () => void;
}

const STEPS = [
  {
    icon: Hand,
    color: 'text-emerald-300',
    bg: 'bg-emerald-500/15',
    title: '第一步 · 交换水果',
    body: '按住一颗水果，向上下左右任意相邻格子拖动（或先点一下水果选中，再点相邻格子）。两个水果就会交换位置。',
    demo: ['🍓', '↔', '🍊'],
  },
  {
    icon: Sparkles,
    color: 'text-amber-300',
    bg: 'bg-amber-500/15',
    title: '第二步 · 连成三个',
    body: '横着或竖着连成 3 个以上相同水果就能消除。连成 4 个会生成条纹果，5 个会生成彩虹果，特殊水果互相交换还能触发超强连携。',
    demo: ['🍇', '🍇', '🍇'],
  },
  {
    icon: Target,
    color: 'text-cyan-300',
    bg: 'bg-cyan-500/15',
    title: '第三步 · 完成目标',
    body: '右上角显示本关目标和剩余步数。每交换一次消耗 1 步，步数用完前完成所有目标即可通关。卡住了就点底部「找提示」。',
    demo: ['🎯', '24', '⏳'],
  },
];

export const PlayTutorialModal: React.FC<PlayTutorialModalProps> = ({ onClose }) => {
  const [step, setStep] = useState(0);
  const current = STEPS[step];
  const Icon = current.icon;

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center p-3 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-sm rounded-3xl border border-white/10 bg-slate-900 shadow-2xl text-slate-100 overflow-hidden">
        <button
          onClick={onClose}
          className="absolute top-3 right-3 p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          title="跳过教程"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="px-6 pt-7 pb-5 text-center">
          <div className={`mx-auto w-14 h-14 rounded-2xl ${current.bg} flex items-center justify-center mb-4`}>
            <Icon className={`w-7 h-7 ${current.color}`} />
          </div>

          <div className="flex items-center justify-center gap-2 text-3xl mb-4 h-10">
            {current.demo.map((item, i) => (
              <span
                key={i}
                className={`${item === '↔' ? 'text-slate-500 text-xl' : ''} drop-shadow`}
              >
                {item}
              </span>
            ))}
          </div>

          <h2 className="text-lg font-bold text-white">{current.title}</h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-400 min-h-[64px]">{current.body}</p>

          <div className="flex items-center justify-center gap-1.5 mt-4">
            {STEPS.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all ${
                  i === step ? 'w-6 bg-emerald-400' : 'w-1.5 bg-white/20'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-white/10 bg-slate-950/40 flex items-center justify-between gap-2">
          <button
            onClick={() => (step === 0 ? onClose() : setStep(step - 1))}
            className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{step === 0 ? '跳过' : '上一步'}</span>
          </button>

          {step < STEPS.length - 1 ? (
            <button
              onClick={() => setStep(step + 1)}
              className="flex items-center gap-1 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
            >
              <span>下一步</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={onClose}
              className="flex items-center gap-1 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>开始消除</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
