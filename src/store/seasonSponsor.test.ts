import { afterEach, describe, expect, it } from 'vitest';
import type { ChampionsTournamentState, ClubFinanceState, ScheduleMatch } from '../types';
import { CASH_RESERVE, settleClubFinance } from './clubFinance';
import { canSignSponsor, currentSponsor, sponsorGoalMet, sponsorReputation, sponsorResult, SPONSORS } from './seasonSponsor';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';
import { starInterest } from './transferEngine';
import { createSnapshotFromState, type CareerState, useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
const ledgerTotal = (f: ClubFinanceState) => f.ledger.reduce((n,r)=>n+r.amount,0);
const final: ScheduleMatch = {
  id:'global-final', stage:'CHAMPIONS_PLAYOFFS', bracketSlot:'GF', region:'CN', round:6,
  teamAId:'prx', teamBId:'edg', winnerId:'prx', loserId:'edg', status:'COMPLETED', bestOf:5,
  teamAMapsWon:3, teamBMapsWon:1, mapResults:[],
};
const champs: ChampionsTournamentState = {
  qualifiers:[], gslGroups:{A:[],B:[],C:[],D:[]}, gslMatches:[], playoffMatches:[final], championTeamId:'prx',
};
function close(s: CareerState) {
  return settleClubFinance({...s,phase:'CHAMPIONS_SHANGHAI'}, {...s,phase:'COMPLETED'},s.championsShanghai!.playoffMatches[0]!);
}
afterEach(()=>get().resetStore());

describe('annual sponsor contracts',()=>{
  it.each(SPONSORS)('$style signs once and pays exactly the listed bonus OR penalty, not prize money',p=>{
    get().startNewCareer('xlg');
    const initial=get();
    expect(initial.signSponsor(p.id)).toBe(true);
    const signed=get();
    expect(signed.clubFinance.balance-initial.clubFinance.balance).toBe(p.base);
    expect(signed.clubFinance.ledger.at(-1)).toMatchObject({kind:'sponsorBase',amount:p.base,seasonYear:2026});
    expect(signed.signSponsor('balanced')).toBe(false);
    expect(get()).toBe(signed);
    const missed={...signed,championsShanghai:champs};
    const achieved:CareerState={
      ...missed,
      stage2Playoffs:{CN:[{...final,id:'fourth',stage:'STAGE_PLAYOFFS',bracketSlot:'LB_SF',
        teamAId:'edg',winnerId:'edg',teamBId:'xlg',loserId:'xlg'}],Pacific:[],EMEA:[],Americas:[]},
      championsShanghai:{...champs,championTeamId:'xlg',playoffMatches:[{...final,teamAId:'xlg',winnerId:'xlg'}],qualifiers:[
        {teamId:'xlg',seed:4,method:'CHAMPIONSHIP_POINTS',totalPoints:10,region:'CN'},
      ]},
    };
    for (const s of [achieved,missed]) {
      const success=s===achieved;
      const baseline=close({...s,clubFinance:initial.clubFinance});
      const settled=close(s);
      const delta=success?p.bonus:-p.penalty;
      expect(settled.balance-baseline.balance).toBe(p.base+delta);
      expect(settled.prizeMoneyEarned).toBe(baseline.prizeMoneyEarned);
      expect(settled.balance).toBe(ledgerTotal(settled));
      const after={...s,clubFinance:settled};
      expect(sponsorReputation({...after,phase:'COMPLETED'})).toBe(success?2:-3);
      expect(sponsorReputation({...after,seasonYear:2029})).toBe(success?2:-3);
      expect(sponsorReputation({...after,seasonYear:2030})).toBe(0);
      expect(sponsorReputation({...after,seasonYear:2027,userTeamId:'edg'})).toBe(0);
      const next={...initial,seasonYear:2027};
      const star=initial.teams.prx!.roster.find(p=>p.handle==='Primmie')!;
      const interest=(clubFinance:ClubFinanceState)=>starInterest({...next,clubFinance},star,next.teams.xlg!)!.score;
      expect(interest(settled)-interest(baseline)).toBe(success?2:-3);
      expect(sponsorResult(after)).toMatchObject({category:'SPONSOR',kind:success?'sponsorBonus':'sponsorPenalty',
        amount:delta,matchId:final.id});
      expect(close(after)).toBe(settled);
    }
  });

  it('does not sign after kickoff, fabricate a result for a legacy career, or take the emergency reserve',()=>{
    get().startNewCareer('xlg');
    const s=get();
    const legacy: CareerState={...s,championsShanghai:champs,kickoffBrackets:{...s.kickoffBrackets!,
      CN:[{...final,stage:'KICKOFF',teamAId:'xlg',winnerId:'xlg'}]}};
    expect(canSignSponsor(legacy)).toBe(false);
    expect(sponsorResult({...legacy,clubFinance:close(legacy)})).toBeUndefined();
    expect(s.signSponsor('title')).toBe(true);
    const f=get().clubFinance;
    const result=close({...legacy,clubFinance:{...f,weeklyUpkeep:10_000_000,balance:0,ledger:[...f.ledger,
      {id:'spent',amount:-f.balance,category:'TRANSFER',date:'2026-01-01',note:'预算用尽'}]}});
    expect(result.balance).toBe(CASH_RESERVE);
    expect(result.balance).toBe(ledgerTotal(result));
    expect(result.ledger.at(-1)).toMatchObject({kind:'sponsorPenalty',amount:0,note:expect.stringContaining('减免')});
    expect(sponsorReputation({...legacy,seasonYear:2027,clubFinance:result})).toBe(-3);
  });

  it('carries real EDG receipts through the 2024 calendar, JSON, refresh and a fresh 2025 offer',{timeout:30000},async()=>{
    const slot='hist-2024:edg-partner';
    get().startNewCareer('hist-2024:edg',slot);
    expect(get().signSponsor('balanced')).toBe(true);
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(currentSponsor(get())?.id).toBe('balanced');
    expect(get().signSponsor('title')).toBe(false);
    for (let i=0;i<12 && get().phase!=='COMPLETED';i++) get().simulateCurrentStage();
    const finished=get();
    expect(finished.phase).toBe('COMPLETED');
    const qualified=finished.championsShanghai!.qualifiers.some(q=>q.teamId===finished.userTeamId);
    expect(sponsorGoalMet(finished,'balanced')).toBe(qualified);
    expect(sponsorResult(finished)?.amount).toBe(qualified?48000:-15000);
    expect(finished.clubFinance.balance).toBe(ledgerTotal(finished.clubFinance));
    const restored=await parseSaveTransfer(await exportSaveJson(createSnapshotFromState(finished)!));
    expect(restored.clubFinance).toEqual(finished.clubFinance);
    expect(finished.openDynastyOffseason()).toBe(true);
    expect(currentSponsor(get())).toBeUndefined();
    expect(sponsorReputation(get())).toBe(qualified?2:-3);
    expect(get().signSponsor('steady')).toBe(true);
    expect(get().completeDynastyOffseason()).toBe(true);
    expect(get().signSponsor('title')).toBe(false);
    expect(get().clubFinance.ledger.filter(r=>r.kind==='sponsorBase').map(r=>r.seasonYear)).toEqual([2024,2025]);
  });
});
