import {afterEach,describe,expect,it} from 'vitest';
import type {ScheduleMatch} from '../types';
import {fundingLines,PRIZES,settleClubFinance,SHARES} from './clubFinance';
import {matchPoolForCareer,useCareerStore} from './useCareerStore';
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
    // Confirm a championship score on the actual historical fixture. A change
    // in the pool or AI roster can alter a simulated winner without changing payouts.
    const pool=matchPoolForCareer(before,game.id);
    expect(pool.kind).toBe('ready');
    if (pool.kind!=='ready') throw new Error('Missing confirmed Champions map pool');
    const rival=game.teamAId===owner?game.teamBId!:game.teamAId!;
    const finals=pool.maps.slice(0,4).map((mapId,i)=>{
      const winnerId=i===1?rival:owner, aWon=winnerId===game.teamAId, losing=[8,9,11,7][i]!;
      return {mapId,winnerId,mvpPlayerId:before.teams[winnerId]!.roster[0]!.id,
        teamAScore:aWon?13:losing,teamBScore:aWon?losing:13};
    });
    useCareerStore.setState({clubhouse:{...before.clubhouse,players:Object.fromEntries(
      before.teams[owner]!.roster.map(p=>[p.id,{...before.clubhouse.players[p.id]!,morale:0}]))}});
    const done=get().recordManualMatchResult(game.id,finals);
    for (const p of before.teams[owner]!.roster) expect(get().clubhouse.players[p.id]?.morale).toBeGreaterThanOrEqual(85);
    expect(done?.winnerId).toBe(owner);
    expect(done?.mapResults).toEqual(finals);
    const won=get(), newRows=won.clubFinance.ledger.slice(stage.length);
    expect(won.phase).toBe('COMPLETED');
    const receipt=won.matchReports[won.seasonYear+':'+game.id]?.settlement;
    expect(receipt?.prize).toBe(220000);
    expect(receipt?.morale.length).toBeGreaterThanOrEqual(5);
    let running=before.clubFinance.balance;
    for(const row of newRows){
      expect(row.balanceBefore).toBe(running);
      running+=row.amount;
    }
    expect(running).toBe(won.clubFinance.balance);
    expect(newRows.filter(r=>r.kind==='championsTitle')).toEqual([expect.objectContaining({matchId:game.id,amount:220000})]);
    expect(newRows.filter(r=>r.kind==='salary')).toHaveLength(1);
    expect(newRows.find(r=>r.kind==='salary')!.amount).toBeLessThan(0);
    expect(newRows.find(r=>r.kind==='leagueShare')).toMatchObject({amount:SHARES.yearLeague,matchId:game.id});
    expect(newRows.find(r=>r.kind==='sponsorShare')!.amount).toBeGreaterThan(SHARES.yearBase);
    expect(won.clubFinance.balance-before.clubFinance.balance).toBe(newRows.reduce((n,r)=>n+r.amount,0));
    expect(won.clubFinance.prizeMoneyEarned-before.clubFinance.prizeMoneyEarned).toBe(220000);
    expect(new Set(won.clubFinance.ledger.map(e=>e.id)).size).toBe(won.clubFinance.ledger.length);
    expect(get().simulateMatch(game.id)).toBeNull();
    expect(get().recordManualMatchResult(game.id,finals)).toBeNull();
    await get().saveCurrentCareer();
    const stored=await loadCareerSnapshot(slot);
    expect(stored?.clubFinance).toEqual(won.clubFinance);
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().clubFinance).toEqual(won.clubFinance);
    expect(get().openDynastyOffseason()).toBe(true);
    expect(get().clubFinance).toEqual(won.clubFinance);
  });

  it('settles both finalist prize tiers on the real seeded quick-simulation path', {timeout:40_000},()=>{
    startTestPrx('hist-2024:club-finance-quick-gf');
    upToFinal();
    const before=get(), game=pendingFinal()!, owner=before.userTeamId!;
    expect([game.teamAId,game.teamBId]).toContain(owner);
    const rival=game.teamAId===owner?game.teamBId!:game.teamAId!;
    const done=get().simulateMatch(game.id);
    expect(done?.status).toBe('COMPLETED');
    expect([owner,rival]).toContain(done?.winnerId);
    const after=get(), ownChampion=done!.winnerId===owner;
    expect(after.phase).toBe('COMPLETED');
    expect(after.matchReports[after.seasonYear+':'+game.id]?.settlement?.prize)
      .toBe(after.clubFinance.prizeMoneyEarned-before.clubFinance.prizeMoneyEarned);
    expect(after.championsShanghai?.championTeamId).toBe(done!.winnerId);
    const ownPrize=PRIZES.champions[ownChampion?0:1], rivalPrize=PRIZES.champions[ownChampion?1:0];
    const awarded=after.clubFinance.ledger.slice(before.clubFinance.ledger.length).filter(row=>row.category==='PRIZE');
    expect(awarded).toEqual([expect.objectContaining({matchId:game.id,amount:ownPrize,
      kind:ownChampion?'championsTitle':'placement'})]);
    expect(after.clubFinance.prizeMoneyEarned-before.clubFinance.prizeMoneyEarned).toBe(ownPrize);
    const oldAccount=before.teams[rival]!.aiClub!, newAccount=after.teams[rival]!.aiClub!;
    expect(newAccount.prize-oldAccount.prize).toBe(rivalPrize);
    expect(newAccount.played-oldAccount.played).toBe(1);
    expect(newAccount.wins-oldAccount.wins).toBe(Number(!ownChampion));
    expect(get().simulateMatch(game.id)).toBeNull();
    expect(get().teams[rival]!.aiClub).toBe(newAccount);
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
