import { describe, expect, it } from 'vitest';
import { AGENTS_BY_ID, MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { LivePlayerState, TeamSide } from '../types';
import { AREA_AIM_SETTLE_SEC, splitStepThreatened } from './AreaEffects';
import { CombatResolver, computeShotModifiers } from './CombatResolver';
import { distance } from './Navigation';
import { createSeededRng } from './SeededRng';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';
import { planSplit, SPLIT_LINK_WINDOW_SEC, splitContact, splitPace } from './SplitExecute';
import { BASE_MOVE_SPEED, TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const open = { ...MAPS_BY_ID.abyss, walkableGrid: undefined, collisionPolygons: [] };
const point = { x: 500, y: 500 };
function player(id: string, side: TeamSide, agentId = 'jett'): LivePlayerState {
  return { playerId: id, teamSide: side, handle: id, alive: true, agentId, kills: 0, deaths: 0, assists: 0,
    hp: 100, armor: 0, weaponId: 'classic', credits: 0, microCommand: 'AUTO', facingRad: 0,
    position: { ...point }, hasSpike: false, ultPoints: 0, maxUltPoints: 8 };
}

describe('合流 · 离架、奔跑和重新瞄准', () => {
  it.each(['vandal', 'stinger', 'operator'])('%s 真实奔逃不保留旧的架枪/稳定首发，贴身也降准', weaponId => {
    const shooter = { ...player('hold', 'B'), weaponId, holdingAngle: true };
    const target = { ...player('entry', 'A'), holdingAngle: false };
    const base = { shooter, target, distanceUnits: 90, los: 'clear' as const, shooterMoving: false,
      targetMoving: true, isRefragOpportunity: false, isClutchPlayer: false, settledFirstShot: true };
    const held = computeShotModifiers(base);
    const running = computeShotModifiers({ ...base, areaRunning: true });
    expect(held.holdingAngleBonus).toBe(true);
    expect(running.holdingAngleBonus).toBe(false);
    expect(running.hitChance).toBeLessThan(held.hitChance);
    expect(running.headshotChance).toBeLessThan(held.headshotChance);
  });

  it('真实已预警技能让 B 方最后一步仍失架；交火不继承原准星，站稳后恢复射击', () => {
    const shooter = { ...player('defender', 'B'), holdingAngle: true };
    const caster = player('caster', 'A', 'brimstone');
    caster.position = { x: 527, y: 536 };
    shooter.facingRad = Math.atan2(36, 27);
    const players = [caster, shooter];
    const ai = new TacticalAI(), utilities = new UtilitySystem(), combat = new CombatResolver();
    ai.initRound({ map: open, players, rosterById: {}, roundNumber: 8, attackingSide: 'A', rng: createSeededRng(42) });
    const combatAt = (t: number) => combat.step(FIXED_DT, {
      map: open, players, rosterById: {}, activeUtilities: utilities.activeUtilities, droppedWeapons: [],
      roundNumber: 8, roundTimeSec: t, attackingSide: 'A', firstBloodTaken: false, rng: () => 0.99,
      isPlayerMoving: id => ai.isPlayerMoving(id), isPlayerPlantingOrDefusing: id => id === caster.playerId,
      areaAimState: id => ai.getAreaAimState(id, t),
    });
    // Acquire a real target and fire before any displacement. Prevent the
    // fixture caster from firing so the trace only contains the original holder.
    let primed = 0;
    for (let i = 0; i < 120; i++) primed += combatAt(10 + i * FIXED_DT).shots.length;
    expect(primed).toBeGreaterThan(1);
    caster.utilityCharges = { Q: 1 };
    expect(utilities.queueAbilityCast({
      caster, slot: 'Q', targetPos: point, overrideRadius: 9, overrideDurationSec: 2,
    })).toBe(true);
    let lastRun = -Infinity, firstRunning = true, firstStoppedShot = Infinity, settledFrames = 0;
    for (let i = 0; i < 110; i++) {
      const t = 12 + i * FIXED_DT;
      utilities.tick(FIXED_DT, open, players);
      ai.step({ dt: FIXED_DT, map: open, players, attackingSide: 'A', utilities, roundTimeSec: t,
        phaseTimeRemainingSec: 70, spikePlanted: false, spikeSite: null, spikePosition: null,
        spikeTimerSec: 0, tacticalMarkers: [] });
      const phase = ai.getAreaAimState(shooter.playerId, t);
      const facing = shooter.facingRad;
      const { shots } = combatAt(t);
      if (phase === 'running') {
        expect(shooter.holdingAngle).toBe(false);
        expect(ai.isPlayerMoving(shooter.playerId)).toBe(true);
        expect(shooter.facingRad).toBe(facing);
        if (firstRunning) expect(shots).toHaveLength(0);
        firstRunning = false;
        lastRun = t;
      } else if (phase === 'settling') {
        settledFrames++;
        expect(shots).toHaveLength(0);
        expect(shooter.holdingAngle).toBe(false);
      } else if (lastRun > 0 && shots.length) {
        firstStoppedShot = Math.min(firstStoppedShot, t);
      }
    }
    expect(lastRun).toBeGreaterThan(12);
    expect(settledFrames).toBeGreaterThan(5);
    expect(firstStoppedShot - lastRun).toBeGreaterThan(AREA_AIM_SETTLE_SEC);
    expect(firstStoppedShot - lastRun).toBeLessThan(0.95);
    expect(distance(point, shooter.position)).toBeGreaterThan(9);
  });

  it('尚不能听见、队友技能和安全侧路径都不造成假等待；已预警危险只挡下一段', () => {
    const caster = player('grenade', 'B', 'sova'), runner = player('trade', 'A');
    const util = new UtilitySystem();
    caster.utilityCharges = { Q: 1 };
    expect(util.queueAbilityCast({ caster, slot: 'Q', targetPos: { x: 521, y: 500 },
      overrideRadius: 11, delaySec: 1 })).toBe(true);
    const toward = { x: 580, y: 500 }, aside = { x: 500, y: 570 };
    expect(splitStepThreatened(runner, open, util, toward, 16)).toBe(false);
    util.tick(0.72, open, [runner, caster]);
    expect(splitStepThreatened(runner, open, util, toward, 16)).toBe(true);
    expect(splitStepThreatened(runner, open, util, aside, 16)).toBe(false);
    expect(splitStepThreatened(caster, open, util, toward, 16)).toBe(false);
  });
});

function splitFixture() {
  const sim = new MatchSimulator({ teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!, matchId: 'split-readiness',
    bestOf: 3, mapOrder: ['haven', 'bind', 'lotus'], seed: 626 });
  const { map, players } = sim.getSnapshot();
  const allies = players.filter(p => p.teamSide === 'A');
  const plan = planSplit(map, 'A', allies, new Map(), false, BASE_MOVE_SPEED, true)!;
  return { plan, first: plan.lanes[0]!, wing: plan.lanes[1]! };
}

describe('合流 · 双路真实到位、失联补位与掩护节奏', () => {
  it('预测走合法折线，包点附近和预测很好都不能假报两路到位', () => {
    const { plan, first, wing } = splitFixture();
    expect([...plan.orders].some(([id, o]) => {
      const p = plan.lanes.flatMap(l => l.members).find(p => p.playerId === id)!;
      return o.initialDistance > distance(p.position, o.gate) + 1;
    })).toBe(true);
    const hasArrived = () => ({ distance: 0, speed: BASE_MOVE_SPEED });
    first.members[0]!.position = { ...first.gate };
    wing.members[0]!.position = { ...first.gate };
    const onlyMain = splitContact(plan, 4, 4, hasArrived);
    expect(onlyMain.lanes.filter(l => l.readyId)).toHaveLength(1);
    expect(onlyMain.mode).toBeUndefined();
    wing.members[0]!.position = { ...wing.gate };
    const both = splitContact(plan, 4.1, 4.1, hasArrived);
    expect(both.lanes.map(l => l.readyId)).toEqual([first.members[0]!.playerId, wing.members[0]!.playerId]);
    expect(both.mode).toBe('two-lane');
  });

  it('长路仍在推进就不当成失联，等到实际入门再同时启动', () => {
    const { plan, first, wing } = splitFixture();
    first.members[0]!.position = { ...first.gate };
    let distanceLeft = BASE_MOVE_SPEED * 7;
    const sample = () => ({ distance: distanceLeft, speed: BASE_MOVE_SPEED });
    expect(splitContact(plan, 3, 3, sample).mode).toBeUndefined();
    for (let i = 1; i < 7; i++) {
      distanceLeft -= BASE_MOVE_SPEED;
      expect(splitContact(plan, 3 + i, 3 + i, sample).mode).toBeUndefined();
    }
    wing.members[0]!.position = { ...wing.gate };
    expect(splitContact(plan, 10, 10, sample).mode).toBe('two-lane');
  });

  it.each([false, true])('真实站入包区（遭遇预警=%s）可以叫补枪，但不假称两路到位', underWarning => {
    const sim = new MatchSimulator({ teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!, matchId: 'occupied-site',
      bestOf: 3, mapOrder: ['haven', 'bind', 'lotus'], seed: 816 });
    const { map, players } = sim.getSnapshot();
    const ai = new TacticalAI(), utilities = new UtilitySystem();
    const plan = ai.initRound({ map, players, attackingSide: 'A', roundNumber: 4, rng: createSeededRng(9),
      rosterById: {}, overrideTargets: { targetSite: 'A', secondarySite: 'C', defaultDurationSec: 7 } });
    const site = map.siteZones.find(z => z.site === 'A')!;
    const scout = players.find(p => p.teamSide === 'A' && !p.hasSpike)!;
    scout.position = { ...site.plantPoint };
    // Isolate the actual scripted warning from automatic enemy casts in the control.
    for (const p of players) if (p.teamSide === 'B') {
      p.utilityCharges = {};
      p.ultPoints = 0;
    }
    if (underWarning) {
      const caster = players.find(p => p.teamSide === 'B')!;
      const slot = AGENTS_BY_ID.raze!.abilities.find(a => a.utilityType === 'molly')!.slot;
      Object.assign(caster, { agentId: 'raze', utilityCharges: { [slot]: 1 } });
      expect(utilities.queueAbilityCast({ caster, slot, targetPos: site.plantPoint })).toBe(true);
    }
    plan.executeStartSec = 4;
    const messages: string[] = [];
    let scoutRan = false;
    for (let i = 0; i < 120 && !plan.executeEntryLaunched; i++) {
      utilities.tick(FIXED_DT, map, players);
      const out = ai.step({ dt: FIXED_DT, map, players, attackingSide: 'A', utilities, roundTimeSec: 4 + i * FIXED_DT,
        phaseTimeRemainingSec: 84, spikePlanted: false, spikeSite: null, spikePosition: null,
        spikeTimerSec: 0, tacticalMarkers: [] });
      messages.push(...out.commentaryMessages.map(m => m.text));
      scoutRan ||= ai.getAreaAimState(scout.playerId, 4 + i * FIXED_DT) === 'running';
    }
    expect(scoutRan).toBe(underWarning);
    expect(plan.executeEntryLaunched).toBe(true);
    expect(messages.some(m => m.includes('已有队员进点'))).toBe(true);
    expect(messages.some(m => m.includes('两路到位，同步接敌'))).toBe(false);
  });

  it('补位领队实际走近时不继承旧领队的最短路程，自己的路线真停才降级', () => {
    const { plan, first, wing } = splitFixture();
    const lead = wing.members[0]!;
    first.members[0]!.position = { ...first.gate };
    let lostContact = false, backupDistance = 280;
    const sample = (p: LivePlayerState) => ({
      distance: p === lead ? 36 : backupDistance,
      speed: BASE_MOVE_SPEED,
      interrupted: p === lead && lostContact,
    });
    expect(splitContact(plan, 4, 4, sample).mode).toBeUndefined();
    const deadline = plan.deadline;
    lostContact = true;
    expect(splitContact(plan, 4.8, 4.8, sample).mode).toBeUndefined();
    backupDistance = 194;
    // This still exceeds the first lead's old ETA, but the new lead is
    // moving. The already-ready route should not abandon their partner.
    expect(splitContact(plan, 6.25, 6.25, sample).mode).toBeUndefined();
    expect(splitContact(plan, 8.45, 8.45, sample).mode).toBe('recover');
    expect(plan.deadline).toBe(deadline);
  });

  it('落点封住路线不抢进、不报同步；队友阵亡时活人可补上，长时间失联只退化跟进', () => {
    const { plan, first, wing } = splitFixture();
    const [lead, backup] = wing.members;
    const sample = () => ({ distance: 55, speed: BASE_MOVE_SPEED });
    first.members[0]!.position = { ...first.gate };
    lead!.position = { ...wing.gate };
    const leadOrder = plan.orders.get(lead!.playerId)!;
    const followerOrder = plan.orders.get(backup!.playerId)!;
    leadOrder.routeBlocked = true;
    expect(splitContact(plan, 5, 5, sample).mode).toBeUndefined();
    expect(splitContact(plan, 5 + SPLIT_LINK_WINDOW_SEC + .01, 7.21, sample).mode).toBe('recover');
    lead!.alive = false;
    backup!.position = { ...wing.gate };
    expect(splitContact(plan, 7.3, 7.3, sample).lanes[1]?.readyId).toBe(backup!.playerId);
    expect(splitContact(plan, 7.3, 7.3, sample).mode).toBe('two-lane');
    expect(splitPace(backup!, followerOrder, true, 0)).toBe(1);
  });
});
