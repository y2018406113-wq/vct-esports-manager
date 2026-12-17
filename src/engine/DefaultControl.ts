import { WEAPONS_BY_ID } from '../data';
import type { BuyPrepSpot, LivePlayerState, Point2D, SiteId, TacticalMapData } from '../types';
import { splitSetup } from './SplitExecute';
import type { IglRound } from './IglCalls';
import { distance, findNearestWalkablePoint } from './Navigation';
import type { AttackerTacticalRole, KnownEnemyInfo } from './TacticalAI';

type Lane = { zone: SiteId | 'Mid'; name: string; goal: Point2D; watch: Point2D; staging?: Point2D; stagedRoute?: boolean };
export type DefaultControl = {
  shape: '1-3-1' | '2-1-2';
  orders: Map<string, Lane>;
  regroup?: { at: number; reason: string };
};

/** Do not send the opening pack straight to a defensive retake node. */
export function midfieldControlPoint(map: TacticalMapData) {
  const nodes = map.navNodes.filter(n => n.zone === 'Mid' &&
    !n.id.startsWith('wp-') && !n.id.startsWith('atk-') &&
    !map.retakeNodes.some(retake => distance(retake.stagingPosition, n.position) < 60));
  return nodes.find(n => n.id === 'mid-courtyard') ?? nodes.find(n => n.id === 'mid-bottom') ?? nodes[0];
}

export function canDefault(players: LivePlayerState[]) {
  return players.length === 5 && players.filter(p => {
    const category = WEAPONS_BY_ID[p.weaponId]?.category;
    return category === 'Rifle' || category === 'Sniper' || category === 'Heavy';
  }).length >= 3;
}

/** Use the actual loadout at barrier drop, not a team's intended buy tier. */
export function planControl(
  map: TacticalMapData, players: LivePlayerState[], roles: Map<string, AttackerTacticalRole>,
  site: SiteId, captain: IglRound | undefined,
  approach: (map: TacticalMapData, zone: SiteId, deep: boolean) => Point2D, contestMid = false,
): DefaultControl | undefined {
  // Dual-spawn maps need real staging lanes even on pistols: the shortest
  // route to the opposite wing otherwise passes through a defended site.
  const twoSpawns = !!map.spawnZones.attack.secondSpawn;
  // Good readers can also probe with a mixed force buy (two long guns plus
  // SMGs/shotguns). Do not split a pistol/eco pack just to change the opening.
  const mixed = players.length===5 && (captain?.read ?? 0)>=.5 &&
    players.filter(p=>WEAPONS_BY_ID[p.weaponId] && WEAPONS_BY_ID[p.weaponId]!.category!=='Sidearm').length>=4 &&
    players.filter(p=>['Rifle','Sniper','Heavy'].includes(WEAPONS_BY_ID[p.weaponId]?.category ?? '')).length>=2;
  if (!canDefault(players) && !mixed && !(twoSpawns && players.length === 5)) return;
  const retakeClearance = 60;
  const mid = midfieldControlPoint(map);
  const outer = map.sites.length > 2 ? (['A', 'C'] as const) : (['A', 'B'] as const);
  const main = site === outer[1] ? outer[1] : outer[0];
  const away = main === outer[0] ? outer[1] : outer[0];
  const flank = (zone: SiteId): Lane => ({
    zone, name: zone + ' 前点', goal: approach(map, zone, true),
    watch: map.siteZones.find(z => z.site === zone)!.center,
  });
  const strong = flank(main), weak = flank(away);
  // 三包点图可控 B 外；没有传统中路的图用连接廊，绝不把寻路自动拐点当作中路。
  const link = map.navNodes.find(n => n.id.endsWith('-link'));
  const middle: Lane = mid ? { zone: 'Mid', name: '中路', goal: mid.position, watch: map.defenderSpawn }
    : map.sites.length > 2 ? flank('B')
    : { zone: main, name: '连接廊', goal: link?.position ?? approach(map, main, false), watch: strong.goal };
  // Three-site maps naturally double both outer lanes. A middle-site opening needs its pack mid.
  // On two-site maps contest the connector with a pack when it actually leads to our target.
  const links = map.retakeNodes.filter(r => map.navNodes.some(n =>
    n.zone === 'Mid' && !n.id.startsWith('wp-') && distance(r.stagingPosition, n.position) < retakeClearance));
  const split = map.sites.length === 2
    ? (!links.length || links.some(r => r.targetSite === site)) : site === map.sites[1];
  const staged = contestMid && mid && !twoSpawns ? undefined : splitSetup(map, site);
  if (staged) {
    for (const [lane, node] of [[strong, staged.main], [weak, staged.wing], [middle, staged.link]] as const) {
      // On the ring the northern staging point belongs to this site. Calling it
      // Mid would send the flank screen through the far site's defensive spawn.
      lane.zone = node.zone === 'Mid' && !twoSpawns ? 'Mid' : site;
      lane.name = node.calloutZh;
      lane.goal = node.position;
      lane.watch = strong.watch;
      lane.stagedRoute = true;
    }
  }
  const midPack = !staged && !!mid && (contestMid || captain?.style === 'tempo' || (split &&
    captain?.style !== 'patient' && !players.some(p => WEAPONS_BY_ID[p.weaponId]?.category === 'Sniper')));
  const orders = new Map<string, Lane>();
  const lanes: Record<AttackerTacticalRole, Lane> = midPack
    ? { ENTRY: middle, SUPPORT: middle, INITIATOR: middle, CONTROLLER: strong, LURK: weak }
    : { ENTRY: strong, SUPPORT: strong, CONTROLLER: middle, INITIATOR: weak, LURK: weak };
  // Off-meta and old squads can have multiple SUPPORTs. Give each open slot exactly one body.
  const open = new Set<AttackerTacticalRole>(['ENTRY', 'SUPPORT', 'LURK', 'INITIATOR', 'CONTROLLER']);
  const row = [...players].sort((a, b) => Number(roles.get(a.playerId) === 'SUPPORT') -
    Number(roles.get(b.playerId) === 'SUPPORT'));
  for (const p of row) {
    const assigned = roles.get(p.playerId) ?? 'SUPPORT';
    const role = open.has(assigned) ? assigned : open.values().next().value!;
    open.delete(role);
    const lane = lanes[role];
    // Stagger the second and third bodies on the approach side of a common anchor.
    const gap = role === 'SUPPORT' ? 36 : role === 'INITIATOR' ? (midPack ? 62 : 36) : 0;
    const origin = lane === weak && map.spawnZones.attack.secondSpawn
      ? map.spawnZones.attack.secondSpawn.center : map.attackerSpawn;
    const length = distance(origin, lane.goal) || 1;
    const goal = gap ? findNearestWalkablePoint(map, {
      x: lane.goal.x + (origin.x - lane.goal.x) * gap / length,
      y: lane.goal.y + (origin.y - lane.goal.y) * gap / length,
    }, 2) ?? lane.goal : lane.goal;
    orders.set(p.playerId, { ...lane, goal });
  }
  return { shape: midPack ? '1-3-1' : '2-1-2', orders };
}

/** Some arenas tag every barrier slot Mid. Pair by geometry, never teleport after the barrier drops. */
export function stageControl(control: DefaultControl, spots: BuyPrepSpot[]) {
  const staged = new Map<string, BuyPrepSpot>();
  const pending = new Map(control.orders);
  const available = [...spots];
  // Assign the best-matched lanes first; reserve routes with no good alternatives.
  while (pending.size && available.length) {
    let chosen = '', index = 0, urgency = -Infinity;
    for (const [id, lane] of pending) {
      const costs = available.map((point, i) => ({ i, cost: distance(point.position, lane.goal) +
        (point.zone === lane.zone ? 0 : 25) })).sort((a, b) => a.cost - b.cost);
      const margin = (costs[1]?.cost ?? Infinity) - costs[0]!.cost;
      if (margin > urgency) { urgency = margin; chosen = id; index = costs[0]!.i; }
    }
    pending.delete(chosen);
    staged.set(chosen, available.splice(index, 1)[0]!);
  }
  return staged;
}

/** Count each recent, living contact once. Unknown defenders never enter the calculation. */
export function weakSide(
  map: TacticalMapData, defenders: LivePlayerState[], reports: Map<string, KnownEnemyInfo>,
  now: number, preferred: SiteId, breakthrough?: Point2D, exclude?: SiteId, freshFor = 8,
) {
  const counts = new Map<SiteId, number>();
  for (const info of reports.values()) {
    if (now - info.lastSeenRoundSec >= freshFor || !defenders.some(d => d.playerId === info.playerId)) continue;
    let closest: SiteId | undefined, best = 190;
    for (const z of map.siteZones) {
      const gap = distance(info.position, z.center);
      if (gap < best) { best = gap; closest = z.site; }
    }
    if (closest) counts.set(closest, (counts.get(closest) ?? 0) + 1);
  }
  const pressure = (zone: SiteId) => counts.get(zone) ?? 0;
  const cost = (z: TacticalMapData['siteZones'][number]) =>
    pressure(z.site) * 2 + (breakthrough ? Math.min(1, distance(breakthrough, z.center) / 1000)
      : z.site === preferred ? 0 : 1);
  const choices = exclude ? map.siteZones.filter(z => z.site !== exclude) : map.siteZones;
  return choices.reduce((best, z) => cost(z) < cost(best) ? z : best).site;
}
