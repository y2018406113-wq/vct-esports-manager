import {afterEach,describe,expect,it} from 'vitest';
import type {ScheduleMatch} from '../types';
import {fundingLines,PRIZES,settleClubFinance,SHARES} from './clubFinance';
import {useCareerStore} from './useCareerStore';
import {loadCareerSnapshot,saveCareerSnapshot} from './storage';

const get=useCareerStore.getState;
afterEach(()=>get().resetStore());
const final=()=>get().championsShanghai?.playoffMatches.find(m=>m.bracketSlot==='GF');
const pendingFinal=()=>{const m=final();return m?.status==='PENDING'&&m.teamAId&&m.teamBId?m:null;};
const today='2026-12-15T00:00:00.000Z';

function startTestPrx(slot:string) {
  get().startNewCareer('hist-2024:prx',slot);
  const s=get(), outgoing=s.teams[s.userTeamId!]!.roster.find(p=>p.handle==='Jinggg')!;
  const result=s.registerCustomPlayer({draft:{handle:'FinancePilot',age:25,nationality:'新加坡',originRegion:'Pacific',
    role:'Duelist',agentPool:['jett'],traits:['entry_aggro'],aim:99,gameSense:99,clutch:99,utility:99,composure:99,leadership:99}},
  {kind:'starter',outgoingId:outgoing.id});
  if (!result.ok) throw Error(result.reason);
}
function untilWorlds() {
  for(let steps=0; steps<12 && get().phase!=='CHAMPIONS_SHANGHAI'; steps++) get().simulateCurrentStage();
  expect(get().phase).toBe('CHAMPIONS_SHANGHAI');
}
function upToFinal() {
  untilWorlds();
  for(let steps=0; steps<14 && !pendingFinal(); steps++) {
    expect(get().simulateCurrentRound().length).toBeGreaterThan(0);
  }
  expect(pendingFinal()).toBeTruthy();
}

describe('career club prize and income settlement',()=>{
  it('posts regular wins, immediate knockout places and distinct winners once, never aggrandizes an already finished match',()=>{
    get().startNewCareer('xlg','test-payout-keys');
    const s=get(), owner=s.userTeamId!, before=s.clubFinance;
    const sample:ScheduleMatch={id:'example-win',stage:'REGULAR_SEASON',tournamentId:'STAGE_1_REGULAR',region:'CN',
      round:2,bestOf:3, teamAId:'edg',teamBId:owner,status:'COMPLETED',teamAMapsWon:0,teamBMapsWon:2,
      winnerId:owner,mapResults:[],completedAt:today};
    const regular=settleClubFinance(s,s,sample);
    expect(regular.balance).toBe(before.balance+PRIZES.regular);
    expect(regular.prizeMoneyEarned).toBe(PRIZES.regular);
    expect(settleClubFinance(s,{...s,clubFinance:regular},sample)).toBe(regular);
    expect(settleClubFinance(s,s,{...sample,status:'PENDING'})).toBe(before);
    expect(settleClubFinance(s,s,{...sample,winnerId:'edg'})).toBe(before);

    const fourth:ScheduleMatch={...sample,id:'regional-fourth',bracketSlot:'LB_SF',stage:'STAGE_PLAYOFFS',
      tournamentId:'STAGE_1_PLAYOFFS',teamAMapsWon:2,teamBMapsWon:1,winnerId:'edg',loserId:owner};
    const bracket={CN:[fourth],Pacific:[],Americas:[],EMEA:[]};
    const result=settleClubFinance(s,{...s,stage1Playoffs:bracket},fourth);
    expect(result.balance).toBe(before.balance+PRIZES.regional[3]);
    expect(result.ledger.at(-1)).toMatchObject({kind:'placement',matchId:fourth.id,amount:PRIZES.regional[3]});
    const regional:ScheduleMatch={...fourth,id:'regional-gf',bracketSlot:'GF',winnerId:owner,loserId:'edg',
      teamAMapsWon:0,teamBMapsWon:3,bestOf:5};
    expect(settleClubFinance(s,{...s,stage1Playoffs:{...bracket,CN:[regional]}},regional).ledger.at(-1))
      .toMatchObject({kind:'regionalTitle',amount:PRIZES.regional[0]});
    expect(PRIZES.regional[0]).toBeLessThan(PRIZES.masters[0]);
    expect(PRIZES.masters[0]).toBeLessThan(PRIZES.champions[0]);
  });

  it('settles a real 2024 finale atomically: championship, stage/annual funding, simultaneous upkeep and reload', {timeout:40_000},async()=>{
    const slot='hist-2024:club-finance';
    startTestPrx(slot);
    expect(get().academyAction({kind:'scout',region:'Pacific'}).ok).toBe(true);
    upToFinal();
    const before=get(), game=pendingFinal()!, owner=before.userTeamId!;
    expect([game.teamAId,game.teamBId]).toContain(owner);
    const stage=before.clubFinance.ledger;
    expect(stage.filter(r=>r.kind==='leagueShare').map(r=>r.amount)).toEqual(Array(3).fill(SHARES.stageLeague));
    expect(stage.some(r=>r.kind==='regularWin')).toBe(true);
    expect(stage.some(r=>r.kind==='regionalTitle')).toBe(true);
    expect(stage.some(r=>r.kind==='mastersTitle')).toBe(true);
    const done=get().simulateMatch(game.id);
    expect(done?.winnerId).toBe(owner);
    const won=get(), newRows=won.clubFinance.ledger.slice(stage.length);
    expect(won.phase).toBe('COMPLETED');
    expect(newRows.filter(r=>r.kind==='championsTitle')).toEqual([expect.objectContaining({matchId:game.id,amount:220000})]);
    expect(newRows.filter(r=>r.kind==='salary')).toHaveLength(1);
    expect(newRows.find(r=>r.kind==='salary')!.amount).toBeLessThan(0);
    expect(newRows.find(r=>r.kind==='leagueShare')).toMatchObject({amount:SHARES.yearLeague,matchId:game.id});
    expect(newRows.find(r=>r.kind==='sponsorShare')!.amount).toBeGreaterThan(SHARES.yearBase);
    expect(won.clubFinance.balance-before.clubFinance.balance).toBe(newRows.reduce((n,r)=>n+r.amount,0));
    expect(won.clubFinance.prizeMoneyEarned-before.clubFinance.prizeMoneyEarned).toBe(220000);
    expect(new Set(won.clubFinance.ledger.map(e=>e.id)).size).toBe(won.clubFinance.ledger.length);
    expect(get().simulateMatch(game.id)).toBeNull();
    await get().saveCurrentCareer();
    const stored=await loadCareerSnapshot(slot);
    expect(stored?.clubFinance).toEqual(won.clubFinance);
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().clubFinance).toEqual(won.clubFinance);
    expect(get().openDynastyOffseason()).toBe(true);
    expect(get().clubFinance).toEqual(won.clubFinance);
  });

  it('keeps old 2024 EDG balances and archives rather than inventing prizes on upgrade; a weaker club still earns fixed shares', {timeout:35_000},async()=>{
    const slot='hist-2024:old-edg-finance';
    get().startNewCareer('hist-2024:edg',slot);
    const opening=get().clubFinance;
    for(let i=0;i<12 && get().phase!=='COMPLETED';i++) get().simulateCurrentStage();
    const complete=get();
    expect(complete.phase).toBe('COMPLETED');
    expect(complete.clubFinance.ledger.filter(r=>r.kind==='leagueShare').map(r=>r.amount))
      .toEqual([SHARES.stageLeague,SHARES.stageLeague,SHARES.stageLeague,SHARES.yearLeague]);
    await get().saveCurrentCareer();
    const old=(await loadCareerSnapshot(slot))!;
    const oldFinance={...opening,balance:opening.balance-7654,ledger:[...opening.ledger,
      {id:'old-transfer',date:today,category:'TRANSFER' as const,amount:-7654,note:'旧签约一次性结算，未分列薪资'}]};
    await saveCareerSnapshot({...old,clubFinance:oldFinance});
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().clubFinance).toEqual(oldFinance);
    expect(get().championshipHistory).toEqual(old.championshipHistory);
    expect(get().playerHonors).toEqual(old.playerHonors);
    expect(fundingLines(oldFinance.ledger.at(-1)!)).toEqual([]);
    get().startNextSeason();
    expect(get().clubFinance).toEqual(oldFinance);
  });
});
