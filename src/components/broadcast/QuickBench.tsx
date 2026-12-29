import { useState } from 'react';
import type { LivePlayerState, MicroCommandType } from '../../types';
import type { SimulationSnapshot } from '../../engine/SimulationLoop';
import { formatClock } from './BroadcastHeader';

export function resolveQuickChoice(sim:{setPaused:(paused:boolean)=>void;quickSettleMap:(index:number)=>boolean},
  choice:{paused:boolean;index:number}, confirm:boolean) {
  sim.setPaused(choice.paused);
  return confirm && sim.quickSettleMap(choice.index);
}

export function MatchStrip({snapshot:s}:{snapshot:SimulationSnapshot}) {
  const r=s.round;
  const alive=(side:'A'|'B')=>s.players.filter(p=>p.teamSide===side&&p.alive).length;
  const clock=r.spikePlanted ? (r.spikeSite??'')+' 包 '+r.spikeTimerSec.toFixed(1)+'s'
    : s.phase==='BUY_PHASE' ? '购买 '+(r.buyPhaseRemainingSec??0).toFixed(1)+'s' : formatClock(r.phaseTimeRemainingSec);
  const event=r.isFakeDefuse?'假拆':r.defuseProgress?'拆除 '+Math.floor(r.defuseProgress*100)+'%'
    :r.plantingProgress?'安装 '+Math.floor(r.plantingProgress*100)+'%':(s.phase==='LIVE_ROUND'||s.phase==='POST_PLANT')&&r.clutchState?.active?'残局 '+r.clutchState.vsLabel:s.map.nameZh;
  return <header className="arena-strip">
    <div>{s.teamA.shortName}<small>{r.attackingSide==='A'?'攻':'守'} · 存活 {alive('A')}</small></div>
    <b>{s.teamARounds}</b>
    <div>{clock}<small>图 {s.bo3.currentMapIndex+1} · R{r.roundNumber} · {event}</small></div>
    <b>{s.teamBRounds}</b>
    <div>{s.teamB.shortName}<small>{r.attackingSide==='B'?'攻':'守'} · 存活 {alive('B')}</small></div>
  </header>;
}

type Order = {id:string; label:string; command:MicroCommandType; round:number; map:number};
export function QuickBench({snapshot:s,players,selected,select,issue,open,paused}:{
  snapshot:SimulationSnapshot; players:LivePlayerState[]; selected?:string; select:(id:string)=>void;
  issue:(id:string,command:MicroCommandType)=>void; open:()=>void; paused:boolean;
}) {
  const [order,setOrder]=useState<Order>();
  const target=players.find(p=>p.playerId===selected&&p.alive);
  const actor=players.find(p=>p.playerId===order?.id);
  const attack=s.round.attackingSide===s.controlledSide;
  const available=s.phase==='BUY_PHASE'||s.phase==='LIVE_ROUND'||s.phase==='POST_PLANT';
  const status=!order||!actor?'':order.round!==s.round.roundNumber||order.map!==s.bo3.currentMapIndex||!available?'已到期'
    :!actor.alive?'交火中断 · 已阵亡':actor.microCommand!==order.command?'已被替换'
    :actor.duelAgainst?'交火中断':paused||s.phase==='BUY_PHASE'?'已下达':'执行中';
  const commands:[MicroCommandType,string][]=[
    attack?['AGGRESSIVE_PEEK','前压']:['HOLD_ANGLE','架枪'],['REFRAG','补枪'],attack?['LURK','断后']:['AGGRESSIVE_PEEK','反清']
  ];
  return <section className="quick-bench" aria-label="快捷执教">
    <div>{players.map(p=><button key={p.playerId} type="button" disabled={!p.alive}
      aria-pressed={selected===p.playerId} onClick={()=>select(p.playerId)}>{p.handle}</button>)}</div>
    <div>{commands.map(([command,label])=><button type="button" key={command} disabled={!target||!available}
      onClick={()=>{
        if(!target)return;
        issue(target.playerId,command);
        setOrder({id:target.playerId,command,label,round:s.round.roundNumber,map:s.bo3.currentMapIndex});
      }}>{label}</button>)}
      <button type="button" onClick={open}>高级执教</button></div>
    <output>{actor&&order?actor.handle+' · '+order.label+' · R'+order.round+' · '+status:target?target.handle+' · 选择本回合指令':'选择队员 · 本回合生效'}</output>
  </section>;
}
