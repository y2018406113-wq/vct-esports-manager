import { afterEach, expect, it } from 'vitest';
import type { ScheduleMatch } from '../types';
import { MIN_RESCUE_BALANCE, isSeasonRescue } from './financeCrisis';
import { CASH_RESERVE } from './clubFinance';
import { sponsorReputation, sponsorResult } from './seasonSponsor';
import { loadCareerSnapshot } from './storage';
import { useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
const set = useCareerStore.setState;
afterEach(() => get().resetStore());

it('settles a missed title bet into real debt, fills vacancies without fees, and opens the next season once', async () => {
  const slot='crisis-no-save-lock';
  get().startNewCareer('xlg',slot);
  expect(get().signSponsor('title')).toBe(true);
  const before=get(), f=before.clubFinance;
  const final: ScheduleMatch={id:'crisis-world-final',stage:'CHAMPIONS_PLAYOFFS',tournamentId:'CHAMPIONS_SHANGHAI',
    bracketSlot:'GF',round:1,bestOf:5,teamAId:'edg',teamBId:'prx',
    winnerId:null,loserId:null,status:'PENDING',teamAMapsWon:0,teamBMapsWon:0,mapResults:[]};
  set({phase:'CHAMPIONS_SHANGHAI',championsShanghai:{qualifiers:[],gslGroups:{A:[],B:[],C:[],D:[]},
    gslMatches:[],playoffMatches:[final],championTeamId:null},
    clubFinance:{...f,balance:0,weeklyUpkeep:10_000_000,ledger:[...f.ledger,
      {id:'spent-starting-cash',date:'2026-11-30',category:'TRANSFER',kind:'purchase',amount:-f.balance,note:'已花完可用预算'}]}});
  expect(get().simulateMatch(final.id,()=>.42)?.status).toBe('COMPLETED');
  const crisis=get();
  expect(crisis.phase).toBe('COMPLETED');
  expect(crisis.clubFinance.balance).toBe(CASH_RESERVE-35000);
  expect(sponsorResult(crisis)).toMatchObject({kind:'sponsorPenalty',amount:-35000});
  expect(crisis.clubFinance.ledger.reduce((sum,row)=>sum+row.amount,0)).toBe(crisis.clubFinance.balance);
  const target=crisis.teams.prx!.roster[0]!;
  expect(crisis.negotiateTransfer({type:'start',kind:'cash',sellerId:target.teamId,targetId:target.id})
    .ok).toBe(false);

  // A simultaneous vacancy must not block rollover even when no affordable deal has been signed.
  const home=crisis.teams.xlg!;
  const exiting=home.roster.at(-1)!;
  set({playoffsBracket:[],teams:{...crisis.teams,xlg:{...home,roster:home.roster.slice(0,4),reserves:[]}},
    transferMarket:{...get().transferMarket,rosterFormat:'flexible-v1'},
    freeAgents:[...get().freeAgents,{...exiting,teamId:'free-agent'}]});
  expect(get().teams.xlg!.roster).toHaveLength(4);
  await get().saveCurrentCareer();
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
  expect(get().clubFinance.balance).toBe(crisis.clubFinance.balance);
  expect(get().phase).toBe('COMPLETED');
  get().startNextSeason();
  const recovered=get();
  expect(recovered.seasonYear).toBe(2027);
  expect(recovered.teams.xlg!.roster).toHaveLength(5);
  expect(recovered.teams.xlg!.roster.some(p=>p.emergencyCallUp)).toBe(true);
  expect(recovered.clubFinance.balance).toBe(MIN_RESCUE_BALANCE);
  expect(recovered.clubFinance.ledger.filter(row=>row.kind==='crisisRescue')).toEqual([
    expect.objectContaining({seasonYear:2027,amount:MIN_RESCUE_BALANCE-crisis.clubFinance.balance}),
  ]);
  expect(isSeasonRescue(recovered.clubFinance,2027,'xlg')).toBe(true);
  expect(sponsorReputation(recovered)).toBe(-7);
  expect(recovered.signSponsor('balanced')).toBe(false);
  expect(recovered.signSponsor('title')).toBe(false);
  expect(recovered.signSponsor('steady')).toBe(true);
  const kickoff=get().getNextUserMatch();
  if (!kickoff) get().simulateCurrentRound(()=>.42); // bye at the first draw
  expect(get().simulateNextUserMatch(()=>.42)?.status).toBe('COMPLETED');
  await get().saveCurrentCareer();
  expect((await loadCareerSnapshot(slot))?.clubFinance.ledger.filter(row=>row.kind==='crisisRescue')).toHaveLength(1);
});
