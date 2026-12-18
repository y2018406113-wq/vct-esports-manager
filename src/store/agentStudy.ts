import { canonicalAgentId, canonicalAgentPool } from '../data/agentCatalog';
import type { MapScoreRecord, Player, ScheduleMatch } from '../types';
import { playerKey } from './playerRegions';
import { editedSkillLocks, rememberEditedGrowth } from './playerEditor';
import type { CareerState } from './useCareerStore';

export const AGENT_POOL_CAP = 6;
const TRAINING_XP = 34;
const OFFICIAL_MAP_XP = 20;

export function agentStudyValue(player:Player,agent:string) {
  const raw=player.agentStudy?.[agent];
  return Number.isInteger(raw) && raw!>=0 && raw!<=100 ? raw! : 0;
}

/** Keep old pools intact. Full pools can bank a mastery until the manager chooses a replacement. */
export function creditAgentStudy(player:Player,raw:string,amount:number,replacement?:string):Player {
  const agent=canonicalAgentId(raw),pool=canonicalAgentPool(player.agentPool);
  if(!agent||!pool||pool.includes(agent))return player;
  const points=Math.min(100,agentStudyValue(player,agent)+amount);
  const swap=canonicalAgentId(replacement);
  if(points===100&&(pool.length<AGENT_POOL_CAP||pool.length===AGENT_POOL_CAP&&swap&&pool.includes(swap))){
    const agentStudy={...player.agentStudy};delete agentStudy[agent];
    return {...player,agentPool:[...pool.filter(id=>id!==swap),agent],agentStudy};
  }
  return points===agentStudyValue(player,agent)?player:{...player,agentStudy:{...player.agentStudy,[agent]:points}};
}

export function playedAgentEvidence(map:MapScoreRecord):Record<string,string>|undefined{
  if(map.playerTotals?.length) return Object.fromEntries(map.playerTotals.filter(row=>row.roundsPlayed>0)
    .flatMap(row=>{const id=canonicalAgentId(row.agentId);return id?[[row.playerId,id]]:[]}));
  return map.trainingAgents;
}

export function mapAgentExperience(maps:readonly MapScoreRecord[]) {
  const work=new Map<string,string[]>();
  const seen=new Set<string>();
  for(const map of maps){
    if(seen.has(map.mapId))continue;seen.add(map.mapId);
    for(const [id,agent] of Object.entries(playedAgentEvidence(map)??{})){
      const key=id.split(':p:').at(-1)!;
      const batch=work.get(key)??[];
      batch.push(agent);work.set(key,batch);
    }
  }
  return (p:Player)=> (work.get(playerKey(p))??[]).reduce((q,id)=>creditAgentStudy(q,id,OFFICIAL_MAP_XP),p);
}

export function syncAgentStudyEdit(s:CareerState,previous:Player,next:Player,patches=s.playerPatches){
  const original=patches[previous.id];
  if(!original||previous.agentPool===next.agentPool)return {player:next,patches};
  const edit={...original,agentPool:[...next.agentPool]};
  return {player:rememberEditedGrowth(next,edit,editedSkillLocks(previous,original)),
    patches:{...patches,[previous.id]:edit}};
}

export function studyAfterOfficialSeries(s:CareerState,match:ScheduleMatch):Partial<CareerState>{
  const id=s.userTeamId;
  if(!id||match.status!=='COMPLETED'||match.historicalMapPoolId===null||![match.teamAId,match.teamBId].includes(id))return {};
  const home=s.teams[id];if(!home)return {};
  const award=mapAgentExperience(match.mapResults);
  let patches=s.playerPatches;
  const update=(p:Player)=>{
    const result=syncAgentStudyEdit(s,p,award(p),patches);patches=result.patches;return result.player;
  };
  const roster=home.roster.map(update),reserves=home.reserves?.map(update);
  const old=s.youthAcademy.reserves;
  const bench=old.map(row=>{const p=row.player.teamId===id?update(row.player):row.player;return p===row.player?row:{...row,player:p};});
  return {
    ...(roster.some((p,i)=>p!==home.roster[i])||reserves?.some((p,i)=>p!==home.reserves?.[i])
      ?{teams:{...s.teams,[id]:{...home,roster,reserves}}}:{}),
    ...(bench.some((p,i)=>p!==old[i])?{youthAcademy:{...s.youthAcademy,reserves:bench}}:{}),
    ...(patches!==s.playerPatches?{playerPatches:patches}:{}),
  };
}

export function agentStudyRoster(state:CareerState){
  const home=state.userTeamId?state.teams[state.userTeamId]:undefined;
  if(!home)return [];
  return [...new Map([...home.roster,...home.reserves??[],...state.youthAcademy.reserves.map(r=>r.player),
    ...state.youthAcademy.players.filter(p=>p.teamId===home.id)]
    .filter(p=>p.teamId===home.id&&!p.emergencyCallUp).map(p=>[playerKey(p),p])).values()];
}

export function planAgentStudy(s:CareerState,playerId:string,raw:string,replacement?:string){
  const fail=(message:string)=>({ok:false as const,message});
  if(!s.activeSlotId||!s.userTeamId||s.phase==='LOBBY'||s.phase==='COMPLETED'||s.activeLiveMatch||s.activeChallengersMatch||s.preparation)
    return fail('当前不能特训，请在比赛结束且名单开放时操作。');
  const target=agentStudyRoster(s).find(p=>p.id===playerId),agent=canonicalAgentId(raw);
  if(!target||!agent||target.agentPool.includes(agent))return fail('请选择本队尚未掌握该特工的选手。');
  const known=canonicalAgentPool(target.agentPool);
  if(!known)return fail('该选手特工池资料不完整。');
  const points=agentStudyValue(target,agent),price=points===100?0:1;
  if(price&&s.scrimQuota.remainingThisWeek<price)return fail('训练点不足。');
  if(replacement&&(!known.includes(replacement)||known.length!==AGENT_POOL_CAP))return fail('替换对象已变化，请重新选择。');
  if(!price&&!replacement&&known.length>=AGENT_POOL_CAP)return fail('绝活已满 6 名，请先选一名要替换的特工。');
  if(replacement&&points+TRAINING_XP<100)return fail('熟练度达到 100% 才能替换。');
  const next=creditAgentStudy(target,agent,price?TRAINING_XP:0,replacement);
  if(next===target)return fail('未产生变化，未扣训练点。');
  const home=s.teams[s.userTeamId]!;
  const synced=syncAgentStudyEdit(s,target,next);
  const replace=<T extends Player>(p:T):T=>p===target?synced.player as T:p;
  const academy=s.youthAcademy;
  const patch:Partial<CareerState>={
    ...(synced.patches!==s.playerPatches?{playerPatches:synced.patches}:{}),
    teams:{...s.teams,[home.id]:{...home,roster:home.roster.map(replace),reserves:home.reserves?.map(replace)}},
    youthAcademy:{...academy,players:academy.players.map(replace),reserves:academy.reserves.map(row=>({...row,player:replace(row.player)}))},
    scrimQuota:{...s.scrimQuota,remainingThisWeek:s.scrimQuota.remainingThisWeek-price},
  };
  const learned=next.agentPool.includes(agent);
  return {ok:true as const,patch,message:learned?'已掌握新特工，赛前不再受陌生惩罚。':
    '训练进度 '+agentStudyValue(next,agent)+'%'+(agentStudyValue(next,agent)===100?'，绝活已满，请选择替换。':'。')};
}
