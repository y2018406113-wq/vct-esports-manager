import type { LayoutMapId, LivePlayerState, Point2D, RoundHistoryEntry, SiteId, TacticalMapData } from '../types';
import { distance, findPath, getPathLength, isSegmentWalkable, pointToSegmentDistance } from './Navigation';
import { DUEL_AND_SNOWBALL_CALIBRATION, MAP_UNITS_TO_METERS } from './SimulationCalibration';
import type { AttackerTacticalRole } from './TacticalAI';

// Explicit gates on the live navigation graph. Not every layout has a real Mid:
// Bind uses the second lane and Fracture has separate south/north spawns.
// Both old Abyss A gates shared the eastern fork. Stage on Main *before*
// entering the exposed bridge bend; pair with Secret off the western Mid leg.
const gates: Record<LayoutMapId, Partial<Record<SiteId, [string, string]>>> = {
  abyss:    { A: ['a-main', 'a-secret'], B: ['b-choke', 'b-link'] },
  bind:     { A: ['a-bath-exit', 'a-short'], B: ['b-garden', 'b-window'] },
  corrode:  { A: ['a-yard', 'a-link'], B: ['b-main', 'b-link'] },
  haven:    { A: ['a-long', 'a-short-choke'], B: ['b-front', 'garage-door'], C: ['c-choke', 'c-ct'] },
  lotus:    { A: ['a-tree', 'a-stairs'], B: ['b-main', 'a-link'], C: ['c-main', 'c-waterfall'] },
  summit:   { A: ['a-choke', 'a-link'], B: ['b-choke', 'b-link'] },
  sunset:   { A: ['a-main', 'a-elbow'], B: ['b-choke', 'b-market'] },
  ascent:   { A: ['a-choke', 'a-tree'], B: ['b-lane', 'mid-market-south'] },
  fracture: { A: ['e-lobe', 'a-main'], B: ['sw-arm', 'w-arm-top'] },
  pearl:    { A: ['a-lobby', 'mid-east'], B: ['b-lobby', 'mid-west'] },
  icebox:   { A: ['a-belt', 'a-pipes'], B: ['b-entry', 'kitchen'] },
  breeze:   { A: ['a-cave', 'a-link'], B: ['b-main', 'b-tunnel'] },
  split:    { A: ['a-lobby', 'a-ct'], B: ['b-lobby', 'mid-bottom'] },
};

// Pre-execute control points, not entry gates. On Bind the second pack goes
// directly into Short or Hookah, not through a made-up central connector.
// On Abyss let them clear the deep Mid leg while the main pack holds outside.
const approaches: Partial<Record<TacticalMapData['id'], Record<'A' | 'B', [string, string, string]>>> = {
  breeze: { A: ['a-hall', 'mid-floor', 'a-elbow'], B: ['b-lobby', 'mid-floor', 'mid-west'] },
  icebox: { A: ['a-bend', 'a-main', 'a-wing'], B: ['b-green', 'tube-bottom', 'mid-bottom'] },
  bind:  { A: ['a-bath', 'a-short', 'a-link'], B: ['b-long', 'b-short', 'b-link'] },
  abyss: { A: ['a-lobby', 'mid-top', 'mid-vent'], B: ['b-main', 'mid-library', 'mid-bend'] },
  // Stage outside Main while the wing crosses Catwalk to Tree or Bottom to Market.
  ascent: { A: ['a-lobby-west', 'mid-catwalk', 'mid-top'], B: ['b-main-entry', 'mid-courtyard', 'mid-link'] },
  // Fracture's mid belongs to defense. Align the two spawn wings before leaving the outer ring.
  fracture: { A: ['se-link', 'n-east', 'wp-f-14'], B: ['wp-f-4', 'n-west', 'atk-spawn'] },
};

export function splitSetup(map: TacticalMapData, site: SiteId) {
  const route = approaches[map.id];
  if (!route || (site !== 'A' && site !== 'B')) return;
  const [main, wing, link] = route[site].map(id => map.navNodes.find(n => n.id === id));
  if (main && wing && link) return { main, wing, link };
}

export function splitGates(map: TacticalMapData, site: SiteId) {
  if (map.scoreOnly) return;
  const names = gates[map.id]?.[site];
  if (!names) return;
  const [a, b] = names.map(id => map.navNodes.find(n => n.id === id));
  if (a && b) return [a, b] as const;
}

// Consume the existing seeded site draw once. History is per attacking side on
// this map, including OT. A lost call decays faster; no third identical default.
export function selectAttackSite(sites: SiteId[], history: RoundHistoryEntry[], roll: number,
  openingWeights?: Partial<Record<SiteId, number>>) {
  const last = history.at(-1);
  const weights: number[] = sites.map(site => {
    const preference = openingWeights?.[site] ?? 1;
    if (site === last?.attackSite) {
      if (history.at(-2)?.attackSite === site) return 0;
      return preference * (last.winnerSide === last.attackingSide ? 0.65 : 0.3);
    }
    // On three-site layouts, use the spare option instead of alternating
    // between the same two defended sites after two failed calls.
    const recent = history.filter(h => h.attackSite === site).slice(-2);
    return preference * (sites.length > 2 && recent.length === 2 &&
      recent.every(h => h.winnerSide !== h.attackingSide) ? 0.35 : 1);
  });
  let cursor = roll * weights.reduce((sum, w) => sum + w, 0);
  return sites.findIndex((_, i) => (cursor -= weights[i]!) < 0);
}

type Order = {
  lane: string;
  gate: Point2D;
  passed: boolean;
  advanced: boolean;
  initialDistance: number;
  finish: Point2D;
  ahead?: LivePlayerState;
  aheadOrder?: Order;
  slot: number;
  fromBarrier: boolean;
  delay: number;
  detached?: boolean;
  routeBlocked?: boolean;
  approachPace?: number;
};

type Lane = { gate: Point2D; exit: Point2D[]; members: LivePlayerState[] };
type Split = {
  site: SiteId;
  main: number;
  orders: Map<string, Order>;
  lanes: Lane[];
  coordinatedApproach: boolean;
  release: number;
  coverReady: number;
  smokeReady: number;
  mode?: 'two-lane' | 'recover';
  objectiveContact?: boolean;
  recentObjectiveContact?: { actor: LivePlayerState; at: number };
  waitingSince?: number;
  deadline?: number;
  progress: Array<{ leaderId?: string; eta: number; at: number } | undefined>;
  label: string;
};

export const SPLIT_SPACING = 2.3 / MAP_UNITS_TO_METERS;
export const SPLIT_GATE_RADIUS = 9;
// If a sister route loses contact, hold a safe ready lane for a normal trade window,
// not indefinitely. The overall failover is the original execute backstop.
export const SPLIT_LINK_WINDOW_SEC = DUEL_AND_SNOWBALL_CALIBRATION.refragWindowSec;
const EXECUTE_BACKSTOP_SEC = 12;

function pathTo(map: TacticalMapData, from: Point2D, to: Point2D) {
  const path = findPath(map, from, to, { margin: 2, snapToWalkable: true });
  return path.length ? path : findPath(map, from, to, { margin: 0, snapToWalkable: true });
}

function corridorOffset(p: Point2D, path: Point2D[]) {
  return path.slice(1).reduce((gap, q, i) => Math.min(gap, pointToSegmentDistance(p, path[i]!, q)), Infinity);
}

function laneArrival(p: LivePlayerState, lane: Lane, other: Lane, order: Order) {
  if (distance(p.position, lane.gate) <= SPLIT_GATE_RADIUS) return true;
  // Default may already be in a lane. Do not call a player on a shared
  // final segment, on another approach, or merely near the site "ready".
  return order.advanced && corridorOffset(p.position, lane.exit) <= SPLIT_GATE_RADIUS &&
    corridorOffset(p.position, other.exit) > SPLIT_SPACING;
}

type RouteProgress = { distance?: number; speed: number; interrupted?: boolean };

export function splitContact(plan: Split, now: number, elapsed: number,
  sample: (p: LivePlayerState, order: Order) => RouteProgress) {
  const lanes = plan.lanes.map((lane, i) => {
    let eta = Infinity;
    let leaderId: string | undefined;
    let readyId: string | undefined;
    let staffed = false;
    for (const p of lane.members) {
      const order = plan.orders.get(p.playerId)!;
      if (!p.alive || order.detached) continue;
      staffed = true;
      const route = sample(p, order);
      if (route.interrupted || order.routeBlocked) continue;
      if (laneArrival(p, lane, plan.lanes[1-i]!, order)) {
        readyId = leaderId = p.playerId;
        eta = 0;
        break;
      }
      const leg = route.distance ?? order.initialDistance;
      if (Number.isFinite(leg)) {
        eta = Math.max(0, leg - SPLIT_GATE_RADIUS) / route.speed;
        leaderId = p.playerId;
        break; // Followers cannot have an earlier arrival than their healthy route lead.
      }
    }
    const progress = plan.progress[i];
    // A backup starts on their own route and cannot be judged against the dead,
    // blinded or displaced leader's shorter ETA. Only their own progress renews
    // this local window; the team's original hard deadline never moves.
    if (!progress || progress.leaderId !== leaderId || eta < progress.eta - 0.15) {
      plan.progress[i] = { leaderId, eta, at: now };
    }
    return { eta, readyId, staffed, stalled: eta === Infinity || now - plan.progress[i]!.at >= SPLIT_LINK_WINDOW_SEC };
  });
  const eta = Math.max(...lanes.map(l => l.eta));
  if (plan.coordinatedApproach) {
    // Take the short leg at walk pace instead of advertising a lone peek.
    // Use *live path* ETA: if the partner is cut off, let the existing
    // recovery logic take over rather than indefinitely slowing this group.
    plan.lanes.forEach((lane, i) => {
      const pace = !Number.isFinite(eta) || eta <= 0 ? 1 : Math.max(0.55, lanes[i]!.eta / eta);
      for (const p of lane.members) plan.orders.get(p.playerId)!.approachPace = pace;
    });
  }
  // A predictable long lane is not a broken lane. Budget its initially
  // forecast travel plus one trade window; a later stall does not extend it.
  plan.deadline ??= now + Math.max(EXECUTE_BACKSTOP_SEC - elapsed,
    Number.isFinite(eta) ? eta + SPLIT_LINK_WINDOW_SEC : 0);
  const readyCount = lanes.filter(l => l.readyId).length;
  plan.waitingSince = readyCount ? (plan.waitingSince ?? now) : undefined;
  const expired = plan.waitingSince !== undefined && now - plan.waitingSince >= SPLIT_LINK_WINDOW_SEC;
  const stalled = lanes.some(l => !l.readyId && l.stalled);
  const mode: Split['mode'] = readyCount === 2 ? 'two-lane' : (now >= plan.deadline ||
    (stalled && expired) || (readyCount && lanes.some(l => !l.staffed))) ? 'recover' : undefined;
  return { lanes, eta, mode };
}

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
): Split | undefined {
  const lanes = splitGates(map, site);
  if (!lanes || players.length < 4) return;
  const plant = map.siteZones.find(z => z.site === site)!.plantPoint;
  // The carrier anchors the shortest lane. The straight line to the nearer
  // marker can hide a long detour around a wall (notably Haven B → Garage).
  // With two independent approaches and no central connector keep the
  // existing pairs together instead of routing the carrier across a lobby.
  const connected = map.sites.length > 2 || map.navNodes.some(n => n.zone === 'Mid');
  const staged = splitSetup(map, site);
  const carrier = connected && !staged ? players.find(p => p.hasSpike) : undefined;
  const direct = carrier ? pathTo(map, carrier.position, plant) : [];
  const proximity = lanes.map(gate => corridorOffset(gate.position, direct));
  const carrierLane = proximity[0]! <= proximity[1]! ? 0 : 1;
  const costs = players.map(p => {
    const approach = lanes.map(n => pathTo(map, p.position, n.position));
    const lengths = approach.map(path => path.length ? getPathLength(path) : Infinity);
    const [a, b] = lanes;
    // Across the void or a corridor wall, the nearest physical gate is
    // often the *longer* walk. Keep each pack on its cheaper walkable leg.
    const delta = staged ? lengths[0]! - lengths[1]! :
      distance(p.position, a.position) - distance(p.position, b.position);
    return { p, lengths, delta: p === carrier ? (carrierLane ? Infinity : -Infinity) : delta };
  }).sort((a, b) => a.delta - b.delta);
  // Preserve the two independent spawn wings instead of making the fifth
  // attacker cross the objective to join the other wing before execution.
  const main = map.spawnZones.attack.secondSpawn
    ? Math.max(2, Math.min(players.length - 2, costs.filter(c => c.delta <= 0).length))
    : players.length === 4 || wingHeavy ? 2 : 3;
  const orders = new Map<string, Order>();
  const taken: Point2D[] = [];
  const groups = lanes.map((node, i) => {
    const gate = node.position;
    const entry = (p: LivePlayerState) => roles.get(p.playerId) === 'ENTRY';
    // Preserve entry priority within one trade spacing, but do not make a
    // nearby scout wait for a distant duelist after a mid-round rotation.
    const priority = (c: typeof costs[number]) => staged && !fromBarrier
      ? c.lengths[i]! - (entry(c.p) ? SPLIT_SPACING : 0) : 0;
    const ranked = (i ? costs.slice(main) : costs.slice(0, main)).sort((a, b) =>
      priority(a) - priority(b) ||
      Number(entry(b.p)) - Number(entry(a.p)) ||
      Number(a.p.hasSpike) - Number(b.p.hasSpike) || distance(a.p.position, gate) - distance(b.p.position, gate));
    return { members: ranked.map(c => c.p), ranked, gate, exit: pathTo(map, gate, plant), name: node.calloutZh };
  });
  for (const [i, g] of groups.entries()) {
    const { gate } = g;
    g.members.forEach((p, slot) => {
      const finish = p.hasSpike ? plant : sector(map, plant, taken, Math.PI * (i + slot * 0.5));
      const initialDistance = g.ranked[slot]!.lengths[i]!;
      const advanced = !fromBarrier && corridorOffset(p.position, g.exit) <= SPLIT_GATE_RADIUS &&
        corridorOffset(p.position, groups[1-i]!.exit) > SPLIT_SPACING &&
        distance(p.position, plant) < distance(gate, plant);
      // Don't send a carrier already ahead back through a gate, but do not
      // count them as both approaches or as ready on a shared terminal leg.
      const alreadyInSite = !fromBarrier && distance(p.position, plant) < distance(gate, plant) &&
        isSegmentWalkable(map, p.position, plant, 1);
      orders.set(p.playerId, {
        lane: g.name, gate, finish, slot, fromBarrier, ahead: g.members[slot - 1],
        aheadOrder: slot ? orders.get(g.members[slot - 1]!.playerId) : undefined,
        passed: advanced || alreadyInSite,
        advanced, initialDistance,
        delay: slot * SPLIT_SPACING / speed,
      });
    });
  }
  return { site, main, orders, lanes: groups, coordinatedApproach: !!staged, release: Infinity, coverReady: 0, smokeReady: 0, progress: [],
    label: site + ' 区 ' + main + '-' + (players.length - main) + ' 夹击 · ' + groups.map(g => g.name).join(' + ') };
}

export function splitPace(p: LivePlayerState, order: Order, launched: boolean, elapsed: number) {
  const leader = order.aheadOrder?.detached || order.aheadOrder?.routeBlocked ? undefined : order.ahead;
  const approach = distance(p.position, order.gate);
  // A closer spawn is not an invitation to overtake the assigned first player.
  // Hold short of the gate, one interval per slot, and yield to an actual
  // engagement or a lost leader instead of indefinitely waiting for a dead unit.
  const regrouping = leader?.alive && !leader.damageRecoverySec && !order.aheadOrder?.passed;
  if (!order.passed && regrouping) {
    // A called rush releases an assembled group as a chain. After Default,
    // keep each staggered scout's own waiting slot until the prior one clears.
    const stop = SPLIT_GATE_RADIUS + order.slot * SPLIT_SPACING;
    if (approach < stop && (!order.fromBarrier || approach < distance(leader.position, order.gate) + SPLIT_SPACING)) return 0;
  }
  if (approach <= SPLIT_GATE_RADIUS) order.passed = true;
  if (!launched || (leader?.alive && elapsed < order.delay)) {
    return order.passed || (leader?.alive && distance(p.position, leader.position) < SPLIT_SPACING) ? 0 : (order.approachPace ?? 1);
  }
  if (p.hasSpike && distance(p.position, order.finish) < 100) return 1;
  if (!leader?.alive) return 1;
  const gap = distance(p.position, leader.position);
  const following = distance(leader.position, order.finish) < distance(p.position, order.finish);
  if (!following || distance(p.position, order.finish) < SPLIT_SPACING * 1.5) return 1;
  // Keep the lane clear even when the leader counter-strafes. A trader can
  // regain their own angle, but cannot stack on the leader at the choke.
  if (gap * MAP_UNITS_TO_METERS < 1.9) return 0;
  if (leader.holdingAngle) return 1;
  return gap > SPLIT_SPACING ? 1.14 : 0.92;
}
