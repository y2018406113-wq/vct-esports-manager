import { useMemo, useState } from 'react';
import { loadPanel, ViewBoundary } from '../loadPanel';
import { useCareerStore } from '../../store';
import { rivalries } from '../../store/rivalryIndex';
import { sameClub, significantAlumni } from '../../store/chronicleFacts';
import type { Team } from '../../types';

const Chronicle=loadPanel<{close:()=>void;legends?:boolean}>(()=>import('./DynastyChronicle').then(m=>m.DynastyChronicle));
const Brief=loadPanel<{home:Team;foe:Team;compact?:boolean}>(()=>import('./DynastyChronicle').then(m=>m.RivalryBrief));

export function ChronicleEntry({legends=false}:{legends?:boolean}={}){
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className={legends?'circuit-link min-h-11':'circuit-panel mx-3 my-3 px-4 py-3 text-left text-good md:mx-6'}
      onClick={()=>setOpen(true)}>{legends?'查看队史传奇纪念':'打开王朝编年史 · 宿敌与传奇'}</button>
    {open&&<ViewBoundary exit={()=>setOpen(false)}><Chronicle close={()=>setOpen(false)} legends={legends}/></ViewBoundary>}
  </>;
}
export function RivalryEntry({home,foe,compact}:{home:Team;foe:Team;compact?:boolean}){
  const [open,setOpen]=useState(false);
  const matchReports=useCareerStore(s=>s.matchReports);
  const playerHonors=useCareerStore(s=>s.playerHonors);
  const seasonYear=useCareerStore(s=>s.seasonYear);
  const row=useMemo(()=>matchReports&&rivalries({matchReports,playerHonors,seasonYear},home.id).find(r=>sameClub(r.id,foe.id)),
    [matchReports,playerHonors,seasonYear,home.id,foe.id]);
  const alumni=significantAlumni(foe.roster,home.id,seasonYear,playerHonors);
  if(compact&&!row&&!alumni.length)return null;
  return <div className="my-2 min-w-0 rounded-md border border-rule px-2 py-1 text-caption" data-testid="rivalry-brief">
    <button type="button" aria-expanded={open} className="circuit-link wrap-anywhere" onClick={()=>setOpen(!open)}>
      {row?`${row.title} · ${home.shortName} ${row.wins} 胜 ${row.losses} 负`:`${home.shortName} 对 ${foe.shortName} · 暂无有据交锋`}{alumni.length?' · 功勋旧将重逢':''}
    </button>
    {open&&<ViewBoundary exit={()=>setOpen(false)}><Brief home={home} foe={foe} compact={compact}/></ViewBoundary>}
  </div>;
}
