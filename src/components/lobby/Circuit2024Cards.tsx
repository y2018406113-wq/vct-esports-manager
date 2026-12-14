import { useState } from 'react';
import { ArrowRight, CalendarDays } from 'lucide-react';
import { REGIONS_BY_ID, REGION_IDS } from '../../data';
import { useCareerStore } from '../../store';
import type { RegionId, ScheduleMatch, Team } from '../../types';
import { BracketMatchCard } from './BracketMatchCard';
import { CircuitBracketTree, circuitPlayoffLayout, kickoffFinalLayout, kickoffGroupLayout } from './Circuit2024Bracket';
import { TeamBadge } from './TeamBadge';
import { isWaitingForKickoffByeOpponent } from './TournamentStagePresentation';

type CardProps={onInspectTeam:(t:Team)=>void;onWatchMatch?:(m:ScheduleMatch)=>void;activeMatchId?:string|null;readOnly?:boolean};
const slotNames:Partial<Record<NonNullable<ScheduleMatch['bracketSlot']>,string>>={
  UB_QF1:'首轮单败 · 1',UB_QF2:'首轮单败 · 2',UB_SF1:'胜者组半决赛 · 1',UB_SF2:'胜者组半决赛 · 2',
  UB_F:'胜者组决赛',LB_SF:'败者组半决赛',LB_F:'败者组决赛',GF:'总决赛',
};
const stageCode = { KICKOFF: '01', S1: '03', S2: '05' } as const;
function label(m:ScheduleMatch) {
  if(m.stage==='KICKOFF') {
    const k=m.id.split('-').at(-1)??'', group=m.id.match(/-(0|1|2)-(open1|open2|winner|elim|decider)$/)?.[1];
    if(group!==undefined) return `小组 ${'ABC'[Number(group)]} · ${({open1:'首战 1',open2:'首战 2',winner:'胜者战',elim:'淘汰战',decider:'决胜战'} as Record<string,string>)[k]}`;
    if(k.startsWith('playin')) return `附加赛 · 第 ${Number(k.at(-1))+1} 场`;
    if(k.startsWith('semi')) return '单败半决赛 · 胜者晋级马德里';
  }
  return m.bracketSlot ? slotNames[m.bracketSlot] : undefined;
}
export function Circuit2024Cards({matches,...p}:CardProps&{matches:ScheduleMatch[]}) {
  const teams=useCareerStore(s=>s.teams), user=useCareerStore(s=>s.userTeamId), sim=useCareerStore(s=>s.simulateMatch);
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    {[...matches].sort((a,b)=>a.round-b.round).map(m=><BracketMatchCard key={m.id} match={m} teams={teams} userTeamId={user}
      labelOverride={label(m)} locked={p.readOnly} activeMatchId={p.activeMatchId} onInspectTeam={p.onInspectTeam}
      onSimulate={id=>!p.readOnly && sim(id)} onWatchMatch={p.readOnly?undefined:p.onWatchMatch}/>)}
  </div>;
}
export function FourTeamMastersBracket({matches,title,...p}:CardProps&{matches:ScheduleMatch[];title:string}) {
  const teams=useCareerStore(s=>s.teams), user=useCareerStore(s=>s.userTeamId), simulate=useCareerStore(s=>s.simulateMatch);
  return <CircuitBracketTree {...p} title={title} layout={circuitPlayoffLayout(matches,false)} teams={teams} userTeamId={user} onSimulate={id=>!p.readOnly&&simulate(id)}/>;
}
export function Circuit2024Regional({brackets,kind,...p}:CardProps&{
  brackets:Record<RegionId,ScheduleMatch[]>|null;kind:'KICKOFF'|'S1'|'S2';
}) {
  const mine=useCareerStore(s=>s.userTeamId?s.teams[s.userTeamId]?.region:undefined);
  const teams=useCareerStore(s=>s.teams), user=useCareerStore(s=>s.userTeamId), simulate=useCareerStore(s=>s.simulateMatch);
  const [region,setRegion]=useState<RegionId>(mine??'CN');
  const skip=useCareerStore(s=>s.simulateCurrentStage), round=useCareerStore(s=>s.simulateCurrentRound);
  const next=useCareerStore(s=>s.getNextUserMatch()), sim=useCareerStore(s=>s.simulateNextUserMatch);
  const titles={KICKOFF:'启点赛',S1:'第一赛段 · 赛区季后赛',S2:'第二赛段 · 赛区季后赛'};
  const rules={KICKOFF:'11 队分三组双败 → 小组第二打附加循环赛 → 四队单败 → 冠亚军晋级马德里。',
    S1:'六队季后赛：两队首轮轮空，首轮败者淘汰，之后双败，前三晋级上海大师赛。',
    S2:'两赛段总战绩前六进入季后赛，前三直通首尔，第四席由其余队伍中全年积分最高者获得。'};
  if(!brackets) return <p className="circuit-panel p-5">完成该赛段常规赛后解锁六队季后赛。</p>;
  const list=brackets[region];
  const waitingForByeOpponent = kind === 'KICKOFF' && !next && mine && isWaitingForKickoffByeOpponent(brackets[mine], user);
  const treeProps={...p,teams,userTeamId:user,onSimulate:(id:string)=>{if(!p.readOnly)simulate(id);}};
  const playoff=kind==='KICKOFF'?kickoffFinalLayout(list):circuitPlayoffLayout(list,true);
  const playIn=kind==='KICKOFF'?list.filter(m=>/-playin[0-2]$/.test(m.id)):[];
  const completed=list.length-list.filter(m=>m.status==='PENDING').length;
  const opponents = next ? [teams[next.teamAId ?? ''], teams[next.teamBId ?? '']] : [];
  return <section className="circuit-panel min-w-0 space-y-5 p-4 sm:p-6" aria-label={titles[kind]}>
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-4">
      <div>
        <p className="font-mono text-[11px] font-bold tracking-[0.18em] text-[#ff8790]">2024 赛季 / {stageCode[kind]}</p>
        <h2 className="vct-display mt-1 text-2xl leading-tight text-white">{titles[kind]}</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-300">{rules[kind]}</p>
      </div>
      <div className="text-xs text-slate-400"><span className="font-mono font-bold text-white">{completed}/{list.length}</span> 场已完成 · {REGIONS_BY_ID[region].shortName}</div>
    </header>
    {!p.readOnly && (
      <div className="min-w-0 space-y-3">
        {next ? (
          <div data-testid="circuit-next-match" className="rounded-2xl border border-[#ff626d]/35 border-l-4 border-l-[#ff626d] bg-[#151c28] p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#ffadb3]"><CalendarDays aria-hidden="true" size={15}/> 我队下一场</span>
              <span className="text-xs text-slate-300">{label(next) ?? titles[kind]}</span>
              <span className="rounded border border-white/15 px-1.5 py-0.5 font-mono text-xs text-slate-200">BO{next.bestOf}</span>
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-5">
                {opponents.map((team, index) => (
                  <div key={index} className={`flex min-w-0 items-center gap-2 ${index ? 'col-start-3 row-start-1 flex-row-reverse text-right' : ''}`}>
                    {team && <TeamBadge team={team} size="sm"/>}
                    <div className="min-w-0">
                      <p className="truncate text-base font-extrabold leading-tight text-white" title={team?.name}>{team?.shortName ?? '待定'}</p>
                      <p className="hidden truncate text-xs text-slate-400 sm:block">{team?.name}</p>
                    </div>
                  </div>
                ))}
                <span className="col-start-2 row-start-1 font-mono text-xs font-black tracking-wide text-slate-400">VS</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {p.onWatchMatch && <button type="button" className="circuit-cta inline-flex min-h-11 items-center justify-center gap-2 px-4 text-sm" onClick={()=>p.onWatchMatch?.(next)}>执教下一场<ArrowRight aria-hidden="true" size={15}/></button>}
                <button type="button" className="circuit-link min-h-11" onClick={()=>sim()}>模拟我队下一场</button>
              </div>
            </div>
          </div>
        ) : (
          <p className="rounded-xl border border-white/10 bg-[#151c28] px-4 py-3 text-sm text-slate-300">
            {waitingForByeOpponent
              ? '我队首轮轮空，已进入小组胜者战。对手待定，点击「模拟当前轮」推进。'
              : '暂无已排定的我队比赛。可模拟当前轮，推进其他队伍的赛程。'}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="circuit-link" onClick={()=>round()}>模拟当前轮</button>
          <button type="button" className="circuit-link" onClick={()=>skip()}>模拟完成本赛段</button>
        </div>
      </div>
    )}
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4">
      <div role="group" aria-label="赛区赛程" className="flex flex-wrap gap-2">
        {REGION_IDS.map(r=><button type="button" key={r} aria-pressed={region===r} onClick={()=>setRegion(r)} className="circuit-link min-w-11">{REGIONS_BY_ID[r].shortName}</button>)}
      </div>
    </div>
    {kind==='KICKOFF'&&<>
      {[0,1,2].map(group=><CircuitBracketTree key={group} {...treeProps}
        title={`小组 ${'ABC'[group]}`} layout={kickoffGroupLayout(list,group)}/>)}
      {playIn.length>0&&<section aria-label="附加循环赛" className="space-y-2"><h3 className="text-sm font-black text-white">附加循环赛</h3>
        <Circuit2024Cards {...p} matches={playIn}/></section>}
    </>}
    {playoff.nodes.length>0
      ? <CircuitBracketTree {...treeProps} title={kind==='KICKOFF'?'启点赛淘汰赛':'胜者组 / 败者组'} layout={playoff}/>
      : kind==='KICKOFF'&&<p className="text-xs text-slate-300">小组赛与附加赛完成后解锁半决赛对阵。</p>}

  </section>;
}
