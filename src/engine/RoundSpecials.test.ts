import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { LivePlayerState, Point2D, TacticalMapData, TeamEconomyState, TeamSide } from '../types';
import { CombatResolver, type CombatStepContext } from './CombatResolver';
import { calculatePostRoundCredits, KILL_CREDIT_REWARD } from './EconomyManager';
import { checkLineOfSight, distance, isPointWalkable } from './Navigation';
import {
  ABYSS_EDGE_ROUTE, ABYSS_FALL, ACE_SUPPORT_FLASH, ACE_SUPPORT_LANE, ACE_SUPPORT_START,
  PISTOL_ECO_STACK_READY, PISTOL_ECO_STACK_START, aceSupportGroup, canTakeAbyssEdge, canYieldAceShot,
  choosePistolEcoStack, findAbyssEdge, stepAbyssEdge,
} from './RoundSpecials';
import { createSeededRng } from './SeededRng';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const open: TacticalMapData = { ...MAPS_BY_ID.haven, walkableGrid: undefined, collisionPolygons: [] };

function actor(id: string, side: TeamSide, x: number, y: number, weaponId = 'vandal'): LivePlayerState {
  return { playerId: id, handle: id, teamSide: side, position: { x, y },
    alive: true, kills: 0, deaths: 0, assists: 0, hp: 100, armor: 0, credits: 1000,
    agentId: 'omen', facingRad: 0, ultPoints: 0, maxUltPoints: 8, hasSpike: false,
    weaponId, microCommand: 'AUTO', utilityCharges: {} };
}

function tacticalFixture(map: TacticalMapData, players: LivePlayerState[], roundNumber: number, callSeed: string) {
  const ai = new TacticalAI(), utilities = new UtilitySystem();
  ai.initRound({ map, players, rosterById: {}, attackingSide: 'A', roundNumber, callSeed,
    overrideTargets: { targetSite: 'B', secondarySite: 'A', defaultDurationSec: 12 } });
  const step = (roundTimeSec: number, overrides: Partial<Parameters<TacticalAI['step']>[0]> = {}) => ai.step({
    dt: FIXED_DT, map, players, attackingSide: 'A', utilities, roundTimeSec, phaseTimeRemainingSec: 100 - roundTimeSec,
    spikePlanted: false, spikeTimerSec: 0, spikeSite: null, spikePosition: null, tacticalMarkers: [], ...overrides,
  });
  return { ai, utilities, step };
}

function simulatorFixture(map: TacticalMapData, players: LivePlayerState[], seed: string, roundNumber = 8) {
  const sim = new MatchSimulator({
    teamA: TEAMS_BY_ID.edg!, teamB: TEAMS_BY_ID.xlg!, matchId: seed, mapOrder: [map.id],
    rng: () => 0.999, bestOf: 3, buyPhaseDurationSec: 0, roundEndDurationSec: 2,
    initialScore: { teamARounds: roundNumber - 1, teamBRounds: 0, roundNumber },
  });
  const internals = sim as unknown as {
    currentMap: TacticalMapData; players: LivePlayerState[]; attackingSide: TeamSide;
    tacticalAI: TacticalAI; utilitySystem: UtilitySystem; teamBEconomy: TeamEconomyState;
    spikeSite: 'B'; spikePlanted: boolean; spikePosition: Point2D; spikeTimerSec: number;
    roundElapsedSec: number; phase: string;
  };
  internals.currentMap = map;
  internals.attackingSide = 'A';
  internals.players = players;
  internals.tacticalAI.initRound({ map, players, attackingSide: 'A', rosterById: {}, callSeed: seed, roundNumber,
    overrideTargets: { targetSite: 'B', secondarySite: 'A', defaultDurationSec: 12 } });
  return { sim, internals };
}

describe('五杀队友配合', () => {
  it('只在真正四杀和 3/4/5 对 1 启动；四杀选手必须还活着', () => {
    const allies = Array.from({ length: 5 }, (_, i) => actor('a' + i, 'A', 300 + i, 500));
    const enemies = [actor('b0', 'B', 680, 500), actor('b1', 'B', 700, 500)];
    for (const n of [3, 4, 5]) {
      expect(aceSupportGroup('a0', allies.slice(0, n), enemies.slice(0, 1))?.lead).toBe(allies[0]);
    }
    expect(aceSupportGroup('a0', allies.slice(0, 2), enemies.slice(0, 1))).toBeUndefined();
    expect(aceSupportGroup('a0', allies, enemies)).toBeUndefined();
    expect(aceSupportGroup('unverified', allies, enemies.slice(0, 1))).toBeUndefined();
    allies[0]!.alive = false;
    expect(aceSupportGroup('a0', allies, enemies.slice(0, 1))).toBeUndefined();
  });

  it('转发真实四杀只播报一次，不因旧局累计、未知来源或三杀提前播报，也不更改 $200', () => {
    const lead = actor('a0', 'A', 410, 485);
    const allies = [lead, actor('a1', 'A', 400, 510), actor('a2', 'A', 380, 525)];
    const enemies = Array.from({ length: 5 }, (_, i) => actor('b' + i, 'B', 600 + i * 6, 501));
    const { sim, internals } = simulatorFixture(open, [...allies, ...enemies], 'ace-confirmed');
    lead.kills = 31; // Map stats are not this-round counts.
    const kill = (i: number) => {
      const victim = enemies[i]!;
      victim.hp = 0;
      internals.utilitySystem.lastUtilityDamageByVictim.set(victim.playerId, {
        ownerPlayerId: lead.playerId, ownerSide: 'A', agentId: lead.agentId,
        utilityId: 'test-fire', abilityId: 'test-fire', abilityNameZh: '燃烧弹',
      });
      sim.stepFixedTick();
    };
    const aceLines = () => sim.getSnapshot().commentaryFeed.filter(e => e.text.includes(ACE_SUPPORT_START));
    for (let i = 0; i < 3; i++) kill(i);
    expect(aceLines()).toHaveLength(0);
    kill(3);
    for (let i = 0; i < 6; i++) sim.stepFixedTick();
    expect(aceLines()).toHaveLength(1);
    expect(lead.kills).toBe(35);
    expect(lead.credits).toBe(1000 + 4 * KILL_CREDIT_REWARD);
    expect(allies[1]!.kills).toBe(0);
    expect(allies[2]!.credits).toBe(1000);
    kill(4);
    expect(aceLines()).toHaveLength(1);
    expect(sim.getSnapshot().lastRoundBanner?.badge).toBe('ACE');
    expect(lead.kills).toBe(36);

    const fakeLead = actor('a', 'A', 420, 490);
    const falseKills = Array.from({ length: 5 }, (_, i) => actor('z' + i, 'B', 720, 500 + i));
    const { sim: uncertain } = simulatorFixture(open,
      [fakeLead, actor('b', 'A', 420, 510), actor('c', 'A', 410, 525), ...falseKills], 'ace-unverified');
    for (const p of falseKills.slice(0, 4)) p.hp = 0;
    uncertain.stepFixedTick();
    expect(fakeLead.kills).toBe(4); // Legacy fallback awards cannot activate the special AI.
    expect(uncertain.getSnapshot().commentaryFeed.some(e => e.text.includes(ACE_SUPPORT_START))).toBe(false);
  });

  it('真实消耗一枚可用闪光，并让另一名队友实际侧移拉枪线', () => {
    const lead = actor('ace', 'A', 430, 500), flash = actor('flash', 'A', 415, 508);
    const cover = actor('cover', 'A', 405, 521), enemy = actor('enemy', 'B', 570, 500);
    flash.agentId = 'phoenix'; flash.utilityCharges = { E: 1 };
    const { step, utilities } = tacticalFixture(open, [lead, flash, cover, enemy], 8, 'ace-aids');
    flash.hasSpike = false; cover.hasSpike = false; lead.hasSpike = true;
    const before = cover.position;
    const first = step(20, { aceCandidateId: lead.playerId });
    expect(flash.utilityCharges.E).toBe(0);
    expect(utilities.pendingCasts.filter(c => c.label === ACE_SUPPORT_FLASH)).toHaveLength(1);
    let calls = first.commentaryMessages.filter(e => e.text.includes(ACE_SUPPORT_START)).length;
    let moved = cover.intentLabel === ACE_SUPPORT_LANE ? distance(before, cover.position) : 0;
    let actualFlashes = 0;
    for (let i = 1; i <= 36; i++) {
      actualFlashes += utilities.tick(FIXED_DT, open, [lead, flash, cover, enemy])
        .filter(e => e.kind === 'FLASH_POPPED' && e.label === ACE_SUPPORT_FLASH).length;
      const from = cover.position;
      const result = step(20 + i * FIXED_DT, { aceCandidateId: lead.playerId });
      calls += result.commentaryMessages.filter(e => e.text.includes(ACE_SUPPORT_START)).length;
      if (cover.intentLabel === ACE_SUPPORT_LANE) moved += distance(from, cover.position);
    }
    expect(calls).toBe(1);
    expect(actualFlashes).toBe(1);
    expect(enemy.blindTimer).toBeGreaterThan(0);
    expect(moved).toBeGreaterThan(10);
  });

  it('有安全侧角才短暂让枪；逼近、枪口压向我、己方受伤或指挥命令立即正常还击', () => {
    const lead = actor('ace', 'A', 425, 458), helper = actor('cover', 'A', 415, 518);
    const enemy = actor('enemy', 'B', 570, 486);
    enemy.blindTimer = 2;
    const support = { lead, opponent: enemy };
    const resolver = new CombatResolver();
    const context: CombatStepContext = { map: open, players: [lead, helper, enemy], rosterById: {}, activeUtilities: [],
      droppedWeapons: [], roundNumber: 8, roundTimeSec: 0, firstBloodTaken: true, aceSupport: support,
      rng: () => 0.999, isPlayerMoving: () => false, isPlayerPlantingOrDefusing: () => false };
    const shots = (from: number) => Array.from({ length: 40 }, (_, i) => {
      context.roundTimeSec = (from + i) * FIXED_DT;
      return resolver.step(FIXED_DT, context).shots;
    }).flat();
    expect(canYieldAceShot(helper, support)).toBe(true);
    const clean = shots(0);
    expect(clean.some(s => s.shooterId === lead.playerId)).toBe(true);
    expect(clean.some(s => s.shooterId === helper.playerId)).toBe(false);
    enemy.blindTimer = 0; enemy.facingRad = Math.atan2(helper.position.y - enemy.position.y, helper.position.x - enemy.position.x);
    expect(canYieldAceShot(helper, support)).toBe(false);
    expect(shots(40).some(s => s.shooterId === helper.playerId)).toBe(true);
    enemy.blindTimer = 2;
    helper.damageRecoverySec = 1;
    expect(canYieldAceShot(helper, support)).toBe(false);
    helper.damageRecoverySec = 0;
    helper.microCommand = 'HOLD_ANGLE';
    expect(canYieldAceShot(helper, support)).toBe(false);
    helper.microCommand = 'AUTO';
    helper.position = { x: 505, y: 486 };
    expect(canYieldAceShot(helper, support)).toBe(false);
  });
});

describe('失手枪后防方 Eco 堆点', () => {
  const input = { round: 2, lostPistol: true, tier: 'Eco' as const, autonomous: true,
    activeDefenders: 5, sites: MAPS_BY_ID.haven.sites };
  it('只可能选 A/B；四/五人可重现，非 R2/R14、非 Eco、没输或被教练接管永无触发', () => {
    expect(choosePistolEcoStack(input, () => 0.05)).toEqual({ site: 'A', count: 5 });
    expect(choosePistolEcoStack(input, () => 0.99)).toBeUndefined();
    const rolls = [0.01, 0.99, 0.2];
    expect(choosePistolEcoStack({ ...input, round: 14 }, () => rolls.shift()!)).toEqual({ site: 'B', count: 4 });
    for (const invalid of [{ round: 3 }, { lostPistol: false }, { tier: 'Force' as const },
      { autonomous: false }, { activeDefenders: 4 }]) {
      expect(choosePistolEcoStack({ ...input, ...invalid }, () => { throw new Error('不能抽签'); })).toBeUndefined();
    }
  });

  it('真实 Haven 初始位置移动到 5 个 A/B 不同角度后才播报堆点完成；手动指挥会撤销', () => {
    const map = MAPS_BY_ID.haven;
    const seed = Array.from({ length: 500 }, (_, i) => 'stack-' + i).find(value => {
      const rng = createSeededRng(JSON.stringify([value, 'pistol-eco-stack', map.id, 2, 'B']));
      return choosePistolEcoStack(input, rng)?.count === 5;
    })!;
    expect(seed).toBeTruthy();
    const attackers = map.spawnZones.attack.defaultPositions.map((p, i) => actor('a' + i, 'A', p.x, p.y, 'classic'));
    const defenders = map.spawnZones.defense.defaultPositions.map((p, i) => actor('d' + i, 'B', p.x, p.y, 'classic'));
    const { step } = tacticalFixture(map, [...attackers, ...defenders], 2, seed);
    const params = { defenderLostPistol: true, buyTier: { B: 'Eco' as const } };
    const first = step(FIXED_DT, params).commentaryMessages;
    expect(first.filter(e => e.text.includes(PISTOL_ECO_STACK_START))).toHaveLength(1);
    expect(first.some(e => e.text.includes(PISTOL_ECO_STACK_READY))).toBe(false);
    expect(defenders.some(p => p.intentLabel?.includes('Eco 赌点'))).toBe(false);
    let reached = '';
    for (let t = 2; t <= 15 / FIXED_DT && !reached; t++) {
      reached = step(t * FIXED_DT, params).commentaryMessages.find(e => e.text.includes(PISTOL_ECO_STACK_READY))?.text ?? '';
      if (t * FIXED_DT < 2.2) {
        expect(defenders.some(p => p.intentLabel?.includes('Eco 赌点'))).toBe(false);
      }
    }
    expect(reached).toMatch(/[AB] 区 5 人/);
    expect(defenders.every(p => p.intentLabel?.includes('Eco 伏击'))).toBe(true);
    expect(new Set(defenders.map(p => JSON.stringify(p.position))).size).toBe(5);
    step(16, { ...params, coachOverrides: { B: true } });
    expect(defenders.some(p => p.intentLabel?.includes('Eco 伏击'))).toBe(false);
  });
});

describe('幽邃地窟无解残局的环境掉落', () => {
  const map = MAPS_BY_ID.abyss;
  const guard = { mapId: 'abyss' as const, defenderTier: 'Eco' as const, autonomous: true, opponents: 3, allies: 1,
    hasObjective: true, defuseActive: false, remaining: 2.9, defuseNeeded: 3.5, weaponCost: 800, threatened: true };
  it('有时间拆包、贵枪、手动操作、不是最后一人或没有近敌压力则绝不选边缘', () => {
    expect(canTakeAbyssEdge(guard)).toBe(true);
    for (const invalid of [{ mapId: 'haven' as const }, { defenderTier: 'Full' as const }, { weaponCost: 2450 },
      { allies: 2 }, { opponents: 2 }, { defuseActive: true }, { threatened: false }, { autonomous: false },
      { hasObjective: false }, { remaining: 3.4 }, { remaining: 3.5 }, { remaining: 0.1 }]) {
      expect(canTakeAbyssEdge({ ...guard, ...invalid })).toBe(false);
    }
  });

  it('只有 Abyss 的真实地板—黑色孔洞边缘可走，逐帧到边再跨出，不可隔墙或瞬移', () => {
    for (const seed of [{ x: 445, y: 198 }, { x: 395, y: 448 }, { x: 598, y: 849 }]) {
      const edge = findAbyssEdge(map, seed, 2.9);
      expect(edge, JSON.stringify(seed)).toBeDefined();
      expect(isPointWalkable(map, edge!.footing)).toBe(true);
      expect(isPointWalkable(map, edge!.outward)).toBe(false);
      expect(findAbyssEdge(MAPS_BY_ID.haven, seed, 2.9)).toBeUndefined();
      let from = seed, crossing = false, crossedAt = -1;
      for (let t = 0; t < 45 && crossedAt < 0; t++) {
        const next = stepAbyssEdge(map, edge!, from, 1, crossing);
        expect(distance(from, next.position)).toBeLessThanOrEqual(1.00001);
        if (next.crossed) {
          expect(isPointWalkable(map, from)).toBe(true);
          expect(isPointWalkable(map, next.position)).toBe(false);
          crossedAt = t;
        }
        from = next.position;
        crossing ||= distance(from, edge!.footing) < 0.01;
      }
      expect(crossedAt).toBeGreaterThan(2);
    }
  });

  it('公开实况 tick 先走到边缘再掉落，只有一条环境死亡，无虚假击杀/伤害/经济奖励', () => {
    const round = 8;
    const seed = Array.from({ length: 500 }, (_, i) => 'abyss-fall-' + i).find(key =>
      createSeededRng(JSON.stringify([key, 'abyss-eco-edge', round, 'B']))() < 0.025)!;
    expect(seed).toBeTruthy();
    const def = actor('last', 'B', 598, 849, 'classic');
    const enemies = [actor('a0', 'A', 503, 864, 'vandal'), actor('a1', 'A', 522, 872), actor('a2', 'A', 534, 868)];
    expect(checkLineOfSight(map, def.position, enemies[0]!.position)).toBe('clear');
    const { sim, internals } = simulatorFixture(map, [...enemies, def], seed, round);
    for (const e of enemies) {
      e.hasSpike = false;
      e.facingRad = Math.PI;
    }
    internals.teamBEconomy.buyTier = 'Eco';
    internals.spikePlanted = true;
    internals.spikeSite = 'B';
    internals.spikePosition = map.siteZones.find(s => s.site === 'B')!.plantPoint;
    internals.spikeTimerSec = 2.85;
    internals.roundElapsedSec = 70;
    internals.phase = 'POST_PLANT';
    sim.stepFixedTick();
    expect(def.alive).toBe(true);
    expect(isPointWalkable(map, def.position)).toBe(true);
    for (let t = 0; t < 85 && def.alive; t++) sim.stepFixedTick();
    expect(def.alive).toBe(false);
    expect(def.deaths).toBe(1);
    expect(def.ultPoints).toBe(0);
    expect(isPointWalkable(map, def.position)).toBe(false);
    const snap = sim.getSnapshot();
    expect(snap.commentaryFeed.filter(e => e.text.includes(ABYSS_EDGE_ROUTE))).toHaveLength(1);
    expect(snap.commentaryFeed.filter(e => e.text.includes(ABYSS_FALL))).toHaveLength(1);
    expect(snap.killFeed).toHaveLength(0);
    const credits = calculatePostRoundCredits({ currentCredits: 1000, wonRound: true, survived: true,
      lossStreakAfterRound: 0, spikePlanted: true, isAttacking: true, killsInRound: 0 });
    for (const p of enemies) {
      expect(p.kills).toBe(0);
      expect(p.ultPoints).toBe(0);
      expect(p.damageDealt ?? 0).toBe(0);
      expect(p.credits).toBe(credits); // Same normal round payout as before; no $200 added.
    }
  });
});
