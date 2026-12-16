import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import { simulateSingleMapScore } from '../store';
import type { LivePlayerState, MapId, Point2D, Team } from '../types';
import {
  BUY_PHASE_DURATION_SEC,
  CombatResolver,
  FIXED_DT,
  MatchSimulator,
  ROUND_TIME_SEC,
  SIDEARM_WEAPON_IDS,
  TacticalAI,
  UtilitySystem,
  calculatePostRoundCredits,
  checkLineOfSight,
  computeShotModifiers,
  determineTeamBuyStrategy,
  executeTeamBuyPhase,
  getLossStreakBonus,
  getRoundStartCredits,
  isPointWalkable,
  runHeadlessMap,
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

function makeLivePlayer(
  overrides: Partial<LivePlayerState> & { playerId: string; agentId: string },
): LivePlayerState {
  return {
    handle: overrides.playerId,
    teamSide: 'A',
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
    position: { x: 500, y: 725 },
    facingRad: -Math.PI / 2,
    microCommand: 'AUTO',
    utilityCharges: { C: 1, Q: 2, E: 1 },
    ...overrides,
  };
}

describe('Phase 3 EconomyManager (Valorant Authentic Rules)', () => {
  it('enforces pistol 800, overtime 5000, win +3000, loss streaks 1900/2400/2900, plant +300, kill +200, save +1000, cap 9000', () => {
    expect(getRoundStartCredits(1, 3500)).toBe(800);
    expect(getRoundStartCredits(13, 8200)).toBe(800);
    expect(getRoundStartCredits(25, 1200)).toBe(5000);
    expect(getRoundStartCredits(28, 7000)).toBe(5000);
    expect(getRoundStartCredits(5, 9500)).toBe(9000);

    expect(getLossStreakBonus(1)).toBe(1900);
    expect(getLossStreakBonus(2)).toBe(2400);
    expect(getLossStreakBonus(3)).toBe(2900);
    expect(getLossStreakBonus(5)).toBe(2900);

    // Win + Plant + 2 Kills
    expect(
      calculatePostRoundCredits({
        currentCredits: 1000,
        wonRound: true,
        survived: true,
        lossStreakAfterRound: 0,
        spikePlanted: true,
        isAttacking: true,
        killsInRound: 2,
      }),
    ).toBe(1000 + 3000 + 300 + 400);

    // Loss streak 1, 2, 3 (died)
    expect(
      calculatePostRoundCredits({
        currentCredits: 200,
        wonRound: false,
        survived: false,
        lossStreakAfterRound: 1,
        spikePlanted: false,
        isAttacking: false,
      }),
    ).toBe(2100);
    expect(
      calculatePostRoundCredits({
        currentCredits: 200,
        wonRound: false,
        survived: false,
        lossStreakAfterRound: 2,
        spikePlanted: false,
        isAttacking: false,
      }),
    ).toBe(2600);
    expect(
      calculatePostRoundCredits({
        currentCredits: 200,
        wonRound: false,
        survived: false,
        lossStreakAfterRound: 3,
        spikePlanted: false,
        isAttacking: false,
      }),
    ).toBe(3100);

    // Loser survived (saved weapon): flat +1000 instead of loss streak bonus, still gets +300 plant if attacker
    expect(
      calculatePostRoundCredits({
        currentCredits: 500,
        wonRound: false,
        survived: true,
        lossStreakAfterRound: 3,
        spikePlanted: true,
        isAttacking: true,
      }),
    ).toBe(500 + 1000 + 300);

    // Cap at 9000
    expect(
      calculatePostRoundCredits({
        currentCredits: 8000,
        wonRound: true,
        survived: true,
        lossStreakAfterRound: 0,
        spikePlanted: true,
        isAttacking: true,
      }),
    ).toBe(9000);
  });

  it('retains surviving player weapon/armor and runs role-appropriate Full Buy / Eco / Pistol', () => {
    const xlg = TEAMS_BY_ID.xlg!;
    const rosterById = Object.fromEntries(xlg.roster.map((p) => [p.id, p]));

    const pistolPlayers = xlg.roster.map((p) =>
      makeLivePlayer({
        playerId: p.id,
        handle: p.handle,
        agentId: p.agentPool[0]!,
        credits: 5000,
        weaponId: 'vandal',
        armor: 50,
      }),
    );

    // Round 1 resets to 800 credits & pistol buy
    const r1 = executeTeamBuyPhase({
      players: pistolPlayers,
      rosterById,
      side: 'A',
      roundNumber: 1,
      ownScore: 0,
      oppScore: 0,
      lossStreak: 0,
      wonPreviousRound: false,
    });
    expect(r1.economy.buyStrategy).toBe('PISTOL');
    expect(r1.players.every((p) => p.credits <= 800)).toBe(true);

    // Round 4 Full Buy with a survivor keeping Vandal & 32 armor
    const richPlayers = xlg.roster.map((p, idx) =>
      makeLivePlayer({
        playerId: p.id,
        handle: p.handle,
        agentId: idx === 0 ? 'jett' : p.agentPool[0]!,
        credits: idx === 0 ? 6400 : 4800,
        alive: idx === 1, // 2nd player survived previous round with Phantom + 32 armor
        weaponId: idx === 1 ? 'phantom' : 'classic',
        armor: idx === 1 ? 32 : 0,
      }),
    );

    expect(
      determineTeamBuyStrategy({
        players: richPlayers,
        roundNumber: 4,
        ownScore: 1,
        oppScore: 2,
        lossStreak: 1,
        wonPreviousRound: false,
      }),
    ).toBe('FULL_BUY');

    const r4 = executeTeamBuyPhase({
      players: richPlayers,
      rosterById,
      side: 'A',
      attacking:false,
      rng:()=>.40,
      roundNumber: 4,
      ownScore: 1,
      oppScore: 2,
      lossStreak: 1,
      wonPreviousRound: false,
    });
    expect(r4.economy.buyStrategy).toBe('FULL_BUY');
    // Jett with 6400 credits buys Operator
    expect(r4.players[0]!.weaponId).toBe('operator');
    // Survivor kept Phantom without re-paying 2900
    expect(r4.players[1]!.weaponId).toBe('phantom');
    expect(r4.players[1]!.credits).toBeGreaterThan(2500);

    // Chamber Headhunter Q bullets are capped realistically (<=3 with rifle, <=4 overall)
    const chamber = makeLivePlayer({
      playerId: 'chamber-1',
      agentId: 'chamber',
      credits: 6000,
    });
    const rChamber = executeTeamBuyPhase({
      players: [chamber],
      rosterById: { 'chamber-1': rosterById['p0']! },
      side: 'A',
      roundNumber: 4,
      ownScore: 1,
      oppScore: 2,
      lossStreak: 1,
      wonPreviousRound: false,
    });
    const detail = rChamber.players[0]!.buyDetail!;
    expect(detail.utilityPurchased.Q).toBeLessThanOrEqual(3);
    expect(detail.utilityTotalCharges.Q).toBeLessThanOrEqual(4);
    const uiAbilityItems = detail.utilityPurchased.C + (detail.utilityPurchased.Q > 0 ? 1 : 0) + detail.utilityPurchased.E;
    expect(uiAbilityItems).toBeLessThanOrEqual(4);
  });
});

describe('Phase 3 UtilitySystem & KAY/O Suppression Counter', () => {
  it('blocks LOS with smoke spheres, blinds facing targets with flash, and suppresses/cancels Killjoy Lockdown via KAY/O knife', () => {
    const ascent = MAPS_BY_ID.ascent;
    const util = new UtilitySystem();

    const omen = makeLivePlayer({
      playerId: 'atk-omen',
      teamSide: 'A',
      agentId: 'omen',
      position: { x: 855, y: 565 },
    });
    const kayo = makeLivePlayer({
      playerId: 'atk-kayo',
      teamSide: 'A',
      agentId: 'kayo',
      position: { x: 398, y: 294 },
    });
    const kj = makeLivePlayer({
      playerId: 'def-kj',
      teamSide: 'B',
      agentId: 'killjoy',
      position: { x: 350, y: 150 },
      ultPoints: 9,
      maxUltPoints: 9,
      facingRad: Math.PI / 2, // facing south toward A entrance
    });

    const players = [omen, kayo, kj];

    // 1. Omen throws smoke between (805, 565) and (905, 565)
    expect(
      util.queueAbilityCast({
        caster: omen,
        slot: 'E',
        targetPos: { x: 855, y: 565 },
        overrideRadius: 42,
        delaySec: 0.1,
      }),
    ).toBe(true);

    // 2. Killjoy casts Lockdown
    expect(
      util.queueAbilityCast({
        caster: kj,
        slot: 'X',
        targetPos: { x: 350, y: 150 },
        delaySec: 0.1,
      }),
    ).toBe(true);

    for (let i = 0; i < 15; i++) {
      util.tick(FIXED_DT, ascent, players);
    }

    expect(
      checkLineOfSight(ascent, { x: 805, y: 565 }, { x: 905, y: 565 }, util.activeUtilities),
    ).toBe('smoke');
    expect(util.activeUtilities.some((u) => u.utilityType === 'lockdown')).toBe(true);

    // 3. KAY/O throws ZERO/point knife near Killjoy -> cancels Lockdown & silences Killjoy
    expect(
      util.queueAbilityCast({
        caster: kayo,
        slot: 'E',
        targetPos: { x: 355, y: 155 },
        delaySec: 0.1,
      }),
    ).toBe(true);

    let cancelTriggered = false;
    for (let i = 0; i < 15; i++) {
      const notes = util.tick(FIXED_DT, ascent, players);
      if (notes.some((n) => n.kind === 'LOCKDOWN_CANCELLED')) {
        cancelTriggered = true;
      }
    }

    expect(cancelTriggered).toBe(true);
    expect(util.activeUtilities.some((u) => u.utilityType === 'lockdown')).toBe(false);
    expect(kj.silencedTimer).toBeGreaterThan(5);
    expect(util.canCastAbility(kj, 'Q')).toBe(false);

    // 4. Flashbang blinds unoccluded facing enemy
    expect(
      util.queueAbilityCast({
        caster: kayo,
        slot: 'Q',
        targetPos: { x: 365, y: 185 },
        delaySec: 0.1,
      }),
    ).toBe(true);
    for (let i = 0; i < 15; i++) {
      util.tick(FIXED_DT, ascent, players);
    }
    expect(kj.blindTimer).toBeGreaterThan(1.0);
  });
});

describe('Phase 3 CombatResolver (Refrag, Smoke/Flash Penalties, Holding Angle, Weapon Pickup)', () => {
  it('enforces smoke/flash/refrag/holding-angle modifiers and drops/picks up high-value weapons', () => {
    const ascent = MAPS_BY_ID.ascent;
    const xlg = TEAMS_BY_ID.xlg!;
    const rosterById = Object.fromEntries(xlg.roster.map((p) => [p.id, p]));

    const shooter = makeLivePlayer({
      playerId: xlg.roster[0]!.id,
      handle: 'ZmjjKK',
      teamSide: 'A',
      agentId: 'jett',
      weaponId: 'vandal',
      position: { x: 815, y: 565 },
      facingRad: 0,
    });
    const target = makeLivePlayer({
      playerId: 'def-1',
      teamSide: 'B',
      agentId: 'omen',
      weaponId: 'phantom',
      position: { x: 895, y: 565 },
      facingRad: Math.PI,
    });

    const clearHold = computeShotModifiers({
      shooter,
      target,
      shooterProfile: rosterById[shooter.playerId],
      distanceUnits: 120,
      los: 'clear',
      shooterMoving: false,
      targetMoving: true,
      isRefragOpportunity: false,
      isClutchPlayer: false,
    });
    const movingVsStatic = computeShotModifiers({
      shooter,
      target,
      shooterProfile: rosterById[shooter.playerId],
      distanceUnits: 120,
      los: 'clear',
      shooterMoving: true,
      targetMoving: false,
      isRefragOpportunity: false,
      isClutchPlayer: false,
    });
    const throughSmoke = computeShotModifiers({
      shooter,
      target,
      shooterProfile: rosterById[shooter.playerId],
      distanceUnits: 120,
      los: 'smoke',
      shooterMoving: false,
      targetMoving: false,
      isRefragOpportunity: false,
      isClutchPlayer: false,
    });
    const flashed = computeShotModifiers({
      shooter: { ...shooter, blindTimer: 1.5 },
      target,
      shooterProfile: rosterById[shooter.playerId],
      distanceUnits: 120,
      los: 'clear',
      shooterMoving: false,
      targetMoving: false,
      isRefragOpportunity: false,
      isClutchPlayer: false,
    });
    const refragBoost = computeShotModifiers({
      shooter,
      target,
      shooterProfile: rosterById[shooter.playerId],
      distanceUnits: 120,
      los: 'clear',
      shooterMoving: true,
      targetMoving: false,
      isRefragOpportunity: true,
      isClutchPlayer: false,
    });

    expect(clearHold.holdingAngleBonus).toBe(true);
    expect(clearHold.hitChance).toBeGreaterThan(movingVsStatic.hitChance);
    expect(throughSmoke.throughSmoke).toBe(true);
    expect(throughSmoke.hitChance).toBeLessThan(clearHold.hitChance * 0.4);
    expect(flashed.whileFlashed).toBe(true);
    expect(flashed.hitChance).toBeLessThan(clearHold.hitChance * 0.3);
    expect(refragBoost.refragBonus).toBe(true);
    expect(refragBoost.hitChance).toBeGreaterThan(movingVsStatic.hitChance);

    // Test Refrag kill & Weapon drop + auto-pickup
    const combat = new CombatResolver();
    const droppedWeapons: Array<{
      id: string;
      weaponId: string;
      position: Point2D;
      droppedAtRound: number;
    }> = [];

    // Ally died 0.8s ago to target
    combat.recordExternalDeath({
      victimId: 'ally-entry',
      victimSide: 'A',
      killerId: target.playerId,
      killerSide: 'B',
      position: { x: 830, y: 565 },
      timeSec: 10.0,
    });
    target.hp = 15;
    target.armor = 0;

    // Deterministic RNG ensuring hit
    const res = combat.step(0.5, {
      map: ascent,
      players: [shooter, target],
      rosterById,
      activeUtilities: [],
      droppedWeapons,
      roundNumber: 4,
      roundTimeSec: 10.8,
      firstBloodTaken: false,
      isPlayerMoving: () => false,
      isPlayerPlantingOrDefusing: () => false,
      rng: () => 0.01,
    });

    expect(res.kills).toHaveLength(1);
    expect(res.kills[0]!.event.isRefrag).toBe(true);
    expect(res.kills[0]!.event.isFirstBlood).toBe(true);
    expect(droppedWeapons).toHaveLength(1);
    expect(droppedWeapons[0]!.weaponId).toBe('phantom');

    // Eco ally with classic passes near dropped Phantom -> auto-upgrades!
    const ecoAlly = makeLivePlayer({
      playerId: 'eco-ally',
      teamSide: 'A',
      agentId: 'sova',
      weaponId: 'classic',
      position: { x: 890, y: 565 },
    });
    const pickups = combat.processWeaponPickups(
      [shooter, ecoAlly],
      droppedWeapons,
      () => false,
    );
    expect(pickups).toHaveLength(1);
    expect(ecoAlly.weaponId).toBe('phantom');
    expect(droppedWeapons).toHaveLength(0);
  });

  it('never fires through walls', () => {
    const ascent = MAPS_BY_ID.ascent;
    const combat = new CombatResolver();
    const pA = makeLivePlayer({
      playerId: 'pA',
      teamSide: 'A',
      agentId: 'jett',
      position: { x: 500, y: 496 },
      facingRad: 0,
    });
    const pB = makeLivePlayer({
      playerId: 'pB',
      teamSide: 'B',
      agentId: 'omen',
      position: { x: 550, y: 496 }, // Mid Courtyard Box sits between 500 and 550 at y=496
      facingRad: Math.PI,
    });

    const out = combat.step(1.0, {
      map: ascent,
      players: [pA, pB],
      rosterById: {},
      activeUtilities: [],
      droppedWeapons: [],
      roundNumber: 1,
      roundTimeSec: 15,
      firstBloodTaken: false,
      isPlayerMoving: () => false,
      isPlayerPlantingOrDefusing: () => false,
      rng: () => 0.01,
    });

    expect(out.shots).toHaveLength(0);
    expect(out.kills).toHaveLength(0);
  });
});

describe('Phase 3 TacticalAI Fake Defuse & Full Headless Map Simulation', () => {
  it('executes Fake Defuse (tap -> bait -> stick defuse) in 1v1 post-plant clutch', () => {
    const ascent = MAPS_BY_ID.ascent;
    const ai = new TacticalAI();
    const util = new UtilitySystem();
    const siteA = ascent.siteZones[0]!;

    const atk = makeLivePlayer({
      playerId: 'atk-1',
      handle: 'Smoggy',
      teamSide: 'A',
      agentId: 'omen',
      position: { x: 469, y: 185 }, // A Main post-plant spot (walkable and wall-occluded from official A plantPoint)
    });
    const def = makeLivePlayer({
      playerId: 'def-1',
      handle: 'ZmjjKK',
      teamSide: 'B',
      agentId: 'jett',
      position: { x: siteA.plantPoint.x, y: siteA.plantPoint.y },
    });

    ai.initRound({
      map: ascent,
      players: [atk, def],
      rosterById: {},
      attackingSide: 'A',
      roundNumber: 6,
      rng: createSeededRng(42),
    });

    let sawFakeDefuse = false;
    let sawBaitingAngle = false;
    let sawRealDefuseDone = false;

    // Simulate post-plant for 14s: tap -> baiting angle -> attacker swings & gets traded -> real defuse sticks
    for (let i = 0; i < 14 * 60; i++) {
      const out = ai.step({
        dt: FIXED_DT,
        map: ascent,
        players: [atk, def],
        attackingSide: 'A',
        roundTimeSec: 40 + i * FIXED_DT,
        phaseTimeRemainingSec: 40,
        spikePlanted: true,
        spikeSite: 'A',
        spikePosition: siteA.plantPoint,
        spikeTimerSec: 28 - i * FIXED_DT,
        utilities: util,
        tacticalMarkers: [],
      });
      if (out.fakeDefuseTriggered) {
        sawFakeDefuse = true;
      }
      if (ai.getPlan().fakeDefuseState.phase === 'BAITING_ANGLE') {
        sawBaitingAngle = true;
        // Attacker swung into defender's bait angle and got eliminated
        if (
          atk.alive &&
          checkLineOfSight(ascent, def.position, atk.position) === 'clear'
        ) {
          atk.alive = false;
          atk.hp = 0;
        }
      }
      if (out.spikeDefusedNow) {
        sawRealDefuseDone = true;
        break;
      }
    }

    expect(sawFakeDefuse).toBe(true);
    expect(sawBaitingAngle).toBe(true);
    expect(sawRealDefuseDone).toBe(true);
  });

  it('completes a full headless Valorant map (13+ rounds, halftime swap, zero NaN, zero wall clipping, complete telemetry)', () => {
    const xlg = TEAMS_BY_ID.xlg!;
    const edg = TEAMS_BY_ID.edg!;

    const sim = new MatchSimulator({
      matchId: 'test-full-map',
      teamA: xlg,
      teamB: edg,
      bestOf: 3,
      mapOrder: ['ascent', 'bind', 'lotus'],
      buyPhaseDurationSec: 0,
      roundEndDurationSec: 0,
      rng: createSeededRng(20260405),
    });

    let ticks = 0;
    let sawHalftimeAtkSwap = false;
    let maxWallViolations = 0;
    let sawNan = false;

    while (ticks < 400000 && sim.getSnapshot().bo3.currentMapIndex === 0 && sim.getSnapshot().phase !== 'MATCH_END') {
      sim.stepFixedTick(FIXED_DT);
      ticks += 1;

      if (ticks % 30 === 0) {
        const snap = sim.getSnapshot();
        if (snap.round.roundNumber === 13 && snap.round.attackingSide === 'B') {
          sawHalftimeAtkSwap = true;
        }
        if (
          Number.isNaN(snap.round.winProbabilityTeamA) ||
          Number.isNaN(snap.round.phaseTimeRemainingSec) ||
          Number.isNaN(snap.round.spikeTimerSec)
        ) {
          sawNan = true;
        }
        for (const p of snap.players) {
          if (
            Number.isNaN(p.position.x) ||
            Number.isNaN(p.position.y) ||
            Number.isNaN(p.hp) ||
            Number.isNaN(p.credits)
          ) {
            sawNan = true;
          }
          if (p.alive && !isPointWalkable(snap.map, p.position, 0)) {
            maxWallViolations += 1;
          }
        }
      }
    }

    const afterMap = sim.getSnapshot();
    expect(sawNan).toBe(false);
    expect(maxWallViolations).toBe(0);
    expect(afterMap.mapScoreRecords).toHaveLength(1);

    const mapRec = afterMap.mapScoreRecords[0]!;
    const maxScore = Math.max(mapRec.teamAScore, mapRec.teamBScore);
    const minScore = Math.min(mapRec.teamAScore, mapRec.teamBScore);
    expect(maxScore).toBeGreaterThanOrEqual(13);
    if (maxScore === 13) {
      expect(minScore).toBeLessThanOrEqual(11);
    } else {
      expect(maxScore - minScore).toBe(2);
    }
    if (mapRec.teamAScore + mapRec.teamBScore >= 13) {
      expect(sawHalftimeAtkSwap).toBe(true);
    }

    expect(afterMap.heatmapPoints.length).toBeGreaterThan(20);
    expect(afterMap.commentaryFeed.length).toBeGreaterThan(5);
    expect(afterMap.seriesTotals.length).toBe(10);
    expect(afterMap.seriesTotals.some((s) => s.kills > 0)).toBe(true);
  }, 15000);

  it.each([
    { mapId: 'bind' as const, seed: 1000 },
    { mapId: 'haven' as const, seed: 1001 },
    { mapId: 'lotus' as const, seed: 1002 },
  ])('runs runHeadlessMap cleanly on $mapId without NaN or deadlocks', ({ mapId, seed }) => {
    const xlg = TEAMS_BY_ID.xlg!;
    const edg = TEAMS_BY_ID.edg!;

    const snap = runHeadlessMap(xlg, edg, mapId, createSeededRng(seed));
    expect(snap.mapScoreRecords).toHaveLength(1);
    const rec = snap.mapScoreRecords[0]!;
    expect(rec.mapId).toBe(mapId);
    expect(Math.max(rec.teamAScore, rec.teamBScore)).toBeGreaterThanOrEqual(13);
    expect(snap.heatmapPoints.length).toBeGreaterThan(10);
  }, 15000);
});

describe('VCT 2026 Match Realism: 12-Round Swap, OT Swap, Map Side Bias & Map Mastery', () => {
  it('enforces strict Round 13 halftime reset (side swap, 800 credits, ultPoints=0) and round-by-round OT side swaps', () => {
    const xlg = TEAMS_BY_ID.xlg!;
    const edg = TEAMS_BY_ID.edg!;
    const rosterById = Object.fromEntries(xlg.roster.map((p) => [p.id, p]));

    // 1. Direct EconomyManager Round 13 full reset check
    const carriedRichPlayers = xlg.roster.map((p) =>
      makeLivePlayer({
        playerId: p.id,
        handle: p.handle,
        agentId: p.agentPool[0]!,
        credits: 9000,
        weaponId: 'operator',
        armor: 50,
        ultPoints: 7,
        alive: true,
      }),
    );
    const r13Buy = executeTeamBuyPhase({
      players: carriedRichPlayers,
      rosterById,
      side: 'A',
      roundNumber: 13,
      ownScore: 8,
      oppScore: 4,
      lossStreak: 2,
      wonPreviousRound: false,
    });
    expect(r13Buy.economy.buyStrategy).toBe('PISTOL');
    for (const p of r13Buy.players) {
      expect(p.ultPoints).toBe(0);
      expect(p.credits).toBeLessThanOrEqual(800);
      expect(SIDEARM_WEAPON_IDS.has(p.weaponId)).toBe(true);
      expect(p.armor).toBeLessThanOrEqual(25);
    }

    // 2. Full MatchSimulator Round 12 -> Round 13 transition check
    const sim = new MatchSimulator({
      matchId: 'test-halftime-swap',
      teamA: xlg,
      teamB: edg,
      bestOf: 3,
      mapOrder: ['ascent', 'bind', 'lotus'],
      buyPhaseDurationSec: 0,
      roundEndDurationSec: 0,
      rng: createSeededRng(20260405),
    });

    const roundAtkSides = new Map<number, 'A' | 'B'>();
    let r13Checked = false;
    let ticks = 0;

    while (
      ticks < 350000 &&
      sim.getSnapshot().bo3.currentMapIndex === 0 &&
      sim.getSnapshot().phase !== 'MATCH_END'
    ) {
      const snap = sim.getSnapshot();
      roundAtkSides.set(snap.round.roundNumber, snap.round.attackingSide);

      if (snap.round.roundNumber === 13 && !r13Checked) {
        r13Checked = true;
        expect(snap.round.attackingSide).toBe('B');
        expect(snap.round.half).toBe(2);
        expect(snap.round.sideSwapBanner?.kind).toBe('HALFTIME');
        for (const p of snap.players) {
          expect(p.ultPoints).toBe(0);
          expect(p.credits).toBeLessThanOrEqual(800);
          expect(SIDEARM_WEAPON_IDS.has(p.weaponId)).toBe(true);
        }
        // Spawn positions swapped: Team B (now ATK) is on the Attacker side (higher X on official Ascent)
        const teamBAvgX =
          snap.players
            .filter((p) => p.teamSide === 'B')
            .reduce((s, p) => s + p.position.x, 0) / 5;
        const teamAAvgX =
          snap.players
            .filter((p) => p.teamSide === 'A')
            .reduce((s, p) => s + p.position.x, 0) / 5;
        expect(teamBAvgX).toBeGreaterThan(teamAAvgX);
      }

      sim.stepFixedTick(FIXED_DT);
      ticks += 1;
    }

    expect(r13Checked).toBe(true);
    for (let r = 1; r <= 12; r += 1) {
      expect(roundAtkSides.get(r)).toBe('A');
    }

    // 3. Overtime (12-12) round-by-round side swap & $5000 economy check
    const otSim = new MatchSimulator({
      matchId: 'test-ot-swap',
      teamA: xlg,
      teamB: edg,
      bestOf: 3,
      mapOrder: ['ascent', 'bind', 'lotus'],
      buyPhaseDurationSec: 0,
      roundEndDurationSec: 0,
      initialScore: { teamARounds: 12, teamBRounds: 12, roundNumber: 25 },
      rng: createSeededRng(77),
    });

    const otAtkSides = new Map<number, 'A' | 'B'>();
    let otGuard = 0;
    const startSnap = otSim.getSnapshot();
    expect(startSnap.round.roundNumber).toBe(25);
    expect(startSnap.round.half).toBe('OT');
    expect(startSnap.round.attackingSide).toBe('A');
    expect(startSnap.round.sideSwapBanner?.kind).toBe('OVERTIME');
    expect(startSnap.round.teamAEconomy?.buyStrategy).toBe('OVERTIME');
    expect(startSnap.round.teamBEconomy?.buyStrategy).toBe('OVERTIME');

    while (
      otGuard < 200000 &&
      otSim.getSnapshot().bo3.currentMapIndex === 0 &&
      otSim.getSnapshot().phase !== 'MATCH_END'
    ) {
      const s = otSim.getSnapshot();
      otAtkSides.set(s.round.roundNumber, s.round.attackingSide);
      otSim.stepFixedTick(FIXED_DT);
      otGuard += 1;
    }

    expect(otAtkSides.get(25)).toBe('A');
    expect(otAtkSides.get(26)).toBe('B');
    if (otAtkSides.has(27)) {
      expect(otAtkSides.get(27)).toBe('A');
    }
    const otMapRec = otSim.getSnapshot().mapScoreRecords[0]!;
    expect(Math.abs(otMapRec.teamAScore - otMapRec.teamBScore)).toBe(2);
    expect(Math.max(otMapRec.teamAScore, otMapRec.teamBScore)).toBeGreaterThanOrEqual(14);
  }, 20000);

  it('statistically verifies authentic Ascent DEF bias, Lotus ATK bias, and mapMastery impact in round-by-round map simulation', () => {
    const baseTemplate = TEAMS_BY_ID.blg!;
    const makeClone = (
      id: string,
      overrides?: Partial<Team>,
    ): Team => ({
      ...baseTemplate,
      id,
      shortName: id.toUpperCase(),
      attackRating: 85,
      defenseRating: 85,
      mapMastery: {
        abyss: 80,
        bind: 80,
        corrode: 80,
        haven: 80,
        lotus: 80,
        summit: 80,
        sunset: 80,
        ascent: 80,
      },
      roster: baseTemplate.roster.map((p) => ({
        ...p,
        id: `${id}-${p.handle}`,
        teamId: id,
        aim: 85,
        gameSense: 85,
        clutch: 85,
        utility: 85,
        composure: 85,
        rating: 85,
      })),
      ...overrides,
    });

    const eqA = makeClone('eq-a');
    const eqB = makeClone('eq-b');
    const rng = createSeededRng(20261206);

    // 1. Ascent (defenseWinBias = 0.55): defender rounds > attacker rounds
    let ascentAtkWins = 0;
    let ascentDefWins = 0;
    for (let i = 0; i < 800; i += 1) {
      const rec = simulateSingleMapScore(eqA, eqB, 'ascent', rng);
      ascentAtkWins += rec.attackerRoundsWon ?? 0;
      ascentDefWins += rec.defenderRoundsWon ?? 0;
      expect(rec.half1Score).toBeDefined();
      expect(rec.half2Score).toBeDefined();
      expect(
        (rec.half1Score!.teamA + rec.half2Score!.teamA + (rec.overtimeScore?.teamA ?? 0)),
      ).toBe(rec.teamAScore);
    }
    const ascentDefRate = ascentDefWins / (ascentAtkWins + ascentDefWins);
    expect(ascentDefRate).toBeGreaterThan(0.525);

    // 2. Lotus (attackWinBias = 0.505) & Abyss (attackWinBias = 0.515): attacker rounds > defender rounds
    let lotusAtkWins = 0;
    let lotusDefWins = 0;
    for (let i = 0; i < 800; i += 1) {
      const rec = simulateSingleMapScore(eqA, eqB, 'lotus', rng);
      lotusAtkWins += rec.attackerRoundsWon ?? 0;
      lotusDefWins += rec.defenderRoundsWon ?? 0;
    }
    const lotusAtkRate = lotusAtkWins / (lotusAtkWins + lotusDefWins);
    expect(lotusAtkRate).toBeGreaterThan(0.5);

    let abyssAtkWins = 0;
    let abyssDefWins = 0;
    for (let i = 0; i < 800; i += 1) {
      const rec = simulateSingleMapScore(eqA, eqB, 'abyss', rng);
      abyssAtkWins += rec.attackerRoundsWon ?? 0;
      abyssDefWins += rec.defenderRoundsWon ?? 0;
    }
    const abyssAtkRate = abyssAtkWins / (abyssAtkWins + abyssDefWins);
    expect(abyssAtkRate).toBeGreaterThan(0.508);

    // 3. Strong Map Mastery (95) vs Weak Map Mastery (65) on identical OVR teams
    const strongBindTeam = makeClone('strong-a', {
      mapMastery: {
        abyss: 80,
        bind: 95,
        corrode: 80,
        haven: 80,
        lotus: 80,
        summit: 80,
        sunset: 80,
        ascent: 80,
      },
    });
    const weakBindTeam = makeClone('weak-b', {
      mapMastery: {
        abyss: 80,
        bind: 65,
        corrode: 80,
        haven: 80,
        lotus: 80,
        summit: 80,
        sunset: 80,
        ascent: 80,
      },
    });
    let strongWins = 0;
    for (let i = 0; i < 400; i += 1) {
      const rec = simulateSingleMapScore(strongBindTeam, weakBindTeam, 'bind', rng);
      if (rec.winnerId === strongBindTeam.id) strongWins += 1;
    }
    expect(strongWins / 400).toBeGreaterThan(0.75);
  });

  it('applies map side bias and mapMastery in 60fps computeShotModifiers', () => {
    const xlg = TEAMS_BY_ID.xlg!;
    const rosterById = Object.fromEntries(xlg.roster.map((p) => [p.id, p]));
    const shooter = makeLivePlayer({
      playerId: xlg.roster[0]!.id,
      handle: 'ZmjjKK',
      teamSide: 'A',
      agentId: 'jett',
      weaponId: 'vandal',
    });
    const target = makeLivePlayer({
      playerId: 'def-target',
      teamSide: 'B',
      agentId: 'omen',
      weaponId: 'phantom',
    });

    const ascentDef = computeShotModifiers({
      shooter,
      target,
      shooterProfile: rosterById[shooter.playerId],
      distanceUnits: 150,
      los: 'clear',
      shooterMoving: false,
      targetMoving: false,
      isRefragOpportunity: false,
      isClutchPlayer: false,
      shooterIsDefender: true,
      mapDefenseBias: MAPS_BY_ID.ascent.defenseWinBias,
      shooterMapMastery: 80,
      shooterStyleRating: 82,
    });
    const ascentAtk = computeShotModifiers({
      shooter,
      target,
      shooterProfile: rosterById[shooter.playerId],
      distanceUnits: 150,
      los: 'clear',
      shooterMoving: false,
      targetMoving: false,
      isRefragOpportunity: false,
      isClutchPlayer: false,
      shooterIsDefender: false,
      mapDefenseBias: MAPS_BY_ID.ascent.defenseWinBias,
      shooterMapMastery: 80,
      shooterStyleRating: 82,
    });
    expect(ascentDef.hitChance).toBeGreaterThan(ascentAtk.hitChance);

    const lotusAtk = computeShotModifiers({
      shooter,
      target,
      shooterProfile: rosterById[shooter.playerId],
      distanceUnits: 150,
      los: 'clear',
      shooterMoving: false,
      targetMoving: false,
      isRefragOpportunity: false,
      isClutchPlayer: false,
      shooterIsDefender: false,
      mapDefenseBias: MAPS_BY_ID.lotus.defenseWinBias,
      shooterMapMastery: 80,
      shooterStyleRating: 82,
    });
    const lotusDef = computeShotModifiers({
      shooter,
      target,
      shooterProfile: rosterById[shooter.playerId],
      distanceUnits: 150,
      los: 'clear',
      shooterMoving: false,
      targetMoving: false,
      isRefragOpportunity: false,
      isClutchPlayer: false,
      shooterIsDefender: true,
      mapDefenseBias: MAPS_BY_ID.lotus.defenseWinBias,
      shooterMapMastery: 80,
      shooterStyleRating: 82,
    });
    expect(lotusAtk.hitChance).toBeGreaterThan(lotusDef.hitChance);

    const strongMastery = computeShotModifiers({
      shooter,
      target,
      shooterProfile: rosterById[shooter.playerId],
      distanceUnits: 150,
      los: 'clear',
      shooterMoving: false,
      targetMoving: false,
      isRefragOpportunity: false,
      isClutchPlayer: false,
      shooterMapMastery: 95,
    });
    const weakMastery = computeShotModifiers({
      shooter,
      target,
      shooterProfile: rosterById[shooter.playerId],
      distanceUnits: 150,
      los: 'clear',
      shooterMoving: false,
      targetMoving: false,
      isRefragOpportunity: false,
      isClutchPlayer: false,
      shooterMapMastery: 65,
    });
    expect(strongMastery.hitChance).toBeGreaterThan(weakMastery.hitChance);
    expect(strongMastery.headshotChance).toBeGreaterThan(weakMastery.headshotChance);
  });
});

describe('Buy Phase Barriers, Economy Receipts & Zero Spawn-Peek Combat (All 4 Maps)', () => {
  it('enforces 10.0s BUY_PHASE with 0.5x/1x/2x/4x speed scaling, pause freeze, skipBuyPhase, and 100% consistent buy receipts', () => {
    const xlg = TEAMS_BY_ID.xlg!;
    const edg = TEAMS_BY_ID.edg!;

    const sim = new MatchSimulator({
      matchId: 'test-buy-phase',
      teamA: xlg,
      teamB: edg,
      bestOf: 3,
      mapOrder: ['ascent', 'bind', 'haven'],
      rng: createSeededRng(12345),
    });

    const initial = sim.getSnapshot();
    expect(initial.phase).toBe('BUY_PHASE');
    expect(initial.round.tacticalPhase).toBe('BUY');
    expect(initial.round.buyPhaseTotalSec).toBe(BUY_PHASE_DURATION_SEC);
    expect(initial.round.buyPhaseRemainingSec).toBe(10);
    expect(initial.round.phaseTimeRemainingSec).toBe(ROUND_TIME_SEC);
    expect(initial.killFeed).toHaveLength(0);

    // Economy receipts match actual player gear 100%
    for (const eco of [initial.round.teamAEconomy!, initial.round.teamBEconomy!]) {
      expect(eco).toBeDefined();
      expect(['PISTOL', 'ECO', 'SEMI', 'FORCE BUY', 'BONUS', 'FULL BUY']).toContain(eco.buyLabel);
      expect([1900, 2400, 2900]).toContain(eco.lossBonusTier);
      expect([1900, 2400, 2900]).toContain(eco.nextLossBonusTier);
    }

    const validateTeamEconomyConsistency = (side: 'A' | 'B') => {
      const snap = sim.getSnapshot();
      const teamPlayers = snap.players.filter((p) => p.teamSide === side);
      const eco = side === 'A' ? snap.round.teamAEconomy! : snap.round.teamBEconomy!;
      let sumSpent = 0;
      let sumCredits = 0;
      for (const p of teamPlayers) {
        const d = p.buyDetail!;
        expect(d).toBeDefined();
        expect(d.creditsRemaining).toBe(p.credits);
        expect(d.armorAmount).toBe(p.armor);
        expect(d.weaponSpent + d.armorSpent + d.utilitySpent).toBe(
          d.startingCredits - d.creditsRemaining,
        );
        expect(d.creditsSpent).toBe(d.weaponSpent + d.armorSpent + d.utilitySpent);
        if (d.primaryWeaponId) {
          expect(p.weaponId).toBe(d.primaryWeaponId);
        } else {
          expect(p.weaponId).toBe(d.sidearmId);
        }
        sumSpent += d.creditsSpent;
        sumCredits += d.creditsRemaining;
      }
      expect(eco.totalSpent).toBe(sumSpent);
      expect(eco.totalCredits).toBe(sumCredits);
    };
    validateTeamEconomyConsistency('A');
    validateTeamEconomyConsistency('B');

    // Pause freezes buy timer
    sim.setPaused(true);
    for (let i = 0; i < 30; i += 1) {
      sim.step(1 / 30);
    }
    expect(sim.getSnapshot().round.buyPhaseRemainingSec).toBe(10);

    // 2x speed consumes 5.0s real time to advance 10.0s game time (stop just before 5.0s, then finish)
    sim.setPaused(false);
    sim.setSimSpeed(2);
    for (let i = 0; i < 120; i += 1) {
      sim.step(0.02); // 120 * 0.02 * 2 = 4.8s game time
    }
    const midBuy = sim.getSnapshot();
    expect(midBuy.phase).toBe('BUY_PHASE');
    expect(midBuy.round.buyPhaseRemainingSec).toBeCloseTo(5.2, 1);
    expect(midBuy.round.phaseTimeRemainingSec).toBe(ROUND_TIME_SEC);
    expect(midBuy.killFeed).toHaveLength(0);

    // Advance remaining 5.2s at 4x (1.3s real time -> 5.2s game time)
    sim.setSimSpeed(4);
    for (let i = 0; i < 70; i += 1) {
      sim.step(0.02); // 70 * 0.02 * 4 = 5.6s game time
    }
    const afterDrop = sim.getSnapshot();
    expect(afterDrop.phase).toBe('LIVE_ROUND');
    expect(afterDrop.round.buyPhaseRemainingSec).toBe(0);
    expect(afterDrop.round.barrierDropBanner?.roundNumber).toBe(1);
    const cues = sim.consumeAudioCues();
    expect(cues.some((c) => c.type === 'BARRIERS_DOWN')).toBe(true);

    // Check skipBuyPhase on Round 13 & OT Round 25
    const otSim = new MatchSimulator({
      matchId: 'test-ot-buy',
      teamA: xlg,
      teamB: edg,
      bestOf: 3,
      mapOrder: ['bind'],
      initialScore: { teamARounds: 12, teamBRounds: 12, roundNumber: 25 },
      rng: createSeededRng(99),
    });
    expect(otSim.getSnapshot().phase).toBe('BUY_PHASE');
    expect(otSim.getSnapshot().round.buyPhaseRemainingSec).toBe(10);
    expect(otSim.getSnapshot().round.teamAEconomy?.buyLabel).toBe('FULL BUY');
    otSim.skipBuyPhase();
    expect(otSim.getSnapshot().phase).toBe('LIVE_ROUND');
    expect(otSim.getSnapshot().round.barrierDropBanner?.roundNumber).toBe(25);
    expect(otSim.consumeAudioCues().some((c) => c.type === 'BARRIERS_DOWN')).toBe(true);
  });

  it.each(['abyss', 'bind', 'corrode', 'haven', 'lotus', 'summit', 'sunset'] as const)(
    'guarantees 0 BUY_PHASE kills and 0 spawn-peek kills in first 2.0s of LIVE_ROUND across multiple rounds on %s',
    (mapId) => {
      const xlg = TEAMS_BY_ID.xlg!;
      const edg = TEAMS_BY_ID.edg!;
      const sim = new MatchSimulator({
        matchId: `zero-spawn-kill-${mapId}`,
        teamA: xlg,
        teamB: edg,
        bestOf: 3,
        mapOrder: [mapId, 'bind', 'haven'],
        buyPhaseDurationSec: BUY_PHASE_DURATION_SEC,
        roundEndDurationSec: 0.5,
        rng: createSeededRng(20261206 + mapId.length * 17),
      });

      const testedRounds = new Set<number>();
      let guard = 0;

      while (testedRounds.size < 4 && guard < 120000) {
        const snap = sim.getSnapshot();
        const rNum = snap.round.roundNumber;

        if (snap.phase === 'BUY_PHASE') {
          expect(snap.killFeed.filter((k) => k.roundNumber === rNum)).toHaveLength(0);
          // Every alive attacker vs defender has wall LOS during BUY_PHASE
          const atks = snap.players.filter((p) => p.teamSide === snap.round.attackingSide);
          const defs = snap.players.filter((p) => p.teamSide !== snap.round.attackingSide);
          for (const a of atks) {
            for (const d of defs) {
              expect(checkLineOfSight(snap.map, a.position, d.position)).toBe('wall');
            }
          }
          // Defenders should be distributed across multiple zones/positions (not stacked in 1 spot)
          const uniqueDefSpots = new Set(defs.map((d) => `${d.position.x},${d.position.y}`));
          expect(uniqueDefSpots.size).toBeGreaterThanOrEqual(4);
        }

        if (
          snap.phase === 'LIVE_ROUND' &&
          snap.round.phaseTimeRemainingSec >= ROUND_TIME_SEC - 2.0
        ) {
          const earlyKills = snap.killFeed.filter((k) => k.roundNumber === rNum);
          expect(earlyKills, JSON.stringify(earlyKills)).toHaveLength(0);
          testedRounds.add(rNum);
        }

        sim.stepFixedTick(FIXED_DT);
        guard += 1;
      }

      expect(testedRounds.size).toBeGreaterThanOrEqual(4);
      // Also verify none of the recorded kills happened within <= 2.0s of round start
      const allKills = sim.getSnapshot().killFeed;
      for (const k of allKills) {
        expect(k.timestampSec).toBeGreaterThan(2.0);
      }
    },
    20000,
  );

  it(
    'achieves balanced 35%~65% attacker winrates, >=30% plant rate, and <=25% timeouts across all 7 active maps at 60fps',
    () => {
      const baseTeam = TEAMS_BY_ID.xlg!;
      const makeBalanced = (tag: string): Team => ({
        ...baseTeam,
        id: `${baseTeam.id}-${tag}`,
        shortName: `${baseTeam.shortName}${tag}`,
        attackRating: 82,
        defenseRating: 82,
        mapMastery: {
          abyss: 82,
          bind: 82,
          corrode: 82,
          haven: 82,
          lotus: 82,
          summit: 82,
          sunset: 82,
          ascent: 82,
        },
        roster: baseTeam.roster.map((p, idx) => ({
          ...p,
          id: `${p.id}-${tag}-${idx}`,
          aim: 82,
          gameSense: 82,
          clutch: 82,
          composure: 82,
          utility: 82,
          isIgl: false,
          traits: ['refrag_specialist'],
        })),
      });

      const results: Record<MapId, { rounds: number; atkWinRate: number; plantRate: number; timeoutRate: number }> =
        {} as Record<MapId, { rounds: number; atkWinRate: number; plantRate: number; timeoutRate: number }>;

      for (const mapId of ['abyss', 'bind', 'corrode', 'haven', 'lotus', 'summit', 'sunset'] as MapId[]) {
        let rounds = 0;
        let atkWins = 0;
        let plants = 0;
        let timeouts = 0;

        for (let m = 0; m < 3; m++) {
          const tA = makeBalanced(`${mapId}-m${m}A`);
          const tB = makeBalanced(`${mapId}-m${m}B`);
          const sim = new MatchSimulator({
            matchId: `bal-${mapId}-${m}`,
            teamA: tA,
            teamB: tB,
            bestOf: 3,
            mapOrder: [mapId, mapId, mapId],
            buyPhaseDurationSec: 0,
            roundEndDurationSec: 0.1,
            rng: createSeededRng(1000 + m * 97 + mapId.charCodeAt(0) * 13),
          });

          let seenRounds = 0;
          let ticks = 0;
          let plantedThisRound = false;
          while (
            ticks < 200000 &&
            sim.getSnapshot().bo3.currentMapIndex === 0 &&
            sim.getSnapshot().phase !== 'MATCH_END'
          ) {
            const snap = sim.getSnapshot();
            if ((snap.phase === 'LIVE_ROUND' || snap.phase === 'POST_PLANT') && snap.round.spikePlanted) {
              plantedThisRound = true;
            }
            if (snap.phase === 'LIVE_ROUND' && (snap.round.roundElapsedSec ?? 0) <= 2.0) {
              const firstDead = snap.players.find((p) => !p.alive);
              const k = snap.killFeed[0];
              expect(
                snap.players.every((p) => p.alive),
                `${mapId} r${snap.round.roundNumber} t=${(snap.round.roundElapsedSec ?? 0).toFixed(2)}s dead=${firstDead?.handle}@(${Math.round(firstDead?.position.x ?? 0)},${Math.round(firstDead?.position.y ?? 0)}) by ${k?.killerHandle}@(${Math.round(k?.killPosition?.x ?? 0)},${Math.round(k?.killPosition?.y ?? 0)})`,
              ).toBe(true);
            }
            if (snap.round.roundHistory.length > seenRounds) {
              for (let r = seenRounds; r < snap.round.roundHistory.length; r++) {
                const rec = snap.round.roundHistory[r]!;
                rounds++;
                if (rec.winnerSide === rec.attackingSide) atkWins++;
                if (
                  plantedThisRound ||
                  rec.reason === 'SPIKE_DETONATED' ||
                  rec.reason === 'SPIKE_DEFUSED'
                ) {
                  plants++;
                }
                if (rec.reason === 'TIME_EXPIRED') timeouts++;
                plantedThisRound = false;
              }
              seenRounds = snap.round.roundHistory.length;
            }
            sim.stepFixedTick(FIXED_DT);
            ticks++;
          }
        }

        const atkWinRate = atkWins / Math.max(1, rounds);
        const plantRate = plants / Math.max(1, rounds);
        const timeoutRate = timeouts / Math.max(1, rounds);
        results[mapId] = { rounds, atkWinRate, plantRate, timeoutRate };

        expect(rounds, `${mapId} simulated rounds`).toBeGreaterThanOrEqual(45);
        expect(
          atkWinRate,
          `${mapId} atkWinRate=${(atkWinRate * 100).toFixed(1)}% plantRate=${(plantRate * 100).toFixed(1)}% timeoutRate=${(timeoutRate * 100).toFixed(1)}% rounds=${rounds}`,
        ).toBeGreaterThanOrEqual(0.35);
        expect(atkWinRate, `${mapId} atkWinRate=${(atkWinRate * 100).toFixed(1)}%`).toBeLessThanOrEqual(0.65);
        expect(plantRate, `${mapId} plantRate`).toBeGreaterThanOrEqual(0.3);
        expect(timeoutRate, `${mapId} timeoutRate`).toBeLessThanOrEqual(0.25);
      }

      // Attack-leaning Abyss & Lotus should remain cleanly balanced in active 7-map simulation
      expect(results.abyss.atkWinRate).toBeGreaterThanOrEqual(0.35);
      expect(results.corrode.atkWinRate).toBeLessThanOrEqual(0.65);
    },
    180000,
  );
});
