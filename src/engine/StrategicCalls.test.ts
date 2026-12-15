import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { KillFeedEvent, LivePlayerState, RoundHistoryEntry, TacticalRead } from '../types';
import { completeACS } from './CombatScore';
import { getTeamIglStats } from './IglModifiers';
import { createSeededRng } from './SeededRng';
import { MatchSimulator } from './SimulationLoop';
import { attackCalls, CALL_LABELS, chooseCall, defenseCalls, defensiveLanes, intelWindow,
  recentTacticalReads, tacticalCommandLatency } from './StrategicCalls';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const a = TEAMS_BY_ID.xlg!, b = TEAMS_BY_ID.edg!;
const fixture = { matchId:'p4-actual-calls', teamA:a, teamB:b, bestOf:3 as const,
  mapOrder:['haven','lotus','bind'] as const };
const captainA = { ...getTeamIglStats(a), reading:96, calling:96, iglPlayer:a.roster[0]! };
const captainB = { ...getTeamIglStats(b), reading:96, calling:96, iglPlayer:b.roster[0]! };
const novice = { ...captainA, reading:70, calling:70 };
const read = { site:'A', count:3, at:8 } satisfies TacticalRead;
function history(n:number, aa?: TacticalRead, bb?: TacticalRead): RoundHistoryEntry {
  return { roundNumber:n, winnerSide:'A', attackingSide:'A', attackSite:'B', reason:'ELIMINATION',
    teamABuyTier:'Full',teamBBuyTier:'Full', ...(aa||bb ? {strategy:{reads:{A:aa,B:bb}}} : {}) };
}
const rich = [history(2,read,read), history(3,read,read), history(4,read,read), history(5,read,read)];
const input = { sites:['A','B','C'] as const, target:'A' as const, canSplit:true, threeLanes:true,
  attackSupport:true, defenseSupport:true, attackingSide:'A' as const, round:6,
  tiers:{A:'Full',B:'Full'} as const, attackRead:[read,read,read], defenseRead:[read,read,read] };

afterEach(()=>vi.restoreAllMocks());

describe('Phase 4 IGL calls',()=>{
  it('gives a better pinned captain a wider, faster and better-informed repertoire, not aim points',()=>{
    expect(Object.keys(CALL_LABELS)).toHaveLength(15);
    const regular=attackCalls(input,novice).map(x=>x.id);
    const expert=attackCalls(input,captainA).map(x=>x.id);
    expect(regular).toEqual(['spread']);
    expect(expert).toEqual(['spread','quiet','split','fake']);
    // Repeated three-body pressure is a fake/rotate signal, not a fast-execute recommendation.
    const oneLightContact = [{ ...read, count:2 }];
    expect(attackCalls({...input,attackRead:oneLightContact},captainA).map(x=>x.id)).toContain('execute');
    expect(defenseCalls(input,captainB).map(x=>x.id)).toEqual(['cover','shade','stack','retake']);
    expect(defenseCalls({...input,defenseRead:[{...read,at:14}]},captainB).map(x=>x.id)).toEqual(['cover','probe']);
    expect(tacticalCommandLatency(captainA.calling)).toBeLessThan(tacticalCommandLatency(novice.calling));
    expect(tacticalCommandLatency(captainA.calling,true)).toBeGreaterThan(tacticalCommandLatency(captainA.calling));
    expect(intelWindow(captainA.reading)).toBeGreaterThan(intelWindow(novice.reading));
  });

  it('changes weights only from own last four same-map/same-half observations, not the hidden site',()=>{
    const older={site:'C',count:5,at:2} satisfies TacticalRead;
    const rows=[history(1,older,older),history(2,older,read),history(3,read,older),
      history(4),history(5,read,older),history(6,read,read)];
    expect(recentTacticalReads(rows,'A','A',7)).toEqual([read,undefined,read,read]);
    expect(recentTacticalReads(rows,'B','A',7)).toEqual([older,undefined,older,read]);
    expect(recentTacticalReads(rows,'A','A',13)).toEqual([]);
    expect(recentTacticalReads(rows,'A','B',8)).toEqual([]);
    const old = recentTacticalReads([history(2),history(3),history(4)],'A','A',5);
    expect(attackCalls({...input,attackRead:old},captainA).map(x=>x.id)).toEqual(['spread']);
    expect(attackCalls(input,captainA).find(x=>x.id==='fake')).toMatchObject({site:'B',decoy:'A'});
    expect(attackCalls({...input,attackRead:[older,older]},captainA).find(x=>x.id==='fake'))
      .toMatchObject({site:'A',decoy:'C'});
  });

  it('limits all defensive formations to legal lanes and classifies ECO from actual buy tier instead of pistol halves',()=>{
    expect(defensiveLanes('shade','A',['A','B','C'],false)).toEqual(['A','A','A','B','C']);
    expect(defensiveLanes('shade','A',['A','B'],true)).toEqual(['A','A','A','B','Mid']);
    expect(defensiveLanes('shade','A',['A','B'],false)).toBeUndefined();
    expect(defensiveLanes('stack','B',['A','B','C'],false)).toEqual(['B','B','B','B','A']);
    const poor = { ...input, tiers:{ A:'Eco', B:'Eco' } as const };
    expect(attackCalls(poor,captainA).map(x=>x.id)).toEqual(['spread','eco']);
    expect(defenseCalls(poor,captainB).map(x=>x.id)).toEqual(['cover','ambush']);
    expect(attackCalls({...poor,round:13},captainA).map(x=>x.id)).toEqual(['spread']);
  });
});

function simStep(opts:{recent?:RoundHistoryEntry[]; seed?:string}={}) {
  const map=MAPS_BY_ID.haven!;
  const initial=new MatchSimulator({...fixture,mapOrder:[...fixture.mapOrder],seed:'direct-fixture'}).getSnapshot();
  const players:LivePlayerState[]=initial.players.map(p=>({...p, weaponId:'vandal', utilityCharges:{...p.utilityCharges}}));
  const tactics=new TacticalAI();
  const ro=Object.fromEntries([...a.roster,...b.roster].map(p=>[p.id,p]));
  tactics.initRound({map,players,rosterById:ro,attackingSide:'A',roundNumber:6,captains:{A:captainA,B:captainB},
    callSeed:opts.seed,recentAttacks:opts.recent,overrideTargets:{targetSite:'A',secondarySite:'B',defaultDurationSec:10}});
  const utility=new UtilitySystem();
  const step=(t:number, override=false, planted=false)=>tactics.step({dt:1/60,map,players,attackingSide:'A',roundTimeSec:t,
    phaseTimeRemainingSec:95-t,spikePlanted:planted,spikeSite:planted?'A':null,
    spikePosition:planted?map.siteZones[0]!.center:null,spikeTimerSec:planted?40:0,
    utilities:utility,tacticalMarkers:[],coachOverrides:{A:override,B:override}});
  const at=(side:'A'|'B')=>players.filter(p=>p.teamSide===side);
  return {map,players,tactics,utility,step,at};
}


function chooseFixture(id:string, side:'A'|'B') {
  // Isolate a call in the tiny synthetic setup only. Never derive seeds from match results.
  const options=side==='A'?attackCalls(input,captainA):defenseCalls(input,captainB);
  const seed=Array.from({length:200},(_,i)=>'fixture-'+i).find(s=>{
    const rng=createSeededRng(JSON.stringify([s,'strategic','haven',6,side]));
    return chooseCall<string>(options,rng()).id===id;
  });
  if (!seed) throw Error('No controlled scenario for '+id);
  return simStep({recent:rich,seed});
}

describe('Phase 4 live order execution',()=>{
  it('deploys the called defense to real lanes instead of just reporting the stack',()=>{
    for (const strategy of ['shade','stack'] as const) {
      const run=chooseFixture(strategy,'B');
      const call=run.step(0);
      expect(run.tactics.getStrategyHistory()?.defense).toBe(strategy);
      expect(call.commentaryMessages.some(m=>m.text.includes(CALL_LABELS[strategy]))).toBe(true);
      const sites=run.tactics.getPlan().defenderAssignedSites;
      expect(run.at('B').map(p=>sites.get(p.playerId))).toEqual(
        strategy==='shade'?['A','A','A','B','C']:['A','A','A','A','B']);
    }
  });

  it('keeps a contact pack quiet but commits three players to mid on an actual split',()=>{
    const contact=chooseFixture('quiet','A');
    const scout=contact.at('A')[0]!;
    scout.agentId='sova';
    scout.utilityCharges!.E=1;
    contact.step(0);
    contact.step(3.4);
    expect(contact.tactics.getStrategyHistory()?.attack).toBe('quiet');
    expect(contact.utility.pendingCasts.some(c=>c.ownerPlayerId===scout.playerId && c.abilitySlot==='E')).toBe(false);
    expect(scout.utilityCharges!.E).toBe(1);
    expect(contact.at('A').filter(p=>p.intentLabel?.includes('静步接触')).length).toBeGreaterThanOrEqual(4);
    const split=chooseFixture('split','A');
    split.step(0);
    expect(split.tactics.getStrategyHistory()?.attack).toBe('split');
    expect(split.at('A').filter(p=>p.intentLabel?.includes('中路'))).toHaveLength(3);
  });

  it('holds the defensive smoke until a real retake, then spends an actual charge',()=>{
    const run=chooseFixture('retake','B');
    const smoker=run.at('B')[0]!;
    smoker.agentId='omen';
    smoker.utilityCharges!.E=2;
    run.step(0);
    expect(run.tactics.getStrategyHistory()?.defense).toBe('retake');
    run.step(15);
    expect(run.tactics.getPlan().defenseCounterUtilThrown).toBe(false);
    run.step(20,false,true);
    const stage=run.tactics.getPlan().retakeAssignments.get(smoker.playerId)!.staging;
    smoker.position={...stage};
    run.step(21,false,true);
    expect(run.tactics.getPlan().retakeSmokeThrown).toBe(true);
    expect(run.utility.pendingCasts.some(c=>c.utilityType==='smoke'&&c.ownerPlayerId===smoker.playerId)).toBe(true);
    expect(smoker.utilityCharges!.E).toBeLessThan(2);
  });

  it('rotates only after three distinct fresh opposing reports, and the coach route retains precedence',()=>{
    const run=simStep();
    run.step(0);
    const center=run.map.siteZones[0]!.center;
    const [x,y,z]=run.at('B');
    run.tactics.recordKnownEnemy('A',x!.playerId,center,2.5);
    run.tactics.recordKnownEnemy('A',x!.playerId,center,2.6);
    run.tactics.recordKnownEnemy('A',y!.playerId,center,2.6);
    run.step(2.6);
    expect(run.tactics.getPlan().targetSite).toBe('A');
    run.tactics.recordKnownEnemy('A',z!.playerId,center,2.7);
    const call=run.step(2.8);
    expect(run.tactics.getPlan().targetSite).not.toBe('A');
    expect(run.tactics.getStrategyHistory()?.adjustment).toBe('pivot');
    expect(call.commentaryMessages.some(e=>e.text.includes('3 人以上'))).toBe(true);
    const manual=simStep();
    manual.step(0,true);
    for(const def of manual.at('B').slice(0,3))manual.tactics.recordKnownEnemy('A',def.playerId,center,2.7);
    manual.step(2.8,true);
    expect(manual.tactics.getPlan().targetSite).toBe('A');
    expect(manual.tactics.getStrategyHistory()?.adjustment).toBeUndefined();
  });

  it('survivors actually accelerate after a first pick and reset to safe staging after the first loss',()=>{
    const pick=simStep();
    pick.step(0);
    pick.at('B')[4]!.alive=false;
    pick.tactics.recordFirstBlood(pick.at('A')[1]!);
    pick.step(3);pick.step(4);
    expect(pick.tactics.getStrategyHistory()?.adjustment).toBe('pick');
    pick.step(6);
    expect(pick.tactics.getPlan().executeStartSec).toBeLessThan(10);

    const loss=simStep();
    loss.step(0);
    const lost=loss.at('A').find(p=>!p.hasSpike&&p.playerId!==captainA.iglPlayer.id)!;
    lost.alive=false;
    loss.tactics.recordFirstBlood(loss.at('B')[1]!);
    loss.step(3);loss.step(4);
    expect(loss.tactics.getStrategyHistory()?.adjustment).toBe('reset');
    expect(loss.tactics.getPlan().executeStartSec).toBeNull();
    expect(loss.at('A').some(p=>p.alive&&p.intentLabel?.includes('回到安全前点'))).toBe(true);
  });

  it('routes a real decoy pack and turns toward the other site after a learned fake',()=>{
    const run=chooseFixture('fake','A');
    const o=run.step(0);
    expect(run.tactics.getStrategyHistory()?.attack).toBe('fake');
    expect(o.commentaryMessages.some(m=>m.text.includes('A → B'))).toBe(true);
    expect(run.at('A').some(p=>!p.hasSpike&&p.intentLabel?.includes('假打 A'))).toBe(true);
    run.step(0.6);
    expect(run.tactics.getPlan().fakeUtilityThrown).toBe(true);
    const resume=run.step(4);
    expect(run.tactics.getPlan().targetSite).toBe('B');
    expect(run.tactics.getPlan().executeStartSec).toBe(4);
    expect(resume.commentaryMessages.some(m=>m.text.includes('假打完成'))).toBe(true);
  });

  it('serializes a complete autonomous live BO3 to identical bytes across frame pacing and wall clocks',()=>{
    vi.spyOn(Math,'random').mockImplementation(()=>{throw Error('unseeded game draw');});
    const clock=vi.spyOn(Date,'now').mockReturnValue(10);
    const play=(speed:2|4)=>{
      const sim=new MatchSimulator({...fixture,mapOrder:[...fixture.mapOrder],seed:'p4-full-live-bo3'});
      sim.setSimSpeed(speed);
      const rounds:RoundHistoryEntry[]=[];
      const kills:KillFeedEvent[]=[];
      let snapshot=sim.getSnapshot(), lastRound='', lastKill:string|undefined;
      for(let i=0;i<90000&&snapshot.phase!=='MATCH_END';i++){
        sim.step(speed===2?.08:.10,observe=>{
          const head=observe.killFeed[0]?.id;
          if(!head||head===lastKill)return;
          const end=observe.killFeed.findIndex(k=>k.id===lastKill);
          kills.push(...observe.killFeed.slice(0,end<0?undefined:end).reverse());
          lastKill=head;
        });
        if(speed===4)sim.consumeAudioCues();
        snapshot=sim.getSnapshot();
        if(snapshot.phase!=='ROUND_END')continue;
        const key=snapshot.bo3.currentMapIndex+':'+snapshot.round.roundNumber;
        if(key!==lastRound)rounds.push(snapshot.round.roundHistory.at(-1)!);
        lastRound=key;
      }
      expect(snapshot.phase).toBe('MATCH_END');
      const maps=sim.getSeriesMapResults();
      const acs=snapshot.seriesTotals.map(p=>({id:p.playerId,value:completeACS(p)}));
      const score=[snapshot.bo3.teamAMapsWon,snapshot.bo3.teamBMapsWon];
      expect(rounds).toHaveLength(maps.reduce((n,m)=>n+m.teamAScore+m.teamBScore,0));
      expect(kills).toHaveLength(snapshot.heatmapPoints.length);
      expect(acs).toHaveLength(10);
      expect(rounds.some(r=>r.strategy?.reads?.A||r.strategy?.reads?.B)).toBe(true);
      return {maps,score,rounds,kills,acs,heatmap:snapshot.heatmapPoints};
    };
    const out=play(2), raw=JSON.stringify(out);
    clock.mockReturnValue(987654);
    expect(JSON.stringify(play(4))).toBe(raw);
    const sha256=createHash('sha256').update(raw).digest('hex');
    console.log('P4_CAPTURE',JSON.stringify({sha256,rounds:out.rounds.length,kills:out.kills.length,score:out.score,
      opening:[...new Set(out.rounds.flatMap(row=>row.strategy?[row.strategy.attack,row.strategy.defense]:[]).filter(Boolean))],
      adjustments:[...new Set(out.rounds.flatMap(row=>row.strategy?.adjustment?[row.strategy.adjustment]:[]))]}));
  },90000);
});
