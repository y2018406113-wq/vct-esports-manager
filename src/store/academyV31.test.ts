import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONTRACTED_PLAYERS_2026, FREE_AGENTS_2026, TEAMS_BY_ID, computeLegacyPlayerRating } from '../data/teams2026';
import { calibrateOpeningProspect, PROSPECT_2026_CAPS } from '../data/prospectCalibration';
import type { CareerState } from './useCareerStore';
import type { MatchReport, Player } from '../types';
import { createSnapshotFromState, useCareerStore } from './useCareerStore';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { academyAfterSeries, academyMentor, isYouth, manageAcademy } from './youthAcademy';
import { ageStage, profile, settleDevelopment } from './playerDevelopment';
import { playerKey } from './playerRegions';
import { defaultContract, homegrownWage } from './transferEngine';
import { SECOND_TEAM_GAMES, TRAINING_FEE, secondTeamAnnualTarget } from './secondTeam';
import { completeAiRosters } from './leagueTransfers';

const get=useCareerStore.getState;
afterEach(()=>{ vi.restoreAllMocks();get().resetStore(); });
const league=[...CONTRACTED_PLAYERS_2026,...FREE_AGENTS_2026];

describe('V3.1 playable youth audit and separate 2nd team',()=>{
  it('reviews all 245 against the actual age/POT calculation and preserves the historical reference',()=>{
    expect(league).toHaveLength(245);
    const flagged=league.filter(p=>{
      const {age,potential}=profile(p,2026);
      return age<=19 && (p.rating>=88 || potential>=97);
    }).map(p=>p.id).sort();
    expect(flagged).toEqual(Object.keys(PROSPECT_2026_CAPS).sort());
    for(const p of league) {
      const q=calibrateOpeningProspect(p,2026);
      if(!flagged.includes(p.id)){ expect(q).toBe(p);continue; }
      const life=profile(q,2026);
      expect(q).toMatchObject({id:p.id,role:p.role,agentPool:p.agentPool,traits:p.traits,nationality:p.nationality});
      expect(q.rating).toBeLessThan(88);expect(life.potential).toBeLessThan(97);
    }
    const reference=TEAMS_BY_ID.vit!.roster.find(p=>p.handle==='Sayonara')!;
    expect(reference.rating).toBe(96);
    get().startNewCareer('vit','qa-v31-audit-vitality');
    const playable=get().teams.vit!.roster.find(p=>p.id===reference.id)!;
    expect(playable).toMatchObject({rating:84,iglCalling:75,iglReading:76});
    expect(profile(playable,2026)).toMatchObject({age:18,potential:94});
    expect(ageStage(26)).toBe('巅峰期');expect(ageStage(27)).toBe('衰退期');
  });

  it('upgrades the default opening career entry without erasing player edits or writing on load',async()=>{
    const slot='qa-v31-legacy-opening';
    get().startNewCareer('vit',slot);
    const control=createSnapshotFromState(get())!;
    const base=TEAMS_BY_ID.vit!.roster.find(p=>p.handle==='Sayonara')!;
    const update=(row:Player) => ({
      ...control, teams:{...control.teams,vit:{...control.teams.vit!,roster:control.teams.vit!.roster.map(p=>p.id===row.id?row:p)}},
    });
    await saveCareerSnapshot(update(base));
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().teams.vit!.roster.find(p=>p.id===base.id)?.rating).toBe(84);
    expect((await loadCareerSnapshot(slot))!.teams.vit!.roster.find(p=>p.id===base.id)?.rating).toBe(96);
    await saveCareerSnapshot(update({...base,aim:99}));
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().teams.vit!.roster.find(p=>p.id===base.id)).toMatchObject({rating:96,aim:99});
  });

  function candidates(state:CareerState, n=420) {
    return Array.from({length:n},(_,serial)=>
      manageAcademy({...state,careerId:'v31-fixed-odds',youthAcademy:{...state.youthAcademy,serial}},
        {kind:'scout',region:'CN'}).patch!.youthAcademy!.players.at(-1)!);
  }
  it('scouts reproducible rare 74–78 OVR sharpshooters without flattening normal prospects',()=>{
    get().startNewCareer('xlg','qa-v31-scout');
    const sample=candidates(get()),rare=sample.filter(p=>p.youth.prodigy);
    expect(rare.length/sample.length).toBeGreaterThan(.045);
    expect(rare.length/sample.length).toBeLessThan(.125);
    expect(sample).toEqual(candidates(get()));
    for(const p of rare) {
      expect(p.aim).toBeGreaterThanOrEqual(86); expect(p.aim).toBeLessThanOrEqual(93);
      for(const v of [p.gameSense,p.clutch,p.utility]) {expect(v).toBeGreaterThanOrEqual(58);expect(v).toBeLessThanOrEqual(68);}
      expect(p.rating).toBe(computeLegacyPlayerRating(p));
      expect(p.rating).toBeGreaterThanOrEqual(74);expect(p.rating).toBeLessThanOrEqual(78);
      expect(p.youth.potential).toBeGreaterThanOrEqual(89);
    }
    console.info('V3.1 prodigies: ' + rare.length + '/' + sample.length);
  });

  it('ages a paying prospect through a deterministic secondary season, accounts once, and leaves first-team stats alone',async()=>{
    get().startNewCareer('xlg','qa-v31-secondary');
    const state=get(),scouted=candidates(state,80).find(p=>p.youth.prodigy)!;
    expect(scouted).toBeDefined();
    const club=state.teams.xlg!;
    const mentor:Player={...club.roster[0]!,id:'fixture-academy-mentor',role:scouted.role,
      development:{birthYear:1996,potential:90,simulatedAge:false}};
    const testClub={...club,roster:[mentor,...club.roster.slice(1)]};
    useCareerStore.setState({teams:{...state.teams,xlg:testClub},
      youthAcademy:{...state.youthAcademy,serial:80,players:[scouted]}});
    expect(academyMentor(testClub,scouted,2026)).toBeDefined();
    expect(get().academyAction({kind:'secondTeam',id:scouted.id}).ok).toBe(true);
    const balance=get().clubFinance.balance;
    expect(get().academyAction({kind:'specialize',id:scouted.id,focus:'reads'}).ok).toBe(true);
    expect(get().academyAction({kind:'specialize',id:scouted.id,focus:'reads'}).ok).toBe(false);
    expect(get().clubFinance.balance).toBe(balance-TRAINING_FEE);
    expect(get().clubFinance.ledger.at(-1)).toMatchObject({category:'SCRIM',amount:-TRAINING_FEE});
    const scheduleBefore=get().matchReports;
    const ready=get(), key=playerKey(scouted);
    function play(i:number,s:CareerState) {
      const report={year:2026,id:'round-'+i,teamA:testClub,teamB:state.teams.edg!,score:[2,1],maps:[],players:[]} satisfies MatchReport;
      return {...s,...academyAfterSeries(s,report,2026)};
    }
    const globalRandom=vi.spyOn(Math,'random');
    let final:CareerState=ready;
    for(let i=0;i<20;i++) final=play(i,final);
    const assignment=final.youthAcademy.secondTeam![key]!;
    expect(assignment).toMatchObject({mentored:SECOND_TEAM_GAMES,focus:'reads',active:true});
    expect(assignment.fixtures).toHaveLength(SECOND_TEAM_GAMES);
    expect(play(0,final).youthAcademy.secondTeam![key]).toEqual(assignment);
    expect(final.matchReports).toBe(scheduleBefore);
    expect(final.teams.xlg!.roster.map(p=>p.id)).toEqual(testClub.roster.map(p=>p.id));
    expect(final.teams.xlg!.roster.some(p=>p.id===scouted.id)).toBe(false);
    const newSeason=settleDevelopment(final);
    expect(settleDevelopment(final)).toEqual(newSeason);
    expect(globalRandom).not.toHaveBeenCalled();
    const row=newSeason.seasonReview.players.find(p=>p.id===scouted.id)!;
    expect(row.played).toBe(0);expect(row.secondary?.played).toBe(16);
    expect(row.after.rating-row.before.rating).toBeGreaterThanOrEqual(4);
    expect(row.after.rating-row.before.rating).toBeLessThanOrEqual(8);
    expect(row.after.gameSense-row.before.gameSense).toBeGreaterThan(row.after.aim-row.before.aim);
    expect(row.after.rating).toBeLessThanOrEqual(row.potential);
    expect(newSeason.youthAcademy.secondTeam).toBeUndefined();
    expect(secondTeamAnnualTarget(assignment,row.potential-2,row.potential)).toBe(row.potential);
    // Open the same serialized test slot: package keeps the secondary record before annual settlement.
    useCareerStore.setState(() => final);
    await get().saveCurrentCareer();get().returnToLobby();
    expect(await get().loadCareerFromSlot('qa-v31-secondary')).toBe(true);
    expect(get().youthAcademy.secondTeam![key]).toEqual(assignment);
    expect(isYouth(get().youthAcademy.players[0]!)).toBe(true);
    expect(homegrownWage(scouted)).toBe(true);
    expect(homegrownWage({...scouted,teamId:'other-team'})).toBe(false);
    expect(defaultContract(scouted,false).salary).toBeLessThan(defaultContract({...scouted,teamId:'other-team'},false).salary);
    console.info('V3.1 youth lifecycle',row.before.rating,row.after.rating,'POT',row.potential,'secondary',row.secondary);
  });

  it('fills missing tactical roles first instead of adding a third duelist from the bench',()=>{
    get().startNewCareer('xlg','qa-v31-role-fit');
    const s=get(), club=s.teams.edg!, sample={...club.roster[0]!,nationality:'CN',residencyRegion:'CN' as const};
    const existing=[
      {...sample,id:'qa-seat1',role:'Duelist' as const},{...sample,id:'qa-seat2',role:'Duelist' as const},
      {...sample,id:'qa-seat3',role:'Initiator' as const},
    ];
    const subs=[{...sample,id:'qa-bench-1',role:'Duelist' as const,rating:98}];
    const retain={...club,roster:existing,reserves:subs};
    const next=completeAiRosters({...s,teams:{...s.teams,[club.id]:retain},freeAgents:[]}).teams![club.id]!;
    expect(next.roster).toHaveLength(5);
    expect(next.roster.map(p=>p.role).sort()).toEqual(['Controller','Duelist','Duelist','Initiator','Sentinel']);
    expect(next.reserves!.map(p=>p.id)).toEqual(['qa-bench-1']);
  });
});
