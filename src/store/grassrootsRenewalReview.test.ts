
import {afterEach,expect,it} from 'vitest';
import {useCareerStore} from './useCareerStore';
import {academyStipend,isYouth,trainingCost} from './youthAcademy';
import {expiringAcademy,expiringGrassroots,renewalQuote} from './contractRenewal';
import {settleGrassrootsFinance} from './grassroots';
import {playerKey} from './playerRegions';

const get=useCareerStore.getState;
afterEach(()=>get().resetStore());

it('finishes two real non-promotion seasons, pays lower-league share once, and renews founding starters plus youth before rollover',async()=>{
 const result=get().startGrassrootsCareer({name:'叠浪竞技',shortName:'TIDE',region:'CN',primaryColor:'#39cbb5',secondaryColor:'#a5e5fa'});
 expect(result.ok).toBe(true);
 // Preserve the original non-promotion schedule fixture on the no-decay path.
 get().setCareerDifficulty('relaxed');
 const initial=get(),id=initial.userTeamId!, starters=initial.teams[id]!.roster;
 expect(starters.filter(isYouth).map(academyStipend)).toEqual([350,300]);
 const old=starters.find(isYouth)!;
 expect(academyStipend({...old,youth:{...old.youth,salary:4000}})).toBe(350);
 expect(trainingCost(initial.teams[id]!,initial.youthAcademy)).toBe(650);
 for(const year of [2026,2027]){
  expect(get().seasonYear).toBe(year);
  expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
  for(let i=0;i<23&&get().challengers!.regions.CN.phase!=='complete';i++) expect(get().advanceChallengersRound('CN').ok).toBe(true);
  const s=get(),team=s.teams[id]!;
  expect(s.challengers!.regions.CN.phase).toBe('complete');
  expect(s.challengers!.regions.CN.ascensionWinnerId).not.toBe(id);
  const expired=expiringGrassroots(s,team);
  const youth=expiringAcademy(s,team);
  expect(expired).toHaveLength(year===2026?0:5);
  expect(youth).toHaveLength(year===2026?1:2);
  for(const p of [...expired,...youth])expect(s.freeAgents.some(q=>playerKey(q)===playerKey(p))).toBe(false);
  expect(s.clubFinance.ledger.filter(e=>e.id==='challengers:'+year+':'+id+':share')).toHaveLength(1);
  expect(settleGrassrootsFinance(s)).toBe(s.clubFinance);
  let fee=0;
  for(const [group,players] of [['grassroots',expired],['academy',youth]] as const){
    if(!players.length)continue;
    const req=players.map(p=>{
      const q=renewalQuote(get(),p.id,1)!;
      expect(q.floor).toBeLessThan(10000);
      fee+=q.floor;
      return {playerId:p.id,quoteId:q.quoteId,salary:q.floor,years:1,promise:'starter' as const};
    });
    const accepted=await get().renewAcademyContracts(req,group);
    expect(accepted.ok,accepted.message).toBe(true);
  }
  expect(get().clubFinance.balance).toBe(s.clubFinance.balance-fee);
  expect(get().advanceGrassrootsSeason().ok).toBe(true);
  expect(get().grassroots?.tier).toBe('challengers');
  expect(get().teams[id]!.roster.map(playerKey)).toEqual(starters.map(playerKey));
  expect(get().youthAcademy.players).toHaveLength(youth.length);
  expect(get().clubFinance.ledger.filter(e=>e.id==='challengers:'+year+':'+id+':share')).toHaveLength(1);
 }
});
