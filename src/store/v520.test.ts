import { afterEach, expect, it, vi } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { COACH_MARKET } from '../engine/HeadCoach';
import { MatchSimulator } from '../engine/SimulationLoop';
import { TacticalAI } from '../engine/TacticalAI';
import { computeIglTeamCombatBonus, computeTournamentIglRoundEdge, getTeamIglStats } from '../engine/IglModifiers';
import { decodeReview, encodeReviewRound } from '../engine/MatchReviewTelemetry';
import { timeoutReviews } from '../components/reports/DeepMatchReview';
import { recentEvidence } from '../components/coach/TacticalTimeoutModal';
import { pendingDecision } from './managerDecisions';
import { cohesionAfterSeries, reconcileCohesion } from './lineupCohesion';
import { labRoster } from './scrimLab';
import { getScrimPlan, useCareerStore } from './useCareerStore';
import { exportSaveJson,parseSaveTransfer } from './saveTransfer';
import { loadCareerSnapshot } from './storage';
import type { ScheduleMatch } from '../types';

const a=TEAMS_BY_ID.xlg!, b=TEAMS_BY_ID.edg!,get=useCareerStore.getState;
const sim=()=>new MatchSimulator({matchId:'v520',teamA:{...a,headCoach:COACH_MARKET[1]!},teamB:b,controlledSide:'A',
  seed:520,bestOf:3,mapOrder:['ascent','bind','haven'],buyPhaseDurationSec:.3,roundEndDurationSec:.2});
afterEach(()=>{vi.restoreAllMocks();get().resetStore();});

it('两队同期指令传入 TacticalAI，购买无变化，三回合到期，手动与快进一致',()=>{
  const manual=sim(),fast=sim(),base=sim().getSnapshot();
  for(const game of [manual,fast]){
    expect(game.previewTacticalTimeout('A')).toBe(true);
    expect(game.previewTacticalTimeout('B')).toBe(false);
    game.applyTimeoutBuff('A','UTILITY_SYNC');
    expect(game.previewTacticalTimeout('A')).toBe(false);
    expect(game.previewTacticalTimeout('B')).toBe(true);
    game.applyTimeoutBuff('B','PISTOL_EXECUTE_BOOST');
    expect(game.getSnapshot().players).toEqual(base.players);
  }
  const spy=vi.spyOn(TacticalAI.prototype,'step');
  manual.skipBuyPhase();fast.skipBuyPhase();
  manual.stepFixedTick();fast.stepFixedTick();
  expect(spy.mock.calls[0]![0]).toMatchObject({utilitySyncBuffTeam:'A',retakeDisciplineBuffTeam:'B'});
  spy.mockRestore();
  for(const n of [1,2,3]){
    expect(fast.getSnapshot().timeout.teamABuff?.remainingRounds).toBe(4-n);
    fast.fastForwardRound();
    for(let tick=0;tick<25000&&manual['roundNumber']===n;tick++)manual.stepFixedTick();
    expect(fast.getSnapshot().round.roundHistory).toEqual(manual.getSnapshot().round.roundHistory);
  }
  expect(fast.getSnapshot().timeout).toMatchObject({teamABuff:null,teamBBuff:null,teamATimeoutsLeft:1,teamBTimeoutsLeft:1});
  expect(recentEvidence(fast.getSnapshot(),'A')[0]!.n).toBe(3);
});

it('局中预览重载两次不扣次数，确认不影响当局，正常过期',()=>{
  const game=sim();game.skipBuyPhase();game.stepFixedTick();game.previewTacticalTimeout('A');
  const restore=(g:MatchSimulator)=>MatchSimulator.restore(JSON.parse(JSON.stringify(g.exportSessionState(true))));
  const g=restore(restore(game));g.fastForwardMap();
  expect(g.getSnapshot().timeout).toMatchObject({teamATimeoutsLeft:2,orderRound:2});
  expect(g.getCoachBoard()?.roundNumber).toBe(2);
  g.applyTimeoutBuff('A','CLUTCH_COMPOSURE');
  const resumed=restore(g);
  expect(resumed['runningOrder']('A')).toBeNull();
  resumed.fastForwardRound();
  expect(resumed['runningOrder']('A')).toBe('CLUTCH_COMPOSURE');
  expect(resumed.getSnapshot().timeout).toMatchObject({teamATimeoutsLeft:1,teamABuff:{remainingRounds:3}});
  for(let i=0;i<3;i++)resumed.fastForwardRound();
  expect(resumed.getSnapshot().timeout.teamABuff).toBeNull();
});

it('托管断点保留，自动暂停只处理新的连丢三分',()=>{
  const g=sim();g.setAutoCoachTimeout(true);
  const r=MatchSimulator.restore(g.exportSessionState(true)!);
  r['roundHistory']=Array.from({length:3},()=>({winnerSide:'B'})) as typeof r['roundHistory'];
  r['coachTimeoutAfterLosses']();r['coachTimeoutAfterLosses']();
  expect(r.getSnapshot().timeout).toMatchObject({teamATimeoutsLeft:1,teamABuff:{delegated:true,remainingRounds:3}});
});

it('复盘只计相邻实录，缺失、局中暂停及换图不填样本',()=>{
  const rows=[1,3,4,5].map(n=>encodeReviewRound({number:n,attack:'A',winner:n===4?'B':'A',
    orders:n===4?[{side:'A',buff:'CLUTCH_COMPOSURE',delegated:true,duringRound:true}]:[]}));
  const all=decodeReview([[],rows]);
  expect(timeoutReviews(all)[0]).toMatchObject({before:'100%（2/2）',after:'100%（1/1）'});
  expect(timeoutReviews(all.slice(0,3))[0]?.after).toBe('无样本');
  expect(timeoutReviews(all.slice(-1))).toEqual([]);
  const snap=sim().getSnapshot();
  snap.round.roundHistory=Array.from({length:5},()=>({})) as typeof snap.round.roundHistory;
  expect(recentEvidence(snap,'A').every(e=>!e.n&&!e.hot)).toBe(true);
});

it('保留班底，轮换替补只给真正同图的搭档结算一次',()=>{
  const sub={...b.roster[0]!,teamId:a.id};
  const team=reconcileCohesion(a,{...a,reserves:[sub]});
  const ids=[sub,...a.roster.slice(1)].map(p=>p.id);
  const trial=()=>labRoster(team,[],ids)!;
  expect(trial().lineupCohesion).toBe(76);
  const match={teamAId:a.id,teamBId:b.id,status:'COMPLETED',mapResults:[1,2].map(()=>({participants:{A:ids,B:b.roster.map(p=>p.id)}}))} as unknown as ScheduleMatch;
  const next=cohesionAfterSeries({[a.id]:team},match)[a.id]!;
  expect(next.lineupCohesion).toBe(100);
  expect(labRoster(next,[],ids)?.lineupCohesion).toBe(80);
  expect(trial().lineupCohesion).toBe(76);
  expect(Object.values(next.lineupBonds!).sort()).toEqual([10,10,10,10,12]);
});

it('满级不改选手面板，补枪、残局只加一次，快算同样生效',()=>{
  const stats=getTeamIglStats({...a,lineupCohesion:100});
  const plain={...stats,familiarFive:false};
  const base={roundNumber:4,ownScore:2,oppScore:1,consecutiveLosses:0,shooterPlayerId:'other',enemyAlive:2,isEcoUpsetRiskRound:false};
  for (const [alive,trade,expected] of [[3,false,0],[3,true,.01],[1,false,.01],[1,true,.01]] as const){
    const shot=(iglStats:typeof stats)=>computeIglTeamCombatBonus({...base,iglStats,alliedAlive:alive,isRefragWindow:trade});
    expect(shot(stats)-shot(plain)).toBeCloseTo(expected);
  }
  const quick=(iglStats:typeof stats)=>computeTournamentIglRoundEdge({...base,iglStats});
  expect(quick(stats)-quick(plain)).toBeCloseTo(.004);
});

it('独立随机流，抉择只结算一次，托管随存档往返且不串槽',async()=>{
  get().startNewCareer('xlg','choices');
  const spy=vi.spyOn(Math,'random');
  const item=pendingDecision(get())!;
  expect(pendingDecision(get())).toEqual(item);expect(spy).not.toHaveBeenCalled();spy.mockRestore();
  const id=item.focus.id, before=get().clubhouse.players[id]!.morale;
  get().manageDecision('focus',item.key);get().manageDecision('focus',item.key);
  expect(get().clubhouse.players[id]!.morale).toBe(before+4);
  get().manageDecision(true);
  expect(pendingDecision(get())).toBeUndefined();
  const office=get().coachOffice.decisions;
  await get().saveCurrentCareer();
  const stored=(await loadCareerSnapshot('choices'))!;
  expect((await parseSaveTransfer(await exportSaveJson(stored))).coachOffice?.decisions).toEqual(office);
  get().returnToLobby();get().startNewCareer('xlg','choices2');
  expect(get().coachOffice.decisions).toBeUndefined();
  get().manageDecision('focus',item.key);
  expect(get().coachOffice.decisions).toBeUndefined();
  get().returnToLobby();expect(await get().loadCareerFromSlot('choices')).toBe(true);
  expect(get().coachOffice.decisions).toEqual(office);expect(pendingDecision(get())).toBeUndefined();
});

it('真实签约解锁活动，财务流水与余额只加一次',()=>{
  get().startNewCareer('xlg','sponsor');
  const old=pendingDecision(get())!;
  get().manageDecision('sponsor',old.key);expect(get().coachOffice.decisions).toBeUndefined();
  expect(get().signSponsor('balanced')).toBe(true);
  const row=pendingDecision(get())!,cash=get().clubFinance.balance;
  expect(row.fee).toBe(1200);
  get().manageDecision('sponsor',row.key);get().manageDecision('sponsor',row.key);
  expect(get().clubFinance.balance).toBe(cash+1200);
  expect(get().clubFinance.ledger.at(-1)).toMatchObject({category:'SPONSOR',amount:1200});
});

it('约练确认后使用真实对手，取消与重复提交不增益',()=>{
  get().startNewCareer('xlg','decision-practice');
  const plan=getScrimPlan(get());if('reason' in plan)throw Error(plan.reason);
  const request={token:plan.token,partnerId:plan.partners[0]!.id,mapId:plan.maps[0]!,start:'attack' as const};
  expect(pendingDecision(get())?.fact).toContain('合同沟通');
  expect(get().playScrim(request)).toBeTruthy();
  expect(pendingDecision(get())?.fact).toContain(plan.partners[0]!.shortName);
  expect(get().playScrim(request)).toBeNull();
});
