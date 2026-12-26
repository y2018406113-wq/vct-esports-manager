import { afterEach, expect, it, vi } from 'vitest';
import type { ScheduleMatch, Team } from '../types';
import { createSeededRng } from '../engine/SeededRng';
import { useCareerStore, getActiveStageMatches, matchPoolForCareer } from './useCareerStore';
import * as tactical from './tacticalGrowth';

const get=useCareerStore.getState;
afterEach(()=>get().resetStore());

function homeWinsStage(seed:string) {
  const phase=get().phase, home=get().userTeamId!, rng=createSeededRng(seed);
  for(let guard=0;guard<200&&get().phase===phase;guard++){
    const state=get(),m=getActiveStageMatches(state).filter(m=>m.status==='PENDING'&&m.teamAId&&m.teamBId)
      .sort((a,b)=>a.round-b.round)[0];
    expect(m).toBeDefined();
    if(m!.teamAId!==home&&m!.teamBId!==home){
      expect(get().simulateMatch(m!.id,rng)).toBeTruthy();
      continue;
    }
    const pool=matchPoolForCareer(state,m!.id);
    if(pool.kind!=='ready')throw Error('unavailable pool '+m!.id);
    const aWon=m!.teamAId===home;
    const results=pool.maps.slice(0,Math.ceil(m!.bestOf/2)).map(mapId=>({
      mapId,winnerId:home,mvpPlayerId:state.teams[home]!.roster[0]!.id,teamAScore:aWon?13:8,teamBScore:aWon?8:13,
      startingAttackTeamId:m!.teamAId!,half1Score:{teamA:aWon?9:3,teamB:aWon?3:9},half2Score:{teamA:aWon?4:5,teamB:aWon?5:4},
    }));
    expect(get().recordManualMatchResult(m!.id,results)?.winnerId).toBe(home);
  }
  expect(get().phase).not.toBe(phase);
}

it('mid-season legacy career titles count as a non-retroactive floor, through save/reload and actual finals',async()=>{
  const home='hist-2024:sen',slot='hist-2024:sen:career:old-title-floor';
  get().startNewCareer(home,slot);
  const oldRule=vi.spyOn(tactical,'officialTactics').mockImplementation(team=>team);
  try{homeWinsStage('legacy-kickoff');}finally{oldRule.mockRestore();}
  expect(get().phase).toBe('MASTERS_SANTIAGO');
  const prior=get().kickoffBrackets!.Americas.find(m=>m.bracketSlot==='GF')!;
  expect(prior).toMatchObject({status:'COMPLETED',winnerId:home});
  const initial=get().teams[home]!;
  expect(initial.tacticalGrowth).toBeUndefined();
  await get().saveCurrentCareer();get().resetStore();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
  expect(get().teams[home]!.attackRating).toBe(initial.attackRating);
  expect(get().teams[home]!.defenseRating).toBe(initial.defenseRating);
  expect(get().teams[home]!.tacticalGrowth).toBeUndefined();
  const calls=vi.spyOn(tactical,'officialTactics');
  try{
    const check=(final:ScheduleMatch, floor:number, nominal:number)=>{
      expect(final.winnerId).toBe(home);
      const i=calls.mock.calls.findIndex(([t,,m])=>t.id===home&&m.id===final.id);
      expect(i).toBeGreaterThanOrEqual(0);
      const input=calls.mock.calls[i]!,actual=calls.mock.results[i]!.value as Team;
      const team=input[0],record=team.tacticalGrowth!;
      const expected=tactical.officialTactics({...team,tacticalGrowth:{...record,title:floor}},input[1],input[2],input[3],input[4]);
      expect(actual.attackRating).toBeCloseTo(expected.attackRating,8);
      expect(actual.defenseRating).toBeCloseTo(expected.defenseRating,8);
      expect(actual.tacticalGrowth!.title).toBe(Math.max(floor,nominal));
      console.log('LEGACY_TITLE_DIFFERENCE',JSON.stringify({final:final.id,club:home,floor,nominal,before:[team.attackRating,team.defenseRating],after:[actual.attackRating,actual.defenseRating],differenceNominal:Math.max(0,nominal-floor)}));
      return actual;
    };
    homeWinsStage('legacy-masters');
    const final=get().mastersSantiago!.playoffMatches.find(m=>m.bracketSlot==='GF')!;
    check(final,.35,.75);
    const current=get().teams[home]!;
    await get().saveCurrentCareer();get().resetStore();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().teams[home]!.tacticalGrowth).toEqual(current.tacticalGrowth);
    expect(get().simulateMatch(final.id)).toBeNull();
    expect(get().teams[home]!.attackRating).toBe(current.attackRating);
    expect(get().teams[home]!.defenseRating).toBe(current.defenseRating);
    homeWinsStage('legacy-stage1-regular');homeWinsStage('legacy-stage1-playoff');
    check(get().stage1Playoffs!.Americas.find(m=>m.bracketSlot==='GF')!,.75,.35);
  }finally{calls.mockRestore();await get().deleteSaveSlot(slot);}
},60000);

it('2027 Kickoff awards the actual GF winner and not an earlier seed qualifier',async()=>{
  const {load2027Edition}=await import('../data/eras/historicalSeasons');
  await load2027Edition();
  const home='hist-2027:edg',slot='hist-2027:edg:career:title-gf';
  get().startNewCareer(home,slot);
  const calls=vi.spyOn(tactical,'officialTactics');
  try{
    homeWinsStage('title-2027-kickoff');
    const bracket=get().kickoffBrackets!.CN;
    const upper=bracket.find(m=>m.bracketSlot==='UB_F')!,final=bracket.find(m=>m.bracketSlot==='GF')!;
    expect(upper.winnerId).toBe(home);
    expect(final.winnerId).toBe(home);
    const callFor=(m:ScheduleMatch)=>calls.mock.calls.find(([t,,match])=>t.id===home&&match.id===m.id);
    expect(callFor(upper)?.[4]).toBe(0);
    expect(callFor(final)?.[4]).toBe(.35);
    expect(get().teams[home]!.tacticalGrowth!.title).toBe(.35);
    console.log('KICKOFF_2027_TITLE',JSON.stringify({upper:upper.id,final:final.id,title:get().teams[home]!.tacticalGrowth!.title}));
  }finally{calls.mockRestore();await get().deleteSaveSlot(slot);}
},60000);
