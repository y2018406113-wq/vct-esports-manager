import { diagnose, timeoutNames } from '../../engine/CoachTimeout';
import { showModalCompat } from '../../utils/showModalCompat';
import { Flame, HeartPulse, ShieldCheck, Sparkles, Timer, X, Zap } from 'lucide-react';
import { useId, useLayoutEffect, useRef } from 'react';
import type { Team, TeamSide, TimeoutBuffType } from '../../types';
import type { SimulationSnapshot } from '../../engine/SimulationLoop';
import { decodeReview } from '../../engine/MatchReviewTelemetry';

export function recentEvidence(s:SimulationSnapshot,side:TeamSide){
  const history=s.round.roundHistory.slice(-5);
  const rows=decodeReview([s.players.map(p=>[p.playerId,p.teamSide]),history.map(r=>r.reviewRow)]);
  return [true,false].map(attack=>{
    const rounds=rows.filter(r=>(r.attack===side)===attack);
    const lost=rounds.filter(r=>r.winner!==side);
    const zones=new Map<string,number>();
    for(const r of lost)for(const k of r.kills){
      if(k.victim[1]!==side||!k.dead)continue;
      const d=k.dead;
      const distance=(p:typeof d)=>Math.hypot(p.x-d.x,p.y-d.y);
      const loc=s.map.calloutLabels?.slice().sort((a,b)=>distance(a.position)-distance(b.position))[0];
      if(!loc||distance(loc.position)>120)continue;
      const name=loc.textZh??loc.text;
      zones.set(name,(zones.get(name)??0)+1);
    }
    const hot=[...zones].sort((a,b)=>b[1]-a[1])[0];
    return {label:attack?'进攻':'防守',n:rounds.length,lost:lost.map(r=>'R'+r.n),hot};
  });
}

export interface TimeoutBuffSpec {
  id: TimeoutBuffType;
  title: string;
  subtitle: string;
  desc: string;
  accentCls: string;
}

export const COACH_TIMEOUT_BUFFS: TimeoutBuffSpec[] = [
  {
    id: 'FAKE_WEAK',
    title: timeoutNames.FAKE_WEAK,
    subtitle: '进攻 · 拉动轮转',
    desc: '向失分热点交烟佯攻，主力静步贴近弱侧。',
    accentCls: 'border-yellow-400/50 bg-yellow-500/10 hover:border-yellow-300',
  },
  {
    id: 'ANTI_ECO_PROTOCOL',
    title: timeoutNames.ANTI_ECO_PROTOCOL,
    subtitle: '防守 · 开局反清',
    desc: '加强失分热点的交叉火力，开局用道具抢回前点。',
    accentCls: 'border-sky-400/50 bg-sky-500/12 hover:border-sky-300',
  },
  {
    id: 'CLUTCH_COMPOSURE',
    title: '稳住队内心态',
    subtitle: '通用 · 调整心态',
    desc: '清除连败交火惩罚。人数劣势时抱团，强化残局和补枪。',
    accentCls: 'border-rose-400/50 bg-rose-500/12 hover:border-rose-300',
  },
  {
    id: 'UTILITY_SYNC',
    title: timeoutNames.UTILITY_SYNC,
    subtitle: '进攻 · 分路控图',
    desc: '先稳住中路和侧翼，再等烟闪落地，两路同步切入。',
    accentCls: 'border-amber-400/50 bg-amber-500/12 hover:border-amber-300',
  },
  {
    id: 'PISTOL_EXECUTE_BOOST',
    title: timeoutNames.PISTOL_EXECUTE_BOOST,
    subtitle: '防守 · 保留道具',
    desc: '让点保命，集结后烟闪反清，由一人试拆、队友掩护。',
    accentCls: 'border-[#00E5CC]/50 bg-[#00E5CC]/12 hover:border-[#00E5CC]',
  },
];

export interface TacticalTimeoutModalProps {
  snapshot: SimulationSnapshot;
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
  team, side, snapshot,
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

  const attack=snapshot.timeout.orderAttack===side;
  const diagnosis=diagnose(snapshot.round.roundHistory,side,attack);
  const recent=recentEvidence(snapshot,side);
  const n=snapshot.round.roundHistory.slice(-5).length;
  const halfLabel =
    roundNumber <= 12 ? '上半场' : roundNumber <= 24 ? '下半场' : '加时赛';

  const iconForBuff = (id: TimeoutBuffType) => {
    switch (id) {
      case 'FAKE_WEAK':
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
      className="fixed inset-0 m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl bg-transparent p-0 backdrop:bg-black/80 backdrop:backdrop-blur-md"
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
                  暂停教练板 · R{snapshot.timeout.orderRound} 起执行 3 回合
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
          <p className="mt-2 text-xs leading-5 text-slate-300">每半场各 2 次，R25 保留余次并加 1。确认扣 1 次，取消不扣。</p>
        </div>

        <section className="mx-5 mt-4 rounded-xl border border-white/10 bg-black/20 p-3 text-xs text-slate-300" aria-label="本图失分证据">
          <h3 className="mb-2 font-bold text-white">本图 · {n<3?'不足 3 回合，暂不判断热点':'最近 '+n+' 回合'}<span className="float-right text-teal-300">{attack?'进攻':'防守'}指令</span></h3>
          {n>=3&&recent.map(r=><div key={r.label} className="flex flex-wrap gap-x-3 py-1">
            <b>{r.label}</b>{r.n?<><span className="text-rose-200">失分 {r.lost.length}/{r.n}　{r.lost.join(' ')}</span>
              <span>{r.hot?'阵亡热点 · '+r.hot[0]+' 附近 × '+r.hot[1]:'无可定位的阵亡记录'}</span></>:'无回合记录'}
          </div>)}
          {n>=3&&recent.reduce((v,r)=>v+r.n,0)<n&&<p>部分回合遥测缺失，已排除。</p>}
        </section>
        {(onOpenCoach || onOpenWhiteboard) && (
          <div className="flex flex-wrap gap-2 px-5 pt-4">
            {onOpenCoach && <button type="button" data-testid="timeout-coach-open" onClick={onOpenCoach}
              className="min-h-11 rounded-lg border border-good/50 bg-good/10 px-4 text-sm font-bold text-good hover:bg-good/20">
              开局站位 · {nextRound ? '下回合预案' : '本回合站位'}
            </button>}
            {onOpenWhiteboard && <button type="button" data-testid="timeout-whiteboard-open" onClick={onOpenWhiteboard}
              className="min-h-11 rounded-lg border border-sky-300/50 bg-sky-400/10 px-4 text-sm font-bold text-sky-100 hover:bg-sky-400/20">
              战术画板 · {(whiteboardNextRound ?? nextRound) ? '下回合' : '本回合'}
            </button>}
          </div>
        )}

        <p className="px-5 pt-3 text-xs text-slate-400">{diagnosis.evidence}。未来 3 回合同侧执行，换图结束。</p>
        <p className="px-5 pt-1 text-sm font-bold text-teal-300">建议 · {timeoutNames[diagnosis.card]}</p>
        <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-3">
          {COACH_TIMEOUT_BUFFS.filter(b=>b.id==='CLUTCH_COMPOSURE'||attack===(b.id==='UTILITY_SYNC'||b.id==='FAKE_WEAK')).map((b) => (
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
