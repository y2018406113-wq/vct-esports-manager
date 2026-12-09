import { useLayoutEffect, useRef, useState } from 'react';
import type { ScheduleMatch, Team } from '../../types';
import { BracketMatchCard } from './BracketMatchCard';

type Node = { match: ScheduleMatch; column: number; row: number; title: string; winner?: string; loser?: string };
type Edge = { from: string; to: string; loser?: boolean };
type Layout = { columns: string[]; nodes: Node[]; edges: Edge[] };

export function circuitPlayoffLayout(matches: ScheduleMatch[], regional: boolean): Layout {
  const find = (slot: ScheduleMatch['bracketSlot']) => matches.find(m => m.bracketSlot === slot);
  const shift = regional ? 1 : 0;
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  function add(slot: ScheduleMatch['bracketSlot'], column: number, row: number,
      title: string, winner?: string, loser?: string) {
    const match = find(slot);
    if (match) nodes.push({match, column, row, title, winner, loser});
  }
  function link(from: ScheduleMatch['bracketSlot'], to: ScheduleMatch['bracketSlot'], loser = false) {
    const a=find(from), b=find(to);
    if (a && b) edges.push({from:a.id,to:b.id,loser});
  }
  if (regional) {
    add('UB_QF1',0,0,'首轮 1','晋级胜者组半决赛 1','淘汰');
    add('UB_QF2',0,1,'首轮 2','晋级胜者组半决赛 2','淘汰');
    link('UB_QF1','UB_SF1');
    link('UB_QF2','UB_SF2');
  }
  add('UB_SF1',shift,0,'胜者组半决赛 1','进入胜者组决赛','进入败者组半决赛');
  add('UB_SF2',shift,1,'胜者组半决赛 2','进入胜者组决赛','进入败者组半决赛');
  add('UB_F',1+shift,0,'胜者组决赛','直通总决赛','进入败者组决赛');
  add('LB_SF',1+shift,1,'败者组半决赛','进入败者组决赛','淘汰（第 4 名）');
  add('LB_F',2+shift,1,'败者组决赛','进入总决赛','季军');
  add('GF',3+shift,0,'总决赛','冠军','亚军');
  link('UB_SF1','UB_F'); link('UB_SF2','UB_F');
  link('UB_SF1','LB_SF',true); link('UB_SF2','LB_SF',true);
  link('UB_F','LB_F',true); link('LB_SF','LB_F');
  link('UB_F','GF'); link('LB_F','GF');
  return { columns:[...(regional?['首轮单败']:[]),'胜者组半决赛','胜者组决赛 / 败者组半决赛','败者组决赛','总决赛'],nodes,edges };
}

export function kickoffGroupLayout(matches: ScheduleMatch[], group: number): Layout {
  const find = (suffix:string)=>matches.find(m=>m.id.endsWith(`-${group}-${suffix}`));
  const nodes: Node[]=[];
  const edges: Edge[]=[];
  function add(key:string,column:number,row:number,title:string,winner:string,loser:string) {
    const match=find(key);
    if(match) nodes.push({match,column,row,title,winner,loser});
  }
  function link(from:string,to:string,loser=false) {
    const a=find(from), b=find(to);
    if(a&&b) edges.push({from:a.id,to:b.id,loser});
  }
  const four=Boolean(find('open2'));
  add('open1',0,0,'首战 1','进入胜者战',four?'进入淘汰战':'进入决胜战');
  add('open2',0,1,'首战 2','进入胜者战','进入淘汰战');
  add('winner',1,0,'胜者战','小组第一，晋级半决赛','进入决胜战');
  add('elim',1,1,'淘汰战','进入决胜战','淘汰');
  add('decider',2,1,'决胜战','小组第二，进入附加赛','淘汰');
  link('open1','winner'); link('open2','winner');
  if(four){link('open1','elim',true);link('open2','elim',true);}
  else link('open1','decider',true);
  link('winner','decider',true); link('elim','decider');
  return {columns:['小组首战','胜者战 / 淘汰战','决胜战'],nodes,edges};
}

export function kickoffFinalLayout(matches: ScheduleMatch[]): Layout {
  const nodes:Node[]=matches.flatMap(m=>{
    if(m.id.endsWith('-semi0') || m.id.endsWith('-semi1')) return [{match:m,column:0,row:m.id.endsWith('-semi0')?0:1,title:m.id.endsWith('-semi0')?'半决赛 1':'半决赛 2',winner:'晋级马德里并进入总决赛',loser:'淘汰'}];
    return m.bracketSlot==='GF'?[{match:m,column:1,row:0,title:'启点赛总决赛',winner:'启点赛冠军',loser:'启点赛亚军'}]:[];
  });
  const final=nodes.find(n=>n.column===1);
  return {nodes,columns:['单败半决赛','总决赛'],edges:final?nodes.filter(n=>n.column===0).map(n=>({from:n.match.id,to:final.match.id})):[]};
}

export function CircuitBracketTree({ layout, title, teams, userTeamId, activeMatchId, readOnly, onInspectTeam, onWatchMatch, onSimulate }: {
  layout: Layout; title: string; teams: Record<string, Team>; userTeamId: string | null; activeMatchId?: string | null;
  readOnly?: boolean; onInspectTeam: (team: Team) => void; onWatchMatch?: (match: ScheduleMatch)=>void; onSimulate: (id: string)=>void;
}) {
  const grid=useRef<HTMLDivElement>(null);
  const [lines,setLines]=useState<{d:string; loser?:boolean}[]>([]);
  useLayoutEffect(()=>{
    const el=grid.current;
    if(!el)return;
    const nodes=[...el.querySelectorAll<HTMLElement>('[data-tree-match]')];
    const draw=()=>{
      const origin=el.getBoundingClientRect();
      const byId=new Map(nodes.map(n=>[n.dataset.treeMatch,n.getBoundingClientRect()]));
      const next=layout.edges.flatMap(edge=>{
        const a=byId.get(edge.from),b=byId.get(edge.to);
        if(!a||!b)return [];
        const x=a.right-origin.left,y=(a.top+a.bottom)/2-origin.top;
        const tx=b.left-origin.left,ty=(b.top+b.bottom)/2-origin.top;
        const mx=tx-x>a.width?x+14:tx-14;
        return [{loser:edge.loser,d:`M ${x} ${y} H ${mx} V ${ty} H ${tx} m -5 -4 l 5 4 -5 4`}];
      });
      setLines(prev=>JSON.stringify(prev)===JSON.stringify(next)?prev:next);
    };
    const observer=new ResizeObserver(draw);
    observer.observe(el);
    nodes.forEach(n=>observer.observe(n));
    draw();
    return ()=>observer.disconnect();
  },[layout]);
  return <section className="min-w-0 space-y-2" aria-label={title}>
    <h3 className="text-sm font-black text-white">{title}</h3>
    <p className="text-xs text-slate-300">实线是胜者路线，虚线是败者路线。<span className="lg:hidden"> 向左右滑查看完整对阵。</span></p>
    <div role="region" tabIndex={0} aria-label={title+'对阵树'} className="max-w-full overflow-x-auto rounded-2xl border border-[#00E5CC]/20 bg-[#0D141D] p-3 sm:p-4">
      <div ref={grid} data-testid="circuit-bracket-tree" className="relative grid items-center gap-x-7 gap-y-4"
        style={{gridTemplateColumns:`repeat(${layout.columns.length},minmax(200px,1fr))`,minWidth:layout.columns.length*200+(layout.columns.length-1)*28}}>
        <svg className="pointer-events-none absolute inset-0 z-0 h-full w-full overflow-visible" aria-hidden="true">
          {lines.map((l,i)=><path key={i} d={l.d} fill="none" stroke={l.loser?'#e98b96':'#60d2bc'} strokeWidth="1.5" opacity=".82" strokeDasharray={l.loser?'4 4':undefined}/>)}
        </svg>
        {layout.columns.map((h,i)=><div key={h} style={{gridColumn:i+1,gridRow:1}} className="text-xs font-black text-[#91e5d5]">{h}</div>)}
        {layout.nodes.map(n=><div key={n.match.id} data-tree-match={n.match.id} style={{gridColumn:n.column+1,gridRow:n.row+2}} className="z-10 min-w-0 rounded-xl bg-[#0D141D]">
          <BracketMatchCard match={n.match} teams={teams} userTeamId={userTeamId} activeMatchId={activeMatchId}
            onSimulate={onSimulate} onInspectTeam={onInspectTeam} onWatchMatch={readOnly?undefined:onWatchMatch}
            labelOverride={n.title} locked={readOnly} watchLabel={userTeamId&&(n.match.teamAId===userTeamId||n.match.teamBId===userTeamId)?'执教':undefined}/>
          <p className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 px-1 pb-1 text-[11px] text-slate-300">
            {n.winner&&<span className="text-[#91e5d5]">胜：{n.winner}</span>}
            {n.loser&&<span className="text-[#ffacb5]">负：{n.loser}</span>}
          </p>
        </div>)}
      </div>
    </div>
  </section>;
}
