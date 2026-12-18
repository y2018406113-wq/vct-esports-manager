import type { MapId, Team, TeamSide } from '../types';
import type { BpScoutTarget } from '../engine/BPEngine';
import type { CareerState } from './useCareerStore';
import { clubKey } from './dynasty';
import { newestReport, sameTeamInReport } from './matchReports';

export function careerBpScouting(s:CareerState, user:Team, rival:Team, side:TeamSide, pool:readonly MapId[]):BpScoutTarget|undefined {
  const difficulty=s.careerDifficulty;
  if(difficulty!=='standard'&&difficulty!=='hardcore')return;
  if(!user.roster.length||!rival.roster.length||
    (rival.aiClub?.recap?.plan!=='challenge'&&rival.roster.reduce((n,p)=>n+p.rating,0)/rival.roster.length<84))return;
  const wonLastSeason=s.championshipHistory.some(row=>row.seasonYear===s.seasonYear-1&&
    clubKey(row.championTeamId)===clubKey(user.id));
  const recent=Object.values(s.matchReports).filter(r=>r.year===s.seasonYear&&sameTeamInReport(r,user.id))
    .sort(newestReport).slice(0,3);
  const streak=recent.length===3&&recent.every(r=>r.teamA.id===user.id?r.score[0]>r.score[1]:r.score[1]>r.score[0]);
  if(!wonLastSeason&&!streak)return;
  const maps=[...pool].sort((a,b)=>(user.mapMastery[b]??75)-(user.mapMastery[a]??75)).slice(0,2);
  if(!maps.length)return;
  return {victim:side,maps,weight:difficulty==='hardcore'?30:15};
}
