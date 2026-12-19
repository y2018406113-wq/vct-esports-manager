import { afterEach, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { TEAMS_BY_ID } from '../data';
import { encodeReviewRound, decodeReview } from '../engine/MatchReviewTelemetry';
import { MatchSimulator } from '../engine/SimulationLoop';
import { createSeededRng } from '../engine/SeededRng';
import { axes, binsFor, moments } from '../components/reports/DeepMatchReview';
import { createChallengers } from './challengers';
import { reportKey } from './matchReports';
import { splitSave, joinSave } from './reportArchive';
import { loadCareerSnapshot } from './storage';
import { parseSaveTransfer, exportSaveJson } from './saveTransfer';
import { simulateSeriesResult } from './tournamentEngine';
import { createSnapshotFromState, liveMatchScope, useCareerStore } from './useCareerStore';
import type { MatchReport, MatchReviewTrace, KillFeedEvent } from '../types';

const state=useCareerStore.getState;
afterEach(()=>state().resetStore());

it('preserves both first-contact positions and side changes, never populates missing coordinates',()=>{
  const actors:MatchReviewTrace[0]=[['a','A'],['b','B']];
  const base={roundNumber:13,killerId:'a',killerSide:'A',victimId:'b',victimSide:'B',isFirstBlood:true} as KillFeedEvent;
  const row=encodeReviewRound({number:13,attack:'B',winner:'A',tiers:['Full','Eco'],equipment:[16000,3500],
    kills:[{...base,killPosition:{x:300,y:500},victimPosition:{x:603,y:700}}]},actors);
  const rows=decodeReview([actors,[row,'bad!']]);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({n:13,attack:'B',tiers:[1,1],equipment:[16000,3500]});
  expect(binsFor(rows,'first','A','def','a')[0]?.x).toBeCloseTo(299.21,0);
  expect(binsFor(rows,'death','B','atk','b')[0]?.x).toBeCloseTo(602.36,0);
  expect(binsFor(rows,'death','B','def','b')).toEqual([]);
  const missing=decodeReview([actors,[encodeReviewRound({number:1,winner:'A',attack:'A',kills:[{...base,roundNumber:1}]},actors)]]);
  expect(binsFor(missing,'kill','all','all','')).toEqual([]);
});

it('does not invent quick economy or alter wins and RNG; legacy radar omits unsupported metrics',()=>{
  const a=TEAMS_BY_ID.edg!,b=TEAMS_BY_ID.xlg!,rng=()=>createSeededRng(572);
  const baseline=rng(), candidate=rng();
  const left=simulateSeriesResult(a,b,3,baseline,{reportSeed:'same'});
  const right=simulateSeriesResult(a,b,3,candidate,{reportSeed:'same',captureTrainingAgents:true});
  expect(right.mapResults.map(({review:_r,trainingAgents:_a,...m})=>m)).toEqual(left.mapResults);
  expect(baseline()).toBe(candidate());
  for(const m of right.mapResults){
    const rounds=decodeReview(m.review);
    expect(rounds).toHaveLength(m.teamAScore+m.teamBScore);
    expect(rounds.every(r=>r.equipment.every(v=>v===null)&&r.kills.length===0)).toBe(true);
  }
  expect(axes(['x','x','A',12],[]).every(a=>a[1]===null)).toBe(true);
  const rows=decodeReview([[],[1,2,3].map(number=>encodeReviewRound({number,winner:'A',attack:'A'}))]);
  expect(moments(rows,t=>t)[0]).toEqual([3,'A 连赢三回合']);
});

it('records a genuine official live BO3 through checkpoint, final confirmation, save and export', {timeout:45000}, async()=>{
  const slot='review-real-2026';
  state().startNewCareer('edg',slot);
  state().simulateCurrentRound(createSeededRng(3));
  const initial=state(), g=initial.getNextUserMatch()!;
  const sim=new MatchSimulator({matchId:g.id,teamA:initial.teams[g.teamAId!]!,teamB:initial.teams[g.teamBId!]!,
    bestOf:g.bestOf,buyPhaseDurationSec:0,roundEndDurationSec:.1,rng:createSeededRng(918)});
  expect(sim.previewTacticalTimeout('A')).toBe(true);
  sim.applyTimeoutBuff('A','UTILITY_SYNC');
  sim.fastForwardRound();
  const saved=sim.exportResumeState(true)!;
  const scope=liveMatchScope(initial);
  state().saveActiveLiveMatch(saved,scope);
  const resumed=MatchSimulator.restore(JSON.parse(JSON.stringify(saved)));
  resumed.fastForwardMatch();
  const end=resumed.exportSessionState(true)!;
  for(const m of end.mapScoreRecords){
    const r=decodeReview(m.review);
    expect(r.length).toBe(m.teamAScore+m.teamBScore);
    expect(r.filter(x=>x.winner==='A')).toHaveLength(m.teamAScore);
    for(const team of ['A','B'] as const) {
      expect(r.flatMap(x=>x.kills).filter(k=>k.killer[1]===team).length)
        .toBe(m.playerTotals!.filter(p=>p.teamSide===team).reduce((n,p)=>n+p.kills,0));
    }
  }
  state().saveActiveLiveMatch(end,scope);
  expect(state().recordManualMatchResult(g.id,end.mapScoreRecords)?.status).toBe('COMPLETED');
  const key=reportKey(2026,g.id), report=state().matchReports[key]!;
  expect(report.review).toHaveLength(end.mapScoreRecords.length);
  expect(decodeReview(report.review![0])[0]!.orders).toEqual([{side:'A',buff:'UTILITY_SYNC',delegated:false}]);
  for(const other of report.review!.slice(1))expect(decodeReview(other).flatMap(r=>r.orders??[])).toEqual([]);
  const bytes=new TextEncoder().encode(JSON.stringify(report.review)).length;
  expect(bytes).toBeLessThan(8000);
  await state().saveCurrentCareer();
  const snap=(await loadCareerSnapshot(slot))!;
  const decoded=await parseSaveTransfer(await exportSaveJson(snap));
  expect(decoded.matchReports?.[key]?.review).toEqual(report.review);
  if(process.env.V450_RECORD_FIXTURE)writeFileSync(process.env.V450_RECORD_FIXTURE,await exportSaveJson(snap),'utf8');
});

it('packs review evidence into archived details, not uncompressed headers; preserves a synthetic 2090 history', async()=>{
  state().startNewCareer('edg','review-archive');
  const seed=createSnapshotFromState(state())!, team={id:'edg',name:'EDG',shortName:'EDG'};
  const old=(id:string,year:number):MatchReport=>({id,year,score:[2,0],teamA:team,teamB:{...team,id:'te'},maps:[['haven',13,3,'live']],players:[['a','Demo','A',16,14,5,6]]});
  const trace:MatchReviewTrace=[[['a','A'],['b','B']],[encodeReviewRound({number:1,winner:'A',attack:'B',tiers:['Eco','Full'],equipment:[5010,22500]})]];
  const baseline={...seed,seasonYear:2090,challengers:createChallengers(2090),matchReports:Object.fromEntries(Array.from({length:2048},(_,i)=>{
    const year=2024+Math.floor(i/32);return [year+':'+i,old(String(i),year)];
  }))};
  const modern={...baseline,matchReports:{...baseline.matchReports,'2024:0':{...baseline.matchReports['2024:0']!,review:[trace]}}};
  const packed=splitSave(modern), plain=splitSave(baseline);
  expect(packed.blocks).toHaveLength(4);
  expect(JSON.parse(packed.blocks[0]!.headers)[0].review).toBeNull();
  expect(packed.blocks[0]!.details.length-plain.blocks[0]!.details.length).toBeLessThan(150);
  expect(joinSave(packed.body,packed.blocks).matchReports?.['2024:0']?.review).toEqual([trace]);
  expect(joinSave(packed.body,packed.blocks).matchReports?.['2024:1']?.review).toBeUndefined();
  const legacy=await parseSaveTransfer(await exportSaveJson(baseline));
  expect(legacy.seasonYear).toBe(2090);
  expect(Object.keys(legacy.matchReports??{})).toHaveLength(2048);
});
