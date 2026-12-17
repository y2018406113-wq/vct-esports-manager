import { afterEach,describe,expect,it } from 'vitest';
import { autoCompleteBPVeto, createInitialBPVetoState, draftMapLineup } from '../engine/BPEngine';
import { createSeededRng, fixtureSeed } from '../engine/SeededRng';
import { defaultFive, legalMapLineup, lineupField, resolveMapTeam } from '../engine/MapLineups';
import { MatchSimulator } from '../engine/SimulationLoop';
import type { MatchPreparation, ScheduleMatch, Team, TeamSide } from '../types';
import { packPreparation, mapPlans, preparationKey, restorePreparation } from './matchPreparation';
import { createMatchReport, reportCombatAwards, reportKey, reportParticipation } from './matchReports';
import { playerKey } from './playerRegions';
import { hasUpperFinalist, simulateSeriesResult } from './tournamentEngine';
import { checkpointFitsMatch, createSnapshotFromState, getActiveStageMatches, liveMatchScope, useCareerStore } from './useCareerStore';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';

const get=useCareerStore.getState;
afterEach(()=>get().resetStore());

function ready() {
  expect(get().phase).toBe('LOBBY');
  get().startNewCareer('kru','map-rotation-test');
  for(let i=0;i<4 && !get().getNextUserMatch();i++) get().simulateCurrentRound();
  const m=get().getNextUserMatch()!;
  expect(m).toBeDefined();
  expect(get().prepareLeagueMatch(m.id).ok).toBe(true);
  const s=get(), a=s.teams[m.teamAId!]!, b=s.teams[m.teamBId!]!;
  const side:TeamSide=s.userTeamId===a.id ? 'A' : 'B';
  const own=side==='A'?a:b;
  const reserve=own.reserves?.find(p=>p.handle.toLowerCase()==='less') ?? own.reserves?.[0]!;
  expect(reserve).toBeDefined();
  return {s,m,a,b,side,own,reserve};
}

function makePlans(a:Team,b:Team,bestOf:3|5,side:TeamSide,overrides:Record<number,string[]>,upper=false) {
  const initial=createInitialBPVetoState({teamA:a,teamB:b,bestOf,userSide:side,upperBracketAdvantageTeamA:upper});
  const veto=autoCompleteBPVeto(initial);
  const drafts:MatchPreparation['drafts']={};
  veto.pickedMaps.forEach(({mapId},i)=>{
    const ids=overrides[i];
    const left = side==='A'?resolveMapTeam(a,ids):a, right=side==='B'?resolveMapTeam(b,ids):b;
    drafts[i]={teamAAgents:draftMapLineup(left,mapId),teamBAgents:draftMapLineup(right,mapId),
      ...(ids?{[lineupField(side)]:ids}:{})};
  });
  return {initial,veto,drafts,plans:mapPlans(veto,drafts)!};
}

describe('per-map registered six-man rotation',()=>{
  it('loads a legal BO3 plan, plays G2 with a registered reserve in quick sim, and tallies actual coverage',async()=>{
    const {s,m,a,b,side,own,reserve}=ready();
    const original=defaultFive(own), changed=[...original]; changed[0]=reserve.id;
    const scope=liveMatchScope(s), flag=!!m.upperBracketAdvantage;
    const setup=makePlans(a,b,m.bestOf,side,{1:changed},m.bestOf===5?hasUpperFinalist(m,getActiveStageMatches(s)):flag);
    const signature=preparationKey({...setup.initial,upperBracketAdvantageTeamA:flag},s.phase,s.currentWeek);
    const draft=packPreparation(scope,m.id,signature,setup.veto,[setup.initial],setup.drafts,{},1);
    await get().savePreparation(m.id,scope,draft);
    expect(get().preparation?.drafts[1]?.[lineupField(side)]).toEqual(changed);
    const slot=get().activeSlotId!;
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    const copy=get().preparation!;
    expect(copy.activeMap).toBe(1);
    const resumed=restorePreparation(setup.initial,scope,m.id,signature,copy,flag);
    expect(resumed?.drafts[1]?.[lineupField(side)]).toEqual(changed);
    expect(resumed?.drafts[0]?.[lineupField(side)]).toBeUndefined();
    expect(get().rotateBench(reserve.id,original[0]!).ok).toBe(false);
    const badDraft=structuredClone(copy);
    badDraft.drafts[1]![lineupField(side)]=[...changed.slice(0,4),changed[0]!];
    expect(restorePreparation(setup.initial,scope,m.id,signature,badDraft,flag)).toBeUndefined();
    expect(get().simulateMatch(m.id,undefined,badDraft)).toBeNull();

    const result=get().simulateMatch(m.id)!;
    expect(result?.status).toBe('COMPLETED');
    expect(get().preparation).toBeUndefined();
    expect(defaultFive(get().teams[own.id]!)).toEqual(original);
    expect(result.mapResults[0]?.participants).toBeUndefined();
    const r=get().matchReports[reportKey(s.seasonYear,m.id)]!;
    const mapTwo=result.mapResults[1]!;
    const rounds=mapTwo.teamAScore+mapTwo.teamBScore;
    expect(mapTwo.participants?.[side]).toEqual(changed);
    expect(r.maps.every(m=>m[3]==='quick')).toBe(true);
    expect(r.players.find(row=>row[0]===reserve.id)?.slice(0,4)).toEqual([reserve.id,reserve.handle,side,rounds]);
    expect(reportCombatAwards(r)?.mvpPlayerId).toBeTruthy();
    expect(get().clubhouse.players[reserve.id]).toMatchObject({consecutiveBench:0,consecutiveStarts:1});
    expect(get().transferMarket.pressure?.[own.id]?.bench[playerKey(reserve)]).toBeUndefined();
    expect(get().playerHonors?.players[playerKey(reserve)]?.matches).toBe(1);
    const portable=await parseSaveTransfer(await exportSaveJson(createSnapshotFromState(get())!));
    expect(portable.matchReports?.[reportKey(s.seasonYear,m.id)]?.mapParticipants?.[1]?.[side]).toEqual(changed);
  });

  it('switches actual live players/IGL on G2 with frozen G1, and resumes deterministically', {timeout:30_000},()=>{
    const {s,m,a,b,side,own,reserve}=ready();
    const defaultIds=defaultFive(own), targetIdx=Math.max(0,defaultIds.indexOf(own.designatedIglId ?? ''));
    const changed=[...defaultIds];changed[targetIdx]=reserve.id;
    const plans=makePlans(a,b,m.bestOf,side,{1:changed}).plans;
    const sim=new MatchSimulator({matchId:m.id,seed:fixtureSeed(s.seasonYear,m.id,a.id,b.id),teamA:a,teamB:b,bestOf:m.bestOf,mapDrafts:plans,
      controlledSide:side,buyPhaseDurationSec:0,roundEndDurationSec:.1});
    sim.setCareerMatchFlag(true);
    const onMap = ()=>sim.getSnapshot().players.filter(p=>p.teamSide===side).map(p=>p.playerId);
    expect(onMap()).toEqual(defaultIds);
    for(let i=0;i<80&&sim.getSnapshot().bo3.currentMapIndex<1;i++) sim.fastForwardRound();
    expect(sim.getSnapshot().bo3.currentMapIndex).toBe(1);
    expect(onMap()).toEqual(changed);
    const playingTeam = side==='A' ? sim.getSnapshot().teamA : sim.getSnapshot().teamB;
    expect(defaultround(playingTeam,changed)).toBe(true);
    const frozen=JSON.parse(JSON.stringify(sim.exportSessionState(true)!));
    const base = side==='A' ? frozen.teamA : frozen.teamB;
    expect(defaultFive(base)).toEqual(defaultIds);
    expect(checkpointFitsMatch(get(),frozen)).toBe(true);
    const forged=structuredClone(frozen);
    forged.players.find((p:{teamSide:TeamSide})=>p.teamSide===side).playerId=own.roster[0]!.id;
    if (own.roster[0]!.id!==changed[0]) expect(checkpointFitsMatch(get(),forged)).toBe(false);
    get().saveActiveLiveMatch(frozen,liveMatchScope(get()));
    expect(get().activeLiveMatch?.bo3.currentMapIndex).toBe(1);
    const restored=MatchSimulator.restore(frozen);
    expect(restored.getSnapshot().players.filter(p=>p.teamSide===side).map(p=>p.playerId)).toEqual(changed);
    restored.fastForwardMatch();
    sim.fastForwardMatch();
    expect(restored.getSeriesMapResults()).toEqual(sim.getSeriesMapResults());
    expect(get().simulateMatch(m.id)).toBeNull();
    const final=restored.exportSessionState(true)!;
    get().saveActiveLiveMatch(final,liveMatchScope(get()));
    const confirmed=get().recordManualMatchResult(m.id,final.mapScoreRecords);
    expect(confirmed?.status).toBe('COMPLETED');
    const r=get().matchReports[reportKey(s.seasonYear,m.id)]!;
    expect(r.maps.every(m=>m[3]==='live')).toBe(true);
    expect(r.mapParticipants?.[1]?.[side]).toEqual(changed);
    expect(r.players.find(p=>p[0]===reserve.id)?.[3]).toEqual(reportParticipation(r)?.get(reserve.id)?.rounds);
    expect(reportCombatAwards(r)).not.toBeNull();
    expect(defaultFive(get().teams[own.id]!)).toEqual(defaultIds);
  });

  it('runs a full BO5 through G4/G5, excludes a scheduled reserve if the map is never played, and rejects unregistered imports',()=>{
    const {s,a,b,side,own,reserve}=ready();
    const original=defaultFive(own), changed=[...original]; changed[4]=reserve.id;
    const setup=makePlans(a,b,5,side,{3:changed,4:changed},true);
    const results=Array.from({length:20},(_,seed)=>simulateSeriesResult(a,b,5,createSeededRng(seed),
      {mapDrafts:setup.plans,reportSeed:'rotation-five-'+seed}));
    const long=results.find(r=>r.mapResults.length===5)!, short=results.find(r=>r.mapResults.length===3)!;
    expect(long).toBeDefined();expect(short).toBeDefined();
    expect(long.mapResults.map(m=>m.participants?.[side])).toEqual([undefined,undefined,undefined,changed,changed]);
    expect(short.mapResults.some(m=>m.reportStats?.players.some(p=>p.playerId===reserve.id))).toBe(false);
    function report(result:typeof long) {
      const fixture:ScheduleMatch={id:'verified-bo5',stage:'STAGE_PLAYOFFS',teamAId:a.id,teamBId:b.id,round:8,bestOf:5,
        status:'COMPLETED',...result};
      return createMatchReport(s,fixture,fixture.mapResults)!;
    }
    const r=report(long);
    const ownRounds=long.mapResults.slice(3).reduce((n,m)=>n+m.teamAScore+m.teamBScore,0);
    expect(r.players.find(p=>p[0]===reserve.id)?.[3]).toBe(ownRounds);
    expect(reportCombatAwards(r)).not.toBeNull();
    expect(report(short).players.some(p=>p[0]===reserve.id)).toBe(false);
    expect(defaultFive(own)).toEqual(original);
    expect(legalMapLineup(own,[...changed.slice(0,4),b.roster.find(p=>p.teamId!==own.id)?.id ?? 'not-registered'])).toBeUndefined();
    expect(legalMapLineup({...own,reserves:[{...reserve,teamId:'wrong-club'}]},changed)).toBeUndefined();
    expect(legalMapLineup({...own,reserves:[{...reserve,emergencyCallUp:true}]},changed)).toBeUndefined();
    expect(legalMapLineup({...own,roster:own.roster.map(p=>({...p,nationality:'KR'}))},changed)).toBeUndefined();
  });
});
const defaultround=(team:Team,ids:string[])=>team.roster.map(p=>p.id).join('|')===ids.join('|') &&
  (!team.designatedIglId || ids.includes(team.designatedIglId));
