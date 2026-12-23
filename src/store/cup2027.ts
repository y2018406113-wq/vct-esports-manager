import { REGION_IDS } from '../data/regions';
import type { RegionId, ScheduleMatch } from '../types';
import type { CareerState } from './useCareerStore';
import { extractBracketTopPlacements, generateKickoffRegionBracket, computeChampionshipPointsBoard } from './tournamentEngine';

/** The two 12-team cups use a double-elimination bracket; top four seeds get byes.
 * Cup 1 seeds follow Kickoff placements (remaining tied clubs ranked by simulated points).
 * Cup 2 seeds follow the current year points. Seed scoring is a game projection. */
export function cup2027(state: Pick<CareerState,'teams'|'seasonYear'|'historical'|'kickoffBrackets'|'mastersSantiago'|'stage1Playoffs'|'mastersLondon'>, cup:1|2) {
  const tournamentId=cup===1?'STAGE_1_PLAYOFFS':'STAGE_2_PLAYOFFS';
  const points=computeChampionshipPointsBoard({teams:state.teams,historicalYear:state.seasonYear,format2027:true,
    kickoffBrackets:state.kickoffBrackets??undefined, mastersSantiago:state.mastersSantiago,
    stage1Playoffs:state.stage1Playoffs??undefined, mastersLondon:state.mastersLondon});
  return Object.fromEntries(REGION_IDS.map(region=>{
    const teams=Object.values(state.teams).filter(t=>t.region===region);
    const ranked=points.filter(r=>r.region===region).sort((a,b)=>a.rank-b.rank).map(r=>r.teamId);
    const ko=extractBracketTopPlacements(state.kickoffBrackets?.[region]??[]);
    const podium=cup===1?[ko.first,ko.second,ko.third,ko.fourth].filter((x):x is string=>!!x):[];
    const seeds=[...new Set([...podium,...ranked,...teams.map(t=>t.id).sort()])];
    if(seeds.length!==12)throw new Error('Cup '+cup+' roster must contain all 12 clubs');
    const bracket=generateKickoffRegionBracket(region,state.teams,seeds).map((m):ScheduleMatch=>({
      ...m,id:'hist-'+state.seasonYear+':cup'+cup+':'+m.id,stage:'STAGE_PLAYOFFS',tournamentId,
    }));
    return [region,bracket];
  })) as Record<RegionId,ScheduleMatch[]>;
}
