import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import { ALL_MAPS } from '../data/maps';
import type { MapId, RoundHistoryEntry, SiteId } from '../types';
import { distance, isSegmentWalkable, routeThrough } from './Navigation';
import { MAP_UNITS_TO_METERS } from './SimulationCalibration';
import { MatchSimulator } from './SimulationLoop';
import { planSplit, selectAttackSite, splitGates, splitPace } from './SplitExecute';
import { BASE_MOVE_SPEED, TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const teamA = TEAMS_BY_ID.xlg!, teamB = TEAMS_BY_ID.edg!;
function game(mapId: MapId = 'haven') {
  const teamAAgents = Object.fromEntries(teamA.roster.map((p, i) =>
    [p.id, ['jett', 'kayo', 'omen', 'killjoy', 'sage'][i]!]));
  return new MatchSimulator({
    teamA, teamB, matchId: 'split-exec', bestOf: 3,
    mapOrder: [mapId, ...(['haven', 'bind', 'lotus'] as const).filter(id => id !== mapId).slice(0, 2)],
    mapDrafts: [{ mapId, startingAttackSide: 'A', teamAAgents }],
    initialScore: { roundNumber: 25, teamARounds: 12, teamBRounds: 12 }, seed: 777,
  });
}

function drill(mapId: MapId, site: SiteId) {
  const { map, players } = game(mapId).getSnapshot();
  expect(map.id).toBe(mapId);
  const allies = players.filter(p => p.teamSide === 'A');
  const ai = new TacticalAI(), utilities = new UtilitySystem();
  ai.initRound({ map, players: allies, attackingSide: 'A', roundNumber: 3, rosterById: {},
    overrideTargets: { targetSite: site, secondarySite: map.sites.find(s => s !== site)!, defaultDurationSec: 3 } });
  ai.setTeamTactic('A', `EXECUTE_${site}`, map, allies, 'A', 0, false);
  const dt = 1 / 60;
  const [main, wing] = splitGates(map, site)!;
  const arrivals = [new Set<string>(), new Set<string>()];
  const assigned = new Map<string, number>();
  const entry = allies.find(p => p.agentId === 'jett')!;
  const gaps: number[] = [];
  let plant = false;
  for (let tick = 0; tick < 2400; tick++) {
    utilities.tick(dt, map, allies);
    const out = ai.step({ dt, map, players: allies, attackingSide: 'A', utilities,
      phaseTimeRemainingSec: 100 - tick * dt, roundTimeSec: tick * dt, spikePlanted: false,
      spikeSite: null, spikePosition: null, spikeTimerSec: 0, tacticalMarkers: [] });
    for (const [i, gate] of [main, wing].entries()) {
      const lane = arrivals[i]!;
      for (const p of allies) {
        if (tick === 0 && p.intentLabel?.startsWith(gate.calloutZh)) assigned.set(p.playerId, i);
        if (assigned.get(p.playerId) === i && distance(p.position, gate.position) <= 12) lane.add(p.playerId);
      }
    }
    const front = arrivals[assigned.get(entry.playerId) ?? 0]!;
    const followId = [...front][1];
    const second = allies.find(p => p.playerId === followId);
    if (second?.aiState === 'TRADE' && !second.holdingAngle && !entry.holdingAngle) {
      gaps.push(distance(entry.position, second.position) * MAP_UNITS_TO_METERS);
    }
    if (out.spikePlantedNow) { plant = true; break; }
  }
  return { plant, arrivals, entry, gaps, front: arrivals[assigned.get(entry.playerId)!]! };
}

describe('双路协同进点', () => {
  it.each(ALL_MAPS)('$id 每个包点两条分离且整段合法的入口，裂变峡谷用南北双出生区', map => {
    for (const zone of map.siteZones) {
      const [a, b] = splitGates(map, zone.site)!;
      expect(distance(a.position, b.position)).toBeGreaterThan(80);
      for (const node of [a, b]) {
        const origin = node === b && map.spawnZones.attack.secondSpawn
          ? map.spawnZones.attack.secondSpawn.center : map.attackerSpawn;
        const legs = routeThrough(map, origin, node.position, zone.plantPoint);
        expect(legs.length).toBeGreaterThan(2);
        expect(legs).toContainEqual(node.position);
        for (let i = 1; i < legs.length; i++) {
          expect(isSegmentWalkable(map, legs[i - 1]!, legs[i]!, 1)).toBe(true);
        }
      }
    }
  });

  it('同一次选点抽样，对上轮失利降权、第三轮不复读，旧档缺字段仍能选点', () => {
    const last: RoundHistoryEntry = { roundNumber: 1, winnerSide: 'B', attackingSide: 'A', attackSite: 'A',
      reason: 'ELIMINATION', teamABuyTier: 'Full', teamBBuyTier: 'Full' };
    const sites = MAPS_BY_ID.bind.sites;
    expect(selectAttackSite(sites, [{ ...last, attackSite: undefined }], .3)).toBe(0);
    expect(selectAttackSite(sites, [last], .3)).toBe(1);
    expect(selectAttackSite(sites, [last, last], 0)).toBe(1);
  });

  it('实况接管：两队列同时走不同入口，先有真实封烟、闪光，再由决斗率先突破、补枪跟进', () => {
    const sim = game();
    sim.setTeamTactic('A', 'EXECUTE_A');
    sim.skipBuyPhase();
    const copy = MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportResumeState()!)));
    const [left, right] = splitGates(MAPS_BY_ID.haven, 'A')!;
    let smoke = -1, flash = -1, entry = -1, second = -1;
    for (let tick = 0; tick < 980; tick++) {
      sim.stepFixedTick();
      const snap = sim.getSnapshot();
      const allies = snap.players.filter(p => p.teamSide === 'A');
      if (tick === 0) {
        const sizes = [left, right].map(n => allies.filter(p => p.intentLabel?.startsWith(n.calloutZh)).length);
        expect(sizes.sort()).toEqual([2, 3]);
        expect(snap.commentaryFeed.some(c => c.text.includes('夹击'))).toBe(true);
      }
      const casts = snap.activeUtilities.filter(u => u.ownerSide === 'A');
      if (smoke < 0 && casts.some(u => u.utilityType === 'smoke')) smoke = tick;
      if (flash < 0 && casts.some(u => u.utilityType === 'flash')) flash = tick;
      if (entry < 0 && allies.some(p => p.agentId === 'jett' && p.aiState === 'ENTRY')) entry = tick;
      if (second < 0 && allies.some(p => p.aiState === 'TRADE')) second = tick;
    }
    expect(smoke).toBeGreaterThan(0);
    expect(flash).toBeGreaterThan(smoke);
    expect(entry).toBeGreaterThanOrEqual(flash);
    expect(second).toBeGreaterThan(entry);
    copy.skipBuyPhase();
    for (let tick = 0; tick < 980; tick++) copy.stepFixedTick();
    expect(copy.getSnapshot().players).toEqual(sim.getSnapshot().players);
  });

  it.each(ALL_MAPS)('$id 无对手演练：每个包点都要两路实过入口并下包', map => {
    for (const site of map.sites) {
      const { plant, arrivals, entry, front } = drill(map.id, site);
      expect(plant).toBe(true);
      expect(arrivals.map(a => a.size).sort()).toEqual([2, 3]);
      expect([...front][0]).toBe(entry.playerId);
    }
  });

  it('起点靠前的补枪位不抢跑，过门后随决斗错层前进', () => {
    const { gaps } = drill('haven', 'A');
    expect(gaps.length).toBeGreaterThan(60);
    expect(gaps.filter(d => d >= 1.8 && d <= 3).length / gaps.length).toBeGreaterThan(.8);
  });

  it('同一点上次主路三人，这次主动换成连接三人', () => {
    const { map, players } = game().getSnapshot();
    const ai = new TacticalAI();
    const plan = ai.initRound({ map, players, attackingSide: 'A', roundNumber: 3, rosterById: {},
      recentAttacks: [{ roundNumber: 2, winnerSide: 'A', reason: 'ELIMINATION', attackingSide: 'A',
        teamABuyTier: 'Full', teamBBuyTier: 'Full', attackSite: 'A', splitMainCount: 3 }],
      overrideTargets: { targetSite: 'A', secondarySite: 'C', defaultDurationSec: 3 } });
    ai.step({ dt: 1 / 60, map, players, attackingSide: 'A', utilities: new UtilitySystem(),
      phaseTimeRemainingSec: 80, roundTimeSec: 12, spikePlanted: false, spikeSite: null,
      spikePosition: null, spikeTimerSec: 0, tacticalMarkers: [] });
    expect(plan.splitMainCount).toBe(2);
  });

  it('跟进者落后时追近、低于 1.9m 时制动，领队阵亡立即补位', () => {
    const { map, players } = game().getSnapshot();
    const group = planSplit(map, 'A', players.filter(p => p.teamSide === 'A'), new Map(), false, BASE_MOVE_SPEED)!;
    const [id, order] = [...group.orders].find(([id, o]) => o.ahead && !players.find(p => p.playerId === id)!.hasSpike)!;
    const p = players.find(a => a.playerId === id)!;
    const lead = order.ahead!;
    // Both have already cleared the gate. This drill isolates recovery on
    // a straight segment from the pre-entry wait tested above.
    order.passed = order.aheadOrder!.passed = true;
    lead.holdingAngle = false;
    lead.position = { ...order.finish, x: order.finish.x + 300 };
    p.position = { ...lead.position, x: lead.position.x + 60 };
    let frames = 0;
    for (; frames < 180; frames++) {
      const speed = splitPace(p, order, true, 10);
      lead.position.x -= BASE_MOVE_SPEED / 60;
      p.position.x -= speed * BASE_MOVE_SPEED / 60;
      if (distance(lead.position, p.position) * MAP_UNITS_TO_METERS <= 3) break;
    }
    expect(frames).toBeLessThan(180);
    expect(distance(lead.position, p.position) * MAP_UNITS_TO_METERS).toBeGreaterThanOrEqual(1.8);
    lead.position.x = order.finish.x + 90;
    p.position.x = lead.position.x + 15;
    expect(splitPace(p, order, true, 10)).toBe(0);
    lead.alive = false;
    expect(splitPace(p, order, true, 10)).toBe(1);
  });
});
