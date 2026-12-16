import type { ActiveUtilityInstance, BuyTier, LivePlayerState, Point2D, SiteId, TacticalMapData } from '../types';
import { checkLineOfSight, distance, findNearestWalkablePoint, isPointWalkable, isSegmentWalkable, segmentIntersectsPolygon } from './Navigation';

export const ACE_SUPPORT_START = 'ACE 协同启动';
export const ACE_SUPPORT_FLASH = '五杀协同闪';
export const ACE_SUPPORT_LANE = 'ACE 协同 · 拉开枪线';
export const PISTOL_ECO_STACK_START = '手枪局失利 · Eco 赌点指令';
export const PISTOL_ECO_STACK_READY = 'Eco 堆点到位';
export const ABYSS_EDGE_ROUTE = '幽邃地窟 · 转向悬崖边缘';
export const ABYSS_FALL = '幽邃地窟 · 越过边缘坠落';

export interface AceSupport {
  lead: LivePlayerState;
  opponent: LivePlayerState;
}

export function aceSupportGroup(
  candidateId: string,
  a: readonly LivePlayerState[],
  b: readonly LivePlayerState[],
): AceSupport | undefined {
  const majority = a.length === 1 && b.length >= 3 && b.length <= 5 ? b :
    b.length === 1 && a.length >= 3 && a.length <= 5 ? a : undefined;
  const lead = majority?.find(p => p.alive && p.playerId === candidateId);
  const opponent = (majority === a ? b : a)[0];
  return lead && opponent?.alive ? { lead, opponent } : undefined;
}

function facingThreat(observer: LivePlayerState, target: LivePlayerState): boolean {
  if (observer.blindTimer) return false;
  const angle = Math.atan2(target.position.y - observer.position.y, target.position.x - observer.position.x);
  return Math.cos(angle - observer.facingRad) > 0.68;
}

// A short yield is only for a safe side angle. Close pressure, recent damage,
// personal commands and an exposed/unready lead always bring the gun back.
export function canYieldAceShot(player: LivePlayerState, support: AceSupport): boolean {
  const { lead, opponent } = support;
  const gap = distance(player.position, opponent.position);
  return lead.alive && opponent.alive && player.teamSide === lead.teamSide &&
    player !== lead && player.microCommand === 'AUTO' && !player.duelAgainst &&
    !player.hasSpike && !player.blindTimer && player.hp >= 45 && !player.damageRecoverySec &&
    lead.hp >= 55 && !lead.blindTimer && !lead.disarmedSec && !lead.damageRecoverySec &&
    facingThreat(lead, opponent) &&
    gap >= 120 && gap <= 270 && !facingThreat(opponent, player);
}

export function aceSupportLane(
  map: TacticalMapData, player: LivePlayerState, support: AceSupport,
  utilities: ActiveUtilityInstance[],
): Point2D | undefined {
  const { lead, opponent } = support;
  const from = player.position, d = distance(from, opponent.position);
  if (!canYieldAceShot(player, support) || checkLineOfSight(map, from, opponent.position, utilities) !== 'clear') return;
  const dx = (opponent.position.x - from.x) / d;
  const dy = (opponent.position.y - from.y) / d;
  let best: Point2D | undefined, score = 30;
  for (const side of [-1, 1]) {
    // Widen the pair's angle without getting closer to the final opponent.
    const point = { x: from.x - dy * 32 * side - dx * 6, y: from.y + dx * 32 * side - dy * 6 };
    const separation = distance(point, lead.position);
    if (separation <= score || separation < distance(from, lead.position) + 8 ||
        !isSegmentWalkable(map, from, point, 2) ||
        checkLineOfSight(map, point, opponent.position, utilities) !== 'clear') continue;
    best = point; score = separation;
  }
  return best;
}

export function choosePistolEcoStack(input: {
  round: number; lostPistol: boolean; tier?: BuyTier; autonomous: boolean;
  activeDefenders: number; sites: readonly SiteId[];
}, rng: () => number): { site: 'A' | 'B'; count: 4 | 5 } | undefined {
  if ((input.round !== 2 && input.round !== 14) || !input.lostPistol || input.tier !== 'Eco' ||
      !input.autonomous || input.activeDefenders !== 5 || !input.sites.includes('A') || !input.sites.includes('B') ||
      rng() >= 0.18) return;
  return { site: rng() < 0.5 ? 'A' : 'B', count: rng() < 0.17 ? 5 : 4 };
}

export type EcoStackHold = { position: Point2D; watch: Point2D };
export function separateEcoHold(map: TacticalMapData, hold: EcoStackHold, others: readonly EcoStackHold[]) {
  const p = isPointWalkable(map, hold.position, 2) ? hold.position :
    findNearestWalkablePoint(map, hold.position, 2) ?? hold.position;
  const safeHold = p === hold.position ? hold : { ...hold, position: p };
  if (others.every(o => distance(p, o.position) >= 23)) return safeHold;
  for (const offset of [27, 39, 51]) for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, point = { x: p.x + offset * Math.cos(a), y: p.y + offset * Math.sin(a) };
    if (others.every(o => distance(point, o.position) >= 23) && isSegmentWalkable(map, p, point, 2)) {
      return { ...hold, position: point };
    }
  }
  return safeHold;
}

export function ecoStackAtPosts(posts: ReadonlyMap<string, EcoStackHold>, defenders: readonly LivePlayerState[]) {
  for (const [actorId, hold] of posts) {
    if (!defenders.some(p => p.alive && p.playerId === actorId && distance(p.position, hold.position) <= 14)) return false;
  }
  return posts.size >= 4;
}

export type AbyssEdge = { footing: Point2D; outward: Point2D };
// The A platform, middle gangway and B bridge border gaps in the shipped
// Abyss floor raster. No other map/obstacle becomes traversable.
const ABYSS_EDGES: readonly AbyssEdge[] = [
  { footing: { x: 445, y: 201 }, outward: { x: 445, y: 212 } },
  { footing: { x: 401, y: 449 }, outward: { x: 427, y: 449 } },
  { footing: { x: 598, y: 843 }, outward: { x: 598, y: 830 } },
];

export function canTakeAbyssEdge(input: {
  mapId: TacticalMapData['id']; defenderTier?: BuyTier; autonomous: boolean;
  opponents: number; allies: number; hasObjective: boolean; defuseActive: boolean;
  remaining: number; defuseNeeded: number; weaponCost: number; threatened: boolean;
}): boolean {
  return input.mapId === 'abyss' && input.defenderTier === 'Eco' && input.autonomous &&
    input.allies === 1 && input.opponents >= 3 && input.hasObjective && !input.defuseActive &&
    input.remaining >= 0.55 && input.remaining + 0.16 < input.defuseNeeded &&
    input.weaponCost <= 1100 && input.threatened;
}

export function findAbyssEdge(map: TacticalMapData, from: Point2D, remainingSec: number): AbyssEdge | undefined {
  if (map.id !== 'abyss') return;
  let best: AbyssEdge | undefined, gap = Math.min(64, (remainingSec - 0.35) * 45);
  for (const edge of ABYSS_EDGES) {
    const d = distance(from, edge.footing);
    if (d >= gap || !isPointWalkable(map, edge.footing, 2) || isPointWalkable(map, edge.outward) ||
        !isSegmentWalkable(map, from, edge.footing, 1) ||
        map.collisionPolygons.some(poly => segmentIntersectsPolygon(edge.footing, edge.outward, poly.points))) continue;
    best = edge; gap = d;
  }
  return best;
}

export function stepAbyssEdge(
  map: TacticalMapData, edge: AbyssEdge, from: Point2D, speedStep: number, crossing: boolean,
) {
  const heading = crossing ? edge.outward : edge.footing;
  const length = distance(from, heading);
  const f = length ? Math.min(1, speedStep / length) : 1;
  const position = { x: from.x + (heading.x - from.x) * f, y: from.y + (heading.y - from.y) * f };
  return { position, crossed: crossing && isPointWalkable(map, from) && !isPointWalkable(map, position) };
}
