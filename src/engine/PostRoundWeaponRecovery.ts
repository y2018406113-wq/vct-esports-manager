import type { ActiveUtilityInstance, DroppedWeapon, LivePlayerState, Player, Point2D, RoundRecoveryOrder, TacticalMapData, TeamSide } from '../types';
import { WEAPONS_BY_ID } from '../data';
import { WEAPON_PICKUP_RANGE } from './CombatResolver';
import { canAcquireOperators, getWeaponCost, operatorBuyPolicy, sniperFit, WEAPON_TIER_ORDER } from './EconomyManager';
import { checkLineOfSight, distance, isSegmentWalkable, segmentIntersectsCircle, segmentToSegmentDistance } from './Navigation';
import { BASE_MOVE_SPEED } from './TacticalAI';

export const WEAPON_RECOVERY_SEC = 5;
const NEARBY_RANGE = 120; // A local sweep, not a race across the map.
const SPIKE_EXCLUSION = 140;

type RecoveryContext = {
  map: TacticalMapData;
  players: readonly LivePlayerState[];
  unsafeSpike?: Point2D;
  utilities?: readonly ActiveUtilityInstance[];
  pending?: readonly { utilityType: string; targetPos: Point2D; radius: number }[];
};

export function isWeaponUpgrade(from: string, to: string) {
  const next = WEAPON_TIER_ORDER[to] ?? 0;
  return next >= 5 && next > (WEAPON_TIER_ORDER[from] ?? 0) && !!WEAPONS_BY_ID[to];
}

export function safeRecoveryRoute(p: LivePlayerState, drop: DroppedWeapon, ctx: RecoveryContext) {
  const a = p.position, b = drop.position;
  const range = distance(a, b);
  if (!p.alive || (p.blindTimer ?? 0) > 0 || range > NEARBY_RANGE ||
      (ctx.unsafeSpike && segmentIntersectsCircle(a, b, ctx.unsafeSpike, SPIKE_EXCLUSION)) ||
      !isSegmentWalkable(ctx.map, a, b, 1)) return false;
  if (ctx.pending?.some(u => (u.utilityType === 'blast' || u.utilityType === 'molly') &&
      segmentIntersectsCircle(a, b, u.targetPos, u.radius + 2))) return false;
  if (ctx.utilities?.some(u => u.remainingSec > 0 && (
    (u.utilityType === 'wall' && (u.agentId === 'sage' || u.agentId === 'deadlock') && u.endPosition &&
      segmentToSegmentDistance(a, b, u.position, u.endPosition) <= u.radius + 2) ||
    ((u.utilityType === 'molly' || u.utilityType === 'blast' || u.utilityType === 'trap' || u.utilityType === 'lockdown') &&
      segmentIntersectsCircle(a, b, u.position, u.radius + 2))
  ))) return false;
  return !ctx.players.some(e => e.alive && e.teamSide !== p.teamSide &&
    [a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, b].some(point => checkLineOfSight(ctx.map, e.position, point) === 'clear'));
}

/** Reserve each physical drop once. Leave the firefight and the RNG alone. */
export function planWeaponRecovery(
  ctx: RecoveryContext, drops: readonly DroppedWeapon[], roster: Readonly<Record<string, Player>>,
  preferred: Partial<Record<TeamSide, string>>, busy: (id: string) => boolean,
): RoundRecoveryOrder[] {
  if (!drops.length) return [];
  const alive = ctx.players.filter(p => p.alive);
  const candidates = [];
  for (const p of alive) {
    if (busy(p.playerId)) continue;
    const fit = sniperFit(p, roster[p.playerId]);
    const mainSniper = p.playerId === preferred[p.teamSide] || fit.qualified;
    for (const d of drops) {
      if (!isWeaponUpgrade(p.weaponId, d.weaponId)) continue;
      if (!safeRecoveryRoute(p, d, ctx)) continue;
      const gunValue = getWeaponCost(d.weaponId) - getWeaponCost(p.weaponId);
      const opRank = d.weaponId === 'operator' && mainSniper
        ? 6000 + (p.playerId === preferred[p.teamSide] ? 1000 : 0) + 10 * fit.aim
        : 0;
      candidates.push({ p, d, rank: opRank + gunValue + (d.ownerSide === p.teamSide ? 180 : 0) - distance(p.position, d.position) });
    }
  }
  if (!candidates.length) return [];
  candidates.sort((a, b) => b.rank - a.rank);
  const orders: RoundRecoveryOrder[] = [];
  const usedPlayers = new Set<string>(), usedDrops = new Set<string>();
  const operatorPolicy = {
    A: operatorBuyPolicy(alive.filter(p => p.teamSide === 'A'), roster),
    B: operatorBuyPolicy(alive.filter(p => p.teamSide === 'B'), roster),
  };
  const operators: Record<TeamSide, string[]> = { A: [], B: [] };
  for (const { p, d } of candidates) {
    if (usedPlayers.has(p.playerId) || usedDrops.has(d.id)) continue;
    if (d.weaponId === 'operator') {
      const own = operators[p.teamSide];
      if (!canAcquireOperators(operatorPolicy[p.teamSide], [...own, p.playerId])) continue;
      own.push(p.playerId);
    }
    orders.push({ playerId: p.playerId, dropId: d.id });
    usedPlayers.add(p.playerId);
    usedDrops.add(d.id);
  }
  return orders;
}

/** Move the real game actor to the same pickup radius used in live combat. */
export function walkIntoPickupRange(p: LivePlayerState, drop: DroppedWeapon, dt: number) {
  const dx = drop.position.x - p.position.x, dy = drop.position.y - p.position.y;
  const range = Math.hypot(dx, dy);
  if (range <= WEAPON_PICKUP_RANGE + 1e-7) return true;
  const step = Math.min(range - WEAPON_PICKUP_RANGE, BASE_MOVE_SPEED * dt);
  p.intentLabel = '黄金捡枪 · 赶赴' + WEAPONS_BY_ID[drop.weaponId]!.nameZh;
  p.holdingAngle = false;
  p.facingRad = Math.atan2(dy, dx);
  p.position = { x: p.position.x + dx * step / range, y: p.position.y + dy * step / range };
  return range - step <= WEAPON_PICKUP_RANGE + 1e-7;
}
