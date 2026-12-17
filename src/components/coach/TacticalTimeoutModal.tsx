import { showModalCompat } from '../../utils/showModalCompat';
import { Flame, HeartPulse, ShieldCheck, Sparkles, Timer, X, Zap } from 'lucide-react';
import { useId, useLayoutEffect, useRef } from 'react';
import type { Team, TeamSide, TimeoutBuffType } from '../../types';

export interface TimeoutBuffSpec {
  id: TimeoutBuffType;
  title: string;
  subtitle: string;
  desc: string;
  accentCls: string;
}

export const COACH_TIMEOUT_BUFFS: TimeoutBuffSpec[] = [
  {
    id: 'ANTI_ECO_PROTOCOL',
    title: '复盘对手习惯',
    subtitle: 'OPPONENT TENDENCY READ',
    desc: '未来 2 回合全队架枪反应时间 -18%，卡点与 Refrag 补枪精准度显著提升。',
    accentCls: 'border-sky-400/50 bg-sky-500/12 hover:border-sky-300',
  },
  {
    id: 'CLUTCH_COMPOSURE',
    title: '稳住队内心态',
    subtitle: 'RESET MORALE & CLUTCH FOCUS',
    desc: '清空连败心理压力，未来 2 回合残局（Clutch）与抗压枪法大幅提升（+10%~+18%）。',
    accentCls: 'border-rose-400/50 bg-rose-500/12 hover:border-rose-300',
  },
  {
    id: 'UTILITY_SYNC',
    title: '提速爆弹执行',
    subtitle: 'FAST EXECUTE PROTOCOL',
    desc: '未来 2 回合道具同步提前 0.25s，突破移速 +10%，强攻进点协同拉满。',
    accentCls: 'border-amber-400/50 bg-amber-500/12 hover:border-amber-300',
  },
  {
    id: 'PISTOL_EXECUTE_BOOST',
    title: '铁血回防纪律',
    subtitle: 'DISCIPLINED RETAKE & FAKE',
    desc: '未来 2 回合防守转点移速 +12%，回防集结同步缩减 35%，假拆博弈强化。',
    accentCls: 'border-[#00E5CC]/50 bg-[#00E5CC]/12 hover:border-[#00E5CC]',
  },
];

export interface TacticalTimeoutModalProps {
  team: Team;
  side: TeamSide;
  timeoutsLeft: number;
  roundNumber: number;
  onSelectBuff: (buff: TimeoutBuffType) => void;
  onCancel: () => void;
  onOpenCoach?: () => void;
  onOpenWhiteboard?: () => void;
  nextRound?: boolean;
  whiteboardNextRound?: boolean;
}

export function TacticalTimeoutModal({
  team,
  timeoutsLeft,
  roundNumber,
  onSelectBuff,
  onCancel,
  onOpenCoach,
  onOpenWhiteboard,
  nextRound,
  whiteboardNextRound,
}: TacticalTimeoutModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const close = showModalCompat(dialog);
    return close;
  }, []);

  const halfLabel =
    roundNumber <= 12 ? '上半场' : roundNumber <= 24 ? '下半场' : '加时赛';

  const iconForBuff = (id: TimeoutBuffType) => {
    switch (id) {
      case 'ANTI_ECO_PROTOCOL':
        return <Sparkles className="h-5 w-5 text-sky-300" />;
      case 'CLUTCH_COMPOSURE':
        return <HeartPulse className="h-5 w-5 text-rose-300" />;
      case 'UTILITY_SYNC':
        return <Zap className="h-5 w-5 text-amber-300" />;
      case 'PISTOL_EXECUTE_BOOST':
        return <ShieldCheck className="h-5 w-5 text-[#00E5CC]" />;
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onCancel(); }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const choices = event.currentTarget.querySelectorAll('button');
        const first = choices[0];
        const last = choices[choices.length - 1];
        if (event.target === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl bg-transparent p-0 backdrop:bg-black/80 backdrop:backdrop-blur-md"
      data-testid="tactical-timeout-modal"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-purple-400/50 bg-[#0D131E] shadow-[0_0_50px_rgba(168,85,247,0.3)]">
        {/* Broadcast Header Strip */}
        <div className="border-b border-white/10 bg-gradient-to-r from-[#23122B] via-[#131926] to-[#0E1E24] px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-purple-400/50 bg-purple-500/20">
                <Timer className="h-4 w-4 animate-pulse text-purple-200" />
              </span>
              <div>
                <div className="font-mono text-[10px] font-black tracking-widest text-purple-300 uppercase">
                  TACTICAL TIMEOUT · {team.shortName} 主教练请求暂停
                </div>
                <h2 id={titleId} className="text-lg font-black text-white">
                  教练战术布置（4 选 1 · 未来 2 回合生效）
                </h2>
              </div>
            </div>
            <div className="rounded-lg border border-white/15 bg-black/40 px-3 py-1 font-mono text-[11px] font-bold text-slate-200">
              {halfLabel} · 剩余 {timeoutsLeft} 次
            </div>
            <button type="button" onClick={onCancel} data-testid="timeout-cancel"
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-white/20 px-3 text-sm font-bold text-white hover:bg-white/10">
              <X className="h-4 w-4" aria-hidden="true" />取消暂停
            </button>
          </div>
          <p className="mt-2 text-xs leading-5 text-slate-300">选卡恢复比赛时才消耗 1 次。取消或按 Esc 不扣次数。</p>
        </div>

        {(onOpenCoach || onOpenWhiteboard) && (
          <div className="flex flex-wrap gap-2 px-5 pt-4">
            {onOpenCoach && <button type="button" data-testid="timeout-coach-open" onClick={onOpenCoach}
              className="min-h-11 rounded-lg border border-good/50 bg-good/10 px-4 text-sm font-bold text-good hover:bg-good/20">
              教练接管 · {nextRound ? '下回合预案' : '本回合配装与站位'}
            </button>}
            {onOpenWhiteboard && <button type="button" data-testid="timeout-whiteboard-open" onClick={onOpenWhiteboard}
              className="min-h-11 rounded-lg border border-sky-300/50 bg-sky-400/10 px-4 text-sm font-bold text-sky-100 hover:bg-sky-400/20">
              战术画板 · {(whiteboardNextRound ?? nextRound) ? '下回合' : '本回合'}
            </button>}
          </div>
        )}

        {/* 4 Buff Choices */}
        <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
          {COACH_TIMEOUT_BUFFS.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onSelectBuff(b.id)}
              data-testid={`timeout-buff-${b.id}`}
              className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition ${b.accentCls}`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-sm font-black text-white">
                    {iconForBuff(b.id)}
                    <span>{b.title}</span>
                  </span>
                  <Flame className="h-3.5 w-3.5 text-amber-300 opacity-0 transition group-hover:opacity-100" />
                </div>
                <div className="mt-0.5 font-mono text-[9px] font-bold tracking-wider text-slate-400">
                  {b.subtitle}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-200">
                  {b.desc}
                </p>
              </div>
              <div className="mt-3 font-mono text-[10px] font-black text-[#00E5CC] uppercase">
                点击布置并恢复比赛 →
              </div>
            </button>
          ))}
        </div>
      </div>
    </dialog>
  );
}
