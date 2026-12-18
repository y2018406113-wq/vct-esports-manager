import { afterEach, expect, it } from 'vitest';
import { CASH_RESERVE, runningCosts, settleClubFinance, vctPayroll } from './clubFinance';
import { championRenewalPremium, renewalQuote } from './contractRenewal';
import { playerKey } from './playerRegions';
import { useCareerStore } from './useCareerStore';
import type { ScheduleMatch } from '../types';

const get=useCareerStore.getState;
afterEach(()=>get().resetStore());

it('charges graduated VCT tax on registered payroll (including prepaid wages) with exact once-only ledger settlement',()=>{
  get().startNewCareer('xlg','luxury-tax');
  const s=get(), club=s.teams.xlg!, contracts={...s.transferMarket.contracts};
  for(const p of club.roster) contracts[playerKey(p)]={...contracts[playerKey(p)]!,salary:50_000,prepaidThrough:s.seasonYear};
  const previous={...s,phase:'KICKOFF' as const,careerDifficulty:'standard' as const,
    transferMarket:{...s.transferMarket,contracts}};
  const next={...previous,phase:'MASTERS_SANTIAGO' as const};
  expect(vctPayroll(next,club.id)).toMatchObject({payroll:250_000,cap:180_000,excess:70_000,tax:47_500});
  expect(vctPayroll({...next,careerDifficulty:'hardcore'},club.id)?.tax).toBe(71_250);
  expect(vctPayroll({...next,careerDifficulty:'relaxed'},club.id)?.tax).toBe(0);
  const fixture:ScheduleMatch={id:'test-final',teamAId:'prx',teamBId:'drx',status:'COMPLETED',
    stage:'KICKOFF',bestOf:3,round:1,winnerId:'prx',loserId:'drx',teamAMapsWon:2,teamBMapsWon:0,mapResults:[]};
  const finance=settleClubFinance(previous,next,fixture);
  const row=finance.ledger.find(r=>r.kind==='luxuryTax');
  expect(row?.amount).toBe(-11_875);
  expect(finance.balance).toBe(finance.ledger.reduce((n,r)=>n+r.amount,0));
  expect(settleClubFinance(previous,{...next,clubFinance:finance},fixture)).toBe(finance);
  expect(runningCosts(previous,next,club.id,CASH_RESERVE)).toHaveLength(0);
});

it('exempts next-tier grassroots and relaxed maintenance without gating either season',()=>{
  expect(get().startGrassrootsCareer({region:'CN',name:'潮汐训练社',shortName:'TIDE',primaryColor:'#194073',secondaryColor:'#E4A54D'}).ok).toBe(true);
  const s=get(),club=s.teams[s.userTeamId!]!;
  expect(vctPayroll({...s,careerDifficulty:'hardcore'},club.id)).toBeUndefined();
  get().resetStore();
  get().startNewCareer('xlg','luxury-tax-elite');
  const state=get(), home=state.teams.xlg!, elite={...home,roster:home.roster.map(p=>({...p,rating:95}))};
  const rich={...state,teams:{...state.teams,xlg:elite}};
  expect(vctPayroll({...rich,careerDifficulty:'standard'},elite.id)?.elitePremium).toBeGreaterThan(0);
  expect(vctPayroll({...rich,careerDifficulty:'relaxed'},elite.id)?.elitePremium).toBe(0);
});

it('bills the bounded title premium only to verified winning players renewing with their winning club',()=>{
  get().startNewCareer('xlg','champion-renewal');
  const s=get(),club=s.teams.xlg!, [player,teammate]=club.roster;
  const key=playerKey(player!);
  const row={id:'masters',kind:'masters' as const,year:s.seasonYear,event:'大师赛',club,handle:player!.handle};
  const players={[key]:{id:key,handle:player!.handle,firstYear:s.seasonYear,matches:10,kills:100,lastClub:club,awards:[row]}};
  const base={...s,careerDifficulty:'standard' as const};
  const champion={...base,playerHonors:{version:1 as const,closedYears:[],players}};
  expect(championRenewalPremium(champion,club,player!)).toBe(15);
  expect(championRenewalPremium({...champion,careerDifficulty:'hardcore'},club,player!)).toBe(25);
  expect(championRenewalPremium({...champion,careerDifficulty:'relaxed'},club,player!)).toBe(0);
  expect(championRenewalPremium(champion,s.teams.edg!,player!)).toBe(0);
  expect(championRenewalPremium(champion,club,teammate!)).toBe(0);
  const offer=renewalQuote(champion,player!.id)!;
  expect(offer.floor).toBeGreaterThan(renewalQuote(base,player!.id)!.floor);
  expect(offer.notes.join(' ')).toContain('冠军身价溢价 +15%');
});
