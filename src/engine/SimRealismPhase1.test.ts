import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { LivePlayerState, Player, TeamSide } from '../types';
import {
  determineTeamBuyStrategy,
  executeTeamBuyPhase,
  isChamberAgent,
  isKeyBuyRound,
  resolveAgentBuyHook,
} from './EconomyManager';
import { checkLineOfSight, distance, isPointWalkable } from './Navigation';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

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

const xlgRoster = TEAMS_BY_ID.xlg!.roster;
const profileOf = (id: string): Player =>
  (xlgRoster.find((p) => p.id === id) ?? xlgRoster[0]!) as Player;

describe('项1 关键局购买：12/24回、赛点、OT禁ECO（含教练指令路径）', () => {
  it('isKeyBuyRound covers round 12/24, either match point, and all OT', () => {
    expect(isKeyBuyRound({ roundNumber: 12, ownScore: 0, oppScore: 0 })).toBe(true);
    expect(isKeyBuyRound({ roundNumber: 24, ownScore: 11, oppScore: 12 })).toBe(true);
    expect(isKeyBuyRound({ roundNumber: 20, ownScore: 3, oppScore: 12 })).toBe(true);
    expect(isKeyBuyRound({ roundNumber: 23, ownScore: 11, oppScore: 11 })).toBe(true);
    expect(isKeyBuyRound({ roundNumber: 25, ownScore: 12, oppScore: 12 })).toBe(true);
    expect(isKeyBuyRound({ roundNumber: 30, ownScore: 14, oppScore: 13 })).toBe(true);
    expect(isKeyBuyRound({ roundNumber: 6, ownScore: 2, oppScore: 2 })).toBe(false);
    expect(isKeyBuyRound({ roundNumber: 11, ownScore: 11, oppScore: 10 })).toBe(false);
  });

  const poor = [makeLivePlayer({ playerId: 'p1', agentId: 'jett', credits: 1500, weaponId: 'classic', armor: 0 })];
  const rich = [makeLivePlayer({ playerId: 'p1', agentId: 'jett', credits: 4500, weaponId: 'classic', armor: 0 })];
  const base = { lossStreak: 1, wonPreviousRound: false };

  it('round 12/24 and match point force-buy instead of eco at low credits', () => {
    expect(determineTeamBuyStrategy({ players: poor, roundNumber: 12, ownScore: 6, oppScore: 5, ...base })).toBe('FORCE_BUY');
    expect(determineTeamBuyStrategy({ players: poor, roundNumber: 24, ownScore: 11, oppScore: 11, ...base })).toBe('FORCE_BUY');
    expect(determineTeamBuyStrategy({ players: poor, roundNumber: 20, ownScore: 3, oppScore: 12, ...base })).toBe('FORCE_BUY');
    expect(determineTeamBuyStrategy({ players: rich, roundNumber: 12, ownScore: 6, oppScore: 5, ...base })).toBe('FULL_BUY');
  });

  it('coach ECO/HALF overrides cannot pierce key rounds or OT; non-key eco still works', () => {
    expect(
      determineTeamBuyStrategy({ players: poor, roundNumber: 12, ownScore: 6, oppScore: 5, overrideOrder: 'ECO', ...base }),
    ).toBe('FORCE_BUY');
    expect(
      determineTeamBuyStrategy({ players: poor, roundNumber: 20, ownScore: 3, oppScore: 12, overrideOrder: 'HALF_BUY', ...base }),
    ).toBe('FORCE_BUY');
    expect(
      determineTeamBuyStrategy({ players: rich, roundNumber: 12, ownScore: 6, oppScore: 5, overrideOrder: 'FULL_BUY', ...base }),
    ).toBe('FULL_BUY');
    expect(
      determineTeamBuyStrategy({ players: rich, roundNumber: 25, ownScore: 12, oppScore: 12, overrideOrder: 'ECO', ...base }),
    ).toBe('OVERTIME');
    expect(
      determineTeamBuyStrategy({ players: rich, roundNumber: 27, ownScore: 13, oppScore: 13, overrideOrder: 'HALF_BUY', ...base }),
    ).toBe('OVERTIME');
    // 对照：非关键局 ECO 仍合法
    expect(determineTeamBuyStrategy({ players: poor, roundNumber: 6, ownScore: 2, oppScore: 2, ...base })).toBe('ECO');
    expect(
      determineTeamBuyStrategy({ players: poor, roundNumber: 6, ownScore: 2, oppScore: 2, overrideOrder: 'ECO', ...base }),
    ).toBe('ECO');
  });

  it('executeTeamBuyPhase actually spends on round 12 (zero-eco purchase record)', () => {
    const players = xlgRoster.map((p) =>
      makeLivePlayer({ playerId: p.id, handle: p.handle, agentId: p.agentPool[0]!, credits: 2000, weaponId: 'classic', armor: 0 }),
    );
    const rosterById = Object.fromEntries(xlgRoster.map((p) => [p.id, p as Player]));
    const r = executeTeamBuyPhase({
      players, rosterById, side: 'A', roundNumber: 12, ownScore: 6, oppScore: 5,
      lossStreak: 1, wonPreviousRound: false, overrideOrder: 'ECO',
    });
    expect(r.economy.buyStrategy).toBe('FORCE_BUY');
    expect(r.economy.buyTier).toBe('Force');
    expect(r.economy.totalSpent).toBeGreaterThan(0);
    expect(r.players.every((p) => (p.buyDetail?.creditsSpent ?? 0) > 0)).toBe(true);
  });

  it('full MatchSimulator round 12: both teams buy strategy is FORCE/FULL (integration)', () => {
    let seed = 7;
    const sim = new MatchSimulator({
      matchId: 'sim-realism-r12',
      teamA: TEAMS_BY_ID.xlg!,
      teamB: TEAMS_BY_ID.edg!,
      bestOf: 3,
      mapOrder: ['abyss'],
      initialScore: { teamARounds: 5, teamBRounds: 6, roundNumber: 12 },
      rng: () => ((seed = (Math.imul(seed, 16807) >>> 0) / 4294967296)),
    });
    sim.skipBuyPhase();
    const snap = sim.getSnapshot();
    for (const side of ['A', 'B'] as const) {
      const team = snap.players.filter((p) => p.teamSide === side);
      const avgSpent =
        team.reduce((s, p) => s + (p.buyDetail?.creditsSpent ?? 0), 0) / Math.max(1, team.length);
      expect(avgSpent).toBeGreaterThan(0);
      expect(team.some((p) => (p.buyDetail?.creditsSpent ?? 0) > 0)).toBe(true);
    }
    sim.fastForwardRound();
    const history = sim.getSnapshot().round.roundHistory.find((h) => h.roundNumber === 12)!;
    expect(['Force', 'Full']).toContain(history.teamABuyTier);
    expect(['Force', 'Full']).toContain(history.teamBBuyTier);
  }, 30000);
});

describe('项2 尚勃勒(chamber)兼容与猎头购买钩子（计费核实）', () => {
  it('canonicalizes 尚勃勒/尚博勒/chamber and exposes the buy hook plan', () => {
    expect(isChamberAgent('chamber')).toBe(true);
    expect(isChamberAgent('尚勃勒')).toBe(true);
    expect(isChamberAgent('jett')).toBe(false);
    const plan = resolveAgentBuyHook(
      makeLivePlayer({ playerId: 'c', agentId: '尚勃勒' }),
      {
        strategy: 'PISTOL', roundNumber: 1, credits: 800, startingCredits: 800,
        hasPrimaryWeapon: false, canSpend: () => true, isKeyRound: false,
      },
    );
    expect(plan?.signatureBullets).toBe(4);
    expect(plan?.skipSidearmPurchase).toBe(true);
    expect(plan?.bulletCost).toBe(100);
  });

  it('pistol round: 4 headhunter bullets + light armor, no purchased sidearm, exact $800 billing', () => {
    for (const agentId of ['chamber', '尚勃勒']) {
      const p = makeLivePlayer({ playerId: 'c1', agentId, credits: 9000, weaponId: 'vandal', armor: 50 });
      const r = executeTeamBuyPhase({
        players: [p],
        rosterById: { c1: profileOf(xlgRoster[0]!.id) },
        side: 'A', roundNumber: 1, ownScore: 0, oppScore: 0,
        lossStreak: 0, wonPreviousRound: false,
      });
      const out = r.players[0]!;
      const d = out.buyDetail!;
      expect(out.agentId).toBe('chamber');
      expect(out.sidearmId).toBe('classic');
      expect(d.weaponSpent).toBe(0);
      expect(d.armorSpent).toBe(400);
      expect(d.utilityPurchased.Q).toBe(4);
      expect(d.utilitySpent).toBe(400);
      expect(d.creditsSpent).toBe(800);
      expect(d.creditsRemaining).toBe(0);
      expect(d.armorTier).toBe('LIGHT');
    }
  });

  it('suitable ECO: headhunter bullets first above the next-round reserve floor, no sidearm', () => {
    // lossStreak 2 时 ECO 地板 = 3900 - 下局必得 2900 = 1000；$1500 买 4 发后剩 $1100（商标C $200 会破地板，故不买）
    const p = makeLivePlayer({ playerId: 'c1', agentId: 'chamber', credits: 1500, weaponId: 'classic', armor: 0 });
    const r = executeTeamBuyPhase({
      players: [p],
      rosterById: { c1: profileOf(xlgRoster[0]!.id) },
      side: 'A', roundNumber: 5, ownScore: 2, oppScore: 2,
      lossStreak: 2, wonPreviousRound: false,
    });
    expect(r.economy.buyStrategy).toBe('ECO');
    const out = r.players[0]!;
    const d = out.buyDetail!;
    expect(out.sidearmId).toBe('classic');
    expect(d.weaponSpent).toBe(0);
    expect(d.utilityPurchased.Q).toBe(4);
    expect(d.utilitySpent).toBe(400);
    expect(d.creditsRemaining).toBe(1100);
  });
});

// ---------- TacticalAI fixtures (abyss, TeamDecisions-style) ----------
const abyss = MAPS_BY_ID.abyss;
const siteA = abyss.siteZones.find((s) => s.site === 'A')!;

function tacPlayer(id: string, teamSide: TeamSide, agentId: string): LivePlayerState {
  return {
    playerId: id, handle: id, agentId, teamSide, alive: true, hp: 100, armor: 50,
    credits: 3900, kills: 0, deaths: 0, assists: 0, weaponId: 'vandal', hasSpike: false,
    ultPoints: 0, maxUltPoints: 8, facingRad: 0, microCommand: 'AUTO',
    position: { ...(teamSide === 'A' ? abyss.attackerSpawn : abyss.defenderSpawn) },
    utilityCharges: { C: 1, Q: 2, E: 1 },
  };
}

function tacticalFixture(opts: {
  roundNumber: number;
  teamAScore?: number;
  teamBScore?: number;
  attackerAgents?: string[];
  defenderAgents?: string[];
  overrideTargets?: { targetSite: 'A'; secondarySite: 'B'; defaultDurationSec: number };
}) {
  const ai = new TacticalAI();
  const utilities = new UtilitySystem();
  const attackers = (opts.attackerAgents ?? ['jett', 'jett', 'jett', 'jett', 'jett']).map((a, i) =>
    tacPlayer(`atk${i}`, 'A', a),
  );
  const defenders = (opts.defenderAgents ?? ['jett', 'jett', 'jett', 'jett', 'jett']).map((a, i) =>
    tacPlayer(`def${i}`, 'B', a),
  );
  const players = [...attackers, ...defenders];
  const plan = ai.initRound({
    map: abyss, players, rosterById: {}, attackingSide: 'A',
    roundNumber: opts.roundNumber,
    teamAScore: opts.teamAScore ?? 0, teamBScore: opts.teamBScore ?? 0,
    rng: () => 0,
    overrideTargets: opts.overrideTargets,
  });
  const step = (
    time: number,
    o: { planted?: boolean; clock?: number; remaining?: number } = {},
  ) =>
    ai.step({
      map: abyss, players, utilities, attackingSide: 'A', dt: FIXED_DT,
      roundTimeSec: time,
      phaseTimeRemainingSec: o.remaining ?? 100 - time,
      spikePlanted: o.planted ?? false,
      spikeTimerSec: o.clock ?? 45,
      spikePosition: o.planted ? { ...siteA.plantPoint } : null,
      spikeSite: o.planted ? 'A' : null,
      tacticalMarkers: [],
    });
  return { ai, utilities, attackers, defenders, players, plan, step };
}

function findClearSpot(
  from: { x: number; y: number },
): { x: number; y: number } | null {
  const offsets = [
    [100, 0], [-100, 0], [0, 100], [0, -100], [100, 100], [-100, -100], [100, -100], [-100, 100],
    [160, 0], [0, 160], [-160, 0], [0, -160], [180, 60], [60, 180], [-180, -60], [-60, -180],
  ] as const;
  for (const [dx, dy] of offsets) {
    const pos = { x: from.x + dx, y: from.y + dy };
    if (!isPointWalkable(abyss, pos, 2)) continue;
    if (checkLineOfSight(abyss, from, pos, []) === 'clear') return pos;
  }
  return null;
}

describe('项1 残局AI禁保枪（关键局/残局，物理时间不足除外）', () => {
  function defenderClutch(roundNumber: number, teamAScore = 0, teamBScore = 0) {
    const fx = tacticalFixture({ roundNumber, teamAScore, teamBScore });
    fx.attackers[3]!.alive = false;
    fx.attackers[4]!.alive = false;
    fx.defenders.forEach((d, i) => { if (i > 0) d.alive = false; });
    const def0 = fx.defenders[0]!;
    def0.position = { x: siteA.plantPoint.x + 60, y: siteA.plantPoint.y };
    return { ...fx, def0 };
  }

  it('round 12 defender 1v3 with plenty of defuse time must retake, and coach SAVE is coerced', () => {
    const { ai, def0, players, step } = defenderClutch(12, 5, 6);
    step(30, { planted: true, clock: 45 });
    ai.setTeamTactic('B', 'SAVE', abyss, players, 'A', 30, true);
    expect(ai.getPlan().teamTactics.B).toBe('DEFAULT');
    step(31, { planted: true, clock: 44 });
    expect(def0.aiState).not.toBe('SAVE');
    expect(ai.isPlayerSaving(def0.playerId)).toBe(false);
  });

  it('non-key control: coach SAVE still saves when no key/clutch ban applies', () => {
    const fx = tacticalFixture({ roundNumber: 5 });
    fx.defenders[0]!.position = { ...siteA.plantPoint };
    fx.step(30, { planted: true });
    fx.ai.setTeamTactic('B', 'SAVE', abyss, fx.players, 'A', 30, true);
    fx.step(31, { planted: true });
    expect(fx.defenders.every((d) => d.aiState === 'SAVE')).toBe(true);
  });

  it('physical impossibility exception: 1v3 with only 5s on the spike may still save', () => {
    const { ai, def0, step } = defenderClutch(12, 5, 6);
    step(40, { planted: true, clock: 5 });
    expect(def0.aiState).toBe('SAVE');
    expect(ai.isPlayerSaving(def0.playerId)).toBe(true);
  });

  it('FALL_BACK micro-command is vetoed in a key-round clutch with enough time', () => {
    const { ai, def0, step } = defenderClutch(12, 5, 6);
    def0.microCommand = 'FALL_BACK';
    step(30, { planted: true, clock: 45 });
    expect(def0.aiState).not.toBe('SAVE');
    expect(ai.isPlayerSaving(def0.playerId)).toBe(false);
  });

  it('attacker clutch carrier with time to plant keeps planting instead of saving', () => {
    const fx = tacticalFixture({ roundNumber: 5 });
    const carrier = fx.attackers.find((p) => p.hasSpike) ?? fx.attackers[0]!;
    fx.attackers.forEach((p) => { if (p.playerId !== carrier.playerId) p.alive = false; });
    carrier.position = { x: siteA.plantPoint.x + 20, y: siteA.plantPoint.y };
    fx.ai.setTeamTactic('A', 'EXECUTE_A', abyss, fx.players, 'A', 0, false);
    let busySeen = false;
    for (let i = 0; i < 300; i++) {
      fx.step(20 + i * FIXED_DT, { remaining: 12 });
      if (fx.ai.isPlayerBusyWithSpike(carrier.playerId)) busySeen = true;
      expect(carrier.aiState).not.toBe('SAVE');
      // 下包完成帧后本测试停止（真实对局此后切 POST_PLANT，不再走下包时间判定）
      if (busySeen && !carrier.hasSpike) break;
    }
    expect(busySeen).toBe(true);
    expect(carrier.aiState).toBe('PLANTING');
  });
});

describe('项2 尚勃勒猎头实际开火效果（投射物真实结算）', () => {
  it('chamber consumes a Q bullet and damages a visible enemy through UtilitySystem', () => {
    const fx = tacticalFixture({
      roundNumber: 4,
      attackerAgents: ['chamber'],
      defenderAgents: ['jett'],
    });
    const chamber = fx.attackers[0]!;
    const enemy = fx.defenders[0]!;
    chamber.utilityCharges = { C: 1, Q: 4, E: 1 };
    const spot = findClearSpot(chamber.position);
    expect(spot).not.toBeNull();
    enemy.position = spot!;
    const out = fx.step(2, {});
    expect(chamber.utilityCharges!.Q).toBe(3);
    expect(out.commentaryMessages.some((m) => m.text.includes('猎头手枪'))).toBe(true);
    for (let i = 0; i < 30; i++) fx.utilities.tick(FIXED_DT, abyss, fx.players);
    expect(enemy.hp).toBeLessThan(100);
  });
});

describe('项3 哨位单摸三段状态机 A控边 → B拦截 → C绕后', () => {
  it('A quiet edge control + trap, B intercept displacement, C deep flank after plant', () => {
    const fx = tacticalFixture({
      roundNumber: 4,
      attackerAgents: ['jett', 'sova', 'omen', 'cypher', 'raze'],
      overrideTargets: { targetSite: 'A', secondarySite: 'B', defaultDurationSec: 90 },
    });
    const lurker = fx.attackers.find((p) => p.agentId === 'cypher')!;
    const secondaryZone = abyss.siteZones.find((s) => s.site === 'B')!;
    const distToSecondary0 = distance(lurker.position, secondaryZone.center);

    // Phase A: quiet control toward secondary choke, no contact yet
    for (let i = 0; i < 180; i++) fx.step(i * FIXED_DT, { remaining: 100 });
    expect(fx.ai.getSentinelLurkPhase(lurker.playerId)).toBe('A_CONTROL');
    expect(lurker.intentLabel).toContain('单摸A');
    expect(distance(lurker.position, secondaryZone.center)).toBeLessThan(distToSecondary0 - 10);

    // A-stage trap: walk naturally to the A goal; trap casts on arrival (Q 1->0)
    lurker.utilityCharges = { C: 1, Q: 1, E: 1 };
    let tNow = 180 * FIXED_DT;
    for (let i = 0; i < 3000 && (lurker.utilityCharges.Q ?? 0) > 0; i++) {
      fx.step(tNow, { remaining: 90 });
      fx.utilities.tick(FIXED_DT, abyss, fx.players);
      tNow += FIXED_DT;
    }
    expect(lurker.utilityCharges!.Q).toBe(0);
    expect(fx.ai.getSentinelLurkPhase(lurker.playerId)).toBe('A_CONTROL');

    // Trigger B: known enemy contact near the main target site
    const tB = tNow;
    fx.ai.recordKnownEnemy('A', fx.defenders[0]!.playerId, { ...siteA.center }, tB);
    fx.step(tB, { remaining: 90 });
    tNow += FIXED_DT;
    expect(fx.ai.getSentinelLurkPhase(lurker.playerId)).toBe('B_INTERCEPT');
    expect(lurker.intentLabel).toContain('单摸B');
    const interceptEntry = [...abyss.retakeNodes.filter((r) => r.targetSite === 'A')]
      .sort((a, b) => distance(a.entryPosition, lurker.position) - distance(b.entryPosition, lurker.position))[0];
    expect(interceptEntry).toBeDefined();
    const distToIntercept0 = distance(lurker.position, interceptEntry!.entryPosition);
    for (let i = 0; i < 120; i++) {
      fx.step(tNow + i * FIXED_DT, { remaining: 90 });
    }
    tNow += 120 * FIXED_DT;
    expect(distance(lurker.position, interceptEntry!.entryPosition)).toBeLessThan(distToIntercept0 - 20);

    // Intercept firefight stance: visible enemy stops the lurker and draws facing
    const duelSpot = findClearSpot(lurker.position);
    if (duelSpot) {
      const foe = fx.defenders[1]!;
      foe.position = duelSpot;
      const before = { ...lurker.position };
      fx.step(tNow, { remaining: 90 });
      tNow += FIXED_DT;
      expect(fx.ai.isPlayerMoving(lurker.playerId)).toBe(false);
      const locked = Math.atan2(foe.position.y - lurker.position.y, foe.position.x - lurker.position.x);
      let diff = Math.abs(lurker.facingRad - locked);
      if (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
      expect(diff).toBeLessThan(0.35);
      expect(distance(lurker.position, before)).toBeLessThan(2);
    }

    // Trigger C: spike planted and >=2 known defenders have fallen back to the site
    const tC = tNow;
    fx.ai.recordKnownEnemy('A', fx.defenders[0]!.playerId, { ...siteA.plantPoint }, tC);
    fx.ai.recordKnownEnemy('A', fx.defenders[1]!.playerId, { ...siteA.plantPoint }, tC);
    fx.step(tC, { planted: true, clock: 20, remaining: 88 });
    fx.step(tC + FIXED_DT, { planted: true, clock: 19, remaining: 87 });
    tNow = tC + 2 * FIXED_DT;
    expect(fx.ai.getSentinelLurkPhase(lurker.playerId)).toBe('C_FLANK');
    expect(lurker.intentLabel).toContain('单摸C');
    // 撤走先前交火用的假想敌，避免其常驻直视范围使单摸每帧停火而不位移
    fx.defenders[1]!.position = { ...abyss.defenderSpawn };
    const deepFlank = [...abyss.retakeNodes.filter((r) => r.targetSite === 'A')]
      .sort(
        (a, b) =>
          distance(b.stagingPosition, siteA.plantPoint) -
          distance(a.stagingPosition, siteA.plantPoint),
      )[0];
    const cStart = { ...lurker.position };
    const distToFlank0 = deepFlank ? distance(cStart, deepFlank.stagingPosition) : 0;
    for (let i = 0; i < 180; i++) {
      fx.step(tC + 1 + i * FIXED_DT, { planted: true, clock: 39 - i * FIXED_DT, remaining: 87 });
    }
    const moved = distance(lurker.position, cStart);
    const flankDist = deepFlank ? distance(lurker.position, deepFlank.stagingPosition) : 0;
    expect(moved > 10 || flankDist < distToFlank0 - 10 || flankDist < 60).toBe(true);
  });
});

describe('项3 单摸B三触发独立验证（交火/击杀/下包互不依赖）', () => {
  const agents = ['jett', 'sova', 'omen', 'cypher', 'raze'];
  const makeFx = () =>
    tacticalFixture({
      roundNumber: 4,
      attackerAgents: agents,
      overrideTargets: { targetSite: 'A', secondarySite: 'B', defaultDurationSec: 90 },
    });

  function nearestEntry(lurker: LivePlayerState) {
    const e = [...abyss.retakeNodes.filter((r) => r.targetSite === 'A')].sort(
      (a, b) => distance(a.entryPosition, lurker.position) - distance(b.entryPosition, lurker.position),
    )[0]!;
    return e.entryPosition;
  }

  function assertDisplacementAndDuel(
    fx: ReturnType<typeof tacticalFixture>,
    lurker: LivePlayerState,
    runSteps: (count: number) => void,
    duelStep: () => void,
  ) {
    const goal = nearestEntry(lurker);
    const d0 = distance(lurker.position, goal);
    const startPos = { ...lurker.position };
    runSteps(180);
    expect(distance(lurker.position, goal)).toBeLessThan(d0 - 10);
    expect(distance(lurker.position, startPos)).toBeGreaterThan(15);
    // 交火：把假想敌放进直视位，单摸应停步架枪（真实位移后停步，而非原地朝向）
    const spot = findClearSpot(lurker.position);
    expect(spot).not.toBeNull();
    const foe = fx.defenders[1]!;
    foe.position = spot!;
    const before = { ...lurker.position };
    duelStep();
    expect(fx.ai.isPlayerMoving(lurker.playerId)).toBe(false);
    const locked = Math.atan2(foe.position.y - lurker.position.y, foe.position.x - lurker.position.x);
    let diff = Math.abs(lurker.facingRad - locked);
    if (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
    expect(diff).toBeLessThan(0.35);
    expect(distance(lurker.position, before)).toBeLessThan(2);
  }

  it('B triggers from main-attack firefight damage alone (no known-enemy record, no kill, no plant)', () => {
    const fx = makeFx();
    const lurker = fx.attackers.find((p) => p.agentId === 'cypher')!;
    const entry = fx.attackers.find((p) => p.agentId === 'jett')!;
    fx.ai.setTeamTactic('A', 'EXECUTE_A', abyss, fx.players, 'A', 0, false);
    entry.position = { x: siteA.center.x + 40, y: siteA.center.y };
    entry.damageDealt = (entry.damageDealt ?? 0) + 150;
    // 故意不调用 recordKnownEnemy、不改 kills、不下包
    fx.step(0.5, { remaining: 90 });
    expect(fx.ai.getSentinelLurkPhase(lurker.playerId)).toBe('B_INTERCEPT');
    expect(lurker.intentLabel).toContain('单摸B');
    assertDisplacementAndDuel(
      fx,
      lurker,
      (n) => {
        for (let i = 0; i < n; i++) fx.step(0.5 + (i + 1) * FIXED_DT, { remaining: 90 });
      },
      () => fx.step(0.5 + 181 * FIXED_DT, { remaining: 90 }),
    );
  });

  it('B triggers from a teammate kill alone (no known-enemy record, no damage, no plant)', () => {
    const fx = makeFx();
    const lurker = fx.attackers.find((p) => p.agentId === 'cypher')!;
    const teammate = fx.attackers.find((p) => p.agentId === 'jett')!;
    teammate.kills = (teammate.kills ?? 0) + 1;
    fx.step(1, { remaining: 90 });
    expect(fx.ai.getSentinelLurkPhase(lurker.playerId)).toBe('B_INTERCEPT');
    expect(lurker.intentLabel).toContain('单摸B');
    assertDisplacementAndDuel(
      fx,
      lurker,
      (n) => {
        for (let i = 0; i < n; i++) fx.step(1 + (i + 1) * FIXED_DT, { remaining: 90 });
      },
      () => fx.step(1 + 181 * FIXED_DT, { remaining: 90 }),
    );
  });

  it('B triggers from spike plant alone (no known-enemy record, no kill, no execute damage)', () => {
    const fx = makeFx();
    const lurker = fx.attackers.find((p) => p.agentId === 'cypher')!;
    fx.step(1, { planted: true, clock: 45, remaining: 90 });
    expect(fx.ai.getSentinelLurkPhase(lurker.playerId)).toBe('B_INTERCEPT');
    expect(lurker.intentLabel).toContain('单摸B');
    assertDisplacementAndDuel(
      fx,
      lurker,
      (n) => {
        for (let i = 0; i < n; i++) {
          fx.step(1 + (i + 1) * FIXED_DT, { planted: true, clock: 45 - i * FIXED_DT, remaining: 90 });
        }
      },
      () => fx.step(1 + 181 * FIXED_DT, { planted: true, clock: 40, remaining: 90 }),
    );
  });
});
