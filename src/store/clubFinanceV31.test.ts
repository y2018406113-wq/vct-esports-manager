import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ChampionsTournamentState, ClubFinanceState, ScheduleMatch } from '../types';
import { CASH_RESERVE, PRIZES, settleClubFinance, settleHistoricalBoundary } from './clubFinance';
import { playerKey } from './playerRegions';
import { domesticTestRoster } from './residency.fixture';
import { contractOf, dealTerms, teamSales, transferBook } from './transferEngine';
import { type CareerState, useCareerStore } from './useCareerStore';

const get=useCareerStore.getState;
const kickoff=(s:CareerState)=>settleClubFinance({...s,phase:'KICKOFF'},{...s,phase:'MASTERS_SANTIAGO'},closing);
const fixture=(id:string,teamAId='xlg',teamBId='edg'):ScheduleMatch=>({
  id,teamAId,teamBId,status:'COMPLETED',stage:'STAGE_PLAYOFFS',region:'CN',bestOf:3,round:1,
  winnerId:teamAId,loserId:teamBId,teamAMapsWon:2,teamBMapsWon:0,mapResults:[],
});
const closing=fixture('other-region-final','prx','drx');
const bracket=(CN:ScheduleMatch[])=>({CN,Pacific:[],Americas:[],EMEA:[]});
const worlds=(playoffMatches:ScheduleMatch[]=[],gslMatches:ScheduleMatch[]=[]):ChampionsTournamentState=>({
  qualifiers:[],gslGroups:{A:[],B:[],C:[],D:[]},gslMatches,playoffMatches,championTeamId:'prx',
});
const sum=(f:ClubFinanceState)=>f.ledger.reduce((n,e)=>n+e.amount,0);
const wages=(f:ClubFinanceState)=>f.ledger.filter(e=>e.category==='SALARY').reduce((n,e)=>n-e.amount,0);
beforeEach(()=>{get().startNewCareer('xlg','v31-finance');});
afterEach(()=>get().resetStore());

describe('stage payroll and receipts',()=>{
  it('charges the registered team once in four instalments, including the bench and odd annual amounts',()=>{
    const initial=get(), first=initial.teams.xlg!, reserve={...initial.freeAgents[0]!,teamId:first.id};
    const home={...first,reserves:[reserve]};
    const book=transferBook({teams:{xlg:home},freeAgents:[]});
    book.contracts[playerKey(reserve)]!.salary=17003;
    let s:CareerState={...initial,teams:{...initial.teams,xlg:home},transferMarket:book,championsShanghai:worlds(),
      clubFinance:{...initial.clubFinance,weeklyUpkeep:28003}};
    const expected=teamSales(s,home).reduce((n,p)=>n+contractOf(book,p).salary,0);
    for (const [from,to] of [['KICKOFF','MASTERS_SANTIAGO'],['STAGE_1_PLAYOFFS','MASTERS_LONDON'],
      ['STAGE_2_PLAYOFFS','CHAMPIONS_SHANGHAI'],['CHAMPIONS_SHANGHAI','COMPLETED']] as const) {
      const previous={...s,phase:from}, next={...s,phase:to};
      const posted=settleClubFinance(previous,next,closing);
      const rows=posted.ledger.slice(s.clubFinance.ledger.length);
      expect(rows.map(r=>r.category)).toEqual(['SPONSOR','SPONSOR','SALARY','UPKEEP']);
      expect(rows.slice(-2).every(r=>r.amount<0)).toBe(true);
      expect(posted.balance).toBe(sum(posted));
      s={...next,clubFinance:structuredClone(posted)};
      expect(settleClubFinance(previous,s,closing)).toBe(s.clubFinance);
    }
    expect(wages(s.clubFinance)).toBe(expected);
    expect(s.clubFinance.ledger.filter(e=>e.category==='UPKEEP').reduce((n,e)=>n-e.amount,0)).toBe(28003);
    expect(s.clubFinance.prizeMoneyEarned).toBe(0);
  });

  it('retains the real paid-through term on reload, recognizes old full-term receipts, then resumes billing',async()=>{
    const s=get();
    useCareerStore.setState({teams:{...s.teams,xlg:domesticTestRoster(s.teams.xlg!)}});
    const target=get().freeAgents.find(p=>p.id==='fa-yay')!, key=playerKey(target);
    const terms=dealTerms(get(),target,'bench'), prior=wages(kickoff(get()));
    expect(get().negotiateTransfer({type:'start',kind:'free',targetId:target.id,seat:'bench',sellerId:null}).ok).toBe(true);
    expect(get().negotiateTransfer({type:'personal',id:get().transferMarket.talk!.id,...terms}).ok).toBe(true);
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot('v31-finance')).toBe(true);
    const signed=get(), last=signed.seasonYear+terms.years-1;
    expect(signed.transferMarket.contracts[key]!.prepaidThrough).toBe(last);
    expect(wages(kickoff(signed))).toBe(prior);
    const old=structuredClone(signed.transferMarket);
    delete old.contracts[key]!.prepaidThrough;
    const migrated=transferBook(signed,old);
    expect(migrated.contracts[key]!.prepaidThrough).toBe(last);
    expect(wages(kickoff({...signed,transferMarket:migrated,seasonYear:last}))).toBe(prior);
    expect(wages(kickoff({...signed,transferMarket:migrated,seasonYear:last+1}))).toBe(prior+terms.salary/4);
  });

  it('keeps an emergency reserve and reconciles every posted amount with invalid legacy amounts',()=>{
    const s=get(), book=structuredClone(s.transferMarket);
    for (const p of s.teams.xlg!.roster) book.contracts[playerKey(p)]!.salary=200000;
    book.contracts[playerKey(s.teams.xlg!.roster[0]!)]!.salary=NaN;
    const adjusted=kickoff({...s,transferMarket:book,
      clubFinance:{balance:NaN,weeklyUpkeep:NaN,prizeMoneyEarned:NaN,ledger:[]}});
    expect(adjusted.balance).toBe(CASH_RESERVE);
    expect(sum(adjusted)).toBe(adjusted.balance);
    expect(adjusted.prizeMoneyEarned).toBe(0);
    expect(adjusted.weeklyUpkeep).toBe(28000);
    expect(adjusted.ledger.slice(-2).every(e=>e.amount<0 && e.note.includes('减免'))).toBe(true);
  });

  it.each([1,2])('counts both playoff and regular wins once in stage %i, not byes or repeats, up to 8',stage=>{
    const win=fixture('po-win');
    const playoffs=bracket([win,win,fixture('po-win2'),{...fixture('bye'),teamBId:null},
      {...fixture('pending'),status:'PENDING'},fixture('loss','edg','xlg')]);
    for (const count of [2,7]) {
      const regular=Array.from({length:count},(_,i)=>({...fixture('reg'+i),stage:'REGULAR_SEASON' as const}));
      const s:CareerState=stage===1?{...get(),phase:'STAGE_1_PLAYOFFS',stage1Regular:regular,stage1Playoffs:playoffs}:
        {...get(),phase:'STAGE_2_PLAYOFFS',stage2Regular:regular,stage2Playoffs:playoffs};
      const f=settleClubFinance(s,{...s,phase:stage===1?'MASTERS_LONDON':'CHAMPIONS_SHANGHAI'},closing);
      expect(f.ledger.find(r=>r.kind==='sponsorShare')?.amount).toBe(8000+1250*Math.min(8,count+2));
    }
  });

  it('closes the historical action once, without re-awarding an old final',()=>{
    get().startNewCareer('hist-2024:edg','hist-2024:v31-legacy-stage');
    const gf={...fixture('previous-gf','hist-2024:edg','hist-2024:fpx'),bracketSlot:'GF' as const};
    const s:CareerState={...get(),phase:'STAGE_2_PLAYOFFS',stage2Playoffs:bracket([gf])};
    const f=settleHistoricalBoundary(s,'CHAMPIONS_SHANGHAI');
    expect(f.ledger.find(e=>e.kind==='sponsorShare')?.amount).toBe(8000+1250+5500);
    expect(f.prizeMoneyEarned).toBe(0);
    expect(wages(f)).toBeGreaterThan(0);
    expect(settleHistoricalBoundary({...s,clubFinance:f},'CHAMPIONS_SHANGHAI')).toBe(f);
  });

  it('awards seventh/eighth exactly once to lower-round-one Champions losers only',()=>{
    const s=get();
    for (const bracketSlot of ['LB_R1_1','LB_R1_2'] as const) {
      const m:ScheduleMatch={...fixture(bracketSlot,'edg','xlg'),stage:'CHAMPIONS_PLAYOFFS',
        tournamentId:'CHAMPIONS_SHANGHAI',bracketSlot};
      const playoff={...s,championsShanghai:worlds([m])};
      const posted=settleClubFinance(s,playoff,m);
      expect(posted.ledger.at(-1)).toMatchObject({kind:'placement',amount:8000,matchId:m.id});
      expect(posted.balance-s.clubFinance.balance).toBe(PRIZES.champions[5]);
      expect(settleClubFinance(s,{...playoff,clubFinance:posted},m)).toBe(posted);
      expect(settleClubFinance(s,{...s,championsShanghai:worlds([],[m])},{...m,stage:'CHAMPIONS_GSL'})).toBe(s.clubFinance);
      expect(settleClubFinance(s,playoff,{...m,winnerId:'xlg',loserId:'edg'})).toBe(s.clubFinance);
    }
  });
});
