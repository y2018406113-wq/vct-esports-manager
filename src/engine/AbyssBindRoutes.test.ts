import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import { planControl } from './DefaultControl';
import { distance } from './Navigation';
import { createSeededRng } from './SeededRng';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';
import { planSplit, SPLIT_GATE_RADIUS, SPLIT_LINK_WINDOW_SEC, splitContact, splitGates, splitPace } from './SplitExecute';
import { BASE_MOVE_SPEED, TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

function opening(id: 'abyss' | 'bind', site: 'A' | 'B') {
  const teamA = TEAMS_BY_ID.xlg!;
  const teamAAgents = Object.fromEntries(teamA.roster.map((p, i) =>
    [p.id, ['jett', 'kayo', 'omen', 'killjoy', 'sage'][i]!]));
  const sim = new MatchSimulator({
    teamA, teamB: TEAMS_BY_ID.edg!, matchId: 'split-corridors', seed: 20261215, bestOf: 3,
    mapOrder: [id, 'haven', 'lotus'], mapDrafts: [{ mapId: id, startingAttackSide: 'A', teamAAgents }],
  });
  const { map, players } = sim.getSnapshot();
  const pack = players.filter(p => p.teamSide === 'A');
  for (const p of pack) {
    p.weaponId = 'vandal';
    p.utilityCharges = { E: 1, Q: 1, C: 1 };
  }
  const ai = new TacticalAI();
  const round = ai.initRound({
    map, players: pack, attackingSide: 'A', roundNumber: 6, rosterById: {},
    rng: createSeededRng(20261215), overrideTargets: { targetSite: site,
      secondarySite: site === 'A' ? 'B' : 'A', defaultDurationSec: 10 },
  });
  const opening = planControl(map, pack, round.attackerRoles, site, undefined, m => m.attackerSpawn)!;
  return { ai, map, pack, round, opening };
}

describe('深中路与无中路的入口同步', () => {
  it.each([
    ['bind', 'A', 'a-bath', 'a-short', 'a-link', 'a-bath-exit', 'a-short'],
    ['bind', 'B', 'b-long', 'b-short', 'b-link', 'b-garden', 'b-window'],
    ['abyss', 'A', 'a-lobby', 'mid-top', 'mid-vent', 'a-main', 'a-secret'],
    ['abyss', 'B', 'b-main', 'mid-library', 'mid-bend', 'b-choke', 'b-link'],
  ] as const)('%s %s 先分开预备，再以真人到门和真实烟闪为准', (id, site, main, wing, link, left, right) => {
    const { map, ai, pack, round, opening: control } = opening(id, site);
    const gates = splitGates(map, site)!;
    expect(gates.map(n => n.id)).toEqual([left, right]);
    const labels = [main, main, wing, wing, link].map(key => map.navNodes.find(n => n.id === key)!.calloutZh);
    expect([...control.orders.values()].map(n => n.name).sort()).toEqual(labels.sort());
    if (id === 'bind') expect([...control.orders.values()].some(n => n.zone === 'Mid')).toBe(false);
    expect(round.attackerRoles.get(pack.find(p => p.hasSpike)!.playerId)).toBe('SUPPORT');

    // Isolate timing from opposition. Start at legal pre-execute positions,
    // then use actual nav, movement, cooldowns, utility landing and command flow.
    for (const p of pack) p.position = { ...control.orders.get(p.playerId)!.goal };
    const utilities = new UtilitySystem();
    const arrivals = [Infinity, Infinity];
    let smoke = Infinity, flash = Infinity, released = Infinity;
    for (let tick = 0; tick < 20 / FIXED_DT && !round.executeEntryLaunched; tick++) {
      const now = tick * FIXED_DT;
      utilities.tick(FIXED_DT, map, pack);
      const out = ai.step({ dt: FIXED_DT, map, players: pack, attackingSide: 'A', utilities,
        phaseTimeRemainingSec: 95 - now, roundTimeSec: now, spikePlanted: false,
        spikePosition: null, spikeSite: null, spikeTimerSec: 0, tacticalMarkers: [] });
      if (round.executeStartSec == null) continue;
      for (const [i, gate] of gates.entries()) {
        if (pack.some(p => p.intentLabel?.startsWith(gate.calloutZh) &&
          distance(p.position, gate.position) <= SPLIT_GATE_RADIUS)) arrivals[i] = Math.min(now, arrivals[i]!);
      }
      if (utilities.activeUtilities.some(u => u.utilityType === 'smoke')) smoke = Math.min(now, smoke);
      if (utilities.activeUtilities.some(u => u.utilityType === 'flash')) flash = Math.min(now, flash);
      if (out.commentaryMessages.some(m => m.text.includes('两路到位，同步接敌'))) released = now;
    }
    expect(released).toBeLessThan(Infinity);
    expect(Math.abs(arrivals[0]! - arrivals[1]!)).toBeLessThan(SPLIT_LINK_WINDOW_SEC);
    expect(Math.max(...arrivals)).toBeLessThanOrEqual(released);
    expect(smoke).toBeLessThan(flash);
    expect(flash).toBeLessThanOrEqual(released);
  });

  it('慢路受阻时不再压慢畅通路，也不虚报双路到位', () => {
    const { map, pack, round } = opening('abyss', 'B');
    const split = planSplit(map, 'B', pack, round.attackerRoles, true, BASE_MOVE_SPEED, true)!;
    const [fast, slow] = split.lanes;
    const lead = fast!.members[0]!;
    const order = split.orders.get(lead.playerId)!;
    const check = (blocked: boolean) => splitContact(split, 2, 2, p => ({
      distance: fast!.members.includes(p) ? 90 : 185, speed: BASE_MOVE_SPEED,
      interrupted: blocked && slow!.members.includes(p),
    }));
    expect(check(false).mode).toBeUndefined();
    expect(splitPace(lead, order, false, 0)).toBeLessThan(1);
    expect(check(true).mode).toBeUndefined();
    expect(splitPace(lead, order, false, 0)).toBe(1);
  });

  it('其他地图继续按原指挥开局，不套用两图的协同节拍', () => {
    const { pack, round } = opening('bind', 'A');
    const split = planSplit(MAPS_BY_ID.haven, 'A', pack, round.attackerRoles, false, BASE_MOVE_SPEED, true)!;
    expect(split.coordinatedApproach).toBe(false);
  });
});
