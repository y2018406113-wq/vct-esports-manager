import type { MatchPreparation, SerializedLiveMatchState, TeamSide } from '../types'
import type { SimulationSnapshot } from '../engine/SimulationLoop'
import { buildUltimateTeamMatchPayload, type Club } from './club'
import type { Pack } from './pool'
import { buildSide } from './roster'

export const opponents=[
  {name:'新锐',ids:['whzy','Knight','heybay','yosemite','Biank']},
  {name:'先锋',ids:['Life','FengF','Lysoar','Biank','Knight']},
  {name:'星火',ids:['Life','FengF','Lysoar','Biank','24首尔CHICHOO']},
]
export function fixture(runId:string,round:number,lineup:string[]){
  const id=runId+'-cn-'+round
  const enemy=opponents[round]!
  const home=buildSide(id,'A',lineup,'梦之队')
  const away=buildSide(id,'B',enemy.ids,enemy.name)
  return {id,teamA:home.team,teamB:away.team,versions:{...home.versions,...away.versions},
    firstBan:(parseInt(runId.slice(-1),16)+round)%2?'B' as const:'A' as const}
}
export interface Receipt {
  key:string
  packs:Pack[]
}
export interface Cup {
  runId:string
  lineup:string[]
  status:'active'|'won'|'out'
  match:ReturnType<typeof fixture>
  preparation?:MatchPreparation
  live?:SerializedLiveMatchState
  winPacks:Pack[]
  results:{id:string,score:string,winner:TeamSide,receipts:Receipt[]}[]
}
export function enter(c:Club, runId:string,random=Math.random):Club{
  const payload=buildUltimateTeamMatchPayload(c)
  if(!payload || c.cup?.status==='active' || c.result)return c
  const lineup=payload.lineup.map(p=>p.id)
  // 开赛就固定单胜掉率，断点重播和写入重试不重新抽奖。
  const winPacks=opponents.map(():Pack=>random()<.7?'basic':'league')
  return {...c,cup:{runId,lineup,winPacks,status:'active',match:fixture(runId,0,lineup),results:[]}}
}

type Final=Pick<SimulationSnapshot,'matchId'|'phase'|'teamA'|'teamB'|'bo3'|'mapScoreRecords'>
export function settle(c:Club,s:Final):Club{
  const cup=c.cup
  if(!cup || cup.status!=='active' || cup.match.id!==s.matchId || s.phase!=='MATCH_END')return c
  const {teamA,teamB}=cup.match
  const round=cup.results.length
  if(cup.results.some(row=>row.id===s.matchId))return c
  const map=s.mapScoreRecords[0]
  if(s.teamA.id!==teamA.id || s.teamB.id!==teamB.id || s.bo3.bestOf!==1 ||
    s.bo3.seriesId!==s.matchId || s.bo3.mapOrder.length!==1 ||
    s.mapScoreRecords.length!==1 || !map || map.mapId!==s.bo3.mapOrder[0] ||
    ![map.teamAScore,map.teamBScore].every(n=>Number.isInteger(n)&&n>=0) || Math.max(map.teamAScore,map.teamBScore)<13 ||
    Math.abs(map.teamAScore-map.teamBScore)<2)throw Error('终场记录不完整')
  const winner=map.teamAScore>map.teamBScore?'A':'B'
  const won=winner==='A'
  if(map.winnerId!==(won?teamA:teamB).id || s.bo3.teamAMapsWon!==Number(won) ||
    s.bo3.teamBMapsWon!==Number(!won))throw Error('胜方不一致')
  const champion=won && round===opponents.length-1
  const receipts:Receipt[]=[]
  const stock={...c.stock}
  function grant(type:'win'|'title',packs:Pack[]){
    const key=[cup!.runId,s.matchId,type].join('/')
    if(cup!.results.some(row=>row.receipts.some(r=>r.key===key)))throw Error('奖励记录冲突')
    receipts.push({key,packs})
    for(const pack of packs)stock[pack]=(stock[pack]||0)+1
  }
  if(won)grant('win',[cup.winPacks[round]!])
  if(champion)grant('title',['league','league','gold'])
  const results:Cup['results']=[...cup.results,{id:s.matchId,score:map.teamAScore+' : '+map.teamBScore,winner,receipts}]
  const next=won && !champion ? fixture(cup.runId,round+1,cup.lineup) : cup.match
  return {...c,stock,titles:(c.titles||0)+Number(champion),cup:{
    ...cup,results,match:next,status:champion?'won':won?'active':'out',live:undefined,preparation:undefined,
  }}
}
