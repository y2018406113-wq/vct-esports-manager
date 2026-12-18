import { afterEach, expect, it } from 'vitest';
import { boardWindow } from './aiClubWindow';
import { careerBpScouting } from './bpScouting';
import { useCareerStore } from './useCareerStore';
import { chooseAIBanMap, computeAIStepAction, createInitialBPVetoState, SCOUTED_BAN_HINT } from '../engine/BPEngine';
import { clubKey } from './dynasty';
import { contractOf, registrationError } from './transferEngine';
import { playerKey } from './playerRegions';
import type { MatchReport } from '../types';
const get=useCareerStore.getState;
afterEach(()=>get().resetStore());

it('studies a winning active team on Standard and Hardcore, with more weight on Hardcore, and leaves Relaxed identical',()=>{
  get().startNewCareer('edg','qa-difficulty-bp');
  const s=get(), user={...s.teams.edg!,mapMastery:{...s.teams.edg!.mapMastery,abyss:95,bind:90}},
    rival={...s.teams.xlg!,roster:s.teams.xlg!.roster.map(p=>({...p,rating:88})),
      mapMastery:{...s.teams.xlg!.mapMastery,abyss:100,bind:72}};
  const maps=['abyss','bind'] as const;
  const win=(i:number):MatchReport=>({id:'win-'+i,year:s.seasonYear,teamA:user,teamB:rival,
    score:[2,0],maps:[],players:[],at:'2026-04-0'+i});
  const history={...s,matchReports:Object.fromEntries([1,2,3].map(i=>[i,win(i)]))};
  expect(careerBpScouting({...s,careerDifficulty:'standard'},user,rival,'B',maps)).toBeUndefined();
  expect(careerBpScouting({...history,careerDifficulty:'relaxed'},user,rival,'B',maps)).toBeUndefined();
  const standard=careerBpScouting({...history,careerDifficulty:'standard'},user,rival,'B',maps)!;
  const hardcore=careerBpScouting({...history,careerDifficulty:'hardcore'},user,rival,'B',maps)!;
  expect(standard.maps[0]).toBe('abyss');
  expect(hardcore.weight).toBeGreaterThan(standard.weight);
  const state={...createInitialBPVetoState({bestOf:3,teamA:rival,teamB:user,userSide:'B'}),availableMaps:[...maps]};
  expect(chooseAIBanMap(rival,user,[...maps]).mapId).toBe('bind');
  expect(computeAIStepAction(state)).toEqual(chooseAIBanMap(rival,user,[...maps]));
  expect(computeAIStepAction({...state,scoutTarget:standard}).mapId).toBe('bind');
  expect(computeAIStepAction({...state,scoutTarget:hardcore}).mapId).toBe('abyss');
  expect(computeAIStepAction({...state,scoutTarget:hardcore}).reasonZh).toContain(SCOUTED_BAN_HINT);
  const champ={...(s.championshipHistory[0]||{}),seasonYear:s.seasonYear-1,championTeamId:clubKey(user.id)} as typeof s.championshipHistory[number];
  expect(careerBpScouting({...s,careerDifficulty:'standard',championshipHistory:[champ]},
    user,rival,'B',maps)?.maps[0]).toBe('abyss');
});

it('strong AI uses its own offseason budget to sign missing-role/high-OVR free agents, never a held player or a sixth starter',()=>{
  get().startNewCareer('edg','qa-difficulty-market');
  const s=get(), clubIds=['xlg','blg'];
  const prime=(id:string)=>{
    const t=s.teams[id]!, source=t.roster[0]!;
    return {...t,budget:500000,roster:t.roster.map((p,i)=>i===0?{...source,role:'Controller' as const,rating:73}:p),
      aiClub:{...t.aiClub!,recap:{year:s.seasonYear,plan:'challenge' as const,met:true,renewed:'keep'}}};
  };
  const teams={...s.teams,...Object.fromEntries(clubIds.map(id=>[id,prime(id)]))};
  const source=teams.xlg!.roster[0]!;
  const free=(i:number,rating:number)=>({...source,id:'p:qa-fa-'+i,simId:'qa-fa-'+i,
    handle:'qa-fa-'+i,teamId:'free-agent',originRegion:'CN' as const,rating});
  const freeAgents=[free(3,99),free(1,89),free(2,88)];
  const state={...s,teams,freeAgents,phase:'COMPLETED' as const,
    transferMarket:{...s.transferMarket,talk:{...s.transferMarket.talk,targetId:freeAgents[0]!.id} as NonNullable<typeof s.transferMarket.talk>}};
  const out=(difficulty:'relaxed'|'standard'|'hardcore')=>boardWindow({...state,careerDifficulty:difficulty},1);
  const signings=(result:ReturnType<typeof out>)=>clubIds.flatMap(id=>result.teams[id]!.roster.filter(p=>/^qa-fa-/.test(p.handle)));
  expect(signings(out('relaxed'))).toHaveLength(0);
  expect(signings(out('standard'))).toHaveLength(1);
  const hardcore=out('hardcore'), signed=signings(hardcore);
  expect(signed.map(p=>p.handle).sort()).toEqual(['qa-fa-1','qa-fa-2']);
  expect(hardcore.freeAgents.some(p=>p.handle==='qa-fa-3')).toBe(true);
  expect(hardcore.teams.edg).toEqual(s.teams.edg);
  expect(hardcore).toEqual(out('hardcore'));
  for(const id of clubIds) {
    const club=hardcore.teams[id]!, player=club.roster.find(p=>signed.some(q=>playerKey(q)===playerKey(p)))!;
    expect(club.roster).toHaveLength(5);
    expect(registrationError(hardcore,club)).toBeFalsy();
    expect(club.budget).toBe(teams[id]!.budget-contractOf(hardcore.transferMarket,player).salary);
  }
});
