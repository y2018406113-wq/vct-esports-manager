import type { MapId,Team } from '../types'
import type { MatchRules } from '../engine/SimulationLoop'
import type { Cup,Tour } from './cup'
import { edition, pinnacle } from './development'

const plans:Record<Tour,{execution:number,mastery:number,focus:MapId[],signature:string}>={
  cn:{execution:74,mastery:62,focus:['haven','bind'],signature:'战术基础 · 熟练度有限'},
  tokyo:{execution:81,mastery:81,focus:['lotus','haven'],signature:'双冠银河战舰 · 道具协同'},
  la:{execution:86,mastery:75,focus:['bind','corrode'],signature:'洛杉矶恶魔 · 首杀前强攻压枪'},
  seoul:{execution:91,mastery:73,focus:['sunset','abyss'],signature:'首尔之巅 · 残局、赛点与决胜图爆发'},
  world:{execution:97,mastery:80,focus:['summit','lotus'],signature:'全员精英决策 · 快速协防与反制'},
}
export function prepareTeam(home:Team,away:Team,tour:Tour,round:number){
  const plan=plans[tour]
  const maps:MapId[]=['abyss','bind','corrode','haven','lotus','summit','sunset']
  const offset=round===2?0:round+1
  for(const [i,id] of maps.entries()){
    const focus=plan.focus.indexOf(maps[(i+offset)%maps.length]!)
    away.mapMastery[id]=plan.mastery+(focus===0?7:focus===1?4:0)
    home.mapMastery[id]=80+[1,0,3,6,4,-1,0][i]!
  }
  for(const p of away.roster){
    p.iglCalling=plan.execution
    p.iglReading=plan.execution
    if(tour==='world')p.gameSense=Math.min(99,p.gameSense+2)
  }
}

// 只记录自己主动选过的地图，排除对手选图与剩余图。
export function scouting(tour:Tour,history:MapId[]=[]){
  if(tour==='cn')return
  const count=(id:MapId)=>history.filter(m=>m===id).length
  const maps=[...new Set(history)].filter(id=>count(id)>=2).sort((a,b)=>count(b)-count(a))
  if(maps.length)return {victim:'A' as const,maps,weight:20}
}

export function tactics(tour:Tour,round:number,announce?:(text:string)=>void,match?:Cup['match']):MatchRules{
  // 单人杯赛的本职适配只在当前帧叠加。引擎的原始适配表会跨帧复用并存入断点。
  const specialists=match?.teamA.roster.filter(p=>edition(match.versions[p.id]!)?.grade==='S')
  const fit=specialists?.map(p=>({id:p.id,agents:p.agentPool,bonus:pinnacle(match!.versions[p.id]!) ? .06 : .02}))
  const boss=round===2
  const stop=tour==='la'?4:tour==='seoul'||tour==='world'?3:0
  return {
    onBuy(sim,history,attack){
      if(!stop || history.length<stop || history[history.length-stop-1]?.winnerSide==='A')return
      for(let i=1;i<=stop;i++)if(history[history.length-i]?.winnerSide!=='A')return
      if(sim.requestTacticalTimeout('B')){
        sim.applyTimeoutBuff('B',attack==='B'?'UTILITY_SYNC':'PISTOL_EXECUTE_BOOST',true)
        announce?.('对手连丢 '+stop+' 分叫停 · '+(attack==='B'?'提速爆弹':'协同回防')+' 3 回合')
      }
    },
    contact(frame,series){
      if(fit?.length){
        const adjusted={...frame.playerAgentFitBonus}
        for(const p of fit){
          const player=frame.players.find(row=>row.playerId===p.id)
          if(player&&p.agents.includes(player.agentId))adjusted[p.id]=(adjusted[p.id]??0)+p.bonus
        }
        frame.playerAgentFitBonus=adjusted
      }
      const a=frame.teamAScore!,b=frame.teamBScore!
      const clutch=frame.clutchPlayerId && frame.players.some(p=>p.teamSide==='B'&&p.playerId===frame.clutchPlayerId)
      const special=boss && tour==='la' && !frame.firstBloodTaken?8:
        boss && tour==='seoul' && (clutch||series.currentMapIndex===2||(a!==b && Math.max(a,b)>=12))?7:0
      const resilience=frame.timeoutBuffTeamB?3:0
      frame.teamBStyleRating=Math.min(108,frame.teamBStyleRating!+special+resilience)
    },
  }
}
export {plans}
