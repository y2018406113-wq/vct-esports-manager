import {afterEach,expect,it} from 'vitest';
import {useCareerStore} from './useCareerStore';
import {normalizeCoachOffice} from './coachOffice';
import {expiringPlayers} from './contractRenewal';
import {SCOUT_FEE} from './youthAcademy';
import {withReceiptBalances} from './clubFinance';
import {reportKey} from './matchReports';
import {academyTeamId} from './academyChallengers';
import {nextChallengersFixture,validChallengersState} from './challengers';
import {MatchSimulator} from '../engine/SimulationLoop';
import {simulateSingleMapScore} from './tournamentEngine';

const get=useCareerStore.getState;
afterEach(()=>get().resetStore());

it('只在新档主动展示三步引导，跳过后重载不重启',()=>{
  expect(normalizeCoachOffice({guide:0}).inlineGuide).toBeUndefined();
  get().startNewCareer('edg','guide');
  expect(get().coachOffice).toMatchObject({inlineGuide:true,guide:0});
  get().setSecretary('step');
  expect(normalizeCoachOffice(get().coachOffice).guide).toBe(1);
  get().setSecretary('skip');
  expect(normalizeCoachOffice(get().coachOffice).guide).toBe(3);
  const s=get();
  expect(expiringPlayers(s,s.teams.edg!).map(p=>p.handle)).toEqual(expect.arrayContaining(['Jieni7','yosemite']));
  expect(get().transferMarket).toBe(s.transferMarket);
});

it('球探只扣一笔，重复派遣不产生新流水，旧档不回填余额',()=>{
  get().startNewCareer('edg','scout');
  const before=get().clubFinance;
  const action={kind:'scout',region:'CN'} as const;
  expect(get().academyAction(action).ok).toBe(true);
  const after=get().clubFinance;
  expect(after.ledger.at(-1)).toMatchObject({balanceBefore:before.balance,amount:-SCOUT_FEE});
  expect(after.balance).toBe(before.balance-SCOUT_FEE);
  expect(get().academyAction(action).ok).toBe(false);
  expect(get().clubFinance).toEqual(after);
  expect(before.ledger[0]?.balanceBefore).toBeUndefined();
  let f=after;
  for(let i=0;i<70;i++){
    const row={...before.ledger[0]!,id:String(i),amount:1};
    f=withReceiptBalances(f,{...f,ledger:[...f.ledger,row],balance:f.balance+1});
  }
  expect(f.ledger.filter(row=>row.balanceBefore!==undefined)).toHaveLength(64);
  expect(f.ledger).toHaveLength(after.ledger.length+70);
});

it('非决赛快算只记一次真实奖金、积分和士气，读战报不结算',()=>{
  get().startNewCareer('edg','report');
  const s=get(),match=s.getNextUserMatch()!;
  const points=()=>get().getChampionshipPointsBoard('CN').find(r=>r.teamId==='edg')!.totalPoints;
  const before=points();
  expect(get().simulateMatch(match.id)).toBeTruthy();
  const after=get(),receipt=after.matchReports[reportKey(s.seasonYear,match.id)]!.settlement!;
  expect(receipt.prize).toBe(after.clubFinance.prizeMoneyEarned-s.clubFinance.prizeMoneyEarned);
  expect(receipt.points).toBe(points()-before);
  for(const p of s.teams.edg!.roster){
    expect(receipt.morale.find(([name])=>name===p.handle)?.[1])
      .toBeCloseTo(after.clubhouse.players[p.id]!.morale-s.clubhouse.players[p.id]!.morale);
  }
  expect(after.simulateMatch(match.id)).toBeNull();
  expect(get().clubFinance).toBe(after.clubFinance);
});

it('二队全程快算终局可确认且不会重复结算',()=>{
  get().startNewCareer('xlg','academy-score');
  const next=nextChallengersFixture(get().challengers!,academyTeamId('xlg'))!;
  expect(get().prepareChallengersMatch(next.id).ok).toBe(true);
  const {fixture,teamA,teamB,scope,mapPool,controlledSide}=get().activeChallengersMatch!;
  const sim=new MatchSimulator({matchId:fixture.id,bestOf:fixture.bestOf,teamA,teamB,controlledSide,
    buyPhaseDurationSec:0,roundEndDurationSec:.1,mapOrder:mapPool.slice(0,fixture.bestOf),
    scoreOnlyMap:(map,side,rng)=>simulateSingleMapScore(teamA,teamB,map,rng,false,{forceStartingAttackSide:side,reportSeed:fixture.id})});
  for(let i=0;i<fixture.bestOf&&sim.getSnapshot().phase!=='MATCH_END';i++)expect(sim.quickSettleMap(i)).toBe(true);
  const live=sim.exportSessionState(true)!;
  get().saveChallengersCheckpoint(scope,live);
  expect(get().confirmChallengersResult(scope,live.mapScoreRecords)).toBe(true);
  expect(validChallengersState(get().challengers)).toBe(true);
  const report=get().challengers!.regions.CN.reports[fixture.id]!;
  expect(report.players).toHaveLength(10);
  expect(report.maps[0]?.[3]).toBe('quick');
  expect(report.maps.at(-1)?.[3]).toBe('quick');
  const f=get().clubFinance;
  expect(get().confirmChallengersResult(scope,live.mapScoreRecords)).toBe(false);
  expect(get().clubFinance).toBe(f);
});
