import { afterEach, describe, expect, it } from 'vitest';
import { historicalEdition, load2027Edition } from '../data/eras/historicalSeasons';
import { CN_2027_ROSTER } from '../data/eras/cn2027Roster';
import { playerKey } from '../utils/playerKey';
import { playerResidency } from '../data/residency';
import { publishedBirth } from '../data/playerBiographies';
import { useCareerStore, matchPoolForCareer } from './useCareerStore';
import { loadCareerSnapshot } from './storage';
import { playSkirmish } from '../engine/Skirmish';
import { createInitialBPVetoState } from '../engine/BPEngine';
import { internationalVenue } from '../data/eras/internationalVenues';
const get=useCareerStore.getState;
afterEach(()=>get().resetStore());
describe('2027 opening and new cup circuit',()=>{
 it('lazy loads an independent 48 club field with unique player IDs and all 12 CN squads',async()=>{
  expect(historicalEdition(2027).playableTeams).toHaveLength(0);
  const old=JSON.stringify(historicalEdition(2026));
  const edition=await load2027Edition();
  expect(edition.playableTeams).toHaveLength(48);
  expect(edition.regions.every(r=>r.teams.length===12)).toBe(true);
  const players=edition.playableTeams.flatMap(t=>[...t.roster,...(t.reserves??[])]);
  expect(new Set(players.map(playerKey)).size).toBe(players.length);
  for(const club of CN_2027_ROSTER){
    const team=edition.playableTeams.find(t=>t.id==='hist-2027:'+club.id)!;
    expect(team.roster.map(p=>p.handle)).toEqual(club.starters.map(s=>s[0]));
    expect(team.reserves?.map(p=>p.handle)??[]).toEqual((club.reserves??[]).map(s=>s[0]));
    expect(team.headCoach?.name).toBe(club.coaches[0]![0]);
    expect(team.roster.filter(p=>playerResidency(p)!=='CN').length).toBeLessThanOrEqual(2);
  }
  const xlg=edition.playableTeams.find(t=>t.id==='hist-2027:xlg')!,zeus=xlg.roster.find(p=>playerKey(p)==='vlr-46135')!;
  expect(zeus).toMatchObject({handle:'Zeus',name:'Jhian Zeus Dela Vega',nationality:'PH',role:'Duelist',residencyRegion:'Pacific'});
  expect(publishedBirth(zeus)).toMatchObject({year:2008,date:'2008-04-19'});
  expect(zeus.agentPool).toContain('neon');expect(zeus.development?.potential).toBeGreaterThanOrEqual(93);
  expect(xlg.roster.filter(p=>playerResidency(p)!=='CN').map(p=>p.handle)).toEqual(['d4v41','Zeus']);
  expect(players.filter(p=>playerKey(p)==='vlr-46135')).toHaveLength(1);
  expect(JSON.stringify(historicalEdition(2026))).toBe(old);
 });
 it('plays Kickoff, both international events and two cups, restores a save, then rolls into 2028', {timeout:120_000}, async()=>{
  await load2027Edition();
  get().startNewCareer('hist-2027:edg','hist-2027:edg:career:v530-e2e');
  expect(get().phase).toBe('KICKOFF');
  expect(get().historical?.format).toBe('cups-2027');
  expect(get().kickoffBrackets?.CN).toHaveLength(31);
  const fixture=get().getNextUserMatch()??get().kickoffBrackets!.CN[0]!;
  expect(matchPoolForCareer(get(),fixture.id).kind).toBe('ready');
  const target=get().kickoffBrackets!.CN.find(m=>m.teamAId&&m.teamBId)!;
  const a=get().teams[target.teamAId!]!,b=get().teams[target.teamBId!]!;
  const duel=playSkirmish(target.id,a,b);
  expect(duel).toEqual(playSkirmish(target.id,a,b));
  expect(Math.max(...duel.score)).toBe(5);
  expect(createInitialBPVetoState({teamA:a,teamB:b,bestOf:3,vetoFirstSide:'B'}).steps[0]?.actor).toBe('B');
  expect(createInitialBPVetoState({teamA:a,teamB:b,bestOf:5,vetoFirstSide:'B'}).steps[2]?.actor).toBe('B');
  const locked=get().lockSkirmish(target.id);
  expect(get().lockSkirmish(target.id)).toEqual(locked);
  expect(internationalVenue(2027,'MASTERS_SANTIAGO',true).city).toBe('首尔');
  expect(internationalVenue(2027,'MASTERS_LONDON',true).city).toBe('瓦伦西亚');
  expect(internationalVenue(2027,'CHAMPIONS_SHANGHAI',true).city).toBe('奥斯汀');
  const phases=['MASTERS_SANTIAGO','STAGE_1_PLAYOFFS','MASTERS_LONDON','STAGE_2_PLAYOFFS','CHAMPIONS_SHANGHAI','COMPLETED'];
  for (const phase of phases){
    get().simulateCurrentStage(()=>.42);
    expect(get().phase).toBe(phase);
    if(phase==='MASTERS_SANTIAGO'){
      expect(get().mastersSantiago!.topSeeds.length+Object.keys(get().mastersSantiago!.swissRecords).length).toBe(12);
      expect(get().kickoffBrackets!.CN.find(m=>m.id===target.id)?.skirmish).toEqual(locked);
      expect(Object.values(get().matchReports).find(r=>r.id===target.id)?.skirmish).toEqual(locked);
    }
    if(phase==='STAGE_1_PLAYOFFS')expect(get().stage1Playoffs?.CN).toHaveLength(22);
    if(phase==='MASTERS_LONDON')expect(get().mastersLondon!.topSeeds.length+Object.keys(get().mastersLondon!.swissRecords).length).toBe(12);
    if(phase==='STAGE_2_PLAYOFFS'){
      expect(get().stage2Playoffs?.CN).toHaveLength(22);
      await get().saveCurrentCareer();
      expect((await loadCareerSnapshot('hist-2027:edg:career:v530-e2e'))?.historical?.format).toBe('cups-2027');
      get().returnToLobby();
      expect(await get().loadCareerFromSlot('hist-2027:edg:career:v530-e2e')).toBe(true);
      expect(get().phase).toBe(phase);
    }
    if(phase==='CHAMPIONS_SHANGHAI'){
      const q=get().championsShanghai!.qualifiers;
      expect(q).toHaveLength(16);
      expect(q.filter(x=>x.region==='CN'&&x.method==='STAGE_2_DIRECT')).toHaveLength(2);
    }
  }
  expect(get().openDynastyOffseason()).toBe(true);
  expect(get().seasonYear).toBe(2028);
  expect(get().historical?.format).toBe('cups-2027');
  expect(get().completeDynastyOffseason()).toBe(true);
  expect(get().kickoffBrackets!.CN).toHaveLength(31);
 });
});
