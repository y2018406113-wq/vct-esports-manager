import { expect, it } from 'vitest';
import { ALL_MAP_IDS, MAPS_BY_ID } from '../data/maps';
import { REGION_IDS } from '../data/regions';
import { MatchSimulator } from '../engine/SimulationLoop';
import { fixtureSeed } from '../engine/SeededRng';
import type { ChallengersEntry, ChallengersState, RegionId } from '../types';
import {
  canEnterAscension, challengersMapPool, challengersPlayerStats, challengersStandings, challengersTeamStats,
  createChallengers, getChallengersEntry, nextChallengersFixture, putChallengersEntry, recordChallengersResult,
  simulateChallengersFixture, simulateChallengersRound, validChallengersState,
} from './challengers';
import { metric, reportCombatAwards } from './matchReports';

function finish(state:ChallengersState, region:RegionId) {
  let next=state;
  for(let round=0;round<16&&next.regions[region].phase!=='complete';round++){
    const advanced=simulateChallengersRound(next,region);
    expect(advanced).not.toBe(next);
    next=advanced;
  }
  expect(next.regions[region].phase).toBe('complete');
  return next;
}
function veryStrong(state:ChallengersState,id:string,kind:'academy'|'grassroots'):ChallengersEntry {
  const original=Object.values(state.regions.CN.entries)[0]!.team;
  return {kind,...(kind==='academy'?{parentClubId:'edg'}:{}),team:{...original,id,
    shortName:kind==='academy'?'EDG-A':'LOCAL',attackRating:98,defenseRating:98,
    roster:original.roster.map((p,i)=>({...p,id:id+':p:'+id+'-'+i,teamId:id,rating:99,aim:99,
      composure:99,clutch:99,utility:99,gameSense:99,iglCalling:97,iglReading:97})),
    designatedIglId:id+':p:'+id+'-1'}};
}

it('runs all four real synthetic schedules, seeded BO3/BO5 results and career reports without touching Tier 1',()=>{
  const opening=createChallengers(2026);
  expect(createChallengers(2026)).toEqual(opening);
  expect(validChallengersState(JSON.parse(JSON.stringify(opening)))).toBe(true);
  for(const region of REGION_IDS) {
    const league=opening.regions[region];
    expect(Object.values(league.entries)).toHaveLength(8);
    expect(league.fixtures).toHaveLength(28);
    const pairs=league.fixtures.map(m=>[m.teamAId,m.teamBId].sort().join('/'));
    expect(new Set(pairs).size).toBe(28);
    for(const team of Object.keys(league.entries)){
      const games=league.fixtures.filter(m=>m.teamAId===team||m.teamBId===team);
      expect(games).toHaveLength(7);
      expect(new Set(games.map(m=>m.round)).size).toBe(7);
    }
  }
  const regionsAfterOne=simulateChallengersRound(opening,'CN');
  expect(Object.keys(regionsAfterOne.regions.CN.reports)).toHaveLength(4);
  expect(regionsAfterOne.regions.EMEA).toBe(opening.regions.EMEA);
  expect(validChallengersState(JSON.parse(JSON.stringify(regionsAfterOne)))).toBe(true);
  const boot=REGION_IDS.reduce(finish,opening);
  const again=[...REGION_IDS].reverse().reduce(finish,opening);
  expect(JSON.stringify(boot)).toBe(JSON.stringify(again));
  expect(validChallengersState(JSON.parse(JSON.stringify(boot)))).toBe(true);
  for(const region of REGION_IDS){
    const l=boot.regions[region], table=challengersStandings(l);
    expect(table.every(r=>r.played===7&&r.wins+r.losses===7)).toBe(true);
    expect(table.reduce((n,t)=>n+t.wins,0)).toBe(28);
    expect(table.reduce((n,t)=>n+t.roundDiff,0)).toBe(0);
    expect(l.fixtures).toHaveLength(40); // 28 league + 6 regional playoffs + 6 Ascension
    expect(Object.keys(l.reports)).toHaveLength(40);
    for(const stage of ['playoffs','ascension'] as const) {
      const matches=l.fixtures.filter(f=>f.tierStage===stage);
      expect(matches.map(f=>f.tierSlot)).toEqual(['U1','U2','UF','L1','LF','GF']);
      const [a,b,upper,lower,decider,final]=matches;
      expect([upper!.teamAId,upper!.teamBId]).toEqual([a!.winnerId,b!.winnerId]);
      expect([lower!.teamAId,lower!.teamBId]).toEqual([a!.loserId,b!.loserId]);
      expect([decider!.teamAId,decider!.teamBId]).toEqual([upper!.loserId,lower!.winnerId]);
      expect([final!.teamAId,final!.teamBId]).toEqual([upper!.winnerId,decider!.winnerId]);
      expect(matches.map(f=>f.bestOf)).toEqual([3,3,3,3,5,5]);
      if(stage==='playoffs') expect(l.ascensionQualifierIds).toEqual(
        [final!.winnerId,final!.loserId,decider!.loserId,lower!.loserId]);
    }
    expect(l.fixtures.filter(m=>m.tierSlot==='GF').every(m=>m.bestOf===5)).toBe(true);
    expect(l.championId).toBe(l.fixtures.find(m=>m.tierStage==='playoffs'&&m.tierSlot==='GF')?.winnerId);
    expect(canEnterAscension(l.entries[l.ascensionWinnerId!])).toBe(true);
    const leaguePlayers=challengersPlayerStats(l), leagueTeams=challengersTeamStats(l);
    expect(leaguePlayers).toHaveLength(40);
    expect(leagueTeams).toHaveLength(8);
    expect(leaguePlayers.every(p=>p.sources.has('quick')&&p.acs!==undefined&&p.performance!==undefined&&p.rounds>=13*2*7)).toBe(true);
    expect(leaguePlayers.reduce((n,p)=>n+p.k,0)).toBe(leaguePlayers.reduce((n,p)=>n+p.d,0));
    for(const f of l.fixtures){
      const r=l.reports[f.id]!;
      expect(r.players).toHaveLength(10);
      const awards=reportCombatAwards(r)!;
      expect(r.players.find(p=>p[0]===awards.mvpPlayerId)?.[2]).toBe(f.winnerId===f.teamAId?'A':'B');
      expect(r.maps.every(m=>m[3]==='quick')).toBe(true);
      expect(r.score).toEqual([f.teamAMapsWon,f.teamBMapsWon]);
    }
  }
});

it('resumes a drawn V3.6 single-elimination bracket without rewriting any fixture or report',()=>{
  let s=createChallengers(2026);
  for(let round=0;round<7;round++) s=simulateChallengersRound(s,'CN');
  const cn=s.regions.CN;
  for(const f of cn.fixtures.filter(f=>f.tierStage==='playoffs')) {
    f.tierSlot=f.tierSlot==='U1'?'SF1':'SF2';
    f.id=f.id.slice(0,-2)+f.tierSlot;
  }
  const halfway=simulateChallengersFixture(s,cn.fixtures.at(-1)!.id);
  expect(validChallengersState(JSON.parse(JSON.stringify(halfway)))).toBe(true);
  const end=finish(halfway,'CN');
  expect(validChallengersState(end)).toBe(true);
  expect(Object.keys(end.regions.CN.reports)).toHaveLength(34);
  expect(end.regions.CN.fixtures.slice(28).map(f=>f.tierSlot)).toEqual(['SF1','SF2','GF','SF1','SF2','GF']);
  expect(end.regions.CN.reports).toMatchObject(halfway.regions.CN.reports);
  expect(finish(createChallengers(2027,[],end),'CN').regions.CN.fixtures).toHaveLength(40);
});

it('accepts partial double-elimination rounds, but rejects an invented lower-bracket entrant',()=>{
  let s=createChallengers(2026);
  for(let round=0;round<7;round++) s=simulateChallengersRound(s,'CN');
  const second=s.regions.CN.fixtures.at(-1)!;
  s=simulateChallengersFixture(s,second.id);
  expect(validChallengersState(s)).toBe(true);
  expect(s.regions.CN.fixtures.some(f=>f.tierSlot==='L1')).toBe(false);
  s=simulateChallengersRound(s,'CN');
  expect(validChallengersState(s)).toBe(true);
  const l=s.regions.CN;
  l.fixtures.at(-1)!.teamAId=l.fixtures.at(-2)!.teamAId;
  expect(validChallengersState(s)).toBe(false);
});

it('protects a linked academy’s regional title while giving the Ascension title only to eligible clubs',()=>{
  const base=createChallengers(2026);
  const academy=veryStrong(base,'academy-edg','academy');
  const seeded=createChallengers(2026,[academy]);
  const l=finish(seeded,'CN').regions.CN;
  expect(l.championId).toBe(academy.team.id);
  const isAcademy=(id:string|null)=>id===academy.team.id;
  expect(l.fixtures.filter(f=>f.tierStage==='ascension').some(f=>isAcademy(f.teamAId)||isAcademy(f.teamBId))).toBe(false);
  expect(l.ascensionQualifierIds).toHaveLength(4);
  expect(l.ascensionWinnerId).not.toBe(academy.team.id);
  const grassroots=veryStrong(base,'grassroots-local','grassroots');
  const promoted=finish(createChallengers(2026,[grassroots]),'CN').regions.CN;
  expect(promoted.championId).toBe(grassroots.team.id);
  expect(promoted.ascensionWinnerId).toBe(grassroots.team.id);
});

it('ingests a played/resumed academy BO3 with exact ten-player evidence once and keeps fixture snapshots', {timeout:30000},()=>{
  const seed=createChallengers(2026);
  const entry=veryStrong(seed,'academy-edg','academy');
  const enrolled=putChallengersEntry(seed,entry);
  const f=nextChallengersFixture(enrolled,entry.team.id)!;
  const a=getChallengersEntry(enrolled,f.teamAId!)!.team,b=getChallengersEntry(enrolled,f.teamBId!)!.team;
  const tournament=enrolled.regions.CN, rng=fixtureSeed(enrolled.year,f.id,a.id,b.id);
  const live=new MatchSimulator({matchId:f.id,teamA:a,teamB:b,bestOf:f.bestOf,
    mapOrder:tournament.mapPool.slice(0,3),seed:rng,buyPhaseDurationSec:0,roundEndDurationSec:.1});
  live.fastForwardRound();
  const resume=MatchSimulator.restore(JSON.parse(JSON.stringify(live.exportResumeState(true))));
  resume.fastForwardMatch();
  const series=resume.exportSessionState(true)!;
  expect(series.awaitingConfirmation).toBe(true);
  const scores=series.mapScoreRecords;
  // A later roster label/order must not be used to reconstruct the played report.
  const revised=putChallengersEntry(enrolled,{...entry,team:{...entry.team,name:'Temporary label',
    roster:[...entry.team.roster].reverse()}});
  expect(recordChallengersResult(revised,f.id,scores.slice(0,1),'live',{teams:[a,b]})).toBe(revised);
  expect(recordChallengersResult(revised,f.id,scores,'quick',{teams:[a,b]})).toBe(revised);
  expect(recordChallengersResult(revised,f.id,scores,'live',{teams:[b,a]})).toBe(revised);
  const result=recordChallengersResult(revised,f.id,scores,'live',{teams:[a,b]});
  expect(result).not.toBe(revised);
  const report=result.regions.CN.reports[f.id]!;
  expect(report.maps.every(m=>m[3]==='live')).toBe(true);
  expect(report.players).toHaveLength(10);
  expect([report.teamA.name,report.teamB.name]).not.toContain('Temporary label');
  const actual=resume.getSnapshot().seriesTotals;
  for(const p of report.players) {
    const observed=actual.find(x=>x.playerId===p[0])!;
    expect(metric(p,'kills')).toBe(observed.kills);
    expect(metric(p,'deaths')).toBe(observed.deaths);
    expect(metric(p,'acsPoints')).toBe(observed.acsPoints);
    expect(p[3]).toBe(observed.roundsPlayed);
  }
  expect(recordChallengersResult(result,f.id,scores,'live',{teams:[a,b]})).toBe(result);
  expect(simulateChallengersFixture(result,f.id)).toBe(result);
  expect(validChallengersState(JSON.parse(JSON.stringify(result)))).toBe(true);
});

it('blocks duplicate and late entrants, stores bounded rollover metadata and covers all thirteen layouts',()=>{
  const base=createChallengers(2026);
  const first=base.regions.CN.fixtures[0]!, before=nextChallengersFixture(base,first.teamAId!)!;
  const one=simulateChallengersRound(base,'CN',{skipTeamIds:[first.teamAId!]});
  expect(nextChallengersFixture(one,first.teamAId!)).toEqual(before);
  const tooLate=veryStrong(base,'academy-edg','academy');
  expect(putChallengersEntry(one,tooLate)).toBe(one);
  expect(putChallengersEntry(base,{...tooLate,kind:'grassroots'})).toBe(base);
  const fake=structuredClone(one); fake.regions.CN.fixtures[0]!.winnerId='not-a-member';
  expect(validChallengersState(fake)).toBe(false);
  const empty=structuredClone(base); empty.regions.Pacific.fixtures=[];
  expect(validChallengersState(empty)).toBe(false);
  const pooled=new Set([2026,2027,2028,2029].flatMap(challengersMapPool));
  expect(pooled).toEqual(new Set(ALL_MAP_IDS));
  expect([...pooled].every(m=>!MAPS_BY_ID[m].scoreOnly)).toBe(true);
  let era=finish(base,'CN');
  const last=era.regions.CN;
  era=createChallengers(2027,[],era);
  expect(era.history[0]?.regions.CN.champion?.id).toBe(last.championId);
  expect(era.history[0]?.regions.CN.played).toBe(last.fixtures.length);
  expect(era.regions.CN.reports).toEqual({});
  for(let year=2028;year<2033;year++) era=createChallengers(year,[],era);
  expect(era.history.map(a=>a.year)).toEqual([2031,2030,2029,2028]);
  expect(validChallengersState(JSON.parse(JSON.stringify(era)))).toBe(true);
});
