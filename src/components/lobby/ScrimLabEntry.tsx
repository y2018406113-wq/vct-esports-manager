import type { ReviewScrim } from '../reports/MatchReportDialog';
import { useState } from 'react';
import { loadPanel, ViewBoundary } from '../loadPanel';

const Lab=loadPanel<{reviewScrim?:ReviewScrim}>(()=>import('./ScrimLab').then(m=>m.ScrimLab));
export function ScrimLabEntry({reviewScrim}:{reviewScrim?:ReviewScrim}={}){
  const [open,setOpen]=useState(!!reviewScrim);
  return <div className="my-2 min-w-0">
    <button type="button" className="circuit-link min-h-11" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?'收起训练赛实验中心':'职业训练赛与战术实验中心'}
    </button>
    {open&&<ViewBoundary exit={()=>setOpen(false)}><Lab reviewScrim={reviewScrim}/></ViewBoundary>}
  </div>;
}
