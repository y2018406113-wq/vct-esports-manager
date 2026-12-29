import type { ActiveMapId, MapId,Team } from '../types'
import type { MatchRules } from '../engine/SimulationLoop'
import type { Cup,Tour } from './cup'
import { darkMatter, edition, pinnacle, prismatic } from './development'
import { clubMapMastery } from './mapMastery'

const plans:Record<Tour,{execution:number,mastery:number,focus:MapId[],signature:string}>={
  cn:{execution:74,mastery:70,focus:['haven','bind'],signature:'战术基础 · 熟练度有限'},
  tokyo:{execution:84,mastery:79,focus:['lotus','haven'],signature:'双冠银河战舰 · 道具协同'},
  la:{execution:91,mastery:84,focus:['bind','corrode'],signature:'洛杉矶恶魔 · 首杀前强攻压枪'},
  seoul:{execution:96,mastery:90,focus:['sunset','abyss'],signature:'首尔之巅 · 双黑卡残局与赛点爆发'},
  world:{execution:99,mastery:93,focus:['summit','lotus'],signature:'五暗物质完全体 · 极速暂停与终局高压'},
}
export function prepareTeam(home:Team,away:Team,tour:Tour,round:number,homeMastery?:Partial<Record<ActiveMapId,number>>){
  const plan=plans[tour]
  const maps:ActiveMapId[]=['abyss','bind','corrode','haven','lotus','summit','sunset']
  const mastery=clubMapMastery({mapMastery:homeMastery})
  const offset=round===2?0:round+1
  for(const [i,id] of maps.entries()){
    const focus=plan.focus.indexOf(maps[(i+offset)%maps.length]!)
    away.mapMastery[id]=((tour==='world' && round===2)?90:plan.mastery)+(focus===0?5:focus===1?3:0)
    home.mapMastery[id]=mastery[id]
  }
  for(const p of away.roster){
    p.iglCalling=Math.max(p.iglCalling??0,plan.execution)
    p.iglReading=Math.max(p.iglReading??0,plan.execution)
    if(tour==='world')p.gameSense=Math.min(p.utPrismatic&&p.rating>=100?102:99,p.gameSense+2)
  }
}

// 只记录自己主动选过的地图，排除对手选图与剩余图。
export function scouting(tour:Tour,history:MapId[]=[]){
  if(tour==='cn')return
  const count=(id:MapId)=>history.filter(m=>m===id).length
  const maps=[...new Set(history)].filter(id=>count(id)>=2).sort((a,b)=>count(b)-count(a))
  if(maps.length)return {victim:'A' as const,maps,weight:20}
}

export function agentFitBonusForCard(cardId:string):number{
  if(prismatic(cardId))return .08
  if(darkMatter(cardId)||pinnacle(cardId))return .05
  return edition(cardId)?.grade==='S'?.02:0
}

export function tactics(tour:Tour,round:number,announce?:(text:string)=>void,match?:Cup['match'],campaign=false):MatchRules{
  // 单人杯赛/战役的本职适配只在当前帧叠加。三级分档：S +2% / 巅峰与暗物质 +5%（AI 同步享对称 +5%） / 幻彩永恒 +8%。
  const fitA=match?.teamA.roster
    .map(p=>({id:p.id,agents:p.agentPool,bonus:agentFitBonusForCard(match.versions[p.id]!)}))
    .filter(p=>p.bonus>0)
  const fitB=match?.teamB.roster
        .map(p=>({id:p.id,agents:p.agentPool,bonus:agentFitBonusForCard(match.versions[p.id]!)}))
        .filter(p=>p.bonus>0)
  const fit=[...(fitA??[]),...(fitB??[])]
  const hasPrismA=Boolean(match?.teamA.roster.some(p=>prismatic(match.versions[p.id]!)))
  const hasPrismB=Boolean(match?.teamB.roster.some(p=>prismatic(match.versions[p.id]!)))
  const boss=round===2
  const stop=tour==='la'?4:tour==='seoul'?3:tour==='world'?(boss?2:3):0
  return {
    onBuy(sim,history,attack){
      if(!stop || history.length<stop || history[history.length-stop-1]?.winnerSide==='A')return
      for(let i=1;i<=stop;i++)if(history[history.length-i]?.winnerSide!=='A')return
      if(sim.requestTacticalTimeout('B')){
        const buff=tour==='world'&&boss
          ? (attack==='B'?'UTILITY_SYNC':'CLUTCH_COMPOSURE')
          : (attack==='B'?'UTILITY_SYNC':'PISTOL_EXECUTE_BOOST')
        sim.applyTimeoutBuff('B',buff,true)
        const desc=tour==='world'&&boss
          ? (attack==='B'?'高压爆弹协同':'终局稳态纪律')
          : (attack==='B'?'提速爆弹':'协同回防')
        announce?.('对手连丢 '+stop+' 分叫停 · '+desc+' 3 回合')
      }
    },
    contact(frame,series){
      if(boss && (tour==='seoul' || tour==='world'))frame.isHighStakesMatch=true
      if(fit.length){
        const adjusted={...frame.playerAgentFitBonus}
        for(const p of fit){
          const player=frame.players.find(row=>row.playerId===p.id)
          if(player&&p.agents?.includes(player.agentId))adjusted[p.id]=(adjusted[p.id]??0)+p.bonus
        }
        frame.playerAgentFitBonus=adjusted
      }
      const a=frame.teamAScore!,b=frame.teamBScore!
      const clutchB=frame.clutchPlayerId && frame.players.some(p=>p.teamSide==='B'&&p.playerId===frame.clutchPlayerId)
      const clutchA=frame.clutchPlayerId && frame.players.some(p=>p.teamSide==='A'&&p.playerId===frame.clutchPlayerId)
      const deciderIdx=(series.bestOf??3)-1
      const keyStage=series.currentMapIndex===deciderIdx||Math.max(a,b)>=11
      if(hasPrismA && (keyStage||clutchA)){
        frame.teamAStyleRating=Math.min(114,frame.teamAStyleRating!+4)
      }
      const prismAuraB=hasPrismB && (keyStage||clutchB)?4:0
      const special=boss && tour==='la' && !frame.firstBloodTaken?8:
        boss && tour==='seoul' && (clutchB||series.currentMapIndex===deciderIdx||(a!==b && Math.max(a,b)>=12))?7:
        boss && tour==='world'?(campaign?6:2):0
      const resilience=frame.timeoutBuffTeamB?4:0
      frame.teamBStyleRating=Math.min(114,frame.teamBStyleRating!+special+resilience+prismAuraB)
    },
  }
}
export {plans}
