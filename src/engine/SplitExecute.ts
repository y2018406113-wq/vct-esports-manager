import type { LayoutMapId, LivePlayerState, Point2D, RoundHistoryEntry, SiteId, TacticalMapData } from '../types';
import { distance, findPath, getPathLength, isSegmentWalkable, pointToSegmentDistance, routeThrough } from './Navigation';
import { MAP_UNITS_TO_METERS } from './SimulationCalibration';
import type { AttackerTacticalRole } from './TacticalAI';

// Explicit gates on the live navigation graph. Not every layout has a real Mid:
// Bind uses the second lane and Fracture has separate south/north spawns.
const gates: Record<LayoutMapId, Partial<Record<SiteId, [string, string]>>> = {
  abyss:    { A: ['a-choke', 'a-ct-east'], B: ['b-choke', 'b-link'] },
  bind:     { A: ['a-bath-exit', 'a-short'], B: ['b-garden', 'b-window'] },
  corrode:  { A: ['a-yard', 'a-link'], B: ['b-main', 'b-link'] },
  haven:    { A: ['a-long', 'a-short-choke'], B: ['b-front', 'garage-door'], C: ['c-choke', 'c-ct'] },
  lotus:    { A: ['a-tree', 'a-stairs'], B: ['b-main', 'a-link'], C: ['c-main', 'c-waterfall'] },
  summit:   { A: ['a-choke', 'a-link'], B: ['b-choke', 'b-link'] },
  sunset:   { A: ['a-main', 'a-elbow'], B: ['b-choke', 'b-market'] },
  ascent:   { A: ['a-choke', 'a-tree'], B: ['b-lane', 'mid-market-south'] },
  fracture: { A: ['e-lobe', 'e-arm-mid'], B: ['b-south', 'b-main'] },
  pearl:    { A: ['a-lobby', 'mid-east'], B: ['b-lobby', 'mid-west'] },
  split:    { A: ['a-lobby', 'a-ct'], B: ['b-lobby', 'mid-bottom'] },
};

export function splitGates(map: TacticalMapData, site: SiteId) {
  if (map.scoreOnly || map.id === 'breeze' || map.id === 'icebox') return;
  const names = gates[map.id]?.[site];
  if (!names) return;
  const [a, b] = names.map(id => map.navNodes.find(n => n.id === id));
  if (a && b) return [a, b] as const;
}

// Consume the existing seeded site draw once. History is per attacking side on
// this map, including OT. A lost call decays faster; no third identical default.
export function selectAttackSite(sites: SiteId[], history: RoundHistoryEntry[], roll: number) {
  const last = history.at(-1);
  const weights: number[] = sites.map(site => {
    if (site === last?.attackSite) {
      if (history.at(-2)?.attackSite === site) return 0;
      return last.winnerSide === last.attackingSide ? 0.65 : 0.3;
    }
    // On three-site layouts, use the spare option instead of alternating
    // between the same two defended sites after two failed calls.
    const recent = history.filter(h => h.attackSite === site).slice(-2);
    return sites.length > 2 && recent.length === 2 && recent.every(h => h.winnerSide !== h.attackingSide) ? 0.35 : 1;
  });
  let cursor = roll * weights.reduce((sum, w) => sum + w, 0);
  return sites.findIndex((_, i) => (cursor -= weights[i]!) < 0);
}

type Order = {
  lane: string;
  gate: Point2D;
  passed: boolean;
  finish: Point2D;
  ahead?: LivePlayerState;
  aheadOrder?: Order;
  slot: number;
  fromBarrier: boolean;
  delay: number;
};

export const SPLIT_SPACING = 2.3 / MAP_UNITS_TO_METERS;

// Clear the plant point itself for the carrier. Each offset must be reachable
// directly from the plant point, not across a thin wall or over an Abyss hole.
function sector(map: TacticalMapData, plant: Point2D, taken: Point2D[], start: number) {
  for (let i = 0; i < 16; i++) {
    const angle = start + Math.PI * i / 8;
    const p = { x: plant.x + Math.cos(angle) * SPLIT_SPACING, y: plant.y + Math.sin(angle) * SPLIT_SPACING };
    if (taken.every(q => distance(p, q) * MAP_UNITS_TO_METERS >= 1.8) &&
        isSegmentWalkable(map, plant, p, 2)) {
      taken.push(p);
      return p;
    }
  }
  return plant;
}

export function planSplit(
  map: TacticalMapData, site: SiteId, players: LivePlayerState[],
  roles: Map<string, AttackerTacticalRole>, wingHeavy: boolean, speed: number, fromBarrier = false,
) {
  const lanes = splitGates(map, site);
  if (!lanes || players.length < 4) return;
  const plant = map.siteZones.find(z => z.site === site)!.plantPoint;
  // The carrier anchors the shortest lane. The straight line to the nearer
  // marker can hide a long detour around a wall (notably Haven B → Garage).
  // With two independent approaches and no central connector keep the
  // existing pairs together instead of routing the carrier across a lobby.
  const connected = map.sites.length > 2 || map.navNodes.some(n => n.zone === 'Mid');
  const carrier = connected ? players.find(p => p.hasSpike) : undefined;
  const direct = carrier ? findPath(map, carrier.position, plant, { margin: 2, snapToWalkable: true }) : [];
  const proximity = lanes.map(gate => direct.slice(1).reduce((d, point, i) =>
    Math.min(d, pointToSegmentDistance(gate.position, direct[i]!, point)), Infinity));
  const carrierLane = proximity[0]! <= proximity[1]! ? 0 : 1;
  const costs = players.map(p => {
    const [a, b] = lanes;
    const delta = distance(p.position, a.position) - distance(p.position, b.position);
    return { p, delta: p === carrier ? (carrierLane ? Infinity : -Infinity) : delta };
  }).sort((a, b) => a.delta - b.delta);
  const main = players.length === 4 || wingHeavy ? 2 : 3;
  const orders = new Map<string, Order>();
  const taken: Point2D[] = [];
  const groups = lanes.map((node, i) => {
    const members = (i ? costs.slice(main) : costs.slice(0, main)).map(c => c.p);
    const gate = node.position;
    const entry = (p: LivePlayerState) => roles.get(p.playerId) === 'ENTRY';
    members.sort((a, b) => Number(entry(b)) - Number(entry(a)) ||
      Number(a.hasSpike) - Number(b.hasSpike) || distance(a.position, gate) - distance(b.position, gate));
    const lead = members[0]!;
    const route = routeThrough(map, gate, plant);
    const eta = distance(lead.position, gate) + getPathLength(route);
    return { members, gate, eta, lead: entry(lead), name: node.calloutZh };
  });
  const slow = Math.max(...groups.map(g => g.eta));
  for (const [i, g] of groups.entries()) {
    const { gate } = g;
    // Bound the rendezvous: a flank delayed in combat must never stall a plant.
    const leadIn = g.lead ? 0 : Math.min(1.2, Math.max(0, slow - g.eta) / speed) + 0.12;
    g.members.forEach((p, slot) => {
      const finish = p.hasSpike ? plant : sector(map, plant, taken, Math.PI * (i + slot * 0.5));
      orders.set(p.playerId, {
        lane: g.name, gate, finish, slot, fromBarrier, ahead: g.members[slot - 1],
        aheadOrder: slot ? orders.get(g.members[slot - 1]!.playerId) : undefined,
        // Never pull an advanced scout back out of a site to visit a marker.
        passed: p === carrier && !fromBarrier ? proximity[i]! > SPLIT_SPACING || getPathLength(direct) < distance(gate, plant) :
          distance(p.position, plant) < distance(gate, plant) && isSegmentWalkable(map, p.position, plant, 1),
        delay: p === carrier ? SPLIT_SPACING / speed : leadIn + slot * SPLIT_SPACING / speed,
      });
    });
  }
  return { site, main, orders, release: Infinity, coverReady: 0, label: site + ' 区 ' + main + '-' + (players.length - main) + ' 夹击 · ' +
    groups.map(g => g.name).join(' + ') };
}

export function splitPace(p: LivePlayerState, order: Order, launched: boolean, elapsed: number) {
  const leader = order.ahead;
  const approach = distance(p.position, order.gate);
  // A closer spawn is not an invitation to overtake the assigned first player.
  // Hold short of the gate, one interval per slot, and yield to an actual
  // engagement or a lost leader instead of indefinitely waiting for a dead unit.
  const regrouping = leader?.alive && !leader.damageRecoverySec && !order.aheadOrder?.passed;
  if (!order.passed && regrouping) {
    // A called rush releases an assembled group as a chain. After Default,
    // keep each staggered scout's own waiting slot until the prior one clears.
    const stop = 9 + order.slot * SPLIT_SPACING;
    if (approach < stop && (!order.fromBarrier || approach < distance(leader.position, order.gate) + SPLIT_SPACING)) return 0;
  }
  if (approach <= 9) order.passed = true;
  if (!launched || elapsed < order.delay) {
    return order.passed || (leader?.alive && distance(p.position, leader.position) < SPLIT_SPACING) ? 0 : 1;
  }
  if (p.hasSpike && distance(p.position, order.finish) < 100) return 1;
  if (!leader?.alive || leader.holdingAngle) return 1;
  const gap = distance(p.position, leader.position);
  const following = distance(leader.position, order.finish) < distance(p.position, order.finish);
  if (!following || distance(p.position, order.finish) < SPLIT_SPACING * 1.5) return 1;
  // Relative feedback, not a global speed buff. Open the gap at a choke,
  // then close again as soon as the first player clears the corner.
  if (gap * MAP_UNITS_TO_METERS < 1.9) return 0;
  return gap > SPLIT_SPACING ? 1.14 : 0.92;
}
