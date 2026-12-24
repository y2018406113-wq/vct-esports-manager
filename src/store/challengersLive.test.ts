import { beforeEach, describe, expect, it } from 'vitest';
import { applyBPVetoAction, autoCompleteBPVeto, buildAutoMatchDrafts, createInitialBPVetoState } from '../engine/BPEngine';
import { fixtureSeed } from '../engine/SeededRng';
import { FIXED_DT, MatchSimulator } from '../engine/SimulationLoop';
import { packPreparation, preparationKey, restorePreparation } from '../components/bp/preparation';
import { academyTeamId } from './academyChallengers';
import { getChallengersFixture, nextChallengersFixture } from './challengers';
import { simulateSingleMapScore } from './tournamentEngine';
import { restoreChallengersLive, settleLiveChallengers, type ActiveChallengersMatch } from './challengersLive';
import { metric } from './matchReports';
import { playerKey } from './playerRegions';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { createSnapshotFromState, liveMatchScope, useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;

function vetoFor(s: ActiveChallengersMatch) {
  return createInitialBPVetoState({ bestOf: s.fixture.bestOf, mapPool: s.mapPool,
    userSide: s.controlledSide, teamA: s.teamA, teamB: s.teamB });
}

function play(s: ActiveChallengersMatch) {
  const mapDrafts = buildAutoMatchDrafts(autoCompleteBPVeto(vetoFor(s)));
  const sim = new MatchSimulator({ matchId: s.fixture.id, teamA: s.teamA, teamB: s.teamB,
    bestOf: s.fixture.bestOf, mapOrder: mapDrafts.map(map => map.mapId), mapDrafts,
    seed: fixtureSeed(s.fixture.year, s.fixture.id, s.teamA.id, s.teamB.id), controlledSide: s.controlledSide,
    buyPhaseDurationSec: 0, roundEndDurationSec: 0.1 });
  sim.setCareerMatchFlag(true);
  return sim;
}

describe('共用次级联赛实况接线', () => {
  beforeEach(() => get().resetStore());

  it('保留一队续赛断点，同时用真实二队 BP / 指令 / 暂停 / 读档续赛 / 十人战报只结算一次', async () => {
    const slot = 'qa-v35-two-desks';
    get().startNewCareer('xlg',slot);
    expect(get().academyAction({ kind:'scout', region:'CN' }).ok).toBe(true);
    const prospect = get().youthAcademy.players[0]!;
    expect(get().academyAction({ kind:'secondTeam', id:prospect.id }).ok).toBe(true);
    if (!get().getNextUserMatch()) get().simulateCurrentRound();
    const primary = get().getNextUserMatch()!;
    const state = get();
    const mainSim = new MatchSimulator({ matchId: primary.id, bestOf: primary.bestOf,
      teamA: state.teams[primary.teamAId!]!, teamB: state.teams[primary.teamBId!]!,
      controlledSide: primary.teamBId === 'xlg' ? 'B' : 'A' });
    mainSim.fastForwardRound();
    const mainScope = liveMatchScope(state);
    get().saveActiveLiveMatch(mainSim.exportSessionState(true)!,mainScope);
    expect(get().activeLiveMatch?.roundNumber).toBe(2);
    const mainCheckpoint = structuredClone(get().activeLiveMatch);
    const primaryReports = get().matchReports;
    const balance = get().clubFinance.balance;

    const league = get().challengers!;
    const next = nextChallengersFixture(league, academyTeamId('xlg'))!;
    expect(get().prepareChallengersMatch(next.id).ok).toBe(true);
    expect(get().simulateChallengersFixture(next.id).ok).toBe(false);
    expect(get().advanceChallengersRound('CN').ok).toBe(false);
    const beginning = get().activeChallengersMatch!;
    expect(beginning.scope).not.toBe(mainScope);
    const frozen = beginning.controlledSide === 'A' ? beginning.teamA : beginning.teamB;
    expect(frozen.roster.some(p => playerKey(p) === playerKey(prospect))).toBe(true);
    expect(frozen.roster.every(p => !get().teams.xlg!.roster.some(s => playerKey(s) === playerKey(p)))).toBe(true);

    const veto = vetoFor(beginning), mapId = veto.availableMaps[0]!;
    const edited = applyBPVetoAction(veto, { mapId });
    const signature = preparationKey(veto,'CHALLENGERS',next.round);
    const draft = packPreparation(beginning.scope,next.id,signature,edited,[veto],{},{},0);
    // Node's storage fallback is memory; the same bytes serialize in browser storage.
    await get().saveChallengersPreparation(beginning.scope,draft);
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    const active = get().activeChallengersMatch!;
    expect(restorePreparation(veto,active.scope,next.id,signature,active.preparation)?.veto.vetoLog[0]?.mapId).toBe(mapId);
    const sim = play(active);
    sim.skipBuyPhase();
    const my = frozen.roster[0]!.id;
    sim.setPlayerMicroCommand(my,'HOLD_ANGLE');
    sim.stepFixedTick(FIXED_DT);
    expect(sim.getSnapshot().playersById[my]?.microCommand).toBe('HOLD_ANGLE');
    sim.fastForwardRound();
    sim.setPaused(true);
    get().saveChallengersCheckpoint(active.scope,sim.exportSessionState(true)!);
    expect(get().activeChallengersMatch?.checkpoint).toMatchObject({ roundNumber:2, paused:true });
    expect(get().activeChallengersMatch?.preparation).toBeUndefined();
    await get().saveCurrentCareer();
    const transferred = await parseSaveTransfer(await exportSaveJson(createSnapshotFromState(get())!));
    expect(transferred.activeChallengersMatch?.scope).toBe(active.scope);
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    const saved = get().activeChallengersMatch!.checkpoint!;
    expect(saved.controlledSide).toBe(active.controlledSide);
    const resumed = MatchSimulator.restore(saved);
    expect(resumed.getSnapshot().paused).toBe(true);
    resumed.setPaused(false);
    let checkedMixed=false;
    for (let i = 0; i < 110 && resumed.getSnapshot().phase !== 'MATCH_END'; i++) {
      resumed.fastForwardRound();
      if(!checkedMixed && resumed.getSeriesMapResults().length===1){
        // 从首图结束的真实断点分支，不改变原实况或写入生涯。
        const branch=MatchSimulator.restore(resumed.exportSessionState(true)!,(map,side,rng,a,b)=>
          simulateSingleMapScore(a,b,map,rng,false,{forceStartingAttackSide:side,reportSeed:next.id}));
        for(let j=1;j<next.bestOf&&branch.getSnapshot().phase!=='MATCH_END';j++)expect(branch.quickSettleMap(j)).toBe(true);
        const checkpoint=branch.exportSessionState(true)!;
        const mixed=settleLiveChallengers(get(),{...active,checkpoint},checkpoint.mapScoreRecords);
        const maps=mixed?.regions.CN.reports[next.id]?.maps;
        expect(maps?.[0]?.[3]).toBe('live');
        expect(maps?.at(-1)?.[3]).toBe('quick');
        checkedMixed=true;
      }
    }
    expect(checkedMixed).toBe(true);
    expect(resumed.getSnapshot().phase).toBe('MATCH_END');
    const review = resumed.exportSessionState(true)!;
    const played = resumed.getSeriesMapResults();
    expect(get().confirmChallengersResult(active.scope,played)).toBe(false);
    get().saveChallengersCheckpoint(active.scope,review);
    expect(get().activeChallengersMatch?.checkpoint?.awaitingConfirmation).toBe(true);
    await get().saveCurrentCareer();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    const damaged = [{ ...played[0]!, teamAScore:played[0]!.teamAScore + 1 }, ...played.slice(1)];
    expect(get().confirmChallengersResult(active.scope,damaged)).toBe(false);
    const falseTotals = played.map(m => ({...m,playerTotals:[]}));
    expect(get().confirmChallengersResult(active.scope,falseTotals)).toBe(true);
    expect(get().confirmChallengersResult(active.scope,played)).toBe(false);
    get().saveChallengersCheckpoint(active.scope,review);
    expect(get().activeChallengersMatch).toBeUndefined();
    expect(get().activeLiveMatch).toEqual(mainCheckpoint);
    expect(get().matchReports).toEqual(primaryReports);
    expect(get().clubFinance.balance).toBe(balance);
    const completed = getChallengersFixture(get().challengers!,next.id)!;
    const report = completed.league.reports[next.id]!;
    expect(completed.fixture.status).toBe('COMPLETED');
    expect(report.players).toHaveLength(10);
    expect(report.maps.every(m => m[3] === 'live')).toBe(true);
    const subject = frozen.roster.find(p => playerKey(p) === playerKey(prospect))!;
    const row = report.players.find(r=>r[0]===subject.id)!;
    const realPoints = played.reduce((sum,m)=>sum + (m.playerTotals!.find(p=>p.playerId===subject.id)?.acsPoints ?? 0),0);
    expect(metric(row,'acsPoints')).toBe(realPoints);
    expect(get().youthAcademy.secondTeam?.[playerKey(prospect)]).toMatchObject({
      source:'challengers', fixtures:[next.id], points:realPoints, rounds:row[3],
    });
    expect(get().youthAcademy.players.find(p=>p.id===prospect.id)!.youth.xp).toBeGreaterThan(prospect.youth.xp);
    await get().saveCurrentCareer();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(getChallengersFixture(get().challengers!,next.id)?.league.reports[next.id]).toEqual(report);
    expect(get().activeChallengersMatch).toBeUndefined();
  },60_000);

  it('2024 EDG 旧档只初始化其自己二队；切到其他档位后拒绝跨档和陈旧操作', async () => {
    const slot = 'hist-2024:edg:career:qa-v35-old';
    get().startNewCareer('hist-2024:edg',slot);
    await get().saveCurrentCareer();
    const legacy = (await loadCareerSnapshot(slot))!;
    await saveCareerSnapshot({ ...legacy, challengers:undefined, activeChallengersMatch:undefined });
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    const s = get();
    expect(s.teams['hist-2024:edg']!.roster.find(p=>p.handle==='ZmjjKK')?.rating).toBe(94);
    const acad = s.challengers?.regions.CN.entries[academyTeamId('hist-2024:edg')]!;
    expect(acad).toMatchObject({kind:'academy',parentClubId:'hist-2024:edg'});
    expect(acad.team.roster).toHaveLength(5);
    const next = nextChallengersFixture(s.challengers!,acad.team.id)!;
    expect(get().prepareChallengersMatch(next.id).ok).toBe(true);
    const active = get().activeChallengersMatch!;
    const sim = play(active);
    get().saveChallengersCheckpoint(active.scope,sim.exportSessionState(true)!);
    expect(get().activeChallengersMatch?.checkpoint).toBeDefined();
    await get().saveCurrentCareer();

    get().startNewCareer('edg','qa-v35-sibling-slot');
    expect(get().activeChallengersMatch).toBeUndefined();
    expect(restoreChallengersLive(get(),active)).toBeUndefined();
    get().saveChallengersCheckpoint(active.scope,sim.exportSessionState(true)!);
    expect(get().activeChallengersMatch).toBeUndefined();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().activeChallengersMatch?.checkpoint?.scope).toBe(active.scope);
    expect(get().activeLiveMatch).toBeNull();
  });

  it('次级快算也产生独立战绩与成长；旧版二队估算不冒充真实联赛，不重复入账', () => {
    get().startNewCareer('xlg','qa-v35-quick-academy');
    expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
    const p = get().youthAcademy.players[0]!, id = playerKey(p);
    expect(get().academyAction({kind:'secondTeam',id:p.id}).ok).toBe(true);
    const before = get(), home = academyTeamId('xlg');
    const old = before.youthAcademy.secondTeam![id]!;
    useCareerStore.setState({youthAcademy:{...before.youthAcademy, secondTeam:{[id]:{
      ...old, fixtures:['old-estimate'], wins:1, rounds:21, points:147*21, mentored:0,
    }}}});
    const next = nextChallengersFixture(get().challengers!,home)!;
    expect(get().simulateChallengersFixture(next.id).ok).toBe(true);
    const updated = get();
    const actual = updated.youthAcademy.secondTeam?.[id]!;
    expect(actual).toMatchObject({source:'challengers',fixtures:[next.id]});
    expect(updated.youthAcademy.players.find(x=>x.id===p.id)?.youth.xp).toBeGreaterThan(p.youth.xp);
    expect(updated.teams.xlg?.roster).toEqual(before.teams.xlg?.roster);
    expect(updated.matchReports).toBe(before.matchReports);
    expect(updated.clubFinance).toBe(before.clubFinance);
    const report = getChallengersFixture(updated.challengers!,next.id)?.league.reports[next.id]!;
    expect(report.maps.every(map=>map[3]==='quick')).toBe(true);
    expect(get().simulateChallengersFixture(next.id).ok).toBe(false);
    expect(get().youthAcademy.secondTeam?.[id]).toBe(actual);
  });
});
