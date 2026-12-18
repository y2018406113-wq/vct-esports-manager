import { allMatchReports, reportKey, seasonLeaderboard, type RankedPlayer } from './matchReports';
import type { ChallengersState } from '../types/challengers';

type Source = Parameters<typeof allMatchReports>[0] & {challengers?: ChallengersState};
export function seasonMatchArchive(state:Source) {
  const archive=allMatchReports(state);
  const tier=state.challengers;
  if(tier?.year===state.seasonYear) for(const region of Object.values(tier.regions)) {
    for(const report of Object.values(region.reports)) {
      const key=reportKey(report.year,report.id), prev=archive[key];
      if(!prev?.players.length) archive[key]=report;
    }
  }
  return Object.values(archive);
}

// One aggregate per immutable report snapshot, not one walk per player card.
let last: { inputs:readonly unknown[]; rows:Map<string,RankedPlayer> }|undefined;
export function currentPlayerSeasonStats(state:Source) {
  const inputs=[state.matchReports,state.challengers,state.seasonYear,state.phase,state.teams,state.userTeamId,
    state.kickoffBrackets,state.stage1Regular,state.stage1Playoffs,state.stage2Regular,state.stage2Playoffs,
    state.mastersLondon,state.mastersSantiago,state.championsShanghai,state.regularSchedule,state.playoffsBracket];
  if(last && inputs.every((value,i)=>value===last!.inputs[i]))return last.rows;
  const rows=new Map(seasonLeaderboard(seasonMatchArchive(state),state.seasonYear).map(row=>[row.id,row]));
  last={inputs,rows};
  return rows;
}

export function playerSeasonAcsText(row?:RankedPlayer) {
  return row?.acs!==undefined ? '本季 ACS '+row.acs.toFixed(1)
    : row?.matches ? '本季 ACS —（无统计）' : '本季 ACS —（未出场）';
}
