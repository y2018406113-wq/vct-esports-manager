import { useState } from 'react';
import { REGIONS_BY_ID, REGION_IDS } from '../../data';
import { useCareerStore } from '../../store';
import type { RegionId, ScheduleMatch, Team } from '../../types';
import { BracketMatchCard } from './BracketMatchCard';

type CardProps={onInspectTeam:(t:Team)=>void;onWatchMatch?:(m:ScheduleMatch)=>void;activeMatchId?:string|null;readOnly?:boolean};
const slotNames:Partial<Record<NonNullable<ScheduleMatch['bracketSlot']>,string>>={
  UB_QF1:'首轮单败 · 1',UB_QF2:'首轮单败 · 2',UB_SF1:'胜者组半决赛 · 1',UB_SF2:'胜者组半决赛 · 2',
  UB_F:'胜者组决赛',LB_SF:'败者组半决赛',LB_F:'败者组决赛',GF:'总决赛',
};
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
export function Circuit2024Regional({brackets,kind,...p}:CardProps&{
  brackets:Record<RegionId,ScheduleMatch[]>|null;kind:'KICKOFF'|'S1'|'S2';
}) {
  const mine=useCareerStore(s=>s.userTeamId?s.teams[s.userTeamId]?.region:undefined);
  const [region,setRegion]=useState<RegionId>(mine??'CN');
  const skip=useCareerStore(s=>s.simulateCurrentStage), round=useCareerStore(s=>s.simulateCurrentRound);
  const next=useCareerStore(s=>s.getNextUserMatch()), sim=useCareerStore(s=>s.simulateNextUserMatch);
  const [all,showAll]=useState(false);
  const titles={KICKOFF:'启点赛',S1:'第一赛段 · 赛区季后赛',S2:'第二赛段 · 赛区季后赛'};
  const rules={KICKOFF:'11 队分三组双败 → 小组第二打附加循环赛 → 四队单败 → 冠亚军晋级马德里。',
    S1:'六队季后赛：两队首轮轮空，首轮败者淘汰，之后双败，前三晋级上海大师赛。',
    S2:'两赛段总战绩前六进入季后赛。前三直通首尔，另一个席位给未直通的积分第一。'};
  if(!brackets) return <p className="circuit-panel p-5">完成该赛段常规赛后解锁六队季后赛。</p>;
  const list=brackets[region];
  const show=all?list:list.filter(m=>m.status==='PENDING');
  return <section className="circuit-panel space-y-4 p-4">
    <div><h2 className="vct-display text-xl text-white">{titles[kind]}</h2><p className="text-sm text-slate-300">{rules[kind]}</p></div>
    <div className="flex flex-wrap gap-2">
      {REGION_IDS.map(r=><button type="button" key={r} aria-pressed={region===r} onClick={()=>setRegion(r)} className="circuit-link">{REGIONS_BY_ID[r].shortName}</button>)}
      <button type="button" aria-pressed={all} onClick={()=>showAll(!all)} className="circuit-link">{all?'仅看未完赛':'显示全部比赛'}</button>
    </div>
    {!p.readOnly && <div className="flex flex-wrap gap-2">
      {next && p.onWatchMatch && <button type="button" className="circuit-cta px-3 py-2" onClick={()=>p.onWatchMatch?.(next)}>执教下一场</button>}
      {next && <button type="button" className="circuit-link" onClick={()=>sim()}>模拟我队下一场</button>}
      <button type="button" className="circuit-link" onClick={()=>round()}>模拟当前轮</button>
      <button type="button" className="circuit-link" onClick={()=>skip()}>模拟完成本赛段</button>
    </div>}
    <Circuit2024Cards {...p} matches={show.length?show:list}/>
  </section>;
}
