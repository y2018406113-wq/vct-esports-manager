import { afterEach, describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { createSeededRng } from '../engine/SeededRng';
import { MatchSimulator } from '../engine/SimulationLoop';
import type { MatchReport, ScheduleMatch, Team } from '../types';
import { careerInternationalExperience } from './internationalExperience';
import { reportKey } from './matchReports';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';
import { createInitialState, createSnapshotFromState, getActiveStageMatches, liveMatchScope, useCareerStore } from './useCareerStore';

const career = useCareerStore.getState;
afterEach(()=>career().resetStore());
const first = TEAMS_BY_ID.xlg!, second = TEAMS_BY_ID.edg!;
function pending(a:Team = first,b:Team = second):ScheduleMatch {
  return {id:'current-intl',status:'PENDING',stage:'CHAMPIONS_GSL',tournamentId:'CHAMPIONS_SHANGHAI',
    teamAId:a.id,teamBId:b.id,round:1,bestOf:3,winnerId:null,teamAMapsWon:0,teamBMapsWon:0,mapResults:[]};
}

describe('official international appearances',()=>{
  it('counts only confirmed international player rounds, one per series, and uses persistent identity after a transfer',()=>{
    const stable=first.roster[0]!.id, moved={...first.roster[0]!,teamId:second.id,id:second.id+':p:'+stable};
    const now={...second,roster:[moved,...second.roster.slice(1)]};
    const oldId='hist-2024:former:p:'+stable;
    const report:MatchReport={id:'measured-2025',year:2025,competition:'masters',teamA:first,teamB:second,
      score:[2,0],maps:[['bind',13,9,'quick'],['ascent',13,7,'quick']],
      players:[[oldId,moved.handle,'A',42],[stable,moved.handle,'A',21]]};
    const state={...createInitialState(),activeSlotId:'exp-history',seasonYear:2026,matchReports:{
      report,duplicate:{...report}, future:{...report,id:'future',year:2028}, manual:{...report,id:'manual',scoreOnly:'manual' as const},
      domestic:{...report,id:'domestic',competition:'league' as const},
      noStats:{...report,id:'score-only',maps:[['bind',13,9],['ascent',13,7]] as MatchReport['maps']},
      beforeStart:{...report,id:'current-intl',year:2026}, benched:{...report,id:'bench',players:[]},
      officialLegacy:{...report,id:'previous-live',competition:'champions' as const,
        recoveredLive:true as const,maps:[['bind',13,9],['ascent',13,7]] as MatchReport['maps']},
    }};
    const exp=careerInternationalExperience(state,pending(first,now),first,now)!;
    expect(exp.event).toBe('champions');
    expect(exp.appearances[moved.id]).toBe(2);
    expect(exp.appearances[now.roster[1]!.id]).toBe(0);
    expect(careerInternationalExperience(state,{...pending(),stage:'REGULAR_SEASON'},first,second)).toBeUndefined();
    expect(careerInternationalExperience(state,{...pending(),stage:'PLAYOFFS'},first,second)).toBeUndefined();
    expect(careerInternationalExperience(state,{...pending(),status:'COMPLETED'},first,second)).toBeUndefined();
    expect(careerInternationalExperience({...state,activeSlotId:null},pending(),first,second)).toBeUndefined();
  });

  it('uses a real completed quick Masters series in the next pending world-series context and exports the frozen context',async()=>{
    career().startNewCareer(first.id,'lan-stage-life');
    career().simulateCurrentStage(createSeededRng('lan-qualifiers'));
    const state=career(), firstFixture=getActiveStageMatches(state).find(m=>m.status==='PENDING' && m.teamAId && m.teamBId)!;
    expect(firstFixture?.stage).toBe('MASTERS_SWISS');
    const a=state.teams[firstFixture.teamAId!]!, b=state.teams[firstFixture.teamBId!]!;
    const start=careerInternationalExperience(state,firstFixture,a,b)!;
    expect(Object.values(start.appearances).every(n=>n===0)).toBe(true);
    expect(career().simulateMatch(firstFixture.id,createSeededRng('preceding-masters'))?.status).toBe('COMPLETED');
    const after=career(), report=after.matchReports[reportKey(after.seasonYear,firstFixture.id)]!;
    expect(report.competition).toBe('masters');
    expect(report.maps.every(m=>m[3]==='quick')).toBe(true);
    expect(report.players).toHaveLength(10);
    expect(careerInternationalExperience(after,pending(a,b),a,b)?.appearances[a.roster[0]!.id]).toBe(1);

    const next=getActiveStageMatches(after).find(m=>m.status==='PENDING' && m.teamAId && m.teamBId)!;
    const teamA=after.teams[next.teamAId!]!,teamB=after.teams[next.teamBId!]!;
    const exp=careerInternationalExperience(after,next,teamA,teamB)!;
    const live=new MatchSimulator({matchId:next.id,teamA,teamB,bestOf:next.bestOf,
      mapOrder:['ascent','bind','lotus'],seed:'lan-import',internationalExperience:exp});
    after.saveActiveLiveMatch(live.exportSessionState(true)!,liveMatchScope(after));
    expect(career().activeLiveMatch?.internationalExperience).toEqual(exp);
    const saved=createSnapshotFromState(career())!;
    const decoded=await parseSaveTransfer(await exportSaveJson(saved));
    expect(decoded.activeLiveMatch?.internationalExperience).toEqual(exp);
  });
});
