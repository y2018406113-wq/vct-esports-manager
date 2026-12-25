import type { MatchPreparation, SerializedLiveMatchState, TeamSide } from '../types'
import type { SimulationSnapshot } from '../engine/SimulationLoop'
import { buildUltimateTeamMatchPayload, type Club } from './club'
import { buildSide } from './roster'

export const opponents=[
  {name:'新锐',ids:['whzy','Knight','heybay','yosemite','Biank']},
  {name:'先锋',ids:['Life','FengF','Lysoar','Biank','Knight']},
  {name:'星火',ids:['Life','FengF','Lysoar','24首尔S1Mon','24首尔CHICHOO']},
]
export function fixture(runId:string,round:number,lineup:string[]){
  const id=runId+'-cn-'+round
  const enemy=opponents[round]!
  const home=buildSide(id,'A',lineup,'梦之队')
  const away=buildSide(id,'B',enemy.ids,enemy.name)
  return {id,teamA:home.team,teamB:away.team,versions:{...home.versions,...away.versions},
    firstBan:(parseInt(runId.slice(-1),16)+round)%2?'B' as const:'A' as const}
}
export interface Cup {
  runId:string
  lineup:string[]
  status:'active'|'won'|'out'
  match:ReturnType<typeof fixture>
  preparation?:MatchPreparation
  live?:SerializedLiveMatchState
  results:{id:string,score:string,winner:TeamSide}[]
}
export function enter(c:Club, runId:string):Club{
  const payload=buildUltimateTeamMatchPayload(c)
  if(!payload || c.cup?.status==='active' || c.result)return c
  const lineup=payload.lineup.map(p=>p.id)
  return {...c,cup:{runId,lineup,status:'active',match:fixture(runId,0,lineup),results:[]}}
}

export function settle(c:Club,s:SimulationSnapshot):Club{
  const cup=c.cup
  if(!cup || cup.status!=='active' || cup.match.id!==s.matchId || s.phase!=='MATCH_END')return c
  const {teamA,teamB}=cup.match
  const map=s.mapScoreRecords[0]
  if(s.teamA.id!==teamA.id || s.teamB.id!==teamB.id || s.bo3.bestOf!==1 ||
    s.mapScoreRecords.length!==1 || !map || Math.max(map.teamAScore,map.teamBScore)<13 ||
    Math.abs(map.teamAScore-map.teamBScore)<2)throw Error('终场记录不完整')
  const winner=map.teamAScore>map.teamBScore?'A':'B'
  if(map.winnerId!==(winner==='A'?teamA:teamB).id)throw Error('胜方不一致')
  const results:Cup['results']=[...cup.results,{id:s.matchId,score:map.teamAScore+' : '+map.teamBScore,winner}]
  return {...c,cup:{...cup,results,status:winner==='A'?'won':'out',live:undefined,preparation:undefined}}
}
