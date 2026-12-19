import { beforeEach, describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import { useCareerStore } from '../store';
import type { LivePlayerState, Team } from '../types';
import {
  BUY_PHASE_DURATION_SEC,
  FIXED_DT,
  MatchSimulator,
  applyBPVetoAction,
  autoCompleteBPVeto,
  buildAutoMatchDrafts,
  chooseAIBanMap,
  chooseAIPickMap,
  chooseAISide,
  computeShotModifiers,
  createInitialBPVetoState,
  diagnoseTeamComposition,
  distance,
  draftAgentsForMap,
  executeTeamBuyPhase,
  isPointWalkable,
  stepAIIfNeeded,
} from './index';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Phase 4: Pre-Match BO3 / BO5 BP, Side Pick & 5-Player Agent Draft', () => {
  it('completes 7-map BO3 Veto with AI coach logic (ban strong, pick own strong, pick biased side) and zero banned or duplicate maps', () => {
    const xlg = {
      ...TEAMS_BY_ID.xlg!,
      mapMastery: {
        abyss: 94,
        bind: 76,
        corrode: 72,
        haven: 82,
        lotus: 68,
        summit: 74,
        sunset: 79,
        ascent: 80,
      },
    } satisfies Team;
    const edg = {
      ...TEAMS_BY_ID.edg!,
      mapMastery: {
        abyss: 70,
        bind: 92,
        corrode: 84,
        haven: 78,
        lotus: 86,
        summit: 73,
        sunset: 77,
        ascent: 70,
      },
    } satisfies Team;

    // AI (EDG) should ban XLG's strongest active map (Abyss), pick EDG's strongest (Bind), and pick biased sides
    expect(
      chooseAIBanMap(edg, xlg, ['abyss', 'bind', 'corrode', 'haven', 'lotus', 'summit', 'sunset'])
        .mapId,
    ).toBe('abyss');
    expect(chooseAIPickMap(edg, xlg, ['bind', 'haven', 'lotus']).mapId).toBe('bind');
    expect(chooseAISide(edg, 'bind').stance).toBe('DEFEND');
    expect(chooseAISide(edg, 'lotus').stance).toBe('ATTACK');

    // Interactive 7-map BO3 flow: Ban A -> Ban B -> Pick A -> Side B -> Pick B -> Side A -> Ban A -> Ban B [auto Decider] -> Side
    let veto = createInitialBPVetoState({
      bestOf: 3,
      teamA: xlg,
      teamB: edg,
      userSide: 'A',
    });

    // Step 0: User (A) bans Lotus
    expect(veto.steps[veto.currentStepIndex]?.kind).toBe('BAN');
    veto = applyBPVetoAction(veto, { mapId: 'lotus' });
    expect(veto.bannedMaps).toEqual(['lotus']);

    // Step 1: AI (B) bans Abyss
    veto = stepAIIfNeeded(veto);
    expect(veto.bannedMaps).toContain('abyss');

    // Step 2: User (A) picks Sunset as Map 1
    expect(veto.steps[veto.currentStepIndex]?.kind).toBe('PICK');
    veto = applyBPVetoAction(veto, { mapId: 'sunset' });
    expect(veto.pickedMaps[0]?.mapId).toBe('sunset');

    // Auto-complete remaining steps (Side B -> Pick B -> Side A -> Ban A -> Ban B -> Side Decider)
    veto = autoCompleteBPVeto(veto);
    expect(veto.completed).toBe(true);
    expect(veto.pickedMaps).toHaveLength(3);
    expect(new Set(veto.pickedMaps.map((p) => p.mapId)).size).toBe(3);
    expect(veto.pickedMaps.every((p) => p.startingAttackSide !== null)).toBe(true);
    expect(veto.pickedMaps.some((p) => p.mapId === 'lotus')).toBe(false);
    expect(veto.pickedMaps.some((p) => p.mapId === 'ascent')).toBe(false);
  });

  it('completes upper-finalist BO5 veto (Ban A -> Ban A -> 4 picks + decider) with zero duplicates or retired maps', () => {
    const xlg = TEAMS_BY_ID.xlg!;
    const edg = TEAMS_BY_ID.edg!;

    const veto = createInitialBPVetoState({
      bestOf: 5,
      teamA: xlg,
      teamB: edg,
      userSide: 'A',
      upperBracketAdvantageTeamA: true,
      firstPickSide: 'B', // upper finalist elected to choose sides on maps 1, 3 and 5
    });
    expect(veto.steps[veto.steps.length - 1]?.actor).toBe('A');

    const completed = autoCompleteBPVeto(veto);
    expect(completed.completed).toBe(true);
    expect(completed.pickedMaps).toHaveLength(5);
    expect(completed.bannedMaps).toHaveLength(2);
    expect(new Set(completed.pickedMaps.map((p) => p.mapId)).size).toBe(5);
    expect(completed.pickedMaps.some((p) => p.mapId === 'ascent')).toBe(false);
    expect(completed.pickedMaps.every((p) => p.startingAttackSide !== null)).toBe(true);

    const drafts = buildAutoMatchDrafts(completed);
    expect(drafts).toHaveLength(5);
  });

  it('passes custom 5-player agent drafts and starting sides into MatchSimulator and diagnoses missing roles', () => {
    const xlg = TEAMS_BY_ID.xlg!;
    const edg = TEAMS_BY_ID.edg!;

    // Synergy diagnostic detects missing Controller/Smoke & Initiator when stacking 5 Duelists
    const badDiag = diagnoseTeamComposition(
      ['jett', 'raze', 'neon', 'iso', 'yoru'],
      'ascent',
    );
    expect(badDiag.hasSmoke).toBe(false);
    expect(badDiag.hasRecon).toBe(false);
    expect(badDiag.warnings.length).toBeGreaterThanOrEqual(3);

    const aiDraft = draftAgentsForMap(edg, 'lotus');
    expect(new Set(Object.values(aiDraft)).size).toBe(5);

    const customTeamAAgents: Record<string, string> = {
      [xlg.roster[0]!.id]: 'neon',
      [xlg.roster[1]!.id]: 'breach',
      [xlg.roster[2]!.id]: 'astra',
      [xlg.roster[3]!.id]: 'vyse',
      [xlg.roster[4]!.id]: 'fade',
    };

    const sim = new MatchSimulator({
      matchId: 'phase4-draft-into-sim',
      teamA: xlg,
      teamB: edg,
      bestOf: 3,
      controlledSide: 'A',
      mapDrafts: [
        {
          mapId: 'lotus',
          startingAttackSide: 'B',
          teamAAgents: customTeamAAgents,
          teamBAgents: aiDraft,
        },
        {
          mapId: 'ascent',
          startingAttackSide: 'A',
          teamAAgents: draftAgentsForMap(xlg, 'ascent'),
          teamBAgents: draftAgentsForMap(edg, 'ascent'),
        },
        {
          mapId: 'bind',
          startingAttackSide: 'B',
        },
      ],
      buyPhaseDurationSec: BUY_PHASE_DURATION_SEC,
      rng: createSeededRng(2026),
    });

    const snap = sim.getSnapshot();
    expect(snap.map.id).toBe('lotus');
    expect(snap.initialAttackingSide).toBe('B');
    expect(snap.round.attackingSide).toBe('B');
    for (const player of xlg.roster) {
      expect(snap.playersById[player.id]?.agentId).toBe(customTeamAAgents[player.id]);
    }
    for (const player of edg.roster) {
      expect(snap.playersById[player.id]?.agentId).toBe(aiDraft[player.id]);
    }
  });
});

describe('Phase 4: Coach Economy Override, Micro Orders, Map Pings, Timeouts & Playbook', () => {
  beforeEach(() => {
    useCareerStore.getState().resetStore();
  });

  it('re-runs buy phase immediately when coach changes buy order during BUY_PHASE and keeps receipts consistent', () => {
    const xlg = TEAMS_BY_ID.xlg!;
    const edg = TEAMS_BY_ID.edg!;

    // Give players Round 4 credits via executeTeamBuyPhase verification + MatchSimulator BUY_PHASE
    const rosterById = Object.fromEntries(xlg.roster.map((p) => [p.id, p]));
    const basePlayers: LivePlayerState[] = xlg.roster.map((p) => ({
      playerId: p.id,
      handle: p.handle,
      teamSide: 'A',
      agentId: p.agentPool[0]!,
      hp: 100,
      armor: 0,
      credits: 4800,
      alive: false,
      kills: 0,
      deaths: 0,
      assists: 0,
      weaponId: 'classic',
      hasSpike: false,
      ultPoints: 2,
      maxUltPoints: 8,
      position: { x: 500, y: 725 },
      facingRad: -Math.PI / 2,
      microCommand: 'AUTO',
    }));

    const ecoBuy = executeTeamBuyPhase({
      players: basePlayers,
      rosterById,
      side: 'A',
      roundNumber: 4,
      ownScore: 1,
      oppScore: 2,
      lossStreak: 1,
      wonPreviousRound: false,
      overrideOrder: 'ECO',
    });
    const fullBuy = executeTeamBuyPhase({
      players: basePlayers,
      rosterById,
      side: 'A',
      roundNumber: 4,
      ownScore: 1,
      oppScore: 2,
      lossStreak: 1,
      wonPreviousRound: false,
      overrideOrder: 'FULL_BUY',
    });
    expect(ecoBuy.economy.buyStrategy).toBe('ECO');
    expect(fullBuy.economy.buyStrategy).toBe('FULL_BUY');
    expect(fullBuy.economy.totalSpent).toBeGreaterThan(ecoBuy.economy.totalSpent + 8000);

    // Now test live mid-BUY_PHASE coach switching inside MatchSimulator (Round 2+)
    const sim = new MatchSimulator({
      matchId: 'phase4-buy-override',
      teamA: xlg,
      teamB: edg,
      bestOf: 3,
      mapOrder: ['ascent', 'bind', 'haven'],
      buyPhaseDurationSec: BUY_PHASE_DURATION_SEC,
      roundEndDurationSec: 0,
      rng: createSeededRng(101),
    });

    // Advance Round 1 to reach Round 2 BUY_PHASE (with real earned credits)
    sim.skipBuyPhase();
    sim.fastForwardRound();
    const r2Buy = sim.getSnapshot();
    expect(r2Buy.phase).toBe('BUY_PHASE');
    expect(r2Buy.round.roundNumber).toBe(2);

    // Switch Team A to ECO -> immediately saves credits and downgrades guns
    expect(sim.setCoachBuyOrder('A', 'ECO')).toBe(true);
    const afterEco = sim.getSnapshot();
    expect(afterEco.coachBuyOrder).toBe('ECO');
    expect(afterEco.round.teamAEconomy?.buyStrategy).toBe('ECO');
    const ecoSpent = afterEco.round.teamAEconomy?.totalSpent ?? 0;

    // Switch back to FORCE_BUY inside the exact same BUY_PHASE -> preBuyBaseline restores credits and buys weapons immediately
    expect(sim.setCoachBuyOrder('A', 'FORCE_BUY')).toBe(true);
    const afterForce = sim.getSnapshot();
    expect(afterForce.coachBuyOrder).toBe('FORCE_BUY');
    expect(afterForce.round.teamAEconomy?.buyStrategy).toBe('FORCE_BUY');
    expect(afterForce.round.teamAEconomy!.totalSpent).toBeGreaterThan(ecoSpent);

    for (const p of afterForce.players.filter((pl) => pl.teamSide === 'A')) {
      expect(p.buyDetail?.creditsRemaining).toBe(p.credits);
    }

    // Enter LIVE_ROUND and verify players retain the exact force-bought weapons
    sim.skipBuyPhase();
    const live = sim.getSnapshot();
    expect(live.phase).toBe('LIVE_ROUND');
    expect(
      live.players
        .filter((p) => p.teamSide === 'A')
        .some((p) => p.weaponId !== 'classic'),
    ).toBe(true);
  });

  it('drives real AI movement & behavior from micro orders, team tactics, and walkable map pings', () => {
    const xlg = TEAMS_BY_ID.xlg!;
    const edg = TEAMS_BY_ID.edg!;

    const sim = new MatchSimulator({
      matchId: 'phase4-micro-ping',
      teamA: xlg,
      teamB: edg,
      bestOf: 3,
      mapOrder: ['ascent', 'bind', 'haven'],
      buyPhaseDurationSec: 0,
      roundEndDurationSec: 0,
      rng: createSeededRng(77),
    });

    const p0 = sim.getSnapshot().players.find((p) => p.teamSide === 'A')!;
    const p1 = sim.getSnapshot().players.filter((p) => p.teamSide === 'A')[1]!;
    const startPos = { ...p0.position };

    // 1. Hold Angle micro command keeps player stationary & holding angle
    sim.setPlayerMicroCommand(p1.playerId, 'HOLD_ANGLE');
    // 2. Map Ping (even near unwalkable corner {x:15, y:15} or valid mid node) snaps cleanly to walkable & guides player
    const midDest = MAPS_BY_ID.ascent.navNodes.find((n) => n.zone === 'Mid')!.position;
    sim.addTacticalMarker({
      id: 'mk-test-1',
      teamSide: 'A',
      targetPlayerId: p0.playerId,
      position: midDest,
      label: 'Test Mid Ping',
      createdAtMs: Date.now(),
    });
    sim.addTacticalMarker({
      id: 'mk-unwalkable',
      teamSide: 'A',
      targetPlayerId: 'TEAM',
      position: { x: 10, y: 10 },
      label: 'Snap Walkable',
      createdAtMs: Date.now(),
    });

    const markersSnap = sim.getSnapshot().tacticalMarkers;
    const teamMk = markersSnap.find((m) => m.targetPlayerId === 'TEAM')!;
    expect(isPointWalkable(MAPS_BY_ID.ascent, teamMk.position, 0)).toBe(true);

    const startDist = distance(startPos, midDest);
    for (let i = 0; i < 120; i += 1) {
      sim.stepFixedTick(FIXED_DT);
    }

    const afterStep = sim.getSnapshot();
    const movedP0 = afterStep.playersById[p0.playerId]!;
    const heldP1 = afterStep.playersById[p1.playerId]!;
    expect(distance(movedP0.position, midDest)).toBeLessThan(startDist - 35);
    expect(heldP1.microCommand).toBe('HOLD_ANGLE');
    expect(heldP1.intentLabel).toContain('架枪');

    // 3. Team tactic EXECUTE_B switches target site to B and enters EXECUTE phase immediately
    sim.clearTacticalMarkers('A');
    sim.setTeamTactic('A', 'EXECUTE_B');
    const afterExec = sim.getSnapshot();
    expect(afterExec.teamTactic).toBe('EXECUTE_B');
    expect(afterExec.round.targetSite).toBe('B');
    expect(afterExec.round.tacticalPhase).toBe('EXECUTE');
  });

  it('enforces 2 timeouts per half (+1 OT) and activates/expires 4-choose-1 buffs after 3 rounds', () => {
    const xlg = TEAMS_BY_ID.xlg!;
    const edg = TEAMS_BY_ID.edg!;

    // Verify combat modifier boost for ANTI_ECO_PROTOCOL & CLUTCH_COMPOSURE
    const dummy = {
      playerId: xlg.roster[0]!.id,
      handle: 'ZmjjKK',
      teamSide: 'A' as const,
      agentId: 'jett',
      hp: 100,
      armor: 50,
      credits: 4500,
      alive: true,
      kills: 0,
      deaths: 0,
      assists: 0,
      weaponId: 'vandal',
      hasSpike: false,
      ultPoints: 0,
      maxUltPoints: 8,
      position: { x: 500, y: 500 },
      facingRad: 0,
      microCommand: 'AUTO' as const,
    };
    const baseMod = computeShotModifiers({
      shooter: dummy,
      target: { ...dummy, playerId: 'b', teamSide: 'B' },
      distanceUnits: 120,
      los: 'clear',
      shooterMoving: false,
      targetMoving: true,
      isRefragOpportunity: true,
      isClutchPlayer: true,
    });
    const boostedMod = computeShotModifiers({
      shooter: dummy,
      target: { ...dummy, playerId: 'b', teamSide: 'B' },
      distanceUnits: 120,
      los: 'clear',
      shooterMoving: false,
      targetMoving: true,
      isRefragOpportunity: true,
      isClutchPlayer: true,
      replayHabitsBuff: true,
      composureBuff: true,
    });
    expect(boostedMod.hitChance).toBeGreaterThan(baseMod.hitChance);

    const sim = new MatchSimulator({
      matchId: 'phase4-timeout-test',
      teamA: xlg,
      teamB: edg,
      bestOf: 3,
      mapOrder: ['ascent', 'bind', 'haven'],
      buyPhaseDurationSec: 0,
      roundEndDurationSec: 0,
      rng: createSeededRng(555),
    });

    // Timeout #1 in Round 1
    expect(sim.requestTacticalTimeout('A')).toBe(true);
    let snap = sim.getSnapshot();
    expect(snap.phase).toBe('TACTICAL_TIMEOUT');
    expect(snap.paused).toBe(true);
    expect(snap.timeout.teamATimeoutsLeft).toBe(1);

    sim.applyTimeoutBuff('A', 'ANTI_ECO_PROTOCOL');
    snap = sim.getSnapshot();
    expect(snap.phase).toBe('LIVE_ROUND');
    expect(snap.paused).toBe(false);
    expect(snap.timeout.teamABuff?.buff).toBe('ANTI_ECO_PROTOCOL');
    expect(snap.timeout.teamABuff?.remainingRounds).toBe(3);

    // Finish Round 1 -> Round 2 still has buff (remainingRounds = 2)
    sim.fastForwardRound();
    snap = sim.getSnapshot();
    expect(snap.round.roundNumber).toBe(2);
    expect(snap.timeout.teamABuff?.remainingRounds).toBe(2);

    // Finish Round 2 -> Round 3 last active round
    sim.fastForwardRound();
    snap = sim.getSnapshot();
    expect(snap.round.roundNumber).toBe(3);
    expect(snap.timeout.teamABuff?.remainingRounds).toBe(1);
    sim.fastForwardRound();
    snap = sim.getSnapshot();
    expect(snap.round.roundNumber).toBe(4);
    expect(snap.timeout.teamABuff).toBeNull();

    // Timeout #2 in Half 1 -> succeeds; Timeout #3 in Half 1 -> blocked!
    expect(sim.requestTacticalTimeout('A')).toBe(true);
    sim.applyTimeoutBuff('A', 'UTILITY_SYNC');
    expect(sim.getSnapshot().timeout.teamATimeoutsLeft).toBe(0);
    expect(sim.requestTacticalTimeout('A')).toBe(false);

    // OT grants +1 timeout
    const otSim = new MatchSimulator({
      matchId: 'phase4-timeout-ot',
      teamA: xlg,
      teamB: edg,
      bestOf: 3,
      mapOrder: ['ascent'],
      initialScore: { teamARounds: 12, teamBRounds: 12, roundNumber: 25 },
      buyPhaseDurationSec: 0,
      roundEndDurationSec: 0,
    });
    expect(otSim.getSnapshot().timeout.teamATimeoutsLeft).toBe(3);
  });

  it('persists custom Playbooks in useCareerStore across save/load and invokes them in MatchSimulator', async () => {
    const store = useCareerStore.getState();
    store.startNewCareer('xlg', 'phase4-playbook-slot');

    const xlg = useCareerStore.getState().teams.xlg!;
    const saved = store.savePlaybook({
      name: '亚海悬城 B区快速夹击',
      mapId: 'ascent',
      side: 'Attack',
      targetSite: 'B',
      teamTactic: 'EXECUTE_B',
      paceStyle: 'FAST_EXEC',
      roleAssignments: [
        { slotIndex: 0, playerId: xlg.roster[0]!.id, handle: xlg.roster[0]!.handle, microCommand: 'AGGRESSIVE_PEEK' },
        { slotIndex: 1, playerId: xlg.roster[1]!.id, handle: xlg.roster[1]!.handle, microCommand: 'REFRAG' },
        { slotIndex: 4, playerId: xlg.roster[4]!.id, handle: xlg.roster[4]!.handle, microCommand: 'LURK' },
      ],
      description: '快攻B区+单摸A门断后',
      waypoints: [],
      preferredAgents: ['jett', 'omen', 'sova', 'kayo', 'killjoy'],
    });

    expect(useCareerStore.getState().customPlaybooks).toHaveLength(1);
    await store.saveCurrentCareer();
    store.resetStore();
    expect(useCareerStore.getState().customPlaybooks).toHaveLength(0);

    const loaded = await useCareerStore
      .getState()
      .loadCareerFromSlot('phase4-playbook-slot');
    expect(loaded).toBe(true);
    const loadedPlaybooks = useCareerStore.getState().customPlaybooks;
    expect(loadedPlaybooks).toHaveLength(1);
    expect(loadedPlaybooks[0]?.id).toBe(saved.id);
    expect(loadedPlaybooks[0]?.targetSite).toBe('B');

    const sim = new MatchSimulator({
      matchId: 'phase4-playbook-sim',
      teamA: xlg,
      teamB: TEAMS_BY_ID.edg!,
      bestOf: 3,
      mapOrder: ['ascent', 'bind', 'haven'],
      buyPhaseDurationSec: 0,
      roundEndDurationSec: 0,
    });
    sim.applyPlaybook('A', loadedPlaybooks[0]!);
    const snap = sim.getSnapshot();
    expect(snap.round.targetSite).toBe('B');
    expect(snap.round.tacticalPhase).toBe('EXECUTE');
    expect(snap.playersById[xlg.roster[0]!.id]?.microCommand).toBe('AGGRESSIVE_PEEK');
    expect(snap.playersById[xlg.roster[1]!.id]?.microCommand).toBe('REFRAG');
    expect(snap.playersById[xlg.roster[4]!.id]?.microCommand).toBe('LURK');

    await useCareerStore.getState().deleteSaveSlot('phase4-playbook-slot');
  });
});
